import type { SceneArt, SceneSpec } from "@/lib/landing/spec";
import PlaceholderArt from "./PlaceholderArt";

/**
 * Giftify 외 장면. 그림은 모두 자리 표시이고 실제 일러스트가 들어올 자리다(C9K-419 결정 13).
 * 문구의 출처: WashFit 과 이 블로그는 깃 이력, 모두의 창업은 설문 결과(C9K-419 2026-12-01 댓글),
 * Novel Tracker 는 아직 확인하지 못해 자랑거리를 비워 둔다.
 * 프로젝트 파일(content/projects/<slug>.mdx)이 있을 때만 랜딩에 나타난다.
 */

const WashfitArt: SceneArt = ({ progress }) => (
  <PlaceholderArt progress={progress} label="WashFit" chips={["수집", "가공", "검색"]} />
);
const StartupArt: SceneArt = ({ progress }) => (
  <PlaceholderArt progress={progress} label="모두의 창업" chips={["가설", "설문", "판단"]} />
);
const BlogArt: SceneArt = ({ progress }) => (
  <PlaceholderArt progress={progress} label="이 블로그" chips={["질문", "답", "출처"]} />
);
const NovelTrackerArt: SceneArt = ({ progress }) => (
  <PlaceholderArt progress={progress} label="N" chips={["번역", "검수", "출판"]} />
);

export const washfit: SceneSpec = {
  slug: "washfit",
  name: "WashFit",
  colors: ["#3B5FCC", "#8B7CF6"],
  Art: WashfitArt,
  host: "패스트캠퍼스 Kernel360 백엔드 부트캠프 1기",
  period: "2023.12 ~ 2024.03",
  paragraphs: [
    "내가 쓰는 세차 용품이 안전한지 어디서 확인할 수 있을까요? 용품 안전정보, 후기, 세차장 지도, 세차 영상을 한곳에 모은 서비스를 팀으로 만들었습니다.",
    "서비스의 바탕이 되는 용품 데이터를 안정적으로 확보하는 배치 모듈의 설계와 구현을 주도했습니다.",
  ],
  brags: [
    {
      id: "batch",
      tag: "배치",
      title: "공공 API 가 멈춰도 검색은 멈추지 않게 할 수 있을까",
      body: "조회할 때마다 공공 API 를 부르면 외부 장애에 사용자 요청이 묶입니다. 신고대상, 위해우려, 위반 제품의 공공 데이터를 Job 10개로 미리 수집하고 상품 데이터로 가공하는 배치로 떼어 냈습니다.",
      evidence: { kind: "flow", nodes: ["공공 API", "수집 Job", "가공 Job", "상품 데이터"] },
    },
    {
      id: "scheduler",
      tag: "선택",
      title: "주기 실행은 애플리케이션 안에 있어야 할까",
      body: "처음에는 애플리케이션 안의 스케줄러와 Quartz 로 주기 실행을 붙였습니다. 두 달 뒤 이 코드를 걷어 냈습니다.",
    },
    {
      id: "recovery",
      tag: "복구",
      title: "레코드 하나가 저장되지 않는다고 전체를 멈춰야 할까",
      body: "공공 API 연결이 끊기면 두 번까지 다시 시도하고, 저장할 때 무결성 제약에 걸린 레코드는 10건까지 건너뛰도록 구성했습니다.",
      evidence: { kind: "flow", nodes: ["연결 실패", "2회까지 재시도", "제약 위반 레코드", "10건까지 건너뜀"] },
    },
    {
      id: "recording",
      tag: "화면",
      title: "서비스는 실제 화면에서 어떻게 보일까",
      body: "소스 코드로 서버를 띄워 녹화한 화면입니다.",
      // 사람이 채울 자리. 녹화 파일을 public/ 에 넣고 src 를 적으면 카드가 나타난다. 지금은 내보내지 않는다
      evidence: { kind: "recording", caption: "WashFit 의 화면 녹화" },
    },
  ],
};

export const startup: SceneSpec = {
  slug: "startup",
  name: "모두의 창업",
  colors: ["#EC4899", "#FBBF24"],
  Art: StartupArt,
  host: "중소벤처기업부 모두의 창업",
  period: "2026.06 ~ 2026.08",
  paragraphs: [
    "과제 전형의 결과물만 보고 지원자가 직접 한 일인지 AI 의 답을 옮긴 것인지 구분할 수 있을까요? 필요한 것은 결과물이 아니라 과정이라는 가설을 세우고, 지원자의 AI 협업 과정을 관찰해 면접관이 확인할 지점을 근거와 함께 제시하는 도구를 기획했습니다.",
    "개인으로 도전해 1라운드에 진출했습니다. 2라운드에는 선정되지 않았습니다.",
  ],
  brags: [
    {
      id: "validation",
      tag: "검증",
      title: "필요하냐고 물으면 누가 필요 없다고 답할까",
      body: "사용 의향 대신 실제 지출 경험을 묻는 설문으로 다시 썼습니다. 채용 관여자 50명의 응답입니다.",
      evidence: {
        kind: "bars",
        rows: [
          { label: "서류만으로 역량 판단이 어려웠다", value: 72, display: "72%" },
          { label: "AI 대응이 미흡하다", value: 68, display: "68%" },
          { label: "가장 필요한 기능: AI 활용 과정 리포트", value: 48, display: "48%" },
        ],
      },
    },
    {
      id: "judgement",
      tag: "판단",
      title: "미스매치의 원인은 실력일까, 일하는 방식일까",
      body: "46명이 답한 최근 채용 미스매치의 원인입니다. 그래서 선별해야 할 것은 실력이 아니라 일하는 방식이라고 판단했습니다.",
      evidence: {
        kind: "bars",
        rows: [
          { label: "태도와 일하는 방식", value: 41, display: "41%" },
          { label: "협업과 소통", value: 26, display: "26%" },
          { label: "업무 기술", value: 9, display: "9%" },
        ],
      },
    },
    {
      id: "result",
      tag: "결과",
      title: "문제를 확인한 것과 해결을 확인한 것은 같을까",
      body: "문제가 있다는 것은 확인했지만 도구가 그 문제를 푸는지와 실제 결제 여부는 검증하지 못했습니다. 개발에 앞서 말이 아니라 행동과 지출 기록으로 검증해야 한다는 것을 배웠습니다.",
    },
  ],
};

export const interviewWorker: SceneSpec = {
  slug: "interview-worker",
  name: "이 블로그",
  colors: ["#6366F1", "#38BDF8"],
  Art: BlogArt,
  host: "개인 프로젝트",
  period: "2026.06 ~ 진행 중",
  paragraphs: [
    "글을 다 읽지 않고도 내가 어떻게 일하는지 물어볼 수 있을까요? 글과 면접 연습이 맞물리는 개인 블로그를 만들고 있습니다. Cloudflare Worker 하나가 정적 페이지와 면접 API 를 같은 주소에서 내보냅니다.",
    "혼자 만들고 있습니다. 구현에는 AI 코딩 도구를 쓰고, 결정의 이유는 결정 기록으로 남깁니다.",
  ],
  brags: [
    {
      id: "deploy",
      tag: "배포",
      title: "올리는 순간 바로 공개되어도 괜찮을까",
      body: "커밋과 배포를 나눴습니다. 배포 명령은 커밋하지 않은 변경이 있으면 거부합니다.",
      evidence: { kind: "flow", nodes: ["커밋", "배포 명령", "미커밋 검사", "빌드", "공개"] },
    },
    {
      id: "cost",
      tag: "비용",
      title: "누구나 모델을 부를 수 있어도 괜찮을까",
      body: "인증 없는 모델 호출 경로를 0으로 만들었습니다. 초대 링크마다 15턴과 21일, 전체는 월 15,000원에서 막습니다.",
    },
    {
      id: "adr",
      tag: "기록",
      title: "왜 이렇게 했는지 반년 뒤에도 답할 수 있을까",
      body: "결정마다 이유와 버린 대안을 적은 결정 기록을 45번까지 남겼습니다.",
    },
  ],
};

export const novelTracker: SceneSpec = {
  slug: "novel-tracker",
  name: "Novel Tracker",
  colors: ["#19B8A6", "#7AD7F0"],
  Art: NovelTrackerArt,
  host: "신용보증기금 X ICT콤플렉스 채용 연계형 기업 실무 프로젝트",
  period: "2026.06 ~ 2026.09",
  paragraphs: ["웹소설의 번역, 검수, 출판 일정을 한곳에서 관리하는 운영 백오피스의 백엔드 개발에 참여했습니다."],
  // 자랑거리는 로컬 저장소의 깃 이력으로 확인한 뒤 채운다. 확인되지 않은 문구는 싣지 않는다.
  // 기업 프로젝트라 화면 녹화는 두지 않는다(C9K-419 결정 9 이후 사용자 결정 4)
  brags: [],
};
