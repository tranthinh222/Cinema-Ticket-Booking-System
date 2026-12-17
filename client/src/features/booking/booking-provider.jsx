import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  calculateBookingPricing,
  calculateCombosPricing,
  resolveDayType,
} from "@cinema/shared/pricing";
import { useSession } from "@/lib/session";
import { BookingContext } from "./booking-context";
import {
  BOOKING_ACTIONS,
  bookingReducer,
  createInitialBookingState,
  validateCustomerInfo,
} from "./booking-reducer";

export function BookingProvider({
  children,
  initialState,
  combos = [],
  ticketPrices = [],
  holidays = [],
  pricesLoading = false,
  pricesError = null,
  onRetryPrices = null,
  onConfirmBooking,
}) {
  const [state, dispatch] = useReducer(bookingReducer, initialState, createInitialBookingState);
  const session = useSession();
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!session?.user) return;
    dispatch({
      type: BOOKING_ACTIONS.PREFILL_CUSTOMER,
      payload: {
        fullName: session.user.full_name ?? "",
        email: session.user.email ?? "",
        phone: session.user.phone ?? "",
      },
    });
  }, [session?.user]);

  const { pricing, pricingError } = useMemo(() => {
    const activeCombos = combos.filter((combo) => combo.is_active !== false);
    const comboIds = new Set(activeCombos.map((combo) => combo.id));
    const matchedSelections = state.comboSelections.filter((item) => comboIds.has(item.comboId));
    const hasShowtimeDate =
      Boolean(state.showtime?.startsAt) ||
      Boolean(state.showtime?.starts_at) ||
      Boolean(state.showtime?.dayType) ||
      Boolean(state.showtime?.day_type);

    if (state.seats.length === 0 && !hasShowtimeDate) {
      try {
        const comboOnly = calculateCombosPricing({
          selections: matchedSelections,
          combos: activeCombos,
        });
        return {
          pricing: {
            dayType: null,
            seats: [],
            combos: comboOnly.items,
            seatsAmount: 0,
            combosAmount: comboOnly.combosAmount,
            totalAmount: comboOnly.combosAmount,
          },
          pricingError: null,
        };
      } catch (error) {
        return {
          pricing: {
            dayType: null,
            seats: [],
            combos: [],
            seatsAmount: 0,
            combosAmount: 0,
            totalAmount: 0,
          },
          pricingError: error,
        };
      }
    }

    try {
      const result = calculateBookingPricing({
        showtime: state.showtime,
        seats: state.seats,
        comboSelections: matchedSelections,
        ticketPrices,
        combos: activeCombos,
        holidays,
      });
      return { pricing: result, pricingError: null };
    } catch (error) {
      let fallbackDayType = null;
      try {
        fallbackDayType = resolveDayType(state.showtime.startsAt, holidays);
      } catch {
        fallbackDayType = null;
      }

      let comboFallback = { items: [], combosAmount: 0 };
      try {
        comboFallback = calculateCombosPricing({
          selections: matchedSelections,
          combos: activeCombos,
        });
      } catch {
        comboFallback = { items: [], combosAmount: 0 };
      }

      return {
        pricing: {
          dayType: fallbackDayType,
          seats: [],
          combos: comboFallback.items,
          seatsAmount: 0,
          combosAmount: comboFallback.combosAmount,
          totalAmount: comboFallback.combosAmount,
        },
        pricingError: error,
      };
    }
  }, [combos, holidays, state.comboSelections, state.seats, state.showtime, ticketPrices]);

  const setStep = useCallback((step) => {
    dispatch({ type: BOOKING_ACTIONS.SET_STEP, payload: step });
  }, []);

  const nextStep = useCallback(() => {
    dispatch({ type: BOOKING_ACTIONS.NEXT_STEP });
  }, []);

  const prevStep = useCallback(() => {
    dispatch({ type: BOOKING_ACTIONS.PREV_STEP });
  }, []);

  const incrementCombo = useCallback((comboId) => {
    dispatch({ type: BOOKING_ACTIONS.INCREMENT_COMBO, payload: comboId });
  }, []);

  const decrementCombo = useCallback((comboId) => {
    dispatch({ type: BOOKING_ACTIONS.DECREMENT_COMBO, payload: comboId });
  }, []);

  const setComboQuantity = useCallback((comboId, quantity) => {
    dispatch({ type: BOOKING_ACTIONS.SET_COMBO_QUANTITY, payload: { comboId, quantity } });
  }, []);

  const clearCombos = useCallback(() => {
    dispatch({ type: BOOKING_ACTIONS.CLEAR_COMBOS });
  }, []);

  const updateCustomerField = useCallback((field, value) => {
    dispatch({ type: BOOKING_ACTIONS.UPDATE_CUSTOMER_FIELD, payload: { field, value } });
  }, []);

  const setShowtime = useCallback((showtime) => {
    dispatch({ type: BOOKING_ACTIONS.SET_SHOWTIME, payload: showtime });
  }, []);

  const setSeats = useCallback((seatPayload) => {
    dispatch({ type: BOOKING_ACTIONS.SET_SEATS, payload: seatPayload });
  }, []);

  const resetBooking = useCallback((overrides) => {
    dispatch({ type: BOOKING_ACTIONS.RESET_BOOKING, payload: overrides });
  }, []);

  const confirmBooking = useCallback(async () => {
    if (submittingRef.current || state.submission.status === "submitting") {
      return null;
    }

    const check = validateCustomerInfo(state.customer);
    if (!check.valid) {
      dispatch({ type: BOOKING_ACTIONS.VALIDATE_CUSTOMER });
      dispatch({ type: BOOKING_ACTIONS.SET_STEP, payload: "customer" });
      return null;
    }

    if (pricesLoading || Boolean(pricesError) || Boolean(pricingError)) {
      return null;
    }

    submittingRef.current = true;
    dispatch({ type: BOOKING_ACTIONS.SUBMIT_START });
    try {
      const normalizedCustomer = {
        fullName: state.customer.fullName.trim(),
        email: state.customer.email.trim(),
        phone: state.customer.phone.replace(/[\s.-]/g, ""),
      };
      const payload = onConfirmBooking
        ? await onConfirmBooking({ state, pricing, customer: normalizedCustomer })
        : {
            mode: "preview",
            showtimeId: state.showtime.id,
            holdId: state.holdId,
            holdToken: state.holdToken,
            customer: normalizedCustomer,
            seatsAmount: pricing.seatsAmount,
            combosAmount: pricing.combosAmount,
            totalAmount: pricing.totalAmount,
          };
      dispatch({ type: BOOKING_ACTIONS.SUBMIT_SUCCESS, payload });
      return payload;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chưa thể xác nhận đơn đặt vé. Vui lòng thử lại.";
      dispatch({ type: BOOKING_ACTIONS.SUBMIT_ERROR, payload: message });
      return null;
    } finally {
      submittingRef.current = false;
    }
  }, [onConfirmBooking, pricesError, pricesLoading, pricing, pricingError, state]);

  const value = useMemo(
    () => ({
      state,
      dispatch,
      combos,
      ticketPrices,
      holidays,
      pricing,
      pricingError,
      pricesLoading,
      pricesError,
      onRetryPrices,
      setStep,
      nextStep,
      prevStep,
      setShowtime,
      setSeats,
      incrementCombo,
      decrementCombo,
      setComboQuantity,
      clearCombos,
      updateCustomerField,
      resetBooking,
      confirmBooking,
    }),
    [
      clearCombos,
      combos,
      confirmBooking,
      decrementCombo,
      holidays,
      incrementCombo,
      nextStep,
      onRetryPrices,
      prevStep,
      pricesError,
      pricesLoading,
      pricing,
      pricingError,
      resetBooking,
      setComboQuantity,
      setSeats,
      setShowtime,
      setStep,
      state,
      ticketPrices,
      updateCustomerField,
    ],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}
