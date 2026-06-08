import type { ComponentPropsWithoutRef, ElementType } from "react";
import { Callout, MdxImage } from "./src/components/mdx";

type MdxComponentMap = Record<string, ElementType>;

function Heading2(props: ComponentPropsWithoutRef<"h2">) {
  return (
    <h2
      {...props}
      className="mb-4 mt-12 text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
      style={{ fontFamily: "var(--font-heading)" }}
    />
  );
}

function Heading3(props: ComponentPropsWithoutRef<"h3">) {
  return (
    <h3
      {...props}
      className="mb-3 mt-8 text-[1.125rem] font-bold leading-tight text-[var(--text-primary)]"
      style={{ fontFamily: "var(--font-heading)" }}
    />
  );
}

function Paragraph(props: ComponentPropsWithoutRef<"p">) {
  return (
    <p
      {...props}
      className="my-5 text-body leading-relaxed text-[var(--text-primary)]"
    />
  );
}

function Anchor({ href, children, ...props }: ComponentPropsWithoutRef<"a">) {
  const isExternal = href?.startsWith("http");
  return (
    <a
      href={href}
      {...props}
      className="text-[var(--accent)] underline decoration-[var(--border)] underline-offset-4 transition-colors hover:text-[var(--text-primary)]"
      {...(isExternal && { target: "_blank", rel: "noopener noreferrer" })}
    >
      {children}
    </a>
  );
}

function Blockquote(props: ComponentPropsWithoutRef<"blockquote">) {
  return (
    <blockquote
      {...props}
      className="my-6 border-l-2 border-[var(--accent)] bg-[var(--bg-subtle)] px-5 py-3 text-[var(--text-secondary)]"
    />
  );
}

function Pre(props: ComponentPropsWithoutRef<"pre">) {
  return (
    <pre
      {...props}
      className="my-6 overflow-x-auto rounded-md border border-[var(--border)] bg-[var(--color-code-bg)] p-4 text-code leading-relaxed text-[var(--color-code-text)]"
    />
  );
}

function InlineCode(props: ComponentPropsWithoutRef<"code">) {
  return (
    <code
      {...props}
      className="rounded-sm bg-[var(--bg-subtle)] px-1.5 py-0.5 text-code text-[var(--accent)]"
      style={{ fontFamily: "var(--font-code)" }}
    />
  );
}

const components: MdxComponentMap = {
  h2: Heading2,
  h3: Heading3,
  p: Paragraph,
  a: Anchor,
  blockquote: Blockquote,
  pre: Pre,
  code: InlineCode,
  img: MdxImage,
  Callout,
};

export function useMDXComponents(): MdxComponentMap {
  return components;
}
