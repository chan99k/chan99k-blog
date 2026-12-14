import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assetRefs, findAssetLeaks, hiddenAssets, pruneHiddenAssets } from './asset-leak.mjs'

const post = (status, code, extra = {}) => ({ slug: `p-${status}`, status, code, ...extra })

describe('assetRefs — 항목이 가리키는 이미지 주소', () => {
  it('본문 코드의 /static/ 주소와 커버 이미지의 /images/ 주소를 모은다', () => {
    const item = post('draft', 'e("img",{src:"/static/hand-38d226.png",alt:"손 그림"})', {
      coverImage: '/images/posts/x/cover.png',
    })
    expect([...assetRefs(item)].sort()).toEqual(['/images/posts/x/cover.png', '/static/hand-38d226.png'])
  })
})

describe('hiddenAssets — 숨긴 콘텐츠만 가리키는 이미지', () => {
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
  it('숨긴 이미지만 지우고, 지운 뒤에는 누출이 없다', () => {
    const out = mkdtempSync(join(tmpdir(), 'asset-leak-'))
    mkdirSync(join(out, 'static'))
    writeFileSync(join(out, 'static', 'a-1.png'), 'x')
    writeFileSync(join(out, 'static', 'c-3.png'), 'x')
    const refs = ['/static/a-1.png', '/static/missing-9.png']

    expect(findAssetLeaks(out, refs)).toEqual(['/static/a-1.png'])
    expect(pruneHiddenAssets(out, refs)).toEqual(['/static/a-1.png'])
    expect(existsSync(join(out, 'static', 'a-1.png'))).toBe(false)
    expect(existsSync(join(out, 'static', 'c-3.png'))).toBe(true)
    expect(findAssetLeaks(out, refs)).toEqual([])
  })
})
