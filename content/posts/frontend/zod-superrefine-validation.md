---
title: "Zod superRefine을 활용한 계층적 태그 검증"
summary: "Zod의 superRefine은 복잡한 커스텀 유효성 검증 로직을 구현할 때 사용하는 메서드다. 단순한 boolean 반환이 아니라 검증 컨텍스트(ctx)를 통해 여러 개의 이슈를 개별적으로 보고할 수 있어, 여러 필드나 조건을 한 번에 검증해야 하는 경우에 유용하다."
publishedAt: 2026-03-05
category: frontend
tags: ["typescript", "zod"]
status: draft
source: "vault:01-Projects/blog/260305-BLOG-01-zod-superRefine-validation.md"
---
## 개요

Zod의 `superRefine`은 복잡한 커스텀 유효성 검증 로직을 구현할 때 사용하는 메서드다. 단순한 boolean 반환이 아니라 검증 컨텍스트(`ctx`)를 통해 여러 개의 이슈를 개별적으로 보고할 수 있어, 여러 필드나 조건을 한 번에 검증해야 하는 경우에 유용하다.

## refine vs superRefine

Zod는 두 가지 커스텀 검증 메서드를 제공한다:

```typescript
// .refine() - boolean 반환
z.string().refine((val) => val.length > 5, {
  message: "String must be longer than 5 characters"
});

// .superRefine() - ctx.addIssue()로 여러 이슈 추가 가능
z.object({ ... }).superRefine((data, ctx) => {
  if (condition1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Error 1"
    });
  }
  if (condition2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Error 2"
    });
  }
});
```

**주요 차이점:**

| 특성 | refine() | superRefine() |
|------|----------|---------------|
| 반환값 | boolean | void (ctx 직접 조작) |
| 에러 개수 | 1개 (true/false) | 다수 가능 (ctx.addIssue 반복 호출) |
| 에러 위치 지정 | 제한적 | path를 통해 정확한 위치 지정 가능 |
| 복잡한 검증 | 불편 | 적합 |

## 실제 사용 예시: 블로그 태그 계층 검증

### 요구사항

Astro 블로그에서 PARA 방법론 기반의 계층적 태그 시스템을 구현했다:

- **1tier**: Projects / Areas / Resources / Archives (고정)
- **2tier**: 각 1tier마다 허용된 하위 카테고리 (고정)
- **3tier+**: 자유 형식 (제약 없음)

태그 형식: `1tier/2tier/3tier/...`

예시:
- `Areas/개발/TypeScript` ✅
- `Projects/blogs/astro` ✅
- `InvalidTier/test` ❌ (1tier가 유효하지 않음)
- `Areas/invalid-category` ❌ (2tier가 유효하지 않음)

### 왜 enum이나 refine이 아닌 superRefine인가?

**1. z.enum의 한계**

```typescript
// ❌ 이렇게는 불가능
const tagSchema = z.enum([
  'Areas/개발',
  'Areas/architecture',
  'Projects/blogs',
  // ...
]);
```

문제:
- 3tier 이상의 자유 형식 태그를 허용할 수 없음
- 모든 가능한 조합을 하드코딩해야 함
- YAML frontmatter에서는 TypeScript 타입을 참조할 수 없음

**2. refine의 한계**

```typescript
// ❌ 여러 에러를 한 번에 보고하기 어려움
const tagSchema = z.array(z.string()).refine((tags) => {
  return tags.every(tag => {
    const tier1 = tag.split('/')[0];
    return tier1Names.includes(tier1);
  });
}, { message: "Invalid tag tier" });
```

문제:
- 여러 태그가 동시에 잘못되어도 하나의 에러 메시지만 출력
- 어떤 태그가 어떻게 잘못되었는지 구체적으로 알 수 없음

**3. superRefine의 해결책**

```typescript
// ✅ 각 태그의 각 계층을 개별적으로 검증하고 보고
const tagSchema = z.array(z.string()).superRefine((tags, ctx) => {
  for (const tag of tags) {
    // 각 태그마다 개별 검증
    // 각 문제마다 ctx.addIssue() 호출
  }
});
```

### 구현 코드

#### tag-taxonomy.ts

```typescript
/**
 * Tag taxonomy based on PARA methodology.
 *
 * - 1tier: PARA categories (Projects / Areas / Resources / Archives)
 * - 2tier: predefined children per PARA category
 * - 3tier+: free-form (no validation)
 */

export type TierColor = 'blue' | 'violet' | 'emerald' | 'amber' | 'rose' | 'teal';

export interface Tier1Category {
    color: TierColor;
    children: string[];
}

export const TAG_TAXONOMY: Record<string, Tier1Category> = {
    Projects: {
        color: 'teal',
        children: ['blogs', 'giftify'],
    },
    Areas: {
        color: 'blue',
        children: ['개발', 'architecture', 'infra'],
    },
    Resources: {
        color: 'amber',
        children: ['translations'],
    },
    Archives: {
        color: 'rose',
        children: ['TIL', 'thoughts'],
    },
} as const;
```

#### content/config.ts

```typescript
import { defineCollection, z } from 'astro:content';
import { TAG_TAXONOMY } from '../data/tag-taxonomy';

const tagSchema = z.array(z.string()).default([]).superRefine((tags, ctx) => {
    const tier1Names = Object.keys(TAG_TAXONOMY);

    for (const tag of tags) {
        const segments = tag.split('/');
        const tier1 = segments[0];

        // 1tier 검증
        if (!tier1Names.includes(tier1)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Invalid 1tier tag "${tier1}". Must be one of: ${tier1Names.join(', ')}`,
            });
            continue; // 1tier가 잘못되면 2tier 검증 불필요
        }

        // 2tier 검증 (존재하는 경우에만)
        if (segments.length >= 2) {
            const tier2 = segments[1];
            const validTier2 = TAG_TAXONOMY[tier1].children;
            if (!validTier2.includes(tier2)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: `Invalid 2tier tag "${tier2}" under "${tier1}". Must be one of: ${validTier2.join(', ')}`,
                });
            }
        }

        // 3tier+ is free-form — no validation
    }
});

const blog = defineCollection({
    type: 'content',
    schema: z.object({
        title: z.string(),
        description: z.string(),
        pubDate: z.coerce.date(),
        tags: tagSchema, // superRefine이 적용된 스키마
        // ... other fields
    }),
});

export const collections = { blog };
```

### 코드 흐름 다이어그램

```
Input: ["Areas/개발/TypeScript", "InvalidTier/test", "Projects/blogs"]
│
├─> Tag 1: "Areas/개발/TypeScript"
│   ├─> split('/') → ["Areas", "개발", "TypeScript"]
│   ├─> tier1 = "Areas" → ✅ valid (in TAG_TAXONOMY)
│   ├─> tier2 = "개발" → ✅ valid (in TAG_TAXONOMY["Areas"].children)
│   └─> tier3+ → (no validation)
│
├─> Tag 2: "InvalidTier/test"
│   ├─> split('/') → ["InvalidTier", "test"]
│   ├─> tier1 = "InvalidTier" → ❌ invalid
│   └─> ctx.addIssue() called
│       └─> Error: "Invalid 1tier tag 'InvalidTier'. Must be one of: Projects, Areas, Resources, Archives"
│
└─> Tag 3: "Projects/blogs"
    ├─> split('/') → ["Projects", "blogs"]
    ├─> tier1 = "Projects" → ✅ valid
    └─> tier2 = "blogs" → ✅ valid

Result: 1 validation error with detailed message
```

## Astro Content Collection에서의 활용

### 빌드 타임 검증

Astro는 빌드 시점에 모든 Content Collection의 frontmatter를 Zod 스키마로 검증한다:

```bash
$ npm run build

[ERROR] Invalid tag detected:

  src/content/blog/my-post.md

  Invalid 1tier tag "WrongCategory". Must be one of: Projects, Areas, Resources, Archives
```

### 실제 에러 출력 예시

잘못된 태그가 포함된 마크다운 파일:

```markdown
---
title: "테스트 포스트"
tags:
  - "WrongTier/test"
  - "Areas/invalid-category"
  - "Projects/blogs/astro"
---

Content here...
```

Astro 빌드 시 출력:

```
ZodError: [
  {
    "code": "custom",
    "message": "Invalid 1tier tag \"WrongTier\". Must be one of: Projects, Areas, Resources, Archives",
    "path": ["tags"]
  },
  {
    "code": "custom",
    "message": "Invalid 2tier tag \"invalid-category\" under \"Areas\". Must be one of: 개발, architecture, infra",
    "path": ["tags"]
  }
]
```

**핵심 이점:**
- 각각의 잘못된 태그에 대해 **구체적인 에러 메시지** 제공
- 어떤 tier가 잘못되었는지, 어떤 값이 허용되는지 명확히 표시
- 런타임이 아닌 **빌드 타임에 검증**하여 프로덕션 배포 전 문제 발견

## superRefine의 고급 기능

### 1. path를 통한 정확한 에러 위치 지정

```typescript
z.object({
  users: z.array(z.object({
    name: z.string(),
    email: z.string()
  }))
}).superRefine((data, ctx) => {
  data.users.forEach((user, index) => {
    if (!user.email.includes('@')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid email format",
        path: ['users', index, 'email'] // 정확한 위치 지정
      });
    }
  });
});
```

### 2. 교차 필드 검증

```typescript
z.object({
  password: z.string(),
  confirmPassword: z.string()
}).superRefine((data, ctx) => {
  if (data.password !== data.confirmPassword) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Passwords don't match",
      path: ['confirmPassword'] // confirmPassword 필드에 에러 표시
    });
  }
});
```

### 3. 조건부 필수 필드

```typescript
z.object({
  shippingMethod: z.enum(['pickup', 'delivery']),
  address: z.string().optional()
}).superRefine((data, ctx) => {
  if (data.shippingMethod === 'delivery' && !data.address) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Address is required for delivery",
      path: ['address']
    });
  }
});
```

## 성능 고려사항

### superRefine의 실행 시점

- Zod 검증은 **동기적(synchronous)**으로 실행됨
- Astro는 **빌드 시점에만** Content Collection 검증 수행
- 런타임 성능 영향 없음

### 대규모 데이터셋 검증

많은 태그를 검증해야 하는 경우:

```typescript
const tagSchema = z.array(z.string()).superRefine((tags, ctx) => {
  // Set을 사용한 O(1) 조회 최적화
  const tier1Set = new Set(Object.keys(TAG_TAXONOMY));
  const tier2Map = new Map(
    Object.entries(TAG_TAXONOMY).map(([k, v]) => [k, new Set(v.children)])
  );

  for (const tag of tags) {
    const [tier1, tier2] = tag.split('/');

    if (!tier1Set.has(tier1)) {
      ctx.addIssue({ /* ... */ });
      continue;
    }

    if (tier2 && !tier2Map.get(tier1)?.has(tier2)) {
      ctx.addIssue({ /* ... */ });
    }
  }
});
```

## 언제 superRefine을 사용해야 하는가?

### superRefine이 적합한 경우

✅ 여러 필드 간의 관계를 검증해야 할 때
✅ 복잡한 비즈니스 로직을 검증해야 할 때
✅ 같은 데이터에 대해 여러 개의 검증 이슈를 보고해야 할 때
✅ 조건부 검증 로직이 필요할 때
✅ 에러 메시지에 동적인 컨텍스트를 포함해야 할 때

### refine이 충분한 경우

✅ 단순한 true/false 검증
✅ 단일 필드의 단일 조건 체크
✅ 하나의 에러 메시지로 충분한 경우

### 기본 스키마 메서드로 충분한 경우

✅ 타입 체크 (z.string(), z.number() 등)
✅ 길이/범위 제한 (.min(), .max())
✅ 포맷 검증 (.email(), .url())
✅ 고정된 값 집합 (z.enum(), z.literal())

## 결론

`superRefine`은 Zod의 강력한 커스텀 검증 도구로, 복잡한 비즈니스 로직을 타입 안전하게 검증할 수 있게 해준다. 블로그의 계층적 태그 시스템처럼 여러 단계의 검증이 필요하고 각 단계마다 구체적인 에러 메시지를 제공해야 하는 경우에 특히 유용하다.

Astro Content Collection과 결합하면 빌드 타임에 모든 콘텐츠의 메타데이터를 자동으로 검증하여, 런타임 에러를 사전에 방지하고 데이터 품질을 보장할 수 있다.

## 참고 링크

- [Zod 공식 문서 - superRefine](https://zod.dev/?id=superrefine)
- [Astro Content Collections 문서](https://docs.astro.build/en/guides/content-collections/)
- [PARA 방법론](https://fortelabs.com/blog/para/)
