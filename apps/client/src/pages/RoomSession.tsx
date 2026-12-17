import { useState, useEffect, useRef, useCallback, ChangeEvent } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import { motion, AnimatePresence } from 'motion/react';
import QRCode from 'qrcode';
import GuestRoom from '../components/GuestRoom';
import { AutoResponsiveLyrics } from '../components/AutoResponsiveLyrics';
import {
  CompactSearchKeyboard,
  insertSearchTextAtCursor,
  backspaceSearchTextAtCursor,
} from '../components/CompactSearchKeyboard';
import { 
  getLyricsSettings, 
  fetchServerLyricsSettings,
  resolveLyricsSettings,
  LyricsAppearanceSettings, 
  applyTextCase, 
  getFontFamilyStyle,
  getFontFamilyClass, 
  getAlignmentClass 
} from '../utils/lyricsSettings';
import { 
  Play, Pause, SkipForward, RotateCcw, Mic, Music, 
  FileText, ArrowLeft, Plus, Check, AlertCircle, 
  User, Library as LibraryIcon, Search, X, RefreshCw,
  Maximize2, Minimize2, Info, LogOut, QrCode, Clock, Volume2, Disc3,
  ChevronLeft, ChevronRight, Crosshair
} from 'lucide-react';
import {
  calculateCalibratedOffsetMs,
  clampLyricOffsetMs,
  formatCalibrationTimestamp,
  getCalibrationTargetTimeSec,
} from '../utils/lyricsCalibration';
import { filterSongs, SearchableSong } from '../lib/search-utils';
import { searchExternalRoomTracks } from '../lib/room-song-search';
import { isAutoplayBlockedError, shouldPlayBackgroundMusic, stopKaraokeAudio } from '../lib/room-audio-policy';
import {
  detectLibraryKeyboardMode,
  getLibraryKeyboardModePreference,
  LIBRARY_KEYBOARD_MODE_STORAGE_KEY,
  saveLibraryKeyboardModePreference,
  type LibraryKeyboardMode,
} from '../utils/libraryKeyboardMode';
import {
  selectCurrentPlayingSong,
  getUpcomingQueueItems,
  getQueueItemDisplayState,
  hasPreparingQueueItems,
} from '../lib/karaoke-queue-utils';
import { getAuthToken, getGuestToken } from '../lib/auth';
import { mergeFenceToken, sendHostHeartbeatRequest } from '../lib/room-heartbeat';
import { closePreviousSessionForRestart } from '../lib/session-restart';
import {
  getBackgroundMusicSettings,
  fetchServerBackgroundMusicSettings,
  resolveBackgroundMusicSettings,
  BACKGROUND_MUSIC_STORAGE_KEY,
  BackgroundMusicSettings,
  DEFAULT_BACKGROUND_MUSIC_SETTINGS,
} from '../utils/backgroundMusicSettings';
import {
  getKaraokeDefaultsSettings,
  fetchServerKaraokeDefaultsSettings,
  KaraokeDefaultsSettings,
  DEFAULT_KARAOKE_DEFAULTS_SETTINGS,
  AudioMode,
  LyricsMode
} from '../utils/karaokeDefaultsSettings';

export interface LyricWord {
  text: string;
  start: number;
}

export interface LyricLine {
  time: number;
  text: string;
  words?: LyricWord[];
}

interface SongItem extends SearchableSong {}

type ValidationStatus = 'loading' | 'valid' | 'not_found' | 'expired' | 'invalid_controller' | 'error';

export default function RoomSession() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const roleParam = searchParams.get('role');
  const urlControllerId = searchParams.get('controllerId');
  const getStoredControllerId = (sId?: string): string | null => {
    if (!sId) return null;
    try {
      return localStorage.getItem(`yimly_controller_${sId}`);
    } catch {
      return null;
    }
  };
  const controllerId = urlControllerId || getStoredControllerId(sessionId);
  const isHost = roleParam === 'host';
  const isDisplay = roleParam === 'display';
  const audioOutput = isDisplay && searchParams.get('audioOutput') === '1';
  const [displayAudioBlocked, setDisplayAudioBlocked] = useState(false);
  const lastSyncSentAtRef = useRef(0);
  const lastSyncPositionRef = useRef(0);
  const lastSyncAtRef = useRef(performance.now());

  useEffect(() => {
    if (sessionId && urlControllerId) {
      try {
        localStorage.setItem(`yimly_controller_${sessionId}`, urlControllerId);
      } catch {}
    }
  }, [sessionId, urlControllerId]);

  const [validationStatus, setValidationStatus] = useState<ValidationStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [restartError, setRestartError] = useState<string | null>(null);
  const [guestUsername, setGuestUsername] = useState<string>(() => {
    if (!sessionId) return '';
    try { return sessionStorage.getItem(`yimly_guest_name_${sessionId}`) || ''; } catch { return ''; }
  });

  const [session, setSession] = useState<any>(null);
  const sessionFenceTokenRef = useRef<number>(0);
  const [queue, setQueue] = useState<any[]>([]);
  const [ws, setWs] = useState<Socket | null>(null);
  const roomSocketJoinedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  // True only after the host's HTMLAudioElement confirms actual playback.
  const [karaokeAudioActuallyPlaying, setKaraokeAudioActuallyPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Advanced features state
  const [variant, setVariant] = useState<'original' | 'instrumental'>(() => {
    return getKaraokeDefaultsSettings().audioMode;
  });
  const [lrcOffset, setLrcOffset] = useState<number>(0); // in ms
  const [elrcOffset, setElrcOffset] = useState<number>(0); // in ms
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricsSettings, setLyricsSettings] = useState<LyricsAppearanceSettings>(() => {
    return getLyricsSettings();
  });
  const [currentSongDetails, setCurrentSongDetails] = useState<any>(null);
  const [currentSongAudioUrl, setCurrentSongAudioUrl] = useState<string | undefined>(undefined);

  const lastSongIdRef = useRef<number | null>(null);
  const prevSettingsJsonRef = useRef<string>('');

  // Synchronize and subscribe to canonical lyrics settings across storage, tabs, visibility, and session lifecycle
  useEffect(() => {
    const current = getLyricsSettings();
    setLyricsSettings(current);
    prevSettingsJsonRef.current = JSON.stringify(current);

    fetchServerLyricsSettings(sessionId).then((srv) => {
      if (srv) {
        setLyricsSettings(srv);
        prevSettingsJsonRef.current = JSON.stringify(srv);
      }
    });

    console.log('[LyricSettings] Host initialized');
    console.log('[LyricSettings] source: localStorage / server');
    console.log(`[LyricSettings] session: ${sessionId || 'unknown'}`);
    console.log(`[LyricSettings] font: ${current.highlighted.font}`);
    console.log(`[LyricSettings] currentSize: ${current.highlighted.size}`);
    console.log(`[LyricSettings] otherSize: ${current.unhighlighted.size}`);

    const handleSettingsChange = (e: any) => {
      const updated = e?.detail ? resolveLyricsSettings(e.detail) : getLyricsSettings();
      console.log('[LyricSettings] Updated from settings change event:', updated);
      setLyricsSettings(updated);
      prevSettingsJsonRef.current = JSON.stringify(updated);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (!e.key || e.key === 'yimly_lyrics_appearance_settings_v1') {
        const updated = getLyricsSettings();
        console.log('[LyricSettings] Updated from storage event:', updated);
        setLyricsSettings(updated);
        prevSettingsJsonRef.current = JSON.stringify(updated);
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        const latest = getLyricsSettings();
        setLyricsSettings(latest);
        prevSettingsJsonRef.current = JSON.stringify(latest);
      }
    };

    window.addEventListener('yimly_lyrics_settings_changed', handleSettingsChange);
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener('yimly_lyrics_settings_changed', handleSettingsChange);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [sessionId]);
  const [showLibrary, setShowLibrary] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lyricsFormat, setLyricsFormat] = useState<'elrc' | 'lrc'>(() => {
    return getKaraokeDefaultsSettings().lyricsMode;
  });
  const preferredLyricsFormatRef = useRef<'elrc' | 'lrc'>(getKaraokeDefaultsSettings().lyricsMode);
  const rawLyricsRef = useRef<string>('');
  const rawLyricsByFormatRef = useRef<{ lrc: string; elrc: string }>({ lrc: '', elrc: '' });

  const handleToggleLyricsFormat = () => {
    if (!currentSong || !currentSongDetails?.hasElrc) return;
    const newFormat = lyricsFormat === 'elrc' ? 'lrc' : 'elrc';
    preferredLyricsFormatRef.current = newFormat;
    setLyricsFormat(newFormat);
    const nextRawLyrics = rawLyricsByFormatRef.current[newFormat];
    if (nextRawLyrics) {
      rawLyricsRef.current = nextRawLyrics;
      const parsed = parseLrc(nextRawLyrics, newFormat);
      setLyrics(parsed);
    }
    sendPlaybackCommand({ command: 'SET_LYRICS_FORMAT', format: newFormat });
  };
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [isHeaderExpanded, setIsHeaderExpanded] = useState(false);
  const [isCalibratingOffset, setIsCalibratingOffset] = useState(false);
  const calibrationActiveLineRef = useRef<HTMLDivElement>(null);
  const [showQrPopover, setShowQrPopover] = useState(true);
  const [isRestartingSession, setIsRestartingSession] = useState(false);
  const [artworkFailed, setArtworkFailed] = useState(false);

  // Overflow menu and modals state (Host Only)
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);
  const [showSessionInfoModal, setShowSessionInfoModal] = useState(false);

  // Library modal search & songs (for Guest Controller)
  const [availableSongs, setAvailableSongs] = useState<SongItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showLibraryKeyboard, setShowLibraryKeyboard] = useState(false);
  const [keyboardModePreference, setKeyboardModePreference] = useState<LibraryKeyboardMode>(getLibraryKeyboardModePreference);
  const [detectedKeyboardMode, setDetectedKeyboardMode] = useState<'ui' | 'system'>(detectLibraryKeyboardMode);
  const resolvedKeyboardMode = keyboardModePreference === 'auto' ? detectedKeyboardMode : keyboardModePreference;
  const usesUiKeyboard = resolvedKeyboardMode === 'ui';
  const [searchSubmitNonce, setSearchSubmitNonce] = useState(0);
  const immediateSearchSubmitRef = useRef(false);
  const lastCompletedSearchQueryRef = useRef('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchAndKeyboardRef = useRef<HTMLDivElement>(null);
  const keyboardContainerRef = useRef<HTMLDivElement>(null);
  const typedWithPhysicalKeyRef = useRef(false);
  const focusKeyboardOnOpenRef = useRef(false);
  const [librarySearchResults, setLibrarySearchResults] = useState<SongItem[]>([]);
  const [externalSearchResults, setExternalSearchResults] = useState<any[]>([]);
  const [externalSearchError, setExternalSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [addingQueueKeys, setAddingQueueKeys] = useState<Set<string | number>>(() => new Set());
  const [addedQueueKeys, setAddedQueueKeys] = useState<Set<string | number>>(() => new Set());
  const inFlightQueueAddsRef = useRef<Set<string | number>>(new Set());
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  // Invalidates stale play() promises when Skip replaces the active media source.
  const playAttemptRef = useRef(0);
  const displayAudioRef = audioRef;
  const artworkImageRef = useRef<HTMLImageElement>(null);
  const artworkTileRef = useRef<HTMLDivElement>(null);
  const artworkGradientRef = useRef<HTMLDivElement>(null);
  const artworkGlowTopRef = useRef<HTMLDivElement>(null);
  const artworkGlowBottomRef = useRef<HTMLDivElement>(null);
  const artworkAnalyserRef = useRef<AnalyserNode | null>(null);
  const artworkAudioContextRef = useRef<AudioContext | null>(null);
  const artworkAudioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const restorePositionRef = useRef<{ time: number, playing: boolean } | null>(null);

  // Background Music State & Controller (Host Only)
  const bgmAudioRef = useRef<HTMLAudioElement>(null);
  const bgmSecondaryAudioRef = useRef<HTMLAudioElement>(null);
  const [bgmActiveDeck, setBgmActiveDeck] = useState<'primary' | 'secondary'>('primary');
  const [bgmTransitionTrack, setBgmTransitionTrack] = useState<{ id: number; title: string; artist: string; hasOriginal?: boolean; hasInstrumental?: boolean; variant?: string } | null>(null);
  const bgmTransitioningRef = useRef(false);
  const bgmTransitionNextIndexRef = useRef<number | null>(null);
  const bgmTransitionRafRef = useRef<number | null>(null);
  const [bgmSettings, setBgmSettings] = useState<BackgroundMusicSettings>(getBackgroundMusicSettings);
  const [bgmLibrary, setBgmLibrary] = useState<Array<{ id: number; title: string; artist: string; hasOriginal?: boolean; hasInstrumental?: boolean; variant?: string }>>([]);
  const bgmShuffleQueueRef = useRef<number[]>([]);
  const bgmCurrentIndexRef = useRef<number>(0);
  const [bgmCurrentSong, setBgmCurrentSong] = useState<{ id: number; title: string; artist: string; hasOriginal?: boolean; hasInstrumental?: boolean; variant?: string } | null>(null);
  const [bgmIsActive, setBgmIsActive] = useState<boolean>(false);
  const bgmSavedPosRef = useRef<{ songId: number | null; time: number }>({ songId: null, time: 0 });

  // TV Remote / D-pad Navigation Focus Management
  const playButtonRef = useRef<HTMLButtonElement>(null);
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);
  const lastFocusedTvIdRef = useRef<string | null>(null);
  const initialFocusSetRef = useRef(false);

  // Safe focus helper that prevents scroll on older WebKit and resets unwanted scroll
  const safeFocus = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      try {
        el.focus();
      } catch (err) {}
    }
    if (typeof window !== 'undefined') {
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        try {
          window.scrollTo(0, 0);
        } catch (e) {}
      }
      const rootEl = document.getElementById('room-session-root');
      if (rootEl && (rootEl.scrollTop !== 0 || rootEl.scrollLeft !== 0)) {
        rootEl.scrollTop = 0;
        rootEl.scrollLeft = 0;
      }
      const contentEl = document.getElementById('room-session-content');
      if (contentEl && (contentEl.scrollTop !== 0 || contentEl.scrollLeft !== 0)) {
        contentEl.scrollTop = 0;
        contentEl.scrollLeft = 0;
      }
      const sidebarEl = document.getElementById('room-session-sidebar');
      if (sidebarEl && (sidebarEl.scrollTop !== 0 || sidebarEl.scrollLeft !== 0)) {
        sidebarEl.scrollTop = 0;
        sidebarEl.scrollLeft = 0;
      }
      const mainEl = document.getElementById('room-session-main');
      if (mainEl && (mainEl.scrollTop !== 0 || mainEl.scrollLeft !== 0)) {
        mainEl.scrollTop = 0;
        mainEl.scrollLeft = 0;
      }
    }
  }, []);

  // Keep automatic device classification current when the browser's input capabilities change.
  useEffect(() => {
    const refreshDeviceMode = () => setDetectedKeyboardMode(detectLibraryKeyboardMode());
    const mediaQueries = ['(pointer: coarse)', '(pointer: fine)', '(pointer: none)']
      .map(query => {
        try { return window.matchMedia(query); } catch { return null; }
      })
      .filter((query): query is MediaQueryList => Boolean(query));
    for (const query of mediaQueries) {
      if (typeof query.addEventListener === 'function') query.addEventListener('change', refreshDeviceMode);
      else query.addListener?.(refreshDeviceMode);
    }
    window.addEventListener('resize', refreshDeviceMode);
    const refreshPreference = (event: StorageEvent) => {
      if (!event.key || event.key === LIBRARY_KEYBOARD_MODE_STORAGE_KEY) {
        setKeyboardModePreference(getLibraryKeyboardModePreference());
      }
    };
    window.addEventListener('storage', refreshPreference);
    return () => {
      for (const query of mediaQueries) {
        if (typeof query.removeEventListener === 'function') query.removeEventListener('change', refreshDeviceMode);
        else query.removeListener?.(refreshDeviceMode);
      }
      window.removeEventListener('resize', refreshDeviceMode);
      window.removeEventListener('storage', refreshPreference);
    };
  }, []);

  const handleKeyboardModePreferenceChange = (mode: LibraryKeyboardMode) => {
    setKeyboardModePreference(mode);
    saveLibraryKeyboardModePreference(mode);
    if (mode === 'system') {
      setShowLibraryKeyboard(false);
      focusKeyboardOnOpenRef.current = false;
    }
  };

  useEffect(() => {
    if (!usesUiKeyboard) {
      setShowLibraryKeyboard(false);
      focusKeyboardOnOpenRef.current = false;
    }
  }, [usesUiKeyboard]);

  // Ensure the on-screen keyboard always closes when the Add Songs panel closes
  useEffect(() => {
    if (!showLibrary) {
      setShowLibraryKeyboard(false);
      typedWithPhysicalKeyRef.current = false;
      focusKeyboardOnOpenRef.current = false;
    }
  }, [showLibrary]);

  // Move TV focus into the keyboard once React has committed its DOM nodes
  useEffect(() => {
    if (showLibrary && showLibraryKeyboard && focusKeyboardOnOpenRef.current) {
      focusKeyboardOnOpenRef.current = false;
      const firstKey = document.querySelector<HTMLElement>('[data-tv-id="kb-key-q"]');
      if (firstKey) safeFocus(firstKey);
    }
  }, [showLibrary, showLibraryKeyboard, safeFocus]);

  // Close the on-screen keyboard when clicking outside the search & keyboard container
  useEffect(() => {
    if (!showLibrary || !showLibraryKeyboard) return;
    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (searchAndKeyboardRef.current && !searchAndKeyboardRef.current.contains(target)) {
        setShowLibraryKeyboard(false);
        typedWithPhysicalKeyRef.current = false;
      }
    };
    document.addEventListener('click', handleDocumentClick);
    return () => document.removeEventListener('click', handleDocumentClick);
  }, [showLibrary, showLibraryKeyboard]);

  const handleVirtualKeyPress = useCallback((char: string) => {
    const inputEl = searchInputRef.current;
    const isInputFocused = Boolean(inputEl && document.activeElement === inputEl);
    const selStart = isInputFocused ? inputEl!.selectionStart : null;
    const selEnd = isInputFocused ? inputEl!.selectionEnd : null;

    setSearchQuery(prev => {
      const { value, nextCursor } = insertSearchTextAtCursor(prev, char, selStart, selEnd);
      if (isInputFocused && inputEl) {
        requestAnimationFrame(() => {
          try {
            inputEl.setSelectionRange(nextCursor, nextCursor);
          } catch {}
        });
      }
      return value;
    });
  }, []);

  const handleVirtualBackspace = useCallback(() => {
    const inputEl = searchInputRef.current;
    const isInputFocused = Boolean(inputEl && document.activeElement === inputEl);
    const selStart = isInputFocused ? inputEl!.selectionStart : null;
    const selEnd = isInputFocused ? inputEl!.selectionEnd : null;

    setSearchQuery(prev => {
      const { value, nextCursor } = backspaceSearchTextAtCursor(prev, selStart, selEnd);
      if (isInputFocused && inputEl) {
        requestAnimationFrame(() => {
          try {
            inputEl.setSelectionRange(nextCursor, nextCursor);
          } catch {}
        });
      }
      return value;
    });
  }, []);

  const handleVirtualClear = useCallback(() => {
    typedWithPhysicalKeyRef.current = false;
    setSearchQuery('');
  }, []);

  const handleSearchSubmit = useCallback(() => {
    const activeEl = document.activeElement as HTMLElement | null;
    const wasFocusInsideKeyboard = Boolean(
      activeEl && keyboardContainerRef.current && keyboardContainerRef.current.contains(activeEl)
    );

    typedWithPhysicalKeyRef.current = false;
    setShowLibraryKeyboard(false);

    const trimmed = searchQuery.trim();
    if (trimmed && (lastCompletedSearchQueryRef.current !== trimmed || isSearching)) {
      immediateSearchSubmitRef.current = true;
      setSearchSubmitNonce(n => n + 1);
    }

    if (wasFocusInsideKeyboard) {
      requestAnimationFrame(() => {
        const firstResultBtn = document.querySelector<HTMLElement>(
          '[data-tv-scroll-container="library"] button:not([disabled])'
        );
        safeFocus(firstResultBtn || searchInputRef.current);
      });
    }
  }, [searchQuery, isSearching, safeFocus]);

  // Ensure host room layout stays anchored at (0, 0) and does not scroll
  useEffect(() => {
    const handleScroll = () => {
      if (typeof window !== 'undefined' && (window.scrollY !== 0 || window.scrollX !== 0)) {
        window.scrollTo(0, 0);
      }
      const rootEl = document.getElementById('room-session-root');
      if (rootEl && rootEl.scrollTop !== 0) rootEl.scrollTop = 0;
      const contentEl = document.getElementById('room-session-content');
      if (contentEl && contentEl.scrollTop !== 0) contentEl.scrollTop = 0;
      const sidebarEl = document.getElementById('room-session-sidebar');
      if (sidebarEl && sidebarEl.scrollTop !== 0) sidebarEl.scrollTop = 0;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Track focused controls and provide a reliable visible focus ring on TV browsers.
  useEffect(() => {
    let focusedTvElement: HTMLElement | null = null;
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (!target || target === document.body) return;
      if (focusedTvElement && focusedTvElement !== target) {
        focusedTvElement.classList.remove('yk-tv-focused');
      }
      focusedTvElement = target;
      target.classList.add('yk-tv-focused');
      lastFocusedElementRef.current = target;
      const tvId = target.getAttribute('data-tv-id');
      if (tvId) lastFocusedTvIdRef.current = tvId;
    };
    const handleFocusOut = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target && target === focusedTvElement && !target.contains(e.relatedTarget as Node | null)) {
        target.classList.remove('yk-tv-focused');
        focusedTvElement = null;
      }
    };
    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
      focusedTvElement?.classList.remove('yk-tv-focused');
    };
  }, []);

  // Initial focus placement on Play button or primary action when Host room opens
  useEffect(() => {
    if (validationStatus === 'valid' && isHost) {
      if (initialFocusSetRef.current) return;
      const focusPrimary = () => {
        if (initialFocusSetRef.current) return;
        if (playButtonRef.current && !playButtonRef.current.hasAttribute('disabled')) {
          safeFocus(playButtonRef.current);
          initialFocusSetRef.current = true;
          return;
        }
        const candidate = document.querySelector<HTMLElement>(
          '[data-tv-id="play-button"], [data-tv-id="start-session-button"], [data-tv-id="header-start-session-button"]'
        );
        if (candidate && !candidate.hasAttribute('disabled')) {
          safeFocus(candidate);
          initialFocusSetRef.current = true;
        }
      };

      const t1 = setTimeout(focusPrimary, 100);
      const t2 = setTimeout(focusPrimary, 400);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
  }, [validationStatus, isHost, session?.id, safeFocus]);

  // Focus recovery if focus lands back on body unexpectedly during TV navigation
  useEffect(() => {
    if (validationStatus === 'valid' && isHost && lastFocusedTvIdRef.current) {
      if (document.activeElement === document.body) {
        const prevEl = document.querySelector<HTMLElement>(`[data-tv-id="${lastFocusedTvIdRef.current}"]`);
        if (prevEl && !prevEl.hasAttribute('disabled')) {
          safeFocus(prevEl);
        }
      }
    }
  }, [validationStatus, isHost, safeFocus]);

  // Overlay Focus Traps and Restoration
  useEffect(() => {
    if (showEndSessionModal) {
      const t = setTimeout(() => {
        const cancelBtn = document.querySelector<HTMLElement>('[data-tv-id="end-session-cancel"]');
        if (cancelBtn) safeFocus(cancelBtn);
      }, 50);
      return () => clearTimeout(t);
    }
  }, [showEndSessionModal, safeFocus]);

  useEffect(() => {
    if (showSessionInfoModal) {
      const t = setTimeout(() => {
        const closeBtn = document.querySelector<HTMLElement>('[data-tv-id="session-info-close"]');
        if (closeBtn) safeFocus(closeBtn);
      }, 50);
      return () => clearTimeout(t);
    }
  }, [showSessionInfoModal, safeFocus]);

  useEffect(() => {
    if (showLibrary) {
      if (usesUiKeyboard) setShowLibraryKeyboard(true);
      const t = setTimeout(() => {
        const searchInput = document.querySelector<HTMLElement>('[data-tv-id="library-search"]');
        if (searchInput) safeFocus(searchInput);
      }, 50);
      return () => clearTimeout(t);
    }
  }, [showLibrary, usesUiKeyboard, safeFocus]);

  // Focus restoration on modal / popover close
  const prevShowLibraryRef = useRef(showLibrary);
  useEffect(() => {
    if (prevShowLibraryRef.current && !showLibrary) {
      const addSongBtn = document.querySelector<HTMLElement>('[data-tv-id="header-add-song-button"]');
      if (addSongBtn) safeFocus(addSongBtn);
    }
    prevShowLibraryRef.current = showLibrary;
  }, [showLibrary, safeFocus]);

  const prevShowQrRef = useRef(showQrPopover);
  useEffect(() => {
    if (prevShowQrRef.current && !showQrPopover) {
      const qrBtn = document.querySelector<HTMLElement>('[data-tv-id="qr-toggle-button"]');
      if (qrBtn) safeFocus(qrBtn);
    }
    prevShowQrRef.current = showQrPopover;
  }, [showQrPopover, safeFocus]);

  const prevShowSessionInfoRef = useRef(showSessionInfoModal);
  useEffect(() => {
    if (prevShowSessionInfoRef.current && !showSessionInfoModal) {
      const infoBtn = document.querySelector<HTMLElement>('[data-tv-id="session-info-button"]');
      if (infoBtn) safeFocus(infoBtn);
    }
    prevShowSessionInfoRef.current = showSessionInfoModal;
  }, [showSessionInfoModal, safeFocus]);

  // Keydown Spatial & Back Key Handler for TV Remote / Keyboard
  useEffect(() => {
    if (!isHost || !currentSong) return;

    const getFocusable = (container: HTMLElement | Document = document): HTMLElement[] => {
      const selectors = [
        'button:not([disabled])',
        'input:not([disabled])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"]):not([disabled])',
        'a[href]'
      ].join(',');

      return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(el => {
        if (el.offsetWidth === 0 || el.offsetHeight === 0) return false;
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return false;
        return true;
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const rawKey = e.key || '';
      const key = rawKey.toLowerCase();
      const keyCode = e.keyCode || e.which || 0;

      const isUpKey = key === 'arrowup' || key === 'up' || key === 'dpad_up' || keyCode === 38 || keyCode === 19;
      const isDownKey = key === 'arrowdown' || key === 'down' || key === 'dpad_down' || keyCode === 40 || keyCode === 20;
      const isLeftKey = key === 'arrowleft' || key === 'left' || key === 'dpad_left' || keyCode === 37 || keyCode === 21;
      const isRightKey = key === 'arrowright' || key === 'right' || key === 'dpad_right' || keyCode === 39 || keyCode === 22;
      const isDpad = isUpKey || isDownKey || isLeftKey || isRightKey;

      const isSelect = key === 'enter' || key === ' ' || key === 'select' ||
                       keyCode === 13 || keyCode === 32 || keyCode === 29443 || keyCode === 23 || keyCode === 66;

      const isBack = key === 'escape' || key === 'backspace' || key === 'goback' || key === 'back' ||
                     keyCode === 27 || keyCode === 8 || keyCode === 10009 || keyCode === 461 || keyCode === 4;

      // Track direct physical keyboard typing inside the search input so physical Enter submits normally
      if (
        showLibrary &&
        !showLibraryKeyboard &&
        document.activeElement === searchInputRef.current &&
        rawKey.length === 1 &&
        rawKey !== ' ' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        typedWithPhysicalKeyRef.current = true;
      }

      // 1. Handle TV Remote Back / Escape Key
      if (isBack) {
        if (isCalibratingOffset) {
          e.preventDefault();
          setIsCalibratingOffset(false);
          const adjustBtn = document.querySelector<HTMLElement>('[data-tv-id="offset-adjust-button"]');
          safeFocus(adjustBtn || lastFocusedElementRef.current);
          return;
        }
        if (showEndSessionModal) {
          e.preventDefault();
          setShowEndSessionModal(false);
          safeFocus(lastFocusedElementRef.current);
          return;
        }
        if (showSessionInfoModal) {
          e.preventDefault();
          setShowSessionInfoModal(false);
          safeFocus(lastFocusedElementRef.current);
          return;
        }
        if (showLibrary) {
          const activeEl = document.activeElement as HTMLElement;
          const isBackspaceKey = key === 'backspace' || keyCode === 8;
          if (isBackspaceKey && activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
            return; // Allow Backspace to handle text deletion
          }
          e.preventDefault();
          if (showLibraryKeyboard) {
            setShowLibraryKeyboard(false);
            typedWithPhysicalKeyRef.current = false;
            if (activeEl && keyboardContainerRef.current?.contains(activeEl)) {
              safeFocus(searchInputRef.current);
            }
            return;
          }
          setShowLibrary(false);
          safeFocus(lastFocusedElementRef.current);
          return;
        }
        // Return focus to Play button if somewhere else
        const playBtn = playButtonRef.current || document.querySelector<HTMLElement>('[data-tv-id="play-button"]');
        if (playBtn && document.activeElement !== playBtn && !playBtn.hasAttribute('disabled')) {
          e.preventDefault();
          safeFocus(playBtn);
          return;
        }
      }

      // 2. Handle OK / Select Key
      if (isSelect) {
        const activeEl = document.activeElement as HTMLElement | null;
        const isExplicitRemoteSelect =
          key === 'select' || keyCode === 29443 || keyCode === 23 || keyCode === 66;
        const isEnterKey = key === 'enter' || keyCode === 13;

        if (showLibrary && activeEl && activeEl === searchInputRef.current) {
          if (
            !showLibraryKeyboard &&
            usesUiKeyboard &&
            (isExplicitRemoteSelect || (isEnterKey && !typedWithPhysicalKeyRef.current))
          ) {
            e.preventDefault();
            focusKeyboardOnOpenRef.current = true;
            setShowLibraryKeyboard(true);
            return;
          }
          if (showLibraryKeyboard && usesUiKeyboard && isExplicitRemoteSelect) {
            e.preventDefault();
            const firstKey = document.querySelector<HTMLElement>('[data-tv-id="kb-key-q"]');
            if (firstKey) safeFocus(firstKey);
            return;
          }
          if (isEnterKey) {
            e.preventDefault();
            handleSearchSubmit();
            return;
          }
        }

        // Activate focused buttons when a Smart TV remote sends a non-Enter/Space Select keyCode
        if (isExplicitRemoteSelect && activeEl && activeEl !== document.body && activeEl.tagName === 'BUTTON') {
          e.preventDefault();
          activeEl.click();
          return;
        }

        if (document.activeElement === document.body) {
          e.preventDefault();
          const playBtn = playButtonRef.current || document.querySelector<HTMLElement>('[data-tv-id="play-button"], [data-tv-id="start-session-button"]');
          if (playBtn) {
            safeFocus(playBtn);
            playBtn.click();
          }
          return;
        }
      }

      // 3. Handle D-pad Spatial Navigation
      if (isDpad) {
        const activeEl = (document.activeElement as HTMLElement) || document.body;

        // Let native selects handle D-pad option changes for the keyboard override.
        if (activeEl.tagName === 'SELECT') return;

        // Allow range slider native left/right adjustment
        if (activeEl.tagName === 'INPUT' && (activeEl as HTMLInputElement).type === 'range') {
          if (isLeftKey || isRightKey) {
            return;
          }
        }

        // Allow text input left/right cursor movement
        if (activeEl.tagName === 'INPUT' && (activeEl as HTMLInputElement).type === 'text') {
          if (isLeftKey || isRightKey) {
            return;
          }
        }

        e.preventDefault();

        const isRight = isRightKey;
        const isLeft = isLeftKey;
        const isDown = isDownKey;
        const isUp = isUpKey;

        // Determine container scope (explicitly targeted via data-modal-container to avoid matching #room-session-root)
        let searchContainer: HTMLElement | Document = document;
        if (showEndSessionModal || showSessionInfoModal) {
          const activeModal = document.querySelector<HTMLElement>('[data-modal-container]');
          if (activeModal) {
            searchContainer = activeModal;
          }
        }

        const candidates = getFocusable(searchContainer);
        if (candidates.length === 0) return;

        // Fallback recovery if focus is on body, outside active scope, or lost on an ineligible element
        if (activeEl === document.body || !searchContainer.contains(activeEl) || !candidates.includes(activeEl)) {
          const defaultTarget = candidates.find(c => c.getAttribute('data-tv-id') === 'play-button') || candidates[0];
          if (defaultTarget) safeFocus(defaultTarget);
          return;
        }

        const navCandidates = candidates.filter(c => c !== activeEl);
        if (navCandidates.length === 0) return;

        const activeRect = activeEl.getBoundingClientRect();
        const activeCenterX = activeRect.left + activeRect.width / 2;
        const activeCenterY = activeRect.top + activeRect.height / 2;

        let bestCandidate: HTMLElement | null = null;
        let minScore = Infinity;

        for (const cand of navCandidates) {
          const candRect = cand.getBoundingClientRect();
          const candCenterX = candRect.left + candRect.width / 2;
          const candCenterY = candRect.top + candRect.height / 2;

          let isDirectionValid = false;
          let score = Infinity;

          if (isRight) {
            if (candCenterX > activeCenterX + 2 || candRect.left >= activeRect.right - 5) {
              isDirectionValid = true;
              const dx = Math.max(0, candRect.left - activeRect.right);
              const dy = Math.abs(candCenterY - activeCenterY);
              score = dx + dy * 2.5;
            }
          } else if (isLeft) {
            if (candCenterX < activeCenterX - 2 || candRect.right <= activeRect.left + 5) {
              isDirectionValid = true;
              const dx = Math.max(0, activeRect.left - candRect.right);
              const dy = Math.abs(candCenterY - activeCenterY);
              score = dx + dy * 2.5;
            }
          } else if (isDown) {
            if (candCenterY > activeCenterY + 2 || candRect.top >= activeRect.bottom - 5) {
              isDirectionValid = true;
              const dy = Math.max(0, candRect.top - activeRect.bottom);
              const clampedX = Math.max(candRect.left, Math.min(activeCenterX, candRect.right));
              const dx = Math.abs(clampedX - activeCenterX);
              score = dy + dx * 2.5;
            }
          } else if (isUp) {
            if (candCenterY < activeCenterY - 2 || candRect.bottom <= activeRect.top + 5) {
              isDirectionValid = true;
              const dy = Math.max(0, activeRect.top - candRect.bottom);
              const clampedX = Math.max(candRect.left, Math.min(activeCenterX, candRect.right));
              const dx = Math.abs(clampedX - activeCenterX);
              score = dy + dx * 2.5;
            }
          }

          if (isDirectionValid && score < minScore) {
            minScore = score;
            bestCandidate = cand;
          }
        }

        if (bestCandidate) {
          safeFocus(bestCandidate);

          // safeFocus intentionally prevents the browser from scrolling the room page.
          // When navigating the song catalogue, scroll only its list viewport so the
          // newly focused song action remains visible on TV screens.
          if (showLibrary) {
            const listViewport = bestCandidate.closest<HTMLElement>('[data-tv-scroll-container="library"]');
            if (listViewport) {
              const focusedRect = bestCandidate.getBoundingClientRect();
              const viewportRect = listViewport.getBoundingClientRect();
              const topOverflow = focusedRect.top - viewportRect.top;
              const bottomOverflow = focusedRect.bottom - viewportRect.bottom;

              if (topOverflow < 0) {
                listViewport.scrollTop += topOverflow - 12;
              } else if (bottomOverflow > 0) {
                listViewport.scrollTop += bottomOverflow + 12;
              }
            }
          }
        }
        // When no candidate exists in the requested direction, keep focus at the current boundary
      }
    };

    // Capture remote key events before nested controls or browser handlers can swallow them.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isHost, showEndSessionModal, showSessionInfoModal, showLibrary, showLibraryKeyboard, handleSearchSubmit, safeFocus]);

  // Feature detect if native Element Fullscreen API is available
  const isNativeFullscreenSupported = () => {
    if (typeof document === 'undefined') return false;
    const doc = document as any;
    const docEl = document.documentElement as any;
    return Boolean(
      (docEl.requestFullscreen ||
       docEl.webkitRequestFullscreen ||
       docEl.mozRequestFullScreen ||
       docEl.msRequestFullscreen) &&
      doc.fullscreenEnabled !== false &&
      doc.webkitFullscreenEnabled !== false &&
      doc.mozFullScreenEnabled !== false &&
      doc.msFullscreenEnabled !== false
    );
  };

  // Fullscreen change listener with vendor prefixes for iOS Safari
  useEffect(() => {
    const handleFullscreenChange = () => {
      const doc = document as any;
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement;
      setIsFullscreen(Boolean(fsEl));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.documentElement.classList.remove('ios-fullscreen-fallback');
      document.body.classList.remove('ios-fullscreen-fallback');
    };
  }, []);

  const toggleFullscreen = () => {
    try {
      const doc = document as any;
      const docEl = document.documentElement as any;

      if (isNativeFullscreenSupported()) {
        const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement;

        if (!fsEl) {
          if (docEl.requestFullscreen) {
            docEl.requestFullscreen().catch((err: any) => console.warn('Fullscreen request failed:', err));
          } else if (docEl.webkitRequestFullscreen) {
            docEl.webkitRequestFullscreen();
          } else if (docEl.msRequestFullscreen) {
            docEl.msRequestFullscreen();
          }
        } else {
          if (doc.exitFullscreen) {
            doc.exitFullscreen().catch((err: any) => console.warn('Exit fullscreen failed:', err));
          } else if (doc.webkitExitFullscreen) {
            doc.webkitExitFullscreen();
          } else if (doc.msExitFullscreen) {
            doc.msExitFullscreen();
          }
        }
        return;
      }

      // Fallback ONLY for legacy browsers lacking native Element Fullscreen API (iOS 10 Safari)
      const nextFullscreen = !isFullscreen;
      setIsFullscreen(nextFullscreen);

      if (nextFullscreen) {
        document.documentElement.classList.add('ios-fullscreen-fallback');
        document.body.classList.add('ios-fullscreen-fallback');
        try {
          window.scrollTo(0, 1);
        } catch (e) {}
      } else {
        document.documentElement.classList.remove('ios-fullscreen-fallback');
        document.body.classList.remove('ios-fullscreen-fallback');
      }

      try {
        window.dispatchEvent(new Event('resize'));
      } catch (e) {}
    } catch (e) {
      console.warn('Fullscreen toggle failed:', e);
    }
  };

  // Generate QR code for guest join
  useEffect(() => {
    if (session?.roomCode) {
      const cleanCode = String(session.roomCode).replace(/\s+/g, '');
      const joinUrl = `${window.location.origin}/join?session=${cleanCode}`;
      QRCode.toDataURL(joinUrl, {
        width: 320,
        margin: 1,
        color: {
          dark: '#000000',
          light: '#ffffff'
        }
      })
        .then(url => setQrCodeDataUrl(url))
        .catch(err => console.error('QR generation error:', err));
    }
  }, [session?.roomCode]);

  // 1. Validate access by requesting the authoritative session state.
  // Guests present their room-scoped guest JWT; signed-in hosts use the HttpOnly cookie.
  useEffect(() => {
    let isMounted = true;

    async function validate() {
      if (!sessionId) {
        setValidationStatus('not_found');
        setErrorMessage('Session ID is missing.');
        return;
      }

      try {
        const guestJwt = getGuestToken(sessionId);
        const headers = new Headers();
        if (guestJwt) headers.set('Authorization', `Bearer ${guestJwt}`);
        const res = await fetch(`/api/karaoke/sessions/${sessionId}/state`, {
          credentials: 'include',
          headers,
        });
        const data: any = await res.json().catch(() => ({}));
        if (!isMounted) return;

        const state = data.state || data;
        if (res.ok && state.session) {
          if (state.session.status === 'closed') {
            setValidationStatus('expired');
            setErrorMessage('This karaoke room has ended.');
            return;
          }
          const nextFence = mergeFenceToken(sessionFenceTokenRef.current, state.session.fenceToken);
          sessionFenceTokenRef.current = nextFence;
          setSession({ ...state.session, fenceToken: nextFence });
          setQueue(state.queue || []);
          if (state.playback) {
            setPlaying(Boolean(state.playback.playing));
            setCurrentTime(Number(state.playback.positionSeconds) || 0);
            if (state.playback.variant) setVariant(state.playback.variant);
            if (state.playback.lyricsFormat) {
              setLyricsFormat(state.playback.lyricsFormat);
              preferredLyricsFormatRef.current = state.playback.lyricsFormat;
            }
            if (typeof state.playback.lrcOffsetMs === 'number') setLrcOffset(state.playback.lrcOffsetMs);
            if (typeof state.playback.elrcOffsetMs === 'number') setElrcOffset(state.playback.elrcOffsetMs);
          }
          setValidationStatus('valid');
          return;
        }

        if (res.status === 404 || data.code === 'SESSION_NOT_FOUND') {
          setValidationStatus('not_found');
          setErrorMessage(data.message || data.error || 'The requested karaoke room does not exist.');
        } else if (res.status === 410 || data.code === 'SESSION_CLOSED') {
          setValidationStatus('expired');
          setErrorMessage(data.message || data.error || 'This karaoke room has ended or expired.');
        } else if (res.status === 401 || res.status === 403) {
          setValidationStatus('invalid_controller');
          setErrorMessage(data.message || data.error || 'Guest access rejected: valid room credentials are required.');
        } else {
          setValidationStatus('error');
          setErrorMessage(data.message || data.error || 'Unable to access room.');
        }
      } catch (err) {
        if (!isMounted) return;
        console.error('Room validation error:', err);
        setValidationStatus('error');
        setErrorMessage('Failed to connect to the karaoke server.');
      }
    }

    void validate();
    return () => { isMounted = false; };
  }, [sessionId, roleParam, controllerId, isDisplay]);

  // 2. Fetch Session State & Queue
  const fetchState = async () => {
    if (!sessionId) return;
    try {
      const guestJwt = getGuestToken(sessionId);
      const headers = new Headers();
      if (guestJwt) headers.set('Authorization', `Bearer ${guestJwt}`);
      const res = await fetch(`/api/karaoke/sessions/${sessionId}/state`, {
        credentials: 'include',
        headers,
      });
      if (!res.ok) return;
      const data = await res.json();
      const state = data.state || data;
      if (state.session) {
        const nextFence = mergeFenceToken(sessionFenceTokenRef.current, state.session.fenceToken);
        sessionFenceTokenRef.current = nextFence;
        setSession({ ...state.session, fenceToken: nextFence });
      }
      setQueue(state.queue || []);
      const playback = state.playback;
      if (playback) {
        if (typeof playback.playing === 'boolean') setPlaying(playback.playing);
        if (typeof playback.positionSeconds === 'number' && Number.isFinite(playback.positionSeconds)) {
          setCurrentTime(playback.positionSeconds);
        }
        if (playback.variant) setVariant(playback.variant);
        if (playback.lyricsFormat) {
          const format = playback.lyricsFormat as 'lrc' | 'elrc';
          setLyricsFormat(format);
          preferredLyricsFormatRef.current = format;
          const raw = rawLyricsByFormatRef.current[format];
          if (raw) {
            rawLyricsRef.current = raw;
            setLyrics(parseLrc(raw, format));
          }
        }
        if (typeof playback.lrcOffsetMs === 'number') setLrcOffset(playback.lrcOffsetMs);
        if (typeof playback.elrcOffsetMs === 'number') setElrcOffset(playback.elrcOffsetMs);
      }
    } catch (e) {
      console.error('[STATE] Failed to fetch session state:', e);
    }
  };

  const sendPlaybackCommand = (command: Record<string, unknown>) => {
    if (!sessionId) return;
    if (ws?.connected && roomSocketJoinedRef.current) {
      // The gateway broadcasts the committed room state before acknowledging.
      // Only fetch a snapshot if the command was rejected.
      ws.emit('playback:command', { sessionId, ...command }, (ack: { ok?: boolean; error?: string }) => {
        if (!ack?.ok) {
          console.warn('Playback command was rejected:', ack?.error || 'Unknown socket error');
          void fetchState();
        }
      });
      return;
    }
    // Do not race the state refresh against the command transaction.
    void fetch(`/api/karaoke/sessions/${sessionId}/command`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }).then(async (response) => {
      if (!response.ok) throw new Error(`Playback command failed with HTTP ${response.status}`);
      await fetchState();
    }).catch((error) => console.error('Playback command failed:', error));
  };

  // 3. Join the shared Socket.IO karaoke namespace. User sessions authenticate
  // with the HttpOnly cookie; mobile guests use their room-scoped guest JWT.
  useEffect(() => {
    if (validationStatus !== 'valid' || !sessionId) return;

    let intentionallyClosed = false;
    const guestJwt = getGuestToken(sessionId);
    const socket: Socket = io(`${window.location.origin}/karaoke`, {
      autoConnect: false,
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      auth: guestJwt ? { guestJwt } : {},
    });

    const joinPayload = {
      sessionId,
      role: isHost ? 'stage' : isDisplay ? 'display' : 'guest',
      ...(controllerId ? { controllerId } : {}),
    };

    socket.on('connect', () => {
      socket.emit('room:join', joinPayload, (ack: any) => {
        if (!ack?.ok) {
          setValidationStatus('invalid_controller');
          setErrorMessage(ack?.error || 'Unable to join the karaoke room.');
          socket.disconnect();
          return;
        }
        roomSocketJoinedRef.current = true;
        if (typeof ack?.fenceToken === 'number') {
          const nextFence = mergeFenceToken(sessionFenceTokenRef.current, ack.fenceToken);
          sessionFenceTokenRef.current = nextFence;
          setSession((prev: any) =>
            prev ? { ...prev, fenceToken: mergeFenceToken(Number(prev.fenceToken ?? 0), nextFence) } : prev,
          );
        }
        void fetchState();
      });
    });

    socket.on('room:state', () => {
      void fetchState();
    });

    socket.on('playback:sync', (pulse: any) => {
      if (typeof pulse?.playing === 'boolean') setPlaying(pulse.playing);
      if (Number.isFinite(Number(pulse?.positionSeconds))) {
        const syncedPosition = Number(pulse.positionSeconds);
        const isHostAudioActive = isHost && audioRef.current && !audioRef.current.paused;
        if (!isHostAudioActive) setCurrentTime(syncedPosition);
        lastSyncPositionRef.current = syncedPosition;
        lastSyncAtRef.current = performance.now();
        if (isDisplay && audioOutput && audioRef.current) {
          if (Math.abs(audioRef.current.currentTime - syncedPosition) > 0.65) {
            audioRef.current.currentTime = syncedPosition;
          }
          if (pulse.playing) {
            audioRef.current.play().then(() => setDisplayAudioBlocked(false)).catch(() => setDisplayAudioBlocked(true));
          } else {
            audioRef.current.pause();
          }
        }
      }
    });

    socket.on('room:closed', () => {
      intentionallyClosed = true;
      setValidationStatus('expired');
      setErrorMessage('The host has closed the session.');
    });

    socket.on('room:error', (payload: any) => {
      setErrorMessage(payload?.message || 'The room connection was rejected.');
      if (['SESSION_REVOKED', 'GUEST_REVOKED', 'GUEST_TOKEN_SUPERSEDED', 'UNAUTHORIZED'].includes(payload?.code)) {
        setValidationStatus('invalid_controller');
      }
    });

    socket.on('pipeline:job-updated', () => {
      void fetchState();
    });

    socket.on('connect_error', (error: Error) => {
      console.warn('[Socket.IO] Connection failed:', error.message);
    });

    socket.on('disconnect', (reason: string) => {
      roomSocketJoinedRef.current = false;
      if (!intentionallyClosed && reason === 'io server disconnect') {
        socket.connect();
      }
    });

    socket.connect();
    setWs(socket);

    const handleTabRecheck = () => {
      if (document.visibilityState === 'visible' && !intentionallyClosed && !socket.connected) {
        socket.connect();
      }
    };
    document.addEventListener('visibilitychange', handleTabRecheck);

    return () => {
      intentionallyClosed = true;
      roomSocketJoinedRef.current = false;
      document.removeEventListener('visibilitychange', handleTabRecheck);
      if (socket.connected) socket.emit('room:leave', { sessionId });
      socket.disconnect();
      setWs((current) => current === socket ? null : current);
    };
  }, [validationStatus, sessionId, isHost, isDisplay, controllerId]);

  // 4. Host Heartbeat Loop to prevent session timeouts & keep fenceToken synchronized
  useEffect(() => {
    if (!isHost || validationStatus !== 'valid' || !sessionId) return;

    let cancelled = false;

    const sendHeartbeat = async () => {
      const decision = await sendHostHeartbeatRequest({
        sessionId,
        fenceToken: sessionFenceTokenRef.current,
      });
      if (cancelled) return;

      if (decision.kind === 'ok') {
        if (decision.fenceToken !== null) {
          const nextFence = mergeFenceToken(sessionFenceTokenRef.current, decision.fenceToken);
          sessionFenceTokenRef.current = nextFence;
          setSession((prev: any) =>
            prev ? { ...prev, fenceToken: mergeFenceToken(Number(prev.fenceToken ?? 0), nextFence) } : prev,
          );
        }
        return;
      }

      if (decision.kind === 'resync') {
        await fetchState();
        return;
      }

      if (decision.kind === 'expired') {
        setValidationStatus('expired');
        setErrorMessage(decision.message);
        return;
      }

      if (decision.kind === 'not_found') {
        setValidationStatus('not_found');
        setErrorMessage(decision.message);
        return;
      }

      if (decision.kind === 'unauthorized') {
        setValidationStatus('invalid_controller');
        setErrorMessage(decision.message);
      }
    };

    void sendHeartbeat();
    const interval = setInterval(() => {
      void sendHeartbeat();
    }, 15000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void sendHeartbeat();
        void fetchState();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    window.addEventListener('online', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      window.removeEventListener('online', handleVisibilityOrFocus);
    };
  }, [isHost, validationStatus, sessionId]);

  // Determine current song: backend is authoritative — only select an item with status === 'playing' and a valid songId.
  const currentSong = selectCurrentPlayingSong(queue);
  useEffect(() => {
    const songId = Number(currentSong?.songId);
    if (!songId || !sessionId) {
      setCurrentSongAudioUrl(undefined);
      return;
    }

    const controller = new AbortController();
    const guestJwt = getGuestToken(sessionId);
    const headers = guestJwt ? { Authorization: `Bearer ${guestJwt}` } : {};
    setCurrentSongAudioUrl(undefined);

    fetch(`/api/songs/${songId}/stream-ticket`, {
      method: 'POST',
      credentials: 'include',
      headers,
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Audio ticket request failed: ${response.status}`);
        return response.json();
      })
      .then((payload) => {
        if (controller.signal.aborted || typeof payload.ticket !== 'string') return;
        setCurrentSongAudioUrl(
          `/api/songs/${songId}/audio?variant=${variant}&ticket=${encodeURIComponent(payload.ticket)}`,
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) console.error('[AUDIO] Failed to issue stream ticket:', error);
      });

    return () => controller.abort();
  }, [currentSong?.songId, sessionId, variant]);


  // Fetch song details and lyrics whenever currentSong changes
  useEffect(() => {
    let isCancelled = false;

    if (lastSongIdRef.current !== null && lastSongIdRef.current !== currentSong?.songId) {
      const currentSettings = getLyricsSettings();
      const currentJson = JSON.stringify(currentSettings);
      if (currentJson !== prevSettingsJsonRef.current && prevSettingsJsonRef.current !== '') {
        console.warn('[LyricSettings] WARNING: settings changed during song transition');
      }
    }
    lastSongIdRef.current = currentSong?.songId ?? null;

    // Reset lyrics, calibration mode, and previous audio error upon song switch
    setLyrics([]);
    setIsCalibratingOffset(false);
    setAudioError(null);
    setArtworkFailed(false);

    if (currentSong?.songId) {
      const songId = currentSong.songId;

      const guestJwt = getGuestToken(sessionId);
      const guestHeaders = guestJwt ? { Authorization: `Bearer ${guestJwt}` } : {};
      Promise.allSettled([
        fetch(`/api/songs/${songId}`, { credentials: 'include', headers: guestHeaders }).then(async res => {
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            const payload = await res.json();
            return payload.song || payload;
          }
          return null;
        }),
        fetch(`/api/songs/${songId}/lyrics`, { credentials: 'include', headers: guestHeaders }).then(async res => {
          if (!res.ok) throw new Error('No lyrics');
          return await res.json();
        })
      ]).then(([detailsResult, lyricsResult]) => {
        if (isCancelled) return;

        const data = detailsResult.status === 'fulfilled' ? detailsResult.value : null;
        const lyricPayload = lyricsResult.status === 'fulfilled' ? lyricsResult.value : null;

        if (data) {
          setCurrentSongDetails(data);
          setLrcOffset(typeof data.lrcOffsetMs === 'number' ? data.lrcOffsetMs : 0);
          setElrcOffset(typeof data.elrcOffsetMs === 'number' ? data.elrcOffsetMs : 0);
        }

        const lrcText = typeof lyricPayload?.lrc === 'string' ? lyricPayload.lrc : '';
        const elrcText = typeof lyricPayload?.elrc === 'string' ? lyricPayload.elrc : '';
        rawLyricsByFormatRef.current = { lrc: lrcText, elrc: elrcText };
        const preferred = preferredLyricsFormatRef.current;
        const format = preferred === 'elrc' && elrcText
          ? 'elrc'
          : lrcText
            ? 'lrc'
            : elrcText
              ? 'elrc'
              : 'lrc';
        const lyricsText = format === 'elrc' ? elrcText : lrcText;
        setLyricsFormat(format);
        rawLyricsRef.current = lyricsText;
        setLyrics(lyricsText ? parseLrc(lyricsText, format) : []);
      }).catch(err => {
        if (!isCancelled) {
          console.error('Failed to load song resources:', err);
        }
      });
    } else {
      setCurrentSongDetails(null);
      setLyrics([]);
    }

    return () => {
      isCancelled = true;
    };
  }, [currentSong?.songId, sessionId]);

  // Load songs for song picker modal (guests only)
  useEffect(() => {
    if (showLibrary) {
      fetch('/api/songs', { credentials: 'include', headers: getGuestToken(sessionId) ? { Authorization: `Bearer ${getGuestToken(sessionId)}` } : {} })
        .then(async res => {
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            return await res.json();
          }
          return [];
        })
        .then(data => setAvailableSongs(Array.isArray(data) ? data : data.items || []))
        .catch(err => console.error('Failed to load songs:', err));
    }
  }, [showLibrary]);

  // Search the local catalogue and the external downloader independently.
  // /api/songs only searches tracks already in the catalogue; external matches
  // come from POST /api/downloader/resolve.
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      lastCompletedSearchQueryRef.current = '';
      setLibrarySearchResults([]);
      setExternalSearchResults([]);
      setExternalSearchError(null);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const delay = immediateSearchSubmitRef.current ? 0 : 400;
    immediateSearchSubmitRef.current = false;
    setIsSearching(true);
    setExternalSearchError(null);

    const handler = setTimeout(() => {
      const guestJwt = getGuestToken(sessionId);
      const headers = guestJwt ? { Authorization: `Bearer ${guestJwt}` } : {};
      const catalogueRequest = fetch(`/api/songs?query=${encodeURIComponent(trimmed)}&limit=50`, {
        credentials: 'include',
        headers,
        signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error(`Catalogue search failed (HTTP ${response.status})`);
        const data = await response.json();
        return Array.isArray(data) ? data : data.items || data.songs || [];
      });

      const externalRequest = searchExternalRoomTracks(trimmed, guestJwt, controller.signal);

      Promise.allSettled([catalogueRequest, externalRequest]).then(([catalogueResult, externalResult]) => {
        if (cancelled) return;
        lastCompletedSearchQueryRef.current = trimmed;

        if (catalogueResult.status === 'fulfilled') {
          setLibrarySearchResults(catalogueResult.value);
        } else if (catalogueResult.reason?.name !== 'AbortError') {
          console.error('Failed to search catalogue songs:', catalogueResult.reason);
          setLibrarySearchResults([]);
        }

        if (externalResult.status === 'fulfilled') {
          setExternalSearchResults(externalResult.value);
          setExternalSearchError(null);
        } else if (externalResult.reason?.name !== 'AbortError') {
          console.error('Failed to search downloadable songs:', externalResult.reason);
          setExternalSearchResults([]);
          setExternalSearchError(externalResult.reason instanceof Error
            ? externalResult.reason.message
            : 'External download search is unavailable.');
        }
      }).finally(() => {
        if (!cancelled) setIsSearching(false);
      });
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(handler);
      controller.abort();
    };
  }, [searchQuery, searchSubmitNonce, sessionId]);

  const handleAddTrackToQueue = async (track: any) => {
    if (!sessionId) return;
    const trackId = `dl_${track.title}_${track.artist}`;
    if (inFlightQueueAddsRef.current.has(trackId)) return;

    inFlightQueueAddsRef.current.add(trackId);
    setAddingQueueKeys(prev => {
      const next = new Set(prev);
      next.add(trackId);
      return next;
    });

    try {
      // Send the signed-in user's token when available. Guest requests still use
      // their room-scoped controllerId, while authenticated hosts must not be
      // accidentally treated as unauthenticated guests.
      const guestJwt = getGuestToken(sessionId);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (guestJwt) headers.Authorization = `Bearer ${guestJwt}`;

      const res = await fetch(`/api/karaoke/sessions/${sessionId}/queue`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          ...track,
          controllerId: controllerId || undefined
        })
      });

      let responseData: any = {};
      if (res.headers.get('content-type')?.includes('application/json')) {
        try {
          responseData = await res.json();
        } catch {
          // Keep the HTTP status as a useful fallback below.
        }
      }

      if (res.ok) {
        setAddedQueueKeys(prev => {
          const next = new Set(prev);
          next.add(trackId);
          return next;
        });
        setTimeout(() => {
          setAddedQueueKeys(prev => {
            const next = new Set(prev);
            next.delete(trackId);
            return next;
          });
        }, 2000);
        fetchState();
        setShowLibrary(false);
      } else {
        const message = responseData.error || `Request failed (HTTP ${res.status})`;
        console.error('[QUEUE] Failed to add track:', {
          status: res.status,
          message,
          sessionId,
          guestCredentialPresent: Boolean(guestJwt),
          controllerIdPresent: Boolean(controllerId)
        });
        alert(`Failed to add song to queue: ${message}`);
      }
    } catch (e) {
      console.error(e);
      alert('Failed to add song to queue');
    } finally {
      inFlightQueueAddsRef.current.delete(trackId);
      setAddingQueueKeys(prev => {
        const next = new Set(prev);
        next.delete(trackId);
        return next;
      });
    }
  };

  function parseLrc(lrcText: string, mode: 'elrc' | 'lrc' = 'elrc'): LyricLine[] {
    if (!lrcText || typeof lrcText !== 'string') return [];
    const lines = lrcText.split('\n');
    const result: LyricLine[] = [];

    function parseTimestamp(minStr: string, secStr: string, milliStr?: string): number {
      const minutes = parseInt(minStr, 10);
      const seconds = parseInt(secStr, 10);
      const millis = milliStr ? parseInt(milliStr.padEnd(3, '0').slice(0, 3), 10) : 0;
      return minutes * 60 + seconds + millis / 1000;
    }

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^\[(by|re|ti|ar|al|au|length|offset|tool|ve|kana):/i.test(trimmed)) {
        continue;
      }

      // Match leading bracketed timestamp(s) at the start of the line
      const leadingMatch = trimmed.match(/^(\s*\[\d{1,2}:\d{2}(?:\.\d{1,3})?\])+/);
      if (!leadingMatch) continue;

      const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
      let match;
      const lineTimestamps: number[] = [];

      while ((match = timeRegex.exec(leadingMatch[0])) !== null) {
        lineTimestamps.push(parseTimestamp(match[1], match[2], match[3]));
      }

      if (lineTimestamps.length === 0) {
        continue;
      }

      const remainder = trimmed.slice(leadingMatch[0].length).trim();

      // Check for word timestamps: <mm:ss.xx>word
      const wordRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>([^<]+)/g;
      let wordMatch;
      const words: { text: string; start: number }[] = [];

      if (mode === 'elrc') {
        while ((wordMatch = wordRegex.exec(remainder)) !== null) {
          const wTime = parseTimestamp(wordMatch[1], wordMatch[2], wordMatch[3]);
          const wText = wordMatch[4].replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
          if (wText) {
            words.push({ text: wText, start: wTime });
          }
        }
      }

      const cleanText = remainder
        .replace(/<[^>]+>/g, '')
        .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '')
        .trim();

      if (mode === 'elrc' && words.length > 0) {
        const fullText = words.map(w => w.text).join(' ');
        // For eLRC lines with word timestamps, use the first leading line timestamp
        result.push({
          time: lineTimestamps[0],
          text: fullText,
          words: words,
        });
      } else if (cleanText) {
        // For normal LRC lines, or when mode === 'lrc', multiple leading timestamps indicate repeated lines
        for (const t of lineTimestamps) {
          result.push({
            time: t,
            text: cleanText,
          });
        }
      }
    }

    return result.sort((a, b) => a.time - b.time);
  }

  // Explicitly End Session (Host Only)
  const handleExplicitEndSession = async () => {
    setShowEndSessionModal(false);
    if (bgmTransitionRafRef.current !== null) cancelAnimationFrame(bgmTransitionRafRef.current);
    bgmTransitionRafRef.current = null;
    bgmTransitioningRef.current = false;
    for (const deck of [bgmAudioRef.current, bgmSecondaryAudioRef.current]) {
      if (deck) { try { deck.pause(); } catch {} deck.volume = 0; }
    }
    setBgmIsActive(false);
    if (!sessionId) return;
    try {
      await fetch(`/api/karaoke/sessions/${sessionId}/close`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch (e) {
      console.error('Failed to end session:', e);
    }
    if (ws) {
      ws.disconnect();
      setWs(null);
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlaying(false);
    setCurrentTime(0);
    setLyrics([]);
    setCurrentSongDetails(null);
    setQueue([]);
    setSession(null);
    setValidationStatus('expired');
    navigate('/');
  };

  // Start New Real Karaoke Session (Host Only)
  const handleStartNewSession = async () => {
    if (!isHost || isRestartingSession) return;
    setIsRestartingSession(true);
    setRestartError(null);
    let previousSessionClosed = false;
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      if (sessionId) {
        const closeOutcome = await closePreviousSessionForRestart({
          sessionId,
          headers,
        });
        previousSessionClosed = closeOutcome.previousSessionClosed;
      }

      if (bgmTransitionRafRef.current !== null) cancelAnimationFrame(bgmTransitionRafRef.current);
      bgmTransitionRafRef.current = null;
      bgmTransitioningRef.current = false;
      for (const deck of [bgmAudioRef.current, bgmSecondaryAudioRef.current]) {
        if (deck) { try { deck.pause(); } catch {} deck.volume = 0; }
      }
      setBgmIsActive(false);
      if (ws) {
        try {
          ws.disconnect();
        } catch (e) {}
        setWs(null);
      }
      roomSocketJoinedRef.current = false;
      if (audioRef.current) {
        try {
          audioRef.current.pause();
        } catch (e) {}
      }
      setPlaying(false);
      setCurrentTime(0);
      setLyrics([]);
      setCurrentSongDetails(null);
      setQueue([]);

      const res = await fetch('/api/karaoke/sessions', {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ name: 'Karaoke Room' })
      });
      let newSession: any = {};
      if (res.headers.get('content-type')?.includes('application/json')) {
        try {
          newSession = await res.json();
        } catch (e) {
          console.error('Failed to parse new session response', e);
        }
      }
      if (!res.ok) throw new Error(newSession.error || newSession.message || 'Failed to create session');

      const createdSession = newSession.session || newSession.state?.session;
      if (!createdSession?.id) throw new Error('API returned an invalid session response');
      setSession(createdSession);
      setValidationStatus('valid');
      navigate(`/rooms/${createdSession.id}?role=host`, { replace: true });
    } catch (err: any) {
      console.error('Failed to start new session:', err);
      if (previousSessionClosed) {
        setSession(null);
        setValidationStatus('expired');
      }
      setRestartError(err?.message || 'Failed to start a new session. Please try again.');
    } finally {
      setIsRestartingSession(false);
    }
  };

  // Safe play helper for iOS Safari and modern browsers. A stale AbortError during
  // a source transition is not an autoplay-policy failure and must not show the
  // "Tap to Enable Audio" prompt.
  const safePlay = useCallback((audio: HTMLAudioElement | null) => {
    if (!audio) return;
    const attempt = ++playAttemptRef.current;
    const handlePlayFailure = (err: any) => {
      if (attempt !== playAttemptRef.current) return;
      if (err?.name === 'AbortError') {
        console.debug('[AUDIO] Ignoring an interrupted play request during track transition.');
        return;
      }
      if (isAutoplayBlockedError(err)) {
        console.warn('[AUDIO] Browser requires a user gesture before playback.');
        setAudioAutoplayBlocked(true);
        return;
      }
      console.warn('[AUDIO] Playback request failed:', err);
      setAudioAutoplayBlocked(false);
      setAudioError('Audio playback failed. Try Play again or reload the room.');
    };
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (attempt !== playAttemptRef.current) return;
            setAudioAutoplayBlocked(false);
            setAudioError(null);
          })
          .catch(handlePlayFailure);
      } else {
        setAudioAutoplayBlocked(false);
        setAudioError(null);
      }
    } catch (err) {
      handlePlayFailure(err);
    }
  }, []);

  // Safe play helper for ambient background music without tripping main karaoke blocked banner
  const safePlayBgm = useCallback((audio: HTMLAudioElement | null) => {
    if (!audio) return;
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.catch((err: any) => {
          console.warn('[BGM] Play waiting for user interaction:', err);
        });
      }
    } catch (err) {
      console.warn('[BGM] Synchronous play failed:', err);
    }
  }, []);

  // Host Control actions
  const togglePlay = () => {
    if (!isHost || !currentSong) return;
    const nextPlaying = !playing;
    setPlaying(nextPlaying);
    sendPlaybackCommand({ command: nextPlaying ? 'PLAY' : 'PAUSE' });
    // Direct, synchronous playback initiation within the user's tap gesture
    if (audioRef.current && currentSong) {
      if (nextPlaying) {
        safePlay(audioRef.current);
      } else {
        try {
          audioRef.current.pause();
        } catch (e) {}
        setAudioAutoplayBlocked(false);
      }
    }
  };

  const handleSkip = async () => {
    if (!isHost) return;

    // Stop the outgoing karaoke source synchronously before the server advances
    // the queue. Otherwise the BGM coordinator can resume while this element
    // continues playing the skipped song.
    // Invalidate any pending play() promise from the outgoing track before its source changes.
    playAttemptRef.current += 1;
    const audio = audioRef.current;
    if (!stopKaraokeAudio(audio)) {
      console.warn('[AUDIO] Failed to stop skipped karaoke track.');
    }
    setPlaying(false);
    setCurrentTime(0);
    setKaraokeAudioActuallyPlaying(false);
    setAudioAutoplayBlocked(false);

    sendPlaybackCommand({ command: 'SKIP' });
  };

  const handleRestart = () => {
    if (!isHost) return;
    sendPlaybackCommand({ command: 'RESTART' });
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      if (playing) {
        safePlay(audioRef.current);
      }
    }
  };

  const handleToggleInstrumental = () => {
    if (!isHost) return;
    if (!currentSongDetails?.hasInstrumental && variant === 'original') {
      alert('Instrumental version not available for this song.');
      return;
    }
    
    const currentPos = audioRef.current ? audioRef.current.currentTime : currentTime;
    const wasPlaying = playing;
    
    const newVariant = variant === 'original' ? 'instrumental' : 'original';
    setVariant(newVariant);
    
    restorePositionRef.current = { time: currentPos, playing: wasPlaying };
    
    sendPlaybackCommand({ command: 'SET_VARIANT', variant: newVariant, positionSeconds: currentPos, playing: wasPlaying });
  };

  useEffect(() => {
    if (!isCalibratingOffset) return;
    const raf = requestAnimationFrame(() => {
      calibrationActiveLineRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    });
    return () => cancelAnimationFrame(raf);
  }, [isCalibratingOffset]);

  const applyLyricOffset = (targetOffsetMs: number) => {
    if (!isHost) return;
    const currentSongId = currentSong?.songId;
    const currentFormat = lyricsFormat;
    const newOffset = clampLyricOffsetMs(targetOffsetMs);

    if (currentFormat === 'elrc') {
      setElrcOffset(newOffset);
    } else {
      setLrcOffset(newOffset);
    }

    const nextLrcOffset = currentFormat === 'lrc' ? newOffset : lrcOffset;
    const nextElrcOffset = currentFormat === 'elrc' ? newOffset : elrcOffset;

    sendPlaybackCommand({ command: 'SET_OFFSET', offsetMs: newOffset, format: currentFormat, songId: currentSongId });
    if (currentSongId) {
      fetch(`/api/songs/${currentSongId}/lyrics/offset`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offset: newOffset,
          format: currentFormat,
          lrcOffset: nextLrcOffset,
          elrcOffset: nextElrcOffset,
        }),
      }).catch(err => console.warn('[OFFSET] Failed to save song lyric offset:', err));
    }
  };

  const handleOffsetChange = (delta: number) => {
    if (!isHost) return;
    const currentVal = lyricsFormat === 'elrc' ? elrcOffset : lrcOffset;
    applyLyricOffset(currentVal + delta);
  };

  const handleSyncReset = () => {
    applyLyricOffset(0);
  };

  const handleTapCalibrate = (targetTimestampSec: number) => {
    if (!isHost) return;
    const actualAudioPosSec = audioRef.current ? audioRef.current.currentTime : currentTime;
    const calibratedOffsetMs = calculateCalibratedOffsetMs(targetTimestampSec, actualAudioPosSec);
    applyLyricOffset(calibratedOffsetMs);
    setIsCalibratingOffset(false);
  };

  const handleSongEnded = async () => {
    if (!isHost) return;
    sendPlaybackCommand({ command: 'SONG_FINISHED' });
  };

  // Host Audio Playback Synchronization Effect
  useEffect(() => {
    if (!isHost || !audioRef.current) return;

    // A cleared current song must also stop the previous media element. Returning
    // early here leaves the skipped source audible after room state advances.
    if (!currentSong) {
      if (!stopKaraokeAudio(audioRef.current)) {
        console.warn('[AUDIO] Failed to stop audio after current song cleared.');
      }
      setKaraokeAudioActuallyPlaying(false);
      setAudioAutoplayBlocked(false);
      return;
    }

    if (playing) {
      if (audioRef.current.paused) {
        safePlay(audioRef.current);
      }
    } else {
      try {
        audioRef.current.pause();
      } catch (e) {}
      setAudioAutoplayBlocked(false);
    }
  }, [playing, currentSong?.songId, variant, isHost, safePlay]);

  // Load and listen to Background Music Settings (Host Only)
  useEffect(() => {
    if (!isHost) return;

    fetchServerBackgroundMusicSettings().then((srv) => {
      if (srv) setBgmSettings(srv);
    });

    const handleSettingsChange = (e: any) => {
      if (e.detail) {
        setBgmSettings(e.detail);
      }
    };
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === BACKGROUND_MUSIC_STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          setBgmSettings(resolveBackgroundMusicSettings(parsed));
        } catch (err) {}
      }
    };
    window.addEventListener('yimly_bgm_settings_changed', handleSettingsChange);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('yimly_bgm_settings_changed', handleSettingsChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [isHost]);

  // Helper to generate a new shuffled order of track IDs without immediate repeat
  const generateShuffledQueue = useCallback((tracks: Array<{ id: number }>, lastId?: number | null) => {
    if (tracks.length === 0) return [];
    const ids = tracks.map(t => t.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    // If the first song in new shuffle is identical to last played and library > 1, swap it
    if (ids.length > 1 && lastId && ids[0] === lastId) {
      [ids[0], ids[ids.length - 1]] = [ids[ids.length - 1], ids[0]];
    }
    return ids;
  }, []);

  // Fetch background music track pool (Host Only): Selected Playlist or All Local Songs
  useEffect(() => {
    if (!isHost) return;

    let cancelled = false;

    const loadPool = async () => {
      let tracks: Array<{ id: number; title: string; artist: string; hasOriginal?: boolean; hasInstrumental?: boolean; variant?: string }> = [];

      // 1. If a playlist is specified, try to load its songs
      if (bgmSettings.playlistId) {
        try {
          const token = getAuthToken();
          const headers: Record<string, string> = {};
          if (token) headers['Authorization'] = `Bearer ${token}`;

          // Try playlist endpoint first, with fallback to karaoke songs filtered by playlist
          const plRes = await fetch(`/api/playlists/${bgmSettings.playlistId}`, { headers });
          if (plRes.ok) {
            const data = await plRes.json();
            if (Array.isArray(data?.songs) && data.songs.length > 0) {
              tracks = data.songs
                .filter((s: any) => s && s.id)
                .map((s: any) => ({
                  id: s.id,
                  title: s.title || 'Unknown Title',
                  artist: s.artist || 'Unknown Artist',
                  hasOriginal: s.hasOriginal !== undefined ? s.hasOriginal : (s.variant !== 'instrumental'),
                  hasInstrumental: s.hasInstrumental !== undefined ? s.hasInstrumental : (s.variant === 'instrumental'),
                  variant: s.variant,
                }));
            }
          } else {
            // Also attempt /api/songs?playlistId=...
            const fallbackRes = await fetch(`/api/songs?playlistId=${bgmSettings.playlistId}&audioMode=${bgmSettings.audioMode}`);
            if (fallbackRes.ok) {
              const data = await fallbackRes.json();
              const items = Array.isArray(data) ? data : data.items || [];
              if (items.length > 0) {
                tracks = items
                  .filter((s: any) => s && s.id)
                  .map((s: any) => ({
                    id: s.id,
                    title: s.title || 'Unknown Title',
                    artist: s.artist || 'Unknown Artist',
                    hasOriginal: s.hasOriginal !== undefined ? s.hasOriginal : (s.variant !== 'instrumental'),
                    hasInstrumental: s.hasInstrumental !== undefined ? s.hasInstrumental : (s.variant === 'instrumental'),
                    variant: s.variant,
                  }));
              }
            }
          }
        } catch (err) {
          console.warn('[BGM] Error fetching playlist tracks:', err);
        }
      }

      // 2. If no playlist selected or playlist was empty/unavailable:
      // Fallback to All Local Music
      if (tracks.length === 0) {
        if (bgmSettings.playlistId) {
          console.warn('[BGM] Selected playlist unavailable or empty, falling back to All Local Music');
        }
        try {
          const allRes = await fetch(`/api/songs?audioMode=${bgmSettings.audioMode}`);
          const allData = allRes.ok ? await allRes.json() : await fetch('/api/songs').then(r => r.json());
          const allItems = Array.isArray(allData) ? allData : allData.items || [];
          if (allItems.length > 0) {
            tracks = allItems
              .filter((s: any) => s && s.id)
              .map((s: any) => ({
                id: s.id,
                title: s.title || 'Unknown Title',
                artist: s.artist || 'Unknown Artist',
                hasOriginal: s.hasOriginal !== undefined ? s.hasOriginal : (s.variant !== 'instrumental'),
                hasInstrumental: s.hasInstrumental !== undefined ? s.hasInstrumental : (s.variant === 'instrumental'),
                variant: s.variant,
              }));
          }
        } catch (err) {
          console.warn('[BGM] Failed to load local songs fallback:', err);
        }
      }

      // Apply Background Music Audio Mode filtering (instrumental, original)
      const mode = bgmSettings.audioMode || 'original';
      if (mode === 'instrumental') {
        tracks = tracks.filter(t => t.hasInstrumental);
      } else if (mode === 'original') {
        tracks = tracks.filter(t => t.hasOriginal);
      }

      if (cancelled) return;

      setBgmLibrary(tracks);

      // Re-initialize shuffle queue for the new track pool
      if (tracks.length > 0) {
        // If current song is in the new track pool, keep it to avoid jarring reset
        const currentSongInNewPool = bgmCurrentSong && tracks.some(t => t.id === bgmCurrentSong.id);
        if (currentSongInNewPool) {
          bgmShuffleQueueRef.current = generateShuffledQueue(tracks, bgmCurrentSong!.id);
          bgmCurrentIndexRef.current = 0;
        } else {
          // Song not in new pool: pick fresh track from new shuffle queue
          const newQueue = generateShuffledQueue(tracks);
          bgmShuffleQueueRef.current = newQueue;
          bgmCurrentIndexRef.current = 0;
          const firstTrack = tracks.find(t => t.id === newQueue[0]) || tracks[0];
          bgmSavedPosRef.current = { songId: firstTrack.id, time: 0 };
          setBgmCurrentSong(firstTrack);
        }
      } else {
        bgmShuffleQueueRef.current = [];
        bgmCurrentIndexRef.current = 0;
        setBgmCurrentSong(null);
      }
    };

    loadPool();

    return () => {
      cancelled = true;
    };
  }, [isHost, bgmSettings.playlistId, bgmSettings.audioMode, generateShuffledQueue]);

  // A pending download must not reserve the audio output. BGM fills the gap
  // until a playable queue item is ready; a paused/current karaoke song still wins.
  const hasReadyQueuedSong = queue.some((item) =>
    item.status === 'queued' &&
    item.songId !== null &&
    item.songId !== undefined &&
    (!item.downloadStatus || item.downloadStatus === 'ready')
  );
  const isKaraokeActive = hasReadyQueuedSong || Boolean(currentSong) || playing || karaokeAudioActuallyPlaying;
  const isRoomActive = validationStatus === 'valid' && session?.status === 'active' && !isRestartingSession;
  const shouldRunBackgroundMusic = shouldPlayBackgroundMusic({
    isHost,
    roomActive: isRoomActive,
    enabled: bgmSettings.enabled,
    librarySize: bgmLibrary.length,
    hasReadyQueuedSong,
    hasCurrentSong: Boolean(currentSong),
    playbackPlaying: playing,
    audioActuallyPlaying: karaokeAudioActuallyPlaying,
  });

  useEffect(() => {
    if (!isHost || !playing || !currentSong) {
      setKaraokeAudioActuallyPlaying(false);
    }
  }, [isHost, playing, currentSong?.songId]);

  // Background Music Playback Coordinator Effect
  useEffect(() => {
    if (!isHost) return;

    const activeAudio = bgmActiveDeck === 'primary' ? bgmAudioRef.current : bgmSecondaryAudioRef.current;
    const inactiveAudio = bgmActiveDeck === 'primary' ? bgmSecondaryAudioRef.current : bgmAudioRef.current;
    if (!activeAudio) return;

    const targetVol = Math.max(0, Math.min(1, (bgmSettings.volume ?? 25) / 100));
    activeAudio.volume = targetVol;
    if (inactiveAudio && !bgmTransitioningRef.current) inactiveAudio.volume = 0;

    if (!shouldRunBackgroundMusic) {
      // Karaoke takes priority. Cancel an in-flight transition and preserve the
      // outgoing track position so BGM can resume where it was interrupted.
      if (bgmTransitionRafRef.current !== null) cancelAnimationFrame(bgmTransitionRafRef.current);
      bgmTransitionRafRef.current = null;
      bgmTransitioningRef.current = false;
      bgmTransitionNextIndexRef.current = null;
      setBgmTransitionTrack(null);
      for (const deck of [bgmAudioRef.current, bgmSecondaryAudioRef.current]) {
        if (!deck) continue;
        if (deck === activeAudio && !deck.paused) {
          bgmSavedPosRef.current = { songId: bgmCurrentSong?.id ?? null, time: deck.currentTime };
        }
        try { deck.pause(); } catch {}
        deck.volume = 0;
      }
      setBgmIsActive(false);
      return;
    }

    if (bgmShuffleQueueRef.current.length === 0) {
      bgmShuffleQueueRef.current = generateShuffledQueue(bgmLibrary);
      bgmCurrentIndexRef.current = 0;
    }

    if (!bgmCurrentSong) {
      const targetId = bgmShuffleQueueRef.current[bgmCurrentIndexRef.current];
      setBgmCurrentSong(bgmLibrary.find(t => t.id === targetId) || bgmLibrary[0]);
      return;
    }

    setBgmIsActive(true);
    if (activeAudio.paused) {
      if (bgmSavedPosRef.current.songId === bgmCurrentSong.id && bgmSavedPosRef.current.time > 0) {
        try {
          if (Math.abs(activeAudio.currentTime - bgmSavedPosRef.current.time) > 0.5) activeAudio.currentTime = bgmSavedPosRef.current.time;
        } catch {}
      }
      safePlayBgm(activeAudio);
    }
  }, [isHost, shouldRunBackgroundMusic, bgmSettings.volume, bgmLibrary, bgmCurrentSong, bgmActiveDeck, safePlayBgm, generateShuffledQueue]);

  // Crossfade to the next shuffled track using the inactive audio deck. The
  // current song/index only advance after the volume ramp has completed.
  const startBgmCrossfade = useCallback(() => {
    if (!isHost || !isRoomActive || !bgmTransitionTrack || bgmTransitioningRef.current || isKaraokeActive || !bgmSettings.enabled) return;
    const outgoing = bgmActiveDeck === 'primary' ? bgmAudioRef.current : bgmSecondaryAudioRef.current;
    const incoming = bgmActiveDeck === 'primary' ? bgmSecondaryAudioRef.current : bgmAudioRef.current;
    if (!outgoing || !incoming || incoming.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;

    bgmTransitioningRef.current = true;
    const targetVolume = Math.max(0, Math.min(1, (bgmSettings.volume ?? 25) / 100));
    const configuredFadeSeconds = Math.max(2, Math.min(12, bgmSettings.crossfadeDuration || 5));
    const remainingSeconds = Number.isFinite(outgoing.duration) && outgoing.duration > 0
      ? Math.max(0.25, outgoing.duration - outgoing.currentTime)
      : configuredFadeSeconds;
    // If buffering delayed the transition, finish before the outgoing track ends.
    const durationMs = Math.min(configuredFadeSeconds, remainingSeconds) * 1000;
    incoming.volume = 0;

    const ramp = (now: number, startTime: number) => {
      if (!bgmTransitioningRef.current || isKaraokeActive || !bgmSettings.enabled) return;
      const progress = Math.min(1, Math.max(0, (now - startTime) / durationMs));
      outgoing.volume = targetVolume * (1 - progress);
      incoming.volume = targetVolume * progress;
      if (progress < 1) {
        bgmTransitionRafRef.current = requestAnimationFrame(nextNow => ramp(nextNow, startTime));
        return;
      }

      try { outgoing.pause(); } catch {}
      outgoing.volume = 0;
      incoming.volume = targetVolume;
      bgmSavedPosRef.current = { songId: bgmTransitionTrack.id, time: 0 };
      bgmCurrentIndexRef.current = bgmTransitionNextIndexRef.current ?? bgmCurrentIndexRef.current;
      setBgmCurrentSong(bgmTransitionTrack);
      setBgmActiveDeck(deck => deck === 'primary' ? 'secondary' : 'primary');
      setBgmTransitionTrack(null);
      bgmTransitionNextIndexRef.current = null;
      bgmTransitioningRef.current = false;
      bgmTransitionRafRef.current = null;
    };

    // Do not fade out the current song unless the incoming deck actually starts.
    // Autoplay rejection must leave the outgoing track audible.
    try {
      const playResult = incoming.play();
      if (playResult && typeof playResult.then === 'function') {
        playResult.then(() => {
          if (!bgmTransitioningRef.current || isKaraokeActive || !bgmSettings.enabled) return;
          const startTime = performance.now();
          bgmTransitionRafRef.current = requestAnimationFrame(now => ramp(now, startTime));
        }).catch(error => {
          console.warn('[BGM] Incoming track could not start; keeping current track audible:', error);
          bgmTransitioningRef.current = false;
          bgmTransitionNextIndexRef.current = null;
          incoming.volume = 0;
          try { incoming.pause(); } catch {}
          outgoing.volume = targetVolume;
          setBgmTransitionTrack(null);
        });
      } else {
        const startTime = performance.now();
        bgmTransitionRafRef.current = requestAnimationFrame(now => ramp(now, startTime));
      }
    } catch (error) {
      console.warn('[BGM] Incoming track could not start; keeping current track audible:', error);
      bgmTransitioningRef.current = false;
      bgmTransitionNextIndexRef.current = null;
      incoming.volume = 0;
      try { incoming.pause(); } catch {}
      outgoing.volume = targetVolume;
      setBgmTransitionTrack(null);
    }
  }, [isHost, isRoomActive, bgmTransitionTrack, bgmActiveDeck, isKaraokeActive, bgmSettings.enabled, bgmSettings.volume, bgmSettings.crossfadeDuration, safePlayBgm]);

  const handleBgmTransitionError = useCallback(() => {
    console.warn('[BGM] Incoming crossfade track failed; continuing the current track.');
    if (bgmTransitionRafRef.current !== null) cancelAnimationFrame(bgmTransitionRafRef.current);
    bgmTransitionRafRef.current = null;
    bgmTransitioningRef.current = false;
    bgmTransitionNextIndexRef.current = null;
    const outgoing = bgmActiveDeck === 'primary' ? bgmAudioRef.current : bgmSecondaryAudioRef.current;
    const incoming = bgmActiveDeck === 'primary' ? bgmSecondaryAudioRef.current : bgmAudioRef.current;
    if (outgoing) outgoing.volume = Math.max(0, Math.min(1, (bgmSettings.volume ?? 25) / 100));
    if (incoming) { try { incoming.pause(); } catch {} incoming.volume = 0; }
    setBgmTransitionTrack(null);
  }, [bgmActiveDeck, bgmSettings.volume]);

  useEffect(() => () => {
    if (bgmTransitionRafRef.current !== null) cancelAnimationFrame(bgmTransitionRafRef.current);
  }, []);

  const handleBgmTimeUpdate = useCallback(() => {
    if (!isHost || !isRoomActive || !bgmSettings.enabled || isKaraokeActive || !bgmSettings.crossfadeEnabled || bgmLibrary.length < 2 || bgmTransitioningRef.current || bgmTransitionTrack) return;
    const active = bgmActiveDeck === 'primary' ? bgmAudioRef.current : bgmSecondaryAudioRef.current;
    if (!active || !Number.isFinite(active.duration) || active.duration <= 0) return;
    const fadeSeconds = Math.max(2, Math.min(12, bgmSettings.crossfadeDuration || 5));
    if (active.duration - active.currentTime > fadeSeconds) return;

    let nextIndex = bgmCurrentIndexRef.current + 1;
    let nextQueue = bgmShuffleQueueRef.current;
    if (nextIndex >= nextQueue.length) {
      nextQueue = generateShuffledQueue(bgmLibrary, bgmCurrentSong?.id ?? null);
      bgmShuffleQueueRef.current = nextQueue;
      nextIndex = 0;
    }
    const nextTrack = bgmLibrary.find(track => track.id === nextQueue[nextIndex]);
    if (!nextTrack || nextTrack.id === bgmCurrentSong?.id) return;
    bgmTransitionNextIndexRef.current = nextIndex;
    setBgmTransitionTrack(nextTrack);
  }, [isHost, isRoomActive, bgmSettings.enabled, bgmSettings.crossfadeEnabled, bgmSettings.crossfadeDuration, isKaraokeActive, bgmLibrary, bgmTransitionTrack, bgmActiveDeck, bgmCurrentSong?.id, generateShuffledQueue]);

  // Handler when a background music track finishes naturally: advance continuous shuffle
  const handleBgmEnded = useCallback(() => {
    if (!isHost || !isRoomActive || isKaraokeActive || bgmLibrary.length === 0 || bgmTransitioningRef.current) return;

    // If the outgoing track ends before the incoming deck becomes ready, promote
    // the queued track without a fade rather than getting stuck on an ended source.
    if (bgmTransitionTrack && bgmTransitionNextIndexRef.current !== null) {
      const oldDeck = bgmActiveDeck === 'primary' ? bgmAudioRef.current : bgmSecondaryAudioRef.current;
      if (oldDeck) { try { oldDeck.pause(); } catch {} }
      bgmCurrentIndexRef.current = bgmTransitionNextIndexRef.current;
      bgmTransitionNextIndexRef.current = null;
      bgmSavedPosRef.current = { songId: bgmTransitionTrack.id, time: 0 };
      setBgmCurrentSong(bgmTransitionTrack);
      setBgmActiveDeck(deck => deck === 'primary' ? 'secondary' : 'primary');
      setBgmTransitionTrack(null);
      return;
    }

    let nextIdx = bgmCurrentIndexRef.current + 1;
    if (nextIdx >= bgmShuffleQueueRef.current.length) {
      // Re-shuffle avoiding repeating the last track
      const lastId = bgmCurrentSong?.id ?? null;
      bgmShuffleQueueRef.current = generateShuffledQueue(bgmLibrary, lastId);
      nextIdx = 0;
    }
    bgmCurrentIndexRef.current = nextIdx;
    const nextSongId = bgmShuffleQueueRef.current[nextIdx];
    const nextTrack = bgmLibrary.find(t => t.id === nextSongId) || bgmLibrary[0];

    // Reset saved position for new track
    bgmSavedPosRef.current = { songId: nextTrack.id, time: 0 };
    setBgmCurrentSong(nextTrack);
  }, [isHost, isRoomActive, isKaraokeActive, bgmLibrary, bgmCurrentSong?.id, bgmTransitionTrack, bgmActiveDeck, generateShuffledQueue]);

  // Handler for BGM audio errors (e.g. file missing on disk)
  const handleBgmError = useCallback(() => {
    if (!isHost || bgmLibrary.length <= 1) return;
    console.warn('[BGM] Track unavailable on disk, advancing to next background track');
    handleBgmEnded();
  }, [isHost, isRoomActive, bgmLibrary.length, handleBgmEnded]);

  const handleEnableAudio = () => {
    if (audioRef.current) safePlay(audioRef.current);
    const activeBgm = bgmActiveDeck === 'primary' ? bgmAudioRef.current : bgmSecondaryAudioRef.current;
    if (activeBgm && shouldRunBackgroundMusic) safePlayBgm(activeBgm);
  };

  // Let the cover artwork breathe in response to the actual music energy.
  useEffect(() => {
    const audio = audioRef.current;
    const artwork = artworkImageRef.current;
    const artworkTiles = artworkTileRef.current;
    const gradient = artworkGradientRef.current;
    const glowTop = artworkGlowTopRef.current;
    const glowBottom = artworkGlowBottomRef.current;
    let rafId = 0;
    let smoothedEnergy = 0;
    const startedAt = performance.now();

    if (!karaokeAudioActuallyPlaying || !audio || !artwork) {
      if (artwork) {
        artwork.style.transform = 'scale(1)';
        artwork.style.filter = 'brightness(0.42) saturate(0.72) blur(12px)';
      }
      if (artworkTiles) {
        artworkTiles.style.filter = 'brightness(0.38) saturate(0.7) blur(30px)';
        artworkTiles.style.opacity = '0.72';
      }
      if (gradient) {
        gradient.style.backgroundPosition = '50% 50%';
        gradient.style.opacity = '1';
      }
      if (glowTop) glowTop.style.transform = 'translate3d(0,0,0) scale(1)';
      if (glowBottom) glowBottom.style.transform = 'translate3d(0,0,0) scale(1)';
      return;
    }
    let removeVisibilityListener: (() => void) | null = null;
    try {
      let context = artworkAudioContextRef.current;
      if (!context) {
        const AudioContextConstructor = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextConstructor) return;
        context = new AudioContextConstructor();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.78;
        const source = context.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(context.destination);
        artworkAudioContextRef.current = context;
        artworkAnalyserRef.current = analyser;
        artworkAudioSourceRef.current = source;
      }

      if (context.state === 'suspended') void context.resume();
      const analyser = artworkAnalyserRef.current;
      if (!analyser) return;
      const frequencyData = new Uint8Array(analyser.frequencyBinCount);
      const animateArtwork = () => {
        if (typeof document !== 'undefined' && document.hidden) {
          rafId = 0;
          return;
        }
        if (!audio.paused && artworkImageRef.current) {
          analyser.getByteFrequencyData(frequencyData);
          let total = 0;
          // Weight the low and mid frequencies so the artwork follows the beat and body of the song.
          const binsToRead = Math.min(36, frequencyData.length);
          for (let i = 0; i < binsToRead; i++) total += frequencyData[i];
          const energy = Math.min(1, (total / binsToRead / 255) * 2.2);
          smoothedEnergy += (energy - smoothedEnergy) * (energy > smoothedEnergy ? 0.22 : 0.08);
          const scale = 1 + smoothedEnergy * 0.035;
          const elapsed = (performance.now() - startedAt) / 1000;
          const driftX = 50 + Math.sin(elapsed * 0.16) * 28 + smoothedEnergy * 12;
          const driftY = 50 + Math.cos(elapsed * 0.13) * 26 - smoothedEnergy * 10;
          artworkImageRef.current.style.transform = `scale(${scale.toFixed(3)})`;
          artworkImageRef.current.style.filter = `brightness(${(0.42 + smoothedEnergy * 0.08).toFixed(3)}) saturate(${(0.72 + smoothedEnergy * 0.08).toFixed(3)}) blur(12px)`;
          if (artworkTiles) {
            artworkTiles.style.filter = `brightness(${(0.38 + smoothedEnergy * 0.06).toFixed(3)}) saturate(${(0.7 + smoothedEnergy * 0.08).toFixed(3)}) blur(30px)`;
            artworkTiles.style.opacity = (0.72 + smoothedEnergy * 0.12).toFixed(3);
          }
          if (gradient) {
            gradient.style.backgroundPosition = `${driftX.toFixed(1)}% ${driftY.toFixed(1)}%`;
            gradient.style.opacity = (0.94 + smoothedEnergy * 0.06).toFixed(3);
            gradient.style.filter = `saturate(${(1 + smoothedEnergy * 0.22).toFixed(3)})`;
          }
          if (glowTop) {
            const topPulse = 1 + smoothedEnergy * 0.28 + Math.sin(elapsed * 0.7) * 0.055;
            glowTop.style.transform = `translate3d(${(Math.sin(elapsed * 0.24) * 18).toFixed(1)}px,${(Math.cos(elapsed * 0.2) * 12).toFixed(1)}px,0) scale(${topPulse.toFixed(3)})`;
            glowTop.style.opacity = (0.65 + smoothedEnergy * 0.3).toFixed(3);
          }
          if (glowBottom) {
            const bottomPulse = 1 + smoothedEnergy * 0.2 + Math.cos(elapsed * 0.58) * 0.06;
            glowBottom.style.transform = `translate3d(${(Math.cos(elapsed * 0.19) * 16).toFixed(1)}px,${(Math.sin(elapsed * 0.23) * 14).toFixed(1)}px,0) scale(${bottomPulse.toFixed(3)})`;
            glowBottom.style.opacity = (0.5 + smoothedEnergy * 0.28).toFixed(3);
          }
          rafId = requestAnimationFrame(animateArtwork);
        } else if (artworkImageRef.current) {
          artworkImageRef.current.style.transform = 'scale(1)';
          artworkImageRef.current.style.filter = 'brightness(0.42) saturate(0.72) blur(12px)';
          if (artworkTileRef.current) {
            artworkTileRef.current.style.filter = 'brightness(0.38) saturate(0.7) blur(30px)';
            artworkTileRef.current.style.opacity = '0.72';
          }
        }
      };

      const onVisibilityArtwork = () => {
        if (typeof document === 'undefined') return;
        if (document.hidden) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        } else if (!audio.paused && !rafId) {
          rafId = requestAnimationFrame(animateArtwork);
        }
      };
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityArtwork);
        removeVisibilityListener = () => document.removeEventListener('visibilitychange', onVisibilityArtwork);
        if (!document.hidden) {
          rafId = requestAnimationFrame(animateArtwork);
        }
      } else {
        rafId = requestAnimationFrame(animateArtwork);
      }
    } catch (error) {
      console.warn('[Artwork] Audio-reactive background unavailable:', error);
    }

    return () => {
      cancelAnimationFrame(rafId);
      removeVisibilityListener?.();
    };
  }, [karaokeAudioActuallyPlaying, currentSong?.songId]);

  // High-frequency smooth animation loop for lyric sweep and position
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const updateLoop = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = 0;
        return;
      }
      if (audioRef.current && !audioRef.current.paused) {
        setCurrentTime(audioRef.current.currentTime);
      } else if (!isHost) {
        // Smoothly extrapolate time between 500ms WebSocket SYNC pulses for guests/displays
        const elapsed = (performance.now() - lastSyncAtRef.current) / 1000;
        const extrapolated = Math.max(0, lastSyncPositionRef.current + elapsed);
        setCurrentTime(extrapolated);
      }
      rafId = requestAnimationFrame(updateLoop);
    };
    const onVisibilityLyrics = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!rafId) {
        rafId = requestAnimationFrame(updateLoop);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityLyrics);
      if (!document.hidden) {
        rafId = requestAnimationFrame(updateLoop);
      }
    } else {
      rafId = requestAnimationFrame(updateLoop);
    }
    return () => {
      cancelAnimationFrame(rafId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityLyrics);
      }
    };
  }, [isHost, playing]);

  const handleSeek = (e: ChangeEvent<HTMLInputElement>) => {
    if (!isHost || !audioRef.current) return;
    const newTime = parseFloat(e.target.value);
    audioRef.current.currentTime = newTime;
    setCurrentTime(newTime);
  };

  // Add song to queue from picker modal (Guests only)
  const handleAddSongToQueue = async (songId: number) => {
    if (!sessionId || inFlightQueueAddsRef.current.has(songId)) return;
    inFlightQueueAddsRef.current.add(songId);
    setAddingQueueKeys(prev => {
      const next = new Set(prev);
      next.add(songId);
      return next;
    });

    try {
      const res = await fetch(`/api/karaoke/sessions/${sessionId}/queue`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(getGuestToken(sessionId) ? { Authorization: `Bearer ${getGuestToken(sessionId)}` } : {}),
        },
        body: JSON.stringify({
          songId,
          controllerId: controllerId || undefined,
        })
      });

      if (res.ok) {
        setAddedQueueKeys(prev => {
          const next = new Set(prev);
          next.add(songId);
          return next;
        });
        setTimeout(() => {
          setAddedQueueKeys(prev => {
            const next = new Set(prev);
            next.delete(songId);
            return next;
          });
        }, 2000);
        fetchState();
        setShowLibrary(false);
      } else {
        alert('Failed to add song to queue');
      }
    } catch (e) {
      console.error(e);
      alert('Failed to add song to queue');
    } finally {
      inFlightQueueAddsRef.current.delete(songId);
      setAddingQueueKeys(prev => {
        const next = new Set(prev);
        next.delete(songId);
        return next;
      });
    }
  };

  // Playback is considered active only when playing is true or currentTime has progressed significantly (>0.05s)
  const isPlaybackActive = playing || currentTime > 0.05;
  const activeOffset = lyricsFormat === 'elrc' ? elrcOffset : lrcOffset;
  const adjustedTime = currentTime + (activeOffset / 1000);
  // Select lyrics using the actual playback time. Neither LRC nor eLRC
  // should appear before its own timestamp; word highlighting also uses the
  // original eLRC word timestamps.
  const lineDisplayTime = adjustedTime;

  // Authoritative transition target timestamp:
  // For eLRC lines with word timestamps, use the first word's original timestamp as the authoritative transition target.
  // Fall back to line.time when word timestamps are unavailable.
  // Standard LRC mode uses line.time.
  const getLineTargetTime = (l: LyricLine | undefined): number => {
    if (!l) return 0;
    if (lyricsFormat === 'elrc' && l.words && l.words.length > 0 && typeof l.words[0].start === 'number') {
      return l.words[0].start;
    }
    return l.time;
  };

  // Active lyric index: only valid if playback has started AND lineDisplayTime has reached the first lyric's transition target
  const firstLyricTargetTime = getLineTargetTime(lyrics[0]);
  let activeLyricIndex = -1;
  if (isPlaybackActive && lyrics.length > 0 && lineDisplayTime >= firstLyricTargetTime) {
    activeLyricIndex = lyrics.findIndex((l, idx) => {
      const nextLine = lyrics[idx + 1];
      const thisTarget = getLineTargetTime(l);
      const nextTarget = nextLine ? getLineTargetTime(nextLine) : Infinity;
      return lineDisplayTime >= thisTarget && lineDisplayTime < nextTarget;
    });
  }

  // Is highlighting active? Always true if an active lyric is found under the new refined rules.
  const isHighlighted = activeLyricIndex >= 0;

  // Focus line index: when playing, points to activeLyricIndex; when waiting/idle/pre-intro, points to 0 (the first line preview)
  const focusIndex = activeLyricIndex >= 0 ? activeLyricIndex : 0;

  // Use the independently saved section count for the active lyric format.
  const sectionsCount = lyricsFormat === 'elrc'
    ? (lyricsSettings.elrcVisibleLines ?? lyricsSettings.visibleLines ?? 2)
    : (lyricsSettings.lrcVisibleLines ?? lyricsSettings.visibleLines ?? 2);

  // The fullscreen display mode still shows the adjacent chronological lyric lines.
  const prev1Line = focusIndex >= 1 ? lyrics[focusIndex - 1] : null;
  const currLine = lyrics.length > 0 ? (lyrics[focusIndex] || null) : null;
  const next1Line = focusIndex + 1 < lyrics.length ? lyrics[focusIndex + 1] : null;


  const filteredSongs = filterSongs(availableSongs, searchQuery);

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // -------------------------------------------------------------
  // Render: Loading State
  // -------------------------------------------------------------
  if (validationStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[#08090E] text-white flex flex-col items-center justify-center p-6 font-sans">
        <div className="flex flex-col items-center gap-4 text-center max-w-sm">
          <div className="w-16 h-16 rounded-2xl bg-[#F472B6]/15 border border-[#F472B6]/30 flex items-center justify-center shadow-lg shadow-[#F472B6]/20">
            <Music className="w-8 h-8 text-[#F472B6] animate-pulse" />
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white">Connecting to Karaoke Room</h2>
          <p className="text-xs text-zinc-400">Synchronizing live lyrics and room session...</p>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Render: Guest Room Experience
  // -------------------------------------------------------------
  if (!isHost) {
    return (
      <GuestRoom
        sessionId={sessionId!}
        roomCode={session?.roomCode || ''}
        guestUsername={guestUsername}
        controllerId={controllerId || ''}
        queue={queue}
        onRefreshState={fetchState}
        isSessionClosed={validationStatus !== 'valid' || session?.status === 'closed'}
      />
    );
  }

  // -------------------------------------------------------------
  // Render: Host Room - No Active Session View
  // -------------------------------------------------------------
  if (isHost && (validationStatus !== 'valid' || !session || session.status === 'closed')) {
    return (
      <div className="min-h-screen bg-[#08090E] text-white flex flex-col items-center justify-center p-6 font-sans select-none relative overflow-hidden">
        {/* Ambient Top Glow */}
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-[#F472B6]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="w-full max-w-md bg-[#12131D] border border-white/10 rounded-3xl p-8 shadow-2xl text-center relative z-10">
          <div className="w-16 h-16 rounded-2xl bg-[#F472B6]/15 border border-[#F472B6]/30 flex items-center justify-center mx-auto mb-5 text-[#F472B6] shadow-lg shadow-[#F472B6]/20">
            <Mic className="w-8 h-8" />
          </div>

          <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#F472B6] mb-1">
            HOST ROOM
          </div>

          <h2 className="text-2xl md:text-3xl font-black text-white mb-2 tracking-tight">
            No Active Session
          </h2>

          <p className="text-xs text-zinc-400 mb-6 leading-relaxed max-w-xs mx-auto">
            Start a new session to host karaoke, display your room QR code, and sync lyrics live with guests.
          </p>

          {restartError && (
            <div role="alert" className="mb-5 p-3 bg-red-950/50 border border-red-500/30 rounded-xl text-red-200 text-xs flex items-start gap-2 text-left">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span className="flex-1">{restartError}</span>
            </div>
          )}

          <button
            data-tv-id="start-session-button"
            onClick={handleStartNewSession}
            disabled={isRestartingSession}
            className="w-full py-4 bg-[#F472B6] hover:bg-[#DB2777] text-white font-bold text-base rounded-xl transition-all shadow-lg shadow-[#F472B6]/25 flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 focus:outline-none focus:ring-4 focus:ring-[#F472B6] focus:ring-offset-2 focus:ring-offset-[#08090E]"
          >
            <RefreshCw className={`w-5 h-5 ${isRestartingSession ? 'animate-spin' : ''}`} />
            <span>{isRestartingSession ? 'Creating Session...' : 'Start New Session'}</span>
          </button>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Render: Guest Room - Error / Not Found / Expired States
  // -------------------------------------------------------------
  if (validationStatus !== 'valid') {
    return (
      <div className="min-h-screen bg-[#08090E] text-white flex flex-col items-center justify-center p-6 font-sans select-none">
        <div className="w-full max-w-md bg-[#12131D] border border-white/10 rounded-3xl p-8 shadow-2xl text-center">
          <div className="w-16 h-16 rounded-2xl bg-red-950/50 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto mb-5">
            <AlertCircle className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-bold text-white mb-2">
            This room is no longer available.
          </h2>

          <p className="text-xs text-zinc-400 mb-8 leading-relaxed">
            Please ask the host for an active room QR code or link to join.
          </p>

          <div className="flex flex-col gap-3">
            <button
              onClick={() => navigate('/join')}
              className="w-full py-3.5 bg-[#F472B6] hover:bg-[#DB2777] text-white font-semibold rounded-xl transition-all shadow-lg shadow-[#F472B6]/25 flex items-center justify-center gap-2"
            >
              <Mic className="w-4 h-4" />
              <span>Join A Room</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Render: Synchronized Display Mode (separate from Singer controls)
  // -------------------------------------------------------------
  if (isDisplay) {
    const requestDisplayFullscreen = async () => {
      try {
        const root = document.getElementById('yimly-display-mode');
        if (root?.requestFullscreen) await root.requestFullscreen();
        if (audioOutput && audioRef.current) {
          const target = audioRef.current;
          if (Math.abs(target.currentTime - currentTime) > 0.75) target.currentTime = currentTime;
          if (playing) await target.play();
          setDisplayAudioBlocked(false);
        }
      } catch {
        if (audioOutput) setDisplayAudioBlocked(true);
      }
    };
    return (
      <div id="yimly-display-mode" className="fixed inset-0 z-[100] bg-[#08090E] text-white overflow-hidden flex flex-col items-center justify-center px-6 py-8 md:px-12">
        <div className="absolute top-5 left-6 right-6 flex items-center justify-between gap-4 opacity-70">
          <div className="flex items-center gap-2"><Music className="w-4 h-4 text-[#F472B6]" /><span className="text-xs font-bold tracking-[0.25em]">YIMLY DISPLAY</span></div>
          <div className="text-xs text-zinc-400">{audioOutput ? 'AUDIO OUTPUT ON' : 'SILENT DISPLAY'}</div>
        </div>
        {currentSongDetails && <div className="text-center mb-8 max-w-4xl">
          <h1 className="text-xl md:text-3xl font-bold text-white">{currentSongDetails.title || currentSong?.songTitle || 'Waiting for song'}</h1>
          <p className="text-sm md:text-lg text-zinc-400 mt-2">{currentSongDetails.artist || currentSong?.artist || ''}</p>
        </div>}
        <div className="w-full max-w-6xl text-center flex flex-col items-center justify-center gap-5 md:gap-8">
          {lyrics.length ? (
            <>
              {prev1Line && <p className="text-xl md:text-3xl text-zinc-600 font-semibold max-w-full">{prev1Line.text}</p>}
              <p className="text-3xl sm:text-4xl md:text-6xl lg:text-7xl font-black leading-tight text-[#F472B6] max-w-full">{currLine?.text || lyrics[0]?.text}</p>
              {next1Line && <p className="text-xl md:text-3xl text-zinc-400 font-semibold max-w-full">{next1Line.text}</p>}
            </>
          ) : <p className="text-xl md:text-3xl text-zinc-500">{currentSong ? 'Loading lyrics…' : 'Waiting for the host to start a song…'}</p>}
        </div>
        {(displayAudioBlocked || !document.fullscreenElement) && (
          <button onClick={requestDisplayFullscreen} className="absolute bottom-6 px-5 py-3 rounded-xl bg-[#F472B6] text-white font-bold shadow-lg shadow-[#F472B6]/20">
            {displayAudioBlocked ? 'Tap to enable audio & fullscreen' : 'Enter fullscreen'}
          </button>
        )}
        {audioOutput && <audio ref={displayAudioRef} src={currentSongAudioUrl} preload="auto" playsInline onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (!audio) return;
          audio.currentTime = currentTime;
          if (playing) audio.play().then(() => setDisplayAudioBlocked(false)).catch(() => setDisplayAudioBlocked(true));
        }} onTimeUpdate={() => {
          const audio = audioRef.current;
          if (audio) setCurrentTime(audio.currentTime);
        }} onError={() => setDisplayAudioBlocked(true)} className="hidden" />}
      </div>
    );
  }

  // -------------------------------------------------------------
  // Render: Active Karaoke Room Experience
  // -------------------------------------------------------------
  return (
    <div id="room-session-root" className="fixed inset-0 flex h-full w-full bg-[#08090E] text-white overflow-hidden flex-col font-sans select-none">
      {restartError && (
        <div role="alert" className="bg-red-950/90 border-b border-red-500/40 px-4 py-2 text-xs text-red-100 flex items-center justify-between gap-3 shrink-0 z-[60]">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span className="truncate">{restartError}</span>
          </div>
          <button
            type="button"
            onClick={() => setRestartError(null)}
            className="text-red-200 hover:text-white p-1 rounded"
            aria-label="Dismiss session error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {/* Top Room Navigation Bar */}
      <header id="room-session-header" className="px-4 md:px-6 py-2.5 border-b border-white/10 bg-[#0D0E17]/80 backdrop-blur-xl flex items-center justify-between relative z-50 shrink-0 select-none shadow-lg shadow-black/20">
        {/* Left: Refresh, QR, Add Song, then the upcoming queue */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 overflow-hidden pr-3">
          <button data-tv-id="header-start-session-button" onClick={handleStartNewSession} disabled={isRestartingSession}
            className="p-2 bg-white/5 hover:bg-[#F472B6]/20 hover:text-[#F472B6] text-zinc-300 rounded-xl transition-all border border-white/10 hover:border-white/25 backdrop-blur-md flex items-center justify-center shrink-0 focus:outline-none focus:ring-4 focus:ring-[#F472B6]" title="Start New Session">
            <RefreshCw className={`w-4 h-4 ${isRestartingSession ? 'animate-spin text-[#F472B6]' : ''}`} />
          </button>

          {isHost && qrCodeDataUrl && (
            <div className="relative shrink-0">
              <button data-tv-id="qr-toggle-button" onClick={(e) => { e.stopPropagation(); setShowQrPopover(prev => !prev); }}
                className="p-2 bg-white/5 hover:bg-white/15 hover:text-[#F472B6] text-zinc-300 rounded-xl transition-colors border border-white/10 hover:border-white/25 backdrop-blur-md focus:outline-none focus:ring-4 focus:ring-[#F472B6]" title="Toggle QR Code">
                <QrCode className="w-4 h-4 text-[#F472B6]" />
              </button>
            </div>
          )}


          <button data-tv-id="header-add-song-button" onClick={() => setShowLibrary(prev => !prev)} aria-expanded={showLibrary}
            className={`px-3.5 py-1.5 text-white font-bold rounded-xl transition-all flex items-center gap-1.5 text-xs shadow-md border backdrop-blur-md shrink-0 focus:outline-none focus:ring-4 focus:ring-[#F472B6] ${
              showLibrary
                ? 'bg-[#DB2777] border-white/40 shadow-[#F472B6]/40 ring-2 ring-[#F472B6]/50'
                : 'bg-[#F472B6]/90 hover:bg-[#DB2777] border-white/20 shadow-[#F472B6]/25'
            }`}>
            {showLibrary ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}<span>Add Song</span>
          </button>

          <div className="hidden md:flex items-center gap-2 overflow-x-auto py-1 scrollbar-none flex-1 min-w-0">
            {(() => {
              const upcomingQueue = getUpcomingQueueItems(queue, currentSong);
              if (upcomingQueue.length === 0) return <span className="text-xs text-zinc-500 italic px-2">No upcoming songs in queue</span>;
              return upcomingQueue.map((item, index) => {
                const singerName = item.userName || (item.userId ? `Singer ${item.userId}` : 'Guest');
                const itemState = getQueueItemDisplayState(item);
                return (
                  <div key={item.id || index} className="bg-[#12131D]/70 backdrop-blur-md border border-white/10 hover:border-white/20 rounded-xl px-3 py-1 flex flex-col justify-center shrink-0 min-w-[150px] max-w-[200px] transition-colors">
                    <div className="text-xs font-bold text-white truncate">{item.songTitle} - {item.artistName || item.artist || 'Unknown Artist'}</div>
                    <div className="text-[10px] text-zinc-400 truncate flex items-center gap-1">
                      <span className="truncate">{singerName}</span>
                      {itemState === 'queued' && <span className="text-zinc-400 font-semibold shrink-0">• Queued</span>}
                      {itemState === 'preparing' && <span className="text-zinc-400 font-semibold shrink-0">• Preparing</span>}
                      {itemState === 'downloading' && <span className="text-amber-400 font-semibold shrink-0">• Downloading</span>}
                      {itemState === 'processing' && <span className="text-purple-400 font-semibold shrink-0">• Processing</span>}
                      {itemState === 'ready' && <span className="text-emerald-400 font-semibold shrink-0">• Ready</span>}
                      {itemState === 'failed' && <span className="text-red-400 font-semibold shrink-0">• Failed</span>}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>

        {/* Right: Instrumental, lyrics format, expanded sync/fullscreen, collapse */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button data-tv-id="inst-toggle-button" onClick={handleToggleInstrumental} disabled={!currentSong}
            className={`px-2 sm:px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all border backdrop-blur-md focus:outline-none focus:ring-4 focus:ring-[#F472B6] ${!currentSong ? 'opacity-50 cursor-not-allowed bg-white/5 text-zinc-500 border-white/5' : variant === 'instrumental' ? 'bg-[#F472B6] text-white border-[#F472B6] shadow-lg shadow-[#F472B6]/25' : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/15 hover:border-white/25'}`}
            title={!currentSong ? 'Available when a song is playing' : 'Switch between Original Vocal and Instrumental backing track'}>
            <Music className="w-3.5 h-3.5" /><span className="hidden xs:inline">Inst:</span> {variant === 'instrumental' ? 'ON' : 'OFF'}
          </button>

          <button data-tv-id="lyrics-format-toggle" onClick={handleToggleLyricsFormat} disabled={!currentSong || !currentSongDetails?.hasElrc}
            className={`px-2 sm:px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all border backdrop-blur-md focus:outline-none focus:ring-4 focus:ring-[#F472B6] ${
              !currentSong || !currentSongDetails?.hasElrc ? 'opacity-50 cursor-not-allowed bg-white/5 text-zinc-500 border-white/5' :
              lyricsFormat === 'elrc' ? 'bg-cyan-500 text-white border-cyan-500 shadow-lg shadow-cyan-500/25' :
              'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/15 hover:border-white/25'
            }`}
            title={!currentSong ? 'Available when a song is playing' : !currentSongDetails?.hasElrc ? 'Enhanced LRC (eLRC) not available for this song (LRC mode active)' : `Switch lyric format (Current: ${lyricsFormat.toUpperCase()})`}>
            <Clock className="w-3.5 h-3.5 text-cyan-400" /><span className="hidden xs:inline">Lyrics:</span> {lyricsFormat.toUpperCase()}
          </button>

          {isHeaderExpanded && (
            <div className="flex items-center gap-1.5 sm:gap-3 animate-fadeIn">
              <div className="flex items-center gap-1 bg-[#08090E]/80 backdrop-blur-md px-1.5 sm:px-2 py-1 rounded-xl border border-white/10 text-xs">
                <span className="text-zinc-500 text-[11px] font-medium hidden md:inline pl-1">{lyricsFormat.toUpperCase()} Offset</span>
                <button data-tv-id="offset-minus-button" onClick={() => handleOffsetChange(-250)} className="px-1.5 py-0.5 bg-[#181926] hover:bg-[#222436] text-zinc-300 hover:text-white rounded text-[10px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[#F472B6]" title="-250ms">-250ms</button>
                <button data-tv-id="offset-sync-button" onClick={handleSyncReset} className="px-1.5 py-0.5 font-mono text-[#F472B6] hover:text-[#ff7ab8] font-bold text-[11px] rounded hover:bg-white/5 transition-colors focus:outline-none focus:ring-2 focus:ring-[#F472B6]" title={`Reset ${lyricsFormat.toUpperCase()} offset to 0ms`}>{activeOffset > 0 ? `+${activeOffset}` : activeOffset}ms</button>
                <button data-tv-id="offset-plus-button" onClick={() => handleOffsetChange(250)} className="px-1.5 py-0.5 bg-[#181926] hover:bg-[#222436] text-zinc-300 hover:text-white rounded text-[10px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[#F472B6]" title="+250ms">+250ms</button>
                <button
                  type="button"
                  data-tv-id="offset-adjust-button"
                  disabled={!currentSong || lyrics.length === 0}
                  onClick={() => setIsCalibratingOffset(prev => !prev)}
                  aria-pressed={isCalibratingOffset}
                  className={`ml-0.5 px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition-colors focus:outline-none focus:ring-2 focus:ring-[#F472B6] disabled:opacity-40 disabled:cursor-not-allowed ${
                    isCalibratingOffset
                      ? 'bg-[#F472B6] text-white'
                      : 'bg-[#181926] hover:bg-[#F472B6]/20 text-zinc-200 hover:text-white border border-white/10'
                  }`}
                  title={`Tap-to-calibrate ${lyricsFormat.toUpperCase()} lyric offset`}
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Adjust</span>
                </button>
              </div>
              <button data-tv-id="fullscreen-toggle-button" onClick={toggleFullscreen}
                className="p-2 bg-white/5 hover:bg-white/15 hover:text-[#F472B6] text-zinc-300 rounded-xl transition-colors border border-white/10 hover:border-white/25 backdrop-blur-md focus:outline-none focus:ring-4 focus:ring-[#F472B6]"
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}>
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          )}

          <button data-tv-id="header-collapse-toggle" onClick={() => setIsHeaderExpanded(prev => !prev)}
            className="p-2 bg-white/5 hover:bg-white/15 hover:text-[#F472B6] text-zinc-300 rounded-xl transition-colors border border-white/10 hover:border-white/25 backdrop-blur-md focus:outline-none focus:ring-4 focus:ring-[#F472B6]"
            title={isHeaderExpanded ? 'Collapse Header' : 'Expand Header'}>
            {isHeaderExpanded ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Container */}
      <div 
        id="room-session-content"
        className={`flex-1 min-h-0 flex flex-col relative w-full p-2.5 sm:p-3 lg:p-4 ${
          showLibrary
            ? 'gap-2.5 sm:gap-3 lg:gap-4 [@media(min-width:900px)_and_(min-height:501px)]:flex-row [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:flex-row [@media(orientation:landscape)_and_(max-height:500px)]:flex-row'
            : ''
        }`}
      >
        {/* Docked Host Add Songs Panel */}
        {showLibrary && (
          <aside
            key="room-add-songs-panel"
            aria-label="Add Songs"
            className="order-2 flex-1 min-h-0 w-full bg-[#12131D] border border-white/10 rounded-2xl md:rounded-3xl flex flex-col shadow-2xl overflow-hidden [@media(min-width:900px)_and_(min-height:501px)]:order-1 [@media(min-width:900px)_and_(min-height:501px)]:flex-none [@media(min-width:900px)_and_(min-height:501px)]:w-1/3 [@media(min-width:900px)_and_(min-height:501px)]:min-w-[300px] [@media(min-width:900px)_and_(min-height:501px)]:max-w-[520px] [@media(min-width:900px)_and_(min-height:501px)]:h-full [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:order-1 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:flex-none [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-1/3 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:min-w-[280px] [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:max-w-[520px] [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-full [@media(orientation:landscape)_and_(max-height:500px)]:order-1 [@media(orientation:landscape)_and_(max-height:500px)]:flex-none [@media(orientation:landscape)_and_(max-height:500px)]:w-[42%] [@media(orientation:landscape)_and_(max-height:500px)]:min-w-[230px] [@media(orientation:landscape)_and_(max-height:500px)]:max-w-[360px] [@media(orientation:landscape)_and_(max-height:500px)]:h-full"
          >
            {/* Panel Header */}
            <div className="px-3.5 py-2.5 sm:px-4 sm:py-3.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-2 border-b border-white/5 bg-[#0D0E17] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-[#F472B6]/15 border border-[#F472B6]/30 rounded-xl text-[#F472B6] shrink-0">
                  <LibraryIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-white truncate">Song Catalog</h2>
                  <p className="text-[11px] text-zinc-400 truncate hidden sm:block [@media(orientation:landscape)_and_(max-height:500px)]:hidden">Search and queue songs to the live room</p>
                </div>
              </div>
              <select
                data-tv-id="library-keyboard-mode"
                aria-label="Search keyboard mode"
                value={keyboardModePreference}
                onChange={(event) => handleKeyboardModePreferenceChange(event.target.value as LibraryKeyboardMode)}
                className="max-w-[112px] bg-[#181926] border border-white/10 rounded-lg px-2 py-1.5 text-[10px] sm:text-xs text-zinc-300 focus:outline-none focus:ring-2 focus:ring-[#F472B6]"
                title="Choose automatic, on-screen, or system keyboard"
              >
                <option value="auto">Keyboard: Auto</option>
                <option value="ui">On-screen</option>
                <option value="system">System</option>
              </select>
              <button 
                data-tv-id="library-close"
                onClick={() => setShowLibrary(false)}
                className="p-1.5 sm:p-2 text-zinc-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl transition-colors shrink-0 focus:outline-none focus:ring-4 focus:ring-[#F472B6]"
                title="Close"
              >
                <X className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>

            {/* Search Input & Compact On-Screen Keyboard */}
            <div ref={searchAndKeyboardRef} className="p-2.5 sm:p-3.5 [@media(orientation:landscape)_and_(max-height:500px)]:p-2 border-b border-white/5 bg-[#0F101A] shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSearchSubmit();
                }}
                className="relative"
              >
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input 
                  ref={searchInputRef}
                  data-tv-id="library-search"
                  type="text"
                  inputMode={usesUiKeyboard ? 'none' : 'search'}
                  placeholder="Search song title, artist, or album..."
                  value={searchQuery}
                  onClick={() => {
                    if (usesUiKeyboard) setShowLibraryKeyboard(true);
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (!nextVal) {
                      typedWithPhysicalKeyRef.current = false;
                    }
                    setSearchQuery(nextVal);
                  }}
                  onBlur={() => {
                    typedWithPhysicalKeyRef.current = false;
                  }}
                  className="w-full bg-[#08090E] border border-white/10 rounded-xl pl-9 pr-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#F472B6] focus:ring-2 focus:ring-[#F472B6]"
                />
              </form>

              {usesUiKeyboard && showLibraryKeyboard && (
                <CompactSearchKeyboard
                  containerRef={keyboardContainerRef}
                  onKeyPress={handleVirtualKeyPress}
                  onBackspace={handleVirtualBackspace}
                  onClear={handleVirtualClear}
                  onSearch={handleSearchSubmit}
                />
              )}
            </div>

            {/* Song List */}
            <div data-tv-scroll-container="library" className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-3 space-y-2">
              {!searchQuery.trim() ? (
                availableSongs.map((song) => {
                  const isAdding = addingQueueKeys.has(song.id);
                  const isAdded = addedQueueKeys.has(song.id);
                  const durationMin = song.duration ? Math.floor(song.duration / 60) : 0;
                  const durationSec = song.duration ? song.duration % 60 : 0;
                  const durationStr = song.duration ? `${durationMin}:${durationSec < 10 ? '0' : ''}${durationSec}` : '';

                  return (
                    <div 
                      key={song.id}
                      className="p-2.5 sm:p-3 bg-[#0D0E17] hover:bg-[#1A1C2C] border border-white/5 rounded-2xl flex items-center justify-between gap-2.5 transition-colors group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-xl bg-[#181926] border border-white/5 flex items-center justify-center shrink-0">
                          <Music className="w-4 h-4 text-zinc-400 group-hover:text-[#F472B6] transition-colors" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-medium text-sm text-white truncate">{song.title}</h4>
                          <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate">
                            <span className="truncate">{song.artist || 'Unknown Artist'}</span>
                            {song.album && <span className="hidden xl:inline truncate">• {song.album}</span>}
                            {durationStr && <span className="shrink-0">• {durationStr}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {song.hasLrc && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#F472B6]/15 text-[#F472B6] border border-[#F472B6]/25">
                            LRC
                          </span>
                        )}
                        <button
                          onClick={() => handleAddSongToQueue(song.id)}
                          disabled={isAdding || isAdded}
                          title="Add to Queue"
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                            isAdded 
                              ? 'bg-[#F472B6] text-white' 
                              : 'bg-[#F472B6]/15 hover:bg-[#F472B6] text-[#F472B6] hover:text-white border border-[#F472B6]/30'
                          }`}
                        >
                          {isAdded ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Added
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" /> Queue
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <>
                  {librarySearchResults.length > 0 && (
                    <div className="text-xs font-bold text-[#F472B6] uppercase tracking-wider mb-2 mt-2 px-1">
                      In Library ({librarySearchResults.length})
                    </div>
                  )}
                  {librarySearchResults.map((song) => {
                    const isAdding = addingQueueKeys.has(song.id);
                    const isAdded = addedQueueKeys.has(song.id);
                    const durationMin = song.duration ? Math.floor(song.duration / 60) : 0;
                    const durationSec = song.duration ? song.duration % 60 : 0;
                    const durationStr = song.duration ? `${durationMin}:${durationSec < 10 ? '0' : ''}${durationSec}` : '';

                    return (
                      <div 
                        key={`lib-${song.id}`}
                        className="p-2.5 sm:p-3 bg-[#0D0E17] hover:bg-[#1A1C2C] border border-white/5 rounded-2xl flex items-center justify-between gap-2.5 transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-xl bg-[#181926] border border-white/5 flex items-center justify-center shrink-0">
                            <Music className="w-4 h-4 text-zinc-400 group-hover:text-[#F472B6] transition-colors" />
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-medium text-sm text-white truncate">{song.title}</h4>
                            <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate">
                              <span className="truncate">{song.artist || 'Unknown Artist'}</span>
                              {song.album && <span className="hidden xl:inline truncate">• {song.album}</span>}
                              {durationStr && <span className="shrink-0">• {durationStr}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {song.hasLrc && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#F472B6]/15 text-[#F472B6] border border-[#F472B6]/25">
                              LRC
                            </span>
                          )}
                          <button
                            onClick={() => handleAddSongToQueue(song.id)}
                            disabled={isAdding || isAdded}
                            title="Add to Queue"
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                              isAdded 
                                ? 'bg-[#F472B6] text-white' 
                                : 'bg-[#F472B6]/15 hover:bg-[#F472B6] text-[#F472B6] hover:text-white border border-[#F472B6]/30'
                            }`}
                          >
                            {isAdded ? (
                              <>
                                <Check className="w-3.5 h-3.5" /> Added
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" /> Queue
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {externalSearchResults.length > 0 && (
                    <div className="text-xs font-bold text-[#F472B6] uppercase tracking-wider mb-2 mt-4 px-1">
                      Available for Download ({externalSearchResults.length})
                    </div>
                  )}
                  {externalSearchResults.map((track) => {
                    const trackId = `dl_${track.title}_${track.artist}`;
                    const isAdding = addingQueueKeys.has(trackId);
                    const isAdded = addedQueueKeys.has(trackId);
                    const durationMin = track.duration ? Math.floor(track.duration / 60) : 0;
                    const durationSec = track.duration ? track.duration % 60 : 0;
                    const durationStr = track.duration ? `${durationMin}:${durationSec < 10 ? '0' : ''}${durationSec}` : '';

                    return (
                      <div 
                        key={trackId}
                        className="p-2.5 sm:p-3 bg-[#0D0E17] hover:bg-[#1A1C2C] border border-white/5 rounded-2xl flex items-center justify-between gap-2.5 transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-xl bg-[#181926] border border-white/5 overflow-hidden flex items-center justify-center shrink-0">
                            {track.artworkUrl ? (
                              <img src={track.artworkUrl} className="w-full h-full object-cover yk-artwork-image" alt="" />
                            ) : (
                              <Music className="w-4 h-4 text-zinc-400 group-hover:text-[#F472B6] transition-colors" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-medium text-sm text-white truncate">{track.title}</h4>
                            <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate">
                              <span className="truncate">{track.artist || 'Unknown Artist'}</span>
                              {track.album && <span className="hidden xl:inline truncate">• {track.album}</span>}
                              {durationStr && <span className="shrink-0">• {durationStr}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleAddTrackToQueue(track)}
                            disabled={isAdding || isAdded}
                            title="Download & Queue"
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                              isAdded 
                                ? 'bg-[#F472B6] text-white' 
                                : 'bg-[#F472B6]/15 hover:bg-[#F472B6] text-[#F472B6] hover:text-white border border-[#F472B6]/30'
                            }`}
                          >
                            {isAdded ? (
                              <>
                                <Check className="w-3.5 h-3.5" /> Queued
                              </>
                            ) : isAdding ? (
                              <>
                                <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" /> Queuing...
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" /> DL & Queue
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {externalSearchError && (
                    <div className="mx-1 mb-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
                      Download search unavailable: {externalSearchError}
                    </div>
                  )}

                  {isSearching && (
                    <div className="py-8 text-center text-zinc-400">
                      <div className="w-6 h-6 border-2 border-[#F472B6] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                      <p className="text-xs">Searching library and web...</p>
                    </div>
                  )}

                  {!isSearching && librarySearchResults.length === 0 && externalSearchResults.length === 0 && (
                    <div className="py-12 text-center text-zinc-500">
                      <Music className="w-10 h-10 mx-auto mb-3 opacity-30" />
                      <p className="text-sm font-medium">No songs found</p>
                      <p className="text-xs text-zinc-600 mt-1">Try another search term</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}

        {/* Main Stage: Lyrics Card Container */}
        <main 
          key="room-session-main"
          id="room-session-main"
          className={`relative overflow-hidden rounded-2xl md:rounded-3xl bg-[#090811] border border-white/[0.08] shadow-[0_28px_90px_rgba(0,0,0,0.48)] flex flex-col justify-between min-h-0 min-w-0 transition-colors select-none ${
            showLibrary
              ? 'order-1 flex-none h-[36%] min-h-[175px] max-h-[260px] w-full [@media(min-width:900px)_and_(min-height:501px)]:order-2 [@media(min-width:900px)_and_(min-height:501px)]:flex-1 [@media(min-width:900px)_and_(min-height:501px)]:h-full [@media(min-width:900px)_and_(min-height:501px)]:max-h-none [@media(min-width:900px)_and_(min-height:501px)]:w-auto [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:order-2 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:flex-1 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-full [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:max-h-none [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-auto [@media(orientation:landscape)_and_(max-height:500px)]:order-2 [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:h-full [@media(orientation:landscape)_and_(max-height:500px)]:max-h-none [@media(orientation:landscape)_and_(max-height:500px)]:w-auto'
              : 'flex-1 h-full'
          }`}
        >
          {/* Repeating blurred artwork tiles behind the full-height centre cover */}
          {currentSong?.songId && !artworkFailed ? (
            <>
              <div
                ref={artworkTileRef}
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none z-0"
                style={{
                  backgroundImage: `url("/api/songs/${currentSong.songId}/artwork")`,
                  backgroundRepeat: 'repeat',
                  backgroundSize: '220px 220px',
                  backgroundPosition: 'center center',
                  transform: 'scale(1.12)',
                  filter: 'brightness(0.38) saturate(0.7) blur(30px)',
                  opacity: 0.72,
                  transition: 'filter 180ms ease-out, opacity 180ms ease-out'
                }}
              />
              <div className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none z-0">
                <img
                  ref={artworkImageRef}
                  src={`/api/songs/${currentSong.songId}/artwork`}
                  alt=""
                  className="h-full max-h-full w-auto max-w-none object-contain blur-[12px] opacity-100 select-none motion-safe:animate-fade-in"
                  style={{ transition: 'transform 120ms ease-out, filter 180ms ease-out' }}
                  onError={() => setArtworkFailed(true)}
                />
              </div>
            </>
          ) : null}

          {/* Living purple-pink gradient that drifts and swells with the music */}
          <div
            ref={artworkGradientRef}
            className="absolute inset-0 z-0 pointer-events-none"
            style={{ backgroundImage: 'radial-gradient(ellipse at 18% 18%, rgba(244,114,182,0.30), transparent 48%), radial-gradient(ellipse at 82% 76%, rgba(244,114,182,0.28), transparent 52%), radial-gradient(ellipse at 70% 12%, rgba(255,79,163,0.14), transparent 42%), linear-gradient(135deg, rgba(13,10,20,0.76), rgba(28,13,31,0.72) 48%, rgba(8,10,18,0.84))', backgroundSize: '210% 210%', backgroundPosition: '50% 50%', backdropFilter: 'blur(2px)', transition: 'opacity 260ms ease-out' }}
          />
          {/* Keep the lower readability shade steady while the colour layer moves */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#1A0D20]/55 via-transparent to-[#1A0D20]/20 z-0 pointer-events-none" />

          {/* Ambient pink light pools drift and pulse with the beat */}
          <div ref={artworkGlowTopRef} className="absolute top-0 right-0 w-80 h-80 bg-[#F472B6]/10 rounded-full blur-3xl pointer-events-none -mr-16 -mt-16 z-0" style={{ transition: 'opacity 220ms ease-out' }} />
          <div ref={artworkGlowBottomRef} className="absolute bottom-0 left-0 w-80 h-80 bg-[#F472B6]/5 rounded-full blur-3xl pointer-events-none -ml-16 -mb-16 z-0" style={{ transition: 'opacity 220ms ease-out' }} />

          {/* Host Room Join QR Popover (anchored inside #room-session-main so it never overlaps Add Songs) */}
          {isHost && qrCodeDataUrl && showQrPopover && (
            <div className={`absolute left-4 top-4 sm:left-5 sm:top-5 z-30 flex-col items-center animate-fadeIn text-center pointer-events-none ${
              showLibrary
                ? 'hidden [@media(min-width:900px)_and_(min-height:501px)]:flex [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:flex'
                : 'flex'
            }`}>
              <img src={qrCodeDataUrl} alt="Join Room QR Code" className="w-28 h-28 xl:w-32 xl:h-32 object-contain" />
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mt-3">QUEUE A SONG</span>
              <span className="text-lg font-mono font-black text-white tracking-widest mt-1">{session?.roomCode}</span>
            </div>
          )}

          {/* Card Top Header */}
          <div className={`relative z-10 flex items-center justify-between pb-0 shrink-0 ${
            showLibrary
              ? 'p-2.5 sm:p-3 [@media(min-width:900px)_and_(min-height:501px)]:p-4 [@media(min-width:900px)_and_(min-height:501px)]:pb-0 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:p-4 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:pb-0'
              : 'p-3.5 sm:p-4 lg:p-5'
          }`}>
            <div className="flex items-center gap-2">
              {isHost && audioError && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[10px] font-bold">
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  <span>{audioError}</span>
                  <button
                    type="button"
                    onClick={handleSkip}
                    className="ml-1 text-white underline hover:text-[#F472B6] transition-colors"
                  >
                    Skip
                  </button>
                </div>
              )}
              {isHost && !audioError && audioAutoplayBlocked && (
                <button
                  type="button"
                  onClick={handleEnableAudio}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F472B6] text-white text-[10px] font-bold uppercase tracking-wider animate-pulse hover:bg-[#DB2777] transition-colors shadow-lg shadow-[#F472B6]/40"
                  title="Tap to enable sound"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Tap to Enable Audio</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {currentSong && (
                <div className="text-xs text-zinc-400 font-medium truncate max-w-[200px] sm:max-w-xs md:max-w-md hidden sm:block">
                  <span className="text-white font-bold">{currentSong.songTitle}</span>
                  <span className="mx-1.5 text-zinc-600">•</span>
                  <span>{currentSong.artistName}</span>
                </div>
              )}
            </div>
          </div>

          {/* Centered Auto-Responsive Lyrics Stage or Tap-to-Calibrate View */}
          <div className="w-full flex-1 flex flex-col justify-center items-center px-2 sm:px-6 z-10 overflow-hidden min-h-0 py-2">
            {currentSong ? (
              lyrics.length > 0 ? (
                isCalibratingOffset && isHost ? (
                  <div
                    data-testid="lyrics-calibration-panel"
                    className="w-full max-w-4xl flex-1 min-h-0 flex flex-col bg-[#0C0D15]/88 border border-white/15 rounded-2xl shadow-2xl backdrop-blur-xl overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-white/10 bg-[#12131D]/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-1.5 rounded-lg bg-[#F472B6]/15 border border-[#F472B6]/30 text-[#F472B6] shrink-0">
                          <Crosshair className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-white truncate">Tap-to-Calibrate Sync</h3>
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono font-bold text-cyan-300">
                              {lyricsFormat.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {lyricsFormat === 'elrc'
                              ? 'Scroll to an upcoming word and tap it right as it is sung.'
                              : 'Scroll to an upcoming lyric line and tap it right as it is sung.'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-zinc-300 bg-black/30 px-2 py-1 rounded-lg border border-white/10">
                          {formatTime(currentTime)} • {activeOffset > 0 ? `+${activeOffset}` : activeOffset}ms
                        </span>
                        <button
                          type="button"
                          data-tv-id="calibration-cancel-button"
                          onClick={() => setIsCalibratingOffset(false)}
                          className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors focus:outline-none focus:ring-2 focus:ring-[#F472B6]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-2">
                      {lyrics.map((line, lineIdx) => {
                        const isNearCurrent = lineIdx === activeLyricIndex;
                        const activeTextCase = lyricsSettings.highlighted.textCase || lyricsSettings.unhighlighted.textCase;
                        const hasWords = lyricsFormat === 'elrc' && Array.isArray(line.words) && line.words.length > 0;

                        return (
                          <div
                            key={`cal-line-${lineIdx}-${line.time}`}
                            ref={isNearCurrent ? calibrationActiveLineRef : undefined}
                            data-calibration-active={isNearCurrent ? 'true' : undefined}
                            className={`rounded-xl border transition-colors ${
                              isNearCurrent
                                ? 'bg-[#F472B6]/12 border-[#F472B6]/45'
                                : 'bg-white/[0.03] border-white/10'
                            }`}
                          >
                            {hasWords ? (
                              <div className="p-2.5 sm:p-3 flex items-start gap-3">
                                <span className="text-[11px] font-mono text-zinc-400 shrink-0 pt-1.5 select-none">
                                  {formatCalibrationTimestamp(getCalibrationTargetTimeSec(line, 0))}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                                  {line.words!.map((word, wordIdx) => (
                                    <button
                                      key={`cal-word-${lineIdx}-${wordIdx}`}
                                      type="button"
                                      onClick={() => handleTapCalibrate(getCalibrationTargetTimeSec(line, wordIdx))}
                                      className="px-2.5 py-1.5 rounded-lg bg-[#181A28] hover:bg-[#F472B6] active:scale-95 text-sm sm:text-base font-semibold text-white border border-white/10 hover:border-[#F472B6] transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#F472B6]"
                                      title={`Tap when "${word.text}" is sung (${formatCalibrationTimestamp(word.start)})`}
                                    >
                                      {applyTextCase(word.text, activeTextCase)}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleTapCalibrate(getCalibrationTargetTimeSec(line))}
                                className="w-full text-left px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl hover:bg-[#F472B6]/20 active:bg-[#F472B6]/30 flex items-center gap-3 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#F472B6]"
                              >
                                <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                                  {formatCalibrationTimestamp(line.time)}
                                </span>
                                <span className="text-sm sm:text-base font-semibold text-white">
                                  {applyTextCase(line.text || '♪ ♪ ♪', activeTextCase)}
                                </span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <AutoResponsiveLyrics
                    lyrics={lyrics}
                    focusIndex={focusIndex}
                    lyricsSettings={lyricsSettings}
                    isHighlighted={isHighlighted}
                    sectionsCount={sectionsCount}
                    applyTextCase={applyTextCase}
                    getFontFamilyStyle={getFontFamilyStyle}
                    getAlignmentClass={getAlignmentClass}
                    currentTime={currentTime}
                    lyricOffset={activeOffset}
                    lyricsFormat={lyricsFormat}
                  />
                )
              ) : (
                /* Fallback when no synced LRC is available */
                <div className="text-center z-10 py-8 px-6 flex flex-col items-center max-w-2xl mx-auto">
                  <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-5 shadow-xl">
                    <Mic className="w-7 h-7 text-[#F472B6] animate-pulse" />
                  </div>
                  <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-white mb-2 tracking-tight">
                    {currentSong.songTitle}
                  </h2>
                  <p className="text-base sm:text-lg text-zinc-400 font-medium mb-4">
                    {currentSong.artistName}
                  </p>
                  <div className="px-4 py-2 rounded-full bg-white/5 border border-white/10 text-xs text-zinc-400 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-zinc-500" />
                    <span>Instrumental / plain audio playback (No synchronized LRC lyrics available)</span>
                  </div>
                </div>
              )
            ) : (
              /* Queue is Empty or Waiting on Downloads/Processing State */
              <div className="text-center z-10 py-12 px-6 max-w-md mx-auto flex flex-col items-center justify-center">
                <div className="w-full max-w-[320px] aspect-square rounded-3xl bg-[#12131D] border border-white/10 overflow-hidden flex items-center justify-center mx-auto mb-5 shadow-xl">
                  {bgmSettings.enabled && bgmCurrentSong ? (
                    <img
                      src={`/api/songs/${bgmCurrentSong.id}/artwork`}
                      alt=""
                      className="w-full h-full object-cover yk-artwork-image"
                    />
                  ) : (
                    <Music className="w-12 h-12 text-[#F472B6]" />
                  )}
                </div>
                {queue.length === 0 ? (
                  <>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-white mb-2">Queue is Empty</h2>
                    <p className="text-zinc-400 text-xs md:text-sm leading-relaxed">
                      Waiting for someone to choose a song...
                    </p>
                  </>
                ) : hasPreparingQueueItems(queue) ? (
                  <>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-white mb-2">Preparing Next Song</h2>
                    <p className="text-zinc-400 text-xs md:text-sm leading-relaxed">
                      Downloading and processing queued songs. Playback will begin automatically once ready.
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-white mb-2">No Playable Songs</h2>
                    <p className="text-zinc-400 text-xs md:text-sm leading-relaxed">
                      Queued songs failed to prepare. Add another song to continue.
                    </p>
                  </>
                )}

                {bgmSettings.enabled && bgmCurrentSong && (
                  <div className="mt-6 w-full max-w-[320px] px-4 py-2 rounded-2xl bg-[#141622]/80 border border-white/10 flex items-center gap-3 text-xs text-zinc-300 shadow-lg box-border">
                    <Disc3 className={`w-4 h-4 text-[#F472B6] ${bgmIsActive ? 'animate-spin' : ''}`} />
                    <div className="text-left">
                      <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider block">Background Music</span>
                      <span className="font-semibold text-white truncate max-w-[200px] sm:max-w-[260px] inline-block align-bottom">{bgmCurrentSong.title}</span>
                      <span className="text-zinc-400 ml-1.5">— {bgmCurrentSong.artist}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Centered Playback Controls & Timeline (Horizontally centered in lyrics area) */}
          {isHost ? (
            <div className={`w-full z-20 shrink-0 ${
              showLibrary
                ? 'pb-2 px-3 [@media(min-width:900px)_and_(min-height:501px)]:pb-4 sm:[@media(min-width:900px)_and_(min-height:501px)]:pb-6 [@media(min-width:900px)_and_(min-height:501px)]:px-4 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:pb-4 sm:[@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:pb-6 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:px-4'
                : 'pb-4 sm:pb-6 px-4'
            }`}>
              <div className={`max-w-xl mx-auto flex flex-col items-center ${
                showLibrary
                  ? 'space-y-1.5 [@media(min-width:900px)_and_(min-height:501px)]:space-y-3 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:space-y-3'
                  : 'space-y-3'
              }`}>
                {/* Timeline Progress Slider */}
                {currentSong && (
                  <div className="w-full flex items-center gap-3 px-2">
                    <span className="text-[11px] font-mono text-zinc-500 w-10 text-right">
                      {formatTime(currentTime)}                    </span>
                    <input
                      data-tv-id="timeline-slider"
                      type="range"
                      min="0"
                      max={duration || 100}
                      step="0.1"
                      value={currentTime}
                      onChange={handleSeek}
                      className="flex-1 h-1 bg-white/10 rounded-full appearance-none cursor-pointer accent-[#F472B6] focus:outline-none focus:ring-2 focus:ring-[#F472B6]"
                    />
                    <span className="text-[11px] font-mono text-zinc-500 w-10">
                      {formatTime(duration)}
                    </span>
                  </div>
                )}

                {/* Bottom Controls: [ ↶ ] [ ▶ ] [ ⏭ ] */}
                <div className={`flex items-center ${showLibrary ? 'gap-3.5 [@media(min-width:900px)_and_(min-height:501px)]:gap-5 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:gap-5' : 'gap-5'}`}>
                  <button 
                    data-tv-id="restart-button"
                    onClick={handleRestart}
                    disabled={!currentSong}
                    className={`bg-white/[0.055] hover:bg-white/[0.11] text-white/85 rounded-full transition-all disabled:opacity-30 border border-white/[0.09] hover:border-white/20 hover:scale-105 active:scale-95 shadow-[0_8px_28px_rgba(0,0,0,0.22)] backdrop-blur-xl focus:outline-none focus:ring-2 focus:ring-[#F472B6]/70 focus:ring-offset-2 focus:ring-offset-[#08090E] ${
                      showLibrary
                        ? 'p-2 [@media(min-width:900px)_and_(min-height:501px)]:p-3 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:p-3'
                        : 'p-3'
                    }`}
                    title="Restart Track"
                  >
                    <RotateCcw className={showLibrary ? 'w-4 h-4 [@media(min-width:900px)_and_(min-height:501px)]:w-5 [@media(min-width:900px)_and_(min-height:501px)]:h-5 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-5 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-5' : 'w-5 h-5'} />
                  </button>
                  
                  <button 
                    ref={playButtonRef}
                    data-tv-id="play-button"
                    onClick={togglePlay}
                    disabled={!currentSong}
                    className={`bg-gradient-to-br from-[#FF83BD] via-[#F472B6] to-[#DB2777] hover:brightness-110 text-white rounded-full flex items-center justify-center transition-all hover:scale-105 active:scale-95 shadow-[0_8px_34px_rgba(244,114,182,0.34)] ring-1 ring-white/25 disabled:opacity-30 focus:outline-none focus:ring-4 focus:ring-[#F472B6] focus:ring-offset-2 focus:ring-offset-[#08090E] focus:scale-110 focus:shadow-[0_0_35px_rgba(255,79,163,0.55)] ${
                      showLibrary
                        ? 'w-10 h-10 [@media(min-width:900px)_and_(min-height:501px)]:w-14 [@media(min-width:900px)_and_(min-height:501px)]:h-14 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-14 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-14'
                        : 'w-14 h-14'
                    }`}
                    title={playing ? 'Pause' : 'Play'}
                  >
                    {playing ? (
                      <Pause className={`fill-white ${showLibrary ? 'w-4 h-4 [@media(min-width:900px)_and_(min-height:501px)]:w-6 [@media(min-width:900px)_and_(min-height:501px)]:h-6 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-6 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-6' : 'w-6 h-6'}`} />
                    ) : (
                      <Play className={`fill-white ml-0.5 ${showLibrary ? 'w-4 h-4 [@media(min-width:900px)_and_(min-height:501px)]:w-6 [@media(min-width:900px)_and_(min-height:501px)]:h-6 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-6 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-6' : 'w-6 h-6'}`} />
                    )}
                  </button>

                  <button 
                    data-tv-id="skip-button"
                    onClick={handleSkip}
                    disabled={!currentSong}
                    className={`bg-white/[0.055] hover:bg-white/[0.11] text-white/85 rounded-full transition-all disabled:opacity-30 border border-white/[0.09] hover:border-white/20 hover:scale-105 active:scale-95 shadow-[0_8px_28px_rgba(0,0,0,0.22)] backdrop-blur-xl focus:outline-none focus:ring-2 focus:ring-[#F472B6]/70 focus:ring-offset-2 focus:ring-offset-[#08090E] ${
                      showLibrary
                        ? 'p-2 [@media(min-width:900px)_and_(min-height:501px)]:p-3 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:p-3'
                        : 'p-3'
                    }`}
                    title="Skip Track"
                  >
                    <SkipForward className={showLibrary ? 'w-4 h-4 [@media(min-width:900px)_and_(min-height:501px)]:w-5 [@media(min-width:900px)_and_(min-height:501px)]:h-5 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:w-5 [@media(orientation:landscape)_and_(min-width:800px)_and_(min-height:501px)]:h-5' : 'w-5 h-5'} />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Singer / Guest Controller Action Bar */
            <div className="p-4 bg-[#0D0E17] border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-3 z-20">
              <button
                onClick={() => setShowLibrary(true)}
                className="w-full sm:w-auto px-6 py-3 bg-[#F472B6] hover:bg-[#DB2777] text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#F472B6]/25"
              >
                <LibraryIcon className="w-5 h-5" />
                <span>Browse & Queue Songs</span>
              </button>
              <div className="text-xs text-zinc-500 font-medium text-center">
                Lyrics synchronized live with karaoke host
              </div>
            </div>
          )}

          {/* Audio Player for Host */}
          {(isHost || (isDisplay && audioOutput)) && (
            <audio 
              ref={audioRef}
              src={currentSongAudioUrl}
              preload="auto"
              playsInline
              onPlay={() => setKaraokeAudioActuallyPlaying(true)}
              onPlaying={() => setKaraokeAudioActuallyPlaying(true)}
              onCanPlay={() => {
                // Source loading can finish after the room state transition. Retry
                // only when the authoritative room state still says this track plays.
                if (isHost && currentSong && playing && audioRef.current?.paused) {
                  safePlay(audioRef.current);
                }
              }}
              onPause={() => {
                // A pause between consecutive tracks should not briefly restart BGM.
                if (!playing || !currentSong) setKaraokeAudioActuallyPlaying(false);
              }}
              onTimeUpdate={() => {
                if (audioRef.current) {
                  const position = audioRef.current.currentTime;
                  setCurrentTime(position);
                  const now = Date.now();
                  if (isHost && ws?.connected && now - lastSyncSentAtRef.current >= 500) {
                    lastSyncSentAtRef.current = now;
                    ws.emit('playback:sync', {
                      sessionId,
                      queueItemId: currentSong?.queueItemId ?? null,
                      songId: currentSong?.songId ?? null,
                      playing: !audioRef.current.paused,
                      positionSeconds: position,
                      durationSeconds: Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : duration,
                      variant,
                      lyricsFormat,
                      lrcOffsetMs: lrcOffset,
                      elrcOffsetMs: elrcOffset,
                      fenceToken: mergeFenceToken(sessionFenceTokenRef.current, session?.fenceToken),
                      sentAtMs: Date.now(),
                    });
                  }
                }
              }}
              onLoadedMetadata={() => {
                if (audioRef.current) {
                  setDuration(audioRef.current.duration);
                  if (isDisplay && audioOutput) {
                    audioRef.current.currentTime = currentTime;
                    if (playing) audioRef.current.play().then(() => setDisplayAudioBlocked(false)).catch(() => setDisplayAudioBlocked(true));
                    else audioRef.current.pause();
                  }
                  if (restorePositionRef.current) {
                    audioRef.current.currentTime = restorePositionRef.current.time;
                    if (restorePositionRef.current.playing) {
                      safePlay(audioRef.current);
                    } else {
                      try {
                        audioRef.current.pause();
                      } catch (e) {}
                    }
                    restorePositionRef.current = null;
                  }
                }
              }}
              onEnded={handleSongEnded}
              onError={(e) => {
                const err = audioRef.current?.error;
                console.warn('[AUDIO] Loading error for current song:', err?.code, err?.message);
                if (variant === 'instrumental' && currentSong) {
                  console.warn('[AUDIO] Instrumental audio unavailable on disk, falling back to original variant');
                  setVariant('original');
                  return;
                }
                setKaraokeAudioActuallyPlaying(false);
                setPlaying(false);
                setAudioAutoplayBlocked(false);
                setAudioError('Audio track could not be loaded or is unavailable on disk. Tap Skip to continue.');
              }}
              className="hidden"
            />
          )}

          {/* Dual background-music decks allow a real overlap during crossfade. */}
          {isHost && (
            <>
              <audio
                ref={bgmAudioRef}
                src={(bgmActiveDeck === 'primary' ? bgmCurrentSong : bgmTransitionTrack) ? `/api/songs/${(bgmActiveDeck === 'primary' ? bgmCurrentSong : bgmTransitionTrack)!.id}/audio?variant=${bgmSettings.audioMode}` : undefined}
                preload="auto"
                playsInline
                onCanPlay={() => {
                  if (bgmActiveDeck === 'primary' && shouldRunBackgroundMusic && bgmAudioRef.current?.paused && !bgmTransitionTrack) safePlayBgm(bgmAudioRef.current);
                  if (bgmActiveDeck === 'secondary' && bgmTransitionTrack) startBgmCrossfade();
                }}
                onTimeUpdate={bgmActiveDeck === 'primary' ? handleBgmTimeUpdate : undefined}
                onEnded={handleBgmEnded}
                onError={() => bgmActiveDeck === 'secondary' && bgmTransitionTrack ? handleBgmTransitionError() : handleBgmError()}
                className="hidden"
              />
              <audio
                ref={bgmSecondaryAudioRef}
                src={(bgmActiveDeck === 'secondary' ? bgmCurrentSong : bgmTransitionTrack) ? `/api/songs/${(bgmActiveDeck === 'secondary' ? bgmCurrentSong : bgmTransitionTrack)!.id}/audio?variant=${bgmSettings.audioMode}` : undefined}
                preload="auto"
                playsInline
                onCanPlay={() => {
                  if (bgmActiveDeck === 'secondary' && shouldRunBackgroundMusic && bgmSecondaryAudioRef.current?.paused && !bgmTransitionTrack) safePlayBgm(bgmSecondaryAudioRef.current);
                  if (bgmActiveDeck === 'primary' && bgmTransitionTrack) startBgmCrossfade();
                }}
                onTimeUpdate={bgmActiveDeck === 'secondary' ? handleBgmTimeUpdate : undefined}
                onEnded={handleBgmEnded}
                onError={() => bgmActiveDeck === 'primary' && bgmTransitionTrack ? handleBgmTransitionError() : handleBgmError()}
                className="hidden"
              />
            </>
          )}
        </main>
      </div>

      {/* Confirmation Modal: End Session */}
      <AnimatePresence>
        {showEndSessionModal && (
          <div data-modal-container="end-session" className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-sm bg-[#12131D] border border-white/10 rounded-3xl p-6 shadow-2xl text-center relative overflow-hidden"
            >
              <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto mb-4">
                <LogOut className="w-6 h-6" />
              </div>

              <h3 className="text-xl font-bold text-white mb-2">End this session?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed mb-6">
                All guests will be disconnected and the queue will be cleared.
              </p>

              <div className="flex items-center gap-3">
                <button
                  data-tv-id="end-session-cancel"
                  onClick={() => setShowEndSessionModal(false)}
                  className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-zinc-300 font-semibold text-sm rounded-xl transition-colors border border-white/10 focus:outline-none focus:ring-4 focus:ring-[#F472B6]"
                >
                  Cancel
                </button>
                <button
                  data-tv-id="end-session-confirm"
                  onClick={handleExplicitEndSession}
                  className="flex-1 py-3 bg-red-600 hover:bg-red-500 text-white font-bold text-sm rounded-xl transition-all shadow-lg shadow-red-600/25 focus:outline-none focus:ring-4 focus:ring-red-400"
                >
                  End Session
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Info Modal: Session Info */}
      <AnimatePresence>
        {showSessionInfoModal && (
          <div data-modal-container="session-info" className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-sm bg-[#12131D] border border-white/10 rounded-3xl p-6 shadow-2xl text-center relative overflow-hidden"
            >
              <div className="w-10 h-10 rounded-2xl bg-[#F472B6]/15 border border-[#F472B6]/30 text-[#F472B6] flex items-center justify-center mx-auto mb-3">
                <Info className="w-5 h-5" />
              </div>

              <h3 className="text-lg font-bold text-white mb-1">Session Info</h3>
              <p className="text-xs text-zinc-400 mb-4">Active Karaoke Session Details</p>

              <div className="bg-[#08090E] border border-white/10 rounded-2xl p-4 text-left space-y-3 mb-6 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500 font-medium">Room Code:</span>
                  <span className="font-mono font-bold text-white text-sm">{session?.roomCode}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500 font-medium">Status:</span>
                  <span className="text-[#F472B6] font-bold uppercase tracking-wider text-[11px]">ACTIVE</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500 font-medium">Queue Length:</span>
                  <span className="text-zinc-300 font-semibold">{queue.length} items</span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  data-tv-id="session-info-end-session"
                  onClick={() => {
                    setShowSessionInfoModal(false);
                    setShowEndSessionModal(true);
                  }}
                  className="w-full py-3 bg-red-600/20 hover:bg-red-600/30 text-red-400 font-bold text-sm rounded-xl transition-all border border-red-500/30 focus:outline-none focus:ring-4 focus:ring-red-400"
                >
                  End Session
                </button>
                <button
                  data-tv-id="session-info-close"
                  onClick={() => setShowSessionInfoModal(false)}
                  className="w-full py-3 bg-[#F472B6] hover:bg-[#DB2777] text-white font-bold text-sm rounded-xl transition-all shadow-lg shadow-[#F472B6]/25 focus:outline-none focus:ring-4 focus:ring-[#F472B6]"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}