import { AppError, type Env } from "../types";

export async function getPersona(env: Env): Promise<string> {
  const persona = await env.CORPUS.get("persona:default");
  if (!persona) {
    throw new AppError("CORPUS_READ_ERROR", 500, "면접관 페르소나를 찾을 수 없습니다");
  }
  return persona;
}

export async function getPublishedPosts(env: Env): Promise<string[]> {
  const list = await env.CORPUS.list({ prefix: "posts:" });
  const bodies = await Promise.all(list.keys.map((k) => env.CORPUS.get(k.name)));
  // 개별 slug null(누락)은 건너뛰고 나머지로 진행
  return bodies.filter((b): b is string => b !== null);
}
