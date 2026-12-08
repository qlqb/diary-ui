/**
 * AI가 이 실행 조각을 바꾸려는 제안(adjustment) — 그 항목 자리에 "변경 전 -> 후"로 겹쳐 보인다.
 *
 * (2026-12-06) ExecutionRow에서 떼어 냈다. 실행 줄과 오늘의 지금 카드가 같은 것을 쓴다 — 지금 하는 칸을
 * AI가 줄이거나 옮기려 할 때도 카드 안에서 보여야 한다. 안 보이면 적용하는 순간 지금 칸이 말없이 바뀐다.
 */

import { Sparkles } from 'lucide-react';
import { formatDateShort } from '../lib/datetime.js';
import { Button, TextInput } from '@mantine/core';

/** AI 조정 제안을 사람이 읽는 한 줄로. 무엇이 어떻게 바뀌는지가 한눈에 보여야 한다. */
function adjustmentLabel(adjustment) {
  if (adjustment.operation === 'REDUCE') {
    const before = adjustment.beforeExpectedMinutes;
    const after = adjustment.expectedMinutes;
    if (before != null && after != null && before !== after) {
      return `${before}분 → ${after}분`;
    }
    return `제목: ${adjustment.title}`;
  }
  if (adjustment.operation === 'MOVE') {
    // 같은 날 안에서 시각만 미는 이동은 날짜를 두 번 보여줘봐야 읽히지 않는다 — 시각을 보여준다.
    const sameDay = adjustment.beforeScheduledDate === adjustment.scheduledDate;
    if (sameDay && adjustment.startTime) {
      return `오늘 ${adjustment.startTime}${adjustment.endTime ? `–${adjustment.endTime}` : ''}로`;
    }
    return `${formatDateShort(adjustment.beforeScheduledDate)} → ${formatDateShort(adjustment.scheduledDate)}`;
  }
  return '오늘 목록에서 빼기 (보류, 되돌릴 수 있어요)';
}

export default function AdjustmentDraft({ adjustment, onPatch, onExclude }) {
  if (!adjustment) return null;

  if (adjustment.excluded) {
    return (
      <div className="exec-row-draft is-excluded">
        <span>이 변경은 적용하지 않아요</span>
        <Button variant="default" size="xs" type="button"
          onClick={() => onExclude?.(adjustment.proposalItemId)}>
          되돌리기
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="exec-row-draft">
        <span className="draft-badge"><Sparkles size={12} /> AI 초안 · 적용 전</span>
        <span className="exec-row-draft-change">{adjustmentLabel(adjustment)}</span>
        {adjustment.operation === 'REDUCE' && (
          <label className="inline-field">
            <span>분</span>
            <TextInput
              type="number"
              min="5"
              step="5"
              value={adjustment.expectedMinutes ?? ''}
              onChange={(e) => onPatch?.(adjustment.proposalItemId, {
                expectedMinutes: Number(e.target.value) || 0,
              })}
            />
          </label>
        )}
        {adjustment.operation === 'MOVE' && (
          <label className="inline-field">
            <span>날짜</span>
            <TextInput
              type="date"
              value={adjustment.scheduledDate ?? ''}
              onChange={(e) => onPatch?.(adjustment.proposalItemId, { scheduledDate: e.target.value })}
            />
          </label>
        )}
        <Button variant="default" size="xs" type="button"
          onClick={() => onExclude?.(adjustment.proposalItemId)}>
          이건 빼기
        </Button>
      </div>
      {adjustment.reason && <p className="exec-row-reason">{adjustment.reason}</p>}
    </>
  );
}
