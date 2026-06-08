/**
 * 블로그 상세 페이지 (T-4.2)
 *
 * - generateStaticParams로 정적 생성
 * - 단일 컬럼 레이아웃 (max-width: 860px)
 * - 하단 이전/다음 포스트 네비게이션
 */

import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import { getAllPosts, getPostBySlug } from '@/lib/content'
import { generatePostMetadata } from '@/lib/metadata'
import { MDXContent } from '@/components/mdx/MDXContent'

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams() {
  // draft 포함 (preview 지원)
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

/**
 * 읽기 시간 추정 (한국어 기준 ~200단어/분)
 */
function formatReadingTime(minutes: number): string {
  return `${minutes}분 읽기`
}

/**
 * 날짜 포맷: "2026년 6월 8일"
 */
function formatDate(dateString: string): string {
  const date = new Date(dateString)
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

/**
 * 이전/다음 포스트 찾기
 */
function getAdjacentPosts(slug: string) {
  const publishedPosts = getAllPosts() // publishedAt 내림차순 정렬됨
  const currentIndex = publishedPosts.findIndex((post) => post.slug === slug)

  if (currentIndex === -1) {
    return { prev: null, next: null }
  }

  // 시간순으로 이전 = 배열에서 다음 (최신 → 과거)
  const prev = publishedPosts[currentIndex + 1] || null
  // 시간순으로 다음 = 배열에서 이전 (최신 ← 과거)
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

  return (
    <main className="mx-auto w-full max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]">
      {/* 뒤로 가기 링크 */}
      <Link
        href="/blog"
        className="mb-8 inline-flex items-center gap-2 text-nav text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
        style={{ fontFamily: 'var(--font-code)' }}
      >
        ← blog
      </Link>

      {/* 아티클 헤더 */}
      <header className="mb-12 border-b border-[var(--border)] pb-8">
        {/* 카테고리 레이블 */}
        <div
          className="mb-4 text-meta uppercase tracking-label text-[var(--text-muted)]"
          style={{ fontFamily: 'var(--font-code)' }}
        >
          // {post.category}
        </div>

        {/* 제목 */}
        <h1
          className="mb-6 text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          {post.title}
        </h1>

        {/* 메타 정보: 날짜 + 읽기 시간 */}
        <div
          className="flex flex-wrap items-center gap-3 text-meta text-[var(--text-secondary)]"
          style={{ fontFamily: 'var(--font-code)' }}
        >
          <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
          <span className="text-[var(--text-muted)]">·</span>
          <span>{formatReadingTime(post.readingTime)}</span>
        </div>

        {/* 태그 */}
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

      {/* 커버 이미지 (있는 경우) */}
      {post.coverImage && (
        <div className="mb-12">
          <img
            src={post.coverImage}
            alt={post.title}
            className="h-auto w-full rounded-[var(--radius-md)] border border-[var(--border)]"
          />
        </div>
      )}

      {/* MDX 본문 */}
      <article className="prose">
        <MDXContent code={post.code} />
      </article>

      {/* 하단 네비게이션 */}
      {(prev || next) && (
        <nav className="mt-16 border-t border-[var(--border)] pt-8">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* 이전 포스트 (시간순) */}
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

            {/* 다음 포스트 (시간순) */}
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
  )
}
