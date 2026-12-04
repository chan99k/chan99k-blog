import type { Metadata } from "next";
import localFont from "next/font/local";
import "../fonts/pretendard-variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import AppShell from "@/components/shell/AppShell";
import { RESOLVE_THEME_SOURCE } from "@/lib/themeInit";

/* --- JetBrains Mono: UI 라벨, 날짜, 분류 표식, 코드, 로고 --- */
/* 제목 글꼴 Pretendard Variable 은 위 CSS(공식 동적 서브셋, 한글 포함)로 self-host 한다 */
const jetbrainsMono = localFont({
  src: [
    /* 가변 글꼴 한 파일이 400~700 을 모두 맡는다 */
    { path: "../fonts/jetbrains-mono/jetbrains-mono-latin-wght-normal.woff2", weight: "400 700", style: "normal" },
    /* 이탤릭은 모바일 로고의 's (400) 한 곳에서만 쓴다 */
    { path: "../fonts/jetbrains-mono/jetbrains-mono-latin-400-italic.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

/* --- Pretendard: 본문 (Latin subset) --- */
const pretendard = localFont({
  src: [
    { path: "../fonts/pretendard-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/pretendard-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-pretendard",
  display: "swap",
});

/* --- IBM Plex Sans KR: 한글 폴백 (이전 설정과 같은 latin 서브셋만 self-host) --- */
const ibmPlexSansKR = localFont({
  src: [
    { path: "../fonts/ibm-plex-sans-kr/ibm-plex-sans-kr-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/ibm-plex-sans-kr/ibm-plex-sans-kr-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-ibm-plex-kr",
  display: "swap",
});

export const metadata: Metadata = {
  title: "chan99k's",
  description: "백엔드 개발자 chan99k의 기술 블로그",
  alternates: {
    types: {
      "application/rss+xml": [{ url: "/feed.xml", title: "chan99k's RSS Feed" }],
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${jetbrainsMono.variable} ${pretendard.variable} ${ibmPlexSansKR.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
              try {
                ${RESOLVE_THEME_SOURCE}
                var theme = resolveTheme();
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
            })();`,
          }}
        />
      </head>
      <body>
        {/* AppShell이 레일, 메뉴 패널, 채팅바를 조립한다. 면접 화면(/interview)이
            flex-1로 풀 높이를 차지해야 하는 계약은 AppShell 내부 main에서 잇는다. */}
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
