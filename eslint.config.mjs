import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/** 워커 코드가 Node 전용 세계에 닿지 못하게 하는 그룹. 계층 블록마다 되풀이해 넣는다 */
const NODE_FREE = {
  group: ["node:*", "**/local/**"],
  message: "워커 코드는 Node API와 local/(연습 런타임)을 참조하지 않는다. Workers 런타임에 없다.",
};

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

  // 채팅바는 아직 모델을 부르지 않는다(C9K-427, ADR-036). API 를 부르는 도우미를 import 하는
  // 순간 익명 방문자가 닿는 화면에 호출 경로가 생긴다. 초대 채팅을 만드는 조각이 이 블록을
  // 의도적으로 풀게 된다. flat config 는 같은 규칙을 뒤 블록이 대체하므로, 위 블록의 워커 경계
  // 그룹을 여기에도 되풀이해 넣는다.
  {
    files: ["src/components/chat/**/*.{ts,tsx}", "src/lib/chatbar.ts"],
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
            {
              group: ["**/interviewApi", "**/drillApi", "**/adminApi", "**/historyApi", "**/reviewApi", "**/sse", "**/interview/**", "**/today/**"],
              message:
                "채팅바는 API 를 부르는 모듈을 import 하지 않는다. 이 조각의 채팅바는 모델을 부르지 않는다(ADR-036).",
            },
          ],
        },
      ],
    },
  },

  // 워커 번들에 Node 전용 모듈이 섞이면 `wrangler deploy`가 깨진다. 로컬 연습 런타임
  // (workers/interview/local/)이 node:child_process를 쓰므로, src/가 그것을 참조하는
  // 순간 두 세계가 합쳐진다.
  //
  // 이 그룹을 **아래 각 계층 블록에 되풀이해 넣는다.** flat config는 같은 규칙을 뒤 블록이
  // 대체하므로, `src/**`를 한꺼번에 잡는 블록을 뒤에 두면 계층 경계(ADR-035)가 조용히
  // 사라진다 — 2026-08-17에 실제로 그렇게 만들었고 probe로 잡았다.
  {
    files: ["workers/interview/src/**/*.ts"],
    ignores: [
      "workers/interview/src/domain/**/*.ts",
      "workers/interview/src/application/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", { patterns: [NODE_FREE] }],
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
            NODE_FREE,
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
            NODE_FREE,
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
