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

> This section is a sketch, not a finalized design.
> Decisions will be made via ADR-017 ~ ADR-020 when Phase 2 begins.

### 2.1 Target Topology

```
                        +------------------+
                        |   GitHub Repo    |
                        +--------+---------+
                                 |
                    +------------+------------+
                    |                         |
                    v                         v
           +----------------+      +-------------------+
           | Cloudflare     |      | Cloudflare        |
           | Pages (SSG)    |      | Workers (Edge)    |
           |                |      |                   |
           | blog.chan99k   |      | /api/* routes     |
           +-------+--------+      | interview.chan99k |
                   |               +--------+----------+
                   |                        |
                   |               +--------+----------+
                   |               |                   |
                   |               v                   v
                   |      +---------------+   +---------------+
                   |      | Cloudflare KV |   | Cloudflare R2 |
                   |      | - view counts |   | - pg_dump     |
                   |      | - ISR cache   |   |   backups     |
                   |      +---------------+   +---------------+
                   |
                   |               +------ Cloudflare Tunnel ------+
                   |               |                               |
                   |               v                               |
                   |      +-------------------+                    |
                   |      | GCP e2-micro      |                    |
                   |      | (US free region)  |                    |
                   |      |                   |                    |
                   |      | PostgreSQL 16     |                    |
                   |      | + pgvector        |                    |
                   |      +-------------------+                    |
                   |                                               |
                   +-----------------------------------------------+
```

### 2.2 New Services (Phase 2)

| Service | Purpose | Free Tier Limit | Estimated Cost |
|---------|---------|----------------|---------------|
| Cloudflare Workers | API routes, SSE streaming | 100K req/day | $0 (within free) |
| Cloudflare KV | View counts, ISR cache | 100K reads/day | $0 (within free) |
| Cloudflare R2 | pg_dump backups | 10GB storage | $0 (within free) |
| Cloudflare Tunnel | GCP VM access without public IP | Free | $0 |
| GCP e2-micro | PostgreSQL + pgvector | Always Free (US region) | $0 |
| Claude API | AI mock interview | Pay-per-token | ~$50+/month (see ADR-019) |

### 2.3 Open Decisions (Phase 2 ADRs)

| ADR | Question | Options | Impact |
|-----|----------|---------|--------|
| ADR-016 | Cloudflare exit strategy | Vercel / Netlify / self-host | Vendor lock-in mitigation |
| ADR-017 | Database hosting | GCP e2-micro / Neon Serverless / Supabase | Cost vs edge latency |
| ADR-018 | Authentication | Cloudflare Access / Supabase Auth / API key | AI interview access control |
| ADR-019 | AI interview cost ceiling | Monthly budget cap, rate limit per session | Claude API spend control |
| ADR-020 | Image optimization | Cloudflare Images / local Sharp / next/image | Build vs runtime optimization |

### 2.4 GCP e2-micro Constraints

| Constraint | Value | Implication |
|-----------|-------|-------------|
| vCPU | 0.25 (shared) | No CPU-intensive tasks (embedding generation → Cloud Run) |
| Memory | 1 GB | PostgreSQL max_connections ~20, shared_buffers ~256MB |
| Disk | 30 GB standard persistent | Sufficient for blog data, tight for large vector indexes |
| Region | us-west1 / us-central1 / us-east1 | Always Free eligible regions only |
| Egress | 1 GB/month (free) | Cloudflare Tunnel minimizes egress |

### 2.5 Environment Variables (Phase 2 Preview)

| Variable | Scope | Notes |
|----------|-------|-------|
| `DATABASE_URL` | Workers (secret) | PostgreSQL connection via Tunnel |
| `ANTHROPIC_API_KEY` | Workers (secret) | Claude API for AI interview |
| `CLOUDFLARE_TUNNEL_TOKEN` | GCP VM | Tunnel daemon auth |
| `KV_NAMESPACE_ID` | Workers binding | View count, ISR cache |
| `R2_BUCKET_NAME` | Workers binding | Backup storage |

---

## 3. Security Considerations

### Phase 1

- No secrets needed (pure static)
- Cloudflare provides DDoS protection, SSL/TLS by default
- `Content-Security-Policy` headers via `_headers` file in Pages output

### Phase 2

- API key protection for Claude API (Cloudflare Workers secrets)
- Rate limiting on AI interview endpoints
- Cloudflare Access or API key auth for interview system
- PostgreSQL accessible only via Tunnel (no public IP)
- R2 bucket: private, no public access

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
| DB health | pg_stat_activity via Tunnel |
| Claude API spend | Anthropic usage dashboard |
| Backup verification | R2 object listing + cron check |

---

## 5. Disaster Recovery

### Phase 1

- **Source of truth**: GitHub repository (code + content)
- **Recovery**: Re-deploy from GitHub (< 5 min)
- **Data loss risk**: None (no database, no user data)

### Phase 2 (Preview)

- **Database**: pg_dump → R2 daily (Cloudflare Workers Cron)
- **Recovery**: Provision new e2-micro, restore from R2
- **RTO**: ~30 min (VM provisioning + restore)
- **RPO**: 24 hours (daily backup)

---

*Last updated: 2026-06-08*
*Phase 1: Detailed / Phase 2: Blueprint only — finalize via ADR-016~020*
