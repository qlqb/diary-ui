import { describe, it, expect } from 'vitest';
import { planDates, subjectMap } from './planMap.js';

const TITLES = { 1: '자료구조', 2: '영어' };
const item = (id, over = {}) => ({
  executionItemId: id, title: `항목 ${id}`, courseId: 1, status: 'PLANNED',
  scheduledDate: null, startTime: null, estimatedMinutes: 60, ...over,
});

describe('계획 지도 계산', () => {
  it('계획 기간의 날짜를 시작·끝을 포함해 늘어놓는다(달이 바뀌어도)', () => {
    expect(planDates('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(planDates('2026-12-07', '2026-12-07')).toEqual(['2026-12-07']);
    expect(planDates(null, '2026-12-07')).toEqual([]);
  });

  it('과목마다 날짜 칸에 그날 공부 시간과 끝낸 시간을 더하고, 칸 안은 시작 시각 순(시각 없는 항목은 뒤)이다', () => {
    const rows = subjectMap({
      items: [
        item(1, { scheduledDate: '2026-12-07', startTime: '19:00', estimatedMinutes: 90, status: 'DONE' }),
        item(2, { scheduledDate: '2026-12-07', estimatedMinutes: 20 }),
        item(3, { scheduledDate: '2026-12-07', startTime: '10:00', estimatedMinutes: 30 }),
        item(4, { scheduledDate: '2026-12-08' }),
      ],
      dates: ['2026-12-07', '2026-12-08', '2026-12-09'],
      projectTitles: TITLES,
    });
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.title).toBe('자료구조');
    expect(row.cells.map((c) => [c.date, c.minutes, c.doneMinutes])).toEqual([
      ['2026-12-07', 140, 90], ['2026-12-08', 60, 0], ['2026-12-09', 0, 0],
    ]);
    expect(row.cells[0].items.map((i) => i.executionItemId)).toEqual([3, 1, 2]);
    expect(row).toMatchObject({ minutes: 200, doneMinutes: 90, count: 4, doneCount: 1, undated: 0 });
  });

  it('날짜를 정하지 않은 항목은 칸에 없고 합계에 들어간다. 계획에서 뺀 항목은 세지 않는다', () => {
    const [row] = subjectMap({
      items: [
        item(1, { scheduledDate: '2026-12-07' }),
        item(2),
        item(3, { scheduledDate: '2026-12-07', status: 'CANCELLED' }),
      ],
      dates: ['2026-12-07'],
      projectTitles: TITLES,
    });
    expect(row.cells[0].minutes).toBe(60);
    expect(row).toMatchObject({ minutes: 120, count: 2, undated: 1 });
  });

  it('과목은 공부 시간이 많은 순이다. 과목이 없는 항목은 "기타", 이름을 모르는 과목은 "프로젝트"로 묶는다', () => {
    const rows = subjectMap({
      items: [
        item(1, { courseId: 2, estimatedMinutes: 30 }),
        item(2, { courseId: null, estimatedMinutes: 20 }),
        item(3, { courseId: 1, estimatedMinutes: 90 }),
        item(4, { courseId: 9, estimatedMinutes: 45 }),
      ],
      dates: [],
      projectTitles: TITLES,
    });
    expect(rows.map((r) => r.title)).toEqual(['자료구조', '프로젝트', '영어', '기타']);
  });

  it('프로젝트가 없는 항목은 제목의 "과목 · 내용" 앞부분으로 묶고, 그 이름의 프로젝트가 있으면 그 줄에 함께 선다', () => {
    // 프로젝트 없는 계정에서 AI가 짠 계획은 항목이 전부 프로젝트 없이 이렇게 온다.
    const rows = subjectMap({
      items: [
        item(1, { courseId: null, title: '네트워크 · TCP 예습', estimatedMinutes: 90 }),
        item(2, { courseId: null, title: '네트워크 · 패킷 흐름', estimatedMinutes: 75 }),
        item(3, { courseId: null, title: '자료구조 · 트리 순회', estimatedMinutes: 30 }),
        item(4, { courseId: 1, title: '자료구조 · 힙', estimatedMinutes: 60 }),
        item(5, { courseId: null, title: '영단어', estimatedMinutes: 20 }),
      ],
      dates: [],
      projectTitles: { 1: '자료구조' },
    });
    expect(rows.map((r) => [r.title, r.count, r.minutes])).toEqual([
      ['네트워크', 2, 165], ['자료구조', 2, 90], ['기타', 1, 20],
    ]);
    expect(rows[1].courseId).toBe(1);
  });
});
