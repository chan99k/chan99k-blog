import Link from "next/link";
import type { Project } from "@/lib/content";

function formatMonth(date: string) {
  const d = new Date(date);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function formatPeriod(start: string, end?: string) {
  return `${formatMonth(start)} ~ ${end ? formatMonth(end) : "진행 중"}`;
}

type Props = {
  project: Project;
  as?: "h2" | "h3";
};

/**
 * 프로젝트 카드. 글 카드와 같은 모양이고, 바닥에는 기간만 적는다. 글 편수는 적지 않는다
 * (C9K-398 결정 8). 기술 스택은 태그처럼 올렸을 때만 카드 아래에 뜬다.
 * 카드 전체가 프로젝트 소개 페이지로 가는 링크다. 저장소와 데모 링크는 소개 페이지에 있다.
 */
export default function ProjectCard({ project, as: Heading = "h2" }: Props) {
  return (
    <Link href={project.permalink} className="board-card">
      <Heading className="board-card-title">{project.title}</Heading>
      <div className="board-card-body">
        <p className="board-card-summary">{project.summary}</p>
        <div className="board-card-meta">
          <time dateTime={project.startDate}>{formatPeriod(project.startDate, project.endDate)}</time>
        </div>
      </div>
      {project.techStack.length > 0 && <span className="board-card-hover">{project.techStack.join(" ")}</span>}
    </Link>
  );
}
