import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Info,
  ListMusic,
  Play,
  Plus,
  Save,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { HistoryEntry, Track } from '../types/music';
import { formatDuration } from '../utils/musicLogic';
import { ArtworkImage } from './ArtworkImage';

interface QueueDrawerProps {
  open: boolean;
  onClose: () => void;
  currentTrack: Track;
  queue: Track[];
  allTracks: Track[];
  history: HistoryEntry[];
  sessionMinutes: number;
  tracksPlayedCount: number;
  onPlayTrack: (track: Track) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onRemoveFromQueue: (idx: number) => void;
  onAddToQueue: (track: Track) => void;
  onReshuffleQueue: () => void;
  onClearQueue: () => void;
  onSaveQueueAsPlaylist: (name: string) => void;
}

export function QueueDrawer({
  open,
  onClose,
  currentTrack,
  queue,
  allTracks,
  history,
  sessionMinutes,
  tracksPlayedCount,
  onPlayTrack,
  onReorderQueue,
  onRemoveFromQueue,
  onAddToQueue,
  onReshuffleQueue,
  onClearQueue,
  onSaveQueueAsPlaylist,
}: QueueDrawerProps) {
  const [tab, setTab] = useState<'queue' | 'history' | 'info'>('queue');
  const [playlistName, setPlaylistName] = useState('');
  const [saveConfirm, setSaveConfirm] = useState(false);

  if (!open) return null;

  const trackMap = new Map(allTracks.map((t) => [t.id, t]));
  const suggestions = allTracks.filter(
    (t) => t.id !== currentTrack.id && !queue.some((q) => q.id === t.id),
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = playlistName.trim() || `Queue Session (${new Date().toLocaleDateString()})`;
    onSaveQueueAsPlaylist(cleaned);
    setPlaylistName('');
    setSaveConfirm(true);
    window.setTimeout(() => setSaveConfirm(false), 2400);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close queue drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/55 backdrop-blur-xs"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Playback queue and listening session"
        className="relative z-10 w-full max-w-md h-full bg-[var(--sonara-surface)] border-l border-[var(--sonara-border)] flex flex-col shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 h-16 border-b border-[var(--sonara-border)] shrink-0">
          <h2 className="font-display text-lg font-semibold">Playback Queue</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue drawer"
            className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-2 border-b border-[var(--sonara-border)] shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--sonara-bg)]">
            {[
              { id: 'queue' as const, label: `Up Next (${queue.length})`, icon: ListMusic },
              { id: 'history' as const, label: 'History', icon: Clock },
              { id: 'info' as const, label: 'Session', icon: Info },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    tab === item.id
                      ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                      : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {tab === 'queue' && (
            <>
              <div>
                <div className="text-xs font-medium text-[var(--sonara-text-muted)] mb-2">
                  Now Playing
                </div>
                <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--sonara-surface-elevated)] border border-[var(--sonara-border)]">
                  <ArtworkImage
                    src={currentTrack.artworkUrl}
                    alt={currentTrack.title}
                    accentHex={currentTrack.accentHex}
                    className="w-11 h-11 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{currentTrack.title}</div>
                    <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                      {currentTrack.artist} · {formatDuration(currentTrack.durationSec)}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span className="text-xs font-medium text-[var(--sonara-text-muted)]">
                    Next in Queue
                  </span>
                  {queue.length > 0 && (
                    <div className="flex items-center gap-3">
                      {queue.length > 1 && (
                        <button
                          type="button"
                          onClick={onReshuffleQueue}
                          aria-label="Reshuffle upcoming queue"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--sonara-accent)] hover:opacity-80 transition-opacity"
                        >
                          <Shuffle className="w-3 h-3" />
                          <span>Reshuffle</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onClearQueue}
                        className="text-xs text-[var(--sonara-text-muted)] hover:text-rose-400 transition-colors"
                      >
                        Clear queue
                      </button>
                    </div>
                  )}
                </div>

                {queue.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-[var(--sonara-border)] text-xs text-[var(--sonara-text-muted)]">
                    Your queue is empty. Add tracks below or from any album or playlist.
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {queue.map((item, idx) => (
                      <li
                        key={`${item.id}-${idx}`}
                        className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)] transition-colors group"
                      >
                        <button
                          type="button"
                          onClick={() => onPlayTrack(item)}
                          aria-label={`Play ${item.title} now`}
                          className="relative shrink-0"
                        >
                          <ArtworkImage
                            src={item.artworkUrl}
                            alt={item.title}
                            accentHex={item.accentHex}
                            className="w-10 h-10"
                          />
                          <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 rounded-md flex items-center justify-center">
                            <Play className="w-3.5 h-3.5 text-white" fill="currentColor" />
                          </span>
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{item.title}</div>
                          <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                            {item.artist}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onReorderQueue(idx, idx - 1)}
                            aria-label={`Move ${item.title} up in queue`}
                            className="p-1.5 rounded text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queue.length - 1}
                            onClick={() => onReorderQueue(idx, idx + 1)}
                            aria-label={`Move ${item.title} down in queue`}
                            className="p-1.5 rounded text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveFromQueue(idx)}
                            aria-label={`Remove ${item.title} from queue`}
                            className="p-1.5 rounded text-[var(--sonara-text-muted)] hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Save Queue as Playlist */}
              <form
                onSubmit={handleSave}
                className="p-4 rounded-xl border border-[var(--sonara-border)] bg-[var(--sonara-bg)] space-y-2.5"
              >
                <label htmlFor="save-queue-input" className="block text-xs font-medium">
                  Save Queue as Collection
                </label>
                <div className="flex gap-2">
                  <input
                    id="save-queue-input"
                    type="text"
                    value={playlistName}
                    onChange={(e) => setPlaylistName(e.target.value)}
                    placeholder="Late Night Queue..."
                    maxLength={80}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text)] focus:outline-none focus:ring-2 focus:ring-[var(--sonara-accent)]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    style={{
                      backgroundColor: 'var(--sonara-accent)',
                      color: 'var(--sonara-accent-contrast)',
                    }}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
                {saveConfirm && (
                  <p className="text-xs text-emerald-400">Saved to your Playlists & Library.</p>
                )}
              </form>

              {/* Quick Add to Queue */}
              {suggestions.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-[var(--sonara-text-muted)] mb-2">
                    Quick Add to Queue
                  </div>
                  <div className="space-y-1.5">
                    {suggestions.slice(0, 4).map((trk) => (
                      <div
                        key={trk.id}
                        className="flex items-center justify-between gap-3 p-2 rounded-lg hover:bg-[var(--sonara-surface-elevated)]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ArtworkImage
                            src={trk.artworkUrl}
                            alt={trk.title}
                            accentHex={trk.accentHex}
                            className="w-9 h-9 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{trk.title}</div>
                            <div className="text-[11px] text-[var(--sonara-text-muted)] truncate">
                              {trk.artist}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddToQueue(trk)}
                          aria-label={`Add ${trk.title} to queue`}
                          className="p-1.5 rounded-lg border border-[var(--sonara-border)] hover:bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'history' && (
            <div className="space-y-2">
              {history.length === 0 ? (
                <p className="text-xs text-[var(--sonara-text-muted)] text-center py-8">
                  Tracks you play during this session will appear here.
                </p>
              ) : (
                history.map((entry, idx) => {
                  const trk = trackMap.get(entry.trackId);
                  if (!trk) return null;
                  return (
                    <button
                      key={`${entry.trackId}-${idx}`}
                      type="button"
                      onClick={() => onPlayTrack(trk)}
                      className="w-full flex items-center justify-between gap-3 p-2.5 rounded-lg hover:bg-[var(--sonara-surface-elevated)] text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <ArtworkImage
                          src={trk.artworkUrl}
                          alt={trk.title}
                          accentHex={trk.accentHex}
                          className="w-10 h-10 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{trk.title}</div>
                          <div className="text-xs text-[var(--sonara-text-muted)] truncate">
                            {trk.artist}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-[var(--sonara-text-muted)] shrink-0">
                        {entry.playedAt}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {tab === 'info' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-4 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)]">
                  <div className="text-xs text-[var(--sonara-text-muted)]">Tracks Played</div>
                  <div className="font-mono-tabular text-2xl font-semibold mt-1">
                    {tracksPlayedCount}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)]">
                  <div className="text-xs text-[var(--sonara-text-muted)]">Session Time</div>
                  <div className="font-mono-tabular text-2xl font-semibold mt-1">
                    {sessionMinutes.toFixed(1)}m
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--sonara-bg)] border border-[var(--sonara-border)] space-y-3 text-xs">
                <div className="font-semibold text-sm">Current Track Details</div>
                <dl className="grid grid-cols-2 gap-y-2.5">
                  <dt className="text-[var(--sonara-text-muted)]">Album</dt>
                  <dd className="text-right font-medium truncate">{currentTrack.album}</dd>
                  <dt className="text-[var(--sonara-text-muted)]">Release Year</dt>
                  <dd className="text-right font-mono-tabular">{currentTrack.year}</dd>
                  <dt className="text-[var(--sonara-text-muted)]">Genre</dt>
                  <dd className="text-right">{currentTrack.genre}</dd>
                  <dt className="text-[var(--sonara-text-muted)]">Mood</dt>
                  <dd className="text-right">{currentTrack.mood}</dd>
                  <dt className="text-[var(--sonara-text-muted)]">Tempo</dt>
                  <dd className="text-right font-mono-tabular">{currentTrack.bpm} BPM</dd>
                  <dt className="text-[var(--sonara-text-muted)]">Audio Stream</dt>
                  <dd className="text-right font-mono-tabular">{currentTrack.bitrateLabel}</dd>
                </dl>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
