import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findRouteLeaks } from './route-leak.mjs'
import { prunePlaceholder, PLACEHOLDER } from './prune-placeholder.mjs'

const draft = { slug: 'api-design', permalink: '/blog/api-design' }

describe('findRouteLeaks — draft 주소의 산출물', () => {
  it('draft slug의 html, txt, RSC 조각 디렉터리를 모두 누출로 센다', () => {
    const paths = [
      'blog/api-design.html',
      'blog/api-design.txt',
      'blog/api-design',
      'blog/api-design/__next._tree.txt',
    ]
    expect(findRouteLeaks(paths, [draft], [], PLACEHOLDER)).toHaveLength(4)
  })

  it('이름이 앞부분만 같은 다른 주소는 누출로 세지 않는다', () => {
    const paths = ['blog/api-design-patterns.html', 'blog/api-designer', 'blog.html', 'blog/__next.blog.txt']
    expect(findRouteLeaks(paths, [draft], [], PLACEHOLDER)).toEqual([])
  })

  it('draft 프로젝트도 permalink 기준으로 잡는다', () => {
    const project = { slug: 'secret', permalink: '/projects/secret' }
    expect(findRouteLeaks(['projects/secret.html'], [project], [], PLACEHOLDER)).toHaveLength(1)
  })

  it('draft에만 달린 태그 페이지를 잡는다 (인코딩된 파일 이름 포함)', () => {
    const paths = ['blog/tag/한글태그.html', `blog/tag/${encodeURIComponent('한글태그')}.txt`, 'blog/tag/cs.html']
    expect(findRouteLeaks(paths, [], ['한글태그'], PLACEHOLDER)).toHaveLength(2)
  })

  it('자리표시 산출물이 남아 있으면 누출로 센다', () => {
    const paths = ['blog/_none.html', 'blog/tag/_none/__next.txt', 'projects/_none.txt']
    expect(findRouteLeaks(paths, [], [], PLACEHOLDER)).toHaveLength(3)
  })

  it('산출물이 깨끗하면 비어 있다', () => {
    expect(findRouteLeaks(['blog.html', 'blog/published.html', '404.html'], [draft], ['x'], PLACEHOLDER)).toEqual([])
  })
})

describe('prunePlaceholder', () => {
  it('자리표시 파일과 디렉터리만 지우고 다른 산출물은 남긴다', () => {
    const out = mkdtempSync(join(tmpdir(), 'prune-'))
    mkdirSync(join(out, 'blog', '_none'), { recursive: true })
    mkdirSync(join(out, 'blog', 'tag'), { recursive: true })
    mkdirSync(join(out, 'projects'), { recursive: true })
    writeFileSync(join(out, 'blog', '_none.html'), '')
    writeFileSync(join(out, 'blog', '_none.txt'), '')
    writeFileSync(join(out, 'blog', '_none', '__next.txt'), '')
    writeFileSync(join(out, 'blog', 'tag', '_none.html'), '')
    writeFileSync(join(out, 'blog', 'real.html'), '')
    writeFileSync(join(out, 'projects', '_none.html'), '')
    writeFileSync(join(out, 'projects', 'giftify.html'), '')

    const removed = prunePlaceholder(out)

    expect(removed).toHaveLength(5)
    expect(existsSync(join(out, 'blog', '_none.html'))).toBe(false)
    expect(existsSync(join(out, 'blog', '_none'))).toBe(false)
    expect(existsSync(join(out, 'blog', 'tag', '_none.html'))).toBe(false)
    expect(existsSync(join(out, 'blog', 'real.html'))).toBe(true)
    expect(existsSync(join(out, 'projects', 'giftify.html'))).toBe(true)
  })

  it('out/이 비어 있어도 실패하지 않는다', () => {
    expect(prunePlaceholder(mkdtempSync(join(tmpdir(), 'prune-')))).toEqual([])
  })
})

describe('자리표시 값 동기화', () => {
  it('content.ts의 EMPTY_ROUTE_PLACEHOLDER와 prune-placeholder.mjs의 PLACEHOLDER가 같다 (다르면 자리표시 페이지가 산출물에 남는다)', () => {
    const src = readFileSync(new URL('../src/lib/content.ts', import.meta.url), 'utf8')
    const m = src.match(/export const EMPTY_ROUTE_PLACEHOLDER = '([^']+)'/)
    expect(m?.[1]).toBe(PLACEHOLDER)
  })
})
