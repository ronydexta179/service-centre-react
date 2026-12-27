import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { formatDate, localDateInputValue, parseBulkImportDate, subscribeToMinuteClock } from './dateUtils.js';

test('formats a local date for the call register, including midnight rollover', () => {
 assert.equal(localDateInputValue(new Date(2024, 11, 31, 23, 59)), '2024-12-31');
 assert.equal(localDateInputValue(new Date(2025, 0, 1, 0, 0)), '2025-01-01');
});

test('updates the clock at minute boundaries and stops on unsubscribe', (t) => {
 t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2024-01-01T10:15:45Z') });
 const ticks = [];
 const unsubscribe = subscribeToMinuteClock(date => ticks.push(date.toISOString()));
 t.mock.timers.tick(14999);
 assert.deepEqual(ticks, ['2024-01-01T10:15:45.000Z']);
 t.mock.timers.tick(1);
 assert.equal(ticks[1], '2024-01-01T10:16:00.000Z');
 t.mock.timers.tick(60000);
 assert.equal(ticks[2], '2024-01-01T10:17:00.000Z');
 unsubscribe();
 t.mock.timers.tick(60000);
 assert.equal(ticks.length, 3);
});

test('parses bulk import dates in DD-MM-YYYY format into ISO dates', () => {
 assert.equal(parseBulkImportDate('09-01-2024'), '2024-01-09');
 assert.equal(parseBulkImportDate('29-02-2024'), '2024-02-29');
});

test('rejects invalid bulk import date formats and calendar dates', () => {
 assert.throws(() => parseBulkImportDate('2024-01-09'), /DD-MM-YYYY/);
 assert.throws(() => parseBulkImportDate('31-02-2024'), /valid calendar date/);
});

test('formats ISO calendar dates as DD/MM/YYYY without timezone shifts', () => {
 assert.equal(formatDate('2024-01-09'), '09/01/2024');
 assert.equal(formatDate('2024-12-31'), '31/12/2024');
});

test('formats timestamps and Date objects as DD/MM/YYYY', () => {
 assert.match(formatDate(new Date(2024, 0, 9)), /^09\/01\/2024$/);
 assert.match(formatDate('not a date'), /^—$/);
});

test('uses the supplied fallback for missing and invalid calendar dates', () => {
 assert.equal(formatDate('', '-'), '-');
 assert.equal(formatDate('2024-02-30', '-'), '-');
});
