/**
 * 기간 계획 초안 검토 — 어느 진입점(계획 탭, 오늘/일정/프로젝트의 AI 패널)에서 만들었든
 * 같은 화면이다. 받는 것은 서버의 PlanDraftResponse 하나이고, 확정은 항상
 * /api/plans/proposals/{id}/confirm(PlanVersion 확정)이다. 일반 제안의 "변경 N개 적용"
 * 바는 여기서 쓰지 않는다.
 *
 * 사용자가 조정하는 대상은 개수가 아니라 부하다. 맨 위 요약(PlanDraftOverview)은 실제로 고른 양(항목 수·합계)을
 * 먼저 말하고, 예산은 "상한"이라고 작게 덧붙인다 — 예산은 채워야 하는 양이 아니라서 얼마나 덜 채웠는지는
 * 어디에도 적지 않는다. 체크를 풀거나 시간을 고치면 합계와 여유가 바로 바뀐다.
 *
 * 정확한 시각은 확정 전에 기존 배치 미리보기(SchedulePreview, OpenAI 호출 없음)로 첫 7일만
 * 계산해 보여준다. 8일 이상 계획의 나머지는 미배치로 남고 "해당 주가 가까워지면 배치"라고
 * 말한다. 미리보기에서 배치된 시각은 확정 요청의 editedItems로 그대로 실린다.
 *
 * 호출부는 초안이 바뀔 때 key(proposalId)를 바꿔 이 컴포넌트를 새로 만든다 — 검토 상태
 * (제외·접힘·제목)는 초안마다 처음부터 시작한다.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Clock3, MoreHorizontal, Pencil, RotateCcw } from 'lucide-react';
import { planAPI, schedulePreviewAPI, topicAPI } from '../../api/api.js';
import { PLAN_INTENSITY_LABEL } from '../../types/execution.js';
import { formatDateKo, formatMinutes } from '../../lib/planTime.js';
import { groupItems, initialCollapsed, placementsToEditedItems } from '../../lib/planDraft.js';
import {
  ACTION_TYPE_LABEL, EXISTING_ACTION_LABEL, ITEM_ORIGIN_LABEL, PRIORITY_LABEL, TREATMENT_LABEL, describeDeadline,
  formatEstimate,
} from '../../lib/planLabels.js';
import { buildEvidenceSummary } from '../../lib/planEvidence.js';
import { GOAL_BASIS_LABEL, GOAL_BASIS_TITLE } from '../../lib/studyLabels.js';
import { acquirePreview, previewInputKey, replacePreview, storedOrRecompute } from '../../ai/previewSolveCache.js';
import MaterialFileLink from '../../components/MaterialFileLink.jsx';
import PlanDraftOverview, { PlanOverviewDetails } from './PlanDraftOverview.jsx';
import FreeTimeBars from './FreeTimeBars.jsx';
import VolumeFactCard from './VolumeFactCard.jsx';
import { chunkSlots, slotSig, slotsKey, slotsOf, volumeFact } from '../../lib/volumeFact.js';
import { precededByLabel } from '../../lib/precededBy.js';
import PlanStrategyPanel from './PlanStrategyPanel.jsx';
import PlanScopeReport from './PlanScopeReport.jsx';
import { actionOf, startSourceLine } from '../../lib/planItemText.js';
import PlanProvenancePanel, { ItemEvidence } from './PlanProvenance.jsx';
import PlanItemDetail from './PlanItemDetail.jsx';
import PlanMaterialSelection from './PlanMaterialSelection.jsx';
import PlanWeekPreview from './PlanWeekPreview.jsx';
import UnplacedTray from '../../components/UnplacedTray.jsx';
import useDeleteKey from '../../lib/useDeleteKey.js';
import { formatSlot } from '../../lib/unplacedSlot.js';
import { RELATION_BASIS_LABEL, relationLine } from '../../lib/relations.js';

import { Badge, Button, Checkbox, TextInput } from '@mantine/core';
import '../../styles/learning-flow.css';
const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

function itemIds(draft) {
  return new Set((draft?.proposal?.items ?? []).map((i) => i.proposalItemId));
}

/**
 * 검토 상태 복구. 같은 초안이면 서버에 저장된 상태(draft.reviewState)를 그대로. 다시 만든 초안이면 이전 초안의 상태
 * (initialReview) 중 안정된 식별자로 대응되는 것만 옮긴다 — 기존 항목 변경은 targetExecutionItemId로 찾고, 새 항목의 제외는
 * id가 바뀌어 옮기지 않는다. 옮기지 못한 것이 있으면 사용자에게 말한다.
 */
function restoreReview(draft, initialReview) {
  const ids = itemIds(draft);
  const stored = draft?.reviewState;
  if (stored) {
    const kept = (stored.excludedProposalItemIds ?? []).filter((id) => ids.has(id));
    // 직접 고친 예상 시간. 검토 상태에 저장돼 있으면 새로고침 뒤에도 그대로다.
    const minutes = new Map((stored.editedItems ?? [])
      .filter((e) => ids.has(e.proposalItemId) && e.expectedMinutes != null)
      .map((e) => [e.proposalItemId, e.expectedMinutes]));
    return { excluded: new Set(kept), title: stored.title ?? null, note: null, minutes };
  }
  if (!initialReview) return { excluded: new Set(), title: null, note: null, minutes: new Map() };
  const items = draft?.proposal?.items ?? [];
  const byTarget = new Map(items.filter((i) => i.targetExecutionItemId != null).map((i) => [i.targetExecutionItemId, i.proposalItemId]));
  const excluded = new Set();
  let lost = 0;
  for (const prev of initialReview.excludedItems ?? []) {
    if (prev.targetExecutionItemId != null && byTarget.has(prev.targetExecutionItemId)) {
      excluded.add(byTarget.get(prev.targetExecutionItemId));
    } else {
      lost += 1;
    }
  }
  return {
    excluded,
    title: initialReview.title ?? null,
    minutes: new Map(),
    note: lost > 0 ? `이전 초안에서 뺀 새 항목 ${lost}개는 다시 만든 초안에 그대로 옮기지 못했어요. 항목을 다시 확인해 주세요.` : null,
  };
}

export default function PlanDraftReview({
  draft, projectTitles = {}, todayIso, onConfirmed, onDiscard, discardLabel = '다시 만들기', onOpenSchedule,
  onOpenSource,
  busy = false, confirmBlockedReason = null, onChooseRequestedMaterial = null, initialReview = null,
  onReviewStateChange = null,
  /*
   * 상담과 이어지는 부분. 전부 선택이다 — 없으면 그 조각만 안 보인다.
   * stale/onRemake: 최신 답변을 반영하기 전 버전임을 표시하고 다시 만들게 한다(서버의 freshness도 함께 본다).
   * remaking: 다시 만드는 중. 이 화면은 그동안 이전 버전을 그대로 보여 준다.
   * outcome: 다시 만든 결과가 알려 준 것(무엇이 바뀌었나·옮겨 온 편집·부딪친 편집).
   */
  stale = false, staleReasons = [], remaking = false, remakeStageLabel = null, onRemake = null, outcome = null,
  onAnswerQuestion = null, onContinueConsult = null,
  /**
   * 일정표에서 이 초안에 직접 더한 항목(2026-12-06). 이 화면은 고치지 않고 보여 주기만 하며, 확정할 때 함께 싣는다 —
   * 서랍에서 확정해도 일정표에서 더한 것이 빠지지 않게.
   */
  addedItems = [],
}) {
  /*
   * 검토 상태(제목·항목 포함/제외)는 서버 초안에 붙어 온다(draft.reviewState). 새로고침·탭 이동 뒤에도 같은 초안이면 그대로
   * 복구되고, 다시 만든 초안(initialReview)에는 안정된 식별자(기존 항목 변경의 targetExecutionItemId)가 있는 선택만 옮긴다.
   * 새 항목의 제외는 id가 바뀌어 옮기지 않고 사용자에게 말한다 — 제목만으로 억지로 맞추지 않는다.
   */
  const restored = useMemo(() => restoreReview(draft, initialReview), [draft, initialReview]);
  const [excluded, setExcluded] = useState(() => restored.excluded);
  /*
   * 항목 하나의 「자세히」(자료 구간으로 만든 단계 안내). 항목·선택·시간·마감·배치를 바꾸지 않는다 — 설명을 펼치는 동작일
   * 뿐이다. 전체를 한꺼번에 펼치는 전환은 두지 않는다: 줄을 펼친 항목에서만 여는 것이라 안내를 만드는 호출도 그만큼만 나간다.
   */
  const [detailOpen, setDetailOpen] = useState(() => new Set());
  const [collapsed, setCollapsed] = useState(() => initialCollapsed(draft, projectTitles, todayIso));
  const [title, setTitle] = useState(() => restored.title || draft?.suggestedTitle || '');
  const reviewVersion = useRef(draft?.reviewState?.version ?? null);
  const reviewSaveTicket = useRef(0);
  const [reviewNote, setReviewNote] = useState(restored.note);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewNote, setPreviewNote] = useState(null);
  /*
   * 일정(배치 미리보기)을 못 읽었다. "일정이 없다"와 다른 사실이다 — 이때는 "등록된 일정이 없어 가정했다"는
   * 문구를 띄우지 않고, 못 읽었다고 말하고 다시 시도하게 한다.
   */
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewReload, setPreviewReload] = useState(0);
  /** 주간 블록 격자. 목록과 같은 미리보기를 자리로 보여주는 것이라, 같은 내용이 두 번 보이지 않게 접어 두고 필요할 때 연다. */
  const [weekOpen, setWeekOpen] = useState(false);
  /**
   * 「왜 이렇게 짰나요?」 — 판단·말한 범위·참고한 정보·예산과 프로젝트 내역. 무엇을 하는지(항목)가 먼저고 왜는 궁금할 때 연다.
   * 확인이 필요한 사실(빠진 프로젝트·범위 검증 미통과 등)은 접혀 있어도 위쪽 요약에 한 줄로 알린다.
   */
  const [whyOpen, setWhyOpen] = useState(false);
  const whyRef = useRef(null);
  const showWhy = useCallback(() => {
    setWhyOpen(true);
    setTimeout(() => whyRef.current?.scrollIntoView?.({ block: 'start' }), 0);
  }, []);
  /** 직접 고친 예상 시간(proposalItemId → 분). 원래 값과 같아지면 지운다. */
  const [minutesEdits, setMinutesEdits] = useState(() => restored.minutes ?? new Map());
  const [minutesOpen, setMinutesOpen] = useState(() => new Set());
  /*
   * 못 넣은 항목을 사용자가 고른 시각에 놓은 것(id → { start, end, minutes? }). 서버 미리보기는 다시 풀지 않는다 — 확정 요청에
   * 이 시각을 싣고, 겹치면 확정의 겹침 검사(409)가 막는다. minutes가 있으면 그 길이로 줄여 놓은 것이다.
   */
  const [pins, setPins] = useState(() => new Map());
  // 못 넣은 항목 중 "날짜 미정으로 두기"를 고른 것. 확정 동작은 그대로(미배치로 남음)이고, 묶음에서 정리됐다고 보여 줄 뿐이다.
  const [deferred, setDeferred] = useState(() => new Set());
  /** 다시 만든 초안에서 내 편집과 새 제안이 달랐던 값. 기본은 내 값 유지다. */
  const [conflictChoice, setConflictChoice] = useState({});
  /*
   * 미리보기 요청 순번. 화면이 뜰 때의 요청과 확정 거절 뒤의 재계산이 겹칠 수 있는데, 늦게
   * 도착한 옛 응답이 새 응답을 덮으면 사용자는 방금 계산한 시각이 아니라 옛 시각을 확정한다.
   * 마지막으로 보낸 요청의 응답만 쓴다.
   */
  const previewRequest = useRef(0);
  /*
   * 재생성은 새 제안을 만들고 원본을 폐기하므로 proposalId가 바뀐다. 호출부의 초안을
   * 갈아끼우는 대신 여기서 들고 있는다 — 부모가 다시 그리면 key가 바뀌어 검토 상태
   * (제외·접힘·제목)가 통째로 초기화되고, 사용자는 방금 푼 체크가 되돌아온 것을 본다.
   */
  const [regenerated, setRegenerated] = useState(null);
  const [regenerating, setRegenerating] = useState(false);
  const [toast, setToast] = useState(null);
  /** 하단 확정 바의 ⋯ 메뉴. 버리기·실행 방법 다시 제안처럼 가끔 쓰는 동작을 넣어 둔다. */
  const [moreOpen, setMoreOpen] = useState(false);
  /*
   * 생성 시 참고한 정보. 회차마다 하나뿐이라 초안당 한 번만 부르고 항목들이 나눠 쓴다 —
   * 항목마다 부르면 같은 스냅샷을 조각 수만큼 받아 온다.
   */
  const [provenance, setProvenance] = useState(null);
  const [provenanceLoading, setProvenanceLoading] = useState(false);
  const [provenanceError, setProvenanceError] = useState(null);

  const current = regenerated ?? draft;
  const strategy = current?.strategy ?? null;
  const proposalId = current?.proposalId ?? null;
  const noAvailableTime = Boolean(current?.noAvailableTime);

  /*
   * 배치 미리보기. 저장된 것이 있으면 그대로, 없으면 한 번 계산한다. OpenAI를 부르지 않는다.
   * 못 구해도 검토는 계속된다 — 그때 확정하면 롤링 배치가 나중에 시각을 정한다.
   */
  const previewKey = useMemo(
    () => previewInputKey(proposalId, current?.proposal?.items ?? []),
    [proposalId, current],
  );
  useEffect(() => {
    if (!proposalId || noAvailableTime) return undefined;
    if (!schedulePreviewAPI?.get) return undefined;
    let cancelled = false;
    const ticket = previewRequest.current + 1;
    previewRequest.current = ticket;
    /*
     * 같은 제안·같은 입력의 미리보기는 한 번만 푼다. 셸의 초안 훅(useProposalDraft)이 이미 풀고 있으면 그
     * 결과를 나눠 받는다 — AI 패널에서 연 기간 계획이 같은 배치를 두 번 계산하지 않게.
     */
    const hold = acquirePreview(proposalId, previewKey, storedOrRecompute(schedulePreviewAPI, proposalId));
    hold.promise
      .then((result) => {
        if (cancelled || previewRequest.current !== ticket) return;
        setPreview(result ?? null);
        setPreviewFailed(false);
      })
      .catch(() => {
        if (cancelled || previewRequest.current !== ticket) return;
        setPreviewFailed(true);
      });
    return () => { cancelled = true; hold.release(); };
  }, [proposalId, noAvailableTime, previewKey, previewReload]);

  /*
   * 재생성하면 proposalId가 바뀌고 회차도 바뀐다. 옛 스냅샷을 들고 있으면 새 항목의
   * refId가 어디에도 안 맞아 "근거 없음"으로 보인다.
   */
  const [provenanceReload, setProvenanceReload] = useState(0);
  useEffect(() => {
    // 이웃한 미리보기 호출과 같은 방어다 — planAPI를 부분만 모킹한 테스트에서
    // 이 화면 전체가 죽지 않게 한다.
    if (!proposalId || !planAPI?.draftProvenance) return undefined;
    let cancelled = false;
    setProvenance(null);
    setProvenanceError(null);
    setProvenanceLoading(true);
    planAPI.draftProvenance(proposalId)
      .then((loaded) => { if (!cancelled) setProvenance(loaded); })
      .catch((err) => { if (!cancelled) setProvenanceError(err.message || '참고한 정보를 불러오지 못했어요.'); })
      .finally(() => { if (!cancelled) setProvenanceLoading(false); });
    return () => { cancelled = true; };
  }, [proposalId, provenanceReload]);
  /*
   * 다시 읽어야 할 때: 요청이 안 됐거나, 원본 파일을 열지 못했을 때(지워짐·변경됨을 새로
   * 판단해야 한다). 검토 상태(제외·제목)는 건드리지 않는다.
   */
  const reloadProvenance = useCallback(() => setProvenanceReload((v) => v + 1), []);

  /*
   * 새 항목과 기존 항목 조정(줄이기·옮기기·빼기)을 나눈다. 재계획은 새 항목만 더해 기존 미완료 항목을 중복시키지 않는다 —
   * 기존 항목의 변경은 확정 때 함께 적용되는 별도 변경안이고, 체크를 풀면 그 변경만 빠진다.
   */
  const items = useMemo(() => (current?.proposal?.items ?? []).filter((i) => !i.operation || i.operation === 'CREATE'),
    [current]);
  const adjustments = useMemo(() => (current?.proposal?.items ?? []).filter((i) => i.operation && i.operation !== 'CREATE'),
    [current]);

  /** 항목 하나의 근거. 서버가 제안 항목 id로 내려주므로 화면이 제목으로 짝짓지 않는다. */
  const evidenceByItem = useMemo(() => {
    const map = new Map();
    (provenance?.items ?? []).forEach((one) => map.set(one.proposalItemId, one));
    return map;
  }, [provenance]);

  /*
   * 기본 AI 경로의 항목에는 topicId가 없다(판단 경로만 조각에 topic_id를 남긴다). 그 항목이 인용한 학습 항목
   * 줄(TOPIC 인용)이 있으면 그 id를 쓴다 — 회차에 실제로 준 것 중 모델이 고른 근거이지, 제목으로 짝지은 것이 아니다.
   */
  const topicIdOf = useCallback((item) => {
    if (item?.topicId != null) return item.topicId;
    const evidence = evidenceByItem.get(item?.proposalItemId);
    if (!evidence?.refIds?.length || !provenance?.providedSources) return null;
    const refs = new Set(evidence.refIds);
    const cited = provenance.providedSources.filter((s) => refs.has(s.refId));
    const topic = cited.find((s) => s.sourceType === 'TOPIC' && s.sourceId != null);
    if (topic) return topic.sourceId;
    // 구간만 인용한 항목: 그 구간이 어느 학습 항목 아래 실렸는지는 스냅샷(parentSourceId)이 안다.
    const section = cited.find((s) => s.sourceType === 'MATERIAL_SECTION' && s.parentSourceId != null);
    return section ? section.parentSourceId : null;
  }, [evidenceByItem, provenance]);

  /** 조각의 취급은 판단에 있다. 복사하지 않고 topicId로 이어 붙인다. */
  const treatmentByTopic = useMemo(() => {
    const map = new Map();
    (strategy?.topics ?? []).forEach((topic) => map.set(topic.topicId, topic.treatment));
    return map;
  }, [strategy]);

  /*
   * 같은 과목 조각들이 공유하는 마감 시각. 그 시각이 수업 시작이면 "화요일 수업 전"으로
   * 읽어 준다 — 조각마다 마감이 같은 것은 그것이 수업 시각이기 때문이다.
   */
  const classAtByCourse = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      if (item.courseId != null && item.deadlineAt) map.set(item.courseId, item.deadlineAt);
    });
    return map;
  }, [items]);

  /** 미리보기 + 사용자가 못 넣은 항목을 직접 놓은 시각. 목록·주간 블록·확정이 모두 이 결과를 본다. */
  const effectivePreview = useMemo(() => {
    if (!preview || pins.size === 0) return preview;
    const pinned = [...pins.entries()].map(([id, pin]) => ({
      proposalItemId: id,
      placementType: 'TIME_FIXED',
      scheduledDate: pin.start.slice(0, 10),
      scheduledStartAt: pin.start,
      scheduledEndAt: pin.end,
      reason: '직접 정한 시각이에요',
    }));
    return {
      ...preview,
      placedItems: [...(preview.placedItems ?? []).filter((p) => !pins.has(p.proposalItemId)), ...pinned],
      unplacedItems: (preview.unplacedItems ?? []).filter((u) => !pins.has(u.proposalItemId)),
    };
  }, [preview, pins]);
  const placedById = useMemo(
    () => new Map((effectivePreview?.placedItems ?? []).map((p) => [p.proposalItemId, p])),
    [effectivePreview],
  );
  const unplacedById = useMemo(
    () => new Map((effectivePreview?.unplacedItems ?? []).map((p) => [p.proposalItemId, p])),
    [effectivePreview],
  );

  const groups = useMemo(() => groupItems(items, projectTitles), [items, projectTitles]);

  const selectedItems = useMemo(
    () => items.filter((item) => !excluded.has(item.proposalItemId)),
    [items, excluded],
  );
  const minutesOf = useCallback(
    (item) => (minutesEdits.has(item.proposalItemId) ? minutesEdits.get(item.proposalItemId) : (item.expectedMinutes || 0)),
    [minutesEdits],
  );
  const selectedMinutes = selectedItems.reduce((sum, item) => sum + minutesOf(item), 0);

  /*
   * 분량 3층의 근거 — 항목이 놓인 자리(과목·요일·시간대)의 지난 4주 실제 시간(lib/volumeFact.js 머리말).
   * 자리가 바뀔 때만 다시 묻는다. 분량을 고친 것은 화면에서 다시 비교한다(서버를 다시 부르지 않는다).
   * 못 읽으면 조용히 비운다 — 이 숫자가 없어도 검토와 확정은 그대로 된다.
   */
  const [slotHistory, setSlotHistory] = useState(() => new Map()); // id → { sig, history }
  const [volumeKept, setVolumeKept] = useState(() => new Map()); // id → "자리 서명|분량" (그때 "그대로 둘게요"를 고른 상태)
  // 이번에 빼기로 한 항목은 묻지 않는다.
  const historySlots = useMemo(
    () => slotsOf(items.filter((i) => !excluded.has(i.proposalItemId)), placedById, minutesOf),
    [items, excluded, placedById, minutesOf],
  );
  const historyKey = slotsKey(historySlots);
  useEffect(() => {
    // planAPI를 부분만 모킹한 테스트에서도 이 화면이 죽지 않게 메서드가 있을 때만 부른다(이웃한 조회들과 같은 방어).
    if (!planAPI?.slotHistory || historySlots.length === 0) return undefined;
    let cancelled = false;
    const sigByKey = new Map(historySlots.map((slot) => [slot.key, slotSig(slot)]));
    // 호출이 바로 예외를 던져도 잡히게 then 안에서 부른다. 상한(60개)을 넘으면 나눠 묻는다.
    Promise.all(chunkSlots(historySlots).map((chunk) => Promise.resolve().then(() => planAPI.slotHistory(chunk))))
      .then((lists) => {
        if (cancelled) return;
        setSlotHistory(new Map(lists.flat().filter(Boolean)
          .map((h) => [Number(h.key), { sig: sigByKey.get(String(h.key)), history: h }])));
      })
      .catch(() => { if (!cancelled) setSlotHistory(new Map()); });
    return () => { cancelled = true; };
    // 자리(historyKey)가 바뀔 때만 다시 묻는다. 분량만 고친 것으로는 부르지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyKey]);
  const volumeFactOf = useCallback((item) => {
    const slot = historySlots.find((s) => s.key === String(item.proposalItemId));
    if (!slot) return null;
    // 받아 둔 기록이 지금 자리의 것일 때만 쓴다 — 옮긴 직후 새 응답이 오기 전에 예전 자리 숫자를 보이지 않게.
    const entry = slotHistory.get(item.proposalItemId);
    if (!entry || entry.sig !== slotSig(slot)) return null;
    // "그대로 둘게요"는 그때의 자리와 분량에만 적용한다. 옮기거나 분량을 다시 바꾸면 다시 말한다.
    if (volumeKept.get(item.proposalItemId) === `${slotSig(slot)}|${minutesOf(item)}`) return null;
    return volumeFact(entry.history, minutesOf(item));
  }, [historySlots, slotHistory, volumeKept, minutesOf]);
  /*
   * 앞 일정 기준 표현("자료구조 끝나고 30분 뒤")의 재료 — 미리보기 기간의 반복 일정·약속. 다른 초안 조각도 앞 일정이다.
   * 저장하지 않고 그릴 때마다 계산한다(lib/precededBy.js 머리말). 못 읽으면 시각만 보인다.
   */
  // 받은 고정 일정은 어느 기간 것인지와 함께 둔다 — 기간이 바뀐 직후 새 응답 전에 이전 기간 일정으로 문장을 만들지 않게.
  const [fixed, setFixed] = useState({ key: null, blocks: [] });
  const horizonFrom = effectivePreview?.horizonStart ?? null;
  const horizonTo = effectivePreview?.horizonEnd ?? null;
  const horizonKey = horizonFrom && horizonTo ? `${horizonFrom}~${horizonTo}` : null;
  useEffect(() => {
    if (!planAPI?.fixedSchedule || !horizonKey) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => planAPI.fixedSchedule(horizonFrom, horizonTo))
      .then((list) => { if (!cancelled) setFixed({ key: horizonKey, blocks: Array.isArray(list) ? list : [] }); })
      .catch(() => { if (!cancelled) setFixed({ key: horizonKey, blocks: [] }); });
    return () => { cancelled = true; };
    // horizonFrom·horizonTo는 horizonKey에 들어 있다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [horizonKey]);
  const fixedBlocks = useMemo(() => (fixed.key === horizonKey ? fixed.blocks : []), [fixed, horizonKey]);
  const afterLabelOf = useCallback((item) => {
    const placed = placedById.get(item.proposalItemId);
    if (!placed?.scheduledStartAt) return null;
    const others = (effectivePreview?.placedItems ?? [])
      .filter((p) => p.proposalItemId !== item.proposalItemId && !excluded.has(p.proposalItemId) && p.scheduledEndAt)
      .map((p) => ({ title: p.title, startAt: p.scheduledStartAt, endAt: p.scheduledEndAt }));
    return precededByLabel(placed.scheduledStartAt, [...fixedBlocks, ...others]);
  }, [placedById, effectivePreview, excluded, fixedBlocks]);

  const keepVolume = useCallback((item) => {
    const slot = historySlots.find((s) => s.key === String(item.proposalItemId));
    if (!slot) return;
    setVolumeKept((prev) => new Map(prev).set(item.proposalItemId, `${slotSig(slot)}|${minutesOf(item)}`));
  }, [historySlots, minutesOf]);
  const allExcluded = items.length + adjustments.length > 0
    && items.every((i) => excluded.has(i.proposalItemId)) && adjustments.every((i) => excluded.has(i.proposalItemId));
  const longPlan = (current?.days ?? 0) > 7;

  /*
   * 자동 저장. 실행 데이터가 아니라 검토 상태다 — 저장돼도 일정은 바뀌지 않는다. 마지막 응답만 반영하고(늦은 응답 무시),
   * 다른 탭이 먼저 저장했으면(409) 서버의 최신 상태를 다시 읽어 화면을 맞춘다. 저장 실패는 검토를 막지 않는다.
   */
  const reviewStateEnabled = Boolean(proposalId) && Boolean(planAPI?.saveReviewState)
    && (current?.proposal?.status ?? 'PROPOSED') === 'PROPOSED';
  const excludedKey = useMemo(() => [...excluded].sort((a, b) => a - b).join(','), [excluded]);
  const minutesKey = useMemo(
    () => [...minutesEdits.entries()].sort((a, b) => a[0] - b[0]).map(([id, m]) => `${id}:${m}`).join(','),
    [minutesEdits],
  );
  const firstReviewRender = useRef(true);
  useEffect(() => {
    if (firstReviewRender.current) { firstReviewRender.current = false; return undefined; }
    // 상위 화면은 저장 여부와 무관하게 최신 검토 상태를 안다 — 다시 만들 때 안정된 선택을 옮기는 근거다.
    onReviewStateChange?.({ proposalId, title, excludedProposalItemIds: excludedKey ? excludedKey.split(',').map(Number) : [] });
    if (!reviewStateEnabled) return undefined;
    const ticket = reviewSaveTicket.current + 1;
    reviewSaveTicket.current = ticket;
    const timer = setTimeout(async () => {
      try {
        const saved = await planAPI.saveReviewState(proposalId, {
          version: reviewVersion.current,
          title: title.trim() || null,
          excludedProposalItemIds: excludedKey ? excludedKey.split(',').map(Number) : [],
          // 고친 시간이 있을 때만 싣는다. 다시 만들 때 서버가 이 값을 새 초안으로 옮겨 준다.
          ...(minutesEdits.size > 0
            ? { editedItems: [...minutesEdits.entries()].map(([id, m]) => ({ proposalItemId: id, expectedMinutes: m })) }
            : {}),
        });
        if (reviewSaveTicket.current === ticket && saved?.version != null) reviewVersion.current = saved.version;
      } catch (err) {
        if (reviewSaveTicket.current !== ticket) return;
        if (err?.code === 'E409_022' && planAPI?.loadDraft) {
          try {
            const latest = await planAPI.loadDraft(proposalId);
            const state = latest?.reviewState;
            if (reviewSaveTicket.current === ticket && state) {
              reviewVersion.current = state.version ?? null;
              setExcluded(new Set((state.excludedProposalItemIds ?? []).filter((id) => itemIds(current).has(id))));
              setTitle(state.title || current?.suggestedTitle || '');
              setReviewNote('다른 곳에서 먼저 저장된 검토 상태를 불러왔어요.');
            }
          } catch { /* 최신 상태를 못 읽어도 검토는 계속된다 */ }
        }
      }
    }, 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excludedKey, minutesKey, title, proposalId, reviewStateEnabled]);

  /** 예상 시간을 고친다. 5~600분 밖의 값과 원래 값은 편집으로 치지 않는다. */
  const editMinutes = useCallback((item, value) => {
    const minutes = Math.round(Number(value));
    setMinutesEdits((prev) => {
      const next = new Map(prev);
      if (!Number.isFinite(minutes) || minutes < 5 || minutes > 600 || minutes === (item.expectedMinutes || 0)) {
        next.delete(item.proposalItemId);
      } else {
        next.set(item.proposalItemId, minutes);
      }
      return next;
    });
  }, []);

  /** 다시 만든 초안에서 부딪친 예상 시간. 기본은 내 값이고, 새 제안을 고르면 그 값으로 고친다. */
  const chooseConflict = useCallback((conflict, choice) => {
    setConflictChoice((prev) => ({ ...prev, [`${conflict.title}|${conflict.field}`]: choice }));
    const item = (current?.proposal?.items ?? []).find((i) => i.title === conflict.title);
    if (!item) return;
    editMinutes(item, choice === 'suggested' ? conflict.suggested : conflict.yours);
  }, [current, editMinutes]);

  const toggleItem = useCallback((proposalItemId) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(proposalItemId)) next.delete(proposalItemId);
      else next.add(proposalItemId);
      return next;
    });
  }, []);

  /*
   * 줄을 눌러 고르고 Delete로 뺀다. 빼는 것은 체크를 푸는 것과 같다(확정할 때 제외 목록으로만 간다) — 다른 점은 줄이
   * 목록에서 접히고 그 자리에 「뺐어요 · 되돌리기」 한 줄이 남는다는 것이다. 되돌리기가 바로 그 자리에 있어야 무엇을
   * 뺐는지 찾지 않고 되돌린다. 그 한 줄은 이 초안을 보는 동안 남는다(사라지는 안내가 아니다).
   */
  const [selectedId, setSelectedId] = useState(null);
  const [removed, setRemoved] = useState(() => new Set());
  const rootRef = useRef(null);

  /** 화면에 보이는 순서대로의 항목 id — 뺀 다음 고를 줄(바로 아래 줄)을 찾는 데 쓴다. */
  const visibleOrder = useCallback(() => [...(rootRef.current?.querySelectorAll('[data-plan-item-id]') ?? [])]
    .map((el) => Number(el.dataset.planItemId)), []);

  const removeSelected = useCallback(() => {
    const id = selectedId;
    if (id == null) return;
    const order = visibleOrder();
    const at = order.indexOf(id);
    const next = at >= 0 ? (order[at + 1] ?? order[at - 1] ?? null) : null;
    setExcluded((prev) => new Set(prev).add(id));
    setRemoved((prev) => new Set(prev).add(id));
    setSelectedId(next);
  }, [selectedId, visibleOrder]);

  const undoRemove = useCallback((id) => {
    setRemoved((prev) => { const n = new Set(prev); n.delete(id); return n; });
    setExcluded((prev) => { const n = new Set(prev); n.delete(id); return n; });
    setSelectedId(id);
  }, []);

  useDeleteKey({ active: selectedId != null, onDelete: removeSelected, onEscape: () => setSelectedId(null) });

  /* 항목 줄 밖을 누르면 고른 것을 푼다 — 고른 채로 남아 있으면 다른 곳에서 누른 Delete가 엉뚱하게 줄을 뺀다. */
  useEffect(() => {
    if (selectedId == null) return undefined;
    const onDown = (e) => {
      if (!(e.target instanceof Element) || !e.target.closest('[data-plan-item-id]')
        || !rootRef.current?.contains(e.target)) setSelectedId(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [selectedId]);

  /**
   * 조각만 다시 만든다. 판단은 서버가 그대로 두고, 표식이 가리키는 항목만 뺀다.
   *
   * 전략 영역은 로딩으로 덮지 않는다 — 판단이 안 바뀐다는 것을 화면이 보여주는 편이,
   * 안 바뀐다고 글로 적는 것보다 낫다.
   */
  const regenerate = useCallback(async (note) => {
    if (!proposalId || regenerating) return;
    setRegenerating(true);
    setError(null);
    try {
      const next = await planAPI.regenerateItems(proposalId);
      setRegenerated(next);
      // 제외 체크는 이번 조각 목록에만 의미가 있다. 새 조각에 옛 id를 들고 있으면
      // 엉뚱한 항목이 빠진 채 확정된다.
      setExcluded(new Set());
      setRemoved(new Set());
      setSelectedId(null);
      setMinutesEdits(new Map());
      setPreview(null);
      if (note) setToast(note);
    } catch (err) {
      setError(err.message || '실행 방법을 다시 만들지 못했습니다.');
    } finally {
      setRegenerating(false);
    }
  }, [proposalId, regenerating]);

  /**
   * 같은 주제의 항목을 화면에서 뺀다/되돌린다. 체크를 푸는 것과 같은 동작이다 — 확정할 때 제외 목록으로만 간다.
   */
  const setTopicExcluded = useCallback((ids, on) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => { if (on) next.add(id); else next.delete(id); });
      return next;
    });
  }, []);
  const idsForTopic = useCallback((topicId, item) => {
    const all = current?.proposal?.items ?? [];
    const same = topicId == null ? [] : all.filter((i) => (topicIdOf ? topicIdOf(i) : i.topicId) === topicId)
      .map((i) => i.proposalItemId);
    return same.length > 0 ? same : [item.proposalItemId];
  }, [current, topicIdOf]);

  /**
   * 「이번만 빼기」.
   *
   * (2026-11-28) 예전에는 그 주제를 제외 목록에 넣고 모델로 초안 전체를 다시 만들었다. 그동안 확정이 막히고, 실패하면
   * 확정이 잠겼다. 이제 화면에서 바로 뺀다(체크 해제와 같다) — 모델 호출도, 확정 잠금도 없다. 전체를 다시 만들고
   * 싶으면 ⋯ 안의 [초안 다시 만들기]를 쓴다.
   */
  const skipThisTime = useCallback((topicId, item) => {
    const ids = idsForTopic(topicId, item);
    setTopicExcluded(ids, true);
    setToast({
      message: `「${item.title}」은(는) 이번 계획에서 뺐어요.`,
      undo: () => setTopicExcluded(ids, false),
    });
  }, [idsForTopic, setTopicExcluded]);

  /**
   * 「이미 알아요」. 표식을 저장하고(다음 계획부터도 건너뛴다) 이 초안에서는 화면에서 바로 뺀다.
   *
   * (2026-11-28) 예전에는 표식 저장 뒤 초안 전체를 다시 만들고, 다시 만들기가 실패하면 확정을 잠갔다. 이제 다시 만들지
   * 않는다 — 같은 주제 항목을 체크 해제할 뿐이라 옛 내용이 확정에 섞일 일이 없다.
   */
  const markKnown = useCallback(async (topicId, item) => {
    if (topicId == null) return;
    try {
      await topicAPI.updateUserMark(topicId, 'KNOWN');
    } catch (err) {
      setError(err.message || '표시를 저장하지 못했습니다.');
      return;
    }
    const ids = item ? idsForTopic(topicId, item) : [];
    setTopicExcluded(ids, true);
    setToast({
      message: '다음 계획부터도 이 내용은 건너뛸게요',
      undo: async () => {
        setTopicExcluded(ids, false);
        try { await topicAPI.updateUserMark(topicId, null); } catch (err) {
          setError(err.message || '표시를 지우지 못했습니다.');
        }
      },
    });
  }, [idsForTopic, setTopicExcluded]);

  /*
   * 계획 기간 안에 못 넣은 항목 묶음. 긴 계획(8일 이상)은 첫 7일만 미리 계산하고 나머지는 해당 주에 배치하므로 묶음을 띄우지
   * 않는다 — 그 "못 넣음"은 아직 계산하지 않은 것이다.
   */
  const itemById = useMemo(() => new Map(items.map((i) => [i.proposalItemId, i])), [items]);
  const trayItems = useMemo(() => (preview?.unplacedItems ?? [])
    .filter((u) => itemById.has(u.proposalItemId))
    .map((u) => {
      const item = itemById.get(u.proposalItemId);
      const pin = pins.get(u.proposalItemId);
      const status = excluded.has(u.proposalItemId) ? 'excluded'
        : pin ? 'placed' : deferred.has(u.proposalItemId) ? 'deferred' : 'open';
      return {
        id: u.proposalItemId,
        title: item.title ?? u.title,
        minutes: u.expectedMinutes ?? minutesOf(item),
        reason: u.reason,
        nextSlot: u.nextSlotStartAt ? { start: u.nextSlotStartAt, end: u.nextSlotEndAt } : null,
        fit: u.fitMinutes && u.fitStartAt ? { minutes: u.fitMinutes, start: u.fitStartAt } : null,
        status,
        placedLabel: pin ? `${formatSlot(pin.start, pin.end)}에 넣었어요${pin.minutes ? ` (${pin.minutes}분으로 줄임)` : ''}` : null,
      };
    }), [preview, itemById, pins, excluded, deferred, minutesOf]);

  const placeUnplaced = useCallback((id, slot) => {
    const item = itemById.get(id);
    if (!item) return;
    if (slot.minutes) editMinutes(item, slot.minutes);
    setPins((prev) => new Map(prev).set(id, { start: slot.start, end: slot.end, minutes: slot.minutes ?? null }));
    setDeferred((prev) => { const next = new Set(prev); next.delete(id); return next; });
  }, [itemById, editMinutes]);

  const undoUnplaced = useCallback((id) => {
    const pin = pins.get(id);
    const item = itemById.get(id);
    if (pin?.minutes && item) editMinutes(item, item.expectedMinutes); // 줄인 길이도 되돌린다
    setPins((prev) => { const next = new Map(prev); next.delete(id); return next; });
    setDeferred((prev) => { const next = new Set(prev); next.delete(id); return next; });
    if (excluded.has(id)) toggleItem(id);
  }, [pins, itemById, editMinutes, excluded, toggleItem]);

  const handleConfirm = async () => {
    if (!draft || confirming || allExcluded || confirmBlockedReason) return;
    setConfirming(true);
    setError(null);
    try {
      // 미리보기에서 승인한 시각을 그대로 싣는다. 배치되지 않은 항목은 원본(미배치) 그대로다.
      /*
       * 시간을 고친 항목은 미리보기의 시각을 싣지 않는다 — 그 시각은 고치기 전 길이로 잡은 것이라 그대로 확정하면
       * 끝 시각이 어긋난다. 고친 분량만 보내고, 시각은 확정 뒤 배치가 정한다.
       */
      // 못 넣은 항목을 직접 놓은 시각(pins)은 줄인 길이와 함께 그대로 싣는다 — 그 시각은 줄인 길이로 잡은 것이다.
      const editedItems = selectedItems.flatMap((i) => {
        const id = i.proposalItemId;
        const pin = pins.get(id);
        const minutes = minutesEdits.get(id);
        if (pin) {
          return [{
            proposalItemId: id, placementType: 'TIME_FIXED', scheduledDate: pin.start.slice(0, 10),
            scheduledStartAt: pin.start, scheduledEndAt: pin.end, ...(minutes != null ? { expectedMinutes: minutes } : {}),
          }];
        }
        if (minutes != null) return [{ proposalItemId: id, expectedMinutes: minutes }];
        return placementsToEditedItems([i], placedById);
      });
      const plan = await planAPI.confirm(proposalId, {
        excludedItemIds: [...excluded],
        ...(addedItems.length > 0 ? { addedItems } : {}),
        editedItems: editedItems.length > 0 ? editedItems : null,
        title: title.trim() || current.suggestedTitle,
        goalSummary: current.goalSummary,
      });
      onConfirmed?.(plan);
    } catch (err) {
      /*
       * 미리보기 이후 일정이 바뀌어 겹치는 항목이 있으면 서버가 전체를 거절한다(E409_016).
       * 시각을 다시 계산해 보여주고 사용자가 다시 확정하게 한다 — 겹친 항목만 빼고 조용히
       * 확정하지 않는다. 선택·제목·제외는 그대로 둔다.
       */
      if (err.code === 'E409_016' && schedulePreviewAPI?.recompute) {
        setError('미리보기 이후 일정이 바뀌어 겹치는 항목이 있어요. 시각을 다시 계산했으니 확인하고 다시 확정해 주세요.');
        const ticket = previewRequest.current + 1;
        previewRequest.current = ticket;
        try {
          const solving = Promise.resolve(schedulePreviewAPI.recompute(proposalId, {}));
          // 같은 제안을 보는 다른 쪽(셸의 초안)도 새 결과를 받게 나눠 쓰는 자리를 갈아 끼운다.
          replacePreview(proposalId, previewKey, solving);
          const recomputed = await solving;
          if (previewRequest.current === ticket) setPreview(recomputed ?? null);
        } catch {
          if (previewRequest.current === ticket) setPreviewNote('정확한 시각 미리보기를 다시 계산하지 못했어요.');
        }
      } else {
        setError(err.message || '확정하지 못했습니다.');
      }
      setConfirming(false);
    }
  };

  /** 지시에 쓴 자료 이름이 여럿에 해당해 사용자가 골라야 하는가. 그동안은 자료 패널을 위쪽에 둔다. */
  const materialAsk = (current?.materialSelection?.ambiguities ?? []).length > 0;
  /*
   * 접어 둔 설명 안에 "확인이 필요한 사실"이 있으면 요약에 한 줄로 알린다. 내용은 서버 판정 그대로이고, 여기서는
   * 있다는 것만 말한다 — 자세한 것은 [이유 보기]로 연다. (빠진 프로젝트는 요약(PlanDraftOverview)이 따로 알린다.)
   */
  const whyAlerts = [];
  if ((current?.scopeReport?.issues ?? []).length > 0) whyAlerts.push('말한 범위 중 계획에 담기지 않은 것이 있어요');
  const timeCondition = current?.scopeReport?.timeCondition;
  if (timeCondition && timeCondition.status !== 'ADOPTED') whyAlerts.push('말한 시간을 그대로 쓰지 못했어요');
  if (current?.materialSelection?.insufficientEvidence) whyAlerts.push('자료가 충분하지 않다고 봤어요');
  /*
   * 서버가 "사용자의 뜻을 다 담지 못했을 수 있다"고 알린 것(scopeReport.intentWarnings). 앞선 발언을 보지 못했거나, 상담에서
   * 정리한 범위를 읽지 못했거나, 계획 기간의 일부에만 해당하는 합의가 실렸을 때다. 문장은 서버가 쓴 것을 그대로 보인다 —
   * 화면이 사유를 지어내지 않는다. 예전 서버의 초안에는 이 필드가 없고, 그때는 아무것도 그리지 않는다.
   */
  const intentWarnings = (current?.scopeReport?.intentWarnings ?? []).filter((w) => w && w.message);
  const checkCount = whyAlerts.length + intentWarnings.length;

  if (!draft) return null;

  if (noAvailableTime) {
    return (
      <div className="plan-draft plan-draft-empty">
        <p className="plan-summary-line">
          {current.intensity ? `강도 ${PLAN_INTENSITY_LABEL[current.intensity] ?? current.intensity} · ` : ''}기간 {formatDateKo(current.startDate)} ~ {formatDateKo(current.endDate)}
        </p>
        <p>현재 추정으로는 이 기간에 배치할 수 있는 시간이 없어요. 항목을 억지로 만들지 않았어요.</p>
        {current.availabilityConfidenceSummary && <p className="hint">{current.availabilityConfidenceSummary}</p>}
        <p className="hint">남는 시간을 고치거나 기간·강도를 다시 고르면 다시 만들 수 있어요.</p>
        <div className="plan-draft-actions">
          {onDiscard && <Button variant="default" type="button" onClick={onDiscard}>기간·강도 다시 고르기</Button>}
          {onOpenSchedule && (
            <Button type="button" onClick={onOpenSchedule}>일정에서 남는 시간 확인</Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="plan-draft" ref={rootRef}>
      <div className="plan-draft-head">
        {/* 이름은 제목 자리에서 바로 고친다 — 따로 입력칸 한 줄을 두지 않는다. */}
        <label className="plan-title-inline">
          <TextInput type="text" aria-label="계획 이름" title="눌러서 이름 고치기" value={title}
            onChange={(e) => setTitle(e.target.value)} />
          <Pencil size={14} aria-hidden="true" />
        </label>
        <p className="plan-summary-line">
          {/* (2026-11-29) 예전에는 "집중 계획"처럼 강도 이름 뒤에 "계획"을 붙였다. 새 이름("많이 계획")에는 어울리지 않는다. */}
          <strong>강도 {PLAN_INTENSITY_LABEL[current.intensity] ?? ''}</strong>
          {' · '}기간 {formatDateKo(current.startDate)} ~ {formatDateKo(current.endDate)}
        </p>
        {/* 비어 있는 시간과 이번 초안이 쓰는 시간. "세우기 전" 화면을 여기에 흡수했다(FreeTimeBars 머리말). */}
        <FreeTimeBars preview={effectivePreview} excluded={excluded} />
        <PlanDraftOverview
          draft={current}
          selectedCount={selectedItems.length}
          selectedMinutes={selectedMinutes}
          stale={stale || current?.freshness?.state === 'STALE'}
          staleReasons={staleReasons.length > 0 ? staleReasons : (current?.freshness?.reasons ?? [])}
          regenerating={remaking}
          stageLabel={remakeStageLabel}
          onRemake={onRemake}
          outcome={outcome}
          conflictChoice={conflictChoice}
          onChooseConflict={chooseConflict}
          scheduleLookupFailed={previewFailed}
          onRetrySchedule={() => { setPreviewFailed(false); setPreviewReload((v) => v + 1); }}
          onAnswerQuestion={onAnswerQuestion}
          /* 확정은 아래에 붙어 있는 확정 바 하나로 한다 — 같은 동작을 위아래에 다른 이름으로 두지 않는다. */
          onContinueConsult={onContinueConsult}
          onShowWhy={showWhy}
        />
        {/* 한 계획에 다 담지 못했다는 사실은 요약에 남긴다. 남는 시간의 추정 근거는 설명이라 아래로 보낸다. */}
        <PlanSummary cappedByItemLimit={current.targetCappedByItemLimit} uncoveredMinutes={current.uncoveredMinutes} />
        {/*
          (2026-11-28) 예전에는 확인이 필요한 사실(whyAlerts·intentWarnings)을 「확인 필요」 배지 줄로 여기 띄웠다. 이제
          「왜 이렇게 짰나요?」 머리에 개수만 붙이고, 내용은 그 안에서 본다.
        */}
        {/*
          아직 분석이 끝나지 않은 자료. 이 초안은 그 내용을 보지 못했다 — 계획을 막지 않고 짧게 말한다.
          분석이 끝나도 이 초안을 자동으로 다시 쓰지 않는다. 다시 만들기는 사용자의 선택이다.
        */}
        {(current.pendingMaterials ?? []).length > 0 && (
          <p className="plan-pending-materials hint">
            아직 반영되지 않은 자료 {current.pendingMaterials.length}개
            {' · '}
            {current.pendingMaterials.slice(0, 3).map((m) => m.filename).join(', ')}
            {current.pendingMaterials.length > 3 ? ' 외' : ''}
            {' — 분석이 끝난 뒤 다시 만들면 반영돼요.'}
          </p>
        )}
        {/* 지시에 쓴 자료 이름이 여럿에 해당하면 사용자가 골라야 한다 — 답이 필요한 동안에는 접어 두지 않는다. */}
        {materialAsk && (
          <PlanMaterialSelection selection={current.materialSelection}
            onChooseRequestedMaterial={onChooseRequestedMaterial} busy={busy || regenerating} />
        )}
        {current.previousDraft && (current.previousDraft.changes ?? []).length > 0 && (
          <p className="hint plan-generation-line">
            이전 초안 이후 달라진 것: {current.previousDraft.changes.join(', ')}
          </p>
        )}
      </div>

      {(current.scenarioChanges ?? []).length > 0 && (
        <section className="plan-scope-report" aria-label="이 계획이 기대는 변경">
          <p className="plan-scope-head"><span className="plan-strategy-label">이 계획이 기대는 변경</span></p>
          <p className="hint">아직 적용 전이에요. 확정하면 이 변경이 계획과 함께 적용돼요. 상담에서 이 변경을 빼면 계획을 다시 만들어야 해요.</p>
          <ul className="plan-scope-list">
            {current.scenarioChanges.map((c) => <li key={c} className="plan-scope-item">{c}</li>)}
          </ul>
        </section>
      )}

      {toast && (
        <p className="plan-toast" role="status">
          {toast.message}
          {toast.undo && (
            <Button variant="default" size="xs" type="button"
              onClick={() => { const undo = toast.undo; setToast(null); undo(); }}>
              되돌리기
            </Button>
          )}
        </p>
      )}

      {reviewNote && <p className="hint plan-review-note" role="status">{reviewNote}</p>}

      {previewNote && <p className="hint">{previewNote}</p>}
      {preview && longPlan && (
        <p className="hint">
          정확한 시각은 처음 7일({formatDateKo(preview.horizonStart)} ~ {formatDateKo(preview.horizonEnd)})만 미리 계산했어요.
          이번 주 이후 항목은 해당 주가 가까워지면 배치됩니다.
        </p>
      )}

      {!longPlan && trayItems.length > 0 && (
        <UnplacedTray
          items={trayItems}
          defaultDate={current?.endDate}
          onPlace={placeUnplaced}
          onExclude={(id) => toggleItem(id)}
          onDefer={(id) => setDeferred((prev) => new Set(prev).add(id))}
          onUndo={undoUnplaced}
        />
      )}

      {effectivePreview && (effectivePreview.placedItems ?? []).length > 0 && (
        <div className="plan-group plan-week-toggle">
          <div className="plan-group-head">
            <button type="button" className="plan-group-toggle" onClick={() => setWeekOpen((v) => !v)}
              aria-expanded={weekOpen}>
              {weekOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span className="plan-group-title">주간 블록으로 보기</span>
            </button>
          </div>
          {weekOpen && <PlanWeekPreview preview={effectivePreview} items={items} excluded={excluded} />}
        </div>
      )}

      {addedItems.length > 0 && (
        <div className="plan-group plan-group-added">
          <div className="plan-group-head">
            <span className="plan-group-title">일정표에서 직접 더한 항목 {addedItems.length}개</span>
          </div>
          <ul className="plan-group-items">
            {addedItems.map((a) => (
              <li key={`${a.scheduledStartAt}-${a.title}`} className="plan-item">
                <div className="plan-item-row">
                  <span className="plan-item-tag">직접</span>
                  <span className="plan-item-title">{a.title}</span>
                  <span className="plan-item-brief">
                    {formatEstimate(a.expectedMinutes)} · <Clock3 size={12} />
                    {formatSpan(a.scheduledStartAt, a.scheduledEndAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <p className="hint">확정하면 이 초안과 함께 들어가요. 빼거나 옮기려면 일정표에서 고쳐 주세요.</p>
        </div>
      )}

      {adjustments.length > 0 && (
        <div className="plan-group plan-group-adjustments">
          <div className="plan-group-head">
            <span className="plan-group-title">이미 있던 항목의 변경 {adjustments.length}개</span>
          </div>
          <ul className="plan-group-items">
            {adjustments.map((item) => (removed.has(item.proposalItemId) && excluded.has(item.proposalItemId) ? (
              <RemovedRow key={item.proposalItemId} title={item.beforeTitle ?? item.title}
                onUndo={() => undoRemove(item.proposalItemId)} />
            ) : (
              <li key={item.proposalItemId} data-plan-item-id={item.proposalItemId}
                className={`plan-item${selectedId === item.proposalItemId ? ' is-selected' : ''}`}
                onMouseDown={() => setSelectedId(item.proposalItemId)}>
                <label>
                  <Checkbox size="xs" checked={!excluded.has(item.proposalItemId)}
                    onChange={() => toggleItem(item.proposalItemId)} />
                  <span className="plan-item-title">{item.beforeTitle ?? item.title}</span>
                  <span className="plan-item-meta">
                    {[
                      EXISTING_ACTION_LABEL[item.operation] ?? item.operation,
                      item.operation === 'REDUCE' && item.expectedMinutes
                        ? `${item.beforeExpectedMinutes ?? '?'}분 → ${item.expectedMinutes}분` : null,
                      item.operation === 'MOVE' && item.targetDate
                        ? `${item.beforeScheduledDate ? formatDateKo(item.beforeScheduledDate) : '날짜 미정'} → ${formatDateKo(item.targetDate)}` : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </label>
                {item.reason && <p className="plan-item-reason">{item.reason}</p>}
              </li>
            )))}
          </ul>
          <p className="hint">체크를 풀면 그 변경만 빠지고 기존 항목은 그대로 남아요.</p>
        </div>
      )}

      {groups.map((group) => (
        <PlanDraftGroup
          key={group.key}
          group={group}
          excluded={excluded}
          removed={removed}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onUndoRemove={undoRemove}
          collapsed={collapsed.has(group.key)}
          placedById={placedById}
          unplacedById={unplacedById}
          previewLoaded={preview != null}
          treatmentByTopic={treatmentByTopic}
          classAtByCourse={classAtByCourse}
          onMarkKnown={markKnown}
          topicIdOf={topicIdOf}
          minutesOf={minutesOf}
          minutesEdits={minutesEdits}
          minutesOpen={minutesOpen}
          onToggleMinutes={(id) => setMinutesOpen((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })}
          onEditMinutes={editMinutes}
          volumeFactOf={volumeFactOf}
          afterLabelOf={afterLabelOf}
          onKeepVolume={keepVolume}
          onSkipThisTime={skipThisTime}
          detailOpen={detailOpen}
          onToggleDetail={(proposalItemId) => setDetailOpen((prev) => {
            const next = new Set(prev);
            if (next.has(proposalItemId)) next.delete(proposalItemId);
            else next.add(proposalItemId);
            return next;
          })}
          busy={regenerating || busy}
          provenance={provenance}
          provenanceLoading={provenanceLoading}
          provenanceError={provenanceError}
          onReloadProvenance={reloadProvenance}
          evidenceByItem={evidenceByItem}
          onOpenSource={onOpenSource}
          projectTitles={projectTitles}
          onToggleCollapse={() => setCollapsed((prev) => {
            const next = new Set(prev);
            if (next.has(group.key)) next.delete(group.key);
            else next.add(group.key);
            return next;
          })}
          onToggleItem={toggleItem}
          onToggleGroup={() => setExcluded((prev) => {
            const next = new Set(prev);
            const ids = group.items.map((i) => i.proposalItemId);
            const allOn = ids.every((id) => !next.has(id));
            ids.forEach((id) => { if (allOn) next.add(id); else next.delete(id); });
            return next;
          })}
        />
      ))}

      {/*
        왜 이렇게 짰는지는 항목 다음에 온다. 먼저 읽히는 것은 "무엇을 하나"이고, "왜"는 의심스러울 때 찾는 것이다.
        안에서는 말한 범위 → 판단 → 고른 자료 → 참고한 정보 순서를 지킨다: 말한 범위가 담겼는지가 판단보다 먼저고,
        준 정보와 내린 판단은 같은 것이 아니라 한 패널로 합치지 않는다.
      */}
      <section className="plan-group plan-why" ref={whyRef} aria-label="왜 이렇게 짰나요?">
        <div className="plan-group-head">
          <button type="button" className="plan-group-toggle" aria-expanded={whyOpen}
            onClick={() => setWhyOpen((v) => !v)}>
            {whyOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span className="plan-group-title">왜 이렇게 짰나요?</span>
          </button>
          {checkCount > 0 && <span className="plan-why-count">확인할 것 {checkCount}개</span>}
          <span className="plan-group-meta">판단 · 말한 범위 · 참고한 정보</span>
        </div>
        {whyOpen && (
          <div className="plan-why-body">
            {whyAlerts.length > 0 && (
              <ul className="plan-why-alerts" aria-label="확인할 것">
                {whyAlerts.map((a) => <li key={a} className="plan-overview-warn">{a}</li>)}
              </ul>
            )}
            {intentWarnings.length > 0 && (
              <ul className="plan-intent-warnings" aria-label="내 말이 다 반영됐는지 확인이 필요한 것">
                {intentWarnings.map((w) => (
                  <li key={`${w.code}-${w.message}`} className="plan-overview-warn">{w.message}</li>
                ))}
              </ul>
            )}
            <PlanOverviewDetails draft={current} projectTitles={projectTitles} />
            <PlanSummary confidence={previewFailed ? null : current.availabilityConfidenceSummary} />
            {/* 예전 서버가 이유를 보내면 그대로 보여준다. 새 서버는 예산을 직접 계산하므로 비어 있다. */}
            {current.targetMinutesReason && <p className="plan-draft-reason">{current.targetMinutesReason}</p>}
            <PlanScopeReport report={current.scopeReport} />
            <PlanStrategyPanel strategy={strategy} projectTitles={projectTitles} provenance={provenance}
              selection={current.materialSelection} items={items} />
            {!materialAsk && (
              <PlanMaterialSelection selection={current.materialSelection}
                onChooseRequestedMaterial={onChooseRequestedMaterial} busy={busy || regenerating} />
            )}
            <PlanProvenancePanel
              provenance={provenance}
              loading={provenanceLoading}
              error={provenanceError}
              onOpenSource={onOpenSource}
              onRetry={reloadProvenance}
            />
            {/*
              서버가 실제로 센 호출·읽기 횟수. 모델이 "다 읽었다"고 말하는 것과 다르다. 자료 선택을 생략하고 이전 근거를
              다시 읽었으면 그 사실도 말한다.
            */}
            {current.generation && (
              <p className="hint plan-generation-line">
                AI 호출 {current.generation.normalCalls}회
                {current.generation.recoveryCalls > 0 ? ` (다시 답하기 ${current.generation.recoveryCalls}회)` : ''}
                {' · 원문 읽기 '}{current.generation.retrievalRounds}회
                {current.generation.selectionReused ? ' · 이전 초안과 근거가 같아 자료 선택은 생략했어요' : ''}
              </p>
            )}
          </div>
        )}
      </section>

      {error && <p className="error-text">{error}</p>}

      {allExcluded && <p className="hint">항목을 하나도 안 고르면 확정할 게 없어요.</p>}
      {confirmBlockedReason && !allExcluded && <p className="hint">{confirmBlockedReason}</p>}

      {/*
        확정 바는 스크롤해도 아래에 붙어 있다 — 긴 초안에서 확정 버튼을 찾아 내려가지 않게, 그리고 체크를 풀 때
        합계가 어떻게 바뀌는지 바로 보이게. 가끔 쓰는 동작(버리기·실행 방법 다시 제안)은 ⋯ 안에 둔다.
      */}
      <div className="plan-draft-actions plan-confirm-bar">
        <span className="plan-confirm-total">{selectedItems.length}개 · {formatMinutes(selectedMinutes)}</span>
        {(onDiscard || strategy || onRemake) && (
          <span className="plan-more">
            <Button variant="default" size="xs" type="button" aria-label="다른 동작" aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}>
              <MoreHorizontal size={16} />
            </Button>
            {moreOpen && (
              <span className="plan-more-menu">
                {strategy && (
                  <Button variant="default" size="xs" type="button" disabled={regenerating}
                    onClick={() => { setMoreOpen(false); regenerate({ message: '판단은 그대로 두고 실행 방법만 다시 만들었어요' }); }}>
                    {regenerating ? '다시 만드는 중…' : '실행 방법 다시 제안'}
                  </Button>
                )}
                {/* (2026-11-28) 「이번만 빼기」가 더는 초안을 다시 만들지 않으므로, 전체를 다시 만드는 길은 여기 따로 둔다. */}
                {onRemake && (
                  <Button variant="default" size="xs" type="button" disabled={remaking || busy}
                    onClick={() => { setMoreOpen(false); onRemake(); }}>
                    {remaking ? '다시 만드는 중…' : '초안 다시 만들기'}
                  </Button>
                )}
                {onDiscard && (
                  <Button variant="default" size="xs" type="button"
                    onClick={() => { setMoreOpen(false); onDiscard(); }}>{discardLabel}</Button>
                )}
              </span>
            )}
          </span>
        )}
        <Button type="button"
          disabled={confirming || allExcluded || !!confirmBlockedReason || remaking}
          title={confirmBlockedReason ?? undefined} onClick={handleConfirm}>
          {confirming ? '확정하는 중…' : '계획 확정'}
        </Button>
      </div>
    </div>
  );
}

/**
 * 요약 아래의 보조 설명. 실제 제안량·예산·포함 프로젝트는 PlanDraftOverview가 말한다.
 *
 * 예전의 목표 대비 게이지는 없앴다 — 예산은 상한이지 채울 양이 아니라서, 막대로 그리면 덜 채운 만큼이
 * 모자란 것처럼 보인다.
 */
function PlanSummary({ confidence, cappedByItemLimit, uncoveredMinutes }) {
  const lowConfidence = confidence != null && confidence.includes('기본 시간대');
  if (!cappedByItemLimit && !confidence) return null;
  return (
    <div className="plan-summary">
      {/*
        한 번에 담을 수 있는 최대(항목 30개 × 120분)를 넘어 예산이 깎인 경우. 잘못된 것이 아니라
        "이 기간을 한 계획에 다 담지는 못한다"는 사실이라 그대로 말한다.
      */}
      {cappedByItemLimit && (
        <p className="plan-summary-line plan-summary-capped">
          이 기간의 남는 시간을 한 계획에 다 담지는 못했어요
          {uncoveredMinutes ? <> · 약 {formatMinutes(uncoveredMinutes)}이 남아요</> : null}.
          주 단위로 나눠 만들면 더 담을 수 있어요.
        </p>
      )}
      {confidence && (
        <p className={`hint${lowConfidence ? ' plan-summary-low' : ''}`}>
          {lowConfidence ? '남는 시간은 ' : ''}{confidence}
          {lowConfidence ? '이에요. 확정 사실이 아니라 추정이라 미리보기에서 고칠 수 있어요.' : ''}
        </p>
      )}
    </div>
  );
}

function PlanDraftGroup({
  group, excluded, collapsed, placedById, unplacedById, previewLoaded, onToggleCollapse, onToggleItem, onToggleGroup,
  treatmentByTopic, classAtByCourse, onMarkKnown, busy, provenance, provenanceLoading, provenanceError,
  onReloadProvenance, evidenceByItem, onOpenSource, projectTitles,
  onSkipThisTime = null, detailAll = false, detailOpen = new Set(), onToggleDetail = null, topicIdOf = null,
  minutesOf = (item) => item.expectedMinutes || 0, minutesEdits = new Map(), minutesOpen = new Set(),
  onToggleMinutes = null, onEditMinutes = null, volumeFactOf = null, onKeepVolume = null, afterLabelOf = null,
  removed = new Set(), selectedId = null, onSelect = null, onUndoRemove = null,
}) {
  const groupMinutes = group.items
    .filter((item) => !excluded.has(item.proposalItemId))
    .reduce((sum, item) => sum + minutesOf(item), 0);
  const allOn = group.items.every((item) => !excluded.has(item.proposalItemId));
  /*
   * 항목은 한 줄로 접혀 있다 — 목록은 훑어보는 화면이고, 목표·할 일·근거는 하나가 궁금할 때 그 하나만 연다.
   * 줄에는 고르는 데 필요한 것(제목·꼭·시간·시각)만 둔다. 펼침은 설명을 여는 동작일 뿐 선택을 바꾸지 않는다.
   */
  const [openRows, setOpenRows] = useState(() => new Set());
  const toggleRow = (id) => setOpenRows((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div className="plan-group">
      <div className="plan-group-head">
        <button type="button" className="plan-group-toggle" onClick={onToggleCollapse}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
          <span className="plan-group-title">{group.title}</span>
        </button>
        <span className="plan-group-meta">
          {formatMinutes(groupMinutes)} · {group.items.length}개
        </span>
        <Checkbox size="xs" checked={allOn} onChange={onToggleGroup}
          aria-label={`${group.title} 전체 선택`} />
      </div>

      {!collapsed && (
        <ul className="plan-group-items">
          {group.items.map((item) => {
            const topicId = topicIdOf ? topicIdOf(item) : item.topicId;
            const id = item.proposalItemId;
            const open = openRows.has(id);
            const placed = placedById.get(id);
            const unplaced = unplacedById.get(id);
            const later = !placed && !unplaced && previewLoaded && item.placementType === 'UNSCHEDULED';
            const canKnown = topicId != null && Boolean(onMarkKnown);
            const canSkip = Boolean(onSkipThisTime) && !excluded.has(id);
            /*
              날짜는 targetDate가 아니라 placementType으로 판단한다. 제안의 targetDate는 서버가
              요청 기간의 시작일로 강제하는 값이라 미배치 항목에도 값이 들어 있다.
            */
            let when = null;
            if (placed) {
              const after = afterLabelOf ? afterLabelOf(item) : null;
              when = after ? `${after} · ${formatSpan(placed.scheduledStartAt, placed.scheduledEndAt)}` : formatSpan(placed.scheduledStartAt, placed.scheduledEndAt);
            }
            else if (unplaced) when = '배치 안 됨';
            else if (later) when = '이번 주 이후';
            else if (item.placementType !== 'UNSCHEDULED' && item.targetDate) when = formatDateKo(item.targetDate);
            const volume = volumeFactOf && !excluded.has(id) ? volumeFactOf(item) : null;
            if (removed.has(id) && excluded.has(id)) {
              return <RemovedRow key={id} title={item.title} onUndo={() => onUndoRemove?.(id)} />;
            }
            const selected = selectedId === id;
            return (
            <li key={id} data-plan-item-id={id}
              className={`plan-item${open ? ' is-open' : ''}${selected ? ' is-selected' : ''}`}>
              <div className="plan-item-row" onMouseDown={() => onSelect?.(id)}>
                <Checkbox size="xs"
                  aria-label={item.title}
                  checked={!excluded.has(id)}
                  onChange={() => onToggleItem(id)}
                />
                <button type="button" className="plan-item-toggle" aria-expanded={open} onClick={() => toggleRow(id)}>
                  <span className="plan-item-title">{item.title}</span>
                  {item.priority === 'MUST' && <span className="plan-item-tag plan-item-must">꼭</span>}
                  <span className={`plan-item-brief${unplaced ? ' is-unplaced' : ''}`}>
                    {[formatEstimate(minutesOf(item)), minutesEdits.has(id) ? '직접 고침' : null].filter(Boolean).join(' · ')}
                    {when && (
                      <>
                        {' · '}
                        {placed && <Clock3 size={12} />}
                        {when}
                      </>
                    )}
                  </span>
                  {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {selected && <span className="plan-item-delete-hint" aria-hidden="true"><kbd>Delete</kbd> 빼기</span>}
              </div>

              {/* 분량이 그 자리의 평소 크기보다 크면 항목 바로 아래에 사실 → 제안 → (가끔) 관점. 펼치지 않아도 보인다. */}
              {volume && (
                <VolumeFactCard fact={volume} itemTitle={item.title}
                  onAccept={() => onEditMinutes?.(item, volume.suggestedMinutes)}
                  onKeep={() => onKeepVolume?.(item)} />
              )}

              {open && (
              <div className="plan-item-body">
              {item.doneCriteria && (
                <p className="plan-item-done">
                  <span className="plan-item-done-label">완료 기준</span>
                  {item.doneCriteria}
                  {/*
                    서버가 채운 문장은 항목 제목에서 기계적으로 뽑은 것이라 덜 구체적이다.
                    그 사실을 숨기면 사용자는 왜 어떤 조각만 밋밋한지 알 수 없다.
                  */}
                  {item.doneCriteriaSource === 'DEFAULT' && <span className="plan-item-tag">기본</span>}
                </p>
              )}

              <p className="plan-item-meta plan-item-meta-line">
                {/*
                  취급과 우선순위는 다른 축이다 — "꼭 하기 · 핵심만 보기"가 성립한다.
                  한쪽으로 합치면 "중요한데 짧게 본다"를 말할 수 없다. 마감은 출처와 함께 아래에 따로 적는다.
                  시간과 시각은 줄에 이미 있어 여기서 되풀이하지 않는다.
                */}
                {[
                  PRIORITY_LABEL[item.priority],
                  treatmentByTopic?.get(item.topicId) != null
                    ? TREATMENT_LABEL[treatmentByTopic.get(item.topicId)]
                    : null,
                  ACTION_TYPE_LABEL[item.actionType],
                ].filter(Boolean).join(' · ')}
              </p>

              {minutesOpen.has(id) && onEditMinutes && (
                <p className="plan-item-minutes">
                  <label>
                    예상 시간(분)
                    <TextInput type="number" min={5} max={600} step={5}
                      aria-label={`${item.title} 예상 시간(분)`}
                      defaultValue={minutesOf(item)}
                      onChange={(e) => onEditMinutes(item, e.target.value)} />
                  </label>
                  {minutesEdits.has(id) && (
                    <span className="hint">시간을 바꿔서 정확한 시각은 확정한 뒤 다시 잡혀요.</span>
                  )}
                </p>
              )}

              <ItemFacts
                item={item}
                evidence={evidenceByItem?.get(id)}
                provenance={provenance}
                projectTitles={projectTitles}
                classAt={classAtByCourse?.get(item.courseId)}
                onMaterialOpenError={onReloadProvenance}
              />

              <PlacementNote unplaced={unplaced} later={later} />

              <span className="plan-item-actions">
                {/*
                  빼는 길은 둘이고 무게가 다르다. 「이번만 빼기」는 이 초안에서만 뺀다(체크 해제와 같다).
                  「이미 알아요」는 표식을 저장해 다음 계획에서도 건너뛴다.
                  (2026-11-28) 예전에는 [빼기]를 누른 뒤 둘 중 하나를 다시 고르게 했다. 이제 [이번만 빼기]가 기본으로
                  바로 보이고, 「이미 알아요」는 옆의 보조 동작이다.
                */}
                {canSkip && (
                  <Button variant="default" size="xs" type="button"
                    onClick={() => onSkipThisTime(topicId, item)}>
                    이번만 빼기
                  </Button>
                )}
                {canKnown && (
                  <Button variant="subtle" size="xs" type="button" className="plan-item-known" disabled={busy}
                    onClick={() => onMarkKnown(topicId, item)}>
                    이미 알아요
                  </Button>
                )}
                {onEditMinutes && onToggleMinutes && (
                  <Button variant="default" size="xs" type="button" disabled={busy}
                    aria-expanded={minutesOpen.has(id)}
                    onClick={() => onToggleMinutes(id)}>
                    시간 고치기
                  </Button>
                )}
                {/* 항목 하나만 자세히. 전체 전환과 독립이고, 선택·시간·마감은 그대로다. */}
                {onToggleDetail && !detailAll && (
                  <Button variant="default" size="xs" type="button" aria-expanded={detailOpen.has(id)}
                    onClick={() => onToggleDetail(id)}>
                    {detailOpen.has(id) ? '간단히' : '자세히'}
                  </Button>
                )}
              </span>
              <PlanItemDetail
                mode="draft"
                id={id}
                expanded={detailAll || detailOpen.has(id)}
              />

              {/*
                근거는 접어 둔다. 조각 목록은 훑어보는 화면이고, 근거는 하나가 의심스러울
                때 그 하나만 여는 것이다. 펼쳐 두면 목록을 훑을 수 없게 된다.
              */}
              {evidenceByItem?.has(id) && (
                <ItemEvidence
                  provenance={provenance}
                  item={evidenceByItem.get(id)}
                  onOpenSource={onOpenSource}
                  projectTitles={projectTitles}
                  onMaterialOpenError={onReloadProvenance}
                />
              )}
              {/*
                아직 불러오는 중이거나 못 불러온 것은 "근거 없음"이 아니다. 같은 자리에서
                상태를 말하고, 못 불러왔으면 다시 시도할 수 있게 한다.
              */}
              {!evidenceByItem?.has(id) && provenanceLoading && (
                <p className="plan-evidence plan-evidence-pending hint">근거를 불러오는 중…</p>
              )}
              {!evidenceByItem?.has(id) && !provenanceLoading && provenanceError && (
                <p className="plan-evidence plan-evidence-pending error-text">
                  근거를 불러오지 못했어요.
                  {' '}
                  <Button variant="default" size="xs" type="button" onClick={onReloadProvenance}>다시 시도</Button>
                </p>
              )}
              </div>
              )}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Delete로 뺀 줄이 있던 자리. 무엇을 뺐는지와 되돌리기만 둔다 — 되돌리면 같은 자리에 원래 줄이 다시 선다.
 */
function RemovedRow({ title, onUndo }) {
  return (
    <li className="plan-item plan-item-removed" role="status">
      <span className="plan-item-removed-text">「{title}」 뺐어요</span>
      <Button variant="default" size="xs" type="button" onClick={onUndo}>
        <RotateCcw size={12} /> 되돌리기
      </Button>
    </li>
  );
}

/**
 * 항목이 어디서 나왔고(출처 라벨), 자료의 어디를 보면 되고(위치 + 파일 열기), 왜 중요하고, 마감이 무엇인가.
 *
 * ★ 할 일(행동)과 완료 기준을 함께 보인다. 완료 기준이 있다고 행동을 숨기지 않는다.
 * ★ 시작 자료는 서버가 인용 근거로 찾은 첫 구간이다(startSource). PDF는 그 쪽으로 열고, 슬라이드·셀·구간은
 *   위치를 글로만 알린다 — 갈 수 없는 곳을 가는 것처럼 적지 않는다. 파일이 바뀌었으면 옛 쪽으로 열지 않는다.
 * ★ 「꼭 하기」는 이유와 함께 보인다. 이유 없는 「꼭」은 사용자가 빼도 되는지 판단할 수 없다.
 * ★ 마감은 출처와 함께 따로 적는다. AI가 잡은 목표 시각은 실제 마감이 아니다. 없으면 "마감 미확인"이다.
 * ★ (2026-12-08) 새 초안은 마감 대신 관계로 말한다 — "자료구조 시험(12/8 화 14:00) 전". 관계가 없으면 줄을 그리지 않는다
 *   (근거 없는 마감을 만들지 않기로 했으니 없는 것이 정상이다). 예전 초안(relations 필드 없음)은 예전처럼 마감을 적는다.
 */
function ItemFacts({ item, evidence, provenance, projectTitles, classAt, onMaterialOpenError }) {
  const originKey = evidence?.origin ?? item.evidence?.origin ?? item.origin;
  const origin = ITEM_ORIGIN_LABEL[originKey] ?? null;
  // 학습 목표와 그 근거(서버 판정). 목차 제목만 보고 추론한 목표는 그렇다고 적는다 — 교재 본문을 확인한 것처럼 읽히지 않게.
  const goal = item.learningGoal ?? null;
  const goalBasis = GOAL_BASIS_LABEL[item.learningGoalBasis] ?? null;
  const deadline = describeDeadline(item.deadlineAt, classAt, item.deadlineSource);
  const relations = Array.isArray(item.relations) ? item.relations : null;
  const relationText = relations ? relations.map(relationLine).filter(Boolean).join(' · ') : '';
  const relationBasis = relations && relations.length > 0 && relations.every((r) => r.basis === relations[0].basis)
    ? RELATION_BASIS_LABEL[relations[0].basis] ?? null
    : null;
  const must = item.priority === 'MUST';
  // 할 일은 완료 기준과 함께 보인다. 설명은 "행동 · 완료: 기준"으로 합쳐 저장돼 있어 꼬리만 뗀다.
  const action = actionOf(item.description, item.doneCriteria);
  const start = item.startSource ?? null;
  // selectionReason: 서버가 근거 기록(evidence)에서 읽어 붙인, 모델이 쓴 선정 이유. reason은 조정 카드(줄임·이동)의 이유다.
  const reason = item.priorityReason ?? item.selectionReason ?? item.reason ?? null;
  // 이 항목이 실제로 인용한 자료 중 지금 열 수 있는 첫 파일. 제목이 아니라 근거의 id로 찾는다.
  const material = evidence && provenance
    ? buildEvidenceSummary(provenance, evidence, projectTitles).materials
      .find((m) => m.materialId != null && m.openMode !== 'NONE')
    : null;

  return (
    <>
      {origin && (
        <p className="plan-item-origin">
          <span className="plan-item-tag">{origin}</span>
          {originKey === 'AI_PRACTICE' && <span className="view-dim"> 교재 문제가 아니에요</span>}
        </p>
      )}

      {goal && (
        <p className="plan-item-goal">
          <span className="plan-item-done-label">목표</span>
          <span>{goal}</span>
          {goalBasis && (
            <Badge component="span" color="gray" className="chip chip-status" title={GOAL_BASIS_TITLE[item.learningGoalBasis]}>{goalBasis}</Badge>
          )}
        </p>
      )}

      {action && (
        <p className="plan-item-action">
          <span className="plan-item-done-label">할 일</span>
          {action}
        </p>
      )}

      {start && (
        <p className="plan-item-source">
          <span className="plan-item-done-label">시작 자료</span>
          <span>{startSourceLine(start)}</span>
          {start.state === 'AVAILABLE' && (
            <MaterialFileLink
              materialId={start.materialId}
              filename={start.filename}
              contentType={start.contentType}
              page={start.page ?? undefined}
              onError={onMaterialOpenError}
            />
          )}
        </p>
      )}

      {!start && item.sourceLocator && (
        <p className="plan-item-source">
          <span className="plan-item-done-label">이 위치를 열어서 확인해 주세요</span>
          <span>{item.sourceLocator}</span>
          {material && (
            <MaterialFileLink
              materialId={material.materialId}
              filename={material.currentFilename ?? material.filename}
              contentType={material.contentType}
              onError={onMaterialOpenError}
            />
          )}
        </p>
      )}

      {must ? (
        <p className="plan-item-reason">
          <span className="plan-item-done-label">꼭 하는 이유</span>
          {reason ?? '이유가 기록되지 않았어요. 필요 없어 보이면 빼도 괜찮아요.'}
        </p>
      ) : (
        reason && <p className="plan-item-reason">{reason}</p>
      )}

      {relations ? (
        relationText && (
          <p className="plan-item-deadline">
            <span className="plan-item-done-label">관계</span>
            <span>{relationText}</span>
            {relationBasis && <span className="view-dim"> · {relationBasis}</span>}
          </p>
        )
      ) : (
        <p className="plan-item-deadline">
          <span className="plan-item-done-label">마감</span>
          {deadline ? `${deadline.when} · ${deadline.sourceLabel}` : '마감 미확인'}
        </p>
      )}
    </>
  );
}

/**
 * 배치되지 않은 항목의 이유. 정확한 시각과 "배치 안 됨"·"이번 주 이후" 표시는 항목 줄에 있고, 여기는 왜 그런지만 말한다 —
 * 배치 실패는 실패라고 말하고, 미리보기 범위(첫 7일) 밖은 임시 날짜를 진짜처럼 보여주지 않는다.
 */
function PlacementNote({ unplaced, later }) {
  if (unplaced) {
    return <p className="plan-item-time is-unplaced">{unplaced.reason || '이 기간에 들어갈 시간이 없어요'}</p>;
  }
  if (later) return <p className="plan-item-time is-later">해당 주가 가까워지면 배치돼요</p>;
  return null;
}

function formatSpan(startIso, endIso) {
  if (!startIso) return '';
  const start = new Date(startIso);
  const end = endIso ? new Date(endIso) : null;
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = `${start.getMonth() + 1}/${start.getDate()} ${WEEKDAY_KO[start.getDay()]}`;
  return end ? `${day} ${hhmm(start)}~${hhmm(end)}` : `${day} ${hhmm(start)}`;
}
