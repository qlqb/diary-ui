/**
 * 실행 기록의 "걸린 점(선택)"과 시간 문구를 고정한다.
 *
 * 걸린 점은 어디까지나 선택이다 — 고르지 않아도 기록되고, 고르지 않았으면 필드 자체를 보내지 않는다.
 * 문구는 사용자의 말투이고 탓하는 말이 없다. 사용자가 적은 시간은 "측정"이라고 부르지 않는다.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// 근거 펼침은 이 테스트의 관심사가 아니다. api를 끌고 들어오지 않게 비운다.
vi.mock('../views/plan/ExecutionItemEvidence.jsx', () => ({ default: () => null }));

import ExecutionRow from './ExecutionRow.jsx';
import { ItemWorkspaceContext } from '../views/today/itemWorkspaceContext.js';

const ITEM = {
  executionItemId: 11, title: '연결 리스트 예제 풀기', scheduledDate: '2026-09-19', startTime: null, endTime: null,
  estimatedMinutes: 40, status: 'PLANNED', priority: 'SHOULD', version: 3,
};

function setup() {
  const onAction = vi.fn().mockResolvedValue({ ok: true });
  render(<ExecutionRow item={ITEM} onAction={onAction} />);
  return { onAction, user: userEvent.setup() };
}

describe('ExecutionRow - 걸린 점(선택)', () => {
  it('일부 했어요: 네 가지 이유가 사용자 말투로 보이고, 고른 것이 blockerKind로 간다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '일부 했어요' }));

    const group = screen.getByRole('group', { name: '걸린 점이 있었다면 (선택)' });
    expect(group).toBeInTheDocument();
    ['시간이 없었어', '개념에서 막혔어', '컨디션이 안 좋았어', '다른 이유'].forEach((label) => {
      expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'false');
    });

    await user.click(screen.getByRole('button', { name: '개념에서 막혔어' }));
    expect(screen.getByRole('button', { name: '개념에서 막혔어' })).toHaveAttribute('aria-pressed', 'true');
    await user.type(screen.getByLabelText('메모 (선택)'), '포인터가 헷갈림');
    await user.type(screen.getByLabelText('실제 걸린 시간(분)'), '25');
    await user.click(screen.getByRole('button', { name: '기록' }));

    expect(onAction).toHaveBeenCalledWith('partial', ITEM, {
      completionPercent: 50, actualMinutes: 25, blockerKind: 'CONCEPT', note: '포인터가 헷갈림',
    });
  });

  it('이유를 고르지 않아도 기록되고, 그때는 blockerKind를 아예 보내지 않는다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '일부 했어요' }));
    await user.click(screen.getByRole('button', { name: '시간은 모르겠어요' }));

    expect(onAction).toHaveBeenCalledWith('partial', ITEM, { completionPercent: 50 });
    const payload = onAction.mock.calls[0][2];
    expect(payload).not.toHaveProperty('blockerKind');
    expect(payload).not.toHaveProperty('actualMinutes');
  });

  it('어떻게 했는지(혼자/도움)와 막힌 단계는 고른 것만 간다 — 안 고르면 필드가 없다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '일부 했어요' }));
    expect(screen.getByRole('group', { name: '어떻게 했나요 (선택)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '설명·예제를 보고 했어' }));
    await user.type(screen.getByLabelText('막힌 단계 (선택)'), '직접 작성');
    await user.click(screen.getByRole('button', { name: '시간은 모르겠어요' }));

    expect(onAction).toHaveBeenCalledWith('partial', ITEM, {
      completionPercent: 50, supportLevel: 'GUIDED', stuckStep: '직접 작성',
    });
  });

  // (2026-11-28) [완료]는 한 번에 끝난다. 시간·걸린 점 트레이는 [시간 적고 완료]로 연다.
  it('[완료] 한 번이면 트레이 없이 바로 완료가 기록된다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '완료' }));
    expect(onAction).toHaveBeenCalledWith('complete', ITEM, {});
    expect(screen.queryByText('실제로 얼마나 걸렸어요?')).not.toBeInTheDocument();
  });

  it('[시간 적고 완료]로 연 트레이에서 적은 시간이 함께 간다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '시간 적고 완료' }));
    await user.type(screen.getByLabelText('실제 걸린 시간(분)'), '35');
    await user.click(screen.getByRole('button', { name: '완료 기록' }));
    expect(onAction).toHaveBeenCalledWith('complete', ITEM, { actualMinutes: 35 });
  });

  it('완료에서도 어떻게 했는지는 접혀 있고 쓰지 않아도 완료된다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '시간 적고 완료' }));
    expect(screen.queryByRole('group', { name: '어떻게 했나요 (선택)' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '모르겠어요' }));
    expect(onAction).toHaveBeenCalledWith('complete', ITEM, {});
  });

  it('고른 이유를 다시 누르면 풀린다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '일부 했어요' }));
    await user.click(screen.getByRole('button', { name: '시간이 없었어' }));
    await user.click(screen.getByRole('button', { name: '시간이 없었어' }));
    await user.click(screen.getByRole('button', { name: '시간은 모르겠어요' }));

    expect(onAction.mock.calls[0][2]).not.toHaveProperty('blockerKind');
  });

  it('완료: 걸린 점은 접혀 있고, 펼쳐 고르면 함께 간다', async () => {
    const { onAction, user } = setup();
    await user.click(screen.getByRole('button', { name: '시간 적고 완료' }));
    expect(screen.queryByRole('group', { name: '걸린 점이 있었다면 (선택)' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '어떻게 했는지·걸린 점 남기기 (선택)' }));
    await user.click(screen.getByRole('button', { name: '컨디션이 안 좋았어' }));
    await user.click(screen.getByRole('button', { name: '모르겠어요' }));

    expect(onAction).toHaveBeenCalledWith('complete', ITEM, { blockerKind: 'ENERGY' });
  });

  it('탓하는 말이 없고, 사용자가 적는 시간을 "측정"이라고 부르지 않는다', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: '일부 했어요' }));

    expect(screen.getByText('내가 적은 시간')).toBeInTheDocument();
    const text = document.body.textContent;
    expect(text).not.toMatch(/측정|왜 못|실패|게으|미달/);
    expect(screen.getByText(/고르지 않아도 기록돼요/)).toBeInTheDocument();
  });

  it('완료 기록에서 시간을 비우면 "시간 미기록"이 된다고 말한다 — 계획 시간으로 채우지 않는다', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: '시간 적고 완료' }));
    expect(screen.getByText(/비워 두면 "시간 미기록"이에요/)).toBeInTheDocument();
    expect(screen.getByLabelText('실제 걸린 시간(분)')).toHaveValue(null);
  });
});

describe('ExecutionRow - 같이 공부로 들어가기', () => {
  const COURSE_ITEM = { ...ITEM, courseId: 3 };

  function renderRow(props, hub) {
    return render(
      <ItemWorkspaceContext.Provider value={hub}>
        <ExecutionRow onAction={vi.fn()} {...props} />
      </ItemWorkspaceContext.Provider>,
    );
  }

  it('studyEntry인 줄에만 버튼이 있고, 누르면 그 항목으로 같이 공부한다', async () => {
    const study = vi.fn();
    const hub = { open: vi.fn(), study, studyingId: null, studiedIds: new Set() };
    renderRow({ item: COURSE_ITEM, studyEntry: true }, hub);

    await userEvent.setup().click(screen.getByRole('button', { name: '같이 공부' }));
    expect(study).toHaveBeenCalledWith(COURSE_ITEM);
  });

  it('studyEntry가 아닌 줄, 과목이 없는 항목, 셸 밖에는 버튼이 없다', () => {
    const hub = { open: vi.fn(), study: vi.fn(), studyingId: null, studiedIds: new Set() };
    const { unmount } = renderRow({ item: COURSE_ITEM }, hub);
    expect(screen.queryByRole('button', { name: '같이 공부' })).not.toBeInTheDocument();
    unmount();

    const second = renderRow({ item: ITEM, studyEntry: true }, hub);
    expect(screen.queryByRole('button', { name: '같이 공부' })).not.toBeInTheDocument();
    second.unmount();

    render(<ExecutionRow item={COURSE_ITEM} onAction={vi.fn()} studyEntry />);
    expect(screen.queryByRole('button', { name: '같이 공부' })).not.toBeInTheDocument();
  });

  it('한 번 들어갔다 나온 항목은 "이어서 공부", 지금 공부 중인 항목은 누를 수 없다', () => {
    const hub = { open: vi.fn(), study: vi.fn(), studyingId: null, studiedIds: new Set([11]) };
    const { unmount } = renderRow({ item: COURSE_ITEM, studyEntry: true }, hub);
    expect(screen.getByRole('button', { name: '이어서 공부' })).toBeEnabled();
    unmount();

    renderRow({ item: COURSE_ITEM, studyEntry: true }, { ...hub, studyingId: 11 });
    expect(screen.getByRole('button', { name: '공부 중' })).toBeDisabled();
  });
});
