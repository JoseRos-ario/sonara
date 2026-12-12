import { useState } from 'react';
import { Check, Copy, Download, Plus, Share2, Trash2, Upload } from 'lucide-react';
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
import { exportThemeCode, importThemeCode } from '../utils/musicLogic';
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

const ACCENT_PRESETS = [
  { name: 'Signal Orange', hex: '#FF4D00' },
  { name: 'Studio Emerald', hex: '#1DB954' },
  { name: 'Cobalt Blue', hex: '#3B82F6' },
  { name: 'Crimson Rose', hex: '#E11D48' },
  { name: 'Vacuum Amber', hex: '#F59E0B' },
  { name: 'Titanium Silver', hex: '#D4D4D8' },
];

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
  const [newThemeName, setNewThemeName] = useState('');
  const [importText, setImportText] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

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
  };

  const handleCopyShareCode = async () => {
    const code = exportThemeCode(activeTheme);
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      setImportText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    }
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = importThemeCode(importText, BUILTIN_THEMES[0]);
    if (!parsed) {
      setImportFeedback('Invalid SONARA theme code. Codes start with SONARA-THEME:.');
      return;
    }
    onImportTheme(parsed);
    setImportText('');
    setImportFeedback(`Imported "${parsed.name}" and applied live.`);
    window.setTimeout(() => setImportFeedback(null), 3000);
  };

  return (
    <section aria-label="Themes and Interface Customization" className="space-y-8 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">
            Themes & Customization Studio
          </h1>
          <p className="text-sm text-[var(--sonara-text-muted)] mt-1">
            Every adjustment previews live across SONARA and syncs to your profile.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyShareCode}
          className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] hover:bg-[var(--sonara-surface-elevated)] flex items-center gap-2 whitespace-nowrap"
        >
          {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
          <span>{copiedCode ? 'Theme Code Copied' : 'Share Active Theme'}</span>
        </button>
      </div>

      {/* Saved & Built-in Theme Presets */}
      <div className="space-y-3">
        <div className="text-xs font-medium text-[var(--sonara-text-muted)]">Theme Library</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {themes.map((t) => {
            const isSelected = t.id === activeTheme.id;
            return (
              <div
                key={t.id}
                className={`p-3.5 sonara-radius border transition-colors flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'border-[var(--sonara-accent)] bg-[var(--sonara-surface-elevated)]'
                    : 'border-[var(--sonara-border)] bg-[var(--sonara-surface)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTheme(t.id)}
                  className="text-left space-y-2.5 focus-visible:outline-none"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-5 h-5 rounded-md border border-white/15"
                      style={{ backgroundColor: t.bgColor }}
                    />
                    <span
                      className="w-5 h-5 rounded-md border border-white/15"
                      style={{ backgroundColor: t.surfaceColor }}
                    />
                    <span
                      className="w-5 h-5 rounded-md border border-white/15"
                      style={{ backgroundColor: t.accentColor }}
                    />
                  </div>
                  <div>
                    <div className="text-sm font-semibold truncate">{t.name}</div>
                    <div className="text-[11px] text-[var(--sonara-text-muted)] capitalize">
                      {t.mode} · {t.cornerRadius}px radius
                    </div>
                  </div>
                </button>

                <div className="flex items-center justify-end gap-1 pt-2 border-t border-[var(--sonara-border)]">
                  <button
                    type="button"
                    onClick={() => onDuplicateTheme(t)}
                    aria-label={`Duplicate ${t.name} theme`}
                    title="Duplicate theme"
                    className="p-1.5 rounded hover:bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {!t.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => onDeleteTheme(t.id)}
                      aria-label={`Delete ${t.name} theme`}
                      title="Delete custom theme"
                      className="p-1.5 rounded hover:bg-[var(--sonara-bg)] text-[var(--sonara-text-muted)] hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Editor Grid: Appearance + Layout & Artwork */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Appearance Column */}
        <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
          <h2 className="font-display text-lg font-semibold">Appearance & Surfaces</h2>

          {/* Base Mode */}
          <div>
            <div className="text-xs text-[var(--sonara-text-muted)] mb-2">Color Mode</div>
            <div className="grid grid-cols-3 gap-2 p-1 rounded-lg bg-[var(--sonara-bg)]">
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
                  onClick={() => handleModeChange(m.id)}
                  className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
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

          {/* Accent Color */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--sonara-text-muted)]">Accent Color</span>
              <span className="font-mono-tabular">{activeTheme.accentColor}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {ACCENT_PRESETS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => onUpdateActiveTheme({ accentColor: swatch.hex })}
                  aria-label={`Select accent color ${swatch.name}`}
                  title={swatch.name}
                  className={`w-7 h-7 rounded-full border-2 transition-transform ${
                    activeTheme.accentColor.toLowerCase() === swatch.hex.toLowerCase()
                      ? 'border-[var(--sonara-text)] scale-110'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              ))}
              <label className="flex items-center gap-1.5 text-xs text-[var(--sonara-text-muted)] cursor-pointer ml-1">
                <span>Custom</span>
                <input
                  type="color"
                  value={activeTheme.accentColor}
                  onChange={(e) => onUpdateActiveTheme({ accentColor: e.target.value })}
                  aria-label="Custom accent color picker"
                  className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                />
              </label>
            </div>
          </div>

          {/* Custom Background & Surface Pickers */}
          <div className="grid grid-cols-2 gap-4">
            <label className="flex items-center justify-between p-3 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)] text-xs cursor-pointer">
              <span>Canvas Bg</span>
              <input
                type="color"
                value={activeTheme.bgColor}
                onChange={(e) => onUpdateActiveTheme({ bgColor: e.target.value })}
                aria-label="Background color picker"
                className="w-6 h-6 rounded cursor-pointer bg-transparent"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-lg bg-[var(--sonara-bg)] border border-[var(--sonara-border)] text-xs cursor-pointer">
              <span>Panel Surface</span>
              <input
                type="color"
                value={activeTheme.surfaceColor}
                onChange={(e) => onUpdateActiveTheme({ surfaceColor: e.target.value })}
                aria-label="Surface color picker"
                className="w-6 h-6 rounded cursor-pointer bg-transparent"
              />
            </label>
          </div>

          {/* Glass Opacity, Blur Intensity, Corner Radius */}
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="glass-opacity" className="text-[var(--sonara-text-muted)]">
                  Frosted Glass Opacity
                </label>
                <span className="font-mono-tabular">
                  {Math.round(activeTheme.glassOpacity * 100)}%
                </span>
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
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="blur-intensity" className="text-[var(--sonara-text-muted)]">
                  Backdrop Blur Intensity
                </label>
                <span className="font-mono-tabular">{activeTheme.blurIntensity}px</span>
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
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="corner-radius" className="text-[var(--sonara-text-muted)]">
                  Corner Radius
                </label>
                <span className="font-mono-tabular">{activeTheme.cornerRadius}px</span>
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

          {/* Typography & Card Shape */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="app-font-select" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
                App Typography
              </label>
              <select
                id="app-font-select"
                value={activeTheme.fontFamily}
                onChange={(e) => onUpdateActiveTheme({ fontFamily: e.target.value as FontChoice })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              >
                <option value="jakarta">Plus Jakarta Sans</option>
                <option value="outfit">Outfit Geometric</option>
                <option value="fraunces">Fraunces Editorial</option>
                <option value="mono">JetBrains Mono</option>
              </select>
            </div>

            <div>
              <label htmlFor="card-shape-select" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
                Card Geometry
              </label>
              <select
                id="card-shape-select"
                value={activeTheme.cardShape}
                onChange={(e) => {
                  const cardShape = e.target.value as CardShape;
                  const cornerRadius = cardShape === 'sharp' ? 6 : cardShape === 'soft' ? 22 : 14;
                  onUpdateActiveTheme({ cardShape, cornerRadius });
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              >
                <option value="sharp">Sharp Hardware (6px)</option>
                <option value="balanced">Balanced Modern (14px)</option>
                <option value="soft">Soft Organic (22px)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Interface, Player & Artwork Column */}
        <div className="p-6 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-6">
          <h2 className="font-display text-lg font-semibold">Interface, Player & Artwork</h2>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="sidebar-pos-select" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
                Sidebar Position
              </label>
              <select
                id="sidebar-pos-select"
                value={preferences.sidebarPosition}
                onChange={(e) =>
                  onUpdatePreferences({ sidebarPosition: e.target.value as SidebarPosition })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              >
                <option value="left">Left Sidebar</option>
                <option value="right">Right Sidebar</option>
                <option value="compact">Compact Icon Rail</option>
              </select>
            </div>

            <div>
              <label htmlFor="mini-player-pos" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
                Mini-Player Dock
              </label>
              <select
                id="mini-player-pos"
                value={preferences.miniPlayerPosition}
                onChange={(e) =>
                  onUpdatePreferences({ miniPlayerPosition: e.target.value as MiniPlayerPosition })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              >
                <option value="bottom">Full-Width Bottom Bar</option>
                <option value="floating">Floating Glass Dock</option>
              </select>
            </div>

            <div>
              <label htmlFor="artwork-shape-select" className="block text-xs text-[var(--sonara-text-muted)] mb-1.5">
                Album Artwork Shape
              </label>
              <select
                id="artwork-shape-select"
                value={preferences.artworkShape}
                onChange={(e) =>
                  onUpdatePreferences({ artworkShape: e.target.value as ArtworkShape })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              >
                <option value="rounded">Rounded Sleeve</option>
                <option value="square">Sharp Square</option>
                <option value="circle">Circular Disc</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="player-layout-select" className="block text-xs text-[var(--sonara-text-muted)]">
                  Player Layout Mode
                </label>
                {onOpenFullScreenPlayer && (
                  <button
                    type="button"
                    onClick={onOpenFullScreenPlayer}
                    className="text-[11px] font-medium text-[var(--sonara-accent)] hover:underline"
                  >
                    Open Full-Screen
                  </button>
                )}
              </div>
              <select
                id="player-layout-select"
                value={preferences.playerLayout}
                onChange={(e) =>
                  onUpdatePreferences({ playerLayout: e.target.value as PlayerLayoutMode })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
              >
                <option value="large">Large Album Artwork</option>
                <option value="vinyl">Spinning Vinyl Record</option>
                <option value="waveform">Waveform Scrubber</option>
                <option value="minimalist">Minimalist Grid</option>
                <option value="neon">Studio Neon</option>
                <option value="text">Minimal Text</option>
              </select>
            </div>
          </div>

          {/* Layout Density */}
          <div>
            <div className="text-xs text-[var(--sonara-text-muted)] mb-2">Spacing & Density</div>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[var(--sonara-bg)]">
              {(
                [
                  { id: 'comfortable', label: 'Spacious Editorial' },
                  { id: 'compact', label: 'Compact Studio' },
                ] as { id: LayoutDensity; label: string }[]
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ density: d.id })}
                  className={`py-2 text-xs font-medium rounded-md transition-colors ${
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

          {/* Visual & Home Widget Toggles */}
          <div className="space-y-3 pt-2 border-t border-[var(--sonara-border)]">
            <div className="text-xs font-medium text-[var(--sonara-text-muted)]">
              Effects & Home Widgets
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
                  label: 'Show Curated Collections grid on Home',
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
                  label: 'Show Recently Played rail on Home',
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
              <div key={item.key} className="flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--sonara-text)]">{item.label}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  aria-label={item.label}
                  onClick={item.toggle}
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

      {/* Save New Theme & Import/Export Shareable Code */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveTheme}
          className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3"
        >
          <div className="text-sm font-semibold">Save Current Look as Custom Theme</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newThemeName}
              onChange={(e) => setNewThemeName(e.target.value)}
              placeholder="e.g. Tokyo Midnight Orange"
              maxLength={60}
              aria-label="New theme name"
              className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
            <button
              type="submit"
              disabled={!newThemeName.trim()}
              className="px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              style={{
                backgroundColor: 'var(--sonara-accent)',
                color: 'var(--sonara-accent-contrast)',
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Theme</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleImportSubmit}
          className="p-5 sonara-radius border border-[var(--sonara-border)] bg-[var(--sonara-surface)] space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Import Shared Theme Code</span>
            <button
              type="button"
              onClick={() => setImportText(exportThemeCode(activeTheme))}
              className="text-xs text-[var(--sonara-accent)] hover:underline flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              <span>Generate Current Code</span>
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste SONARA-THEME:... code"
              aria-label="Import theme code"
              className="flex-1 px-3.5 py-2 text-xs font-mono-tabular rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
            />
            <button
              type="submit"
              disabled={!importText.trim()}
              className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface-elevated)] hover:opacity-90 disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
          </div>
          {importFeedback && (
            <p className="text-xs text-[var(--sonara-text-muted)]">{importFeedback}</p>
          )}
        </form>
      </div>
    </section>
  );
}
