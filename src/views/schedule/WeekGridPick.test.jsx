/**
 * 일정표에서 다시 배치할 일정을 고르는 동작(재계획 범위 선택).
 *
 * 고른 것이 없을 때의 그냥 누르기는 예전처럼 상세를 연다 — 고르기는 Ctrl(Shift)+누르기로 시작하고, 하나라도 고른 뒤에는 그냥
 * 눌러도 더하고 뺀다. 끌어서 고르는 사각형은 실제 좌표가 필요해 여기서 다루지 않는다(jsdom에는 배치가 없다).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import WeekGrid from './WeekGrid.jsx';

const DATES = [
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
  '2026-12-04', '2026-12-05', '2026-12-06',
];
const TODAY = '2026-12-05';

const late = {
  executionItemId: 13812, title: '빅데이터분석 10주차', scheduledDate: '2026-12-03',
  startTime: '15:00', endTime: '16:00', status: 'PLANNED', placementType: 'TIME_FIXED', version: 1,
};
const done = {
  executionItemId: 13790, title: '자료구조 13주차', scheduledDate: '2026-12-01',
  startTime: '18:00', endTime: '19:00', status: 'DONE', placementType: 'TIME_FIXED', version: 1,
};
const untimed = {
  executionItemId: 13834, title: '자료구조 남은 분량', scheduledDate: '2026-12-06',
  startTime: null, endTime: null, status: 'PLANNED', placementType: 'DATE_ONLY', version: 1,
};

function renderGrid(pickedIds = [], picking = {}) {
  const handlers = {
    onToggle: vi.fn(), onBand: vi.fn(), onClear: vi.fn(), onPickEnd: vi.fn(), onSelectItem: vi.fn(),
  };
  render(
    <WeekGrid
      dates={DATES}
      items={[late, done, untimed]}
      draftCards={[]}
      occurrences={[]}
      commitments={[]}
      todayDate={TODAY}
      onPatchCard={vi.fn()}
      onSelectItem={handlers.onSelectItem}
      onSelectCommitment={vi.fn()}
      picking={{
        pickedIds: new Set(pickedIds),
        overdueIds: new Set([late.executionItemId]),
        canPick: (item) => item.status === 'PLANNED',
        onToggle: handlers.onToggle,
        onBand: handlers.onBand,
        onClear: handlers.onClear,
        rangeStart: TODAY,
        rangeEnd: '2026-12-06',
        onPickEnd: handlers.onPickEnd,
        ...picking,
      }}
    />,
  );
  return handlers;
}

describe('WeekGrid 고르기', () => {
  it('고른 것이 없으면 그냥 누르기는 예전처럼 상세를 연다', () => {
    const h = renderGrid();

    fireEvent.click(screen.getByRole('button', { name: /빅데이터분석 10주차/ }));

    expect(h.onSelectItem).toHaveBeenCalledWith(late);
    expect(h.onToggle).not.toHaveBeenCalled();
  });

  it('Ctrl을 누른 채 누르면 고른다', () => {
    const h = renderGrid();

    fireEvent.click(screen.getByRole('button', { name: /빅데이터분석 10주차/ }), { ctrlKey: true });

    expect(h.onToggle).toHaveBeenCalledWith(late);
    expect(h.onSelectItem).not.toHaveBeenCalled();
  });

  it('하나라도 골라 둔 뒤에는 그냥 눌러도 더하고 뺀다 — 시각 미정 칩도 같다', () => {
    const h = renderGrid([late.executionItemId]);

    const block = screen.getByRole('button', { name: /빅데이터분석 10주차/ });
    expect(block).toHaveAttribute('aria-pressed', 'true');
    expect(block).toHaveClass('is-picked');
    fireEvent.click(block);
    fireEvent.click(screen.getByRole('button', { name: '자료구조 남은 분량' }));

    expect(h.onToggle).toHaveBeenNthCalledWith(1, late);
    expect(h.onToggle).toHaveBeenNthCalledWith(2, untimed);
    expect(h.onSelectItem).not.toHaveBeenCalled();
  });

  it('끝낸 일정은 골라지지 않는다 — 고르는 중에도 상세가 열린다', () => {
    const h = renderGrid([late.executionItemId]);

    fireEvent.click(screen.getByRole('button', { name: /자료구조 13주차/ }));

    expect(h.onToggle).not.toHaveBeenCalled();
    expect(h.onSelectItem).toHaveBeenCalledWith(done);
  });

  it('지난 일정에는 "지남" 표시가 붙는다', () => {
    renderGrid();

    expect(screen.getByRole('button', { name: /빅데이터분석 10주차/ })).toHaveTextContent('지남');
  });

  it('고른 것이 있을 때만 오늘 이후의 날짜 머리가 눌리고, 누르면 그날이 기간 끝이 된다', () => {
    const none = renderGrid();
    expect(screen.queryByTitle('12/6까지 다시 배치')).toBeNull();
    expect(none.onPickEnd).not.toHaveBeenCalled();
  });

  it('날짜 머리를 누르면 그날이 기간 끝이 된다 — 지난 날짜의 머리는 눌리지 않는다', () => {
    const h = renderGrid([late.executionItemId]);

    // 기간 끝인 날에는 "여기까지"가 붙는다.
    expect(screen.getByText('여기까지')).toBeInTheDocument();
    expect(screen.queryByTitle('12/3까지 다시 배치')).toBeNull();
    fireEvent.click(screen.getByTitle('12/5까지 다시 배치'));

    expect(h.onPickEnd).toHaveBeenCalledWith('2026-12-05');
  });
});
