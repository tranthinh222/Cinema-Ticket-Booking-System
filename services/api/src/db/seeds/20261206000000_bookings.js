// Demo bookings, booking_seats, booking_combos, tickets, and payment_events
// for analytics and ticket check-in (QR scanning) workflows.
//
// Cross-DB demo assumptions (on freshly seeded databases):
//   - payment_transaction_id 1, 2, 3 and fixed demo seat price (65000 VND) align with
//     cinema_payment's 20261206000000_payment_transactions_and_webhook_deliveries.js.
//   - Binds to cinema-demo-sao-mai and a now_showing movie so staff.saomai@cinema.local
//     and manager.saomai@cinema.local have cinema-scoped access for check-in and analytics.
//
// Idempotent: skips each demo booking code if it already exists without mutating seat state.

const DEMO_CINEMA_SLUG = 'cinema-demo-sao-mai';
const DEMO_BOOKING_CONFIRMED_CODE = 'DEMOBK01';
const DEMO_BOOKING_PENDING_CODE = 'DEMOBK02';
const DEMO_BOOKING_REFUNDED_CODE = 'DEMOBK03';
const DEMO_SEAT_PRICE = 65000;

async function ensureDemoShowtime(trx) {
  const cinema =
    (await trx('cinemas').where({ slug: DEMO_CINEMA_SLUG }).first('id')) ||
    (await trx('cinemas').orderBy('id', 'asc').first('id'));

  if (!cinema) {
    throw new Error('Cinemas must be seeded before running the bookings seed.');
  }

  const existingShowtime = await trx('showtimes')
    .where({ cinema_id: cinema.id, status: 'on_sale' })
    .whereRaw('(SELECT count(*) FROM showtime_seats ss WHERE ss.showtime_id = showtimes.id) >= 4')
    .orderBy('id', 'asc')
    .first('id', 'room_id', 'cinema_id');

  if (existingShowtime) {
    return existingShowtime;
  }

  const movie =
    (await trx('movies')
      .where({ status: 'now_showing' })
      .whereNull('deleted_at')
      .orderBy('id', 'asc')
      .first('id', 'duration_minutes')) ||
    (await trx('movies').whereNull('deleted_at').orderBy('id', 'asc').first('id', 'duration_minutes'));

  const room =
    (await trx('rooms')
      .where({ cinema_id: cinema.id, is_active: true, screen_type: 'standard' })
      .orderBy('id', 'asc')
      .first('id', 'cinema_id')) ||
    (await trx('rooms')
      .where({ cinema_id: cinema.id, is_active: true })
      .orderBy('id', 'asc')
      .first('id', 'cinema_id'));

  if (!movie || !room) {
    throw new Error('Now-showing movies and active rooms must be seeded before running the bookings seed.');
  }

  const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + (movie.duration_minutes || 120) * 60 * 1000);

  const [createdShowtime] = await trx('showtimes')
    .insert({
      movie_id: movie.id,
      room_id: room.id,
      cinema_id: room.cinema_id,
      format: '2D',
      starts_at: startsAt,
      ends_at: endsAt,
      status: 'on_sale',
    })
    .returning(['id', 'room_id', 'cinema_id']);

  const seats = await trx('seats')
    .where({ room_id: room.id, is_active: true })
    .orderBy('id', 'asc')
    .select('id', 'room_id', 'row_label', 'column_number', 'span', 'seat_type');

  if (seats.length > 0) {
    await trx('showtime_seats')
      .insert(
        seats.map((seat) => ({
          showtime_id: createdShowtime.id,
          seat_id: seat.id,
          room_id: seat.room_id,
          row_label: seat.row_label,
          column_number: seat.column_number,
          span: seat.span,
          seat_type: seat.seat_type,
          status: 'available',
        })),
      )
      .onConflict(['showtime_id', 'seat_id'])
      .ignore();
  }

  return createdShowtime;
}

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    const demoCodes = [DEMO_BOOKING_CONFIRMED_CODE, DEMO_BOOKING_PENDING_CODE, DEMO_BOOKING_REFUNDED_CODE];
    const existingRows = await trx('bookings').whereIn('code', demoCodes).select('code');
    const existingCodes = new Set(existingRows.map((row) => row.code));

    if (existingCodes.size === demoCodes.length) {
      return;
    }

    const showtime = await ensureDemoShowtime(trx);
    const customer = await trx('users')
      .where({ email: 'customer@cinema.local' })
      .first('id', 'full_name', 'email', 'phone');
    const staff = await trx('users').where({ email: 'staff.saomai@cinema.local' }).first('id');
    const combo = await trx('combos').orderBy('id', 'asc').first('id', 'price');
    const seats = await trx('showtime_seats')
      .where({ showtime_id: showtime.id })
      .orderBy('seat_id', 'asc')
      .limit(4);

    if (seats.length < 4) {
      throw new Error('At least 4 showtime_seats are required to seed demo bookings.');
    }

    const now = trx.fn.now();
    const holdExpiresAt = trx.raw("now() + interval '10 minutes'");
    const paidAt = trx.raw("now() - interval '1 hour'");

    // 1. Confirmed customer booking (2 seats + 1 combo + 2 active tickets: 1 unchecked, 1 checked in + payment_event)
    if (!existingCodes.has(DEMO_BOOKING_CONFIRMED_CODE)) {
      await trx('seat_holds')
        .insert({
          showtime_id: showtime.id,
          user_id: customer?.id ?? null,
          token_hash: 'demo-hold-confirmed-001',
          expires_at: holdExpiresAt,
          released_at: now,
        })
        .onConflict('token_hash')
        .ignore();

      const confirmedHold = await trx('seat_holds').where({ token_hash: 'demo-hold-confirmed-001' }).first('id');
      const comboQty = 1;
      const combosAmount = combo ? combo.price * comboQty : 0;
      const confirmedSeatsAmount = DEMO_SEAT_PRICE * 2;
      const confirmedTotal = confirmedSeatsAmount + combosAmount;

      const [confirmedBooking] = await trx('bookings')
        .insert({
          code: DEMO_BOOKING_CONFIRMED_CODE,
          user_id: customer?.id ?? null,
          showtime_id: showtime.id,
          hold_id: confirmedHold.id,
          customer_name: customer?.full_name ?? 'Khách hàng mẫu',
          customer_email: customer?.email ?? 'customer@cinema.local',
          customer_phone: customer?.phone ?? '0900000001',
          status: 'confirmed',
          seats_amount: confirmedSeatsAmount,
          combos_amount: combosAmount,
          total_amount: confirmedTotal,
          payment_transaction_id: 1,
          payment_amount: confirmedTotal,
          confirmed_at: now,
        })
        .returning('id');

      await trx('booking_seats').insert([
        {
          booking_id: confirmedBooking.id,
          showtime_id: showtime.id,
          seat_id: seats[0].seat_id,
          seat_type: seats[0].seat_type,
          price: DEMO_SEAT_PRICE,
        },
        {
          booking_id: confirmedBooking.id,
          showtime_id: showtime.id,
          seat_id: seats[1].seat_id,
          seat_type: seats[1].seat_type,
          price: DEMO_SEAT_PRICE,
        },
      ]);

      await trx('showtime_seats')
        .where({ showtime_id: showtime.id })
        .whereIn('seat_id', [seats[0].seat_id, seats[1].seat_id])
        .update({ status: 'sold', hold_id: null, updated_at: now });

      if (combo) {
        await trx('booking_combos').insert({
          booking_id: confirmedBooking.id,
          combo_id: combo.id,
          quantity: comboQty,
          unit_price: combo.price,
        });
      }

      await trx('tickets').insert([
        {
          booking_id: confirmedBooking.id,
          showtime_id: showtime.id,
          seat_id: seats[0].seat_id,
          status: 'active',
          qr_token: 'demo-qr-token-001',
          checked_in_at: null,
          checked_in_by: null,
        },
        {
          booking_id: confirmedBooking.id,
          showtime_id: showtime.id,
          seat_id: seats[1].seat_id,
          status: 'active',
          qr_token: 'demo-qr-token-002',
          checked_in_at: staff ? now : null,
          checked_in_by: staff ? staff.id : null,
        },
      ]);

      await trx('payment_events').insert({
        event_id: 'demo-evt-payment-001',
        booking_id: confirmedBooking.id,
        payment_transaction_id: 1,
        amount: confirmedTotal,
        type: 'payment.succeeded',
        outcome: 'applied',
        received_at: now,
      });
    }

    // 2. Pending guest booking (1 held seat)
    if (!existingCodes.has(DEMO_BOOKING_PENDING_CODE)) {
      await trx('seat_holds')
        .insert({
          showtime_id: showtime.id,
          user_id: null,
          token_hash: 'demo-hold-pending-002',
          expires_at: holdExpiresAt,
          released_at: null,
        })
        .onConflict('token_hash')
        .ignore();

      const pendingHold = await trx('seat_holds').where({ token_hash: 'demo-hold-pending-002' }).first('id');

      const [pendingBooking] = await trx('bookings')
        .insert({
          code: DEMO_BOOKING_PENDING_CODE,
          user_id: null,
          showtime_id: showtime.id,
          hold_id: pendingHold.id,
          customer_name: 'Khách vãng lai mẫu',
          customer_email: 'guest.demo@cinema.local',
          customer_phone: '0900000002',
          status: 'pending',
          seats_amount: DEMO_SEAT_PRICE,
          combos_amount: 0,
          total_amount: DEMO_SEAT_PRICE,
          payment_transaction_id: 2,
          payment_amount: DEMO_SEAT_PRICE,
        })
        .returning('id');

      await trx('booking_seats').insert({
        booking_id: pendingBooking.id,
        showtime_id: showtime.id,
        seat_id: seats[2].seat_id,
        seat_type: seats[2].seat_type,
        price: DEMO_SEAT_PRICE,
      });

      await trx('showtime_seats')
        .where({ showtime_id: showtime.id, seat_id: seats[2].seat_id })
        .update({ status: 'held', hold_id: pendingHold.id, updated_at: now });
    }

    // 3. Refunded customer booking (1 released seat + cancelled ticket + succeeded/refunded payment_events)
    if (!existingCodes.has(DEMO_BOOKING_REFUNDED_CODE)) {
      await trx('seat_holds')
        .insert({
          showtime_id: showtime.id,
          user_id: customer?.id ?? null,
          token_hash: 'demo-hold-refunded-003',
          expires_at: holdExpiresAt,
          released_at: now,
        })
        .onConflict('token_hash')
        .ignore();

      const refundedHold = await trx('seat_holds').where({ token_hash: 'demo-hold-refunded-003' }).first('id');

      const [refundedBooking] = await trx('bookings')
        .insert({
          code: DEMO_BOOKING_REFUNDED_CODE,
          user_id: customer?.id ?? null,
          showtime_id: showtime.id,
          hold_id: refundedHold.id,
          customer_name: customer?.full_name ?? 'Khách hàng mẫu',
          customer_email: customer?.email ?? 'customer@cinema.local',
          customer_phone: customer?.phone ?? '0900000001',
          status: 'refunded',
          seats_amount: DEMO_SEAT_PRICE,
          combos_amount: 0,
          total_amount: DEMO_SEAT_PRICE,
          payment_transaction_id: 3,
          payment_amount: DEMO_SEAT_PRICE,
          confirmed_at: paidAt,
          cancelled_at: now,
          refunded_at: now,
          cancel_reason: 'Khách yêu cầu hủy vé mẫu',
        })
        .returning('id');

      await trx('booking_seats').insert({
        booking_id: refundedBooking.id,
        showtime_id: showtime.id,
        seat_id: seats[3].seat_id,
        seat_type: seats[3].seat_type,
        price: DEMO_SEAT_PRICE,
      });

      await trx('tickets').insert({
        booking_id: refundedBooking.id,
        showtime_id: showtime.id,
        seat_id: seats[3].seat_id,
        status: 'cancelled',
        qr_token: 'demo-qr-token-003',
        checked_in_at: null,
        checked_in_by: null,
      });

      await trx('payment_events').insert([
        {
          event_id: 'demo-evt-payment-003-succeeded',
          booking_id: refundedBooking.id,
          payment_transaction_id: 3,
          amount: DEMO_SEAT_PRICE,
          type: 'payment.succeeded',
          outcome: 'applied',
          received_at: paidAt,
        },
        {
          event_id: 'demo-evt-payment-003-refunded',
          booking_id: refundedBooking.id,
          payment_transaction_id: 3,
          amount: DEMO_SEAT_PRICE,
          type: 'payment.refunded',
          outcome: 'applied',
          received_at: now,
        },
      ]);
    }
  });
}
