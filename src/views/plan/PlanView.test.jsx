import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import PlanView from './PlanView.jsx';
import { planAPI } from '../../api/api.js';

vi.mock('../../api/api.js', () => ({
  planAPI: { get: vi.fn(), items: vi.fn() },
  executionItemAPI: {},
}));

const PLAN = {
  planVersionId: 5, title: '자료구조 한 주', startDate: '2026-12-07', endDate: '2026-12-13', intensity: null, strategy: null,
};
const ITEMS = [
  { executionItemId: 1, courseId: 1, title: '자료구조 · 힙 삽입·삭제', status: 'DONE', scheduledDate: '2026-12-07', startTime: '19:00', estimatedMinutes: 60, version: 1 },
  { executionItemId: 2, courseId: 1, title: '자료구조 · 트리 순회', status: 'PLANNED', scheduledDate: null, startTime: null, estimatedMinutes: 30, version: 1 },
];

describe('확정한 계획 화면 — 계획 지도', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    planAPI.get.mockResolvedValue(PLAN);
    planAPI.items.mockResolvedValue(ITEMS);
  });

  it('맨 위에 계획 기간의 하루마다 칸이 있는 지도를 그리고, 예전 진행 줄 대신 지도가 완료 개수를 쓴다', async () => {
    render(<PlanView planVersionId={5} projectTitles={{ 1: '자료구조' }} />);
    const table = await screen.findByRole('table', { name: '과목별 날짜별 공부 시간' });
    const [head] = within(table).getAllByRole('row');
    expect(within(head).getAllByRole('columnheader')).toHaveLength(7 + 2);
    expect(screen.getByText('2개 중 1개 완료 · 1시간 했어요')).toBeInTheDocument();
    expect(screen.queryByText(/이번 계획:/)).not.toBeInTheDocument();
  });

  it('아래 두 목록(날짜가 정해진 것·아직 정하지 않은 것)은 그대로 있다', async () => {
    render(<PlanView planVersionId={5} projectTitles={{ 1: '자료구조' }} />);
    expect(await screen.findByRole('heading', { name: '날짜가 정해진 것 (1)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '아직 날짜를 정하지 않은 것 (1)' })).toBeInTheDocument();
  });
});
