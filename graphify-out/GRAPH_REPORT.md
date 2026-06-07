# Graph Report - .  (2026-06-08)

## Corpus Check
- Corpus is ~1,023 words - fits in a single context window. You may not need a graph.

## Summary
- 88 nodes · 77 edges · 20 communities (10 shown, 10 thin omitted)
- Extraction: 91% EXTRACTED · 9% INFERRED · 0% AMBIGUOUS · INFERRED: 7 edges (avg confidence: 0.88)
- Token cost: 3,847 input · 3,256 output

## Community Hubs (Navigation)
- [[_COMMUNITY_TypeScript Compiler Config|TypeScript Compiler Config]]
- [[_COMMUNITY_Project Metadata & Config|Project Metadata & Config]]
- [[_COMMUNITY_Package Scripts|Package Scripts]]
- [[_COMMUNITY_Font Strategy & UI|Font Strategy & UI]]
- [[_COMMUNITY_Dev Dependencies|Dev Dependencies]]
- [[_COMMUNITY_Runtime Dependencies|Runtime Dependencies]]
- [[_COMMUNITY_App Layout Components|App Layout Components]]
- [[_COMMUNITY_ESLint Rules|ESLint Rules]]
- [[_COMMUNITY_TypeScript IncludeExclude|TypeScript Include/Exclude]]
- [[_COMMUNITY_Next.js Config|Next.js Config]]
- [[_COMMUNITY_PostCSSTailwind|PostCSS/Tailwind]]
- [[_COMMUNITY_ESLint Config File|ESLint Config File]]
- [[_COMMUNITY_Readme|Readme]]
- [[_COMMUNITY_File Icon|File Icon]]
- [[_COMMUNITY_Vercel Logo|Vercel Logo]]
- [[_COMMUNITY_Next.js Logo|Next.js Logo]]
- [[_COMMUNITY_Globe Icon|Globe Icon]]
- [[_COMMUNITY_Window Icon|Window Icon]]

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 16 edges
2. `chan99k-blog Next.js Project` - 6 edges
3. `Root Layout Component` - 6 edges
4. `scripts` - 5 edges
5. `Next.js 16.2.7 Framework` - 5 edges
6. `Korean Fallback Font Strategy` - 4 edges
7. `Pretendard Font Package` - 3 edges
8. `TypeScript Path Alias @/*` - 3 edges
9. `JetBrains Mono Font` - 3 edges
10. `paths` - 2 edges

## Surprising Connections (you probably didn't know these)
- `Next.js Breaking Changes Warning` --rationale_for--> `Next.js 16.2.7 Framework`  [EXTRACTED]
  AGENTS.md → package.json
- `TypeScript Configuration` --references--> `Next.js 16.2.7 Framework`  [EXTRACTED]
  tsconfig.json → package.json
- `Next.js Configuration` --conceptually_related_to--> `Next.js 16.2.7 Framework`  [EXTRACTED]
  next.config.ts → package.json
- `Next.js Environment Type Definitions` --references--> `Next.js 16.2.7 Framework`  [EXTRACTED]
  next-env.d.ts → package.json
- `Pretendard Font Package` --participate_in--> `Korean Fallback Font Strategy`  [INFERRED]
  package.json → src/app/layout.tsx

## Hyperedges (group relationships)
- **Next.js App Architecture** — nextjs_framework, root_layout, home_page, next_config, tsconfig_config [EXTRACTED 1.00]
- **Font Configuration System** — jetbrains_mono_font, ibm_plex_sans_kr_font, pretendard_font, font_strategy_korean_fallback [EXTRACTED 1.00]
- **Build and Development Toolchain** — nextjs_framework, tailwind_css, postcss_config, eslint_config, tsconfig_config, velite_build_tool [EXTRACTED 1.00]
- **Code Quality Enforcement** — eslint_config, eslint_next_vitals, eslint_next_typescript, tsconfig_config [EXTRACTED 1.00]
- **Static Assets Collection** — file_svg_icon, vercel_svg_logo, next_svg_logo, globe_svg_icon, window_svg_icon [EXTRACTED 1.00]

## Communities (20 total, 10 thin omitted)

### Community 0 - "TypeScript Compiler Config"
Cohesion: 0.12
Nodes (17): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+9 more)

### Community 1 - "Project Metadata & Config"
Cohesion: 0.17
Nodes (12): AGENTS.md Next.js Warning Document, chan99k-blog Next.js Project, CLAUDE.md Agent Configuration, Next.js Configuration, Next.js Environment Type Definitions, Next.js Breaking Changes Warning, Next.js 16.2.7 Framework, Package Configuration (+4 more)

### Community 2 - "Package Scripts"
Cohesion: 0.22
Nodes (8): name, private, scripts, build, dev, lint, start, version

### Community 3 - "Font Strategy & UI"
Cohesion: 0.33
Nodes (9): Korean Fallback Font Strategy, Home Page Component, IBM Plex Sans KR Font, JetBrains Mono Font, Pretendard Font Package, Root Layout Component, Site Metadata, TypeScript Configuration (+1 more)

### Community 4 - "Dev Dependencies"
Cohesion: 0.25
Nodes (8): devDependencies, eslint, eslint-config-next, @types/node, @types/react, @types/react-dom, typescript, velite

### Community 5 - "Runtime Dependencies"
Cohesion: 0.29
Nodes (7): dependencies, @fontsource/pretendard, next, react, react-dom, tailwindcss, @tailwindcss/postcss

### Community 6 - "App Layout Components"
Cohesion: 0.40
Nodes (3): ibmPlexSansKR, jetbrainsMono, metadata

### Community 7 - "ESLint Rules"
Cohesion: 0.67
Nodes (3): ESLint Configuration, ESLint Next.js TypeScript Config, ESLint Next.js Core Web Vitals Config

## Knowledge Gaps
- **59 isolated node(s):** `config`, `name`, `version`, `private`, `dev` (+54 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `compilerOptions` connect `TypeScript Compiler Config` to `TypeScript Include/Exclude`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Why does `devDependencies` connect `Dev Dependencies` to `Package Scripts`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Why does `dependencies` connect `Runtime Dependencies` to `Package Scripts`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `Root Layout Component` (e.g. with `Korean Fallback Font Strategy` and `TypeScript Path Alias @/*`) actually correct?**
  _`Root Layout Component` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `config`, `name`, `version` to the rest of the system?**
  _59 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `TypeScript Compiler Config` be split into smaller, more focused modules?**
  _Cohesion score 0.11764705882352941 - nodes in this community are weakly interconnected._