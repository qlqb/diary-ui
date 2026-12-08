/**
 * 계획 지도의 계산 — 과목 × 날짜. 2026-12-06 시안(day-card-sandbox 3차)의 계획 지도를 실제 앱에 옮겼다.
 *
 * 시안과 다른 점:
 *   · 시험이 없다. 실제 앱에는 시험 날짜를 담는 곳이 없다(시험 범위는 기억으로만 있다). 그래서 시험 칸·D-day·
 *     "시험 전 마지막 칸"을 뺐고, 줄 순서도 시험이 이른 순이 아니라 공부 시간이 많은 순이다.
 *   · 하루는 항목의 날짜(scheduledDate) 그대로다 — 오늘·일정 화면과 같이 자정에서 끊는다. 시안은 06시에 끊었다.
 *   · 프로젝트가 없는 항목도 과목 줄에 선다(제목의 "과목 · 내용" 앞부분). 프로젝트 없는 계정에서 AI가 짠 계획은
 *     항목 전부가 프로젝트 없이 "자료구조 · …", "네트워크 · …"로 온다 — 시안처럼 프로젝트로만 묶으면 "기타" 한 줄이 된다.
 *
 * 저장하지 않고 그릴 때마다 계산한다.
 */
import { minutesOf, shiftDate, toHHmm } from './datetime.js';
import { splitTitle } from './planItemText.js';

/** 계획 기간의 날짜들(시작·끝 포함). */
export function planDates(startDate, endDate) {
  const out = [];
  if (!startDate || !endDate) return out;
  for (let d = startDate; d <= endDate; d = shiftDate(d, 1)) out.push(d);
  return out;
}

const minutesOfItem = (item) => item.estimatedMinutes ?? 0;
const sumMinutes = (list) => list.reduce((s, i) => s + minutesOfItem(i), 0);
const doneOf = (list) => list.filter((i) => i.status === 'DONE');
/** 칸 안 순서: 시작 시각 순, 시각이 없는 항목은 뒤. */
const startKey = (item) => minutesOf(toHHmm(item.startTime)) ?? 24 * 60;

/**
 * 항목이 어느 과목 줄에 서는가.
 *   · 프로젝트가 있으면 그 프로젝트(이름을 모르면 '프로젝트').
 *   · 없으면 제목의 "과목 · 내용" 앞부분(지금 카드와 같은 규칙, splitTitle). 그 이름의 프로젝트가 있으면 그 줄에 함께 선다.
 *   · 나눌 것이 없으면 '기타'(계획 초안과 같은 말).
 */
function subjectOf(item, projectTitles, courseIdByTitle) {
  if (item.courseId != null) {
    return { key: `course:${item.courseId}`, courseId: item.courseId, title: projectTitles[item.courseId] || '프로젝트' };
  }
  const { subject, detail } = splitTitle(item, projectTitles);
  if (detail == null) return { key: 'none', courseId: null, title: '기타' };
  const courseId = courseIdByTitle.get(subject);
  if (courseId != null) return { key: `course:${courseId}`, courseId, title: subject };
  return { key: `title:${subject}`, courseId: null, title: subject };
}

/**
 * 줄 = 과목(공부 시간이 많은 과목부터), 칸 = dates의 하루.
 * 계획에서 뺀 항목(CANCELLED)은 세지 않는다. 날짜를 정하지 않은 항목은 칸에는 없고 과목 합계에는 들어간다(undated).
 * @returns [{ key, courseId, title, cells: [{ date, items, minutes, doneMinutes }],
 *             minutes, doneMinutes, count, doneCount, undated }]
 */
export function subjectMap({ items = [], dates = [], projectTitles = {} }) {
  const courseIdByTitle = new Map(Object.entries(projectTitles).map(([id, title]) => [title, Number(id)]));
  const groups = new Map();
  for (const item of items) {
    if (item.status === 'CANCELLED') continue;
    const subject = subjectOf(item, projectTitles, courseIdByTitle);
    if (!groups.has(subject.key)) groups.set(subject.key, { ...subject, list: [] });
    groups.get(subject.key).list.push(item);
  }
  const rows = [...groups.values()].map(({ key, courseId, title, list }) => {
    const cells = dates.map((date) => {
      const here = list.filter((i) => i.scheduledDate === date).sort((a, b) => startKey(a) - startKey(b));
      return { date, items: here, minutes: sumMinutes(here), doneMinutes: sumMinutes(doneOf(here)) };
    });
    return {
      key,
      courseId,
      title,
      cells,
      minutes: sumMinutes(list),
      doneMinutes: sumMinutes(doneOf(list)),
      count: list.length,
      doneCount: doneOf(list).length,
      undated: list.filter((i) => !i.scheduledDate).length,
    };
  });
  return rows.sort((a, b) => b.minutes - a.minutes);
}
