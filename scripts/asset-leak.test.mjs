import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assetRefs, assetRefsOf, findAssetLeaks, hiddenAssets, pruneHiddenAssets } from './asset-leak.mjs'

const post = (status, code, extra = {}) => ({ slug: `p-${status}`, status, code, ...extra })

describe('assetRefs — 항목이 가리키는 이미지 주소', () => {
  it('본문 코드의 /static/ 주소와 커버 이미지의 /images/ 주소를 모은다', () => {
    const item = post('draft', 'e("img",{src:"/static/hand-38d226.png",alt:"손 그림"})', {
      coverImage: '/images/posts/x/cover.png',
    })
    expect([...assetRefs(item)].sort()).toEqual(['/images/posts/x/cover.png', '/static/hand-38d226.png'])
  })
})

describe('assetRefs — 인코딩된 주소', () => {
  it('한글과 공백이 퍼센트 인코딩된 주소를 디스크 이름으로 푼다', () => {
    const item = post('draft', 'src:"/static/%EC%86%90%20%EA%B7%B8%EB%A6%BC-38d226.png"')
    expect([...assetRefs(item)]).toEqual(['/static/손 그림-38d226.png'])
  })

  it('인코딩된 주소와 풀린 주소를 같은 이미지로 본다', () => {
    const refs = hiddenAssets({
      posts: [post('draft', '"/static/%EC%86%90-1.png"'), post('published', '"/static/손-1.png"')],
    })
    expect(refs).toEqual([])
  })
})

describe('hiddenAssets — 숨긴 콘텐츠만 가리키는 이미지', () => {
  it('preview 글은 본문 이미지만 숨기고 커버 이미지(og:image)는 남긴다', () => {
    const refs = hiddenAssets({
      posts: [post('preview', '"/static/body-1.png"', { coverImage: '/images/posts/p/cover.png' })],
    })
    expect(refs).toEqual(['/static/body-1.png'])
  })

  it('draft 와 preview 글의 이미지를 숨긴다', () => {
    const refs = hiddenAssets({
      posts: [post('draft', '"/static/a-1.png"'), post('preview', '"/static/b-2.svg"'), post('published', '"/static/c-3.png"')],
    })
    expect(refs).toEqual(['/static/a-1.png', '/static/b-2.svg'])
  })

  it('공개 글도 가리키는 이미지는 남긴다', () => {
    const refs = hiddenAssets({ posts: [post('draft', '"/static/same-1.png"'), post('published', '"/static/same-1.png"')] })
    expect(refs).toEqual([])
  })

  it('draft 프로젝트의 이미지를 숨기고, 공개 FAQ 가 가리키는 이미지는 남긴다', () => {
    const refs = hiddenAssets({
      projects: [{ slug: 's', draft: true, coverImage: '/images/projects/s.png' }, { slug: 'o', draft: false, coverImage: '/images/projects/o.png' }],
      faqs: [{ status: 'published', answer: '"/images/projects/s.png"' }],
    })
    expect(refs).toEqual([])
  })
})

describe('pruneHiddenAssets — out/ 에서 지우기', () => {
  it('한글 이름 파일도 지운다', () => {
    const out = mkdtempSync(join(tmpdir(), 'asset-leak-'))
    mkdirSync(join(out, 'static'))
    writeFileSync(join(out, 'static', '손 그림-38d226.png'), 'x')
    const refs = assetRefsOf({ posts: [post('draft', '"/static/%EC%86%90%20%EA%B7%B8%EB%A6%BC-38d226.png"')] })
    expect(pruneHiddenAssets(out, refs)).toEqual(['/static/손 그림-38d226.png'])
    expect(findAssetLeaks(out, refs)).toEqual([])
  })

  it('숨긴 이미지와 아무도 가리키지 않는 복사본을 지우고, 공개 글의 이미지는 남긴다', () => {
    const out = mkdtempSync(join(tmpdir(), 'asset-leak-'))
    mkdirSync(join(out, 'static'))
    mkdirSync(join(out, 'images'))
    for (const f of ['static/a-1.png', 'static/c-3.png', 'static/stale-9.png', 'images/d.png', 'images/e.png']) writeFileSync(join(out, f), 'x')
    const refs = assetRefsOf({
      posts: [post('draft', '"/static/a-1.png" "/images/d.png"'), post('published', '"/static/c-3.png" "/images/e.png"')],
    })

    expect(findAssetLeaks(out, refs)).toEqual(['/images/d.png', '/static/a-1.png', '/static/stale-9.png'])
    expect(pruneHiddenAssets(out, refs)).toHaveLength(3)
    expect(existsSync(join(out, 'static', 'c-3.png'))).toBe(true)
    expect(existsSync(join(out, 'images', 'e.png'))).toBe(true)
    expect(findAssetLeaks(out, refs)).toEqual([])
  })
})
