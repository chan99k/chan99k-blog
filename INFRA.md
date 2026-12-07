# INFRA.md — chan99k's Blog Infrastructure

> Phase 1 deployment architecture (detailed) + Phase 2 blueprint (sketch).
> Single source of truth for network topology, environment variables, and deployment pipeline.

---

## 1. Phase 1 Architecture — Static Blog

### 1.1 Topology

```
                    +------------------+
                    |   GitHub Repo    |
                    | chan99k-blog     |
                    +--------+---------+
                             |
                         push to main
                             |
                             v
                    +------------------+
                    | Cloudflare Pages |
                    | Build & Deploy   |
                    |                  |
                    | Build cmd:       |
                    |  (see 1.3)       |
                    | Output: out/     |
                    +--------+---------+
                             |
                    static HTML/CSS/JS
                             |
                             v
               +----------------------------+
               |    Cloudflare CDN Edge      |
               |                            |
               |  blog.chan99k.dev           |
               |  (CNAME → pages.dev)       |
               +----------------------------+
                             |
                             v
                        End Users
```

### 1.2 Domain Configuration

> 2026-08-15 갱신 (ADR-034). 블로그와 AI 면접이 **하나의 Worker, 하나의 호스트네임**으로
> 합쳐졌다. `interview.chan99k.dev`는 노출 전에 폐기됐다.
> 아래 Target 열은 전환 완료 후의 목표 상태이며, 도메인 전환은 아직 미실행이다.

| Subdomain | Target | Phase | Purpose |
|-----------|--------|-------|---------|
| `blog.chan99k.dev` | Cloudflare Workers (static assets + `/api/*`) | 1 | Technical blog + AI mock interview |
| `chan99k.dev` | Redirect → blog.chan99k.dev | 1 | Root redirect |
| ~~`interview.chan99k.dev`~~ | 폐기 (ADR-034) | — | 단일 오리진으로 흡수 |
| `portfolio.chan99k.dev` | TBD | 2+ | Project showcase (if separated) |

**DNS Records (Phase 1)**:

```
blog.chan99k.dev    CNAME    <project>.pages.dev
chan99k.dev         URL redirect → https://blog.chan99k.dev (Cloudflare Page Rule or Redirect Rule)
```

> All DNS managed via **Cloudflare Registrar** (domain purchased on Cloudflare).
> Pages project and domain are in the same Cloudflare account — custom domain binding is automatic.

### 1.3 Build Pipeline

Build command depends on T-0.2 (Turbopack compatibility) result:

**Option A — Turbopack compatible (VeliteWebpackPlugin works)**:
```
Build command:   next build
Output dir:      out/
```

**Option B — Separate build (Velite + Next.js split)**:
```
Build command:   velite build && next build
Output dir:      out/
```

**Option C — Force Webpack**:
```
Build command:   next build
Output dir:      out/
next.config.ts:  turbopack: false
```

### 1.4 Environment Variables

**Phase 1**: No server-side env vars needed (pure SSG).

| Variable | Scope | Value | Notes |
|----------|-------|-------|-------|
| `NODE_VERSION` | Cloudflare Pages build | `22` | LTS version for Next.js 16 |
| `NEXT_PUBLIC_SITE_URL` | Build time | `https://blog.chan99k.dev` | Used in metadata, sitemap, OG tags |

### 1.5 Deployment Options (undecided — choose at T-7.1)

| Method | Pros | Cons |
|--------|------|------|
| **A. GitHub Integration** | Zero config after setup, auto-deploy on push | Limited build customization |
| **B. Manual wrangler** | Full control, local preview | Manual step, no auto-deploy |
| **C. GitHub Actions** | Custom CI/CD, test before deploy | More setup, YAML maintenance |

> Decision deferred to T-7.1. GitHub Integration (A) is the simplest starting point.

### 1.6 Static Assets

| Asset Type | Location | Served From |
|-----------|----------|-------------|
| MDX images | `public/static/` | Cloudflare CDN (via Pages) |
| Fonts (JetBrains Mono, Pretendard latin) | `src/fonts/` (self-host) | `next/font/local`, bundled into `_next/static/media` |
| Fonts (Pretendard Variable, IBM Plex Sans KR) | `src/fonts/` (self-host, unicode-range CSS) | CSS imported in `layout.tsx`, bundled into `_next/static/media` |
| Favicon, OG image | `public/` | Cloudflare CDN |

### 1.7 Cost (Phase 1)

| Service | Tier | Monthly Cost |
|---------|------|-------------|
| Cloudflare Pages | Free (500 builds/month) | $0 |
| Cloudflare DNS | Included with registrar | $0 |
| chan99k.dev domain | Annual renewal | ~$10/year |
| **Total** | | **~$0.83/month** |

---

## 2. Phase 2 Blueprint — Dynamic Features

> Revised 2026-12-04 to match ADR-044 (write API on K3s), ADR-045 (no vector store), ADR-046 and ADR-049 (chat and invite Durable Objects).
> The earlier sketch (GCP e2-micro + PostgreSQL 16 + pgvector, pg_dump backups to R2) is superseded:
> the blog runs no database, no pgvector and no Redis. Static pages and the AI interview Worker stay on Cloudflare.

### 2.1 Target Topology

```
  browser  (blog.chan99k.dev, one origin)
        |
        |  Cloudflare Access: /write*, /admin*, /interview*, /api/admin/*  (owner only)
        v
  +------------------------------------------------+
  | Cloudflare Worker  (interview-worker)          |   stays on Cloudflare
  |  - static assets, Next SSG output (ADR-034)    |
  |  - AI interview + invite chat API              |
  |  - KV: KEYS SESSIONS COUNTERS CORPUS DRILLS    |
  |  - DO: EgressRelay InviteState ChatBudget      |
  |  - proxies /api/admin/* to K3s (ADR-044)       |
  +------------------------+-----------------------+
                           |  blog-only Access service token
                           v
               Cloudflare Tunnel  (api.chan99k.dev)
                           |
                           v
  +------------------------------------------------+
  | OCI Chuncheon chan99k-apps, K3s apps           |
  | (single node)                                  |
  |   blog write API: 1 stateless container        |
  |   - no database                                |
  |   - only secret: GitHub fine-grained PAT       |
  |     (SealedSecret, this repo, Contents+Actions)|
  |   - verifies Access JWT aud                    |
  +------------------------+-----------------------+
                           |  GitHub API
                           v
  GitHub: commit to main / workflow_dispatch
                           |
                           v
  GitHub Actions `deploy`: build -> wrangler deploy -> CORPUS KV upload (ADR-048)
```

If the K3s node goes down, only writing and publishing stop. Reads keep being served by Cloudflare,
and post sources live in git, so nothing is lost with the node (ADR-044, Consequences).

### 2.2 Services (Phase 2)

| Service | Role | Basis |
|---------|------|-------|
| Cloudflare Worker + Static Assets | Pages, interview and invite chat API, `/api/admin/*` proxy | Serving today (ADR-034) |
| Cloudflare KV | Invite keys, sessions, counters, CORPUS (published-only sources), drills | Bound in the wrangler template |
| Cloudflare Durable Objects | `EgressRelay` (ADR-042), `InviteState` (ADR-049), `ChatBudget` (ADR-046) | Bound in the wrangler template (chat itself is behind `CHAT_ENABLED`, default off) |
| Cloudflare Access | Owner login; blog-only service token for Worker -> K3s | Planned (ADR-044 decision 6) |
| Cloudflare Tunnel + `api.chan99k.dev` | Worker -> K3s write API | Planned (ADR-044; none existed on 2026-11-30) |
| K3s `apps` on OCI `chan99k-apps` | Blog write API container (OCI Always Free A1) | Planned (ADR-044, C9K-479) |
| GitHub Actions `deploy` | Build and deploy the main head, owner-run | ADR-048 (merged in #70) |
| Claude API (via AI Gateway) | AI interview and invite chat | Budget per ADR-045 decision 6 |

### 2.3 Decisions (Phase 2 ADRs)

| Topic | Decision | ADR |
|-------|----------|-----|
| Database | None. Post source of truth is the git file (frontmatter); the write API is stateless | ADR-044 (rejects a DB source of truth; ADR-027, the GCP e2-micro PostgreSQL plan, is still marked 확정 in `ADR.md`) |
| Vector store / RAG | None for now. Chat and interview read a CORPUS KV list and fetch bodies with a tool | ADR-045; ADR-047 (proposed) compares Vectorize and Redis Vector Set for when it is turned on |
| Redis | Rejected. Access verifies the JWT and revocation uses KV `revoked` | ADR-044 |
| Authentication | Owner: Cloudflare Access, rechecked in the Worker and on K3s (JWT aud). Reviewer: invite link | ADR-036, ADR-044 |
| AI cost ceiling | Counted in real tokens; chat 10,000 KRW + interview 5,000 KRW per month, 15,000 KRW total | ADR-045, ADR-046 |
| Deployment | GitHub Actions `workflow_dispatch`, run by the owner; push does not deploy | ADR-044, ADR-048 |
| Cloudflare exit | Exit plan and mitigation | ADR-028 |
| Image upload and optimization | Open. ADR-044 hands image upload to implementation | ADR-044 |

The ADR-016 ~ ADR-020 numbers in the earlier sketch never matched `ADR.md` (those numbers are UI wave records).

### 2.4 K3s Write API Constraints

| Constraint | Value | Source |
|-----------|-------|--------|
| Writable paths | `content/posts/**/*.md` only; path escape and `.mdx` rejected | ADR-044 decision 7 |
| Server-side guards | Size cap, CSRF protection, a single fixed workflow, rate limit | ADR-044 decision 7 |
| State | None in the container; GitHub is the store | ADR-044 decision 5 |
| Ingress | Tunnel only, behind the blog-only Access service token | ADR-044 decision 6 |

### 2.5 Secrets and Variables (Phase 2 Preview)

Names and placement are not fixed yet; this lists what has to exist. The "Where" column is a working assumption.

| What | Where | Notes |
|------|-------|-------|
| GitHub fine-grained PAT | K3s SealedSecret | This repo only, Contents and Actions write |
| Access service token (client id + secret) | Worker secret | Worker -> K3s, blog-only |
| Access AUD for `api.chan99k.dev` | K3s env | JWT aud check on the write API |
| Tunnel credentials | K3s (cloudflared) | Cluster setup belongs to the `infra` repo |
| Existing Worker variables | GitHub environment `production` | `CLOUDFLARE_API_TOKEN`, `ACCESS_AUD`, `KV_*_ID` etc., see `.claude/rules/git.md` |

---

## 3. Security Considerations

### Phase 1

- No secrets needed (pure static)
- Cloudflare provides DDoS protection, SSL/TLS by default
- `Content-Security-Policy` headers via `_headers` file in Pages output

### Phase 2

- API key protection for Claude API (Cloudflare Workers secrets)
- Rate limiting on AI interview and chat endpoints (per-invite Durable Object, ADR-046, ADR-049)
- Owner: Cloudflare Access; reviewer: invite link (ADR-036)
- K3s write API reachable only via Tunnel with the blog-only Access service token; K3s verifies the JWT aud (ADR-044)
- GitHub PAT scoped to this repo (Contents, Actions), stored as a SealedSecret
- Online writes limited to `.md`; `.mdx` (JSX execution) is edited on the Mac only (ADR-044)

---

## 4. Monitoring & Observability

### Phase 1

| What | How | Cost |
|------|-----|------|
| Build failures | Cloudflare Pages dashboard / GitHub notifications | $0 |
| Uptime | Cloudflare analytics (built-in) | $0 |
| Performance | Lighthouse CI (optional, GitHub Actions) | $0 |

### Phase 2 (Preview)

| What | How |
|------|-----|
| API errors | Cloudflare Workers analytics |
| Write API health | K3s pod status (inside the tailnet) |
| Claude API spend | Anthropic usage dashboard, `/write/ops` chat ledger |
| Deploy result | GitHub Actions `deploy` run status |

---

## 5. Disaster Recovery

### Phase 1

- **Source of truth**: GitHub repository (code + content)
- **Recovery**: Re-deploy from GitHub (< 5 min)
- **Data loss risk**: None (no database, no user data)

### Phase 2 (Preview)

- **Database**: None (ADR-044). The pg_dump → R2 plan for GCP e2-micro is superseded
- **Content**: git is the source of truth; a lost K3s node loses no posts
- **Recovery**: Redeploy the write API container on K3s and re-seal the PAT. Until then only writing and publishing stop; reads stay on Cloudflare
- **Cloudflare state**: KV and Durable Objects are Cloudflare-managed; CORPUS KV is rebuilt by the next deploy

---

*Last updated: 2026-12-04*
*Phase 1: Detailed / Phase 2: Revised to ADR-044~048 (no DB, write API on K3s)*
