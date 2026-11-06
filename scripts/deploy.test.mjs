import { describe, it, expect } from 'vitest'
import { findDirtyPaths } from './deploy.mjs'

describe('findDirtyPaths', () => {
  it('깨끗한 트리는 비어 있다', () => {
    expect(findDirtyPaths('')).toEqual([])
  })

  it('수정된 콘텐츠를 잡는다', () => {
    expect(findDirtyPaths(' M content/posts/architecture/a.md\n')).toHaveLength(1)
  })

  it('스테이지된 소스를 잡는다', () => {
    expect(findDirtyPaths('M  src/lib/content.ts\n')).toHaveLength(1)
  })

  it('빌드 입력 아래의 미추적 파일을 잡는다', () => {
    expect(findDirtyPaths('?? src/new.ts\n?? content/posts/x/y.md\n')).toHaveLength(2)
  })

  it('워커 변경을 잡는다', () => {
    expect(findDirtyPaths(' M workers/interview/src/index.ts\n')).toHaveLength(1)
  })

  it('이름 변경은 어느 쪽 경로든 빌드 입력이면 잡는다', () => {
    expect(findDirtyPaths('R  docs/a.md -> src/a.md\n')).toHaveLength(1)
    expect(findDirtyPaths('R  src/a.ts -> docs/a.ts\n')).toHaveLength(1)
  })

  it('배포물이 아닌 파일의 변경은 막지 않는다', () => {
    const porcelain = [
      '?? .wayfinder/',
      '?? _workspace/',
      ' M .claude/rules/content.md',
      ' M WRITING.md',
      ' M scripts/deploy.mjs',
    ].join('\n')
    expect(findDirtyPaths(porcelain)).toEqual([])
  })

  it('접두사만 닮은 이름은 잡지 않는다', () => {
    expect(findDirtyPaths('?? srcmap.txt\n?? contents.txt\n')).toEqual([])
  })

  it('패키지 설정 변경을 잡는다', () => {
    expect(findDirtyPaths(' M package.json\n M package-lock.json\n')).toHaveLength(2)
  })
})
