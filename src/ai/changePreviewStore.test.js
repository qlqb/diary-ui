/**
 * 변경 제안 저장소(2026-12-05): AI 칸의 카드와 일정표가 같은 묶음을 본다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../api/api.js', () => ({
  changeBundleAPI: { apply: vi.fn(), select: vi.fn(), refresh: vi.fn(), get: vi.fn(), dismiss: vi.fn() },
}));

import { changeBundleAPI } from '../api/api.js';
import {
  adoptBundle, applyAllProposed, dropBundle, keepConversation, previewProblem, resetChangePreview, toggleItem,
  useChangePreview,
} from './changePreviewStore.js';

const move = (itemId, executionItemId, selected = true, checkCode = 'OK') => ({
  itemId, selected, checkCode, status: 'PROPOSED', summary: `옮기기 ${itemId}`,
  move: { executionItemId, title: `할 일 ${executionItemId}`,
    from: { date: '2026-12-05', startTime: '10:00', endTime: '11:00' },
    to: { date: '2026-12-06', startTime: '21:00', endTime: '22:00' } },
});
const bundle = (bundleId, conversationId, items, extra = {}) => ({
  bundleId, conversationId, status: 'PROPOSED', revision: 1, items, ...extra,
});

describe('changePreviewStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetChangePreview();
  });

  it('적용 전 묶음의 옮기기만 일정표에 그릴 목록으로 내고, 확인에 실패한 항목과 옮기기가 아닌 변경은 뺀다', () => {
    const { result } = renderHook(() => useChangePreview());
    act(() => {
      adoptBundle(bundle(24, 9, [move(1, 13818), move(2, 13819, false), move(3, 13820, true, 'STALE'),
        { itemId: 4, selected: true, checkCode: 'OK', summary: '근무 빼기' }]));
      adoptBundle(bundle(25, 9, [move(7, 13900)], { status: 'APPLIED' }));
    });

    expect(result.current.moves.map((m) => [m.key, m.executionItemId, m.selected])).toEqual([
      ['24:1', 13818, true], ['24:2', 13819, false],
    ]);
    expect(result.current.moves[0].to).toEqual({ date: '2026-12-06', startTime: '21:00', endTime: '22:00' });
  });

  it('다른 대화로 옮기면 그 대화의 제안만 남기고, 같은 대화를 다시 열면 그대로 둔다', () => {
    const { result } = renderHook(() => useChangePreview());
    act(() => {
      adoptBundle(bundle(24, 9, [move(1, 13818)]));
      adoptBundle(bundle(30, 12, [move(5, 13850)]));
    });

    act(() => keepConversation(9));
    expect([...result.current.entries.keys()]).toEqual([24]);
    const before = result.current;
    act(() => keepConversation(9));
    expect(result.current).toBe(before); // 바뀐 것이 없으면 다시 그리지 않는다(겹쳐 보기가 깜빡이지 않는다)

    act(() => keepConversation(null)); // 새 대화
    expect(result.current.moves).toEqual([]);
  });

  it('일정표에서 눌러 빼면 선택을 서버에 보내고, 받은 묶음이 카드와 일정표에 같이 보인다', async () => {
    const first = bundle(24, 9, [move(1, 13818), move(2, 13819)]);
    changeBundleAPI.select.mockResolvedValueOnce({ ...first, revision: 2,
      items: [move(1, 13818, false), move(2, 13819)] });
    const { result } = renderHook(() => useChangePreview());
    act(() => adoptBundle(first));

    await act(() => toggleItem(24, 1));

    expect(changeBundleAPI.select).toHaveBeenCalledWith(24, 1, [2]);
    expect(result.current.moves.map((m) => m.selected)).toEqual([false, true]);
    expect(result.current.entries.get(24).bundle.revision).toBe(2);
  });

  it('일정표에서 적용하면 고른 항목을 보내고, 검토 뒤 바뀌었으면 그 이유를 겹쳐 보기 줄에 알린다', async () => {
    const first = bundle(24, 9, [move(1, 13818), move(2, 13819, false)]);
    changeBundleAPI.apply.mockRejectedValueOnce(Object.assign(new Error('검토한 뒤 일정이 바뀌었어요.'), { code: 'E409_049' }));
    changeBundleAPI.apply.mockResolvedValueOnce({ ...first, status: 'APPLIED' });
    const { result } = renderHook(() => useChangePreview());
    act(() => adoptBundle(first));

    let applied;
    await act(async () => { applied = await applyAllProposed(); });
    expect(applied).toBe(false);
    expect(previewProblem(result.current)).toEqual({ status: 'stale', bundleId: 24, message: '검토한 뒤 일정이 바뀌었어요.' });

    await act(async () => { applied = await applyAllProposed(); });
    expect(applied).toBe(true);
    const [failed, ok] = changeBundleAPI.apply.mock.calls;
    expect(ok.slice(0, 3)).toEqual([24, 1, [1]]);
    expect(ok[3]).toBe(failed[3]); // 같은 시도는 같은 멱등 키
    expect(result.current.moves).toEqual([]); // 적용한 묶음은 더 겹쳐 그리지 않는다
    expect(result.current.appliedCount).toBe(1); // 일정표가 일정을 다시 읽는 신호
    expect(previewProblem(result.current)).toBeNull();
  });

  it('새 제안이 대체한 묶음은 내린다', () => {
    const { result } = renderHook(() => useChangePreview());
    act(() => adoptBundle(bundle(24, 9, [move(1, 13818)])));
    act(() => dropBundle(24));
    expect(result.current.moves).toEqual([]);
  });
});
