import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MessageSquare, Send, Shield, Ban, Flag, Check, X, Inbox,
  Video, Phone, Search, UserPlus, Image as ImageIcon, Film, Camera,
  FlipHorizontal, Loader2, Paperclip, Globe, Users, Copy, Reply,
  Heart, RotateCcw, ShieldCheck, ChevronUp
} from 'lucide-react';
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
  showToast,
}) => {
  const [boxTab, setBoxTab] = useState<'chats' | 'requests' | 'find'>('chats');
  const [selectedPeer, setSelectedPeer] = useState<string>(
    initialSelectedPeer || ALL_USERS_LIVE_ROOM
  );
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Shared All-Users Live Chat Room State (cursor-paginated + bounded window for traffic safety)
  const [roomMessages, setRoomMessages] = useState<GlobalCommunityMessage[]>([]);
  const [roomReplies, setRoomReplies] = useState<Record<string, CommunityMessageReply[]>>({});
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomLoadingOlder, setRoomLoadingOlder] = useState(false);
  const [roomNextCursor, setRoomNextCursor] = useState<string | null>(null);
  const [roomSearchQuery, setRoomSearchQuery] = useState('');
  const [replyTarget, setReplyTarget] = useState<GlobalCommunityMessage | null>(null);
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

  const isAllUsersRoom = selectedPeer === ALL_USERS_LIVE_ROOM;

  useEffect(() => {
    if (initialSelectedPeer) {
      setSelectedPeer(initialSelectedPeer);
      setBoxTab('chats');
    } else {
      setSelectedPeer(ALL_USERS_LIVE_ROOM);
    }
  }, [initialSelectedPeer]);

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
            return merged.slice(-200); // Bound client DOM list to 200 messages max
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
        return next.slice(-200); // Keep DOM fast even under heavy live bursts
      });
    };

    // Messages are permanently preserved and never deleted from the live chat box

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
    socket.on('community-reaction-updated', handleReactionUpdate);
    socket.on('community-reply-added', handleReplyAdded);

    return () => {
      socket.off('global-feed-message', handleNewGlobalMsg);
      socket.off('community-reaction-updated', handleReactionUpdate);
      socket.off('community-reply-added', handleReplyAdded);
    };
  }, [socket, privacy.blockedUsers, currentUserId, currentUserProfileId]);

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
    existingClientMsgId?: string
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
      return [...prev, optimistic].slice(-200);
    });
    if (!existingClientMsgId) {
      setInput('');
      setPendingMedia(null);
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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Message blocked by recipient privacy settings', 'error');
        return;
      }
      setInput('');
      setPendingMedia(null);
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
    showToast(isBlocked ? `Unblocked ${targetId}` : `Blocked ${targetId}`, 'info');
    if (isAllUsersRoom) {
      setRoomMessages((prev) => prev.filter((m) => m.authorUid !== targetId));
    }
    onRefreshMessages();
  };

  // Thread deletion disabled intentionally: all messages are permanently saved.

  const activeThreadMessages = messages
    .filter(
      (m) =>
        (m.senderId === currentUserId && m.recipientId === selectedPeer) ||
        (m.senderId === selectedPeer && m.recipientId === currentUserId) ||
        (selectedPeer === 'support@oriolivecall.com' && m.senderId === 'support@oriolivecall.com')
    )
    .slice()
    .reverse();

  const unreadByPeer = (peer: string, altPeer?: string) =>
    messages.filter(
      (m) =>
        (m.senderId === peer || (altPeer && m.senderId === altPeer)) &&
        m.recipientId === currentUserId &&
        !m.read
    ).length;

  const selectedContactInfo = mergedContacts.find(
    (c) => c.id === selectedPeer || c.username === selectedPeer || c.profileId === selectedPeer
  );
  const selectedPeerDisplayName = isAllUsersRoom
    ? 'All Users Shared Live Chat Box / সবার লাইভ চ্যাট'
    : selectedPeer === 'support@oriolivecall.com'
      ? 'OrioLiveCall Safety & Support'
      : selectedContactInfo?.name || selectedPeer;

  const isPeerOnline =
    isAllUsersRoom ||
    selectedPeer === 'support@oriolivecall.com' ||
    onlineUserIds.includes(selectedPeer) ||
    mergedContacts.some((c) => (c.id === selectedPeer || c.username === selectedPeer) && c.online === true);
  const isPeerBlocked = !isAllUsersRoom && privacy.blockedUsers.includes(selectedPeer);
  const liveOnlineCount = Math.max(1, onlineUserIds.length);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 w-full flex-1 flex flex-col space-y-4">
      {/* Top Banner: Shared All-Users Live Chat + Saved Permanent User ID */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-950/70 via-slate-900 to-pink-950/70 border border-purple-500/35 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-purple-600/25 border border-purple-500/40 flex items-center justify-center text-purple-300 shrink-0">
            <Globe className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
              <span>Live Messaging — Open All-Users Chat Box</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 font-bold">
                {liveOnlineCount} Online • Free
              </span>
            </h2>
            <p className="text-xs text-slate-300">
              No locked friends list — all users worldwide chat together in one live chat box, or tap any user to reply, DM, or Video Call.
            </p>
            <p className="text-[11px] text-purple-300">
              বাংলা: এখানে নির্দিষ্ট কোনো বন্ধু ছাড়াই সব ইউজার একসাথে লাইভ চ্যাট করতে পারবেন ও আপনার User ID স্থায়ীভাবে সেভ থাকবে।
            </p>
          </div>
        </div>

        {/* Permanent Saved User ID Pill */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-slate-950/90 border border-emerald-500/35 shrink-0">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="text-left">
            <div className="text-[10px] text-slate-400 leading-tight">My Saved User ID</div>
            <div className="text-xs font-mono font-bold text-white">
              {currentUserProfileId || 'ORI-SAVING'}
            </div>
          </div>
          {currentUserProfileId && (
            <button
              type="button"
              onClick={() => copyIdValue(currentUserProfileId)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-purple-600 text-slate-200 transition-colors"
              title="Copy Permanent User ID"
            >
              {copiedId === currentUserProfileId ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      <div className="w-full flex-1 grid grid-cols-1 md:grid-cols-3 gap-6 min-h-[580px]">
        {/* Left Sidebar: All Users Live Chat Box + Optional DMs / Add by ID / Requests */}
        <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 flex flex-col space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-purple-400" />
              <span>Live Channels</span>
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300">
              All Users Open
            </span>
          </div>

          {/* Chats / Requests / Search ID Tabs */}
          <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setBoxTab('chats')}
              className={`py-2 rounded-lg text-[11px] font-bold transition-colors ${
                boxTab === 'chats' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Rooms &amp; DM
            </button>
            <button
              type="button"
              onClick={() => setBoxTab('find')}
              className={`py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                boxTab === 'find' ? 'bg-pink-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Search className="w-3 h-3" />
              <span>Find ID</span>
            </button>
            <button
              type="button"
              onClick={() => setBoxTab('requests')}
              className={`py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                boxTab === 'requests' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Inbox className="w-3 h-3" />
              <span>Req ({requests.length})</span>
            </button>
          </div>

          <div className="space-y-2 overflow-y-auto flex-1 max-h-[380px]">
            {boxTab === 'find' ? (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={friendSearchQuery}
                    onChange={(e) => setFriendSearchQuery(e.target.value)}
                    placeholder="Search saved ID (ORI-100001) or name..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-pink-500 text-xs text-white placeholder:text-slate-500 focus:outline-none"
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
                      className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={p.avatar}
                          alt={p.name}
                          loading="lazy"
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white truncate">{p.name}</div>
                          <div className="text-[10px] font-mono text-purple-300">{p.profileId}</div>
                        </div>
                      </div>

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
                          onClick={() => {
                            setSelectedPeer(p.id);
                            setBoxTab('chats');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold flex items-center gap-1"
                        >
                          <MessageSquare className="w-3 h-3 text-pink-400" />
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
                  onClick={() => setSelectedPeer(ALL_USERS_LIVE_ROOM)}
                  className={`w-full p-3 rounded-2xl flex items-center justify-between text-left border transition-all ${
                    isAllUsersRoom
                      ? 'bg-gradient-to-r from-purple-600/30 to-pink-600/25 border-purple-400 shadow-md shadow-purple-900/30'
                      : 'bg-slate-950 border-slate-800 hover:border-purple-500/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 to-purple-600 flex items-center justify-center text-white shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-white truncate">
                        All Users Live Chat Box
                      </div>
                      <div className="text-[10px] text-emerald-300 truncate">
                        সবার লাইভ চ্যাট • {liveOnlineCount} Online
                      </div>
                    </div>
                  </div>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPeer('support@oriolivecall.com')}
                  className={`w-full p-3 rounded-2xl flex items-center justify-between text-left border transition-all ${
                    selectedPeer === 'support@oriolivecall.com'
                      ? 'bg-purple-600/20 border-purple-500'
                      : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-purple-600 flex items-center justify-center text-white font-bold text-xs">
                      OL
                    </div>
                    <div>
                      <div className="font-bold text-xs text-white">Safety &amp; Support</div>
                      <div className="text-[10px] text-emerald-400">Online • Official</div>
                    </div>
                  </div>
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
                          ? 'bg-purple-600/20 border-purple-500'
                          : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPeer(peerKey)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <div className="relative shrink-0">
                          <img
                            src={c.avatar}
                            alt=""
                            loading="lazy"
                            className="w-9 h-9 rounded-full object-cover border border-purple-500/30"
                          />
                          <span
                            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-slate-950 ${
                              online ? 'bg-emerald-400' : 'bg-slate-500'
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs text-white truncate flex items-center gap-1.5">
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
                        </div>
                      </button>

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
                  className="p-3 rounded-2xl bg-slate-950 border border-amber-500/30 space-y-2 text-xs"
                >
                  <div className="font-bold text-white truncate">{reqMsg.senderId}</div>
                  <p className="text-slate-300 text-[11px] line-clamp-2">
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
            <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold text-slate-400 flex items-center gap-1">
                  <Shield className="w-3 h-3 text-purple-400" />
                  Direct Message Privacy
                </label>
                <select
                  value={privacy.messagingPrivacy}
                  onChange={(e) => onUpdatePrivacy(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                >
                  <option value="everyone">Everyone (Allow All)</option>
                  <option value="followers">Connections &amp; Followers</option>
                  <option value="friends">Global Friends Only</option>
                  <option value="nobody">Nobody (Shared Room Only)</option>
                </select>
              </div>
              {onUpdateExtendedPrivacy && (
                <div className="space-y-1 pt-1 border-t border-slate-800/80 text-[11px]">
                  <label className="flex items-center justify-between cursor-pointer text-slate-300">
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

        {/* Right Chat Box (Unified All-Users Live Chat Box OR Selected DM) */}
        <div className="md:col-span-2 p-5 sm:p-6 rounded-3xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  isPeerOnline ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <div className="min-w-0">
                <h3 className="font-bold text-white text-sm truncate">{selectedPeerDisplayName}</h3>
                <span className="text-[10px] text-slate-400">
                  {isAllUsersRoom
                    ? `${liveOnlineCount} Online • Cursor-paginated live chat (${totalRoomMessages || roomMessages.length} messages)`
                    : isPeerOnline
                      ? 'Online Now'
                      : 'Offline'}
                </span>
              </div>
            </div>

            {isAllUsersRoom ? (
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={roomSearchQuery}
                    onChange={(e) => setRoomSearchQuery(e.target.value)}
                    placeholder="Filter by User ID, name, country..."
                    className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-purple-500 text-xs text-white placeholder:text-slate-500 focus:outline-none w-48 sm:w-56"
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {onStartDirectCall && selectedPeer !== 'support@oriolivecall.com' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartDirectCall(selectedPeer, selectedPeerDisplayName, 'video')}
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#f43f8e] to-purple-600 hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-purple-600/30 transition-all whitespace-nowrap"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Video Call</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDirectCall(selectedPeer, selectedPeerDisplayName, 'audio')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/35 text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Audio Call</span>
                    </button>
                  </>
                )}
                <button
                  onClick={() => handleBlockPeer(selectedPeer)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
                    isPeerBlocked
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-950 border border-slate-800 text-slate-300 hover:text-rose-400'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" /> {isPeerBlocked ? 'Unblock' : 'Block'}
                </button>
                <button
                  onClick={() => onOpenReport('user', selectedPeer)}
                  className="p-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400"
                  title="Report User"
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>
                <span
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-500/30 text-emerald-300 text-[10px] font-semibold flex items-center gap-1"
                  title="Messages are permanently saved and cannot be deleted"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Saved</span>
                </span>
              </div>
            )}
          </div>

          {/* Message List */}
          <div
            ref={threadScrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            }}
            className="flex-1 overflow-y-auto py-4 space-y-3 max-h-[400px] pr-1"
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
                      className="px-3.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 hover:border-purple-500 text-[11px] font-semibold text-purple-300 flex items-center gap-1.5 disabled:opacity-50"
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
                  <p className="text-xs text-slate-500 text-center py-12">
                    No messages in the shared chat box yet. Say hello to everyone worldwide!
                  </p>
                ) : (
                  roomMessages.map((msg) => {
                    const mine =
                      msg.authorUid === currentUserId ||
                      (Boolean(currentUserProfileId) && msg.authorProfileId === currentUserProfileId);
                    const replies = roomReplies[msg.id] || [];
                    const isLiked = msg.likedBy?.includes(currentUserId);
                    return (
                      <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'} space-y-1.5`}>
                        <div
                          className={`p-3 rounded-2xl text-xs max-w-lg w-fit space-y-2 ${
                            mine
                              ? 'bg-gradient-to-br from-purple-600 to-purple-700 text-white'
                              : 'bg-slate-950 border border-slate-800 text-slate-200'
                          }`}
                        >
                          {/* Sender Metadata with Permanent Saved User ID */}
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <img
                              src={msg.authorAvatar}
                              alt={msg.authorName}
                              loading="lazy"
                              className="w-6 h-6 rounded-full object-cover border border-white/20 shrink-0"
                            />
                            <span className="font-bold text-white">{msg.authorName}</span>
                            <button
                              type="button"
                              onClick={() => copyIdValue(msg.authorProfileId)}
                              className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold flex items-center gap-1 transition-colors ${
                                mine
                                  ? 'bg-white/15 hover:bg-white/25 text-white'
                                  : 'bg-purple-500/20 hover:bg-purple-500/35 text-purple-300'
                              }`}
                              title="Click to copy User ID"
                            >
                              <span>{msg.authorProfileId}</span>
                              <Copy className="w-2.5 h-2.5" />
                            </button>
                            <span className="text-[10px] opacity-75">{msg.authorCountry}</span>
                          </div>

                          {msg.imageUrl && (
                            <img
                              src={msg.imageUrl}
                              alt="Shared media"
                              loading="lazy"
                              className="rounded-xl max-h-60 w-full object-cover border border-white/10"
                            />
                          )}
                          {msg.videoUrl && (
                            <video
                              src={msg.videoUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="rounded-xl max-h-60 w-full bg-black border border-white/10"
                            />
                          )}
                          {msg.text && <p className="leading-relaxed break-words text-xs">{msg.text}</p>}

                          {/* Action Bar */}
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[10px] opacity-85">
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

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleReactSharedMsg(msg.id, 'LIKE')}
                                className={`flex items-center gap-1 hover:opacity-100 ${
                                  isLiked ? 'text-rose-300 font-bold' : ''
                                }`}
                              >
                                <Heart className="w-3 h-3" />
                                <span>{msg.likesCount || 0}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyTarget(msg)}
                                className="flex items-center gap-1 hover:underline"
                              >
                                <Reply className="w-3 h-3" />
                                <span>Reply ({msg.replyCount || replies.length})</span>
                              </button>
                              {!mine && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPeer(msg.authorUid)}
                                    className="hover:underline text-sky-300"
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
                                        className="hover:text-emerald-300"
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
                                        className="hover:text-purple-300"
                                        title={`Audio Call ${msg.authorName}`}
                                      >
                                        <Phone className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleBlockPeer(msg.authorUid)}
                                    className="hover:text-rose-300"
                                    title="Block User"
                                  >
                                    <Ban className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenReport('global_message', msg.id)}
                                    className="hover:text-amber-300"
                                    title="Report Message"
                                  >
                                    <Flag className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Threaded Replies underneath */}
                        {replies.length > 0 && (
                          <div className={`space-y-1.5 max-w-md ${mine ? 'pr-2' : 'pl-4 border-l-2 border-purple-500/40'}`}>
                            {replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-800 text-[11px] space-y-1"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-white">{rep.authorName}</span>
                                  <span className="font-mono text-[9px] text-purple-300">
                                    {rep.authorProfileId}
                                  </span>
                                  <span className="text-[9px] text-slate-500">
                                    {new Date(rep.createdAt).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="text-slate-300 break-words">{rep.text}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </>
            ) : activeThreadMessages.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-12">
                No messages yet. Send a text, photo, video, or start a live Video/Audio call!
              </p>
            ) : (
              activeThreadMessages.map((msg) => {
                const mine = msg.senderId === currentUserId;
                return (
                  <div key={msg.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`p-3 rounded-2xl text-xs max-w-md space-y-2 ${
                        mine
                          ? 'bg-purple-600 text-white'
                          : 'bg-slate-950 border border-slate-800 text-slate-200'
                      }`}
                    >
                      {msg.image && (
                        <img
                          src={msg.image}
                          alt="Shared photo"
                          loading="lazy"
                          className="rounded-xl max-h-60 w-full object-cover border border-white/10"
                        />
                      )}
                      {msg.video && (
                        <video
                          src={msg.video}
                          controls
                          playsInline
                          preload="metadata"
                          className="rounded-xl max-h-60 w-full bg-black border border-white/10"
                        />
                      )}
                      {msg.text && <p className="leading-relaxed break-words">{msg.text}</p>}
                      <div className="text-[9px] opacity-70">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Reply Target Pill */}
          {isAllUsersRoom && replyTarget && (
            <div className="mb-2 px-3 py-2 rounded-xl bg-purple-950/50 border border-purple-500/40 flex items-center justify-between text-xs">
              <div className="min-w-0 truncate text-purple-200">
                Replying to <span className="font-bold">{replyTarget.authorName}</span> (
                <span className="font-mono">{replyTarget.authorProfileId}</span>):{' '}
                <span className="text-slate-300">{replyTarget.text.slice(0, 60)}</span>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="p-1 text-slate-400 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending Photo/Video Attachment Preview */}
          {(pendingMedia || uploadingMedia) && (
            <div className="mb-2 p-2.5 rounded-2xl bg-slate-950 border border-purple-500/40 flex items-center justify-between gap-3">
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
          <form onSubmit={sendMessage} className="pt-3 border-t border-slate-800 space-y-2.5">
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isPeerBlocked || uploadingMedia}
                onClick={() => photoInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-purple-500 text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                <span>Send Photo</span>
              </button>
              <button
                type="button"
                disabled={isPeerBlocked || uploadingMedia}
                onClick={() => videoInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-purple-500 text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Film className="w-3.5 h-3.5 text-pink-400" />
                <span>Send Video</span>
              </button>
              <button
                type="button"
                disabled={isPeerBlocked || uploadingMedia}
                onClick={() => setCameraModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500 text-slate-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5 text-purple-400" />
                <span>Camera Snap</span>
              </button>
            </div>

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
                      : 'Type a private message or caption...'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="flex-1 px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 focus:border-purple-500 text-white text-xs disabled:opacity-50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isPeerBlocked || uploadingMedia || (!input.trim() && !pendingMedia)}
                className="px-5 py-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </div>
          </form>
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
    </div>
  );
};
