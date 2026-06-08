import type { Metadata } from "next";
import { JetBrains_Mono, IBM_Plex_Sans_KR } from "next/font/google";
import "@fontsource/pretendard/400.css";
import "@fontsource/pretendard/500.css";
import "./globals.css";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";

/* --- JetBrains Mono: 헤딩, UI, 코드, 로고 --- */
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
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
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${jetbrainsMono.variable} ${ibmPlexSansKR.variable}`}
    >
      <head>
        {/* FOUC 방지 — 페인트 전 data-theme 속성 설정 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
              try {
                var theme = localStorage.getItem('theme') ||
                            document.cookie.split('; ').find(r => r.startsWith('theme='))?.split('=')[1] ||
                            'system';
                var root = document.documentElement;
                if (theme === 'system') {
                  var dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                  root.setAttribute('data-theme', dark ? 'dark' : 'light');
                } else {
                  root.setAttribute('data-theme', theme);
                }
                // 부드러운 전환 활성화 (초기 로드 후)
                setTimeout(function() {
                  root.style.setProperty('--theme-transition', 'background 200ms ease, color 200ms ease, border-color 200ms ease');
                }, 100);
              } catch (e) {}
            })();`,
          }}
        />
      </head>
      <body>
        <Nav />
        <main style={{ flex: 1 }}>{children}</main>
        <Footer />
      </body>
    </html>
  );
}
