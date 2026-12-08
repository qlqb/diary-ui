/**
 * 계획 검토: 줄을 눌러 고르고 Delete로 빼면 그 자리에 「뺐어요 · 되돌리기」가 남는다.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlanDraftReview from './PlanDraftReview.jsx';
import { planAPI, schedulePreviewAPI } from '../../api/api.js';
import { clearPreviewCache } from '../../ai/previewSolveCache.js';

vi.mock('../../api/api.js', () => ({
  proposalAPI: { apply: vi.fn() },
  planAPI: { confirm: vi.fn(), draftProvenance: vi.fn(), saveReviewState: vi.fn(), slotHistory: vi.fn(), fixedSchedule: vi.fn() },
  schedulePreviewAPI: { get: vi.fn(), recompute: vi.fn() },
  topicAPI: { updateUserMark: vi.fn() },
}));

const ITEMS = [
  { proposalItemId: 1, operation: 'CREATE', courseId: 14, title: '소켓 서버 과제', expectedMinutes: 120, placementType: 'UNSCHEDULED', targetDate: '2026-11-19' },
  { proposalItemId: 2, operation: 'CREATE', courseId: 14, title: '힙 정렬 직접 구현', expectedMinutes: 60, placementType: 'UNSCHEDULED', targetDate: '2026-11-19' },
];
const DRAFT = {
  proposalId: 601, startDate: '2026-11-19', endDate: '2026-11-20', days: 2, intensity: 'NORMAL',
  targetMinutes: 300, suggestedTitle: '이번 주', proposal: { proposalId: 601, items: ITEMS },
};

beforeEach(() => {
  vi.clearAllMocks();
  clearPreviewCache();
  planAPI.draftProvenance.mockResolvedValue({ recorded: false, items: [], providedSources: [] });
  planAPI.slotHistory.mockResolvedValue([]);
  planAPI.fixedSchedule.mockResolvedValue([]);
  schedulePreviewAPI.get.mockResolvedValue({ horizonStart: '2026-11-19', horizonEnd: '2026-11-20', placedItems: [], unplacedItems: [] });
});

const rowOf = (title) => screen.getByRole('checkbox', { name: title }).closest('[data-plan-item-id]');

describe('계획 검토: Delete로 빼기', () => {
  it('고른 줄만 빠지고 그 자리에 되돌리기가 남으며, 되돌리면 원래 줄이 돌아온다', async () => {
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-11-19" />);
    await screen.findByRole('checkbox', { name: '소켓 서버 과제' });

    // 고르지 않은 채 누른 Delete는 아무것도 하지 않는다.
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(screen.queryByText(/뺐어요$/)).not.toBeInTheDocument();

    fireEvent.mouseDown(rowOf('소켓 서버 과제').querySelector('.plan-item-row'));
    expect(rowOf('소켓 서버 과제')).toHaveClass('is-selected');
    fireEvent.keyDown(document.body, { key: 'Delete' });

    expect(screen.getByText('「소켓 서버 과제」 뺐어요')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: '소켓 서버 과제' })).not.toBeInTheDocument();
    // 다음 줄이 이어서 골라진다.
    expect(rowOf('힙 정렬 직접 구현')).toHaveClass('is-selected');

    fireEvent.click(screen.getByRole('button', { name: /되돌리기/ }));
    expect(screen.getByRole('checkbox', { name: '소켓 서버 과제' })).toBeChecked();
    expect(screen.queryByText('「소켓 서버 과제」 뺐어요')).not.toBeInTheDocument();
  });

  it('글자를 적는 칸에서 누른 Delete는 줄을 빼지 않는다', async () => {
    render(<PlanDraftReview draft={DRAFT} todayIso="2026-11-19" />);
    await screen.findByRole('checkbox', { name: '소켓 서버 과제' });
    fireEvent.mouseDown(rowOf('소켓 서버 과제').querySelector('.plan-item-row'));
    const input = document.createElement('input');
    rowOf('소켓 서버 과제').appendChild(input);
    fireEvent.keyDown(input, { key: 'Delete' });
    expect(screen.queryByText('「소켓 서버 과제」 뺐어요')).not.toBeInTheDocument();
  });
});
