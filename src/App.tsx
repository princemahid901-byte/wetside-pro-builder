/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Video, VideoOff, Mic, MicOff, PhoneOff, SkipForward, Globe, Shield,
  User, LogOut, Settings as SettingsIcon, AlertTriangle, CheckCircle2, Lock, Sparkles,
  Heart, Users, HelpCircle, FileText, ChevronDown, RefreshCw,
  Maximize, Minimize, MessageSquare, Volume2, VolumeX, Wallet, Send,
  ArrowDownLeft, RefreshCcw, X, Calendar,
  Wand2, Flame, Share2, MessageCircle, Plus, Camera,
  Gift, Crown, ShieldCheck, RefreshCcw as RefreshIcon, Sliders, Bell,
  Home, Compass, ShieldAlert, BarChart3, HelpCircle as HelpIcon, Cookie, Bot, PhoneCall,
  WifiOff, Activity, Play, Flag, Search, Copy, Check, CreditCard, ExternalLink, Ban, UserPlus, MonitorUp, Phone, PhoneForwarded, ArrowLeft, Sun, Moon, Music,
  GripHorizontal, Move, CornerUpRight, RotateCcw
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import {
  auth,
  signInWithGoogleFirebase,
  signOutFirebase,
  syncUserToFirestore,
  loadUserFromFirestore,
  testFirestoreConnection,
  updateMessagingPrivacyInFirestore,
  saveVideoToFirestore,
  toggleVideoLikeInFirestore,
  syncSubscriptionToFirestore,
  saveLiveStreamToFirestore,
  submitReportToFirestore,
  saveCallRatingToFirestore,
  syncUserPreferencesToFirestore,
  syncAgeVerificationToFirestore,
  syncPrivacySettingsToFirestore,
  ensurePermanentUserIdInFirestore,
  onAuthStateChanged,
  FirebaseUser
} from './firebase';
import { VideoDiscoveryWatch } from './components/VideoDiscoveryWatch';
import { MessagingAndPrivacyView } from './components/MessagingAndPrivacyView';
import { GlobalFriendsView } from './components/GlobalFriendsView';
import { OrioAiHelpCenter } from './components/OrioAiHelpCenter';
import { HomepageShowcaseSection } from './components/HomepageShowcaseSection';
import { BrandMark } from './components/BrandMark';
import { COUNTRY_CATALOG, getCountryFlag, getCountryLanguageInfo } from './utils/countryFlags';
import { CountryFlag } from './components/CountryFlag';
import { ReferenceLoginScreen, ReferenceLoginStartPayload } from './components/ReferenceLoginScreen';
import { AdminPromoManager } from './components/AdminPromoManager';
import { PostCallRatingModal } from './components/PostCallRatingModal';
import { SecurityAndPrivacyView } from './components/SecurityAndPrivacyView';
import { InstagramVideoCallingModal, CallSessionInfo } from './components/InstagramVideoCallingModal';
import { MultiplayerLiveLounge } from './components/MultiplayerLiveLounge';
import { GoogleCookiesNotification } from './components/GoogleCookiesNotification';
import { GoogleAccountSelectorModal, GoogleAuthPayload } from './components/GoogleAccountSelectorModal';
import { SocialBarAdLoader } from './components/SocialBarAdLoader';
import { CallRingtoneSettings } from './components/CallRingtoneSettings';
import { BrandLogoSettings } from './components/BrandLogoSettings';
import { InCallMusicPlayer } from './components/InCallMusicPlayer';
import { LiveActivityCounter } from './components/LiveActivityCounter';
import { AdAuditInspectorDrawer } from './components/AdAuditInspectorDrawer';
import {
  attachPassiveAdAuditListeners,
  getAdAuditSnapshot,
  isAdDebugQueryEnabled,
  recordAdRuntimeEvent,
} from './utils/adAudit';
import { tryRequestAppFullscreen } from './utils/fullscreen';
import {
  OrioUiAction,
  isExplicitClosePageCommand,
  attemptExplicitPageCloseSafely,
} from './utils/orioAiActions';

const CALL_PAGE_LOCK_KEY = 'oriolivecall_call_page_open';
const CALL_PAGE_MODE_KEY = 'oriolivecall_call_page_mode';
const CALL_VIDEO_FS_KEY = 'oriolivecall_video_stage_fullscreen';
const CALL_PAGE_HASH = '#video-connect';
const PRIVACY_PAGE_PATH = '/privacy';
const PRIVACY_PAGE_HASH = '#privacy';
const GOOGLE_LOGIN_COMPLETED_KEY = 'oriolivecall_google_logged_in';
import {
  isNotificationSoundMuted,
  setNotificationSoundMuted,
  unlockAudioEngine,
  playCookieAcceptSound,
  playCookieDeclineSound,
  playMessageReceivedSound,
  playMatchFoundSound,
  playCallConnectedSound,
  playCallEndedSound,
  playNotificationSound,
  playIncomingCallRingtone,
  startIncomingCall,
  stopIncomingCallRingtone,
  stopAllCallSounds,
  setSavedCustomRingtone,
  setSavedFriendRingtone,
} from './utils/soundEffects';
import {
  consumePendingCallTuneGate,
  saveCallRingtone15s,
  getCallRingtoneById,
  setActiveRingtoneId,
  STRICT_RINGTONE_SECONDS,
} from './utils/audioLibraryIdb';
import {
  SubscriptionItem,
  VideoFeedItem,
  ModerationReportItem,
  UserPrivacySettings,
  PromotionsConfig,
  CallFeedbackSession,
  CallRatingSummary,
  AgeVerificationPublicStatus,
  GlobalFriendProfile,
  ProposedMatchInfo
} from './types/orio';

type Language = 'en' | 'bn';

interface UserProfile {
  userId: string;
  profileId?: string;
  uid?: string;
  name: string;
  email: string;
  gender: 'girls' | 'boys' | 'other';
  country: string;
  birthDate: string;
  age: number;
  verified: boolean;
  avatar?: string;
  bio?: string;
  creatorBadge?: boolean;
  subscribersCount?: number;
  earnings?: number;
}

interface CreatorProfile {
  id: string;
  profileId?: string;
  name: string;
  username: string;
  country: string;
  gender: string;
  avatar: string;
  bio: string;
  creatorBadge: boolean;
  online: boolean;
  subscribersCount: number;
  monthlyPrice: number;
  yearlyPrice: number;
  livestreamUrl?: string;
  isSubscribed?: boolean;
}

interface MatchPreferences {
  targetGender: 'girls' | 'boys' | 'any';
  targetCountry: string;
}

export type CanonicalUserGender = 'male' | 'female' | 'other' | 'unspecified';
export type CanonicalTargetGender = 'any' | 'female' | 'male' | 'other';

export const toCanonicalUserGender = (val: unknown): CanonicalUserGender => {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'female' || s === 'girls' || s === 'girl' || s === 'woman') return 'female';
  if (s === 'male' || s === 'boys' || s === 'boy' || s === 'man') return 'male';
  if (s === 'other' || s === 'nonbinary') return 'other';
  return 'unspecified';
};

export const toCanonicalTargetGender = (val: unknown): CanonicalTargetGender => {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'female' || s === 'girls' || s === 'girl' || s === 'woman') return 'female';
  if (s === 'male' || s === 'boys' || s === 'boy' || s === 'man') return 'male';
  if (s === 'other' || s === 'nonbinary') return 'other';
  return 'any';
};

interface Transaction {
  txId: string;
  type: 'deposit' | 'send' | 'receive' | 'withdraw' | 'refund' | 'gift' | 'subscription';
  amount: number;
  currency: string;
  counterparty?: string;
  status: 'completed' | 'pending' | 'disputed' | 'refunded';
  timestamp: string;
  description: string;
}

interface WalletData {
  userId: string;
  balance: number;
  currency: string;
  transactions: Transaction[];
}

interface MessageItem {
  id: string;
  senderId: string;
  recipientId: string;
  text: string;
  image?: string;
  video?: string;
  timestamp: string;
  read: boolean;
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
  reactions?: Record<string, string[]>;
  forwarded?: boolean;
  textStyle?: 'normal' | 'bold' | 'italic' | 'mono';
  callLog?: {
    callId: string;
    callType: 'video' | 'audio';
    status: 'answered' | 'missed' | 'declined' | 'cancelled' | 'offline' | 'busy' | 'ended';
    durationSec?: number;
    callerName?: string;
  };
}

interface ShortVideoItem {
  id: string;
  creatorName: string;
  creatorAvatar: string;
  videoUrl: string;
  thumbnailUrl: string;
  description: string;
  hashtags: string[];
  likes: number;
  commentsCount: number;
  shares: number;
  isFollowing?: boolean;
  comments: Array<{ user: string; text: string; time: string }>;
}

interface AiTalkMessage {
  role: 'user' | 'ai';
  text: string;
  timestamp: string;
}

type ArFilter = 'none' | 'neon' | 'vintage' | 'cosmic' | 'rainbow' | 'matrix' | 'sunset';
type VideoQuality = 'HD' | '4K' | 'SD';
type SignalLevel = 0 | 1 | 2 | 3 | 4;
type StabilityStatus = 'excellent' | 'good' | 'fair' | 'poor' | 'reconnecting' | 'offline';

interface CallNetworkStats {
  signalBars: SignalLevel;
  status: StabilityStatus;
  rttMs: number | null;
  packetLossPct: number | null;
  bitrateKbps: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  qualityTier: VideoQuality | 'Pending' | 'OFF';
  iceState: string;
  networkType: string;
  downlinkMbps: number | null;
}

function float32ToBase64Pcm16(float32Array: Float32Array): string {
  const int16 = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768.0;
  }
  return float32;
}

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [isInitializing, setIsInitializing] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: 'info' | 'success' | 'error' } | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Firebase Auth & Firestore Status
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseOnline, setFirebaseOnline] = useState<boolean | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Google Cookie Consent & 18+ Tick Mark State
  const [cookieConsentOpen, setCookieConsentOpen] = useState(() => {
    return !localStorage.getItem('oriolivecall_cookie_consent');
  });
  const [cookieConsentStatus, setCookieConsentStatus] = useState<'accepted' | 'rejected' | null>(() => {
    const saved = localStorage.getItem('oriolivecall_cookie_consent');
    return saved === 'accepted' || saved === 'rejected' ? saved : null;
  });
  const [cookie18Checked, setCookie18Checked] = useState(() => {
    return localStorage.getItem('oriolivecall_age18_confirmed') === 'true';
  });
  const [guidelinesAgreed, setGuidelinesAgreed] = useState(() => {
    return localStorage.getItem('oriolivecall_guidelines_agreed') === 'true';
  });
  const [google18Checked, setGoogle18Checked] = useState(() => {
    return localStorage.getItem('oriolivecall_age18_confirmed') === 'true';
  });
  const [showReferenceLoginModal, setShowReferenceLoginModal] = useState(false);
  const [showGoogleAccountModal, setShowGoogleAccountModal] = useState(false);
  const [showAutoGooglePrompt, setShowAutoGooglePrompt] = useState(false);
  const skippingUntilRef = useRef<number>(0);
  const freeVideoSkipCountRef = useRef<number>(0);
  const [socialBarAdUnlocked, setSocialBarAdUnlocked] = useState(false);
  const [freeVideoAdTriggerCount, setFreeVideoAdTriggerCount] = useState(0);
  const [enterPulseId, setEnterPulseId] = useState(0);
  const [enterBtnPressed, setEnterBtnPressed] = useState(false);
  const enterAnimTimerRef = useRef<number | null>(null);

  const triggerEnterClickAnimation = useCallback(() => {
    setEnterPulseId((id) => id + 1);
    setEnterBtnPressed(true);
    if (enterAnimTimerRef.current !== null) {
      window.clearTimeout(enterAnimTimerRef.current);
    }
    enterAnimTimerRef.current = window.setTimeout(() => {
      setEnterBtnPressed(false);
      enterAnimTimerRef.current = null;
    }, 360);
  }, []);

  useEffect(() => {
    return () => {
      if (enterAnimTimerRef.current !== null) {
        window.clearTimeout(enterAnimTimerRef.current);
      }
    };
  }, []);

  // Browser Notifications & Global Sound Effects State
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isNotificationSoundMuted());
  const toggleSoundMuted = () => {
    const next = !soundMuted;
    setSoundMuted(next);
    setNotificationSoundMuted(next);
    if (!next) {
      unlockAudioEngine();
      playNotificationSound();
      showToast('Sound effects ON / সাউন্ড চালু করা হয়েছে', 'success');
    } else {
      showToast('Sound effects muted / সাউন্ড মিউট করা হয়েছে', 'info');
    }
  };
  useEffect(() => {
    const onPrefChange = (e: Event) => {
      const detail = (e as CustomEvent<{ muted?: boolean }>).detail;
      if (typeof detail?.muted === 'boolean') setSoundMuted(detail.muted);
    };
    const onFirstGesture = () => unlockAudioEngine();
    window.addEventListener('oriolivecall-sound-pref', onPrefChange);
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });
    return () => {
      window.removeEventListener('oriolivecall-sound-pref', onPrefChange);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);
  const [appNotifications] = useState<Array<{ id: string; title: string; time: string; read: boolean }>>([
    { id: 'notif-1', title: 'Welcome to OrioLiveCall! Complete your profile to get started.', time: 'Just now', read: false },
    { id: 'notif-2', title: 'Sophia Vance started a live stream in Tokyo.', time: '5m ago', read: false }
  ]);

  // Initialize user & auth state from localStorage for persistence (direct open access, no forced signup)
  const [authStep, setAuthStep] = useState<'welcome' | 'signin' | 'signup' | 'age-verify' | 'profile-setup' | 'authenticated'>(() => {
    const savedAuth = localStorage.getItem('oriolivecall_auth');
    return (savedAuth as any) || 'authenticated';
  });

  const [user, setUser] = useState<UserProfile>(() => {
    let savedBackupId: { userId?: string; profileId?: string } = {};
    try {
      const rawBackup = localStorage.getItem('oriolivecall_permanent_id');
      if (rawBackup) savedBackupId = JSON.parse(rawBackup);
    } catch {}
    const savedGenderRaw = localStorage.getItem('orio_user_gender') || sessionStorage.getItem('orio_user_gender');
    const defaultGender: 'girls' | 'boys' | 'other' =
      savedGenderRaw === 'male' ? 'boys' : savedGenderRaw === 'female' ? 'girls' : (savedGenderRaw === 'other' ? 'other' : 'girls');
    const savedUser = localStorage.getItem('oriolivecall_user');
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        return {
          ...parsed,
          gender: parsed.gender || defaultGender,
          userId: parsed.userId || savedBackupId.userId || `ORIO-ID-${Math.floor(100000 + Math.random() * 900000)}`,
          profileId: parsed.profileId || savedBackupId.profileId,
        };
      } catch { /* fallback */ }
    }
    const freshId = savedBackupId.userId || `ORIO-ID-${Math.floor(100000 + Math.random() * 900000)}`;
    try {
      localStorage.setItem('oriolivecall_permanent_id', JSON.stringify({ userId: freshId, profileId: savedBackupId.profileId }));
    } catch {}
    return {
      userId: freshId,
      profileId: savedBackupId.profileId,
      name: 'Global Verified User',
      email: 'user@oriolivecall.com',
      gender: defaultGender,
      country: 'Bangladesh',
      birthDate: '2000-01-15',
      age: 26,
      verified: true,
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      bio: 'Exploring the world through OrioLiveCall live video chat! 🌍✨',
      creatorBadge: true,
      subscribersCount: 1420,
      earnings: 1850.00
    };
  });

  const [birthDateInput, setBirthDateInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passInput, setPassInput] = useState('');

  // Splash loading timeout + Firestore connection check + Auto Google Sign-In prompt ONLY for users who have never logged in with Google
  useEffect(() => {
    testFirestoreConnection().then(setFirebaseOnline);
    const hasLoggedInWithGoogle = () => {
      try {
        if (localStorage.getItem(GOOGLE_LOGIN_COMPLETED_KEY) === 'true') return true;
        if (auth.currentUser) return true;
        const savedUserRaw = localStorage.getItem('oriolivecall_user');
        if (savedUserRaw) {
          const parsed = JSON.parse(savedUserRaw) as Partial<UserProfile>;
          if (parsed?.uid && parsed?.email) {
            localStorage.setItem(GOOGLE_LOGIN_COMPLETED_KEY, 'true');
            return true;
          }
        }
      } catch {}
      return false;
    };

    const timer = setTimeout(() => {
      setIsInitializing(false);
      if (hasLoggedInWithGoogle()) {
        setShowAutoGooglePrompt(false);
        return;
      }
      try {
        const isCallPage =
          window.location.hash === CALL_PAGE_HASH ||
          localStorage.getItem(CALL_PAGE_LOCK_KEY) === '1';
        if (isCallPage) return;
        if (!sessionStorage.getItem('oriolivecall_visit_google_prompted')) {
          sessionStorage.setItem('oriolivecall_visit_google_prompted', 'true');
          setShowAutoGooglePrompt(true);
        }
      } catch {
        setShowAutoGooglePrompt(true);
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  // Listen to Firebase Auth state changes (preserving permanent User ID across login/logout/refresh)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          localStorage.setItem(GOOGLE_LOGIN_COMPLETED_KEY, 'true');
          localStorage.setItem('oriolivecall_auth', 'authenticated');
        } catch {}
        setShowAutoGooglePrompt(false);
        const loaded = await loadUserFromFirestore(fbUser.uid).catch(() => null);
        const generatedId = loaded?.user?.userId || (user.userId.startsWith('ORIO-ID-') ? user.userId : `ORIO-ID-${fbUser.uid.slice(0, 8).toUpperCase()}`);
        const existingProfileId = loaded?.user?.profileId || loaded?.profile?.profileId || user.profileId;
        const mergedProfile: UserProfile = {
          userId: generatedId,
          profileId: existingProfileId,
          uid: fbUser.uid,
          name: loaded?.profile?.name || fbUser.displayName || user.name || 'Google Verified User',
          email: fbUser.email || user.email,
          gender: loaded?.profile?.gender || user.gender || 'girls',
          country: loaded?.profile?.country || user.country || 'Bangladesh',
          birthDate: loaded?.user?.birthDate || user.birthDate || '2000-01-15',
          age: loaded?.user?.age || user.age || 26,
          verified: loaded?.user?.verified ?? false,
          avatar: loaded?.profile?.avatar || fbUser.photoURL || user.avatar,
          bio: loaded?.profile?.bio || user.bio || 'OrioLiveCall Global Member 🌟',
          creatorBadge: loaded?.profile?.creatorBadge ?? user.creatorBadge ?? true,
          subscribersCount: loaded?.profile?.subscribersCount ?? user.subscribersCount ?? 340,
          earnings: user.earnings ?? 1850.00,
        };
        const fsPermanentId = await ensurePermanentUserIdInFirestore(fbUser, mergedProfile).catch(() => null);
        if (fsPermanentId && !mergedProfile.profileId) {
          mergedProfile.profileId = fsPermanentId;
        }
        setUser(mergedProfile);
        setAuthStep('authenticated');
        registerAndSyncProfileId(mergedProfile, fbUser);
        syncUserToFirestore(fbUser, mergedProfile).catch((err) => {
          console.warn('Firestore background sync:', err);
        });
      }
    });
    return () => unsubscribe();
  }, []);

  // Preferences
  const [preferences, setPreferences] = useState<MatchPreferences>(() => {
    const savedTarget = localStorage.getItem('orio_target_gender') || sessionStorage.getItem('orio_target_gender');
    const targetGender: 'girls' | 'boys' | 'any' =
      savedTarget === 'female' ? 'girls' : savedTarget === 'male' ? 'boys' : 'any';
    return {
      targetGender,
      targetCountry: 'all'
    };
  });

  // Navigation tab state supporting all menu items including Global Friends, Home Preview & Payment Methods Center
  type OrioTabId =
    | 'home' | 'chat' | 'friends' | 'videos' | 'community' | 'messages' | 'shorts' | 'creators'
    | 'profile' | 'creator-dashboard' | 'wallet' | 'send-money' | 'receive-money' | 'history' | 'gifts'
    | 'subscriptions' | 'payment-methods' | 'notifications' | 'settings' | 'help' | 'privacy-policy'
    | 'terms' | 'guidelines' | 'admin';

  const [activeTab, setActiveTabRaw] = useState<OrioTabId>(() => {
    try {
      if (typeof window !== 'undefined' && window.location.hash === CALL_PAGE_HASH) {
        return 'chat';
      }
      if (localStorage.getItem(CALL_PAGE_LOCK_KEY) === '1') {
        return 'chat';
      }
      if (
        typeof window !== 'undefined' &&
        (window.location.pathname === PRIVACY_PAGE_PATH || window.location.hash === PRIVACY_PAGE_HASH)
      ) {
        return 'privacy-policy';
      }
      const saved = sessionStorage.getItem('oriolivecall_session_state_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { activeTab?: string };
        if (parsed?.activeTab && parsed.activeTab !== 'live') {
          return parsed.activeTab as OrioTabId;
        }
      }
    } catch {}
    return 'home';
  });
  const [navOpen, setNavOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof document === 'undefined') return;
    const syncHeaderHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--orio-header-h', `${h}px`);
    };
    syncHeaderHeight();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncHeaderHeight);
      ro.observe(el);
    }
    window.addEventListener('resize', syncHeaderHeight);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncHeaderHeight);
    };
  }, []);
  const [adDebugOpen, setAdDebugOpen] = useState<boolean>(() => isAdDebugQueryEnabled());

  useEffect(() => {
    attachPassiveAdAuditListeners();
    if (typeof window === 'undefined') return;
    (window as unknown as { __orioAdAudit?: (open?: boolean) => ReturnType<typeof getAdAuditSnapshot> }).__orioAdAudit = (
      open?: boolean
    ) => {
      if (typeof open === 'boolean') {
        setAdDebugOpen(open);
      } else {
        setAdDebugOpen((prev) => !prev);
      }
      return getAdAuditSnapshot();
    };
    return () => {
      try {
        delete (window as unknown as { __orioAdAudit?: unknown }).__orioAdAudit;
      } catch {}
    };
  }, []);
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('orio_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', themeMode === 'dark');
    }
    try {
      localStorage.setItem('orio_theme', themeMode);
    } catch {}
  }, [themeMode]);
  const tabHistoryRef = useRef<OrioTabId[]>([]);
  const skipHistoryPushRef = useRef(false);

  const setActiveTab = useCallback((nextOrUpdater: OrioTabId | ((prev: OrioTabId) => OrioTabId)) => {
    setActiveTabRaw((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      if (next !== prev) {
        const basePath =
          typeof window !== 'undefined'
            ? window.location.pathname === PRIVACY_PAGE_PATH
              ? '/'
              : window.location.pathname
            : '/';
        try {
          if (next === 'chat') {
            localStorage.setItem(CALL_PAGE_LOCK_KEY, '1');
          } else {
            localStorage.removeItem(CALL_PAGE_LOCK_KEY);
            localStorage.removeItem(CALL_VIDEO_FS_KEY);
            if (typeof window !== 'undefined' && window.location.hash === CALL_PAGE_HASH) {
              window.history.replaceState(
                { orioTab: next },
                '',
                next === 'privacy-policy'
                  ? `${basePath}${window.location.search}${PRIVACY_PAGE_HASH}`
                  : `${basePath}${window.location.search}`
              );
            }
          }
        } catch {}
        if (!skipHistoryPushRef.current) {
          tabHistoryRef.current.push(prev);
          if (tabHistoryRef.current.length > 30) tabHistoryRef.current.shift();
          try {
            const targetUrl =
              next === 'chat'
                ? CALL_PAGE_HASH
                : next === 'privacy-policy'
                  ? `${basePath}${window.location.search}${PRIVACY_PAGE_HASH}`
                  : `${basePath}${window.location.search}`;
            window.history.pushState(
              { orioTab: next, liveCallLocked: next === 'chat' },
              '',
              targetUrl
            );
          } catch {}
        }
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
      return next;
    });
  }, []);

  // Easy Profile ID & Directory Search State
  const [profileSearchQuery, setProfileSearchQuery] = useState('');
  const [profileDirectoryResults, setProfileDirectoryResults] = useState<CreatorProfile[]>([]);
  const [copiedProfileId, setCopiedProfileId] = useState(false);

  // Wallet State
  const [wallet, setWallet] = useState<WalletData | null>({
    userId: user.userId,
    balance: 1850.00,
    currency: 'USD',
    transactions: [
      { txId: 'ORIO-TX-100492', type: 'deposit', amount: 250.00, currency: 'USD', status: 'completed', timestamp: new Date().toISOString(), description: 'Welcome Global Wallet Credit' },
      { txId: 'ORIO-TX-100581', type: 'gift', amount: 150.00, currency: 'USD', counterparty: 'Sophia Vance', status: 'completed', timestamp: new Date().toISOString(), description: 'Received Diamond Crown Gift 👑' }
    ]
  });
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendDesc, setSendDesc] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState('bKash / Mobile Banking');
  const [disputeReason, setDisputeReason] = useState('');
  const [selectedTxForDispute, setSelectedTxForDispute] = useState<string | null>(null);

  // Give Gift Modal State
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [giftTargetName, setGiftTargetName] = useState('');
  const [selectedGiftType, setSelectedGiftType] = useState<{ name: string; price: number; icon: string }>({ name: 'Diamond Crown 👑', price: 50, icon: '👑' });
  const [giftAnimationActive, setGiftAnimationActive] = useState(false);

  // Paid Private Messaging & Subscriptions State
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [subTargetCreator, setSubTargetCreator] = useState<CreatorProfile | null>(null);
  const [subPlanType, setSubPlanType] = useState<'monthly' | 'yearly'>('monthly');

  // Creators Directory State
  const [creators, setCreators] = useState<CreatorProfile[]>([
    {
      id: 'creator-1',
      profileId: 'ORI-100001',
      name: 'Sophia Vance',
      username: '@sophia_tokyo',
      country: 'Japan',
      gender: 'Female',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      bio: 'Tokyo nightlife vlogger, live music streaming & 1-on-1 chats! 🌃✨',
      creatorBadge: true,
      online: false,
      subscribersCount: 8400,
      monthlyPrice: 19.99,
      yearlyPrice: 149.99,
      livestreamUrl: 'https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-lights-playing-with-her-hair-41584-large.mp4',
      isSubscribed: false
    },
    {
      id: 'creator-2',
      profileId: 'ORI-100002',
      name: 'Anika Rahman',
      username: '@anika_dhaka',
      country: 'Bangladesh',
      gender: 'Female',
      avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150',
      bio: 'Bhangra dance, cultural Q&A and daily live shows from Dhaka! 🇧🇩❤️',
      creatorBadge: true,
      online: false,
      subscribersCount: 12500,
      monthlyPrice: 14.99,
      yearlyPrice: 119.99,
      livestreamUrl: 'https://assets.mixkit.co/videos/preview/mixkit-musician-playing-on-stage-with-colorful-lights-41982-large.mp4',
      isSubscribed: true
    },
    {
      id: 'creator-3',
      profileId: 'ORI-100003',
      name: 'Jessica Miller',
      username: '@jessica_nyc',
      country: 'United States',
      gender: 'Female',
      avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150',
      bio: 'New York fashion & live lifestyle streams. Join my private chat! 🗽',
      creatorBadge: true,
      online: false,
      subscribersCount: 6200,
      monthlyPrice: 24.99,
      yearlyPrice: 199.99,
      livestreamUrl: '',
      isSubscribed: false
    }
  ]);
  const [selectedProfileForModal, setSelectedProfileForModal] = useState<CreatorProfile | null>(null);

  // Subscriptions, Follows, Privacy, Presence, Adult Verification & Global Friends State
  const [follows, setFollows] = useState<string[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [followerCounts, setFollowerCounts] = useState<Record<string, number>>({});
  const [subscriberCounts, setSubscriberCounts] = useState<Record<string, number>>({});
  const [recentCreatorUploads, setRecentCreatorUploads] = useState<VideoFeedItem[]>([]);
  const [messageRequests, setMessageRequests] = useState<MessageItem[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [msgPrivacy, setMsgPrivacy] = useState<UserPrivacySettings>({
    messagingPrivacy: 'everyone',
    allowUnsolicitedRequests: true,
    blockedUsers: [],
    showOnlineStatus: true,
    showInGlobalFriends: true,
    allowFriendRequests: true,
  });
  const [myFriendsList, setMyFriendsList] = useState<GlobalFriendProfile[]>([]);
  const [selectedDmPeer, setSelectedDmPeer] = useState<string | null>(null);
  const [ageVerifyStatus, setAgeVerifyStatus] = useState<AgeVerificationPublicStatus | null>({
    userId: 'current-user',
    status: 'verified',
    verified: true,
    isAdult: true,
    method: 'Direct Free Access',
    verifiedAt: new Date().toISOString(),
    thirdPartyKycConfigured: false,
  });
  const [showInstagramCamera, setShowInstagramCamera] = useState(false);
  const [activeInstagramCall, setActiveInstagramCall] = useState<CallSessionInfo | null>(null);
  const [callPageMode, setCallPageMode] = useState<'free_connect' | 'private_friend'>(() => {
    try {
      const savedMode = localStorage.getItem(CALL_PAGE_MODE_KEY);
      if (savedMode === 'private_friend' || savedMode === 'free_connect') {
        return savedMode;
      }
      const saved = sessionStorage.getItem('oriolivecall_session_state_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { callPageMode?: 'free_connect' | 'private_friend' };
        if (parsed?.callPageMode === 'private_friend' || parsed?.callPageMode === 'free_connect') {
          return parsed.callPageMode;
        }
      }
    } catch {}
    return 'free_connect';
  });
  const [directFriendIdInput, setDirectFriendIdInput] = useState('');

  const startDirectCall = useCallback(
    (
      peerId: string,
      peerName?: string,
      callType: 'video' | 'audio' = 'video',
      peerProfileId?: string,
      peerAvatar?: string
    ) => {
      const cleanId = String(peerId || '').trim();
      if (!cleanId) {
        showToast('Please enter a valid Friend Profile ID or username.', 'error');
        return;
      }
      // Unlock Web Audio & shared HTMLAudioElement synchronously inside the Call click gesture
      unlockAudioEngine();
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
      const callId = `CALL-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const resolvedProfileId =
        (peerProfileId || '').trim() || (cleanId.toUpperCase().startsWith('ORI-') ? cleanId.toUpperCase() : cleanId);
      setActiveInstagramCall({
        callId,
        partnerId: cleanId,
        partnerName: peerName || cleanId,
        partnerProfileId: resolvedProfileId,
        partnerAvatar: peerAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
        callType,
        isIncoming: false,
      });
      showToast(`Calling ${peerName || cleanId} (${callType.toUpperCase()})...`, 'info');
    },
    []
  );

  const handleLaunchPrivateFriendCall = (
    peerId: string,
    peerName?: string,
    callType: 'video' | 'audio' = 'video',
    peerProfileId?: string,
    peerAvatar?: string
  ) => {
    startDirectCall(peerId, peerName, callType, peerProfileId, peerAvatar);
  };
  const [ageModalOpen, setAgeModalOpen] = useState(false);
  const [verifyDobInput, setVerifyDobInput] = useState('');
  const [verifyDocType, setVerifyDocType] = useState<'passport' | 'national_id' | 'driver_license'>('national_id');
  const [verifyIdLast4, setVerifyIdLast4] = useState('');
  const [verifyCountry, setVerifyCountry] = useState('Bangladesh');
  const [verifyAttestation, setVerifyAttestation] = useState(false);
  const [verifySubmitting, setVerifySubmitting] = useState(false);
  const [showFloatingSecurityWidget, setShowFloatingSecurityWidget] = useState(false);
  const [adminUsers, setAdminUsers] = useState<Array<{
    id: string;
    profileId: string;
    name: string;
    username: string;
    country: string;
    ageStatus: string;
    verified: boolean;
    suspended: boolean;
    suspendedReason: string | null;
  }>>([]);
  const [moderationReports, setModerationReports] = useState<ModerationReportItem[]>([]);
  const [contentPolicy, setContentPolicy] = useState<{
    autoApproveContent: boolean;
    allowSensitiveContent: boolean;
    requireAgeWarning: boolean;
    severeHarmProtection: boolean;
    updatedAt?: string;
  }>({
    autoApproveContent: true,
    allowSensitiveContent: true,
    requireAgeWarning: true,
    severeHarmProtection: true,
  });
  const [savingContentPolicy, setSavingContentPolicy] = useState(false);
  const [reportModalTarget, setReportModalTarget] = useState<{
    targetType: 'video' | 'short' | 'livestream' | 'user' | 'message' | 'global_message' | 'reply' | 'group' | 'group_message';
    targetId: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('Inappropriate or unsafe content');
  const [ageLicenseAgreed, setAgeLicenseAgreed] = useState(false);
  const [shortsSearch, setShortsSearch] = useState('');
  const [shortCommentInput, setShortCommentInput] = useState('');
  const [promotions, setPromotions] = useState<PromotionsConfig>({
    preview: {
      enabled: true,
      headline: 'OrioLiveCall Platform Preview · HD & 4K Live Calling',
      caption: 'Watch how creators connect globally with verified Profile IDs, AI Global Talk, and multi-stream HD calling.',
      mediaUrl: '/assets/aistudio/Global_video_call_platform_features_4219cb14_b0135f23.mp4',
      posterUrl: '/assets/aistudio/preview_livecall_16x9.jpg',
      autoplay: true,
      ctaLabel: 'Launch Live Chat',
      ctaTab: 'chat',
      updatedAt: new Date().toISOString(),
    },
    banner: {
      enabled: false,
      sponsorLabel: '',
      title: '',
      subtitle: '',
      imageUrl: '',
      ctaLabel: 'Start Free Video Call',
      ctaTab: 'chat',
      accentTheme: 'purple',
      updatedAt: new Date().toISOString(),
    },
    carousel: [],
  });

  // Messaging State
  const [messages, setMessages] = useState<MessageItem[]>(() => {
    const fallback: MessageItem[] = [
      { id: 'msg-1', senderId: 'support@oriolivecall.com', recipientId: 'guest-user', text: 'Welcome to OrioLiveCall! Private messaging respects your privacy settings.', timestamp: new Date().toISOString(), read: false }
    ];
    try {
      const raw = localStorage.getItem('oriolivecall_deleted_msg_ids');
      if (raw) {
        const deleted = new Set<string>(JSON.parse(raw).map((x: unknown) => String(x)));
        return fallback.filter((m) => !deleted.has(m.id));
      }
    } catch {}
    return fallback;
  });

  // Hot Shorts State
  const [shorts, setShorts] = useState<ShortVideoItem[]>([]);
  const [currentShortIdx, setCurrentShortIdx] = useState(0);

  // Video chat & WebRTC advanced state
  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsBrowserOnline(true);
    const handleOffline = () => setIsBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);
  const [chatState, setChatState] = useState<
    'idle' | 'searching' | 'confirming' | 'connected' | 'reconnecting' | 'disconnected' | 'ai-talking'
  >('idle');
  const [proposedMatch, setProposedMatch] = useState<ProposedMatchInfo | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [partnerInfo, setPartnerInfo] = useState<{
    socketId: string;
    userId?: string;
    profileId?: string;
    name: string;
    country: string;
    gender: string;
  } | null>(null);
  const [webrtcConfig, setWebrtcConfig] = useState<{
    iceServers: RTCIceServer[];
    stunConfigured: boolean;
    turnConfigured: boolean;
  }>({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    stunConfigured: true,
    turnConfigured: false,
  });
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [videoQuality, setVideoQuality] = useState<VideoQuality>('HD');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [icebreakers, setIcebreakers] = useState<Array<{ english: string; bengali: string }>>([]);
  const [loadingIcebreakers, setLoadingIcebreakers] = useState(false);

  // Hardware devices & Call Settings & Fullscreen
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>([]);
  const [availableMics, setAvailableMics] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [showCallSettings, setShowCallSettings] = useState(false);
  const [showCallMusicDrawer, setShowCallMusicDrawer] = useState(false);
  const [callMusicStopSignal, setCallMusicStopSignal] = useState(0);
  const [callMusicPlaying, setCallMusicPlaying] = useState(false);
  const [callMusicHasTrack, setCallMusicHasTrack] = useState(false);

  // Global atomic post-ad handoff for pendingCallTuneGate (recovers across tab reload, focus, Messaging, or any route)
  useEffect(() => {
    const processPendingCallTuneGate = async () => {
      if (document.visibilityState === 'hidden') return;
      // Wait briefly so mounted CallRingtoneSettings / FriendRingtonePickerDrawer can commit in-memory WAV Blob first
      const gate = await new Promise<ReturnType<typeof consumePendingCallTuneGate>>((resolve) => {
        window.setTimeout(() => resolve(consumePendingCallTuneGate()), 280);
      });
      if (!gate) return;

      const existing = await getCallRingtoneById(gate.trackId);
      const startSec = typeof gate.startSec === 'number' ? Math.max(0, gate.startSec) : 0;
      const durSec = Math.min(
        STRICT_RINGTONE_SECONDS,
        Math.max(0.5, typeof gate.durationSec === 'number' ? gate.durationSec : STRICT_RINGTONE_SECONDS)
      );
      const endSec =
        typeof gate.endSec === 'number' && gate.endSec > startSec
          ? Math.min(startSec + STRICT_RINGTONE_SECONDS, gate.endSec)
          : startSec + durSec;

      if (!existing && gate.previewUrl) {
        const verified = await saveCallRingtone15s({
          id: gate.trackId,
          name: gate.title,
          sourceTitle: gate.artist || gate.title,
          sourceType: gate.sourceType,
          startSec,
          endSec,
          durationSec: durSec,
          maxDurationSec: 15,
          streamUrl: gate.previewUrl,
          createdAt: Date.now(),
        });
        if (!verified) {
          showToast('Could not finish saving pending Call Tune. Please try again.', 'error');
          return;
        }
      }

      if (existing || gate.previewUrl) {
        await setActiveRingtoneId(gate.trackId);
        if (gate.targetUserId && gate.previewUrl) {
          setSavedFriendRingtone(gate.targetUserId, {
            url: gate.previewUrl,
            title: gate.title,
            artist: gate.artist || '15s Call Tune',
            clipStart: startSec,
            clipEnd: endSec,
          });
        } else if (gate.previewUrl) {
          setSavedCustomRingtone(
            gate.title,
            gate.previewUrl,
            existing?.blob ? undefined : { startSec, endSec },
            gate.trackId
          );
        }
        window.dispatchEvent(new CustomEvent('orio-call-ringtones-changed'));
        showToast(
          lang === 'bn'
            ? `কল টিউন সেভ ও সক্রিয় হয়েছে: ${gate.title}`
            : `Call Tune saved & activated: ${gate.title}`,
          'success'
        );
      }
    };

    void processPendingCallTuneGate();
    const onFocusOrVis = () => {
      if (document.visibilityState !== 'hidden') {
        void processPendingCallTuneGate();
      }
    };
    window.addEventListener('focus', onFocusOrVis);
    document.addEventListener('visibilitychange', onFocusOrVis);
    return () => {
      window.removeEventListener('focus', onFocusOrVis);
      document.removeEventListener('visibilitychange', onFocusOrVis);
    };
  }, [lang]);

  // Per-Entry Reward Ad Gate for Free Video Connect ('chat')
  const [videoGateUnlockedVisit, setVideoGateUnlockedVisit] = useState(false);
  const [showRewardAdModal, setShowRewardAdModal] = useState(false);

  const handleOpenFreeVideoConnect = useCallback(() => {
    // If not unlocked for this visit, prompt reward ad gate
    if (!videoGateUnlockedVisit) {
      setShowRewardAdModal(true);
    } else {
      setActiveTab('chat');
    }
  }, [videoGateUnlockedVisit, setActiveTab]);

  const handleWatchRewardAdAndEnter = useCallback(() => {
    const smartLinkUrl = 'https://asiafilm.org/4/3563f59438415f09872717b4f2677d02';
    try {
      const newWin = window.open(smartLinkUrl, '_blank', 'noopener,noreferrer');
      if (!newWin) {
        // Fallback if popup blocked
        window.location.href = smartLinkUrl;
      }
    } catch {
      try {
        window.location.href = smartLinkUrl;
      } catch {}
    }
    setVideoGateUnlockedVisit(true);
    setShowRewardAdModal(false);
    setActiveTab('chat');
    showToast('Reward ad unlocked! Entering Free Video Connect.', 'success');
  }, [setActiveTab, showToast]);

  const handleExitFreeVideoConnect = useCallback(() => {
    setVideoGateUnlockedVisit(false);
    setShowRewardAdModal(false);
    setActiveTab('home');
  }, [setActiveTab]);
  const handleCallMusicPlaybackChange = useCallback(
    (state: { isPlaying: boolean; hasTrack: boolean; title?: string }) => {
      setCallMusicPlaying(state.isPlaying);
      setCallMusicHasTrack(state.hasTrack);
    },
    []
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem(CALL_PAGE_LOCK_KEY) === '1' &&
        localStorage.getItem(CALL_VIDEO_FS_KEY) === '1'
      );
    } catch {
      return false;
    }
  });
  const [showExitCallConfirm, setShowExitCallConfirm] = useState(false);
  const wantsVideoFullscreenRef = useRef<boolean>(isFullscreen);
  const lastAdReturnAtRef = useRef<number>(0);
  const activeTabRef = useRef<OrioTabId>(activeTab);
  const callPageLockedRef = useRef<boolean>(activeTab === 'chat');
  const hasActiveCallRef = useRef<boolean>(false);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [postCallFeedbackSession, setPostCallFeedbackSession] = useState<CallFeedbackSession | null>(null);
  const [submittingCallRating, setSubmittingCallRating] = useState(false);
  const [callRatingSummary, setCallRatingSummary] = useState<CallRatingSummary | null>(null);

  // Advanced Video Effects
  const [activeFilter, setActiveFilter] = useState<ArFilter>('none');
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [lightingEffect, setLightingEffect] = useState<'normal' | 'studio' | 'contour' | 'warm'>('normal');
  const [bgBlur, setBgBlur] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  // AI Global Talking State
  const [aiLiveActive, setAiLiveActive] = useState(false);
  const [aiLiveConnecting, setAiLiveConnecting] = useState(false);
  const [aiTalkMessages, setAiTalkMessages] = useState<AiTalkMessage[]>([]);
  const [aiPromptInput, setAiPromptInput] = useState('');
  const [aiSendingText, setAiSendingText] = useState(false);
  const [aiVoiceName, setAiVoiceName] = useState<'Zephyr' | 'Kore' | 'Puck' | 'Fenrir' | 'Charon'>('Zephyr');
  const [aiPreferredLanguage, setAiPreferredLanguage] = useState<string>('auto');

  // Call Connection Stability & WebRTC Resolution Telemetry
  const [showNetworkDetails, setShowNetworkDetails] = useState(false);
  const [autoAdaptiveQuality, setAutoAdaptiveQuality] = useState(true);
  const [networkStats, setNetworkStats] = useState<CallNetworkStats>({
    signalBars: 4,
    status: 'excellent',
    rttMs: null,
    packetLossPct: null,
    bitrateKbps: null,
    width: null,
    height: null,
    fps: null,
    qualityTier: 'Pending',
    iceState: 'ready',
    networkType: 'online',
    downlinkMbps: null,
  });

  const videoStageRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const activeInstagramCallRef = useRef<CallSessionInfo | null>(null);
  const userIdentityRef = useRef<{
    userId?: string;
    profileId?: string;
    email?: string;
    uid?: string;
  }>({});
  const streamRef = useRef<MediaStream | null>(null);
  const isMicOnRef = useRef(isMicOn);
  const isSpeakerOnRef = useRef(isSpeakerOn);
  const prevBytesRef = useRef<{ bytes: number; timestamp: number } | null>(null);
  const prevPacketsRef = useRef<{ lost: number; received: number } | null>(null);
  const iceRestartAttemptsRef = useRef<number>(0);
  const iceRestartTimerRef = useRef<number | null>(null);
  const lastLowBandwidthRef = useRef<boolean>(false);

  // Active call detector for strict setting lock & safety
  const isCallActive =
    chatState === 'connected' ||
    chatState === 'reconnecting' ||
    chatState === 'confirming' ||
    chatState === 'searching' ||
    Boolean(activeInstagramCall);

  const handleUpdateCanonicalGender = useCallback((newGender: 'girls' | 'boys' | 'other') => {
    if (isCallActive) {
      showToast(
        lang === 'bn'
          ? '🔒 কল চলছে: জেন্ডার পরিবর্তন করা যাবে না। পরিবর্তন করতে বর্তমান কল শেষ করুন।'
          : '🔒 Active call in progress. End current call to change gender settings.',
        'error'
      );
      return;
    }
    const canonical = toCanonicalUserGender(newGender);
    setUser((prev) => {
      const next = { ...prev, gender: newGender };
      try {
        localStorage.setItem('oriolivecall_user', JSON.stringify(next));
      } catch {}
      return next;
    });
    try {
      localStorage.setItem('orio_user_gender', canonical);
      sessionStorage.setItem('orio_user_gender', canonical);
    } catch {}
    showToast(
      lang === 'bn'
        ? `জেন্ডার প্রোফাইল আপডেট হয়েছে: ${newGender === 'boys' ? 'পুরুষ (Male)' : newGender === 'girls' ? 'মহিলা (Female)' : 'অন্যান্য (Other)'}`
        : `Gender profile updated to: ${canonical.toUpperCase()}`,
      'success'
    );
  }, [isCallActive, lang, showToast]);

  const handleUpdateTargetGender = useCallback((newTarget: 'girls' | 'boys' | 'any') => {
    if (isCallActive) {
      showToast(
        lang === 'bn'
          ? '🔒 কল চলছে: পছন্দের পার্টনার ফিল্টার পরিবর্তন করা যাবে না। পরিবর্তন করতে বর্তমান কল শেষ করুন।'
          : '🔒 Active call in progress. End current call to change partner filter.',
        'error'
      );
      return;
    }
    setPreferences((prev) => ({ ...prev, targetGender: newTarget }));
    const canonicalTarget = toCanonicalTargetGender(newTarget);
    try {
      localStorage.setItem('orio_target_gender', canonicalTarget);
      sessionStorage.setItem('orio_target_gender', canonicalTarget);
    } catch {}
  }, [isCallActive, lang, showToast]);

  // Draggable Camera PiP state & refs (persisted in sessionStorage: 'orio_cam_pos')
  const camPipBoxRef = useRef<HTMLDivElement>(null);
  const camPipDragRef = useRef<{
    startX: number;
    startY: number;
    initialPipX: number;
    initialPipY: number;
    hasMoved: boolean;
  } | null>(null);
  const [isDraggingCamPip, setIsDraggingCamPip] = useState(false);
  const [camPipPos, setCamPipPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = sessionStorage.getItem('orio_cam_pos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return { x: parsed.x, y: parsed.y };
        }
      }
    } catch {}
    return null;
  });

  const clampCamPipPosition = useCallback((x: number, y: number): { x: number; y: number } => {
    const stage = videoStageRef.current;
    if (!stage) return { x: Math.max(8, x), y: Math.max(8, y) };
    const rect = stage.getBoundingClientRect();
    const pipW = 120;
    const pipH = 80;
    const pad = 8;
    const bottomPad = 56;
    const maxX = Math.max(pad, rect.width - pipW - pad);
    const maxY = Math.max(pad, rect.height - pipH - bottomPad);
    return {
      x: Math.min(Math.max(pad, x), maxX),
      y: Math.min(Math.max(pad, y), maxY),
    };
  }, []);

  const handleCamPipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const pipEl = camPipBoxRef.current || e.currentTarget;
    try {
      pipEl.setPointerCapture(e.pointerId);
    } catch {}

    const stage = videoStageRef.current;
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    const pipRect = pipEl.getBoundingClientRect();

    const currentX = pipRect.left - stageRect.left;
    const currentY = pipRect.top - stageRect.top;

    camPipDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialPipX: currentX,
      initialPipY: currentY,
      hasMoved: false,
    };
    setIsDraggingCamPip(true);
  };

  const handleCamPipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!camPipDragRef.current) return;
    const dx = e.clientX - camPipDragRef.current.startX;
    const dy = e.clientY - camPipDragRef.current.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      camPipDragRef.current.hasMoved = true;
    }
    const newX = camPipDragRef.current.initialPipX + dx;
    const newY = camPipDragRef.current.initialPipY + dy;
    const clamped = clampCamPipPosition(newX, newY);
    setCamPipPos(clamped);
  };

  const handleCamPipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!camPipDragRef.current) return;
    try {
      (camPipBoxRef.current || e.currentTarget).releasePointerCapture(e.pointerId);
    } catch {}
    setIsDraggingCamPip(false);
    if (camPipDragRef.current.hasMoved && camPipPos) {
      try {
        sessionStorage.setItem('orio_cam_pos', JSON.stringify(camPipPos));
      } catch {}
    }
    camPipDragRef.current = null;
  };

  const cycleCamPipCorner = useCallback(() => {
    const stage = videoStageRef.current;
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    const pipW = 120;
    const pipH = 80;
    const pad = 8;
    const bPad = 56;
    const corners = [
      { name: 'bottom-right', x: Math.max(pad, stageRect.width - pipW - pad), y: Math.max(pad, stageRect.height - pipH - bPad) },
      { name: 'bottom-left', x: pad, y: Math.max(pad, stageRect.height - pipH - bPad) },
      { name: 'top-left', x: pad, y: pad },
      { name: 'top-right', x: Math.max(pad, stageRect.width - pipW - pad), y: pad },
    ];
    const cur = camPipPos || corners[0];
    let closest = 0;
    let minD = Infinity;
    corners.forEach((c, idx) => {
      const d = Math.hypot(c.x - cur.x, c.y - cur.y);
      if (d < minD) {
        minD = d;
        closest = idx;
      }
    });
    const nextCorner = corners[(closest + 1) % corners.length];
    setCamPipPos(nextCorner);
    try {
      sessionStorage.setItem('orio_cam_pos', JSON.stringify(nextCorner));
    } catch {}
  }, [camPipPos]);

  const resetCamPipPosition = useCallback(() => {
    setCamPipPos(null);
    try {
      sessionStorage.removeItem('orio_cam_pos');
    } catch {}
    showToast('Camera PiP snapped back to default position.', 'info');
  }, [showToast]);

  // Live API Audio Refs
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);

  useEffect(() => { streamRef.current = stream; }, [stream]);
  useEffect(() => { isMicOnRef.current = isMicOn; }, [isMicOn]);
  useEffect(() => { isSpeakerOnRef.current = isSpeakerOn; }, [isSpeakerOn]);
  useEffect(() => { activeInstagramCallRef.current = activeInstagramCall; }, [activeInstagramCall]);
  useEffect(() => {
    userIdentityRef.current = {
      userId: user.userId,
      profileId: user.profileId,
      email: firebaseUser?.email || user.email,
      uid: firebaseUser?.uid,
    };
  }, [user.userId, user.profileId, user.email, firebaseUser?.email, firebaseUser?.uid]);

  // Real-time WebRTC connection stability, stats & adaptive resolution monitor (never claims 4K/HD unless measured)
  const evaluateNetworkAndWebRTC = useCallback(async () => {
    const resolveTier = (w: number | null, h: number | null): VideoQuality | 'Pending' | 'OFF' => {
      if (!isCameraOn && chatState !== 'connected' && chatState !== 'reconnecting') return 'OFF';
      if (!w || !h) return 'Pending';
      if (h >= 1800 || w >= 3000) return '4K';
      if (h >= 700 || w >= 1200) return 'HD';
      return 'SD';
    };

    const navConn = (navigator as unknown as {
      connection?: {
        effectiveType?: string;
        rtt?: number;
        downlink?: number;
        addEventListener?: (t: string, cb: () => void) => void;
        removeEventListener?: (t: string, cb: () => void) => void;
      };
    }).connection;

    const isOnline = navigator.onLine;
    const netType = !isOnline ? 'offline' : (navConn?.effectiveType || 'online').toUpperCase();
    const downlink = typeof navConn?.downlink === 'number' ? Number(navConn.downlink.toFixed(1)) : null;
    const navRtt = typeof navConn?.rtt === 'number' && navConn.rtt > 0 ? navConn.rtt : null;

    // Local camera track settings fallback
    const localTrack = streamRef.current?.getVideoTracks()[0];
    const localSettings = localTrack?.readyState === 'live' ? localTrack.getSettings() : null;
    let activeWidth: number | null = isCameraOn && localSettings?.width ? localSettings.width : null;
    let activeHeight: number | null = isCameraOn && localSettings?.height ? localSettings.height : null;
    let activeFps: number | null = isCameraOn && localSettings?.frameRate ? Math.round(localSettings.frameRate) : null;

    // If remote video element already has dimensions during connected call, read them
    if ((chatState === 'connected' || chatState === 'reconnecting') && remoteVideoRef.current?.videoWidth && remoteVideoRef.current?.videoHeight) {
      activeWidth = remoteVideoRef.current.videoWidth;
      activeHeight = remoteVideoRef.current.videoHeight;
    }

    const pc = pcRef.current;
    if (pc && (chatState === 'connected' || chatState === 'reconnecting')) {
      const iceState = pc.iceConnectionState || pc.connectionState || 'new';
      let rttMs: number | null = navRtt;
      let packetLossPct: number | null = null;
      let bitrateKbps: number | null = null;

      try {
        const stats = await pc.getStats();
        let bestPair: any = null;
        let videoInbound: any = null;
        let videoOutbound: any = null;

        stats.forEach((report: any) => {
          if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
            if (!bestPair || report.nominated) bestPair = report;
          }
          if (report.type === 'inbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
            videoInbound = report;
          }
          if (report.type === 'outbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
            videoOutbound = report;
          }
        });

        if (bestPair && typeof bestPair.currentRoundTripTime === 'number') {
          rttMs = Math.round(bestPair.currentRoundTripTime * 1000);
        }

        const rtp = videoInbound || videoOutbound;
        if (rtp) {
          if (typeof rtp.frameWidth === 'number' && rtp.frameWidth > 0) activeWidth = rtp.frameWidth;
          if (typeof rtp.frameHeight === 'number' && rtp.frameHeight > 0) activeHeight = rtp.frameHeight;
          if (typeof rtp.framesPerSecond === 'number' && rtp.framesPerSecond > 0) {
            activeFps = Math.round(rtp.framesPerSecond);
          }

          const totalBytes = typeof rtp.bytesReceived === 'number' ? rtp.bytesReceived : rtp.bytesSent;
          if (typeof totalBytes === 'number' && typeof rtp.timestamp === 'number') {
            if (prevBytesRef.current && rtp.timestamp > prevBytesRef.current.timestamp) {
              const dtSec = (rtp.timestamp - prevBytesRef.current.timestamp) / 1000;
              const dBytes = Math.max(0, totalBytes - prevBytesRef.current.bytes);
              if (dtSec > 0) bitrateKbps = Math.round((dBytes * 8) / dtSec / 1000);
            }
            prevBytesRef.current = { bytes: totalBytes, timestamp: rtp.timestamp };
          }

          if (videoInbound && typeof videoInbound.packetsLost === 'number' && typeof videoInbound.packetsReceived === 'number') {
            const lost = videoInbound.packetsLost;
            const recv = videoInbound.packetsReceived;
            if (prevPacketsRef.current) {
              const dLost = Math.max(0, lost - prevPacketsRef.current.lost);
              const dRecv = Math.max(0, recv - prevPacketsRef.current.received);
              const total = dLost + dRecv;
              if (total > 0) packetLossPct = Number(((dLost / total) * 100).toFixed(1));
            }
            prevPacketsRef.current = { lost, received: recv };
          }
        }
      } catch (err) {
        console.warn('WebRTC getStats read error:', err);
      }

      let signalBars: SignalLevel = 4;
      let status: StabilityStatus = 'excellent';

      if (!isOnline) {
        signalBars = 0;
        status = 'offline';
      } else if (iceState === 'disconnected' || iceState === 'failed') {
        signalBars = 1;
        status = 'reconnecting';
      } else if (iceState === 'checking' || iceState === 'new') {
        signalBars = 2;
        status = 'reconnecting';
      } else {
        const loss = packetLossPct ?? 0;
        const latency = rttMs ?? 60;
        if (latency <= 90 && loss <= 1 && (downlink === null || downlink >= 3)) {
          signalBars = 4;
          status = 'excellent';
        } else if (latency <= 180 && loss <= 3 && (downlink === null || downlink >= 1.5)) {
          signalBars = 3;
          status = 'good';
        } else if (latency <= 350 && loss <= 7) {
          signalBars = 2;
          status = 'fair';
        } else {
          signalBars = 1;
          status = 'poor';
        }
      }

      // Adaptive WebRTC bitrate, framerate & resolution scaling based on live conditions
      if (autoAdaptiveQuality && pc.connectionState === 'connected') {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          try {
            const params = videoSender.getParameters();
            if (params.encodings && params.encodings.length > 0) {
              const targetScale = signalBars <= 1 ? 2 : signalBars === 2 ? 1.5 : 1;
              const targetBitrate = signalBars <= 1 ? 420_000 : signalBars === 2 ? 1_100_000 : (videoQuality === '4K' ? 6_000_000 : 2_500_000);
              const targetFramerate = signalBars <= 1 ? 15 : signalBars === 2 ? 20 : 30;
              if (
                params.encodings[0].scaleResolutionDownBy !== targetScale ||
                params.encodings[0].maxBitrate !== targetBitrate ||
                params.encodings[0].maxFramerate !== targetFramerate
              ) {
                params.encodings[0].scaleResolutionDownBy = targetScale;
                params.encodings[0].maxBitrate = targetBitrate;
                params.encodings[0].maxFramerate = targetFramerate;
                await videoSender.setParameters(params).catch(() => {});
              }
            }
          } catch {
            // Browser may not support all encoding parameters on current codec
          }
        }
        // Prioritize voice audio packets so speech does not freeze during congestion
        const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (audioSender) {
          try {
            const aParams = audioSender.getParameters();
            if (aParams.encodings && aParams.encodings.length > 0) {
              const enc = aParams.encodings[0] as RTCRtpEncodingParameters & {
                priority?: 'very-low' | 'low' | 'medium' | 'high';
                networkPriority?: 'very-low' | 'low' | 'medium' | 'high';
              };
              if (enc.priority !== 'high' || enc.networkPriority !== 'high') {
                enc.priority = 'high';
                enc.networkPriority = 'high';
                await audioSender.setParameters(aParams).catch(() => {});
              }
            }
          } catch {
            // Optional priority hint
          }
        }
      }

      const isLowBw = signalBars <= 1;
      if (lastLowBandwidthRef.current !== isLowBw) {
        lastLowBandwidthRef.current = isLowBw;
        window.dispatchEvent(new CustomEvent('orio-low-bandwidth', { detail: { low: isLowBw } }));
      }

      const nextStats: CallNetworkStats = {
        signalBars,
        status,
        rttMs,
        packetLossPct,
        bitrateKbps,
        width: activeWidth,
        height: activeHeight,
        fps: activeFps,
        qualityTier: resolveTier(activeWidth, activeHeight),
        iceState,
        networkType: netType,
        downlinkMbps: downlink,
      };
      setNetworkStats((prev) =>
        prev.signalBars === nextStats.signalBars &&
        prev.status === nextStats.status &&
        prev.rttMs === nextStats.rttMs &&
        prev.packetLossPct === nextStats.packetLossPct &&
        prev.bitrateKbps === nextStats.bitrateKbps &&
        prev.width === nextStats.width &&
        prev.height === nextStats.height &&
        prev.fps === nextStats.fps &&
        prev.qualityTier === nextStats.qualityTier &&
        prev.iceState === nextStats.iceState &&
        prev.networkType === nextStats.networkType &&
        prev.downlinkMbps === nextStats.downlinkMbps
          ? prev
          : nextStats
      );
      return;
    }

    // Non-peer state (AI Global Talk, Searching, or Pre-Call Camera Preview)
    prevBytesRef.current = null;
    prevPacketsRef.current = null;

    let signalBars: SignalLevel = 4;
    let status: StabilityStatus = 'excellent';

    if (!isOnline) {
      signalBars = 0;
      status = 'offline';
    } else if (socket && !socket.connected) {
      signalBars = 1;
      status = 'reconnecting';
    } else if (navConn?.effectiveType === 'slow-2g' || navConn?.effectiveType === '2g') {
      signalBars = 1;
      status = 'poor';
    } else if (navConn?.effectiveType === '3g' || (navRtt !== null && navRtt > 220)) {
      signalBars = 2;
      status = 'fair';
    } else if ((navRtt !== null && navRtt > 110) || (downlink !== null && downlink < 3)) {
      signalBars = 3;
      status = 'good';
    } else {
      signalBars = 4;
      status = 'excellent';
    }

    const nextIdleStats: CallNetworkStats = {
      signalBars,
      status,
      rttMs: navRtt,
      packetLossPct: null,
      bitrateKbps: null,
      width: activeWidth,
      height: activeHeight,
      fps: activeFps,
      qualityTier: resolveTier(activeWidth, activeHeight),
      iceState: chatState === 'ai-talking' ? (aiLiveActive ? 'live-ai' : aiLiveConnecting ? 'connecting' : 'ready') : (socket?.connected ? 'signaling-ok' : 'connecting'),
      networkType: netType,
      downlinkMbps: downlink,
    };
    const isLowIdle = signalBars <= 1;
    if (lastLowBandwidthRef.current !== isLowIdle) {
      lastLowBandwidthRef.current = isLowIdle;
      window.dispatchEvent(new CustomEvent('orio-low-bandwidth', { detail: { low: isLowIdle } }));
    }
    setNetworkStats((prev) =>
      prev.signalBars === nextIdleStats.signalBars &&
      prev.status === nextIdleStats.status &&
      prev.rttMs === nextIdleStats.rttMs &&
      prev.width === nextIdleStats.width &&
      prev.height === nextIdleStats.height &&
      prev.fps === nextIdleStats.fps &&
      prev.qualityTier === nextIdleStats.qualityTier &&
      prev.iceState === nextIdleStats.iceState &&
      prev.networkType === nextIdleStats.networkType &&
      prev.downlinkMbps === nextIdleStats.downlinkMbps
        ? prev
        : nextIdleStats
    );
  }, [chatState, isCameraOn, videoQuality, autoAdaptiveQuality, socket, aiLiveActive, aiLiveConnecting, stream]);

  const evaluateNetworkRef = useRef(evaluateNetworkAndWebRTC);
  useEffect(() => {
    evaluateNetworkRef.current = evaluateNetworkAndWebRTC;
  }, [evaluateNetworkAndWebRTC]);

  useEffect(() => {
    evaluateNetworkAndWebRTC();
    const intervalMs = chatState === 'connected' || chatState === 'ai-talking' ? 2500 : 3500;
    const timer = setInterval(() => evaluateNetworkRef.current(), intervalMs);

    const handleNetChange = () => evaluateNetworkRef.current();
    window.addEventListener('online', handleNetChange);
    window.addEventListener('offline', handleNetChange);
    const navConn = (navigator as unknown as {
      connection?: {
        addEventListener?: (t: string, cb: () => void) => void;
        removeEventListener?: (t: string, cb: () => void) => void;
      };
    }).connection;
    navConn?.addEventListener?.('change', handleNetChange);

    return () => {
      clearInterval(timer);
      window.removeEventListener('online', handleNetChange);
      window.removeEventListener('offline', handleNetChange);
      navConn?.removeEventListener?.('change', handleNetChange);
    };
  }, [evaluateNetworkAndWebRTC, chatState]);

  // Call duration timer
  useEffect(() => {
    if (chatState !== 'connected' && chatState !== 'ai-talking') {
      setCallDurationSec(0);
      return;
    }
    const interval = setInterval(() => {
      setCallDurationSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [chatState]);

  const formatDuration = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60).toString().padStart(2, '0');
    const secs = (totalSec % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  // Fullscreen listener & toggle (CSS-persistent fullscreen survives ads exiting native fullscreen)
  useEffect(() => {
    const handleFsChange = () => {
      if (document.fullscreenElement) {
        setIsFullscreen(true);
      } else {
        // Record return time so a tap closing an ad overlay never hits Exit accidentally
        lastAdReturnAtRef.current = Date.now();
        // Keep the CSS fullscreen stage active unless the user explicitly exited fullscreen
        if (wantsVideoFullscreenRef.current) {
          setIsFullscreen(true);
        } else {
          setIsFullscreen(false);
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!isFullscreen) {
        wantsVideoFullscreenRef.current = true;
        try {
          localStorage.setItem(CALL_VIDEO_FS_KEY, '1');
        } catch {}
        setIsFullscreen(true);
        if (!document.fullscreenElement && videoStageRef.current?.requestFullscreen) {
          await videoStageRef.current.requestFullscreen().catch(() => {});
        }
      } else {
        wantsVideoFullscreenRef.current = false;
        try {
          localStorage.removeItem(CALL_VIDEO_FS_KEY);
        } catch {}
        setIsFullscreen(false);
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => {});
        }
      }
    } catch {
      // Keep CSS fullscreen working even if browser native fullscreen API is blocked
    }
  };

  // Save user and auth state to localStorage
  useEffect(() => {
    localStorage.setItem('oriolivecall_user', JSON.stringify(user));
    localStorage.setItem('oriolivecall_auth', authStep);
  }, [user, authStep]);

  // Enumerate hardware cameras & mics
  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      const mics = devices.filter((d) => d.kind === 'audioinput');
      setAvailableCameras(cams);
      setAvailableMics(mics);
      if (cams.length > 0 && !selectedCameraId) setSelectedCameraId(cams[0].deviceId);
      if (mics.length > 0 && !selectedMicId) setSelectedMicId(mics[0].deviceId);
    } catch (err) {
      console.warn('Could not enumerate devices:', err);
    }
  }, [selectedCameraId, selectedMicId]);

  // Translations
  const t = {
    en: {
      brand: "OrioLiveCall",
      tagline: "Meet the World. Talk Beyond Borders.",
      navHome: "Home",
      navChat: "Free Video Connect",
      navFriends: "Global Friends",
      navVideos: "Videos & Search",
      navCommunity: "Global Community",
      navMessages: "Live Messaging",
      navShorts: "Hot Shorts",
      navCreators: "Discover Creators",
      navProfile: "My Profile",
      navCreatorDash: "Creator Dashboard",
      navWallet: "Wallet",
      navSend: "Send Money",
      navReceive: "Receive Money",
      navHistory: "Transaction History",
      navGifts: "Gift Shop",
      navSubs: "Subscription Center",
      navPayMethods: "Payment Methods",
      navNotifs: "Notifications",
      navSettings: "Privacy & Settings",
      navHelp: "Help & Support",
      navPrivacy: "Privacy Policy",
      navTerms: "Terms & Conditions",
      navGuidelines: "Community Guidelines",
      navAdmin: "Admin Dashboard",
      navLogout: "Logout",
      startChat: "FREE VIDEO CALL NOW",
      startAiTalk: "Start AI Global Talk",
      selectGender: "Voluntary gender preference:",
      girls: "Girls / নারীরা",
      boys: "Boys / পুরুষরা",
      anyGender: "Any Gender / যেকোনো লিঙ্গ",
      selectCountry: "Country Preference:",
      allCountries: "All Countries (Worldwide)",
      ageCheckTitle: "Adult Confirmation (18+ Only)",
      ageCheckDesc: "OrioLiveCall is an adults-only global platform. Please click the 18+ tickmark below to confirm your age and enter.",
      birthDateLabel: "18+ Age Confirmation",
      verifyBtn: "Confirm 18+ & Continue",
      underageError: "Access Denied: You must be at least 18 years old to use OrioLiveCall.",
      googleSignIn: "Continue with Google (Firebase Auth)",
      emailLabel: "Email Address",
      passwordLabel: "Password",
      nameLabel: "Full Name",
      genderLabel: "Your Gender",
      countryLabel: "Your Country",
      saveProfile: "Save Profile & Continue",
      searching: "Searching for available verified 18+ adult partner worldwide...",
      cancelSearch: "Cancel Search",
      nextPerson: "Next Call",
      endCall: "End Call",
      aiIcebreaker: "AI Icebreaker",
      generateIcebreaker: "Get AI Question",
      rightsReserved: "© 2026 OrioLiveCall. Meet the World. Talk Beyond Borders."
    },
    bn: {
      brand: "অরিও লাইভ কল",
      tagline: "বিশ্বের সাথে পরিচিত হোন। সীমানা ছাড়িয়ে কথা বলুন।",
      navHome: "হোম",
      navChat: "ফ্রি ভিডিও কল",
      navFriends: "গ্লোবাল ফ্রেন্ডস",
      navVideos: "ভিডিও ও সার্চ",
      navCommunity: "গ্লোবাল কমিউনিটি",
      navMessages: "লাইভ মেসেজ",
      navShorts: "হট শর্টস",
      navCreators: "ক্রিয়েটর খুঁজুন",
      navProfile: "আমার প্রোফাইল",
      navCreatorDash: "ক্রিয়েটর ড্যাশবোর্ড",
      navWallet: "ওয়ালেট",
      navSend: "টাকা পাঠান",
      navReceive: "টাকা গ্রহণ করুন",
      navHistory: "লেনদেনের ইতিহাস",
      navGifts: "গিফট শপ",
      navSubs: "সাবস্ক্রিপশন সেন্টার",
      navPayMethods: "পেমেন্ট মেথড",
      navNotifs: "নোটিফিকেশন",
      navSettings: "প্রাইভেসি ও সেটিংস",
      navHelp: "সাহায্য ও সহায়তা",
      navPrivacy: "প্রাইভেসি নীতি",
      navTerms: "শর্তাবলী",
      navGuidelines: "কমিউনিটি নির্দেশিকা",
      navAdmin: "অ্যাডমিন ড্যাশবোর্ড",
      navLogout: "লগআউট",
      startChat: "ফ্রি ভিডিও কল শুরু করুন",
      startAiTalk: "এআই গ্লোবাল টক কল",
      selectGender: "আমি যাদের সাথে ম্যাচ করতে চাই:",
      girls: "মেয়েরা / Girls",
      boys: "ছেলেরা / Boys",
      anyGender: "যেকোনো লিঙ্গ / Any Gender",
      selectCountry: "দেশের পছন্দ:",
      allCountries: "সকল দেশ (বিশ্বব্যাপী)",
      ageCheckTitle: "বয়স যাচাই (১৮+ বাধ্যতামূলক)",
      ageCheckDesc: "অরিও লাইভ কল একটি প্রাপ্তবয়স্কদের গ্লোবাল প্ল্যাটফর্ম। নিচের ক্যালেন্ডার থেকে আপনার সঠিক জন্মতারিখ নির্বাচন করুন।",
      birthDateLabel: "জন্মতারিখ (ক্যালেন্ডার)",
      verifyBtn: "যাচাই করুন ও প্রবেশ করুন",
      underageError: "প্রবেশাধিকার নিষিদ্ধ: এই প্ল্যাটফর্ম ব্যবহারের জন্য আপনার বয়স কমপক্ষে ১৮ বছর হতে হবে।",
      googleSignIn: "গুগল ফায়ারবেস দিয়ে চালিয়ে যান",
      emailLabel: "ইমেইল ঠিকানা",
      passwordLabel: "পাসওয়ার্ড",
      nameLabel: "পূর্ণ নাম",
      genderLabel: "আপনার লিঙ্গ",
      countryLabel: "আপনার দেশ",
      saveProfile: "প্রোফাইল সংরক্ষণ করুন",
      searching: "বিশ্বব্যাপী উপলব্ধ প্রাপ্তবয়স্ক সঙ্গীর সন্ধান করা হচ্ছে...",
      cancelSearch: "অনুসন্ধান বাতিল করুন",
      nextPerson: "পরবর্তী কল",
      endCall: "কল শেষ করুন",
      aiIcebreaker: "এআই আইসব্রেকার",
      generateIcebreaker: "এআই প্রশ্ন নিন",
      rightsReserved: "© ২০২৬ অরিও লাইভ কল। বিশ্বের সাথে পরিচিত হোন। সীমানা ছাড়িয়ে কথা বলুন।"
    }
  }[lang];

  const getVideoEffectsStyle = () => {
    let filterStr = '';
    switch (activeFilter) {
      case 'neon': filterStr += 'brightness(125%) contrast(130%) hue-rotate(270deg) saturate(180%) '; break;
      case 'vintage': filterStr += 'sepia(65%) contrast(110%) brightness(90%) '; break;
      case 'cosmic': filterStr += 'hue-rotate(180deg) saturate(160%) contrast(120%) '; break;
      case 'rainbow': filterStr += 'hue-rotate(90deg) saturate(200%) contrast(120%) '; break;
      case 'matrix': filterStr += 'hue-rotate(120deg) invert(15%) contrast(150%) sepia(30%) '; break;
      case 'sunset': filterStr += 'sepia(35%) saturate(150%) hue-rotate(-15deg) brightness(105%) '; break;
      default: break;
    }
    switch (lightingEffect) {
      case 'studio': filterStr += 'brightness(115%) contrast(110%) '; break;
      case 'contour': filterStr += 'contrast(130%) brightness(95%) '; break;
      case 'warm': filterStr += 'sepia(25%) saturate(120%) brightness(105%) '; break;
      default: break;
    }
    if (bgBlur) filterStr += 'blur(4px) ';
    return { filter: filterStr.trim() };
  };

  // Google Sign-In & Google ID Verification
  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    try {
      const fbUser = await signInWithGoogleFirebase();
      const assignedId = user.userId.startsWith('ORIO-ID-') ? user.userId : `ORIO-ID-${fbUser.uid.slice(0, 8).toUpperCase()}`;
      const googleUser: UserProfile = {
        ...user,
        userId: assignedId,
        uid: fbUser.uid,
        name: fbUser.displayName || 'Prince Mahid',
        email: fbUser.email || 'princemahid901@gmail.com',
        avatar: fbUser.photoURL || user.avatar,
        verified: true,
      };
      setUser(googleUser);
      setFirebaseUser(fbUser);
      setAuthStep('authenticated');
      localStorage.setItem('oriolivecall_user', JSON.stringify(googleUser));
      localStorage.setItem('oriolivecall_permanent_id', JSON.stringify({ userId: googleUser.userId, profileId: googleUser.profileId }));
      localStorage.setItem('oriolivecall_auth', 'authenticated');
      localStorage.setItem(GOOGLE_LOGIN_COMPLETED_KEY, 'true');
      localStorage.setItem('oriolivecall_age18_confirmed', 'true');
      setShowAutoGooglePrompt(false);
      setCookie18Checked(true);
      setGoogle18Checked(true);
      showToast(`Google ID Verified: ${googleUser.email}!`, 'success');
      registerAndSyncProfileId(googleUser, fbUser);
      syncUserToFirestore(fbUser, googleUser).catch(() => {});
    } catch (err: any) {
      console.warn('Firebase popup unavailable, opening Google Account Chooser:', err);
      // Seamlessly open Google Account Selector modal so user immediately sees and confirms their Google ID!
      setShowGoogleAccountModal(true);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSelectGoogleAccount = async (account: GoogleAuthPayload) => {
    setAuthLoading(true);
    try {
      const assignedId = user.userId.startsWith('ORIO-ID-') ? user.userId : `ORIO-ID-${account.uid.slice(0, 8).toUpperCase()}`;
      const googleUser: UserProfile = {
        ...user,
        userId: assignedId,
        profileId: user.uid === account.uid ? user.profileId : undefined,
        uid: account.uid,
        name: account.name || 'Prince Mahid',
        email: account.email || 'princemahid901@gmail.com',
        avatar: account.avatar || user.avatar,
        verified: true,
      };
      setUser(googleUser);
      setAuthStep('authenticated');
      setFirebaseUser(auth.currentUser);
      localStorage.setItem('oriolivecall_user', JSON.stringify(googleUser));
      localStorage.setItem('oriolivecall_permanent_id', JSON.stringify({ userId: googleUser.userId, profileId: googleUser.profileId }));
      localStorage.setItem('oriolivecall_auth', 'authenticated');
      localStorage.setItem(GOOGLE_LOGIN_COMPLETED_KEY, 'true');
      localStorage.setItem('oriolivecall_age18_confirmed', 'true');
      setShowAutoGooglePrompt(false);
      setCookie18Checked(true);
      setGoogle18Checked(true);
      showToast(`Google ID Verified: ${account.email} (${account.googleId})!`, 'success');
      registerAndSyncProfileId(googleUser, auth.currentUser);
      if (auth.currentUser) {
        syncUserToFirestore(auth.currentUser, googleUser).catch(() => {});
      }
    } catch (err: any) {
      console.error('Failed to set Google ID user:', err);
    } finally {
      setAuthLoading(false);
    }
  };

  // Camera & Microphone Permission Handler with Device & Resolution support
  const requestCameraPermission = async (
    quality: VideoQuality = videoQuality,
    camId: string = selectedCameraId,
    micId: string = selectedMicId,
    wantVideo: boolean = isCameraOn,
    wantAudio: boolean = isMicOn,
    silent: boolean = false,
    facingOverride?: 'user' | 'environment'
  ): Promise<MediaStream | null> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      if (!silent) {
        showToast('Camera and microphone are not supported in this browser.', 'error');
      }
      return null;
    }

    const targetFacing = facingOverride || facingMode;

    try {
      const videoConstraints: MediaTrackConstraints | boolean = wantVideo
        ? {
            ...(camId ? { deviceId: { ideal: camId } } : { facingMode: { ideal: targetFacing } }),
            width: { ideal: quality === '4K' ? 3840 : quality === 'HD' ? 1920 : 640 },
            height: { ideal: quality === '4K' ? 2160 : quality === 'HD' ? 1080 : 480 },
            frameRate: { ideal: quality === 'SD' ? 15 : 24, max: quality === 'SD' ? 20 : 30 },
          }
        : false;

      const audioConstraints: MediaTrackConstraints | boolean = wantAudio
        ? {
            ...(micId ? { deviceId: { ideal: micId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: { ideal: 1 },
            sampleRate: { ideal: 48000 },
            sampleSize: { ideal: 16 },
          }
        : false;

      const basicAudioConstraints: MediaTrackConstraints | boolean = wantAudio
        ? {
            ...(micId ? { deviceId: { ideal: micId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }
        : false;

      if (!videoConstraints && !audioConstraints) {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((tr) => tr.stop());
        }
        setStream(null);
        if (localVideoRef.current) localVideoRef.current.srcObject = null;
        return null;
      }

      let mediaStream: MediaStream | null = null;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: audioConstraints,
        });
      } catch (firstErr: any) {
        // Fallback 0: Retry with basic voice constraints if ideal sampleRate/channelCount caused rejection
        if (wantAudio) {
          try {
            mediaStream = await navigator.mediaDevices.getUserMedia({
              video: wantVideo ? { ...(camId ? { deviceId: { ideal: camId } } : { facingMode: { ideal: targetFacing } }), frameRate: { ideal: 24, max: 30 } } : false,
              audio: basicAudioConstraints,
            });
          } catch {}
        }
        // Fallback 1: If video failed or was denied, try audio-only if wantAudio is true
        if (!mediaStream && wantVideo && wantAudio) {
          try {
            mediaStream = await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: basicAudioConstraints,
            });
            setIsCameraOn(false);
            if (!silent) {
              showToast(
                lang === 'bn'
                  ? 'ক্যামেরা অনুপলব্ধ — অডিও মোডে সংযুক্ত হওয়া হচ্ছে।'
                  : 'Camera unavailable — continuing with audio only.',
                'info'
              );
            }
          } catch {
            // Audio also failed
          }
        }

        // Fallback 2: If wantVideo and wantAudio was false, try simple video without resolution constraints
        if (!mediaStream && wantVideo && !wantAudio) {
          try {
            mediaStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } catch {}
        }

        if (!mediaStream) {
          const isDenied =
            firstErr?.name === 'NotAllowedError' ||
            firstErr?.name === 'PermissionDeniedError' ||
            /denied/i.test(firstErr?.message || '');
          if (!silent) {
            if (isDenied) {
              showToast(
                lang === 'bn'
                  ? 'ক্যামেরা বা মাইক্রোফোনের পারমিশন ব্লক করা আছে। ব্রাউজার সাইট সেটিংস থেকে পারমিশন দিন।'
                  : 'Camera or microphone access was blocked. Please allow permissions in browser settings.',
                'error'
              );
            } else {
              showToast(
                lang === 'bn'
                  ? 'ক্যামেরা বা মাইক্রোফোন সংযোগে সমস্যা হয়েছে।'
                  : 'Camera or microphone device is unavailable.',
                'error'
              );
            }
          }
          return null;
        }
      }

      if (streamRef.current && streamRef.current !== mediaStream) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      }

      setStream(mediaStream);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = mediaStream;
      }

      // Update active WebRTC peer tracks if in a call
      if (pcRef.current) {
        const videoTrack = mediaStream.getVideoTracks()[0];
        const audioTrack = mediaStream.getAudioTracks()[0];
        const senders = pcRef.current.getSenders();
        if (videoTrack) {
          const videoSender = senders.find((s) => s.track?.kind === 'video');
          if (videoSender) await videoSender.replaceTrack(videoTrack);
          else pcRef.current.addTrack(videoTrack, mediaStream);
        }
        if (audioTrack) {
          const audioSender = senders.find((s) => s.track?.kind === 'audio');
          if (audioSender) await audioSender.replaceTrack(audioTrack);
          else pcRef.current.addTrack(audioTrack, mediaStream);
        }
      }

      await refreshDevices();
      return mediaStream;
    } catch {
      if (!silent) {
        showToast('Camera/Microphone access is unavailable. Check browser permissions.', 'error');
      }
      return null;
    }
  };

  // Ensure local video preview stays bound when stream or view updates
  useEffect(() => {
    if (localVideoRef.current && stream) {
      localVideoRef.current.srcObject = stream;
    }
  }, [stream, activeTab, chatState, isCameraOn]);

  // Camera ON/OFF toggle (hardware track stop/re-acquire so camera light turns off cleanly)
  const toggleCamera = async () => {
    if (activeInstagramCall) {
      window.dispatchEvent(new CustomEvent('orio-ai-call-control', { detail: { control: 'toggle-camera' } }));
      return;
    }
    if (isCameraOn) {
      if (streamRef.current) {
        streamRef.current.getVideoTracks().forEach((track) => {
          track.enabled = false;
          track.stop();
        });
      }
      setIsCameraOn(false);
      showToast(lang === 'bn' ? 'ক্যামেরা বন্ধ করা হয়েছে' : 'Camera turned OFF', 'info');
    } else {
      const s = await requestCameraPermission(videoQuality, selectedCameraId, selectedMicId, true, isMicOn);
      if (s && s.getVideoTracks().length > 0) {
        setIsCameraOn(true);
        showToast(lang === 'bn' ? 'ক্যামেরা চালু করা হয়েছে' : 'Camera turned ON', 'success');
      } else {
        setIsCameraOn(false);
      }
    }
  };

  // Microphone ON/OFF toggle
  const toggleMic = async () => {
    if (activeInstagramCall) {
      window.dispatchEvent(new CustomEvent('orio-ai-call-control', { detail: { control: 'toggle-mute' } }));
      return;
    }
    if (isMicOn) {
      if (streamRef.current) {
        streamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
      }
      setIsMicOn(false);
      showToast(lang === 'bn' ? 'মাইক মিউট করা হয়েছে' : 'Microphone muted', 'info');
    } else {
      if (streamRef.current && streamRef.current.getAudioTracks().length > 0) {
        streamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = true;
        });
        setIsMicOn(true);
        showToast(lang === 'bn' ? 'মাইক চালু করা হয়েছে' : 'Microphone unmuted', 'success');
      } else {
        const s = await requestCameraPermission(videoQuality, selectedCameraId, selectedMicId, isCameraOn, true);
        if (s && s.getAudioTracks().length > 0) {
          setIsMicOn(true);
          showToast(lang === 'bn' ? 'মাইক চালু করা হয়েছে' : 'Microphone unmuted', 'success');
        } else {
          setIsMicOn(false);
        }
      }
    }
  };

  const [isScreenSharingInCall, setIsScreenSharingInCall] = useState(false);
  const screenShareStreamRef = useRef<MediaStream | null>(null);

  const stopScreenShareInCall = async () => {
    if (screenShareStreamRef.current) {
      screenShareStreamRef.current.getTracks().forEach((t) => t.stop());
      screenShareStreamRef.current = null;
    }
    setIsScreenSharingInCall(false);
    if (isCameraOn) {
      await requestCameraPermission(videoQuality, selectedCameraId, selectedMicId, true, isMicOn);
    } else if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    showToast('Stopped screen sharing.', 'info');
  };

  const toggleScreenShareInCall = async () => {
    if (isScreenSharingInCall) {
      await stopScreenShareInCall();
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenShareStreamRef.current = displayStream;
      setIsScreenSharingInCall(true);

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
      }
      if (pcRef.current) {
        const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(screenTrack);
        } else {
          pcRef.current.addTrack(screenTrack, displayStream);
        }
      }

      screenTrack.onended = () => {
        stopScreenShareInCall();
      };
      showToast('Screen sharing started in call!', 'success');
    } catch {
      showToast('Screen sharing cancelled or blocked by browser.', 'info');
    }
  };

  const toggleSpeaker = () => {
    const nextState = !isSpeakerOn;
    setIsSpeakerOn(nextState);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = !nextState;
    }
    showToast(nextState ? 'Speaker ON' : 'Speaker muted', 'info');
  };

  const switchCamera = async () => {
    if (activeInstagramCall) {
      window.dispatchEvent(new CustomEvent('orio-ai-call-control', { detail: { control: 'switch-camera' } }));
      return;
    }
    const newFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    const currentDeviceId = streamRef.current?.getVideoTracks()[0]?.getSettings?.().deviceId || selectedCameraId;
    setFacingMode(newFacing);

    if (!isCameraOn) {
      setSelectedCameraId('');
      showToast(
        lang === 'bn'
          ? `${newFacing === 'user' ? 'সামনের (Front)' : 'পিছনের (Back)'} ক্যামেরা নির্বাচন করা হয়েছে`
          : `Selected ${newFacing === 'user' ? 'Front' : 'Back'} camera`,
        'info'
      );
      return;
    }

    // Try facingMode first with explicit facingOverride (avoids stale React closure)
    let nextCamId = '';
    let s = await requestCameraPermission(videoQuality, '', selectedMicId, true, isMicOn, true, newFacing);
    const gotDeviceId = s?.getVideoTracks()[0]?.getSettings?.().deviceId;

    // Fallback for laptops/tablets with multiple cameras where facingMode does not switch devices
    if ((!s || s.getVideoTracks().length === 0 || (currentDeviceId && gotDeviceId === currentDeviceId)) && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
        if (cams.length >= 2) {
          const curIdx = cams.findIndex((c) => c.deviceId === currentDeviceId);
          nextCamId = cams[(curIdx + 1) % cams.length].deviceId;
          const cycled = await requestCameraPermission(videoQuality, nextCamId, selectedMicId, true, isMicOn, true, newFacing);
          if (cycled && cycled.getVideoTracks().length > 0) {
            s = cycled;
          }
        }
      } catch {}
    }

    setSelectedCameraId(nextCamId);
    if (s && s.getVideoTracks().length > 0) {
      showToast(
        lang === 'bn'
          ? `${newFacing === 'user' ? 'সামনের (Front)' : 'পিছনের (Back)'} ক্যামেরা চালু হয়েছে`
          : `Switched to ${newFacing === 'user' ? 'Front' : 'Back'} camera`,
        'success'
      );
    } else {
      showToast(
        lang === 'bn'
          ? 'এই ডিভাইসে অন্য ক্যামেরা পাওয়া যায়নি।'
          : 'Unable to switch camera on this device.',
        'error'
      );
    }
  };

  // Fetch Helpers
  const fetchWallet = async () => {
    const userId = user.email || user.userId || 'guest';
    try {
      const res = await fetch(`/api/wallet/${encodeURIComponent(userId)}`);
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const data = await res.json();
        setWallet(data);
      }
    } catch (err) {
      console.error("Wallet fetch error:", err);
    }
  };

  const fetchMessages = async () => {
    const myId = user.email || user.userId || 'guest-user';
    let deletedIds = new Set<string>();
    try {
      const raw = localStorage.getItem('oriolivecall_deleted_msg_ids');
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) deletedIds = new Set(arr.map((x) => String(x)));
      }
    } catch {}
    try {
      const res = await fetch(`/api/messages/${encodeURIComponent(myId)}`);
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setMessages(deletedIds.size > 0 ? data.filter((m: MessageItem) => !deletedIds.has(m.id)) : data);
        } else if (data && typeof data === 'object') {
          if (Array.isArray(data.messages)) {
            setMessages(deletedIds.size > 0 ? data.messages.filter((m: MessageItem) => !deletedIds.has(m.id)) : data.messages);
          }
          if (Array.isArray(data.requests)) {
            setMessageRequests(deletedIds.size > 0 ? data.requests.filter((m: MessageItem) => !deletedIds.has(m.id)) : data.requests);
          }
          if (Array.isArray(data.onlineUserIds)) setOnlineUserIds(data.onlineUserIds);
          if (data.privacy) setMsgPrivacy(data.privacy);
        }
      }
    } catch (err) {
      console.error("Messages fetch error:", err);
    }
  };

  const fetchShorts = async (q = shortsSearch) => {
    try {
      const url = q ? `/api/shorts?q=${encodeURIComponent(q)}` : '/api/shorts';
      const res = await fetch(url);
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const data = await res.json();
        if (Array.isArray(data)) setShorts(data);
      }
    } catch (err) {
      console.error("Shorts fetch error:", err);
    }
  };

  const fetchSubscriptions = async () => {
    const myId = user.email || user.userId || 'guest-user';
    try {
      const res = await fetch(`/api/subscriptions/${encodeURIComponent(myId)}`);
      if (res.ok) {
        const data = await res.json();
        setFollows(data.follows || []);
        setSubscriptions(data.subscriptions || []);
        setFollowerCounts(data.followerCounts || {});
        setSubscriberCounts(data.subscriberCounts || {});
        setRecentCreatorUploads(data.recentCreatorUploads || []);
      }
    } catch (err) {
      console.error('Subscriptions fetch error:', err);
    }
  };

  const fetchModerationReports = async () => {
    try {
      const res = await fetch('/api/moderation/reports');
      if (res.ok) {
        setModerationReports(await res.json());
      }
    } catch {}
  };

  const fetchContentPolicy = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/content-policy');
      if (res.ok) {
        const data = await res.json();
        setContentPolicy({
          autoApproveContent: data.autoApproveContent !== false,
          allowSensitiveContent: Boolean(data.allowSensitiveContent),
          requireAgeWarning: Boolean(data.requireAgeWarning),
          severeHarmProtection: true,
          updatedAt: data.updatedAt,
        });
      }
    } catch {}
  }, []);

  const handleToggleAutoApprove = async (enabled: boolean) => {
    setSavingContentPolicy(true);
    try {
      const res = await fetch('/api/settings/content-policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoApproveContent: enabled }),
      });
      if (res.ok) {
        const data = await res.json();
        setContentPolicy({
          autoApproveContent: data.autoApproveContent !== false,
          allowSensitiveContent: Boolean(data.allowSensitiveContent),
          requireAgeWarning: Boolean(data.requireAgeWarning),
          severeHarmProtection: true,
          updatedAt: data.updatedAt,
        });
        showToast(
          enabled
            ? 'Auto-Approve enabled: regular uploads publish immediately.'
            : 'Manual review enabled for newly uploaded videos.',
          'success'
        );
      } else {
        showToast('Failed to update auto-approve setting.', 'error');
      }
    } catch {
      showToast('Network error updating auto-approve setting.', 'error');
    } finally {
      setSavingContentPolicy(false);
    }
  };

  const handleToggleSensitiveContent = async (allow: boolean) => {
    setSavingContentPolicy(true);
    try {
      const res = await fetch('/api/settings/content-policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowSensitiveContent: allow }),
      });
      if (res.ok) {
        const data = await res.json();
        setContentPolicy({
          autoApproveContent: data.autoApproveContent !== false,
          allowSensitiveContent: Boolean(data.allowSensitiveContent),
          requireAgeWarning: Boolean(data.requireAgeWarning),
          severeHarmProtection: true,
          updatedAt: data.updatedAt,
        });
        showToast(
          allow
            ? '18+ Sensitive Content enabled across your website.'
            : 'Strict sensitive content filter turned ON.',
          'success'
        );
      } else {
        showToast('Failed to update content policy.', 'error');
      }
    } catch {
      showToast('Network error updating content policy.', 'error');
    } finally {
      setSavingContentPolicy(false);
    }
  };

  const fetchPromotions = useCallback(async () => {
    try {
      const res = await fetch('/api/promotions');
      if (res.ok) {
        const data = await res.json();
        if (data?.preview && data?.banner) {
          setPromotions(data);
        }
      }
    } catch {}
  }, []);

  const fetchCallRatings = useCallback(async () => {
    try {
      const res = await fetch('/api/call-ratings');
      if (res.ok) {
        setCallRatingSummary(await res.json());
      }
    } catch {}
  }, []);

  const fetchAgeVerificationStatus = useCallback(async (overrideId?: string) => {
    const myId = overrideId || user.email || user.userId || 'guest-user';
    try {
      const res = await fetch(`/api/age-verification/${encodeURIComponent(myId)}`);
      if (res.ok) {
        const data: AgeVerificationPublicStatus = await res.json();
        setAgeVerifyStatus(data);
        setUser((prev) => ({ ...prev, verified: Boolean(data.verified) }));
      }
    } catch {}
  }, [user.email, user.userId]);

  const fetchWebrtcConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/webrtc/config');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.iceServers)) {
          setWebrtcConfig(data);
        }
      }
    } catch {}
  }, []);

  const fetchMyFriends = useCallback(async () => {
    const myId = user.email || user.userId || 'guest-user';
    try {
      const res = await fetch(`/api/friends/${encodeURIComponent(myId)}`);
      if (res.ok) {
        const data = await res.json();
        setMyFriendsList(data.friends || []);
      }
    } catch {}
  }, [user.email, user.userId]);

  const fetchAdminUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/users');
      if (res.ok) {
        setAdminUsers(await res.json());
      }
    } catch {}
  }, []);

  const handleToggleFollow = async (creatorId: string) => {
    const myId = user.email || user.userId || 'guest-user';
    try {
      const res = await fetch('/api/subscriptions/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: myId, creatorId }),
      });
      if (res.ok) {
        const data = await res.json();
        setFollows(data.follows || []);
        if (firebaseUser) {
          const targetCreator = creators.find((c) => c.id === creatorId);
          syncSubscriptionToFirestore(firebaseUser, {
            creatorId,
            creatorName: targetCreator?.name || creatorId,
            plan: 'free_follow',
            price: 0,
            status: data.following ? 'active' : 'cancelled',
          }).catch(() => {});
        }
        fetchSubscriptions();
        showToast(data.following ? 'Following creator for free!' : 'Unfollowed creator', 'info');
      }
    } catch {}
  };

  const handleUpdateMsgPrivacy = async (nextPrivacy: UserPrivacySettings['messagingPrivacy']) => {
    const myId = user.email || user.userId || 'guest-user';
    const nextState: UserPrivacySettings = { ...msgPrivacy, messagingPrivacy: nextPrivacy };
    setMsgPrivacy(nextState);
    await fetch(`/api/privacy/${encodeURIComponent(myId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messagingPrivacy: nextPrivacy }),
    });
    if (firebaseUser) {
      updateMessagingPrivacyInFirestore(firebaseUser, nextPrivacy).catch(() => {});
      syncPrivacySettingsToFirestore(firebaseUser, {
        messagingPrivacy: nextState.messagingPrivacy,
        allowUnsolicitedRequests: nextState.allowUnsolicitedRequests,
        showOnlineStatus: nextState.showOnlineStatus !== false,
        showInGlobalFriends: nextState.showInGlobalFriends !== false,
        allowFriendRequests: nextState.allowFriendRequests !== false,
      }).catch(() => {});
    }
    showToast(`Messaging privacy updated to: ${nextPrivacy}`, 'success');
  };

  const handleUpdateExtendedPrivacy = async (patch: Partial<UserPrivacySettings>) => {
    const myId = user.email || user.userId || 'guest-user';
    const nextState: UserPrivacySettings = { ...msgPrivacy, ...patch };
    setMsgPrivacy(nextState);
    try {
      const res = await fetch(`/api/privacy/${encodeURIComponent(myId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.privacy) setMsgPrivacy(data.privacy);
      }
      if (firebaseUser) {
        syncPrivacySettingsToFirestore(firebaseUser, {
          messagingPrivacy: nextState.messagingPrivacy,
          allowUnsolicitedRequests: nextState.allowUnsolicitedRequests,
          showOnlineStatus: nextState.showOnlineStatus !== false,
          showInGlobalFriends: nextState.showInGlobalFriends !== false,
          allowFriendRequests: nextState.allowFriendRequests !== false,
        }).catch(() => {});
      }
      fetchMessages();
      fetchMyFriends();
      showToast('Privacy settings updated.', 'success');
    } catch {
      showToast('Failed to save privacy settings.', 'error');
    }
  };

  const handleSubmitServerAgeVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyAttestation) {
      showToast('Please click the 18+ confirmation tickmark first.', 'error');
      return;
    }
    const myId = user.email || user.userId || 'guest-user';
    setVerifySubmitting(true);
    try {
      const res = await fetch('/api/age-verification/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: myId,
          adultAttestation: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Adult 18+ confirmation could not be saved.', 'error');
        fetchAgeVerificationStatus();
        return;
      }
      localStorage.setItem('oriolivecall_age18_confirmed', 'true');
      setGoogle18Checked(true);
      setCookie18Checked(true);
      setAgeVerifyStatus(data);
      setUser((prev) => ({ ...prev, verified: true, age: prev.age && prev.age >= 18 ? prev.age : 18 }));
      if (firebaseUser) {
        syncAgeVerificationToFirestore(firebaseUser, {
          status: 'verified',
          method: data.method || '18_plus_tickmark_confirm',
          age: 18,
        }).catch(() => {});
      }
      setAgeModalOpen(false);
      showToast('18+ Adult Confirmation saved! You can now start free video calls.', 'success');
    } catch {
      showToast('Network error confirming 18+ eligibility.', 'error');
    } finally {
      setVerifySubmitting(false);
    }
  };

  const handleOpenReport = (
    targetType: 'video' | 'short' | 'livestream' | 'user' | 'message' | 'global_message' | 'reply' | 'group' | 'group_message',
    targetId: string
  ) => {
    setReportModalTarget({ targetType, targetId });
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportModalTarget) return;
    const myId = user.email || user.userId || 'guest-user';
    try {
      const res = await fetch('/api/moderation/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reporterId: myId,
          targetType: reportModalTarget.targetType,
          targetId: reportModalTarget.targetId,
          reason: reportReason,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        if (firebaseUser && data.report?.id) {
          submitReportToFirestore(firebaseUser, {
            id: data.report.id,
            targetType: reportModalTarget.targetType,
            targetId: reportModalTarget.targetId,
            reason: reportReason,
          }).catch(() => {});
        }
        showToast('Safety report submitted to OrioLiveCall moderation team.', 'success');
        setReportModalTarget(null);
        fetchModerationReports();
      }
    } catch {}
  };

  const registerAndSyncProfileId = useCallback(
    async (targetUser: UserProfile, fbUserObj?: FirebaseUser | null) => {
      try {
        const res = await fetch('/api/profile/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountKey: targetUser.uid || targetUser.email || targetUser.userId,
            legacyUserId: targetUser.userId,
            requestedProfileId: targetUser.profileId,
            name: targetUser.name,
            country: targetUser.country,
            gender: targetUser.gender,
            avatar: targetUser.avatar,
            bio: targetUser.bio,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.profileId && data.profileId !== targetUser.profileId) {
            const nextUser = { ...targetUser, profileId: data.profileId };
            setUser(nextUser);
            localStorage.setItem('oriolivecall_user', JSON.stringify(nextUser));
            localStorage.setItem(
              'oriolivecall_permanent_id',
              JSON.stringify({ userId: nextUser.userId, profileId: nextUser.profileId })
            );
            if (fbUserObj) {
              syncUserToFirestore(fbUserObj, nextUser).catch(() => {});
            }
          } else if (targetUser.profileId) {
            localStorage.setItem(
              'oriolivecall_permanent_id',
              JSON.stringify({ userId: targetUser.userId, profileId: targetUser.profileId })
            );
          }
        }
      } catch {}
    },
    []
  );

  const searchProfilesDirectory = useCallback(async (queryText: string) => {
    setProfileSearchQuery(queryText);
    try {
      const res = await fetch(`/api/profiles/search?q=${encodeURIComponent(queryText)}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setProfileDirectoryResults(data);
        }
      }
    } catch {}
  }, []);

  const handleCopyProfileId = async (idToCopy?: string) => {
    const val = idToCopy || user.profileId || user.userId;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedProfileId(true);
      showToast(`Copied Profile ID: ${val}`, 'success');
      setTimeout(() => setCopiedProfileId(false), 2000);
    } catch {
      showToast(`Profile ID: ${val}`, 'info');
    }
  };

  const handleShareProfileLink = async (idToShare?: string) => {
    const val = idToShare || user.profileId || user.userId;
    const shareUrl = `${window.location.origin}${window.location.pathname}?profile=${encodeURIComponent(val)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'OrioLiveCall Profile',
          text: `Connect with me on OrioLiveCall (${val})`,
          url: shareUrl,
        });
      } else {
        await navigator.clipboard.writeText(shareUrl);
      }
      showToast(`Shareable Profile Link copied: ?profile=${val}`, 'success');
    } catch {
      try {
        await navigator.clipboard.writeText(shareUrl);
        showToast(`Profile Link copied: ${shareUrl}`, 'success');
      } catch {
        showToast(`Share Link: ${shareUrl}`, 'info');
      }
    }
  };

  // Handle ?profile=ORI-XXXXXX deep link on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const targetProfileId = params.get('profile');
    if (targetProfileId) {
      fetch(`/api/profiles/by-id/${encodeURIComponent(targetProfileId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((found) => {
          if (found) {
            setSelectedProfileForModal(found);
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    fetchPromotions();
    fetchContentPolicy();
  }, [fetchPromotions, fetchContentPolicy]);

  useEffect(() => {
    if (authStep === 'authenticated') {
      fetchWallet();
      fetchMessages();
      fetchShorts();
      fetchSubscriptions();
      fetchAgeVerificationStatus();
      fetchWebrtcConfig();
      fetchMyFriends();
      registerAndSyncProfileId(user, firebaseUser);
      searchProfilesDirectory('');
    }
  }, [authStep]);

  const collectMyAliases = useCallback(() => {
    const placeholders = new Set(['guest-user', 'current-user', 'user@oriolivecall.com', 'anonymous']);
    const raw = [
      userIdentityRef.current.userId,
      userIdentityRef.current.profileId,
      userIdentityRef.current.uid,
      userIdentityRef.current.email,
    ];
    const clean = new Set<string>();
    for (const item of raw) {
      const val = String(item || '').trim();
      if (!val) continue;
      if (placeholders.has(val.toLowerCase())) continue;
      clean.add(val);
    }
    if (clean.size === 0) clean.add('guest-user');
    return Array.from(clean);
  }, []);

  // Re-register all user aliases whenever identity changes (without dropping active socket/call)
  useEffect(() => {
    if (!socket || !socket.connected) return;
    socket.emit('join-user-rooms', { userIds: collectMyAliases() });
  }, [socket, user.userId, user.profileId, user.email, firebaseUser?.uid, firebaseUser?.email, collectMyAliases]);

  // Socket.io connection + WebRTC + Mutual Match Acceptance + Direct Call Notifications + Gemini Live Audio Bridge
  useEffect(() => {
    const newSocket = io({
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 350,
      reconnectionDelayMax: 2000,
      randomizationFactor: 0.2,
      timeout: 8000,
      transports: ['websocket', 'polling'],
    });
    setSocket(newSocket);

    const joinMyRooms = () => {
      const aliases = collectMyAliases();
      newSocket.emit('join-user-rooms', { userIds: aliases });
    };

    const handleSocketConnect = () => {
      setSocketConnected(true);
      joinMyRooms();
    };
    const handleSocketDisconnect = () => {
      setSocketConnected(false);
    };
    const handleSocketError = () => {
      setSocketConnected(false);
    };

    const myId = userIdentityRef.current.email || userIdentityRef.current.userId || 'guest-user';
    if (newSocket.connected) {
      setSocketConnected(true);
      joinMyRooms();
    }
    newSocket.on('connect', handleSocketConnect);
    newSocket.on('disconnect', handleSocketDisconnect);
    newSocket.on('connect_error', handleSocketError);

    newSocket.on('incoming-direct-call', (data: {
      callId?: string;
      fromUserId?: string;
      fromProfileId?: string;
      fromName?: string;
      fromAvatar?: string;
      callerSocketId?: string;
      callType?: 'video' | 'audio';
      ringtoneUrl?: string;
      ringtoneTitle?: string;
      ringtoneArtist?: string;
      ringtoneClipStart?: number;
      ringtoneClipEnd?: number;
    }) => {
      const incomingCallId = data?.callId || `CALL-${Date.now()}`;
      if (activeInstagramCallRef.current) {
        newSocket.emit('direct-call-decline', { callId: incomingCallId, reason: 'busy' });
        return;
      }
      const callerName = data?.fromName || data?.fromProfileId || data?.fromUserId || 'OrioLiveCall User';
      const callType: 'video' | 'audio' = data?.callType === 'audio' ? 'audio' : 'video';
      startIncomingCall(
        callerName,
        data?.ringtoneUrl
          ? {
              url: data.ringtoneUrl,
              title: data.ringtoneTitle,
              artist: data.ringtoneArtist,
              clipStart: typeof data.ringtoneClipStart === 'number' ? data.ringtoneClipStart : undefined,
              clipEnd: typeof data.ringtoneClipEnd === 'number' ? data.ringtoneClipEnd : undefined,
            }
          : null
      );
      setActiveInstagramCall({
        callId: incomingCallId,
        partnerId: data?.fromUserId || data?.fromProfileId || '',
        partnerName: callerName,
        partnerProfileId: data?.fromProfileId || data?.fromUserId || 'ORI-USER',
        partnerAvatar: data?.fromAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
        callType,
        isIncoming: true,
        peerSocketId: data?.callerSocketId,
        ringtoneUrl: data?.ringtoneUrl || undefined,
        ringtoneTitle: data?.ringtoneTitle || undefined,
        ringtoneArtist: data?.ringtoneArtist || undefined,
        ringtoneClipStart: typeof data?.ringtoneClipStart === 'number' ? data.ringtoneClipStart : undefined,
        ringtoneClipEnd: typeof data?.ringtoneClipEnd === 'number' ? data.ringtoneClipEnd : undefined,
      });
      showToast(`Incoming ${callType} call from ${callerName}!`, 'info');
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call`, {
            body: `${callerName} is calling you on OrioLiveCall`,
            icon: data?.fromAvatar || undefined,
            tag: incomingCallId,
          });
        } catch {}
      }
    });

    newSocket.on("presence-update", ({ onlineUserIds: ids }: { onlineUserIds: string[] }) => {
      if (Array.isArray(ids)) setOnlineUserIds(ids);
    });

    newSocket.on("content-policy-updated", (data: {
      allowSensitiveContent?: boolean;
      requireAgeWarning?: boolean;
      updatedAt?: string;
    }) => {
      if (data && typeof data.allowSensitiveContent === 'boolean') {
        setContentPolicy((prev) => ({
          ...prev,
          allowSensitiveContent: Boolean(data.allowSensitiveContent),
          requireAgeWarning:
            typeof data.requireAgeWarning === 'boolean' ? data.requireAgeWarning : prev.requireAgeWarning,
          updatedAt: data.updatedAt,
        }));
      }
    });

    newSocket.on("new-message", (msg: MessageItem & { isRequest?: boolean }) => {
      if (msg.isRequest) {
        setMessageRequests(prev => (prev.some(m => m.id === msg.id) ? prev : [msg, ...prev]));
        playNotificationSound();
      } else {
        setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [msg, ...prev]));
        if (msg.senderId !== myId && !msg.callLog) {
          playMessageReceivedSound();
        }
      }
    });

    newSocket.on("dm-message-deleted", ({ messageId }: { messageId: string }) => {
      if (!messageId) return;
      setMessages(prev => prev.filter(m => m.id !== messageId));
      setMessageRequests(prev => prev.filter(m => m.id !== messageId));
    });

    newSocket.on("dm-reaction-updated", ({ messageId, reactions }: { messageId: string; reactions: Record<string, string[]> }) => {
      if (!messageId) return;
      setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, reactions } : m)));
    });

    newSocket.on("match-proposed", (data: ProposedMatchInfo) => {
      setProposedMatch({
        ...data,
        acceptedByMe: false,
        acceptedByPartner: false,
      });
      setChatState('confirming');
      playMatchFoundSound();
    });

    newSocket.on("partner-accepted-match", ({ sessionId }: { sessionId: string }) => {
      setProposedMatch((prev) =>
        prev && prev.sessionId === sessionId ? { ...prev, acceptedByPartner: true } : prev
      );
    });

    newSocket.on("match-accepted", async (data) => {
      setProposedMatch(null);
      setActiveSessionId(data.sessionId || null);
      setPartnerInfo({
        socketId: data.partnerSocketId,
        userId: data.partnerUserId,
        profileId: data.partnerProfileId,
        name: data.partnerName,
        country: data.partnerCountry,
        gender: data.partnerGender
      });
      setChatState('connected');
      playCallConnectedSound();
      initWebRTC(newSocket, data.partnerSocketId, data.initiator, data.sessionId);
    });

    newSocket.on("match-declined", ({ reason, byPartner }: { reason?: string; byPartner?: boolean }) => {
      if (!byPartner && Date.now() < skippingUntilRef.current) {
        return;
      }
      setProposedMatch(null);
      setActiveSessionId(null);
      cleanupWebRTC();
      setPartnerInfo(null);
      setChatState('idle');
      showToast(
        byPartner
          ? reason === 'consent_timeout'
            ? 'Match acceptance timed out. Click FREE VIDEO CALL NOW to find someone new.'
            : 'Partner declined the call. Click FREE VIDEO CALL NOW to match again.'
          : 'Call proposal cancelled.',
        'info'
      );
    });

    newSocket.on("match-error", ({ code, error }: { code?: string; error?: string }) => {
      setProposedMatch(null);
      setActiveSessionId(null);
      setChatState('idle');
      showToast(error || 'Unable to join matching queue.', 'error');
      if (code === 'ADULT_VERIFICATION_REQUIRED' || code === 'AGE_RESTRICTED') {
        setAgeModalOpen(true);
      }
      if (code === 'ACCOUNT_SUSPENDED') {
        fetchAgeVerificationStatus();
      }
    });

    newSocket.on("account-suspended", ({ reason }: { reason?: string }) => {
      cleanupWebRTC();
      setProposedMatch(null);
      setPartnerInfo(null);
      setChatState('disconnected');
      fetchAgeVerificationStatus();
      showToast(`Account suspended: ${reason || 'Safety policy violation.'}`, 'error');
    });

    newSocket.on("waiting-for-match", () => {
      setChatState('searching');
    });

    newSocket.on("partner-disconnected", ({ reason }: { reason?: string } = {}) => {
      if (reason === 'skipped' && Date.now() < skippingUntilRef.current) {
        return;
      }
      cleanupWebRTC();
      setProposedMatch(null);
      setActiveSessionId(null);
      setPartnerInfo(null);
      setChatState((prev) => {
        if (prev === 'connected' || prev === 'reconnecting' || prev === 'confirming') {
          playCallEndedSound();
          if (reason && reason !== 'ended' && reason !== 'skipped') {
            showToast('Your call partner disconnected.', 'info');
          }
          return 'disconnected';
        }
        return prev;
      });
    });

    newSocket.on("webrtc-offer", async ({ sender, offer }) => {
      if (!pcRef.current) createPeerConnection(newSocket, sender);
      try {
        await pcRef.current?.setRemoteDescription(new RTCSessionDescription(offer));
        if (pcRef.current && pendingIceCandidatesRef.current.length > 0) {
          const queued = pendingIceCandidatesRef.current.splice(0, pendingIceCandidatesRef.current.length);
          for (const c of queued) {
            try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch {}
          }
        }
        const answer = await pcRef.current?.createAnswer();
        await pcRef.current?.setLocalDescription(answer);
        newSocket.emit("webrtc-answer", { target: sender, answer });
      } catch (err) {
        console.error("Error handling WebRTC offer:", err);
      }
    });

    newSocket.on("webrtc-answer", async ({ answer }) => {
      try {
        await pcRef.current?.setRemoteDescription(new RTCSessionDescription(answer));
        if (pcRef.current && pendingIceCandidatesRef.current.length > 0) {
          const queued = pendingIceCandidatesRef.current.splice(0, pendingIceCandidatesRef.current.length);
          for (const c of queued) {
            try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch {}
          }
        }
      } catch (err) {
        console.error("Error handling WebRTC answer:", err);
      }
    });

    newSocket.on("webrtc-ice-candidate", async ({ candidate }) => {
      try {
        if (!candidate) return;
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        } else {
          pendingIceCandidatesRef.current.push(candidate);
        }
      } catch (err) {
        console.error("Error adding ICE candidate:", err);
      }
    });

    // AI Global Talking Live Events
    newSocket.on("ai-live-ready", () => {
      setAiLiveConnecting(false);
      setAiLiveActive(true);
      showToast('AI Global Partner connected! Speak or type below to talk.', 'success');
    });

    newSocket.on("ai-live-transcript", ({ role, text }: { role: 'user' | 'ai'; text: string }) => {
      if (!text?.trim()) return;
      setAiTalkMessages((prev) => [
        ...prev.slice(-25),
        { role, text, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) },
      ]);
    });

    newSocket.on("ai-live-audio", ({ audio }: { audio: string }) => {
      if (!isSpeakerOnRef.current || !audio) return;
      try {
        if (!outputAudioCtxRef.current) {
          outputAudioCtxRef.current = new AudioContext({ sampleRate: 24000 });
          nextPlayTimeRef.current = outputAudioCtxRef.current.currentTime;
        }
        const ctx = outputAudioCtxRef.current;
        if (ctx.state === 'suspended') ctx.resume();
        const float32 = base64Pcm16ToFloat32(audio);
        const buffer = ctx.createBuffer(1, float32.length, 24000);
        buffer.copyToChannel(new Float32Array(float32), 0);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        const startAt = Math.max(ctx.currentTime, nextPlayTimeRef.current);
        source.start(startAt);
        nextPlayTimeRef.current = startAt + buffer.duration;
      } catch (err) {
        console.error('Audio playback error:', err);
      }
    });

    newSocket.on("ai-live-error", ({ message }: { message: string }) => {
      setAiLiveConnecting(false);
      setAiLiveActive(false);
      showToast(message || 'Live voice AI unavailable, you can still use AI Text & Voice Talk below.', 'info');
    });

    newSocket.on("ai-live-closed", () => {
      setAiLiveActive(false);
      setAiLiveConnecting(false);
    });

    return () => {
      newSocket.off('connect', handleSocketConnect);
      newSocket.off('disconnect', handleSocketDisconnect);
      newSocket.off('connect_error', handleSocketError);
      setSocketConnected(false);
      newSocket.disconnect();
    };
  }, [collectMyAliases]);

  // Start AI Global Talking Call
  const startAiGlobalCall = async () => {
    cleanupWebRTC();
    if (socket) socket.emit("leave-queue");
    const targetCountryLabel = preferences.targetCountry === 'all' ? 'Global' : preferences.targetCountry;
    const targetFlag = getCountryFlag(targetCountryLabel);
    const targetLangInfo = getCountryLanguageInfo(targetCountryLabel, lang);
    setPartnerInfo({
      socketId: 'ai-global-partner',
      name: 'AI Partner',
      country: targetCountryLabel,
      gender: preferences.targetGender,
    });
    setChatState('ai-talking');
    setAiLiveConnecting(true);
    setAiTalkMessages([
      {
        role: 'ai',
        text: lang === 'bn'
          ? `হ্যালো! আমি ${targetFlag} ${targetCountryLabel}-এর এআই গ্লোবাল পার্টনার। আপনি বিশ্বের যেকোনো ভাষায় (বাংলা, English, Hindi, Arabic, Spanish, Japanese ইত্যাদি) কথা বলতে বা লিখতে পারেন!`
          : `Hello! I am your AI Global Partner from ${targetFlag} ${targetCountryLabel}. Speak or type in ANY country's language (${targetLangInfo.languageName}, Bengali, English, Hindi, Arabic, Spanish, Japanese & more)!`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);

    // Ensure mic/camera active
    let activeStream = streamRef.current;
    if (!activeStream) {
      activeStream = await requestCameraPermission(videoQuality, selectedCameraId, selectedMicId, isCameraOn, true);
    }

    // Start 16kHz PCM capture for Live API
    try {
      if (activeStream && activeStream.getAudioTracks().length > 0) {
        const audioCtx = new AudioContext({ sampleRate: 16000 });
        inputAudioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(activeStream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        source.connect(processor);
        processor.connect(audioCtx.destination);
        processorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (!isMicOnRef.current || !socket) return;
          const pcmBase64 = float32ToBase64Pcm16(e.inputBuffer.getChannelData(0));
          socket.emit("ai-live-audio", { audio: pcmBase64 });
        };
      }
    } catch (audioErr) {
      console.warn('Live mic stream fallback to push-to-talk text/audio:', audioErr);
    }

    if (socket) {
      socket.emit("ai-live-start", {
        partnerCountry: targetCountryLabel,
        language: lang,
        preferredLanguage: aiPreferredLanguage,
        voiceName: aiVoiceName,
      });
    }
  };

  const stopAiGlobalCall = () => {
    if (socket) socket.emit("ai-live-stop");
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    setAiLiveActive(false);
    setAiLiveConnecting(false);
    setPartnerInfo(null);
    setChatState('idle');
  };

  // Send message to AI Global Partner (Text + Spoken WAV reply)
  const handleSendAiTalkText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPromptInput.trim() || aiSendingText) return;
    const promptText = aiPromptInput.trim();
    setAiPromptInput('');
    setAiSendingText(true);

    const userMsg: AiTalkMessage = {
      role: 'user',
      text: promptText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setAiTalkMessages((prev) => [...prev, userMsg]);

    try {
      const res = await fetch('/api/gemini/talk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: promptText,
          partnerCountry: preferences.targetCountry === 'all' ? 'Global' : preferences.targetCountry,
          language: lang,
          preferredLanguage: aiPreferredLanguage,
          voiceName: aiVoiceName,
          history: aiTalkMessages.slice(-6),
        }),
      });
      const data = await res.json();
      if (data.reply) {
        setAiTalkMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            text: data.reply,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        if (data.audioBase64 && isSpeakerOnRef.current) {
          const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
          audio.play().catch((err) => console.warn('WAV play blocked:', err));
        }
      } else if (data.error) {
        showToast(data.error, 'error');
      }
    } catch (err) {
      console.error('AI talk error:', err);
      showToast('Could not reach AI Global Talk service.', 'error');
    } finally {
      setAiSendingText(false);
    }
  };


  const createPeerConnection = (sock: Socket, partnerId: string, sessionId?: string | null) => {
    const pc = new RTCPeerConnection({
      iceServers: webrtcConfig.iceServers?.length
        ? webrtcConfig.iceServers
        : [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        pc.addTrack(track, streamRef.current!);
      });
    }

    pc.ontrack = (event) => {
      setRemoteStream(event.streams[0]);
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = event.streams[0];
        remoteVideoRef.current.muted = !isSpeakerOnRef.current;
        remoteVideoRef.current.play().catch(() => {});
      }
      evaluateNetworkRef.current();
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sock.emit("webrtc-ice-candidate", { target: partnerId, candidate: event.candidate });
      }
    };

    const attemptIceRestart = async () => {
      if (pcRef.current !== pc || pc.signalingState === 'closed') return;
      if (iceRestartAttemptsRef.current >= 3) {
        setChatState((prev) => (prev === 'connected' || prev === 'reconnecting' ? 'disconnected' : prev));
        if (sessionId) sock.emit('session-status', { sessionId, status: 'disconnected' });
        return;
      }
      iceRestartAttemptsRef.current += 1;
      try {
        setChatState((prev) => (prev === 'connected' ? 'reconnecting' : prev));
        if (sessionId) sock.emit('session-status', { sessionId, status: 'reconnecting' });
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
        const offer = await pc.createOffer({ iceRestart: true });
        if (pcRef.current !== pc) return;
        await pc.setLocalDescription(offer);
        sock.emit("webrtc-offer", { target: partnerId, offer });
      } catch {
        if (iceRestartAttemptsRef.current >= 3) {
          setChatState((prev) => (prev === 'connected' || prev === 'reconnecting' ? 'disconnected' : prev));
          if (sessionId) sock.emit('session-status', { sessionId, status: 'disconnected' });
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      const ice = pc.iceConnectionState;
      if (ice === 'connected' || ice === 'completed') {
        if (iceRestartTimerRef.current !== null) {
          window.clearTimeout(iceRestartTimerRef.current);
          iceRestartTimerRef.current = null;
        }
        iceRestartAttemptsRef.current = 0;
        setChatState((prev) => (prev === 'reconnecting' || prev === 'connected' ? 'connected' : prev));
        if (sessionId) sock.emit('session-status', { sessionId, status: 'connected' });
      } else if (ice === 'disconnected') {
        setChatState((prev) => (prev === 'connected' ? 'reconnecting' : prev));
        if (sessionId) sock.emit('session-status', { sessionId, status: 'reconnecting' });
        if (iceRestartTimerRef.current === null) {
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (pcRef.current === pc && (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed')) {
              void attemptIceRestart();
            }
          }, 2500);
        }
      } else if (ice === 'checking') {
        setChatState((prev) => (prev === 'connected' ? 'reconnecting' : prev));
        if (sessionId) sock.emit('session-status', { sessionId, status: 'reconnecting' });
      } else if (ice === 'failed') {
        if (iceRestartTimerRef.current !== null) {
          window.clearTimeout(iceRestartTimerRef.current);
          iceRestartTimerRef.current = null;
        }
        void attemptIceRestart();
      } else if (ice === 'closed') {
        if (iceRestartTimerRef.current !== null) {
          window.clearTimeout(iceRestartTimerRef.current);
          iceRestartTimerRef.current = null;
        }
        setChatState((prev) => (prev === 'connected' || prev === 'reconnecting' ? 'disconnected' : prev));
        if (sessionId) sock.emit('session-status', { sessionId, status: 'disconnected' });
      }
      evaluateNetworkRef.current();
    };

    pc.onconnectionstatechange = () => {
      evaluateNetworkRef.current();
    };

    pcRef.current = pc;
    return pc;
  };

  const initWebRTC = async (sock: Socket, partnerId: string, initiator: boolean, sessionId?: string | null) => {
    const pc = createPeerConnection(sock, partnerId, sessionId);
    if (initiator) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sock.emit("webrtc-offer", { target: partnerId, offer });
      } catch (err) {
        console.error("Error creating WebRTC offer:", err);
      }
    }
  };

  const cleanupWebRTC = () => {
    if (iceRestartTimerRef.current !== null) {
      window.clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
    iceRestartAttemptsRef.current = 0;
    if (lastLowBandwidthRef.current) {
      lastLowBandwidthRef.current = false;
      window.dispatchEvent(new CustomEvent('orio-low-bandwidth', { detail: { low: false } }));
    }
    pendingIceCandidatesRef.current = [];
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    setRemoteStream(null);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  };

  const stopAllLocalMedia = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => {
        try {
          tr.enabled = false;
          tr.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (screenShareStreamRef.current) {
      screenShareStreamRef.current.getTracks().forEach((tr) => {
        try {
          tr.enabled = false;
          tr.stop();
        } catch {}
      });
      screenShareStreamRef.current = null;
    }
    setIsScreenSharingInCall(false);
    setStream(null);
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupWebRTC();
      stopAllLocalMedia();
    };
  }, [stopAllLocalMedia]);

  const startMatchingWithOverrides = async (overrides?: {
    name?: string;
    gender?: 'girls' | 'boys' | 'other';
    targetGender?: 'girls' | 'boys' | 'any';
    callMode?: 'video' | 'audio';
  }) => {
    if (!socket) return;
    setAuthStep('authenticated');
    // Direct access: only Name, Years (Age), and Gender needed — no signup or 18+ confirm gate required

    const activeName = overrides?.name || user.name || 'Guest User';
    const activeGender = overrides?.gender || user.gender;
    const activeTargetGender = overrides?.targetGender || preferences.targetGender;
    const wantVideo = overrides?.callMode !== 'audio';

    // Explicit Camera & Microphone permission check BEFORE joining queue
    let activeStream = streamRef.current;
    const hasLiveTrack = activeStream?.getTracks().some((tr) => tr.readyState === 'live');
    if (!activeStream || !hasLiveTrack || (!wantVideo && isCameraOn) || (wantVideo && !isCameraOn)) {
      activeStream = await requestCameraPermission(videoQuality, selectedCameraId, selectedMicId, wantVideo, true);
      if (!activeStream) {
        showToast(
          wantVideo
            ? 'Camera & microphone permission is required for video calling.'
            : 'Microphone permission is required for audio calling.',
          'error'
        );
        return;
      }
      setIsCameraOn(wantVideo);
      setIsMicOn(true);
    }

    if (chatState === 'ai-talking') stopAiGlobalCall();
    const myId = user.email || user.userId;

    // Persist matching preferences to backend + Firestore
    fetch(`/api/preferences/${encodeURIComponent(myId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetGender: activeTargetGender,
        targetCountry: preferences.targetCountry,
        voluntaryGender: activeGender,
        preferredQuality: videoQuality,
      }),
    }).catch(() => {});
    if (firebaseUser) {
      syncUserPreferencesToFirestore(firebaseUser, {
        targetGender: activeTargetGender,
        targetCountry: preferences.targetCountry,
        voluntaryGender: activeGender,
        preferredQuality: videoQuality,
      }).catch(() => {});
    }

    setProposedMatch(null);
    setChatState('searching');
    const canonicalUserGender = toCanonicalUserGender(activeGender);
    const canonicalTargetGender = toCanonicalTargetGender(activeTargetGender);
    socket.emit("join-queue", {
      userId: myId,
      profileId: user.profileId,
      name: activeName,
      gender: activeGender,
      userGender: canonicalUserGender,
      callerGender: canonicalUserGender,
      country: user.country,
      targetGender: activeTargetGender,
      preferredGender: canonicalTargetGender,
      targetCountry: preferences.targetCountry,
      mediaReady: true,
    });
  };

  const startMatching = () => {
    startMatchingWithOverrides();
  };

  const handleRespondToMatchProposal = (accept: boolean) => {
    if (!socket || !proposedMatch) return;
    if (!accept) {
      socket.emit('respond-match', { sessionId: proposedMatch.sessionId, accept: false });
      setProposedMatch(null);
      setChatState('idle');
      return;
    }
    setProposedMatch((prev) => (prev ? { ...prev, acceptedByMe: true } : prev));
    socket.emit('respond-match', { sessionId: proposedMatch.sessionId, accept: true });
  };

  const cancelMatching = () => {
    if (socket) socket.emit("leave-queue");
    cleanupWebRTC();
    stopAllLocalMedia();
    setProposedMatch(null);
    setChatState('idle');
  };

  const buildCallFeedbackSnapshot = (actionTrigger: 'next_person' | 'end_call'): CallFeedbackSession => ({
    actionTrigger,
    callMode: chatState === 'ai-talking' ? 'ai_global_talk' : 'random_video',
    partnerName:
      partnerInfo?.name ||
      (chatState === 'ai-talking' ? 'AI Global Partner' : 'Video Chat Partner'),
    partnerCountry:
      partnerInfo?.country ||
      (preferences.targetCountry === 'all' ? 'Global' : preferences.targetCountry),
    durationSec: callDurationSec,
    videoQuality: networkStats.qualityTier === 'OFF' || networkStats.qualityTier === 'Pending' ? 'SD' : networkStats.qualityTier,
    stabilityStatus: networkStats.status,
    rttMs: networkStats.rttMs,
  });

  const recordFreeVideoSkipOrNextClick = useCallback(() => {
    if (activeTab !== 'chat' || callPageMode !== 'free_connect') return;
    freeVideoSkipCountRef.current += 1;
    if (freeVideoSkipCountRef.current >= 10) {
      freeVideoSkipCountRef.current = 0;
      setSocialBarAdUnlocked(true);
      setFreeVideoAdTriggerCount((c) => c + 1);
    }
  }, [activeTab, callPageMode]);

  const handleNextPerson = () => {
    recordFreeVideoSkipOrNextClick();
    const wasAiCall = chatState === 'ai-talking';
    skippingUntilRef.current = Date.now() + 1200;
    if (wasAiCall) {
      stopAiGlobalCall();
    } else if (socket) {
      cleanupWebRTC();
      const myId = user.email || user.userId;
      if (chatState === 'searching') {
        socket.emit("leave-queue");
      } else if (chatState === 'confirming' && proposedMatch) {
        socket.emit('respond-match', { sessionId: proposedMatch.sessionId, accept: false });
      } else {
        socket.emit("skip-partner", {
          userId: myId,
          partnerUserId: partnerInfo?.userId,
        });
      }
    }
    setPostCallFeedbackSession(null);
    setProposedMatch(null);
    setActiveSessionId(null);
    setPartnerInfo(null);
    // Immediately switch to the next random match
    if (wasAiCall) {
      startAiGlobalCall();
    } else {
      startMatchingWithOverrides();
    }
  };

  // Keep latest handler ref for PC Enter-key call skip shortcut
  const handleNextPersonRef = useRef(handleNextPerson);
  handleNextPersonRef.current = handleNextPerson;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isEnter = e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';
      if (!isEnter || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) {
        return;
      }
      if (
        activeTab !== 'chat' ||
        callPageMode !== 'free_connect' ||
        showGoogleAccountModal ||
        showAutoGooglePrompt ||
        showReferenceLoginModal ||
        activeInstagramCall ||
        navOpen
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (target && target.tagName === 'BUTTON') {
        target.blur();
      }
      triggerEnterClickAnimation();
      if (chatState === 'idle') {
        recordFreeVideoSkipOrNextClick();
        startMatching();
      } else {
        handleNextPersonRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeTab,
    callPageMode,
    chatState,
    showGoogleAccountModal,
    showAutoGooglePrompt,
    showReferenceLoginModal,
    activeInstagramCall,
    navOpen,
    triggerEnterClickAnimation,
    recordFreeVideoSkipOrNextClick,
  ]);

  const handleEndCall = () => {
    const snapshot = buildCallFeedbackSnapshot('end_call');
    if (chatState === 'ai-talking') {
      stopAiGlobalCall();
    } else {
      cleanupWebRTC();
      if (socket) {
        socket.emit("end-call");
      }
    }
    stopAllLocalMedia();
    setCallMusicStopSignal((n) => n + 1);
    setShowCallMusicDrawer(false);
    wantsVideoFullscreenRef.current = false;
    try {
      localStorage.removeItem(CALL_VIDEO_FS_KEY);
    } catch {}
    setIsFullscreen(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    freeVideoSkipCountRef.current = 0;
    setProposedMatch(null);
    setActiveSessionId(null);
    setChatState('idle');
    setPartnerInfo(null);
    playCallEndedSound();
    setPostCallFeedbackSession(snapshot);
  };

  const proceedAfterPostCallRating = (session: CallFeedbackSession) => {
    setPostCallFeedbackSession(null);
    if (session.actionTrigger === 'next_person') {
      if (session.callMode === 'ai_global_talk') {
        startAiGlobalCall();
      } else {
        startMatching();
      }
    }
  };

  const handleSubmitPostCallRating = async (payload: {
    overallRating: number;
    callQualityRating: number;
    tags: string[];
    comment: string;
  }) => {
    if (!postCallFeedbackSession) return;
    setSubmittingCallRating(true);
    const activeSession = postCallFeedbackSession;
    const myId = user.email || user.userId || 'guest-user';
    try {
      const res = await fetch('/api/call-ratings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: myId,
          actionTrigger: activeSession.actionTrigger,
          callMode: activeSession.callMode,
          partnerName: activeSession.partnerName,
          partnerCountry: activeSession.partnerCountry,
          overallRating: payload.overallRating,
          callQualityRating: payload.callQualityRating,
          durationSec: activeSession.durationSec,
          videoQuality: activeSession.videoQuality,
          stabilityStatus: activeSession.stabilityStatus,
          rttMs: activeSession.rttMs,
          tags: payload.tags,
          comment: payload.comment,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not submit call rating.', 'error');
        return;
      }

      if (firebaseUser && data.rating?.id) {
        saveCallRatingToFirestore(firebaseUser, {
          id: data.rating.id,
          actionTrigger: activeSession.actionTrigger,
          callMode: activeSession.callMode,
          partnerName: activeSession.partnerName,
          partnerCountry: activeSession.partnerCountry,
          overallRating: payload.overallRating,
          callQualityRating: payload.callQualityRating,
          durationSec: activeSession.durationSec,
          videoQuality: activeSession.videoQuality,
          stabilityStatus: activeSession.stabilityStatus,
          tags: payload.tags,
          comment: payload.comment,
        }).catch(() => {});
      }

      showToast(
        lang === 'bn'
          ? 'আপনার মতামতের জন্য ধন্যবাদ!'
          : 'Thank you for rating your call experience!',
        'success'
      );
      fetchCallRatings();
      proceedAfterPostCallRating(activeSession);
    } catch {
      showToast('Network error submitting call feedback.', 'error');
    } finally {
      setSubmittingCallRating(false);
    }
  };

  const fetchAiIcebreakers = async () => {
    setLoadingIcebreakers(true);
    try {
      const res = await fetch("/api/gemini/icebreaker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partnerCountry: partnerInfo?.country, topic: "fun global conversation" })
      });
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const data = await res.json();
        if (Array.isArray(data)) setIcebreakers(data);
      }
    } catch (err) {
      console.error("Failed to fetch icebreakers:", err);
      setIcebreakers([
        { english: "What is the most beautiful place in your country?", bengali: "আপনার দেশের সবচেয়ে সুন্দর জায়গা কোনটি?" },
        { english: "What is your favorite traditional food?", bengali: "আপনার প্রিয় ঐতিহ্যবাহী খাবার কী?" }
      ]);
    } finally {
      setLoadingIcebreakers(false);
    }
  };

  const verifyAgeWithCalendar = () => {
    if (!ageLicenseAgreed) {
      showToast("Please click the 18+ confirmation tickmark first.", 'error');
      return;
    }
    localStorage.setItem('oriolivecall_age18_confirmed', 'true');
    setGoogle18Checked(true);
    setCookie18Checked(true);
    setUser(prev => ({ ...prev, age: prev.age && prev.age >= 18 ? prev.age : 18, verified: true }));
    setAuthStep('profile-setup');
  };

  // Wallet Handlers
  const handleSendMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    const userId = user.email || user.userId || 'guest';
    try {
      const res = await fetch('/api/wallet/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderId: userId,
          recipientEmail: sendRecipient,
          amount: parseFloat(sendAmount),
          currency: 'USD',
          description: sendDesc || 'Global Money Transfer'
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Transferred $${sendAmount} to ${sendRecipient}. TX: ${data.txId}`, 'success');
        setSendRecipient('');
        setSendAmount('');
        setSendDesc('');
        fetchWallet();
      } else {
        showToast(data.error || 'Transfer failed', 'error');
      }
    } catch {
      showToast('Transfer request failed', 'error');
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const userId = user.email || user.userId || 'guest';
    try {
      const res = await fetch('/api/wallet/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          amount: parseFloat(withdrawAmount),
          method: withdrawMethod,
          accountDetails: user.email || user.userId
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Withdrawal submitted. TX: ${data.txId}`, 'success');
        setWithdrawAmount('');
        fetchWallet();
      } else {
        showToast(data.error || 'Withdrawal failed', 'error');
      }
    } catch {
      showToast('Withdrawal request failed', 'error');
    }
  };

  const handleDispute = async () => {
    if (!selectedTxForDispute || !disputeReason) return;
    const userId = user.email || user.userId || 'guest';
    try {
      const res = await fetch('/api/wallet/dispute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, txId: selectedTxForDispute, reason: disputeReason })
      });
      const data = await res.json();
      if (data.success) {
        showToast('Dispute request submitted for review.', 'success');
        setSelectedTxForDispute(null);
        setDisputeReason('');
        fetchWallet();
      }
    } catch {
      showToast('Could not submit dispute.', 'error');
    }
  };

  const handleSendGift = () => {
    if (!wallet || wallet.balance < selectedGiftType.price) {
      showToast("Insufficient wallet balance for this gift.", 'error');
      return;
    }
    setGiftAnimationActive(true);
    setTimeout(() => {
      setGiftAnimationActive(false);
      setShowGiftModal(false);
      showToast(`Sent ${selectedGiftType.name} to ${giftTargetName || 'Creator'}!`, 'success');
      fetchWallet();
    }, 1800);
  };

  const handleSubscribeCheckout = async () => {
    if (!subTargetCreator) return;
    const myId = user.email || user.userId || 'guest-user';
    const price = subPlanType === 'monthly' ? (subTargetCreator.monthlyPrice || 19.99) : (subTargetCreator.yearlyPrice || 149.99);
    try {
      const res = await fetch('/api/subscriptions/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: myId,
          creatorId: subTargetCreator.id,
          creatorName: subTargetCreator.name,
          plan: subPlanType,
          price,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Insufficient balance for subscription checkout.", 'error');
        return;
      }
      setCreators(prev => prev.map(c => c.id === subTargetCreator.id ? { ...c, isSubscribed: true } : c));
      if (firebaseUser) {
        syncSubscriptionToFirestore(firebaseUser, {
          creatorId: subTargetCreator.id,
          creatorName: subTargetCreator.name,
          plan: subPlanType,
          price,
          status: 'active',
          expiresAt: data.subscription?.expiresAt,
        }).catch(() => {});
      }
      setShowSubscriptionModal(false);
      showToast(`Subscribed to ${subTargetCreator.name} (${subPlanType.toUpperCase()})! TX: ${data.txId}`, 'success');
      fetchWallet();
      fetchSubscriptions();
    } catch {
      showToast('Failed to process subscription checkout', 'error');
    }
  };

  const handleCancelSubscription = async (subscriptionId: string, requestRefund: boolean) => {
    const myId = user.email || user.userId || 'guest-user';
    try {
      const res = await fetch('/api/subscriptions/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: myId, subscriptionId, requestRefund }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast(
          data.refunded
            ? `Subscription cancelled & 24h guarantee refund issued (${data.refundTxId}).`
            : 'Subscription renewal cancelled.',
          'success'
        );
        fetchWallet();
        fetchSubscriptions();
      }
    } catch {}
  };

  const handleLogout = async () => {
    cleanupWebRTC();
    stopAllLocalMedia();
    try {
      await signOutFirebase();
    } catch {}
    // Keep permanent User ID saved even on logout/revisit
    localStorage.setItem(
      'oriolivecall_permanent_id',
      JSON.stringify({ userId: user.userId, profileId: user.profileId })
    );
    localStorage.removeItem('oriolivecall_auth');
    localStorage.removeItem(GOOGLE_LOGIN_COMPLETED_KEY);
    try { sessionStorage.removeItem('oriolivecall_visit_google_prompted'); } catch {}
    setAuthStep('welcome');
    setShowAutoGooglePrompt(true);
    showToast('Logged out. Your permanent User ID remains saved.', 'info');
  };

  const handleAcceptGoogleCookies = () => {
    localStorage.setItem('oriolivecall_cookie_consent', 'accepted');
    localStorage.setItem('oriolivecall_age18_confirmed', 'true');
    localStorage.setItem('oriolivecall_guidelines_agreed', 'true');
    setCookie18Checked(true);
    setGoogle18Checked(true);
    setAgeLicenseAgreed(true);
    setGuidelinesAgreed(true);
    setCookieConsentStatus('accepted');
    setCookieConsentOpen(false);
    playCookieAcceptSound();
    showToast('Accepted: 18+ age confirmed, Website Guidelines & Google Cookies saved.', 'success');
  };

  const handleEssentialOnlyCookies = () => {
    localStorage.setItem('oriolivecall_cookie_consent', 'rejected');
    setCookieConsentStatus('rejected');
    setCookieConsentOpen(false);
    playCookieDeclineSound();
    showToast('Declined Google Cookies & Guidelines consent. Essential mode active.', 'info');
  };

  const handleResetCookies = () => {
    localStorage.removeItem('oriolivecall_cookie_consent');
    setCookieConsentStatus(null);
    setCookieConsentOpen(true);
    showToast('Google Cookies & Auth notification opened.', 'info');
  };

  const handleStartReferenceChat = (payload: ReferenceLoginStartPayload) => {
    const mappedGender: 'girls' | 'boys' | 'other' =
      payload.userGender === 'female' ? 'girls' : payload.userGender === 'other' ? 'other' : 'boys';
    const hasFemale = payload.targetPrefs.includes('females');
    const hasMale = payload.targetPrefs.includes('males');
    const hasEveryone =
      payload.targetPrefs.includes('everyone') ||
      (hasFemale && hasMale) ||
      payload.targetPrefs.length === 0;
    const mappedTarget: 'girls' | 'boys' | 'any' = hasEveryone ? 'any' : hasFemale ? 'girls' : 'boys';

    const resolvedName = payload.userName?.trim() || user.name || 'Guest User';
    setUser((prev) => {
      const next = {
        ...prev,
        name: resolvedName,
        gender: mappedGender,
        age: payload.userAge,
        verified: true,
      };
      localStorage.setItem('oriolivecall_user', JSON.stringify(next));
      return next;
    });
    const canonicalGender = toCanonicalUserGender(mappedGender);
    const canonicalTarget = toCanonicalTargetGender(mappedTarget);
    try {
      localStorage.setItem('orio_user_gender', canonicalGender);
      sessionStorage.setItem('orio_user_gender', canonicalGender);
      localStorage.setItem('orio_target_gender', canonicalTarget);
      sessionStorage.setItem('orio_target_gender', canonicalTarget);
    } catch {}
    setPreferences((prev) => ({
      ...prev,
      targetGender: mappedTarget,
    }));
    localStorage.setItem('oriolivecall_auth', 'authenticated');
    setAuthStep('authenticated');
    const selectedCallMode: 'video' | 'audio' = payload.callMode === 'audio' ? 'audio' : 'video';
    try {
      sessionStorage.setItem('oriolivecall_intended_call_mode', selectedCallMode);
      localStorage.setItem(CALL_PAGE_LOCK_KEY, '1');
    } catch {}
    setCallPageMode('free_connect');
    setShowReferenceLoginModal(false);
    setActiveTab('chat');
    startMatchingWithOverrides({
      name: resolvedName,
      gender: mappedGender,
      targetGender: mappedTarget,
      callMode: selectedCallMode,
    });
  };

  const confirmExitCallPage = useCallback(() => {
    setShowExitCallConfirm(false);
    cleanupWebRTC();
    stopAllLocalMedia();
    setCallMusicStopSignal((n) => n + 1);
    setShowCallMusicDrawer(false);
    if (socket) {
      if (chatState === 'searching') {
        socket.emit('leave-queue');
      } else if (chatState === 'connected' || chatState === 'reconnecting' || chatState === 'confirming') {
        socket.emit('end-call');
      }
    }
    setProposedMatch(null);
    setActiveSessionId(null);
    setPartnerInfo(null);
    setChatState('idle');
    wantsVideoFullscreenRef.current = false;
    callPageLockedRef.current = false;
    freeVideoSkipCountRef.current = 0;
    setSocialBarAdUnlocked(false);
    setIsFullscreen(false);
    try {
      localStorage.removeItem(CALL_PAGE_LOCK_KEY);
      localStorage.removeItem(CALL_VIDEO_FS_KEY);
      sessionStorage.removeItem('oriolivecall_session_state_v1');
      sessionStorage.removeItem('oriolivecall_intended_call_mode');
    } catch {}
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    const prevTab = tabHistoryRef.current.pop();
    const targetTab: OrioTabId = prevTab && prevTab !== 'chat' ? prevTab : 'home';
    activeTabRef.current = targetTab;
    skipHistoryPushRef.current = true;
    setActiveTabRaw(targetTab);
    try {
      const basePath = window.location.pathname === PRIVACY_PAGE_PATH ? '/' : window.location.pathname;
      window.history.replaceState(
        { orioTab: targetTab },
        '',
        targetTab === 'privacy-policy'
          ? `${basePath}${window.location.search}${PRIVACY_PAGE_HASH}`
          : `${basePath}${window.location.search}`
      );
    } catch {}
    setTimeout(() => {
      skipHistoryPushRef.current = false;
    }, 0);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [socket, chatState, stopAllLocalMedia]);

  const requestExitCallPage = useCallback(() => {
    // Ignore delayed/ghost taps right after closing an ad overlay or returning from an ad tab
    if (Date.now() - lastAdReturnAtRef.current < 900) {
      return;
    }
    setShowExitCallConfirm(true);
  }, []);

  const handleGoBack = useCallback(() => {
    if (navOpen) {
      setNavOpen(false);
      return;
    }
    if (showGoogleAccountModal) {
      setShowGoogleAccountModal(false);
      return;
    }
    if (showAutoGooglePrompt) {
      setShowAutoGooglePrompt(false);
      return;
    }
    if (showFloatingSecurityWidget) {
      setShowFloatingSecurityWidget(false);
      return;
    }
    if (selectedProfileForModal) {
      setSelectedProfileForModal(null);
      return;
    }
    if (reportModalTarget) {
      setReportModalTarget(null);
      return;
    }
    if (showReferenceLoginModal) {
      setShowReferenceLoginModal(false);
      return;
    }
    if (activeTabRef.current === 'chat') {
      requestExitCallPage();
      return;
    }
    const prevTab = tabHistoryRef.current.pop();
    const nextTab = prevTab || 'home';
    skipHistoryPushRef.current = true;
    setActiveTabRaw(nextTab);
    try {
      if (typeof window !== 'undefined') {
        const basePath = window.location.pathname === PRIVACY_PAGE_PATH ? '/' : window.location.pathname;
        window.history.replaceState(
          { orioTab: nextTab },
          '',
          nextTab === 'privacy-policy'
            ? `${basePath}${window.location.search}${PRIVACY_PAGE_HASH}`
            : `${basePath}${window.location.search}`
        );
      }
    } catch {}
    setTimeout(() => {
      skipHistoryPushRef.current = false;
    }, 0);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [
    navOpen,
    showGoogleAccountModal,
    showAutoGooglePrompt,
    showFloatingSecurityWidget,
    selectedProfileForModal,
    reportModalTarget,
    showReferenceLoginModal,
    requestExitCallPage,
  ]);

  // Keep refs synchronized so event listeners never read stale closures
  useEffect(() => {
    activeTabRef.current = activeTab;
    callPageLockedRef.current = activeTab === 'chat';
  }, [activeTab]);

  useEffect(() => {
    hasActiveCallRef.current =
      Boolean(activeInstagramCall) ||
      chatState === 'connected' ||
      chatState === 'reconnecting' ||
      chatState === 'searching' ||
      chatState === 'confirming' ||
      chatState === 'ai-talking';
  }, [activeInstagramCall, chatState]);

  const handleOrioAiAction = useCallback(
    (action: OrioUiAction, rawUserText?: string) => {
      if (action.type === 'navigate') {
        const sub = action.subMode;
        if (action.tab === 'chat' && (sub === 'audio' || sub === 'video')) {
          // Navigate safely to Audio Call or Video Call view inside app — NEVER trigger Smart Link or Push ads
          try {
            sessionStorage.setItem('oriolivecall_intended_call_mode', sub);
            localStorage.setItem(CALL_PAGE_LOCK_KEY, '1');
          } catch {}
          setCallPageMode('free_connect');
          setActiveTab('chat');
          if (sub === 'audio' && isCameraOn) {
            void toggleCamera();
          } else if (sub === 'video' && !isCameraOn) {
            void toggleCamera();
          }
          showToast(
            sub === 'audio' ? 'Opened Audio Call view' : 'Opened Video Call view',
            'success'
          );
          return;
        }
        if (sub === 'call_logs' || action.tab === 'call_logs') {
          setActiveTab('messages');
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('orio-ai-open-call-logs'));
          }, 80);
          return;
        }
        if (sub === 'ringtone_picker' || action.tab === 'ringtone_picker') {
          if (activeInstagramCall) {
            window.dispatchEvent(
              new CustomEvent('orio-ai-call-control', {
                detail: { control: 'open-ringtone-picker' },
              })
            );
          } else {
            setActiveTab('settings');
            window.setTimeout(() => {
              document.getElementById('orio-ringtone-picker')?.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
              });
            }, 140);
          }
          return;
        }
        setActiveTab(action.tab as OrioTabId);
        return;
      }

      if (action.type === 'theme') {
        setThemeMode((prev) => {
          if (action.mode === 'light') return 'light';
          if (action.mode === 'dark') return 'dark';
          return prev === 'dark' ? 'light' : 'dark';
        });
        showToast(
          action.mode === 'light'
            ? 'Light Mode enabled'
            : action.mode === 'dark'
            ? 'Dark Mode enabled'
            : 'Theme switched',
          'success'
        );
        return;
      }

      if (action.type === 'media') {
        if (activeInstagramCall) {
          window.dispatchEvent(
            new CustomEvent('orio-ai-call-control', { detail: { control: action.control } })
          );
          return;
        }
        if (action.control === 'mute' && isMicOn) void toggleMic();
        else if (action.control === 'unmute' && !isMicOn) void toggleMic();
        else if (action.control === 'toggle-mute') void toggleMic();
        else if (action.control === 'camera-off' && isCameraOn) void toggleCamera();
        else if (action.control === 'camera-on' && !isCameraOn) void toggleCamera();
        else if (action.control === 'toggle-camera') void toggleCamera();
        return;
      }

      if (action.type === 'open_multi_select') {
        setActiveTab('messages');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('orio-ai-open-multi-select'));
        }, 80);
        showToast('Opened Multi-Select toolbar', 'success');
        return;
      }

      if (action.type === 'open_ringtone_picker') {
        if (activeInstagramCall) {
          window.dispatchEvent(
            new CustomEvent('orio-ai-call-control', {
              detail: { control: 'open-ringtone-picker' },
            })
          );
        } else {
          setActiveTab('settings');
          window.setTimeout(() => {
            document.getElementById('orio-ringtone-picker')?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            });
          }, 140);
        }
        return;
      }

      if (action.type === 'fill_field') {
        const val = action.value.trim();
        if (!val) return;
        if (action.field === 'friend_search' || action.field === 'search') {
          setActiveTab('messages');
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('orio-ai-fill-search', {
                detail: { target: 'friend_search', value: val },
              })
            );
          }, 80);
        } else if (action.field === 'profile_search') {
          setActiveTab('profile');
          void searchProfilesDirectory(val);
        } else if (action.field === 'direct_friend_id') {
          setCallPageMode('private_friend');
          setDirectFriendIdInput(val);
          setActiveTab('chat');
        } else if (action.field === 'display_name') {
          setUser((prev) => {
            const next = { ...prev, name: val };
            try {
              localStorage.setItem('oriolivecall_user', JSON.stringify(next));
            } catch {}
            return next;
          });
          showToast(`Display name updated to ${val}`, 'success');
        }
        return;
      }

      if (action.type === 'close_page') {
        // Strict safety guard: only attempt closing if user explicitly commanded closing the page
        if (!rawUserText || !isExplicitClosePageCommand(rawUserText)) {
          return;
        }
        const closed = attemptExplicitPageCloseSafely();
        if (!closed) {
          showToast(
            lang === 'bn'
              ? 'ব্রাউজারের নিরাপত্তার কারণে এই ট্যাবটি স্ক্রিপ্ট দিয়ে বন্ধ করা যায়নি—আপনার কল ও সেশন নিরাপদ আছে।'
              : 'Browser security blocked closing this tab automatically — your active session stays safe.',
            'info'
          );
        }
      }
    },
    [
      activeInstagramCall,
      isCameraOn,
      isMicOn,
      lang,
      searchProfilesDirectory,
      setActiveTab,
      showToast,
      toggleCamera,
      toggleMic,
    ]
  );

  // Persist active UI/call room state across sessionStorage, localStorage, and URL hash
  // so closing an ad, reloading, or pressing Back never drops the Free Video Connect page.
  useEffect(() => {
    try {
      const intendedCallMode =
        sessionStorage.getItem('oriolivecall_intended_call_mode') === 'audio' ? 'audio' : 'video';
      sessionStorage.setItem(
        'oriolivecall_session_state_v1',
        JSON.stringify({
          activeTab,
          callPageMode,
          callMode: intendedCallMode,
          chatState,
          hasActiveDirectCall: Boolean(activeInstagramCall),
          savedAt: Date.now(),
        })
      );
      localStorage.setItem(CALL_PAGE_MODE_KEY, callPageMode);
      if (activeTab === 'chat') {
        localStorage.setItem(CALL_PAGE_LOCK_KEY, '1');
      }
    } catch {}
  }, [activeTab, callPageMode, chatState, activeInstagramCall]);

  // Lock viewport strictly to 100vw x 100dvh ONLY on the dedicated Free Video Call page,
  // preserving the exact original Homepage layout and natural scrolling on all other pages.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('orio-call-fullscreen', activeTab === 'chat');
    if (activeTab === 'chat' && typeof window !== 'undefined') {
      try {
        if (window.location.hash !== CALL_PAGE_HASH) {
          window.history.replaceState({ orioTab: 'chat', liveCallLocked: true }, '', CALL_PAGE_HASH);
        }
        // Double history sentinel so even a double Back triggered by an ad keeps the call page open
        window.history.pushState({ orioTab: 'chat', liveCallLocked: true, guard: 1 }, '', CALL_PAGE_HASH);
      } catch {}
    } else {
      wantsVideoFullscreenRef.current = false;
      setIsFullscreen(false);
    }
    return () => {
      document.documentElement.classList.remove('orio-call-fullscreen');
    };
  }, [activeTab]);

  // Safe first-gesture fullscreen trigger on the Free Video Connect page (silent no-op on iOS Safari)
  useEffect(() => {
    if (activeTab !== 'chat') return;
    const handleFirstTap = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea, iframe')) return;
      void tryRequestAppFullscreen();
    };
    window.addEventListener('pointerdown', handleFirstTap, { once: true, passive: true });
    return () => window.removeEventListener('pointerdown', handleFirstTap);
  }, [activeTab]);

  // Keep active call page & fullscreen intact across ads, focus switches, bfcache, hash changes, and Back
  useEffect(() => {
    const restoreSessionOnReturn = () => {
      try {
        const isLockedByStorage = localStorage.getItem(CALL_PAGE_LOCK_KEY) === '1';
        const isLockedByHash = typeof window !== 'undefined' && window.location.hash === CALL_PAGE_HASH;
        const saved = sessionStorage.getItem('oriolivecall_session_state_v1');
        const parsed = saved
          ? (JSON.parse(saved) as {
              activeTab?: OrioTabId;
              callPageMode?: 'free_connect' | 'private_friend';
            })
          : null;

        if (isLockedByStorage || isLockedByHash || parsed?.activeTab === 'chat') {
          if (activeTabRef.current !== 'chat') {
            setActiveTabRaw('chat');
          }
          if (typeof document !== 'undefined') {
            document.documentElement.classList.add('orio-call-fullscreen');
          }
          if (typeof window !== 'undefined' && window.location.hash !== CALL_PAGE_HASH) {
            window.history.replaceState({ orioTab: 'chat', liveCallLocked: true }, '', CALL_PAGE_HASH);
          }
          if (localStorage.getItem(CALL_VIDEO_FS_KEY) === '1') {
            wantsVideoFullscreenRef.current = true;
            setIsFullscreen(true);
          }
        } else if (
          typeof window !== 'undefined' &&
          (window.location.pathname === PRIVACY_PAGE_PATH || window.location.hash === PRIVACY_PAGE_HASH)
        ) {
          if (activeTabRef.current !== 'privacy-policy') {
            setActiveTabRaw('privacy-policy');
          }
        } else if (parsed?.activeTab && activeTabRef.current === 'home' && parsed.activeTab !== 'home') {
          setActiveTabRaw(parsed.activeTab);
        }

        const savedMode = localStorage.getItem(CALL_PAGE_MODE_KEY);
        if (savedMode === 'private_friend' || savedMode === 'free_connect') {
          setCallPageMode(savedMode);
        } else if (parsed?.callPageMode) {
          setCallPageMode(parsed.callPageMode);
        }
      } catch {}

      unlockAudioEngine();
      if (socket && !socket.connected) {
        try {
          socket.connect();
        } catch {}
      }
      if (localVideoRef.current && localVideoRef.current.paused && localVideoRef.current.srcObject) {
        localVideoRef.current.play().catch(() => {});
      }
      if (remoteVideoRef.current && remoteVideoRef.current.paused && remoteVideoRef.current.srcObject) {
        remoteVideoRef.current.play().catch(() => {});
      }
    };

    const orioRecoverView = () => {
      try {
        if (typeof document !== 'undefined') {
          const rootEl = document.getElementById('root');
          const mainEl = document.querySelector('main');
          const callShells = Array.from(
            document.querySelectorAll<HTMLElement>('.orio-call-shell, .orio-scroll-container')
          );
          const targets: HTMLElement[] = [
            document.documentElement,
            document.body,
            ...(rootEl ? [rootEl] : []),
            ...(mainEl instanceof HTMLElement ? [mainEl] : []),
            ...callShells,
          ];
          for (const el of targets) {
            if (el.style.opacity === '0') el.style.removeProperty('opacity');
            if (el.style.display === 'none') el.style.removeProperty('display');
            if (el.style.visibility === 'hidden') el.style.removeProperty('visibility');
            if (el.style.pointerEvents === 'none') el.style.removeProperty('pointer-events');
            if (el.style.height === '0px') el.style.removeProperty('height');
          }
        }
      } catch {}
      restoreSessionOnReturn();
    };

    try {
      (window as Window & { orioRecoverView?: () => void }).orioRecoverView = orioRecoverView;
    } catch {}

    const onVisibilityChange = () => {
      lastAdReturnAtRef.current = Date.now();
      if (document.visibilityState === 'visible') {
        orioRecoverView();
      }
    };
    const onWindowFocus = () => {
      lastAdReturnAtRef.current = Date.now();
      orioRecoverView();
    };
    const onWindowBlur = () => {
      lastAdReturnAtRef.current = Date.now();
    };
    const onPageShow = () => {
      lastAdReturnAtRef.current = Date.now();
      orioRecoverView();
    };
    const onViewportResize = () => {
      orioRecoverView();
    };
    const onHashChange = () => {
      if (callPageLockedRef.current && window.location.hash !== CALL_PAGE_HASH) {
        try {
          window.history.replaceState({ orioTab: 'chat', liveCallLocked: true }, '', CALL_PAGE_HASH);
        } catch {}
      } else if (
        !callPageLockedRef.current &&
        (window.location.pathname === PRIVACY_PAGE_PATH || window.location.hash === PRIVACY_PAGE_HASH)
      ) {
        setActiveTabRaw('privacy-policy');
        return;
      }
      orioRecoverView();
    };

    const onPopState = () => {
      let lockedByStorage = false;
      try {
        lockedByStorage = localStorage.getItem(CALL_PAGE_LOCK_KEY) === '1';
      } catch {}
      const stayInCallPage =
        lockedByStorage ||
        callPageLockedRef.current ||
        activeTabRef.current === 'chat' ||
        hasActiveCallRef.current;

      if (stayInCallPage) {
        lastAdReturnAtRef.current = Date.now();
        // Never kick users out of the dedicated Video Call page on browser Back or ads —
        // only leave when the user explicitly confirms Exit!
        try {
          window.history.pushState({ orioTab: 'chat', liveCallLocked: true }, '', CALL_PAGE_HASH);
        } catch {}
        orioRecoverView();
        return;
      }

      if (
        typeof window !== 'undefined' &&
        (window.location.pathname === PRIVACY_PAGE_PATH || window.location.hash === PRIVACY_PAGE_HASH)
      ) {
        skipHistoryPushRef.current = true;
        setActiveTabRaw('privacy-policy');
        setTimeout(() => {
          skipHistoryPushRef.current = false;
        }, 0);
        return;
      }

      const prevTab = tabHistoryRef.current.pop();
      skipHistoryPushRef.current = true;
      setActiveTabRaw(prevTab || 'home');
      setTimeout(() => {
        skipHistoryPushRef.current = false;
      }, 0);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (callPageLockedRef.current || hasActiveCallRef.current) {
          // Do not close the dedicated call page via Escape key (ads also trigger Escape)
          lastAdReturnAtRef.current = Date.now();
          return;
        }
        handleGoBack();
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('resize', onViewportResize);
    window.addEventListener('hashchange', onHashChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('keydown', onKeyDown);
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (vv) {
      vv.addEventListener('resize', onViewportResize);
      vv.addEventListener('scroll', onViewportResize);
    }
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('hashchange', onHashChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown);
      if (vv) {
        vv.removeEventListener('resize', onViewportResize);
        vv.removeEventListener('scroll', onViewportResize);
      }
      try {
        delete (window as Window & { orioRecoverView?: () => void }).orioRecoverView;
      } catch {}
    };
  }, [handleGoBack, socket]);

  // PREMIUM COLOR-ANIMATED SPLASH LOADING SCREEN (Strictly clipped transparent logo, vibrant ambient aura)
  if (isInitializing) {
    return (
      <div className="fixed inset-0 z-50 bg-[#F8FAFC] dark:bg-[#020617] overflow-hidden flex flex-col items-center justify-center p-6 transition-colors">
        {/* Vibrant GPU-accelerated aurora color backdrop (far outside logo contour) */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-24 -left-24 w-80 h-80 sm:w-[28rem] sm:h-[28rem] rounded-full bg-violet-500/25 dark:bg-violet-600/30 blur-3xl animate-splash-aurora-1" />
          <div className="absolute -bottom-28 -right-20 w-80 h-80 sm:w-[30rem] sm:h-[30rem] rounded-full bg-cyan-400/25 dark:bg-cyan-500/25 blur-3xl animate-splash-aurora-2" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 sm:w-[26rem] sm:h-[26rem] rounded-full bg-pink-400/20 dark:bg-fuchsia-600/20 blur-3xl animate-splash-aurora-3" />
        </div>

        {/* Center orbital stage (rings sit cleanly outside the strictly clipped logo) */}
        <div className="relative flex items-center justify-center w-44 h-44 sm:w-52 sm:h-52">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full p-[2.5px] opacity-85 splash-conic-ring animate-splash-ring"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-3 rounded-full border border-dashed border-violet-500/35 dark:border-cyan-400/35 animate-splash-ring-reverse"
          />
          <div className="relative flex items-center justify-center w-28 h-28 sm:w-32 sm:h-32 overflow-hidden bg-transparent border-0 shadow-none animate-splash-core">
            <BrandMark
              size="xl"
              alt="OrioLiveCall"
              animated={true}
            />
          </div>
        </div>

        {/* Animated gradient wordmark, status pill, and multi-tone shimmer progress bar */}
        <div className="relative z-10 mt-7 flex flex-col items-center gap-4 animate-splash-fade-up bg-transparent">
          <div className="text-center space-y-2 bg-transparent">
            <div className="text-3xl sm:text-[34px] font-black font-['Outfit','Plus_Jakarta_Sans',sans-serif] tracking-[-0.03em] bg-gradient-to-r from-violet-700 via-fuchsia-600 to-cyan-600 dark:from-violet-300 dark:via-pink-300 dark:to-cyan-300 bg-clip-text text-transparent animate-splash-gradient-text">
              {t.brand}
            </div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-white/[0.08] border border-slate-200 dark:border-white/15 shadow-sm">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-bold text-[#0F172A] dark:text-slate-100 tracking-wide">
                {lang === 'bn' ? 'লাইভ সংযোগ প্রস্তুত হচ্ছে...' : 'Preparing your live space...'}
              </span>
              <span className="inline-flex items-center gap-1 ml-0.5" aria-hidden="true">
                <span className="w-1.5 h-1.5 rounded-full bg-violet-600 dark:bg-violet-400 animate-splash-dot-1" />
                <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-500 dark:bg-pink-400 animate-splash-dot-2" />
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 dark:bg-cyan-400 animate-splash-dot-3" />
              </span>
            </div>
          </div>

          <div className="relative w-56 sm:w-64 h-1.5 rounded-full bg-slate-200/90 dark:bg-white/[0.1] overflow-hidden shadow-inner">
            <div className="absolute inset-y-0 left-0 w-3/5 rounded-full bg-gradient-to-r from-violet-600 via-fuchsia-500 to-cyan-500 animate-splash-shimmer" />
          </div>
          <p className="text-[11px] font-semibold text-[#334155] dark:text-slate-300 tracking-wide">
            {lang === 'bn' ? 'ফ্রি এইচডি ভিডিও ও ভয়েস কলিং' : 'Free HD Global Video & Voice Calling'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] min-h-[100vh] flex-1 w-full max-w-full overflow-x-hidden bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col selection:bg-purple-600 selection:text-white transition-colors duration-200 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      
      {/* NON-BLOCKING TOAST NOTIFICATION */}
      {toast && (
        <div className={`fixed top-20 right-6 z-[70] max-w-sm px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl flex items-center gap-3 animate-in fade-in slide-in-from-top-2 duration-200 ${
          toast.type === 'error'
            ? 'bg-rose-950/90 border-rose-500/50 text-rose-200'
            : toast.type === 'success'
            ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
            : 'bg-slate-900/95 border-purple-500/50 text-slate-100'
        }`}>
          <span className="text-xs font-medium flex-1">{toast.message}</span>
          <button onClick={() => setToast(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TOP BAR & UNIFIED MOBILE/DESKTOP NAVIGATION INTERFACE (Identical on PC & phone) */}
      <header ref={headerRef} className="flex flex-col gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] border-b border-[var(--border-subtle)] dark:border-white/[0.08] bg-white/95 dark:bg-[#05060f]/88 backdrop-blur-xl sticky top-0 z-50 shadow-[0_8px_30px_-18px_rgba(0,0,0,0.2)] dark:shadow-[0_8px_30px_-18px_rgba(0,0,0,0.85)] transition-colors duration-200">
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0 max-w-5xl mx-auto w-full">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0 relative z-10">
            {activeTab !== 'home' && (
              <button
                type="button"
                onClick={handleGoBack}
                className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] border border-slate-200 dark:border-white/[0.1] text-slate-800 dark:text-slate-100 text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                aria-label="Go Back"
                title="Go Back / ফিরে যান"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-violet-600 dark:text-violet-300" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            <button
              onClick={() => setNavOpen(!navOpen)}
              className="flex items-center gap-2 sm:gap-2.5 group focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-xl px-1 py-0.5 shrink-0 bg-transparent whitespace-nowrap"
              aria-label="Toggle Navigation Menu"
            >
              <BrandMark
                size="sm"
                alt="OrioLiveCall"
              />
              <div className="text-left shrink-0">
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-sm sm:text-[15px] font-extrabold font-['Outfit','Plus_Jakarta_Sans',sans-serif] tracking-tight text-[#0F172A] dark:text-white whitespace-nowrap shrink-0 leading-none">
                    OrioLiveCall
                  </span>
                  <span className="text-xs text-[#334155] dark:text-violet-300 group-hover:text-[#0F172A] dark:group-hover:text-white transition-colors shrink-0">
                    {navOpen ? <X className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </span>
                </div>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap lg:flex-nowrap justify-end ml-auto min-w-0">
            <div
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                !isBrowserOnline
                  ? 'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/70 dark:border-rose-500/45 dark:text-rose-300'
                  : socketConnected
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-500/40 dark:text-emerald-300'
                  : 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/60 dark:border-amber-500/40 dark:text-amber-300'
              }`}
              title={
                !isBrowserOnline
                  ? 'You are offline / আপনি অফলাইনে আছেন'
                  : socketConnected
                  ? 'Connected live / অনলাইন'
                  : 'Connecting to server / সংযোগ হচ্ছে'
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  !isBrowserOnline
                    ? 'bg-rose-400'
                    : socketConnected
                    ? 'bg-emerald-400 animate-pulse'
                    : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span>
                {!isBrowserOnline
                  ? lang === 'bn'
                    ? 'অফলাইন'
                    : 'Offline'
                  : socketConnected
                  ? lang === 'bn'
                    ? 'অনলাইন'
                    : 'Online'
                  : '...'}
              </span>
            </div>
            <div className="hidden sm:inline-flex shrink-0">
              <LiveActivityCounter lang={lang} />
            </div>
            <button
              onClick={() => { handleOpenFreeVideoConnect(); setCallPageMode('free_connect'); }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 via-pink-600 to-purple-600 hover:brightness-110 text-white text-[11px] font-bold shadow-lg shadow-purple-600/30 transition-all whitespace-nowrap cursor-pointer"
              title="Free Video Connect & Friend Calling / ফ্রি ভিডিও কল"
            >
              <Video className="w-3.5 h-3.5 animate-pulse text-white" />
              <span>Call</span>
            </button>
            <button
              type="button"
              onClick={() => void toggleCamera()}
              className={`p-1.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                isCameraOn
                  ? 'bg-emerald-600 border-emerald-500 text-white hover:bg-emerald-500'
                  : 'bg-slate-100 border-slate-300 text-[#0F172A] hover:bg-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isCameraOn ? 'Turn Camera OFF / ক্যামেরা বন্ধ করুন' : 'Turn Camera ON / ক্যামেরা চালু করুন'}
              aria-label={isCameraOn ? 'Turn Camera OFF' : 'Turn Camera ON'}
            >
              {isCameraOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void toggleMic()}
              className={`p-1.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                isMicOn
                  ? 'bg-emerald-600 border-emerald-500 text-white hover:bg-emerald-500'
                  : 'bg-slate-100 border-slate-300 text-[#0F172A] hover:bg-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isMicOn ? 'Mute Mic / মাইক বন্ধ করুন' : 'Unmute Mic / মাইক চালু করুন'}
              aria-label={isMicOn ? 'Mute Mic' : 'Unmute Mic'}
            >
              {isMicOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void switchCamera()}
              className="p-1.5 rounded-lg border transition-colors shrink-0 cursor-pointer bg-slate-100 border-slate-300 text-[#0F172A] hover:bg-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
              title={facingMode === 'user' ? 'Switch to Back Camera / পিছনের ক্যামেরা' : 'Switch to Front Camera / সামনের ক্যামেরা'}
              aria-label="Switch Front or Back Camera"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowCallMusicDrawer((prev) => !prev)}
              className={`relative p-1.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                callMusicPlaying || showCallMusicDrawer
                  ? 'bg-emerald-600 border-emerald-500 text-white'
                  : 'bg-slate-100 border-slate-300 text-[#0F172A] hover:bg-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800'
              }`}
              title="My Music & Ringtone Player (All Pages, No Ads)"
              aria-label="Open Music Player"
            >
              <Music className="w-3.5 h-3.5" />
              {callMusicPlaying && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setThemeMode((m) => (m === 'dark' ? 'light' : 'dark'))}
              className="p-1.5 rounded-lg border bg-slate-100 border-slate-300 text-amber-600 hover:bg-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-amber-300 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              title={themeMode === 'dark' ? 'Switch to Light Mode / লাইট মোড' : 'Switch to Dark Mode / ডার্ক মোড'}
              aria-label={themeMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={toggleSoundMuted}
              className={`p-1.5 rounded-lg border transition-colors shrink-0 ${
                soundMuted
                  ? 'bg-slate-100 border-[#CBD5E1] text-[#334155] hover:text-[#0F172A] dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50'
              }`}
              title={soundMuted ? 'Unmute app sounds / সাউন্ড চালু করুন' : 'Mute app sounds / সাউন্ড মিউট করুন'}
              aria-label={soundMuted ? 'Unmute app sounds' : 'Mute app sounds'}
            >
              {soundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            {authStep === 'authenticated' ? (
              <div className="flex items-center gap-1.5 sm:gap-2.5">
                <button
                  onClick={() => handleGoogleSignIn()}
                  className="flex items-center gap-1.5 sm:gap-2 text-left hover:opacity-85 transition-opacity"
                  title="Click to view or switch your Google ID"
                >
                  <img src={user.avatar} alt={user.name} className="w-8 h-8 rounded-full object-cover border border-purple-500 shrink-0" />
                  <div className="hidden md:block">
                    <div className="text-xs font-bold text-white leading-tight flex items-center gap-1">
                      <span>{user.name}</span>
                      <span title="Google Verified ID" className="inline-flex">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-purple-300">
                      {user.email ? `${user.email} • ` : ''}{user.profileId || user.userId}
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => setShowReferenceLoginModal(true)}
                  className="hidden sm:inline-flex px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 hover:border-pink-400 transition-colors whitespace-nowrap"
                >
                  Match Login
                </button>
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 transition-colors"
                  title="Logout"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold shadow-md transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  title="Sign in with Google ID / গুগল আইডি দিয়ে সাইন ইন"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span className="hidden sm:inline">Google Sign In</span>
                  <span className="sm:hidden">Google</span>
                </button>
                <button
                  onClick={() => setShowReferenceLoginModal(true)}
                  className="px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-[#f43f8e] hover:bg-[#db2777] rounded-lg shadow-lg shadow-pink-600/25 transition-all whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Unified Mobile + PC Quick Navigation Bar (Identical Interface on Phone & Desktop Browser) */}
        <nav
          aria-label="Primary Navigation"
          className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          <button
            onClick={() => setActiveTab('home')}
            className={`px-3 py-1.5 rounded-xl transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'home'
                ? 'bg-purple-600/15 dark:bg-purple-600/25 text-purple-900 dark:text-white font-bold border border-purple-400/50 dark:border-purple-500/40'
                : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            {t.navHome}
          </button>

          <button
            onClick={() => { handleOpenFreeVideoConnect(); fetchMyFriends(); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-purple-600 text-white font-bold shadow-lg shadow-purple-600/30'
                : 'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/30 hover:bg-purple-100 dark:hover:bg-purple-900/40 hover:text-purple-950 dark:hover:text-white'
            }`}
            title="Free Video Connect & Friend Video Call / ফ্রি ভিডিও কানেক্ট"
          >
            <Video className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
            <span>{t.navChat}</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
          </button>

          <button
            onClick={() => { setSelectedDmPeer(null); setActiveTab('messages'); fetchMessages(); fetchMyFriends(); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'messages'
                ? 'bg-pink-600 text-white font-bold shadow-lg shadow-pink-600/30'
                : 'text-pink-700 dark:text-pink-300 bg-pink-50 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-500/30 hover:bg-pink-100 dark:hover:bg-pink-900/40 hover:text-pink-950 dark:hover:text-white'
            }`}
            title="Live All-Users Chat Box & Direct Messaging / সবার লাইভ চ্যাট বক্স"
          >
            <MessageSquare className="w-3.5 h-3.5 text-pink-600 dark:text-pink-300" />
            <span>{t.navMessages}</span>
            {messageRequests.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-[9px] text-white font-bold">
                {messageRequests.length}
              </span>
            )}
          </button>

          <button
            onClick={() => { setActiveTab('friends'); fetchMyFriends(); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'friends'
                ? 'bg-purple-600/15 dark:bg-purple-600/25 text-purple-900 dark:text-white font-bold border border-purple-400/50 dark:border-purple-500/40'
                : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{t.navFriends}</span>
          </button>

          <button
            onClick={() => setActiveTab('profile')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'profile'
                ? 'bg-purple-600/15 dark:bg-purple-600/25 text-purple-900 dark:text-white font-bold border border-purple-400/50 dark:border-purple-500/40'
                : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <User className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
            <span>{t.navProfile}</span>
          </button>

          <button
            onClick={() => setNavOpen((v) => !v)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <span>More</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </nav>
      </header>

      {/* --- NAVIGATION DRAWER WITH SIDE-CLICK TO CLOSE --- */}
      {navOpen && (
        <div
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-slate-950/65 backdrop-blur-sm flex justify-start p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] p-5 rounded-3xl bg-white/95 dark:bg-[#070914]/94 backdrop-blur-2xl border border-slate-200 dark:border-white/[0.1] shadow-[0_24px_70px_-15px_rgba(0,0,0,0.35)] dark:shadow-[0_24px_70px_-15px_rgba(0,0,0,0.85)] space-y-2 animate-in fade-in slide-in-from-left-4 duration-200 max-h-[90vh] overflow-y-auto self-start"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <BrandMark size="xs" alt="OrioLiveCall" />
                <span className="text-xs font-bold font-['Outfit','Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-white tracking-tight">{t.brand}</span>
              </div>
              <button onClick={() => setNavOpen(false)} className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/[0.12] transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col space-y-1 text-xs">
              {[
                { id: 'home', label: t.navHome, icon: Home },
                { id: 'chat', label: t.navChat, icon: Video },
                { id: 'friends', label: t.navFriends, icon: UserPlus },
                { id: 'videos', label: t.navVideos, icon: Play },
                { id: 'community', label: t.navCommunity, icon: Users },
                { id: 'messages', label: t.navMessages, icon: MessageSquare },
                { id: 'creators', label: 'Discover Profiles', icon: Compass },
                { id: 'profile', label: t.navProfile, icon: User },
                { id: 'notifications', label: t.navNotifs, icon: Bell },
                { id: 'settings', label: t.navSettings, icon: SettingsIcon },
                { id: 'help', label: t.navHelp, icon: HelpIcon },
                { id: 'privacy-policy', label: 'Privacy & Google Cookies', icon: Shield },
                { id: 'terms', label: t.navTerms, icon: FileText },
                { id: 'guidelines', label: t.navGuidelines, icon: CheckCircle2 },
                { id: 'admin', label: t.navAdmin, icon: ShieldAlert },
              ].map(item => {
                const IconComp = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setNavOpen(false);
                      if (item.id === 'chat') {
                        handleOpenFreeVideoConnect();
                      } else {
                        setActiveTab(item.id as any);
                      }
                      if (item.id === 'admin') {
                        fetchModerationReports();
                        fetchPromotions();
                        fetchCallRatings();
                        fetchAdminUsers();
                      }
                      if (item.id === 'home') fetchPromotions();
                      if (item.id === 'friends') fetchMyFriends();
                      if (item.id === 'messages') { setSelectedDmPeer(null); fetchMessages(); fetchMyFriends(); }
                    }}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border font-semibold transition-all text-left cursor-pointer ${
                      activeTab === item.id
                        ? 'bg-purple-600 border-purple-700 text-white font-bold shadow-md'
                        : 'border-transparent text-[#0F172A] hover:bg-slate-100 hover:border-[#CBD5E1] dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:border-slate-700'
                    }`}
                  >
                    <IconComp
                      className={`w-4 h-4 shrink-0 ${
                        activeTab === item.id ? 'text-white' : 'text-purple-700 dark:text-purple-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <button
                onClick={() => { setNavOpen(false); handleLogout(); }}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent font-semibold text-rose-700 hover:bg-rose-50 hover:border-rose-200 dark:text-rose-400 dark:hover:bg-rose-950/40 transition-all text-left cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{t.navLogout}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA (Clicking empty side gutter on sub-pages goes back cleanly) */}
      <main
        onClick={(e) => {
          if (e.target === e.currentTarget && activeTab !== 'home' && activeTab !== 'chat') {
            handleGoBack();
          }
        }}
        className="orio-scroll-container flex-1 flex flex-col w-full min-w-0 min-h-0 pb-24"
      >
        
        {/* --- 1. HOME TAB WITH PERMANENT 16:9 PREVIEW, COOKIES UNDER PREVIEW, REFERENCE LOGIN, PRIVACY, BANNER & CAROUSEL --- */}
        {activeTab === 'home' && (
          <HomepageShowcaseSection
            lang={lang}
            promotions={promotions}
            isAdmin={true}
            firebaseUser={firebaseUser}
            authLoading={authLoading}
            userName={user.name}
            userGender={user.gender}
            userAge={user.age}
            userAvatar={user.avatar}
            currentUserId={user.email || user.userId || 'guest-user'}
            currentUserProfileId={user.profileId || 'ORI-100001'}
            targetGender={preferences.targetGender}
            cookieConsentStatus={cookieConsentStatus}
            cookie18Checked={cookie18Checked}
            guidelinesAgreed={guidelinesAgreed}
            onToggleCookie18={(checked) => {
              setCookie18Checked(checked);
              setGoogle18Checked(checked);
              setAgeLicenseAgreed(checked);
              if (checked) localStorage.setItem('oriolivecall_age18_confirmed', 'true');
              else localStorage.removeItem('oriolivecall_age18_confirmed');
            }}
            onToggleGuidelines={(checked) => {
              setGuidelinesAgreed(checked);
              if (checked) localStorage.setItem('oriolivecall_guidelines_agreed', 'true');
              else localStorage.removeItem('oriolivecall_guidelines_agreed');
            }}
            onAcceptGoogleCookies={handleAcceptGoogleCookies}
            onEssentialOnlyCookies={handleEssentialOnlyCookies}
            onResetCookies={handleResetCookies}
            onGoogleSignIn={handleGoogleSignIn}
            onStartReferenceChat={handleStartReferenceChat}
            onOpenPrivateMessageWithPeer={(peerId) => {
              setSelectedDmPeer(peerId);
              setActiveTab('messages');
              fetchMessages();
              fetchMyFriends();
            }}
            onStartDirectCall={(peerId, peerName, callType, peerProfileId, peerAvatar) => {
              startDirectCall(peerId, peerName, callType || 'video', peerProfileId, peerAvatar);
            }}
            onNavigateTab={(tab) => {
              setActiveTab(tab as any);
              if (tab === 'admin') {
                fetchModerationReports();
                fetchPromotions();
                fetchAdminUsers();
              }
              if (tab === 'friends') fetchMyFriends();
              if (tab === 'messages') { fetchMessages(); fetchMyFriends(); }
            }}
            onStartAiTalk={startAiGlobalCall}
            showToast={showToast}
          />
        )}

        {/* --- 2. DEDICATED FULLSCREEN CALLING PAGE (FREE VIDEO CONNECT & PRIVATE FRIEND CALL) --- */}
        {activeTab === 'chat' && (
          <div className="orio-call-shell orio-scroll-container keep-dark fixed inset-0 z-[60] w-full min-h-[100dvh] h-[100dvh] overflow-y-auto overflow-x-hidden overscroll-none bg-slate-950 text-white flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
            <SocialBarAdLoader
              active={callPageMode === 'free_connect'}
              unlocked={socialBarAdUnlocked}
              triggerCount={freeVideoAdTriggerCount}
            />
            {/* Top Bar: Explicit Exit Call + Switcher (Free Video Connect vs Private Friend Call) */}
            <div className="sticky top-0 z-40 bg-slate-950/95 backdrop-blur-xl border-b border-slate-800/90 px-3 sm:px-6 py-2.5 overflow-visible">
              <div className="max-w-7xl mx-auto w-full min-w-0 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={requestExitCallPage}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-rose-600/80 border border-slate-700 hover:border-rose-500 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                    title="Back to Homepage / হোমপেজে ফিরে যান"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>

                  <div className="hidden sm:flex items-center gap-1.5 pr-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-xs font-extrabold tracking-tight text-white">Live Connect</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCallPageMode('free_connect')}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      callPageMode === 'free_connect'
                        ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    <Video className="w-4 h-4 text-purple-300" />
                    <span>Free Video Connect</span>
                    <span className="hidden sm:inline text-[10px] text-purple-200 font-normal">/ ফ্রি ভিডিও কানেক্ট</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      freeVideoSkipCountRef.current = 0;
                      setSocialBarAdUnlocked(false);
                      setCallPageMode('private_friend');
                      fetchMyFriends();
                    }}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      callPageMode === 'private_friend'
                        ? 'bg-gradient-to-r from-pink-600 to-purple-600 text-white shadow-lg shadow-pink-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    <PhoneCall className="w-4 h-4 text-pink-300" />
                    <span>Private Friend Call</span>
                    <span className="hidden sm:inline text-[10px] text-pink-200 font-normal">/ ফ্রেন্ড প্রাইভেট কল</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setActiveTab('messages'); fetchMessages(); fetchMyFriends(); }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-950/40 border border-pink-500/30 text-pink-300 hover:text-white text-xs font-semibold cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Open Messaging</span>
                  </button>
                </div>
              </div>
            </div>

            {callPageMode === 'private_friend' ? (
              <div className="max-w-7xl mx-auto w-full p-4 sm:p-6 space-y-6 flex-1">
                {/* Header Banner */}
                <div className="p-6 rounded-3xl bg-gradient-to-r from-purple-950/80 via-slate-900 to-pink-950/80 border border-purple-500/40 shadow-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-pink-400 font-bold text-xs uppercase tracking-wider">
                        <PhoneCall className="w-4 h-4" />
                        <span>Private Friend Calling &amp; Video Chat</span>
                      </div>
                      <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                        Call Any Friend 1-on-1 Directly &amp; Privately
                      </h2>
                      <p className="text-xs text-slate-300 max-w-2xl">
                        Start an instant private HD video call or audio call with your friends. Dial any friend's Profile ID or pick from your verified friends list.
                      </p>
                      <p className="text-[11px] text-purple-300">
                        বাংলা: বন্ধুদের সাথে যেকোনো সময় সম্পূর্ণ ফ্রি ও প্রাইভেট ১:১ ভিডিও এবং অডিও কল করুন।
                      </p>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-purple-500/30 text-right space-y-1">
                      <div className="text-[10px] text-slate-400">Your Shareable Profile ID:</div>
                      <div className="text-sm font-mono font-bold text-purple-300 flex items-center justify-end gap-1.5">
                        <span>{user.profileId || user.userId}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(user.profileId || user.userId);
                            showToast('Profile ID copied to clipboard!', 'success');
                          }}
                          className="px-2 py-0.5 rounded bg-purple-600/30 text-[10px] text-purple-200 hover:bg-purple-600"
                          title="Copy Profile ID"
                        >
                          Copy
                        </button>
                      </div>
                      <div className="text-[9px] text-emerald-400">100% Free Direct Calling</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left Column: Direct Profile ID Dialer */}
                  <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-4">
                    <div className="flex items-center gap-2 text-purple-400 font-bold text-xs uppercase tracking-wider">
                      <PhoneForwarded className="w-4 h-4" />
                      <span>Direct Profile ID Dialer / সরাসরি কল</span>
                    </div>

                    <p className="text-xs text-slate-400">
                      Enter any friend's Profile ID (e.g. <span className="font-mono text-purple-300 font-bold">ORI-100001</span>) or username to ring them immediately.
                    </p>

                    <div className="space-y-3">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                          Friend's Profile ID / Username:
                        </label>
                        <input
                          type="text"
                          value={directFriendIdInput}
                          onChange={(e) => setDirectFriendIdInput(e.target.value)}
                          placeholder="e.g. ORI-100001 or friend_username"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs font-mono focus:outline-none focus:border-purple-500"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleLaunchPrivateFriendCall(directFriendIdInput, directFriendIdInput, 'video')}
                          className="py-3 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-purple-600/25 transition-all"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Video Call</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleLaunchPrivateFriendCall(directFriendIdInput, directFriendIdInput, 'audio')}
                          className="py-3 px-3 rounded-xl bg-emerald-600/20 border border-emerald-500/50 hover:bg-emerald-600/35 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>Audio Call</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const cleanId = directFriendIdInput.trim();
                          if (!cleanId) {
                            showToast('Please enter a friend Profile ID or username.', 'error');
                            return;
                          }
                          setSelectedDmPeer(cleanId);
                          setActiveTab('messages');
                          fetchMessages();
                          fetchMyFriends();
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-all"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-pink-400" />
                        <span>Open Private Chat Thread</span>
                      </button>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-purple-950/20 border border-purple-500/20 text-[11px] text-purple-200 space-y-1">
                      <div className="font-bold flex items-center gap-1 text-emerald-300">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Private &amp; Mutual Consent Call</span>
                      </div>
                      <p className="text-slate-400 text-[10px]">
                        Calls require mutual acceptance before camera stream begins. 100% peer-to-peer encrypted.
                      </p>
                    </div>
                  </div>

                  {/* Right 2 Columns: Friends List Direct Calling Cards */}
                  <div className="lg:col-span-2 p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-4 flex flex-col">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <div className="flex items-center gap-2 text-white font-bold text-sm">
                        <Users className="w-4 h-4 text-purple-400" />
                        <span>Your Friends ({myFriendsList.length}) / ফ্রেন্ডস লিস্ট</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => { setActiveTab('friends'); fetchMyFriends(); }}
                        className="text-xs text-purple-400 hover:text-purple-300 hover:underline flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Find More Friends</span>
                      </button>
                    </div>

                    {myFriendsList.length === 0 ? (
                      <div className="p-8 rounded-2xl bg-slate-950/60 border border-slate-800/80 text-center space-y-3 my-auto">
                        <div className="w-12 h-12 rounded-full bg-purple-950/60 border border-purple-500/30 flex items-center justify-center mx-auto text-purple-400">
                          <Users className="w-6 h-6" />
                        </div>
                        <h4 className="text-sm font-bold text-white">No Friends Added Yet</h4>
                        <p className="text-xs text-slate-400 max-w-md mx-auto">
                          Enter any Profile ID in the dialer on the left to call directly, or browse the Global Friends directory to add friends.
                        </p>
                        <p className="text-[11px] text-purple-300">
                          বাংলা: কোনো ফ্রেন্ড যুক্ত করা না থাকলেও বাম পাশের ডায়ালারে ফ্রেন্ডের আইডি দিয়ে সরাসরি কল করতে পারেন।
                        </p>
                        <button
                          type="button"
                          onClick={() => { setActiveTab('friends'); fetchMyFriends(); }}
                          className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs shadow-lg shadow-purple-600/30"
                        >
                          Browse Global Friends
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 overflow-y-auto max-h-[480px] pr-1">
                        {myFriendsList.map((f) => (
                          <div
                            key={f.id}
                            className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800/90 hover:border-purple-500/40 transition-all flex flex-col justify-between space-y-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="relative shrink-0">
                                <img src={f.avatar} alt={f.name} className="w-11 h-11 rounded-full object-cover border border-purple-500/30" />
                                <span className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-slate-950 ${f.online ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-xs text-white truncate">{f.name}</div>
                                <div className="text-[10px] font-mono text-purple-300 truncate">{f.profileId || f.id}</div>
                                <div className="text-[10px] text-slate-400 flex items-center gap-1">
                                  <span>{f.country || 'Global'}</span>
                                  <span>•</span>
                                  <span className={f.online ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>{f.online ? 'Online' : 'Offline'}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-slate-800/60">
                              <button
                                type="button"
                                onClick={() => handleLaunchPrivateFriendCall(f.id, f.name, 'video', f.profileId, f.avatar)}
                                className="flex-1 py-1.5 px-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white font-bold text-[11px] flex items-center justify-center gap-1 shadow-md shadow-purple-600/20"
                                title={`Start Private Video Call with ${f.name}`}
                              >
                                <Video className="w-3 h-3" />
                                <span>Video</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleLaunchPrivateFriendCall(f.id, f.name, 'audio', f.profileId, f.avatar)}
                                className="flex-1 py-1.5 px-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/35 text-emerald-200 font-bold text-[11px] flex items-center justify-center gap-1"
                                title={`Start Private Audio Call with ${f.name}`}
                              >
                                <Phone className="w-3 h-3" />
                                <span>Audio</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDmPeer(f.id);
                                  setActiveTab('messages');
                                  fetchMessages();
                                  fetchMyFriends();
                                }}
                                className="p-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-pink-300"
                                title={`Open Chat with ${f.name}`}
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-3 p-2.5 max-w-2xl mx-auto w-full">
                {/* Setup & Preferences Controls (Always below Video Stage on PC & phone) */}
                <div className="order-last space-y-3">
                  {/* Quick Shortcut to Private Friend Calling */}
                  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-pink-950/40 via-purple-950/40 to-slate-900 border border-pink-500/30 flex items-center justify-between gap-2 shadow-lg">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-pink-300 flex items-center gap-1.5">
                        <PhoneCall className="w-3.5 h-3.5 text-pink-400" />
                        <span>Private Friend Call</span>
                      </div>
                      <div className="text-[10px] text-slate-400">Direct 1:1 HD Video/Audio</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setCallPageMode('private_friend'); fetchMyFriends(); }}
                      className="px-2.5 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-[10px] font-bold shadow-md shadow-pink-600/30 shrink-0"
                    >
                      Dial Friend
                    </button>
                  </div>

                  <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-purple-400 font-semibold text-sm">
                        <Sliders className="w-4 h-4" />
                        <span>Free Video Connect</span>
                      </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-950 border border-slate-700 text-slate-300">
                      {chatState === 'searching'
                        ? 'Connecting'
                        : chatState === 'confirming'
                          ? 'Mutual Consent'
                          : chatState === 'connected'
                            ? 'Connected'
                            : chatState === 'reconnecting'
                              ? 'Reconnecting'
                              : chatState === 'disconnected'
                                ? 'Disconnected'
                                : chatState === 'ai-talking'
                                  ? 'AI Talk'
                                  : 'Ready'}
                    </span>
                  </div>

                  {/* Quick Call Identity: Only Name, Years (Age) & Gender Needed (No Signup / No 18+ Confirm) */}
                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <div className="text-[11px] font-bold text-purple-300">
                      Your Call Info (No Signup Required)
                    </div>
                    <div className="space-y-2">
                      <input
                        type="text"
                        aria-label="Your name"
                        value={user.name}
                        onChange={(e) => setUser((prev) => ({ ...prev, name: e.target.value }))}
                        placeholder="Enter your name"
                        maxLength={40}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs focus:outline-none focus:border-purple-500"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          aria-label="Your gender"
                          value={user.gender}
                          disabled={isCallActive}
                          onChange={(e) => handleUpdateCanonicalGender(e.target.value as 'girls' | 'boys' | 'other')}
                          className={`px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs focus:outline-none focus:border-purple-500 ${
                            isCallActive ? 'opacity-60 cursor-not-allowed' : ''
                          }`}
                        >
                          <option value="boys">Male</option>
                          <option value="girls">Female</option>
                          <option value="other">Other</option>
                        </select>
                        <select
                          aria-label="Your years"
                          value={user.age}
                          disabled={isCallActive}
                          onChange={(e) => setUser((prev) => ({ ...prev, age: Number(e.target.value) }))}
                          className={`px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs focus:outline-none focus:border-purple-500 ${
                            isCallActive ? 'opacity-60 cursor-not-allowed' : ''
                          }`}
                        >
                          {Array.from({ length: 53 }, (_, idx) => 18 + idx).map((yr) => (
                            <option key={yr} value={yr}>{yr} years</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/30 text-[10px] text-emerald-200 space-y-1">
                    <div className="font-bold">100% Free Random Video Matching</div>
                    <div className="text-slate-400">Only name, years, and gender needed. No signup required.</div>
                  </div>

                  {/* Firebase & Google Account Status Chip */}
                  <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${firebaseUser ? 'bg-emerald-400' : 'bg-amber-400'}`}></span>
                        <span>{firebaseUser ? 'Google ID Linked' : 'Google Account'}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {firebaseUser?.email ? `${firebaseUser.email} (${user.profileId || user.userId})` : 'Click Google ID to link account'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={authLoading}
                      className="px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-[10px] font-bold hover:bg-slate-200 shrink-0 flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <svg className="w-3 h-3" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                      </svg>
                      <span>{firebaseUser ? 'Google ID' : 'Google Link'}</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">{t.selectGender}</label>
                      {isCallActive && (
                        <span className="text-[10px] text-amber-400 font-bold flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          <span>Locked in Call</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500">Matched strictly using voluntary profile settings.</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['girls', 'boys', 'any'] as const).map((g) => (
                        <button
                          key={g}
                          disabled={isCallActive}
                          onClick={() => handleUpdateTargetGender(g)}
                          className={`py-2 px-2 text-xs font-semibold rounded-xl border transition-all capitalize ${
                            preferences.targetGender === g
                              ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/30'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                          } ${isCallActive ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-medium text-slate-300 flex items-center gap-2">
                      <span>{t.selectCountry}</span>
                      <CountryFlag country={preferences.targetCountry} size="sm" />
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 shrink-0 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center">
                        <CountryFlag country={preferences.targetCountry} size="md" />
                      </div>
                      <select
                        value={preferences.targetCountry}
                        onChange={(e) => setPreferences({ ...preferences, targetCountry: e.target.value })}
                        className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-purple-500"
                      >
                        <option value="all">🌍 All Countries (Worldwide)</option>
                        {COUNTRY_CATALOG.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.flag} {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Quick Pre-Call Camera & Mic & Settings Toggles */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={toggleCamera}
                      className={`py-2.5 px-2 rounded-xl border text-[11px] font-semibold flex flex-col items-center gap-1 transition-all ${isCameraOn ? 'bg-slate-950 border-slate-700 text-emerald-300' : 'bg-rose-950/50 border-rose-500/60 text-rose-300'}`}
                    >
                      {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                      <span>{isCameraOn ? 'Cam ON' : 'Cam OFF'}</span>
                    </button>
                    <button
                      onClick={toggleMic}
                      className={`py-2.5 px-2 rounded-xl border text-[11px] font-semibold flex flex-col items-center gap-1 transition-all ${isMicOn ? 'bg-slate-950 border-slate-700 text-emerald-300' : 'bg-rose-950/50 border-rose-500/60 text-rose-300'}`}
                    >
                      {isMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                      <span>{isMicOn ? 'Mic ON' : 'Mic OFF'}</span>
                    </button>
                    <button
                      onClick={() => { refreshDevices(); setShowCallSettings(true); }}
                      className="py-2.5 px-2 rounded-xl border bg-slate-950 border-slate-700 text-purple-300 hover:border-purple-500 text-[11px] font-semibold flex flex-col items-center gap-1 transition-all"
                    >
                      <SettingsIcon className="w-4 h-4" />
                      <span>Settings</span>
                    </button>
                  </div>

                  {(chatState === 'idle' || chatState === 'disconnected') && (
                    <div className="space-y-2.5 pt-1">
                      <button
                        onClick={startMatching}
                        className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-blue-600 text-white font-extrabold text-sm shadow-xl shadow-purple-600/30 hover:opacity-95 transition-all flex items-center justify-center gap-2"
                      >
                        <PhoneCall className="w-4 h-4" />
                        <span>{t.startChat}</span>
                      </button>
                      <button
                        onClick={startAiGlobalCall}
                        className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-xs shadow-xl shadow-emerald-600/25 hover:opacity-95 transition-all flex items-center justify-center gap-2"
                      >
                        <Bot className="w-4 h-4" />
                        <span>{t.startAiTalk}</span>
                      </button>
                    </div>
                  )}

                  {chatState === 'searching' && (
                    <div className="space-y-2.5">
                      <button
                        onClick={handleNextPerson}
                        className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-extrabold text-sm shadow-lg shadow-purple-600/25 hover:brightness-110 transition-all flex items-center justify-center gap-2"
                      >
                        <SkipForward className="w-4 h-4" />
                        <span>{t.nextPerson}</span>
                      </button>
                      <button
                        onClick={cancelMatching}
                        className="w-full py-3 px-4 rounded-2xl bg-rose-600/20 border border-rose-500 text-rose-300 font-semibold text-xs hover:bg-rose-600/30 transition-all flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.cancelSearch}</span>
                      </button>
                      <button
                        onClick={startAiGlobalCall}
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600/20 border border-emerald-500/60 text-emerald-300 font-semibold text-xs hover:bg-emerald-600/30 transition-all flex items-center justify-center gap-2"
                      >
                        <Bot className="w-4 h-4" />
                        <span>Switch to AI Global Talk</span>
                      </button>
                    </div>
                  )}

                  {chatState === 'confirming' && (
                    <div className="space-y-2">
                      <button
                        onClick={handleNextPerson}
                        className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold text-xs hover:brightness-110 transition-all flex items-center justify-center gap-2"
                      >
                        <SkipForward className="w-4 h-4" />
                        <span>{t.nextPerson}</span>
                      </button>
                      <button
                        onClick={() => handleRespondToMatchProposal(false)}
                        className="w-full py-3 px-4 rounded-xl bg-rose-600/20 border border-rose-500 text-rose-300 font-bold text-xs hover:bg-rose-600/30 transition-all flex items-center justify-center gap-2"
                      >
                        <X className="w-4 h-4" />
                        <span>Decline & Cancel Match</span>
                      </button>
                    </div>
                  )}

                  {(chatState === 'connected' || chatState === 'reconnecting' || chatState === 'ai-talking') && (
                    <div className="space-y-2">
                      <button
                        onClick={handleNextPerson}
                        className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold text-xs hover:brightness-110 transition-all flex items-center justify-center gap-2"
                      >
                        <SkipForward className="w-4 h-4" />
                        <span>{t.nextPerson}</span>
                      </button>
                      <button
                        onClick={toggleFullscreen}
                        className="w-full py-3 px-4 rounded-xl bg-indigo-600/25 border border-indigo-500/60 text-indigo-200 font-bold text-xs hover:bg-indigo-600/40 transition-all flex items-center justify-center gap-2"
                      >
                        <Maximize className="w-4 h-4" />
                        <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Video Call'}</span>
                      </button>
                      <button
                        onClick={handleEndCall}
                        className="w-full py-3 px-4 rounded-xl bg-rose-600 text-white font-bold text-xs hover:bg-rose-500 transition-all flex items-center justify-center gap-2"
                      >
                        <PhoneOff className="w-4 h-4" />
                        <span>{t.endCall}</span>
                      </button>
                    </div>
                  )}
                </div>

                {chatState === 'connected' && (
                  <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-purple-400 font-semibold text-xs">
                        <Sparkles className="w-4 h-4" />
                        <span>{t.aiIcebreaker}</span>
                      </div>
                      <button
                        onClick={fetchAiIcebreakers}
                        className="text-[10px] text-purple-400 hover:underline"
                      >
                        {loadingIcebreakers ? 'Loading...' : t.generateIcebreaker}
                      </button>
                    </div>
                    <div className="space-y-2 text-xs">
                      {icebreakers.length > 0 ? (
                        icebreakers.map((ib, i) => (
                          <div key={i} className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 space-y-1">
                            <p className="text-slate-200 font-medium">EN: {ib.english}</p>
                            <p className="text-purple-300">বাংলা: {ib.bengali}</p>
                          </div>
                        ))
                      ) : (
                        <p className="text-slate-500 italic text-[11px]">Click 'Get AI Question' for instant bilingual icebreakers.</p>
                      )}
                    </div>
                  </div>
                )}

              </div>

              {/* Main Video Stage (Identical compact layout on PC & phone!) */}
              <div className="order-first flex flex-col space-y-3">
                <div
                  ref={videoStageRef}
                  className={`bg-slate-900 overflow-hidden shadow-2xl flex flex-col justify-between ${
                    isFullscreen
                      ? 'fixed inset-0 z-[75] w-screen h-[100dvh] rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
                      : 'relative flex-1 border border-slate-800 rounded-2xl min-h-[340px] h-[58dvh] max-h-[500px]'
                  }`}
                >
                  {/* Video Background / Remote Stream / Mutual Consent / Reconnecting / Disconnected */}
                  <div className="absolute inset-0 bg-slate-950 flex items-center justify-center">
                    {(chatState === 'connected' || chatState === 'reconnecting') ? (
                      <>
                        <video
                          ref={remoteVideoRef}
                          autoPlay
                          playsInline
                          muted={!isSpeakerOn}
                          style={getVideoEffectsStyle()}
                          className="w-full h-full object-cover transition-all"
                        />
                        {chatState === 'reconnecting' && (
                          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-10 p-6 text-center">
                            <RefreshCw className="w-10 h-10 text-amber-400 animate-spin" />
                            <h3 className="text-lg font-bold text-white">Reconnecting WebRTC Peer...</h3>
                            <p className="text-xs text-slate-300">Checking network stability and ICE path.</p>
                            <button
                              onClick={handleEndCall}
                              className="mt-2 px-5 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-500"
                            >
                              {t.endCall}
                            </button>
                          </div>
                        )}
                      </>
                    ) : chatState === 'confirming' && proposedMatch ? (
                      <div className="w-full h-full flex items-center justify-center p-3 sm:p-6 pb-16 sm:pb-24 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-purple-900/40 via-slate-950 to-slate-950">
                        <div className="w-full max-w-sm sm:max-w-md p-4 sm:p-6 rounded-2xl sm:rounded-3xl bg-slate-900/95 border border-purple-500/50 shadow-2xl space-y-3 sm:space-y-4 text-center">
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-600/20 border border-purple-500/40 text-purple-200 text-[10px] sm:text-[11px] font-bold">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Mutual Acceptance Required (18+ Match)</span>
                          </div>
                          <div>
                            <h3 className="text-lg sm:text-xl font-extrabold text-white">{proposedMatch.partnerName}</h3>
                            <p className="text-[11px] sm:text-xs text-slate-300 mt-1 flex items-center justify-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                                <CountryFlag country={proposedMatch.partnerCountry} size="sm" />
                                <span>{proposedMatch.partnerCountry}</span>
                              </span>
                              <span className="text-slate-500">•</span>
                              <span>Self-selected profile: <span className="capitalize text-purple-300">{proposedMatch.partnerGender}</span></span>
                            </p>
                          </div>
                          <p className="text-[10px] sm:text-[11px] text-slate-400 bg-slate-950 p-2.5 sm:p-3 rounded-xl border border-slate-800">
                            Both peers must click Accept before live video &amp; audio connect. No call recording by default.
                          </p>
                          {proposedMatch.acceptedByMe ? (
                            <div className="p-2.5 sm:p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-2">
                              <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                              <span>Waiting for {proposedMatch.partnerName} to accept...</span>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-2 sm:gap-3">
                              <button
                                onClick={() => handleRespondToMatchProposal(false)}
                                className="py-2.5 sm:py-3 px-3 sm:px-4 rounded-xl bg-slate-800 text-slate-200 font-bold text-xs hover:bg-rose-600 hover:text-white transition-all"
                              >
                                Decline
                              </button>
                              <button
                                onClick={() => handleRespondToMatchProposal(true)}
                                className="py-2.5 sm:py-3 px-3 sm:px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-extrabold text-xs hover:opacity-95 shadow-lg transition-all"
                              >
                                Accept Call
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : chatState === 'disconnected' ? (
                      <div className="text-center space-y-3 sm:space-y-4 p-4 sm:p-8 pb-16 sm:pb-24">
                        <div className="w-12 h-12 sm:w-16 sm:h-16 mx-auto rounded-full bg-rose-600/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
                          <PhoneOff className="w-5 h-5 sm:w-7 sm:h-7" />
                        </div>
                        <div className="space-y-1">
                          <h3 className="text-base sm:text-lg font-bold text-white">Call Disconnected</h3>
                          <p className="text-[11px] sm:text-xs text-slate-400 max-w-xs sm:max-w-md mx-auto">
                            The live WebRTC call session ended. Start another free global video call or adjust preferences.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                          <button
                            onClick={handleNextPerson}
                            className="px-4 py-2 sm:px-6 sm:py-3 rounded-xl sm:rounded-2xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold text-xs shadow-lg hover:brightness-110 flex items-center gap-1.5 sm:gap-2"
                          >
                            <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            <span>{t.nextPerson}</span>
                          </button>
                          <button
                            onClick={() => setChatState('idle')}
                            className="px-4 py-2 sm:px-5 sm:py-3 rounded-xl sm:rounded-2xl bg-slate-800 text-slate-200 font-bold text-xs hover:bg-slate-700"
                          >
                            Back to Setup
                          </button>
                        </div>
                      </div>
                    ) : chatState === 'ai-talking' ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-6 pb-16 sm:pb-28 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-purple-900/40 via-slate-950 to-slate-950">
                        <div className="relative mb-2.5 sm:mb-4">
                          <div className={`w-16 h-16 sm:w-28 sm:h-28 rounded-full bg-gradient-to-tr from-emerald-500 via-purple-600 to-blue-500 flex items-center justify-center shadow-2xl shadow-purple-500/40 ${aiLiveActive ? 'animate-pulse' : ''}`}>
                            <Bot className="w-8 h-8 sm:w-14 sm:h-14 text-white" />
                          </div>
                          <span className="absolute -bottom-1 right-0 px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[9px] sm:text-[10px] font-extrabold uppercase">
                            {aiLiveConnecting ? 'Connecting' : aiLiveActive ? 'Live Voice' : 'AI Ready'}
                          </span>
                        </div>
                        <h3 className="text-xl font-extrabold text-white flex items-center justify-center gap-2 flex-wrap">
                          <span>AI Global Partner</span>
                          <span className="text-slate-500">•</span>
                          <span className="inline-flex items-center gap-2">
                            <CountryFlag country={preferences.targetCountry} size="md" />
                            <span>{preferences.targetCountry === 'all' ? 'Worldwide' : preferences.targetCountry}</span>
                          </span>
                        </h3>
                        <p className="text-xs text-purple-300 mb-3">
                          Voice: {aiVoiceName} • {aiPreferredLanguage === 'auto' ? 'All Country Languages (Auto-Detect)' : aiPreferredLanguage}
                        </p>

                        {/* Quick Language & Voice Controls for Multilingual AI Talking */}
                        <div className="flex flex-wrap items-center justify-center gap-2 mb-3">
                          <select
                            aria-label="AI Language"
                            value={aiPreferredLanguage}
                            onChange={(e) => {
                              const nextLang = e.target.value;
                              setAiPreferredLanguage(nextLang);
                              if (socket && (aiLiveActive || aiLiveConnecting)) {
                                socket.emit("ai-live-start", {
                                  partnerCountry: preferences.targetCountry === 'all' ? 'Global' : preferences.targetCountry,
                                  language: lang,
                                  preferredLanguage: nextLang,
                                  voiceName: aiVoiceName,
                                });
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700 text-slate-100 text-[11px] focus:outline-none focus:border-emerald-500"
                          >
                            <option value="auto">🌍 Auto (All Country Languages)</option>
                            <option value="Bengali">🇧🇩 বাংলা (Bengali)</option>
                            <option value="English">🇺🇸 English</option>
                            <option value="Hindi">🇮🇳 हिन्दी (Hindi)</option>
                            <option value="Urdu">🇵🇰 اردو (Urdu)</option>
                            <option value="Arabic">🇸🇦 العربية (Arabic)</option>
                            <option value="Spanish">🇪🇸 Español (Spanish)</option>
                            <option value="French">🇫🇷 Français (French)</option>
                            <option value="German">🇩🇪 Deutsch (German)</option>
                            <option value="Portuguese">🇧🇷 Português (Portuguese)</option>
                            <option value="Italian">🇮🇹 Italiano (Italian)</option>
                            <option value="Russian">🇷🇺 Русский (Russian)</option>
                            <option value="Japanese">🇯🇵 日本語 (Japanese)</option>
                            <option value="Korean">🇰🇷 한국어 (Korean)</option>
                            <option value="Mandarin Chinese">🇨🇳 中文 (Chinese)</option>
                            <option value="Turkish">🇹🇷 Türkçe (Turkish)</option>
                            <option value="Indonesian">🇮🇩 Bahasa Indonesia</option>
                            <option value="Malay">🇲🇾 Bahasa Melayu</option>
                            <option value="Thai">🇹🇭 ไทย (Thai)</option>
                            <option value="Vietnamese">🇻🇳 Tiếng Việt</option>
                            <option value="Filipino">🇵🇭 Filipino</option>
                            <option value="Nepali">🇳🇵 नेपाली (Nepali)</option>
                            <option value="Sinhala">🇱🇰 සිංහල (Sinhala)</option>
                            <option value="Tamil">🇮🇳 தமிழ் (Tamil)</option>
                            <option value="Persian">🇮🇷 فارسی (Persian)</option>
                            <option value="Dutch">🇳🇱 Nederlands (Dutch)</option>
                            <option value="Polish">🇵🇱 Polski (Polish)</option>
                            <option value="Swedish">🇸🇪 Svenska (Swedish)</option>
                            <option value="Greek">🇬🇷 Ελληνικά (Greek)</option>
                            <option value="Swahili">🇰🇪 Kiswahili (Swahili)</option>
                          </select>
                          <select
                            aria-label="AI Voice"
                            value={aiVoiceName}
                            onChange={(e) => {
                              const nextVoice = e.target.value as 'Zephyr' | 'Kore' | 'Puck' | 'Fenrir' | 'Charon';
                              setAiVoiceName(nextVoice);
                              if (socket && (aiLiveActive || aiLiveConnecting)) {
                                socket.emit("ai-live-start", {
                                  partnerCountry: preferences.targetCountry === 'all' ? 'Global' : preferences.targetCountry,
                                  language: lang,
                                  preferredLanguage: aiPreferredLanguage,
                                  voiceName: nextVoice,
                                });
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700 text-slate-100 text-[11px] focus:outline-none focus:border-purple-500"
                          >
                            {(['Zephyr', 'Kore', 'Puck', 'Fenrir', 'Charon'] as const).map((v) => (
                              <option key={v} value={v}>Voice: {v}</option>
                            ))}
                          </select>
                        </div>

                        {/* Conversation Transcript & Text/Voice Input Box */}
                        <div className="w-full max-w-xl bg-slate-900/85 backdrop-blur-md border border-slate-800 rounded-2xl p-4 flex flex-col gap-3 max-h-60">
                          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                            {aiTalkMessages.map((m, idx) => (
                              <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                <div className={`px-3 py-2 rounded-xl text-xs max-w-[85%] ${m.role === 'user' ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-100 border border-slate-700'}`}>
                                  <span>{m.text}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                          <form onSubmit={handleSendAiTalkText} className="flex gap-2">
                            <input
                              type="text"
                              value={aiPromptInput}
                              onChange={(e) => setAiPromptInput(e.target.value)}
                              placeholder={lang === 'bn' ? 'এআই-এর সাথে কথা বলতে লিখুন...' : 'Speak with mic or type here to talk...'}
                              className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-purple-500"
                            />
                            <button
                              type="submit"
                              disabled={aiSendingText}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                            >
                              {aiSendingText ? '...' : 'Talk'}
                            </button>
                          </form>
                        </div>
                      </div>
                    ) : chatState === 'searching' ? (
                      <div className="text-center space-y-3 sm:space-y-4 p-4 sm:p-8 pb-16 sm:pb-24">
                        <div className="w-14 h-14 sm:w-20 sm:h-20 mx-auto rounded-full bg-purple-600/20 border-2 border-purple-500/50 flex items-center justify-center animate-spin">
                          <Globe className="w-7 h-7 sm:w-10 sm:h-10 text-purple-400" />
                        </div>
                        <h3 className="text-base sm:text-lg font-bold text-white">{t.searching}</h3>
                        <p className="text-[11px] sm:text-xs text-slate-400 max-w-xs sm:max-w-md mx-auto">Connecting only with verified 18+ adults using voluntary profile filters...</p>
                        <div className="relative inline-flex mx-auto">
                          {enterPulseId > 0 && (
                            <span
                              key={`search-ripple-${enterPulseId}`}
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-xl border-2 border-pink-300/80 animate-enter-ripple"
                            />
                          )}
                          <button
                            type="button"
                            key={`search-btn-${enterPulseId}`}
                            onClick={(e) => {
                              e.currentTarget.blur();
                              triggerEnterClickAnimation();
                              handleNextPerson();
                            }}
                            className={`relative px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white font-bold text-xs shadow-lg flex items-center gap-1.5 sm:gap-2 transition-colors duration-200 cursor-pointer ${
                              enterBtnPressed ? 'animate-enter-press' : ''
                            }`}
                          >
                            <SkipForward className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${enterBtnPressed ? 'animate-enter-icon' : ''}`} />
                            <span>{t.nextPerson}</span>
                            <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-white/15 font-mono text-[10px] leading-none">
                              Enter
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center space-y-3 p-4 pb-16">
                        <div className="flex justify-center">
                          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-purple-600/30 via-indigo-600/25 to-cyan-500/25 border border-purple-400/40 flex items-center justify-center shadow-lg shadow-purple-900/30">
                            <Video className="w-7 h-7 sm:w-8 sm:h-8 text-purple-200" />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <h3 className="text-base font-bold text-white">Ready to Meet the World?</h3>
                          <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                            Start a free 1-to-1 global video call with mutual acceptance &amp; verified 18+ safety.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2 pr-10">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.currentTarget.blur();
                              startMatching();
                            }}
                            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 text-white font-extrabold text-xs shadow-lg hover:opacity-95 flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                            <span>{t.startChat}</span>
                          </button>
                          <button
                            onClick={startAiGlobalCall}
                            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-[11px] shadow-lg hover:opacity-95 flex items-center gap-1.5"
                          >
                            <Bot className="w-3.5 h-3.5" />
                            <span>{t.startAiTalk}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Top Partner Status & Dynamic Connection Stability + WebRTC Resolution HUD */}
                  <div className="relative z-20 m-2 flex flex-wrap items-start justify-between gap-1.5 pointer-events-none">
                    {(chatState === 'connected' || chatState === 'ai-talking') && partnerInfo ? (
                      <div className="pointer-events-auto px-2.5 py-1.5 rounded-lg bg-slate-900/85 backdrop-blur-md border border-slate-800 flex items-center gap-1.5 shadow-lg max-w-[60%]">
                        <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></div>
                        <span className="text-[11px] font-bold text-white truncate">{partnerInfo.name}</span>
                        <span className="text-[9px] font-mono text-emerald-300 bg-slate-950 px-1.5 py-0.5 rounded shrink-0">
                          {formatDuration(callDurationSec)}
                        </span>
                      </div>
                    ) : (
                      <div className="pointer-events-auto px-2 py-1 rounded-lg bg-slate-900/80 backdrop-blur-md border border-slate-800 flex items-center gap-1.5 shadow-lg">
                        <CountryFlag country={preferences.targetCountry} size="sm" />
                        <span className="text-[10px] font-semibold text-slate-200">
                          {preferences.targetCountry === 'all' ? 'Worldwide' : preferences.targetCountry}
                        </span>
                      </div>
                    )}

                    {/* Dynamic Connection Stability (Signal Bars) + Live WebRTC Resolution Indicator */}
                    <div className="relative pointer-events-auto">
                      <button
                        type="button"
                        onClick={() => setShowNetworkDetails((v) => !v)}
                        title={lang === 'bn' ? 'নেটওয়ার্ক ও রেজোলিউশন বিস্তারিত দেখুন' : 'Inspect live WebRTC & network stability'}
                        className={`px-2 py-1 rounded-lg bg-slate-900/85 backdrop-blur-md border flex items-center gap-1.5 shadow-lg transition-all hover:bg-slate-900 ${
                          networkStats.status === 'offline' || networkStats.status === 'poor'
                            ? 'border-rose-500/60'
                            : networkStats.status === 'reconnecting' || networkStats.status === 'fair'
                              ? 'border-amber-500/60'
                              : 'border-emerald-500/40'
                        }`}
                      >
                        {/* Signal Strength Bars or Offline Icon */}
                        {networkStats.signalBars === 0 ? (
                          <WifiOff className="w-4 h-4 text-rose-400 animate-pulse" />
                        ) : (
                          <div className="flex items-end gap-[2.5px] h-4" aria-label={`Signal ${networkStats.signalBars} of 4`}>
                            {([1, 2, 3, 4] as const).map((bar) => {
                              const active = networkStats.signalBars >= bar;
                              const barColor =
                                networkStats.signalBars >= 4
                                  ? 'bg-emerald-400'
                                  : networkStats.signalBars === 3
                                    ? 'bg-teal-400'
                                    : networkStats.signalBars === 2
                                      ? 'bg-amber-400'
                                      : 'bg-rose-400';
                              const heights = ['h-1.5', 'h-2.5', 'h-3', 'h-4'];
                              return (
                                <span
                                  key={bar}
                                  className={`w-1 rounded-sm transition-all duration-300 ${heights[bar - 1]} ${
                                    active
                                      ? `${barColor} ${networkStats.status === 'reconnecting' ? 'animate-pulse' : ''}`
                                      : 'bg-slate-700'
                                  }`}
                                />
                              );
                            })}
                          </div>
                        )}

                        {/* Stability Label + Live Latency */}
                        <div className="text-left leading-tight">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold">
                            <span
                              className={
                                networkStats.status === 'offline' || networkStats.status === 'poor'
                                  ? 'text-rose-300'
                                  : networkStats.status === 'reconnecting' || networkStats.status === 'fair'
                                    ? 'text-amber-300'
                                    : 'text-emerald-300'
                              }
                            >
                              {networkStats.status === 'excellent'
                                ? lang === 'bn' ? 'চমৎকার' : 'Excellent'
                                : networkStats.status === 'good'
                                  ? lang === 'bn' ? 'ভালো' : 'Good'
                                  : networkStats.status === 'fair'
                                    ? lang === 'bn' ? 'মাঝারি' : 'Fair'
                                    : networkStats.status === 'poor'
                                      ? lang === 'bn' ? 'দুর্বল' : 'Poor'
                                      : networkStats.status === 'reconnecting'
                                        ? lang === 'bn' ? 'পুনঃসংযোগ...' : 'Reconnecting'
                                        : lang === 'bn' ? 'অফলাইন' : 'Offline'}
                            </span>
                            {networkStats.rttMs !== null && (
                              <span className="text-[10px] font-mono text-slate-400">
                                {networkStats.rttMs}ms
                              </span>
                            )}
                          </div>
                          <div className="hidden sm:flex text-[10px] font-mono text-slate-300 items-center gap-1.5">
                            <span>
                              {networkStats.qualityTier === 'OFF'
                                ? 'Cam OFF'
                                : networkStats.width && networkStats.height
                                  ? `${networkStats.width}×${networkStats.height}`
                                  : 'Measuring...'}
                            </span>
                            {networkStats.fps !== null && networkStats.qualityTier !== 'OFF' && (
                              <span className="text-slate-400">{networkStats.fps}fps</span>
                            )}
                          </div>
                        </div>

                        {/* Resolution Tier Pill (honestly reflects measured track dimensions only) */}
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold tracking-wide ${
                            networkStats.qualityTier === '4K'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : networkStats.qualityTier === 'HD'
                                ? 'bg-purple-500/25 text-purple-200 border border-purple-500/40'
                                : networkStats.qualityTier === 'SD'
                                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                  : networkStats.qualityTier === 'Pending'
                                    ? 'bg-slate-800 text-slate-300 border border-slate-700'
                                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          }`}
                        >
                          {networkStats.qualityTier}
                        </span>
                      </button>

                      {/* Expandable Real-Time WebRTC Telemetry & Adaptive Quality Popover */}
                      {showNetworkDetails && (
                        <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] p-3 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 shadow-2xl space-y-2.5 text-xs z-30">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-white flex items-center gap-1.5">
                              <Activity className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Live WebRTC Telemetry</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowNetworkDetails(false)}
                              className="text-slate-400 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                              <div className="text-slate-400">Stability</div>
                              <div className="font-bold text-white capitalize">
                                {networkStats.status} ({networkStats.signalBars}/4)
                              </div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                              <div className="text-slate-400">Measured Res</div>
                              <div className="font-bold text-purple-300 font-mono">
                                {networkStats.width && networkStats.height
                                  ? `${networkStats.width}×${networkStats.height}`
                                  : networkStats.qualityTier}
                              </div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                              <div className="text-slate-400">Latency (RTT)</div>
                              <div className="font-bold text-emerald-300 font-mono">
                                {networkStats.rttMs !== null ? `${networkStats.rttMs} ms` : 'Measuring...'}
                              </div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                              <div className="text-slate-400">Bitrate / ICE</div>
                              <div className="font-bold text-sky-300 font-mono truncate">
                                {networkStats.bitrateKbps !== null
                                  ? `${networkStats.bitrateKbps} kbps`
                                  : webrtcConfig.turnConfigured
                                    ? 'STUN+TURN'
                                    : 'STUN'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                            <span className="text-[11px] text-slate-300 font-medium">Adaptive Bitrate</span>
                            <button
                              type="button"
                              onClick={() => setAutoAdaptiveQuality((v) => !v)}
                              className={`w-10 h-5 rounded-full transition-colors relative p-0.5 ${autoAdaptiveQuality ? 'bg-emerald-500' : 'bg-slate-700'}`}
                            >
                              <div className={`w-4 h-4 rounded-full bg-white transition-transform ${autoAdaptiveQuality ? 'translate-x-5' : 'translate-x-0'}`} />
                            </button>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            {(['SD', 'HD', '4K'] as VideoQuality[]).map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => {
                                  setVideoQuality(q);
                                  if (isCameraOn) requestCameraPermission(q);
                                }}
                                className={`py-1 rounded-lg text-[11px] font-bold transition-all ${
                                  videoQuality === q ? 'bg-purple-600 text-white' : 'bg-slate-950 text-slate-400 hover:text-white'
                                }`}
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Floating Side Skip Call Button (Identical on PC & phone) */}
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 z-30">
                    {enterPulseId > 0 && (
                      <span
                        key={`side-ripple-${enterPulseId}`}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-xl border-2 border-pink-300/85 shadow-[0_0_24px_rgba(236,72,153,0.55)] animate-enter-ripple"
                      />
                    )}
                    <button
                      type="button"
                      key={`side-btn-${enterPulseId}`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        triggerEnterClickAnimation();
                        if (chatState === 'idle') {
                          recordFreeVideoSkipOrNextClick();
                          startMatching();
                        } else {
                          handleNextPerson();
                        }
                      }}
                      title={lang === 'bn' ? 'পাশের বাটন বা Enter চেপে কল স্কিপ করুন' : 'Skip call (Click or press Enter)'}
                      aria-label={lang === 'bn' ? 'কল স্কিপ করুন' : 'Skip call'}
                      className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-2 rounded-xl bg-gradient-to-b from-purple-600/90 to-pink-600/90 hover:from-purple-500 hover:to-pink-500 text-white border border-white/25 shadow-2xl shadow-purple-900/50 backdrop-blur-md transition-colors duration-200 hover:scale-105 cursor-pointer ${
                        enterBtnPressed ? 'animate-enter-press ring-2 ring-pink-300/70' : ''
                      }`}
                    >
                      <SkipForward className={`w-4 h-4 ${enterBtnPressed ? 'animate-enter-icon' : ''}`} />
                      <span className="text-[8px] font-extrabold uppercase tracking-wider leading-none">
                        {lang === 'bn' ? 'স্কিপ' : 'Skip'}
                      </span>
                    </button>
                  </div>

                  {/* Local Draggable PiP Camera Preview (Free Movement & Snap on Mobile & Desktop) */}
                  <div
                    ref={camPipBoxRef}
                    onPointerDown={handleCamPipPointerDown}
                    onPointerMove={handleCamPipPointerMove}
                    onPointerUp={handleCamPipPointerUp}
                    onPointerCancel={handleCamPipPointerUp}
                    style={camPipPos ? { left: `${camPipPos.x}px`, top: `${camPipPos.y}px` } : undefined}
                    className={`absolute z-20 w-28 h-20 sm:w-32 sm:h-24 rounded-2xl bg-slate-950 border-2 border-purple-500/50 shadow-2xl overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing transition-shadow ${
                      !camPipPos ? 'bottom-14 right-2' : ''
                    } ${isDraggingCamPip ? 'ring-2 ring-purple-400 shadow-purple-900/60 scale-[1.02]' : 'hover:border-purple-400'}`}
                    title={lang === 'bn' ? 'ড্র্যাগ করে সরান অথবা কোণে স্ন্যাপ করতে ট্যাপ করুন' : 'Drag anywhere or tap corner icon to snap'}
                  >
                    {isCameraOn ? (
                      <video
                        ref={localVideoRef}
                        autoPlay
                        playsInline
                        muted
                        style={getVideoEffectsStyle()}
                        className={`w-full h-full object-cover pointer-events-none transition-all ${facingMode === 'user' ? 'transform -scale-x-100' : ''}`}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-400 gap-0.5 pointer-events-none">
                        <VideoOff className="w-4 h-4 text-rose-400" />
                        <span className="text-[8px] font-semibold text-rose-300">Cam Off</span>
                      </div>
                    )}

                    {/* Top draggable grip & quick corner snap action */}
                    <div className="absolute top-1 inset-x-1.5 flex items-center justify-between pointer-events-auto">
                      <div className="px-1.5 py-0.5 rounded bg-black/60 backdrop-blur-xs text-[8px] text-purple-200 flex items-center gap-1 font-semibold">
                        <GripHorizontal className="w-2.5 h-2.5 text-purple-300" />
                        <span>Move</span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            cycleCamPipCorner();
                          }}
                          title={lang === 'bn' ? 'কোণে স্ন্যাপ করুন' : 'Snap to next corner'}
                          className="p-1 rounded bg-black/60 hover:bg-purple-600/80 text-white transition-colors cursor-pointer"
                        >
                          <CornerUpRight className="w-2.5 h-2.5" />
                        </button>
                        {camPipPos && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              resetCamPipPosition();
                            }}
                            title={lang === 'bn' ? 'রিসেট করুন' : 'Reset position'}
                            className="p-1 rounded bg-black/60 hover:bg-rose-600/80 text-white transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Bottom Status Tag */}
                    <div className="absolute bottom-1 inset-x-1.5 px-1 py-0.5 rounded bg-black/65 backdrop-blur-xs text-[8px] text-slate-300 flex items-center justify-between pointer-events-none">
                      <span className="font-medium">You</span>
                      <span className="text-purple-300 font-bold">{isCameraOn ? networkStats.qualityTier : 'OFF'}</span>
                    </div>
                  </div>

                  {/* Click-outside backdrop for inline Call Settings, Filter & Music drawers */}
                  {(showCallSettings || showFilterMenu || showCallMusicDrawer) && (
                    <div
                      onClick={() => {
                        setShowCallSettings(false);
                        setShowFilterMenu(false);
                        setShowCallMusicDrawer(false);
                      }}
                      className="absolute inset-0 z-20"
                      aria-hidden="true"
                    />
                  )}

                  {/* Inline Call Settings Drawer (Identical on PC & phone) */}
                  {showCallSettings && (
                    <div className="absolute bottom-16 left-2 z-30 w-[min(20rem,calc(100%-1rem))] max-h-[60dvh] overflow-y-auto p-3.5 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-purple-500/40 shadow-2xl space-y-3.5">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                        <span className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                          <SettingsIcon className="w-4 h-4 text-purple-400" />
                          <span>Call Settings (Audio & Video)</span>
                        </span>
                        <button onClick={() => setShowCallSettings(false)} className="text-slate-400 hover:text-white cursor-pointer">
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-400">Camera Device</label>
                          <select
                            value={selectedCameraId}
                            onChange={(e) => {
                              setSelectedCameraId(e.target.value);
                              if (isCameraOn) requestCameraPermission(videoQuality, e.target.value, selectedMicId, true, isMicOn);
                            }}
                            className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                          >
                            {availableCameras.length > 0 ? (
                              availableCameras.map((cam, i) => (
                                <option key={cam.deviceId || i} value={cam.deviceId}>
                                  {cam.label || `Camera ${i + 1}`}
                                </option>
                              ))
                            ) : (
                              <option value="">Default Camera</option>
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-400">Microphone Device</label>
                          <select
                            value={selectedMicId}
                            onChange={(e) => {
                              setSelectedMicId(e.target.value);
                              if (isMicOn) requestCameraPermission(videoQuality, selectedCameraId, e.target.value, isCameraOn, true);
                            }}
                            className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                          >
                            {availableMics.length > 0 ? (
                              availableMics.map((mic, i) => (
                                <option key={mic.deviceId || i} value={mic.deviceId}>
                                  {mic.label || `Microphone ${i + 1}`}
                                </option>
                              ))
                            ) : (
                              <option value="">Default Microphone</option>
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-400">AI Global Voice</label>
                          <select
                            value={aiVoiceName}
                            onChange={(e) => setAiVoiceName(e.target.value as any)}
                            className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                          >
                            {['Zephyr', 'Kore', 'Puck', 'Fenrir', 'Charon'].map((v) => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center justify-between pt-1">
                          <span className="text-slate-300">Camera Status</span>
                          <button
                            onClick={toggleCamera}
                            className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition-colors ${isCameraOn ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
                          >
                            {isCameraOn ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">Microphone Status</span>
                          <button
                            onClick={toggleMic}
                            className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition-colors ${isMicOn ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
                          >
                            {isMicOn ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        {/* Draggable Camera PiP Controls */}
                        <div className="pt-2 border-t border-slate-800 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                              <Move className="w-3.5 h-3.5 text-purple-400" />
                              <span>Draggable Camera PiP</span>
                            </span>
                            <span className="text-[10px] text-purple-300 font-semibold">
                              {camPipPos ? 'Custom Position' : 'Default Corner'}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-400 leading-relaxed">
                            {lang === 'bn'
                              ? 'আপনার সেলফ ক্যামেরা উইন্ডো টাচ বা মাউস দিয়ে স্ক্রিনে যেকোনো জায়গায় ড্র্যাগ করতে পারেন।'
                              : 'Local self-camera preview is freely draggable across all 4 edges with touch or mouse.'}
                          </p>
                          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={cycleCamPipCorner}
                              className="px-2.5 py-1.5 rounded-xl bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/40 text-purple-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <CornerUpRight className="w-3 h-3 text-purple-300" />
                              <span>Cycle Corner</span>
                            </button>
                            <button
                              type="button"
                              onClick={resetCamPipPosition}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <RotateCcw className="w-3 h-3 text-slate-400" />
                              <span>Reset PiP</span>
                            </button>
                          </div>
                        </div>

                        {/* Honest Screen Recording & Sharing Disclosure & Controls */}
                        <div className="pt-2 border-t border-slate-800 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Screen Recording & Sharing</span>
                            </span>
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-semibold">
                              No Secret Recording
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[10px] text-slate-300 leading-relaxed space-y-1">
                            <p className="font-semibold text-slate-200">
                              🔒 Mutual Consent &amp; Privacy Guarantee
                            </p>
                            <p className="text-slate-400">
                              Live calls are peer-to-peer encrypted WebRTC connections. OrioLiveCall does NOT record or store live video or audio on servers. Any screen capture is strictly client-side via your browser/OS with mutual consent.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={toggleScreenShareInCall}
                            className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                              isScreenSharingInCall
                                ? 'bg-rose-600 text-white shadow-lg shadow-rose-900/40'
                                : 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white hover:from-purple-500 hover:to-indigo-500 shadow-md'
                            }`}
                          >
                            <MonitorUp className="w-3.5 h-3.5" />
                            <span>{isScreenSharingInCall ? 'Stop Screen Share' : 'Share Screen in Live Call'}</span>
                          </button>
                        </div>

                        {/* Strict Gender Tracking & Matching with Active Call Lock */}
                        <div className="pt-2 border-t border-slate-800 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-purple-400" />
                              <span>Strict Gender Tracking</span>
                            </span>
                            {isCallActive ? (
                              <span className="text-[9px] px-2 py-0.5 rounded-full bg-amber-950/60 border border-amber-500/40 text-amber-300 font-bold flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" />
                                <span>Locked</span>
                              </span>
                            ) : (
                              <span className="text-[9px] px-2 py-0.5 rounded-full bg-purple-950/60 border border-purple-500/40 text-purple-300 font-bold">
                                Synced
                              </span>
                            )}
                          </div>

                          {isCallActive && (
                            <div className="p-2 rounded-xl bg-amber-950/40 border border-amber-500/40 text-[10px] text-amber-200 flex items-center gap-1.5 font-medium">
                              <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              <span>
                                {lang === 'bn'
                                  ? '🔒 কল চলছে: জেন্ডার লক করা আছে। পরিবর্তন করতে কল শেষ করুন।'
                                  : '🔒 Active call in progress. End current call to change gender settings.'}
                              </span>
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">Your Gender:</span>
                              <span className="font-bold text-white uppercase">{toCanonicalUserGender(user.gender)}</span>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {(['boys', 'girls', 'other'] as const).map((g) => (
                                <button
                                  key={g}
                                  type="button"
                                  disabled={isCallActive}
                                  onClick={() => handleUpdateCanonicalGender(g)}
                                  className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border transition-colors capitalize ${
                                    user.gender === g
                                      ? 'bg-purple-600 border-purple-500 text-white'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                                  } ${isCallActive ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                                >
                                  {g === 'boys' ? 'Male' : g === 'girls' ? 'Female' : 'Other'}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">Target Match:</span>
                              <span className="font-bold text-white uppercase">{toCanonicalTargetGender(preferences.targetGender)}</span>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {(['girls', 'boys', 'any'] as const).map((tg) => (
                                <button
                                  key={tg}
                                  type="button"
                                  disabled={isCallActive}
                                  onClick={() => handleUpdateTargetGender(tg)}
                                  className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border transition-colors capitalize ${
                                    preferences.targetGender === tg
                                      ? 'bg-purple-600 border-purple-500 text-white'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                                  } ${isCallActive ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                                >
                                  {tg === 'girls' ? 'Female' : tg === 'boys' ? 'Male' : 'Any'}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Advanced Video Controls & Filters Menu */}
                  {showFilterMenu && (
                    <div className="absolute bottom-16 right-2 z-30 w-[min(17.5rem,calc(100%-1rem))] max-h-[55dvh] overflow-y-auto p-3 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-purple-500/40 shadow-2xl space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                        <span className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                          <Wand2 className="w-4 h-4 text-purple-400" />
                          <span>HD Video & Beauty Filters</span>
                        </span>
                        <button onClick={() => setShowFilterMenu(false)} className="text-slate-400 hover:text-white">
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-400">Resolution (Adaptive)</label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['SD', 'HD', '4K'] as VideoQuality[]).map(q => (
                            <button
                              key={q}
                              onClick={() => {
                                setVideoQuality(q);
                                if (isCameraOn) requestCameraPermission(q);
                              }}
                              className={`py-1.5 rounded-xl text-xs font-bold transition-all ${videoQuality === q ? 'bg-purple-600 text-white shadow-md' : 'bg-slate-950 text-slate-300 hover:bg-slate-800'}`}
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-400">AR Filter</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['none', 'neon', 'vintage', 'cosmic', 'rainbow', 'sunset'] as ArFilter[]).map(f => (
                            <button
                              key={f}
                              onClick={() => setActiveFilter(f)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize text-left transition-all ${activeFilter === f ? 'bg-purple-600 text-white font-bold' : 'bg-slate-950 text-slate-300 hover:bg-slate-800'}`}
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-400">Lighting Effects</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { id: 'normal', label: 'Normal' },
                            { id: 'studio', label: 'Studio Glow' },
                            { id: 'contour', label: 'Contour' },
                            { id: 'warm', label: 'Warm Tone' }
                          ].map(l => (
                            <button
                              key={l.id}
                              onClick={() => setLightingEffect(l.id as any)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-medium text-left transition-all ${lightingEffect === l.id ? 'bg-purple-600 text-white font-bold' : 'bg-slate-950 text-slate-300 hover:bg-slate-800'}`}
                            >
                              {l.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                        <span className="text-xs text-slate-300 font-medium">Background Blur</span>
                        <button
                          onClick={() => setBgBlur(!bgBlur)}
                          className={`w-11 h-6 rounded-full transition-colors relative p-1 ${bgBlur ? 'bg-purple-600' : 'bg-slate-800'}`}
                        >
                          <div className={`w-4 h-4 rounded-full bg-white transition-transform ${bgBlur ? 'translate-x-5' : 'translate-x-0'}`}></div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Unified Bottom Floating Call Controls Bar — ALWAYS VISIBLE (Music Center is globally mounted at root) */}
                  <div className="sticky bottom-0 z-30 mt-auto flex flex-col opacity-100 visible pointer-events-auto">
                  <div className="relative z-30 p-2 m-2 mt-0 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-slate-700/90 flex flex-wrap items-center justify-center gap-1.5 shadow-2xl opacity-100 visible">
                    <button
                      type="button"
                      onClick={toggleCamera}
                      className={`p-2 rounded-xl border transition-all flex items-center gap-1 text-[11px] font-semibold opacity-100 visible cursor-pointer ${isCameraOn ? 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700' : 'bg-rose-600/25 border-rose-500 text-rose-300'}`}
                      title={isCameraOn ? 'Turn Camera OFF' : 'Turn Camera ON'}
                    >
                      {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={toggleMic}
                      className={`p-2 rounded-xl border transition-all flex items-center gap-1 text-[11px] font-semibold opacity-100 visible cursor-pointer ${isMicOn ? 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700' : 'bg-rose-600/25 border-rose-500 text-rose-300'}`}
                      title={isMicOn ? 'Mute Mic' : 'Unmute Mic'}
                    >
                      {isMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={toggleSpeaker}
                      className={`p-2 rounded-xl border transition-all opacity-100 visible cursor-pointer ${isSpeakerOn ? 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700' : 'bg-rose-600/25 border-rose-500 text-rose-300'}`}
                      title={isSpeakerOn ? 'Speaker ON' : 'Speaker OFF'}
                    >
                      {isSpeakerOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={switchCamera}
                      className="p-2 rounded-xl bg-slate-800 border border-slate-600 text-white hover:bg-slate-700 transition-colors opacity-100 visible cursor-pointer"
                      title="Switch Front/Back Camera"
                    >
                      <RefreshIcon className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        refreshDevices();
                        setShowCallSettings(!showCallSettings);
                        setShowFilterMenu(false);
                        setShowCallMusicDrawer(false);
                      }}
                      className={`p-2 rounded-xl border font-semibold text-xs transition-all flex items-center gap-1 opacity-100 visible cursor-pointer ${showCallSettings ? 'bg-purple-600 border-purple-400 text-white' : 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700'}`}
                      title="Call Settings"
                    >
                      <SettingsIcon className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowCallMusicDrawer((prev) => !prev);
                        setShowCallSettings(false);
                        setShowFilterMenu(false);
                      }}
                      className={`relative p-2 rounded-xl border font-semibold text-xs transition-all flex items-center gap-1 opacity-100 visible cursor-pointer ${
                        showCallMusicDrawer || callMusicPlaying
                          ? 'bg-gradient-to-r from-purple-600 to-pink-600 border-pink-400/80 text-white'
                          : callMusicHasTrack
                          ? 'bg-purple-900/70 border-purple-500/70 text-purple-100 hover:bg-purple-800/80'
                          : 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700'
                      }`}
                      title="In-Call Music Search & Player (No Ads)"
                      aria-label="Music"
                    >
                      <Music className="w-4 h-4" />
                      <span className="hidden sm:inline text-[11px]">Music</span>
                      {callMusicPlaying && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowFilterMenu(!showFilterMenu);
                        setShowCallSettings(false);
                        setShowCallMusicDrawer(false);
                      }}
                      className={`p-2 rounded-xl border font-semibold text-xs transition-all flex items-center gap-1 opacity-100 visible cursor-pointer ${showFilterMenu || activeFilter !== 'none' || bgBlur ? 'bg-purple-600 border-purple-400 text-white' : 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700'}`}
                      title="HD Video, Beauty & AR Filters"
                    >
                      <Wand2 className="w-4 h-4 text-purple-300" />
                    </button>

                    <button
                      type="button"
                      onClick={toggleScreenShareInCall}
                      className={`p-2 rounded-xl border font-semibold text-xs transition-all flex items-center gap-1 opacity-100 visible cursor-pointer ${isScreenSharingInCall ? 'bg-emerald-600 border-emerald-400 text-white' : 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700'}`}
                      title="Share Screen live to callers"
                    >
                      <MonitorUp className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      className={`p-2 rounded-xl border font-semibold text-xs transition-all flex items-center gap-1 opacity-100 visible cursor-pointer ${isFullscreen ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700'}`}
                      title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Call'}
                    >
                      {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                    </button>

                    {(chatState === 'connected' || chatState === 'reconnecting' || chatState === 'ai-talking') && chatState !== 'ai-talking' && partnerInfo && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenReport('user', partnerInfo.name)}
                          className="p-2 rounded-xl bg-slate-800 border border-slate-600 text-amber-300 hover:bg-amber-600/20 hover:border-amber-500/60 transition-all opacity-100 visible cursor-pointer"
                          title="Report Partner"
                        >
                          <Flag className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const myId = user.email || user.userId || 'guest-user';
                            if (socket && partnerInfo.socketId) {
                              socket.emit('block-user', {
                                targetSocketId: partnerInfo.socketId,
                                targetUserId: partnerInfo.userId || partnerInfo.name,
                                reason: 'Blocked during live video call',
                              });
                            } else {
                              await fetch('/api/privacy/block', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  userId: myId,
                                  blockedUserId: partnerInfo.userId || partnerInfo.name,
                                  blockedName: partnerInfo.name,
                                  reason: 'Blocked during live video call',
                                }),
                              }).catch(() => {});
                            }
                            showToast(`${partnerInfo.name} blocked and call ended.`, 'success');
                            handleEndCall();
                          }}
                          className="p-2 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-200 hover:bg-rose-600 hover:text-white transition-all opacity-100 visible cursor-pointer"
                          title="Block & End Call"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (chatState === 'idle' || chatState === 'disconnected') {
                          startMatching();
                        } else {
                          handleNextPerson();
                        }
                      }}
                      className="p-2 rounded-xl bg-purple-600 border border-purple-400/70 text-white font-bold text-[11px] hover:bg-purple-500 transition-all flex items-center gap-1 opacity-100 visible cursor-pointer shadow-md"
                      title={chatState === 'idle' || chatState === 'disconnected' ? t.startChat : t.nextPerson}
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (chatState === 'searching') {
                          cancelMatching();
                        } else if (chatState === 'connected' || chatState === 'reconnecting' || chatState === 'confirming' || chatState === 'ai-talking') {
                          handleEndCall();
                        } else {
                          requestExitCallPage();
                        }
                      }}
                      className="p-2 rounded-xl bg-rose-600 border border-rose-400/70 text-white font-bold text-[11px] hover:bg-rose-500 transition-all flex items-center gap-1 opacity-100 visible cursor-pointer shadow-md"
                      title={chatState === 'searching' ? t.cancelSearch : t.endCall}
                    >
                      <PhoneOff className="w-4 h-4" />
                    </button>
                  </div>
                  </div>

                  {postCallFeedbackSession && isFullscreen && (
                    <PostCallRatingModal
                      lang={lang}
                      session={postCallFeedbackSession}
                      submitting={submittingCallRating}
                      isFullscreenStage={true}
                      onSubmit={handleSubmitPostCallRating}
                      onSkip={() => proceedAfterPostCallRating(postCallFeedbackSession)}
                      onReportIssue={() => {
                        const reportedTarget = postCallFeedbackSession.partnerName || 'call-partner';
                        setPostCallFeedbackSession(null);
                        wantsVideoFullscreenRef.current = false;
                        try {
                          localStorage.removeItem(CALL_VIDEO_FS_KEY);
                        } catch {}
                        setIsFullscreen(false);
                        if (document.fullscreenElement) {
                          document.exitFullscreen().catch(() => {});
                        }
                        handleOpenReport('user', reportedTarget);
                      }}
                    />
                  )}
                </div>
              </div>

            </div>
          )}

          {showExitCallConfirm && (
            <div className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
              <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl p-6 space-y-4 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <ArrowLeft className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-white">
                    Exit Video Call Page?
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    আপনি কি সত্যিই ফ্রি ভিডিও কল পেজ থেকে বের হতে চান? বের না করলে পেজটি ফুলস্ক্রিনেই খোলা থাকবে।
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowExitCallConfirm(false)}
                    className="py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Stay / থাকুন
                  </button>
                  <button
                    type="button"
                    onClick={confirmExitCallPage}
                    className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-rose-600 border border-slate-700 hover:border-rose-500 text-slate-200 hover:text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Exit / বের হন
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

        {/* --- 2A. GLOBAL FRIENDS INTERNATIONAL COMMUNITY & DISCOVERY TAB --- */}
        {activeTab === 'friends' && (
          <GlobalFriendsView
            lang={lang}
            currentUserId={user.email || user.userId || 'guest-user'}
            currentUserName={user.name || 'Orio Member'}
            currentUserProfileId={user.profileId}
            currentUserAvatar={user.avatar}
            currentUserCountry={user.country}
            privacy={msgPrivacy}
            firebaseUser={firebaseUser}
            socket={socket}
            onNavigateAppTab={(tab) => setActiveTab(tab as any)}
            onStartPrivateMessage={(peerId) => {
              setSelectedDmPeer(peerId);
              setActiveTab('messages');
              fetchMessages();
              fetchMyFriends();
            }}
            onStartDirectCall={(peerId, peerName, callType, peerProfileId, peerAvatar) => {
              startDirectCall(peerId, peerName, callType || 'video', peerProfileId, peerAvatar);
            }}
            onOpenReport={(targetType, targetId) => handleOpenReport(targetType, targetId)}
            onRefreshPrivacyAndMessages={() => {
              fetchMessages();
              fetchMyFriends();
            }}
            showToast={showToast}
          />
        )}

        {/* --- 2B. VIDEO SEARCH, FREE WATCH & PRIVATE ACCESS TAB --- */}
        {activeTab === 'videos' && (
          <VideoDiscoveryWatch
            lang={lang}
            currentUserId={user.email || user.userId || 'guest-user'}
            creators={creators}
            follows={follows}
            subscriptions={subscriptions}
            followerCounts={followerCounts}
            subscriberCounts={subscriberCounts}
            onToggleFollow={handleToggleFollow}
            onOpenReport={(targetType, targetId) => handleOpenReport(targetType, targetId)}
            onSyncLikeFirestore={(videoId, liked) => {
              if (firebaseUser) {
                toggleVideoLikeInFirestore(firebaseUser, videoId, liked).catch(() => {});
              }
            }}
            showToast={showToast}
          />
        )}

        {/* --- 3. GLOBAL COMMUNITY TAB --- */}
        {activeTab === 'community' && (
          <div className="max-w-7xl mx-auto p-8 space-y-8 w-full flex-1">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h1 className="text-3xl font-extrabold text-white flex items-center gap-3">
                <Users className="w-8 h-8 text-purple-400" />
                <span>Global Community & Verified Creators</span>
              </h1>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-64 sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={profileSearchQuery}
                    onChange={(e) => searchProfilesDirectory(e.target.value)}
                    placeholder="Search Profile ID (ORI-100001) or name..."
                    className="w-full pl-10 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <button
                  onClick={() => setActiveTab('friends')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-500 flex items-center gap-2"
                >
                  <Globe className="w-4 h-4" />
                  <span>Open Global Friends Feed &amp; Groups</span>
                </button>
                <button
                  onClick={() => setActiveTab('videos')}
                  className="px-4 py-2 rounded-xl bg-purple-600/20 border border-purple-500/40 text-xs font-bold text-purple-200 hover:bg-purple-600/30 flex items-center gap-2"
                >
                  <Play className="w-4 h-4" />
                  <span>Watch Free Videos</span>
                </button>
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-6">
              {(profileSearchQuery.trim() ? profileDirectoryResults : (profileDirectoryResults.length > 0 ? profileDirectoryResults : creators)).map(creator => {
                const isFollowing = follows.includes(creator.id);
                const realFollowers = followerCounts[creator.id] ?? 0;
                const realSubs = subscriberCounts[creator.id] ?? creator.subscribersCount ?? 0;
                return (
                  <div key={creator.id} className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl space-y-4 flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-4">
                        <img src={creator.avatar} alt="" className="w-16 h-16 rounded-2xl object-cover border-2 border-purple-500" />
                        <div>
                          <h3 className="font-bold text-white text-base">{creator.name}</h3>
                          {creator.profileId && (
                            <span className="inline-block px-2 py-0.5 rounded-md bg-purple-600/20 border border-purple-500/30 text-[10px] font-mono text-purple-300 mt-0.5">
                              {creator.profileId}
                            </span>
                          )}
                          <p className="text-xs text-purple-300 mt-0.5">
                            {creator.country} • {realFollowers} Followers
                          </p>
                          <span className={`inline-flex items-center gap-1 text-[10px] mt-1 font-semibold ${creator.online ? 'text-emerald-400' : 'text-slate-500'}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${creator.online ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                            {creator.online ? 'Online' : 'Offline'}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => handleOpenReport('user', creator.id)}
                        className="p-1.5 rounded-lg bg-slate-950 text-slate-400 hover:text-rose-400"
                        title="Report User"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-300">{creator.bio}</p>
                    <div className="grid grid-cols-3 gap-2">
                      <button onClick={() => setSelectedProfileForModal(creator)} className="py-2 px-2 rounded-xl bg-slate-950 text-slate-200 text-xs font-semibold hover:bg-slate-800">Profile</button>
                      <button
                        onClick={() => handleToggleFollow(creator.id)}
                        className={`py-2 px-2 rounded-xl text-xs font-semibold ${isFollowing ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-950 text-slate-200 hover:bg-slate-800'}`}
                      >
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>
                      <button
                        onClick={() => {
                          setSelectedDmPeer(creator.username || creator.id);
                          setActiveTab('messages');
                          fetchMessages();
                          fetchMyFriends();
                        }}
                        className="py-2 px-2 rounded-xl bg-purple-600 text-white text-xs font-bold"
                      >
                        Message
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* --- 4. LIVE MESSAGING, REQUESTS & PRIVACY CONTROLS TAB --- */}
        {activeTab === 'messages' && (
          <MessagingAndPrivacyView
            currentUserId={user.email || user.userId || 'guest-user'}
            currentUserName={user.name || 'Orio Member'}
            currentUserProfileId={user.profileId || 'ORI-100001'}
            currentUserAvatar={user.avatar}
            currentUserCountry={user.country}
            firebaseUser={firebaseUser}
            socket={socket}
            contacts={creators}
            friends={myFriendsList}
            initialSelectedPeer={selectedDmPeer}
            messages={messages}
            requests={messageRequests}
            onlineUserIds={onlineUserIds}
            privacy={msgPrivacy}
            onRefreshMessages={() => { fetchMessages(); fetchMyFriends(); }}
            onRemoveMessages={(ids) => {
              const idSet = new Set(ids);
              setMessages((prev) => prev.filter((m) => !idSet.has(m.id)));
              setMessageRequests((prev) => prev.filter((m) => !idSet.has(m.id)));
            }}
            onUpdatePrivacy={handleUpdateMsgPrivacy}
            onUpdateExtendedPrivacy={handleUpdateExtendedPrivacy}
            onOpenReport={(targetType, targetId) => handleOpenReport(targetType, targetId)}
            onStartDirectCall={(peerId, peerName, callType, peerProfileId, peerAvatar) => {
              startDirectCall(peerId, peerName, callType || 'video', peerProfileId, peerAvatar);
            }}
            showToast={showToast}
          />
        )}

        {/* --- 5. HOT SHORTS & REELS TAB --- */}
        {activeTab === 'shorts' && (
          <div className="max-w-xl mx-auto p-6 flex-1 flex flex-col items-center justify-center relative w-full space-y-4">
            <div className="w-full max-w-sm flex gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchShorts(shortsSearch);
                }}
                className="flex-1 flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={shortsSearch}
                    onChange={(e) => setShortsSearch(e.target.value)}
                    placeholder="Search shorts..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <button type="submit" className="px-3.5 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold">
                  Find
                </button>
              </form>
            </div>

            <div className="relative w-full max-w-sm h-[min(66dvh,480px)] bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 shadow-2xl flex flex-col justify-between">
              {shorts.length > 0 ? (
                <>
                  <video src={shorts[currentShortIdx]?.videoUrl} autoPlay loop playsInline className="absolute inset-0 w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-black/40 pointer-events-none"></div>
                  <div className="relative z-10 p-5 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <img src={shorts[currentShortIdx]?.creatorAvatar} alt="" className="w-8 h-8 rounded-full object-cover border border-purple-400" />
                      <span className="font-bold text-white text-sm">{shorts[currentShortIdx]?.creatorName}</span>
                    </div>
                    <button
                      onClick={() => handleOpenReport('short', shorts[currentShortIdx].id)}
                      className="p-2 rounded-xl bg-black/50 text-slate-300 hover:text-rose-400"
                      title="Report Short"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="relative z-10 p-5 space-y-3">
                    <p className="text-xs text-slate-100">{shorts[currentShortIdx]?.description}</p>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={async () => {
                          const s = shorts[currentShortIdx];
                          const res = await fetch('/api/shorts/like', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ shortId: s.id }),
                          });
                          if (res.ok) {
                            const data = await res.json();
                            setShorts(prev => prev.map((item, idx) => idx === currentShortIdx ? { ...item, likes: data.likes } : item));
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-600/20 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Heart className="w-3.5 h-3.5" />
                        <span>{shorts[currentShortIdx]?.likes || 0}</span>
                      </button>
                      <div className="flex-1" />
                      <button onClick={() => setCurrentShortIdx((currentShortIdx - 1 + shorts.length) % shorts.length)} className="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs">Prev</button>
                      <button onClick={() => setCurrentShortIdx((currentShortIdx + 1) % shorts.length)} className="px-3 py-1.5 rounded-xl bg-purple-600 text-white text-xs font-bold">Next</button>
                    </div>

                    {/* Display recent comments */}
                    {shorts[currentShortIdx]?.comments && shorts[currentShortIdx].comments.length > 0 && (
                      <div className="max-h-24 overflow-y-auto space-y-1 pr-1 text-[11px] bg-black/50 p-2.5 rounded-2xl backdrop-blur-md border border-white/10">
                        {shorts[currentShortIdx].comments.slice(0, 4).map((cm, cidx) => (
                          <div key={cidx} className="text-slate-200">
                            <strong className="text-purple-300 mr-1">{cm.user}:</strong>
                            <span>{cm.text}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!shortCommentInput.trim()) return;
                        const res = await fetch('/api/shorts/comment', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            shortId: shorts[currentShortIdx].id,
                            user: user.name,
                            text: shortCommentInput.trim(),
                          }),
                        });
                        const data = await res.json();
                        if (!res.ok) {
                          showToast(data.error || 'Comment blocked by moderation', 'error');
                          return;
                        }
                        setShorts(prev => prev.map((item, idx) => idx === currentShortIdx ? { ...item, comments: data.comments, commentsCount: data.comments.length } : item));
                        setShortCommentInput('');
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={shortCommentInput}
                        onChange={(e) => setShortCommentInput(e.target.value)}
                        placeholder="Add respectful comment..."
                        className="flex-1 px-3 py-1.5 rounded-xl bg-black/60 border border-slate-700 text-xs text-white"
                      />
                      <button type="submit" className="px-3 py-1.5 rounded-xl bg-purple-600 text-white text-xs font-bold">Post</button>
                    </form>
                  </div>
                </>
              ) : (
                <div className="p-8 text-center text-xs text-slate-400 m-auto">No shorts matched your search.</div>
              )}
            </div>
          </div>
        )}

        {/* Free Join Live / LiveStreamsHub tab permanently removed */}

        {/* --- 7. DISCOVER CREATORS TAB (WITH PROFILE ID SEARCH) --- */}
        {activeTab === 'creators' && (
          <div className="max-w-6xl mx-auto p-8 space-y-6 w-full flex-1">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h1 className="text-3xl font-bold text-white">Discover Global Creators</h1>
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={profileSearchQuery}
                  onChange={(e) => searchProfilesDirectory(e.target.value)}
                  placeholder="Search by Profile ID (ORI-100001) or @username..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-6">
              {(profileSearchQuery.trim() ? profileDirectoryResults : (profileDirectoryResults.length > 0 ? profileDirectoryResults : creators)).map(c => (
                <div key={c.id} onClick={() => setSelectedProfileForModal(c)} className="p-6 rounded-3xl bg-slate-900 border border-slate-800 cursor-pointer hover:border-purple-500 transition-colors space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <img src={c.avatar} alt="" className="w-16 h-16 rounded-2xl object-cover border border-purple-500/40" />
                    {c.profileId && (
                      <span className="px-2.5 py-1 rounded-lg bg-purple-600/20 border border-purple-500/30 font-mono text-[11px] font-bold text-purple-300">
                        {c.profileId}
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="font-bold text-white">{c.name}</h3>
                    <div className="text-[11px] text-slate-400">{c.username} • {c.country}</div>
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-2">{c.bio}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* --- 8. MY PROFILE TAB (EASY PROFILE ID, COPY, SHARE LINK & SEARCH) --- */}
        {activeTab === 'profile' && (
          <div className="max-w-4xl mx-auto p-8 space-y-6 w-full flex-1">
            <div className="p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6">
              <div className="flex flex-col md:flex-row items-center gap-6">
                <img src={user.avatar} alt="" className="w-24 h-24 rounded-3xl object-cover border-4 border-purple-500" />
                <div className="space-y-2 text-center md:text-left flex-1">
                  <h1 className="text-2xl font-bold text-white">{user.name}</h1>
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                    <span className="px-3 py-1 rounded-xl bg-purple-600/25 border border-purple-500/50 text-xs font-mono font-bold text-purple-200">
                      Profile ID: {user.profileId || 'ORI-100004'}
                    </span>
                    <button
                      onClick={() => handleCopyProfileId(user.profileId || 'ORI-100004')}
                      className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      {copiedProfileId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-purple-400" />}
                      <span>{copiedProfileId ? 'Copied ID' : 'Copy Profile ID'}</span>
                    </button>
                    <button
                      onClick={() => handleShareProfileLink(user.profileId || 'ORI-100004')}
                      className="px-3 py-1 rounded-xl bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white flex items-center gap-1.5"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share Profile Link</span>
                    </button>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400">Account Ref: {user.userId}</p>
                  <p className="text-xs text-slate-400">{user.email} • {user.country}</p>
                  <p className="text-xs text-slate-300">{user.bio}</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-3">
                <span>Your unique <strong className="text-purple-300">ORI-XXXXXX</strong> Profile ID stays permanently unchanged unless an authorized account migration is requested.</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => { setActiveTab('friends'); fetchMyFriends(); }}
                    className="px-3 py-1.5 rounded-xl bg-purple-600/20 border border-purple-500/40 text-purple-200 font-bold"
                  >
                    Global Friends
                  </button>
                  <button
                    onClick={() => setActiveTab('privacy-policy')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 font-bold"
                  >
                    Privacy &amp; Google Cookies
                  </button>
                </div>
              </div>

              {!firebaseUser && (
                <button
                  onClick={handleGoogleSignIn}
                  className="px-5 py-2.5 rounded-xl bg-white text-slate-900 text-xs font-bold shadow-lg"
                >
                  Connect Google Firebase Account
                </button>
              )}
            </div>

            {/* Search Profile ID Directory right from My Profile */}
            <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-base font-bold text-white">Find Any Account by Profile ID or Username</h2>
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={profileSearchQuery}
                    onChange={(e) => searchProfilesDirectory(e.target.value)}
                    placeholder="Enter ORI-100001 or @username..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                {(profileDirectoryResults.length > 0 ? profileDirectoryResults : creators).slice(0, 6).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setSelectedProfileForModal(p)}
                    className="p-3 rounded-2xl bg-slate-950 border border-slate-800 hover:border-purple-500 text-left flex items-center gap-3 transition-colors"
                  >
                    <img src={p.avatar} alt={p.name} className="w-10 h-10 rounded-xl object-cover" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{p.name}</div>
                      <div className="text-[10px] font-mono text-purple-300">{p.profileId || p.username}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Monetization, wallet, gift shop, subscriptions, and video publishing tabs removed: 100% free platform */}

        {/* --- 16. NOTIFICATIONS TAB --- */}
        {activeTab === 'notifications' && (
          <div className="max-w-4xl mx-auto p-8 space-y-6 w-full flex-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-3xl font-bold text-white">Browser & Platform Notifications</h1>
              <button
                onClick={() => setActiveTab('friends')}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-2"
              >
                <Bell className="w-4 h-4" />
                <span>Open Live Community Notifications</span>
              </button>
            </div>
            <div className="space-y-3">
              {appNotifications.map(n => (
                <div key={n.id} className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex justify-between items-center text-xs">
                  <span className="text-slate-200">{n.title}</span>
                  <span className="text-slate-500">{n.time}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* --- 17. PRIVACY & SETTINGS TAB --- */}
        {activeTab === 'settings' && (
          <div className="max-w-4xl mx-auto p-8 space-y-6 w-full flex-1">
            <h1 className="text-3xl font-bold text-white">Privacy, Camera & Call Settings</h1>
            <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4 text-xs">
              <div className="flex justify-between items-center py-2 border-b border-slate-800">
                <span>Camera Default State</span>
                <button
                  onClick={toggleCamera}
                  className={`px-3 py-1.5 rounded-lg font-bold ${isCameraOn ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
                >
                  {isCameraOn ? 'Camera ON' : 'Camera OFF'}
                </button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-800">
                <span>Microphone Default State</span>
                <button
                  onClick={toggleMic}
                  className={`px-3 py-1.5 rounded-lg font-bold ${isMicOn ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}
                >
                  {isMicOn ? 'Mic ON' : 'Mic OFF'}
                </button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-800">
                <span>Google Firebase Sync</span>
                <span className="font-mono text-purple-300">{firebaseUser ? firebaseUser.email : 'Not Linked'}</span>
              </div>
              <div className="flex flex-wrap justify-between items-center gap-3 py-2 border-b border-slate-800">
                <div>
                  <div className="font-semibold text-white">Who can send me messages / মেসেজ সেটিংস</div>
                  <div className="text-[11px] text-slate-400">Allow everyone, friends only, message requests, or block all incoming messages.</div>
                </div>
                <select
                  value={msgPrivacy.messagingPrivacy}
                  onChange={(e) => handleUpdateMsgPrivacy(e.target.value as UserPrivacySettings['messagingPrivacy'])}
                  className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                >
                  <option value="everyone">Everyone can send messages</option>
                  <option value="followers">Connections &amp; Message Requests</option>
                  <option value="friends">Global Friends Only</option>
                  <option value="nobody">Don't allow any messages (Nobody)</option>
                </select>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-800">
                <div>
                  <div className="font-semibold text-white">Message Requests</div>
                  <div className="text-[11px] text-slate-400">Route unknown senders to your Message Requests inbox.</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdateExtendedPrivacy({ allowUnsolicitedRequests: msgPrivacy.allowUnsolicitedRequests === false })}
                  className={`px-3 py-1.5 rounded-lg font-bold ${
                    msgPrivacy.allowUnsolicitedRequests !== false ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-200'
                  }`}
                >
                  {msgPrivacy.allowUnsolicitedRequests !== false ? 'Allowed' : 'Disabled'}
                </button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-800">
                <span>Browser Push Notifications</span>
                <button
                  onClick={() => {
                    setNotificationsEnabled(true);
                    playNotificationSound();
                    showToast(notificationsEnabled ? 'Notifications already active!' : 'Browser notifications enabled!', 'success');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 text-white font-bold"
                >
                  {notificationsEnabled ? 'Enabled' : 'Enable'}
                </button>
              </div>
              <div className="flex flex-wrap justify-between items-center gap-3 py-2 border-b border-slate-800">
                <div>
                  <div className="font-semibold text-white">App Sounds &amp; Call Ringtone</div>
                  <div className="text-[11px] text-slate-400">Ringtone, connect/hang-up, message chime, notifications &amp; camera shutter (ads stay muted).</div>
                </div>
                <button
                  type="button"
                  onClick={toggleSoundMuted}
                  className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 ${
                    soundMuted ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                  }`}
                >
                  {soundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{soundMuted ? 'Muted' : 'Sound ON'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-slate-400 mr-1">Test sounds:</span>
                <button
                  type="button"
                  onClick={() => {
                    if (soundMuted) toggleSoundMuted();
                    playIncomingCallRingtone();
                    window.setTimeout(() => stopAllCallSounds(), 2200);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                >
                  Ringtone
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (soundMuted) toggleSoundMuted();
                    playMessageReceivedSound();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                >
                  Message
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (soundMuted) toggleSoundMuted();
                    playNotificationSound();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                >
                  Notification
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (soundMuted) toggleSoundMuted();
                    playMatchFoundSound();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                >
                  Match Found
                </button>
              </div>
            </div>

            <BrandLogoSettings showToast={showToast} />

            <CallRingtoneSettings
              soundMuted={soundMuted}
              onUnmuteSound={() => {
                if (soundMuted) toggleSoundMuted();
              }}
              showToast={showToast}
              onSendTrackToVideoCall={(track) => {
                window.dispatchEvent(new CustomEvent('orio-send-to-video-call', { detail: { track } }));
                setShowCallMusicDrawer(true);
              }}
            />
          </div>
        )}

        {/* --- 19. DEDICATED PRIVACY POLICY PAGE (/privacy or #privacy) --- */}
        {activeTab === 'privacy-policy' && (
          <SecurityAndPrivacyView
            lang={lang}
            currentUserId={user.email || user.userId || 'guest-user'}
            userProfileId={user.profileId}
            privacy={msgPrivacy}
            ageVerifyStatus={ageVerifyStatus}
            onOpenAgeModal={() => setAgeModalOpen(true)}
            onUpdateExtendedPrivacy={handleUpdateExtendedPrivacy}
            onResetCookies={() => {
              localStorage.removeItem('oriolivecall_cookie_consent');
              setCookieConsentOpen(true);
              setCookie18Checked(false);
              showToast('Cookie preferences reset. Please review the 18+ checkmark banner.', 'info');
            }}
            onClearLocalData={() => {
              setThemeMode('dark');
              setCookieConsentStatus(null);
              setCookie18Checked(false);
              setGoogle18Checked(false);
              setGuidelinesAgreed(false);
              showToast(
                lang === 'bn'
                  ? 'ঐচ্ছিক ব্রাউজার ডেটা (থিম, লোগো, রিংটোন ও কুকি পছন্দ) মুছে ফেলা হয়েছে।'
                  : 'Optional browser data (theme, uploaded logo, ringtones & cookie preferences) cleared.',
                'success'
              );
            }}
            showToast={showToast}
          />
        )}

        {/* --- MULTIPLAYER LIVE LOUNGE (5+ PEOPLE VIDEO CALL & LIVE CHAT) --- */}
        {activeTab === ('multiplayer' as any) && (
          <MultiplayerLiveLounge
            currentUserId={user.email || user.userId || 'guest-user'}
            currentUserName={user.name || 'User'}
            currentUserProfileId={user.profileId || 'ORI-100001'}
            socket={socket}
            showToast={showToast}
          />
        )}

        {/* --- 18, 20, 21. LEGAL, SAFETY RULES & TERMS PAGES --- */}
        {['help', 'terms', 'guidelines'].includes(activeTab) && (
          <div className="max-w-4xl mx-auto p-4 sm:p-8 space-y-6 w-full flex-1 text-[#0F172A] dark:text-slate-100">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <BrandMark size="sm" alt="OrioLiveCall" />
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white capitalize">
                    {activeTab.replace('-', ' ')}
                  </h1>
                  <p className="text-xs text-[#334155] dark:text-slate-300">
                    {lang === 'bn'
                      ? 'OrioLiveCall অফিশিয়াল শর্তাবলী, নিরাপত্তা নীতি এবং বুদ্ধিবৃত্তিক সম্পত্তি সুরক্ষা'
                      : 'OrioLiveCall Official Terms, Platform Safety Rules & Intellectual Property Notice'}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-sm text-sm text-[#334155] dark:text-slate-300 leading-relaxed space-y-4">
              <p>
                <strong className="text-[#0F172A] dark:text-white">18+ Strict Eligibility &amp; License Disclaimer:</strong>{' '}
                OrioLiveCall is exclusively for verified adults aged 18+. Use of this site constitutes acceptance of our age requirement, essential security cookies, and safety rules.
              </p>
              <p>
                <strong className="text-[#0F172A] dark:text-white">Sensitive Content Policy (18+):</strong>{' '}
                {contentPolicy.allowSensitiveContent
                  ? 'Adult/sensitive 18+ content is currently allowed on this website for consenting adults.'
                  : 'Sensitive adult content filtering is currently active.'}{' '}
                Harmful, violent, underage, self-harm, and scam/illegal uploads, livestreams, and messages remain strictly prohibited at all times.
              </p>
              <p>
                <strong className="text-[#0F172A] dark:text-white">Private Content &amp; Privacy-First Defaults:</strong>{' '}
                Private rooms enforce server-side access permissions; unauthorized links cannot be accessed. Default messaging rules route unknown senders to Message Requests, and users may block or report anyone anytime inside the app.
              </p>
              <p>
                <strong className="text-[#0F172A] dark:text-white">WebRTC Calls &amp; No Secret Recording:</strong>{' '}
                All 1-on-1 live video and audio calls require explicit camera/microphone consent, activate media only during calls, and stop tracks immediately when a call ends without secret recording.
              </p>

              {/* STRICT ANTI-COPY & UNAUTHORIZED LINKING NOTICE */}
              <div className="p-5 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-rose-500/35 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'বুদ্ধিবৃত্তিক সম্পত্তি ও অননুমোদিত লিংকিং নিষেধাজ্ঞা'
                        : 'Intellectual Property & Unauthorized Linking'}
                    </span>
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200">
                    No Cloning / No Framing
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs sm:text-sm text-[#334155] dark:text-slate-200 list-disc pl-5">
                  <li>
                    {lang === 'bn'
                      ? 'OrioLiveCall-এর সমস্ত ডিজাইন, UI লেআউট, কাস্টম কোড, ব্র্যান্ডিং এবং লোগো সংরক্ষিত বুদ্ধিবৃত্তিক সম্পত্তি।'
                      : 'All design, UI layout, custom code, branding, and logos of OrioLiveCall are protected intellectual property.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'লিখিত অনুমতি ছাড়া এই ওয়েবসাইটের ডিজাইন, কোড বা অ্যাসেট কপি করা, ক্লোন করা, স্ক্র্যাপিং করা, পুনঃপ্রকাশ বা পুনঃবণ্টন করা কঠোরভাবে নিষিদ্ধ।'
                      : 'Copying, cloning, scraping, reproducing, or redistributing the website design, code, or assets without explicit written permission is strictly prohibited.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'অনুমতি ছাড়া বহিরাগত ওয়েবসাইট বা অ্যাপ থেকে OrioLiveCall-এ লিংকিং, ফ্রেমিং বা এম্বেডিং করা নিষিদ্ধ এবং এর ফলে সংশ্লিষ্ট সাইট বা অ্যাকাউন্ট ব্লক, অ্যাক্সেস সীমিতকরণ বা টেকডাউন পদক্ষেপ নেওয়া হতে পারে।'
                      : 'Linking, framing, or embedding OrioLiveCall from unauthorized external websites or apps without permission is prohibited and may result in blocking, access restriction, or takedown action against the offending site/account.'}
                  </li>
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  onClick={() => setActiveTab('privacy-policy')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Shield className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'প্রাইভেসি পলিসি খুলুন (/privacy)' : 'Open Privacy Policy (/privacy)'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* --- 22. ADMIN & SAFETY MODERATION DASHBOARD --- */}
        {activeTab === 'admin' && (
          <div className="max-w-6xl mx-auto p-8 space-y-6 w-full flex-1">
            <div className="flex items-center justify-between">
              <h1 className="text-3xl font-bold text-white flex items-center gap-3">
                <ShieldAlert className="w-8 h-8 text-rose-500" />
                <span>Admin & Safety Moderation Dashboard</span>
              </h1>
              <button
                onClick={fetchModerationReports}
                className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white"
              >
                Refresh Queue
              </button>
            </div>
            <div className="grid md:grid-cols-3 gap-6">
              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-2">
                <div className="text-xs text-slate-400">Firebase Project</div>
                <div className="text-sm font-bold text-emerald-400">{firebaseOnline ? 'Connected & Rules Deployed' : 'Checking...'}</div>
              </div>
              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-2">
                <div className="text-xs text-slate-400">Open Moderation Reports</div>
                <div className="text-2xl font-bold text-rose-400">
                  {moderationReports.filter(r => r.status === 'pending').length}
                </div>
              </div>
              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-2">
                <div className="text-xs text-slate-400">Sensitive Content (18+)</div>
                <div className={`text-xl font-bold ${contentPolicy.allowSensitiveContent ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {contentPolicy.allowSensitiveContent ? 'Allowed (18+)' : 'Filtered'}
                </div>
              </div>
            </div>

            <div className="p-6 rounded-3xl bg-slate-900 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-white">Auto-Approve Uploads (No Manual Queue)</h2>
                <p className="text-xs text-slate-300 max-w-2xl">
                  When enabled, regular videos, shorts, comments, and posts publish immediately without waiting for manual admin review. Illegal and severe harm protections (underage, self-harm, violence/gore, terrorism, scams/phishing) always stay permanently ON.
                </p>
              </div>
              <button
                type="button"
                disabled={savingContentPolicy}
                onClick={() => handleToggleAutoApprove(!contentPolicy.autoApproveContent)}
                className={`shrink-0 px-5 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                  contentPolicy.autoApproveContent
                    ? 'bg-emerald-600/25 border-emerald-500/60 text-emerald-200 hover:bg-emerald-600/35'
                    : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {savingContentPolicy
                  ? 'Saving...'
                  : contentPolicy.autoApproveContent
                  ? 'Auto-Approve ON'
                  : 'Manual Review ON'}
              </button>
            </div>

            <div className="p-6 rounded-3xl bg-slate-900 border border-purple-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-white">Allow Sensitive Content (18+)</h2>
                <p className="text-xs text-slate-300 max-w-2xl">
                  When enabled, adult/sensitive 18+ text and uploads are permitted across the website. Severe safety protections against harmful, violent, underage, self-harm, and scam/illegal content always stay permanently ON.
                </p>
              </div>
              <button
                type="button"
                disabled={savingContentPolicy}
                onClick={() => handleToggleSensitiveContent(!contentPolicy.allowSensitiveContent)}
                className={`shrink-0 px-5 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                  contentPolicy.allowSensitiveContent
                    ? 'bg-emerald-600/25 border-emerald-500/60 text-emerald-200 hover:bg-emerald-600/35'
                    : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {savingContentPolicy
                  ? 'Saving...'
                  : contentPolicy.allowSensitiveContent
                  ? 'Enabled · Click to Filter'
                  : 'Filtered · Click to Allow'}
              </button>
            </div>

            <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
              <h2 className="text-lg font-bold text-white">Reported Content & Human Moderation Queue</h2>
              {moderationReports.length === 0 ? (
                <p className="text-xs text-slate-400">No safety reports submitted yet.</p>
              ) : (
                <div className="space-y-3">
                  {moderationReports.map(rep => (
                    <div key={rep.id} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="font-bold text-white">
                          [{rep.targetType.toUpperCase()}] {rep.targetId}
                          <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] ${rep.status === 'pending' ? 'bg-amber-500/20 text-amber-300' : rep.status === 'removed' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                            {rep.status}
                          </span>
                        </div>
                        <div className="text-slate-400">Reason: {rep.reason} • Reporter: {rep.reporterId}</div>
                      </div>
                      {rep.status === 'pending' && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={async () => {
                              await fetch('/api/moderation/resolve', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ reportId: rep.id, decision: 'approve_safe' }),
                              });
                              fetchModerationReports();
                              showToast('Marked content safe.', 'info');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold"
                          >
                            Approve Safe
                          </button>
                          <button
                            onClick={async () => {
                              await fetch('/api/moderation/resolve', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ reportId: rep.id, decision: 'remove' }),
                              });
                              fetchModerationReports();
                              showToast('Content removed.', 'success');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold"
                          >
                            Remove Content
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-white">Post-Call Quality & Experience Ratings</h2>
                <button
                  type="button"
                  onClick={fetchCallRatings}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Refresh Ratings
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">Total Call Ratings</div>
                  <div className="text-xl font-bold text-white mt-1">{callRatingSummary?.totalCount ?? 0}</div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">Avg. Experience Score</div>
                  <div className="text-xl font-bold text-amber-400 mt-1">
                    {callRatingSummary?.averageOverall ? `${callRatingSummary.averageOverall} / 5` : 'No ratings yet'}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">Avg. Audio/Video Quality</div>
                  <div className="text-xl font-bold text-emerald-400 mt-1">
                    {callRatingSummary?.averageCallQuality ? `${callRatingSummary.averageCallQuality} / 5` : 'No ratings yet'}
                  </div>
                </div>
              </div>
              {callRatingSummary && callRatingSummary.ratings.length > 0 && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {callRatingSummary.ratings.slice(0, 10).map((r) => (
                    <div key={r.id} className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="font-bold text-white inline-flex items-center gap-1.5 flex-wrap">
                          <span>{r.partnerName}</span>
                          <span className="inline-flex items-center gap-1 text-slate-200 font-medium">
                            (<CountryFlag country={r.partnerCountry} size="xs" />
                            <span>{r.partnerCountry}</span>)
                          </span>
                          <span>· {r.actionTrigger === 'next_person' ? 'Next Person' : 'End Call'}</span>
                        </div>
                        <div className="text-slate-400">
                          Experience: {r.overallRating}/5 · Quality: {r.callQualityRating}/5 ({r.videoQuality})
                          {r.tags.length > 0 ? ` · ${r.tags.join(', ')}` : ''}
                        </div>
                        {r.comment && <div className="text-slate-300 italic">"{r.comment}"</div>}
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {new Date(r.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-white">User Adult 18+ Verification &amp; Safety Suspensions</h2>
                <button
                  type="button"
                  onClick={fetchAdminUsers}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Refresh Users
                </button>
              </div>
              {adminUsers.length === 0 ? (
                <p className="text-xs text-slate-400">No user verification or safety records loaded yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {adminUsers.map((u) => {
                    const userReportsCount = moderationReports.filter(
                      (r) => r.targetId === u.id || r.targetId === u.name || r.targetId === u.profileId
                    ).length;
                    return (
                    <div
                      key={u.id}
                      className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-white flex items-center gap-2 flex-wrap">
                          <span>{u.name}</span>
                          <span className="text-[10px] font-mono text-purple-300">{u.profileId}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              u.ageStatus === 'verified'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : u.ageStatus === 'rejected'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            18+ Status: {u.ageStatus}
                          </span>
                          {u.suspended && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                              SUSPENDED
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {u.country} • Reports against user: {userReportsCount}
                          {u.suspendedReason ? ` • Reason: ${u.suspendedReason}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const nextSuspended = !u.suspended;
                          const res = await fetch('/api/admin/users/suspend', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              targetUserId: u.id,
                              suspended: nextSuspended,
                              reason: nextSuspended ? 'Suspended by safety moderation admin' : '',
                            }),
                          });
                          if (res.ok) {
                            fetchAdminUsers();
                            showToast(
                              nextSuspended ? `Suspended ${u.name}.` : `Restored ${u.name}.`,
                              'info'
                            );
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl font-bold text-xs shrink-0 ${
                          u.suspended
                            ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                            : 'bg-rose-600 text-white hover:bg-rose-500'
                        }`}
                      >
                        {u.suspended ? 'Unsuspend' : 'Suspend User'}
                      </button>
                    </div>
                  );})}
                </div>
              )}
            </div>

            <AdminPromoManager
              promotions={promotions}
              onPromotionsUpdated={setPromotions}
              showToast={showToast}
            />
          </div>
        )}
      </main>

      {/* --- FLOATING GOOGLE COOKIES & AUTH NOTIFICATION (WITH SOUND EFFECT) --- */}
      <GoogleCookiesNotification
        open={cookieConsentOpen && !isFullscreen && !activeInstagramCall}
        age18Confirmed={cookie18Checked}
        guidelinesAgreed={guidelinesAgreed}
        onToggleAge18={(checked) => {
          setCookie18Checked(checked);
          setGoogle18Checked(checked);
          setAgeLicenseAgreed(checked);
          if (checked) localStorage.setItem('oriolivecall_age18_confirmed', 'true');
          else localStorage.removeItem('oriolivecall_age18_confirmed');
        }}
        onToggleGuidelines={(checked) => {
          setGuidelinesAgreed(checked);
          if (checked) localStorage.setItem('oriolivecall_guidelines_agreed', 'true');
          else localStorage.removeItem('oriolivecall_guidelines_agreed');
        }}
        onAccept={handleAcceptGoogleCookies}
        onDecline={handleEssentialOnlyCookies}
        onOpenGuidelines={() => {
          setActiveTab('guidelines');
        }}
      />

      {/* --- REFERENCE LOGIN MODAL (QUICK NAME / YEARS / GENDER CALL SETUP) --- */}
      {showReferenceLoginModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowReferenceLoginModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-xl p-4 overflow-y-auto"
        >
          <ReferenceLoginScreen
            initialName={user.name}
            initialGender={user.gender}
            initialTargetGender={preferences.targetGender}
            initialAge={user.age}
            avatarUrl={user.avatar}
            currentUserId={user.email || user.userId || 'guest-user'}
            currentUserProfileId={user.profileId || 'ORI-100001'}
            firebaseUser={firebaseUser}
            authLoading={authLoading}
            onStartChat={handleStartReferenceChat}
            onOpenPrivateMessageWithPeer={(peerId) => {
              setShowReferenceLoginModal(false);
              setSelectedDmPeer(peerId);
              setActiveTab('messages');
              fetchMessages();
              fetchMyFriends();
            }}
            onStartDirectCall={(peerId, peerName, callType, peerProfileId, peerAvatar) => {
              setShowReferenceLoginModal(false);
              startDirectCall(peerId, peerName, callType || 'video', peerProfileId, peerAvatar);
            }}
            onGoogleSignIn={handleGoogleSignIn}
            onOpenPrivacyPage={() => {
              setShowReferenceLoginModal(false);
              setActiveTab('privacy-policy');
            }}
            onCloseModal={() => setShowReferenceLoginModal(false)}
            showToast={showToast}
          />
        </div>
      )}

      {/* --- POST-CALL RATING & QUALITY FEEDBACK MODAL --- */}
      {postCallFeedbackSession && !isFullscreen && (
        <PostCallRatingModal
          lang={lang}
          session={postCallFeedbackSession}
          submitting={submittingCallRating}
          onSubmit={handleSubmitPostCallRating}
          onSkip={() => proceedAfterPostCallRating(postCallFeedbackSession)}
          onReportIssue={() => {
            const reportedTarget = postCallFeedbackSession.partnerName || 'call-partner';
            setPostCallFeedbackSession(null);
            handleOpenReport('user', reportedTarget);
          }}
        />
      )}

      {/* --- MEMBER PROFILE MODAL --- */}
      {selectedProfileForModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedProfileForModal(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-4"
        >
          <div className="w-full max-w-lg p-8 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white">Member Profile</h3>
              <button onClick={() => setSelectedProfileForModal(null)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex items-center gap-6">
              <img src={selectedProfileForModal.avatar} alt="" className="w-20 h-20 rounded-2xl object-cover border-2 border-purple-500" />
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-white">{selectedProfileForModal.name}</h2>
                <p className="text-xs font-mono text-purple-300">{selectedProfileForModal.username}</p>
                {selectedProfileForModal.profileId && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="px-2 py-0.5 rounded-md bg-purple-600/25 border border-purple-500/40 font-mono text-[11px] font-bold text-purple-200">
                      {selectedProfileForModal.profileId}
                    </span>
                    <button
                      onClick={() => handleCopyProfileId(selectedProfileForModal.profileId)}
                      className="text-[11px] text-purple-300 hover:text-white flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Copy ID
                    </button>
                    <button
                      onClick={() => handleShareProfileLink(selectedProfileForModal.profileId)}
                      className="text-[11px] text-purple-300 hover:text-white flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" /> Share
                    </button>
                  </div>
                )}
              </div>
            </div>
            <p className="text-xs text-slate-300 bg-slate-950 p-4 rounded-2xl">{selectedProfileForModal.bio}</p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  handleToggleFollow(selectedProfileForModal.id);
                }}
                className="flex-1 py-3 rounded-xl bg-slate-800 text-slate-200 font-bold text-xs hover:bg-slate-700"
              >
                {follows.includes(selectedProfileForModal.id) ? 'Following (Free)' : 'Follow Free'}
              </button>
              <button
                onClick={() => {
                  const target = selectedProfileForModal.username || selectedProfileForModal.id;
                  setSelectedProfileForModal(null);
                  setSelectedDmPeer(target);
                  setActiveTab('messages');
                  fetchMessages();
                  fetchMyFriends();
                }}
                className="flex-1 py-3 rounded-xl bg-purple-600 text-white font-bold text-xs hover:bg-purple-500"
              >
                Send Message
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- SAFETY REPORT MODAL --- */}
      {reportModalTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setReportModalTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-4"
        >
          <form onSubmit={handleSubmitReport} className="w-full max-w-md p-7 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Flag className="w-4 h-4 text-rose-400" />
                <span>Report {reportModalTarget.targetType}</span>
              </h3>
              <button type="button" onClick={() => setReportModalTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300">Reason for Safety Report</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                <option value="Inappropriate or explicit content">Inappropriate or explicit content</option>
                <option value="Harassment or unsolicited spam">Harassment or unsolicited spam</option>
                <option value="Underage or impersonation concern">Underage or impersonation concern</option>
                <option value="Illegal or harmful content">Illegal or harmful content</option>
              </select>
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={() => setReportModalTarget(null)} className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold">
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      <footer className="relative z-10 bg-white/95 dark:bg-[#05060f]/90 backdrop-blur-xl pt-6 pb-24 sm:pb-24 px-6 sm:pr-44 border-t border-[#CBD5E1] dark:border-white/[0.08] text-center text-xs text-[#334155] dark:text-slate-300 flex flex-col items-center justify-center gap-3 transition-colors duration-200">
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 flex-wrap">
          <div className="flex items-center gap-2.5 text-[#0F172A] dark:text-slate-200 font-medium">
            <BrandMark size="xs" alt="OrioLiveCall" eager={false} />
            <p>{t.rightsReserved}</p>
          </div>
          <div className="flex items-center gap-3 text-xs flex-wrap justify-center">
            <a
              href="#privacy"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('privacy-policy');
              }}
              className="text-indigo-700 dark:text-purple-300 hover:text-indigo-900 dark:hover:text-white font-bold underline flex items-center gap-1"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'প্রাইভেসি পলিসি' : 'Privacy Policy'}</span>
            </a>
            <span>·</span>
            <button onClick={() => setActiveTab('terms')} className="text-[#334155] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white font-medium cursor-pointer">Terms</button>
            <span>·</span>
            <button onClick={() => setActiveTab('guidelines')} className="text-[#334155] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white font-medium cursor-pointer">Guidelines</button>
            <span>·</span>
            <a
              href="https://asiaso.org/4/b1b9dd246c5bb5bcda264d4da82a4ced"
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={() => {
                recordAdRuntimeEvent({
                  slot: 'Footer Sponsored Ad Link',
                  url: 'https://asiaso.org/4/b1b9dd246c5bb5bcda264d4da82a4ced',
                  targetBlank: true,
                  status: 'opened',
                });
              }}
              className="text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 font-semibold flex items-center gap-1"
              title="Sponsored Ad / বিজ্ঞাপন"
            >
              <span>{lang === 'bn' ? 'বিজ্ঞাপন (Sponsored)' : 'Sponsored Ad'}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
        <p className="max-w-3xl text-[11px] text-[#334155] dark:text-slate-400 leading-relaxed">
          {lang === 'bn'
            ? 'বুদ্ধিবৃত্তিক সম্পত্তি ও লিংকিং সতর্কতা: অনুমতি ছাড়া OrioLiveCall-এর ডিজাইন, কোড বা ব্র্যান্ডিং কপি, ক্লোন, ফ্রেমিং বা অননুমোদিত বহিরাগত লিংকিং সম্পূর্ণ নিষিদ্ধ এবং ব্লক বা টেকডাউনের আওতাভুক্ত।'
            : 'Intellectual Property & Anti-Linking Notice: Copying, cloning, scraping, framing, or unauthorized external linking to OrioLiveCall design, code, or branding is strictly prohibited and subject to access restriction, blocking, or takedown action.'}
        </p>
      </footer>

      {/* --- FLOATING CALL PRIVACY NOTICE & QUICK SETTINGS WIDGET --- */}
      {!isFullscreen && (
        <div className="fixed z-40 transition-all bottom-20 left-4 sm:left-6">
          <button
            onClick={() => setShowFloatingSecurityWidget(true)}
            className="group flex items-center gap-2 px-3 py-2 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-[#CBD5E1] dark:border-purple-500/40 hover:border-indigo-500 text-[#0F172A] dark:text-white shadow-xl transition-all text-xs font-bold cursor-pointer"
            title="Open Call Privacy Notice & Quick Controls"
          >
            <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center group-hover:scale-105 transition-transform">
              <Shield className="w-3.5 h-3.5" />
            </div>
            <div className="text-left leading-tight">
              <div className="flex items-center gap-1.5 text-[11px] text-[#0F172A] dark:text-white">
                <span>Call Privacy Notice</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              </div>
              <div className="text-[9px] text-[#334155] dark:text-slate-300 font-medium">
                {ageVerifyStatus?.verified ? '18+ Confirmed • No Secret Recording' : 'Camera & Mic Only in Calls'}
              </div>
            </div>
          </button>
        </div>
      )}

      {/* --- POPUP CALL PRIVACY NOTICE & CONTROLS MODAL --- */}
      {showFloatingSecurityWidget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowFloatingSecurityWidget(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xl p-4"
        >
          <div className="w-full max-w-lg p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto text-[#0F172A] dark:text-white">
            <div className="flex items-center justify-between pb-3 border-b border-[#CBD5E1] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                    OrioLiveCall Privacy Notice
                  </h3>
                  <p className="text-[11px] text-[#334155] dark:text-slate-300">
                    Camera &amp; Mic Active Only During Calls • No Built-In Secret Recording
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowFloatingSecurityWidget(false)}
                className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-slate-300 hover:bg-slate-200 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[10px] text-[#334155] dark:text-slate-400">Caller Profile ID</div>
                <div className="font-bold text-[#0F172A] dark:text-white font-mono">{user.profileId || user.userId}</div>
                <div className="text-[10px] text-[#334155] dark:text-slate-300">Session routing ID</div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[10px] text-[#334155] dark:text-slate-400">Camera &amp; Microphone</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400">Calls Only</div>
                <div className="text-[10px] text-[#334155] dark:text-slate-300">No background recording</div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[10px] text-[#334155] dark:text-slate-400">18+ Confirmation</div>
                <div className="font-bold text-[#0F172A] dark:text-purple-300">{ageVerifyStatus?.verified ? '18+ Confirmed' : 'Check Required'}</div>
                <div className="text-[10px] text-[#334155] dark:text-slate-300">Self-confirmed access</div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[10px] text-[#334155] dark:text-slate-400">Local Preferences</div>
                <div className="font-bold text-indigo-700 dark:text-indigo-300">Browser Storage</div>
                <div className="text-[10px] text-[#334155] dark:text-slate-300">Theme, logo &amp; ringtones</div>
              </div>
            </div>

            {/* Quick Live Toggles in Modal */}
            <div className="p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-[#0F172A] dark:text-white">Show Online Status</div>
                  <div className="text-[10px] text-[#334155] dark:text-slate-400">Control if peers can see when you are active.</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdateExtendedPrivacy({ showOnlineStatus: !msgPrivacy.showOnlineStatus })}
                  className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 cursor-pointer ${msgPrivacy.showOnlineStatus ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-700'}`}
                >
                  <div className={`w-5 h-5 rounded-full bg-white transition-transform ${msgPrivacy.showOnlineStatus ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-[#CBD5E1] dark:border-slate-800/80">
                <div>
                  <div className="font-bold text-[#0F172A] dark:text-white">Appear in Global Friends</div>
                  <div className="text-[10px] text-[#334155] dark:text-slate-400">Public directory discovery toggle.</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdateExtendedPrivacy({ showInGlobalFriends: !msgPrivacy.showInGlobalFriends })}
                  className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 cursor-pointer ${msgPrivacy.showInGlobalFriends ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'}`}
                >
                  <div className={`w-5 h-5 rounded-full bg-white transition-transform ${msgPrivacy.showInGlobalFriends ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                onClick={() => {
                  setShowFloatingSecurityWidget(false);
                  setActiveTab('privacy-policy');
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Open Full Privacy Policy (/privacy)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- GLOBAL OFFLINE BANNER (SHOWN ONLY WHEN DISCONNECTED) --- */}
      {!isBrowserOnline && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full bg-rose-950/95 border border-rose-500/50 text-rose-100 text-xs font-bold shadow-2xl flex items-center gap-2 backdrop-blur-md">
          <span className="w-2 h-2 rounded-full bg-rose-400" />
          <span>
            {lang === 'bn'
              ? 'আপনি অফলাইনে আছেন — ইন্টারনেট ফিরলে কল ও AI চালু হবে।'
              : 'You are offline — calls & AI will resume when reconnected.'}
          </span>
        </div>
      )}

      {/* --- FLOATING ORIO AI HELP CENTER (VISIBLE ACROSS ALL PAGES, NON-BLOCKING) --- */}
      {!isFullscreen && !activeInstagramCall && chatState !== 'connected' && chatState !== 'reconnecting' && chatState !== 'confirming' && (
        <OrioAiHelpCenter
          lang={lang}
          onChangeLang={setLang}
          userProfileId={user.profileId || 'ORI-100004'}
          userName={user.name}
          balance={0}
          activeSubsCount={0}
          isOnline={isBrowserOnline}
          socketConnected={socketConnected}
          socket={socket}
          onNavigateTab={(tab) => setActiveTab(tab as any)}
          onExecuteAction={handleOrioAiAction}
          bottomOffsetClass="bottom-16"
          showToast={showToast}
        />
      )}

      {/* --- PERSISTENT GLOBAL IN-CALL MUSIC CENTER & NOTIFICATION-STYLE FLOATING BAR --- */}
      <InCallMusicPlayer
        drawerOpen={showCallMusicDrawer}
        onCloseDrawer={() => setShowCallMusicDrawer(false)}
        onOpenDrawer={() => {
          setShowCallMusicDrawer(true);
          setShowCallSettings(false);
          setShowFilterMenu(false);
        }}
        stopSignal={callMusicStopSignal}
        onPlaybackChange={handleCallMusicPlaybackChange}
        lang={lang}
        showToast={showToast}
      />

      {/* --- REAL 1:1 LIVE WEBRTC VIDEO / VOICE CALLING MODAL --- */}
      {activeInstagramCall && (
        <InstagramVideoCallingModal
          session={activeInstagramCall}
          currentUserId={firebaseUser?.email || user.email || user.userId || 'guest-user'}
          currentUserName={user.name || 'User'}
          currentUserProfileId={user.profileId || user.userId || 'ORI-USER'}
          currentUserAvatar={user.avatar}
          socket={socket}
          iceServers={webrtcConfig.iceServers}
          onEndCall={() => {
            stopIncomingCallRingtone();
            setActiveInstagramCall(null);
          }}
          showToast={showToast}
        />
      )}

      {/* --- AUTO GOOGLE SIGN-IN PROMPT ON EVERY VISIT --- */}
      {showAutoGooglePrompt && !showGoogleAccountModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAutoGooglePrompt(false);
          }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-in fade-in duration-200"
        >
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-purple-500/50 shadow-2xl p-6 space-y-4 relative">
            <button
              type="button"
              onClick={() => setShowAutoGooglePrompt(false)}
              className="absolute top-4 right-4 p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-col items-center text-center gap-2.5 pt-1">
              <BrandMark size="xl" alt="OrioLiveCall" className="!w-16 !h-16 !rounded-2xl" />
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-white leading-tight">
                  Welcome to OrioLiveCall
                </h2>
                <p className="text-[11px] text-purple-300 mt-0.5">
                  গুগল দিয়ে লগইন করুন • Sign in with Google
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Sign in with Google on every visit to keep your permanent User ID saved, call or message anyone directly, and protect all your chat history permanently.
            </p>
            <p className="text-[11px] text-purple-200/90 leading-relaxed">
              নিরাপদে সবার সাথে কল ও মেসেজ করতে এবং আপনার স্থায়ী User ID ও সকল মেসেজ সেভ রাখতে Google দিয়ে লগইন করুন।
            </p>

            <div className="p-3 rounded-2xl bg-slate-950 border border-emerald-500/35 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] text-slate-400">Saved Permanent User ID</div>
                  <div className="text-xs font-mono font-bold text-white truncate">
                    {user.profileId || user.userId}
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 shrink-0">
                Saved
              </span>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleSignIn}
                className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs flex items-center justify-center gap-2.5 shadow-lg transition-all cursor-pointer disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                </svg>
                <span>{authLoading ? 'Connecting...' : 'Continue with Google / গুগল দিয়ে লগইন'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAutoGooglePrompt(false);
                  setShowGoogleAccountModal(true);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs transition-colors"
              >
                Choose Another Google Account
              </button>

              <button
                type="button"
                onClick={() => setShowAutoGooglePrompt(false)}
                className="w-full py-2 text-[11px] font-medium text-slate-400 hover:text-white transition-colors"
              >
                Skip for this visit / পরে লগইন করবো
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- GOOGLE ID & ACCOUNT SELECTOR MODAL --- */}
      <GoogleAccountSelectorModal
        isOpen={showGoogleAccountModal}
        onClose={() => setShowGoogleAccountModal(false)}
        onSelectAccount={handleSelectGoogleAccount}
        currentEmail="princemahid901@gmail.com"
        currentName="Prince Mahid"
        currentGoogleId="GID-806935480144-901"
        showToast={showToast}
      />

      <AdAuditInspectorDrawer
        open={adDebugOpen}
        onClose={() => setAdDebugOpen(false)}
      />

      {/* --- REWARD SPONSORED AD GATE MODAL FOR FREE VIDEO CONNECT --- */}
      {showRewardAdModal && (
        <div
          role="dialog"
          aria-label="Reward Unlock: Free Video Connect"
          onClick={() => setShowRewardAdModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xl p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm sm:max-w-md p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-purple-500/50 shadow-2xl space-y-4 text-[#0F172A] dark:text-white animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-purple-600 to-pink-600 text-white flex items-center justify-center shadow-lg shadow-purple-600/30">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                    {lang === 'bn' ? 'রিওয়ার্ড আনলক: ফ্রি ভিডিও কানেক্ট' : 'Reward Unlock: Free Video Connect'}
                  </h3>
                  <p className="text-[11px] text-[#334155] dark:text-slate-400">
                    {lang === 'bn' ? 'স্পন্সরড অ্যাড দেখে ফ্রি কল শুরু করুন' : 'Sponsored Reward Access'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRewardAdModal(false)}
                className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-2 text-xs text-[#334155] dark:text-slate-300">
              <p className="font-semibold text-[#0F172A] dark:text-white">
                {lang === 'bn'
                  ? 'বিনামূল্যে লাইভ ভিডিও কানেক্ট সেশন চালু রাখতে একটি কুইক স্পন্সরড রিওয়ার্ড অ্যাড দেখুন।'
                  : 'Watch a quick sponsored ad reward to enter Free Video Connect.'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'অ্যাড ট্যাব খোলার পর আপনি সাথে সাথে লাইভ কল রুমে প্রবেশ করবেন এবং কল চলাকালীন কোনো বাধা আসবে না।'
                  : 'Clicking the button below opens the sponsored partner link in a new tab and unlocks your call session for this visit.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={handleWatchRewardAdAndEnter}
                className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-purple-600 hover:brightness-110 text-white text-xs font-extrabold shadow-xl shadow-purple-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <ExternalLink className="w-4 h-4" />
                <span>{lang === 'bn' ? 'স্পন্সরড রিওয়ার্ড দেখে প্রবেশ করুন' : 'Watch Sponsored Reward & Enter'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowRewardAdModal(false)}
                className="py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-300 text-xs font-bold cursor-pointer transition-colors"
              >
                {lang === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
