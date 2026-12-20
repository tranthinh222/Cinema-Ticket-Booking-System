// Demo payment_transactions and webhook_deliveries for cinema_payment.
// Cross-DB demo assumption (on freshly seeded databases):
//   booking_id 1, 2, 3 and amounts (195000, 65000, 65000) correspond to
//   DEMOBK01, DEMOBK02, DEMOBK03 created by cinema_api's 20261206000000_bookings.js
//   after 20261203000100_cinema_setup.js.
// Idempotent: skips rows that already exist so re-running seed:run is safe.

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    await trx('payment_transactions')
      .insert([
        {
          booking_id: 1,
          amount: 195000,
          status: 'succeeded',
          idempotency_key: 'seed-txn-demo-001',
          return_url: 'http://localhost:5173/booking/result?code=DEMOBK01',
          paid_at: trx.fn.now(),
        },
        {
          booking_id: 2,
          amount: 65000,
          status: 'pending',
          idempotency_key: 'seed-txn-demo-002',
          return_url: 'http://localhost:5173/booking/result?code=DEMOBK02',
        },
        {
          booking_id: 3,
          amount: 65000,
          status: 'refunded',
          idempotency_key: 'seed-txn-demo-003',
          return_url: 'http://localhost:5173/booking/result?code=DEMOBK03',
          paid_at: trx.raw("now() - interval '1 hour'"),
          refunded_at: trx.fn.now(),
        },
      ])
      .onConflict('idempotency_key')
      .ignore();

    const txn1 = await trx('payment_transactions').where({ idempotency_key: 'seed-txn-demo-001' }).first('id');
    const txn3 = await trx('payment_transactions').where({ idempotency_key: 'seed-txn-demo-003' }).first('id');

    await trx('webhook_deliveries')
      .insert([
        {
          transaction_id: txn1.id,
          event_id: 'demo-evt-payment-001',
          event_type: 'payment.succeeded',
          payload: {
            event_id: 'demo-evt-payment-001',
            type: 'payment.succeeded',
            transaction_id: txn1.id,
            booking_id: 1,
            amount: 195000,
          },
          attempts: 1,
          last_status_code: 200,
          delivered_at: trx.fn.now(),
        },
        {
          transaction_id: txn3.id,
          event_id: 'demo-evt-payment-003-succeeded',
          event_type: 'payment.succeeded',
          payload: {
            event_id: 'demo-evt-payment-003-succeeded',
            type: 'payment.succeeded',
            transaction_id: txn3.id,
            booking_id: 3,
            amount: 65000,
          },
          attempts: 1,
          last_status_code: 200,
          delivered_at: trx.raw("now() - interval '1 hour'"),
        },
        {
          transaction_id: txn3.id,
          event_id: 'demo-evt-payment-003-refunded',
          event_type: 'payment.refunded',
          payload: {
            event_id: 'demo-evt-payment-003-refunded',
            type: 'payment.refunded',
            transaction_id: txn3.id,
            booking_id: 3,
            amount: 65000,
          },
          attempts: 1,
          last_status_code: 200,
          delivered_at: trx.fn.now(),
        },
      ])
      .onConflict('event_id')
      .ignore();
  });
}
