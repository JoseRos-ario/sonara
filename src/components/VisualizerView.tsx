import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorSpeaker,
  Pause,
  Play,
  Radio,
  Sparkles,
} from 'lucide-react';
import type { LyricLine, Track, UserPreferences, VisualizerMode } from '../types/music';
import {
  sonaraAudioEngine,
  type FftSourceKind,
  type LiveInputMode,
} from '../lib/audioEngine';
import {
  analyzeLyricSynesthesia,
  computeReactiveAudioFrame,
  sampleLogSpectrum,
} from '../utils/musicLogic';

interface VisualizerViewProps {
  track: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  activeLyricLine?: LyricLine | null;
  preferences: UserPreferences;
  accentColor: string;
  spotifyRemoteActive: boolean;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onTogglePlay: () => void;
}

const MODES: { id: VisualizerMode; label: string }[] = [
  { id: 'spectrum', label: '64-Band Spectrum' },
  { id: 'bars', label: 'Studio Bars' },
  { id: 'circular', label: 'Orbital Ring' },
  { id: 'waveform', label: 'Oscilloscope' },
  { id: 'particles', label: 'Constellation' },
  { id: 'fluid', label: 'Fluid Aura' },
  { id: 'ambient', label: 'Ambient Cover' },
  { id: 'retro', label: 'Retro LED' },
  { id: 'minimalist', label: 'Telemetry' },
];

export function VisualizerView({
  track,
  isPlaying,
  currentTimeSec,
  activeLyricLine,
  preferences,
  accentColor,
  spotifyRemoteActive,
  onUpdatePreferences,
  onTogglePlay,
}: VisualizerViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const artImageRef = useRef<HTMLImageElement | null>(null);
  const clockRef = useRef<{ baseSec: number; stampedAtMs: number }>({
    baseSec: currentTimeSec,
    stampedAtMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });
  const isPlayingRef = useRef(isPlaying);
  const [liveInputMode, setLiveInputMode] = useState<LiveInputMode>(() =>
    sonaraAudioEngine.getLiveInputMode(),
  );
  const [fftSource, setFftSource] = useState<FftSourceKind>(() =>
    sonaraAudioEngine.getFftSource(),
  );
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [synesthesiaEnabled, setSynesthesiaEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  const toggleFullscreen = async () => {
    const el = stageContainerRef.current;
    if (!isFullscreen) {
      setIsFullscreen(true);
      setHudVisible(true);
      if (el && document.fullscreenEnabled && !document.fullscreenElement) {
        try {
          await el.requestFullscreen();
        } catch {
          // Fallback to viewport-filling theater overlay when native fullscreen is blocked
        }
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exit error
        }
      }
    }
  };

  // Sync state if user exits native fullscreen via browser Esc key
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts: 'F' toggles fullscreen, 'Escape' exits fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        void toggleFullscreen();
      } else if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  // Auto-hide HUD controls in fullscreen after 3s of mouse inactivity
  useEffect(() => {
    if (!isFullscreen) {
      setHudVisible(true);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      return;
    }
    const scheduleHide = () => {
      setHudVisible(true);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      hudTimerRef.current = window.setTimeout(() => {
        setHudVisible(false);
      }, 3000);
    };
    scheduleHide();
    window.addEventListener('mousemove', scheduleHide);
    window.addEventListener('mousedown', scheduleHide);
    return () => {
      window.removeEventListener('mousemove', scheduleHide);
      window.removeEventListener('mousedown', scheduleHide);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, [isFullscreen]);

  const synesthesia = analyzeLyricSynesthesia(
    activeLyricLine?.text,
    track.mood,
    track.genre,
    accentColor,
  );
  const synesthesiaRef = useRef(synesthesia);
  synesthesiaRef.current = synesthesia;
  const activeLyricTextRef = useRef(activeLyricLine?.text || '');
  activeLyricTextRef.current = activeLyricLine?.text || '';

  const effectivePrimaryHex = synesthesiaEnabled ? synesthesia.primaryHex : accentColor;
  const effectiveSecondaryHex = synesthesiaEnabled ? synesthesia.secondaryHex : track.accentHex;

  const mode = preferences.visualizerMode;
  const enabled = preferences.visualizerEnabled;
  const sensitivity = preferences.visualizerSensitivity;

  // Keep high-precision playback clock synced without restarting the animation loop on every tick
  useEffect(() => {
    clockRef.current = {
      baseSec: currentTimeSec,
      stampedAtMs: performance.now(),
    };
  }, [currentTimeSec, track.id]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    clockRef.current = {
      baseSec: currentTimeSec,
      stampedAtMs: performance.now(),
    };
  }, [isPlaying, currentTimeSec]);

  // Subscribe to live mic/tab FFT state changes
  useEffect(() => {
    const unsub = sonaraAudioEngine.subscribeLiveInput((nextMode) => {
      setLiveInputMode(nextMode);
      setFftSource(sonaraAudioEngine.getFftSource());
    });
    const poll = window.setInterval(() => {
      setFftSource(sonaraAudioEngine.getFftSource());
    }, 600);
    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, []);

  // Load album artwork for Ambient Art & Circular Ring modes
  useEffect(() => {
    if (!track.artworkUrl) {
      artImageRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      artImageRef.current = img;
    };
    img.onerror = () => {
      // Retry without crossOrigin if remote CDN omits CORS headers
      const fallbackImg = new Image();
      fallbackImg.onload = () => {
        artImageRef.current = fallbackImg;
      };
      fallbackImg.src = track.artworkUrl;
    };
    img.src = track.artworkUrl;
  }, [track.artworkUrl]);

  const handleToggleLiveInput = async (requested: 'mic' | 'tab') => {
    setCaptureError(null);
    if (liveInputMode === requested) {
      sonaraAudioEngine.disableLiveInput();
      return;
    }
    setCapturing(true);
    const res = await sonaraAudioEngine.enableLiveInput(requested);
    setCapturing(false);
    if (!res.ok && res.error) {
      setCaptureError(res.error);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fftSizeBins = 512;
    const displayBins = 64;
    const rawFreq = new Uint8Array(fftSizeBins);
    const rawWave = new Uint8Array(fftSizeBins);
    const smoothFreq = new Float32Array(displayBins);
    const peakHold = new Float32Array(displayBins);
    const peakVel = new Float32Array(displayBins);

    const particles = Array.from({ length: 76 }, (_, i) => ({
      x: ((i * 137) % 1000) / 1000,
      y: ((i * 89) % 1000) / 1000,
      vx: (((i * 13) % 11) - 5) * 0.00055,
      vy: (((i * 7) % 11) - 5) * 0.00055,
      r: 1.8 + (i % 4) * 0.9,
      band: i % 3,
    }));

    let rafId = 0;
    let lastFrameMs = performance.now();
    let visualAngle = 0;
    let smoothBass = 0;
    let smoothMid = 0;
    let smoothTreble = 0;

    const render = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 960;
      const h = canvas.clientHeight || 460;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const playingNow = isPlayingRef.current;
      const elapsedSinceStamp = playingNow ? (nowMs - clockRef.current.stampedAtMs) / 1000 : 0;
      const liveTimeSec = clockRef.current.baseSec + Math.max(0, elapsedSinceStamp);

      const liveSource = sonaraAudioEngine.getFftSource();
      const usingLiveInput = liveSource === 'live-mic' || liveSource === 'live-tab';
      const hasRealAudio =
        (usingLiveInput || !spotifyRemoteActive) && sonaraAudioEngine.getFrequencyData(rawFreq);

      let mappedBands: Float32Array;
      let waveSamples: Uint8Array;
      let targetBass = 0;
      let targetMid = 0;
      let targetTreble = 0;

      if (hasRealAudio) {
        sonaraAudioEngine.getTimeDomainData(rawWave);
        mappedBands = sampleLogSpectrum(rawFreq, displayBins);
        waveSamples = rawWave;
        let bSum = 0;
        let mSum = 0;
        let tSum = 0;
        for (let i = 0; i < displayBins; i++) {
          if (i < 16) bSum += mappedBands[i];
          else if (i < 42) mSum += mappedBands[i];
          else tSum += mappedBands[i];
        }
        targetBass = bSum / 16;
        targetMid = mSum / 26;
        targetTreble = tSum / 22;
      } else {
        const reactive = computeReactiveAudioFrame({
          trackId: track.id,
          bpm: track.bpm,
          currentTimeSec: liveTimeSec,
          isPlaying: playingNow,
          binCount: displayBins,
        });
        mappedBands = new Float32Array(displayBins);
        for (let i = 0; i < displayBins; i++) {
          mappedBands[i] = reactive.freq[i] / 255;
        }
        waveSamples = reactive.wave;
        targetBass = reactive.bass;
        targetMid = reactive.mid;
        targetTreble = reactive.treble;
      }

      // Physics-based attack / release smoothing & gravity peak-hold caps
      const attackRate = 1 - Math.exp(-dt * 24);
      const releaseRate = 1 - Math.exp(-dt * 7.5);
      let maxEnergy = 0;

      for (let i = 0; i < displayBins; i++) {
        const target = Math.min(1, mappedBands[i] * sensitivity);
        const current = smoothFreq[i];
        const next =
          target > current
            ? current + (target - current) * attackRate
            : current + (target - current) * releaseRate;
        smoothFreq[i] = next < 0.002 ? 0 : next;
        if (smoothFreq[i] > maxEnergy) maxEnergy = smoothFreq[i];

        if (smoothFreq[i] >= peakHold[i]) {
          peakHold[i] = smoothFreq[i];
          peakVel[i] = 0;
        } else {
          peakVel[i] += dt * 1.15;
          peakHold[i] = Math.max(smoothFreq[i], peakHold[i] - peakVel[i] * dt);
        }
      }

      smoothBass += (Math.min(1, targetBass * sensitivity) - smoothBass) * (targetBass > smoothBass ? attackRate : releaseRate);
      smoothMid += (Math.min(1, targetMid * sensitivity) - smoothMid) * (targetMid > smoothMid ? attackRate : releaseRate);
      smoothTreble += (Math.min(1, targetTreble * sensitivity) - smoothTreble) * (targetTreble > smoothTreble ? attackRate : releaseRate);
      visualAngle += dt * (0.25 + smoothBass * 1.35 + smoothMid * 0.5);

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep studio background with subtle bass-reactive vignette
      ctx.fillStyle = '#08090D';
      ctx.fillRect(0, 0, w, h);

      if (smoothBass > 0.02) {
        const bgGlow = ctx.createRadialGradient(
          w * 0.5,
          h * 0.55,
          10,
          w * 0.5,
          h * 0.55,
          Math.max(w, h) * 0.65,
        );
        bgGlow.addColorStop(0, `${accentColor}${Math.round(smoothBass * 42).toString(16).padStart(2, '0')}`);
        bgGlow.addColorStop(1, 'rgba(8,9,13,0)');
        ctx.fillStyle = bgGlow;
        ctx.fillRect(0, 0, w, h);
      }

      if (mode === 'spectrum') {
        const count = 64;
        const padX = 36;
        const gap = 4;
        const barW = Math.max(3, (w - padX * 2 - (count - 1) * gap) / count);
        const baselineY = h - 78;
        const maxBarH = h - 135;

        // Subtle horizontal dB grid lines
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        for (let g = 0; g < 4; g++) {
          const gy = baselineY - (maxBarH * (g + 1)) / 4;
          ctx.beginPath();
          ctx.moveTo(padX, gy);
          ctx.lineTo(w - padX, gy);
          ctx.stroke();
        }

        for (let i = 0; i < count; i++) {
          const binIdx = Math.min(displayBins - 1, Math.floor((i / count) * displayBins));
          const v = smoothFreq[binIdx];
          const p = peakHold[binIdx];
          const barH = Math.max(3, v * maxBarH);
          const x = padX + i * (barW + gap);
          const y = baselineY - barH;

          const grad = ctx.createLinearGradient(0, y, 0, baselineY);
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.2, accentColor);
          grad.addColorStop(1, `${track.accentHex}44`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, [3, 3, 0, 0]);
          ctx.fill();

          // Mirrored soft floor reflection
          const refH = Math.min(28, barH * 0.22);
          ctx.fillStyle = `${accentColor}28`;
          ctx.fillRect(x, baselineY + 3, barW, refH);

          // Floating gravity peak-hold cap
          if (p > 0.02) {
            const py = baselineY - Math.max(4, p * maxBarH) - 4;
            ctx.fillStyle = '#F8FAFC';
            ctx.fillRect(x, py, barW, 2.5);
          }
        }
      } else if (mode === 'bars') {
        const count = 28;
        const padX = 44;
        const gap = 8;
        const barW = Math.max(6, (w - padX * 2 - (count - 1) * gap) / count);
        const baselineY = h - 68;
        const maxBarH = h - 120;

        for (let i = 0; i < count; i++) {
          const binIdx = Math.min(displayBins - 1, Math.floor((i / count) * displayBins));
          const v = smoothFreq[binIdx];
          const p = peakHold[binIdx];
          const barH = Math.max(5, v * maxBarH);
          const x = padX + i * (barW + gap);
          const y = baselineY - barH;

          const grad = ctx.createLinearGradient(0, y, 0, baselineY);
          grad.addColorStop(0, accentColor);
          grad.addColorStop(0.65, track.accentHex);
          grad.addColorStop(1, `${accentColor}26`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, 5);
          ctx.fill();

          if (p > 0.03) {
            const py = baselineY - p * maxBarH - 6;
            ctx.fillStyle = accentColor;
            ctx.beginPath();
            ctx.roundRect(x, py, barW, 4, 2);
            ctx.fill();
          }
        }
      } else if (mode === 'circular') {
        const cx = w / 2;
        const cy = h / 2 - 8;
        const baseR = Math.min(w, h) * 0.21 + smoothBass * 16;

        // Outer reactive halo
        const halo = ctx.createRadialGradient(cx, cy, baseR * 0.7, cx, cy, baseR * 1.9);
        halo.addColorStop(0, `${accentColor}44`);
        halo.addColorStop(1, 'rgba(8,9,13,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * 1.9, 0, Math.PI * 2);
        ctx.fill();

        const bins = 84;
        for (let i = 0; i < bins; i++) {
          const angle = (i / bins) * Math.PI * 2 - Math.PI / 2 + visualAngle * 0.18;
          const idx = Math.floor((i / bins) * displayBins);
          const v = smoothFreq[idx];
          const len = 8 + v * (Math.min(w, h) * 0.24);
          const x1 = cx + Math.cos(angle) * (baseR + 4);
          const y1 = cy + Math.sin(angle) * (baseR + 4);
          const x2 = cx + Math.cos(angle) * (baseR + 4 + len);
          const y2 = cy + Math.sin(angle) * (baseR + 4 + len);

          ctx.strokeStyle = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? accentColor : track.accentHex;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        // Center clipped album artwork inside the ring
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, baseR - 4, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        if (artImageRef.current) {
          ctx.drawImage(
            artImageRef.current,
            cx - baseR,
            cy - baseR,
            baseR * 2,
            baseR * 2,
          );
        } else {
          ctx.fillStyle = '#141720';
          ctx.fillRect(cx - baseR, cy - baseR, baseR * 2, baseR * 2);
        }
        ctx.restore();

        ctx.strokeStyle = `${accentColor}aa`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR - 2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (mode === 'waveform') {
        // Oscilloscope calibration grid
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += w / 10) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        for (let y = 0; y < h; y += h / 6) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        const wLen = waveSamples.length;
        const slice = w / Math.max(1, wLen - 1);
        // Soft ambient glow trace
        ctx.save();
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = 18;
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < wLen; i++) {
          const norm = ((waveSamples[i] - 128) / 128) * sensitivity * (playingNow || usingLiveInput ? 1 : 0.04);
          const x = i * slice;
          const y = h / 2 + norm * (h * 0.36);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();

        // Secondary harmonic trace
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < wLen; i++) {
          const norm = ((waveSamples[i] - 128) / 128) * sensitivity * 0.45 * (playingNow || usingLiveInput ? 1 : 0.02);
          const x = i * slice;
          const y = h / 2 - norm * (h * 0.34);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (mode === 'particles') {
        const speedBoost = 1 + smoothBass * 7.5 + smoothMid * 3;
        for (const p of particles) {
          const bandEnergy = p.band === 0 ? smoothBass : p.band === 1 ? smoothMid : smoothTreble;
          p.x = (p.x + p.vx * speedBoost + 1) % 1;
          p.y = (p.y + p.vy * speedBoost + 1) % 1;
          const px = p.x * w;
          const py = p.y * h;
          const radius = p.r * (1 + bandEnergy * 2.4);

          ctx.fillStyle = p.band === 0 ? accentColor : p.band === 1 ? '#F8FAFC' : track.accentHex;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.lineWidth = 1;
        const maxDistSq = (105 + smoothBass * 65) ** 2;
        for (let i = 0; i < particles.length; i++) {
          const ax = particles[i].x * w;
          const ay = particles[i].y * h;
          for (let j = i + 1; j < particles.length; j++) {
            const bx = particles[j].x * w;
            const by = particles[j].y * h;
            const d2 = (ax - bx) ** 2 + (ay - by) ** 2;
            if (d2 < maxDistSq) {
              const alpha = (1 - Math.sqrt(d2) / Math.sqrt(maxDistSq)) * (0.25 + smoothMid * 0.45);
              ctx.strokeStyle = `${accentColor}${Math.round(Math.min(1, alpha) * 255)
                .toString(16)
                .padStart(2, '0')}`;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
              ctx.stroke();
            }
          }
        }
      } else if (mode === 'fluid') {
        const orbs = [
          {
            x: w * (0.3 + 0.18 * Math.sin(visualAngle * 0.9)),
            y: h * (0.42 + 0.16 * Math.cos(visualAngle * 0.7)),
            r: 150 + smoothBass * 190,
            color: accentColor,
          },
          {
            x: w * (0.68 + 0.16 * Math.cos(visualAngle * 0.65)),
            y: h * (0.52 + 0.18 * Math.sin(visualAngle * 0.85)),
            r: 165 + smoothMid * 185,
            color: track.accentHex,
          },
          {
            x: w * (0.5 + 0.22 * Math.sin(visualAngle * 1.1 + 1.5)),
            y: h * (0.35 + 0.18 * Math.cos(visualAngle * 1.05)),
            r: 110 + smoothTreble * 160,
            color: '#6366F1',
          },
        ];
        ctx.globalCompositeOperation = 'screen';
        for (const orb of orbs) {
          const g = ctx.createRadialGradient(orb.x, orb.y, 12, orb.x, orb.y, orb.r);
          g.addColorStop(0, `${orb.color}bb`);
          g.addColorStop(0.55, `${orb.color}44`);
          g.addColorStop(1, 'rgba(8,9,13,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (mode === 'ambient') {
        // Real blurred album-artwork ambient backdrop + crisp reactive cover centerpiece
        if (artImageRef.current) {
          ctx.save();
          ctx.filter = 'blur(34px) saturate(1.4)';
          const scale = 1.18 + smoothBass * 0.16;
          const dw = w * scale;
          const dh = h * scale;
          ctx.globalAlpha = 0.62;
          ctx.drawImage(artImageRef.current, (w - dw) / 2, (h - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          const grad = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.6);
          grad.addColorStop(0, `${track.accentHex}88`);
          grad.addColorStop(1, '#08090D');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }

        // Dark gradient scrim for legibility
        const scrim = ctx.createLinearGradient(0, 0, 0, h);
        scrim.addColorStop(0, 'rgba(8,9,13,0.35)');
        scrim.addColorStop(1, 'rgba(8,9,13,0.78)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, w, h);

        // Breathing reactive artwork card in center with subtle spectrum halo
        const coverSize = Math.min(w, h) * 0.44 + smoothBass * 14;
        const cx = w / 2;
        const cy = h / 2 - 10;

        ctx.save();
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = 24 + smoothBass * 36;
        ctx.beginPath();
        ctx.roundRect(cx - coverSize / 2, cy - coverSize / 2, coverSize, coverSize, 18);
        ctx.closePath();
        ctx.clip();
        if (artImageRef.current) {
          ctx.drawImage(artImageRef.current, cx - coverSize / 2, cy - coverSize / 2, coverSize, coverSize);
        } else {
          ctx.fillStyle = track.accentHex;
          ctx.fillRect(cx - coverSize / 2, cy - coverSize / 2, coverSize, coverSize);
        }
        ctx.restore();

        // Thin frequency ribbons flanking the cover
        for (let i = 0; i < 20; i++) {
          const v = smoothFreq[Math.min(displayBins - 1, Math.floor((i / 20) * displayBins))];
          const ribbonW = 10 + v * 95;
          const ry = cy - coverSize / 2 + (i / 19) * coverSize;
          ctx.fillStyle = `${accentColor}aa`;
          ctx.fillRect(cx - coverSize / 2 - 14 - ribbonW, ry, ribbonW, 3);
          ctx.fillRect(cx + coverSize / 2 + 14, ry, ribbonW, 3);
        }
      } else if (mode === 'retro') {
        // CRT scanlines
        ctx.strokeStyle = 'rgba(255,255,255,0.045)';
        ctx.lineWidth = 1;
        for (let y = 0; y < h; y += 6) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
        const cols = 28;
        const padX = 40;
        const colW = (w - padX * 2) / cols;
        const segRows = 16;
        const segH = 11;
        const segGap = 6;
        const bottomY = h - 62;

        for (let i = 0; i < cols; i++) {
          const idx = Math.min(displayBins - 1, Math.floor((i / cols) * displayBins));
          const v = smoothFreq[idx];
          const p = peakHold[idx];
          const lit = Math.round(v * segRows);
          const peakRow = Math.min(segRows - 1, Math.floor(p * segRows));

          for (let s = 0; s < segRows; s++) {
            const sy = bottomY - s * (segH + segGap);
            const isLit = s < lit;
            const isPeak = p > 0.05 && s === peakRow;
            if (!isLit && !isPeak) {
              ctx.fillStyle = 'rgba(255,255,255,0.05)';
            } else {
              ctx.fillStyle = s > 12 ? '#F43F5E' : s > 8 ? '#F59E0B' : '#10B981';
            }
            ctx.fillRect(padX + i * colW + 3, sy, colW - 8, segH);
          }
        }
      } else {
        // Minimalist precision telemetry horizon + concentric bass pulse rings
        const midY = h / 2 - 6;
        const cx = w / 2;
        ctx.strokeStyle = 'rgba(244,245,247,0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(48, midY);
        ctx.lineTo(w - 48, midY);
        ctx.stroke();

        // Fine frequency tick marks along the horizon
        const ticks = 48;
        const span = w - 120;
        for (let i = 0; i < ticks; i++) {
          const x = 60 + (i / (ticks - 1)) * span;
          const v = smoothFreq[Math.min(displayBins - 1, Math.floor((i / ticks) * displayBins))];
          const th = 3 + v * 72;
          ctx.strokeStyle = i % 4 === 0 ? accentColor : 'rgba(244,245,247,0.65)';
          ctx.lineWidth = i % 4 === 0 ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(x, midY - th);
          ctx.lineTo(x, midY + th);
          ctx.stroke();
        }

        // Concentric bass rings
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const radius = 26 + rIdx * 28 + smoothBass * (60 + rIdx * 24);
          ctx.strokeStyle = rIdx === 0 ? accentColor : `${accentColor}44`;
          ctx.lineWidth = rIdx === 0 ? 2 : 1;
          ctx.beginPath();
          ctx.arc(cx, midY, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Synesthesia Lyric-Driven Atmospheric Particle Layer
      if (synesthesiaEnabled) {
        const syn = synesthesiaRef.current;
        const speedMul = 1 + smoothBass * 4.5 + smoothMid * 2;
        ctx.save();
        for (let i = 0; i < 36; i++) {
          const p = particles[i];
          if (syn.atmosphere === 'rain') {
            p.y = (p.y + dt * (0.55 + (i % 5) * 0.14) * speedMul) % 1;
            p.x = (p.x + dt * 0.06 + 1) % 1;
            const rx = p.x * w;
            const ry = p.y * h;
            ctx.strokeStyle = `${syn.primaryHex}66`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(rx, ry);
            ctx.lineTo(rx - 3, ry + 12 + smoothTreble * 14);
            ctx.stroke();
          } else if (syn.atmosphere === 'embers') {
            p.y = (p.y - dt * (0.28 + (i % 4) * 0.09) * speedMul + 1) % 1;
            p.x = (p.x + Math.sin(visualAngle * 2 + i) * dt * 0.08 + 1) % 1;
            const ex = p.x * w;
            const ey = p.y * h;
            ctx.fillStyle = i % 2 === 0 ? `${syn.primaryHex}aa` : `${syn.secondaryHex}88`;
            ctx.beginPath();
            ctx.arc(ex, ey, 1.5 + smoothBass * 3.2, 0, Math.PI * 2);
            ctx.fill();
          } else if (syn.atmosphere === 'cyber') {
            p.x = (p.x + p.vx * speedMul * 2.2 + 1) % 1;
            p.y = (p.y + p.vy * speedMul * 2.2 + 1) % 1;
            const cx = p.x * w;
            const cy = p.y * h;
            const sz = 3 + smoothTreble * 7;
            ctx.strokeStyle = i % 2 === 0 ? `${syn.primaryHex}88` : `${syn.secondaryHex}88`;
            ctx.lineWidth = 1;
            ctx.strokeRect(cx - sz / 2, cy - sz / 2, sz, sz);
          } else {
            p.x = (p.x + p.vx * speedMul + 1) % 1;
            p.y = (p.y + p.vy * speedMul + 1) % 1;
            const nx = p.x * w;
            const ny = p.y * h;
            ctx.fillStyle = `${syn.primaryHex}55`;
            ctx.beginPath();
            ctx.arc(nx, ny, 2 + smoothMid * 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Subtle reactive lyric caption centered near top of canvas
        const liveLyric = activeLyricTextRef.current;
        if (liveLyric) {
          ctx.font = 'italic 600 15px "Fraunces", Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          ctx.shadowColor = syn.primaryHex;
          ctx.shadowBlur = 12 + smoothBass * 16;
          ctx.fillText(liveLyric, w / 2, 42, w - 120);
          ctx.textAlign = 'left';
          ctx.shadowBlur = 0;
        }
        ctx.restore();
      }

      // Subtle bottom-left live 3-band meter (Bass / Mid / High)
      const meterX = 20;
      const meterY = 20;
      const bands = [
        { label: 'LOW', val: smoothBass },
        { label: 'MID', val: smoothMid },
        { label: 'AIR', val: smoothTreble },
      ];
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      bands.forEach((b, idx) => {
        const bx = meterX + idx * 66;
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillText(b.label, bx, meterY + 9);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(bx, meterY + 14, 52, 4);
        ctx.fillStyle =
          idx === 0 ? effectivePrimaryHex : idx === 1 ? '#F8FAFC' : effectiveSecondaryHex;
        ctx.fillRect(bx, meterY + 14, Math.min(52, b.val * 52), 4);
      });

      ctx.restore();

      // Keep animating while playing, capturing live audio, or smoothly decaying bars to rest
      if (playingNow || usingLiveInput || maxEnergy > 0.004) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    mode,
    enabled,
    sensitivity,
    isPlaying,
    accentColor,
    effectivePrimaryHex,
    effectiveSecondaryHex,
    synesthesiaEnabled,
    track.id,
    track.bpm,
    track.accentHex,
    spotifyRemoteActive,
    liveInputMode,
  ]);

  const sourceLabel =
    fftSource === 'live-mic'
      ? 'Live Microphone FFT'
      : fftSource === 'live-tab'
        ? 'Live Tab Audio FFT'
        : fftSource === 'web-audio'
          ? 'Live Web Audio FFT'
          : spotifyRemoteActive
            ? `Beat-Clocked Engine (${track.bpm} BPM · Spotify DRM)`
            : `Beat-Clocked Engine (${track.bpm} BPM)`;

  const isRealFft = fftSource !== 'none';

  return (
    <section aria-label="Audio Visualizers" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Visualizer Studio</h1>
          <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
            {isRealFft
              ? 'Real-time FFT spectrum active — reacting directly to live audio frequencies.'
              : spotifyRemoteActive
                ? 'Spotify Premium streams are DRM-protected in browsers. Synced to your song’s clock & BPM, or enable Live Mic / Tab Audio FFT for real-time capture.'
                : 'Synced to track playback clock & BPM. Press Play on preview/studio tracks or enable Live Mic FFT for real-time frequency analysis.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-2 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play Audio'}</span>
          </button>

          <button
            type="button"
            disabled={capturing}
            onClick={() => handleToggleLiveInput('mic')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              liveInputMode === 'mic'
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)]'
            }`}
          >
            {liveInputMode === 'mic' ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
            <span>{liveInputMode === 'mic' ? 'Stop Mic FFT' : 'Live Mic FFT'}</span>
          </button>

          <button
            type="button"
            disabled={capturing}
            onClick={() => handleToggleLiveInput('tab')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              liveInputMode === 'tab'
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)]'
            }`}
          >
            <MonitorSpeaker className="w-3.5 h-3.5" />
            <span>{liveInputMode === 'tab' ? 'Stop Tab FFT' : 'Tab Audio FFT'}</span>
          </button>


          <button
            type="button"
            onClick={() => setSynesthesiaEnabled((v) => !v)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              synesthesiaEnabled
                ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text-muted)]'
            }`}
          >
            <Sparkles
              className="w-3.5 h-3.5"
              style={synesthesiaEnabled ? { color: synesthesia.primaryHex } : undefined}
            />
            <span>
              {synesthesiaEnabled ? `Synesthesia: ${synesthesia.label}` : 'Synesthesia Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onUpdatePreferences({ visualizerEnabled: !enabled })}
            className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap"
          >
            {enabled ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{enabled ? 'Disable' : 'Enable'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit full-screen visualizer' : 'Enter full-screen visualizer'}
            title="Full-Screen Stage (F)"
            className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[var(--sonara-accent)]" />
            <span>Full-Screen</span>
          </button>
        </div>
      </div>

      {captureError && (
        <div className="px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>{captureError}</span>
          <button
            type="button"
            onClick={() => setCaptureError(null)}
            className="text-amber-300 hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mode Selector Bar */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[var(--sonara-surface)] border border-[var(--sonara-border)]">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onUpdatePreferences({ visualizerMode: m.id })}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              mode === m.id
                ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Main Canvas Surface (supports full-screen theater mode) */}
      <div
        ref={stageContainerRef}
        onDoubleClick={() => void toggleFullscreen()}
        className={
          isFullscreen
            ? `fixed inset-0 z-50 bg-[#08090D] overflow-hidden select-none ${
                hudVisible ? 'cursor-default' : 'cursor-none'
              }`
            : 'relative rounded-2xl overflow-hidden border border-[var(--sonara-border)] bg-[#08090D] h-[440px] group'
        }
      >
        {enabled ? (
          <canvas
            ref={canvasRef}
            data-testid="sonara-visualizer-canvas"
            className="w-full h-full block"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-center p-8">
            <p className="font-display text-xl font-semibold text-white">Visualizer paused</p>
            <p className="text-xs text-zinc-400 mt-1">
              Enable visual effects above to resume rendering.
            </p>
          </div>
        )}

        {/* Full-Screen Top Floating HUD (auto-hides on idle) */}
        {isFullscreen && (
          <div
            className={`absolute top-5 left-5 right-5 flex flex-wrap items-center justify-between gap-3 transition-opacity duration-300 ${
              hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/10">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ visualizerMode: m.id })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === m.id
                      ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onTogglePlay}
                className="px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 shadow-lg"
                style={{
                  backgroundColor: 'var(--sonara-accent)',
                  color: 'var(--sonara-accent-contrast)',
                }}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={() => setSynesthesiaEnabled((v) => !v)}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-black/60 backdrop-blur-md border border-white/15 text-white/90 hover:bg-black/80 flex items-center gap-1.5"
              >
                <Sparkles
                  className="w-3.5 h-3.5"
                  style={synesthesiaEnabled ? { color: synesthesia.primaryHex } : undefined}
                />
                <span>{synesthesiaEnabled ? 'Synesthesia On' : 'Synesthesia Off'}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label="Exit full-screen visualizer"
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-black/60 backdrop-blur-md border border-white/15 text-white hover:bg-black/80 flex items-center gap-1.5"
              >
                <Minimize2 className="w-3.5 h-3.5 text-[var(--sonara-accent)]" />
                <span>Exit (Esc)</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom HUD Overlay */}
        <div
          className={`absolute bottom-4 left-5 right-5 flex flex-wrap items-center justify-between gap-4 transition-opacity duration-300 ${
            isFullscreen && !hudVisible ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="text-xs text-white/85 bg-black/45 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-white/10 pointer-events-none">
            <span className="font-semibold">{track.title}</span> · {track.artist}
          </div>

          <div className="flex items-center gap-2">
            <div
              data-testid="visualizer-source-label"
              className="font-mono-tabular text-[11px] bg-black/45 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-white/10 flex items-center gap-2 text-white/80 pointer-events-none"
            >
              <Radio
                className={`w-3 h-3 ${isRealFft ? 'text-emerald-400' : 'text-[var(--sonara-accent)]'}`}
              />
              <span>{sourceLabel}</span>
            </div>

            {!isFullscreen && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label="Expand visualizer to full screen"
                title="Full-Screen (F or Double-Click)"
                className="p-2 rounded-lg bg-black/55 hover:bg-black/80 backdrop-blur-sm border border-white/15 text-white/85 hover:text-white transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sensitivity Control */}
      <div className="p-5 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm font-medium">Reactivity & Amplitude Gain</div>
          <div className="text-xs text-[var(--sonara-text-muted)]">
            Adjust how strongly the canvas responds to low-end kicks and harmonic transients.
          </div>
        </div>
        <div className="flex items-center gap-3 w-56">
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={sensitivity}
            aria-label="Visualizer sensitivity"
            onChange={(e) =>
              onUpdatePreferences({ visualizerSensitivity: Number(e.target.value) })
            }
            className="sonara-range flex-1"
          />
          <span className="font-mono-tabular text-xs w-10 text-right">
            {Math.round(sensitivity * 100)}%
          </span>
        </div>
      </div>
    </section>
  );
}
