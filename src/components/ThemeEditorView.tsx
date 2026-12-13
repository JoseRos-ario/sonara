import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Expand,
  Layers,
  Layout,
  Minus,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ArtworkShape,
  CardShape,
  FontChoice,
  LayoutDensity,
  MiniPlayerPosition,
  PlayerLayoutMode,
  SidebarPosition,
  ThemeConfig,
  ThemeMode,
  UserPreferences,
} from '../types/music';
import { exportThemeCode, getContrastTextForHex, importThemeCode } from '../utils/musicLogic';
import { BUILTIN_THEMES } from '../data/catalog';

interface ThemeEditorViewProps {
  themes: ThemeConfig[];
  activeTheme: ThemeConfig;
  preferences: UserPreferences;
  onSelectTheme: (id: string) => void;
  onUpdateActiveTheme: (patch: Partial<ThemeConfig>) => void;
  onSaveNewTheme: (name: string) => void;
  onDuplicateTheme: (theme: ThemeConfig) => void;
  onDeleteTheme: (id: string) => void;
  onImportTheme: (theme: ThemeConfig) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onOpenFullScreenPlayer?: () => void;
}

type StudioTab = 'presets' | 'appearance' | 'layout';

const ACCENT_PRESETS = [
  { name: 'Signal Orange', hex: '#FF4D00' },
  { name: 'Studio Emerald', hex: '#1DB954' },
  { name: 'Cobalt Blue', hex: '#3B82F6' },
  { name: 'Crimson Rose', hex: '#E11D48' },
  { name: 'Vacuum Amber', hex: '#F59E0B' },
  { name: 'Titanium Silver', hex: '#D4D4D8' },
];

const FONT_OPTIONS: { id: FontChoice; label: string; sample: string; stack: string }[] = [
  {
    id: 'jakarta',
    label: 'Plus Jakarta',
    sample: 'Clean Studio Sans',
    stack: "'Plus Jakarta Sans', sans-serif",
  },
  {
    id: 'outfit',
    label: 'Outfit',
    sample: 'Geometric Display',
    stack: "'Outfit', sans-serif",
  },
  {
    id: 'fraunces',
    label: 'Fraunces',
    sample: 'Editorial Serif',
    stack: "'Fraunces', serif",
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    sample: 'Technical Hardware',
    stack: "'JetBrains Mono', monospace",
  },
];

const CARD_GEOMETRY_OPTIONS: { id: CardShape; label: string; radius: number; desc: string }[] = [
  { id: 'sharp', label: 'Sharp', radius: 6, desc: '6px · Hardware edge' },
  { id: 'balanced', label: 'Balanced', radius: 14, desc: '14px · Modern default' },
  { id: 'soft', label: 'Soft', radius: 22, desc: '22px · Organic pill' },
];

const SIDEBAR_OPTIONS: { id: SidebarPosition; label: string; desc: string }[] = [
  { id: 'left', label: 'Left Rail', desc: 'Classic navigation' },
  { id: 'right', label: 'Right Rail', desc: 'Thumb-friendly' },
  { id: 'compact', label: 'Icon Rail', desc: 'Max canvas width' },
];

const DOCK_OPTIONS: { id: MiniPlayerPosition; label: string; desc: string }[] = [
  { id: 'bottom', label: 'Full Bottom Bar', desc: 'Edge-to-edge console' },
  { id: 'floating', label: 'Floating Dock', desc: 'Elevated glass pill' },
];

const ARTWORK_OPTIONS: { id: ArtworkShape; label: string; radiusClass: string }[] = [
  { id: 'rounded', label: 'Rounded Sleeve', radiusClass: 'rounded-lg' },
  { id: 'square', label: 'Sharp Square', radiusClass: 'rounded-none' },
  { id: 'circle', label: 'Vinyl Disc', radiusClass: 'rounded-full' },
];

const PLAYER_LAYOUT_OPTIONS: { id: PlayerLayoutMode; label: string; desc: string }[] = [
  { id: 'large', label: 'Large Artwork', desc: 'Editorial cover focus' },
  { id: 'vinyl', label: 'Spinning Vinyl', desc: 'Turntable & tonearm' },
  { id: 'waveform', label: 'Waveform Deck', desc: 'Interactive scrub bars' },
  { id: 'minimalist', label: 'Minimalist Grid', desc: 'Telemetry & BPM readout' },
  { id: 'neon', label: 'Studio Neon', desc: 'Luminous accent glow' },
  { id: 'text', label: 'Minimal Text', desc: 'Typography-only spotlight' },
];

function computeContrastBadge(bgHex: string, mode: ThemeMode): { ratio: string; ok: boolean } {
  const clean = /^#[0-9a-fA-F]{6}$/.test(bgHex) ? bgHex : '#0C0D10';
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const bgLum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  const fgLum = mode === 'light' ? 0.008 : 0.91;
  const lighter = Math.max(bgLum, fgLum);
  const darker = Math.min(bgLum, fgLum);
  const ratio = (lighter + 0.05) / (darker + 0.05);
  return { ratio: `${ratio.toFixed(1)}:1`, ok: ratio >= 4.5 };
}

export function ThemeEditorView({
  themes,
  activeTheme,
  preferences,
  onSelectTheme,
  onUpdateActiveTheme,
  onSaveNewTheme,
  onDuplicateTheme,
  onDeleteTheme,
  onImportTheme,
  onUpdatePreferences,
  onOpenFullScreenPlayer,
}: ThemeEditorViewProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('presets');
  const [newThemeName, setNewThemeName] = useState('');
  const [importText, setImportText] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [saveDrawerOpen, setSaveDrawerOpen] = useState(false);

  const baseTheme = useMemo(
    () => themes.find((t) => t.id === activeTheme.id) || BUILTIN_THEMES[0],
    [themes, activeTheme.id],
  );

  const hasUnsavedTweaks = useMemo(() => {
    return (
      activeTheme.mode !== baseTheme.mode ||
      activeTheme.accentColor.toLowerCase() !== baseTheme.accentColor.toLowerCase() ||
      activeTheme.bgColor.toLowerCase() !== baseTheme.bgColor.toLowerCase() ||
      activeTheme.surfaceColor.toLowerCase() !== baseTheme.surfaceColor.toLowerCase() ||
      Math.abs(activeTheme.glassOpacity - baseTheme.glassOpacity) > 0.005 ||
      activeTheme.blurIntensity !== baseTheme.blurIntensity ||
      activeTheme.cornerRadius !== baseTheme.cornerRadius ||
      activeTheme.cardShape !== baseTheme.cardShape ||
      activeTheme.fontFamily !== baseTheme.fontFamily
    );
  }, [activeTheme, baseTheme]);

  const contrast = useMemo(
    () => computeContrastBadge(activeTheme.bgColor, activeTheme.mode),
    [activeTheme.bgColor, activeTheme.mode],
  );

  const handleModeChange = (mode: ThemeMode) => {
    if (mode === 'light') {
      onUpdateActiveTheme({ mode, bgColor: '#F5F5F2', surfaceColor: '#FFFFFF' });
    } else if (mode === 'amoled') {
      onUpdateActiveTheme({ mode, bgColor: '#000000', surfaceColor: '#0A0B0E' });
    } else {
      onUpdateActiveTheme({ mode, bgColor: '#0C0D10', surfaceColor: '#14161B' });
    }
  };

  const handleSaveTheme = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newThemeName.trim()) return;
    onSaveNewTheme(newThemeName.trim());
    setNewThemeName('');
    setSaveDrawerOpen(false);
  };

  const handleCopyShareCode = async () => {
    const code = exportThemeCode(activeTheme);
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      setImportText(code);
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2200);
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = importThemeCode(importText, BUILTIN_THEMES[0]);
    if (!parsed) {
      setImportFeedback({
        ok: false,
        text: 'Invalid theme code. Make sure it starts with SONARA-THEME:.',
      });
      return;
    }
    onImportTheme(parsed);
    setImportText('');
    setImportFeedback({ ok: true, text: `Imported "${parsed.name}" and applied live.` });
    window.setTimeout(() => setImportFeedback(null), 3200);
  };

  const clampNum = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

  return (
    <section aria-label="Themes and Interface Customization" className="space-y-6 max-w-6xl pb-6">
      {/* Header + Live Studio Preview Banner */}
      <div className="p-5 sm:p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--sonara-accent)]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Live Theme &amp; Workspace Studio</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Customize SONARA
          </h1>
          <p className="text-xs sm:text-sm text-[var(--sonara-text-muted)] max-w-xl">
            Every change previews immediately across the interface and saves automatically.
          </p>
        </div>

        {/* Interactive Mini-Preview Card */}
        <div
          aria-label="Live theme preview card"
          className="p-3.5 border transition-all flex items-center gap-3.5 shrink-0 min-w-[270px]"
          style={{
            backgroundColor: activeTheme.bgColor,
            borderColor: `${activeTheme.accentColor}55`,
            borderRadius: `${activeTheme.cornerRadius}px`,
            fontFamily:
              FONT_OPTIONS.find((f) => f.id === activeTheme.fontFamily)?.stack || 'inherit',
          }}
        >
          <div
            className={`w-11 h-11 flex items-center justify-center shrink-0 ${
              preferences.artworkShape === 'circle'
                ? 'rounded-full'
                : preferences.artworkShape === 'square'
                  ? 'rounded-none'
                  : 'rounded-lg'
            }`}
            style={{
              backgroundColor: activeTheme.accentColor,
              color: getContrastTextForHex(activeTheme.accentColor),
            }}
          >
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-xs font-semibold truncate"
              style={{ color: activeTheme.mode === 'light' ? '#111317' : '#F4F5F7' }}
            >
              {activeTheme.name}
            </div>
            <div
              className="text-[11px] truncate"
              style={{ color: activeTheme.mode === 'light' ? '#5A606E' : '#9398A3' }}
            >
              {activeTheme.cornerRadius}px · {Math.round(activeTheme.glassOpacity * 100)}% glass
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span
                className={`text-[10px] font-mono-tabular px-1.5 py-0.5 rounded ${
                  contrast.ok
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                {contrast.ok ? `WCAG AA ${contrast.ratio}` : `Low Contrast ${contrast.ratio}`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Studio Toolbar: 3 Tabs + Quick Save / Reset / Share Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Customization sections"
          className="inline-flex p-1 rounded-xl bg-[var(--sonara-surface)] border border-[var(--sonara-border)] gap-1"
        >
          {(
            [
              { id: 'presets', label: 'Themes & Presets', icon: Layers },
              { id: 'appearance', label: 'Colors & Surfaces', icon: Palette },
              { id: 'layout', label: 'Layout & Player', icon: Layout },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                  selected
                    ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)] shadow-sm'
                    : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasUnsavedTweaks && (
            <button
              type="button"
              onClick={() => onSelectTheme(activeTheme.id)}
              className="px-3 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Tweaks</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSaveDrawerOpen((v) => !v)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--sonara-accent)]" />
            <span>Save as Preset</span>
          </button>

          <button
            type="button"
            onClick={handleCopyShareCode}
            className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
            <span>{copiedCode ? 'Code Copied' : 'Share Code'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Inline Preset Save Bar */}
      {saveDrawerOpen && (
        <form
          onSubmit={handleSaveTheme}
          className="p-4 sonara-radius border border-[var(--sonara-accent)]/50 bg-[var(--sonara-surface)] flex flex-wrap items-center gap-3"
        >
          <span className="text-xs font-medium">Save current look as a reusable preset:</span>
          <input
            type="text"
            value={newThemeName}
            onChange={(e) => setNewThemeName(e.target.value)}
            placeholder="e.g. Midnight Amber Studio"
            maxLength={60}
            autoFocus
            aria-label="New preset name"
            className="flex-1 min-w-[200px] px-3.5 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
          />
          <button
            type="submit"
            disabled={!newThemeName.trim()}
            className="px-4 py-2 rounded-lg text-xs font-medium disabled:opacity-40 whitespace-nowrap"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            Save Preset
          </button>
          <button
            type="button"
            onClick={() => setSaveDrawerOpen(false)}
            className="px-3 py-2 rounded-lg text-xs text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
          >
            Cancel
          </button>
        </form>
      )}

      {/* TAB 1: THEMES & PRESETS */}
      {activeTab === 'presets' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {themes.map((t) => {
              const isSelected = t.id === activeTheme.id;
              return (
                <div
                  key={t.id}
                  className={`group p-4 sonara-radius border transition-all flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)] shadow-sm'
                      : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:border-[var(--sonara-text-muted)]/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectTheme(t.id)}
                    aria-pressed={isSelected}
                    className="text-left space-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)] rounded-lg"
                  >
                    {/* Mini UI Wireframe Preview */}
                    <div
                      className="h-16 w-full p-2.5 border border-white/10 flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: t.bgColor,
                        borderRadius: `${Math.min(14, t.cornerRadius)}px`,
                      }}
                    >
                      <div
                        className="h-full flex-1 px-2.5 flex items-center gap-2 border border-white/10"
                        style={{
                          backgroundColor: t.surfaceColor,
                          borderRadius: `${Math.max(4, Math.min(10, t.cornerRadius - 2))}px`,
                        }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: t.accentColor }}
                        />
                        <div className="space-y-1 flex-1">
                          <div
                            className="h-1.5 w-3/4 rounded-full opacity-80"
                            style={{
                              backgroundColor: t.mode === 'light' ? '#111317' : '#F4F5F7',
                            }}
                          />
                          <div
                            className="h-1.5 w-1/2 rounded-full opacity-40"
                            style={{
                              backgroundColor: t.mode === 'light' ? '#111317' : '#F4F5F7',
                            }}
                          />
                        </div>
                      </div>
                      <span
                        className="px-2 py-1 text-[10px] font-semibold rounded"
                        style={{
                          backgroundColor: t.accentColor,
                          color: getContrastTextForHex(t.accentColor),
                        }}
                      >
                        {isSelected ? 'Active' : 'Apply'}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-semibold truncate">{t.name}</span>
                        {!t.isBuiltIn && (
                          <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)]">
                            Custom
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--sonara-text-muted)] capitalize mt-0.5">
                        {t.mode} · {t.cornerRadius}px radius · {t.fontFamily}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center justify-between pt-2.5 border-t border-[var(--sonara-border)]">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTheme(t.id);
                        setActiveTab('appearance');
                      }}
                      className="text-xs text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] flex items-center gap-1"
                    >
                      <Sliders className="w-3 h-3" />
                      <span>Customize</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicateTheme(t)}
                        aria-label={`Duplicate ${t.name} theme`}
                        title="Duplicate preset"
                        className="p-1.5 rounded-md hover:bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {!t.isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => onDeleteTheme(t.id)}
                          aria-label={`Delete ${t.name} theme`}
                          title="Delete custom preset"
                          className="p-1.5 rounded-md hover:bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Share & Import Code Box */}
          <form
            onSubmit={handleImportSubmit}
            className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Import or Export Theme Code</h2>
                <p className="text-xs text-[var(--sonara-text-muted)]">
                  Paste a shared <code className="font-mono-tabular">SONARA-THEME:</code> code or export your current setup.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportText(exportThemeCode(activeTheme))}
                className="text-xs text-[var(--sonara-accent)] hover:underline flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Fill Current Code</span>
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="SONARA-THEME:eyJ2Ijox..."
                aria-label="Import theme code"
                className="flex-1 px-3.5 py-2 text-xs font-mono-tabular rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              />
              <button
                type="submit"
                disabled={!importText.trim()}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface-elevated)] hover:opacity-90 disabled:opacity-40 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Apply Code</span>
              </button>
            </div>
            {importFeedback && (
              <p
                role="status"
                className={`text-xs ${importFeedback.ok ? 'text-emerald-400' : 'text-rose-400'}`}
              >
                {importFeedback.text}
              </p>
            )}
          </form>
        </div>
      )}

      {/* TAB 2: COLORS, SURFACES & TYPOGRAPHY */}
      {activeTab === 'appearance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Palette & Surfaces */}
          <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
            <h2 className="font-display text-lg font-semibold">Color Palette &amp; Surfaces</h2>

            {/* Base Chassis Mode */}
            <div role="radiogroup" aria-label="Color Mode">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)] mb-2">
                Chassis Mode
              </div>
              <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)]">
                {(
                  [
                    { id: 'dark', label: 'Dark Graphite' },
                    { id: 'amoled', label: 'AMOLED Black' },
                    { id: 'light', label: 'Light Chassis' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={activeTheme.mode === m.id}
                    onClick={() => handleModeChange(m.id)}
                    className={`py-2 px-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      activeTheme.mode === m.id
                        ? 'bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)]'
                        : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Accent Color Swatches */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--sonara-text-muted)]">Accent Highlight</span>
                <span className="font-mono-tabular uppercase">{activeTheme.accentColor}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {ACCENT_PRESETS.map((swatch) => {
                  const active =
                    activeTheme.accentColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => onUpdateActiveTheme({ accentColor: swatch.hex })}
                      aria-label={`Select accent color ${swatch.name}`}
                      aria-pressed={active}
                      title={swatch.name}
                      className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition-transform ${
                        active
                          ? 'border-[var(--sonara-text)] scale-110'
                          : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {active && (
                        <Check
                          className="w-3.5 h-3.5"
                          style={{ color: getContrastTextForHex(swatch.hex) }}
                        />
                      )}
                    </button>
                  );
                })}
                <label className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)] text-xs text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] cursor-pointer ml-auto">
                  <span>Custom</span>
                  <input
                    type="color"
                    value={activeTheme.accentColor}
                    onChange={(e) => onUpdateActiveTheme({ accentColor: e.target.value })}
                    aria-label="Custom accent color picker"
                    className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                  />
                </label>
              </div>
            </div>

            {/* Canvas & Panel Colors */}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] hover:border-[var(--sonara-text-muted)]/40 text-xs cursor-pointer">
                <div>
                  <div className="font-medium">Canvas Bg</div>
                  <div className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] uppercase">
                    {activeTheme.bgColor}
                  </div>
                </div>
                <input
                  type="color"
                  value={activeTheme.bgColor}
                  onChange={(e) => onUpdateActiveTheme({ bgColor: e.target.value })}
                  aria-label="Background color picker"
                  className="w-7 h-7 rounded-md cursor-pointer bg-transparent border-0"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] hover:border-[var(--sonara-text-muted)]/40 text-xs cursor-pointer">
                <div>
                  <div className="font-medium">Panel Surface</div>
                  <div className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] uppercase">
                    {activeTheme.surfaceColor}
                  </div>
                </div>
                <input
                  type="color"
                  value={activeTheme.surfaceColor}
                  onChange={(e) => onUpdateActiveTheme({ surfaceColor: e.target.value })}
                  aria-label="Surface color picker"
                  className="w-7 h-7 rounded-md cursor-pointer bg-transparent border-0"
                />
              </label>
            </div>

            {/* Accessible Range Sliders with Stepper Buttons */}
            <div className="space-y-4 pt-2 border-t border-[var(--sonara-border)]">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="glass-opacity" className="text-[var(--sonara-text-muted)]">
                    Frosted Glass Opacity
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease glass opacity"
                      onClick={() =>
                        onUpdateActiveTheme({
                          glassOpacity: Number(clampNum(activeTheme.glassOpacity - 0.04, 0.4, 1).toFixed(2)),
                        })
                      }
                      className="p-1 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-mono-tabular w-10 text-center">
                      {Math.round(activeTheme.glassOpacity * 100)}%
                    </span>
                    <button
                      type="button"
                      aria-label="Increase glass opacity"
                      onClick={() =>
                        onUpdateActiveTheme({
                          glassOpacity: Number(clampNum(activeTheme.glassOpacity + 0.04, 0.4, 1).toFixed(2)),
                        })
                      }
                      className="p-1 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <input
                  id="glass-opacity"
                  type="range"
                  min={0.4}
                  max={1}
                  step={0.02}
                  value={activeTheme.glassOpacity}
                  onChange={(e) => onUpdateActiveTheme({ glassOpacity: Number(e.target.value) })}
                  className="sonara-range w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="blur-intensity" className="text-[var(--sonara-text-muted)]">
                    Backdrop Blur
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease backdrop blur"
                      onClick={() =>
                        onUpdateActiveTheme({
                          blurIntensity: clampNum(activeTheme.blurIntensity - 2, 0, 32),
                        })
                      }
                      className="p-1 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-mono-tabular w-10 text-center">
                      {activeTheme.blurIntensity}px
                    </span>
                    <button
                      type="button"
                      aria-label="Increase backdrop blur"
                      onClick={() =>
                        onUpdateActiveTheme({
                          blurIntensity: clampNum(activeTheme.blurIntensity + 2, 0, 32),
                        })
                      }
                      className="p-1 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <input
                  id="blur-intensity"
                  type="range"
                  min={0}
                  max={32}
                  step={2}
                  value={activeTheme.blurIntensity}
                  onChange={(e) => onUpdateActiveTheme({ blurIntensity: Number(e.target.value) })}
                  className="sonara-range w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="corner-radius" className="text-[var(--sonara-text-muted)]">
                    Corner Radius
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease corner radius"
                      onClick={() =>
                        onUpdateActiveTheme({
                          cornerRadius: clampNum(activeTheme.cornerRadius - 2, 0, 26),
                        })
                      }
                      className="p-1 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-mono-tabular w-10 text-center">
                      {activeTheme.cornerRadius}px
                    </span>
                    <button
                      type="button"
                      aria-label="Increase corner radius"
                      onClick={() =>
                        onUpdateActiveTheme({
                          cornerRadius: clampNum(activeTheme.cornerRadius + 2, 0, 26),
                        })
                      }
                      className="p-1 rounded bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <input
                  id="corner-radius"
                  type="range"
                  min={0}
                  max={26}
                  step={2}
                  value={activeTheme.cornerRadius}
                  onChange={(e) => onUpdateActiveTheme({ cornerRadius: Number(e.target.value) })}
                  className="sonara-range w-full"
                />
              </div>
            </div>
          </div>

          {/* Typography & Card Geometry Visual Cards */}
          <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
            <h2 className="font-display text-lg font-semibold">Typography &amp; Card Geometry</h2>

            <div role="radiogroup" aria-label="App Typography" className="space-y-2.5">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                App Typeface
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {FONT_OPTIONS.map((font) => {
                  const selected = activeTheme.fontFamily === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdateActiveTheme({ fontFamily: font.id })}
                      style={{ fontFamily: font.stack }}
                      className={`p-3.5 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                          : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:border-[var(--sonara-text-muted)]/40'
                      }`}
                    >
                      <div className="text-sm font-semibold">{font.label}</div>
                      <div className="text-xs text-[var(--sonara-text-muted)] mt-0.5">
                        {font.sample}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div role="radiogroup" aria-label="Card Geometry" className="space-y-2.5">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Card Corner Preset
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {CARD_GEOMETRY_OPTIONS.map((geom) => {
                  const selected = activeTheme.cardShape === geom.id;
                  return (
                    <button
                      key={geom.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() =>
                        onUpdateActiveTheme({ cardShape: geom.id, cornerRadius: geom.radius })
                      }
                      className={`p-3 rounded-xl border text-left transition-colors space-y-2 ${
                        selected
                          ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                          : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:border-[var(--sonara-text-muted)]/40'
                      }`}
                    >
                      <div
                        className="w-8 h-5 border border-[var(--sonara-accent)] bg-[var(--sonara-accent)]/15"
                        style={{ borderRadius: `${geom.radius}px` }}
                      />
                      <div>
                        <div className="text-xs font-semibold">{geom.label}</div>
                        <div className="text-[11px] text-[var(--sonara-text-muted)]">
                          {geom.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LAYOUT, PLAYER & WIDGETS */}
      {activeTab === 'layout' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Workspace & Artwork Geometry */}
          <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
            <h2 className="font-display text-lg font-semibold">Workspace &amp; Artwork</h2>

            {/* Sidebar Position */}
            <div role="radiogroup" aria-label="Sidebar Position" className="space-y-2">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Navigation Sidebar
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {SIDEBAR_OPTIONS.map((opt) => {
                  const selected = preferences.sidebarPosition === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdatePreferences({ sidebarPosition: opt.id })}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                          : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:border-[var(--sonara-text-muted)]/40'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-[var(--sonara-text-muted)] mt-0.5">
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mini-Player Dock */}
            <div role="radiogroup" aria-label="Mini-Player Dock" className="space-y-2">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Mini-Player Bar Style
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {DOCK_OPTIONS.map((opt) => {
                  const selected = preferences.miniPlayerPosition === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdatePreferences({ miniPlayerPosition: opt.id })}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                          : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:border-[var(--sonara-text-muted)]/40'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-[var(--sonara-text-muted)] mt-0.5">
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Album Artwork Shape */}
            <div role="radiogroup" aria-label="Album Artwork Shape" className="space-y-2">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Album Artwork Frame
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {ARTWORK_OPTIONS.map((opt) => {
                  const selected = preferences.artworkShape === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdatePreferences({ artworkShape: opt.id })}
                      className={`p-3 rounded-xl border text-left transition-colors flex flex-col items-start gap-2 ${
                        selected
                          ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                          : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:border-[var(--sonara-text-muted)]/40'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 bg-[var(--sonara-accent)]/25 border border-[var(--sonara-accent)] ${opt.radiusClass}`}
                      />
                      <span className="text-xs font-semibold">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Spacing & Density */}
            <div role="radiogroup" aria-label="Spacing and Density" className="space-y-2">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Spacing &amp; Density
              </div>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)]">
                {(
                  [
                    { id: 'comfortable', label: 'Spacious Editorial' },
                    { id: 'compact', label: 'Compact Studio' },
                  ] as { id: LayoutDensity; label: string }[]
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={preferences.density === d.id}
                    onClick={() => onUpdatePreferences({ density: d.id })}
                    className={`py-2 text-xs font-medium rounded-lg transition-colors ${
                      preferences.density === d.id
                        ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                        : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Player Modes & Home Widget Switches */}
          <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Player Mode &amp; Widgets</h2>
              {onOpenFullScreenPlayer && (
                <button
                  type="button"
                  onClick={onOpenFullScreenPlayer}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)] flex items-center gap-1.5"
                >
                  <Expand className="w-3.5 h-3.5" />
                  <span>Open Full-Screen</span>
                </button>
              )}
            </div>

            {/* Visual Player Layout Grid */}
            <div role="radiogroup" aria-label="Player Layout Mode" className="space-y-2">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Now Playing Deck Style
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {PLAYER_LAYOUT_OPTIONS.map((mode) => {
                  const selected = preferences.playerLayout === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdatePreferences({ playerLayout: mode.id })}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                          : 'border-[var(--sonara-border)] bg-[var(--sonara-bg)]/70 hover:border-[var(--sonara-text-muted)]/40'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{mode.label}</div>
                      <div className="text-[11px] text-[var(--sonara-text-muted)] truncate mt-0.5">
                        {mode.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Effects & Home Widgets Switches */}
            <div className="space-y-3 pt-4 border-t border-[var(--sonara-border)]">
              <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
                Motion &amp; Home Sections
              </div>
              {(
                [
                  {
                    key: 'animationsEnabled',
                    label: 'Smooth page, player & lyric animations',
                    checked: preferences.animationsEnabled,
                    toggle: () =>
                      onUpdatePreferences({ animationsEnabled: !preferences.animationsEnabled }),
                  },
                  {
                    key: 'dynamicArtworkBg',
                    label: 'Dynamic album-art ambient gradients',
                    checked: preferences.dynamicArtworkBg,
                    toggle: () =>
                      onUpdatePreferences({ dynamicArtworkBg: !preferences.dynamicArtworkBg }),
                  },
                  {
                    key: 'blurredArtwork',
                    label: 'Blurred artwork backdrop in Live Lyrics',
                    checked: preferences.blurredArtwork,
                    toggle: () =>
                      onUpdatePreferences({ blurredArtwork: !preferences.blurredArtwork }),
                  },
                  {
                    key: 'showDailyMix',
                    label: 'Show Curated Playlists grid on Home',
                    checked: preferences.widgets.showDailyMix,
                    toggle: () =>
                      onUpdatePreferences({
                        widgets: {
                          ...preferences.widgets,
                          showDailyMix: !preferences.widgets.showDailyMix,
                        },
                      }),
                  },
                  {
                    key: 'showRecentRail',
                    label: 'Show Curated Rotation tracklist on Home',
                    checked: preferences.widgets.showRecentRail,
                    toggle: () =>
                      onUpdatePreferences({
                        widgets: {
                          ...preferences.widgets,
                          showRecentRail: !preferences.widgets.showRecentRail,
                        },
                      }),
                  },
                  {
                    key: 'showLyricsPreview',
                    label: 'Show live lyric snippet on Home spotlight',
                    checked: preferences.widgets.showLyricsPreview,
                    toggle: () =>
                      onUpdatePreferences({
                        widgets: {
                          ...preferences.widgets,
                          showLyricsPreview: !preferences.widgets.showLyricsPreview,
                        },
                      }),
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.key}
                  onClick={item.toggle}
                  className="flex items-center justify-between gap-3 py-1 cursor-pointer group"
                >
                  <span className="text-xs text-[var(--sonara-text)] group-hover:opacity-90">
                    {item.label}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    aria-label={item.label}
                    onClick={(e) => {
                      e.stopPropagation();
                      item.toggle();
                    }}
                    className={`w-10 h-5 rounded-full transition-colors shrink-0 ${
                      item.checked
                        ? 'bg-[var(--sonara-accent)]'
                        : 'bg-[var(--sonara-bg)] border border-[var(--sonara-border)]'
                    }`}
                  >
                    <span
                      className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                        item.checked ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}