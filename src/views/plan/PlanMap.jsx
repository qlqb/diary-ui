/**
 * 계획 지도 — "과목마다 언제 보나?" 확정한 계획 화면 맨 위에 둔다(예전 "이번 계획: N개 중 N개 완료" 줄 자리).
 * 2026-12-06 시안(day-card-sandbox 3차)에서 옮겼다. 계산은 lib/planMap.js.
 *
 *   · 줄 = 과목(공부 시간이 많은 과목부터), 칸 = 계획 기간의 하루(항목 날짜 그대로).
 *     칸 안 막대 길이 = 그날 그 과목 공부 시간. 모든 칸이 같은 자를 쓴다. 진한 부분은 끝낸 시간.
 *   · 칸에 손을 올리거나 칸으로 옮겨 가면 그날 칸들의 시각·내용이 뜬다. 같은 내용이 칸의 이름(aria-label)에도 있다.
 *   · 날짜를 정하지 않은 항목은 칸에 없고 합계에 들어간다 — 과목 이름 아래 "날짜 미정 N개".
 *   · 시안의 시험(시험 칸·D-day·시험 전 마지막 칸)은 뺐다 — 실제 앱에는 시험 날짜가 없다.
 *   · 날짜가 많아 옆으로 밀면 과목 이름 칸은 왼쪽에 남는다. 처음 뜰 때 넘치면 오늘이 과목 이름 바로 옆에 오게 민다.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Tooltip } from '@mantine/core';
import { formatDateShort, formatMinutes, toHHmm, weekdayKo } from '../../lib/datetime.js';
import { splitTitle } from '../../lib/planItemText.js';
import { subjectMap } from '../../lib/planMap.js';
import { STATUS_LABEL } from '../../types/execution.js';

/**
 * 칸 안 시간 글자 — 좁은 칸이라 짧게, 그래도 정확하게. 30분 단위면 시간(1.5시간), 아니면 분(75분).
 * (시안은 소수 한 자리로 줄여 75분이 "1.3시간"이 됐다.)
 */
const cellTime = (m) => (m >= 60 && m % 30 === 0 ? `${m / 60}시간` : `${m}분`);

export default function PlanMap({ items, dates, projectTitles = {}, today }) {
  const rows = useMemo(() => subjectMap({ items, dates, projectTitles }), [items, dates, projectTitles]);
  const scrollRef = useRef(null);
  const span = `${dates[0] ?? ''}~${dates[dates.length - 1] ?? ''}`;
  const shown = rows.length > 0;

  // 지도가 칸에 다 들어가지 않으면 오늘이 과목 이름 바로 옆에 오게 민다 — 오늘부터 앞으로의 날이 보이고,
  // 끝에 닿으면 거기서 멈춰 합계까지 보인다. 다 들어가면 밀 곳이 없어 그대로다.
  // 지도가 처음 그려질 때와 계획 기간·오늘이 바뀔 때만 민다. 다시 불러올 때마다 밀지 않는다.
  // (계획 화면은 계획을 먼저, 항목을 나중에 받아서 지도는 빈 채로 먼저 선다.)
  useEffect(() => {
    const box = scrollRef.current;
    const cell = box?.querySelector('.plan-map-day.is-today');
    const names = box?.querySelector('.plan-map-corner');
    if (!box || !cell || !names) return;
    box.scrollLeft += cell.getBoundingClientRect().left - names.getBoundingClientRect().right;
  }, [today, span, shown]);

  if (rows.length === 0) return null;

  const maxCell = Math.max(60, ...rows.flatMap((r) => r.cells.map((c) => c.minutes)));
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const done = rows.reduce((s, r) => s + r.doneMinutes, 0);
  const count = rows.reduce((s, r) => s + r.count, 0);
  const doneCount = rows.reduce((s, r) => s + r.doneCount, 0);

  return (
    <section className="plan-map" aria-label="계획 지도">
      <header className="plan-map-head">
        <p className="plan-map-total">공부 <strong>{formatMinutes(total)}</strong></p>
        <p className="plan-map-done">{count}개 중 {doneCount}개 완료{done > 0 && ` · ${formatMinutes(done)} 했어요`}</p>
      </header>

      <div className="plan-map-scroll" ref={scrollRef}>
        <div className="plan-map-grid" role="table" aria-label="과목별 날짜별 공부 시간"
          style={{ gridTemplateColumns: `minmax(118px, 150px) repeat(${dates.length}, minmax(54px, 1fr)) 58px` }}>
          <div className="plan-map-row is-head" role="row">
            <span role="columnheader" className="plan-map-corner">과목</span>
            {dates.map((date) => (
              /* 날짜 / 요일(·오늘) 두 줄로 고정한다 — 한 줄에 두면 칸 폭에 따라 어떤 날만 꺾였다. */
              <span key={date} role="columnheader" className={`plan-map-day${date === today ? ' is-today' : ''}`}>
                <span>{formatDateShort(date)}</span>{' '}
                <span className="plan-map-dow">
                  {weekdayKo(date)}{date === today && <>{' '}<span className="plan-map-today">오늘</span></>}
                </span>
              </span>
            ))}
            <span role="columnheader" className="plan-map-sum-head">합계</span>
          </div>

          {rows.map((row) => (
            <div key={row.key} className="plan-map-row" role="row">
              <span role="rowheader" className="plan-map-subject">
                <span className="plan-map-name">{row.title}</span>
                {row.undated > 0 && <span className="plan-map-meta">날짜 미정 {row.undated}개</span>}
              </span>
              {row.cells.map((cell) => (
                <Cell key={cell.date} cell={cell} maxCell={maxCell} title={row.title} projectTitles={projectTitles} />
              ))}
              <span role="cell" className="plan-map-sum">
                {formatMinutes(row.minutes)}
                <span className="plan-map-sum-count">{row.doneCount}/{row.count}</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      <ul className="plan-map-legend" aria-label="지도 읽는 법">
        <li><span className="plan-map-key is-plan" />계획한 공부</li>
        <li><span className="plan-map-key is-done" />한 것</li>
      </ul>
    </section>
  );
}

/** 칸에 든 항목 한 줄: "19:00 힙 삽입·삭제 · 1시간 30분 · 완료". */
function lineOf(item, projectTitles) {
  const { detail } = splitTitle(item, projectTitles);
  const minutes = item.estimatedMinutes != null ? ` · ${formatMinutes(item.estimatedMinutes)}` : '';
  const status = item.status && item.status !== 'PLANNED' ? ` · ${STATUS_LABEL[item.status] ?? item.status}` : '';
  return `${toHHmm(item.startTime) ?? '시간 미정'} ${detail ?? item.title}${minutes}${status}`;
}

function Cell({ cell, maxCell, title, projectTitles }) {
  const lines = cell.items.map((item) => ({ key: item.executionItemId, text: lineOf(item, projectTitles) }));
  const empty = lines.length === 0;
  const label = `${formatDateShort(cell.date)}(${weekdayKo(cell.date)}) ${title}: ${empty ? '없음' : lines.map((l) => l.text).join(', ')}`;
  const body = (
    <span role="cell" tabIndex={empty ? undefined : 0} aria-label={label}
      className={`plan-map-cell${empty ? ' is-empty' : ''}`}>
      {cell.minutes > 0 && (
        <>
          <span className="plan-map-hours">{cellTime(cell.minutes)}</span>
          <span className="plan-map-bar" style={{ width: `${(cell.minutes / maxCell) * 100}%` }}>
            <span className="plan-map-bar-done" style={{ width: `${(cell.doneMinutes / cell.minutes) * 100}%` }} />
          </span>
        </>
      )}
      {/* 예상 시간을 적지 않은 항목만 있는 날. 막대 대신 개수라도 보여 빈 칸으로 읽히지 않게 한다. */}
      {cell.minutes === 0 && !empty && <span className="plan-map-hours">{lines.length}개</span>}
    </span>
  );
  if (empty) return body;
  return (
    <Tooltip multiline maw={300} withArrow openDelay={60} events={{ hover: true, focus: true, touch: true }}
      label={<span className="plan-map-tip">{lines.map((l) => <span key={l.key}>{l.text}</span>)}</span>}>
      {body}
    </Tooltip>
  );
}
