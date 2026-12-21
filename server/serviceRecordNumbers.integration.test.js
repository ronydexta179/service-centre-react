import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { createNumberedRecord, updateNumberedRecord } from './serviceRecordNumbers.js';

test('replica set serializes concurrent duplicate checks', { skip: process.env.RUN_MONGODB_INTEGRATION !== '1' }, async () => {
  dotenv.config({ path: new URL('.env', import.meta.url), quiet: true });
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required for the integration test.');
  const suffix = randomUUID().replaceAll('-', '');
  const recordCollection = `test_number_records_${suffix}`;
  const lockCollection = `test_number_locks_${suffix}`;
  const createdCollections = [];
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    await mongoose.connection.db.createCollection(recordCollection);
    createdCollections.push(recordCollection);
    await mongoose.connection.db.createCollection(lockCollection);
    createdCollections.push(lockCollection);
    const Model = mongoose.model(`TestRecord${suffix}`, new mongoose.Schema({
      recordType: { type: String, default: 'jobCard' },
      jobCard: { type: String, trim: true },
      gatePassNumber: { type: String, trim: true },
      model: String,
      createdBy: String,
      updatedBy: String,
    }, { autoCreate: false }), recordCollection);
    const NumberLock = mongoose.model(`TestLock${suffix}`, new mongoose.Schema({
      _id: String,
      revision: Number,
    }, { autoCreate: false }), lockCollection);
    const create = (fields, allow = false) => createNumberedRecord(mongoose, Model, NumberLock, fields, 'test', allow);
    for (const [type, field] of [['jobCard', 'jobCard'], ['gatePass', 'gatePassNumber']]) {
      const attempts = await Promise.allSettled(Array.from({ length: 8 }, (_, index) =>
        create({ recordType: type, [field]: index % 2 ? 'test-1' : 'TEST-1' })));
      assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
      assert.ok(attempts.filter(result => result.status === 'rejected').every(result => result.reason.statusCode === 409));
      const duplicate = await create({ recordType: type, [field]: 'test-1' }, true);
      await assert.rejects(create({ recordType: type, [field]: 'TEST-1' }), { statusCode: 409 });
      await updateNumberedRecord(mongoose, Model, NumberLock, duplicate.id, { model: 'Updated' }, 'test', false);
      const another = await create({ recordType: type, [field]: 'test-2' });
      await assert.rejects(updateNumberedRecord(mongoose, Model, NumberLock, another.id, { [field]: 'TEST-1' }, 'test', false), { statusCode: 409 });
      await updateNumberedRecord(mongoose, Model, NumberLock, another.id, { [field]: 'TEST-1' }, 'test', true);
    }
  } finally {
    try {
      for (const name of createdCollections) await mongoose.connection.db.dropCollection(name);
    } finally {
      await mongoose.disconnect();
    }
  }
});
