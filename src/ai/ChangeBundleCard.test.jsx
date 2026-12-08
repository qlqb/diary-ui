import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../api/api.js', () => ({
  changeBundleAPI: {
    apply: vi.fn(),
    select: vi.fn(),
    refresh: vi.fn(),
    get: vi.fn(),
    dismiss: vi.fn(),
  },
}));

import { changeBundleAPI } from '../api/api.js';
import ChangeBundleCard from './ChangeBundleCard.jsx';
import { resetChangePreview } from './changePreviewStore.js';

const BUNDLE = {
  bundleId: 7,
  status: 'PROPOSED',
  revision: 1,
  items: [
    { itemId: 1, seq: 1, opType: 'ROUTINE_SKIP', summary: '10/25 쿠팡알바 근무(17:00~02:00) 이날만 빼기', origin: 'PROPOSED',
      selected: true, status: 'PROPOSED', checkCode: 'OK' },
    { itemId: 2, seq: 2, opType: 'ROUTINE_SKIP', summary: '10/25 쿠팡알바 이동시간(15:30~17:00) 이날만 빼기',
      origin: 'INFERRED_LINK', selected: false, status: 'PROPOSED', checkCode: 'OK' },
  ],
};

/** 옮기기 묶음(2026-12-05): 서버가 항목마다 원래 자리 → 새 자리(move)를 같이 내려 준다. */
const moveItem = (itemId, executionItemId, title, from, to, extra = {}) => ({
  itemId, seq: itemId, opType: 'EXECUTION_MOVE', origin: 'PROPOSED', selected: true, status: 'PROPOSED', checkCode: 'OK',
  summary: `${title} → ${to.date.slice(5).replace('-', '/')} ${to.startTime ?? ''}로 옮기기`,
  move: { executionItemId, title, from, to }, ...extra,
});
const MOVES = {
  bundleId: 24,
  conversationId: 9,
  status: 'PROPOSED',
  revision: 1,
  items: [
    moveItem(1, 13818, '자료구조 14주차', { date: '2026-12-05', startTime: '10:20', endTime: '11:20', minutes: 60 },
      { date: '2026-12-06', startTime: '21:00', endTime: '22:00', minutes: 60 }),
    moveItem(2, 13809, '스마트앱 11주차 훑기', { date: '2026-12-05', startTime: '21:56', endTime: '22:45', minutes: 49 },
      { date: '2026-12-05', startTime: '22:10', endTime: '22:59', minutes: 49 }),
    moveItem(3, 13812, '빅데이터 10주차', { date: '2026-12-03', startTime: '15:00', endTime: '16:00', minutes: 60 },
      { date: '2026-12-06', startTime: '09:00', endTime: '10:00', minutes: 60 }),
    moveItem(4, 13834, '자료구조 남은 분량', { date: '2026-12-05', minutes: 41 }, { date: '2026-12-07', minutes: 41 }),
    { itemId: 5, seq: 5, opType: 'ROUTINE_SKIP', summary: '12/6 쿠팡알바 근무 이날만 빼기', origin: 'PROPOSED',
      selected: true, status: 'PROPOSED', checkCode: 'OK' },
  ],
};

describe('ChangeBundleCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetChangePreview();
  });

  // (2026-12-05) 글 한 줄씩 쌓이던 옮기기를 "어느 날로 가는지"로 묶고 시간순으로 놓는다.
  it('옮기기는 가는 날짜별로 묶고 시각순으로 놓으며, 그 밖의 변경은 따로 글 한 줄로 둔다', () => {
    render(<ChangeBundleCard bundle={MOVES} />);

    const days = screen.getAllByRole('region').map((el) => el.getAttribute('aria-label'));
    expect(days).toEqual(['12/5로 옮기는 일정', '12/6로 옮기는 일정', '12/7로 옮기는 일정']);
    const dec6 = screen.getByRole('region', { name: '12/6로 옮기는 일정' });
    expect([...dec6.querySelectorAll('.cb-title')].map((el) => el.textContent)).toEqual(['빅데이터 10주차', '자료구조 14주차']);
    expect(dec6.querySelector('.cb-day-sum').textContent).toMatch(/^2개/);
    // 시각 없이 날짜만 옮기는 것도 묶인다
    expect(screen.getByRole('region', { name: '12/7로 옮기는 일정' }).querySelector('.cb-time').textContent).toBe('시각 미정');
    // 옮기기가 아닌 변경
    expect(screen.getByText('그 밖의 변경')).toBeInTheDocument();
    expect(screen.getByLabelText(/쿠팡알바 근무/)).toBeChecked();
    expect(screen.getByRole('button', { name: /고른 5개 적용/ })).toBeInTheDocument();
  });

  // (2026-12-08) 새 자리가 계획 때 건 관계를 어기면 서버가 붙인 한 줄을 그 줄 아래에 보인다. 막지 않는다.
  it('새 자리가 관계를 어기면 그 옮기기 줄 아래에 경고 한 줄을 보이고, 체크는 그대로 둔다', () => {
    const warned = {
      ...MOVES,
      items: MOVES.items.map((i) => (i.itemId === 1
        ? { ...i, move: { ...i.move, relationWarning: '자료구조 시험(12/6 일 14:00) 뒤예요' } }
        : i)),
    };
    render(<ChangeBundleCard bundle={warned} />);

    const dec6 = screen.getByRole('region', { name: '12/6로 옮기는 일정' });
    const row = [...dec6.querySelectorAll('.cb-row')].find((el) => el.textContent.includes('자료구조 14주차'));
    expect(row.querySelector('.cb-relation').textContent).toBe('자료구조 시험(12/6 일 14:00) 뒤예요');
    expect(screen.getByLabelText(/자료구조 14주차/)).toBeChecked();
    // 경고가 없는 줄에는 아무것도 붙지 않는다
    expect(screen.getAllByText(/뒤예요/)).toHaveLength(1);
  });

  it('묶인 줄의 체크를 풀면 그 항목만 뺀 선택을 서버에 보낸다', async () => {
    changeBundleAPI.select.mockResolvedValueOnce({ ...MOVES, revision: 2,
      items: MOVES.items.map((i) => (i.itemId === 1 ? { ...i, selected: false } : i)) });
    render(<ChangeBundleCard bundle={MOVES} />);

    fireEvent.click(screen.getByLabelText(/자료구조 14주차/));

    await waitFor(() => expect(changeBundleAPI.select).toHaveBeenCalledWith(24, 1, [2, 3, 4, 5]));
    expect(await screen.findByRole('button', { name: /고른 4개 적용/ })).toBeInTheDocument();
    expect(screen.getByText(/고른 것 3개/)).toBeInTheDocument();
  });

  it('적용 전이라고 말하고 추정 연결은 기본 미선택이며 이유를 보인다', () => {
    render(<ChangeBundleCard bundle={BUNDLE} />);
    expect(screen.getByText('변경 제안(아직 적용 전)')).toBeInTheDocument();
    expect(screen.getByLabelText(/쿠팡알바 근무/)).toBeChecked();
    expect(screen.getByLabelText(/이동시간/)).not.toBeChecked();
    expect(screen.getByText(/제목·시각으로 추정한 연결/)).toBeInTheDocument();
  });

  it('적용은 리비전·고른 항목·멱등 키를 보내고, 실패 뒤 다시 눌러도 같은 키를 쓴다', async () => {
    changeBundleAPI.apply.mockRejectedValueOnce(Object.assign(new Error('네트워크 오류'), { code: null }));
    changeBundleAPI.apply.mockResolvedValueOnce({ ...BUNDLE, status: 'APPLIED',
      items: BUNDLE.items.map((i) => ({ ...i, status: i.selected ? 'APPLIED' : 'DISMISSED' })) });
    const onApplied = vi.fn();
    render(<ChangeBundleCard bundle={BUNDLE} onApplied={onApplied} />);

    fireEvent.click(screen.getByRole('button', { name: /고른 1개 적용/ }));
    await waitFor(() => expect(screen.getByText('네트워크 오류')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /고른 1개 적용/ }));
    await waitFor(() => expect(onApplied).toHaveBeenCalled());

    const [first, second] = changeBundleAPI.apply.mock.calls;
    expect(first.slice(0, 3)).toEqual([7, 1, [1]]);
    expect(second[3]).toBe(first[3]); // 같은 시도는 같은 키 — 두 번 적용되지 않는다
    expect(screen.getByText('적용한 변경')).toBeInTheDocument();
  });

  // (2026-12-02) 적용한 카드는 결과를 남겨 두되, 다 봤으면 치울 수 있다. 적용 전에는 [적용 안 함]이 그 자리다.
  it('적용 전에는 닫기 X가 없고, 적용한 뒤에는 X로 카드를 치운다(서버에는 아무것도 보내지 않는다)', async () => {
    changeBundleAPI.apply.mockResolvedValueOnce({ ...BUNDLE, status: 'APPLIED',
      items: BUNDLE.items.map((i) => ({ ...i, status: i.selected ? 'APPLIED' : 'DISMISSED' })) });
    const onClose = vi.fn();
    render(<ChangeBundleCard bundle={BUNDLE} onClose={onClose} />);
    expect(screen.queryByRole('button', { name: '이 카드 닫기' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /고른 1개 적용/ }));
    fireEvent.click(await screen.findByRole('button', { name: '이 카드 닫기' }));

    expect(onClose).toHaveBeenCalledWith(7);
    expect(changeBundleAPI.dismiss).not.toHaveBeenCalled();
  });

  it('검토 뒤 바뀌었으면 다시 검토를 보이고 최신 상태로 다시 확인한다', async () => {
    changeBundleAPI.apply.mockRejectedValueOnce(Object.assign(new Error('검토한 뒤 일정이나 항목이 바뀌었어요.'),
      { code: 'E409_049' }));
    changeBundleAPI.refresh.mockResolvedValueOnce({ ...BUNDLE, revision: 2 });
    render(<ChangeBundleCard bundle={BUNDLE} />);

    fireEvent.click(screen.getByRole('button', { name: /고른 1개 적용/ }));
    const again = await screen.findByRole('button', { name: /다시 검토/ });
    fireEvent.click(again);
    await waitFor(() => expect(changeBundleAPI.refresh).toHaveBeenCalledWith(7, 1));
    expect(await screen.findByRole('button', { name: /고른 1개 적용/ })).toBeInTheDocument();
  });
});
