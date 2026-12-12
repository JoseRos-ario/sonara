import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Download,
  Maximize2,
  MicVocal,
  Minus,
  Plus,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  FontChoice,
  LyricsPayload,
  LyricsStyle,
  Track,
  UserPreferences,
} from '../types/music';
import {
  analyzeLyricSynesthesia,
  computeWordProgress,
  findActiveLyricIndex,
  formatDuration,
  getContrastTextForHex,
} from '../utils/musicLogic';
import { ArtworkImage } from './ArtworkImage';
import { BigScreenLyricsStage } from './BigScreenLyricsStage';

interface LiveLyricsViewProps {
  track: Track;
  lyrics: LyricsPayload;
  loading: boolean;
  isPlaying: boolean;
  currentTimeSec: number;
  syncOffsetSec: number;
  playbackSourceKind: 'spotify-full' | 'apple-full' | 'preview' | 'synth';
  preferences: UserPreferences;
  onSeek: (sec: number) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onChangeSyncOffset: (nextOffsetSec: number) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
}

const FONT_FAMILY_MAP: Record<FontChoice, string> = {
  outfit: "'Outfit', -apple-system, BlinkMacSystemFont, sans-serif",
  jakarta: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  fraunces: "'Fraunces', Georgia, 'Times New Roman', serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
};

const LYRIC_STYLE_PRESETS: { id: LyricsStyle; label: string; hint: string }[] = [
  { id: 'classic', label: 'Classic', hint: 'Editorial left stream' },
  { id: 'cinema', label: 'Cinema', hint: 'Centered widescreen' },
  { id: 'karaoke', label: 'Karaoke', hint: 'Live word sweep' },
  { id: 'focus', label: 'Focus', hint: 'Spotlight active line' },
  { id: 'timecode', label: 'Timecode', hint: 'Studio deck grid' },
];

const LYRIC_SWATCHES = ['#FF4D00', '#1DB954', '#3B82F6', '#F43F5E', '#F59E0B', '#FFFFFF'];

function formatOffsetLabel(offsetSec: number): string {
  if (Math.abs(offsetSec) < 0.05) return '0.0s';
  const sign = offsetSec > 0 ? '+' : '';
  return `${sign}${offsetSec.toFixed(1)}s`;
}

export function LiveLyricsView({
  track,
  lyrics,
  loading,
  isPlaying,
  currentTimeSec,
  syncOffsetSec,
  playbackSourceKind,
  preferences,
  onSeek,
  onTogglePlay,
  onNext,
  onPrev,
  onChangeSyncOffset,
  onUpdatePreferences,
}: LiveLyricsViewProps) {
  const [controlsOpen, setControlsOpen] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [manualScroll, setManualScroll] = useState(false);
  const [alignMode, setAlignMode] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);
  const [cardTheme, setCardTheme] = useState<'obsidian' | 'glass' | 'editorial' | 'warm'>(
    'obsidian',
  );
  const [downloaded, setDownloaded] = useState(false);
  const lastNonKaraokeStyleRef = useRef<LyricsStyle>('classic');

  const [synesthesiaMode, setSynesthesiaMode] = useState(true);
  const synCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const ignoreScrollUntilRef = useRef<number>(0);

  const activeStyle: LyricsStyle =
    preferences.lyricsStyle || (preferences.karaokeMode ? 'karaoke' : 'classic');

  if (activeStyle !== 'karaoke') {
    lastNonKaraokeStyleRef.current = activeStyle;
  }

  const effectiveFont: FontChoice = preferences.lyricsFont || 'outfit';
  const activeFontFamily = FONT_FAMILY_MAP[effectiveFont] || FONT_FAMILY_MAP.outfit;

  const effectiveTimeSec = Math.max(0, currentTimeSec + syncOffsetSec);

  const activeIdx = useMemo(
    () => findActiveLyricIndex(lyrics.lines, currentTimeSec, syncOffsetSec),
    [lyrics.lines, currentTimeSec, syncOffsetSec],
  );

  const activeLineText =
    lyrics.status === 'synchronized' && activeIdx >= 0 ? lyrics.lines[activeIdx]?.text : undefined;

  const synesthesia = useMemo(
    () =>
      analyzeLyricSynesthesia(
        activeLineText,
        track.mood,
        track.genre,
        preferences.lyricsHighlightColor || track.accentHex,
      ),
    [activeLineText, track.mood, track.genre, preferences.lyricsHighlightColor, track.accentHex],
  );

  const synesthesiaRef = useRef(synesthesia);
  synesthesiaRef.current = synesthesia;

  // Ambient Synesthesia background canvas loop
  useEffect(() => {
    const canvas = synCanvasRef.current;
    if (!canvas || !synesthesiaMode || fullScreen) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = Array.from({ length: 42 }, (_, i) => ({
      x: ((i * 149) % 1000) / 1000,
      y: ((i * 97) % 1000) / 1000,
      vx: (((i * 17) % 11) - 5) * 0.0004,
      vy: (((i * 11) % 11) - 5) * 0.0004,
      r: 1.5 + (i % 3) * 0.9,
    }));

    let rafId = 0;
    let lastMs = performance.now();
    let phase = 0;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      phase += dt * (isPlaying ? 1.4 : 0.25);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 800;
      const h = canvas.clientHeight || 520;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const syn = synesthesiaRef.current;
      const speed = isPlaying ? 1.8 : 0.35;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (syn.atmosphere === 'rain') {
          p.y = (p.y + dt * (0.45 + (i % 4) * 0.12) * speed) % 1;
          p.x = (p.x + dt * 0.05 + 1) % 1;
          ctx.strokeStyle = `${syn.primaryHex}55`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(p.x * w, p.y * h);
          ctx.lineTo(p.x * w - 2.5, p.y * h + 14);
          ctx.stroke();
        } else if (syn.atmosphere === 'embers') {
          p.y = (p.y - dt * (0.22 + (i % 4) * 0.08) * speed + 1) % 1;
          p.x = (p.x + Math.sin(phase + i) * dt * 0.06 + 1) % 1;
          ctx.fillStyle = i % 2 === 0 ? `${syn.primaryHex}88` : `${syn.secondaryHex}66`;
          ctx.beginPath();
          ctx.arc(p.x * w, p.y * h, p.r * 1.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (syn.atmosphere === 'cyber') {
          p.x = (p.x + p.vx * speed * 2 + 1) % 1;
          p.y = (p.y + p.vy * speed * 2 + 1) % 1;
          const sz = 4 + (i % 3) * 2.5;
          ctx.strokeStyle = i % 2 === 0 ? `${syn.primaryHex}66` : `${syn.secondaryHex}55`;
          ctx.lineWidth = 1;
          ctx.strokeRect(p.x * w - sz / 2, p.y * h - sz / 2, sz, sz);
        } else {
          p.x = (p.x + p.vx * speed + 1) % 1;
          p.y = (p.y + p.vy * speed + 1) % 1;
          ctx.fillStyle = `${syn.primaryHex}44`;
          ctx.beginPath();
          ctx.arc(p.x * w, p.y * h, p.r * 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [synesthesiaMode, isPlaying, fullScreen]);

  // Smooth auto-scroll when active line advances
  useEffect(() => {
    if (manualScroll || !activeLineRef.current || !scrollContainerRef.current) return;
    ignoreScrollUntilRef.current = Date.now() + 500;
    activeLineRef.current.scrollIntoView({
      behavior: preferences.animationsEnabled ? 'smooth' : 'auto',
      block: 'center',
    });
  }, [activeIdx, manualScroll, preferences.animationsEnabled, fullScreen, activeStyle]);

  // Reset manual scroll and align mode on track change
  useEffect(() => {
    setManualScroll(false);
    setAlignMode(false);
    setSelectedLineIds([]);
  }, [track.id]);

  const handleSelectStyle = (style: LyricsStyle) => {
    onUpdatePreferences({
      lyricsStyle: style,
      karaokeMode: style === 'karaoke',
    });
  };

  const handleToggleKaraoke = () => {
    if (activeStyle === 'karaoke') {
      const restore = lastNonKaraokeStyleRef.current || 'classic';
      handleSelectStyle(restore);
    } else {
      handleSelectStyle('karaoke');
    }
  };

  const handleManualScroll = () => {
    if (Date.now() < ignoreScrollUntilRef.current) return;
    if (!manualScroll) setManualScroll(true);
  };

  const returnToActiveLine = () => {
    setManualScroll(false);
    if (activeLineRef.current) {
      ignoreScrollUntilRef.current = Date.now() + 500;
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleLineClick = (lineTimeSec: number) => {
    if (alignMode) {
      // Snap lyric sync offset so this exact line becomes active right now without restarting audio
      onChangeSyncOffset(lineTimeSec - currentTimeSec);
      setAlignMode(false);
      setManualScroll(false);
      return;
    }
    // Seek playback so effectiveTime lands on the clicked line
    onSeek(Math.max(0, lineTimeSec - syncOffsetSec));
    setManualScroll(false);
  };

  const toggleSelectLineForCard = (id: string) => {
    setSelectedLineIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const selectedTexts = useMemo(() => {
    if (lyrics.status === 'synchronized') {
      const picked = lyrics.lines.filter((l) => selectedLineIds.includes(l.id));
      if (picked.length > 0) return picked.map((l) => l.text);
      const start = Math.max(0, activeIdx);
      return lyrics.lines.slice(start, start + 3).map((l) => l.text);
    }
    return lyrics.plainText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
  }, [lyrics, selectedLineIds, activeIdx]);

  const handleDownloadLyricCard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const themes = {
      obsidian: { bg1: '#0C0D10', bg2: '#1A1C24', fg: '#F4F5F7', sub: '#9CA3AF' },
      glass: {
        bg1: '#111827',
        bg2: track.accentHex,
        fg: '#FFFFFF',
        sub: 'rgba(255,255,255,0.75)',
      },
      editorial: { bg1: '#F5F5F2', bg2: '#E7E5DF', fg: '#111317', sub: '#525866' },
      warm: { bg1: '#1A130D', bg2: '#3B1F0F', fg: '#FDF8F2', sub: '#D6B89C' },
    }[cardTheme];

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, themes.bg1);
    grad.addColorStop(1, themes.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = preferences.lyricsHighlightColor;
    ctx.fillRect(88, 96, 56, 6);

    ctx.fillStyle = themes.sub;
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${track.artist}  ·  ${track.album}`, 88, 154);

    ctx.fillStyle = themes.fg;
    ctx.font = '700 44px "Outfit", sans-serif';
    ctx.fillText(track.title, 88, 212);

    ctx.font = '600 54px "Outfit", sans-serif';
    let y = 390;
    const maxWidth = 904;

    for (const line of selectedTexts) {
      const words = line.split(' ');
      let current = '';
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && current) {
          ctx.fillText(current, 88, y);
          y += 74;
          current = word;
        } else {
          current = test;
        }
      }
      if (current) {
        ctx.fillText(current, 88, y);
        y += 98;
      }
    }

    ctx.fillStyle = themes.sub;
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText('SONARA  ·  LIVE LYRICS', 88, 1255);

    const link = document.createElement('a');
    link.download = `sonara-lyric-card-${track.id}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 2400);
  };


  const highlight = synesthesiaMode
    ? synesthesia.primaryHex
    : preferences.lyricsHighlightColor || '#FF4D00';
  const rowGapPx = Math.round(Math.max(8, (preferences.lyricsLineHeight - 0.9) * 32));
  const isCentered = activeStyle === 'cinema' || activeStyle === 'karaoke' || activeStyle === 'focus';

  const containerClasses = fullScreen
    ? 'fixed inset-0 z-50 flex flex-col bg-[#08090C] text-white'
    : 'relative h-[calc(100vh-12rem)] min-h-[480px] rounded-2xl overflow-hidden border border-[var(--sonara-border)] flex flex-col';

  // Style-specific backdrop tinting so switching styles or lyric mood changes the atmosphere immediately
  const backdropStyle = useMemo(() => {
    const primary = synesthesiaMode ? synesthesia.primaryHex : highlight;
    const secondary = synesthesiaMode ? synesthesia.secondaryHex : track.accentHex;

    if (activeStyle === 'timecode') {
      return {
        background: `linear-gradient(180deg, rgba(8,9,12,0.96) 0%, rgba(12,14,18,0.98) 100%)`,
      };
    }
    if (activeStyle === 'cinema') {
      return {
        background: `radial-gradient(ellipse at 50% 42%, ${primary}34 0%, rgba(7,8,12,0.9) 55%, rgba(4,5,8,0.99) 100%)`,
      };
    }
    if (activeStyle === 'karaoke') {
      return {
        background: `radial-gradient(circle at 50% 30%, ${primary}42 0%, ${secondary}28 38%, rgba(8,9,13,0.96) 80%)`,
      };
    }
    if (activeStyle === 'focus') {
      return {
        background: `radial-gradient(circle at 50% 50%, ${primary}26 0%, rgba(6,7,10,0.95) 62%, rgba(4,5,7,0.99) 100%)`,
      };
    }
    return {
      background: `radial-gradient(circle at 20% 20%, ${primary}55 0%, transparent 55%), radial-gradient(circle at 80% 80%, ${secondary}35 0%, transparent 55%), linear-gradient(160deg, ${primary}33 0%, rgba(10,11,14,0.88) 46%, rgba(8,9,12,0.97) 100%)`,
    };
  }, [activeStyle, highlight, track.accentHex, synesthesiaMode, synesthesia.primaryHex, synesthesia.secondaryHex]);

  if (fullScreen) {
    return (
      <BigScreenLyricsStage
        track={track}
        lyrics={lyrics}
        loading={loading}
        isPlaying={isPlaying}
        currentTimeSec={currentTimeSec}
        syncOffsetSec={syncOffsetSec}
        activeIdx={activeIdx}
        preferences={preferences}
        onClose={() => setFullScreen(false)}
        onSeek={onSeek}
        onTogglePlay={onTogglePlay}
        onNext={onNext}
        onPrev={onPrev}
        onChangeSyncOffset={onChangeSyncOffset}
        onUpdatePreferences={onUpdatePreferences}
      />
    );
  }

  return (
    <section
      aria-label="Live Lyrics Experience"
      data-lyric-style={activeStyle}
      data-lyric-font={effectiveFont}
      data-active-lyric-idx={activeIdx}
      className={containerClasses}
    >

      {/* Dynamic Atmospheric Backdrop */}
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
        {preferences.blurredArtwork && activeStyle !== 'timecode' && (
          <img
            src={track.artworkUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-110 opacity-20 blur-xl"
            style={{ transform: 'translateZ(0) scale(1.1)' }}
          />
        )}
        <div className="absolute inset-0 transition-all duration-700" style={backdropStyle} />
        {synesthesiaMode && (
          <canvas ref={synCanvasRef} className="absolute inset-0 w-full h-full block" />
        )}
        {activeStyle === 'timecode' && (
          <div
            className="absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
              backgroundSize: '36px 36px',
            }}
          />
        )}
      </div>

      {/* Lyrics Header Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-white/10 text-white">
        <div className="flex items-center gap-3.5 min-w-0">
          <ArtworkImage
            src={track.artworkUrl}
            alt={track.title}
            accentHex={track.accentHex}
            className="w-12 h-12 shrink-0 border border-white/15"
          />
          <div className="min-w-0">
            <h1 className="font-display text-lg font-semibold truncate">{track.title}</h1>
            <div className="text-xs text-white/70 truncate flex items-center gap-1.5">
              <span>{track.artist}</span>
              <span>·</span>
              <span>
                {loading
                  ? 'Loading lyrics...'
                  : lyrics.status === 'synchronized'
                    ? `Synchronized · ${lyrics.source}`
                    : lyrics.status === 'unsynchronized'
                      ? `Unsynchronized · ${lyrics.source}`
                      : 'Instrumental / Lyrics unavailable'}
              </span>
              {lyrics.status === 'synchronized' && (
                <>
                  <span>·</span>
                  <span className="capitalize" style={{ color: highlight }}>
                    {activeStyle}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Quick Sync Offset Control */}
          {lyrics.status === 'synchronized' && (
            <div
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 border border-white/10 text-xs"
              aria-label="Lyric sync offset controls"
            >
              <button
                type="button"
                onClick={() => onChangeSyncOffset(syncOffsetSec - 0.25)}
                aria-label="Delay lyrics by 0.25 seconds"
                title="Lyrics too early? Delay by 0.25s"
                className="p-1 rounded hover:bg-white/15 text-white/80 hover:text-white"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onChangeSyncOffset(0)}
                title="Reset sync offset to 0.0s"
                aria-label={`Sync offset ${formatOffsetLabel(syncOffsetSec)}, click to reset`}
                className="px-1.5 font-mono-tabular text-[11px] text-white/90 hover:text-white min-w-[46px] text-center"
              >
                {formatOffsetLabel(syncOffsetSec)}
              </button>
              <button
                type="button"
                onClick={() => onChangeSyncOffset(syncOffsetSec + 0.25)}
                aria-label="Advance lyrics by 0.25 seconds"
                title="Lyrics too late? Advance by 0.25s"
                className="p-1 rounded hover:bg-white/15 text-white/80 hover:text-white"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}

          {lyrics.status === 'synchronized' && (
            <button
              type="button"
              onClick={() => setAlignMode((v) => !v)}
              aria-pressed={alignMode}
              title="Tap the lyric line you hear right now to snap sync immediately"
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                alignMode
                  ? 'bg-white text-black'
                  : 'bg-white/10 hover:bg-white/15 text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{alignMode ? 'Tap Heard Line' : 'Sync Line'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSynesthesiaMode((v) => !v)}
            aria-pressed={synesthesiaMode}
            title="Shift backdrop palette & particles dynamically from lyric imagery"
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 border"
            style={
              synesthesiaMode
                ? {
                    backgroundColor: `${synesthesia.primaryHex}26`,
                    borderColor: `${synesthesia.primaryHex}88`,
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    borderColor: 'rgba(255,255,255,0.12)',
                    color: 'rgba(255,255,255,0.75)',
                  }
            }
          >
            <Sparkles
              className="w-3.5 h-3.5"
              style={synesthesiaMode ? { color: synesthesia.primaryHex } : undefined}
            />
            <span>{synesthesiaMode ? synesthesia.label : 'Synesthesia'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleKaraoke}
            aria-pressed={activeStyle === 'karaoke'}
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5"
            style={
              activeStyle === 'karaoke'
                ? { backgroundColor: highlight, color: '#0C0D10' }
                : { backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' }
            }
          >
            <MicVocal className="w-3.5 h-3.5" />
            <span>Karaoke</span>
          </button>

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            disabled={lyrics.status === 'unavailable'}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 disabled:opacity-40 text-white transition-colors whitespace-nowrap flex items-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share Card</span>
          </button>

          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            aria-expanded={controlsOpen}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              controlsOpen ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/15 text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Style</span>
          </button>

          <button
            type="button"
            onClick={() => setFullScreen(true)}
            data-testid="open-big-screen-lyrics-btn"
            aria-label="Open Big-Screen Lyrics"
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 shadow-sm hover:opacity-90"
            style={{
              backgroundColor: highlight,
              color: getContrastTextForHex(highlight),
            }}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Big Screen</span>
          </button>
        </div>
      </div>

      {/* Helpful Preview Clip / Align Mode Banner */}
      {lyrics.status === 'synchronized' && (alignMode || playbackSourceKind === 'preview') && (
        <div
          className="relative z-10 px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2 border-b border-white/10"
          style={{
            backgroundColor: alignMode ? `${highlight}26` : 'rgba(255,255,255,0.05)',
          }}
        >
          <span className="text-white/90">
            {alignMode
              ? 'Sync mode active: click the lyric line you are hearing right now to lock timing to the audio.'
              : 'Playing official 30-second song preview (which starts mid-song). Click "Sync Line" and tap the heard line to align lyrics, or connect Spotify Premium for full-song auto-sync.'}
          </span>
          {alignMode && (
            <button
              type="button"
              onClick={() => setAlignMode(false)}
              className="text-xs font-medium text-white underline hover:opacity-80"
            >
              Cancel
            </button>
          )}
        </div>
      )}

      {/* Collapsible Lyrics Style, Typography & Sync Drawer */}
      {controlsOpen && (
        <div className="relative z-10 px-6 py-4 bg-black/70 backdrop-blur-md border-b border-white/10 text-white space-y-4">
          {/* Lyric Presentation Style Presets */}
          <div>
            <div className="text-xs text-white/70 mb-2">Lyric Style</div>
            <div
              role="radiogroup"
              aria-label="Lyric display style"
              className="grid grid-cols-2 sm:grid-cols-5 gap-2"
            >
              {LYRIC_STYLE_PRESETS.map((preset) => {
                const selected = activeStyle === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectStyle(preset.id)}
                    className={`px-3 py-2 rounded-lg text-left border transition-all ${
                      selected
                        ? 'bg-white/15 text-white'
                        : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                    style={selected ? { borderColor: highlight } : undefined}
                  >
                    <div className="text-xs font-semibold flex items-center justify-between gap-1">
                      <span>{preset.label}</span>
                      {selected && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: highlight }}
                        />
                      )}
                    </div>
                    <div className="text-[11px] text-white/55 truncate mt-0.5">{preset.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font, Size, Line Spacing & Highlight Swatches */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-5 pt-1">
            <div>
              <label htmlFor="lyric-font-select" className="block text-xs text-white/70 mb-1.5">
                Lyric Font
              </label>
              <select
                id="lyric-font-select"
                value={preferences.lyricsFont}
                onChange={(e) =>
                  onUpdatePreferences({ lyricsFont: e.target.value as FontChoice })
                }
                className="w-full px-3 py-1.5 text-xs rounded-lg bg-white/10 border border-white/15 text-white"
              >
                <option value="outfit" className="bg-zinc-900">
                  Outfit Geometric
                </option>
                <option value="jakarta" className="bg-zinc-900">
                  Plus Jakarta Sans
                </option>
                <option value="fraunces" className="bg-zinc-900">
                  Fraunces Editorial Serif
                </option>
                <option value="mono" className="bg-zinc-900">
                  JetBrains Mono
                </option>
              </select>
            </div>

            <div>
              <label htmlFor="lyric-size-range" className="block text-xs text-white/70 mb-1.5">
                Text Size ({preferences.lyricsSize}px)
              </label>
              <input
                id="lyric-size-range"
                type="range"
                min={18}
                max={44}
                value={preferences.lyricsSize}
                onChange={(e) => onUpdatePreferences({ lyricsSize: Number(e.target.value) })}
                className="sonara-range w-full"
              />
            </div>

            <div>
              <label htmlFor="lyric-spacing-range" className="block text-xs text-white/70 mb-1.5">
                Line Spacing ({preferences.lyricsLineHeight.toFixed(2)})
              </label>
              <input
                id="lyric-spacing-range"
                type="range"
                min={1.15}
                max={2.0}
                step={0.05}
                value={preferences.lyricsLineHeight}
                onChange={(e) =>
                  onUpdatePreferences({ lyricsLineHeight: Number(e.target.value) })
                }
                className="sonara-range w-full"
              />
            </div>

            <div>
              <div className="text-xs text-white/70 mb-1.5">Highlight Accent</div>
              <div className="flex items-center gap-2">
                {LYRIC_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onUpdatePreferences({ lyricsHighlightColor: hex })}
                    aria-label={`Set lyric highlight color ${hex}`}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      highlight.toLowerCase() === hex.toLowerCase()
                        ? 'border-white scale-115'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Scrolling Lyrics Viewport */}
      <div
        ref={scrollContainerRef}
        onScroll={handleManualScroll}
        className="relative z-10 flex-1 overflow-y-auto px-6 sm:px-12 md:px-20 py-14"
      >
        {loading ? (
          <div className="max-w-2xl mx-auto space-y-5 animate-pulse">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-8 rounded-lg bg-white/10 w-3/4" />
            ))}
          </div>
        ) : lyrics.status === 'synchronized' ? (
          <div
            data-testid="lyrics-lines-list"
            className={`mx-auto flex flex-col ${
              activeStyle === 'timecode' ? 'max-w-4xl' : 'max-w-3xl'
            } ${isCentered ? 'text-center items-center' : 'text-left'}`}
            style={{
              fontFamily: activeFontFamily,
              rowGap: `${rowGapPx}px`,
            }}
          >
            {lyrics.lines.map((line, idx) => {
              const isActive = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;
              const distance = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx;

              // Style-specific opacity, scale, and visual framing
              let lineOpacity = isActive ? 1 : isPast ? 0.42 : 0.56;
              let lineFontSize = preferences.lyricsSize;
              let lineFilter: string | undefined;

              if (activeStyle === 'cinema') {
                lineOpacity = isActive ? 1 : distance === 1 ? 0.45 : 0.2;
                lineFontSize = isActive
                  ? Math.round(preferences.lyricsSize * 1.18)
                  : preferences.lyricsSize;
                if (!isActive && distance >= 2) lineFilter = 'blur(0.7px)';
              } else if (activeStyle === 'karaoke') {
                lineOpacity = isActive ? 1 : isPast ? 0.34 : 0.28;
                lineFontSize = isActive
                  ? Math.round(preferences.lyricsSize * 1.16)
                  : preferences.lyricsSize;
              } else if (activeStyle === 'focus') {
                lineOpacity = isActive ? 1 : distance === 1 ? 0.36 : 0.12;
                lineFontSize = isActive
                  ? Math.round(preferences.lyricsSize * 1.12)
                  : Math.max(16, Math.round(preferences.lyricsSize * 0.9));
              } else if (activeStyle === 'timecode') {
                lineOpacity = isActive ? 1 : isPast ? 0.45 : 0.62;
                lineFontSize = Math.max(16, Math.round(preferences.lyricsSize * 0.88));
              }

              const lineProgress = isActive
                ? Math.max(
                    0,
                    Math.min(
                      1,
                      (effectiveTimeSec - line.timeSec) /
                        Math.max(0.4, line.endSec - line.timeSec),
                    ),
                  )
                : isPast
                  ? 1
                  : 0;

              return (
                <button
                  key={line.id}
                  ref={isActive ? activeLineRef : undefined}
                  type="button"
                  data-active={isActive ? 'true' : 'false'}
                  onClick={() => handleLineClick(line.timeSec)}
                  className={`group relative block w-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                    activeStyle === 'timecode'
                      ? 'flex items-baseline gap-5 px-4 py-2.5 rounded-lg border text-left'
                      : activeStyle === 'focus'
                        ? 'px-6 py-4 rounded-2xl border text-center'
                        : isCentered
                          ? 'px-4 py-2 rounded-xl text-center'
                          : 'pl-5 pr-3 py-2 rounded-xl text-left'
                  } ${alignMode ? 'hover:ring-2 hover:ring-white/50 cursor-crosshair' : 'hover:bg-white/5'}`}
                  style={{
                    fontFamily: activeFontFamily,
                    fontSize: `${lineFontSize}px`,
                    lineHeight: preferences.lyricsLineHeight,
                    opacity: lineOpacity,
                    filter: lineFilter,
                    borderColor:
                      activeStyle === 'focus' || activeStyle === 'timecode'
                        ? isActive
                          ? highlight
                          : 'rgba(255,255,255,0.08)'
                        : 'transparent',
                    backgroundColor:
                      activeStyle === 'focus' && isActive
                        ? `${highlight}16`
                        : activeStyle === 'timecode' && isActive
                          ? `${highlight}18`
                          : activeStyle === 'cinema' && isActive
                            ? 'rgba(255,255,255,0.04)'
                            : undefined,
                    boxShadow:
                      activeStyle === 'focus' && isActive
                        ? `0 12px 36px -14px ${highlight}66`
                        : undefined,
                  }}
                >
                  {/* Classic Editorial Left Accent Bar */}
                  {activeStyle === 'classic' && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-1 rounded-full transition-opacity duration-200"
                      style={{
                        backgroundColor: highlight,
                        opacity: isActive ? 1 : 0,
                      }}
                    />
                  )}

                  {/* Timecode Left Gutter */}
                  {activeStyle === 'timecode' && (
                    <span className="shrink-0 flex items-center gap-2 font-mono-tabular text-xs select-none min-w-[78px]">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          backgroundColor: isActive ? highlight : 'rgba(255,255,255,0.22)',
                          boxShadow: isActive ? `0 0 10px ${highlight}` : 'none',
                        }}
                      />
                      <span style={{ color: isActive ? highlight : 'rgba(255,255,255,0.45)' }}>
                        [{formatDuration(line.timeSec)}]
                      </span>
                    </span>
                  )}

                  {/* Lyric Text / Smooth Karaoke Word Fill */}
                  <span
                    className={`inline-flex flex-wrap gap-x-[0.28em] ${
                      isCentered ? 'justify-center' : 'justify-start'
                    }`}
                  >
                    {line.words.map((word, wIdx) => {
                      const progress = isActive
                        ? computeWordProgress(word, effectiveTimeSec)
                        : isPast
                          ? 1
                          : 0;

                      if (activeStyle === 'karaoke' && isActive) {
                        const pct = Math.round(progress * 100);
                        return (
                          <span
                            key={`${line.id}-w-${wIdx}`}
                            className="font-bold tracking-tight"
                            style={{
                              backgroundImage: `linear-gradient(90deg, ${highlight} ${pct}%, rgba(255,255,255,0.42) ${pct}%)`,
                              WebkitBackgroundClip: 'text',
                              backgroundClip: 'text',
                              WebkitTextFillColor: 'transparent',
                              color: 'transparent',
                              filter:
                                progress > 0 && progress < 1
                                  ? `drop-shadow(0 0 12px ${highlight}88)`
                                  : undefined,
                            }}
                          >
                            {word.text}
                          </span>
                        );
                      }

                      const wordSung = isActive && progress > 0;
                      const wordColor =
                        activeStyle === 'cinema' && isActive
                          ? wordSung
                            ? highlight
                            : '#FFFFFF'
                          : activeStyle === 'focus' && isActive
                            ? wordSung
                              ? highlight
                              : '#FFFFFF'
                            : activeStyle === 'timecode' && isActive
                              ? wordSung
                                ? highlight
                                : '#FFFFFF'
                              : wordSung
                                ? highlight
                                : isActive
                                  ? '#FFFFFF'
                                  : 'rgba(255,255,255,0.88)';

                      return (
                        <span
                          key={`${line.id}-w-${wIdx}`}
                          className={
                            activeStyle === 'timecode'
                              ? 'font-medium tracking-wide'
                              : 'font-semibold'
                          }
                          style={{
                            color: wordColor,
                            textShadow:
                              activeStyle === 'cinema' && isActive
                                ? `0 0 28px ${highlight}55`
                                : undefined,
                          }}
                        >
                          {word.text}
                        </span>
                      );
                    })}
                  </span>

                  {/* Subtle inline timestamp for Classic style */}
                  {activeStyle === 'classic' && (
                    <span className="ml-3 font-mono-tabular text-[11px] text-white/35 align-middle">
                      {formatDuration(line.timeSec)}
                    </span>
                  )}

                  {/* Karaoke active line progress bar */}
                  {activeStyle === 'karaoke' && isActive && (
                    <span
                      aria-hidden="true"
                      className="block h-[3px] mt-2.5 mx-auto rounded-full overflow-hidden bg-white/15 max-w-xs"
                    >
                      <span
                        className="block h-full rounded-full transition-[width] duration-75"
                        style={{
                          width: `${Math.round(lineProgress * 100)}%`,
                          backgroundColor: highlight,
                        }}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : lyrics.status === 'unsynchronized' ? (
          <div
            data-testid="lyrics-lines-list"
            className={`mx-auto text-white ${
              activeStyle === 'cinema' || activeStyle === 'karaoke' || activeStyle === 'focus'
                ? 'max-w-3xl text-center'
                : 'max-w-2xl text-left'
            }`}
            style={{ fontFamily: activeFontFamily }}
          >
            <div
              className="text-xs text-white/75 mb-6 pb-3 border-b flex items-center justify-between gap-2"
              style={{ borderColor: `${highlight}55` }}
            >
              <span>
                Unsynchronized lyrics provided without timestamp cues. Seeking by line is unavailable for this track.
              </span>
              <span
                className="font-mono-tabular text-[11px] uppercase tracking-wider shrink-0"
                style={{ color: highlight }}
              >
                {activeStyle}
              </span>
            </div>
            <div
              className={`whitespace-pre-line font-medium ${
                activeStyle === 'focus'
                  ? 'p-6 rounded-2xl border bg-white/[0.04]'
                  : activeStyle === 'timecode'
                    ? 'pl-5 border-l-2'
                    : ''
              }`}
              style={{
                fontFamily: activeFontFamily,
                fontSize: `${Math.max(18, preferences.lyricsSize - 2)}px`,
                lineHeight: preferences.lyricsLineHeight,
                borderColor:
                  activeStyle === 'focus' || activeStyle === 'timecode' ? highlight : undefined,
                color: 'rgba(255,255,255,0.92)',
              }}
            >
              {lyrics.plainText}
            </div>
          </div>
        ) : (
          <div className="max-w-md mx-auto text-center py-20 text-white">
            <MicVocal className="w-10 h-10 mx-auto mb-4 text-white/40" strokeWidth={1.5} />
            <h2 className="font-display text-2xl font-semibold">No lyrics available</h2>
            <p className="text-sm text-white/65 mt-2 leading-relaxed">
              “{track.title}” appears to be an instrumental track or does not yet have licensed synchronized lyrics in LRCLIB.
            </p>
          </div>
        )}
      </div>

      {/* Return to Active Line Floating Action */}
      {manualScroll && lyrics.status === 'synchronized' && (
        <div className="absolute bottom-6 right-6 z-20">
          <button
            type="button"
            onClick={returnToActiveLine}
            className="px-4 py-2 rounded-full text-xs font-medium bg-white text-black shadow-xl hover:opacity-90 transition-opacity flex items-center gap-2"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Sync to current line</span>
          </button>
        </div>
      )}

      {/* Shareable Lyric Card Modal */}
      {shareOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Share lyric card"
            className="w-full max-w-3xl bg-[var(--sonara-surface)] text-[var(--sonara-text)] border border-[var(--sonara-border)] rounded-2xl overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-12"
          >
            {/* Preview Card */}
            <div className="md:col-span-6 p-6 bg-[var(--sonara-bg)] flex items-center justify-center">
              <div
                className="w-full aspect-[4/5] rounded-xl p-6 flex flex-col justify-between shadow-xl border border-white/10"
                style={{
                  background:
                    cardTheme === 'obsidian'
                      ? 'linear-gradient(155deg, #0C0D10, #1A1C24)'
                      : cardTheme === 'glass'
                        ? `linear-gradient(155deg, #111827, ${track.accentHex})`
                        : cardTheme === 'editorial'
                          ? 'linear-gradient(155deg, #F5F5F2, #E7E5DF)'
                          : 'linear-gradient(155deg, #1A130D, #3B1F0F)',
                  color: cardTheme === 'editorial' ? '#111317' : '#FFFFFF',
                }}
              >
                <div className="flex items-center gap-3">
                  <ArtworkImage
                    src={track.artworkUrl}
                    alt={track.title}
                    accentHex={track.accentHex}
                    className="w-10 h-10 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-display font-semibold text-sm truncate">
                      {track.title}
                    </div>
                    <div className="text-xs opacity-70 truncate">{track.artist}</div>
                  </div>
                </div>

                <div className="space-y-2.5 my-4" style={{ fontFamily: activeFontFamily }}>
                  {selectedTexts.map((txt, i) => (
                    <p key={i} className="text-lg font-semibold leading-snug">
                      {txt}
                    </p>
                  ))}
                </div>

                <div className="font-mono-tabular text-[10px] opacity-60 tracking-widest">
                  SONARA · LIVE LYRICS
                </div>
              </div>
            </div>

            {/* Selection & Export Controls */}
            <div className="md:col-span-6 p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display text-lg font-semibold">Share Lyric Card</h3>
                  <button
                    type="button"
                    onClick={() => setShareOpen(false)}
                    aria-label="Close share lyric card modal"
                    className="p-1.5 rounded-lg hover:bg-[var(--sonara-surface-elevated)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="mb-4">
                  <div className="text-xs text-[var(--sonara-text-muted)] mb-2">Card Style</div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'obsidian', label: 'Obsidian' },
                        { id: 'glass', label: 'Album Gradient' },
                        { id: 'editorial', label: 'Alabaster Print' },
                        { id: 'warm', label: 'Amber Vinyl' },
                      ] as const
                    ).map((style) => (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() => setCardTheme(style.id)}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          cardTheme === style.id
                            ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                            : 'border-[var(--sonara-border)] text-[var(--sonara-text-muted)]'
                        }`}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>

                {lyrics.status === 'synchronized' && (
                  <div>
                    <div className="text-xs text-[var(--sonara-text-muted)] mb-2">
                      Pick up to 4 lines ({selectedLineIds.length}/4)
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                      {lyrics.lines.map((line) => {
                        const chosen = selectedLineIds.includes(line.id);
                        return (
                          <button
                            key={line.id}
                            type="button"
                            onClick={() => toggleSelectLineForCard(line.id)}
                            className={`w-full text-left px-3 py-1.5 rounded-lg text-xs transition-colors ${
                              chosen
                                ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)] font-medium'
                                : 'hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text-muted)]'
                            }`}
                          >
                            {line.text}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleDownloadLyricCard}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                {downloaded ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                <span>{downloaded ? 'PNG Card Saved' : 'Download High-Res PNG'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
