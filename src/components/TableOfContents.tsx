'use client'

import { useEffect, useState } from 'react'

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

  return (
    <nav
      className="hidden lg:block sticky top-24 max-h-[calc(100vh-6rem)] overflow-y-auto"
      style={{ fontFamily: 'var(--font-code)' }}
    >
      <div className="text-meta font-bold uppercase tracking-label text-[var(--text-muted)] mb-4">
        목차
      </div>
      <ul className="space-y-2">
        {toc.map((item) => (
          <li key={item.url}>
            <a
              href={item.url}
              onClick={(e) => handleClick(e, item.url)}
              className={`block text-meta transition-colors ${
                activeId === item.url.replace('#', '')
                  ? 'text-[var(--accent)] font-bold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {item.title}
            </a>
            {item.items && item.items.length > 0 && (
              <ul className="ml-4 mt-2 space-y-2">
                {item.items.map((subItem) => (
                  <li key={subItem.url}>
                    <a
                      href={subItem.url}
                      onClick={(e) => handleClick(e, subItem.url)}
                      className={`block text-meta transition-colors ${
                        activeId === subItem.url.replace('#', '')
                          ? 'text-[var(--accent)] font-bold'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                      }`}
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
