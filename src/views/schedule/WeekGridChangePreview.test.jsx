/**
 * 일정표에 겹쳐 그리는 변경 제안(2026-12-05). 새 자리는 계획 초안과 같은 점선 블록, 원래 자리는 "→ 어디로"가 붙는다.
 * 계획 초안과 달리 끌어서 시각을 고치지 못하고, 눌러서 그 변경을 빼거나 다시 넣기만 한다.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import WeekGrid from './WeekGrid.jsx';

const DATES = [
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
  '2026-12-04', '2026-12-05', '2026-12-06',
];
const TODAY = '2026-12-05';

const timed = {
  executionItemId: 13818, title: '자료구조 14주차', scheduledDate: '2026-12-05',
  startTime: '10:20', endTime: '11:20', status: 'PLANNED', placementType: 'TIME_FIXED', version: 1,
};
const untimed = {
  executionItemId: 13834, title: '자료구조 남은 분량', scheduledDate: '2026-12-05',
  startTime: null, endTime: null, status: 'PLANNED', placementType: 'DATE_ONLY', version: 1,
};
const staying = {
  executionItemId: 13790, title: '영어회화 10주차', scheduledDate: '2026-12-05',
  startTime: '09:00', endTime: '10:00', status: 'PLANNED', placementType: 'TIME_FIXED', version: 1,
};

const moveOf = (itemId, item, to, selected = true) => ({
  key: `24:${itemId}`, bundleId: 24, itemId, selected, executionItemId: item.executionItemId, title: item.title,
  from: { date: item.scheduledDate, startTime: item.startTime, endTime: item.endTime }, to,
});

function renderGrid(moves, preview = {}) {
  const handlers = { onToggle: vi.fn(), onHover: vi.fn(), onSelectItem: vi.fn() };
  render(
    <WeekGrid
      dates={DATES}
      items={[timed, untimed, staying]}
      draftCards={[]}
      occurrences={[]}
      commitments={[]}
      todayDate={TODAY}
      onPatchCard={vi.fn()}
      onSelectItem={handlers.onSelectItem}
      onSelectCommitment={vi.fn()}
      changePreview={{ moves, hoverKey: null, working: false, onToggle: handlers.onToggle, onHover: handlers.onHover, ...preview }}
    />,
  );
  return handlers;
}

describe('WeekGrid 변경 제안 겹쳐 보기', () => {
  it('새 자리를 점선 블록으로 그리고, 누르면 그 변경을 빼거나 넣으라고 알린다', () => {
    const move = moveOf(1, timed, { date: '2026-12-06', startTime: '21:00', endTime: '22:00' });
    const handlers = renderGrid([move]);

    const block = screen.getByRole('button', { name: /^21:00\s*자료구조 14주차/ });
    expect(block).toHaveClass('is-draft', 'is-change');
    expect(block).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(block);

    expect(handlers.onToggle).toHaveBeenCalledWith(move);
    expect(handlers.onSelectItem).not.toHaveBeenCalled();
  });

  it('원래 자리에는 어디로 가는지 적고, 옮기지 않는 일정은 그대로 둔다', () => {
    renderGrid([
      moveOf(1, timed, { date: '2026-12-06', startTime: '21:00', endTime: '22:00' }),
      moveOf(2, untimed, { date: '2026-12-05', startTime: '22:10', endTime: '22:51' }),
    ]);

    const from = screen.getByRole('button', { name: /10:20.*자료구조 14주차/ });
    expect(from).toHaveClass('is-leaving');
    expect(from).toHaveTextContent('→ 12/6 21:00');
    // 같은 날 안에서 옮기면 날짜를 되풀이하지 않는다
    const chip = screen.getByRole('button', { name: /자료구조 남은 분량\s*→\s*22:10/ });
    expect(chip).toHaveClass('allday-chip', 'is-leaving');
    expect(screen.getByRole('button', { name: /09:00\s*영어회화 10주차/ })).not.toHaveClass('is-leaving');
  });

  it('뺀 변경은 새 자리를 흐리게 남기고 원래 자리는 평소대로 보인다', () => {
    renderGrid([moveOf(1, timed, { date: '2026-12-06', startTime: '21:00', endTime: '22:00' }, false)]);

    const block = screen.getByRole('button', { name: /^21:00\s*자료구조 14주차/ });
    expect(block).toHaveClass('is-excluded');
    expect(block).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /10:20\s*자료구조 14주차/ })).not.toHaveClass('is-leaving');
  });

  it('시각 없이 날짜만 옮기는 변경은 그날의 시각 미정 줄에 놓인다', () => {
    const move = moveOf(2, untimed, { date: '2026-12-06' });
    const handlers = renderGrid([move]);

    const chip = screen.getAllByRole('button', { name: /자료구조 남은 분량/ }).find((el) => el.classList.contains('is-change'));
    expect(chip).toHaveClass('allday-chip', 'is-draft');
    fireEvent.click(chip);
    expect(handlers.onToggle).toHaveBeenCalledWith(move);
    expect(screen.getByRole('button', { name: /자료구조 남은 분량\s*→\s*12\/6$/ })).toHaveClass('is-leaving');
  });

  it('이 주에 없는 날짜로 가는 새 자리는 그리지 않는다(원래 자리의 화살표만 남는다)', () => {
    renderGrid([moveOf(1, timed, { date: '2026-12-07', startTime: '09:00', endTime: '10:00' })]);

    expect(screen.queryByRole('button', { name: /^09:00\s*자료구조 14주차/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /10:20.*자료구조 14주차/ })).toHaveTextContent('→ 12/7 09:00');
  });
});
