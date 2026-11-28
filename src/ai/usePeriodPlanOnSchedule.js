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
 */
import { useCallback, useMemo, useState } from 'react';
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

/** 확정 요청 본문. 화면에서 본 그대로 — 시각이 있는 카드는 그 시각으로, 뺀 카드는 제외로. */
export function periodConfirmBody(draft, cards) {
  const editedItems = cards
    .filter((c) => !c.excluded && c.scheduledDate && c.startTime && c.endTime)
    .map((c) => ({
      proposalItemId: c.proposalItemId,
      placementType: 'TIME_FIXED',
      scheduledDate: c.scheduledDate,
      scheduledStartAt: `${c.scheduledDate}T${c.startTime}:00`,
      scheduledEndAt: c.endTime === '24:00'
        ? nextDayMidnight(c.scheduledDate)
        : `${c.scheduledDate}T${c.endTime}:00`,
      expectedMinutes: c.expectedMinutes,
    }));
  return {
    excludedItemIds: cards.filter((c) => c.excluded).map((c) => c.proposalItemId),
    editedItems: editedItems.length > 0 ? editedItems : null,
    title: draft.suggestedTitle,
    goalSummary: draft.goalSummary,
  };
}

function nextDayMidnight(date) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + 1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T00:00:00`;
}

export function usePeriodPlanOnSchedule({ onConfirmed } = {}) {
  const [plan, setPlan] = useState(null); // { draft, cards }
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);

  const open = useCallback(async (draft) => {
    if (!draft?.proposalId) return;
    setError(null);
    setLoading(true);
    // 미리보기를 기다리는 동안에도 초안이 왔다는 것은 보인다(시각 없는 카드 → 못 넣은 항목 칸이 아니라 "계산 중").
    setPlan({ draft, cards: [], pending: true });
    let preview = null;
    try {
      preview = await storedOrRecompute(schedulePreviewAPI, draft.proposalId)({ stale: false });
    } catch {
      setError('시간을 계산하지 못했어요. 「자세히 검토」에서 다시 계산할 수 있어요.');
    }
    setPlan({ draft, cards: periodCardsOf(draft, preview), pending: false });
    setLoading(false);
  }, []);

  const patchCard = useCallback((id, patch) => {
    setPlan((prev) => prev && {
      ...prev,
      cards: prev.cards.map((c) => (c.proposalItemId === id ? { ...c, ...patch } : c)),
    });
  }, []);

  const toggleExclude = useCallback((id) => {
    setPlan((prev) => prev && {
      ...prev,
      cards: prev.cards.map((c) => (c.proposalItemId === id ? { ...c, excluded: !c.excluded } : c)),
    });
  }, []);

  const discard = useCallback(() => { setPlan(null); setError(null); }, []);

  const summary = useMemo(() => {
    if (!plan || plan.pending) return plan ? { pending: true } : null;
    const active = plan.cards.filter((c) => !c.excluded);
    const timed = active.filter((c) => c.startTime);
    return {
      total: active.length,
      timed: timed.length,
      untimed: active.length - timed.length,
      excluded: plan.cards.length - active.length,
      // 바에 "N개 · 시간"으로 함께 나오므로 시각이 잡힌 항목만 센다(못 넣은 항목은 따로 적는다).
      minutes: timed.reduce((s, c) => s + (c.expectedMinutes ?? 0), 0),
    };
  }, [plan]);

  const confirm = useCallback(async () => {
    if (!plan || plan.pending || confirming) return;
    setConfirming(true);
    setError(null);
    try {
      const body = periodConfirmBody(plan.draft, plan.cards);
      const result = await planAPI.confirm(plan.draft.proposalId, body);
      setPlan(null);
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
        setPlan((prev) => (prev && prev.draft === plan.draft ? { ...prev, cards } : prev));
        setError('그 사이 일정이 바뀌어 겹치는 항목을 다시 배치했어요. 바뀐 시각을 보고 다시 확정해 주세요.');
      } catch {
        setError('그 사이 일정이 바뀌어 겹치는 항목이 있어요. 다시 계산하지 못했으니 「자세히 검토」에서 확인해 주세요.');
      }
    } finally {
      setConfirming(false);
    }
  }, [plan, confirming, onConfirmed]);

  return {
    plan, cards: plan?.cards ?? null, summary, loading, open, patchCard, toggleExclude, discard, confirm, confirming, error,
  };
}
