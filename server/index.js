import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { applicationDefault, cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { exportGoogleSheetsReport, sheetsExportErrorMessage } from './googleSheetsReport.js';
import { StoreRepair, StoreRepairCategory } from './storeRepair.js';
import { CallRecord } from './callRecord.js';
import { ApplianceTechnician, HomeAppliance, deleteApplianceTechnician, saveApplianceBooking, updateApplianceTechnician } from './homeAppliance.js';
import { createNumberedRecord, updateNumberedRecord } from './serviceRecordNumbers.js';

dotenv.config({ path: new URL('.env', import.meta.url) });

const port = Number(process.env.PORT || process.env.API_PORT || 3001);
const origins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : (process.env.NODE_ENV === 'production' ? null : ['http://localhost:5173']);
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
let credential = applicationDefault();
if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  credential = cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON));
} else if (serviceAccountPath) {
  const resolvedPath = resolve(process.cwd(), serviceAccountPath);
  if (!existsSync(resolvedPath)) {
    throw new Error(`Firebase service account file was not found: ${resolvedPath}`);
  }
  credential = cert(JSON.parse(readFileSync(resolvedPath, 'utf8')));
}
const firebaseApp = getApps().length
  ? getApp()
  : initializeApp({
      credential,
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
const firebaseAuth = getAuth(firebaseApp);
const jwtSecret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production'
  ? ''
  : randomBytes(48).toString('hex'));
if (!jwtSecret) throw new Error('JWT_SECRET is required in production.');
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '12h';
const jwtIssuer = 'service-centre-api';
const jwtAudience = 'service-centre-client';
const sessionCookieName = 'service_centre_session';

const recordSchema = new mongoose.Schema({
  recordType: { type: String, enum: ['jobCard', 'gatePass'], default: 'jobCard' },
  gatePassNumber: { type: String, default: '', trim: true, required() { return this.recordType === 'gatePass'; } },
  jobCard: { type: String, default: '', trim: true, required() { return this.recordType !== 'gatePass'; } },
  itemType: { type: String, default: 'Uncategorized', trim: true, maxlength: 80 },
  dateReceivedNA: { type: Boolean, default: false },
  date: {
    type: String,
    default: '',
    required() { return this.recordType !== 'gatePass' && !this.dateReceivedNA; },
    validate: {
      validator(value) {
        return this.dateReceivedNA ? !value : !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
      },
      message: 'Date must use YYYY-MM-DD format unless marked N/A.',
    },
  },
  model: { type: String, required: true, trim: true },
  serial: { type: String, default: '', trim: true, required() { return this.recordType === 'gatePass'; } },
  collectionDate: {
    type: String,
    default: '',
    required() { return this.recordType === 'gatePass'; },
    validate: { validator: (value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), message: 'Collection date must use YYYY-MM-DD format.' },
  },
  destination: { type: String, default: '', trim: true, required() { return this.recordType === 'gatePass'; } },
  clientName: { type: String, default: '', trim: true, required() { return this.recordType === 'gatePass'; } },
  customerName: { type: String, default: '', trim: true, maxlength: 120 },
  issue: { type: String, default: '', trim: true, required() { return this.recordType !== 'gatePass'; } },
  status: {
    type: String,
    enum: ['Pending', 'Ready', 'Waiting-Spare', 'Collected', 'Replaced with new'],
    default() { return this.recordType === 'gatePass' ? undefined : 'Pending'; },
    required() { return this.recordType !== 'gatePass'; },
  },
  replacementModel: { type: String, default: '', trim: true, required() { return this.recordType !== 'gatePass' && this.status === 'Replaced with new'; } },
  readyCategory: { type: String, enum: ['', 'Pending Collection', 'Collected'], default: '' },
  contact: { type: String, default: '', trim: true, required() { return this.recordType !== 'gatePass'; } },
  technician: { type: String, default: '', trim: true },
  remarks: { type: String, default: '', trim: true },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

const ServiceRecord = mongoose.model('ServiceRecord', recordSchema);
const recordNumberLockSchema = new mongoose.Schema({
  _id: String,
  revision: { type: Number, default: 0 },
}, { versionKey: false });
const RecordNumberLock = mongoose.model('RecordNumberLock', recordNumberLockSchema);

const itemTypeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  normalizedName: { type: String, required: true, trim: true, lowercase: true, unique: true },
}, { timestamps: true, versionKey: false });

const ItemType = mongoose.model('ItemType', itemTypeSchema);

const pettyCashEditSchema = new mongoose.Schema({
  initialAmount: { type: Number, required: true },
  finalAmount: { type: Number, required: true },
  editedBy: { type: String, required: true, trim: true },
  editedAt: { type: Date, required: true, default: Date.now },
}, { _id: false });

const pettyCashSchema = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  time: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  whereUsed: { type: String, required: true, trim: true },
  amount: { type: Number, required: true, min: 0.01 },
  editHistory: { type: [pettyCashEditSchema], default: [] },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

const PettyCashEntry = mongoose.model('PettyCashEntry', pettyCashSchema);

const pettyCashFundLoadSchema = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  time: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  amount: { type: Number, required: true, min: 0.01 },
  editHistory: { type: [pettyCashEditSchema], default: [] },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

const PettyCashFundLoad = mongoose.model('PettyCashFundLoad', pettyCashFundLoadSchema);

const acSurveySchema = new mongoose.Schema({
  clientName: { type: String, required: true, trim: true, maxlength: 120 },
  clientContact: { type: String, required: true, trim: true, maxlength: 40 },
  clientEmail: { type: String, default: '', trim: true, lowercase: true, maxlength: 160 },
  siteLocation: { type: String, required: true, trim: true, maxlength: 300 },
  surveyDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  surveyTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  visitDate: { type: String, default: '', match: /^$|^\d{4}-\d{2}-\d{2}$/ },
  visitTime: { type: String, default: '', match: /^$|^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  acType: { type: String, enum: ['Split', 'Cassette', 'Ducted', 'VRF', 'Window', 'Portable', 'Other'], default: 'Split' },
  capacity: { type: String, default: '', trim: true, maxlength: 80 },
  units: { type: Number, default: 1, min: 1 },
  surveyNotes: { type: String, default: '', trim: true, maxlength: 1000 },
  requirements: { type: String, default: '', trim: true, maxlength: 1000 },
  status: { type: String, enum: ['Pending Survey', 'Survey Done', 'Visit Scheduled', 'Completed', 'Cancelled'], default: 'Pending Survey' },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

const AcSurvey = mongoose.model('AcSurvey', acSurveySchema);

const receiveNoteSchema = new mongoose.Schema({
  location: { type: String, trim: true, default: '' },
  fromWhere: { type: String, required: true, trim: true, default: '' },
  toWhere: { type: String, required: true, trim: true, default: '' },
  deliveryDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  item: { type: String, trim: true, default: '' },
  model: { type: String, trim: true, default: '' },
  serial: { type: String, trim: true, default: '' },
  items: [{
    type: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
    serial: { type: String, required: true, trim: true },
  }],
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

receiveNoteSchema.pre('validate', function normalizeDeliveryItems() {
  if ((!Array.isArray(this.items) || this.items.length === 0) && this.item && this.model && this.serial) {
    this.items = [{ type: this.item, model: this.model, serial: this.serial }];
  }
  if (!this.fromWhere && this.location) this.fromWhere = this.location;
  if (!this.toWhere && this.location) this.toWhere = this.location;
});

const ReceiveNote = mongoose.model('ReceiveNote', receiveNoteSchema);

const deliveryLocationSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  normalizedName: { type: String, required: true, trim: true, unique: true, index: true },
}, { timestamps: true, versionKey: false });

const DeliveryLocation = mongoose.model('DeliveryLocation', deliveryLocationSchema);

const invoiceLineSchema = new mongoose.Schema({
  model: { type: String, trim: true, maxlength: 120, default: '' },
  description: { type: String, required: true, trim: true, maxlength: 240 },
  quantity: { type: Number, required: true, min: 0.01 },
  unitPrice: { type: Number, required: true, min: 0 },
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  department: { type: String, enum: ['General', 'AC'], default: 'General' },
  invoiceNumber: { type: String, required: true, unique: true, trim: true },
  paymentStatus: { type: String, enum: ['Pending Payment', 'Already Paid'], default: 'Pending Payment' },
  invoiceDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  dueDate: { type: String, default: '', match: /^$|^\d{4}-\d{2}-\d{2}$/ },
  clientName: { type: String, required: true, trim: true, maxlength: 120 },
  clientContact: { type: String, required: true, trim: true, maxlength: 40 },
  clientEmail: { type: String, default: '', trim: true, lowercase: true, maxlength: 160 },
  billingAddress: { type: String, required: true, trim: true, maxlength: 300 },
  paymentTerms: { type: String, required: true, trim: true, maxlength: 200 },
  bankName: { type: String, default: '', trim: true, maxlength: 100 },
  payBillNumber: { type: String, default: '', trim: true, maxlength: 40 },
  accountNumber: { type: String, default: '', trim: true, maxlength: 80 },
  currency: { type: String, enum: ['KES'], default: 'KES', required: true },
  taxRate: { type: Number, required: true, min: 0, max: 100, default: 0 },
  lineItems: {
    type: [invoiceLineSchema],
    required: true,
    validate: { validator: (items) => items.length > 0, message: 'At least one invoice item is required.' },
  },
  subtotal: { type: Number, required: true, min: 0, default: 0 },
  taxAmount: { type: Number, required: true, min: 0, default: 0 },
  total: { type: Number, required: true, min: 0, default: 0 },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

invoiceSchema.pre('validate', function calculateInvoiceTotals() {
  if (this.isNew && !this.invoiceNumber && this.invoiceDate) {
    this.invoiceNumber = `INV-${this.invoiceDate.replaceAll('-', '')}-${this._id.toString().toUpperCase()}`;
  }
  const subtotalCents = this.lineItems.reduce(
    (sum, line) => sum + Math.round(line.quantity * line.unitPrice * 100),
    0,
  );
  const taxCents = Math.round(subtotalCents * this.taxRate / 100);
  this.subtotal = subtotalCents / 100;
  this.taxAmount = taxCents / 100;
  this.total = (subtotalCents + taxCents) / 100;
});

const Invoice = mongoose.model('Invoice', invoiceSchema);
const app = express();
const httpServer = createServer(app);
const corsOrigin = (origin, callback) => {
  if (!origin || !origins || origins.includes(origin)) {
    callback(null, true);
  } else {
    callback(new Error('Origin is not allowed by CORS.'));
  }
};
const io = new Server(httpServer, { cors: { origin: corsOrigin, methods: ['GET', 'POST', 'PUT', 'DELETE'], credentials: true } });
const pettyCashDeleteChallenges = new Map();
const pettyCashDeleteChallengeTtl = 5 * 60 * 1000;

app.use(cors({ origin: corsOrigin, credentials: true }));
app.use('/api/reports/google-sheets', express.json({ limit: '5mb' }));
app.use(express.json({ limit: '32kb' }));
app.use(cookieParser());
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/auth/session', async (req, res) => {
  const match = req.headers.authorization?.match(/^Bearer (.+)$/);
  if (!match) return res.status(401).json({ error: 'Firebase authentication required.' });
  try {
    const firebaseUser = await firebaseAuth.verifyIdToken(match[1]);
    const token = jwt.sign({
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      name: firebaseUser.name || firebaseUser.email?.split('@')[0] || '',
      auth_time: firebaseUser.auth_time,
    }, jwtSecret, {
      subject: firebaseUser.uid,
      issuer: jwtIssuer,
      audience: jwtAudience,
      expiresIn: jwtExpiresIn,
    });
    res.cookie(sessionCookieName, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 12 * 60 * 60 * 1000,
      path: '/',
    });
    res.json({ token, expiresIn: jwtExpiresIn });
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase token.' });
  }
});

app.post('/auth/logout', (_req, res) => {
  res.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/',
  });
  res.status(204).end();
});

app.use('/api', async (req, res, next) => {
  const match = req.headers.authorization?.match(/^Bearer (.+)$/);
  const candidates = [
    match?.[1],
    req.cookies?.[sessionCookieName],
  ].filter(Boolean);
  if (!candidates.length) return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
  try {
    for (const candidate of candidates) {
      try {
        req.user = jwt.verify(candidate, jwtSecret, { issuer: jwtIssuer, audience: jwtAudience });
        return next();
      } catch {}
    }
    req.user = await firebaseAuth.verifyIdToken(candidates[0]);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.', code: 'AUTHENTICATION_REQUIRED' });
  }
});

io.use(async (socket, next) => {
  try {
    const cookieHeader = socket.handshake.headers.cookie || '';
    const cookieMatch = cookieHeader.match(new RegExp(`(?:^|;\\s*)${sessionCookieName}=([^;]+)`));
    const token = socket.handshake.auth?.token || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : null);
    if (!token) throw new Error('Authentication required.');
    try {
      socket.data.user = jwt.verify(token, jwtSecret, { issuer: jwtIssuer, audience: jwtAudience });
    } catch {
      socket.data.user = await firebaseAuth.verifyIdToken(token);
    }
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function serialize(record) {
  return {
    id: record.id,
    recordType: record.recordType,
    gatePassNumber: record.gatePassNumber,
    jobCard: record.jobCard,
    itemType: record.itemType || 'Uncategorized',
    date: record.date,
    dateReceivedNA: record.dateReceivedNA,
    model: record.model,
    replacementModel: record.replacementModel,
    serial: record.serial,
    collectionDate: record.collectionDate,
    destination: record.destination,
    clientName: record.clientName,
    issue: record.issue,
    status: record.status,
    readyCategory: record.readyCategory,
    contact: record.contact,
    technician: record.technician,
    customerName: record.customerName,
    remarks: record.remarks,
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function allowDuplicateNumber(body) {
  if (body.allowDuplicateNumber !== undefined && typeof body.allowDuplicateNumber !== 'boolean') {
    throw Object.assign(new Error('Allow duplicate number must be true or false.'), { statusCode: 400 });
  }
  return body.allowDuplicateNumber === true;
}

function requestFields(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const error = new Error('Request body must be a JSON object.');
    error.statusCode = 400;
    throw error;
  }
  return Object.fromEntries(fields.filter((field) => Object.hasOwn(body, field)).map((field) => [field, body[field]]));
}

function usernameFor(user) {
  const username = user.name || user.email?.split('@')[0] || user.uid;
  return String(username || '').trim().slice(0, 80);
}

function exactMatchPattern(value) {
  const characters = [...value.trim().replace(/\s+/g, '')];
  const flexibleWhitespace = characters.map((character) => character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  return new RegExp(`^\\s*${flexibleWhitespace}\\s*$`, 'i');
}

async function markMatchingJobCardsCollected(gatePass, actor) {
  const model = gatePass.model?.trim();
  const serial = gatePass.serial?.trim();
  if (!model || !serial) return [];

  const matchingJobCards = await ServiceRecord.find({
    recordType: { $ne: 'gatePass' },
    model: { $regex: exactMatchPattern(model) },
    serial: { $regex: exactMatchPattern(serial) },
  });
  for (const jobCard of matchingJobCards) {
    jobCard.status = 'Collected';
    jobCard.readyCategory = '';
    jobCard.replacementModel = '';
    jobCard.updatedBy = usernameFor(actor);
    await jobCard.save();
  }
  return matchingJobCards.map(serialize);
}

app.post('/api/reports/google-sheets', route(async (req, res) => {
  try {
    res.json(await exportGoogleSheetsReport(req.body));
  } catch (error) {
    if (['INVALID_REPORT', 'SHEETS_NOT_CONFIGURED', 'SHEETS_CREDENTIALS_MISSING', 'SHEETS_CREDENTIALS_INVALID'].includes(error.code)) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('Google Sheets report export failed:', error);
    res.status(502).json({ error: sheetsExportErrorMessage(error) });
  }
}));

app.get('/api/records', route(async (_req, res) => {
  const records = await ServiceRecord.find().sort({ createdAt: -1 }).lean();
  res.json(records.map(({ _id, ...record }) => ({ ...record, recordType: record.recordType || 'jobCard', itemType: record.itemType || 'Uncategorized', id: _id.toString() })));
}));

app.get('/api/item-types', route(async (_req, res) => {
  const [storedTypes, recordTypes, applianceTypes] = await Promise.all([
    ItemType.find().sort({ name: 1 }).select('name').lean(),
    ServiceRecord.distinct('itemType'),
    HomeAppliance.distinct('item'),
  ]);
  const typesByName = new Map();
  for (const value of [...storedTypes.map(({ name }) => name), ...recordTypes, ...applianceTypes]) {
    const name = typeof value === 'string' ? value.trim() : '';
    const normalizedName = name.toLowerCase();
    if (name && normalizedName !== 'uncategorized' && !typesByName.has(normalizedName)) {
      typesByName.set(normalizedName, name);
    }
  }
  res.json([...typesByName.values()].sort((first, second) => first.localeCompare(second)));
}));

app.post('/api/item-types', route(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Item type is required.' });
  if (name.length > 80) return res.status(400).json({ error: 'Item type must be 80 characters or fewer.' });
  const normalizedName = name.toLowerCase();
  const existingType = await ItemType.findOne({ normalizedName });
  if (existingType) return res.json({ name: existingType.name });
  const [recordTypes, applianceTypes] = await Promise.all([
    ServiceRecord.distinct('itemType'),
    HomeAppliance.distinct('item'),
  ]);
  const existingTypeName = [...recordTypes, ...applianceTypes]
    .find((type) => typeof type === 'string' && type.trim().toLowerCase() === normalizedName);
  if (existingTypeName) return res.json({ name: existingTypeName.trim() });

  let itemType;
  try {
    itemType = await ItemType.create({ name, normalizedName });
  } catch (error) {
    if (error.code !== 11000) throw error;
    itemType = await ItemType.findOne({ normalizedName });
    if (!itemType) throw error;
  }
  io.emit('item-types:changed');
  res.status(201).json({ name: itemType.name });
}));

app.delete('/api/item-types/:name', route(async (req, res) => {
  const name = typeof req.params.name === 'string' ? req.params.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Item type is required.' });
  const pattern = exactMatchPattern(name);
  const [serviceRecord, appliance, receiveNote] = await Promise.all([
    ServiceRecord.exists({ itemType: { $regex: pattern } }),
    HomeAppliance.exists({ item: { $regex: pattern } }),
    ReceiveNote.exists({ $or: [{ item: { $regex: pattern } }, { 'items.type': { $regex: pattern } }] }),
  ]);
  if (serviceRecord || appliance || receiveNote) {
    return res.status(409).json({ error: 'This item type is used by existing records and cannot be deleted.' });
  }
  const deletedType = await ItemType.findOneAndDelete({ normalizedName: name.toLowerCase() });
  if (!deletedType) return res.status(404).json({ error: 'Item type not found.' });
  io.emit('item-types:changed');
  res.status(204).end();
}));

app.post('/api/records', route(async (req, res) => {
  const actor = usernameFor(req.user);
  const fields = requestFields(req.body, ['recordType', 'gatePassNumber', 'jobCard', 'itemType', 'date', 'dateReceivedNA', 'model', 'replacementModel', 'serial', 'collectionDate', 'destination', 'clientName', 'customerName', 'issue', 'status', 'readyCategory', 'contact', 'technician', 'remarks']);
  const allowDuplicate = allowDuplicateNumber(req.body);
  const record = await createNumberedRecord(mongoose, ServiceRecord, RecordNumberLock, fields, actor, allowDuplicate);
  const collectedJobCards = record.recordType === 'gatePass' ? await markMatchingJobCardsCollected(record, req.user) : [];
  io.emit('records:changed');
  res.status(201).json({ ...serialize(record), collectedJobCards });
}));

app.put('/api/records/:id', route(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record ID.' });
  const changes = requestFields(req.body, ['recordType', 'gatePassNumber', 'jobCard', 'itemType', 'date', 'dateReceivedNA', 'model', 'replacementModel', 'serial', 'collectionDate', 'destination', 'clientName', 'customerName', 'issue', 'status', 'readyCategory', 'contact', 'technician', 'remarks']);
  const allowDuplicate = allowDuplicateNumber(req.body);
  const saved = await updateNumberedRecord(mongoose, ServiceRecord, RecordNumberLock, req.params.id, changes, usernameFor(req.user), allowDuplicate);
  const collectedJobCards = saved.recordType === 'gatePass' ? await markMatchingJobCardsCollected(saved, req.user) : [];
  io.emit('records:changed');
  res.json({ ...serialize(saved), collectedJobCards });
}));

app.delete('/api/records/:id', route(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record ID.' });
  const record = await ServiceRecord.findByIdAndDelete(req.params.id);
  if (!record) return res.status(404).json({ error: 'Record not found.' });
  io.emit('records:changed');
  res.status(204).end();
}));

function registerCrudRoutes(path, Model, fields, eventName, resourceName, { createResource, updateResource, deleteGuard }) {
  const serializeResource = (resource) => {
    const { _id, ...data } = typeof resource.toObject === 'function' ? resource.toObject() : resource;
    return { ...data, id: _id.toString() };
  };

  app.get(path, route(async (_req, res) => {
    const resources = await Model.find().sort({ createdAt: -1 }).lean();
    res.json(resources.map(serializeResource));
  }));

  app.post(path, route(async (req, res) => {
    const actor = usernameFor(req.user);
    const data = {
      ...requestFields(req.body, fields),
      createdBy: actor,
      updatedBy: actor,
    };
    const resource = createResource ? await createResource(data, req.user) : await Model.create(data);
    io.emit(eventName);
    res.status(201).json(serializeResource(resource));
  }));

  app.put(`${path}/:id`, route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: `Invalid ${resourceName} ID.` });
    const changes = requestFields(req.body, fields);
    changes.updatedBy = usernameFor(req.user);
    const resource = updateResource
      ? await updateResource(req.params.id, changes, req.user)
      : await Model.findByIdAndUpdate(req.params.id, changes, { returnDocument: 'after', runValidators: true });
    if (!resource) return res.status(404).json({ error: `${resourceName} not found.` });
    io.emit(eventName);
    res.json(serializeResource(resource));
  }));

  app.delete(`${path}/:id`, route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: `Invalid ${resourceName} ID.` });
    if (deleteGuard) await deleteGuard(req);
    const resource = await Model.findByIdAndDelete(req.params.id);
    if (!resource) return res.status(404).json({ error: `${resourceName} not found.` });
    io.emit(eventName);
    res.status(204).end();
  }));
}

function registerPettyCashDeleteProtection(path, Model) {
  app.post(`${path}/:id/delete-challenge`, route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid petty cash record ID.' });
    if (!(await Model.exists({ _id: req.params.id }))) return res.status(404).json({ error: 'Petty cash record not found.' });

    const now = Date.now();
    for (const [challengeId, challenge] of pettyCashDeleteChallenges) {
      if (challenge.expiresAt <= now || (
        challenge.userId === req.user.uid
        && challenge.recordId === req.params.id
        && challenge.path === path
      )) pettyCashDeleteChallenges.delete(challengeId);
    }
    if (pettyCashDeleteChallenges.size >= 1000) {
      return res.status(503).json({ error: 'Too many pending petty cash deletions. Try again shortly.' });
    }

    const challengeId = randomBytes(32).toString('hex');
    pettyCashDeleteChallenges.set(challengeId, {
      userId: req.user.uid,
      recordId: req.params.id,
      path,
      issuedAt: now,
      expiresAt: now + pettyCashDeleteChallengeTtl,
    });
    res.json({ challengeId });
  }));

  return async (req) => {
    const challengeId = req.get('x-petty-cash-delete-challenge');
    const challenge = pettyCashDeleteChallenges.get(challengeId);
    const reject = (message) => {
      throw Object.assign(new Error(message), { statusCode: 403 });
    };
    if (!challenge || challenge.expiresAt <= Date.now()) {
      pettyCashDeleteChallenges.delete(challengeId);
      reject('A fresh password confirmation is required to delete petty cash records.');
    }
    if (challenge.userId !== req.user.uid || challenge.recordId !== req.params.id || challenge.path !== path) {
      reject('The deletion verification does not match this petty cash record.');
    }
    const authTime = Number(req.user.auth_time);
    // Firebase auth_time has whole-second precision, so same-second reauthentication is valid.
    if (!Number.isFinite(authTime) || authTime < Math.floor(challenge.issuedAt / 1000)) {
      reject('Confirm your password again before deleting this petty cash record.');
    }
    pettyCashDeleteChallenges.delete(challengeId);
  };
}

function auditPettyCashEdits(Model) {
  return async (id, changes, user) => {
    const resource = await Model.findById(id);
    if (!resource) return null;
    const editedBy = usernameFor(user);
    if (!editedBy) throw Object.assign(new Error('Authenticated editor identity is missing.'), { statusCode: 401 });
    const initialAmount = Number(resource.amount);
    const finalAmount = Object.hasOwn(changes, 'amount') ? Number(changes.amount) : initialAmount;
    resource.set(changes);
    resource.updatedBy = editedBy;
    resource.editHistory.push({
      initialAmount,
      finalAmount,
      editedBy,
      editedAt: new Date(),
    });
    return resource.save();
  };
}

const pettyCashEntryDeleteGuard = registerPettyCashDeleteProtection('/api/petty-cash', PettyCashEntry);
const pettyCashFundLoadDeleteGuard = registerPettyCashDeleteProtection('/api/petty-cash/loads', PettyCashFundLoad);
registerCrudRoutes('/api/petty-cash', PettyCashEntry, ['date', 'time', 'whereUsed', 'amount'], 'petty-cash:changed', 'Petty cash entry', {
  updateResource: auditPettyCashEdits(PettyCashEntry),
  deleteGuard: pettyCashEntryDeleteGuard,
});
registerCrudRoutes('/api/petty-cash/loads', PettyCashFundLoad, ['date', 'time', 'amount'], 'petty-cash:changed', 'Petty cash fund load', {
  updateResource: auditPettyCashEdits(PettyCashFundLoad),
  deleteGuard: pettyCashFundLoadDeleteGuard,
});
app.get('/api/appliance-technicians', route(async (_req, res) => {
  const technicians = await ApplianceTechnician.find().sort({ name: 1 }).lean();
  res.json(technicians.map(({ _id, ...technician }) => ({ ...technician, id: _id.toString() })));
}));
app.post('/api/appliance-technicians', route(async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const contact = typeof req.body.contact === 'string' ? req.body.contact.trim() : '';
  if (!name) return res.status(400).json({ error: 'Technician name is required.' });
  if (req.body.specialization != null && typeof req.body.specialization !== 'string') return res.status(400).json({ error: 'Specialization must be text.' });
  const specialization = (req.body.specialization || '').trim();
  let technician;
  try {
    technician = await ApplianceTechnician.create({ name, normalizedName: name.toLowerCase(), contact, specialization });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'A technician with this name already exists.' });
    throw error;
  }
  io.emit('appliance-technicians:changed');
  const { _id, ...data } = technician.toObject();
  res.status(201).json({ ...data, id: _id.toString() });
}));
app.put('/api/appliance-technicians/:id', route(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid technician ID.' });
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const contact = typeof req.body.contact === 'string' ? req.body.contact.trim() : '';
  if (!name) return res.status(400).json({ error: 'Technician name is required.' });
  if (req.body.specialization != null && typeof req.body.specialization !== 'string') return res.status(400).json({ error: 'Specialization must be text.' });
  const specialization = (req.body.specialization || '').trim();
  let result;
  try {
    result = await updateApplianceTechnician(mongoose, ApplianceTechnician, HomeAppliance, req.params.id, { name, contact, specialization });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'A technician with this name already exists.' });
    throw error;
  }
  if (!result) return res.status(404).json({ error: 'Technician not found.' });
  io.emit('appliance-technicians:changed');
  io.emit('appliances:changed');
  const { _id, ...data } = result.technician.toObject();
  res.json({ ...data, id: _id.toString(), previousName: result.previousName });
}));
app.delete('/api/appliance-technicians/:id', route(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid technician ID.' });
  if (typeof req.body?.name !== 'string' || !req.body.name.trim()) return res.status(400).json({ error: 'Technician name is required.' });
  const result = await deleteApplianceTechnician(mongoose, ApplianceTechnician, HomeAppliance, req.params.id, req.body.name, req.body.reassignments, usernameFor(req.user));
  if (!result) return res.status(404).json({ error: 'Technician not found.' });
  io.emit('appliance-technicians:changed');
  io.emit('appliances:changed');
  res.json(result);
}));
app.put('/api/appliances/:id/assign', route(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid home appliance entry ID.' });
  if (typeof req.body?.technician !== 'string' || !req.body.technician.trim() || typeof req.body.workDate !== 'string' || !req.body.workDate) {
    return res.status(400).json({ error: 'A technician and work date are required.' });
  }
  const record = await saveApplianceBooking(mongoose, ApplianceTechnician, HomeAppliance, {
    technician: req.body.technician.trim(), workDate: req.body.workDate, status: 'In progress', updatedBy: usernameFor(req.user),
  }, req.params.id, { requireUnassigned: true });
  if (!record) return res.status(404).json({ error: 'Home appliance entry not found.' });
  io.emit('appliances:changed');
  const { _id, ...data } = record.toObject();
  res.json({ ...data, id: _id.toString() });
}));
app.put('/api/appliances/:id/status', route(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid home appliance entry ID.' });
  if (!['Booked', 'In progress', 'Job completed'].includes(req.body?.status)) {
    return res.status(400).json({ error: 'Invalid ongoing job status.' });
  }
  const record = await saveApplianceBooking(mongoose, ApplianceTechnician, HomeAppliance, {
    status: req.body.status, updatedBy: usernameFor(req.user),
  }, req.params.id, { requireOngoing: true });
  if (!record) return res.status(404).json({ error: 'Home appliance entry not found.' });
  io.emit('appliances:changed');
  const { _id, ...data } = record.toObject();
  res.json({ ...data, id: _id.toString() });
}));
registerCrudRoutes('/api/appliances', HomeAppliance, ['date', 'item', 'model', 'name', 'contact', 'location', 'issue', 'status', 'technician', 'workDate', 'purchaseDate'], 'appliances:changed', 'Home appliance', {
  createResource: data => saveApplianceBooking(mongoose, ApplianceTechnician, HomeAppliance, data),
  updateResource: (id, changes) => saveApplianceBooking(mongoose, ApplianceTechnician, HomeAppliance, changes, id),
});
registerCrudRoutes('/api/calls', CallRecord, ['callerName', 'contact', 'recordedDate', 'recordedTime', 'hasItem', 'itemType', 'model', 'issue', 'status'], 'calls:changed', 'Call', {});
registerCrudRoutes('/api/ac-surveys', AcSurvey, ['clientName', 'clientContact', 'clientEmail', 'siteLocation', 'surveyDate', 'surveyTime', 'visitDate', 'visitTime', 'acType', 'capacity', 'units', 'surveyNotes', 'requirements', 'status'], 'ac-surveys:changed', 'AC survey', {});
registerCrudRoutes('/api/receive-notes', ReceiveNote, ['location', 'fromWhere', 'toWhere', 'deliveryDate', 'item', 'model', 'serial', 'items'], 'receive-notes:changed', 'Delivery note', {});
app.get('/api/delivery-locations', route(async (_req, res) => {
  const [stored, usedFrom, usedTo, usedLegacy] = await Promise.all([
    DeliveryLocation.find().sort({ name: 1 }).select('name').lean(),
    ReceiveNote.distinct('fromWhere'),
    ReceiveNote.distinct('toWhere'),
    ReceiveNote.distinct('location'),
  ]);
  const locations = new Map();
  for (const value of [...stored.map(({ name }) => name), ...usedFrom, ...usedTo, ...usedLegacy]) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (name && !locations.has(name.toLowerCase())) locations.set(name.toLowerCase(), name);
  }
  res.json([...locations.values()].sort((a, b) => a.localeCompare(b)));
}));

app.post('/api/delivery-locations', route(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Location is required.' });
  if (name.length > 160) return res.status(400).json({ error: 'Location must be 160 characters or fewer.' });
  const normalizedName = name.toLowerCase();
  const existing = await DeliveryLocation.findOne({ normalizedName });
  if (existing) return res.json({ name: existing.name });
  let location;
  try {
    location = await DeliveryLocation.create({ name, normalizedName });
  } catch (error) {
    if (error.code !== 11000) throw error;
    location = await DeliveryLocation.findOne({ normalizedName });
    if (!location) throw error;
  }
  io.emit('delivery-locations:changed');
  res.status(201).json({ name: location.name });
}));

app.delete('/api/delivery-locations/:name', route(async (req, res) => {
  const name = typeof req.params.name === 'string' ? req.params.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Location is required.' });
  const pattern = exactMatchPattern(name);
  if (await ReceiveNote.exists({
    $or: [
      { fromWhere: { $regex: pattern } },
      { toWhere: { $regex: pattern } },
      { location: { $regex: pattern } },
    ],
  })) {
    return res.status(409).json({ error: 'This location is used by existing delivery notes and cannot be deleted.' });
  }
  const deleted = await DeliveryLocation.findOneAndDelete({ normalizedName: name.toLowerCase() });
  if (!deleted) return res.status(404).json({ error: 'Location not found.' });
  io.emit('delivery-locations:changed');
  res.status(204).end();
}));
app.get('/api/store-repair-categories', route(async (_req, res) => {
  const [stored, used] = await Promise.all([
    StoreRepairCategory.find().select('name').lean(),
    StoreRepair.distinct('category'),
  ]);
  const byName = new Map();
  for (const value of [...stored.map(({ name }) => name), ...used]) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (name && !byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), name);
  }
  res.json([...byName.values()].sort((a, b) => a.localeCompare(b)));
}));

app.post('/api/store-repair-categories', route(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Category is required.' });
  if (name.length > 80) return res.status(400).json({ error: 'Category must be 80 characters or fewer.' });
  const normalizedName = name.toLowerCase();
  const existing = await StoreRepairCategory.findOne({ normalizedName });
  if (existing) return res.json({ name: existing.name });
  let category;
  try {
    category = await StoreRepairCategory.create({ name, normalizedName });
  } catch (error) {
    if (error.code !== 11000) throw error;
    category = await StoreRepairCategory.findOne({ normalizedName });
    if (!category) throw error;
  }
  io.emit('store-repair-categories:changed');
  res.status(201).json({ name: category.name });
}));

app.delete('/api/store-repair-categories/:name', route(async (req, res) => {
  const name = typeof req.params.name === 'string' ? req.params.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Category is required.' });
  if (await StoreRepair.exists({ category: { $regex: exactMatchPattern(name) } })) {
    return res.status(409).json({ error: 'This category is used by existing items and cannot be deleted.' });
  }
  const deleted = await StoreRepairCategory.findOneAndDelete({ normalizedName: name.toLowerCase() });
  if (!deleted) return res.status(404).json({ error: 'Category not found.' });
  io.emit('store-repair-categories:changed');
  res.status(204).end();
}));

registerCrudRoutes('/api/store-repairs', StoreRepair, ['store', 'jobCardOrCustomer', 'contact', 'category', 'model', 'serial', 'status', 'issue', 'packaging', 'boxType'], 'store-repairs:changed', 'Store repair item', {
  updateResource: async (id, changes) => {
    const item = await StoreRepair.findById(id);
    if (!item) return null;
    item.set(changes);
    return item.save();
  },
});
registerCrudRoutes('/api/invoices', Invoice, ['department', 'paymentStatus', 'invoiceDate', 'dueDate', 'clientName', 'clientContact', 'clientEmail', 'billingAddress', 'paymentTerms', 'bankName', 'payBillNumber', 'accountNumber', 'currency', 'taxRate', 'lineItems'], 'invoices:changed', 'Invoice', {
  updateResource: async (id, changes, user) => {
    const invoice = await Invoice.findById(id);
    if (!invoice) return null;
    if (invoice.paymentStatus === 'Already Paid' && changes.paymentStatus === 'Pending Payment') {
      throw Object.assign(new Error('A paid invoice cannot be changed back to pending payment.'), { statusCode: 409 });
    }
    invoice.set(changes);
    invoice.updatedBy = usernameFor(user);
    return invoice.save();
  },
});

const clientDist = resolve(process.cwd(), 'client', 'dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist, {
    index: 'index.html',
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.use((req, res, next) => {
    if (req.method === 'GET'
      && !req.path.startsWith('/api/')
      && req.path !== '/health'
      && req.accepts('html')) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(resolve(clientDist, 'index.html'));
    }
    return next();
  });
}

app.use((error, _req, res, _next) => {
  console.error(error);
  const status = error instanceof mongoose.Error.ValidationError ? 400 : error.statusCode || 500;
  const message = status >= 400 && status < 500 ? error.message : 'Internal server error.';
  res.status(status).json({ error: message });
});

async function start() {
  if (!process.env.MONGODB_URI || !process.env.FIREBASE_PROJECT_ID) {
    throw new Error('MONGODB_URI and FIREBASE_PROJECT_ID are required.');
  }
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || 10000),
  });
  await ApplianceTechnician.init();
  const topology = await mongoose.connection.db.admin().command({ hello: 1 });
  if ((!topology.setName && topology.msg !== 'isdbgrid') || !topology.logicalSessionTimeoutMinutes) {
    throw new Error('Service record saves require a MongoDB replica set or Atlas cluster with transaction support.');
  }
  const existingCollection = await mongoose.connection.db.listCollections({ name: ServiceRecord.collection.name }, { nameOnly: true }).hasNext();
  if (existingCollection) {
    const indexes = await ServiceRecord.collection.indexes();
    if (indexes.some(index => index.name === 'unique_job_card_number')) {
      try {
        await ServiceRecord.collection.dropIndex('unique_job_card_number');
      } catch (error) {
        if (error.code !== 27) throw error;
      }
    }
  }
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
  httpServer.listen(port, () => console.log(`Service Centre API listening on port ${port}`));
}

start().catch((error) => {
  if (error?.name === 'MongooseServerSelectionError') {
    console.error('Could not start Service Centre API: MongoDB is unreachable.');
    console.error('For MongoDB Atlas, allow this machine\'s public IP in Atlas Network Access and verify the database user, password, cluster hostname, and MONGODB_URI.');
  } else {
    console.error('Could not start Service Centre API:', error.message);
  }
  process.exitCode = 1;
});
