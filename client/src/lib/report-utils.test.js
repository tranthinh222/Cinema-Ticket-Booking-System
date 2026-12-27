import { describe, expect, it } from "vitest";
import { chartRows, dayCount, displayDay, parseDisplayDay, presetDates, shiftDay, vietnamToday } from "./report-utils";

describe("Vietnamese report dates", () => {
  it("displays and validates dd/mm/yyyy without browser locale ambiguity", () => {
    expect(displayDay("2026-09-01")).toBe("01/09/2026");
    expect(parseDisplayDay("01/09/2026")).toBe("2026-09-01");
    expect(parseDisplayDay("31/02/2026")).toBeNull();
    expect(parseDisplayDay("01/13/2026")).toBeNull();
    expect(parseDisplayDay("09/01/26")).toBeNull();
    expect(vietnamToday(new Date("2026-12-20T18:00:00Z"))).toBe("2026-12-21");
  });

  it("uses inclusive local calendar ranges for presets and comparison", () => {
    expect(presetDates("month30", "2026-12-20")).toEqual({ from: "2026-11-21", to: "2026-12-20" });
    expect(presetDates("lastMonth", "2027-01-03")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(dayCount("2026-12-01", "2026-12-31")).toBe(31);
    expect(shiftDay("2027-01-01", -1)).toBe("2026-12-31");
  });
});

it("fills dates without showtimes and aggregates revenue and occupancy by week", () => {
  const rows = [{ day: "2026-12-21", revenue: 260000, tickets: 2, capacity: 15 }];
  expect(chartRows(rows, "2026-12-20", "2026-12-22")).toEqual([
    { day: "2026-12-20", revenue: 0, tickets: 0, capacity: 0, occupancyPercent: 0 },
    { day: "2026-12-21", revenue: 260000, tickets: 2, capacity: 15, occupancyPercent: 13.33 },
    { day: "2026-12-22", revenue: 0, tickets: 0, capacity: 0, occupancyPercent: 0 },
  ]);
  expect(chartRows(rows, "2026-12-20", "2026-12-22", "week")).toEqual([
    { day: "2026-12-14", revenue: 0, tickets: 0, capacity: 0, occupancyPercent: 0 },
    { day: "2026-12-21", revenue: 260000, tickets: 2, capacity: 15, occupancyPercent: 13.33 },
  ]);
});
