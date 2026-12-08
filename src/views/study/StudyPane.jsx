/**
 * 같이 공부 작업 공간의 오른쪽 "공부 칸".
 *
 * 같이 공부는 새 화면이 아니라 셸의 한 상태다: 그 과목의 AI 대화가 가운데로 오고(상담 작업 공간과 같은 틀),
 * 이 칸이 옆에서 "지금 무엇을 하는 중인지"를 붙들어 둔다. 대화가 주인공이라 칸은 좁다.
 *
 * 여기에는 공부하는 동안 눈으로 확인할 것만 둔다:
 *   실행 항목 — 첫 행동 · 완료 기준 · 자료(열기) · 지난 기록(있을 때만) · [완료] [일부 했어요]
 *   주제     — 상태 · 자료에서 이 주제가 나오는 곳
 * 단계별 안내·시작 도움·근거·줄이기·이동은 [자세히]로 항목 작업 공간(ItemWorkspace)을 연다. 그 기능들은
 * "어디서부터 할지"를 AI가 한 번에 풀어 주는 것인데, 여기서는 바로 옆 대화가 그 일을 한다.
 *
 * ★ 여는 것만으로 모델을 부르지 않는다. 항목 작업 공간과 같은 응답(workspace)을 읽을 뿐이다.
 * ★ 기록은 목록 화면과 같은 API를 쓴다. 완료·일부 수행을 남기면 공부를 마친 것으로 보고 셸이 원래 화면으로 돌려보낸다.
 * ★ 주제에서 들어오면 실행 항목이 없다 — 첫 행동·완료 기준·기록이 없고, 상태는 사용자가 직접 바꾼다
 *   (자동으로 넘기지 않는다는 TopicDetail의 원칙 그대로).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionIcon, Button } from '@mantine/core';
import { CheckCircle2, ChevronRight, Circle, CircleDot, Clock, FileText, X } from 'lucide-react';
import { executionItemAPI, topicAPI } from '../../api/api.js';
import MaterialFileLink from '../../components/MaterialFileLink.jsx';
import { actionOf, doneCriteriaOf, startSourceLine } from '../../lib/planItemText.js';
import { SUPPORT_LABEL } from '../../lib/recordLabels.js';
import { formatMinutes } from '../../lib/datetime.js';
import { TOPIC_PROGRESS_STATUS_LABEL, TopicProgressStatus } from '../../types/learning.js';
import '../../styles/study.css';

const OUTCOME_LABEL = { COMPLETED: '완료', PARTIAL: '일부 수행', NOT_DONE: '진행 없음' };
/** 일부 수행의 분량. 목록 화면의 선택지와 같은 값·같은 말이다(ExecutionRow). */
const PARTIAL_CHOICES = [
  { percent: 25, label: '조금' },
  { percent: 50, label: '절반' },
  { percent: 75, label: '거의 다' },
];

/**
 * @param study       { kind: 'item', id, title, courseId } | { kind: 'topic', topicId, title, courseId, ... }
 * @param framed      서랍·시트 안인가. 그때는 틀이 제목 줄과 닫기를 이미 갖고 있다
 * @param onClose     칸의 닫기(넓은 화면에서는 같이 공부를 끝낸다)
 * @param onChanged   기록·상태가 바뀌었다 — 다른 화면이 다시 읽는다
 * @param onRecorded  완료·일부 수행을 남겼다. ({ id, title, outcome })
 * @param onOpenItem  항목 작업 공간을 연다([자세히])
 * @param refreshToken 다른 곳에서 이 항목이 바뀌었을 수 있다는 신호. 바뀌면 다시 읽는다([자세히]의 시트에서 완료·이동한 경우)
 */
export default function StudyPane({ study, framed = false, onClose, onChanged, onRecorded, onOpenItem, refreshToken = 0 }) {
  return study.kind === 'item'
    ? (
      <ItemPane key={study.id} id={study.id} fallbackTitle={study.title} framed={framed} refreshToken={refreshToken}
        onClose={onClose} onChanged={onChanged} onRecorded={onRecorded} onOpenItem={onOpenItem} />
    )
    : <TopicPane key={study.topicId} topic={study} framed={framed} onClose={onClose} onChanged={onChanged} />;
}

function PaneHead({ kicker, title, meta, onClose }) {
  return (
    <header className="study-pane-head">
      <div className="study-pane-head-text">
        {kicker && <p className="study-pane-kicker">{kicker}</p>}
        <h2 className="study-pane-title">{title}</h2>
        {meta}
      </div>
      <ActionIcon variant="subtle" color="gray" type="button" aria-label="같이 공부 닫기" className="study-pane-close" onClick={onClose}>
        <X size={16} />
      </ActionIcon>
    </header>
  );
}

function ItemPane({ id, fallbackTitle, framed, refreshToken, onClose, onChanged, onRecorded, onOpenItem }) {
  const [ws, setWs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [partialOpen, setPartialOpen] = useState(false);
  const ticket = useRef(0);

  const load = useCallback(async () => {
    const mine = ticket.current + 1;
    ticket.current = mine;
    setLoading(true);
    setError(null);
    try {
      const loaded = await executionItemAPI.workspace(id);
      if (ticket.current === mine) setWs(loaded);
    } catch (err) {
      if (ticket.current === mine) setError(err.message || '항목을 불러오지 못했어요.');
    } finally {
      if (ticket.current === mine) setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); return () => { ticket.current += 1; }; }, [load, refreshToken]);

  const item = ws?.item ?? null;
  const start = ws?.startSource ?? null;
  const action = item ? actionOf(item.description, ws.doneCriteria) : null;
  const criteria = item ? doneCriteriaOf(item.description, ws.doneCriteria) : null;
  const records = ws?.records ?? [];
  const canRecord = item?.status === 'PLANNED';

  /** 완료·일부 수행. 목록 화면과 같은 API이고, 성공하면 셸이 원래 화면으로 돌려보낸다. */
  const record = async (outcome, percent) => {
    if (!item || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      if (outcome === 'COMPLETED') await executionItemAPI.complete(item.executionItemId, item.version, {});
      else await executionItemAPI.partial(item.executionItemId, { version: item.version, completionPercent: percent });
      onChanged?.();
      onRecorded?.({ id: item.executionItemId, title: item.title, outcome });
    } catch (err) {
      setActionError(err.message || '기록하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      setBusy(false);
    }
  };

  return (
    <div className={`study-pane${framed ? ' is-framed' : ''}`} aria-busy={loading}>
      <PaneHead
        kicker={[ws?.courseTitle, ws?.topicTitle].filter(Boolean).join(' · ') || null}
        title={item?.title ?? fallbackTitle ?? '항목'}
        meta={item && (item.startTime || item.estimatedMinutes != null) && (
          <p className="study-pane-meta">
            <Clock size={13} aria-hidden="true" />
            {item.startTime && item.endTime ? `${item.startTime}–${item.endTime}` : null}
            {item.estimatedMinutes != null && <span>{item.startTime ? ' · ' : ''}{formatMinutes(item.estimatedMinutes)}</span>}
          </p>
        )}
        onClose={onClose}
      />

      <div className="study-pane-body">
        {error && !ws && (
          <p className="error-text">
            {error} <Button variant="default" size="xs" type="button" onClick={load}>다시 시도</Button>
          </p>
        )}

        {item && (
          <>
            <section className="study-block">
              <h3>첫 행동</h3>
              <p>{action ?? '항목에 적힌 행동이 없어요. 제목의 활동부터 시작해 보세요.'}</p>
            </section>

            <section className="study-block">
              <h3>완료 기준</h3>
              <p>{criteria ?? <span className="study-dim">완료 기준이 적혀 있지 않아요.</span>}</p>
            </section>

            <section className="study-block">
              <h3>자료</h3>
              {start ? (
                <div className="study-source">
                  <FileText size={16} aria-hidden="true" className="study-source-icon" />
                  <div className="study-source-text">
                    <strong>{start.state === 'AVAILABLE' ? (start.locator ?? start.filename) : startSourceLine(start)}</strong>
                    {start.state === 'AVAILABLE' && start.locator && <span>{start.filename}</span>}
                    {start.task && <span>자료의 할 일: {start.task}</span>}
                  </div>
                  {start.state === 'AVAILABLE' && (
                    <div className="study-source-open">
                      <MaterialFileLink materialId={start.materialId} filename={start.filename}
                        contentType={start.contentType} page={start.page ?? undefined}
                        label={start.page ? `p.${start.page} 열기` : '파일 열고 위치 확인'} />
                    </div>
                  )}
                </div>
              ) : (
                <p className="study-dim">
                  {ws.proposalItemId ? '이 항목이 인용한 자료 구간이 없어요.' : '직접 만든 항목이라 연결된 자료가 없어요.'}
                </p>
              )}
            </section>

            {records.length > 0 && (
              <section className="study-block">
                <h3>지난 기록</h3>
                <ul className="study-records">
                  {records.map((r) => (
                    <li key={r.executionRecordId}>
                      <strong>
                        {OUTCOME_LABEL[r.outcome] ?? r.outcome}
                        {r.outcome === 'PARTIAL' && r.completionPercent ? ` ${r.completionPercent}%` : ''}
                      </strong>
                      {r.supportLevel && <span> · {SUPPORT_LABEL[r.supportLevel]}</span>}
                      {r.stuckStep && <span> · 막힌 단계: {r.stuckStep}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>

      {item && (
        <footer className="study-pane-foot">
          {actionError && <p className="error-text study-pane-error">{actionError}</p>}
          {canRecord && !partialOpen && (
            <>
              <Button size="xs" type="button" disabled={busy} onClick={() => record('COMPLETED')}>완료</Button>
              <Button variant="default" size="xs" type="button" disabled={busy} onClick={() => setPartialOpen(true)}>
                일부 했어요
              </Button>
            </>
          )}
          {canRecord && partialOpen && (
            <div className="study-partial" role="group" aria-label="얼마나 했나요">
              <span className="study-partial-lead">얼마나</span>
              {PARTIAL_CHOICES.map((c) => (
                <Button key={c.percent} variant="default" size="xs" type="button" disabled={busy}
                  onClick={() => record('PARTIAL', c.percent)}>
                  {c.label}
                </Button>
              ))}
              <ActionIcon variant="subtle" color="gray" size="sm" type="button" aria-label="일부 수행 기록 취소"
                disabled={busy} onClick={() => setPartialOpen(false)}>
                <X size={13} />
              </ActionIcon>
            </div>
          )}
          {/* 시간 적기·줄이기·이동·단계별 안내·시작 도움·근거는 항목 작업 공간에 그대로 있다. */}
          {!partialOpen && onOpenItem && (
            <button type="button" className="study-more" onClick={() => onOpenItem(item.executionItemId)}>
              자세히 <ChevronRight size={13} aria-hidden="true" />
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

/** 같은 파일의 구간끼리 묶는다 — 줄마다 파일 이름과 열기 버튼을 되풀이하지 않게. */
function groupByFile(links) {
  const groups = new Map();
  (links ?? []).forEach((l) => {
    const key = l.materialId ?? l.filename ?? 'unknown';
    if (!groups.has(key)) {
      groups.set(key, { key, materialId: l.materialId ?? null, filename: l.filename ?? '원본 자료', deleted: Boolean(l.materialDeleted), links: [] });
    }
    groups.get(key).links.push(l);
  });
  return [...groups.values()];
}

const STATUS_ICON = {
  [TopicProgressStatus.NOT_STARTED]: Circle,
  [TopicProgressStatus.IN_PROGRESS]: CircleDot,
  [TopicProgressStatus.LEARNED]: CheckCircle2,
};
/** 다음 상태와 그 버튼의 말. "학습 시작"은 공부를 시작하는 버튼처럼 읽혀서, 여기서는 무엇이 바뀌는지를 그대로 적는다. */
const NEXT_STATUS = {
  [TopicProgressStatus.NOT_STARTED]: { status: TopicProgressStatus.IN_PROGRESS, label: '‘학습 중’으로 표시' },
  [TopicProgressStatus.IN_PROGRESS]: { status: TopicProgressStatus.LEARNED, label: '‘학습 완료’로 표시' },
};

function TopicPane({ topic, framed, onClose, onChanged }) {
  const [status, setStatus] = useState(topic.progressStatus ?? TopicProgressStatus.NOT_STARTED);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const path = [topic.courseTitle, ...(topic.ancestors ?? []).map((a) => a.title)].filter(Boolean).join(' › ');
  const StatusIcon = STATUS_ICON[status] ?? Circle;
  const next = NEXT_STATUS[status] ?? null;
  const groups = groupByFile(topic.linkedMaterials);

  const advance = async () => {
    if (!next || busy) return;
    setBusy(true);
    setError(null);
    try {
      await topicAPI.updateProgress(topic.topicId, next.status);
      setStatus(next.status);
      onChanged?.();
    } catch (err) {
      setError(err.message || '상태를 바꾸지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`study-pane study-pane-topic${framed ? ' is-framed' : ''}`}>
      <PaneHead kicker={path || null} title={topic.title} onClose={onClose}
        meta={(
          <p className="study-pane-meta">
            <StatusIcon size={13} aria-hidden="true" /> {TOPIC_PROGRESS_STATUS_LABEL[status] ?? '진행 미확인'}
            {next && (
              <button type="button" className="study-more study-status-btn" disabled={busy} onClick={advance}>{next.label}</button>
            )}
          </p>
        )}
      />
      <div className="study-pane-body">
        {error && <p className="error-text">{error}</p>}
        <section className="study-block">
          <h3>자료에서 나오는 곳</h3>
          {groups.map((g) => (
            <div key={g.key} className="study-file">
              <div className="study-file-name">
                <FileText size={14} aria-hidden="true" />
                <span>{g.deleted ? `원본 삭제됨 · ${g.filename}` : g.filename}</span>
                {!g.deleted && g.materialId != null && <MaterialFileLink materialId={g.materialId} filename={g.filename} />}
              </div>
              <ul className="study-spans">
                {g.links.map((l) => (
                  <li key={l.linkId}>
                    <span className="study-role">{l.roleLabel ?? '자료'}</span>
                    <span className="study-span-title">
                      {l.sectionTitle}
                      {l.taskText && <span className="study-dim"> — {l.taskText}</span>}
                    </span>
                    {l.locator && <span className="study-locator">{l.locator}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {groups.length === 0 && topic.sourceMaterialFilename && (
            <div className="study-file">
              <div className="study-file-name">
                <FileText size={14} aria-hidden="true" />
                <span>
                  {topic.sourceMaterialDeleted ? `원본 삭제됨 · ${topic.sourceMaterialFilename}` : topic.sourceMaterialFilename}
                  {topic.sourceLocator ? ` · ${topic.sourceLocator}` : ''}
                </span>
                {!topic.sourceMaterialDeleted && topic.sourceMaterialId != null && (
                  <MaterialFileLink materialId={topic.sourceMaterialId} filename={topic.sourceMaterialFilename} />
                )}
              </div>
            </div>
          )}
          {groups.length === 0 && !topic.sourceMaterialFilename && (
            <p className="study-dim">연결된 자료 구간이 없어요.</p>
          )}
        </section>
        <p className="study-dim">주제에서 들어오면 실행 항목이 없어서 완료 기록은 남지 않아요.</p>
      </div>
    </div>
  );
}
