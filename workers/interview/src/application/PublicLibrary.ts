import type { DocRef, PublicBundle, PublicDoc } from "../domain/chat/PublicCorpus";
import type { PublicCorpus } from "./ports";

/**
 * 한 턴이 쓰는 공개 자료. 항상 붙는 묶음과, 묶음 목록에 있는 문서만 여는 `open` 이다.
 *
 * 목록은 업로드가 발행된 것만 담는다. 저장소에 키가 남아 있어도(발행을 내렸는데 지우기 전이거나, 지우기가 실패했다)
 * 목록에 없으면 열지 않는다. 이 검사가 도구 실행과 선택 첨부에 따로 있던 것을 여기 하나로 모았다(설계 초안 6절 후보 5).
 * 키와 본문이 다른 문서를 가리키면 열지 않는다. 한 턴 안에서 같은 문서는 저장소에서 한 번만 읽는다.
 */
export interface PublicLibrary {
  readonly bundle: PublicBundle;
  /** 목록에 없거나 저장소에 없거나 모양이 틀리면 null */
  open(ref: DocRef): Promise<PublicDoc | null>;
}

/** 묶음이 없으면(아직 올리지 않았거나 모양이 틀리다) null */
export async function openPublicLibrary(corpus: PublicCorpus): Promise<PublicLibrary | null> {
  const bundle = await corpus.bundle();
  if (!bundle) return null;
  const listed = new Set(bundle.docs.map((d) => `${d.kind}:${d.slug}`));
  const opened = new Map<string, Promise<PublicDoc | null>>();
  return {
    bundle,
    open(ref) {
      const key = `${ref.kind}:${ref.slug}`;
      if (!listed.has(key)) return Promise.resolve(null);
      let doc = opened.get(key);
      if (!doc) {
        doc = corpus.doc(ref).then((d) => (d && d.kind === ref.kind && d.slug === ref.slug ? d : null));
        opened.set(key, doc);
      }
      return doc;
    },
  };
}
