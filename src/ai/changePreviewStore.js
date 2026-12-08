/**
 * 적용 전 변경 제안(묶음)을 AI 칸의 카드와 일정표가 같이 보게 하는 저장소. (2026-12-05)
 *
 * 묶음의 상태와 서버 호출(고르기·적용·다시 검토·적용 안 함)을 여기 한 곳에 둔다. 카드도 일정표도 여기를 읽고 여기를 부른다 —
 * 그래서 일정표에서 블록을 눌러 뺀 것이 카드의 체크에 바로 보이고, AI 칸을 닫아도 일정표의 겹쳐 보기는 남는다.
 * 묶음을 올리는 것은 카드다(대화에서 읽어 온 묶음을 adopt). 그래서 AI 칸을 한 번도 열지 않은 화면에는 겹쳐 보기가 없다.
 *
 * - moves: 적용 전(PROPOSED) 묶음의 "옮기기"들(서버가 항목에 move를 붙여 준 것). 확인에 실패한 항목은 그리지 않는다.
 * - hoverKey: 카드의 줄이나 일정표의 블록에 마우스를 올린 옮기기(양쪽에서 같이 도드라진다).
 * - focus: 카드에서 날짜를 눌렀을 때 일정표가 그 주로 넘어가게 하는 신호.
 * - appliedCount: 적용이 끝날 때마다 오른다 — 일정표가 일정을 다시 읽는다.
 */
import { useSyncExternalStore } from 'react';
import { changeBundleAPI } from '../api/api.js';

const entries = new Map(); // bundleId -> { bundle, state } · state: null | { status: 'working'|'error'|'stale', message }
const applyKeys = new Map(); // bundleId -> 적용 시도의 멱등 키(내용이 바뀌면 지운다)
const listeners = new Set();
let hoverKey = null;
let focus = null; // { date, nonce }
let gridCount = 0;
let appliedCount = 0;
let snapshot = buildSnapshot();

function buildSnapshot() {
  const moves = [];
  let working = false;
  for (const { bundle, state } of entries.values()) {
    if (bundle.status !== 'PROPOSED') continue;
    if (state?.status === 'working') working = true;
    for (const item of bundle.items) {
      if (!item.move || (item.checkCode && item.checkCode !== 'OK')) continue;
      moves.push({ key: `${bundle.bundleId}:${item.itemId}`, bundleId: bundle.bundleId, itemId: item.itemId, selected: item.selected, ...item.move });
    }
  }
  return { entries: new Map(entries), moves, hoverKey, focus, hasGrid: gridCount > 0, working, appliedCount };
}

function emit() {
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChangePreview() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

function put(bundleId, patch) {
  const current = entries.get(bundleId);
  if (!current) return;
  entries.set(bundleId, { ...current, ...patch });
  emit();
}

/** 대화에서 읽어 온 묶음을 올린다. 이미 더 새 것을 갖고 있으면 그대로 둔다. */
export function adoptBundle(bundle) {
  const current = entries.get(bundle.bundleId)?.bundle;
  if (current && (current.revision > bundle.revision || (current.revision === bundle.revision && current.status === bundle.status))) return;
  entries.set(bundle.bundleId, { bundle, state: null });
  emit();
}

/** 카드를 대화에서 치웠다([X])거나 새 제안이 이 묶음을 대체했다. 적용한 변경은 그대로다. */
export function dropBundle(bundleId) {
  applyKeys.delete(bundleId);
  if (entries.delete(bundleId)) emit();
}

/**
 * 지금 보는 대화의 묶음만 남긴다 — 다른 대화의 제안이 일정표에 남지 않게. null이면(새 대화) 전부 내린다.
 * 같은 대화를 다시 열 때는 아무것도 내리지 않는다(AI 칸을 닫았다 열어도 겹쳐 보기가 깜빡이지 않는다).
 */
export function keepConversation(conversationId) {
  let changed = false;
  for (const [bundleId, { bundle }] of [...entries]) {
    if (conversationId != null && bundle.conversationId === conversationId) continue;
    entries.delete(bundleId);
    applyKeys.delete(bundleId);
    changed = true;
  }
  if (changed) emit();
}

const selectedIdsOf = (bundle) => bundle.items.filter((i) => i.selected).map((i) => i.itemId);

export async function toggleItem(bundleId, itemId) {
  const entry = entries.get(bundleId);
  if (!entry || entry.bundle.status !== 'PROPOSED' || entry.state?.status === 'working') return;
  const selected = selectedIdsOf(entry.bundle);
  const next = selected.includes(itemId) ? selected.filter((id) => id !== itemId) : [...selected, itemId];
  put(bundleId, { state: { status: 'working' } });
  try {
    const bundle = await changeBundleAPI.select(bundleId, entry.bundle.revision, next);
    applyKeys.delete(bundleId); // 내용이 바뀌었으니 새 적용 시도다
    put(bundleId, { bundle, state: null });
  } catch (err) {
    put(bundleId, { state: { status: 'error', message: err.message || '선택을 바꾸지 못했어요' } });
  }
}

/** 적용. 성공하면 적용된 묶음을 돌려준다(부른 쪽이 셸에 알린다). */
export async function applyBundle(bundleId) {
  const entry = entries.get(bundleId);
  if (!entry || entry.bundle.status !== 'PROPOSED' || entry.state?.status === 'working') return null;
  if (!applyKeys.has(bundleId)) applyKeys.set(bundleId, `apply-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  put(bundleId, { state: { status: 'working' } });
  try {
    const applied = await changeBundleAPI.apply(bundleId, entry.bundle.revision, selectedIdsOf(entry.bundle), applyKeys.get(bundleId));
    appliedCount += 1;
    put(bundleId, { bundle: applied, state: null });
    return applied;
  } catch (err) {
    const stale = err.code === 'E409_049' || err.code === 'E409_048';
    put(bundleId, { state: { status: stale ? 'stale' : 'error', message: err.message || '적용하지 못했어요' } });
    return null;
  }
}

export async function refreshBundle(bundleId) {
  const entry = entries.get(bundleId);
  if (!entry) return;
  put(bundleId, { state: { status: 'working' } });
  try {
    const bundle = await changeBundleAPI.refresh(bundleId, entry.bundle.revision);
    applyKeys.delete(bundleId);
    put(bundleId, { bundle, state: null });
  } catch (err) {
    // 리비전이 이미 바뀌었으면 최신 묶음을 다시 받는다
    try {
      put(bundleId, { bundle: await changeBundleAPI.get(bundleId), state: null });
    } catch {
      put(bundleId, { state: { status: 'error', message: err.message || '다시 검토하지 못했어요' } });
    }
  }
}

export async function dismissBundle(bundleId) {
  if (!entries.has(bundleId)) return;
  put(bundleId, { state: { status: 'working' } });
  try {
    put(bundleId, { bundle: await changeBundleAPI.dismiss(bundleId), state: null });
  } catch (err) {
    put(bundleId, { state: { status: 'error', message: err.message || '닫지 못했어요' } });
  }
}

/** 일정표의 「고른 N개 적용」: 적용 전인 묶음을 모두 적용한다(보통 하나다). 하나라도 적용됐으면 true. */
export async function applyAllProposed() {
  let any = false;
  for (const { bundle } of [...entries.values()]) {
    if (bundle.status === 'PROPOSED' && (await applyBundle(bundle.bundleId))) any = true;
  }
  return any;
}

/** 일정표의 겹쳐 보기 줄에 보일 문제(적용 실패·검토 뒤 바뀜). 없으면 null. */
export function previewProblem(snap) {
  for (const { bundle, state } of snap.entries.values()) {
    if (bundle.status !== 'PROPOSED') continue;
    if (state?.status === 'stale') return { status: 'stale', bundleId: bundle.bundleId, message: state.message };
    if (state?.status === 'error') return { status: 'error', bundleId: bundle.bundleId, message: state.message };
  }
  return null;
}

export function setHover(key) {
  if (hoverKey === key) return;
  hoverKey = key;
  emit();
}

/** 일정표가 그 날짜가 있는 주를 보이게 한다. */
export function focusDate(date) {
  focus = { date, nonce: Date.now() };
  emit();
}

/** 일정표가 떠 있는 동안만 카드가 「일정표」 버튼을 보인다. */
export function registerGrid() {
  gridCount += 1;
  emit();
  return () => {
    gridCount -= 1;
    emit();
  };
}

/** 테스트용: 저장소를 비운다. */
export function resetChangePreview() {
  entries.clear();
  applyKeys.clear();
  hoverKey = null;
  focus = null;
  appliedCount = 0;
  emit();
}
