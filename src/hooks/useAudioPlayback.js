import { useState, useRef, useEffect, useCallback } from 'react';

// 50ms silent WAV used only to unlock HTML5 <audio> on the first user gesture before async loading
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

// Keep trying to resume after call/audio-focus interruptions for up to 60 minutes
const MAX_INTERRUPTION_RECOVERY_MS = 60 * 60 * 1000;

/**
 * Custom hook managing HTML5 audio playback with:
 * 1. Race-free track switching & user-gesture audio unlocking
 * 2. Automatic resumption after incoming/outgoing phone calls, audio focus loss, or interruptions
 * 3. Media Session API (lock-screen & bluetooth controls)
 * 4. Audio Session API (declaring 'playback' category for mobile OS audio routing)
 */
export function useAudioPlayback({
  audioSource,
  activeTrack,
  onNextTrack,
  onPreviousTrack,
}) {
  const audioRef = useRef(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [prevVolume, setPrevVolume] = useState(0.85);
  const [repeatMode, setRepeatMode] = useState('off'); // 'off' | 'all' | 'one'
  const [isShuffle, setIsShuffle] = useState(false);
  const isSeekingRef = useRef(false);

  // Playback & interruption tracking refs
  const userInitiatedPauseRef = useRef(true);
  const wasInterruptedRef = useRef(false);
  const interruptedAtRef = useRef(0);
  const recoveryTimerRef = useRef(null);
  const burstTimersRef = useRef([]);
  const isResumeInFlightRef = useRef(false);
  const isPlayingRef = useRef(false);
  const isShuffleRef = useRef(false);
  const currentAudioUrlRef = useRef(null);
  const lastKnownTimeRef = useRef(0);
  const playSequenceRef = useRef(0);
  const suppressPauseInterruptionRef = useRef(false);
  const isPrimingAudioRef = useRef(false);
  const hasUnlockedAudioRef = useRef(false);
  const audioCtxRef = useRef(null);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isShuffleRef.current = isShuffle;
  }, [isShuffle]);

  useEffect(() => {
    lastKnownTimeRef.current = currentTime;
  }, [currentTime]);

  const clearBurstTimers = useCallback(() => {
    if (burstTimersRef.current.length > 0) {
      for (const timerId of burstTimersRef.current) {
        clearTimeout(timerId);
      }
      burstTimersRef.current = [];
    }
  }, []);

  const stopInterruptionRecovery = useCallback(() => {
    if (recoveryTimerRef.current) {
      clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
    clearBurstTimers();
  }, [clearBurstTimers]);

  /**
   * Attempt to resume audio after an OS interruption (e.g., phone call disconnect).
   */
  const attemptResumePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (
      !audio ||
      !wasInterruptedRef.current ||
      userInitiatedPauseRef.current ||
      !audio.paused ||
      isResumeInFlightRef.current ||
      !currentAudioUrlRef.current
    ) {
      return;
    }

    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    // If the <audio> element errored while backgrounded/during call, reload at last known timestamp
    if (audio.error) {
      const resumeTime = lastKnownTimeRef.current || 0;
      const targetUrl = currentAudioUrlRef.current;
      isPrimingAudioRef.current = false;
      audio.src = targetUrl;
      const restoreSeek = () => {
        if (resumeTime > 0 && Number.isFinite(audio.duration) && resumeTime < audio.duration) {
          try {
            audio.currentTime = resumeTime;
          } catch {
            // ignore seek error before ready
          }
        }
      };
      audio.addEventListener('loadedmetadata', restoreSeek, { once: true });
    }

    isResumeInFlightRef.current = true;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          isResumeInFlightRef.current = false;
          wasInterruptedRef.current = false;
          interruptedAtRef.current = 0;
          setIsPlaying(true);
          setIsBuffering(false);
          stopInterruptionRecovery();
          if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'playing';
          }
        })
        .catch(() => {
          isResumeInFlightRef.current = false;
          // Normal while phone call or external audio is actively holding focus.
        });
    } else {
      isResumeInFlightRef.current = false;
    }
  }, [stopInterruptionRecovery]);

  /**
   * Adaptive recovery loop: polls while an interruption (e.g. phone call) is active,
   * supporting long calls (up to 60 minutes) without giving up after 60s.
   */
  const startInterruptionRecovery = useCallback(() => {
    if (recoveryTimerRef.current) {
      clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }

    if (!interruptedAtRef.current) {
      interruptedAtRef.current = Date.now();
    }

    const scheduleNext = () => {
      const audio = audioRef.current;
      if (
        !audio ||
        !wasInterruptedRef.current ||
        userInitiatedPauseRef.current ||
        !audio.paused ||
        !currentAudioUrlRef.current
      ) {
        stopInterruptionRecovery();
        return;
      }

      const elapsed = Date.now() - interruptedAtRef.current;
      if (elapsed > MAX_INTERRUPTION_RECOVERY_MS) {
        stopInterruptionRecovery();
        return;
      }

      const delay = elapsed < 120000 ? 1500 : 2500;
      recoveryTimerRef.current = setTimeout(() => {
        recoveryTimerRef.current = null;
        attemptResumePlayback();
        if (wasInterruptedRef.current && !userInitiatedPauseRef.current) {
          scheduleNext();
        }
      }, delay);
    };

    scheduleNext();
  }, [attemptResumePlayback, stopInterruptionRecovery]);

  /**
   * Immediate + delayed retry burst when returning from a call or audio route change,
   * since OS telecom stacks often release audio focus 300-1500ms after UI visibility changes.
   */
  const triggerResumeBurst = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !wasInterruptedRef.current || userInitiatedPauseRef.current || !audio.paused) {
      return;
    }

    attemptResumePlayback();
    clearBurstTimers();

    const delays = [400, 1000, 2000];
    burstTimersRef.current = delays.map((ms) =>
      setTimeout(() => {
        attemptResumePlayback();
      }, ms)
    );

    if (!recoveryTimerRef.current) {
      startInterruptionRecovery();
    }
  }, [attemptResumePlayback, clearBurstTimers, startInterruptionRecovery]);

  /**
   * Call synchronously inside user click/tap handlers before any async fetch or debounce
   * so mobile browsers keep the <audio> element unlocked for playback.
   */
  const unlockAudio = useCallback(({ primeElement = false } = {}) => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    const audio = audioRef.current;
    if (!audio || hasUnlockedAudioRef.current || !primeElement) return;

    try {
      isPrimingAudioRef.current = true;
      audio.src = SILENT_WAV_DATA_URI;
      const p = audio.play();
      if (p !== undefined) {
        p.then(() => {
          hasUnlockedAudioRef.current = true;
        }).catch(() => {});
      }
    } catch {
      // ignore priming failure
    }
  }, []);

  /**
   * Immediately silence the current track when switching songs so old audio
   * never lingers while a new track loads, without triggering call-interruption recovery.
   */
  const pauseForTrackSwitch = useCallback(() => {
    const audio = audioRef.current;
    playSequenceRef.current += 1;
    userInitiatedPauseRef.current = true;
    wasInterruptedRef.current = false;
    interruptedAtRef.current = 0;
    stopInterruptionRecovery();

    if (audio) {
      if (!audio.paused) {
        suppressPauseInterruptionRef.current = true;
        audio.pause();
      }
      try {
        audio.currentTime = 0;
      } catch {
        // ignore if media not yet seekable
      }
    }

    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    lastKnownTimeRef.current = 0;
  }, [stopInterruptionRecovery]);

  // Declare OS Audio Session category as 'playback' and listen for state changes (iOS Safari / WebKit)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('audioSession' in navigator)) return;

    const session = navigator.audioSession;
    try {
      session.type = 'playback';
    } catch (e) {
      console.warn('[AudioPlayback] Failed to set audioSession type:', e);
    }

    if (typeof session.addEventListener !== 'function') return;

    const handleSessionStateChange = () => {
      if (session.state === 'interrupted') {
        if (!userInitiatedPauseRef.current && currentAudioUrlRef.current) {
          wasInterruptedRef.current = true;
          if (!interruptedAtRef.current) interruptedAtRef.current = Date.now();
          startInterruptionRecovery();
        }
      } else if (wasInterruptedRef.current && !userInitiatedPauseRef.current) {
        triggerResumeBurst();
      }
    };

    session.addEventListener('statechange', handleSessionStateChange);
    return () => {
      session.removeEventListener('statechange', handleSessionStateChange);
    };
  }, [startInterruptionRecovery, triggerResumeBurst]);

  // Update Media Session API metadata for lock-screen, car stereo, and notification shade
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    if (activeTrack) {
      const artworkUrl = activeTrack.cover || '/music-icon.png';
      const artwork = [
        { src: artworkUrl, sizes: '96x96', type: 'image/png' },
        { src: artworkUrl, sizes: '192x192', type: 'image/png' },
        { src: artworkUrl, sizes: '512x512', type: 'image/png' },
      ];

      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: activeTrack.title || '',
          artist: activeTrack.artist || '',
          album: activeTrack.album || '',
          artwork,
        });
      } catch (e) {
        console.warn('[AudioPlayback] Failed to set MediaSession metadata:', e);
      }
    }
  }, [activeTrack]);

  // Sync source when audioSource changes (object with { url, requestId, autoPlay })
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const url = audioSource?.url || null;
    const autoPlay = audioSource?.autoPlay !== false;
    const playSeq = ++playSequenceRef.current;
    currentAudioUrlRef.current = url;

    if (url) {
      userInitiatedPauseRef.current = !autoPlay;
      wasInterruptedRef.current = false;
      interruptedAtRef.current = 0;
      stopInterruptionRecovery();

      if (!audio.paused && !isPrimingAudioRef.current) {
        suppressPauseInterruptionRef.current = true;
        audio.pause();
      }

      isPrimingAudioRef.current = false;
      audio.src = url;
      try {
        audio.currentTime = 0;
      } catch {
        // ignore before metadata
      }

      if (!autoPlay) {
        setIsPlaying(false);
        setIsBuffering(false);
        return;
      }

      setIsBuffering(true);
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            if (playSeq !== playSequenceRef.current) return;
            hasUnlockedAudioRef.current = true;
            setIsPlaying(true);
            setIsBuffering(false);
            if ('mediaSession' in navigator) {
              navigator.mediaSession.playbackState = 'playing';
            }
          })
          .catch((err) => {
            if (playSeq !== playSequenceRef.current) return;
            if (err?.name === 'AbortError') return;
            console.warn('[AudioPlayback] Playback prevented by browser autoplay policy:', err);
            setIsBuffering(false);
            setIsPlaying(false);
          });
      }
    } else {
      isPrimingAudioRef.current = false;
      if (!audio.paused) {
        suppressPauseInterruptionRef.current = true;
        audio.pause();
      }
      audio.removeAttribute('src');
      audio.load();
      userInitiatedPauseRef.current = true;
      wasInterruptedRef.current = false;
      interruptedAtRef.current = 0;
      stopInterruptionRecovery();
      setIsPlaying(false);
      setIsBuffering(false);
    }
  }, [audioSource, stopInterruptionRecovery]);

  // Sync volume with audio element
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // Register Media Session action handlers (hardware / bluetooth / notification controls)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const audio = audioRef.current;

    const playHandler = () => {
      userInitiatedPauseRef.current = false;
      wasInterruptedRef.current = false;
      interruptedAtRef.current = 0;
      stopInterruptionRecovery();
      if (audio && currentAudioUrlRef.current) {
        const playSeq = ++playSequenceRef.current;
        audio
          .play()
          .then(() => {
            if (playSeq !== playSequenceRef.current) return;
            hasUnlockedAudioRef.current = true;
            setIsPlaying(true);
          })
          .catch((err) => console.warn('[AudioPlayback] MediaSession play error:', err));
      }
    };

    const pauseHandler = () => {
      userInitiatedPauseRef.current = true;
      wasInterruptedRef.current = false;
      interruptedAtRef.current = 0;
      stopInterruptionRecovery();
      if (audio) {
        audio.pause();
        setIsPlaying(false);
      }
    };

    const prevHandler = () => {
      if (onPreviousTrack) onPreviousTrack(isShuffleRef.current);
    };

    const nextHandler = () => {
      if (onNextTrack) onNextTrack(isShuffleRef.current);
    };

    const seekToHandler = (details) => {
      if (details.seekTime !== undefined && audio) {
        audio.currentTime = details.seekTime;
        setCurrentTime(details.seekTime);
      }
    };

    try {
      navigator.mediaSession.setActionHandler('play', playHandler);
      navigator.mediaSession.setActionHandler('pause', pauseHandler);
      navigator.mediaSession.setActionHandler('previoustrack', prevHandler);
      navigator.mediaSession.setActionHandler('nexttrack', nextHandler);
      navigator.mediaSession.setActionHandler('seekto', seekToHandler);
    } catch (e) {
      console.warn('[AudioPlayback] MediaSession handler registration error:', e);
    }

    return () => {
      try {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('previoustrack', null);
        navigator.mediaSession.setActionHandler('nexttrack', null);
        navigator.mediaSession.setActionHandler('seekto', null);
      } catch {
        // ignore
      }
    };
  }, [onPreviousTrack, onNextTrack, stopInterruptionRecovery]);

  // Visibility, Focus, PageShow, and Audio Route Change interruption auto-resumption listeners
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerResumeBurst();
      }
    };

    const handleDeviceChange = () => {
      triggerResumeBurst();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', triggerResumeBurst);
    window.addEventListener('pageshow', triggerResumeBurst);
    window.addEventListener('online', triggerResumeBurst);

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (mediaDevices && typeof mediaDevices.addEventListener === 'function') {
      mediaDevices.addEventListener('devicechange', handleDeviceChange);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', triggerResumeBurst);
      window.removeEventListener('pageshow', triggerResumeBurst);
      window.removeEventListener('online', triggerResumeBurst);
      if (mediaDevices && typeof mediaDevices.removeEventListener === 'function') {
        mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      }
      stopInterruptionRecovery();
    };
  }, [triggerResumeBurst, stopInterruptionRecovery]);

  // One-time user interaction fallback: If browser autoplay policy blocked
  // background resume, any screen tap / click resumes immediately
  useEffect(() => {
    const handleGestureResume = () => {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      if (wasInterruptedRef.current && !userInitiatedPauseRef.current) {
        attemptResumePlayback();
      }
    };

    window.addEventListener('pointerdown', handleGestureResume, { passive: true });
    window.addEventListener('keydown', handleGestureResume, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handleGestureResume);
      window.removeEventListener('keydown', handleGestureResume);
    };
  }, [attemptResumePlayback]);

  // Web Audio API AudioContext state listener (WebKit / Safari iOS call interruption detection)
  useEffect(() => {
    let audioCtx = null;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
        audioCtxRef.current = audioCtx;

        const handleAudioCtxState = () => {
          if (audioCtx.state === 'interrupted') {
            if (!userInitiatedPauseRef.current && currentAudioUrlRef.current && isPlayingRef.current) {
              wasInterruptedRef.current = true;
              if (!interruptedAtRef.current) interruptedAtRef.current = Date.now();
              startInterruptionRecovery();
            }
          } else if (audioCtx.state === 'running' || audioCtx.state === 'suspended') {
            if (wasInterruptedRef.current && !userInitiatedPauseRef.current) {
              audioCtx.resume().catch(() => {});
              triggerResumeBurst();
            }
          }
        };

        audioCtx.addEventListener('statechange', handleAudioCtxState);
      }
    } catch {
      // AudioContext not supported or restricted
    }

    return () => {
      if (audioCtx) {
        audioCtxRef.current = null;
        try {
          audioCtx.close();
        } catch {
          // ignore
        }
      }
    };
  }, [startInterruptionRecovery, triggerResumeBurst]);

  // Native Audio Element Event Handlers
  const handleAudioPlay = useCallback(() => {
    if (isPrimingAudioRef.current) return;
    suppressPauseInterruptionRef.current = false;
    hasUnlockedAudioRef.current = true;
    userInitiatedPauseRef.current = false;
    wasInterruptedRef.current = false;
    interruptedAtRef.current = 0;
    stopInterruptionRecovery();
    setIsPlaying(true);
    setIsBuffering(false);
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
  }, [stopInterruptionRecovery]);

  const handleAudioPause = useCallback(() => {
    if (isPrimingAudioRef.current) return;
    if (suppressPauseInterruptionRef.current) {
      suppressPauseInterruptionRef.current = false;
      setIsPlaying(false);
      return;
    }

    const audio = audioRef.current;
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }

    // If audio paused unexpectedly (not at track end and not explicitly paused by user) -> call/focus interruption
    if (audio && !audio.ended && !userInitiatedPauseRef.current && currentAudioUrlRef.current) {
      wasInterruptedRef.current = true;
      if (!interruptedAtRef.current) {
        interruptedAtRef.current = Date.now();
      }
      startInterruptionRecovery();
    }

    setIsPlaying(false);
  }, [startInterruptionRecovery]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentAudioUrlRef.current) return;

    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    if (isPlaying) {
      userInitiatedPauseRef.current = true;
      wasInterruptedRef.current = false;
      interruptedAtRef.current = 0;
      stopInterruptionRecovery();
      audio.pause();
    } else {
      userInitiatedPauseRef.current = false;
      wasInterruptedRef.current = false;
      interruptedAtRef.current = 0;
      stopInterruptionRecovery();
      const playSeq = ++playSequenceRef.current;
      audio
        .play()
        .then(() => {
          if (playSeq !== playSequenceRef.current) return;
          hasUnlockedAudioRef.current = true;
          setIsPlaying(true);
        })
        .catch((err) => {
          if (playSeq !== playSequenceRef.current || err?.name === 'AbortError') return;
          console.warn('[AudioPlayback] Play error:', err);
        });
    }
  }, [isPlaying, stopInterruptionRecovery]);

  const seek = useCallback((time) => {
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = time;
      setCurrentTime(time);
      lastKnownTimeRef.current = time;
    }
  }, []);

  const setVolume = useCallback((val) => {
    setVolumeState(val);
    if (val > 0 && isMuted) {
      setIsMuted(false);
    }
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    if (isMuted) {
      setIsMuted(false);
      setVolumeState(prevVolume || 0.5);
    } else {
      setPrevVolume(volume);
      setIsMuted(true);
    }
  }, [isMuted, volume, prevVolume]);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => !prev);
  }, []);

  const handleTrackEnded = useCallback(() => {
    if (isPrimingAudioRef.current) return;
    const audio = audioRef.current;
    if (repeatMode === 'one' && audio) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } else if (onNextTrack) {
      onNextTrack(isShuffle, { immediate: true });
    } else {
      setIsPlaying(false);
    }
  }, [repeatMode, onNextTrack, isShuffle]);

  return {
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
    setIsShuffle,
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
    userInitiatedPauseRef,
    wasInterruptedRef,
  };
}
