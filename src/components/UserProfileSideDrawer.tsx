import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  MoreVertical,
  MessageSquare,
  Video,
  Phone,
  Ban,
  ShieldCheck,
  Shield,
  Flag,
  Copy,
  Check,
  Share2,
  UserPlus,
  Image as ImageIcon,
  Palette,
  RotateCcw,
  Globe,
  Inbox,
  Lock,
} from 'lucide-react';
import { UserPrivacySettings } from '../types/orio';
import { compressImageFile } from '../utils/imageCompression';

export interface ProfileDrawerTarget {
  id: string;
  name: string;
  profileId?: string;
  avatar?: string;
  country?: string;
  bio?: string;
  online?: boolean;
  isSelf?: boolean;
  canAddFriend?: boolean;
}

interface CoverPreset {
  id: string;
  label: string;
  gradient: string;
}

const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'sunset-ocean',
    label: 'Sunset Ocean',
    gradient: 'from-amber-500 via-rose-600 to-indigo-950',
  },
  {
    id: 'midnight-nebula',
    label: 'Midnight Nebula',
    gradient: 'from-violet-600 via-purple-800 to-slate-950',
  },
  {
    id: 'emerald-aurora',
    label: 'Emerald Aurora',
    gradient: 'from-emerald-500 via-teal-700 to-slate-950',
  },
  {
    id: 'rose-dusk',
    label: 'Rose Dusk',
    gradient: 'from-pink-500 via-fuchsia-700 to-purple-950',
  },
  {
    id: 'royal-indigo',
    label: 'Royal Indigo',
    gradient: 'from-sky-500 via-indigo-700 to-slate-950',
  },
  {
    id: 'obsidian-gold',
    label: 'Obsidian Gold',
    gradient: 'from-amber-400 via-orange-700 to-zinc-950',
  },
];

const COVER_STORAGE_PREFIX = 'orio_profile_cover_v1:';

interface StoredCover {
  presetId?: string;
  customUrl?: string;
}

function loadStoredCover(key: string): StoredCover {
  try {
    const raw = localStorage.getItem(`${COVER_STORAGE_PREFIX}${key}`);
    if (!raw) return { presetId: 'sunset-ocean' };
    return JSON.parse(raw) as StoredCover;
  } catch {
    return { presetId: 'sunset-ocean' };
  }
}

function saveStoredCover(key: string, value: StoredCover) {
  try {
    localStorage.setItem(`${COVER_STORAGE_PREFIX}${key}`, JSON.stringify(value));
  } catch {}
}

interface UserProfileSideDrawerProps {
  profile: ProfileDrawerTarget | null;
  privacy: UserPrivacySettings;
  onClose: () => void;
  onMessage?: (peerId: string) => void;
  onStartDirectCall?: (
    peerId: string,
    peerName?: string,
    callType?: 'video' | 'audio',
    peerProfileId?: string,
    peerAvatar?: string
  ) => void;
  onToggleBlock: (targetId: string) => void;
  onAddFriend?: (profile: ProfileDrawerTarget) => void;
  onReport?: (targetId: string) => void;
  onUpdatePrivacy: (nextPrivacy: UserPrivacySettings['messagingPrivacy']) => void;
  onUpdateExtendedPrivacy?: (patch: Partial<UserPrivacySettings>) => void;
  onCopyId: (val: string) => void;
  onShareId: (val: string) => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export const UserProfileSideDrawer: React.FC<UserProfileSideDrawerProps> = ({
  profile,
  privacy,
  onClose,
  onMessage,
  onStartDirectCall,
  onToggleBlock,
  onAddFriend,
  onReport,
  onUpdatePrivacy,
  onUpdateExtendedPrivacy,
  onCopyId,
  onShareId,
  showToast,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [privacyMenuOpen, setPrivacyMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [cover, setCover] = useState<StoredCover>({ presetId: 'sunset-ocean' });
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const storageKey = profile ? profile.profileId || profile.id : 'default';

  useEffect(() => {
    if (!profile) return;
    setCover(loadStoredCover(storageKey));
    setMenuOpen(false);
    setThemePickerOpen(false);
    setPrivacyMenuOpen(false);
    setCopied(false);
  }, [profile, storageKey]);

  if (!profile) return null;

  const isBlocked =
    !profile.isSelf &&
    (privacy.blockedUsers.includes(profile.id) ||
      Boolean(profile.profileId && privacy.blockedUsers.includes(profile.profileId)));

  const activePreset =
    COVER_PRESETS.find((p) => p.id === cover.presetId) || COVER_PRESETS[0];

  const handleSelectPreset = (presetId: string) => {
    const next: StoredCover = { presetId, customUrl: undefined };
    setCover(next);
    saveStoredCover(storageKey, next);
    setThemePickerOpen(false);
    showToast('Theme cover updated! / থিম কভার পরিবর্তন হয়েছে।', 'success');
  };

  const handleCoverUpload = async (file: File) => {
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 960,
        maxHeight: 540,
        quality: 0.78,
      });
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        const next: StoredCover = { customUrl: dataUrl };
        setCover(next);
        saveStoredCover(storageKey, next);
        setMenuOpen(false);
        showToast('Cover photo saved! / কভার ফটো সেভ হয়েছে।', 'success');
      };
      reader.readAsDataURL(compressed.file);
    } catch {
      showToast('Could not read image file.', 'error');
    }
  };

  const handleResetCover = () => {
    const next: StoredCover = { presetId: 'sunset-ocean', customUrl: undefined };
    setCover(next);
    saveStoredCover(storageKey, next);
    showToast('Cover photo reset.', 'info');
  };

  const fallbackAvatar =
    profile.avatar ||
    'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=200';

  const displayId = profile.profileId || profile.id;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex justify-end bg-slate-950/65 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <aside className="relative h-full w-full max-w-sm bg-white dark:bg-[#070b18] border-l border-slate-200 dark:border-white/10 shadow-2xl flex flex-col overflow-y-auto animate-in slide-in-from-right duration-200">
        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleCoverUpload(file);
            e.target.value = '';
          }}
        />

        {/* Cover Photo Header */}
        <div className="relative h-44 w-full shrink-0 overflow-hidden">
          {cover.customUrl ? (
            <img
              src={cover.customUrl}
              alt="Profile cover"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className={`w-full h-full bg-gradient-to-br ${activePreset.gradient}`} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/40" />

          {/* Top Bar Controls: Close & 3-Dot Menu */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 text-white transition-colors cursor-pointer"
              aria-label="Close profile"
              title="Close / বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 relative">
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-xl bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                title="Change Cover Photo"
              >
                <ImageIcon className="w-3.5 h-3.5 text-amber-300" />
                <span>Cover</span>
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="p-2 rounded-xl bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 text-white transition-colors cursor-pointer"
                aria-label="Profile options menu"
                title="Menu Options / মেনু"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {/* Dropdown Menu inside Side Profile Page */}
              {menuOpen && (
                <div className="absolute right-0 top-11 z-20 w-60 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 space-y-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      coverInputRef.current?.click();
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 flex items-center gap-2 text-left font-medium cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-emerald-500" />
                    <span>Upload Cover Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setThemePickerOpen((v) => !v);
                      setPrivacyMenuOpen(false);
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 flex items-center gap-2 text-left font-medium cursor-pointer"
                  >
                    <Palette className="w-4 h-4 text-purple-500" />
                    <span>Change Theme Cover</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrivacyMenuOpen((v) => !v);
                      setThemePickerOpen(false);
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 flex items-center gap-2 text-left font-medium cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-sky-500" />
                    <span>Message Privacy Settings</span>
                  </button>
                  {cover.customUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        handleResetCover();
                        setMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center gap-2 text-left cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 text-slate-400" />
                      <span>Reset Default Cover</span>
                    </button>
                  )}
                  {!profile.isSelf && (
                    <>
                      <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          onToggleBlock(profile.id);
                          setMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 rounded-xl flex items-center gap-2 text-left font-bold cursor-pointer ${
                          isBlocked
                            ? 'hover:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'hover:bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        <Ban className="w-4 h-4" />
                        <span>{isBlocked ? 'Unblock User' : 'Block User'}</span>
                      </button>
                      {onReport && (
                        <button
                          type="button"
                          onClick={() => {
                            onReport(profile.id);
                            setMenuOpen(false);
                          }}
                          className="w-full px-3 py-2 rounded-xl hover:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center gap-2 text-left font-medium cursor-pointer"
                        >
                          <Flag className="w-4 h-4" />
                          <span>Report User</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Profile Identity Section */}
        <div className="px-5 pb-6 -mt-12 relative z-10 flex-1 flex flex-col space-y-5">
          <div className="flex items-end justify-between gap-3">
            <div className="relative shrink-0">
              <img
                src={fallbackAvatar}
                alt={profile.name}
                className="w-24 h-24 rounded-full object-cover border-4 border-white dark:border-[#070b18] shadow-xl bg-slate-800"
              />
              <span
                className={`absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full border-2 border-white dark:border-[#070b18] ${
                  profile.online ? 'bg-emerald-400' : 'bg-slate-400'
                }`}
              />
            </div>

            {isBlocked && (
              <span className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-600 dark:text-rose-300 text-[10px] font-bold">
                Blocked
              </span>
            )}
          </div>

          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 leading-tight">
              <span className="truncate">{profile.name}</span>
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" />
                <span>{profile.country || 'Global'}</span>
              </span>
              <span>•</span>
              <span className={profile.online ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                {profile.online ? 'Online Now' : 'Offline'}
              </span>
            </div>
            {profile.bio && (
              <p className="text-xs text-slate-600 dark:text-slate-300 pt-1 leading-relaxed">
                {profile.bio}
              </p>
            )}
          </div>

          {/* Profile ID Copy / Share Card */}
          <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Profile ID
              </div>
              <div className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate">
                {displayId}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onCopyId(displayId);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="p-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-purple-600 hover:text-white border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                title="Copy ID"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onShareId(displayId)}
                className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-600 hover:text-white border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                title="Share ID"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Primary Action Buttons */}
          {!profile.isSelf && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                {onMessage && (
                  <button
                    type="button"
                    disabled={isBlocked}
                    onClick={() => {
                      onMessage(profile.id);
                      onClose();
                    }}
                    className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md disabled:opacity-45 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>
                )}
                {onStartDirectCall && (
                  <button
                    type="button"
                    disabled={isBlocked}
                    onClick={() => {
                      onStartDirectCall(profile.id, profile.name, 'video', profile.profileId, profile.avatar);
                      onClose();
                    }}
                    className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Video Call</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {onStartDirectCall && (
                  <button
                    type="button"
                    disabled={isBlocked}
                    onClick={() => {
                      onStartDirectCall(profile.id, profile.name, 'audio', profile.profileId, profile.avatar);
                      onClose();
                    }}
                    className="py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-600/20 border border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-600/35 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Audio Call</span>
                  </button>
                )}
                {profile.canAddFriend && onAddFriend && (
                  <button
                    type="button"
                    disabled={isBlocked}
                    onClick={() => onAddFriend(profile)}
                    className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white hover:border-purple-500 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-purple-500" />
                    <span>Add Friend</span>
                  </button>
                )}
              </div>

              {/* Prominent One-Tap Block / Unblock Button */}
              <button
                type="button"
                onClick={() => onToggleBlock(profile.id)}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                  isBlocked
                    ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white'
                    : 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300'
                }`}
              >
                <Ban className="w-4 h-4" />
                <span>
                  {isBlocked
                    ? 'Unblock User / আনব্লক করুন'
                    : 'Block User / ব্লক করুন'}
                </span>
              </button>
            </div>
          )}

          {/* Theme Cover Picker Section */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <button
              type="button"
              onClick={() => setThemePickerOpen((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-purple-500" />
                <span>Theme &amp; Cover Photo</span>
              </span>
              <span className="text-[10px] text-purple-600 dark:text-purple-400">
                {themePickerOpen ? 'Hide' : 'Change'}
              </span>
            </button>

            {themePickerOpen && (
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  {COVER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`h-12 rounded-xl bg-gradient-to-br ${preset.gradient} border-2 transition-transform hover:scale-105 cursor-pointer relative overflow-hidden ${
                        !cover.customUrl && cover.presetId === preset.id
                          ? 'border-white ring-2 ring-purple-500'
                          : 'border-transparent'
                      }`}
                      title={preset.label}
                    >
                      <span className="absolute inset-x-0 bottom-0 px-1 py-0.5 bg-black/50 text-[9px] text-white font-semibold truncate">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Upload Custom Cover Photo</span>
                </button>
              </div>
            )}
          </div>

          {/* Messaging Privacy Settings Section */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-3">
            <button
              type="button"
              onClick={() => setPrivacyMenuOpen((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-sky-500" />
                <span>Message Settings / মেসেজ সেটিংস</span>
              </span>
              <span className="text-[10px] text-sky-600 dark:text-sky-400">
                {privacyMenuOpen ? 'Hide' : 'Manage'}
              </span>
            </button>

            {(privacyMenuOpen || profile.isSelf) && (
              <div className="space-y-2.5 pt-1 text-xs">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Who can send you messages?
                  </label>
                  <div className="grid grid-cols-1 gap-1.5">
                    {(
                      [
                        {
                          value: 'everyone',
                          label: 'Everyone can message me',
                          icon: Globe,
                        },
                        {
                          value: 'friends',
                          label: 'Friends Only',
                          icon: ShieldCheck,
                        },
                        {
                          value: 'followers',
                          label: 'Connections & Message Requests',
                          icon: Inbox,
                        },
                        {
                          value: 'nobody',
                          label: "Don't allow any messages (Nobody)",
                          icon: Lock,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = privacy.messagingPrivacy === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onUpdatePrivacy(opt.value)}
                          className={`w-full px-3 py-2 rounded-xl border text-left text-[11px] font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                            active
                              ? 'bg-purple-600 text-white border-purple-500'
                              : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-purple-400'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {onUpdateExtendedPrivacy && (
                  <label className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 cursor-pointer text-[11px] text-slate-700 dark:text-slate-300">
                    <span>Allow Message Requests</span>
                    <input
                      type="checkbox"
                      checked={privacy.allowUnsolicitedRequests !== false}
                      onChange={(e) =>
                        onUpdateExtendedPrivacy({
                          allowUnsolicitedRequests: e.target.checked,
                        })
                      }
                      className="accent-purple-600 rounded w-4 h-4"
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
