import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const SESSION_STORE_PATH = path.resolve('.spotify-sessions.json');
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface PendingOAuthState {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

export interface SpotifySessionEntry {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number;
  sessionExpiresAt: number;
  scope: string;
}

const globalStore = globalThis as typeof globalThis & {
  __sonaraPendingStates?: Map<string, PendingOAuthState>;
  __sonaraSpotifySessions?: Map<string, SpotifySessionEntry>;
};

function loadPersistedSessions(): Map<string, SpotifySessionEntry> {
  const map = new Map<string, SpotifySessionEntry>();
  try {
    if (!fs.existsSync(SESSION_STORE_PATH)) return map;
    const raw = fs.readFileSync(SESSION_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, SpotifySessionEntry>;
    const now = Date.now();
    for (const [sid, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.sessionExpiresAt === 'number' && entry.sessionExpiresAt > now) {
        map.set(sid, entry);
      }
    }
  } catch {
    // Ignore corrupt or missing session file
  }
  return map;
}

function persistSessionsToDisk(map: Map<string, SpotifySessionEntry>): void {
  try {
    const obj: Record<string, SpotifySessionEntry> = {};
    for (const [sid, entry] of map.entries()) {
      obj[sid] = entry;
    }
    fs.writeFileSync(SESSION_STORE_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Ignore disk write errors
  }
}

const pendingStates = (globalStore.__sonaraPendingStates ??= new Map());
const sessions = (globalStore.__sonaraSpotifySessions ??= loadPersistedSessions());

export const STATE_COOKIE_NAME = 'sonara_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'sonara_spotify_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  const expected = getExpectedOrigin();
  if (originHeader === expected) return true;
  if (
    !process.env['APP_URL'] &&
    (originHeader === 'http://localhost:3000' || originHeader === 'http://127.0.0.1:3000')
  ) {
    return true;
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(64).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createOAuthState(): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const { codeVerifier, codeChallenge } = generatePkcePair();

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeChallenge };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: true; codeVerifier: string } | { valid: false } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { valid: false };
  }

  return { valid: true, codeVerifier: entry.codeVerifier };
}


export function saveSpotifySession(
  sessionId: string,
  tokens: {
    accessToken: string;
    refreshToken: string | null;
    expiresInSeconds: number;
    scope: string;
  },
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.sessionExpiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    tokenExpiresAt: now + Math.max(60, tokens.expiresInSeconds - 60) * 1000,
    sessionExpiresAt: now + SESSION_TTL_MS,
    scope: tokens.scope,
  });
  persistSessionsToDisk(sessions);
}

export function getSpotifySession(sessionId: string | undefined): SpotifySessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.sessionExpiresAt <= Date.now()) {
    sessions.delete(sessionId);
    persistSessionsToDisk(sessions);
    return null;
  }
  return entry;
}

export function deleteSpotifySession(sessionId: string | undefined): void {
  if (sessionId) {
    sessions.delete(sessionId);
    persistSessionsToDisk(sessions);
  }
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'spotify' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: 'spotify',
        error: errorMessage || 'Authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Spotify connected to SONARA. This window will close automatically.'
    : 'Spotify authentication could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>SONARA · Spotify Authentication</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #0c0d10;
        color: #f4f5f7;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        text-align: center;
        padding: 24px;
      }
      p { color: #9ca3af; font-size: 14px; max-width: 360px; line-height: 1.5; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
