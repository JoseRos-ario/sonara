import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSpotifySession,
  getRedirectUri,
  getSpotifySession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSpotifySession,
  type SpotifySessionEntry,
} from './server/oauthHelpers.ts';
import {
  APPLE_SESSION_COOKIE_NAME,
  deleteAppleSession,
  getAppleMusicCredentials,
  getAppleSession,
  getCachedAppleDeveloperToken,
  isSafeAppleMusicLibraryPath,
  saveAppleSession,
  upgradeAppleArtworkUrl,
} from './server/appleMusicHelpers.ts';

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const APPLE_MUSIC_API_BASE = 'https://api.music.apple.com/v1';
const ITUNES_API_BASE = 'https://itunes.apple.com';

const SPOTIFY_SCOPES = [
  'user-read-email',
  'user-read-private',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-read-recently-played',
  'user-top-read',
  'user-follow-read',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'streaming',
].join(' ');

const app = express();
// Trust Nginx reverse proxy so Secure cookies work behind TLS termination
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));
app.use(cookieParser());

const IS_PROD = process.env['NODE_ENV'] === 'production';

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: IS_PROD,
  sameSite: (IS_PROD ? 'none' : 'lax') as 'none' | 'lax',
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: IS_PROD,
  sameSite: (IS_PROD ? 'none' : 'lax') as 'none' | 'lax',
  path: '/auth/callback',
};

function getSpotifyCredentials() {
  const clientId = (process.env['SPOTIFY_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['SPOTIFY_CLIENT_SECRET'] || '').trim();
  return { clientId, clientSecret };
}

async function ensureFreshSpotifyAccessToken(
  sessionId: string,
  session: SpotifySessionEntry,
): Promise<string | null> {
  if (Date.now() < session.tokenExpiresAt) {
    return session.accessToken;
  }
  if (!session.refreshToken) {
    return null;
  }

  const { clientId, clientSecret } = getSpotifyCredentials();
  if (!clientId) return null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: clientId,
  });

  if (clientSecret) {
    headers['Authorization'] =
      `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  }

  try {
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers,
      body,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!data.access_token) return null;
    saveSpotifySession(sessionId, {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? session.refreshToken,
      expiresInSeconds: data.expires_in ?? 3600,
      scope: data.scope ?? session.scope,
    });
    return data.access_token;
  } catch {
    return null;
  }
}

async function getValidTokenFromRequest(req: Request): Promise<string | null> {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!sid) return null;
  const session = getSpotifySession(sid);
  if (!session) return null;
  return ensureFreshSpotifyAccessToken(sid, session);
}

// Server-side cached Spotify Client Credentials token (never exposed to browser)
interface AppTokenCache {
  accessToken: string;
  expiresAt: number;
}
const globalForSpotifyApp = globalThis as unknown as {
  __sonaraSpotifyAppToken?: AppTokenCache | null;
};

async function getSpotifyAppAccessToken(): Promise<string | null> {
  const cached = globalForSpotifyApp.__sonaraSpotifyAppToken;
  if (cached && Date.now() < cached.expiresAt) {
    return cached.accessToken;
  }

  const { clientId, clientSecret } = getSpotifyCredentials();
  if (!clientId || !clientSecret) return null;

  try {
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    });
    if (!resp.ok) {
      return null;
    }
    const data = (await resp.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    const ttlMs = Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
    globalForSpotifyApp.__sonaraSpotifyAppToken = {
      accessToken: data.access_token,
      expiresAt: Date.now() + ttlMs,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

async function getCatalogAccessToken(req: Request): Promise<string | null> {
  const userToken = await getValidTokenFromRequest(req);
  if (userToken) return userToken;
  return getSpotifyAppAccessToken();
}

const SPOTIFY_ID_REGEX = /^[A-Za-z0-9]{10,32}$/;
const ALLOWED_SEARCH_TYPES = new Set(['track', 'album', 'artist', 'playlist']);

// 1. Return Spotify OAuth 2.0 + PKCE Authorization URL
app.get('/api/auth/spotify/url', (_req: Request, res: Response) => {
  const { clientId } = getSpotifyCredentials();
  const redirectUri = getRedirectUri('/auth/callback');

  if (!clientId) {
    res.status(400).json({
      error:
        'SPOTIFY_CLIENT_ID is not configured yet. Add SPOTIFY_CLIENT_ID (and SPOTIFY_CLIENT_SECRET) in Settings > Secrets, and register the callback URL in the Spotify Developer Dashboard.',
      redirectUri,
      configured: false,
    });
    return;
  }

  const { state, nonce, codeChallenge } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SPOTIFY_SCOPES,
    state,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    show_dialog: 'true',
  });

  res.json({
    url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`,
    redirectUri,
    configured: true,
  });
});

// 2. OAuth Callback Handler (register both with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Authorization code missing'));
    return;
  }

  const stateResult = consumeOAuthState(state, stateNonce);
  if (!stateResult.valid) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Invalid or expired OAuth state'));
    return;
  }

  const { clientId, clientSecret } = getSpotifyCredentials();
  if (!clientId) {
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Spotify client configuration missing'));
    return;
  }

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri('/auth/callback'),
      client_id: clientId,
      code_verifier: stateResult.codeVerifier,
    });

    if (clientSecret) {
      headers['Authorization'] =
        `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
    }

    const tokenResp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers,
      body,
    });

    const rawText = await tokenResp.text();
    let tokenData: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    } = {};

    try {
      tokenData = JSON.parse(rawText);
    } catch {
      throw new Error('Unexpected non-JSON response from Spotify token endpoint');
    }

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSpotifySession(sessionId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? null,
      expiresInSeconds: tokenData.expires_in ?? 3600,
      scope: tokenData.scope ?? SPOTIFY_SCOPES,
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.status(200).type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Spotify OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Token exchange failed'));
  }
});

// 3. Spotify connection status & active profile
app.get('/api/auth/spotify/status', async (req: Request, res: Response) => {
  const { clientId } = getSpotifyCredentials();
  const redirectUri = getRedirectUri('/auth/callback');
  const accessToken = await getValidTokenFromRequest(req);

  if (!accessToken) {
    res.json({
      connected: false,
      configured: Boolean(clientId),
      redirectUri,
      profile: null,
    });
    return;
  }

  try {
    const meResp = await fetch(`${SPOTIFY_API_BASE}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!meResp.ok) {
      res.json({
        connected: false,
        configured: Boolean(clientId),
        redirectUri,
        profile: null,
      });
      return;
    }
    const profile = (await meResp.json()) as {
      id: string;
      display_name?: string;
      email?: string;
      product?: string;
      country?: string;
      images?: { url: string }[];
      followers?: { total: number };
    };
    res.json({
      connected: true,
      configured: Boolean(clientId),
      redirectUri,
      profile: {
        id: profile.id,
        displayName: profile.display_name || 'Spotify Listener',
        email: profile.email || '',
        product: profile.product || 'spotify',
        country: profile.country || '',
        avatarUrl: profile.images?.[0]?.url || '',
        followers: profile.followers?.total ?? 0,
      },
    });
  } catch {
    res.json({
      connected: false,
      configured: Boolean(clientId),
      redirectUri,
      profile: null,
    });
  }
});

// 4. Disconnect Spotify session (with Origin CSRF check)
app.post('/api/auth/spotify/logout', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSpotifySession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. Short-lived access token endpoint specifically for Spotify Web Playback SDK (Premium users)
app.get('/api/auth/spotify/sdk-token', async (req: Request, res: Response) => {
  const accessToken = await getValidTokenFromRequest(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Not authenticated with Spotify' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ accessToken });
});

// 6. Secure Allowlisted Spotify Web API Proxy
const ALLOWED_SPOTIFY_GET_PREFIXES = [
  '/me',
  '/me/playlists',
  '/me/tracks',
  '/me/albums',
  '/me/following',
  '/me/player',
  '/me/top/',
  '/playlists/',
  '/albums/',
  '/artists/',
  '/tracks/',
  '/search',
  '/browse/',
  '/recommendations',
];

const ALLOWED_SPOTIFY_WRITE_PREFIXES = [
  '/me/player/play',
  '/me/player/pause',
  '/me/player/next',
  '/me/player/previous',
  '/me/player/seek',
  '/me/player/volume',
  '/me/player/shuffle',
  '/me/player/repeat',
  '/me/player/queue',
  '/me/player',
  '/me/tracks',
  '/users/',
  '/playlists/',
];

function isSafeSpotifyPath(subPath: string, prefixes: string[]): boolean {
  if (!subPath.startsWith('/') || subPath.includes('..') || subPath.includes('//')) {
    return false;
  }
  return prefixes.some((prefix) => subPath === prefix || subPath.startsWith(prefix));
}

app.use('/api/spotify', async (req: Request, res: Response) => {
  const method = req.method.toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD';

  if (isMutation && !isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const accessToken = await getValidTokenFromRequest(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Spotify session not connected' });
    return;
  }

  const rawPath = req.originalUrl.replace(/^\/api\/spotify/, '');
  const [pathname, queryStr] = rawPath.split('?');
  const prefixes = isMutation ? ALLOWED_SPOTIFY_WRITE_PREFIXES : ALLOWED_SPOTIFY_GET_PREFIXES;

  if (!pathname || !isSafeSpotifyPath(pathname, prefixes)) {
    res.status(400).json({ error: 'Unsupported Spotify endpoint path' });
    return;
  }

  const targetUrl = `${SPOTIFY_API_BASE}${pathname}${queryStr ? `?${queryStr}` : ''}`;

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(isMutation ? { 'Content-Type': 'application/json' } : {}),
      },
      body: isMutation && req.body && Object.keys(req.body).length > 0
        ? JSON.stringify(req.body)
        : undefined,
    });

    if (upstream.status === 204) {
      res.status(204).end();
      return;
    }

    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
  } catch (err) {
    console.error('Spotify proxy error:', err);
    res.status(500).json({ error: 'Failed to reach Spotify Web API' });
  }
});

// 6b. Full Spotify Catalog Search & Exploration (uses user OAuth token or server-side Client Credentials)
app.get('/api/catalog/search', async (req: Request, res: Response) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 160) : '';
  if (!q) {
    res.status(400).json({ error: 'Search query q is required' });
    return;
  }

  const rawType =
    typeof req.query['type'] === 'string' ? req.query['type'] : 'track,album,artist,playlist';
  const validTypes = rawType
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter((t) => ALLOWED_SEARCH_TYPES.has(t));
  const typeParam = validTypes.length > 0 ? Array.from(new Set(validTypes)).join(',') : 'track';

  const parsedLimit = Number(req.query['limit'] ?? 10);
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(10, Math.round(parsedLimit))) : 10;

  const parsedOffset = Number(req.query['offset'] ?? 0);
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.min(200, Math.round(parsedOffset))) : 0;

  const token = await getCatalogAccessToken(req);
  if (!token) {
    res.status(503).json({
      error:
        'Spotify catalog credentials are unavailable. Verify SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets.',
    });
    return;
  }

  const params = new URLSearchParams({
    q,
    type: typeParam,
    limit: String(limit),
    offset: String(offset),
    market: 'US',
  });

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const upstream = await fetch(`${SPOTIFY_API_BASE}/search?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (upstream.status === 401) {
      globalForSpotifyApp.__sonaraSpotifyAppToken = null;
    }

    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
  } catch (err) {
    console.error('Spotify catalog search error:', err);
    res.status(502).json({ error: 'Failed to search Spotify catalog' });
  }
});

app.get('/api/catalog/albums/:id/tracks', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
  if (!SPOTIFY_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid Spotify album ID' });
    return;
  }
  const token = await getCatalogAccessToken(req);
  if (!token) {
    res.status(503).json({ error: 'Spotify credentials unavailable' });
    return;
  }
  try {
    const upstream = await fetch(`${SPOTIFY_API_BASE}/albums/${id}?market=US`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
  } catch {
    res.status(502).json({ error: 'Failed to fetch album details' });
  }
});

app.get('/api/catalog/artists/:id/top-tracks', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
  if (!SPOTIFY_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid Spotify artist ID' });
    return;
  }
  const token = await getCatalogAccessToken(req);
  if (!token) {
    res.status(503).json({ error: 'Spotify credentials unavailable' });
    return;
  }
  try {
    const upstream = await fetch(`${SPOTIFY_API_BASE}/artists/${id}/top-tracks?market=US`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (upstream.ok) {
      const text = await upstream.text();
      const contentType = upstream.headers.get('content-type') || 'application/json';
      res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
      return;
    }

    // Fallback when /artists/:id/top-tracks is restricted: look up artist name and search their tracks
    const artistRes = await fetch(`${SPOTIFY_API_BASE}/artists/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!artistRes.ok) {
      res.status(artistRes.status).json({ error: 'Failed to load artist details' });
      return;
    }
    const artistData = (await artistRes.json()) as { name?: string };
    const artistName = (artistData.name || '').trim();
    if (!artistName) {
      res.json({ tracks: [] });
      return;
    }
    const searchParams = new URLSearchParams({
      q: `artist:${artistName}`,
      type: 'track',
      limit: '10',
      market: 'US',
    });
    const searchRes = await fetch(`${SPOTIFY_API_BASE}/search?${searchParams.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!searchRes.ok) {
      res.json({ tracks: [] });
      return;
    }
    const searchData = (await searchRes.json()) as {
      tracks?: { items?: { artists?: { id?: string }[] }[] };
    };
    const allItems = searchData.tracks?.items || [];
    const exact = allItems.filter((t) => t.artists?.some((a) => a.id === id));
    res.json({ tracks: exact.length > 0 ? exact : allItems });
  } catch {
    res.status(502).json({ error: 'Failed to fetch artist top tracks' });
  }
});

app.get('/api/catalog/playlists/:id', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
  if (!SPOTIFY_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid Spotify playlist ID' });
    return;
  }
  const token = await getCatalogAccessToken(req);
  if (!token) {
    res.status(503).json({ error: 'Spotify credentials unavailable' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const upstream = await fetch(`${SPOTIFY_API_BASE}/playlists/${id}?market=US`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (upstream.status === 401) {
      globalForSpotifyApp.__sonaraSpotifyAppToken = null;
    }
    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
  } catch {
    res.status(502).json({ error: 'Failed to fetch Spotify playlist' });
  }
});

app.get('/api/catalog/playlists/:id/tracks', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
  if (!SPOTIFY_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid Spotify playlist ID' });
    return;
  }
  const parsedLimit = Number(req.query['limit'] ?? 50);
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(100, Math.round(parsedLimit))) : 50;
  const parsedOffset = Number(req.query['offset'] ?? 0);
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.min(500, Math.round(parsedOffset))) : 0;

  const token = await getCatalogAccessToken(req);
  if (!token) {
    res.status(503).json({ error: 'Spotify credentials unavailable' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const params = new URLSearchParams({
      market: 'US',
      limit: String(limit),
      offset: String(offset),
    });
    // Spotify 2026 Web API uses /playlists/:id/items (with fallback to /tracks and /playlists/:id)
    let upstream = await fetch(
      `${SPOTIFY_API_BASE}/playlists/${id}/items?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      },
    );
    if (!upstream.ok) {
      const legacy = await fetch(
        `${SPOTIFY_API_BASE}/playlists/${id}/tracks?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        },
      );
      if (legacy.ok) {
        upstream = legacy;
      } else if (offset === 0) {
        upstream = await fetch(`${SPOTIFY_API_BASE}/playlists/${id}?market=US`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
      }
    }
    clearTimeout(timer);
    if (upstream.status === 401) {
      globalForSpotifyApp.__sonaraSpotifyAppToken = null;
    }
    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
  } catch {
    res.status(502).json({ error: 'Failed to fetch Spotify playlist tracks' });
  }
});

// 6c. Official Licensed Track Audio Preview Lookup (when Spotify Web API omits preview_url)
const globalForPreviewCache = globalThis as unknown as {
  __sonaraPreviewCache?: Map<string, { previewUrl: string | null; expiresAt: number }>;
};
const previewCache = (globalForPreviewCache.__sonaraPreviewCache ??= new Map());

function normalizeMatchText(str: string): string {
  return str
    .toLowerCase()
    .replace(/\(feat\.[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTrustedPreviewUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.itunes.apple.com') || host.endsWith('.mzstatic.com');
  } catch {
    return false;
  }
}

app.get('/api/artist/popular-tracks', async (req, res) => {
  const artistName = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
  if (!artistName) {
    res.status(400).json({ error: 'Missing artist parameter' });
    return;
  }

  const normalizeTitle = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/\((feat|ft|with|from|remaster|acoustic|live|radio|version|edit|mix)[^)]*\)/gi, '')
      .replace(/\[(feat|ft|with|from|remaster|acoustic|live|radio|version|edit|mix)[^\]]*\]/gi, '')
      .replace(/\s-\s*(single|ep|acoustic|live|remaster.*|version.*|remix.*)$/i, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const artistLower = artistName.toLowerCase();

  // 1. Apple Music / iTunes rank signal (sorted by Apple popularity)
  const fetchAppleRankings = async () => {
    try {
      const params = new URLSearchParams({
        term: artistName,
        media: 'music',
        entity: 'song',
        attribute: 'artistTerm',
        limit: '25',
      });
      const r = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
      if (!r.ok) return [];
      const data = (await r.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          artworkUrl100?: string;
          trackTimeMillis?: number;
          releaseDate?: string;
          primaryGenreName?: string;
          previewUrl?: string;
        }>;
      };
      return (data.results || [])
        .filter((item) => (item.artistName || '').toLowerCase().includes(artistLower))
        .map((item, idx) => ({
          title: item.trackName || '',
          artist: item.artistName || artistName,
          album: item.collectionName || 'Single',
          artworkUrl: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
          durationSec: Math.max(15, Math.round((item.trackTimeMillis || 180000) / 1000)),
          year: item.releaseDate ? Number(item.releaseDate.slice(0, 4)) || 2025 : 2025,
          genre: item.primaryGenreName || 'Pop',
          previewUrl: item.previewUrl || undefined,
          appleMusicId: item.trackId ? String(item.trackId) : undefined,
          score: Math.max(20, 100 - idx * 4),
        }));
    } catch {
      return [];
    }
  };

  // 2. YouTube Music / YouTube search rank + view signal
  const fetchYouTubeRankings = async () => {
    try {
      const q = encodeURIComponent(`${artistName} official audio`);
      const r = await fetch(`https://www.youtube.com/results?search_query=${q}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!r.ok) return [];
      const html = await r.text();
      const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
      if (!match) return [];
      const parsed = JSON.parse(match[1]);
      const contents =
        parsed?.contents?.twoColumnSearchResultsRenderer?.primaryContents
          ?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents || [];

      const ranked: Array<{ title: string; score: number }> = [];
      for (const entry of contents) {
        const vid = entry?.videoRenderer;
        if (!vid?.title?.runs?.[0]?.text) continue;
        const rawTitle: string = vid.title.runs[0].text;
        const channel: string = vid.ownerText?.runs?.[0]?.text || '';
        const combined = `${rawTitle} ${channel}`.toLowerCase();
        if (!combined.includes(artistLower)) continue;

        // Strip "Artist - " prefix and "(Official Audio/Video)" suffix
        const cleaned = rawTitle
          .replace(new RegExp(`^${artistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–:]\\s*`, 'i'), '')
          .replace(/\((official|audio|video|lyric|lyrics|visualizer|hd|4k)[^)]*\)/gi, '')
          .replace(/\[(official|audio|video|lyric|lyrics|visualizer|hd|4k)[^\]]*\]/gi, '')
          .trim();

        if (cleaned) {
          ranked.push({
            title: cleaned,
            score: Math.max(20, 100 - ranked.length * 5),
          });
        }
        if (ranked.length >= 20) break;
      }
      return ranked;
    } catch {
      return [];
    }
  };

  // 3. Spotify search relevance rank signal (using Client Credentials or user token)
  const fetchSpotifyRankings = async () => {
    try {
      const clientId = process.env.SPOTIFY_CLIENT_ID;
      const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
      if (!clientId || !clientSecret) return [];

      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        },
        body: 'grant_type=client_credentials',
      });
      if (!tokenRes.ok) return [];
      const { access_token } = (await tokenRes.json()) as { access_token?: string };
      if (!access_token) return [];

      const params = new URLSearchParams({
        q: `artist:"${artistName}"`,
        type: 'track',
        limit: '20',
      });
      const searchRes = await fetch(`https://api.spotify.com/v1/search?${params.toString()}`, {
        headers: { Authorization: `Bearer ${access_token}` },
      });
      if (!searchRes.ok) return [];
      const data = (await searchRes.json()) as {
        tracks?: {
          items?: Array<{
            id: string;
            uri: string;
            name: string;
            duration_ms: number;
            artists: Array<{ id: string; name: string }>;
            album: {
              id: string;
              name: string;
              release_date?: string;
              images?: Array<{ url: string }>;
            };
          }>;
        };
      };

      return (data.tracks?.items || [])
        .filter((t) => t.artists.some((a) => a.name.toLowerCase().includes(artistLower)))
        .map((t, idx) => ({
          id: `sp-${t.id}`,
          spotifyUri: t.uri,
          title: t.name,
          artist: t.artists.map((a) => a.name).join(', '),
          artistId: t.artists[0]?.id ? `sp-art-${t.artists[0].id}` : 'sp-artist',
          album: t.album.name,
          albumId: `sp-alb-${t.album.id}`,
          artworkUrl: t.album.images?.[0]?.url || '',
          durationSec: Math.max(15, Math.round((t.duration_ms || 180000) / 1000)),
          year: t.album.release_date ? Number(t.album.release_date.slice(0, 4)) || 2025 : 2025,
          score: Math.max(20, 100 - idx * 4),
        }));
    } catch {
      return [];
    }
  };

  const [appleList, youtubeList, spotifyList] = await Promise.all([
    fetchAppleRankings(),
    fetchYouTubeRankings(),
    fetchSpotifyRankings(),
  ]);

  // Merge and average scores across Spotify, Apple Music, and YouTube Music
  type Bucket = {
    key: string;
    spotify?: (typeof spotifyList)[number];
    apple?: (typeof appleList)[number];
    youtubeScore?: number;
  };

  const buckets = new Map<string, Bucket>();

  for (const item of spotifyList) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    const b = buckets.get(key) || { key };
    if (!b.spotify || item.score > b.spotify.score) b.spotify = item;
    buckets.set(key, b);
  }

  for (const item of appleList) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    const b = buckets.get(key) || { key };
    if (!b.apple || item.score > b.apple.score) b.apple = item;
    buckets.set(key, b);
  }

  for (const item of youtubeList) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    const b = buckets.get(key) || { key };
    if (b.youtubeScore === undefined || item.score > b.youtubeScore) {
      b.youtubeScore = item.score;
    }
    buckets.set(key, b);
  }

  const rankedTracks = Array.from(buckets.values())
    .map((b) => {
      const scores: number[] = [];
      const sources: string[] = [];
      if (b.spotify) {
        scores.push(b.spotify.score);
        sources.push('Spotify');
      }
      if (b.apple) {
        scores.push(b.apple.score);
        sources.push('Apple Music');
      }
      if (typeof b.youtubeScore === 'number') {
        scores.push(b.youtubeScore);
        sources.push('YouTube Music');
      }

      const avgScore = scores.reduce((sum, s) => sum + s, 0) / Math.max(1, scores.length);
      // Consensus bonus when a song ranks across 2 or 3 platforms simultaneously
      const consensusBonus = (sources.length - 1) * 12;
      const finalScore = Math.round(avgScore + consensusBonus);

      const base = b.spotify || b.apple;
      if (!base) return null;

      return {
        id: b.spotify?.id || `am-${b.apple?.appleMusicId || b.key}`,
        title: b.spotify?.title || b.apple?.title || b.key,
        artist: b.spotify?.artist || b.apple?.artist || artistName,
        artistId: b.spotify?.artistId || `art-${artistLower.replace(/\s+/g, '-')}`,
        album: b.spotify?.album || b.apple?.album || 'Single',
        albumId: b.spotify?.albumId || `alb-${b.key}`,
        artworkUrl: b.spotify?.artworkUrl || b.apple?.artworkUrl || '',
        accentHex: '#FF4D00',
        durationSec: b.spotify?.durationSec || b.apple?.durationSec || 180,
        year: b.spotify?.year || b.apple?.year || 2025,
        bpm: 110,
        genre: b.apple?.genre || 'Pop',
        mood: 'Focus',
        decade: '2020s',
        bitrateLabel: b.spotify ? 'Spotify Stream' : 'Apple Music AAC',
        spotifyUri: b.spotify?.spotifyUri,
        appleMusicId: b.apple?.appleMusicId,
        previewUrl: b.apple?.previewUrl,
        source: b.spotify ? ('spotify' as const) : ('apple' as const),
        consensusScore: finalScore,
        platformCount: sources.length,
        platforms: sources,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.consensusScore - a.consensusScore);

    
  res.json({ tracks: rankedTracks.slice(0, 15) });
});

app.get('/api/audio/preview', async (req, res) => {
  const trackName =
    typeof req.query['track'] === 'string' ? req.query['track'].trim().slice(0, 160) : '';
  const artistName =
    typeof req.query['artist'] === 'string' ? req.query['artist'].trim().slice(0, 160) : '';

  if (!trackName) {
    res.status(400).json({ error: 'track query parameter is required' });
    return;
  }

  const primaryArtist = artistName.split(',')[0]?.trim() || '';
  const cacheKey = `${normalizeMatchText(trackName)}::${normalizeMatchText(primaryArtist)}`;
  const cached = previewCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({ previewUrl: cached.previewUrl });
    return;
  }

  try {
    const cleanTitle = cleanTrackForLyrics(trackName) || trackName;
    const term = primaryArtist ? `${cleanTitle} ${primaryArtist}` : cleanTitle;
    const params = new URLSearchParams({
      term,
      media: 'music',
      entity: 'song',
      limit: '10',
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const upstream = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.json({ previewUrl: null });
      return;
    }

    const data = (await upstream.json()) as {
      results?: {
        trackName?: string;
        artistName?: string;
        previewUrl?: string;
      }[];
    };

    const targetTrack = normalizeMatchText(cleanTitle);
    const targetArtist = normalizeMatchText(primaryArtist);

    let bestUrl: string | null = null;
    let bestScore = 5;

    for (const item of data.results || []) {
      if (!isTrustedPreviewUrl(item.previewUrl)) continue;
      const candTrack = normalizeMatchText(item.trackName || '');
      const candArtist = normalizeMatchText(item.artistName || '');
      let score = 0;
      if (candTrack === targetTrack) score += 6;
      else if (candTrack.includes(targetTrack) || targetTrack.includes(candTrack)) score += 3;
      if (targetArtist && candArtist === targetArtist) score += 6;
      else if (targetArtist && (candArtist.includes(targetArtist) || targetArtist.includes(candArtist))) {
        score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestUrl = item.previewUrl;
      }
    }

    if (previewCache.size >= 500) {
      const oldest = previewCache.keys().next().value;
      if (oldest) previewCache.delete(oldest);
    }
    previewCache.set(cacheKey, {
      previewUrl: bestUrl,
      expiresAt: Date.now() + 30 * 60 * 1000,
    });

    res.json({ previewUrl: bestUrl });
  } catch {
    res.json({ previewUrl: null });
  }
});

// 7. Legitimate Synchronized Lyrics Proxy (LRCLIB open lyrics database)
function cleanTrackForLyrics(name: string): string {
  return name
    .replace(/\s*-\s*(remaster(?:ed)?|radio edit|single version|album version|live|deluxe).*$/i, '')
    .replace(/\s*\((feat\.|ft\.|with|remaster(?:ed)?|radio edit|deluxe)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim();
}

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
}

app.get('/api/lyrics', async (req: Request, res: Response) => {
  const trackName = typeof req.query['track'] === 'string' ? req.query['track'].trim().slice(0, 160) : '';
  const artistName = typeof req.query['artist'] === 'string' ? req.query['artist'].trim().slice(0, 160) : '';
  const albumName = typeof req.query['album'] === 'string' ? req.query['album'].trim().slice(0, 160) : '';
  const durationSec = typeof req.query['duration'] === 'string' ? Number(req.query['duration']) : undefined;

  if (!trackName || !artistName) {
    res.status(400).json({ error: 'track and artist query parameters are required' });
    return;
  }

  const primaryArtist = artistName.split(',')[0]?.trim() || artistName;
  const cleanedTrack = cleanTrackForLyrics(trackName) || trackName;

  const fetchLrcJson = async <T,>(url: string, timeoutMs = 4500): Promise<T | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'SONARA Music Companion/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return null;
      return (await resp.json()) as T;
    } catch {
      clearTimeout(timer);
      return null;
    }
  };

  try {
    // 1. Exact duration-matched LRCLIB /api/get lookup
    const exactParams = new URLSearchParams({
      track_name: trackName,
      artist_name: primaryArtist,
    });
    if (albumName) exactParams.set('album_name', albumName);
    if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
      exactParams.set('duration', String(Math.round(durationSec)));
    }

    let best: LrcLibRecord | null = await fetchLrcJson<LrcLibRecord>(
      `https://lrclib.net/api/get?${exactParams.toString()}`,
    );

    // 2. Fallback to /api/search scored strictly by duration proximity & syncedLyrics
    if (!best?.syncedLyrics) {
      const searchParams = new URLSearchParams({
        track_name: cleanedTrack,
        artist_name: primaryArtist,
      });
      const candidates = await fetchLrcJson<LrcLibRecord[]>(
        `https://lrclib.net/api/search?${searchParams.toString()}`,
      );

      if (Array.isArray(candidates) && candidates.length > 0) {
        const targetTrack = normalizeMatchText(cleanedTrack);
        const targetArtist = normalizeMatchText(primaryArtist);

        let topCandidate: LrcLibRecord | null = null;
        let topScore = -Infinity;

        for (const cand of candidates) {
          if (!cand.syncedLyrics && !cand.plainLyrics) continue;
          let score = cand.syncedLyrics ? 100 : 10;

          const candTrack = normalizeMatchText(cand.trackName || '');
          const candArtist = normalizeMatchText(cand.artistName || '');
          if (candTrack === targetTrack) score += 25;
          else if (candTrack.includes(targetTrack) || targetTrack.includes(candTrack)) score += 12;

          if (candArtist === targetArtist) score += 25;
          else if (candArtist.includes(targetArtist) || targetArtist.includes(candArtist)) score += 12;

          if (durationSec && Number.isFinite(durationSec) && durationSec > 0 && typeof cand.duration === 'number') {
            const diff = Math.abs(cand.duration - durationSec);
            if (diff <= 1.5) score += 60;
            else if (diff <= 3.5) score += 45;
            else if (diff <= 7) score += 20;
            else score -= Math.min(80, diff * 1.5);
          }

          if (score > topScore) {
            topScore = score;
            topCandidate = cand;
          }
        }

        if (topCandidate && (topCandidate.syncedLyrics || !best?.plainLyrics)) {
          best = topCandidate;
        }
      }
    }

    if (best?.syncedLyrics) {
      res.json({
        status: 'synchronized',
        syncedLyrics: best.syncedLyrics,
        plainLyrics: best.plainLyrics || null,
        source: 'LRCLIB',
      });
    } else if (best?.plainLyrics) {
      res.json({
        status: 'unsynchronized',
        syncedLyrics: null,
        plainLyrics: best.plainLyrics,
        source: 'LRCLIB',
      });
    } else {
      res.json({
        status: 'unavailable',
        syncedLyrics: null,
        plainLyrics: null,
        source: 'LRCLIB',
      });
    }
  } catch {
    res.json({
      status: 'unavailable',
      syncedLyrics: null,
      plainLyrics: null,
      source: 'LRCLIB',
    });
  }
});

// 8. Apple Music Integration (MusicKit JS v3 Auth + Official Apple Music / iTunes Catalog)
const APPLE_NUMERIC_ID_REGEX = /^\d{4,20}$/;

app.get('/api/auth/apple/status', (req: Request, res: Response) => {
  const creds = getAppleMusicCredentials();
  const sid = req.cookies?.[APPLE_SESSION_COOKIE_NAME] as string | undefined;
  const session = getAppleSession(sid);
  res.json({
    connected: Boolean(creds.configured && session?.musicUserToken),
    configured: creds.configured,
    catalogAvailable: true,
    storefront: session?.storefront || 'us',
  });
});

app.get('/api/auth/apple/developer-token', (_req: Request, res: Response) => {
  const creds = getAppleMusicCredentials();
  if (!creds.configured) {
    res.status(400).json({
      configured: false,
      error:
        'Apple Music account sign-in requires APPLE_MUSIC_TEAM_ID, APPLE_MUSIC_KEY_ID, and APPLE_MUSIC_PRIVATE_KEY in Settings > Secrets. Apple Music catalog search & previews are already active without sign-in.',
    });
    return;
  }
  const tokenInfo = getCachedAppleDeveloperToken();
  if (!tokenInfo) {
    res.status(500).json({
      configured: true,
      error:
        'Unable to sign Apple Music Developer Token. Verify that APPLE_MUSIC_PRIVATE_KEY is a valid ES256 PKCS#8 .p8 private key.',
    });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    developerToken: tokenInfo.token,
    expiresAt: tokenInfo.expiresAt,
    configured: true,
  });
});

app.post('/api/auth/apple/session', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const creds = getAppleMusicCredentials();
  if (!creds.configured) {
    res.status(400).json({ error: 'Apple Music developer credentials are not configured.' });
    return;
  }
  const musicUserToken =
    typeof req.body?.musicUserToken === 'string' ? req.body.musicUserToken.trim() : '';
  if (musicUserToken.length < 20 || musicUserToken.length > 4096) {
    res.status(400).json({ error: 'Invalid Apple Music user token' });
    return;
  }
  const devToken = getCachedAppleDeveloperToken();
  if (!devToken) {
    res.status(500).json({ error: 'Apple Music developer token unavailable' });
    return;
  }

  let storefront = 'us';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const verifyResp = await fetch(`${APPLE_MUSIC_API_BASE}/me/storefront`, {
      headers: {
        Authorization: `Bearer ${devToken.token}`,
        'Music-User-Token': musicUserToken,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!verifyResp.ok) {
      res.status(401).json({ error: 'Apple Music rejected the user token. Please sign in again.' });
      return;
    }
    const sfData = (await verifyResp.json()) as { data?: { id?: string }[] };
    if (sfData.data?.[0]?.id && /^[a-z]{2}$/i.test(sfData.data[0].id)) {
      storefront = sfData.data[0].id.toLowerCase();
    }
  } catch {
    res.status(502).json({ error: 'Could not verify Apple Music session with Apple servers.' });
    return;
  }

  const sid = crypto.randomBytes(32).toString('hex');
  saveAppleSession(sid, musicUserToken, storefront);
  res.cookie(APPLE_SESSION_COOKIE_NAME, sid, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ connected: true, storefront });
});

app.post('/api/auth/apple/logout', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[APPLE_SESSION_COOKIE_NAME] as string | undefined;
  deleteAppleSession(sid);
  res.clearCookie(APPLE_SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

app.get('/api/apple-music/me/*path', async (req: Request, res: Response) => {
  const sid = req.cookies?.[APPLE_SESSION_COOKIE_NAME] as string | undefined;
  const session = getAppleSession(sid);
  const devToken = getCachedAppleDeveloperToken();
  if (!session || !devToken) {
    res.status(401).json({ error: 'Apple Music session not connected' });
    return;
  }

  const rawPath = req.originalUrl.replace(/^\/api\/apple-music/, '');
  const [pathname, queryStr] = rawPath.split('?');
  if (!pathname || !isSafeAppleMusicLibraryPath(pathname)) {
    res.status(400).json({ error: 'Unsupported Apple Music library endpoint' });
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const upstream = await fetch(
      `${APPLE_MUSIC_API_BASE}${pathname}${queryStr ? `?${queryStr}` : ''}`,
      {
        headers: {
          Authorization: `Bearer ${devToken.token}`,
          'Music-User-Token': session.musicUserToken,
        },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
  } catch {
    res.status(502).json({ error: 'Failed to reach Apple Music API' });
  }
});

interface RawItunesItem {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  primaryGenreName?: string;
  trackCount?: number;
}

app.get('/api/apple-music/catalog/search', async (req: Request, res: Response) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 160) : '';
  if (!q) {
    res.status(400).json({ error: 'Search query q is required' });
    return;
  }
  const parsedLimit = Number(req.query['limit'] ?? 12);
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(25, Math.round(parsedLimit))) : 12;
  const rawCountry = typeof req.query['country'] === 'string' ? req.query['country'].trim() : 'US';
  const country = /^[a-z]{2}$/i.test(rawCountry) ? rawCountry.toUpperCase() : 'US';

  try {
    const fetchItunes = async (entity: string, itemLimit: number): Promise<RawItunesItem[]> => {
      const params = new URLSearchParams({
        term: q,
        media: 'music',
        entity,
        country,
        limit: String(itemLimit),
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const resp = await fetch(`${ITUNES_API_BASE}/search?${params.toString()}`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!resp.ok) return [];
        const data = (await resp.json()) as { results?: RawItunesItem[] };
        return Array.isArray(data.results) ? data.results : [];
      } catch {
        clearTimeout(timer);
        return [];
      }
    };

    const [songRows, albumRows] = await Promise.all([
      fetchItunes('song', limit),
      fetchItunes('album', Math.min(10, limit)),
    ]);

    const tracks = songRows
      .filter((r) => r.trackId && r.trackName)
      .map((r) => ({
        id: String(r.trackId),
        title: r.trackName || 'Untitled',
        artist: r.artistName || 'Unknown Artist',
        artistId: String(r.artistId || '0'),
        album: r.collectionName || 'Single',
        albumId: String(r.collectionId || '0'),
        artworkUrl: upgradeAppleArtworkUrl(r.artworkUrl100 || r.artworkUrl60, 600),
        durationSec: Math.max(15, Math.round((r.trackTimeMillis || 180000) / 1000)),
        year: Number((r.releaseDate || '2024').slice(0, 4)) || 2024,
        genre: r.primaryGenreName || 'Apple Music',
        previewUrl: isTrustedPreviewUrl(r.previewUrl) ? r.previewUrl : null,
      }));

    const albums = albumRows
      .filter((r) => r.collectionId && r.collectionName)
      .map((r) => ({
        id: String(r.collectionId),
        title: r.collectionName || 'Album',
        artist: r.artistName || 'Unknown Artist',
        artistId: String(r.artistId || '0'),
        year: Number((r.releaseDate || '2024').slice(0, 4)) || 2024,
        genre: r.primaryGenreName || 'Apple Music',
        artworkUrl: upgradeAppleArtworkUrl(r.artworkUrl100 || r.artworkUrl60, 600),
        trackCount: r.trackCount ?? 0,
      }));

    // Derive clean artist cards with real hi-res artwork from matched songs & albums
    const artistMap = new Map<
      string,
      { id: string; name: string; genre: string; artworkUrl: string }
    >();
    for (const row of [...albums, ...tracks]) {
      if (!row.artistId || row.artistId === '0' || artistMap.has(row.artistId)) continue;
      artistMap.set(row.artistId, {
        id: row.artistId,
        name: row.artist,
        genre: row.genre,
        artworkUrl: row.artworkUrl,
      });
    }

    res.json({
      tracks,
      albums,
      artists: Array.from(artistMap.values()).slice(0, 10),
    });
  } catch (err) {
    console.error('Apple Music catalog search error:', err);
    res.status(502).json({ error: 'Failed to search Apple Music catalog' });
  }
});

app.get('/api/apple-music/catalog/albums/:id/tracks', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
  if (!APPLE_NUMERIC_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid Apple Music album ID' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const upstream = await fetch(
      `${ITUNES_API_BASE}/lookup?id=${encodeURIComponent(id)}&entity=song&limit=50`,
      { signal: controller.signal },
    );
    clearTimeout(timer);
    if (!upstream.ok) {
      res.status(upstream.status).json({ tracks: [] });
      return;
    }
    const data = (await upstream.json()) as { results?: RawItunesItem[] };
    const tracks = (data.results || [])
      .filter((r) => r.wrapperType === 'track' && r.trackId && r.trackName)
      .map((r) => ({
        id: String(r.trackId),
        title: r.trackName || 'Untitled',
        artist: r.artistName || 'Unknown Artist',
        artistId: String(r.artistId || '0'),
        album: r.collectionName || 'Album',
        albumId: String(r.collectionId || id),
        artworkUrl: upgradeAppleArtworkUrl(r.artworkUrl100 || r.artworkUrl60, 600),
        durationSec: Math.max(15, Math.round((r.trackTimeMillis || 180000) / 1000)),
        year: Number((r.releaseDate || '2024').slice(0, 4)) || 2024,
        genre: r.primaryGenreName || 'Apple Music',
        previewUrl: isTrustedPreviewUrl(r.previewUrl) ? r.previewUrl : null,
      }));
    res.json({ tracks });
  } catch {
    res.status(502).json({ error: 'Failed to load Apple Music album tracks' });
  }
});

app.get('/api/apple-music/catalog/artists/:id/top-tracks', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
  if (!APPLE_NUMERIC_ID_REGEX.test(id)) {
    res.status(400).json({ error: 'Invalid Apple Music artist ID' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const upstream = await fetch(
      `${ITUNES_API_BASE}/lookup?id=${encodeURIComponent(id)}&entity=song&limit=12`,
      { signal: controller.signal },
    );
    clearTimeout(timer);
    if (!upstream.ok) {
      res.status(upstream.status).json({ tracks: [] });
      return;
    }
    const data = (await upstream.json()) as { results?: RawItunesItem[] };
    const tracks = (data.results || [])
      .filter((r) => r.wrapperType === 'track' && r.trackId && r.trackName)
      .map((r) => ({
        id: String(r.trackId),
        title: r.trackName || 'Untitled',
        artist: r.artistName || 'Unknown Artist',
        artistId: String(r.artistId || id),
        album: r.collectionName || 'Single',
        albumId: String(r.collectionId || '0'),
        artworkUrl: upgradeAppleArtworkUrl(r.artworkUrl100 || r.artworkUrl60, 600),
        durationSec: Math.max(15, Math.round((r.trackTimeMillis || 180000) / 1000)),
        year: Number((r.releaseDate || '2024').slice(0, 4)) || 2024,
        genre: r.primaryGenreName || 'Apple Music',
        previewUrl: isTrustedPreviewUrl(r.previewUrl) ? r.previewUrl : null,
      }));
    res.json({ tracks });
  } catch {
    res.status(502).json({ error: 'Failed to load Apple Music artist tracks' });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SONARA server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
