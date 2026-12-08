/**
 * 지금 카드가 지키는 것.
 *
 * 과목·내용이 주인공이고, 막대는 진도가 아니라 칸의 시간이다. 버튼은 완료·같이 공부·다른 기록 셋이고,
 * 실행 줄의 기록(시간 적고 완료·일부 했어요·줄이기·이동·삭제)은 하나도 버리지 않고 [다른 기록] 안에 있다.
 * 다음 일정과 그 사이는 사실로만 말한다.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NowCard from './NowCard.jsx';
import { ItemWorkspaceContext } from './itemWorkspaceContext.js';

const ITEM = {
  executionItemId: 11,
  courseId: 3,
  title: '자료구조 · 힙 정리',
  description: '힙 삽입·삭제를 손으로 추적 · 완료: 예제 2개를 그림으로 설명',
  scheduledDate: '2026-12-06',
  startTime: '17:40:00',
  endTime: '19:10:00',
  estimatedMinutes: 90,
  status: 'PLANNED',
  priority: 'SHOULD',
  version: 3,
};
const UNTIMED = { ...ITEM, executionItemId: 12, startTime: null, endTime: null, estimatedMinutes: 30 };
const TITLES = { 3: '자료구조' };
const at = (h, m) => h * 60 + m;
const hubOf = (extra = {}) => ({ open: vi.fn(), study: vi.fn(), studyingId: null, studiedIds: new Set(), ...extra });

function renderCard(props = {}, hub = null) {
  const onAction = props.onAction ?? vi.fn().mockResolvedValue({ ok: true });
  const card = <NowCard item={ITEM} projectTitles={TITLES} now={at(17, 55)} {...props} onAction={onAction} />;
  render(hub ? <ItemWorkspaceContext.Provider value={hub}>{card}</ItemWorkspaceContext.Provider> : card);
  return { onAction, user: userEvent.setup() };
}

describe('지금 카드 — 보이는 것', () => {
  it('과목과 내용을 나눠 크게 두고, 머리줄에 시각과 남은 시간을 둔다', () => {
    renderCard();

    expect(screen.getByText('자료구조')).toBeInTheDocument();
    expect(screen.getByText('힙 정리')).toBeInTheDocument();
    expect(screen.getByText('지금 · 17:40–19:10')).toBeInTheDocument();
    expect(screen.getByText('1시간 15분 남음')).toBeInTheDocument();
  });

  it('막대는 얼마나 했나가 아니라 이 칸의 시간이 얼마나 지났나다', () => {
    renderCard();

    expect(screen.getByRole('progressbar', { name: '이 칸의 시간' }))
      .toHaveAttribute('aria-valuetext', '1시간 30분 중 15분 지남');
    expect(screen.getByText('15분 지남')).toBeInTheDocument();
    expect(screen.getByText('1시간 30분 칸')).toBeInTheDocument();
  });

  it('완료 기준이 있으면 "여기까지 하면 끝"으로 바로 보인다', () => {
    renderCard();

    expect(screen.getByText('여기까지 하면 끝')).toBeInTheDocument();
    expect(screen.getByText('예제 2개를 그림으로 설명')).toBeInTheDocument();
  });

  it('시각 없는 칸은 막대가 없고 "시간 미정"과 예상 길이를 말한다', () => {
    renderCard({ item: UNTIMED });

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText('시간 미정 · 30분')).toBeInTheDocument();
  });

  it('AI 초안이 이 칸을 바꾸려 하면 카드 안에 변경 전 → 후가 선다', async () => {
    const onAdjustmentExclude = vi.fn();
    const adjustment = {
      proposalItemId: 7, operation: 'REDUCE', beforeExpectedMinutes: 90, expectedMinutes: 60, reason: '시험 전이라 줄여요',
    };
    const { user } = renderCard({ adjustment, onAdjustmentExclude });

    expect(screen.getByText('AI 초안 · 적용 전')).toBeInTheDocument();
    expect(screen.getByText('90분 → 60분')).toBeInTheDocument();
    expect(screen.getByText('시험 전이라 줄여요')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '이건 빼기' }));
    expect(onAdjustmentExclude).toHaveBeenCalledWith(7);
  });
});

describe('지금 카드 — 버튼', () => {
  it('[완료] 한 번이면 바로 완료가 기록된다(시간 미기록)', async () => {
    const { onAction, user } = renderCard();

    await user.click(screen.getByRole('button', { name: '완료' }));
    expect(onAction).toHaveBeenCalledWith('complete', ITEM, {});
  });

  it('완료가 실패하면 카드 안에 이유가 남는다 — 버전 충돌이면 새로고침을 안내한다', async () => {
    const onAction = vi.fn().mockResolvedValue({ ok: false, code: 'E409_004', message: '다른 곳에서 먼저 변경되었습니다' });
    const { user } = renderCard({ onAction });

    await user.click(screen.getByRole('button', { name: '완료' }));
    expect(await screen.findByText('목록이 바뀌었어요. 새로고침 후 다시 기록해 주세요')).toBeInTheDocument();
  });

  it('[다른 기록]에 실행 줄의 나머지 기록이 다 있고, [완료]는 카드에 하나뿐이다', async () => {
    const { user } = renderCard();

    expect(screen.queryByRole('button', { name: '일부 했어요' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다른 기록' }));

    expect(screen.getByRole('button', { name: '다른 기록' })).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['시간 적고 완료', '일부 했어요', '줄이기', '이동']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: /삭제/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '완료' })).toHaveLength(1);
  });

  it('[다른 기록]의 기록도 같은 길로 간다 — 일부 50%', async () => {
    const { onAction, user } = renderCard();

    await user.click(screen.getByRole('button', { name: '다른 기록' }));
    await user.click(screen.getByRole('button', { name: '일부 했어요' }));
    await user.click(screen.getByRole('button', { name: '시간은 모르겠어요' }));

    expect(onAction).toHaveBeenCalledWith('partial', ITEM, { completionPercent: 50 });
  });

  it('제목을 누르면 항목 작업 공간이 열린다(실행 줄 제목과 같은 길)', async () => {
    const hub = hubOf();
    const { user } = renderCard({}, hub);

    await user.click(screen.getByRole('button', { name: '자료구조 · 힙 정리 열기' }));
    expect(hub.open).toHaveBeenCalledWith(11);
  });
});

/* (2026-12-06) 같이 공부로 들어가는 버튼은 실행 줄(studyEntry)에서 이 카드로 옮겨 왔다. 지키는 것은 그대로다. */
describe('지금 카드 — 같이 공부', () => {
  it('누르면 그 항목으로 같이 공부한다', async () => {
    const hub = hubOf();
    const { user } = renderCard({}, hub);

    await user.click(screen.getByRole('button', { name: '같이 공부' }));
    expect(hub.study).toHaveBeenCalledWith(ITEM);
  });

  it('과목이 없는 항목에는 버튼이 없다 — 같이 볼 과목 대화가 없다', () => {
    renderCard({ item: { ...ITEM, courseId: null } }, hubOf());
    expect(screen.queryByRole('button', { name: '같이 공부' })).not.toBeInTheDocument();
  });

  it('셸 밖(작업 공간을 열 길이 없음)에는 버튼이 없다', () => {
    renderCard();
    expect(screen.queryByRole('button', { name: '같이 공부' })).not.toBeInTheDocument();
  });

  it('한 번 들어갔다 나온 항목은 "이어서 공부"', () => {
    renderCard({}, hubOf({ studiedIds: new Set([11]) }));
    expect(screen.getByRole('button', { name: '이어서 공부' })).toBeEnabled();
  });

  it('지금 공부 중인 항목은 "공부 중"이고 누를 수 없다', () => {
    renderCard({}, hubOf({ studyingId: 11 }));
    expect(screen.getByRole('button', { name: '공부 중' })).toBeDisabled();
  });
});

describe('지금 카드 — 다음', () => {
  const nextAt = (h, m, extra = {}) => ({
    startAt: `2026-12-06T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    startMinutes: at(h, m), subject: '스마트앱', detail: '1주차 복습', ...extra,
  });
  const nextLine = () => document.querySelector('.now-card-next');

  it('사이가 비면 쉬는 시간을 말한다', () => {
    renderCard({ next: nextAt(19, 20) });
    expect(nextLine()).toHaveTextContent('다음19:20 스마트앱 · 1주차 복습 — 10분 쉬고');
  });

  it('끝나자마자 시작하면 "바로 이어서"', () => {
    renderCard({ next: nextAt(19, 10) });
    expect(nextLine()).toHaveTextContent('19:10 스마트앱 · 1주차 복습 — 바로 이어서');
  });

  it('이 칸이 끝나기 전에 시작하면 그 사실을 말한다', () => {
    renderCard({ next: nextAt(18, 30, { subject: '웹서버 수업', detail: '3-218' }) });
    expect(nextLine()).toHaveTextContent('18:30 웹서버 수업 · 3-218 — 이 칸이 끝나기 전에 시작해요');
  });

  it('시각 없는 칸이면 지금부터 센다', () => {
    renderCard({ item: UNTIMED, now: at(16, 0), next: nextAt(16, 50, { detail: null }) });
    expect(nextLine()).toHaveTextContent('16:50 스마트앱 — 50분 뒤');
  });

  it('다음 일정이 없으면 줄이 없다', () => {
    renderCard();
    expect(nextLine()).toBeNull();
  });
});
