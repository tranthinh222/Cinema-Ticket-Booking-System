import { useCallback, useEffect, useMemo, useReducer } from "react";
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
  onConfirmBooking,
}) {
  const [state, dispatch] = useReducer(bookingReducer, initialState, createInitialBookingState);
  const session = useSession();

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
    const comboIds = new Set(combos.map((combo) => combo.id));
    const matchedSelections = state.comboSelections.filter((item) => comboIds.has(item.comboId));

    try {
      const result = calculateBookingPricing({
        showtime: state.showtime,
        seats: state.seats,
        comboSelections: matchedSelections,
        ticketPrices,
        combos,
        holidays,
      });
      return { pricing: result, pricingError: null };
    } catch (error) {
      let fallbackDayType = "weekday";
      try {
        fallbackDayType = resolveDayType(state.showtime.startsAt, holidays);
      } catch {
        fallbackDayType = "weekday";
      }

      let comboFallback = { items: [], combosAmount: 0 };
      try {
        comboFallback = calculateCombosPricing({
          selections: matchedSelections,
          combos,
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

  const confirmBooking = useCallback(async () => {
    const check = validateCustomerInfo(state.customer);
    if (!check.valid) {
      dispatch({ type: BOOKING_ACTIONS.VALIDATE_CUSTOMER });
      dispatch({ type: BOOKING_ACTIONS.SET_STEP, payload: "customer" });
      return null;
    }

    dispatch({ type: BOOKING_ACTIONS.SUBMIT_START });
    try {
      const payload = onConfirmBooking
        ? await onConfirmBooking({ state, pricing })
        : {
            mode: "preview",
            showtimeId: state.showtime.id,
            holdId: state.holdId,
            customer: {
              fullName: state.customer.fullName.trim(),
              email: state.customer.email.trim(),
              phone: state.customer.phone.trim(),
            },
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
    }
  }, [onConfirmBooking, pricing, state]);

  const value = useMemo(
    () => ({
      state,
      dispatch,
      combos,
      ticketPrices,
      holidays,
      pricing,
      pricingError,
      setStep,
      nextStep,
      prevStep,
      incrementCombo,
      decrementCombo,
      setComboQuantity,
      clearCombos,
      updateCustomerField,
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
      prevStep,
      pricing,
      pricingError,
      setComboQuantity,
      setStep,
      state,
      ticketPrices,
      updateCustomerField,
    ],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}
