import type { CandidateListing, CandidateStore } from "../../application/ports";
import {
  candidateKey,
  classifyingKey,
  candidateMetaOf,
  candidatePrefix,
  readCandidateMeta,
  readCandidateTextForList,
} from "../kv/KvCandidateStore";
import { sessionIdFromKey, storedFromText } from "../kv/KvSessionRecordStore";

interface Entry {
  value: string;
  metadata?: unknown;
}

/**
 * 후보 문서의 in-memory 어댑터. 유스케이스 테스트와 로컬 연습 런타임이 쓴다. KV 어댑터와 같은
 * 키 모양과 같은 왕복(JSON 문자열, metadata)을 거친다.
 *
 * keys() 와 putRaw() 는 테스트가 저장소 안을 직접 보고 건드리려고 둔 창이다. 포트에는 없다.
 */
export function memoryCandidateStore(): CandidateStore & {
  keys(): string[];
  putRaw(key: string, value: string, metadata?: unknown): void;
} {
  const entries = new Map<string, Entry>();
  // 만료는 흉내 내지 않는다. 표시를 지우는 길(release)이 지켜지는지를 테스트가 본다
  const claims = new Set<string>();
  return {
    keys: () => [...entries.keys()].sort(),
    putRaw: (key, value, metadata) => void entries.set(key, { value, metadata }),
    find: async (of) => storedFromText(entries.get(candidateKey(of))?.value ?? null),
    save: async (set) => {
      entries.set(candidateKey(set), {
        value: JSON.stringify(set),
        metadata: JSON.parse(JSON.stringify(candidateMetaOf(set))),
      });
    },
    list: async (keyId) => {
      const prefix = candidatePrefix(keyId);
      const listing: CandidateListing = { summaries: [], skipped: [] };
      for (const [name, entry] of entries) {
        const sessionId = sessionIdFromKey(name, prefix);
        if (sessionId === null) continue;
        const meta = readCandidateMeta(entry.metadata, sessionId);
        if (meta.kind === "summary") listing.summaries.push(meta.summary);
        else if (meta.kind === "skip") listing.skipped.push({ sessionId, reason: "version" });
        else {
          const reading = readCandidateTextForList(entry.value, { keyId, sessionId });
          if (reading.kind === "summary") listing.summaries.push(reading.summary);
          else listing.skipped.push({ sessionId, reason: reading.reason });
        }
      }
      return listing;
    },
    remove: async (of) => void entries.delete(candidateKey(of)),
    claim: async (of) => {
      if (claims.has(classifyingKey(of))) return false;
      claims.add(classifyingKey(of));
      return true;
    },
    release: async (of) => void claims.delete(classifyingKey(of)),
  };
}
