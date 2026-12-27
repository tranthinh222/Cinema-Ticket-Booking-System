// Pure helpers for generating a starter seat layout that admins then fine-tune by hand.

export function rowLabel(number) {
	let label = "";
	while (number > 0) {
		number -= 1;
		label = String.fromCharCode(65 + (number % 26)) + label;
		number = Math.floor(number / 26);
	}
	return label;
}

function clampCount(value, max) {
	const count = Math.trunc(Number(value) || 0);
	return Math.min(Math.max(count, 0), max);
}

// Row type for a 1-based row: couple rows sit at the back, VIP rows are centred (leaning back) in the rest.
export function rowType(row, totalRows, { vipRows = 0, coupleRows = 0 } = {}) {
	const couple = clampCount(coupleRows, totalRows);
	if (row > totalRows - couple) return "couple";
	const front = totalRows - couple;
	const vip = clampCount(vipRows, front);
	const firstVip = Math.ceil((front - vip) / 2) + 1;
	return row >= firstVip && row < firstVip + vip ? "vip" : "standard";
}

function occupiedBy(seats) {
	const cells = new Set();
	for (const seat of seats) {
		for (let offset = 0; offset < (seat.span ?? 1); offset++) {
			cells.add(`${seat.row_label}:${seat.column_number + offset}`);
		}
	}
	return cells;
}

// Seats for every free cell of the room. Existing seats (saved or drafted) are never overlapped,
// and the optional aisle column is left empty.
export function generateSeats(room, existing = [], { vipRows = 0, coupleRows = 0, aisleAfter = 0 } = {}) {
	const taken = occupiedBy(existing);
	const aisle = clampCount(aisleAfter, room.total_columns - 1);
	const isFree = (label, column) => column <= room.total_columns
		&& !(aisle && column === aisle + 1) && !taken.has(`${label}:${column}`);
	const seats = [];
	for (let row = 1; row <= room.total_rows; row++) {
		const label = rowLabel(row);
		const seat_type = rowType(row, room.total_rows, { vipRows, coupleRows });
		const span = seat_type === "couple" ? 2 : 1;
		for (let column = 1; column <= room.total_columns; column++) {
			if (!isFree(label, column) || (span === 2 && !isFree(label, column + 1))) continue;
			seats.push({ row_label: label, column_number: column, seat_type, span, is_active: true });
			column += span - 1;
		}
	}
	return seats;
}
