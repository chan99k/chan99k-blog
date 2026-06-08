export default function Home() {
  return (
    <div
      style={{
        maxWidth: "var(--width-content)",
        margin: "0 auto",
        padding: "48px 24px",
      }}
    >
      <h1
        style={{
          fontFamily: "var(--font-heading)",
          fontSize: "2.25rem",
          fontWeight: 700,
          letterSpacing: "-0.03em",
          lineHeight: 1.2,
          color: "var(--text-primary)",
        }}
      >
        Welcome
      </h1>
      <p
        style={{
          marginTop: "16px",
          fontFamily: "var(--font-body)",
          fontSize: "1rem",
          lineHeight: 1.75,
          color: "var(--text-secondary)",
        }}
      >
        백엔드 개발자 chan99k의 기술 블로그입니다.
      </p>
    </div>
  );
}
