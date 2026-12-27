import { describe, expect, it } from "vitest";
import { HOLD_WARNING_MS, formatCountdown, holdPhase, holdRemainingMs } from "./hold-countdown";

const now = Date.parse("2026-12-27T10:00:00Z");

describe("holdRemainingMs", () => {
	it("returns the time left before the hold expires", () => {
		expect(holdRemainingMs("2026-12-27T10:09:30Z", now)).toBe(570_000);
	});
	it("never goes below zero", () => {
		expect(holdRemainingMs("2026-12-27T09:59:00Z", now)).toBe(0);
	});
	it("returns null without a usable expiry", () => {
		expect(holdRemainingMs(null, now)).toBeNull();
		expect(holdRemainingMs("not a date", now)).toBeNull();
	});
});

describe("formatCountdown", () => {
	it("pads minutes and seconds", () => {
		expect(formatCountdown(545_000)).toBe("09:05");
	});
	it("rounds partial seconds up", () => {
		expect(formatCountdown(400)).toBe("00:01");
	});
	it("shows 00:00 once the hold is over", () => {
		expect(formatCountdown(0)).toBe("00:00");
		expect(formatCountdown(-5)).toBe("00:00");
	});
});

describe("holdPhase", () => {
	it("is active with more than two minutes left", () => {
		expect(holdPhase(HOLD_WARNING_MS + 1)).toBe("active");
	});
	it("warns for the last two minutes", () => {
		expect(holdPhase(HOLD_WARNING_MS)).toBe("warning");
		expect(holdPhase(1)).toBe("warning");
	});
	it("is expired at zero and none without a hold", () => {
		expect(holdPhase(0)).toBe("expired");
		expect(holdPhase(null)).toBe("none");
	});
});
