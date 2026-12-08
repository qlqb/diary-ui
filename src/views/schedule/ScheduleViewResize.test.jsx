/**
 * 격자에서 고정 일정(약속·반복 일정)의 끝을 끌어 길이를 바꿨을 때 무엇이 저장되는가(2026-12-03).
 *
 * 약속은 아래 목록의 「수정」과 같은 전체 교체다. 반복 일정은 블록 하나가 규칙에서 계산된 값이라 고른 범위에 따라
 * 갈린다 — 「이번만」은 그날의 예외(같은 날로 옮기되 시각이 다른 MOVED), 「매주」는 규칙의 시각.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ScheduleView from './ScheduleView.jsx';
import { commitmentAPI, routineAPI } from '../../api/api.js';
import { weekDates } from '../../lib/datetime.js';

vi.mock('../../api/api.js', () => ({
  executionItemAPI: { getByDateRange: vi.fn() },
  routineAPI: {
    list: vi.fn(), occurrences: vi.fn(), update: vi.fn(), addException: vi.fn(), updateException: vi.fn(),
  },
  commitmentAPI: { list: vi.fn(), update: vi.fn() },
}));

// 화면은 이번 주를 그린다 — 화요일에 수업, 수요일에 약속을 둔다.
const [, tuesday, wednesday] = weekDates(0);

const routine = {
  routineId: 3,
  title: '빅데이터분석',
  courseId: null,
  location: '공학관 401',
  daysOfWeek: ['TUESDAY', 'THURSDAY'],
  startTime: '15:00:00',
  endTime: '17:00:00',
  effectiveFrom: '2026-09-01',
  effectiveUntil: null,
  exceptions: [],
};
const lecture = {
  routineId: 3,
  title: '빅데이터분석',
  location: '공학관 401',
  sourceDate: tuesday,
  startAt: `${tuesday}T15:00:00`,
  endAt: `${tuesday}T17:00:00`,
  moved: false,
};
const meetup = {
  commitmentId: 5,
  title: '친구 약속',
  locationText: '홍대',
  startAt: `${wednesday}T19:00:00`,
  endAt: `${wednesday}T21:00:00`,
  version: 4,
};

/** jsdom에는 배치가 없어 격자가 화면 맨 위(0)에서 시작한다. 06시부터 1시간에 40px. */
const yOf = (hour) => (hour - 6) * 40;

function dragEnd(block, fromHour, toHour) {
  const handle = block.querySelector('[data-resize="end"]');
  fireEvent.pointerDown(handle, { clientX: 10, clientY: yOf(fromHour) - 2, button: 0 });
  fireEvent.pointerMove(handle, { clientX: 10, clientY: yOf(toHour) });
  fireEvent.pointerUp(handle, { clientX: 10, clientY: yOf(toHour) });
}

async function renderSchedule() {
  render(<ScheduleView draft={null} projectTitles={{}} projects={[]} />);
  // 격자의 블록과 아래 목록의 줄에 같은 제목이 있다 — 격자 것만 고른다.
  const gridBlock = async (title) => {
    const matches = await screen.findAllByText(title);
    return matches.map((el) => el.closest('.grid-block')).find(Boolean);
  };
  return { lectureBlock: await gridBlock('빅데이터분석'), meetupBlock: await gridBlock('친구 약속') };
}

describe('격자에서 고정 일정 길이 바꾸기', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { executionItemAPI } = await import('../../api/api.js');
    executionItemAPI.getByDateRange.mockResolvedValue([]);
    routineAPI.list.mockResolvedValue([routine]);
    routineAPI.occurrences.mockResolvedValue([lecture]);
    routineAPI.update.mockResolvedValue({});
    routineAPI.addException.mockResolvedValue({});
    routineAPI.updateException.mockResolvedValue({});
    commitmentAPI.list.mockResolvedValue([meetup]);
    commitmentAPI.update.mockImplementation(async (id, payload) => ({ ...meetup, ...payload, version: 5 }));
  });

  it('약속은 시각만 바꾼 전체 교체로 저장한다', async () => {
    const { meetupBlock } = await renderSchedule();

    dragEnd(meetupBlock, 21, 22);

    await waitFor(() => expect(commitmentAPI.update).toHaveBeenCalledTimes(1));
    expect(commitmentAPI.update).toHaveBeenCalledWith(5, {
      title: '친구 약속',
      startAt: `${wednesday}T19:00:00`,
      endAt: `${wednesday}T22:00`,
      locationText: '홍대',
      version: 4,
    });
  });

  it('반복 일정을 「이번만」 바꾸면 그날의 예외로 남기고 그 주를 다시 읽는다', async () => {
    const { lectureBlock } = await renderSchedule();

    dragEnd(lectureBlock, 17, 18);
    // 고르기 전에는 아무것도 저장하지 않는다.
    expect(routineAPI.addException).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '이번만' }));

    await waitFor(() => expect(routineAPI.addException).toHaveBeenCalledTimes(1));
    expect(routineAPI.addException).toHaveBeenCalledWith(3, {
      exceptionDate: tuesday,
      type: 'MOVED',
      movedDate: tuesday,
      movedStartTime: '15:00',
      movedEndTime: '18:00',
      movedLocation: null,
      note: null,
    });
    expect(routineAPI.update).not.toHaveBeenCalled();
    await waitFor(() => expect(routineAPI.occurrences).toHaveBeenCalledTimes(2));
  });

  it('「매주」를 고르면 규칙의 시각만 바꾼 전체 교체로 저장한다', async () => {
    const { lectureBlock } = await renderSchedule();

    dragEnd(lectureBlock, 17, 18);
    fireEvent.click(screen.getByRole('button', { name: '매주' }));

    await waitFor(() => expect(routineAPI.update).toHaveBeenCalledTimes(1));
    expect(routineAPI.update).toHaveBeenCalledWith(3, {
      title: '빅데이터분석',
      courseId: null,
      location: '공학관 401',
      daysOfWeek: ['TUESDAY', 'THURSDAY'],
      startTime: '15:00',
      endTime: '18:00',
      effectiveFrom: '2026-09-01',
      effectiveUntil: null,
    });
    expect(routineAPI.addException).not.toHaveBeenCalled();
  });

  it('이미 옮겨 온 발생분은 그 예외의 시각만 고친다(장소·메모는 그대로)', async () => {
    const exception = {
      routineExceptionId: 9, exceptionDate: '2026-09-01', type: 'MOVED', movedDate: tuesday,
      movedStartTime: '15:00:00', movedEndTime: '17:00:00', movedLocation: '공학관 502', note: '추석 보강',
    };
    routineAPI.list.mockResolvedValue([{ ...routine, exceptions: [exception] }]);
    routineAPI.occurrences.mockResolvedValue([{ ...lecture, sourceDate: '2026-09-01', moved: true }]);
    const { lectureBlock } = await renderSchedule();

    dragEnd(lectureBlock, 17, 18);

    await waitFor(() => expect(routineAPI.updateException).toHaveBeenCalledTimes(1));
    expect(routineAPI.updateException).toHaveBeenCalledWith(3, 9, {
      exceptionDate: '2026-09-01',
      type: 'MOVED',
      movedDate: tuesday,
      movedStartTime: '15:00',
      movedEndTime: '18:00',
      movedLocation: '공학관 502',
      note: '추석 보강',
    });
    expect(routineAPI.addException).not.toHaveBeenCalled();
  });

  it('저장이 거절되면 사유를 보여 주고 그 주를 다시 읽어 되돌린다', async () => {
    commitmentAPI.update.mockRejectedValue(new Error('다른 곳에서 먼저 바뀌었어요'));
    const { meetupBlock } = await renderSchedule();

    dragEnd(meetupBlock, 21, 22);

    expect(await screen.findByText('다른 곳에서 먼저 바뀌었어요')).toBeInTheDocument();
    await waitFor(() => expect(commitmentAPI.list).toHaveBeenCalledTimes(2));
  });
});
