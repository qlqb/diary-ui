/**
 * 주간 시간 격자.
 *
 * 실제 실행 조각과 AI 초안을 같은 격자 위에 함께 그린다 — 초안이 "적용되면 내 일주일이
 * 이렇게 바뀐다"를 카드 설명이 아니라 실제 자리로 보여주기 위해서다.
 *
 * 초안 블록은 점선 테두리와 반투명으로 실제 항목과 구분되고, 끌어서 요일·시각을 바꿀 수 있다.
 * 끌어놓는 순간에도 서버는 전혀 바뀌지 않는다 — 초안 상태만 바뀌고, 반영은 적용 버튼에서만 한다.
 *
 * (2026-11-30) 확정된 실행 조각도 끌어서 옮긴다. 이쪽은 놓는 순간 onMoveItem이 불리고, 부모가 「이동」 버튼과
 * 같은 서버 액션으로 저장한다(MOVED 이벤트가 똑같이 남는다). 누르기만 하면 예전처럼 상세가 열린다.
 *
 * (2026-12-03) 블록의 위·아래 끝을 끌어 길이를 바꾼다 — 확정 일정·초안·약속·반복 일정 모두. 끄는 동안 블록이 따라 늘고
 * 줄며, 놓는 순간 종류마다 부모가 준 콜백이 불린다(콜백이 없으면 손잡이도 없다). 반복 일정은 블록 하나가 규칙에서
 * 계산된 값이라, 놓은 뒤 「이번만」(그날 예외)인지 「매주」(규칙의 시각)인지를 블록 옆에서 고른다.
 *
 * (2026-12-06) AI 계획 초안이 올라와 있으면 빈 칸을 우클릭해 내 항목을 그 초안에 더한다(onAddDraft). 더한 블록도 초안이라
 * 확정 전에는 서버가 바뀌지 않고, AI 블록과 똑같이 끌고 늘린다. 내가 더한 것은 별 표시 대신 「직접」으로 구분하고, 블록의
 * ×로 빼면 그 자리에 흐린 블록과 되돌리기가 남는다.
 *
 * (2026-12-08, 설계 23번 3단계) relationOverlay가 오면 관계가 깨진 블록에 표시("시험 뒤")를 달고, 열린 항목에는 블록 아래
 * 말풍선을, AI가 고른 다른 자리에는 점선 블록을 그린다. 상태는 부모(ScheduleView)가 들고, 격자는 자리만 잡는다.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles, X } from 'lucide-react';
import { formatDateShort, hhmmOf, minutesOf, shiftDate, toHHmm, weekdayKo } from '../../lib/datetime.js';

/**
 * 시작~끝 길이(분). 끝이 시작보다 이르거나 같으면 자정을 넘긴 것이다(23:40~00:40 = 60분).
 * (2026-11-29) 계획 AI가 정한 시각과 실행 항목이 자정을 넘을 수 있게 되어, 끝 - 시작이 음수가 되던 곳(높이·끌기)을 이것으로 잰다.
 */
const spanMinutes = (start, end) => {
  const d = minutesOf(end) - minutesOf(start);
  return d > 0 ? d : d + 24 * 60;
};
/**
 * 1시간 이하 블록은 시각과 제목을 한 줄에 둔다(2026-11-28). 40px 칸에 두 줄을 쌓으면 제목이 잘려 "18:30"만 보인다 —
 * "무엇을"이 빠진 시간표가 된다. 그 칸에 지금 그려지는 길이로 본다(길이를 바꾸는 중이면 바뀌는 길이).
 */
const shortClass = (shown) => (shown.endMin - shown.startMin <= 60 ? ' is-short' : '');

/** 격자의 기본 시작 시각. 새벽(00~06시) 블록이 있는 주는 0시부터 그린다(자정 넘김 공부·근무를 숨기지 않는다). */
const DEFAULT_START_HOUR = 6;
const END_HOUR = 24;
const HOUR_PX = 40;
const SNAP_MINUTES = 15;
/** 이만큼은 움직여야 끌기다. 그보다 적으면 누른 것으로 본다(확정 일정은 누르면 상세가 열린다). */
const DRAG_THRESHOLD_PX = 5;

/** 길이를 바꿔도 이보다 짧아지지는 않는다(스냅 한 칸). */
const MIN_BLOCK_MINUTES = SNAP_MINUTES;
const DAY_MINUTES = END_HOUR * 60;

const itemDragKey = (item) => `item-${item.executionItemId}`;
const cardDragKey = (card) => `card-${card.proposalItemId}`;

function topOf(hhmm, startHour = DEFAULT_START_HOUR) {
  return ((minutesOf(hhmm) - startHour * 60) / 60) * HOUR_PX;
}

/** 분으로 재는 자리·높이. 길이를 바꾸는 동안의 미리보기는 'HH:mm'이 아니라 분으로 들고 있다(끝 24:00 = 1440). */
const topOfMinutes = (minutes, startHour) => ((minutes - startHour * 60) / 60) * HOUR_PX;
const heightOfMinutes = (startMin, endMin) => Math.max(18, ((endMin - startMin) / 60) * HOUR_PX);
const labelOfMinutes = (minutes) => (minutes >= DAY_MINUTES ? '24:00' : hhmmOf(minutes));

/**
 * 이 하루 칸 안에서 블록의 끝이 몇 분인가. 자정에 끝나면 1440이다.
 * 자정을 넘겨 다음 날에 끝나면 null — 끝이 이 칸에 없으니 아래 손잡이도 없다(칸에서는 24:00까지만 그린다).
 */
function endInColumn(startHHmm, endHHmm) {
  const end = minutesOf(endHHmm);
  if (end > minutesOf(startHHmm)) return end;
  return end === 0 ? DAY_MINUTES : null;
}

/** 그 날짜 칸의 분 -> 'YYYY-MM-DDTHH:mm'. 1440(자정)은 다음 날 00:00이다. */
const dateTimeOf = (date, minutes) => (minutes >= DAY_MINUTES
  ? `${shiftDate(date, 1)}T00:00`
  : `${date}T${hhmmOf(minutes)}`);

/**
 * 반복 일정 발생분 하나를 격자에 그릴 조각들로 나눈다.
 *
 * 발생분은 자정을 넘을 수 있어서(알바 22:00~02:00, CL 15:00~00:00) 하루 칸 하나에 담기지
 * 않는다. 시작한 날의 조각과 다음 날의 조각으로 나눈다.
 *
 * 격자가 06시부터라 그 앞은 그리지 못한다. 22:00~02:00의 새벽 조각처럼 06시 이전에 끝나는
 * 부분은 여기서 빠진다 — 없는 척하는 것이 아니라, 아래 반복 일정 목록이 전체 구간을
 * 그대로 보여준다. 배치는 잘라내지 않은 원래 구간을 본다.
 *
 * hasStart/hasEnd는 그 조각의 위·아래 끝이 일정의 진짜 시작·끝인가다. 자정에서 잘린 쪽은 끝이 아니라
 * 이음매라서 길이 손잡이를 달지 않는다.
 */
function occurrenceSegments(occurrence) {
  const startDate = occurrence.startAt.slice(0, 10);
  const endDate = occurrence.endAt.slice(0, 10);
  const startTime = toHHmm(occurrence.startAt);
  const endTime = toHHmm(occurrence.endAt);
  if (startDate === endDate) {
    return [{ date: startDate, startTime, endTime, hasStart: true, hasEnd: true }];
  }
  const endsAtMidnight = endTime === '00:00';
  const segments = [{ date: startDate, startTime, endTime: '24:00', hasStart: true, hasEnd: endsAtMidnight }];
  if (!endsAtMidnight) {
    segments.push({ date: endDate, startTime: '00:00', endTime, hasStart: false, hasEnd: true });
  }
  return segments;
}

/**
 * 같은 날 겹치는 발생분을 나란히 놓는다.
 *
 * 필요한 이유는 보강 때문이다. 보강이 정규 수업이 있는 날로 옮겨 오면 그날 같은 시각에
 * 발생분이 둘이 되고(둘 다 실제로 가야 한다), 폭이 같으면 뒤에 그린 것이 앞의 것을 통째로
 * 덮어 하나만 있는 것처럼 보인다. 대부분의 날은 하나뿐이라 폭이 그대로다.
 */
function assignLanes(entries) {
  const sorted = [...entries].sort(
    (a, b) => minutesOf(a.segment.startTime) - minutesOf(b.segment.startTime),
  );
  const laneEnds = [];
  const placed = sorted.map((entry) => {
    const start = minutesOf(entry.segment.startTime);
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = minutesOf(entry.segment.endTime);
    return { ...entry, lane };
  });
  const laneCount = Math.max(1, laneEnds.length);
  return placed.map((entry) => ({ ...entry, laneCount }));
}

function clampSegment(segment, startHour = DEFAULT_START_HOUR) {
  const start = Math.max(minutesOf(segment.startTime), startHour * 60);
  const end = Math.min(minutesOf(segment.endTime), END_HOUR * 60);
  if (end <= start) return null;
  return {
    ...segment,
    startTime: hhmmOf(start),
    endTime: end === END_HOUR * 60 ? '24:00' : hhmmOf(end),
    // 격자 위로 잘려 나간 시작은 손잡이로 잡을 수 없다.
    hasStart: Boolean(segment.hasStart) && start === minutesOf(segment.startTime),
  };
}

/** 관계 표시 한 개의 높이(18px)에 틈을 더한 값 — 표시끼리 이만큼은 떨어진다. */
const MARK_GAP_PX = 20;

/**
 * 한 날짜에서 관계 표시를 달 블록들과 그 표시의 높이. 표시는 블록 윗변 오른쪽에 붙는데, 같은 시각에 시작하는 블록이
 * 둘이면 표시가 포개져 뒤의 것이 앞의 것을 가린다 — 겹치면 위에서부터 차례로 아래로 비켜 단다(블록·말풍선 자리는 그대로).
 * 격자 아래 끝을 넘으면 끝에 맞추고 앞의 것들을 위로 올린다(밤 늦은 블록 여럿).
 */
function placeRelationMarks(items, marks, startHour, gridHeight) {
  let last = -Infinity;
  const placed = items
    .filter((item) => marks.has(item.executionItemId))
    .map((item) => {
      const startMin = minutesOf(item.startTime);
      const endMin = endInColumn(item.startTime, item.endTime) ?? DAY_MINUTES;
      const top = topOfMinutes(startMin, startHour);
      return { item, top, bottom: top + heightOfMinutes(startMin, endMin) };
    })
    .sort((a, b) => a.top - b.top)
    .map((entry) => {
      const markTop = Math.max(entry.top, last + MARK_GAP_PX);
      last = markTop;
      return { ...entry, markTop };
    });
  let limit = gridHeight - MARK_GAP_PX / 2;
  for (let i = placed.length - 1; i >= 0; i -= 1) {
    placed[i].markTop = Math.min(placed[i].markTop, limit);
    limit = placed[i].markTop - MARK_GAP_PX;
  }
  return placed;
}

export default function WeekGrid({
  dates, items, draftCards, occurrences, commitments, todayDate,
  onPatchCard, onSelectItem, onSelectCommitment,
  /**
   * 확정된 실행 조각을 끌어 놓았거나 끝을 끌어 길이를 바꿨을 때. (item, { toDate, startTime, endTime }) —
   * 없으면 확정 일정은 끌리지도 늘어나지도 않는다. 길이 변경은 같은 날 안에서 시각만 달라진 이동이다.
   */
  onMoveItem,
  /** 약속의 끝을 끌어 길이를 바꿨을 때. (commitment, { startAt, endAt }) — 'YYYY-MM-DDTHH:mm'. */
  onResizeCommitment,
  /**
   * 반복 일정 발생분의 끝을 끌어 길이를 바꾸고 범위를 골랐을 때. (occurrence, { startAt, endAt, scope }) —
   * scope는 'ONCE'(그날만) 또는 'ALWAYS'(규칙의 시각). 이미 옮겨 온 발생분(보강)은 묻지 않고 'ONCE'다.
   */
  onResizeOccurrence,
  /**
   * 재계획 범위 선택. 있으면 빈 곳에서 끌어 여러 항목을 고르고, 고른 것이 있는 동안에는 블록을 누르면 고르기가 된다.
   * { pickedIds:Set, overdueIds:Set, canPick(item), onToggle(item), onBand(items, additive), onClear(),
   *   rangeStart, rangeEnd, onPickEnd(date) }
   */
  picking = null,
  /**
   * 적용 전 변경 제안의 "옮기기"를 겹쳐 그린다(2026-12-05). 새 자리는 점선 블록, 원래 자리는 빗금.
   * { moves: [{ key, selected, executionItemId, title, from:{date,startTime,endTime}, to:{date,startTime,endTime} }],
   *   hoverKey, working, onToggle(move), onHover(key|null) }
   * 계획 초안과 달리 끌어서 시각을 고치지는 못한다 — 눌러서 빼고 넣기만 한다(변경 제안은 서버가 고르기만 받는다).
   */
  changePreview = null,
  /**
   * AI 초안에 내 항목 더하기(2026-12-06). 있으면 빈 칸 우클릭이 작은 입력 칸을 연다. ({ date, startTime, endTime, title }) —
   * 'HH:mm'(끝 24:00 가능). 없으면 우클릭은 브라우저 기본 메뉴 그대로다.
   */
  onAddDraft = null,
  /** 내가 더한 초안 블록의 ×/되돌리기. (proposalItemId) — 빼기와 되돌리기를 오간다. */
  onToggleCard = null,
  /**
   * 관계 말풍선(설계 23번 3단계). { marks: Map(itemId → { text, kept, title }), openId, onMark(itemId),
   *   renderBubble(item, { style, flip: { left, up } }), ghost: { date, startTime, endTime, title } | null }
   */
  relationOverlay = null,
}) {
  const previewMoves = changePreview?.moves ?? [];
  /** 이 주에 새 자리가 놓이는 옮기기. */
  const weekMoves = previewMoves.filter((m) => dates.includes(m.to.date) && m.to.startTime);
  /** 시각 없이 날짜만 옮기는 것 — 그날의 시간 미정 줄에 놓인다. */
  const weekUntimedMoves = previewMoves.filter((m) => dates.includes(m.to.date) && !m.to.startTime);
  /** 옮겨 갈(고른) 항목 id → 그 옮기기. 원래 자리를 흐리게 하고 어디로 가는지 적는다. */
  const leavingById = new Map(previewMoves.filter((m) => m.selected).map((m) => [m.executionItemId, m]));
  const leavingClass = (item) => (leavingById.has(item.executionItemId)
    ? ` is-leaving${changePreview.hoverKey === leavingById.get(item.executionItemId).key ? ' is-linked' : ''}` : '');
  const leavingLabel = (item) => {
    const move = leavingById.get(item.executionItemId);
    if (!move) return null;
    const time = move.to.startTime ?? '시각 미정';
    return move.to.date === item.scheduledDate ? `→ ${time}` : `→ ${formatDateShort(move.to.date)}${move.to.startTime ? ` ${time}` : ''}`;
  };
  const gridRef = useRef(null);
  /** 끌어서 고르는 네모. 진행 상태는 ref에, 그릴 값만 state에 둔다(블록 끌기와 같은 이유). */
  const bandRef = useRef(null);
  const [band, setBand] = useState(null); // { left, top, width, height } — 격자 안 좌표
  const [bandHits, setBandHits] = useState(null); // 네모에 걸린 항목 id Set
  /*
   * 끌기 상태는 ref에 둔다. state로 두면 pointerdown의 setState가 반영되기 전에 pointerup이
   * 도착하는 경우(빠른 클릭, 합성 이벤트) 이전 렌더의 클로저가 null을 보고 이동을 통째로
   * 무시한다. 화면 표시용 클래스만 별도 state로 관리한다.
   */
  const dragRef = useRef(null); // { key, offsetY, startX, startY, moved }
  /** 끌어 놓은 직후 따라오는 click 하나를 삼킨다 — 옮기자마자 상세가 열리지 않게. */
  const suppressClickRef = useRef(false);
  /*
   * 새벽(00~06시)에 시작하는 블록이 있으면 0시부터 그린다 — 자정을 넘긴 공부(다음 날 00:00~01:00)나 새벽 근무 조각이 격자 밖으로 빠져
   * 사라지지 않게. 없으면 예전처럼 06시부터다.
   */
  const startHour = (() => {
    const starts = [
      ...items.filter((i) => i.startTime).map((i) => i.startTime),
      ...draftCards.filter((c) => !c.excluded && c.startTime).map((c) => c.startTime),
      ...weekMoves.map((m) => m.to.startTime),
      ...(occurrences ?? []).flatMap((o) => occurrenceSegments(o))
        .filter((seg) => dates.includes(seg.date) && seg.endTime !== '00:00').map((seg) => seg.startTime),
    ];
    const earliest = starts.length === 0 ? DEFAULT_START_HOUR * 60 : Math.min(...starts.map(minutesOf));
    return earliest < DEFAULT_START_HOUR * 60 ? 0 : DEFAULT_START_HOUR;
  })();
  const gridHeight = (END_HOUR - startHour) * HOUR_PX;
  const [draggingId, setDraggingId] = useState(null);
  /** 길이를 바꾸는 중인 블록. 끌기와 같은 이유로 진행 상태는 ref에, 화면에 그릴 값만 state에 둔다. */
  const resizeRef = useRef(null); // { key, edge, startMin, endMin, minStart }
  const [resizePreview, setResizePreview] = useState(null); // { key, startMin, endMin }
  /** 반복 일정을 놓은 뒤 「이번만/매주」를 기다리는 중. 고르기 전까지 블록은 놓은 길이로 보인다. */
  const [routineChoice, setRoutineChoice] = useState(null); // { key, occurrence, date, startMin, endMin, startAt, endAt }
  /** 우클릭으로 연 「초안에 더하기」 칸. */
  const [addForm, setAddForm] = useState(null); // { date, startMin, alignRight }
  const choiceRef = useRef(null);

  /* 고르지 않고 바깥을 누르거나 Esc를 누르면 없던 일이다 — 블록이 원래 길이로 돌아간다. */
  useEffect(() => {
    if (!routineChoice) return undefined;
    const dismissOnOutside = (event) => {
      if (!choiceRef.current?.contains(event.target)) setRoutineChoice(null);
    };
    const dismissOnEscape = (event) => {
      if (event.key === 'Escape') setRoutineChoice(null);
    };
    document.addEventListener('pointerdown', dismissOnOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOnOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [routineChoice]);

  /*
   * 격자는 06시부터 24시까지라 세로로 길다. 1536x760에서는 절반 정도만 보이므로, 실제로
   * 무언가 있는 가장 이른 시각이 화면에 들어오도록 처음에 스크롤을 맞춘다 — 초안이 저녁에
   * 배치됐는데 화면에는 빈 오전만 보이는 상태를 만들지 않는다.
   */
  const earliestTop = (() => {
    const starts = [
      ...items.filter((i) => i.startTime).map((i) => i.startTime),
      ...draftCards.filter((c) => !c.excluded && c.startTime).map((c) => c.startTime),
    ];
    if (starts.length === 0) return null;
    return topOf(starts.sort()[0], startHour);
  })();

  const weekStart = dates[0];
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    // 아무것도 없으면 아침(08시)을 기준으로 둔다.
    const target = earliestTop ?? topOf('08:00', startHour);
    grid.scrollTop = Math.max(0, Math.min(grid.scrollHeight - grid.clientHeight, target - HOUR_PX));
  }, [earliestTop, weekStart, startHour]);

  const timedByDate = {};
  const untimedByDate = {};
  const routineByDate = {};
  const commitmentByDate = {};
  for (const date of dates) {
    timedByDate[date] = [];
    untimedByDate[date] = [];
    routineByDate[date] = [];
    commitmentByDate[date] = [];
  }
  for (const occurrence of occurrences ?? []) {
    for (const segment of occurrenceSegments(occurrence)) {
      if (!(segment.date in routineByDate)) continue;
      const clamped = clampSegment(segment, startHour);
      if (clamped) routineByDate[segment.date].push({ occurrence, segment: clamped });
    }
  }
  for (const date of dates) {
    routineByDate[date] = assignLanes(routineByDate[date]);
  }
  /*
   * 약속도 같은 조각내기를 쓴다 — 자정을 넘기면 두 날에 걸쳐 그려야 하는 것이 똑같다.
   * 다른 것은 클릭이 열린다는 점뿐이다(반복 일정은 행이 없어 열 상세가 없다).
   */
  for (const commitment of commitments ?? []) {
    for (const segment of occurrenceSegments(commitment)) {
      if (!(segment.date in commitmentByDate)) continue;
      const clamped = clampSegment(segment, startHour);
      if (clamped) commitmentByDate[segment.date].push({ commitment, segment: clamped });
    }
  }
  for (const item of items) {
    if (!item.scheduledDate || !(item.scheduledDate in timedByDate)) continue;
    if (item.startTime && item.endTime) timedByDate[item.scheduledDate].push(item);
    else untimedByDate[item.scheduledDate].push(item);
  }

  /**
   * 끌어놓은 자리. 격자 좌표 -> (요일, 15분 단위로 스냅한 시작 분). 초안과 확정 일정이 같이 쓴다.
   *
   * 요일은 실제 요일 칸의 자리로 고른다. 격자 폭을 7로 나누면 왼쪽 시각 칸(46px)만큼 어긋나서,
   * 칸의 오른쪽 끝에 놓은 블록이 다음 날로 넘어갔다.
   */
  const dropTargetOf = (event, offsetY) => {
    const grid = gridRef.current;
    if (!grid) return null;
    const rect = grid.getBoundingClientRect();
    const relY = event.clientY - rect.top + grid.scrollTop - offsetY;

    const columns = [...grid.querySelectorAll('.week-grid-col')];
    let dayIndex = columns.findIndex((col) => event.clientX < col.getBoundingClientRect().right);
    if (dayIndex === -1) dayIndex = dates.length - 1;

    const rawMinutes = startHour * 60 + (relY / HOUR_PX) * 60;
    return { date: dates[dayIndex], snapped: Math.round(rawMinutes / SNAP_MINUTES) * SNAP_MINUTES };
  };

  /** 초안 카드를 놓았다. 서버는 바뀌지 않는다 — 초안 상태만 바뀐다. */
  const dropCard = (event, card) => {
    const target = dropTargetOf(event, dragRef.current?.offsetY ?? 0);
    if (!target) return;
    const duration = card.startTime && card.endTime
      ? spanMinutes(card.startTime, card.endTime)
      : (card.expectedMinutes || 30);
    // 끌어 놓을 수 있는 시작은 격자 안이다. 길이는 그대로 두고, 끝이 자정을 넘으면 다음 날 시각으로 적는다(확정 요청이 다음 날로 보낸다).
    const start = Math.max(startHour * 60, Math.min(END_HOUR * 60 - 15, target.snapped));
    const endMinutes = start + duration;

    onPatchCard(card.proposalItemId, {
      scheduledDate: target.date,
      startTime: hhmmOf(start),
      endTime: endMinutes === END_HOUR * 60 ? '24:00' : hhmmOf(endMinutes % (24 * 60)),
      autoPlaced: false,
      placementType: 'TIME_FIXED',
    });
  };

  /*
   * 확정된 실행 조각의 끌기. 서버의 이동이 받는 것만 끌린다 — 아직 안 한(PLANNED) 항목이고 시각이 정해진 것.
   * 터치는 끌기로 잡지 않는다: 격자가 블록으로 차 있어서, 블록 위에서 미는 손가락은 스크롤이어야 한다.
   */
  const canMoveItem = (item) => Boolean(onMoveItem)
    && (item.status ?? 'PLANNED') === 'PLANNED'
    && (item.placementType ?? 'TIME_FIXED') === 'TIME_FIXED';

  const beginItemDrag = (event, item) => {
    suppressClickRef.current = false;
    if (event.pointerType === 'touch' || event.button) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const blockRect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      key: itemDragKey(item),
      offsetY: event.clientY - blockRect.top,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  };

  const passedThreshold = (event, drag) => drag.moved
    || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= DRAG_THRESHOLD_PX;

  const trackItemDrag = (event, item) => {
    const drag = dragRef.current;
    if (!drag || drag.key !== itemDragKey(item) || drag.moved) return;
    if (!passedThreshold(event, drag)) return;
    drag.moved = true;
    setDraggingId(drag.key);
  };

  const endItemDrag = (event, item) => {
    const drag = dragRef.current;
    if (!drag || drag.key !== itemDragKey(item)) return;
    dragRef.current = null;
    setDraggingId(null);
    // 거의 안 움직였으면 누른 것이다 — 뒤따르는 click이 상세를 연다.
    if (!passedThreshold(event, drag)) return;
    suppressClickRef.current = true;

    const target = dropTargetOf(event, drag.offsetY);
    if (!target) return;
    const duration = spanMinutes(item.startTime, item.endTime);
    // 길이는 그대로 두고 그날 안에 놓는다. 서버의 이동은 끝이 자정을 넘는 시각을 받지 않아서, 늦게 놓으면 24:00에 끝나게 당긴다.
    const start = Math.max(startHour * 60, Math.min(END_HOUR * 60 - duration, target.snapped));
    const startTime = hhmmOf(start);
    const endTime = hhmmOf((start + duration) % (24 * 60));
    // 제자리에 다시 놓은 것은 이동이 아니다(서버도 거절한다).
    if (target.date === item.scheduledDate && startTime === item.startTime && endTime === item.endTime) return;
    onMoveItem(item, { toDate: target.date, startTime, endTime });
  };

  /*
   * ===== 길이 바꾸기 =====
   *
   * 블록의 위·아래 끝에 얇은 손잡이를 둔다. 손잡이를 잡으면 블록 끌기는 시작되지 않고(전파를 끊는다), 잡지 않은 쪽
   * 끝은 그대로 둔 채 잡은 쪽만 15분 단위로 따라온다. 터치는 끌기와 같은 이유로 잡지 않는다.
   *
   * spec = { key, startMin, endMin, canStart, canEnd, minStart?, onCommit({ startMin, endMin }) } — 그 하루 칸 안의 분이다.
   */
  const pointerMinutes = (event) => {
    const grid = gridRef.current;
    if (!grid) return null;
    const rect = grid.getBoundingClientRect();
    const raw = startHour * 60 + ((event.clientY - rect.top + grid.scrollTop) / HOUR_PX) * 60;
    return Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
  };

  const resizedRange = (event, drag) => {
    const at = pointerMinutes(event);
    if (at == null) return { startMin: drag.startMin, endMin: drag.endMin };
    if (drag.edge === 'start') {
      const earliest = Math.max(startHour * 60, drag.minStart ?? 0);
      const latest = drag.endMin - MIN_BLOCK_MINUTES;
      return { startMin: Math.max(earliest, Math.min(latest, at)), endMin: drag.endMin };
    }
    return {
      startMin: drag.startMin,
      endMin: Math.min(DAY_MINUTES, Math.max(drag.startMin + MIN_BLOCK_MINUTES, at)),
    };
  };

  const beginResize = (event, spec, edge) => {
    if (event.pointerType === 'touch' || event.button) return;
    // 블록의 끌어 옮기기가 같이 시작되지 않게 한다.
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    suppressClickRef.current = false;
    resizeRef.current = {
      key: spec.key, edge, startMin: spec.startMin, endMin: spec.endMin, minStart: spec.minStart ?? null,
    };
    setResizePreview({ key: spec.key, startMin: spec.startMin, endMin: spec.endMin });
  };

  const trackResize = (event, spec) => {
    const drag = resizeRef.current;
    if (!drag || drag.key !== spec.key) return;
    const next = resizedRange(event, drag);
    setResizePreview((prev) => (prev?.key === spec.key && prev.startMin === next.startMin && prev.endMin === next.endMin
      ? prev
      : { key: spec.key, ...next }));
  };

  const endResize = (event, spec) => {
    const drag = resizeRef.current;
    if (!drag || drag.key !== spec.key) return;
    resizeRef.current = null;
    setResizePreview(null);
    const next = resizedRange(event, drag);
    // 길이가 그대로면 누른 것이다 — 뒤따르는 click이 예전처럼 상세를 연다.
    if (next.startMin === drag.startMin && next.endMin === drag.endMin) return;
    suppressClickRef.current = true;
    spec.onCommit(next);
  };

  const cancelResize = () => {
    resizeRef.current = null;
    setResizePreview(null);
  };

  /** 지금 그릴 구간. 길이를 바꾸는 중이거나 범위를 고르는 중이면 그 값, 아니면 원래 값. */
  const shownRange = (key, startMin, endMin) => {
    if (resizePreview?.key === key) return { startMin: resizePreview.startMin, endMin: resizePreview.endMin, resizing: true };
    if (routineChoice?.key === key) return { startMin: routineChoice.startMin, endMin: routineChoice.endMin, resizing: true };
    return { startMin, endMin, resizing: false };
  };

  /** 블록 안에 넣는 위·아래 손잡이. 화면 읽기에는 내놓지 않는다 — 같은 일은 아래 목록의 시각 입력으로 할 수 있다. */
  const resizeHandles = (spec) => ['start', 'end']
    .filter((edge) => (edge === 'start' ? spec.canStart : spec.canEnd))
    .map((edge) => (
      <span
        key={edge}
        className={`grid-block-resize is-${edge}`}
        data-resize={edge}
        aria-hidden="true"
        onPointerDown={(e) => beginResize(e, spec, edge)}
        onPointerMove={(e) => trackResize(e, spec)}
        onPointerUp={(e) => endResize(e, spec)}
        onPointerCancel={cancelResize}
      />
    ));

  /** 끌거나 길이를 바꾼 직후 따라오는 click은 삼킨다. 그 밖의 click만 fn으로 간다. */
  const clickUnlessDragged = (fn) => (event) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    fn?.(event);
  };

  /*
   * ===== 끌어서 고르기(재계획 범위 선택) =====
   *
   * 바탕화면에서 폴더를 고르는 것과 같다. 빈 곳에서 누르고 끌면 네모가 생기고, 네모에 걸린 계획 항목이 골라진다.
   * 블록 위에서 시작한 끌기는 예전 그대로 옮기기다(여기까지 오지 않는다). Ctrl·Shift를 누른 채면 고른 것에 더한다.
   * 터치는 잡지 않는다 — 격자 위에서 미는 손가락은 스크롤이어야 한다.
   */
  const pickable = (item) => Boolean(picking) && (picking.canPick ? picking.canPick(item) : true);
  const pickedCount = picking?.pickedIds?.size ?? 0;

  /** 고르기로 처리했으면 true. 고른 것이 하나도 없을 때의 그냥 누르기는 예전처럼 상세를 연다. */
  const pickClick = (event, item) => {
    if (!pickable(item)) return false;
    const withKey = event?.ctrlKey || event?.metaKey || event?.shiftKey;
    if (!withKey && pickedCount === 0) return false;
    picking.onToggle(item);
    return true;
  };

  const bandBox = (b) => ({
    left: Math.min(b.x0, b.x1), top: Math.min(b.y0, b.y1),
    width: Math.abs(b.x1 - b.x0), height: Math.abs(b.y1 - b.y0),
  });

  const bandHitIds = (b) => {
    const grid = gridRef.current;
    const hits = new Set();
    if (!grid) return hits;
    const rect = grid.getBoundingClientRect();
    const box = bandBox(b);
    const left = rect.left + box.left;
    const top = rect.top + box.top - grid.scrollTop;
    grid.querySelectorAll('[data-pick-id]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.left < left + box.width && r.right > left && r.top < top + box.height && r.bottom > top) {
        hits.add(Number(el.dataset.pickId));
      }
    });
    return hits;
  };

  const bandPoint = (event) => {
    const grid = gridRef.current;
    const rect = grid.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(grid.clientWidth, event.clientX - rect.left)),
      y: Math.max(0, Math.min(grid.scrollHeight, event.clientY - rect.top + grid.scrollTop)),
    };
  };

  const beginBand = (event) => {
    if (!picking || event.pointerType === 'touch' || event.button) return;
    if (event.target.closest('.grid-block, .grid-resize-choice, .grid-add-form, .rel-bubble, .rel-mark')) return;
    const grid = gridRef.current;
    if (!grid) return;
    // 스크롤 막대를 잡은 것은 건드리지 않는다.
    if (event.clientX > grid.getBoundingClientRect().left + grid.clientWidth) return;
    grid.setPointerCapture?.(event.pointerId);
    const p = bandPoint(event);
    bandRef.current = {
      x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false,
      startX: event.clientX, startY: event.clientY,
      additive: event.ctrlKey || event.metaKey || event.shiftKey,
    };
  };

  const trackBand = (event) => {
    const b = bandRef.current;
    if (!b) return;
    if (!b.moved && Math.hypot(event.clientX - b.startX, event.clientY - b.startY) < DRAG_THRESHOLD_PX) return;
    b.moved = true;
    // 위·아래 끝 가까이로 끌면 격자가 따라 움직인다.
    const grid = gridRef.current;
    const rect = grid.getBoundingClientRect();
    if (event.clientY > rect.bottom - 24) grid.scrollTop += 14;
    else if (event.clientY < rect.top + 24) grid.scrollTop -= 14;
    const p = bandPoint(event);
    b.x1 = p.x;
    b.y1 = p.y;
    setBand(bandBox(b));
    setBandHits(bandHitIds(b));
  };

  const endBand = (event) => {
    const b = bandRef.current;
    if (!b) return;
    // 뗀 자리까지 반영한다(빠르게 끌어 이동 이벤트가 드문 경우에도 범위가 맞게).
    if (event?.type === 'pointerup'
      && (b.moved || Math.hypot(event.clientX - b.startX, event.clientY - b.startY) >= DRAG_THRESHOLD_PX)) {
      b.moved = true;
      const p = bandPoint(event);
      b.x1 = p.x;
      b.y1 = p.y;
    }
    bandRef.current = null;
    setBand(null);
    setBandHits(null);
    if (!b.moved) {
      // 빈 곳을 그냥 누르면 고른 것을 푼다(바탕화면과 같다).
      if (!b.additive && pickedCount > 0) picking.onClear?.();
      return;
    }
    const ids = bandHitIds(b);
    picking.onBand(items.filter((i) => ids.has(i.executionItemId)), b.additive);
  };

  /** 고르기 상태를 블록·칩의 class로. */
  const pickClass = (item) => {
    if (!picking) return '';
    const id = item.executionItemId;
    return `${picking.pickedIds.has(id) ? ' is-picked' : ''}${bandHits?.has(id) ? ' is-band-hit' : ''}${picking.overdueIds?.has(id) ? ' is-overdue' : ''}`;
  };

  /** 기간 끝 고르기: 고른 것이 있을 때만 날짜 머리가 눌린다. */
  const rangePicking = pickedCount > 0 && Boolean(picking?.onPickEnd);
  const inRange = (date) => rangePicking && date >= picking.rangeStart && date <= picking.rangeEnd;
  const rangeClass = (date) => `${inRange(date) ? ' in-range' : ''}${rangePicking && date === picking.rangeEnd ? ' is-range-end' : ''}`;

  /** 약속·반복 일정 조각의 길이 변경 결과 — 건드린 쪽 끝만 새 시각이고 나머지는 원래 값 그대로다. */
  const segmentRangeAfter = (source, segment, next) => ({
    startAt: next.startMin !== minutesOf(segment.startTime) ? dateTimeOf(segment.date, next.startMin) : source.startAt,
    endAt: next.endMin !== minutesOf(segment.endTime) ? dateTimeOf(segment.date, next.endMin) : source.endAt,
  });

  /**
   * 빈 칸 우클릭 → 그 자리(15분 단위로 내림)에 더할 항목을 적는 칸. 블록 위의 우클릭은 건드리지 않는다.
   * 자정 넘김은 받지 않는다 — 입력 칸의 길이가 그날 24:00까지로 잘린다.
   */
  const openAddForm = (event, date, dayIndex) => {
    if (!onAddDraft) return;
    if (event.target.closest('.grid-block, .grid-add-form, .grid-resize-choice, .rel-bubble, .rel-mark')) return;
    const grid = gridRef.current;
    if (!grid) return;
    event.preventDefault();
    const rect = grid.getBoundingClientRect();
    const raw = startHour * 60 + ((event.clientY - rect.top + grid.scrollTop) / HOUR_PX) * 60;
    const floored = Math.floor(raw / SNAP_MINUTES) * SNAP_MINUTES;
    const startMin = Math.max(startHour * 60, Math.min(DAY_MINUTES - SNAP_MINUTES, floored));
    setAddForm({ date, startMin, alignRight: dayIndex >= dates.length - 2 });
  };

  const submitAddForm = ({ title, minutes }) => {
    const form = addForm;
    if (!form) return;
    setAddForm(null);
    const endMin = Math.min(DAY_MINUTES, form.startMin + minutes);
    onAddDraft({ date: form.date, startTime: hhmmOf(form.startMin), endTime: labelOfMinutes(endMin), title });
  };

  const chooseRoutineScope = (scope) => {
    const choice = routineChoice;
    if (!choice) return;
    setRoutineChoice(null);
    onResizeOccurrence(choice.occurrence, { startAt: choice.startAt, endAt: choice.endAt, scope });
  };

  return (
    <div className="week-grid-wrap">
      <div className="week-grid-head">
        <div className="week-grid-gutter" />
        {dates.map((date) => {
          const cls = `week-grid-day${date === todayDate ? ' is-today' : ''}${rangeClass(date)}`;
          const label = (
            <>
              <span className="week-grid-dow">{weekdayKo(date)}</span>
              <span className="week-grid-date">{formatDateShort(date)}</span>
              {rangePicking && date === picking.rangeEnd && <span className="week-grid-range-flag">여기까지</span>}
            </>
          );
          // 고른 것이 있으면 오늘 이후의 날짜 머리를 눌러 재계획 기간의 끝을 정한다.
          return rangePicking && date >= picking.rangeStart ? (
            <button key={date} type="button" className={`${cls} is-range-pick`}
              aria-pressed={date === picking.rangeEnd}
              title={`${formatDateShort(date)}까지 다시 배치`}
              onClick={() => picking.onPickEnd(date)}>
              {label}
            </button>
          ) : (
            <div key={date} className={cls}>{label}</div>
          );
        })}
      </div>

      <div className="week-grid-allday">
        <div className="week-grid-gutter">시각 미정</div>
        {dates.map((date) => (
          <div key={date} className="week-grid-allday-cell">
            {untimedByDate[date].map((item) => (
              <button key={item.executionItemId} type="button" className={`allday-chip${pickClass(item)}${leavingClass(item)}`}
                aria-pressed={picking ? picking.pickedIds.has(item.executionItemId) : undefined}
                onMouseEnter={leavingById.has(item.executionItemId) ? () => changePreview.onHover?.(leavingById.get(item.executionItemId).key) : undefined}
                onMouseLeave={leavingById.has(item.executionItemId) ? () => changePreview.onHover?.(null) : undefined}
                onClick={(e) => { if (!pickClick(e, item)) onSelectItem?.(item); }}
                title={leavingLabel(item) ? `${item.title} ${leavingLabel(item)}` : item.title}>
                {item.title}
                {leavingLabel(item) && <span className="allday-chip-to"> {leavingLabel(item)}</span>}
              </button>
            ))}
            {draftCards
              .filter((c) => c.operation === 'CREATE' && c.scheduledDate === date && !c.startTime)
              .map((card) => (
                <span key={card.proposalItemId} className="allday-chip is-draft" title={card.title}>
                  <Sparkles size={11} /> {card.title}
                </span>
              ))}
            {/* 변경 제안: 시각 없이 날짜만 옮기는 것의 새 자리. 누르면 그 변경을 빼거나 다시 넣는다. */}
            {weekUntimedMoves.filter((m) => m.to.date === date).map((move) => (
              <button key={`chg-${move.key}`} type="button"
                className={`allday-chip is-draft is-change${move.selected ? '' : ' is-excluded'}${changePreview.hoverKey === move.key ? ' is-linked' : ''}`}
                aria-pressed={move.selected} disabled={changePreview.working}
                title={`${move.title} — ${move.selected ? '누르면 이 변경을 빼요' : '누르면 다시 넣어요'}`}
                onMouseEnter={() => changePreview.onHover?.(move.key)}
                onMouseLeave={() => changePreview.onHover?.(null)}
                onClick={() => changePreview.onToggle?.(move)}>
                <Sparkles size={11} /> {move.title}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* 새로 누르는 순간 "직후의 click을 삼킨다"는 표시를 지운다 — click이 오지 않은 채 남으면 다음 누름을 삼킨다. */}
      <div className={`week-grid-body${band ? ' is-banding' : ''}`} ref={gridRef}
        onPointerDownCapture={() => { suppressClickRef.current = false; }}
        onPointerDown={beginBand} onPointerMove={trackBand} onPointerUp={endBand} onPointerCancel={endBand}>
        {band && <div className="grid-band" style={band} aria-hidden="true" />}
        <div className="week-grid-gutter" style={{ height: gridHeight }}>
          {Array.from({ length: END_HOUR - startHour }, (_, i) => (
            <div key={i} className="week-grid-hour-label" style={{ top: i * HOUR_PX }}>
              {String(startHour + i).padStart(2, '0')}
            </div>
          ))}
        </div>

        {dates.map((date, dayIndex) => (
          <div key={date} className={`week-grid-col${date === todayDate ? ' is-today' : ''}${rangeClass(date)}`} style={{ height: gridHeight }}
            onContextMenu={onAddDraft ? (e) => openAddForm(e, date, dayIndex) : undefined}>
            {Array.from({ length: END_HOUR - startHour }, (_, i) => (
              <div key={i} className="week-grid-line" style={{ top: i * HOUR_PX }} />
            ))}

            {/*
              반복 일정은 실행 조각과 형태로 구분한다 — 행이 없는 값이라 클릭할 상세도 없고,
              끌어 옮길 수도 없다. 색만으로 나누지 않는 것은 이 화면 전체의 규칙이다.
            */}
            {routineByDate[date].map(({ occurrence, segment, lane, laneCount }, index) => {
              const key = `ro-${occurrence.routineId}-${occurrence.sourceDate}-${segment.date}`;
              const startMin = minutesOf(segment.startTime);
              const endMin = minutesOf(segment.endTime);
              const shown = shownRange(key, startMin, endMin);
              const resizable = Boolean(onResizeOccurrence);
              const spec = {
                key,
                startMin,
                endMin,
                canStart: resizable && segment.hasStart,
                canEnd: resizable && segment.hasEnd,
                onCommit: (next) => {
                  const range = segmentRangeAfter(occurrence, segment, next);
                  // 이미 그 주만 옮겨 온 발생분은 규칙이 아니라 그 예외의 시각이다 — 물을 것 없이 그날만 바꾼다.
                  if (occurrence.moved) {
                    onResizeOccurrence(occurrence, { ...range, scope: 'ONCE' });
                    return;
                  }
                  setRoutineChoice({ key, occurrence, date, ...next, ...range });
                },
              };
              return (
                <div
                  key={`${key}-${index}`}
                  className={`grid-block is-routine${shown.resizing ? ' is-resizing' : ''}`}
                  title={`${occurrence.title}${occurrence.location ? ` · ${occurrence.location}` : ''}`}
                  style={{
                    top: topOfMinutes(shown.startMin, startHour),
                    height: heightOfMinutes(shown.startMin, shown.endMin),
                    left: `calc(3px + ${lane} * (100% - 6px) / ${laneCount})`,
                    width: `calc((100% - 6px) / ${laneCount})`,
                    right: 'auto',
                  }}
                >
                  <span className="grid-block-time">
                    {shown.resizing
                      ? `${labelOfMinutes(shown.startMin)}~${labelOfMinutes(shown.endMin)}`
                      : segment.startTime}
                    {/* 같은 날 안에서 시각만 달라진 예외는 보강이 아니다(길이를 「이번만」 바꾼 것이 이렇게 저장된다). */}
                    {occurrence.moved && (
                      <span className="grid-block-badge">
                        {occurrence.startAt.slice(0, 10) === occurrence.sourceDate ? '시간 변경' : '보강'}
                      </span>
                    )}
                  </span>
                  <span className="grid-block-title">{occurrence.title}</span>
                  {occurrence.location && (
                    <span className="grid-block-place">{occurrence.location}</span>
                  )}
                  {resizeHandles(spec)}
                </div>
              );
            })}

            {/*
              반복 일정의 길이를 바꿔 놓은 직후. 블록 하나는 규칙에서 계산된 값이라 "그날만"인지 "규칙 자체"인지를
              사용자가 정해야 한다. 고르기 전에는 아무것도 저장되지 않는다.
            */}
            {routineChoice && routineChoice.date === date && (() => {
              const below = topOfMinutes(routineChoice.endMin, startHour) + 4;
              const fitsBelow = below + 58 <= gridHeight;
              return (
                <div
                  ref={choiceRef}
                  className="grid-resize-choice"
                  role="group"
                  aria-label={`${routineChoice.occurrence.title} 시간을 어디까지 바꿀지`}
                  style={{ top: fitsBelow ? below : Math.max(0, topOfMinutes(routineChoice.startMin, startHour) - 62) }}
                >
                  <span className="grid-resize-choice-range">
                    {labelOfMinutes(routineChoice.startMin)}~{labelOfMinutes(routineChoice.endMin)}
                  </span>
                  <span className="grid-resize-choice-actions">
                    <button type="button" className="is-primary" title="이 날 하루만 바꿔요"
                      onClick={() => chooseRoutineScope('ONCE')}>
                      이번만
                    </button>
                    <button type="button" title="이 반복 일정의 시각 자체를 바꿔요 — 다른 요일·다른 주도 같이 바뀌어요"
                      onClick={() => chooseRoutineScope('ALWAYS')}>
                      매주
                    </button>
                  </span>
                </div>
              );
            })()}

            {/*
              약속은 반복 일정과 같은 회색 계열이지만 클릭이 열린다 — 고칠 수 있는 행이
              실제로 있기 때문이다. 라벨로 종류를 말하는 규칙은 같다.
            */}
            {commitmentByDate[date].map(({ commitment, segment }, index) => {
              const key = `cm-${commitment.commitmentId}-${segment.date}`;
              const startMin = minutesOf(segment.startTime);
              const endMin = minutesOf(segment.endTime);
              const shown = shownRange(key, startMin, endMin);
              const resizable = Boolean(onResizeCommitment);
              const spec = {
                key,
                startMin,
                endMin,
                canStart: resizable && segment.hasStart,
                canEnd: resizable && segment.hasEnd,
                onCommit: (next) => onResizeCommitment(commitment, segmentRangeAfter(commitment, segment, next)),
              };
              return (
                <button
                  key={`${key}-${index}`}
                  type="button"
                  className={`grid-block is-commitment${shown.resizing ? ' is-resizing' : ''}`}
                  title={`${commitment.title}${commitment.locationText ? ` · ${commitment.locationText}` : ''}`}
                  style={{
                    top: topOfMinutes(shown.startMin, startHour),
                    height: heightOfMinutes(shown.startMin, shown.endMin),
                  }}
                  onClick={clickUnlessDragged(() => onSelectCommitment?.(commitment))}
                >
                  <span className="grid-block-time">
                    {shown.resizing
                      ? `${labelOfMinutes(shown.startMin)}~${labelOfMinutes(shown.endMin)}`
                      : segment.startTime}
                    <span className="grid-block-badge">약속</span>
                  </span>
                  <span className="grid-block-title">{commitment.title}</span>
                  {commitment.locationText && (
                    <span className="grid-block-place">{commitment.locationText}</span>
                  )}
                  {resizeHandles(spec)}
                </button>
              );
            })}

            {timedByDate[date].map((item) => {
              const movable = canMoveItem(item);
              const key = itemDragKey(item);
              const startMin = minutesOf(item.startTime);
              // 자정을 넘겨 끝나는 항목은 끝이 이 칸에 없다 — 24:00까지 그리고, 아래 손잡이는 달지 않는다.
              const endInDay = endInColumn(item.startTime, item.endTime);
              const shown = shownRange(key, startMin, endInDay ?? DAY_MINUTES);
              const spec = {
                key,
                startMin,
                endMin: endInDay ?? DAY_MINUTES,
                canStart: movable,
                canEnd: movable && endInDay != null,
                // 끝이 다음 날이면 시작을 그 시각보다 앞으로 당길 수 없다(하루를 넘는 길이는 서버가 받지 않는다).
                minStart: endInDay == null ? minutesOf(item.endTime) : null,
                onCommit: (next) => onMoveItem(item, {
                  toDate: item.scheduledDate,
                  startTime: hhmmOf(next.startMin),
                  endTime: endInDay == null ? item.endTime : hhmmOf(next.endMin % DAY_MINUTES),
                }),
              };
              return (
                <button
                  key={item.executionItemId}
                  type="button"
                  className={`grid-block status-${(item.status ?? 'PLANNED').toLowerCase()}${shortClass(shown)}${movable ? ' is-movable' : ''}${draggingId === key ? ' is-dragging' : ''}${shown.resizing ? ' is-resizing' : ''}${pickClass(item)}${leavingClass(item)}${relationOverlay?.openId === item.executionItemId ? ' is-rel-open' : ''}`}
                  style={{ top: topOfMinutes(shown.startMin, startHour), height: heightOfMinutes(shown.startMin, shown.endMin) }}
                  title={leavingLabel(item) ? `${item.title} ${leavingLabel(item)} (변경 제안 — 아직 적용 전)`
                    : movable ? `${item.title} — 끌어서 옮기고, 위·아래 끝을 끌어 길이를 바꿀 수 있어요` : undefined}
                  onMouseEnter={leavingById.has(item.executionItemId) ? () => changePreview.onHover?.(leavingById.get(item.executionItemId).key) : undefined}
                  onMouseLeave={leavingById.has(item.executionItemId) ? () => changePreview.onHover?.(null) : undefined}
                  data-pick-id={pickable(item) ? item.executionItemId : undefined}
                  aria-pressed={pickable(item) && pickedCount > 0 ? picking.pickedIds.has(item.executionItemId) : undefined}
                  onPointerDown={movable ? (e) => beginItemDrag(e, item) : undefined}
                  onPointerMove={movable ? (e) => trackItemDrag(e, item) : undefined}
                  onPointerUp={movable ? (e) => endItemDrag(e, item) : undefined}
                  onPointerCancel={movable ? () => { dragRef.current = null; setDraggingId(null); } : undefined}
                  onClick={clickUnlessDragged((e) => { if (!pickClick(e, item)) onSelectItem?.(item); })}
                >
                  <span className="grid-block-time">
                    {shown.resizing ? `${labelOfMinutes(shown.startMin)}~${labelOfMinutes(shown.endMin)}` : item.startTime}
                    {picking?.overdueIds?.has(item.executionItemId) && !leavingLabel(item) && <span className="grid-block-badge">지남</span>}
                    {leavingLabel(item) && <span className="grid-block-to">{leavingLabel(item)}</span>}
                  </span>
                  <span className="grid-block-title">{item.title}</span>
                  {resizeHandles(spec)}
                </button>
              );
            })}

            {/* 관계 표시·말풍선 — 블록(버튼) 안에 버튼을 넣을 수 없어 블록 옆에 따로 놓는다. */}
            {relationOverlay && placeRelationMarks(timedByDate[date], relationOverlay.marks, startHour, gridHeight).map(({ item, top, bottom, markTop }) => {
              const mark = relationOverlay.marks.get(item.executionItemId);
              const open = relationOverlay.openId === item.executionItemId;
              // 오른쪽 끝 두 칸이면 왼쪽으로 편다(격자 밖으로 나가면 가로 스크롤이 생긴다).
              const left = dayIndex >= dates.length - 2;
              // 아래로 펴면 말풍선(대략 150px)이 격자 끝을 넘는 자리면 위로 편다.
              const up = bottom + 160 > gridHeight;
              const style = up ? { bottom: gridHeight - top + 9 } : { top: bottom + 9 };
              return (
                <span key={`rel-${item.executionItemId}`}>
                  <button type="button" className={`rel-mark${mark.kept ? ' is-kept' : ''}${open ? ' is-open' : ''}`}
                    style={{ top: markTop }} aria-expanded={open} data-item-id={item.executionItemId}
                    aria-label={`${mark.text} — ${mark.title}`}
                    title={mark.kept ? `알고 둔 관계 — ${mark.title}` : `${mark.title} — 눌러서 말풍선 열기`}
                    onClick={() => relationOverlay.onMark(item.executionItemId)}>
                    {mark.text}
                  </button>
                  {open && relationOverlay.renderBubble(item, { style, flip: { left, up } })}
                </span>
              );
            })}

            {relationOverlay?.ghost && relationOverlay.ghost.date === date && (() => {
              const g = relationOverlay.ghost;
              const startMin = minutesOf(g.startTime);
              const endMin = endInColumn(g.startTime, g.endTime) ?? DAY_MINUTES;
              return (
                <div className={`grid-block is-draft rel-ghost${shortClass({ startMin, endMin })}`}
                  style={{ top: topOfMinutes(startMin, startHour), height: heightOfMinutes(startMin, endMin) }}
                  title={`${g.title} — AI가 고른 자리(아직 옮기지 않았어요)`}>
                  <span className="grid-block-time"><Sparkles size={10} /> {g.startTime}</span>
                  <span className="grid-block-title">여기로? · {g.title}</span>
                </div>
              );
            })()}

            {draftCards
              .filter((c) => c.operation === 'CREATE' && c.scheduledDate === date && c.startTime && c.endTime)
              .map((card) => {
                const editable = Boolean(onPatchCard) && !card.excluded;
                const key = cardDragKey(card);
                const startMin = minutesOf(card.startTime);
                const endInDay = endInColumn(card.startTime, card.endTime);
                const shown = shownRange(key, startMin, endInDay ?? DAY_MINUTES);
                const spec = {
                  key,
                  startMin,
                  endMin: endInDay ?? DAY_MINUTES,
                  canStart: editable,
                  canEnd: editable && endInDay != null,
                  minStart: endInDay == null ? minutesOf(card.endTime) : null,
                  // 초안은 서버를 건드리지 않는다 — 끌어 옮길 때와 같이 초안 상태만 바뀐다.
                  onCommit: (next) => {
                    const startTime = hhmmOf(next.startMin);
                    const endTime = endInDay == null ? card.endTime : labelOfMinutes(next.endMin);
                    onPatchCard(card.proposalItemId, {
                      startTime,
                      endTime,
                      expectedMinutes: spanMinutes(startTime, endTime),
                      autoPlaced: false,
                      placementType: 'TIME_FIXED',
                    });
                  },
                };
                const mine = Boolean(card.userAdded);
                return (
                  <div
                    key={card.proposalItemId}
                    className={`grid-block is-draft${mine ? ' is-mine' : ''}${shortClass(shown)}${onPatchCard ? '' : ' is-readonly'}${card.excluded ? ' is-excluded' : ''}${draggingId === key ? ' is-dragging' : ''}${shown.resizing ? ' is-resizing' : ''}`}
                    style={{ top: topOfMinutes(shown.startMin, startHour), height: heightOfMinutes(shown.startMin, shown.endMin) }}
                    role={onPatchCard ? 'button' : undefined}
                    tabIndex={onPatchCard ? 0 : undefined}
                    title={onPatchCard
                      ? `${card.title} — 끌어서 옮기고, 위·아래 끝을 끌어 길이를 바꿀 수 있어요`
                      : `${card.title} · ${card.startTime}~${card.endTime}`}
                    onPointerDown={(e) => {
                      // onPatchCard가 없으면 보기 전용이다(계획 탭 미리보기). 오른쪽 버튼은 끌기가 아니다.
                      if (card.excluded || !onPatchCard || e.button) return;
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      const blockRect = e.currentTarget.getBoundingClientRect();
                      dragRef.current = { key, offsetY: e.clientY - blockRect.top };
                      setDraggingId(key);
                    }}
                    onPointerUp={(e) => {
                      if (dragRef.current?.key !== key) return;
                      dropCard(e, card);
                      dragRef.current = null;
                      setDraggingId(null);
                    }}
                  >
                    <span className="grid-block-time">
                      {mine ? <span className="grid-block-badge is-mine">직접</span> : <Sparkles size={10} />}{' '}
                      {shown.resizing ? `${labelOfMinutes(shown.startMin)}~${labelOfMinutes(shown.endMin)}` : card.startTime}
                    </span>
                    <span className="grid-block-title">{card.title}</span>
                    {mine && onToggleCard && (
                      <button type="button" className={`grid-block-mine-toggle${card.excluded ? ' is-undo' : ''}`}
                        aria-label={card.excluded ? `${card.title} 되돌리기` : `${card.title} 빼기`}
                        title={card.excluded ? '되돌리기' : '초안에서 빼기'}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => { e.stopPropagation(); onToggleCard(card.proposalItemId); }}>
                        {card.excluded ? <><RotateCcw size={11} /> 되돌리기</> : <X size={11} />}
                      </button>
                    )}
                    {resizeHandles(spec)}
                  </div>
                );
              })}

            {/* 변경 제안의 옮기기 — 새 자리를 점선 블록으로. 누르면 그 변경을 빼거나 다시 넣는다. */}
            {weekMoves.filter((m) => m.to.date === date).map((move) => {
              const startMin = minutesOf(move.to.startTime);
              const endMin = endInColumn(move.to.startTime, move.to.endTime) ?? DAY_MINUTES;
              const fromText = `${move.from.date === date ? '같은 날' : formatDateShort(move.from.date)} ${move.from.startTime ?? '시각 미정'}에서`;
              return (
                <button
                  key={`chg-${move.key}`}
                  type="button"
                  className={`grid-block is-draft is-change is-readonly${shortClass({ startMin, endMin })}${move.selected ? '' : ' is-excluded'}${changePreview.hoverKey === move.key ? ' is-linked' : ''}`}
                  style={{ top: topOfMinutes(startMin, startHour), height: heightOfMinutes(startMin, endMin) }}
                  aria-pressed={move.selected}
                  disabled={changePreview.working}
                  title={`${move.title} · ${move.to.startTime}~${labelOfMinutes(endMin)} (${fromText}) — ${move.selected ? '누르면 이 변경을 빼요' : '누르면 다시 넣어요'}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseEnter={() => changePreview.onHover?.(move.key)}
                  onMouseLeave={() => changePreview.onHover?.(null)}
                  onClick={() => changePreview.onToggle?.(move)}
                >
                  <span className="grid-block-time"><Sparkles size={10} /> {move.to.startTime}</span>
                  <span className="grid-block-title">{move.title}</span>
                </button>
              );
            })}

            {addForm?.date === date && (
              <AddDraftForm
                key={`${addForm.date}-${addForm.startMin}`}
                startMin={addForm.startMin}
                startHour={startHour}
                alignRight={addForm.alignRight}
                onSubmit={submitAddForm}
                onCancel={() => setAddForm(null)}
              />
            )}

            {/* 옮기자는 제안: 원래 자리는 흐리게, 새 자리는 초안으로 */}
            {draftCards
              .filter((c) => c.operation === 'MOVE' && c.scheduledDate === date && !c.excluded)
              .map((card) => (
                <div key={`mv-${card.proposalItemId}`} className="grid-block is-draft is-move"
                  style={{ top: 4, height: 34 }}>
                  <span className="grid-block-title"><Sparkles size={10} /> {card.title} (여기로 옮기기)</span>
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 더하기 칸에서 고르는 길이(분). */
const ADD_LENGTHS = [30, 60, 90, 120];

/**
 * 빈 칸 우클릭으로 여는 「초안에 더하기」. 자리에 흐린 블록이 미리 서고, 그 아래에 제목·길이를 적는다.
 * Enter로 더하고 Esc·바깥 누르기로 닫는다. 길이는 그날 24:00까지로 잘린다.
 */
function AddDraftForm({ startMin, startHour, alignRight, onSubmit, onCancel }) {
  const room = DAY_MINUTES - startMin;
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(Math.min(60, room));
  const formRef = useRef(null);
  const cancelRef = useRef(onCancel);
  useEffect(() => { cancelRef.current = onCancel; });

  useEffect(() => {
    const onDown = (e) => { if (!formRef.current?.contains(e.target)) cancelRef.current?.(); };
    const onKey = (e) => { if (e.key === 'Escape') cancelRef.current?.(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const endMin = startMin + minutes;
  const submit = (e) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onSubmit({ title: trimmed, minutes });
  };

  return (
    <>
      <div className="grid-block is-draft is-mine is-ghost" aria-hidden="true"
        style={{ top: topOfMinutes(startMin, startHour), height: heightOfMinutes(startMin, endMin) }}>
        <span className="grid-block-time">{labelOfMinutes(startMin)}~{labelOfMinutes(endMin)}</span>
        <span className="grid-block-title">{title || '새 항목'}</span>
      </div>
      <form ref={formRef} className={`grid-add-form${alignRight ? ' is-right' : ''}`}
        style={{ top: topOfMinutes(endMin, startHour) + 4 }}
        aria-label="초안에 내 항목 더하기" onSubmit={submit}>
        <p className="grid-add-form-head">{labelOfMinutes(startMin)}부터 초안에 더하기</p>
        <input className="grid-add-form-title" autoFocus value={title} placeholder="무엇을 할까요?"
          aria-label="더할 항목 제목" maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid-add-form-lengths" role="group" aria-label="길이">
          {ADD_LENGTHS.filter((m) => m <= room).map((m) => (
            <button key={m} type="button" aria-pressed={minutes === m}
              className={minutes === m ? 'is-on' : ''} onClick={() => setMinutes(m)}>
              {m < 60 ? `${m}분` : `${m / 60}시간`.replace('.5시간', '시간 반')}
            </button>
          ))}
        </div>
        <div className="grid-add-form-actions">
          <button type="button" className="grid-add-form-cancel" onClick={onCancel}>취소</button>
          <button type="submit" className="grid-add-form-ok" disabled={!title.trim()}>더하기</button>
        </div>
      </form>
    </>
  );
}
