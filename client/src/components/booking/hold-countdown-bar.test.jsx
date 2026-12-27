// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldCountdownBar } from "./hold-countdown-bar";

const seats = [{ label: "A1" }, { label: "A2" }];
const renderBar = (props) => render(<MemoryRouter><HoldCountdownBar seats={seats} showtimeId={79} {...props} /></MemoryRouter>);

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

function SeatsStub() {
	const location = useLocation();
	return <p data-testid="seats-page">{JSON.stringify(location.state)}</p>;
}

const renderBookingRoute = (props) => render(
	<MemoryRouter initialEntries={["/booking/79"]}>
		<Routes>
			<Route path="/booking/:showtimeId" element={<HoldCountdownBar seats={seats} showtimeId={79} remaining={0} phase="expired" {...props} />} />
			<Route path="/showtimes/:id/seats" element={<SeatsStub />} />
		</Routes>
	</MemoryRouter>,
);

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

	it("returns to the seat map on its own a few seconds after the hold expires", () => {
		vi.useFakeTimers();
		renderBookingRoute();
		expect(screen.getByRole("alert").textContent).toContain("Tự động quay lại trang chọn ghế sau 5 giây");
		for (let i = 0; i < 4; i += 1) act(() => { vi.advanceTimersByTime(1_000); });
		expect(screen.queryByTestId("seats-page")).toBeNull();
		expect(screen.getByRole("alert").textContent).toContain("sau 1 giây");
		act(() => { vi.advanceTimersByTime(1_000); });
		expect(screen.getByTestId("seats-page").textContent).toBe(JSON.stringify({ holdExpired: true }));
	});

	it("stays put after expiry when auto return is turned off", () => {
		vi.useFakeTimers();
		renderBookingRoute({ autoReturn: false });
		for (let i = 0; i < 10; i += 1) act(() => { vi.advanceTimersByTime(1_000); });
		expect(screen.queryByTestId("seats-page")).toBeNull();
		expect(screen.getByRole("alert").textContent).not.toContain("Tự động quay lại");
	});

	it("renders nothing without a hold", () => {
		const { container } = renderBar({ remaining: null, phase: "none" });
		expect(container.innerHTML).toBe("");
	});
});
