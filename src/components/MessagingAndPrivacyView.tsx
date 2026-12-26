import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MessageSquare, Send, Shield, Ban, Flag, Check, X, Inbox,
  Video, Phone, Search, UserPlus, Image as ImageIcon, Film, Camera,
  FlipHorizontal, Loader2, Paperclip, Globe, Users, Copy, Reply,
  Heart, RotateCcw, ShieldCheck, ChevronUp, Smile, Trash2, Forward,
  Download, Share2, Palette, ArrowLeft, Settings, ArrowUpRight,
  PhoneMissed, PhoneOff, PhoneOutgoing, PhoneIncoming, CheckSquare
} from 'lucide-react';
import orioAiAvatar from '../assets/images/orio_ai_human_avatar_1797773978355.jpg';
import {
  UserProfileSideDrawer,
  ProfileDrawerTarget,
} from './UserProfileSideDrawer';
import {
  UserPrivacySettings,
  GlobalFriendProfile,
  GlobalCommunityMessage,
  CommunityMessageReply,
} from '../types/orio';
import {
  FirebaseUser,
  isRealFirebaseSession,
  publishGlobalMessageToFirestore,
  publishMessageReplyToFirestore,
} from '../firebase';
import { compressImageFile } from '../utils/imageCompression';
import {
  playCameraShutterSound,
  playMessageReceivedSound,
  playMessageSentSound,
} from '../utils/soundEffects';

export const ALL_USERS_LIVE_ROOM = '__global_live_chat__';
export const ALL_CALL_LOGS_CHANNEL = '__all_call_logs__';
const DELETED_MSG_IDS_STORAGE_KEY = 'oriolivecall_deleted_msg_ids';

function loadDeletedLocalMsgIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_MSG_IDS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr.map((x) => String(x)));
    }
  } catch {}
  return new Set<string>();
}

function persistDeletedLocalMsgIds(ids: Set<string>) {
  try {
    const trimmed = Array.from(ids).slice(-500);
    localStorage.setItem(DELETED_MSG_IDS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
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
  isRequest?: boolean;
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

const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '🔥'];
const PICKER_EMOJIS = [
  '😀', '😂', '🥰', '😍', '😘', '😎', '🤩', '😇',
  '👍', '❤️', '🔥', '👏', '🙏', '🎉', '💯', '✨',
  '😊', '😉', '😢', '😮', '🤔', '🤝', '💪', '🌟',
  '🌹', '💐', '🎈', '🎶', '☕', '🍕', '🇧🇩', '🌍',
];

const getTextStyleClass = (style?: string) => {
  switch (style) {
    case 'bold':
      return 'font-bold';
    case 'italic':
      return 'italic';
    case 'mono':
      return 'font-mono text-[11px] bg-black/15 px-1.5 py-0.5 rounded';
    default:
      return '';
  }
};

interface ChatThemePreset {
  id: string;
  name: string;
  swatch: string;
  bgClass: string;
  myBubbleClass: string;
}

const CHAT_THEME_PRESETS: ChatThemePreset[] = [
  {
    id: 'default',
    name: 'Default',
    swatch: 'from-purple-600 to-indigo-700',
    bgClass: '',
    myBubbleClass: 'bg-gradient-to-br from-purple-600 to-purple-700 text-white',
  },
  {
    id: 'sunset-ocean',
    name: 'Sunset Ocean',
    swatch: 'from-amber-500 via-rose-600 to-indigo-950',
    bgClass: 'bg-gradient-to-b from-[#1a0f2e] via-[#2c122e] to-[#0a1128]',
    myBubbleClass: 'bg-gradient-to-br from-amber-500 to-rose-600 text-white',
  },
  {
    id: 'midnight-nebula',
    name: 'Midnight',
    swatch: 'from-violet-600 via-purple-900 to-slate-950',
    bgClass: 'bg-gradient-to-br from-[#0e0720] via-[#1c0f3a] to-[#070b18]',
    myBubbleClass: 'bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white',
  },
  {
    id: 'emerald-forest',
    name: 'Emerald',
    swatch: 'from-emerald-500 via-teal-800 to-slate-950',
    bgClass: 'bg-gradient-to-br from-[#041d18] via-[#092e29] to-[#06131c]',
    myBubbleClass: 'bg-gradient-to-br from-emerald-600 to-teal-600 text-white',
  },
  {
    id: 'rose-petal',
    name: 'Rose Petal',
    swatch: 'from-pink-500 via-rose-700 to-purple-950',
    bgClass: 'bg-gradient-to-br from-[#2a091b] via-[#31102a] to-[#130920]',
    myBubbleClass: 'bg-gradient-to-br from-pink-500 to-rose-600 text-white',
  },
  {
    id: 'ocean-wave',
    name: 'Ocean Wave',
    swatch: 'from-sky-500 via-blue-800 to-slate-950',
    bgClass: 'bg-gradient-to-br from-[#04162c] via-[#072647] to-[#061121]',
    myBubbleClass: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white',
  },
  {
    id: 'golden-dusk',
    name: 'Golden Dusk',
    swatch: 'from-amber-400 via-orange-700 to-zinc-950',
    bgClass: 'bg-gradient-to-br from-[#1f1306] via-[#2c190a] to-[#120d0a]',
    myBubbleClass: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white',
  },
  {
    id: 'minimal-paper',
    name: 'Soft Light',
    swatch: 'from-slate-200 via-indigo-100 to-rose-100',
    bgClass: 'bg-gradient-to-br from-slate-100 via-indigo-50 to-rose-50 dark:from-slate-800 dark:via-slate-900 dark:to-indigo-950',
    myBubbleClass: 'bg-gradient-to-br from-indigo-600 to-blue-600 text-white',
  },
];

const CHAT_THEME_STORAGE_PREFIX = 'orio_chat_theme_v1:';

interface StoredChatTheme {
  presetId: string;
  customBgUrl?: string;
}

function loadChatTheme(peerId: string): StoredChatTheme {
  try {
    const specific = localStorage.getItem(`${CHAT_THEME_STORAGE_PREFIX}${peerId}`);
    if (specific) return JSON.parse(specific) as StoredChatTheme;
    const globalFallback = localStorage.getItem(`${CHAT_THEME_STORAGE_PREFIX}__default__`);
    if (globalFallback) return JSON.parse(globalFallback) as StoredChatTheme;
  } catch {}
  return { presetId: 'default' };
}

function saveChatTheme(peerId: string, theme: StoredChatTheme): boolean {
  const key = `${CHAT_THEME_STORAGE_PREFIX}${peerId}`;
  const serialized = JSON.stringify(theme);
  try {
    localStorage.setItem(key, serialized);
    return true;
  } catch {
    // Attempt cleanup of older chat theme entries if storage quota is tight
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CHAT_THEME_STORAGE_PREFIX) && k !== key && k !== `${CHAT_THEME_STORAGE_PREFIX}__default__`) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  }
}

interface ChatContact {
  id: string;
  name: string;
  username: string;
  avatar: string;
  profileId?: string;
  online?: boolean | null;
  onlineVisible?: boolean;
}

interface Props {
  currentUserId: string;
  currentUserName?: string;
  currentUserProfileId?: string;
  currentUserAvatar?: string;
  currentUserCountry?: string;
  firebaseUser?: FirebaseUser | null;
  socket?: any;
  contacts: ChatContact[];
  friends?: ChatContact[];
  initialSelectedPeer?: string | null;
  messages: MessageItem[];
  requests: MessageItem[];
  onlineUserIds: string[];
  privacy: UserPrivacySettings;
  onRefreshMessages: () => void;
  onUpdatePrivacy: (nextPrivacy: UserPrivacySettings['messagingPrivacy']) => void;
  onUpdateExtendedPrivacy?: (patch: Partial<UserPrivacySettings>) => void;
  onOpenGiftModal?: (targetName: string) => void;
  onOpenReport: (
    targetType: 'user' | 'message' | 'global_message' | 'reply',
    targetId: string
  ) => void;
  onStartDirectCall?: (
    peerId: string,
    peerName?: string,
    callType?: 'video' | 'audio',
    peerProfileId?: string,
    peerAvatar?: string
  ) => void;
  onRemoveMessages?: (messageIds: string[]) => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export const MessagingAndPrivacyView: React.FC<Props> = ({
  currentUserId,
  currentUserName = 'Orio Member',
  currentUserProfileId = '',
  currentUserAvatar = '',
  currentUserCountry = 'Global',
  firebaseUser = null,
  socket = null,
  contacts,
  friends = [],
  initialSelectedPeer,
  messages,
  requests,
  onlineUserIds,
  privacy,
  onRefreshMessages,
  onUpdatePrivacy,
  onUpdateExtendedPrivacy,
  onOpenReport,
  onStartDirectCall,
  onRemoveMessages,
  showToast,
}) => {
  const [boxTab, setBoxTab] = useState<'chats' | 'requests' | 'find'>('chats');
  const [selectedPeer, setSelectedPeer] = useState<string>(
    initialSelectedPeer || ALL_USERS_LIVE_ROOM
  );
  const [mobileShowChat, setMobileShowChat] = useState<boolean>(Boolean(initialSelectedPeer));
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeProfileDrawer, setActiveProfileDrawer] = useState<ProfileDrawerTarget | null>(null);
  const [chatTheme, setChatTheme] = useState<StoredChatTheme>(() =>
    loadChatTheme(initialSelectedPeer || ALL_USERS_LIVE_ROOM)
  );
  const [draftChatTheme, setDraftChatTheme] = useState<StoredChatTheme>(() =>
    loadChatTheme(initialSelectedPeer || ALL_USERS_LIVE_ROOM)
  );
  const [chatThemeModalOpen, setChatThemeModalOpen] = useState(false);
  const [themeDirty, setThemeDirty] = useState(false);
  const [chatSettingsOpen, setChatSettingsOpen] = useState(false);
  const [localSentDms, setLocalSentDms] = useState<MessageItem[]>([]);
  const chatBgInputRef = useRef<HTMLInputElement | null>(null);
  const chatSettingsRef = useRef<HTMLDivElement | null>(null);

  // Shared All-Users Live Chat Room State (cursor-paginated + bounded window for traffic safety)
  const [roomMessages, setRoomMessages] = useState<GlobalCommunityMessage[]>([]);
  const [roomReplies, setRoomReplies] = useState<Record<string, CommunityMessageReply[]>>({});
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomLoadingOlder, setRoomLoadingOlder] = useState(false);
  const [roomNextCursor, setRoomNextCursor] = useState<string | null>(null);
  const [roomSearchQuery, setRoomSearchQuery] = useState('');
  const [replyTarget, setReplyTarget] = useState<GlobalCommunityMessage | null>(null);
  const [dmReplyTarget, setDmReplyTarget] = useState<{
    id: string;
    senderName: string;
    text: string;
  } | null>(null);
  const [forwardTarget, setForwardTarget] = useState<{
    text?: string;
    image?: string;
    video?: string;
  } | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [textStyle, setTextStyle] = useState<'normal' | 'bold' | 'italic' | 'mono'>('normal');
  const [typingPeers, setTypingPeers] = useState<Record<string, number>>({});
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [totalRoomMessages, setTotalRoomMessages] = useState<number>(0);

  // Search Friend by ID / Name inside Private Messaging
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [friendResults, setFriendResults] = useState<GlobalFriendProfile[]>([]);
  const [searchingFriends, setSearchingFriends] = useState(false);

  // Photo & Video Attachments
  const [pendingMedia, setPendingMedia] = useState<{
    url: string;
    mediaType: 'image' | 'video';
    name: string;
  } | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

  // Quick Working Camera Snap Modal inside Messaging
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Multi-select & Batch Delete State (Text Messages + Call Logs)
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(() => new Set());
  const [confirmBatchDeleteOpen, setConfirmBatchDeleteOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [deletedLocalMsgIds, setDeletedLocalMsgIds] = useState<Set<string>>(() =>
    loadDeletedLocalMsgIds()
  );
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);

  const isAllUsersRoom = selectedPeer === ALL_USERS_LIVE_ROOM;
  const isCallLogsView = selectedPeer === ALL_CALL_LOGS_CHANNEL;

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedItemIds(new Set());
    setConfirmBatchDeleteOpen(false);
  }, []);

  const openChatPeer = useCallback(
    (peerId: string) => {
      setSelectedPeer(peerId);
      setMobileShowChat(true);
      setBoxTab('chats');
      exitSelectionMode();
    },
    [exitSelectionMode]
  );

  useEffect(() => {
    const onOpenCallLogs = () => {
      openChatPeer(ALL_CALL_LOGS_CHANNEL);
    };
    const onOpenMultiSelect = () => {
      setMobileShowChat(true);
      setSelectionMode(true);
    };
    const onFillSearch = (ev: Event) => {
      const detail = (ev as CustomEvent<{ target?: string; value?: string }>).detail;
      const val = String(detail?.value || '').trim();
      if (!val) return;
      if (detail?.target === 'room_search') {
        setRoomSearchQuery(val);
        setBoxTab('chats');
      } else {
        setFriendSearchQuery(val);
        setBoxTab('find');
      }
    };
    window.addEventListener('orio-ai-open-call-logs', onOpenCallLogs);
    window.addEventListener('orio-ai-open-multi-select', onOpenMultiSelect);
    window.addEventListener('orio-ai-fill-search', onFillSearch);
    return () => {
      window.removeEventListener('orio-ai-open-call-logs', onOpenCallLogs);
      window.removeEventListener('orio-ai-open-multi-select', onOpenMultiSelect);
      window.removeEventListener('orio-ai-fill-search', onFillSearch);
    };
  }, [openChatPeer]);

  useEffect(() => {
    if (initialSelectedPeer) {
      setSelectedPeer(initialSelectedPeer);
      setMobileShowChat(true);
      setBoxTab('chats');
    } else {
      setSelectedPeer(ALL_USERS_LIVE_ROOM);
    }
  }, [initialSelectedPeer]);

  useEffect(() => {
    const loaded = loadChatTheme(selectedPeer || ALL_USERS_LIVE_ROOM);
    setChatTheme(loaded);
    setDraftChatTheme(loaded);
    setThemeDirty(false);
  }, [selectedPeer]);

  useEffect(() => {
    if (!chatSettingsOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (chatSettingsRef.current && !chatSettingsRef.current.contains(e.target as Node)) {
        setChatSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [chatSettingsOpen]);

  const openThemeModal = () => {
    setDraftChatTheme(chatTheme);
    setThemeDirty(false);
    setChatSettingsOpen(false);
    setChatThemeModalOpen(true);
  };

  const copyIdValue = async (val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(val);
      showToast(`User ID copied: ${val}`, 'success');
      setTimeout(() => setCopiedId((prev) => (prev === val ? null : prev)), 2000);
    } catch {
      showToast(`User ID: ${val}`, 'info');
    }
  };

  const handleShareProfileId = async (profileId: string) => {
    if (!profileId) return;
    const shareText = `Add me on OrioLiveCall! My Profile ID: ${profileId}`;
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: 'OrioLiveCall Profile ID',
          text: shareText,
          url: shareUrl || undefined,
        });
        showToast('Profile ID shared!', 'success');
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(`${shareText}${shareUrl ? `\n${shareUrl}` : ''}`);
      showToast(`Share text copied! Send it to your friend: ${profileId}`, 'success');
    } catch {
      showToast(shareText, 'info');
    }
  };

  const handleDownloadMedia = async (url: string, fallbackName: string) => {
    if (!url) return;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('fetch failed');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
      showToast(`Downloaded ${fallbackName}`, 'success');
    } catch {
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('Opened media for saving.', 'info');
    }
  };

  const handleDeleteGlobalMsg = async (messageId: string) => {
    try {
      const res = await fetch(`/api/community/feed/${encodeURIComponent(messageId)}/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUserId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not delete message.', 'error');
        return;
      }
      setRoomMessages((prev) => prev.filter((m) => m.id !== messageId));
      showToast('Message deleted for everyone.', 'info');
    } catch {
      showToast('Network error deleting message.', 'error');
    }
  };

  const handleDeleteDmMsg = async (messageId: string) => {
    try {
      const res = await fetch('/api/messages/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, userId: currentUserId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 404) {
        showToast(data.error || 'Could not delete message.', 'error');
        return;
      }
      setLocalSentDms((prev) => prev.filter((m) => m.id !== messageId));
      onRemoveMessages?.([messageId]);
      setDeletedLocalMsgIds((prev) => {
        const next = new Set(prev);
        next.add(messageId);
        persistDeletedLocalMsgIds(next);
        return next;
      });
      onRefreshMessages();
      showToast('Message deleted.', 'info');
    } catch {
      showToast('Network error deleting message.', 'error');
    }
  };

  const toggleSelectItem = useCallback((id: string) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const startLongPress = useCallback(
    (id: string, clientX: number, clientY: number, canSelect = true) => {
      if (!canSelect) return;
      cancelLongPress();
      longPressStartRef.current = { x: clientX, y: clientY };
      longPressTimerRef.current = setTimeout(() => {
        setSelectionMode(true);
        setSelectedItemIds((prev) => {
          const next = new Set(prev);
          next.add(id);
          return next;
        });
      }, 420);
    },
    [cancelLongPress]
  );

  const moveLongPress = useCallback(
    (clientX: number, clientY: number) => {
      if (!longPressStartRef.current) return;
      if (
        Math.abs(clientX - longPressStartRef.current.x) > 10 ||
        Math.abs(clientY - longPressStartRef.current.y) > 10
      ) {
        cancelLongPress();
      }
    },
    [cancelLongPress]
  );

  const handleReactDmMsg = async (messageId: string, emoji: string) => {
    if (!currentUserId || currentUserId === 'guest-user') return;
    try {
      const res = await fetch('/api/messages/react', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, userId: currentUserId, emoji }),
      });
      if (res.ok) {
        onRefreshMessages();
      }
    } catch {}
  };

  const handleForwardToTarget = async (targetPeerId: string, targetLabel: string) => {
    if (!forwardTarget) return;
    const payload = forwardTarget;
    setForwardTarget(null);
    if (targetPeerId === ALL_USERS_LIVE_ROOM) {
      await sendToSharedLiveRoom(
        payload.text || '',
        payload.image
          ? { url: payload.image, mediaType: 'image' }
          : payload.video
            ? { url: payload.video, mediaType: 'video' }
            : null,
        undefined,
        true
      );
      showToast(`Forwarded to ${targetLabel}!`, 'success');
      return;
    }
    try {
      const res = await fetch('/api/messages/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderId: currentUserId,
          recipientId: targetPeerId,
          text: payload.text || '',
          image: payload.image,
          video: payload.video,
          forwarded: true,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || 'Could not forward message.', 'error');
        return;
      }
      const fwdData = await res.json().catch(() => ({}));
      if (fwdData?.message) {
        setLocalSentDms((prev) =>
          prev.some((m) => m.id === fwdData.message.id) ? prev : [fwdData.message, ...prev]
        );
      }
      playMessageSentSound();
      onRefreshMessages();
      showToast(`Forwarded to ${targetLabel}!`, 'success');
    } catch {
      showToast('Network error forwarding message.', 'error');
    }
  };

  const emitTyping = (typing: boolean) => {
    if (!socket || !currentUserId || currentUserId === 'guest-user') return;
    if (isAllUsersRoom) {
      socket.emit('chat-typing', {
        room: 'global',
        senderName: currentUserName,
        typing,
      });
    } else if (selectedPeer && selectedPeer !== 'support@oriolivecall.com') {
      socket.emit('chat-typing', {
        room: 'dm',
        recipientId: selectedPeer,
        senderName: currentUserName,
        typing,
      });
    }
  };

  const handleComposerChange = (value: string) => {
    setInput(value);
    emitTyping(Boolean(value.trim()));
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      emitTyping(false);
    }, 2200);
  };

  // Load bounded cursor-paginated messages for the All Users Live Chat Box
  const loadSharedRoomMessages = useCallback(
    async (cursor?: string | null) => {
      const appendOlder = Boolean(cursor);
      if (appendOlder) setRoomLoadingOlder(true);
      else setRoomLoading(true);

      try {
        const params = new URLSearchParams({
          viewerId: currentUserId,
          limit: '30',
        });
        if (roomSearchQuery.trim()) params.set('q', roomSearchQuery.trim());
        if (cursor) params.set('cursor', cursor);

        const res = await fetch(`/api/community/feed?${params.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        const items: GlobalCommunityMessage[] = Array.isArray(data.items) ? data.items : [];
        // Server returns newest-first; sort oldest-first inside chat window for natural chat UX
        const chronological = [...items].reverse();

        if (appendOlder) {
          setRoomMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            const merged = [...chronological.filter((m) => !seen.has(m.id)), ...prev];
            return merged;
          });
        } else {
          setRoomMessages(chronological);
          stickToBottomRef.current = true;
        }
        setRoomReplies((prev) => ({
          ...prev,
          ...(data.repliesByParent || {}),
        }));
        setRoomNextCursor(data.nextCursor || null);
        if (typeof data.totalAvailable === 'number') {
          setTotalRoomMessages(data.totalAvailable);
        }
      } catch {
        // Silent background retry via socket/manual refresh
      } finally {
        setRoomLoading(false);
        setRoomLoadingOlder(false);
      }
    },
    [currentUserId, roomSearchQuery]
  );

  useEffect(() => {
    if (!isAllUsersRoom) return;
    void loadSharedRoomMessages(null);
  }, [isAllUsersRoom, loadSharedRoomMessages]);

  // Real-time Socket.IO subscription for Shared All-Users Live Chat Box
  useEffect(() => {
    if (!socket) return;

    const handleNewGlobalMsg = (msg: GlobalCommunityMessage) => {
      if (!msg || msg.deleted) return;
      if (privacy.blockedUsers.includes(msg.authorUid) || privacy.blockedUsers.includes(msg.authorProfileId)) {
        return;
      }
      setRoomMessages((prev) => {
        if (prev.some((m) => m.id === msg.id || m.clientMsgId === msg.clientMsgId)) {
          return prev.map((m) =>
            m.id === msg.id || m.clientMsgId === msg.clientMsgId
              ? { ...msg, deliveryState: 'sent' }
              : m
          );
        }
        const next = [...prev, { ...msg, deliveryState: 'sent' as const }];
        if (msg.authorUid !== currentUserId && msg.authorProfileId !== currentUserProfileId) {
          playMessageReceivedSound();
        }
        return next;
      });
    };

    const handleGlobalDeleted = ({ messageId }: { messageId: string }) => {
      if (!messageId) return;
      setRoomMessages((prev) => prev.filter((m) => m.id !== messageId));
    };

    const handleChatTyping = (payload: { room?: string; senderName?: string; typing?: boolean }) => {
      const name = String(payload?.senderName || '').trim();
      if (!name || name === currentUserName) return;
      const roomMatches =
        (isAllUsersRoom && payload.room === 'global') || (!isAllUsersRoom && payload.room === 'dm');
      if (!roomMatches) return;
      setTypingPeers((prev) => {
        const next = { ...prev };
        if (payload.typing) {
          next[name] = Date.now();
        } else {
          delete next[name];
        }
        return next;
      });
    };

    const handleReactionUpdate = ({
      messageId,
      targetType,
      likesCount,
      likedBy,
      reactions,
    }: {
      messageId: string;
      targetType: string;
      likesCount: number;
      likedBy: string[];
      reactions: Record<string, string[]>;
    }) => {
      if (targetType === 'global') {
        setRoomMessages((prev) =>
          prev.map((m) =>
            m.id === messageId ? { ...m, likesCount, likedBy, reactions } : m
          )
        );
      }
    };

    const handleReplyAdded = ({
      reply,
      parentReplyCount,
    }: {
      reply: CommunityMessageReply;
      parentReplyCount: number;
    }) => {
      if (!reply || reply.parentType !== 'global') return;
      setRoomReplies((prev) => {
        const current = prev[reply.parentMessageId] || [];
        if (current.some((r) => r.id === reply.id || r.clientMsgId === reply.clientMsgId)) {
          return prev;
        }
        return {
          ...prev,
          [reply.parentMessageId]: [...current, reply],
        };
      });
      setRoomMessages((prev) =>
        prev.map((m) =>
          m.id === reply.parentMessageId ? { ...m, replyCount: parentReplyCount } : m
        )
      );
    };

    socket.on('global-feed-message', handleNewGlobalMsg);
    socket.on('global-feed-deleted', handleGlobalDeleted);
    socket.on('chat-typing', handleChatTyping);
    socket.on('community-reaction-updated', handleReactionUpdate);
    socket.on('community-reply-added', handleReplyAdded);

    const pruneTimer = setInterval(() => {
      const now = Date.now();
      setTypingPeers((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, ts] of Object.entries(prev)) {
          if (now - ts < 3200) next[k] = ts;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1500);

    return () => {
      clearInterval(pruneTimer);
      socket.off('global-feed-message', handleNewGlobalMsg);
      socket.off('global-feed-deleted', handleGlobalDeleted);
      socket.off('chat-typing', handleChatTyping);
      socket.off('community-reaction-updated', handleReactionUpdate);
      socket.off('community-reply-added', handleReplyAdded);
    };
  }, [socket, privacy.blockedUsers, currentUserId, currentUserProfileId, currentUserName, isAllUsersRoom]);

  // Smooth auto-scroll on new live room messages when user is at bottom
  useEffect(() => {
    const el = threadScrollRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [roomMessages.length, messages.length, selectedPeer]);

  // Search Directory by Profile ID (ORI-...) / Username / Name
  useEffect(() => {
    if (boxTab !== 'find') return;
    let active = true;
    setSearchingFriends(true);
    const params = new URLSearchParams({
      viewerId: currentUserId,
      q: friendSearchQuery.trim(),
    });
    fetch(`/api/friends/directory?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active && Array.isArray(data)) {
          setFriendResults(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSearchingFriends(false);
      });
    return () => {
      active = false;
    };
  }, [boxTab, friendSearchQuery, currentUserId]);

  // Working Camera lifecycle for Camera Snap modal
  useEffect(() => {
    if (!cameraModalOpen) {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = null;
      }
      return;
    }
    let cancelled = false;
    setCameraError(null);
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: cameraFacing } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (cameraStreamRef.current) {
          cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          cameraVideoRef.current.play().catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Could not access camera. Please allow camera permissions.');
        }
      });
    return () => {
      cancelled = true;
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = null;
      }
    };
  }, [cameraModalOpen, cameraFacing]);

  // Merge friends, creator contacts, and active message peers without duplicates
  const mergedContacts: ChatContact[] = React.useMemo(() => {
    const map = new Map<string, ChatContact>();
    for (const f of friends) {
      map.set(f.id, f);
    }
    for (const c of contacts) {
      if (!map.has(c.username) && !map.has(c.id)) {
        map.set(c.username, c);
      }
    }
    for (const m of messages) {
      const peerId = m.senderId === currentUserId ? m.recipientId : m.senderId;
      if (
        peerId &&
        peerId !== 'support@oriolivecall.com' &&
        !map.has(peerId) &&
        !Array.from(map.values()).some((x) => x.id === peerId || x.username === peerId)
      ) {
        map.set(peerId, {
          id: peerId,
          name: peerId,
          username: peerId,
          avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
        });
      }
    }
    return Array.from(map.values());
  }, [friends, contacts, messages, currentUserId]);

  useEffect(() => {
    if (!selectedPeer || selectedPeer === ALL_USERS_LIVE_ROOM) return;
    fetch('/api/messages/mark-read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUserId, partnerId: selectedPeer }),
    }).catch(() => {});
  }, [selectedPeer, messages.length, currentUserId]);

  const uploadMediaFile = async (file: File) => {
    setUploadingMedia(true);
    try {
      // Compress images client-side before upload to protect server bandwidth under high traffic
      const preparedFile = file.type.startsWith('image/')
        ? (await compressImageFile(file, { maxWidth: 960, maxHeight: 960, quality: 0.8 })).file
        : file;
      const form = new FormData();
      form.append('mediaFile', preparedFile);
      const res = await fetch('/api/messages/upload-media', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to upload media', 'error');
        return;
      }
      setPendingMedia({
        url: data.url,
        mediaType: data.mediaType === 'video' ? 'video' : 'image',
        name: file.name || (data.mediaType === 'video' ? 'Video Clip' : 'Photo'),
      });
      showToast(`${data.mediaType === 'video' ? 'Video' : 'Photo'} ready to send!`, 'success');
    } catch {
      showToast('Network error uploading photo/video', 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleCaptureCameraSnap = async () => {
    const vid = cameraVideoRef.current;
    if (!vid || !vid.videoWidth) {
      showToast('Camera preview is still loading.', 'info');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (cameraFacing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    playCameraShutterSound();
    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-snap-${Date.now()}.jpg`, { type: 'image/jpeg' });
        setCameraModalOpen(false);
        await uploadMediaFile(file);
      },
      'image/jpeg',
      0.85
    );
  };

  const sendToSharedLiveRoom = async (
    textVal: string,
    media: { url: string; mediaType: 'image' | 'video' } | null,
    existingClientMsgId?: string,
    isForwarded = false
  ) => {
    if (!currentUserId || currentUserId === 'guest-user') {
      showToast('Sign in to send messages in the live chat box.', 'error');
      return;
    }
    const clientMsgId =
      existingClientMsgId || `live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    if (replyTarget) {
      const targetMsg = replyTarget;
      try {
        const res = await fetch('/api/community/replies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientMsgId,
            parentType: 'global',
            parentMessageId: targetMsg.id,
            authorUid: currentUserId,
            authorProfileId: currentUserProfileId,
            authorName: currentUserName,
            authorUsername: `@${currentUserName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'member'}`,
            authorAvatar: currentUserAvatar,
            authorCountry: currentUserCountry,
            text: textVal,
            imageUrl: media?.mediaType === 'image' ? media.url : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Could not send reply.', 'error');
          return;
        }
        setInput('');
        setPendingMedia(null);
        setReplyTarget(null);
        if (data.reply) {
          setRoomReplies((prev) => {
            const list = prev[targetMsg.id] || [];
            if (list.some((r) => r.id === data.reply.id)) return prev;
            return { ...prev, [targetMsg.id]: [...list, data.reply] };
          });
          setRoomMessages((prev) =>
            prev.map((m) =>
              m.id === targetMsg.id
                ? { ...m, replyCount: data.parentReplyCount ?? m.replyCount + 1 }
                : m
            )
          );
          if (isRealFirebaseSession(firebaseUser)) {
            publishMessageReplyToFirestore(firebaseUser, data.reply).catch(() => {});
          }
        }
      } catch {
        showToast('Network error sending reply.', 'error');
      }
      return;
    }

    const optimistic: GlobalCommunityMessage = {
      id: clientMsgId,
      clientMsgId,
      authorUid: currentUserId,
      authorProfileId: currentUserProfileId || 'ORI-USER',
      authorName: currentUserName,
      authorUsername: `@${currentUserName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'member'}`,
      authorAvatar:
        currentUserAvatar ||
        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      authorCountry: currentUserCountry,
      text: textVal,
      imageUrl: media?.mediaType === 'image' ? media.url : undefined,
      videoUrl: media?.mediaType === 'video' ? media.url : undefined,
      language: 'en',
      likesCount: 0,
      likedBy: [],
      reactions: {},
      replyCount: 0,
      forwarded: isForwarded || undefined,
      textStyle: textStyle !== 'normal' ? textStyle : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deliveryState: 'sending',
    };

    stickToBottomRef.current = true;
    setRoomMessages((prev) => {
      const exists = prev.some((m) => m.clientMsgId === clientMsgId);
      if (exists) {
        return prev.map((m) =>
          m.clientMsgId === clientMsgId ? { ...m, deliveryState: 'sending', errorReason: undefined } : m
        );
      }
      return [...prev, optimistic];
    });
    if (!existingClientMsgId) {
      setInput('');
      setPendingMedia(null);
      setEmojiPickerOpen(false);
      emitTyping(false);
    }

    try {
      const res = await fetch('/api/community/feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientMsgId,
          authorUid: currentUserId,
          authorProfileId: currentUserProfileId,
          authorName: currentUserName,
          authorUsername: optimistic.authorUsername,
          authorAvatar: optimistic.authorAvatar,
          authorCountry: currentUserCountry,
          text: textVal,
          imageUrl: optimistic.imageUrl,
          videoUrl: optimistic.videoUrl,
          forwarded: isForwarded || undefined,
          textStyle: textStyle !== 'normal' ? textStyle : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRoomMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === clientMsgId
              ? { ...m, deliveryState: 'failed', errorReason: data.error || 'Failed to send' }
              : m
          )
        );
        showToast(data.error || 'Message failed to send', 'error');
        return;
      }
      if (data.message) {
        setRoomMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === clientMsgId || m.id === data.message.id
              ? { ...data.message, deliveryState: 'sent' }
              : m
          )
        );
        if (isRealFirebaseSession(firebaseUser)) {
          publishGlobalMessageToFirestore(firebaseUser, data.message).catch(() => {});
        }
        playMessageSentSound();
      }
    } catch {
      setRoomMessages((prev) =>
        prev.map((m) =>
          m.clientMsgId === clientMsgId
            ? { ...m, deliveryState: 'failed', errorReason: 'Offline / connection error' }
            : m
        )
      );
      showToast('Offline or server busy. Tap Retry on message.', 'error');
    }
  };

  const handleReactSharedMsg = async (messageId: string, emoji: string) => {
    if (!currentUserId || currentUserId === 'guest-user') return;
    try {
      const res = await fetch(`/api/community/feed/${encodeURIComponent(messageId)}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUserId,
          userName: currentUserName,
          userProfileId: currentUserProfileId,
          emoji,
          targetType: 'global',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setRoomMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? { ...m, likesCount: data.likesCount, likedBy: data.likedBy, reactions: data.reactions }
              : m
          )
        );
      }
    } catch {}
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !pendingMedia) || !selectedPeer) return;
    emitTyping(false);
    setEmojiPickerOpen(false);

    if (isAllUsersRoom) {
      await sendToSharedLiveRoom(input.trim(), pendingMedia);
      return;
    }

    try {
      const res = await fetch('/api/messages/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderId: currentUserId,
          recipientId: selectedPeer,
          text: input.trim(),
          image: pendingMedia?.mediaType === 'image' ? pendingMedia.url : undefined,
          video: pendingMedia?.mediaType === 'video' ? pendingMedia.url : undefined,
          replyTo: dmReplyTarget || undefined,
          textStyle: textStyle !== 'normal' ? textStyle : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Message blocked by recipient privacy settings', 'error');
        return;
      }
      if (data.message) {
        setLocalSentDms((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [data.message, ...prev]
        );
      }
      stickToBottomRef.current = true;
      setInput('');
      setPendingMedia(null);
      setDmReplyTarget(null);
      playMessageSentSound();
      if (data.message?.isRequest) {
        showToast('Sent as a Message Request (pending recipient acceptance).', 'info');
      }
      onRefreshMessages();
    } catch {
      showToast('Failed to send message', 'error');
    }
  };

  const handleAddFriendFromSearch = async (profile: GlobalFriendProfile) => {
    try {
      const res = await fetch('/api/friends/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderId: currentUserId,
          senderName: currentUserName,
          senderProfileId: currentUserProfileId,
          senderAvatar: currentUserAvatar,
          recipientId: profile.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not send friend request.', 'error');
        return;
      }
      showToast(`Friend request sent to ${profile.name}!`, 'success');
      setFriendResults((prev) =>
        prev.map((item) =>
          item.id === profile.id ? { ...item, friendshipStatus: 'outgoing_pending' } : item
        )
      );
      onRefreshMessages();
    } catch {
      showToast('Network error sending friend request.', 'error');
    }
  };

  const handleRequestAction = async (senderId: string, action: 'accept' | 'decline' | 'block') => {
    await fetch('/api/messages/request-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUserId, senderId, action }),
    });
    showToast(
      action === 'accept' ? `Accepted ${senderId}` : action === 'block' ? `Blocked ${senderId}` : 'Request declined',
      'info'
    );
    onRefreshMessages();
  };

  const handleBlockPeer = async (targetId: string) => {
    const isBlocked = privacy.blockedUsers.includes(targetId);
    await fetch('/api/privacy/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUserId, targetId, block: !isBlocked }),
    });
    showToast(
      isBlocked
        ? `Unblocked ${targetId}`
        : `Blocked ${targetId}. Existing messages are kept.`,
      'info'
    );
    onRefreshMessages();
  };

  // Delete for Everyone is enabled on both All-Users Live Chat and Private DMs.

  const selectedContactInfo = mergedContacts.find(
    (c) => c.id === selectedPeer || c.username === selectedPeer || c.profileId === selectedPeer
  );

  const activeThreadMessages = React.useMemo(() => {
    const myIds = new Set(
      [currentUserId, currentUserProfileId].filter(Boolean)
    );
    const peerIds = new Set(
      [
        selectedPeer,
        selectedContactInfo?.id,
        selectedContactInfo?.username,
        selectedContactInfo?.profileId,
      ].filter(Boolean) as string[]
    );
    const mergedMap = new Map<string, MessageItem>();
    for (const m of messages) {
      if (!deletedLocalMsgIds.has(m.id)) mergedMap.set(m.id, m);
    }
    for (const m of localSentDms) {
      if (!mergedMap.has(m.id) && !deletedLocalMsgIds.has(m.id)) mergedMap.set(m.id, m);
    }
    return Array.from(mergedMap.values())
      .filter(
        (m) =>
          (myIds.has(m.senderId) && peerIds.has(m.recipientId)) ||
          (peerIds.has(m.senderId) && myIds.has(m.recipientId)) ||
          (selectedPeer === 'support@oriolivecall.com' && m.senderId === 'support@oriolivecall.com')
      )
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }, [messages, localSentDms, deletedLocalMsgIds, currentUserId, currentUserProfileId, selectedPeer, selectedContactInfo]);

  const allCallLogMessages = React.useMemo(() => {
    const mergedMap = new Map<string, MessageItem>();
    for (const m of messages) {
      if (m.callLog && !deletedLocalMsgIds.has(m.id)) mergedMap.set(m.id, m);
    }
    for (const m of localSentDms) {
      if (m.callLog && !mergedMap.has(m.id) && !deletedLocalMsgIds.has(m.id)) mergedMap.set(m.id, m);
    }
    return Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [messages, localSentDms, deletedLocalMsgIds]);

  const unreadByPeer = (peer: string, altPeer?: string) =>
    messages.filter(
      (m) =>
        (m.senderId === peer || (altPeer && m.senderId === altPeer)) &&
        m.recipientId === currentUserId &&
        !m.read
    ).length;
  const selectedPeerDisplayName = isAllUsersRoom
    ? 'All Users Shared Live Chat Box / সবার লাইভ চ্যাট'
    : isCallLogsView
      ? 'Call Logs & History / কল হিস্টোরি'
      : selectedPeer === 'support@oriolivecall.com'
        ? 'OrioLiveCall Safety & Support'
        : selectedContactInfo?.name || selectedPeer;

  const isPeerOnline =
    isAllUsersRoom ||
    selectedPeer === 'support@oriolivecall.com' ||
    onlineUserIds.includes(selectedPeer) ||
    mergedContacts.some((c) => (c.id === selectedPeer || c.username === selectedPeer) && c.online === true);
  const isPeerBlocked = !isAllUsersRoom && !isCallLogsView && privacy.blockedUsers.includes(selectedPeer);
  const liveOnlineCount = Math.max(1, onlineUserIds.length);

  const selectableItems = React.useMemo(() => {
    if (isAllUsersRoom) {
      return roomMessages
        .filter(
          (m) =>
            m.authorUid === currentUserId ||
            (Boolean(currentUserProfileId) && m.authorProfileId === currentUserProfileId)
        )
        .map((m) => ({ id: m.id, isCallLog: false }));
    }
    if (isCallLogsView) {
      return allCallLogMessages.map((m) => ({ id: m.id, isCallLog: true }));
    }
    return activeThreadMessages.map((m) => ({ id: m.id, isCallLog: Boolean(m.callLog) }));
  }, [isAllUsersRoom, isCallLogsView, roomMessages, currentUserId, currentUserProfileId, allCallLogMessages, activeThreadMessages]);

  const selectableIds = React.useMemo(
    () => selectableItems.map((item) => item.id),
    [selectableItems]
  );

  const selectedSummary = React.useMemo(() => {
    let textCount = 0;
    let callLogCount = 0;
    for (const item of selectableItems) {
      if (!selectedItemIds.has(item.id)) continue;
      if (item.isCallLog) callLogCount += 1;
      else textCount += 1;
    }
    return {
      textCount,
      callLogCount,
      totalSelected: textCount + callLogCount,
    };
  }, [selectableItems, selectedItemIds]);

  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedItemIds.has(id));

  const handleToggleSelectAll = useCallback(() => {
    if (allSelected) {
      setSelectedItemIds(new Set());
    } else {
      setSelectedItemIds(new Set(selectableIds));
    }
  }, [allSelected, selectableIds]);

  const executeBatchDelete = async () => {
    const idsToDelete = selectableIds.filter((id) => selectedItemIds.has(id));
    if (idsToDelete.length === 0) {
      setConfirmBatchDeleteOpen(false);
      return;
    }
    setBatchDeleting(true);
    try {
      if (isAllUsersRoom) {
        const results = await Promise.all(
          idsToDelete.map(async (messageId) => {
            try {
              const res = await fetch(
                `/api/community/feed/${encodeURIComponent(messageId)}/delete`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ userId: currentUserId }),
                }
              );
              return res.ok || res.status === 404 ? messageId : null;
            } catch {
              return null;
            }
          })
        );
        const removed = results.filter((id): id is string => Boolean(id));
        if (removed.length > 0) {
          const removedSet = new Set(removed);
          setRoomMessages((prev) => prev.filter((m) => !removedSet.has(m.id)));
          showToast(
            `Deleted ${removed.length} message${removed.length === 1 ? '' : 's'}.`,
            'info'
          );
        } else {
          showToast('Could not delete selected messages.', 'error');
        }
        exitSelectionMode();
        return;
      }

      const res = await fetch('/api/messages/delete-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageIds: idsToDelete, userId: currentUserId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not delete selected items.', 'error');
        return;
      }
      const deletedSet = new Set(idsToDelete);
      setLocalSentDms((prev) => prev.filter((m) => !deletedSet.has(m.id)));
      setDeletedLocalMsgIds((prev) => {
        const next = new Set(prev);
        for (const id of idsToDelete) next.add(id);
        persistDeletedLocalMsgIds(next);
        return next;
      });
      onRemoveMessages?.(idsToDelete);
      onRefreshMessages();
      exitSelectionMode();
      showToast(
        `Deleted ${idsToDelete.length} selected item${idsToDelete.length === 1 ? '' : 's'}.`,
        'info'
      );
    } catch {
      showToast('Network error deleting selected items.', 'error');
    } finally {
      setBatchDeleting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 w-full flex-1 flex flex-col space-y-4">
      {/* Top Banner: Shared All-Users Live Chat + Saved Permanent User ID */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-100 via-white to-pink-100 dark:from-purple-950/70 dark:via-slate-900 dark:to-pink-950/70 border border-purple-300/70 dark:border-purple-500/35 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-purple-600/15 dark:bg-purple-600/25 border border-purple-400/50 dark:border-purple-500/40 flex items-center justify-center text-purple-600 dark:text-purple-300 shrink-0">
            <Globe className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
              <span>Live Messaging — Open All-Users Chat Box</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold">
                {liveOnlineCount} Online • Free
              </span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              All users chat together live with reply, reactions, forward, media download &amp; delete for everyone.
            </p>
            <p className="text-[11px] text-purple-700 dark:text-purple-300">
              বাংলা: এখানে সব ইউজার একসাথে চ্যাট, রিপ্লাই, রিঅ্যাক্ট, ফরোয়ার্ড, ডাউনলোড ও Delete for Everyone করতে পারবেন।
            </p>
          </div>
        </div>

        {/* Permanent Saved User ID Pill (tap to open own side profile page) with Copy & Share */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-slate-950/90 border border-emerald-400/60 dark:border-emerald-500/35 shrink-0 shadow-sm">
          <button
            type="button"
            onClick={() =>
              setActiveProfileDrawer({
                id: currentUserId,
                name: currentUserName,
                profileId: currentUserProfileId || undefined,
                avatar: currentUserAvatar || undefined,
                country: currentUserCountry,
                online: true,
                isSelf: true,
              })
            }
            className="flex items-center gap-2 text-left hover:opacity-85 transition-opacity cursor-pointer"
            title="Open my profile & cover theme / প্রোফাইল ও কভার থিম খুলুন"
          >
            {currentUserAvatar ? (
              <img
                src={currentUserAvatar}
                alt={currentUserName}
                className="w-7 h-7 rounded-full object-cover border border-emerald-400/50 shrink-0"
              />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <div className="text-left">
              <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">My Profile ID</div>
              <div className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                {currentUserProfileId || 'ORI-SAVING'}
              </div>
            </div>
          </button>
          {currentUserProfileId && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => copyIdValue(currentUserProfileId)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-purple-600 hover:text-white text-slate-700 dark:bg-slate-800 dark:hover:bg-purple-600 dark:text-slate-200 transition-colors cursor-pointer"
                title="Copy Profile ID / আইডি কপি করুন"
                aria-label="Copy Profile ID"
              >
                {copiedId === currentUserProfileId ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleShareProfileId(currentUserProfileId)}
                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:bg-emerald-500/15 dark:hover:bg-emerald-600 dark:text-emerald-300 transition-colors cursor-pointer"
                title="Share Profile ID / বন্ধুকে শেয়ার করুন"
                aria-label="Share Profile ID"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="w-full flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[520px] max-w-6xl mx-auto">
        {/* Left Sidebar: All Users Live Chat Box + Optional DMs / Add by ID / Requests */}
        <div
          className={`lg:col-span-4 p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex-col space-y-4 shadow-sm ${
            mobileShowChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-purple-500 dark:text-purple-400" />
              <span>Live Channels</span>
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
              All Users Open
            </span>
          </div>

          {/* Chats / Requests / Search ID Tabs */}
          <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setBoxTab('chats')}
              className={`py-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                boxTab === 'chats'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Rooms &amp; DM
            </button>
            <button
              type="button"
              onClick={() => setBoxTab('find')}
              className={`py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                boxTab === 'find'
                  ? 'bg-pink-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Search className="w-3 h-3" />
              <span>Find ID</span>
            </button>
            <button
              type="button"
              onClick={() => setBoxTab('requests')}
              className={`py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                boxTab === 'requests'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Inbox className="w-3 h-3" />
              <span>Req ({requests.length})</span>
            </button>
          </div>

          <div className="space-y-2 overflow-y-auto flex-1 max-h-[420px]">
            {boxTab === 'find' ? (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={friendSearchQuery}
                    onChange={(e) => setFriendSearchQuery(e.target.value)}
                    placeholder="Search saved ID (ORI-100001) or name..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-pink-500 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                {searchingFriends ? (
                  <div className="text-center py-6 text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
                    <span>Searching User IDs...</span>
                  </div>
                ) : friendResults.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    No users matched "{friendSearchQuery}".
                  </p>
                ) : (
                  friendResults.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setActiveProfileDrawer({
                            id: p.id,
                            name: p.name,
                            profileId: p.profileId,
                            avatar: p.avatar,
                            country: p.country,
                            bio: p.bio,
                            online: p.online === true,
                            isSelf: p.id === currentUserId,
                            canAddFriend: p.friendshipStatus === 'none',
                          })
                        }
                        className="flex items-center gap-2.5 min-w-0 w-full text-left hover:opacity-90 transition-opacity cursor-pointer"
                        title="Open profile page / প্রোফাইল দেখুন"
                      >
                        <img
                          src={p.avatar}
                          alt={p.name}
                          loading="lazy"
                          className="w-9 h-9 rounded-full object-cover shrink-0 border border-purple-500/30"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white truncate">{p.name}</div>
                          <div className="text-[10px] font-mono text-purple-300 underline decoration-purple-400/50">{p.profileId}</div>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {p.friendshipStatus === 'none' && (
                          <button
                            type="button"
                            onClick={() => handleAddFriendFromSearch(p)}
                            className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold flex items-center gap-1"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>Add Friend</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openChatPeer(p.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3 h-3 text-pink-500 dark:text-pink-400" />
                          <span>DM</span>
                        </button>
                        {onStartDirectCall && (
                          <>
                            <button
                              type="button"
                              onClick={() => onStartDirectCall(p.id, p.name, 'video', p.profileId, p.avatar)}
                              className="p-1.5 rounded-lg bg-purple-600/20 text-purple-200 hover:bg-purple-600/40"
                              title="Video Call"
                            >
                              <Video className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartDirectCall(p.id, p.name, 'audio', p.profileId, p.avatar)}
                              className="p-1.5 rounded-lg bg-emerald-600/20 text-emerald-200 hover:bg-emerald-600/40"
                              title="Audio Call"
                            >
                              <Phone className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : boxTab === 'chats' ? (
              <>
                {/* Pinned Default: Shared All-Users Open Live Chat Room */}
                <button
                  type="button"
                  onClick={() => openChatPeer(ALL_USERS_LIVE_ROOM)}
                  className={`w-full p-3 rounded-2xl flex items-center justify-between text-left border transition-all cursor-pointer ${
                    isAllUsersRoom
                      ? 'bg-purple-50 dark:bg-gradient-to-r dark:from-purple-600/30 dark:to-pink-600/25 border-purple-400 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-purple-400/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 to-purple-600 flex items-center justify-center text-white shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        All Users Live Chat Box
                      </div>
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-300 truncate">
                        সবার লাইভ চ্যাট • {liveOnlineCount} Online
                      </div>
                    </div>
                  </div>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse shrink-0" />
                </button>

                {/* All Call Logs & History View (Missed, Incoming, Outgoing, Declined) */}
                <button
                  type="button"
                  onClick={() => openChatPeer(ALL_CALL_LOGS_CHANNEL)}
                  className={`w-full p-3 rounded-2xl flex items-center justify-between text-left border transition-all cursor-pointer ${
                    isCallLogsView
                      ? 'bg-emerald-50 dark:bg-gradient-to-r dark:from-emerald-600/25 dark:to-teal-600/20 border-emerald-400 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-emerald-400/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shrink-0">
                      <Phone className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        Call Logs &amp; History
                      </div>
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-300 truncate">
                        কল হিস্টোরি • Missed, Incoming &amp; Outgoing
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200 shrink-0">
                    {allCallLogMessages.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('open-orio-ai-help'))}
                  className="w-full p-3 rounded-2xl flex items-center justify-between text-left border transition-all cursor-pointer bg-gradient-to-r from-purple-50 to-fuchsia-50 dark:from-purple-950/45 dark:to-fuchsia-950/35 border-purple-300/80 dark:border-purple-500/40 hover:border-purple-500 shadow-sm group"
                  title="Open Orio AI Help / OrioAiHelp খুলুন"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative w-9 h-9 rounded-full p-[1.5px] bg-gradient-to-br from-purple-500 via-fuchsia-500 to-indigo-500 shrink-0">
                      <img
                        src={orioAiAvatar}
                        alt="Orio AI Help"
                        className="w-full h-full rounded-full object-cover object-top"
                      />
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-950 animate-pulse" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate">Orio AI Help</div>
                      <div className="text-[10px] text-purple-700 dark:text-purple-300 truncate">
                        Direct Help Link • সাপোর্ট খুলুন
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-purple-600 dark:text-purple-300 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </button>

                {mergedContacts.length > 0 && (
                  <div className="pt-2 pb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Optional Direct Chats ({mergedContacts.length})
                  </div>
                )}

                {mergedContacts.map((c) => {
                  const peerKey = c.id && c.id !== c.username ? c.id : c.username;
                  const onlineVisible = c.onlineVisible !== false;
                  const online =
                    onlineVisible &&
                    (c.online === true ||
                      onlineUserIds.includes(c.username) ||
                      onlineUserIds.includes(c.id));
                  const unread = unreadByPeer(peerKey, c.username);
                  const isSelected = selectedPeer === peerKey || selectedPeer === c.username;
                  return (
                    <div
                      key={c.id || c.username}
                      className={`w-full p-2.5 rounded-2xl flex items-center justify-between gap-2 border transition-all ${
                        isSelected
                          ? 'bg-purple-50 dark:bg-purple-600/20 border-purple-500'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveProfileDrawer({
                              id: peerKey,
                              name: c.name,
                              profileId: c.profileId,
                              avatar: c.avatar,
                              online,
                              isSelf: peerKey === currentUserId,
                            });
                          }}
                          className="relative shrink-0 cursor-pointer hover:scale-105 transition-transform"
                          title={`Open ${c.name}'s Profile / প্রোফাইল ও ব্লক`}
                        >
                          <img
                            src={c.avatar}
                            alt={c.name}
                            loading="lazy"
                            className="w-9 h-9 rounded-full object-cover border border-purple-500/40"
                          />
                          <span
                            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-950 ${
                              online ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-500'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openChatPeer(peerKey)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                            <span>{c.name}</span>
                            {unread > 0 && (
                              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[9px] font-bold">
                                {unread}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate font-mono">
                            {c.profileId ? `${c.profileId} • ` : ''}
                            {!onlineVisible ? 'Hidden' : online ? 'Online' : 'Offline'}
                          </div>
                        </button>
                      </div>

                      {onStartDirectCall && peerKey !== 'support@oriolivecall.com' && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartDirectCall(peerKey, c.name, 'video', c.profileId, c.avatar);
                            }}
                            className="p-1.5 rounded-xl bg-purple-600/20 text-purple-200 hover:bg-purple-600 hover:text-white transition-all"
                            title={`Video Call ${c.name}`}
                          >
                            <Video className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartDirectCall(peerKey, c.name, 'audio', c.profileId, c.avatar);
                            }}
                            className="p-1.5 rounded-xl bg-emerald-600/20 text-emerald-200 hover:bg-emerald-600 hover:text-white transition-all"
                            title={`Audio Call ${c.name}`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            ) : requests.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-8">No pending message requests.</p>
            ) : (
              requests.map((reqMsg) => (
                <div
                  key={reqMsg.id}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-amber-400/50 dark:border-amber-500/30 space-y-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setActiveProfileDrawer({
                        id: reqMsg.senderId,
                        name: reqMsg.senderId,
                        online: onlineUserIds.includes(reqMsg.senderId),
                      })
                    }
                    className="font-bold text-slate-900 dark:text-white truncate hover:underline text-left w-full cursor-pointer"
                    title="Open profile & block options"
                  >
                    {reqMsg.senderId}
                  </button>
                  <p className="text-slate-600 dark:text-slate-300 text-[11px] line-clamp-2">
                    {reqMsg.text || '[Media attachment]'}
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => handleRequestAction(reqMsg.senderId, 'accept')}
                      className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center gap-1"
                    >
                      <Check className="w-3 h-3" /> Accept
                    </button>
                    <button
                      onClick={() => handleRequestAction(reqMsg.senderId, 'decline')}
                      className="flex-1 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-[10px] font-bold flex items-center justify-center gap-1"
                    >
                      <X className="w-3 h-3" /> Decline
                    </button>
                    <button
                      onClick={() => handleRequestAction(reqMsg.senderId, 'block')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 text-rose-400 text-[10px] font-bold"
                    >
                      Block
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Messaging & Presence Privacy Controls */}
          {boxTab !== 'find' && (
            <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                  <Shield className="w-3 h-3 text-purple-500" />
                  Message Privacy / মেসেজ সেটিংস
                </label>
                <select
                  value={privacy.messagingPrivacy}
                  onChange={(e) => onUpdatePrivacy(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                >
                  <option value="everyone">Everyone can send messages</option>
                  <option value="followers">Connections &amp; Message Requests</option>
                  <option value="friends">Global Friends Only</option>
                  <option value="nobody">Don't send any messages (Nobody)</option>
                </select>
              </div>
              {onUpdateExtendedPrivacy && (
                <div className="space-y-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800/80 text-[11px]">
                  <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                    <span>Allow Message Requests</span>
                    <input
                      type="checkbox"
                      checked={privacy.allowUnsolicitedRequests !== false}
                      onChange={(e) => onUpdateExtendedPrivacy({ allowUnsolicitedRequests: e.target.checked })}
                      className="accent-purple-600 rounded"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                    <span>Show Online Status</span>
                    <input
                      type="checkbox"
                      checked={privacy.showOnlineStatus !== false}
                      onChange={(e) => onUpdateExtendedPrivacy({ showOnlineStatus: e.target.checked })}
                      className="accent-purple-600 rounded"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Chat Box (Completely White #FFFFFF Surface) */}
        <div
          className={`lg:col-span-8 p-4 sm:p-6 rounded-3xl !bg-white bg-white text-[#0F172A] border border-slate-200 flex-col justify-between shadow-sm ${
            mobileShowChat ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileShowChat(false)}
                className="lg:hidden p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
                title="Back to chats / ফিরে যান"
                aria-label="Back to chats"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            <button
              type="button"
              onClick={() => {
                if (isAllUsersRoom || isCallLogsView) return;
                setActiveProfileDrawer({
                  id: selectedPeer,
                  name: selectedPeerDisplayName,
                  profileId: selectedContactInfo?.profileId,
                  avatar: selectedContactInfo?.avatar,
                  online: isPeerOnline,
                  isSelf: selectedPeer === currentUserId,
                });
              }}
              className={`flex items-center gap-2.5 min-w-0 text-left ${!isAllUsersRoom && !isCallLogsView ? 'hover:opacity-85 cursor-pointer' : 'cursor-default'}`}
              title={!isAllUsersRoom && !isCallLogsView ? 'Open side profile page / প্রোফাইল ও ব্লক' : undefined}
            >
              {isCallLogsView ? (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shrink-0">
                  <Phone className="w-4 h-4" />
                </div>
              ) : !isAllUsersRoom && selectedContactInfo?.avatar ? (
                <div className="relative shrink-0">
                  <img
                    src={selectedContactInfo.avatar}
                    alt={selectedPeerDisplayName}
                    className="w-8 h-8 rounded-full object-cover border border-purple-500/40"
                  />
                  <span
                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                      isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </div>
              ) : (
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    isPeerOnline ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-500'
                  }`}
                />
              )}
              <div className="min-w-0">
                <h3 className="font-bold text-[#0F172A] text-sm truncate">{selectedPeerDisplayName}</h3>
                <span className="text-[10px] text-[#334155]">
                  {isAllUsersRoom
                    ? `${liveOnlineCount} Online • Cursor-paginated live chat (${totalRoomMessages || roomMessages.length} messages)`
                    : isCallLogsView
                      ? `${allCallLogMessages.length} Call Records • Missed, Incoming & Outgoing`
                      : isPeerOnline
                        ? 'Online Now • Tap for profile'
                        : 'Offline • Tap for profile'}
                </span>
              </div>
            </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (selectionMode) {
                    exitSelectionMode();
                  } else {
                    setSelectionMode(true);
                    setSelectedItemIds(new Set());
                  }
                }}
                disabled={!selectionMode && selectableIds.length === 0}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  selectionMode
                    ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-100'
                }`}
                title="Select messages & call records / সিলেক্ট করুন"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{selectionMode ? 'Cancel' : 'Select'}</span>
              </button>

              {!isCallLogsView && (
              <>
              <button
                type="button"
                onClick={openThemeModal}
                className="px-2.5 py-1.5 rounded-xl bg-purple-100 hover:bg-purple-200 dark:bg-purple-600/20 dark:hover:bg-purple-600/35 border border-purple-300 dark:border-purple-500/40 text-purple-800 dark:text-purple-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                title="Change Chat Box Theme & Wallpaper / চ্যাট বক্সের থিম পরিবর্তন করুন"
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Theme</span>
              </button>

              {/* Settings Menu Button */}
              <div ref={chatSettingsRef} className="relative">
                <button
                  type="button"
                  onClick={() => setChatSettingsOpen((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    chatSettingsOpen
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                  title="Chat Settings / চ্যাট সেটিংস"
                  aria-label="Chat Settings"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Settings</span>
                </button>

                {chatSettingsOpen && (
                  <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl z-50 overflow-hidden text-xs">
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Settings className="w-3.5 h-3.5 text-purple-500" />
                      <span>Chat Settings / সেটিংস</span>
                    </div>

                    <div className="p-2 space-y-1">
                      <button
                        type="button"
                        onClick={openThemeModal}
                        className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center gap-2 text-left cursor-pointer"
                      >
                        <Palette className="w-4 h-4 text-purple-500 shrink-0" />
                        <span>Change Theme &amp; Photo</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const next: StoredChatTheme = { presetId: 'default', customBgUrl: undefined };
                          setChatTheme(next);
                          setDraftChatTheme(next);
                          saveChatTheme(selectedPeer, next);
                          setChatSettingsOpen(false);
                          showToast('Chat theme reset to default.', 'info');
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center gap-2 text-left cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4 text-slate-500 shrink-0" />
                        <span>Reset Theme to Default</span>
                      </button>

                      {!isAllUsersRoom && selectedPeer !== 'support@oriolivecall.com' && (
                        <>
                          <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                          <button
                            type="button"
                            onClick={() => {
                              setChatSettingsOpen(false);
                              setActiveProfileDrawer({
                                id: selectedPeer,
                                name: selectedPeerDisplayName,
                                profileId: selectedContactInfo?.profileId,
                                avatar: selectedContactInfo?.avatar,
                                online: isPeerOnline,
                                isSelf: selectedPeer === currentUserId,
                              });
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center gap-2 text-left cursor-pointer"
                          >
                            <Users className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span>View Profile &amp; Cover</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setChatSettingsOpen(false);
                              void handleBlockPeer(selectedPeer);
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-2 text-left cursor-pointer"
                          >
                            <Ban className="w-4 h-4 shrink-0" />
                            <span>{isPeerBlocked ? 'Unblock User' : 'Block User'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setChatSettingsOpen(false);
                              onOpenReport('user', selectedPeer);
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-300 flex items-center gap-2 text-left cursor-pointer"
                          >
                            <Flag className="w-4 h-4 shrink-0" />
                            <span>Report User</span>
                          </button>
                        </>
                      )}

                      <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                      <div className="px-2 py-1.5 space-y-2">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Shield className="w-3 h-3 text-purple-500" />
                          <span>Message Privacy</span>
                        </label>
                        <select
                          value={privacy.messagingPrivacy}
                          onChange={(e) => onUpdatePrivacy(e.target.value as any)}
                          className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-900 dark:text-white"
                        >
                          <option value="everyone">Everyone can send messages</option>
                          <option value="followers">Connections &amp; Requests</option>
                          <option value="friends">Global Friends Only</option>
                          <option value="nobody">Don't send any messages</option>
                        </select>
                        {onUpdateExtendedPrivacy && (
                          <div className="space-y-1.5 text-[11px] pt-1">
                            <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                              <span>Allow Requests</span>
                              <input
                                type="checkbox"
                                checked={privacy.allowUnsolicitedRequests !== false}
                                onChange={(e) => onUpdateExtendedPrivacy({ allowUnsolicitedRequests: e.target.checked })}
                                className="accent-purple-600 rounded"
                              />
                            </label>
                            <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                              <span>Online Status</span>
                              <input
                                type="checkbox"
                                checked={privacy.showOnlineStatus !== false}
                                onChange={(e) => onUpdateExtendedPrivacy({ showOnlineStatus: e.target.checked })}
                                className="accent-purple-600 rounded"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              </>
              )}

              {isAllUsersRoom ? (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={roomSearchQuery}
                    onChange={(e) => setRoomSearchQuery(e.target.value)}
                    placeholder="Filter by User ID, name, country..."
                    className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-purple-500 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none w-44 sm:w-52"
                  />
                </div>
              ) : !isCallLogsView ? (
              <div className="flex flex-wrap items-center gap-2">
                {onStartDirectCall && selectedPeer !== 'support@oriolivecall.com' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartDirectCall(selectedPeer, selectedPeerDisplayName, 'video')}
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#f43f8e] to-purple-600 hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-purple-600/30 transition-all whitespace-nowrap cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Video Call</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDirectCall(selectedPeer, selectedPeerDisplayName, 'audio')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-600/20 border border-emerald-400/60 dark:border-emerald-500/40 dark:hover:bg-emerald-600/35 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Audio Call</span>
                    </button>
                  </>
                )}
                <button
                  onClick={() => handleBlockPeer(selectedPeer)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    isPeerBlocked
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-rose-500 dark:hover:text-rose-400'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" /> {isPeerBlocked ? 'Unblock' : 'Block'}
                </button>
                <button
                  onClick={() => onOpenReport('user', selectedPeer)}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 cursor-pointer"
                  title="Report User"
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>
              </div>
              ) : null}
            </div>
          </div>

          {/* Message List (Completely Pure White #FFFFFF Surface) */}
          <div
            className={`relative flex flex-col rounded-2xl overflow-hidden my-3 border border-slate-200 transition-colors duration-300 ${
              chatTheme.customBgUrl
                ? 'keep-dark bg-slate-950'
                : chatTheme.presetId !== 'default' && chatTheme.presetId !== 'minimal-paper'
                  ? `keep-dark ${(CHAT_THEME_PRESETS.find((p) => p.id === chatTheme.presetId) || CHAT_THEME_PRESETS[0]).bgClass}`
                  : '!bg-white bg-white text-[#0F172A]'
            }`}
          >
            {chatTheme.customBgUrl && (
              <>
                <img
                  src={chatTheme.customBgUrl}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-slate-950/50 backdrop-blur-[1px]" />
              </>
            )}

            {/* Pinned Multi-Select Action Bar (Messages + Call Logs) */}
            {selectionMode && (
              <div
                className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border-b border-[#CBD5E1] dark:border-slate-700 px-3 py-2.5 shadow-sm"
                style={{
                  paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
                  paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
                }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    disabled={selectableIds.length === 0}
                    className="px-3 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-[#CBD5E1] dark:border-slate-600 text-[#0F172A] dark:text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer transition-colors"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <span>{allSelected ? 'Deselect All' : 'Select All'}</span>
                  </button>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-[#334155] dark:text-slate-200">
                    {selectedSummary.totalSelected} selected
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={selectedSummary.totalSelected === 0 || batchDeleting}
                    onClick={() => setConfirmBatchDeleteOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected</span>
                  </button>
                  <button
                    type="button"
                    onClick={exitSelectionMode}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-[#CBD5E1] dark:border-slate-600 text-[#0F172A] dark:text-slate-100 text-xs font-bold cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div
              ref={threadScrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
              }}
              className="relative z-10 flex-1 overflow-y-auto px-3 py-4 space-y-3 max-h-[460px] min-h-[300px]"
            >
            {isAllUsersRoom ? (
              <>
                {roomNextCursor && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={roomLoadingOlder}
                      onClick={() => {
                        stickToBottomRef.current = false;
                        void loadSharedRoomMessages(roomNextCursor);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:border-purple-500 text-[11px] font-semibold text-purple-700 dark:text-purple-300 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {roomLoadingOlder ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                      <span>Load Older Messages</span>
                    </button>
                  </div>
                )}

                {roomLoading && roomMessages.length === 0 ? (
                  <div className="flex items-center justify-center py-12 gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
                    <span>Connecting to All-Users Live Chat Box...</span>
                  </div>
                ) : roomMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
                    <p className="text-xs text-[#334155] max-w-xs">
                      No messages in the shared chat box yet. Say hello to everyone worldwide!
                    </p>
                  </div>
                ) : (
                  roomMessages.map((msg) => {
                    const mine =
                      msg.authorUid === currentUserId ||
                      (Boolean(currentUserProfileId) && msg.authorProfileId === currentUserProfileId);
                    const replies = roomReplies[msg.id] || [];
                    const isLiked = msg.likedBy?.includes(currentUserId);
                    const isChecked = selectedItemIds.has(msg.id);
                    return (
                      <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'} space-y-1.5`}>
                        <div className={`flex items-end gap-1.5 max-w-full ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
                          {selectionMode && mine && (
                            <button
                              type="button"
                              onClick={() => toggleSelectItem(msg.id)}
                              aria-label={isChecked ? 'Deselect message' : 'Select message'}
                              className={`shrink-0 mb-2 w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                                isChecked
                                  ? 'bg-purple-600 border-purple-600 text-white'
                                  : 'bg-white dark:bg-slate-800 border-[#CBD5E1] dark:border-slate-600'
                              }`}
                            >
                              {isChecked && <Check className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          {/* Small Clickable Sender Profile Pic Beside Message, Photo & Video */}
                          <button
                            type="button"
                            onClick={() =>
                              setActiveProfileDrawer({
                                id: msg.authorUid,
                                name: msg.authorName,
                                profileId: msg.authorProfileId,
                                avatar: msg.authorAvatar,
                                country: msg.authorCountry,
                                online: onlineUserIds.includes(msg.authorUid) || mine,
                                isSelf: mine,
                              })
                            }
                            className="shrink-0 mb-1 cursor-pointer hover:scale-105 transition-transform"
                            title={`Open ${msg.authorName}'s profile`}
                          >
                            <img
                              src={msg.authorAvatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100'}
                              alt={msg.authorName}
                              loading="lazy"
                              className="w-7 h-7 rounded-full object-cover border border-purple-400/50 shadow-sm"
                            />
                          </button>

                          <div
                            onTouchStart={(e) => {
                              const t = e.touches[0];
                              if (t) startLongPress(msg.id, t.clientX, t.clientY, mine);
                            }}
                            onTouchMove={(e) => {
                              const t = e.touches[0];
                              if (t) moveLongPress(t.clientX, t.clientY);
                            }}
                            onTouchEnd={cancelLongPress}
                            onTouchCancel={cancelLongPress}
                            onClick={
                              selectionMode && mine
                                ? (e) => {
                                    e.stopPropagation();
                                    toggleSelectItem(msg.id);
                                  }
                                : undefined
                            }
                            className={`p-3 rounded-2xl text-xs max-w-lg w-fit space-y-2 ${
                              selectionMode && mine ? 'cursor-pointer select-none' : ''
                            } ${
                              isChecked ? 'ring-2 ring-purple-500 ring-offset-1' : ''
                            } ${
                              mine
                                ? `keep-dark ${(CHAT_THEME_PRESETS.find((p) => p.id === chatTheme.presetId) || CHAT_THEME_PRESETS[0]).myBubbleClass} shadow-sm`
                                : 'bg-slate-100 border border-slate-200 text-[#0F172A]'
                            }`}
                          >
                            {/* Forwarded Badge */}
                            {msg.forwarded && (
                              <div className={`flex items-center gap-1 text-[10px] italic ${mine ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'}`}>
                                <Forward className="w-3 h-3" />
                                <span>Forwarded</span>
                              </div>
                            )}

                            {/* Sender Name ONLY (clickable to open side profile page) */}
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveProfileDrawer({
                                    id: msg.authorUid,
                                    name: msg.authorName,
                                    profileId: msg.authorProfileId,
                                    avatar: msg.authorAvatar,
                                    country: msg.authorCountry,
                                    online: onlineUserIds.includes(msg.authorUid) || mine,
                                    isSelf: mine,
                                  })
                                }
                                className={`font-bold hover:underline cursor-pointer ${mine ? 'text-white' : 'text-[#0F172A]'}`}
                              >
                                {msg.authorName}
                              </button>
                              <span className="text-[10px] opacity-75">{msg.authorCountry}</span>
                            </div>

                            {msg.imageUrl && (
                              <div className="relative group">
                                <img
                                  src={msg.imageUrl}
                                  alt="Shared media"
                                  loading="lazy"
                                  className="rounded-xl max-h-60 w-full object-cover border border-white/10"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadMedia(msg.imageUrl!, `orio-photo-${msg.id}.jpg`)}
                                  className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/55 hover:bg-black/75 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                                  title="Download Photo"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Download Photo</span>
                                </button>
                              </div>
                            )}
                            {msg.videoUrl && (
                              <div className="space-y-1.5">
                                <video
                                  src={msg.videoUrl}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className="rounded-xl max-h-60 w-full bg-black border border-white/10"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadMedia(msg.videoUrl!, `orio-video-${msg.id}.mp4`)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/55 hover:bg-black/75 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                                  title="Download Video"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Download Video</span>
                                </button>
                              </div>
                            )}
                            {msg.text && (
                              <p className={`leading-relaxed break-words text-xs ${getTextStyleClass(msg.textStyle)}`}>
                                {msg.text}
                              </p>
                            )}

                            {/* Reaction count chips */}
                            {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {Object.entries(msg.reactions).map(([em, users]) =>
                                  Array.isArray(users) && users.length > 0 ? (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => void handleReactSharedMsg(msg.id, em)}
                                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                                        users.includes(currentUserId)
                                          ? 'bg-pink-500/30 border border-pink-400/50 text-white'
                                          : mine
                                            ? 'bg-white/15 text-white'
                                            : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                                      }`}
                                    >
                                      <span>{em === 'LIKE' ? '❤️' : em}</span>
                                      <span>{users.length}</span>
                                    </button>
                                  ) : null
                                )}
                              </div>
                            )}

                            {/* Action Bar */}
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[10px] opacity-90">
                              <div className="flex items-center gap-2">
                                <span>
                                  {new Date(msg.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                                {msg.deliveryState === 'sending' && (
                                  <span className="text-amber-300">Sending...</span>
                                )}
                                {msg.deliveryState === 'failed' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void sendToSharedLiveRoom(
                                        msg.text,
                                        msg.imageUrl
                                          ? { url: msg.imageUrl, mediaType: 'image' }
                                          : msg.videoUrl
                                            ? { url: msg.videoUrl, mediaType: 'video' }
                                            : null,
                                        msg.clientMsgId
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-bold flex items-center gap-1"
                                  >
                                    <RotateCcw className="w-2.5 h-2.5" /> Retry
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleReactSharedMsg(msg.id, 'LIKE')}
                                  className={`flex items-center gap-1 hover:opacity-100 cursor-pointer ${
                                    isLiked ? 'text-rose-300 font-bold' : ''
                                  }`}
                                >
                                  <Heart className="w-3 h-3" />
                                  <span>{msg.likesCount || 0}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setReplyTarget(msg)}
                                  className="flex items-center gap-1 hover:underline cursor-pointer"
                                >
                                  <Reply className="w-3 h-3" />
                                  <span>Reply ({msg.replyCount || replies.length})</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setForwardTarget({
                                      text: msg.text,
                                      image: msg.imageUrl,
                                      video: msg.videoUrl,
                                    })
                                  }
                                  className="flex items-center gap-1 hover:underline cursor-pointer"
                                  title="Forward message"
                                >
                                  <Forward className="w-3 h-3" />
                                  <span>Fwd</span>
                                </button>
                                {mine && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteGlobalMsg(msg.id)}
                                    className="flex items-center gap-1 text-rose-200 hover:text-rose-100 font-semibold cursor-pointer"
                                    title="Delete for Everyone"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Delete</span>
                                  </button>
                                )}
                                {!mine && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openChatPeer(msg.authorUid)}
                                      className="hover:underline text-sky-500 dark:text-sky-300 cursor-pointer"
                                      title="Open Private DM"
                                    >
                                      DM
                                    </button>
                                    {onStartDirectCall && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onStartDirectCall(
                                              msg.authorUid,
                                              msg.authorName,
                                              'video',
                                              msg.authorProfileId,
                                              msg.authorAvatar
                                            )
                                          }
                                          className="hover:text-emerald-400 cursor-pointer"
                                          title={`Video Call ${msg.authorName}`}
                                        >
                                          <Video className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onStartDirectCall(
                                              msg.authorUid,
                                              msg.authorName,
                                              'audio',
                                              msg.authorProfileId,
                                              msg.authorAvatar
                                            )
                                          }
                                          className="hover:text-purple-400 cursor-pointer"
                                          title={`Audio Call ${msg.authorName}`}
                                        >
                                          <Phone className="w-3 h-3" />
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => void handleBlockPeer(msg.authorUid)}
                                      className="hover:text-rose-400 cursor-pointer"
                                      title="Block User"
                                    >
                                      <Ban className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onOpenReport('global_message', msg.id)}
                                      className="hover:text-amber-400 cursor-pointer"
                                      title="Report Message"
                                    >
                                      <Flag className="w-3 h-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Side Quick-Like / Emoji Reaction Bar */}
                          <div className="flex flex-col gap-0.5 shrink-0 pb-1">
                            {QUICK_REACTION_EMOJIS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void handleReactSharedMsg(msg.id, em)}
                                className="w-6 h-6 rounded-full bg-slate-100 hover:bg-purple-100 dark:bg-slate-800/80 dark:hover:bg-purple-600/40 text-xs flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                                title={`React ${em}`}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Threaded Replies underneath (Name ONLY, no raw ID) */}
                        {replies.length > 0 && (
                          <div className={`space-y-1.5 max-w-md ${mine ? 'pr-2' : 'pl-4 border-l-2 border-purple-500/40'}`}>
                            {replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 text-[11px] space-y-1"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900 dark:text-white">{rep.authorName}</span>
                                  <span className="text-[9px] text-slate-500">
                                    {new Date(rep.createdAt).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="text-slate-700 dark:text-slate-300 break-words">{rep.text}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </>
            ) : isCallLogsView ? (
              allCallLogMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
                  <p className="text-xs text-[#334155] max-w-xs">
                    No call records yet. Start a live Video or Voice call with a friend!
                  </p>
                </div>
              ) : (
                allCallLogMessages.map((msg) => {
                  const mine = msg.senderId === currentUserId;
                  const peerId = mine ? msg.recipientId : msg.senderId;
                  const peerInfo = mergedContacts.find(
                    (c) => c.id === peerId || c.username === peerId || c.profileId === peerId
                  );
                  const peerName = peerInfo?.name || msg.callLog?.callerName || peerId;
                  const isVideoCall = msg.callLog?.callType === 'video';
                  const st = msg.callLog?.status || 'ended';
                  const isMissedOrDeclined = st === 'missed' || st === 'declined' || st === 'offline';
                  const isAnswered = st === 'answered';
                  const formatDur = (sec?: number) => {
                    const s = Math.max(0, Math.floor(Number(sec || 0)));
                    const h = Math.floor(s / 3600);
                    const m = Math.floor((s % 3600) / 60);
                    const r = s % 60;
                    const p = (n: number) => String(n).padStart(2, '0');
                    return h > 0 ? `${p(h)}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
                  };
                  const statusTitle =
                    st === 'answered'
                      ? isVideoCall
                        ? mine
                          ? 'Outgoing Video Call'
                          : 'Incoming Video Call'
                        : mine
                          ? 'Outgoing Voice Call'
                          : 'Incoming Voice Call'
                      : st === 'missed' || st === 'offline'
                        ? isVideoCall
                          ? 'Missed Video Call / মিসড ভিডিও কল'
                          : 'Missed Voice Call / মিসড কল'
                        : st === 'declined'
                          ? isVideoCall
                            ? 'Video Call Declined / কল কেটে দেওয়া হয়েছে'
                            : 'Voice Call Declined / কল কেটে দেওয়া হয়েছে'
                          : st === 'cancelled'
                            ? isVideoCall
                              ? 'Cancelled Video Call / বাতিল'
                              : 'Cancelled Voice Call / বাতিল'
                            : st === 'busy'
                              ? 'User Busy / ব্যস্ত'
                              : isVideoCall
                                ? 'Video Call Ended'
                                : 'Voice Call Ended';
                  const durationLabel = msg.callLog?.durationSec
                    ? formatDur(msg.callLog.durationSec)
                    : null;
                  const IconComp = isMissedOrDeclined
                    ? st === 'missed' || st === 'offline'
                      ? PhoneMissed
                      : PhoneOff
                    : isVideoCall
                      ? Video
                      : mine
                        ? PhoneOutgoing
                        : PhoneIncoming;
                  const isChecked = selectedItemIds.has(msg.id);

                  return (
                    <div
                      key={msg.id}
                      onTouchStart={(e) => {
                        const t = e.touches[0];
                        if (t) startLongPress(msg.id, t.clientX, t.clientY, true);
                      }}
                      onTouchMove={(e) => {
                        const t = e.touches[0];
                        if (t) moveLongPress(t.clientX, t.clientY);
                      }}
                      onTouchEnd={cancelLongPress}
                      onTouchCancel={cancelLongPress}
                      onClick={selectionMode ? () => toggleSelectItem(msg.id) : undefined}
                      className={`flex items-center gap-3 p-3 rounded-2xl border transition-all ${
                        selectionMode ? 'cursor-pointer select-none' : ''
                      } ${
                        isChecked
                          ? 'bg-purple-50 dark:bg-purple-950/35 border-purple-500 ring-2 ring-purple-400/50'
                          : 'bg-white dark:bg-slate-900 border-[#CBD5E1] dark:border-slate-800'
                      }`}
                    >
                      {selectionMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectItem(msg.id);
                          }}
                          aria-label={isChecked ? 'Deselect call record' : 'Select call record'}
                          className={`shrink-0 w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-purple-600 border-purple-600 text-white'
                              : 'bg-white dark:bg-slate-800 border-[#CBD5E1] dark:border-slate-600'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <div
                        className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-white ${
                          isAnswered
                            ? 'bg-emerald-500'
                            : isMissedOrDeclined
                              ? 'bg-rose-500'
                              : 'bg-slate-600'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                          {peerName}
                        </div>
                        <div className="text-[11px] font-semibold text-[#334155] dark:text-slate-300 truncate">
                          {statusTitle}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#334155] dark:text-slate-400 mt-0.5">
                          {durationLabel && <span className="font-semibold">{durationLabel}</span>}
                          {durationLabel && <span>·</span>}
                          <span>
                            {new Date(msg.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span>·</span>
                          <span>
                            {new Date(msg.timestamp).toLocaleDateString([], {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>
                      {!selectionMode && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onStartDirectCall && peerId !== 'support@oriolivecall.com' && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartDirectCall(
                                  peerId,
                                  peerName,
                                  msg.callLog?.callType || 'video',
                                  peerInfo?.profileId,
                                  peerInfo?.avatar
                                )
                              }
                              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                              title={`Call back (${isVideoCall ? 'Video' : 'Voice'})`}
                            >
                              {isVideoCall ? <Video className="w-3 h-3" /> : <Phone className="w-3 h-3" />}
                              <span>Call</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteDmMsg(msg.id)}
                            className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 cursor-pointer"
                            title="Delete call record"
                            aria-label="Delete call record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )
            ) : activeThreadMessages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
                <p className="text-xs text-[#334155] max-w-xs">
                  No messages yet. Send a text, photo, video, or start a live Video/Audio call!
                </p>
              </div>
            ) : (
              activeThreadMessages.map((msg) => {
                const mine = msg.senderId === currentUserId;
                const dmSenderName = mine ? currentUserName : selectedPeerDisplayName;
                const dmAvatar = mine
                  ? currentUserAvatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100'
                  : selectedContactInfo?.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100';
                const isChecked = selectedItemIds.has(msg.id);
                const openDmSenderProfile = () =>
                  setActiveProfileDrawer({
                    id: mine ? currentUserId : selectedPeer,
                    name: dmSenderName,
                    profileId: mine ? currentUserProfileId : selectedContactInfo?.profileId,
                    avatar: dmAvatar,
                    country: mine ? currentUserCountry : undefined,
                    online: mine ? true : isPeerOnline,
                    isSelf: mine,
                  });

                if (msg.callLog) {
                  const isVideoCall = msg.callLog.callType === 'video';
                  const st = msg.callLog.status;
                  const isMissedOrDeclined = st === 'missed' || st === 'declined';
                  const isAnswered = st === 'answered';
                  const formatDur = (sec?: number) => {
                    const s = Math.max(0, Math.floor(Number(sec || 0)));
                    const h = Math.floor(s / 3600);
                    const m = Math.floor((s % 3600) / 60);
                    const r = s % 60;
                    const p = (n: number) => String(n).padStart(2, '0');
                    return h > 0 ? `${p(h)}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
                  };
                  const statusTitle =
                    st === 'answered'
                      ? isVideoCall
                        ? mine
                          ? 'Outgoing Video Call'
                          : 'Incoming Video Call'
                        : mine
                          ? 'Outgoing Voice Call'
                          : 'Incoming Voice Call'
                      : st === 'missed'
                        ? isVideoCall
                          ? 'Missed Video Call / মিসড ভিডিও কল'
                          : 'Missed Voice Call / মিসড কল'
                        : st === 'declined'
                          ? isVideoCall
                            ? 'Video Call Declined / কল কেটে দেওয়া হয়েছে'
                            : 'Voice Call Declined / কল কেটে দেওয়া হয়েছে'
                          : st === 'cancelled'
                            ? isVideoCall
                              ? 'Cancelled Video Call / বাতিল'
                              : 'Cancelled Voice Call / বাতিল'
                            : st === 'offline'
                              ? isVideoCall
                                ? 'Missed Video Call / মিসড ভিডিও কল'
                                : 'Missed Voice Call / মিসড কল'
                              : st === 'busy'
                                ? 'User Busy / ব্যস্ত'
                                : isVideoCall
                                  ? 'Video Call Ended'
                                  : 'Voice Call Ended';
                  const durationLabel = msg.callLog.durationSec
                    ? formatDur(msg.callLog.durationSec)
                    : null;
                  const IconComp = isMissedOrDeclined
                    ? st === 'missed'
                      ? PhoneMissed
                      : PhoneOff
                    : isVideoCall
                      ? Video
                      : mine
                        ? PhoneOutgoing
                        : PhoneIncoming;
                  const toneClasses = isAnswered
                    ? 'border-emerald-200 bg-emerald-50/95 text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-950/60 dark:text-emerald-100'
                    : isMissedOrDeclined
                      ? 'border-rose-200 bg-rose-50/95 text-rose-900 dark:border-rose-500/35 dark:bg-rose-950/60 dark:text-rose-100'
                      : 'border-slate-200 bg-slate-100/95 text-slate-800 dark:border-slate-700/80 dark:bg-slate-900/90 dark:text-slate-100';
                  const iconBgClasses = isAnswered
                    ? 'bg-emerald-500 text-white'
                    : isMissedOrDeclined
                      ? 'bg-rose-500 text-white'
                      : 'bg-slate-500 text-white dark:bg-slate-700';

                  return (
                    <div key={msg.id} className={`flex items-center gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                      {selectionMode && (
                        <button
                          type="button"
                          onClick={() => toggleSelectItem(msg.id)}
                          aria-label={isChecked ? 'Deselect call record' : 'Select call record'}
                          className={`shrink-0 w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-purple-600 border-purple-600 text-white'
                              : 'bg-white dark:bg-slate-800 border-[#CBD5E1] dark:border-slate-600'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <div
                        onTouchStart={(e) => {
                          const t = e.touches[0];
                          if (t) startLongPress(msg.id, t.clientX, t.clientY, true);
                        }}
                        onTouchMove={(e) => {
                          const t = e.touches[0];
                          if (t) moveLongPress(t.clientX, t.clientY);
                        }}
                        onTouchEnd={cancelLongPress}
                        onTouchCancel={cancelLongPress}
                        onClick={selectionMode ? () => toggleSelectItem(msg.id) : undefined}
                        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-2xl border shadow-sm backdrop-blur-sm max-w-sm ${
                          selectionMode ? 'cursor-pointer select-none' : ''
                        } ${isChecked ? 'ring-2 ring-purple-500 ring-offset-1' : ''} ${toneClasses}`}
                      >
                        <div className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center shadow-xs ${iconBgClasses}`}>
                          <IconComp className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold leading-snug">{statusTitle}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] opacity-80 mt-0.5">
                            {durationLabel && <span className="font-semibold">{durationLabel}</span>}
                            {durationLabel && <span>·</span>}
                            <span>
                              {new Date(msg.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span>·</span>
                            <span>
                              {new Date(msg.timestamp).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                              })}
                            </span>
                          </div>
                        </div>
                        {!selectionMode && onStartDirectCall && selectedPeer !== 'support@oriolivecall.com' && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartDirectCall(
                                selectedPeer,
                                selectedPeerDisplayName,
                                msg.callLog!.callType,
                                selectedContactInfo?.profileId,
                                selectedContactInfo?.avatar
                              )
                            }
                            className="shrink-0 px-2.5 py-1.5 rounded-xl bg-white/90 hover:bg-white text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-white border border-black/10 dark:border-white/10 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                            title={`Call back (${isVideoCall ? 'Video' : 'Voice'})`}
                          >
                            {isVideoCall ? <Video className="w-3 h-3" /> : <Phone className="w-3 h-3" />}
                            <span>Call</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className={`flex items-end gap-1.5 ${mine ? 'justify-end flex-row' : 'justify-start flex-row'}`}>
                    {selectionMode && !mine && (
                      <button
                        type="button"
                        onClick={() => toggleSelectItem(msg.id)}
                        aria-label={isChecked ? 'Deselect message' : 'Select message'}
                        className={`shrink-0 mb-2 w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'bg-white dark:bg-slate-800 border-[#CBD5E1] dark:border-slate-600'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    {!mine && (
                      <button
                        type="button"
                        onClick={openDmSenderProfile}
                        className="shrink-0 mb-1 cursor-pointer hover:scale-105 transition-transform"
                        title={`Open ${dmSenderName}'s profile`}
                      >
                        <img
                          src={dmAvatar}
                          alt={dmSenderName}
                          loading="lazy"
                          className="w-7 h-7 rounded-full object-cover border border-purple-400/50 shadow-sm"
                        />
                      </button>
                    )}
                    {mine && !selectionMode && (
                      <div className="flex flex-col gap-0.5 shrink-0 pb-1">
                        {QUICK_REACTION_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void handleReactDmMsg(msg.id, em)}
                            className="w-6 h-6 rounded-full bg-slate-100 hover:bg-purple-100 dark:bg-slate-800/80 dark:hover:bg-purple-600/40 text-xs flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                            title={`React ${em}`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                    <div
                      onTouchStart={(e) => {
                        const t = e.touches[0];
                        if (t) startLongPress(msg.id, t.clientX, t.clientY, true);
                      }}
                      onTouchMove={(e) => {
                        const t = e.touches[0];
                        if (t) moveLongPress(t.clientX, t.clientY);
                      }}
                      onTouchEnd={cancelLongPress}
                      onTouchCancel={cancelLongPress}
                      onClick={selectionMode ? () => toggleSelectItem(msg.id) : undefined}
                      className={`p-3 rounded-2xl text-xs max-w-md space-y-2 ${
                        selectionMode ? 'cursor-pointer select-none' : ''
                      } ${
                        isChecked ? 'ring-2 ring-purple-500 ring-offset-1' : ''
                      } ${
                        mine
                          ? `keep-dark ${(CHAT_THEME_PRESETS.find((p) => p.id === chatTheme.presetId) || CHAT_THEME_PRESETS[0]).myBubbleClass} shadow-sm`
                          : 'bg-slate-100 border border-slate-200 text-[#0F172A]'
                      }`}
                    >
                      {msg.isRequest && mine && (
                        <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/25 text-[9px] font-semibold text-amber-200">
                          <span>Message Request Sent</span>
                        </div>
                      )}
                      {msg.forwarded && (
                        <div className={`flex items-center gap-1 text-[10px] italic ${mine ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'}`}>
                          <Forward className="w-3 h-3" />
                          <span>Forwarded</span>
                        </div>
                      )}
                      {msg.replyTo && (
                        <div className={`px-2 py-1.5 rounded-lg border-l-2 border-pink-400 text-[10px] ${mine ? 'bg-black/20 text-purple-100' : 'bg-slate-200/80 dark:bg-slate-900 text-slate-700 dark:text-slate-300'}`}>
                          <div className="font-bold">{msg.replyTo.senderName}</div>
                          <div className="truncate max-w-[220px]">{msg.replyTo.text}</div>
                        </div>
                      )}
                      {msg.image && (
                        <div className="space-y-1">
                          <img
                            src={msg.image}
                            alt="Shared photo"
                            loading="lazy"
                            className="rounded-xl max-h-60 w-full object-cover border border-white/10"
                          />
                          <button
                            type="button"
                            onClick={() => void handleDownloadMedia(msg.image!, `orio-photo-${msg.id}.jpg`)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/50 hover:bg-black/70 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>Download Photo</span>
                          </button>
                        </div>
                      )}
                      {msg.video && (
                        <div className="space-y-1">
                          <video
                            src={msg.video}
                            controls
                            playsInline
                            preload="metadata"
                            className="rounded-xl max-h-60 w-full bg-black border border-white/10"
                          />
                          <button
                            type="button"
                            onClick={() => void handleDownloadMedia(msg.video!, `orio-video-${msg.id}.mp4`)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/50 hover:bg-black/70 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>Download Video</span>
                          </button>
                        </div>
                      )}
                      {msg.text && (
                        <p className={`leading-relaxed break-words ${getTextStyleClass(msg.textStyle)}`}>
                          {msg.text}
                        </p>
                      )}
                      {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {Object.entries(msg.reactions).map(([em, users]) =>
                            Array.isArray(users) && users.length > 0 ? (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void handleReactDmMsg(msg.id, em)}
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                                  users.includes(currentUserId)
                                    ? 'bg-pink-500/30 border border-pink-400/50 text-white'
                                    : mine
                                      ? 'bg-white/15 text-white'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                <span>{em}</span>
                                <span>{users.length}</span>
                              </button>
                            ) : null
                          )}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] opacity-80 pt-0.5">
                        <span>
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setDmReplyTarget({
                                id: msg.id,
                                senderName: dmSenderName,
                                text: msg.text || (msg.image ? 'Photo' : msg.video ? 'Video' : ''),
                              })
                            }
                            className="hover:underline flex items-center gap-0.5 cursor-pointer"
                            title="Reply"
                          >
                            <Reply className="w-3 h-3" />
                            <span>Reply</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setForwardTarget({
                                text: msg.text,
                                image: msg.image,
                                video: msg.video,
                              })
                            }
                            className="hover:underline flex items-center gap-0.5 cursor-pointer"
                            title="Forward"
                          >
                            <Forward className="w-3 h-3" />
                            <span>Fwd</span>
                          </button>
                          {mine && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDmMsg(msg.id)}
                              className="text-rose-200 hover:text-white flex items-center gap-0.5 font-semibold cursor-pointer"
                              title="Delete for Everyone"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    {!mine && !selectionMode && (
                      <div className="flex flex-col gap-0.5 shrink-0 pb-1">
                        {QUICK_REACTION_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void handleReactDmMsg(msg.id, em)}
                            className="w-6 h-6 rounded-full bg-slate-100 hover:bg-purple-100 dark:bg-slate-800/80 dark:hover:bg-purple-600/40 text-xs flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                            title={`React ${em}`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                    {mine && (
                      <button
                        type="button"
                        onClick={openDmSenderProfile}
                        className="shrink-0 mb-1 cursor-pointer hover:scale-105 transition-transform"
                        title="Open my profile"
                      >
                        <img
                          src={dmAvatar}
                          alt={dmSenderName}
                          loading="lazy"
                          className="w-7 h-7 rounded-full object-cover border border-purple-400/50 shadow-sm"
                        />
                      </button>
                    )}
                    {selectionMode && mine && (
                      <button
                        type="button"
                        onClick={() => toggleSelectItem(msg.id)}
                        aria-label={isChecked ? 'Deselect message' : 'Select message'}
                        className={`shrink-0 mb-2 w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'bg-white dark:bg-slate-800 border-[#CBD5E1] dark:border-slate-600'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                );
              })
            )}
            </div>
          </div>

          {!isCallLogsView && (
          <>
          {/* Live Typing Indicator */}
          {Object.keys(typingPeers).length > 0 && (
            <div className="mb-1.5 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/30 flex items-center gap-2 text-[11px] text-purple-700 dark:text-purple-200">
              <span className="flex items-center gap-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce" />
                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:120ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:240ms]" />
              </span>
              <span>{Object.keys(typingPeers).slice(0, 2).join(', ')} is typing...</span>
            </div>
          )}

          {/* Reply Target Pill (All-Users Room — Name ONLY, no raw ID) */}
          {isAllUsersRoom && replyTarget && (
            <div className="mb-2 px-3 py-2 rounded-xl bg-purple-100 dark:bg-purple-950/50 border border-purple-300 dark:border-purple-500/40 flex items-center justify-between text-xs">
              <div className="min-w-0 truncate text-purple-900 dark:text-purple-200">
                Replying to <span className="font-bold">{replyTarget.authorName}</span>:{' '}
                <span className="text-slate-700 dark:text-slate-300">{replyTarget.text.slice(0, 60)}</span>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Reply Target Pill (Private DM — Name ONLY) */}
          {!isAllUsersRoom && dmReplyTarget && (
            <div className="mb-2 px-3 py-2 rounded-xl bg-purple-100 dark:bg-purple-950/50 border border-purple-300 dark:border-purple-500/40 flex items-center justify-between text-xs">
              <div className="min-w-0 truncate text-purple-900 dark:text-purple-200">
                Replying to <span className="font-bold">{dmReplyTarget.senderName}</span>:{' '}
                <span className="text-slate-700 dark:text-slate-300">{dmReplyTarget.text.slice(0, 60)}</span>
              </div>
              <button
                type="button"
                onClick={() => setDmReplyTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending Photo/Video Attachment Preview */}
          {(pendingMedia || uploadingMedia) && (
            <div className="mb-2 p-2.5 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-purple-400/50 dark:border-purple-500/40 flex items-center justify-between gap-3">
              {uploadingMedia ? (
                <div className="flex items-center gap-2 text-xs text-purple-300">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Compressing &amp; uploading media...</span>
                </div>
              ) : pendingMedia ? (
                <div className="flex items-center gap-3 min-w-0">
                  {pendingMedia.mediaType === 'image' ? (
                    <img
                      src={pendingMedia.url}
                      alt=""
                      className="w-12 h-12 rounded-xl object-cover border border-slate-700 shrink-0"
                    />
                  ) : (
                    <video
                      src={pendingMedia.url}
                      className="w-16 h-12 rounded-xl object-cover bg-black border border-slate-700 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{pendingMedia.name}</div>
                    <div className="text-[10px] text-emerald-400 uppercase">
                      {pendingMedia.mediaType} ready to send
                    </div>
                  </div>
                </div>
              ) : null}
              {!uploadingMedia && (
                <button
                  type="button"
                  onClick={() => setPendingMedia(null)}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* Composer with Photo, Video, Camera Snap & Send */}
          <form onSubmit={sendMessage} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadMediaFile(file);
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadMediaFile(file);
                e.target.value = '';
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isPeerBlocked || uploadingMedia}
                  onClick={() => photoInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 hover:border-purple-500 text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  disabled={isPeerBlocked || uploadingMedia}
                  onClick={() => videoInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 hover:border-purple-500 text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5 text-pink-500" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  disabled={isPeerBlocked || uploadingMedia}
                  onClick={() => setCameraModalOpen(true)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 hover:border-emerald-500 text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-purple-500" />
                  <span>Snap</span>
                </button>
                <button
                  type="button"
                  disabled={isPeerBlocked}
                  onClick={() => setEmojiPickerOpen((o) => !o)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                    emojiPickerOpen
                      ? 'bg-amber-500/20 border-amber-400 text-amber-700 dark:text-amber-300'
                      : 'bg-slate-100 dark:bg-slate-950 border-slate-300 dark:border-slate-800 hover:border-amber-400 text-slate-800 dark:text-slate-200'
                  }`}
                  title="Pick Emoji"
                >
                  <Smile className="w-3.5 h-3.5 text-amber-500" />
                  <span>Emoji</span>
                </button>
              </div>

              {/* Typing Style Selector */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl p-0.5 text-[10px] font-bold">
                {(['normal', 'bold', 'italic', 'mono'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTextStyle(st)}
                    className={`px-2 py-1 rounded-lg capitalize transition-colors cursor-pointer ${
                      textStyle === st
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                    }`}
                    title={`Typing style: ${st}`}
                  >
                    {st === 'normal' ? 'Aa' : st === 'bold' ? 'B' : st === 'italic' ? 'I' : '</>'}
                  </button>
                ))}
              </div>
            </div>

            {/* Emoji Picker Popover */}
            {emojiPickerOpen && (
              <div className="p-2.5 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 grid grid-cols-8 gap-1">
                {PICKER_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      handleComposerChange(`${input}${em}`);
                    }}
                    className="h-8 rounded-lg hover:bg-purple-500/20 text-base flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            <div className="flex gap-2.5">
              <input
                type="text"
                disabled={isPeerBlocked}
                placeholder={
                  isPeerBlocked
                    ? 'User is blocked. Unblock to message.'
                    : isAllUsersRoom
                      ? replyTarget
                        ? `Reply to ${replyTarget.authorName}...`
                        : 'Message everyone in the live chat box... / সবার সাথে লাইভ চ্যাট করুন...'
                      : dmReplyTarget
                        ? `Reply to ${dmReplyTarget.senderName}...`
                        : 'Type a private message or caption...'
                }
                value={input}
                onChange={(e) => handleComposerChange(e.target.value)}
                className={`flex-1 px-4 py-3 rounded-xl !bg-white bg-white border border-slate-300 focus:border-purple-500 text-[#0F172A] placeholder:text-slate-400 text-xs disabled:opacity-50 focus:outline-none ${getTextStyleClass(textStyle)}`}
              />
              <button
                type="submit"
                disabled={isPeerBlocked || uploadingMedia || (!input.trim() && !pendingMedia)}
                className="px-5 py-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </div>
          </form>
          </>
          )}
        </div>
      </div>

      {/* Live Working Camera Snap Modal */}
      {cameraModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCameraModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-purple-500/40 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Camera className="w-4 h-4 text-emerald-400" />
                <span>Camera Photo Capture</span>
              </div>
              <button
                type="button"
                onClick={() => setCameraModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="aspect-video bg-black relative overflow-hidden flex items-center justify-center">
              {cameraError ? (
                <p className="text-xs text-rose-300 px-6 text-center">{cameraError}</p>
              ) : (
                <video
                  ref={cameraVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraFacing === 'user' ? '-scale-x-100' : ''}`}
                />
              )}
            </div>

            <div className="p-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCameraFacing((f) => (f === 'user' ? 'environment' : 'user'))}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <FlipHorizontal className="w-4 h-4" />
                <span>Flip Cam</span>
              </button>
              <button
                type="button"
                disabled={!!cameraError}
                onClick={handleCaptureCameraSnap}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-purple-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Paperclip className="w-4 h-4" />
                <span>Capture &amp; Attach Photo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Forward Message / Photo / Video Friend Picker Modal */}
      {forwardTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setForwardTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-lg p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-purple-500/40 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Forward className="w-4 h-4 text-purple-500" />
                <span>Forward to Friend / ফরোয়ার্ড করুন</span>
              </div>
              <button
                type="button"
                onClick={() => setForwardTarget(null)}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 max-h-[340px] overflow-y-auto space-y-2">
              <button
                type="button"
                onClick={() => void handleForwardToTarget(ALL_USERS_LIVE_ROOM, 'All Users Live Chat')}
                className="w-full p-2.5 rounded-2xl bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/50 border border-purple-200 dark:border-purple-500/30 flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-purple-600 flex items-center justify-center text-white">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">All Users Live Chat</div>
                    <div className="text-[10px] text-emerald-600 dark:text-emerald-300">Share with everyone</div>
                  </div>
                </div>
                <Send className="w-3.5 h-3.5 text-purple-500" />
              </button>

              {mergedContacts.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  No direct friends yet. You can forward to All Users Live Chat above!
                </p>
              ) : (
                mergedContacts.map((c) => {
                  const targetKey = c.id && c.id !== c.username ? c.id : c.username;
                  return (
                    <button
                      key={c.id || c.username}
                      type="button"
                      onClick={() => void handleForwardToTarget(targetKey, c.name)}
                      className="w-full p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={c.avatar}
                          alt={c.name}
                          className="w-8 h-8 rounded-full object-cover shrink-0"
                        />
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{c.name}</span>
                      </div>
                      <Send className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sleek Side Profile Page Drawer (Cover Photo/Theme, Menu, Block/Unblock, DM/Call, Privacy Settings) */}
      <UserProfileSideDrawer
        profile={activeProfileDrawer}
        privacy={privacy}
        onClose={() => setActiveProfileDrawer(null)}
        onMessage={(peerId) => openChatPeer(peerId)}
        onStartDirectCall={onStartDirectCall}
        onToggleBlock={(targetId) => void handleBlockPeer(targetId)}
        onAddFriend={(p) =>
          void handleAddFriendFromSearch({
            id: p.id,
            profileId: p.profileId || p.id,
            name: p.name,
            username: p.name,
            country: p.country || 'Global',
            gender: 'any',
            avatar: p.avatar || '',
            bio: p.bio || '',
            creatorBadge: false,
            online: p.online ?? null,
            onlineVisible: true,
            friendshipStatus: 'none',
            allowFriendRequests: true,
            messagingPrivacy: 'everyone',
            canMessage: true,
            isBlocked: false,
          })
        }
        onReport={(targetId) => onOpenReport('user', targetId)}
        onUpdatePrivacy={onUpdatePrivacy}
        onUpdateExtendedPrivacy={onUpdateExtendedPrivacy}
        onCopyId={(val) => void copyIdValue(val)}
        onShareId={(val) => void handleShareProfileId(val)}
        showToast={showToast}
      />

      {/* Chat Box Theme & Wallpaper Picker Modal (with Photo Preview & Explicit Save Button) */}
      {chatThemeModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setChatThemeModalOpen(false);
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-4"
        >
          <input
            ref={chatBgInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const compressed = await compressImageFile(file, {
                  maxWidth: 720,
                  maxHeight: 720,
                  quality: 0.72,
                });
                const reader = new FileReader();
                reader.onload = () => {
                  const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                  if (!dataUrl) return;
                  setDraftChatTheme((prev) => ({ presetId: prev.presetId, customBgUrl: dataUrl }));
                  setThemeDirty(true);
                  showToast('Photo ready! Click Save Theme to apply. / ছবি তৈরি, Save-এ ক্লিক করুন।', 'info');
                };
                reader.readAsDataURL(compressed.file);
              } catch {
                showToast('Could not load wallpaper image.', 'error');
              }
            }}
          />

          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-purple-500/40 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Palette className="w-4 h-4 text-purple-500" />
                <span>Chat Box Theme / চ্যাট বক্সের থিম</span>
              </div>
              <button
                type="button"
                onClick={() => setChatThemeModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Live Mini Preview of Selected Theme / Uploaded Photo */}
              <div
                className={`relative h-28 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 p-3 flex flex-col justify-between ${
                  draftChatTheme.customBgUrl
                    ? 'keep-dark bg-slate-950'
                    : draftChatTheme.presetId !== 'default' && draftChatTheme.presetId !== 'minimal-paper'
                      ? `keep-dark ${(CHAT_THEME_PRESETS.find((p) => p.id === draftChatTheme.presetId) || CHAT_THEME_PRESETS[0]).bgClass}`
                      : draftChatTheme.presetId === 'minimal-paper'
                        ? (CHAT_THEME_PRESETS.find((p) => p.id === draftChatTheme.presetId) || CHAT_THEME_PRESETS[0]).bgClass
                        : 'bg-white dark:bg-slate-950'
                }`}
              >
                {draftChatTheme.customBgUrl && (
                  <>
                    <img
                      src={draftChatTheme.customBgUrl}
                      alt="Theme preview"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-slate-950/45" />
                  </>
                )}
                <div className="relative z-10 self-start px-2.5 py-1.5 rounded-xl bg-slate-100/95 text-slate-900 text-[10px] font-medium shadow">
                  Hey! Nice theme ✨
                </div>
                <div
                  className={`relative z-10 keep-dark self-end px-2.5 py-1.5 rounded-xl text-[10px] font-medium shadow ${
                    (CHAT_THEME_PRESETS.find((p) => p.id === draftChatTheme.presetId) || CHAT_THEME_PRESETS[0]).myBubbleClass
                  }`}
                >
                  {themeDirty ? 'Tap Save to apply!' : 'Current Theme'}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {CHAT_THEME_PRESETS.map((preset) => {
                  const selected = !draftChatTheme.customBgUrl && draftChatTheme.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setDraftChatTheme({ presetId: preset.id, customBgUrl: undefined });
                        setThemeDirty(true);
                      }}
                      className="group flex flex-col items-center gap-1 cursor-pointer"
                    >
                      <div
                        className={`w-full aspect-square rounded-2xl bg-gradient-to-br ${preset.swatch} border-2 transition-transform group-hover:scale-105 flex items-center justify-center ${
                          selected
                            ? 'border-purple-500 ring-2 ring-purple-400/60'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {selected && <Check className="w-4 h-4 text-white drop-shadow" />}
                      </div>
                      <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 truncate max-w-full">
                        {preset.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => chatBgInputRef.current?.click()}
                  className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-purple-500" />
                  <span>{draftChatTheme.customBgUrl ? 'Change Photo / ছবি পরিবর্তন করুন' : 'Upload Background Photo / ছবি দিন'}</span>
                </button>

                {/* Primary Explicit Save Button */}
                <button
                  type="button"
                  onClick={() => {
                    const ok = saveChatTheme(selectedPeer, draftChatTheme);
                    if (!ok) {
                      showToast('Could not save photo — please pick a smaller image.', 'error');
                      return;
                    }
                    setChatTheme(draftChatTheme);
                    setThemeDirty(false);
                    setChatThemeModalOpen(false);
                    showToast('Theme saved! / থিম সেভ হয়েছে।', 'success');
                  }}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-purple-600/30 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Theme / সেভ করুন</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ok1 = saveChatTheme(selectedPeer, draftChatTheme);
                      const ok2 = saveChatTheme('__default__', draftChatTheme);
                      if (!ok1 || !ok2) {
                        showToast('Storage full — try a smaller photo.', 'error');
                        return;
                      }
                      setChatTheme(draftChatTheme);
                      setThemeDirty(false);
                      setChatThemeModalOpen(false);
                      showToast('Saved for all chats! / সব চ্যাটে সেভ হয়েছে।', 'success');
                    }}
                    className="py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                  >
                    Save for All Chats
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next: StoredChatTheme = { presetId: 'default', customBgUrl: undefined };
                      setDraftChatTheme(next);
                      setChatTheme(next);
                      saveChatTheme(selectedPeer, next);
                      setThemeDirty(false);
                      showToast('Chat theme reset to default.', 'info');
                    }}
                    className="py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Safe Light Mode Confirmation Modal for Batch Deletion */}
      {confirmBatchDeleteOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !batchDeleting) setConfirmBatchDeleteOpen(false);
          }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 shadow-2xl overflow-hidden p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h4 className="text-sm font-bold text-[#0F172A] dark:text-white leading-snug">
                  Delete selected messages and call records? This cannot be undone.
                </h4>
                <p className="text-xs text-[#334155] dark:text-slate-300">
                  {selectedSummary.totalSelected} item{selectedSummary.totalSelected === 1 ? '' : 's'} selected
                  {selectedSummary.textCount > 0 || selectedSummary.callLogCount > 0
                    ? ` (${selectedSummary.textCount} messages, ${selectedSummary.callLogCount} call records)`
                    : ''}
                  .
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={batchDeleting}
                onClick={() => setConfirmBatchDeleteOpen(false)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-[#CBD5E1] dark:border-slate-600 text-[#0F172A] dark:text-slate-100 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={batchDeleting || selectedSummary.totalSelected === 0}
                onClick={() => void executeBatchDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {batchDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Delete Selected</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
