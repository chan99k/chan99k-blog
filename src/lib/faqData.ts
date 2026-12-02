/**
 * `.velite/faq.json` 을 읽는 자리. velite 의 prepare 훅이 blocks, sources, answerText 를 채워 쓰지만
 * 스키마 변환이 만든 타입에는 그 필드가 느슨하게(unknown[]) 적혀 있어 여기서 한 번 좁힌다.
 * 서버(빌드)에서만 import 한다. 클라이언트 컴포넌트가 import 하면 draft FAQ 가 번들에 박힌다.
 */
import { faq as rawFaq } from '../../.velite'
import type { FaqRecord } from './faqPayload'

export const faq = rawFaq as unknown as Array<FaqRecord & { answerText: string; raw: string; updatedAt: string }>
