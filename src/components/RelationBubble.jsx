import { useEffect, useRef } from 'react';
import { AlertTriangle, Loader2, Sparkles, X } from 'lucide-react';
import { factLine } from '../lib/relationBubble.js';
import '../styles/relation-bubble.css';

/**
 * 관계 말풍선(설계 23번 3단계, 2026-12-08). 사람이 옮긴 자리가 관계("자료구조 시험 전")를 어기면 그 블록 아래에 붙는다.
 * 시안(relation-bubble-sandbox)에서 고른 모양 B다.
 *
 * 옮기기는 이미 끝났다 — 막지 않는다(2단계와 같다). 말풍선은 사실 한 줄로 시작하고, 몇 초 뒤 같은 말풍선에 AI가 고른 다른 자리가
 * 붙는다. 빈 곳이 없으면 서버가 AI를 부르지 않고 그 사실만 적는다. 바깥을 누르거나 Esc면 접힌다(블록에 표시만 남는다).
 *
 * @param entry { issues, status: 'asking'|'suggested'|'noRoom'|'failed'|null, sentence, kept }
 * @param flip 오른쪽 끝 칸이면 왼쪽으로 편다 · 아래가 모자라면 위로 편다 — { left, up }
 */
export default function RelationBubble({
  title, entry, flip = {}, style, onAccept, onKeep, onAsk, onFold, busy = false,
}) {
  const ref = useRef(null);
  const foldRef = useRef(onFold);
  useEffect(() => { foldRef.current = onFold; });

  /* 바깥 누르기·Esc → 접기. 블록의 표시(.rel-mark)를 누른 것은 표시 쪽이 처리한다(다시 열기). */
  useEffect(() => {
    const onDown = (event) => {
      if (ref.current?.contains(event.target) || event.target.closest?.('.rel-mark')) return;
      foldRef.current?.();
    };
    const onKey = (event) => { if (event.key === 'Escape') foldRef.current?.({ restoreFocus: true }); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  /* 열리면, 또 AI 줄이 붙어 길어지면 격자 안에서 다 보이게 한다(17시 블록 아래 말풍선은 첫 화면 밖일 수 있다). */
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [entry?.status, entry?.kept]);

  if (!entry) return null;
  const fact = factLine(entry.issues);
  const cls = `rel-bubble is-below${flip.left ? ' is-left' : ''}${flip.up ? ' is-up' : ''}`;
  return (
    <div ref={ref} className={cls} style={style} role="group" aria-label={`${title} — 관계 안내`}
      onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      <button type="button" className="rel-bubble-fold" aria-label="접기" title="접기 — 블록에 표시만 남겨요"
        onClick={() => onFold?.({ restoreFocus: true })}>
        <X size={13} />
      </button>
      {/* 끌어 놓은 뒤 저절로 열리므로 초점을 옮기지 않고 읽어 주게만 한다. */}
      <p className="rel-bubble-fact" role="status">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>{fact}</span>
      </p>
      {entry.kept ? (
        <p className="rel-bubble-ai is-note">그대로 두기로 했어요. 같은 관계로는 다시 알리지 않아요.</p>
      ) : (
        <>
          {entry.status === 'asking' && (
            <p className="rel-bubble-ai is-waiting" aria-live="polite">
              <Loader2 size={13} className="rel-spin" aria-hidden="true" /> 다른 자리를 찾는 중…
            </p>
          )}
          {entry.status === 'suggested' && (
            <p className="rel-bubble-ai" aria-live="polite">
              <Sparkles size={13} aria-hidden="true" /> <span>{entry.sentence}</span>
            </p>
          )}
          {entry.status === 'noRoom' && (
            <p className="rel-bubble-ai is-none" aria-live="polite"><span>{entry.sentence}</span></p>
          )}
          {entry.status === 'failed' && (
            <p className="rel-bubble-ai is-none">다른 자리를 찾지 못했어요. 그대로 두거나 AI에게 물어보세요.</p>
          )}
        </>
      )}
      <div className="rel-bubble-actions">
        {!entry.kept && entry.status === 'suggested' && (
          <button type="button" className="is-primary" disabled={busy} onClick={onAccept}>옮기기</button>
        )}
        {!entry.kept && (
          <button type="button" disabled={busy} onClick={onKeep}
            title="이 자리 그대로 둬요. 같은 관계로는 다시 알리지 않아요">
            그대로 두기
          </button>
        )}
        <button type="button" className="is-quiet" onClick={onAsk} title="입력창에 적기만 해요 — 보내는 건 직접">
          <Sparkles size={12} aria-hidden="true" /> AI에게 더 물어보기
        </button>
      </div>
    </div>
  );
}
