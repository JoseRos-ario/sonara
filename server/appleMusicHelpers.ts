import crypto from 'node:crypto';

export const APPLE_SESSION_COOKIE_NAME = 'sonara_apple_session';

export interface AppleMusicSessionEntry {
  musicUserToken: string;
  storefront: string;
  createdAt: number;
}

const globalForApple = globalThis as unknown as {
  __sonaraAppleSessions?: Map<string, AppleMusicSessionEntry>;
  __sonaraAppleDevToken?: { token: string; expiresAt: number } | null;
};

const appleSessionStore = (globalForApple.__sonaraAppleSessions ??= new Map());

export function saveAppleSession(
  sessionId: string,
  musicUserToken: string,
  storefront = 'us',
): void {
  appleSessionStore.set(sessionId, {
    musicUserToken,
    storefront: /^[a-z]{2}$/i.test(storefront) ? storefront.toLowerCase() : 'us',
    createdAt: Date.now(),
  });
}

export function getAppleSession(sessionId: string | undefined): AppleMusicSessionEntry | null {
  if (!sessionId) return null;
  return appleSessionStore.get(sessionId) ?? null;
}

export function deleteAppleSession(sessionId: string | undefined): void {
  if (!sessionId) return;
  appleSessionStore.delete(sessionId);
}

/**
 * Normalizes a PEM private key stored in an environment variable
 * (converts literal "\n" escape sequences into actual newlines).
 */
export function normalizeApplePrivateKey(raw: string): string {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return '';
  return trimmed.replace(/\\n/g, '\n');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export interface AppleDeveloperTokenConfig {
  teamId: string;
  keyId: string;
  privateKey: string;
  ttlSec?: number;
  nowSec?: number;
}

/**
 * Generates an ES256-signed Apple Music Developer Token (JWT) strictly on the server
 * using Node's native crypto module (RFC 7515 IEEE P1363 raw R||S signature).
 */
export function signAppleMusicDeveloperToken(config: AppleDeveloperTokenConfig): {
  token: string;
  expiresAt: number;
} {
  const teamId = config.teamId.trim();
  const keyId = config.keyId.trim();
  const privateKey = normalizeApplePrivateKey(config.privateKey);
  if (!teamId || !keyId || !privateKey) {
    throw new Error('Missing Apple Music developer credentials');
  }

  // Clamp token lifetime between 5 minutes and 6 hours (Apple allows up to 180 days; shorter is safer)
  const ttlSec = Math.max(300, Math.min(6 * 3600, Math.round(config.ttlSec ?? 3600)));
  const iat = Math.floor(config.nowSec ?? Date.now() / 1000);
  const exp = iat + ttlSec;

  const header = base64UrlEncode(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const payload = base64UrlEncode(JSON.stringify({ iss: teamId, iat, exp }));
  const signingInput = `${header}.${payload}`;

  const signature = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });

  return {
    token: `${signingInput}.${base64UrlEncode(signature)}`,
    expiresAt: exp * 1000,
  };
}

export function getAppleMusicCredentials() {
  const teamId = (process.env['APPLE_MUSIC_TEAM_ID'] || '').trim();
  const keyId = (process.env['APPLE_MUSIC_KEY_ID'] || '').trim();
  const privateKey = normalizeApplePrivateKey(process.env['APPLE_MUSIC_PRIVATE_KEY'] || '');
  return {
    teamId,
    keyId,
    privateKey,
    configured: Boolean(teamId && keyId && privateKey),
  };
}

export function getCachedAppleDeveloperToken(): { token: string; expiresAt: number } | null {
  const creds = getAppleMusicCredentials();
  if (!creds.configured) return null;

  const cached = globalForApple.__sonaraAppleDevToken;
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return cached;
  }

  try {
    const fresh = signAppleMusicDeveloperToken({
      teamId: creds.teamId,
      keyId: creds.keyId,
      privateKey: creds.privateKey,
      ttlSec: 3600,
    });
    globalForApple.__sonaraAppleDevToken = fresh;
    return fresh;
  } catch {
    return null;
  }
}

/**
 * Upgrades Apple/iTunes 100x100 artwork URLs or MusicKit `{w}x{h}` templates to crisp 600x600 HTTPS URLs.
 */
export function upgradeAppleArtworkUrl(rawUrl: unknown, size = 600): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const replaced = rawUrl
      .trim()
      .replace(/\{w\}/g, String(size))
      .replace(/\{h\}/g, String(size))
      .replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i, `/${size}x${size}bb.$1`);
    const parsed = new URL(replaced);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('.mzstatic.com') ||
      host.endsWith('.apple.com') ||
      host === 'mzstatic.com'
    ) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

const ALLOWED_APPLE_ME_PREFIXES = [
  '/me/storefront',
  '/me/library/playlists',
  '/me/library/songs',
  '/me/library/albums',
  '/me/recent/played/tracks',
];

export function isSafeAppleMusicLibraryPath(subPath: string): boolean {
  if (!subPath.startsWith('/') || subPath.includes('..') || subPath.includes('//')) {
    return false;
  }
  return ALLOWED_APPLE_ME_PREFIXES.some(
    (prefix) => subPath === prefix || subPath.startsWith(`${prefix}/`),
  );
}
