import { describe, expect, it } from "vitest";
import { formatVietnamDateTime, formatVnd } from "./formatters";

describe("formatVnd", () => {
  it("formats amounts in Vietnamese đồng", () => {
    expect(formatVnd(1234567)).toMatch(/^1\.234\.567\s₫$/u);
    expect(formatVnd(0)).toMatch(/^0\s₫$/u);
  });

  it("rejects non-finite or non-numeric amounts", () => {
    expect(() => formatVnd(Number.NaN)).toThrow(TypeError);
    expect(() => formatVnd("100000")).toThrow(TypeError);
  });
});

describe("formatVietnamDateTime", () => {
  it("converts UTC instants to the next day in Vietnam", () => {
    expect(formatVietnamDateTime("2026-12-05T17:30:00Z")).toBe(
      "06/12/2026, 00:30",
    );
  });

  it("accepts Date values and offset-aware ISO strings", () => {
    const instant = new Date("2026-12-06T16:30:00Z");
    expect(formatVietnamDateTime(instant)).toBe("06/12/2026, 23:30");
    expect(formatVietnamDateTime("2026-12-06T23:30:00+07:00")).toBe(
      "06/12/2026, 23:30",
    );
  });

  it("rejects invalid dates", () => {
    expect(() => formatVietnamDateTime("invalid")).toThrow(RangeError);
  });
});
