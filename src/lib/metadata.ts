import type { Metadata } from "next";
import type { Post, Project } from "./content";

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://blog.chan99k.dev";
export const SITE_NAME = "chan99k's";
export const SITE_DESCRIPTION =
  "Spring/Kotlin 백엔드 개발자 chan99k의 기술 블로그";
export const SITE_AUTHOR = "chan99k";

export const DEFAULT_OG_IMAGE = "/og.png";

type MetadataInput = {
  title: string;
  description: string;
  path?: string;
  image?: string;
  type?: "website" | "article";
  publishedTime?: string;
  modifiedTime?: string;
  tags?: string[];
};

function absoluteUrl(path = "/") {
  return new URL(path, SITE_URL).toString();
}

function imageUrl(image?: string) {
  return absoluteUrl(image ?? DEFAULT_OG_IMAGE);
}

export function createMetadata({
  title,
  description,
  path = "/",
  image,
  type = "website",
  publishedTime,
  modifiedTime,
  tags,
}: MetadataInput): Metadata {
  const url = absoluteUrl(path);
  const fullTitle = title === SITE_NAME ? title : `${title} | ${SITE_NAME}`;

  return {
    metadataBase: new URL(SITE_URL),
    title: fullTitle,
    description,
    authors: [{ name: SITE_AUTHOR }],
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: fullTitle,
      description,
      url,
      siteName: SITE_NAME,
      type,
      locale: "ko_KR",
      images: [
        {
          url: imageUrl(image),
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      publishedTime,
      modifiedTime,
      tags,
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [imageUrl(image)],
    },
  };
}

export function generatePostMetadata(post: Post | undefined): Metadata {
  if (!post) return defaultMetadata;
  return createMetadata({
    title: post.title,
    description: post.summary,
    path: post.permalink,
    image: post.coverImage || undefined,
    type: "article",
    publishedTime: post.publishedAt,
    modifiedTime: post.updatedAt,
    tags: post.tags,
  });
}

export function generateProjectMetadata(project: Project | undefined): Metadata {
  if (!project) return defaultMetadata;
  return createMetadata({
    title: project.title,
    description: project.summary,
    path: project.permalink,
    image: project.coverImage || undefined,
    type: "article",
    publishedTime: project.startDate,
    modifiedTime: project.endDate,
    tags: project.techStack,
  });
}

export const defaultMetadata = createMetadata({
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
});
