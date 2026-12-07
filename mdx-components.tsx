import type { ComponentPropsWithoutRef, ElementType } from "react";
import { Callout, MdxImage, Mermaid } from "./src/components/mdx";

type MdxComponentMap = Record<string, ElementType>;

// Anchor: external link 감지 및 처리 (행동 로직)
function Anchor({ href, children, ...props }: ComponentPropsWithoutRef<"a">) {
  const isExternal = href?.startsWith("http");
  return (
    <a
      href={href}
      {...props}
      {...(isExternal && { target: "_blank", rel: "noopener noreferrer" })}
    >
      {children}
    </a>
  );
}

// InlineCode: rehype-pretty-code 산출물 제외 (행동 로직)
// NOTE: 실제로는 CSS :not(pre) > code가 처리하므로 여기서는 패스스루
function InlineCode(props: ComponentPropsWithoutRef<"code">) {
  return <code {...props} />;
}

// Pre: rehypeMermaid(src/lib/mermaid.ts)가 data-mermaid 로 표시한 블록만 브라우저 렌더로 넘긴다
function Pre(props: ComponentPropsWithoutRef<"pre"> & { "data-mermaid"?: string }) {
  const { "data-mermaid": mermaid, children, ...rest } = props;
  if (mermaid !== undefined) return <Mermaid chart={String(children ?? "")} />;
  return <pre {...rest}>{children}</pre>;
}

const components: MdxComponentMap = {
  a: Anchor,
  code: InlineCode,
  img: MdxImage,
  pre: Pre,
  Callout,
};

export function useMDXComponents(): MdxComponentMap {
  return components;
}
