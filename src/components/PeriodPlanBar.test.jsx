import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PeriodPlanBar from './PeriodPlanBar.jsx';

/**
 * (2026-11-29 안5) 일정 탭 계획 초안 바의 강도 셀렉트. 지키려는 것:
 * - 셀렉트는 초안의 강도를 보인다. 다른 단계를 고르면 곧바로 다시 짜기를 부른다(확정 버튼을 거치지 않는다).
 * - 다시 짜는 동안에는 확정·버리기를 누를 수 없다.
 * - 다시 짠 뒤에는 「이전 초안으로」가 나오고, 누르면 되돌리기를 부른다.
 */
const SUMMARY = { total: 3, timed: 2, untimed: 1, excluded: 0, minutes: 110 };

function renderBar(props = {}) {
  const handlers = {
    onConfirm: vi.fn(), onDiscard: vi.fn(), onReview: vi.fn(), onChangeIntensity: vi.fn(), onRestorePrevious: vi.fn(),
  };
  render(<PeriodPlanBar summary={SUMMARY} confirming={false} error={null} intensity="HIGH" {...handlers} {...props} />);
  return handlers;
}

describe('PeriodPlanBar — 강도 셀렉트', () => {
  it('셀렉트는 초안의 강도를 보이고, 기본 안내 줄을 보인다', () => {
    renderBar();

    expect(screen.getByRole('combobox', { name: '강도' })).toHaveValue('많이');
    expect(screen.getByText(/확정하기 전에는 일정이 바뀌지 않아요/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '이전 초안으로' })).not.toBeInTheDocument();
  });

  it('다른 단계를 고르면 곧바로 그 강도로 다시 짜기를 부르고, 선택지마다 뜻을 한 줄로 보인다', async () => {
    const { onChangeIntensity, onConfirm } = renderBar();

    await userEvent.click(screen.getByRole('combobox', { name: '강도' }));
    const listbox = await screen.findByRole('listbox', { hidden: true });
    expect(within(listbox).getByText('잠·식사·이동·일정·짧은 휴식만 비워요')).toBeInTheDocument();
    await userEvent.click(within(listbox).getByText('꽉 채우기'));

    expect(onChangeIntensity).toHaveBeenCalledWith('FOCUSED');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('다시 짜는 동안에는 진행 문구만 보이고 확정·버리기는 누를 수 없다', () => {
    renderBar({ regenerating: 'FOCUSED' });

    expect(screen.getByText(/강도 ‘꽉 채우기’로 다시 짜는 중…/)).toBeInTheDocument();
    expect(screen.getByText(/같은 기간·같은 대화로 새 초안을 만들어요/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '이대로 확정' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '버리기' })).not.toBeInTheDocument();
  });

  it('다시 짠 뒤에는 바꾼 강도와 「이전 초안으로」를 보이고, 누르면 되돌리기를 부른다', async () => {
    const { onRestorePrevious } = renderBar({ intensity: 'FOCUSED', previous: { intensity: 'HIGH', draft: { proposalId: 77 } } });

    expect(screen.getByRole('combobox', { name: '강도' })).toHaveValue('꽉 채우기');
    expect(screen.getByText(/강도를 ‘꽉 채우기’로 바꿔 다시 짰어요/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '이전 초안으로' }));

    expect(onRestorePrevious).toHaveBeenCalled();
  });

  it('실패 문구는 바 안에 보인다', () => {
    renderBar({ error: '강도를 바꿔 다시 짜지 못했어요. 지금 초안은 그대로예요.' });

    expect(screen.getByRole('alert')).toHaveTextContent('다시 짜지 못했어요');
  });
});
