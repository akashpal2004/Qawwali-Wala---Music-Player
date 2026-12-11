import React, { useState, useRef } from 'react';
import { Search, X } from 'lucide-react';

export default function Navbar({
  activeTab,
  onTabChange,
  searchQuery,
  onSearchChange,
  onOpenAbout,
}) {
  const [mobileSearchVisible, setMobileSearchVisible] = useState(false);
  const searchInputRef = useRef(null);

  const handleSearchFocus = () => {
    if (activeTab !== 'home' && activeTab !== 'explore') {
      onTabChange('home');
    }
  };

  return (
    <header className="qw-navbar">
      <div className="qw-navbar-inner">
        {/* Left: Brand Wordmark (Editorial Cyan Serif matching Figma) */}
        <div
          className="qw-brand-wrap"
          onClick={() => onTabChange('home')}
          role="button"
          tabIndex={0}
          aria-label="Music Zone Home"
        >
          <span className="qw-brand-wordmark">Music Zone</span>
        </div>

        {/* Center: Navigation Links (Home, Explore, About) */}
        <nav className="qw-nav-links" aria-label="Main Navigation">
          <button
            type="button"
            className={`qw-nav-link ${activeTab === 'home' ? 'active' : ''}`}
            onClick={() => onTabChange('home')}
          >
            Home
            {activeTab === 'home' && <span className="qw-nav-active-indicator" />}
          </button>
          <button
            type="button"
            className={`qw-nav-link ${activeTab === 'explore' ? 'active' : ''}`}
            onClick={() => onTabChange('explore')}
          >
            Explore
            {activeTab === 'explore' && <span className="qw-nav-active-indicator" />}
          </button>
          <button
            type="button"
            className="qw-nav-link"
            onClick={onOpenAbout}
          >
            About
          </button>
        </nav>

        {/* Right: Search Bar */}
        <div className="qw-nav-right">
          {/* Desktop Search Bar */}
          <div className="qw-search-bar">
            <Search size={15} className="qw-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="qw-search-input"
              placeholder="Search songs, artists..."
              value={searchQuery || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              onFocus={handleSearchFocus}
            />
            {searchQuery && (
              <button
                type="button"
                className="qw-search-clear"
                onClick={() => onSearchChange('')}
                title="Clear search"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Mobile Search Icon Toggle */}
          <button
            type="button"
            className={`qw-icon-btn qw-mobile-search-toggle ${mobileSearchVisible ? 'active' : ''}`}
            onClick={() => {
              setMobileSearchVisible(!mobileSearchVisible);
              if (!mobileSearchVisible && searchInputRef.current) {
                setTimeout(() => searchInputRef.current?.focus(), 100);
              }
            }}
            title="Search"
            aria-label="Search"
          >
            <Search size={18} />
          </button>
        </div>
      </div>

      {/* Mobile Expanding Search Bar */}
      {mobileSearchVisible && (
        <div className="qw-mobile-search-bar">
          <Search size={16} className="qw-search-icon" />
          <input
            type="text"
            className="qw-mobile-search-input"
            placeholder="Search songs, artists..."
            value={searchQuery || ''}
            onChange={(e) => onSearchChange(e.target.value)}
            autoFocus
          />
          {searchQuery && (
            <button
              type="button"
              className="qw-search-clear"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}
    </header>
  );
}
