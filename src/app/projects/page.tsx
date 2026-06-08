import type { Metadata } from "next";
import { createMetadata } from "@/lib/metadata";
import { getAllProjects } from "@/lib/content";
import ProjectCard from "@/components/ProjectCard";

export const metadata: Metadata = createMetadata({
  title: "projects",
  description: "Spring/Kotlin 백엔드 개발자 chan99k의 프로젝트 포트폴리오",
  path: "/projects",
});

export default function ProjectsPage() {
  const projects = getAllProjects();

  return (
    <div className="mx-auto max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)] md:py-16">
      <header className="border-b border-[var(--border-subtle)] pb-10">
        <p
          className="mb-4 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {"// projects"}
        </p>
        <h1
          className="text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          프로젝트
        </h1>
      </header>

      {projects.length === 0 ? (
        <div className="py-16 text-center">
          <p
            className="text-body text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            아직 등록된 프로젝트가 없습니다.
          </p>
        </div>
      ) : (
        <div className="mt-12 grid gap-6">
          {projects.map((project) => (
            <ProjectCard key={project.slug} project={project} />
          ))}
        </div>
      )}
    </div>
  );
}
