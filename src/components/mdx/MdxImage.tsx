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
        loading="lazy"
        decoding="async"
        // 작은 그림(손 그림 사진, SVG)을 본문 폭까지 늘리지 않는다. 큰 그림은 본문 폭에 맞춰 줄인다
        className="mx-auto block h-auto max-w-full rounded-md border border-[var(--border-subtle)]"
      />
      {resolvedCaption && (
        <figcaption
          className="mt-3 text-center text-[11px] tracking-[0.08em] text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-label)" }}
        >
          {resolvedCaption}
        </figcaption>
      )}
    </figure>
  );
}
