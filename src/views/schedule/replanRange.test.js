/**
 * 재계획 범위 계산. 막대가 보여 주는 숫자(빈 시간·지난 것)가 여기서 나온다.
 */
import { describe, it, expect } from 'vitest';
import { formatDuration, freeTimeUntil, isOverdue } from './replanRange.js';

const TODAY = '2026-12-05';
const item = (id, date, start, end, extra = {}) => ({
  executionItemId: id, scheduledDate: date, startTime: start, endTime: end, status: 'PLANNED', ...extra,
});

describe('freeTimeUntil', () => {
  it('오늘은 지금부터, 다음 날은 09시부터 24시까지를 센다', () => {
    const { days, freeMin } = freeTimeUntil({
      today: TODAY, nowMin: 19 * 60 + 40, endDate: '2026-12-06',
      occurrences: [], commitments: [], items: [], pickedIds: new Set(),
    });

    expect(days.map((d) => [d.date, d.freeMin])).toEqual([[TODAY, 260], ['2026-12-06', 900]]);
    expect(freeMin).toBe(1160);
  });

  it('수업·근무와 그대로 두는 일정은 빼고, 고른 일정은 자리를 차지하지 않는 것으로 본다', () => {
    const base = {
      today: TODAY, nowMin: 8 * 60, endDate: TODAY,
      occurrences: [{ startAt: `${TODAY}T10:00:00`, endAt: `${TODAY}T13:00:00` }],
      commitments: [{ startAt: `${TODAY}T18:00:00`, endAt: `${TODAY}T23:00:00` }],
      items: [item(1, TODAY, '14:00', '15:00'), item(2, TODAY, '15:00', '16:00'), item(3, TODAY, null, null)],
    };

    // 09~24시 900분 − 수업 180 − 근무 300 − 공부 120
    expect(freeTimeUntil({ ...base, pickedIds: new Set() }).freeMin).toBe(300);
    // 1번을 고르면 그 60분이 빈 시간으로 돌아온다. 시각 없는 3번은 고르든 말든 시간을 막지 않는다.
    expect(freeTimeUntil({ ...base, pickedIds: new Set([1, 3]) }).freeMin).toBe(360);
  });

  it('겹치는 일정은 한 번만 빼고, 끝낸 일정은 빼지 않는다', () => {
    const { freeMin } = freeTimeUntil({
      today: TODAY, nowMin: 0, endDate: TODAY,
      occurrences: [{ startAt: `${TODAY}T10:00:00`, endAt: `${TODAY}T12:00:00` }],
      commitments: [],
      items: [item(1, TODAY, '11:00', '13:00'), item(2, TODAY, '20:00', '21:00', { status: 'DONE' })],
      pickedIds: new Set(),
    });

    // 10~13시가 한 덩어리로 180분
    expect(freeMin).toBe(900 - 180);
  });

  it('자정을 넘는 근무는 그날 밤과 다음 날 새벽으로 나뉘고, 새벽(09시 전)은 창 밖이다', () => {
    const { days } = freeTimeUntil({
      today: TODAY, nowMin: 0, endDate: '2026-12-06',
      occurrences: [{ startAt: `${TODAY}T17:00:00`, endAt: '2026-12-06T02:00:00' }],
      commitments: [], items: [], pickedIds: new Set(),
    });

    expect(days[0].freeMin).toBe(900 - 420);
    expect(days[1].freeMin).toBe(900);
  });
});

describe('isOverdue', () => {
  const nowMin = 19 * 60 + 40;

  it('끝 시각이 지난 계획 항목만 지난 것이다 — 진행 중인 것은 아니다', () => {
    expect(isOverdue(item(1, TODAY, '18:01', '19:01'), TODAY, nowMin)).toBe(true);
    expect(isOverdue(item(2, TODAY, '19:01', '20:01'), TODAY, nowMin)).toBe(false);
    expect(isOverdue(item(3, TODAY, '21:00', '22:00'), TODAY, nowMin)).toBe(false);
  });

  it('지난 날짜의 것은 시각이 없어도 지난 것이고, 오늘의 시각 미정은 아니다', () => {
    expect(isOverdue(item(1, '2026-12-03', '15:00', '16:00'), TODAY, nowMin)).toBe(true);
    expect(isOverdue(item(2, '2026-12-03', null, null), TODAY, nowMin)).toBe(true);
    expect(isOverdue(item(3, TODAY, null, null), TODAY, nowMin)).toBe(false);
  });

  it('끝낸 일정은 지난 것이 아니다', () => {
    expect(isOverdue(item(1, '2026-12-03', '15:00', '16:00', { status: 'DONE' }), TODAY, nowMin)).toBe(false);
  });
});

describe('formatDuration', () => {
  it('분과 시간을 읽기 좋게 적는다', () => {
    expect(formatDuration(45)).toBe('45분');
    expect(formatDuration(120)).toBe('2시간');
    expect(formatDuration(567)).toBe('9시간 27분');
  });
});
