import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import PlanMap from './PlanMap.jsx';

const TITLES = { 1: '자료구조', 2: '영어' };
const DATES = ['2026-12-07', '2026-12-08', '2026-12-09'];
const ITEMS = [
  { executionItemId: 1, courseId: 1, title: '자료구조 · 힙 삽입·삭제', status: 'DONE', scheduledDate: '2026-12-07', startTime: '19:00', estimatedMinutes: 90 },
  { executionItemId: 2, courseId: 1, title: '자료구조 · 트리 순회', status: 'PLANNED', scheduledDate: '2026-12-08', startTime: '20:00', estimatedMinutes: 60 },
  { executionItemId: 3, courseId: 1, title: '자료구조 · 그래프 탐색', status: 'PLANNED', scheduledDate: null, startTime: null, estimatedMinutes: 30 },
  { executionItemId: 4, courseId: 2, title: '영어 · 단어 복습', status: 'PLANNED', scheduledDate: '2026-12-08', startTime: null, estimatedMinutes: 30 },
];

const renderMap = (props = {}) => render(
  <PlanMap items={ITEMS} dates={DATES} projectTitles={TITLES} today="2026-12-08" {...props} />,
);

describe('계획 지도', () => {
  it('맨 위에 계획의 공부 시간 합계와 완료 개수를 쓴다', () => {
    renderMap();
    expect(screen.getByText('3시간 30분')).toBeInTheDocument();
    expect(screen.getByText('4개 중 1개 완료 · 1시간 30분 했어요')).toBeInTheDocument();
  });

  it('과목마다 한 줄(공부 시간이 많은 과목부터), 계획 기간의 하루마다 한 칸이고 오늘 칸에 표시가 있다', () => {
    renderMap();
    const table = screen.getByRole('table', { name: '과목별 날짜별 공부 시간' });
    const [head, first, second] = within(table).getAllByRole('row');
    expect(within(head).getAllByRole('columnheader')).toHaveLength(DATES.length + 2);
    expect(within(head).getByText('오늘')).toBeInTheDocument();
    expect(within(first).getByRole('rowheader')).toHaveTextContent('자료구조');
    expect(within(second).getByRole('rowheader')).toHaveTextContent('영어');
  });

  it('칸의 이름에 그날 항목의 시각·내용·시간·상태가 있다', () => {
    renderMap();
    expect(screen.getByRole('cell', { name: '12/7(월) 자료구조: 19:00 힙 삽입·삭제 · 1시간 30분 · 완료' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '12/8(화) 영어: 시간 미정 단어 복습 · 30분' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '12/9(수) 자료구조: 없음' })).toBeInTheDocument();
  });

  it('막대는 모든 칸이 같은 자를 쓰고, 진한 부분은 끝낸 시간이다', () => {
    renderMap();
    const mon = screen.getByRole('cell', { name: /^12\/7\(월\) 자료구조/ });
    const tue = screen.getByRole('cell', { name: /^12\/8\(화\) 자료구조/ });
    expect(mon).toHaveTextContent('1.5시간');
    expect(mon.querySelector('.plan-map-bar').style.width).toBe('100%');
    expect(mon.querySelector('.plan-map-bar-done').style.width).toBe('100%');
    expect(tue.querySelector('.plan-map-bar').style.width).toBe(`${(60 / 90) * 100}%`);
    expect(tue.querySelector('.plan-map-bar-done').style.width).toBe('0%');
  });

  it('날짜를 정하지 않은 항목은 칸에 없고 합계에 들어가며, 과목 이름 아래에 개수를 쓴다', () => {
    renderMap();
    const [, first] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(first).getByRole('rowheader')).toHaveTextContent('날짜 미정 1개');
    expect(within(first).getAllByRole('cell').at(-1)).toHaveTextContent('3시간1/3');
  });

  it('칸의 시간 글자는 줄여도 정확하다 — 30분 단위면 시간, 아니면 분(75분을 "1.3시간"으로 쓰지 않는다)', () => {
    renderMap({
      items: [
        { executionItemId: 11, courseId: 2, title: '영어 · 독해', status: 'PLANNED', scheduledDate: '2026-12-07', startTime: '10:00', estimatedMinutes: 75 },
        { executionItemId: 12, courseId: 2, title: '영어 · 듣기', status: 'PLANNED', scheduledDate: '2026-12-08', startTime: '10:00', estimatedMinutes: 60 },
        { executionItemId: 13, courseId: 2, title: '영어 · 쓰기', status: 'PLANNED', scheduledDate: '2026-12-09', startTime: '10:00', estimatedMinutes: 150 },
      ],
    });
    expect(screen.getByRole('cell', { name: /^12\/7\(월\) 영어/ })).toHaveTextContent('75분');
    expect(screen.getByRole('cell', { name: /^12\/8\(화\) 영어/ })).toHaveTextContent('1시간');
    expect(screen.getByRole('cell', { name: /^12\/9\(수\) 영어/ })).toHaveTextContent('2.5시간');
  });

  it('처음 뜰 때 오늘이 과목 이름 바로 옆에 오게 옆으로 민다(다 들어가면 밀 곳이 없어 그대로)', () => {
    const box = (left, right) => ({ left, right, top: 0, bottom: 0, width: right - left, height: 0 });
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rectOf() {
      if (this.classList.contains('is-today')) return box(640, 700);
      if (this.classList.contains('plan-map-corner')) return box(0, 150);
      if (this.classList.contains('plan-map-scroll')) return box(0, 600);
      return box(0, 0);
    });
    try {
      // 계획 화면은 항목을 나중에 받는다 — 빈 지도로 먼저 서고 항목이 오면 그때 민다.
      const { rerender } = renderMap({ items: [], today: '2026-12-09' });
      rerender(<PlanMap items={ITEMS} dates={DATES} projectTitles={TITLES} today="2026-12-09" />);
      const scroller = screen.getByRole('table').parentElement;
      expect(scroller.scrollLeft).toBe(640 - 150);

      // 다시 불러와도(같은 기간·같은 오늘) 또 밀지 않는다 — 사람이 옮겨 둔 자리를 지킨다.
      scroller.scrollLeft = 0;
      rerender(<PlanMap items={[...ITEMS]} dates={[...DATES]} projectTitles={TITLES} today="2026-12-09" />);
      expect(scroller.scrollLeft).toBe(0);
    } finally {
      rect.mockRestore();
    }
  });

  it('예상 시간을 적지 않은 항목만 있는 날은 막대 대신 개수를 쓴다', () => {
    renderMap({
      items: [{ executionItemId: 9, courseId: 2, title: '영어 · 발표 준비', status: 'PLANNED', scheduledDate: '2026-12-07', startTime: null, estimatedMinutes: null }],
    });
    const cell = screen.getByRole('cell', { name: '12/7(월) 영어: 시간 미정 발표 준비' });
    expect(cell).toHaveTextContent('1개');
    expect(cell.querySelector('.plan-map-bar')).toBeNull();
  });

  it('범례는 계획한 공부와 한 것 둘이다(시험은 실제 앱에 없어 뺐다)', () => {
    renderMap();
    const legend = screen.getByRole('list', { name: '지도 읽는 법' });
    expect(within(legend).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['계획한 공부', '한 것']);
  });

  it('계획에 남은 항목이 없으면 그리지 않는다', () => {
    const { container } = renderMap({ items: [{ ...ITEMS[0], status: 'CANCELLED' }] });
    expect(container).toBeEmptyDOMElement();
  });
});
