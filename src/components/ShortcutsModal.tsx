import { Keyboard, X } from 'lucide-react';
import type { ShortcutMap } from '../types/music';

interface ShortcutsModalProps {
  open: boolean;
  shortcuts: ShortcutMap;
  onUpdateShortcuts: (next: ShortcutMap) => void;
  onClose: () => void;
}

const SHORTCUT_FIELDS: { key: keyof ShortcutMap; label: string }[] = [
  { key: 'playPause', label: 'Play / Pause' },
  { key: 'nextTrack', label: 'Next Track' },
  { key: 'prevTrack', label: 'Previous Track' },
  { key: 'toggleMute', label: 'Mute / Unmute' },
  { key: 'toggleQueue', label: 'Open / Close Queue' },
  { key: 'toggleFullscreen', label: 'Expand / Minimize Player' },
  { key: 'openLyrics', label: 'Jump to Live Lyrics' },
];

export function ShortcutsModal({
  open,
  shortcuts,
  onUpdateShortcuts,
  onClose,
}: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="w-full max-w-md rounded-2xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text)] overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--sonara-border)]">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[var(--sonara-accent)]" />
            <h2 className="font-display text-base font-semibold">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="p-1.5 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <p className="text-xs text-[var(--sonara-text-muted)]">
            Click any key box and press a single key to customize your shortcut.
          </p>
          <div className="divide-y divide-[var(--sonara-border)]">
            {SHORTCUT_FIELDS.map((field) => (
              <div key={field.key} className="flex items-center justify-between py-2.5">
                <span className="text-xs font-medium">{field.label}</span>
                <input
                  type="text"
                  readOnly
                  value={shortcuts[field.key]}
                  aria-label={`Shortcut key for ${field.label}`}
                  onKeyDown={(e) => {
                    e.preventDefault();
                    const keyLabel = e.code === 'Space' ? 'Space' : e.key.toLowerCase();
                    if (keyLabel.length === 1 || keyLabel === 'Space') {
                      onUpdateShortcuts({ ...shortcuts, [field.key]: keyLabel });
                    }
                  }}
                  className="w-20 text-center py-1 px-2 text-xs font-mono-tabular rounded-md border border-[var(--sonara-border)] bg-[var(--sonara-bg)] text-[var(--sonara-text)] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--sonara-accent)]"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
