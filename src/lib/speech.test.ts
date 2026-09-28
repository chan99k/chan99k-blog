import { describe, it, expect } from "vitest";
import { speechRecognitionCtor } from "./speech";

class Standard {}
class Webkit {}

describe("speechRecognitionCtor", () => {
  it("둘 다 없으면 null이다. 이때 화면은 마이크 없이 입력창만 그린다 (AC17)", () => {
    expect(speechRecognitionCtor({})).toBeNull();
  });

  it("webkit 접두사만 있으면 그것을 쓴다 (Chrome, Safari)", () => {
    expect(speechRecognitionCtor({ webkitSpeechRecognition: Webkit })).toBe(Webkit);
  });

  it("둘 다 있으면 표준을 쓴다", () => {
    expect(
      speechRecognitionCtor({ SpeechRecognition: Standard, webkitSpeechRecognition: Webkit }),
    ).toBe(Standard);
  });
});
