/**
 * 일정표: AI 계획 초안에 내 항목 더하기(빈 칸 우클릭, 2026-12-06).
 * jsdom은 격자 좌표가 0이라 clientY가 그대로 06시부터의 픽셀이다(40px = 1시간).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import WeekGrid from './WeekGrid.jsx';

const DATES = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const AI_CARD = {
  proposalItemId: 1, operation: 'CREATE', title: '소켓 서버 과제', scheduledDate: '2026-12-08',
  startTime: '10:00', endTime: '11:00', expectedMinutes: 60, excluded: false,
};

function renderGrid(props = {}) {
  return render(
    <WeekGrid dates={DATES} items={[]} draftCards={[AI_CARD]} occurrences={[]} commitments={[]}
      todayDate="2026-12-07" onPatchCard={vi.fn()} onSelectItem={vi.fn()} {...props} />,
  );
}

const column = (container, index) => container.querySelectorAll('.week-grid-col')[index];

describe('일정표: 초안에 직접 더하기', () => {
  it('빈 칸을 우클릭하면 그 자리에서 제목·길이를 적어 초안에 더한다', () => {
    const onAddDraft = vi.fn();
    const { container } = renderGrid({ onAddDraft });

    // 19:10 자리 → 15분 단위로 내려 19:00
    fireEvent.contextMenu(column(container, 2), { clientY: 13 * 40 + 6 });
    const form = screen.getByRole('form', { name: '초안에 내 항목 더하기' });
    expect(form).toHaveTextContent('19:00부터 초안에 더하기');

    fireEvent.change(screen.getByLabelText('더할 항목 제목'), { target: { value: '  힙 정렬 복습 ' } });
    fireEvent.click(screen.getByRole('button', { name: '1시간 반' }));
    fireEvent.click(screen.getByRole('button', { name: '더하기' }));

    expect(onAddDraft).toHaveBeenCalledWith({ date: '2026-12-09', startTime: '19:00', endTime: '20:30', title: '힙 정렬 복습' });
    expect(screen.queryByRole('form', { name: '초안에 내 항목 더하기' })).not.toBeInTheDocument();
  });

  it('초안이 없으면(onAddDraft 없음) 우클릭은 브라우저 기본 메뉴 그대로다', () => {
    const { container } = renderGrid();
    const event = fireEvent.contextMenu(column(container, 2), { clientY: 200 });
    expect(event).toBe(true); // preventDefault 안 함
    expect(screen.queryByRole('form', { name: '초안에 내 항목 더하기' })).not.toBeInTheDocument();
  });

  it('블록 위의 우클릭은 더하기 칸을 열지 않는다', () => {
    renderGrid({ onAddDraft: vi.fn() });
    fireEvent.contextMenu(screen.getByText('소켓 서버 과제'), { clientY: 4 * 40 });
    expect(screen.queryByRole('form', { name: '초안에 내 항목 더하기' })).not.toBeInTheDocument();
  });

  it('Esc로 닫으면 아무것도 더하지 않는다', () => {
    const onAddDraft = vi.fn();
    const { container } = renderGrid({ onAddDraft });
    fireEvent.contextMenu(column(container, 0), { clientY: 200 });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('form', { name: '초안에 내 항목 더하기' })).not.toBeInTheDocument();
    expect(onAddDraft).not.toHaveBeenCalled();
  });

  it('내가 더한 블록은 「직접」으로 보이고, ×로 빼면 그 자리에 되돌리기가 남는다', () => {
    const onToggleCard = vi.fn();
    const mine = { ...AI_CARD, proposalItemId: 'mine-1', userAdded: true, title: '힙 정렬 복습', startTime: '19:00', endTime: '20:00' };
    const { rerender } = renderGrid({ draftCards: [AI_CARD, mine], onToggleCard, onAddDraft: vi.fn() });
    expect(screen.getByText('직접')).toBeInTheDocument();
    // AI 블록에는 빼기 버튼이 붙지 않는다(AI 블록은 목록·자세히 검토에서 뺀다).
    expect(screen.queryByRole('button', { name: '소켓 서버 과제 빼기' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '힙 정렬 복습 빼기' }));
    expect(onToggleCard).toHaveBeenCalledWith('mine-1');

    rerender(
      <WeekGrid dates={DATES} items={[]} draftCards={[AI_CARD, { ...mine, excluded: true }]} occurrences={[]} commitments={[]}
        todayDate="2026-12-07" onPatchCard={vi.fn()} onSelectItem={vi.fn()} onToggleCard={onToggleCard} onAddDraft={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '힙 정렬 복습 되돌리기' }));
    expect(onToggleCard).toHaveBeenCalledTimes(2);
  });
});
