/**
 * (2026-12-07, 설계 22번 §12) 상담 턴이 실어 온 "바뀐 기억"을 상담 카드가 그리고, [되돌리기]·[앞으로도]가 패널을 거쳐
 * 서버·입력창에 닿는지. 카드 자체의 글·조사는 ConsultUnderstandingCard.test.jsx가 본다.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AiPanel from './AiPanel.jsx';
import { conversationAPI, consultContextAPI } from '../api/api.js';
import { resetDismissed } from './dismissedDrafts.js';

vi.mock('../api/api.js', () => ({
  conversationAPI: {
    list: vi.fn(), getMessages: vi.fn(), getContextSuggestions: vi.fn(), getScheduleSuggestions: vi.fn(),
    create: vi.fn(), sendMessage: vi.fn(), delete: vi.fn(),
  },
  proposalAPI: { get: vi.fn() },
  contextSuggestionAPI: { apply: vi.fn(), dismiss: vi.fn() },
  consultContextAPI: { update: vi.fn(), openingQuestions: vi.fn(), restoreChange: vi.fn() },
  planAPI: { loadDraft: vi.fn() },
}));

const SCOPE = {
  kind: 'consult', courseId: null, conversationScope: 'PLAN', label: '전체 프로젝트 계획 상담',
  placeholder: '상황을 이야기해 주세요', emptyHint: '편하게 이야기해 주세요.',
};

function streamTurn(consult) {
  conversationAPI.sendMessage.mockImplementationOnce(async (_id, _payload, { onEvent }) => {
    onEvent('message.started', {});
    onEvent('message.completed', {
      responseType: 'CHAT', reply: '알겠어요.', userMessageId: 5, assistantMessageId: 6, quickReplies: [], consult,
    });
  });
}

async function start(user, props = {}) {
  const view = render(<AiPanel scope={SCOPE} variant="workspace" {...props} />);
  await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
  await user.type(screen.getByRole('textbox'), '앞으로는 아침에도 공부할게');
  await user.click(screen.getByRole('button', { name: '보내기' }));
  return view;
}

const REPLACED = { kind: 'REPLACED', changeId: 31, oldContextId: 10, oldText: '앞으로 아침엔 공부 안 해',
  newContextId: 11, newText: '앞으로는 아침에도 공부할게' };

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  resetDismissed();
  conversationAPI.list.mockResolvedValue([]);
  conversationAPI.create.mockResolvedValue({ conversationId: 1 });
  conversationAPI.getContextSuggestions.mockResolvedValue([]);
  conversationAPI.getScheduleSuggestions.mockResolvedValue([]);
  consultContextAPI.openingQuestions.mockResolvedValue([]);
});

describe('상담 카드의 바뀐 기억', () => {
  it('이해한 내용이 없어도 바뀐 기억이 있으면 카드를 그리고, 기억 화면을 다시 읽게 알린다', async () => {
    const user = userEvent.setup();
    const onMemoryChanged = vi.fn();
    streamTurn({ question: null, understanding: [], direction: null, changes: [REPLACED] });
    await start(user, { onMemoryChanged });

    const card = await screen.findByRole('region', { name: '내가 이해한 내용' });
    expect(within(card).getByText("'앞으로 아침엔 공부 안 해' → '앞으로는 아침에도 공부할게'")).toBeInTheDocument();
    expect(onMemoryChanged).toHaveBeenCalled();
  });

  it('[되돌리기]는 그 변경 번호로 되돌리고, 되돌렸다고 말한다', async () => {
    const user = userEvent.setup();
    const onMemoryChanged = vi.fn();
    consultContextAPI.restoreChange.mockResolvedValue({ changeId: 31 });
    streamTurn({ question: null, understanding: [], direction: null, changes: [REPLACED] });
    await start(user, { onMemoryChanged });
    onMemoryChanged.mockClear();

    const card = await screen.findByRole('region', { name: '내가 이해한 내용' });
    await user.click(within(card).getByRole('button', { name: '되돌리기: 앞으로 아침엔 공부 안 해' }));

    expect(consultContextAPI.restoreChange).toHaveBeenCalledWith(31);
    expect(await within(card).findByText('되돌렸어요')).toBeInTheDocument();
    expect(onMemoryChanged).toHaveBeenCalled();
  });

  it('서버가 묶음으로 함께 되돌린 줄도 카드에서 되돌린 것으로 맞춘다', async () => {
    const user = userEvent.setup();
    const twin = { kind: 'REPLACED', changeId: 33, oldContextId: 12, oldText: '아침엔 쉬기',
      newContextId: 11, newText: '앞으로는 아침에도 공부할게' };
    consultContextAPI.restoreChange.mockResolvedValue({ changeId: 31, archivedContextId: 11, undoneChangeIds: [31, 33] });
    streamTurn({ question: null, understanding: [], direction: null, changes: [REPLACED, twin] });
    await start(user);

    const card = await screen.findByRole('region', { name: '내가 이해한 내용' });
    await user.click(within(card).getByRole('button', { name: '되돌리기: 앞으로 아침엔 공부 안 해' }));

    expect(consultContextAPI.restoreChange).toHaveBeenCalledTimes(1);
    expect(await within(card).findAllByText('되돌렸어요')).toHaveLength(2);
    expect(within(card).queryByRole('button', { name: /^되돌리기:/ })).not.toBeInTheDocument();
  });

  it('[앞으로도]는 입력창에 채우기만 하고 보내지 않는다(쓰던 글은 지우지 않는다)', async () => {
    const user = userEvent.setup();
    streamTurn({ question: null, direction: null, changes: [], understanding: [
      { id: '41', source: 'MEMORY', text: '이번 주는 아침도 해도 돼', evidenceType: 'STATED', scopeLabel: '12/7~12/13',
        scopeStart: '2026-12-07', scopeEnd: '2026-12-13', isNew: true },
    ] });
    await start(user);

    const card = await screen.findByRole('region', { name: '내가 이해한 내용' });
    await user.click(within(card).getByRole('button', { name: /내가 이해한 내용/ }));
    const input = screen.getByPlaceholderText(SCOPE.placeholder);
    await user.type(input, '참고로');
    await user.click(within(card).getByRole('button', { name: '앞으로도: 이번 주는 아침도 해도 돼' }));

    expect(input.value).toContain('참고로');
    expect(input.value).toContain('앞으로도 이렇게 해 줘: 이번 주는 아침도 해도 돼');
    expect(input).toHaveFocus();
    expect(conversationAPI.sendMessage).toHaveBeenCalledTimes(1); // 처음 보낸 말뿐
  });
});
