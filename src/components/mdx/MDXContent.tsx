import * as React from 'react'
import * as runtime from 'react/jsx-runtime'
import { useMDXComponents } from '../../../mdx-components'

type MDXContentProps = {
  code: string
  components?: Record<string, React.ElementType>
}

function useMDXComponent(code: string) {
  return React.useMemo(() => {
    const fn = new Function(code)
    return fn(runtime).default
  }, [code])
}

export function MDXContent({ code, components }: MDXContentProps) {
  const Component = useMDXComponent(code)
  const mdxComponents = useMDXComponents()

  // Velite 표준 패턴: 컴파일된 MDX 코드 문자열을 런타임에 컴포넌트로 평가.
  // code가 바뀌지 않는 한 useMemo로 동일 참조가 유지되므로 재마운트 문제 없음
  // eslint-disable-next-line react-hooks/static-components
  return <Component components={{ ...mdxComponents, ...components }} />
}
