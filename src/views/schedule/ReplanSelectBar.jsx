/**
 * 고른 일정을 언제까지 다시 배치할지 정하는 막대. 일정표 바로 아래에 선다.
 *
 * 보여 주는 것은 사실 두 가지다 — 고른 분량과, 지금부터 기간 끝까지의 빈 시간. 끝 날짜를 옮기면 둘이 나란히 바뀐다.
 * 모자라도 막지 않는다. 얼마나 모자란지만 한 번 적는다.
 * 「입력창에 적기」는 AI 칸의 입력창을 채우기만 한다(보내는 것은 사용자가 한다).
 */
import { Button } from '@mantine/core';
import { Sparkles, X } from 'lucide-react';
import { formatDateShort, weekdayKo } from '../../lib/datetime.js';
import { formatDuration } from './replanRange.js';

export default function ReplanSelectBar({
  pickedItems, overdueCount, days, rangeEnd, planEnd, weekEnd,
  untimedLeft, onAddUntimed, onPickEnd, onClear, onFill,
}) {
  const pickedMin = pickedItems.reduce((sum, i) => sum + (i.expectedMinutes ?? 0), 0);
  const inRange = days.filter((d) => d.date <= rangeEnd);
  const freeMin = inRange.reduce((sum, d) => sum + d.freeMin, 0);
  const short = pickedMin - freeMin;
  const maxFree = Math.max(60, ...days.map((d) => d.freeMin));
  const overduePicked = pickedItems.filter((i) => i.overdue).length;
  const endLabel = `${formatDateShort(rangeEnd)}(${weekdayKo(rangeEnd)})`;

  const quick = [
    planEnd && planEnd >= days[0]?.date ? { date: planEnd, label: `원래 계획 끝 ${formatDateShort(planEnd)}` } : null,
    days[6] ? { date: days[6].date, label: `일주일 ${formatDateShort(days[6].date)}` } : null,
  ].filter(Boolean).filter((q, i, list) => list.findIndex((x) => x.date === q.date) === i);

  return (
    <section className="replan-bar" aria-label="고른 일정 다시 배치">
      <div className="replan-bar-row">
        <p className="replan-bar-title">
          <strong>{pickedItems.length}개 고름</strong>
          <span> · {formatDuration(pickedMin)}</span>
          {overdueCount > 0 && <span className="replan-bar-dim"> · 지난 것 {overduePicked}/{overdueCount}</span>}
        </p>
        {untimedLeft.length > 0 && (
          <Button variant="default" size="xs" type="button" onClick={onAddUntimed}>
            시각 미정 {untimedLeft.length}개 더하기
          </Button>
        )}
        <Button variant="subtle" color="gray" size="xs" type="button" onClick={onClear} leftSection={<X size={13} />}>
          고른 것 풀기
        </Button>
      </div>

      <div className="replan-bar-row">
        <span className="replan-bar-label">언제까지 다시 배치할까요</span>
        {quick.map((q) => (
          <button key={q.date} type="button" className="replan-quick" aria-pressed={q.date === rangeEnd}
            onClick={() => onPickEnd(q.date)}>
            {q.label}
          </button>
        ))}
        <span className="replan-bar-dim">일정표의 날짜나 아래 칸을 눌러도 돼요</span>
      </div>

      <div className="replan-days" role="group" aria-label="날짜별 빈 시간 — 눌러서 기간 끝을 정해요">
        {days.map((d) => {
          const within = d.date <= rangeEnd;
          return (
            <button key={d.date} type="button"
              className={`replan-day${within ? ' in-range' : ''}${d.date === rangeEnd ? ' is-end' : ''}${d.date === weekEnd ? ' is-week-end' : ''}`}
              aria-pressed={d.date === rangeEnd}
              title={`${formatDateShort(d.date)}(${weekdayKo(d.date)}) 빈 시간 ${formatDuration(d.freeMin)}`}
              onClick={() => onPickEnd(d.date)}>
              <span className="replan-day-dow">{weekdayKo(d.date)}</span>
              <span className="replan-day-date">{formatDateShort(d.date)}</span>
              <span className="replan-day-meter" aria-hidden="true">
                <span style={{ height: `${Math.round((d.freeMin / maxFree) * 100)}%` }} />
              </span>
              <span className="replan-day-free">{d.freeMin >= 60 ? `${Math.floor(d.freeMin / 60)}시간` : `${d.freeMin}분`}</span>
            </button>
          );
        })}
      </div>

      <div className="replan-bar-row">
        <p className="replan-bar-fact">
          <span><strong>{endLabel}</strong>까지 빈 시간 <strong>{formatDuration(freeMin)}</strong></span>
          <span> · 고른 분량 <strong>{formatDuration(pickedMin)}</strong></span>
          {short > 0 && <span className="replan-bar-short"> · 고른 분량이 {formatDuration(short)} 더 많아요</span>}
          <span className="replan-bar-dim"> (09~24시, 수업·근무·그대로 두는 일정 제외)</span>
        </p>
        <Button size="xs" type="button" onClick={onFill} leftSection={<Sparkles size={13} />}>
          입력창에 적기
        </Button>
      </div>
    </section>
  );
}
