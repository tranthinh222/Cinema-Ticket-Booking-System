import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as migration from '../src/db/migrations/20261206000000_create_booking_and_ticket_tables.js';

describe('bookings, booking_seats, booking_combos, tickets, and payment_events migration', () => {
  it('creates all DBML booking tables, enums, composite FKs, and partial unique indexes on up()', async () => {
    const calls = [];
    await migration.up({
      raw: async (sql) => {
        calls.push(sql);
      },
    });

    assert.equal(calls.length, 1);
    const [sql] = calls;
    assert.match(sql, /CREATE TYPE booking_status AS ENUM \('pending', 'confirmed', 'cancelled', 'expired', 'refunded'\)/);
    assert.match(sql, /CREATE TYPE ticket_status AS ENUM \('active', 'cancelled'\)/);
    assert.match(sql, /CREATE TYPE payment_event_outcome AS ENUM \('applied', 'ignored'\)/);
    assert.match(sql, /CREATE TABLE bookings/);
    assert.match(sql, /hold_id integer UNIQUE NOT NULL REFERENCES seat_holds \(id\)/);
    assert.match(sql, /CREATE TABLE booking_seats/);
    assert.match(sql, /FOREIGN KEY \(booking_id, showtime_id\) REFERENCES bookings \(id, showtime_id\)/);
    assert.match(sql, /FOREIGN KEY \(showtime_id, seat_id\) REFERENCES showtime_seats \(showtime_id, seat_id\)/);
    assert.match(sql, /CREATE TABLE booking_combos/);
    assert.match(sql, /CREATE TABLE tickets/);
    assert.match(sql, /FOREIGN KEY \(booking_id, showtime_id, seat_id\) REFERENCES booking_seats \(booking_id, showtime_id, seat_id\)/);
    assert.match(sql, /CREATE UNIQUE INDEX tickets_one_active_per_seat/);
    assert.match(sql, /CREATE TABLE payment_events/);
    assert.match(sql, /CREATE UNIQUE INDEX payment_events_applied_once/);
  });

  it('drops payment_events, tickets, booking_combos, booking_seats, bookings, and enums on down()', async () => {
    const calls = [];
    await migration.down({
      raw: async (sql) => {
        calls.push(sql);
      },
    });

    assert.equal(calls.length, 1);
    const [sql] = calls;
    assert.match(sql, /DROP TABLE IF EXISTS payment_events/);
    assert.match(sql, /DROP TABLE IF EXISTS tickets/);
    assert.match(sql, /DROP TABLE IF EXISTS booking_combos/);
    assert.match(sql, /DROP TABLE IF EXISTS booking_seats/);
    assert.match(sql, /DROP TABLE IF EXISTS bookings/);
    assert.match(sql, /DROP TYPE IF EXISTS payment_event_outcome/);
    assert.match(sql, /DROP TYPE IF EXISTS ticket_status/);
    assert.match(sql, /DROP TYPE IF EXISTS booking_status/);
  });
});
