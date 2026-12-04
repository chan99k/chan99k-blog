import type { NextConfig } from 'next'

/**
 * Next.js 16 설정
 *
 * Turbopack(기본)은 webpack() 훅을 무시하므로 Velite 빌드를 package.json 스크립트로 분리.
 * "build": "velite build --strict && next build" 형태로 순차 실행.
 *
 * output: 'export' — SSG 전용. Cloudflare Pages 정적 배포용 out/ 디렉터리 생성.
 */
const nextConfig: NextConfig = {
  output: 'export',
  // 로컬 서버(127.0.0.1:8788)가 Next dev 를 프록시한다. Next 16 dev 는 localhost 가 아닌 출처의
  // dev 자원 요청을 막아 하이드레이션이 조용히 멈추므로 이 출처를 허용한다(dev 전용 설정)
  allowedDevOrigins: ['127.0.0.1'],
  // 데모 화면 좌하단에 dev 표시가 떠서 아래 바와 겹친다
  devIndicators: false,
}

export default nextConfig
