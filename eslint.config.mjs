import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 프로젝트 코드가 아닌 로컬 작업 버퍼:
    ".remember/**",
  ]),

  // 블로그(src) → 워커 경계. 블로그가 워커에서 읽어도 되는 건 순수 도메인뿐이고,
  // 그 통로는 @interview-domain/* 별칭 하나로 고정한다. 상대 경로를 열어 두면
  // infrastructure(KV·Claude)까지 블로그 번들에 끌려 들어온다 — SSG는 서버 런타임이
  // 없으므로 그 순간 빌드가 아니라 런타임에 깨진다.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/workers/**", "@interview-domain/**/../**"],
              message:
                "블로그는 워커의 순수 도메인만, @interview-domain/<모듈> 형태로만 참조한다.",
            },
          ],
        },
      ],
    },
  },

  // 면접 Worker 계층 경계 — 안쪽(domain)이 바깥(플랫폼·프레임워크)을 모르게 강제한다.
  // 규칙 없이 주석으로만 둔 경계는 다음 커밋에서 무너진다.
  {
    files: ["workers/interview/src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["hono", "hono/*", "**/errors", "**/types", "**/application/**", "**/infrastructure/**", "**/interfaces/**"],
              message:
                "domain은 다른 domain 모듈만 import한다. 던지지 말고 판정 결과를 반환하라(AppError도 금지).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["workers/interview/src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["hono", "hono/*", "**/types", "**/infrastructure/**", "**/interfaces/**"],
              message:
                "application은 domain·ports·errors만 안다. KV/HTTP가 필요하면 ports.ts에 인터페이스를 추가하라.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
