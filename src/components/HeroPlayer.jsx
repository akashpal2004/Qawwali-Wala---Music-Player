import React, { useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Heart,
  Volume2,
  Volume1,
  VolumeX,
  Repeat,
  Repeat1,
  Loader2,
} from 'lucide-react';
import { formatTime } from '../utils/formatters';

export default function HeroPlayer({
  activeTrack,
  isPlaying,
  isBuffering,
  isStreamLoading,
  isLoadingTracks = false,
  isAuthenticated = false,
  tracksCount = 0,
  currentTime,
  duration,
  volume,
  isMuted,
  repeatMode,
  isShuffle,
  onTogglePlay,
  onNext,
  onPrevious,
  onToggleShuffle,
  onCycleRepeat,
  onSeekChange,
  onSeekStart,
  onSeekEnd,
  onVolumeChange,
  onToggleMute,
  isFavorite = false,
  onToggleFavorite,
}) {
  const [showVolumePopup, setShowVolumePopup] = useState(false);

  let currentTitle = '';
  let currentArtist = '';
  const currentCover = '/music-icon.png';

  if (isAuthenticated) {
    if (isLoadingTracks) {
      currentTitle = 'Loading Google Drive Music...';
      currentArtist = '';
    } else if (tracksCount === 0) {
      currentTitle = 'No Music Found in Drive Folder';
      currentArtist = '';
    } else if (activeTrack) {
      currentTitle = activeTrack.title || '';
      currentArtist = activeTrack.artist && activeTrack.artist !== 'Google Drive' ? activeTrack.artist : '';
    }
  } else if (activeTrack) {
    currentTitle = activeTrack.title || '';
    currentArtist = activeTrack.artist || '';
  }

  const canPlay = !isLoadingTracks && (activeTrack !== null || !isAuthenticated) && (!isAuthenticated || tracksCount > 0);

  const trackDuration = duration || activeTrack?.duration || 0;
  const progressPercent = trackDuration > 0
    ? Math.min(100, Math.max(0, (currentTime / trackDuration) * 100))
    : 0;
  const volumePercent = isMuted ? 0 : (volume ?? 1) * 100;

  return (
    <section className="qw-hero-section" aria-label="Music Hero Section">
      {/* Moody Violet & Neon Club Background Image */}
      <div className="qw-hero-bg-wrapper">
        <img
          src="/hero-apollo.jpg"
          alt="Moody purple-lit music deck"
          className="qw-hero-bg-img"
          onError={(e) => {
            e.target.src = '/nusrat-saab.png';
          }}
        />
        {/* Royal Violet & Midnight Scrims for Readability */}
        <div className="qw-hero-vignette" />
        <div className="qw-hero-bottom-fade" />
      </div>

      {/* Centered Hero Copy & Electric-Blue CTA (Figma Music Hero Layout) */}
      <div className="qw-hero-center-stack">
        <h1 className="qw-hero-headline">Connect on Music Zone</h1>
        <p className="qw-hero-subtitle">
          Welcome to Music Zone. Discover, stream, and share a constantly
          expanding mix of music directly from your Google Drive folders.
        </p>
        <div className="qw-hero-cta-row">
          <button
            type="button"
            className="qw-hero-cta-btn"
            onClick={onTogglePlay}
            disabled={!canPlay || isStreamLoading}
          >
            {isPlaying ? 'Turn off' : 'Turn on'}
          </button>
        </div>
      </div>

      {/* Minimal Music Player Controls (Overlaid on Hero) */}
      <div className="qw-hero-player-container">
        {/* Desktop Player Bar */}
        <div className="qw-hero-player-bar desktop-hero-player">
          {/* Left: Active Track Details */}
          <div className="qw-player-track-info">
            <div className="qw-player-thumb-wrap">
              <img
                src={currentCover}
                alt={currentTitle || 'Music'}
                className="qw-player-thumb"
                onError={(e) => {
                  e.target.src = '/music-icon.png';
                }}
              />
              {isPlaying && (
                <div className="qw-thumb-equalizer" title="Playing">
                  <span className="thumb-bar tb-1" />
                  <span className="thumb-bar tb-2" />
                  <span className="thumb-bar tb-3" />
                </div>
              )}
            </div>
            <div className="qw-player-meta">
              <h3 className="qw-player-title" title={currentTitle}>
                {currentTitle}
              </h3>
              {currentArtist && (
                <p className="qw-player-artist" title={currentArtist}>
                  {currentArtist}
                </p>
              )}
            </div>
          </div>

          {/* Center: Controls & Scrub Bar */}
          <div className="qw-player-center-controls">
            {/* Buttons Row */}
            <div className="qw-transport-row">
              {/* Shuffle */}
              <button
                type="button"
                className={`qw-ctrl-btn ${isShuffle ? 'active-gold' : ''}`}
                onClick={onToggleShuffle}
                title={isShuffle ? 'Shuffle On' : 'Shuffle Off'}
                aria-label="Shuffle"
              >
                <Shuffle size={17} />
              </button>

              {/* Previous */}
              <button
                type="button"
                className="qw-ctrl-btn"
                onClick={onPrevious}
                title="Previous Track"
                aria-label="Previous Track"
              >
                <SkipBack size={19} />
              </button>

              {/* Big Circular Play / Pause Button */}
              <button
                type="button"
                className="qw-play-circle-btn"
                onClick={onTogglePlay}
                disabled={!canPlay || isStreamLoading}
                title={isPlaying ? 'Pause' : 'Play'}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isLoadingTracks || isStreamLoading || isBuffering ? (
                  <Loader2 size={22} className="spin-fast text-dark" />
                ) : isPlaying ? (
                  <Pause size={22} className="text-dark" />
                ) : (
                  <Play size={22} className="text-dark play-offset" />
                )}
              </button>

              {/* Next */}
              <button
                type="button"
                className="qw-ctrl-btn"
                onClick={onNext}
                title="Next Track"
                aria-label="Next Track"
              >
                <SkipForward size={19} />
              </button>

              {/* Repeat */}
              <button
                type="button"
                className={`qw-ctrl-btn ${repeatMode !== 'off' ? 'active-gold' : ''}`}
                onClick={onCycleRepeat}
                title={`Repeat: ${repeatMode}`}
                aria-label={`Repeat mode: ${repeatMode}`}
              >
                {repeatMode === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
              </button>

              {/* Favorite / Heart */}
              <button
                type="button"
                className={`qw-ctrl-btn qw-heart-btn ${isFavorite ? 'favorited' : ''}`}
                onClick={() => onToggleFavorite && onToggleFavorite(activeTrack?.id)}
                title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                aria-label="Favorite"
              >
                <Heart
                  size={17}
                  fill={isFavorite ? '#00D8F0' : 'none'}
                  stroke={isFavorite ? '#00D8F0' : 'currentColor'}
                />
              </button>

              {/* Volume Popover Toggle */}
              <div
                className="qw-volume-widget"
                onMouseEnter={() => setShowVolumePopup(true)}
                onMouseLeave={() => setShowVolumePopup(false)}
              >
                <button
                  type="button"
                  className="qw-ctrl-btn qw-volume-btn"
                  onClick={onToggleMute}
                  title={isMuted ? 'Unmute' : 'Mute'}
                  aria-label="Volume"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX size={17} />
                  ) : volume < 0.5 ? (
                    <Volume1 size={17} />
                  ) : (
                    <Volume2 size={17} />
                  )}
                </button>

                {showVolumePopup && (
                  <div className="qw-volume-popup">
                    <input
                      type="range"
                      className="qw-volume-slider"
                      min="0"
                      max="1"
                      step="0.01"
                      value={isMuted ? 0 : volume}
                      onChange={onVolumeChange}
                      aria-label="Volume level"
                      style={{
                        background: `linear-gradient(to right, #006BFF ${volumePercent}%, rgba(255, 255, 255, 0.16) ${volumePercent}%)`,
                      }}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Scrub / Progress Bar Row */}
            <div className="qw-progress-row">
              <span className="qw-time-label">{formatTime(currentTime)}</span>
              <div className="qw-slider-track-wrap">
                <input
                  type="range"
                  className="qw-progress-slider"
                  min="0"
                  max={trackDuration || 100}
                  step="0.1"
                  value={currentTime}
                  onChange={onSeekChange}
                  onMouseDown={onSeekStart}
                  onMouseUp={onSeekEnd}
                  onTouchStart={onSeekStart}
                  onTouchEnd={onSeekEnd}
                  aria-label="Seek track"
                  style={{
                    background: `linear-gradient(to right, #006BFF 0%, #00D8F0 ${progressPercent}%, rgba(255, 255, 255, 0.16) ${progressPercent}%)`,
                  }}
                />
              </div>
              <span className="qw-time-label">{trackDuration > 0 ? formatTime(trackDuration) : ''}</span>
            </div>
          </div>
        </div>

        {/* Mobile Player Card */}
        <div className="qw-hero-player-bar mobile-hero-player">
          {/* Song Info & Mini Equalizer */}
          <div className="qw-mobile-track-header">
            <div className="qw-mobile-track-left">
              <img
                src={currentCover}
                alt={currentTitle || 'Music'}
                className="qw-mobile-thumb"
                onError={(e) => {
                  e.target.src = '/music-icon.png';
                }}
              />
              <div className="qw-mobile-text">
                <span className="qw-mobile-title">{currentTitle}</span>
                {currentArtist && <span className="qw-mobile-artist">{currentArtist}</span>}
              </div>
            </div>

            <div className="qw-mobile-track-right">
              {isPlaying && (
                <div className="qw-thumb-equalizer-mobile">
                  <span className="thumb-bar tb-1" />
                  <span className="thumb-bar tb-2" />
                  <span className="thumb-bar tb-3" />
                </div>
              )}
              <button
                type="button"
                className={`qw-ctrl-btn qw-heart-btn ${isFavorite ? 'favorited' : ''}`}
                onClick={() => onToggleFavorite && onToggleFavorite(activeTrack?.id)}
                aria-label="Favorite"
              >
                <Heart
                  size={18}
                  fill={isFavorite ? '#00D8F0' : 'none'}
                  stroke={isFavorite ? '#00D8F0' : 'currentColor'}
                />
              </button>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="qw-mobile-transport">
            <button
              type="button"
              className={`qw-ctrl-btn ${isShuffle ? 'active-gold' : ''}`}
              onClick={onToggleShuffle}
              aria-label="Shuffle"
            >
              <Shuffle size={18} />
            </button>

            <button
              type="button"
              className="qw-ctrl-btn"
              onClick={onPrevious}
              aria-label="Previous"
            >
              <SkipBack size={21} />
            </button>

            <button
              type="button"
              className="qw-play-circle-btn"
              onClick={onTogglePlay}
              disabled={!canPlay || isStreamLoading}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isLoadingTracks || isStreamLoading || isBuffering ? (
                <Loader2 size={24} className="spin-fast text-dark" />
              ) : isPlaying ? (
                <Pause size={24} className="text-dark" />
              ) : (
                <Play size={24} className="text-dark play-offset" />
              )}
            </button>

            <button
              type="button"
              className="qw-ctrl-btn"
              onClick={onNext}
              aria-label="Next"
            >
              <SkipForward size={21} />
            </button>

            <button
              type="button"
              className={`qw-ctrl-btn ${repeatMode !== 'off' ? 'active-gold' : ''}`}
              onClick={onCycleRepeat}
              aria-label="Repeat"
            >
              {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </div>

          {/* Progress Bar & Timestamps */}
          <div className="qw-mobile-progress-wrap">
            <div className="qw-slider-track-wrap">
              <input
                type="range"
                className="qw-progress-slider"
                min="0"
                max={trackDuration || 100}
                step="0.1"
                value={currentTime}
                onChange={onSeekChange}
                onMouseDown={onSeekStart}
                onMouseUp={onSeekEnd}
                onTouchStart={onSeekStart}
                onTouchEnd={onSeekEnd}
                aria-label="Seek track"
                style={{
                  background: `linear-gradient(to right, #006BFF 0%, #00D8F0 ${progressPercent}%, rgba(255, 255, 255, 0.16) ${progressPercent}%)`,
                }}
              />
            </div>
            <div className="qw-mobile-time-row">
              <span className="qw-time-label">{formatTime(currentTime)}</span>
              <span className="qw-time-label">{trackDuration > 0 ? formatTime(trackDuration) : ''}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
