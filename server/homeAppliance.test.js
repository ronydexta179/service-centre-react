import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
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
  assert.deepEqual(migration[0].technicianArchived, {$ne:true});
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

test('records assignment and completion history as a job moves through stages', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const db = {startSession: async () => session};
  const record = new HomeAppliance(base);
  record.save = async () => record;
  const Appliance = {findById: () => ({session: async () => record})};
  const Technician = {findOneAndUpdate: async () => ({name:'Jane'})};
  const update = data => saveApplianceBooking(db, Technician, Appliance, data, 'id');
  await update({technician:'jane',workDate:'2026-12-28',status:'In progress',updatedBy:'Dispatcher'});
  await update({issue:'Edited only'});
  await update({status:'Job completed',updatedBy:'Closer'});
  assert.deepEqual(record.history.map(item => [item.event, item.technician, item.by]), [['assigned','Jane','Dispatcher'], ['completed','Jane','Closer']]);
  assert.ok(record.history.every(item => item.at instanceof Date));
});

test('dispatch assignment preserves job details and moves the job to in progress', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const record = new HomeAppliance({...base,issue:'Original issue'});
  record.save = async options => { assert.equal(options.session, session); await record.validate(); return record; };
  const Appliance = {findById: () => ({session: async () => record})};
  const Technician = {findOneAndUpdate: async () => ({name:'Jane'})};
  const saved = await saveApplianceBooking({startSession: async () => session}, Technician, Appliance, {
    technician:'jane',workDate:'2026-12-28',status:'In progress',
  }, 'id', {requireUnassigned:true});
  assert.equal(saved.issue, 'Original issue');
  assert.equal(saved.name, 'Customer');
  assert.equal(saved.technician, 'Jane');
  assert.equal(saved.workDate, '2026-12-28');
  assert.equal(saved.status, 'In progress');
});

test('dispatch assignment rejects jobs already assigned or completed', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  for (const fields of [{technician:'Jane'}, {status:'Ready'}, {status:'Job completed'}]) {
    const record = new HomeAppliance({...base,...fields});
    const Appliance = {findById: () => ({session: async () => record})};
    await assert.rejects(saveApplianceBooking({startSession: async () => session}, {}, Appliance, {
      technician:'Other',workDate:'2026-12-28',status:'In progress',
    }, 'id', {requireUnassigned:true}), {statusCode:409});
    assert.equal(record.technician, fields.technician || '');
    assert.equal(record.status, fields.status || 'Pending booking');
  }
});

test('dispatch can reassign an unfinished archived technician record', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const record = new HomeAppliance({...base,technician:'Former',technicianArchived:true,status:'In progress'});
  record.save = async () => record;
  const Appliance = {findById: () => ({session: async () => record})};
  const Technician = {findOneAndUpdate: async () => ({name:'Jane'})};
  const saved = await saveApplianceBooking({startSession: async () => session}, Technician, Appliance, {
    technician:'Jane',workDate:'2026-12-28',status:'In progress',
  }, 'id', {requireUnassigned:true});
  assert.equal(saved.technician, 'Jane');
  assert.equal(saved.technicianArchived, false);
});

test('updating an ongoing job status preserves its assignment and details', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  for (const status of ['Booked', 'Waiting-Spare']) {
    const record = new HomeAppliance({...base,status,technician:'Jane',workDate:'2026-12-28'});
    record.save = async options => { assert.equal(options.session, session); await record.validate(); return record; };
    const Appliance = {findById: () => ({session: async () => record})};
    let locked = false;
    const Technician = {findOneAndUpdate: async (_filter, _update, options) => { assert.equal(options.session, session); locked = true; return {name:'Jane'}; }};
    const saved = await saveApplianceBooking({startSession: async () => session}, Technician, Appliance, {
      status:'Job completed',updatedBy:'User',
    }, 'id', {requireOngoing:true});
    assert.ok(locked);
    assert.equal(saved.status, 'Job completed');
    assert.equal(saved.technician, 'Jane');
    assert.equal(saved.workDate, '2026-12-28');
    assert.equal(saved.issue, 'Fault');
    assert.equal(saved.updatedBy, 'User');
  }
});

test('ongoing status updates reject unassigned, archived or completed jobs', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  for (const fields of [{technician:''}, {technician:'Jane',technicianArchived:true}, {technician:'Jane',status:'Ready'}, {technician:'Jane',status:'Job completed'}]) {
    const record = new HomeAppliance({...base,...fields});
    const Appliance = {findById: () => ({session: async () => record})};
    await assert.rejects(saveApplianceBooking({startSession: async () => session}, {}, Appliance, {
      status:'Job completed',
    }, 'id', {requireOngoing:true}), {statusCode:409});
    assert.equal(record.status, fields.status || 'Pending booking');
  }
});

test('deleting a technician preserves completed jobs and reassigns ongoing jobs atomically', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const technician = {name:'Jane (TV)',deleteOne: async options => assert.equal(options.session, session)};
  const replacementId = new mongoose.Types.ObjectId().toString();
  const ongoingId = new mongoose.Types.ObjectId().toString();
  const bookedId = new mongoose.Types.ObjectId().toString();
  const Technician = {
    findById: () => ({session: async () => technician}),
    findOneAndUpdate: async (filter, update, options) => {
      assert.equal(String(filter._id), replacementId);
      assert.deepEqual(update, {$inc:{assignmentRevision:1}});
      assert.equal(options.session, session);
      return {name:'Other'};
    },
  };
  const updates = [];
  const Appliance = {
    find: filter => {
      assert.equal(filter.technician.$regex, '^\\s*Jane \\(TV\\)\\s*$');
      return {select: () => ({session: () => ({lean: async () => [
        {_id:'1',status:'Ready'}, {_id:'2',status:'Job completed'},
        {_id:ongoingId,status:'Waiting-Spare'}, {_id:bookedId,status:'Booked'},
      ]})})};
    },
    updateMany: async (...args) => { updates.push(args); },
    updateOne: async (...args) => { updates.push(args); },
  };
  const db = {startSession: async () => session,isValidObjectId: mongoose.isValidObjectId};
  const result = await deleteApplianceTechnician(db, Technician, Appliance, 'id', 'Jane (TV)', [
    {jobId:ongoingId,technicianId:replacementId,workDate:'2026-12-28'},
    {jobId:bookedId,technicianId:replacementId,workDate:'2026-12-29'},
  ]);
  assert.deepEqual(result.jobs[0], {id:'1',technicianArchived:true});
  assert.deepEqual(result.jobs[1], {id:'2',technicianArchived:true});
  assert.deepEqual(result.jobs[2], {id:ongoingId,technician:'Other',workDate:'2026-12-28',status:'In progress',technicianArchived:false});
  assert.deepEqual(result.jobs[3], {id:bookedId,technician:'Other',workDate:'2026-12-29',status:'In progress',technicianArchived:false});
  assert.deepEqual(updates[0][0].status, {$in:['Ready','Job completed']});
  assert.deepEqual(updates[0][1].$set, {technicianArchived:true});
  assert.deepEqual(updates[1][1].$set, {technician:'Other',workDate:'2026-12-28',status:'In progress'});
  assert.deepEqual(updates[2][1].$set, {technician:'Other',workDate:'2026-12-29',status:'In progress'});
  assert.ok(updates.every(update => update[2].session === session));
});

test('deleting a technician rejects a stale name without changing jobs', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const Technician = {findById: () => ({session: async () => ({name:'Janet'})})};
  await assert.rejects(deleteApplianceTechnician({startSession: async () => session,isValidObjectId:mongoose.isValidObjectId}, Technician, {}, 'id', 'Jane', []), {statusCode:409});
});

test('deleting a technician requires a replacement for every ongoing job', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const Technician = {findById: () => ({session: async () => ({name:'Jane'})})};
  const Appliance = {find: () => ({select: () => ({session: () => ({lean: async () => [{_id:'1',status:'In progress'}]})})})};
  const db = {startSession: async () => session,isValidObjectId:mongoose.isValidObjectId};
  await assert.rejects(deleteApplianceTechnician(db, Technician, Appliance, 'id', 'Jane', []), {statusCode:409});
  await assert.rejects(deleteApplianceTechnician(db, Technician, Appliance, 'id', 'Jane', [{jobId:'bad',technicianId:'bad',workDate:''}]), {statusCode:400});
});

test('completed historical assignments can be edited without re-registering the technician', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const record = new HomeAppliance({...base,status:'Job completed',technician:'Jane',technicianArchived:true});
  record.save = async () => record;
  const Appliance = {findById: () => ({session: async () => record})};
  const saved = await saveApplianceBooking({startSession: async () => session}, {}, Appliance, {issue:'Updated',technician:'Jane',status:'Job completed'}, 'id');
  assert.equal(saved.technician, 'Jane');
  assert.equal(saved.technicianArchived, true);
  assert.equal(saved.issue, 'Updated');
});

test('reopening a historical assignment requires a registered technician', async () => {
  const session = { withTransaction: work => work(), endSession: async () => {} };
  const record = new HomeAppliance({...base,status:'Job completed',technician:'Jane',technicianArchived:true});
  const Appliance = {findById: () => ({session: async () => record})};
  const Technician = {findOneAndUpdate: async () => null};
  await assert.rejects(saveApplianceBooking({startSession: async () => session}, Technician, Appliance, {status:'In progress'}, 'id'), /not in the technician register/);
});
