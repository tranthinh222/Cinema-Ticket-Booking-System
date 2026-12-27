import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cinemaInput, cinemaPatch, MAX_ROOM_COLUMNS, MAX_ROOM_ROWS, roomInput, roomOutput, roomPatch } from '../src/cinema/schemas.js';

const cinema = { name: 'Rạp A', slug: 'rap-a', city: 'Huế', address: '1 Lê Lợi' };
const room = { name: 'Phòng 1', total_rows: 10, total_columns: 12 };

test('cinema phones are Vietnamese numbers, written with or without separators', () => {
  for (const [phone, saved] of [['0901234567', '0901234567'], ['028 3812 3456', '02838123456'], ['0901.234.567', '0901234567'], ['19001234', '19001234']]) {
    assert.equal(cinemaInput.parse({ ...cinema, phone }).phone, saved, phone);
  }
  for (const phone of ['abc', '12345', '090123456', '+84 901 234 567x', '0901234567890', '😀']) {
    assert.equal(cinemaInput.safeParse({ ...cinema, phone }).success, false, phone);
    assert.equal(cinemaPatch.safeParse({ phone }).success, false, phone);
  }
  assert.equal(cinemaInput.parse({ ...cinema, phone: null }).phone, null);
});

test('rooms are at most 26 rows (A-Z) by 30 columns', () => {
  assert.equal(roomInput.safeParse({ ...room, total_rows: MAX_ROOM_ROWS, total_columns: MAX_ROOM_COLUMNS }).success, true);
  assert.equal(roomInput.safeParse({ ...room, total_rows: MAX_ROOM_ROWS + 1 }).success, false);
  assert.equal(roomInput.safeParse({ ...room, total_columns: MAX_ROOM_COLUMNS + 1 }).success, false);
  assert.equal(roomPatch.safeParse({ total_rows: 2_147_483_647 }).success, false);
});

test('rooms saved before the size cap are still valid responses', () => {
  const now = new Date().toISOString();
  const saved = { ...room, id: 1, cinema_id: 1, screen_type: 'standard', supports_3d: false, is_active: true,
    total_rows: 40, total_columns: 60, created_at: now, updated_at: now };
  assert.equal(roomOutput.safeParse(saved).success, true);
});
