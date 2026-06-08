import type { NextConfig } from 'next'
import { build } from 'velite'

// Velite 빌드 플러그인 — `next build` 시 콘텐츠 자동 처리
class VeliteWebpackPlugin {
  static started = false

  apply(compiler: any) {
    // 개발 서버 / 프로덕션 빌드 모두 지원
    compiler.hooks.beforeCompile.tapPromise('VeliteWebpackPlugin', async () => {
      if (VeliteWebpackPlugin.started) return
      VeliteWebpackPlugin.started = true
      const dev = compiler.options.mode === 'development'
      await build({ watch: dev, clean: !dev })
    })
  }
}

const nextConfig: NextConfig = {
  webpack: (config) => {
    config.plugins.push(new VeliteWebpackPlugin())
    return config
  },
}

export default nextConfig
