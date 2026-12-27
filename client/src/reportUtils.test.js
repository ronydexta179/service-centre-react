import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { reportBreakdown, reportCsvRows, reportDateInRange, reportSheetRows, summarizeGroups, wardMovementShares } from './reportUtils.js';

test('all-time date filters are optional and inclusive', () => {
 assert.equal(reportDateInRange('', {start:'',end:''}), true);
 assert.equal(reportDateInRange('2024-01-01', {start:'',end:''}), true);
 const range = {start:'2024-01-01',end:'2024-01-31',endInclusive:true};
 assert.equal(reportDateInRange('2024-01-01', range), true);
 assert.equal(reportDateInRange('2024-01-31', range), true);
 assert.equal(reportDateInRange('2023-12-31', range), false);
 assert.equal(reportDateInRange('2024-02-01', range), false);
 assert.equal(reportDateInRange('', range), false);
 assert.equal(reportDateInRange('2024-02-01', {start:'2024-01-01',end:''}), true);
 assert.equal(reportDateInRange('', {start:'',end:'2024-01-31',endInclusive:true}), false);
});

test('weekly and monthly end dates remain exclusive', () => {
 const range = {start:'2024-01-01',end:'2024-02-01'};
 assert.equal(reportDateInRange('2024-01-31', range), true);
 assert.equal(reportDateInRange('2024-02-01', range), false);
 assert.equal(reportDateInRange('', range), false);
});

test('ward percentages use all movements and handle empty reports', () => {
 assert.deepEqual(wardMovementShares(3, 1), {inShare:'75.0',outShare:'25.0'});
 assert.deepEqual(wardMovementShares(0, 3), {inShare:'0.0',outShare:'100.0'});
 assert.deepEqual(wardMovementShares(0, 0), {inShare:'0.0',outShare:'0.0'});
});

test('group summaries use the filtered record count and retain empty categories', () => {
 assert.deepEqual(summarizeGroups(['Pending', 'Ready', 'Pending'], ['Pending', 'Ready', 'Waiting-Spare']), [
  {label:'Pending',count:2,share:'66.7'},
  {label:'Ready',count:1,share:'33.3'},
  {label:'Waiting-Spare',count:0,share:'0.0'},
 ]);
 assert.deepEqual(summarizeGroups([], ['Pending', 'Sorted']), [
  {label:'Pending',count:0,share:'0.0'},
  {label:'Sorted',count:0,share:'0.0'},
 ]);
 assert.deepEqual(summarizeGroups(['Washer', 'Washer', 'Fridge']), [
  {label:'Washer',count:2,share:'66.7'},
  {label:'Fridge',count:1,share:'33.3'},
 ]);
});

test('each report groups its own records, including legacy missing values', () => {
 assert.deepEqual(reportBreakdown('homeAppliances', [{status:'Ready'}, {}], ['Pending booking','Booked','In progress','Job completed']), [
  {label:'Pending booking',count:1,share:'50.0'}, {label:'Booked',count:0,share:'0.0'}, {label:'In progress',count:0,share:'0.0'}, {label:'Job completed',count:1,share:'50.0'},
 ]);
 assert.deepEqual(reportBreakdown('finance', [{paymentStatus:'Already Paid',total:9999}, {total:1}]), [
  {label:'Already Paid',count:1,share:'50.0'}, {label:'Pending Payment',count:1,share:'50.0'},
 ]);
 assert.deepEqual(reportBreakdown('deliveryNotes', [{item:' Washer '}, {item:'Washer'}, {}]), [
  {label:'Uncategorized',count:1,share:'33.3'}, {label:'Washer',count:2,share:'66.7'},
 ]);
 assert.deepEqual(reportBreakdown('calls', [{status:'Sorted'}, {}]), [
  {label:'Pending',count:1,share:'50.0'}, {label:'Sorted',count:1,share:'50.0'},
 ]);
});

test('CSV exports preserve details and include labeled summary columns', () => {
 const groups = [{label:'Sorted',count:1,share:'100.0'}];
 assert.deepEqual(reportCsvRows(['Date','Caller'], [['01/01/2024','Alex']], groups, 'Call status', 'calls'), [
  ['Date','Caller','Call status summary','Count (calls)','Share (%)'],
  ['01/01/2024','Alex','','',''],
  ['','','Sorted',1,'100.0'],
 ]);
});

test('Google Sheets report rows include filters, totals, breakdown and details', () => {
 assert.deepEqual(reportSheetRows({
  title:'Finance', period:'All time', itemType:'', headers:['Date','Amount'],
  data:[['01/01/2024',42],['02/01/2024',null]],
  groups:[{label:'Paid',count:1,share:'100.0'}], breakdownTitle:'Invoice status', breakdownUnit:'invoices',
  totals:[['Balance',42]], note:'Amounts in KES',
 }), [
  ['Finance'], ['Period','All time'], [], ['Balance',42], [], ['Invoice status'],
  ['Group','Count (invoices)','Share (%)'], ['Paid',1,'100.0'],
  [], ['Finance'], ['Date','Amount'], ['01/01/2024',42], ['02/01/2024',''], [], ['Note','Amounts in KES'],
 ]);
 assert.deepEqual(reportSheetRows({
  title:'Ward report',period:'Week',itemType:'TV',headers:['Ward','Qty'],data:[['IN WARD TOTAL',0]],
  groups:[],breakdownTitle:'',breakdownUnit:'',totals:[],note:'Note',
 }), [['Ward report'],['Period','Week'],['Item type','TV'],[],['Ward report'],['Ward','Qty'],['IN WARD TOTAL',0],[],['Note','Note']]);
});
