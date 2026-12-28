import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { ApplianceTechnician, HomeAppliance, saveApplianceBooking, updateApplianceTechnician } from './homeAppliance.js';

test('technician renames preserve assignments and serialize concurrent bookings', { skip: process.env.RUN_MONGODB_INTEGRATION !== '1' }, async () => {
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
    await Technician.create({name:'Other',normalizedName:'other'});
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
  } finally {
    try {
      for (const name of createdCollections) await mongoose.connection.db.dropCollection(name);
    } finally {
      await mongoose.disconnect();
    }
  }
});
