/**
 * layout.tsx 가 `<head>` 에 심는 인라인 스크립트. 하이드레이션 전에 테마, 메뉴 패널, 소유자 표시를 정해
 * 첫 페인트부터 그 모양으로 그린다(다크모드 hydration-safe 패턴).
 *
 * 테마의 폴백 순서는 useTheme.ts 의 readStored 와 같아야 한다. localStorage 의 값이 테마가 아니면
 * (비었거나 'sepia' 같은 낡은 값) 쿠키를 보고, 쿠키도 테마가 아니면 system 이다. 순서가 어긋나면
 * 첫 페인트와 하이드레이션 뒤의 테마가 달라 한 번 깜빡인다. 같은지는 themeInitScript.test.ts 가 본다.
 *
 * 문자열로 두는 것은 번들이 아니라 HTML 에 그대로 실려 첫 페인트 전에 돌아야 하기 때문이다.
 */
export const THEME_INIT_SCRIPT = `(function(){
  try {
    var isTheme = function(v) { return v === 'light' || v === 'dark' || v === 'system'; };
    var theme = null;
    try { theme = localStorage.getItem('theme'); } catch (e) {}
    if (!isTheme(theme)) {
      theme = null;
      try { theme = document.cookie.split('; ').find(r => r.startsWith('theme='))?.split('=')[1]; } catch (e) {}
    }
    if (!isTheme(theme)) theme = 'system';
    var root = document.documentElement;
    if (theme === 'system') {
      var dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.setAttribute('data-theme', dark ? 'dark' : 'light');
    } else {
      root.setAttribute('data-theme', theme);
    }
    // 메뉴 패널을 접거나 편 선택. 첫 페인트 전에 심어 두면 CSS 가 그 선택대로 그린다.
    // 하이드레이션 뒤에야 맞추면 패널 폭만큼 본문이 튄다(usePanelOpen.ts)
    // 저장소가 막혀 읽기가 던져도 아래의 소유자 표시와 전환 효과 설정은 이어 간다
    try {
      var panel = localStorage.getItem('shell-panel-open');
      if (panel === '1' || panel === '0') root.setAttribute('data-panel', panel);
    } catch (e) {}
    // 소유자 표시(owner_hint 쿠키). 첫 화면의 레일을 소유자에게는 펴 둔 채로 그린다(LandingRail.tsx)
    try {
      if (document.cookie.split('; ').indexOf('owner_hint=1') !== -1) root.setAttribute('data-owner', '1');
    } catch (e) {}
    setTimeout(function() {
      root.style.setProperty('--theme-transition', 'background 200ms ease, color 200ms ease, border-color 200ms ease');
    }, 100);
  } catch (e) {}
})();`;
