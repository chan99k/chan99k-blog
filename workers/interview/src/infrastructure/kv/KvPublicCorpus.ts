import type { PublicCorpus } from "../../application/ports";
import { BUNDLE_KEY, docKey, parseBundle, parseDoc } from "../../domain/chat/PublicCorpus";

/**
 * CORPUS KV 의 `public:` 자료를 읽는다(ADR-045 결정 2). 이 접두사 밖(posts:, persona:)은 읽지 않는다.
 * 업로드가 published 만 이 접두사에 올리므로, 이 어댑터를 거치는 한 draft 는 모델 묶음에 들어올 길이 없다.
 * JSON 이 아니거나 모양이 틀리면 null 이다(없는 자료와 같게 다룬다).
 */
export function kvPublicCorpus(corpus: KVNamespace): PublicCorpus {
  const read = async (key: string): Promise<unknown> => {
    const text = await corpus.get(key);
    if (text === null) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  return {
    bundle: async () => parseBundle(await read(BUNDLE_KEY)),
    doc: async (ref) => {
      const doc = parseDoc(await read(docKey(ref)));
      // 키와 본문이 가리키는 문서가 다르면 쓰지 않는다
      return doc && doc.kind === ref.kind && doc.slug === ref.slug ? doc : null;
    },
  };
}
