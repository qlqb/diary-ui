/**
 * 오른쪽 AI 패널. 부가 기능이 아니라 이 앱의 주요 조작 방법 중 하나다.
 *
 * 항상 열려 있고, 지금 보고 있는 화면에 따라 참고 범위(scope)가 달라진다. 같은 프로젝트를
 * 다시 열면 그 프로젝트에서 하던 대화를 이어간다.
 *
 * 이 패널이 하지 않는 일:
 * - 제안 카드를 여기서 편집하지 않는다. 초안이 만들어지면 오늘/일정 화면에 ghost로 나타나고
 *   편집과 적용도 거기서 한다. 여기는 "왜 이렇게 제안했는지"와 "사용자와 조정하는 대화"만 맡는다.
 * - 사용자에게 대화 모드/제안 모드 스위치를 노출하지 않는다. 입력창과 전송 버튼은 하나뿐이다.
 * - 내부 Agent 이름을 드러내지 않는다. 사용자는 그냥 AI와 이야기한다.
 *
 * "새 대화"는 화면만 지우는 게 아니라 이후 메시지에서 이전 대화 기록을 참고하지 않는다는 뜻이다.
 * 첫 메시지를 실제로 보낼 때만 서버에 대화가 생기므로, 아무것도 보내지 않고 옮겨 다녀도 빈
 * 대화가 쌓이지 않는다.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles, Loader2, Send, List, Plus, MessageCircle, ArrowLeft, PanelRightClose, CircleCheck, Trash2,
  ImagePlus, FolderOpen, ListChecks, BrainCircuit, BookOpen, CalendarDays,
} from 'lucide-react';
import {
  conversationAPI, proposalAPI, contextSuggestionAPI, scheduleSuggestionAPI, changeBundleAPI, scheduleImportAPI, planAPI,
  consultContextAPI, consultPhotoAPI, materialStoreAPI,
} from '../api/api.js';
import ConsultPhotoTray from './ConsultPhotoTray.jsx';
import OpeningQuestions from './OpeningQuestions.jsx';
import { photoTopicText } from '../lib/studyLabels.js';
import { useConsultPhotos } from './useConsultPhotos.js';
import { shrinkImageToFit } from '../lib/shrinkImage.js';
import ScheduleSuggestionCard from './ScheduleSuggestionCard.jsx';
import ChangeBundleCard from './ChangeBundleCard.jsx';
import { dropBundle, keepConversation } from './changePreviewStore.js';
import ScheduleImportReviewModal from './ScheduleImportReviewModal.jsx';
import ConsultQuestionCard from './ConsultQuestionCard.jsx';
import ConsultUnderstandingCard from './ConsultUnderstandingCard.jsx';
import ConsultEvidence from './ConsultEvidence.jsx';
import { evidenceOf } from './consultLabels.js';
import { planStageLabel } from './consultLabels.js';
import { isDismissed } from './dismissedDrafts.js';
import { PLAN_INTENSITY_LABEL } from '../types/execution.js';

import { ActionIcon, Badge, Button, Textarea } from '@mantine/core';
/** 화면별 추천 질문. 지금 이 화면에서 실제로 할 수 있는 것만 보여준다. */
const SUGGESTED_PROMPTS = {
  today: ['지금부터 뭐부터 하면 좋을까?', '오늘 너무 피곤해. 남은 걸 줄여줘'],
  schedule: ['이번 주 계획 짜줘', '이번 주에 빈 시간이 언제야?'],
  project: ['이 주제 어디부터 시작하면 좋을까?', '오늘 30분만 해보고 싶어'],
  consult: ['이번 주 계획을 같이 짜줘', '어디서부터 시작하면 좋을지 모르겠어'],
  study: ['어디서부터 볼지 같이 정하자', '개념부터 짧게 짚어줘', '풀고 나서 풀이를 봐줘'],
  all: ['요즘 뭐부터 정리하면 좋을까?', '이번 주에 뭘 챙겨야 해?'],
};

/**
 * 보내지 않은 입력을 대화마다 세션에 남긴다. 새로고침으로 쓰던 글이 사라지지 않게 하려는 것이고,
 * 탭을 닫으면 같이 사라진다(sessionStorage). 저장은 사용자가 직접 친 순간에만 한다 — 화면 전환이
 * 입력창을 비우는 것까지 받아 적으면 다른 대화에 남겨 둔 글을 덮어쓴다.
 */
const INPUT_DRAFT_PREFIX = 'ai.input.';
function inputDraftKey(conversationId, scopeKey) {
  return `${INPUT_DRAFT_PREFIX}${conversationId != null ? `c:${conversationId}` : `new:${scopeKey}`}`;
}
function readInputDraft(key) {
  try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; }
}
function writeInputDraft(key, text) {
  try {
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch { /* 세션 저장은 보조 수단이다 */ }
}

/** 이만큼 이내면 "바닥 근처"로 본다. 위로 올려 읽는 중이면 새 글이 와도 끌어내리지 않는다. */
const NEAR_BOTTOM_PX = 80;

/**
 * 상담 턴이 실어 온 부가 정보(질문·이해한 내용·방향)를 화면 상태로 옮긴다. 서버가 아직 이 필드를
 * 모르면 전부 없다 — 있는 것만 그린다.
 */
function consultOf(payload) {
  const consult = payload?.consult;
  if (!consult || typeof consult !== 'object') return null;
  return {
    question: consult.question?.text ? consult.question : null,
    understanding: Array.isArray(consult.understanding) ? consult.understanding : [],
    direction: consult.direction?.after ? consult.direction : null,
    // (2026-12-07) 이번 턴에 있던 기억이 바뀐 일(바꿈·둘 다 남김·거둠). 서버가 실제로 한 결과다.
    changes: Array.isArray(consult.changes) ? consult.changes : [],
  };
}

/**
 * 화면에 그리지 않는 기억 후보.
 * (2026-11-28) 예전에는 CONFIRM("이 정보, 지금도 맞나요?")·MARK_STALE("다시 확인이 필요할 수 있어요") 카드도 띄웠다.
 * 답해도 계획에 쓰는 정보가 바뀌지 않는 질문이라 이제 그리지 않는다. 저장이 일어나는 ADD·SUPERSEDE·ARCHIVE만 남긴다.
 */
const HIDDEN_CONTEXT_OPERATIONS = new Set(['CONFIRM', 'MARK_STALE']);

function contextSuggestionCopy(operation) {
  switch (operation) {
    case 'ADD':
      return { heading: '새로 기억할 정보가 있어요', primaryLabel: '기억해두기', secondaryLabel: '저장하지 않기' };
    case 'SUPERSEDE':
      return { heading: '전에 알던 것과 달라진 것 같아요', primaryLabel: '새 정보로 바꾸기', secondaryLabel: '그대로 두기' };
    case 'ARCHIVE':
      return { heading: '이 정보를 더 이상 쓰지 않을까요?', primaryLabel: '더 이상 사용 안 함', secondaryLabel: '계속 사용' };
    default:
      return { heading: '생활 정보가 달라진 것 같아요', primaryLabel: '기억해두기', secondaryLabel: '저장하지 않기' };
  }
}

/** 사진만 보낼 때 대신 붙이는 말. */
const PHOTO_ONLY_TEXT = '이 사진 같이 봐줘';

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function formatPeriod(startIso, endIso) {
  const fmt = (iso) => {
    const [, m, d] = String(iso).split('-');
    return `${Number(m)}/${Number(d)}`;
  };
  if (!startIso) return '';
  return !endIso || endIso === startIso ? fmt(startIso) : `${fmt(startIso)}~${fmt(endIso)}`;
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  if (sameDay) return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export default function AiPanel({
  scope,
  draft,
  prefill,
  onProposal,
  /** 기간 계획 초안(PlanDraftResponse). 일반 제안과 달리 공통 검토·확정 화면으로 간다. */
  onPeriodPlan,
  onFocusDraft,
  onDiscardDraft,
  onScheduleApplied,
  onCollapse,
  /**
   * 'side'는 늘 있던 오른쪽 좁은 칸, 'workspace'는 상담 작업 공간의 가운데 칸이다. 같은 인스턴스가 자리만
   * 옮긴다 — 다시 만들지 않으므로 대화·입력 중인 글·진행 중인 응답이 그대로 이어진다.
   */
  variant = 'side',
  /** 상담 상태(대화 유무·방향·이해한 내용·진행 단계)를 옆 칸이 그릴 수 있게 셸로 올린다. */
  onConsultState,
  /** 답이 열린 초안에 영향을 줬다. draftIds가 null이면 "지금 열린 초안"을 뜻한다. */
  onDraftStale,
  /** 상담이 프로젝트 기억(진도·막힌 곳…)을 저장하거나 고쳤다 — 사실 카드가 다시 읽게 셸에 알린다. */
  onMemoryChanged,
  /** 좁은 화면에서 입력창 위에 늘 보이는 한 줄(포함·빠진 프로젝트, 가정 여부). 누르면 미리보기가 열린다. */
  draftNotice = null,
  /** 범위·자료 서랍을 연다. 상담 작업 공간에서는 화면 폭과 상관없이 늘 있다(범위·자료는 칸이 아니라 서랍이다). */
  onOpenScopePane,
  /** 이번 초안이 읽은 자료 구간 수. 0이면 버튼에 수를 붙이지 않는다. */
  scopeSectionCount = 0,
  onOpenPreviewPane,
  /** "AI가 이해한 내 상황" 화면을 연다. 이 대화가 들고 들어가는 나에 대한 이해를 보고 고치는 곳이다. */
  onOpenMemory,
  /**
   * 같이 공부 작업 공간일 때만 값이 있다. { backLabel, onBack, onOpenPane }
   * 대화 머리에 돌아갈 곳을 두고, 좁은 화면에서는 공부 칸(할 일·자료)을 여는 버튼을 둔다.
   * 무엇을 같이 하는 중인지는 scope가 싣는다(label · focusExecutionItemId).
   */
  study = null,
}) {
  const [view, setView] = useState('chat'); // 'chat' | 'list'
  const [conversationList, setConversationList] = useState([]);
  const [listLoading, setListLoading] = useState(false);

  const [activeConversationId, setActiveConversationId] = useState(null); // null = 새 대화 준비 상태
  const [messages, setMessages] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  const [currentOffer, setCurrentOffer] = useState(null);
  /**
   * 되묻는 질문에 붙는 짧은 선택지(강도: 가볍게/보통/집중). 누르면 그 문장을 일반 메시지로
   * 보낸다 — 서버가 붙여 준 것만 그린다. 다음 턴이 시작되면 사라진다.
   */
  const [quickReplies, setQuickReplies] = useState([]);
  /** 기간 계획 초안을 검토 화면으로 넘겼다는 안내. 항목 수만 든다. */
  const [periodPlanNotice, setPeriodPlanNotice] = useState(null);
  /** 기간 계획 생성의 진행 단계(서버가 실제로 밟은 단계). 턴이 끝나면 사라진다. */
  const [periodPlanStage, setPeriodPlanStage] = useState(null);
  /**
   * 상담 질문 카드와 "내가 이해한 내용". 마지막 AI 응답에 붙어 온 것만 든다 — 턴이 바뀌면 질문은 사라지고
   * (이미 답했거나 넘어갔다), 새 응답이 새 카드를 가져온다. 입력창의 글은 이 상태와 무관하다.
   */
  const [consultQuestion, setConsultQuestion] = useState(null);
  const [consultUnderstanding, setConsultUnderstanding] = useState([]);
  const [consultChanges, setConsultChanges] = useState([]);
  /** 계획 방향. fresh면 "이번 답변으로 바뀐 방향"이고, 아니면 앞선 턴에서 정해진 지금의 방향이다. */
  const [consultDirection, setConsultDirection] = useState(null);
  const [contextSuggestions, setContextSuggestions] = useState([]);
  /**
   * AI가 뽑은 일정 후보(약속·반복 일정). contextSuggestions와 나란히 두되 합치지 않는다 —
   * 저쪽은 문장 하나를 기억할지 묻는 것이고 이쪽은 구조화된 일정을 만들지 묻는 것이라,
   * 카드도 버튼도 적용 결과도 다르다.
   */
  const [scheduleSuggestions, setScheduleSuggestions] = useState([]);
  /** 상담이 제안한 변경 묶음(적용 전 포함 — 적용한 묶음도 결과를 보이려고 남기고, 사용자가 [X]로 치운다). */
  const [changeBundles, setChangeBundles] = useState([]);
  const [scheduleActionState, setScheduleActionState] = useState({});
  const [contextActionState, setContextActionState] = useState({});
  const [appliedNotice, setAppliedNotice] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  /*
   * 이미지에서 일정 가져오기. 읽는 중 -> 검토 -> 후보 카드 순으로 간다.
   * 읽은 결과(extraction)는 서버가 아니라 여기서 들고 있다가 confirm에 그대로 돌려준다 —
   * 확정 전 상태를 DB에 두면 "아직 확정되지 않은 일정"이라는 상태가 하나 더 생긴다.
   */
  const [importing, setImporting] = useState(false);
  const [extraction, setExtraction] = useState(null);
  const [importError, setImportError] = useState(null);
  const [batchState, setBatchState] = useState(null);

  const bodyRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const photoInputRef = useRef(null);
  /** 첨부 메뉴(과목 대화에서만 — 교재 사진 / 일정표). */
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  /**
   * 과목 대화에 붙여넣어 교재 사진으로 넣은 이미지. 일정표로 바꿀 수 있게 잠시 들고 있다.
   * (2026-11-28) 예전에는 붙여넣을 때마다 교재 사진/일정표 중 고르게 했다. 이제 과목 대화는 교재 사진으로 바로 넣고 바꾸는 길을 둔다.
   */
  const [pastedImage, setPastedImage] = useState(null);
  /** 사진을 다 읽으면 보낼 차례. (2026-11-28) 예전에는 읽는 중에 보내기를 막고 다시 누르게 했다. */
  const [queuedSend, setQueuedSend] = useState(false);
  /** 메시지에 붙인 사진 id → 사진 정보(말풍선 아래 칩). */
  const [photoInfo, setPhotoInfo] = useState({});
  const [photoNotice, setPhotoNotice] = useState(null);
  /** 새 대화·대화 선택마다 올린다 — 대화 id가 그대로여도(새 대화 → 새 대화) 사진 트레이를 비운다. */
  const [photoResetKey, setPhotoResetKey] = useState(0);
  const abortControllerRef = useRef(null);
  const activeStreamConversationIdRef = useRef(null);
  const lastUserMessageIdRef = useRef(null);
  const loadTokenRef = useRef(0);
  // scope가 바뀔 때마다 해당 범위의 대화를 새로 붙인다. 이 키가 같으면 다시 불러오지 않는다.
  const scopeKey = `${scope.kind}:${scope.courseId ?? ''}`;
  const loadedScopeKeyRef = useRef(null);
  /** 지금 입력이 어느 대화의 것인가. 입력을 세션에 남길 때의 열쇠다. */
  const inputKeyRef = useRef(inputDraftKey(null, scopeKey));
  /** 사용자가 바닥 근처를 보고 있는가. 위로 올려 읽는 중이면 자동으로 끌어내리지 않는다. */
  const nearBottomRef = useRef(true);

  useEffect(() => () => abortControllerRef.current?.abort(), []);

  useEffect(() => {
    const body = bodyRef.current;
    if (body && nearBottomRef.current) body.scrollTop = body.scrollHeight;
  }, [messages, currentOffer, contextSuggestions, scheduleSuggestions, consultQuestion, consultUnderstanding,
    consultChanges, view]);

  const handleBodyScroll = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    nearBottomRef.current = body.scrollHeight - body.scrollTop - body.clientHeight <= NEAR_BOTTOM_PX;
  }, []);

  /** 사용자가 친 글. 화면 상태와 세션 저장을 함께 바꾼다. */
  const typeInput = useCallback((text) => {
    setInputText(text);
    writeInputDraft(inputKeyRef.current, text);
  }, []);

  /*
   * 화면의 버튼이 넘긴 글. 입력창에 옮겨 적기만 하고 보내지 않는다 — 보낼지, 고쳐서 보낼지는 사용자가 정한다.
   * (2026-12-02) 11-28부터 의도가 분명한 버튼("이어하기", "이 자료로 질문" 등)은 바로 보냈는데, 다시 모든 버튼이 채우기만 한다.
   */
  const [pendingFill, setPendingFill] = useState(null);
  /*
   * 일정표에서 고른 일정. { executionItemIds, untilDate, label, scopeKey } — 입력창 위에 한 줄로 보이고, 다음에 보내는 글에 함께
   * 실려 간다(서버가 그 항목들을 이번 턴에 싣는다). 글만으로는 "고른 12개"가 무엇인지 AI가 알 수 없다.
   * 붙인 범위(scopeKey)와 지금 범위가 다르면 보이지도 실리지도 않는다.
   */
  const [pickedSchedule, setPickedSchedule] = useState(null);
  /** 범위를 바꿔 대화 목록을 불러오는 중. 넘겨받은 글은 이것이 끝난 뒤에 적는다(불러오기가 입력창을 그 대화의 것으로 바꾸기 때문). */
  const [scopeLoading, setScopeLoading] = useState(false);
  useEffect(() => {
    // focusOnly는 [계속 상담]처럼 대화로 돌아오기만 하는 경우다 — 쓰던 글을 덮어쓰지 않는다.
    if (!prefill?.text && !prefill?.focusOnly) return;
    setView('chat');
    if (prefill.text) {
      setPendingFill({ text: prefill.text, nonce: prefill.nonce });
      // 글과 함께 온 "고른 일정"만 남긴다 — 다른 버튼이 입력창을 새 글로 바꾸면 앞서 붙은 것은 떨어진다.
      setPickedSchedule(prefill.picked?.executionItemIds?.length > 0 ? { ...prefill.picked, scopeKey } : null);
      return;
    }
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);
  // 버튼이 대화 범위도 함께 바꾸는 경우(같이 공부 열기)가 있어, 그 범위의 대화를 다 불러온 뒤에 적는다.
  useEffect(() => {
    if (!pendingFill || loadingHistory || scopeLoading) return;
    setPendingFill(null);
    typeInput(pendingFill.text);
    inputRef.current?.focus();
  }, [pendingFill, loadingHistory, scopeLoading, typeInput]);

  const resetTurnState = useCallback(() => {
    setMessages([]);
    setCurrentOffer(null);
    setQuickReplies([]);
    setPeriodPlanNotice(null);
    setPeriodPlanStage(null);
    setConsultQuestion(null);
    setConsultUnderstanding([]);
    setConsultChanges([]);
    setConsultDirection(null);
    nearBottomRef.current = true;
    setContextSuggestions([]);
    setScheduleSuggestions([]);
    setChangeBundles([]);
    setScheduleActionState({});
    setContextActionState({});
    setSendError(null);
    setLoadError(null);
    setAppliedNotice(false);
    lastUserMessageIdRef.current = null;
  }, []);

  const selectConversation = useCallback(async (conversationId) => {
    abortControllerRef.current?.abort();
    activeStreamConversationIdRef.current = null;
    const myToken = ++loadTokenRef.current;
    setPhotoResetKey((k) => k + 1);

    setView('chat');
    setActiveConversationId(conversationId);
    resetTurnState();
    // 일정표의 겹쳐 보기에는 이 대화의 변경 제안만 남긴다(같은 대화를 다시 여는 것이면 그대로 둔다).
    keepConversation(conversationId);
    inputKeyRef.current = inputDraftKey(conversationId, '');
    setInputText(readInputDraft(inputKeyRef.current));
    setLoadingHistory(true);

    try {
      const history = await conversationAPI.getMessages(conversationId);
      if (loadTokenRef.current !== myToken) return;

      setMessages(history.map((m) => ({
        key: `m-${m.messageId}`,
        role: m.role,
        content: m.content,
        responseType: m.responseType,
        proposalId: m.proposalId,
        // 이 답변이 확인한 자료. 새로고침·재접속 뒤에도 같은 출처가 보인다(서버가 메시지에 저장해 둔 것).
        evidence: m.role === 'ASSISTANT' ? evidenceOf(m.consult) : null,
        photoIds: m.photoIds ?? [],
        streaming: false,
      })));
      if (history.some((m) => (m.photoIds ?? []).length > 0)) {
        consultPhotoAPI.list(conversationId).then((list) => {
          if (loadTokenRef.current !== myToken) return;
          setPhotoInfo(Object.fromEntries((list ?? []).map((p) => [p.photoId, p])));
        }).catch(() => {});
      }

      const lastUser = [...history].reverse().find((m) => m.role === 'USER');
      if (lastUser) lastUserMessageIdRef.current = lastUser.messageId;

      const last = history.length > 0 ? history[history.length - 1] : null;
      /*
       * 새로고침 뒤에도 상담 카드를 되살린다. 질문·이해한 내용은 마지막 AI 응답의 것만 — 그 뒤에 내가 이미
       * 답했으면 그 질문은 끝난 것이다. 방향은 가장 최근에 정해진 것을 찾되, 마지막 응답의 것이 아니면
       * "이번 답변으로 바뀐"이라고 말하지 않는다.
       */
      if (last?.role === 'ASSISTANT') {
        const restored = consultOf(last);
        setConsultQuestion(restored?.question ?? null);
        setConsultUnderstanding(restored?.understanding ?? []);
        setConsultChanges(restored?.changes ?? []);
      }
      const lastWithDirection = [...history].reverse()
        .find((m) => m.role === 'ASSISTANT' && consultOf(m)?.direction);
      if (lastWithDirection) {
        setConsultDirection({ ...consultOf(lastWithDirection).direction, fresh: lastWithDirection === last });
      }
      /*
       * 초안은 "마지막 메시지"가 아니라 이 대화에서 가장 최근에 만든 초안 메시지에서 되살린다. 초안을 만든 뒤에 대화를
       * 더 이어 가는 것이 이 화면의 기본 흐름이라(답변 → 방향 변화 → 다시 만들기), 마지막 메시지만 보면 한마디만 더
       * 해도 새로고침에 초안이 사라진다. 이미 적용·폐기한 초안은 아래 status 확인에서 걸러진다.
       */
      const lastDraftMessage = [...history].reverse()
        .find((m) => m.role === 'ASSISTANT' && m.responseType === 'PROPOSAL' && m.proposalId);
      if (last?.role === 'ASSISTANT' && last.responseType === 'OFFER') {
        setCurrentOffer({ label: '이 내용으로 초안 만들기' });
      }
      // 방금 버린 초안은 되살리지 않는다. 서버에도 버렸다고 쓰지만(DISMISSED), 그 응답이 오기 전에
      // 이 조회가 돌아올 수 있다 — 그 틈에 다시 열리면 사용자에게는 "버렸는데 또 나온다"가 된다.
      if (lastDraftMessage && !isDismissed(lastDraftMessage.proposalId)) {
        const last = lastDraftMessage;
        if (last.responseType === 'PROPOSAL' && last.proposalId) {
          // 아직 적용하지 않은 초안이 있으면 화면에 다시 띄운다 — 새로고침으로 사라지지 않는다.
          try {
            /*
             * 기간 계획 초안은 일반 제안(적용 바)이 아니라 계획 검토 화면으로 간다. 저장된 초안을 먼저 그 모양으로 읽는다 —
             * 메시지가 가리키는 초안이 「이미 알아요」·되돌리기로 이미 대체됐으면 서버가 그 대체(최신 열린 초안)를
             * 돌려준다. 그래서 새로고침 뒤에도 옛 id가 아니라 지금 열린 초안이 복구된다.
             */
            let periodDraft = null;
            if (planAPI?.loadDraft && onPeriodPlan) {
              try {
                periodDraft = await planAPI.loadDraft(last.proposalId);
              } catch { periodDraft = null; }
            }
            if (loadTokenRef.current !== myToken) return;
            // 대체 사슬을 따라온 초안(다른 id)도 방금 버린 것일 수 있다.
            if (isDismissed(periodDraft?.proposalId)) return;
            if (periodDraft?.proposalId && (periodDraft.proposal?.status ?? 'PROPOSED') === 'PROPOSED') {
              setPeriodPlanNotice({ count: periodDraft.proposal?.items?.length ?? 0, restored: true });
              // 되살린 초안이라는 것을 알린다 — 셸은 지금 열려 있는 다른 초안을 이것으로 덮지 않는다.
              onPeriodPlan(periodDraft, { restored: true });
            } else if (!periodDraft?.proposalId) {
              const proposal = await proposalAPI.get(last.proposalId);
              if (loadTokenRef.current === myToken && proposal.status === 'PROPOSED') {
                // 되살린 제안이다 — 셸은 이것 때문에 사용자가 보던 탭을 옮기지 않는다.
                onProposal?.(proposal, { restored: true });
              }
            }
          } catch { /* 제안 조회 실패해도 대화 자체는 정상 표시한다 */ }
        }
      }

      try {
        const pending = await conversationAPI.getContextSuggestions(conversationId);
        if (loadTokenRef.current === myToken) setContextSuggestions(pending ?? []);
        const pendingSchedule = await conversationAPI.getScheduleSuggestions(conversationId);
        if (loadTokenRef.current === myToken) setScheduleSuggestions(pendingSchedule ?? []);
        // 저장된 묶음으로 카드를 복원한다(도구 호출을 다시 실행하지 않는다). 닫힌 묶음은 다시 보이지 않는다.
        const bundles = await changeBundleAPI.byConversation(conversationId);
        if (loadTokenRef.current === myToken) setChangeBundles((bundles ?? []).filter((b) => b.status === 'PROPOSED'));
      } catch { /* 후보 복원 실패는 대화 표시를 막지 않는다 */ }
    } catch (err) {
      if (loadTokenRef.current === myToken) {
        setLoadError(err.message || '대화를 불러오지 못했습니다.');
      }
    } finally {
      if (loadTokenRef.current === myToken) setLoadingHistory(false);
    }
  }, [onProposal, onPeriodPlan, resetTurnState]);

  const startNewConversation = useCallback(() => {
    abortControllerRef.current?.abort();
    activeStreamConversationIdRef.current = null;
    loadTokenRef.current += 1;
    setPhotoResetKey((k) => k + 1);
    setView('chat');
    setActiveConversationId(null);
    resetTurnState();
    keepConversation(null); // 새 대화에는 변경 제안이 없다 — 일정표의 겹쳐 보기도 내린다
    // 새 대화는 빈 입력으로 시작한다 — 새 대화용으로 남겨 둔 글도 함께 지운다.
    inputKeyRef.current = inputDraftKey(null, scopeKey);
    writeInputDraft(inputKeyRef.current, '');
    setInputText('');
  }, [resetTurnState, scopeKey]);

  // scope가 바뀌면(다른 프로젝트로 이동, 오늘<->일정 전환) 그 범위의 가장 최근 대화를 이어간다.
  useEffect(() => {
    if (loadedScopeKeyRef.current === scopeKey) return;
    loadedScopeKeyRef.current = scopeKey;
    let cancelled = false;
    setScopeLoading(true);

    (async () => {
      abortControllerRef.current?.abort();
      loadTokenRef.current += 1;
      setActiveConversationId(null);
      resetTurnState();
      // 이 범위에서 아직 보내지 않은 새 대화의 글이 있으면 되살린다(새로고침 복구).
      inputKeyRef.current = inputDraftKey(null, scopeKey);
      setInputText(readInputDraft(inputKeyRef.current));
      setView('chat');
      try {
        const list = await conversationAPI.list(scope.courseId ?? null, scope.conversationScope);
        if (cancelled) return;
        setConversationList(list);
        if (list.length > 0) await selectConversation(list[0].conversationId);
        else keepConversation(null); // 이 범위에는 대화가 없다 — 앞 범위 대화의 변경 제안을 일정표에 남기지 않는다
      } catch (err) {
        if (!cancelled) setLoadError(err.message || '대화 목록을 불러오지 못했습니다.');
      } finally {
        if (!cancelled) setScopeLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [scopeKey, scope.courseId, scope.conversationScope, resetTurnState, selectConversation]);

  const openList = async () => {
    setView('list');
    setListLoading(true);
    try {
      setConversationList(await conversationAPI.list(scope.courseId ?? null, scope.conversationScope));
    } catch (err) {
      setLoadError(err.message || '대화 목록을 불러오지 못했습니다.');
    } finally {
      setListLoading(false);
    }
  };

  const runTurn = async (payload, { optimisticUserText, photoIds, onAccepted } = {}) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setSending(true);
    setSendError(null);
    setCurrentOffer(null);
    setQuickReplies([]);
    setPeriodPlanNotice(null);
    setPeriodPlanStage(null);
    setAppliedNotice(false);
    // 턴이 넘어가면 앞의 질문은 끝난 것이다. 이해한 내용과 방향은 새 응답이 올 때까지 그대로 둔다.
    setConsultQuestion(null);
    // 내가 보낸 직후에는 바닥으로 데려간다 — 방금 보낸 말과 그 답이 보여야 한다.
    nearBottomRef.current = true;

    const optimisticKey = `u-${Date.now()}`;
    // 서버가 사용자 메시지를 저장했다(message.started — 첨부 사진도 같은 트랜잭션에 남았다).
    let accepted = false;
    if (optimisticUserText) {
      setMessages((prev) => [...prev, {
        key: optimisticKey, role: 'USER', content: optimisticUserText, photoIds: photoIds ?? [], streaming: false,
      }]);
    }

    const streamingKey = `a-${Date.now()}`;
    let started = false;
    let targetConversationId = activeConversationId;

    try {
      if (!targetConversationId) {
        const created = await conversationAPI.create(scope.conversationScope, scope.courseId ?? null);
        if (controller.signal.aborted) return;
        targetConversationId = created.conversationId;
        setActiveConversationId(targetConversationId);
        inputKeyRef.current = inputDraftKey(targetConversationId, '');
      }
      activeStreamConversationIdRef.current = targetConversationId;

      // 같이 공부 중이면 지금 하는 실행 항목을 함께 알린다 — 서버가 그 항목의 할 일·자료 위치를 이번 턴에 싣는다.
      const body = scope.focusExecutionItemId != null
        ? { ...payload, focusExecutionItemId: scope.focusExecutionItemId } : payload;
      await conversationAPI.sendMessage(targetConversationId, body, {
        signal: controller.signal,
        onEvent: (eventName, data) => {
          if (activeStreamConversationIdRef.current !== targetConversationId) return;

          if (eventName === 'message.started') {
            started = true;
            accepted = true;
            onAccepted?.();
            setMessages((prev) => [...prev, { key: streamingKey, role: 'ASSISTANT', content: '', streaming: true }]);
          } else if (eventName === 'message.delta') {
            setMessages((prev) => prev.map((m) =>
              (m.key === streamingKey ? { ...m, content: m.content + (data?.text ?? ''), reading: null } : m)));
          } else if (eventName === 'tool.progress') {
            // 도구 단계: 서버가 실제로 하는 확인(일정 확인 중 등). 답변은 이 단계가 끝난 뒤 흘러온다.
            setMessages((prev) => prev.map((m) =>
              (m.key === streamingKey ? { ...m, reading: data?.label || '확인 중' } : m)));
          } else if (eventName === 'change_bundle.ready') {
            // 새 묶음이 이전 제안을 대체했으면(같은 일정을 다시 잡아 달라고 한 경우) 닫힌 이전 카드를 내린다.
            const replaced = data?.replacedBundleIds ?? [];
            replaced.forEach(dropBundle); // 일정표의 겹쳐 보기에서도 내린다
            setChangeBundles((prev) => [
              ...prev.filter((b) => b.bundleId !== data?.bundleId && !replaced.includes(b.bundleId)), data]);
          } else if (eventName === 'evidence.reading') {
            /*
             * AI가 자료를 더 읽는 중이다. 앞서 흘러온 "…확인해 볼게요"는 답이 아니므로 지우고, 서버가 실제로 읽는 대상을
             * 보여 준다. 최종 답변은 이어지는 delta다.
             */
            setMessages((prev) => prev.map((m) =>
              (m.key === streamingKey ? { ...m, content: '', reading: data?.label || '자료를 더 확인하는 중' } : m)));
          } else if (eventName === 'offer.ready') {
            // 방금 도착한 기간 계획 OFFER에만 autoStart를 붙인다 — 되살린 대화의 OFFER는 저절로 만들지 않는다.
            const action = data?.offerAction;
            setCurrentOffer(action ? { ...action, autoStart: action.type === 'CREATE_PERIOD_PLAN' }
              : { label: '이 내용으로 초안 만들기' });
          } else if (eventName === 'proposal.ready') {
            // 카드를 여기서 그리지 않는다 — 초안은 실제 화면으로 넘긴다.
            onProposal?.(data);
          } else if (eventName === 'period_plan.progress') {
            // 서버가 실제로 밟은 단계만 보여 준다. 모델이 완료를 선언하는 문구가 아니다.
            setPeriodPlanStage(planStageLabel(data?.stage, data?.label));
          } else if (eventName === 'period_plan.ready') {
            // 기간 계획은 일반 제안(적용 바)이 아니라 계획 검토·확정 화면으로 간다 — 계획
            // 탭에서 만든 것과 같은 화면, 같은 확정 API다.
            setPeriodPlanStage(null);
            setPeriodPlanNotice({ count: data?.proposal?.items?.length ?? 0, restored: false });
            onPeriodPlan?.(data);
          } else if (eventName === 'context.suggestions.ready') {
            setContextSuggestions((prev) => [...prev, ...(data?.suggestions ?? [])]);
          } else if (eventName === 'schedule.suggestions.ready') {
            // proposal.ready와 달리 여기서 카드를 그린다 — 갈 화면이 따로 없는 사실 후보다.
            setScheduleSuggestions((prev) => [...prev, ...(data?.suggestions ?? [])]);
          } else if (eventName === 'message.completed') {
            if (data?.userMessageId) lastUserMessageIdRef.current = data.userMessageId;
            /*
             * 제안 카드에 그 제안 메시지의 id를 붙여 둔다. 버튼을 누를 때 이 id를 함께 보내야 서버가 "이 카드가 보여 준 전제"만
             * 승인한다 — 서버는 가장 최근 제안으로 짐작하지 않는다. 새로고침 뒤 복원된 카드에는 id가 없어 아무것도 승인되지 않는다.
             */
            if (data?.responseType === 'OFFER' && data?.assistantMessageId) {
              setCurrentOffer((prev) => (prev
                ? { ...prev, ...(data.offerAction ?? {}), offerMessageId: data.assistantMessageId }
                : prev));
            }
            setMessages((prev) => prev.map((m) => (m.key === streamingKey
              ? {
                ...m, content: data.reply ?? m.content, responseType: data.responseType, streaming: false, reading: null,
                evidence: evidenceOf(data?.consult),
              }
              : m)));
            /*
             * 상담 카드. 질문이 있으면 예전 quickReplies보다 그쪽이 우선이다 — 같은 질문을 두 모양으로
             * 그리지 않는다. 입력창의 글은 건드리지 않는다: 카드가 새로 와도 쓰던 말은 그대로다.
             */
            const consult = consultOf(data);
            setConsultQuestion(consult?.question ?? null);
            setConsultUnderstanding(consult?.understanding ?? []);
            setConsultChanges(consult?.changes ?? []);
            if ((consult?.understanding ?? []).some((u) => u.source === 'MEMORY' && u.isNew)
              || (consult?.changes ?? []).length > 0) onMemoryChanged?.();
            if (consult?.direction) {
              setConsultDirection({ ...consult.direction, fresh: true });
              // 방향이 바뀌어 열린 초안이 낡았다. 초안을 지우지 않고 "이전 버전"으로 표시만 한다.
              if (consult.direction.affectsDraft) onDraftStale?.(null, 'DIRECTION');
            } else {
              setConsultDirection((prev) => (prev ? { ...prev, fresh: false } : prev));
            }
            setQuickReplies(!consult?.question && Array.isArray(data?.quickReplies) ? data.quickReplies : []);
          } else if (eventName === 'message.error') {
            setPeriodPlanStage(null);
            setMessages((prev) => prev.filter((m) => m.key !== streamingKey));
            setSendError(data?.message || 'AI 응답을 받지 못했습니다.');
          }
        },
      });
    } catch (err) {
      if (activeStreamConversationIdRef.current !== targetConversationId) return;
      if (err.name === 'AbortError') {
        setMessages((prev) => prev.filter((m) => m.key !== streamingKey));
        return;
      }
      if (!started) setMessages((prev) => prev.filter((m) => m.key !== streamingKey));
      setSendError(err.message || 'AI 응답을 받지 못했습니다.');
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      if (activeStreamConversationIdRef.current === targetConversationId) setSending(false);
    }
    // 저장되지 않은 메시지의 사진 칩은 거둔다(사진은 트레이에 그대로 있어 다시 보낼 수 있다).
    if (!accepted && (photoIds ?? []).length > 0) {
      setMessages((prev) => prev.map((m) => (m.key === optimisticKey ? { ...m, photoIds: [] } : m)));
    }
    return accepted;
  };

  /** 지금 범위에 붙어 있는 "고른 일정". 다른 범위에서 붙인 것은 없는 것으로 본다. */
  const activePicked = pickedSchedule && pickedSchedule.scopeKey === scopeKey ? pickedSchedule : null;

  const handleSend = async () => {
    const typed = inputText.trim();
    if (sending) return;
    if (photos.busy) {
      // 읽기가 끝나면 그대로 보낸다(아래 효과). 입력은 그대로 두어 그사이 고칠 수 있다.
      setQueuedSend(true);
      setPhotoNotice('사진을 다 읽으면 바로 보낼게요.');
      return;
    }
    setQueuedSend(false);
    const photoIds = photos.readyIds;
    /*
     * (2026-11-28) 예전에는 사진만 보내면 "사진에서 무엇을 볼까요?"라며 막았다. 이제 기본 문장으로 보낸다.
     */
    const text = typed || (photoIds.length > 0 ? PHOTO_ONLY_TEXT : '');
    if (!text) return;
    setPhotoNotice(null);
    typeInput('');
    /*
     * 질문 카드가 떠 있을 때 직접 쓴 답도 그 질문의 답이다. 선택지를 고르지 않았다는 것만 다르다 —
     * 같은 경로, 같은 기록이다.
     */
    const answer = consultQuestion?.id != null
      ? { questionId: consultQuestion.id, choiceIds: [], skipped: false } : null;
    // 사진은 자유 입력 턴에만 붙는다(질문 카드의 답에는 붙이지 않는다 — 서버도 막는다).
    const withPhotos = photoIds.length > 0 && !answer;
    if (withPhotos) {
      setPhotoInfo((prev) => ({
        ...prev,
        ...Object.fromEntries(photos.items.filter((it) => it.photo?.photoId).map((it) => [it.photo.photoId, it.photo])),
      }));
    }
    // 일정표에서 고른 일정은 자유 입력 턴에만 붙는다. 서버가 받으면 떼고, 보내기에 실패하면 그대로 남는다.
    const picked = activePicked && !answer ? activePicked : null;
    const accepted = await runTurn({
      message: text, requestedAction: 'AUTO', idempotencyKey: newIdempotencyKey(), ...(answer ? { answer } : {}),
      ...(withPhotos ? { photoIds } : {}),
      ...(picked ? { selectedExecutionItemIds: picked.executionItemIds, replanUntilDate: picked.untilDate ?? null } : {}),
    }, {
      optimisticUserText: text,
      photoIds: withPhotos ? photoIds : [],
      // 서버가 메시지를 저장한 순간(답을 기다리기 전에) 보낸 사진을 트레이에서 뺀다 — 이미 보낸 사진을 [빼기]로 지우지 못하게.
      // 보내기에 실패하면 사진은 트레이에 그대로 남아 다시 보낼 수 있다.
      onAccepted: withPhotos || picked ? () => {
        if (withPhotos) photos.clearSent(photoIds);
        if (picked) setPickedSchedule((current) => (current === picked ? null : current));
      } : undefined,
    });
    if (withPhotos && accepted) photos.clearSent(photoIds);
  };

  /** 정해진 글을 바로 보낸다(대화 안의 선택지·첫머리 질문의 마지막 답). 입력창의 글은 건드리지 않는다. */
  const sendText = async (raw) => {
    const text = String(raw ?? '').trim();
    if (!text || sending) return false;
    return runTurn({ message: text, requestedAction: 'AUTO', idempotencyKey: newIdempotencyKey() },
      { optimisticUserText: text });
  };

  /** 말풍선 아래 사진 칩의 원본 열기·지우기. 원본이 지워져도 읽은 글은 남는다. */
  const openPhotoOriginal = async (photoId) => {
    try {
      const blob = await materialStoreAPI.file(photoId);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setPhotoNotice(err.message || '원본을 열지 못했어요.');
    }
  };
  const deletePhotoOriginal = async (photoId) => {
    try {
      const updated = await consultPhotoAPI.deleteOriginal(photoId);
      setPhotoInfo((prev) => ({ ...prev, [photoId]: updated }));
    } catch (err) {
      setPhotoNotice(err.message || '원본을 지우지 못했어요.');
    }
  };

  /**
   * 질문 카드의 선택지·건너뛰기. 자유 입력과 같은 보내기 경로를 지난다 — 고른 라벨이 내 말로 기록에 남고,
   * 어느 질문의 어떤 선택지였는지만 answer로 덧붙인다. 입력창에 쓰던 글은 그대로 둔다.
   */
  const handleQuestionAnswer = async ({ questionId, choiceIds, skipped, lookup, text }) => {
    if (sending) return;
    await runTurn({
      message: text,
      requestedAction: 'AUTO',
      idempotencyKey: newIdempotencyKey(),
      // lookup: "내 자료에서 찾아봐" — 서버가 자료 확인을 넓힌다. 선택지의 뜻은 서버가 저장된 질문에서 다시 정한다.
      answer: { questionId, choiceIds: choiceIds ?? [], skipped: Boolean(skipped), lookup: Boolean(lookup) },
    }, { optimisticUserText: text });
  };

  /** 남은 질문은 가정으로 돌리고 지금까지 얘기로 계획을 제안받는다. 서버가 OFFER를 낸다. */
  const handlePlanNow = async () => {
    if (sending) return;
    const text = '지금까지 얘기로 계획해줘';
    await runTurn({ message: text, requestedAction: 'PLAN_NOW', idempotencyKey: newIdempotencyKey() },
      { optimisticUserText: text });
  };

  /** 입력 안내 선택지("시험 날짜 적기")를 누르면 보내지 않고 입력창을 연다. 안내는 자리표시 글로만 보인다. */
  const [inputHint, setInputHint] = useState(null);
  const focusInput = useCallback((hint) => {
    setView('chat');
    setInputHint(typeof hint === 'string' && hint ? hint : null);
    inputRef.current?.focus();
  }, []);

  /**
   * "조금 달라요"로 고친 기억을 저장한다. 확인 창을 띄우지 않는다 — 고친 문장이 곧 확인이다.
   * 응답의 staleDraftIds에 열린 초안이 있으면 그 초안을 "갱신 필요"로 표시하게 셸에 알린다.
   */
  const handleUnderstandingEdit = async (line, content) => {
    try {
      const response = await consultContextAPI.update(line.id, { content });
      const staleIds = response?.staleDraftIds ?? [];
      if (staleIds.length > 0) onDraftStale?.(staleIds, 'UNDERSTANDING');
      onMemoryChanged?.();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err?.message || '고치지 못했어요. 다시 시도해 주세요.' };
    }
  };

  /** 이번 대화의 합의는 따로 저장된 항목이 아니다 — 대화로 고쳐 말하게 입력창을 채워 준다. 쓰던 글은 지우지 않는다. */
  const handleUnderstandingRestate = () => {
    const lead = '다시 말할게요: ';
    typeInput(inputText.trim() ? [inputText, lead].join('\n') : lead);
    focusInput();
  };

  /**
   * [앞으로도](22번 §12) — 기간 한정으로 기억한 말을 앞으로도 그렇게 하라고 말할 수 있게 입력창만 채운다. 보내지 않는다
   * (화면 버튼은 채우기만). 쓰던 글은 지우지 않는다.
   */
  const handleUnderstandingKeep = (line) => {
    const lead = `앞으로도 이렇게 해 줘: ${line?.text ?? ''}`;
    typeInput(inputText.trim() ? [inputText, lead].join('\n') : lead);
    focusInput();
  };

  /**
   * [되돌리기](22번 §12) — 이번 턴에 바뀐 기억을 되돌린다. 되돌릴 수 없으면 서버의 이유를 그 줄에 보인다. 함께 되돌린 변경·보관한
   * 새 기억을 카드에 넘겨 그 줄들도 맞추게 한다.
   */
  const handleChangeUndo = async (change) => {
    try {
      const restored = await consultContextAPI.restoreChange(change.changeId);
      onMemoryChanged?.();
      return {
        ok: true,
        archivedContextId: restored?.archivedContextId ?? null,
        undoneChangeIds: restored?.undoneChangeIds ?? [change.changeId],
      };
    } catch (err) {
      return { ok: false, message: err?.message || '되돌리지 못했어요. 다시 시도해 주세요.' };
    }
  };

  /**
   * OFFER 버튼. 버튼의 type이 경로를 정한다 — 서버가 만든 값이고 탭과 무관하다.
   * CREATE_PERIOD_PLAN이면 버튼이 들고 있던 기간·강도·대상 프로젝트를 그대로 되돌려 보내고,
   * 서버가 계획 화면과 같은 생성기로 초안을 만든다(period_plan.ready로 돌아온다).
   */
  const handleCreateProposalFromOffer = async () => {
    if (sending || !activeConversationId) return;
    const offer = currentOffer;
    if (offer?.type === 'CREATE_PERIOD_PLAN') {
      await runTurn({
        requestedAction: 'CREATE_PERIOD_PLAN',
        sourceMessageId: lastUserMessageIdRef.current,
        /*
         * (2026-11-28) 전제 목록은 이제 보이지 않고 초안도 자동으로 시작하지만, offerMessageId는 그대로 싣는다 — 서버가 그 OFFER의
         * 전제(AI가 정리한 가정)를 "이번 계획에 한해 받아들임"으로 기록해 계획에 반영한다. 일단 다 되게 하고, 이상하면 그때 막는다.
         */
        ...(offer.offerMessageId != null ? { offerMessageId: offer.offerMessageId } : {}),
        idempotencyKey: newIdempotencyKey(),
        periodPlan: {
          periodStartDate: offer.periodStartDate,
          periodEndDate: offer.periodEndDate,
          intensity: offer.intensity,
          courseIds: offer.courseIds ?? [],
        },
      });
      return;
    }
    // 카드에 보인 기간을 그대로 되돌려 보낸다 — 사용자가 그 날짜를 보고 눌렀으므로 이 값이
    // 이번 계획의 확정 기간이다. 서버는 이 단계에서 기간을 다시 해석하지 않는다.
    await runTurn({
      requestedAction: 'CREATE_PROPOSAL',
      sourceMessageId: lastUserMessageIdRef.current,
      periodStartDate: offer?.periodStartDate,
      periodEndDate: offer?.periodEndDate,
      idempotencyKey: newIdempotencyKey(),
    });
  };

  /*
   * (2026-11-28) 예전에는 기간 계획 OFFER가 오면 사용자가 [이 내용으로 계획 초안 만들기]를 눌러야 했다. 초안은 저장되는
   * 데이터가 아니고 확정은 확인 바에서만 되므로, 이제 방금 도착한 OFFER(autoStart)는 같은 처리기로 바로 초안을 만든다.
   * OFFER 객체마다 한 번만 — 다시 그려지거나 대화를 되살려도 반복하지 않는다.
   */
  const autoStartedOffers = useRef(new WeakSet());
  useEffect(() => {
    const offer = currentOffer;
    if (!offer?.autoStart || !offer.periodStartDate || sending || !activeConversationId) return;
    if (autoStartedOffers.current.has(offer)) return;
    autoStartedOffers.current.add(offer);
    handleCreateProposalFromOffer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOffer, sending, activeConversationId]);

  /** 강도 선택지처럼 서버가 붙인 짧은 답. 사용자가 직접 친 것과 같은 일반 메시지로 보낸다. */
  const handleQuickReply = async (text) => {
    if (sending || !text) return;
    setQuickReplies([]);
    await runTurn({ message: text, requestedAction: 'AUTO', idempotencyKey: newIdempotencyKey() },
      { optimisticUserText: text });
  };

  /**
   * 대화 삭제. 지금 보고 있는 대화를 지우면 화면에 그 대화의 흔적(진행 중 스트림, 이력,
   * 입력 중이던 글, 적용 전 초안 안내)이 남아 있으면 안 된다 — 지운 대화를 계속 보고 있는
   * 것처럼 보이기 때문이다. 그래서 스트림을 먼저 끊고 턴 상태를 비운 뒤 목록을 다시 읽는다.
   */
  const handleDeleteConversation = async (conversationId) => {
    if (deletingId) return;
    if (!window.confirm('이 대화를 삭제할까요?')) return;

    const isActive = conversationId === activeConversationId;
    setDeletingId(conversationId);
    setLoadError(null);
    try {
      await conversationAPI.delete(conversationId);
    } catch (err) {
      setLoadError(err.message || '대화를 삭제하지 못했습니다.');
      setDeletingId(null);
      return;
    }

    if (isActive) {
      // 진행 중이던 SSE를 먼저 끊는다. loadToken도 올려 뒤늦게 도착하는 응답이 화면을
      // 되살리지 못하게 한다.
      abortControllerRef.current?.abort();
      activeStreamConversationIdRef.current = null;
      loadTokenRef.current += 1;
      setSending(false);
      setActiveConversationId(null);
      resetTurnState();
      keepConversation(null); // 지운 대화의 변경 제안을 일정표에 남기지 않는다
      writeInputDraft(inputDraftKey(conversationId, ''), '');
      inputKeyRef.current = inputDraftKey(null, scopeKey);
      setInputText('');
      // 이 대화에서 나온 적용 전 초안도 함께 치운다 — 대화는 지웠는데 그 대화가 만든 ghost가
      // 오늘/일정 화면에 계속 떠 있으면 안 된다. 적용 전이므로 버려도 실제 데이터는 그대로다.
      onDiscardDraft?.();
    }
    writeInputDraft(inputDraftKey(conversationId, ''), '');
    setDeletingId(null);

    try {
      const list = await conversationAPI.list(scope.courseId ?? null, scope.conversationScope);
      setConversationList(list);
      if (isActive) {
        // 남은 대화가 있으면 가장 최근 것을 열고, 없으면 새 대화 준비 상태로 둔다.
        if (list.length > 0) await selectConversation(list[0].conversationId);
        else setView('chat');
      }
    } catch (err) {
      setLoadError(err.message || '대화 목록을 불러오지 못했습니다.');
    }
  };

  const handleContextAction = async (suggestionId, action) => {
    setContextActionState((prev) => ({ ...prev, [suggestionId]: { status: 'working' } }));
    try {
      if (action === 'apply') await contextSuggestionAPI.apply(suggestionId);
      else await contextSuggestionAPI.dismiss(suggestionId);
      setContextActionState((prev) => ({ ...prev, [suggestionId]: { status: action === 'apply' ? 'applied' : 'dismissed' } }));
    } catch (err) {
      setContextActionState((prev) => ({
        ...prev, [suggestionId]: { status: 'error', message: err.message || '처리하지 못했습니다.' },
      }));
    }
  };

  /**
   * 적용·거절. 성공하면 카드를 지우지 않고 결과 문구로 바꾼다 — 사라지면 사용자가 방금
   * 무엇을 승인했는지 확인할 방법이 없다.
   *
   * 적용 후에는 오늘·일정 화면과 가용시간이 새 사실을 봐야 하므로 새로고침을 알린다.
   */
  /**
   * 일정표 이미지를 읽는다. 대화가 아직 없으면 먼저 만든다 — 후보는 대화에 매달린다.
   *
   * 실패해도 아무것도 저장되지 않았으므로 다시 고르면 그만이다.
   */
  /** 아직 적용도 거절도 되지 않은 후보. [모두 적용]이 다루는 범위다. */
  const pendingScheduleIds = scheduleSuggestions
    .filter((s) => {
      const status = scheduleActionState[s.suggestionId]?.status;
      return status !== 'applied' && status !== 'dismissed' && status !== 'working';
    })
    .map((s) => s.suggestionId);

  /** 사진을 올리려면 대화가 있어야 한다(사진은 그 대화의 자료가 된다). 없으면 만든다. */
  const ensureConversation = useCallback(async () => {
    if (activeConversationId) return activeConversationId;
    // 만드는 사이 다른 대화·새 대화로 옮겼으면 이 대화를 열지 않는다(사진도 올리지 않는다 — 훅이 null을 받으면 멈춘다).
    const token = loadTokenRef.current;
    const created = await conversationAPI.create(scope.conversationScope, scope.courseId ?? null);
    if (loadTokenRef.current !== token) return null;
    setActiveConversationId(created.conversationId);
    inputKeyRef.current = inputDraftKey(created.conversationId, '');
    return created.conversationId;
  }, [activeConversationId, scope]);

  const photos = useConsultPhotos({ conversationId: activeConversationId, ensureConversation, resetKey: photoResetKey });
  const coursePhotos = Boolean(scope.courseId);

  // 사진을 읽는 동안 누른 보내기는 읽기가 끝나면 나간다. 이미 다른 턴이 진행 중이면 그 턴이 끝난 뒤에.
  useEffect(() => {
    if (!queuedSend || photos.busy || sending) return;
    handleSend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedSend, photos.busy, sending]);

  const handleImageChosen = useCallback(async (file) => {
    if (!file || importing) return;
    setImportError(null);
    setImporting(true);
    try {
      // 대화를 만들기 전에 줄인다 — 줄이지 못하면 빈 대화를 남기지 않고 바로 알린다.
      const upload = await shrinkImageToFit(file);
      let targetConversationId = activeConversationId;
      if (!targetConversationId) {
        const created = await conversationAPI.create(scope.conversationScope, scope.courseId ?? null);
        targetConversationId = created.conversationId;
        setActiveConversationId(targetConversationId);
      }
      const result = await scheduleImportAPI.extract(targetConversationId, upload);
      setExtraction({ ...result, conversationId: targetConversationId });
    } catch (err) {
      setImportError(err.message || '조금 뒤에 다시 시도해 주세요.');
    } finally {
      setImporting(false);
    }
  }, [activeConversationId, importing, scope]);

  /**
   * 입력창에 이미지를 붙여넣으면 그대로 읽는다.
   *
   * 캡처 도구로 잘라 바로 붙여넣는 것이 근무표를 가져오는 가장 흔한 경로다. 파일로 저장한
   * 뒤 다시 고르게 하면 그 사이에 사진이 디스크에 남는다.
   */
  const handlePaste = useCallback((event) => {
    const item = [...(event.clipboardData?.items ?? [])]
      .find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    if (!item) return;
    const file = item.getAsFile();
    if (!file) return;
    event.preventDefault();
    // 과목 대화에서는 교재 사진으로 바로 넣고(일정표로 바꿀 수 있다), 그 밖에는 예전처럼 일정표로 읽는다.
    if (coursePhotos) {
      photos.add([file]);
      setPastedImage(file);
      return;
    }
    handleImageChosen(file);
  }, [handleImageChosen, coursePhotos, photos]);

  /**
   * 표 검토 창에서 고른 칸만 바로 달력에 넣는다.
   *
   * 서버는 근무 칸마다 후보를 만들어 돌려준다. 그중 고른 날짜(첫 칸으로부터 며칠째인지)의
   * 후보는 일괄 적용하고, 고르지 않은 것은 적용 안 함으로 닫는다 — 패널에 후보 카드를
   * 다시 하나씩 누르게 하지 않는다.
   *
   * 적용된 후보는 패널에 카드로 띄우지 않는다. 일괄 적용이 실패하면 창을 닫고 후보 카드로 남긴다. 창에서 다시 [추가]를 누르면 후보가
   * 두 벌 생기기 때문이다.
   */
  const handleImportConfirm = async ({ conversationId, selectedOffsets, ...body }) => {
    const created = await scheduleImportAPI.confirm(conversationId, {
      idempotencyKey: crypto.randomUUID(),
      ...body,
    });
    const base = Date.parse(`${body.periodStartDate}T00:00:00Z`);
    const offsetOf = (s) => {
      const day = String(s.payload?.startAt ?? '').slice(0, 10);
      return Math.round((Date.parse(`${day}T00:00:00Z`) - base) / 86400000);
    };
    const chosen = new Set(selectedOffsets ?? []);
    const applying = created.filter((s) => chosen.has(offsetOf(s)));
    const toDismiss = created.filter((s) => !chosen.has(offsetOf(s))).map((s) => s.suggestionId);

    setExtraction(null);
    await Promise.allSettled(toDismiss.map((id) => scheduleSuggestionAPI.dismiss(id)));
    if (applying.length === 0) return;

    // 잘 들어가면 패널에 카드를 남기지 않는다 — 달력에 이미 보인다. 실패했을 때만 카드로 남긴다.
    try {
      await scheduleSuggestionAPI.applyBatch(applying.map((s) => s.suggestionId));
      await onScheduleApplied?.();
    } catch (err) {
      setScheduleSuggestions((prev) => [...prev, ...applying]);
      setBatchState({ status: 'error', message: err.message || '조금 뒤에 다시 시도해 주세요.' });
    }
  };

  /**
   * 화면에 남아 있는 후보를 한 번에 적용한다. 전부 되거나 전부 안 된다 — 서버가 한
   * 트랜잭션으로 묶으므로 절반만 들어간 상태가 없다.
   */
  const handleApplyAll = async (ids) => {
    setBatchState({ status: 'working' });
    try {
      await scheduleSuggestionAPI.applyBatch(ids);
      setScheduleActionState((prev) => {
        const next = { ...prev };
        ids.forEach((id) => { next[id] = { status: 'applied' }; });
        return next;
      });
      setBatchState(null);
      await onScheduleApplied?.();
    } catch (err) {
      setBatchState({ status: 'error', message: err.message || '조금 뒤에 다시 시도해 주세요.' });
    }
  };

  const handleScheduleAction = async (suggestionId, action, editedPayload) => {
    setScheduleActionState((prev) => ({ ...prev, [suggestionId]: { status: 'working' } }));
    try {
      if (action === 'apply') await scheduleSuggestionAPI.apply(suggestionId, editedPayload ?? null);
      else await scheduleSuggestionAPI.dismiss(suggestionId);
      setScheduleActionState((prev) => ({
        ...prev, [suggestionId]: { status: action === 'apply' ? 'applied' : 'dismissed' },
      }));
      if (action === 'apply') await onScheduleApplied?.();
    } catch (err) {
      setScheduleActionState((prev) => ({
        ...prev, [suggestionId]: { status: 'error', message: err.message || '처리하지 못했습니다.' },
      }));
    }
  };

  /*
   * 옆 칸(범위·자료, 계획 방향)은 이 패널 밖에 있지만 같은 대화를 본다. 대화 상태를 두 곳에서 따로 들면
   * 같은 질문·다른 방향이 두 군데에 보이게 되므로, 원본은 여기 하나고 셸에는 읽을 값만 올린다.
   */
  const workspace = variant === 'workspace';
  const hasMessages = messages.length > 0;
  useEffect(() => {
    onConsultState?.({
      conversationId: activeConversationId,
      courseId: scope.courseId ?? null,
      hasMessages,
      direction: consultDirection,
      understanding: consultUnderstanding,
      stage: sending ? periodPlanStage : null,
      sending,
    });
  }, [onConsultState, activeConversationId, scope.courseId, hasMessages, consultDirection, consultUnderstanding,
    periodPlanStage, sending]);

  /*
   * 계획 상담 첫머리 질문(OpeningQuestions 머리말). 대화가 비어 있을 때만 쓰고, 못 읽으면 예전처럼 추천 문구를 보인다.
   * 범위(전체·과목)가 바뀌면 다시 읽는다.
   */
  // 질문은 어느 범위에서 받은 것인지와 함께 둔다 — 범위를 바꾼 직후 새 응답이 오기 전에 이전 범위의 질문을 보이지 않게.
  const [opening, setOpening] = useState({ key: null, list: [] });
  const wantsOpening = workspace && scope.kind === 'consult' && !hasMessages;
  useEffect(() => {
    // consultContextAPI를 부분만 모킹한 테스트에서도 죽지 않게 메서드가 있을 때만 부른다.
    if (!wantsOpening || !consultContextAPI?.openingQuestions) return undefined;
    let cancelled = false;
    const key = scopeKey;
    Promise.resolve().then(() => consultContextAPI.openingQuestions())
      .then((list) => { if (!cancelled) setOpening({ key, list: Array.isArray(list) ? list : [] }); })
      .catch(() => { if (!cancelled) setOpening({ key, list: [] }); });
    return () => { cancelled = true; };
  }, [wantsOpening, scopeKey]);
  const openingQuestions = wantsOpening && opening.key === scopeKey ? opening.list : [];
  /*
   * 고른 답을 입력창에 모은다. 사용자가 입력창에서 고친 글은 지우지 않는다: 입력창이 비었거나 직전에 모은 문장
   * 그대로면 새 문장으로 바꾸고, 직전 문장으로 시작하면 그 앞부분만 바꾸고 뒤에 쓴 글은 두며, 완전히 고쳐 썼으면
   * 새로 고른 답만 뒤에 붙인다. 다만 같은 질문의 예전 답 문장이 고친 글 안에 그대로 남아 있으면 그 부분만 새 답으로
   * 바꾼다(빼면 지운다) — 서로 다른 두 답이 함께 보내지지 않게.
   */
  const composeOpening = useCallback(({ text, previous, added, removed }) => {
    const current = inputText;
    let next;
    if (!current.trim() || current === previous) next = text;
    else if (previous && current.startsWith(previous)) next = `${text}${current.slice(previous.length)}`;
    else if (removed && current.includes(removed)) next = current.replace(removed, added ?? '').replace(/\s{2,}/g, ' ').trim();
    else next = added ? `${current.trimEnd()} ${added}` : current;
    typeInput(next);
    return next;
  }, [inputText, typeInput]);
  /** (2026-11-28) 첫머리 질문에 모두 답하면 모은 문장을 바로 보낸다. 예전에는 입력창에 모아 두고 사용자가 보내야 했다. */
  const completeOpening = useCallback((text) => {
    typeInput('');
    sendText(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeInput, sending]);

  const prompts = study ? SUGGESTED_PROMPTS.study : (SUGGESTED_PROMPTS[scope.kind] ?? SUGGESTED_PROMPTS.all);
  const visibleMessages = messages.filter((m) => m.role !== 'ASSISTANT' || m.streaming || m.content);

  return (
    <aside className={`ai-panel${workspace ? ' ai-panel-workspace' : ''}`}
      aria-label={study ? '같이 공부 대화' : (workspace ? '상담 대화' : 'AI')}>
      <header className="ai-panel-head">
        {study ? (
          <span className="study-head-title">
            {/* 본문은 숨겨 두었을 뿐이다 — 돌아가면 보던 화면이 그대로 있고, 대화도 이 과목의 대화로 남는다. */}
            <button type="button" className="study-back" onClick={study.onBack} title="같이 공부를 끝내고 돌아가요. 대화는 남아 있어요">
              <ArrowLeft size={15} aria-hidden="true" /> {study.backLabel}
            </button>
            <span className="ai-panel-title"><Sparkles size={15} /> 같이 공부</span>
          </span>
        ) : (
          <span className="ai-panel-title"><Sparkles size={15} /> {workspace ? '상담' : 'AI'}</span>
        )}
        <span className="ai-panel-head-actions">
          {study?.onOpenPane && (
            <Button variant="default" size="xs" type="button" className="consult-pane-toggle" onClick={study.onOpenPane}>
              <ListChecks size={14} /> 할 일·자료
            </Button>
          )}
          {/*
            좁은 화면에서는 옆 칸이 접혀 있다. 여는 버튼을 대화 머리에 둔다 — 넓은 화면에서는 두 칸이 이미
            보이므로 CSS가 이 버튼들을 숨긴다.
          */}
          {workspace && onOpenScopePane && (
            <Button variant="default" size="xs" type="button" className="consult-pane-toggle consult-scope-toggle" onClick={onOpenScopePane}>
              <FolderOpen size={14} /> 범위·자료
              {scopeSectionCount > 0 && <span className="consult-scope-toggle-count">· 자료 {scopeSectionCount}개</span>}
            </Button>
          )}
          {workspace && onOpenPreviewPane && (
            <Button variant="default" size="xs" type="button" className="consult-pane-toggle" onClick={onOpenPreviewPane}>
              <ListChecks size={14} /> 계획 미리보기
            </Button>
          )}
          {onOpenMemory && (
            <ActionIcon variant="subtle" color="gray" type="button" onClick={onOpenMemory}
              title="AI가 이해한 내 상황" aria-label="AI가 이해한 내 상황">
              <BrainCircuit size={16} />
            </ActionIcon>
          )}
          <ActionIcon variant="subtle" color="gray" type="button" onClick={openList} title="대화 목록" aria-label="대화 목록">
            <List size={16} />
          </ActionIcon>
          <ActionIcon variant="subtle" color="gray" type="button" onClick={startNewConversation} title="새 대화" aria-label="새 대화">
            <Plus size={16} />
          </ActionIcon>
          {/* 작업 공간에서는 이 패널이 화면의 가운데다 — 접을 곳이 없다. */}
          {!workspace && (
            <ActionIcon variant="subtle" color="gray" type="button" onClick={onCollapse} title="패널 접기" aria-label="패널 접기">
              <PanelRightClose size={16} />
            </ActionIcon>
          )}
        </span>
      </header>

      <div className="ai-panel-scope">
        <span className="ai-panel-scope-label">지금 참고</span>
        <span className="ai-panel-scope-value">{scope.label}</span>
      </div>

      {view === 'list' ? (
        <div className="ai-panel-body">
          <Button variant="default" type="button" className="ai-panel-back" onClick={() => setView('chat')}>
            <ArrowLeft size={14} /> 대화로 돌아가기
          </Button>
          {/* 목록에서 삭제하다 실패했을 때 아무 말도 없이 그대로 남아 있으면 안 된다. */}
          {loadError && <p className="ai-error">{loadError}</p>}
          {listLoading && <p className="ai-hint"><Loader2 size={14} className="spin" /> 불러오는 중...</p>}
          {!listLoading && conversationList.length === 0 && (
            <p className="ai-hint">아직 이 범위에서 나눈 대화가 없어요.</p>
          )}
          {/* 행 전체를 button으로 두면 삭제 버튼을 button 안에 중첩하게 된다 —
              열기와 삭제는 각각 독립된 조작이므로 container + 두 개의 button으로 나눈다. */}
          {conversationList.map((item) => (
            <div
              key={item.conversationId}
              className={`ai-conv-row${item.conversationId === activeConversationId ? ' is-active' : ''}`}
            >
              <button
                type="button"
                className="ai-conv-item"
                onClick={() => selectConversation(item.conversationId)}
              >
                <MessageCircle size={13} />
                <span className="ai-conv-item-title">{item.title || '(제목 없음)'}</span>
                {item.pendingProposalCount > 0 && (
                  <span className="ai-conv-item-badge">검토 전 {item.pendingProposalCount}</span>
                )}
                <span className="ai-conv-item-time">{formatRelativeTime(item.lastMessageAt)}</span>
              </button>
              <ActionIcon variant="subtle" color="gray"
                type="button"
                className="ai-conv-delete"
                aria-label="대화 삭제"
                title="대화 삭제"
                disabled={deletingId === item.conversationId}
                onClick={() => handleDeleteConversation(item.conversationId)}
              >
                {deletingId === item.conversationId
                  ? <Loader2 size={14} className="spin" />
                  : <Trash2 size={14} />}
              </ActionIcon>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="ai-panel-body" ref={bodyRef} onScroll={handleBodyScroll}>
            {loadingHistory && <p className="ai-hint"><Loader2 size={14} className="spin" /> 대화를 불러오는 중...</p>}
            {loadError && <p className="ai-error">{loadError}</p>}

            {!loadingHistory && visibleMessages.length === 0 && (
              <div className="ai-empty">
                {wantsOpening && openingQuestions.length > 0 ? (
                  <>
                    <p className="ai-hint">이번 주를 같이 짜기 전에 몇 가지만 여쭤볼게요. 다 고르면 바로 보내요.</p>
                    <OpeningQuestions key={`${scopeKey}|${openingQuestions.map((q) => q.id).join(',')}`}
                      questions={openingQuestions} onCompose={composeOpening} onFocusInput={focusInput}
                      onComplete={completeOpening} />
                  </>
                ) : (
                  <>
                    <p className="ai-hint">{scope.emptyHint}</p>
                    <div className="ai-prompt-list">
                      {prompts.map((prompt) => (
                        <button key={prompt} type="button" className="ai-prompt" onClick={() => typeInput(prompt)}>
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {visibleMessages.map((m) => (
              <div key={m.key} className={`ai-bubble ai-bubble-${m.role.toLowerCase()}`}>
                {m.reading && !m.content ? (
                  <p className="consult-evidence-reading" role="status">
                    <Loader2 size={13} className="spin" aria-hidden="true" /> {m.reading}
                  </p>
                ) : (
                  <p>{m.content}{m.streaming && <span className="ai-cursor" aria-hidden="true" />}</p>
                )}
                {!m.streaming && m.evidence && <ConsultEvidence evidence={m.evidence} />}
                {(m.photoIds ?? []).length > 0 && (
                  <ul className="ai-bubble-photos" aria-label="붙인 교재 사진">
                    {m.photoIds.map((id) => {
                      const p = photoInfo[id];
                      return (
                        <li key={id} className="ai-bubble-photo">
                          {/* 제목에 단원 제목이 이미 들어 있으면 단원은 다시 쓰지 않고, 추정 여부와 목차 순번만 덧붙인다. */}
                          <Badge component="span" color="gray" className="chip chip-status" title={p?.topic ? photoTopicText(p.topic) : undefined}>
                            {p?.title ?? '교재 사진'}
                            {p?.topic && !(p.title ?? '').includes(p.topic.title) ? ` · ${photoTopicText(p.topic)}` : ''}
                            {p?.link === 'GUESSED' ? ' · 단원 추정' : ''}
                          </Badge>
                          {p && (p.originalAvailable ? (
                            <>
                              <Button variant="default" size="xs" type="button" onClick={() => openPhotoOriginal(id)}>
                                원본 보기
                              </Button>
                              <Button variant="default" size="xs" type="button" onClick={() => deletePhotoOriginal(id)}
                                title="읽은 글은 남아요">
                                원본 지우기
                              </Button>
                            </>
                          ) : <span className="ai-photo-gone">원본은 지워졌어요(읽은 글은 남아요)</span>)}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))}

            {/*
              * 후보가 여럿이면 한 번에 적용할 수 있게 한다. 근무표 한 장이 대여섯 개를
              * 만들고, 그것을 하나씩 누르게 하는 것은 화면이 사용자에게 일을 넘기는 것이다.
              * 카드는 그대로 둔다 — 새 카드를 만들면 같은 후보를 두 곳에서 그리게 된다.
              */}
            {pendingScheduleIds.length > 1 && (
              <div className="ai-schedule-batch">
                <span>일정 후보 {pendingScheduleIds.length}개</span>
                <Button variant="default" size="xs" type="button"
                  disabled={batchState?.status === 'working'}
                  onClick={() => handleApplyAll(pendingScheduleIds)}>
                  {batchState?.status === 'working'
                    ? <Loader2 size={13} className="spin" /> : null} 모두 적용
                </Button>
              </div>
            )}
            {batchState?.status === 'error' && <p className="ai-error">{batchState.message}</p>}

            {changeBundles.map((bundle) => (
              <ChangeBundleCard key={bundle.bundleId} bundle={bundle} onApplied={() => onScheduleApplied?.()}
                onClose={(id) => setChangeBundles((prev) => prev.filter((b) => b.bundleId !== id))} />
            ))}

            {scheduleSuggestions.map((suggestion) => (
              <ScheduleSuggestionCard
                key={suggestion.suggestionId}
                suggestion={suggestion}
                state={scheduleActionState[suggestion.suggestionId]}
                onApply={(id, payload) => handleScheduleAction(id, 'apply', payload)}
                onDismiss={(id) => handleScheduleAction(id, 'dismiss')}
                onClose={(id) => setScheduleSuggestions((prev) => prev.filter((s) => s.suggestionId !== id))}
              />
            ))}

            {contextSuggestions.filter((s) => !HIDDEN_CONTEXT_OPERATIONS.has(s.operation)).map((suggestion) => {
              const copy = contextSuggestionCopy(suggestion.operation);
              const state = contextActionState[suggestion.suggestionId];
              const resolved = state?.status === 'applied' || state?.status === 'dismissed';
              return (
                <div key={suggestion.suggestionId} className="ai-context-card">
                  <p className="ai-context-heading">{copy.heading}</p>
                  {suggestion.operation === 'SUPERSEDE' ? (
                    <>
                      {suggestion.targetContextContent && (
                        <p className="ai-context-before">{suggestion.targetContextContent}</p>
                      )}
                      <p className="ai-context-after">{suggestion.proposedContent}</p>
                    </>
                  ) : (
                    <p className="ai-context-after">
                      {suggestion.operation === 'ADD' ? suggestion.proposedContent : suggestion.targetContextContent}
                    </p>
                  )}
                  {suggestion.reason && <p className="ai-context-reason">{suggestion.reason}</p>}
                  {state?.status === 'error' && <p className="ai-error">{state.message}</p>}
                  {resolved ? (
                    <p className="ai-context-resolved">
                      {state.status === 'applied' ? '기억해뒀어요.' : '저장하지 않았어요.'}
                    </p>
                  ) : (
                    <div className="ai-context-actions">
                      <Button variant="default" size="xs" type="button"
                        onClick={() => handleContextAction(suggestion.suggestionId, 'dismiss')}
                        disabled={state?.status === 'working'}>
                        {copy.secondaryLabel}
                      </Button>
                      <Button size="xs" type="button"
                        onClick={() => handleContextAction(suggestion.suggestionId, 'apply')}
                        disabled={state?.status === 'working'}>
                        {copy.primaryLabel}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}

            {/*
              이해한 내용이 질문보다 먼저다 — "이렇게 알아들었어요"를 보고 나서 다음 질문에 답하는 순서가 자연스럽다.
              두 카드 모두 서버가 실어 줬을 때만 나온다.
            */}
            {!sending && (consultUnderstanding.length > 0 || consultChanges.length > 0) && (
              <ConsultUnderstandingCard
                key={`u-${activeConversationId ?? 'new'}-${consultUnderstanding.map((l) => l.id).join(',')}-${
                  consultChanges.map((c) => c.changeId ?? c.oldContextId).join(',')}`}
                lines={consultUnderstanding}
                changes={consultChanges}
                onEdit={handleUnderstandingEdit}
                onRestate={handleUnderstandingRestate}
                onUndo={handleChangeUndo}
                onKeep={handleUnderstandingKeep}
              />
            )}
            {consultQuestion && !sending && (
              <ConsultQuestionCard
                key={`q-${consultQuestion.id}`}
                question={consultQuestion}
                disabled={sending}
                onAnswer={handleQuestionAnswer}
                onPlanNow={handlePlanNow}
                onFocusInput={focusInput}
              />
            )}

            {quickReplies.length > 0 && !sending && (
              <div className="ai-quick-replies" role="group" aria-label="빠른 답">
                {quickReplies.map((text) => (
                  <Button variant="default" size="xs" radius="xl" key={text} type="button" className="chip" onClick={() => handleQuickReply(text)}>
                    {text}
                  </Button>
                ))}
              </div>
            )}

            {/*
              기간이 없는 OFFER는 무엇을 만들지 모르는 버튼이다 — 눌러도 서버가 400으로
              거절한다. 정상 응답에는 서버가 항상 기간을 싣지만, 그렇지 않은 응답에서는
              눌리는 버튼 대신 아무것도 보여주지 않는다.
            */}
            {currentOffer?.periodStartDate && !sending && (
              <div className="ai-offer">
                {/*
                  기간을 숨기고 버튼만 보여주면 사용자는 AI가 어떻게 해석했는지 모르는 채로
                  누르게 된다. 그러면 "사용자가 승인한 기간"이라고 부를 수 없다 — 날짜를 보고
                  누른 것만 승인이다. 다르면 대화로 고쳐 말하면 새 OFFER가 온다.
                */}
                {currentOffer.periodStartDate && (
                  <p className="ai-hint">
                    계획 기간 {formatPeriod(currentOffer.periodStartDate, currentOffer.periodEndDate)}
                    {currentOffer.intensity ? ` · ${PLAN_INTENSITY_LABEL[currentOffer.intensity] ?? currentOffer.intensity}` : ''}
                    {currentOffer.type === 'CREATE_PERIOD_PLAN' ? ' · 검토 후 계획으로 확정돼요' : ''}
                  </p>
                )}
                {/*
                  (2026-11-28) 예전에는 여기에 "이 전제로 만들어요" 전제 목록과 "다르면 누르기 전에…" 안내를 보였다. 이제 없앤다 —
                  기간 계획 OFFER는 도착하면 바로 초안을 만들고, 확정은 검토 화면의 확인 바에서만 한다.
                */}
                <Button type="button" className="ai-offer-btn" onClick={handleCreateProposalFromOffer}>
                  {currentOffer.label || '이 내용으로 초안 만들기'}
                </Button>
              </div>
            )}

            {periodPlanStage && sending && (
              <p className="ai-hint" role="status"><Loader2 size={13} className="spin" /> {periodPlanStage}…</p>
            )}

            {periodPlanNotice != null && (
              <p className="ai-applied">
                <Sparkles size={13} />{' '}
                {/* 되살린 초안은 화면을 옮기지 않는다 — "표시했어요"라고 말하지 않고 어디에 있는지만 알린다. */}
                {/* 일정 탭에서는 초안이 탭을 옮기지 않고 그 격자 위에 올라간다(2026-11-28, MainShell handlePeriodPlan). */}
                {scope?.kind === 'schedule'
                  ? `계획 초안 ${periodPlanNotice.count}개를 왼쪽 일정에 올려 두었어요. 확인하고 아래에서 확정해 주세요.`
                  : periodPlanNotice.restored
                  ? `아직 확정하지 않은 계획 초안 ${periodPlanNotice.count}개가 있어요. 계획 탭에서 이어서 볼 수 있어요.`
                  : (workspace
                    ? `계획 초안 ${periodPlanNotice.count}개를 만들었어요. 계획 미리보기에서 확인하고 적용해 주세요.`
                    : `계획 초안 ${periodPlanNotice.count}개를 계획 화면에 표시했어요. 확인하고 확정해주세요.`)}
              </p>
            )}

            {/* 초안 자체는 화면에 있다. 여기서는 그쪽을 가리키기만 한다. */}
            {draft && (
              <button type="button" className="ai-draft-link" onClick={onFocusDraft}>
                <Sparkles size={13} />
                <span>초안 {draft.cards.filter((c) => !c.excluded).length}개를 화면에 표시했어요. 확인하고 적용해주세요.</span>
              </button>
            )}

            {appliedNotice && (
              <p className="ai-applied"><CircleCheck size={14} /> 적용했어요.</p>
            )}

            {sendError && <p className="ai-error">{sendError}</p>}
          </div>

          {/*
            좁은 화면에서는 초안이 시트 안에 있다. 빠진 프로젝트나 "시간은 가정"처럼 놓치면 안 되는 사실은
            시트를 열지 않아도 입력창 바로 위에 한 줄로 보인다. 누르면 미리보기가 열린다.
          */}
          {workspace && draftNotice && (
            <button type="button" className="consult-draft-notice" onClick={onOpenPreviewPane}>
              <ListChecks size={13} aria-hidden="true" />
              <span>{draftNotice}</span>
            </button>
          )}

          <ConsultPhotoTray
            items={photos.items}
            notice={photos.notice ?? photoNotice}
            onRetry={photos.retry}
            onRemove={photos.remove}
            onTopic={photos.setTopic}
          />
          {pastedImage && (
            <p className="ai-paste-choice hint" role="group" aria-label="붙여넣은 이미지">
              붙여넣은 이미지를 교재 사진으로 넣었어요.
              <Button variant="subtle" size="compact-xs" type="button"
                onClick={() => {
                  const file = pastedImage;
                  const added = photos.items.find((it) => it.file === file);
                  if (added) photos.remove(added.localId);
                  setPastedImage(null);
                  handleImageChosen(file);
                }}>
                일정표로 가져오기로 바꾸기
              </Button>
              <Button variant="subtle" size="compact-xs" type="button" aria-label="안내 닫기" onClick={() => setPastedImage(null)}>×</Button>
            </p>
          )}

          {activePicked && (
            <p className="ai-picked-schedule" role="group" aria-label="같이 보낼 일정">
              <CalendarDays size={13} aria-hidden="true" />
              <span>{activePicked.label}</span>
              <Button variant="subtle" color="gray" size="compact-xs" type="button" aria-label="고른 일정 빼기"
                title="이 일정들을 요청에서 뺍니다" onClick={() => setPickedSchedule(null)}>×</Button>
            </p>
          )}

          <footer className="ai-panel-foot">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                // 같은 파일을 다시 고를 수 있게 값을 비운다. 안 그러면 두 번째 선택에서
                // change가 안 뜬다.
                e.target.value = '';
                handleImageChosen(file);
              }}
            />
            {coursePhotos && (
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                hidden
                aria-label="교재 사진 고르기"
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = '';
                  photos.add(files);
                }}
              />
            )}
            {coursePhotos ? (
              <div className="ai-attach-wrap">
                <Button variant="default"
                  type="button"
                  className="ai-attach"
                  onClick={() => setAttachMenuOpen((o) => !o)}
                  disabled={sending || loadingHistory || importing}
                  aria-label="사진 첨부"
                  aria-haspopup="menu"
                  aria-expanded={attachMenuOpen}
                  title="교재 사진을 같이 보거나, 일정표 사진을 일정 후보로 가져와요"
                >
                  {importing || photos.busy ? <Loader2 size={15} className="spin" /> : <ImagePlus size={15} />}
                </Button>
                {attachMenuOpen && (
                  <div className="ai-attach-menu" role="menu">
                    <button type="button" role="menuitem"
                      onClick={() => { setAttachMenuOpen(false); photoInputRef.current?.click(); }}>
                      <BookOpen size={14} aria-hidden="true" /> 교재 사진 같이 보기
                    </button>
                    <button type="button" role="menuitem"
                      onClick={() => { setAttachMenuOpen(false); fileInputRef.current?.click(); }}>
                      <CalendarDays size={14} aria-hidden="true" /> 일정표 가져오기
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Button variant="default"
                type="button"
                className="ai-attach"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending || loadingHistory || importing}
                aria-label="일정표 이미지 첨부"
                title="근무표 같은 일정표 이미지를 넣으면 일정 후보로 만들어요. 교재 사진은 과목 대화에서 올릴 수 있어요"
              >
                {importing ? <Loader2 size={15} className="spin" /> : <ImagePlus size={15} />}
              </Button>
            )}
            <Textarea
              ref={inputRef}
              className="ai-textarea"
              placeholder={inputHint ? `${inputHint} — 여기에 적어 주세요` : scope.placeholder}
              value={inputText}
              onChange={(e) => typeInput(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
              }}
              /*
                응답을 기다리는 동안에도 다음 말을 쓸 수 있다. 보내기만 막는다 — 질문 카드나 진행 표시가
                자유 입력을 가로막지 않는다.
              */
              disabled={loadingHistory}
              rows={2}
            />
            <Button
              type="button"
              className="ai-send"
              onClick={handleSend}
              disabled={sending || loadingHistory || (!inputText.trim() && photos.readyIds.length === 0)}
              aria-label="보내기"
            >
              {sending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
            </Button>
          </footer>

          {importing && (
            <p className="ai-import-status" role="status">
              <Loader2 size={13} className="spin" /> 표를 읽고 있어요. 십여 초 걸려요.
            </p>
          )}
          {importError && <p className="ai-error">{importError}</p>}

          {extraction && (
            <ScheduleImportReviewModal
              extraction={extraction}
              conversationId={extraction.conversationId}
              onCancel={() => setExtraction(null)}
              onConfirm={handleImportConfirm}
            />
          )}
        </>
      )}
    </aside>
  );
}
