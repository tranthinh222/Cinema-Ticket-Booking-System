import { describe, expect, it } from "vitest";
import { generateSeats, rowLabel, rowType } from "./seat-layout";

const codes = (seats) => seats.map((seat) => `${seat.row_label}${seat.column_number}`);

describe("seat layout generator", () => {
	it("labels rows like the seat map", () => {
		expect([1, 2, 26, 27].map(rowLabel)).toEqual(["A", "B", "Z", "AA"]);
	});

	it("puts couple rows at the back and centres VIP rows in front of them", () => {
		const types = Array.from({ length: 8 }, (_, index) => rowType(index + 1, 8, { vipRows: 2, coupleRows: 1 }));
		expect(types).toEqual(["standard", "standard", "standard", "vip", "vip", "standard", "standard", "couple"]);
	});

	it("clamps counts that do not fit the room", () => {
		expect(rowType(1, 3, { vipRows: 9, coupleRows: 0 })).toBe("vip");
		expect(rowType(1, 3, { coupleRows: 9 })).toBe("couple");
		expect(rowType(2, 3, { vipRows: -4, coupleRows: "x" })).toBe("standard");
	});

	it("fills every cell of an empty room with standard seats by default", () => {
		const seats = generateSeats({ total_rows: 2, total_columns: 3 });
		expect(codes(seats)).toEqual(["A1", "A2", "A3", "B1", "B2", "B3"]);
		expect(seats.every((seat) => seat.seat_type === "standard" && seat.span === 1 && seat.is_active)).toBe(true);
	});

	it("pairs couple seats and drops a leftover single cell", () => {
		const seats = generateSeats({ total_rows: 1, total_columns: 5 }, [], { coupleRows: 1 });
		expect(codes(seats)).toEqual(["A1", "A3"]);
		expect(seats.every((seat) => seat.span === 2)).toBe(true);
	});

	it("keeps the aisle column empty", () => {
		const seats = generateSeats({ total_rows: 1, total_columns: 5 }, [], { aisleAfter: 2 });
		expect(codes(seats)).toEqual(["A1", "A2", "A4", "A5"]);
	});

	it("never overlaps seats that already exist", () => {
		const existing = [{ row_label: "A", column_number: 2, span: 2, seat_type: "couple" }];
		const seats = generateSeats({ total_rows: 1, total_columns: 5 }, existing);
		expect(codes(seats)).toEqual(["A1", "A4", "A5"]);
	});

	it("does not split a couple seat across the aisle or an existing seat", () => {
		const existing = [{ row_label: "A", column_number: 3, span: 1 }];
		const seats = generateSeats({ total_rows: 1, total_columns: 8 }, existing, { coupleRows: 1, aisleAfter: 5 });
		expect(codes(seats)).toEqual(["A1", "A4", "A7"]);
	});
});
