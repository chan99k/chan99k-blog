"use client"

import { useEffect, useState } from "react"
import GiscusComponent from "@giscus/react"

type GiscusTheme = "light" | "dark"

export default function Giscus() {
  const [mounted, setMounted] = useState(false)
  const [giscusTheme, setGiscusTheme] = useState<GiscusTheme>("light")

  useEffect(() => {
    const root = document.documentElement
    const currentTheme = root.getAttribute("data-theme") === "dark" ? "dark" : "light"
    // hydration-safe mounted 가드: SSR에서 알 수 없는 테마를 마운트 후 1회 동기화.
    // 의도된 단발성 재렌더 (frontend.md 다크모드 패턴)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGiscusTheme(currentTheme)
    setMounted(true)

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes" && mutation.attributeName === "data-theme") {
          const newTheme = root.getAttribute("data-theme") === "dark" ? "dark" : "light"
          setGiscusTheme(newTheme)
        }
      }
    })

    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme"],
    })

    return () => observer.disconnect()
  }, [])

  if (!mounted) {
    return (
      <section
        className="mt-16 border-t border-[var(--border)] pt-8"
        style={{ minHeight: "200px" }}
      />
    )
  }

  return (
    <section className="mt-16 border-t border-[var(--border)] pt-8">
      <GiscusComponent
        repo="chan99k/chan99k-blog"
        repoId={process.env.NEXT_PUBLIC_GISCUS_REPO_ID ?? ""}
        category="General"
        categoryId={process.env.NEXT_PUBLIC_GISCUS_CATEGORY_ID ?? ""}
        mapping="pathname"
        strict="1"
        reactionsEnabled="1"
        emitMetadata="0"
        inputPosition="top"
        theme={giscusTheme}
        lang="ko"
        loading="lazy"
      />
    </section>
  )
}
