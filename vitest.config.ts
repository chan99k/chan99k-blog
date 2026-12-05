import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    // 대상: 순수 로직 단위 테스트 (content.ts, metadata.ts) — DOM 불필요
    environment: 'node',
    // workers/interview/local/**은 Node 전용 어댑터다 — workers 풀에는 node:child_process가
    // 없어 그쪽 vitest로는 돌 수 없다. 순수 렌더링·파싱 테스트라 여기가 맞는 자리다.
    include: [
      'src/**/*.test.ts',
      'scripts/**/*.test.mjs',
      'workers/interview/local/**/*.test.ts',
      // 워커 발급 스크립트는 Node 에서 자식 프로세스로 돌려 본다(workerd 에는 node:child_process 가 없다)
      'workers/interview/scripts/**/*.test.mjs',
    ],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // 질문 도메인의 SSOT는 워커에 있다. tsconfig paths와 같은 통로를 열어 둔다.
      '@interview-domain': fileURLToPath(
        new URL('./workers/interview/src/domain', import.meta.url),
      ),
    },
  },
})
