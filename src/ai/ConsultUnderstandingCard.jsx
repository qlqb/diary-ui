/**
 * "내가 이해한 내용" — AI가 이번 대화에서 중요하게 받아들인 해석을 짧게 보여 주고, 틀렸으면 바로 고치게 한다.
 *
 * 서버가 중요한 해석이 생겼을 때만 보낸다. 없으면 이 카드도 없다.
 *
 * (2026-11-28) 예전에는 줄마다 [조금 달라요]를 단 목록이 늘 펼쳐져 있었다. 이제 한 줄 요약으로 접혀 있고 누르면 펼친다.
 *
 * ★ 줄마다 근거를 평범한 말로 붙인다(내가 말한 것 / 내 자기평가 / 실행 기록에서 확인 / AI 추정 · 확인 전).
 *   추정이 내가 한 말과 같은 무게로 읽히면, 틀린 추정이 사실처럼 계획에 들어간다.
 * ★ [조금 달라요]는 확인 창 없이 그 자리에서 고친다. 기억(MEMORY)은 곧바로 저장하고, 이번 대화의
 *   합의(BRIEF)는 저장할 대상이 따로 없으므로 "다시 말할게요: …"를 입력창에 채워 대화로 고치게 한다.
 *
 * (2026-12-07, 설계 22번 §12) 기억은 승인 없이 바뀐다 — 대신 이번 턴에 있던 기억이 어떻게 됐는지(changes)를 접지 않고 한 줄씩
 * 보여 주고 [되돌리기]를 단다. 바꿈("'옛 말' → '새 말'")·둘 다 남김·거둠. 서버가 실제로 한 결과이고, 되돌릴 수 없으면 서버가 이유를
 * 말한다(그 뒤에 또 바뀌었거나 같은 말이 이미 있음). 기간 한정으로 기억한 줄에는 [앞으로도]가 있다 — "앞으로도 이렇게 해 줘: …"를
 * 입력창에 채우기만 한다(보내지 않는다).
 *
 * 되돌리면 서버가 함께 되돌린 변경(undoneChangeIds — 한 새 기억이 여러 기억을 바꾼 묶음)과 함께 보관한 새 기억(archivedContextId)을
 * 알려 준다. 이 카드의 해당 줄도 곧바로 "되돌렸어요"로 맞춘다 — 보관된 새 기억 줄에 [조금 달라요]·[앞으로도]가 남으면 없는 기억을
 * 고치라고 권하는 셈이다.
 */

import { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { UNDERSTANDING_EVIDENCE_LABEL } from './consultLabels.js';
import { FACT_KIND_LABEL } from '../lib/studyLabels.js';
import { changeText } from './memoryChangeText.js';

import { Button, Textarea } from '@mantine/core';

function changeKey(change, index) {
  return `${change?.kind ?? 'X'}-${change?.changeId ?? `i${index}`}-${change?.oldContextId ?? ''}`;
}

export default function ConsultUnderstandingCard({ lines = [], changes = [], onEdit, onRestate, onUndo, onKeep }) {
  const [editingId, setEditingId] = useState(null);
  const [text, setText] = useState('');
  const [state, setState] = useState({}); // id -> { status: 'saving'|'fixed'|'error', message, content }
  const [undo, setUndo] = useState({}); // changeKey -> { status: 'saving'|'done'|'error', message }
  const [archivedIds, setArchivedIds] = useState([]); // 되돌리며 보관된 새 기억(이해한 내용 줄의 id, 문자열)
  const [open, setOpen] = useState(false);

  const shownChanges = (changes ?? []).filter((c) => changeText(c));
  const hasLines = Array.isArray(lines) && lines.length > 0;
  if (!hasLines && shownChanges.length === 0) return null;
  // 되돌리기로 보관된 새 기억 줄(이해한 내용). 고칠 대상이 없고, 접힌 요약에도 지금 이해로 내세우지 않는다.
  const isUndone = (line) => line.source === 'MEMORY' && archivedIds.includes(String(line.id));
  const liveLines = hasLines ? lines.filter((line) => !isUndone(line)) : [];

  const startEdit = (line) => {
    if (line.source !== 'MEMORY') {
      onRestate?.(line);
      return;
    }
    setEditingId(line.id);
    setText(state[line.id]?.content ?? line.text ?? '');
  };

  const save = async (line) => {
    const content = text.trim();
    if (!content) return;
    setState((prev) => ({ ...prev, [line.id]: { ...prev[line.id], status: 'saving' } }));
    const result = await onEdit?.(line, content);
    if (result?.ok) {
      setState((prev) => ({ ...prev, [line.id]: { status: 'fixed', content } }));
      setEditingId(null);
    } else {
      setState((prev) => ({
        ...prev,
        [line.id]: { ...prev[line.id], status: 'error', message: result?.message || '고치지 못했어요. 다시 시도해 주세요.' },
      }));
    }
  };

  const undoChange = async (change, key) => {
    setUndo((prev) => ({ ...prev, [key]: { status: 'saving' } }));
    const result = await onUndo?.(change);
    if (!result?.ok) {
      // 같은 묶음의 다른 줄이 먼저 되돌려 이미 "되돌렸어요"면 늦게 온 실패(이미 되돌림)로 덮지 않는다.
      setUndo((prev) => (prev[key]?.status === 'done' ? prev : {
        ...prev,
        [key]: { status: 'error', message: result?.message || '되돌리지 못했어요. 다시 시도해 주세요.' },
      }));
      return;
    }
    // 서버가 함께 되돌린 변경과, 보관한 새 기억을 더한 "둘 다 남김" 줄도 되돌린 것으로 맞춘다.
    const undoneIds = new Set((result.undoneChangeIds ?? [change.changeId]).map(String));
    const archived = result.archivedContextId != null ? String(result.archivedContextId) : null;
    setUndo((prev) => {
      const next = { ...prev, [key]: { status: 'done' } };
      shownChanges.forEach((c, i) => {
        const together = c.changeId != null && undoneIds.has(String(c.changeId));
        const addedArchived = archived != null && c.kind === 'KEPT_BOTH' && String(c.newContextId) === archived;
        if (together || addedArchived) next[changeKey(c, i)] = { status: 'done' };
      });
      return next;
    });
    if (archived != null) {
      setArchivedIds((prev) => [...prev, archived]);
      // 보관된 기억을 고치던 중이면 편집을 닫는다 — 없는 기억을 고치라고 권하지 않는다.
      setEditingId((id) => (id != null && String(id) === archived ? null : id));
    }
  };

  return (
    <section className="consult-understanding" aria-label="내가 이해한 내용">
      {hasLines && (
      <button type="button" className="consult-understanding-head" aria-expanded={open}
        onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
        내가 이해한 내용
        {!open && liveLines.length > 0 && (
          <span className="consult-understanding-summary">
            {' · '}{state[liveLines[0].id]?.content ?? liveLines[0].text}
            {liveLines.length > 1 ? ` 외 ${liveLines.length - 1}개` : ''}
          </span>
        )}
        {!open && liveLines.length === 0 && <span className="consult-understanding-summary"> · 되돌렸어요</span>}
      </button>
      )}
      {hasLines && open && (
      <ul>
        {lines.map((line) => {
          const lineState = state[line.id];
          // 되돌리기로 보관된 새 기억 — 고치거나 앞으로도 하라고 할 대상이 없다.
          const undone = isUndone(line);
          const editing = editingId === line.id && !undone;
          const shownText = lineState?.content ?? line.text;
          // 기간 한정으로 기억한 말 — 앞으로도 그렇게 하라고 말할 수 있게 입력창만 채운다(고친 뒤에는 고친 말로).
          const scoped = line.source === 'MEMORY' && (line.scopeStart || line.scopeEnd) && !undone;
          return (
            <li key={line.id} className="consult-understanding-line">
              {editing ? (
                <div className="consult-understanding-edit">
                  <Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)}
                    aria-label="고친 내용" />
                  <span className="consult-understanding-actions">
                    <Button variant="default" size="xs" type="button" onClick={() => setEditingId(null)}
                      disabled={lineState?.status === 'saving'}>
                      그대로 두기
                    </Button>
                    <Button size="xs" type="button" onClick={() => save(line)}
                      disabled={lineState?.status === 'saving' || !text.trim()}>
                      {lineState?.status === 'saving' ? <Loader2 size={13} className="spin" /> : null} 이렇게 고치기
                    </Button>
                  </span>
                </div>
              ) : (
                <>
                  <span className="consult-understanding-text">{shownText}</span>
                  <span className="consult-understanding-meta">
                    {/* 고친 뒤에는 내가 말한 것이 된다 — 서버도 그렇게 저장한다. */}
                    {lineState?.status === 'fixed'
                      ? UNDERSTANDING_EVIDENCE_LABEL.STATED
                      : (UNDERSTANDING_EVIDENCE_LABEL[line.evidenceType] ?? '근거 미확인')}
                    {/* 종류·단원(진도·막힌 곳·해결 …). 진도와 내 이해를 다른 사실로 읽게 한다. */}
                    {FACT_KIND_LABEL[line.kind] ? ` · ${FACT_KIND_LABEL[line.kind]}` : ''}
                    {line.topicTitle ? ` · ${line.topicTitle}` : ''}
                    {line.scopeLabel ? ` · ${line.scopeLabel}` : ''}
                    {line.isNew && lineState?.status !== 'fixed' ? ' · 이번에 새로 이해함' : ''}
                  </span>
                  {!undone && (
                    <Button variant="default" size="xs" type="button" onClick={() => startEdit(line)}>
                      조금 달라요
                    </Button>
                  )}
                  {scoped && onKeep && (
                    <Button variant="default" size="xs" type="button" onClick={() => onKeep({ ...line, text: shownText })}
                      aria-label={`앞으로도: ${shownText}`}>
                      앞으로도
                    </Button>
                  )}
                  {lineState?.status === 'fixed' && !undone && (
                    <span className="consult-understanding-fixed" role="status">고쳤어요</span>
                  )}
                  {undone && <span className="consult-understanding-fixed" role="status">되돌렸어요</span>}
                </>
              )}
              {lineState?.status === 'error' && <p className="ai-error">{lineState.message}</p>}
            </li>
          );
        })}
      </ul>
      )}
      {shownChanges.length > 0 && (
        <ul className="consult-understanding-changes" aria-label="바뀐 기억">
          {shownChanges.map((change, index) => {
            const key = changeKey(change, index);
            const undoState = undo[key];
            const undoable = (change.kind === 'REPLACED' || change.kind === 'ARCHIVED') && change.changeId != null;
            return (
              <li key={key} className="consult-understanding-line consult-understanding-change">
                <span className="consult-understanding-text">{changeText(change)}</span>
                {undoable && undoState?.status !== 'done' && (
                  <Button variant="default" size="xs" type="button" disabled={undoState?.status === 'saving'}
                    aria-label={`되돌리기: ${change.oldText ?? ''}`} onClick={() => undoChange(change, key)}>
                    {undoState?.status === 'saving' ? <Loader2 size={13} className="spin" /> : null} 되돌리기
                  </Button>
                )}
                {undoState?.status === 'done' && (
                  <span className="consult-understanding-fixed" role="status">되돌렸어요</span>
                )}
                {undoState?.status === 'error' && <p className="ai-error">{undoState.message}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
