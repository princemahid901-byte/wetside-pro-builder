import React, { useState, useEffect, useCallback } from 'react';
import {
  Globe,
  MessageSquare,
  Users,
  Bell,
  Home,
  User as UserIcon,
  Search,
  Send,
  Image as ImageIcon,
  Reply,
  Heart,
  Smile,
  Languages,
  Flag,
  Ban,
  VolumeX,
  Volume2,
  Trash2,
  Copy,
  Check,
  RefreshCw,
  Plus,
  Lock,
  Unlock,
  Sun,
  Moon,
  WifiOff,
  RotateCcw,
  ShieldCheck,
  Activity,
  Video,
  LogOut,
  ChevronDown,
  UserPlus,
  Crown,
  X,
  ArrowLeft,
  SlidersHorizontal,
} from 'lucide-react';
import {
  CommunityMetricsSnapshot,
  CommunityMessageReply,
  CommunityNotificationItem,
  GlobalCommunityGroup,
  GlobalCommunityMessage,
  GlobalFriendProfile,
  GlobalGroupMember,
  GlobalGroupMessage,
  Language,
  UserPrivacySettings,
} from '../types/orio';
import {
  FirebaseUser,
  createGlobalGroupInFirestore,
  deleteGroupMessageInFirestore,
  isRealFirebaseSession,
  publishGlobalMessageToFirestore,
  publishGroupMessageToFirestore,
  publishMessageReplyToFirestore,
  subscribeGlobalMessagesFromFirestore,
  syncBlockedUserToFirestore,
} from '../firebase';
import { compressImageFile } from '../utils/imageCompression';
import {
  playMessageReceivedSound,
  playMessageSentSound,
  playNotificationSound,
} from '../utils/soundEffects';

type HubSection = 'feed' | 'groups' | 'notifications' | 'directory';

interface OfflineQueueItem {
  queueId: string;
  kind: 'feed' | 'reply' | 'group_message';
  payload: Record<string, any>;
  createdAt: string;
}

interface GlobalFriendsCommunityHubProps {
  lang: Language;
  currentUserId: string;
  currentUserName: string;
  currentUserProfileId?: string;
  currentUserAvatar?: string;
  currentUserCountry?: string;
  privacy: UserPrivacySettings;
  firebaseUser: FirebaseUser | null;
  socket: any;
  initialSection?: HubSection;
  onNavigateAppTab: (tab: string) => void;
  onStartPrivateMessage: (peerIdentifier: string) => void;
  onStartDirectCall?: (
    peerId: string,
    peerName?: string,
    callType?: 'video' | 'audio',
    peerProfileId?: string,
    peerAvatar?: string
  ) => void;
  onOpenReport: (
    targetType: 'user' | 'global_message' | 'reply' | 'group' | 'group_message',
    targetId: string
  ) => void;
  onRefreshPrivacyAndMessages: () => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
  directorySectionSlot?: React.ReactNode;
}

const COUNTRY_OPTIONS = [
  { value: 'all', label: 'All Countries', flag: '🌍' },
  { value: 'Bangladesh', label: 'Bangladesh', flag: '🇧🇩' },
  { value: 'Japan', label: 'Japan', flag: '🇯🇵' },
  { value: 'United States', label: 'United States', flag: '🇺🇸' },
  { value: 'United Kingdom', label: 'United Kingdom', flag: '🇬🇧' },
  { value: 'India', label: 'India', flag: '🇮🇳' },
  { value: 'Canada', label: 'Canada', flag: '🇨🇦' },
  { value: 'Australia', label: 'Australia', flag: '🇦🇺' },
  { value: 'Germany', label: 'Germany', flag: '🇩🇪' },
  { value: 'Brazil', label: 'Brazil', flag: '🇧🇷' },
];

const COMMUNITY_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'ja', label: '日本語' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية' },
];

const REACTION_EMOJIS = ['❤️', '👍', '😂', '🌍', '🔥'];

function getCountryFlag(country: string): string {
  const match = COUNTRY_OPTIONS.find(
    (c) => c.value.toLowerCase() === (country || '').toLowerCase()
  );
  return match?.flag || '🌐';
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const GlobalFriendsCommunityHub: React.FC<GlobalFriendsCommunityHubProps> = ({
  lang,
  currentUserId,
  currentUserName,
  currentUserProfileId,
  currentUserAvatar,
  currentUserCountry,
  firebaseUser,
  socket,
  initialSection = 'feed',
  onNavigateAppTab,
  onStartPrivateMessage,
  onStartDirectCall,
  onOpenReport,
  onRefreshPrivacyAndMessages,
  showToast,
  directorySectionSlot,
}) => {
  const [section, setSection] = useState<HubSection>(initialSection);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('oriolivecall_community_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [communityLang, setCommunityLang] = useState<string>(lang === 'bn' ? 'bn' : 'en');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Filters & search
  const [searchQuery, setSearchQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('all');

  // Global Feed state
  const [feedMessages, setFeedMessages] = useState<GlobalCommunityMessage[]>([]);
  const [repliesByParent, setRepliesByParent] = useState<Record<string, CommunityMessageReply[]>>({});
  const [feedCursor, setFeedCursor] = useState<string | null>(null);
  const [feedHasMore, setFeedHasMore] = useState(false);
  const [feedLoading, setFeedLoading] = useState(false);
  const [loadingOlderFeed, setLoadingOlderFeed] = useState(false);

  // Feed Composer state
  const [postText, setPostText] = useState('');
  const [postImageUrl, setPostImageUrl] = useState<string>('');
  const [uploadingImage, setUploadingImage] = useState(false);

  // Reply state (top-level comments + nested replies to comments)
  const [openReplyForId, setOpenReplyForId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [activeReplyToCommentId, setActiveReplyToCommentId] = useState<string | null>(null);
  const [nestedReplyDrafts, setNestedReplyDrafts] = useState<Record<string, string>>({});
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);

  // Translations cache & Emoji picker
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});
  const [openPickerForId, setOpenPickerForId] = useState<string | null>(null);

  // Groups state
  const [groups, setGroups] = useState<GlobalCommunityGroup[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupMessages, setGroupMessages] = useState<GlobalGroupMessage[]>([]);
  const [groupRepliesByParent, setGroupRepliesByParent] = useState<Record<string, CommunityMessageReply[]>>({});
  const [groupCursor, setGroupCursor] = useState<string | null>(null);
  const [groupHasMore, setGroupHasMore] = useState(false);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupComposerText, setGroupComposerText] = useState('');
  const [groupComposerImage, setGroupComposerImage] = useState('');
  const [groupReplyTarget, setGroupReplyTarget] = useState<GlobalGroupMessage | null>(null);
  const [groupMembers, setGroupMembers] = useState<GlobalGroupMember[]>([]);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [joinInviteCode, setJoinInviteCode] = useState('');

  // Create Group Form state
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupCountry, setNewGroupCountry] = useState(currentUserCountry || 'International');
  const [newGroupVisibility, setNewGroupVisibility] = useState<'public' | 'private'>('public');

  // Notifications & Online users & Metrics
  const [notifications, setNotifications] = useState<CommunityNotificationItem[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [onlineDirectory, setOnlineDirectory] = useState<GlobalFriendProfile[]>([]);
  const [showMetricsModal, setShowMetricsModal] = useState(false);
  const [metricsSnapshot, setMetricsSnapshot] = useState<CommunityMetricsSnapshot | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Offline Queue persistence
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>(() => {
    try {
      const raw = localStorage.getItem('oriolivecall_offline_queue');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const resolvedProfileId = currentUserProfileId || 'ORI-100001';
  const resolvedUsername = `@${(currentUserName || 'member').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'member'}_${resolvedProfileId.slice(-4)}`;
  const activeGroup = groups.find((g) => g.id === activeGroupId) || null;
  const isActiveGroupOwner = Boolean(
    activeGroup &&
      (activeGroup.createdByUid === currentUserId ||
        activeGroup.createdByProfileId === resolvedProfileId)
  );
  const isActiveGroupAdmin = Boolean(
    activeGroup &&
      (activeGroup.myRole === 'admin' ||
        groupMembers.some(
          (m) =>
            (m.uid === currentUserId || m.profileId === resolvedProfileId) &&
            m.role === 'admin'
        ))
  );
  const canDeleteGroupPost = isActiveGroupOwner || isActiveGroupAdmin;

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    localStorage.setItem('oriolivecall_community_theme', theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('oriolivecall_offline_queue', JSON.stringify(offlineQueue));
    } catch {}
  }, [offlineQueue]);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      showToast('Back online — syncing queued community messages.', 'success');
    };
    const onOffline = () => {
      setIsOnline(false);
      showToast('Offline mode active. Outgoing messages will queue and retry.', 'info');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [showToast]);

  // Fetch global feed
  const loadFeed = useCallback(
    async (cursor?: string | null, append = false) => {
      if (append) setLoadingOlderFeed(true);
      else setFeedLoading(true);
      try {
        const params = new URLSearchParams({
          viewerId: currentUserId,
          country: countryFilter,
          q: searchQuery.trim(),
          limit: '15',
        });
        if (cursor) params.set('cursor', cursor);
        const res = await fetch(`/api/community/feed?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          const incoming: GlobalCommunityMessage[] = (data.items || []).map((m: GlobalCommunityMessage) => ({
            ...m,
            deliveryState: 'sent' as const,
          }));
          if (append) {
            setFeedMessages((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              const merged = [...prev];
              for (const item of incoming) {
                if (!seen.has(item.id)) merged.push(item);
              }
              return merged;
            });
            setRepliesByParent((prev) => ({ ...prev, ...(data.repliesByParent || {}) }));
          } else {
            setFeedMessages((prev) => {
              const failedOrPending = prev.filter(
                (m) => m.deliveryState === 'failed' || m.deliveryState === 'sending'
              );
              const incomingIds = new Set(incoming.map((x) => x.id));
              const keepFailed = failedOrPending.filter((x) => !incomingIds.has(x.id));
              return [...keepFailed, ...incoming];
            });
            setRepliesByParent(data.repliesByParent || {});
          }
          setFeedCursor(data.nextCursor || null);
          setFeedHasMore(Boolean(data.hasMore));
        }
      } catch {
        if (!append) {
          showToast('Could not refresh community feed right now.', 'error');
        }
      } finally {
        setFeedLoading(false);
        setLoadingOlderFeed(false);
      }
    },
    [currentUserId, countryFilter, searchQuery, showToast]
  );

  // Load groups
  const loadGroups = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        viewerId: currentUserId,
        q: searchQuery.trim(),
        country: countryFilter,
      });
      const res = await fetch(`/api/community/groups?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setGroups(data.groups || []);
      }
    } catch {}
  }, [currentUserId, searchQuery, countryFilter]);

  // Load notifications
  const loadNotifications = useCallback(async () => {
    if (!currentUserId || currentUserId === 'guest-user') return;
    try {
      const res = await fetch(`/api/community/notifications/${encodeURIComponent(currentUserId)}`);
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        setUnreadNotifCount(data.unreadCount || 0);
      }
    } catch {}
  }, [currentUserId]);

  // Load online discovery users
  const loadOnlineDirectory = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        viewerId: currentUserId,
        q: searchQuery.trim(),
        country: countryFilter,
      });
      const res = await fetch(`/api/friends/directory?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setOnlineDirectory(data);
      }
    } catch {}
  }, [currentUserId, searchQuery, countryFilter]);

  // Load active group messages & members
  const loadGroupChat = useCallback(
    async (groupId: string, cursor?: string | null, append = false) => {
      if (!groupId) return;
      setGroupLoading(true);
      try {
        const params = new URLSearchParams({ viewerId: currentUserId, limit: '25' });
        if (cursor) params.set('cursor', cursor);
        const [msgRes, memRes] = await Promise.all([
          fetch(`/api/community/groups/${encodeURIComponent(groupId)}/messages?${params.toString()}`),
          fetch(`/api/community/groups/${encodeURIComponent(groupId)}/members?viewerId=${encodeURIComponent(currentUserId)}`),
        ]);
        if (msgRes.ok) {
          const data = await msgRes.json();
          const items: GlobalGroupMessage[] = (data.items || []).map((m: GlobalGroupMessage) => ({
            ...m,
            deliveryState: 'sent' as const,
          }));
          if (append) {
            setGroupMessages((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              return [...prev, ...items.filter((x) => !seen.has(x.id))];
            });
            setGroupRepliesByParent((prev) => ({ ...prev, ...(data.repliesByParent || {}) }));
          } else {
            setGroupMessages(items);
            setGroupRepliesByParent(data.repliesByParent || {});
          }
          setGroupCursor(data.nextCursor || null);
          setGroupHasMore(Boolean(data.hasMore));
          // Clear unread counter locally after read
          setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, unreadCount: 0 } : g)));
        }
        if (memRes.ok) {
          const mData = await memRes.json();
          setGroupMembers(mData.members || []);
        }
      } catch {} finally {
        setGroupLoading(false);
      }
    },
    [currentUserId]
  );

  // Initial + filter loads
  useEffect(() => {
    loadFeed(null, false);
    loadGroups();
    loadNotifications();
    loadOnlineDirectory();
  }, [loadFeed, loadGroups, loadNotifications, loadOnlineDirectory]);

  // Bounded Firestore listener (cleans up on unmount)
  useEffect(() => {
    if (!isRealFirebaseSession(firebaseUser)) return;
    const unsub = subscribeGlobalMessagesFromFirestore(15, (fsDocs) => {
      if (fsDocs.length > 0 && countryFilter === 'all' && !searchQuery.trim()) {
        // Merge any Firestore-only docs without dropping local state
        setFeedMessages((prev) => {
          const byId = new Map(prev.map((m) => [m.id, m]));
          let changed = false;
          for (const d of fsDocs) {
            if (d.deleted) continue;
            if (!byId.has(d.id)) {
              byId.set(d.id, {
                id: d.id,
                clientMsgId: d.clientMsgId || d.id,
                authorUid: d.authorUid || '',
                authorProfileId: d.authorProfileId || 'ORI-100001',
                authorName: d.authorName || 'Member',
                authorUsername: d.authorUsername || '@member',
                authorAvatar: d.authorAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
                authorCountry: d.authorCountry || 'Global',
                text: d.text || '',
                imageUrl: d.imageUrl,
                language: d.language || 'en',
                likesCount: d.likesCount || 0,
                likedBy: [],
                reactions: {},
                replyCount: d.replyCount || 0,
                createdAt:
                  typeof d.createdAt?.toDate === 'function'
                    ? d.createdAt.toDate().toISOString()
                    : new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                deliveryState: 'sent',
              });
              changed = true;
            }
          }
          if (!changed) return prev;
          return Array.from(byId.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        });
      }
    });
    return () => unsub();
  }, [firebaseUser, countryFilter, searchQuery]);

  // Socket rooms & real-time community listeners (cleanly unsubscribed on change/unmount)
  useEffect(() => {
    if (!socket) return;

    const handleNewGlobalMsg = (msg: GlobalCommunityMessage) => {
      if (countryFilter !== 'all' && msg.authorCountry.toLowerCase() !== countryFilter.toLowerCase()) {
        return;
      }
      setFeedMessages((prev) => {
        const exists = prev.some((m) => m.id === msg.id || m.clientMsgId === msg.clientMsgId);
        if (exists) {
          return prev.map((m) =>
            m.id === msg.id || m.clientMsgId === msg.clientMsgId ? { ...msg, deliveryState: 'sent' } : m
          );
        }
        if (msg.authorUid !== currentUserId) {
          playMessageReceivedSound();
        }
        return [{ ...msg, deliveryState: 'sent' }, ...prev];
      });
    };

    const handleFeedDeleted = ({ messageId }: { messageId: string }) => {
      setFeedMessages((prev) => prev.filter((m) => m.id !== messageId));
    };

    const handleReactionUpdated = (payload: {
      messageId: string;
      targetType: string;
      likesCount: number;
      likedBy: string[];
      reactions: Record<string, string[]>;
    }) => {
      if (payload.targetType === 'group_message') {
        setGroupMessages((prev) =>
          prev.map((m) =>
            m.id === payload.messageId
              ? { ...m, likesCount: payload.likesCount, likedBy: payload.likedBy, reactions: payload.reactions }
              : m
          )
        );
      } else if (payload.targetType === 'reply') {
        const applyReplyUpdate = (prev: Record<string, CommunityMessageReply[]>) => {
          let changed = false;
          const next: Record<string, CommunityMessageReply[]> = { ...prev };
          for (const key of Object.keys(next)) {
            const list = next[key];
            if (list.some((r) => r.id === payload.messageId)) {
              changed = true;
              next[key] = list.map((r) =>
                r.id === payload.messageId
                  ? { ...r, likesCount: payload.likesCount, likedBy: payload.likedBy, reactions: payload.reactions }
                  : r
              );
            }
          }
          return changed ? next : prev;
        };
        setRepliesByParent(applyReplyUpdate);
        setGroupRepliesByParent(applyReplyUpdate);
      } else {
        setFeedMessages((prev) =>
          prev.map((m) =>
            m.id === payload.messageId
              ? { ...m, likesCount: payload.likesCount, likedBy: payload.likedBy, reactions: payload.reactions }
              : m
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
      if (reply.parentType === 'group') {
        setGroupRepliesByParent((prev) => {
          const cur = prev[reply.parentMessageId] || [];
          if (cur.some((r) => r.id === reply.id || r.clientMsgId === reply.clientMsgId)) return prev;
          return { ...prev, [reply.parentMessageId]: [...cur, { ...reply, deliveryState: 'sent' }] };
        });
        setGroupMessages((prev) =>
          prev.map((m) => (m.id === reply.parentMessageId ? { ...m, replyCount: parentReplyCount } : m))
        );
      } else {
        setRepliesByParent((prev) => {
          const cur = prev[reply.parentMessageId] || [];
          if (cur.some((r) => r.id === reply.id || r.clientMsgId === reply.clientMsgId)) return prev;
          return { ...prev, [reply.parentMessageId]: [...cur, { ...reply, deliveryState: 'sent' }] };
        });
        setFeedMessages((prev) =>
          prev.map((m) => (m.id === reply.parentMessageId ? { ...m, replyCount: parentReplyCount } : m))
        );
      }
    };

    const handleGroupCreated = (group: GlobalCommunityGroup) => {
      setGroups((prev) => (prev.some((g) => g.id === group.id) ? prev : [group, ...prev]));
    };

    const handleGroupMsg = (msg: GlobalGroupMessage) => {
      if (msg.groupId === activeGroupId) {
        setGroupMessages((prev) => {
          const exists = prev.some((m) => m.id === msg.id || m.clientMsgId === msg.clientMsgId);
          if (exists) {
            return prev.map((m) =>
              m.id === msg.id || m.clientMsgId === msg.clientMsgId ? { ...msg, deliveryState: 'sent' } : m
            );
          }
          if (msg.authorUid !== currentUserId) {
            playMessageReceivedSound();
          }
          return [{ ...msg, deliveryState: 'sent' }, ...prev];
        });
      } else {
        setGroups((prev) =>
          prev.map((g) =>
            g.id === msg.groupId && g.isMember ? { ...g, unreadCount: (g.unreadCount || 0) + 1 } : g
          )
        );
      }
    };

    const handleNotif = (notif: CommunityNotificationItem) => {
      setNotifications((prev) => [notif, ...prev.filter((n) => n.id !== notif.id)]);
      setUnreadNotifCount((c) => c + 1);
      playNotificationSound();
    };

    const handleGroupMsgDeleted = ({ groupId, messageId }: { groupId: string; messageId: string }) => {
      if (groupId === activeGroupId) {
        setGroupMessages((prev) => prev.filter((m) => m.id !== messageId));
      }
    };

    socket.on('global-feed-message', handleNewGlobalMsg);
    socket.on('global-feed-deleted', handleFeedDeleted);
    socket.on('community-reaction-updated', handleReactionUpdated);
    socket.on('community-reply-added', handleReplyAdded);
    socket.on('community-group-created', handleGroupCreated);
    socket.on('group-message-received', handleGroupMsg);
    socket.on('group-message-deleted', handleGroupMsgDeleted);
    socket.on('community-notification', handleNotif);

    return () => {
      socket.off('global-feed-message', handleNewGlobalMsg);
      socket.off('global-feed-deleted', handleFeedDeleted);
      socket.off('community-reaction-updated', handleReactionUpdated);
      socket.off('community-reply-added', handleReplyAdded);
      socket.off('community-group-created', handleGroupCreated);
      socket.off('group-message-received', handleGroupMsg);
      socket.off('group-message-deleted', handleGroupMsgDeleted);
      socket.off('community-notification', handleNotif);
    };
  }, [socket, activeGroupId, countryFilter, currentUserId]);

  useEffect(() => {
    if (!activeGroupId) return;
    loadGroupChat(activeGroupId, null, false);
    if (!socket) return;
    socket.emit('join-community-group', { groupId: activeGroupId });
    return () => {
      socket.emit('leave-community-group', { groupId: activeGroupId });
    };
  }, [socket, activeGroupId, loadGroupChat]);

  // Image compression + upload helper
  const handleSelectCompressedImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'feed' | 'group'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const { file: compressedFile, originalBytes, compressedBytes } = await compressImageFile(file, {
        maxWidth: 960,
        maxHeight: 960,
        quality: 0.78,
      });
      const formData = new FormData();
      formData.append('mediaFile', compressedFile);
      const res = await fetch('/api/messages/upload-media', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Image upload failed');
      }
      if (target === 'feed') setPostImageUrl(data.url);
      else setGroupComposerImage(data.url);
      const savedKb = Math.max(0, Math.round((originalBytes - compressedBytes) / 1024));
      showToast(
        savedKb > 0 ? `Image compressed (saved ${savedKb} KB) & attached.` : 'Image uploaded cleanly.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Could not process image upload.', 'error');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  // Publish or Retry Global Feed Post
  const sendGlobalMessage = useCallback(
    async (payload: { clientMsgId: string; text: string; imageUrl?: string; language: string }) => {
      if (!currentUserId || currentUserId === 'guest-user') {
        showToast('Please sign in first to post in Global Friends.', 'error');
        return;
      }

      const optimistic: GlobalCommunityMessage = {
        id: payload.clientMsgId,
        clientMsgId: payload.clientMsgId,
        authorUid: currentUserId,
        authorProfileId: resolvedProfileId,
        authorName: currentUserName,
        authorUsername: resolvedUsername,
        authorAvatar: currentUserAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
        authorCountry: currentUserCountry || 'Bangladesh',
        text: payload.text,
        imageUrl: payload.imageUrl,
        language: payload.language,
        likesCount: 0,
        likedBy: [],
        reactions: {},
        replyCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deliveryState: 'sending',
      };

      setFeedMessages((prev) => {
        const exists = prev.some((m) => m.clientMsgId === payload.clientMsgId);
        return exists
          ? prev.map((m) => (m.clientMsgId === payload.clientMsgId ? { ...m, deliveryState: 'sending' } : m))
          : [optimistic, ...prev];
      });

      if (!navigator.onLine) {
        setFeedMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === payload.clientMsgId
              ? { ...m, deliveryState: 'failed', errorReason: 'Offline — queued for retry' }
              : m
          )
        );
        setOfflineQueue((q) =>
          q.some((x) => x.queueId === payload.clientMsgId)
            ? q
            : [...q, { queueId: payload.clientMsgId, kind: 'feed', payload, createdAt: new Date().toISOString() }]
        );
        return;
      }

      try {
        const res = await fetch('/api/community/feed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            authorUid: currentUserId,
            authorProfileId: resolvedProfileId,
            authorName: currentUserName,
            authorUsername: resolvedUsername,
            authorAvatar: currentUserAvatar,
            authorCountry: currentUserCountry || 'Bangladesh',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to publish');
        }
        const saved: GlobalCommunityMessage = { ...data.message, deliveryState: 'sent' };
        setFeedMessages((prev) =>
          prev.map((m) => (m.clientMsgId === payload.clientMsgId ? saved : m))
        );
        setOfflineQueue((q) => q.filter((x) => x.queueId !== payload.clientMsgId));
        if (firebaseUser) {
          publishGlobalMessageToFirestore(firebaseUser, saved).catch(() => {});
        }
        playMessageSentSound();
      } catch (err: any) {
        setFeedMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === payload.clientMsgId
              ? { ...m, deliveryState: 'failed', errorReason: err?.message || 'Send failed' }
              : m
          )
        );
        setOfflineQueue((q) =>
          q.some((x) => x.queueId === payload.clientMsgId)
            ? q
            : [...q, { queueId: payload.clientMsgId, kind: 'feed', payload, createdAt: new Date().toISOString() }]
        );
      }
    },
    [currentUserId, resolvedProfileId, currentUserName, resolvedUsername, currentUserAvatar, currentUserCountry, firebaseUser, showToast]
  );

  // Send or Retry Reply
  const sendReply = useCallback(
    async (payload: {
      clientMsgId: string;
      parentType: 'global' | 'group';
      parentMessageId: string;
      parentReplyId?: string;
      replyToReplyAuthor?: string;
      groupId?: string;
      text: string;
      language: string;
    }) => {
      if (!currentUserId || currentUserId === 'guest-user') {
        showToast('Please sign in to reply.', 'error');
        return;
      }
      const optimistic: CommunityMessageReply = {
        id: payload.clientMsgId,
        clientMsgId: payload.clientMsgId,
        parentType: payload.parentType,
        parentMessageId: payload.parentMessageId,
        parentReplyId: payload.parentReplyId,
        replyToReplyAuthor: payload.replyToReplyAuthor,
        groupId: payload.groupId,
        authorUid: currentUserId,
        authorProfileId: resolvedProfileId,
        authorName: currentUserName,
        authorUsername: resolvedUsername,
        authorAvatar: currentUserAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
        authorCountry: currentUserCountry || 'Bangladesh',
        text: payload.text,
        language: payload.language,
        likesCount: 0,
        likedBy: [],
        reactions: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deliveryState: 'sending',
      };

      const setMap = payload.parentType === 'group' ? setGroupRepliesByParent : setRepliesByParent;
      setMap((prev) => {
        const list = prev[payload.parentMessageId] || [];
        const exists = list.some((r) => r.clientMsgId === payload.clientMsgId);
        return {
          ...prev,
          [payload.parentMessageId]: exists
            ? list.map((r) => (r.clientMsgId === payload.clientMsgId ? { ...r, deliveryState: 'sending' } : r))
            : [...list, optimistic],
        };
      });

      try {
        const res = await fetch('/api/community/replies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            authorUid: currentUserId,
            authorProfileId: resolvedProfileId,
            authorName: currentUserName,
            authorUsername: resolvedUsername,
            authorAvatar: currentUserAvatar,
            authorCountry: currentUserCountry || 'Bangladesh',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to send reply');
        const saved: CommunityMessageReply = { ...data.reply, deliveryState: 'sent' };
        setMap((prev) => ({
          ...prev,
          [payload.parentMessageId]: (prev[payload.parentMessageId] || []).map((r) =>
            r.clientMsgId === payload.clientMsgId ? saved : r
          ),
        }));
        setOfflineQueue((q) => q.filter((x) => x.queueId !== payload.clientMsgId));
        if (firebaseUser) {
          publishMessageReplyToFirestore(firebaseUser, saved).catch(() => {});
        }
      } catch (err: any) {
        setMap((prev) => ({
          ...prev,
          [payload.parentMessageId]: (prev[payload.parentMessageId] || []).map((r) =>
            r.clientMsgId === payload.clientMsgId
              ? { ...r, deliveryState: 'failed', errorReason: err?.message || 'Retry failed' }
              : r
          ),
        }));
        setOfflineQueue((q) =>
          q.some((x) => x.queueId === payload.clientMsgId)
            ? q
            : [...q, { queueId: payload.clientMsgId, kind: 'reply', payload, createdAt: new Date().toISOString() }]
        );
      }
    },
    [currentUserId, resolvedProfileId, currentUserName, resolvedUsername, currentUserAvatar, currentUserCountry, firebaseUser, showToast]
  );

  // Send or Retry Group Message
  const sendGroupMessage = useCallback(
    async (payload: {
      clientMsgId: string;
      groupId: string;
      text: string;
      imageUrl?: string;
      language: string;
      replyToMessageId?: string;
      replyPreview?: string;
    }) => {
      if (!currentUserId || currentUserId === 'guest-user') {
        showToast('Sign in required to chat in groups.', 'error');
        return;
      }

      const optimistic: GlobalGroupMessage = {
        id: payload.clientMsgId,
        clientMsgId: payload.clientMsgId,
        groupId: payload.groupId,
        authorUid: currentUserId,
        authorProfileId: resolvedProfileId,
        authorName: currentUserName,
        authorUsername: resolvedUsername,
        authorAvatar: currentUserAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
        authorCountry: currentUserCountry || 'Bangladesh',
        text: payload.text,
        imageUrl: payload.imageUrl,
        language: payload.language,
        replyToMessageId: payload.replyToMessageId,
        replyPreview: payload.replyPreview,
        likesCount: 0,
        likedBy: [],
        reactions: {},
        replyCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deliveryState: 'sending',
      };

      setGroupMessages((prev) => {
        const exists = prev.some((m) => m.clientMsgId === payload.clientMsgId);
        return exists
          ? prev.map((m) => (m.clientMsgId === payload.clientMsgId ? { ...m, deliveryState: 'sending' } : m))
          : [optimistic, ...prev];
      });

      try {
        const res = await fetch(`/api/community/groups/${encodeURIComponent(payload.groupId)}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            authorUid: currentUserId,
            authorProfileId: resolvedProfileId,
            authorName: currentUserName,
            authorUsername: resolvedUsername,
            authorAvatar: currentUserAvatar,
            authorCountry: currentUserCountry || 'Bangladesh',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Group send failed');
        const saved: GlobalGroupMessage = { ...data.message, deliveryState: 'sent' };
        setGroupMessages((prev) =>
          prev.map((m) => (m.clientMsgId === payload.clientMsgId ? saved : m))
        );
        setOfflineQueue((q) => q.filter((x) => x.queueId !== payload.clientMsgId));
        if (firebaseUser) {
          publishGroupMessageToFirestore(firebaseUser, saved).catch(() => {});
        }
        playMessageSentSound();
      } catch (err: any) {
        setGroupMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === payload.clientMsgId
              ? { ...m, deliveryState: 'failed', errorReason: err?.message || 'Failed to send' }
              : m
          )
        );
        setOfflineQueue((q) =>
          q.some((x) => x.queueId === payload.clientMsgId)
            ? q
            : [...q, { queueId: payload.clientMsgId, kind: 'group_message', payload, createdAt: new Date().toISOString() }]
        );
      }
    },
    [currentUserId, resolvedProfileId, currentUserName, resolvedUsername, currentUserAvatar, currentUserCountry, firebaseUser, showToast]
  );

  // Auto-flush offline queue on reconnect
  useEffect(() => {
    if (!isOnline || offlineQueue.length === 0) return;
    const items = [...offlineQueue];
    items.forEach((item) => {
      if (item.kind === 'feed') sendGlobalMessage(item.payload as any);
      else if (item.kind === 'reply') sendReply(item.payload as any);
      else if (item.kind === 'group_message') sendGroupMessage(item.payload as any);
    });
  }, [isOnline, offlineQueue.length]);

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postText.trim() && !postImageUrl) return;
    const clientMsgId = `GM-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const text = postText.trim();
    const img = postImageUrl || undefined;
    setPostText('');
    setPostImageUrl('');
    await sendGlobalMessage({ clientMsgId, text, imageUrl: img, language: communityLang });
  };

  const handleSendInlineReply = async (
    parentType: 'global' | 'group',
    parentMessageId: string,
    groupId?: string
  ) => {
    const key = `${parentType}:${parentMessageId}`;
    const text = (replyDrafts[key] || '').trim();
    if (!text) return;
    setReplyDrafts((d) => ({ ...d, [key]: '' }));
    setOpenReplyForId(null);
    await sendReply({
      clientMsgId: `REP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      parentType,
      parentMessageId,
      groupId,
      text,
      language: communityLang,
    });
  };

  const handlePublishGroupMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroupId || (!groupComposerText.trim() && !groupComposerImage)) return;
    const clientMsgId = `GMSG-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const text = groupComposerText.trim();
    const img = groupComposerImage || undefined;
    const replyTarget = groupReplyTarget;
    setGroupComposerText('');
    setGroupComposerImage('');
    setGroupReplyTarget(null);
    await sendGroupMessage({
      clientMsgId,
      groupId: activeGroupId,
      text,
      imageUrl: img,
      language: communityLang,
      replyToMessageId: replyTarget?.id,
      replyPreview: replyTarget ? `${replyTarget.authorName}: ${replyTarget.text.slice(0, 90)}` : undefined,
    });
  };

  const handleSendNestedReply = async (
    parentType: 'global' | 'group',
    parentMessageId: string,
    targetRootReplyId: string,
    replyToReplyAuthor: string,
    draftKey: string,
    groupId?: string
  ) => {
    const text = (nestedReplyDrafts[draftKey] || '').trim();
    if (!text) return;
    setNestedReplyDrafts((d) => ({ ...d, [draftKey]: '' }));
    setActiveReplyToCommentId(null);
    await sendReply({
      clientMsgId: `REP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      parentType,
      parentMessageId,
      parentReplyId: targetRootReplyId,
      replyToReplyAuthor,
      groupId,
      text,
      language: communityLang,
    });
  };

  const handleDeleteGroupPost = async (groupId: string, messageId: string) => {
    setConfirmDeletePostId(null);
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}?userId=${encodeURIComponent(currentUserId)}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: currentUserId }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Only the group owner or admin can delete posts.', 'error');
        return;
      }
      setGroupMessages((prev) => prev.filter((m) => m.id !== messageId));
      if (firebaseUser) {
        deleteGroupMessageInFirestore(firebaseUser, messageId).catch(() => {});
      }
      showToast('Post deleted by group admin/owner.', 'success');
    } catch {
      showToast('Could not delete post. Please try again.', 'error');
    }
  };

  const toggleItemReactionOptimistic = <
    T extends { id: string; likesCount: number; likedBy: string[]; reactions: Record<string, string[]> }
  >(
    item: T,
    emoji: string
  ): T => {
    if (!currentUserId || currentUserId === 'guest-user') return item;
    const likedBy = Array.isArray(item.likedBy) ? [...item.likedBy] : [];
    const reactions: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(item.reactions || {})) {
      reactions[k] = Array.isArray(v) ? [...v] : [];
    }
    if (emoji === 'LIKE') {
      const idx = likedBy.indexOf(currentUserId);
      if (idx >= 0) likedBy.splice(idx, 1);
      else likedBy.push(currentUserId);
    } else {
      if (!reactions[emoji]) reactions[emoji] = [];
      const list = reactions[emoji];
      const idx = list.indexOf(currentUserId);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(currentUserId);
      if (list.length === 0) delete reactions[emoji];
    }
    const unique = new Set<string>(likedBy);
    Object.values(reactions).forEach((arr) => arr.forEach((u) => unique.add(u)));
    return { ...item, likedBy, reactions, likesCount: unique.size };
  };

  const handleReact = async (
    messageId: string,
    emoji: string,
    targetType: 'global' | 'reply' | 'group_message'
  ) => {
    setOpenPickerForId(null);
    if (!currentUserId || currentUserId === 'guest-user') {
      showToast('Please sign in to like or react.', 'error');
      return;
    }

    // Optimistic instant visual update
    if (targetType === 'group_message') {
      setGroupMessages((prev) =>
        prev.map((m) => (m.id === messageId ? toggleItemReactionOptimistic(m, emoji) : m))
      );
    } else if (targetType === 'reply') {
      const updateMap = (prev: Record<string, CommunityMessageReply[]>) => {
        let changed = false;
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          if (next[key].some((r) => r.id === messageId)) {
            changed = true;
            next[key] = next[key].map((r) =>
              r.id === messageId ? toggleItemReactionOptimistic(r, emoji) : r
            );
          }
        }
        return changed ? next : prev;
      };
      setRepliesByParent(updateMap);
      setGroupRepliesByParent(updateMap);
    } else {
      setFeedMessages((prev) =>
        prev.map((m) => (m.id === messageId ? toggleItemReactionOptimistic(m, emoji) : m))
      );
    }

    try {
      const res = await fetch(`/api/community/feed/${encodeURIComponent(messageId)}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUserId,
          userName: currentUserName,
          userProfileId: resolvedProfileId,
          emoji,
          targetType,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not apply reaction', 'error');
        if (targetType === 'group_message' && activeGroupId) {
          loadGroupChat(activeGroupId, null, false);
        }
        return;
      }
      // Sync authoritative server state immediately even if socket event lags
      if (targetType === 'group_message') {
        setGroupMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? { ...m, likesCount: d.likesCount, likedBy: d.likedBy, reactions: d.reactions }
              : m
          )
        );
      } else if (targetType === 'reply') {
        const applyServer = (prev: Record<string, CommunityMessageReply[]>) => {
          let changed = false;
          const next = { ...prev };
          for (const key of Object.keys(next)) {
            if (next[key].some((r) => r.id === messageId)) {
              changed = true;
              next[key] = next[key].map((r) =>
                r.id === messageId
                  ? { ...r, likesCount: d.likesCount, likedBy: d.likedBy, reactions: d.reactions }
                  : r
              );
            }
          }
          return changed ? next : prev;
        };
        setRepliesByParent(applyServer);
        setGroupRepliesByParent(applyServer);
      } else {
        setFeedMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? { ...m, likesCount: d.likesCount, likedBy: d.likedBy, reactions: d.reactions }
              : m
          )
        );
      }
    } catch {}
  };

  const handleTranslate = async (id: string, text: string) => {
    if (translations[id]) {
      setTranslations((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      return;
    }
    setTranslatingIds((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await fetch('/api/community/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLanguage: communityLang }),
      });
      if (res.ok) {
        const data = await res.json();
        setTranslations((prev) => ({ ...prev, [id]: data.translatedText }));
      }
    } catch {
      showToast('Translation unavailable offline.', 'error');
    } finally {
      setTranslatingIds((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleMuteUser = async (targetUid: string, targetName: string) => {
    try {
      const res = await fetch('/api/community/mute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUserId, targetId: targetUid, mute: true }),
      });
      if (res.ok) {
        showToast(`Muted ${targetName}. Messages from this user are hidden.`, 'info');
        loadFeed(null, false);
        if (activeGroupId) loadGroupChat(activeGroupId, null, false);
      }
    } catch {}
  };

  const handleBlockUser = async (targetUid: string, targetName: string) => {
    try {
      const res = await fetch('/api/privacy/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUserId,
          targetId: targetUid,
          block: true,
          reason: 'Blocked in Global Friends Community',
        }),
      });
      if (res.ok) {
        if (firebaseUser) syncBlockedUserToFirestore(firebaseUser, targetUid, true).catch(() => {});
        showToast(`Blocked ${targetName}.`, 'info');
        loadFeed(null, false);
        loadOnlineDirectory();
        onRefreshPrivacyAndMessages();
      }
    } catch {}
  };

  // Community messages are permanently saved and cannot be deleted by users.

  const handleCopyProfileId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      showToast(`Copied Permanent ID: ${id}`, 'success');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast(`ID: ${id}`, 'info');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      const res = await fetch('/api/community/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newGroupName.trim(),
          description: newGroupDesc.trim(),
          country: newGroupCountry,
          language: communityLang,
          visibility: newGroupVisibility,
          createdByUid: currentUserId,
          createdByProfileId: resolvedProfileId,
          creatorName: currentUserName,
          creatorAvatar: currentUserAvatar,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to create group', 'error');
        return;
      }
      if (firebaseUser && data.group) {
        createGlobalGroupInFirestore(firebaseUser, {
          ...data.group,
          creatorName: currentUserName,
          creatorAvatar: currentUserAvatar,
        }).catch(() => {});
      }
      setShowCreateGroupModal(false);
      setNewGroupName('');
      setNewGroupDesc('');
      await loadGroups();
      setActiveGroupId(data.group.id);
      setSection('groups');
      showToast(`Created ${data.group.visibility} group "${data.group.name}"!`, 'success');
    } catch {
      showToast('Network error creating group.', 'error');
    }
  };

  const handleJoinGroup = async (groupId: string, inviteCode?: string) => {
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(groupId)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: currentUserId,
          profileId: resolvedProfileId,
          name: currentUserName,
          avatar: currentUserAvatar,
          country: currentUserCountry || 'Bangladesh',
          inviteCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Unable to join group.', 'error');
        return;
      }
      setJoinInviteCode('');
      await loadGroups();
      setActiveGroupId(groupId);
      setSection('groups');
      showToast('Joined group chat!', 'success');
    } catch {}
  };

  const handleLeaveGroup = async (groupId: string) => {
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(groupId)}/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: currentUserId }),
      });
      if (res.ok) {
        await loadGroups();
        setActiveGroupId(null);
        showToast('Left group.', 'info');
      }
    } catch {}
  };

  const handleManageMember = async (
    targetIdentifier: string,
    action: 'invite' | 'mute' | 'unmute' | 'promote' | 'demote' | 'remove'
  ) => {
    if (!activeGroupId) return;
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroupId)}/members/manage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actorUid: currentUserId, targetIdentifier, action }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Member action denied.', 'error');
        return;
      }
      setGroupMembers(data.members || []);
      if (action === 'invite') setInviteIdentifier('');
      loadGroups();
      showToast(`Member action "${action}" completed.`, 'success');
    } catch {}
  };

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    try {
      await fetch('/api/community/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUserId, notificationId }),
      });
      setNotifications((prev) =>
        prev.map((n) => (!notificationId || n.id === notificationId ? { ...n, read: true } : n))
      );
      if (!notificationId) setUnreadNotifCount(0);
      else setUnreadNotifCount((c) => Math.max(0, c - 1));
    } catch {}
  };

  const openMetricsDrawer = async () => {
    setShowMetricsModal(true);
    try {
      const res = await fetch('/api/community/metrics');
      if (res.ok) setMetricsSnapshot(await res.json());
    } catch {}
  };

  const totalUnreadGroupCount = groups.reduce((acc, g) => acc + (g.unreadCount || 0), 0);

  const renderRepliesThread = (
    parentType: 'global' | 'group',
    parentMessageId: string,
    replies: CommunityMessageReply[],
    groupId?: string
  ) => {
    const replyKey = `${parentType}:${parentMessageId}`;
    const isReplyingHere = openReplyForId === replyKey;
    if (replies.length === 0 && !isReplyingHere) return null;

    // Group replies into top-level comments and nested replies under each comment
    const topLevelReplies = replies.filter((r) => !r.parentReplyId);
    const childRepliesByParent: Record<string, CommunityMessageReply[]> = {};
    for (const r of replies) {
      if (r.parentReplyId) {
        if (!childRepliesByParent[r.parentReplyId]) childRepliesByParent[r.parentReplyId] = [];
        childRepliesByParent[r.parentReplyId].push(r);
      }
    }
    // Safety net: if a child's parent reply isn't found in topLevelReplies, show it top-level so nothing hides
    const topIds = new Set(topLevelReplies.map((r) => r.id));
    const displayTopLevel = replies.filter((r) => !r.parentReplyId || !topIds.has(r.parentReplyId));

    const renderSingleComment = (
      rep: CommunityMessageReply,
      rootCommentId: string,
      isNested: boolean
    ) => {
      const isLikedByMe =
        Boolean(rep.likedBy?.includes(currentUserId)) ||
        Object.values(rep.reactions || {}).some((arr) => arr?.includes(currentUserId));
      const nestedDraftKey = `${parentType}:${parentMessageId}:${rep.id}`;
      const isNestedComposerOpen = activeReplyToCommentId === nestedDraftKey;

      return (
        <div
          key={rep.id}
          className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
            isNested
              ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80'
              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/80'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src={rep.authorAvatar}
                alt={rep.authorName}
                loading="lazy"
                className={`${isNested ? 'w-5 h-5' : 'w-6 h-6'} rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700`}
              />
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-bold text-slate-900 dark:text-white truncate">{rep.authorName}</span>
                <button
                  type="button"
                  onClick={() => handleCopyProfileId(rep.authorProfileId)}
                  className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-700/50 text-[10px] font-mono tabular-nums text-indigo-700 dark:text-indigo-300"
                >
                  {rep.authorProfileId}
                </button>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {getCountryFlag(rep.authorCountry)} {rep.authorCountry} · {formatMessageTime(rep.createdAt)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {rep.deliveryState === 'sending' && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">Sending…</span>
              )}
              {rep.deliveryState === 'failed' && (
                <button
                  type="button"
                  onClick={() =>
                    sendReply({
                      clientMsgId: rep.clientMsgId,
                      parentType: rep.parentType,
                      parentMessageId: rep.parentMessageId,
                      parentReplyId: rep.parentReplyId,
                      replyToReplyAuthor: rep.replyToReplyAuthor,
                      groupId: rep.groupId,
                      text: rep.text,
                      language: rep.language,
                    })
                  }
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950 border border-rose-200 dark:border-rose-700 text-rose-600 dark:text-rose-300 text-[10px] font-semibold"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenReport('reply', rep.id)}
                className="p-1 text-slate-400 hover:text-amber-600"
                title="Report Reply"
              >
                <Flag className="w-3 h-3" />
              </button>
            </div>
          </div>

          <p className="text-slate-800 dark:text-slate-200 leading-relaxed break-words">
            {rep.replyToReplyAuthor && (
              <span className="mr-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                @{rep.replyToReplyAuthor}
              </span>
            )}
            {rep.text}
          </p>

          {translations[rep.id] && (
            <div className="p-2 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800 text-[11px] text-indigo-900 dark:text-indigo-200">
              {translations[rep.id]}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => handleReact(rep.id, 'LIKE', 'reply')}
              aria-pressed={isLikedByMe}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                isLikedByMe
                  ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-300 hover:text-rose-600'
              }`}
            >
              <Heart className={`w-3 h-3 ${isLikedByMe ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span>{isLikedByMe ? 'Liked' : 'Like'}</span>
              <span className="tabular-nums font-bold">{rep.likesCount || 0}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveReplyToCommentId(isNestedComposerOpen ? null : nestedDraftKey)
              }
              className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-indigo-600 font-semibold"
            >
              <Reply className="w-3 h-3" />
              <span>Reply</span>
            </button>
            <button
              type="button"
              onClick={() => handleTranslate(rep.id, rep.text)}
              className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-indigo-600 font-medium"
            >
              <Languages className="w-3 h-3" />
              <span>{translations[rep.id] ? 'Original' : 'Translate'}</span>
            </button>
          </div>

          {isNestedComposerOpen && (
            <div className="flex items-center gap-2 pt-1.5">
              <input
                type="text"
                autoFocus
                value={nestedReplyDrafts[nestedDraftKey] || ''}
                onChange={(e) =>
                  setNestedReplyDrafts((d) => ({ ...d, [nestedDraftKey]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendNestedReply(
                      parentType,
                      parentMessageId,
                      rootCommentId,
                      rep.authorName,
                      nestedDraftKey,
                      groupId
                    );
                  }
                }}
                placeholder={`Reply to ${rep.authorName}...`}
                className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 min-h-[36px]"
              />
              <button
                type="button"
                onClick={() =>
                  handleSendNestedReply(
                    parentType,
                    parentMessageId,
                    rootCommentId,
                    rep.authorName,
                    nestedDraftKey,
                    groupId
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold min-h-[36px] inline-flex items-center gap-1 shrink-0"
              >
                <Send className="w-3 h-3" />
                <span>Send</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveReplyToCommentId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
                title="Cancel reply"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      );
    };

    return (
      <div className="mt-3 pl-3.5 border-l-2 border-indigo-200 dark:border-indigo-900 space-y-2.5">
        {displayTopLevel.map((rep) => {
          const children = childRepliesByParent[rep.id] || [];
          return (
            <div key={rep.id} className="space-y-2">
              {renderSingleComment(rep, rep.id, false)}
              {children.length > 0 && (
                <div className="pl-4 sm:pl-6 border-l-2 border-slate-200 dark:border-slate-700 space-y-2">
                  {children.map((child) => renderSingleComment(child, rep.id, true))}
                </div>
              )}
            </div>
          );
        })}

        {isReplyingHere && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              autoFocus
              value={replyDrafts[replyKey] || ''}
              onChange={(e) => setReplyDrafts((d) => ({ ...d, [replyKey]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendInlineReply(parentType, parentMessageId, groupId);
                }
              }}
              placeholder={parentType === 'group' ? 'Write a comment on this post...' : 'Write a polite threaded reply...'}
              className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 min-h-[40px]"
            />
            <button
              type="button"
              onClick={() => handleSendInlineReply(parentType, parentMessageId, groupId)}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold min-h-[40px] flex items-center gap-1"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{parentType === 'group' ? 'Comment' : 'Reply'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`${theme === 'dark' ? 'dark' : ''} w-full flex-1`}>
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors pb-20 lg:pb-8">
        {/* Compact Sticky Community Sub-Header (uses exact live header height so nothing is ever covered) */}
        <div className="sticky top-[var(--orio-header-h,0px)] z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-2 min-h-[56px] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                  {lang === 'bn' ? 'গ্লোবাল ফ্রেন্ডস কমিউনিটি' : 'Global Friends Community'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                  Permanent ID: <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">{resolvedProfileId}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isOnline && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-xs font-semibold">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>Offline</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className="lg:hidden p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 min-w-[44px] min-h-[44px] flex items-center justify-center"
                title="Search & Country Discovery"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <select
                value={communityLang}
                onChange={(e) => setCommunityLang(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 min-h-[38px]"
                title="Translation & Post Language"
              >
                {COMMUNITY_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 min-w-[40px] min-h-[40px] flex items-center justify-center"
                title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Clean White Mode'}
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-400" />}
              </button>

              <button
                type="button"
                onClick={openMetricsDrawer}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400"
              >
                <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Health</span>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile expandable Search & Country Bar */}
        {mobileFiltersOpen && (
          <div className="lg:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search @username, ORI-ID, or country..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {COUNTRY_OPTIONS.slice(0, 6).map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setCountryFilter(c.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                    countryFilter === c.value
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {c.flag} {c.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 3-Column Desktop Layout */}
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT SIDEBAR (Desktop) */}
          <aside className="hidden lg:flex lg:col-span-3 flex-col gap-4 sticky top-[128px]">
            {/* Identity Card */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center gap-3">
                <img
                  src={currentUserAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'}
                  alt={currentUserName}
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1 truncate">
                    <span className="truncate">{currentUserName}</span>
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {getCountryFlag(currentUserCountry || 'Bangladesh')} {currentUserCountry || 'Bangladesh'}
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                    Permanent User ID
                  </div>
                  <div className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {resolvedProfileId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyProfileId(resolvedProfileId)}
                  className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-indigo-600"
                  title="Copy Permanent User ID"
                >
                  {copiedId === resolvedProfileId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Primary Navigation Menu */}
            <nav className="p-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
              {[
                { id: 'home-app', label: 'Home', icon: Home, onClick: () => onNavigateAppTab('home'), active: false },
                { id: 'feed', label: 'Global Friends Feed', icon: Globe, onClick: () => setSection('feed'), active: section === 'feed' },
                {
                  id: 'groups',
                  label: 'Groups',
                  icon: MessageSquare,
                  badge: totalUnreadGroupCount,
                  onClick: () => setSection('groups'),
                  active: section === 'groups',
                },
                {
                  id: 'directory',
                  label: 'People Directory',
                  icon: Users,
                  onClick: () => setSection('directory'),
                  active: section === 'directory',
                },
                {
                  id: 'messages-app',
                  label: 'Messages',
                  icon: Send,
                  onClick: () => onNavigateAppTab('messages'),
                  active: false,
                },
                {
                  id: 'notifications',
                  label: 'Notifications',
                  icon: Bell,
                  badge: unreadNotifCount,
                  onClick: () => setSection('notifications'),
                  active: section === 'notifications',
                },
                { id: 'profile-app', label: 'Profile', icon: UserIcon, onClick: () => onNavigateAppTab('profile'), active: false },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                      item.active
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                          item.active ? 'bg-white text-indigo-700' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* CENTER COMMUNITY STAGE */}
          <main className="lg:col-span-6 space-y-4 min-w-0">
            {/* Desktop Quick Mode Bar + Offline Queue Notice */}
            {offlineQueue.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
                <span>{offlineQueue.length} message(s) waiting in offline retry queue.</span>
                <button
                  type="button"
                  onClick={() => {
                    offlineQueue.forEach((q) => {
                      if (q.kind === 'feed') sendGlobalMessage(q.payload as any);
                      else if (q.kind === 'reply') sendReply(q.payload as any);
                      else sendGroupMessage(q.payload as any);
                    });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry Now</span>
                </button>
              </div>
            )}

            {/* 1. GLOBAL COMMUNITY FEED */}
            {section === 'feed' && (
              <div className="space-y-4">
                {/* Post Composer */}
                <form
                  onSubmit={handlePublishPost}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={currentUserAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'}
                      alt={currentUserName}
                      className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <textarea
                      value={postText}
                      onChange={(e) => setPostText(e.target.value)}
                      rows={2}
                      maxLength={2000}
                      placeholder={
                        lang === 'bn'
                          ? 'বিশ্বব্যাপী বন্ধুদের সাথে আপনার বার্তা শেয়ার করুন...'
                          : 'Share a message with Global Friends worldwide...'
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 resize-none"
                    />
                  </div>

                  {postImageUrl && (
                    <div className="relative inline-block">
                      <img
                        src={postImageUrl}
                        alt="Attached preview"
                        className="max-h-48 rounded-xl border border-slate-200 dark:border-slate-700 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPostImageUrl('')}
                        className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/80 text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer min-h-[38px]">
                        <ImageIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>{uploadingImage ? 'Compressing…' : 'Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleSelectCompressedImage(e, 'feed')}
                        />
                      </label>
                      <span className="text-[11px] text-slate-400 uppercase font-mono">{communityLang}</span>
                    </div>

                    <button
                      type="submit"
                      disabled={(!postText.trim() && !postImageUrl) || uploadingImage}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 min-h-[40px]"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Post Globally</span>
                    </button>
                  </div>
                </form>

                {/* Active filters bar */}
                {(countryFilter !== 'all' || searchQuery.trim()) && (
                  <div className="px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between text-xs">
                    <span className="text-indigo-900 dark:text-indigo-200 font-medium">
                      Showing results {countryFilter !== 'all' ? `from ${countryFilter}` : ''}{' '}
                      {searchQuery.trim() ? `matching "${searchQuery.trim()}"` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCountryFilter('all');
                        setSearchQuery('');
                      }}
                      className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {/* Feed Cards */}
                {feedLoading && feedMessages.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                    Loading international community stream...
                  </div>
                ) : feedMessages.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      No messages match these filters yet.
                    </p>
                    <p className="text-xs text-slate-500">Be the first to greet Global Friends from your country.</p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {feedMessages.map((msg) => {
                      const replies = repliesByParent[msg.id] || [];
                      const isMine = msg.authorUid === currentUserId || msg.authorProfileId === resolvedProfileId;
                      return (
                        <article
                          key={msg.id}
                          className="animate-feed-item p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={msg.authorAvatar}
                                alt={msg.authorName}
                                loading="lazy"
                                className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                    {msg.authorName}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyProfileId(msg.authorProfileId)}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono tabular-nums text-indigo-700 dark:text-indigo-300"
                                    title="Copy permanent User ID"
                                  >
                                    <span>{msg.authorProfileId}</span>
                                  </button>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                  <span>{getCountryFlag(msg.authorCountry)} {msg.authorCountry}</span>
                                  <span>·</span>
                                  <span className="tabular-nums">{formatMessageTime(msg.createdAt)}</span>
                                  <span>·</span>
                                  <span className="uppercase font-mono text-[10px]">{msg.language}</span>
                                </div>
                              </div>
                            </div>

                            {/* Safety / Message Delivery Actions */}
                            <div className="flex items-center gap-1 shrink-0">
                              {msg.deliveryState === 'sending' && (
                                <span className="text-[10px] font-semibold text-amber-600">Sending…</span>
                              )}
                              {msg.deliveryState === 'failed' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendGlobalMessage({
                                      clientMsgId: msg.clientMsgId,
                                      text: msg.text,
                                      imageUrl: msg.imageUrl,
                                      language: msg.language,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950 border border-rose-200 dark:border-rose-700 text-rose-600 dark:text-rose-300 text-[11px] font-semibold"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Retry</span>
                                </button>
                              )}

                              {!isMine && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onStartPrivateMessage(msg.authorUid)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    title="Direct Message"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMuteUser(msg.authorUid, msg.authorName)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    title="Mute User"
                                  >
                                    <VolumeX className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleBlockUser(msg.authorUid, msg.authorName)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    title="Block User"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenReport('global_message', msg.id)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    title="Report Message"
                                  >
                                    <Flag className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {msg.text && (
                            <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                              {msg.text}
                            </p>
                          )}

                          {translations[msg.id] && (
                            <div className="p-2.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
                              <span className="font-semibold mr-1.5">Translated:</span>
                              {translations[msg.id]}
                            </div>
                          )}

                          {msg.imageUrl && (
                            <img
                              src={msg.imageUrl}
                              alt="Community upload"
                              loading="lazy"
                              className="w-full max-h-80 object-cover rounded-xl border border-slate-200 dark:border-slate-800"
                            />
                          )}

                          {/* Reaction pills summary */}
                          {Object.keys(msg.reactions || {}).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {Object.entries(msg.reactions).map(([em, users]) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => handleReact(msg.id, em, 'global')}
                                  className={`px-2 py-0.5 rounded-lg border text-xs flex items-center gap-1 tabular-nums ${
                                    users.includes(currentUserId)
                                      ? 'bg-indigo-50 dark:bg-indigo-950 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-semibold'
                                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  <span>{em}</span>
                                  <span>{users.length}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Action Bar */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                            <div className="flex items-center gap-1 sm:gap-2 relative">
                              <button
                                type="button"
                                onClick={() => handleReact(msg.id, 'LIKE', 'global')}
                                className={`px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 font-medium transition-colors min-h-[36px] ${
                                  (msg.likedBy || []).includes(currentUserId)
                                    ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/50'
                                    : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Heart className="w-3.5 h-3.5" />
                                <span className="tabular-nums">{msg.likesCount || 0}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setOpenPickerForId(openPickerForId === msg.id ? null : msg.id)}
                                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 font-medium min-h-[36px]"
                              >
                                <Smile className="w-3.5 h-3.5" />
                                <span>React</span>
                              </button>

                              {openPickerForId === msg.id && (
                                <div className="absolute left-0 bottom-10 z-20 p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-lg flex items-center gap-1">
                                  {REACTION_EMOJIS.map((em) => (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => handleReact(msg.id, em, 'global')}
                                      className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-base flex items-center justify-center"
                                    >
                                      {em}
                                    </button>
                                  ))}
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  const key = `global:${msg.id}`;
                                  setOpenReplyForId(openReplyForId === key ? null : key);
                                }}
                                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 font-medium min-h-[36px]"
                              >
                                <Reply className="w-3.5 h-3.5" />
                                <span>Reply ({msg.replyCount || replies.length})</span>
                              </button>
                            </div>

                            {msg.text && (
                              <button
                                type="button"
                                disabled={translatingIds[msg.id]}
                                onClick={() => handleTranslate(msg.id, msg.text)}
                                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 font-medium text-indigo-600 dark:text-indigo-400 min-h-[36px]"
                              >
                                <Languages className="w-3.5 h-3.5" />
                                <span>
                                  {translatingIds[msg.id]
                                    ? 'Translating…'
                                    : translations[msg.id]
                                    ? 'Hide Translation'
                                    : 'Translate'}
                                </span>
                              </button>
                            )}
                          </div>

                          {/* Threaded Replies underneath */}
                          {renderRepliesThread('global', msg.id, replies)}
                        </article>
                      );
                    })}

                    {feedHasMore && feedCursor && (
                      <div className="pt-2 flex justify-center">
                        <button
                          type="button"
                          disabled={loadingOlderFeed}
                          onClick={() => loadFeed(feedCursor, true)}
                          className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2"
                        >
                          <ChevronDown className="w-4 h-4" />
                          <span>{loadingOlderFeed ? 'Loading older messages...' : 'Load Older Messages'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 2. INTERNATIONAL GROUPS & REAL-TIME GROUP CHAT */}
            {section === 'groups' && (
              <div className="space-y-4">
                {!activeGroup ? (
                  <>
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-bold text-base text-slate-900 dark:text-white">
                          International Community Groups
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Join public lounges or create a private invite-only group chat.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCreateGroupModal(true)}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 min-h-[40px]"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Create Group</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {groups.map((grp) => (
                        <div
                          key={grp.id}
                          onClick={() => {
                            if (grp.isMember || grp.visibility === 'public') setActiveGroupId(grp.id);
                          }}
                          className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <img
                              src={grp.avatar}
                              alt={grp.name}
                              loading="lazy"
                              className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                  {grp.name}
                                </span>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                                  {grp.visibility === 'private' ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                                  <span>{grp.visibility}</span>
                                </span>
                                {(grp.createdByUid === currentUserId || grp.myRole === 'admin') && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-700 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    <Crown className="w-2.5 h-2.5" />
                                    <span>{grp.createdByUid === currentUserId ? 'Owner' : 'Admin'}</span>
                                  </span>
                                )}
                                {Boolean(grp.unreadCount) && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                                    {grp.unreadCount} new
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1">{grp.description}</p>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {getCountryFlag(grp.country)} {grp.country} · {grp.memberCount} members · {grp.language}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-2 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {grp.isMember ? (
                              <button
                                type="button"
                                onClick={() => setActiveGroupId(grp.id)}
                                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold min-h-[40px]"
                              >
                                Enter Group
                              </button>
                            ) : (
                              <>
                                {grp.visibility === 'public' && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveGroupId(grp.id)}
                                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold min-h-[40px]"
                                  >
                                    View
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleJoinGroup(grp.id)}
                                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold min-h-[40px]"
                                >
                                  Join & Enter
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  /* Active Group Conversation */
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
                    {/* Group Header */}
                    <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setActiveGroupId(null)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Back to groups"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <img
                          src={activeGroup.avatar}
                          alt={activeGroup.name}
                          className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                            <span className="truncate">{activeGroup.name}</span>
                            {activeGroup.visibility === 'private' && <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                            {canDeleteGroupPost && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-700 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                <Crown className="w-2.5 h-2.5" />
                                <span>{isActiveGroupOwner ? 'Owner' : 'Admin'}</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {activeGroup.memberCount} members · {activeGroup.country} · Posts saved permanently
                            {(activeGroup as any).inviteCode && (
                              <span className="ml-2 font-mono text-indigo-600 dark:text-indigo-400">
                                Invite: {(activeGroup as any).inviteCode}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowMembersModal(true)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Members ({groupMembers.length || activeGroup.memberCount})</span>
                        </button>
                        {activeGroup.isMember && (
                          <button
                            type="button"
                            onClick={() => handleLeaveGroup(activeGroup.id)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                            title="Leave Group"
                          >
                            <LogOut className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Group Post Composer (at top for easy posting inside group) */}
                    {!activeGroup.isMember ? (
                      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-indigo-50/40 dark:bg-indigo-950/20">
                        <span className="text-xs text-slate-700 dark:text-slate-300">
                          Join this group to create posts, comment, like, and reply inside {activeGroup.name}.
                        </span>
                        <button
                          type="button"
                          onClick={() => handleJoinGroup(activeGroup.id, joinInviteCode || undefined)}
                          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
                        >
                          Join Group
                        </button>
                      </div>
                    ) : activeGroup.myMuted ? (
                      <div className="p-3 bg-amber-50 dark:bg-amber-950 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 text-center">
                        You are muted by a group administrator. You can read posts while muted.
                      </div>
                    ) : (
                      <form
                        onSubmit={handlePublishGroupMessage}
                        className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                      >
                        {groupReplyTarget && (
                          <div className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between text-xs text-indigo-800 dark:text-indigo-200">
                            <span className="truncate">
                              Quoting {groupReplyTarget.authorName}: "{groupReplyTarget.text.slice(0, 60)}"
                            </span>
                            <button type="button" onClick={() => setGroupReplyTarget(null)}>
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        {groupComposerImage && (
                          <div className="relative inline-block">
                            <img src={groupComposerImage} alt="Preview" className="h-20 rounded-lg border" />
                            <button
                              type="button"
                              onClick={() => setGroupComposerImage('')}
                              className="absolute -top-1 -right-1 p-0.5 rounded-full bg-slate-900 text-white"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <label className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer min-h-[42px] flex items-center" title="Attach image">
                            <ImageIcon className="w-4 h-4" />
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleSelectCompressedImage(e, 'group')}
                            />
                          </label>
                          <input
                            type="text"
                            value={groupComposerText}
                            onChange={(e) => setGroupComposerText(e.target.value)}
                            placeholder={`Write a post inside ${activeGroup.name}...`}
                            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 min-h-[42px]"
                          />
                          <button
                            type="submit"
                            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold min-h-[42px] flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Post</span>
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Group Posts List */}
                    <div className="p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
                      {groupLoading && groupMessages.length === 0 ? (
                        <p className="text-center text-xs text-slate-500 py-6">Loading group posts...</p>
                      ) : groupMessages.length === 0 ? (
                        <p className="text-center text-xs text-slate-500 py-6">
                          No posts yet. Be the first to post inside {activeGroup.name}!
                        </p>
                      ) : (
                        groupMessages.map((gm) => {
                          const grpReplies = groupRepliesByParent[gm.id] || [];
                          const isPostLikedByMe =
                            Boolean(gm.likedBy?.includes(currentUserId)) ||
                            Object.values(gm.reactions || {}).some((arr) => arr?.includes(currentUserId));
                          const isConfirmingDelete = confirmDeletePostId === gm.id;

                          return (
                            <div
                              key={gm.id}
                              className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-sm"
                            >
                              {gm.replyPreview && (
                                <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border-l-2 border-indigo-500 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                                  Quoting {gm.replyPreview}
                                </div>
                              )}
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <img
                                    src={gm.authorAvatar}
                                    alt={gm.authorName}
                                    loading="lazy"
                                    className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold text-xs text-slate-900 dark:text-white">{gm.authorName}</span>
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                                        {gm.authorProfileId}
                                      </span>
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                        {getCountryFlag(gm.authorCountry)} {gm.authorCountry} · {formatMessageTime(gm.createdAt)}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {gm.deliveryState === 'failed' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        sendGroupMessage({
                                          clientMsgId: gm.clientMsgId,
                                          groupId: gm.groupId,
                                          text: gm.text,
                                          imageUrl: gm.imageUrl,
                                          language: gm.language,
                                          replyToMessageId: gm.replyToMessageId,
                                          replyPreview: gm.replyPreview,
                                        })
                                      }
                                      className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-semibold"
                                    >
                                      Retry
                                    </button>
                                  )}
                                  {canDeleteGroupPost && (
                                    isConfirmingDelete ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteGroupPost(activeGroup.id, gm.id)}
                                          className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold"
                                        >
                                          Delete
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeletePostId(null)}
                                          className="px-1.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeletePostId(gm.id)}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                        title="Delete Post (Owner/Admin only)"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onOpenReport('group_message', gm.id)}
                                    className="p-1 text-slate-400 hover:text-amber-600"
                                    title="Report Post"
                                  >
                                    <Flag className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              {gm.text && <p className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">{gm.text}</p>}
                              {gm.imageUrl && (
                                <img
                                  src={gm.imageUrl}
                                  alt="Group media"
                                  loading="lazy"
                                  className="max-h-72 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                                />
                              )}

                              <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handleReact(gm.id, 'LIKE', 'group_message')}
                                  aria-pressed={isPostLikedByMe}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                                    isPostLikedByMe
                                      ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-300'
                                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-300 hover:text-rose-600'
                                  }`}
                                >
                                  <Heart className={`w-3.5 h-3.5 ${isPostLikedByMe ? 'fill-rose-500 text-rose-500' : ''}`} />
                                  <span>{isPostLikedByMe ? 'Liked' : 'Like'}</span>
                                  <span className="tabular-nums font-bold">{gm.likesCount || 0}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const key = `group:${gm.id}`;
                                    setOpenReplyForId(openReplyForId === key ? null : key);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-600 font-semibold"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>Comment ({Math.max(gm.replyCount || 0, grpReplies.length)})</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setGroupReplyTarget(gm)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-slate-500 dark:text-slate-400 hover:text-indigo-600 font-medium"
                                >
                                  <Reply className="w-3 h-3" />
                                  <span>Quote</span>
                                </button>
                              </div>

                              {renderRepliesThread('group', gm.id, grpReplies, activeGroup.id)}
                            </div>
                          );
                        })
                      )}

                      {groupHasMore && groupCursor && (
                        <div className="flex justify-center pt-1">
                          <button
                            type="button"
                            onClick={() => loadGroupChat(activeGroup.id, groupCursor, true)}
                            className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-xs font-semibold"
                          >
                            Load Older Posts
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. REAL-TIME NOTIFICATIONS */}
            {section === 'notifications' && (
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="font-bold text-base text-slate-900 dark:text-white">
                      Community Notifications
                    </h2>
                    <p className="text-xs text-slate-500">Replies, reactions, and group alerts in real time.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleMarkNotificationsRead()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Mark All Read
                  </button>
                </div>

                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">No notifications yet.</p>
                ) : (
                  <div className="space-y-2">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          handleMarkNotificationsRead(n.id);
                          if (n.groupId) {
                            setActiveGroupId(n.groupId);
                            setSection('groups');
                          } else {
                            setSection('feed');
                          }
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                          n.read
                            ? 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                            : 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-2">
                            {!n.read && <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />}
                            <span>{n.title}</span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 truncate">{n.body}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                          {formatMessageTime(n.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. PEOPLE DIRECTORY & FRIENDSHIP REQUESTS */}
            {section === 'directory' && directorySectionSlot}
          </main>

          {/* RIGHT SIDEBAR (Desktop) */}
          <aside className="hidden lg:flex lg:col-span-3 flex-col gap-4 sticky top-[128px]">
            {/* Search by Username / Permanent User ID / Country */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Search International Community
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="@username, ORI-100001, country..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Country Discovery */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">Country Discovery</span>
                <button
                  type="button"
                  onClick={() => setCountryFilter('all')}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400"
                >
                  Reset
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COUNTRY_OPTIONS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setCountryFilter(c.value)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      countryFilter === c.value
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {c.flag} {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Suggested Groups */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">Suggested Groups</span>
                <button
                  type="button"
                  onClick={() => setSection('groups')}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400"
                >
                  View All
                </button>
              </div>
              <div className="space-y-2.5">
                {groups.slice(0, 4).map((grp) => (
                  <div
                    key={grp.id}
                    className="flex items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={grp.avatar}
                        alt={grp.name}
                        loading="lazy"
                        className="w-8 h-8 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">{grp.name}</div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {grp.country} · {grp.memberCount} members
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        grp.isMember
                          ? (setActiveGroupId(grp.id), setSection('groups'))
                          : handleJoinGroup(grp.id)
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-[11px] font-semibold shrink-0"
                    >
                      {grp.isMember ? 'Open' : 'Join'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Online Global Friends */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Active Members
                </span>
                <button
                  type="button"
                  onClick={() => loadOnlineDirectory()}
                  className="text-slate-400 hover:text-indigo-600"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-2.5 max-h-60 overflow-y-auto">
                {onlineDirectory.slice(0, 6).map((person) => (
                  <div key={person.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="relative shrink-0">
                        <img
                          src={person.avatar}
                          alt={person.name}
                          loading="lazy"
                          className="w-8 h-8 rounded-lg object-cover"
                        />
                        {person.onlineVisible && person.online && (
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900 absolute -bottom-0.5 -right-0.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">{person.name}</div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {person.profileId} · {person.country}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartPrivateMessage(person.id)}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-indigo-600"
                        title="Message"
                      >
                        <Send className="w-3 h-3" />
                      </button>
                      {onStartDirectCall && (
                        <button
                          type="button"
                          onClick={() =>
                            onStartDirectCall(person.id, person.name, 'video', person.profileId, person.avatar)
                          }
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-indigo-600"
                          title="Video Call"
                        >
                          <Video className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>

        {/* COMPACT MOBILE BOTTOM NAV (<= 15% Viewport Height, >= 44px touch targets) */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around">
          {[
            { id: 'feed', label: 'Feed', icon: Globe },
            { id: 'groups', label: 'Groups', icon: MessageSquare, badge: totalUnreadGroupCount },
            { id: 'directory', label: 'People', icon: Users },
            { id: 'notifications', label: 'Alerts', icon: Bell, badge: unreadNotifCount },
            { id: 'messages-app', label: 'DM', icon: Send },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  item.id === 'messages-app'
                    ? onNavigateAppTab('messages')
                    : setSection(item.id as HubSection)
                }
                className={`relative flex flex-col items-center justify-center min-w-[54px] min-h-[44px] rounded-xl text-[10px] font-semibold ${
                  isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" />
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute top-0.5 right-2 px-1 rounded bg-rose-600 text-white text-[9px] font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* CREATE GROUP MODAL */}
        {showCreateGroupModal && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCreateGroupModal(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          >
            <form
              onSubmit={handleCreateGroup}
              className="w-full max-w-md p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base text-slate-900 dark:text-white">Create Community Group</h3>
                <button type="button" onClick={() => setShowCreateGroupModal(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">Group Name</label>
                  <input
                    type="text"
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="e.g. Dhaka — Tokyo Cultural Exchange"
                    className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">Description</label>
                  <textarea
                    rows={2}
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    placeholder="Topics, languages, and community guidelines..."
                    className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-700 dark:text-slate-300">Country / Region</label>
                    <input
                      type="text"
                      value={newGroupCountry}
                      onChange={(e) => setNewGroupCountry(e.target.value)}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 dark:text-slate-300">Privacy</label>
                    <select
                      value={newGroupVisibility}
                      onChange={(e) => setNewGroupVisibility(e.target.value as 'public' | 'private')}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    >
                      <option value="public">Public (Anyone can join)</option>
                      <option value="private">Private (Invite Only)</option>
                    </select>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateGroupModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
                >
                  Create Group
                </button>
              </div>
            </form>
          </div>
        )}

        {/* GROUP MEMBERS & ADMIN MODERATION MODAL */}
        {showMembersModal && activeGroup && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowMembersModal(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          >
            <div className="w-full max-w-lg p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    {activeGroup.name} · Members
                  </h3>
                  <p className="text-xs text-slate-500">Server-verified group role controls</p>
                </div>
                <button type="button" onClick={() => setShowMembersModal(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>

              {activeGroup.myRole === 'admin' && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={inviteIdentifier}
                    onChange={(e) => setInviteIdentifier(e.target.value)}
                    placeholder="Invite by ORI-ID (e.g. ORI-100002) or @username"
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleManageMember(inviteIdentifier, 'invite')}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite</span>
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {groupMembers.map((mem) => (
                  <div
                    key={mem.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={mem.avatar} alt={mem.name} className="w-8 h-8 rounded-lg object-cover" />
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span className="truncate">{mem.name}</span>
                          {mem.role === 'admin' && <Crown className="w-3.5 h-3.5 text-amber-500" />}
                          <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono">
                            {mem.role}
                          </span>
                          {mem.muted && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                              Muted
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {mem.profileId} · {mem.country}
                        </div>
                      </div>
                    </div>

                    {activeGroup.myRole === 'admin' && mem.uid !== currentUserId && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleManageMember(mem.uid, mem.muted ? 'unmute' : 'mute')}
                          className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 hover:text-amber-600"
                          title={mem.muted ? 'Unmute Member' : 'Mute Member'}
                        >
                          {mem.muted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManageMember(mem.uid, 'remove')}
                          className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 hover:text-rose-600"
                          title="Remove from Group"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SYSTEM MONITORING & TRAFFIC TELEMETRY MODAL */}
        {showMetricsModal && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowMetricsModal(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          >
            <div className="w-full max-w-md p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                  <Activity className="w-4 h-4 text-emerald-600" />
                  <span>Community Performance & Traffic Monitor</span>
                </div>
                <button type="button" onClick={() => setShowMetricsModal(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              {metricsSnapshot ? (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Global Feed Posts</div>
                    <div className="text-lg font-bold tabular-nums">{metricsSnapshot.totalGlobalMessages}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Replies & Threads</div>
                    <div className="text-lg font-bold tabular-nums">{metricsSnapshot.totalReplies}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Avg API Latency</div>
                    <div className="text-lg font-bold text-emerald-600 tabular-nums">
                      {metricsSnapshot.avgApiLatencyMs} ms
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Rate Limits Blocked</div>
                    <div className="text-lg font-bold text-amber-600 tabular-nums">
                      {metricsSnapshot.rateLimitedCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Duplicates Prevented</div>
                    <div className="text-lg font-bold text-indigo-600 tabular-nums">
                      {metricsSnapshot.duplicateBlockedCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-slate-500">Server Errors (5xx)</div>
                    <div className="text-lg font-bold tabular-nums">{metricsSnapshot.errorCount}</div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Loading telemetry...</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
