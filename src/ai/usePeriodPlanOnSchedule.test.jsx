import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { periodCardsOf, periodConfirmBody, usePeriodPlanOnSchedule } from './usePeriodPlanOnSchedule.js';
import { planAPI, schedulePreviewAPI } from '../api/api.js';

vi.mock('../api/api.js', () => ({
  planAPI: { confirm: vi.fn(), redraft: vi.fn(), reinstate: vi.fn() },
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

  // (2026-11-29) 예전에는 24:00만 다음 날로 넘겨, 23:40~00:40 카드가 "같은 날 00:40"으로 나가 확정이 계속 거절됐다(초안 4475).
  it('자정을 넘는 카드는 끝을 다음 날로 보낸다 — 미리보기에서 온 시각 그대로', () => {
    const preview = {
      placedItems: [{ proposalItemId: 1, scheduledDate: '2026-12-03', scheduledStartAt: '2026-12-03T23:40:00', scheduledEndAt: '2026-12-04T00:40:00' }],
      unplacedItems: [],
    };
    const body = periodConfirmBody(DRAFT, periodCardsOf({ ...DRAFT, proposal: { items: [DRAFT.proposal.items[0]] } }, preview));
    expect(body.editedItems[0]).toMatchObject({
      scheduledDate: '2026-12-03', scheduledStartAt: '2026-12-03T23:40:00', scheduledEndAt: '2026-12-04T00:40:00',
    });
  });

  it('월말을 넘는 자정 넘김도 다음 날 날짜를 바르게 만든다', () => {
    const body = periodConfirmBody(DRAFT, [{
      proposalItemId: 1, excluded: false, scheduledDate: '2026-11-30', startTime: '23:30', endTime: '00:30', expectedMinutes: 60,
    }]);
    expect(body.editedItems[0].scheduledEndAt).toBe('2026-12-01T00:30:00');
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

  it('(2026-12-06) 내가 더한 카드는 확정 요청의 addedItems로 따로 가고, 뺀 것은 가지 않는다', async () => {
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(DRAFT); });
    let keep;
    let drop;
    act(() => { keep = result.current.addCard({ date: '2026-12-03', startTime: '23:30', endTime: '00:30', title: '힙 정렬 복습' }); });
    act(() => { drop = result.current.addCard({ date: '2026-12-04', startTime: '09:00', endTime: '10:00', title: '안 할 것' }); });
    act(() => { result.current.toggleExclude(drop); });

    expect(keep).not.toBe(drop);
    expect(result.current.summary).toMatchObject({ total: 4, added: 1, aiTotal: 3 });

    await act(async () => { await result.current.confirm(); });
    const body = planAPI.confirm.mock.calls[0][1];
    expect(body.excludedItemIds).toEqual([]); // 내 카드 id는 제안 항목 id가 아니라서 제외 목록에 들어가지 않는다
    expect(body.editedItems.map((e) => e.proposalItemId)).toEqual([1, 2]);
    expect(body.addedItems).toEqual([{
      title: '힙 정렬 복습', scheduledDate: '2026-12-03',
      scheduledStartAt: '2026-12-03T23:30:00', scheduledEndAt: '2026-12-04T00:30:00', expectedMinutes: 60,
    }]);
  });

  it('(2026-12-06) 강도를 바꿔 다시 짜도 내가 더한 카드는 새 초안에 그대로 붙는다', async () => {
    planAPI.redraft.mockResolvedValue({ ...DRAFT, proposalId: 78, intensity: 'LIGHT', proposal: { ...DRAFT.proposal, proposalId: 78 } });
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open({ ...DRAFT, intensity: 'NORMAL' }); });
    act(() => { result.current.addCard({ date: '2026-12-03', startTime: '19:00', endTime: '20:00', title: '내 것' }); });
    await act(async () => { await result.current.changeIntensity('LIGHT'); });

    expect(result.current.plan.draft.proposalId).toBe(78);
    expect(result.current.cards.filter((c) => c.userAdded).map((c) => c.title)).toEqual(['내 것']);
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

/**
 * (2026-11-29 안5) 바에서 강도를 고르면 곧바로 그 강도로 다시 짜고, 한 단계 「이전 초안으로」를 남긴다.
 * 지키려는 것: 새 초안이 오면 격자 카드가 바뀌고, 실패하면 지금 초안이 남으며, 되돌리기는 서버의 되살리기를 거친다.
 */
describe('usePeriodPlanOnSchedule — 강도 바꿔 다시 짜기', () => {
  const OLD = { ...DRAFT, intensity: 'HIGH' };
  const NEW = {
    proposalId: 88,
    intensity: 'FOCUSED',
    suggestedTitle: '다음 주 계획',
    proposal: {
      proposalId: 88,
      items: [
        { proposalItemId: 11, title: '자료구조 · 꽉 채운 회상', expectedMinutes: 90, courseId: 6 },
      ],
    },
  };
  const NEW_PREVIEW = {
    placedItems: [
      { proposalItemId: 11, scheduledDate: '2026-12-01', scheduledStartAt: '2026-12-01T09:00:00', scheduledEndAt: '2026-12-01T10:30:00' },
    ],
    unplacedItems: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    schedulePreviewAPI.get.mockImplementation(async (id) => (id === 88 ? NEW_PREVIEW : PREVIEW));
  });

  it('다른 강도를 고르면 그 강도로 다시 짜고 새 초안의 카드로 바꾸며, 이전 초안을 한 단계 남긴다', async () => {
    let resolve;
    planAPI.redraft.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(OLD); });
    expect(result.current.intensity).toBe('HIGH');

    let pending;
    act(() => { pending = result.current.changeIntensity('FOCUSED'); });
    // 새 초안이 오기 전에는 지금 초안이 격자에 그대로 있고, 확정은 막힌다.
    expect(result.current.regenerating).toBe('FOCUSED');
    expect(result.current.cards.map((c) => c.proposalItemId)).toEqual([1, 2, 3]);
    await act(async () => { await result.current.confirm(); });
    expect(planAPI.confirm).not.toHaveBeenCalled();

    await act(async () => { resolve(NEW); await pending; });

    expect(planAPI.redraft).toHaveBeenCalledWith(77, expect.objectContaining({ intensity: 'FOCUSED', requestKey: expect.any(String) }));
    expect(result.current.regenerating).toBeNull();
    expect(result.current.plan.draft.proposalId).toBe(88);
    expect(result.current.intensity).toBe('FOCUSED');
    expect(result.current.cards).toEqual([expect.objectContaining({ proposalItemId: 11, startTime: '09:00', endTime: '10:30' })]);
    expect(result.current.previous).toMatchObject({ intensity: 'HIGH', draft: { proposalId: 77 } });
  });

  it('같은 강도를 고르면 다시 짜지 않는다', async () => {
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(OLD); });
    await act(async () => { await result.current.changeIntensity('HIGH'); });

    expect(planAPI.redraft).not.toHaveBeenCalled();
  });

  it('다시 짜기가 실패하면 지금 초안을 그대로 두고 이유를 말한다', async () => {
    planAPI.redraft.mockRejectedValueOnce(Object.assign(new Error('AI 응답이 늦어요'), { code: 'E503_001' }));
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(OLD); });
    act(() => { result.current.toggleExclude(2); });
    await act(async () => { await result.current.changeIntensity('LIGHT'); });

    expect(result.current.regenerating).toBeNull();
    expect(result.current.plan.draft.proposalId).toBe(77);
    expect(result.current.cards.find((c) => c.proposalItemId === 2).excluded).toBe(true);
    expect(result.current.error).toBe('AI 응답이 늦어요');
    expect(result.current.previous).toBeNull();
  });

  it('「이전 초안으로」는 서버에서 옛 초안을 되살려 다시 격자에 올리고, 그때 뺀 카드는 다시 빼며, 되돌리기를 비운다', async () => {
    planAPI.redraft.mockResolvedValueOnce(NEW);
    planAPI.reinstate.mockResolvedValueOnce(OLD);
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(OLD); });
    act(() => { result.current.toggleExclude(3); });
    await act(async () => { await result.current.changeIntensity('FOCUSED'); });
    expect(result.current.plan.draft.proposalId).toBe(88);

    await act(async () => { await result.current.restorePrevious(); });

    expect(planAPI.reinstate).toHaveBeenCalledWith(77, 88);
    expect(result.current.plan.draft.proposalId).toBe(77);
    expect(result.current.intensity).toBe('HIGH');
    expect(result.current.cards.map((c) => c.proposalItemId)).toEqual([1, 2, 3]);
    expect(result.current.cards.find((c) => c.proposalItemId === 3).excluded).toBe(true);
    expect(result.current.previous).toBeNull();
  });

  it('되살릴 수 없다고(E409_055) 하면 지금 초안을 두고 되돌리기를 거둔다', async () => {
    planAPI.redraft.mockResolvedValueOnce(NEW);
    planAPI.reinstate.mockRejectedValueOnce(Object.assign(new Error('이전 초안으로 되돌릴 수 없어요'), { code: 'E409_055' }));
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(OLD); });
    await act(async () => { await result.current.changeIntensity('FOCUSED'); });
    await act(async () => { await result.current.restorePrevious(); });

    expect(result.current.plan.draft.proposalId).toBe(88);
    expect(result.current.previous).toBeNull();
    expect(result.current.error).toMatch(/되돌릴 수 없어요/);
  });

  it('다른 초안을 새로 열면 「이전 초안으로」는 없어진다', async () => {
    planAPI.redraft.mockResolvedValueOnce(NEW);
    const { result } = renderHook(() => usePeriodPlanOnSchedule());
    await act(async () => { await result.current.open(OLD); });
    await act(async () => { await result.current.changeIntensity('FOCUSED'); });
    expect(result.current.previous).not.toBeNull();

    await act(async () => { await result.current.open({ ...DRAFT, proposalId: 99, proposal: { proposalId: 99, items: [] } }); });

    expect(result.current.previous).toBeNull();
  });
});
