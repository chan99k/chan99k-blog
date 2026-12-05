import type { Metadata } from "next";
import { CONSENT_TEXT } from "@interview-domain/chat/Consent";
import { MAX_HISTORY_TURNS, MAX_QUESTION_CHARS } from "@interview-domain/chat/ChatLimits";
import { RETENTION_DAYS } from "@interview-domain/chat/Retention";
import { MAX_SELECTION_PARAGRAPHS } from "@interview-domain/chat/Selection";
import { createMetadata } from "@/lib/metadata";
import { CONTACTS } from "@/lib/profile";

export const metadata: Metadata = createMetadata({
  title: "개인정보 처리방침",
  description: "초대 링크로 여는 질문 채팅에서 처리하는 정보와 보관 기간, 삭제 요청 방법",
  path: "/privacy",
});

/** 글 페이지의 댓글 영역(giscus)을 제공하는 GitHub 의 개인정보 처리방침 공식 주소 */
const GITHUB_PRIVACY_URL = "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement";

/** 삭제와 열람 요청을 받는 곳. 첫 화면의 연락처와 같은 값이다 */
const EMAIL = CONTACTS.find((c) => c.href.startsWith("mailto:"))?.href.slice("mailto:".length) ?? "";

/**
 * 개인정보 처리방침(ADR-045 결정 4, 5). 이 사이트에서 방문자의 정보가 서버에 남는 곳은 초대 링크로 여는 질문 채팅뿐이라
 * 그 부분을 적는다. 숫자(보관 기간, 글자 수)는 워커 도메인에서 가져와 코드와 문서가 어긋나지 않게 한다.
 * 동의 판의 두 문장(CONSENT_TEXT)도 그대로 싣는다.
 */
export default function PrivacyPage() {
  const days = `${RETENTION_DAYS}일`;
  return (
    <div className="mx-auto w-full max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)] md:py-16">
      <header className="border-b border-[var(--border-subtle)] pb-8">
        <p className="code-label mb-4">{"// privacy"}</p>
        <h1
          className="text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          개인정보 처리방침
        </h1>
        <p className="mt-4 text-[var(--text-secondary)]">작성일 2026-12-05</p>
      </header>

      <div className="prose mt-10" style={{ wordBreak: "keep-all" }}>
        <p>
          이 사이트의 글, 프로젝트, 검색, 미리 쓴 답은 누구나 로그인 없이 볼 수 있습니다. 운영자의 서버에 방문자의
          정보가 남는 곳은 초대 링크를 받은 분이 쓰는 질문 채팅 하나이며, 이 문서는 주로 그 채팅에 관한 것입니다. 개인
          블로그 운영자가 개인정보처리자에 해당하는지와 관계없이, 해당한다고 보고 아래와 같이 처리합니다.
        </p>
        <p>
          글 페이지 아래의 댓글 영역은 GitHub 가 제공합니다(giscus, GitHub Discussions). 그 영역을 불러오거나 댓글을
          쓸 때의 정보 처리는{" "}
          <a href={GITHUB_PRIVACY_URL} target="_blank" rel="noopener noreferrer">
            GitHub 의 개인정보 처리방침
          </a>
          을 따릅니다.
        </p>

        <h2 id="items">1. 처리하는 정보와 목적</h2>
        <ul>
          <li>
            <strong>초대 링크의 기록</strong>: 초대한 회사의 이름, 발급 시각과 만료 시각, 처음과 마지막으로 링크를 연
            시각, 두 항목에 동의한 시각. 초대 링크가 유효한지 확인하고 동의를 받았다는 증거로 씁니다.
          </li>
          <li>
            <strong>이용 기록</strong>: 초대 링크별 질문 수, 답을 만드는 데 쓴 토큰과 비용, 일 단위 날짜, 답이 인용한
            글과 문단의 id. 초대 링크마다의 질문 한도와 월 비용 상한을 지키는 데 씁니다.
          </li>
          <li>
            <strong>답하지 못한 질문</strong>: 공개된 자료로 답하지 못한 질문의 문장을 {MAX_QUESTION_CHARS}자까지, 누가
            물었는지 떼고 주 단위 날짜와 함께 남깁니다. 전화번호나 이메일 모양의 글자가 있으면 남기지 않습니다. 빠진
            자료를 채우는 데 씁니다.
          </li>
          <li>
            <strong>쿠키</strong>: 초대 링크를 확인하면 브라우저에 초대 확인용 쿠키(<code>trial_token</code>)를 둡니다.
            화면의 스크립트는 읽을 수 없고, 채팅 요청이 초대받은 분의 것인지 확인하는 데만 씁니다.
          </li>
        </ul>

        <h2 id="not-kept">2. 남기지 않는 것</h2>
        <p>
          질문과 답의 본문은 저장하지 않습니다(위의 답하지 못한 질문만 예외입니다). 답을 만드는 요청이 지나가는 Cloudflare
          AI Gateway 에도 본문을 기록하지 말라는 설정을 요청마다 붙입니다. 이 탭에서 오간 대화는 브라우저의 메모리에만
          있다가 탭을 새로 고치거나 닫으면 사라집니다.
        </p>

        <h2 id="retention">3. 보관 기간</h2>
        <ul>
          <li>이용 기록: 기록한 날부터 {days} 뒤에 지웁니다.</li>
          <li>
            답하지 못한 질문: 그 주가 시작한 날(월요일)부터 {days} 안에 지웁니다.
          </li>
          <li>초대 링크의 기록과 동의한 시각: 초대 링크가 만료된 날부터 {days} 뒤에 지웁니다.</li>
          <li>초대 링크마다의 질문 간격과 사용 횟수: 마지막 질문부터 {days} 뒤에 지웁니다.</li>
          <li>
            삭제 표시: 운영자가 초대 링크를 막거나 기록을 지우면, 그 뒤에 들어온 요청이 기록을 되살리지 않도록 초대 링크의
            식별자와 그 시각을 남기고 {days} 뒤에 지웁니다.
          </li>
          <li>
            달마다의 채팅 비용 합계는 초대 링크와 이어지지 않는 숫자라 기한 없이 보관합니다.
          </li>
        </ul>

        <h2 id="transfer">4. 국외 이전과 처리 위탁</h2>
        <ul>
          <li>
            <strong>Anthropic, PBC(미국)</strong>: 질문을 보낼 때마다 그 질문과 질문에 붙인 글의 부분(최대 {MAX_SELECTION_PARAGRAPHS}문단), 이 대화의
            앞선 질문과 답(최근 {MAX_HISTORY_TURNS}턴까지)을 네트워크로 전송해 답을 만듭니다. 그 뒤의 보관과 이용은 Anthropic 의 조건을 따릅니다.
          </li>
          <li>
            <strong>Cloudflare, Inc.(미국)</strong>: 사이트와 채팅 서버를 운영하고 위 기록을 저장합니다. 저장 위치는
            Cloudflare 의 네트워크입니다.
          </li>
        </ul>

        <h2 id="consent">5. 동의와 거부</h2>
        <p>첫 질문을 보내기 전에 아래 두 항목에 따로 동의를 받습니다.</p>
        <ul>
          <li>해외 전송: {CONSENT_TEXT.transfer}</li>
          <li>이용 기록: {CONSENT_TEXT.records}</li>
        </ul>
        <p>
          동의하지 않으셔도 검색과 미리 쓴 답은 그대로 쓸 수 있고, 질문 채팅만 쓸 수 없습니다. 두 항목이 모두 있어야
          질문을 셀 수 있고 답을 만들 수 있기 때문입니다.
        </p>

        <h2 id="delete">6. 열람과 삭제 요청</h2>
        <p>
          초대 링크에 관한 기록을 보거나 지우고 싶으시면{" "}
          {EMAIL ? <a href={`mailto:${EMAIL}`}>{EMAIL}</a> : "운영자 연락처"}로 받으신 초대 링크(또는 초대한 회사 이름)와
          함께 알려 주세요. 삭제를 요청하시면 링크를 막는 데서 그치지 않고 초대 링크의 기록(회사 이름, 발급과 만료 시각,
          방문 시각, 동의한 시각)과 이용 기록, 질문 간격, 사용 횟수를 함께 지우며, 요청을 받은 날부터 10일 안에 결과를 알려
          드립니다. 다만 지운 기록이 다시 살아나지 않도록 초대 링크의 식별자와 그 시각을 담은 삭제 표시는 남기며, 3번에 적은 대로 {days} 뒤에
          지웁니다. 누가 물었는지 떼어 남긴 답하지 못한 질문은 초대 링크와 이어지지 않아 골라 지울 수 없으며, 위의 기간이 지나면 지워집니다.
        </p>

        <h2 id="changes">7. 바뀔 때</h2>
        <p>이 문서를 고치면 이 페이지의 작성일을 바꿉니다.</p>
      </div>
    </div>
  );
}
