import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKineticLineLayout,
  buildSpecializedGenrePlaylists,
  buildTopSongsByGenre,
  computeEqBandsFromMacros,
  computeGenreAffinities,
  computeReactiveAudioFrame,
  computeWordProgress,
  dedupeById,
  exportThemeCode,
  filterAndSortTracks,
  findActiveLyricIndex,
  formatDuration,
  getSpokenWordState,
  importThemeCode,
  isWaitingForVocals,
  mergeUniqueById,
  parseLrc,
  reorderQueue,
  sampleLogSpectrum,
  sanitizeThemeConfig,
  selectSongsOfThePeriod,
} from './musicLogic';
import {
  consumeOAuthState,
  createOAuthState,
  generatePkcePair,
  isAllowedRequestOrigin,
} from '../../server/oauthHelpers';
import type { ThemeConfig, Track } from '../types/music';

test('formatDuration formats seconds into m:ss safely', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(243.9), '4:03');
  assert.equal(formatDuration(-5), '0:00');
});

test('parseLrc parses synchronized lines, [offset], instrumental breaks, and word timings', () => {
  const sample = `[offset:500]
[00:05.50] Chrome horizon waking slow
[00:08.50]
[00:15.50] Neon static in the snow
[00:22.50] Every pulse begins to glow`;
  const lines = parseLrc(sample, 180);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].timeSec, 5);
  assert.equal(lines[0].endSec, 8);
  assert.equal(lines[0].text, 'Chrome horizon waking slow');
  assert.equal(lines[0].words.length, 4);
  assert.ok(lines[0].words[0].startSec >= 5);
  assert.ok(lines[0].words[3].endSec <= 8);
});

test('findActiveLyricIndex locates exact active lyric line with sync offset and word progress', () => {
  const lines = parseLrc('[00:04.00] Line one\n[00:10.00] Line two\n[00:18.00] Line three', 60);
  assert.equal(findActiveLyricIndex(lines, 1.5), -1);
  assert.equal(findActiveLyricIndex(lines, 4.0), 0);
  assert.equal(findActiveLyricIndex(lines, 9.9), 0);
  assert.equal(findActiveLyricIndex(lines, 10.1), 1);
  assert.equal(findActiveLyricIndex(lines, 25.0), 2);
  // Positive offset shifts lyrics earlier (e.g., at 8.5s with +2.0s offset -> 10.5s -> line 1)
  assert.equal(findActiveLyricIndex(lines, 8.5, 2.0), 1);
  assert.equal(findActiveLyricIndex(lines, 10.5, -1.0), 0);

  const firstWord = lines[0].words[0];
  assert.equal(computeWordProgress(firstWord, firstWord.startSec - 0.5), 0);
  assert.equal(computeWordProgress(firstWord, firstWord.endSec + 0.5), 1);
  const mid = (firstWord.startSec + firstWord.endSec) / 2;
  assert.ok(Math.abs(computeWordProgress(firstWord, mid) - 0.5) < 0.05);
});

test('reorderQueue moves track immutably without losing elements', () => {
  const original = ['a', 'b', 'c', 'd'];
  const next = reorderQueue(original, 0, 2);
  assert.deepEqual(next, ['b', 'c', 'a', 'd']);
  assert.deepEqual(original, ['a', 'b', 'c', 'd']);
});

test('computeEqBandsFromMacros clamps gains within [-12, 12] dB', () => {
  const base = [10, 8, 6, 0, 0, 0, 0, -6, -8, -10];
  const boosted = computeEqBandsFromMacros(base, 6, 2, -6);
  assert.equal(boosted.length, 10);
  assert.equal(boosted[0], 12);
  assert.equal(boosted[9], -12);
});

test('filterAndSortTracks filters by query, genre, and mood', () => {
  const sampleTracks: Track[] = [
    {
      id: '1',
      title: 'Midnight Glass',
      artist: 'Kora Vane',
      artistId: 'a1',
      album: 'Nocturne',
      albumId: 'al1',
      artworkUrl: '/a.jpg',
      accentHex: '#FF4D00',
      durationSec: 210,
      year: 2025,
      genre: 'Electronic',
      mood: 'Late Night',
      decade: '2020s',
      bpm: 118,
      bitrateLabel: '24-bit / 96 kHz',
      source: 'sonara',
    },
    {
      id: '2',
      title: 'Amber Prism',
      artist: 'Soren Hale',
      artistId: 'a2',
      album: 'Solar Drift',
      albumId: 'al2',
      artworkUrl: '/b.jpg',
      accentHex: '#D97706',
      durationSec: 260,
      year: 2023,
      genre: 'Ambient Jazz',
      mood: 'Focus',
      decade: '2020s',
      bpm: 92,
      bitrateLabel: '24-bit / 96 kHz',
      source: 'sonara',
    },
  ];
  assert.equal(filterAndSortTracks(sampleTracks, { query: 'kora' }).length, 1);
  assert.equal(filterAndSortTracks(sampleTracks, { mood: 'Focus' })[0].id, '2');
  assert.equal(filterAndSortTracks(sampleTracks, { sortBy: 'duration' })[0].id, '2');
});

test('theme sanitization and share code round-trip preserve valid styling', () => {
  const baseTheme: ThemeConfig = {
    id: 'graphite',
    name: 'Studio Graphite',
    mode: 'dark',
    accentColor: '#FF4D00',
    bgColor: '#0C0D10',
    surfaceColor: '#14161B',
    glassOpacity: 0.72,
    blurIntensity: 18,
    cornerRadius: 14,
    cardShape: 'balanced',
    fontFamily: 'jakarta',
  };
  const sanitized = sanitizeThemeConfig(
    { accentColor: 'javascript:alert(1)', cornerRadius: 999 },
    baseTheme,
  );
  assert.equal(sanitized.accentColor, '#FF4D00');
  assert.equal(sanitized.cornerRadius, 28);

  const code = exportThemeCode(baseTheme);
  const imported = importThemeCode(code, baseTheme);
  assert.ok(imported);
  assert.equal(imported.accentColor, '#FF4D00');
  assert.equal(imported.name, 'Studio Graphite');
});

test('Spotify PKCE OAuth state creation and single-use browser-bound consumption', () => {
  const pkce = generatePkcePair();
  assert.ok(pkce.codeVerifier.length >= 43);
  assert.ok(pkce.codeChallenge.length >= 43);
  assert.notEqual(pkce.codeVerifier, pkce.codeChallenge);

  const { state, nonce, codeChallenge } = createOAuthState();
  assert.ok(codeChallenge.length >= 43);

  // Wrong nonce must fail and consume state
  const bad = consumeOAuthState(state, 'wrong-nonce');
  assert.equal(bad.valid, false);

  // Valid pair succeeds once and rejects replay
  const { state: s2, nonce: n2 } = createOAuthState();
  const ok = consumeOAuthState(s2, n2);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.ok(ok.codeVerifier.length >= 43);
  }
  const replay = consumeOAuthState(s2, n2);
  assert.equal(replay.valid, false);
  assert.equal(isAllowedRequestOrigin('https://evil.example.com'), false);
});

test('dedupeById and mergeUniqueById eliminate duplicate Spotify IDs within incoming batches and across state', () => {
  const existing = [
    { id: 'sonara-1', name: 'Local' },
    { id: 'sp-existing', name: 'Existing Spotify' },
  ];
  // Simulates Liked Songs + Recently Played containing overlapping & repeated Spotify track IDs
  const incoming = [
    { id: 'sp-4XYNnzLHxCd6Lx61z67uHv', name: 'Track A (liked)' },
    { id: 'sp-7t3Xdbufg7q2onVsR8RBdY', name: 'Track B (liked)' },
    { id: 'sp-4XYNnzLHxCd6Lx61z67uHv', name: 'Track A (recently played)' },
    { id: 'sp-7t3Xdbufg7q2onVsR8RBdY', name: 'Track B (recently played)' },
    { id: 'sp-existing', name: 'Duplicate of existing' },
  ];

  const deduped = dedupeById(incoming);
  assert.deepEqual(
    deduped.map((x) => x.id),
    ['sp-4XYNnzLHxCd6Lx61z67uHv', 'sp-7t3Xdbufg7q2onVsR8RBdY', 'sp-existing'],
  );

  const merged = mergeUniqueById(incoming, existing);
  assert.deepEqual(
    merged.map((x) => x.id),
    ['sp-4XYNnzLHxCd6Lx61z67uHv', 'sp-7t3Xdbufg7q2onVsR8RBdY', 'sonara-1', 'sp-existing'],
  );

  // Returns exact same reference when no new unique items exist
  const unchanged = mergeUniqueById([{ id: 'sp-existing', name: 'Dup' }], existing);
  assert.strictEqual(unchanged, existing);
});

test('computeReactiveAudioFrame silences when paused and responds to beat transients and track identity', () => {
  const paused = computeReactiveAudioFrame({
    trackId: 'sp-track-1',
    bpm: 120,
    currentTimeSec: 12.0,
    isPlaying: false,
  });
  assert.equal(paused.bass, 0);
  assert.equal(paused.beatPulse, 0);
  assert.ok(paused.freq.every((v) => v === 0));
  assert.ok(paused.wave.every((v) => v === 128));

  // At 120 BPM (2 beats/sec), t = 4.0s is an exact downbeat (beat 0 of bar 2), t = 4.4s is late decay
  const downbeat = computeReactiveAudioFrame({
    trackId: 'sp-track-1',
    bpm: 120,
    currentTimeSec: 4.0,
    isPlaying: true,
  });
  const decay = computeReactiveAudioFrame({
    trackId: 'sp-track-1',
    bpm: 120,
    currentTimeSec: 4.4,
    isPlaying: true,
  });
  assert.ok(downbeat.beatPulse > decay.beatPulse, 'downbeat pulse should exceed late-beat decay');
  assert.ok(downbeat.bass > decay.bass, 'bass energy should spike on downbeats');

  // Different tracks produce different spectral profiles even at identical timestamps
  const otherTrack = computeReactiveAudioFrame({
    trackId: 'sp-track-different-999',
    bpm: 120,
    currentTimeSec: 4.0,
    isPlaying: true,
  });
  const diffCount = downbeat.freq.reduce((acc, v, i) => acc + (v !== otherTrack.freq[i] ? 1 : 0), 0);
  assert.ok(diffCount > 20, 'distinct tracks should generate distinct spectral signatures');
});

test('sampleLogSpectrum spreads musical low-mid FFT bins across the full bar width', () => {
  const linear = new Uint8Array(512);
  // Typical musical energy concentrated in bins 2..45 (~90 Hz - 2 kHz)
  for (let b = 2; b <= 45; b++) {
    linear[b] = 190;
  }
  const bars = sampleLogSpectrum(linear, 64);
  assert.equal(bars.length, 64);
  // Musical mid bins around bin 20-40 should illuminate bars well past the center of the spectrum
  assert.ok(bars[10] > 0.5, 'low-mid bars should have strong energy');
  assert.ok(bars[34] > 0.5, 'center vocal/chord bars should have strong energy');
  assert.ok(bars[63] <= 0.05, 'silent ultrasonic band should remain quiet');
});

test('buildKineticLineLayout composes mixed italic-serif & geometric-sans tiers cleanly', () => {
  const mk = (tokens: string[]) =>
    tokens.map((text, i) => ({ text, startSec: i, endSec: i + 1 }));

  // 3-word phrase matching the reference poster ("NLE, top / shotta")
  const trio = buildKineticLineLayout(mk(['NLE,', 'top', 'shotta']));
  assert.deepEqual(
    trio.lead.map((t) => [t.word.text, t.face]),
    [
      ['NLE,', 'serif-italic'],
      ['top', 'sans-heavy'],
    ],
  );
  assert.deepEqual(
    trio.hero.map((t) => [t.word.text, t.face]),
    [['shotta', 'serif-italic']],
  );

  // Single word becomes hero italic serif
  const solo = buildKineticLineLayout(mk(['Echo']));
  assert.equal(solo.lead.length, 0);
  assert.equal(solo.hero.length, 1);
  assert.equal(solo.hero[0].face, 'serif-italic');

  // Longer line splits cleanly with last word as hero italic serif
  const longLine = buildKineticLineLayout(
    mk(['Amber', 'horizon', 'ripples', 'through', 'the', 'midnight', 'dark']),
  );
  assert.ok(longLine.lead.length >= 4);
  assert.equal(longLine.hero[longLine.hero.length - 1].word.text, 'dark');
  assert.equal(longLine.hero[longLine.hero.length - 1].face, 'serif-italic');
});

test('getSpokenWordState and isWaitingForVocals reveal words only when spoken and clear during breaks', () => {
  const word = { text: 'shotta', startSec: 12.0, endSec: 12.8 };
  assert.equal(getSpokenWordState(word, 11.5), 'hidden');
  assert.equal(getSpokenWordState(word, 11.97), 'speaking'); // within 40ms perceptual lead-in
  assert.equal(getSpokenWordState(word, 12.3), 'speaking');
  assert.equal(getSpokenWordState(word, 12.9), 'spoken');

  const lines = parseLrc('[00:08.00]First line here\n[00:24.00]After instrumental break', 60);
  // Before first lyric cue -> waiting for vocals
  assert.equal(isWaitingForVocals(lines, -1, 3.0), true);
  // During first line -> vocals active
  assert.equal(isWaitingForVocals(lines, 0, 9.0), false);
  // Long instrumental gap after line 0 ends (~13.5s) and before line 1 (24.0s) -> waiting for vocals
  assert.equal(isWaitingForVocals(lines, 0, 18.0), true);
  // Second line starts -> vocals active again
  assert.equal(isWaitingForVocals(lines, 1, 24.1), false);
});

test('computeGenreAffinities, specialized genre playlists, and weekly/monthly charts adapt dynamically to listening history', () => {
  const sampleTracks: Track[] = [
    {
      id: 't1',
      title: 'Midnight Pulse',
      artist: 'Kora',
      artistId: 'a1',
      album: 'Alb1',
      albumId: 'al1',
      artworkUrl: '/a.jpg',
      accentHex: '#FF4D00',
      durationSec: 200,
      year: 2026,
      genre: 'Electronic',
      mood: 'Late Night',
      decade: '2020s',
      bpm: 120,
      bitrateLabel: 'FLAC',
      isNewRelease: true,
      isTrending: true,
      source: 'sonara',
    },
    {
      id: 't2',
      title: 'Brass Mist',
      artist: 'Soren',
      artistId: 'a2',
      album: 'Alb2',
      albumId: 'al2',
      artworkUrl: '/b.jpg',
      accentHex: '#EAB308',
      durationSec: 240,
      year: 2025,
      genre: 'Ambient Jazz',
      mood: 'Focus',
      decade: '2020s',
      bpm: 84,
      bitrateLabel: 'FLAC',
      isHiddenGem: true,
      source: 'sonara',
    },
    {
      id: 't3',
      title: 'Gold Keys',
      artist: 'Soren',
      artistId: 'a2',
      album: 'Alb2',
      albumId: 'al2',
      artworkUrl: '/c.jpg',
      accentHex: '#EAB308',
      durationSec: 210,
      year: 2025,
      genre: 'Ambient Jazz',
      mood: 'Focus',
      decade: '2020s',
      bpm: 88,
      bitrateLabel: 'FLAC',
      isTrending: true,
      source: 'sonara',
    },
    {
      id: 't4',
      title: 'Velvet Tide',
      artist: 'Mira',
      artistId: 'a3',
      album: 'Alb3',
      albumId: 'al3',
      artworkUrl: '/d.jpg',
      accentHex: '#38BDF8',
      durationSec: 220,
      year: 2026,
      genre: 'Dream Pop',
      mood: 'Euphoric',
      decade: '2020s',
      bpm: 98,
      bitrateLabel: 'FLAC',
      isNewRelease: true,
      source: 'sonara',
    },
  ];

  const history = [
    { trackId: 't2', playedAt: 'Now', durationListenedSec: 120 },
    { trackId: 't3', playedAt: '5m ago', durationListenedSec: 95 },
    { trackId: 't2', playedAt: '10m ago', durationListenedSec: 100 },
  ];
  const likes = new Set<string>(['t2']);

  const affinities = computeGenreAffinities(sampleTracks, history, likes, ['Electronic']);
  assert.equal(affinities[0].genre, 'Ambient Jazz');
  assert.equal(
    affinities.reduce((sum, a) => sum + a.sharePercent, 0),
    100,
    'genre affinity shares should sum cleanly to 100%',
  );

  const mixes = buildSpecializedGenrePlaylists(sampleTracks, affinities, likes, 3);
  assert.equal(mixes[0].genre, 'Ambient Jazz');
  assert.equal(mixes[0].title, 'Ambient Jazz Sessions');
  assert.ok(mixes[0].tracks.length >= 2);

  const weekChart = selectSongsOfThePeriod(sampleTracks, history, likes, affinities, 'week', 4);
  const monthChart = selectSongsOfThePeriod(sampleTracks, history, likes, affinities, 'month', 4);
  assert.equal(weekChart.length, 4);
  assert.equal(monthChart.length, 4);
  assert.equal(weekChart[0].badge, '#1 This Week');
  assert.equal(monthChart[0].badge, '#1 This Month');
  assert.equal(monthChart[0].track.id, 't2', 'most replayed + liked gem should lead Monthly chart');

  const topJazz = buildTopSongsByGenre(sampleTracks, 'Ambient Jazz', history, likes, 5);
  assert.equal(topJazz.length, 2);
  assert.equal(topJazz[0].track.id, 't2');
  assert.equal(topJazz[0].badge, '#1 in Genre');
});


