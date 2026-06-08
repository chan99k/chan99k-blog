type MdxImageProps = {
  src?: string;
  alt?: string;
  width?: number | string;
  height?: number | string;
  caption?: string;
};

export default function MdxImage({ src, alt, width, height, caption }: MdxImageProps) {
  const resolvedCaption = caption ?? alt;

  return (
    <figure className="my-8">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt ?? ""}
        width={width}
        height={height}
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
