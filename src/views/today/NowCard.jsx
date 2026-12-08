/**
 * 지금 카드 — 오늘 화면 「지금」의 주인공. 지금 하는 칸 하나를 크게 보여 준다.
 *
 * (2026-12-06) 시안(day-card-sandbox 3차)에서 옮겨 왔다. 예전에는 이 자리에 실행 줄이 버튼 일곱 개를 달고 섰고,
 * 좁은 화면에서는 버튼에 밀려 제목이 세로로 쪼개졌다.
 *
 *   · 주인공은 과목과 내용("자료구조 · 힙 정리" → 자료구조 / 힙 정리). 누르면 항목 작업 공간이 열린다(실행 줄 제목과 같은 길).
 *   · 머리줄: "지금 · 17:40–19:10"과 남은 시간. 시각 없는 칸이면 "시간 미정 · 예상 길이".
 *   · 막대는 "얼마나 했나"가 아니라 "이 칸의 시간이 얼마나 지났나"다(시계 기준). 진도는 사람만 안다.
 *   · 끝나는 기준(항목 설명의 "· 완료: …")을 카드 안에 바로 — 끝을 모르면 칸은 늘어난다.
 *   · 버튼은 셋: 완료 · 같이 공부 · 다른 기록. [다른 기록]을 누르면 나머지 기록(시간 적고 완료·일부 했어요·줄이기·이동·삭제)이 펼쳐진다.
 *   · AI 초안이 이 칸을 바꾸려 하면 실행 줄과 같은 "변경 전 → 후"가 카드 안에 선다.
 *   · 맨 아래 한 줄: 다음 일정과 그 사이 — "N분 쉬고" / "바로 이어서" / "이 칸이 끝나기 전에 시작해요".
 *     시각 없는 칸이면 지금부터 센다("N분 뒤").
 *
 * 실행 줄에서 가져오지 않은 것: 앞 일정 기준 표현·우선순위 칩(지금 하는 칸에는 뜻이 없다),
 * 원문 근거(제목을 누르면 열리는 항목 작업 공간에 있다).
 */

import { useContext, useState } from 'react';
import { ChevronDown, ChevronRight, MessagesSquare } from 'lucide-react';
import { Button } from '@mantine/core';
import ExecutionActions from '../../components/ExecutionActions.jsx';
import AdjustmentDraft from '../../components/AdjustmentDraft.jsx';
import { formatMinutes, hhmmOf, minutesOf, toHHmm } from '../../lib/datetime.js';
import { doneCriteriaOf, splitTitle } from '../../lib/planItemText.js';
import { recordFailureMessage } from '../../lib/recordLabels.js';
import { isTimed } from '../../lib/today.js';
import { ItemWorkspaceContext } from './itemWorkspaceContext.js';

/** 이 칸의 시각(분). 자정을 넘는 칸은 "지금"이 되지 않으므로(classifyToday) 끝은 늘 시작보다 뒤다. */
function spanOf(item) {
  if (!isTimed(item)) return null;
  const start = minutesOf(toHHmm(item.startTime));
  const end = minutesOf(toHHmm(item.endTime));
  return end > start ? { start, end } : null;
}

/**
 * 다음 일정까지의 사이. 지금 칸이 끝나는 시각부터 센다 — 시각 없는 칸이면 지금부터.
 * 다음 일정은 늘 지금보다 뒤에 시작한다(classifyTimeline의 nextTimed).
 */
function gapText(next, span, now) {
  if (!span) return `${formatMinutes(next.startMinutes - now)} 뒤`;
  const gap = next.startMinutes - span.end;
  if (gap > 0) return `${formatMinutes(gap)} 쉬고`;
  if (gap === 0) return '바로 이어서';
  return '이 칸이 끝나기 전에 시작해요';
}

/**
 * @param next  다음 일정 { startAt, startMinutes, subject, detail } — 공부든 수업·약속이든. 없으면 null
 * @param onAction  실행 액션(TodayView handleAction). 결과 { ok } 를 돌려준다
 */
export default function NowCard({
  item, projectTitles = {}, now, next = null, onAction, busy = false,
  adjustment = null, onAdjustmentPatch, onAdjustmentExclude,
}) {
  const workspace = useContext(ItemWorkspaceContext);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);
  const { subject, detail } = splitTitle(item, projectTitles);
  const span = spanOf(item);
  const total = span ? span.end - span.start : null;
  const elapsed = span ? Math.min(Math.max(now - span.start, 0), total) : null;
  const criteria = doneCriteriaOf(item.description, item.doneCriteria);
  // 같이 볼 과목 대화가 있어야 같이 공부가 된다 — 과목이 없는 항목, 셸 밖에는 버튼이 없다.
  const canStudy = Boolean(workspace?.study) && item.courseId != null && item.executionItemId != null;
  const studying = workspace?.studyingId === item.executionItemId;

  /** 실패하면 카드 안 버튼 옆에 이유를 남긴다(실행 줄의 트레이와 같은 문구). */
  const complete = async () => {
    setError(null);
    const result = await onAction?.('complete', item, {});
    if (result === false || result?.ok === false) setError(recordFailureMessage(result));
  };

  const titleText = (
    <>
      <span className="now-card-subject">{subject}</span>
      {detail && <span className="now-card-detail">{detail}</span>}
    </>
  );

  return (
    <article className={`now-card${adjustment && !adjustment.excluded ? ' has-draft' : ''}`}
      aria-label={`지금 · ${item.title}`}>
      <header className="now-card-head">
        <span className="now-card-when">지금{span && ` · ${hhmmOf(span.start)}–${hhmmOf(span.end)}`}</span>
        <span className="now-card-left">
          {span
            ? `${formatMinutes(span.end - now)} 남음`
            : `시간 미정${item.estimatedMinutes != null ? ` · ${formatMinutes(item.estimatedMinutes)}` : ''}`}
        </span>
      </header>

      <h3 className="now-card-title">
        {workspace?.open && item.executionItemId != null ? (
          <button type="button" className="now-card-open" aria-label={`${item.title} 열기`}
            title="할 일·자료·안내 열기" onClick={() => workspace.open(item.executionItemId)}>
            {titleText}
          </button>
        ) : titleText}
      </h3>

      <AdjustmentDraft adjustment={adjustment} onPatch={onAdjustmentPatch} onExclude={onAdjustmentExclude} />

      {span && (
        <div className="now-card-time">
          <div className="now-card-bar" role="progressbar" aria-label="이 칸의 시간"
            aria-valuemin={0} aria-valuemax={total} aria-valuenow={elapsed}
            aria-valuetext={`${formatMinutes(total)} 중 ${formatMinutes(elapsed) || '0분'} 지남`}>
            <span className="now-card-bar-fill" style={{ width: `${(elapsed / total) * 100}%` }} />
          </div>
          <p className="now-card-bar-text">
            <span>{formatMinutes(elapsed) || '0분'} 지남</span>
            <span>{formatMinutes(total)} 칸</span>
          </p>
        </div>
      )}

      {criteria && (
        <div className="now-card-criteria">
          <p className="now-card-criteria-label">여기까지 하면 끝</p>
          <p className="now-card-criteria-text">{criteria}</p>
        </div>
      )}

      <div className="now-card-actions">
        <Button size="sm" type="button" disabled={busy} onClick={complete}>완료</Button>
        {canStudy && (
          <Button variant="light" size="sm" type="button" disabled={busy || studying}
            onClick={() => workspace.study(item)}>
            <MessagesSquare size={14} />{' '}
            {studying ? '공부 중' : workspace.studiedIds?.has(item.executionItemId) ? '이어서 공부' : '같이 공부'}
          </Button>
        )}
        <Button variant="subtle" color="gray" size="sm" type="button" aria-expanded={more}
          onClick={() => setMore((v) => !v)}>
          {more ? <ChevronDown size={14} /> : <ChevronRight size={14} />} 다른 기록
        </Button>
      </div>
      {error && <p className="exec-tray-error">{error}</p>}
      {more && (
        <div className="now-card-more">
          <ExecutionActions item={item} onAction={onAction} busy={busy} withComplete={false} />
        </div>
      )}

      {next && (
        <p className="now-card-next">
          <span className="now-card-next-label">다음</span>
          {toHHmm(next.startAt)} {next.subject}{next.detail ? ` · ${next.detail}` : ''}
          <span className="now-card-next-gap"> — {gapText(next, span, now)}</span>
        </p>
      )}
    </article>
  );
}
