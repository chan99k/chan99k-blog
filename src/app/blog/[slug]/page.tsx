import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import { getAllPosts, getPostBySlug } from '@/lib/content'
import { generatePostMetadata } from '@/lib/metadata'
import { MDXContent } from '@/components/mdx'
import TableOfContents from '@/components/TableOfContents'

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams() {
  const allPosts = getAllPosts()
  return allPosts.map((post) => ({
    slug: post.slug,
  }))
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const post = getPostBySlug(slug)
  return generatePostMetadata(post)
}

function formatReadingTime(minutes: number): string {
  return `${minutes}분 읽기`
}

function formatDate(dateString: string): string {
  const date = new Date(dateString)
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

function getAdjacentPosts(slug: string) {
  const publishedPosts = getAllPosts()
  const currentIndex = publishedPosts.findIndex((post) => post.slug === slug)

  if (currentIndex === -1) {
    return { prev: null, next: null }
  }

  const prev = publishedPosts[currentIndex + 1] || null
  const next = publishedPosts[currentIndex - 1] || null

  return { prev, next }
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params
  const post = getPostBySlug(slug)

  if (!post) {
    notFound()
  }

  const { prev, next } = getAdjacentPosts(slug)
  const hasToc = post.toc && post.toc.length > 0

  return (
    <div className="mx-auto w-full max-w-[1200px] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]">
      <div className={`flex gap-12 ${hasToc ? 'lg:flex-row' : ''} flex-col`}>
        {/* 메인 컨텐츠 */}
        <main className="w-full max-w-[var(--width-content)]">
          <Link
            href="/blog"
            className="mb-8 inline-flex items-center gap-2 text-nav text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
            style={{ fontFamily: 'var(--font-code)' }}
          >
            ← blog
          </Link>

          <header className="mb-12 border-b border-[var(--border)] pb-8">
            <div
              className="mb-4 text-meta uppercase tracking-label text-[var(--text-muted)]"
              style={{ fontFamily: 'var(--font-code)' }}
            >
              // {post.category}
            </div>

            <h1
              className="mb-6 text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              {post.title}
            </h1>

            <div
              className="flex flex-wrap items-center gap-3 text-meta text-[var(--text-secondary)]"
              style={{ fontFamily: 'var(--font-code)' }}
            >
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
              <span className="text-[var(--text-muted)]">·</span>
              <span>{formatReadingTime(post.readingTime)}</span>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-[var(--radius-sm)] bg-[var(--bg-subtle)] px-3 py-1 text-meta text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-base)]"
                  style={{ fontFamily: 'var(--font-code)' }}
                >
                  #{tag}
                </span>
              ))}
            </div>
          </header>

          {post.coverImage && (
            <div className="mb-12">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={post.coverImage}
                alt={post.title}
                className="h-auto w-full rounded-[var(--radius-md)] border border-[var(--border)]"
              />
            </div>
          )}

          <article className="prose">
            <MDXContent code={post.code} />
          </article>

          {(prev || next) && (
            <nav className="mt-16 border-t border-[var(--border)] pt-8">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {prev && (
                  <Link
                    href={prev.permalink}
                    className="group rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-surface)] p-6 transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)]"
                  >
                    <div
                      className="mb-2 text-meta uppercase tracking-label text-[var(--text-muted)]"
                      style={{ fontFamily: 'var(--font-code)' }}
                    >
                      ← 이전 글
                    </div>
                    <div className="text-body font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                      {prev.title}
                    </div>
                  </Link>
                )}

                {next && (
                  <Link
                    href={next.permalink}
                    className="group rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-surface)] p-6 text-right transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] md:col-start-2"
                  >
                    <div
                      className="mb-2 text-meta uppercase tracking-label text-[var(--text-muted)]"
                      style={{ fontFamily: 'var(--font-code)' }}
                    >
                      다음 글 →
                    </div>
                    <div className="text-body font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                      {next.title}
                    </div>
                  </Link>
                )}
              </div>
            </nav>
          )}
        </main>

        {/* ToC 사이드바 (Agent B 통합, 데스크탑 lg 이상에서만 표시) */}
        {hasToc && (
          <aside className="hidden lg:block w-[200px] flex-shrink-0">
            <TableOfContents toc={post.toc} />
          </aside>
        )}
      </div>
    </div>
  )
}
