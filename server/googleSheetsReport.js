import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { google } from 'googleapis';

const reportTitles = {
  ward: 'Report - Ward',
  homeAppliances: 'Report - Home Appliances',
  finance: 'Report - Finance',
  deliveryNotes: 'Report - Delivery Notes',
  calls: 'Report - Calls',
};

export async function exportGoogleSheetsReport(body, options = {}) {
  const title = Object.hasOwn(reportTitles, body?.category) ? reportTitles[body.category] : null;
  if (!title || !Array.isArray(body.rows) || !body.rows.length
    || body.rows.some(row => !Array.isArray(row) || row.some(value =>
      value !== null && typeof value !== 'string' && (typeof value !== 'number' || !Number.isFinite(value))))) {
    throw Object.assign(new Error('Invalid report data.'), { statusCode: 400, code: 'INVALID_REPORT' });
  }
  const spreadsheetId = options.spreadsheetId ?? process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  if (!spreadsheetId) {
    throw Object.assign(new Error('Google Sheets export is not configured. Contact an administrator.'), { statusCode: 503, code: 'SHEETS_NOT_CONFIGURED' });
  }

  const serviceAccountJson = process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const serviceAccountPath = process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_PATH
    || process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const sheets = options.sheets || google.sheets({
    version: 'v4',
    auth: new google.auth.GoogleAuth({
      ...(serviceAccountJson
        ? { credentials: JSON.parse(serviceAccountJson) }
        : serviceAccountPath ? { keyFile: resolve(process.cwd(), serviceAccountPath) } : {}),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    }),
  });
  const response = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title,gridProperties)',
  });
  const existingSheets = response.data.sheets || [];
  const existing = existingSheets.find(sheet => sheet.properties.title === title)?.properties;
  const usedIds = new Set(existingSheets.map(sheet => sheet.properties.sheetId));
  let sheetId = existing?.sheetId;
  if (sheetId === undefined) {
    do { sheetId = randomInt(1, 2147483647); } while (usedIds.has(sheetId));
  }
  const rowCount = Math.max(body.rows.length, existing ? existing.gridProperties.rowCount : 1000);
  const columnCount = body.rows.reduce((max, row) => Math.max(max, row.length), existing ? existing.gridProperties.columnCount : 26);
  const requests = [];
  if (!existing) {
    requests.push({ addSheet: { properties: { sheetId, title, gridProperties: { rowCount, columnCount } } } });
  } else if (rowCount > existing.gridProperties.rowCount || columnCount > existing.gridProperties.columnCount) {
    requests.push({ updateSheetProperties: {
      properties: { sheetId, gridProperties: { rowCount, columnCount } },
      fields: 'gridProperties(rowCount,columnCount)',
    } });
  }
  requests.push(
    { updateCells: { range: { sheetId }, fields: 'userEnteredValue' } },
    { updateCells: {
      start: { sheetId, rowIndex: 0, columnIndex: 0 },
      rows: body.rows.map(row => ({ values: row.map(value => ({
        userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value ?? '' },
      })) })),
      fields: 'userEnteredValue',
    } },
  );
  await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  return { title, url: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit#gid=${sheetId}` };
}
