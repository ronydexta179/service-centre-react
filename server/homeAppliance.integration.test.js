import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { ApplianceTechnician, HomeAppliance, deleteApplianceTechnician, saveApplianceBooking, updateApplianceTechnician } from './homeAppliance.js';

test('technician renames and deletions serialize concurrent bookings', { skip: process.env.RUN_MONGODB_INTEGRATION !== '1' }, async () => {
  dotenv.config({ path: new URL('.env', import.meta.url), quiet: true });
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required for the integration test.');
  const suffix = randomUUID().replaceAll('-', '');
  const technicianCollection = `test_appliance_technicians_${suffix}`;
  const applianceCollection = `test_appliances_${suffix}`;
  const createdCollections = [];
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    await mongoose.connection.db.createCollection(technicianCollection);
    createdCollections.push(technicianCollection);
    await mongoose.connection.db.createCollection(applianceCollection);
    createdCollections.push(applianceCollection);
    const Technician = mongoose.model(`TestTechnician${suffix}`, ApplianceTechnician.schema.clone(), technicianCollection);
    const Appliance = mongoose.model(`TestAppliance${suffix}`, HomeAppliance.schema.clone(), applianceCollection);
    await Technician.init();
    const technician = await Technician.create({name:'Jane (TV)',normalizedName:'jane (tv)'});
    const other = await Technician.create({name:'Other',normalizedName:'other'});
    const base = {date:'2026-12-27',item:'TV',model:'A',name:'Customer',contact:'0700',location:'Town',issue:'Fault',workDate:'2026-12-28'};
    await Appliance.collection.insertOne({...base,technician:' jane (tv) '});
    const edit = name => updateApplianceTechnician(mongoose, Technician, Appliance, technician.id, {name,contact:'',specialization:''});
    await assert.rejects(edit('Other'), error => error.code === 11000);
    assert.equal((await Appliance.findOne().lean()).technician, ' jane (tv) ');
    const results = await Promise.allSettled([
      edit('Janet'),
      saveApplianceBooking(mongoose, Technician, Appliance, {...base,technician:'Jane (TV)'}),
    ]);
    assert.equal(results[0].status, 'fulfilled');
    if (results[1].status === 'rejected') assert.equal(results[1].reason.statusCode, 400);
    const jobs = await Appliance.find().lean();
    assert.equal(jobs.length, results[1].status === 'fulfilled' ? 2 : 1);
    assert.ok(jobs.every(job => job.technician === 'Janet'));
    assert.equal((await Technician.findById(technician.id)).normalizedName, 'janet');
    await Appliance.collection.insertMany([
      {...base,technician:' janet ',status:'Ready',model:'completed'},
      {...base,technician:'Janet',status:'In progress',model:'unfinished'},
      {...base,technician:'Other',status:'Booked',model:'other'},
    ]);
    const selectOngoing = records => records
      .filter(job => String(job.technician || '').trim().toLowerCase() === 'janet' && !['Ready','Job completed'].includes(job.status))
      .map(job => ({jobId:String(job._id),technicianId:other.id,workDate:job.workDate}));
    await assert.rejects(deleteApplianceTechnician(mongoose, Technician, Appliance, technician.id, 'Janet', []), {statusCode:409});
    const selections = selectOngoing(await Appliance.find().lean());
    const deletion = await Promise.allSettled([
      deleteApplianceTechnician(mongoose, Technician, Appliance, technician.id, 'Janet', selections),
      saveApplianceBooking(mongoose, Technician, Appliance, {...base,technician:'Janet',model:'concurrent'}),
    ]);
    if (deletion[0].status === 'rejected') {
      assert.equal(deletion[0].reason.statusCode, 409);
      assert.equal(deletion[1].status, 'fulfilled');
      await deleteApplianceTechnician(mongoose, Technician, Appliance, technician.id, 'Janet', selectOngoing(await Appliance.find().lean()));
    }
    if (deletion[1].status === 'rejected') assert.equal(deletion[1].reason.statusCode, 400);
    const remaining = await Appliance.find().lean();
    const completed = remaining.find(job => job.model === 'completed');
    assert.equal(completed.technician, ' janet ');
    assert.equal(completed.workDate, '2026-12-28');
    assert.equal(completed.status, 'Ready');
    assert.equal(completed.technicianArchived, true);
    const ongoing = remaining.find(job => job.model === 'unfinished');
    assert.equal(ongoing.technician, 'Other');
    assert.equal(ongoing.status, 'In progress');
    assert.equal(ongoing.workDate, '2026-12-28');
    assert.ok(remaining.filter(job => job.model === 'A' || job.model === 'concurrent').every(job => job.technician === 'Other' && job.workDate === '2026-12-28' && job.status === 'In progress'));
    assert.equal(remaining.find(job => job.model === 'other').technician, 'Other');
    assert.equal(await Technician.findById(technician.id), null);
    const dispatch = await Appliance.create({...base,workDate:'',technician:'',model:'dispatch'});
    const competingAssignments = await Promise.allSettled(['2026-12-29','2026-12-30'].map(workDate =>
      saveApplianceBooking(mongoose, Technician, Appliance, {technician:'Other',workDate,status:'In progress'}, dispatch.id, {requireUnassigned:true}),
    ));
    assert.equal(competingAssignments.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(competingAssignments.find(result => result.status === 'rejected').reason.statusCode, 409);
    const assigned = await Appliance.findById(dispatch.id).lean();
    assert.equal(assigned.technician, 'Other');
    assert.equal(assigned.status, 'In progress');
    assert.ok(['2026-12-29','2026-12-30'].includes(assigned.workDate));
  } finally {
    try {
      for (const name of createdCollections) await mongoose.connection.db.dropCollection(name);
    } finally {
      await mongoose.disconnect();
    }
  }
});
