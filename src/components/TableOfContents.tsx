'use client'

import { useEffect, useState, type CSSProperties } from 'react'

type TocItem = {
  title: string
  url: string
  items?: TocItem[]
}

type TableOfContentsProps = {
  toc: TocItem[]
}

export default function TableOfContents({ toc }: TableOfContentsProps) {
  const [activeId, setActiveId] = useState<string>('')

  useEffect(() => {
    const headingElements = toc.flatMap((item) => {
      const ids = [item.url.replace('#', '')]
      if (item.items) {
        ids.push(...item.items.map((subItem) => subItem.url.replace('#', '')))
      }
      return ids
    })

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id)
          }
        })
      },
      {
        rootMargin: '-80px 0px -80% 0px',
        threshold: 1.0,
      }
    )

    headingElements.forEach((id) => {
      const element = document.getElementById(id)
      if (element) {
        observer.observe(element)
      }
    })

    return () => {
      observer.disconnect()
    }
  }, [toc])

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    e.preventDefault()
    const id = url.replace('#', '')
    const element = document.getElementById(id)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  if (toc.length === 0) return null

  /** 2줄까지만 보여주고 그 이상은 말줄임표 — 긴 소제목이 TOC를 세로로 길게 밀어내던 문제 */
  const itemClass = (active: boolean) =>
    `block border-l-2 py-1 pl-3 text-[13px] leading-snug transition-colors ${
      active
        ? 'border-[var(--accent)] font-semibold text-[var(--accent)]'
        : 'border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text-secondary)]'
    }`
  const clampStyle: CSSProperties = {
    fontFamily: 'var(--font-body)',
    wordBreak: 'keep-all',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  }

  return (
    <nav aria-label="목차" className="sticky top-24 max-h-[calc(100vh-6rem)] overflow-y-auto">
      <div
        className="mb-4 text-meta font-bold uppercase tracking-label text-[var(--text-muted)]"
        style={{ fontFamily: 'var(--font-label)' }}
      >
        목차
      </div>
      <ul className="space-y-1">
        {toc.map((item) => (
          <li key={item.url}>
            <a
              href={item.url}
              onClick={(e) => handleClick(e, item.url)}
              className={itemClass(activeId === item.url.replace('#', ''))}
              style={clampStyle}
            >
              {item.title}
            </a>
            {item.items && item.items.length > 0 && (
              <ul className="ml-3 space-y-1">
                {item.items.map((subItem) => (
                  <li key={subItem.url}>
                    <a
                      href={subItem.url}
                      onClick={(e) => handleClick(e, subItem.url)}
                      className={itemClass(activeId === subItem.url.replace('#', ''))}
                      style={clampStyle}
                    >
                      {subItem.title}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
