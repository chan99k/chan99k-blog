import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import {
  getAllPosts,
  getAllPostSlugs,
  getPostBySlug,
  getPostsByProject,
  getProjectBySlug,
  getSeriesNav,
  isVisible,
  withEmptyPlaceholder,
  type Post,
} from '@/lib/content'
import { generatePostMetadata } from '@/lib/metadata'
import { MDXContent } from '@/components/mdx'
import Giscus from '@/components/Giscus'
import { categoryLabel } from '@/components/editor/categories'
import CardRow from '@/components/board/CardRow'
import PostCard from '@/components/board/PostCard'
import SeriesBox from '@/components/series/SeriesBox'

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams() {
  return withEmptyPlaceholder(getAllPostSlugs()).map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const post = getPostBySlug(slug)
  // draft는 렌더링에서 404 처리되므로 메타데이터도 제목/요약이 새지 않도록 기본값으로 폴백
  // (dev에서는 draft 미리보기이므로 isVisible이 true를 돌려준다).
  // preview는 제목/요약 노출이 설계상 허용되므로 generatePostMetadata가 noindex를 붙여 반환한다.
  if (!post || (post.status === 'draft' && !isVisible(post))) {
    return generatePostMetadata(undefined)
  }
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

/** 같은 카테고리 안에서의 이전/다음 글 */
function getAdjacentPosts(slug: string, category: string) {
  const sameCategory = getAllPosts().filter((post) => post.category === category)
  const currentIndex = sameCategory.findIndex((post) => post.slug === slug)

  if (currentIndex === -1) {
    return { prev: null, next: null }
  }

  const prev = sameCategory[currentIndex + 1] || null
  const next = sameCategory[currentIndex - 1] || null

  return { prev, next }
}

/**
 * preview 상태 글의 상세 페이지. 제목, 요약, "준비 중" 안내만 보여주고
 * 본문(post.code)은 참조하지 않는다. MDXContent를 호출하지 않으므로
 * 컴파일된 MDX가 이 트리로도, 산출물로도 흘러가지 않는다.
 */
function PreviewNotice({ post }: { post: Post }) {
  return (
    <article className="mx-auto w-full max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]">
      <Link
        href="/blog"
        className="mb-8 inline-flex items-center gap-2 text-nav text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
        style={{ fontFamily: 'var(--font-code)' }}
      >
        ← blog
      </Link>

      <header className="mb-8 border-b border-[var(--border)] pb-8">
        <div
          className="mb-4 text-meta uppercase tracking-label text-[var(--text-muted)]"
          style={{ fontFamily: 'var(--font-code)' }}
        >
          {`// ${categoryLabel(post.category)}`}
        </div>

        <h1
          className="mb-6 text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          {post.title}
        </h1>

        <p className="text-body text-[var(--text-secondary)]">{post.summary}</p>
      </header>

      <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-subtle)] p-6">
        <p className="text-body font-medium text-[var(--text-primary)]">준비 중입니다. 본문은 아직 공개되지 않았습니다.</p>
        <Link
          href="/blog"
          className="mt-4 inline-flex items-center gap-2 text-nav text-[var(--accent)] transition-colors hover:underline"
        >
          블로그로 돌아가기 →
        </Link>
      </div>
    </article>
  )
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params
  const post = getPostBySlug(slug)

  if (!post || (post.status === 'draft' && !isVisible(post))) {
    notFound()
  }

  if (post.status === 'preview') {
    return <PreviewNotice post={post} />
  }

  // 시리즈 글이면 앞글/뒷글은 시리즈 순서를 따른다. 아니면 같은 카테고리의 이전/다음 글이다
  // 시리즈에 보이는 글이 이 글 하나뿐이면 카테고리 기준으로 돌아간다
  const series = getSeriesNav(post)
  const seriesNav = series && series.posts.length > 1 ? series : null
  const { prev, next } = seriesNav ?? getAdjacentPosts(slug, post.category)
  // 이 글이 속한 프로젝트. 숨긴(draft) 프로젝트로는 잇지 않는다
  const linked = post.project ? getProjectBySlug(post.project) : undefined
  const project = linked && !linked.draft ? linked : undefined
  const projectPosts = project ? getPostsByProject(project.slug, post.slug) : []

  return (
    <article className="mx-auto w-full max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]">
      <Link
        href="/blog"
        className="mb-8 inline-flex items-center gap-2 text-nav text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
        style={{ fontFamily: 'var(--font-code)' }}
      >
        ← blog
      </Link>

      <header className="mb-12 border-b border-[var(--border)] pb-8">
        <div className="mb-4 flex items-center gap-3">
          <Link
            href={`/blog/category/${post.category}`}
            className="text-meta uppercase tracking-label text-[var(--text-muted)] transition-colors hover:text-[var(--accent)]"
            style={{ fontFamily: 'var(--font-code)' }}
          >
            {`// ${categoryLabel(post.category)}`}
          </Link>
          {post.status !== 'published' && (
            <span
              className="rounded-[var(--radius-sm)] border border-[var(--accent)] px-2 py-0.5 text-meta uppercase tracking-label text-[var(--accent)]"
              style={{ fontFamily: 'var(--font-code)' }}
            >
              초안
            </span>
          )}
        </div>

        <h1
          className="mb-6 text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: 'var(--font-heading)', wordBreak: 'keep-all' }}
        >
          {post.title}
        </h1>

        <p className="mb-6 max-w-[var(--width-content)] text-body leading-relaxed text-[var(--text-secondary)]">
          {post.summary}
        </p>

        <div
          className="flex flex-wrap items-center gap-3 text-meta text-[var(--text-secondary)]"
          style={{ fontFamily: 'var(--font-code)' }}
        >
          <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
          <span className="text-[var(--text-muted)]">·</span>
          <span>{formatReadingTime(post.readingTime)}</span>
          {project && (
            <>
              <span className="text-[var(--text-muted)]">·</span>
              <Link href={project.permalink} className="transition-colors hover:text-[var(--accent)]">
                프로젝트: {project.title}
              </Link>
            </>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {post.tags.map((tag) => (
            <Link
              key={tag}
              href={`/blog/tag/${encodeURIComponent(tag)}`}
              className="rounded-[var(--radius-sm)] bg-[var(--bg-subtle)] px-3 py-1 text-meta text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-base)] hover:text-[var(--accent)]"
              style={{ fontFamily: 'var(--font-code)' }}
            >
              #{tag}
            </Link>
          ))}
        </div>
      </header>

      {series && <SeriesBox series={series} />}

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

      <div className="prose">
        <MDXContent code={post.code} />
      </div>

      {/* 프로젝트로 가는 버튼과 같은 프로젝트의 글(C9K-398 결정 8) */}
      {project && (
        <section className="mt-16 border-t border-[var(--border)] pt-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2
              className="text-post font-bold leading-tight text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              {projectPosts.length > 0 ? '같은 프로젝트의 글' : '이 글의 프로젝트'}
            </h2>
            <Link href={project.permalink} className="filter-chip">
              {project.title} 프로젝트 보기 →
            </Link>
          </div>
          {projectPosts.length > 0 && (
            <CardRow label="같은 프로젝트의 글">
              {projectPosts.map((item) => (
                <PostCard key={item.slug} post={item} as="h3" />
              ))}
            </CardRow>
          )}
        </section>
      )}

      {(prev || next) && (
        <nav aria-label={seriesNav ? `${seriesNav.name} 시리즈의 앞글과 뒷글` : '이전 글과 다음 글'} className="mt-16 border-t border-[var(--border)] pt-8">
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
                  {seriesNav ? `← 시리즈 앞글 (${seriesNav.index}/${seriesNav.posts.length})` : '← 이전 글'}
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
                  {seriesNav ? `시리즈 뒷글 (${seriesNav.index + 2}/${seriesNav.posts.length}) →` : '다음 글 →'}
                </div>
                <div className="text-body font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                  {next.title}
                </div>
              </Link>
            )}
          </div>
        </nav>
      )}

      <Giscus />
    </article>
  )
}
