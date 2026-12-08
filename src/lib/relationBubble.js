/**
 * 관계 말풍선(설계 23번 3단계, 2026-12-08)의 말 만들기와 상태 맞추기. 화면 상태는 일정 화면(ScheduleView)이 들고, 여기는
 * 글과 순수 계산만 한다.
 *
 * 말풍선 한 개 = 관계를 어긴 항목 하나.
 *  - 첫 줄: 서버가 실어 준 사실(issue.message) — "자료구조 시험(12/8 화 14:00) 뒤예요."
 *  - 둘째 줄: 다른 자리 묻기(relationAPI.alternatives)의 답. 서버가 빈 곳을 세어 없으면 그 사실만(AI 없음), 있으면 AI가 고른
 *    자리와 서버가 만든 한 문장.
 *  - 접으면 블록에 표시("시험 뒤")만 남는다. [그대로 두기]를 누르면 흐린 표시.
 *
 * 안내(issue) 하나: { code: LATE|EARLY|MISSING, kind: BEFORE|AFTER, name, targetAt, message, relationId, key, acknowledged }
 */
import { formatDateShort, weekdayKo } from './datetime.js';
import { relationWhen } from './relations.js';

/** 말풍선 첫 줄. 여러 관계가 어긋나면 이어 쓴다. */
export function factLine(issues) {
  const messages = (issues ?? []).map((i) => i?.message).filter(Boolean);
  return messages.length > 0 ? `${messages.join(' · ')}.` : null;
}

/**
 * 블록에 남는 짧은 표시. 앞 관계(전)를 어기면 "시험 뒤", 뒤 관계(뒤)를 어기면 "수업 전" — 지금 이 블록이 관계의 어느 쪽에
 * 있는지다. 대상이 없어졌으면 "시험 없어짐". 이름의 마지막 낱말만 쓴다("자료구조 시험" → 시험). 이름이 없는 그냥 시각이면
 * "마감 뒤"·"시작 전".
 */
export function markText(issues) {
  const first = (issues ?? [])[0];
  if (!first) return null;
  const word = shortName(first.name)
    || (first.code === 'MISSING' ? '일정' : first.kind === 'AFTER' ? '시작' : '마감');
  const more = issues.length > 1 ? ` 외 ${issues.length - 1}` : '';
  if (first.code === 'MISSING') return `${word} 없어짐${more}`;
  return `${word} ${first.kind === 'AFTER' ? '전' : '뒤'}${more}`;
}

/**
 * 이름을 줄인다 — 마지막 낱말("자료구조 시험" → 시험). 마지막 낱말이 숫자나 한 글자면 앞 낱말까지("과제 2" → 과제 2).
 * 서버 RelationBubbleService.lastWord와 같은 규칙이다.
 */
export function shortName(name) {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const last = words[words.length - 1];
  return words.length > 1 && (/^\d+$/.test(last) || [...last].length === 1) ? words.slice(-2).join(' ') : last;
}

/** 다른 자리를 찾을 것이 있는가 — 대상이 없어진 관계만 어긋났으면 지킬 시각이 없어 찾지 않는다. */
export function canSearch(issues) {
  return (issues ?? []).some((i) => i && i.code !== 'MISSING');
}

/** 마지막 글자에 받침이 있는가. 숫자는 읽는 소리로(2 이 → 없음, 3 삼 → 있음). 한글·숫자가 아니면 null. */
function hasBatchim(word) {
  const last = (word ?? '').slice(-1);
  if (/\d/.test(last)) return '013678'.includes(last);
  const code = last.charCodeAt(0);
  if (!(code >= 0xac00 && code <= 0xd7a3)) return null;
  return (code - 0xac00) % 28 !== 0;
}
const subjectParticle = (word) => ({ true: '이', false: '가' }[hasBatchim(word)] ?? '이(가)');
const objectParticle = (word) => ({ true: '을', false: '를' }[hasBatchim(word)] ?? '을(를)');

/**
 * [AI에게 더 물어보기]가 입력창에 적는 글. 보내지는 않는다(AI 버튼은 채우기만).
 * 사용자가 AI에게 하는 말투(반말)로 적는다 — 서버 문장("…뒤예요")을 그대로 붙이면 말투가 섞인다.
 */
export function askText(item, issues) {
  const day = item.scheduledDate ? `${formatDateShort(item.scheduledDate)}(${weekdayKo(item.scheduledDate)})` : '';
  const where = item.startTime ? `${day} ${item.startTime}~${item.endTime}` : day;
  const parts = (issues ?? []).map((i) => {
    if (i.code === 'MISSING') {
      return i.name ? `${i.name}${subjectParticle(i.name)} 일정에서 없어졌어` : '기준으로 삼던 일정이 없어졌어';
    }
    const at = relationWhen(i.targetAt);
    if (!i.name) return i.kind === 'AFTER' ? `정한 시각(${at})보다 일찍 시작하게 됐어` : `정한 시각(${at})보다 늦게 끝나게 됐어`;
    return i.kind === 'AFTER'
      ? `${i.name}${subjectParticle(i.name)} 끝나기(${at}) 전이 됐어`
      : `${i.name}(${at}) 뒤가 됐어`;
  });
  return `「${item.title}」${objectParticle(item.title)} ${where}로 옮겼더니 ${parts.join(', ')}. 어떻게 하면 좋을까?`;
}

/** 항목 응답에 실린 관계 중 지금 자리가 어긴 것들(서버가 시각 있는 예정 항목만 본다). */
export function issuesOf(item) {
  return (item?.relations ?? []).map((r) => r?.issue).filter(Boolean);
}

const keysOf = (issues) => (issues ?? []).map((i) => i?.key ?? i?.message).join('|');

/**
 * 한 항목의 안내로 말풍선 상태를 만든다. 알고 둔 것만 어긋났으면 흐린 표시(kept), 새로 어긋난 것이 있으면 그것만 말한다.
 * 어긋난 것이 없으면 null.
 */
export function entryOf(issues, token) {
  const all = (issues ?? []).filter(Boolean);
  if (all.length === 0) return null;
  const fresh = all.filter((i) => !i.acknowledged);
  return fresh.length > 0
    ? { issues: fresh, kept: false, status: null, token }
    : { issues: all, kept: true, status: null, token };
}

/**
 * 일정을 다시 읽었을 때 말풍선 상태를 서버 기준으로 맞춘다. 같은 항목의 같은 안내(key가 같고 알고 둠도 같다)면 지금 상태를
 * 그대로 둔다 — 열린 말풍선의 AI 답·기다리는 중이 다시 읽기로 지워지지 않게. 이 주에 없는 항목은 뺀다.
 *
 * @param nextToken 새 상태에 붙일 토큰을 하나씩 준다(늦게 온 AI 답을 버리는 데 쓴다)
 * @param held 이 읽기가 그 항목의 [그대로 두기] 저장보다 먼저 떠났을 수 있는가 — 그런 읽기가 같은 안내를 아직 "알고 둠 아님"으로
 *        가져왔으면 흐린 표시를 둔다. 안내가 달라졌거나 없어졌으면(다른 블록을 옮겨 풀렸다 등) 그 읽기를 따른다.
 */
export function syncEntries(prev, items, nextToken, held = () => false) {
  const next = new Map();
  for (const item of items ?? []) {
    const id = item?.executionItemId;
    const fromServer = entryOf(issuesOf(item), null);
    if (id == null || !fromServer) continue;
    const cur = prev?.get(id);
    const sameIssues = cur && keysOf(cur.issues) === keysOf(fromServer.issues);
    if (sameIssues && (cur.kept === fromServer.kept || (cur.kept && held(id)))) {
      next.set(id, cur);
    } else {
      next.set(id, { ...fromServer, token: nextToken() });
    }
  }
  return next;
}
