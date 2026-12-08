/**
 * 대화 삭제의 계약을 고정한다.
 *
 * 가장 중요한 것: 지금 보고 있는 대화를 지우면 화면에 그 대화의 흔적이 하나도 남지 않아야
 * 한다. 이력이 남아 있으면 "지웠는데 아직 보인다"가 되고, 진행 중이던 스트림이 살아 있으면
 * 지운 대화에 응답이 계속 흘러든다.
 *
 * 그리고 행 전체가 button이면 삭제 button을 그 안에 중첩하게 된다 — 열기와 삭제는 각각
 * 독립된 조작이어야 한다.
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import AiPanel from './AiPanel.jsx';
import { conversationAPI } from '../api/api.js';

vi.mock('../api/api.js', () => ({
  conversationAPI: {
    list: vi.fn(), getMessages: vi.fn(), getContextSuggestions: vi.fn(),
    create: vi.fn(), sendMessage: vi.fn(), delete: vi.fn(),
  },
  proposalAPI: { get: vi.fn() },
  contextSuggestionAPI: { apply: vi.fn(), dismiss: vi.fn() },
}));

const SCOPE = {
  kind: 'today',
  courseId: null,
  conversationScope: 'TODAY',
  label: '오늘 실행과 일정',
  placeholder: '지금 상황을 말해주세요',
  emptyHint: '편하게 이야기해보세요.',
};

const CONV_A = { conversationId: 1, title: '늦게 일어났어', lastMessageAt: '2026-08-15T10:00:00', pendingProposalCount: 0 };
const CONV_B = { conversationId: 2, title: '내일 계획', lastMessageAt: '2026-08-14T10:00:00', pendingProposalCount: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  conversationAPI.getContextSuggestions.mockResolvedValue([]);
  conversationAPI.delete.mockResolvedValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/*
 * Today, Schedule and "all" conversations all have courseId=null. Without the scope
 * filter the Today tab reopened the most recent Schedule conversation. The panel must
 * always send its own conversationScope when listing.
 */
it('lists conversations with the current screen scope, never by courseId alone', async () => {
  conversationAPI.list.mockResolvedValue([]);
  render(<AiPanel scope={SCOPE} />);
  await waitFor(() => expect(conversationAPI.list).toHaveBeenCalledWith(null, 'TODAY'));
  expect(conversationAPI.list).not.toHaveBeenCalledWith(null);
});

/*
 * 기간 계획: OFFER 버튼의 type이 경로를 정한다. CREATE_PERIOD_PLAN이면 버튼이 들고 있던
 * 기간·강도·대상 프로젝트를 그대로 되돌려 보내고, 돌아온 초안(period_plan.ready)은 일반
 * 제안(onProposal)이 아니라 onPeriodPlan으로 검토 화면에 넘긴다.
 */
describe('기간 계획 OFFER와 강도 선택지', () => {
  function streamOffer(offerAction, completedExtra = {}) {
    conversationAPI.sendMessage.mockImplementationOnce(async (_id, _payload, { onEvent }) => {
      onEvent('message.started', {});
      onEvent('message.delta', { text: '이번 주 남은 기간으로 잡아볼까요?' });
      if (offerAction) onEvent('offer.ready', { offerAction });
      onEvent('message.completed', {
        responseType: offerAction ? 'OFFER' : 'CHAT', reply: '이번 주 남은 기간으로 잡아볼까요?',
        userMessageId: 5, assistantMessageId: 6, quickReplies: [], ...completedExtra,
      });
    });
  }

  // (2026-11-28) 예전에는 전제 목록을 보이고 [이 내용으로 계획 초안 만들기]를 눌러야 했다(누르면 offerMessageId로 전제 승인).
  // 이제 전제 목록 없이, 기간 계획 OFFER가 오면 같은 처리기로 한 번만 바로 초안을 만든다. 전제 승인용 offerMessageId는 그대로 싣는다.
  it('기간 계획 OFFER가 오면 전제 목록 없이 바로 한 번만 초안을 만들고, 전제 승인용 offerMessageId를 싣는다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    const offer = {
      type: 'CREATE_PERIOD_PLAN', label: '이 내용으로 계획 초안 만들기',
      periodStartDate: '2026-11-18', periodEndDate: '2026-11-18', intensity: 'NORMAL', courseIds: [],
      premises: [
        { id: 1, text: '웹서버프로그래밍은 JSTL부터 역순으로 본다.' },
        { id: 2, text: '센서활용프로그래밍은 적외선 센서 활용부터 역순으로 본다.' },
      ],
    };
    streamOffer(offer, { offerAction: offer });
    conversationAPI.sendMessage.mockImplementationOnce(async (_id, _payload, { onEvent }) => {
      onEvent('message.started', {});
      onEvent('message.completed', { responseType: 'PROPOSAL', reply: '초안을 만들었어요.', userMessageId: 7, assistantMessageId: 8 });
    });

    const view = render(<AiPanel scope={SCOPE} onPeriodPlan={vi.fn()} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await sendFirstMessage(user);

    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalledTimes(2));
    expect(conversationAPI.sendMessage.mock.calls[1][1].requestedAction).toBe('CREATE_PERIOD_PLAN');
    expect(conversationAPI.sendMessage.mock.calls[1][1].offerMessageId).toBe(6);
    expect(screen.queryByRole('group', { name: '이 전제로 만들어요' })).not.toBeInTheDocument();
    expect(screen.queryByText(/다르면 누르기 전에/)).not.toBeInTheDocument();

    // 다시 그려도 또 만들지 않는다.
    view.rerender(<AiPanel scope={SCOPE} onPeriodPlan={vi.fn()} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(conversationAPI.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('전제가 없는 제안은 전제 묶음을 그리지 않는다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    streamOffer({
      type: 'CREATE_PERIOD_PLAN', label: '이 내용으로 계획 초안 만들기',
      periodStartDate: '2026-09-04', periodEndDate: '2026-09-06', intensity: 'FOCUSED', courseIds: [36],
    });

    render(<AiPanel scope={SCOPE} onPeriodPlan={vi.fn()} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await sendFirstMessage(user);

    await screen.findByRole('button', { name: '이 내용으로 계획 초안 만들기' });
    expect(screen.queryByRole('group', { name: '이 전제로 만들어요' })).not.toBeInTheDocument();
  });

  async function sendFirstMessage(user) {
    await user.type(screen.getByRole('textbox'), '이번 주 계획 짜줘');
    await user.click(screen.getByRole('button', { name: '보내기' }));
  }

  it('CREATE_PERIOD_PLAN OFFER는 기간·강도·프로젝트를 되돌려 보내 바로 초안을 만들고 초안은 onPeriodPlan으로 간다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    const onPeriodPlan = vi.fn();
    const onProposal = vi.fn();
    streamOffer({
      type: 'CREATE_PERIOD_PLAN', label: '이 내용으로 계획 초안 만들기',
      periodStartDate: '2026-09-04', periodEndDate: '2026-09-06', intensity: 'FOCUSED', courseIds: [36],
    });
    const draft = { proposalId: 77, proposal: { proposalId: 77, items: [{ proposalItemId: 1 }, { proposalItemId: 2 }] } };
    conversationAPI.sendMessage.mockImplementationOnce(async (_id, _payload, { onEvent }) => {
      onEvent('message.started', {});
      onEvent('period_plan.ready', draft);
      onEvent('message.completed', {
        responseType: 'PROPOSAL', reply: '초안을 만들었어요.', proposalId: 77, userMessageId: 7, assistantMessageId: 8,
        periodPlanDraft: draft, quickReplies: [],
      });
    });

    render(<AiPanel scope={SCOPE} onPeriodPlan={onPeriodPlan} onProposal={onProposal} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await sendFirstMessage(user);

    // (2026-11-28) 누르지 않아도 같은 처리기로 바로 만든다.
    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalledTimes(2));
    const payload = conversationAPI.sendMessage.mock.calls[1][1];
    expect(payload.requestedAction).toBe('CREATE_PERIOD_PLAN');
    expect(payload.sourceMessageId).toBe(5);
    expect(payload.periodPlan).toEqual({
      periodStartDate: '2026-09-04', periodEndDate: '2026-09-06', intensity: 'FOCUSED', courseIds: [36],
    });
    await waitFor(() => expect(onPeriodPlan).toHaveBeenCalledWith(draft));
    expect(onProposal).not.toHaveBeenCalled();
    expect(await screen.findByText(/계획 초안 2개를 계획 화면에 표시했어요/)).toBeInTheDocument();
  });

  it('일반 OFFER(CREATE_PROPOSAL)는 카드가 보여준 기간을 그대로 되돌려 보낸다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    streamOffer({
      type: 'CREATE_PROPOSAL', label: '이 내용으로 계획 초안 만들기',
      periodStartDate: '2026-09-05', periodEndDate: '2026-09-13',
    });
    conversationAPI.sendMessage.mockImplementationOnce(async () => {});

    render(<AiPanel scope={SCOPE} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await sendFirstMessage(user);

    // 누르기 전에 기간이 보여야 한다 — 날짜를 보고 누른 것만 승인이다.
    expect(await screen.findByText(/계획 기간 9\/5~9\/13/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: '이 내용으로 계획 초안 만들기' }));

    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalledTimes(2));
    const payload = conversationAPI.sendMessage.mock.calls[1][1];
    expect(payload.requestedAction).toBe('CREATE_PROPOSAL');
    expect(payload.sourceMessageId).toBe(5);
    expect(payload.periodStartDate).toBe('2026-09-05');
    expect(payload.periodEndDate).toBe('2026-09-13');
    expect(payload).not.toHaveProperty('periodPlan');
  });

  it('하루짜리 OFFER는 기간을 한 날짜로 보여준다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    streamOffer({
      type: 'CREATE_PROPOSAL', label: '이 내용으로 계획 초안 만들기',
      periodStartDate: '2026-09-05', periodEndDate: '2026-09-05',
    });

    render(<AiPanel scope={SCOPE} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await sendFirstMessage(user);

    expect(await screen.findByText('계획 기간 9/5')).toBeInTheDocument();
  });

  it('강도 질문의 선택지를 누르면 그 문장을 일반 메시지로 보낸다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    // (2026-11-29) 예전 선택지는 가볍게 / 보통 / 집중이었다. 이제 네 단계 이름이다.
    streamOffer(null, { reply: '어느 정도로 채울까요?', quickReplies: ['꽉 채우기', '많이', '적당히', '널널하게'] });
    conversationAPI.sendMessage.mockImplementationOnce(async () => {});

    render(<AiPanel scope={SCOPE} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await sendFirstMessage(user);

    await user.click(await screen.findByRole('button', { name: '많이' }));

    await waitFor(() => expect(conversationAPI.sendMessage).toHaveBeenCalledTimes(2));
    const payload = conversationAPI.sendMessage.mock.calls[1][1];
    expect(payload).toMatchObject({ message: '많이', requestedAction: 'AUTO' });
    expect(screen.queryByRole('button', { name: '널널하게' })).not.toBeInTheDocument();
  });
});

/**
 * 대화 목록 화면까지 열어준다. 이 시점까지 conversationAPI.list는 두 번 불린다
 * (scope 진입 시 한 번, 목록 화면을 열 때 한 번) — 삭제 후의 목록은 이 함수가 끝난 뒤
 * mockResolvedValue로 바꿔서 지정한다.
 */
async function openList(user, props = {}) {
  render(<AiPanel scope={SCOPE} {...props} />);
  await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
  await user.click(screen.getByRole('button', { name: '대화 목록' }));
  return screen.findByRole('button', { name: /늦게 일어났어/ });
}

describe('대화 목록의 삭제 액션', () => {
  it('열기와 삭제를 각각 조작할 수 있고 button을 중첩하지 않는다', async () => {
    conversationAPI.list.mockResolvedValue([CONV_A, CONV_B]);
    conversationAPI.getMessages.mockResolvedValue([]);
    const user = userEvent.setup();
    await openList(user);

    const deleteButtons = screen.getAllByRole('button', { name: '대화 삭제' });
    expect(deleteButtons).toHaveLength(2);
    // 삭제 버튼이 대화 열기 버튼 안에 들어있으면 안 된다.
    deleteButtons.forEach((btn) => {
      expect(btn.closest('button')).toBe(btn);
    });
  });

  it('확인을 거절하면 아무것도 지우지 않는다', async () => {
    conversationAPI.list.mockResolvedValue([CONV_A, CONV_B]);
    conversationAPI.getMessages.mockResolvedValue([]);
    window.confirm.mockReturnValue(false);
    const user = userEvent.setup();
    await openList(user);

    await user.click(screen.getAllByRole('button', { name: '대화 삭제' })[1]);

    expect(conversationAPI.delete).not.toHaveBeenCalled();
  });

  it('비활성 대화를 지우면 그 대화만 목록에서 사라지고 보고 있던 대화는 그대로다', async () => {
    conversationAPI.list.mockResolvedValue([CONV_A, CONV_B]);
    conversationAPI.getMessages.mockResolvedValue([
      { messageId: 11, role: 'USER', content: '늦게 일어났어', responseType: null, proposalId: null },
    ]);
    const user = userEvent.setup();
    await openList(user);

    conversationAPI.list.mockResolvedValue([CONV_A]);
    await user.click(screen.getAllByRole('button', { name: '대화 삭제' })[1]);

    await waitFor(() => expect(conversationAPI.delete).toHaveBeenCalledWith(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: /내일 계획/ })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /늦게 일어났어/ })).toBeInTheDocument();
    // 보고 있던 대화(A)를 다시 읽지 않는다 — 활성 대화는 건드리지 않았다.
    expect(conversationAPI.getMessages).toHaveBeenCalledTimes(1);
  });
});

describe('보고 있는 대화를 삭제할 때', () => {
  it('다른 대화가 있으면 가장 최근 대화를 열고 지운 대화 이력은 남기지 않는다', async () => {
    conversationAPI.list.mockResolvedValue([CONV_A, CONV_B]);
    conversationAPI.getMessages
      .mockResolvedValueOnce([{ messageId: 11, role: 'USER', content: '지운 대화의 말', responseType: null, proposalId: null }])
      .mockResolvedValue([{ messageId: 21, role: 'USER', content: '남은 대화의 말', responseType: null, proposalId: null }]);
    const user = userEvent.setup();
    await openList(user);

    conversationAPI.list.mockResolvedValue([CONV_B]);
    // A가 활성 대화다(목록 첫 항목이 자동 선택된다).
    await user.click(screen.getAllByRole('button', { name: '대화 삭제' })[0]);

    await waitFor(() => expect(conversationAPI.delete).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.getByText('남은 대화의 말')).toBeInTheDocument());
    expect(screen.queryByText('지운 대화의 말')).not.toBeInTheDocument();
  });

  it('남은 대화가 없으면 새 대화 준비 상태가 되고 이력·초안이 화면에 남지 않는다', async () => {
    conversationAPI.list.mockResolvedValue([CONV_A]);
    conversationAPI.getMessages.mockResolvedValue([
      { messageId: 11, role: 'USER', content: '지운 대화의 말', responseType: null, proposalId: null },
    ]);
    const onDiscardDraft = vi.fn();
    const user = userEvent.setup();
    await openList(user, {
      draft: { proposalId: 5, cards: [{ proposalItemId: 51, excluded: false }] },
      onDiscardDraft,
    });

    conversationAPI.list.mockResolvedValue([]);
    await user.click(screen.getByRole('button', { name: '대화 삭제' }));

    await waitFor(() => expect(conversationAPI.delete).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.getByText(SCOPE.emptyHint)).toBeInTheDocument());
    expect(screen.queryByText('지운 대화의 말')).not.toBeInTheDocument();
    // 지운 대화가 만든 적용 전 초안도 함께 치운다.
    expect(onDiscardDraft).toHaveBeenCalled();
  });

  it('삭제에 실패하면 대화를 그대로 두고 오류만 알린다', async () => {
    conversationAPI.list.mockResolvedValue([CONV_A]);
    conversationAPI.getMessages.mockResolvedValue([
      { messageId: 11, role: 'USER', content: '지우려던 대화', responseType: null, proposalId: null },
    ]);
    conversationAPI.delete.mockRejectedValue(new Error('삭제하지 못했습니다.'));
    const user = userEvent.setup();
    await openList(user);

    await user.click(screen.getByRole('button', { name: '대화 삭제' }));

    await waitFor(() => expect(screen.getByText('삭제하지 못했습니다.')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /늦게 일어났어/ })).toBeInTheDocument();
  });
});

/*
 * (2026-11-28) 기억 후보 중 CONFIRM("이 정보, 지금도 맞나요?")·MARK_STALE 카드는 답해도 바뀌는 것이 없어 그리지 않는다.
 * 저장이 일어나는 ADD·SUPERSEDE·ARCHIVE는 그대로 저장 버튼과 함께 남는다.
 */
describe('기억 후보 카드', () => {
  it('CONFIRM·MARK_STALE은 그리지 않고 ADD는 저장 버튼과 함께 보인다', async () => {
    const user = userEvent.setup();
    conversationAPI.list.mockResolvedValue([]);
    conversationAPI.create.mockResolvedValue({ conversationId: 1 });
    conversationAPI.sendMessage.mockImplementationOnce(async (_id, _payload, { onEvent }) => {
      onEvent('message.started', {});
      onEvent('context.suggestions.ready', { suggestions: [
        { suggestionId: 1, operation: 'CONFIRM', targetContextContent: '평일 저녁엔 알바' },
        { suggestionId: 2, operation: 'MARK_STALE', targetContextContent: '주말엔 쉰다' },
        { suggestionId: 3, operation: 'ADD', proposedContent: '화요일엔 수영을 간다' },
      ] });
      onEvent('message.completed', { responseType: 'CHAT', reply: '알겠어요.', userMessageId: 5, assistantMessageId: 6, quickReplies: [] });
    });

    render(<AiPanel scope={SCOPE} />);
    await waitFor(() => expect(conversationAPI.list).toHaveBeenCalled());
    await user.type(screen.getByRole('textbox'), '화요일엔 수영 가');
    await user.click(screen.getByRole('button', { name: '보내기' }));

    expect(await screen.findByText('화요일엔 수영을 간다')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '기억해두기' })).toBeInTheDocument();
    expect(screen.queryByText('이 정보, 지금도 맞나요?')).not.toBeInTheDocument();
    expect(screen.queryByText('평일 저녁엔 알바')).not.toBeInTheDocument();
    expect(screen.queryByText('주말엔 쉰다')).not.toBeInTheDocument();
  });
});
