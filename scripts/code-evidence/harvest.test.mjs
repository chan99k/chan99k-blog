// 수집 스크립트의 순수한 부분(설정 읽기, 파일 이름) 테스트. 네트워크를 부르는 main 은 돌리지 않는다.
import { describe, expect, it } from 'vitest'
import { parseRepoUrl, readCodeEvidence, snapshotFileName } from './harvest.mjs'

describe('수집 설정 (설계 3.4)', () => {
  it('GitHub 저장소 주소만 받는다', () => {
    expect(parseRepoUrl('https://github.com/acme/shop_BE')).toBe('acme/shop_BE')
    expect(parseRepoUrl('https://github.com/acme/shop.git')).toBe('acme/shop')
    expect(parseRepoUrl('https://github.com/acme/shop/')).toBe('acme/shop')
    expect(parseRepoUrl('https://gitlab.com/acme/shop')).toBeNull()
    expect(parseRepoUrl('https://github.com/acme/shop/pull/1')).toBeNull()
  })

  it('스냅샷 파일은 저장소마다 따로 둔다', () => {
    expect(snapshotFileName('acme/shop')).toBe('acme--shop.snapshot.json')
  })

  it('frontmatter 의 codeEvidence 를 읽는다', () => {
    const source = [
      '---',
      'title: "Shop"',
      'draft: false',
      'codeEvidence:',
      '  repos:',
      '    - https://github.com/acme/shop_BE',
      '    - https://github.com/acme/shop_FE',
      '  exclude: ["shop_BE#12"]',
      '---',
      '',
      '본문',
    ].join('\n')
    expect(readCodeEvidence(source)).toEqual({ draft: false, repos: ['acme/shop_BE', 'acme/shop_FE'], exclude: ['shop_BE#12'] })
  })

  it('codeEvidence 가 없으면 빈 목록, draft 가 없으면 draft 로 본다', () => {
    expect(readCodeEvidence('---\ntitle: x\n---\n')).toEqual({ draft: true, repos: [], exclude: [] })
  })

  it('틀린 저장소 주소와 틀린 제외 목록은 조용히 빼지 않고 던진다', () => {
    expect(() => readCodeEvidence('---\ncodeEvidence:\n  repos: ["acme/shop"]\n---\n')).toThrow(/GitHub 저장소 주소/)
    expect(() => readCodeEvidence('---\ncodeEvidence:\n  exclude: [12]\n---\n')).toThrow(/exclude/)
  })
})
