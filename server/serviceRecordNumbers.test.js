import test from 'node:test';
import assert from 'node:assert/strict';
import { createNumberedRecord, updateNumberedRecord, recordNumberKey, recordNumberFilter } from './serviceRecordNumbers.js';

function fakeDatabase() {
  const records = new Map();
  const locks = [];
  let nextId = 0;
  const session = { withTransaction: callback => callback(), endSession: async () => {} };
  const mongoose = { startSession: async () => session };
  const NumberLock = { updateOne: async (filter, update, options) => locks.push({ filter, update, options }) };
  class Model {
    constructor(data) {
      Object.assign(this, data);
      this._id = this._id || String(++nextId);
    }
    toObject() { return { ...this }; }
    set(changes) { Object.assign(this, changes); }
    async save(options) {
      assert.equal(options.session, session);
      records.set(this._id, this.toObject());
    }
    static findById(id) {
      const read = () => records.has(id) ? new Model(records.get(id)) : null;
      const query = Promise.resolve(read());
      query.session = async activeSession => {
        assert.equal(activeSession, session);
        return read();
      };
      return query;
    }
    static exists(filter) {
      return { session: async activeSession => {
        assert.equal(activeSession, session);
        const field = filter.gatePassNumber ? 'gatePassNumber' : 'jobCard';
        const regex = new RegExp(filter[field].$regex, filter[field].$options);
        return [...records.values()].some(record => {
          const sameType = field === 'gatePassNumber' ? record.recordType === 'gatePass' : record.recordType !== 'gatePass';
          return sameType && record._id !== filter._id?.$ne && regex.test(String(record[field] || '').trim());
        });
      } };
    }
  }
  return { mongoose, Model, NumberLock, records, locks };
}

test('job card and gate pass numbers reject duplicates unless explicitly allowed', async () => {
  const { mongoose, Model, NumberLock, records } = fakeDatabase();
  const create = (fields, allow = false) => createNumberedRecord(mongoose, Model, NumberLock, fields, 'staff', allow);
  for (const [type, field] of [['jobCard', 'jobCard'], ['gatePass', 'gatePassNumber']]) {
    await create({ recordType: type, [field]: 'AB.12' });
    await assert.rejects(create({ recordType: type, [field]: 'ab.12' }), { statusCode: 409 });
    await create({ recordType: type, [field]: 'ab.12' }, true);
    await assert.rejects(create({ recordType: type, [field]: 'AB.12' }), { statusCode: 409 });
  }
  assert.equal(records.size, 4);
});

test('editing a duplicate without changing its number is allowed, but changing to another used number requires the toggle', async () => {
  const { mongoose, Model, NumberLock } = fakeDatabase();
  const create = (number, allow = false) => createNumberedRecord(mongoose, Model, NumberLock, { jobCard: number }, 'staff', allow);
  const first = await create('A');
  await create('A', true);
  const third = await create('B');
  const update = (id, changes, allow = false) => updateNumberedRecord(mongoose, Model, NumberLock, id, changes, 'staff', allow);
  await update(first._id, { jobCard: 'a', model: 'Updated' });
  await assert.rejects(update(third._id, { jobCard: 'A' }), { statusCode: 409 });
  await update(third._id, { jobCard: 'A' }, true);
  await assert.rejects(update('missing', { jobCard: 'A' }), { statusCode: 404 });
});

test('locks normalized numbers in the transaction and escapes literal number characters', async () => {
  const { mongoose, Model, NumberLock, locks } = fakeDatabase();
  assert.equal(recordNumberKey('jobCard', ' Ab.1 '), 'jobCard:ab.1');
  assert.equal(recordNumberKey('gatePass', ' Ab.1 '), 'gatePass:ab.1');
  assert.equal(recordNumberFilter('jobCard', 'A.1').jobCard.$regex, '^A\\.1$');
  await createNumberedRecord(mongoose, Model, NumberLock, { jobCard: 'AB' }, 'staff', false);
  assert.deepEqual(locks.map(lock => lock.filter._id), ['jobCard:ab', 'jobCard:ab']);
  assert.deepEqual(locks[1].update, { $inc: { revision: 1 } });
  assert.ok(locks[1].options.session);
});
