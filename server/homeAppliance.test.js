import test from 'node:test';
import assert from 'node:assert/strict';
import { ApplianceTechnician, HomeAppliance, validateApplianceBooking } from './homeAppliance.js';

const base = {date:'2026-12-27',item:'TV',model:'A',name:'Customer',contact:'0700',location:'Town',issue:'Fault'};
const find = async name => name === 'jane' ? {name:'Jane'} : null;

test('stores a technician specialization and accepts existing technicians without one', async () => {
  const technician = new ApplianceTechnician({name:'Jane',normalizedName:'jane',contact:'0700',specialization:'  Refrigerators  '});
  await technician.validate();
  assert.equal(technician.toObject().specialization, 'Refrigerators');
  const legacy = new ApplianceTechnician({name:'Alex',normalizedName:'alex'});
  await legacy.validate();
  assert.equal(legacy.specialization, '');
  technician.specialization = 'x'.repeat(121);
  await assert.rejects(technician.validate(), /specialization/);
});

test('books a valid assignment and permits multiple jobs for the same technician and day', async () => {
  for (const name of ['First', 'Second']) {
    const record = new HomeAppliance({...base,name,technician:' jane ',workDate:'2026-12-28'});
    await validateApplianceBooking(record, find);
    await record.validate();
    assert.equal(record.technician, 'Jane');
    assert.equal(record.status, 'Booked');
  }
});

test('rejects unknown technicians and missing or invalid work dates', async () => {
  await assert.rejects(validateApplianceBooking(new HomeAppliance({...base,technician:'Unknown',workDate:'2026-12-28'}), find), /not in the technician register/);
  await assert.rejects(validateApplianceBooking(new HomeAppliance({...base,technician:'Jane'}), find), /work date is required/);
  const invalid = new HomeAppliance({...base,technician:'Jane',workDate:'2026-02-30'});
  await validateApplianceBooking(invalid, find);
  await assert.rejects(invalid.validate(), /valid calendar date/);
});

test('unassigned jobs start pending and cannot have a scheduled date', async () => {
  const record = new HomeAppliance(base);
  await validateApplianceBooking(record, find);
  assert.equal(record.status, 'Pending booking');
  await assert.rejects(validateApplianceBooking(new HomeAppliance({...base,workDate:'2026-12-28'}), find), /Choose a technician/);
});

test('maps old statuses on save and retains completion', async () => {
  const record = new HomeAppliance({...base,status:'Ready'});
  await validateApplianceBooking(record, find);
  assert.equal(record.status, 'Job completed');
});
