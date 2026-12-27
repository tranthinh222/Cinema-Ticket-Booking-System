export const BOOKING_STEPS = Object.freeze(["combos", "customer", "summary"]);

export const BOOKING_STEP_META = Object.freeze({
  combos: Object.freeze({
    index: 0,
    label: "Chọn bắp nước",
    shortLabel: "Bắp nước",
  }),
  customer: Object.freeze({
    index: 1,
    label: "Thông tin khách hàng",
    shortLabel: "Thông tin",
  }),
  summary: Object.freeze({
    index: 2,
    label: "Tóm tắt đơn",
    shortLabel: "Tóm tắt",
  }),
});

export const MAX_COMBO_QUANTITY = 20;

export const BOOKING_ACTIONS = Object.freeze({
  SET_STEP: "SET_STEP",
  NEXT_STEP: "NEXT_STEP",
  PREV_STEP: "PREV_STEP",
  SET_SHOWTIME: "SET_SHOWTIME",
  SET_SEATS: "SET_SEATS",
  INCREMENT_COMBO: "INCREMENT_COMBO",
  DECREMENT_COMBO: "DECREMENT_COMBO",
  SET_COMBO_QUANTITY: "SET_COMBO_QUANTITY",
  CLEAR_COMBOS: "CLEAR_COMBOS",
  UPDATE_CUSTOMER_FIELD: "UPDATE_CUSTOMER_FIELD",
  PREFILL_CUSTOMER: "PREFILL_CUSTOMER",
  VALIDATE_CUSTOMER: "VALIDATE_CUSTOMER",
  SUBMIT_START: "SUBMIT_START",
  SUBMIT_SUCCESS: "SUBMIT_SUCCESS",
  SUBMIT_ERROR: "SUBMIT_ERROR",
  RESET_BOOKING: "RESET_BOOKING",
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VIETNAM_PHONE_PATTERN = /^(?:\+84[1-9]\d{7,9}|0[1-9]\d{8,9})$/;

const DEFAULT_SHOWTIME = Object.freeze({
  id: null,
  movieTitle: "Suất chiếu đang chọn",
  cinemaId: null,
  cinemaName: "Cụm rạp Cinema",
  roomName: null,
  format: "2D",
  startsAt: null,
});

function createIdleSubmission() {
  return {
    status: "idle",
    error: null,
    booking: null,
  };
}

function normalizeShowtime(input, base = DEFAULT_SHOWTIME) {
  const raw = input && typeof input === "object" ? input : {};
  return {
    ...base,
    ...raw,
    id: raw.id !== undefined ? raw.id : base.id,
    movieTitle: raw.movieTitle ?? raw.movie_title ?? base.movieTitle,
    cinemaId:
      raw.cinemaId !== undefined
        ? raw.cinemaId
        : raw.cinema_id !== undefined
          ? raw.cinema_id
          : base.cinemaId,
    cinemaName: raw.cinemaName ?? raw.cinema_name ?? base.cinemaName,
    roomName:
      raw.roomName !== undefined
        ? raw.roomName
        : raw.room_name !== undefined
          ? raw.room_name
          : base.roomName,
    format: raw.format ?? base.format,
    startsAt:
      raw.startsAt !== undefined
        ? raw.startsAt
        : raw.starts_at !== undefined
          ? raw.starts_at
          : base.startsAt,
  };
}

export function validateCustomerInfo(customer = {}) {
  const errors = {};
  const fullName = String(customer.fullName ?? "").trim();
  const email = String(customer.email ?? "").trim();
  const normalizedPhone = String(customer.phone ?? "").replace(/[\s.-]/g, "");

  if (fullName.length < 2) {
    errors.fullName = "Vui lòng nhập họ và tên (ít nhất 2 ký tự).";
  }

  if (!EMAIL_PATTERN.test(email)) {
    errors.email = "Vui lòng nhập địa chỉ email hợp lệ để nhận vé điện tử.";
  }

  if (!VIETNAM_PHONE_PATTERN.test(normalizedPhone)) {
    errors.phone = "Vui lòng nhập số điện thoại hợp lệ (9–11 chữ số).";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

function normalizeInitialSelections(selections) {
  if (!Array.isArray(selections)) return [];
  const merged = new Map();
  for (const item of selections) {
    if (!item || typeof item !== "object") continue;
    const comboId = item.comboId ?? item.combo_id;
    const qty = Math.trunc(Number(item.quantity));
    if (!Number.isSafeInteger(comboId) || comboId <= 0) continue;
    if (!Number.isFinite(qty) || qty <= 0) continue;
    merged.set(comboId, Math.min(MAX_COMBO_QUANTITY, (merged.get(comboId) ?? 0) + qty));
  }
  return Array.from(merged.entries(), ([comboId, quantity]) => ({ comboId, quantity }));
}

export function createInitialBookingState(overrides = {}) {
  const safeOverrides = overrides && typeof overrides === "object" ? overrides : {};
  const customer = {
    fullName: "",
    email: "",
    phone: "",
    ...(safeOverrides.customer && typeof safeOverrides.customer === "object" ? safeOverrides.customer : {}),
  };
  let step = BOOKING_STEPS.includes(safeOverrides.step) ? safeOverrides.step : "combos";
  if (step === "summary" && !validateCustomerInfo(customer).valid) {
    step = "customer";
  }

  return {
    step,
    showtime: normalizeShowtime(safeOverrides.showtime, DEFAULT_SHOWTIME),
    seats: Array.isArray(safeOverrides.seats) ? [...safeOverrides.seats] : [],
    holdId: safeOverrides.holdId ?? null,
    holdToken: safeOverrides.holdToken ?? safeOverrides.hold_token ?? null,
    holdExpiresAt: safeOverrides.holdExpiresAt ?? safeOverrides.hold_expires_at ?? null,
    comboSelections: normalizeInitialSelections(safeOverrides.comboSelections),
    customer,
    customerErrors: {},
    submission: createIdleSubmission(),
  };
}

function setComboQuantity(selections, comboId, nextQuantity) {
  if (!Number.isSafeInteger(comboId) || comboId <= 0) {
    return selections;
  }

  const parsedQty = Math.trunc(Number(nextQuantity));
  const clampedQty = Number.isFinite(parsedQty) ? Math.max(0, Math.min(MAX_COMBO_QUANTITY, parsedQty)) : 0;

  if (clampedQty <= 0) {
    return selections.filter((item) => item.comboId !== comboId);
  }

  const existingIndex = selections.findIndex((item) => item.comboId === comboId);
  if (existingIndex === -1) {
    return [...selections, { comboId, quantity: clampedQty }];
  }

  return selections.map((item, idx) => (idx === existingIndex ? { ...item, quantity: clampedQty } : item));
}

export function bookingReducer(state, action) {
  if (!action || typeof action.type !== "string") {
    return state;
  }

  switch (action.type) {
    case BOOKING_ACTIONS.SET_STEP: {
      const target = action.payload;
      if (!BOOKING_STEPS.includes(target)) {
        return state;
      }
      if (target === "summary") {
        const check = validateCustomerInfo(state.customer);
        if (!check.valid) {
          return {
            ...state,
            step: "customer",
            customerErrors: check.errors,
          };
        }
        return {
          ...state,
          step: "summary",
          customerErrors: {},
        };
      }
      return {
        ...state,
        step: target,
      };
    }

    case BOOKING_ACTIONS.NEXT_STEP: {
      if (state.step === "combos") {
        return {
          ...state,
          step: "customer",
        };
      }
      if (state.step === "customer") {
        const check = validateCustomerInfo(state.customer);
        if (!check.valid) {
          return {
            ...state,
            step: "customer",
            customerErrors: check.errors,
          };
        }
        return {
          ...state,
          step: "summary",
          customerErrors: {},
        };
      }
      return state;
    }

    case BOOKING_ACTIONS.PREV_STEP: {
      if (state.step === "summary") {
        return { ...state, step: "customer" };
      }
      if (state.step === "customer") {
        return { ...state, step: "combos" };
      }
      return state;
    }

    case BOOKING_ACTIONS.SET_SHOWTIME: {
      if (!action.payload || typeof action.payload !== "object") {
        return state;
      }
      return {
        ...state,
        showtime: normalizeShowtime(action.payload, state.showtime),
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.SET_SEATS: {
      const payload = action.payload && typeof action.payload === "object" ? action.payload : {};
      return {
        ...state,
        seats: Array.isArray(payload.seats) ? [...payload.seats] : state.seats,
        holdId: payload.holdId !== undefined ? payload.holdId : state.holdId,
        holdToken:
          payload.holdToken !== undefined
            ? payload.holdToken
            : payload.hold_token !== undefined
              ? payload.hold_token
              : state.holdToken,
        holdExpiresAt:
          payload.holdExpiresAt !== undefined
            ? payload.holdExpiresAt
            : payload.hold_expires_at !== undefined
              ? payload.hold_expires_at
              : state.holdExpiresAt,
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.INCREMENT_COMBO: {
      const comboId = action.payload;
      const current = state.comboSelections.find((item) => item.comboId === comboId)?.quantity ?? 0;
      return {
        ...state,
        comboSelections: setComboQuantity(state.comboSelections, comboId, current + 1),
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.DECREMENT_COMBO: {
      const comboId = action.payload;
      const current = state.comboSelections.find((item) => item.comboId === comboId)?.quantity ?? 0;
      return {
        ...state,
        comboSelections: setComboQuantity(state.comboSelections, comboId, current - 1),
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.SET_COMBO_QUANTITY: {
      const { comboId, quantity } = action.payload ?? {};
      return {
        ...state,
        comboSelections: setComboQuantity(state.comboSelections, comboId, quantity),
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.CLEAR_COMBOS: {
      if (state.comboSelections.length === 0) {
        return state;
      }
      return {
        ...state,
        comboSelections: [],
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.UPDATE_CUSTOMER_FIELD: {
      const { field, value } = action.payload ?? {};
      if (!["fullName", "email", "phone"].includes(field)) {
        return state;
      }
      const nextErrors = { ...state.customerErrors };
      delete nextErrors[field];
      return {
        ...state,
        customer: {
          ...state.customer,
          [field]: value,
        },
        customerErrors: nextErrors,
        submission: createIdleSubmission(),
      };
    }

    case BOOKING_ACTIONS.PREFILL_CUSTOMER: {
      const profile = action.payload ?? {};
      const nextCustomer = { ...state.customer };
      const nextErrors = { ...state.customerErrors };
      let changed = false;
      for (const field of ["fullName", "email", "phone"]) {
        if (!String(nextCustomer[field] ?? "").trim() && profile[field]) {
          nextCustomer[field] = String(profile[field]);
          delete nextErrors[field];
          changed = true;
        }
      }
      return changed ? { ...state, customer: nextCustomer, customerErrors: nextErrors } : state;
    }

    case BOOKING_ACTIONS.VALIDATE_CUSTOMER: {
      const check = validateCustomerInfo(state.customer);
      return {
        ...state,
        customerErrors: check.errors,
      };
    }

    case BOOKING_ACTIONS.SUBMIT_START: {
      return {
        ...state,
        submission: {
          status: "submitting",
          error: null,
          booking: null,
        },
      };
    }

    case BOOKING_ACTIONS.SUBMIT_SUCCESS: {
      return {
        ...state,
        submission: {
          status: "succeeded",
          error: null,
          booking: action.payload ?? null,
        },
      };
    }

    case BOOKING_ACTIONS.SUBMIT_ERROR: {
      return {
        ...state,
        submission: {
          status: "error",
          error: action.payload ?? "Không thể hoàn tất đặt vé. Vui lòng thử lại.",
          booking: null,
        },
      };
    }

    case BOOKING_ACTIONS.RESET_BOOKING: {
      return createInitialBookingState(action.payload);
    }

    default:
      return state;
  }
}
