import { FolderPlus, Heart, ListPlus, MicVocal, Play, SkipForward } from 'lucide-react';
import type { Playlist, Track } from '../types/music';

interface ContextMenuProps {
  x: number;
  y: number;
  track: Track;
  liked: boolean;
  customPlaylists?: Playlist[];
  onPlayNow: () => void;
  onPlayNext: () => void;
  onAddToQueue: () => void;
  onAddToPlaylist?: (playlistId: string) => void;
  onToggleLike: () => void;
  onOpenLyrics: () => void;
  onClose: () => void;
}

export function ContextMenu({
  x,
  y,
  track,
  liked,
  customPlaylists = [],
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onAddToPlaylist,
  onToggleLike,
  onOpenLyrics,
  onClose,
}: ContextMenuProps) {
  const safeX = Math.min(x, window.innerWidth - 230);
  const safeY = Math.min(y, window.innerHeight - (250 + customPlaylists.length * 34));

  return (
    <div className="fixed inset-0 z-50" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div
        role="menu"
        aria-label={`Actions for ${track.title}`}
        style={{ left: safeX, top: Math.max(16, safeY) }}
        onClick={(e) => e.stopPropagation()}
        className="fixed w-56 p-1.5 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-surface)] shadow-2xl text-xs"
      >
        <div className="px-2.5 py-1.5 border-b border-[var(--sonara-border)] mb-1">
          <div className="font-semibold truncate">{track.title}</div>
          <div className="text-[11px] text-[var(--sonara-text-muted)] truncate">{track.artist}</div>
        </div>

        <button
          type="button"
          role="menuitem"
          onClick={() => { onPlayNow(); onClose(); }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Play Now</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => { onPlayNext(); onClose(); }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left"
        >
          <SkipForward className="w-3.5 h-3.5" />
          <span>Play Next</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => { onAddToQueue(); onClose(); }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left"
        >
          <ListPlus className="w-3.5 h-3.5" />
          <span>Add to Queue</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => { onToggleLike(); onClose(); }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left"
        >
          <Heart className="w-3.5 h-3.5" fill={liked ? 'currentColor' : 'none'} />
          <span>{liked ? 'Remove from Liked' : 'Save to Liked Songs'}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => { onOpenLyrics(); onClose(); }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left"
        >
          <MicVocal className="w-3.5 h-3.5" />
          <span>View Live Lyrics</span>
        </button>

        {customPlaylists.length > 0 && onAddToPlaylist && (
          <div className="mt-1 pt-1 border-t border-[var(--sonara-border)]">
            <div className="px-2.5 py-1 text-[10px] font-medium text-[var(--sonara-text-muted)]">
              Add to Playlist
            </div>
            {customPlaylists.slice(0, 4).map((pl) => (
              <button
                key={pl.id}
                type="button"
                role="menuitem"
                onClick={() => { onAddToPlaylist(pl.id); onClose(); }}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left truncate"
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0 text-[var(--sonara-accent)]" />
                <span className="truncate">{pl.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
