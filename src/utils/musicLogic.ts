import type { LyricLine, LyricWord, Playlist, ThemeConfig, Track } from '../types/music';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function estimateSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z']/g, '');
  if (!clean) return 1;
  const vowelGroups = clean.match(/[aeiouy]+/g);
  let count = vowelGroups ? vowelGroups.length : 1;
  if (clean.length > 3 && clean.endsWith('e') && !clean.endsWith('le')) {
    count = Math.max(1, count - 1);
  }
  return clamp(count, 1, 5);
}

function getPunctuationHoldWeight(word: string): number {
  if (/[.!?…]$/.test(word)) return 0.45;
  if (/[,;:—–-]$/.test(word)) return 0.25;
  return 0;
}

function buildWordsForLine(text: string, startSec: number, endSec: number): LyricWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalDuration = Math.max(0.35, endSec - startSec);

  const weights = tokens.map((word) => {
    const syllables = estimateSyllables(word);
    const charFactor = Math.sqrt(Math.max(1, word.replace(/[^\w]/g, '').length));
    const pauseBonus = getPunctuationHoldWeight(word);
    return Math.max(0.65, syllables * 0.8 + charFactor * 0.28 + pauseBonus);
  });

  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  let cursor = startSec;

  return tokens.map((word, index) => {
    const slice = totalDuration * (weights[index] / totalWeight);
    const wordStart = cursor;
    const wordEnd = index === tokens.length - 1 ? startSec + totalDuration : cursor + slice;
    cursor = wordEnd;
    return {
      text: word,
      startSec: Number(wordStart.toFixed(3)),
      endSec: Number(wordEnd.toFixed(3)),
    };
  });
}

export function parseLrc(lrcText: string, trackDurationSec = 240): LyricLine[] {
  if (!lrcText || typeof lrcText !== 'string') return [];

  // Parse LRC [offset:+/-ms] metadata header if present (positive shifts lyrics earlier)
  let offsetSec = 0;
  const offsetMatch = lrcText.match(/\[offset:\s*([+-]?\d+)\s*\]/i);
  if (offsetMatch) {
    const parsedMs = Number(offsetMatch[1]);
    if (Number.isFinite(parsedMs)) {
      offsetSec = parsedMs / 1000;
    }
  }

  const rawRows: { timeSec: number; text: string; isBreak: boolean }[] = [];
  const lineRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    lineRegex.lastIndex = 0;

    while ((match = lineRegex.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] || '0';
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      const adjusted = Math.max(0, mins * 60 + secs + frac - offsetSec);
      timestamps.push(adjusted);
    }

    if (timestamps.length === 0) continue;
    const lyricText = trimmed.replace(lineRegex, '').trim();

    for (const timeSec of timestamps) {
      rawRows.push({
        timeSec,
        text: lyricText,
        isBreak: lyricText.length === 0,
      });
    }
  }

  rawRows.sort((a, b) => a.timeSec - b.timeSec);

  const lines: LyricLine[] = [];
  for (let idx = 0; idx < rawRows.length; idx++) {
    const row = rawRows[idx];
    if (row.isBreak) continue;

    // Next timestamp (including an explicit empty instrumental break marker) bounds this line
    const nextTime =
      idx < rawRows.length - 1
        ? rawRows[idx + 1].timeSec
        : Math.max(row.timeSec + 4, trackDurationSec);

const tokens = row.text.split(/\s+/).filter(Boolean);
    const totalSyllables = tokens.reduce((sum, w) => sum + estimateSyllables(w), 0);
    // Pace by syllables/words and cap before long instrumental gaps so highlights don't linger
    const naturalDuration = clamp(totalSyllables * 0.28 + tokens.length * 0.12 + 0.35, 1.1, 6.2);
    const availableGap = Math.max(0.5, nextTime - row.timeSec);
    const lineEndSec =
      row.timeSec + Math.min(availableGap, Math.max(naturalDuration, Math.min(availableGap, 4.8)));

    lines.push({
      id: `lrc-${lines.length}-${Math.round(row.timeSec * 100)}`,
      timeSec: Number(row.timeSec.toFixed(3)),
      endSec: Number(lineEndSec.toFixed(3)),
      text: row.text,
      words: buildWordsForLine(row.text, row.timeSec, lineEndSec),
    });
  }

  return lines;
}

export function findActiveLyricIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  offsetSec = 0,
): number {
  if (lines.length === 0) return -1;
  const effectiveTime = currentTimeSec + offsetSec;
  if (effectiveTime < lines[0].timeSec) return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let result = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeSec <= effectiveTime) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return result;
}

export function computeWordProgress(word: LyricWord, effectiveTimeSec: number): number {
  if (effectiveTimeSec <= word.startSec) return 0;
  if (effectiveTimeSec >= word.endSec) return 1;
  const span = Math.max(0.05, word.endSec - word.startSec);
  return clamp((effectiveTimeSec - word.startSec) / span, 0, 1);
}

/**
 * Unifies playback time, user sync offset, and a subtle perceptual lead-in
 * so Live Lyrics, Karaoke, and Big-Screen stages stay aligned.
 */
export function getEffectiveLyricTime(
  currentTimeSec: number,
  syncOffsetSec = 0,
  visualLeadInSec = 0.04,
): number {
  return Math.max(0, currentTimeSec + syncOffsetSec + visualLeadInSec);
}

export function reorderQueue<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items.slice();
  }
  const copy = items.slice();
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function shuffleTracks<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export function mergeUniqueById<T extends { id: string }>(incoming: T[], existing: T[]): T[] {
  const seen = new Set<string>(existing.map((item) => item.id));
  const fresh: T[] = [];
  for (const item of incoming) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    fresh.push(item);
  }
  if (fresh.length === 0) return existing;
  return [...fresh, ...existing];
}

export function computeEqBandsFromMacros(
  baseBands: number[],
  bass: number,
  mids: number,
  treble: number,
): number[] {
  const safeBase =
    baseBands.length === 10 ? baseBands : Array.from({ length: 10 }, () => 0);

  return safeBase.map((gain, idx) => {
    let offset = 0;
    if (idx <= 2) {
      offset = bass * (1 - idx * 0.18);
    } else if (idx >= 3 && idx <= 6) {
      offset = mids * 0.85;
    } else {
      offset = treble * (0.7 + (idx - 7) * 0.15);
    }
    return Number(clamp(gain + offset, -12, 12).toFixed(1));
  });
}

export interface TrackFilterOptions {
  query?: string;
  genre?: string;
  mood?: string;
  decade?: string;
  sortBy?: 'title' | 'artist' | 'duration' | 'year' | 'bpm';
}

export function filterAndSortTracks(tracks: Track[], opts: TrackFilterOptions): Track[] {
  const q = (opts.query || '').trim().toLowerCase();

  const filtered = tracks.filter((track) => {
    if (opts.genre && opts.genre !== 'All' && track.genre !== opts.genre) return false;
    if (opts.mood && opts.mood !== 'All' && track.mood !== opts.mood) return false;
    if (opts.decade && opts.decade !== 'All' && track.decade !== opts.decade) return false;
    if (!q) return true;
    return (
      track.title.toLowerCase().includes(q) ||
      track.artist.toLowerCase().includes(q) ||
      track.album.toLowerCase().includes(q) ||
      track.genre.toLowerCase().includes(q) ||
      track.mood.toLowerCase().includes(q)
    );
  });

  const sorted = filtered.slice();
  switch (opts.sortBy) {
    case 'artist':
      sorted.sort((a, b) => a.artist.localeCompare(b.artist));
      break;
    case 'duration':
      sorted.sort((a, b) => b.durationSec - a.durationSec);
      break;
    case 'year':
      sorted.sort((a, b) => b.year - a.year);
      break;
    case 'bpm':
      sorted.sort((a, b) => b.bpm - a.bpm);
      break;
    case 'title':
    default:
      sorted.sort((a, b) => a.title.localeCompare(b.title));
      break;
  }
  return sorted;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(hex: string): boolean {
  return HEX_COLOR_RE.test(hex);
}

export function sanitizeThemeConfig(theme: Partial<ThemeConfig>, fallback: ThemeConfig): ThemeConfig {
  const mode = theme.mode === 'dark' || theme.mode === 'light' || theme.mode === 'amoled'
    ? theme.mode
    : fallback.mode;
  const cardShape = theme.cardShape === 'sharp' || theme.cardShape === 'balanced' || theme.cardShape === 'soft'
    ? theme.cardShape
    : fallback.cardShape;
  const fontFamily =
    theme.fontFamily === 'jakarta' ||
    theme.fontFamily === 'outfit' ||
    theme.fontFamily === 'fraunces' ||
    theme.fontFamily === 'mono'
      ? theme.fontFamily
      : fallback.fontFamily;

  return {
    id: (theme.id || fallback.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || fallback.id,
    name: (theme.name || fallback.name).trim().slice(0, 60) || fallback.name,
    mode,
    accentColor: isValidHexColor(theme.accentColor || '') ? theme.accentColor! : fallback.accentColor,
    bgColor: isValidHexColor(theme.bgColor || '') ? theme.bgColor! : fallback.bgColor,
    surfaceColor: isValidHexColor(theme.surfaceColor || '') ? theme.surfaceColor! : fallback.surfaceColor,
    glassOpacity: Number(clamp(Number(theme.glassOpacity ?? fallback.glassOpacity), 0, 1).toFixed(2)),
    blurIntensity: Math.round(clamp(Number(theme.blurIntensity ?? fallback.blurIntensity), 0, 32)),
    cornerRadius: Math.round(clamp(Number(theme.cornerRadius ?? fallback.cornerRadius), 0, 28)),
    cardShape,
    fontFamily,
    isBuiltIn: Boolean(theme.isBuiltIn),
  };
}

export function exportThemeCode(theme: ThemeConfig): string {
  const payload = {
    v: 1,
    name: theme.name,
    mode: theme.mode,
    accentColor: theme.accentColor,
    bgColor: theme.bgColor,
    surfaceColor: theme.surfaceColor,
    glassOpacity: theme.glassOpacity,
    blurIntensity: theme.blurIntensity,
    cornerRadius: theme.cornerRadius,
    cardShape: theme.cardShape,
    fontFamily: theme.fontFamily,
  };
  const json = JSON.stringify(payload);
  return `SONARA-THEME:${btoa(unescape(encodeURIComponent(json)))}`;
}

export function importThemeCode(code: string, fallback: ThemeConfig): ThemeConfig | null {
  try {
    const trimmed = code.trim();
    if (!trimmed.startsWith('SONARA-THEME:')) return null;
    const raw = trimmed.slice('SONARA-THEME:'.length);
    const json = decodeURIComponent(escape(atob(raw)));
    const parsed = JSON.parse(json) as Partial<ThemeConfig>;
    return sanitizeThemeConfig(
      {
        ...parsed,
        id: `imported-${Date.now()}`,
        isBuiltIn: false,
      },
      fallback,
    );
  } catch {
    return null;
  }
}

export function getContrastTextForHex(hex: string): '#FFFFFF' | '#0C0D10' {
  if (!isValidHexColor(hex)) return '#FFFFFF';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0C0D10' : '#FFFFFF';
}

export interface ReactiveAudioInput {
  trackId: string;
  bpm: number;
  currentTimeSec: number;
  isPlaying: boolean;
  binCount?: number;
}

export interface ReactiveAudioFrame {
  freq: Uint8Array;
  wave: Uint8Array;
  bass: number;
  mid: number;
  treble: number;
  beatPulse: number;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Computes a realistic, non-looping musical spectrum and time-domain waveform locked
 * to the track's real playback timestamp, tempo (BPM), and per-track harmonic signature.
 * Used when DRM (e.g. Spotify Encrypted Media) blocks direct browser FFT extraction.
 */
export function computeReactiveAudioFrame(input: ReactiveAudioInput): ReactiveAudioFrame {
  const binCount = input.binCount ?? 128;
  const freq = new Uint8Array(binCount);
  const wave = new Uint8Array(binCount);
  wave.fill(128);

  if (!input.isPlaying) {
    return { freq, wave, bass: 0, mid: 0, treble: 0, beatPulse: 0 };
  }

  const seed = hashSeed(input.trackId || 'sonara');
  const safeBpm = clamp(Number.isFinite(input.bpm) && input.bpm > 0 ? input.bpm : 114, 65, 185);
  const t = Math.max(0, Number.isFinite(input.currentTimeSec) ? input.currentTimeSec : 0);

  const beatsPerSec = safeBpm / 60;
  const beatPos = t * beatsPerSec;
  const barIndex = Math.floor(beatPos / 4);
  const beatInBar = beatPos % 4;
  const beatSlot = Math.floor(beatInBar); // 0, 1, 2, 3
  const quarterPhase = beatPos % 1;
  const eighthPhase = (beatPos * 2) % 1;
  const sixteenthSlot = Math.floor(beatPos * 4);
  const sixteenthPhase = (beatPos * 4) % 1;

  // Evolving 8-bar section energy (intro -> verse -> chorus -> breakdown -> drop)
  const sectionIdx = Math.floor(barIndex / 8);
  const sectionCurves = [0.68, 0.84, 1.0, 0.74, 0.96, 1.05, 0.8, 0.92];
  const sectionEnergy = sectionCurves[(sectionIdx + (seed % 5)) % sectionCurves.length];

  // Track-specific groove weights
  const syncopation = (seed % 3) === 0 ? 0.65 : 0.35;
  const brightness = 0.72 + ((seed >> 4) % 40) / 100;

  // Kick drum transient on beats 1 & 3 + subtle syncopation
  const kickWeight = beatSlot === 0 ? 1.0 : beatSlot === 2 ? 0.88 : beatSlot === 3 ? syncopation * 0.45 : 0.15;
  const kickEnv = Math.exp(-quarterPhase * 7.2) * kickWeight * sectionEnergy;

  // Snare / clap on beats 2 & 4
  const snareWeight = beatSlot === 1 ? 0.95 : beatSlot === 3 ? 0.85 : 0.08;
  const snareEnv = Math.exp(-quarterPhase * 9.5) * snareWeight * sectionEnergy;

  // Crisp hi-hat & percussion on 8ths/16ths
  const hatAccent = pseudoRandom(seed + sixteenthSlot * 17) > 0.32 ? 1.0 : 0.4;
  const hatEnv = Math.exp(-sixteenthPhase * 12) * hatAccent * 0.75 * brightness;

  // Bar-evolving harmonic chord/vocal peaks (changes every bar, never a 2s loop)
  const chordRootBin = 10 + Math.floor(pseudoRandom(seed + barIndex * 31) * 14);
  const vocalCenterBin = 24 + Math.floor(pseudoRandom(seed + barIndex * 53 + 7) * 18);
  const harmonicSwell = 0.55 + 0.45 * Math.sin(t * 1.15 + (seed % 11) + barIndex * 0.9);

  let bassSum = 0;
  let midSum = 0;
  let trebleSum = 0;

  for (let i = 0; i < binCount; i++) {
    const norm = i / binCount; // 0 = sub-bass, 1 = high air

    // Natural 1/f spectral slope
    const rolloff = 1 / Math.pow(1 + norm * 3.4, 0.95);

    // Sub-bass & kick body (bins 0..14)
    const bassBand = Math.exp(-Math.pow((i - 4) / 6.5, 2)) * (0.28 + kickEnv * 0.95);

    // Harmonic bass/chord formant
    const chordBand = Math.exp(-Math.pow((i - chordRootBin) / 7.5, 2)) * 0.62 * harmonicSwell * sectionEnergy;

    // Vocal / lead presence + snare body (bins 16..52)
    const vocalBand = Math.exp(-Math.pow((i - vocalCenterBin) / 11, 2)) * (0.35 + snareEnv * 0.65) * sectionEnergy;

    // High percussion / air sparkle (bins 44..120)
    const airBand =
      norm > 0.25
        ? Math.exp(-Math.pow((norm - 0.58) / 0.28, 2)) *
          (0.14 + hatEnv * 0.65 + snareEnv * 0.3)
        : 0;

    // Micro-flutter per-bin so adjacent bins dance organically instead of forming a smooth sine curve
    const jitter =
      0.78 +
      0.22 * pseudoRandom(seed + i * 19 + Math.floor(beatPos * 8) * 97) +
      0.12 * Math.sin(eighthPhase * Math.PI * 2 + i * 0.73 + barIndex);

    const raw = (bassBand + chordBand + vocalBand + airBand) * rolloff * jitter;
    const val = Math.round(clamp(raw, 0, 1) * 255);
    freq[i] = val;

    if (i < 16) bassSum += val;
    else if (i < 56) midSum += val;
    else trebleSum += val;

    // Realistic multi-harmonic time-domain waveform (fundamental + 2nd/3rd harmonics + transient crackle)
    const phase = (i / binCount) * Math.PI * 2;
    const subWave = Math.sin(phase * 2 + t * safeBpm * 0.14) * (0.25 + kickEnv * 0.55);
    const midWave = Math.sin(phase * 5.5 - t * 9.5 + barIndex) * (0.18 + vocalBand * 0.35);
    const highWave =
      Math.sin(phase * 15 + t * 23 + i * 0.2) * (0.06 + hatEnv * 0.22 + snareEnv * 0.25);
    const sample = clamp(subWave + midWave + highWave, -0.95, 0.95);
    wave[i] = Math.round(128 + sample * 112);
  }

  return {
    freq,
    wave,
    bass: clamp(bassSum / (16 * 255), 0, 1),
    mid: clamp(midSum / (40 * 255), 0, 1),
    treble: clamp(trebleSum / (Math.max(1, binCount - 56) * 255), 0, 1),
    beatPulse: clamp(kickEnv * 0.75 + snareEnv * 0.35, 0, 1),
  };
}

/**
 * Maps linear FFT bins (e.g. 512 bins from fftSize=1024) onto a musical logarithmic
 * frequency scale (~46 Hz to ~12 kHz) with gentle perceptual high-frequency tilt so
 * bass, vocals, and treble fill the entire visualizer width naturally.
 */
export function sampleLogSpectrum(rawFreq: Uint8Array, barCount: number): Float32Array {
  const out = new Float32Array(barCount);
  if (rawFreq.length === 0 || barCount <= 0) return out;

  const minBin = 1;
  const maxBin = Math.max(minBin + 2, Math.min(rawFreq.length - 1, Math.floor(rawFreq.length * 0.52)));
  const logRatio = maxBin / minBin;

  for (let i = 0; i < barCount; i++) {
    const t0 = i / barCount;
    const t1 = (i + 1) / barCount;
    const b0 = Math.min(maxBin, Math.floor(minBin * Math.pow(logRatio, t0)));
    const b1 = Math.min(maxBin, Math.max(b0, Math.floor(minBin * Math.pow(logRatio, t1))));

    // Blend peak & mean inside each logarithmic frequency band for crisp transients
    let sum = 0;
    let peak = 0;
    const count = b1 - b0 + 1;
    for (let b = b0; b <= b1; b++) {
      const val = rawFreq[b] / 255;
      sum += val;
      if (val > peak) peak = val;
    }
    const blended = (sum / count) * 0.45 + peak * 0.55;
    // Gentle perceptual tilt (+3.5 dB toward upper mids/air so vocals & cymbals read cleanly)
    const tilt = 1 + t0 * 0.55;
    out[i] = clamp(blended * tilt, 0, 1);
  }

  return out;
}

export interface KineticWordToken {
  word: LyricWord;
  index: number;
  tier: 'lead' | 'hero';
  face: 'serif-italic' | 'sans-heavy';
}

export interface KineticLineComposition {
  lead: KineticWordToken[];
  hero: KineticWordToken[];
}

/**
 * Splits a lyric line into an editorial mixed-typeface kinetic composition:
 * top lead-in words alternating bold italic serif & heavy geometric sans,
 * anchored by oversized italic-serif hero punch word(s) on the focal line.
 */
export function buildKineticLineLayout(words: LyricWord[]): KineticLineComposition {
  if (!words || words.length === 0) {
    return { lead: [], hero: [] };
  }
  if (words.length === 1) {
    return {
      lead: [],
      hero: [{ word: words[0], index: 0, tier: 'hero', face: 'serif-italic' }],
    };
  }

  const lastWord = words[words.length - 1];
  const lastCleanLen = lastWord.text.replace(/[^a-zA-Z0-9]/g, '').length;

  let heroCount = 1;
  if (words.length >= 8) {
    heroCount = 2;
  } else if (words.length >= 4 && lastCleanLen <= 4) {
    heroCount = 2;
  }

  const splitAt = Math.max(1, words.length - heroCount);

  const lead: KineticWordToken[] = words.slice(0, splitAt).map((word, idx) => ({
    word,
    index: idx,
    tier: 'lead',
    face: idx % 2 === 0 ? 'serif-italic' : 'sans-heavy',
  }));

  const hero: KineticWordToken[] = words.slice(splitAt).map((word, offset) => {
    const idx = splitAt + offset;
    const isFinal = idx === words.length - 1;
    return {
      word,
      index: idx,
      tier: 'hero',
      face: isFinal || heroCount === 1 ? 'serif-italic' : 'sans-heavy',
    };
  });

  return { lead, hero };
}

export type SpokenWordState = 'hidden' | 'speaking' | 'spoken';

/**
 * Classifies a lyric word relative to current playback time with a subtle perceptual
 * lead-in so kinetic pop-ups land right on the vocal transient.
 */
export function getSpokenWordState(
  word: LyricWord,
  effectiveTimeSec: number,
  leadInSec = 0.04,
): SpokenWordState {
  const t = effectiveTimeSec + leadInSec;
  if (t < word.startSec) return 'hidden';
  if (effectiveTimeSec < word.endSec) return 'speaking';
  return 'spoken';
}

/**
 * Returns true during an instrumental intro (before the first lyric cue) or a
 * prolonged instrumental break after the active line finishes, so spoken-reveal
 * stages clear cleanly instead of holding stale text.
 */
export function isWaitingForVocals(
  lines: LyricLine[],
  activeIdx: number,
  effectiveTimeSec: number,
  tailHoldSec = 1.35,
): boolean {
  if (lines.length === 0) return false;
  if (activeIdx < 0 || effectiveTimeSec + 0.05 < lines[0].timeSec) {
    return true;
  }
  const current = lines[activeIdx];
  const next = lines[activeIdx + 1];
  if (!current) return true;
  if (next && effectiveTimeSec > current.endSec + tailHoldSec && effectiveTimeSec + 0.08 < next.timeSec) {
    return true;
  }
  if (!next && effectiveTimeSec > current.endSec + tailHoldSec * 1.6) {
    return true;
  }
  return false;
}

export interface GenreAffinity {
  genre: string;
  score: number;
  sharePercent: number;
  playCount: number;
  likedCount: number;
  accentHex: string;
  tagline: string;
}

export interface SpecializedGenrePlaylist {
  id: string;
  genre: string;
  title: string;
  description: string;
  sharePercent: number;
  playCount: number;
  accentHex: string;
  artworkUrl: string;
  trackIds: string[];
  tracks: Track[];
}

export interface RankedChartEntry {
  rank: number;
  track: Track;
  badge: string;
  metricLabel: string;
  score: number;
}

const GENRE_META: Record<
  string,
  { accentHex: string; title: string; tagline: string; description: string }
> = {
  Electronic: {
    accentHex: '#FF4D00',
    title: 'Electronic Signal Mix',
    tagline: 'Nocturnal synth architecture & crisp sub-bass',
    description: 'High-rotation electronic cuts sequenced from your recent listening.',
  },
  'Dream Pop': {
    accentHex: '#38BDF8',
    title: 'Dream Pop Afterhours',
    tagline: 'Widescreen vocal haze & coastal twilight guitars',
    description: 'Lush, atmospheric dream pop built around the melodies you replay.',
  },
  'Ambient Jazz': {
    accentHex: '#EAB308',
    title: 'Ambient Jazz Sessions',
    tagline: 'Warm Rhodes keys, muted brass & late-night room tone',
    description: 'Acoustic-electronic jazz selections tuned to your studio focus.',
  },
  'Neo-Soul': {
    accentHex: '#F43F5E',
    title: 'Neo-Soul Velvet Rotation',
    tagline: 'Pocket grooves, warm harmony & midnight soul',
    description: 'Smooth neo-soul tracks curated from your listening history and likes.',
  },
  'IDM / Synth': {
    accentHex: '#F97316',
    title: 'Modular & Synth Lab',
    tagline: 'Tactile hardware polyrhythms & analog warmth',
    description: 'Precision synth textures and patch-cable grooves tailored to your taste.',
  },
  'Hip-Hop': {
    accentHex: '#A855F7',
    title: 'Hip-Hop Heavy Rotation',
    tagline: 'Hard-hitting drums, sharp flows & peak energy',
    description: 'Your most-played hip-hop cuts and catalog standouts in one deck.',
  },
  'R&B': {
    accentHex: '#EC4899',
    title: 'R&B Midnight Silk',
    tagline: 'Velvet vocals, lush chords & after-hours bounce',
    description: 'Late-night R&B favorites shaped directly by what you play.',
  },
  Pop: {
    accentHex: '#22C55E',
    title: 'Pop Spotlight Mix',
    tagline: 'Crisp hooks, bright production & chart momentum',
    description: 'Fresh pop essentials personalized around your listening habits.',
  },
  Indie: {
    accentHex: '#14B8A6',
    title: 'Indie Echo Chamber',
    tagline: 'Guitar shimmer, lo-fi grit & left-field songwriting',
    description: 'Handpicked indie tracks matched to your listening profile.',
  },
  Rock: {
    accentHex: '#EF4444',
    title: 'Alt & Rock Voltage',
    tagline: 'Driving guitars, live energy & timeless anthems',
    description: 'High-voltage rock cuts gathered from your sessions.',
  },
};

function getGenreStyleMeta(genre: string, fallbackAccent = '#FF4D00') {
  const known = GENRE_META[genre];
  if (known) return known;
  return {
    accentHex: fallbackAccent,
    title: `${genre} Personal Mix`,
    tagline: `Tailored ${genre.toLowerCase()} selections from your sessions`,
    description: `A live playlist automatically built from your ${genre} listening activity.`,
  };
}

const IGNORED_GENRE_LABELS = new Set([
  'spotify mix',
  'spotify library',
  'spotify',
  'imported',
  'unknown',
  '',
]);

const PLAYLIST_GENRE_RULES: Array<[RegExp, string]> = [
  [/latin|reggaeton|corridos|bachata|salsa|spanish|sabo|urbano|perreo|cumbia|banda|m[uú]sica/i, 'Latin'],
  [/hip[\s-]?hop|rap|trap|drill|bars|2k\d{2}/i, 'Hip-Hop'],
  [/r&b|rnb|soul|neo[\s-]?soul|velvet|slow\s*jams/i, 'R&B'],
  [/electronic|edm|house|techno|synth|club|dance|idm|bass/i, 'Electronic'],
  [/ambient|chill|lofi|lo-fi|study|sleep|calm|drive|late\s*night|night/i, 'Ambient'],
  [/jazz|blues|bossa|lounge/i, 'Ambient Jazz'],
  [/rock|alt|alternative|punk|metal|grunge|guitar/i, 'Rock'],
  [/indie|dream[\s-]?pop|bedroom|shoegaze/i, 'Indie'],
  [/classical|piano|orchestra|soundtrack|score|cinematic/i, 'Soundtrack'],
  [/country|folk|acoustic|americana/i, 'Country'],
  [/pop|hits|top\s*50|viral|daily|mix/i, 'Pop'],
];

const ARTIST_GENRE_HINTS: Array<[RegExp, string]> = [
  [/bad bunny|feid|karol g|rauw|peso pluma|fuerza regida|junior h|natanael|ozuna|j balvin|daddy yankee|maluma|shakira|rosal[ií]a|myke towers|anuel|quevedo|bizarrap|romeo santos|aventura|grupo frontera|eslabon armado/i, 'Latin'],
  [/drake|kendrick|travis scott|playboi carti|future|metro boomin|21 savage|j\. cole|kanye|lil baby|gunna|central cee|lil uzi|tyler, the creator|a\$ap|young thug|don toliver|yeat|baby keem|victor ray/i, 'Hip-Hop'],
  [/frank ocean|sza|the weeknd|brent faiyaz|daniel caesar|summer walker|bryson tiller|partynextdoor|kehlani|giveon|steve lacy|kali uchis|h\.e\.r\.|jhen[eé] aiko|miguel|d'angelo/i, 'R&B'],
  [/daft punk|fred again|kaytranada|disclosure|flume|odesza|aphex twin|jamie xx|four tet|skrillex|calvin harris|rufus du sol|justice/i, 'Electronic'],
  [/tame impala|radiohead|arctic monkeys|mac demarco|clairo|men i trust|beach house|cigarette|the neighbourhood|rex orange|wallows|conan gray/i, 'Indie'],
  [/taylor swift|billie eilish|olivia rodrigo|sabrina carpenter|ariana grande|dua lipa|harry styles|charli xcx|sam smith|alex warren|lukas graham|ed sheeran/i, 'Pop'],
];

export function resolveTrackGenre(track: Track, playlists: Playlist[] = []): string {
  const trimmed = (track.genre || '').trim();
  if (trimmed && !IGNORED_GENRE_LABELS.has(trimmed.toLowerCase())) {
    return trimmed;
  }

  // 1. Match artist/title against known musical genre patterns
  const artistAndTitle = `${track.artist} ${track.title}`;
  for (const [pattern, mappedGenre] of ARTIST_GENRE_HINTS) {
    if (pattern.test(artistAndTitle)) return mappedGenre;
  }

  // 2. Match containing playlist names against genre keywords ONLY (never return raw playlist titles)
  for (const pl of playlists) {
    if (pl.source !== 'spotify' && pl.source !== 'custom') continue;
    if (!pl.trackIds.includes(track.id)) continue;
    for (const [pattern, mappedGenre] of PLAYLIST_GENRE_RULES) {
      if (pattern.test(pl.name)) return mappedGenre;
    }
  }

  return '';
}

/**
 * Tracks genre affinity dynamically from listening history (recency + listen duration),
 * liked tracks, and Spotify playlist genres, returning normalized percentage shares.
 */
export function computeGenreAffinities(
  tracks: Track[],
  history: { trackId: string; playedAt: string; durationListenedSec: number }[],
  likedTrackIds: Set<string>,
  favoriteGenres: string[] = [],
  playlists: Playlist[] = [],
): GenreAffinity[] {
  const trackMap = new Map<string, Track>();
  for (const t of tracks) trackMap.set(t.id, t);

  const buckets = new Map<
    string,
    { score: number; playCount: number; likedCount: number; accentHex: string }
  >();

  const ensureBucket = (genre: string, accentHex?: string) => {
    const existing = buckets.get(genre);
    if (existing) return existing;
    const meta = getGenreStyleMeta(genre, accentHex || '#FF4D00');
    const created = {
      score: 0,
      playCount: 0,
      likedCount: 0,
      accentHex: meta.accentHex,
    };
    buckets.set(genre, created);
    return created;
  };

  // 1. Listening history (strongest real-time signal with recency weighting)
  history.forEach((entry, idx) => {
    const trk = trackMap.get(entry.trackId);
    if (!trk) return;
    const genre = resolveTrackGenre(trk, playlists);
    if (!genre) return;
    const bucket = ensureBucket(genre, trk.accentHex);
    const recencyWeight = 4.6 * Math.pow(0.88, idx);
    const durationBonus = clamp((entry.durationListenedSec || 0) / 50, 0, 2.5);
    bucket.score += recencyWeight + durationBonus;
    bucket.playCount += 1;
  });

  // 2. Liked tracks
  for (const id of likedTrackIds) {
    const trk = trackMap.get(id);
    if (!trk) continue;
    const genre = resolveTrackGenre(trk, playlists);
    if (!genre) continue;
    const bucket = ensureBucket(genre, trk.accentHex);
    bucket.score += 2.6;
    bucket.likedCount += 1;
  }

  // 3. Spotify playlist composition baseline (weights genres present in user's Spotify playlists)
  for (const pl of playlists) {
    if (pl.source !== 'spotify') continue;
    for (const tid of pl.trackIds.slice(0, 40)) {
      const trk = trackMap.get(tid);
      if (!trk) continue;
      const genre = resolveTrackGenre(trk, playlists);
      if (!genre) continue;
      const bucket = ensureBucket(genre, trk.accentHex);
      bucket.score += 0.35;
    }
  }

  // 4. Profile favorite genres
  for (const fav of favoriteGenres) {
    const genre = (fav || '').trim();
    if (!genre || IGNORED_GENRE_LABELS.has(genre.toLowerCase())) continue;
    const bucket = ensureBucket(genre);
    bucket.score += 1.1;
  }

  // Fallback to catalog genres if no resolved genres exist yet
  if (buckets.size === 0) {
    for (const t of tracks) {
      const genre = resolveTrackGenre(t, playlists) || 'Pop';
      const bucket = ensureBucket(genre, t.accentHex);
      bucket.score += 1;
    }
  }

  const sorted = [...buckets.entries()]
    .map(([genre, data]) => ({
      genre,
      ...data,
      tagline: getGenreStyleMeta(genre, data.accentHex).tagline,
    }))
    .sort((a, b) => b.score - a.score || b.playCount - a.playCount || a.genre.localeCompare(b.genre));

  const totalScore = sorted.reduce((acc, item) => acc + item.score, 0) || 1;
  const rawShares = sorted.map((item) => (item.score / totalScore) * 100);
  const floored = rawShares.map((s) => Math.floor(s));
  let remainder = 100 - floored.reduce((acc, v) => acc + v, 0);

  const byFraction = rawShares
    .map((val, idx) => ({ idx, frac: val - Math.floor(val) }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < byFraction.length && remainder > 0; i++) {
    floored[byFraction[i].idx] += 1;
    remainder -= 1;
  }

  return sorted.map((item, idx) => ({
    genre: item.genre,
    score: Number(item.score.toFixed(2)),
    sharePercent: floored[idx],
    playCount: item.playCount,
    likedCount: item.likedCount,
    accentHex: item.accentHex,
    tagline: item.tagline,
  }));
}

/**
 * Generates specialized editorial playlists tailored to the user's top tracked genres.
 */
export function buildSpecializedGenrePlaylists(
  tracks: Track[],
  affinities: GenreAffinity[],
  likedTrackIds: Set<string>,
  limit = 4,
  playlists: Playlist[] = [],
): SpecializedGenrePlaylist[] {
  if (tracks.length === 0) return [];

  const orderedGenres: GenreAffinity[] = [];
  const seen = new Set<string>();

  for (const aff of affinities) {
    if (seen.has(aff.genre) || IGNORED_GENRE_LABELS.has(aff.genre.toLowerCase())) continue;
    const directCount = tracks.filter((t) => resolveTrackGenre(t, playlists) === aff.genre).length;
    if (directCount > 0) {
      orderedGenres.push(aff);
      seen.add(aff.genre);
    }
    if (orderedGenres.length >= limit) break;
  }

  for (const t of tracks) {
    if (orderedGenres.length >= limit) break;
    const g = resolveTrackGenre(t, playlists);
    if (!g || seen.has(g)) continue;
    seen.add(g);
    const meta = getGenreStyleMeta(g, t.accentHex);
    orderedGenres.push({
      genre: g,
      score: 1,
      sharePercent: 0,
      playCount: 0,
      likedCount: 0,
      accentHex: meta.accentHex,
      tagline: meta.tagline,
    });
  }

  return orderedGenres.map((aff) => {
    const directTracks = tracks
      .filter((t) => resolveTrackGenre(t, playlists) === aff.genre)
      .sort((a, b) => {
        const aScore = (likedTrackIds.has(a.id) ? 3 : 0) + (a.isTrending ? 2 : 0) + (a.isNewRelease ? 1 : 0);
        const bScore = (likedTrackIds.has(b.id) ? 3 : 0) + (b.isTrending ? 2 : 0) + (b.isNewRelease ? 1 : 0);
        return bScore - aScore || b.year - a.year;
      });

    const selected: Track[] = [...directTracks];
    if (selected.length < 4 && directTracks.length > 0) {
      const anchor = directTracks[0];
      const existingIds = new Set(selected.map((t) => t.id));
      const adjacent = tracks
        .filter((t) => !existingIds.has(t.id))
        .sort((a, b) => {
          const aMatch = (a.mood === anchor.mood ? 25 : 0) - Math.abs(a.bpm - anchor.bpm);
          const bMatch = (b.mood === anchor.mood ? 25 : 0) - Math.abs(b.bpm - anchor.bpm);
          return bMatch - aMatch;
        });
      for (const extra of adjacent) {
        if (selected.length >= 4) break;
        selected.push(extra);
      }
    }

    const coverTrack = directTracks[0] || selected[0];
    const meta = getGenreStyleMeta(aff.genre, coverTrack?.accentHex || aff.accentHex);
    const slug = aff.genre.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    return {
      id: `genre-mix-${slug}`,
      genre: aff.genre,
      title: meta.title,
      description:
        aff.playCount > 0
          ? `${aff.playCount} recent ${aff.playCount === 1 ? 'play' : 'plays'} in ${aff.genre} · ${meta.tagline}`
          : meta.description,
      sharePercent: aff.sharePercent,
      playCount: aff.playCount,
      accentHex: meta.accentHex,
      artworkUrl: coverTrack?.artworkUrl || '',
      trackIds: selected.map((t) => t.id),
      tracks: selected,
    };
  });
}

/**
 * Ranks Songs of the Week vs Songs of the Month fallback when live chart data is loading.
 */
export function selectSongsOfThePeriod(
  tracks: Track[],
  history: { trackId: string; playedAt: string; durationListenedSec: number }[],
  likedTrackIds: Set<string>,
  affinities: GenreAffinity[],
  period: 'week' | 'month',
  limit = 5,
  playlists: Playlist[] = [],
): RankedChartEntry[] {
  if (tracks.length === 0) return [];

  const genreRank = new Map<string, number>();
  affinities.forEach((a, idx) => genreRank.set(a.genre, idx));

  const playCounts = new Map<string, number>();
  const recentBonusMap = new Map<string, number>();
  const listenSecMap = new Map<string, number>();

  history.forEach((h, idx) => {
    playCounts.set(h.trackId, (playCounts.get(h.trackId) || 0) + 1);
    listenSecMap.set(h.trackId, (listenSecMap.get(h.trackId) || 0) + (h.durationListenedSec || 0));
    if (idx < 8) {
      recentBonusMap.set(h.trackId, (recentBonusMap.get(h.trackId) || 0) + (8 - idx) * 1.15);
    }
  });

  const scored = tracks.map((track) => {
    const resolvedGenre = resolveTrackGenre(track, playlists) || 'Pop';
    const plays = playCounts.get(track.id) || 0;
    const recentBoost = recentBonusMap.get(track.id) || 0;
    const listenedSec = listenSecMap.get(track.id) || 0;
    const liked = likedTrackIds.has(track.id);
    const gRank = genreRank.get(resolvedGenre) ?? 6;
    const topGenreBoost = Math.max(0, 4 - gRank) * 1.6;

    let score = 0;
    let badge = period === 'week' ? 'Weekly Pick' : 'Monthly Cut';

    if (period === 'week') {
      score =
        recentBoost * 1.9 +
        (track.isNewRelease ? 6.5 : 0) +
        (track.isTrending ? 5.5 : 0) +
        (liked ? 3.2 : 0) +
        topGenreBoost * 1.2 +
        (track.year >= 2026 ? 2.4 : 0) +
        (hashSeed(track.id + '-wk') % 100) / 100;

      if (recentBoost >= 6) badge = 'Heavy Rotation';
      else if (track.isNewRelease && track.isTrending) badge = 'Hot New Cut';
      else if (track.isNewRelease) badge = 'New This Week';
      else if (track.isTrending) badge = 'Rising Fast';
      else if (liked) badge = 'Your Pick';
    } else {
      score =
        plays * 4.2 +
        Math.min(6, listenedSec / 35) +
        (liked ? 6.4 : 0) +
        (track.isHiddenGem ? 5.2 : 0) +
        (track.isTrending ? 2.8 : 0) +
        topGenreBoost * 0.9 +
        (hashSeed(track.id + '-mo') % 100) / 100;

      if (plays >= 2) badge = 'Most Replayed';
      else if (liked && track.isHiddenGem) badge = 'Monthly Gem';
      else if (liked) badge = 'Monthly Favorite';
      else if (track.isHiddenGem) badge = 'Essential Cut';
      else badge = 'Month Standout';
    }

    const metricLabel =
      plays > 0
        ? `${plays} ${plays === 1 ? 'play' : 'plays'}${liked ? ' · Liked' : ''}`
        : liked
          ? `Liked · ${resolvedGenre}`
          : `${resolvedGenre} · ${track.year}`;

    return { track, score, badge, metricLabel };
  });

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((item, idx) => ({
    rank: idx + 1,
    track: item.track,
    badge: idx === 0 ? (period === 'week' ? '#1 This Week' : '#1 This Month') : item.badge,
    metricLabel: item.metricLabel,
    score: Number(item.score.toFixed(2)),
  }));
}

/**
 * Ranks the top songs inside a specific genre using likes, chart momentum, and catalog order
 * so clicking a song to play does not reshuffle the list underneath your cursor.
 */
export function buildTopSongsByGenre(
  tracks: Track[],
  genre: string,
  _history: { trackId: string; playedAt: string; durationListenedSec: number }[],
  likedTrackIds: Set<string>,
  limit = 6,
  playlists: Playlist[] = [],
): RankedChartEntry[] {
  const target = genre.trim().toLowerCase();
  const matching = tracks.filter(
    (t) => resolveTrackGenre(t, playlists).toLowerCase() === target,
  );
  if (matching.length === 0) return [];

  const scored = matching.map((track, catalogIdx) => {
    const liked = likedTrackIds.has(track.id);
    const score =
      (liked ? 4.2 : 0) +
      (track.isTrending ? 3.2 : 0) +
      (track.isNewRelease ? 2.1 : 0) +
      (track.isHiddenGem ? 1.4 : 0) +
      (track.year >= 2025 ? 0.8 : 0);

    const badge = liked
      ? 'Saved'
      : track.isTrending
        ? 'Trending'
        : track.isNewRelease
          ? 'New'
          : 'Essential';

    const metricLabel = `${track.mood} · ${track.bpm} BPM`;

    return { track, score, badge, metricLabel, catalogIdx };
  });

  scored.sort((a, b) => b.score - a.score || a.catalogIdx - b.catalogIdx);

  return scored.slice(0, limit).map((item, idx) => ({
    rank: idx + 1,
    track: item.track,
    badge: idx === 0 ? '#1 in Genre' : item.badge,
    metricLabel: item.metricLabel,
    score: Number(item.score.toFixed(2)),
  }));
}
export type SynesthesiaAtmosphere =
  | 'rain'
  | 'embers'
  | 'nebula'
  | 'cyber'
  | 'ocean'
  | 'chromatic';

export interface SynesthesiaState {
  atmosphere: SynesthesiaAtmosphere;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  intensity: number;
}

const SYNESTHESIA_RULES: {
  atmosphere: SynesthesiaAtmosphere;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  pattern: RegExp;
}[] = [
  {
    atmosphere: 'rain',
    label: 'Nocturnal Rain',
    primaryHex: '#38BDF8',
    secondaryHex: '#818CF8',
    pattern: /\b(rain|storm|tears|thunder|pour|drizzle|wet|cloud|grey|gray|cry|crying|cold|winter|snow|ice)\b/i,
  },
  {
    atmosphere: 'embers',
    label: 'Solar Embers',
    primaryHex: '#F97316',
    secondaryHex: '#F43F5E',
    pattern: /\b(fire|burn|burning|flame|heat|sun|gold|golden|red|blood|smoke|ash|spark|blaze|summer|warm)\b/i,
  },
  {
    atmosphere: 'cyber',
    label: 'Neon Voltage',
    primaryHex: '#E879F9',
    secondaryHex: '#22D3EE',
    pattern: /\b(neon|chrome|electric|static|wire|cyber|laser|pulse|machine|circuit|midnight|city|lights|glow|club)\b/i,
  },
  {
    atmosphere: 'ocean',
    label: 'Tidal Drift',
    primaryHex: '#14B8A6',
    secondaryHex: '#0EA5E9',
    pattern: /\b(ocean|sea|wave|waves|tide|water|deep|drown|swim|river|blue|drift|float|coast)\b/i,
  },
  {
    atmosphere: 'nebula',
    label: 'Astral Dream',
    primaryHex: '#A855F7',
    secondaryHex: '#F472B6',
    pattern: /\b(dream|stars|star|moon|sky|space|fly|flying|heaven|angel|ghost|fade|shadow|night|universe)\b/i,
  },
];

/**
 * Maps active lyric text (with track mood/genre fallback) into a live synesthesia
 * color & particle atmosphere state.
 */
export function analyzeLyricSynesthesia(
  lyricText: string | undefined,
  trackMood: string,
  trackGenre: string,
  fallbackHex: string,
): SynesthesiaState {
  const text = (lyricText || '').trim();
  if (text) {
    for (const rule of SYNESTHESIA_RULES) {
      if (rule.pattern.test(text)) {
        return {
          atmosphere: rule.atmosphere,
          label: rule.label,
          primaryHex: rule.primaryHex,
          secondaryHex: rule.secondaryHex,
          intensity: 1,
        };
      }
    }
  }

  const context = `${trackMood} ${trackGenre}`.toLowerCase();
  if (/rain|melanchol|chill|ambient|lo-fi/.test(context)) {
    return {
      atmosphere: 'rain',
      label: 'Ambient Mist',
      primaryHex: '#38BDF8',
      secondaryHex: fallbackHex,
      intensity: 0.65,
    };
  }
  if (/energetic|rock|hip-hop|intense|trap/.test(context)) {
    return {
      atmosphere: 'embers',
      label: 'Kinetic Heat',
      primaryHex: '#F97316',
      secondaryHex: fallbackHex,
      intensity: 0.7,
    };
  }
  if (/electronic|synth|idm|cyber|dance/.test(context)) {
    return {
      atmosphere: 'cyber',
      label: 'Synth Prism',
      primaryHex: '#E879F9',
      secondaryHex: fallbackHex,
      intensity: 0.75,
    };
  }
  if (/dream|soul|r&b|jazz/.test(context)) {
    return {
      atmosphere: 'nebula',
      label: 'Velvet Haze',
      primaryHex: '#A855F7',
      secondaryHex: fallbackHex,
      intensity: 0.68,
    };
  }

  return {
    atmosphere: 'chromatic',
    label: 'Harmonic Aura',
    primaryHex: fallbackHex,
    secondaryHex: '#38BDF8',
    intensity: 0.55,
  };
}