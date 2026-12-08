/**
 * 일정표에서 고른 일정을 AI 요청에 싣는 것.
 *
 *  - 일정 탭의 「입력창에 적기」는 글과 함께 고른 일정(id 목록·기간 끝)을 넘긴다. 패널은 글을 입력창에 적기만 하고(보내지 않는다),
 *    고른 일정은 입력창 위에 한 줄로 붙여 둔다.
 *  - 사용자가 보내면 그 턴에 selectedExecutionItemIds·replanUntilDate가 함께 간다 — 글만으로는 "고른 12개"가 무엇인지 서버가
 *    알 수 없다. 보낸 뒤에는 떼고, ×로 빼면 싣지 않는다.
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

const SCHEDULE_SCOPE = {
  kind: 'schedule',
  courseId: null,
  conversationScope: 'WEEK',
  label: '이번 주 일정',
  placeholder: '일정을 어떻게 바꿀지 말해 보세요',
  emptyHint: '일정에 대해 물어보세요.',
};

const PICKED = {
  executionItemIds: [13812, 13817, 13834],
  untilDate: '2026-12-06',
  label: '일정표에서 고른 일정 3개 · 12/6(일)까지',
};
const TEXT = '일정표에서 고른 일정 3개(2시간 41분)를 12/6(일)까지 다시 배치해줘.';

beforeEach(() => {
  vi.clearAllMocks();
  conversationAPI.list.mockResolvedValue([]);
  conversationAPI.getContextSuggestions.mockResolvedValue([]);
  conversationAPI.create.mockResolvedValue({ conversationId: 7 });
  conversationAPI.sendMessage.mockImplementation(async (_id, _payload, { onEvent }) => {
    onEvent('message.started', {});
    onEvent('message.completed', { responseType: 'CHAT', reply: '안을 올렸어요.', userMessageId: 1, assistantMessageId: 2, quickReplies: [] });
  });
});

async function renderWithPrefill(prefill) {
  render(<AiPanel scope={SCHEDULE_SCOPE} prefill={prefill} />);
  await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
  const input = screen.getByPlaceholderText(/일정을 어떻게 바꿀지/);
  await waitFor(() => expect(input).toHaveValue(prefill.text));
  return input;
}

describe('일정표에서 고른 일정', () => {
  it('글은 입력창에 적기만 하고, 고른 일정은 입력창 위에 붙는다 — 보내면 그 턴에 함께 실려 가고 떼어진다', async () => {
    const user = userEvent.setup();
    const input = await renderWithPrefill({ text: TEXT, nonce: 1, picked: PICKED });

    // 채우기만 한다 — 아직 아무것도 보내지 않았다.
    expect(conversationAPI.sendMessage).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: '같이 보낼 일정' })).toHaveTextContent('일정표에서 고른 일정 3개 · 12/6(일)까지');

    await user.click(input);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalled());

    const payload = conversationAPI.sendMessage.mock.calls[0][1];
    expect(payload.message).toBe(TEXT);
    expect(payload.selectedExecutionItemIds).toEqual([13812, 13817, 13834]);
    expect(payload.replanUntilDate).toBe('2026-12-06');
    // 서버가 받은 뒤에는 떼어진다 — 다음 글에 다시 실리지 않는다.
    await waitFor(() => expect(screen.queryByRole('group', { name: '같이 보낼 일정' })).not.toBeInTheDocument());
  });

  it('×로 빼면 글만 간다', async () => {
    const user = userEvent.setup();
    const input = await renderWithPrefill({ text: TEXT, nonce: 2, picked: PICKED });

    await user.click(screen.getByRole('button', { name: '고른 일정 빼기' }));
    expect(screen.queryByRole('group', { name: '같이 보낼 일정' })).not.toBeInTheDocument();
    await user.click(input);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalled());

    const payload = conversationAPI.sendMessage.mock.calls[0][1];
    expect(payload).not.toHaveProperty('selectedExecutionItemIds');
    expect(payload).not.toHaveProperty('replanUntilDate');
  });

  it('고른 일정 없이 온 글에는 아무것도 붙지 않는다', async () => {
    const user = userEvent.setup();
    const input = await renderWithPrefill({ text: '이번 주 일정 정리해줘', nonce: 3 });

    expect(screen.queryByRole('group', { name: '같이 보낼 일정' })).not.toBeInTheDocument();
    await user.click(input);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalled());

    expect(conversationAPI.sendMessage.mock.calls[0][1]).not.toHaveProperty('selectedExecutionItemIds');
  });
});
