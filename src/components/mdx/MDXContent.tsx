/**
 * Velite MDX 렌더러
 *
 * Velite의 s.mdx()로 컴파일된 코드를 React 컴포넌트로 변환
 * useMDXComponents()에서 정의한 커스텀 컴포넌트를 병합하여 렌더링
 */

import * as React from 'react'
import * as runtime from 'react/jsx-runtime'
import { useMDXComponents } from '../../../mdx-components'

type MDXContentProps = {
  code: string
  components?: Record<string, React.ComponentType<any>>
}

/**
 * Velite가 생성한 MDX 코드를 실행 가능한 컴포넌트로 변환
 *
 * @param code - Velite의 s.mdx() 출력 (함수 본문 문자열)
 * @returns React 컴포넌트
 */
function useMDXComponent(code: string) {
  return React.useMemo(() => {
    // Velite MDX 출력은 함수 본문 형태
    // react/jsx-runtime을 arguments[0]으로 전달
    const fn = new Function(code)
    return fn(runtime).default
  }, [code])
}

/**
 * MDX 콘텐츠를 렌더링하는 컴포넌트
 *
 * @example
 * ```tsx
 * <MDXContent code={post.code} />
 * ```
 */
export function MDXContent({ code, components }: MDXContentProps) {
  const Component = useMDXComponent(code)
  const mdxComponents = useMDXComponents()

  return <Component components={{ ...mdxComponents, ...components }} />
}
