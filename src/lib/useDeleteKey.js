/**
 * 고른 것을 Delete 키로 지우는 단축키. 고른 것이 있을 때만 건다.
 *
 * 글자를 적는 칸(입력·본문 편집)에서 누른 Delete·Backspace는 글자를 지우는 것이라 가로채지 않는다.
 * 체크박스·버튼은 글자 칸이 아니다 — 체크박스를 눌러 고른 직후 Delete가 먹지 않으면 이상하다.
 * Backspace도 받는다: macOS 키보드의 "delete"는 Backspace다. Esc는 고른 것을 푼다.
 */
import { useEffect, useRef } from 'react';

const NON_TEXT_INPUT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);

export function isTextEntry(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') return !NON_TEXT_INPUT.has((el.type || 'text').toLowerCase());
  return false;
}

export default function useDeleteKey({ active, onDelete, onEscape }) {
  const handlers = useRef({ onDelete, onEscape });
  useEffect(() => { handlers.current = { onDelete, onEscape }; });

  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextEntry(e.target)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handlers.current.onDelete?.();
      } else if (e.key === 'Escape') {
        handlers.current.onEscape?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active]);
}
