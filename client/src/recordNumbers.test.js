import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { compareRecordNumbers } from './recordNumbers.js';

test('sorts each record type naturally and keeps identical numbers together', () => {
 const jobs = [
  { jobCard:'JC-10' },
  { jobCard:'jc-2', createdAt:'2026-01-01' },
  { jobCard:'JC-02' },
  { jobCard:'JC-2', createdAt:'2026-02-01' },
 ];
 jobs.sort((a,b)=>compareRecordNumbers(a,b,false));
 assert.deepEqual(jobs.map(job=>job.jobCard), ['JC-02','JC-2','jc-2','JC-10']);
 const passes = [{gatePassNumber:'GP-11'}, {gatePassNumber:'GP-2'}];
 passes.sort((a,b)=>compareRecordNumbers(a,b,true));
 assert.deepEqual(passes.map(pass=>pass.gatePassNumber), ['GP-2','GP-11']);
});
