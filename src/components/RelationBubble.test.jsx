/**
 * 관계 말풍선(설계 23번 3단계, 2026-12-08) — 블록 아래에 붙는 모양 B.
 *
 * 사실 한 줄 → (기다리는 중) → AI가 고른 자리와 [옮기기], 빈 곳이 없으면 그 사실만. 바깥을 누르거나 Esc면 접힌다.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import RelationBubble from './RelationBubble.jsx';

const late = { code: 'LATE', kind: 'BEFORE', name: '자료구조 시험', message: '자료구조 시험(12/8 화 14:00) 뒤예요', key: '11@2026-12-08T14:00' };

function renderBubble(entry, handlers = {}) {
  const props = { onAccept: vi.fn(), onKeep: vi.fn(), onAsk: vi.fn(), onFold: vi.fn(), ...handlers };
  render(
    <div>
      <button type="button">바깥</button>
      <RelationBubble title="자료구조 1차 훑기" entry={entry} style={{ top: 10 }} flip={{}} {...props} />
    </div>,
  );
  return props;
}

describe('관계 말풍선', () => {
  it('찾는 동안은 사실과 기다리는 줄, 그대로 두기·AI에게 묻기만 있다', () => {
    renderBubble({ issues: [late], status: 'asking', kept: false });

    expect(screen.getByRole('status').textContent).toBe('자료구조 시험(12/8 화 14:00) 뒤예요.');
    expect(screen.getByText(/다른 자리를 찾는 중/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '옮기기' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '그대로 두기' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI에게 더 물어보기/ })).toBeInTheDocument();
  });

  it('AI가 고른 자리가 오면 그 문장과 [옮기기]가 붙고, 누르면 부른다', () => {
    const props = renderBubble({
      issues: [late], status: 'suggested', kept: false, sentence: '시험 전 빈 곳: 12/8 화 09:00~10:00(원래 자리). 여기로 옮길까요?',
    });

    expect(screen.getByText('시험 전 빈 곳: 12/8 화 09:00~10:00(원래 자리). 여기로 옮길까요?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '옮기기' }));
    fireEvent.click(screen.getByRole('button', { name: '그대로 두기' }));
    fireEvent.click(screen.getByRole('button', { name: /AI에게 더 물어보기/ }));
    expect(props.onAccept).toHaveBeenCalledTimes(1);
    expect(props.onKeep).toHaveBeenCalledTimes(1);
    expect(props.onAsk).toHaveBeenCalledTimes(1);
  });

  it('빈 곳이 없으면 서버 문장만, 실패면 직접 고르라고 한다', () => {
    renderBubble({ issues: [late], status: 'noRoom', kept: false, sentence: '지금부터 … 빈 곳이 없어요. 하루 09:00~24:00 안에서 찾았어요.' });
    expect(screen.getByText('지금부터 … 빈 곳이 없어요. 하루 09:00~24:00 안에서 찾았어요.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '옮기기' })).not.toBeInTheDocument();
  });

  it('알고 둔 관계는 그렇다고만 적고 그대로 두기 버튼이 없다', () => {
    renderBubble({ issues: [{ ...late, acknowledged: true }], status: null, kept: true });

    expect(screen.getByText(/그대로 두기로 했어요/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '그대로 두기' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI에게 더 물어보기/ })).toBeInTheDocument();
  });

  it('바깥을 누르면 접히고, Esc와 ×는 초점을 표시로 돌리게 접는다. 말풍선 안을 누르면 접히지 않는다', () => {
    const props = renderBubble({ issues: [late], status: 'failed', kept: false });
    expect(screen.getByText(/다른 자리를 찾지 못했어요/)).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByText(/다른 자리를 찾지 못했어요/));
    expect(props.onFold).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByRole('button', { name: '바깥' }));
    expect(props.onFold).toHaveBeenLastCalledWith();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onFold).toHaveBeenLastCalledWith({ restoreFocus: true });

    fireEvent.click(screen.getByRole('button', { name: '접기' }));
    expect(props.onFold).toHaveBeenLastCalledWith({ restoreFocus: true });
  });
});
