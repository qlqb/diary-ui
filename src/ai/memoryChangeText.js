/**
 * 상담 카드의 "바뀐 기억" 한 줄 글(설계 22번 §12). 화면 부품과 떼어 둔다(빠른 새로고침은 부품만 내보내는 파일에서 된다).
 */

/** 따옴표로 감싼 말 뒤의 조사. 마지막 글자에 받침이 있으면 withFinal, 없으면 withoutFinal(한글이 아니면 둘 다 적는다). */
function josa(text, withFinal, withoutFinal) {
  const last = String(text ?? '').trim().slice(-1);
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? withoutFinal : withFinal;
  return `${withFinal}(${withoutFinal})`;
}

/** 바뀐 기억 한 줄의 글. */
export function changeText(change) {
  const oldText = change?.oldText ?? '';
  const newText = change?.newText ?? '';
  const scope = change?.newScopeLabel ? ` · ${change.newScopeLabel}` : '';
  switch (change?.kind) {
    case 'REPLACED':
      return `'${oldText}' → '${newText}'${scope}`;
    case 'KEPT_BOTH':
      return `'${oldText}'${josa(oldText, '은', '는')} 그대로 두고 '${newText}'${josa(newText, '을', '를')} 더했어요${scope}`;
    case 'ARCHIVED':
      return `'${oldText}'${josa(oldText, '을', '를')} 거뒀어요${change?.quote ? ` (말씀: "${change.quote}")` : ''}`;
    default:
      return null;
  }
}
