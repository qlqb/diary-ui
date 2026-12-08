/**
 * 앱 CSS에 값으로 적힌 회색을 무채색 단계 변수(--n-*)로 바꾼다.
 *
 *   node scripts/tokenize-colors.mjs          바꿔 쓴다
 *   node scripts/tokenize-colors.mjs --check  남은 곳만 알려 준다(있으면 종료 코드 1)
 *
 * 값은 src/styles/color-tokens.css 한 곳에 있다. 여러 번 돌려도 결과가 같다 — 회색 값을 새로 적은 CSS가
 * 들어오면(다른 브랜치를 합친 뒤 등) 다시 돌리면 된다.
 *
 * 바꾸는 것은 회색뿐이다. 남색(강조)·빨강·초록·주황·보라는 뜻이 정해진 색이라 그대로 둔다.
 * 주석 안의 값은 건드리지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 단계 ← 지금까지 CSS에 적혀 온 회색 값들(Tailwind gray와 그 언저리의 값). */
const STEPS = {
  25: ['#fcfcfd', '#fafbfc', '#fbfbfc', '#fafafa', '#f8f9fb', '#f8f8fb'],
  50: ['#f9fafb', '#f6f7f9', '#f5f6f8', '#f7f6f1'],
  100: ['#f3f4f6', '#f0f2f5', '#f0f0f2', '#f2f4f7', '#f1f3f6', '#f1f2f4', '#eef1f4', '#eceff2', '#eceff3', '#eee'],
  200: ['#e5e7eb', '#e7eaee', '#e3e6ea'],
  300: ['#d1d5db', '#d9d9de', '#cdd3da'],
  400: ['#9ca3af'],
  500: ['#6b7280', '#666', '#5b636d', '#858d97'],
  600: ['#4b5563'],
  700: ['#374151'],
  800: ['#1f2937'],
  900: ['#111827', '#16191d'],
};

const TOKEN = new Map();
for (const [step, list] of Object.entries(STEPS)) {
  for (const hex of list) TOKEN.set(hex, `var(--n-${step})`);
}

const HEX = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS_FILE = path.join('src', 'styles', 'color-tokens.css');

function cssFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

/** 주석 밖의 회색 값만 바꾼다. 바꾼 개수를 같이 돌려준다. */
function tokenize(css) {
  let count = 0;
  const out = css.split(/(\/\*[\s\S]*?\*\/)/).map((part, i) => {
    if (i % 2 === 1) return part; // 주석
    return part.replace(HEX, (hex) => {
      const token = TOKEN.get(hex.toLowerCase());
      if (!token) return hex;
      count += 1;
      return token;
    });
  }).join('');
  return { out, count };
}

const check = process.argv.includes('--check');
let total = 0;
for (const file of cssFiles(path.join(root, 'src'))) {
  const relative = path.relative(root, file);
  if (relative === TOKENS_FILE) continue;
  const css = fs.readFileSync(file, 'utf8');
  const { out, count } = tokenize(css);
  if (!count) continue;
  total += count;
  console.log(`${String(count).padStart(4)}  ${relative}`);
  if (!check) fs.writeFileSync(file, out);
}

if (check) {
  console.log(total ? `값으로 적힌 회색이 ${total}곳 남아 있다. node scripts/tokenize-colors.mjs 로 바꾼다.` : '값으로 적힌 회색이 없다.');
  process.exit(total ? 1 : 0);
}
console.log(total ? `${total}곳을 바꿨다.` : '바꿀 곳이 없다.');
