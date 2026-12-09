import Link from 'next/link'
import type { getSeriesNav } from '@/lib/content'

type SeriesNav = NonNullable<ReturnType<typeof getSeriesNav>>

/**
 * 글 머리의 시리즈 상자. 시리즈 이름, 몇 번째 글인지, 펼치면 전체 목록이 보인다.
 * 펼침은 <details> 라서 클라이언트 JS 가 없다. 목록에는 보이는 글만 들어온다(getSeriesPosts).
 */
export default function SeriesBox({ series }: { series: SeriesNav }) {
  const { name, posts, index } = series
  return (
    <details
      className="group mb-12 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-subtle)]"
      open={posts.length <= 5}
    >
      <summary className="flex cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden justify-between gap-3 px-5 py-4">
        <span className="flex min-w-0 flex-col gap-1">
          <span
            className="text-meta uppercase tracking-label text-[var(--text-muted)]"
            style={{ fontFamily: 'var(--font-code)' }}
          >
            {'// 시리즈'}
          </span>
          <span
            className="text-body font-bold text-[var(--text-primary)]"
            style={{ fontFamily: 'var(--font-heading)', wordBreak: 'keep-all' }}
          >
            {name}
          </span>
        </span>
        <span
          className="shrink-0 text-meta text-[var(--text-secondary)]"
          style={{ fontFamily: 'var(--font-code)' }}
        >
          {index + 1} / {posts.length}
          <span aria-hidden="true" className="ml-2 inline-block transition-transform group-open:rotate-180">
            ▾
          </span>
        </span>
      </summary>

      <ol className="border-t border-[var(--border)] px-5 py-3">
        {posts.map((item, i) => {
          const current = i === index
          return (
            <li key={item.slug} className="flex items-baseline gap-3 py-1.5 text-body">
              <span
                className="w-6 shrink-0 text-right text-meta text-[var(--text-muted)]"
                style={{ fontFamily: 'var(--font-code)' }}
              >
                {i + 1}
              </span>
              {current ? (
                <span aria-current="page" className="font-medium text-[var(--accent)]">
                  {item.title}
                </span>
              ) : (
                <Link
                  href={item.permalink}
                  className="text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
                >
                  {item.title}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </details>
  )
}
