# DESIGN.md — chan99k's blog

> Light/dark dual-mode. Navy-Charcoal palette. Pretendard headings with JetBrains Mono labels.
> Technical yet warm and humanistic. Atmospheric Minimalism aesthetic, fully re-specced.
>
> **AGENTS: Always read this file before making any visual or UI changes.**
> **Do not deviate from these specs without explicit user approval.**

---

## 1. Color Palette

### 1-1. Light Mode

| Token                 | Value                    | Usage                                    |
|-----------------------|--------------------------|------------------------------------------|
| `--bg-base`           | `#FCFDFF`                | Page background (0.5-drop navy tint)     |
| `--bg-surface`        | `#FFFFFF`                | Cards, modals, nav surface               |
| `--bg-subtle`         | `#F5F7FC`                | Hover states, blockquotes                |
| `--text-primary`      | `#1E2231`                | Main body text                           |
| `--text-secondary`    | `#6B7280`                | Dates, metadata, subtitles               |
| `--text-muted`        | `#9CA3AF`                | Placeholders, disabled states            |
| `--accent`            | `#1B2B5E`                | Navy accent (links, highlights)          |
| `--border`            | `rgba(27,43,94,0.09)`    | Card borders                             |
| `--border-subtle`     | `rgba(27,43,94,0.06)`    | Section dividers                         |

### 1-2. Dark Mode

| Token                 | Value                     | Usage                                   |
|-----------------------|---------------------------|-----------------------------------------|
| `--bg-base`           | `#171C2A`                 | Page background                         |
| `--bg-surface`        | `#1E2231`                 | Cards, modals, nav surface              |
| `--bg-subtle`         | `#252B3B`                 | Hover states, blockquotes               |
| `--text-primary`      | `#F0EDE6`                 | Main body text (cream)                  |
| `--text-secondary`    | `rgba(240,237,230,0.6)`   | Dates, metadata                         |
| `--text-muted`        | `rgba(240,237,230,0.35)`  | Placeholders, disabled states           |
| `--accent`            | `#7B9FD4`                 | Navy accent (lightened for dark bg)     |
| `--border`            | `rgba(255,255,255,0.08)`  | Card borders                            |
| `--border-subtle`     | `rgba(255,255,255,0.05)`  | Section dividers                        |

---

## 2. Typography

### 2-1. Font Stack

```css
--font-heading: 'Pretendard Variable', 'IBM Plex Sans KR', sans-serif;
--font-label:   'JetBrains Mono', 'IBM Plex Sans KR', monospace;
--font-body:    'Pretendard', 'IBM Plex Sans KR', sans-serif;
--font-code:    'JetBrains Mono', monospace;
```

- **Pretendard Variable** - every heading: page titles, post and card titles, in-post h2 to h4,
  section headings. It carries Korean glyphs natively, so Korean and Latin titles share one face
  and one weight axis (45 to 920)
- **JetBrains Mono** (`--font-label`) - short UI labels, nav and tab labels, dates, reading time,
  category badges, `// comment` labels, logo, table headers (core developer identity)
- **JetBrains Mono** (`--font-code`) - code blocks and inline code
- **IBM Plex Sans KR** - Korean fallback for the label and body stacks, and the safety fallback for
  headings if Pretendard Variable fails to load
- **Pretendard** - body text (optimised for readability)

Serving: Pretendard Variable is self-hosted from the official dynamic subset
(`src/fonts/pretendard-variable/`, 92 unicode-range slices, OFL, `pretendard@1.3.9`). The browser
downloads only the slices a page uses. No external CDN.

> **2026-10-27 (Q-C-126)**: headings moved from JetBrains Mono to Pretendard Variable. The earlier
> exception (Korean titles fall back to `--font-body`) is gone, because the heading face now has
> Korean glyphs. If the heading face is ever changed to one without Korean glyphs, bring the
> exception back.

### 2-2. Type Scale

| Context         | Size     | Weight | Font             | Notes                   |
|-----------------|----------|--------|------------------|-------------------------|
| Hero heading    | 48–56px  | 700    | `--font-heading` | letter-spacing: -0.03em |
| Section heading | 34–36px  | 700    | `--font-heading` | letter-spacing: -0.02em |
| Post title      | 24px     | 700    | `--font-heading` |                         |
| Nav link        | 12–13px  | 400    | `--font-label`   |                         |
| Body            | 16px     | 400    | `--font-body`    | line-height: 1.75       |
| Meta / label    | 10–11px  | 400    | `--font-label`   | letter-spacing: 0.08em  |
| Code block      | 14px     | 400    | `--font-code`    |                         |

---

## 3. Logo System

### 3-1. HTML Structure

```html
<span class="logo logo-light">chan99k<span class="apos-s">'s</span></span>
<span class="logo logo-dark">chan99k<span class="apos-s">'s</span></span>
```

### 3-2. CSS

```css
/* Shared styles */
.logo {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 700;
  font-style: normal;
  letter-spacing: -0.02em;
  line-height: 1;
}
.logo .apos-s {
  font-weight: 400;
  font-style: italic;
}

/* Light version */
.logo-light         { color: #1E2231; }
.logo-light .apos-s { color: #1B2B5E; }

/* Dark version */
.logo-dark          { color: #F0EDE6; }
.logo-dark .apos-s  { color: #7B9FD4; }
```

### 3-3. Size Scale

| Context    | Size  |
|------------|-------|
| Nav        | 18px  |
| Card       | 24px  |
| Page title | 32px  |

---

## 4. Layout

### 4-1. Principles

- Content max-width: `860px`
- Landing full-screen sections: `100vw × 100vh`
- Padding: `48px` (desktop) / `24px` (mobile)

### 4-2. Landing Page (Scrollytelling)

```
+---------------------------------------------------+
|  NAV  chan99k's              blog projects about  |
+---------------------------------------------------+
|                                                   |
|         [ AI Interview Chat Interface ]           |
|           occupies full initial viewport          |
|                                                   |
+-- scroll -----------------------------------------+
|                                                   |
|  // chan99k is a                                  |
|  Backend developer,      <- GSAP ScrollTrigger   |
|  someone who documents,     pin + scrub           |
|  & someone who digs deep.   per-line reveal       |
|                                                   |
+-- scroll -----------------------------------------+
|                                                   |
|  PROJECT SHOWCASE                                 |
|  +---------------------------------------------+  |
|  |  [Project A]  full-screen per project        |  |
|  |  scroll snap transition between projects     |  |
|  |  [summary card] -> overview -> full post     |  |
|  +---------------------------------------------+  |
|                                                   |
+---------------------------------------------------+
```

**Implementation**: GSAP ScrollTrigger
- `pin: true` + `scrub: true` — scroll-position-driven animation
- About Me section: per-line sequential text reveal
- Project Showcase: full-screen sections with scroll snap

### 4-3. Blog Layout (majority of pages)

```
+---------------------------------------------------+
|  NAV                                              |
+---------------------------------------------------+
|                                                   |
|  +---------------------------+  +--------------+  |
|  |  POST LIST / CONTENT      |  |  SIDEBAR     |  |
|  |                           |  |  Categories  |  |
|  |                           |  |  Tags        |  |
|  |                           |  |  Recent      |  |
|  |                           |  |  TOC         |  |
|  +---------------------------+  +--------------+  |
|                                                   |
+---------------------------------------------------+
```

---

## 5. Components

### 5-1. Navigation

- Background: `--bg-surface` + `backdrop-filter: blur(8px)` (sticky)
- Logo: 18px, `.logo-light` / `.logo-dark` depending on mode
- Links: `--font-label` 12px, `--text-secondary`
- Mobile: hamburger → slide drawer

### 5-2. Post Card

```
+-------------------------------------------+
|  Category tag                             |
|  Title  (Pretendard Variable 700, 18px)   |
|  Summary 1–2 lines  (Pretendard 400, 14px)|
|  Date · Read time · View count            |
+-------------------------------------------+
```

- background: `--bg-surface`
- border: `1px solid var(--border)` / border-radius: `6px`
- hover: transition to `--bg-subtle` + `translateY(-2px)` (100ms ease)

### 5-3. Code Block

- Background: `#1E2231` (same for both modes — code is always dark)
- Font: `'JetBrains Mono'` 14px
- Language label: top-right corner, `--text-muted`

---

## 6. Personality & Micro-interactions

### 6-1. Copywriting Style

- Code comment patterns in UI copy: `// chan99k is a`, `/* someone who documents */`
- Conversational Korean mixed in, speaking directly to the reader
- Honest account of failures and the process of solving them

### 6-2. Micro-interactions

- Link hover: transition to `--accent` + underline offset animation
- Card hover: subtle lift `translateY(-2px)` + shadow increase
- Tag hover: background fill transition
- Post scroll progress bar: top of page, navy colour

### 6-3. Personality Elements (backlog)

- ASCII diagram-style section dividers
- Inline visualisation in technical posts (Mermaid / D3.js)

---

## 7. Infrastructure

| Role             | Tool                                                              |
|------------------|-------------------------------------------------------------------|
| Static hosting   | Cloudflare Pages                                                  |
| Serverless       | Cloudflare Workers                                                |
| Domain           | Cloudflare (already owned)                                        |
| Object storage   | Cloudflare R2 (DB backup, 10 GB free, zero egress)               |
| Database         | PostgreSQL on GCP e2-micro (US Always Free regions only)          |
| DB tunnel        | Cloudflare Tunnel (no static IP required)                         |
| DB backup        | `pg_dump` → R2                                                    |

> **CRITICAL**: GCP e2-micro Always Free applies to `us-west1` / `us-central1` / `us-east1` only.
> Seoul region (`asia-northeast3`) is **NOT free** — past zero billing was masked by $300 trial credits.

---

## 8. Tech Stack

| Layer          | Technology                       |
|----------------|----------------------------------|
| Framework      | Astro (SSG + SSR hybrid)         |
| Interactivity  | React (islands architecture)     |
| Styling        | Tailwind CSS                     |
| Animation      | GSAP ScrollTrigger               |
| Comments       | Giscus (GitHub Discussions)      |
| Search         | Cmd+K (fuse.js / pagefind)       |
| AI Interview   | Claude API (Anthropic)           |
| View counts    | Workers KV or PostgreSQL         |
| Review email   | Leitner Box + Workers Cron       |

---

## Revision History

| Date       | Changes                                                                                                     |
|------------|-------------------------------------------------------------------------------------------------------------|
| 2026-06-08 | Full redesign. Navy-Charcoal palette, JetBrains Mono-led typography, dual-mode logo, bg `#FCFDFF` confirmed. |
| 2026-10-27 | Headings to Pretendard Variable (self-hosted dynamic subset); JetBrains Mono kept for labels, dates, logo, code (`--font-label`, `--font-code`). |
