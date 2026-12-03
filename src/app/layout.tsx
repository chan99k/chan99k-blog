import type { Metadata } from "next";
import { JetBrains_Mono, IBM_Plex_Sans_KR } from "next/font/google";
import localFont from "next/font/local";
import "../fonts/pretendard-variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import AppShell from "@/components/shell/AppShell";
import { THEME_INIT_SCRIPT } from "@/lib/themeInitScript";

/* --- JetBrains Mono: UI 라벨, 날짜, 분류 표식, 코드, 로고 --- */
/* 제목 글꼴 Pretendard Variable 은 위 CSS(공식 동적 서브셋, 한글 포함)로 self-host 한다 */
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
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

/* --- IBM Plex Sans KR: 한글 폴백 --- */
const ibmPlexSansKR = IBM_Plex_Sans_KR({
  variable: "--font-ibm-plex-kr",
  subsets: ["latin"],
  weight: ["400", "700"],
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
            __html: THEME_INIT_SCRIPT,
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
