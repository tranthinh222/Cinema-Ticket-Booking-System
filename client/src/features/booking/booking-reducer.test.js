import { describe, expect, it } from "vitest";
import {
  BOOKING_ACTIONS,
  MAX_COMBO_QUANTITY,
  bookingReducer,
  createInitialBookingState,
  validateCustomerInfo,
} from "./booking-reducer";

describe("bookingReducer and validateCustomerInfo", () => {
  it("validates Vietnamese customer fields accurately", () => {
    const invalid = validateCustomerInfo({
      fullName: "A",
      email: "not-an-email",
      phone: "12345",
    });
    expect(invalid.valid).toBe(false);
    expect(Object.keys(invalid.errors)).toEqual(["fullName", "email", "phone"]);

    const validLocal = validateCustomerInfo({
      fullName: "Đặng Thái Hòa",
      email: "hoa@example.com",
      phone: "090 123 4567",
    });
    expect(validLocal).toEqual({ valid: true, errors: {} });

    const invalidPlus84Zero = validateCustomerInfo({
      fullName: "Nguyễn Văn An",
      email: "an@example.com",
      phone: "+840912345678",
    });
    expect(invalidPlus84Zero.valid).toBe(false);
    expect(invalidPlus84Zero.errors.phone).toBeTruthy();

    const validPlus84 = validateCustomerInfo({
      fullName: "Nguyễn Văn An",
      email: "an@example.com",
      phone: "+84912345678",
    });
    expect(validPlus84).toEqual({ valid: true, errors: {} });
  });

  it("increments, decrements, sets, caps, and clears combo selections", () => {
    let state = createInitialBookingState();

    state = bookingReducer(state, { type: BOOKING_ACTIONS.INCREMENT_COMBO, payload: 1 });
    state = bookingReducer(state, { type: BOOKING_ACTIONS.INCREMENT_COMBO, payload: 1 });
    expect(state.comboSelections).toEqual([{ comboId: 1, quantity: 2 }]);

    state = bookingReducer(state, { type: BOOKING_ACTIONS.DECREMENT_COMBO, payload: 1 });
    expect(state.comboSelections).toEqual([{ comboId: 1, quantity: 1 }]);

    state = bookingReducer(state, { type: BOOKING_ACTIONS.DECREMENT_COMBO, payload: 1 });
    expect(state.comboSelections).toEqual([]);

    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SET_COMBO_QUANTITY,
      payload: { comboId: 2, quantity: 99 },
    });
    expect(state.comboSelections).toEqual([{ comboId: 2, quantity: MAX_COMBO_QUANTITY }]);

    state = bookingReducer(state, { type: BOOKING_ACTIONS.CLEAR_COMBOS });
    expect(state.comboSelections).toEqual([]);
  });

  it("clears field errors on edit and prefills only blank fields", () => {
    let state = createInitialBookingState({
      customer: { fullName: "Khách đã nhập", email: "", phone: "" },
    });

    state = bookingReducer(state, { type: BOOKING_ACTIONS.VALIDATE_CUSTOMER });
    expect(state.customerErrors.email).toBeTruthy();
    expect(state.customerErrors.phone).toBeTruthy();
    expect(state.customerErrors.fullName).toBeUndefined();

    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.UPDATE_CUSTOMER_FIELD,
      payload: { field: "email", value: "edited@example.com" },
    });
    expect(state.customerErrors.email).toBeUndefined();

    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.PREFILL_CUSTOMER,
      payload: {
        fullName: "Tên từ phiên đăng nhập",
        email: "session@example.com",
        phone: "0987654321",
      },
    });
    expect(state.customer).toEqual({
      fullName: "Khách đã nhập",
      email: "edited@example.com",
      phone: "0987654321",
    });
  });

  it("gates summary step behind customer validation and supports stepping backward", () => {
    let state = createInitialBookingState();
    expect(state.step).toBe("combos");

    // Trying to jump directly to summary without customer info redirects to customer with errors
    state = bookingReducer(state, { type: BOOKING_ACTIONS.SET_STEP, payload: "summary" });
    expect(state.step).toBe("customer");
    expect(state.customerErrors.fullName).toBeTruthy();

    // NEXT_STEP from customer stays on customer when invalid
    state = bookingReducer(state, { type: BOOKING_ACTIONS.NEXT_STEP });
    expect(state.step).toBe("customer");

    // Fill valid customer data and advance to summary
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.UPDATE_CUSTOMER_FIELD,
      payload: { field: "fullName", value: "Trần Minh" },
    });
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.UPDATE_CUSTOMER_FIELD,
      payload: { field: "email", value: "minh@example.com" },
    });
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.UPDATE_CUSTOMER_FIELD,
      payload: { field: "phone", value: "0901234567" },
    });
    state = bookingReducer(state, { type: BOOKING_ACTIONS.NEXT_STEP });
    expect(state.step).toBe("summary");
    expect(state.customerErrors).toEqual({});

    // Back steps work without validation friction
    state = bookingReducer(state, { type: BOOKING_ACTIONS.PREV_STEP });
    expect(state.step).toBe("customer");
    state = bookingReducer(state, { type: BOOKING_ACTIONS.PREV_STEP });
    expect(state.step).toBe("combos");
  });

  it("updates showtime, seats, submission lifecycle, and resets cleanly", () => {
    let state = createInitialBookingState();
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SET_SHOWTIME,
      payload: { id: 12, format: "IMAX" },
    });
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SET_SEATS,
      payload: {
        holdId: 9,
        seats: [{ seatId: 1, seatType: "vip" }],
      },
    });
    expect(state.showtime.format).toBe("IMAX");
    expect(state.holdId).toBe(9);
    expect(state.seats).toHaveLength(1);

    state = bookingReducer(state, { type: BOOKING_ACTIONS.SUBMIT_START });
    expect(state.submission.status).toBe("submitting");

    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SUBMIT_SUCCESS,
      payload: { totalAmount: 150000 },
    });
    expect(state.submission).toEqual({
      status: "succeeded",
      error: null,
      booking: { totalAmount: 150000 },
    });

    state = bookingReducer(state, { type: BOOKING_ACTIONS.RESET_BOOKING });
    expect(state.step).toBe("combos");
    expect(state.submission.status).toBe("idle");
    expect(state.showtime.startsAt).toBeNull();
  });

  it("normalizes snake_case showtimes, stores holdToken, gates summary override, and resets submission on edits", () => {
    let state = createInitialBookingState({
      step: "summary",
      showtime: {
        id: 22,
        cinema_id: 3,
        movie_title: "Phim Snake",
        cinema_name: "Rạp Snake",
        room_name: "Phòng 03",
        starts_at: "2026-12-19T19:00:00+07:00",
      },
      holdId: 44,
      holdToken: "secret-hold-token",
    });

    // Incomplete customer falls back from summary to customer
    expect(state.step).toBe("customer");
    expect(state.holdToken).toBe("secret-hold-token");
    expect(state.showtime).toMatchObject({
      id: 22,
      cinemaId: 3,
      movieTitle: "Phim Snake",
      cinemaName: "Rạp Snake",
      roomName: "Phòng 03",
      startsAt: "2026-12-19T19:00:00+07:00",
    });

    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SUBMIT_SUCCESS,
      payload: { totalAmount: 200000 },
    });
    expect(state.submission.status).toBe("succeeded");

    // Mutating combo or customer resets stale submission state
    state = bookingReducer(state, { type: BOOKING_ACTIONS.INCREMENT_COMBO, payload: 1 });
    expect(state.submission).toEqual({ status: "idle", error: null, booking: null });

    state = bookingReducer(state, { type: BOOKING_ACTIONS.SUBMIT_SUCCESS, payload: { totalAmount: 265000 } });
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SET_SEATS,
      payload: { seats: [{ seatId: 9 }], holdId: 55, holdToken: "token-2" },
    });
    expect(state.holdId).toBe(55);
    expect(state.holdToken).toBe("token-2");
    expect(state.submission.status).toBe("idle");
  });
});
