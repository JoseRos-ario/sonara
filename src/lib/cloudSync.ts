import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  EqProfile,
  Playlist,
  ThemeConfig,
  UserPreferences,
  UserProfileData,
} from '../types/music';
import { BUILTIN_THEMES } from '../data/catalog';
import { sanitizeThemeConfig } from '../utils/musicLogic';

const LOCAL_STORAGE_KEY = 'sonara_workspace_state_v1';

export interface PersistedLocalState {
  profile: UserProfileData;
  activeThemeId: string;
  themeOverrides?: Partial<ThemeConfig>;
  customThemes: ThemeConfig[];
  customEqProfiles: EqProfile[];
  customCollections: Playlist[];
  likedTrackIds: string[];
  preferences: UserPreferences;
  onboardingDismissed: boolean;
}

export function loadLocalState(): Partial<PersistedLocalState> | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedLocalState>;
  } catch {
    return null;
  }
}

export function saveLocalState(state: PersistedLocalState): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadCloudWorkspace(uid: string): Promise<{
  profile?: UserProfileData;
  activeThemeId?: string;
  preferences?: Partial<UserPreferences>;
  customThemes: ThemeConfig[];
  customEqProfiles: EqProfile[];
  customCollections: Playlist[];
} | null> {
  const userPath = `users/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) return null;

    const userData = userSnap.data() as {
      displayName?: string;
      bio?: string;
      avatarUrl?: string;
      favoriteGenres?: string[];
      favoriteArtists?: string[];
      activeThemeId?: string;
      preferences?: Partial<UserPreferences>;
    };

    const [themesSnap, eqSnap, colSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'themes'), where('ownerId', '==', uid), limit(30))),
      getDocs(query(collection(db, 'users', uid, 'eqProfiles'), where('ownerId', '==', uid), limit(25))),
      getDocs(query(collection(db, 'users', uid, 'collections'), where('ownerId', '==', uid), limit(30))),
    ]);

    const customThemes: ThemeConfig[] = themesSnap.docs.map((d) => {
      const data = d.data() as Partial<ThemeConfig>;
      return sanitizeThemeConfig({ ...data, id: d.id, isBuiltIn: false }, BUILTIN_THEMES[0]);
    });

    const customEqProfiles: EqProfile[] = eqSnap.docs.map((d) => {
      const data = d.data() as Partial<EqProfile>;
      return {
        id: d.id,
        name: (data.name || 'Custom EQ').slice(0, 60),
        bands: Array.isArray(data.bands) && data.bands.length === 10 ? data.bands.map(Number) : Array(10).fill(0),
        bass: Number(data.bass ?? 0),
        mids: Number(data.mids ?? 0),
        treble: Number(data.treble ?? 0),
        isBuiltIn: false,
      };
    });

    const customCollections: Playlist[] = colSnap.docs.map((d) => {
      const data = d.data() as { name?: string; description?: string; trackIds?: string[] };
      return {
        id: d.id,
        name: (data.name || 'Saved Collection').slice(0, 80),
        description: (data.description || 'Synced from SONARA cloud').slice(0, 240),
        curator: userData.displayName || 'You',
        artworkUrl: userData.avatarUrl || '',
        accentHex: '#FF4D00',
        trackIds: Array.isArray(data.trackIds) ? data.trackIds.slice(0, 100) : [],
        source: 'custom',
      };
    });

    return {
      profile: {
        displayName: userData.displayName || 'Listener',
        bio: userData.bio || '',
        avatarUrl: userData.avatarUrl || '',
        favoriteGenres: Array.isArray(userData.favoriteGenres) ? userData.favoriteGenres : [],
        favoriteArtists: Array.isArray(userData.favoriteArtists) ? userData.favoriteArtists : [],
      },
      activeThemeId: userData.activeThemeId,
      preferences: userData.preferences,
      customThemes,
      customEqProfiles,
      customCollections,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

export async function saveCloudUserProfile(
  uid: string,
  profile: UserProfileData,
  activeThemeId: string,
  preferences: UserPreferences,
): Promise<void> {
  const ref = doc(db, 'users', uid);
  const path = `users/${uid}`;
  const safeThemeId = activeThemeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'studio-graphite';

  const basePayload = {
    displayName: (profile.displayName || 'Listener').trim().slice(0, 80) || 'Listener',
    bio: (profile.bio || '').slice(0, 280),
    avatarUrl: (profile.avatarUrl || '').slice(0, 512),
    favoriteGenres: profile.favoriteGenres.slice(0, 10),
    favoriteArtists: profile.favoriteArtists.slice(0, 12),
    activeThemeId: safeThemeId,
    preferences,
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, basePayload);
    } else {
      await setDoc(ref, {
        uid,
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudTheme(uid: string, theme: ThemeConfig): Promise<void> {
  const safe = sanitizeThemeConfig(theme, BUILTIN_THEMES[0]);
  const path = `users/${uid}/themes/${safe.id}`;
  const ref = doc(db, 'users', uid, 'themes', safe.id);
  try {
    const existing = await getDoc(ref);
    const fields = {
      name: safe.name,
      mode: safe.mode,
      accentColor: safe.accentColor,
      bgColor: safe.bgColor,
      surfaceColor: safe.surfaceColor,
      glassOpacity: safe.glassOpacity,
      blurIntensity: safe.blurIntensity,
      cornerRadius: safe.cornerRadius,
      cardShape: safe.cardShape,
      fontFamily: safe.fontFamily,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, fields);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudTheme(uid: string, themeId: string): Promise<void> {
  const safeId = themeId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `users/${uid}/themes/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'themes', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCloudEqProfile(uid: string, eq: EqProfile): Promise<void> {
  const safeId = eq.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `eq-${Date.now()}`;
  const path = `users/${uid}/eqProfiles/${safeId}`;
  const ref = doc(db, 'users', uid, 'eqProfiles', safeId);
  const fields = {
    name: eq.name.trim().slice(0, 60) || 'Custom EQ',
    bands: eq.bands.slice(0, 10).map((b) => Math.max(-12, Math.min(12, Number(b) || 0))),
    bass: Math.max(-12, Math.min(12, Number(eq.bass) || 0)),
    mids: Math.max(-12, Math.min(12, Number(eq.mids) || 0)),
    treble: Math.max(-12, Math.min(12, Number(eq.treble) || 0)),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, fields);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudCollection(uid: string, playlist: Playlist): Promise<void> {
  const safeId = playlist.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `col-${Date.now()}`;
  const path = `users/${uid}/collections/${safeId}`;
  const ref = doc(db, 'users', uid, 'collections', safeId);
  const fields = {
    name: playlist.name.trim().slice(0, 80) || 'Untitled Collection',
    description: (playlist.description || '').slice(0, 240),
    trackIds: playlist.trackIds.slice(0, 100),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, fields);
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
