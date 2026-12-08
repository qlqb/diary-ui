/**
 * 일정 탭에서 받은 기간 계획 초안을 주간 격자 위에 올려 두는 상태(2026-11-28).
 *
 * 예전에는 일정 탭에서 "다음 주 계획 짜줘"라고 하면 계획 탭의 「계획 만들기」 화면으로 옮겨 가서 검토했다. 사용자가 보고
 * 싶은 것은 "무엇을 몇 시에"뿐이라, 이제는 탭을 옮기지 않고 같은 격자에 초안을 반투명으로 겹치고 아래 바에서 확정한다.
 *
 * - 카드 모양은 일반 제안(useProposalDraft)과 같다 — 격자(WeekGrid)·못 넣은 항목 칸(UnplacedTray)·초안 줄(DraftRow)을
 *   그대로 쓴다. 다른 점은 반영 경로 하나다: 적용(apply)이 아니라 계획 확정(planAPI.confirm → PlanVersion)이다.
 * - 시각은 배치 미리보기에서 온다. 계획 AI가 정한 시각이 검사를 통과했으면 그 시각이고, 걸렸으면 배치기가 옮긴 시각이다.
 * - 확정 전에는 아무것도 바뀌지 않는다(승인 경계). 격자에서 끌어 옮긴 시각은 확정 요청의 editedItems로 그대로 실린다.
 * - (2026-11-29) 바에서 강도를 고르면 그 강도로 곧바로 다시 짠다(planAPI.redraft). 새 초안이 오기 전까지 격자는 지금 초안을
 *   그대로 보이고, 실패하면 지금 초안이 남는다. 다시 짠 뒤에는 한 단계 「이전 초안으로」(planAPI.reinstate)를 남긴다 —
 *   서버가 대체 관계를 확인하고 옛 초안을 그대로 되살린다.
 * - (2026-12-06) 사용자가 AI 초안에 자기 항목을 더한다(격자 빈 칸 우클릭). 더한 카드는 userAdded이고 id가 'mine-N'이다 — 제안
 *   항목이 아니라서 확정 요청의 addedItems로 따로 가고, 서버가 같은 판에 직접 만든 항목(MANUAL)으로 넣는다. 강도를 바꿔 다시
 *   짜거나 이전 초안으로 돌아가도, 시간 충돌로 다시 배치해도 더한 카드는 그대로 따라간다(AI가 만든 것이 아니라서).
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { planAPI, schedulePreviewAPI } from '../api/api.js';
import { storedOrRecompute } from './previewSolveCache.js';
import { toHHmm } from '../lib/datetime.js';

const hhmm = (v) => (v ? toHHmm(v) : null);

/** 초안 항목 + 배치 미리보기 → 격자 카드. 미리보기가 없으면 시각 없는 카드(못 넣은 항목 칸으로 간다). */
export function periodCardsOf(draft, preview) {
  const placed = new Map((preview?.placedItems ?? []).map((p) => [p.proposalItemId, p]));
  const unplaced = new Map((preview?.unplacedItems ?? []).map((u) => [u.proposalItemId, u]));
  return (draft?.proposal?.items ?? []).map((item) => {
    const p = placed.get(item.proposalItemId);
    const u = unplaced.get(item.proposalItemId);
    return {
      proposalItemId: item.proposalItemId,
      operation: 'CREATE',
      excluded: false,
      title: item.title,
      courseId: item.courseId ?? null,
      expectedMinutes: item.expectedMinutes ?? 0,
      priority: item.priority ?? 'SHOULD',
      placementType: p ? 'TIME_FIXED' : 'UNSCHEDULED',
      scheduledDate: p ? String(p.scheduledDate ?? p.scheduledStartAt).slice(0, 10) : null,
      startTime: hhmm(p?.scheduledStartAt),
      endTime: hhmm(p?.scheduledEndAt),
      unplacedHint: p ? null : {
        reason: u?.reason ?? '이 기간에 맞는 빈 시간을 찾지 못했어요',
        expectedMinutes: u?.expectedMinutes ?? item.expectedMinutes,
        nextSlotStartAt: u?.nextSlotStartAt ?? null,
        nextSlotEndAt: u?.nextSlotEndAt ?? null,
        fitMinutes: u?.fitMinutes ?? null,
        fitStartAt: u?.fitStartAt ?? null,
      },
    };
  });
}

/** 확정 요청 본문. 화면에서 본 그대로 — 시각이 있는 카드는 그 시각으로, 뺀 카드는 제외로, 내가 더한 카드는 addedItems로. */
export function periodConfirmBody(draft, cards) {
  const ai = cards.filter((c) => !c.userAdded);
  const editedItems = ai
    .filter((c) => !c.excluded && c.scheduledDate && c.startTime && c.endTime)
    .map((c) => ({
      proposalItemId: c.proposalItemId,
      placementType: 'TIME_FIXED',
      scheduledDate: c.scheduledDate,
      scheduledStartAt: `${c.scheduledDate}T${c.startTime}:00`,
      scheduledEndAt: endAtOf(c.scheduledDate, c.startTime, c.endTime),
      expectedMinutes: c.expectedMinutes,
    }));
  const addedItems = addedItemsOf(cards);
  return {
    excludedItemIds: ai.filter((c) => c.excluded).map((c) => c.proposalItemId),
    editedItems: editedItems.length > 0 ? editedItems : null,
    ...(addedItems.length > 0 ? { addedItems } : {}),
    title: draft.suggestedTitle,
    goalSummary: draft.goalSummary,
  };
}

/** 내가 더한 카드(뺀 것 제외) → 서버의 직접 만들기 요청 모양. 검토 서랍의 확정도 같은 값을 싣는다. */
export function addedItemsOf(cards) {
  return (cards ?? [])
    .filter((c) => c.userAdded && !c.excluded && c.scheduledDate && c.startTime && c.endTime)
    .map((c) => ({
      title: c.title,
      scheduledDate: c.scheduledDate,
      scheduledStartAt: `${c.scheduledDate}T${c.startTime}:00`,
      scheduledEndAt: endAtOf(c.scheduledDate, c.startTime, c.endTime),
      expectedMinutes: c.expectedMinutes,
    }));
}

/**
 * 카드의 끝 시각. 카드는 시작 날짜 하나와 시:분만 들고 있으므로, 끝이 시작보다 이르거나 같으면(자정을 넘김) 다음 날이다.
 * (2026-11-29) 예전에는 끝이 정확히 24:00일 때만 다음 날로 넘겼다. AI가 정한 23:40~00:40 항목이 "12/3 00:40"으로 나가
 * 서버가 "종료 시각은 시작 시각보다 이후여야 합니다"로 확정을 계속 거절했다.
 */
function endAtOf(date, startTime, endTime) {
  if (endTime === '24:00') return `${nextDay(date)}T00:00:00`;
  return endTime <= startTime ? `${nextDay(date)}T${endTime}:00` : `${date}T${endTime}:00`;
}

function nextDay(date) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + 1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function newRequestKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `intensity-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function usePeriodPlanOnSchedule({ onConfirmed } = {}) {
  const [plan, setPlan] = useState(null); // { draft, cards }
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);
  // 강도를 바꿔 다시 짜는 중이면 그 강도. 새 초안이 격자에 올라갈 때까지 유지된다.
  const [regenerating, setRegenerating] = useState(null);
  // 「이전 초안으로」 한 단계: { draft, intensity, excludedIds }. 다시 짠 직후에만 있다.
  const [previous, setPrevious] = useState(null);
  const [restoring, setRestoring] = useState(false);
  // 지금 격자에 올라간(또는 올라가는 중인) 초안 id. 늦게 돌아온 다시 짜기가 그 사이 바뀐 초안을 덮지 않게 비교한다.
  const shownIdRef = useRef(null);
  const addedSeq = useRef(0);

  /**
   * 초안을 격자에 올린다(배치 미리보기를 읽어 카드로). excludedIds가 있으면 그 카드는 뺀 채로 둔다.
   * added는 내가 더한 카드 — 초안이 바뀌어도 그대로 붙인다.
   */
  const show = useCallback(async (draft, excludedIds = null, added = []) => {
    if (!draft?.proposalId) return;
    shownIdRef.current = draft.proposalId;
    setError(null);
    setLoading(true);
    // 미리보기를 기다리는 동안에도 초안이 왔다는 것은 보인다(시각 없는 카드 → 못 넣은 항목 칸이 아니라 "계산 중").
    setPlan({ draft, cards: added, pending: true });
    let preview = null;
    try {
      preview = await storedOrRecompute(schedulePreviewAPI, draft.proposalId)({ stale: false });
    } catch {
      setError('시간을 계산하지 못했어요. 「자세히 검토」에서 다시 계산할 수 있어요.');
    }
    if (shownIdRef.current !== draft.proposalId) return;
    const cards = periodCardsOf(draft, preview)
      .map((c) => (excludedIds?.has(c.proposalItemId) ? { ...c, excluded: true } : c));
    setPlan({ draft, cards: [...cards, ...added], pending: false });
    setLoading(false);
  }, []);

  /** 새 초안을 연다(상담·되살리기). 다른 초안이 오면 「이전 초안으로」는 없어진다. */
  const open = useCallback(async (draft) => {
    if (!draft?.proposalId) return;
    setPrevious(null);
    await show(draft);
  }, [show]);

  const patchCard = useCallback((id, patch) => {
    setPlan((prev) => prev && {
      ...prev,
      cards: prev.cards.map((c) => (c.proposalItemId === id ? { ...c, ...patch } : c)),
    });
  }, []);

  /**
   * 빈 칸에 내 항목을 더한다. AI 카드와 똑같이 끌어 옮기고 길이를 바꾸고 뺄 수 있다 — 다른 점은 확정 때 가는 자리뿐이다.
   * 돌려주는 값은 새 카드의 id.
   */
  const addCard = useCallback(({ date, startTime, endTime, title }) => {
    addedSeq.current += 1;
    const id = `mine-${addedSeq.current}`;
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = (endTime === '24:00' ? '24:00' : endTime).split(':').map(Number);
    let minutes = (eh * 60 + em) - (sh * 60 + sm);
    if (minutes <= 0) minutes += 24 * 60;
    setPlan((prev) => prev && {
      ...prev,
      cards: [...prev.cards, {
        proposalItemId: id,
        userAdded: true,
        operation: 'CREATE',
        excluded: false,
        title,
        courseId: null,
        expectedMinutes: minutes,
        priority: 'SHOULD',
        placementType: 'TIME_FIXED',
        scheduledDate: date,
        startTime,
        endTime,
        unplacedHint: null,
      }],
    });
    return id;
  }, []);

  const toggleExclude = useCallback((id) => {
    setPlan((prev) => prev && {
      ...prev,
      cards: prev.cards.map((c) => (c.proposalItemId === id ? { ...c, excluded: !c.excluded } : c)),
    });
  }, []);

  const discard = useCallback(() => {
    shownIdRef.current = null;
    setPlan(null);
    setError(null);
    setPrevious(null);
  }, []);

  const busy = Boolean(regenerating) || restoring || confirming;

  /**
   * 강도를 바꿔 곧바로 다시 짠다. 같은 기간·같은 대화(서버에 남은 요청)에 강도만 바꾼다. 새 초안이 오면 지금 초안 대신
   * 격자에 올리고(미리보기 다시 계산), 지금 초안을 「이전 초안으로」 한 단계로 남긴다. 실패하면 지금 초안은 그대로다.
   */
  const changeIntensity = useCallback(async (next) => {
    if (!plan || plan.pending || busy || !next) return;
    const current = plan.draft;
    if (next === current.intensity) return;
    const excludedIds = new Set(plan.cards.filter((c) => c.excluded).map((c) => c.proposalItemId));
    const added = plan.cards.filter((c) => c.userAdded);
    setRegenerating(next);
    setError(null);
    try {
      const result = await planAPI.redraft(current.proposalId, { intensity: next, requestKey: newRequestKey() });
      if (!result?.proposalId) throw new Error('새 초안을 받지 못했어요. 지금 초안은 그대로예요.');
      // 기다리는 사이 다른 초안이 열렸거나 버렸으면 결과를 올리지 않는다.
      if (shownIdRef.current !== current.proposalId) return;
      setPrevious({ draft: current, intensity: current.intensity ?? null, excludedIds });
      // 지금 들고 있는 내 카드를 새 초안에 붙인다(이전 초안으로 돌아갈 때도 그때의 내 카드를 붙인다).
      await show(result, null, added);
    } catch (err) {
      setError(err?.message || '강도를 바꿔 다시 짜지 못했어요. 지금 초안은 그대로예요.');
    } finally {
      setRegenerating(null);
    }
  }, [plan, busy, show]);

  /**
   * 「이전 초안으로」. 서버가 지금 초안이 정말 그 초안을 대체한 것인지 확인하고 옛 초안을 그대로 되살린다(지금 초안은 폐기).
   * 되살린 초안을 격자에 다시 올리고, 그때 뺀 카드는 다시 뺀다. 되돌리기는 한 단계뿐이다.
   */
  const restorePrevious = useCallback(async () => {
    if (!plan || plan.pending || busy || !previous) return;
    const current = plan.draft;
    const target = previous;
    setRestoring(true);
    setError(null);
    try {
      const restored = await planAPI.reinstate(target.draft.proposalId, current.proposalId);
      if (shownIdRef.current !== current.proposalId) return;
      setPrevious(null);
      await show(restored?.proposalId ? restored : target.draft, target.excludedIds,
        plan.cards.filter((c) => c.userAdded));
    } catch (err) {
      // 이미 확정·폐기돼 되돌릴 수 없으면 되돌리기를 거둔다. 다른 실패(연결 등)는 다시 누를 수 있게 남긴다.
      if (err?.code === 'E409_055') setPrevious(null);
      setError(err?.message || '이전 초안으로 되돌리지 못했어요.');
    } finally {
      setRestoring(false);
    }
  }, [plan, busy, previous, show]);

  const summary = useMemo(() => {
    if (!plan || plan.pending) return plan ? { pending: true } : null;
    const active = plan.cards.filter((c) => !c.excluded);
    const aiActive = active.filter((c) => !c.userAdded);
    const timed = active.filter((c) => c.startTime);
    return {
      total: active.length,
      timed: timed.length,
      untimed: active.length - timed.length,
      excluded: plan.cards.length - active.length,
      added: active.length - aiActive.length,
      // 확정은 AI 항목이 하나라도 남아 있어야 한다(전부 빼면 서버가 거절한다 — 그때는 초안이 아니라 직접 만들기다).
      aiTotal: aiActive.length,
      // 바에 "N개 · 시간"으로 함께 나오므로 시각이 잡힌 항목만 센다(못 넣은 항목은 따로 적는다).
      minutes: timed.reduce((s, c) => s + (c.expectedMinutes ?? 0), 0),
    };
  }, [plan]);

  const confirm = useCallback(async () => {
    if (!plan || plan.pending || busy) return;
    setConfirming(true);
    setError(null);
    try {
      const body = periodConfirmBody(plan.draft, plan.cards);
      const result = await planAPI.confirm(plan.draft.proposalId, body);
      shownIdRef.current = null;
      setPlan(null);
      setPrevious(null);
      onConfirmed?.(result, body.editedItems?.length ?? 0);
    } catch (err) {
      if (err.code !== 'E409_016') {
        setError(err.message || '확정하지 못했어요.');
        return;
      }
      /*
       * (2026-11-28) 예전에는 "「자세히 검토」에서 다시 계산해 확정해 주세요"라고만 했다. 이제 이 자리에서 배치를 다시 계산해
       * 격자 카드를 새 시각으로 바꾸고, 바에서 다시 확정하게 한다. 뺀 항목은 그대로 뺀 채로 둔다. 확정은 여전히 사용자가 누른다.
       */
      try {
        const preview = await schedulePreviewAPI.recompute(plan.draft.proposalId, {});
        const excludedIds = new Set(plan.cards.filter((c) => c.excluded).map((c) => c.proposalItemId));
        const cards = periodCardsOf(plan.draft, preview)
          .map((c) => (excludedIds.has(c.proposalItemId) ? { ...c, excluded: true } : c));
        setPlan((prev) => (prev && prev.draft === plan.draft
          ? { ...prev, cards: [...cards, ...prev.cards.filter((c) => c.userAdded)] } : prev));
        setError('그 사이 일정이 바뀌어 겹치는 항목을 다시 배치했어요. 바뀐 시각을 보고 다시 확정해 주세요.');
      } catch {
        setError('그 사이 일정이 바뀌어 겹치는 항목이 있어요. 다시 계산하지 못했으니 「자세히 검토」에서 확인해 주세요.');
      }
    } finally {
      setConfirming(false);
    }
  }, [plan, busy, onConfirmed]);

  return {
    plan, cards: plan?.cards ?? null, summary, loading, open, patchCard, toggleExclude, discard, confirm, confirming, error,
    addCard, addedItems: addedItemsOf(plan?.cards),
    intensity: plan?.draft?.intensity ?? null,
    changeIntensity, regenerating, previous, restorePrevious, restoring,
  };
}
