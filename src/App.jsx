import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Navbar from './components/Navbar';
import HeroPlayer from './components/HeroPlayer';
import TrackList from './components/TrackList';
import MiniPlayerBar from './components/MiniPlayerBar';
import DriveLocationModal from './components/DriveLocationModal';
import AboutModal from './components/AboutModal';
import { useGoogleDriveAuth } from './hooks/useGoogleDriveAuth';
import { useAudioPlayback } from './hooks/useAudioPlayback';
import { DEFAULT_DEMO_TRACKS } from './utils/demoTracks';
import {
  fetchDriveAudioFiles,
  revokeAudioStream,
  extractDriveFolderId,
  parseAudioFileMetadata,
} from './services/driveService';
import {
  preloadTrack,
  getTrackAudioUrl,
  getCachedBlobUrl,
  evictOldBlobs,
  abortPreloadsExcept,
  clearAudioCache,
} from './services/audioPreloader';
import './App.css';

const DEFAULT_LOCATIONS_KEY = 'sonic_drive_locations_v2';
const ACTIVE_LOCATION_KEY = 'sonic_active_location_id_v2';
const FAVORITES_STORAGE_KEY = 'qawwali_favorites';
const CACHED_TRACKS_KEY = 'qw_cached_drive_tracks_v1';
const ACTIVE_TRACK_ID_KEY = 'qw_active_track_id_v1';
const DRIVE_API_KEY = import.meta.env.VITE_GOOGLE_API_KEY || '';
const HAS_PUBLIC_DRIVE_KEY = Boolean(DRIVE_API_KEY);
const EVERGREEN_FOLDER_ID = '1JlFZ-fhyX84Y4n2Lix-2Ns925LqcWPYY';
const GHAZALS_FOLDER_ID = '18Ul-XD83Mj4SvYrV90FpVaH2j1VCSJW1';
const EVERGREEN_DEFAULT_MIGRATED_KEY = 'mz_evergreen_default_v1';

function getBuiltinLocations(defaultFolderId) {
  return [
    {
      id: 'loc-evergreen',
      name: 'Evergreen',
      folderId: EVERGREEN_FOLDER_ID,
      isDefault: true,
    },
    {
      id: 'loc-default',
      name: 'Nusrat Saab',
      folderId: defaultFolderId,
      isDefault: true,
    },
    {
      id: 'loc-ghazals',
      name: 'Ghazals for sukoon',
      folderId: GHAZALS_FOLDER_ID,
      isDefault: true,
    },
  ];
}

function normalizeCachedDriveTrack(track) {
  if (!track) return track;
  const { artistName, songName } = parseAudioFileMetadata(track.name || track.title);
  return {
    ...track,
    title: songName,
    artist: artistName,
    album: track.album && track.album !== 'The Legend' ? track.album : '',
    genre: '',
    year: '',
    duration: typeof track.duration === 'number' && track.duration > 0 ? track.duration : 0,
    cover: '/music-icon.png',
  };
}

export default function App() {
  // Navigation tabs: 'home' | 'explore' | 'library'
  const [activeTab, setActiveTab] = useState('home');

  // Search query state shared between Navbar and TrackList
  const [searchQuery, setSearchQuery] = useState('');

  // About modal visibility
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);

  // Favorites state persisted in localStorage
  const [favorites, setFavorites] = useState(() => {
    try {
      const saved = localStorage.getItem(FAVORITES_STORAGE_KEY);
      if (saved) return new Set(JSON.parse(saved));
    } catch (e) {
      console.warn('Failed to parse favorites:', e);
    }
    return new Set(['demo-tere-ishq']);
  });

  const handleToggleFavorite = useCallback((trackId) => {
    if (!trackId) return;
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...next]));
      } catch (e) {
        console.warn('Failed to save favorites:', e);
      }
      return next;
    });
  }, []);

  // Drive locations state (persisted in localStorage, seeded with built-in folders)
  const [locations, setLocations] = useState(() => {
    const envFolder = import.meta.env.VITE_FOLDER_ID;
    const defaultFolderId = extractDriveFolderId(envFolder || '1nx4Kh9RYMbz-oveDzui8k74t0NrjAK3w');
    const builtins = getBuiltinLocations(defaultFolderId);

    try {
      const saved = localStorage.getItem(DEFAULT_LOCATIONS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          let changed = false;
          // Remove legacy duplicate loc-chill and rename legacy "My Drive Music" -> "Nusrat Saab"
          const cleaned = parsed
            .filter((l) => {
              const isDup = l.id === 'loc-chill' && l.folderId === defaultFolderId;
              if (isDup) changed = true;
              return !isDup;
            })
            .map((l) => {
              if (l.id === 'loc-default' && l.name === 'My Drive Music') {
                changed = true;
                return { ...l, name: 'Nusrat Saab' };
              }
              return l;
            });
          const merged = [...cleaned];
          for (const builtin of builtins) {
            if (!merged.some((l) => l.folderId === builtin.folderId)) {
              merged.push(builtin);
              changed = true;
            }
          }
          if (changed) {
            localStorage.setItem(DEFAULT_LOCATIONS_KEY, JSON.stringify(merged));
          }
          return merged;
        }
      }
    } catch (e) {
      console.warn('Failed to parse saved locations:', e);
    }
    return builtins;
  });

  const [activeLocationId, setActiveLocationId] = useState(() => {
    try {
      const migrated = localStorage.getItem(EVERGREEN_DEFAULT_MIGRATED_KEY) === '1';
      const savedActive = localStorage.getItem(ACTIVE_LOCATION_KEY);
      if (!migrated) {
        localStorage.setItem(EVERGREEN_DEFAULT_MIGRATED_KEY, '1');
        if (!savedActive || savedActive === 'loc-default') {
          localStorage.setItem(ACTIVE_LOCATION_KEY, 'loc-evergreen');
          localStorage.removeItem(CACHED_TRACKS_KEY);
          localStorage.removeItem(ACTIVE_TRACK_ID_KEY);
          return 'loc-evergreen';
        }
      }
      return savedActive || 'loc-evergreen';
    } catch {
      return 'loc-evergreen';
    }
  });

  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);

  // Derive active folder ID from active location
  const activeLocation = useMemo(() => {
    return locations.find((l) => l.id === activeLocationId) || locations[0] || null;
  }, [locations, activeLocationId]);

  const activeFolderId = activeLocation?.folderId || '';

  // Google Drive Authentication (optional; public Drive folders work via API key or zero-key proxy)
  const {
    token,
    isAuthenticated,
    isLoading: isAuthLoading,
    error: authError,
    login,
    logout,
  } = useGoogleDriveAuth();

  const hasPublicDriveAccess = HAS_PUBLIC_DRIVE_KEY || Boolean(activeFolderId);
  const isDriveActive = isAuthenticated || hasPublicDriveAccess;
  const driveAuth = useMemo(
    () => ({ token, apiKey: DRIVE_API_KEY, usePublicProxy: true }),
    [token]
  );

  // Track list state (initialized from cached tracks if available)
  const [driveTracks, setDriveTracks] = useState(() => {
    try {
      const canUseCachedDrive =
        localStorage.getItem('qw_gdrive_is_connected_v1') === 'true' ||
        HAS_PUBLIC_DRIVE_KEY ||
        Boolean(activeFolderId);
      if (canUseCachedDrive) {
        const saved = localStorage.getItem(CACHED_TRACKS_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map(normalizeCachedDriveTrack);
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load cached drive tracks:', e);
    }
    return [];
  });
  const [isLoadingTracks, setIsLoadingTracks] = useState(false);
  const [tracksError, setTracksError] = useState(null);

  // Active track and audio stream state (persists user's selected track)
  const [activeTrack, setActiveTrack] = useState(() => {
    try {
      const canUseCachedDrive =
        localStorage.getItem('qw_gdrive_is_connected_v1') === 'true' ||
        HAS_PUBLIC_DRIVE_KEY ||
        Boolean(activeFolderId);
      if (canUseCachedDrive) {
        const savedTracks = localStorage.getItem(CACHED_TRACKS_KEY);
        if (savedTracks) {
          const parsed = JSON.parse(savedTracks);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const savedActiveId = localStorage.getItem(ACTIVE_TRACK_ID_KEY);
            const found = parsed.find((t) => t.id === savedActiveId) || parsed[0];
            return normalizeCachedDriveTrack(found);
          }
        }
        return null;
      }
    } catch (e) {
      console.warn('Failed to load initial active track:', e);
    }
    return DEFAULT_DEMO_TRACKS[0];
  });

  const [audioSource, setAudioSource] = useState(null);
  const [isStreamLoading, setIsStreamLoading] = useState(false);

  // Active blob url & playback coordination refs
  const activeBlobUrlRef = useRef(null);
  const audioSourceRef = useRef(null);
  useEffect(() => {
    audioSourceRef.current = audioSource;
  }, [audioSource]);

  const selectionSeqRef = useRef(0);
  const activeFetchAbortRef = useRef(null);
  const skipDebounceTimerRef = useRef(null);
  const pendingSkipTargetRef = useRef(null);
  const loadingTrackIdRef = useRef(null);
  const playbackActionsRef = useRef({
    unlockAudio: () => {},
    pauseForTrackSwitch: () => {},
    setDuration: () => {},
    setCurrentTime: () => {},
    setIsPlaying: () => {},
    setIsBuffering: () => {},
  });

  // Latest activeTrack ref so folder scans and rapid skip clicks never read stale closures
  const activeTrackRef = useRef(activeTrack);
  useEffect(() => {
    activeTrackRef.current = activeTrack;
  }, [activeTrack]);

  // Reference for upcoming shuffle track so preloaded track matches next playback
  const upcomingShuffleTrackRef = useRef(null);

  // Save locations when modified
  const saveLocations = (newLocs) => {
    setLocations(newLocs);
    try {
      localStorage.setItem(DEFAULT_LOCATIONS_KEY, JSON.stringify(newLocs));
    } catch (e) {
      console.warn('Failed to save locations:', e);
    }
  };

  const handleSelectLocation = (locId) => {
    setActiveLocationId(locId);
    clearAudioCache();
    cleanupCurrentAudioStream();
    try {
      localStorage.setItem(ACTIVE_LOCATION_KEY, locId);
    } catch (e) {
      console.warn('Failed to save active location:', e);
    }
  };

  const handleAddLocation = ({ name, folderId }) => {
    const cleanId = extractDriveFolderId(folderId);
    if (!cleanId) return;

    const existing = locations.find((l) => l.folderId === cleanId);
    if (existing) {
      handleSelectLocation(existing.id);
      setIsLocationModalOpen(false);
      return;
    }

    const newLoc = {
      id: `loc-${Date.now()}`,
      name: (name || '').trim() || `Drive Folder (${cleanId.slice(0, 6)})`,
      folderId: cleanId,
      isDefault: false,
    };
    const updated = [...locations, newLoc];
    saveLocations(updated);
    handleSelectLocation(newLoc.id);
    setIsLocationModalOpen(false);
  };

  const handleDeleteLocation = (locId) => {
    if (locations.length <= 1) return;
    const updated = locations.filter((l) => l.id !== locId);
    saveLocations(updated);
    if (activeLocationId === locId) {
      handleSelectLocation(updated[0].id);
    }
  };

  /**
   * Release object URL memory and cancel any in-flight track requests
   */
  const cleanupCurrentAudioStream = useCallback(() => {
    if (skipDebounceTimerRef.current) {
      clearTimeout(skipDebounceTimerRef.current);
      skipDebounceTimerRef.current = null;
    }
    pendingSkipTargetRef.current = null;
    if (activeFetchAbortRef.current) {
      activeFetchAbortRef.current.abort();
      activeFetchAbortRef.current = null;
    }
    loadingTrackIdRef.current = null;
    selectionSeqRef.current += 1;

    if (activeBlobUrlRef.current) {
      revokeAudioStream(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    setAudioSource(null);
    setIsStreamLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      cleanupCurrentAudioStream();
      clearAudioCache();
    };
  }, [cleanupCurrentAudioStream]);

  /**
   * Combined tracks list: when Drive is active (via OAuth or API Key), STRICTLY return Drive tracks
   */
  const currentTrackList = useMemo(() => {
    if (isDriveActive) {
      return driveTracks;
    }
    return DEFAULT_DEMO_TRACKS;
  }, [isDriveActive, driveTracks]);

  const currentTrackListRef = useRef(currentTrackList);
  useEffect(() => {
    currentTrackListRef.current = currentTrackList;
  }, [currentTrackList]);

  /**
   * Resolve and bind the audio stream/blob for a specific track selection requestId.
   * Rejects stale async completions so superseded tracks never play late.
   */
  const loadTrackAudio = useCallback(
    async (track, requestId, { autoPlay = true, forceBlob = false } = {}) => {
      if (!track || requestId !== selectionSeqRef.current) return;

      // SAFETY: If Drive mode is active, NEVER allow playing any demo track or wav!
      if (isDriveActive && track.isDemo) {
        console.warn('Blocked demo track playback while Google Drive mode is active.');
        setAudioSource(null);
        setIsStreamLoading(false);
        return;
      }

      // 1. Check if already preloaded in memory cache (ZERO-LATENCY INSTANT SWITCH!)
      const preloadedUrl = getCachedBlobUrl(track.id);
      if (preloadedUrl) {
        if (requestId !== selectionSeqRef.current) return;
        activeBlobUrlRef.current = preloadedUrl;
        setAudioSource({ url: preloadedUrl, trackId: track.id, requestId, autoPlay });
        setIsStreamLoading(false);
        setTracksError(null);
        evictOldBlobs([track.id]);
        return;
      }

      // 2. Demo track when Drive mode is NOT active
      if (track.isDemo || track.src) {
        if (!isDriveActive && requestId === selectionSeqRef.current) {
          const src = track.src || '/demo-better-days.wav';
          activeBlobUrlRef.current = src;
          setAudioSource({ url: src, trackId: track.id, requestId, autoPlay });
          setIsStreamLoading(false);
          setTracksError(null);
        }
        return;
      }

      // 3. Zero-key public proxy: stream progressively with Range requests so playback starts immediately
      // and stays synchronous inside user gestures without waiting for a full-file Blob download.
      if (!forceBlob && !driveAuth.token && !driveAuth.apiKey && driveAuth.usePublicProxy) {
        if (requestId !== selectionSeqRef.current) return;
        const proxyUrl = `/api/drive-stream?id=${encodeURIComponent(track.id)}`;
        activeBlobUrlRef.current = null;
        setAudioSource({
          url: proxyUrl,
          trackId: track.id,
          requestId,
          autoPlay,
          isDirectProxy: true,
          track,
        });
        setIsStreamLoading(false);
        setTracksError(null);
        return;
      }

      // 4. Fetch Blob via Google Drive API (OAuth token, API key, or direct-proxy fallback)
      if (driveAuth.token || driveAuth.apiKey || driveAuth.usePublicProxy) {
        const controller = new AbortController();
        activeFetchAbortRef.current = controller;
        loadingTrackIdRef.current = track.id;
        setIsStreamLoading(true);
        try {
          const blobUrl = await getTrackAudioUrl(track, driveAuth, {
            signal: controller.signal,
          });
          if (requestId !== selectionSeqRef.current || controller.signal.aborted) {
            return;
          }
          if (blobUrl) {
            activeBlobUrlRef.current = blobUrl;
            setAudioSource({
              url: blobUrl,
              trackId: track.id,
              requestId,
              autoPlay,
              isBlobFallback: forceBlob,
            });
            setTracksError(null);
            evictOldBlobs([track.id]);
          } else {
            throw new Error('Unable to retrieve audio stream');
          }
        } catch (err) {
          if (err?.name === 'AbortError' || requestId !== selectionSeqRef.current) {
            return;
          }
          console.error(`Failed to stream track "${track.title}":`, err);
          setTracksError(`Failed to stream "${track.title}". Check folder permissions.`);
          setAudioSource(null);
        } finally {
          if (activeFetchAbortRef.current === controller) {
            activeFetchAbortRef.current = null;
          }
          if (requestId === selectionSeqRef.current) {
            loadingTrackIdRef.current = null;
            setIsStreamLoading(false);
          }
        }
      }
    },
    [driveAuth, isDriveActive]
  );

  /**
   * Select and stream track with cancellation, rapid-skip debounce, and gesture unlocking
   */
  const handleSelectTrack = useCallback(
    (track, { autoPlay = true, isUserGesture = true, debounceMs = 0 } = {}) => {
      if (!track) return;

      const isAlreadyCached = Boolean(getCachedBlobUrl(track.id)) || Boolean(track.isDemo || track.src);
      const isDirectProxyReady =
        !isAlreadyCached && !driveAuth.token && !driveAuth.apiKey && driveAuth.usePublicProxy;

      if (isUserGesture) {
        const needsAsyncWait = debounceMs > 0 || (!isAlreadyCached && !isDirectProxyReady);
        playbackActionsRef.current.unlockAudio({ primeElement: needsAsyncWait });
      }

      // If this exact track is already actively downloading and not debounced, avoid restarting its download
      if (
        debounceMs === 0 &&
        loadingTrackIdRef.current === track.id &&
        activeTrackRef.current?.id === track.id &&
        !pendingSkipTargetRef.current
      ) {
        return;
      }

      if (skipDebounceTimerRef.current) {
        clearTimeout(skipDebounceTimerRef.current);
        skipDebounceTimerRef.current = null;
      }
      pendingSkipTargetRef.current = null;

      if (activeFetchAbortRef.current) {
        activeFetchAbortRef.current.abort();
        activeFetchAbortRef.current = null;
      }
      loadingTrackIdRef.current = null;
      abortPreloadsExcept([track.id]);

      const requestId = ++selectionSeqRef.current;
      const isSwitchingTrack = activeTrackRef.current?.id !== track.id;

      activeTrackRef.current = track;
      setActiveTrack(track);

      if (!track.isDemo) {
        try {
          localStorage.setItem(ACTIVE_TRACK_ID_KEY, track.id);
        } catch {
          // ignore
        }
      }

      if (isSwitchingTrack || autoPlay) {
        playbackActionsRef.current.pauseForTrackSwitch();
        playbackActionsRef.current.setDuration(track.duration || 0);
        setTracksError(null);
      }

      if (debounceMs > 0) {
        setIsStreamLoading(true);
        pendingSkipTargetRef.current = { track, requestId, autoPlay };
        skipDebounceTimerRef.current = setTimeout(() => {
          skipDebounceTimerRef.current = null;
          pendingSkipTargetRef.current = null;
          if (requestId === selectionSeqRef.current) {
            loadTrackAudio(track, requestId, { autoPlay });
          }
        }, debounceMs);
        return;
      }

      loadTrackAudio(track, requestId, { autoPlay });
    },
    [driveAuth, loadTrackAudio]
  );

  /**
   * Skip Next - Uses activeTrackRef and debounces rapid taps so intermediate songs don't flash-play
   */
  const handleNextTrack = useCallback(
    (isShuffleMode = false, options = {}) => {
      const list = currentTrackListRef.current;
      if (list.length === 0) return;

      const current = activeTrackRef.current;
      const currentIndex = list.findIndex((t) => t.id === current?.id);
      const debounceMs = options?.immediate ? 0 : 280;

      if (isShuffleMode && list.length > 1) {
        let targetTrack = upcomingShuffleTrackRef.current;
        if (!targetTrack || targetTrack.id === current?.id) {
          const pool = list.filter((t) => t.id !== current?.id);
          targetTrack = pool[Math.floor(Math.random() * pool.length)];
        }
        upcomingShuffleTrackRef.current = null;
        handleSelectTrack(targetTrack, {
          autoPlay: true,
          isUserGesture: !options?.immediate,
          debounceMs,
        });
        return;
      }

      const nextIndex = (currentIndex + 1) % list.length;
      handleSelectTrack(list[nextIndex], {
        autoPlay: true,
        isUserGesture: !options?.immediate,
        debounceMs,
      });
    },
    [handleSelectTrack]
  );

  /**
   * Skip Previous - Uses activeTrackRef and debounces rapid taps
   */
  const handlePreviousTrack = useCallback(
    (isShuffleMode = false, options = {}) => {
      const list = currentTrackListRef.current;
      if (list.length === 0) return;

      const current = activeTrackRef.current;
      const currentIndex = list.findIndex((t) => t.id === current?.id);
      const debounceMs = options?.immediate ? 0 : 280;

      if (isShuffleMode && list.length > 1) {
        const pool = list.filter((t) => t.id !== current?.id);
        const randomTrack = pool[Math.floor(Math.random() * pool.length)];
        handleSelectTrack(randomTrack, {
          autoPlay: true,
          isUserGesture: !options?.immediate,
          debounceMs,
        });
        return;
      }

      const prevIndex = (currentIndex - 1 + list.length) % list.length;
      handleSelectTrack(list[prevIndex], {
        autoPlay: true,
        isUserGesture: !options?.immediate,
        debounceMs,
      });
    },
    [handleSelectTrack]
  );

  // Audio Playback Hook with Call Interruption Recovery & MediaSession
  const {
    audioRef,
    isPlaying,
    setIsPlaying,
    isBuffering,
    setIsBuffering,
    currentTime,
    setCurrentTime,
    duration,
    setDuration,
    volume,
    setVolume,
    isMuted,
    toggleMute,
    repeatMode,
    setRepeatMode,
    cycleRepeat,
    isShuffle,
    toggleShuffle,
    togglePlay,
    seek,
    handleTrackEnded,
    handleAudioPlay,
    handleAudioPause,
    unlockAudio,
    pauseForTrackSwitch,
    isSeekingRef,
    isPrimingAudioRef,
  } = useAudioPlayback({
    audioSource,
    activeTrack,
    onNextTrack: handleNextTrack,
    onPreviousTrack: handlePreviousTrack,
  });

  useEffect(() => {
    playbackActionsRef.current = {
      unlockAudio,
      pauseForTrackSwitch,
      setDuration,
      setCurrentTime,
      setIsPlaying,
      setIsBuffering,
    };
  }, [unlockAudio, pauseForTrackSwitch, setDuration, setCurrentTime, setIsPlaying, setIsBuffering]);

  /**
   * PRELOAD NEXT SONG IN BACKGROUND:
   * Only starts once the current track is actively playing and settled so it doesn't
   * steal bandwidth from the current track on slow mobile connections.
   */
  useEffect(() => {
    if (!activeTrack || currentTrackList.length <= 1 || !isPlaying || isBuffering || isStreamLoading) {
      return;
    }

    let nextTrack = null;
    if (isShuffle && currentTrackList.length > 1) {
      if (!upcomingShuffleTrackRef.current || upcomingShuffleTrackRef.current.id === activeTrack.id) {
        const pool = currentTrackList.filter((t) => t.id !== activeTrack.id);
        upcomingShuffleTrackRef.current = pool[Math.floor(Math.random() * pool.length)];
      }
      nextTrack = upcomingShuffleTrackRef.current;
    } else {
      const currentIndex = currentTrackList.findIndex((t) => t.id === activeTrack.id);
      if (currentIndex >= 0) {
        const nextIndex = (currentIndex + 1) % currentTrackList.length;
        nextTrack = currentTrackList[nextIndex];
      }
    }

    if (!nextTrack || nextTrack.id === activeTrack.id) return;

    // Wait 1.5s after playback stabilizes before background preloading
    const timer = setTimeout(() => {
      preloadTrack(nextTrack, driveAuth).catch((err) => {
        console.warn('[App] Preloading next track failed:', err);
      });
    }, 1500);

    return () => clearTimeout(timer);
  }, [activeTrack, currentTrackList, isShuffle, driveAuth, isPlaying, isBuffering, isStreamLoading]);

  /**
   * Fetch tracks from Google Drive (OAuth token, API key, or public proxy)
   */
  const loadFolderTracks = useCallback(async () => {
    if ((!driveAuth.token && !driveAuth.apiKey && !driveAuth.usePublicProxy) || !activeFolderId) return;

    setIsLoadingTracks(true);
    setTracksError(null);

    try {
      const files = await fetchDriveAudioFiles(activeFolderId, driveAuth);
      setDriveTracks(files);
      try {
        localStorage.setItem(CACHED_TRACKS_KEY, JSON.stringify(files));
      } catch (e) {
        console.warn('Failed to cache drive tracks:', e);
      }
      if (files.length === 0) {
        setTracksError('No audio files (.mp3, .wav, .m4a) found in this Google Drive folder. Please add music files to this folder.');
        setActiveTrack(null);
        cleanupCurrentAudioStream();
      } else {
        const current = activeTrackRef.current;
        // Auto-select first Drive track if none selected or if on demo track (without forcing illegal autoplay)
        if (!current || current.isDemo || !files.some((f) => f.id === current.id)) {
          handleSelectTrack(files[0], { autoPlay: false, isUserGesture: false });
        }
      }
    } catch (err) {
      console.error('Error fetching tracks from Google Drive:', err);
      setTracksError(err.message || 'Failed to retrieve tracks from Google Drive.');
      setDriveTracks([]);
      setActiveTrack(null);
      cleanupCurrentAudioStream();
    } finally {
      setIsLoadingTracks(false);
    }
  }, [driveAuth, activeFolderId, handleSelectTrack, cleanupCurrentAudioStream]);

  // Handle authentication state changes, API key mode & folder changes
  useEffect(() => {
    if (isDriveActive) {
      if (activeTrackRef.current?.isDemo) {
        cleanupCurrentAudioStream();
        setActiveTrack(null);
      }
      if (activeFolderId) {
        loadFolderTracks();
      }
    } else {
      clearAudioCache();
      setDriveTracks([]);
      setTracksError(null);
      setActiveTrack(DEFAULT_DEMO_TRACKS[0]);
      cleanupCurrentAudioStream();
    }
  }, [isDriveActive, isAuthenticated, activeFolderId, loadFolderTracks, cleanupCurrentAudioStream]);

  // Safe play toggle that fetches/flushes audio if not yet loaded for activeTrack
  const handleTogglePlay = useCallback(() => {
    if (isDriveActive && activeTrack?.isDemo) return;

    if (pendingSkipTargetRef.current) {
      const pending = pendingSkipTargetRef.current;
      if (skipDebounceTimerRef.current) {
        clearTimeout(skipDebounceTimerRef.current);
        skipDebounceTimerRef.current = null;
      }
      pendingSkipTargetRef.current = null;
      unlockAudio({ primeElement: Boolean(driveAuth.token) });
      loadTrackAudio(pending.track, pending.requestId, { autoPlay: true });
      return;
    }

    const currentSource = audioSourceRef.current;
    if ((!currentSource || currentSource.trackId !== activeTrack?.id) && activeTrack) {
      handleSelectTrack(activeTrack, { autoPlay: true, isUserGesture: true });
      return;
    }
    togglePlay();
  }, [isDriveActive, activeTrack, driveAuth.token, unlockAudio, loadTrackAudio, handleSelectTrack, togglePlay]);

  const handleLogout = () => {
    clearAudioCache();
    cleanupCurrentAudioStream();
    setDriveTracks([]);
    setActiveTrack(hasPublicDriveAccess ? null : DEFAULT_DEMO_TRACKS[0]);
    try {
      localStorage.removeItem(CACHED_TRACKS_KEY);
      localStorage.removeItem(ACTIVE_TRACK_ID_KEY);
    } catch (e) {
      console.warn('Failed to clear cached tracks on logout:', e);
    }
    logout();
  };

  // Seek bar event handlers
  const handleSeekChange = (e) => {
    const val = parseFloat(e.target.value);
    setCurrentTime(val);
  };

  const handleSeekStart = () => {
    isSeekingRef.current = true;
  };

  const handleSeekEnd = (e) => {
    isSeekingRef.current = false;
    const val = parseFloat(e.target.value);
    seek(val);
  };

  const handleVolumeChange = (e) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
  };

  return (
    <div className="qw-app-root">
      {/* Hidden HTML5 Audio Element with auto-preload & interruption recovery */}
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={() => {
          if (isPrimingAudioRef.current) return;
          if (!isSeekingRef.current && audioRef.current) {
            setCurrentTime(audioRef.current.currentTime);
          }
        }}
        onLoadedMetadata={() => {
          if (isPrimingAudioRef.current || !audioRef.current) return;
          if (audioSourceRef.current?.trackId !== activeTrackRef.current?.id) return;

          const actualDuration = Number.isFinite(audioRef.current.duration)
            ? audioRef.current.duration
            : 0;
          setDuration(actualDuration);
          if (actualDuration > 0 && activeTrackRef.current?.id) {
            const targetId = activeTrackRef.current.id;
            setActiveTrack((prev) =>
              prev && prev.id === targetId ? { ...prev, duration: actualDuration } : prev
            );
            setDriveTracks((prev) => {
              let changed = false;
              const next = prev.map((t) => {
                if (t.id === targetId && t.duration !== actualDuration) {
                  changed = true;
                  return { ...t, duration: actualDuration };
                }
                return t;
              });
              if (changed) {
                try {
                  localStorage.setItem(CACHED_TRACKS_KEY, JSON.stringify(next));
                } catch {
                  // ignore
                }
              }
              return changed ? next : prev;
            });
          }
        }}
        onWaiting={() => {
          if (isPrimingAudioRef.current) return;
          setIsBuffering(true);
        }}
        onPlaying={() => {
          if (isPrimingAudioRef.current) return;
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onPlay={handleAudioPlay}
        onPause={handleAudioPause}
        onEnded={handleTrackEnded}
        onError={(e) => {
          if (isPrimingAudioRef.current) return;
          if (!audioRef.current?.getAttribute('src')) return;
          console.warn('Audio playback error:', e);

          const currentSrc = audioSourceRef.current;
          if (
            currentSrc?.isDirectProxy &&
            !currentSrc?.isBlobFallback &&
            currentSrc?.track &&
            currentSrc.requestId === selectionSeqRef.current
          ) {
            loadTrackAudio(currentSrc.track, currentSrc.requestId, {
              autoPlay: currentSrc.autoPlay !== false,
              forceBlob: true,
            });
            return;
          }

          setIsBuffering(false);
          setIsPlaying(false);
          setAudioSource(null);
          if (activeTrackRef.current?.title) {
            setTracksError(`Failed to play "${activeTrackRef.current.title}". Tap play to retry.`);
          }
        }}
      />

      {/* 1. Header: Navigation, Search, Profile */}
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isAuthenticated={isAuthenticated}
        hasPublicDriveAccess={hasPublicDriveAccess}
        isLoading={isAuthLoading}
        error={authError}
        onLogin={login}
        onLogout={handleLogout}
        locationsCount={locations.length}
        onOpenLocations={() => setIsLocationModalOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenAbout={() => setIsAboutModalOpen(true)}
      />

      {/* Main Content Area */}
      <main className="qw-main-content">
        {activeTab === 'home' && (
          <div className="qw-home-layout">
            {/* 2. Hero Section: Cinematic Sufi Mehfil & Overlaid Minimal Player */}
            <HeroPlayer
              activeTrack={activeTrack}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              isStreamLoading={isStreamLoading}
              isLoadingTracks={isLoadingTracks}
              isAuthenticated={isDriveActive}
              tracksCount={currentTrackList.length}
              currentTime={currentTime}
              duration={duration || activeTrack?.duration || 0}
              volume={volume}
              isMuted={isMuted}
              repeatMode={repeatMode}
              isShuffle={isShuffle}
              onTogglePlay={handleTogglePlay}
              onNext={() => handleNextTrack(isShuffle)}
              onPrevious={() => handlePreviousTrack(isShuffle)}
              onToggleShuffle={toggleShuffle}
              onCycleRepeat={cycleRepeat}
              onSetRepeatMode={setRepeatMode}
              onSeekChange={handleSeekChange}
              onSeekStart={handleSeekStart}
              onSeekEnd={handleSeekEnd}
              onVolumeChange={handleVolumeChange}
              onToggleMute={toggleMute}
              isFavorite={favorites.has(activeTrack?.id)}
              onToggleFavorite={handleToggleFavorite}
            />

            {/* 3. All Songs Section: Positioned Immediately Below Hero */}
            <TrackList
              tracks={currentTrackList}
              activeTrack={activeTrack}
              isPlaying={isPlaying}
              isLoadingTracks={isLoadingTracks}
              isBuffering={isStreamLoading || isBuffering}
              error={tracksError}
              isAuthenticated={isDriveActive}
              onSelectTrack={handleSelectTrack}
              onTogglePlay={handleTogglePlay}
              onRefresh={loadFolderTracks}
              onLogin={login}
              onOpenLocations={() => setIsLocationModalOpen(true)}
              locations={locations}
              activeLocationId={activeLocationId}
              onSelectLocation={handleSelectLocation}
              onAddLocation={handleAddLocation}
              activeLocationName={activeLocation?.name}
              searchQuery={searchQuery}
              favorites={favorites}
              onToggleFavorite={handleToggleFavorite}
            />
          </div>
        )}

        {(activeTab === 'explore' || activeTab === 'library') && (
          <TrackList
            tracks={currentTrackList}
            activeTrack={activeTrack}
            isPlaying={isPlaying}
            isLoadingTracks={isLoadingTracks}
            isBuffering={isStreamLoading || isBuffering}
            error={tracksError}
            isAuthenticated={isDriveActive}
            onSelectTrack={handleSelectTrack}
            onTogglePlay={handleTogglePlay}
            onRefresh={loadFolderTracks}
            onLogin={login}
            onOpenLocations={() => setIsLocationModalOpen(true)}
            locations={locations}
            activeLocationId={activeLocationId}
            onSelectLocation={handleSelectLocation}
            onAddLocation={handleAddLocation}
            activeLocationName={activeLocation?.name}
            searchQuery={searchQuery}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
          />
        )}
      </main>

      {/* Floating Bottom Mini Player (Mobile adaptation, and on desktop when on Explore tab) */}
      <MiniPlayerBar
        activeTrack={activeTrack}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onMaximize={() => setActiveTab('home')}
        isFavorite={favorites.has(activeTrack?.id)}
        onToggleFavorite={handleToggleFavorite}
        showOnDesktop={activeTab !== 'home'}
        isAuthenticated={isDriveActive}
      />

      {/* Drive Locations Management Modal */}
      <DriveLocationModal
        isOpen={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        locations={locations}
        activeLocationId={activeLocationId}
        onSelectLocation={(locId) => {
          handleSelectLocation(locId);
          setIsLocationModalOpen(false);
        }}
        onAddLocation={handleAddLocation}
        onDeleteLocation={handleDeleteLocation}
      />

      {/* About Modal */}
      <AboutModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
      />
    </div>
  );
}
