/**
 * 옮긴 뒤 관계 안내(2026-12-08, 설계 23번 2·3단계).
 *
 * 계획 때 AI가 "이 항목은 자료구조 시험 전"이라고 건 항목을 시험 뒤로 끌어 놓아도 옮기기는 그대로 된다(막지 않는다).
 * - 3단계: 이 주 격자에 블록이 보이는 자리로 옮겼으면 그 블록 아래 말풍선(모양 B)이 열린다. 사실 한 줄 → 다른 자리를 찾는 중 →
 *   AI가 고른 자리(점선 블록)와 [옮기기]. [그대로 두기]는 서버에 적고 표시를 흐리게 한다. 접으면 블록에 표시만 남는다.
 * - 다른 주·날짜만 옮겼으면 붙일 블록이 없어 2단계처럼 위쪽 한 줄로 알린다.
 * - 새로 고쳐도 표시가 남는다 — 범위 조회(withRelations)가 실어 준 어긋남으로 그리고, 말풍선은 표시를 눌러야 열린다.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ScheduleView from './ScheduleView.jsx';
import { commitmentAPI, executionItemAPI, relationAPI, routineAPI } from '../../api/api.js';
import { shiftDate, weekDates } from '../../lib/datetime.js';

vi.mock('../../api/api.js', () => ({
  executionItemAPI: { getByDateRange: vi.fn(), move: vi.fn() },
  relationAPI: { alternatives: vi.fn(), acknowledge: vi.fn() },
  routineAPI: { list: vi.fn(), occurrences: vi.fn() },
  commitmentAPI: { list: vi.fn() },
}));

const dates = weekDates(0);
const [, tuesday, wednesday, thursday] = dates;

const study = {
  executionItemId: 11,
  title: '자료구조 1차 훑기',
  scheduledDate: tuesday,
  startTime: '09:00',
  endTime: '10:00',
  status: 'PLANNED',
  placementType: 'TIME_FIXED',
  estimatedMinutes: 60,
  version: 2,
};

const late = {
  code: 'LATE', kind: 'BEFORE', name: '자료구조 시험', targetAt: `${thursday}T13:00:00`,
  message: '자료구조 시험(목 13:00) 뒤예요', relationId: 5, key: `5@${thursday}T13:00`, acknowledged: false,
};
const examRelation = (issue) => ({
  relationId: 5, kind: 'BEFORE', targetType: 'TIME', label: '자료구조 시험',
  targetStartAt: `${thursday}T13:00:00`, targetEndAt: `${thursday}T13:00:00`, state: 'RESOLVED', basis: 'PLAN_AI', passed: false,
  ...(issue ? { issue } : {}),
});
const movedLate = {
  ...study, scheduledDate: thursday, startTime: '14:00', endTime: '15:00', version: 3,
  relations: [examRelation(late)], relationIssues: [late],
};

/* jsdom에는 배치가 없다 — 격자는 (0,100)에서 시작하고 시각 칸 46px 뒤로 요일 칸이 100px씩, 06시부터 1시간 40px. */
const GRID_TOP = 100;
const rectOf = (left, top, width, height) => ({
  left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
});
const yOf = (hour) => GRID_TOP + (hour - 6) * 40;
const xOfDay = (index) => 46 + index * 100 + 50;

function mockLayout() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    if (this.classList.contains('week-grid-body')) return rectOf(0, GRID_TOP, 746, 720);
    if (this.classList.contains('week-grid-col')) {
      const index = [...this.parentElement.querySelectorAll('.week-grid-col')].indexOf(this);
      return rectOf(46 + index * 100, GRID_TOP, 100, 720);
    }
    if (this.classList.contains('grid-block')) {
      return rectOf(0, GRID_TOP + parseFloat(this.style.top), 94, parseFloat(this.style.height));
    }
    return rectOf(0, 0, 0, 0);
  });
}

const blockOf = async (title) => (await screen.findAllByText(title)).map((el) => el.closest('.grid-block')).find(Boolean);

/** 격자에서 블록을 (요일 칸, 시) → (요일 칸, 시)로 끌어 놓는다. */
async function dragBlock(title, [fromDay, fromHour], [toDay, toHour]) {
  const block = await blockOf(title);
  fireEvent.pointerDown(block, { clientX: xOfDay(fromDay), clientY: yOf(fromHour) + 10, button: 0 });
  fireEvent.pointerMove(block, { clientX: xOfDay(toDay), clientY: yOf(toHour) + 10 });
  fireEvent.pointerUp(block, { clientX: xOfDay(toDay), clientY: yOf(toHour) + 10 });
}

/** 블록을 제자리에서 누른다 — 누르기·떼기·클릭이 차례로 온다(끌고 난 뒤 삼킬 클릭 표시도 이때 풀린다). */
async function pressBlock(title, [day, hour]) {
  const block = await blockOf(title);
  fireEvent.pointerDown(block, { clientX: xOfDay(day), clientY: yOf(hour) + 10, button: 0 });
  fireEvent.pointerUp(block, { clientX: xOfDay(day), clientY: yOf(hour) + 10 });
  fireEvent.click(block);
}

async function dragStudyToThursday2pm() {
  render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);
  await dragBlock('자료구조 1차 훑기', [1, 9], [3, 14]);
  await waitFor(() => expect(executionItemAPI.move).toHaveBeenCalledTimes(1));
}

/** 「이동」 트레이로 날짜만 골라 옮긴다(시각 있는 항목은 그 시각 그대로 옮겨진다). */
async function moveByTray(toDate, title = '자료구조 1차 훑기') {
  fireEvent.click(await blockOf(title));
  fireEvent.click(await screen.findByRole('button', { name: '이동' }));
  fireEvent.change(screen.getByLabelText('옮길 날짜'), { target: { value: toDate } });
  fireEvent.click(screen.getByRole('button', { name: /이 날짜로/ }));
}

/** 끝을 밖에서 정하는 약속 — "다른 자리를 찾는 중"을 본 뒤에 답을 보낸다. */
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const bubble = () => screen.queryByRole('group', { name: /관계 안내/ });

describe('옮긴 뒤 관계 안내', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLayout();
    executionItemAPI.getByDateRange.mockResolvedValue([study]);
    routineAPI.list.mockResolvedValue([]);
    routineAPI.occurrences.mockResolvedValue([]);
    commitmentAPI.list.mockResolvedValue([]);
  });

  afterEach(() => vi.restoreAllMocks());

  it('일정 탭은 관계를 실어 읽는다', async () => {
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);
    await waitFor(() => expect(executionItemAPI.getByDateRange)
      .toHaveBeenCalledWith(dates[0], dates[6], false, { withRelations: true }));
  });

  it('격자에서 시험 뒤로 옮기면 블록 아래 말풍선이 열리고, AI가 고른 자리가 점선과 [옮기기]로 붙는다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    const answer = deferred();
    relationAPI.alternatives.mockReturnValueOnce(answer.promise);

    await dragStudyToThursday2pm();

    expect(executionItemAPI.move).toHaveBeenCalledWith(11, thursday, 2, { startTime: '14:00', endTime: '15:00' });
    await waitFor(() => expect(bubble()).toBeInTheDocument());
    expect(within(bubble()).getByRole('status').textContent).toBe('자료구조 시험(목 13:00) 뒤예요.');
    expect(screen.getByText(/다른 자리를 찾는 중/)).toBeInTheDocument();
    expect(relationAPI.alternatives).toHaveBeenCalledWith(11);
    // 실패가 아니라 알림이다 — 오류 줄도, 위쪽 한 줄도 띄우지 않는다.
    expect(document.querySelector('.view-error')).toBeNull();
    expect(screen.queryByText(/그대로 둬도 돼요/)).not.toBeInTheDocument();
    expect(document.querySelector('.grid-block.is-rel-open')).not.toBeNull();

    answer.resolve({
      status: 'SUGGESTED', slot: { date: wednesday, startTime: '09:00', endTime: '10:00' },
      sentence: '시험 전 빈 곳: 수 09:00~10:00. 여기로 옮길까요?', original: false, issues: [late],
    });
    expect(await screen.findByText('시험 전 빈 곳: 수 09:00~10:00. 여기로 옮길까요?')).toBeInTheDocument();
    expect(screen.getByText('여기로? · 자료구조 1차 훑기')).toBeInTheDocument();

    executionItemAPI.move.mockResolvedValueOnce({ ...study, scheduledDate: wednesday, version: 4, relations: [examRelation(null)] });
    fireEvent.click(screen.getByRole('button', { name: '옮기기' }));

    await waitFor(() => expect(executionItemAPI.move).toHaveBeenLastCalledWith(11, wednesday, 3, { startTime: '09:00', endTime: '10:00' }));
    await waitFor(() => expect(bubble()).not.toBeInTheDocument());
    expect(document.querySelector('.rel-mark')).toBeNull();
    expect(screen.queryByText('여기로? · 자료구조 1차 훑기')).not.toBeInTheDocument();
  });

  it('빈 곳이 없으면 그 사실만 적고 [옮기기]는 없다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    relationAPI.alternatives.mockResolvedValueOnce({
      status: 'NO_ROOM', message: '지금부터 자료구조 시험(목 13:00) 전까지 1시간이 들어갈 빈 곳이 없어요. 하루 09:00~24:00 안에서 찾았어요.',
      issues: [late],
    });

    await dragStudyToThursday2pm();

    expect(await screen.findByText(/1시간이 들어갈 빈 곳이 없어요/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '옮기기' })).not.toBeInTheDocument();
    expect(screen.queryByText(/여기로\?/)).not.toBeInTheDocument();
  });

  it('[그대로 두기]는 본 안내의 key를 적고 표시를 흐리게 한다. 일부만 적혔으면 일정을 다시 읽는다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    relationAPI.alternatives.mockResolvedValueOnce({ status: 'FAILED', issues: [late] });
    relationAPI.acknowledge.mockResolvedValueOnce([late.key]);

    await dragStudyToThursday2pm();
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));

    expect(relationAPI.acknowledge).toHaveBeenCalledWith(11, [late.key]);
    await waitFor(() => expect(bubble()).not.toBeInTheDocument());
    const mark = document.querySelector('.rel-mark');
    expect(mark.textContent).toBe('시험 뒤');
    expect(mark.classList.contains('is-kept')).toBe(true);
    const reads = executionItemAPI.getByDateRange.mock.calls.length;

    // 다시 열면 알고 뒀다고만 하고, 다른 자리를 묻지 않는다.
    fireEvent.click(mark);
    expect(await screen.findByText(/그대로 두기로 했어요/)).toBeInTheDocument();
    expect(relationAPI.alternatives).toHaveBeenCalledTimes(1);
    expect(executionItemAPI.getByDateRange.mock.calls.length).toBe(reads);
  });

  it('그 사이 시험 시각이 바뀌어 서버가 적지 않았으면 일정을 다시 읽는다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    relationAPI.alternatives.mockResolvedValueOnce({ status: 'FAILED', issues: [late] });
    relationAPI.acknowledge.mockResolvedValueOnce([]);

    await dragStudyToThursday2pm();
    const reads = executionItemAPI.getByDateRange.mock.calls.length;
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));

    await waitFor(() => expect(executionItemAPI.getByDateRange.mock.calls.length).toBe(reads + 1));
  });

  it('읽어 온 어긋남은 표시만 달고, 표시를 누르면 그때 말풍선을 열어 다른 자리를 묻는다', async () => {
    executionItemAPI.getByDateRange.mockResolvedValue([{ ...movedLate, relationIssues: undefined }]);
    relationAPI.alternatives.mockResolvedValueOnce({ status: 'FAILED', issues: [late] });
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await waitFor(() => expect(document.querySelector('.rel-mark')).not.toBeNull());
    const mark = document.querySelector('.rel-mark');
    expect(mark.textContent).toBe('시험 뒤');
    expect(mark.classList.contains('is-kept')).toBe(false);
    expect(bubble()).not.toBeInTheDocument();
    expect(relationAPI.alternatives).not.toHaveBeenCalled();

    fireEvent.click(mark);
    await waitFor(() => expect(bubble()).toBeInTheDocument());
    expect(relationAPI.alternatives).toHaveBeenCalledWith(11);
    expect(await screen.findByText(/다른 자리를 찾지 못했어요/)).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(bubble()).not.toBeInTheDocument());
    expect(document.querySelector('.rel-mark')).not.toBeNull();
  });

  it('알고 둔 어긋남은 흐린 표시로 읽고, 상세에 관계 줄과 「그대로 두기로 함」을 적는다', async () => {
    executionItemAPI.getByDateRange.mockResolvedValue([
      { ...movedLate, relationIssues: undefined, relations: [examRelation({ ...late, acknowledged: true })] },
    ]);
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await waitFor(() => expect(document.querySelector('.rel-mark.is-kept')).not.toBeNull());
    fireEvent.click(await blockOf('자료구조 1차 훑기'));

    const line = await screen.findByText(/자료구조 시험\(.* 13:00\) 전/);
    expect(line.closest('.rel-detail-line').textContent).toContain('그대로 두기로 함');
    expect(line.closest('.rel-detail-line').textContent).toContain('계획 AI가 건 관계');
    expect(relationAPI.alternatives).not.toHaveBeenCalled();
  });

  it('다른 주로 옮기면 붙일 블록이 없어 위쪽 한 줄로 알린다. 닫으면 사라진다', async () => {
    const nextWeek = shiftDate(thursday, 7);
    executionItemAPI.move.mockResolvedValueOnce({
      ...study, scheduledDate: nextWeek, startTime: '14:00', endTime: '15:00', version: 3, relationIssues: [late],
    });
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);
    fireEvent.click(await blockOf('자료구조 1차 훑기'));
    fireEvent.click(await screen.findByRole('button', { name: '이동' }));
    fireEvent.change(screen.getByLabelText('옮길 날짜'), { target: { value: nextWeek } });
    fireEvent.click(screen.getByRole('button', { name: /이 날짜로/ }));

    await waitFor(() => expect(executionItemAPI.move).toHaveBeenCalledWith(11, nextWeek, 2, { startTime: null, endTime: null }));
    const notice = await screen.findByText(/그대로 둬도 돼요/);
    expect(notice.textContent).toBe('자료구조 1차 훑기 — 자료구조 시험(목 13:00) 뒤예요. 그대로 둬도 돼요.');
    expect(bubble()).not.toBeInTheDocument();
    expect(relationAPI.alternatives).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.queryByText(/그대로 둬도 돼요/)).not.toBeInTheDocument();
  });

  it('다른 자리를 찾는 중에 [그대로 두기]를 누르면 늦게 온 답은 버린다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    const answer = deferred();
    relationAPI.alternatives.mockReturnValueOnce(answer.promise);
    relationAPI.acknowledge.mockResolvedValueOnce([late.key]);

    await dragStudyToThursday2pm();
    expect(await screen.findByText(/다른 자리를 찾는 중/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(bubble()).not.toBeInTheDocument());

    await act(async () => {
      answer.resolve({
        status: 'SUGGESTED', slot: { date: wednesday, startTime: '09:00', endTime: '10:00' },
        sentence: '시험 전 빈 곳: 수 09:00~10:00. 여기로 옮길까요?', original: false, issues: [late],
      });
      await answer.promise;
    });

    expect(screen.queryByText(/여기로\?/)).not.toBeInTheDocument();
    const mark = document.querySelector('.rel-mark');
    expect(mark.classList.contains('is-kept')).toBe(true);
    fireEvent.click(mark);
    expect(await screen.findByText(/그대로 두기로 했어요/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '옮기기' })).not.toBeInTheDocument();
  });

  it('그대로 두기 저장이 실패한 뒤 다시 물으면, 앞서 물은 답이 늦게 와도 버리고 새 답을 기다린다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    const first = deferred();
    const second = deferred();
    relationAPI.alternatives.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    relationAPI.acknowledge.mockRejectedValueOnce(new Error('저장하지 못했어요'));

    await dragStudyToThursday2pm();
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(document.querySelector('.rel-mark.is-kept')).toBeNull());
    fireEvent.click(document.querySelector('.rel-mark'));
    await waitFor(() => expect(relationAPI.alternatives).toHaveBeenCalledTimes(2));

    await act(async () => {
      first.resolve({
        status: 'SUGGESTED', slot: { date: wednesday, startTime: '09:00', endTime: '10:00' },
        sentence: '시험 전 빈 곳: 수 09:00~10:00. 여기로 옮길까요?', original: false, issues: [late],
      });
      await first.promise;
    });
    expect(screen.queryByText(/여기로\?/)).not.toBeInTheDocument();
    expect(screen.getByText(/다른 자리를 찾는 중/)).toBeInTheDocument();

    await act(async () => {
      second.resolve({ status: 'NO_ROOM', message: '지금부터 자료구조 시험(목 13:00) 전까지 1시간이 들어갈 빈 곳이 없어요.', issues: [late] });
      await second.promise;
    });
    expect(screen.getByText(/1시간이 들어갈 빈 곳이 없어요/)).toBeInTheDocument();
  });

  it('[그대로 두기] 저장이 실패하면 표시를 되돌리고 알린다. 늦게 온 실패는 그 뒤에 다시 고른 것을 건드리지 않는다', async () => {
    relationAPI.alternatives.mockResolvedValue({ status: 'FAILED', issues: [late] });
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    relationAPI.acknowledge.mockRejectedValueOnce(new Error('저장하지 못했어요'));

    await dragStudyToThursday2pm();
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(document.querySelector('.view-error')?.textContent).toContain('저장하지 못했어요'));
    expect(document.querySelector('.rel-mark').classList.contains('is-kept')).toBe(false);

    // 다시 연다 → 그대로 두기(저장이 늦어진다) → 블록을 또 옮겨 새 안내에 다시 그대로 두기 → 앞 저장이 그제야 실패한다.
    const firstSave = deferred();
    relationAPI.acknowledge.mockReturnValueOnce(firstSave.promise).mockResolvedValueOnce([late.key]);
    fireEvent.click(document.querySelector('.rel-mark'));
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(document.querySelector('.rel-mark.is-kept')).not.toBeNull());

    executionItemAPI.move.mockResolvedValueOnce({ ...movedLate, startTime: '16:00', endTime: '17:00', version: 4 });
    await dragBlock('자료구조 1차 훑기', [3, 14], [3, 16]);
    await waitFor(() => expect(executionItemAPI.move).toHaveBeenLastCalledWith(11, thursday, 3, { startTime: '16:00', endTime: '17:00' }));
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(relationAPI.acknowledge).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(document.querySelector('.rel-mark.is-kept')).not.toBeNull());

    await act(async () => {
      firstSave.resolve(Promise.reject(new Error('늦은 실패')));
      await firstSave.promise.catch(() => {});
    });
    expect(document.querySelector('.rel-mark').classList.contains('is-kept')).toBe(true);
  });

  it('그대로 두기 전에 떠난 일정 읽기가 늦게 와도 흐린 표시를 되돌리지 않는다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    relationAPI.alternatives.mockResolvedValueOnce({ status: 'FAILED', issues: [late] });
    relationAPI.acknowledge.mockResolvedValueOnce([late.key]);
    let stale = null;
    executionItemAPI.getByDateRange.mockImplementation((from, to, unscheduled, options) => {
      if (options?.withRelations && stale) return stale.promise;
      return Promise.resolve(options?.withRelations ? [study] : []);
    });
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    // 「이동」으로 옮기면 응답 뒤 일정을 다시 읽는다 — 그 읽기가 저장 전 상태(알고 둠 아님)를 늦게 가져온다.
    stale = deferred();
    await moveByTray(thursday);
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(relationAPI.acknowledge).toHaveBeenCalledWith(11, [late.key]));
    await waitFor(() => expect(document.querySelector('.rel-mark.is-kept')).not.toBeNull());

    const read = stale;
    stale = null;
    await act(async () => {
      read.resolve([{ ...movedLate, relationIssues: undefined }]);
      await read.promise;
    });

    expect(document.querySelector('.rel-mark').classList.contains('is-kept')).toBe(true);
    expect(bubble()).not.toBeInTheDocument();
  });

  it('[그대로 두기]가 저장되면 상세의 관계 줄에도 「그대로 두기로 함」이 바로 붙는다', async () => {
    executionItemAPI.move.mockResolvedValueOnce(movedLate);
    relationAPI.alternatives.mockResolvedValueOnce({ status: 'FAILED', issues: [late] });
    relationAPI.acknowledge.mockResolvedValueOnce([late.key]);

    await dragStudyToThursday2pm();
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(relationAPI.acknowledge).toHaveBeenCalled());
    await pressBlock('자료구조 1차 훑기', [3, 14]);

    const line = await screen.findByText(/자료구조 시험\(.* 13:00\) 전/);
    await waitFor(() => expect(line.closest('.rel-detail-line').textContent).toContain('그대로 두기로 함'));
  });

  it('말풍선을 연 채 다른 주에 갔다 오면 표시만 남고 말풍선은 저절로 열리지 않는다', async () => {
    executionItemAPI.getByDateRange.mockImplementation(async (from, to, unscheduled, options) => (
      options?.withRelations && from === dates[0] ? [{ ...movedLate, relationIssues: undefined }] : []));
    relationAPI.alternatives.mockResolvedValue({ status: 'FAILED', issues: [late] });
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await waitFor(() => expect(document.querySelector('.rel-mark')).not.toBeNull());
    fireEvent.click(document.querySelector('.rel-mark'));
    await waitFor(() => expect(bubble()).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '다음 주' }));
    await waitFor(() => expect(document.querySelector('.rel-mark')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '이번 주' }));
    await waitFor(() => expect(document.querySelector('.rel-mark')).not.toBeNull());
    expect(bubble()).not.toBeInTheDocument();
  });

  it('같은 시각에 시작하는 두 블록의 표시는 겹치지 않게 아래로 비켜 단다', async () => {
    executionItemAPI.getByDateRange.mockResolvedValue([
      { ...movedLate, relationIssues: undefined },
      { ...movedLate, executionItemId: 12, title: '알고리즘 복습', relationIssues: undefined },
    ]);
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await waitFor(() => expect(document.querySelectorAll('.rel-mark')).toHaveLength(2));
    const [first, second] = [...document.querySelectorAll('.rel-mark')].map((m) => parseFloat(m.style.top));
    expect(Math.abs(second - first)).toBeGreaterThanOrEqual(20);
  });

  it('그대로 두기 저장 중에 다른 일정을 옮겨 그 안내가 풀렸으면, 늦게 온 읽기를 따라 표시를 치운다', async () => {
    const other = { ...study, executionItemId: 21, title: '알고리즘 복습', scheduledDate: wednesday, startTime: '18:00', endTime: '19:00', version: 1 };
    executionItemAPI.getByDateRange.mockImplementation(async (from, to, unscheduled, options) => (
      options?.withRelations ? [{ ...movedLate, relationIssues: undefined }, other] : []));
    relationAPI.alternatives.mockResolvedValue({ status: 'FAILED', issues: [late] });
    const save = deferred();
    relationAPI.acknowledge.mockReturnValueOnce(save.promise);
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await waitFor(() => expect(document.querySelector('.rel-mark')).not.toBeNull());
    fireEvent.click(document.querySelector('.rel-mark'));
    fireEvent.click(await screen.findByRole('button', { name: '그대로 두기' }));
    await waitFor(() => expect(relationAPI.acknowledge).toHaveBeenCalledWith(11, [late.key]));

    // 저장이 끝나기 전에 다른 일정을 「이동」으로 옮겨 다시 읽는다. 그 읽기는 이 항목의 관계가 풀렸다고 가져온다.
    const reading = deferred();
    executionItemAPI.getByDateRange.mockImplementation((from, to, unscheduled, options) => (
      options?.withRelations ? reading.promise : Promise.resolve([])));
    executionItemAPI.move.mockResolvedValueOnce({ ...other, scheduledDate: thursday, version: 2 });
    await moveByTray(thursday, '알고리즘 복습');
    await waitFor(() => expect(executionItemAPI.move).toHaveBeenCalledWith(21, thursday, 1, { startTime: null, endTime: null }));

    await act(async () => {
      save.resolve([late.key]);
      await save.promise;
    });
    await act(async () => {
      reading.resolve([{ ...movedLate, relationIssues: undefined, relations: [examRelation(null)] }, { ...other, scheduledDate: thursday, version: 2 }]);
      await reading.promise;
    });

    expect(document.querySelector('.rel-mark')).toBeNull();
  });

  it('밤 늦게 같은 시각에 시작하는 블록들의 표시도 격자 안에 비켜 단다', async () => {
    const lateNight = { ...movedLate, startTime: '23:40', endTime: '23:55', relationIssues: undefined };
    executionItemAPI.getByDateRange.mockResolvedValue([lateNight, { ...lateNight, executionItemId: 12, title: '알고리즘 복습' }]);
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await waitFor(() => expect(document.querySelectorAll('.rel-mark')).toHaveLength(2));
    const gridHeight = parseFloat(document.querySelector('.week-grid-col').style.height);
    const tops = [...document.querySelectorAll('.rel-mark')].map((m) => parseFloat(m.style.top));
    expect(Math.max(...tops)).toBeLessThanOrEqual(gridHeight - 9);
    expect(Math.abs(tops[1] - tops[0])).toBeGreaterThanOrEqual(20);
  });

  it('다른 주로 옮겨 띄운 한 줄은 다음에 이 주 안에서 옮겨 말풍선이 열리면 걷힌다', async () => {
    const nextWeek = shiftDate(thursday, 7);
    executionItemAPI.move
      .mockResolvedValueOnce({ ...study, scheduledDate: nextWeek, startTime: '14:00', endTime: '15:00', version: 3, relationIssues: [late] })
      .mockResolvedValueOnce(movedLate);
    relationAPI.alternatives.mockResolvedValue({ status: 'FAILED', issues: [late] });
    render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);

    await moveByTray(nextWeek);
    expect(await screen.findByText(/그대로 둬도 돼요/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('불러오는 중...')).not.toBeInTheDocument());

    // 다시 읽은 격자(서버는 아직 화요일 9시라고 한다)에서 블록을 끌어 이 주 목요일로 옮긴다.
    await dragBlock('자료구조 1차 훑기', [1, 9], [3, 14]);
    await waitFor(() => expect(bubble()).toBeInTheDocument());
    expect(screen.queryByText(/그대로 둬도 돼요/)).not.toBeInTheDocument();
  });

  it('어긋난 관계가 없으면 아무것도 띄우지 않는다', async () => {
    executionItemAPI.move.mockResolvedValue({
      ...study, scheduledDate: thursday, startTime: '14:00', endTime: '15:00', version: 3,
    });

    await dragStudyToThursday2pm();

    await waitFor(() => expect(executionItemAPI.getByDateRange).toHaveBeenCalled());
    expect(screen.queryByText(/그대로 둬도 돼요/)).not.toBeInTheDocument();
    expect(bubble()).not.toBeInTheDocument();
    expect(document.querySelector('.rel-mark')).toBeNull();
    expect(relationAPI.alternatives).not.toHaveBeenCalled();
  });
});
