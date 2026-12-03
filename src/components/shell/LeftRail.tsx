"use client";

import Link from "next/link";
import { requestChatBarFocus, useChatBarHidden } from "@/components/chat/chatBarStore";
import {
  ChevronLeftIcon,
  HomeIcon,
  PanelIcon,
  PanelOpenIcon,
  PostIcon,
  ProjectIcon,
  RssIcon,
  SearchIcon,
} from "./icons";
import OwnerMenu from "./OwnerMenu";
import RailThemeToggle from "./RailThemeToggle";
import { viaOfClick, type RailVia } from "./railFocus";
import { useShellPathname } from "./useShellPathname";

function RailLink({
  href,
  label,
  active,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className="shell-rail-icon" aria-label={label} aria-current={active ? "page" : undefined}>
      {children}
      <span className="shell-tooltip" role="tooltip">
        {label}
      </span>
    </Link>
  );
}

export type RailPanelControl = {
  /** 패널이 지금 펴져 있는가(고정됐거나 겹쳐서 고정됨) */
  expanded: boolean;
  onToggle: () => void;
  onHoverStart: () => void;
  onHoverEnd: () => void;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
};

type Props = {
  /** 이 화면에 메뉴 패널이 있으면 그 조작. 없으면 null 이고 버튼은 자리를 지킨 채 꺼진다 */
  panel: RailPanelControl | null;
  /** 이 화면에 채팅바가 있는가 */
  chatBar: boolean;
  /** 첫 화면처럼 레일 자체를 접을 수 있는 화면에서, 맨 위 버튼이 레일을 접는다 */
  onCollapse?: (via: RailVia) => void;
  navRef?: React.RefObject<HTMLElement | null>;
  /** 첫 화면의 레일이 펴졌는지. globals.css 가 이 값으로 레일을 보이고 감춘다(LandingRail.tsx) */
  landingState?: "auto" | "open" | "closed";
};

/**
 * 왼쪽 아이콘 레일(md 이상). 폰은 MobileTopBar 가 대신한다.
 *
 * 순서(C9K-398 결정 7): 패널 여닫기, 검색(채팅바), 홈, 프로젝트, 글. 아래쪽에 RSS, 테마,
 * 그리고 소유자에게만 사용자 아이콘. 칠한 강조는 현재 화면에만 쓴다(C9K-407 결정 3).
 */
export default function LeftRail({ panel, chatBar, onCollapse, navRef, landingState }: Props) {
  const pathname = useShellPathname();
  const chatHidden = useChatBarHidden();

  const isHome = pathname === "/";
  const isBlog = pathname === "/blog" || pathname.startsWith("/blog/");
  const isProjects = pathname === "/projects" || pathname.startsWith("/projects/");

  return (
    <nav ref={navRef} aria-label="주 메뉴" className="shell-rail hidden md:flex" data-landing={landingState}>
      <div className="shell-rail-group">
        {onCollapse ? (
          <button type="button" className="shell-rail-icon" aria-label="메뉴 접기" onClick={(e) => onCollapse(viaOfClick(e.detail))}>
            <ChevronLeftIcon />
            <span className="shell-tooltip" role="tooltip">
              메뉴 접기
            </span>
          </button>
        ) : (
          <button
            ref={panel?.buttonRef}
            type="button"
            className="shell-rail-icon"
            aria-label={panel?.expanded ? "메뉴 패널 접기" : "메뉴 패널 펴기"}
            aria-expanded={panel ? panel.expanded : undefined}
            aria-controls={panel ? "shell-panel" : undefined}
            disabled={!panel}
            onClick={panel?.onToggle}
            onMouseEnter={panel?.onHoverStart}
            onMouseLeave={panel?.onHoverEnd}
          >
            {panel?.expanded ? <PanelOpenIcon /> : <PanelIcon />}
          </button>
        )}

        {chatBar && (
          <button
            type="button"
            className="shell-rail-icon"
            aria-label={chatHidden ? "검색 (채팅바 보이기, ⌘K)" : "검색 (⌘K)"}
            onClick={requestChatBarFocus}
          >
            <SearchIcon />
            {/* 채팅바를 숨겼을 때만 점을 붙여, 검색이 여기 있다는 것을 알린다 */}
            {chatHidden && <span className="shell-rail-dot" aria-hidden="true" />}
            <span className="shell-tooltip" role="tooltip">
              검색 ⌘K
            </span>
          </button>
        )}

        <RailLink href="/" label="홈" active={isHome}>
          <HomeIcon />
        </RailLink>
        <RailLink href="/projects" label="프로젝트" active={isProjects}>
          <ProjectIcon />
        </RailLink>
        <RailLink href="/blog" label="글" active={isBlog}>
          <PostIcon />
        </RailLink>
      </div>

      <div className="shell-rail-group">
        {/* 피드는 페이지가 아니라 XML 이라 클라이언트 이동(Link)을 쓰지 않는다 */}
        <a href="/feed.xml" className="shell-rail-icon" aria-label="RSS 피드">
          <RssIcon width={18} height={18} />
          <span className="shell-tooltip" role="tooltip">
            RSS
          </span>
        </a>
        <RailThemeToggle />
        <OwnerMenu />
      </div>
    </nav>
  );
}
