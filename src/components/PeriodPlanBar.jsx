/**
 * 일정 탭 아래에 붙는 기간 계획 확정 바(2026-11-28). 모양은 적용 바(.apply-bar)와 같다 —
 * "아직 반영 전이고, 이 버튼을 눌러야 바뀐다"는 약속이 일반 제안과 같은 자리·같은 말로 보여야 한다.
 *
 * 계획의 설명·근거는 여기 없다. 사용자가 보는 것은 "몇 개가 언제 들어가는가"이고, 이유가 궁금하면 「자세히 검토」를 연다.
 */
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@mantine/core';
import { formatMinutes } from '../lib/datetime.js';

export default function PeriodPlanBar({ summary, confirming, error, onConfirm, onDiscard, onReview }) {
  if (!summary) return null;
  if (summary.pending) {
    return (
      <div className="apply-bar period-plan-bar" role="status" aria-label="계획 초안 시간 계산 중">
        <div className="apply-bar-text">
          <Loader2 size={15} className="spin" />
          <p className="apply-bar-title">계획 초안을 일정에 맞추는 중…</p>
        </div>
      </div>
    );
  }
  return (
    <div className="apply-bar period-plan-bar" role="region" aria-label="계획 초안 확정">
      <div className="apply-bar-text">
        <Sparkles size={15} />
        <div>
          <p className="apply-bar-title">
            계획 초안 · {summary.timed}개 · {formatMinutes(summary.minutes) || '0분'}
            {summary.untimed > 0 && <span className="apply-bar-dim"> · 시간 못 정한 것 {summary.untimed}개</span>}
            {summary.excluded > 0 && <span className="apply-bar-dim"> · 뺀 것 {summary.excluded}개</span>}
          </p>
          <p className="apply-bar-sub">확정하기 전에는 일정이 바뀌지 않아요. 격자에서 끌어 옮길 수 있어요.</p>
        </div>
      </div>
      {error && <p className="apply-bar-error">{error}</p>}
      <div className="apply-bar-actions">
        <Button variant="subtle" color="gray" type="button" onClick={onReview} disabled={confirming}>
          자세히 검토
        </Button>
        <Button variant="default" type="button" onClick={onDiscard} disabled={confirming}>
          버리기
        </Button>
        <Button type="button" onClick={onConfirm} disabled={confirming || summary.total === 0}>
          {confirming ? <><Loader2 size={14} className="spin" /> 확정 중...</> : '이대로 확정'}
        </Button>
      </div>
    </div>
  );
}
