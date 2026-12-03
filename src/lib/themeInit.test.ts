import { describe, expect, it } from 'vitest'
import { RESOLVE_THEME_SOURCE } from './themeInit'

/** 인라인 스크립트와 같은 문자열을 가짜 저장소로 실행한다 */
function resolve(local: string | null | 'throws', cookie: string | 'throws'): string {
  const localStorage = {
    getItem: () => {
      if (local === 'throws') throw new Error('SecurityError')
      return local
    },
  }
  const document = {
    get cookie() {
      if (cookie === 'throws') throw new Error('SecurityError')
      return cookie
    },
  }
  return new Function('localStorage', 'document', `${RESOLVE_THEME_SOURCE}; return resolveTheme();`)(localStorage, document)
}

describe('인라인 스크립트의 테마 읽기', () => {
  it('localStorage 가 테마이면 그것을 쓴다', () => {
    expect(resolve('dark', 'theme=light')).toBe('dark')
    expect(resolve('system', 'theme=dark')).toBe('system')
  })

  it('localStorage 가 테마가 아니고 쿠키가 테마이면 쿠키를 쓴다(sepia + 쿠키 dark)', () => {
    expect(resolve('sepia', 'a=1; theme=dark')).toBe('dark')
  })

  it('localStorage 가 비었으면 쿠키를 쓴다', () => {
    expect(resolve(null, 'theme=light')).toBe('light')
  })

  it('둘 다 테마가 아니면 system 이다', () => {
    expect(resolve('sepia', 'theme=blue')).toBe('system')
    expect(resolve(null, '')).toBe('system')
  })

  it('저장소가 막혀도 던지지 않고 다음 순서로 간다', () => {
    expect(resolve('throws', 'theme=dark')).toBe('dark')
    expect(resolve('throws', 'throws')).toBe('system')
  })

  it('쿠키 이름이 theme 로 끝나는 다른 쿠키는 테마가 아니다', () => {
    expect(resolve(null, 'xtheme=dark')).toBe('system')
  })
})
