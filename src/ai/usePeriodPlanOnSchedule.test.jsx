import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { periodCardsOf, periodConfirmBody, usePeriodPlanOnSchedule } from './usePeriodPlanOnSchedule.js';
import { planAPI, schedulePreviewAPI } from '../api/api.js';

vi.mock('../api/api.js', () => ({
  planAPI: { confirm: vi.fn() },
  schedulePreviewAPI: { get: vi.fn(), recompute: vi.fn() },
}));

/**
 * 일정 탭에서 받은 기간 계획 초안(2026-11-28). 지키려는 것:
 * - 미리보기가 놓은 시각(계획 AI가 정했거나 배치기가 옮긴 시각)이 격자 카드의 시각이 된다.
 * - 못 놓은 항목은 버려지지 않고 "못 넣은 항목" 칸으로 간다.
 * - 확정은 화면에서 본 그대로다 — 끌어 옮긴 시각과 뺀 항목이 요청에 그대로 실린다.
 */
const DRAFT = {
  proposalId: 77,
  suggestedTitle: '다음 주 계획',
  goalSummary: '두 과목 한 번씩',
  proposal: {
    proposalId: 77,
    items: [
      { proposalItemId: 1, title: '자료구조 · 수업 뒤 회상', expectedMinutes: 50, courseId: 6 },
      { proposalItemId: 2, title: '네트워크 · TCP 비교표', expectedMinutes: 60, courseId: 7 },
      { proposalItemId: 3, title: '못 놓은 항목', expectedMinutes: 40, courseId: 7 },
    ],
  },
};
const PREVIEW = {
  placedItems: [
    { proposalItemId: 1, scheduledDate: '2026-12-01', scheduledStartAt: '2026-12-01T13:30:00', scheduledEndAt: '2026-12-01T14:20:00' },
    { proposalItemId: 2, scheduledDate: '2026-12-02', scheduledStartAt: '2026-12-02T20:00:00', scheduledEndAt: '2026-12-02T21:00:00' },
  ],
  unplacedItems: [{ proposalItemId: 3, reason: '배치 가능한 시간이 부족함', expectedMinutes: 40, fitMinutes: 30, fitStartAt: '2026-12-03T21:00:00' }],
};

describe('기간 계획 초안 → 일정 격자 카드', () => {
  it('미리보기가 놓은 시각이 카드 시각이 되고, 못 놓은 항목은 못 넣은 항목 칸으로 간다', () => {
    const cards = periodCardsOf(DRAFT, PREVIEW);

    expect(cards[0]).toMatchObject({ operation: 'CREATE', scheduledDate: '2026-12-01', startTime: '13:30', endTime: '14:20', unplacedHint: null });
    expect(cards[1]).toMatchObject({ scheduledDate: '2026-12-02', startTime: '20:00', endTime: '21:00' });
    expect(cards[2]).toMatchObject({ scheduledDate: null, startTime: null });
    expect(cards[2].unplacedHint).toMatchObject({ reason: '배치 가능한 시간이 부족함', fitMinutes: 30 });
  });

  it('확정 요청은 화면에서 본 그대로다 — 옮긴 시각과 뺀 항목이 실린다', () => {
    const cards = periodCardsOf(DRAFT, PREVIEW);
    cards[0] = { ...cards[0], scheduledDate: '2026-12-01', startTime: '15:00', endTime: '15:50' };
    cards[1] = { ...cards[1], excluded: true };

    const body = periodConfirmBody(DRAFT, cards);

    expect(body.excludedItemIds).toEqual([2]);
    expect(body.editedItems).toEqual([{
      proposalItemId: 1, placementType: 'TIME_FIXED', scheduledDate: '2026-12-01',
      scheduledStartAt: '2026-12-01T15:00:00', scheduledEndAt: '2026-12-01T15:50:00', expectedMinutes: 50,
    }]);
    expect(body.title).toBe('다음 주 계획');
  });

  it('자정에 끝나는 카드는 다음 날 00:00으로 보낸다', () => {
    const body = periodConfirmBody(DRAFT, [{
      proposalItemId: 1, excluded: false, scheduledDate: '2026-12-01', startTime: '23:00', endTime: '24:00', expectedMinutes: 60,
    }]);
    expect(body.editedItems[0].scheduledEndAt).toBe('2026-12-02T00:00:00');
  });
});

describe('usePeriodPlanOnSchedule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    schedulePreviewAPI.get.mockResolvedValue(PREVIEW);
    planAPI.confirm.mockResolvedValue({ planVersionId: 9 });
  });

  it('열면 미리보기를 읽어 카드를 만들고, 요약은 시각이 잡힌 항목만 센다', async () => {
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(DRAFT); });

    expect(result.current.cards).toHaveLength(3);
    expect(result.current.summary).toMatchObject({ total: 3, timed: 2, untimed: 1, minutes: 110 });
  });

  it('확정하면 계획 확정 API를 부르고 초안을 내린다', async () => {
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => usePeriodPlanOnSchedule({ onConfirmed }));
    await act(async () => { await result.current.open(DRAFT); });
    await act(async () => { await result.current.confirm(); });

    expect(planAPI.confirm).toHaveBeenCalledWith(77, expect.objectContaining({ excludedItemIds: [] }));
    await waitFor(() => expect(result.current.plan).toBeNull());
    expect(onConfirmed).toHaveBeenCalledWith({ planVersionId: 9 }, 2);
  });

  // (2026-11-28) 예전에는 「자세히 검토」로 가라고만 했다. 이제 그 자리에서 다시 계산해 카드를 바꾸고 다시 확정하게 한다.
  it('겹침(E409_016)으로 거절되면 배치를 다시 계산해 카드를 새 시각으로 바꾸고, 뺀 항목은 뺀 채로 두며, 다시 확정할 수 있다', async () => {
    planAPI.confirm.mockRejectedValueOnce(Object.assign(new Error('겹침'), { code: 'E409_016' }))
      .mockResolvedValueOnce({ planVersionId: 10 });
    const MOVED = {
      placedItems: [
        { proposalItemId: 1, scheduledDate: '2026-12-01', scheduledStartAt: '2026-12-01T16:00:00', scheduledEndAt: '2026-12-01T16:50:00' },
        { proposalItemId: 2, scheduledDate: '2026-12-02', scheduledStartAt: '2026-12-02T20:00:00', scheduledEndAt: '2026-12-02T21:00:00' },
      ],
      unplacedItems: [],
    };
    schedulePreviewAPI.recompute.mockResolvedValueOnce(MOVED);
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => usePeriodPlanOnSchedule({ onConfirmed }));
    await act(async () => { await result.current.open(DRAFT); });
    act(() => { result.current.toggleExclude(3); });
    await act(async () => { await result.current.confirm(); });

    expect(schedulePreviewAPI.recompute).toHaveBeenLastCalledWith(77, {});
    expect(result.current.plan).not.toBeNull();
    expect(result.current.error).toMatch(/다시 배치했어요/);
    expect(result.current.error).not.toMatch(/자세히 검토/);
    const card1 = result.current.cards.find((c) => c.proposalItemId === 1);
    expect(card1.startTime).toBe('16:00');
    expect(result.current.cards.find((c) => c.proposalItemId === 3).excluded).toBe(true);

    await act(async () => { await result.current.confirm(); });
    expect(planAPI.confirm).toHaveBeenCalledTimes(2);
    expect(onConfirmed).toHaveBeenCalledWith({ planVersionId: 10 }, 2);
  });

  it('다시 계산마저 실패하면 초안을 그대로 두고 이유를 말한다', async () => {
    planAPI.confirm.mockRejectedValueOnce(Object.assign(new Error('겹침'), { code: 'E409_016' }));
    schedulePreviewAPI.recompute.mockRejectedValueOnce(new Error('x'));
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(DRAFT); });
    await act(async () => { await result.current.confirm(); });

    expect(result.current.plan).not.toBeNull();
    expect(result.current.error).toMatch(/다시 계산하지 못했으니/);
  });
});
