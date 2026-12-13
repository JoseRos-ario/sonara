import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type {
  BigScreenLyricsPalette,
  BigScreenLyricsVariant,
  LyricLine,
  LyricsPayload,
  Track,
  UserPreferences,
} from "../types/music";
import {
  analyzeLyricSynesthesia,
  buildKineticLineLayout,
  computeReactiveAudioFrame,
  computeWordProgress,
  formatDuration,
  getContrastTextForHex,
  getEffectiveLyricTime,
  getSpokenWordState,
  isWaitingForVocals,
} from '../utils/musicLogic';
import { ArtworkImage } from "./ArtworkImage";

interface BigScreenLyricsStageProps {
  track: Track;
  lyrics: LyricsPayload;
  loading: boolean;
  isPlaying: boolean;
  currentTimeSec: number;
  syncOffsetSec: number;
  activeIdx: number;
  preferences: UserPreferences;
  onClose: () => void;
  onSeek: (sec: number) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onChangeSyncOffset: (nextOffsetSec: number) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
}

interface VariantOption {
  id: BigScreenLyricsVariant;
  label: string;
  shortLabel: string;
  desc: string;
}

const BIG_SCREEN_VARIANTS: VariantOption[] = [
  {
    id: "editorial",
    label: "Editorial Mix",
    shortLabel: "Editorial",
    desc: "Italic serif + heavy sans hero",
  },
  {
    id: "poster",
    label: "Kinetic Poster",
    shortLabel: "Poster",
    desc: "High-contrast magazine lockup",
  },
  {
    id: "neon",
    label: "Neon Glow",
    shortLabel: "Neon",
    desc: "Electric stage + horizon pulse",
  },
  {
    id: "minimal",
    label: "Apple Cinema",
    shortLabel: "Cinema",
    desc: "Widescreen focus-depth stream",
  },
  {
    id: "typewriter",
    label: "Studio Deck",
    shortLabel: "Studio Deck",
    desc: "Monospace SMPTE hardware grid",
  },
  {
    id: "karaoke",
    label: "Karaoke Spotlight",
    shortLabel: "Karaoke",
    desc: "Liquid word-by-word sweep",
  },
];

interface PaletteOption {
  id: BigScreenLyricsPalette;
  label: string;
  swatch: string;
  defaultAccent: string;
  leadMuted: string;
  leadCrisp: string;
}

const STAGE_PALETTES: PaletteOption[] = [
  {
    id: "umber",
    label: "Warm Umber",
    swatch: "radial-gradient(circle at 45% 40%, #6A331F, #230E07)",
    defaultAccent: "#F6A584",
    leadMuted: "rgba(218, 148, 120, 0.72)",
    leadCrisp: "#D9D0C9",
  },
  {
    id: "album",
    label: "Album Glow",
    swatch: "linear-gradient(135deg, #FF4D00, #161822)",
    defaultAccent: "#FFFFFF",
    leadMuted: "rgba(255, 255, 255, 0.54)",
    leadCrisp: "#F4F4F6",
  },
  {
    id: "midnight",
    label: "Midnight Ink",
    swatch: "radial-gradient(circle at 45% 40%, #1F3561, #070B16)",
    defaultAccent: "#93C5FD",
    leadMuted: "rgba(147, 197, 253, 0.56)",
    leadCrisp: "#E2E8F0",
  },
  {
    id: "emerald",
    label: "Forest Velvet",
    swatch: "radial-gradient(circle at 45% 40%, #184A39, #071711)",
    defaultAccent: "#86EFAC",
    leadMuted: "rgba(134, 239, 172, 0.54)",
    leadCrisp: "#DCECE3",
  },
  {
    id: "crimson",
    label: "Crimson Noir",
    swatch: "radial-gradient(circle at 45% 40%, #5B1927, #1A060A)",
    defaultAccent: "#FDA4AF",
    leadMuted: "rgba(253, 164, 175, 0.56)",
    leadCrisp: "#F2DCE0",
  },
  {
    id: "obsidian",
    label: "Obsidian Mono",
    swatch: "radial-gradient(circle at 45% 40%, #27272E, #050507)",
    defaultAccent: "#F8FAFC",
    leadMuted: "rgba(255, 255, 255, 0.45)",
    leadCrisp: "#E4E4E7",
  },
];

const ACCENT_SWATCHES = [
  { hex: "#F6A584", name: "Warm Peach" },
  { hex: "#FF4D00", name: "Signal Orange" },
  { hex: "#1DB954", name: "Emerald Mint" },
  { hex: "#60A5FA", name: "Ice Blue" },
  { hex: "#FB7185", name: "Coral Rose" },
  { hex: "#FFFFFF", name: "Pure White" },
];

// Deterministic organic dust motes matching the soft floating bokeh specks in the reference
const DUST_MOTES = Array.from({ length: 26 }, (_, i) => {
  const x = ((i * 37.3 + 11) % 94) + 3;
  const y = ((i * 53.7 + 7) % 88) + 6;
  const size = i % 5 === 0 ? 4.5 : i % 3 === 0 ? 3 : 2;
  const opacity = i % 4 === 0 ? 0.42 : i % 2 === 0 ? 0.28 : 0.16;
  const dur = 11 + (i % 7) * 2.4;
  const delay = -((i * 1.9) % 12);
  const dx = (i % 2 === 0 ? 1 : -1) * (10 + (i % 5) * 6);
  const dy = -(16 + (i % 6) * 8);
  return { id: i, x, y, size, opacity, dur, delay, dx, dy };
});

function formatOffsetLabel(offsetSec: number): string {
  if (Math.abs(offsetSec) < 0.05) return "0.0s";
  const sign = offsetSec > 0 ? "+" : "";
  return `${sign}${offsetSec.toFixed(1)}s`;
}

function buildPaletteBackground(
  palette: BigScreenLyricsPalette,
  accentHex: string,
): string {
  switch (palette) {
    case "umber":
      return "radial-gradient(ellipse at 50% 48%, #5B2B18 0%, #3E1C10 46%, #240F08 82%, #180904 100%)";
    case "album":
      return `radial-gradient(ellipse at 50% 44%, ${accentHex}66 0%, ${accentHex}24 42%, #0A0B10 86%, #050608 100%)`;
    case "midnight":
      return "radial-gradient(ellipse at 50% 45%, #1E3664 0%, #101E3A 48%, #070D1C 86%, #040710 100%)";
    case "emerald":
      return "radial-gradient(ellipse at 50% 46%, #184C3B 0%, #0D2E23 48%, #061812 86%, #040E0A 100%)";
    case "crimson":
      return "radial-gradient(ellipse at 50% 46%, #5D1A29 0%, #370D17 48%, #1A050A 86%, #0F0205 100%)";
    case "obsidian":
    default:
      return "radial-gradient(ellipse at 50% 45%, #1C1E26 0%, #0D0E12 52%, #050608 100%)";
  }
}

function buildSyntheticLineFromText(text: string, idx: number): LyricLine {
  const parts = text.split(/\s+/).filter(Boolean);
  return {
    id: `plain-${idx}`,
    timeSec: idx * 4,
    endSec: (idx + 1) * 4,
    text,
    words: parts.map((w, wIdx) => ({
      text: w,
      startSec: idx * 4 + wIdx * 0.4,
      endSec: idx * 4 + (wIdx + 1) * 0.4,
    })),
  };
}

export function BigScreenLyricsStage({
  track,
  lyrics,
  loading,
  isPlaying,
  currentTimeSec,
  syncOffsetSec,
  activeIdx,
  preferences,
  onClose,
  onSeek,
  onTogglePlay,
  onNext,
  onPrev,
  onChangeSyncOffset,
  onUpdatePreferences,
}: BigScreenLyricsStageProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"stage" | "backdrop">("stage");
  const [stageFxMode, setStageFxMode] = useState<
    "aurora" | "laser" | "prism" | "synesthesia" | "void"
  >("aurora");
  const [glowIntensity, setGlowIntensity] = useState(1.1);
  const [showSpectrumFloor, setShowSpectrumFloor] = useState(true);
  const [autoHideHud, setAutoHideHud] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [syncPickerOpen, setSyncPickerOpen] = useState(false);
  const [plainLineIdx, setPlainLineIdx] = useState(0);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const variant: BigScreenLyricsVariant =
    preferences.bigScreenVariant ?? "editorial";
  const palette: BigScreenLyricsPalette =
    preferences.bigScreenPalette ?? "umber";
  const accent = preferences.bigScreenAccent || "#F6A584";
  const scale = preferences.bigScreenScale ?? 1;
  const grainEnabled = preferences.bigScreenGrain ?? true;
  const particlesEnabled = preferences.bigScreenParticles ?? true;
  const showNextLine = preferences.bigScreenShowNextLine ?? false;
  const wordPopEnabled = preferences.bigScreenWordPop ?? true;
  const animationsEnabled = preferences.animationsEnabled;

  const paletteMeta = useMemo(
    () => STAGE_PALETTES.find((p) => p.id === palette) ?? STAGE_PALETTES[0],
    [palette],
  );

  // Build unified display lines (supports both synced LRC and unsynchronized lyrics)
  const displayLines = useMemo<LyricLine[]>(() => {
    if (lyrics.status === "synchronized" && lyrics.lines.length > 0) {
      return lyrics.lines;
    }
    if (lyrics.status === "unsynchronized" && lyrics.plainText.trim()) {
      return lyrics.plainText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((txt, idx) => buildSyntheticLineFromText(txt, idx));
    }
    return [];
  }, [lyrics]);

  // Reset manual line index on track change
  useEffect(() => {
    setPlainLineIdx(0);
    setSyncPickerOpen(false);
  }, [track.id]);

  // Escape key closes Big-Screen (or closes drawer first)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (customizeOpen) {
          setCustomizeOpen(false);
        } else if (syncPickerOpen) {
          setSyncPickerOpen(false);
        } else {
          onClose();
        }
      } else if (
        lyrics.status === "unsynchronized" &&
        displayLines.length > 0
      ) {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          setPlainLineIdx((i) => Math.min(displayLines.length - 1, i + 1));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          setPlainLineIdx((i) => Math.max(0, i - 1));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    customizeOpen,
    syncPickerOpen,
    onClose,
    lyrics.status,
    displayLines.length,
  ]);

  const effectiveTimeSec = getEffectiveLyricTime(currentTimeSec, syncOffsetSec, 0.04);
  const wordPopActive = wordPopEnabled && lyrics.status === "synchronized";
  const waitingForVocals =
    wordPopActive &&
    isWaitingForVocals(displayLines, activeIdx, effectiveTimeSec);

  const resolvedIdx =
    lyrics.status === "synchronized"
      ? Math.max(
          0,
          Math.min(displayLines.length - 1, activeIdx >= 0 ? activeIdx : 0),
        )
      : Math.max(0, Math.min(displayLines.length - 1, plainLineIdx));

  const activeLine = displayLines[resolvedIdx] ?? null;
  const prevLine = resolvedIdx > 0 ? displayLines[resolvedIdx - 1] : null;
  const nextLine =
    resolvedIdx + 1 < displayLines.length
      ? displayLines[resolvedIdx + 1]
      : null;

  const kineticComposition = useMemo(
    () =>
      activeLine
        ? buildKineticLineLayout(activeLine.words)
        : { lead: [], hero: [] },
    [activeLine],
  );

  const lineProgress = useMemo(() => {
    if (!activeLine || lyrics.status !== "synchronized") return 0.65;
    const span = Math.max(0.4, activeLine.endSec - activeLine.timeSec);
    return Math.max(
      0,
      Math.min(1, (effectiveTimeSec - activeLine.timeSec) / span),
    );
  }, [activeLine, lyrics.status, effectiveTimeSec]);

  const trackProgressPct =
    track.durationSec > 0
      ? Math.min(100, Math.max(0, (currentTimeSec / track.durationSec) * 100))
      : 0;

  const stageBg = useMemo(
    () => buildPaletteBackground(palette, track.accentHex),
    [palette, track.accentHex],
  );

  const stageFxRef = useRef({
    stageFxMode,
    glowIntensity,
    showSpectrumFloor,
    accent,
    trackAccent: track.accentHex,
    bpm: track.bpm || 116,
    mood: track.mood,
    genre: track.genre,
    activeText: activeLine?.text,
    currentTimeSec,
    trackId: track.id,
  });
  stageFxRef.current = {
    stageFxMode,
    glowIntensity,
    showSpectrumFloor,
    accent,
    trackAccent: track.accentHex,
    bpm: track.bpm || 116,
    mood: track.mood,
    genre: track.genre,
    activeText: activeLine?.text,
    currentTimeSec,
    trackId: track.id,
  };

  useEffect(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas || stageFxMode === "void") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastMs = performance.now();
    let phase = 0;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const fx = stageFxRef.current;
      phase += dt * (isPlaying ? fx.bpm / 60 : 0.25);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (
        canvas.width !== Math.floor(w * dpr) ||
        canvas.height !== Math.floor(h * dpr)
      ) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const syn = analyzeLyricSynesthesia(
        fx.activeText,
        fx.mood,
        fx.genre,
        fx.accent,
      );
      const c1 = fx.stageFxMode === "synesthesia" ? syn.primaryHex : fx.accent;
      const c2 =
        fx.stageFxMode === "synesthesia" ? syn.secondaryHex : fx.trackAccent;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // 1. Orbiting Aurora / Prism Glow Orbs
      if (
        fx.stageFxMode === "aurora" ||
        fx.stageFxMode === "prism" ||
        fx.stageFxMode === "synesthesia"
      ) {
        ctx.globalCompositeOperation = "screen";
        const orbs = [
          {
            x: w * (0.24 + 0.16 * Math.sin(phase * 0.6)),
            y: h * (0.28 + 0.14 * Math.cos(phase * 0.5)),
            r: Math.max(w, h) * 0.44,
            color: c1,
          },
          {
            x: w * (0.76 + 0.14 * Math.cos(phase * 0.55)),
            y: h * (0.72 + 0.12 * Math.sin(phase * 0.45)),
            r: Math.max(w, h) * 0.4,
            color: c2,
          },
        ];
        for (const orb of orbs) {
          const g = ctx.createRadialGradient(
            orb.x,
            orb.y,
            0,
            orb.x,
            orb.y,
            orb.r,
          );
          const alpha = Math.round(Math.min(160, 70 * fx.glowIntensity))
            .toString(16)
            .padStart(2, "0");
          g.addColorStop(0, `${orb.color}${alpha}`);
          g.addColorStop(0.55, `${orb.color}22`);
          g.addColorStop(1, "transparent");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.globalCompositeOperation = "source-over";
      }

      // 2. Sweeping Concert Spotlights
      if (fx.stageFxMode === "laser") {
        ctx.globalCompositeOperation = "screen";
        for (let b = 0; b < 3; b++) {
          const ox = w * (0.2 + b * 0.3);
          const angle =
            Math.PI * 0.5 + Math.sin(phase * (0.65 + b * 0.2) + b * 1.5) * 0.48;
          const tx = ox + Math.cos(angle) * h * 1.25;
          const ty = Math.sin(angle) * h * 1.25;
          const spread = w * 0.18;
          const grad = ctx.createLinearGradient(ox, 0, tx, ty);
          const alpha = Math.round(Math.min(150, 64 * fx.glowIntensity))
            .toString(16)
            .padStart(2, "0");
          grad.addColorStop(0, `${b % 2 === 0 ? c1 : c2}${alpha}`);
          grad.addColorStop(1, "transparent");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(ox - 14, 0);
          ctx.lineTo(ox + 14, 0);
          ctx.lineTo(tx + spread, ty);
          ctx.lineTo(tx - spread, ty);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
      }

      // 3. Beat-Reactive Spectrum Horizon
      if (fx.showSpectrumFloor) {
        const frame = computeReactiveAudioFrame({
          trackId: fx.trackId,
          bpm: fx.bpm,
          currentTimeSec: fx.currentTimeSec,
          isPlaying,
          binCount: 72,
        });
        const barCount = 72;
        const barW = w / barCount;
        for (let i = 0; i < barCount; i++) {
          const lvl = (frame.freq[i] || 0) / 255;
          const barH = Math.max(3, lvl * 92 * fx.glowIntensity);
          ctx.fillStyle = `${i % 2 === 0 ? c1 : c2}55`;
          ctx.fillRect(i * barW + 1, h - barH, Math.max(1, barW - 2), barH);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [stageFxMode, isPlaying]);
  const handleSelectPalette = (p: PaletteOption) => {
    onUpdatePreferences({
      bigScreenPalette: p.id,
      bigScreenAccent: p.defaultAccent,
    });
  };

  const handleProgressBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width),
    );
    onSeek(ratio * track.durationSec);
  };

  const renderWaitingForVocals = () => (
    <div
      data-testid="big-screen-vocal-wait"
      className="flex flex-col items-center justify-center gap-5 select-none"
    >
      <div className="flex items-center gap-3.5">
        {[0, 220, 440].map((delayMs) => (
          <span
            key={delayMs}
            className="w-3.5 h-3.5 rounded-full sonara-vocal-dot"
            style={{
              backgroundColor: accent,
              boxShadow: `0 0 22px ${accent}99`,
              animationDelay: `${delayMs}ms`,
              animationPlayState:
                isPlaying && animationsEnabled ? "running" : "paused",
            }}
          />
        ))}
      </div>
      {!isPlaying && (
        <p className="text-xs uppercase tracking-[0.22em] text-white/45 font-mono-tabular">
          Press Play · Words pop up as spoken
        </p>
      )}
    </div>
  );

  const renderEditorialStage = () => {
    if (!activeLine) return null;
    const leadSize = `calc(clamp(1.65rem, 4.1vw, 3.65rem) * ${scale})`;
    const heroSize = `calc(clamp(3.15rem, 8.8vw, 7.6rem) * ${scale})`;

    const visibleLead = wordPopActive
      ? kineticComposition.lead.filter(
          (t) => getSpokenWordState(t.word, effectiveTimeSec) !== "hidden",
        )
      : kineticComposition.lead;

    const visibleHero = wordPopActive
      ? kineticComposition.hero.filter(
          (t) => getSpokenWordState(t.word, effectiveTimeSec) !== "hidden",
        )
      : kineticComposition.hero;

    const revealedCount = visibleLead.length + visibleHero.length;

    return (
      <div
        key={`${activeLine.id}-${variant}`}
        data-testid="big-screen-active-line"
        data-revealed-words={revealedCount}
        data-total-words={activeLine.words.length}
        className={`w-full max-w-5xl mx-auto px-6 text-center select-none ${
          !wordPopActive && animationsEnabled ? "sonara-lyric-stage-enter" : ""
        }`}
      >
        {/* Top Lead Tier: mixed italic serif + heavy geometric sans popping in on beat */}
        {visibleLead.length > 0 && (
          <div
            className="flex flex-wrap items-baseline justify-center gap-x-[0.34em] gap-y-1 mb-1 sm:mb-2"
            style={{ fontSize: leadSize, lineHeight: 1.12 }}
          >
            {visibleLead.map((token) => {
              const state =
                lyrics.status === "synchronized"
                  ? getSpokenWordState(token.word, effectiveTimeSec)
                  : "spoken";
              const isSpeaking = state === "speaking";
              const isSung = state !== "hidden";
              const isSerif = token.face === "serif-italic";
              return (
                <span
                  key={`${activeLine.id}-lead-${token.index}`}
                  className={`${wordPopActive && animationsEnabled ? "sonara-word-pop" : ""} transition-colors duration-300`}
                  style={{
                    fontFamily: isSerif
                      ? "'Fraunces', Georgia, serif"
                      : "'Outfit', -apple-system, sans-serif",
                    fontStyle: isSerif ? "italic" : "normal",
                    fontWeight: isSerif ? 700 : 800,
                    letterSpacing: isSerif ? "-0.015em" : "-0.025em",
                    color: isSerif
                      ? isSpeaking
                        ? accent
                        : isSung
                          ? paletteMeta.leadMuted
                          : "rgba(255,255,255,0.44)"
                      : isSpeaking
                        ? "#FFFFFF"
                        : isSung
                          ? paletteMeta.leadCrisp
                          : "rgba(255,255,255,0.58)",
                    textShadow: isSpeaking
                      ? `0 0 22px ${accent}66, 0 2px 18px rgba(0,0,0,0.35)`
                      : isSung
                        ? "0 2px 20px rgba(0,0,0,0.3)"
                        : "none",
                  }}
                >
                  {token.word.text}
                </span>
              );
            })}
          </div>
        )}

        {/* Hero Focal Tier: oversized glowing italic serif punch word(s) popping in dramatically */}
        {visibleHero.length > 0 && (
          <div
            className="flex flex-wrap items-baseline justify-center gap-x-[0.26em] gap-y-1"
            style={{ fontSize: heroSize, lineHeight: 0.98 }}
          >
            {visibleHero.map((token) => {
              const state =
                lyrics.status === "synchronized"
                  ? getSpokenWordState(token.word, effectiveTimeSec)
                  : "spoken";
              const activeBoost = state === "speaking";
              const isSerif = token.face === "serif-italic";
              return (
                <span
                  key={`${activeLine.id}-hero-${token.index}`}
                  className={
                    wordPopActive && animationsEnabled
                      ? "sonara-hero-word-pop"
                      : ""
                  }
                  style={{
                    fontFamily: isSerif
                      ? "'Fraunces', Georgia, serif"
                      : "'Outfit', -apple-system, sans-serif",
                    fontStyle: isSerif ? "italic" : "normal",
                    fontWeight: isSerif ? 800 : 900,
                    letterSpacing: isSerif ? "-0.02em" : "-0.03em",
                    color: accent,
                    textShadow: activeBoost
                      ? `0 0 32px ${accent}AA, 0 0 80px ${accent}5E, 0 6px 24px rgba(0,0,0,0.35)`
                      : `0 0 24px ${accent}6E, 0 0 60px ${accent}32, 0 4px 18px rgba(0,0,0,0.28)`,
                  }}
                >
                  {token.word.text}
                </span>
              );
            })}
          </div>
        )}

        {/* Optional Next Line Whisper */}
        {showNextLine && nextLine && (
          <p
            className="mt-10 text-sm sm:text-base tracking-wide max-w-2xl mx-auto truncate transition-opacity duration-300"
            style={{
              fontFamily: "'Plus Jakarta Sans', sans-serif",
              color: "rgba(255,255,255,0.32)",
            }}
          >
            {nextLine.text}
          </p>
        )}
      </div>
    );
  };

  const renderPosterStage = () => {
    if (!activeLine) return null;
    const contrastInk = getContrastTextForHex(accent);
    const leadSize = `calc(clamp(1.6rem, 4.2vw, 3.6rem) * ${scale})`;
    const heroSize = `calc(clamp(2.8rem, 7.6vw, 6.4rem) * ${scale})`;

    const visibleLead = wordPopActive
      ? kineticComposition.lead.filter(
          (t) => getSpokenWordState(t.word, effectiveTimeSec) !== "hidden",
        )
      : kineticComposition.lead;

    const visibleHero = wordPopActive
      ? kineticComposition.hero.filter(
          (t) => getSpokenWordState(t.word, effectiveTimeSec) !== "hidden",
        )
      : kineticComposition.hero;

    return (
      <div
        key={`${activeLine.id}-${variant}`}
        data-testid="big-screen-active-line"
        data-revealed-words={visibleLead.length + visibleHero.length}
        data-total-words={activeLine.words.length}
        className={`w-full max-w-5xl mx-auto px-6 sm:px-12 select-none ${
          !wordPopActive && animationsEnabled ? "sonara-lyric-stage-enter" : ""
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-mono-tabular uppercase tracking-[0.26em] text-white/45 pb-4 border-b border-white/15 mb-8">
          <span>
            {track.artist} — {track.album}
          </span>
          <span>
            {String(resolvedIdx + 1).padStart(2, "0")} /{" "}
            {String(displayLines.length).padStart(2, "0")}
          </span>
        </div>

        {visibleLead.length > 0 && (
          <div
            className="flex flex-wrap items-baseline gap-x-[0.32em] gap-y-2 uppercase tracking-tight mb-4"
            style={{
              fontFamily: "'Syne', 'Outfit', sans-serif",
              fontWeight: 800,
              fontSize: leadSize,
              lineHeight: 1.04,
            }}
          >
            {visibleLead.map((token) => {
              const state =
                lyrics.status === "synchronized"
                  ? getSpokenWordState(token.word, effectiveTimeSec)
                  : "spoken";
              const sung = state !== "hidden";
              return (
                <span
                  key={`${activeLine.id}-pl-${token.index}`}
                  className={`${wordPopActive && animationsEnabled ? "sonara-word-pop" : ""} transition-colors duration-200`}
                  style={{ color: sung ? "#FFFFFF" : "rgba(255,255,255,0.42)" }}
                >
                  {token.word.text}
                </span>
              );
            })}
          </div>
        )}

        {visibleHero.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 mt-3">
            <div
              className={`inline-flex flex-wrap items-baseline gap-x-[0.26em] px-5 sm:px-7 py-2 sm:py-3 rounded-xl shadow-2xl ${
                wordPopActive && animationsEnabled ? "sonara-hero-word-pop" : ""
              }`}
              style={{
                backgroundColor: accent,
                color: contrastInk,
                fontFamily: "'Fraunces', Georgia, serif",
                fontStyle: "italic",
                fontWeight: 800,
                fontSize: heroSize,
                lineHeight: 1.02,
                letterSpacing: "-0.025em",
                boxShadow: `0 22px 60px -18px ${accent}88`,
              }}
            >
              {visibleHero.map((token) => (
                <span
                  key={`${activeLine.id}-ph-${token.index}`}
                  className={
                    wordPopActive && animationsEnabled ? "sonara-word-pop" : ""
                  }
                >
                  {token.word.text}
                </span>
              ))}
            </div>
          </div>
        )}

        {showNextLine && nextLine && (
          <div className="mt-10 pt-4 border-t border-white/10 flex items-center justify-between gap-4 text-xs sm:text-sm text-white/45">
            <span className="truncate font-medium">{nextLine.text}</span>
            <span className="font-mono-tabular text-[11px] shrink-0 uppercase tracking-widest">
              NEXT
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderNeonStage = () => {
    if (!activeLine) return null;
    const textSize = `calc(clamp(2.2rem, 6.2vw, 5.4rem) * ${scale})`;

    const visibleWords = activeLine.words
      .map((word, idx) => ({
        word,
        idx,
        state:
          lyrics.status === "synchronized"
            ? getSpokenWordState(word, effectiveTimeSec)
            : ("spoken" as const),
      }))
      .filter((item) => !wordPopActive || item.state !== "hidden");

    return (
      <div
        key={`${activeLine.id}-${variant}`}
        data-testid="big-screen-active-line"
        data-revealed-words={visibleWords.length}
        data-total-words={activeLine.words.length}
        className={`relative w-full max-w-5xl mx-auto px-6 text-center select-none ${
          !wordPopActive && animationsEnabled ? "sonara-lyric-stage-enter" : ""
        }`}
      >
        {/* Dual Soft Aurora Glows */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[220px] rounded-full blur-[110px] opacity-35"
          style={{ backgroundColor: accent }}
        />

        {prevLine && !wordPopActive && (
          <p className="text-sm sm:text-lg font-medium text-white/25 mb-6 truncate max-w-2xl mx-auto">
            {prevLine.text}
          </p>
        )}

        <div
          className="relative flex flex-wrap items-center justify-center gap-x-[0.28em] gap-y-2 tracking-tight"
          style={{
            fontFamily: "'Outfit', sans-serif",
            fontWeight: 900,
            fontSize: textSize,
            lineHeight: 1.08,
          }}
        >
          {visibleWords.map(({ word, idx, state }) => {
            const lit = state !== "hidden";
            const activeNow = state === "speaking";
            return (
              <span
                key={`${activeLine.id}-neon-${idx}`}
                className={`${wordPopActive && animationsEnabled ? "sonara-word-pop" : ""} transition-all duration-200`}
                style={{
                  color: lit ? "#FFFFFF" : "rgba(255,255,255,0.28)",
                  textShadow: activeNow
                    ? `0 0 22px ${accent}, 0 0 48px ${accent}DD, 0 0 96px ${accent}88`
                    : lit
                      ? `0 0 14px ${accent}AA, 0 0 36px ${accent}55`
                      : "none",
                }}
              >
                {word.text}
              </span>
            );
          })}
        </div>

        {/* Glowing Horizon Progress Beam */}
        <div className="mt-10 max-w-md mx-auto h-[3px] rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full transition-[width] duration-100"
            style={{
              width: `${Math.round(lineProgress * 100)}%`,
              backgroundColor: accent,
              boxShadow: `0 0 18px ${accent}, 0 0 32px ${accent}`,
            }}
          />
        </div>

        {showNextLine && nextLine && (
          <p className="mt-6 text-sm sm:text-base font-medium text-white/35 truncate max-w-2xl mx-auto">
            {nextLine.text}
          </p>
        )}
      </div>
    );
  };

  const renderMinimalCinemaStage = () => {
    if (displayLines.length === 0) return null;
    const windowStart = Math.max(0, resolvedIdx - 2);
    const windowEnd = Math.min(displayLines.length, resolvedIdx + 4);
    const visibleSlice = displayLines.slice(windowStart, windowEnd);
    const baseSize = `calc(clamp(1.4rem, 3.1vw, 2.75rem) * ${scale})`;
    const activeSize = `calc(clamp(2rem, 4.6vw, 4.1rem) * ${scale})`;

    return (
      <div className="w-full max-w-4xl mx-auto px-6 sm:px-10 flex flex-col items-center gap-5 sm:gap-7 text-center">
        {visibleSlice.map((line, offset) => {
          const actualIdx = windowStart + offset;
          const isCurrent = actualIdx === resolvedIdx;
          const dist = Math.abs(actualIdx - resolvedIdx);
          const activeWords =
            isCurrent && wordPopActive
              ? line.words
                  .map((w, wi) => ({
                    w,
                    wi,
                    state: getSpokenWordState(w, effectiveTimeSec),
                  }))
                  .filter((item) => item.state !== "hidden")
              : null;

          return (
            <button
              key={line.id}
              type="button"
              onClick={() => {
                if (lyrics.status === "synchronized") {
                  onSeek(Math.max(0, line.timeSec - syncOffsetSec));
                } else {
                  setPlainLineIdx(actualIdx);
                }
              }}
              className="w-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded-xl px-4 py-1"
              style={{
                fontFamily: "'Outfit', -apple-system, sans-serif",
                fontWeight: isCurrent ? 800 : 600,
                fontSize: isCurrent ? activeSize : baseSize,
                lineHeight: 1.15,
                opacity: isCurrent ? 1 : dist === 1 ? 0.42 : 0.18,
                filter:
                  dist >= 2
                    ? "blur(1.4px)"
                    : dist === 1
                      ? "blur(0.4px)"
                      : "none",
                color: isCurrent ? "#FFFFFF" : "rgba(255,255,255,0.85)",
                textShadow: isCurrent ? `0 0 36px ${accent}55` : "none",
              }}
            >
              {isCurrent && lyrics.status === "synchronized" ? (
                <span className="inline-flex flex-wrap justify-center gap-x-[0.26em] min-h-[1.15em]">
                  {activeWords
                    ? activeWords.map(({ w, wi, state }) => (
                        <span
                          key={`${line.id}-cin-${wi}`}
                          className={animationsEnabled ? "sonara-word-pop" : ""}
                          style={{
                            color: state === "speaking" ? "#FFFFFF" : accent,
                          }}
                        >
                          {w.text}
                        </span>
                      ))
                    : line.words.map((w, wi) => {
                        const sung =
                          computeWordProgress(w, effectiveTimeSec) > 0;
                        return (
                          <span
                            key={`${line.id}-cin-${wi}`}
                            style={{ color: sung ? accent : "#FFFFFF" }}
                          >
                            {w.text}
                          </span>
                        );
                      })}
                </span>
              ) : (
                line.text
              )}
            </button>
          );
        })}
      </div>
    );
  };

  const renderTypewriterDeckStage = () => {
    if (!activeLine) return null;
    const textSize = `calc(clamp(1.6rem, 3.8vw, 3.35rem) * ${scale})`;

    const visibleWords = activeLine.words
      .map((word, wIdx) => ({
        word,
        wIdx,
        state:
          lyrics.status === "synchronized"
            ? getSpokenWordState(word, effectiveTimeSec)
            : ("spoken" as const),
      }))
      .filter((item) => !wordPopActive || item.state !== "hidden");

    return (
      <div
        key={`${activeLine.id}-${variant}`}
        data-testid="big-screen-active-line"
        data-revealed-words={visibleWords.length}
        data-total-words={activeLine.words.length}
        className={`w-full max-w-4xl mx-auto px-6 sm:px-10 select-none ${
          !wordPopActive && animationsEnabled ? "sonara-lyric-stage-enter" : ""
        }`}
        style={{ fontFamily: "'JetBrains Mono', monospace" }}
      >
        {/* Hardware SMPTE Telemetry Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs uppercase tracking-[0.2em] text-white/55 mb-6 pb-3 border-b border-white/15">
          <div className="flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{
                backgroundColor: isPlaying ? accent : "rgba(255,255,255,0.3)",
                boxShadow: isPlaying ? `0 0 12px ${accent}` : "none",
              }}
            />
            <span style={{ color: accent }}>
              [{formatDuration(effectiveTimeSec)}]
            </span>
            <span>SYNC {formatOffsetLabel(syncOffsetSec)}</span>
          </div>
          <span>
            LINE {String(resolvedIdx + 1).padStart(2, "0")} /{" "}
            {String(displayLines.length).padStart(2, "0")}
          </span>
        </div>

        {/* Previous line echo */}
        {prevLine && (
          <div className="text-xs sm:text-sm text-white/30 mb-5 flex items-baseline gap-3">
            <span className="shrink-0">
              [{formatDuration(prevLine.timeSec)}]
            </span>
            <span className="truncate">{prevLine.text}</span>
          </div>
        )}

        {/* Active Deck Readout */}
        <div
          className="p-6 sm:p-8 rounded-2xl border bg-black/35 backdrop-blur-sm min-h-[120px] flex items-center"
          style={{ borderColor: `${accent}66` }}
        >
          <div
            className="flex flex-wrap items-baseline gap-x-[0.34em] gap-y-2 font-semibold leading-snug"
            style={{ fontSize: textSize }}
          >
            {visibleWords.map(({ word, wIdx, state }, pos) => {
              const sung = state !== "hidden";
              const isHead =
                state === "speaking" ||
                (wordPopActive && pos === visibleWords.length - 1);
              return (
                <span
                  key={`${activeLine.id}-tw-${wIdx}`}
                  className={`${wordPopActive && animationsEnabled ? "sonara-word-pop" : ""} inline-flex items-center`}
                  style={{ color: sung ? "#FFFFFF" : "rgba(255,255,255,0.34)" }}
                >
                  <span
                    style={state === "speaking" ? { color: accent } : undefined}
                  >
                    {word.text}
                  </span>
                  {isHead && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-[0.18em] h-[0.92em] ml-1 rounded-xs align-middle"
                      style={{
                        backgroundColor: accent,
                        boxShadow: `0 0 14px ${accent}`,
                      }}
                    />
                  )}
                </span>
              );
            })}
          </div>
        </div>

        {showNextLine && nextLine && (
          <div className="mt-5 text-xs sm:text-sm text-white/40 flex items-baseline gap-3">
            <span className="shrink-0" style={{ color: `${accent}99` }}>
              [{formatDuration(nextLine.timeSec)}]
            </span>
            <span className="truncate">{nextLine.text}</span>
          </div>
        )}
      </div>
    );
  };

  const renderKaraokeStage = () => {
    if (!activeLine) return null;
    const textSize = `calc(clamp(2.3rem, 6.4vw, 5.4rem) * ${scale})`;

    const visibleWords = activeLine.words
      .map((word, wIdx) => ({
        word,
        wIdx,
        state:
          lyrics.status === "synchronized"
            ? getSpokenWordState(word, effectiveTimeSec)
            : ("spoken" as const),
        prog:
          lyrics.status === "synchronized"
            ? computeWordProgress(word, effectiveTimeSec)
            : 1,
      }))
      .filter((item) => !wordPopActive || item.state !== "hidden");

    return (
      <div
        key={`${activeLine.id}-${variant}`}
        data-testid="big-screen-active-line"
        data-revealed-words={visibleWords.length}
        data-total-words={activeLine.words.length}
        className={`w-full max-w-5xl mx-auto px-6 text-center select-none ${
          !wordPopActive && animationsEnabled ? "sonara-lyric-stage-enter" : ""
        }`}
      >
        <div
          className="flex flex-wrap items-baseline justify-center gap-x-[0.28em] gap-y-2 tracking-tight"
          style={{
            fontFamily: "'Outfit', sans-serif",
            fontWeight: 800,
            fontSize: textSize,
            lineHeight: 1.12,
          }}
        >
          {visibleWords.map(({ word, wIdx, prog }) => {
            const pct = Math.max(
              wordPopActive ? 15 : 0,
              Math.round(prog * 100),
            );
            return (
              <span
                key={`${activeLine.id}-kar-${wIdx}`}
                className={
                  wordPopActive && animationsEnabled ? "sonara-word-pop" : ""
                }
                style={{
                  backgroundImage: `linear-gradient(90deg, ${accent} ${pct}%, rgba(255,255,255,0.34) ${pct}%)`,
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                  color: "transparent",
                  filter:
                    prog > 0 && prog < 1
                      ? `drop-shadow(0 0 18px ${accent}99)`
                      : undefined,
                }}
              >
                {word.text}
              </span>
            );
          })}
        </div>

        {/* Synced Line Sweep Ribbon */}
        <div className="mt-9 max-w-sm mx-auto h-1.5 rounded-full bg-white/12 overflow-hidden">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${Math.round(lineProgress * 100)}%`,
              backgroundColor: accent,
              boxShadow: `0 0 16px ${accent}99`,
            }}
          />
        </div>

        {showNextLine && nextLine && (
          <p className="mt-7 text-base sm:text-xl font-medium text-white/35 max-w-2xl mx-auto truncate">
            {nextLine.text}
          </p>
        )}
      </div>
    );
  };

  const chromeFadeClass =
    autoHideHud && !hudVisible && !customizeOpen && !syncPickerOpen
      ? "opacity-0 pointer-events-none"
      : "opacity-100";

  const stageContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Big-Screen Lyrics Experience"
      data-testid="big-screen-lyrics-stage"
      data-big-screen-variant={variant}
      data-big-screen-palette={palette}
      onMouseMove={() => {
        if (!autoHideHud) return;
        setHudVisible(true);
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = window.setTimeout(
          () => setHudVisible(false),
          2600,
        );
      }}
      className="fixed inset-0 z-[100] flex flex-col justify-between text-white overflow-hidden"
      style={{ background: stageFxMode === "void" ? "#000000" : stageBg }}
    >
      {/* Atmospheric Layers: Album aura, technical grid, floating dust motes, 35mm film grain */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none overflow-hidden"
      >
        {(palette === "album" || stageFxMode === "prism") &&
          track.artworkUrl && (
            <img
              src={track.artworkUrl}
              alt=""
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover scale-125 transition-all duration-700 ${
                stageFxMode === "prism"
                  ? "opacity-35 blur-2xl saturate-150"
                  : "opacity-25 blur-3xl"
              }`}
            />
          )}

        {stageFxMode !== "void" && (
          <canvas
            ref={stageCanvasRef}
            className="absolute inset-0 w-full h-full block"
          />
        )}
        {variant === "typewriter" && (
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
              backgroundSize: "42px 42px",
            }}
          />
        )}

        {/* Warm ambient center vignette */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at 50% 50%, transparent 45%, rgba(0,0,0,0.44) 100%)",
          }}
        />

        {/* Floating Dust Motes */}
        {particlesEnabled &&
          DUST_MOTES.map((mote) => {
            const style: CSSProperties = {
              left: `${mote.x}%`,
              top: `${mote.y}%`,
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              backgroundColor: mote.id % 3 === 0 ? accent : "#FFFFFF",
              boxShadow: `0 0 ${mote.size * 3}px ${mote.id % 3 === 0 ? accent : "rgba(255,255,255,0.6)"}`,
              ["--mote-opacity" as string]: mote.opacity,
              ["--mote-dur" as string]: `${mote.dur}s`,
              ["--mote-delay" as string]: `${mote.delay}s`,
              ["--mote-dx" as string]: `${mote.dx}px`,
              ["--mote-dy" as string]: `${mote.dy}px`,
              animationPlayState: animationsEnabled ? "running" : "paused",
            };
            return (
              <span key={mote.id} className="sonara-dust-mote" style={style} />
            );
          })}

        {/* Subtle 35mm Film Grain */}
        {grainEnabled && (
          <div className="sonara-film-grain absolute inset-0 opacity-[0.14] mix-blend-overlay" />
        )}
      </div>

      {/* Minimal Top Bar */}
      <header
        className={`relative z-20 flex flex-wrap items-center justify-between gap-3 px-6 sm:px-8 py-5 transition-opacity duration-300 ${chromeFadeClass}`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <ArtworkImage
            src={track.artworkUrl}
            alt={track.title}
            accentHex={track.accentHex}
            className="w-10 h-10 shrink-0 rounded-lg border border-white/15 shadow-lg"
          />
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold text-white/92 truncate">
              {track.title}
            </div>
            <div className="text-xs text-white/55 truncate">
              {track.artist}
              {lyrics.status === "synchronized"
                ? ` · ${lyrics.source}`
                : lyrics.status === "unsynchronized"
                  ? " · Unsynchronized"
                  : ""}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {lyrics.status === "synchronized" && (
            <div
              className="hidden sm:flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-black/25 backdrop-blur-md border border-white/10 text-xs"
              aria-label="Big-screen lyric sync offset"
            >
              <button
                type="button"
                onClick={() => onChangeSyncOffset(syncOffsetSec - 0.25)}
                aria-label="Delay lyrics by 0.25 seconds"
                className="p-1 rounded hover:bg-white/15 text-white/75 hover:text-white"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onChangeSyncOffset(0)}
                title="Reset sync offset"
                className="px-1.5 font-mono-tabular text-[11px] text-white/85 min-w-[44px] text-center"
              >
                {formatOffsetLabel(syncOffsetSec)}
              </button>
              <button
                type="button"
                onClick={() => onChangeSyncOffset(syncOffsetSec + 0.25)}
                aria-label="Advance lyrics by 0.25 seconds"
                className="p-1 rounded hover:bg-white/15 text-white/75 hover:text-white"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}

          {lyrics.status === "synchronized" && (
            <button
              type="button"
              onClick={() => setSyncPickerOpen((v) => !v)}
              aria-expanded={syncPickerOpen}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium backdrop-blur-md border transition-colors flex items-center gap-1.5 ${
                syncPickerOpen
                  ? "bg-white text-black border-white"
                  : "bg-black/25 border-white/10 text-white/85 hover:bg-white/15 hover:text-white"
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sync Line</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCustomizeOpen((v) => !v)}
            aria-expanded={customizeOpen}
            data-testid="big-screen-customize-btn"
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium backdrop-blur-md border transition-colors flex items-center gap-1.5 ${
              customizeOpen
                ? "bg-white text-black border-white"
                : "bg-black/25 border-white/15 text-white hover:bg-white/15"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Customize</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Big-Screen Lyrics"
            data-testid="big-screen-exit-btn"
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-black/25 backdrop-blur-md border border-white/10 text-white/85 hover:bg-white/15 hover:text-white transition-colors flex items-center gap-1.5"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Main Centered Big-Screen Stage */}
      <main
        className={`relative z-10 flex-1 flex items-center justify-center px-4 py-6 overflow-hidden transition-[padding] duration-300 ${
          customizeOpen ? "lg:pr-[368px]" : ""
        }`}
      >
        {loading ? (
          <div className="text-center space-y-3 animate-pulse">
            <div className="h-8 w-56 mx-auto rounded-lg bg-white/10" />
            <div className="h-16 w-80 mx-auto rounded-xl bg-white/15" />
          </div>
        ) : displayLines.length === 0 ? (
          <div className="text-center max-w-md mx-auto">
            <Sparkles
              className="w-9 h-9 mx-auto mb-3 opacity-50"
              style={{ color: accent }}
            />
            <h2 className="font-display text-2xl font-semibold text-white">
              Instrumental / No Lyrics Available
            </h2>
            <p className="text-sm text-white/55 mt-2">
              Play a vocal track or search any song in SONARA to experience
              Big-Screen kinetic lyrics.
            </p>
          </div>
        ) : waitingForVocals && variant !== "minimal" ? (
          renderWaitingForVocals()
        ) : (
          <>
            {variant === "editorial" && renderEditorialStage()}
            {variant === "poster" && renderPosterStage()}
            {variant === "neon" && renderNeonStage()}
            {variant === "minimal" && renderMinimalCinemaStage()}
            {variant === "typewriter" && renderTypewriterDeckStage()}
            {variant === "karaoke" && renderKaraokeStage()}
          </>
        )}
      </main>

      {/* Quick Sync-to-Heard-Line Overlay */}
      {syncPickerOpen && lyrics.status === "synchronized" && (
        <div
          role="dialog"
          aria-label="Snap lyrics to heard line"
          className="absolute top-20 right-6 z-30 w-80 max-w-[90vw] max-h-[60vh] rounded-2xl bg-[#101116]/92 backdrop-blur-xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Tap the line you hear now
            </span>
            <button
              type="button"
              onClick={() => setSyncPickerOpen(false)}
              aria-label="Close sync picker"
              className="p-1 rounded hover:bg-white/10 text-white/70"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-y-auto p-2 space-y-1">
            {lyrics.lines.map((line, i) => (
              <button
                key={line.id}
                type="button"
                onClick={() => {
                  onChangeSyncOffset(line.timeSec - currentTimeSec);
                  setSyncPickerOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-baseline gap-2.5 ${
                  i === resolvedIdx
                    ? "bg-white/15 text-white font-semibold"
                    : "text-white/70 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span className="font-mono-tabular text-[10px] text-white/45 shrink-0">
                  {formatDuration(line.timeSec)}
                </span>
                <span className="truncate">{line.text}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible Big-Screen Customize Side Drawer */}
      {customizeOpen && (
        <aside
          aria-label="Big-Screen Lyrics Customization"
          data-testid="big-screen-customize-drawer"
          className="absolute top-18 right-6 bottom-24 z-30 w-[336px] max-w-[92vw] rounded-2xl bg-[#0E0F14]/90 backdrop-blur-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-white/10 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">
                  Big-Screen Style
                </h2>
                <p className="text-[11px] text-white/55">
                  Typography, mood &amp; live stage FX
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                aria-label="Close customize panel"
                className="p-1.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/10">
              <button
                type="button"
                onClick={() => setDrawerTab("stage")}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  drawerTab === "stage"
                    ? "bg-white text-black"
                    : "text-white/70 hover:text-white"
                }`}
              >
                Stage &amp; Type
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab("backdrop")}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  drawerTab === "backdrop"
                    ? "bg-white text-black"
                    : "text-white/70 hover:text-white"
                }`}
              >
                Backdrop &amp; FX
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
            {drawerTab === "backdrop" && (
              <div className="space-y-4">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-white/55 font-medium mb-2">
                    Live Stage FX Engine
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        {
                          id: "aurora",
                          label: "Aurora Orbs",
                          desc: "Orbiting stage glow",
                        },
                        {
                          id: "laser",
                          label: "Concert Beams",
                          desc: "Sweeping spotlights",
                        },
                        {
                          id: "prism",
                          label: "Album Prism",
                          desc: "Vivid blurred cover",
                        },
                        {
                          id: "synesthesia",
                          label: "Synesthesia",
                          desc: "Lyric-reactive mood",
                        },
                        {
                          id: "void",
                          label: "AMOLED Void",
                          desc: "Pure pitch black",
                        },
                      ] as const
                    ).map((fx) => (
                      <button
                        key={fx.id}
                        type="button"
                        onClick={() => setStageFxMode(fx.id)}
                        className={`px-2.5 py-2 rounded-xl text-left border transition-all ${
                          stageFxMode === fx.id
                            ? "bg-white/14 text-white"
                            : "bg-white/[0.04] border-white/10 text-white/75 hover:bg-white/10 hover:text-white"
                        }`}
                        style={
                          stageFxMode === fx.id
                            ? { borderColor: accent }
                            : undefined
                        }
                      >
                        <div className="text-xs font-semibold">{fx.label}</div>
                        <div className="text-[10px] text-white/50 truncate mt-0.5">
                          {fx.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-white/75 font-medium">
                      Stage Glow Intensity
                    </span>
                    <span className="font-mono-tabular text-white/60">
                      {Math.round(glowIntensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1.6}
                    step={0.05}
                    value={glowIntensity}
                    onChange={(e) => setGlowIntensity(Number(e.target.value))}
                    className="sonara-range w-full"
                  />
                </div>

                <div className="space-y-2 pt-1 border-t border-white/10">
                  <div className="text-[10px] uppercase tracking-wider text-white/55 font-medium">
                    Stage Elements
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showSpectrumFloor}
                    onClick={() => setShowSpectrumFloor((v) => !v)}
                    className="w-full flex items-center justify-between py-1.5 text-xs text-white/85 hover:text-white"
                  >
                    <span>Beat Spectrum Floor</span>
                    <span
                      className="w-9 h-5 rounded-full p-0.5 transition-colors flex items-center"
                      style={{
                        backgroundColor: showSpectrumFloor
                          ? accent
                          : "rgba(255,255,255,0.16)",
                        justifyContent: showSpectrumFloor
                          ? "flex-end"
                          : "flex-start",
                      }}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow" />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoHideHud}
                    onClick={() => setAutoHideHud((v) => !v)}
                    className="w-full flex items-center justify-between py-1.5 text-xs text-white/85 hover:text-white"
                  >
                    <span>Auto-Hide Bars When Idle</span>
                    <span
                      className="w-9 h-5 rounded-full p-0.5 transition-colors flex items-center"
                      style={{
                        backgroundColor: autoHideHud
                          ? accent
                          : "rgba(255,255,255,0.16)",
                        justifyContent: autoHideHud ? "flex-end" : "flex-start",
                      }}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow" />
                    </span>
                  </button>
                </div>
              </div>
            )}

            {drawerTab === "stage" && (
              <>
                {/* 6 Visual Variants */}
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-white/55 font-medium mb-2">
                    Stage Variant
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {BIG_SCREEN_VARIANTS.map((item) => {
                      const selected = variant === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            onUpdatePreferences({ bigScreenVariant: item.id })
                          }
                          aria-pressed={selected}
                          className={`px-2.5 py-2 rounded-xl text-left border transition-all ${
                            selected
                              ? "bg-white/14 text-white"
                              : "bg-white/[0.04] border-white/10 text-white/75 hover:bg-white/10 hover:text-white"
                          }`}
                          style={selected ? { borderColor: accent } : undefined}
                        >
                          <div className="text-xs font-semibold flex items-center justify-between gap-1">
                            <span className="truncate">{item.label}</span>
                            {selected && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: accent }}
                              />
                            )}
                          </div>
                          <div className="text-[10px] text-white/50 truncate mt-0.5">
                            {item.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 6 Mood Palettes */}
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-white/55 font-medium mb-2">
                    Stage Backdrop Mood
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {STAGE_PALETTES.map((p) => {
                      const selected = palette === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectPalette(p)}
                          aria-pressed={selected}
                          className={`px-2.5 py-1.5 rounded-xl border text-left flex items-center gap-2 transition-all ${
                            selected
                              ? "bg-white/14 border-white/50 text-white"
                              : "bg-white/[0.04] border-white/10 text-white/75 hover:bg-white/10"
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                            style={{ background: p.swatch }}
                          />
                          <span className="text-xs font-medium truncate">
                            {p.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Hero Glow / Accent Swatches + Custom Color */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] uppercase tracking-wider text-white/55 font-medium">
                      Hero Highlight Glow
                    </span>
                    <span className="font-mono-tabular text-[11px] text-white/60 uppercase">
                      {accent}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {ACCENT_SWATCHES.map((s) => (
                      <button
                        key={s.hex}
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({ bigScreenAccent: s.hex })
                        }
                        aria-label={`Set hero highlight to ${s.name}`}
                        title={s.name}
                        className={`w-7 h-7 rounded-full border-2 transition-transform ${
                          accent.toLowerCase() === s.hex.toLowerCase()
                            ? "border-white scale-110"
                            : "border-white/25 hover:scale-105"
                        }`}
                        style={{ backgroundColor: s.hex }}
                      />
                    ))}
                    <label
                      title="Pick custom accent color"
                      className="w-7 h-7 rounded-full border border-dashed border-white/40 flex items-center justify-center cursor-pointer hover:border-white text-[10px] text-white/75 overflow-hidden relative"
                    >
                      <span>+</span>
                      <input
                        type="color"
                        value={accent}
                        onChange={(e) =>
                          onUpdatePreferences({
                            bigScreenAccent: e.target.value,
                          })
                        }
                        aria-label="Custom big-screen highlight color"
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* Typography Scale */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label
                      htmlFor="big-screen-scale"
                      className="text-white/75 font-medium"
                    >
                      Typography Scale
                    </label>
                    <span className="font-mono-tabular text-white/60">
                      {scale.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    id="big-screen-scale"
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={scale}
                    onChange={(e) =>
                      onUpdatePreferences({
                        bigScreenScale: Number(e.target.value),
                      })
                    }
                    className="sonara-range w-full"
                  />
                </div>

                {/* Atmosphere & Motion Switches */}
                <div className="space-y-2 pt-1 border-t border-white/10">
                  <div className="text-[10px] uppercase tracking-wider text-white/55 font-medium">
                    Motion & Atmosphere
                  </div>

                  {(
                    [
                      {
                        key: "bigScreenWordPop",
                        label: "Pop Up When Spoken",
                        value: wordPopEnabled,
                      },
                      {
                        key: "bigScreenGrain",
                        label: "35mm Film Grain",
                        value: grainEnabled,
                      },
                      {
                        key: "bigScreenParticles",
                        label: "Floating Dust Motes",
                        value: particlesEnabled,
                      },
                      {
                        key: "bigScreenShowNextLine",
                        label: "Show Next Line Cue",
                        value: showNextLine,
                      },
                    ] as const
                  ).map((toggle) => (
                    <button
                      key={toggle.key}
                      type="button"
                      role="switch"
                      aria-checked={toggle.value}
                      onClick={() =>
                        onUpdatePreferences({ [toggle.key]: !toggle.value })
                      }
                      className="w-full flex items-center justify-between py-1.5 text-xs text-white/85 hover:text-white"
                    >
                      <span>{toggle.label}</span>
                      <span
                        className="w-9 h-5 rounded-full p-0.5 transition-colors flex items-center"
                        style={{
                          backgroundColor: toggle.value
                            ? accent
                            : "rgba(255,255,255,0.16)",
                          justifyContent: toggle.value
                            ? "flex-end"
                            : "flex-start",
                        }}
                      >
                        <span className="w-4 h-4 rounded-full bg-white shadow" />
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      {/* Slim Bottom Stage Dock: Quick Variant Switcher + Live Seek & Transport */}
      <footer
        className={`relative z-20 px-6 sm:px-8 pb-5 pt-2 transition-opacity duration-300 ${chromeFadeClass}`}
      >
        <div className="max-w-5xl mx-auto space-y-3">
          {/* Interactive Progress Scrubber */}
          <div className="flex items-center gap-3">
            <span className="font-mono-tabular text-[11px] text-white/50 w-10 text-right">
              {formatDuration(currentTimeSec)}
            </span>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Seek track position"
              aria-valuemin={0}
              aria-valuemax={Math.round(track.durationSec)}
              aria-valuenow={Math.round(currentTimeSec)}
              onClick={handleProgressBarClick}
              className="flex-1 h-1.5 rounded-full bg-white/14 cursor-pointer group relative overflow-hidden"
            >
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${trackProgressPct}%`,
                  backgroundColor: accent,
                }}
              />
            </div>
            <span className="font-mono-tabular text-[11px] text-white/50 w-10">
              {formatDuration(track.durationSec)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Quick 1-Click Variant Switcher */}
            <div
              role="tablist"
              aria-label="Big-Screen lyric variants"
              className="flex items-center gap-1 p-1 rounded-xl bg-black/30 backdrop-blur-md border border-white/10 overflow-x-auto max-w-full"
            >
              {BIG_SCREEN_VARIANTS.map((item) => {
                const selected = variant === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() =>
                      onUpdatePreferences({ bigScreenVariant: item.id })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                      selected
                        ? "text-black shadow-sm"
                        : "text-white/65 hover:text-white hover:bg-white/10"
                    }`}
                    style={
                      selected
                        ? {
                            backgroundColor: accent,
                            color: getContrastTextForHex(accent),
                          }
                        : undefined
                    }
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Playback & Manual Line Controls */}
            <div className="flex items-center gap-2">
              {lyrics.status === "unsynchronized" &&
                displayLines.length > 1 && (
                  <div className="flex items-center gap-1 mr-1 px-1.5 py-1 rounded-lg bg-black/25 border border-white/10">
                    <button
                      type="button"
                      onClick={() => setPlainLineIdx((i) => Math.max(0, i - 1))}
                      aria-label="Previous lyric line"
                      className="p-1 rounded hover:bg-white/15 text-white/80"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-tabular text-[11px] text-white/70 px-1">
                      {resolvedIdx + 1}/{displayLines.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPlainLineIdx((i) =>
                          Math.min(displayLines.length - 1, i + 1),
                        )
                      }
                      aria-label="Next lyric line"
                      className="p-1 rounded hover:bg-white/15 text-white/80"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous track"
                className="p-2 rounded-full bg-black/25 hover:bg-white/15 border border-white/10 text-white/85 transition-colors"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="w-10 h-10 rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105"
                style={{
                  backgroundColor: accent,
                  color: getContrastTextForHex(accent),
                }}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next track"
                className="p-2 rounded-full bg-black/25 hover:bg-white/15 border border-white/10 text-white/85 transition-colors"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(stageContent, document.body)
    : stageContent;
}
