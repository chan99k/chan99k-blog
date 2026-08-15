import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    // 대상: 순수 로직 단위 테스트 (content.ts, metadata.ts) — DOM 불필요
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // 질문 도메인의 SSOT는 워커에 있다. tsconfig paths와 같은 통로를 열어 둔다.
      '@interview-domain': fileURLToPath(
        new URL('./workers/interview/src/domain/interview', import.meta.url),
      ),
    },
  },
})
