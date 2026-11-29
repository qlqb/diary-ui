/**
 * 같이 공부 작업 공간에서 AI 패널이 지키는 것.
 *
 *  - 범위가 실행 항목을 싣고 있으면(scope.focusExecutionItemId) 모든 턴에 그 id를 함께 보낸다 —
 *    서버가 "지금 하는 항목"의 할 일·자료 위치를 그 턴에 싣는다. 싣고 있지 않으면 필드 자체를 보내지 않는다.
 *  - 대화 머리에 돌아갈 곳이 있고, 누르면 셸에 알린다. 좁은 화면용 [할 일·자료] 버튼도 여기에 선다.
 *  - 대화는 그 과목의 대화다(프로젝트 화면과 같은 범위로 목록을 읽는다).
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AiPanel from './AiPanel.jsx';
import { conversationAPI } from '../api/api.js';

vi.mock('../api/api.js', () => ({
  conversationAPI: {
    list: vi.fn(), getMessages: vi.fn(), getContextSuggestions: vi.fn(),
    create: vi.fn(), sendMessage: vi.fn(), delete: vi.fn(),
  },
  proposalAPI: { get: vi.fn() },
  contextSuggestionAPI: { apply: vi.fn(), dismiss: vi.fn() },
  consultPhotoAPI: { list: vi.fn().mockResolvedValue([]), upload: vi.fn(), remove: vi.fn() },
  materialStoreAPI: { file: vi.fn() },
}));

const STUDY_SCOPE = {
  kind: 'project',
  courseId: 3,
  conversationScope: 'PLAN',
  label: '자료구조 · 스택 응용 문제 3개 풀기',
  focusExecutionItemId: 501,
  placeholder: '막힌 곳을 말하거나 교재 사진을 올려 보세요',
  emptyHint: '이 항목을 하는 동안 옆에서 같이 봐요.',
};

beforeEach(() => {
  vi.clearAllMocks();
  conversationAPI.list.mockResolvedValue([]);
  conversationAPI.getContextSuggestions.mockResolvedValue([]);
  conversationAPI.create.mockResolvedValue({ conversationId: 7 });
  conversationAPI.sendMessage.mockImplementation(async (_id, _payload, { onEvent }) => {
    onEvent('message.started', {});
    onEvent('message.completed', { responseType: 'CHAT', reply: '같이 봐요.', userMessageId: 1, assistantMessageId: 2, quickReplies: [] });
  });
});

async function send(user, text) {
  await user.type(screen.getByPlaceholderText(/막힌 곳을 말하거나|물어보세요/), text);
  await user.keyboard('{Enter}');
  await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalled());
  return conversationAPI.sendMessage.mock.calls[0][1];
}

describe('같이 공부 대화', () => {
  it('그 과목의 대화로 붙고, 턴마다 지금 하는 실행 항목을 함께 보낸다', async () => {
    const user = userEvent.setup();
    render(<AiPanel scope={STUDY_SCOPE} variant="workspace" study={{ backLabel: '오늘', onBack: vi.fn(), onOpenPane: null }} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalledWith(3, 'PLAN'));

    const payload = await send(user, '3.5번에서 막혔어');

    expect(payload.message).toBe('3.5번에서 막혔어');
    expect(payload.focusExecutionItemId).toBe(501);
    expect(conversationAPI.create).toHaveBeenCalledWith('PLAN', 3);
  });

  it('실행 항목이 없는 범위(주제·평소 대화)는 그 필드를 보내지 않는다', async () => {
    const user = userEvent.setup();
    render(<AiPanel scope={{ ...STUDY_SCOPE, focusExecutionItemId: null, placeholder: '무엇이든 물어보세요' }} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());

    const payload = await send(user, '스택이 뭐야');

    expect(payload).not.toHaveProperty('focusExecutionItemId');
  });

  it('머리에 돌아갈 곳과 [할 일·자료]가 있고, 평소에는 없다', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    const onOpenPane = vi.fn();
    const { unmount } = render(
      <AiPanel scope={STUDY_SCOPE} variant="workspace" study={{ backLabel: '오늘', onBack, onOpenPane }} />,
    );
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());

    expect(screen.getByRole('complementary', { name: '같이 공부 대화' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '오늘' }));
    expect(onBack).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '할 일·자료' }));
    expect(onOpenPane).toHaveBeenCalled();
    // 처음 열면 이 항목에 맞는 첫 말을 권한다.
    expect(screen.getByRole('button', { name: '어디서부터 볼지 같이 정하자' })).toBeInTheDocument();
    unmount();

    render(<AiPanel scope={{ ...STUDY_SCOPE, focusExecutionItemId: null }} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: '할 일·자료' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: '같이 공부 대화' })).not.toBeInTheDocument();
  });
});
