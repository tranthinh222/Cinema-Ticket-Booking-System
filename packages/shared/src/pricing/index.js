export const PRICING_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const MOVIE_FORMATS = Object.freeze(['2D', '3D', 'IMAX']);
export const SEAT_TYPES = Object.freeze(['standard', 'vip', 'couple']);
export const DAY_TYPES = Object.freeze(['weekday', 'weekend', 'holiday']);

const MOVIE_FORMAT_SET = new Set(MOVIE_FORMATS);
const SEAT_TYPE_SET = new Set(SEAT_TYPES);
const DAY_TYPE_SET = new Set(DAY_TYPES);

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATE_PREFIX_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/;
const TIMEZONE_SUFFIX_PATTERN = /(?:Z|[+-]\d{2}:\d{2})$/i;

const vietnamDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PRICING_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export class PricingError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
    this.details = details;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

function isPositiveSafeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeSafeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function assertValidCalendarDate(year, month, day, rawValue) {
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(probe.getTime()) ||
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new PricingError('INVALID_SHOWTIME_DATE', 'Showtime or holiday date is not a valid calendar date', {
      value: rawValue,
    });
  }
}

/**
 * Converts a Date, ISO timestamp, epoch ms, or YYYY-MM-DD date string to a
 * canonical YYYY-MM-DD date key in Asia/Ho_Chi_Minh timezone.
 */
export function toVietnamDateKey(value) {
  if (value === null || value === undefined || typeof value === 'boolean') {
    throw new PricingError('INVALID_SHOWTIME_DATE', 'Date value must be a valid Date, timestamp, or ISO string', {
      value,
    });
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      throw new PricingError('INVALID_SHOWTIME_DATE', 'Date string cannot be empty', { value });
    }

    const match = DATE_ONLY_PATTERN.exec(trimmed);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      assertValidCalendarDate(year, month, day, value);
      return trimmed;
    }

    if (!TIMEZONE_SUFFIX_PATTERN.test(trimmed)) {
      throw new PricingError('INVALID_SHOWTIME_DATE', 'Datetime string must include an explicit timezone offset', {
        value,
      });
    }

    const prefixMatch = ISO_DATE_PREFIX_PATTERN.exec(trimmed);
    if (prefixMatch) {
      assertValidCalendarDate(Number(prefixMatch[1]), Number(prefixMatch[2]), Number(prefixMatch[3]), value);
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new PricingError('INVALID_SHOWTIME_DATE', 'Invalid showtime or holiday date string', { value });
    }
    return formatDatePartsInVietnam(parsed);
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new PricingError('INVALID_SHOWTIME_DATE', 'Invalid Date object', { value });
    }
    return formatDatePartsInVietnam(value);
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new PricingError('INVALID_SHOWTIME_DATE', 'Epoch timestamp must be finite', { value });
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new PricingError('INVALID_SHOWTIME_DATE', 'Invalid epoch timestamp', { value });
    }
    return formatDatePartsInVietnam(parsed);
  }

  throw new PricingError('INVALID_SHOWTIME_DATE', 'Unsupported date value', { value });
}

function formatDatePartsInVietnam(date) {
  const parts = vietnamDateFormatter.formatToParts(date);
  let year;
  let month;
  let day;
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes holiday dates (strings, Dates, or DB rows with holiday_date/holidayDate)
 * into a Set of YYYY-MM-DD keys in Asia/Ho_Chi_Minh timezone.
 *
 * Note for PostgreSQL callers: `node-postgres` parses `DATE` columns (`holidays.holiday_date`)
 * into local-midnight JS `Date` instances, which can shift across UTC+7 if the Node host
 * runs in a timezone ahead of UTC+7. Select `holiday_date::text` or configure
 * `pg.types.setTypeParser(1082, (v) => v)` when loading holidays from DB.
 */
export function normalizeHolidayDates(holidays = []) {
  if (holidays === null || holidays === undefined) {
    return new Set();
  }

  if (typeof holidays === 'string' || typeof holidays[Symbol.iterator] !== 'function') {
    throw new PricingError('INVALID_INPUT', 'Holidays must be an iterable collection', { holidays });
  }

  const normalized = new Set();
  for (const entry of holidays) {
    const rawDate = isPlainObject(entry) ? (entry.holiday_date ?? entry.holidayDate) : entry;
    normalized.add(toVietnamDateKey(rawDate));
  }
  return normalized;
}

/**
 * Resolves day_type using ERD precedence: holiday -> weekend -> weekday
 * evaluated in Asia/Ho_Chi_Minh timezone.
 */
export function resolveDayType(startsAt, holidays = []) {
  const dateKey = toVietnamDateKey(startsAt);
  const holidaySet = holidays instanceof Set && isNormalizedKeySet(holidays) ? holidays : normalizeHolidayDates(holidays);

  if (holidaySet.has(dateKey)) {
    return 'holiday';
  }

  const match = DATE_ONLY_PATTERN.exec(dateKey);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return 'weekend';
  }
  return 'weekday';
}

function isNormalizedKeySet(set) {
  for (const item of set) {
    if (typeof item !== 'string') {
      return false;
    }
    const match = DATE_ONLY_PATTERN.exec(item);
    if (!match) {
      return false;
    }
    try {
      assertValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]), item);
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Finds the applicable ticket_prices entry, preferring a cinema-specific override
 * over the chain-wide default (cinema_id = null).
 */
export function resolveTicketUnitPrice({
  cinemaId = undefined,
  cinema_id = undefined,
  format,
  seatType = undefined,
  seat_type = undefined,
  dayType = undefined,
  day_type = undefined,
  ticketPrices,
} = {}) {
  const resolvedCinemaId = cinemaId !== undefined ? cinemaId : (cinema_id !== undefined ? cinema_id : null);
  const resolvedSeatType = seatType !== undefined ? seatType : seat_type;
  const resolvedDayType = dayType !== undefined ? dayType : day_type;

  if (resolvedCinemaId !== null && !isPositiveSafeInteger(resolvedCinemaId)) {
    throw new PricingError('INVALID_INPUT', 'cinemaId must be null or a positive integer', {
      cinemaId: resolvedCinemaId,
    });
  }
  if (!MOVIE_FORMAT_SET.has(format)) {
    throw new PricingError('INVALID_FORMAT', `Unsupported movie format: ${format}`, { format });
  }
  if (!SEAT_TYPE_SET.has(resolvedSeatType)) {
    throw new PricingError('INVALID_SEAT_TYPE', `Unsupported seat type: ${resolvedSeatType}`, {
      seatType: resolvedSeatType,
    });
  }
  if (!DAY_TYPE_SET.has(resolvedDayType)) {
    throw new PricingError('INVALID_DAY_TYPE', `Unsupported day type: ${resolvedDayType}`, {
      dayType: resolvedDayType,
    });
  }
  if (!Array.isArray(ticketPrices)) {
    throw new PricingError('INVALID_INPUT', 'ticketPrices must be an array');
  }

  let cinemaRow = null;
  let globalRow = null;

  for (const row of ticketPrices) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    const rowCinemaId = row.cinema_id !== undefined ? row.cinema_id : (row.cinemaId ?? null);
    const rowFormat = row.format;
    const rowSeatType = row.seat_type !== undefined ? row.seat_type : row.seatType;
    const rowDayType = row.day_type !== undefined ? row.day_type : row.dayType;

    if (rowFormat !== format || rowSeatType !== resolvedSeatType || rowDayType !== resolvedDayType) {
      continue;
    }

    if (resolvedCinemaId !== null && rowCinemaId === resolvedCinemaId) {
      cinemaRow = row;
      break;
    }
    if (rowCinemaId === null || rowCinemaId === undefined) {
      if (!globalRow) {
        globalRow = row;
      }
    }
  }

  const matched = cinemaRow || globalRow;
  if (!matched) {
    throw new PricingError('TICKET_PRICE_NOT_FOUND', 'No matching ticket price configured', {
      cinemaId: resolvedCinemaId,
      format,
      seatType: resolvedSeatType,
      dayType: resolvedDayType,
    });
  }

  if (!isNonNegativeSafeInteger(matched.price)) {
    throw new PricingError('INVALID_PRICE', 'Ticket price must be a non-negative integer', {
      price: matched.price,
      ticketPriceId: matched.id ?? null,
    });
  }

  const source = cinemaRow ? 'cinema' : 'global';
  return {
    price: matched.price,
    source,
    cinemaId: source === 'cinema' ? resolvedCinemaId : null,
    format,
    seatType: resolvedSeatType,
    dayType: resolvedDayType,
    ticketPriceId: matched.id ?? null,
  };
}

/**
 * Calculates itemized seat prices and seatsAmount total for a showtime.
 * Couple seats use their single ticket_prices row directly (never multiplied by span).
 */
export function calculateSeatsPricing({
  showtime,
  seats = [],
  ticketPrices = [],
  holidays = [],
} = {}) {
  if (!isPlainObject(showtime)) {
    throw new PricingError('INVALID_INPUT', 'showtime object is required');
  }
  if (!Array.isArray(seats)) {
    throw new PricingError('INVALID_INPUT', 'seats must be an array');
  }
  if (!Array.isArray(ticketPrices)) {
    throw new PricingError('INVALID_INPUT', 'ticketPrices must be an array');
  }

  const cinemaId = showtime.cinemaId !== undefined ? showtime.cinemaId : (showtime.cinema_id ?? null);
  const format = showtime.format;
  const explicitDayType = showtime.dayType !== undefined ? showtime.dayType : showtime.day_type;
  const dayType =
    explicitDayType !== undefined && explicitDayType !== null
      ? validateDayType(explicitDayType)
      : resolveDayType(showtime.startsAt !== undefined ? showtime.startsAt : showtime.starts_at, holidays);

  if (cinemaId !== null && !isPositiveSafeInteger(cinemaId)) {
    throw new PricingError('INVALID_INPUT', 'showtime cinemaId must be null or a positive integer', { cinemaId });
  }
  if (!MOVIE_FORMAT_SET.has(format)) {
    throw new PricingError('INVALID_FORMAT', `Unsupported movie format: ${format}`, { format });
  }

  const seenSeatIds = new Set();
  const items = [];
  let seatsAmount = 0;

  for (const seat of seats) {
    if (!isPlainObject(seat)) {
      throw new PricingError('INVALID_INPUT', 'Each seat entry must be an object');
    }

    const seatId = seat.seatId !== undefined ? seat.seatId : (seat.seat_id !== undefined ? seat.seat_id : (seat.id ?? null));
    if (seatId !== null) {
      if (!isPositiveSafeInteger(seatId)) {
        throw new PricingError('INVALID_INPUT', 'seatId must be a positive integer', { seatId });
      }
      if (seenSeatIds.has(seatId)) {
        throw new PricingError('DUPLICATE_SEAT_ID', `Duplicate seatId in booking: ${seatId}`, { seatId });
      }
      seenSeatIds.add(seatId);
    }

    const seatType = seat.seatType !== undefined ? seat.seatType : seat.seat_type;
    const resolved = resolveTicketUnitPrice({
      cinemaId,
      format,
      seatType,
      dayType,
      ticketPrices,
    });

    const rowLabel = seat.rowLabel !== undefined ? seat.rowLabel : (seat.row_label ?? null);
    const columnNumber = seat.columnNumber !== undefined ? seat.columnNumber : (seat.column_number ?? null);
    const span = seat.span ?? (seatType === 'couple' ? 2 : 1);

    const nextSeatsAmount = seatsAmount + resolved.price;
    if (!isNonNegativeSafeInteger(nextSeatsAmount)) {
      throw new PricingError('AMOUNT_OVERFLOW', 'Seats amount exceeds safe integer range', {
        seatsAmount,
        unitPrice: resolved.price,
      });
    }
    seatsAmount = nextSeatsAmount;
    items.push({
      seatId,
      seatType,
      rowLabel,
      columnNumber,
      span,
      unitPrice: resolved.price,
      priceSource: resolved.source,
      ticketPriceId: resolved.ticketPriceId,
    });
  }

  return {
    dayType,
    items,
    seatsAmount,
  };
}

function validateDayType(dayType) {
  if (!DAY_TYPE_SET.has(dayType)) {
    throw new PricingError('INVALID_DAY_TYPE', `Unsupported day type: ${dayType}`, { dayType });
  }
  return dayType;
}

/**
 * Calculates itemized combo subtotals and combosAmount total.
 */
export function calculateCombosPricing({
  selections = [],
  combos = [],
  allowInactive = false,
} = {}) {
  if (!Array.isArray(selections)) {
    throw new PricingError('INVALID_INPUT', 'selections must be an array');
  }
  if (!Array.isArray(combos)) {
    throw new PricingError('INVALID_INPUT', 'combos must be an array');
  }

  const catalogById = new Map();
  for (const combo of combos) {
    if (combo && typeof combo === 'object' && isPositiveSafeInteger(combo.id)) {
      catalogById.set(combo.id, combo);
    }
  }

  const seenComboIds = new Set();
  const items = [];
  let combosAmount = 0;

  for (const selection of selections) {
    if (!isPlainObject(selection)) {
      throw new PricingError('INVALID_INPUT', 'Each combo selection must be an object');
    }

    const comboId = selection.comboId !== undefined ? selection.comboId : selection.combo_id;
    const quantity = selection.quantity;

    if (!isPositiveSafeInteger(comboId)) {
      throw new PricingError('INVALID_INPUT', 'comboId must be a positive integer', { comboId });
    }
    if (seenComboIds.has(comboId)) {
      throw new PricingError('DUPLICATE_COMBO_ID', `Duplicate comboId in booking: ${comboId}`, { comboId });
    }
    seenComboIds.add(comboId);

    if (!isPositiveSafeInteger(quantity)) {
      throw new PricingError('INVALID_QUANTITY', 'Combo quantity must be a positive integer', {
        comboId,
        quantity,
      });
    }

    const combo = catalogById.get(comboId);
    if (!combo) {
      throw new PricingError('COMBO_NOT_FOUND', `Combo not found: ${comboId}`, { comboId });
    }

    const isActive = combo.is_active !== undefined ? combo.is_active : (combo.isActive !== undefined ? combo.isActive : true);
    if (!allowInactive && !isActive) {
      throw new PricingError('COMBO_INACTIVE', `Combo is inactive: ${comboId}`, { comboId });
    }

    if (!isNonNegativeSafeInteger(combo.price)) {
      throw new PricingError('INVALID_PRICE', 'Combo unit price must be a non-negative integer', {
        comboId,
        price: combo.price,
      });
    }

    const lineTotal = combo.price * quantity;
    if (!isNonNegativeSafeInteger(lineTotal)) {
      throw new PricingError('AMOUNT_OVERFLOW', 'Combo line total exceeds safe integer range', {
        comboId,
        price: combo.price,
        quantity,
      });
    }
    const nextCombosAmount = combosAmount + lineTotal;
    if (!isNonNegativeSafeInteger(nextCombosAmount)) {
      throw new PricingError('AMOUNT_OVERFLOW', 'Combos amount exceeds safe integer range', {
        combosAmount,
        lineTotal,
      });
    }
    combosAmount = nextCombosAmount;
    items.push({
      comboId,
      name: combo.name ?? null,
      quantity,
      unitPrice: combo.price,
      lineTotal,
    });
  }

  return {
    items,
    combosAmount,
  };
}

/**
 * Calculates full booking pricing matching ERD rules:
 * seatsAmount + combosAmount = totalAmount.
 */
export function calculateBookingPricing({
  showtime,
  seats = [],
  comboSelections = [],
  ticketPrices = [],
  combos = [],
  holidays = [],
  allowInactiveCombos = false,
} = {}) {
  const seatResult = calculateSeatsPricing({
    showtime,
    seats,
    ticketPrices,
    holidays,
  });

  const comboResult = calculateCombosPricing({
    selections: comboSelections,
    combos,
    allowInactive: allowInactiveCombos,
  });

  const seatsAmount = seatResult.seatsAmount;
  const combosAmount = comboResult.combosAmount;
  const totalAmount = seatsAmount + combosAmount;
  if (!isNonNegativeSafeInteger(totalAmount)) {
    throw new PricingError('AMOUNT_OVERFLOW', 'Total booking amount exceeds safe integer range', {
      seatsAmount,
      combosAmount,
    });
  }

  return {
    dayType: seatResult.dayType,
    seats: seatResult.items,
    combos: comboResult.items,
    seatsAmount,
    combosAmount,
    totalAmount,
  };
}
