import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import { getAllProjectSlugs, getPostsByProject, getProjectBySlug } from '@/lib/content'
import { generateProjectMetadata } from '@/lib/metadata'
import { MDXContent } from '@/components/mdx'
import TableOfContents from '@/components/TableOfContents'
import PostListItem from '@/components/PostListItem'

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams() {
  return getAllProjectSlugs().map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const project = getProjectBySlug(slug)
  // draft는 렌더링에서 404 처리되지만, 메타데이터도 제목·요약이 새지 않도록 기본값으로 폴백
  if (!project || project.draft) {
    return generateProjectMetadata(undefined)
  }
  return generateProjectMetadata(project)
}

function formatDate(dateString: string): string {
  const date = new Date(dateString)
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: 'long',
  }).format(date)
}

function formatPeriod(startDate: string, endDate?: string): string {
  const start = formatDate(startDate)
  if (!endDate) {
    return `${start} ~ 현재`
  }
  return `${start} ~ ${formatDate(endDate)}`
}

function getStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    completed: '완료',
    'in-progress': '진행 중',
    archived: '보관',
  }
  return labels[status] || status
}

function getStatusStyle(status: string) {
  switch (status) {
    case 'completed':
      return { bg: 'var(--color-success-bg)', color: 'var(--color-success)' }
    case 'in-progress':
      return { bg: 'var(--bg-subtle)', color: 'var(--accent)' }
    case 'archived':
      return { bg: 'var(--bg-subtle)', color: 'var(--text-muted)' }
    default:
      return { bg: 'var(--bg-subtle)', color: 'var(--text-muted)' }
  }
}

export default async function ProjectPage({ params }: PageProps) {
  const { slug } = await params
  const project = getProjectBySlug(slug)

  if (!project || project.draft) {
    notFound()
  }

  const hasToc = project.toc && project.toc.length > 0
  const statusStyle = getStatusStyle(project.status)
  const projectPosts = getPostsByProject(project.slug)

  return (
    <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]">
      <div className={`flex gap-12 ${hasToc ? 'lg:flex-row' : ''} flex-col`}>
        <main className="w-full max-w-[var(--width-content)]">
          <Link
            href="/projects"
            className="mb-8 inline-flex items-center gap-2 text-nav text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
            style={{ fontFamily: 'var(--font-code)' }}
          >
            ← projects
          </Link>

          {/* 커버 이미지 (B 패턴: 최상단 배치) */}
          {project.coverImage && (
            <div className="mb-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={project.coverImage}
                alt={project.title}
                className="h-auto w-full rounded-[var(--radius-md)] border border-[var(--border)]"
              />
            </div>
          )}

          <header className="mb-12 border-b border-[var(--border)] pb-8">
            {/* 상태 배지 */}
            <div className="mb-4">
              <span
                className="inline-flex items-center rounded-[var(--radius-sm)] px-3 py-1 text-meta font-bold uppercase tracking-label"
                style={{
                  fontFamily: 'var(--font-code)',
                  backgroundColor: statusStyle.bg,
                  color: statusStyle.color,
                }}
              >
                {getStatusLabel(project.status)}
              </span>
            </div>

            <h1
              className="mb-4 text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              {project.title}
            </h1>

            <p className="mb-8 text-body text-[var(--text-secondary)]">
              {project.summary}
            </p>

            {/* 메타 정보 (C 패턴: 인라인 간결) */}
            <div
              className="space-y-3 text-body text-[var(--text-secondary)]"
              style={{ fontFamily: 'var(--font-body)' }}
            >
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                <div>
                  <span className="text-[var(--text-muted)]">역할:</span>{' '}
                  <span className="font-medium">{project.role}</span>
                </div>
                {project.teamSize && (
                  <div>
                    <span className="text-[var(--text-muted)]">팀 규모:</span>{' '}
                    <span className="font-medium">{project.teamSize}명</span>
                  </div>
                )}
              </div>
              <div>
                <span className="text-[var(--text-muted)]">기간:</span>{' '}
                <span className="font-medium">
                  {formatPeriod(project.startDate, project.endDate)}
                </span>
              </div>
            </div>

            {/* 기술 스택 */}
            {project.techStack.length > 0 && (
              <div className="mt-6">
                <div
                  className="mb-3 text-meta font-bold uppercase tracking-label text-[var(--text-muted)]"
                  style={{ fontFamily: 'var(--font-code)' }}
                >
                  기술 스택
                </div>
                <div className="flex flex-wrap gap-2">
                  {project.techStack.map((tech) => (
                    <span
                      key={tech}
                      className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1 text-meta text-[var(--text-secondary)]"
                      style={{ fontFamily: 'var(--font-code)' }}
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 주요 성과 */}
            {project.highlights.length > 0 && (
              <div className="mt-6">
                <div
                  className="mb-3 text-meta font-bold uppercase tracking-label text-[var(--text-muted)]"
                  style={{ fontFamily: 'var(--font-code)' }}
                >
                  주요 성과
                </div>
                <ul className="space-y-2 text-body text-[var(--text-secondary)]">
                  {project.highlights.map((highlight, index) => (
                    <li key={index} className="flex gap-3">
                      <span className="text-[var(--accent)]">•</span>
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* GitHub / Demo 링크 */}
            {(project.github || project.demo) && (
              <div className="mt-6 flex flex-wrap gap-3">
                {project.github && (
                  <a
                    href={project.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-2 text-nav text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)]"
                    style={{ fontFamily: 'var(--font-code)' }}
                  >
                    <svg
                      className="h-5 w-5"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        fillRule="evenodd"
                        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                        clipRule="evenodd"
                      />
                    </svg>
                    GitHub
                  </a>
                )}
                {project.demo && (
                  <a
                    href={project.demo}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-2 text-nav text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)]"
                    style={{ fontFamily: 'var(--font-code)' }}
                  >
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                      />
                    </svg>
                    Demo
                  </a>
                )}
              </div>
            )}
          </header>

          <article className="prose">
            <MDXContent code={project.code} />
          </article>

          {projectPosts.length > 0 && (
            <section className="mt-16 border-t border-[var(--border)] pt-8">
              <h2
                className="mb-4 text-post font-bold leading-tight text-[var(--text-primary)]"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                이 프로젝트의 글 <span className="text-[var(--text-muted)]">({projectPosts.length})</span>
              </h2>
              <div>
                {projectPosts.map((post) => (
                  <PostListItem key={post.slug} post={post} />
                ))}
              </div>
            </section>
          )}
        </main>

        {hasToc && (
          <aside className="hidden w-[200px] flex-shrink-0 lg:block">
            <TableOfContents toc={project.toc} />
          </aside>
        )}
      </div>
    </div>
  )
}
