import Link from "next/link";
import type { Project } from "@/lib/content";

interface ProjectCardProps {
  project: Project;
}

export default function ProjectCard({ project }: ProjectCardProps) {
  const formatPeriod = (start: string, end?: string) => {
    const startDate = new Date(start);
    const startFormatted = `${startDate.getFullYear()}.${String(startDate.getMonth() + 1).padStart(2, "0")}`;

    if (!end) return `${startFormatted} —`;

    const endDate = new Date(end);
    const endFormatted = `${endDate.getFullYear()}.${String(endDate.getMonth() + 1).padStart(2, "0")}`;
    return `${startFormatted} — ${endFormatted}`;
  };

  const getStatusDotColor = (status: Project["status"]) => {
    switch (status) {
      case "completed":
        return "bg-[color-mix(in_srgb,var(--accent)_60%,#10b981)]";
      case "in-progress":
        return "bg-[var(--accent)]";
      case "archived":
        return "bg-[var(--text-muted)]";
    }
  };

  const getStatusLabel = (status: Project["status"]) => {
    switch (status) {
      case "completed":
        return "완료";
      case "in-progress":
        return "진행중";
      case "archived":
        return "보관";
    }
  };

  return (
    <article
      className="group relative rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-6 shadow-sm transition-all duration-200 hover:bg-[var(--bg-subtle)] hover:shadow-md"
      style={{
        borderLeftWidth: project.featured ? "3px" : "1px",
        borderLeftColor: project.featured
          ? "var(--accent)"
          : "var(--border)",
      }}
    >
      {/* Header: Title + Links */}
      {/* 카드 안에 외부 링크(GitHub, 데모)가 있어 카드 전체를 <a>로 감쌀 수 없다(a 안에 a 금지).
          대신 제목 링크의 ::after를 article 전체로 펼쳐 어디를 눌러도 상세로 가게 하고,
          외부 링크만 z-10으로 그 위에 올린다. */}
      <div className="mb-4 flex items-start justify-between gap-6">
        <Link href={project.permalink} className="flex-1 after:absolute after:inset-0 after:rounded-md">
          <h2
            className="text-[1.5rem] font-bold leading-tight text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]"
            style={{ fontFamily: "var(--font-heading)", wordBreak: "keep-all" }}
          >
            {project.title}
          </h2>
        </Link>

        {/* Action links */}
        <div className="relative z-10 flex flex-shrink-0 gap-2">
          {project.github && (
            <a
              href={project.github}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-8 w-8 items-center justify-center rounded-sm text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-base)] hover:text-[var(--accent)]"
              aria-label="GitHub 저장소"
            >
              <svg
                className="h-5 w-5"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                  clipRule="evenodd"
                />
              </svg>
            </a>
          )}
          {project.demo && (
            <a
              href={project.demo}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-8 w-8 items-center justify-center rounded-sm text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-base)] hover:text-[var(--accent)]"
              aria-label="데모 보기"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                />
              </svg>
            </a>
          )}
        </div>
      </div>

      {/* Main content area - horizontal split */}
      <div className="mb-4 flex flex-col gap-6 md:flex-row">
        {/* Left section: Summary + Meta */}
        <div className="flex-1">
          <p
            className="mb-3 leading-relaxed text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {project.summary}
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <time
              className="text-meta text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-code)" }}
              dateTime={project.startDate}
            >
              {formatPeriod(project.startDate, project.endDate)}
            </time>

            <div className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${getStatusDotColor(project.status)}`}
              />
              <span
                className="text-meta text-[var(--text-secondary)]"
                style={{ fontFamily: "var(--font-code)" }}
              >
                {getStatusLabel(project.status)}
              </span>
            </div>

            <span
              className="text-meta text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              {project.role}
              {project.teamSize && ` · ${project.teamSize}명 팀`}
            </span>
          </div>
        </div>

        {/* Right section: Tech stack */}
        {project.techStack.length > 0 && (
          <div className="w-full md:w-56">
            <div className="flex flex-wrap gap-2">
              {project.techStack.map((tech) => (
                <span
                  key={tech}
                  className="rounded-sm bg-[var(--bg-base)] px-2 py-1 text-meta text-[var(--text-secondary)]"
                  style={{ fontFamily: "var(--font-code)" }}
                >
                  {tech}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom: Highlights */}
      {project.highlights.length > 0 && (
        <div className="border-t border-[var(--border-subtle)] pt-4">
          <ul className="space-y-1">
            {project.highlights.slice(0, 3).map((highlight, index) => (
              <li
                key={index}
                className="flex gap-2 text-body leading-relaxed text-[var(--text-secondary)]"
                style={{ fontFamily: "var(--font-body)" }}
              >
                <span className="mt-1.5 flex-shrink-0 text-[var(--accent)]">
                  •
                </span>
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
