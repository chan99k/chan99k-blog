# PRD — chan99k's Blog

> Product Requirements Document for Phase 1 (Static Blog MVP).
> All decisions are based on CTO/CEO dual-perspective review conducted 2026-06-08.
> Updated after CTO + Senior Developer implementation review.

---

## 1. Product Overview

### 1.1 Vision

A technical blog that serves as a **hiring portfolio** and **personal brand asset** for a backend developer specializing in Spring/Kotlin.

### 1.2 Goals

| Priority | Goal | Description |
|----------|------|-------------|
| **Primary** | Hiring Portfolio | Prove "depth of study" to technical interviewers and hiring managers |
| **Primary** | Personal Branding | Establish presence in the Spring/Kotlin ecosystem as a long-term investment |
| **Secondary** | Learning Consolidation | Self-review tool for long-term memory retention |

### 1.3 Non-Goals (Phase 1)

- AI mock interview system (deferred to Phase 2)
- Database integration (PostgreSQL, pgvector)
- User authentication
- Leitner Box spaced repetition
- Analytics / traffic measurement (GA4)
- View count system
- Multi-user features
- GSAP ScrollTrigger animations

---

## 2. Target Audience

| Priority | Audience | What They Need | Content Implication |
|----------|----------|---------------|---------------------|
| **Primary** | Technical interviewers | Depth, trade-offs, design rationale in 3 min | Concise but deep; "I designed/applied" tone |
| **Secondary** | Future self | Sufficient context for review after 6 months | Complete explanations, code examples |
| **Tertiary** | Peer developers | Reusable experiences, shared learnings | Practical, reproducible |

---

## 3. Positioning & Tone

### 3.1 Positioning

- **Not**: "A bootcamp graduate's study journal"
- **Instead**: "A backend developer recording real-world project experiences in Spring/Kotlin"

### 3.2 Tone Strategy (per category)

| Category | Tone | Example Phrasing |
|----------|------|-------------------|
| spring, kotlin, java, infra | **Tone A** — Practitioner | "Designed...", "Applied...", "Measured..." |
| algorithm | **Tone A** — Practitioner | Visual study aids, self-review focused |
| retro | **Tone B** — Reflective | "Learned...", "Looking back...", growth narrative |

---

## 4. Success Metrics

### Phase 1 (Content-Based)

| Metric | Target | Measurement |
|--------|--------|-------------|
| Technical posts published | >= 5 | Count in `content/posts/` |
| Project showcases published | >= 1 (Giftify) | Count in `content/projects/` |
| Categories covered | >= 3 of 6 | Distinct categories in published posts |
| Blog publicly deployed | Yes | Accessible via blog.chan99k.dev |

> **Note**: Content authoring is a separate effort after Phase 1 deployment.
> T-7.4 QA uses existing sample posts. The >= 5 target is a post-deployment milestone.

### Phase 2+ (Deferred)

- Inbound contact from blog visibility
- Search engine ranking for target keywords
- Community engagement (Giscus comments, external shares)

---

## 5. Content Strategy

### 5.1 Categories

Migration from existing schema (`backend/database/infrastructure/algorithm/career/retrospective/frontend`) to new structure:

| Category | Share | Rationale | Tag Examples |
|----------|-------|-----------|-------------|
| `spring` | 35% | Core position, highest interviewer interest | `spring-batch`, `jpa`, `security`, `modulith`, `webflux` |
| `kotlin` | 15% | Language-specific topics beyond Spring | `coroutine`, `sealed-class`, `dsl`, `multiplatform` |
| `java` | 10% | JVM fundamentals, interview staples | `concurrency`, `gc`, `jvm-internals`, `record` |
| `infra` | 15% | DevOps differentiation for a junior | `cloudflare`, `docker`, `ci-cd`, `monitoring`, `nats` |
| `algorithm` | 10% | Personal review with visual aids | `graph`, `dp`, `greedy`, `tree` |
| `retro` | 15% | Retrospectives, human side (Tone B zone) | `giftify`, `bitz`, `bootcamp`, `postmortem` |

### 5.2 Tag System

- Categories = broad axis ("what domain does this person cover?")
- Tags = fine-grained filter ("what specifically does this post cover?")
- Interviewers browse by category; self-review searches by tag

### 5.3 Content Differentiation Principles

1. Every technical post must include **"alternatives considered and why they failed"**
2. Every technical post must include **measurable numbers** (latency, throughput, test count)
3. Depth should signal **"a junior who digs this deep"**

---

## 6. Technical Architecture (Phase 1)

### 6.1 Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Framework | Next.js 16.2.7 | App Router, React 19 |
| Content | Velite 0.3.1 | MDX collections (Post, Project) |
| Styling | Tailwind CSS v4.3.0 | `@theme` directive in globals.css (no tailwind.config.ts) |
| Deployment | Cloudflare Pages | **SSG only** — `output: 'export'` static HTML |
| Fonts | JetBrains Mono + IBM Plex Sans KR + Pretendard | |
| Domain | chan99k.dev | blog.chan99k.dev (Phase 1), interview/portfolio subdomains (Phase 2) |

### 6.2 Deployment Strategy

- **Phase 1**: Pure SSG. `next build` with `output: 'export'` → static HTML → Cloudflare Pages via GitHub integration.
- **Phase 2**: Add dynamic layers (Client Components) on top of static pages:
  - View counter → `"use client"` component + Cloudflare Workers API
  - Comments → Giscus iframe (client-side)
  - AI interview → `interview.chan99k.dev` (separate deployment or route)
- **Exit strategy**: Documented in ADR-016 (Cloudflare → Vercel/Netlify migration path)

### 6.3 Tailwind v4 Constraint

Tailwind CSS v4 uses `@theme` directive in CSS files instead of `tailwind.config.ts`.
All design token additions (typography scale, colors) MUST go into `globals.css @theme` block.
Do NOT create `tailwind.config.ts` — it is incompatible with v4's CSS-first configuration.

### 6.4 Velite + Turbopack Risk

Next.js 16 defaults to Turbopack. The current `VeliteWebpackPlugin` in `next.config.ts` may not work with Turbopack.

**Fallback strategy** (decided in T-0.2):
- Option A: Separate build script — `"build": "velite build && next build"` in package.json
- Option B: Force Webpack — `turbopack: false` in next.config.ts
- Document chosen approach in ADR-016

---

## 7. Design System

Fully specified in existing documents:
- **DESIGN.md** (268 lines) — Color palette, typography, layout system
- **UIUX.md** (1,288 lines) — Component-level specs
- **디자인.md** (261 lines) — Korean developer reference

No changes needed for Phase 1. Reference these documents during implementation.

---

## 8. Phase 1 Work Breakdown

> Each task (T-X.Y) is sized for a single sub-agent session.
> Dependencies are explicit. Independent tasks can run in parallel.
> File ownership is exclusive per wave to prevent merge conflicts.

### Epic 0: Schema & Config Updates

```
T-0.1  Update velite.config.ts categories + migrate existing content
       - Change CATEGORIES enum: spring/kotlin/java/infra/algorithm/retro
       - Update existing content/posts/ frontmatter to use new categories
         (e.g., backend → spring, career → retro)
       - Remove or rename content directory structure if needed
       - Rebuild .velite/ and verify build passes
       Depends on: nothing
       Files: velite.config.ts, content/posts/**/*.mdx
       Output: velite.config.ts updated, all content valid, .velite/ build passes

T-0.2  Configure build pipeline (Velite + Next.js split build)
       - VeliteWebpackPlugin is incompatible with Turbopack (confirmed via docs:
         "custom webpack() configurations are ignored" in Turbopack mode)
       - Apply split build: "velite build && next build" in package.json
       - Add `output: 'export'` to next.config.ts for SSG
       - Remove VeliteWebpackPlugin from next.config.ts
       - Verify full build produces out/ directory
       - Document in ADR-016
       Depends on: T-0.1
       Files: next.config.ts, package.json
       Output: Split build working, out/ generated, ADR-016 recorded
```

### Epic 1: Content Infrastructure

```
T-1.1  Create src/lib/content.ts
       - Helper functions to read Velite build output
       - getPostsByCategory(), getPostBySlug(), getAllPosts()
       - getProjectBySlug(), getAllProjects()
       - getAllPosts() filters status === 'published' only
       - Sort by publishedAt desc
       - Re-export Velite generated types from .velite/
       Depends on: T-0.1
       Files: src/lib/content.ts
       Output: src/lib/content.ts with typed exports, draft filtering

T-1.2  Create src/lib/metadata.ts
       - Shared metadata generation utilities
       - generatePostMetadata(post) → Next.js Metadata object
       - generateProjectMetadata(project) → Next.js Metadata object
       - Site-wide default metadata constants (site URL: blog.chan99k.dev)
       Depends on: T-1.1
       Files: src/lib/metadata.ts
       Output: src/lib/metadata.ts
```

### Epic 2: Layout & Navigation

```
T-2.1  Create Logo component
       - "chan99k" Bold + "'s" italic navy
       - Optional tagline or subtitle for brand personality (e.g., "Spring/Kotlin Backend")
       - Responsive sizing
       - Link to home
       Depends on: nothing
       Files: src/components/Logo.tsx
       Output: src/components/Logo.tsx

T-2.2  Create Nav component
       - Desktop: horizontal nav links (Blog, Projects, About)
       - Mobile: hamburger menu (Client Component with usePathname)
       - Active route highlighting
       - Logo integrated
       Depends on: T-2.1
       Files: src/components/Nav.tsx
       Output: src/components/Nav.tsx

T-2.3  Create Footer component
       - GitHub link, copyright
       - Minimal design per DESIGN.md
       Depends on: nothing
       Files: src/components/Footer.tsx
       Output: src/components/Footer.tsx

T-2.4  Update layout.tsx
       - Integrate Nav + Footer
       - Remove placeholder content from page.tsx
       Depends on: T-2.2, T-2.3
       Files: src/app/layout.tsx, src/app/page.tsx (placeholder removal)
       Output: src/app/layout.tsx updated
```

### Epic 3: Design System Implementation

```
T-3.1  Add custom typography scale to globals.css @theme
       - Map DESIGN.md font sizes to @theme variables
       - Hero, section, body, caption, code sizes
       - MUST use globals.css @theme block (Tailwind v4, no config file)
       Depends on: nothing
       Files: src/app/globals.css (@theme block only)
       Output: globals.css @theme updated with typography tokens

T-3.2  Verify and complete color token system
       - Verify globals.css light/dark CSS custom properties match DESIGN.md
       - Add any missing semantic tokens
       - Do NOT modify @theme block (T-3.1 owns that)
       - Only touch :root and [data-theme="dark"] / prefers-color-scheme sections
       Depends on: T-3.1 (to avoid globals.css merge conflict)
       Files: src/app/globals.css (custom properties section only)
       Output: globals.css color tokens verified/updated

T-3.3  Implement dark mode manual toggle
       - Replace prefers-color-scheme with data-theme attribute on <html>
       - localStorage persistence
       - ThemeToggle component (Sun/Moon icon, visually prominent per UX review)
       - Respect OS preference as default, user override persists
       - Handle SSR hydration mismatch (suppressHydrationWarning on <html>)
       - FOUC prevention: add blocking inline <script> in layout.tsx <head>
         that reads localStorage and sets data-theme before first paint
       - Integrate ThemeToggle into Nav
       Depends on: T-2.4, T-3.1, T-3.2
       Files: src/components/ThemeToggle.tsx, src/app/globals.css (dark mode selectors),
              src/app/layout.tsx (<html> attributes + inline script), src/components/Nav.tsx (toggle placement)
       Output: ThemeToggle working, no FOUC, dark mode persisted across page loads
```

### Epic 4: Blog Pages

```
T-4.1  Create /blog listing page
       - Display all published posts sorted by date
       - PostCard component: title, summary, category badge, date, reading time
       - Category filter (clickable badges, Client Component if interactive)
       - Category badge may include Korean subtitle for accessibility (e.g., spring → "스프링")
       - PostCard.tsx exported from src/components/ for reuse in T-6.1
       Depends on: T-1.1, T-3.1, T-3.2
       Files: src/app/blog/page.tsx, src/components/PostCard.tsx
       Output: /blog page rendering, PostCard reusable

T-4.2  Create /blog/[slug] detail page
       - Render Velite-compiled MDX (do NOT re-apply rehype-pretty-code — Velite already handles it)
       - Table of contents (from Velite toc field)
       - Post metadata (date, category, tags, reading time)
       - Previous/Next post navigation
       - async generateStaticParams() for SSG
       Depends on: T-1.1, T-1.2, T-4.3
       Files: src/app/blog/[slug]/page.tsx
       Output: /blog/[slug] page rendering with SSG

T-4.3  Create MDX components + mdx-components.tsx
       - Phase 1 minimum set: code block, blockquote, img with caption, callout
       - Create src/components/mdx/ directory for custom components
       - Create mdx-components.tsx at project root (Next.js MDX component registry)
       - Do NOT configure rehype-pretty-code here (already in velite.config.ts)
       Depends on: T-3.1, T-3.2
       Files: src/components/mdx/*, mdx-components.tsx
       Output: MDX components registered and rendering
```

### Epic 5: Project Pages

```
T-5.1  Create /projects listing page
       - ProjectCard component: title, summary, tech stack badges, status
       - Grid or list layout per UIUX.md
       - Category/tech stack labels may include Korean subtitle for consistency with T-4.1
       - ProjectCard.tsx exported from src/components/ for reuse in T-6.1
       Depends on: T-1.1, T-3.1, T-3.2
       Files: src/app/projects/page.tsx, src/components/ProjectCard.tsx
       Output: /projects page rendering, ProjectCard reusable

T-5.2  Create /projects/[slug] detail page
       - MDX rendering (reuse T-4.3 components)
       - Project metadata sidebar (role, team size, dates, links)
       - Highlights section
       - async generateStaticParams() for SSG
       Depends on: T-1.1, T-4.3
       Files: src/app/projects/[slug]/page.tsx
       Output: /projects/[slug] page rendering with SSG
```

### Epic 6: Landing Page

```
T-6.1  Create home page (/)
       - Hero section: name, title, one-liner
       - Featured posts: use PostCard from T-4.1 (featured=true, fallback to latest 2)
       - Featured project: use ProjectCard from T-5.1
       - Brief about blurb with link to /about
       - NO scrollytelling/GSAP in Phase 1
       Depends on: T-1.1, T-2.4, T-4.1 (PostCard), T-5.1 (ProjectCard)
       Files: src/app/page.tsx
       Output: Home page rendering with featured content

T-6.2  Create /about page
       - Professional summary (practitioner tone)
       - Tech stack overview
       - Contact / GitHub links
       Depends on: T-3.1, T-3.2
       Files: src/app/about/page.tsx
       Output: /about page rendering
```

### Epic 7: Deployment & Polish

```
T-7.1  Configure Cloudflare Pages deployment
       - GitHub integration (auto-build on push)
       - Build command: per T-0.2 result (next build or velite && next build)
       - Output directory: out/
       - Custom domain: blog.chan99k.dev
       - Verify next.config.ts has output: 'export' (should be set in T-0.2)
       Depends on: T-0.2
       Files: Cloudflare dashboard config, DNS records
       Output: Deployment pipeline working, blog.chan99k.dev accessible

T-7.2  SEO & meta tags
       - robots.ts (allow all, sitemap reference)
       - sitemap.ts (all published posts + projects)
       - Open Graph tags for posts and projects (via T-1.2 metadata helpers)
       - favicon and social preview image
       Depends on: T-1.2
       Files: src/app/robots.ts, src/app/sitemap.ts, public/og-image.png
       Output: SEO files generated, OG tags on all pages

T-7.3  404 page
       - Custom not-found page matching design system
       Depends on: T-3.1, T-3.2
       Files: src/app/not-found.tsx
       Output: Custom 404 page

T-7.4  Final visual QA
       - Cross-browser check (Chrome, Safari, Firefox)
       - Mobile responsive check
       - Dark mode toggle verification
       - Sample posts render correctly (existing content)
       - Cloudflare Pages deployment verified
       Depends on: all above
       Output: QA checklist completed
```

---

## 9. Task Dependency Graph & Parallelization

### File Ownership Matrix

| File | Owner Task | Read-only By |
|------|-----------|-------------|
| velite.config.ts | T-0.1 | T-0.2 |
| next.config.ts | T-0.2 | T-7.1 |
| content/posts/**/*.mdx | T-0.1 | T-1.1, T-4.1, T-4.2 |
| src/lib/content.ts | T-1.1 | T-4.1, T-4.2, T-5.1, T-5.2, T-6.1 |
| src/lib/metadata.ts | T-1.2 | T-4.2, T-7.2 |
| src/components/Logo.tsx | T-2.1 | T-2.2 |
| src/components/Nav.tsx | T-2.2, T-3.3 | T-2.4 |
| src/components/Footer.tsx | T-2.3 | T-2.4 |
| src/app/layout.tsx | T-2.4, T-3.3 | all pages |
| src/app/globals.css @theme | T-3.1 | T-3.2, all pages |
| src/app/globals.css :root/dark | T-3.2, T-3.3 | all pages |
| src/components/ThemeToggle.tsx | T-3.3 | - |
| src/components/PostCard.tsx | T-4.1 | T-6.1 |
| src/components/ProjectCard.tsx | T-5.1 | T-6.1 |
| src/components/mdx/* | T-4.3 | T-4.2, T-5.2 |
| mdx-components.tsx | T-4.3 | T-4.2, T-5.2 |

### Wave Parallelization Guide

**Wave 1** (4 tasks, no file conflicts):
```
T-0.1  velite.config.ts + content migration
T-2.1  Logo.tsx
T-2.3  Footer.tsx
T-3.1  globals.css @theme typography scale
```

**Wave 2** (4 tasks, depends on Wave 1):
```
T-0.2  Turbopack validation + output:export    ← T-0.1
T-1.1  content.ts helpers                      ← T-0.1
T-2.2  Nav.tsx                                 ← T-2.1
T-3.2  globals.css color tokens                ← T-3.1 (same file, sequential)
```

**Wave 3** (4 tasks, depends on Wave 2):
```
T-1.2  metadata.ts                             ← T-1.1
T-2.4  layout.tsx integration                  ← T-2.2, T-2.3
T-4.3  MDX components + mdx-components.tsx     ← T-3.1, T-3.2
T-6.2  /about page                             ← T-3.1, T-3.2
```

**Wave 4** (5 tasks, depends on Wave 3):
```
T-3.3  Dark mode toggle                        ← T-2.4, T-3.1, T-3.2
T-4.1  /blog listing + PostCard.tsx            ← T-1.1, T-3.1, T-3.2
T-4.2  /blog/[slug] detail                    ← T-1.1, T-1.2, T-4.3
T-5.1  /projects listing + ProjectCard.tsx     ← T-1.1, T-3.1, T-3.2
T-7.2  SEO (robots.ts, sitemap.ts)             ← T-1.2
```

**Wave 5** (4 tasks, depends on Wave 4):
```
T-5.2  /projects/[slug] detail                ← T-1.1, T-4.3
T-6.1  Home page (imports PostCard, ProjectCard) ← T-4.1, T-5.1
T-7.1  Cloudflare Pages deployment             ← T-0.2
T-7.3  404 page                                ← T-3.1, T-3.2
```

**Wave 6** (final):
```
T-7.4  Final QA                                ← all
```

### Key Decisions in Wave Design

1. **T-3.1 → T-3.2 sequential**: Both touch globals.css. T-3.1 owns @theme block, T-3.2 owns :root/dark sections. Sequential avoids merge conflict.
2. **T-3.3 in Wave 4**: Requires T-2.4 (layout.tsx), T-3.1, T-3.2 all complete. Modifies layout.tsx and Nav.tsx.
3. **T-6.1 in Wave 5**: Imports PostCard (T-4.1) and ProjectCard (T-5.1). Must wait for Wave 4.
4. **T-4.3 includes mdx-components.tsx**: Registry file must exist before T-4.2 and T-5.2 render MDX.

---

## 10. Phase 2 Scope (Deferred)

Items moved out of Phase 1 based on CTO/CEO review:

| Item | Reason for Deferral | Prerequisite |
|------|---------------------|--------------|
| AI Mock Interview | Overengineered for Phase 1; Workers + pgvector incompatible | DB infra decision (Neon/Supabase) |
| PostgreSQL + pgvector | No DB needed for static blog | AI interview scope finalized |
| User Authentication | No dynamic features in Phase 1 | DB integration |
| View Count System | Requires Workers API | SSG → SSG + Edge migration |
| Giscus Comments | Client-side only; low priority vs core content | Blog detail page (T-4.2) |
| GSAP ScrollTrigger Landing | Nice-to-have; first-visit only value | Landing page (T-6.1) |
| Leitner Box Repetition | Usage viability uncertain | AI interview system |
| Cmd+K Search Overlay | Needs content volume to be useful | >= 10 published posts |
| GA4 Analytics | Phase 1 success = content publication, not traffic | Blog deployed |

### Phase 2 Domain Plan

| Subdomain | Purpose | Phase |
|-----------|---------|-------|
| blog.chan99k.dev | Technical blog (Phase 1) | 1 |
| interview.chan99k.dev | AI mock interview system | 2 |
| portfolio.chan99k.dev | Project showcase (if separated) | 2+ |
| chan99k.dev | Root — landing or redirect to blog | 2 |

### Phase 2 ADR Backlog

- ADR-016: Cloudflare exit strategy
- ADR-017: Database selection (Neon vs Supabase vs Vercel Postgres)
- ADR-018: Authentication strategy
- ADR-019: AI interview cost ceiling and rate limiting
- ADR-020: Image optimization pipeline
- ADR-021: Deployment mode transition (output:'export' SSG → @opennextjs/cloudflare full-stack)

---

## 11. References

| Document | Purpose |
|----------|---------|
| DESIGN.md | Design system specification (colors, typography, layout) |
| UIUX.md | Component-level UI/UX specs (Figma MCP input) |
| API_DESIGN.md | Full API spec (Phase 2 reference) |
| AI_INTERVIEW_SYSTEM.md | AI interview architecture (Phase 2 reference) |
| WRITING.md | Content authoring guide (frontmatter, workflow) |
| ADR.md | Architecture Decision Records (ADR-001 ~ ADR-015) |
| INFRA.md | Infrastructure topology and deployment pipeline |

---

*Last updated: 2026-06-08*
*Decisions based on: CTO/CEO dual-review synthesis, 12 Q&A items resolved*
*Reviewed by: CTO (CONDITIONAL GO → GO after revisions), Senior Developer (CONDITIONAL GO → GO after revisions)*
