import {
  Activity,
  Compass,
  Home,
  Library,
  ListMusic,
  MicVocal,
  Palette,
  Search,
  Sliders,
  User,
  X,
} from 'lucide-react';
import type {
  AppleMusicAuthStatus,
  NavSection,
  Playlist,
  SidebarPosition,
  SpotifyAuthStatus,
} from '../types/music';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  position: SidebarPosition;
  spotifyStatus: SpotifyAuthStatus;
  appleStatus: AppleMusicAuthStatus;
  spotifyPlaylists?: Playlist[];
  applePlaylists?: Playlist[];
  selectedPlaylistId?: string | null;
  onOpenPlaylist?: (playlistId: string) => void;
  onOpenConnect: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; group: 'Listen' | 'Experience' | 'Personal'; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', group: 'Listen', icon: Home },
  { id: 'search', label: 'Search', group: 'Listen', icon: Search },
  { id: 'discover', label: 'Discover', group: 'Listen', icon: Compass },
  { id: 'library', label: 'Your Library', group: 'Listen', icon: Library },
  { id: 'playlists', label: 'Playlists', group: 'Listen', icon: ListMusic },
  { id: 'lyrics', label: 'Lyrics', group: 'Experience', icon: MicVocal },
  { id: 'visualizer', label: 'Visualizer', group: 'Experience', icon: Activity },
  { id: 'audio', label: 'Audio Settings', group: 'Experience', icon: Sliders },
  { id: 'themes', label: 'Themes & Studio', group: 'Personal', icon: Palette },
  { id: 'profile', label: 'Profile', group: 'Personal', icon: User },
];

export function Sidebar({
  activeSection,
  onSelect,
  position,
  spotifyStatus,
  appleStatus,
  spotifyPlaylists = [],
  applePlaylists = [],
  selectedPlaylistId,
  onOpenPlaylist,
  onOpenConnect,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const isCompact = position === 'compact';
  const groups: ('Listen' | 'Experience' | 'Personal')[] = ['Listen', 'Experience', 'Personal'];
  const anyConnected = spotifyStatus.connected || appleStatus.connected;
  const connectedSummary =
    spotifyStatus.connected && appleStatus.connected
      ? 'Spotify & Apple Music'
      : spotifyStatus.connected
        ? spotifyStatus.profile?.displayName || 'Spotify Connected'
        : appleStatus.connected
          ? 'Apple Music Connected'
          : 'Connect Music';
  const connectedSub =
    spotifyStatus.connected && appleStatus.connected
      ? 'Both accounts synced'
      : spotifyStatus.connected
        ? 'Spotify active · Add Apple Music'
        : appleStatus.connected
          ? 'Apple Music active · Add Spotify'
          : 'Spotify & Apple Music';

  const renderContent = (compact: boolean) => (
    <div className="flex flex-col h-full">
      <div className={`flex items-center ${compact ? 'justify-center px-2' : 'justify-between px-5'} h-16 border-b border-[var(--sonara-border)] shrink-0`}>
        <button
          type="button"
          onClick={() => {
            onSelect('home');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)] rounded-md"
          aria-label="SONARA Home"
        >
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 font-display font-bold text-sm"
            style={{
              backgroundColor: 'var(--sonara-accent)',
              color: 'var(--sonara-accent-contrast)',
            }}
          >
            S
          </span>
          {!compact && (
            <span className="font-display font-semibold tracking-[0.14em] text-base whitespace-nowrap">
              SONARA
            </span>
          )}
        </button>

        {mobileOpen && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto py-4 px-2.5 space-y-5">
        {groups.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group);
          return (
            <div key={group}>
              {!compact && (
                <div className="px-3 mb-1.5 text-[11px] font-medium text-[var(--sonara-text-muted)]">
                  {group}
                </div>
              )}
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(item.id);
                          onCloseMobile();
                        }}
                        aria-current={active ? 'page' : undefined}
                        title={compact ? item.label : undefined}
                        className={`w-full flex items-center ${
                          compact ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2'
                        } rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sonara-accent)] ${
                          active
                            ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                            : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]/60'
                        }`}
                      >
                        <Icon
                          className="w-4 h-4 shrink-0"
                          style={active ? { color: 'var(--sonara-accent)' } : undefined}
                          strokeWidth={active ? 2.1 : 1.7}
                        />
                        {!compact && <span className="truncate">{item.label}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        {!compact && spotifyPlaylists.length > 0 && onOpenPlaylist && (
          <div>
            <div className="px-3 mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--sonara-text-muted)]">
              <span>Spotify Playlists</span>
              <span className="font-mono-tabular">{spotifyPlaylists.length}</span>
            </div>
            <ul className="space-y-0.5">
              {spotifyPlaylists.slice(0, 8).map((pl) => {
                const isSelected = activeSection === 'playlists' && selectedPlaylistId === pl.id;
                return (
                  <li key={pl.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlaylist(pl.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors text-left ${
                        isSelected
                          ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                          : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]/60'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] shrink-0" />
                      <span className="truncate">{pl.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {!compact && applePlaylists.length > 0 && onOpenPlaylist && (
          <div>
            <div className="px-3 mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--sonara-text-muted)]">
              <span>Apple Music Playlists</span>
              <span className="font-mono-tabular">{applePlaylists.length}</span>
            </div>
            <ul className="space-y-0.5">
              {applePlaylists.slice(0, 8).map((pl) => {
                const isSelected = activeSection === 'playlists' && selectedPlaylistId === pl.id;
                return (
                  <li key={pl.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlaylist(pl.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors text-left ${
                        isSelected
                          ? 'bg-[var(--sonara-surface-elevated)] text-[var(--sonara-text)]'
                          : 'text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]/60'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FA243C] shrink-0" />
                      <span className="truncate">{pl.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </nav>

      <div className="p-3 border-t border-[var(--sonara-border)] shrink-0">
        {compact ? (
          <button
            type="button"
            onClick={onOpenConnect}
            aria-label={anyConnected ? connectedSummary : 'Connect Spotify or Apple Music'}
            title={connectedSummary}
            className="w-full py-2.5 flex items-center justify-center rounded-lg border border-[var(--sonara-border)] hover:bg-[var(--sonara-surface-elevated)] transition-colors text-xs font-medium"
          >
            <span className="font-mono-tabular">
              {appleStatus.connected && !spotifyStatus.connected ? 'AM' : 'SP'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenConnect}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[var(--sonara-border)] bg-[var(--sonara-surface-elevated)]/60 hover:bg-[var(--sonara-surface-elevated)] transition-colors text-left"
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--sonara-text)] truncate">
                {connectedSummary}
              </div>
              <div className="text-[11px] text-[var(--sonara-text-muted)] truncate">
                {connectedSub}
              </div>
            </div>
            <span
              className="text-[11px] font-medium shrink-0"
              style={{
                color: appleStatus.connected && !spotifyStatus.connected
                  ? '#FA243C'
                  : spotifyStatus.connected
                    ? '#1DB954'
                    : 'var(--sonara-accent)',
              }}
            >
              {anyConnected ? 'Synced' : 'Connect'}
            </span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-[var(--sonara-border)] sonara-glass ${
          position === 'right' ? 'border-l order-2' : 'border-r'
        } ${isCompact ? 'w-[76px]' : 'w-[244px]'}`}
      >
        {renderContent(isCompact)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Close menu backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />
          <aside className="relative w-72 max-w-[85vw] h-full bg-[var(--sonara-surface)] border-r border-[var(--sonara-border)] z-10">
            {renderContent(false)}
          </aside>
        </div>
      )}
    </>
  );
}
