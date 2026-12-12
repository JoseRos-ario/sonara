import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isSafeAppleMusicLibraryPath,
  normalizeApplePrivateKey,
  signAppleMusicDeveloperToken,
  upgradeAppleArtworkUrl,
} from './appleMusicHelpers';

test('signAppleMusicDeveloperToken produces a cryptographically valid ES256 JWT', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const escapedPem = privatePem.replace(/\n/g, '\\n');

  const { token, expiresAt } = signAppleMusicDeveloperToken({
    teamId: 'ABCDE12345',
    keyId: 'KEY1234567',
    privateKey: escapedPem,
    ttlSec: 1800,
    nowSec: 1700000000,
  });

  const parts = token.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY1234567');
  assert.equal(payload.iss, 'ABCDE12345');
  assert.equal(payload.iat, 1700000000);
  assert.equal(payload.exp, 1700001800);
  assert.equal(expiresAt, 1700001800 * 1000);

  const sig = Buffer.from(parts[2], 'base64url');
  const verified = crypto.verify(
    'sha256',
    Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    sig,
  );
  assert.equal(verified, true);
});

test('normalizeApplePrivateKey unescapes env newlines cleanly', () => {
  const normalized = normalizeApplePrivateKey('"-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----"');
  assert.equal(normalized, '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----');
});

test('upgradeAppleArtworkUrl upscales trusted Apple CDN artwork and rejects untrusted hosts', () => {
  assert.equal(
    upgradeAppleArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg', 600),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg',
  );
  assert.equal(
    upgradeAppleArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/{w}x{h}bb.jpg', 500),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/500x500bb.jpg',
  );
  assert.equal(upgradeAppleArtworkUrl('javascript:alert(1)'), '');
  assert.equal(upgradeAppleArtworkUrl('https://evil.example.com/100x100bb.jpg'), '');
});

test('isSafeAppleMusicLibraryPath enforces strict allowlist and blocks traversal', () => {
  assert.equal(isSafeAppleMusicLibraryPath('/me/library/playlists'), true);
  assert.equal(isSafeAppleMusicLibraryPath('/me/library/playlists/p.abc123/tracks'), true);
  assert.equal(isSafeAppleMusicLibraryPath('/me/library/songs'), true);
  assert.equal(isSafeAppleMusicLibraryPath('/me/library/playlists/../../admin'), false);
  assert.equal(isSafeAppleMusicLibraryPath('/catalog/us/songs'), false);
});
