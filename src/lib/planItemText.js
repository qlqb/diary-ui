/**
 * 항목의 "할 일"과 "완료 기준"을 나눠 읽는다.
 *
 * 서버는 실행 조각에 설명(description) 한 칸만 남기므로 생성 결과를 "행동 · 완료: 기준"으로 합쳐 저장한다
 * (PlanResultNormalizer). 완료 기준이 따로 있을 때 설명 전체를 숨기면 행동이 사라지고, 그대로 보이면 기준이 두 번
 * 보인다. 그래서 설명에서 "· 완료: …" 꼬리만 떼어 행동으로 쓴다. 떼고 남는 것이 없으면 행동이 없는 것이다.
 */
const DONE_TAIL = /\s*[·•-]?\s*완료\s*[:：]\s*[\s\S]*$/;

export function actionOf(description, doneCriteria) {
  if (!description) return null;
  let text = String(description);
  if (DONE_TAIL.test(text)) {
    text = text.replace(DONE_TAIL, '');
  } else if (doneCriteria && text.trim() === String(doneCriteria).trim()) {
    return null;
  }
  text = text.trim().replace(/[·•,]\s*$/, '').trim();
  return text.length > 0 ? text : null;
}

/** 설명에 붙은 완료 기준. 항목에 따로 있으면 그것을 쓴다. */
export function doneCriteriaOf(description, doneCriteria) {
  if (doneCriteria) return doneCriteria;
  const m = description ? String(description).match(/완료\s*[:：]\s*([\s\S]+)$/) : null;
  return m ? m[1].trim() : null;
}

const TITLE_SEP = ' · ';

/**
 * 제목을 과목과 내용으로 나눠 읽는다 — "자료구조 · 힙 정리" → { subject: '자료구조', detail: '힙 정리' }.
 * 과목은 항목의 프로젝트 이름이 먼저다(제목이 그 이름으로 시작하면 떼고, 아니면 제목 전체가 내용).
 * 프로젝트가 없으면 제목의 첫 " · " 앞을 과목으로 본다. 나눌 것이 없으면 제목 전체가 과목이고 내용은 없다.
 * (2026-12-06 시안 day-card-sandbox의 lib/dayCard.js에서 옮겼다 — 오늘의 지금 카드가 쓴다.)
 */
export function splitTitle(item, projectTitles = {}) {
  const title = item.title ?? '';
  const course = item.courseId != null ? projectTitles[item.courseId] : null;
  if (course && title.startsWith(course + TITLE_SEP)) {
    return { subject: course, detail: title.slice(course.length + TITLE_SEP.length) };
  }
  if (course && title !== course) return { subject: course, detail: title };
  const at = title.indexOf(TITLE_SEP);
  if (at > 0) return { subject: title.slice(0, at), detail: title.slice(at + TITLE_SEP.length) };
  return { subject: title, detail: null };
}

/** 시작 자료 한 줄. 쪽으로 곧장 갈 수 있으면 그렇게, 아니면 위치를 글로. */
export function startSourceLine(source) {
  if (!source) return null;
  const where = [source.filename, source.locator].filter(Boolean).join(' · ');
  if (source.state === 'DELETED') return `${where} — 자료가 지워졌어요`;
  if (source.state === 'CHANGED') return `${where} — 계획을 만든 뒤 파일이 바뀌었어요. 위치를 다시 확인해 주세요`;
  return where;
}
