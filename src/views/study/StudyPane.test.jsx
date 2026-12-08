import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StudyPane from './StudyPane.jsx';
import { executionItemAPI, topicAPI } from '../../api/api.js';

vi.mock('../../api/api.js', () => ({
  executionItemAPI: { workspace: vi.fn(), complete: vi.fn(), partial: vi.fn(), requestStartHelp: vi.fn() },
  topicAPI: { updateProgress: vi.fn() },
  materialStoreAPI: { file: vi.fn() },
}));

/**
 * 공부 칸이 약속하는 것:
 *   - 공부하는 동안 확인할 것만 보인다(첫 행동·완료 기준·자료·있을 때만 지난 기록). 단계별 안내·시작 도움·근거는 없다.
 *   - 여는 것만으로 모델을 부르지 않는다.
 *   - 완료·일부 수행은 목록 화면과 같은 API로 한 번에 남고, 남기면 셸에 알린다(onRecorded).
 *   - 주제는 실행 항목이 없다 — 자료에서 나오는 곳을 파일별로 묶어 보이고, 상태는 사용자가 누를 때만 바뀐다.
 */
const ITEM = {
  executionItemId: 501, title: '스택 응용 문제 3개 풀기', version: 3, status: 'PLANNED', courseId: 3,
  description: '교재 연습문제 3.4~3.6을 순서대로 푼다 · 완료: 세 문제를 풀고 틀린 이유를 적는다',
  scheduledDate: '2026-11-29', startTime: '15:30', endTime: '16:30', estimatedMinutes: 60,
};

function workspace(overrides = {}) {
  return {
    item: ITEM,
    doneCriteria: '세 문제를 풀고 틀린 이유를 적는다',
    courseTitle: '자료구조', topicTitle: '3장 스택',
    proposalItemId: 77,
    startSource: {
      materialId: 31, filename: '자료구조_03_스택.pdf', contentType: 'application/pdf',
      locator: 'p.42 연습문제 3.4~3.6', page: 42, state: 'AVAILABLE', task: null,
    },
    records: [],
    ...overrides,
  };
}

const STUDY_ITEM = { kind: 'item', id: 501, title: ITEM.title, courseId: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  executionItemAPI.workspace.mockResolvedValue(workspace());
  executionItemAPI.complete.mockResolvedValue({ ...ITEM, status: 'DONE' });
  executionItemAPI.partial.mockResolvedValue({ ...ITEM, status: 'DONE' });
  topicAPI.updateProgress.mockResolvedValue({});
});

describe('공부 칸 — 실행 항목', () => {
  it('첫 행동·완료 기준·자료만 보이고, 여는 것만으로 모델을 부르지 않는다', async () => {
    render(<StudyPane study={STUDY_ITEM} />);

    expect(await screen.findByText('교재 연습문제 3.4~3.6을 순서대로 푼다')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '스택 응용 문제 3개 풀기' })).toBeInTheDocument();
    expect(screen.getByText('자료구조 · 3장 스택')).toBeInTheDocument();
    expect(screen.getByText('세 문제를 풀고 틀린 이유를 적는다')).toBeInTheDocument();
    expect(screen.getByText('p.42 연습문제 3.4~3.6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /p\.42 열기/ })).toBeInTheDocument();

    // 공부 중에 쓰지 않는 것은 칸에 없다 — 항목 작업 공간([자세히])에 있다.
    expect(screen.queryByText(/시작 도움/)).not.toBeInTheDocument();
    expect(screen.queryByText(/단계별 안내/)).not.toBeInTheDocument();
    expect(screen.queryByText(/원문 근거/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '지난 기록' })).not.toBeInTheDocument();
    expect(executionItemAPI.requestStartHelp).not.toHaveBeenCalled();
  });

  it('지난 기록은 있을 때만 보인다', async () => {
    executionItemAPI.workspace.mockResolvedValue(workspace({
      records: [{ executionRecordId: 9, outcome: 'PARTIAL', completionPercent: 50, supportLevel: 'GUIDED', stuckStep: '후위 표기 변환' }],
    }));
    render(<StudyPane study={STUDY_ITEM} />);

    expect(await screen.findByRole('heading', { name: '지난 기록' })).toBeInTheDocument();
    expect(screen.getByText('일부 수행 50%')).toBeInTheDocument();
    expect(screen.getByText(/막힌 단계: 후위 표기 변환/)).toBeInTheDocument();
  });

  it('[완료]는 한 번에 기록하고 셸에 알린다', async () => {
    const user = userEvent.setup();
    const onRecorded = vi.fn();
    const onChanged = vi.fn();
    render(<StudyPane study={STUDY_ITEM} onRecorded={onRecorded} onChanged={onChanged} />);

    await user.click(await screen.findByRole('button', { name: '완료' }));

    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith({ id: 501, title: ITEM.title, outcome: 'COMPLETED' }));
    expect(executionItemAPI.complete).toHaveBeenCalledWith(501, 3, {});
    expect(onChanged).toHaveBeenCalled();
  });

  it('[일부 했어요]는 분량을 고르면 바로 기록한다', async () => {
    const user = userEvent.setup();
    const onRecorded = vi.fn();
    render(<StudyPane study={STUDY_ITEM} onRecorded={onRecorded} />);

    await user.click(await screen.findByRole('button', { name: '일부 했어요' }));
    const group = screen.getByRole('group', { name: '얼마나 했나요' });
    await user.click(within(group).getByRole('button', { name: '거의 다' }));

    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith({ id: 501, title: ITEM.title, outcome: 'PARTIAL' }));
    expect(executionItemAPI.partial).toHaveBeenCalledWith(501, { version: 3, completionPercent: 75 });
  });

  it('기록에 실패하면 그 자리에 알리고 칸에 머문다', async () => {
    const user = userEvent.setup();
    const onRecorded = vi.fn();
    executionItemAPI.complete.mockRejectedValue(new Error('다른 곳에서 먼저 바뀌었어요.'));
    render(<StudyPane study={STUDY_ITEM} onRecorded={onRecorded} />);

    await user.click(await screen.findByRole('button', { name: '완료' }));

    expect(await screen.findByText('다른 곳에서 먼저 바뀌었어요.')).toBeInTheDocument();
    expect(onRecorded).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '완료' })).toBeEnabled();
  });

  it('[자세히]는 항목 작업 공간을 연다', async () => {
    const user = userEvent.setup();
    const onOpenItem = vi.fn();
    render(<StudyPane study={STUDY_ITEM} onOpenItem={onOpenItem} />);

    await user.click(await screen.findByRole('button', { name: /자세히/ }));
    expect(onOpenItem).toHaveBeenCalledWith(501);
  });

  it('다른 곳에서 항목이 바뀌면 다시 읽고, 이미 끝난 항목에는 기록 버튼이 없다', async () => {
    const { rerender } = render(<StudyPane study={STUDY_ITEM} refreshToken={0} />);
    expect(await screen.findByRole('button', { name: '완료' })).toBeInTheDocument();

    // [자세히]의 시트에서 완료한 뒤 — 셸이 신호를 올린다.
    executionItemAPI.workspace.mockResolvedValue(workspace({
      item: { ...ITEM, status: 'DONE', version: 4 },
      records: [{ executionRecordId: 10, outcome: 'COMPLETED' }],
    }));
    rerender(<StudyPane study={STUDY_ITEM} refreshToken={1} />);

    expect(await screen.findByRole('heading', { name: '지난 기록' })).toBeInTheDocument();
    expect(executionItemAPI.workspace).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: '완료' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '일부 했어요' })).not.toBeInTheDocument();
  });

  it('직접 만든 항목은 자료가 없다고 말한다', async () => {
    executionItemAPI.workspace.mockResolvedValue(workspace({ startSource: null, proposalItemId: null }));
    render(<StudyPane study={STUDY_ITEM} />);

    expect(await screen.findByText('직접 만든 항목이라 연결된 자료가 없어요.')).toBeInTheDocument();
  });
});

describe('공부 칸 — 학습 지도의 주제', () => {
  const TOPIC = {
    kind: 'topic', topicId: 334, title: '스택의 응용 — 수식의 표기법', courseId: 3, courseTitle: '자료구조',
    ancestors: [{ topicId: 330, title: '3장 스택' }], progressStatus: 'NOT_STARTED',
    linkedMaterials: [
      { linkId: 1, roleLabel: '설명', sectionTitle: '3.4 스택의 응용', locator: 'p.40~42', filename: '자료구조_03_스택.pdf', materialId: 31 },
      { linkId: 2, roleLabel: '연습', sectionTitle: '연습문제 3.4~3.6', locator: 'p.42', filename: '자료구조_03_스택.pdf', materialId: 31 },
    ],
  };

  it('경로와 자료에서 나오는 곳을 보이고, 같은 파일은 한 번만 적는다', () => {
    render(<StudyPane study={TOPIC} />);

    expect(screen.getByRole('heading', { name: '스택의 응용 — 수식의 표기법' })).toBeInTheDocument();
    expect(screen.getByText('자료구조 › 3장 스택')).toBeInTheDocument();
    expect(screen.getAllByText('자료구조_03_스택.pdf')).toHaveLength(1);
    expect(screen.getByText('3.4 스택의 응용')).toBeInTheDocument();
    expect(screen.getByText('연습문제 3.4~3.6')).toBeInTheDocument();
    expect(screen.getByText('p.40~42')).toBeInTheDocument();
    // 실행 항목이 없으므로 기록 버튼이 없다.
    expect(screen.queryByRole('button', { name: '완료' })).not.toBeInTheDocument();
    expect(executionItemAPI.workspace).not.toHaveBeenCalled();
  });

  it('상태는 누를 때만 바뀌고, 버튼은 무엇이 바뀌는지를 말한다', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(<StudyPane study={TOPIC} onChanged={onChanged} />);

    expect(screen.getByText('아직 안 함')).toBeInTheDocument();
    expect(topicAPI.updateProgress).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '‘학습 중’으로 표시' }));

    await waitFor(() => expect(topicAPI.updateProgress).toHaveBeenCalledWith(334, 'IN_PROGRESS'));
    expect(await screen.findByText('학습 중')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '‘학습 완료’로 표시' })).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it('연결된 구간이 없으면 없다고 말한다', () => {
    render(<StudyPane study={{ ...TOPIC, linkedMaterials: [] }} />);
    expect(screen.getByText('연결된 자료 구간이 없어요.')).toBeInTheDocument();
  });
});
