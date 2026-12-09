import test from 'node:test';
import assert from 'node:assert/strict';
import { StoreRepair } from './storeRepair.js';

const item = {
  store: 'MainStore',
  jobCardOrCustomer: 'Customer name',
  contact: '0712345678',
  category: 'Appliance',
  model: 'Model A',
  serial: '123',
  status: 'Awaiting inspection',
  issue: 'Does not turn on',
  packaging: 'Different box',
  boxType: 'Carton',
};

test('store repair accepts a customer name and free-text status', async () => {
  const record = new StoreRepair(item);
  await record.validate();
  assert.equal(record.jobCardOrCustomer, 'Customer name');
  assert.equal(record.status, 'Awaiting inspection');
});

test('different packaging requires a nonblank box type on create and edit', async () => {
  const record = new StoreRepair({ ...item, boxType: '  ' });
  await assert.rejects(record.validate(), /boxType/);
  record.packaging = 'Original box';
  await record.validate();
  record.packaging = 'Different box';
  await assert.rejects(record.validate(), /boxType/);
});

test('switching to original packaging clears the old box type', async () => {
  const record = new StoreRepair(item);
  record.packaging = 'Original box';
  await record.validate();
  assert.equal(record.boxType, '');
});

test('only the two supported stores and packaging options are accepted', async () => {
  const record = new StoreRepair({ ...item, store: 'Other', packaging: 'Bag' });
  await assert.rejects(record.validate(), error => Boolean(error.errors.store && error.errors.packaging));
});

test('store repairs accept any user-defined category', async () => {
  const record = new StoreRepair({ ...item, category: 'Furniture' });
  await record.validate();
  assert.equal(record.category, 'Furniture');
});

test('blank item categories are rejected', async () => {
  const record = new StoreRepair({ ...item, category: '  ' });
  await assert.rejects(record.validate(), /category/);
});
