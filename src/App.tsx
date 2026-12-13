import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Menu, Search } from "lucide-react";
import { onAuthStateChanged, type User as FirebaseUser } from "firebase/auth";
import {
  BUILTIN_EQ_PROFILES,
  BUILTIN_THEMES,
  DEFAULT_PREFERENCES,
  DEFAULT_PROFILE,
} from "./data/catalog";
import type {
  Album,
  Artist,
  EqProfile,
  HistoryEntry,
  LyricsPayload,
  NavSection,
  PlaybackSourceKind,
  Playlist,
  RepeatMode,
  SpotifyAuthStatus,
  SpotifyDevice,
  ThemeConfig,
  Track,
  UserPreferences,
  UserProfileData,
} from "./types/music";
import {
  computeEqBandsFromMacros,
  dedupeById,
  findActiveLyricIndex,
  getContrastTextForHex,
  mergeUniqueById,
  reorderQueue,
  sanitizeThemeConfig,
  shuffleTracks,
} from "./utils/musicLogic";
import { sonaraAudioEngine } from "./lib/audioEngine";
import {
  initSpotifyWebPlayer,
  type SpotifySdkController,
} from "./lib/spotifySdk";
import {
  controlSpotifyPlayback,
  disconnectSpotify,
  fetchSpotifyAuthUrl,
  fetchSpotifyDevices,
  fetchSpotifyLibraryBundle,
  fetchSpotifyPlaybackState,
  fetchSpotifyPlaylistById,
  fetchSpotifyPlaylistTracks,
  fetchSpotifyStatus,
  fetchTrackLyrics,
  isTrustedOAuthOrigin,
  searchSpotifyCatalog,
  transferSpotifyPlayback,
} from "./lib/spotifyClient";
import {
  auth,
  signInWithGoogle,
  signOutFirebase,
  testConnection,
} from "./lib/firebase";
import {
  deleteCloudTheme,
  loadCloudWorkspace,
  loadLocalState,
  saveCloudCollection,
  saveCloudEqProfile,
  saveCloudTheme,
  saveCloudUserProfile,
  saveLocalState,
} from "./lib/cloudSync";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Sidebar } from "./components/Sidebar";
import { MusicPlayer } from "./components/MusicPlayer";
import { QueueDrawer } from "./components/QueueDrawer";
import { LiveLyricsView } from "./components/LiveLyricsView";
import { VisualizerView } from "./components/VisualizerView";
import { AudioSettingsView } from "./components/AudioSettingsView";
import { ThemeEditorView } from "./components/ThemeEditorView";
import { HomeView } from "./components/HomeView";
import { SearchView } from "./components/SearchView";
import { DiscoverView } from "./components/DiscoverView";
import { LibraryView } from "./components/LibraryView";
import { PlaylistsView } from "./components/PlaylistsView";
import { ArtistView } from "./components/ArtistView";
import { ProfileView } from "./components/ProfileView";
import { OnboardingModal } from "./components/OnboardingModal";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { ContextMenu } from "./components/ContextMenu";

const SECTION_LABELS: Record<NavSection, string> = {
  home: "Home",
  search: "Search",
  discover: "Discover",
  library: "Your Library",
  playlists: "Playlists",
  artist: "Artist",
  lyrics: "Live Lyrics",
  visualizer: "Visualizer Studio",
  audio: "Audio Engine & EQ",
  themes: "Themes & Studio",
  profile: "Profile",
};

// Curated public Spotify playlists loaded automatically on startup
const CURATED_SPOTIFY_PLAYLIST_IDS = [
  "37i9dQZF1DXcBWIGoYBM5M", // Today's Top Hits
  "37i9dQZF1DX4sWSpwq3LiO", // Peaceful Piano
  "37i9dQZF1DX0XUsuxWHRQd", // RapCaviar
  "37i9dQZF1DX4dyzvuaRJ0n", // mint
  "37i9dQZF1DWXRqgorJj26U", // Rock Classics
  "37i9dQZF1DWWQRwui0ExPn", // lofi beats
];

const EMPTY_BOOT_TRACK: Track = {
  id: "boot-loading-track",
  title: "Loading Curated Mix...",
  artist: "SONARA",
  artistId: "sonara-curated",
  album: "Curated Playlists",
  albumId: "sonara-curated-album",
  artworkUrl: "",
  accentHex: "#FF4D00",
  durationSec: 180,
  year: 2026,
  bpm: 112,
  genre: "Electronic",
  mood: "Focus",
  decade: "2020s",
  bitrateLabel: "Spotify Web API",
  source: "spotify",
};

function SonaraWorkspace() {
  const initialLocal = useMemo(() => loadLocalState(), []);
  const autoStart = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("autostart") === "1";
  }, []);

  // Catalog & Library State (hydrated from localStorage cache so Listening DNA & history persist across restarts)
  const [tracks, setTracks] = useState<Track[]>(() => {
    try {
      const raw = window.localStorage.getItem("sonara.tracksCache.v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((t): t is Track =>
            Boolean(
              t && typeof t.id === "string" && typeof t.title === "string",
            ),
          )
        : [];
    } catch {
      return [];
    }
  });
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    try {
      const raw = window.localStorage.getItem("sonara.playlistsCache.v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return initialLocal?.customCollections || [];
  });

  useEffect(() => {
    if (tracks.length === 0) return;
    try {
      window.localStorage.setItem(
        "sonara.tracksCache.v1",
        JSON.stringify(tracks.slice(0, 600)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [tracks]);

  useEffect(() => {
    if (playlists.length === 0) return;
    try {
      window.localStorage.setItem(
        "sonara.playlistsCache.v1",
        JSON.stringify(playlists.slice(0, 100)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [playlists]);

  const [likedTrackIds, setLikedTrackIds] = useState<Set<string>>(
    () =>
      new Set(
        (initialLocal?.likedTrackIds || []).filter(
          (id) => !id.startsWith("trk-"),
        ),
      ),
  );

  // Navigation & Overlays
  const [activeSection, setActiveSection] = useState<NavSection>("home");
  const [previousSection, setPreviousSection] =
    useState<NavSection>("discover");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    null,
  );
  const [selectedArtist, setSelectedArtist] = useState<Artist | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);

  const handleOpenArtist = useCallback(
    (artist: Artist, album?: Album) => {
      setArtists((prev) =>
        prev.some((a) => a.id === artist.id) ? prev : [artist, ...prev],
      );
      setSelectedArtist(artist);
      setSelectedAlbum(album ?? null);
      setPreviousSection(
        activeSection === "artist" ? "discover" : activeSection,
      );
      setActiveSection("artist");
    },
    [activeSection],
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [playerExpanded, setPlayerExpanded] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(
    () => !autoStart && !initialLocal?.onboardingDismissed,
  );
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    track: Track;
  } | null>(null);

  // Playback State
  const [currentTrack, setCurrentTrack] = useState<Track>(() => {
    try {
      const raw = localStorage.getItem("sonara.currentTrack.v1");
      if (!raw) return EMPTY_BOOT_TRACK;
      const parsed = JSON.parse(raw) as Track;
      return parsed &&
        typeof parsed.id === "string" &&
        parsed.id !== EMPTY_BOOT_TRACK.id
        ? parsed
        : EMPTY_BOOT_TRACK;
    } catch {
      return EMPTY_BOOT_TRACK;
    }
  });

  useEffect(() => {
    if (!currentTrack || currentTrack.id === EMPTY_BOOT_TRACK.id) return;
    try {
      localStorage.setItem(
        "sonara.currentTrack.v1",
        JSON.stringify(currentTrack),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [currentTrack]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem("sonara.volume");
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1)
          return parsed;
      }
    } catch {
      // Ignore storage access errors
    }
    return 0.8;
  });

  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("sonara.muted") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("sonara.volume", String(volume));
      window.localStorage.setItem("sonara.muted", String(muted));
    } catch {
      // Ignore storage access errors
    }
  }, [volume, muted]);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [queue, setQueue] = useState<Track[]>(() => {
    try {
      const raw = localStorage.getItem("sonara.playbackQueue.v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((t): t is Track =>
            Boolean(
              t && typeof t.id === "string" && typeof t.title === "string",
            ),
          )
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (queue.length > 0) {
      registerTracks(queue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        "sonara.playbackQueue.v1",
        JSON.stringify(queue.slice(0, 200)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [queue]);
  const [playedStack, setPlayedStack] = useState<Track[]>([]);
  const [playlistPlayedStack, setPlaylistPlayedStack] = useState<Track[]>([]);
  const [redoStack, setRedoStack] = useState<Track[]>([]);
  const activePlaylistSessionId =
    activeSection === "playlists" ? selectedPlaylistId : null;
  const activePlaylistSessionIdRef = useRef<string | null>(
    activePlaylistSessionId,
  );
  activePlaylistSessionIdRef.current = activePlaylistSessionId;
  const lastClearedPlaylistIdRef = useRef<string | null>(null);
  const playlistNavDebounceRef = useRef<number | null>(null);
  const pendingPlaylistCommitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (
      activePlaylistSessionId &&
      activePlaylistSessionId !== lastClearedPlaylistIdRef.current
    ) {
      lastClearedPlaylistIdRef.current = activePlaylistSessionId;
      setPlaylistPlayedStack([]);
    }
  }, [activePlaylistSessionId]);

  useEffect(() => {
    return () => {
      if (playlistNavDebounceRef.current !== null) {
        window.clearTimeout(playlistNavDebounceRef.current);
      }
    };
  }, []);

  const handleReshuffleQueue = useCallback(() => {
    setQueue((prev) => {
      if (prev.length <= 1) return prev;
      const next = shuffleTracks(prev);
      if (next.length > 1 && next[0].id === prev[0].id) {
        const swapIdx = 1 + Math.floor(Math.random() * (next.length - 1));
        [next[0], next[swapIdx]] = [next[swapIdx], next[0]];
      }
      return next;
    });
  }, []);

  const [history, setHistory] = useState<HistoryEntry[]>(() => {
    try {
      const raw = window.localStorage.getItem("sonara_history_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as HistoryEntry[];
        if (Array.isArray(parsed)) {
          return parsed.filter((h) => !h.trackId.startsWith("trk-"));
        }
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "sonara_history_v1",
        JSON.stringify(history.slice(0, 40)),
      );
    } catch {
      // Ignore storage errors
    }
  }, [history]);

  const [sessionMinutes, setSessionMinutes] = useState(12.4);
  const [tracksPlayedCount, setTracksPlayedCount] = useState(4);

  const handleResetSongDna = useCallback(
    (options?: { clearLikes?: boolean; clearFavoriteGenres?: boolean }) => {
      setHistory([]);
      setSessionMinutes(0);
      setTracksPlayedCount(0);
      try {
        window.localStorage.removeItem("sonara_history_v1");
      } catch {
        // Ignore storage errors
      }

      if (options?.clearLikes) {
        setLikedTrackIds(new Set());
      }

      if (options?.clearFavoriteGenres) {
        setProfile((prev) => ({
          ...prev,
          favoriteGenres: [],
        }));
      }
    },
    [],
  );

  // Lyrics State
  const [lyrics, setLyrics] = useState<LyricsPayload>({
    status: "unavailable",
    lines: [],
    plainText: "",
    source: "SONARA",
  });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsOffsetsByTrack, setLyricsOffsetsByTrack] = useState<
    Record<string, number>
  >(() => {
    try {
      const raw = window.localStorage.getItem("sonara_lyric_offsets_v1");
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "number" && Number.isFinite(v)) {
          clean[k] = Math.max(-180, Math.min(240, v));
        }
      }
      return clean;
    } catch {
      return {};
    }
  });
  const [audioEngineKind, setAudioEngineKind] = useState<
    "preview" | "synth" | "idle"
  >("idle");

  // Audio EQ State
  const [customEqProfiles, setCustomEqProfiles] = useState<EqProfile[]>(
    () => initialLocal?.customEqProfiles || [],
  );
  const allEqProfiles = useMemo(
    () => [...BUILTIN_EQ_PROFILES, ...customEqProfiles],
    [customEqProfiles],
  );
  const [activeEqId, setActiveEqId] = useState<string>("eq-warm-analog");
  const [eqBands, setEqBands] = useState<number[]>(
    BUILTIN_EQ_PROFILES[1].bands,
  );
  const [eqBass, setEqBass] = useState<number>(BUILTIN_EQ_PROFILES[1].bass);
  const [eqMids, setEqMids] = useState<number>(BUILTIN_EQ_PROFILES[1].mids);
  const [eqTreble, setEqTreble] = useState<number>(
    BUILTIN_EQ_PROFILES[1].treble,
  );

  // Themes & Preferences
  const [customThemes, setCustomThemes] = useState<ThemeConfig[]>(
    () => initialLocal?.customThemes || [],
  );
  const allThemes = useMemo(
    () => [...BUILTIN_THEMES, ...customThemes],
    [customThemes],
  );
  const [activeThemeId, setActiveThemeId] = useState<string>(
    () => initialLocal?.activeThemeId || BUILTIN_THEMES[0].id,
  );
  const [themeOverrides, setThemeOverrides] = useState<Partial<ThemeConfig>>(
    () => initialLocal?.themeOverrides || {},
  );

  const activeTheme = useMemo(() => {
    const base =
      allThemes.find((t) => t.id === activeThemeId) || BUILTIN_THEMES[0];
    return sanitizeThemeConfig({ ...base, ...themeOverrides }, base);
  }, [allThemes, activeThemeId, themeOverrides]);

  const [preferences, setPreferences] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFERENCES,
    ...(initialLocal?.preferences || {}),
    widgets: {
      ...DEFAULT_PREFERENCES.widgets,
      ...(initialLocal?.preferences?.widgets || {}),
    },
    shortcuts: {
      ...DEFAULT_PREFERENCES.shortcuts,
      ...(initialLocal?.preferences?.shortcuts || {}),
    },
  }));
  const [profile, setProfile] = useState<UserProfileData>(
    () => initialLocal?.profile || DEFAULT_PROFILE,
  );

  // Firebase Cloud Auth & Sync State
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    "idle" | "syncing" | "synced" | "error"
  >("idle");

  // Spotify OAuth PKCE & Connect State
  const [spotifyStatus, setSpotifyStatus] = useState<SpotifyAuthStatus>({
    connected: false,
    configured: false,
    redirectUri: `${window.location.origin}/auth/callback`,
    profile: null,
  });
  const [spotifyConnecting, setSpotifyConnecting] = useState(false);
  const [refreshingSpotify, setRefreshingSpotify] = useState(false);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);
  const [spotifyPlaybackNotice, setSpotifyPlaybackNotice] = useState<
    string | null
  >(null);
  const [spotifyDevices, setSpotifyDevices] = useState<SpotifyDevice[]>([]);
  const [sdkDeviceId, setSdkDeviceId] = useState<string | null>(null);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(
    "sonara-web",
  );
  const [loadingPlaylistId, setLoadingPlaylistId] = useState<string | null>(
    null,
  );
  const [playlistLoadError, setPlaylistLoadError] = useState<string | null>(
    null,
  );
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const sdkControllerRef = useRef<SpotifySdkController | null>(null);
  const activeTrackIdRef = useRef<string>(EMPTY_BOOT_TRACK.id);
  activeTrackIdRef.current = currentTrack.id;
  const tracksRef = useRef<Track[]>(tracks);
  tracksRef.current = tracks;
  const spotifyAnchorRef = useRef<{
    positionSec: number;
    capturedAtMs: number;
  } | null>(null);

  const spotifyRemoteActive = Boolean(
    spotifyStatus.connected &&
    activeDeviceId &&
    activeDeviceId !== "sonara-web",
  );

  const activeSyncOffsetSec = lyricsOffsetsByTrack[currentTrack.id] ?? 0;
  const playbackSourceKind: PlaybackSourceKind =
    spotifyRemoteActive && audioEngineKind === "idle"
      ? "spotify-full"
      : audioEngineKind === "preview"
        ? "preview"
        : "synth";

  const handleChangeSyncOffset = useCallback(
    (nextOffsetSec: number) => {
      const clamped = Number(
        Math.max(-180, Math.min(240, nextOffsetSec)).toFixed(2),
      );
      setLyricsOffsetsByTrack((prev) => {
        const updated = { ...prev };
        if (Math.abs(clamped) < 0.01) {
          delete updated[currentTrack.id];
        } else {
          updated[currentTrack.id] = clamped;
        }
        try {
          window.localStorage.setItem(
            "sonara_lyric_offsets_v1",
            JSON.stringify(updated),
          );
        } catch {
          // Ignore storage quota errors
        }
        return updated;
      });
    },
    [currentTrack.id],
  );

  useEffect(() => {
    sonaraAudioEngine.setPlaybackKindListener((kind) => {
      setAudioEngineKind(kind);
    });
  }, []);

  // Apply Live CSS Variables & Dark/Light Mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (activeTheme.mode === "light") {
      root.classList.remove("dark");
    } else {
      root.classList.add("dark");
    }

    const isLight = activeTheme.mode === "light";
    root.style.setProperty("--sonara-bg", activeTheme.bgColor);
    root.style.setProperty("--sonara-surface", activeTheme.surfaceColor);
    root.style.setProperty(
      "--sonara-surface-elevated",
      isLight
        ? "#ECECE7"
        : activeTheme.mode === "amoled"
          ? "#12141A"
          : "#1C1F26",
    );
    root.style.setProperty(
      "--sonara-border",
      isLight ? "rgba(17, 19, 23, 0.11)" : "rgba(255, 255, 255, 0.08)",
    );
    root.style.setProperty("--sonara-text", isLight ? "#111317" : "#F4F5F7");
    root.style.setProperty(
      "--sonara-text-muted",
      isLight ? "#5A606E" : "#9398A3",
    );
    root.style.setProperty("--sonara-accent", activeTheme.accentColor);
    root.style.setProperty(
      "--sonara-accent-contrast",
      getContrastTextForHex(activeTheme.accentColor),
    );
    root.style.setProperty(
      "--sonara-glass-alpha",
      String(activeTheme.glassOpacity),
    );
    root.style.setProperty("--sonara-blur", `${activeTheme.blurIntensity}px`);
    root.style.setProperty("--sonara-radius", `${activeTheme.cornerRadius}px`);

    const fontMap = {
      jakarta: "'Plus Jakarta Sans', sans-serif",
      outfit: "'Outfit', sans-serif",
      fraunces: "'Fraunces', serif",
      mono: "'JetBrains Mono', monospace",
    };
    root.style.setProperty(
      "--sonara-font-body",
      fontMap[activeTheme.fontFamily],
    );
  }, [activeTheme]);

  // Persist local workspace state on change
  useEffect(() => {
    saveLocalState({
      profile,
      activeThemeId,
      themeOverrides,
      customThemes,
      customEqProfiles,
      customCollections: playlists.filter((p) => p.source === "custom"),
      likedTrackIds: Array.from(likedTrackIds),
      preferences,
      onboardingDismissed: !onboardingOpen,
    });
  }, [
    profile,
    activeThemeId,
    themeOverrides,
    customThemes,
    customEqProfiles,
    playlists,
    likedTrackIds,
    preferences,
    onboardingOpen,
  ]);

  // Startup Firebase connectivity check & Auth subscription
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setCloudSyncStatus("idle");
        return;
      }
      setCloudSyncStatus("syncing");
      try {
        const cloud = await loadCloudWorkspace(user.uid);
        if (cloud) {
          if (cloud.profile) setProfile(cloud.profile);
          if (cloud.activeThemeId) setActiveThemeId(cloud.activeThemeId);
          if (cloud.preferences) {
            setPreferences((prev) => ({
              ...prev,
              ...cloud.preferences,
              widgets: {
                ...prev.widgets,
                ...(cloud.preferences?.widgets || {}),
              },
              shortcuts: {
                ...prev.shortcuts,
                ...(cloud.preferences?.shortcuts || {}),
              },
            }));
          }
          if (cloud.customThemes.length > 0)
            setCustomThemes(cloud.customThemes);
          if (cloud.customEqProfiles.length > 0)
            setCustomEqProfiles(cloud.customEqProfiles);
          if (cloud.customCollections.length > 0) {
            setPlaylists((prev) => [
              ...prev.filter((p) => p.source !== "custom"),
              ...cloud.customCollections,
            ]);
          }
        } else {
          await saveCloudUserProfile(
            user.uid,
            profile,
            activeThemeId,
            preferences,
          );
        }
        setCloudSyncStatus("synced");
      } catch {
        setCloudSyncStatus("error");
      }
    });
    return unsub;
  }, []);

  // Debounced Firestore preference sync when signed in
  useEffect(() => {
    if (!firebaseUser) return;
    const timer = window.setTimeout(async () => {
      try {
        setCloudSyncStatus("syncing");
        await saveCloudUserProfile(
          firebaseUser.uid,
          profile,
          activeThemeId,
          preferences,
        );
        setCloudSyncStatus("synced");
      } catch {
        setCloudSyncStatus("error");
      }
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [firebaseUser, profile, activeThemeId, preferences]);

  // Helper to ensure newly discovered Spotify tracks stay indexed in memory without duplicate IDs
  const registerTracks = useCallback((incoming: Track[]) => {
    if (incoming.length === 0) return;
    setTracks((prev) => mergeUniqueById(incoming, prev));
  }, []);

  // Load Spotify status and library when connected
  const refreshSpotifyState = useCallback(async () => {
    setRefreshingSpotify(true);
    try {
      const status = await fetchSpotifyStatus();
      setSpotifyStatus(status);
      if (status.connected) {
        const [bundle, devices] = await Promise.all([
          fetchSpotifyLibraryBundle(),
          fetchSpotifyDevices(),
        ]);
        setSpotifyDevices((prev) => {
          const sdkEntry = prev.find((d) => d.id === sdkDeviceId);
          const filtered = devices.filter((d) => d.id !== sdkDeviceId);
          return dedupeById(sdkEntry ? [sdkEntry, ...filtered] : filtered);
        });
        const preferredRemote = devices.find((d) => d.is_active) || devices[0];
        if (preferredRemote) {
          setActiveDeviceId((curr) =>
            curr === "sonara-web" ? preferredRemote.id : curr,
          );
        }
        if (bundle.playlistsError) {
          setPlaylistLoadError(bundle.playlistsError);
        }
        if (bundle.tracks.length > 0 || bundle.recentlyPlayed.length > 0) {
          registerTracks([...bundle.tracks, ...bundle.recentlyPlayed]);
        }
        if (bundle.albums.length > 0) {
          setAlbums((prev) =>
            dedupeById([
              ...bundle.albums,
              ...prev.filter((a) => a.source !== "spotify"),
            ]),
          );
        }
        if (bundle.artists.length > 0) {
          setArtists((prev) =>
            dedupeById([
              ...bundle.artists,
              ...prev.filter((a) => a.source !== "spotify"),
            ]),
          );
        }
        if (bundle.playlists.length > 0) {
          setPlaylists((prev) => {
            const existingById = new Map(prev.map((p) => [p.id, p]));
            const synced = dedupeById(bundle.playlists).map((pl) => {
              const cached = existingById.get(pl.id);
              return cached && cached.trackIds.length > 0
                ? { ...pl, trackIds: cached.trackIds }
                : pl;
            });
            const syncedIds = new Set(synced.map((p) => p.id));
            return [...synced, ...prev.filter((p) => !syncedIds.has(p.id))];
          });
          setSelectedPlaylistId((curr) => curr || bundle.playlists[0].id);
        }
      }
    } catch {
      setPlaylistLoadError("Unable to refresh your Spotify library right now.");
    } finally {
      setRefreshingSpotify(false);
    }
  }, [registerTracks, sdkDeviceId]);

  const handleLoadSpotifyPlaylistTracks = useCallback(
    async (playlistId: string, offset = 0) => {
      setLoadingPlaylistId(playlistId);
      setPlaylistLoadError(null);

      let currentOffset = offset;
      let accumulatedIds: string[] = [];

      while (true) {
        const res = await fetchSpotifyPlaylistTracks(playlistId, {
          limit: 50,
          offset: currentOffset,
        });

        if (res.error) {
          setPlaylistLoadError(res.error);
          break;
        }

        registerTracks(res.tracks);
        const pageIds = res.tracks.map((t) => t.id);
        accumulatedIds = Array.from(new Set([...accumulatedIds, ...pageIds]));

        setPlaylists((prev) =>
          prev.map((pl) => {
            if (pl.id !== playlistId) return pl;
            const merged =
              currentOffset === 0
                ? accumulatedIds
                : Array.from(new Set([...pl.trackIds, ...accumulatedIds]));
            return {
              ...pl,
              trackIds: merged,
              totalTracks: res.total || merged.length,
            };
          }),
        );

        currentOffset += res.tracks.length;

        if (res.tracks.length === 0 || currentOffset >= (res.total || 0)) {
          break;
        }
      }

      setLoadingPlaylistId((curr) => (curr === playlistId ? null : curr));
    },
    [registerTracks],
  );

  const handleImportSpotifyPlaylist = useCallback(
    async (urlOrId: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await fetchSpotifyPlaylistById(urlOrId);
      if (res.error || !res.playlist) {
        return {
          ok: false,
          error: res.error || "Unable to load Spotify playlist.",
        };
      }
      registerTracks(res.tracks);
      const imported = res.playlist;
      setPlaylists((prev) => [
        imported,
        ...prev.filter((p) => p.id !== imported.id),
      ]);
      setSelectedPlaylistId(imported.id);
      setPlaylistLoadError(null);
      return { ok: true };
    },
    [registerTracks],
  );

  const handleOpenPlaylist = useCallback(
    (playlistId: string, externalPlaylist?: Playlist) => {
      if (externalPlaylist) {
        setPlaylists((prev) => {
          if (prev.some((p) => p.id === externalPlaylist.id)) return prev;
          return [externalPlaylist, ...prev];
        });
      }
      setPlaylistLoadError(null);
      setSelectedPlaylistId(playlistId);
      setActiveSection("playlists");
    },
    [],
  );

  useEffect(() => {
    refreshSpotifyState();
  }, [refreshSpotifyState]);

  // Load curated Spotify playlists on startup so real playlists & tracks replace mock songs
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const results = await Promise.all(
        CURATED_SPOTIFY_PLAYLIST_IDS.map((id) =>
          fetchSpotifyPlaylistById(id).catch(() => ({
            playlist: null,
            tracks: [] as Track[],
            error: "Failed to load curated playlist",
          })),
        ),
      );
      if (cancelled) return;

      const loadedPlaylists: Playlist[] = [];
      const loadedTracks: Track[] = [];

      for (const res of results) {
        // Only keep playlists whose tracks are accessible via Spotify's Web API
        if (res.playlist && res.tracks.length > 0) {
          loadedPlaylists.push({
            ...res.playlist,
            curator: res.playlist.curator || "SONARA Curated",
          });
        }
        if (res.tracks.length > 0) {
          loadedTracks.push(...res.tracks);
        }
      }

      // Populate curated playlists from accessible public playlists (excludes restricted 37i9dQZF1* IDs)
      if (loadedPlaylists.length < 4 || loadedTracks.length === 0) {
        const searchQueries = [
          "Top Hits 2026",
          "lofi chill beats",
          "Hip Hop Central",
          "Late Night Electronic",
          "Indie Pop Chill",
          "Rock Classics",
        ];
        const searchResults = await Promise.all(
          searchQueries.map((q) =>
            searchSpotifyCatalog(q, {
              limit: 8,
              types: "playlist,track",
            }).catch(() => ({
              tracks: [] as Track[],
              albums: [],
              artists: [],
              playlists: [] as Playlist[],
            })),
          ),
        );
        if (cancelled) return;

        for (const sr of searchResults) {
          if (sr.tracks.length > 0) {
            loadedTracks.push(...sr.tracks);
          }
          const accessiblePl = sr.playlists.find(
            (pl) =>
              !pl.id.startsWith("37i9dQZF1") &&
              (pl.totalTracks ?? pl.trackIds.length) > 0 &&
              !loadedPlaylists.some((existing) => existing.id === pl.id),
          );
          if (accessiblePl && loadedPlaylists.length < 6) {
            loadedPlaylists.push(accessiblePl);
          }
        }
      }

      if (loadedTracks.length > 0) {
        registerTracks(loadedTracks);
        setCurrentTrack((curr) =>
          curr.id === EMPTY_BOOT_TRACK.id ? loadedTracks[0] : curr,
        );
        setQueue((curr) =>
          curr.length === 0 ? loadedTracks.slice(1, 8) : curr,
        );
      }

      if (loadedPlaylists.length > 0) {
        setPlaylists((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const fresh = loadedPlaylists.filter((p) => !existingIds.has(p.id));
          return [...prev, ...fresh];
        });
        setSelectedPlaylistId((curr) => curr || loadedPlaylists[0].id);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [registerTracks]);

  // Spotify OAuth PKCE popup listener
  useEffect(() => {
    const stopPolling = () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
        stopPolling();
        popupRef.current = null;
        setSpotifyConnecting(false);
        setSpotifyError(null);
        setOnboardingOpen(false);
        refreshSpotifyState();
      } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
        stopPolling();
        popupRef.current = null;
        setSpotifyConnecting(false);
        setSpotifyError(event.data.error || "Spotify authorization failed.");
      }
    };

    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stopPolling();
    };
  }, [refreshSpotifyState]);

  const handleConnectSpotify = async () => {
    setSpotifyError(null);
    setSpotifyConnecting(true);
    try {
      const data = await fetchSpotifyAuthUrl();
      if (!data.url) {
        setSpotifyConnecting(false);
        setSpotifyError(
          data.error ||
            "Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets to authorize Spotify.",
        );
        return;
      }
      const popup = window.open(
        data.url,
        "sonara_spotify_oauth",
        "width=560,height=720",
      );
      if (!popup) {
        setSpotifyConnecting(false);
        setSpotifyError(
          "Popups were blocked by your browser. Please allow popups and try again.",
        );
        return;
      }
      popupRef.current = popup;
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        popupRef.current = null;
        setSpotifyConnecting(false);
        await refreshSpotifyState();
      }, 500);
    } catch {
      setSpotifyConnecting(false);
      setSpotifyError("Unable to initiate Spotify OAuth PKCE flow.");
    }
  };

  const handleDisconnectSpotify = async () => {
    await disconnectSpotify();
    sdkControllerRef.current?.disconnect();
    sdkControllerRef.current = null;
    setSdkDeviceId(null);
    setSpotifyStatus((prev) => ({ ...prev, connected: false, profile: null }));
    setSpotifyDevices([]);
    setActiveDeviceId("sonara-web");
  };

  // Initialize official Spotify Web Playback SDK whenever Spotify is connected
  useEffect(() => {
    if (!spotifyStatus.connected) {
      sdkControllerRef.current?.disconnect();
      sdkControllerRef.current = null;
      setSdkDeviceId(null);
      setSpotifyPlaybackNotice(null);
      return;
    }

    let cancelled = false;
    initSpotifyWebPlayer({
      initialVolume: muted ? 0 : volume,
      onReady: (deviceId) => {
        if (cancelled) return;
        setSdkDeviceId(deviceId);
        setSpotifyPlaybackNotice(null);
        const savedVol = (() => {
          try {
            if (window.localStorage.getItem("sonara.muted") === "true")
              return 0;
            const v = Number(window.localStorage.getItem("sonara.volume"));
            return Number.isFinite(v) && v >= 0 && v <= 1 ? v : volume;
          } catch {
            return volume;
          }
        })();
        sdkControllerRef.current?.setVolume(savedVol);
        setSpotifyDevices((prev) => {
          const entry: SpotifyDevice = {
            id: deviceId,
            name: "SONARA Web Player (Full Spotify)",
            type: "Computer",
            is_active: true,
            volume_percent: Math.round(savedVol * 100),
          };
          return [entry, ...prev.filter((d) => d.id !== deviceId)];
        });
        setActiveDeviceId((curr) => (curr === "sonara-web" ? deviceId : curr));
        transferSpotifyPlayback(deviceId, false).catch(() => {});
      },
      onNotReady: () => {
        if (cancelled) return;
        setSdkDeviceId(null);
      },
      onError: (err) => {
        if (cancelled) return;
        const inIframe = window.self !== window.top;
        if (err.type === "initialization") {
          setSpotifyPlaybackNotice(
            inIframe
              ? "Browser DRM for in-tab Spotify streaming is blocked inside the embedded preview frame. Open SONARA in its own browser tab, or open Spotify on your phone/desktop and click Refresh in Output Devices."
              : "Spotify Web Player could not initialize in this browser. Make sure DRM (Protected Content) is enabled, or select an open Spotify app under Output Devices.",
          );
        } else if (err.type === "authentication") {
          setSpotifyPlaybackNotice(
            "Spotify streaming permission needs a fresh login. Disconnect and reconnect Spotify in Profile to enable full-track playback.",
          );
        } else if (err.type === "account") {
          setSpotifyPlaybackNotice(
            "Full Spotify playback requires an active Spotify Premium plan.",
          );
        } else {
          setSpotifyPlaybackNotice(err.message);
        }
      },
      onStateChange: (st) => {
        if (cancelled) return;
        const prevSec = spotifyAnchorRef.current?.positionSec ?? 0;
        const durSec = currentTrackRef.current.durationSec;

        if (
          st.paused &&
          st.positionMs === 0 &&
          prevSec > 2 &&
          durSec > 0 &&
          prevSec >= durSec - 3
        ) {
          spotifyAnchorRef.current = null;
          if (repeatRef.current === "one") {
            playTrackRef.current(currentTrackRef.current);
          } else {
            handleNextRef.current();
          }
          return;
        }

        if (typeof st.positionMs === "number") {
          const sec = st.positionMs / 1000;
          spotifyAnchorRef.current = {
            positionSec: sec,
            capturedAtMs: performance.now(),
          };
          setCurrentTimeSec(sec);
        }
        if (st.trackUri) {
          setCurrentTrack((curr) => {
            if (curr.spotifyUri === st.trackUri) return curr;
            const matched = tracksRef.current.find(
              (t) => t.spotifyUri === st.trackUri,
            );
            if (matched) {
              activeTrackIdRef.current = matched.id;
              return matched;
            }
            if (st.trackMeta) {
              const synthesized: Track = {
                id: `sp-${st.trackMeta.id}`,
                title: st.trackMeta.name,
                artist: st.trackMeta.artist,
                artistId: "spotify-sdk-artist",
                album: st.trackMeta.album,
                albumId: "spotify-sdk-album",
                artworkUrl: st.trackMeta.artworkUrl,
                accentHex: "#1DB954",
                durationSec: st.trackMeta.durationSec,
                year: 2026,
                bpm: 112,
                genre: "Spotify Mix",
                mood: "Focus",
                decade: "2020s",
                bitrateLabel: "Spotify Stream",
                spotifyUri: st.trackUri,
                source: "spotify",
              };
              activeTrackIdRef.current = synthesized.id;
              registerTracks([synthesized]);
              return synthesized;
            }
            return curr;
          });
        }
      },
    }).then((controller) => {
      if (cancelled) {
        controller?.disconnect();
        return;
      }
      sdkControllerRef.current = controller;
    });

    return () => {
      cancelled = true;
      sdkControllerRef.current?.disconnect();
      sdkControllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotifyStatus.connected]);

  // Load lyrics whenever active track changes
  useEffect(() => {
    let cancelled = false;
    setLyricsLoading(true);
    fetchTrackLyrics(currentTrack).then((payload) => {
      if (!cancelled) {
        setLyrics(payload);
        setLyricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  // Sync Web Audio EQ & volume
  useEffect(() => {
    const effective = computeEqBandsFromMacros(
      eqBands,
      eqBass,
      eqMids,
      eqTreble,
    );
    sonaraAudioEngine.setEqBands(effective);
  }, [eqBands, eqBass, eqMids, eqTreble]);

  useEffect(() => {
    sonaraAudioEngine.setVolume(volume, muted);
    sdkControllerRef.current?.setVolume(muted ? 0 : volume);
  }, [volume, muted]);

  const executeTrackPlayback = useCallback(
    (targetTrack: Track, resetPosition = true) => {
      sonaraAudioEngine.stopAll();
      sonaraAudioEngine.pause();
      sdkControllerRef.current?.activateElement();
      registerTracks([targetTrack]);
      activeTrackIdRef.current = targetTrack.id;
      spotifyAnchorRef.current = null;
      setCurrentTrack(targetTrack);
      if (resetPosition) {
        setCurrentTimeSec(0);
      }
      setIsPlaying(true);

      const resolvedSpotifyDeviceId =
        activeDeviceId && activeDeviceId !== "sonara-web"
          ? activeDeviceId
          : sdkDeviceId ||
            spotifyDevices.find((d) => d.is_active)?.id ||
            spotifyDevices[0]?.id ||
            null;

      if (
        spotifyStatus.connected &&
        targetTrack.spotifyUri &&
        resolvedSpotifyDeviceId
      ) {
        if (activeDeviceId !== resolvedSpotifyDeviceId) {
          setActiveDeviceId(resolvedSpotifyDeviceId);
        }
        controlSpotifyPlayback("play", {
          uris: [targetTrack.spotifyUri],
          deviceId: resolvedSpotifyDeviceId,
        }).then((result) => {
          if (!result.ok && activeTrackIdRef.current === targetTrack.id) {
            sonaraAudioEngine.stopAll();
            sonaraAudioEngine.play(targetTrack);
          }
        });
      } else {
        if (sdkDeviceId) {
          sdkControllerRef.current?.pause();
        }
        sonaraAudioEngine.play(targetTrack);
      }
    },
    [
      registerTracks,
      activeDeviceId,
      sdkDeviceId,
      spotifyDevices,
      spotifyStatus.connected,
    ],
  );

  const schedulePlaylistNavBuffer = useCallback((commitFn: () => void) => {
    pendingPlaylistCommitRef.current = commitFn;
    if (playlistNavDebounceRef.current !== null) {
      window.clearTimeout(playlistNavDebounceRef.current);
    }
    playlistNavDebounceRef.current = window.setTimeout(() => {
      playlistNavDebounceRef.current = null;
      const fn = pendingPlaylistCommitRef.current;
      pendingPlaylistCommitRef.current = null;
      fn?.();
    }, 1000);
  }, []);

  // Core Playback Controls
  const playTrack = useCallback(
    (track: Track) => {
      registerTracks([track]);
      setRedoStack([]);
      const outgoing = currentTrackRef.current;
      const canRecordOutgoing = Boolean(
        outgoing &&
        outgoing.id !== EMPTY_BOOT_TRACK.id &&
        outgoing.id !== track.id,
      );
      if (canRecordOutgoing && outgoing) {
        setPlayedStack((prev) => {
          const top = prev[prev.length - 1];
          if (top && top.id === outgoing.id) return prev;
          return [...prev.slice(-199), outgoing];
        });
        if (activePlaylistSessionIdRef.current) {
          setPlaylistPlayedStack((prev) => {
            const top = prev[prev.length - 1];
            if (top && top.id === outgoing.id) return prev;
            return [...prev.slice(-199), outgoing];
          });
        }
      }
      activeTrackIdRef.current = track.id;
      spotifyAnchorRef.current = null;
      setCurrentTrack(track);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      setTracksPlayedCount((c) => c + 1);
      setHistory((prev) => [
        {
          trackId: track.id,
          playedAt: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          durationListenedSec: 0,
        },
        ...prev.slice(0, 29),
      ]);

      sdkControllerRef.current?.activateElement();

      const resolvedSpotifyDeviceId =
        activeDeviceId && activeDeviceId !== "sonara-web"
          ? activeDeviceId
          : sdkDeviceId ||
            spotifyDevices.find((d) => d.is_active)?.id ||
            spotifyDevices[0]?.id ||
            null;

      if (
        spotifyStatus.connected &&
        track.spotifyUri &&
        resolvedSpotifyDeviceId
      ) {
        if (activeDeviceId !== resolvedSpotifyDeviceId) {
          setActiveDeviceId(resolvedSpotifyDeviceId);
        }
        sonaraAudioEngine.stopAll();
        controlSpotifyPlayback("play", {
          uris: [track.spotifyUri],
          deviceId: resolvedSpotifyDeviceId,
        }).then((result) => {
          if (result.ok) {
            setSpotifyPlaybackNotice(null);
            return;
          }
          if (activeTrackIdRef.current === track.id) {
            if (result.status === 401 || result.status === 403) {
              setSpotifyPlaybackNotice(
                "Spotify rejected playback control. Disconnect and reconnect Spotify in Profile so playback permissions refresh.",
              );
            } else if (result.status === 404) {
              setSpotifyPlaybackNotice(
                "No active Spotify device responded. Open Spotify on your phone/desktop or open SONARA in a standalone browser tab, then click Refresh in Output Devices.",
              );
            } else if (result.message) {
              setSpotifyPlaybackNotice(result.message);
            }
            sonaraAudioEngine.play(track);
          }
        });
      } else {
        if (
          spotifyStatus.connected &&
          track.spotifyUri &&
          !resolvedSpotifyDeviceId &&
          !spotifyPlaybackNotice
        ) {
          setSpotifyPlaybackNotice(
            "Playing 30s preview because no Spotify playback device is ready yet. Open Spotify on any device (or open SONARA in a full browser tab) and click Refresh in Output Devices for full tracks.",
          );
        }
        if (sdkDeviceId && activeDeviceId === sdkDeviceId) {
          sdkControllerRef.current?.pause();
        }
        sonaraAudioEngine.play(track);
      }
    },
    [
      spotifyStatus.connected,
      activeDeviceId,
      sdkDeviceId,
      spotifyDevices,
      spotifyPlaybackNotice,
      registerTracks,
    ],
  );

  const handleTogglePlay = useCallback(() => {
    sdkControllerRef.current?.activateElement();
    setIsPlaying((prev) => {
      const next = !prev;
      if (spotifyRemoteActive && currentTrack.spotifyUri) {
        if (
          sdkDeviceId &&
          activeDeviceId === sdkDeviceId &&
          sdkControllerRef.current
        ) {
          if (next) sdkControllerRef.current.resume();
          else sdkControllerRef.current.pause();
        } else {
          controlSpotifyPlayback(next ? "play" : "pause", {
            deviceId: activeDeviceId || undefined,
          }).then((res) => {
            if (!res.ok) {
              if (next) sonaraAudioEngine.play(currentTrack, currentTimeSec);
              else sonaraAudioEngine.pause();
            }
          });
        }
      } else if (next) {
        sonaraAudioEngine.play(currentTrack);
      } else {
        sonaraAudioEngine.pause();
      }
      return next;
    });
  }, [
    currentTrack,
    currentTimeSec,
    spotifyRemoteActive,
    activeDeviceId,
    sdkDeviceId,
  ]);

  const handleNext = useCallback(() => {
    const isInPlaylistSession = Boolean(activePlaylistSessionIdRef.current);

    if (redoStack.length > 0) {
      const nextFromRedo = redoStack[redoStack.length - 1];
      setRedoStack((prev) => prev.slice(0, -1));
      if (nextFromRedo && nextFromRedo.id !== currentTrack.id) {
        const outgoing = currentTrackRef.current;
        if (outgoing && outgoing.id !== EMPTY_BOOT_TRACK.id) {
          setPlayedStack((prev) => {
            const top = prev[prev.length - 1];
            if (top && top.id === outgoing.id) return prev;
            return [...prev.slice(-199), outgoing];
          });
          if (isInPlaylistSession) {
            setPlaylistPlayedStack((prev) => {
              const top = prev[prev.length - 1];
              if (top && top.id === outgoing.id) return prev;
              return [...prev.slice(-199), outgoing];
            });
          }
        }

        if (isInPlaylistSession) {
          activeTrackIdRef.current = nextFromRedo.id;
          setCurrentTrack(nextFromRedo);
          setCurrentTimeSec(0);
          schedulePlaylistNavBuffer(() =>
            executeTrackPlayback(nextFromRedo, true),
          );
          return;
        }

        executeTrackPlayback(nextFromRedo, true);
        return;
      }
    }

    if (queue.length > 0) {
      const [nextTrack, ...rest] = queue;
      setQueue(rest);
      if (isInPlaylistSession) {
        const outgoing = currentTrackRef.current;
        setRedoStack([]);
        if (
          outgoing &&
          outgoing.id !== EMPTY_BOOT_TRACK.id &&
          outgoing.id !== nextTrack.id
        ) {
          setPlayedStack((prev) => {
            const top = prev[prev.length - 1];
            if (top && top.id === outgoing.id) return prev;
            return [...prev.slice(-199), outgoing];
          });
          setPlaylistPlayedStack((prev) => {
            const top = prev[prev.length - 1];
            if (top && top.id === outgoing.id) return prev;
            return [...prev.slice(-199), outgoing];
          });
        }
        activeTrackIdRef.current = nextTrack.id;
        setCurrentTrack(nextTrack);
        setCurrentTimeSec(0);
        schedulePlaylistNavBuffer(() => executeTrackPlayback(nextTrack, true));
        return;
      }
      playTrack(nextTrack);
      return;
    }
    if (tracks.length === 0) return;
    const idx = tracks.findIndex((t) => t.id === currentTrack.id);
    const nextIdx = shuffle
      ? Math.floor(Math.random() * tracks.length)
      : (idx + 1) % tracks.length;
    const candidate = tracks[nextIdx];
    if (!candidate) return;
    if (isInPlaylistSession) {
      const outgoing = currentTrackRef.current;
      setRedoStack([]);
      if (
        outgoing &&
        outgoing.id !== EMPTY_BOOT_TRACK.id &&
        outgoing.id !== candidate.id
      ) {
        setPlayedStack((prev) => {
          const top = prev[prev.length - 1];
          if (top && top.id === outgoing.id) return prev;
          return [...prev.slice(-199), outgoing];
        });
        setPlaylistPlayedStack((prev) => {
          const top = prev[prev.length - 1];
          if (top && top.id === outgoing.id) return prev;
          return [...prev.slice(-199), outgoing];
        });
      }
      activeTrackIdRef.current = candidate.id;
      setCurrentTrack(candidate);
      setCurrentTimeSec(0);
      schedulePlaylistNavBuffer(() => executeTrackPlayback(candidate, true));
      return;
    }
    playTrack(candidate);
  }, [
    redoStack,
    queue,
    shuffle,
    tracks,
    currentTrack.id,
    playTrack,
    executeTrackPlayback,
    schedulePlaylistNavBuffer,
  ]);
  const handleSeek = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(currentTrack.durationSec, sec));
      setCurrentTimeSec(clamped);
      spotifyAnchorRef.current = {
        positionSec: clamped,
        capturedAtMs: performance.now(),
      };
      sonaraAudioEngine.seek(clamped);
      if (spotifyRemoteActive) {
        if (
          sdkDeviceId &&
          activeDeviceId === sdkDeviceId &&
          sdkControllerRef.current
        ) {
          sdkControllerRef.current.seek(clamped * 1000);
        } else {
          controlSpotifyPlayback("seek", {
            positionMs: clamped * 1000,
            deviceId: activeDeviceId || undefined,
          });
        }
      }
    },
    [
      currentTrack.durationSec,
      spotifyRemoteActive,
      activeDeviceId,
      sdkDeviceId,
    ],
  );

  const handlePrev = useCallback(() => {
    if (currentTimeSec > 4) {
      handleSeek(0);
      return;
    }

    const usePlaylistSession = Boolean(activePlaylistSessionId);
    const activeBackStack = usePlaylistSession
      ? playlistPlayedStack
      : playedStack;

    if (activeBackStack.length === 0) {
      handleSeek(0);
      setIsPlaying(true);
      return;
    }

    if (activeBackStack.length > 0) {
      const previousTrack = activeBackStack[activeBackStack.length - 1];
      if (
        activeBackStack.length === 1 &&
        previousTrack &&
        previousTrack.id === currentTrack.id
      ) {
        handleSeek(0);
        setIsPlaying(true);
        return;
      }
      if (usePlaylistSession) {
        setPlaylistPlayedStack((prev) => prev.slice(0, -1));
      } else {
        setPlayedStack((prev) => prev.slice(0, -1));
      }
      if (previousTrack && previousTrack.id !== currentTrack.id) {
        const outgoing = currentTrackRef.current;
        if (outgoing && outgoing.id !== EMPTY_BOOT_TRACK.id) {
          setRedoStack((prev) => {
            const top = prev[prev.length - 1];
            if (top && top.id === outgoing.id) return prev;
            return [...prev.slice(-199), outgoing];
          });
        }

        if (usePlaylistSession) {
          activeTrackIdRef.current = previousTrack.id;
          setCurrentTrack(previousTrack);
          setCurrentTimeSec(0);
          schedulePlaylistNavBuffer(() =>
            executeTrackPlayback(previousTrack, true),
          );
          return;
        }

        executeTrackPlayback(previousTrack, true);
        return;
      }
    }

    if (tracks.length === 0) return;
    const idx = tracks.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = (idx - 1 + tracks.length) % tracks.length;
    const candidate = tracks[prevIdx];
    if (candidate) playTrack(candidate);
  }, [
    currentTimeSec,
    handleSeek,
    activePlaylistSessionId,
    playlistPlayedStack,
    playedStack,
    currentTrack.id,
    tracks,
    playTrack,
    executeTrackPlayback,
    schedulePlaylistNavBuffer,
  ]);
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const playTrackRef = useRef(playTrack);
  playTrackRef.current = playTrack;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;

  // High-precision drift-free playback clock locked to real audio / Spotify SDK / Spotify Connect
  useEffect(() => {
    if (!isPlaying) return;

    let lastTickMs = performance.now();
    let lastRemotePollMs = 0;

    const timer = window.setInterval(() => {
      const now = performance.now();
      const dtSec = Math.min(0.5, Math.max(0, (now - lastTickMs) / 1000));
      lastTickMs = now;

      const snap = sonaraAudioEngine.getPlaybackSnapshot();

      if (snap.kind === "preview") {
        if (snap.isBuffering) {
          return;
        }
        if (snap.currentTimeSec !== null) {
          setCurrentTimeSec(snap.currentTimeSec);
          setSessionMinutes((m) => m + dtSec / 60);
          return;
        }
      }

      if (
        spotifyRemoteActive &&
        sdkDeviceId &&
        activeDeviceId === sdkDeviceId &&
        sdkControllerRef.current
      ) {
        if (now - lastRemotePollMs >= 450) {
          lastRemotePollMs = now;
          sdkControllerRef.current.getPlaybackState().then((st) => {
            if (!st) return;
            spotifyAnchorRef.current = {
              positionSec: st.positionMs / 1000,
              capturedAtMs: performance.now(),
            };
          });
        }
        if (spotifyAnchorRef.current) {
          const interpolated =
            spotifyAnchorRef.current.positionSec +
            (now - spotifyAnchorRef.current.capturedAtMs) / 1000;
          if (
            currentTrack.durationSec > 0 &&
            interpolated >= currentTrack.durationSec - 0.15
          ) {
            spotifyAnchorRef.current = null;
            if (repeat === "one") {
              handleSeek(0);
            } else {
              handleNext();
            }
            return;
          }
          setCurrentTimeSec(
            Math.min(currentTrack.durationSec, Math.max(0, interpolated)),
          );
          setSessionMinutes((m) => m + dtSec / 60);
          return;
        }
      }

      if (spotifyRemoteActive && snap.kind === "idle") {
        if (now - lastRemotePollMs >= 2500) {
          lastRemotePollMs = now;
          fetchSpotifyPlaybackState().then((st) => {
            if (!st) return;
            spotifyAnchorRef.current = {
              positionSec: st.progressMs / 1000,
              capturedAtMs: performance.now(),
            };
          });
        }
        if (spotifyAnchorRef.current) {
          const interpolated =
            spotifyAnchorRef.current.positionSec +
            (now - spotifyAnchorRef.current.capturedAtMs) / 1000;
          if (
            currentTrack.durationSec > 0 &&
            interpolated >= currentTrack.durationSec - 0.15
          ) {
            spotifyAnchorRef.current = null;
            if (repeat === "one") {
              handleSeek(0);
            } else {
              handleNext();
            }
            return;
          }
          setCurrentTimeSec(
            Math.min(currentTrack.durationSec, Math.max(0, interpolated)),
          );
          setSessionMinutes((m) => m + dtSec / 60);
          return;
        }
      }

      setCurrentTimeSec((prev) => {
        const next = prev + dtSec;
        if (next >= currentTrack.durationSec) {
          if (repeat === "one") return 0;
          handleNext();
          return 0;
        }
        return next;
      });
      setSessionMinutes((m) => m + dtSec / 60);
    }, 50);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    currentTrack.durationSec,
    repeat,
    handleNext,
    handleSeek,
    spotifyRemoteActive,
    sdkDeviceId,
    activeDeviceId,
  ]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const pressed = e.code === "Space" ? "Space" : e.key.toLowerCase();
      if (pressed === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (pressed === preferences.shortcuts.playPause) {
        e.preventDefault();
        handleTogglePlay();
      } else if (pressed === preferences.shortcuts.nextTrack) {
        e.preventDefault();
        handleNext();
      } else if (pressed === preferences.shortcuts.prevTrack) {
        e.preventDefault();
        handlePrev();
      } else if (pressed === preferences.shortcuts.toggleMute) {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (pressed === preferences.shortcuts.toggleQueue) {
        e.preventDefault();
        setQueueOpen((q) => !q);
      } else if (pressed === preferences.shortcuts.toggleFullscreen) {
        e.preventDefault();
        setPlayerExpanded((f) => !f);
      } else if (pressed === preferences.shortcuts.openLyrics) {
        e.preventDefault();
        setActiveSection("lyrics");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preferences.shortcuts, handleTogglePlay, handleNext, handlePrev]);

  const activeLyricLine = useMemo(() => {
    if (lyrics.status !== "synchronized") return null;
    const idx = findActiveLyricIndex(
      lyrics.lines,
      currentTimeSec,
      activeSyncOffsetSec,
    );
    return idx >= 0 ? lyrics.lines[idx] : null;
  }, [lyrics, currentTimeSec, activeSyncOffsetSec]);

  const toggleLike = (trackId: string, track?: Track) => {
    if (track) registerTracks([track]);
    setLikedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const handleRandomDiscovery = () => {
    if (tracks.length === 0) return;
    const candidates = tracks.filter((t) => t.id !== currentTrack.id);
    const pick =
      candidates[Math.floor(Math.random() * candidates.length)] || tracks[0];
    if (pick) playTrack(pick);
  };

  const handleUpdatePreferences = (patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  };

  // Theme CRUD
  const handleSelectTheme = (id: string) => {
    setActiveThemeId(id);
    setThemeOverrides({});
  };

  const handleUpdateActiveTheme = (patch: Partial<ThemeConfig>) => {
    setThemeOverrides((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveNewTheme = async (name: string) => {
    const created: ThemeConfig = sanitizeThemeConfig(
      {
        ...activeTheme,
        id: `theme-${Date.now()}`,
        name,
        isBuiltIn: false,
      },
      BUILTIN_THEMES[0],
    );
    setCustomThemes((prev) => [...prev, created]);
    setActiveThemeId(created.id);
    setThemeOverrides({});
    if (firebaseUser) {
      try {
        await saveCloudTheme(firebaseUser.uid, created);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  const handleDuplicateTheme = async (theme: ThemeConfig) => {
    const copy: ThemeConfig = sanitizeThemeConfig(
      {
        ...theme,
        id: `theme-${Date.now()}`,
        name: `${theme.name} Copy`.slice(0, 60),
        isBuiltIn: false,
      },
      BUILTIN_THEMES[0],
    );
    setCustomThemes((prev) => [...prev, copy]);
    setActiveThemeId(copy.id);
    setThemeOverrides({});
    if (firebaseUser) {
      try {
        await saveCloudTheme(firebaseUser.uid, copy);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  const handleDeleteTheme = async (id: string) => {
    setCustomThemes((prev) => prev.filter((t) => t.id !== id));
    if (activeThemeId === id) {
      setActiveThemeId(BUILTIN_THEMES[0].id);
      setThemeOverrides({});
    }
    if (firebaseUser) {
      try {
        await deleteCloudTheme(firebaseUser.uid, id);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  const handleImportTheme = async (theme: ThemeConfig) => {
    setCustomThemes((prev) => [...prev, theme]);
    setActiveThemeId(theme.id);
    setThemeOverrides({});
    if (firebaseUser) {
      try {
        await saveCloudTheme(firebaseUser.uid, theme);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  // EQ Profile Save
  const handleSaveEqProfile = async (name: string) => {
    const created: EqProfile = {
      id: `eq-${Date.now()}`,
      name: name.slice(0, 60),
      bands: eqBands.slice(),
      bass: eqBass,
      mids: eqMids,
      treble: eqTreble,
      isBuiltIn: false,
    };
    setCustomEqProfiles((prev) => [...prev, created]);
    setActiveEqId(created.id);
    if (firebaseUser) {
      try {
        await saveCloudEqProfile(firebaseUser.uid, created);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  // Playlist / Collection Creation
  const handleCreateCollection = async (
    name: string,
    description: string,
    trackIds: string[],
  ) => {
    const created: Playlist = {
      id: `col-${Date.now()}`,
      name: name.slice(0, 80),
      description: description.slice(0, 240),
      curator: profile.displayName,
      artworkUrl:
        tracks.find((t) => trackIds.includes(t.id))?.artworkUrl ||
        currentTrack.artworkUrl,
      accentHex: activeTheme.accentColor,
      trackIds: trackIds.slice(0, 1000),
      source: "custom",
    };
    setPlaylists((prev) => [...prev, created]);
    setSelectedPlaylistId(created.id);
    if (firebaseUser) {
      try {
        await saveCloudCollection(firebaseUser.uid, created);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  const handleAddTrackToPlaylist = async (
    playlistId: string,
    trackId: string,
  ) => {
    let updatedTarget: Playlist | null = null;
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId || pl.trackIds.includes(trackId)) return pl;
        updatedTarget = {
          ...pl,
          trackIds: [...pl.trackIds, trackId].slice(0, 100),
        };
        return updatedTarget;
      }),
    );
    if (firebaseUser && updatedTarget) {
      try {
        await saveCloudCollection(firebaseUser.uid, updatedTarget);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  const handleRemoveTrackFromPlaylist = async (
    playlistId: string,
    trackId: string,
  ) => {
    let updatedTarget: Playlist | null = null;
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        updatedTarget = {
          ...pl,
          trackIds: pl.trackIds.filter((id) => id !== trackId),
        };
        return updatedTarget;
      }),
    );
    if (firebaseUser && updatedTarget) {
      try {
        await saveCloudCollection(firebaseUser.uid, updatedTarget);
      } catch {
        // Handled by cloudSync
      }
    }
  };

  return (
    <div
      data-state={isPlaying ? "playing" : "paused"}
      className="h-screen flex flex-col overflow-hidden bg-[var(--sonara-bg)] text-[var(--sonara-text)]"
    >
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar
          activeSection={activeSection}
          onSelect={setActiveSection}
          position={preferences.sidebarPosition}
          spotifyStatus={spotifyStatus}
          spotifyPlaylists={playlists.filter((p) => p.source === "spotify")}
          selectedPlaylistId={selectedPlaylistId}
          onOpenPlaylist={(plId) => handleOpenPlaylist(plId)}
          onOpenConnect={() => setOnboardingOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Clean Single-Row Workspace Top Bar */}
          <header className="h-16 px-4 sm:px-8 border-b border-[var(--sonara-border)] flex items-center justify-between gap-4 shrink-0 sonara-glass">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-display text-sm font-medium text-[var(--sonara-text-muted)] truncate">
                SONARA /{" "}
                <span className="text-[var(--sonara-text)]">
                  {SECTION_LABELS[activeSection]}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveSection("search")}
                aria-label="Go to Search"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sonara-border)] bg-[var(--sonara-surface)] text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] flex items-center gap-2 whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Search catalog</span>
              </button>

              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                className="p-2 rounded-lg text-[var(--sonara-text-muted)] hover:text-[var(--sonara-text)] hover:bg-[var(--sonara-surface-elevated)]"
              >
                <Keyboard className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Main Scrollable Viewport with smooth section transitions */}
          <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
            <div
              key={activeSection}
              className={`max-w-7xl mx-auto ${preferences.animationsEnabled ? "sonara-animate-enter" : ""}`}
            >
              {activeSection === "home" && (
                <HomeView
                  greetingName={profile.displayName.split(" ")[0]}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  currentTimeSec={currentTimeSec}
                  tracks={tracks}
                  playlists={playlists}
                  history={history}
                  favoriteGenres={profile.favoriteGenres}
                  likedTrackIds={likedTrackIds}
                  preferences={preferences}
                  artworkShape={preferences.artworkShape}
                  activeLyricLine={activeLyricLine}
                  spotifyConfigured={spotifyStatus.configured}
                  onPlayTrack={playTrack}
                  onPlayTrackList={(list) => {
                    if (list.length === 0) return;
                    registerTracks(list);
                    playTrack(list[0]);
                    if (list.length > 1) {
                      setQueue((prev) => [...list.slice(1), ...prev]);
                    }
                  }}
                  onSaveGenrePlaylist={(mix) => {
                    registerTracks(mix.tracks);
                    handleCreateCollection(
                      mix.title,
                      mix.description,
                      mix.trackIds,
                    );
                  }}
                  onOpenGenrePlaylist={(mix) => {
                    registerTracks(mix.tracks);
                    const playlistObj: Playlist = {
                      id: mix.id,
                      name: mix.title,
                      description: mix.description,
                      curator: "SONARA Rotation",
                      artworkUrl: mix.artworkUrl,
                      accentHex: mix.accentHex,
                      trackIds: mix.trackIds,
                      totalTracks: mix.tracks.length,
                      source: "sonara",
                    };
                    setPlaylists((prev) => {
                      const exists = prev.some((p) => p.id === mix.id);
                      return exists
                        ? prev.map((p) => (p.id === mix.id ? playlistObj : p))
                        : [playlistObj, ...prev];
                    });
                    setPlaylistLoadError(null);
                    setSelectedPlaylistId(mix.id);
                    setActiveSection("playlists");
                  }}
                  onRegisterTracks={registerTracks}
                  onTogglePlay={handleTogglePlay}
                  onSeek={handleSeek}
                  onChangeLayout={(layout) =>
                    handleUpdatePreferences({ playerLayout: layout })
                  }
                  onAddToQueue={(trk) => {
                    registerTracks([trk]);
                    setQueue((prev) => [...prev, trk]);
                  }}
                  onToggleLike={toggleLike}
                  onOpenPlaylist={(plId) => {
                    setSelectedPlaylistId(plId);
                    setActiveSection("playlists");
                  }}
                  onOpenLyrics={() => setActiveSection("lyrics")}
                  onExpandPlayer={() => setPlayerExpanded(true)}
                  onRandomDiscovery={handleRandomDiscovery}
                  onOpenContextMenu={(e, trk) => {
                    e.preventDefault();
                    registerTracks([trk]);
                    setContextMenu({ x: e.clientX, y: e.clientY, track: trk });
                  }}
                />
              )}

              {activeSection === "search" && (
                <SearchView
                  tracks={tracks}
                  albums={albums}
                  artists={artists}
                  playlists={playlists}
                  likedTrackIds={likedTrackIds}
                  artworkShape={preferences.artworkShape}
                  spotifyConfigured={spotifyStatus.configured}
                  spotifyConnected={spotifyStatus.connected}
                  onOpenSpotifyConnect={() => setOnboardingOpen(true)}
                  onPlayTrack={playTrack}
                  onAddToQueue={(trk) => {
                    registerTracks([trk]);
                    setQueue((prev) => [...prev, trk]);
                  }}
                  onToggleLike={toggleLike}
                  onOpenPlaylist={handleOpenPlaylist}
                  onOpenContextMenu={(e, trk) => {
                    e.preventDefault();
                    registerTracks([trk]);
                    setContextMenu({ x: e.clientX, y: e.clientY, track: trk });
                  }}
                />
              )}

              {activeSection === "discover" && (
                <DiscoverView
                  tracks={tracks}
                  albums={albums}
                  playlists={playlists}
                  artists={artists}
                  currentTrack={currentTrack}
                  artworkShape={preferences.artworkShape}
                  onPlayTrack={playTrack}
                  onOpenArtist={handleOpenArtist}
                  onOpenPlaylist={handleOpenPlaylist}
                  onAddToQueue={(trk) => setQueue((prev) => [...prev, trk])}
                  onRandomDiscovery={handleRandomDiscovery}
                />
              )}

              {activeSection === "library" && (
                <LibraryView
                  tracks={tracks}
                  albums={albums}
                  artists={artists}
                  playlists={playlists}
                  likedTrackIds={likedTrackIds}
                  history={history}
                  preferences={preferences}
                  artworkShape={preferences.artworkShape}
                  spotifyConnected={spotifyStatus.connected}
                  onConnectSpotify={() => setOnboardingOpen(true)}
                  onPlayTrack={playTrack}
                  onAddToQueue={(trk) => setQueue((prev) => [...prev, trk])}
                  onToggleLike={toggleLike}
                  onOpenPlaylist={(plId) => handleOpenPlaylist(plId)}
                  onUpdatePreferences={handleUpdatePreferences}
                />
              )}

              {activeSection === "playlists" && (
                <PlaylistsView
                  playlists={playlists}
                  tracks={tracks}
                  likedTrackIds={likedTrackIds}
                  selectedPlaylistId={selectedPlaylistId}
                  artworkShape={preferences.artworkShape}
                  spotifyStatus={spotifyStatus}
                  loadingPlaylistId={loadingPlaylistId}
                  playlistLoadError={playlistLoadError}
                  refreshingSpotify={refreshingSpotify}
                  onSelectPlaylist={(id) => {
                    setPlaylistLoadError(null);
                    setSelectedPlaylistId(id);
                  }}
                  onLoadSpotifyPlaylistTracks={handleLoadSpotifyPlaylistTracks}
                  onImportSpotifyPlaylist={handleImportSpotifyPlaylist}
                  onRefreshSpotify={refreshSpotifyState}
                  onConnectSpotify={() => setOnboardingOpen(true)}
                  onPlayTrack={playTrack}
                  onAddToQueue={(trk) => {
                    registerTracks([trk]);
                    setQueue((prev) => [...prev, trk]);
                  }}
                  onToggleLike={toggleLike}
                  onQueuePlaylist={(list, shouldShuffle) => {
                    if (list.length === 0) return;
                    registerTracks(list);
                    if (shouldShuffle) {
                      const shuffled = shuffleTracks(list);
                      setShuffle(true);
                      playTrack(shuffled[0]);
                      setQueue(shuffled.slice(1));
                    } else {
                      setQueue((prev) => [...prev, ...list]);
                    }
                  }}
                  onCreatePlaylist={(name, desc) =>
                    handleCreateCollection(name, desc, [currentTrack.id])
                  }
                  onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                  onOpenContextMenu={(e, trk) => {
                    e.preventDefault();
                    registerTracks([trk]);
                    setContextMenu({ x: e.clientX, y: e.clientY, track: trk });
                  }}
                />
              )}

              {activeSection === "artist" && selectedArtist && (
                <ArtistView
                  artist={
                    artists.find((a) => a.id === selectedArtist.id) ||
                    selectedArtist
                  }
                  initialAlbum={selectedAlbum}
                  tracks={tracks}
                  albums={albums}
                  currentTrackId={currentTrack.id}
                  likedTrackIds={likedTrackIds}
                  artworkShape={preferences.artworkShape}
                  spotifyConfigured={spotifyStatus.configured}
                  onBack={() => setActiveSection(previousSection)}
                  onPlayTrack={playTrack}
                  onPlayTrackList={(list, shouldShuffle) => {
                    if (list.length === 0) return;
                    registerTracks(list);
                    if (shouldShuffle) {
                      const shuffled = shuffleTracks(list);
                      setShuffle(true);
                      playTrack(shuffled[0]);
                      setQueue(shuffled.slice(1));
                    } else {
                      playTrack(list[0]);
                      if (list.length > 1) {
                        setQueue((prev) => [...list.slice(1), ...prev]);
                      }
                    }
                  }}
                  onAddToQueue={(trk) => {
                    registerTracks([trk]);
                    setQueue((prev) => [...prev, trk]);
                  }}
                  onToggleLike={toggleLike}
                  onRegisterTracks={registerTracks}
                  onToggleFollow={(artistId) => {
                    setArtists((prev) =>
                      prev.map((a) =>
                        a.id === artistId ? { ...a, followed: !a.followed } : a,
                      ),
                    );
                  }}
                  onOpenContextMenu={(e, trk) => {
                    e.preventDefault();
                    registerTracks([trk]);
                    setContextMenu({ x: e.clientX, y: e.clientY, track: trk });
                  }}
                />
              )}

              {activeSection === "lyrics" && (
                <LiveLyricsView
                  track={currentTrack}
                  lyrics={lyrics}
                  loading={lyricsLoading}
                  isPlaying={isPlaying}
                  currentTimeSec={currentTimeSec}
                  syncOffsetSec={activeSyncOffsetSec}
                  playbackSourceKind={playbackSourceKind}
                  preferences={preferences}
                  onSeek={handleSeek}
                  onTogglePlay={handleTogglePlay}
                  onNext={handleNext}
                  onPrev={handlePrev}
                  onChangeSyncOffset={handleChangeSyncOffset}
                  onUpdatePreferences={handleUpdatePreferences}
                />
              )}

              {activeSection === "visualizer" && (
                <VisualizerView
                  track={currentTrack}
                  isPlaying={isPlaying}
                  currentTimeSec={currentTimeSec}
                  activeLyricLine={activeLyricLine}
                  preferences={preferences}
                  accentColor={activeTheme.accentColor}
                  spotifyRemoteActive={spotifyRemoteActive}
                  onUpdatePreferences={handleUpdatePreferences}
                  onTogglePlay={handleTogglePlay}
                />
              )}

              {activeSection === "audio" && (
                <AudioSettingsView
                  activeTrack={currentTrack}
                  eqProfiles={allEqProfiles}
                  activeEqId={activeEqId}
                  bands={eqBands}
                  bass={eqBass}
                  mids={eqMids}
                  treble={eqTreble}
                  preferences={preferences}
                  spotifyRemoteActive={spotifyRemoteActive}
                  onSelectEqProfile={(prof) => {
                    setActiveEqId(prof.id);
                    setEqBands(prof.bands.slice());
                    setEqBass(prof.bass);
                    setEqMids(prof.mids);
                    setEqTreble(prof.treble);
                  }}
                  onUpdateBand={(idx, val) => {
                    setActiveEqId("custom-live");
                    setEqBands((prev) =>
                      prev.map((b, i) => (i === idx ? val : b)),
                    );
                  }}
                  onUpdateMacros={(patch) => {
                    setActiveEqId("custom-live");
                    if (typeof patch.bass === "number") setEqBass(patch.bass);
                    if (typeof patch.mids === "number") setEqMids(patch.mids);
                    if (typeof patch.treble === "number")
                      setEqTreble(patch.treble);
                  }}
                  onResetEq={() => {
                    setActiveEqId("eq-flat");
                    setEqBands(Array(10).fill(0));
                    setEqBass(0);
                    setEqMids(0);
                    setEqTreble(0);
                  }}
                  onSaveEqProfile={handleSaveEqProfile}
                  onUpdatePreferences={handleUpdatePreferences}
                />
              )}

              {activeSection === "themes" && (
                <ThemeEditorView
                  themes={allThemes}
                  activeTheme={activeTheme}
                  preferences={preferences}
                  onSelectTheme={handleSelectTheme}
                  onUpdateActiveTheme={handleUpdateActiveTheme}
                  onSaveNewTheme={handleSaveNewTheme}
                  onDuplicateTheme={handleDuplicateTheme}
                  onDeleteTheme={handleDeleteTheme}
                  onImportTheme={handleImportTheme}
                  onUpdatePreferences={handleUpdatePreferences}
                  onOpenFullScreenPlayer={() => setPlayerExpanded(true)}
                />
              )}

              {activeSection === "profile" && (
                <ProfileView
                  profile={profile}
                  firebaseUser={firebaseUser}
                  cloudSyncStatus={cloudSyncStatus}
                  spotifyStatus={spotifyStatus}
                  spotifyConnecting={spotifyConnecting}
                  spotifyError={spotifyError}
                  likedTrackIds={likedTrackIds}
                  likedCount={likedTrackIds.size}
                  customThemeCount={customThemes.length}
                  themes={allThemes}
                  activeThemeId={activeTheme.id}
                  sessionMinutes={sessionMinutes}
                  tracksPlayedCount={tracksPlayedCount}
                  history={history}
                  allTracks={tracks}
                  onSaveProfile={setProfile}
                  onSelectTheme={handleSelectTheme}
                  onSignInGoogle={() => signInWithGoogle().catch(() => {})}
                  onSignOutGoogle={() => signOutFirebase().catch(() => {})}
                  onConnectSpotify={handleConnectSpotify}
                  onDisconnectSpotify={handleDisconnectSpotify}
                  onPlayTrack={playTrack}
                  onResetSongDna={handleResetSongDna}
                />
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Always-Accessible Ultimate Music Player */}
      <MusicPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        currentTimeSec={currentTimeSec}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeat={repeat}
        liked={likedTrackIds.has(currentTrack.id)}
        layoutMode={preferences.playerLayout}
        miniPosition={preferences.miniPlayerPosition}
        artworkShape={preferences.artworkShape}
        dynamicArtworkBg={preferences.dynamicArtworkBg}
        queueCount={queue.length}
        expanded={playerExpanded}
        devices={spotifyDevices}
        activeDeviceId={activeDeviceId}
        spotifyConnected={spotifyStatus.connected}
        playbackSourceKind={playbackSourceKind}
        spotifyPlaybackNotice={spotifyPlaybackNotice}
        activeLyricLine={activeLyricLine}
        onTogglePlay={handleTogglePlay}
        onNext={handleNext}
        onPrev={handlePrev}
        onSeek={handleSeek}
        onVolumeChange={(v) => {
          setVolume(v);
          setMuted(v === 0);
          if (spotifyRemoteActive) {
            controlSpotifyPlayback("volume", { volumePercent: v * 100 });
          }
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
        }
        onToggleLike={() => toggleLike(currentTrack.id)}
        onChangeLayout={(layout) =>
          handleUpdatePreferences({ playerLayout: layout })
        }
        onToggleExpand={() => setPlayerExpanded((e) => !e)}
        onToggleQueue={() => setQueueOpen((q) => !q)}
        onOpenLyrics={() => setActiveSection("lyrics")}
        onSelectDevice={(id) => {
          setActiveDeviceId(id);
          setSpotifyPlaybackNotice(null);
          if (id !== "sonara-web") {
            sonaraAudioEngine.stopAll();
            transferSpotifyPlayback(id, false).catch(() => {});
          } else {
            sdkControllerRef.current?.pause();
          }
        }}
        onRefreshDevices={async () => {
          const devices = await fetchSpotifyDevices();
          setSpotifyDevices((prev) => {
            const sdkEntry = prev.find((d) => d.id === sdkDeviceId);
            const filtered = devices.filter((d) => d.id !== sdkDeviceId);
            return sdkEntry ? [sdkEntry, ...filtered] : filtered;
          });
          const preferred = devices.find((d) => d.is_active) || devices[0];
          if (preferred && activeDeviceId === "sonara-web") {
            setActiveDeviceId(preferred.id);
            setSpotifyPlaybackNotice(null);
          }
        }}
      />

      {/* Slide-over Queue & Listening History Drawer */}
      <QueueDrawer
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        currentTrack={currentTrack}
        queue={queue}
        allTracks={tracks}
        history={history}
        sessionMinutes={sessionMinutes}
        tracksPlayedCount={tracksPlayedCount}
        onPlayTrack={playTrack}
        onReorderQueue={(from, to) =>
          setQueue((prev) => reorderQueue(prev, from, to))
        }
        onRemoveFromQueue={(idx) =>
          setQueue((prev) => prev.filter((_, i) => i !== idx))
        }
        onAddToQueue={(trk) => setQueue((prev) => [...prev, trk])}
        onReshuffleQueue={handleReshuffleQueue}
        onClearQueue={() => setQueue([])}
        onSaveQueueAsPlaylist={(name) =>
          handleCreateCollection(name, "Saved from SONARA Playback Queue", [
            currentTrack.id,
            ...queue.map((t) => t.id),
          ])
        }
      />

      {/* Onboarding & Music Services Walkthrough */}
      <OnboardingModal
        open={onboardingOpen}
        spotifyStatus={spotifyStatus}
        spotifyConnecting={spotifyConnecting}
        spotifyError={spotifyError}
        onConnectSpotify={handleConnectSpotify}
        onContinueDemo={() => setOnboardingOpen(false)}
      />

      {/* Keyboard Shortcuts Modal */}
      <ShortcutsModal
        open={shortcutsOpen}
        shortcuts={preferences.shortcuts}
        onUpdateShortcuts={(next) =>
          handleUpdatePreferences({ shortcuts: next })
        }
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Track Context Menu */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          track={contextMenu.track}
          liked={likedTrackIds.has(contextMenu.track.id)}
          customPlaylists={playlists.filter((p) => p.source === "custom")}
          onPlayNow={() => playTrack(contextMenu.track)}
          onPlayNext={() => setQueue((prev) => [contextMenu.track, ...prev])}
          onAddToQueue={() => setQueue((prev) => [...prev, contextMenu.track])}
          onAddToPlaylist={(plId) =>
            handleAddTrackToPlaylist(plId, contextMenu.track.id)
          }
          onToggleLike={() => toggleLike(contextMenu.track.id)}
          onOpenLyrics={() => {
            playTrack(contextMenu.track);
            setActiveSection("lyrics");
          }}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SonaraWorkspace />
    </ErrorBoundary>
  );
}
