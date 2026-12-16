import jwt from 'jsonwebtoken';

export const ROLES = ['ac-admin', 'supervisor', 'general-admin'];
const jwtIssuer = 'service-centre-api';
const jwtAudience = 'service-centre-client';
export const sessionCookieName = 'service_centre_session';

export function createAccessControl(firebaseAuth, jwtSecret, jwtExpiresIn) {
  async function currentUser(identity) {
    const account = await firebaseAuth.getUser(identity.uid);
    if (account.disabled || !ROLES.includes(account.customClaims?.role)) {
      const error = new Error('Your account does not have an assigned role. Contact a General admin.');
      error.statusCode = 403;
      throw error;
    }
    return {
      uid: account.uid,
      email: account.email || '',
      name: account.displayName || account.email?.split('@')[0] || '',
      role: account.customClaims.role,
      auth_time: identity.auth_time,
    };
  }

  async function authenticate(token) {
    let identity;
    try {
      identity = jwt.verify(token, jwtSecret, { issuer: jwtIssuer, audience: jwtAudience });
    } catch {
      identity = await firebaseAuth.verifyIdToken(token, true);
    }
    return currentUser(identity);
  }

  async function session(req, res) {
    const match = req.headers.authorization?.match(/^Bearer (.+)$/);
    if (!match) return res.status(401).json({ error: 'Firebase authentication required.' });
    try {
      const identity = await firebaseAuth.verifyIdToken(match[1], true);
      const user = await currentUser(identity);
      const token = jwt.sign({ uid: user.uid, auth_time: user.auth_time }, jwtSecret, {
        subject: user.uid, issuer: jwtIssuer, audience: jwtAudience, expiresIn: jwtExpiresIn,
      });
      res.cookie(sessionCookieName, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        maxAge: 12 * 60 * 60 * 1000,
        path: '/',
      });
      return res.json({ token, expiresIn: jwtExpiresIn });
    } catch (error) {
      if (error.statusCode === 403) return res.status(403).json({ error: error.message });
      console.error('Could not establish session:', error);
      return res.status(401).json({
        error: 'Firebase authentication failed. Sign in again and verify that the server Firebase Admin credentials use the same Firebase project.',
        code: 'FIREBASE_AUTHENTICATION_FAILED',
      });
    }
  }

  async function middleware(req, res, next) {
    const match = req.headers.authorization?.match(/^Bearer (.+)$/);
    const token = match?.[1] || req.cookies?.[sessionCookieName];
    if (!token) return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
    try {
      req.user = await authenticate(token);
      return next();
    } catch (error) {
      if (error.statusCode === 403) return res.status(403).json({ error: error.message });
      console.error('Authentication failed:', error);
      return res.status(401).json({ error: 'Invalid or expired authentication token.', code: 'AUTHENTICATION_REQUIRED' });
    }
  }

  return { authenticate, middleware, session };
}

export function requireRoles(...roles) {
  return (req, res, next) => roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'You do not have permission to access this resource.' });
}

export function serializeAccount(account) {
  return {
    uid: account.uid,
    name: account.displayName || '',
    email: account.email || '',
    role: ROLES.includes(account.customClaims?.role) ? account.customClaims.role : '',
    disabled: account.disabled,
  };
}

export function registerAccountRoutes(app, firebaseAuth, io) {
  const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
  const adminOnly = requireRoles('general-admin');
  app.get('/api/users', adminOnly, route(async (_req, res) => {
    const users = [];
    let pageToken;
    do {
      const page = await firebaseAuth.listUsers(1000, pageToken);
      users.push(...page.users.map(serializeAccount));
      pageToken = page.pageToken;
    } while (pageToken);
    res.json(users);
  }));

  app.post('/api/users', adminOnly, route(async (req, res) => {
    const { name, email, role } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 ||
        typeof email !== 'string' || !email.trim() || !ROLES.includes(role)) {
      return res.status(400).json({ error: 'A name, email and valid role are required.' });
    }
    let account;
    try {
      account = await firebaseAuth.createUser({ email: email.trim(), displayName: name.trim() });
    } catch (error) {
      if (error.code === 'auth/email-already-exists') return res.status(409).json({ error: 'An account with this email already exists. Assign its role in the account list instead.' });
      if (error.code === 'auth/invalid-email') return res.status(400).json({ error: 'Enter a valid email address.' });
      throw error;
    }
    try {
      await firebaseAuth.setCustomUserClaims(account.uid, { role });
    } catch (error) {
      console.error('Account created but role assignment failed:', error);
      return res.status(500).json({ error: 'Account was created, but its role could not be assigned. Assign the role from the account list before sending an invitation.' });
    }
    return res.status(201).json({ ...serializeAccount(account), role });
  }));

  app.put('/api/users/:uid/role', adminOnly, route(async (req, res) => {
    const role = req.body?.role;
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Select a valid role.' });
    if (req.params.uid === req.user.uid) return res.status(400).json({ error: 'You cannot change your own role.' });
    const account = await firebaseAuth.getUser(req.params.uid);
    await firebaseAuth.setCustomUserClaims(account.uid, { ...account.customClaims, role });
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.user?.uid === account.uid) socket.disconnect(true);
    }
    return res.json({ ...serializeAccount(account), role });
  }));
}
