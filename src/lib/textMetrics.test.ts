import { describe, expect, it } from "vitest";
import { formatTextMetrics, measureReadingText } from "./textMetrics";

describe("textMetrics", () => {
  it("returns zero metrics for empty or whitespace text", () => {
    expect(measureReadingText("   \n\t  ")).toEqual({ count: 0, minutes: 0 });
    expect(formatTextMetrics("", "zh-TW")).toBe("");
  });

  it("counts CJK characters and Latin words accurately", () => {
    const metrics = measureReadingText("澄境筆記讓研究與思考更安靜 ChengJing Notes");
    expect(metrics.count).toBe(15);
    expect(metrics.minutes).toBe(1);
    expect(formatTextMetrics("澄境筆記讓研究與思考更安靜 ChengJing Notes", "zh-TW")).toBe("15 字 · 約 1 分鐘");
    expect(formatTextMetrics("Quiet notes for deep thinking", "en")).toBe("5 words · 1 min");
  });

  it("estimates longer reading durations smoothly", () => {
    const longText = "靜".repeat(700);
    expect(measureReadingText(longText)).toEqual({ count: 700, minutes: 2 });
  });
});
