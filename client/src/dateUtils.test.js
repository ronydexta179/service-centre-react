import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { formatDate } from './dateUtils.js';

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
