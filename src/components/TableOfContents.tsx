'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'

type TocItem = {
  title: string
  url: string
  items?: TocItem[]
}

type TableOfContentsProps = {
  toc: TocItem[]
  /** 항목을 눌러 이동한 뒤 부른다. 폰의 메뉴 시트가 스스로 닫히는 데 쓴다 */
  onNavigate?: () => void
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * 목차. 메뉴 패널 안에 놓인다. 읽는 섹션을 강조하고, 그 항목이 패널 안에서 보이도록
 * 따라 움직인다(C9K-407 결정 12).
 */
export default function TableOfContents({ toc, onNavigate }: TableOfContentsProps) {
  const [activeId, setActiveId] = useState<string>('')
  const navRef = useRef<HTMLElement>(null)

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

  // 강조된 항목이 패널의 스크롤 밖에 있으면 안으로 들인다. 페이지 스크롤은 건드리지 않는다
  useEffect(() => {
    if (!activeId) return
    navRef.current
      ?.querySelector<HTMLElement>('[aria-current="location"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    e.preventDefault()
    const id = url.replace('#', '')
    const element = document.getElementById(id)
    if (element) {
      element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    }
    onNavigate?.()
  }

  if (toc.length === 0) return null

  /** 2줄까지만 보여주고 그 이상은 말줄임표. 긴 소제목이 목차를 세로로 길게 밀어내지 않게 한다 */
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
  const link = (item: TocItem) => {
    const active = activeId === item.url.replace('#', '')
    return (
      <a
        href={item.url}
        onClick={(e) => handleClick(e, item.url)}
        className={itemClass(active)}
        style={clampStyle}
        aria-current={active ? 'location' : undefined}
      >
        {item.title}
      </a>
    )
  }

  return (
    <nav ref={navRef} aria-label="목차">
      <ul className="space-y-1">
        {toc.map((item) => (
          <li key={item.url}>
            {link(item)}
            {item.items && item.items.length > 0 && (
              <ul className="ml-3 space-y-1">
                {item.items.map((subItem) => (
                  <li key={subItem.url}>{link(subItem)}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
