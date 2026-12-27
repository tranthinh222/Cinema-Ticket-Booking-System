// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { HoldCountdownBar } from "./hold-countdown-bar";

const seats = [{ label: "A1" }, { label: "A2" }];
const renderBar = (props) => render(<MemoryRouter><HoldCountdownBar seats={seats} showtimeId={79} {...props} /></MemoryRouter>);

afterEach(cleanup);

describe("HoldCountdownBar", () => {
	it("shows the held seats and the time left", () => {
		renderBar({ remaining: 545_000, phase: "active" });
		expect(screen.getByText("A1, A2")).toBeTruthy();
		expect(screen.getByRole("timer", { name: "Thời gian giữ ghế còn lại 09:05" }).textContent).toBe("09:05");
		expect(screen.getByRole("status").textContent).toBe("");
	});

	it("announces the last two minutes once", () => {
		renderBar({ remaining: 90_000, phase: "warning" });
		expect(screen.getByRole("status").textContent).toContain("Còn dưới 2 phút giữ ghế");
	});

	it("offers to pick seats again once the hold has expired", () => {
		renderBar({ remaining: 0, phase: "expired" });
		expect(screen.getByRole("alert").textContent).toContain("Hết thời gian giữ ghế");
		expect(screen.getByRole("link", { name: "Chọn lại ghế" }).getAttribute("href")).toBe("/showtimes/79/seats");
	});

	it("renders nothing without a hold", () => {
		const { container } = renderBar({ remaining: null, phase: "none" });
		expect(container.innerHTML).toBe("");
	});
});
