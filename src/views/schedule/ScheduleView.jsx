/**
 * 일정 = 앞으로 언제 무엇을 할지.
 *
 * 예전의 "계획" 탭과 "실행" 탭을 하나로 합친 자리다. 초안(계획)과 확정된 배치를 다른 탭으로
 * 나누면 "지금 보고 있는 게 적용된 것인지 아닌지"가 흐려진다 — 여기서는 같은 격자 위에서
 * 확정된 것과 적용 전 초안을 함께 보고, 초안만 점선으로 구분한다.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import WeekGrid from './WeekGrid.jsx';
import DraftRow from '../../components/DraftRow.jsx';
import UnplacedTray from '../../components/UnplacedTray.jsx';
import { trayHandlersOf, trayItemsOf } from '../../ai/unplacedDraft.js';
import ExecutionRow from '../../components/ExecutionRow.jsx';
import { adjustmentFor } from '../../ai/useProposalDraft.js';
import RoutineSection from './RoutineSection.jsx';
import CommitmentSection from './CommitmentSection.jsx';
import { commitmentAPI, executionItemAPI, planAPI, routineAPI } from '../../api/api.js';
import { formatDateShort, nowMinutes, shiftDate, toHHmm, todayString, weekDates, weekdayKo, weekOffsetOf } from '../../lib/datetime.js';
import ReplanSelectBar from './ReplanSelectBar.jsx';
import { formatDuration, freeTimeUntil, isOverdue } from './replanRange.js';
import {
  applyAllProposed, previewProblem, refreshBundle, registerGrid, setHover, toggleItem, useChangePreview,
} from '../../ai/changePreviewStore.js';

/** 재계획 기간 줄에 보여 주는 날 수(오늘 포함). */
const RANGE_DAYS = 14;

import { ActionIcon, Button } from '@mantine/core';
export default function ScheduleView({
  draft, onPatchCard, onToggleExclude, onOpenAi, refreshToken, projectTitles, projects, onItemDeleted,
  /**
   * 기간 계획 초안이 이 격자 위에 올라와 있는가(2026-11-28). 이때 초안 목록은 접어 둔다 — 격자가 이미 "무엇을 몇 시에"를
   * 보여 주고, 같은 내용을 줄로 한 번 더 늘어놓으면 화면만 길어진다.
   */
  periodPlan = false,
  /** AI 계획 초안에 내 항목을 더한다(격자 빈 칸 우클릭). 계획 초안이 올라와 있을 때만 온다. */
  onAddDraftCard,
  /** 확정 직후 한 줄 안내. */
  periodNotice = null, onDismissPeriodNotice, onOpenToday,
  /** AI 칸의 입력창을 채운다(보내지 않는다). 고른 일정은 두 번째 인자로 함께 넘긴다. */
  onAsk,
  /** 일정표에서 변경 제안을 적용했다 — 셸이 오늘·다른 화면도 다시 읽게 한다. */
  onChangesApplied,
}) {
  /*
   * ===== 재계획 범위 선택 =====
   * picked는 주를 넘겨도 남는다(id → 항목). rangeEnd는 사용자가 정하기 전에는 원래 계획의 끝이다.
   */
  const [picked, setPicked] = useState(() => new Map());
  const [rangeEndChoice, setRangeEndChoice] = useState(null);
  const [planEnd, setPlanEnd] = useState(null);
  /** 오늘부터 RANGE_DAYS일의 고정 일정·항목(빈 시간 계산용). 고르기 시작할 때 읽는다. */
  const [rangeData, setRangeData] = useState({ occurrences: [], commitments: [], items: [] });
  /** 지난 4주의 밀린 항목(끝 시각이 지난 미완료). */
  const [overdue, setOverdue] = useState([]);
  const [draftListOpen, setDraftListOpen] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const dates = useMemo(() => weekDates(weekOffset), [weekOffset]);

  /*
   * ===== 변경 제안 겹쳐 보기(2026-12-05) =====
   * AI 칸의 변경 제안(적용 전)에 든 "옮기기"를 이 일정표에 같이 그린다 — 계획 초안처럼 새 자리는 점선 블록으로.
   * 묶음의 상태는 저장소(changePreviewStore)에 있고 카드와 같이 본다. 끌어서 시각을 고치지는 못한다(서버가 고르기만 받는다).
   */
  const previewStore = useChangePreview();
  const previewMoves = previewStore.moves;
  useEffect(() => registerGrid(), []);
  /** 새 제안이 오면 그 제안이 처음 놓이는 주로 옮긴다(초안과 같은 이유). 사용자가 주를 옮긴 뒤에는 따라가지 않는다. */
  const previewId = previewMoves.length > 0 ? previewMoves[0].bundleId : null;
  useEffect(() => {
    if (previewId == null) return;
    const first = previewMoves.map((m) => m.to.date).sort()[0];
    if (first) setWeekOffset(weekOffsetOf(first));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewId]);
  /** 카드에서 날짜를 누르면 그 주로 넘어간다. */
  useEffect(() => {
    if (previewStore.focus) setWeekOffset(weekOffsetOf(previewStore.focus.date));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewStore.focus?.nonce]);
  /** 날짜별 개수(고른 것만). 이 주 밖의 날짜는 눌러서 넘어간다. */
  const previewDays = useMemo(() => {
    const byDate = new Map();
    previewMoves.filter((m) => m.selected).forEach((m) => byDate.set(m.to.date, (byDate.get(m.to.date) ?? 0) + 1));
    return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, count]) => ({ date, count }));
  }, [previewMoves]);
  const previewSelected = previewMoves.filter((m) => m.selected).length;
  /** 적용 버튼이 실제로 적용하는 수 — 묶음에 옮기기가 아닌 변경(일정 빼기 등)이 같이 골라져 있으면 그것도 적용된다. */
  const previewApplyCount = useMemo(() => {
    let count = 0;
    for (const { bundle } of previewStore.entries.values()) {
      if (bundle.status === 'PROPOSED') count += bundle.items.filter((i) => i.selected).length;
    }
    return count;
  }, [previewStore.entries]);
  const previewOtherCount = previewApplyCount - previewSelected;
  /** 적용 실패·검토 뒤 바뀜. AI 칸을 닫아 둔 채로 여기서 적용해도 이유가 보이게 한다. */
  const previewIssue = previewProblem(previewStore);
  const applyPreview = async () => {
    if (await applyAllProposed()) await onChangesApplied?.();
  };
  /** 변경 제안이 적용되면 일정을 다시 읽는다(AI 칸의 카드에서 적용했든 여기서 적용했든). */
  useEffect(() => {
    if (previewStore.appliedCount === 0) return;
    load();
    loadOverdue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewStore.appliedCount]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [busyId, setBusyId] = useState(null);
  /** 격자에서 끌어 옮기거나 길이를 바꿔 저장 중인 것들(실행 항목 id, 'commitment-…', 'routine-…'). */
  const movingIds = useRef(new Set());
  const [routines, setRoutines] = useState([]);
  const [occurrences, setOccurrences] = useState([]);
  const [routinesLoading, setRoutinesLoading] = useState(true);
  const [commitments, setCommitments] = useState([]);
  const [commitmentsLoading, setCommitmentsLoading] = useState(true);
  /** 격자에서 약속을 누르면 아래 목록의 그 줄이 편집으로 열린다. */
  const [editingCommitmentId, setEditingCommitmentId] = useState(null);
  const today = todayString();

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await executionItemAPI.getByDateRange(dates[0], dates[6]));
    } catch (err) {
      setError(err.message || '일정을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  };

  /*
   * 반복 일정은 규칙과 발생분을 따로 읽는다. 규칙은 아래 목록이 쓰고, 발생분은 격자가 쓴다.
   * 발생분에는 서버에 행이 없어서 주를 옮길 때마다 그 주 것을 다시 계산해 받아야 한다.
   */
  const loadRoutines = async () => {
    setRoutinesLoading(true);
    try {
      const [list, expanded] = await Promise.all([
        routineAPI.list(),
        routineAPI.occurrences(dates[0], dates[6]),
      ]);
      setRoutines(list);
      setOccurrences(expanded);
    } catch (err) {
      setError(err.message || '반복 일정을 불러오지 못했습니다.');
    } finally {
      setRoutinesLoading(false);
    }
  };

  /* 약속도 그 주에 걸치는 것을 받는다 — 시작일이 아니라 구간이 겹치면 온다. */
  const loadCommitments = async () => {
    setCommitmentsLoading(true);
    try {
      setCommitments(await commitmentAPI.list(dates[0], dates[6]));
    } catch (err) {
      setError(err.message || '약속을 불러오지 못했습니다.');
    } finally {
      setCommitmentsLoading(false);
    }
  };

  useEffect(() => {
    load();
    loadRoutines();
    loadCommitments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekOffset, refreshToken]);

  /*
   * 새 초안이 도착하면 그 초안이 실제로 놓이는 주로 화면을 옮긴다. 이게 없으면 "다음 주
   * 계획을 짜줘"라고 했을 때 초안은 만들어졌는데 이번 주 격자에는 아무것도 안 보이는,
   * 가장 나쁜 상태가 된다. 사용자가 직접 주를 옮긴 뒤에는 따라가지 않는다(초안이 바뀔 때만).
   */
  useEffect(() => {
    if (!draft) return;
    const dates = draft.cards
      .map((c) => c.scheduledDate)
      .filter(Boolean)
      .sort();
    if (dates.length === 0) return;
    setWeekOffset(weekOffsetOf(dates[0]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.proposalId]);

  /*
   * 지난 것(밀린 일정). 화면을 열 때와 일정이 바뀔 때 읽는다 — 보이는 주와 상관없이 오늘 기준 지난 4주다.
   * 못 읽으면 「지난 일정 고르기」와 "지남" 표시만 없고 나머지는 그대로다.
   */
  const nowMin = nowMinutes();
  const rangeLast = shiftDate(today, RANGE_DAYS - 1);
  const loadOverdue = async () => {
    try {
      const past = await executionItemAPI.getByDateRange(shiftDate(today, -28), today);
      setOverdue((past ?? []).filter((i) => isOverdue(i, today, nowMinutes())));
    } catch {
      setOverdue([]);
    }
  };
  /*
   * 빈 시간을 계산할 재료(오늘부터 RANGE_DAYS일의 고정 일정·항목)와 원래 계획의 끝. 고르기 시작할 때 읽는다 — 고르지 않으면
   * 부르지 않는다. 하나를 못 읽어도 나머지로 계산한다(그 몫만 빈 시간에서 빠지지 않는다).
   */
  const loadFreeTime = async () => {
    const from = shiftDate(today, -1);
    const [occ, com, upcoming, plans] = await Promise.allSettled([
      Promise.resolve().then(() => routineAPI.occurrences(from, rangeLast)),
      Promise.resolve().then(() => commitmentAPI.list(from, rangeLast)),
      Promise.resolve().then(() => executionItemAPI.getByDateRange(from, rangeLast)),
      Promise.resolve().then(() => planAPI.findCoveringDate(today, null)),
    ]);
    const listOf = (result) => (result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : []);
    setRangeData({ occurrences: listOf(occ), commitments: listOf(com), items: listOf(upcoming) });
    setPlanEnd(listOf(plans)[0]?.endDate ?? null);
  };
  const isPicking = picked.size > 0;
  /** 일정을 옮기거나 바꾼 뒤: 지난 것을 다시 세고, 고르는 중이면 빈 시간도 다시 센다. */
  const reloadRange = () => {
    loadOverdue();
    if (isPicking) loadFreeTime();
  };
  useEffect(() => {
    loadOverdue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);
  useEffect(() => {
    if (isPicking) loadFreeTime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPicking, refreshToken]);
  const overdueIds = useMemo(() => new Set(overdue.map((i) => i.executionItemId)), [overdue]);
  const pickedIds = useMemo(() => new Set(picked.keys()), [picked]);
  const rangeEnd = rangeEndChoice ?? (planEnd && planEnd >= today ? planEnd : dates[6] >= today ? dates[6] : today);
  const rangeDays = useMemo(() => freeTimeUntil({
    today, nowMin, endDate: rangeLast,
    occurrences: rangeData.occurrences, commitments: rangeData.commitments, items: rangeData.items, pickedIds,
  }).days, [today, nowMin, rangeLast, rangeData, pickedIds]);

  const canPick = (item) => (item.status ?? 'PLANNED') === 'PLANNED';
  const togglePick = (item) => setPicked((prev) => {
    const next = new Map(prev);
    if (next.has(item.executionItemId)) next.delete(item.executionItemId);
    else next.set(item.executionItemId, item);
    return next;
  });
  const addPicks = (list, additive = true) => setPicked((prev) => {
    const next = additive ? new Map(prev) : new Map();
    list.filter(canPick).forEach((i) => next.set(i.executionItemId, i));
    return next;
  });
  const clearPicks = () => { setPicked(new Map()); setRangeEndChoice(null); };
  const pickEnd = (date) => { if (date >= today) setRangeEndChoice(date); };

  /* Esc로 고른 것을 푼다. */
  useEffect(() => {
    if (picked.size === 0) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') clearPicks(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [picked.size]);

  const pickedItems = [...picked.values()].map((i) => ({ ...i, overdue: overdueIds.has(i.executionItemId) }));
  /** 시각이 없는 남은 조각 — 끌어서는 안 잡히니 한 번에 더하는 길을 둔다. */
  const untimedLeft = rangeData.items.filter((i) => canPick(i) && !i.startTime && !picked.has(i.executionItemId));

  /** 입력창에 적을 글. 글에는 과목별 개수만 적고, 어느 항목인지(id)와 기간 끝은 요청에 따로 실려 간다. */
  const fillRequest = () => {
    const byCourse = new Map();
    for (const item of pickedItems) {
      const name = (item.courseId && projectTitles?.[item.courseId]) || item.title.split(' · ')[0];
      byCourse.set(name, (byCourse.get(name) ?? 0) + 1);
    }
    const total = pickedItems.reduce((sum, i) => sum + (i.expectedMinutes ?? 0), 0);
    const courses = [...byCourse.entries()].map(([name, n]) => `${name} ${n}개`).join(', ');
    const until = `${formatDateShort(rangeEnd)}(${weekdayKo(rangeEnd)})`;
    onAsk?.(
      // 분량이 적히지 않은 항목뿐이면 "(0분)"은 적지 않는다.
      `일정표에서 고른 일정 ${pickedItems.length}개${total > 0 ? `(${formatDuration(total)})` : ''}를 ${until}까지 다시 배치해줘.\n고른 것: ${courses}`,
      {
        picked: {
          executionItemIds: pickedItems.map((i) => i.executionItemId),
          untilDate: rangeEnd,
          label: `일정표에서 고른 일정 ${pickedItems.length}개 · ${until}까지`,
        },
      },
    );
  };

  const draftCards = draft?.cards ?? [];
  const weekDraftCards = draftCards.filter(
    (c) => c.operation === 'CREATE' && (!c.scheduledDate || dates.includes(c.scheduledDate)),
  );
  const adjustedItems = items.filter((i) => adjustmentFor(draft, i.executionItemId));
  const trayItems = onPatchCard ? trayItemsOf(draftCards) : [];

  /** 결과를 돌려준다 — ExecutionRow가 성공했을 때만 트레이를 닫는다(TodayView와 같은 계약). */
  const handleAction = async (action, item, payload) => {
    setBusyId(item.executionItemId);
    try {
      if (action === 'complete') await executionItemAPI.complete(item.executionItemId, item.version, payload ?? {});
      else if (action === 'partial') await executionItemAPI.partial(item.executionItemId, { version: item.version, ...payload });
      else if (action === 'reduce') await executionItemAPI.reduce(item.executionItemId, { version: item.version, ...payload });
      else if (action === 'move') {
        await executionItemAPI.move(item.executionItemId, payload.toDate, item.version, {
          startTime: payload.startTime ?? null,
          endTime: payload.endTime ?? null,
        });
      }
      else if (action === 'resume') await executionItemAPI.resume(item.executionItemId, item.version);
      else if (action === 'delete') {
        await executionItemAPI.delete(item.executionItemId, item.version);
        // 되돌릴 수 있게 알린다. 확인을 묻지 않는 대신 지운 뒤에 되돌릴 길을 준다.
        onItemDeleted?.(item);
      }
      setSelected(null);
      await load();
      reloadRange();
      return { ok: true };
    } catch (err) {
      setError(err.message || '처리하지 못했습니다.');
      return { ok: false, code: err.code ?? null, message: err.message ?? null };
    } finally {
      setBusyId(null);
    }
  };

  /**
   * 격자에서 확정 일정을 끌어 놓았다. 「이동」 버튼과 같은 서버 액션이라 MOVED 이벤트가 똑같이 남는다.
   *
   * 놓은 자리에 바로 보이게 먼저 옮겨 그리고, 서버가 거절하면 다시 읽어 제자리로 돌린다 — 응답을 기다렸다 그리면
   * 블록이 원래 자리로 튀었다가 다시 온다.
   */
  const handleGridMove = async (item, target) => {
    const id = item.executionItemId;
    // 저장 중인 항목을 또 끌면 옛 version으로 나가 충돌한다 — 응답이 올 때까지는 받지 않는다.
    if (movingIds.current.has(id)) return;
    movingIds.current.add(id);
    setError(null);
    setItems((prev) => prev.map((i) => (i.executionItemId === id
      ? { ...i, scheduledDate: target.toDate, startTime: target.startTime, endTime: target.endTime }
      : i)));
    try {
      const moved = await executionItemAPI.move(id, target.toDate, item.version, {
        startTime: target.startTime,
        endTime: target.endTime,
      });
      setItems((prev) => prev.map((i) => (i.executionItemId === id ? moved : i)));
      // 아래 "선택한 일정"에 열려 있으면 새 시각·version으로 바꿔 둔다(옛 version으로 누르면 충돌한다).
      setSelected((current) => (current?.executionItemId === id ? moved : current));
      // 옮긴 뒤에는 밀린 것·빈 시간을 다시 센다. 고른 것 안에 있으면 새 값으로 바꿔 둔다.
      setPicked((prev) => (prev.has(id) ? new Map(prev).set(id, moved) : prev));
      reloadRange();
    } catch (err) {
      setError(err.message || '일정을 옮기지 못했습니다.');
      await load();
    } finally {
      movingIds.current.delete(id);
    }
  };

  /**
   * 격자에서 약속의 끝을 끌어 길이를 바꿨다. 아래 목록의 「수정」과 같은 전체 교체 요청이고, 시각만 새 값이다.
   * 확정 일정과 같이 먼저 바뀐 길이로 그리고, 거절되면 다시 읽어 되돌린다.
   */
  const handleGridResizeCommitment = async (commitment, range) => {
    const id = commitment.commitmentId;
    const savingKey = `commitment-${id}`;
    if (movingIds.current.has(savingKey)) return;
    movingIds.current.add(savingKey);
    setError(null);
    setCommitments((prev) => prev.map((c) => (c.commitmentId === id ? { ...c, ...range } : c)));
    try {
      const saved = await commitmentAPI.update(id, {
        title: commitment.title,
        startAt: range.startAt,
        endAt: range.endAt,
        locationText: commitment.locationText ?? null,
        version: commitment.version,
      });
      setCommitments((prev) => prev.map((c) => (c.commitmentId === id ? saved : c)));
    } catch (err) {
      setError(err.message || '약속 시간을 바꾸지 못했습니다.');
      await loadCommitments();
    } finally {
      movingIds.current.delete(savingKey);
    }
  };

  /**
   * 격자에서 반복 일정 블록의 끝을 끌어 길이를 바꾸고 범위를 골랐다.
   *
   * - 매주(ALWAYS): 규칙의 시각을 고친다 — 아래 목록 「수정」과 같은 전체 교체라, 같은 규칙의 다른 요일·다른 주도 같이 바뀐다.
   * - 이번만(ONCE): 그날의 예외로 남긴다. 서버에는 "같은 날로 옮기되 시각이 다르다"는 MOVED 예외다(새 종류를 만들지 않는다).
   *   이미 옮겨 온 발생분(보강)이면 그 예외의 시각만 고친다.
   *
   * 발생분은 서버에 행이 없어 응답으로 갈아 끼울 것이 없다 — 먼저 바뀐 길이로 그리고, 끝나면 그 주를 다시 읽는다.
   */
  const handleGridResizeOccurrence = async (occurrence, { startAt, endAt, scope }) => {
    const routine = routines.find((r) => r.routineId === occurrence.routineId);
    if (!routine) return;
    const savingKey = `routine-${occurrence.routineId}`;
    if (movingIds.current.has(savingKey)) return;
    movingIds.current.add(savingKey);
    setError(null);
    setOccurrences((prev) => prev.map((o) => (
      o.routineId === occurrence.routineId && o.sourceDate === occurrence.sourceDate ? { ...o, startAt, endAt } : o)));
    const startTime = toHHmm(startAt);
    const endTime = toHHmm(endAt);
    try {
      if (scope === 'ALWAYS') {
        await routineAPI.update(routine.routineId, {
          title: routine.title,
          courseId: routine.courseId ?? null,
          location: routine.location ?? null,
          daysOfWeek: routine.daysOfWeek,
          startTime,
          endTime,
          effectiveFrom: routine.effectiveFrom,
          effectiveUntil: routine.effectiveUntil ?? null,
        });
      } else {
        const existing = (routine.exceptions ?? []).find((e) => e.exceptionDate === occurrence.sourceDate);
        const payload = {
          exceptionDate: occurrence.sourceDate,
          type: 'MOVED',
          movedDate: startAt.slice(0, 10),
          movedStartTime: startTime,
          movedEndTime: endTime,
          movedLocation: existing?.movedLocation ?? null,
          note: existing?.note ?? null,
        };
        if (existing) await routineAPI.updateException(routine.routineId, existing.routineExceptionId, payload);
        else await routineAPI.addException(routine.routineId, payload);
      }
    } catch (err) {
      setError(err.message || '반복 일정 시간을 바꾸지 못했습니다.');
    } finally {
      movingIds.current.delete(savingKey);
      await loadRoutines();
    }
  };

  return (
    <div className={`view view-wide${picked.size > 0 ? ' is-picking' : ''}`}>
      <header className="view-head">
        <div>
          <h1 className="view-title">일정</h1>
          <p className="view-sub">
            {formatDateShort(dates[0])} ~ {formatDateShort(dates[6])} · 앞으로 언제 무엇을 할지
          </p>
        </div>
        <div className="week-nav">
          {/* 지난 것이 있을 때만 보인다. 누르면 지난 것을 모두 고른다(다른 주 것도). */}
          {overdue.length > 0 && (
            <Button variant="default" size="xs" type="button" className="replan-pick-all"
              onClick={() => addPicks(overdue)}>
              지난 일정 {overdue.length}개 고르기
            </Button>
          )}
          <ActionIcon variant="subtle" color="gray" type="button" onClick={() => setWeekOffset((v) => v - 1)} aria-label="지난 주">
            <ChevronLeft size={16} />
          </ActionIcon>
          <Button variant="default" size="xs" type="button" onClick={() => setWeekOffset(0)}>이번 주</Button>
          <ActionIcon variant="subtle" color="gray" type="button" onClick={() => setWeekOffset((v) => v + 1)} aria-label="다음 주">
            <ChevronRight size={16} />
          </ActionIcon>
        </div>
      </header>

      {periodNotice && (
        <div className="period-notice" role="status">
          <span>{periodNotice}</span>
          {onOpenToday && <Button variant="default" size="xs" type="button" onClick={onOpenToday}>오늘 보기</Button>}
          <Button variant="subtle" color="gray" size="xs" type="button" onClick={onDismissPeriodNotice}>닫기</Button>
        </div>
      )}
      {error && <p className="view-error">{error}</p>}
      {loading && <p className="view-dim">불러오는 중...</p>}

      {previewMoves.length > 0 && (
        <div className="change-preview-bar" role="region" aria-label="변경 제안 겹쳐 보기">
          <div className="change-preview-text">
            <Sparkles size={15} />
            <div>
              <p className="change-preview-title">변경 제안을 일정표에 겹쳐 보고 있어요 · 아직 적용 전</p>
              <p className="change-preview-legend">
                <span className="change-legend is-new">새 자리</span>
                <span className="change-legend is-old">원래 자리</span>
                새 자리를 누르면 그 변경을 빼거나 다시 넣어요.
                {previewOtherCount > 0 && ` 옮기기가 아닌 변경 ${previewOtherCount}개도 함께 적용돼요.`}
              </p>
              {previewIssue && (
                <p className="ai-error change-preview-issue" role="alert">
                  {previewIssue.message}
                  {previewIssue.status === 'stale' && ' 최신 일정으로 다시 확인한 뒤 적용해 주세요.'}
                </p>
              )}
            </div>
          </div>
          <div className="change-preview-days">
            {previewDays.map(({ date, count }) => (
              <button key={date} type="button"
                className={`change-preview-day${dates.includes(date) ? ' is-here' : ''}`}
                title={dates.includes(date) ? '지금 보이는 주예요' : `${formatDateShort(date)}이 있는 주로 넘어가요`}
                onClick={() => setWeekOffset(weekOffsetOf(date))}>
                {formatDateShort(date)}({weekdayKo(date)}) <strong>{count}</strong>
              </button>
            ))}
          </div>
          {previewIssue?.status === 'stale' ? (
            <Button size="xs" type="button" disabled={previewStore.working} onClick={() => refreshBundle(previewIssue.bundleId)}>
              다시 검토
            </Button>
          ) : (
            <Button size="xs" type="button" disabled={previewStore.working || previewApplyCount === 0} onClick={applyPreview}>
              고른 {previewApplyCount}개 적용
            </Button>
          )}
        </div>
      )}

      <WeekGrid
        dates={dates}
        items={items}
        draftCards={draftCards}
        occurrences={occurrences}
        commitments={commitments}
        todayDate={today}
        onPatchCard={onPatchCard}
        onSelectItem={setSelected}
        onMoveItem={handleGridMove}
        onResizeCommitment={handleGridResizeCommitment}
        onResizeOccurrence={handleGridResizeOccurrence}
        onSelectCommitment={(c) => setEditingCommitmentId(c.commitmentId)}
        onAddDraft={periodPlan && onAddDraftCard ? onAddDraftCard : null}
        onToggleCard={periodPlan ? onToggleExclude : null}
        changePreview={previewMoves.length > 0 ? {
          moves: previewMoves,
          hoverKey: previewStore.hoverKey,
          working: previewStore.working,
          onToggle: (move) => toggleItem(move.bundleId, move.itemId),
          onHover: setHover,
        } : null}
        picking={{
          pickedIds, overdueIds, canPick,
          onToggle: togglePick,
          onBand: addPicks,
          onClear: clearPicks,
          rangeStart: today,
          rangeEnd,
          onPickEnd: pickEnd,
        }}
      />

      {periodPlan && onAddDraftCard && (
        <p className="replan-hint">빈 칸을 우클릭하면 이 초안에 내 일정을 더할 수 있어요.</p>
      )}

      {picked.size === 0 && overdue.length > 0 && (
        <p className="replan-hint">
          빈 곳에서 끌면 여러 일정을 한 번에 고를 수 있어요. Ctrl을 누른 채 누르면 하나씩 고릅니다.
        </p>
      )}

      {picked.size > 0 && (
        <ReplanSelectBar
          pickedItems={pickedItems}
          overdueCount={overdue.length}
          days={rangeDays}
          rangeEnd={rangeEnd}
          planEnd={planEnd}
          weekEnd={dates[6]}
          untimedLeft={untimedLeft}
          onAddUntimed={() => addPicks(untimedLeft)}
          onPickEnd={pickEnd}
          onClear={clearPicks}
          onFill={fillRequest}
        />
      )}

      {selected && (
        <section className="view-section">
          <h2 className="section-title">선택한 일정</h2>
          <ExecutionRow
            item={selected}
            projectTitle={selected.courseId ? projectTitles?.[selected.courseId] : null}
            adjustment={adjustmentFor(draft, selected.executionItemId)}
            onAdjustmentPatch={onPatchCard}
            onAdjustmentExclude={onToggleExclude}
            onAction={handleAction}
            busy={busyId === selected.executionItemId}
          />
          <Button variant="default" size="xs" type="button" onClick={() => setSelected(null)}>닫기</Button>
        </section>
      )}

      {(weekDraftCards.length > 0 || adjustedItems.length > 0 || trayItems.length > 0) && (
        <section className="view-section">
          <h2 className="section-title"><Sparkles size={14} /> {periodPlan ? '계획 초안' : '이번 주 초안'}</h2>
          <p className="section-desc">
            격자에서 끌어 옮기거나 아래에서 값을 고칠 수 있어요. AI에게 &quot;수요일 거 금요일로 옮겨&quot;처럼
            말해도 됩니다.
          </p>
          <UnplacedTray items={trayItems} {...trayHandlersOf(draftCards, onPatchCard, onToggleExclude)} />
          {periodPlan && (
            <Button variant="subtle" color="gray" size="xs" type="button" aria-expanded={draftListOpen}
              onClick={() => setDraftListOpen((v) => !v)}>
              {draftListOpen ? '목록 접기' : `목록으로 보기 (${weekDraftCards.filter((c) => c.startTime).length}개)`}
            </Button>
          )}
          {(!periodPlan || draftListOpen) && <div className="row-list">
            {weekDraftCards.map((card) => (
              <DraftRow key={card.proposalItemId} card={card} showDate
                onPatch={onPatchCard} onToggleExclude={onToggleExclude} />
            ))}
            {adjustedItems.map((item) => (
              <ExecutionRow
                key={item.executionItemId}
                item={item}
                compact
                projectTitle={item.courseId ? projectTitles?.[item.courseId] : null}
                adjustment={adjustmentFor(draft, item.executionItemId)}
                onAdjustmentPatch={onPatchCard}
                onAdjustmentExclude={onToggleExclude}
              />
            ))}
          </div>}
        </section>
      )}

      <CommitmentSection
        commitments={commitments}
        loading={commitmentsLoading}
        editingId={editingCommitmentId}
        onEdit={setEditingCommitmentId}
        onChanged={loadCommitments}
      />

      <RoutineSection
        routines={routines}
        courses={projects}
        loading={routinesLoading}
        onChanged={loadRoutines}
      />

      {!loading && items.length === 0 && draftCards.length === 0 && occurrences.length === 0
        && commitments.length === 0 && (
        <div className="empty-block">
          <p className="empty-title">이번 주에 잡힌 것이 없어요</p>
          <p className="empty-desc">오른쪽에서 &quot;이번 주 계획 짜줘&quot;라고 말하면 초안이 이 격자 위에 바로 나타나요.</p>
          <Button variant="default" size="xs" type="button" onClick={onOpenAi}>
            <Sparkles size={13} /> AI와 계획 세우기
          </Button>
        </div>
      )}
    </div>
  );
}
