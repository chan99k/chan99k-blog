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

  const getStatusColor = (status: Project["status"]) => {
    switch (status) {
      case "completed":
        return "border-[color-mix(in_srgb,var(--accent)_60%,#10b981)] text-[color-mix(in_srgb,var(--accent)_40%,#10b981)]";
      case "in-progress":
        return "border-[var(--accent)] text-[var(--accent)]";
      case "archived":
        return "border-[var(--border)] text-[var(--text-muted)]";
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
    <article className="group rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-6 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-lg">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="flex-1">
          <Link href={project.permalink} className="block">
            <h2
              className="mb-2 text-post font-bold leading-tight text-[var(--text-primary)] group-hover:text-[var(--accent)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {project.title}
            </h2>
          </Link>

          <div className="mb-3 flex flex-wrap items-center gap-3">
            <time
              className="text-meta text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-code)" }}
              dateTime={project.startDate}
            >
              {formatPeriod(project.startDate, project.endDate)}
            </time>

            <span
              className={`rounded-sm border px-2 py-0.5 text-meta uppercase tracking-[0.08em] ${getStatusColor(project.status)}`}
              style={{ fontFamily: "var(--font-code)" }}
            >
              {getStatusLabel(project.status)}
            </span>
          </div>

          <p
            className="text-meta text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {project.role}
            {project.teamSize && ` · ${project.teamSize}명 팀`}
          </p>
        </div>

        {project.github && (
          <a
            href={project.github}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 flex-shrink-0 text-[var(--text-muted)] transition-colors hover:text-[var(--accent)]"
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
      </div>

      <p
        className="mb-4 leading-normal text-[var(--text-secondary)]"
        style={{ fontFamily: "var(--font-body)" }}
      >
        {project.summary}
      </p>

      {project.techStack.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {project.techStack.map((tech) => (
            <span
              key={tech}
              className="rounded-sm bg-[var(--bg-subtle)] px-2 py-1 text-meta text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-code)" }}
            >
              {tech}
            </span>
          ))}
        </div>
      )}

      {project.highlights.length > 0 && (
        <div className="border-t border-[var(--border-subtle)] pt-4">
          <h3
            className="mb-2 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            주요 성과
          </h3>
          <ul className="space-y-1.5">
            {project.highlights.slice(0, 4).map((highlight, index) => (
              <li
                key={index}
                className="flex gap-2 text-body leading-normal text-[var(--text-secondary)]"
                style={{ fontFamily: "var(--font-body)" }}
              >
                <span className="mt-1.5 flex-shrink-0 text-[var(--accent)]">•</span>
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
