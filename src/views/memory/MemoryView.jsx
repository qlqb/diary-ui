/**
 * "AI가 이해한 내 상황".
 *
 * AI가 상담·계획에 들고 들어가는 나에 대한 이해를 그대로 보여 주고, 사용자가 고치거나 지울 수 있게 한다.
 * 보이지 않는 기억은 고칠 수 없고, 고칠 수 없는 기억은 틀린 채로 계획에 계속 스며든다.
 *
 * 묶음은 "어디서 온 말인가"다: 내가 말한 것 / 내 자기평가 / 실행 기록에서 확인 / AI 추정(확인 전).
 * 출처가 다르면 믿을 만한 정도도, 사용자가 할 일도 다르다 — AI 추정에만 [맞아요]가 있는 이유다.
 *
 * 지우기는 확인 창을 띄우지 않는다. 그 줄 자리에서 한 번 더 묻는다 — 화면 전체를 막는 창은 목록을 훑으며 정리하는 흐름을 끊는다.
 *
 * (2026-12-07, 설계 22번 §12) 기억은 승인 없이 저장·교체·정리된다. 그래서 이 화면이
 *   - 기간이 끝난 기억을 맨 아래 "지난 기간"으로 접어 두고(지금 쓰는 기억과 섞이지 않게),
 *   - "최근 바뀐 기억"에 누가(상담에서 / 정리하면서 / 내가) 무엇을 왜 바꿨는지 보여 주고 [되살리기]를 달고,
 *   - 지우기를 둘로 나눈다: [지우기](이것만 — 같은 말을 다시 하면 다시 기억) · [다시 기억하지 않기](같은 말을 저장하지 않음).
 *
 * ★ 서버 필드 이름·enum 원문을 화면에 내보내지 않는다.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { contextAPI } from '../../api/api.js';
import { Badge, Button, Textarea } from '@mantine/core';
import '../../styles/memory.css';

const GROUPS = Object.freeze([
  { type: 'STATED', title: '내가 말한 것', desc: '상담에서 직접 말했거나 여기서 고친 내용이에요.' },
  { type: 'SELF_REPORT', title: '내 자기평가', desc: '점검 활동이나 상담에서 스스로 매긴 느낌이에요. 시험 결과가 아니에요.' },
  { type: 'OBSERVED', title: '실행 기록에서 확인', desc: '완료·일부 수행 기록에서 읽은 사실이에요.' },
  { type: 'INFERRED', title: 'AI 추정(확인 전)', desc: 'AI가 짐작한 내용이에요. 맞으면 [맞아요], 다르면 고치거나 지워 주세요.' },
]);

const STALE_NOTICE = "이 내용을 쓴 계획 초안이 있어요. 초안은 '갱신 필요'로 표시돼요 — 이미 적용한 일정은 바뀌지 않아요.";

/** 최근 바뀐 기억에서 처음에 보이는 줄 수. 나머지는 [더 보기]. */
const CHANGES_SHOWN = 3;

const ACTOR_LABEL = Object.freeze({ CONSULT: '상담에서', CLEANUP: '정리하면서', USER: '내가' });

function formatDay(value) {
  if (!value) return null;
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return `${Number(m[2])}월 ${Number(m[3])}일`;
}

function formatDateTime(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function periodLabel(start, end) {
  const s = formatDay(start);
  const e = formatDay(end);
  if (s && e) return `${s} ~ ${e}`;
  if (s) return `${s}부터`;
  if (e) return `${e}까지`;
  return null;
}

/** 이 이해가 어디에 해당하는지. 프로젝트가 없으면 전체, 기간이 없으면 기간을 말하지 않는다. */
function scopeLabel(item) {
  const parts = [item.courseTitle ? `프로젝트: ${item.courseTitle}` : '모든 프로젝트'];
  const period = periodLabel(item.scopeStart, item.scopeEnd);
  if (period) parts.push(period);
  return parts.join(' · ');
}

/** 오늘(이 기기 날짜) YYYY-MM-DD. 기간이 끝났는지는 날짜 글자로 비교한다. */
function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isPast(item, today) {
  const end = item?.scopeEnd ? String(item.scopeEnd).slice(0, 10) : null;
  return end != null && end < today;
}

/** 바뀐 일 한 줄: 무엇이 어떻게(누가 한 말로). */
function changeVerb(change) {
  const who = ACTOR_LABEL[change.actor] ?? '';
  switch (change.action) {
    case 'REPLACED':
      return `${who} 바꿨어요`;
    case 'SCOPED': {
      const period = periodLabel(change.newScopeStart, change.newScopeEnd);
      return period ? `${who} 기간을 붙였어요 · ${period}` : `${who} 기간을 뺐어요`;
    }
    case 'ARCHIVED':
      if (change.actor === 'USER') return '내가 지웠어요';
      if (change.actor === 'CONSULT') return '상담에서 거뒀어요';
      return `${who} 보관했어요`;
    case 'WITHDRAWN':
      return `${who} 지웠어요 · 다시 기억하지 않아요`;
    default:
      return `${who} 바뀌었어요`;
  }
}

export default function MemoryView({ onOpenDraft = null }) {
  const [items, setItems] = useState(null);
  const [changes, setChanges] = useState([]);
  const [changesError, setChangesError] = useState(false);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [editing, setEditing] = useState(null); // { id, text }
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const [rowError, setRowError] = useState(null); // { id, message }
  const [notice, setNotice] = useState(null);
  const [staleDraftIds, setStaleDraftIds] = useState([]);
  const [showAllChanges, setShowAllChanges] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [changeBusy, setChangeBusy] = useState(null);
  const [changeError, setChangeError] = useState(null); // { id, message }
  const ticket = useRef(0);

  const load = useCallback(async () => {
    const mine = ticket.current + 1;
    ticket.current = mine;
    // 바뀐 기억 목록을 못 읽어도 기억 목록은 보여 준다. 대신 바뀐 기억 칸에 못 불러왔다고 알리고 다시 불러오게 한다 —
    // 승인 없이 바뀐 기억을 되살릴 길이 이 칸이라, 바뀐 것이 없는 것처럼 두면 안 된다(22번 §12).
    const changesPromise = Promise.resolve()
      .then(() => (contextAPI.changes ? contextAPI.changes() : []))
      .then((value) => ({ ok: true, value }), () => ({ ok: false }));
    try {
      const next = await contextAPI.list();
      if (ticket.current === mine) { setItems(next ?? []); setError(null); }
    } catch (err) {
      if (ticket.current === mine) { setItems((prev) => prev ?? []); setError(err.message || '불러오지 못했어요.'); }
    }
    const nextChanges = await changesPromise;
    if (ticket.current === mine) {
      if (nextChanges.ok && Array.isArray(nextChanges.value)) setChanges(nextChanges.value);
      setChangesError(!nextChanges.ok);
    }
  }, []);

  useEffect(() => {
    (async () => { await load(); })();
    return () => { ticket.current += 1; };
  }, [load]);

  const today = todayIso();
  const { current, past } = useMemo(() => {
    const all = items ?? [];
    return { current: all.filter((it) => !isPast(it, today)), past: all.filter((it) => isPast(it, today)) };
  }, [items, today]);

  const grouped = useMemo(() => {
    const known = new Set(GROUPS.map((g) => g.type));
    return GROUPS.map((g) => ({
      ...g,
      // 모르는 출처 값은 가장 조심스러운 묶음(AI 추정)에 둔다 — 확인된 것처럼 보이면 안 된다.
      items: current.filter((it) => (known.has(it.evidenceType) ? it.evidenceType : 'INFERRED') === g.type),
    }));
  }, [current]);

  /** 변경이 공통으로 지나가는 곳. 영향받는 초안이 있으면 그 사실을 알린다. */
  const mutate = async (id, action, doneMessage) => {
    setBusyId(id);
    setRowError(null);
    try {
      const response = await action();
      const stale = response?.staleDraftIds ?? [];
      setStaleDraftIds(stale);
      setNotice(doneMessage);
      setEditing(null);
      setConfirmingDelete(null);
      await load();
      return true;
    } catch (err) {
      setRowError({ id, message: err.message || '반영하지 못했어요. 잠시 뒤 다시 해 주세요.' });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  /** 되살리기. 되살릴 수 없으면(그 뒤에 또 바뀜·같은 말이 이미 있음) 서버가 말한 이유를 그 줄에 남긴다. */
  const restore = async (change) => {
    setChangeBusy(change.changeId);
    setChangeError(null);
    try {
      await contextAPI.restoreChange(change.changeId);
      setNotice('되살렸어요.');
      await load();
    } catch (err) {
      setChangeError({ id: change.changeId, message: err.message || '되살리지 못했어요. 잠시 뒤 다시 해 주세요.' });
    } finally {
      setChangeBusy(null);
    }
  };

  const total = (items ?? []).length;
  const visibleChanges = showAllChanges ? changes : changes.slice(0, CHANGES_SHOWN);

  const renderItem = (item, groupType) => {
    const id = item.contextId;
    const isEditing = editing?.id === id;
    const isConfirming = confirmingDelete === id;
    const busy = busyId === id;
    const confirmedAt = formatDateTime(item.confirmedAt ?? item.updatedAt);
    return (
      <li key={id} className="memory-item">
        {isEditing ? (
          <form className="memory-edit" onSubmit={(e) => {
            e.preventDefault();
            const text = editing.text.trim();
            if (!text || text === item.content) { setEditing(null); return; }
            mutate(id, () => contextAPI.update(id, text), '고친 내용으로 바꿨어요. 이제 "내가 말한 것"으로 다뤄요.');
          }}>
            <Textarea className="memory-edit-input" rows={2} autoFocus disabled={busy}
              aria-label="내용 고치기" value={editing.text}
              onChange={(e) => setEditing({ id, text: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); } }} />
            <span className="memory-actions">
              <Button size="xs" type="submit" disabled={busy || !editing.text.trim()}>저장</Button>
              <Button variant="default" size="xs" type="button" disabled={busy} onClick={() => setEditing(null)}>취소</Button>
            </span>
          </form>
        ) : (
          <p className="memory-content">{item.content}</p>
        )}

        <p className="memory-meta">
          <span>{scopeLabel(item)}</span>
          <span>{confirmedAt ? `마지막 확인 ${confirmedAt}` : '아직 확인한 적 없음'}</span>
          {item.status === 'STALE' && <Badge component="span" color="gray" className="chip chip-status">오래된 내용일 수 있어요</Badge>}
        </p>

        {!isEditing && !isConfirming && (
          <span className="memory-actions">
            {groupType === 'INFERRED' && (
              <Button variant="default" size="xs" type="button" disabled={busy}
                aria-label={`맞아요: ${item.content}`}
                onClick={() => mutate(id, () => contextAPI.confirm(id), '확인했어요. 이제 "내가 말한 것"으로 다뤄요.')}>
                <Check size={13} aria-hidden="true" /> 맞아요
              </Button>
            )}
            <Button variant="default" size="xs" type="button" disabled={busy}
              aria-label={`고치기: ${item.content}`}
              onClick={() => { setEditing({ id, text: item.content ?? '' }); setRowError(null); }}>
              <Pencil size={13} aria-hidden="true" /> 고치기
            </Button>
            <Button variant="default" size="xs" type="button" disabled={busy}
              aria-label={`지우기: ${item.content}`}
              onClick={() => { setConfirmingDelete(id); setRowError(null); }}>
              <Trash2 size={13} aria-hidden="true" /> 지우기
            </Button>
          </span>
        )}

        {isConfirming && (
          <div className="memory-confirm" role="group" aria-label="지우기 확인">
            <span>
              [지우기]는 이것만 지워요 — 같은 말을 다시 하면 다시 기억해요. [다시 기억하지 않기]는 같은 말을 해도 저장하지 않아요.
            </span>
            <span className="memory-actions">
              <Button variant="light" color="red" size="xs" type="button" disabled={busy} autoFocus
                onClick={() => mutate(id, () => contextAPI.archive(id),
                  "지웠어요. 같은 말을 다시 하면 다시 기억해요. '최근 바뀐 기억'에서 되살릴 수 있어요.")}>
                지우기
              </Button>
              <Button variant="light" color="red" size="xs" type="button" disabled={busy}
                onClick={() => mutate(id, () => contextAPI.remove(id), '지웠어요. 같은 말을 다시 해도 기억하지 않아요.')}>
                다시 기억하지 않기
              </Button>
              <Button variant="default" size="xs" type="button" disabled={busy}
                onClick={() => setConfirmingDelete(null)}>
                그대로 두기
              </Button>
            </span>
          </div>
        )}

        {rowError?.id === id && <p className="view-error" role="alert">{rowError.message}</p>}
      </li>
    );
  };

  const groupOf = (item) => (GROUPS.some((g) => g.type === item.evidenceType) ? item.evidenceType : 'INFERRED');

  return (
    <div className="view memory-view">
      <header className="view-head">
        <div>
          <h1 className="view-title">AI가 이해한 내 상황</h1>
          <p className="view-sub">
            AI가 상담과 계획에 참고하는 내용이에요. 다르면 고치고, 필요 없으면 지워 주세요.
          </p>
        </div>
      </header>

      {error && (
        <p className="view-error" role="alert">
          {error}{' '}
          <Button variant="default" size="xs" type="button" onClick={load}>다시 불러오기</Button>
        </p>
      )}

      {notice && <p className="memory-notice" role="status">{notice}</p>}
      {staleDraftIds.length > 0 && (
        <div className="memory-stale" role="status">
          <p>{STALE_NOTICE}</p>
          {onOpenDraft && (
            <p className="memory-stale-actions">
              {staleDraftIds.map((id, i) => (
                <Button variant="default" size="xs" key={id} type="button" onClick={() => onOpenDraft(id)}>
                  {staleDraftIds.length > 1 ? `초안 ${i + 1} 열기` : '초안 열기'}
                </Button>
              ))}
            </p>
          )}
        </div>
      )}

      {(changes.length > 0 || changesError) && (
        <section className="view-section memory-changes" aria-label="최근 바뀐 기억">
          <h2 className="section-title">
            최근 바뀐 기억 {changes.length > 0 && <span className="view-dim">{changes.length}</span>}
          </h2>
          <p className="section-desc">상담·정리에서 바뀐 기억과 내가 지운 기억이에요. 잘못 바뀌었으면 되살려 주세요.</p>
          {changesError && (
            <p className="view-error" role="alert">
              최근 바뀐 기억을 불러오지 못했어요.{' '}
              <Button variant="subtle" size="xs" type="button" onClick={() => load()}>다시 불러오기</Button>
            </p>
          )}
          {changes.length > 0 && (
          <ul className="memory-list">
            {visibleChanges.map((change) => (
              <li key={change.changeId} className="memory-item memory-change">
                <p className="memory-content">
                  {change.action === 'REPLACED' && change.newContent
                    ? `'${change.content ?? ''}' → '${change.newContent}'`
                    : `'${change.content ?? ''}'`}
                </p>
                <p className="memory-meta">
                  <span>{changeVerb(change)}</span>
                  {formatDateTime(change.createdAt) && <span>{formatDateTime(change.createdAt)}</span>}
                  {change.reason && <span>이유: {change.reason}</span>}
                  {change.undoneAt && <Badge component="span" color="gray" className="chip chip-status">되살렸어요</Badge>}
                </p>
                {change.restorable && !change.undoneAt && (
                  <span className="memory-actions">
                    <Button variant="default" size="xs" type="button" disabled={changeBusy === change.changeId}
                      aria-label={`되살리기: ${change.content ?? ''}`} onClick={() => restore(change)}>
                      <RotateCcw size={13} aria-hidden="true" /> 되살리기
                    </Button>
                  </span>
                )}
                {changeError?.id === change.changeId && <p className="view-error" role="alert">{changeError.message}</p>}
              </li>
            ))}
          </ul>
          )}
          {changes.length > CHANGES_SHOWN && (
            <Button variant="subtle" size="xs" type="button" className="memory-more"
              onClick={() => setShowAllChanges((v) => !v)}>
              {showAllChanges ? '접기' : `더 보기 (${changes.length - CHANGES_SHOWN})`}
            </Button>
          )}
        </section>
      )}

      {items == null && !error && <p className="view-dim" role="status">불러오는 중...</p>}

      {items != null && total === 0 && !error && (
        <div className="empty-block">
          <p className="empty-title">아직 AI가 기억해 둔 내용이 없어요</p>
          <p className="empty-desc">
            상담에서 시간·수준·막히는 점을 이야기하면 여기에 쌓여요. 쌓인 내용은 언제든 고치거나 지울 수 있어요.
          </p>
        </div>
      )}

      {total > 0 && grouped.map((group) => (
        <section key={group.type} className="view-section memory-group" aria-label={group.title}>
          <h2 className="section-title">{group.title} <span className="view-dim">{group.items.length}</span></h2>
          <p className="section-desc">{group.desc}</p>
          {group.items.length === 0 ? (
            <p className="view-dim">아직 없어요.</p>
          ) : (
            <ul className="memory-list">
              {group.items.map((item) => renderItem(item, group.type))}
            </ul>
          )}
        </section>
      ))}

      {past.length > 0 && (
        <section className="view-section memory-past" aria-label="지난 기간">
          <button type="button" className="memory-past-head" aria-expanded={pastOpen}
            onClick={() => setPastOpen((v) => !v)}>
            {pastOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            지난 기간 <span className="view-dim">{past.length}</span>
          </button>
          <p className="section-desc">기간이 끝난 기억이에요. AI는 지금 계획에 쓰지 않고 지난 일로만 참고해요.</p>
          {pastOpen && (
            <ul className="memory-list">
              {past.map((item) => renderItem(item, groupOf(item)))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
