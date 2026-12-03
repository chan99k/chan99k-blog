/**
 * 계층 경계 노트 —
 * AppError는 application 계층까지 올라올 수 있는 유일한 "바깥" 타입이다.
 * 프레임워크도 플랫폼 타입도 끌고 오지 않는 순수 Error 서브클래스이며,
 * status를 들고 있는 대신 라우트가 코드→상태 매핑 테이블을 관리하지 않아도 된다.
 * domain 계층은 이것조차 쓰지 않는다 — 도메인은 던지지 않고 판정 결과를 돌려준다.
 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/**
 * 저장소의 값이 손상돼 있다(JSON 이 아니거나, 객체가 아니거나, 읽을 줄 아는 판인데 모양이 틀리다.
 * recordDamage). AppError 가 아니라서 화면에는 500 으로 나가고
 * 로그에 남는다. 없는 기록(404)으로 숨기지 않는 이유는 손상이 눈에 띄어야 해서다.
 * 문구에는 무엇이 손상됐는지만 넣고 자리(키)나 내용은 넣지 않는다.
 */
export class CorruptRecordError extends Error {
  constructor(what: "record") {
    super(`저장된 값이 손상됐습니다 (${what})`);
    this.name = "CorruptRecordError";
  }
}

/** 손상된 기록을 치우다 남은 것. 지우는 순서와 같다 */
export type LeftoverPart = "transcript" | "report" | "candidates" | "live" | "record";

/**
 * 손상된 기록을 치우다 일부를 지우지 못했다. 화면에는 500 과 코드만 나가고, 무엇이 남았는지는
 * 라우트가 로그로 남긴다(application 은 로그를 쓰지 않는다). details 에 싣지 않는 이유:
 * 화면이 알아야 할 것은 "다시 누르면 된다"뿐이다.
 * 기록 키는 마지막에 지우므로, 이 오류가 나면 기록 키는 항상 남아 있고 다시 지울 수 있다.
 */
export class IncompleteDeleteError extends AppError {
  constructor(public readonly remaining: LeftoverPart[]) {
    super("DELETE_INCOMPLETE", 500, "기록의 일부를 지우지 못했습니다. 잠시 뒤 다시 지워 주세요");
    this.name = "IncompleteDeleteError";
  }
}

/**
 * 분류기(모델)의 답을 읽지 못했다(502 CLASSIFIER_UNREADABLE). 화면에는 코드만 가고, 왜 읽지 못했는지는
 * 라우트가 로그로 남긴다(application 은 로그를 쓰지 않는다). reason 은 도메인이 정한 고정된 낱말이다
 */
export class ClassifierUnreadableError extends AppError {
  constructor(public readonly reason: string) {
    super("CLASSIFIER_UNREADABLE", 502, "모델의 답을 읽지 못했습니다. 다시 시도할 수 있습니다");
    this.name = "ClassifierUnreadableError";
  }
}
