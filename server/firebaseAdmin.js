import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applicationDefault, cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

dotenv.config({ path: new URL('.env', import.meta.url) });

const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
let credential = applicationDefault();
if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.');
  }
  if (serviceAccount.project_id && serviceAccount.project_id !== projectId) {
    throw new Error(`Firebase Admin project ${serviceAccount.project_id} does not match FIREBASE_PROJECT_ID=${projectId}.`);
  }
  credential = cert(serviceAccount);
} else if (serviceAccountPath) {
  const resolvedPath = resolve(process.cwd(), serviceAccountPath);
  if (!existsSync(resolvedPath)) throw new Error(`Firebase service account file was not found: ${resolvedPath}`);
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(readFileSync(resolvedPath, 'utf8'));
  } catch {
    throw new Error(`Firebase service account file at ${serviceAccountPath} does not contain valid JSON.`);
  }
  if (serviceAccount.project_id && serviceAccount.project_id !== projectId) {
    throw new Error(`Firebase Admin project ${serviceAccount.project_id} does not match FIREBASE_PROJECT_ID=${projectId}.`);
  }
  credential = cert(serviceAccount);
}

if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required.');

const explicitCredentialConfigured = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || serviceAccountPath);
const firebaseCredentialSource = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  ? 'service-account-json'
  : serviceAccountPath
    ? 'service-account-path'
    : 'application-default';

const app = getApps().length ? getApp() : initializeApp({ credential, projectId });
export const firebaseAuth = getAuth(app);
export const firebaseProjectId = projectId;
export const firebaseCredentialConfigured = explicitCredentialConfigured;
export const firebaseCredentialSource = firebaseCredentialSource;
