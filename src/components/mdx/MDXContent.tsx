import * as React from 'react'
import * as runtime from 'react/jsx-runtime'
import { useMDXComponents } from '../../../mdx-components'

type MDXContentProps = {
  code: string
  components?: Record<string, React.ComponentType<any>>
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

  return <Component components={{ ...mdxComponents, ...components }} />
}
