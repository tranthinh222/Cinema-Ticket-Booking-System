import { describe, expect, it } from "vitest";
import { comboContents } from "./combo-contents";

describe("comboContents", () => {
	it("draws one bucket and one drink for a basic combo", () => {
		expect(comboContents("Một bắp rang và một nước ngọt")).toEqual({ cups: 1, buckets: 1, large: false });
	});
	it("counts two drinks and a large bucket", () => {
		expect(comboContents("Một bắp rang lớn và hai nước ngọt")).toEqual({ cups: 2, buckets: 1, large: true });
	});
	it("reads digits and cup words", () => {
		expect(comboContents("2 bắp, 3 ly nước")).toEqual({ cups: 3, buckets: 2, large: false });
	});
	it("shows drinks only when there is no popcorn", () => {
		expect(comboContents("Nước ngọt")).toEqual({ cups: 1, buckets: 0, large: false });
	});
	it("falls back to one bucket for unknown text", () => {
		expect(comboContents("Combo bí mật")).toEqual({ cups: 0, buckets: 1, large: false });
	});
	it("treats family combos as large", () => {
		expect(comboContents("Combo gia đình: hai bắp và ba nước").large).toBe(true);
	});
});
