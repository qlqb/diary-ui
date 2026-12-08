/**
 * 계획을 만들기 전에 서버가 되물을 때 뜨는 카드.
 *
 * 초안을 만들어 놓고 "이게 맞나요?"라고 묻지 않는다 — 만들어진 계획은 그 자체로 화면의
 * 기준점이 되어, 사용자가 답을 고르기 전에 이미 대답을 유도한다. 그래서 이 카드가 뜰 때는
 * 조각이 하나도 없다.
 *
 * (2026-11-28) 예전에는 이 카드가 답할 때까지 초안 자리를 차지했다. 이제 계획 화면은 「건너뛰기」 답(처음이라는 가정)으로
 * 바로 초안을 만들고, 이 카드는 compact로 초안 위에 한 줄로만 보인다. 다른 답을 고르면 그 답으로 다시 만든다.
 * 같은 질문이 또 오면(자동 건너뛰기가 먹지 않으면) 예전처럼 전체 카드를 띄운다.
 *
 * 「건너뛰기」는 「처음이에요」와 같은 답을 보낸다. 저장할 것이 없는 답이고, 그래야 사슬이
 * 끝난다 — 답을 안 보내면 다음 요청에서 서버가 같은 질문을 다시 던진다.
 */

import { FAMILIARITY_CHOICE, FALLBACK_FAMILIARITY_CHOICE } from '../../lib/planLabels.js';

import { Button } from '@mantine/core';
export default function PlanAskCard({ ask, onAnswer, answering = false, compact = false, onDismiss = null }) {
  if (!ask) return null;

  const send = (label) => {
    if (answering) return;
    onAnswer?.({
      familiarityAnswer: FAMILIARITY_CHOICE[label] ?? FALLBACK_FAMILIARITY_CHOICE,
      familiarityTopicIds: ask.topicIds ?? [],
    });
  };

  if (compact) {
    return (
      <p className="plan-ask plan-ask-compact hint">
        <span className="plan-ask-question">{ask.question}</span>
        {' '}<span className="view-dim">(처음 보는 내용이라고 보고 만들었어요)</span>
        {(ask.options ?? []).filter((o) => FAMILIARITY_CHOICE[o] !== FALLBACK_FAMILIARITY_CHOICE).map((option) => (
          <Button variant="subtle" size="compact-xs" key={option} type="button" disabled={answering}
            onClick={() => send(option)}>
            {option}
          </Button>
        ))}
        {onDismiss && (
          <Button variant="subtle" size="compact-xs" type="button" disabled={answering} onClick={onDismiss}>
            맞아요
          </Button>
        )}
        {answering && <span className="view-dim"> 답을 반영해 다시 만들고 있어요…</span>}
      </p>
    );
  }

  return (
    <section className="plan-ask">
      <p className="plan-ask-question">{ask.question}</p>
      <div className="plan-ask-options">
        {(ask.options ?? []).map((option) => (
          <Button variant="default" size="xs" radius="xl"
            key={option}
            type="button"
            className="chip"
            disabled={answering}
            onClick={() => send(option)}
          >
            {option}
          </Button>
        ))}
        <Button variant="default" size="xs"
          type="button"

          disabled={answering}
          onClick={() => send(null)}
        >
          건너뛰기
        </Button>
      </div>
      {answering && <p className="hint">답을 반영해 다시 만들고 있어요…</p>}
    </section>
  );
}
