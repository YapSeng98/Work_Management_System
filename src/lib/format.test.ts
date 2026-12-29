import { describe, expect, it } from "vitest";
import { dayLabel, mailTime } from "./format";

// The item sheet's "Last mail" in the app's date style (UI/UX built-vs-mock, 2026-12-28): the day as dayLabel
// shows it, then the wall time as the brief wrote it (no time-zone change).
describe("mailTime", () => {
  const fri = dayLabel(new Date(2026, 9, 30));
  it("formats the brief's two shapes", () => {
    expect(mailTime("2026-10-30 07:40")).toBe(`${fri} 07:40`);
    expect(mailTime("2026-10-30T07:40")).toBe(`${fri} 07:40`);
    expect(mailTime(" 2026-10-30T07:40:59+08:00 ")).toBe(`${fri} 07:40`);
  });
  it("shows anything else as it came", () => {
    expect(mailTime("yesterday evening")).toBe("yesterday evening");
    expect(mailTime("2026-13-45 07:40")).toBe("2026-13-45 07:40");
  });
});
