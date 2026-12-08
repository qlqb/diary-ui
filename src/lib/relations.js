/**
 * 일정 관계("이 항목은 이 일정 전까지", 설계 23번)를 사람이 읽는 말로. 서버 RelationText와 같은 문장을 만든다.
 *
 * 관계 하나: { kind: 'BEFORE'|'AFTER', targetType, label, targetTitle, targetStartAt, targetEndAt, basis }
 *  - BEFORE: 이 항목은 대상이 시작하기 전에 끝나야 한다 → "자료구조 시험(12/8 화 14:00) 전"
 *  - AFTER: 이 항목은 대상이 끝난 뒤에 시작해야 한다 → "자료구조 수업(12/8 화 14:00~17:00) 뒤"
 *  - 이름이 없으면(그냥 시각) 시각만 → "12/9 수 18:00 전"
 * 0시 경계(날짜만 있는 과제 마감 = 그다음 날 0시)는 "12/8 월 24:00"으로 적는다 — "12/9 0:00"은 하루 늦게 읽힌다.
 */

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

/** 관계의 출처. 계획 AI가 건 것과 사람이 정한 것을 구분해 말한다. */
export const RELATION_BASIS_LABEL = {
  PLAN_AI: '계획 AI가 건 관계',
  USER: '직접 정함',
};

const pad = (n) => String(n).padStart(2, '0');

function parse(iso) {
  if (!iso) return null;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? null : at;
}

const isMidnight = (at) => at.getHours() === 0 && at.getMinutes() === 0;

/** "12/8 화 14:00". 0시는 전날 24:00. */
export function relationWhen(iso) {
  const at = parse(iso);
  if (!at) return null;
  if (isMidnight(at)) {
    const prev = new Date(at.getTime());
    prev.setDate(prev.getDate() - 1);
    return `${prev.getMonth() + 1}/${prev.getDate()} ${WEEKDAY_KO[prev.getDay()]} 24:00`;
  }
  return `${at.getMonth() + 1}/${at.getDate()} ${WEEKDAY_KO[at.getDay()]} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function span(kind, startIso, endIso) {
  const start = parse(startIso);
  const end = parse(endIso);
  if (kind === 'AFTER' && start && end && end.getTime() !== start.getTime()) {
    const sameDay = start.toDateString() === end.toDateString() && !isMidnight(end);
    return `${relationWhen(startIso)}~${sameDay ? `${pad(end.getHours())}:${pad(end.getMinutes())}` : relationWhen(endIso)}`;
  }
  return relationWhen(kind === 'AFTER' && endIso ? endIso : startIso);
}

/** 관계 한 줄. 시각을 모르면 null. */
export function relationLine(relation) {
  if (!relation) return null;
  const when = span(relation.kind, relation.targetStartAt, relation.targetEndAt);
  if (!when) return null;
  const name = relation.label || relation.targetTitle || null;
  return `${name ? `${name}(${when})` : when}${relation.kind === 'AFTER' ? ' 뒤' : ' 전'}`;
}

/**
 * 옮기기 응답의 relationIssues로 안내 한 줄을 만든다. 서버가 막지 않고 알려만 준 것이다(설계 23번 2단계).
 * 어긋난 관계가 없으면 null.
 */
export function relationNoticeOf(item, moved) {
  const issues = Array.isArray(moved?.relationIssues) ? moved.relationIssues : [];
  const messages = issues.map((issue) => issue?.message).filter(Boolean);
  if (messages.length === 0) return null;
  return { title: moved?.title ?? item?.title ?? '옮긴 일정', messages };
}

/** 화면 상태에 넣을 항목에서 일회성 안내(relationIssues)를 뗀다. */
export function withoutRelationIssues(item) {
  if (!item || !Object.prototype.hasOwnProperty.call(item, 'relationIssues')) return item;
  const copy = { ...item };
  delete copy.relationIssues;
  return copy;
}
