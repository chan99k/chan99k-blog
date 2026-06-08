import type { NextConfig } from 'next'

/**
 * Next.js 16 설정
 *
 * Turbopack(기본)은 webpack() 훅을 무시하므로 Velite 빌드를 package.json 스크립트로 분리.
 * "build": "velite build && next build" 형태로 순차 실행.
 *
 * output: 'export' — SSG 전용. Cloudflare Pages 정적 배포용 out/ 디렉터리 생성.
 */
const nextConfig: NextConfig = {
  output: 'export',
}

export default nextConfig
