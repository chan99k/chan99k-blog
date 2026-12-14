import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, defineCollection, s } from 'velite'
import rehypeSlug from 'rehype-slug'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypePrettyCode from 'rehype-pretty-code'
import { rehypeParagraphIds, takeParagraphIndex } from './src/lib/paragraphs'
import { rehypeMermaid } from './src/lib/mermaid'
import { resolveFaqs, type FaqInput, type SourceDoc } from './src/lib/faqBuild'
import { buildPublicCorpus } from '@interview-domain/chat/PublicCorpusBuild'
import type { Origin } from '@interview-domain/chat/PublicCorpus'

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
/** velite 산출물 디렉터리. 공개 자료 파일도 여기에 쓴다 */
const OUTPUT_DATA = '.velite'

/**
 * 문단 색인에 문단마다 원본 위치(origin)를 푼다(설계 6절 후보 1). 이 사이트 문단의 주소를 만드는 곳은 여기 하나다.
 * FAQ 출처, 공개 자료, 인용은 이 값을 옮기기만 한다
 */
function withOrigins(permalink: string, path: string | undefined) {
  const index = takeParagraphIndex(path)
  return {
    sections: index.sections,
    paragraphs: index.paragraphs.map((p) => ({
      ...p,
      origin: { url: `${permalink}#${p.id}`, where: 'site' } satisfies Origin,
    })),
  }
}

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
      /**
       * 이 글이 속한 시리즈 이름. 같은 문자열을 가진 글끼리 한 시리즈다. 화면에 그대로 보인다.
       * 프로젝트, 카테고리, 태그와 별개로, 차례대로 읽는 글을 묶는다
       */
      series: s.string().min(1).max(60).optional(),
      /** 시리즈 안의 순서(1부터). 비우면 같은 시리즈의 번호 붙은 글 뒤에 publishedAt 순으로 놓인다 */
      seriesOrder: s.number().int().min(1).optional(),
      /** 이관 출처. 원문 추적용이며 화면에 쓰지 않는다 */
      source: s.string().optional(),

      // ── Velite 자동 생성 ──
      slug: computedSlug,
      toc: s.toc(),
      raw: s.raw(),
      code: s.mdx(),
    })
    .transform((data, ctx: { meta?: { path?: string } }) => ({
      ...data,
      readingTime: calcReadingTime(data.raw),
      wordCount: data.raw.trim().split(/\s+/).length,
      permalink: `/blog/${data.slug}`,
      // 문단 id 와 섹션 목록. 같은 값이 HTML 의 문단 id 에 들어간다(rehypeParagraphIds). 문단마다 origin 이 붙는다
      ...withOrigins(`/blog/${data.slug}`, ctx.meta?.path),
    })),
})

// ─────────────────────────────────────────────────────────────
// 컬렉션: projects
// ─────────────────────────────────────────────────────────────

/**
 * 첫 화면 프로젝트 장면의 문구(C9K-435). 카드 제목, 본문, 숫자는 코드가 아니라 프로젝트 파일이 갖는다.
 * 코드(src/components/landing/scenes)에는 어떤 그림을 어느 자리에 두는지만 남는다.
 * 이 필드는 첫 화면에만 쓴다. draft 이거나 showOnLanding 이 false 인 프로젝트의 문구는
 * 서버가 장면에 넘기지 않으므로 산출물에 나가지 않는다(check-draft-leak.mjs 가 막는다).
 */
const sceneEvidence = s.union([
  s.object({
    kind: s.literal('bars'),
    /** value 는 막대 길이(0 에서 100), display 는 오른쪽에 적는 값이다 */
    rows: s.array(s.object({ label: s.string(), value: s.number().min(0).max(100), display: s.string() })),
  }),
  s.object({ kind: s.literal('flow'), nodes: s.array(s.string()) }),
  s.object({
    kind: s.literal('recording'),
    /** 파일이 없으면 카드를 내보내지 않는다 */
    src: s.string().optional(),
    poster: s.string().optional(),
    caption: s.string(),
  }),
])

const sceneBrag = s.object({
  id: s.string(),
  tag: s.string(),
  title: s.string(),
  body: s.string(),
  /** 연결된 글의 slug. 발행된 글이면 카드 전체가 그 글로 가는 링크가 된다 */
  postSlug: s.string().optional(),
  evidence: sceneEvidence.optional(),
})

const scene = s.object({
  /** 교육 기관이나 기업 이름 */
  host: s.string().optional(),
  /** 공식 과정 기간. 없으면 startDate 와 endDate 에서 계산한다 */
  period: s.string().optional(),
  paragraphs: s.array(s.string()).default([]),
  brags: s.array(sceneBrag).default([]),
})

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
      /** 첫 화면 장면의 문구. 장면의 그림은 코드가 정하고 글자는 여기서 온다 */
      scene: scene.optional(),

      slug: computedSlug,
      toc: s.toc(),
      code: s.mdx(),
    })
    .transform((data, ctx: { meta?: { path?: string } }) => ({
      ...data,
      permalink: `/projects/${data.slug}`,
      ...withOrigins(`/projects/${data.slug}`, ctx.meta?.path),
    })),
})

// ─────────────────────────────────────────────────────────────
// 컬렉션: faq
// ─────────────────────────────────────────────────────────────

const FAQ_STATUS = ['published', 'draft'] as const

/**
 * 질문 하나에 파일 하나. 본문이 미리 쓴 답이다(C9K-401, C9K-428).
 * 공개 경계는 `status: published` 하나다. 답이 가리키는 출처는 본문의 링크이고,
 * prepare 훅이 문단 id 로 풀면서 발행 전 글을 가리키면 빌드를 멈춘다.
 */
const faq = defineCollection({
  name: 'Faq',
  pattern: 'faq/*.md',
  schema: s
    .object({
      /** 질문 문구. 칩과 입력 비교에 그대로 쓰인다 */
      question: s.string().min(1).max(200),
      /** 전체 범위, 또는 한 프로젝트의 범위 */
      scope: s.enum(['all', 'project']).default('all'),
      /** scope 가 project 일 때 그 프로젝트의 slug (content/projects) */
      project: s.string().optional(),
      /** 칩으로 내보낼지. 끄면 칩이 되지 않고 모델의 근거로만 쓰인다(C9K-401 결정 1) */
      chip: s.boolean().default(false),
      /** 칩 줄의 순서. 작을수록 앞이다 */
      order: s.number().default(100),
      status: s.enum(FAQ_STATUS).default('draft'),
      /** 답을 마지막으로 쓰거나 고친 날. 가리킨 글이 이보다 나중에 고쳐졌으면 빌드가 경고한다 */
      updatedAt: s.isodate(),

      slug: computedSlug,
      raw: s.raw(),
    })
    .transform((data) => ({
      ...data,
      // prepare 훅이 채운다. 스키마 변환은 다른 컬렉션을 볼 수 없다
      blocks: [] as unknown[],
      sources: [] as unknown[],
      answerText: '',
    })),
})

// ─────────────────────────────────────────────────────────────
// 컬렉션: expressions (승인된 표현, 조각 7b)
// ─────────────────────────────────────────────────────────────

const EXPRESSION_STATUS = ['published', 'draft'] as const

/**
 * 면접 답변에서 뽑은 후보 가운데 소유자가 승인한 문단 하나에 파일 하나(ADR-045 결정 3, C9K-400).
 * 파일은 `scripts/export-expressions.mjs` 가 운영 KV 에서 읽어 만들고, 이름은 `{세션 id}-{후보 id}.md` 다.
 * 본문이 승인한 문단이다. 원래 답변과 질문은 파일에 없다(C9K-406 결정 7).
 *
 * 공개 경계는 `status: published` 하나다. 스크립트가 만든 파일은 draft 로 시작하고, 소유자가 읽고
 * published 로 바꿔 커밋해야 공개 자료가 된다. 철회는 draft 로 내리는 것이다(C9K-400 결정 5).
 * 지금 이 컬렉션을 화면에 그리는 곳은 없다. 공개 채팅이 근거로 쓰는 일은 조각 5 가 한다.
 */
const expressions = defineCollection({
  name: 'Expression',
  pattern: 'expressions/*.md',
  schema: s.object({
    /** "{세션 id}:{후보 id}". 같은 후보를 두 번 옮기지 않는 식별자다 */
    ref: s.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:c[1-9][0-9]?$/),
    /** 승인한 날(Asia/Seoul). 채팅이 인용할 때 배지와 함께 붙는 날짜다(C9K-406 결정 7) */
    approvedAt: s.isodate(),
    status: s.enum(EXPRESSION_STATUS).default('draft'),
    slug: computedSlug,
    raw: s.raw(),
  }),
})

// ─────────────────────────────────────────────────────────────
// Velite 설정
// ─────────────────────────────────────────────────────────────

export default defineConfig({
  root: 'content',
  output: {
    data: OUTPUT_DATA,
    assets: 'public/static',
    base: '/static/',
    name: '[name]-[hash:6].[ext]',
    clean: true,
  },
  collections: { posts, projects, faq, expressions },
  /**
   * FAQ 의 출처를 문단 id 로 푼다. 발행된 FAQ 가 없는 글이나 발행 전 글을 가리키면 resolveFaqs 가
   * 던져 빌드가 멈춘다(src/lib/faqBuild.ts). draft FAQ 의 오류와 "가리킨 글이 FAQ 보다 나중에
   * 고쳐졌다"는 경고는 던지지 않고 아래에서 console.warn 으로만 남긴다.
   * 결과(blocks, sources, answerText)를 FAQ 레코드에 채워 .velite/faq.json 에 쓴다.
   *
   * 그다음 채팅의 공개 자료를 만들어 .velite/public-corpus.json 에 쓴다(설계 6절 후보 4). 발행된 것만 담고, 항상 붙는
   * 묶음이 토큰 상한을 넘으면 buildPublicCorpus 가 던져 빌드가 멈춘다. 업로드는 이 파일의 키를 쓰고 지우기만 한다.
   * FAQ 의 answerText 가 위에서 채워진 뒤에 불러야 한다.
   */
  prepare: ({ posts, projects, faq, expressions }) => {
    const docs: SourceDoc[] = [
      ...posts.map((p) => ({
        kind: 'post' as const,
        slug: p.slug,
        title: p.title,
        permalink: p.permalink,
        published: p.status === 'published',
        updatedAt: p.updatedAt ?? p.publishedAt,
        sections: p.sections,
        paragraphs: p.paragraphs,
      })),
      ...projects.map((p) => ({
        kind: 'project' as const,
        slug: p.slug,
        title: p.title,
        permalink: p.permalink,
        published: !p.draft,
        sections: p.sections,
        paragraphs: p.paragraphs,
      })),
    ]
    const inputs: FaqInput[] = faq.map((f) => ({
      slug: f.slug,
      question: f.question,
      scope: f.scope,
      project: f.project,
      status: f.status,
      updatedAt: f.updatedAt,
      raw: f.raw,
    }))
    const { resolved, warnings } = resolveFaqs(inputs, docs)
    for (const warning of warnings) console.warn(`[faq] ${warning}`)
    resolved.forEach((r, i) => {
      faq[i].blocks = r.blocks
      faq[i].sources = r.sources
      faq[i].answerText = r.answerText
    })

    // 소개 문단(about)은 아직 넘기지 않는다. 소개 본문은 src/lib/profile.ts 에 있고 비어 있다(소유자가 쓰는 중)
    const corpus = buildPublicCorpus({ posts, projects, faqs: faq, expressions, about: [] })
    writeFileSync(join(OUTPUT_DATA, 'public-corpus.json'), JSON.stringify(corpus))
  },
  mdx: {
    // 확장자로 고른다: .mdx 는 MDX, .md 는 순수 마크다운(<, { 가 JSX 로 해석되지 않는다)
    format: 'detect',
    rehypePlugins: [
      rehypeSlug,
      // 제목 id 가 정해진 뒤에, 제목을 링크로 감싸기 전에 문단에 번호를 붙인다
      rehypeParagraphIds,
      [rehypeAutolinkHeadings, { behavior: 'wrap' }],
      // 구문 강조 전에 mermaid 블록을 떼어 둔다. 브라우저가 그린다(src/components/mdx/Mermaid.tsx)
      rehypeMermaid,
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
