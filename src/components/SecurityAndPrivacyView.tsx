import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Video,
  Cookie,
  UserCheck,
  FileText,
  Activity,
  RefreshCw,
  Users,
  MessageSquare,
  MicOff,
  Trash2,
  Scale,
  Megaphone,
  Database,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { UserPrivacySettings, AgeVerificationPublicStatus } from '../types/orio';
import { BrandMark } from './BrandMark';
import { clearSavedBrandLogo } from '../utils/brandLogo';

interface SecurityAndPrivacyViewProps {
  lang: 'en' | 'bn';
  currentUserId: string;
  userProfileId?: string;
  privacy: UserPrivacySettings;
  ageVerifyStatus: AgeVerificationPublicStatus | null;
  onOpenAgeModal: () => void;
  onUpdateExtendedPrivacy: (patch: Partial<UserPrivacySettings>) => void;
  onResetCookies: () => void;
  onClearLocalData?: () => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export const SecurityAndPrivacyView: React.FC<SecurityAndPrivacyViewProps> = ({
  lang,
  currentUserId: _currentUserId,
  userProfileId,
  privacy,
  ageVerifyStatus,
  onOpenAgeModal,
  onUpdateExtendedPrivacy,
  onResetCookies,
  onClearLocalData,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<'policy' | 'controls' | 'notice'>('policy');
  const [diagnosticsRunning, setDiagnosticsRunning] = useState(false);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [diagnosticsResult, setDiagnosticsResult] = useState<{
    webrtc: boolean;
    cookies: boolean;
    age: boolean;
  }>({
    webrtc: typeof window !== 'undefined' && Boolean(window.RTCPeerConnection),
    cookies: typeof navigator !== 'undefined' && navigator.cookieEnabled,
    age: Boolean(ageVerifyStatus?.verified),
  });

  const isBn = lang === 'bn';

  const t = {
    en: {
      pageBadge: 'OrioLiveCall Privacy Policy • /privacy',
      title: 'Privacy Policy & Call Privacy Controls',
      subtitle:
        'A transparent explanation of what data OrioLiveCall processes, how camera and microphone permissions work during calls, what is stored in your browser, and how third-party advertising scripts operate.',
      callNoticeBadge: 'Call Privacy Notice: Camera & Mic Active Only During Calls • No Built-In Secret Recording',
      lastUpdated: 'Effective Date: 2026 • Bilingual Policy (EN / BN)',
      tabPolicy: 'Privacy Policy',
      tabControls: 'Privacy & Visibility Controls',
      tabNotice: 'No Secret Recording & Technical Check',
      noRecordingHeading: 'No Secret Recording Policy',
      noRecordingPoints: [
        'OrioLiveCall does NOT run any background or hidden audio/video recording during calls or on idle screens.',
        'Your camera and microphone activate ONLY when you explicitly start a call, accept an incoming call, or turn on camera preview.',
        'As soon as you end, decline, or exit a call, active media stream tracks are stopped immediately (track.stop()) and detached from the video element.',
        'Our calling client does not save or upload call recordings to local disk or cloud storage.',
      ],
      adult18Title: '18+ Eligibility Confirmation',
      adult18Verified: '18+ Confirmed',
      adult18Unverified: 'Confirmation Pending',
      adult18Desc: 'Access to adult matching and calling features requires user confirmation of being 18 or older.',
      cookiesTitle: 'Cookies & Consent',
      cookiesDesc: 'Essential preference storage for theme, session continuity, and 18+ confirmation.',
      messagingTitle: 'Messaging & Profile ID',
      messagingDesc: 'Manage direct message access, online status visibility, and directory listing.',
      onlineStatusToggle: 'Show Online Status',
      directoryToggle: 'Appear in Global Friends Directory',
      requestsToggle: 'Allow Friend Requests',
      messagingPrivacyLabel: 'Direct Messaging Access',
      runCheck: 'Check Browser Media Support',
    },
    bn: {
      pageBadge: 'অরিও লাইভ কল প্রাইভেসি পলিসি • /privacy',
      title: 'প্রাইভেসি পলিসি ও কল গোপনীয়তা নিয়ন্ত্রণ',
      subtitle:
        'OrioLiveCall কী তথ্য প্রক্রিয়া করে, কল চলাকালীন ক্যামেরা ও মাইক্রোফোন কীভাবে কাজ করে, আপনার ব্রাউজারে কী সংরক্ষিত থাকে এবং বিজ্ঞাপন স্ক্রিপ্ট কীভাবে চলে তার স্বচ্ছ বিবরণ।',
      callNoticeBadge: 'Call Privacy Notice: Camera & Mic Active Only During Calls • No Built-In Secret Recording',
      lastUpdated: 'কার্যকর তারিখ: ২০২৬ • দ্বিভাষিক নীতিমালা (EN / BN)',
      tabPolicy: 'প্রাইভেসি পলিসি',
      tabControls: 'গোপনীয়তা সেটিংস',
      tabNotice: 'গোপন রেকর্ডিং নয় ও কারিগরি তথ্য',
      noRecordingHeading: 'কোনো গোপন রেকর্ডিং নয় (No Secret Recording Policy)',
      noRecordingPoints: [
        'OrioLiveCall কল চলাকালীন বা সাধারণ স্ক্রিনে কোনো ব্যাকগ্রাউন্ড বা গোপন অডিও/ভিডিও রেকর্ডিং চালায় না।',
        'আপনি নিজে কল শুরু করলে, ইনকামিং কল রিসিভ করলে অথবা ক্যামেরা প্রিভিউ চালু করলেই কেবল ক্যামেরা ও মাইক্রোফোন চালু হয়।',
        'কল শেষ করলে, ডিক্লাইন করলে বা কল পেজ থেকে বের হলে সাথে সাথেই সমস্ত মিডিয়া ট্র্যাক বন্ধ হয়ে যায় (track.stop())।',
        'কলিং ক্লায়েন্ট কখনোই কল রেকর্ডিং ডিস্ক বা ক্লাউডে সংরক্ষণ বা আপলোড করে না।',
      ],
      adult18Title: '১৮+ বয়স নিশ্চিতকরণ',
      adult18Verified: '১৮+ নিশ্চিতকৃত',
      adult18Unverified: 'নিশ্চিতকরণ বাকি',
      adult18Desc: 'কলিং ও ম্যাচিং ফিচার ব্যবহারের জন্য ব্যবহারকারীর ১৮ বছর বা তার বেশি বয়স নিশ্চিত করা প্রয়োজন।',
      cookiesTitle: 'কুকিজ ও সম্মতি',
      cookiesDesc: 'থিম, সেশন রিকভারি এবং ১৮+ সম্মতি মনে রাখার জন্য প্রয়োজনীয় ব্রাউজার স্টোরেজ।',
      messagingTitle: 'মেসেজিং ও প্রোফাইল আইডি',
      messagingDesc: 'কে আপনাকে সরাসরি মেসেজ পাঠাতে পারবে এবং অনলাইন স্ট্যাটাস দেখাবে কিনা তা নিয়ন্ত্রণ করুন।',
      onlineStatusToggle: 'অনলাইন স্ট্যাটাস দেখান',
      directoryToggle: 'গ্লোবাল ফ্রেন্ডস তালিকায় দেখান',
      requestsToggle: 'ফ্রেন্ড রিকোয়েস্ট গ্রহণ করুন',
      messagingPrivacyLabel: 'মেসেজ পাঠানোর অনুমতি',
      runCheck: 'ব্রাউজার মিডিয়া সাপোর্ট পরীক্ষা করুন',
    },
  }[lang];

  const handleRunDiagnostics = () => {
    setDiagnosticsRunning(true);
    setTimeout(() => {
      setDiagnosticsResult({
        webrtc: Boolean(window.RTCPeerConnection),
        cookies: navigator.cookieEnabled,
        age: Boolean(ageVerifyStatus?.verified),
      });
      setDiagnosticsRunning(false);
      showToast(
        isBn
          ? 'ব্রাউজার WebRTC ও স্থানীয় স্টোরেজ স্ট্যাটাস আপডেট হয়েছে।'
          : 'Browser WebRTC and local storage status refreshed.',
        'success'
      );
    }, 350);
  };

  const handleClearBrowserLocalData = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (
          key === 'orio_theme' ||
          key === 'oriolivecall_cookie_consent' ||
          key === 'oriolivecall_age18_confirmed' ||
          key === 'oriolivecall_guidelines_agreed' ||
          key === 'oriolivecall_custom_ringtone' ||
          key.startsWith('orio_friend_ringtone_')
        ) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
      sessionStorage.removeItem('oriolivecall_intended_call_mode');
      clearSavedBrandLogo();
    } catch {}

    setConfirmClearLocal(false);
    if (onClearLocalData) {
      onClearLocalData();
    } else {
      showToast(
        isBn
          ? 'ঐচ্ছিক লোকাল ডেটা (থিম, লোগো, রিংটোন ও কুকি পছন্দ) মুছে ফেলা হয়েছে।'
          : 'Optional local browser data (theme, uploaded logo, ringtones & cookie choice) cleared.',
        'success'
      );
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-8 space-y-6 w-full flex-1 text-[#0F172A] dark:text-slate-100">
      {/* HEADER CARD */}
      <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-lg space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-2.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <BrandMark size="sm" alt="OrioLiveCall" />
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-slate-100 text-xs font-bold">
                <FileText className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                <span>{t.pageBadge}</span>
              </span>
              <span className="text-xs font-medium text-[#334155] dark:text-slate-300">
                {t.lastUpdated}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
              {t.title}
            </h1>
            <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
              {t.subtitle}
            </p>
          </div>
        </div>

        {/* TRUTHFUL CALL PRIVACY NOTICE BADGE */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-700/60 flex items-start sm:items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <div className="text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-emerald-200">
              {t.callNoticeBadge}
            </div>
            <p className="text-xs text-[#334155] dark:text-emerald-100/90">
              {isBn
                ? 'কল বা ক্যামেরা প্রিভিউ চালু থাকলেই কেবল আপনার ডিভাইসের ক্যামেরা/মাইক ব্যবহৃত হয়; কোনো গোপন রেকর্ডিং চলে না।'
                : 'Your device camera and microphone run only while you are actively in a call or preview; no hidden background recording runs.'}
            </p>
          </div>
        </div>
      </div>

      {/* SECTION TABS */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#CBD5E1] dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('policy')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'policy'
              ? 'bg-[#0F172A] dark:bg-indigo-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>{t.tabPolicy}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('notice')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'notice'
              ? 'bg-[#0F172A] dark:bg-indigo-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <MicOff className="w-4 h-4" />
          <span>{t.tabNotice}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('controls')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'controls'
              ? 'bg-[#0F172A] dark:bg-indigo-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Lock className="w-4 h-4" />
          <span>{t.tabControls}</span>
        </button>
      </div>

      {/* TAB 1: FULL TRANSPARENT PRIVACY POLICY */}
      {activeTab === 'policy' && (
        <div className="space-y-6">
          {/* DEDICATED NO SECRET RECORDING POLICY SECTION */}
          <section className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Video className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white">
                    {t.noRecordingHeading}
                  </h2>
                  <p className="text-xs text-[#334155] dark:text-slate-300">
                    {isBn
                      ? 'ক্যামেরা ও মাইক্রোফোন অনুমতি কেবল আপনার স্পষ্ট সম্মতিতে চালু হয়'
                      : 'Camera & Microphone hardware access is strictly user-initiated'}
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-[#0F172A] dark:text-emerald-200">
                No Built-In Secret Recording
              </span>
            </div>

            <ul className="space-y-2.5 text-sm text-[#334155] dark:text-slate-200 leading-relaxed">
              {t.noRecordingPoints.map((point, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* WHAT DATA IS PROCESSED */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 1. Account & Profile Data */}
            <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white">
                  1. {isBn ? 'অ্যাকাউন্ট ও প্রোফাইল তথ্য' : 'Account & Profile Data'}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {isBn
                  ? 'আমরা আপনার প্রদর্শিত নাম (username), স্বয়ংক্রিয় Profile ID, ঐচ্ছিক প্রোফাইল পছন্দ (দেশ, লিঙ্গ, বায়ো, অ্যাভাটার) এবং আপনি গুগল সাইন-ইন ব্যবহার করলে আপনার গুগল অ্যাকাউন্টের নাম ও ইমেইল প্রক্রিয়া করি।'
                  : 'We process your chosen username/display name, generated Profile ID, optional profile preferences (country, gender, bio, avatar), and your Google display name/email/UID only when you sign in with Google.'}
              </p>
            </div>

            {/* 2. Call & Messaging Metadata */}
            <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#0F172A] dark:bg-purple-600 text-white flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white">
                  2. {isBn ? 'কল ও মেসেজিং মেটাডেটা' : 'Call & Messaging Metadata'}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {isBn
                  ? 'লাইভ কল ও মেসেজ যুক্ত করতে সকেট কানেকশন স্ট্যাটাস, কল আইডি, বেসিক সময়সূচি (timestamps), ব্লক তালিকা এবং ব্যবহারকারীর পাঠানো সেফটি রিপোর্ট প্রক্রিয়া করা হয়। আপনার পাঠানো রিংটোন পছন্দ শুধু সংশ্লিষ্ট ইনকামিং কলের সিগন্যালিংয়ে ব্যবহৃত হয়।'
                  : 'To route calls and messages, we process real-time connection status, call session identifiers, basic timestamps, block lists, and safety/moderation reports you submit. Selected ringtone metadata (URL/title) is sent inside call invite signaling so your friend hears your chosen ringtone.'}
              </p>
            </div>

            {/* 3. Local Storage Preferences */}
            <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white">
                  3. {isBn ? 'লোকাল স্টোরেজ ও সেশন পছন্দ' : 'Local Storage & Session Preferences'}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {isBn
                  ? 'আপনার ব্রাউজারের localStorage এবং sessionStorage-এ থিম মোড (ডার্ক/লাইট), আপলোড করা ব্র্যান্ড লোগো (orio_brand_logo), কলার ও বন্ধুর রিংটোন/মিউজিক পছন্দ, ১৮+ সম্মতি এবং সক্রিয় কল সেশন রিকভারি অবস্থা সংরক্ষিত থাকে।'
                  : 'Your browser stores preferences locally in localStorage and sessionStorage, including theme mode (orio_theme), uploaded brand logo (orio_brand_logo), friend/call ringtone & music choices, 18+ confirmation, and active call page recovery state so page switches do not drop your screen.'}
              </p>
            </div>

            {/* 4. Advertising & Push Scripts */}
            <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white">
                  4. {isBn ? 'বিজ্ঞাপন ও পুশ নোটিফিকেশন স্ক্রিপ্ট' : 'Advertising & Push Notification Scripts'}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {isBn
                  ? 'বিনামূল্যে কলিং সেবা চালাতে এই ওয়েবসাইটে তৃতীয় পক্ষের Adsterra Smart Link (asiafilm.org — শুধুমাত্র কল আনলক প্রম্পট বা নির্দিষ্ট ১০ বার স্কিপ/নেক্সট করার পর) এবং Push Notification স্ক্রিপ্ট (5gvci.com, জোন z=12549053) ব্যবহার করা হয়। আপনার ব্রাউজার বা অ্যাড ব্লকার চাইলে এসব স্ক্রিপ্ট ব্লক করতে পারে—তবুও কল, রিংটোন ও ভিডিও কন্ট্রোল স্বাভাবিকভাবে কাজ করবে।'
                  : 'To support free access, this site includes third-party Adsterra Smart Link placements (asiafilm.org, opened only via explicit user prompt or call-page skip threshold) and a Push Notification script (5gvci.com, zone z=12549053). Ad blockers or browser notification settings may block these third-party scripts; core calling, audio ringtones, and video controls continue working normally either way.'}
              </p>
            </div>
          </section>

          {/* USER RIGHTS, CONTROLS & CONTACT */}
          <section className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBD5E1] dark:border-slate-800 pb-3">
              <div className="space-y-0.5">
                <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white">
                  {isBn ? 'ব্যবহারকারীর অধিকার ও নিয়ন্ত্রণ' : 'Your Rights & Controls'}
                </h2>
                <p className="text-xs text-[#334155] dark:text-slate-300">
                  {isBn
                    ? 'আপনি যেকোনো সময় আপনার গোপনীয়তা ও ব্রাউজার ডেটা নিয়ন্ত্রণ করতে পারবেন'
                    : 'You remain in control of your calls, block list, local preferences, and data'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('controls')}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {isBn ? 'গোপনীয়তা টগল খুলুন' : 'Manage Visibility Controls'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm text-[#334155] dark:text-slate-300">
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1.5">
                <div className="font-extrabold text-[#0F172A] dark:text-white">
                  {isBn ? 'কল শেষ করা ও ব্লক/রিপোর্ট করা' : 'End Calls, Block & Report Anytime'}
                </div>
                <p className="leading-relaxed">
                  {isBn
                    ? 'কল স্ক্রিনে End Call বা Back বাটনে ক্লিক করে তাৎক্ষণিক কল ও ক্যামেরা বন্ধ করতে পারবেন। অনাকাঙ্ক্ষিত ব্যবহারকারীকে সাথে সাথেই ব্লক বা রিপোর্ট করা যায়।'
                    : 'End or decline any call immediately via End Call or Back, mute mic or disable camera anytime, and block or report abusive users directly from calls, messages, or profiles.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-2">
                <div className="font-extrabold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                  <span>{isBn ? 'অ্যাপ-ভিত্তিক নিরাপত্তা ও ডেটা নিয়ন্ত্রণ' : 'In-App Safety & Privacy Controls'}</span>
                </div>
                <p className="leading-relaxed">
                  {isBn
                    ? 'ব্যবহারকারীকে ব্লক করা, অপব্যবহারের রিপোর্ট পাঠানো, প্রোফাইলের দৃশ্যমানতা পরিবর্তন এবং ব্রাউজারের লোকাল ডেটা মুছে ফেলার সকল সুবিধা সরাসরি অ্যাপের ভেতর থেকেই ব্যবহার করা যায়।'
                    : 'Safety reporting, instant user blocking, online visibility toggles, and clearing saved browser preferences are handled directly through the in-app controls on this platform.'}
                </p>
              </div>
            </div>

          {/* INTELLECTUAL PROPERTY & UNAUTHORIZED LINKING */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#0F172A] dark:bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <Scale className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white">
                  {isBn
                    ? 'বুদ্ধিবৃত্তিক সম্পত্তি ও অননুমোদিত লিংকিং নিষেধাজ্ঞা'
                    : 'Intellectual Property & Unauthorized Linking'}
                </h3>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200">
                {isBn ? 'কঠোর নীতিমালা' : 'Strictly Enforced'}
              </span>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-[#334155] dark:text-slate-200 leading-relaxed list-disc pl-5">
              <li>
                {isBn
                  ? 'OrioLiveCall-এর সমস্ত ডিজাইন, ইউজার ইন্টারফেস (UI) লেআউট, কাস্টম কোড, ব্র্যান্ডিং এবং লোগো সংরক্ষিত বুদ্ধিবৃত্তিক সম্পত্তি (Protected Intellectual Property)।'
                  : 'All design, UI layout, custom code, branding, and logos of OrioLiveCall are protected intellectual property.'}
              </li>
              <li>
                {isBn
                  ? 'লিখিত অনুমতি ছাড়া এই ওয়েবসাইটের ডিজাইন, কোড বা অ্যাসেট কপি করা, ক্লোন করা, স্ক্র্যাপিং করা, পুনঃপ্রকাশ বা পুনঃবণ্টন করা সম্পূর্ণ নিষিদ্ধ।'
                  : 'Copying, cloning, scraping, reproducing, or redistributing the website design, code, or assets without explicit written permission is strictly prohibited.'}
              </li>
              <li>
                {isBn
                  ? 'অনুমতি ছাড়া কোনো বহিরাগত ওয়েবসাইট বা অ্যাপ থেকে OrioLiveCall-এ অননুমোদিত লিংকিং, ফ্রেমিং (iframe) বা এম্বেডিং নিষিদ্ধ এবং এর ফলে সংশ্লিষ্ট সাইট বা অ্যাকাউন্ট ব্লক, অ্যাক্সেস সীমিতকরণ বা টেকডাউন পদক্ষেপ নেওয়া হতে পারে।'
                  : 'Linking, framing, or embedding OrioLiveCall from unauthorized external websites or apps without permission is prohibited and may result in blocking, access restriction, or takedown action against the offending site or account.'}
              </li>
            </ul>
          </div>

            {/* CLEAR LOCAL DATA & COOKIE CONTROLS */}
            <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                  {isBn ? 'ব্রাউজার লোকাল ডেটা ও কুকি নিয়ন্ত্রণ' : 'Clear Local Browser Data & Reset Consent'}
                </div>
                <p className="text-xs text-[#334155] dark:text-slate-300">
                  {isBn
                    ? 'আপলোড করা লোগো, থিম, রিংটোন পছন্দ এবং কুকি সম্মতি আপনার ডিভাইস থেকে মুছে ফেলুন।'
                    : 'Remove saved local preferences (uploaded brand logo, theme mode, friend ringtones, and cookie consent) from this browser.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onResetCookies}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'কুকি পছন্দ রিসেট' : 'Reset Cookies'}
                </button>
                {!confirmClearLocal ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearLocal(true)}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isBn ? 'লোকাল ডেটা মুছুন' : 'Clear Local Data'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClearBrowserLocalData}
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                    >
                      {isBn ? 'নিশ্চিত মুছুন' : 'Confirm Clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearLocal(false)}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      {isBn ? 'বাতিল' : 'Cancel'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: NO SECRET RECORDING & TECHNICAL MEDIA CHECK */}
      {activeTab === 'notice' && (
        <div className="space-y-6">
          <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-[#CBD5E1] dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <BrandMark size="md" alt="OrioLiveCall" />
                <div>
                  <h2 className="text-lg font-extrabold text-[#0F172A] dark:text-white">
                    {t.noRecordingHeading}
                  </h2>
                  <p className="text-xs text-[#334155] dark:text-slate-300">
                    {t.callNoticeBadge}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRunDiagnostics}
                disabled={diagnosticsRunning}
                className="px-3.5 py-2 rounded-xl bg-[#0F172A] dark:bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${diagnosticsRunning ? 'animate-spin' : ''}`} />
                <span>{diagnosticsRunning ? 'Checking...' : t.runCheck}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[#334155] dark:text-slate-400 font-semibold">Profile ID</div>
                <div className="font-extrabold text-[#0F172A] dark:text-white font-mono text-sm">
                  {userProfileId || 'Guest Session'}
                </div>
                <div className="text-[#334155] dark:text-slate-300">
                  {isBn ? 'শুধুমাত্র সেশন ও কল রাউটিংয়ে ব্যবহৃত' : 'Used for in-app call & friend routing'}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[#334155] dark:text-slate-400 font-semibold">Browser WebRTC Support</div>
                <div className="font-extrabold text-emerald-700 dark:text-emerald-400 text-sm">
                  {diagnosticsResult.webrtc ? 'Available (Peer-to-Peer)' : 'Not Supported'}
                </div>
                <div className="text-[#334155] dark:text-slate-300">
                  {isBn ? 'কল শেষ হলে ট্র্যাক সাথে সাথে বন্ধ হয়' : 'Media tracks stop immediately on call end'}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-1">
                <div className="text-[#334155] dark:text-slate-400 font-semibold">Browser Storage &amp; Cookies</div>
                <div className="font-extrabold text-[#0F172A] dark:text-indigo-300 text-sm">
                  {diagnosticsResult.cookies ? 'Enabled' : 'Restricted'}
                </div>
                <div className="text-[#334155] dark:text-slate-300">
                  {isBn ? 'থিম, লোগো ও রিংটোন পছন্দ রাখে' : 'Stores theme, logo & ringtone preferences'}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50 flex items-start gap-2.5 text-xs text-[#0F172A] dark:text-amber-100 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                {isBn
                  ? 'মনে রাখবেন: কোনো ওয়েবসাইট অন্য প্রান্তের ব্যক্তির ডিভাইসের স্ক্রিনশট বা এক্সটার্নাল রেকর্ডিং শতভাগ আটকাতে পারে না। তাই অনুগ্রহ করে ব্যক্তিগত বা সংবেদনশীল তথ্য শেয়ার করার আগে সতর্ক থাকুন এবং প্রয়োজনে ব্লক/রিপোর্ট ব্যবহার করুন।'
                  : 'Honest note: While OrioLiveCall never records calls in the background and stops your camera/mic tracks immediately on call end, no browser app can prevent another participant from using external hardware or OS screen-capture on their own device. Please avoid sharing sensitive personal details during calls.'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PRIVACY & VISIBILITY CONTROLS */}
      {activeTab === 'controls' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-xs">
                    18+
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      ageVerifyStatus?.verified
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                    }`}
                  >
                    {ageVerifyStatus?.verified ? t.adult18Verified : t.adult18Unverified}
                  </span>
                </div>
                <h3 className="font-extrabold text-[#0F172A] dark:text-white text-sm">{t.adult18Title}</h3>
                <p className="text-xs text-[#334155] dark:text-slate-300">{t.adult18Desc}</p>
              </div>
              {!ageVerifyStatus?.verified && (
                <button
                  type="button"
                  onClick={onOpenAgeModal}
                  className="w-full py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 font-bold text-xs transition-all cursor-pointer"
                >
                  {isBn ? '১৮+ নিশ্চিত করুন' : 'Confirm 18+ Status'}
                </button>
              )}
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center">
                  <Cookie className="w-4 h-4" />
                </div>
                <h3 className="font-extrabold text-[#0F172A] dark:text-white text-sm">{t.cookiesTitle}</h3>
                <p className="text-xs text-[#334155] dark:text-slate-300">{t.cookiesDesc}</p>
              </div>
              <button
                type="button"
                onClick={onResetCookies}
                className="w-full py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-200 font-bold text-xs transition-all border border-[#CBD5E1] dark:border-slate-700 cursor-pointer"
              >
                {isBn ? 'কুকি পছন্দ রিসেট করুন' : 'Reset Cookie Preferences'}
              </button>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                    <Activity className="w-4 h-4" />
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold text-[#0F172A] dark:text-indigo-200 bg-slate-100 dark:bg-indigo-950/60 border border-[#CBD5E1] dark:border-indigo-700">
                    {userProfileId || 'ORI-GUEST'}
                  </span>
                </div>
                <h3 className="font-extrabold text-[#0F172A] dark:text-white text-sm">{t.messagingTitle}</h3>
                <p className="text-xs text-[#334155] dark:text-slate-300">{t.messagingDesc}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 text-xs text-[#0F172A] dark:text-slate-200">
                <span>Gate: </span>
                <span className="font-extrabold capitalize text-indigo-700 dark:text-purple-300">
                  {privacy.messagingPrivacy}
                </span>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-sm space-y-5">
            <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2 border-b border-[#CBD5E1] dark:border-slate-800 pb-3">
              <Lock className="w-4 h-4 text-indigo-700 dark:text-purple-400" />
              <span>
                {isBn ? 'তাৎক্ষণিক গোপনীয়তা ও দৃশ্যমানতা নিয়ন্ত্রণ' : 'Real-Time Privacy & Visibility Controls'}
              </span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Toggle 1: Online Status */}
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-extrabold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                    {privacy.showOnlineStatus ? (
                      <Eye className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-[#334155] dark:text-slate-400" />
                    )}
                    <span>{t.onlineStatusToggle}</span>
                  </div>
                  <p className="text-xs text-[#334155] dark:text-slate-300">
                    {privacy.showOnlineStatus
                      ? isBn
                        ? 'বন্ধুরা আপনার অনলাইন স্ট্যাটাস দেখতে পাবে।'
                        : 'Friends can see when you are active.'
                      : isBn
                        ? 'আপনার অনলাইন স্ট্যাটাস লুকানো আছে।'
                        : 'Your online status is hidden.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateExtendedPrivacy({ showOnlineStatus: !privacy.showOnlineStatus })}
                  className={`w-12 h-6 rounded-full transition-colors relative p-0.5 shrink-0 cursor-pointer ${
                    privacy.showOnlineStatus ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      privacy.showOnlineStatus ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Toggle 2: Show in Global Friends */}
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-extrabold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-700 dark:text-purple-400" />
                    <span>{t.directoryToggle}</span>
                  </div>
                  <p className="text-xs text-[#334155] dark:text-slate-300">
                    {privacy.showInGlobalFriends
                      ? isBn
                        ? 'গ্লোবাল ফ্রেন্ডস তালিকায় আপনার প্রোফাইল দেখাবে।'
                        : 'Your profile appears in Global Friends discovery.'
                      : isBn
                        ? 'পাবলিক ডিরেক্টরি থেকে আপনার প্রোফাইল লুকানো আছে।'
                        : 'Your profile is unlisted from public discovery.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateExtendedPrivacy({ showInGlobalFriends: !privacy.showInGlobalFriends })}
                  className={`w-12 h-6 rounded-full transition-colors relative p-0.5 shrink-0 cursor-pointer ${
                    privacy.showInGlobalFriends ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      privacy.showInGlobalFriends ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Toggle 3: Allow Friend Requests */}
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-extrabold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                    <span>{t.requestsToggle}</span>
                  </div>
                  <p className="text-xs text-[#334155] dark:text-slate-300">
                    {privacy.allowFriendRequests
                      ? isBn
                        ? 'সদস্যরা আপনাকে ফ্রেন্ড রিকোয়েস্ট পাঠাতে পারবে।'
                        : 'Members can send you friend requests.'
                      : isBn
                        ? 'নতুন ফ্রেন্ড রিকোয়েস্ট বন্ধ আছে।'
                        : 'Incoming friend requests are disabled.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateExtendedPrivacy({ allowFriendRequests: !privacy.allowFriendRequests })}
                  className={`w-12 h-6 rounded-full transition-colors relative p-0.5 shrink-0 cursor-pointer ${
                    privacy.allowFriendRequests ? 'bg-indigo-600' : 'bg-slate-400 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      privacy.allowFriendRequests ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Selector: Messaging Privacy */}
              <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#CBD5E1] dark:border-slate-800 space-y-2">
                <div className="font-extrabold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-indigo-700 dark:text-purple-400" />
                  <span>{t.messagingPrivacyLabel}</span>
                </div>
                <select
                  value={privacy.messagingPrivacy}
                  onChange={(e) => onUpdateExtendedPrivacy({ messagingPrivacy: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white text-xs font-semibold focus:outline-none focus:border-indigo-600"
                >
                  <option value="friends">Global Friends Only (সরাসরি বন্ধুরা)</option>
                  <option value="followers">Followers &amp; Connections (ফলোয়ার্স)</option>
                  <option value="subscribers">Active Subscribers Only (সাবস্ক্রাইবার্স)</option>
                  <option value="everyone">Everyone (অনুরোধ সহ সবার জন্য)</option>
                  <option value="nobody">Nobody (মেসেজ সম্পূর্ণ বন্ধ)</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
