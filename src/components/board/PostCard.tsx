import Link from "next/link";
import type { Post } from "@/lib/content";
import CategoryChip from "./CategoryChip";

function formatDate(date: string) {
  const d = new Date(date);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

type Props = {
  post: Post;
  /** 카드 제목의 제목 단계. 목록 화면은 h2, 구획 제목(h2) 아래에 놓일 때는 h3 */
  as?: "h2" | "h3";
};

/**
 * 글 카드(C9K-398 결정 8과 정정).
 *
 * - 제목은 카드 안쪽에 들어앉은 둥근 상자에 담는다
 * - 요약은 두 줄까지
 * - 분류 칩(왼쪽)과 날짜(오른쪽)는 카드 바닥에 고정한다. 요약 길이와 무관하게 같은 줄의
 *   카드끼리 위치가 맞는다
 * - 태그와 읽는 시간은 카드 안에 자리를 잡지 않는다. 마우스를 올리거나 포커스가 가면
 *   카드 아래 바깥에 떴다가 사라진다
 */
export default function PostCard({ post, as: Heading = "h2" }: Props) {
  return (
    <Link href={post.permalink} className="board-card">
      <Heading className="board-card-title">{post.title}</Heading>
      <div className="board-card-body">
        <p className="board-card-summary">{post.summary}</p>
        <div className="board-card-meta">
          <CategoryChip category={post.category} />
          {post.status !== "published" && <span className="board-card-draft">초안</span>}
          <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
        </div>
      </div>
      <span className="board-card-hover">
        {post.tags.map((tag) => `#${tag}`).join(" ")}
        {post.tags.length > 0 ? " " : ""}
        {post.readingTime}분 읽기
      </span>
    </Link>
  );
}
