import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { exportGoogleSheetsReport } from './googleSheetsReport.js';

function mockSheets(existingSheets = []) {
  const calls = [];
  return {
    calls,
    sheets: { spreadsheets: {
      get: async args => { calls.push(['get', args]); return { data: { sheets: existingSheets } }; },
      batchUpdate: async args => { calls.push(['batchUpdate', args]); },
    } },
  };
}

test('creates a dedicated report tab and writes literal values in one batch', async () => {
  const mock = mockSheets([{ properties: { sheetId: 10, title: 'Calls' } }]);
  const result = await exportGoogleSheetsReport({
    category: 'calls', rows: [['Calls'], ['Caller', 'Count'], ['=formula', 2]],
  }, { spreadsheetId: 'spreadsheet-id', sheets: mock.sheets });
  const requests = mock.calls[1][1].requestBody.requests;
  const sheetId = requests[0].addSheet.properties.sheetId;
  assert.notEqual(sheetId, 10);
  assert.equal(requests[0].addSheet.properties.title, 'Report - Calls');
  assert.deepEqual(requests[1], { updateCells: { range: { sheetId }, fields: 'userEnteredValue' } });
  assert.deepEqual(requests[2].updateCells.rows[2].values, [
    { userEnteredValue: { stringValue: '=formula' } }, { userEnteredValue: { numberValue: 2 } },
  ]);
  assert.equal(result.url, `https://docs.google.com/spreadsheets/d/spreadsheet-id/edit#gid=${sheetId}`);
});

test('replaces only the matching tab, clears stale cells and expands its grid', async () => {
  const mock = mockSheets([
    { properties: { sheetId: 42, title: 'Report - Finance', gridProperties: { rowCount: 1000, columnCount: 26 } } },
    { properties: { sheetId: 50, title: 'Invoices', gridProperties: { rowCount: 1000, columnCount: 26 } } },
  ]);
  const rows = Array.from({ length: 1001 }, () => ['data']);
  const result = await exportGoogleSheetsReport({ category: 'finance', rows }, { spreadsheetId: 'id', sheets: mock.sheets });
  const requests = mock.calls[1][1].requestBody.requests;
  assert.equal(result.title, 'Report - Finance');
  assert.equal(requests[0].updateSheetProperties.properties.gridProperties.rowCount, 1001);
  assert.equal(requests[0].updateSheetProperties.properties.sheetId, 42);
  assert.deepEqual(requests[1].updateCells.range, { sheetId: 42 });
  assert.equal(requests[2].updateCells.rows.length, 1001);
});

test('rejects invalid reports and surfaces Sheets errors', async () => {
  const mock = mockSheets();
  await assert.rejects(exportGoogleSheetsReport({ category: 'unknown', rows: [['x']] }, { spreadsheetId: 'id', sheets: mock.sheets }), { statusCode: 400 });
  await assert.rejects(exportGoogleSheetsReport({ category: 'ward', rows: [[{}]] }, { spreadsheetId: 'id', sheets: mock.sheets }), { statusCode: 400 });
  await assert.rejects(exportGoogleSheetsReport({ category: 'ward', rows: [['x']] }, { spreadsheetId: '', sheets: mock.sheets }), { statusCode: 503 });
  assert.equal(mock.calls.length, 0);
  mock.sheets.spreadsheets.batchUpdate = async () => { throw new Error('permission denied'); };
  await assert.rejects(exportGoogleSheetsReport({ category: 'ward', rows: [['x']] }, { spreadsheetId: 'id', sheets: mock.sheets }), /permission denied/);
});
