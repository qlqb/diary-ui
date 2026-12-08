import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ConsultUnderstandingCard from './ConsultUnderstandingCard.jsx';
import { changeText } from './memoryChangeText.js';

const renderCard = (props) => render(<ConsultUnderstandingCard {...props} />);

const REPLACED = { kind: 'REPLACED', changeId: 31, oldContextId: 10, oldText: '앞으로 아침엔 공부 안 해',
  newContextId: 11, newText: '앞으로는 아침에도 할게' };
const KEPT_BOTH = { kind: 'KEPT_BOTH', oldContextId: 10, oldText: '앞으로 아침엔 공부 안 함', newContextId: 12,
  newText: '이번 주는 아침도 가능', newScopeLabel: '12/7~12/13' };
const ARCHIVED = { kind: 'ARCHIVED', changeId: 32, oldContextId: 13, oldText: '이번 초안만 가볍게', quote: '그거 잊어줘' };

describe('ConsultUnderstandingCard — 바뀐 기억(22번 §12)', () => {
  it('바꿈·둘 다 남김·거둠을 한 줄씩, 접지 않고 보여 준다', () => {
    renderCard({ lines: [], changes: [REPLACED, KEPT_BOTH, ARCHIVED] });

    const list = screen.getByRole('list', { name: '바뀐 기억' });
    expect(within(list).getByText("'앞으로 아침엔 공부 안 해' → '앞으로는 아침에도 할게'")).toBeInTheDocument();
    expect(within(list).getByText("'앞으로 아침엔 공부 안 함'은 그대로 두고 '이번 주는 아침도 가능'을 더했어요 · 12/7~12/13"))
      .toBeInTheDocument();
    expect(within(list).getByText("'이번 초안만 가볍게'를 거뒀어요 (말씀: \"그거 잊어줘\")")).toBeInTheDocument();
    // 둘 다 남김은 되돌릴 것이 없다.
    expect(within(list).getAllByRole('button', { name: /^되돌리기:/ })).toHaveLength(2);
  });

  it('[되돌리기]는 그 변경을 되돌리고, 되돌릴 수 없으면 서버의 이유를 남긴다', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, message: '이 기억은 되돌릴 수 없어요' });
    renderCard({ lines: [], changes: [REPLACED, ARCHIVED], onUndo });

    await user.click(screen.getByRole('button', { name: '되돌리기: 앞으로 아침엔 공부 안 해' }));
    expect(onUndo).toHaveBeenCalledWith(REPLACED);
    expect(await screen.findByText('되돌렸어요')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '되돌리기: 앞으로 아침엔 공부 안 해' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '되돌리기: 이번 초안만 가볍게' }));
    expect(await screen.findByText('이 기억은 되돌릴 수 없어요')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '되돌리기: 이번 초안만 가볍게' })).toBeInTheDocument();
  });

  it('기간 한정으로 기억한 줄에만 [앞으로도]가 있고, 누르면 그 줄을 넘긴다(채우기는 패널이 한다)', async () => {
    const user = userEvent.setup();
    const onKeep = vi.fn();
    const scoped = { id: '41', source: 'MEMORY', text: '이번 주는 아침도 해도 돼', evidenceType: 'STATED',
      scopeLabel: '12/7~12/13', scopeStart: '2026-12-07', scopeEnd: '2026-12-13', isNew: true };
    const always = { id: '42', source: 'MEMORY', text: '평일엔 9시부터 근무', evidenceType: 'STATED', isNew: true };
    const brief = { id: 'b1', source: 'BRIEF', text: '이번 초안은 가볍게', evidenceType: 'STATED',
      scopeStart: '2026-12-07' };
    renderCard({ lines: [scoped, always, brief], changes: [], onKeep });

    await user.click(screen.getByRole('button', { name: /내가 이해한 내용/ }));
    expect(screen.getAllByRole('button', { name: /^앞으로도:/ })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: '앞으로도: 이번 주는 아침도 해도 돼' }));
    expect(onKeep).toHaveBeenCalledWith(scoped);
  });

  it('함께 되돌린 변경과 보관된 새 기억의 줄도 곧바로 되돌린 것으로 맞춘다', async () => {
    const user = userEvent.setup();
    const progress = { kind: 'REPLACED', changeId: 31, oldContextId: 10, oldText: 'Unit 4까지 나감', newContextId: 11,
      newText: 'Unit 5까지 나감' };
    const twin = { kind: 'REPLACED', changeId: 33, oldContextId: 12, oldText: 'Unit 4 끝남', newContextId: 11,
      newText: 'Unit 5까지 나감' };
    const kept = { kind: 'KEPT_BOTH', oldContextId: 14, oldText: '평일엔 한 시간만', newContextId: 11,
      newText: 'Unit 5까지 나감' };
    const other = { kind: 'ARCHIVED', changeId: 34, oldContextId: 15, oldText: '이번 초안만 가볍게', quote: '잊어줘' };
    const line = { id: '11', source: 'MEMORY', text: 'Unit 5까지 나감', evidenceType: 'STATED', isNew: true,
      scopeStart: '2026-12-07', scopeEnd: '2026-12-13' };
    const onUndo = vi.fn().mockResolvedValue({ ok: true, archivedContextId: 11, undoneChangeIds: [31, 33] });
    renderCard({ lines: [line], changes: [progress, twin, kept, other], onUndo, onKeep: vi.fn() });

    await user.click(screen.getByRole('button', { name: '되돌리기: Unit 4까지 나감' }));

    const list = screen.getByRole('list', { name: '바뀐 기억' });
    expect(await within(list).findAllByText('되돌렸어요')).toHaveLength(3); // 두 교체 + 보관된 새 기억을 더한 줄
    // 함께 되돌리지 않은 변경은 그대로 되돌릴 수 있다.
    expect(within(list).getAllByRole('button', { name: /^되돌리기:/ })).toHaveLength(1);
    expect(within(list).getByRole('button', { name: '되돌리기: 이번 초안만 가볍게' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /내가 이해한 내용/ }));
    const section = screen.getByRole('region', { name: '내가 이해한 내용' });
    expect(within(section).queryByRole('button', { name: '조금 달라요' })).not.toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /^앞으로도:/ })).not.toBeInTheDocument();
  });

  it('보관된 기억을 고치던 중이면 편집을 닫고, 접힌 요약에서도 빼며, 늦게 온 실패가 되돌림을 덮지 않는다', async () => {
    const user = userEvent.setup();
    const progress = { kind: 'REPLACED', changeId: 31, oldContextId: 10, oldText: 'Unit 4까지 나감', newContextId: 11,
      newText: 'Unit 5까지 나감' };
    const twin = { kind: 'REPLACED', changeId: 33, oldContextId: 12, oldText: 'Unit 4 끝남', newContextId: 11,
      newText: 'Unit 5까지 나감' };
    const line = { id: '11', source: 'MEMORY', text: 'Unit 5까지 나감', evidenceType: 'STATED', isNew: true };
    let finishSlow;
    const onUndo = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { finishSlow = resolve; }))
      .mockResolvedValueOnce({ ok: true, archivedContextId: 11, undoneChangeIds: [31, 33] });
    renderCard({ lines: [line], changes: [progress, twin], onUndo, onEdit: vi.fn() });

    await user.click(screen.getByRole('button', { name: /내가 이해한 내용/ }));
    await user.click(screen.getByRole('button', { name: '조금 달라요' }));
    expect(screen.getByRole('textbox', { name: '고친 내용' })).toBeInTheDocument();

    // 둘째 줄을 먼저 눌러 둔다(응답이 늦다) — 그사이 첫 줄의 되돌리기가 묶음을 모두 되돌린다.
    await user.click(screen.getByRole('button', { name: '되돌리기: Unit 4 끝남' }));
    await user.click(screen.getByRole('button', { name: '되돌리기: Unit 4까지 나감' }));
    const list = screen.getByRole('list', { name: '바뀐 기억' });
    expect(await within(list).findAllByText('되돌렸어요')).toHaveLength(2);
    expect(screen.queryByRole('textbox', { name: '고친 내용' })).not.toBeInTheDocument();

    finishSlow({ ok: false, message: '이 기억은 되돌릴 수 없어요' });
    await waitFor(() => expect(onUndo).toHaveBeenCalledTimes(2));
    expect(within(list).getAllByText('되돌렸어요')).toHaveLength(2);
    expect(screen.queryByText('이 기억은 되돌릴 수 없어요')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /내가 이해한 내용/ })); // 접는다
    expect(screen.getByText(/· 되돌렸어요/)).toBeInTheDocument();
    expect(screen.queryByText(/· Unit 5까지 나감/)).not.toBeInTheDocument();
  });

  it('고친 뒤에도 기간 한정 줄의 [앞으로도]는 남고, 고친 말을 넘긴다', async () => {
    const user = userEvent.setup();
    const onKeep = vi.fn();
    const onEdit = vi.fn().mockResolvedValue({ ok: true });
    const scoped = { id: '41', source: 'MEMORY', text: '이번 주는 아침도 해도 돼', evidenceType: 'STATED',
      scopeLabel: '12/7~12/13', scopeStart: '2026-12-07', scopeEnd: '2026-12-13', isNew: true };
    renderCard({ lines: [scoped], changes: [], onKeep, onEdit });

    await user.click(screen.getByRole('button', { name: /내가 이해한 내용/ }));
    await user.click(screen.getByRole('button', { name: '조금 달라요' }));
    const box = screen.getByRole('textbox', { name: '고친 내용' });
    await user.clear(box);
    await user.type(box, '이번 주는 아침 9시부터 해도 돼');
    await user.click(screen.getByRole('button', { name: /이렇게 고치기/ }));

    expect(await screen.findByText('고쳤어요')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '앞으로도: 이번 주는 아침 9시부터 해도 돼' }));
    expect(onKeep).toHaveBeenCalledWith(expect.objectContaining({ id: '41', text: '이번 주는 아침 9시부터 해도 돼' }));
  });

  it('이해한 내용도 바뀐 기억도 없으면 그리지 않는다', () => {
    const { container } = renderCard({ lines: [], changes: [] });
    expect(container.querySelector('.consult-understanding')).toBeNull();
  });

  it('조사는 마지막 글자의 받침을 따른다', () => {
    expect(changeText({ kind: 'ARCHIVED', oldText: '아침엔 공부 안 함' })).toBe("'아침엔 공부 안 함'을 거뒀어요");
    expect(changeText({ kind: 'ARCHIVED', oldText: '이번 주는 쉬어' })).toBe("'이번 주는 쉬어'를 거뒀어요");
    expect(changeText({ kind: 'ARCHIVED', oldText: 'Unit 3' })).toBe("'Unit 3'을(를) 거뒀어요");
    expect(changeText({ kind: 'UNKNOWN', oldText: 'x' })).toBeNull();
  });
});
