import type { ComponentPropsWithoutRef, ElementType } from "react";
import { Callout, MdxImage } from "./src/components/mdx";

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

const components: MdxComponentMap = {
  a: Anchor,
  code: InlineCode,
  img: MdxImage,
  Callout,
};

export function useMDXComponents(): MdxComponentMap {
  return components;
}
