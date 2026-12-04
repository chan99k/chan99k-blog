import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts

// velite 0.3.1 은 config 의 strict: true 를 무시한다(cli.js 가 strict 기본값을 false 로 넘겨 `??` 가
// config 값까지 못 내려간다). 스키마 오류가 있는 문서가 출력에서 조용히 빠지고 exit 0 으로 끝나는 것을
// 막는 길은 CLI 의 --strict 뿐이다. velite 를 올릴 때 config 의 strict 가 먹히는지 다시 확인한다.
// 타입 오류와 범위 오류(info)를 모두 exit 1 로 막는 것은 손으로 확인했다.
describe('velite --strict', () => {
  it.each(['build', 'velite'])('npm run %s 는 velite build --strict 를 부른다', (name) => {
    expect(scripts[name]).toMatch(/\bvelite build --strict\b/)
  })
})
