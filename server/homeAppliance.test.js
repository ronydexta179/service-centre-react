import test from 'node:test';
import assert from 'node:assert/strict';
import { ApplianceTechnician, HomeAppliance, deleteApplianceTechnician, saveApplianceBooking, updateApplianceTechnician, validateApplianceBooking } from './homeAppliance.js';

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

test('renaming a technician updates matching assignments in the same transaction', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const technician = new ApplianceTechnician({name:'Jane (TV)',normalizedName:'jane (tv)'});
  technician.save = async options => { assert.equal(options.session, session); return technician; };
  const Technician = {findById: () => ({session: async value => { assert.equal(value, session); return technician; }})};
  let migration;
  const Appliance = {updateMany: async (...args) => { migration = args; }};
  const result = await updateApplianceTechnician({startSession: async () => session}, Technician, Appliance, 'id', {name:'Janet',contact:'',specialization:''});
  assert.equal(result.technician.normalizedName, 'janet');
  assert.equal(result.previousName, 'Jane (TV)');
  assert.equal(migration[0].technician.$regex, '^\\s*Jane \\(TV\\)\\s*$');
  assert.equal(migration[0].technician.$options, 'i');
  assert.deepEqual(migration[1], {$set:{technician:'Janet'}});
  assert.equal(migration[2].session, session);
});

test('booking locks the registered technician before saving an assignment', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  let lock;
  const Technician = {findOneAndUpdate: async (...args) => { lock = args; return {name:'Jane'}; }};
  class Appliance {
    constructor(data) { Object.assign(this, data); }
    async save(options) { assert.equal(options.session, session); return this; }
  }
  const result = await saveApplianceBooking({startSession: async () => session}, Technician, Appliance, {...base,technician:' jane ',workDate:'2026-12-28'});
  assert.deepEqual(lock[0], {normalizedName:'jane'});
  assert.deepEqual(lock[1], {$inc:{assignmentRevision:1}});
  assert.equal(lock[2].session, session);
  assert.equal(result.technician, 'Jane');
  assert.equal(result.status, 'Booked');
});

test('deleting a technician unassigns jobs and preserves completed statuses in one transaction', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const technician = {name:'Jane (TV)',deleteOne: async options => assert.equal(options.session, session)};
  const Technician = {findById: () => ({session: async () => technician})};
  const updates = [];
  const Appliance = {
    find: filter => {
      assert.equal(filter.technician.$regex, '^\\s*Jane \\(TV\\)\\s*$');
      return {select: () => ({session: () => ({lean: async () => [
        {_id:'1',status:'Ready'}, {_id:'2',status:'Job completed'},
        {_id:'3',status:'In progress'}, {_id:'4'},
      ]})})};
    },
    updateMany: async (...args) => { updates.push(args); },
  };
  const result = await deleteApplianceTechnician({startSession: async () => session}, Technician, Appliance, 'id', 'Jane (TV)');
  assert.deepEqual(result.jobs.map(job => job.status), ['Job completed','Job completed','Pending booking','Pending booking']);
  assert.deepEqual(updates[0][0].status, {$in:['Ready','Job completed']});
  assert.deepEqual(updates[0][1].$set, {technician:'',workDate:'',status:'Job completed'});
  assert.deepEqual(updates[1][0].status, {$nin:['Ready','Job completed']});
  assert.deepEqual(updates[1][1].$set, {technician:'',workDate:'',status:'Pending booking'});
  assert.ok(updates.every(update => update[2].session === session));
});

test('deleting a technician rejects a stale name without changing jobs', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const Technician = {findById: () => ({session: async () => ({name:'Janet'})})};
  await assert.rejects(deleteApplianceTechnician({startSession: async () => session}, Technician, {}, 'id', 'Jane'), {statusCode:409});
});
