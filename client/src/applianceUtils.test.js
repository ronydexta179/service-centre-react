import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { applianceAssignmentWarning, applianceStatus, applianceTimeline, applianceWorkflow, filterApplianceRecords, filterJobsByWorkDate, technicianAssignedJobs, technicianJobCounts, workingWeek } from './applianceUtils.js';
import { localDateInputValue } from './dateUtils.js';

test('infers untracked timeline steps without inventing times', () => {
 const legacy = { status:'Ready', technician:'Jane', createdAt:'2026-12-01T08:00:00Z', createdBy:'Desk' };
 assert.deepEqual(applianceTimeline(legacy).map(item => [item.title, item.at]), [['Job registered', legacy.createdAt], ['Assigned to Jane', undefined], ['Job completed', undefined]]);
 const tracked = applianceTimeline({ ...legacy, history:[{ event:'completed', at:'2026-12-03T08:00:00Z' }] });
 assert.deepEqual(tracked.map(item => item.event), ['registered', 'assigned', 'completed']);
 assert.equal(tracked[2].at, '2026-12-03T08:00:00Z');
});

test('maps existing appliance statuses without changing saved records', () => {
 assert.equal(applianceStatus({status:'Ready'}), 'Job completed');
 assert.equal(applianceStatus({status:'Waiting-Spare'}), 'In progress');
 assert.equal(applianceStatus({status:'Pending',technician:' Jane '}), 'Booked');
 assert.equal(applianceStatus({status:'Pending'}), 'Pending booking');
});

test('flags unregistered technicians and missing work dates', () => {
 const technicians = [{name:'Jane Doe'}];
 assert.match(applianceAssignmentWarning({technician:'Other'}, technicians), /not in the technician register/);
 assert.match(applianceAssignmentWarning({technician:' jane doe '}, technicians), /work date/);
 assert.equal(applianceAssignmentWarning({technician:'Jane Doe',workDate:'2026-12-28'}, technicians), '');
 assert.equal(applianceAssignmentWarning({}, technicians), '');
});

test('counts each technician’s pending and total assigned jobs, including legacy statuses', () => {
 const entries = [
  {technician:' Jane ',status:'Booked'},
  {technician:'JANE',status:'Waiting-Spare'},
  {technician:'Jane',status:'Pending'},
  {technician:'jane',status:'Ready'},
  {technician:'Other',status:'Booked'},
  {status:'Pending'},
 ];
 assert.deepEqual(technicianJobCounts(entries, 'jane'), {pending:3,total:4});
 assert.deepEqual(technicianJobCounts(entries, 'Other'), {pending:1,total:1});
 assert.deepEqual(technicianJobCounts(entries, ''), {pending:0,total:0});
});

test('historical assignments do not warn or count for a re-registered technician', () => {
 const historical = {technician:'Jane',technicianArchived:true,status:'Ready',workDate:'2026-12-28'};
 assert.equal(applianceAssignmentWarning(historical, []), '');
 assert.deepEqual(technicianJobCounts([historical,{technician:'Jane',status:'Booked'}], 'Jane'), {pending:1,total:1});
});

test('technician summary jobs match assigned and pending counts', () => {
 const entries = [
  {technician:' Jane ',status:'Booked'},
  {technician:'jane',status:'Waiting-Spare'},
  {technician:'Jane',status:'Ready'},
  {technician:'Jane',status:'Job completed',technicianArchived:true},
  {technician:'Other',status:'Booked'},
  {technician:'',status:'Pending'},
 ];
 const assigned = technicianAssignedJobs(entries, 'JANE');
 const pending = assigned.filter(entry => applianceWorkflow(entry) === 'ongoing');
 assert.deepEqual(assigned, entries.slice(0,3));
 assert.deepEqual(pending, entries.slice(0,2));
 assert.deepEqual(technicianJobCounts(entries, 'Jane'), {pending:pending.length,total:assigned.length});
 assert.deepEqual(technicianAssignedJobs(entries, ''), []);
});
test('routes unassigned jobs to dispatch and all assigned unfinished jobs to ongoing', () => {
 assert.equal(applianceWorkflow({status:'Pending booking'}), 'dispatch');
 assert.equal(applianceWorkflow({status:'Pending',technician:' Jane '}), 'ongoing');
 assert.equal(applianceWorkflow({status:'Booked',technician:'Jane'}), 'ongoing');
 assert.equal(applianceWorkflow({status:'Waiting-Spare',technician:'Jane'}), 'ongoing');
 assert.equal(applianceWorkflow({status:'Job completed',technician:'Jane'}), 'completed');
 assert.equal(applianceWorkflow({status:'Ready',technician:'Jane',technicianArchived:true}), 'completed');
 assert.deepEqual(technicianJobCounts([{technician:'Jane',status:'Pending booking'}], 'Jane'), {pending:1,total:1});
});

test('filters all appliance records by registration day, month or year', () => {
 const entries = [
  {date:'2026-12-31',workDate:'2027-01-02'},
  {date:'2026-12-01'},
  {date:'2026-01-01'},
  {date:'2027-01-01'},
  {},
 ];
 assert.equal(filterApplianceRecords(entries, 'all', '').length, 5);
 assert.deepEqual(filterApplianceRecords(entries, 'day', '2026-12-31'), [entries[0]]);
 assert.deepEqual(filterApplianceRecords(entries, 'month', '2026-12'), entries.slice(0,2));
 assert.deepEqual(filterApplianceRecords(entries, 'year', '2026'), entries.slice(0,3));
 assert.deepEqual(filterApplianceRecords(entries, 'year', ''), []);
 assert.deepEqual(filterApplianceRecords(entries, 'year', '26'), []);
});

test('working-week selector covers Monday through Saturday, including year boundaries', () => {
 assert.deepEqual(workingWeek(new Date(2027, 0, 3)).map(localDateInputValue), [
  '2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02',
 ]);
});

test('filters assigned totals by scheduled work day or Monday–Sunday week', () => {
 const entries = [
  {technician:'Jane',workDate:'2026-12-27'},
  {technician:'Jane',workDate:'2026-12-28',status:'Ready'},
  {technician:'jane',workDate:'2027-01-03',status:'Booked'},
  {technician:'Jane',workDate:'2027-01-04'},
  {technician:'Jane'},
  {technician:'Other',workDate:'2026-12-28'},
 ];
 assert.equal(technicianJobCounts(filterJobsByWorkDate(entries, 'all', ''), 'Jane').total, 5);
 assert.equal(technicianJobCounts(filterJobsByWorkDate(entries, 'day', '2026-12-28'), 'Jane').total, 1);
 assert.equal(technicianJobCounts(filterJobsByWorkDate(entries, 'week', '2027-01-03'), 'Jane').total, 2);
 assert.deepEqual(filterJobsByWorkDate(entries, 'week', ''), []);
 assert.deepEqual(filterJobsByWorkDate(entries, 'day', ''), []);
});
