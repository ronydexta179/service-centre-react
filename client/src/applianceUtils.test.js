import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { applianceAssignmentWarning, applianceStatus, workingWeek } from './applianceUtils.js';
import { localDateInputValue } from './dateUtils.js';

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

test('working-week selector covers Monday through Saturday, including year boundaries', () => {
 assert.deepEqual(workingWeek(new Date(2027, 0, 3)).map(localDateInputValue), [
  '2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02',
 ]);
});
