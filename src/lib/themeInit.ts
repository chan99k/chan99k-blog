/**
 * 첫 페인트 전에 도는 인라인 스크립트(app/layout.tsx)의 테마 읽기. useTheme.ts 의 readStored 와 같은 순서여야 한다:
 * localStorage 의 값이 테마(light, dark, system)이면 그것, 아니면 쿠키가 테마이면 그것, 아니면 system.
 * 저장된 값이 테마가 아니라고 곧장 system 으로 가면 쿠키를 보는 훅과 어긋나, 하이드레이션 뒤에 테마가 한 번 바뀐다.
 *
 * 문자열로 두는 까닭은 이 코드가 번들이 아니라 HTML 에 그대로 실려 돌기 때문이다(ES5 로 쓴다).
 * 테스트가 같은 문자열을 실행해 본다.
 */
export const RESOLVE_THEME_SOURCE = `function resolveTheme() {
  function valid(v) { return v === 'light' || v === 'dark' || v === 'system'; }
  var theme = null;
  try { theme = localStorage.getItem('theme'); } catch (e) {}
  if (valid(theme)) return theme;
  try { theme = document.cookie.split('; ').find(function (r) { return r.indexOf('theme=') === 0; }); theme = theme && theme.split('=')[1]; } catch (e) {}
  return valid(theme) ? theme : 'system';
}`
