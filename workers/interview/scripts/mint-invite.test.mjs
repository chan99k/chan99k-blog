import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * 발급 스크립트의 열람 등급 인자(C9K-503). 스크립트는 KV 에 쓰지 않고 레코드를 담은 wrangler 명령을 출력만 하므로,
 * 출력에서 레코드 JSON 을 꺼내 본다. 시크릿은 더미값이다.
 * 워커 vitest(workerd)에는 node:child_process 가 없어 루트 vitest 가 돌린다.
 */

const SCRIPT = fileURLToPath(new URL("./mint-invite.mjs", import.meta.url));
const ENV = { ...process.env, TOKEN_SIGNING_SECRET: "test-only-dummy" };

function mint(args) {
  return execFileSync("node", [SCRIPT, "--company", "테스트회사", ...args], { env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function recordOf(output) {
  const match = output.match(/--binding KEYS --expiration \d+ '[^']+' '(.+)'/);
  if (!match) throw new Error(`레코드를 찾지 못했다: ${output}`);
  return JSON.parse(match[1]);
}

function failure(args) {
  try {
    mint(args);
  } catch (e) {
    return { status: e.status, stderr: String(e.stderr) };
  }
  throw new Error("거부해야 하는데 발급했다");
}

describe("mint-invite.mjs 열람 등급", () => {
  it("인자가 없으면 portfolio 로 발급한다", () => {
    const record = recordOf(mint([]));
    expect(record.accessLevel).toBe("portfolio");
    expect(record.role).toBe("reviewer");
  });

  it("--access sensitive 를 레코드에 싣는다", () => {
    expect(recordOf(mint(["--access", "sensitive"])).accessLevel).toBe("sensitive");
  });

  it("레코드에 tier 를 싣지 않는다", () => {
    expect(recordOf(mint([]))).not.toHaveProperty("tier");
  });

  it.each([["secret"], ["Sensitive"], [""]])("잘못된 값(%j)은 거부하고 출력하지 않는다", (value) => {
    const { status, stderr } = failure(["--access", value]);
    expect(status).toBe(1);
    expect(stderr).toContain("--access");
  });

  it("값 없이 --access 만 주면 기본값으로 넘기지 않고 거부한다", () => {
    expect(failure(["--access"]).status).toBe(1);
  });
});
