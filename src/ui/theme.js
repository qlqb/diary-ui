/**
 * Mantine 테마. 기본 테마 그대로이고(비교 샌드박스 design-direction B안), 글꼴만 기존 화면의 것을 쓴다 —
 * 한글이 섞인 본문에서 글꼴이 바뀌면 줄 높이가 달라져 기존 배치가 흔들린다.
 *
 * 부품 기본값: 배지는 기존 칩 자리(문장 안·행 끝)에 들어가므로 옅은 색·작은 크기로 두고, 영문 대문자 변환을 끈다
 * ("AI 세분화" 같은 혼용 문구가 바뀌지 않게).
 */
import { Badge, createTheme } from '@mantine/core';

/*
 * 강조색. 로고 바탕의 남색(#4f46e5)이 6번 단계(버튼·선택 표시의 기본 단계)에 오는 10단계다.
 * 기존 CSS의 --ws-accent* 도 이 팔레트에 묶여 있다(styles/mantine-tokens.css).
 */
const brand = ['#eef0fe', '#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1', '#4f46e5', '#4338ca', '#3730a3', '#312e81'];

/*
 * 무채색. Mantine 기본 회색 대신 옅은 남보라가 도는 10단계다(색감 시안 "U 흰 종이"). 단계마다 밝기는 기본 회색과 같다.
 * 버튼·배지·입력칸의 회색(color="gray", 테두리, 흐린 글자)이 이 표를 쓴다. 기존 CSS 쪽의 같은 결은 styles/color-tokens.css(--n-*)에 있다.
 */
const gray = ['#f8f8fd', '#f1f1fe', '#e8e8fe', '#dbdcf8', '#cdcee7', '#acafce', '#8186a9', '#484e6d', '#333852', '#1f2335'];

export const theme = createTheme({
  colors: { brand, gray },
  // 본문 글자색. 순검정 대신 무채색 단계의 가장 짙은 값(--n-900)과 같은 남빛 검정.
  black: '#171b29',
  primaryColor: 'brand',
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  components: {
    Badge: Badge.extend({ defaultProps: { variant: 'light', radius: 'sm', size: 'md', tt: 'none' } }),
  },
});
