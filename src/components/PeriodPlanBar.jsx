/**
 * 일정 탭 아래에 붙는 기간 계획 확정 바(2026-11-28). 모양은 적용 바(.apply-bar)와 같다 —
 * "아직 반영 전이고, 이 버튼을 눌러야 바뀐다"는 약속이 일반 제안과 같은 자리·같은 말로 보여야 한다.
 *
 * 계획의 설명·근거는 여기 없다. 사용자가 보는 것은 "몇 개가 언제 들어가는가"이고, 이유가 궁금하면 「자세히 검토」를 연다.
 *
 * (2026-11-29 안5) 제목 줄에 "강도 [많이 ▾]" 셀렉트. 다른 단계를 고르면 곧바로 그 강도로 다시 짜고(버튼 한 번 덜),
 * 다 짜면 「이전 초안으로」를 남긴다. 바는 늘 한 줄이다 — 글은 말줄임으로 줄고 버튼은 접히지 않는다(.ppb-sel).
 * 상담 AI가 고른 이유는 초안 응답에 실려 오지 않아 여기서는 보이지 않는다.
 */
import { Loader2, Sparkles } from 'lucide-react';
import { Button, Select } from '@mantine/core';
import { formatMinutes } from '../lib/datetime.js';
import { PLAN_INTENSITY_HINT, PLAN_INTENSITY_LABEL, PlanIntensity } from '../types/execution.js';

const LEVELS = Object.values(PlanIntensity);
const labelOf = (v) => PLAN_INTENSITY_LABEL[v] ?? v;
const SELECT_DATA = LEVELS.map((value) => ({ value, label: labelOf(value) }));

/** 셀렉트 선택지: 이름 + 뜻 한 줄. */
function renderLevelOption({ option }) {
  return (
    <div className="ppb-opt">
      <span className="ppb-opt-label">{labelOf(option.value)}</span>
      <span className="ppb-opt-hint">{PLAN_INTENSITY_HINT[option.value]}</span>
    </div>
  );
}

function LevelSelect({ value, onChange, disabled }) {
  return (
    <label className="ppb-select">
      <span>강도</span>
      <Select
        size="xs"
        w={112}
        data={SELECT_DATA}
        value={value}
        onChange={(v) => v && onChange(v)}
        allowDeselect={false}
        renderOption={renderLevelOption}
        comboboxProps={{ width: 260, position: 'top-start', withinPortal: true }}
        disabled={disabled}
        aria-label="강도"
      />
    </label>
  );
}

function BusyBar({ label, title, sub }) {
  return (
    <div className="apply-bar period-plan-bar ppb-sel" role="status" aria-label={label}>
      <div className="apply-bar-text">
        <Loader2 size={15} className="spin" />
        <div>
          <p className="apply-bar-title">{title}</p>
          {sub && <p className="apply-bar-sub">{sub}</p>}
        </div>
      </div>
    </div>
  );
}

export default function PeriodPlanBar({
  summary, confirming, error, onConfirm, onDiscard, onReview,
  intensity = null, onChangeIntensity, regenerating = null, previous = null, onRestorePrevious, restoring = false,
}) {
  if (!summary) return null;
  // 다시 짜는 동안 격자는 지금 초안을 그대로 보인다. 확정·버리기는 새 초안이 올 때까지 막는다.
  if (regenerating) {
    return (
      <BusyBar
        label="계획 초안 다시 만드는 중"
        title={<>강도 &lsquo;{labelOf(regenerating)}&rsquo;로 다시 짜는 중…</>}
        sub="같은 기간·같은 대화로 새 초안을 만들어요. 지금 초안은 확정되지 않은 채로 바뀌어요."
      />
    );
  }
  if (restoring) {
    return <BusyBar label="이전 초안으로 되돌리는 중" title="이전 초안으로 되돌리는 중…" />;
  }
  if (summary.pending) {
    return <BusyBar label="계획 초안 시간 계산 중" title="계획 초안을 일정에 맞추는 중…" />;
  }
  const busy = confirming;
  const sub = previous && intensity
    ? (
      <>
        강도를 &lsquo;{labelOf(intensity)}&rsquo;로 바꿔 다시 짰어요.{' '}
        <button type="button" className="ppb-link" onClick={onRestorePrevious} disabled={busy}>이전 초안으로</button>
      </>
    )
    : '확정하기 전에는 일정이 바뀌지 않아요. 격자에서 끌어 옮길 수 있어요.';
  return (
    <div className="apply-bar period-plan-bar ppb-sel" role="region" aria-label="계획 초안 확정">
      <div className="apply-bar-text">
        <Sparkles size={15} />
        <div>
          <div className="apply-bar-title ppb-title-row">
            <span>
              계획 초안 · {summary.timed}개 · {formatMinutes(summary.minutes) || '0분'}
              {summary.untimed > 0 && <span className="apply-bar-dim"> · 시간 못 정한 것 {summary.untimed}개</span>}
              {summary.added > 0 && <span className="apply-bar-dim"> · 직접 더한 것 {summary.added}개</span>}
              {summary.excluded > 0 && <span className="apply-bar-dim"> · 뺀 것 {summary.excluded}개</span>}
            </span>
            {intensity && onChangeIntensity && (
              <LevelSelect
                value={intensity}
                onChange={(v) => { if (v !== intensity) onChangeIntensity(v); }}
                disabled={busy}
              />
            )}
          </div>
          <p className="apply-bar-sub">{sub}</p>
        </div>
      </div>
      {error && <p className="apply-bar-error" role="alert" title={error}>{error}</p>}
      <div className="apply-bar-actions">
        <Button variant="subtle" color="gray" type="button" onClick={onReview} disabled={busy}>
          자세히 검토
        </Button>
        <Button variant="default" type="button" onClick={onDiscard} disabled={busy}>
          버리기
        </Button>
        <Button type="button" onClick={onConfirm}
          disabled={busy || summary.total === 0 || summary.aiTotal === 0}
          title={summary.aiTotal === 0 && summary.total > 0 ? 'AI 항목을 하나 이상 남겨야 확정할 수 있어요' : undefined}>
          {confirming ? <><Loader2 size={14} className="spin" /> 확정 중...</> : '이대로 확정'}
        </Button>
      </div>
    </div>
  );
}
