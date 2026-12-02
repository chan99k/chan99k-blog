import { defineConfig, defineCollection, s } from 'velite'
import rehypeSlug from 'rehype-slug'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypePrettyCode from 'rehype-pretty-code'

// ─────────────────────────────────────────────────────────────
// 공통 상수
// ─────────────────────────────────────────────────────────────

/**
 * 파일 경로에서 slug를 자동 추출하는 커스텀 스키마.
 * frontmatter에 slug가 없으면 파일명(확장자 제외)에서 파생.
 * s.slug()와 달리 frontmatter 없이도 작동한다.
 */
const computedSlug = s
  .custom<string | undefined>((val) => val === undefined || typeof val === 'string')
  .transform((value, ctx: { meta?: { path?: string } }) => {
    if (value) return value
    const filePath: string = ctx.meta?.path ?? ''
    // "content/posts/backend/spring-idempotency.mdx" → "spring-idempotency"
    return filePath.replace(/^.*\/([^/]+)\.[^.]+$/, '$1')
  })

const CATEGORIES = [
  'infra',
  'backend',
  'frontend',
  'cs',
  'security',
  'retro',
] as const

const POST_STATUS = ['published', 'preview', 'draft'] as const

/** 평균 읽기 속도: 200 단어/분 */
function calcReadingTime(raw: string): number {
  const words = raw.trim().split(/\s+/).length
  return Math.ceil(words / 200)
}

// ─────────────────────────────────────────────────────────────
// 컬렉션: posts
// ─────────────────────────────────────────────────────────────

const posts = defineCollection({
  name: 'Post',
  // .md 는 구볼트에서 옮긴 글이다. MDX 문법 없이 마크다운으로 컴파일한다(mdx.format: 'detect')
  pattern: 'posts/**/*.{md,mdx}',
  schema: s
    .object({
      // ── 필수 frontmatter ──
      title: s.string().min(1).max(100),
      summary: s.string().min(1).max(300),
      publishedAt: s.isodate(),
      category: s.enum(CATEGORIES),
      tags: s.array(s.string()).min(1).max(10),
      status: s.enum(POST_STATUS).default('draft'),

      // ── 선택 frontmatter ──
      updatedAt: s.isodate().optional(),
      featured: s.boolean().default(false),
      coverImage: s.string().optional(),
      /** 이 글이 속한 프로젝트 slug (content/projects). 프로젝트 화면이 하위 글로 묶는다 */
      project: s.string().optional(),
      /** 이관 출처. 원문 추적용이며 화면에 쓰지 않는다 */
      source: s.string().optional(),

      // ── Velite 자동 생성 ──
      slug: computedSlug,
      toc: s.toc(),
      raw: s.raw(),
      code: s.mdx(),
    })
    .transform((data) => ({
      ...data,
      readingTime: calcReadingTime(data.raw),
      wordCount: data.raw.trim().split(/\s+/).length,
      permalink: `/blog/${data.slug}`,
    })),
})

// ─────────────────────────────────────────────────────────────
// 컬렉션: projects
// ─────────────────────────────────────────────────────────────

const projects = defineCollection({
  name: 'Project',
  pattern: 'projects/*.mdx',
  schema: s
    .object({
      title: s.string().min(1).max(80),
      summary: s.string().min(1).max(300),
      role: s.string(),
      techStack: s.array(s.string()),
      startDate: s.isodate(),
      status: s.enum(['completed', 'in-progress', 'archived']),

      draft: s.boolean().default(false),
      endDate: s.isodate().optional(),
      github: s.string().url().optional(),
      demo: s.string().url().optional(),
      featured: s.boolean().default(false),
      /** 랜딩(/)의 순서. 작을수록 위다. 사람이 시간과 중요도를 보고 정한다. 비우면 맨 뒤 */
      landingOrder: s.number().int().optional(),
      /** 랜딩(/)에 장면으로 보일지. false 면 목록과 소개 페이지에는 남고 랜딩에서만 빠진다 */
      showOnLanding: s.boolean().default(true),
      teamSize: s.number().optional(),
      highlights: s.array(s.string()).default([]),
      coverImage: s.string().optional(),

      slug: computedSlug,
      toc: s.toc(),
      code: s.mdx(),
    })
    .transform((data) => ({
      ...data,
      permalink: `/projects/${data.slug}`,
    })),
})

// ─────────────────────────────────────────────────────────────
// Velite 설정
// ─────────────────────────────────────────────────────────────

export default defineConfig({
  root: 'content',
  output: {
    data: '.velite',
    assets: 'public/static',
    base: '/static/',
    name: '[name]-[hash:6].[ext]',
    clean: true,
  },
  collections: { posts, projects },
  mdx: {
    // 확장자로 고른다: .mdx 는 MDX, .md 는 순수 마크다운(<, { 가 JSX 로 해석되지 않는다)
    format: 'detect',
    rehypePlugins: [
      rehypeSlug,
      [rehypeAutolinkHeadings, { behavior: 'wrap' }],
      [
        rehypePrettyCode,
        {
          theme: { dark: 'github-dark', light: 'github-light' },
          keepBackground: false,
        },
      ],
    ],
    remarkPlugins: [],
  },
})
