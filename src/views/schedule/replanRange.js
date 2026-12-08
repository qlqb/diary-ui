/**
 * 재계획 범위 계산(순수 함수). 화면이 보여 주는 숫자 두 개 — 고른 분량과, 지금부터 기간 끝까지의 빈 시간 — 을 만든다.
 *
 * 빈 시간은 서버의 후보 창(09:00~24:00)에서 수업·근무 같은 고정 일정과, 고르지 않아 제자리에 남는 공부를 뺀 것이다.
 * 고른 항목은 어차피 다시 놓일 것이라 자리를 차지하지 않는 것으로 본다. 여기서는 사실만 계산하고 판단은 하지 않는다.
 */
export const DAY_START_MIN = 9 * 60;
export const DAY_END_MIN = 24 * 60;

const minOf = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const dateOf = (iso) => iso.slice(0, 10);
const timeOf = (iso) => iso.slice(11, 16);

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + n);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function datesBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 한 일정(시작·끝이 다른 날일 수 있다)이 그 날짜에서 차지하는 [시작분, 끝분]. 없으면 null. */
function sliceOnDate(startDate, startMin, endDate, endMin, date) {
  if (date < startDate || date > endDate) return null;
  const s = date === startDate ? startMin : 0;
  const e = date === endDate ? endMin : 24 * 60;
  return e > s ? [s, e] : null;
}

function itemSlice(item, date) {
  if (!item.startTime || !item.endTime) return null;
  const s = minOf(item.startTime);
  const e = minOf(item.endTime);
  const endDate = e <= s ? addDays(item.scheduledDate, 1) : item.scheduledDate;
  return sliceOnDate(item.scheduledDate, s, endDate, e, date);
}

function spanSlice(span, date) {
  return sliceOnDate(dateOf(span.startAt), minOf(timeOf(span.startAt)), dateOf(span.endAt), minOf(timeOf(span.endAt)), date);
}

/** 겹치는 구간을 합친 뒤 [lo, hi] 창 안에 들어오는 길이의 합. */
function coveredMinutes(intervals, lo, hi) {
  const clipped = intervals
    .map(([s, e]) => [Math.max(s, lo), Math.min(e, hi)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cursor = lo;
  for (const [s, e] of clipped) {
    if (e <= cursor) continue;
    total += e - Math.max(s, cursor);
    cursor = e;
  }
  return total;
}

/**
 * @param today 'YYYY-MM-DD', nowMin 지금(분)
 * @param endDate 기간 끝(그날 24:00까지)
 * @param occurrences 반복 일정 발생분, commitments 약속 — { startAt, endAt }
 * @param items 그 기간의 실행 항목, pickedIds 고른 항목 id Set
 * @returns { days: [{ date, windowMin, busyMin, freeMin }], freeMin }
 */
export function freeTimeUntil({ today, nowMin, endDate, occurrences, commitments, items, pickedIds }) {
  const days = datesBetween(today, endDate).map((date) => {
    const lo = date === today ? Math.max(DAY_START_MIN, Math.min(nowMin, DAY_END_MIN)) : DAY_START_MIN;
    const busy = [];
    for (const o of occurrences ?? []) {
      const slice = spanSlice(o, date);
      if (slice) busy.push(slice);
    }
    for (const c of commitments ?? []) {
      const slice = spanSlice(c, date);
      if (slice) busy.push(slice);
    }
    for (const item of items ?? []) {
      if (item.status !== 'PLANNED' || pickedIds.has(item.executionItemId)) continue;
      const slice = itemSlice(item, date);
      if (slice) busy.push(slice);
    }
    const windowMin = DAY_END_MIN - lo;
    const busyMin = coveredMinutes(busy, lo, DAY_END_MIN);
    return { date, windowMin, busyMin, freeMin: windowMin - busyMin };
  });
  return { days, freeMin: days.reduce((sum, d) => sum + d.freeMin, 0) };
}

/** 예정 시각이 이미 지난 계획 항목인가. 시각 미정은 날짜가 지났을 때만 밀린 것으로 본다. */
export function isOverdue(item, today, nowMin) {
  if (item.status !== 'PLANNED') return false;
  if (item.scheduledDate < today) return true;
  if (item.scheduledDate > today) return false;
  if (!item.startTime || !item.endTime) return false;
  const s = minOf(item.startTime);
  const e = minOf(item.endTime);
  return e > s && e <= nowMin;
}

export function formatDuration(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}분`;
  return r === 0 ? `${h}시간` : `${h}시간 ${r}분`;
}
