import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';

const serverDirectory = dirname(fileURLToPath(import.meta.url));
const reportTitles = {
  ward: 'Report - Ward',
  homeAppliances: 'Report - Home Appliances',
  finance: 'Report - Finance',
  deliveryNotes: 'Report - Delivery Notes',
  calls: 'Report - Calls',
};

export function resolveSheetsCredentialPath(path, cwd = process.cwd()) {
  const workingDirectoryPath = resolve(cwd, path);
  if (existsSync(workingDirectoryPath)) return workingDirectoryPath;
  const serverDirectoryPath = resolve(serverDirectory, path);
  if (existsSync(serverDirectoryPath)) return serverDirectoryPath;
  throw Object.assign(new Error('Google Sheets credential file was not found. Check GOOGLE_SHEETS_SERVICE_ACCOUNT_PATH on the server.'), {
    statusCode: 503,
    code: 'SHEETS_CREDENTIALS_MISSING',
  });
}

export function sheetsExportErrorMessage(error) {
  const status = error.response?.status || error.status;
  if (status === 401 || error.code === 'invalid_grant') return 'Google rejected the Sheets credentials. Check the service account configuration.';
  if (status === 403) return 'Google Sheets access was denied. Enable the Sheets API and share the spreadsheet with the configured service account as an Editor.';
  if (status === 404) return 'Google Sheets could not find the spreadsheet. Check its ID and share it with the configured service account.';
  if (status === 429) return 'Google Sheets rate limit reached. Try again shortly.';
  if (status === 400) return 'Google Sheets rejected the report. Check the server logs for details.';
  if (['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(error.code)) return 'The server could not connect to Google Sheets. Check its network connection.';
  return 'Could not export to Google Sheets. Check the server logs and spreadsheet configuration.';
}

export function sheetsCredentialOptions(env = process.env) {
  const json = env.GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON;
  const path = env.GOOGLE_SHEETS_SERVICE_ACCOUNT_PATH;
  const fallbackJson = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const fallbackPath = env.FIREBASE_SERVICE_ACCOUNT_PATH || env.GOOGLE_APPLICATION_CREDENTIALS;
  const selectedJson = json || (!path && fallbackJson);
  if (selectedJson) {
    try {
      return { credentials: JSON.parse(selectedJson) };
    } catch (error) {
      throw Object.assign(new Error('Google Sheets service account JSON is invalid. Check the server configuration.'), {
        statusCode: 503,
        code: 'SHEETS_CREDENTIALS_INVALID',
        cause: error,
      });
    }
  }
  const selectedPath = path || fallbackPath;
  return selectedPath ? { keyFile: resolveSheetsCredentialPath(selectedPath) } : {};
}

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

  const sheets = options.sheets || google.sheets({
    version: 'v4',
    auth: new google.auth.GoogleAuth({
      ...sheetsCredentialOptions(),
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
