import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createAccessControl, registerAccountRoutes, requireRoles } from './access.js';

test('role access, account provisioning and role changes are enforced by the API', async (t) => {
  const accounts = new Map([
    ['admin', { uid: 'admin', email: 'admin@example.test', displayName: 'Admin', customClaims: { role: 'general-admin' } }],
    ['supervisor', { uid: 'supervisor', email: 'supervisor@example.test', customClaims: { role: 'supervisor' } }],
    ['ac', { uid: 'ac', email: 'ac@example.test', customClaims: { role: 'ac-admin' } }],
    ['old', { uid: 'old', email: 'old@example.test', customClaims: { other: true } }],
  ]);
  let failRoleAssignment = false;
  const firebase = {
    async verifyIdToken(token) {
      if (!token.startsWith('firebase:')) throw new Error('Invalid token');
      return { uid: token.slice(9), auth_time: 123 };
    },
    async getUser(uid) {
      const account = accounts.get(uid);
      if (!account) throw new Error('Account not found');
      return account;
    },
    async listUsers() { return { users: [...accounts.values()] }; },
    async createUser({ email, displayName }) {
      if ([...accounts.values()].some(account => account.email === email)) throw Object.assign(new Error('Exists'), { code: 'auth/email-already-exists' });
      const account = { uid: 'new', email, displayName };
      accounts.set(account.uid, account);
      return account;
    },
    async setCustomUserClaims(uid, claims) {
      if (failRoleAssignment) throw new Error('Claims unavailable');
      accounts.get(uid).customClaims = claims;
    },
  };
  let disconnected = false;
  const io = { sockets: { sockets: new Map([['socket', { data: { user: { uid: 'supervisor' } }, disconnect() { disconnected = true; } }]]) } };
  const app = express();
  const access = createAccessControl(firebase, 'test-secret', '1h');
  app.use(express.json(), cookieParser());
  app.post('/auth/session', access.session);
  app.use('/api', access.middleware);
  app.get('/api/me', (req, res) => res.json(req.user));
  registerAccountRoutes(app, firebase, io);
  app.use('/api', requireRoles('general-admin', 'supervisor'));
  app.get('/api/records', (_req, res) => res.json([]));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, token, options = {}) => fetch(base + path, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const login = async uid => request('/auth/session', `firebase:${uid}`, { method: 'POST' });

  const invalidLogin = await request('/auth/session', 'invalid-token', { method: 'POST' });
  assert.equal(invalidLogin.status, 401);
  assert.equal((await invalidLogin.json()).code, 'FIREBASE_AUTHENTICATION_FAILED');
  assert.equal((await login('old')).status, 403);
  const adminToken = (await (await login('admin')).json()).token;
  const supervisorToken = (await (await login('supervisor')).json()).token;
  const acToken = (await (await login('ac')).json()).token;
  assert.equal((await request('/api/me', acToken)).status, 200);
  assert.equal((await request('/api/records', acToken)).status, 403);
  assert.equal((await request('/api/records', supervisorToken)).status, 200);
  assert.equal((await request('/api/users', supervisorToken)).status, 403);
  assert.equal((await request('/api/users', 'firebase:ac', { method: 'POST', body: { name: 'X', email: 'x@example.test', role: 'general-admin' } })).status, 403);
  assert.equal((await request('/api/users', adminToken, { method: 'POST', body: { name: 'X', email: 'x@example.test', role: 'invalid' } })).status, 400);
  const created = await request('/api/users', adminToken, { method: 'POST', body: { name: ' New User ', email: 'new@example.test', role: 'ac-admin' } });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).role, 'ac-admin');
  assert.equal(accounts.get('new').displayName, 'New User');
  assert.equal(accounts.get('new').customClaims.role, 'ac-admin');
  assert.equal((await request('/api/users', adminToken, { method: 'POST', body: { name: 'Duplicate', email: 'old@example.test', role: 'general-admin' } })).status, 409);
  failRoleAssignment = true;
  const partiallyCreated = await request('/api/users', adminToken, { method: 'POST', body: { name: 'Failed Role', email: 'failed@example.test', role: 'general-admin' } });
  assert.equal(partiallyCreated.status, 500);
  assert.match((await partiallyCreated.json()).error, /Account was created, but its role could not be assigned/);
  assert.equal((await login('new')).status, 403);
  failRoleAssignment = false;
  assert.equal((await request('/api/users/admin/role', adminToken, { method: 'PUT', body: { role: 'supervisor' } })).status, 400);
  assert.equal((await request('/api/users/old/role', adminToken, { method: 'PUT', body: { role: 'supervisor' } })).status, 200);
  assert.deepEqual(accounts.get('old').customClaims, { other: true, role: 'supervisor' });
  assert.equal((await login('old')).status, 200);
  assert.equal((await request('/api/users/supervisor/role', adminToken, { method: 'PUT', body: { role: 'ac-admin' } })).status, 200);
  assert.equal(disconnected, true);
  assert.equal((await request('/api/records', supervisorToken)).status, 403);
  accounts.get('admin').disabled = true;
  assert.equal((await request('/api/users', adminToken)).status, 403);
});
