import test from 'node:test';
import assert from 'node:assert/strict';
import { CallRecord } from './callRecord.js';

const call = {
  callerName: 'Caller',
  contact: '0712345678',
  recordedDate: '2026-12-27',
  recordedTime: '09:30',
  issue: 'Needs assistance',
};

test('requires a nonblank contact for new calls', async () => {
  await assert.rejects(new CallRecord({ ...call, contact: '  ' }).validate(), /contact/);
  await assert.rejects(new CallRecord({ ...call, contact: undefined }).validate(), /contact/);
});

test('stores optional item details and defaults to no item', async () => {
  const withItem = new CallRecord({ ...call, hasItem: true, itemType: ' Television ', model: ' A123 ' });
  await withItem.validate();
  assert.equal(withItem.itemType, 'Television');
  assert.equal(withItem.model, 'A123');
  const withoutItem = new CallRecord(call);
  await withoutItem.validate();
  assert.equal(withoutItem.hasItem, false);
  assert.equal(withoutItem.itemType, '');
  assert.equal(withoutItem.model, '');
});

test('status updates do not require a contact on legacy calls', async () => {
  const query = CallRecord.updateOne({}, { status: 'Sorted' }, { runValidators: true });
  await query.validate({ status: 'Sorted' }, { runValidators: true });
});
