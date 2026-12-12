import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Disc3,
  Heart,
  ListMusic,
  Maximize2,
  MicVocal,
  MonitorSpeaker,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ArtworkShape,
  LyricLine,
  MiniPlayerPosition,
  PlayerLayoutMode,
  RepeatMode,
  SpotifyDevice,
  Track,
} from '../types/music';
import { computeReactiveAudioFrame, formatDuration, sampleLogSpectrum } from '../utils/musicLogic';
import { sonaraAudioEngine } from '../lib/audioEngine';
import { ArtworkImage } from './ArtworkImage';

interface MusicPlayerProps {
  track: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  liked: boolean;
  layoutMode: PlayerLayoutMode;
  miniPosition: MiniPlayerPosition;
  artworkShape: ArtworkShape;
  dynamicArtworkBg: boolean;
  queueCount: number;
  expanded: boolean;
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  spotifyConnected: boolean;
  playbackSourceKind?: 'spotify-full' | 'apple-full' | 'preview' | 'synth';
  spotifyPlaybackNotice?: string | null;
  activeLyricLine?: LyricLine | null;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onChangeLayout: (mode: PlayerLayoutMode) => void;
  onToggleExpand: () => void;
  onToggleQueue: () => void;
  onOpenLyrics: () => void;
  onSelectDevice: (deviceId: string) => void;
  onRefreshDevices?: () => void;
}

const LAYOUT_MODES: { id: PlayerLayoutMode; label: string; desc: string }[] = [
  { id: 'large', label: 'Large Art', desc: 'Elevated sleeve & ambient glow' },
  { id: 'vinyl', label: 'Vinyl', desc: 'Spinning 33⅓ RPM turntable disc' },
  { id: 'waveform', label: 'Waveform', desc: 'Interactive live audio waveform' },
  { id: 'minimalist', label: 'Minimalist', desc: 'Compact hardware telemetry strip' },
  { id: 'neon', label: 'Studio Neon', desc: 'Luminous neon frame & glow deck' },
  { id: 'text', label: 'Minimal Text', desc: 'Pure typography & live lyric bar' },
];

function WaveformCanvas({
  trackId,
  bpm,
  currentTimeSec,
  isPlaying,
  progressRatio,
  accentHex,
  onSeekRatio,
  compact = false,
}: {
  trackId: string;
  bpm: number;
  currentTimeSec: number;
  isPlaying: boolean;
  progressRatio: number;
  accentHex: string;
  onSeekRatio: (ratio: number) => void;
  compact?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clockRef = useRef<{ baseSec: number; stampedAtMs: number }>({
    baseSec: currentTimeSec,
    stampedAtMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    clockRef.current = { baseSec: currentTimeSec, stampedAtMs: performance.now() };
  }, [currentTimeSec, trackId, isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bars = compact ? 48 : 68;
    const freqData = new Uint8Array(512);
    const smoothBars = new Float32Array(bars);
    let rafId = 0;

    // Seed unique static waveform contour for this track so every track has its own silhouette
    let seed = 0;
    for (let i = 0; i < trackId.length; i++) {
      seed = (seed * 31 + trackId.charCodeAt(i)) % 9973;
    }

    const draw = (nowMs: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth || (compact ? 360 : 640);
      const height = canvas.clientHeight || (compact ? 28 : 120);
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const elapsed = isPlaying ? Math.max(0, (nowMs - clockRef.current.stampedAtMs) / 1000) : 0;
      const liveTime = clockRef.current.baseSec + elapsed;

      const hasAudio = sonaraAudioEngine.getFrequencyData(freqData);
      const logBands = hasAudio ? sampleLogSpectrum(freqData, bars) : null;
      let reactiveFreq: Uint8Array | null = null;
      if (!hasAudio && isPlaying) {
        reactiveFreq = computeReactiveAudioFrame({
          trackId,
          bpm,
          currentTimeSec: liveTime,
          isPlaying: true,
          binCount: bars,
        }).freq;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const gap = compact ? 2 : 4;
      const barWidth = Math.max(2, (width - (bars - 1) * gap) / bars);
      const midY = height / 2;

      for (let i = 0; i < bars; i++) {
        const ratio = i / bars;
        const baseEnvelope =
          0.26 +
          0.38 * Math.abs(Math.sin(i * 0.41 + seed * 0.07)) +
          0.24 * Math.abs(Math.cos(i * 0.23 + seed * 0.13));

        let targetAmp = baseEnvelope * 0.45;
        if (logBands) {
          // Blend track waveform silhouette with live logarithmic audio level so seek bar stays legible across the full width
          targetAmp = Math.max(0.16, baseEnvelope * 0.36 + logBands[i] * 0.68);
        } else if (reactiveFreq) {
          const liveLevel = reactiveFreq[i] / 255;
          targetAmp = Math.max(0.16, baseEnvelope * 0.38 + liveLevel * 0.66);
        }

        smoothBars[i] = smoothBars[i] === 0 ? targetAmp : smoothBars[i] + (targetAmp - smoothBars[i]) * 0.32;
        const barH = Math.max(compact ? 3 : 6, smoothBars[i] * (height - (compact ? 4 : 16)));
        const x = i * (barWidth + gap);
        const y = midY - barH / 2;

        ctx.fillStyle = ratio <= progressRatio ? accentHex : 'rgba(148, 155, 168, 0.34)';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, compact ? 2 : 3);
        ctx.fill();
      }
      ctx.restore();

      if (isPlaying || sonaraAudioEngine.getLiveInputMode() !== 'off') {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [trackId, bpm, isPlaying, progressRatio, accentHex, compact]);

  return (
    <canvas
      ref={canvasRef}
      data-testid={compact ? 'mini-player-waveform-canvas' : 'player-waveform-canvas'}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        onSeekRatio(ratio);
      }}
      className={compact ? 'w-full h-7 cursor-pointer' : 'w-full h-28 cursor-pointer'}
      aria-label="Interactive audio waveform seek bar"
    />
  );
}

export function MusicPlayer({
  track,
  isPlaying,
  currentTimeSec,
  volume,
  muted,
  shuffle,
  repeat,
  liked,
  layoutMode,
  miniPosition,
  artworkShape,
  dynamicArtworkBg,
  queueCount,
  expanded,
  devices,
  activeDeviceId,
  spotifyConnected,
  playbackSourceKind,
  spotifyPlaybackNotice,
  activeLyricLine,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onChangeLayout,
  onToggleExpand,
  onToggleQueue,
  onOpenLyrics,
  onSelectDevice,
  onRefreshDevices,
}: MusicPlayerProps) {
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [hoverSeekRatio, setHoverSeekRatio] = useState<number | null>(null);
  const [bassEnergy, setBassEnergy] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const progressRatio = track.durationSec > 0 ? Math.min(1, currentTimeSec / track.durationSec) : 0;

  useEffect(() => {
    if (!isPlaying) {
      setBassEnergy(0);
      return;
    }
    const freq = new Uint8Array(64);
    let rafId = 0;
    let smoothed = 0;

    const tick = (nowMs: number) => {
      let rawBass = 0;
      if (sonaraAudioEngine.getFrequencyData(freq)) {
        let sum = 0;
        for (let i = 0; i < 6; i++) sum += freq[i];
        rawBass = sum / (6 * 255);
      } else {
        const frame = computeReactiveAudioFrame({
          trackId: track.id,
          bpm: track.bpm,
          currentTimeSec: nowMs / 1000,
          isPlaying: true,
          binCount: 16,
        }).freq;
        rawBass = ((frame[0] || 0) + (frame[1] || 0)) / 510;
      }
      smoothed = smoothed + (rawBass - smoothed) * 0.22;
      setBassEnergy(smoothed);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, track.id, track.bpm]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.changedTouches[0];
    if (touch) {
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    }
  };

  const handleTouchEnd = (e: React.TouchEvent, allowCollapse: boolean) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) onNext();
      else onPrev();
    } else if (allowCollapse && dy > 80 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      onToggleExpand();
    }
  };

  const renderTransportControls = (large = false) => (
    <div className={`flex items-center justify-center ${large ? 'gap-5' : 'gap-1.5 sm:gap-2.5'}`}>
      <button
        type="button"
        onClick={onToggleShuffle}
        aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
        aria-pressed={shuffle}
        className={`${large ? 'inline-flex' : 'hidden sm:inline-flex'} p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)] ${
          shuffle
            ? 'text-[var(--sonara-accent)]'
            : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
        }`}
      >
        <Shuffle className={large ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
      </button>

      <button
        type="button"
        onClick={onPrev}
        aria-label="Previous track"
        className="p-2 rounded-lg text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)]"
      >
        <SkipBack className={large ? 'w-5 h-5' : 'w-4 h-4'} fill="currentColor" />
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pause playback' : 'Play track'}
        className={`${
          large ? 'w-14 h-14' : 'w-10 h-10'
        } rounded-full flex items-center justify-center transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--sonara-accent)]`}
        style={{
          backgroundColor: 'var(--sonara-accent)',
          color: 'var(--sonara-accent-contrast)',
          boxShadow: isPlaying
            ? `0 0 ${Math.round(14 + bassEnergy * 24)}px -2px color-mix(in srgb, var(--sonara-accent) ${Math.round(55 + bassEnergy * 40)}%, transparent)`
            : '0 4px 14px -4px rgba(0, 0, 0, 0.45)',
          transform: isPlaying ? `scale(${1 + bassEnergy * 0.06})` : undefined,
        }}
      >
        {isPlaying ? (
          <Pause className={large ? 'w-6 h-6' : 'w-4 h-4'} fill="currentColor" />
        ) : (
          <Play className={`${large ? 'w-6 h-6' : 'w-4 h-4'} translate-x-0.5`} fill="currentColor" />
        )}
      </button>

      <button
        type="button"
        onClick={onNext}
        aria-label="Next track"
        className="p-2 rounded-lg text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)]"
      >
        <SkipForward className={large ? 'w-5 h-5' : 'w-4 h-4'} fill="currentColor" />
      </button>

      <button
        type="button"
        onClick={onCycleRepeat}
        aria-label={`Repeat mode: ${repeat}`}
        className={`${large ? 'inline-flex' : 'hidden sm:inline-flex'} p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)] ${
          repeat !== 'off'
            ? 'text-[var(--sonara-accent)]'
            : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
        }`}
      >
        {repeat === 'one' ? (
          <Repeat1 className={large ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
        ) : (
          <Repeat className={large ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
        )}
      </button>
    </div>
  );

  const renderProgressBar = (showTimestamps = true) => (
    <div className="w-full flex items-center gap-3 group/scrub">
      {showTimestamps && (
        <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] w-9 text-right shrink-0">
          {formatDuration(currentTimeSec)}
        </span>
      )}
      <div
        className="relative flex-1 flex items-center py-1.5"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width > 0) {
            setHoverSeekRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
          }
        }}
        onMouseLeave={() => setHoverSeekRatio(null)}
      >
        {hoverSeekRatio !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[var(--sonara-surface-elevated)] border border-[var(--sonara-border)] font-mono-tabular text-[10px] font-semibold text-[var(--sonara-text)] shadow-lg whitespace-nowrap"
            style={{ left: `${hoverSeekRatio * 100}%` }}
          >
            {formatDuration(hoverSeekRatio * track.durationSec)}
          </div>
        )}
        <input
          type="range"
          min={0}
          max={Math.max(1, track.durationSec)}
          step={0.5}
          value={Math.min(track.durationSec, currentTimeSec)}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek track progress"
          className="sonara-range w-full transition-all"
          style={{
            background: `linear-gradient(to right, var(--sonara-accent) ${progressRatio * 100}%, var(--sonara-border) ${progressRatio * 100}%)`,
            height: hoverSeekRatio !== null ? '6px' : '4px',
            borderRadius: '999px',
          }}
        />
      </div>
      {showTimestamps && (
        <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] w-9 shrink-0">
          {formatDuration(track.durationSec)}
        </span>
      )}
    </div>
  );

  return (
    <>
      {/* Full-Screen Expandable Ultimate Player */}
      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Expanded SONARA music player"
          className="fixed inset-0 z-50 flex flex-col bg-[var(--sonara-bg)] text-[var(--sonara-text)] overflow-y-auto"
        >
          {/* Ambient dynamic blurred artwork + radial color aura */}
          {dynamicArtworkBg && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 overflow-hidden transition-opacity duration-700"
            >
              {track.artworkUrl && (
                <img
                  src={track.artworkUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl saturate-150 opacity-25 sonara-hero-aura"
                />
              )}
              <div
                className="absolute inset-0 opacity-45"
                style={{
                  background: `radial-gradient(circle at 25% 25%, ${track.accentHex}77, transparent 55%), radial-gradient(circle at 78% 78%, var(--sonara-accent)55, transparent 60%)`,
                }}
              />
            </div>
          )}
          {/* Top Bar inside Expanded Player */}
          <div className="relative z-10 flex items-center justify-between gap-4 px-5 md:px-10 h-16 border-b border-[var(--sonara-border)] shrink-0">
            <button
              type="button"
              onClick={onToggleExpand}
              aria-label="Collapse full-screen player"
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)] transition-colors"
            >
              <ChevronDown className="w-4 h-4" />
              <span>Minimize</span>
            </button>

            {/* 6 Player Layout Switcher */}
            <div
              role="tablist"
              aria-label="Player layout modes"
              className="flex items-center gap-1 p-1 rounded-lg bg-[var(--sonara-surface)] border border-[var(--sonara-border)] overflow-x-auto max-w-[60vw]"
            >
              {LAYOUT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={layoutMode === m.id}
                  onClick={() => onChangeLayout(m.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    layoutMode === m.id
                      ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onToggleExpand();
                  onOpenLyrics();
                }}
                aria-label="Open live lyrics"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <MicVocal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lyrics</span>
              </button>
              <button
                type="button"
                onClick={onToggleQueue}
                aria-label="Open queue drawer"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <ListMusic className="w-3.5 h-3.5" />
                <span className="font-mono-tabular">{queueCount}</span>
              </button>
            </div>
          </div>

          {/* Main Stage by Layout Mode with animated track transitions & swipe gestures */}
          <div
            key={`${track.id}-${layoutMode}`}
            onTouchStart={handleTouchStart}
            onTouchEnd={(e) => handleTouchEnd(e, true)}
            className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-8 md:px-12 max-w-5xl w-full mx-auto sonara-animate-enter"
          >
            {layoutMode === 'vinyl' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-center w-full">
                <div className="relative flex items-center justify-center">
                  {/* Vinyl Record Platter */}
                  <div className="relative w-72 h-72 sm:w-88 sm:h-88 flex items-center justify-center">
                    <div
                      className={`w-full h-full rounded-full p-5 shadow-2xl border border-white/10 animate-vinyl-spin ${
                        isPlaying ? '' : 'animate-vinyl-paused'
                      }`}
                      style={{
                        background:
                          'repeating-radial-gradient(circle at center, #111317 0px, #111317 3px, #1b1e25 4px, #111317 6px)',
                      }}
                    >
                      <div className="w-full h-full rounded-full flex items-center justify-center relative">
                        <div className="w-32 h-32 sm:w-36 sm:h-36 rounded-full overflow-hidden border-4 border-[#0c0d10] shadow-lg relative">
                          <ArtworkImage
                            src={track.artworkUrl}
                            alt={`${track.title} vinyl center label`}
                            accentHex={track.accentHex}
                            shape="circle"
                            className="w-full h-full"
                          />
                          <div className="absolute inset-0 m-auto w-4 h-4 rounded-full bg-[#0c0d10] border border-white/25" />
                        </div>
                      </div>
                    </div>

                    {/* Tonearm */}
                    <div
                      aria-hidden="true"
                      className="hidden sm:block absolute -top-2 right-2 w-24 h-40 pointer-events-none origin-top-right transition-transform duration-500"
                      style={{
                        transform: isPlaying ? 'rotate(22deg)' : 'rotate(4deg)',
                      }}
                    >
                      <div className="w-7 h-7 rounded-full bg-zinc-700 border-2 border-zinc-400 ml-auto shadow" />
                      <div className="w-1 h-28 bg-gradient-to-b from-zinc-300 to-zinc-500 ml-auto mr-3 -mt-1 rounded-full" />
                      <div className="w-3 h-5 bg-[var(--sonara-accent)] ml-auto mr-2 -mt-1 rounded-sm" />
                    </div>
                  </div>
                </div>

                <div className="space-y-6">
                  <div>
                    <p className="text-xs text-[var(--sonara-text-muted)] mb-2">
                      33⅓ RPM · {track.album} · {track.year}
                    </p>
                    <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-balance">
                      {track.title}
                    </h2>
                    <p className="text-lg text-[var(--sonara-text-muted)] mt-1">{track.artist}</p>
                  </div>
                  {renderProgressBar(true)}
                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={onToggleLike}
                      aria-label={liked ? 'Remove from liked songs' : 'Save to liked songs'}
                      className="p-2.5 rounded-lg border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)]"
                    >
                      <Heart
                        className="w-5 h-5"
                        style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                        fill={liked ? 'currentColor' : 'none'}
                      />
                    </button>
                    {renderTransportControls(true)}
                    <div className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                      {track.bpm} BPM
                    </div>
                  </div>
                </div>
              </div>
            )}

            {layoutMode === 'large' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center w-full">
                <div className="lg:col-span-6 flex justify-center">
                  <div className="w-72 h-72 sm:w-96 sm:h-96 shadow-2xl border border-[var(--sonara-border)] sonara-radius overflow-hidden">
                    <ArtworkImage
                      src={track.artworkUrl}
                      alt={`${track.title} album cover`}
                      accentHex={track.accentHex}
                      shape={artworkShape}
                      className="w-full h-full"
                    />
                  </div>
                </div>
                <div className="lg:col-span-6 space-y-6">
                  <div>
                    <p className="text-xs text-[var(--sonara-text-muted)] mb-2">
                      {track.album} · {track.genre} · {track.bitrateLabel}
                    </p>
                    <h2 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-balance">
                      {track.title}
                    </h2>
                    <p className="text-lg text-[var(--sonara-text-muted)] mt-2">{track.artist}</p>
                  </div>

                  {activeLyricLine && (
                    <p className="text-sm text-[var(--sonara-text)]/80 italic border-t border-[var(--sonara-border)] pt-4">
                      “{activeLyricLine.text}”
                    </p>
                  )}

                  {renderProgressBar(true)}
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={onToggleLike}
                      aria-label={liked ? 'Remove from liked songs' : 'Save to liked songs'}
                      className="p-2.5 rounded-lg border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)]"
                    >
                      <Heart
                        className="w-5 h-5"
                        style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                        fill={liked ? 'currentColor' : 'none'}
                      />
                    </button>
                    {renderTransportControls(true)}
                    <button
                      type="button"
                      onClick={onToggleMute}
                      aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                      className="p-2.5 rounded-lg border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)]"
                    >
                      {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {layoutMode === 'waveform' && (
              <div className="w-full max-w-3xl space-y-8">
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  <ArtworkImage
                    src={track.artworkUrl}
                    alt={track.title}
                    accentHex={track.accentHex}
                    shape={artworkShape}
                    className="w-28 h-28 shrink-0 border border-[var(--sonara-border)]"
                  />
                  <div className="text-center sm:text-left min-w-0">
                    <p className="text-xs text-[var(--sonara-text-muted)]">
                      {track.album} · {track.bitrateLabel} · {track.bpm} BPM
                    </p>
                    <h2 className="font-display text-3xl sm:text-4xl font-semibold mt-1 truncate">
                      {track.title}
                    </h2>
                    <p className="text-base text-[var(--sonara-text-muted)]">{track.artist}</p>
                  </div>
                </div>

                <div className="p-5 border border-[var(--sonara-border)] bg-[var(--sonara-surface)] sonara-radius">
                  <WaveformCanvas
                    trackId={track.id}
                    bpm={track.bpm}
                    currentTimeSec={currentTimeSec}
                    isPlaying={isPlaying}
                    progressRatio={progressRatio}
                    accentHex={track.accentHex}
                    onSeekRatio={(ratio) => onSeek(ratio * track.durationSec)}
                  />
                  <div className="flex justify-between font-mono-tabular text-xs text-[var(--sonara-text-muted)] mt-2">
                    <span>{formatDuration(currentTimeSec)}</span>
                    <span>Click waveform to seek</span>
                    <span>{formatDuration(track.durationSec)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-center">{renderTransportControls(true)}</div>
              </div>
            )}

            {layoutMode === 'minimalist' && (
              <div className="w-full max-w-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] p-8 sonara-radius space-y-7">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <ArtworkImage
                      src={track.artworkUrl}
                      alt={track.title}
                      accentHex={track.accentHex}
                      shape="square"
                      className="w-16 h-16 shrink-0"
                    />
                    <div className="min-w-0">
                      <h2 className="font-display text-2xl font-semibold truncate">{track.title}</h2>
                      <p className="text-sm text-[var(--sonara-text-muted)] truncate">
                        {track.artist} · {track.album}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleLike}
                    aria-label={liked ? 'Unlike track' : 'Like track'}
                    className="p-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)]"
                  >
                    <Heart
                      className="w-5 h-5"
                      style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                      fill={liked ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-4 border-y border-[var(--sonara-border)] py-4 font-mono-tabular text-xs">
                  <div>
                    <div className="text-[var(--sonara-text-muted)]">Tempo</div>
                    <div className="mt-1 font-medium">{track.bpm} BPM</div>
                  </div>
                  <div>
                    <div className="text-[var(--sonara-text-muted)]">Format</div>
                    <div className="mt-1 font-medium">{track.bitrateLabel}</div>
                  </div>
                  <div>
                    <div className="text-[var(--sonara-text-muted)]">Elapsed</div>
                    <div className="mt-1 font-medium">
                      {formatDuration(currentTimeSec)} / {formatDuration(track.durationSec)}
                    </div>
                  </div>
                </div>

                {renderProgressBar(false)}
                {renderTransportControls(true)}
              </div>
            )}

            {layoutMode === 'neon' && (
              <div
                className="w-full max-w-3xl p-8 sm:p-10 sonara-radius border relative overflow-hidden"
                style={{
                  borderColor: `${track.accentHex}66`,
                  background: `linear-gradient(145deg, rgba(12,13,16,0.92), rgba(20,22,27,0.88))`,
                  boxShadow: `0 0 60px -20px ${track.accentHex}66`,
                }}
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                  <div className="md:col-span-5 flex justify-center">
                    <div
                      className="p-1.5 sonara-radius"
                      style={{
                        background: `linear-gradient(135deg, ${track.accentHex}, var(--sonara-accent))`,
                      }}
                    >
                      <ArtworkImage
                        src={track.artworkUrl}
                        alt={track.title}
                        accentHex={track.accentHex}
                        shape={artworkShape}
                        className="w-56 h-56 sm:w-64 sm:h-64"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-7 space-y-6 text-white">
                    <div>
                      <p className="font-mono-tabular text-xs text-white/60">
                        {track.genre} · {track.mood} · {track.year}
                      </p>
                      <h2 className="font-display text-3xl sm:text-4xl font-semibold mt-1">
                        {track.title}
                      </h2>
                      <p className="text-base text-white/75 mt-1">{track.artist}</p>
                    </div>
                    {renderProgressBar(true)}
                    {renderTransportControls(true)}
                  </div>
                </div>
              </div>
            )}

            {layoutMode === 'text' && (
              <div className="w-full max-w-2xl text-center space-y-8">
                <p className="font-mono-tabular text-xs text-[var(--sonara-text-muted)]">
                  {track.album} · {track.year} · {track.genre}
                </p>
                <div>
                  <h2 className="font-display text-4xl sm:text-6xl font-semibold tracking-tight text-balance">
                    {track.title}
                  </h2>
                  <p className="text-xl text-[var(--sonara-text-muted)] mt-3">{track.artist}</p>
                </div>
                {activeLyricLine && (
                  <p className="text-lg text-[var(--sonara-text)]/85 max-w-lg mx-auto leading-relaxed">
                    {activeLyricLine.text}
                  </p>
                )}
                <div className="max-w-md mx-auto">{renderProgressBar(true)}</div>
                {renderTransportControls(true)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Persistent Bottom / Floating Mini-Player — transforms dynamically across all 6 Player Modes */}
      <footer
        aria-label="SONARA playback bar"
        data-player-mode={layoutMode}
        onTouchStart={handleTouchStart}
        onTouchEnd={(e) => handleTouchEnd(e, false)}
        className={`relative z-30 border-t transition-all duration-300 ${
          layoutMode === 'neon'
            ? 'bg-[#090A10]/95 text-white border-t-2'
            : layoutMode === 'minimalist'
              ? 'bg-[var(--sonara-bg)] border-[var(--sonara-border)]'
              : 'sonara-glass border-[var(--sonara-border)]'
        } ${
          miniPosition === 'floating'
            ? 'mx-3 mb-3 rounded-2xl border shadow-2xl'
            : 'w-full'
        }`}
        style={
          layoutMode === 'neon'
            ? {
                borderColor: `${track.accentHex}88`,
                boxShadow: `0 -10px ${Math.round(32 + bassEnergy * 24)}px -12px ${track.accentHex}88`,
              }
            : dynamicArtworkBg
              ? {
                  backgroundImage: `linear-gradient(90deg, ${track.accentHex}${isPlaying ? '2E' : '18'} 0%, transparent 46%, transparent 100%)`,
                  boxShadow: isPlaying
                    ? `inset 0 1px 0 0 rgba(255,255,255,0.1), 0 -8px ${Math.round(24 + bassEnergy * 22)}px -14px ${track.accentHex}55`
                    : 'inset 0 1px 0 0 rgba(255,255,255,0.06)',
                }
              : undefined
        }
      >
        {/* Top specular glass edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent"
        />

        {/* Slim mobile progress indicator */}
        <div className="md:hidden w-full h-0.5 bg-[var(--sonara-border)]">
          <div
            className="h-full transition-all duration-200"
            style={{
              width: `${Math.round(progressRatio * 100)}%`,
              backgroundColor: layoutMode === 'neon' ? track.accentHex : 'var(--sonara-accent)',
            }}
          />
        </div>

        <div
          className={`px-3 sm:px-4 md:px-6 flex items-center justify-between gap-2 sm:gap-4 transition-all duration-300 ${
            layoutMode === 'minimalist'
              ? 'h-[58px] md:h-[64px]'
              : layoutMode === 'large' || layoutMode === 'vinyl'
                ? 'h-[72px] md:h-[88px]'
                : 'h-[68px] md:h-20'
          }`}
        >
          {/* Left: Track Info (adapts to Vinyl, Large Art, Minimalist, Studio Neon, Minimal Text) */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 md:flex-none md:w-1/3">
            {layoutMode !== 'text' && (
              <button
                type="button"
                onClick={onToggleExpand}
                aria-label="Expand full-screen player"
                className="relative group shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)] rounded-lg"
              >
                {layoutMode === 'vinyl' ? (
                  <div className="relative w-12 h-12 md:w-14 md:h-14 flex items-center justify-center">
                    <div
                      className={`w-full h-full rounded-full p-2 border border-white/15 shadow-lg animate-vinyl-spin ${
                        isPlaying ? '' : 'animate-vinyl-paused'
                      }`}
                      style={{
                        background:
                          'repeating-radial-gradient(circle at center, #101216 0px, #101216 2px, #232732 3px, #101216 4px)',
                      }}
                    >
                      <div className="w-full h-full rounded-full overflow-hidden relative border border-black/80">
                        <ArtworkImage
                          src={track.artworkUrl}
                          alt={`${track.title} vinyl center label`}
                          accentHex={track.accentHex}
                          shape="circle"
                          className="w-full h-full"
                        />
                        <div className="absolute inset-0 m-auto w-2 h-2 rounded-full bg-[#0b0c10] border border-white/30" />
                      </div>
                    </div>
                    <div
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 w-1 h-5 rounded-full bg-zinc-300 origin-top transition-transform duration-300 pointer-events-none"
                      style={{ transform: isPlaying ? 'rotate(24deg)' : 'rotate(4deg)' }}
                    />
                  </div>
                ) : layoutMode === 'neon' ? (
                  <div
                    className="p-[2px] rounded-xl transition-shadow"
                    style={{
                      background: `linear-gradient(135deg, ${track.accentHex}, var(--sonara-accent))`,
                      boxShadow: `0 0 18px -2px ${track.accentHex}99`,
                    }}
                  >
                    <ArtworkImage
                      src={track.artworkUrl}
                      alt={`${track.title} cover art`}
                      accentHex={track.accentHex}
                      shape={artworkShape}
                      className="w-11 h-11 md:w-12 md:h-12"
                    />
                  </div>
                ) : (
                  <ArtworkImage
                    src={track.artworkUrl}
                    alt={`${track.title} cover art`}
                    accentHex={track.accentHex}
                    shape={layoutMode === 'minimalist' ? 'square' : artworkShape}
                    className={`border border-[var(--sonara-border)] transition-all ${
                      layoutMode === 'large'
                        ? 'w-12 h-12 md:w-14 md:h-14 shadow-lg'
                        : layoutMode === 'minimalist'
                          ? 'w-9 h-9 md:w-10 md:h-10'
                          : 'w-11 h-11 md:w-12 md:h-12'
                    }`}
                  />
                )}
                {isPlaying && layoutMode !== 'vinyl' && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 backdrop-blur-sm flex items-end gap-[2px] h-3.5 pointer-events-none group-hover:opacity-0 transition-opacity"
                  >
                    <span
                      className="w-[2px] h-full rounded-full sonara-eq-bar-1"
                      style={{ backgroundColor: track.accentHex || 'var(--sonara-accent)' }}
                    />
                    <span
                      className="w-[2px] h-full rounded-full sonara-eq-bar-2"
                      style={{ backgroundColor: track.accentHex || 'var(--sonara-accent)' }}
                    />
                    <span
                      className="w-[2px] h-full rounded-full sonara-eq-bar-3"
                      style={{ backgroundColor: track.accentHex || 'var(--sonara-accent)' }}
                    />
                  </span>
                )}
                <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-lg">
                  <Maximize2 className="w-4 h-4 text-white" />
                </span>
              </button>
            )}

            <div className="min-w-0">
              <button
                type="button"
                onClick={onToggleExpand}
                className={`block hover:underline truncate max-w-full text-left ${
                  layoutMode === 'text'
                    ? 'font-display text-base md:text-lg font-semibold tracking-tight text-[var(--sonara-text)]'
                    : layoutMode === 'neon'
                      ? 'text-sm font-semibold text-white'
                      : layoutMode === 'minimalist'
                        ? 'font-mono-tabular text-xs md:text-sm font-semibold text-[var(--sonara-text)]'
                        : 'text-sm font-semibold text-[var(--sonara-text)]'
                }`}
              >
                {track.title}
              </button>
              <div
                className={`truncate ${
                  layoutMode === 'neon'
                    ? 'text-xs text-white/70'
                    : 'text-xs text-[var(--sonara-text-muted)]'
                }`}
              >
                {layoutMode === 'vinyl' && (
                  <span className="font-mono-tabular text-[10px] text-[var(--sonara-accent)] mr-1.5">
                    33⅓ RPM ·
                  </span>
                )}
                {layoutMode === 'minimalist'
                  ? `${track.artist} · ${track.bpm} BPM`
                  : layoutMode === 'large'
                    ? `${track.artist} · ${track.album}`
                    : track.artist}
              </div>
              {layoutMode === 'text' && activeLyricLine && (
                <div className="hidden lg:block text-[11px] text-[var(--sonara-accent)] truncate italic mt-0.5">
                  “{activeLyricLine.text}”
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleLike}
              aria-label={liked ? `Remove ${track.title} from liked songs` : `Like ${track.title}`}
              className="hidden sm:inline-flex p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] transition-colors shrink-0"
            >
              <Heart
                className="w-4 h-4"
                style={liked ? { color: 'var(--sonara-accent)' } : undefined}
                fill={liked ? 'currentColor' : 'none'}
              />
            </button>
          </div>

          {/* Center: Transport & Seek (Waveform mode renders live interactive waveform canvas) */}
          <div className="flex flex-col items-center justify-center shrink-0 md:flex-1 max-w-xl gap-1">
            {renderTransportControls(false)}
            <div className="hidden md:flex w-full items-center gap-2.5">
              {layoutMode === 'waveform' ? (
                <>
                  <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] w-9 text-right shrink-0">
                    {formatDuration(currentTimeSec)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <WaveformCanvas
                      trackId={track.id}
                      bpm={track.bpm}
                      currentTimeSec={currentTimeSec}
                      isPlaying={isPlaying}
                      progressRatio={progressRatio}
                      accentHex={track.accentHex}
                      onSeekRatio={(ratio) => onSeek(ratio * track.durationSec)}
                      compact
                    />
                  </div>
                  <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] w-9 shrink-0">
                    {formatDuration(track.durationSec)}
                  </span>
                </>
              ) : (
                renderProgressBar(layoutMode !== 'minimalist')
              )}
            </div>
          </div>

          {/* Right: Interactive Player Mode Picker, Lyrics, Queue, Devices, Volume, Expand */}
          <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0 md:w-1/3">
            <div className="relative hidden sm:block">
              <button
                type="button"
                data-testid="player-mode-trigger"
                onClick={() => {
                  setLayoutMenuOpen((prev) => !prev);
                  setDevicesOpen(false);
                }}
                aria-label={`Player mode: ${LAYOUT_MODES.find((m) => m.id === layoutMode)?.label}`}
                aria-expanded={layoutMenuOpen}
                title="Switch Player Layout Mode"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  layoutMenuOpen
                    ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)]/80 text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]'
                }`}
              >
                <Disc3 className="w-3.5 h-3.5 text-[var(--sonara-accent)]" />
                <span>{LAYOUT_MODES.find((m) => m.id === layoutMode)?.label}</span>
              </button>

              {layoutMenuOpen && (
                <div
                  role="menu"
                  aria-label="Choose player layout mode"
                  className="absolute right-0 bottom-12 w-64 p-2.5 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text)] shadow-2xl z-50 space-y-1"
                >
                  <div className="flex items-center justify-between px-2 py-1 mb-1 border-b border-[var(--sonara-border)]">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sonara-text-muted)]">
                      Player Mode
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLayoutMenuOpen(false);
                        if (!expanded) onToggleExpand();
                      }}
                      className="text-[11px] text-[var(--sonara-accent)] hover:underline font-medium"
                    >
                      Full-Screen
                    </button>
                  </div>
                  {LAYOUT_MODES.map((m) => {
                    const active = layoutMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onChangeLayout(m.id);
                          setLayoutMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex flex-col ${
                          active
                            ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                            : 'hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                        }`}
                      >
                        <span className="text-xs font-semibold">{m.label}</span>
                        <span
                          className={`text-[10px] ${
                            active ? 'opacity-85' : 'text-[var(--sonara-text-muted)]'
                          }`}
                        >
                          {m.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenLyrics}
              aria-label="Open live lyrics"
              className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)] transition-colors"
            >
              <MicVocal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleQueue}
              aria-label="Open playback queue"
              className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)] transition-colors flex items-center gap-1"
            >
              <ListMusic className="w-4 h-4" />
              <span className="hidden sm:inline font-mono-tabular text-[11px]">{queueCount}</span>
            </button>

            {/* Device Picker Popover */}
            <div className="relative hidden md:block">
              <button
                type="button"
                onClick={() => setDevicesOpen((prev) => !prev)}
                aria-label="Select playback device"
                aria-expanded={devicesOpen}
                className={`p-2 rounded-lg transition-colors relative ${
                  playbackSourceKind === 'spotify-full'
                    ? 'text-[#1DB954] hover:bg-[var(--sonara-surface-elevated)]'
                    : playbackSourceKind === 'apple-full'
                      ? 'text-[#FA243C] hover:bg-[var(--sonara-surface-elevated)]'
                      : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]'
                }`}
              >
                <MonitorSpeaker className="w-4 h-4" />
                {spotifyPlaybackNotice && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400"
                  />
                )}
              </button>

              {devicesOpen && (
                <div className="absolute right-0 bottom-12 w-76 p-3.5 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] shadow-2xl z-40">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold">Output Devices</span>
                    {spotifyConnected && onRefreshDevices && (
                      <button
                        type="button"
                        onClick={onRefreshDevices}
                        className="text-[11px] text-[var(--sonara-accent)] hover:underline"
                      >
                        Refresh
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {spotifyConnected && devices.length > 0 && (
                      devices.map((dev) => (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => {
                            onSelectDevice(dev.id);
                            setDevicesOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 ${
                            activeDeviceId === dev.id
                              ? 'bg-[var(--sonara-surface-elevated)] text-[#1DB954] font-medium'
                              : 'text-[var(--sonara-text-muted)] hover:bg-[var(--sonara-surface-elevated)]'
                          }`}
                        >
                          <span className="truncate">{dev.name}</span>
                          <span className="text-[10px] opacity-70 shrink-0">{dev.type}</span>
                        </button>
                      ))
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDevice('sonara-web');
                        setDevicesOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        !activeDeviceId || activeDeviceId === 'sonara-web'
                          ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-accent)] font-medium'
                          : 'text-[var(--sonara-text-muted)] hover:bg-[var(--sonara-surface-elevated)]'
                      }`}
                    >
                      SONARA Preview & DSP Engine (30s Preview)
                    </button>
                    {spotifyPlaybackNotice && (
                      <p className="mt-2 px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-relaxed">
                        {spotifyPlaybackNotice}
                      </p>
                    )}
                    {!spotifyPlaybackNotice && (!spotifyConnected || devices.length === 0) && (
                      <p className="px-2.5 py-1.5 text-[11px] text-[var(--sonara-text-muted)] leading-relaxed">
                        {spotifyConnected
                          ? 'Open Spotify on your phone, desktop, or web player and click Refresh to stream full tracks.'
                          : 'Connect your Spotify account to stream full tracks via Web Player or Spotify Connect.'}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Volume */}
            <div className="hidden lg:flex items-center gap-2 w-28">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute volume' : 'Mute volume'}
                className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="Playback volume"
                className="sonara-range w-full"
              />
            </div>

            <button
              type="button"
              onClick={onToggleExpand}
              aria-label="Open full-screen player"
              className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)] transition-colors"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
