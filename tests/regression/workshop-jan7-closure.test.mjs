import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('7 January booking closure rejects new work without stopping existing job edits', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema vecta_private;
      create table jobs (id integer primary key, booking_date date, status text,
        archived boolean default false, technician text, notes text);
      insert into jobs (id, booking_date, status, archived) values
        (1, '2027-01-07', 'booked', false),
        (2, '2027-01-08', 'booked', false),
        (3, '2027-01-07', 'provisional', false),
        (4, '2027-01-07', 'cancelled', true),
        (5, '2027-01-07', 'completed', true),
        (6, '2027-01-07', 'quote', false);
    `);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261218145100_close_workshop_2027_01_07.sql', import.meta.url), 'utf8'));
    const closed = error => error.code === '23514' && /Thursday 7 January 2027 is closed/.test(error.message);
    for (const [status, lane] of [['booked','Alfie'], ['booked','Chris'], ['provisional','Unallocated'], [null,'Anyone']]) {
      await assert.rejects(db.query("insert into jobs (id, booking_date, status, technician) values (7, '2027-01-07', $1, $2)", [status, lane]), closed);
    }
    for (const sql of [
      "update jobs set booking_date = '2027-01-07' where id = 2",
      "update jobs set status = 'booked' where id = 3",
      "update jobs set status = 'booked', archived = false where id in (4,5,6)"
    ]) await assert.rejects(db.exec(sql), closed);

    await db.exec(`
      insert into jobs (id, booking_date, status, notes) values
        (1, '2027-01-07', 'booked', 'Existing job edited')
      on conflict (id) do update set booking_date = excluded.booking_date, notes = excluded.notes;
      update jobs set status = 'in_progress' where id = 1;
      update jobs set status = 'cancelled' where id = 1;
      update jobs set booking_date = '2027-01-06', status = 'booked' where id = 3;
      insert into jobs (id, booking_date, status) values
        (7, '2027-01-06', 'booked'), (8, '2027-01-08', 'booked'),
        (9, null, 'quote');
    `);
    assert.deepEqual((await db.query('select id, status, notes from jobs where id in (1,2,3,4,5,6) order by id')).rows, [
      {id:1,status:'cancelled',notes:'Existing job edited'},
      {id:2,status:'booked',notes:null},
      {id:3,status:'booked',notes:null},
      {id:4,status:'cancelled',notes:null},
      {id:5,status:'completed',notes:null},
      {id:6,status:'quote',notes:null}
    ]);
  } finally {
    await db.close();
  }
});
