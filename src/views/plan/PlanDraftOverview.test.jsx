/**
 * 초안 첫 화면 요약의 계약(PlanDraftReview 맨 위 — 계획 탭과 상담 작업 공간이 같은 것을 본다).
 *
 *  - 실제 제안량이 먼저고 예산은 상한일 뿐이다.
 *  - "검토하지 못함"은 "뺐다"가 아니다. 셋(못 봄 / 못 정함 / 이번에 뺌)을 각자의 말로 부른다.
 *  - 일정이 없어서 가정한 것과 일정을 못 읽은 것은 다른 사실이다.
 *  - 낡은 초안은 "이전 버전"이라고 표시하고 다시 만들게 한다.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { expandPlanItems, openPlanWhy } from '../../testing/planItems.js';
import PlanDraftReview from './PlanDraftReview.jsx';
import { planAPI, schedulePreviewAPI } from '../../api/api.js';

vi.mock('../../api/api.js', () => ({
  planAPI: { confirm: vi.fn(), draftProvenance: vi.fn(), saveReviewState: vi.fn() },
  schedulePreviewAPI: { get: vi.fn(), recompute: vi.fn() },
  topicAPI: { updateUserMark: vi.fn() },
}));

const PROJECTS = [
  {
    courseId: 6, courseTitle: '자료구조', disposition: 'INCLUDED', reason: '수업이 가장 빨라요', decidedBy: 'MODEL',
    materialState: 'TEXT_DELIVERED', itemCount: 2, itemMinutes: 100, sectionIds: [11], nextAction: null,
  },
  {
    courseId: 7, courseTitle: '빅데이터분석', disposition: 'NOT_REVIEWED', reason: '입력 한도 때문에 자료를 열어 보지 못했어요',
    decidedBy: 'SERVER', materialState: 'NOT_LISTED', itemCount: 0, itemMinutes: 0, sectionIds: [], nextAction: 'NARROW_SCOPE',
  },
  {
    courseId: 8, courseTitle: '운영체제', disposition: 'UNDECIDED', reason: '시험 범위를 아직 몰라요',
    decidedBy: 'MODEL', materialState: 'ANALYSIS_PENDING', itemCount: 0, itemMinutes: 0, sectionIds: [], nextAction: 'ANSWER_QUESTION',
  },
  {
    courseId: 9, courseTitle: '영어회화', disposition: 'EXCLUDED_BY_CHOICE', reason: '이번 주는 쉬기로 했어요',
    decidedBy: 'MODEL', materialState: 'NO_MATERIAL', itemCount: 0, itemMinutes: 0, sectionIds: [], nextAction: 'REVIEW_LATER',
  },
];

const DRAFT = {
  proposalId: 77, startDate: '2026-09-21', endDate: '2026-09-27', days: 7, intensity: 'NORMAL',
  targetMinutes: 390, proposedMinutes: 100, estimatedAvailableMinutes: 600, availabilityBasis: 'ALL_ASSUMED',
  suggestedTitle: '이번 주 계획',
  strategy: { projects: PROJECTS, openQuestions: ['운영체제 시험 범위가 어디까지예요?', '두 번째 질문'] },
  proposal: {
    proposalId: 77,
    items: [
      {
        proposalItemId: 1, title: '연결 리스트 구현', expectedMinutes: 60, courseId: 6, priority: 'MUST',
        reason: '화요일 실습에서 바로 써요', doneCriteria: '삽입·삭제를 직접 구현한다', sourceLocator: 'p.3~4',
        deadlineAt: '2026-09-22T14:00:00', deadlineSource: 'CLASS', evidence: { origin: 'SOURCE_TASK' },
      },
      {
        proposalItemId: 2, title: '복잡도 연습', expectedMinutes: 40, courseId: 6, priority: 'SHOULD',
        deadlineAt: '2026-09-24T23:59:00', deadlineSource: 'AI_PROPOSED', evidence: { origin: 'AI_PRACTICE' },
      },
      { proposalItemId: 3, title: '발표 준비', expectedMinutes: 30, courseId: 6, priority: 'MUST', evidence: { origin: 'USER_REQUEST' } },
    ],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  planAPI.draftProvenance.mockResolvedValue({ recorded: false, items: [], providedSources: [] });
  planAPI.saveReviewState.mockResolvedValue({ version: 1 });
  schedulePreviewAPI.get.mockResolvedValue({ placedItems: [], unplacedItems: [] });
  schedulePreviewAPI.recompute.mockResolvedValue({ placedItems: [], unplacedItems: [] });
});

describe('첫 화면 요약', () => {
  it('요약에는 실제 항목 수와 합계가 먼저고, 예산은 설명 쪽에서 상한이라고만 말한다', async () => {
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" />);
    expandPlanItems();
    openPlanWhy();
    const overview = await screen.findByRole('region', { name: '초안 요약' });

    expect(within(overview).getByText('고른 항목 3개 · 합계 2h 10m')).toBeInTheDocument();
    expect(within(overview).queryByText(/예산\(상한\)/)).not.toBeInTheDocument();
    expect(within(overview).queryByText(/%/)).not.toBeInTheDocument();
    const why = screen.getByRole('region', { name: '왜 이렇게 짰나요?' });
    // (2026-11-29) 예전에는 "예산(상한) N분"을 보였다. 이제 그 숫자는 계획을 제약하지 않아 보이지 않는다.
    expect(within(why).queryByText(/예산\(상한\)/)).not.toBeInTheDocument();
    expect(within(why).queryByText(/%/)).not.toBeInTheDocument();
  });

  it('★ 검토하지 못한 프로젝트를 "뺐다"고 부르지 않는다 — 셋을 각자의 말로, 이유·자료 상태·다음 길과 함께', async () => {
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" />);
    expandPlanItems();
    openPlanWhy();
    const missing = await screen.findByRole('list', { name: '이번 초안에 들어가지 않은 프로젝트' });
    const rows = within(missing).getAllByRole('listitem');
    expect(rows).toHaveLength(3);

    const notReviewed = rows.find((row) => within(row).queryByText('빅데이터분석'));
    expect(within(notReviewed).getByText('검토하지 못했어요 — 중요도 판단이 아니에요')).toBeInTheDocument();
    expect(within(notReviewed).queryByText(/뺐어요|제외|미룸/)).not.toBeInTheDocument();
    expect(within(notReviewed).getByText('입력 한도 때문에 자료를 열어 보지 못했어요')).toBeInTheDocument();
    expect(within(notReviewed).getByText(/자료: 자료가 후보 목록에 오르지 못했어요/)).toBeInTheDocument();
    expect(within(notReviewed).getByText(/범위를 좁혀서 다시 만들면 볼 수 있어요/)).toBeInTheDocument();

    const undecided = rows.find((row) => within(row).queryByText('운영체제'));
    expect(within(undecided).getByText('아직 정하지 못했어요')).toBeInTheDocument();
    const excluded = rows.find((row) => within(row).queryByText('영어회화'));
    expect(within(excluded).getByText('이번에는 뺐어요')).toBeInTheDocument();

    expect(screen.getByText(/포함한 프로젝트 1개/)).toBeInTheDocument();
  });

  it('시각은 계획 AI가 대화를 보고 정하므로 "기본 시간대로 가정했어요"라고 말하지 않는다(2026-12-07)', async () => {
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" />);
    expandPlanItems();
    openPlanWhy();
    expect(await screen.findByText(/남는 시간 추정/)).toBeInTheDocument();
    expect(screen.queryByText(/공부할 수 있는 시간을 아직 몰라서/)).not.toBeInTheDocument();
    expect(screen.queryByText('배치 임시')).not.toBeInTheDocument();
  });

  it('★ 일정을 못 읽었으면 "일정이 없어서"라고 말하지 않고, 못 읽었다고 말하고 다시 시도하게 한다', async () => {
    schedulePreviewAPI.get.mockRejectedValueOnce(new Error('network'));
    const user = userEvent.setup();
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" />);
    expandPlanItems();
    openPlanWhy();

    expect(await screen.findByText(/일정을 불러오지 못했어요/)).toBeInTheDocument();
    expect(screen.queryByText(/공부할 수 있는 시간을 아직 몰라서/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(schedulePreviewAPI.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/일정을 불러오지 못했어요/)).not.toBeInTheDocument());
    expect(screen.queryByText(/공부할 수 있는 시간을 아직 몰라서/)).not.toBeInTheDocument();
  });

  it('열려 있는 핵심 질문 하나와 [답하기]를 보여 주고, 누르면 그 질문을 넘긴다', async () => {
    const onAnswerQuestion = vi.fn();
    const user = userEvent.setup();
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" onAnswerQuestion={onAnswerQuestion} />);
    expandPlanItems();
    openPlanWhy();

    const overview = await screen.findByRole('region', { name: '초안 요약' });
    expect(within(overview).getByText(/운영체제 시험 범위가 어디까지예요\?/)).toBeInTheDocument();
    expect(within(overview).queryByText('두 번째 질문')).not.toBeInTheDocument();
    await user.click(within(overview).getByRole('button', { name: '답하기' }));
    expect(onAnswerQuestion).toHaveBeenCalledWith('운영체제 시험 범위가 어디까지예요?');
  });

  it('확정은 하단 확정 바 하나로 하고(요약에 [적용]을 따로 두지 않는다), [계속 상담]은 대화로 돌아간다', async () => {
    const onContinueConsult = vi.fn();
    const onConfirmed = vi.fn();
    planAPI.confirm.mockResolvedValue({ planVersionId: 5 });
    const user = userEvent.setup();
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" onContinueConsult={onContinueConsult} onConfirmed={onConfirmed} />);
    expandPlanItems();
    openPlanWhy();

    const overview = await screen.findByRole('region', { name: '초안 요약' });
    await user.click(within(overview).getByRole('button', { name: '계속 상담' }));
    expect(onContinueConsult).toHaveBeenCalled();

    expect(within(overview).queryByRole('button', { name: '적용' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '계획 확정' }));
    await waitFor(() => expect(planAPI.confirm).toHaveBeenCalledWith(77, expect.objectContaining({ excludedItemIds: [] })));
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith({ planVersionId: 5 }));
  });
});

describe('접어 둔 설명', () => {
  it('「왜 이렇게 짰나요?」는 접힌 채로 시작하고, 빠진 프로젝트가 있다는 사실과 [이유 보기]는 요약에 남는다', async () => {
    const user = userEvent.setup();
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" />);
    const overview = await screen.findByRole('region', { name: '초안 요약' });

    expect(screen.getByRole('button', { name: '왜 이렇게 짰나요?' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: '이번 초안에 들어가지 않은 프로젝트' })).not.toBeInTheDocument();
    expect(within(overview).getByText(/들어가지 않은 프로젝트 \d+개/)).toBeInTheDocument();

    await user.click(within(overview).getByRole('button', { name: '이유 보기' }));
    expect(screen.getByRole('button', { name: '왜 이렇게 짰나요?' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('list', { name: '이번 초안에 들어가지 않은 프로젝트' })).toBeInTheDocument();
  });
});

describe('의도 경고', () => {
  it('서버가 알린 경고를 문장 그대로 요약에 보이고, 없으면 아무것도 그리지 않는다', async () => {
    const warned = {
      ...DRAFT,
      scopeReport: {
        intentWarnings: [
          { code: 'UTTERANCES_OMITTED', message: '대화가 길어 앞선 발언 3개는 이 초안을 만들 때 보지 못했어요. 빠진 조건이 없는지 확인해 주세요.' },
          { code: 'SCOPE_NOT_READ', message: '상담에서 정리한 범위를 이 초안이 읽지 못했을 수 있어요: 「웹서버는 JSTL부터 역순으로 본다」. 항목이 그 범위에서 시작하는지 확인해 주세요.' },
        ],
      },
    };
    const { unmount } = render(<PlanDraftReview draft={warned} todayIso="2026-09-19" />);
    // (2026-11-28) 경고는 「왜 이렇게 짰나요?」 머리에 개수로만 보이고, 문장은 그 안에 있다.
    expect(await screen.findByText('확인할 것 2개')).toBeInTheDocument();
    openPlanWhy();
    const list = await screen.findByRole('list', { name: '내 말이 다 반영됐는지 확인이 필요한 것' });

    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText(/앞선 발언 3개는 이 초안을 만들 때 보지 못했어요/)).toBeInTheDocument();
    expect(within(list).getByText(/「웹서버는 JSTL부터 역순으로 본다」/)).toBeInTheDocument();
    unmount();

    // 예전 서버의 초안(필드 없음)과 경고가 없는 초안은 목록 자체가 없다.
    render(<PlanDraftReview draft={{ ...DRAFT, scopeReport: { intentWarnings: [] } }} todayIso="2026-09-19" />);
    await screen.findByRole('region', { name: '초안 요약' });
    expect(screen.queryByRole('list', { name: '내 말이 다 반영됐는지 확인이 필요한 것' })).not.toBeInTheDocument();
  });
});

describe('낡은 초안', () => {
  // (2026-11-28) 배지·설명·달라진 것 세 줄이 "최신 답변 반영 전 버전 (이유)" 한 줄로 줄었다.
  it('서버가 낡았다고 알려 주면 한 줄로 "최신 답변 반영 전 버전"과 [다시 만들기]를 보여 준다', async () => {
    const onRemake = vi.fn();
    const user = userEvent.setup();
    render(
      <PlanDraftReview todayIso="2026-09-19" onRemake={onRemake}
        draft={{ ...DRAFT, freshness: { state: 'STALE', reasons: ['가능한 시간이 달라졌어요'] } }} />,
    );

    expect(await screen.findByText(/최신 답변 반영 전 버전 \(가능한 시간이 달라졌어요\)/)).toBeInTheDocument();
    expect(screen.queryByText('이전 버전 · 최신 답변 반영 전')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다시 만들기' }));
    expect(onRemake).toHaveBeenCalled();
  });

  it('최신 초안이면 그 표시가 없다', async () => {
    render(<PlanDraftReview todayIso="2026-09-19" draft={{ ...DRAFT, freshness: { state: 'CURRENT', reasons: [] } }} onRemake={vi.fn()} />);
    expandPlanItems();
    openPlanWhy();
    await screen.findByRole('region', { name: '초안 요약' });
    expect(screen.queryByText(/최신 답변 반영 전 버전/)).not.toBeInTheDocument();
  });

  it('다시 만드는 동안에는 이전 버전을 그대로 보여 주고 확정을 막는다', async () => {
    render(<PlanDraftReview todayIso="2026-09-19" draft={DRAFT} stale remaking remakeStageLabel="계획 정리 중" onRemake={vi.fn()} />);
    expandPlanItems();
    openPlanWhy();

    expect(await screen.findByText(/새 초안을 만드는 중 — 계획 정리 중 · 아래는 이전 버전/)).toBeInTheDocument();
    expect(screen.getByText('연결 리스트 구현')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '계획 확정' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '다시 만들기' })).not.toBeInTheDocument();
  });

  it('다시 만든 뒤에는 무엇이 바뀌었나·옮겨 온 편집·부딪친 편집(기본은 내 값)을 보여 준다', async () => {
    const outcome = {
      changes: [{ what: '과제 2번을 앞으로 옮겼어요', why: '금요일 마감' }],
      carriedEdits: [{ title: '연결 리스트 구현', fields: ['expectedMinutes'] }],
      editConflicts: [{ title: '복잡도 연습', field: 'expectedMinutes', yours: 20, suggested: 40 }],
    };
    const user = userEvent.setup();
    render(<PlanDraftReview todayIso="2026-09-19" draft={DRAFT} outcome={outcome} />);
    expandPlanItems();
    openPlanWhy();

    expect(await screen.findByText('무엇이 바뀌었나')).toBeInTheDocument();
    expect(screen.getByText(/과제 2번을 앞으로 옮겼어요 — 금요일 마감/)).toBeInTheDocument();
    expect(screen.getByText(/직접 고친 값은 새 초안에 그대로 옮겼어요/)).toBeInTheDocument();
    expect(screen.getByText(/연결 리스트 구현 \(예상 시간\)/)).toBeInTheDocument();

    const yours = screen.getByRole('radio', { name: /내 값 유지: 20/ });
    expect(yours).toBeChecked();
    // 새 제안을 고르면 그 항목의 시간이 그 값이 된다(합계가 바뀌지 않는다 — 원래 값과 같으므로 편집이 아니다).
    await user.click(screen.getByRole('radio', { name: /새 제안으로: 40/ }));
    expect(screen.getByText('고른 항목 3개 · 합계 2h 10m')).toBeInTheDocument();
    await user.click(yours);
    expect(await screen.findByText('고른 항목 3개 · 합계 1h 50m')).toBeInTheDocument();
  });
});

describe('항목 카드', () => {
  it('학습 목표는 서버가 정한 근거와 함께 보이고, 목차에서 추론한 목표는 그렇다고 말한다', async () => {
    const draft = {
      ...DRAFT,
      proposal: {
        proposalId: 77,
        items: [
          {
            proposalItemId: 11, title: 'have to 예약 문장 말하기', expectedMinutes: 20, courseId: 9, priority: 'SHOULD',
            evidence: { origin: 'AI_PRACTICE' }, learningGoal: 'have to로 해야 할 일 말하기', learningGoalBasis: 'TOC_AI',
          },
          {
            proposalItemId: 12, title: '주말 질문', expectedMinutes: 20, courseId: 9, priority: 'SHOULD',
            learningGoal: '과거시제로 주말 질문하기', learningGoalBasis: 'USER',
          },
          { proposalItemId: 13, title: '목표 없는 항목', expectedMinutes: 20, courseId: 9, priority: 'SHOULD' },
        ],
      },
    };
    render(<PlanDraftReview draft={draft} todayIso="2026-09-19" projectTitles={{ 9: '영어회화' }} />);
    expandPlanItems();
    openPlanWhy();
    await screen.findByRole('region', { name: '초안 요약' });

    const first = screen.getByText('have to 예약 문장 말하기').closest('li');
    expect(within(first).getByText('have to로 해야 할 일 말하기')).toBeInTheDocument();
    const basis = within(first).getByText('목차에서 추론').closest('.chip');
    expect(basis).toHaveAttribute('title', expect.stringContaining('단원 제목만 보고 추론했어요'));
    expect(within(first).getByText('AI가 만든 연습')).toBeInTheDocument();
    expect(within(first).getByText(/교재 문제가 아니에요/)).toBeInTheDocument();

    const second = screen.getByText('주말 질문').closest('li');
    expect(within(second).getByText('내가 정한 목표')).toBeInTheDocument();

    const third = screen.getByText('목표 없는 항목').closest('li');
    expect(within(third).queryByText('목표')).not.toBeInTheDocument();
    expect(screen.queryByText(/\b(?:TOC_AI|USER)\b/)).not.toBeInTheDocument();
  });

  it('출처 라벨·위치 안내·꼭 하는 이유·마감 출처를 따로 말하고, 마감이 없으면 미확인이라고 한다', async () => {
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" projectTitles={{ 6: '자료구조' }} />);
    expandPlanItems();
    openPlanWhy();
    await screen.findByRole('region', { name: '초안 요약' });

    const first = screen.getByText('연결 리스트 구현').closest('li');
    expect(within(first).getByText('자료에 있는 과제·실습')).toBeInTheDocument();
    expect(within(first).getByText('이 위치를 열어서 확인해 주세요')).toBeInTheDocument();
    expect(within(first).getByText('p.3~4')).toBeInTheDocument();
    expect(within(first).getByText('꼭 하는 이유')).toBeInTheDocument();
    expect(within(first).getByText('화요일 실습에서 바로 써요')).toBeInTheDocument();
    expect(within(first).getByText(/화요일 수업 전 \(9\/22 14:00\) · 수업 시각/)).toBeInTheDocument();

    const second = screen.getByText('복잡도 연습').closest('li');
    expect(within(second).getByText('AI가 만든 연습')).toBeInTheDocument();
    expect(within(second).getByText(/9\/24 23:59까지 · AI가 제안한 목표 시각 — 실제 마감 아님/)).toBeInTheDocument();

    const third = screen.getByText('발표 준비').closest('li');
    expect(within(third).getByText('내가 요청한 준비 작업')).toBeInTheDocument();
    expect(within(third).getByText('마감 미확인')).toBeInTheDocument();
    // 이유 없는 「꼭」을 그냥 두지 않는다.
    expect(within(third).getByText(/이유가 기록되지 않았어요/)).toBeInTheDocument();
  });

  // (2026-12-08) 새 초안은 마감 대신 관계로 말한다. 관계가 없으면 줄이 없다(근거 없는 마감을 만들지 않으니 정상이다).
  it('관계가 있는 새 초안 항목은 "관계" 줄로, 관계가 없는 새 초안 항목은 마감 줄 없이 보인다', async () => {
    const draft = {
      ...DRAFT,
      proposal: {
        ...DRAFT.proposal,
        items: [
          {
            proposalItemId: 1, title: '연결 리스트 구현', expectedMinutes: 60, courseId: 6, priority: 'SHOULD',
            deadlineAt: '2026-09-22T14:00:00', deadlineSource: 'SCHEDULE', evidence: { origin: 'SOURCE_TASK' },
            relations: [{
              kind: 'BEFORE', targetType: 'ROUTINE', label: '자료구조 시험', targetTitle: '자료구조',
              targetStartAt: '2026-09-22T14:00:00', targetEndAt: '2026-09-22T17:00:00', basis: 'PLAN_AI',
            }],
          },
          {
            proposalItemId: 2, title: '복잡도 연습', expectedMinutes: 40, courseId: 6, priority: 'SHOULD',
            evidence: { origin: 'AI_PRACTICE' }, relations: [],
          },
        ],
      },
    };
    render(<PlanDraftReview draft={draft} todayIso="2026-09-19" projectTitles={{ 6: '자료구조' }} />);
    expandPlanItems();
    openPlanWhy();
    await screen.findByRole('region', { name: '초안 요약' });

    const first = screen.getByText('연결 리스트 구현').closest('li');
    expect(within(first).getByText('관계')).toBeInTheDocument();
    expect(within(first).getByText('자료구조 시험(9/22 화 14:00) 전')).toBeInTheDocument();
    expect(within(first).getByText(/계획 AI가 건 관계/)).toBeInTheDocument();
    expect(within(first).queryByText('마감')).not.toBeInTheDocument();

    const second = screen.getByText('복잡도 연습').closest('li');
    expect(within(second).queryByText('마감 미확인')).not.toBeInTheDocument();
    expect(within(second).queryByText('관계')).not.toBeInTheDocument();
  });

  it('예상 시간을 고치면 합계가 바뀌고, 확정할 때 고친 분량이 실린다', async () => {
    planAPI.confirm.mockResolvedValue({ planVersionId: 5 });
    const user = userEvent.setup();
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-09-19" />);
    expandPlanItems();
    openPlanWhy();
    await screen.findByRole('region', { name: '초안 요약' });

    const first = screen.getByText('연결 리스트 구현').closest('li');
    await user.click(within(first).getByRole('button', { name: '시간 고치기' }));
    const input = within(first).getByRole('spinbutton', { name: '연결 리스트 구현 예상 시간(분)' });
    await user.clear(input);
    await user.type(input, '30');

    expect(await screen.findByText('고른 항목 3개 · 합계 1h 40m')).toBeInTheDocument();
    // 줄에 고친 시간과 그 사실이 함께 보이고, 하단 확정 바의 합계도 같이 바뀐다.
    expect(within(first).getByText(/약 30분 · 직접 고침/)).toBeInTheDocument();
    expect(screen.getByText('3개 · 1h 40m')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '계획 확정' }));
    await waitFor(() => expect(planAPI.confirm).toHaveBeenCalled());
    expect(planAPI.confirm.mock.calls[0][1].editedItems).toEqual([{ proposalItemId: 1, expectedMinutes: 30 }]);
  });
});
