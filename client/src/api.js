import { io } from 'socket.io-client';

const isDevelopment = import.meta.env.DEV;
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const isLocalApiUrl = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredApiUrl || '');
const defaultApiUrl = isDevelopment ? 'http://localhost:3001' : 'https://service-centre-server.onrender.com';
const apiUrl = (configuredApiUrl && (isDevelopment || !isLocalApiUrl) ? configuredApiUrl : defaultApiUrl).replace(/\/$/, '');
let sessionToken = '';
let sessionUserUid = '';
let sessionRefreshPromise = null;
let sessionRefreshUserUid = '';
let sessionGeneration = 0;

export async function createSession(user, forceRefreshToken = false) {
  if (sessionUserUid && sessionUserUid !== user.uid) {
    sessionGeneration += 1;
    sessionToken = '';
  }
  sessionUserUid = user.uid;
  if (sessionRefreshPromise && sessionRefreshUserUid === user.uid) return sessionRefreshPromise;
  const generation = sessionGeneration;
  const refresh = (async () => {
    const firebaseToken = await user.getIdToken(forceRefreshToken);
    const response = await fetch(`${apiUrl}/auth/session`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${firebaseToken}`,
      },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not create a persistent session.');
    if (typeof result.token !== 'string' || !result.token) throw new Error('Persistent session response did not include a token.');
    if (generation === sessionGeneration && sessionUserUid === user.uid) sessionToken = result.token;
    return result.token;
  })();
  sessionRefreshPromise = refresh;
  sessionRefreshUserUid = user.uid;
  try {
    return await refresh;
  } finally {
    if (sessionRefreshPromise === refresh) {
      sessionRefreshPromise = null;
      sessionRefreshUserUid = '';
    }
  }
}

export async function clearSession() {
  sessionGeneration += 1;
  sessionToken = '';
  sessionUserUid = '';
  if (sessionRefreshPromise) await sessionRefreshPromise.catch(() => {});
  sessionToken = '';
  await fetch(`${apiUrl}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {});
}

export async function apiRequest(user, path, { method = 'GET', body, headers = {}, forceRefreshToken = false } = {}) {
  let token = sessionToken;
  if (forceRefreshToken) {
    await createSession(user, true);
    token = sessionToken;
  }
  if (!token) token = await user.getIdToken();
  const sendRequest = (session) => fetch(`${apiUrl}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${session}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  let response = await sendRequest(token);
  if (response.status === 401) {
    const authError = await response.json().catch(() => ({}));
    if (authError.code !== 'AUTHENTICATION_REQUIRED') {
      throw new Error(authError.error || 'Authentication failed.');
    }
    token = await createSession(user, true);
    response = await sendRequest(token);
  }

  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Request failed (${response.status})`);
  }

  return response.status === 204 ? null : response.json();
}

export async function connectRealtime(user) {
  const token = sessionToken || await createSession(user);
  return io(apiUrl, { auth: { token }, withCredentials: true });
}
