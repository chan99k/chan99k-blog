import type { Metadata } from "next";
import { getAllTagSlugs, getPostsByTag, withEmptyPlaceholder } from "@/lib/content";
import { createMetadata } from "@/lib/metadata";
import PostBoard from "@/components/board/PostBoard";

type PageProps = {
  params: Promise<{ tag: string }>;
};

/**
 * 태그는 보이는 글에서만 뽑는다(C9K-437). draft에만 달린 태그는 주소가 없어야 한다.
 * 보이는 글이 0건이면 빈 배열이라 output: export 빌드가 실패하므로(frontend.md)
 * 자리표시 하나를 넣고 postbuild가 산출물에서 지운다. 렌더링은 getPostsByTag로 다시 가드한다.
 */
export async function generateStaticParams() {
  return withEmptyPlaceholder(getAllTagSlugs()).map((tag) => ({ tag: encodeURIComponent(tag) }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { tag } = await params;
  const decoded = decodeURIComponent(tag);
  return createMetadata({
    title: `#${decoded}`,
    description: `#${decoded} 태그가 달린 글 모아보기`,
    path: `/blog/tag/${tag}`,
  });
}

export default async function BlogTagPage({ params }: PageProps) {
  const { tag } = await params;
  const decoded = decodeURIComponent(tag);
  const posts = getPostsByTag(decoded);

  return (
    <PostBoard
      posts={posts}
      heading={`#${decoded}`}
      allIsCurrent={false}
      emptyMessage={`아직 #${decoded} 태그가 달린 글이 없습니다.`}
    />
  );
}
