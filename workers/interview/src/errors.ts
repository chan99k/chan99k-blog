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
 * 저장소의 값이 손상돼 있다(JSON 이 아니다). AppError 가 아니라서 화면에는 500 으로 나가고
 * 로그에 남는다. 없는 기록(404)으로 숨기지 않는 이유는 손상이 눈에 띄어야 해서다.
 * 문구에는 무엇이 손상됐는지만 넣고 자리(키)나 내용은 넣지 않는다.
 */
export class CorruptRecordError extends Error {
  constructor(what: "record") {
    super(`저장된 값이 손상됐습니다 (${what})`);
    this.name = "CorruptRecordError";
  }
}
