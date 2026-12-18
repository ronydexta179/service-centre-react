import { google } from 'googleapis';
import { resolve } from 'node:path';

const sheetDefinitions = {
  jobCard: {
    title: 'Job Cards',
    columns: ['Mongo ID', 'Job Card', 'Date', 'Model', 'Serial', 'Issue', 'Status', 'Ready Category', 'Contact', 'Technician', 'Remarks', 'Item Type', 'Replacement Model', 'Customer Name'],
    values: (id, record) => [id, record.jobCard, record.dateReceivedNA ? 'N/A' : record.date, record.model, record.serial, record.issue, record.status, record.readyCategory, record.contact, record.technician, record.remarks, record.itemType || 'Uncategorized', record.replacementModel || '', record.customerName || ''],
  },
  gatePass: {
    title: 'Gate Passes',
    columns: ['Mongo ID', 'Gate Pass Number', 'Model', 'Serial', 'Collection Date', 'Destination', 'Client Name', 'Item Type'],
    values: (id, record) => [id, record.gatePassNumber, record.model, record.serial, record.collectionDate, record.destination, record.clientName, record.itemType || 'Uncategorized'],
  },
  pettyCashEntry: {
    title: 'Petty Cash Entries',
    columns: ['Mongo ID', 'Date', 'Time', 'Where Used', 'Amount'],
    values: (id, record) => [id, record.date, record.time, record.whereUsed, record.amount],
  },
  pettyCashFundLoad: {
    title: 'Petty Cash Fund Loads',
    columns: ['Mongo ID', 'Date', 'Time', 'Amount'],
    values: (id, record) => [id, record.date, record.time, record.amount],
  },
  homeAppliance: {
    title: 'Home Appliances',
    columns: ['Mongo ID', 'Date', 'Item', 'Model', 'Name', 'Contact', 'Location', 'Issue', 'Status', 'Technician', 'Purchase Date'],
    values: (id, record) => [id, record.date, record.item, record.model, record.name, record.contact, record.location, record.issue, record.status, record.technician, record.purchaseDate],
  },
  call: {
    title: 'Calls',
    columns: ['Mongo ID', 'Caller Name', 'Recorded Date', 'Recorded Time', 'Issue', 'Status'],
    values: (id, record) => [id, record.callerName, record.recordedDate, record.recordedTime, record.issue, record.status],
  },
  acSurvey: {
    title: 'AC Surveys',
    columns: ['Mongo ID', 'Client Name', 'Client Contact', 'Client Email', 'Site Location', 'Survey Date', 'Survey Time', 'Visit Date', 'Visit Time', 'AC Type', 'Capacity', 'Units', 'Survey Notes', 'Requirements', 'Status'],
    values: (id, record) => [id, record.clientName, record.clientContact, record.clientEmail, record.siteLocation, record.surveyDate, record.surveyTime, record.visitDate, record.visitTime, record.acType, record.capacity, record.units, record.surveyNotes, record.requirements, record.status],
  },
  receiveNote: {
    title: 'Delivery Notes',
    columns: ['Mongo ID', 'From', 'To', 'Date of Delivery', 'Items'],
    values: (id, record) => {
      const items = Array.isArray(record.items) && record.items.length
        ? record.items.map(item => `${item.type} | ${item.model} | ${item.serial}`).join(' / ')
        : `${record.item || ''} | ${record.model || ''} | ${record.serial || ''}`;
      return [id, record.fromWhere || record.location || '', record.toWhere || record.location || '', record.deliveryDate, items];
    },
  },
  storeRepair: {
    title: 'Store Repairs',
    columns: ['Mongo ID', 'Store', 'Job Card or Customer', 'Contact', 'Category', 'Model', 'Serial', 'Status', 'Issue', 'Packaging', 'Box Type'],
    values: (id, record) => [id, record.store, record.jobCardOrCustomer, record.contact, record.category, record.model, record.serial, record.status, record.issue, record.packaging, record.boxType],
  },
  invoice: {
    title: 'Invoices',
    columns: ['Mongo ID', 'Department', 'Invoice Number', 'Invoice Date', 'Due Date', 'Client Name', 'Client Contact', 'Client Email', 'Billing Address', 'Payment Terms', 'Currency', 'Line Items', 'Subtotal', 'VAT Rate (%)', 'VAT Amount', 'Total', 'Bank', 'PayBill', 'Account', 'Payment Status'],
    values: (id, invoice) => [
      id,
      invoice.department || 'General',
      invoice.invoiceNumber,
      invoice.invoiceDate,
      invoice.dueDate,
      invoice.clientName,
      invoice.clientContact,
      invoice.clientEmail,
      invoice.billingAddress,
      invoice.paymentTerms,
      invoice.currency,
      JSON.stringify(invoice.lineItems || []),
      invoice.subtotal,
      invoice.taxRate,
      invoice.taxAmount,
      invoice.total,
      invoice.bankName,
      invoice.payBillNumber,
      invoice.accountNumber,
      invoice.paymentStatus || 'Pending Payment',
    ],
  },
};
const legacyColumnSuffixes = [
  ['Created At', 'Updated At', 'Created By', 'Updated By'],
  ['Edit History'],
  ['Edit History', 'Created At', 'Updated At', 'Created By', 'Updated By'],
];

function quoteSheetTitle(title) {
  return `'${title.replace(/'/g, "''")}'`;
}

function columnName(number) {
  let name = '';
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
}

const timestampFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function timestamp(value) {
  return value ? `${timestampFormatter.format(new Date(value))} UTC` : '';
}

export function createGoogleSheetsBackup(mongoose) {
  const backupJobSchema = new mongoose.Schema({
    entityType: { type: String, enum: Object.keys(sheetDefinitions), required: true },
    recordId: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    processingAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
  }, { timestamps: true, versionKey: false });
  backupJobSchema.index({ nextAttemptAt: 1, createdAt: 1, processingAt: 1 });
  const BackupJob = mongoose.models.GoogleSheetsBackupJob
    || mongoose.model('GoogleSheetsBackupJob', backupJobSchema);
  const backupStateSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    completedAt: { type: Date, required: true },
  }, { versionKey: false });
  const BackupState = mongoose.models.GoogleSheetsBackupState
    || mongoose.model('GoogleSheetsBackupState', backupStateSchema);

  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  const serviceAccountPath = process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_PATH
    || process.env.FIREBASE_SERVICE_ACCOUNT_PATH
    || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const serviceAccountJson = process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON
    || process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  let sheetsClient;
  let spreadsheetReady;
  let processing = false;

  async function getSheetsClient() {
    if (!sheetsClient) {
      const auth = new google.auth.GoogleAuth({
        ...(serviceAccountJson
          ? { credentials: JSON.parse(serviceAccountJson) }
          : serviceAccountPath
            ? { keyFile: resolve(process.cwd(), serviceAccountPath) }
            : {}),
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });
      sheetsClient = google.sheets({ version: 'v4', auth });
    }
    return sheetsClient;
  }

  async function initializeSpreadsheet() {
    if (!spreadsheetId) throw new Error('GOOGLE_SHEETS_SPREADSHEET_ID is not configured.');
    const sheets = await getSheetsClient();
    let response = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties(sheetId,title)',
    });
    const existingTitles = new Set((response.data.sheets || []).map((sheet) => sheet.properties.title));
    const missingSheets = Object.values(sheetDefinitions)
      .filter(({ title }) => !existingTitles.has(title));

    if (missingSheets.length) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: missingSheets.map(({ title }) => ({ addSheet: { properties: { title } } })),
        },
      });
      response = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets.properties(sheetId,title)',
      });
    }

    for (const definition of Object.values(sheetDefinitions)) {
      const range = `${quoteSheetTitle(definition.title)}!A1:Z1`;
      const headerResponse = await sheets.spreadsheets.values.get({ spreadsheetId, range });
      const currentColumns = headerResponse.data.values?.[0] || [];
      const sheet = response.data.sheets.find(({ properties }) => properties.title === definition.title);
      const previousColumns = definition.columns.slice(0, -1);
      const legacyColumns = currentColumns.slice(previousColumns.length);
      const hasLegacySuffixBeforeNewColumn = previousColumns.length < currentColumns.length
        && previousColumns.every((column, index) => column === currentColumns[index])
        && legacyColumnSuffixes.some((suffix) => (
          legacyColumns.length === suffix.length
          && legacyColumns.every((column, index) => column === suffix[index])
        ));
      if (hasLegacySuffixBeforeNewColumn) {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [{
              deleteDimension: {
                range: {
                  sheetId: sheet.properties.sheetId,
                  dimension: 'COLUMNS',
                  startIndex: previousColumns.length,
                  endIndex: currentColumns.length,
                },
              },
            }],
          },
        });
        const newColumn = columnName(previousColumns.length + 1);
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `${quoteSheetTitle(definition.title)}!${newColumn}1`,
          valueInputOption: 'RAW',
          requestBody: { values: [[definition.columns[previousColumns.length]]] },
        });
      } else if (currentColumns.length === 0) {
        const headerRange = `${quoteSheetTitle(definition.title)}!A1:${columnName(definition.columns.length)}1`;
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: headerRange,
          valueInputOption: 'RAW',
          requestBody: { values: [definition.columns] },
        });
      } else if (!currentColumns.every((column, index) => definition.columns[index] === column)) {
        throw new Error(`The "${definition.title}" sheet has unexpected column headers. Keep the first row in the configured format.`);
      } else if (currentColumns.length > definition.columns.length) {
        const extraColumns = currentColumns.slice(definition.columns.length);
        const isLegacySuffix = legacyColumnSuffixes.some((suffix) => (
          extraColumns.length === suffix.length
          && extraColumns.every((column, index) => column === suffix[index])
        ));
        if (!isLegacySuffix) {
          throw new Error(`The "${definition.title}" sheet has unexpected extra columns; refusing to remove them.`);
        }
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [{
              deleteDimension: {
                range: {
                  sheetId: sheet.properties.sheetId,
                  dimension: 'COLUMNS',
                  startIndex: definition.columns.length,
                  endIndex: currentColumns.length,
                },
              },
            }],
          },
        });
      } else if (currentColumns.length < definition.columns.length) {
        const firstNewColumn = columnName(currentColumns.length + 1);
        const lastColumn = columnName(definition.columns.length);
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `${quoteSheetTitle(definition.title)}!${firstNewColumn}1:${lastColumn}1`,
          valueInputOption: 'RAW',
          requestBody: { values: [definition.columns.slice(currentColumns.length)] },
        });
      }
    }

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: Object.values(sheetDefinitions).map(({ title }) => {
          const sheet = response.data.sheets.find(({ properties }) => properties.title === title);
          return {
          updateDimensionProperties: {
            range: {
              sheetId: sheet.properties.sheetId,
              dimension: 'COLUMNS',
              startIndex: 0,
              endIndex: 1,
            },
            properties: { hiddenByUser: true },
            fields: 'hiddenByUser',
          },
          };
        }),
      },
    });
  }

  async function ensureSpreadsheet() {
    if (!spreadsheetReady) {
      spreadsheetReady = initializeSpreadsheet().catch((error) => {
        spreadsheetReady = null;
        throw error;
      });
    }
    await spreadsheetReady;
    return getSheetsClient();
  }

  async function findRecordRow(sheets, title, recordId) {
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${quoteSheetTitle(title)}!A:A`,
    });
    const rows = response.data.values || [];
    const index = rows.findIndex((row, rowIndex) => rowIndex > 0 && row[0] === recordId);
    return index < 0 ? null : index + 1;
  }

  async function writeRecord(sheets, job) {
    const definition = sheetDefinitions[job.entityType];
    const row = definition.values(job.recordId, job.payload).map((value) => {
      if (value === undefined || value === null) return '';
      if (value instanceof Date) return timestamp(value);
      return value;
    });
    const rowNumber = await findRecordRow(sheets, definition.title, job.recordId);
    if (rowNumber) {
      const range = `${quoteSheetTitle(definition.title)}!A${rowNumber}:${columnName(row.length)}${rowNumber}`;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range,
        valueInputOption: 'RAW',
        requestBody: { values: [row] },
      });
      return;
    }
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${quoteSheetTitle(definition.title)}!A:${columnName(row.length)}`,
      insertDataOption: 'INSERT_ROWS',
      valueInputOption: 'RAW',
      requestBody: { values: [row] },
    });
  }

  async function processPendingJobs() {
    if (!spreadsheetId || processing) return;
    processing = true;
    try {
      const sheets = await ensureSpreadsheet();
      while (true) {
        const now = new Date();
        const staleLock = new Date(now.getTime() - 2 * 60 * 1000);
        const job = await BackupJob.findOneAndUpdate(
          {
            nextAttemptAt: { $lte: now },
            $or: [{ processingAt: null }, { processingAt: { $lte: staleLock } }],
          },
          { $set: { processingAt: now } },
          { new: true, sort: { createdAt: 1, _id: 1 } },
        );
        if (!job) break;

        try {
          await writeRecord(sheets, job);
          await BackupJob.deleteOne({ _id: job._id });
        } catch (error) {
          const attempts = job.attempts + 1;
          const retryDelay = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
          await BackupJob.updateOne({ _id: job._id }, {
            $set: {
              attempts,
              nextAttemptAt: new Date(Date.now() + retryDelay),
              processingAt: null,
              lastError: String(error.message || error).slice(0, 1000),
            },
          });
          console.error(`Google Sheets backup failed for ${job.entityType}/${job.recordId}; retry scheduled:`, error.message || error);
          break;
        }
      }
    } catch (error) {
      console.error('Google Sheets backup worker could not access the spreadsheet; it will retry:', error.message || error);
    } finally {
      processing = false;
    }
  }

  async function enqueue(entityType, record) {
    const rawRecord = typeof record.toObject === 'function' ? record.toObject() : record;
    const recordId = String(rawRecord._id || rawRecord.id || '');
    if (!recordId) throw new Error('Cannot queue a Google Sheets backup without a MongoDB record ID.');
    const payload = JSON.parse(JSON.stringify(rawRecord));
    await BackupJob.create({ entityType, recordId, payload });
  }

  async function backfill(sources) {
    if (!spreadsheetId) return;
    const stateId = `initial-backfill:${spreadsheetId}`;
    if (await BackupState.exists({ _id: stateId })) return;

    let queuedCount = 0;
    for (const { entityType, model, filter = {} } of sources) {
      const cursor = model.find(filter).lean().cursor();
      let batch = [];
      for await (const record of cursor) {
        batch.push({
          entityType,
          recordId: String(record._id),
          payload: JSON.parse(JSON.stringify(record)),
        });
        if (batch.length === 500) {
          await BackupJob.insertMany(batch);
          queuedCount += batch.length;
          batch = [];
        }
      }
      if (batch.length) {
        await BackupJob.insertMany(batch);
        queuedCount += batch.length;
      }
    }

    await BackupState.create({ _id: stateId, completedAt: new Date() });
    console.log(`Queued ${queuedCount} existing records for Google Sheets backup.`);
  }

  function start() {
    if (!spreadsheetId) {
      console.warn('Google Sheets backup is not configured; backup jobs will be queued until GOOGLE_SHEETS_SPREADSHEET_ID is set.');
      return;
    }
    const interval = setInterval(() => { void processPendingJobs(); }, 5000);
    interval.unref();
    void processPendingJobs();
  }

  return { enqueue, backfill, start };
}
