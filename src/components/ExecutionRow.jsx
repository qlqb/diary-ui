/**
 * 실행 조각 한 줄. 오늘/프로젝트/일정 화면이 공유한다.
 *
 * 두 가지를 한 자리에서 보여준다:
 * 1) 지금 있는 그대로의 항목과 그 자리에서 바로 할 수 있는 행동(완료/일부/줄이기/미루기)
 * 2) AI가 이 항목을 바꾸려는 제안(adjustment)이 있으면 변경 전 -> 변경 후를 겹쳐서
 *
 * 행동은 별도 화면이나 모달로 보내지 않고 이 줄 안에서 펼친다 — 실행 중에 화면이 바뀌면
 * "지금 뭘 하고 있었는지"를 잃기 때문이다.
 *
 * (2026-12-06) 행동 버튼·기록 트레이(ExecutionActions)와 AI 초안 겹치기(AdjustmentDraft)는 따로 떼어 냈다 —
 * 오늘의 지금 카드도 같은 것을 쓴다. 같이 공부로 들어가는 버튼도 그때 지금 카드로 옮겼다(예전에는 "지금" 줄의 studyEntry).
 * 다른 줄은 지금처럼 제목 → 항목 작업 공간의 [같이 공부]로 간다.
 */

import { useContext } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import { formatMinutes } from '../lib/datetime.js';
import ExecutionItemEvidence from '../views/plan/ExecutionItemEvidence.jsx';
import { ItemWorkspaceContext } from '../views/today/itemWorkspaceContext.js';
import ExecutionActions, { DeleteButton } from './ExecutionActions.jsx';
import AdjustmentDraft from './AdjustmentDraft.jsx';
import { Badge, Button } from '@mantine/core';

const PRIORITY_LABEL = { MUST: '꼭', SHOULD: '하면 좋음', OPTIONAL: '여유 있으면' };
const STATUS_LABEL = { PLANNED: '', DONE: '완료', HOLD: '보류', CANCELLED: '취소', PARTIAL: '일부' };

function timeLabel(item) {
  if (item.startTime && item.endTime) return `${item.startTime}–${item.endTime}`;
  if (!item.scheduledDate) return '날짜 미정';
  return item.estimatedMinutes ? formatMinutes(item.estimatedMinutes) : '시각 미정';
}

export default function ExecutionRow({
  item,
  projectTitle,
  adjustment,
  onAdjustmentPatch,
  onAdjustmentExclude,
  onAction,
  busy,
  compact,
  onOpenSource,
  hideEvidence = false,
  /** 앞 일정 기준 표현("자료구조 끝나고 30분 뒤"). 보여줄 때 계산한 값이다(lib/precededBy.js). */
  afterLabel = null,
}) {
  // 작업 공간을 열 수 있는 화면(셸 안)에서만 [열기]가 보인다. 셸 밖(단독 테스트 등)에서는 없다.
  const workspace = useContext(ItemWorkspaceContext);

  const isDone = item.status === 'DONE';
  const isHold = item.status === 'HOLD';
  const canAct = item.status === 'PLANNED' && onAction;
  // 보류는 "당분간 실행 대상에서 빼둔 것"이지 끝난 것이 아니다 — 여기서 다시 꺼내거나
  // 지울 수 없으면 사용자가 손댈 방법이 없는 유령 항목이 된다. 반대로 이미 끝난
  // (DONE/CANCELLED) 항목에는 "다시 시작"을 노출하지 않는다.
  const canRevive = isHold && Boolean(onAction);

  return (
    <article className={`exec-row${isDone ? ' is-done' : ''}${isHold ? ' is-hold' : ''}${adjustment ? ' has-draft' : ''}${compact ? ' is-compact' : ''}`}>
      <div className="exec-row-main">
        <div className="exec-row-headline">
          {workspace?.open && item.executionItemId != null ? (
            <button type="button" className="exec-row-title exec-row-title-open"
              aria-label={`${item.title} 열기`} title="할 일·자료·안내 열기"
              onClick={() => workspace.open(item.executionItemId)}>
              {item.title}
            </button>
          ) : (
            <span className="exec-row-title">{item.title}</span>
          )}
          {projectTitle && <Badge component="span" className="chip chip-project">{projectTitle}</Badge>}
        </div>
        <div className="exec-row-meta">
          <span className="exec-row-time">
            {item.startTime && <Clock size={13} />}
            {timeLabel(item)}
          </span>
          {item.estimatedMinutes != null && item.startTime && (
            <span className="exec-row-dim">{formatMinutes(item.estimatedMinutes)}</span>
          )}
          {afterLabel && <span className="exec-row-after">{afterLabel}</span>}
          {item.priority && item.priority !== 'SHOULD' && !isDone && (
            <Badge component="span" color="gray" className="chip">{PRIORITY_LABEL[item.priority]}</Badge>
          )}
          {(isDone || isHold) && <Badge component="span" color="gray" className="chip chip-status">{STATUS_LABEL[item.status]}</Badge>}
        </div>

        <AdjustmentDraft adjustment={adjustment} onPatch={onAdjustmentPatch} onExclude={onAdjustmentExclude} />

        {/*
          계획에서 온 조각이면 "이건 왜 여기 있나"를 이 줄에서 바로 열 수 있다. 초안
          화면으로 되돌아가지 않아도 같은 근거를 본다 — 같은 사실을 화면마다 복제하지
          않으려고 서버의 같은 응답을 쓴다. 펼칠 때만 불러온다.
        */}
        {item.executionItemId != null && !hideEvidence && (
          <ExecutionItemEvidence
            executionItemId={item.executionItemId}
            version={item.version}
            onOpenSource={onOpenSource}
          />
        )}
      </div>

      {canRevive && (
        <div className="exec-row-actions">
          <Button size="xs" type="button" disabled={busy}
            onClick={() => onAction('resume', item)}>
            <RotateCcw size={13} /> 다시 시작
          </Button>
          <DeleteButton busy={busy} onDelete={() => onAction('delete', item)} />
        </div>
      )}

      {canAct && <ExecutionActions item={item} onAction={onAction} busy={busy} />}
    </article>
  );
}
