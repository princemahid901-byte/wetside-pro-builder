import React, { useState, useEffect, useRef } from 'react';
import {
  Video,
  Bot,
  Play,
  ShieldCheck,
  Search,
  Users,
  Lock,
  ArrowUpRight,
  Cookie,
  Check,
  ExternalLink,
  Shield,
  MessageSquare,
  Send,
  Mic,
  Camera
} from 'lucide-react';
import { Language, PromotionsConfig } from '../types/orio';
import { ReferenceLoginScreen, ReferenceLoginStartPayload } from './ReferenceLoginScreen';
import type { FirebaseUser } from '../firebase';
import { BrandMark } from './BrandMark';

interface HomepageShowcaseSectionProps {
  lang: Language;
  promotions: PromotionsConfig;
  isAdmin: boolean;
  firebaseUser: FirebaseUser | null;
  authLoading: boolean;
  userName?: string;
  userGender: 'girls' | 'boys' | 'other';
  userAge: number;
  userAvatar?: string;
  currentUserId?: string;
  currentUserProfileId?: string;
  targetGender: 'girls' | 'boys' | 'any';
  cookieConsentStatus: 'accepted' | 'rejected' | null;
  cookie18Checked: boolean;
  guidelinesAgreed: boolean;
  onToggleCookie18: (checked: boolean) => void;
  onToggleGuidelines: (checked: boolean) => void;
  onAcceptGoogleCookies: () => void;
  onEssentialOnlyCookies: () => void;
  onResetCookies: () => void;
  onGoogleSignIn: () => void;
  onStartReferenceChat: (payload: ReferenceLoginStartPayload) => void;
  onOpenPrivateMessageWithPeer?: (peerId: string) => void;
  onStartDirectCall?: (
    peerId: string,
    peerName?: string,
    callType?: 'video' | 'audio',
    peerProfileId?: string,
    peerAvatar?: string
  ) => void;
  onNavigateTab: (tab: string) => void;
  onStartAiTalk: () => void;
  showToast?: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

type HomeSubSection = 'overview' | 'creators' | 'streaming' | 'privacy';

function isVideoAsset(url: string): boolean {
  return /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url || '');
}

const FALLBACK_STILL = '/assets/aistudio/preview_livecall_16x9.jpg';
const HERO_BG_VIDEO = '/assets/aistudio/Couple_walking_in_water_c9941f30_23726284.mp4';
const HERO_BG_POSTER = '/assets/aistudio/sunset_ocean_poster.jpg';

export const HomepageShowcaseSection: React.FC<HomepageShowcaseSectionProps> = ({
  lang,
  promotions,
  isAdmin,
  firebaseUser,
  authLoading,
  userName,
  userGender,
  userAge,
  userAvatar,
  currentUserId,
  currentUserProfileId,
  targetGender,
  cookieConsentStatus,
  cookie18Checked,
  guidelinesAgreed,
  onToggleCookie18,
  onToggleGuidelines,
  onAcceptGoogleCookies,
  onEssentialOnlyCookies,
  onResetCookies,
  onGoogleSignIn,
  onStartReferenceChat,
  onOpenPrivateMessageWithPeer,
  onStartDirectCall,
  onNavigateTab,
  onStartAiTalk,
  showToast,
}) => {
  const [homeSection, setHomeSection] = useState<HomeSubSection>('overview');
  const [previewImgError, setPreviewImgError] = useState<boolean>(false);
  const [bgVideoReady, setBgVideoReady] = useState<boolean>(false);
  const [bgVideoError, setBgVideoError] = useState<boolean>(false);
  const [previewChatInput, setPreviewChatInput] = useState<string>('');
  const [previewMessages, setPreviewMessages] = useState<Array<{ id: string; sender: string; text: string; time: string; mine?: boolean }>>([
    { id: 'pm-1', sender: 'Sophia (Tokyo)', text: 'Hey! Join live HD call or say hi here.', time: 'Now' },
    { id: 'pm-2', sender: 'Liam (London)', text: '5+ global video room is open & free!', time: '1m' },
  ]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);

  const handleSendPreviewMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = previewChatInput.trim();
    if (!trimmed) return;
    setPreviewMessages((prev) => [
      ...prev.slice(-3),
      {
        id: `pm-${Date.now()}`,
        sender: userName && userName !== 'Global Verified User' ? userName : 'You',
        text: trimmed,
        time: 'Just now',
        mine: true,
      },
    ]);
    setPreviewChatInput('');
  };

  useEffect(() => {
    setPreviewImgError(false);
  }, [promotions.preview.mediaUrl, promotions.preview.posterUrl]);

  // Enforce permanent zero sound on the full-screen sunset ocean background video
  useEffect(() => {
    const bgVid = bgVideoRef.current;
    if (!bgVid) return;
    bgVid.muted = true;
    bgVid.defaultMuted = true;
    bgVid.volume = 0;
    bgVid.play().catch(() => {});
  }, [bgVideoError]);

  // Enforce permanent zero sound & continuous playback on the side preview video
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = true;
    vid.defaultMuted = true;
    vid.volume = 0;
    vid.play().catch(() => {});
  }, [promotions.preview.mediaUrl, previewImgError]);

  const handleEnforceBgSilence = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const vid = e.currentTarget;
    if (!vid.muted || vid.volume !== 0) {
      vid.muted = true;
      vid.defaultMuted = true;
      vid.volume = 0;
    }
  };

  const handleTargetJump = (tab: string) => {
    if (tab === 'subscriptions' || tab === 'payment-methods' || tab === 'gifts') {
      onNavigateTab('chat');
      return;
    }
    onNavigateTab(tab);
  };

  const sectionTabs: Array<{ id: HomeSubSection; num: string; label: string }> = [
    { id: 'overview', num: '01', label: 'Platform Overview' },
    { id: 'creators', num: '02', label: 'Global Friends & Profile IDs' },
    { id: 'streaming', num: '03', label: 'Free Videos' },
    { id: 'privacy', num: '04', label: 'Privacy & Google Cookies' },
  ];

  const previewIsVideo = isVideoAsset(promotions.preview.mediaUrl);

  return (
    <div className="keep-dark relative overflow-hidden w-full flex-1">
      {/* Full-Screen Cinematic Sunset Ocean Walking Background (Silent, Responsive, No Borders/Controls) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 w-full h-screen min-h-full overflow-hidden bg-[#04081a] border-0"
      >
        {/* Instant poster backdrop while video buffers smoothly */}
        <img
          src={HERO_BG_POSTER}
          alt=""
          decoding="async"
          className="absolute inset-0 w-full h-screen min-h-full object-cover object-center border-0"
        />
        {!bgVideoError && (
          <video
            ref={bgVideoRef}
            src={HERO_BG_VIDEO}
            poster={HERO_BG_POSTER}
            autoPlay
            muted
            loop
            playsInline
            controls={false}
            disablePictureInPicture
            preload="auto"
            onLoadedData={() => setBgVideoReady(true)}
            onCanPlay={() => setBgVideoReady(true)}
            onError={() => setBgVideoError(true)}
            onVolumeChange={handleEnforceBgSilence}
            onPlay={handleEnforceBgSilence}
            className={`absolute inset-0 w-full h-screen min-h-full object-cover object-center border-0 outline-none transition-opacity duration-700 ease-out brightness-[0.86] contrast-[1.08] saturate-[1.12] ${
              bgVideoReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
        {/* Deep dark navy cinematic overlay for clear text/button/nav readability */}
        <div className="absolute inset-0 bg-[#050b1f]/45" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#04081a]/78 via-[#070f2b]/38 to-[#040818]/86" />
        {/* Subtle warm sunset glow blending harmoniously over the ocean horizon */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(255,140,66,0.18)_0%,rgba(244,63,94,0.08)_32%,rgba(4,8,26,0.58)_78%)]" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-8">
        {/* TOP BRAND STRIP & QUICK PLATFORM NAVIGATION */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div className="flex items-center gap-3.5">
            <BrandMark size="lg" alt="OrioLiveCall" />
            <div>
              <h1 className="text-xl sm:text-2xl font-bold font-['Outfit','Plus_Jakarta_Sans',sans-serif] text-white tracking-tight [text-wrap:balance]">
                OrioLiveCall ·{' '}
                <span className="bg-gradient-to-r from-violet-300 via-fuchsia-200 to-indigo-300 bg-clip-text text-transparent">
                  Meet the World. Talk Beyond Borders.
                </span>
              </h1>
              <p className="text-xs text-slate-300/80">
                100% Free Global Video Calling &amp; Live Messaging — No signup, no subscriptions, and no payment system.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('chat')}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 text-white font-bold text-xs shadow-lg shadow-purple-600/25 hover:opacity-95 transition-all flex items-center gap-1.5 whitespace-nowrap"
            >
              <Video className="w-3.5 h-3.5 shrink-0" />
              <span>Free Video Call</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('messages')}
              className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-pink-500/40 text-pink-200 font-semibold text-xs hover:bg-pink-600/20 transition-all flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageSquare className="w-3.5 h-3.5 text-pink-400 shrink-0" />
              <span>Messaging</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('friends')}
              className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-purple-500/40 text-purple-200 font-semibold text-xs hover:bg-purple-600/20 transition-all flex items-center gap-1.5 whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span>Global Friends</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNavigateTab('chat');
                onStartAiTalk();
              }}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 font-semibold text-xs hover:bg-emerald-600/30 transition-all flex items-center gap-1.5 whitespace-nowrap"
            >
              <Bot className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>AI Partner</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('videos')}
              className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 font-semibold text-xs hover:border-purple-500 transition-all flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span>Videos</span>
            </button>
          </div>
        </div>

        {/* FIRST PAGE SPLIT SHOWCASE: UPGRADED LOGIN/CALL CARD (LEFT) + SIDE-BY-SIDE CALL VIDEO & MESSAGING PREVIEW (RIGHT) */}
        <section
          aria-label="First Page Instant Call Setup with Side-by-Side Messaging and Video Call Preview"
          className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start"
        >
          {/* LEFT: UPGRADED READY TO CHAT / TALK FIRST-PAGE ENTRY CARD */}
          <div className="xl:col-span-7 w-full">
            <ReferenceLoginScreen
              initialName={userName}
              initialGender={userGender}
              initialTargetGender={targetGender}
              initialAge={userAge}
              avatarUrl={userAvatar}
              currentUserId={currentUserId}
              currentUserProfileId={currentUserProfileId}
              firebaseUser={firebaseUser}
              authLoading={authLoading}
              compactFirstPage={true}
              onStartChat={onStartReferenceChat}
              onOpenPrivateMessageWithPeer={onOpenPrivateMessageWithPeer}
              onStartDirectCall={onStartDirectCall}
              onGoogleSignIn={onGoogleSignIn}
              onOpenPrivacyPage={() => onNavigateTab('privacy-policy')}
              showToast={showToast}
            />
          </div>

          {/* RIGHT (SIDE-BY-SIDE): LIVE CALL VIDEO PREVIEW + LIVE MESSAGING PREVIEW + COOKIE CONSENT */}
          <div className="xl:col-span-5 w-full space-y-4">
            <div className="rounded-3xl bg-[#0a0d1c]/68 backdrop-blur-xl border border-white/[0.12] shadow-[0_24px_60px_-18px_rgba(0,0,0,0.8)] overflow-hidden">
              {/* Preview Header */}
              <div className="px-4 py-2.5 bg-[#05060f]/75 backdrop-blur-md border-b border-white/[0.08] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BrandMark size="xs" alt="OrioLiveCall" eager={false} className="!w-6 !h-6 !rounded-md" />
                  <span className="text-xs font-bold text-white truncate">
                    Live Call Video &amp; Messaging Preview
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('admin')}
                      className="px-2.5 py-1 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/40 text-[11px] font-semibold text-purple-200 whitespace-nowrap"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>

              {/* 16:9 Side Live Video Preview Stage (Always Silent, Continuous Loop, No Controls) */}
              <div className="relative aspect-video w-full bg-transparent overflow-hidden">
                {previewIsVideo && !previewImgError ? (
                  <video
                    ref={videoRef}
                    src={promotions.preview.mediaUrl}
                    poster={promotions.preview.posterUrl || FALLBACK_STILL}
                    autoPlay
                    muted
                    loop
                    playsInline
                    controls={false}
                    disablePictureInPicture
                    preload="auto"
                    onVolumeChange={handleEnforceBgSilence}
                    onPlay={handleEnforceBgSilence}
                    onError={() => setPreviewImgError(true)}
                    className="w-full h-full object-cover animate-antigravity-preview"
                  />
                ) : !previewImgError ? (
                  <img
                    src={previewIsVideo ? (promotions.preview.posterUrl || FALLBACK_STILL) : promotions.preview.mediaUrl}
                    alt={promotions.preview.headline}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setPreviewImgError(true)}
                    className="w-full h-full object-cover animate-antigravity-preview"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0c0f24] via-purple-950/60 to-slate-950 flex flex-col items-center justify-center p-6 text-center gap-3">
                    <BrandMark size="xl" alt="OrioLiveCall" eager={false} className="!w-16 !h-16 !rounded-2xl" />
                    <div className="text-sm font-bold text-white">OrioLiveCall · 16:9 Call Video Preview</div>
                  </div>
                )}

                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-slate-950/20" />

                {/* Top Call Preview HUD */}
                <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950/80 backdrop-blur-sm border border-purple-500/35">
                    <Video className="w-3.5 h-3.5 text-pink-400" />
                    <span className="text-[11px] font-bold text-white">HD Video Call Preview</span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/80 backdrop-blur-sm border border-emerald-500/35 text-[10px] font-semibold text-emerald-300">
                    <Camera className="w-3 h-3" />
                    <Mic className="w-3 h-3" />
                    <span>Ready</span>
                  </div>
                </div>

                {/* Bottom Quick Video Launch Bar */}
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-100 font-semibold line-clamp-1 flex-1 drop-shadow">
                    {promotions.preview.headline || 'Studio-Grade Global Video Conversations'}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleTargetJump(promotions.preview.ctaTab)}
                    className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#f43f8e] to-purple-600 hover:brightness-110 text-white text-[11px] font-bold transition-all flex items-center gap-1 whitespace-nowrap shrink-0 shadow-lg"
                  >
                    <Video className="w-3 h-3" />
                    <span>{promotions.preview.ctaLabel || 'Join Call'}</span>
                  </button>
                </div>
              </div>

              {/* Premium Quality-Based Description */}
              <div className="px-4 py-3.5 bg-gradient-to-b from-slate-950/65 to-[#080a16]/72 backdrop-blur-sm border-t border-purple-500/20 space-y-3">
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-purple-300">
                    Premium Video Experience · লাইভ কোয়ালিটি
                  </div>
                  <h3 className="text-sm font-extrabold text-white tracking-tight">
                    Studio-Grade Global Video Conversations
                  </h3>
                  <p className="text-[11.5px] leading-relaxed text-slate-300">
                    Connect face-to-face worldwide in adaptive HD clarity with ultra-low latency, encrypted peer-to-peer WebRTC streams, instant country matching, and seamless live messaging — completely free and built for real conversations.
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    আল্ট্রা-লো লেটেন্সি HD ভিডিও, নিরাপদ এনক্রিপ্টেড WebRTC কানেকশন ও লাইভ মেসেজিংয়ের সাথে বিশ্বজুড়ে সরাসরি যুক্ত হোন — সম্পূর্ণ ফ্রি ও প্রাইভেট।
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-800/80">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-white">Adaptive HD</div>
                    <div className="text-[10px] text-slate-400 truncate">Low-latency video</div>
                  </div>
                  <div className="min-w-0 border-l border-slate-800/80 pl-2">
                    <div className="text-[11px] font-bold text-emerald-300">Encrypted P2P</div>
                    <div className="text-[10px] text-slate-400 truncate">Zero call recording</div>
                  </div>
                  <div className="min-w-0 border-l border-slate-800/80 pl-2">
                    <div className="text-[11px] font-bold text-pink-300">65+ Countries</div>
                    <div className="text-[10px] text-slate-400 truncate">Live flag matching</div>
                  </div>
                </div>
              </div>

              {/* LIVE MESSAGING PREVIEW PANEL (RIGHT UNDER CALL VIDEO PREVIEW) */}
              <div className="p-3.5 bg-slate-950/68 backdrop-blur-sm border-t border-slate-800/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                    <MessageSquare className="w-3.5 h-3.5 text-pink-400" />
                    <span>Live Messaging Preview</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('messages')}
                    className="text-[11px] font-semibold text-purple-300 hover:text-white inline-flex items-center gap-1"
                  >
                    <span>Open Messages</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                  {previewMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] leading-snug flex items-start justify-between gap-2 ${
                        msg.mine
                          ? 'bg-purple-600/25 border border-purple-500/40 text-purple-100'
                          : 'bg-slate-900 border border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className={`font-bold mr-1.5 ${msg.mine ? 'text-pink-300' : 'text-emerald-300'}`}>
                          {msg.sender}:
                        </span>
                        <span className="break-words">{msg.text}</span>
                      </div>
                      <span className="text-[9px] text-slate-400 shrink-0 mt-0.5">{msg.time}</span>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleSendPreviewMessage} className="flex items-center gap-2 pt-0.5">
                  <input
                    type="text"
                    value={previewChatInput}
                    onChange={(e) => setPreviewChatInput(e.target.value)}
                    placeholder="Type a quick message..."
                    maxLength={120}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-pink-500 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            </div>

            {/* FIRST-VISIT USER GOOGLE COOKIES & AUTH CONSENT BOX DIRECTLY UNDER PREVIEW */}
            <div
              aria-label="Google Cookies Consent and Privacy Under Preview"
              className={`rounded-2xl border p-4 transition-all ${
                cookieConsentStatus === 'accepted'
                  ? 'bg-emerald-950/30 backdrop-blur-md border-emerald-500/40'
                  : 'bg-slate-900/68 backdrop-blur-md border-purple-500/50 shadow-lg shadow-purple-950/40'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-purple-600/20 border border-purple-500/40 flex items-center justify-center shrink-0 mt-0.5">
                    <Cookie className="w-4 h-4 text-purple-300" />
                  </div>
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-white flex flex-wrap items-center gap-2">
                      <span>Google Cookies &amp; Auth Consent</span>
                      {cookieConsentStatus === 'accepted' && (
                        <span className="text-emerald-300 font-semibold flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Accepted
                        </span>
                      )}
                      {cookieConsentStatus === 'rejected' && (
                        <span className="text-rose-300 font-semibold">Declined</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug">
                      Confirm 18+ age &amp; agree to Website Guidelines.
                    </p>
                  </div>
                </div>

                {cookieConsentStatus && (
                  <button
                    type="button"
                    onClick={onResetCookies}
                    className="text-[11px] font-semibold text-purple-300 hover:text-white underline self-start sm:self-center shrink-0"
                  >
                    Open Notification
                  </button>
                )}
              </div>

              {!cookieConsentStatus && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/80 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                      <input
                        type="checkbox"
                        checked={cookie18Checked}
                        onChange={(e) => onToggleCookie18(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-purple-500"
                      />
                      <span>Confirm 18+ years old</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                      <input
                        type="checkbox"
                        checked={guidelinesAgreed}
                        onChange={(e) => onToggleGuidelines(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-purple-500"
                      />
                      <span>Agree to Guidelines</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={onAcceptGoogleCookies}
                      className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-purple-600 hover:opacity-95 text-white text-xs font-bold flex items-center gap-1 shadow-md whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      onClick={onEssentialOnlyCookies}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold whitespace-nowrap"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('guidelines')}
                      className="text-[11px] font-semibold text-purple-300 hover:text-white ml-auto"
                    >
                      Guidelines
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* HOMEPAGE PRIVACY POLICY, GOOGLE COOKIES & CONSENT SECTION (ALWAYS VISIBLE ON HOME PAGE) */}
        <section
          aria-label="Homepage Privacy Policy and Google Cookies Consent"
          className="rounded-3xl bg-slate-900/65 backdrop-blur-md border border-slate-800/80 p-6 sm:p-8 space-y-6 shadow-xl"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Privacy Policy, Google Cookies &amp; Consent</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                Transparent Privacy, Google Sign-In &amp; 100% Free Access
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateTab('privacy-policy')}
                className="px-4 py-2 rounded-xl bg-purple-600/25 border border-purple-500/40 text-purple-200 hover:bg-purple-600/40 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Privacy Guardian Center</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-5 rounded-2xl bg-slate-950/62 backdrop-blur-sm border border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-white text-sm">
                  <Cookie className="w-4 h-4 text-purple-400" />
                  <span>Google Cookies &amp; Auth</span>
                </div>
                {cookieConsentStatus && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                      cookieConsentStatus === 'accepted'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {cookieConsentStatus === 'accepted' ? 'Accepted' : 'Declined'}
                  </span>
                )}
              </div>
              <p className="text-slate-400 leading-relaxed">
                Confirm you are <strong className="text-slate-200">18+ years old</strong> and agree to our{' '}
                <button
                  type="button"
                  onClick={() => onNavigateTab('guidelines')}
                  className="text-purple-300 hover:text-white underline font-semibold"
                >
                  Website Guidelines
                </button>{' '}
                &amp; Google Auth session cookies.
              </p>
              <div className="space-y-1.5 text-[11px] text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cookie18Checked}
                    onChange={(e) => onToggleCookie18(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span>18+ Years Confirmed</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={guidelinesAgreed}
                    onChange={(e) => onToggleGuidelines(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span>Agree with Website Guidelines</span>
                </label>
              </div>
              <div className="pt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onAcceptGoogleCookies}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold whitespace-nowrap"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={onEssentialOnlyCookies}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold whitespace-nowrap"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={onResetCookies}
                  className="px-2.5 py-1.5 rounded-lg bg-purple-600/20 border border-purple-500/40 text-purple-200 hover:bg-purple-600/35 font-semibold whitespace-nowrap"
                >
                  Notify Popup
                </button>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-950/62 backdrop-blur-sm border border-slate-800/80 space-y-2">
              <div className="flex items-center gap-2 font-bold text-white text-sm">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span>Zero-Recording P2P Calls</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Real-time 1-on-1 and group video calls run peer-to-peer with mutual acceptance before connecting. Camera, mic, and profile privacy visibility stay strictly under your control.
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('guidelines')}
                className="text-xs font-bold text-emerald-300 hover:text-white inline-flex items-center gap-1 pt-1"
              >
                <span>Read Safety Guidelines</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-5 rounded-2xl bg-slate-950/62 backdrop-blur-sm border border-slate-800/80 space-y-2">
              <div className="flex items-center gap-2 font-bold text-white text-sm">
                <ShieldCheck className="w-4 h-4 text-blue-400" />
                <span>100% Free — No Payment System</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                No subscriptions, no virtual gifts, no wallets, no earnings, and no paid upgrades are requested on this website. All communication features are completely free for 18+ users.
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('terms')}
                className="text-xs font-bold text-blue-300 hover:text-white inline-flex items-center gap-1 pt-1"
              >
                <span>Read Terms &amp; 18+ Policy</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* HOMEPAGE SECTION SWITCHER — Navigating Sections Keeps 16:9 Preview + Ads Continuously Visible */}
        <section aria-label="Homepage Section Navigation and Feature Explorer" className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              {sectionTabs.map((tab) => {
                const active = homeSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHomeSection(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/20'
                        : 'bg-slate-900 border border-slate-800 text-slate-300 hover:border-purple-500/50 hover:text-white'
                    }`}
                  >
                    <span className={`font-mono text-[10px] ${active ? 'text-purple-200' : 'text-purple-400'}`}>
                      {tab.num}
                    </span>
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] text-slate-400">
              Platform preview &amp; privacy controls remain visible while exploring
            </div>
          </div>

          {homeSection === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-12 p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 space-y-3">
                <div className="text-xs font-bold text-purple-400 uppercase tracking-wider">01 · Real-Time Video Engine</div>
                <h2 className="text-xl font-bold text-white">Adaptive WebRTC Calls with Live Stability Signal</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Monitor connection strength bars, RTT latency, packet loss, and adaptive video resolution dynamically during every random video chat or multiplayer session.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('chat')}
                  className="text-xs font-bold text-purple-300 hover:text-white inline-flex items-center gap-1 pt-1"
                >
                  <span>Open Call Stage</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {homeSection === 'creators' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 space-y-2">
                <Search className="w-5 h-5 text-purple-400" />
                <h3 className="text-base font-bold text-white">Search by Profile ID or Name</h3>
                <p className="text-xs text-slate-400">Look up profiles instantly with unique IDs like ORI-100001 and share direct profile links.</p>
                <button type="button" onClick={() => onNavigateTab('creators')} className="text-xs font-bold text-purple-300 hover:text-white pt-1 inline-flex items-center gap-1">
                  <span>Discover Profiles</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 space-y-2">
                <Users className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Free Global Friends</h3>
                <p className="text-xs text-slate-400">Send friend requests, filter by country, and control who can see your online status.</p>
                <button type="button" onClick={() => onNavigateTab('friends')} className="text-xs font-bold text-emerald-300 hover:text-white pt-1 inline-flex items-center gap-1">
                  <span>Open Global Friends</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 space-y-2">
                <ShieldCheck className="w-5 h-5 text-blue-400" />
                <h3 className="text-base font-bold text-white">Private Live Messaging</h3>
                <p className="text-xs text-slate-400">Message friends directly or keep unknown senders routed to your Message Requests inbox.</p>
                <button type="button" onClick={() => onNavigateTab('messages')} className="text-xs font-bold text-blue-300 hover:text-white pt-1 inline-flex items-center gap-1">
                  <span>Open Messages</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {homeSection === 'streaming' && (
            <div className="grid grid-cols-1 gap-4">
              <div className="p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-purple-400 uppercase tracking-wider">Free Public Discovery</div>
                  <h3 className="text-lg font-bold text-white">Search Videos, Save History &amp; Watch Free</h3>
                  <p className="text-xs text-slate-400">Responsive HTML5 playback, fullscreen &amp; volume controls, hashtags, trending filters, and safe content screening.</p>
                </div>
                <button type="button" onClick={() => onNavigateTab('videos')} className="px-4 py-2 rounded-xl bg-purple-600/20 border border-purple-500/40 text-purple-200 text-xs font-bold self-start hover:bg-purple-600/30">
                  Browse Video Library
                </button>
              </div>
            </div>
          )}

          {homeSection === 'privacy' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 flex items-start gap-4">
                <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-white">18+ Strict Compliance &amp; Moderation</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Non-explicit platform rules, privacy-first message requests, instant user blocking, and human + automated content moderation queues keep every room safe.
                  </p>
                  <button type="button" onClick={() => onNavigateTab('guidelines')} className="text-xs font-bold text-emerald-300 hover:text-white inline-flex items-center gap-1 pt-1">
                    <span>Read Community Rules</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="p-6 rounded-2xl bg-slate-900/62 backdrop-blur-md border border-slate-800/80 flex items-start gap-4">
                <Cookie className="w-6 h-6 text-purple-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-white">Google Cookies &amp; Privacy Center</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Inspect Firebase storage policies, manage Google Sign-In cookie preferences, or open our standalone white Privacy Policy page.
                  </p>
                  <button type="button" onClick={() => onNavigateTab('privacy-policy')} className="text-xs font-bold text-purple-300 hover:text-white inline-flex items-center gap-1 pt-1">
                    <span>Open Privacy Center</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
