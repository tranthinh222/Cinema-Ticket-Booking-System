import { describe, expect, it } from 'vitest';
import {
  DAY_TYPES,
  MOVIE_FORMATS,
  PRICING_TIMEZONE,
  PricingError,
  SEAT_TYPES,
  calculateBookingPricing,
  calculateCombosPricing,
  calculateSeatsPricing,
  normalizeHolidayDates,
  resolveDayType,
  resolveTicketUnitPrice,
  toVietnamDateKey,
} from '../src/pricing/index.js';

function buildSeedLikeTicketPrices() {
  const formatPrices = { '2D': 65000, '3D': 90000, IMAX: 120000 };
  const seatSurcharges = { standard: 0, vip: 20000, couple: 55000 };
  const daySurcharges = { weekday: 0, weekend: 15000, holiday: 25000 };

  let id = 1;
  const rows = [];
  for (const [format, base] of Object.entries(formatPrices)) {
    for (const [seat_type, seatSurcharge] of Object.entries(seatSurcharges)) {
      for (const [day_type, daySurcharge] of Object.entries(daySurcharges)) {
        rows.push({
          id: id++,
          cinema_id: null,
          format,
          seat_type,
          day_type,
          price: base + seatSurcharge + daySurcharge,
        });
      }
    }
  }

  // Cinema 1 local override: 2D standard weekday = 60,000 VND (instead of 65,000)
  rows.push({
    id: id++,
    cinema_id: 1,
    format: '2D',
    seat_type: 'standard',
    day_type: 'weekday',
    price: 60000,
  });

  return rows;
}

const SAMPLE_COMBOS = [
  { id: 1, name: 'Combo mẫu Sao Mai', price: 65000, is_active: true },
  { id: 2, name: 'Combo mẫu Hải Âu', price: 99000, is_active: true },
  { id: 3, name: 'Combo ngừng bán', price: 50000, is_active: false },
];

describe('pure ticket and combo pricing module', () => {
  it('exposes ERD constants', () => {
    expect(PRICING_TIMEZONE).toBe('Asia/Ho_Chi_Minh');
    expect(MOVIE_FORMATS).toEqual(['2D', '3D', 'IMAX']);
    expect(SEAT_TYPES).toEqual(['standard', 'vip', 'couple']);
    expect(DAY_TYPES).toEqual(['weekday', 'weekend', 'holiday']);
  });

  describe('toVietnamDateKey and resolveDayType', () => {
    it('evaluates Asia/Ho_Chi_Minh midnight boundaries accurately', () => {
      // 2026-04-30 is Thursday; 16:59:59Z is 23:59:59+07:00 on 2026-04-30
      expect(toVietnamDateKey('2026-04-30T16:59:59Z')).toBe('2026-04-30');
      expect(resolveDayType('2026-04-30T16:59:59Z', ['2026-05-01'])).toBe('weekday');

      // 17:00:00Z is 00:00:00+07:00 on 2026-05-01 (holiday)
      expect(toVietnamDateKey('2026-04-30T17:00:00Z')).toBe('2026-05-01');
      expect(resolveDayType('2026-04-30T17:00:00Z', ['2026-05-01'])).toBe('holiday');

      // 2026-05-01T17:30:00Z is 2026-05-02 00:30+07:00 (Saturday -> weekend)
      expect(toVietnamDateKey(new Date('2026-05-01T17:30:00Z'))).toBe('2026-05-02');
      expect(resolveDayType(new Date('2026-05-01T17:30:00Z'), ['2026-05-01'])).toBe('weekend');
    });

    it('follows ERD precedence holiday -> weekend -> weekday', () => {
      const holidays = normalizeHolidayDates([
        '2026-01-01',
        new Date('2026-04-30T00:00:00+07:00'),
        { holiday_date: '2026-05-02' }, // Saturday that is also a holiday
      ]);

      // Sunday without holiday -> weekend
      expect(resolveDayType('2026-05-03T07:00:00+07:00', holidays)).toBe('weekend');
      // Saturday that IS in holidays -> holiday takes precedence over weekend
      expect(resolveDayType('2026-05-02T12:00:00+07:00', holidays)).toBe('holiday');
      // Weekday that is in holidays -> holiday
      expect(resolveDayType('2026-04-30T19:00:00+07:00', holidays)).toBe('holiday');
      // Regular Wednesday -> weekday
      expect(resolveDayType('2026-05-06T14:00:00+07:00', holidays)).toBe('weekday');
    });

    it('rejects invalid calendar dates, missing timezones, and non-date values', () => {
      for (const badDate of [
        '2026-02-30',
        '2026-02-30T10:00:00Z',
        '2026-04-30T23:30:00',
        'not-a-date',
        '',
        null,
        undefined,
        true,
        Number.NaN,
      ]) {
        expect(() => toVietnamDateKey(badDate)).toThrowError(PricingError);
        try {
          toVietnamDateKey(badDate);
          expect.unreachable('Should throw INVALID_SHOWTIME_DATE');
        } catch (error) {
          expect(error.code).toBe('INVALID_SHOWTIME_DATE');
        }
      }
    });

    it('supports epoch ms timestamps and rejects invalid calendar dates inside Set holidays', () => {
      const epochMs = Date.parse('2026-04-30T17:00:00Z');
      expect(toVietnamDateKey(epochMs)).toBe('2026-05-01');
      expect(resolveDayType(epochMs, ['2026-05-01'])).toBe('holiday');

      try {
        resolveDayType('2026-05-01', new Set(['2026-02-30']));
        expect.unreachable('Should throw INVALID_SHOWTIME_DATE for invalid date inside Set');
      } catch (error) {
        expect(error.code).toBe('INVALID_SHOWTIME_DATE');
      }
    });
  });

  describe('resolveTicketUnitPrice', () => {
    const ticketPrices = buildSeedLikeTicketPrices();

    it('prefers cinema-specific override over chain-wide default regardless of array order', () => {
      const cinema1Weekday = resolveTicketUnitPrice({
        cinemaId: 1,
        format: '2D',
        seatType: 'standard',
        dayType: 'weekday',
        ticketPrices,
      });
      expect(cinema1Weekday).toMatchObject({
        price: 60000,
        source: 'cinema',
        cinemaId: 1,
      });

      const cinemaOverrideFirst = resolveTicketUnitPrice({
        cinemaId: 1,
        format: '2D',
        seatType: 'standard',
        dayType: 'weekday',
        ticketPrices: [...ticketPrices].reverse(),
      });
      expect(cinemaOverrideFirst).toMatchObject({
        price: 60000,
        source: 'cinema',
        cinemaId: 1,
      });

      const cinema2Weekday = resolveTicketUnitPrice({
        cinemaId: 2,
        format: '2D',
        seatType: 'standard',
        dayType: 'weekday',
        ticketPrices,
      });
      expect(cinema2Weekday).toMatchObject({
        price: 65000,
        source: 'global',
        cinemaId: null,
      });
    });

    it('supports all formats, seat types, day types, snake_case rows, and zero price', () => {
      const imaxCoupleHoliday = resolveTicketUnitPrice({
        cinema_id: 1,
        format: 'IMAX',
        seat_type: 'couple',
        day_type: 'holiday',
        ticketPrices,
      });
      // 120000 + 55000 + 25000 = 200000
      expect(imaxCoupleHoliday.price).toBe(200000);
      expect(imaxCoupleHoliday.source).toBe('global');

      const freePromo = resolveTicketUnitPrice({
        cinemaId: 5,
        format: '3D',
        seatType: 'vip',
        dayType: 'weekday',
        ticketPrices: [
          { id: 99, cinemaId: 5, format: '3D', seatType: 'vip', dayType: 'weekday', price: 0 },
        ],
      });
      expect(freePromo.price).toBe(0);
      expect(freePromo.source).toBe('cinema');
    });

    it('throws descriptive PricingError codes on invalid or missing entries', () => {
      expect(() =>
        resolveTicketUnitPrice({ format: '4DX', seatType: 'standard', dayType: 'weekday', ticketPrices }),
      ).toThrowError(/Unsupported movie format/);

      try {
        resolveTicketUnitPrice({ format: '2D', seatType: 'recliner', dayType: 'weekday', ticketPrices });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('INVALID_SEAT_TYPE');
      }

      try {
        resolveTicketUnitPrice({ format: '2D', seatType: 'standard', dayType: 'funday', ticketPrices });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('INVALID_DAY_TYPE');
      }

      try {
        resolveTicketUnitPrice({ format: '2D', seatType: 'standard', dayType: 'weekday', ticketPrices: [] });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('TICKET_PRICE_NOT_FOUND');
      }

      try {
        resolveTicketUnitPrice({
          format: '2D',
          seatType: 'standard',
          dayType: 'weekday',
          ticketPrices: [{ cinema_id: null, format: '2D', seat_type: 'standard', day_type: 'weekday', price: -5000 }],
        });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('INVALID_PRICE');
      }
    });
  });

  describe('calculateSeatsPricing', () => {
    const ticketPrices = buildSeedLikeTicketPrices();

    it('prices standard, vip, and couple seats without multiplying couple seats by span', () => {
      const result = calculateSeatsPricing({
        showtime: {
          cinema_id: 1,
          format: '2D',
          starts_at: '2026-12-16T12:30:00+07:00', // Wednesday -> weekday
        },
        seats: [
          { seat_id: 10, row_label: 'A', column_number: 1, seat_type: 'standard', span: 1 },
          { seat_id: 11, row_label: 'B', column_number: 2, seat_type: 'vip', span: 1 },
          { seat_id: 12, row_label: 'C', column_number: 1, seat_type: 'couple', span: 2 },
        ],
        ticketPrices,
      });

      expect(result.dayType).toBe('weekday');
      // 60,000 (cinema 1 override) + 85,000 (vip global) + 120,000 (couple global) = 265,000
      expect(result.seatsAmount).toBe(265000);
      expect(result.items).toHaveLength(3);
      expect(result.items[0]).toMatchObject({ seatId: 10, unitPrice: 60000, priceSource: 'cinema', span: 1 });
      expect(result.items[1]).toMatchObject({ seatId: 11, unitPrice: 85000, priceSource: 'global', span: 1 });
      expect(result.items[2]).toMatchObject({ seatId: 12, unitPrice: 120000, priceSource: 'global', span: 2 });
    });

    it('handles empty seats, explicit dayType override, null optional fields, and rejects duplicate seatIds', () => {
      const empty = calculateSeatsPricing({
        showtime: { cinemaId: 2, format: '3D', dayType: 'weekend' },
        seats: [],
        ticketPrices,
      });
      expect(empty).toEqual({ dayType: 'weekend', items: [], seatsAmount: 0 });

      const nullOptionals = calculateSeatsPricing({
        showtime: { cinemaId: null, format: '2D', dayType: null, startsAt: '2026-12-16T19:00:00+07:00' },
        seats: [{ seatId: 20, seatType: 'couple', span: null }],
        ticketPrices,
      });
      expect(nullOptionals.dayType).toBe('weekday');
      expect(nullOptionals.items[0].span).toBe(2);

      try {
        calculateSeatsPricing({
          showtime: { cinemaId: 2, format: '2D', startsAt: '2026-12-16T10:00:00Z' },
          seats: [
            { seatId: 5, seatType: 'standard' },
            { seatId: 5, seatType: 'standard' },
          ],
          ticketPrices,
        });
        expect.unreachable('Should throw DUPLICATE_SEAT_ID');
      } catch (error) {
        expect(error).toBeInstanceOf(PricingError);
        expect(error.code).toBe('DUPLICATE_SEAT_ID');
      }
    });
  });

  describe('calculateCombosPricing', () => {
    it('calculates subtotals and handles empty selections and free promos', () => {
      expect(calculateCombosPricing({ selections: [], combos: SAMPLE_COMBOS })).toEqual({
        items: [],
        combosAmount: 0,
      });

      const freeComboResult = calculateCombosPricing({
        selections: [{ comboId: 99, quantity: 2 }],
        combos: [{ id: 99, name: 'Free Promo Combo', price: 0, is_active: true }],
      });
      expect(freeComboResult.combosAmount).toBe(0);
      expect(freeComboResult.items[0].lineTotal).toBe(0);

      const result = calculateCombosPricing({
        selections: [
          { combo_id: 1, quantity: 2 },
          { comboId: 2, quantity: 1 },
        ],
        combos: SAMPLE_COMBOS,
      });
      expect(result).toEqual({
        items: [
          { comboId: 1, name: 'Combo mẫu Sao Mai', quantity: 2, unitPrice: 65000, lineTotal: 130000 },
          { comboId: 2, name: 'Combo mẫu Hải Âu', quantity: 1, unitPrice: 99000, lineTotal: 99000 },
        ],
        combosAmount: 229000,
      });
    });

    it('rejects missing, inactive, duplicate, and invalid-quantity combos', () => {
      try {
        calculateCombosPricing({ selections: [{ comboId: 999, quantity: 1 }], combos: SAMPLE_COMBOS });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('COMBO_NOT_FOUND');
      }

      try {
        calculateCombosPricing({ selections: [{ comboId: 3, quantity: 1 }], combos: SAMPLE_COMBOS });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('COMBO_INACTIVE');
      }

      expect(
        calculateCombosPricing({
          selections: [{ comboId: 3, quantity: 1 }],
          combos: SAMPLE_COMBOS,
          allowInactive: true,
        }).combosAmount,
      ).toBe(50000);

      for (const badQty of [0, -2, 1.5, '2']) {
        try {
          calculateCombosPricing({ selections: [{ comboId: 1, quantity: badQty }], combos: SAMPLE_COMBOS });
          expect.unreachable();
        } catch (error) {
          expect(error.code).toBe('INVALID_QUANTITY');
        }
      }

      try {
        calculateCombosPricing({
          selections: [
            { comboId: 1, quantity: 1 },
            { comboId: 1, quantity: 2 },
          ],
          combos: SAMPLE_COMBOS,
        });
        expect.unreachable();
      } catch (error) {
        expect(error.code).toBe('DUPLICATE_COMBO_ID');
      }

      try {
        calculateCombosPricing({
          selections: [{ comboId: 1, quantity: Number.MAX_SAFE_INTEGER }],
          combos: SAMPLE_COMBOS,
        });
        expect.unreachable('Should throw AMOUNT_OVERFLOW');
      } catch (error) {
        expect(error.code).toBe('AMOUNT_OVERFLOW');
      }
    });
  });

  describe('calculateBookingPricing', () => {
    it('is pure, never mutates frozen inputs, and computes totalAmount = seatsAmount + combosAmount', () => {
      const ticketPrices = Object.freeze(buildSeedLikeTicketPrices().map((row) => Object.freeze(row)));
      const combos = Object.freeze(SAMPLE_COMBOS.map((row) => Object.freeze(row)));
      const holidays = Object.freeze([Object.freeze({ holiday_date: '2026-09-02' })]);
      const showtime = Object.freeze({
        cinema_id: 1,
        format: '2D',
        starts_at: '2026-09-02T19:00:00+07:00',
      });
      const seats = Object.freeze([
        Object.freeze({ seat_id: 1, row_label: 'A', column_number: 1, seat_type: 'standard', span: 1 }),
        Object.freeze({ seat_id: 2, row_label: 'B', column_number: 1, seat_type: 'vip', span: 1 }),
      ]);
      const comboSelections = Object.freeze([Object.freeze({ combo_id: 1, quantity: 2 })]);

      const first = calculateBookingPricing({
        showtime,
        seats,
        comboSelections,
        ticketPrices,
        combos,
        holidays,
      });
      const second = calculateBookingPricing({
        showtime,
        seats,
        comboSelections,
        ticketPrices,
        combos,
        holidays,
      });

      expect(first).toEqual(second);
      expect(first.dayType).toBe('holiday');
      // 2D standard holiday = 65000 + 0 + 25000 = 90000; 2D vip holiday = 65000 + 20000 + 25000 = 110000
      expect(first.seatsAmount).toBe(200000);
      expect(first.combosAmount).toBe(130000);
      expect(first.totalAmount).toBe(330000);
      expect(first.totalAmount).toBe(first.seatsAmount + first.combosAmount);
    });
  });
});
