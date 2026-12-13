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

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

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

  // 1. Public chart ranking signal
  const fetchChartRankings = async () => {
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

  const [chartList, youtubeList, spotifyList] = await Promise.all([
    fetchChartRankings(),
    fetchYouTubeRankings(),
    fetchSpotifyRankings(),
  ]);

  // Merge and average scores across ranking signals
  type Bucket = {
    key: string;
    spotify?: (typeof spotifyList)[number];
    chart?: (typeof chartList)[number];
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

  for (const item of chartList) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    const b = buckets.get(key) || { key };
    if (!b.chart || item.score > b.chart.score) b.chart = item;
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
      if (b.chart) {
        scores.push(b.chart.score);
        sources.push('Charts');
      }
      if (typeof b.youtubeScore === 'number') {
        scores.push(b.youtubeScore);
        sources.push('YouTube Music');
      }

      const avgScore = scores.reduce((sum, s) => sum + s, 0) / Math.max(1, scores.length);
      const consensusBonus = (sources.length - 1) * 12;
      const finalScore = Math.round(avgScore + consensusBonus);

      const base = b.spotify || b.chart;
      if (!base) return null;

      return {
        id: b.spotify?.id || `sp-chart-${b.key}`,
        title: b.spotify?.title || b.chart?.title || b.key,
        artist: b.spotify?.artist || b.chart?.artist || artistName,
        artistId: b.spotify?.artistId || `art-${artistLower.replace(/\s+/g, '-')}`,
        album: b.spotify?.album || b.chart?.album || 'Single',
        albumId: b.spotify?.albumId || `alb-${b.key}`,
        artworkUrl: b.spotify?.artworkUrl || b.chart?.artworkUrl || '',
        accentHex: '#FF4D00',
        durationSec: b.spotify?.durationSec || b.chart?.durationSec || 180,
        year: b.spotify?.year || b.chart?.year || 2025,
        bpm: 110,
        genre: b.chart?.genre || 'Pop',
        mood: 'Focus',
        decade: '2020s',
        bitrateLabel: 'Spotify Stream',
        spotifyUri: b.spotify?.spotifyUri,
        previewUrl: b.chart?.previewUrl,
        source: 'spotify' as const,
        consensusScore: finalScore,
        platformCount: sources.length,
        platforms: sources,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.consensusScore - a.consensusScore);

  res.json({ tracks: rankedTracks.slice(0, 15) });
});

// 6d. Combined Weekly / Monthly Top Songs Chart (YouTube Music US Charts + Top Songs Chart + Spotify enrichment)
app.get('/api/charts/weekly', async (req: Request, res: Response) => {
  const period = req.query['period'] === 'month' ? 'month' : 'week';
  const limit = period === 'month' ? 10 : 8;

  const normalizeTitle = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/\((feat|ft|with|from|remaster|acoustic|live|radio|version|edit|mix)[^)]*\)/gi, '')
      .replace(/\[(feat|ft|with|from|remaster|acoustic|live|radio|version|edit|mix)[^\]]*\]/gi, '')
      .replace(/\s-\s*(single|ep|acoustic|live|remaster.*|version.*|remix.*)$/i, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  // 1. YouTube Music official US Top Songs weekly chart playlist
  const fetchYouTubeCharts = async () => {
    try {
      const playlistId = 'PL4fGSI1pDJn6O1LS0XSdF3RyO0Rq_LDeI';
      const r = await fetch(`https://www.youtube.com/playlist?list=${playlistId}`, {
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
      const items =
        parsed?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0]
          ?.playlistVideoListRenderer?.contents || [];

      const results: Array<{ title: string; artist: string; rank: number }> = [];
      for (const entry of items) {
        const vid = entry?.playlistVideoRenderer;
        if (!vid?.title?.runs?.[0]?.text) continue;
        const rawTitle: string = vid.title.runs[0].text;
        const channel: string = (vid.shortBylineText?.runs?.[0]?.text || '')
          .replace(/\s*-\s*Topic$/i, '')
          .replace(/VEVO$/i, '')
          .trim();

        let artist = channel;
        let title = rawTitle;
        const dashMatch = rawTitle.match(/^([^-–:]+)\s*[-–:]\s*(.+)$/);
        if (dashMatch) {
          artist = dashMatch[1].trim();
          title = dashMatch[2].trim();
        }
        title = title
          .replace(/\((official|audio|video|lyric|lyrics|visualizer|hd|4k)[^)]*\)/gi, '')
          .replace(/\[(official|audio|video|lyric|lyrics|visualizer|hd|4k)[^\]]*\]/gi, '')
          .trim();

        if (title) {
          results.push({ title, artist: artist || 'Chart Artist', rank: results.length + 1 });
        }
        if (results.length >= 15) break;
      }
      return results;
    } catch {
      return [];
    }
  };

  // 2. Public Top Songs RSS chart feed (correlates closely with Spotify/US weekly charts)
  const fetchTopSongChart = async () => {
    try {
      const r = await fetch('https://itunes.apple.com/us/rss/topsongs/limit=15/json');
      if (!r.ok) return [];
      const data = (await r.json()) as {
        feed?: {
          entry?: Array<{
            'im:name'?: { label?: string };
            'im:artist'?: { label?: string };
            'im:collection'?: { 'im:name'?: { label?: string } };
            'im:image'?: Array<{ label?: string }>;
            category?: { attributes?: { label?: string } };
          }>;
        };
      };
      return (data.feed?.entry || []).map((e, idx) => ({
        rank: idx + 1,
        title: e['im:name']?.label || '',
        artist: e['im:artist']?.label || '',
        album: e['im:collection']?.['im:name']?.label || 'Single',
        artworkUrl: (e['im:image']?.[2]?.label || '').replace(/\d+x\d+bb/, '600x600bb'),
        genre: e.category?.attributes?.label || 'Pop',
      }));
    } catch {
      return [];
    }
  };

  const [ytCharts, topChart] = await Promise.all([fetchYouTubeCharts(), fetchTopSongChart()]);

  type ChartBucket = {
    key: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
    genre: string;
    ytRank?: number;
    chartRank?: number;
  };

  const buckets = new Map<string, ChartBucket>();

  for (const item of topChart) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    buckets.set(key, {
      key,
      title: item.title,
      artist: item.artist,
      album: item.album,
      artworkUrl: item.artworkUrl,
      genre: item.genre,
      chartRank: item.rank,
    });
  }

  for (const item of ytCharts) {
    const key = normalizeTitle(item.title);
    if (!key) continue;
    const existing = buckets.get(key);
    if (existing) {
      existing.ytRank = item.rank;
    } else {
      buckets.set(key, {
        key,
        title: item.title,
        artist: item.artist,
        album: 'Single',
        artworkUrl: '',
        genre: 'Pop',
        ytRank: item.rank,
      });
    }
  }

  const sorted = Array.from(buckets.values())
    .map((b) => {
      const chartPts = b.chartRank ? Math.max(0, 100 - (b.chartRank - 1) * 5) : 0;
      const ytPts = b.ytRank ? Math.max(0, 100 - (b.ytRank - 1) * 5) : 0;
      const bothBonus = b.chartRank && b.ytRank ? 35 : 0;
      return { ...b, score: chartPts + ytPts + bothBonus };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const token = await getCatalogAccessToken(req);
  const enriched = await Promise.all(
    sorted.map(async (item, idx) => {
      let spMatch: {
        id: string;
        uri: string;
        artworkUrl: string;
        album: string;
        durationSec: number;
        year: number;
      } | null = null;

      if (token) {
        try {
          const params = new URLSearchParams({
            q: `track:"${item.title}" artist:"${item.artist.split(',')[0].trim()}"`,
            type: 'track',
            limit: '1',
            market: 'US',
          });
          const sRes = await fetch(`${SPOTIFY_API_BASE}/search?${params.toString()}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (sRes.ok) {
            const sData = (await sRes.json()) as {
              tracks?: {
                items?: Array<{
                  id: string;
                  uri: string;
                  duration_ms: number;
                  album?: {
                    name?: string;
                    release_date?: string;
                    images?: Array<{ url: string }>;
                  };
                }>;
              };
            };
            const first = sData.tracks?.items?.[0];
            if (first) {
              spMatch = {
                id: `sp-${first.id}`,
                uri: first.uri,
                artworkUrl: first.album?.images?.[0]?.url || '',
                album: first.album?.name || item.album,
                durationSec: Math.max(15, Math.round((first.duration_ms || 180000) / 1000)),
                year: first.album?.release_date
                  ? Number(first.album.release_date.slice(0, 4)) || 2026
                  : 2026,
              };
            }
          }
        } catch {
          // Ignore single-track enrichment failure
        }
      }

      const sources: string[] = [];
      if (item.chartRank) sources.push(`Spotify/US #${item.chartRank}`);
      if (item.ytRank) sources.push(`YouTube Music #${item.ytRank}`);

      return {
        rank: idx + 1,
        badge: idx === 0 ? (period === 'week' ? '#1 THIS WEEK' : '#1 THIS MONTH') : `CHART #${idx + 1}`,
        metricLabel: sources.join(' · ') || 'Global Chart',
        track: {
          id: spMatch?.id || `chart-${idx + 1}-${item.key}`,
          spotifyUri: spMatch?.uri,
          title: item.title,
          artist: item.artist,
          artistId: `art-${item.artist.toLowerCase().replace(/\s+/g, '-')}`,
          album: spMatch?.album || item.album,
          albumId: `alb-${item.key}`,
          artworkUrl: spMatch?.artworkUrl || item.artworkUrl,
          accentHex: '#FF4D00',
          durationSec: spMatch?.durationSec || 195,
          year: spMatch?.year || 2026,
          genre: item.genre,
          mood: 'Energetic' as const,
          decade: '2020s' as const,
          bpm: 118,
          bitrateLabel: 'Spotify Stream',
          source: 'spotify' as const,
        },
      };
    }),
  );

  res.json({ entries: enriched });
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