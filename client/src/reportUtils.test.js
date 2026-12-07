import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { reportDateInRange, wardMovementShares } from './reportUtils.js';

test('all-time date filters are optional and inclusive', () => {
 assert.equal(reportDateInRange('', {start:'',end:''}), true);
 assert.equal(reportDateInRange('2024-01-01', {start:'',end:''}), true);
 const range = {start:'2024-01-01',end:'2024-01-31',endInclusive:true};
 assert.equal(reportDateInRange('2024-01-01', range), true);
 assert.equal(reportDateInRange('2024-01-31', range), true);
 assert.equal(reportDateInRange('2023-12-31', range), false);
 assert.equal(reportDateInRange('2024-02-01', range), false);
 assert.equal(reportDateInRange('', range), false);
 assert.equal(reportDateInRange('2024-02-01', {start:'2024-01-01',end:''}), true);
 assert.equal(reportDateInRange('', {start:'',end:'2024-01-31',endInclusive:true}), false);
});

test('weekly and monthly end dates remain exclusive', () => {
 const range = {start:'2024-01-01',end:'2024-02-01'};
 assert.equal(reportDateInRange('2024-01-31', range), true);
 assert.equal(reportDateInRange('2024-02-01', range), false);
 assert.equal(reportDateInRange('', range), false);
});

test('ward percentages use all movements and handle empty reports', () => {
 assert.deepEqual(wardMovementShares(3, 1), {inShare:'75.0',outShare:'25.0'});
 assert.deepEqual(wardMovementShares(0, 3), {inShare:'0.0',outShare:'100.0'});
 assert.deepEqual(wardMovementShares(0, 0), {inShare:'0.0',outShare:'0.0'});
});
