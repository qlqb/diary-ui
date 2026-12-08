/**
 * 격자에 장소가 글자로 나오는지 고정한다.
 *
 * 전에는 장소가 title 속성에만 있었다 — 마우스를 올려야만 보이고, 터치에서는 아예 볼 수
 * 없었다. "어디로 가야 하나"는 시간표를 볼 때마다 필요한 값이라 블록 안에 적는다.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import WeekGrid from './WeekGrid.jsx';

const DATES = [
  '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10',
  '2026-09-11', '2026-09-12', '2026-09-13',
];

const lecture = {
  routineId: 3,
  title: '빅데이터분석',
  location: '공학관 401',
  sourceDate: '2026-09-08',
  startAt: '2026-09-08T15:00:00',
  endAt: '2026-09-08T17:00:00',
  moved: false,
};

const meetup = {
  commitmentId: 5,
  title: '친구 약속',
  locationText: '홍대',
  startAt: '2026-09-09T19:00:00',
  endAt: '2026-09-09T21:00:00',
};

function renderGrid(props = {}) {
  return render(
    <WeekGrid
      dates={DATES}
      items={[]}
      draftCards={[]}
      occurrences={[lecture]}
      commitments={[meetup]}
      todayDate="2026-09-08"
      onPatchCard={vi.fn()}
      onSelectItem={vi.fn()}
      onSelectCommitment={vi.fn()}
      {...props}
    />,
  );
}

const study = {
  executionItemId: 11,
  title: '선형대수 3장',
  scheduledDate: '2026-09-08',
  startTime: '09:00',
  endTime: '10:00',
  status: 'PLANNED',
  placementType: 'TIME_FIXED',
  version: 2,
};

/*
 * jsdom에는 배치가 없어 모든 자리가 0이다. 격자는 화면 위 (0,100)에서 시작하고, 시각 칸 46px 뒤로
 * 요일 칸이 100px씩 선다고 놓는다. 격자는 06시부터 1시간에 40px이다.
 */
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

afterEach(() => vi.restoreAllMocks());

/**
 * 확정된 일정도 끌어서 옮긴다(2026-11-30). 누르기만 하면 예전처럼 상세가 열려야 하고,
 * 서버의 이동이 받지 않는 것(끝난 항목)은 끌리지 않아야 한다.
 */
describe('확정 일정 끌어 옮기기', () => {

  it('끌어 놓으면 놓은 요일·시각으로 옮기라고 알린다(길이는 그대로)', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    const onSelectItem = vi.fn();
    renderGrid({ items: [study], onMoveItem, onSelectItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    // 블록 위에서 10px 아래를 잡아, 목요일 14시 자리로 끈다.
    fireEvent.pointerDown(block, { clientX: xOfDay(1), clientY: yOf(9) + 10, button: 0 });
    fireEvent.pointerMove(block, { clientX: xOfDay(3), clientY: yOf(14) + 10 });
    fireEvent.pointerUp(block, { clientX: xOfDay(3), clientY: yOf(14) + 10 });
    fireEvent.click(block);

    expect(onMoveItem).toHaveBeenCalledWith(study, { toDate: '2026-09-10', startTime: '14:00', endTime: '15:00' });
    // 옮기자마자 상세가 열리지 않는다.
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it('요일 칸의 오른쪽 끝에 놓아도 그 요일이다(시각 칸 폭만큼 밀리지 않는다)', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    renderGrid({ items: [study], onMoveItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    fireEvent.pointerDown(block, { clientX: xOfDay(1), clientY: yOf(9), button: 0 });
    // 수요일 칸은 246~346이다.
    fireEvent.pointerUp(block, { clientX: 340, clientY: yOf(9) });

    expect(onMoveItem).toHaveBeenCalledWith(study, { toDate: '2026-09-09', startTime: '09:00', endTime: '10:00' });
  });

  it('늦게 놓으면 그날 안에서 끝나게 당긴다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    renderGrid({ items: [study], onMoveItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    fireEvent.pointerDown(block, { clientX: xOfDay(1), clientY: yOf(9), button: 0 });
    fireEvent.pointerUp(block, { clientX: xOfDay(1), clientY: yOf(23) + 20 });

    expect(onMoveItem).toHaveBeenCalledWith(study, { toDate: '2026-09-08', startTime: '23:00', endTime: '00:00' });
  });

  it('누르기만 하면 옮기지 않고 상세를 연다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    const onSelectItem = vi.fn();
    renderGrid({ items: [study], onMoveItem, onSelectItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    fireEvent.pointerDown(block, { clientX: xOfDay(1), clientY: yOf(9) + 10, button: 0 });
    fireEvent.pointerUp(block, { clientX: xOfDay(1) + 2, clientY: yOf(9) + 11 });
    fireEvent.click(block);

    expect(onMoveItem).not.toHaveBeenCalled();
    expect(onSelectItem).toHaveBeenCalledWith(study);
  });

  it('끝난 일정은 끌리지 않는다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    renderGrid({ items: [{ ...study, status: 'DONE' }], onMoveItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    fireEvent.pointerDown(block, { clientX: xOfDay(1), clientY: yOf(9), button: 0 });
    fireEvent.pointerUp(block, { clientX: xOfDay(3), clientY: yOf(14) });

    expect(onMoveItem).not.toHaveBeenCalled();
  });
});

/**
 * 블록의 위·아래 끝을 끌어 길이를 바꾼다(2026-12-03). 잡지 않은 쪽 끝은 그대로여야 하고, 종류마다 저장 길이 다르다 —
 * 확정 일정은 같은 날 안의 이동, 초안은 초안 상태, 약속은 약속 수정, 반복 일정은 「이번만/매주」를 고른 뒤에만.
 */
describe('블록 끝을 끌어 길이 바꾸기', () => {
  const handleOf = (block, edge) => block.querySelector(`[data-resize="${edge}"]`);

  /** 손잡이를 fromHour에서 잡아 toY까지 끌고 놓는다. */
  function dragHandle(block, edge, fromY, toY) {
    const handle = handleOf(block, edge);
    fireEvent.pointerDown(handle, { clientX: 100, clientY: fromY, button: 0 });
    fireEvent.pointerMove(handle, { clientX: 100, clientY: toY });
    fireEvent.pointerUp(handle, { clientX: 100, clientY: toY });
    fireEvent.click(handle);
  }

  it('확정 일정의 아래 끝을 끌면 끝 시각만 바뀐다(옮기지도, 상세를 열지도 않는다)', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    const onSelectItem = vi.fn();
    renderGrid({ items: [study], onMoveItem, onSelectItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    dragHandle(block, 'end', yOf(10) - 2, yOf(11) + 20);

    expect(onMoveItem).toHaveBeenCalledTimes(1);
    expect(onMoveItem).toHaveBeenCalledWith(study, { toDate: '2026-09-08', startTime: '09:00', endTime: '11:30' });
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it('위 끝을 끌면 시작 시각만 바뀐다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    renderGrid({ items: [study], onMoveItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    dragHandle(block, 'start', yOf(9) + 2, yOf(8) + 20);

    expect(onMoveItem).toHaveBeenCalledWith(study, { toDate: '2026-09-08', startTime: '08:30', endTime: '10:00' });
  });

  it('끄는 동안 블록이 따라 늘어나고 시각이 범위로 보인다', () => {
    mockLayout();
    renderGrid({ items: [study], onMoveItem: vi.fn() });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    const handle = handleOf(block, 'end');
    fireEvent.pointerDown(handle, { clientX: 100, clientY: yOf(10) - 2, button: 0 });
    fireEvent.pointerMove(handle, { clientX: 100, clientY: yOf(12) });

    // 09:00~12:00 = 3시간 = 120px
    expect(block.style.height).toBe('120px');
    expect(block).toHaveTextContent('09:00~12:00');
  });

  it('반대쪽 끝을 넘겨 끌어도 15분은 남는다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    renderGrid({ items: [study], onMoveItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    dragHandle(block, 'end', yOf(10) - 2, yOf(7));

    expect(onMoveItem).toHaveBeenCalledWith(study, { toDate: '2026-09-08', startTime: '09:00', endTime: '09:15' });
  });

  it('자정까지 늘리면 끝이 00:00(그날 자정)이다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    renderGrid({ items: [{ ...study, startTime: '22:00', endTime: '23:00' }], onMoveItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    dragHandle(block, 'end', yOf(23) - 2, yOf(24) + 60);

    expect(onMoveItem.mock.calls[0][1]).toEqual({ toDate: '2026-09-08', startTime: '22:00', endTime: '00:00' });
  });

  it('손잡이를 누르기만 하면 길이는 그대로고 상세가 열린다', () => {
    mockLayout();
    const onMoveItem = vi.fn();
    const onSelectItem = vi.fn();
    renderGrid({ items: [study], onMoveItem, onSelectItem });

    const block = screen.getByRole('button', { name: /선형대수 3장/ });
    dragHandle(block, 'end', yOf(10) - 2, yOf(10) - 1);

    expect(onMoveItem).not.toHaveBeenCalled();
    expect(onSelectItem).toHaveBeenCalledWith(study);
  });

  it('끝난 일정과 보기 전용 격자에는 손잡이가 없다', () => {
    renderGrid({ items: [{ ...study, status: 'DONE' }], onMoveItem: vi.fn(), onPatchCard: undefined });
    expect(document.querySelectorAll('[data-resize]')).toHaveLength(0);
  });

  it('초안 블록은 초안 상태만 바꾼다(길이도 같이 맞춘다)', () => {
    mockLayout();
    const onPatchCard = vi.fn();
    const card = {
      proposalItemId: 7, operation: 'CREATE', excluded: false, title: '자료구조 복습', expectedMinutes: 60,
      placementType: 'TIME_FIXED', scheduledDate: '2026-09-10', startTime: '13:00', endTime: '14:00',
    };
    renderGrid({ draftCards: [card], onPatchCard });

    const block = screen.getByRole('button', { name: /자료구조 복습/ });
    dragHandle(block, 'end', yOf(14) - 2, yOf(15));

    expect(onPatchCard).toHaveBeenCalledTimes(1);
    expect(onPatchCard).toHaveBeenCalledWith(7, {
      startTime: '13:00', endTime: '15:00', expectedMinutes: 120, autoPlaced: false, placementType: 'TIME_FIXED',
    });
  });

  it('약속은 건드린 쪽 끝만 새 시각으로 알리고, 수정 폼을 열지 않는다', () => {
    mockLayout();
    const onResizeCommitment = vi.fn();
    const onSelectCommitment = vi.fn();
    renderGrid({ onResizeCommitment, onSelectCommitment });

    const block = screen.getByRole('button', { name: /친구 약속/ });
    dragHandle(block, 'end', yOf(21) - 2, yOf(22));

    expect(onResizeCommitment).toHaveBeenCalledWith(meetup, {
      startAt: '2026-09-09T19:00:00', endAt: '2026-09-09T22:00',
    });
    expect(onSelectCommitment).not.toHaveBeenCalled();
  });

  it('자정을 넘는 약속은 이음매(자정)에 손잡이가 없고, 다음 날 조각의 끝으로 끝 시각을 바꾼다', () => {
    mockLayout();
    const onResizeCommitment = vi.fn();
    const night = { ...meetup, startAt: '2026-09-09T22:00:00', endAt: '2026-09-10T02:00:00' };
    // 격자는 새벽에 시작하는 실행 항목·반복 일정이 있을 때만 0시부터 그린다 — 새벽 공부 하나를 둬서 다음 날 조각이 보이게 한다.
    const dawnStudy = { ...study, executionItemId: 12, title: '새벽 공부', scheduledDate: '2026-09-12', startTime: '01:00', endTime: '01:30' };
    renderGrid({ occurrences: [], commitments: [night], items: [dawnStudy], onResizeCommitment });

    // 0시부터 1시간에 40px.
    const [evening, dawn] = screen.getAllByRole('button', { name: /친구 약속/ });
    expect(handleOf(evening, 'start')).not.toBeNull();
    expect(handleOf(evening, 'end')).toBeNull();
    expect(handleOf(dawn, 'start')).toBeNull();

    const yFromMidnight = (hour) => GRID_TOP + hour * 40;
    dragHandle(dawn, 'end', yFromMidnight(2) - 2, yFromMidnight(3));

    expect(onResizeCommitment).toHaveBeenCalledWith(night, {
      startAt: '2026-09-09T22:00:00', endAt: '2026-09-10T03:00',
    });
  });

  describe('반복 일정', () => {
    const lectureBlock = () => screen.getByText('빅데이터분석').closest('.grid-block');

    it('놓으면 저장하지 않고 「이번만 / 매주」를 묻는다 — 이번만', () => {
      mockLayout();
      const onResizeOccurrence = vi.fn();
      renderGrid({ onResizeOccurrence });

      dragHandle(lectureBlock(), 'end', yOf(17) - 2, yOf(18));

      expect(onResizeOccurrence).not.toHaveBeenCalled();
      // 고르기 전에도 블록은 놓은 길이로 보인다(15:00~18:00 = 120px).
      expect(lectureBlock().style.height).toBe('120px');

      fireEvent.click(screen.getByRole('button', { name: '이번만' }));

      expect(onResizeOccurrence).toHaveBeenCalledWith(lecture, {
        startAt: '2026-09-08T15:00:00', endAt: '2026-09-08T18:00', scope: 'ONCE',
      });
      expect(screen.queryByRole('button', { name: '이번만' })).not.toBeInTheDocument();
    });

    it('매주를 고르면 규칙을 바꾸라고 알린다', () => {
      mockLayout();
      const onResizeOccurrence = vi.fn();
      renderGrid({ onResizeOccurrence });

      dragHandle(lectureBlock(), 'start', yOf(15) + 2, yOf(14) + 20);
      fireEvent.click(screen.getByRole('button', { name: '매주' }));

      expect(onResizeOccurrence).toHaveBeenCalledWith(lecture, {
        startAt: '2026-09-08T14:30', endAt: '2026-09-08T17:00:00', scope: 'ALWAYS',
      });
    });

    it('고르지 않고 Esc나 바깥을 누르면 없던 일이다', () => {
      mockLayout();
      const onResizeOccurrence = vi.fn();
      renderGrid({ onResizeOccurrence });

      dragHandle(lectureBlock(), 'end', yOf(17) - 2, yOf(18));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('button', { name: '이번만' })).not.toBeInTheDocument();
      // 15:00~17:00 = 80px로 돌아온다.
      expect(lectureBlock().style.height).toBe('80px');

      dragHandle(lectureBlock(), 'end', yOf(17) - 2, yOf(18));
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole('button', { name: '매주' })).not.toBeInTheDocument();
      expect(onResizeOccurrence).not.toHaveBeenCalled();
    });

    it('이미 옮겨 온 발생분(보강)은 묻지 않고 그날만 바꾼다', () => {
      mockLayout();
      const onResizeOccurrence = vi.fn();
      const makeup = { ...lecture, sourceDate: '2026-09-01', moved: true };
      renderGrid({ occurrences: [makeup], onResizeOccurrence });

      dragHandle(lectureBlock(), 'end', yOf(17) - 2, yOf(18));

      expect(screen.queryByRole('button', { name: '이번만' })).not.toBeInTheDocument();
      expect(onResizeOccurrence).toHaveBeenCalledWith(makeup, {
        startAt: '2026-09-08T15:00:00', endAt: '2026-09-08T18:00', scope: 'ONCE',
      });
    });

    it('같은 날 시각만 달라진 예외는 「보강」이 아니라 「시간 변경」으로 적는다', () => {
      renderGrid({ occurrences: [{ ...lecture, moved: true }] });
      expect(screen.getByText('시간 변경')).toBeInTheDocument();
      expect(screen.queryByText('보강')).not.toBeInTheDocument();
    });
  });
});

describe('주간 격자의 장소', () => {
  it('반복 일정의 장소가 블록 안에 나온다', () => {
    renderGrid();
    expect(screen.getByText('공학관 401')).toBeInTheDocument();
  });

  it('약속의 장소가 블록 안에 나온다', () => {
    renderGrid();
    expect(screen.getByText('홍대')).toBeInTheDocument();
  });

  it('장소가 없으면 빈 자리를 만들지 않는다', () => {
    renderGrid({
      occurrences: [{ ...lecture, location: null }],
      commitments: [{ ...meetup, locationText: null }],
    });
    expect(screen.getByText('빅데이터분석')).toBeInTheDocument();
    expect(screen.queryByText('공학관 401')).not.toBeInTheDocument();
    expect(screen.queryByText('홍대')).not.toBeInTheDocument();
  });
});
