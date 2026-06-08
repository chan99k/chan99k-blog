import type { ImgHTMLAttributes } from "react";

type MdxImageProps = ImgHTMLAttributes<HTMLImageElement> & {
  caption?: string;
};

export default function MdxImage({ alt, caption, ...props }: MdxImageProps) {
  const resolvedCaption = caption ?? alt;

  return (
    <figure className="my-8">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        {...props}
        alt={alt ?? ""}
        className="w-full rounded-md border border-[var(--border-subtle)]"
      />
      {resolvedCaption && (
        <figcaption
          className="mt-3 text-center text-[11px] tracking-[0.08em] text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {resolvedCaption}
        </figcaption>
      )}
    </figure>
  );
}
