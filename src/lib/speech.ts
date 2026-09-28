/**
 * 브라우저 음성 받아쓰기(Web Speech API). 녹음 파일은 만들지 않고 글자만 받는다.
 *
 * TypeScript의 DOM 타입에는 SpeechRecognition 생성자가 없어서 필요한 만큼만 적는다.
 * Chrome과 Safari는 아직 webkit 접두사로만 내놓는다.
 */
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

export type RecognitionCtor = new () => Recognition;

/**
 * 지원 여부 판정. null이면 화면은 마이크 버튼 없이 입력창만 그린다(E11).
 * window를 인자로 받아 브라우저 없이(node) 테스트할 수 있게 한다.
 */
export function speechRecognitionCtor(win: object): RecognitionCtor | null {
  const w = win as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return ((w.SpeechRecognition ?? w.webkitSpeechRecognition) as RecognitionCtor | undefined) ?? null;
}

/** 권한 거부. 이 경우 마이크를 숨기고 배너는 띄우지 않는다 */
export const isPermissionDenied = (error: string) =>
  error === "not-allowed" || error === "service-not-allowed";
