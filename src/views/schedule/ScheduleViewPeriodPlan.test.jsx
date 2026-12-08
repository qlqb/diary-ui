import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScheduleView from './ScheduleView.jsx';

vi.mock('../../api/api.js', () => ({
  executionItemAPI: { getByDateRange: vi.fn().mockResolvedValue([]) },
  routineAPI: { list: vi.fn().mockResolvedValue([]), occurrences: vi.fn().mockResolvedValue([]) },
  commitmentAPI: { list: vi.fn().mockResolvedValue([]) },
}));

/**
 * 일정 탭 위의 기간 계획 초안(2026-11-28). 격자가 "무엇을 몇 시에"를 보여 주므로 같은 내용의 줄 목록은 접어 두고,
 * 확정 직후에는 한 줄 안내와 「오늘 보기」만 남긴다.
 */
const today = new Date();
const pad = (n) => String(n).padStart(2, '0');
const date = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
const draft = {
  proposalId: 5,
  cards: [{
    proposalItemId: 1, operation: 'CREATE', excluded: false, title: '자료구조 · 수업 뒤 회상', expectedMinutes: 50,
    placementType: 'TIME_FIXED', scheduledDate: date, startTime: '21:00', endTime: '21:50',
  }],
};

describe('일정 탭의 계획 초안', () => {
  beforeEach(() => vi.clearAllMocks());

  it('계획 초안이면 격자에 올리고 줄 목록은 접어 둔다', async () => {
    const user = userEvent.setup();
    render(<ScheduleView draft={draft} periodPlan onPatchCard={vi.fn()} onToggleExclude={vi.fn()} projectTitles={{}} projects={[]} />);

    expect(await screen.findByRole('heading', { name: /계획 초안/ })).toBeInTheDocument();
    // 격자 블록(초안)은 보이고, 줄 목록은 펼치기 전까지 없다
    expect(screen.getByText('자료구조 · 수업 뒤 회상')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('자료구조 · 수업 뒤 회상')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /목록으로 보기 \(1개\)/ }));
    expect(screen.getByDisplayValue('자료구조 · 수업 뒤 회상')).toBeInTheDocument();
  });

  it('확정 직후에는 한 줄 안내와 「오늘 보기」를 보여 준다', async () => {
    const onOpenToday = vi.fn();
    const user = userEvent.setup();
    render(<ScheduleView draft={null} periodNotice="계획을 확정했어요 · 8개가 일정에 들어갔어요" onOpenToday={onOpenToday}
      onDismissPeriodNotice={vi.fn()} projectTitles={{}} projects={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent('8개가 일정에 들어갔어요');
    await user.click(screen.getByRole('button', { name: '오늘 보기' }));
    expect(onOpenToday).toHaveBeenCalled();
  });
});
