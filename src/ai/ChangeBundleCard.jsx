/**
 * 상담이 제안한 변경 묶음(적용 전). 항목을 고르고 [적용]을 누를 때만 원본(일정·할 일·과제)이 바뀐다.
 *
 * - 추정 연결(근무 앞뒤 이동시간 등)은 기본 미선택이고 그 이유를 보인다. 저장된 연결은 기본 선택이다.
 * - 선택을 바꾸면 서버 리비전이 오른다 — 적용 요청은 그 리비전을 보낸다(다른 탭에서 바꿨으면 409로 다시 확인하게).
 * - 적용 요청은 시도마다 멱등 키를 하나 쓴다. 응답을 못 받아 다시 눌러도 같은 키라 두 번 적용되지 않는다.
 * - 검토 뒤 일정이 바뀌었으면(STALE) [다시 검토]로 최신 상태를 다시 확인한다. 확인 실패·이미 처리됨은 항목에 이유를 보인다.
 * - 적용(또는 적용 안 함) 뒤에는 결과를 그대로 보이고, 다 봤으면 [X]로 대화에서 치운다. 화면에서만 치우는 것이라
 *   적용한 변경은 그대로다(되돌리기가 아니다).
 *
 * (2026-12-05) 옮기기는 "어느 날로 가는지"로 묶어 시간순으로 보인다 — 글 한 줄씩 18개가 쌓이면 한눈에 읽히지 않았다.
 *   - 날짜마다 머리(날짜 · 몇 개 · 합계)와 하루 띠(0~24시: 이미 있는 것은 회색, 새로 놓이는 자리는 보라)가 있다.
 *   - 줄은 한 줄에 하나, 시각이 먼저다("22:10  제목"). 끝 시각과 원래 자리는 칸이 넓을 때만 옆에 보인다(좁으면 말풍선).
 *   - 일정표가 떠 있으면 같은 묶음을 일정표에도 점선으로 겹쳐 그린다(changePreviewStore). 줄에 마우스를 올리면
 *     일정표의 그 블록이 도드라지고, 날짜 머리의 「일정표」를 누르면 일정표가 그 주로 넘어간다.
 *   - 옮기기가 아닌 변경(일정 빼기·과제 마감 등)은 예전처럼 글 한 줄로 아래에 따로 묶는다.
 *   묶음의 상태와 서버 호출은 저장소(changePreviewStore)에 있다 — 일정표에서 눌러 뺀 것이 이 카드의 체크에 그대로 보인다.
 */

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, RefreshCw, X } from 'lucide-react';
import { commitmentAPI, executionItemAPI, routineAPI } from '../api/api.js';
import { formatDateShort, formatMinutes, minutesOf, shiftDate, toHHmm, todayString, weekdayKo } from '../lib/datetime.js';
import {
  adoptBundle, applyBundle, dismissBundle, dropBundle, focusDate, refreshBundle, setHover, toggleItem, useChangePreview,
} from './changePreviewStore.js';

import { ActionIcon, Button, Checkbox } from '@mantine/core';
const CHECK_TEXT = {
  NOT_FOUND: '대상을 찾지 못했어요',
  INVALID: '지금 상태에서는 할 수 없어요',
  ALREADY_DONE: '이미 그렇게 돼 있어요',
  CONFLICT: '같은 대상에 다른 변경이 있어요',
  STALE: '검토한 뒤 바뀌었어요',
  READ_FAILED: '확인 중 서버에서 읽지 못했어요',
};

const DAY = 24 * 60;

/** 끝 00:00은 자정(24:00)이다. */
const endMinutes = (startTime, endTime) => {
  const end = minutesOf(endTime);
  return end > minutesOf(startTime) ? end : DAY;
};
const endLabel = (startTime, endTime) => (endMinutes(startTime, endTime) === DAY ? '24:00' : endTime);
/** 새 자리의 길이(분). 시각 없이 날짜만 옮기는 변경은 서버가 준 분량을 쓴다. */
const slotMinutes = (slot) => (slot.startTime && slot.endTime
  ? endMinutes(slot.startTime, slot.endTime) - minutesOf(slot.startTime) : slot.minutes ?? 0);
/** "22:10~22:59" · 시각이 없으면 "시각 미정" */
const rangeLabel = (slot) => (slot.startTime ? `${slot.startTime}~${endLabel(slot.startTime, slot.endTime)}` : '시각 미정');

/** "오늘" · "내일" · "12/7(월)" */
function dayLabel(date, today) {
  if (date === today) return '오늘';
  if (date === shiftDate(today, 1)) return '내일';
  return `${formatDateShort(date)}(${weekdayKo(date)})`;
}

/** 원래 자리 한 줄: "오늘 21:56에서" · "12/3(목) 15:00에서" · "내일 시각 미정에서" */
function fromLabel(from, today) {
  return `${dayLabel(from.date, today)} ${from.startTime ?? '시각 미정'}에서`;
}

/** 하루 띠에 그릴 조각. 그날 0~24시 밖은 잘라 낸다. */
function clipToDay(date, startAt, endAt) {
  if (!startAt || !endAt) return null;
  const dayStart = `${date}T00:00`;
  const dayEnd = `${shiftDate(date, 1)}T00:00`;
  const s = startAt.slice(0, 16);
  const e = endAt.slice(0, 16);
  if (e <= dayStart || s >= dayEnd) return null;
  return {
    start: s <= dayStart ? 0 : minutesOf(toHHmm(s)),
    end: e >= dayEnd ? DAY : minutesOf(toHHmm(e)),
  };
}

function DayStrip({ date, context, moves, leavingIds, hoverKey }) {
  const fixed = [
    ...context.occurrences.map((o) => clipToDay(date, o.startAt, o.endAt)),
    ...context.commitments.map((c) => clipToDay(date, c.startAt, c.endAt)),
  ].filter(Boolean);
  const staying = context.items
    .filter((i) => i.scheduledDate === date && i.startTime && i.endTime && !leavingIds.has(i.executionItemId))
    .map((i) => ({ start: minutesOf(i.startTime), end: endMinutes(i.startTime, i.endTime) }));
  const style = (seg) => ({ left: `${(seg.start / DAY) * 100}%`, width: `${Math.max(0.8, ((seg.end - seg.start) / DAY) * 100)}%` });
  return (
    <div className="cb-strip" aria-hidden="true">
      <div className="cb-strip-bar">
        {[6, 12, 18].map((h) => <span key={h} className="cb-strip-tick" style={{ left: `${(h / 24) * 100}%` }} />)}
        {fixed.map((seg, i) => <span key={`f${i}`} className="cb-strip-seg is-fixed" style={style(seg)} />)}
        {staying.map((seg, i) => <span key={`s${i}`} className="cb-strip-seg is-staying" style={style(seg)} />)}
        {moves.filter((m) => m.selected && m.move.to.startTime).map((m) => (
          <span key={m.itemId} className={`cb-strip-seg is-new${hoverKey === m.key ? ' is-linked' : ''}`}
            style={style({ start: minutesOf(m.move.to.startTime), end: endMinutes(m.move.to.startTime, m.move.to.endTime) })} />
        ))}
      </div>
      <div className="cb-strip-scale">
        {[0, 6, 12, 18, 24].map((h) => <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{h}</span>)}
      </div>
    </div>
  );
}

export default function ChangeBundleCard({ bundle: initial, onApplied, onClose = null }) {
  /*
   * 이 카드는 대화에서 읽어 온 묶음을 저장소에 올리고(adopt) 저장소의 것을 그린다. 저장소에 아직 없으면(첫 그리기) 받은 것을 그린다.
   */
  const preview = useChangePreview();
  useEffect(() => { adoptBundle(initial); }, [initial]);
  const entry = preview.entries.get(initial.bundleId);
  const bundle = entry?.bundle ?? initial;
  const state = entry?.state ?? null; // { status: 'working'|'error'|'stale', message }
  const resolved = bundle.status !== 'PROPOSED';
  const selected = useMemo(() => bundle.items.filter((i) => i.selected).map((i) => i.itemId), [bundle]);
  const working = state?.status === 'working';
  const today = todayString();

  const toggle = (itemId) => toggleItem(bundle.bundleId, itemId);
  const apply = async () => {
    const applied = await applyBundle(bundle.bundleId);
    if (applied) await onApplied?.(applied);
  };
  const refresh = () => refreshBundle(bundle.bundleId);
  const dismiss = () => dismissBundle(bundle.bundleId);

  /* 옮기기(서버가 원래·새 자리를 붙여 준 항목)는 "어느 날로 가는지"로 묶는다. 그 밖의 변경은 예전처럼 글 한 줄이다. */
  const moveItems = bundle.items.filter((i) => i.move);
  const otherItems = bundle.items.filter((i) => !i.move);
  const days = useMemo(() => {
    const byDate = new Map();
    for (const item of bundle.items) {
      if (!item.move) continue;
      const date = item.move.to.date;
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push({ ...item, key: `${bundle.bundleId}:${item.itemId}` });
    }
    // 시각 없이 날짜만 옮기는 것은 그날 맨 위에 둔다
    const order = (item) => (item.move.to.startTime ? minutesOf(item.move.to.startTime) : -1);
    return [...byDate.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, list]) => ({ date, items: list.sort((a, b) => order(a) - order(b)) }));
  }, [bundle]);
  const leavingIds = useMemo(
    () => new Set(bundle.items.filter((i) => i.move && i.selected).map((i) => i.move.executionItemId)),
    [bundle],
  );

  /* 하루 띠에 그릴 그날들의 고정 일정·항목. 못 읽으면 띠에 새 자리만 보인다. */
  const [context, setContext] = useState({ occurrences: [], commitments: [], items: [] });
  const firstDate = days[0]?.date;
  const lastDate = days[days.length - 1]?.date;
  useEffect(() => {
    if (!firstDate || resolved) return undefined;
    let alive = true;
    const from = shiftDate(firstDate, -1); // 전날 밤에 시작해 자정을 넘는 근무도 띠에 들어오게
    Promise.allSettled([
      Promise.resolve().then(() => routineAPI.occurrences(from, lastDate)),
      Promise.resolve().then(() => commitmentAPI.list(from, lastDate)),
      Promise.resolve().then(() => executionItemAPI.getByDateRange(firstDate, lastDate)),
    ]).then(([occ, com, items]) => {
      if (!alive) return;
      const listOf = (r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []);
      setContext({ occurrences: listOf(occ), commitments: listOf(com), items: listOf(items) });
    });
    return () => { alive = false; };
  }, [firstDate, lastDate, resolved]);

  const title = bundle.status === 'APPLIED' ? '적용한 변경' : bundle.status === 'DISMISSED' ? '적용하지 않은 변경' : '변경 제안(아직 적용 전)';
  const selectedMoves = moveItems.filter((i) => i.selected);

  const plainRow = (item) => {
    const failed = item.checkCode && item.checkCode !== 'OK';
    return (
      <li key={item.itemId} className="ai-change-item">
        <label>
          <Checkbox size="xs" checked={item.selected} disabled={resolved || working || failed}
            onChange={() => toggle(item.itemId)} aria-label={item.summary} />
          {' '}
          <span>{item.summary}</span>
        </label>
        {item.origin === 'INFERRED_LINK' && (
          <p className="ai-schedule-note">함께 뺄지 골라 주세요 — 제목·시각으로 추정한 연결이에요</p>
        )}
        {item.origin === 'STORED_LINK' && <p className="ai-schedule-note">이 일정에 연결된 항목이에요</p>}
        {failed && <p className="ai-error">{CHECK_TEXT[item.checkCode] ?? item.checkMessage}</p>}
        {item.blocked && <p className="ai-error">함께 골라야 하는 항목이 빠져 있어요</p>}
        {resolved && <p className="ai-schedule-resolved">{item.status === 'APPLIED' ? '적용됨' : '적용 안 함'}</p>}
      </li>
    );
  };

  return (
    <div className={`ai-schedule-card ai-change-bundle${resolved ? ' is-resolved' : ''}${moveItems.length > 0 ? ' is-grouped' : ''}`} aria-label="변경 제안">
      <div className="ai-schedule-head">
        <span className="ai-schedule-title">{title}</span>
        {resolved && onClose && (
          <ActionIcon variant="subtle" color="gray" size="sm" type="button" className="ai-card-close"
            title="이 카드 닫기" aria-label="이 카드 닫기" onClick={() => { dropBundle(bundle.bundleId); onClose(bundle.bundleId); }}>
            <X size={14} />
          </ActionIcon>
        )}
      </div>

      {moveItems.length > 0 && (
        <p className="cb-summary">
          옮기기 {moveItems.length}개 · {days.length === 1
            ? dayLabel(days[0].date, today)
            : `${formatDateShort(firstDate)}(${weekdayKo(firstDate)})~${formatDateShort(lastDate)}(${weekdayKo(lastDate)})`}
          {!resolved && selectedMoves.length !== moveItems.length && ` · 고른 것 ${selectedMoves.length}개`}
        </p>
      )}

      {days.map((day) => {
        const picked = day.items.filter((i) => i.selected);
        const minutes = picked.reduce((sum, i) => sum + slotMinutes(i.move.to), 0);
        const label = dayLabel(day.date, today);
        return (
          <section key={day.date} className="cb-day" aria-label={`${formatDateShort(day.date)}로 옮기는 일정`}>
            <header className="cb-day-head">
              <span className="cb-day-date">
                {formatDateShort(day.date)}({weekdayKo(day.date)})
                {(label === '오늘' || label === '내일') && <span className="cb-day-rel">{label}</span>}
              </span>
              <span className="cb-day-sum">{picked.length}개 · {formatMinutes(minutes)}</span>
              {!resolved && preview.hasGrid && (
                <button type="button" className="cb-day-jump" title="일정표에서 이 날 보기" onClick={() => focusDate(day.date)}>
                  <CalendarDays size={12} /> 일정표
                </button>
              )}
            </header>
            {!resolved && (
              <DayStrip date={day.date} context={context} moves={day.items} leavingIds={leavingIds} hoverKey={preview.hoverKey} />
            )}
            <ul className="cb-rows">
              {day.items.map((item) => {
                const failed = item.checkCode && item.checkCode !== 'OK';
                const { to, from } = item.move;
                return (
                  <li key={item.itemId}
                    className={`cb-row${item.selected ? '' : ' is-off'}${preview.hoverKey === item.key ? ' is-linked' : ''}`}
                    onMouseEnter={() => setHover(item.key)} onMouseLeave={() => setHover(null)}>
                    {/* 한 줄에 하나: 시작 시각 · 제목. 끝 시각과 원래 자리는 칸이 넓을 때만 같이 보이고, 좁으면 말풍선(title)에 있다. */}
                    <label title={`${item.move.title}\n${rangeLabel(to)} · ${fromLabel(from, today)}`}>
                      <Checkbox size="xs" checked={item.selected} disabled={resolved || working || failed}
                        onChange={() => toggle(item.itemId)} aria-label={item.summary} />
                      <span className="cb-time">
                        {to.startTime
                          ? <>{to.startTime}<span className="cb-time-end">~{endLabel(to.startTime, to.endTime)}</span></>
                          : '시각 미정'}
                      </span>
                      <span className="cb-title">{item.move.title}</span>
                      {resolved
                        ? <span className={`cb-done${item.status === 'APPLIED' ? '' : ' is-skipped'}`}>{item.status === 'APPLIED' ? '적용됨' : '적용 안 함'}</span>
                        : <span className="cb-from">{fromLabel(from, today)}</span>}
                    </label>
                    {failed && <p className="ai-error">{CHECK_TEXT[item.checkCode] ?? item.checkMessage}</p>}
                    {item.blocked && <p className="ai-error">함께 골라야 하는 항목이 빠져 있어요</p>}
                    {/* (2026-12-08) 새 자리가 계획 때 건 관계를 어기면 서버가 붙인 한 줄. 막지 않는다 — 빼려면 체크를 끈다. */}
                    {item.move.relationWarning && (
                      <p className="cb-relation">
                        <AlertTriangle size={12} aria-hidden="true" />
                        <span>{item.move.relationWarning}</span>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {otherItems.length > 0 && (
        <>
          {moveItems.length > 0 && <p className="cb-other-title">그 밖의 변경</p>}
          <ul className="ai-change-items">{otherItems.map(plainRow)}</ul>
        </>
      )}

      {state?.status === 'error' && <p className="ai-error">{state.message}</p>}
      {state?.status === 'stale' && (
        <p className="ai-error">{state.message} 최신 일정으로 다시 확인한 뒤 적용해 주세요.</p>
      )}
      {!resolved && (
        <div className="ai-schedule-actions">
          {state?.status === 'stale' ? (
            <Button size="xs" type="button" disabled={working} onClick={refresh}>
              <RefreshCw size={13} /> 다시 검토
            </Button>
          ) : (
            <Button size="xs" type="button" disabled={working || selected.length === 0} onClick={apply}>
              <Check size={13} /> 고른 {selected.length}개 적용
            </Button>
          )}
          <Button variant="default" size="xs" type="button" disabled={working} onClick={dismiss}>
            <X size={13} /> 적용 안 함
          </Button>
        </div>
      )}
    </div>
  );
}
