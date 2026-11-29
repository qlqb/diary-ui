/**
 * 프로젝트 작업 공간.
 *
 * 관리 페이지가 아니다. 열었을 때 가장 먼저 느껴야 하는 것은 "여기에서 AI와 이 주제를 계속
 * 이어갈 수 있다"이고, 그래서 맨 위가 현재 상태 + 이어서 물어볼 것이다. 오른쪽 AI 패널은
 * 이 화면에 들어온 순간 이 프로젝트로 범위가 바뀌어 있다.
 *
 * 학습 지도는 이 화면의 두 번째 구역이다("작업 공간 / 학습 지도"). 예전에는 맨 아래 접힌 블록이라
 * 자료 하나하나에 딸린 부속처럼 보였고, 프로젝트 전체가 어떻게 생겼는지 볼 곳이 없었다. 다만 지도는
 * 여전히 선택이다 — 정리하지 않아도 상담·계획은 그대로 되고, 지도 화면이 그 말을 직접 한다.
 *
 * 자료는 올리는 순간부터 AI가 쓸 수 있다. 구조 분석(topic 트리 만들기)은 계획·진도 관리를
 * 하고 싶을 때만 누르는 별도 선택지이고, 검수를 마쳐야 질문할 수 있는 구조가 아니다.
 */

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, FileText, Sparkles, Upload, Archive, Pencil, Loader2, Link2, X,
  MessageSquare, MoreHorizontal, Unlink, Download,
} from 'lucide-react';
import ExecutionRow from '../../components/ExecutionRow.jsx';
import DraftRow from '../../components/DraftRow.jsx';
import ProjectLearningMap from '../learning/ProjectLearningMap.jsx';
import MaterialReview from '../learning/MaterialReview.jsx';
import TextbookPanel from './TextbookPanel.jsx';
import StudyStatePanel from './StudyStatePanel.jsx';
import { ItemWorkspaceContext } from '../today/itemWorkspaceContext.js';
import ClassCheckPanel from '../classcheck/ClassCheckPanel.jsx';
import MaterialWeekReview from '../learning/MaterialWeekReview.jsx';
import { weekApi } from '../learning/materialWeekApi.js';
import AssignmentSection from './AssignmentSection.jsx';
import ProjectTidyPanel from './ProjectTidyPanel.jsx';
import AnalysisBatchCard from '../materials/AnalysisBatchCard.jsx';
import { useAnalysisBatches } from '../materials/useAnalysisBatches.js';
import { useUploadEstimate } from '../materials/useUploadEstimate.js';
import AnalysisStatusChip from '../../components/AnalysisStatusChip.jsx';
import { isAnalysisInProgress } from '../../lib/analysisLabels.js';
import { adjustmentFor } from '../../ai/useProposalDraft.js';
import {
  courseAPI, courseNoteAPI, executionItemAPI, materialAPI, materialAnalysisAPI,
  materialAnalysisStatusAPI, materialStoreAPI,
  planAPI, topicAPI, zipImportAPI } from '../../api/api.js';
import {
  MaterialType, MATERIAL_TYPE_HINT, EXTRACTION_STATUS_LABEL, ExtractionStatus,
} from '../../types/learning.js';
import MaterialTypeSelect from '../../components/MaterialTypeSelect.jsx';
import MaterialFileLink from '../../components/MaterialFileLink.jsx';
import { downloadMaterialFile } from '../../lib/materialFile.js';
import { MATERIAL_ACCEPT, SHELL_SCRIPT_HINT, isArchiveFile } from '../../lib/materialFormats.js';
import MaterialStages from '../materials/MaterialStages.jsx';
import { CONSULT_BEFORE_APPROVAL, dailyLimitCopy, materialStages } from '../../lib/materialStages.js';
import ZipImportPanel from '../../components/ZipImportPanel.jsx';
import { todayString } from '../../lib/datetime.js';
import { formatDateKo, toIsoDate } from '../../lib/planTime.js';
import { describeEstimate, estimateBasisNote, formatBytes, UPLOAD_TIME_NOTE } from '../../lib/analysisBatch.js';
import '../../styles/learning-map.css';
import '../../styles/project-tidy.css';
import '../../styles/material-weeks.css';
import {
  currentSlotKey, materialWeekChip, slotOptions, slotRequest,
} from '../../lib/materialWeeks.js';
import {
  groupMaterialsByWeek, MATERIAL_SORT_LABEL, MaterialSort, MaterialView, sortMaterials,
} from '../../lib/materialListView.js';

/** 화면 보기 설정 읽기·쓰기. 저장소가 막힌 환경(사생활 보호 창 등)에서도 화면은 그대로 돈다. */
function readPref(key, fallback) {
  try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function writePref(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* 기억하지 못해도 화면은 돈다 */ }
}

import { ActionIcon, Badge, Button, Menu, NativeSelect, SegmentedControl, TextInput } from '@mantine/core';
/**
 * 교재 정보 한 줄.
 *
 * 제목만으로는 어느 책인지 알 수 없다 — `자료구조`, `운영체제` 같은 제목은 수십 종이고
 * 판이 다르면 목차도 다르다. 저자와 출판사가 있어야 사람이 "내가 쓰는 책이 맞다"를
 * 판정할 수 있고, ISBN이 있으면 확정된다.
 *
 * 지금까지 이 값들은 자료 분석 검토 화면에서 한 번 스쳐 지나가고 다시 볼 데가 없었다.
 * 정작 "어, 내 책이 이거 맞나" 싶어지는 것은 몇 주 뒤 이 화면에서다.
 *
 * 비어 있는 항목은 자리를 만들지 않는다 — AI가 못 찾은 것과 값이 없는 것을 구분해
 * 보여줄 방법이 지금은 없고, `미확인`을 줄줄이 세워봐야 읽을 것만 늘어난다.
 */
function TextbookLine({ project }) {
  const parts = [project.textbookAuthor, project.textbookPublisher].filter(Boolean);

  return (
    <span className="view-sub-dim project-textbook">
      {' '}교재 {project.textbookTitle}
      {parts.length > 0 && ` · ${parts.join(' · ')}`}
      {project.textbookEdition && ` · ${project.textbookEdition}`}
      {project.textbookIsbn && (
        <span className="project-textbook-isbn">ISBN {project.textbookIsbn}</span>
      )}
    </span>
  );
}

export default function ProjectWorkspace({
  courseId, onBack, onAsk, draft, onPatchCard, onToggleExclude, onProjectsChanged, refreshToken,
  onCreatePlan, onOpenPlan, onItemDeleted,
  onOpenConsult = null, initialSection = null,
}) {
  /** 같이 공부로 들어가는 길(셸이 준다). 셸 밖(단독 테스트)에서는 없다. */
  const studyHub = useContext(ItemWorkspaceContext);
  const [project, setProject] = useState(null);
  const [currentPlan, setCurrentPlan] = useState(null);
  const [planItems, setPlanItems] = useState([]);
  const [planLoading, setPlanLoading] = useState(true);
  const [materials, setMaterials] = useState([]);
  /**
   * 지금 들고 있는 materials가 어느 프로젝트 것인지.
   *
   * courseId는 prop이라 프로젝트를 바꾸는 순간 바뀌지만, materials는 load()가 끝날 때까지
   * 이전 프로젝트 것이 남아 있다. 그 틈을 구분할 값이 없으면 MaterialsSection의 초안
   * 복원이 "새 courseId × 이전 프로젝트 자료"로 서버에 묻게 된다.
   */
  const [materialsCourseId, setMaterialsCourseId] = useState(null);
  const [notes, setNotes] = useState([]);
  const [executions, setExecutions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  /** 'work' | 'map'. 바깥에서 "학습 지도를 열어 달라"고 들어오면 지도부터 보인다. */
  const [section, setSection] = useState(initialSection === 'map' ? 'map' : 'work');
  /** 익숙함 표식·진도가 바뀌면 지도를 다시 읽게 하는 카운터. */
  const [mapRefresh, setMapRefresh] = useState(0);
  const proposalsRef = useRef(null);
  const materialsRef = useRef(null);
  /** 자료 분석이 끝나 변경안·과제 후보가 새로 생겼을 때 그 두 구역만 다시 읽게 하는 카운터. */
  const [proposalRefresh, setProposalRefresh] = useState(0);
  const [renaming, setRenaming] = useState(false);


  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projectData, materialsData, notesData, executionsData] = await Promise.all([
        courseAPI.get(courseId),
        materialAPI.listByCourse(courseId),
        courseNoteAPI.list(courseId),
        executionItemAPI.getByCourse(courseId, todayString()),
      ]);
      setProject(projectData);
      setMaterials(materialsData ?? []);
      // 목록과 그 목록의 주인을 함께 세운다. 따로 두면 그 사이가 또 틈이 된다.
      setMaterialsCourseId(courseId);
      setNotes(notesData ?? []);
      setExecutions(executionsData ?? []);
    } catch (err) {
      setError(err.message || '프로젝트를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  /**
   * 항목의 익숙함 표식. 계획이 이 값을 근거로 읽어 "이미 알아요"한 내용을 빼거나 훑는다.
   *
   * 진행 상태를 건드리지 않는다 — 그쪽은 "이 앱에서 학습했는가"이고 이건 "이미 알고
   * 있는가"다. 실패하면 조용히 지나가지 않고 목록을 다시 읽어 화면과 서버를 맞춘다.
   */
  const markTopic = useCallback(async (topicId, mark) => {
    try {
      await topicAPI.updateUserMark(topicId, mark);
    } finally {
      setMapRefresh((v) => v + 1);
    }
  }, []);

  /** 다른 구역의 한 지점으로 데려간다. 구역을 바꾼 뒤 그려지고 나서 스크롤·포커스한다. */
  const revealIn = useCallback((nextSection, ref) => {
    setSection(nextSection);
    setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const reduce = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      el.focus?.();
    }, 0);
  }, []);

  useEffect(() => { load(); }, [load, refreshToken]);

  /*
   * 대표 계획. 서버가 기간 짧은 순으로 정렬해 주므로 첫 번째를 그대로 쓴다 —
   * 화면이 재정렬하지 않는다. courseId를 반드시 넘긴다: 안 넘기면 이 프로젝트와 무관한,
   * 기간이 더 짧은 다른 계획이 대표로 뜬다.
   */
  useEffect(() => {
    let cancelled = false;
    setPlanLoading(true);
    const today = toIsoDate(new Date());
    planAPI.findCoveringDate(today, courseId)
      .then(async (plans) => {
        if (cancelled) return;
        const first = plans[0] ?? null;
        setCurrentPlan(first);
        if (!first) { setPlanItems([]); return; }
        // 계획 화면과 같은 규칙 — 스냅샷이 아니라 현재 execution_items를 본다.
        const items = await executionItemAPI.getByDateRange(first.startDate, first.endDate, true);
        if (!cancelled) setPlanItems(items.filter((i) => i.courseId === courseId));
      })
      .catch(() => { if (!cancelled) { setCurrentPlan(null); setPlanItems([]); } })
      .finally(() => { if (!cancelled) setPlanLoading(false); });
    return () => { cancelled = true; };
  }, [courseId, refreshToken]);

  /* 아직 안 끝난 것 중 가장 이른 것. 날짜 없는 항목은 뒤로 보낸다. */
  const nextPlanItem = [...planItems]
    .filter((i) => i.status === 'PLANNED')
    .sort((a, b) => String(a.scheduledDate ?? '9999').localeCompare(String(b.scheduledDate ?? '9999')))[0] ?? null;

  const assessments = notes.filter((n) => n.category === 'ASSESSMENT');

  /*
   * 끝난 것도 함께 보여준다 — 이 프로젝트로 오늘 무엇을 했는지가 안 보이면 "아직 아무것도
   * 없다"는 잘못된 인상을 준다. 아직 할 것이 위로 오도록 정렬만 바꾼다.
   */
  const relatedExecutions = [...executions].sort((a, b) => {
    const rank = (s) => (s === 'PLANNED' ? 0 : s === 'HOLD' ? 1 : 2);
    return rank(a.status) - rank(b.status)
      || String(a.scheduledDate ?? '').localeCompare(String(b.scheduledDate ?? ''));
  });
  const projectDraftCards = (draft?.cards ?? []).filter((c) => c.operation === 'CREATE');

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
      // 보류 항목은 이 화면에도 그대로 나타난다 — 여기서도 다시 꺼내거나 지울 수 있어야
      // 오늘 화면에서만 손댈 수 있는 반쪽짜리가 되지 않는다.
      else if (action === 'resume') await executionItemAPI.resume(item.executionItemId, item.version);
      else if (action === 'delete') {
        await executionItemAPI.delete(item.executionItemId, item.version);
        // 되돌릴 수 있게 알린다. 확인을 묻지 않는 대신 지운 뒤에 되돌릴 길을 준다.
        onItemDeleted?.(item);
      }
      await load();
      return { ok: true };
    } catch (err) {
      setError(err.message || '처리하지 못했습니다.');
      return { ok: false, code: err.code ?? null, message: err.message ?? null };
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !project) {
    return <div className="view"><p className="view-dim">불러오는 중...</p></div>;
  }

  return (
    <div className="view">
      <header className="view-head">
        <div className="project-head">
          <ActionIcon variant="subtle" color="gray" type="button" onClick={onBack} aria-label="프로젝트 목록으로">
            <ArrowLeft size={18} />
          </ActionIcon>
          <div>
            <h1 className="view-title">{project?.title}</h1>
            <p className="view-sub">
              {project?.groupLabel && <Badge component="span" color="gray" className="chip">{project.groupLabel}</Badge>}
              {project?.textbookTitle && <TextbookLine project={project} />}
            </p>
          </div>
        </div>
        <div className="project-head-actions">
          <ActionIcon variant="subtle" color="gray" type="button" onClick={() => setRenaming(true)} aria-label="이름/분류 수정" title="이름·분류 수정">
            <Pencil size={15} />
          </ActionIcon>
          <ActionIcon variant="subtle" color="gray"
            type="button"

            aria-label="프로젝트 보관"
            title="프로젝트 보관"
            onClick={async () => {
              // 보관함(C-3)이 실제로 있으므로 "다시 꺼낼 수 있다"는 말이 지켜진다.
              // 복원 UI가 없던 시절의 "나중에 다시 꺼낼 수 있어요"는 거짓말이었다.
              if (!window.confirm(
                '보관할까요? 현재 프로젝트 목록에서 숨겨져요.\n'
                + '보관함에서 다시 꺼낼 수 있고, 기존 기록은 그대로 유지됩니다.',
              )) return;
              try {
                await courseAPI.archive(courseId);
                await onProjectsChanged?.();
                onBack();
              } catch (err) {
                setError(err.message || '보관하지 못했습니다.');
              }
            }}
          >
            <Archive size={15} />
          </ActionIcon>
        </div>
      </header>

      {renaming && (
        <RenameForm
          project={project}
          onCancel={() => setRenaming(false)}
          onSaved={async () => { setRenaming(false); await load(); await onProjectsChanged?.(); }}
        />
      )}

      {error && <p className="view-error">{error}</p>}

      <section className="project-status">
        {/*
          목차 순서를 학습 순서로 쓰던 자리를 계획이 대신한다.
          find(IN_PROGRESS) ?? find(NOT_STARTED)는 "다음에 뭘 하지"에 목차 순서로만 답할 수
          있었다 — 기간도 우선순위도 모르는 답이다. 이제는 이 프로젝트 항목을 담은 계획 중
          기간이 가장 짧은 것을 대표로 삼고, 그 계획의 다음 항목을 보여준다.
        */}
        <div className="project-status-line">
          <span className="project-status-label">이번 계획</span>
          <span className="project-status-value">
            {planLoading
              ? '불러오는 중…'
              : currentPlan
                ? `${currentPlan.title} (${formatDateKo(currentPlan.startDate)}~${formatDateKo(currentPlan.endDate)})`
                : '아직 계획을 세우지 않았어요'}
          </span>
          {!planLoading && !currentPlan && onCreatePlan && (
            <Button size="xs" type="button" onClick={() => onCreatePlan(courseId)}>
              계획 만들기
            </Button>
          )}
          {currentPlan && onOpenPlan && (
            <Button variant="default" size="xs" type="button" onClick={() => onOpenPlan(currentPlan.planVersionId)}>
              계획 열기
            </Button>
          )}
        </div>
        {nextPlanItem && (
          <div className="project-status-line">
            <span className="project-status-label">다음</span>
            <span className="project-status-value">
              {nextPlanItem.title}
              {nextPlanItem.scheduledDate && <> · {formatDateKo(nextPlanItem.scheduledDate)}</>}
              {nextPlanItem.estimatedMinutes != null && <> · {nextPlanItem.estimatedMinutes}분</>}
            </span>
          </div>
        )}
        {assessments.length > 0 && (
          <div className="project-status-line">
            <span className="project-status-label">중요 일정</span>
            <span className="project-status-value">
              {assessments.slice(0, 3).map((n) => `${n.label} ${n.detail}`).join(' · ')}
            </span>
          </div>
        )}
        {/* (2026-11-28) 예전에는 이 버튼들이 입력창만 채웠다. 묻는 말이 정해져 있어 이제 바로 보낸다. */}
        <div className="project-ask-row">
          {nextPlanItem && (
            <Button size="xs" type="button"
              onClick={() => {
                // 그 항목으로 같이 공부를 열고(할 일·자료가 옆에 선다), 늘 보내던 첫 말을 그대로 보낸다.
                studyHub?.study?.(nextPlanItem);
                onAsk(`${nextPlanItem.title} 이어서 하려고 해. 어디부터 보면 좋을까?`, { send: true });
              }}>
              <Sparkles size={13} /> 이어하기
            </Button>
          )}
          <Button variant="default" size="xs" type="button" onClick={() => onAsk('오늘 30분만 해보고 싶어. 뭘 하면 좋을까?', { send: true })}>
            오늘 30분 해보기
          </Button>
          {materials.length > 0 && (
            <Button variant="default" size="xs" type="button" onClick={() => onAsk('올린 자료 내용을 요약해줘.', { send: true })}>
              자료 내용 물어보기
            </Button>
          )}
          <Button variant="default" size="xs" type="button" onClick={() => onAsk('이번 주 계획을 짜줘.', { send: true })}>
            이번 주 계획 요청
          </Button>
        </div>
      </section>

      {/*
        구역 전환. 라우터가 없어서 상태 하나로 나눈다. 탭은 색이 아니라 aria-selected와 밑줄로 고른 쪽을 알린다.
      */}
      <div className="project-sections" role="tablist" aria-label="프로젝트 구역">
        <button type="button" role="tab" id="project-tab-work" aria-selected={section === 'work'}
          aria-controls="project-panel-work"
          className={`project-section-tab${section === 'work' ? ' is-active' : ''}`}
          onClick={() => setSection('work')}>
          작업 공간
        </button>
        <button type="button" role="tab" id="project-tab-map" aria-selected={section === 'map'}
          aria-controls="project-panel-map"
          className={`project-section-tab${section === 'map' ? ' is-active' : ''}`}
          onClick={() => setSection('map')}>
          학습 지도
        </button>
      </div>

      {section === 'work' && (
        <div id="project-panel-work" role="tabpanel" aria-labelledby="project-tab-work">
      <section className="view-section">
        <h2 className="section-title">관련 실행</h2>
        {relatedExecutions.length === 0 && projectDraftCards.length === 0 ? (
          <p className="view-dim">아직 이 프로젝트로 잡힌 것이 없어요. AI와 이야기해서 만들어보세요.</p>
        ) : (
          <div className="row-list">
            {relatedExecutions.map((item) => (
              <ExecutionRow
                key={item.executionItemId}
                item={item}
                adjustment={adjustmentFor(draft, item.executionItemId)}
                onAdjustmentPatch={onPatchCard}
                onAdjustmentExclude={onToggleExclude}
                onAction={handleAction}
                busy={busyId === item.executionItemId}
              />
            ))}
            {projectDraftCards.map((card) => (
              <DraftRow key={card.proposalItemId} card={card} showDate
                onPatch={onPatchCard} onToggleExclude={onToggleExclude} />
            ))}
          </div>
        )}
      </section>


          <div ref={materialsRef} tabIndex={-1} className="project-anchor">
            <MaterialsSection
              courseId={courseId}
              materials={materials}
              materialsCourseId={materialsCourseId}
              onChanged={load}
              onAsk={onAsk}
              onProposalsChanged={() => setProposalRefresh((v) => v + 1)}
              onWeeksChanged={() => setMapRefresh((v) => v + 1)}
            />
          </div>

          <TextbookPanel courseId={courseId} refreshToken={proposalRefresh + refreshToken} onChanged={load}
            onLookupSettled={() => setProposalRefresh((v) => v + 1)} />

          <StudyStatePanel courseId={courseId} refreshToken={proposalRefresh + refreshToken} />

          <ClassCheckPanel courseId={courseId} refreshToken={proposalRefresh + refreshToken} />

          <ProjectTidyPanel courseId={courseId} refreshToken={proposalRefresh + refreshToken}
            onApplied={load} onOpenMaterials={() => revealIn('work', materialsRef)} />

          <AssignmentSection courseId={courseId} todayIso={todayString()} refreshToken={refreshToken + proposalRefresh} />
        </div>
      )}

      {section === 'map' && (
        <div id="project-panel-map" role="tabpanel" aria-labelledby="project-tab-map">
          <ProjectLearningMap
            courseId={courseId}
            courseTitle={project?.title}
            refreshToken={refreshToken + proposalRefresh + mapRefresh}
            onOpenConsult={onOpenConsult ?? (() => onAsk('이 프로젝트를 어떻게 진행하면 좋을지 상담하고 싶어.'))}
            onReviewProposals={() => revealIn('map', proposalsRef)}
            onOpenMaterials={() => revealIn('work', materialsRef)}
            onAsk={onAsk}
            onMarkTopic={markTopic}
            onChanged={load}
            onStructureSent={async () => { setProposalRefresh((v) => v + 1); revealIn('map', proposalsRef); }}
          />
          {/* 지도의 "승인 전 제안"을 적용하는 곳. 같은 카드를 지도 바로 아래에 둬서 구역을 오가지 않게 한다. */}
          <div ref={proposalsRef} tabIndex={-1} className="project-anchor">
            <ProjectTidyPanel courseId={courseId} refreshToken={proposalRefresh + refreshToken}
              onApplied={async () => { setProposalRefresh((v) => v + 1); await load(); }}
              onOpenMaterials={() => revealIn('work', materialsRef)} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 이름·분류·교재 수정.
 *
 * 교재 칸이 여기 있는 이유: 지금까지 교재 정보를 채우는 경로는 자료 분석 적용 하나뿐이라,
 * AI가 잘못 뽑으면 사용자가 손댈 방법이 없었다. 제목만으로는 어느 책인지 알 수 없어서
 * (같은 제목의 교재가 여럿이다) 저자·출판사·ISBN이 판정에 필요한데, 틀렸을 때 고칠 수
 * 없으면 확인이라는 행위 자체가 성립하지 않는다.
 *
 * 비우면 비워진다. 사람이 지운 것은 "모른다"는 뜻이고, 서버의 사용자 편집 경로가 그렇게
 * 동작한다 — 재분석이 그 칸을 다시 채울 수는 있지만(비어 있으니까) 채워진 값을 덮지는 않는다.
 */
function RenameForm({ project, onCancel, onSaved }) {
  const [title, setTitle] = useState(project?.title ?? '');
  const [groupLabel, setGroupLabel] = useState(project?.groupLabel ?? '');
  const [textbook, setTextbook] = useState({
    textbookTitle: project?.textbookTitle ?? '',
    textbookAuthor: project?.textbookAuthor ?? '',
    textbookPublisher: project?.textbookPublisher ?? '',
    textbookIsbn: project?.textbookIsbn ?? '',
    textbookEdition: project?.textbookEdition ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const setField = (key) => (e) => setTextbook((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <form
      className="project-create project-edit"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setSaveError(null);
        try {
          await courseAPI.update(project.courseId, {
            title: title.trim(),
            groupLabel: groupLabel.trim() || null,
            textbookTitle: textbook.textbookTitle.trim() || null,
            textbookAuthor: textbook.textbookAuthor.trim() || null,
            textbookPublisher: textbook.textbookPublisher.trim() || null,
            textbookIsbn: textbook.textbookIsbn.trim() || null,
            textbookEdition: textbook.textbookEdition.trim() || null,
            // 이 창을 연 때의 교재 판. 그 사이 다른 곳(웹에서 판 선택 등)에서 교재가 바뀌었으면 서버가 409로 멈춘다.
            expectedTextbookVersion: project.textbookVersion ?? 0,
          });
          await onSaved();
        } catch (err) {
          setSaveError(err.message || '저장하지 못했어요.');
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="project-edit-row">
        <TextInput className="project-create-title" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="프로젝트 이름" />
        <TextInput className="project-create-group" value={groupLabel} placeholder="분류 (선택)"
          onChange={(e) => setGroupLabel(e.target.value)} aria-label="분류" />
      </div>

      <div className="project-edit-row">
        <TextInput className="project-edit-textbook" value={textbook.textbookTitle} placeholder="교재명 (선택)"
          onChange={setField('textbookTitle')} aria-label="교재명" />
        <TextInput className="project-edit-textbook" value={textbook.textbookAuthor} placeholder="저자"
          onChange={setField('textbookAuthor')} aria-label="교재 저자" />
        <TextInput className="project-edit-textbook" value={textbook.textbookPublisher} placeholder="출판사"
          onChange={setField('textbookPublisher')} aria-label="교재 출판사" />
        <TextInput className="project-edit-textbook" value={textbook.textbookIsbn} placeholder="ISBN"
          onChange={setField('textbookIsbn')} aria-label="교재 ISBN" />
        <TextInput className="project-edit-textbook" value={textbook.textbookEdition} placeholder="판 (예: 개정 4판)"
          onChange={setField('textbookEdition')} aria-label="교재 판" />
      </div>

      <p className="project-edit-hint">
        같은 제목의 교재가 여럿이라 저자와 출판사까지 있어야 어느 책인지 알 수 있어요.
      </p>
      {saveError && <p className="view-error" role="alert">{saveError}</p>}

      <div className="project-edit-row">
        <Button type="submit" disabled={saving || !title.trim()}>저장</Button>
        <Button variant="default" type="button" onClick={onCancel}>취소</Button>
      </div>
    </form>
  );
}

/**
 * 자료 영역. 이 프로젝트가 "소유한" 자료가 아니라 "참고하는" 자료 목록이다.
 *
 * 자료 원본은 자료함이 갖고, 여기 있는 것은 연결이다. 그래서 각 행의 제거 액션은
 * 연결 해제이지 파일 삭제가 아니다 — 같은 자료를 다른 프로젝트도 쓰고 있을 수 있고,
 * 원본을 지우는 것은 자료 탭에서만 할 수 있다.
 *
 * 업로드가 끝나면 그 자리에서 "AI가 이 자료를 사용할 수 있어요"가 보인다 — 구조 분석은
 * 그다음에 원할 때 누르는 선택지이고, 분석 결과를 전부 검수해야 질문할 수 있는 구조가 아니다.
 */
/**
 * 이력에서 열린 초안 하나를 고른다.
 *
 * 서버가 created_at DESC, analysis_id DESC로 주므로 첫 DRAFT가 최신이다. 마이그레이션 전
 * 레거시 데이터에는 DRAFT가 여러 개 남아 있을 수 있어 여기서 하나만 연다. 다만 정합성을
 * 지키는 것은 DB의 유일 인덱스이지 이 함수가 아니다 — 여기는 화면이 두 개를 그리지 않게
 * 하는 것까지만 한다.
 */
function latestDraft(history) {
  return (history ?? []).find((a) => a.status === 'DRAFT') ?? null;
}

function MaterialsSection({
  courseId, materials, materialsCourseId, onChanged, onAsk, onProposalsChanged = null, onWeeksChanged = null,
}) {
  const [error, setError] = useState(null);
  /*
   * 자동 분석 상태(자료별). 서버 작업 표가 원본이고 화면은 읽기만 한다. 진행 중인 자료가 있을 때만
   * 8초 간격으로 다시 읽고, 진행 중이던 것이 끝나면 변경안·과제 구역을 다시 읽게 알린다.
   */
  const [analysisStatus, setAnalysisStatus] = useState({});
  /** 오늘 분석 한도. 닿았으면 "언제 이어지는지"를 말해야 해서 자료별 상태와 함께 들고 있는다. */
  const [analysisLimit, setAnalysisLimit] = useState(null);
  const statusTicket = useRef(0);
  const materialIdKey = materials.map((m) => m.materialId).join(',');
  useEffect(() => {
    if (materialsCourseId !== courseId || materials.length === 0 || !materialAnalysisStatusAPI?.overview) {
      setAnalysisStatus({});
      return undefined;
    }
    let timer = null;
    let stopped = false;
    const ids = new Set(materials.map((m) => m.materialId));
    const tick = async () => {
      const mine = statusTicket.current + 1;
      statusTicket.current = mine;
      try {
        const overview = await materialAnalysisStatusAPI.overview();
        if (stopped || statusTicket.current !== mine) return;
        const next = {};
        (overview?.materials ?? []).forEach((st) => { if (ids.has(st.materialId)) next[st.materialId] = st; });
        setAnalysisLimit(overview?.limit ?? null);
        setAnalysisStatus((prev) => {
          const finishedNow = Object.values(next).some((st) => !isAnalysisInProgress(st.state)
            && prev[st.materialId] && isAnalysisInProgress(prev[st.materialId].state));
          if (finishedNow) onProposalsChanged?.();
          return next;
        });
        const inProgress = Object.values(next).some((st) => isAnalysisInProgress(st.state)) && !overview?.paused;
        if (inProgress && !stopped) timer = setTimeout(tick, 8000);
      } catch {
        // 상태를 못 읽어도 자료 목록은 그대로 쓴다. 다음 진입에서 다시 읽는다.
      }
    };
    tick();
    return () => { stopped = true; statusTicket.current += 1; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, materialsCourseId, materialIdKey]);

  const retryAnalysis = async (materialId) => {
    setBusyId(materialId);
    try {
      const st = await materialAnalysisStatusAPI.retry(materialId);
      setAnalysisStatus((prev) => ({ ...prev, [materialId]: st }));
    } catch (err) {
      setError(err.message || '다시 시도하지 못했어요.');
    } finally {
      setBusyId(null);
    }
  };
  const [analyses, setAnalyses] = useState({});
  /** materialId -> 'loading' | 'ready' | 'error'. 초안 조회가 끝났는지 자료마다 따로 안다. */
  const [draftStatus, setDraftStatus] = useState({});

  /*
   * 이 프로젝트에서 시작한 업로드·분석 묶음. 진행 상태의 원본은 서버라, 화면을 떠났다
   * 돌아와도 도는 묶음이 그대로 복원된다. 분석 중에 파일을 더 올리면 <새 묶음>이 생기고
   * 기존 묶음의 진행률은 움직이지 않는다.
   */
  const batches = useAnalysisBatches({
    courseId,
    onUploaded: async () => { await onChanged(); },
    onBatchFinished: () => onProposalsChanged?.(),
  });
  const [picking, setPicking] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [busyId, setBusyId] = useState(null);
  /** 이전 프로젝트의 응답이 늦게 도착해 지금 화면을 덮어쓰는 것을 막는 세대 값. */
  const hydrationRef = useRef(0);

  const materialIds = materials.map((m) => m.materialId).join(',');

  /*
   * 자료 주차. 추천은 서버가 계산해 주고, 여기서는 확정 자리·추천을 한 줄 칩으로 보이고 선택 상자로 바로 고치게 한다.
   * 한 화면 일괄 확인은 MaterialWeekReview가 한다. 분석이 끝나면(도는 자료 수가 줄면) 추천이 새로 생기므로 다시 읽는다.
   */
  const [weekReview, setWeekReview] = useState(null);
  const [weekReviewOpen, setWeekReviewOpen] = useState(false);
  const [weekBusyId, setWeekBusyId] = useState(null);
  const weekTicket = useRef(0);
  const analyzingCount = Object.values(analysisStatus).filter((st) => isAnalysisInProgress(st.state)).length;
  const loadWeeks = useCallback(async () => {
    const api = weekApi();
    if (materialsCourseId !== courseId || !api?.review) return;
    const mine = weekTicket.current + 1;
    weekTicket.current = mine;
    try {
      const next = await api.review(courseId);
      if (weekTicket.current === mine) setWeekReview(next);
    } catch {
      // 주차를 못 읽어도 자료 목록은 그대로 쓴다.
    }
  }, [courseId, materialsCourseId]);
  useEffect(() => { loadWeeks(); }, [loadWeeks, materialIds, analyzingCount]);
  const weekItemById = new Map((weekReview?.items ?? []).map((i) => [i.materialId, i]));

  const changeWeek = async (materialId, key) => {
    const item = weekItemById.get(materialId);
    const request = item ? slotRequest(item, key) : null;
    if (!request) return;
    setWeekBusyId(materialId);
    setError(null);
    try {
      setWeekReview(await weekApi().place(courseId, materialId, request));
      onWeeksChanged?.();
    } catch (err) {
      setError(err.status === 409 ? '그 사이 주차 추천이 바뀌었어요. 다시 골라 주세요.' : (err.message || '주차를 바꾸지 못했어요.'));
      await loadWeeks();
    } finally {
      setWeekBusyId(null);
    }
  };

  /*
   * 검토 중이던 초안을 화면 진입 때 되살린다.
   *
   * 이게 없으면 새로고침한 순간 검토 폼이 사라지고 "구조 분석" 버튼이 다시 나온다. 사용자는
   * 초안이 없어진 줄 알고 다시 누르고, 그때마다 AI가 호출되고 DRAFT가 쌓였다. 서버가 이제
   * 기존 DRAFT를 재사용하지만, 화면이 없는 척하는 것 자체가 사용자를 그 경로로 밀었다.
   *
   * 자료마다 요청이 하나씩 나간다(자료 6개면 6개). 지금은 연결 자료가 한 자릿수라 batch
   * API를 만들지 않았다 — 프로젝트당 연결 자료가 10개를 넘기 시작하면 그때 다시 검토한다.
   *
   * ★ materials가 이 프로젝트 것으로 바뀐 뒤에만 묻는다.
   *
   * courseId는 즉시 바뀌고 materials는 load()가 끝나야 바뀐다. 그 틈에 이 effect가 한 번
   * 돌면 "새 프로젝트 번호 × 이전 프로젝트 자료"라는 있지도 않은 조합으로 요청이 나가고,
   * 서버는 연결되지 않은 자료라며 404를 준다(사이드바를 오르내린 만큼 한 칸씩 어긋난
   * 요청이 쌓인다). 아래 세대 값은 늦게 온 응답을 버릴 뿐, 나가는 요청 자체는 못 막는다 —
   * 그 404가 최신 세대이면 결과가 그대로 반영돼 멀쩡한 자료에 "초안을 확인하지 못했어요"가
   * 뜬다.
   *
   * 여기서는 상태를 지우지도 않는다. 지우면 이전 프로젝트 화면이 한 번 깜빡인다 —
   * 어차피 materials가 도착하면 이 effect가 다시 돈다.
   */
  useEffect(() => {
    if (materialsCourseId !== courseId) return;

    const generation = hydrationRef.current + 1;
    hydrationRef.current = generation;
    if (materials.length === 0) {
      setDraftStatus({});
      return;
    }
    setDraftStatus(Object.fromEntries(materials.map((m) => [m.materialId, 'loading'])));

    (async () => {
      const results = await Promise.allSettled(
        materials.map((m) => materialAnalysisAPI.listByMaterial(courseId, m.materialId)),
      );
      // 늦게 도착한 이전 프로젝트의 응답이면 버린다.
      if (hydrationRef.current !== generation) return;

      const nextAnalyses = {};
      const nextStatus = {};
      results.forEach((result, i) => {
        const materialId = materials[i].materialId;
        if (result.status !== 'fulfilled') {
          // 조회 실패를 "DRAFT 없음"으로 취급하지 않는다 — 그러면 버튼이 열리고, 그게 바로
          // 중복을 만드는 경로다.
          nextStatus[materialId] = 'error';
          return;
        }
        nextStatus[materialId] = 'ready';
        const draft = latestDraft(result.value);
        if (draft) nextAnalyses[materialId] = draft;
      });
      setDraftStatus(nextStatus);
      setAnalyses(nextAnalyses);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, materialsCourseId, materialIds]);

  /** 한 자료의 조회만 다시. 다른 자료의 복원 결과는 건드리지 않는다. */
  const retryDraft = async (materialId) => {
    setDraftStatus((prev) => ({ ...prev, [materialId]: 'loading' }));
    try {
      const draft = latestDraft(await materialAnalysisAPI.listByMaterial(courseId, materialId));
      setAnalyses((prev) => {
        const next = { ...prev };
        if (draft) next[materialId] = draft;
        else delete next[materialId];
        return next;
      });
      setDraftStatus((prev) => ({ ...prev, [materialId]: 'ready' }));
    } catch {
      setDraftStatus((prev) => ({ ...prev, [materialId]: 'error' }));
    }
  };

  /**
   * 이 프로젝트에서의 역할을 바꾼다. 연결 해제 후 재연결이 아니라 링크만 고치는 것이라
   * linked_at도 분석 이력도 그대로 남는다.
   */
  const handleRoleChange = async (materialId, materialType) => {
    setBusyId(materialId);
    setError(null);
    try {
      await materialStoreAPI.updateLinkType(materialId, courseId, materialType);
      await onChanged();
    } catch (err) {
      setError(err.message || '자료 역할을 바꾸지 못했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  /** 연결 해제. 자료 원본도, 다른 프로젝트 연결도, 이미 적용한 학습 내용도 그대로 남는다. */
  /** ⋯ 메뉴의 [파일 내려받기]. PDF도 새 탭이 아니라 파일로 저장한다. */
  const handleDownload = async (m) => {
    setError(null);
    try {
      await downloadMaterialFile(m.materialId, m.originalFilename);
    } catch (err) {
      setError(err.message || '파일을 내려받지 못했어요.');
    }
  };

  const handleUnlink = async (materialId) => {
    setBusyId(materialId);
    setError(null);
    try {
      await materialStoreAPI.removeLink(materialId, courseId);
      await onChanged();
    } catch (err) {
      setError(err.message || '연결을 끊지 못했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const clearAnalysis = (materialId) => {
    setAnalyses((prev) => {
      const next = { ...prev };
      delete next[materialId];
      return next;
    });
  };

  /**
   * 보기(전체/주차별)와 정렬. 이 브라우저에서만 기억한다 — 저장소가 막혀 있어도 기본값으로 돈다.
   * 주차별 보기의 주차는 서버의 주차 확인 결과(확정 또는 AI 추천)를 그대로 쓴다.
   */
  const [materialView, setMaterialView] = useState(() => readPref('projectMaterialView', MaterialView.WEEK));
  const [materialSort, setMaterialSort] = useState(() => readPref('projectMaterialSort', MaterialSort.WEEK));
  const changeMaterialView = (v) => { setMaterialView(v); writePref('projectMaterialView', v); };
  const changeMaterialSort = (v) => { setMaterialSort(v); writePref('projectMaterialSort', v); };

  /**
   * 자료 한 줄 = 표의 한 줄(파일 · 역할 · 주차 · 분석 · 동작).
   *
   * 자료가 수십 개가 되면 카드 세 줄짜리 목록은 한 화면에 다섯 개밖에 안 들어간다. 그래서 한 줄로 줄이고,
   * 다 끝난 처리 단계는 숨긴다 — 진행 중·대기·실패처럼 볼 이유가 있을 때만 줄 아래에 펼친다.
   * 역할·주차는 줄 안의 드롭다운에서 바로 바꾼다. 연결 해제는 자주 누르지 않고 잘못 누르면 곤란해서 ⋯ 메뉴 안에 둔다.
   */
  const renderMaterial = (m) => {
    const status = analysisStatus[m.materialId] ?? null;
    const busy = busyId === m.materialId;
    const weekItem = weekItemById.get(m.materialId);
    const stagesSettled = materialStages(m, status).every((st) => st.state === 'done') && !status?.waitingReason;
    const draftNote = m.extractionStatus === ExtractionStatus.SUCCESS ? draftStatus[m.materialId] : null;
    return (
      <li key={m.materialId} className="material-item project-material-row">
        <FileText size={14} className="pm-icon" aria-hidden="true" />
        <span className="material-name" title={m.originalFilename}>{m.originalFilename}</span>
        {/* 역할은 자료가 아니라 이 연결의 속성이라 여기서 바로 바꿀 수 있어야 한다. */}
        <span className="pm-cell pm-role">
          <MaterialTypeSelect
            size="xs"
            value={m.materialType ?? MaterialType.OTHER}
            disabled={busy}
            label={`${m.originalFilename}의 자료 역할`}
            onChange={(t) => handleRoleChange(m.materialId, t)}
          />
        </span>
        <span className="pm-cell pm-week">
          {weekItem ? (
            <MaterialWeekControl item={weekItem} filename={m.originalFilename}
              weekCount={weekReview?.weekCount} busy={weekBusyId === m.materialId}
              onChange={(key) => changeWeek(m.materialId, key)} />
          ) : <span className="view-dim">—</span>}
        </span>
        <span className="pm-cell pm-status">
          {m.extractionStatus === ExtractionStatus.SUCCESS ? (
            status
              ? <AnalysisStatusChip status={status} busy={busy} limit={analysisLimit}
                  onRetry={() => retryAnalysis(m.materialId)} />
              : <Badge component="span" color="gray" className="chip chip-status">확인 중</Badge>
          ) : (
            <Badge component="span" color="orange" className="chip chip-warn">{EXTRACTION_STATUS_LABEL[m.extractionStatus]}</Badge>
          )}
        </span>
        <span className="material-actions pm-actions">
          {/* 여기 이름만 보이면 "이게 무슨 파일이었지"에 답할 길이 없다. */}
          <MaterialFileLink
            materialId={m.materialId}
            filename={m.originalFilename}
            contentType={m.contentType}
            disabled={busy}
            iconOnly
          />
          {m.extractionStatus === ExtractionStatus.SUCCESS && (
            <Button variant="subtle" color="gray" size="xs" type="button"
              aria-label={`이 자료로 질문 — ${m.originalFilename}`}
              title="이 자료로 질문"
              onClick={() => onAsk(`${m.originalFilename} 내용 중에 중요한 걸 알려줘.`, { send: true })}>
              <MessageSquare size={13} /> 질문
            </Button>
          )}
          <Menu position="bottom-end" withinPortal shadow="sm" width={240}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="md" disabled={busy}
                aria-label={`${m.originalFilename} 더보기`}>
                {busy ? <Loader2 size={14} className="spin" /> : <MoreHorizontal size={15} />}
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<Download size={14} />}
                onClick={() => handleDownload(m)}>
                파일 내려받기
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<Unlink size={14} />}
                title="이 프로젝트에서만 연결을 끊어요. 자료는 자료함에 남아요."
                onClick={() => handleUnlink(m.materialId)}>
                이 프로젝트에서 연결 해제
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </span>
        {!stagesSettled && (
          <div className="pm-detail">
            <MaterialStages material={m} status={status} limit={analysisLimit} pendingOnly />
          </div>
        )}
        {/*
          조회가 끝나기 전에는 초안 버튼을 열지 않는다. 잠깐 보였다 사라지는 깜빡임도 없어야 하고, 그 잠깐 사이의
          클릭이 곧 중복 분석이다. (2026-09-29) 예전 수동 [구조 분석]으로 새 초안을 만드는 길은 닫았다 — 이미 검토 중이던
          예전 초안만 아래에서 그대로 검토·적용·버릴 수 있다.
        */}
        {draftNote === 'loading' && <div className="pm-detail view-dim">초안 확인 중...</div>}
        {draftNote === 'error' && (
          <div className="pm-detail material-draft-error">
            초안을 확인하지 못했어요
            <Button variant="default" size="xs" type="button"
              onClick={() => retryDraft(m.materialId)}>다시 시도</Button>
          </div>
        )}
        {analyses[m.materialId] && (
          <div className="material-review-slot pm-detail">
            <MaterialReview
              analysis={analyses[m.materialId]}
              onApplied={async () => { clearAnalysis(m.materialId); await onChanged(); }}
              onDismiss={async () => {
                await materialAnalysisAPI.dismiss(analyses[m.materialId].analysisId);
                clearAnalysis(m.materialId);
              }}
            />
          </div>
        )}
      </li>
    );
  };

  /** 표 머리. 주차별 보기에서도 묶음들 위에 한 번만 둔다. */
  const materialTableHead = (
    <div className="pm-head" aria-hidden="true">
      <span /><span>파일</span><span>역할</span><span>주차</span><span>분석</span><span className="pm-head-actions">동작</span>
    </div>
  );

  return (
    <section className="view-section">
      <h2 className="section-title">연결된 자료 {materials.length > 0 ? materials.length : ''}</h2>
      <p className="section-desc">
        연결하면 AI가 이 프로젝트에서 그 자료를 참고해 답해요. 같은 자료를 여러 프로젝트에서 쓸 수 있어요.
      </p>

      {error && <p className="view-error">{error}</p>}

      {weekReview && materials.length > 0 && (
        <p className="material-week-head">
          {weekReview.needsReview > 0
            ? <span className="material-week-chip is-warn">주차 확인 필요 {weekReview.needsReview}개</span>
            : <span className="view-dim">모든 자료의 주차를 확인했어요</span>}
          <Button variant="default" size="xs" type="button" onClick={() => setWeekReviewOpen(true)}>
            자료 주차 확인
          </Button>
        </p>
      )}
      {weekReviewOpen && (
        <MaterialWeekReview courseId={courseId} onClose={() => setWeekReviewOpen(false)}
          onChanged={async () => { await loadWeeks(); onWeeksChanged?.(); }} />
      )}

      {/*
        한도에 닿아 기다리는 것은 실패가 아니다. 언제 이어지는지를 말하고, 그동안에도 상담·계획은
        된다는 것을 같은 자리에서 말한다.
      */}
      {(analysisLimit?.reached === true
        || Object.values(analysisStatus).some((st) => st.waitingReason === 'DAILY_LIMIT')) && (
        <p className="analysis-waiting-note" role="status">
          {dailyLimitCopy(analysisLimit?.resumesAt ?? null)} · {CONSULT_BEFORE_APPROVAL}
        </p>
      )}

      {batches.batches.map((batch) => (
        <AnalysisBatchCard key={batch.batchId} batch={batch}
          onRefresh={() => batches.refreshOne(batch.batchId)}
          onDismiss={batches.dismissBatch}
          onAddMore={() => setUploadOpen(true)}
          onBack={null} />
      ))}
      {batches.error && <p className="view-error">{batches.error}</p>}

      {materials.length === 0 ? (
        <p className="view-dim">아직 연결된 자료가 없어요. 없어도 AI와 이야기할 수 있어요.</p>
      ) : (
        <>
          <div className="material-list-toolbar">
            <SegmentedControl size="xs" aria-label="자료 보기"
              value={materialView}
              onChange={changeMaterialView}
              data={[
                { value: MaterialView.ALL, label: '전체' },
                { value: MaterialView.WEEK, label: '주차별' },
              ]} />
            <NativeSelect size="xs" aria-label="자료 정렬" value={materialSort}
              onChange={(e) => changeMaterialSort(e.target.value)}>
              {Object.entries(MATERIAL_SORT_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </NativeSelect>
          </div>
          <div className="project-material-table">
            {materialTableHead}
            {materialView === MaterialView.WEEK ? (
              groupMaterialsByWeek(materials, materialSort, weekItemById).map((group) => (
                <div key={group.key} className="material-week-group">
                  <h3 className="material-week-group-title">
                    {group.title} <span className="view-dim">{group.materials.length}</span>
                  </h3>
                  <ul className="material-list">{group.materials.map(renderMaterial)}</ul>
                </div>
              ))
            ) : (
              <div className="material-week-group">
                <ul className="material-list">
                  {sortMaterials(materials, materialSort, weekItemById).map(renderMaterial)}
                </ul>
              </div>
            )}
          </div>
        </>
      )}

      <div className="material-detail-actions">
        <Button variant="default" size="xs" type="button" onClick={() => setUploadOpen((v) => !v)}>
          <Upload size={13} /> 새 자료 업로드
        </Button>
        <Button variant="default" size="xs" type="button" onClick={() => setPicking(true)}>
          <Link2 size={13} /> 내 자료에서 연결
        </Button>
      </div>

      {uploadOpen && (
        <UploadForm
          courseId={courseId}
          startBatch={batches.startBatch}
          starting={batches.starting}
          refreshBatches={batches.refresh}
          onCancel={() => setUploadOpen(false)}
          /*
            keepOpen: 압축 가져오기는 파일 하나가 끝날 때마다 목록을 새로 읽는데, 그때마다 폼을 닫으면
            남은 파일의 진행이 화면에서 사라진다. 분석 시작은 진행 카드가 위에 뜨므로 닫는다.
          */
          onUploaded={async ({ keepOpen } = {}) => {
            if (!keepOpen) setUploadOpen(false);
            await onChanged();
          }}
        />
      )}

      {picking && (
        <MaterialPicker
          courseId={courseId}
          linkedIds={new Set(materials.map((m) => m.materialId))}
          onCancel={() => setPicking(false)}
          onLinked={async () => { setPicking(false); await onChanged(); }}
        />
      )}
    </section>
  );
}

/**
 * 자료 한 줄의 주차: 칩(확인됨/직접 지정/AI 추천/확인 필요)과 선택 상자. 추천은 선택된 값처럼 보이지 않는다 —
 * 확인 전이면 선택 상자는 "주차 선택"이고, 추천은 칩에만 적힌다. 고르는 순간 저장된다.
 */
function MaterialWeekControl({ item, filename, weekCount, busy, onChange }) {
  const chip = materialWeekChip(item);
  const value = currentSlotKey(item);
  return (
    <span className="material-week">
      {chip && <span className={`material-week-chip is-${chip.tone}`}>{chip.text}</span>}
      <NativeSelect className="mw-select" size="xs" value={value} disabled={busy} aria-label={`${filename}의 주차`}
        title="여러 주차에 놓인 자료는 여기서 고르면 한 주차로 바뀌어요. 여러 주차는 자료 주차 확인에서 더해요."
        onChange={(e) => onChange(e.target.value)}>
        {/* 아직 고르지 않은 자료는 추천을 안내 문구로 보인다(표에서는 칩을 빼므로 여기서 말한다). 고르기 전까지 확정되지 않는다. */}
        {value === '' && <option value="" disabled>{chip?.text ?? '주차 선택'}</option>}
        {slotOptions(weekCount).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </NativeSelect>
    </span>
  );
}

/**
 * 새 자료를 올리면서 이 프로젝트에 바로 연결한다.
 *
 * 여러 개를 한 번에 고를 수 있다. 고르면 바로 올리지 않고 <목록·지원 여부·예상 분석 시간>을
 * 먼저 보여준 뒤 [분석 시작]을 기다린다 — 몇 분 걸릴지 모르는 채로 시작하게 하지 않는다.
 * 예상 시간은 서버가 지난 실행에서 계산한 값이고, 업로드 전송 시간은 거기 들어 있지 않다.
 *
 * 역할(materialType)을 여기서 고를 수 있게 한 이유는 예전 경로가 사용자에게 묻지도 않고
 * OTHER로 확정한 뒤 "성격은 자료 상세에서 바꾼다"고만 적어뒀는데, 그 기능이 실제로는
 * 없었기 때문이다. 필수로 만들지는 않는다 — 기본값 OTHER로 두고 나중에 목록에서 바꿔도 된다.
 */
function UploadForm({ courseId, startBatch, starting, onCancel, onUploaded, refreshBatches = null }) {
  const [files, setFiles] = useState([]);
  const [materialType, setMaterialType] = useState(MaterialType.OTHER);
  const [error, setError] = useState(null);
  /**
   * 압축은 업로드가 아니라 가져오기다. 여기서 고르면 자료 하나가 되는 대신 안의 파일 목록이 뜨고,
   * 고른 것만 각각 이 프로젝트에 연결된 자료가 된다. 열어 봐야 몇 개인지 알기 때문에 예상 시간을
   * 함께 세지 않는다 — 가져오기가 끝나 자료가 생기면 그때 각자 분석 대기에 들어간다.
   */
  const [zipImport, setZipImport] = useState(null);
  const importedRef = useRef(0);

  const plain = files.filter((f) => !isArchiveFile(f.name));
  const archives = files.filter((f) => isArchiveFile(f.name));
  const { estimate, loading: estimating } = useUploadEstimate(plain);

  const start = async (e) => {
    e.preventDefault();
    if (files.length === 0 || starting) return;
    setError(null);
    try {
      for (const archive of archives) {
        const created = await zipImportAPI.create(archive, courseId, materialType);
        importedRef.current = created.doneCount ?? 0;
        setZipImport(created);
      }
      if (plain.length > 0) {
        await startBatch(plain, null, { materialType });
        setFiles(archives.length > 0 ? archives : []);
        await onUploaded({ keepOpen: archives.length > 0 });
        return;
      }
      setFiles([]);
    } catch (err) {
      setError(err.message || '분석을 시작하지 못했습니다.');
    }
  };

  const zipStatusRef = useRef(null);
  const handleZipChanged = async (next) => {
    setZipImport(next);
    // 확정·다시 가져오기·취소로 상태가 바뀌면 분석 묶음을 다시 읽는다(서버가 묶음을 열고 닫는다).
    if (next?.status && next.status !== zipStatusRef.current) {
      zipStatusRef.current = next.status;
      void refreshBatches?.();
    }
    if ((next?.doneCount ?? 0) > importedRef.current) {
      importedRef.current = next.doneCount;
      await onUploaded({ keepOpen: true });
    }
  };

  return (
    <form className="material-link-form" onSubmit={start}>
      <input type="file" accept={MATERIAL_ACCEPT} multiple aria-label="새 자료 파일" disabled={starting}
        onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
      <MaterialTypeSelect value={materialType} onChange={setMaterialType} disabled={starting} />
      <Button size="xs" type="submit" disabled={files.length === 0 || starting}>
        {starting ? <><Loader2 size={13} className="spin" /> 시작하는 중</> : '분석 시작'}
      </Button>
      <Button variant="default" size="xs" type="button" onClick={onCancel} disabled={starting}>취소</Button>

      {files.length > 0 && (
        <ul className="upload-picked">
          {files.map((file) => {
            const row = (estimate?.files ?? []).find((f) => f.filename === file.name);
            return (
              <li key={`${file.name}:${file.size}`} className={row && !row.supported ? 'is-problem' : ''}>
                <span className="upload-picked-name" title={file.name}>{file.name}</span>
                <span className="upload-picked-size">{formatBytes(file.size)}</span>
                <span className="upload-picked-est">
                  {isArchiveFile(file.name) ? '압축 · 열어 본 뒤 각각 분석'
                    : row == null ? (estimating ? '예상 계산 중' : '')
                      : !row.supported ? (row.reason ?? '분석할 수 없는 형식')
                        : row.estimable ? (describeEstimate({
                          estimableCount: 1, unestimableCount: 0,
                          minSeconds: row.minSeconds, maxSeconds: row.maxSeconds,
                        }) ?? '').replace('자료 1개 · ', '') : (row.reason ?? '')}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {plain.length > 0 && (
        <p className="upload-estimate">
          <span className="upload-estimate-strong">{describeEstimate(estimate) ?? '예상 시간을 계산하는 중이에요'}</span>
          {estimateBasisNote(estimate?.basis) && <> · {estimateBasisNote(estimate.basis)}</>}
          {' · '}{UPLOAD_TIME_NOTE}
        </p>
      )}

      <p className="material-form-hint">{MATERIAL_TYPE_HINT}</p>
      <p className="material-form-hint">{SHELL_SCRIPT_HINT}</p>
      {error && <p className="view-error">{error}</p>}
      {zipImport && (
        <ZipImportPanel zipImport={zipImport} onChanged={handleZipChanged}
          onClose={() => setZipImport(null)} />
      )}
    </form>
  );
}

/**
 * 이미 올려둔 자료를 이 프로젝트에 연결한다. 여기서 materialType을 고르는 이유는
 * 그 값이 자료가 아니라 이 연결에 붙기 때문이다 — 같은 파일이 프로젝트마다 다를 수 있다.
 */
function MaterialPicker({ courseId, linkedIds, onCancel, onLinked }) {
  const [available, setAvailable] = useState(null);
  const [error, setError] = useState(null);
  const [materialId, setMaterialId] = useState('');
  const [materialType, setMaterialType] = useState(MaterialType.OTHER);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    materialStoreAPI.list()
      .then((all) => {
        if (!alive) return;
        const list = all.filter((m) => !linkedIds.has(m.materialId));
        setAvailable(list);
        setMaterialId(list[0]?.materialId ?? '');
      })
      .catch((err) => { if (alive) setError(err.message || '자료를 불러오지 못했습니다.'); });
    return () => { alive = false; };
    // linkedIds는 매 렌더 새 Set이라 의존성에 넣지 않는다 — 열릴 때 한 번만 읽는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p className="view-error">{error}</p>;
  if (available === null) return <p className="view-dim">자료를 불러오는 중...</p>;

  if (available.length === 0) {
    return (
      <div className="material-link-form">
        <span className="view-dim">연결할 수 있는 다른 자료가 없어요.</span>
        <Button variant="default" size="xs" type="button" onClick={onCancel}>닫기</Button>
      </div>
    );
  }

  return (
    <form
      className="material-link-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await materialStoreAPI.addLink(Number(materialId), courseId, materialType);
          await onLinked();
        } catch (err) {
          setError(err.message || '연결하지 못했습니다.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <NativeSelect className="material-type" value={materialId} aria-label="연결할 자료"
        onChange={(e) => setMaterialId(e.target.value)}>
        {available.map((m) => (
          <option key={m.materialId} value={m.materialId}>{m.originalFilename}</option>
        ))}
      </NativeSelect>
      <MaterialTypeSelect value={materialType} onChange={setMaterialType} disabled={busy} />
      <Button variant="default" size="xs" type="submit" disabled={busy || !materialId}>연결</Button>
      <Button variant="default" size="xs" type="button" onClick={onCancel} disabled={busy}>취소</Button>
      <p className="material-form-hint">{MATERIAL_TYPE_HINT}</p>
    </form>
  );
}


