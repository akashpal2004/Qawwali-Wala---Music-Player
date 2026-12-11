import React from 'react';
import { X, Sparkles, Music, ShieldCheck, Heart } from 'lucide-react';

export default function AboutModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="qw-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="qw-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="qw-modal-header">
          <div className="qw-modal-title-wrap">
            <img src="/music-icon.png" alt="Music Zone" className="qw-modal-brand-logo qw-icon-badge-img" />
            <h3 className="qw-modal-title">About Music Zone</h3>
          </div>
          <button
            type="button"
            className="qw-modal-close-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="qw-modal-body">
          <p className="qw-about-lead">
            <strong>Music Zone</strong> is a modern web and PWA music player built to stream, organize, and enjoy your audio collections directly from Google Drive.
          </p>

          <div className="qw-about-features-grid">
            <div className="qw-about-feature">
              <div className="qw-feat-icon">
                <Music size={18} />
              </div>
              <div>
                <h4 className="qw-feat-title">Instant Public Folder Streaming</h4>
                <p className="qw-feat-desc">
                  Paste any public Google Drive folder link to browse and play tracks right away with background preloading.
                </p>
              </div>
            </div>

            <div className="qw-about-feature">
              <div className="qw-feat-icon">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h4 className="qw-feat-title">Optional Private Drive Access</h4>
                <p className="qw-feat-desc">
                  Sign in with Google Drive whenever you want to stream your private audio folders without uploading to third-party servers.
                </p>
              </div>
            </div>

            <div className="qw-about-feature">
              <div className="qw-feat-icon">
                <Sparkles size={18} />
              </div>
              <div>
                <h4 className="qw-feat-title">Focused Playback Experience</h4>
                <p className="qw-feat-desc">
                  Designed with clean controls, lock-screen media integration, and distraction-free listening across desktop and mobile.
                </p>
              </div>
            </div>
          </div>

          <div className="qw-about-footer-quote">
            <Heart size={14} className="text-gold" />
            <span>Music Zone — Stream directly from your Drive.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
