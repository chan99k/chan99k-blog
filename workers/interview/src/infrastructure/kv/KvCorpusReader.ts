import type { CorpusReader } from "../../application/ports";
import { AppError } from "../../errors";

export function kvCorpusReader(corpus: KVNamespace): CorpusReader {
  return {
    persona: async () => {
      const persona = await corpus.get("persona:default");
      if (!persona) {
        throw new AppError("CORPUS_READ_ERROR", 500, "면접관 페르소나를 찾을 수 없습니다");
      }
      return persona;
    },
    publishedPosts: async () => {
      const list = await corpus.list({ prefix: "posts:" });
      const bodies = await Promise.all(list.keys.map((k) => corpus.get(k.name)));
      // 개별 slug null(누락)은 건너뛰고 나머지로 진행
      return bodies.filter((b): b is string => b !== null);
    },
  };
}
