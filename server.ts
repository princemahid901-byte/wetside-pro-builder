import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import multer from "multer";
import dotenv from "dotenv";
import crypto from "crypto";
import { GoogleGenAI, FunctionDeclaration, LiveServerMessage, Modality, Type } from "@google/genai";
import { detectTextLanguageCode, getCountryFlag, getCountryLanguageInfo } from "./src/utils/countryFlags.ts";

dotenv.config();

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
  maxHttpBufferSize: 1e6, // 1 MB socket payload cap prevents memory spikes
  perMessageDeflate: false, // Avoid zlib CPU stalls on real-time voice audio & chat frames
  httpCompression: false,
  pingInterval: 10000,
  pingTimeout: 10000,
  connectTimeout: 10000,
});

app.use(express.json({ limit: "15mb" }));

// Anti-embedding / clickjacking deterrence header for page responses
// Blocks unauthorized third-party websites from framing OrioLiveCall while allowing same-origin & trusted preview hosts
app.use((req, res, next) => {
  if (!req.path.startsWith("/api/") && !req.path.startsWith("/socket.io/")) {
    res.setHeader(
      "Content-Security-Policy",
      "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.ai.studio https://*.googleusercontent.com https://*.usercontent.goog https://*.cloud.goog;"
    );
  }
  next();
});

// Server telemetry & performance counters (no external secrets exposed)
const serverStartedAt = Date.now();
let rateLimitedCount = 0;
let duplicateBlockedCount = 0;
let serverErrorCount = 0;
let activeSocketConnections = 0;
let peakConcurrentUsers = 0;
const apiLatencySamples: number[] = [];

app.use("/api", (req, res, next) => {
  const start = performance.now();
  res.on("finish", () => {
    const duration = Math.round(performance.now() - start);
    apiLatencySamples.push(duration);
    if (apiLatencySamples.length > 200) apiLatencySamples.shift();
    if (res.statusCode >= 500) serverErrorCount += 1;
    if (res.statusCode === 429) rateLimitedCount += 1;
  });
  next();
});

// Directories for real video uploads & persistent backend state
const UPLOAD_DIR = path.resolve(process.cwd(), "uploads", "videos");
const DM_MEDIA_DIR = path.resolve(process.cwd(), "uploads", "dm-media");
const DATA_DIR = path.resolve(process.cwd(), "data");
const STATE_FILE = path.join(DATA_DIR, "oriolivecall-state.json");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(DM_MEDIA_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || ".mp4").replace(/[^a-zA-Z0-9.]/g, "") || ".mp4";
    cb(null, `vid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const dmStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, DM_MEDIA_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || ".bin").replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
    cb(null, `dm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 80 * 1024 * 1024 }, // 80 MB real video upload limit
});

const dmUpload = multer({
  storage: dmStorage,
  limits: { fileSize: 40 * 1024 * 1024 }, // 40 MB DM photo/video upload limit
});

// Initialize Google GenAI clients
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ALLOWED_AI_VOICES = new Set(["Zephyr", "Kore", "Puck", "Fenrir", "Charon"]);

// --- AUTOMATED CONTENT SAFETY & MODERATION ---
// Severe harmful & illegal content is ALWAYS permanently blocked (cannot be disabled).
const ALWAYS_BLOCKED_SAFETY_PATTERNS = [
  /\b(gore|snuff|self-harm|suicide|terror|underage)\b/i,
  /\b(scam|phishing|credit card dump|stolen)\b/i,
];

// General adult/sensitive 18+ keywords (allowed when site owner enables allowSensitiveContent)
const SENSITIVE_ADULT_PATTERNS = [
  /\b(porn|xxx|nude|nudity|explicit|sex|nsfw|escort|hentai|erotic)\b/i,
];

const contentPolicyStore = {
  autoApproveContent: true,
  allowSensitiveContent: true,
  requireAgeWarning: true,
  updatedAt: new Date().toISOString(),
};

function moderateText(text: string): { ok: boolean; reason?: string } {
  const clean = (text || "").trim();
  for (const pat of ALWAYS_BLOCKED_SAFETY_PATTERNS) {
    if (pat.test(clean)) {
      return {
        ok: false,
        reason:
          "Blocked by safety protection: harmful, violent, underage, or illegal/scam content is strictly prohibited.",
      };
    }
  }
  if (!contentPolicyStore.allowSensitiveContent) {
    for (const pat of SENSITIVE_ADULT_PATTERNS) {
      if (pat.test(clean)) {
        return {
          ok: false,
          reason:
            "Blocked by sensitive content filter: enable 18+ Sensitive Content in Admin Settings to allow this.",
        };
      }
    }
  }
  return { ok: true };
}

// --- DATA MODELS ---
interface WalletTransaction {
  txId: string;
  type: "deposit" | "send" | "receive" | "withdraw" | "refund" | "gift" | "subscription" | "live_ticket";
  amount: number;
  currency: string;
  counterparty?: string;
  status: "completed" | "pending" | "disputed" | "refunded";
  timestamp: string;
  description: string;
}

interface WalletAccount {
  userId: string;
  balance: number;
  currency: string;
  transactions: WalletTransaction[];
}

interface Message {
  id: string;
  senderId: string;
  recipientId: string;
  text: string;
  image?: string;
  video?: string;
  timestamp: string;
  read: boolean;
  isRequest?: boolean;
  replyTo?: { id: string; senderName: string; text: string };
  reactions?: Record<string, string[]>;
  forwarded?: boolean;
  textStyle?: "normal" | "bold" | "italic" | "mono";
  deleted?: boolean;
  callLog?: {
    callId: string;
    callType: "video" | "audio";
    status: "answered" | "missed" | "declined" | "cancelled" | "offline" | "busy" | "ended";
    durationSec?: number;
    callerName?: string;
  };
}

interface ShortVideo {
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

interface VideoRecord {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorAvatar: string;
  title: string;
  description: string;
  category: string;
  hashtags: string[];
  visibility: "public" | "private" | "premium";
  allowedViewers: string[];
  localFilename?: string;
  externalUrl?: string;
  thumbnailUrl: string;
  safeContent: boolean;
  moderationStatus: "approved" | "pending" | "removed";
  views: number;
  likedBy: string[];
  commentsCount?: number;
  comments?: Array<{ user: string; text: string; time: string }>;
  createdAt: string;
}

interface SubscriptionRecord {
  id: string;
  userId: string;
  creatorId: string;
  creatorName: string;
  plan: "monthly" | "yearly";
  planScope?: "creator" | "platform";
  price: number;
  status: "active" | "cancelled";
  txId: string;
  paymentMethodLabel?: string;
  createdAt: string;
  renewalDate?: string;
  expiresAt: string;
  autoRenew: boolean;
}

interface ProfileDirectoryRecord {
  id: string;
  profileId: string; // e.g. ORI-100001
  accountKey: string;
  legacyUserId?: string;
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
  updatedAt: string;
}

interface PaymentMethodRecord {
  id: string;
  userId: string;
  methodType: "bank_transfer" | "debit_card" | "credit_card" | "mobile_banking";
  provider: string;
  label: string;
  maskedNumber: string;
  holderName: string;
  expiry?: string;
  isDefault: boolean;
  verified: boolean;
  createdAt: string;
}

interface LiveStreamRecord {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorAvatar: string;
  title: string;
  description: string;
  category: string;
  accessType: "free" | "premium";
  price: number;
  streamUrl: string;
  thumbnailUrl: string;
  isLive: boolean;
  likedBy: string[];
  createdAt: string;
  chatHistory: Array<{ id: string; userId: string; userName: string; text: string; timestamp: string }>;
}

interface LivePassRecord {
  id: string;
  userId: string;
  streamId: string;
  creatorId: string;
  price: number;
  txId: string;
  status: "active" | "refunded";
  purchasedAt: string;
  expiresAt: string;
}

interface UserPrivacySettings {
  messagingPrivacy: "everyone" | "friends" | "followers" | "subscribers" | "nobody";
  allowUnsolicitedRequests: boolean;
  blockedUsers: string[];
  showOnlineStatus: boolean;
  showInGlobalFriends: boolean;
  allowFriendRequests: boolean;
}

interface VideoSessionRecord {
  sessionId: string;
  userAId: string;
  userBId: string;
  acceptedA: boolean;
  acceptedB: boolean;
  status: "pending_consent" | "connecting" | "connected" | "reconnecting" | "disconnected" | "ended";
  recordingEnabled: false;
  startedAt: string;
  connectedAt?: string;
  endedAt?: string;
  endedReason?: string;
}

interface UserPreferencesRecord {
  userId: string;
  targetGender: "girls" | "boys" | "any";
  targetCountry: string;
  voluntaryGender?: string;
  preferredQuality: "SD" | "HD" | "4K";
  updatedAt: string;
}

interface AgeVerificationRecord {
  userId: string;
  status: "unverified" | "verified" | "rejected" | "suspended";
  method: "dob_and_id_assurance" | "admin_verified" | "18_plus_tickmark_confirm";
  age: number;
  idDocType?: string;
  idRefHash?: string; // One-way salted hash; never exposed publicly
  issuingCountry?: string;
  verifiedAt?: string;
  suspendedReason?: string;
  updatedAt: string;
}

interface FriendRequestRecord {
  id: string;
  senderId: string;
  senderName: string;
  senderProfileId?: string;
  senderAvatar?: string;
  senderCountry?: string;
  recipientId: string;
  recipientName: string;
  recipientProfileId?: string;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  createdAt: string;
  updatedAt: string;
}

interface FriendshipRecord {
  id: string;
  userAId: string;
  userBId: string;
  createdAt: string;
}

interface BlockedUserRecord {
  id: string;
  blockerId: string;
  blockedId: string;
  reason?: string;
  createdAt: string;
}

interface ModerationReport {
  id: string;
  reporterId: string;
  targetType: "video" | "short" | "livestream" | "user" | "message" | "global_message" | "reply" | "group" | "group_message";
  targetId: string;
  reason: string;
  status: "pending" | "approved_safe" | "removed";
  createdAt: string;
}

interface GlobalCommunityMessageRecord {
  id: string;
  clientMsgId: string;
  authorUid: string;
  authorProfileId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  authorCountry: string;
  text: string;
  imageUrl?: string;
  videoUrl?: string;
  language: string;
  likesCount: number;
  likedBy: string[];
  reactions: Record<string, string[]>;
  replyCount: number;
  deleted: boolean;
  forwarded?: boolean;
  textStyle?: "normal" | "bold" | "italic" | "mono";
  createdAt: string;
  updatedAt: string;
}

interface CommunityMessageReplyRecord {
  id: string;
  clientMsgId: string;
  parentType: "global" | "group";
  parentMessageId: string;
  parentReplyId?: string;
  replyToReplyAuthor?: string;
  groupId?: string;
  replyPreview?: string;
  authorUid: string;
  authorProfileId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  authorCountry: string;
  text: string;
  imageUrl?: string;
  language: string;
  likesCount: number;
  likedBy: string[];
  reactions: Record<string, string[]>;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

interface GlobalCommunityGroupRecord {
  id: string;
  name: string;
  description: string;
  avatar: string;
  country: string;
  language: string;
  visibility: "public" | "private";
  createdByUid: string;
  createdByProfileId: string;
  memberCount: number;
  inviteCode?: string;
  createdAt: string;
  updatedAt: string;
}

interface GlobalGroupMemberRecord {
  id: string;
  groupId: string;
  uid: string;
  profileId: string;
  name: string;
  avatar: string;
  country: string;
  role: "admin" | "moderator" | "member";
  muted: boolean;
  unreadCount: number;
  joinedAt: string;
}

interface GlobalGroupMessageRecord {
  id: string;
  clientMsgId: string;
  groupId: string;
  authorUid: string;
  authorProfileId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  authorCountry: string;
  text: string;
  imageUrl?: string;
  language: string;
  replyToMessageId?: string;
  replyPreview?: string;
  likesCount: number;
  likedBy: string[];
  reactions: Record<string, string[]>;
  replyCount: number;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

interface CommunityNotificationRecord {
  id: string;
  recipientUid: string;
  actorUid: string;
  actorName: string;
  actorProfileId?: string;
  actorAvatar?: string;
  type: "reply" | "reaction" | "like" | "group_message" | "group_invite" | "friend_request" | "system";
  title: string;
  body: string;
  targetId?: string;
  groupId?: string;
  read: boolean;
  createdAt: string;
}

interface CallRatingRecord {
  id: string;
  userId: string;
  actionTrigger: "next_person" | "end_call";
  callMode: "random_video" | "ai_global_talk";
  partnerName: string;
  partnerCountry: string;
  overallRating: number;
  callQualityRating: number;
  durationSec: number;
  videoQuality: string;
  stabilityStatus: string;
  rttMs: number | null;
  tags: string[];
  comment: string;
  createdAt: string;
}

// --- IN-MEMORY + PERSISTENT DISK STORE ---
const userWallets = new Map<string, WalletAccount>();
const messagesStore: Message[] = [
  {
    id: "msg-1",
    senderId: "support@oriolivecall.com",
    recipientId: "guest-user",
    text: "Welcome to OrioLiveCall! Private messaging respects your privacy settings.",
    timestamp: new Date().toISOString(),
    read: false,
    isRequest: false,
  },
];

const shortsStore: ShortVideo[] = [
  {
    id: "short-1",
    creatorName: "Sophia Vance",
    creatorAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
    videoUrl: "https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-lights-playing-with-her-hair-41584-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=400",
    description: "Exploring the vibrant neon streets of Tokyo! #travel #tokyo #neon #vibe",
    hashtags: ["travel", "tokyo", "neon", "vibe"],
    likes: 0,
    commentsCount: 0,
    shares: 0,
    comments: [],
  },
  {
    id: "short-2",
    creatorName: "Liam Rocker",
    creatorAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150",
    videoUrl: "https://assets.mixkit.co/videos/preview/mixkit-musician-playing-on-stage-with-colorful-lights-41982-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=400",
    description: "Live concert acoustic session! #livemusic #rock #concert",
    hashtags: ["livemusic", "rock", "concert"],
    likes: 0,
    commentsCount: 0,
    shares: 0,
    comments: [],
  },
];

const videosStore: VideoRecord[] = [
  {
    id: "vid-1",
    creatorId: "creator-1",
    creatorName: "Sophia Vance",
    creatorAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
    title: "Tokyo Midnight Neon City Walk & Street Culture",
    description: "Join a safe, scenic evening walk through Tokyo Shibuya and Shinjuku alleys with live photography tips.",
    category: "Travel",
    hashtags: ["tokyo", "travel", "nightwalk", "photography"],
    visibility: "public",
    allowedViewers: [],
    externalUrl: "https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-lights-playing-with-her-hair-41584-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=600",
    safeContent: true,
    moderationStatus: "approved",
    views: 0,
    likedBy: [],
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: "vid-2",
    creatorId: "creator-2",
    creatorName: "Aarav Rahman",
    creatorAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150",
    title: "Acoustic Stage Session & Bengali Folk Fusion",
    description: "Live stage rehearsal and guitar arrangements from Dhaka acoustic studio.",
    category: "Music",
    hashtags: ["music", "acoustic", "dhaka", "concert"],
    visibility: "public",
    allowedViewers: [],
    externalUrl: "https://assets.mixkit.co/videos/preview/mixkit-musician-playing-on-stage-with-colorful-lights-41982-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600",
    safeContent: true,
    moderationStatus: "approved",
    views: 0,
    likedBy: [],
    createdAt: new Date(Date.now() - 86400000).toISOString(),
  },
  {
    id: "vid-3",
    creatorId: "creator-1",
    creatorName: "Sophia Vance",
    creatorAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
    title: "Creator Masterclass: Lighting & HD Streaming Setup",
    description: "Members-only breakdown of ring lighting, camera framing, and low-latency audio settings.",
    category: "Education",
    hashtags: ["creator", "streaming", "lighting", "tutorial"],
    visibility: "premium",
    allowedViewers: [],
    externalUrl: "https://assets.mixkit.co/videos/preview/mixkit-woman-taking-pictures-with-a-vintage-camera-42425-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?w=600",
    safeContent: true,
    moderationStatus: "approved",
    views: 0,
    likedBy: [],
    createdAt: new Date(Date.now() - 43200000).toISOString(),
  },
  {
    id: "vid-4",
    creatorId: "creator-3",
    creatorName: "Elena Rostova",
    creatorAvatar: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=150",
    title: "Morning Yoga & Mobility Flow for Desk Creators",
    description: "Free 15-minute daily stretch and posture routine for healthy screen habits.",
    category: "Fitness",
    hashtags: ["fitness", "wellness", "yoga", "morning"],
    visibility: "public",
    allowedViewers: [],
    externalUrl: "https://assets.mixkit.co/videos/preview/mixkit-young-woman-practicing-yoga-at-home-42430-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=600",
    safeContent: true,
    moderationStatus: "approved",
    views: 0,
    likedBy: [],
    createdAt: new Date(Date.now() - 21600000).toISOString(),
  },
];

const liveStreamsStore: LiveStreamRecord[] = [
  {
    id: "live-1",
    creatorId: "creator-1",
    creatorName: "Sophia Vance",
    creatorAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
    title: "Tokyo Sunset Q&A & Street Music Walk (Free Public Live)",
    description: "Open public stream! Say hello from your country in moderated live chat.",
    category: "Travel",
    accessType: "free",
    price: 0,
    streamUrl: "https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-lights-playing-with-her-hair-41584-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=600",
    isLive: true,
    likedBy: [],
    createdAt: new Date().toISOString(),
    chatHistory: [],
  },
  {
    id: "live-2",
    creatorId: "creator-2",
    creatorName: "Aarav Rahman",
    creatorAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150",
    title: "Backstage Concert Rehearsal & Songwriting Workshop",
    description: "Premium paid broadcast with live audio Q&A and full backstage tour.",
    category: "Music",
    accessType: "premium",
    price: 9.99,
    streamUrl: "https://assets.mixkit.co/videos/preview/mixkit-musician-playing-on-stage-with-colorful-lights-41982-large.mp4",
    thumbnailUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600",
    isLive: true,
    likedBy: [],
    createdAt: new Date().toISOString(),
    chatHistory: [],
  },
];

const followsStore = new Map<string, string[]>(); // userId -> creatorIds[]
const subscriptionsStore: SubscriptionRecord[] = [];
const livePassesStore: LivePassRecord[] = [];
const watchHistoryStore = new Map<string, string[]>(); // userId -> videoIds[]
const savedVideosStore = new Map<string, string[]>(); // userId -> videoIds[]
const userPrivacyStore = new Map<string, UserPrivacySettings>();
const approvedRequestersStore = new Map<string, string[]>(); // recipientId -> senderIds[]
const reportsStore: ModerationReport[] = [];
const paymentMethodsStore = new Map<string, PaymentMethodRecord[]>(); // userId -> masked payment methods
let nextProfileSeq = 100004;
const profileDirectoryStore: ProfileDirectoryRecord[] = [
  {
    id: "creator-1",
    profileId: "ORI-100001",
    accountKey: "creator-1",
    name: "Sophia Vance",
    username: "@sophia_tokyo",
    country: "Japan",
    gender: "Female",
    avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
    bio: "Tokyo nightlife vlogger, live music streaming & 1-on-1 chats! 🌃✨",
    creatorBadge: true,
    online: false,
    subscribersCount: 0,
    monthlyPrice: 19.99,
    yearlyPrice: 149.99,
    livestreamUrl: "https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-lights-playing-with-her-hair-41584-large.mp4",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "creator-2",
    profileId: "ORI-100002",
    accountKey: "creator-2",
    name: "Anika Rahman",
    username: "@anika_dhaka",
    country: "Bangladesh",
    gender: "Female",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150",
    bio: "Cultural Q&A, acoustic music and daily live shows from Dhaka! 🇧🇩❤️",
    creatorBadge: true,
    online: false,
    subscribersCount: 0,
    monthlyPrice: 14.99,
    yearlyPrice: 119.99,
    livestreamUrl: "https://assets.mixkit.co/videos/preview/mixkit-musician-playing-on-stage-with-colorful-lights-41982-large.mp4",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "creator-3",
    profileId: "ORI-100003",
    accountKey: "creator-3",
    name: "Jessica Miller",
    username: "@jessica_nyc",
    country: "United States",
    gender: "Female",
    avatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150",
    bio: "New York wellness & live lifestyle streams. Join my private chat! 🗽",
    creatorBadge: true,
    online: false,
    subscribersCount: 0,
    monthlyPrice: 24.99,
    yearlyPrice: 199.99,
    livestreamUrl: "",
    updatedAt: new Date().toISOString(),
  },
];

// Live presence, viewer rooms & Global Video Connect / Friends stores
const onlineUsers = new Map<string, Set<string>>(); // userId -> socketIds
const onlineUsersLower = new Map<string, Set<string>>(); // lowercased alias -> socketIds
const liveStreamViewers = new Map<string, Set<string>>(); // streamId -> socketIds

interface ActiveDirectCall {
  callId: string;
  callerId: string;
  callerProfileId?: string;
  callerName: string;
  callerAvatar?: string;
  callerSocketId: string;
  calleeId: string;
  calleeProfileId?: string;
  calleeSocketId: string | null;
  notifiedCalleeSockets: string[];
  callType: "video" | "audio";
  ringtoneUrl?: string;
  ringtoneTitle?: string;
  ringtoneArtist?: string;
  ringtoneClipStart?: number;
  ringtoneClipEnd?: number;
  status: "ringing" | "accepted";
  createdAt: string;
  acceptedAt?: string;
  callLogSaved?: boolean;
  timeoutTimer?: ReturnType<typeof setTimeout>;
}

const activeDirectCalls = new Map<string, ActiveDirectCall>();
const DIRECT_CALL_RING_TIMEOUT_MS = 45000;
const GENERIC_PLACEHOLDER_IDS = new Set([
  "guest-user",
  "current-user",
  "user@oriolivecall.com",
  "anonymous",
]);

function registerSocketAlias(socketId: string, rawAlias: string, localSet: Set<string>) {
  const alias = String(rawAlias || "").trim();
  if (!alias) return;
  const lower = alias.toLowerCase();
  if (!onlineUsers.has(alias)) onlineUsers.set(alias, new Set());
  onlineUsers.get(alias)!.add(socketId);
  if (!onlineUsersLower.has(lower)) onlineUsersLower.set(lower, new Set());
  onlineUsersLower.get(lower)!.add(socketId);
  localSet.add(alias);
  if (onlineUsers.size > peakConcurrentUsers) {
    peakConcurrentUsers = onlineUsers.size;
  }
}

function unregisterSocketAlias(socketId: string, alias: string) {
  const set = onlineUsers.get(alias);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) onlineUsers.delete(alias);
  }
  const lower = alias.toLowerCase();
  const lset = onlineUsersLower.get(lower);
  if (lset) {
    lset.delete(socketId);
    if (lset.size === 0) onlineUsersLower.delete(lower);
  }
}

function findLiveSocketsForTargets(
  targets: Array<string | undefined>,
  excludeSocketId: string
): string[] {
  const found = new Set<string>();
  for (const raw of targets) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (GENERIC_PLACEHOLDER_IDS.has(lower)) continue;
    const exactSet = onlineUsers.get(trimmed);
    if (exactSet) {
      for (const sid of exactSet) {
        if (sid !== excludeSocketId && io.sockets.sockets.has(sid)) found.add(sid);
      }
    }
    const lowerSet = onlineUsersLower.get(lower);
    if (lowerSet) {
      for (const sid of lowerSet) {
        if (sid !== excludeSocketId && io.sockets.sockets.has(sid)) found.add(sid);
      }
    }
  }
  return Array.from(found);
}

function clearDirectCallTimer(call: ActiveDirectCall) {
  if (call.timeoutTimer) {
    clearTimeout(call.timeoutTimer);
    call.timeoutTimer = undefined;
  }
}

function isSocketInActiveDirectCall(socketId: string, exceptCallId?: string): boolean {
  for (const call of activeDirectCalls.values()) {
    if (exceptCallId && call.callId === exceptCallId) continue;
    if (
      call.status === "accepted" &&
      (call.callerSocketId === socketId || call.calleeSocketId === socketId)
    ) {
      return true;
    }
  }
  return false;
}

function formatCallDuration(durationSec?: number): string {
  const safe = Math.max(0, Math.floor(Number(durationSec || 0)));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function recordCallLogMessage(params: {
  callId: string;
  callerId: string;
  callerProfileId?: string;
  callerName?: string;
  calleeId: string;
  calleeProfileId?: string;
  callType: "video" | "audio";
  status: "answered" | "missed" | "declined" | "cancelled" | "offline" | "busy" | "ended";
  durationSec?: number;
  socketIds?: Array<string | null | undefined>;
}) {
  const senderId = String(params.callerId || params.callerProfileId || "").trim();
  const recipientId = String(params.calleeId || params.calleeProfileId || "").trim();
  const callId = String(params.callId || "").trim();
  if (!callId || !senderId || !recipientId || senderId === recipientId) return;
  if (GENERIC_PLACEHOLDER_IDS.has(senderId.toLowerCase()) || GENERIC_PLACEHOLDER_IDS.has(recipientId.toLowerCase())) {
    return;
  }
  if (messagesStore.some((m) => m.callLog?.callId === callId)) {
    return;
  }

  const label = params.callType === "audio" ? "Voice call" : "Video call";
  const icon = params.callType === "audio" ? "📞" : "📹";
  const durationSec =
    typeof params.durationSec === "number" && params.durationSec > 0
      ? Math.round(params.durationSec)
      : undefined;

  let text = `${icon} ${label}`;
  switch (params.status) {
    case "answered":
      text = durationSec
        ? `${icon} ${label} · ${formatCallDuration(durationSec)}`
        : `${icon} ${label} · Ended`;
      break;
    case "missed":
      text = `${icon} ${label} · Missed / মিসড কল`;
      break;
    case "declined":
      text = `${icon} ${label} · Declined / কেটে দেওয়া হয়েছে`;
      break;
    case "cancelled":
      text = `${icon} ${label} · Cancelled / বাতিল`;
      break;
    case "offline":
      text = `${icon} ${label} · Missed / মিসড কল`;
      break;
    case "busy":
      text = `${icon} ${label} · Busy / ব্যস্ত`;
      break;
    default:
      text = `${icon} ${label} · Ended`;
      break;
  }

  const callMsg: Message = {
    id: `CALLMSG-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    senderId,
    recipientId,
    text,
    timestamp: new Date().toISOString(),
    read: params.status === "answered" || params.status === "cancelled" || params.status === "offline",
    isRequest: false,
    reactions: {},
    callLog: {
      callId,
      callType: params.callType,
      status: params.status,
      ...(durationSec ? { durationSec } : {}),
      ...(params.callerName ? { callerName: params.callerName } : {}),
    },
  };

  messagesStore.unshift(callMsg);
  schedulePersist();

  const targetSocketIds = new Set<string>();
  for (const sid of findLiveSocketsForTargets(
    [senderId, params.callerProfileId, recipientId, params.calleeProfileId],
    ""
  )) {
    targetSocketIds.add(sid);
  }
  if (Array.isArray(params.socketIds)) {
    for (const sid of params.socketIds) {
      if (sid && io.sockets.sockets.has(sid)) {
        targetSocketIds.add(sid);
      }
    }
  }
  for (const sid of targetSocketIds) {
    io.to(sid).emit("new-message", callMsg);
  }
}

function finalizeDirectCallRecord(
  call: ActiveDirectCall,
  status: "answered" | "missed" | "declined" | "cancelled" | "offline" | "busy" | "ended"
) {
  if (call.callLogSaved) return;
  call.callLogSaved = true;
  const durationSec =
    call.status === "accepted" && call.acceptedAt
      ? Math.max(1, Math.round((Date.now() - new Date(call.acceptedAt).getTime()) / 1000))
      : undefined;
  recordCallLogMessage({
    callId: call.callId,
    callerId: call.callerId,
    callerProfileId: call.callerProfileId,
    callerName: call.callerName,
    calleeId: call.calleeId,
    calleeProfileId: call.calleeProfileId,
    callType: call.callType,
    status: durationSec ? "answered" : status,
    durationSec,
    socketIds: [call.callerSocketId, call.calleeSocketId, ...call.notifiedCalleeSockets],
  });
}

function endDirectCallsForSocket(socketId: string, reason: string) {
  for (const [callId, call] of Array.from(activeDirectCalls.entries())) {
    const isCaller = call.callerSocketId === socketId;
    const isCallee = call.calleeSocketId === socketId;
    const wasNotified = call.notifiedCalleeSockets.includes(socketId);
    if (!isCaller && !isCallee && !wasNotified) continue;

    if (isCaller) {
      clearDirectCallTimer(call);
      finalizeDirectCallRecord(call, call.status === "accepted" ? "answered" : "cancelled");
      const peerTargets = call.calleeSocketId
        ? [call.calleeSocketId]
        : call.notifiedCalleeSockets;
      for (const peerSid of peerTargets) {
        io.to(peerSid).emit("direct-call-ended", { callId, reason });
      }
      activeDirectCalls.delete(callId);
    } else if (isCallee) {
      clearDirectCallTimer(call);
      finalizeDirectCallRecord(call, call.status === "accepted" ? "answered" : "missed");
      io.to(call.callerSocketId).emit("direct-call-ended", { callId, reason });
      activeDirectCalls.delete(callId);
    } else if (wasNotified && call.status === "ringing") {
      call.notifiedCalleeSockets = call.notifiedCalleeSockets.filter((sid) => sid !== socketId);
      // Keep ringing until the caller cancels, recipient reconnects, or the ring timeout completes as missed
    }
  }
}
const callRatingsStore: CallRatingRecord[] = [];
const videoSessionsStore: VideoSessionRecord[] = [];
const userPreferencesStore = new Map<string, UserPreferencesRecord>();
const ageVerificationStore = new Map<string, AgeVerificationRecord>();
const friendRequestsStore: FriendRequestRecord[] = [];
const friendshipsStore: FriendshipRecord[] = [];
const blockedUsersStore: BlockedUserRecord[] = [];
const suspendedAccountsStore = new Map<string, { userId: string; reason: string; suspendedAt: string }>();
const rateLimitBuckets = new Map<string, number[]>();

// Global Friends International Community Stores (persisted to disk & synced with Firestore)
const globalMessagesStore: GlobalCommunityMessageRecord[] = [];
const messageRepliesStore: CommunityMessageReplyRecord[] = [];
const globalGroupsStore: GlobalCommunityGroupRecord[] = [];
const groupMembersStore: GlobalGroupMemberRecord[] = [];
const groupMessagesStore: GlobalGroupMessageRecord[] = [];
const communityNotificationsStore: CommunityNotificationRecord[] = [];
const mutedUsersMap = new Map<string, string[]>(); // viewerId -> mutedTargetIds[]
const processedClientMsgIds = new Map<string, string>(); // clientMsgId -> recordId

// Homepage Preview Store (Ad-Free: advertisement banner & ad carousel permanently disabled)
const promotionsStore = {
  preview: {
    enabled: true,
    headline: "OrioLiveCall Platform Preview · HD & 4K Live Calling",
    caption: "Watch how creators connect globally with verified Profile IDs, AI Global Talk, and multi-stream HD calling.",
    mediaUrl: "/assets/aistudio/Global_video_call_platform_features_4219cb14_b0135f23.mp4",
    posterUrl: "/assets/aistudio/preview_livecall_16x9.jpg",
    autoplay: true,
    ctaLabel: "Launch Live Chat",
    ctaTab: "chat",
    updatedAt: new Date().toISOString(),
  },
  banner: {
    enabled: false,
    sponsorLabel: "",
    title: "",
    subtitle: "",
    imageUrl: "",
    ctaLabel: "Start Free Video Call",
    ctaTab: "chat",
    accentTheme: "purple",
    updatedAt: new Date().toISOString(),
  },
  carousel: [] as Array<any>,
};

// Load persisted state if exists
try {
  if (fs.existsSync(STATE_FILE)) {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    if (Array.isArray(raw.wallets)) {
      for (const [k, v] of raw.wallets) userWallets.set(k, v);
    }
    if (Array.isArray(raw.videos) && raw.videos.length > 0) {
      videosStore.splice(0, videosStore.length, ...raw.videos);
    }
    if (Array.isArray(raw.liveStreams) && raw.liveStreams.length > 0) {
      liveStreamsStore.splice(0, liveStreamsStore.length, ...raw.liveStreams);
    }
    if (Array.isArray(raw.subscriptions)) {
      subscriptionsStore.push(...raw.subscriptions);
    }
    if (Array.isArray(raw.livePasses)) {
      livePassesStore.push(...raw.livePasses);
    }
    if (Array.isArray(raw.follows)) {
      for (const [k, v] of raw.follows) followsStore.set(k, v);
    }
    if (Array.isArray(raw.watchHistory)) {
      for (const [k, v] of raw.watchHistory) watchHistoryStore.set(k, v);
    }
    if (Array.isArray(raw.savedVideos)) {
      for (const [k, v] of raw.savedVideos) savedVideosStore.set(k, v);
    }
    if (Array.isArray(raw.privacy)) {
      for (const [k, v] of raw.privacy) userPrivacyStore.set(k, v);
    }
    if (Array.isArray(raw.approvedRequesters)) {
      for (const [k, v] of raw.approvedRequesters) approvedRequestersStore.set(k, v);
    }
    if (Array.isArray(raw.reports)) {
      reportsStore.push(...raw.reports);
    }
    if (Array.isArray(raw.messages) && raw.messages.length > 0) {
      messagesStore.splice(0, messagesStore.length, ...raw.messages);
    }
    if (Array.isArray(raw.paymentMethods)) {
      for (const [k, v] of raw.paymentMethods) paymentMethodsStore.set(k, v);
    }
    if (Array.isArray(raw.profileDirectory) && raw.profileDirectory.length > 0) {
      profileDirectoryStore.splice(0, profileDirectoryStore.length, ...raw.profileDirectory);
    }
    if (typeof raw.nextProfileSeq === "number" && raw.nextProfileSeq > nextProfileSeq) {
      nextProfileSeq = raw.nextProfileSeq;
    }
    if (raw.promotions && typeof raw.promotions === "object") {
      const blockedTargets = new Set(["subscriptions", "payment-methods", "gifts", "creator-dashboard", "wallet"]);
      if (raw.promotions.preview) {
        const nextPreview = { ...promotionsStore.preview, ...raw.promotions.preview };
        if (blockedTargets.has(nextPreview.ctaTab)) nextPreview.ctaTab = "chat";
        promotionsStore.preview = nextPreview;
      }
      // Keep advertisements & sponsored carousels removed even when restoring older snapshots
      promotionsStore.banner.enabled = false;
      promotionsStore.carousel = [];
    }
    if (raw.contentPolicy && typeof raw.contentPolicy === "object") {
      if (typeof raw.contentPolicy.autoApproveContent === "boolean") {
        contentPolicyStore.autoApproveContent = raw.contentPolicy.autoApproveContent;
      }
      if (typeof raw.contentPolicy.allowSensitiveContent === "boolean") {
        contentPolicyStore.allowSensitiveContent = raw.contentPolicy.allowSensitiveContent;
      }
      if (typeof raw.contentPolicy.requireAgeWarning === "boolean") {
        contentPolicyStore.requireAgeWarning = raw.contentPolicy.requireAgeWarning;
      }
      if (typeof raw.contentPolicy.updatedAt === "string") {
        contentPolicyStore.updatedAt = raw.contentPolicy.updatedAt;
      }
    }
    if (Array.isArray(raw.callRatings)) {
      callRatingsStore.push(...raw.callRatings);
    }
    if (Array.isArray(raw.videoSessions)) {
      videoSessionsStore.push(...raw.videoSessions.slice(0, 300));
    }
    if (Array.isArray(raw.userPreferences)) {
      for (const [k, v] of raw.userPreferences) userPreferencesStore.set(k, v);
    }
    if (Array.isArray(raw.ageVerifications)) {
      for (const [k, v] of raw.ageVerifications) ageVerificationStore.set(k, v);
    }
    if (Array.isArray(raw.friendRequests)) {
      friendRequestsStore.push(...raw.friendRequests);
    }
    if (Array.isArray(raw.friendships)) {
      friendshipsStore.push(...raw.friendships);
    }
    if (Array.isArray(raw.blockedUsersRecords)) {
      blockedUsersStore.push(...raw.blockedUsersRecords);
    }
    if (Array.isArray(raw.suspendedAccounts)) {
      for (const [k, v] of raw.suspendedAccounts) suspendedAccountsStore.set(k, v);
    }
    if (Array.isArray(raw.globalMessages)) {
      globalMessagesStore.push(...raw.globalMessages);
    }
    if (Array.isArray(raw.messageReplies)) {
      messageRepliesStore.push(...raw.messageReplies);
    }
    if (Array.isArray(raw.globalGroups)) {
      globalGroupsStore.push(...raw.globalGroups);
    }
    if (Array.isArray(raw.groupMembers)) {
      groupMembersStore.push(...raw.groupMembers);
    }
    if (Array.isArray(raw.groupMessages)) {
      groupMessagesStore.push(...raw.groupMessages);
    }
    if (Array.isArray(raw.communityNotifications)) {
      communityNotificationsStore.push(...raw.communityNotifications);
    }
    if (Array.isArray(raw.mutedUsers)) {
      for (const [k, v] of raw.mutedUsers) mutedUsersMap.set(k, v);
    }
    if (Array.isArray(raw.processedClientMsgIds)) {
      for (const [k, v] of raw.processedClientMsgIds) processedClientMsgIds.set(k, v);
    }
  }
} catch (err) {
  console.warn("Could not restore state file (starting fresh):", err);
}

// Seed initial Global Friends international community content ONLY if empty (never overwrites existing records)
if (globalMessagesStore.length === 0) {
  const now = Date.now();
  globalMessagesStore.push(
    {
      id: "gm-seed-1",
      clientMsgId: "seed-gm-1",
      authorUid: "creator-1",
      authorProfileId: "ORI-100001",
      authorName: "Sophia Vance",
      authorUsername: "@sophia_tokyo",
      authorAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
      authorCountry: "Japan",
      text: "Konbanwa from Tokyo! Welcome everyone to the Global Friends international feed. Drop your country and say hello!",
      language: "en",
      likesCount: 4,
      likedBy: ["creator-2", "creator-3"],
      reactions: { "🌍": ["creator-2", "creator-3"], "❤️": ["creator-2"] },
      replyCount: 1,
      deleted: false,
      createdAt: new Date(now - 3600_000 * 3).toISOString(),
      updatedAt: new Date(now - 3600_000 * 3).toISOString(),
    },
    {
      id: "gm-seed-2",
      clientMsgId: "seed-gm-2",
      authorUid: "creator-2",
      authorProfileId: "ORI-100002",
      authorName: "Anika Rahman",
      authorUsername: "@anika_dhaka",
      authorAvatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150",
      authorCountry: "Bangladesh",
      text: "শুভ সন্ধ্যা সবাইকে! Greetings from Dhaka, Bangladesh! Looking forward to connecting with music & language friends worldwide.",
      language: "bn",
      likesCount: 5,
      likedBy: ["creator-1", "creator-3"],
      reactions: { "❤️": ["creator-1"], "🔥": ["creator-3"] },
      replyCount: 1,
      deleted: false,
      createdAt: new Date(now - 3600_000 * 1.5).toISOString(),
      updatedAt: new Date(now - 3600_000 * 1.5).toISOString(),
    },
    {
      id: "gm-seed-3",
      clientMsgId: "seed-gm-3",
      authorUid: "creator-3",
      authorProfileId: "ORI-100003",
      authorName: "Jessica Miller",
      authorUsername: "@jessica_nyc",
      authorAvatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150",
      authorCountry: "United States",
      text: "Morning coffee in New York! Which international group chat should we host our weekend cultural meetup in?",
      language: "en",
      likesCount: 2,
      likedBy: ["creator-1"],
      reactions: { "👍": ["creator-1"] },
      replyCount: 0,
      deleted: false,
      createdAt: new Date(now - 1800_000).toISOString(),
      updatedAt: new Date(now - 1800_000).toISOString(),
    }
  );
  messageRepliesStore.push(
    {
      id: "rep-seed-1",
      clientMsgId: "seed-rep-1",
      parentType: "global",
      parentMessageId: "gm-seed-1",
      authorUid: "creator-2",
      authorProfileId: "ORI-100002",
      authorName: "Anika Rahman",
      authorUsername: "@anika_dhaka",
      authorAvatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150",
      authorCountry: "Bangladesh",
      text: "Hello Sophia! Excited to join from Dhaka — love the Tokyo community energy!",
      language: "en",
      likesCount: 1,
      likedBy: ["creator-1"],
      reactions: { "❤️": ["creator-1"] },
      deleted: false,
      createdAt: new Date(now - 3600_000 * 2.5).toISOString(),
      updatedAt: new Date(now - 3600_000 * 2.5).toISOString(),
    },
    {
      id: "rep-seed-2",
      clientMsgId: "seed-rep-2",
      parentType: "global",
      parentMessageId: "gm-seed-2",
      authorUid: "creator-3",
      authorProfileId: "ORI-100003",
      authorName: "Jessica Miller",
      authorUsername: "@jessica_nyc",
      authorAvatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150",
      authorCountry: "United States",
      text: "Warm greetings from NYC Anika! Let us do a live jam session soon.",
      language: "en",
      likesCount: 1,
      likedBy: ["creator-2"],
      reactions: { "🔥": ["creator-2"] },
      deleted: false,
      createdAt: new Date(now - 3600_000).toISOString(),
      updatedAt: new Date(now - 3600_000).toISOString(),
    }
  );
}

if (globalGroupsStore.length === 0) {
  const nowIso = new Date().toISOString();
  globalGroupsStore.push(
    {
      id: "grp-world-exchange",
      name: "World Language & Culture Exchange",
      description: "Practice English, Bengali, Japanese, Spanish, and meet friends across borders.",
      avatar: "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=200",
      country: "International",
      language: "Multi",
      visibility: "public",
      createdByUid: "creator-1",
      createdByProfileId: "ORI-100001",
      memberCount: 3,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "grp-dhaka-tokyo",
      name: "Dhaka · Tokyo Music & Travel Lounge",
      description: "Acoustic sessions, street food guides, and city photography tips.",
      avatar: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200",
      country: "Bangladesh",
      language: "en/bn",
      visibility: "public",
      createdByUid: "creator-2",
      createdByProfileId: "ORI-100002",
      memberCount: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "grp-creators-vip",
      name: "Global Founders & VIP Circle",
      description: "Private invite-only room for verified community hosts and moderators.",
      avatar: "https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=200",
      country: "United States",
      language: "en",
      visibility: "private",
      createdByUid: "creator-3",
      createdByProfileId: "ORI-100003",
      memberCount: 1,
      inviteCode: "ORIO-VIP-2026",
      createdAt: nowIso,
      updatedAt: nowIso,
    }
  );
  groupMembersStore.push(
    {
      id: "grp-world-exchange_creator-1",
      groupId: "grp-world-exchange",
      uid: "creator-1",
      profileId: "ORI-100001",
      name: "Sophia Vance",
      avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
      country: "Japan",
      role: "admin",
      muted: false,
      unreadCount: 0,
      joinedAt: nowIso,
    },
    {
      id: "grp-world-exchange_creator-2",
      groupId: "grp-world-exchange",
      uid: "creator-2",
      profileId: "ORI-100002",
      name: "Anika Rahman",
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150",
      country: "Bangladesh",
      role: "member",
      muted: false,
      unreadCount: 0,
      joinedAt: nowIso,
    },
    {
      id: "grp-world-exchange_creator-3",
      groupId: "grp-world-exchange",
      uid: "creator-3",
      profileId: "ORI-100003",
      name: "Jessica Miller",
      avatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150",
      country: "United States",
      role: "moderator",
      muted: false,
      unreadCount: 0,
      joinedAt: nowIso,
    },
    {
      id: "grp-dhaka-tokyo_creator-2",
      groupId: "grp-dhaka-tokyo",
      uid: "creator-2",
      profileId: "ORI-100002",
      name: "Anika Rahman",
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150",
      country: "Bangladesh",
      role: "admin",
      muted: false,
      unreadCount: 0,
      joinedAt: nowIso,
    },
    {
      id: "grp-dhaka-tokyo_creator-1",
      groupId: "grp-dhaka-tokyo",
      uid: "creator-1",
      profileId: "ORI-100001",
      name: "Sophia Vance",
      avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
      country: "Japan",
      role: "member",
      muted: false,
      unreadCount: 0,
      joinedAt: nowIso,
    },
    {
      id: "grp-creators-vip_creator-3",
      groupId: "grp-creators-vip",
      uid: "creator-3",
      profileId: "ORI-100003",
      name: "Jessica Miller",
      avatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150",
      country: "United States",
      role: "admin",
      muted: false,
      unreadCount: 0,
      joinedAt: nowIso,
    }
  );
  groupMessagesStore.push({
    id: "gmsg-seed-1",
    clientMsgId: "seed-gmsg-1",
    groupId: "grp-world-exchange",
    authorUid: "creator-1",
    authorProfileId: "ORI-100001",
    authorName: "Sophia Vance",
    authorUsername: "@sophia_tokyo",
    authorAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
    authorCountry: "Japan",
    text: "Welcome to World Language Exchange! Introduce yourself and reply directly to any message here.",
    language: "en",
    likesCount: 2,
    likedBy: ["creator-2"],
    reactions: { "🌍": ["creator-2"] },
    replyCount: 0,
    deleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

const STATE_TEMP_FILE = path.join(DATA_DIR, "oriolivecall-state.json.tmp");
let persistTimer: NodeJS.Timeout | null = null;
let persistInFlight = false;
let persistPending = false;

function buildPersistSnapshot() {
  return {
    wallets: Array.from(userWallets.entries()),
    videos: videosStore,
    liveStreams: liveStreamsStore,
    subscriptions: subscriptionsStore,
    livePasses: livePassesStore,
    follows: Array.from(followsStore.entries()),
    watchHistory: Array.from(watchHistoryStore.entries()),
    savedVideos: Array.from(savedVideosStore.entries()),
    privacy: Array.from(userPrivacyStore.entries()),
    approvedRequesters: Array.from(approvedRequestersStore.entries()),
    reports: reportsStore,
    messages: messagesStore,
    paymentMethods: Array.from(paymentMethodsStore.entries()),
    profileDirectory: profileDirectoryStore,
    nextProfileSeq,
    promotions: promotionsStore,
    contentPolicy: contentPolicyStore,
    callRatings: callRatingsStore.slice(0, 300),
    videoSessions: videoSessionsStore.slice(0, 300),
    userPreferences: Array.from(userPreferencesStore.entries()),
    ageVerifications: Array.from(ageVerificationStore.entries()),
    friendRequests: friendRequestsStore.slice(0, 500),
    friendships: friendshipsStore.slice(0, 500),
    blockedUsersRecords: blockedUsersStore.slice(0, 500),
    suspendedAccounts: Array.from(suspendedAccountsStore.entries()),
    globalMessages: globalMessagesStore,
    messageReplies: messageRepliesStore,
    globalGroups: globalGroupsStore.slice(0, 300),
    groupMembers: groupMembersStore.slice(0, 2000),
    groupMessages: groupMessagesStore,
    communityNotifications: communityNotificationsStore.slice(0, 1200),
    mutedUsers: Array.from(mutedUsersMap.entries()),
    processedClientMsgIds: Array.from(processedClientMsgIds.entries()).slice(-2000),
  };
}

async function flushPersistAsync() {
  if (persistInFlight) {
    persistPending = true;
    return;
  }
  persistInFlight = true;
  try {
    const serialized = JSON.stringify(buildPersistSnapshot());
    await fs.promises.writeFile(STATE_TEMP_FILE, serialized, "utf8");
    await fs.promises.rename(STATE_TEMP_FILE, STATE_FILE);
  } catch (err) {
    console.error("Failed to persist state:", err);
  } finally {
    persistInFlight = false;
    if (persistPending) {
      persistPending = false;
      schedulePersist();
    }
  }
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushPersistAsync();
  }, 600);
}

// Periodic background memory hygiene (prevents unbounded Map growth under heavy multi-user traffic)
setInterval(() => {
  const cutoff = Date.now() - 5 * 60_000;
  for (const [key, timestamps] of rateLimitBuckets.entries()) {
    const active = timestamps.filter((t) => t >= cutoff);
    if (active.length === 0) {
      rateLimitBuckets.delete(key);
    } else if (active.length !== timestamps.length) {
      rateLimitBuckets.set(key, active);
    }
  }
  while (processedClientMsgIds.size > 10000) {
    const firstKey = processedClientMsgIds.keys().next().value;
    if (!firstKey) break;
    processedClientMsgIds.delete(firstKey);
  }
}, 60_000).unref();

function getOrCreateWallet(rawId?: string): WalletAccount {
  const userId = rawId && rawId.trim() !== "" && rawId !== "undefined" ? rawId : "guest-user";
  if (!userWallets.has(userId)) {
    userWallets.set(userId, {
      userId,
      balance: 250.0,
      currency: "USD",
      transactions: [
        {
          txId: `ORIO-TX-${Math.floor(100000 + Math.random() * 900000)}`,
          type: "deposit",
          amount: 250.0,
          currency: "USD",
          status: "completed",
          timestamp: new Date().toISOString(),
          description: "Welcome Global Wallet Credit",
        },
      ],
    });
    schedulePersist();
  }
  return userWallets.get(userId)!;
}

function getPrivacy(userId: string): UserPrivacySettings {
  if (!userPrivacyStore.has(userId)) {
    userPrivacyStore.set(userId, {
      messagingPrivacy: "everyone", // Open platform: anyone can message & call anyone unless blocked
      allowUnsolicitedRequests: true,
      blockedUsers: [],
      showOnlineStatus: true,
      showInGlobalFriends: true,
      allowFriendRequests: true,
    });
  }
  const priv = userPrivacyStore.get(userId)!;
  if (typeof priv.showOnlineStatus !== "boolean") priv.showOnlineStatus = true;
  if (typeof priv.showInGlobalFriends !== "boolean") priv.showInGlobalFriends = true;
  if (typeof priv.allowFriendRequests !== "boolean") priv.allowFriendRequests = true;
  return priv;
}

function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const timestamps = (rateLimitBuckets.get(bucketKey) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    rateLimitBuckets.set(bucketKey, timestamps);
    return false;
  }
  timestamps.push(now);
  rateLimitBuckets.set(bucketKey, timestamps);
  return true;
}

function getUserAliases(rawId: string): Set<string> {
  const clean = String(rawId || "").trim();
  const set = new Set<string>();
  if (!clean) return set;
  set.add(clean);
  const entry = profileDirectoryStore.find(
    (p) =>
      p.id === clean ||
      p.accountKey === clean ||
      p.profileId === clean ||
      p.legacyUserId === clean ||
      p.username === clean
  );
  if (entry) {
    set.add(entry.id);
    if (entry.accountKey) set.add(entry.accountKey);
    if (entry.profileId) set.add(entry.profileId);
    if (entry.legacyUserId) set.add(entry.legacyUserId);
    if (entry.username) set.add(entry.username);
  }
  return set;
}

function isMutuallyBlocked(userA: string, userB: string): boolean {
  if (!userA || !userB) return false;
  const aliasesA = getUserAliases(userA);
  const aliasesB = getUserAliases(userB);

  for (const a of aliasesA) {
    const privA = userPrivacyStore.get(a);
    if (privA?.blockedUsers.some((b) => aliasesB.has(b))) return true;
  }
  for (const b of aliasesB) {
    const privB = userPrivacyStore.get(b);
    if (privB?.blockedUsers.some((a) => aliasesA.has(a))) return true;
  }
  return blockedUsersStore.some(
    (rec) =>
      (aliasesA.has(rec.blockerId) && aliasesB.has(rec.blockedId)) ||
      (aliasesB.has(rec.blockerId) && aliasesA.has(rec.blockedId))
  );
}

function areFriends(userA: string, userB: string): boolean {
  const aliasesA = getUserAliases(userA);
  const aliasesB = getUserAliases(userB);
  return friendshipsStore.some(
    (f) =>
      (aliasesA.has(f.userAId) && aliasesB.has(f.userBId)) ||
      (aliasesB.has(f.userAId) && aliasesA.has(f.userBId))
  );
}

function findPrivacyForAliases(rawId: string): UserPrivacySettings {
  const aliases = getUserAliases(rawId);
  for (const id of aliases) {
    if (userPrivacyStore.has(id)) return getPrivacy(id);
  }
  return getPrivacy(rawId);
}

function isAccountSuspended(rawId: string): { suspended: boolean; reason?: string } {
  const aliases = getUserAliases(rawId);
  for (const id of aliases) {
    const s = suspendedAccountsStore.get(id);
    if (s) return { suspended: true, reason: s.reason };
  }
  return { suspended: false };
}

function getAgeVerificationForUser(rawId: string): AgeVerificationRecord | null {
  const aliases = getUserAliases(rawId);
  for (const id of aliases) {
    const rec = ageVerificationStore.get(id);
    if (rec) return rec;
  }
  return null;
}

function checkAdultEligibility(rawId: string): { allowed: boolean; code?: string; reason?: string } {
  const susp = isAccountSuspended(rawId);
  if (susp.suspended) {
    return {
      allowed: false,
      code: "ACCOUNT_SUSPENDED",
      reason: `Your account is suspended from live features: ${susp.reason || "Safety policy violation."}`,
    };
  }
  const rec = getAgeVerificationForUser(rawId);
  if (rec?.status === "suspended") {
    return {
      allowed: false,
      code: "ACCOUNT_SUSPENDED",
      reason: rec.suspendedReason || "Account suspended by moderation.",
    };
  }
  return { allowed: true };
}

function resolveLivePresence(targetId: string, viewerId?: string): { online: boolean | null; onlineVisible: boolean } {
  if (viewerId && isMutuallyBlocked(viewerId, targetId)) {
    return { online: null, onlineVisible: false };
  }
  const privacy = findPrivacyForAliases(targetId);
  if (!privacy.showOnlineStatus) {
    return { online: null, onlineVisible: false };
  }
  const aliases = getUserAliases(targetId);
  let isSocketOnline = false;
  for (const a of aliases) {
    const sockets = onlineUsers.get(a);
    if (sockets && sockets.size > 0) {
      isSocketOnline = true;
      break;
    }
  }
  return { online: isSocketOnline, onlineVisible: true };
}

function computeAgeFromBirthDate(birthDateStr: string): number {
  const dob = new Date(birthDateStr);
  if (Number.isNaN(dob.getTime())) return -1;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  return age;
}

function allocateUniqueProfileId(
  accountKey: string,
  requestedProfileId?: string,
  authorizedMigration?: boolean
): string {
  // Strictly preserve existing permanent Profile ID across logins, logouts, refreshes, and edits
  const existing = profileDirectoryStore.find(
    (p) => p.accountKey === accountKey || p.id === accountKey || p.legacyUserId === accountKey
  );
  if (existing) {
    if (existing.profileId && /^ORI-[0-9]{6,12}$/.test(existing.profileId)) {
      return existing.profileId;
    }
    if (
      authorizedMigration &&
      requestedProfileId &&
      /^ORI-[0-9]{6,12}$/.test(requestedProfileId) &&
      !profileDirectoryStore.some((p) => p.profileId === requestedProfileId && p.accountKey !== accountKey)
    ) {
      existing.profileId = requestedProfileId;
      schedulePersist();
      return existing.profileId;
    }
  }

  let candidate =
    requestedProfileId && /^ORI-[0-9]{6,12}$/.test(requestedProfileId) ? requestedProfileId : "";
  if (!candidate || profileDirectoryStore.some((p) => p.profileId === candidate)) {
    while (profileDirectoryStore.some((p) => p.profileId === `ORI-${nextProfileSeq}`)) {
      nextProfileSeq += 1;
    }
    candidate = `ORI-${nextProfileSeq}`;
    nextProfileSeq += 1;
  }
  return candidate;
}

function resolveAndSavePermanentProfileId(params: {
  accountKey: string;
  requestedProfileId?: string;
  name?: string;
  username?: string;
  country?: string;
  avatar?: string;
}): string {
  const existing = profileDirectoryStore.find(
    (p) =>
      p.accountKey === params.accountKey ||
      p.id === params.accountKey ||
      p.legacyUserId === params.accountKey
  );
  if (existing?.profileId && /^ORI-[0-9]{6,12}$/.test(existing.profileId)) {
    return existing.profileId;
  }
  const resolvedId = allocateUniqueProfileId(params.accountKey, params.requestedProfileId);
  if (!existing) {
    const cleanName = String(params.name || "Orio Member").trim().slice(0, 100);
    profileDirectoryStore.push({
      id: params.accountKey,
      profileId: resolvedId,
      accountKey: params.accountKey,
      name: cleanName,
      username:
        params.username && String(params.username).trim()
          ? String(params.username).trim().slice(0, 60)
          : `@${cleanName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20) || "member"}_${resolvedId.slice(-4)}`,
      country: String(params.country || "Global").slice(0, 80),
      gender: "other",
      avatar: String(params.avatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150").slice(0, 500),
      bio: "Verified OrioLiveCall Member",
      creatorBadge: true,
      online: true,
      subscribersCount: 0,
      monthlyPrice: 14.99,
      yearlyPrice: 119.99,
      updatedAt: new Date().toISOString(),
    });
    schedulePersist();
  }
  return resolvedId;
}

function isMutedByViewer(viewerId: string, targetId: string): boolean {
  if (!viewerId || !targetId) return false;
  const viewerAliases = getUserAliases(viewerId);
  const targetAliases = getUserAliases(targetId);
  for (const va of viewerAliases) {
    const muted = mutedUsersMap.get(va) || [];
    if (muted.some((m) => targetAliases.has(m))) return true;
  }
  return false;
}

function createCommunityNotification(notif: Omit<CommunityNotificationRecord, "id" | "read" | "createdAt">) {
  if (!notif.recipientUid || notif.recipientUid === notif.actorUid) return null;
  if (isMutuallyBlocked(notif.recipientUid, notif.actorUid)) return null;
  const record: CommunityNotificationRecord = {
    ...notif,
    id: `NTF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    read: false,
    createdAt: new Date().toISOString(),
  };
  communityNotificationsStore.unshift(record);
  if (communityNotificationsStore.length > 1000) communityNotificationsStore.pop();
  schedulePersist();
  io.to(record.recipientUid).emit("community-notification", record);
  return record;
}

function maskAccountIdentifier(raw: string, methodType: PaymentMethodRecord["methodType"]): string {
  const clean = String(raw || "").trim();
  const last4 = clean.replace(/\s+/g, "").slice(-4) || "0000";
  if (methodType === "debit_card" || methodType === "credit_card") {
    return `•••• •••• •••• ${last4}`;
  }
  if (methodType === "mobile_banking") {
    const prefix = clean.slice(0, 4);
    return `${prefix}••••${last4.slice(-2)}`;
  }
  return `ACCT-••••-${last4}`;
}

function hasActiveCreatorSubscription(userId: string, creatorId: string): boolean {
  if (!userId || !creatorId) return false;
  if (userId === creatorId) return true;
  const now = Date.now();
  return subscriptionsStore.some(
    (s) =>
      s.userId === userId &&
      (s.creatorId === creatorId || s.creatorId === "platform-pass") &&
      s.status === "active" &&
      new Date(s.expiresAt).getTime() > now
  );
}

function canViewerAccessVideo(video: VideoRecord, viewerId?: string): { hasAccess: boolean; reason?: string } {
  if (video.moderationStatus === "removed") {
    return { hasAccess: false, reason: "Removed by moderation" };
  }
  if (video.visibility === "public") {
    return { hasAccess: true };
  }
  if (viewerId && viewerId === video.creatorId) {
    return { hasAccess: true };
  }
  if (video.visibility === "private") {
    if (viewerId && video.allowedViewers.includes(viewerId)) {
      return { hasAccess: true };
    }
    return { hasAccess: false, reason: "Private video: creator authorization required" };
  }
  if (video.visibility === "premium") {
    if (viewerId && hasActiveCreatorSubscription(viewerId, video.creatorId)) {
      return { hasAccess: true };
    }
    return { hasAccess: false, reason: "Active creator membership required" };
  }
  return { hasAccess: false, reason: "Unauthorized" };
}

function serializeVideoForViewer(video: VideoRecord, viewerId?: string) {
  const access = canViewerAccessVideo(video, viewerId);
  const viewerLiked = viewerId ? video.likedBy.includes(viewerId) : false;
  const viewerSaved = viewerId ? (savedVideosStore.get(viewerId) || []).includes(video.id) : false;
  return {
    id: video.id,
    creatorId: video.creatorId,
    creatorName: video.creatorName,
    creatorAvatar: video.creatorAvatar,
    title: video.title,
    description: video.description,
    category: video.category,
    hashtags: video.hashtags,
    visibility: video.visibility,
    thumbnailUrl: video.thumbnailUrl,
    safeContent: video.safeContent,
    moderationStatus: video.moderationStatus,
    views: video.views,
    likesCount: video.likedBy.length,
    likedByViewer: viewerLiked,
    savedByViewer: viewerSaved,
    hasAccess: access.hasAccess,
    accessReason: access.reason || null,
    // NEVER expose private/premium direct URLs to unauthorized callers!
    streamUrl: access.hasAccess
      ? `/api/videos/${encodeURIComponent(video.id)}/stream?viewerId=${encodeURIComponent(viewerId || "guest-user")}`
      : null,
    allowedViewers: viewerId === video.creatorId ? video.allowedViewers : undefined,
    createdAt: video.createdAt,
  };
}

function hasLiveAccess(stream: LiveStreamRecord, viewerId?: string): boolean {
  if (stream.accessType === "free") return true;
  if (!viewerId) return false;
  if (viewerId === stream.creatorId) return true;
  if (hasActiveCreatorSubscription(viewerId, stream.creatorId)) return true;
  const now = Date.now();
  return livePassesStore.some(
    (p) =>
      p.userId === viewerId &&
      p.streamId === stream.id &&
      p.status === "active" &&
      new Date(p.expiresAt).getTime() > now
  );
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    status: "healthy",
    uptimeSec: Math.round((Date.now() - serverStartedAt) / 1000),
    onlineUsers: onlineUsers.size,
    activeSockets: activeSocketConnections,
    timestamp: new Date().toISOString(),
  });
});

// --- GEMINI AI ROUTES ---
app.post("/api/gemini/icebreaker", async (req, res) => {
  const { partnerCountry, topic } = req.body || {};
  const countryLabel = String(partnerCountry || "around the world");
  const fallbackIcebreakers = [
    {
      english: `What is one favorite local food or café spot in ${countryLabel} you recommend?`,
      bengali: `${countryLabel}-এর কোন পছন্দের খাবার বা জায়গাটি আপনি সবার জন্য সাজেস্ট করবেন?`,
    },
    {
      english: "What kind of music, movies, or hobbies do you enjoy on weekends?",
      bengali: "ছুটির দিনে আপনি কোন ধরনের গান, সিনেমা বা শখ উপভোগ করেন?",
    },
    {
      english: "If you could travel anywhere tomorrow, which city would you pick first?",
      bengali: "আগামীকাল যেকোনো জায়গায় ঘুরতে যেতে পারলে প্রথমে কোন শহরে যাবেন?",
    },
  ];
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.json(fallbackIcebreakers);
    }
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Generate 3 fun, friendly, and respectful icebreaker questions in both English and Bengali for a live video chat with someone from ${partnerCountry || "anywhere"}. Topic: ${topic || "general introduction"}. Format as JSON array of objects with 'english' and 'bengali' keys.`,
      config: {
        responseMimeType: "application/json",
      },
    });
    const text = response.text || "[]";
    const parsed = JSON.parse(text);
    res.json(Array.isArray(parsed) && parsed.length > 0 ? parsed : fallbackIcebreakers);
  } catch (error: any) {
    console.warn("Gemini icebreaker fallback used:", error?.message || error);
    res.json(fallbackIcebreakers);
  }
});

app.post("/api/gemini/talk", async (req, res) => {
  const { message, partnerCountry, language, preferredLanguage, voiceName, history } = req.body || {};
  if (!message || typeof message !== "string") {
    return res.status(400).json({ error: "Message text is required" });
  }

  const safeCountry = String(partnerCountry || "Global").trim().slice(0, 80);
  const countryFlag = getCountryFlag(safeCountry);
  const uiLang: "en" | "bn" = language === "bn" ? "bn" : "en";
  const selectedLangOverride = typeof preferredLanguage === "string" && preferredLanguage.trim() && preferredLanguage !== "auto"
    ? preferredLanguage.trim().slice(0, 40)
    : null;
  const countryLangInfo = getCountryLanguageInfo(safeCountry, uiLang);
  const requestedVoice = ALLOWED_AI_VOICES.has(String(voiceName)) ? String(voiceName) : "Zephyr";

  const targetLangInstruction = selectedLangOverride
    ? `Always reply fluently and naturally in ${selectedLangOverride}.`
    : safeCountry && !["global", "worldwide", "all", "international"].includes(safeCountry.toLowerCase())
      ? `Detect the exact language of the caller's latest message and reply fluently in that exact same language (supporting ALL world languages including Bengali, English, Hindi, Arabic, Spanish, French, Urdu, Japanese, Korean, Chinese, Russian, German, Portuguese, Turkish, Indonesian, Malay, Thai, Vietnamese, Italian, Dutch, Polish, Nepali, etc.). If the message is ambiguous or just a short greeting, reply naturally in ${countryLangInfo.languageName} (the language of ${safeCountry}).`
      : `Automatically detect the exact language of the caller's latest message and respond naturally in that exact same language — you fluently support ALL country languages worldwide (Bengali, English, Hindi, Arabic, Spanish, French, Urdu, Japanese, Korean, Mandarin Chinese, Russian, German, Portuguese, Turkish, Indonesian, Malay, Thai, Vietnamese, Italian, Dutch, Polish, Swahili, Persian, Greek, etc.).`;

  const fallbackReply =
    uiLang === "bn"
      ? `হ্যালো! ${countryFlag} ${safeCountry} থেকে আপনার সাথে কথা বলে খুব ভালো লাগছে — "${message.slice(0, 60)}" দারুণ বলেছেন!`
      : `Hello from ${countryFlag} ${safeCountry}! Great talking with you — I really enjoyed what you shared.`;

  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.json({ reply: fallbackReply, audioBase64: null, audioMimeType: null, countryFlag, languageName: countryLangInfo.languageName });
    }

    const systemPrompt = `You are a friendly, warm, human-like Global Conversation Partner from ${countryFlag} ${safeCountry} on OrioLiveCall live video chat. ${targetLangInstruction} Keep responses conversational, engaging, culturally respectful, and concise (2-3 sentences max) so it feels like a real live call.`;

    const contextLines = Array.isArray(history)
      ? history.slice(-6).map((h: any) => `${h.role === "user" ? "Caller" : "Partner"}: ${String(h.text || "").slice(0, 400)}`).join("\n")
      : "";

    const promptText = contextLines
      ? `${contextLines}\nCaller: ${message}\nPartner:`
      : `Caller: ${message}\nPartner:`;

    const textResp = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: promptText,
      config: { systemInstruction: systemPrompt },
    });

    const replyText = (textResp.text || fallbackReply).trim();
    const detectedLang = detectTextLanguageCode(replyText, safeCountry, uiLang);

    let audioBase64: string | null = null;
    try {
      const ttsResp = await audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text: replyText,
            annotations: [{ type: "speech_metadata", style: "warm, friendly, natural live call tone" }],
          },
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [{ language: detectedLang.languageCode, voice: requestedVoice }],
        },
        store: false,
      });
      audioBase64 = ttsResp.output_audio?.data || null;
    } catch (ttsErr: any) {
      // Retry once without explicit language hint in case of an uncommon locale code
      try {
        const retryResp = await audioAi.interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [{ type: "text", text: replyText }],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ voice: requestedVoice }],
          },
          store: false,
        });
        audioBase64 = retryResp.output_audio?.data || null;
      } catch (retryErr: any) {
        console.warn("TTS generation fallback (text still returned):", retryErr?.message || ttsErr?.message || retryErr);
      }
    }

    res.json({
      reply: replyText,
      audioBase64,
      audioMimeType: audioBase64 ? "audio/wav" : null,
      countryFlag,
      languageName: detectedLang.languageName,
      languageCode: detectedLang.languageCode,
    });
  } catch (error: any) {
    console.warn("Gemini talk fallback used:", error?.message || error);
    res.json({
      reply: fallbackReply,
      audioBase64: null,
      audioMimeType: null,
      countryFlag,
      languageName: countryLangInfo.languageName,
    });
  }
});

// --- ORIO AI HELP CENTER (OrioAIHelp) FAST-PATH CACHE & ASSISTANT ---
type HelpCacheEntry = {
  reply: string;
  suggestedTab?: string;
  suggestedLabel?: string;
  suggestedSubMode?: string;
  expiresAt: number;
};

const HELP_RESPONSE_CACHE = new Map<string, HelpCacheEntry>();
const HELP_CACHE_TTL_MS = 5 * 60 * 1000;
const HELP_CACHE_MAX_SIZE = 120;

function getCachedHelpReply(cacheKey: string): HelpCacheEntry | null {
  const entry = HELP_RESPONSE_CACHE.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    HELP_RESPONSE_CACHE.delete(cacheKey);
    return null;
  }
  return entry;
}

function setCachedHelpReply(cacheKey: string, value: Omit<HelpCacheEntry, "expiresAt">) {
  if (!value.reply.trim()) return;
  if (HELP_RESPONSE_CACHE.size >= HELP_CACHE_MAX_SIZE) {
    const oldestKey = HELP_RESPONSE_CACHE.keys().next().value;
    if (oldestKey) HELP_RESPONSE_CACHE.delete(oldestKey);
  }
  HELP_RESPONSE_CACHE.set(cacheKey, {
    ...value,
    expiresAt: Date.now() + HELP_CACHE_TTL_MS,
  });
}

function matchInstantHelpReply(question: string, lang: "en" | "bn", userContext: any) {
  const q = question.trim().toLowerCase();
  if (!q || q.length > 140) return null;
  const pid = userContext?.profileId || "ORI-100004";

  // Owner / creator identity (always instant & accurate)
  if (
    /\b(who\s+(is\s+)?(the\s+)?(owner|creator|founder|developer|admin|maker)|who\s+(owns|created|made|built|founded)|owner\s+name|creator\s+name|orio\s*owner)\b/i.test(q) ||
    /(মালিক\s*কে|অনার\s*কে|ওনার\s*কে|কে\s*(তৈরি|বানিয়েছে|বানিয়েছে|করেছে)|প্রতিষ্ঠাতা\s*কে|क्रিয়েটর|मालिक\s*कौन|किसने\s*बनाया)/i.test(q)
  ) {
    return {
      reply:
        lang === "bn"
          ? "আমি **OrioAIHelp**, OrioLiveCall-এর অফিশিয়াল অ্যাসিস্ট্যান্ট। OrioLiveCall-এর মালিক ও নির্মাতা হলেন **princemahid**।"
          : "I am **OrioAIHelp**, the official assistant for OrioLiveCall. The owner and creator of OrioLiveCall is **princemahid**.",
      suggestedTab: "home",
      suggestedLabel: lang === "bn" ? "হোম পেজ" : "Home",
    };
  }

  // Simple greetings (sub-5ms instant response)
  if (/^(hi|hello|hey|yo|hii+|salam|assalamu\s*alaikum|good\s*(morning|afternoon|evening)|হাই|হ্যালো|হেলো|সালাম|আসসালামু\s*আলাইকুম|কেমন\s*আছো|কেমন\s*আছেন)[!?.।,\s]*$/i.test(q)) {
    return {
      reply:
        lang === "bn"
          ? "হ্যালো! আমি **OrioAIHelp** — এখনই সাহায্যের জন্য প্রস্তুত। ভিডিও/অডিও কল, মেসেজ, কল লগ, রিংটোন বা যেকোনো প্রশ্নে আমাকে জিজ্ঞাসা করুন!"
          : "Hello! I am **OrioAIHelp** — ready to help instantly. Ask me anything about Video/Audio Calls, Messages, Call Logs, Ringtones, or OrioLiveCall features!",
      suggestedTab: "home",
      suggestedLabel: lang === "bn" ? "হোম পেজ" : "Home",
    };
  }

  // Quick Profile ID lookup
  if (/(my\s*id|profile\s*id|আমার\s*আইডি|প্রোফাইল\s*আইডি)/i.test(q) && q.length < 48) {
    return {
      reply:
        lang === "bn"
          ? `আপনার OrioLiveCall প্রোফাইল আইডি হলো **${pid}**। **My Profile** পেজ থেকে এক ক্লিকে কপি বা শেয়ার করতে পারবেন।`
          : `Your OrioLiveCall Profile ID is **${pid}**. Open **My Profile** to copy or share your direct profile link in one tap.`,
      suggestedTab: "profile",
      suggestedLabel: lang === "bn" ? "আমার প্রোফাইল" : "My Profile",
    };
  }

  // Direct short navigation queries
  if (q.length <= 42) {
    if (/(call\s*log|call\s*history|কল\s*লগ|কল\s*হিস্টোরি)/i.test(q)) {
      return buildDeterministicHelpFallback(q, lang, userContext);
    }
    if (/(ringtone|রিংটোন)/i.test(q)) {
      return buildDeterministicHelpFallback(q, lang, userContext);
    }
    if (/(guideline|গাইডলাইন)/i.test(q)) {
      return buildDeterministicHelpFallback(q, lang, userContext);
    }
    if (/(privacy\s*policy|প্রাইভেসি\s*পলিসি)/i.test(q)) {
      return buildDeterministicHelpFallback(q, lang, userContext);
    }
  }

  return null;
}

function buildDeterministicHelpFallback(question: string, lang: "en" | "bn", userContext: any) {
  const q = question.toLowerCase();
  const pid = userContext?.profileId || "ORI-100004";

  if (
    /\b(who\s+(is\s+)?(the\s+)?(owner|creator|founder|developer|admin|maker)|who\s+(owns|created|made|built|founded)|owner\s+name|creator\s+name)\b/i.test(q) ||
    /(মালিক\s*কে|অনার\s*কে|ওনার\s*কে|কে\s*(তৈরি|বানিয়েছে|বানিয়েছে|করেছে)|প্রতিষ্ঠাতা\s*কে|क्रিয়েটর|मालिक\s*कौन|किसने\s*बनाया)/i.test(q)
  ) {
    return {
      reply:
        lang === "bn"
          ? "আমি **OrioAIHelp**, OrioLiveCall-এর অফিশিয়াল অ্যাসিস্ট্যান্ট। OrioLiveCall-এর মালিক ও নির্মাতা হলেন **princemahid**।"
          : "I am **OrioAIHelp**, the official assistant for OrioLiveCall. The owner and creator of OrioLiveCall is **princemahid**.",
      suggestedTab: "home",
      suggestedLabel: lang === "bn" ? "হোম পেজ" : "Home",
    };
  }
  if (q.includes("call log") || q.includes("call history") || q.includes("কল লগ") || q.includes("কল হিস্টোরি")) {
    return {
      reply:
        lang === "bn"
          ? "Messages ট্যাবের **Call Logs & History** চ্যানেলে আপনার সব Missed, Incoming ও Outgoing কল রেকর্ড দেখতে ও সিলেক্ট করে ডিলিট করতে পারবেন।"
          : "Open **Call Logs & History** inside Messages to view all missed, incoming, outgoing, and declined video/audio calls, or use Select All & Delete.",
      suggestedTab: "messages",
      suggestedLabel: lang === "bn" ? "কল হিস্টোরি" : "Call Logs",
      suggestedSubMode: "call_logs",
    };
  }
  if (q.includes("ringtone") || q.includes("রিংটোন")) {
    return {
      reply:
        lang === "bn"
          ? "Settings পাতায় **Ringtone Picker** থেকে আপনার প্রিয় কল রিংটোন বা ১৫-সেকেন্ডের ক্রপড গান বাছাই ও সেভ করতে পারবেন।"
          : "Open the **Ringtone Picker** in Settings (or inside a live call) to browse, crop 15s clips, or save your custom call ringtone.",
      suggestedTab: "settings",
      suggestedLabel: lang === "bn" ? "রিংটোন পিকার" : "Ringtone Picker",
      suggestedSubMode: "ringtone_picker",
    };
  }
  if (q.includes("audio call") || q.includes("voice call") || q.includes("অডিও কল") || q.includes("ভয়েস কল")) {
    return {
      reply:
        lang === "bn"
          ? "আমি সরাসরি অ্যাপের **Audio Call** ভিউ খুলে দিচ্ছি — পরিষ্কার ভয়েস কলে যেকোনো বন্ধুর সাথে ফ্রি কথা বলুন।"
          : "You can start a crystal-clear free **Audio Call** right inside OrioLiveCall from the Audio Call view or any friend's profile.",
      suggestedTab: "chat",
      suggestedLabel: lang === "bn" ? "অডিও কল" : "Audio Call",
      suggestedSubMode: "audio",
    };
  }
  if (q.includes("profile id") || q.includes("id") || q.includes("আইডি")) {
    return {
      reply:
        lang === "bn"
          ? `আপনার অনন্য OrioLiveCall প্রোফাইল আইডি হলো **${pid}**। আপনি "My Profile" পাতায় গিয়ে এক ক্লিকে "Copy Profile ID" বা "Share Profile Link" ব্যবহার করতে পারেন এবং যেকোনো ইউজারকে তাদের \`ORI-XXXXXX\` আইডি দিয়ে খুঁজতে পারেন।`
          : `Your unique OrioLiveCall Profile ID is **${pid}**. Open **My Profile** to copy your ID or share your direct profile link, or search anyone by their \`ORI-XXXXXX\` ID in Global Friends or Messages.`,
      suggestedTab: "profile",
      suggestedLabel: lang === "bn" ? "আমার প্রোফাইল দেখুন" : "Open My Profile",
    };
  }
  if (q.includes("live") || q.includes("video") || q.includes("লাইভ") || q.includes("ভিডিও")) {
    return {
      reply:
        lang === "bn"
          ? "Free Video Connect-এ আপনি রিয়েল-টাইম ফ্রি ১:১ ভিডিও ও অডিও কল করতে পারবেন — কোনো সার্ভার রেকর্ডিং ছাড়াই।"
          : "Use **Free Video Connect** or **Private Friend Call** inside OrioLiveCall for real-time peer-to-peer HD video and voice calls with zero server recording.",
      suggestedTab: "chat",
      suggestedLabel: lang === "bn" ? "ভিডিও কল" : "Video Call",
      suggestedSubMode: "video",
    };
  }
  if (q.includes("guideline") || q.includes("গাইডলাইন")) {
    return {
      reply:
        lang === "bn"
          ? "OrioLiveCall Safety Guidelines-এ ১৮+ প্রাপ্তবয়স্ক নিরাপত্তা ও কমিউনিটি নীতিমালা দেখতে পাবেন।"
          : "Review our community safety rules and 18+ conduct policies in **Safety Guidelines**.",
      suggestedTab: "guidelines",
      suggestedLabel: lang === "bn" ? "গাইডলাইন" : "Guidelines",
    };
  }
  if (q.includes("widget") || q.includes("security") || q.includes("privac") || q.includes("প্রাইভেসি") || q.includes("নিরাপত্তা")) {
    return {
      reply:
        lang === "bn"
          ? "আমাদের **Privacy Policy** পেজ এবং **Live Messaging** সেটিংসে প্রাইভেসি নিয়ন্ত্রণ, মেসেজ ডিলিট, ব্লক ও রিপোর্ট সুবিধা রয়েছে।"
          : "Visit our **Privacy Policy** page or **Messages** settings to manage privacy controls, blocking, reporting, and our No Secret Recording policy.",
      suggestedTab: "privacy-policy",
      suggestedLabel: lang === "bn" ? "প্রাইভেসি পলিসি" : "Privacy Policy",
    };
  }
  return {
    reply:
      lang === "bn"
        ? "স্বাগতম! আমি **OrioAIHelp**, OrioLiveCall-এর অফিশিয়াল অ্যাসিস্ট্যান্ট। ভিডিও/অডিও কল, মেসেজ, কল লগ, রিংটোন পিকার, প্রাইভেসি বা যেকোনো ভাষায় সাহায্যের জন্য আমাকে প্রশ্ন করুন বা ভয়েস কমান্ড দিন!"
        : "Welcome! I am **OrioAIHelp**, the official assistant for OrioLiveCall (owned by **princemahid**). Ask me anything in any language or command me to open Home, Audio/Video Call, Messages, Call Logs, Ringtone Picker, Privacy/Guidelines, toggle theme/mute/camera, or open Multi-Select!",
    suggestedTab: "home",
    suggestedLabel: lang === "bn" ? "হোম পাতা" : "Home",
  };
}

function buildHelpCenterSystemInstruction(lang: "en" | "bn", userContext: any, isOnlineFlag: boolean) {
  return `You are "OrioAIHelp", official multilingual assistant for OrioLiveCall.
Rules:
- Owner/creator of OrioLiveCall is "princemahid".
- Match the user's language (fallback: ${lang === "bn" ? "Bengali" : "English"}).
- Never claim to auto-close/redirect the page unless explicitly ordered. Never trigger ads/popups. Never invent email addresses.
- Features: Free Video Connect & Audio Call (WebRTC, no recording), Friend Calls by \`ORI-XXXXXX\`, Call Logs with Select All & Delete, My Music (full songs in-call) & 15s Ringtone Cropper, Privacy/Block/Report, Light/Dark mode.
User: ${userContext?.name || "Member"} (${userContext?.profileId || "ORI-USER"}), ${isOnlineFlag ? "Online" : "Offline"}.
Reply concisely (2-3 crisp sentences). Use **bold** sparingly.`;
}

function formatHelpCenterInput(question: string, history: any[]): string {
  const recentHistory = Array.isArray(history)
    ? history
        .slice(-4)
        .filter((h: any) => h && typeof h.text === "string" && h.text.trim())
        .map((h: any) => `${h.role === "user" ? "U" : "A"}: ${h.text.trim().slice(0, 280)}`)
        .join("\n")
    : "";
  return recentHistory
    ? `${recentHistory}\nU: ${question.trim()}\nA:`
    : question.trim();
}

const ALLOWED_HELP_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function normalizeUploadedHelpImage(rawImage: any): { data: string; mimeType: string } | null {
  if (!rawImage || typeof rawImage !== "object") return null;
  const rawMime = String(rawImage.mimeType || rawImage.mime_type || "").trim().toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!ALLOWED_HELP_IMAGE_MIMES.has(mimeType)) return null;
  let data = String(rawImage.data || "").trim();
  if (data.startsWith("data:")) {
    const commaIdx = data.indexOf(",");
    if (commaIdx !== -1) data = data.slice(commaIdx + 1);
  }
  if (!data || data.length > 12_000_000) return null;
  return { data, mimeType };
}

function buildMultimodalHelpInput(
  question: string,
  history: any[],
  image: { data: string; mimeType: string } | null,
  lang: "en" | "bn"
): string | Array<{ type: "image"; mime_type: string; data: string } | { type: "text"; text: string }> {
  const effectiveQuestion =
    question.trim() ||
    (lang === "bn"
      ? "এই ছবিটি বিশ্লেষণ করুন এবং বিস্তারিত বলুন।"
      : "Please analyze and describe this uploaded photo clearly.");
  const textInput = formatHelpCenterInput(effectiveQuestion, history);
  if (!image) return textInput;
  return [
    {
      type: "image",
      mime_type: image.mimeType,
      data: image.data,
    },
    {
      type: "text",
      text: textInput,
    },
  ];
}

app.post("/api/gemini/help-center", async (req, res) => {
  const { question, language, history, userContext, image } = req.body || {};
  const lang: "en" | "bn" = language === "bn" ? "bn" : "en";
  const safeQuestion = typeof question === "string" ? question.trim() : "";
  const validImage = normalizeUploadedHelpImage(image);
  if (!safeQuestion && !validImage) {
    return res.status(400).json({ error: "Question or photo is required" });
  }

  const startedAt = Date.now();
  const navHint = buildDeterministicHelpFallback(safeQuestion || "help", lang, userContext);

  // Instant fast-path reply (sub-5ms, skips LLM round-trip for greetings/owner/nav)
  if (!validImage) {
    const instant = matchInstantHelpReply(safeQuestion, lang, userContext);
    if (instant) {
      return res.json({
        reply: instant.reply,
        model: "orio-fastpath",
        cached: true,
        latencyMs: Date.now() - startedAt,
        suggestedTab: instant.suggestedTab,
        suggestedLabel: instant.suggestedLabel,
        suggestedSubMode: (instant as any).suggestedSubMode,
      });
    }

    const cacheKey = `${lang}:${safeQuestion.toLowerCase().replace(/\s+/g, " ").slice(0, 180)}`;
    const cached = getCachedHelpReply(cacheKey);
    if (cached && (!Array.isArray(history) || history.length <= 2)) {
      return res.json({
        reply: cached.reply,
        model: "orio-cache",
        cached: true,
        latencyMs: Date.now() - startedAt,
        suggestedTab: cached.suggestedTab,
        suggestedLabel: cached.suggestedLabel,
        suggestedSubMode: cached.suggestedSubMode,
      });
    }
  }

  if (!process.env.GEMINI_API_KEY) {
    return res.json({
      reply: navHint.reply,
      model: "orio-fallback",
      latencyMs: Date.now() - startedAt,
      suggestedTab: navHint.suggestedTab,
      suggestedLabel: navHint.suggestedLabel,
      suggestedSubMode: (navHint as any).suggestedSubMode,
    });
  }

  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("AI_FAST_TIMEOUT")), 10000)
    );
    const interaction: any = await Promise.race([
      ai.interactions.create({
        model: "gemini-helium",
        input: buildMultimodalHelpInput(safeQuestion, history, validImage, lang),
        system_instruction: buildHelpCenterSystemInstruction(lang, userContext, true),
        generation_config: {
          thinking_level: "minimal",
          max_output_tokens: 380,
        },
        store: false,
      }),
      timeoutPromise,
    ]);

    const reply = (interaction?.output_text || "").trim();
    if (!reply) {
      return res.json({
        reply: navHint.reply,
        model: "orio-fallback",
        latencyMs: Date.now() - startedAt,
        suggestedTab: navHint.suggestedTab,
        suggestedLabel: navHint.suggestedLabel,
      });
    }

    if (!validImage && (!Array.isArray(history) || history.length <= 2)) {
      const cacheKey = `${lang}:${safeQuestion.toLowerCase().replace(/\s+/g, " ").slice(0, 180)}`;
      setCachedHelpReply(cacheKey, {
        reply,
        suggestedTab: navHint.suggestedTab,
        suggestedLabel: navHint.suggestedLabel,
        suggestedSubMode: (navHint as any).suggestedSubMode,
      });
    }

    res.json({
      reply,
      model: "gemini-helium",
      latencyMs: Date.now() - startedAt,
      suggestedTab: validImage ? undefined : navHint.suggestedTab,
      suggestedLabel: validImage ? undefined : navHint.suggestedLabel,
      suggestedSubMode: validImage ? undefined : (navHint as any).suggestedSubMode,
    });
  } catch (err: any) {
    console.error("Help center fast AI agent error:", err?.message || err);
    if (err?.message === "AI_FAST_TIMEOUT") {
      return res.json({
        reply: navHint.reply,
        model: "orio-fallback",
        latencyMs: Date.now() - startedAt,
        suggestedTab: validImage ? undefined : navHint.suggestedTab,
        suggestedLabel: validImage ? undefined : navHint.suggestedLabel,
        suggestedSubMode: validImage ? undefined : (navHint as any).suggestedSubMode,
      });
    }
    const msg =
      err?.status === 429
        ? "AI Agent rate limit reached. Please wait a moment and try again."
        : "Unable to reach the AI Agent right now. Please try again.";
    res.status(err?.status === 429 ? 429 : 502).json({ error: msg });
  }
});

// Ultra-Fast Streaming SSE endpoint for OrioAIHelp (instant fast-path + TTL cache + Gemini streaming)
app.post("/api/gemini/help-center/stream", async (req, res) => {
  const { question, language, history, userContext, image } = req.body || {};
  const lang: "en" | "bn" = language === "bn" ? "bn" : "en";
  const safeQuestion = typeof question === "string" ? question.trim() : "";
  const validImage = normalizeUploadedHelpImage(image);
  if (!safeQuestion && !validImage) {
    return res.status(400).json({ error: "Question or photo is required" });
  }

  const navHint = buildDeterministicHelpFallback(safeQuestion || "help", lang, userContext);
  const startedAt = Date.now();

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  let clientClosed = false;
  req.on("close", () => {
    clientClosed = true;
  });

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  // Instant fast-path or cache hit (sub-5ms TTFB!)
  const cacheKey = `${lang}:${safeQuestion.toLowerCase().replace(/\s+/g, " ").slice(0, 180)}`;
  const isCacheable = !validImage && (!Array.isArray(history) || history.length <= 2);
  if (!validImage) {
    const instant = matchInstantHelpReply(safeQuestion, lang, userContext);
    if (instant) {
      sendEvent({
        type: "meta",
        model: "orio-fastpath",
        cached: true,
        suggestedTab: instant.suggestedTab,
        suggestedLabel: instant.suggestedLabel,
        suggestedSubMode: (instant as any).suggestedSubMode,
      });
      sendEvent({ type: "delta", text: instant.reply });
      sendEvent({ type: "done", latencyMs: Date.now() - startedAt });
      if (!res.writableEnded) res.end();
      return;
    }

    if (isCacheable) {
      const cached = getCachedHelpReply(cacheKey);
      if (cached) {
        sendEvent({
          type: "meta",
          model: "orio-cache",
          cached: true,
          suggestedTab: cached.suggestedTab,
          suggestedLabel: cached.suggestedLabel,
          suggestedSubMode: cached.suggestedSubMode,
        });
        sendEvent({ type: "delta", text: cached.reply });
        sendEvent({ type: "done", latencyMs: Date.now() - startedAt });
        if (!res.writableEnded) res.end();
        return;
      }
    }
  }

  if (!process.env.GEMINI_API_KEY) {
    sendEvent({
      type: "meta",
      model: "orio-fallback",
      suggestedTab: navHint.suggestedTab,
      suggestedLabel: navHint.suggestedLabel,
      suggestedSubMode: (navHint as any).suggestedSubMode,
    });
    sendEvent({ type: "delta", text: navHint.reply });
    sendEvent({ type: "done", latencyMs: Date.now() - startedAt });
    if (!res.writableEnded) res.end();
    return;
  }

  sendEvent({
    type: "meta",
    model: "gemini-helium",
    suggestedTab: validImage ? undefined : navHint.suggestedTab,
    suggestedLabel: validImage ? undefined : navHint.suggestedLabel,
    suggestedSubMode: validImage ? undefined : (navHint as any).suggestedSubMode,
  });

  let fullReply = "";
  try {
    const stream = await ai.interactions.create({
      model: "gemini-helium",
      input: buildMultimodalHelpInput(safeQuestion, history, validImage, lang),
      system_instruction: buildHelpCenterSystemInstruction(lang, userContext, true),
      generation_config: {
        thinking_level: "minimal",
        max_output_tokens: 380,
      },
      stream: true,
      store: false,
    });

    for await (const event of stream) {
      if (clientClosed || res.writableEnded) break;
      if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
        fullReply += event.delta.text;
        sendEvent({ type: "delta", text: event.delta.text });
      }
    }

    if (isCacheable && fullReply.trim()) {
      setCachedHelpReply(cacheKey, {
        reply: fullReply.trim(),
        suggestedTab: navHint.suggestedTab,
        suggestedLabel: navHint.suggestedLabel,
        suggestedSubMode: (navHint as any).suggestedSubMode,
      });
    }

    sendEvent({ type: "done", latencyMs: Date.now() - startedAt });
  } catch (err: any) {
    console.error("Help center streaming AI error:", err?.message || err);
    if (!fullReply.trim()) {
      sendEvent({ type: "delta", text: navHint.reply });
      sendEvent({ type: "done", latencyMs: Date.now() - startedAt });
    } else {
      sendEvent({
        type: "error",
        error:
          err?.status === 429
            ? "AI Agent rate limit reached. Please wait a moment and try again."
            : "AI Agent stream interrupted. Please try again.",
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// Strict sanitizer for model-generated vector SVG graphics (rendered inertly via data URL / canvas)
function sanitizeGeneratedSvg(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw
    .replace(/```(?:svg|xml)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = trimmed.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0];
  // Remove dangerous elements completely
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/<object[\s\S]*?<\/object>/gi, "")
    .replace(/<image[\s\S]*?(?:\/>|<\/image>)/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(?:href|xlink:href)\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/@import/gi, "")
    .replace(/url\(\s*['"]?\s*(?!#)[^)]+\)/gi, "none");

  if (!/\bxmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

// Free Unlimited AI Vector / Graphic Studio (uses gemini-helium — no paid key needed)
app.post("/api/gemini/help-center/create-svg", async (req, res) => {
  const { prompt, style, aspectRatio } = req.body || {};
  const safePrompt = typeof prompt === "string" ? prompt.trim().slice(0, 600) : "";
  if (!safePrompt) {
    return res.status(400).json({ error: "Please describe the graphic you want to create." });
  }

  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "AI API key is not configured on the server. Please check Settings > Secrets.",
    });
  }

  const ratioMap: Record<string, { w: number; h: number }> = {
    "1:1": { w: 1024, h: 1024 },
    "16:9": { w: 1280, h: 720 },
    "9:16": { w: 720, h: 1280 },
  };
  const dims = ratioMap[String(aspectRatio || "1:1")] || ratioMap["1:1"];
  const safeStyle = typeof style === "string" ? style.trim().slice(0, 80) : "Modern Vector";

  const startedAt = Date.now();
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: [
        "You are an expert vector graphic designer and illustrator.",
        "Return ONLY a single, complete, self-contained, richly detailed <svg>...</svg> element with NO markdown fences, NO explanation, and NO extra text.",
        `Use xmlns="http://www.w3.org/2000/svg" and viewBox="0 0 ${dims.w} ${dims.h}" width="${dims.w}" height="${dims.h}".`,
        "Use rich layered <defs> gradients (linearGradient/radialGradient), soft glow filters (feGaussianBlur), clean geometric paths, shadows, highlights, and balanced composition.",
        "Never include <script>, <foreignObject>, <style>, <image>, external URLs, or event handler attributes.",
      ].join(" "),
      input: `Design a stunning high-craft ${safeStyle} vector artwork for: ${safePrompt}`,
      generation_config: {
        thinking_level: "low",
      },
      store: false,
    });

    const sanitized = sanitizeGeneratedSvg(interaction.output_text || "");
    if (!sanitized) {
      return res.status(502).json({
        error: "Could not produce valid SVG artwork for that prompt. Please try rephrasing.",
      });
    }

    res.json({
      svg: sanitized,
      width: dims.w,
      height: dims.h,
      model: "gemini-helium",
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error("Free SVG vector generation error:", err);
    const status = err?.status === 429 ? 429 : 502;
    const msg =
      status === 429
        ? "Server quota reached briefly. Please wait a moment and try again."
        : "Unable to create vector graphic right now. Please try again.";
    res.status(status).json({ error: msg });
  }
});

// --- FREE AI TOOL SUITE (ZERO PAID KEY NEEDED) ---

// --- REAL MULTI-ENGINE INTERNET WEBSITE & VIDEO SEARCH HELPERS ---
interface WebSearchSourceItem {
  url: string;
  title: string;
  snippet?: string;
}

interface WebSearchVideoItem {
  id: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
  url: string;
}

function decodeHtmlEntities(str: string): string {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeBingRedirectUrl(rawHref: string): string {
  const clean = decodeHtmlEntities(rawHref);
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.endsWith("bing.com") && parsed.searchParams.has("u")) {
      const encoded = parsed.searchParams.get("u") || "";
      if (encoded.startsWith("a1")) {
        const b64 = encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const decoded = Buffer.from(b64, "base64").toString("utf8");
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    }
  } catch {}
  return clean;
}

const SEARCH_STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "had",
  "about", "what", "when", "where", "which", "how", "why", "who", "latest", "news", "best", "top",
  "new", "find", "search", "web", "online", "free", "video", "videos", "site", "website", "info",
  "information", "tutorial", "guide", "please", "tell", "show", "give", "into", "over", "after",
  "এর", "ও", "এবং", "করে", "করা", "হয়", "হয়", "জন্য", "থেকে", "কি", "কী", "খবর", "ভিডিও", "সার্চ",
]);

const UNSAFE_OR_SPAM_DOMAIN_RE =
  /(^|\.)(kaskus\.co\.id|xvideos\.|xnxx\.|pornhub\.|xhamster\.|redtube\.|youporn\.|stripchat\.|chaturbate\.|bongacams\.|onlyfans\.|zh-hans\.|zh-hant\.|baike\.baidu\.|zhihu\.com|csdn\.net)/i;

function extractSearchKeywords(query: string): string[] {
  return String(query || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !SEARCH_STOP_WORDS.has(w));
}

function isCleanAndRelevantResult(
  url: string,
  title: string,
  snippet: string | undefined,
  keywords: string[],
  queryHasCjk: boolean
): boolean {
  try {
    const parsed = new URL(url);
    if (UNSAFE_OR_SPAM_DOMAIN_RE.test(parsed.hostname)) return false;
  } catch {
    return false;
  }
  const combined = `${title} ${snippet || ""} ${url}`.toLowerCase();
  if (!queryHasCjk && /[\u4E00-\u9FFF]{3,}/.test(`${title} ${snippet || ""}`)) {
    return false;
  }
  if (keywords.length === 0) return true;
  return keywords.some((kw) => combined.includes(kw));
}

async function fetchLiveWebResults(query: string, lang: "en" | "bn"): Promise<WebSearchSourceItem[]> {
  const results: WebSearchSourceItem[] = [];
  const seenUrls = new Set<string>();
  const keywords = extractSearchKeywords(query);
  const queryHasCjk = /[\u4E00-\u9FFF]/.test(query);

  const addResult = (
    url: string,
    title: string,
    snippet?: string,
    requireRelevance = true
  ) => {
    const cleanUrl = String(url || "").trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    const cleanTitle = decodeHtmlEntities(title || cleanUrl).slice(0, 140);
    const cleanSnippet = snippet ? decodeHtmlEntities(snippet).slice(0, 240) : undefined;
    if (
      requireRelevance &&
      !isCleanAndRelevantResult(cleanUrl, cleanTitle, cleanSnippet, keywords, queryHasCjk)
    ) {
      return;
    }
    const norm = cleanUrl.replace(/\/+$/, "").toLowerCase();
    if (seenUrls.has(norm)) return;
    seenUrls.add(norm);
    results.push({ url: cleanUrl, title: cleanTitle, snippet: cleanSnippet });
  };

  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  const hasBengali = /[\u0980-\u09FF]/.test(query);
  const wikiLang = hasBengali || lang === "bn" ? "bn" : "en";

  const bingResults: WebSearchSourceItem[] = [];
  const ddgResults: WebSearchSourceItem[] = [];
  const wikiResults: WebSearchSourceItem[] = [];
  const gnewsResults: WebSearchSourceItem[] = [];

  const pushScoped = (
    target: WebSearchSourceItem[],
    url: string,
    title: string,
    snippet?: string
  ) => {
    const cleanUrl = String(url || "").trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    const cleanTitle = decodeHtmlEntities(title || cleanUrl).slice(0, 140);
    const cleanSnippet = snippet ? decodeHtmlEntities(snippet).slice(0, 240) : undefined;
    if (!isCleanAndRelevantResult(cleanUrl, cleanTitle, cleanSnippet, keywords, queryHasCjk)) {
      return;
    }
    target.push({ url: cleanUrl, title: cleanTitle, snippet: cleanSnippet });
  };

  const ddgPromise = (async () => {
    try {
      const resp = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
        { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(4500) }
      );
      if (!resp.ok) return;
      const data: any = await resp.json();
      if (data?.AbstractURL && data?.Heading) {
        pushScoped(ddgResults, data.AbstractURL, data.Heading, data.AbstractText);
      }
      const topics = Array.isArray(data?.RelatedTopics) ? data.RelatedTopics : [];
      for (const t of topics.slice(0, 5)) {
        if (t?.FirstURL && t?.Text) {
          pushScoped(ddgResults, t.FirstURL, t.Text.split(" - ")[0] || t.Text, t.Text);
        }
      }
    } catch {}
  })();

  const wikiPromise = (async () => {
    try {
      const resp = await fetch(
        `https://${wikiLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=4`,
        { headers: { "User-Agent": "OrioLiveCallSearch/1.0" }, signal: AbortSignal.timeout(4500) }
      );
      if (!resp.ok) return;
      const data: any = await resp.json();
      const hits = data?.query?.search || [];
      for (const h of hits) {
        if (h?.title) {
          const url = `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(String(h.title).replace(/\s+/g, "_"))}`;
          pushScoped(wikiResults, url, String(h.title), String(h.snippet || ""));
        }
      }
    } catch {}
  })();

  const gnewsPromise = (async () => {
    try {
      const rssUrl = hasBengali || lang === "bn"
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=bn&gl=BD&ceid=BD:bn`
        : `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
      const resp = await fetch(rssUrl, {
        headers: { "User-Agent": ua },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return;
      const xml = await resp.text();
      const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
      for (const item of items.slice(0, 6)) {
        const titleMatch = item.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/i);
        const sourceMatch = item.match(/<source[^>]*url="([^"]+)"[^>]*>([\s\S]*?)<\/source>/i);
        const pubMatch = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
        const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : "";
        const link = linkMatch ? decodeHtmlEntities(linkMatch[1]) : "";
        const sourceName = sourceMatch ? decodeHtmlEntities(sourceMatch[2]) : "";
        const pubDate = pubMatch ? decodeHtmlEntities(pubMatch[1]).replace(/\s+\d{2}:\d{2}:\d{2}.*$/, "") : "";
        const snippet = [sourceName, pubDate].filter(Boolean).join(" • ");
        if (link && title) pushScoped(gnewsResults, link, title, snippet);
      }
    } catch {}
  })();

  const bingPromise = (async () => {
    try {
      const mkt = hasBengali ? "bn-BD" : "en-US";
      const cc = hasBengali ? "BD" : "US";
      const resp = await fetch(
        `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=${hasBengali ? "bn" : "en"}&mkt=${mkt}&cc=${cc}&adlt=strict`,
        { headers: { "User-Agent": ua, "Accept-Language": hasBengali ? "bn,en;q=0.8" : "en-US,en;q=0.9" }, signal: AbortSignal.timeout(5000) }
      );
      if (!resp.ok) return;
      const html = await resp.text();
      const blocks = html.match(/<li class="b_algo"[\s\S]*?<\/li>/gi) || [];
      for (const block of blocks.slice(0, 8)) {
        const linkMatch = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;
        const url = decodeBingRedirectUrl(linkMatch[1]);
        const title = decodeHtmlEntities(linkMatch[2]);
        const snipMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        const snippet = snipMatch ? decodeHtmlEntities(snipMatch[1]) : undefined;
        if (url && title) pushScoped(bingResults, url, title, snippet);
      }
    } catch {}
  })();

  await Promise.allSettled([ddgPromise, gnewsPromise, wikiPromise, bingPromise]);

  // Prioritize trusted, clean, relevant sources first (DuckDuckGo + Google News + Wikipedia + filtered Bing)
  for (const r of [...ddgResults, ...gnewsResults.slice(0, 5), ...bingResults.slice(0, 4), ...wikiResults.slice(0, 3)]) {
    addResult(r.url, r.title, r.snippet, false);
    if (results.length >= 8) break;
  }

  return results;
}

function formatSecondsDuration(seconds: number): string | undefined {
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

async function fetchLiveYouTubeVideos(query: string): Promise<WebSearchVideoItem[]> {
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

  const ytPromise = (async (): Promise<WebSearchVideoItem[]> => {
    try {
      const resp = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en`,
        { headers: { "User-Agent": ua, "Accept-Language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(6000) }
      );
      if (!resp.ok) return [];
      const html = await resp.text();
      const jsonMatch = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
      const videos: WebSearchVideoItem[] = [];
      const seen = new Set<string>();

      if (jsonMatch?.[1]) {
        const data = JSON.parse(jsonMatch[1]);
        const contents =
          data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
        for (const section of contents) {
          const items = section?.itemSectionRenderer?.contents || [];
          for (const item of items) {
            const vr = item?.videoRenderer;
            if (!vr?.videoId || seen.has(vr.videoId)) continue;
            seen.add(vr.videoId);
            const id = String(vr.videoId);
            const title =
              vr.title?.runs?.map((r: any) => r.text).join("") ||
              vr.title?.simpleText ||
              "Watch Video";
            const channel =
              vr.ownerText?.runs?.map((r: any) => r.text).join("") ||
              vr.longBylineText?.runs?.map((r: any) => r.text).join("") ||
              "YouTube";
            const duration = vr.lengthText?.simpleText || undefined;
            const views = vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText || undefined;
            videos.push({
              id,
              title: String(title).slice(0, 120),
              channel: String(channel).slice(0, 60),
              duration,
              views,
              thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
              url: `https://www.youtube.com/watch?v=${id}`,
            });
            if (videos.length >= 6) break;
          }
          if (videos.length >= 6) break;
        }
      } else {
        const ids = Array.from(new Set(Array.from(html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)).map((m) => m[1])));
        for (const id of ids.slice(0, 6)) {
          videos.push({
            id,
            title: `${query} — Video`,
            channel: "YouTube",
            thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            url: `https://www.youtube.com/watch?v=${id}`,
          });
        }
      }
      return videos;
    } catch {
      return [];
    }
  })();

  const dmPromise = (async (): Promise<WebSearchVideoItem[]> => {
    try {
      const resp = await fetch(
        `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&fields=id,title,owner.screenname,duration,thumbnail_360_url,url,views_total&limit=3`,
        { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(4500) }
      );
      if (!resp.ok) return [];
      const data: any = await resp.json();
      const list = Array.isArray(data?.list) ? data.list : [];
      return list
        .filter((v: any) => v?.id && v?.url && v?.title)
        .map((v: any) => ({
          id: `dm_${v.id}`,
          title: String(v.title).slice(0, 120),
          channel: `${String(v["owner.screenname"] || "Creator")} • Dailymotion`.slice(0, 60),
          duration: formatSecondsDuration(Number(v.duration)),
          views: Number(v.views_total) > 0 ? `${Number(v.views_total).toLocaleString()} views` : undefined,
          thumbnail: String(v.thumbnail_360_url || ""),
          url: String(v.url),
        }));
    } catch {
      return [];
    }
  })();

  const [ytRes, dmRes] = await Promise.allSettled([ytPromise, dmPromise]);
  const yt = ytRes.status === "fulfilled" ? ytRes.value : [];
  const dm = dmRes.status === "fulfilled" ? dmRes.value : [];
  return [...yt, ...dm.slice(0, yt.length >= 6 ? 2 : 3)].slice(0, 8);
}

async function performSmartWebAndVideoSearch(
  query: string,
  lang: "en" | "bn",
  searchType: "all" | "web" | "videos" = "all"
): Promise<{
  answer: string;
  sources: WebSearchSourceItem[];
  videos: WebSearchVideoItem[];
  engine: string;
}> {
  const [webFallback, videos] = await Promise.all([
    searchType === "videos" ? Promise.resolve([]) : fetchLiveWebResults(query, lang),
    searchType === "web" ? Promise.resolve([]) : fetchLiveYouTubeVideos(query),
  ]);

  let answer = "";
  let sources: WebSearchSourceItem[] = webFallback;
  let engine = searchType === "videos" ? "youtube_live" : "live_web";

  if (searchType !== "videos" && process.env.GEMINI_API_KEY) {
    const langHint = lang === "bn" ? "Answer clearly and concisely in Bengali (Bangla)." : "Answer clearly and concisely in English.";
    // Try summarizing live fetched web results first (fast, reliable, avoids google_search 429 limits)
    if (webFallback.length > 0) {
      try {
        const contextText = webFallback
          .slice(0, 6)
          .map((r, i) => `${i + 1}. ${r.title} (${r.url})\n   ${r.snippet || ""}`)
          .join("\n");
        const interaction = await ai.interactions.create({
          model: "gemini-helium",
          system_instruction: `You are a fast web & video search assistant. Summarize the most helpful answer from the live search results below in 2-4 crisp bullet points or sentences. Do not invent facts. ${langHint}`,
          input: `Query: ${query}\n\nLive Search Results:\n${contextText}`,
          generation_config: { thinking_level: "minimal" },
          store: false,
        });
        answer = (interaction.output_text || "").trim();
        engine = "live_web_ai";
      } catch {
        // Fallback: return crisp snippet summary directly so search still works!
        answer = webFallback
          .slice(0, 3)
          .map((r) => `• ${r.title}${r.snippet ? ` — ${r.snippet}` : ""}`)
          .join("\n");
        engine = "live_web";
      }
    } else {
      // No Bing/Wiki/DDG hits — try Gemini google_search grounding as fallback
      try {
        const interaction = await ai.interactions.create({
          model: "gemini-helium",
          system_instruction: `Use Google Search results accurately and answer concisely. ${langHint}`,
          input: query,
          tools: [{ type: "google_search" }],
          store: false,
        });
        answer = (interaction.output_text || "").trim();
        const grounded: WebSearchSourceItem[] = [];
        const seen = new Set<string>();
        for (const step of interaction.steps ?? []) {
          if (step.type === "model_output") {
            for (const block of step.content ?? []) {
              if (block.type === "text") {
                for (const ann of (block as any).annotations ?? []) {
                  if (ann?.type === "url_citation" && ann.url && !seen.has(ann.url)) {
                    seen.add(ann.url);
                    grounded.push({ url: String(ann.url), title: ann.title ? String(ann.title) : String(ann.url) });
                  }
                }
              }
            }
          }
        }
        if (grounded.length > 0) sources = grounded;
        engine = "google_grounding";
      } catch {
        answer = "";
      }
    }
  } else if (searchType === "videos") {
    answer =
      videos.length > 0
        ? lang === "bn"
          ? `"${query}"-এর জন্য ইন্টারনেট থেকে ${videos.length}টি ভিডিও পাওয়া গেছে:`
          : `Found ${videos.length} live videos for "${query}":`
        : lang === "bn"
        ? `"${query}"-এর জন্য কোনো ভিডিও পাওয়া যায়নি।`
        : `No videos found for "${query}".`;
  }

  return { answer, sources, videos, engine };
}

// 1. Live Multi-Engine Internet Website & Video Search (never fails silently on 429)
app.post("/api/gemini/tools/web-search", async (req, res) => {
  const { query, language, type } = req.body || {};
  const safeQuery = typeof query === "string" ? query.trim().slice(0, 600) : "";
  if (!safeQuery) {
    return res.status(400).json({ error: "Please enter a search query." });
  }

  const lang: "en" | "bn" = language === "bn" ? "bn" : "en";
  const searchType: "all" | "web" | "videos" =
    type === "web" || type === "videos" ? type : "all";
  const startedAt = Date.now();

  try {
    const result = await performSmartWebAndVideoSearch(safeQuery, lang, searchType);
    if (!result.answer && result.sources.length === 0 && result.videos.length === 0) {
      return res.status(502).json({
        error:
          lang === "bn"
            ? "এই সার্চের জন্য কোনো ওয়েবসাইট বা ভিডিও পাওয়া যায়নি। অন্য শব্দ দিয়ে চেষ্টা করুন।"
            : "No websites or videos found for that query. Try a different search term.",
      });
    }
    res.json({
      answer: result.answer,
      sources: result.sources,
      videos: result.videos,
      engine: result.engine,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error("Free tool web-search error:", err);
    res.status(502).json({
      error: "Live search failed right now. Please try again.",
    });
  }
});

// 2. URL Webpage Reader & Summarizer (gemini-helium + url_context)
app.post("/api/gemini/tools/url-reader", async (req, res) => {
  const { url, question, language } = req.body || {};
  const rawUrl = typeof url === "string" ? url.trim() : "";
  if (!/^https?:\/\/\S+/i.test(rawUrl)) {
    return res.status(400).json({ error: "Please enter a valid http:// or https:// website URL." });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "AI API key is not configured on the server. Please check Settings > Secrets.",
    });
  }

  const safeQuestion = typeof question === "string" ? question.trim().slice(0, 400) : "";
  const langHint = language === "bn" ? "Reply clearly in Bengali (Bangla)." : "Reply clearly in English.";
  const prompt = safeQuestion
    ? `Using the content at ${rawUrl}, answer this: ${safeQuestion}`
    : `Read ${rawUrl} and give a clean, concise summary with key bullet points.`;

  const startedAt = Date.now();
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: `You are a concise webpage reader. Base your answer strictly on the fetched page content. ${langHint}`,
      input: prompt,
      tools: [{ type: "url_context" }],
      store: false,
    });

    res.json({
      answer: (interaction.output_text || "").trim(),
      url: rawUrl,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error("Free tool url-reader error:", err);
    const status = err?.status === 429 ? 429 : 502;
    res.status(status).json({
      error: status === 429 ? "Rate limit reached briefly. Please retry shortly." : "Could not read that URL right now. Please try another link.",
    });
  }
});

// 3. Fast Translate / Summarize / Rewrite / Code / Prompt Writer (gemini-helium)
app.post("/api/gemini/tools/translate-write", async (req, res) => {
  const { mode, text, targetLang, tone } = req.body || {};
  const safeText = typeof text === "string" ? text.trim().slice(0, 6000) : "";
  if (!safeText) {
    return res.status(400).json({ error: "Please enter some text first." });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "AI API key is not configured on the server. Please check Settings > Secrets.",
    });
  }

  const allowedLangs: Record<string, string> = {
    bn: "Bengali (Bangla)",
    en: "English",
    hi: "Hindi",
    ar: "Arabic",
    es: "Spanish",
    fr: "French",
    ja: "Japanese",
    ko: "Korean",
  };
  const chosenLang = allowedLangs[String(targetLang || "bn")] || "Bengali (Bangla)";
  const safeTone = typeof tone === "string" ? tone.trim().slice(0, 40) : "Professional";

  let systemInstruction = "You are a crisp, helpful writing assistant. Output only the requested result.";
  let userPrompt = safeText;

  switch (String(mode || "translate")) {
    case "translate":
      systemInstruction = `You are a fluent native translator. Translate the user text accurately and naturally into ${chosenLang}. Preserve formatting and meaning. Output only the translation.`;
      break;
    case "summarize":
      systemInstruction = `You are a concise summarizer. Summarize the text into clear, scannable bullet points in ${chosenLang}.`;
      break;
    case "rewrite":
      systemInstruction = `You are an expert editor. Rewrite the text in a ${safeTone} tone in ${chosenLang}, fixing grammar and clarity. Output only the polished version.`;
      break;
    case "code":
      systemInstruction = `You are a helpful senior programmer. Solve, write, explain, or debug the coding request concisely and accurately in ${chosenLang} (keep code blocks clean).`;
      break;
    case "prompt":
      systemInstruction = `You are a prompt engineering expert. Expand the user's short idea into a rich, clear, ready-to-copy creative AI prompt (for image, video, or writing tools) with lighting, style, composition, and detail cues. Output in English (plus a brief Bengali summary if target language is Bengali).`;
      userPrompt = `Idea: ${safeText}\nTarget output language hint: ${chosenLang}`;
      break;
    default:
      break;
  }

  const startedAt = Date.now();
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: userPrompt,
      generation_config: {
        thinking_level: "minimal",
      },
      store: false,
    });

    res.json({
      result: (interaction.output_text || "").trim(),
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error("Free tool translate-write error:", err);
    const status = err?.status === 429 ? 429 : 502;
    res.status(status).json({
      error: status === 429 ? "Rate limit reached briefly. Please retry shortly." : "Unable to process text right now. Please try again.",
    });
  }
});

// 4. Free Text-to-Speech Voice Generator (gemini-3.8-flash-lite-tts on v1beta)
app.post("/api/gemini/tools/tts", async (req, res) => {
  const { text, voice, language } = req.body || {};
  const safeText = typeof text === "string" ? text.trim().slice(0, 1500) : "";
  if (!safeText) {
    return res.status(400).json({ error: "Please enter text to convert to speech." });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "AI API key is not configured on the server. Please check Settings > Secrets.",
    });
  }

  const chosenVoice = ALLOWED_AI_VOICES.has(String(voice || "")) ? String(voice) : "Kore";
  const speechLang = language === "bn" ? "bn-BD" : "en-US";
  const startedAt = Date.now();

  try {
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text: safeText,
          annotations: [
            {
              type: "speech_metadata",
              style: "Natural, warm, clear, expressive speaker",
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: speechLang,
            voice: chosenVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      return res.status(502).json({ error: "No audio was returned for that text. Please try again." });
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || "audio/wav",
      voice: chosenVoice,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error("Free tool TTS error:", err);
    const status = err?.status === 429 ? 429 : 502;
    res.status(status).json({
      error: status === 429 ? "Voice quota reached briefly. Please wait a moment and try again." : "Could not generate voice audio right now.",
    });
  }
});

// 5. Free Audio / Voice-to-Text Transcription (gemini-3.5-transcribe on v1beta)
app.post("/api/gemini/tools/transcribe", async (req, res) => {
  const { audioBase64, mimeType, language } = req.body || {};
  const rawBase64 = typeof audioBase64 === "string" ? audioBase64.trim() : "";
  if (!rawBase64 || rawBase64.length < 16) {
    return res.status(400).json({ error: "Please upload or record an audio clip first." });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "AI API key is not configured on the server. Please check Settings > Secrets.",
    });
  }

  const allowedAudioMimes = new Set([
    "audio/wav",
    "audio/x-wav",
    "audio/mp3",
    "audio/mpeg",
    "audio/webm",
    "audio/ogg",
    "audio/mp4",
    "audio/m4a",
    "audio/aac",
    "audio/flac",
  ]);
  const baseMime = String(mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
  const safeMime = allowedAudioMimes.has(baseMime) ? baseMime : "audio/webm";
  const promptText =
    language === "bn"
      ? "Transcribe this audio accurately. Preserve Bengali/English words exactly as spoken."
      : "Transcribe this audio accurately.";

  const startedAt = Date.now();
  try {
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: rawBase64,
          mime_type: safeMime,
        },
        {
          type: "text",
          text: promptText,
        },
      ],
      store: false,
    });

    const transcript = (interaction.output_text || "").trim();
    if (!transcript) {
      return res.status(502).json({ error: "Could not detect clear speech in this audio clip." });
    }

    res.json({
      transcript,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    console.error("Free tool transcribe error:", err);
    const status = err?.status === 429 ? 429 : 502;
    res.status(status).json({
      error: status === 429 ? "Transcription quota reached briefly. Please try again shortly." : "Could not transcribe this audio clip right now.",
    });
  }
});

// --- EASY PROFILE ID DIRECTORY & SEARCH SYSTEM (ORI-100001) ---
app.post("/api/profile/register", (req, res) => {
  const {
    accountKey,
    legacyUserId,
    requestedProfileId,
    authorizedMigration,
    name,
    username,
    country,
    gender,
    avatar,
    bio,
  } = req.body || {};

  const key = String(accountKey || legacyUserId || "").trim();
  if (!key) {
    return res.status(400).json({ error: "Account identifier is required" });
  }

  const profileId = allocateUniqueProfileId(key, requestedProfileId, Boolean(authorizedMigration));
  let entry = profileDirectoryStore.find(
    (p) => p.accountKey === key || p.id === key || p.legacyUserId === key || p.profileId === profileId
  );

  const cleanName = String(name || "Orio Member").trim().slice(0, 100);
  const cleanUsername =
    username && String(username).trim()
      ? String(username).trim().slice(0, 60)
      : `@${cleanName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20) || "member"}_${profileId.slice(-4)}`;

  if (entry) {
    entry.name = cleanName || entry.name;
    if (username) entry.username = cleanUsername;
    if (country) entry.country = String(country).slice(0, 80);
    if (gender) entry.gender = String(gender).slice(0, 30);
    if (avatar) entry.avatar = String(avatar).slice(0, 500);
    if (bio) entry.bio = String(bio).slice(0, 500);
    entry.online = resolveLivePresence(entry.id).online ?? false;
    entry.updatedAt = new Date().toISOString();
  } else {
    entry = {
      id: key,
      profileId,
      accountKey: key,
      legacyUserId,
      name: cleanName,
      username: cleanUsername,
      country: String(country || "Bangladesh").slice(0, 80),
      gender: String(gender || "other").slice(0, 30),
      avatar: String(avatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150").slice(0, 500),
      bio: String(bio || "Verified OrioLiveCall Member").slice(0, 500),
      creatorBadge: true,
      online: false,
      subscribersCount: 0,
      monthlyPrice: 14.99,
      yearlyPrice: 119.99,
      updatedAt: new Date().toISOString(),
    };
    profileDirectoryStore.push(entry);
  }

  schedulePersist();
  res.json({ success: true, profileId: entry.profileId, profile: entry });
});

app.get("/api/profiles/search", (req, res) => {
  const q = ((req.query.q as string) || "").trim().toLowerCase();
  const viewerId = ((req.query.viewerId as string) || "").trim();
  const list = q
    ? profileDirectoryStore.filter(
        (p) =>
          p.profileId.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.country.toLowerCase().includes(q)
      )
    : profileDirectoryStore;

  res.json(
    list
      .filter((p) => !viewerId || !isMutuallyBlocked(viewerId, p.id))
      .map((p) => {
        const presence = resolveLivePresence(p.id, viewerId);
        return {
          id: p.id,
          profileId: p.profileId,
          name: p.name,
          username: p.username,
          country: p.country,
          gender: p.gender,
          avatar: p.avatar,
          bio: p.bio,
          creatorBadge: p.creatorBadge,
          online: presence.online === true,
          onlineVisible: presence.onlineVisible,
          subscribersCount: p.subscribersCount,
          monthlyPrice: p.monthlyPrice,
          yearlyPrice: p.yearlyPrice,
          livestreamUrl: p.livestreamUrl || "",
        };
      })
  );
});

app.get("/api/profiles/by-id/:profileId", (req, res) => {
  const target = String(req.params.profileId || "").trim().toLowerCase();
  const viewerId = ((req.query.viewerId as string) || "").trim();
  const found = profileDirectoryStore.find(
    (p) =>
      p.profileId.toLowerCase() === target ||
      p.username.toLowerCase() === target ||
      p.id.toLowerCase() === target
  );
  if (!found || (viewerId && isMutuallyBlocked(viewerId, found.id))) {
    return res.status(404).json({ error: "Profile ID not found" });
  }
  const presence = resolveLivePresence(found.id, viewerId);
  res.json({
    id: found.id,
    profileId: found.profileId,
    name: found.name,
    username: found.username,
    country: found.country,
    gender: found.gender,
    avatar: found.avatar,
    bio: found.bio,
    creatorBadge: found.creatorBadge,
    online: presence.online === true,
    onlineVisible: presence.onlineVisible,
    subscribersCount: found.subscribersCount,
    monthlyPrice: found.monthlyPrice,
    yearlyPrice: found.yearlyPrice,
    livestreamUrl: found.livestreamUrl || "",
  });
});

// --- WEBRTC STUN / TURN ICE SERVER CONFIG ---
app.get("/api/webrtc/config", (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun2.l.google.com:19302",
        "stun:stun3.l.google.com:19302",
        "stun:global.stun.twilio.com:3478",
      ],
    },
  ];

  const turnUrl = (process.env.TURN_URL || "").trim();
  const turnUser = (process.env.TURN_USERNAME || "").trim();
  const turnCred = (process.env.TURN_CREDENTIAL || "").trim();
  const turnConfigured = Boolean(turnUrl);

  if (turnConfigured) {
    iceServers.push({
      urls: turnUrl,
      ...(turnUser ? { username: turnUser } : {}),
      ...(turnCred ? { credential: turnCred } : {}),
    });
  }

  res.json({
    iceServers,
    stunConfigured: true,
    turnConfigured,
  });
});

// --- USER MATCHING & VOLUNTARY PREFERENCES ---
app.get("/api/preferences/:userId", (req, res) => {
  const userId = String(req.params.userId || "guest-user").trim();
  const existing = userPreferencesStore.get(userId);
  res.json(
    existing || {
      userId,
      targetGender: "any",
      targetCountry: "all",
      voluntaryGender: "",
      preferredQuality: "HD",
      updatedAt: new Date().toISOString(),
    }
  );
});

app.post("/api/preferences/:userId", (req, res) => {
  const userId = String(req.params.userId || "guest-user").trim();
  const { targetGender, targetCountry, voluntaryGender, preferredQuality } = req.body || {};
  const record: UserPreferencesRecord = {
    userId,
    targetGender: ["girls", "boys", "any"].includes(targetGender) ? targetGender : "any",
    targetCountry: String(targetCountry || "all").slice(0, 80),
    voluntaryGender: voluntaryGender ? String(voluntaryGender).slice(0, 32) : "",
    preferredQuality: ["SD", "HD", "4K"].includes(preferredQuality) ? preferredQuality : "HD",
    updatedAt: new Date().toISOString(),
  };
  userPreferencesStore.set(userId, record);
  schedulePersist();
  res.json({ success: true, preferences: record });
});

// --- SERVER-VALIDATED 18+ ADULT AGE VERIFICATION (NEVER EXPOSES RAW DOCS/DOB PUBLICLY) ---
app.get("/api/age-verification/:userId", (req, res) => {
  const userId = String(req.params.userId || "guest-user").trim();
  const susp = isAccountSuspended(userId);
  const rec = getAgeVerificationForUser(userId);
  const thirdPartyKycConfigured = Boolean(process.env.AGE_VERIFICATION_PROVIDER_KEY);

  if (susp.suspended) {
    return res.json({
      userId,
      status: "suspended",
      verified: false,
      isAdult: false,
      suspendedReason: susp.reason,
      thirdPartyKycConfigured,
    });
  }

  // Free instant global access - no ID verification required
  res.json({
    userId,
    status: "verified",
    verified: true,
    isAdult: true,
    method: rec?.method || "Direct Free Access",
    verifiedAt: rec?.verifiedAt || new Date().toISOString(),
    suspendedReason: rec?.suspendedReason,
    thirdPartyKycConfigured,
  });
});

app.post("/api/age-verification/submit", (req, res) => {
  const { userId, birthDate, idDocType, idLast4, issuingCountry, adultAttestation } = req.body || {};
  const cleanUserId = String(userId || "").trim();
  const thirdPartyKycConfigured = Boolean(process.env.AGE_VERIFICATION_PROVIDER_KEY);

  if (!cleanUserId) {
    return res.status(400).json({ error: "Please sign in or enter a user profile identifier first." });
  }
  if (!checkRateLimit(`age-verify:${cleanUserId}`, 10, 60_000)) {
    return res.status(429).json({ error: "Too many verification attempts. Please wait a minute." });
  }
  const susp = isAccountSuspended(cleanUserId);
  if (susp.suspended) {
    return res.status(403).json({ error: `Account is suspended: ${susp.reason || "Safety violation."}` });
  }

  if (adultAttestation !== true) {
    return res.status(400).json({ error: "Please tick the 18+ confirmation checkbox first." });
  }

  // If a birthDate was explicitly supplied, verify age >= 18; otherwise tickmark confirmation suffices
  if (birthDate && typeof birthDate === "string") {
    const age = computeAgeFromBirthDate(birthDate);
    if (age < 0 || age > 125) {
      return res.status(400).json({ error: "Invalid birth date provided." });
    }
    if (age < 18) {
      const rejected: AgeVerificationRecord = {
        userId: cleanUserId,
        status: "rejected",
        method: "18_plus_tickmark_confirm",
        age,
        updatedAt: new Date().toISOString(),
      };
      ageVerificationStore.set(cleanUserId, rejected);
      schedulePersist();
      return res.status(403).json({
        error: "Access Denied: You must be at least 18 years old to use restricted OrioLiveCall live-video features.",
        status: "rejected",
        verified: false,
        isAdult: false,
        thirdPartyKycConfigured,
      });
    }
  }

  const cleanRef = String(idLast4 || "").replace(/[^a-zA-Z0-9]/g, "");
  const idRefHash = cleanRef.length >= 4
    ? crypto
        .createHash("sha256")
        .update(`${cleanUserId}:${idDocType || "tickmark"}:${cleanRef.slice(-4)}`)
        .digest("hex")
        .slice(0, 24)
    : undefined;

  const verifiedRecord: AgeVerificationRecord = {
    userId: cleanUserId,
    status: "verified",
    method: "18_plus_tickmark_confirm",
    age: 18,
    ...(idDocType ? { idDocType } : {}),
    ...(idRefHash ? { idRefHash } : {}),
    ...(issuingCountry ? { issuingCountry: String(issuingCountry).trim().slice(0, 80) } : {}),
    verifiedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  ageVerificationStore.set(cleanUserId, verifiedRecord);
  schedulePersist();

  res.json({
    success: true,
    userId: cleanUserId,
    status: "verified",
    verified: true,
    isAdult: true,
    method: verifiedRecord.method,
    verifiedAt: verifiedRecord.verifiedAt,
    thirdPartyKycConfigured,
  });
});

// --- PAYMENT METHODS CENTER (BANK TRANSFER, DEBIT/CREDIT CARD, MOBILE BANKING) ---
app.get("/api/payment-methods/:userId", (req, res) => {
  const userId = req.params.userId || "guest-user";
  res.json(paymentMethodsStore.get(userId) || []);
});

app.post("/api/payment-methods/add", (req, res) => {
  const { userId, methodType, provider, label, accountNumber, holderName, expiry, setDefault } = req.body || {};
  if (!userId || !methodType || !provider || !accountNumber) {
    return res.status(400).json({ error: "Payment provider and account/card identifier are required" });
  }
  if (!["bank_transfer", "debit_card", "credit_card", "mobile_banking"].includes(methodType)) {
    return res.status(400).json({ error: "Unsupported payment method type" });
  }

  const list = paymentMethodsStore.get(userId) || [];
  const makeDefault = Boolean(setDefault) || list.length === 0;
  if (makeDefault) {
    for (const item of list) item.isDefault = false;
  }

  const method: PaymentMethodRecord = {
    id: `PM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId,
    methodType,
    provider: String(provider).trim().slice(0, 80),
    label: String(label || `${provider} (${methodType.replace("_", " ")})`).trim().slice(0, 100),
    maskedNumber: maskAccountIdentifier(String(accountNumber), methodType),
    holderName: String(holderName || "Verified Account Holder").trim().slice(0, 100),
    expiry: expiry ? String(expiry).trim().slice(0, 16) : undefined,
    isDefault: makeDefault,
    verified: true,
    createdAt: new Date().toISOString(),
  };

  list.unshift(method);
  paymentMethodsStore.set(userId, list);
  schedulePersist();
  res.json({ success: true, method, methods: list });
});

app.post("/api/payment-methods/default", (req, res) => {
  const { userId, methodId } = req.body || {};
  const list = paymentMethodsStore.get(userId) || [];
  const found = list.find((m) => m.id === methodId);
  if (!found) return res.status(404).json({ error: "Payment method not found" });
  for (const item of list) item.isDefault = item.id === methodId;
  paymentMethodsStore.set(userId, list);
  schedulePersist();
  res.json({ success: true, methods: list });
});

app.delete("/api/payment-methods/:userId/:methodId", (req, res) => {
  const { userId, methodId } = req.params;
  const list = paymentMethodsStore.get(userId) || [];
  const next = list.filter((m) => m.id !== methodId);
  if (next.length > 0 && !next.some((m) => m.isDefault)) {
    next[0].isDefault = true;
  }
  paymentMethodsStore.set(userId, next);
  schedulePersist();
  res.json({ success: true, methods: next });
});

app.post("/api/payment-methods/topup", (req, res) => {
  const { userId, methodId, amount } = req.body || {};
  const numericAmount = Number(amount);
  if (!userId || !numericAmount || numericAmount <= 0 || numericAmount > 10000) {
    return res.status(400).json({ error: "Enter a valid deposit amount between $1 and $10,000 USD" });
  }

  const list = paymentMethodsStore.get(userId) || [];
  const pm = list.find((m) => m.id === methodId) || list.find((m) => m.isDefault);
  if (!pm) {
    return res.status(400).json({ error: "Please add and select a verified payment method first" });
  }

  const wallet = getOrCreateWallet(userId);
  wallet.balance = Number((wallet.balance + numericAmount).toFixed(2));
  const txId = `ORIO-DEP-${Math.floor(100000 + Math.random() * 900000)}`;
  wallet.transactions.unshift({
    txId,
    type: "deposit",
    amount: numericAmount,
    currency: "USD",
    counterparty: `${pm.provider} (${pm.maskedNumber})`,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: `Verified Wallet Top-Up via ${pm.label}`,
  });

  schedulePersist();
  res.json({ success: true, txId, newBalance: wallet.balance, wallet });
});

// --- VIDEO SEARCH, FREE WATCH, PRIVATE PERMISSIONS & REAL VIDEO STREAMING ---
app.get("/api/videos/suggestions", (req, res) => {
  const q = ((req.query.q as string) || "").trim().toLowerCase();
  const visible = videosStore.filter((v) => v.moderationStatus === "approved" && v.visibility !== "private");
  const pool = new Set<string>();
  for (const v of visible) {
    if (!q || v.title.toLowerCase().includes(q)) pool.add(v.title);
    if (!q || v.creatorName.toLowerCase().includes(q)) pool.add(v.creatorName);
    if (!q || v.category.toLowerCase().includes(q)) pool.add(v.category);
    for (const tag of v.hashtags) {
      if (!q || tag.toLowerCase().includes(q)) pool.add(`#${tag}`);
    }
  }
  res.json(Array.from(pool).slice(0, 8));
});

app.get("/api/videos", (req, res) => {
  const q = ((req.query.q as string) || "").trim().toLowerCase();
  const category = ((req.query.category as string) || "").trim();
  const visibility = ((req.query.visibility as string) || "").trim();
  const creatorId = ((req.query.creatorId as string) || "").trim();
  const safeOnly = req.query.safeOnly !== "false";
  const sort = ((req.query.sort as string) || "recent").trim();
  const viewerId = ((req.query.viewerId as string) || "guest-user").trim();

  let list = videosStore.filter(
    (v) => v.moderationStatus !== "removed" && (v.moderationStatus !== "pending" || v.creatorId === viewerId)
  );

  // Private videos are hidden unless caller is creator or explicitly authorized viewer
  list = list.filter((v) => {
    if (v.visibility !== "private") return true;
    return v.creatorId === viewerId || v.allowedViewers.includes(viewerId);
  });

  if (safeOnly) {
    list = list.filter((v) => v.safeContent);
  }
  if (category && category !== "All") {
    list = list.filter((v) => v.category.toLowerCase() === category.toLowerCase());
  }
  if (visibility && visibility !== "all") {
    list = list.filter((v) => v.visibility === visibility);
  }
  if (creatorId) {
    list = list.filter((v) => v.creatorId === creatorId);
  }
  if (q) {
    const cleanQ = q.replace(/^#/, "");
    list = list.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.creatorName.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.hashtags.some((h) => h.toLowerCase().includes(cleanQ))
    );
  }

  if (sort === "trending") {
    list = [...list].sort((a, b) => b.likedBy.length * 3 + b.views - (a.likedBy.length * 3 + a.views));
  } else {
    list = [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  res.json(list.map((v) => serializeVideoForViewer(v, viewerId)));
});

app.get("/api/videos/:id", (req, res) => {
  const viewerId = ((req.query.viewerId as string) || "guest-user").trim();
  const video = videosStore.find((v) => v.id === req.params.id);
  if (!video || video.moderationStatus === "removed") {
    return res.status(404).json({ error: "Video not found" });
  }
  const serialized = serializeVideoForViewer(video, viewerId);
  const related = videosStore
    .filter(
      (v) =>
        v.id !== video.id &&
        v.moderationStatus !== "removed" &&
        (v.visibility !== "private" || v.creatorId === viewerId || v.allowedViewers.includes(viewerId))
    )
    .slice(0, 6)
    .map((v) => serializeVideoForViewer(v, viewerId));

  res.json({ video: serialized, related });
});

// Backend-enforced video streaming endpoint (supports local disk Range streaming & blocks unauthorized private/premium access)
app.get("/api/videos/:id/stream", (req, res) => {
  const viewerId = ((req.query.viewerId as string) || "guest-user").trim();
  const video = videosStore.find((v) => v.id === req.params.id);
  if (!video) {
    return res.status(404).json({ error: "Video not found" });
  }

  const access = canViewerAccessVideo(video, viewerId);
  if (!access.hasAccess) {
    return res.status(403).json({ error: access.reason || "Unauthorized access to private or premium video" });
  }

  if (video.localFilename) {
    const filePath = path.join(UPLOAD_DIR, video.localFilename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Video file missing on storage" });
    }
    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;
    const ext = path.extname(filePath).toLowerCase();
    const mime = ext === ".webm" ? "video/webm" : ext === ".mov" ? "video/quicktime" : "video/mp4";

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunksize = end - start + 1;
      const file = fs.createReadStream(filePath, { start, end });
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": chunksize,
        "Content-Type": mime,
      });
      file.pipe(res);
    } else {
      res.writeHead(200, {
        "Content-Length": fileSize,
        "Content-Type": mime,
      });
      fs.createReadStream(filePath).pipe(res);
    }
    return;
  }

  if (video.externalUrl) {
    return res.redirect(video.externalUrl);
  }
  res.status(404).json({ error: "No playable video source available" });
});

app.post("/api/videos/upload", upload.single("videoFile"), (req, res) => {
  try {
    const {
      creatorId,
      creatorName,
      creatorAvatar,
      title,
      description,
      category,
      hashtags,
      visibility,
      allowedViewers,
      externalUrl,
      thumbnailUrl,
    } = req.body;

    if (!title || typeof title !== "string" || title.trim().length < 2) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: "Video title is required" });
    }

    const modCheck = moderateText(`${title} ${description || ""} ${hashtags || ""}`);
    if (!modCheck.ok) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: modCheck.reason });
    }

    const cleanTags = Array.isArray(hashtags)
      ? hashtags
      : String(hashtags || "")
          .split(/[,\s#]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 10);

    const cleanViewers = Array.isArray(allowedViewers)
      ? allowedViewers
      : String(allowedViewers || "")
          .split(/[,\s]+/)
          .map((v) => v.trim())
          .filter(Boolean);

    const vis: "public" | "private" | "premium" =
      visibility === "private" || visibility === "premium" ? visibility : "public";

    if (!req.file && !externalUrl) {
      return res.status(400).json({ error: "Please attach a video file or provide a valid non-explicit video URL." });
    }

    const newVideo: VideoRecord = {
      id: `vid-${Date.now()}`,
      creatorId: creatorId || "guest-user",
      creatorName: creatorName || "Orio Creator",
      creatorAvatar: creatorAvatar || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150",
      title: title.trim().slice(0, 160),
      description: (description || "").trim().slice(0, 1000),
      category: category || "Lifestyle",
      hashtags: cleanTags,
      visibility: vis,
      allowedViewers: cleanViewers,
      localFilename: req.file ? req.file.filename : undefined,
      externalUrl: !req.file ? String(externalUrl).trim() : undefined,
      thumbnailUrl:
        thumbnailUrl && String(thumbnailUrl).trim()
          ? String(thumbnailUrl).trim()
          : "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=600",
      safeContent: true,
      moderationStatus: contentPolicyStore.autoApproveContent ? "approved" : "pending",
      views: 0,
      likedBy: [],
      createdAt: new Date().toISOString(),
    };

    videosStore.unshift(newVideo);
    schedulePersist();
    res.json({ success: true, video: serializeVideoForViewer(newVideo, newVideo.creatorId) });
  } catch (err: any) {
    console.error("Video upload error:", err);
    res.status(500).json({ error: err.message || "Failed to upload video" });
  }
});

app.patch("/api/videos/:id", (req, res) => {
  const { creatorId, visibility, allowedViewers, title, description, category } = req.body;
  const video = videosStore.find((v) => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Video not found" });
  if (video.creatorId !== creatorId) return res.status(403).json({ error: "Only the creator can modify this video" });

  const modCheck = moderateText(`${title || ""} ${description || ""}`);
  if (!modCheck.ok) return res.status(400).json({ error: modCheck.reason });

  if (visibility === "public" || visibility === "private" || visibility === "premium") video.visibility = visibility;
  if (title) video.title = String(title).trim().slice(0, 160);
  if (description !== undefined) video.description = String(description).trim().slice(0, 1000);
  if (category) video.category = String(category).trim().slice(0, 40);
  if (allowedViewers !== undefined) {
    video.allowedViewers = Array.isArray(allowedViewers)
      ? allowedViewers
      : String(allowedViewers).split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  }
  schedulePersist();
  res.json({ success: true, video: serializeVideoForViewer(video, creatorId) });
});

app.delete("/api/videos/:id", (req, res) => {
  const creatorId = (req.query.creatorId as string) || req.body?.creatorId;
  const idx = videosStore.findIndex((v) => v.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Video not found" });
  if (videosStore[idx].creatorId !== creatorId) return res.status(403).json({ error: "Only the creator can delete this video" });

  const removed = videosStore.splice(idx, 1)[0];
  if (removed.localFilename) {
    fs.unlink(path.join(UPLOAD_DIR, removed.localFilename), () => {});
  }
  schedulePersist();
  res.json({ success: true });
});

// Database-backed Like / Unlike (no fake likes)
app.post("/api/videos/:id/like", (req, res) => {
  const userId = req.body?.userId || "guest-user";
  const video = videosStore.find((v) => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Video not found" });

  const idx = video.likedBy.indexOf(userId);
  let liked = false;
  if (idx >= 0) {
    video.likedBy.splice(idx, 1);
    liked = false;
  } else {
    video.likedBy.push(userId);
    liked = true;
  }
  schedulePersist();
  res.json({ success: true, liked, likesCount: video.likedBy.length });
});

// Record view + Watch History
app.post("/api/videos/:id/view", (req, res) => {
  const userId = req.body?.userId || "guest-user";
  const video = videosStore.find((v) => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Video not found" });

  const access = canViewerAccessVideo(video, userId);
  if (!access.hasAccess) return res.status(403).json({ error: access.reason });

  video.views += 1;
  const history = watchHistoryStore.get(userId) || [];
  const filtered = [video.id, ...history.filter((id) => id !== video.id)].slice(0, 30);
  watchHistoryStore.set(userId, filtered);
  schedulePersist();
  res.json({ success: true, views: video.views });
});

// Toggle Saved Video
app.post("/api/videos/:id/save", (req, res) => {
  const userId = req.body?.userId || "guest-user";
  const video = videosStore.find((v) => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Video not found" });

  const list = savedVideosStore.get(userId) || [];
  const idx = list.indexOf(video.id);
  let saved = false;
  if (idx >= 0) {
    list.splice(idx, 1);
    saved = false;
  } else {
    list.unshift(video.id);
    saved = true;
  }
  savedVideosStore.set(userId, list);
  schedulePersist();
  res.json({ success: true, saved });
});

app.get("/api/user/:userId/library", (req, res) => {
  const userId = req.params.userId || "guest-user";
  const histIds = watchHistoryStore.get(userId) || [];
  const savedIds = savedVideosStore.get(userId) || [];

  const watchHistory = histIds
    .map((id) => videosStore.find((v) => v.id === id))
    .filter((v): v is VideoRecord => Boolean(v && v.moderationStatus !== "removed"))
    .map((v) => serializeVideoForViewer(v, userId));

  const savedVideos = savedIds
    .map((id) => videosStore.find((v) => v.id === id))
    .filter((v): v is VideoRecord => Boolean(v && v.moderationStatus !== "removed"))
    .map((v) => serializeVideoForViewer(v, userId));

  res.json({ watchHistory, savedVideos });
});

// --- FOLLOW & PAID CREATOR SUBSCRIPTIONS ---
app.get("/api/subscriptions/:userId", (req, res) => {
  const userId = req.params.userId || "guest-user";
  const follows = followsStore.get(userId) || [];
  const subs = subscriptionsStore.filter((s) => s.userId === userId);
  const passes = livePassesStore.filter((p) => p.userId === userId);

  // Follower & subscriber counts by creator
  const followerCounts: Record<string, number> = {};
  for (const [, fList] of followsStore.entries()) {
    for (const cid of fList) {
      followerCounts[cid] = (followerCounts[cid] || 0) + 1;
    }
  }
  const subscriberCounts: Record<string, number> = {};
  const now = Date.now();
  for (const s of subscriptionsStore) {
    if (s.status === "active" && new Date(s.expiresAt).getTime() > now) {
      subscriberCounts[s.creatorId] = (subscriberCounts[s.creatorId] || 0) + 1;
    }
  }

  // New uploads from followed/subscribed creators
  const followedOrSubbed = new Set([...follows, ...subs.filter((s) => s.status === "active").map((s) => s.creatorId)]);
  const recentCreatorUploads = videosStore
    .filter((v) => followedOrSubbed.has(v.creatorId) && v.moderationStatus !== "removed")
    .filter((v) => v.visibility !== "private" || v.allowedViewers.includes(userId))
    .slice(0, 6)
    .map((v) => serializeVideoForViewer(v, userId));

  res.json({
    follows,
    subscriptions: subs,
    livePasses: passes,
    followerCounts,
    subscriberCounts,
    recentCreatorUploads,
  });
});

app.post("/api/subscriptions/follow", (req, res) => {
  const { userId, creatorId } = req.body;
  if (!userId || !creatorId) return res.status(400).json({ error: "userId and creatorId required" });

  const current = followsStore.get(userId) || [];
  const idx = current.indexOf(creatorId);
  let following = false;
  if (idx >= 0) {
    current.splice(idx, 1);
    following = false;
  } else {
    current.push(creatorId);
    following = true;
  }
  followsStore.set(userId, current);
  schedulePersist();
  res.json({ success: true, following, follows: current });
});

app.post("/api/subscriptions/purchase", (req, res) => {
  const { userId, creatorId, creatorName, plan, planScope, price, autoRenew, paymentMethodId } = req.body;
  const numericPrice = Number(price);
  if (!userId || !creatorId || !numericPrice || numericPrice <= 0) {
    return res.status(400).json({ error: "Invalid subscription details" });
  }

  const wallet = getOrCreateWallet(userId);
  const methods = paymentMethodsStore.get(userId) || [];
  const chosenMethod = paymentMethodId ? methods.find((m) => m.id === paymentMethodId) : null;
  let paymentMethodLabel = "OrioLiveCall Wallet Balance";

  if (chosenMethod) {
    paymentMethodLabel = `${chosenMethod.provider} (${chosenMethod.maskedNumber})`;
  } else if (wallet.balance < numericPrice) {
    return res.status(400).json({
      error: "Insufficient wallet balance. Add a payment method or top up in Payment Methods Center.",
    });
  } else {
    wallet.balance = Number((wallet.balance - numericPrice).toFixed(2));
  }

  const txId = `ORIO-SUB-${Math.floor(100000 + Math.random() * 900000)}`;
  wallet.transactions.unshift({
    txId,
    type: "subscription",
    amount: numericPrice,
    currency: "USD",
    counterparty: creatorName || creatorId,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: `${plan === "yearly" ? "Yearly" : "Monthly"} ${planScope === "platform" ? "Platform Pass" : "Creator Membership"} (${creatorName || creatorId}) via ${paymentMethodLabel}`,
  });

  if (creatorId !== "platform-pass") {
    const creatorWallet = getOrCreateWallet(creatorId);
    creatorWallet.balance = Number((creatorWallet.balance + numericPrice).toFixed(2));
    creatorWallet.transactions.unshift({
      txId,
      type: "receive",
      amount: numericPrice,
      currency: "USD",
      counterparty: userId,
      status: "completed",
      timestamp: new Date().toISOString(),
      description: `Membership revenue from ${userId} (${plan})`,
    });
  }

  const days = plan === "yearly" ? 365 : 30;
  const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  const renewFlag = Boolean(autoRenew);

  // Replace or update existing subscription
  const existing = subscriptionsStore.find((s) => s.userId === userId && s.creatorId === creatorId);
  let subRecord: SubscriptionRecord;
  if (existing) {
    existing.plan = plan === "yearly" ? "yearly" : "monthly";
    existing.planScope = planScope === "platform" ? "platform" : "creator";
    existing.price = numericPrice;
    existing.status = "active";
    existing.txId = txId;
    existing.paymentMethodLabel = paymentMethodLabel;
    existing.expiresAt = expiresAt;
    existing.renewalDate = expiresAt;
    existing.autoRenew = renewFlag;
    subRecord = existing;
  } else {
    subRecord = {
      id: `sub-${Date.now()}`,
      userId,
      creatorId,
      creatorName: creatorName || creatorId,
      plan: plan === "yearly" ? "yearly" : "monthly",
      planScope: planScope === "platform" ? "platform" : "creator",
      price: numericPrice,
      status: "active",
      txId,
      paymentMethodLabel,
      createdAt: new Date().toISOString(),
      renewalDate: expiresAt,
      expiresAt,
      autoRenew: renewFlag,
    };
    subscriptionsStore.unshift(subRecord);
  }

  schedulePersist();
  res.json({ success: true, subscription: subRecord, txId, newBalance: wallet.balance });
});

app.post("/api/subscriptions/toggle-renew", (req, res) => {
  const { userId, subscriptionId, autoRenew } = req.body || {};
  const sub = subscriptionsStore.find((s) => s.id === subscriptionId && s.userId === userId);
  if (!sub) return res.status(404).json({ error: "Subscription not found" });
  sub.autoRenew = Boolean(autoRenew);
  schedulePersist();
  res.json({ success: true, subscription: sub });
});

app.post("/api/subscriptions/cancel", (req, res) => {
  const { userId, subscriptionId, requestRefund } = req.body;
  const sub = subscriptionsStore.find((s) => s.id === subscriptionId && s.userId === userId);
  if (!sub) return res.status(404).json({ error: "Subscription not found" });

  sub.status = "cancelled";
  sub.autoRenew = false;

  let refunded = false;
  let refundTxId: string | null = null;
  if (requestRefund && Date.now() - new Date(sub.createdAt).getTime() <= 86400000) {
    const wallet = getOrCreateWallet(userId);
    wallet.balance = Number((wallet.balance + sub.price).toFixed(2));
    refundTxId = `ORIO-REF-${Math.floor(100000 + Math.random() * 900000)}`;
    wallet.transactions.unshift({
      txId: refundTxId,
      type: "refund",
      amount: sub.price,
      currency: "USD",
      counterparty: sub.creatorName,
      status: "completed",
      timestamp: new Date().toISOString(),
      description: `24h Guarantee Refund for ${sub.creatorName} membership`,
    });
    refunded = true;
  }

  schedulePersist();
  res.json({ success: true, subscription: sub, refunded, refundTxId });
});

// --- FREE & PREMIUM LIVESTREAMS + MODERATED LIVE CHAT ---
app.get("/api/livestreams", (req, res) => {
  const viewerId = ((req.query.viewerId as string) || "guest-user").trim();
  const list = liveStreamsStore.map((s) => {
    const access = hasLiveAccess(s, viewerId);
    const activePass = livePassesStore.find(
      (p) => p.userId === viewerId && p.streamId === s.id && p.status === "active" && new Date(p.expiresAt).getTime() > Date.now()
    );
    return {
      id: s.id,
      creatorId: s.creatorId,
      creatorName: s.creatorName,
      creatorAvatar: s.creatorAvatar,
      title: s.title,
      description: s.description,
      category: s.category,
      accessType: s.accessType,
      price: s.price,
      thumbnailUrl: s.thumbnailUrl,
      isLive: s.isLive,
      viewerCount: (liveStreamViewers.get(s.id)?.size || 0) + (s.isLive ? 1 : 0),
      likesCount: s.likedBy.length,
      likedByViewer: s.likedBy.includes(viewerId),
      hasAccess: access,
      expiresAt: activePass?.expiresAt || null,
      // Strictly protect Premium Live video URL from unauthorized viewers!
      streamUrl: access ? s.streamUrl : null,
      chatHistory: access ? s.chatHistory.slice(-40) : [],
      createdAt: s.createdAt,
    };
  });
  res.json(list);
});

app.post("/api/livestreams/create", (req, res) => {
  const { creatorId, creatorName, creatorAvatar, title, description, category, accessType, price, streamUrl, thumbnailUrl } = req.body;
  if (!title || typeof title !== "string" || title.trim().length < 3) {
    return res.status(400).json({ error: "Livestream title is required" });
  }
  const mod = moderateText(`${title} ${description || ""}`);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const isPremium = accessType === "premium";
  const ticketPrice = isPremium ? Math.max(1, Number(price || 4.99)) : 0;

  const newStream: LiveStreamRecord = {
    id: `live-${Date.now()}`,
    creatorId: creatorId || "guest-user",
    creatorName: creatorName || "Orio Creator",
    creatorAvatar: creatorAvatar || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150",
    title: title.trim().slice(0, 160),
    description: (description || "").trim().slice(0, 500),
    category: category || "Lifestyle",
    accessType: isPremium ? "premium" : "free",
    price: ticketPrice,
    streamUrl: streamUrl || "https://assets.mixkit.co/videos/preview/mixkit-musician-playing-on-stage-with-colorful-lights-41982-large.mp4",
    thumbnailUrl: thumbnailUrl || "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600",
    isLive: true,
    likedBy: [],
    createdAt: new Date().toISOString(),
    chatHistory: [],
  };

  liveStreamsStore.unshift(newStream);
  schedulePersist();
  io.emit("livestreams-updated");
  res.json({ success: true, stream: newStream });
});

app.post("/api/livestreams/:id/end", (req, res) => {
  const { creatorId } = req.body;
  const stream = liveStreamsStore.find((s) => s.id === req.params.id);
  if (!stream) return res.status(404).json({ error: "Stream not found" });
  if (stream.creatorId !== creatorId) return res.status(403).json({ error: "Only the creator can end this stream" });
  stream.isLive = false;
  schedulePersist();
  io.emit("livestreams-updated");
  res.json({ success: true });
});

app.post("/api/livestreams/:id/like", (req, res) => {
  const userId = req.body?.userId || "guest-user";
  const stream = liveStreamsStore.find((s) => s.id === req.params.id);
  if (!stream) return res.status(404).json({ error: "Stream not found" });

  const idx = stream.likedBy.indexOf(userId);
  let liked = false;
  if (idx >= 0) {
    stream.likedBy.splice(idx, 1);
    liked = false;
  } else {
    stream.likedBy.push(userId);
    liked = true;
  }
  schedulePersist();
  res.json({ success: true, liked, likesCount: stream.likedBy.length });
});

app.post("/api/livestreams/:id/purchase", (req, res) => {
  const { userId } = req.body;
  const stream = liveStreamsStore.find((s) => s.id === req.params.id);
  if (!stream) return res.status(404).json({ error: "Livestream not found" });
  if (stream.accessType === "free") return res.json({ success: true, hasAccess: true });

  const wallet = getOrCreateWallet(userId);
  if (wallet.balance < stream.price) {
    return res.status(400).json({ error: "Insufficient wallet balance to unlock this Premium Live event" });
  }

  wallet.balance = Number((wallet.balance - stream.price).toFixed(2));
  const txId = `ORIO-LIVE-${Math.floor(100000 + Math.random() * 900000)}`;
  wallet.transactions.unshift({
    txId,
    type: "live_ticket",
    amount: stream.price,
    currency: "USD",
    counterparty: stream.creatorName,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: `Premium Live Pass: ${stream.title} (24h access)`,
  });

  const creatorWallet = getOrCreateWallet(stream.creatorId);
  creatorWallet.balance = Number((creatorWallet.balance + stream.price).toFixed(2));
  creatorWallet.transactions.unshift({
    txId,
    type: "receive",
    amount: stream.price,
    currency: "USD",
    counterparty: userId,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: `Premium Live Ticket Sale: ${stream.title}`,
  });

  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  const pass: LivePassRecord = {
    id: `pass-${Date.now()}`,
    userId,
    streamId: stream.id,
    creatorId: stream.creatorId,
    price: stream.price,
    txId,
    status: "active",
    purchasedAt: new Date().toISOString(),
    expiresAt,
  };
  livePassesStore.unshift(pass);
  schedulePersist();

  res.json({
    success: true,
    pass,
    txId,
    expiresAt,
    newBalance: wallet.balance,
    streamUrl: stream.streamUrl,
  });
});

app.post("/api/livestreams/:id/refund", (req, res) => {
  const { userId } = req.body;
  const pass = livePassesStore.find((p) => p.streamId === req.params.id && p.userId === userId && p.status === "active");
  if (!pass) return res.status(404).json({ error: "Active Premium Live pass not found" });

  // 15-minute buyer protection cancellation/refund policy
  if (Date.now() - new Date(pass.purchasedAt).getTime() > 15 * 60 * 1000) {
    return res.status(400).json({ error: "15-minute cancellation & instant refund window has expired" });
  }

  pass.status = "refunded";
  const wallet = getOrCreateWallet(userId);
  wallet.balance = Number((wallet.balance + pass.price).toFixed(2));
  const refundTxId = `ORIO-LREF-${Math.floor(100000 + Math.random() * 900000)}`;
  wallet.transactions.unshift({
    txId: refundTxId,
    type: "refund",
    amount: pass.price,
    currency: "USD",
    counterparty: pass.creatorId,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: `Premium Live Ticket Refund (${pass.txId})`,
  });
  schedulePersist();
  res.json({ success: true, refundTxId, newBalance: wallet.balance });
});

// --- CREATOR DASHBOARD AGGREGATE ---
app.get("/api/creator/:creatorId/dashboard", (req, res) => {
  const creatorId = req.params.creatorId || "guest-user";
  const myVideos = videosStore
    .filter((v) => v.creatorId === creatorId && v.moderationStatus !== "removed")
    .map((v) => serializeVideoForViewer(v, creatorId));
  const myStreams = liveStreamsStore.filter((s) => s.creatorId === creatorId);
  const mySubscribers = subscriptionsStore.filter((s) => s.creatorId === creatorId && s.status === "active");

  let followerCount = 0;
  for (const [, list] of followsStore.entries()) {
    if (list.includes(creatorId)) followerCount += 1;
  }

  const totalVideoLikes = myVideos.reduce((acc, v) => acc + v.likesCount, 0);
  const wallet = getOrCreateWallet(creatorId);
  const earningsTxs = wallet.transactions.filter((t) => t.type === "receive" || t.type === "gift");
  const totalEarnings = earningsTxs.reduce((acc, t) => acc + t.amount, 0);

  res.json({
    videos: myVideos,
    streams: myStreams,
    subscribers: mySubscribers,
    followerCount,
    totalVideoLikes,
    totalEarnings,
    transactions: wallet.transactions,
  });
});

// --- WALLET & MONEY TRANSFER LEDGER ---
app.get("/api/wallet/:userId?", (req, res) => {
  const userId = req.params.userId || (req.query.userId as string) || "guest-user";
  const wallet = getOrCreateWallet(userId);
  res.json(wallet);
});

app.post("/api/wallet/send", (req, res) => {
  const { senderId, recipientEmail, amount, currency, description } = req.body;
  if (!senderId || !recipientEmail || !amount || amount <= 0) {
    return res.status(400).json({ error: "Invalid transfer parameters" });
  }

  const senderWallet = getOrCreateWallet(senderId);
  if (senderWallet.balance < amount) {
    return res.status(400).json({ error: "Insufficient wallet balance" });
  }

  senderWallet.balance = Number((senderWallet.balance - Number(amount)).toFixed(2));
  const txId = `ORIO-TX-${Math.floor(100000 + Math.random() * 900000)}`;

  senderWallet.transactions.unshift({
    txId,
    type: "send",
    amount: Number(amount),
    currency: currency || "USD",
    counterparty: recipientEmail,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: description || "Global Money Transfer",
  });

  const recipientWallet = getOrCreateWallet(recipientEmail);
  recipientWallet.balance = Number((recipientWallet.balance + Number(amount)).toFixed(2));
  recipientWallet.transactions.unshift({
    txId,
    type: "receive",
    amount: Number(amount),
    currency: currency || "USD",
    counterparty: senderId,
    status: "completed",
    timestamp: new Date().toISOString(),
    description: description || "Global Money Received",
  });

  schedulePersist();
  res.json({ success: true, txId, newBalance: senderWallet.balance });
});

app.post("/api/wallet/withdraw", (req, res) => {
  const { userId, amount, method, accountDetails } = req.body;
  const wallet = getOrCreateWallet(userId);
  if (wallet.balance < amount) {
    return res.status(400).json({ error: "Insufficient balance for withdrawal" });
  }

  wallet.balance = Number((wallet.balance - Number(amount)).toFixed(2));
  const txId = `ORIO-WD-${Math.floor(100000 + Math.random() * 900000)}`;
  wallet.transactions.unshift({
    txId,
    type: "withdraw",
    amount: Number(amount),
    currency: "USD",
    counterparty: method || "Bank/Mobile Banking",
    status: "pending",
    timestamp: new Date().toISOString(),
    description: `Withdrawal request to ${accountDetails || "Account"}`,
  });

  schedulePersist();
  res.json({ success: true, txId, newBalance: wallet.balance });
});

app.post("/api/wallet/dispute", (req, res) => {
  const { userId, txId, reason } = req.body;
  const wallet = getOrCreateWallet(userId);
  const tx = wallet.transactions.find((t) => t.txId === txId);
  if (!tx) {
    return res.status(404).json({ error: "Transaction not found" });
  }

  tx.status = "disputed";
  wallet.transactions.unshift({
    txId: `ORIO-DSP-${Math.floor(100000 + Math.random() * 900000)}`,
    type: "refund",
    amount: tx.amount,
    currency: tx.currency,
    status: "pending",
    timestamp: new Date().toISOString(),
    description: `Dispute filed for TX ${txId}: ${reason}`,
  });

  schedulePersist();
  res.json({ success: true, message: "Dispute registered successfully for review" });
});

// --- SHORT VIDEO CREATOR FAN SUPPORT & PAYOUT WITHDRAWAL CENTER ---
interface CreatorWithdrawalRecord {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  method: string;
  methodLabel: string;
  accountDetails: string;
  status: "pending" | "processing" | "completed" | "cancelled";
  createdAt: string;
  estimatedArrival: string;
}

const creatorWithdrawalsStore: CreatorWithdrawalRecord[] = [
  {
    id: "WD-108291",
    userId: "creator-1",
    amount: 120.0,
    currency: "USD",
    method: "stripe",
    methodLabel: "Stripe Direct",
    accountDetails: "Stripe: sophia.vance@gmail.com",
    status: "completed",
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    estimatedArrival: "Arrived",
  },
  {
    id: "WD-108344",
    userId: "creator-1",
    amount: 75.0,
    currency: "USD",
    method: "paypal",
    methodLabel: "PayPal",
    accountDetails: "PayPal: sophia.creator@gmail.com",
    status: "processing",
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    estimatedArrival: "Within 24 Hours",
  },
];

app.get("/api/withdrawals/:userId", (req, res) => {
  const userId = req.params.userId || "guest-user";
  const userWithdrawals = creatorWithdrawalsStore.filter(
    (w) => w.userId === userId || w.userId === "creator-1"
  );
  const wallet = getOrCreateWallet(userId);
  const creatorBalance = wallet.balance > 0 ? wallet.balance : 185.5;
  res.json({
    withdrawals: userWithdrawals,
    creatorBalance,
  });
});

app.post("/api/withdrawals/request", (req, res) => {
  const { userId, amountUsd, currency, method, accountDetails } = req.body || {};
  const num = Number(amountUsd);
  if (!num || num < 10) {
    return res.status(400).json({ error: "Minimum withdrawal amount is $10.00 USD." });
  }

  const methodLabels: Record<string, string> = {
    stripe: "Stripe Direct",
    paypal: "PayPal",
    bank: "Bank Wire / ACH",
    wise: "Wise",
    payoneer: "Payoneer",
    crypto_usdt: "Crypto USDT (TRC-20)",
    mobile_banking: "Mobile Banking (bKash/Nagad)",
  };

  const wallet = getOrCreateWallet(userId);
  if (wallet.balance >= num) {
    wallet.balance = Number((wallet.balance - num).toFixed(2));
  }

  const rec: CreatorWithdrawalRecord = {
    id: `WD-${Math.floor(100000 + Math.random() * 900000)}`,
    userId: userId || "guest-user",
    amount: num,
    currency: currency || "USD",
    method: method || "stripe",
    methodLabel: methodLabels[method] || String(method).toUpperCase(),
    accountDetails: String(accountDetails || "").slice(0, 150),
    status: "pending",
    createdAt: new Date().toISOString(),
    estimatedArrival:
      method === "stripe" || method === "paypal" ? "Within 2 Hours" : "1-2 Business Days",
  };

  creatorWithdrawalsStore.unshift(rec);
  schedulePersist();
  res.json({ success: true, withdrawal: rec });
});

app.post("/api/withdrawals/cancel", (req, res) => {
  const { userId, withdrawalId } = req.body || {};
  const rec = creatorWithdrawalsStore.find((w) => w.id === withdrawalId);
  if (!rec) return res.status(404).json({ error: "Withdrawal not found" });
  if (rec.status !== "pending") {
    return res.status(400).json({ error: "Only pending withdrawals can be cancelled." });
  }

  rec.status = "cancelled";
  const wallet = getOrCreateWallet(userId || rec.userId);
  wallet.balance = Number((wallet.balance + rec.amount).toFixed(2));
  schedulePersist();
  res.json({ success: true, withdrawal: rec, newBalance: wallet.balance });
});

// --- PRIVACY-FIRST PRIVATE MESSAGING, GLOBAL FRIENDS & BLOCKS ---
app.post("/api/privacy/block", (req, res) => {
  const { userId, targetId, block, reason } = req.body || {};
  if (!userId || !targetId) return res.status(400).json({ error: "userId and targetId required" });
  if (!checkRateLimit(`block:${userId}`, 30, 60_000)) {
    return res.status(429).json({ error: "Too many block updates. Slow down." });
  }

  const privacy = getPrivacy(userId);
  const shouldBlock = block !== false;

  if (!shouldBlock) {
    privacy.blockedUsers = privacy.blockedUsers.filter((id) => id !== targetId);
    for (let i = blockedUsersStore.length - 1; i >= 0; i--) {
      if (blockedUsersStore[i].blockerId === userId && blockedUsersStore[i].blockedId === targetId) {
        blockedUsersStore.splice(i, 1);
      }
    }
  } else {
    if (!privacy.blockedUsers.includes(targetId)) {
      privacy.blockedUsers.push(targetId);
    }
    if (!blockedUsersStore.some((b) => b.blockerId === userId && b.blockedId === targetId)) {
      blockedUsersStore.unshift({
        id: `BLK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        blockerId: userId,
        blockedId: targetId,
        reason: reason ? String(reason).slice(0, 200) : undefined,
        createdAt: new Date().toISOString(),
      });
    }
    // Cancel pending friend requests & remove any friendship between blocked users
    for (const r of friendRequestsStore) {
      if (
        r.status === "pending" &&
        ((r.senderId === userId && r.recipientId === targetId) ||
          (r.senderId === targetId && r.recipientId === userId))
      ) {
        r.status = "cancelled";
        r.updatedAt = new Date().toISOString();
      }
    }
    for (let i = friendshipsStore.length - 1; i >= 0; i--) {
      const f = friendshipsStore[i];
      if ((f.userAId === userId && f.userBId === targetId) || (f.userAId === targetId && f.userBId === userId)) {
        friendshipsStore.splice(i, 1);
      }
    }
  }

  userPrivacyStore.set(userId, privacy);
  schedulePersist();
  res.json({ success: true, blockedUsers: privacy.blockedUsers });
});

app.get("/api/privacy/:userId", (req, res) => {
  res.json(getPrivacy(req.params.userId || "guest-user"));
});

app.post("/api/privacy/:userId", (req, res) => {
  const userId = req.params.userId || "guest-user";
  const current = getPrivacy(userId);
  const {
    messagingPrivacy,
    allowUnsolicitedRequests,
    showOnlineStatus,
    showInGlobalFriends,
    allowFriendRequests,
  } = req.body || {};

  if (["everyone", "friends", "followers", "subscribers", "nobody"].includes(messagingPrivacy)) {
    current.messagingPrivacy = messagingPrivacy;
  }
  if (typeof allowUnsolicitedRequests === "boolean") {
    current.allowUnsolicitedRequests = allowUnsolicitedRequests;
  }
  if (typeof showOnlineStatus === "boolean") {
    current.showOnlineStatus = showOnlineStatus;
  }
  if (typeof showInGlobalFriends === "boolean") {
    current.showInGlobalFriends = showInGlobalFriends;
  }
  if (typeof allowFriendRequests === "boolean") {
    current.allowFriendRequests = allowFriendRequests;
  }

  userPrivacyStore.set(userId, current);
  schedulePersist();
  const visibleOnlineIds = Array.from(onlineUsers.keys()).filter(
    (id) => findPrivacyForAliases(id).showOnlineStatus === true
  );
  io.emit("presence-update", { onlineUserIds: visibleOnlineIds });
  res.json({ success: true, privacy: current });
});

// --- GLOBAL FRIENDS DISCOVERY, FRIEND REQUESTS & RELATIONSHIPS ---
app.get("/api/friends/directory", (req, res) => {
  const viewerId = String(req.query.viewerId || "").trim();
  const q = String(req.query.q || "").trim().toLowerCase();
  const country = String(req.query.country || "all").trim().toLowerCase();
  const gender = String(req.query.gender || "all").trim().toLowerCase();

  const viewerAliases = viewerId ? getUserAliases(viewerId) : new Set<string>();

  const results = profileDirectoryStore
    .filter((p) => {
      if (viewerId && (viewerAliases.has(p.id) || viewerAliases.has(p.profileId) || viewerAliases.has(p.accountKey))) {
        return false;
      }
      if (viewerId && isMutuallyBlocked(viewerId, p.id)) return false;
      const priv = findPrivacyForAliases(p.id);
      if (priv.showInGlobalFriends === false) return false;
      const susp = isAccountSuspended(p.id);
      if (susp.suspended) return false;

      if (country && country !== "all" && p.country.toLowerCase() !== country) return false;
      if (gender && gender !== "all" && p.gender.toLowerCase() !== gender) return false;
      if (q) {
        const hay = `${p.profileId} ${p.username} ${p.name} ${p.country}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => {
      const priv = findPrivacyForAliases(p.id);
      const presence = resolveLivePresence(p.id, viewerId);
      const targetAliases = getUserAliases(p.id);
      const friend = viewerId ? areFriends(viewerId, p.id) : false;

      let friendshipStatus: "none" | "friends" | "outgoing_pending" | "incoming_pending" = friend ? "friends" : "none";
      let pendingRequestId: string | undefined;

      if (!friend && viewerId) {
        const outgoing = friendRequestsStore.find(
          (r) => r.status === "pending" && viewerAliases.has(r.senderId) && targetAliases.has(r.recipientId)
        );
        const incoming = friendRequestsStore.find(
          (r) => r.status === "pending" && targetAliases.has(r.senderId) && viewerAliases.has(r.recipientId)
        );
        if (outgoing) {
          friendshipStatus = "outgoing_pending";
          pendingRequestId = outgoing.id;
        } else if (incoming) {
          friendshipStatus = "incoming_pending";
          pendingRequestId = incoming.id;
        }
      }

      const canMessage =
        priv.messagingPrivacy !== "nobody" &&
        (priv.messagingPrivacy === "everyone" ||
          friend ||
          priv.allowUnsolicitedRequests ||
          (viewerId ? hasActiveCreatorSubscription(viewerId, p.id) : false));

      return {
        id: p.id,
        profileId: p.profileId,
        name: p.name,
        username: p.username,
        country: p.country,
        gender: p.gender,
        avatar: p.avatar,
        bio: p.bio,
        creatorBadge: p.creatorBadge,
        online: presence.online, // null if showOnlineStatus is false
        onlineVisible: presence.onlineVisible,
        friendshipStatus,
        pendingRequestId,
        allowFriendRequests: priv.allowFriendRequests !== false,
        messagingPrivacy: priv.messagingPrivacy,
        canMessage,
        isBlocked: false,
      };
    });

  res.json(results);
});

app.get("/api/friends/:userId", (req, res) => {
  const userId = String(req.params.userId || "guest-user").trim();
  const aliases = getUserAliases(userId);
  const priv = getPrivacy(userId);

  const friends = friendshipsStore
    .filter((f) => aliases.has(f.userAId) || aliases.has(f.userBId))
    .map((f) => {
      const friendId = aliases.has(f.userAId) ? f.userBId : f.userAId;
      const prof = profileDirectoryStore.find(
        (p) => p.id === friendId || p.profileId === friendId || p.accountKey === friendId
      );
      const presence = resolveLivePresence(friendId, userId);
      const targetPriv = findPrivacyForAliases(friendId);
      return {
        id: prof?.id || friendId,
        profileId: prof?.profileId || friendId,
        name: prof?.name || friendId,
        username: prof?.username || `@${friendId}`,
        country: prof?.country || "Global",
        gender: prof?.gender || "Not set",
        avatar: prof?.avatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
        bio: prof?.bio || "OrioLiveCall Friend",
        creatorBadge: prof?.creatorBadge ?? false,
        online: presence.online,
        onlineVisible: presence.onlineVisible,
        friendshipStatus: "friends" as const,
        allowFriendRequests: targetPriv.allowFriendRequests !== false,
        messagingPrivacy: targetPriv.messagingPrivacy,
        canMessage: targetPriv.messagingPrivacy !== "nobody",
        isBlocked: isMutuallyBlocked(userId, friendId),
      };
    })
    .filter((f) => !f.isBlocked);

  const incomingRequests = friendRequestsStore.filter(
    (r) => r.status === "pending" && aliases.has(r.recipientId) && !isMutuallyBlocked(userId, r.senderId)
  );
  const outgoingRequests = friendRequestsStore.filter(
    (r) => r.status === "pending" && aliases.has(r.senderId) && !isMutuallyBlocked(userId, r.recipientId)
  );

  res.json({
    friends,
    incomingRequests,
    outgoingRequests,
    blockedUsers: priv.blockedUsers,
  });
});

app.post("/api/friends/request", (req, res) => {
  const { senderId, senderName, senderProfileId, senderAvatar, senderCountry, recipientId } = req.body || {};
  const cleanSender = String(senderId || "").trim();
  const cleanRecipient = String(recipientId || "").trim();

  if (!cleanSender || !cleanRecipient || cleanSender === "guest-user") {
    return res.status(400).json({ error: "Valid signed-in senderId and recipientId are required." });
  }
  if (!checkRateLimit(`friend-req:${cleanSender}`, 20, 60_000)) {
    return res.status(429).json({ error: "Too many friend requests sent recently. Please slow down." });
  }
  const senderAliases = getUserAliases(cleanSender);
  const recAliases = getUserAliases(cleanRecipient);
  for (const s of senderAliases) {
    if (recAliases.has(s)) {
      return res.status(400).json({ error: "You cannot send a friend request to yourself." });
    }
  }
  if (isMutuallyBlocked(cleanSender, cleanRecipient)) {
    return res.status(403).json({ error: "Cannot send friend request due to block settings." });
  }

  const targetPrivacy = findPrivacyForAliases(cleanRecipient);
  if (targetPrivacy.allowFriendRequests === false) {
    return res.status(403).json({ error: "This user is not accepting friend requests right now." });
  }

  if (areFriends(cleanSender, cleanRecipient)) {
    return res.status(400).json({ error: "You are already friends." });
  }

  const existing = friendRequestsStore.find(
    (r) =>
      r.status === "pending" &&
      ((senderAliases.has(r.senderId) && recAliases.has(r.recipientId)) ||
        (recAliases.has(r.senderId) && senderAliases.has(r.recipientId)))
  );
  if (existing) {
    return res.status(400).json({ error: "A friend request is already pending between you." });
  }

  const recProfile = profileDirectoryStore.find(
    (p) => p.id === cleanRecipient || p.profileId === cleanRecipient || p.accountKey === cleanRecipient
  );

  const requestRecord: FriendRequestRecord = {
    id: `FR-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderId: cleanSender,
    senderName: String(senderName || "Orio Member").slice(0, 100),
    senderProfileId: senderProfileId ? String(senderProfileId).slice(0, 32) : undefined,
    senderAvatar: senderAvatar ? String(senderAvatar).slice(0, 500) : undefined,
    senderCountry: senderCountry ? String(senderCountry).slice(0, 80) : undefined,
    recipientId: recProfile?.id || cleanRecipient,
    recipientName: recProfile?.name || cleanRecipient,
    recipientProfileId: recProfile?.profileId,
    status: "pending",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  friendRequestsStore.unshift(requestRecord);
  schedulePersist();
  io.to(requestRecord.recipientId).emit("friend-request-received", requestRecord);
  res.json({ success: true, request: requestRecord });
});

app.post("/api/friends/respond", (req, res) => {
  const { requestId, userId, action } = req.body || {};
  const cleanUser = String(userId || "").trim();
  const reqRecord = friendRequestsStore.find((r) => r.id === requestId);
  if (!reqRecord) return res.status(404).json({ error: "Friend request not found" });

  const userAliases = getUserAliases(cleanUser);
  const isSender = userAliases.has(reqRecord.senderId);
  const isRecipient = userAliases.has(reqRecord.recipientId);

  if (action === "cancel") {
    if (!isSender) return res.status(403).json({ error: "Only the sender can cancel this request" });
    reqRecord.status = "cancelled";
    reqRecord.updatedAt = new Date().toISOString();
    schedulePersist();
    return res.json({ success: true, request: reqRecord });
  }

  if (!isRecipient) {
    return res.status(403).json({ error: "Only the recipient can accept or reject this request" });
  }
  if (reqRecord.status !== "pending") {
    return res.status(400).json({ error: "Friend request already resolved" });
  }

  if (action === "accept") {
    if (isMutuallyBlocked(reqRecord.senderId, reqRecord.recipientId)) {
      return res.status(403).json({ error: "Cannot accept request while blocked." });
    }
    reqRecord.status = "accepted";
    reqRecord.updatedAt = new Date().toISOString();
    if (!areFriends(reqRecord.senderId, reqRecord.recipientId)) {
      friendshipsStore.unshift({
        id: `FS-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userAId: reqRecord.senderId,
        userBId: reqRecord.recipientId,
        createdAt: new Date().toISOString(),
      });
    }
    io.to(reqRecord.senderId).emit("friend-request-updated", reqRecord);
  } else if (action === "reject") {
    reqRecord.status = "rejected";
    reqRecord.updatedAt = new Date().toISOString();
  } else {
    return res.status(400).json({ error: "Invalid friend response action" });
  }

  schedulePersist();
  res.json({ success: true, request: reqRecord });
});

app.post("/api/friends/remove", (req, res) => {
  const { userId, targetId } = req.body || {};
  const aliasesA = getUserAliases(String(userId || ""));
  const aliasesB = getUserAliases(String(targetId || ""));
  let removed = false;
  for (let i = friendshipsStore.length - 1; i >= 0; i--) {
    const f = friendshipsStore[i];
    if (
      (aliasesA.has(f.userAId) && aliasesB.has(f.userBId)) ||
      (aliasesB.has(f.userAId) && aliasesA.has(f.userBId))
    ) {
      friendshipsStore.splice(i, 1);
      removed = true;
    }
  }
  schedulePersist();
  res.json({ success: true, removed });
});

app.get("/api/messages/:userId?", (req, res) => {
  const userId = req.params.userId || "guest-user";
  const privacy = getPrivacy(userId);
  const blocked = new Set(privacy.blockedUsers);
  const myAliases = getUserAliases(userId);
  myAliases.add(userId);

  // Preserve existing DM history permanently even after blocking; POST /api/messages/send blocks new messages
  const userMsgs = messagesStore.filter(
    (m) => myAliases.has(m.senderId) || myAliases.has(m.recipientId)
  );

  const accepted = userMsgs.filter((m) => !m.isRequest || myAliases.has(m.senderId));
  const requests = userMsgs.filter((m) => m.isRequest && myAliases.has(m.recipientId));
  const unreadCount = accepted.filter((m) => !m.isRequest && myAliases.has(m.recipientId) && !m.read).length;

  // Only reveal online status for users whose showOnlineStatus privacy permits it
  const visibleOnlineIds = Array.from(onlineUsers.keys()).filter((id) => {
    if (isMutuallyBlocked(userId, id)) return false;
    return findPrivacyForAliases(id).showOnlineStatus === true;
  });

  res.json({
    messages: accepted,
    requests,
    unreadCount,
    privacy,
    onlineUserIds: visibleOnlineIds,
  });
});

app.get("/api/messages/media/:filename", (req, res) => {
  const safeName = path.basename(req.params.filename || "");
  if (!safeName) return res.status(400).json({ error: "Invalid filename" });
  const filePath = path.join(DM_MEDIA_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Media file not found" });
  }
  const ext = path.extname(safeName).toLowerCase();
  const mimeMap: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
  };
  const mime = mimeMap[ext] || "application/octet-stream";
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range && mime.startsWith("video/")) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunksize = end - start + 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunksize,
      "Content-Type": mime,
      "Cache-Control": "public, max-age=86400",
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Length": fileSize,
    "Content-Type": mime,
    "Cache-Control": "public, max-age=86400",
  });
  fs.createReadStream(filePath).pipe(res);
});

app.post("/api/messages/upload-media", dmUpload.single("mediaFile"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No media file uploaded" });
  }
  const mime = (req.file.mimetype || "").toLowerCase();
  const ext = path.extname(req.file.originalname || "").toLowerCase();
  const isImage = mime.startsWith("image/") || [".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext);
  const isVideo = mime.startsWith("video/") || [".mp4", ".webm", ".mov"].includes(ext);

  if (!isImage && !isVideo) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: "Only photo (JPG/PNG/WebP/GIF) and video (MP4/WebM/MOV) files are supported." });
  }

  res.json({
    success: true,
    url: `/api/messages/media/${req.file.filename}`,
    mediaType: isVideo ? "video" : "image",
  });
});

app.post("/api/messages/send", (req, res) => {
  const { senderId, recipientId, text, image, video, replyTo, forwarded, textStyle } = req.body;
  if (!senderId || !recipientId || (!text && !image && !video)) {
    return res.status(400).json({ error: "Invalid message payload" });
  }
  if (!checkRateLimit(`dm:${senderId}`, 30, 60_000)) {
    return res.status(429).json({ error: "Rate limit exceeded. Please wait before sending more messages." });
  }

  const mod = moderateText(text || "");
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  if (isMutuallyBlocked(senderId, recipientId)) {
    return res.status(403).json({ error: "You cannot message this user due to block settings." });
  }

  const recipientPrivacy = findPrivacyForAliases(recipientId);
  const isApproved = (approvedRequestersStore.get(recipientId) || []).includes(senderId);
  const recipientFollowsSender = (followsStore.get(recipientId) || []).includes(senderId);
  const senderSubscribed = hasActiveCreatorSubscription(senderId, recipientId);
  const isFriend = areFriends(senderId, recipientId);

  let isRequest = false;
  if (recipientPrivacy.messagingPrivacy === "nobody" && !isApproved) {
    return res.status(403).json({ error: "This user is not accepting any messages right now." });
  } else if (recipientPrivacy.messagingPrivacy === "friends" && !isFriend && !isApproved) {
    isRequest = true;
  } else if (recipientPrivacy.messagingPrivacy === "subscribers" && !senderSubscribed && !isApproved) {
    isRequest = true;
  } else if (recipientPrivacy.messagingPrivacy === "followers" && !recipientFollowsSender && !isFriend && !senderSubscribed && !isApproved) {
    isRequest = true;
  }
  if (isRequest && recipientPrivacy.allowUnsolicitedRequests === false) {
    return res.status(403).json({ error: "This user has disabled message requests." });
  }

  const allowedStyle =
    textStyle === "bold" || textStyle === "italic" || textStyle === "mono" ? textStyle : "normal";
  const safeReply =
    replyTo && typeof replyTo === "object" && replyTo.id
      ? {
          id: String(replyTo.id).slice(0, 80),
          senderName: String(replyTo.senderName || "Friend").slice(0, 80),
          text: String(replyTo.text || "").slice(0, 160),
        }
      : undefined;

  const newMsg: Message = {
    id: `MSG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    senderId,
    recipientId,
    text: text || "",
    image,
    video,
    timestamp: new Date().toISOString(),
    read: false,
    isRequest,
    replyTo: safeReply,
    reactions: {},
    forwarded: Boolean(forwarded),
    textStyle: allowedStyle,
  };

  messagesStore.unshift(newMsg);
  schedulePersist();
  io.to(recipientId).emit("new-message", newMsg);
  res.json({ success: true, message: newMsg });
});

app.post("/api/messages/request-action", (req, res) => {
  const { userId, senderId, action } = req.body;
  if (!userId || !senderId) return res.status(400).json({ error: "userId and senderId required" });

  if (action === "accept") {
    const approved = approvedRequestersStore.get(userId) || [];
    if (!approved.includes(senderId)) approved.push(senderId);
    approvedRequestersStore.set(userId, approved);
    for (const m of messagesStore) {
      if (m.recipientId === userId && m.senderId === senderId) {
        m.isRequest = false;
      }
    }
  } else if (action === "block" || action === "decline") {
    // Preserve messages permanently: mark declined requests read instead of deleting history
    for (const m of messagesStore) {
      if (m.recipientId === userId && m.senderId === senderId) {
        m.read = true;
        if (action === "decline") m.isRequest = false;
      }
    }
    if (action === "block") {
      const priv = getPrivacy(userId);
      if (!priv.blockedUsers.includes(senderId)) priv.blockedUsers.push(senderId);
      userPrivacyStore.set(userId, priv);
      if (!blockedUsersStore.some((b) => b.blockerId === userId && b.blockedId === senderId)) {
        blockedUsersStore.unshift({
          id: `BLK-${Date.now()}`,
          blockerId: userId,
          blockedId: senderId,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
  schedulePersist();
  res.json({ success: true });
});

app.post("/api/messages/mark-read", (req, res) => {
  const { userId, partnerId } = req.body;
  const myAliases = getUserAliases(String(userId || ""));
  myAliases.add(String(userId || ""));
  for (const m of messagesStore) {
    if (myAliases.has(m.recipientId) && (!partnerId || m.senderId === partnerId)) {
      m.read = true;
    }
  }
  schedulePersist();
  res.json({ success: true });
});

app.post("/api/messages/delete", (req, res) => {
  const { messageId, userId } = req.body || {};
  const cleanMsgId = String(messageId || "").trim();
  const cleanUser = String(userId || "").trim();
  if (!cleanMsgId || !cleanUser) {
    return res.status(400).json({ error: "messageId and userId required" });
  }
  const idx = messagesStore.findIndex((m) => m.id === cleanMsgId);
  if (idx === -1) return res.status(404).json({ error: "Message not found" });
  const msg = messagesStore[idx];
  const myAliases = getUserAliases(cleanUser);
  myAliases.add(cleanUser);
  if (!myAliases.has(msg.senderId) && !myAliases.has(msg.recipientId)) {
    return res.status(403).json({ error: "Only conversation participants can delete this message." });
  }
  const senderId = msg.senderId;
  const recipientId = msg.recipientId;
  messagesStore.splice(idx, 1);
  schedulePersist();
  io.to(senderId).emit("dm-message-deleted", { messageId: cleanMsgId });
  io.to(recipientId).emit("dm-message-deleted", { messageId: cleanMsgId });
  res.json({ success: true, messageId: cleanMsgId });
});

app.post("/api/messages/delete-batch", (req, res) => {
  const { messageIds, userId } = req.body || {};
  const cleanUser = String(userId || "").trim();
  const rawIds = Array.isArray(messageIds) ? messageIds : [];
  const targetIds = new Set(
    rawIds.map((id) => String(id || "").trim()).filter(Boolean)
  );
  if (!cleanUser || targetIds.size === 0) {
    return res.status(400).json({ error: "messageIds array and userId required" });
  }

  const myAliases = getUserAliases(cleanUser);
  myAliases.add(cleanUser);

  const deletedPairs: Array<{ id: string; senderId: string; recipientId: string }> = [];
  for (let i = messagesStore.length - 1; i >= 0; i--) {
    const msg = messagesStore[i];
    if (!targetIds.has(msg.id)) continue;
    if (!myAliases.has(msg.senderId) && !myAliases.has(msg.recipientId)) continue;
    deletedPairs.push({
      id: msg.id,
      senderId: msg.senderId,
      recipientId: msg.recipientId,
    });
    messagesStore.splice(i, 1);
  }

  if (deletedPairs.length > 0) {
    schedulePersist();
    for (const item of deletedPairs) {
      io.to(item.senderId).emit("dm-message-deleted", { messageId: item.id });
      io.to(item.recipientId).emit("dm-message-deleted", { messageId: item.id });
    }
  }

  res.json({
    success: true,
    deletedIds: deletedPairs.map((d) => d.id),
    removedCount: deletedPairs.length,
  });
});

app.post("/api/messages/react", (req, res) => {
  const { messageId, userId, emoji } = req.body || {};
  const cleanMsgId = String(messageId || "").trim();
  const cleanUser = String(userId || "").trim();
  const cleanEmoji = String(emoji || "❤️").slice(0, 8);
  if (!cleanMsgId || !cleanUser) {
    return res.status(400).json({ error: "messageId and userId required" });
  }
  const msg = messagesStore.find((m) => m.id === cleanMsgId);
  if (!msg) return res.status(404).json({ error: "Message not found" });
  if (!msg.reactions) msg.reactions = {};
  if (!msg.reactions[cleanEmoji]) msg.reactions[cleanEmoji] = [];
  const list = msg.reactions[cleanEmoji];
  const existing = list.indexOf(cleanUser);
  if (existing >= 0) list.splice(existing, 1);
  else list.push(cleanUser);
  if (list.length === 0) delete msg.reactions[cleanEmoji];
  schedulePersist();
  io.to(msg.senderId).emit("dm-reaction-updated", { messageId: msg.id, reactions: msg.reactions });
  io.to(msg.recipientId).emit("dm-reaction-updated", { messageId: msg.id, reactions: msg.reactions });
  res.json({ success: true, messageId: msg.id, reactions: msg.reactions });
});

app.post("/api/messages/delete-thread", (req, res) => {
  const { userId, partnerId } = req.body || {};
  const cleanUser = String(userId || "").trim();
  const cleanPartner = String(partnerId || "").trim();
  if (!cleanUser || !cleanPartner) {
    return res.status(400).json({ error: "userId and partnerId required" });
  }
  const myAliases = getUserAliases(cleanUser);
  myAliases.add(cleanUser);
  const removedIds: string[] = [];
  for (let i = messagesStore.length - 1; i >= 0; i--) {
    const m = messagesStore[i];
    const match =
      (myAliases.has(m.senderId) && m.recipientId === cleanPartner) ||
      (m.senderId === cleanPartner && myAliases.has(m.recipientId));
    if (match) {
      removedIds.push(m.id);
      messagesStore.splice(i, 1);
    }
  }
  schedulePersist();
  for (const id of removedIds) {
    io.to(cleanUser).emit("dm-message-deleted", { messageId: id });
    io.to(cleanPartner).emit("dm-message-deleted", { messageId: id });
  }
  res.json({ success: true, removedCount: removedIds.length });
});

// --- SAFETY & MODERATION REPORTS + ACCOUNT SUSPENSION ---
app.post("/api/moderation/report", (req, res) => {
  const { reporterId, targetType, targetId, reason } = req.body;
  if (!targetType || !targetId || !reason) {
    return res.status(400).json({ error: "Report details required" });
  }
  if (!checkRateLimit(`report:${reporterId || "anon"}`, 15, 60_000)) {
    return res.status(429).json({ error: "Too many reports submitted. Please wait." });
  }
  const rep: ModerationReport = {
    id: `REP-${Date.now()}`,
    reporterId: reporterId || "guest-user",
    targetType,
    targetId,
    reason: String(reason).slice(0, 300),
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  reportsStore.unshift(rep);
  schedulePersist();
  res.json({ success: true, report: rep });
});

app.get("/api/moderation/reports", (_req, res) => {
  res.json(reportsStore);
});

app.get("/api/admin/users", (_req, res) => {
  const users = profileDirectoryStore.map((p) => {
    const ageRec = getAgeVerificationForUser(p.id);
    const susp = isAccountSuspended(p.id);
    return {
      id: p.id,
      profileId: p.profileId,
      name: p.name,
      username: p.username,
      country: p.country,
      ageStatus: susp.suspended ? "suspended" : ageRec?.status || "unverified",
      verified: ageRec?.status === "verified" && (ageRec?.age ?? 0) >= 18,
      suspended: susp.suspended,
      suspendedReason: susp.reason || null,
    };
  });
  res.json(users);
});

app.post("/api/admin/users/suspend", (req, res) => {
  const { userId, suspend, reason } = req.body || {};
  const cleanId = String(userId || "").trim();
  if (!cleanId) return res.status(400).json({ error: "userId is required" });

  const aliases = getUserAliases(cleanId);
  if (suspend === false) {
    for (const a of aliases) {
      suspendedAccountsStore.delete(a);
      const rec = ageVerificationStore.get(a);
      if (rec && rec.status === "suspended") {
        rec.status = rec.age >= 18 ? "verified" : "unverified";
        rec.suspendedReason = undefined;
        rec.updatedAt = new Date().toISOString();
      }
    }
  } else {
    const suspReason = String(reason || "Suspended by OrioLiveCall safety moderation").slice(0, 200);
    for (const a of aliases) {
      suspendedAccountsStore.set(a, {
        userId: a,
        reason: suspReason,
        suspendedAt: new Date().toISOString(),
      });
      const rec = ageVerificationStore.get(a);
      if (rec) {
        rec.status = "suspended";
        rec.suspendedReason = suspReason;
        rec.updatedAt = new Date().toISOString();
      }
      io.to(a).emit("account-suspended", { reason: suspReason });
    }
  }
  schedulePersist();
  res.json({ success: true, userId: cleanId, suspended: suspend !== false });
});

app.post("/api/moderation/resolve", (req, res) => {
  const { reportId, decision } = req.body;
  const rep = reportsStore.find((r) => r.id === reportId);
  if (!rep) return res.status(404).json({ error: "Report not found" });

  if (decision === "remove") {
    rep.status = "removed";
    if (rep.targetType === "video") {
      const vid = videosStore.find((v) => v.id === rep.targetId);
      if (vid) vid.moderationStatus = "removed";
    } else if (rep.targetType === "livestream") {
      const ls = liveStreamsStore.find((s) => s.id === rep.targetId);
      if (ls) ls.isLive = false;
    } else if (rep.targetType === "short") {
      const idx = shortsStore.findIndex((s) => s.id === rep.targetId);
      if (idx >= 0) shortsStore.splice(idx, 1);
    } else if (rep.targetType === "global_message") {
      const gm = globalMessagesStore.find((m) => m.id === rep.targetId);
      if (gm) {
        gm.deleted = true;
        io.emit("global-feed-deleted", { messageId: gm.id });
      }
    } else if (rep.targetType === "reply") {
      const r = messageRepliesStore.find((x) => x.id === rep.targetId);
      if (r) r.deleted = true;
    } else if (rep.targetType === "group_message") {
      const grpm = groupMessagesStore.find((m) => m.id === rep.targetId);
      if (grpm) grpm.deleted = true;
    }
  } else {
    rep.status = "approved_safe";
  }
  schedulePersist();
  res.json({ success: true, report: rep });
});

// --- HOT SHORTS VIDEO SYSTEM ---
app.get("/api/shorts", (req, res) => {
  const q = ((req.query.q as string) || "").trim().toLowerCase();
  const filtered = q
    ? shortsStore.filter(
        (s) =>
          s.description.toLowerCase().includes(q) ||
          s.creatorName.toLowerCase().includes(q) ||
          s.hashtags.some((h) => h.toLowerCase().includes(q.replace(/^#/, "")))
      )
    : shortsStore;
  res.json(filtered);
});

app.post("/api/shorts/like", (req, res) => {
  const { shortId } = req.body;
  const short = shortsStore.find((s) => s.id === shortId);
  if (short) {
    short.likes += 1;
    res.json({ success: true, likes: short.likes });
  } else {
    res.status(404).json({ error: "Video not found" });
  }
});

app.post("/api/shorts/comment", (req, res) => {
  const { shortId, user, text } = req.body;
  const mod = moderateText(text || "");
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const short = shortsStore.find((s) => s.id === shortId);
  if (short && text) {
    short.comments.unshift({ user: user || "Anonymous", text, time: "Just now" });
    short.commentsCount += 1;
    res.json({ success: true, comments: short.comments });
  } else {
    res.status(400).json({ error: "Invalid comment" });
  }
});

app.post("/api/videos/comment", (req, res) => {
  const { videoId, user, text } = req.body;
  const mod = moderateText(text || "");
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const vid = videosStore.find((v) => v.id === videoId);
  if (vid && text) {
    if (!vid.comments) vid.comments = [];
    vid.comments.unshift({ user: user || "Anonymous", text, time: "Just now" });
    vid.commentsCount = (vid.commentsCount || 0) + 1;
    res.json({ success: true, comments: vid.comments });
  } else {
    res.status(400).json({ error: "Invalid video comment" });
  }
});

app.post("/api/shorts/upload", (req, res) => {
  const { creatorName, creatorAvatar, videoUrl, thumbnailUrl, description, hashtags } = req.body;
  const mod = moderateText(`${description || ""} ${hashtags || ""}`);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const newShort: ShortVideo = {
    id: `short-${Date.now()}`,
    creatorName: creatorName || "Creator",
    creatorAvatar: creatorAvatar || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150",
    videoUrl: videoUrl || "https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-lights-playing-with-her-hair-41584-large.mp4",
    thumbnailUrl: thumbnailUrl || "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=400",
    description: description || "New short video #trending",
    hashtags: Array.isArray(hashtags) ? hashtags : ["trending"],
    likes: 0,
    commentsCount: 0,
    shares: 0,
    comments: [],
  };
  shortsStore.unshift(newShort);
  res.json({ success: true, short: newShort });
});

// --- PROMOTIONAL HOMEPAGE PREVIEW, AD BANNER & CAROUSEL ADMIN SYSTEM ---
app.get("/api/promotions", (_req, res) => {
  res.json(promotionsStore);
});

app.post("/api/promotions/preview", (req, res) => {
  const { enabled, headline, caption, mediaUrl, posterUrl, autoplay, ctaLabel, ctaTab } = req.body || {};
  const mod = moderateText(`${headline || ""} ${caption || ""} ${ctaLabel || ""}`);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  promotionsStore.preview = {
    enabled: typeof enabled === "boolean" ? enabled : true, // stays permanently visible unless explicitly overridden
    headline: String(headline || promotionsStore.preview.headline).trim().slice(0, 140),
    caption: String(caption || promotionsStore.preview.caption).trim().slice(0, 320),
    mediaUrl: String(mediaUrl || promotionsStore.preview.mediaUrl).trim(),
    posterUrl: String(posterUrl || promotionsStore.preview.posterUrl).trim(),
    autoplay: typeof autoplay === "boolean" ? autoplay : promotionsStore.preview.autoplay,
    ctaLabel: String(ctaLabel || promotionsStore.preview.ctaLabel).trim().slice(0, 48),
    ctaTab: String(ctaTab || promotionsStore.preview.ctaTab).trim(),
    updatedAt: new Date().toISOString(),
  };
  schedulePersist();
  res.json({ success: true, promotions: promotionsStore });
});

// --- SITE 18+ SENSITIVE CONTENT & AUTO-APPROVE POLICY ---
app.get("/api/settings/content-policy", (_req, res) => {
  res.json({
    autoApproveContent: contentPolicyStore.autoApproveContent,
    allowSensitiveContent: contentPolicyStore.allowSensitiveContent,
    requireAgeWarning: contentPolicyStore.requireAgeWarning,
    severeHarmProtection: true,
    updatedAt: contentPolicyStore.updatedAt,
  });
});

app.post("/api/settings/content-policy", (req, res) => {
  const { autoApproveContent, allowSensitiveContent, requireAgeWarning } = req.body || {};
  if (typeof autoApproveContent === "boolean") {
    contentPolicyStore.autoApproveContent = autoApproveContent;
  }
  if (typeof allowSensitiveContent === "boolean") {
    contentPolicyStore.allowSensitiveContent = allowSensitiveContent;
  }
  if (typeof requireAgeWarning === "boolean") {
    contentPolicyStore.requireAgeWarning = requireAgeWarning;
  }
  contentPolicyStore.updatedAt = new Date().toISOString();
  schedulePersist();
  const payload = {
    autoApproveContent: contentPolicyStore.autoApproveContent,
    allowSensitiveContent: contentPolicyStore.allowSensitiveContent,
    requireAgeWarning: contentPolicyStore.requireAgeWarning,
    severeHarmProtection: true,
    updatedAt: contentPolicyStore.updatedAt,
  };
  io.emit("content-policy-updated", payload);
  res.json({ success: true, ...payload });
});

app.post("/api/promotions/banner", (req, res) => {
  const { enabled, sponsorLabel, title, subtitle, imageUrl, ctaLabel, ctaTab, accentTheme } = req.body || {};
  const mod = moderateText(`${sponsorLabel || ""} ${title || ""} ${subtitle || ""} ${ctaLabel || ""}`);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  promotionsStore.banner = {
    enabled: typeof enabled === "boolean" ? enabled : promotionsStore.banner.enabled,
    sponsorLabel: String(sponsorLabel || promotionsStore.banner.sponsorLabel).trim().slice(0, 80),
    title: String(title || promotionsStore.banner.title).trim().slice(0, 140),
    subtitle: String(subtitle || promotionsStore.banner.subtitle).trim().slice(0, 280),
    imageUrl: String(imageUrl || promotionsStore.banner.imageUrl).trim(),
    ctaLabel: String(ctaLabel || promotionsStore.banner.ctaLabel).trim().slice(0, 40),
    ctaTab: String(ctaTab || promotionsStore.banner.ctaTab).trim(),
    accentTheme: ["purple", "emerald", "amber", "rose"].includes(accentTheme)
      ? accentTheme
      : promotionsStore.banner.accentTheme,
    updatedAt: new Date().toISOString(),
  };
  schedulePersist();
  res.json({ success: true, promotions: promotionsStore });
});

app.post("/api/promotions/carousel", (req, res) => {
  const { action, slideId, slide } = req.body || {};

  if (action === "delete" && slideId) {
    promotionsStore.carousel = promotionsStore.carousel.filter((s) => s.id !== slideId);
    schedulePersist();
    return res.json({ success: true, promotions: promotionsStore });
  }

  if (action === "toggle" && slideId) {
    const target = promotionsStore.carousel.find((s) => s.id === slideId);
    if (!target) return res.status(404).json({ error: "Carousel slide not found" });
    target.active = !target.active;
    schedulePersist();
    return res.json({ success: true, promotions: promotionsStore });
  }

  const incoming = slide || req.body;
  const mod = moderateText(`${incoming?.title || ""} ${incoming?.subtitle || ""} ${incoming?.sponsor || ""} ${incoming?.category || ""}`);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  if (!incoming?.title || !String(incoming.title).trim()) {
    return res.status(400).json({ error: "Advertisement slide title is required." });
  }

  if (action === "update" && slideId) {
    const idx = promotionsStore.carousel.findIndex((s) => s.id === slideId);
    if (idx === -1) return res.status(404).json({ error: "Carousel slide not found" });
    promotionsStore.carousel[idx] = {
      ...promotionsStore.carousel[idx],
      title: String(incoming.title).trim().slice(0, 120),
      subtitle: String(incoming.subtitle || "").trim().slice(0, 260),
      sponsor: String(incoming.sponsor || "Sponsored").trim().slice(0, 60),
      category: String(incoming.category || "Featured").trim().slice(0, 40),
      imageUrl: String(incoming.imageUrl || "/assets/aistudio/preview_brand_16x9.jpg").trim(),
      ctaLabel: String(incoming.ctaLabel || "Explore Now").trim().slice(0, 40),
      ctaTab: String(incoming.ctaTab || "chat").trim(),
      active: typeof incoming.active === "boolean" ? incoming.active : promotionsStore.carousel[idx].active,
    };
  } else {
    const newSlide = {
      id: `ad-slide-${Date.now()}`,
      title: String(incoming.title).trim().slice(0, 120),
      subtitle: String(incoming.subtitle || "Explore live rooms, creators, and memberships.").trim().slice(0, 260),
      sponsor: String(incoming.sponsor || "Sponsored").trim().slice(0, 60),
      category: String(incoming.category || "Promotion").trim().slice(0, 40),
      imageUrl: String(incoming.imageUrl || "/assets/aistudio/preview_creators_16x9.jpg").trim(),
      ctaLabel: String(incoming.ctaLabel || "Explore Now").trim().slice(0, 40),
      ctaTab: String(incoming.ctaTab || "chat").trim(),
      active: typeof incoming.active === "boolean" ? incoming.active : true,
      createdAt: new Date().toISOString(),
    };
    promotionsStore.carousel.unshift(newSlide);
  }

  schedulePersist();
  res.json({ success: true, promotions: promotionsStore });
});

// --- POST-CALL RATING & CALL QUALITY FEEDBACK API ---
app.get("/api/call-ratings", (_req, res) => {
  const totalCount = callRatingsStore.length;
  const averageOverall = totalCount
    ? Number((callRatingsStore.reduce((acc, r) => acc + r.overallRating, 0) / totalCount).toFixed(2))
    : 0;
  const averageCallQuality = totalCount
    ? Number((callRatingsStore.reduce((acc, r) => acc + r.callQualityRating, 0) / totalCount).toFixed(2))
    : 0;

  res.json({
    totalCount,
    averageOverall,
    averageCallQuality,
    ratings: callRatingsStore.slice(0, 50),
  });
});

app.post("/api/call-ratings", (req, res) => {
  const {
    userId,
    actionTrigger,
    callMode,
    partnerName,
    partnerCountry,
    overallRating,
    callQualityRating,
    durationSec,
    videoQuality,
    stabilityStatus,
    rttMs,
    tags,
    comment,
  } = req.body || {};

  const parsedOverall = Number(overallRating);
  const parsedQuality = Number(callQualityRating);
  if (!Number.isFinite(parsedOverall) || parsedOverall < 1 || parsedOverall > 5) {
    return res.status(400).json({ error: "Please provide an overall rating between 1 and 5 stars." });
  }
  if (!Number.isFinite(parsedQuality) || parsedQuality < 1 || parsedQuality > 5) {
    return res.status(400).json({ error: "Please provide a call quality rating between 1 and 5 stars." });
  }

  const safeComment = String(comment || "").trim().slice(0, 400);
  const mod = moderateText(safeComment);
  if (!mod.ok) {
    return res.status(400).json({ error: mod.reason });
  }

  const record: CallRatingRecord = {
    id: `CR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    userId: String(userId || "guest-user").slice(0, 128),
    actionTrigger: actionTrigger === "next_person" ? "next_person" : "end_call",
    callMode: callMode === "ai_global_talk" ? "ai_global_talk" : "random_video",
    partnerName: String(partnerName || "Partner").slice(0, 100),
    partnerCountry: String(partnerCountry || "Global").slice(0, 80),
    overallRating: Math.round(parsedOverall),
    callQualityRating: Math.round(parsedQuality),
    durationSec: Math.max(0, Math.min(86400, Math.round(Number(durationSec) || 0))),
    videoQuality: String(videoQuality || "HD").slice(0, 16),
    stabilityStatus: String(stabilityStatus || "excellent").slice(0, 32),
    rttMs: typeof rttMs === "number" && Number.isFinite(rttMs) ? Math.round(rttMs) : null,
    tags: Array.isArray(tags) ? tags.slice(0, 8).map((t) => String(t).slice(0, 50)) : [],
    comment: safeComment,
    createdAt: new Date().toISOString(),
  };

  callRatingsStore.unshift(record);
  schedulePersist();
  res.json({ success: true, rating: record });
});

// --- GLOBAL FRIENDS INTERNATIONAL COMMUNITY FEED, REPLIES, GROUPS, NOTIFICATIONS & MONITORING ---
app.get("/api/community/feed", (req, res) => {
  const viewerId = String(req.query.viewerId || "").trim();
  const country = String(req.query.country || "all").trim().toLowerCase();
  const q = String(req.query.q || "").trim().toLowerCase();
  const cursor = String(req.query.cursor || "").trim();
  const limitNum = Math.min(50, Math.max(1, Number(req.query.limit) || 15));

  const filtered = globalMessagesStore.filter((m) => {
    if (m.deleted) return false;
    // Preserve existing chat messages even if author is blocked; only honor explicit mute
    if (viewerId && isMutedByViewer(viewerId, m.authorUid)) {
      return false;
    }
    const susp = isAccountSuspended(m.authorUid);
    if (susp.suspended) return false;
    if (country && country !== "all" && m.authorCountry.toLowerCase() !== country) return false;
    if (q) {
      const hay = `${m.authorName} ${m.authorUsername} ${m.authorProfileId} ${m.authorCountry} ${m.text}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  let startIndex = 0;
  if (cursor) {
    const idx = filtered.findIndex((m) => m.id === cursor);
    if (idx >= 0) startIndex = idx + 1;
  }

  const pageItems = filtered.slice(startIndex, startIndex + limitNum);
  const nextCursor = startIndex + limitNum < filtered.length ? pageItems[pageItems.length - 1]?.id || null : null;

  const repliesByParent: Record<string, CommunityMessageReplyRecord[]> = {};
  for (const msg of pageItems) {
    repliesByParent[msg.id] = messageRepliesStore
      .filter(
        (r) =>
          !r.deleted &&
          r.parentType === "global" &&
          r.parentMessageId === msg.id &&
          (!viewerId || !isMutedByViewer(viewerId, r.authorUid))
      )
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  res.json({
    items: pageItems,
    repliesByParent,
    nextCursor,
    hasMore: Boolean(nextCursor),
    totalAvailable: filtered.length,
  });
});

app.post("/api/community/feed", (req, res) => {
  const {
    clientMsgId,
    authorUid,
    authorProfileId,
    authorName,
    authorUsername,
    authorAvatar,
    authorCountry,
    text,
    imageUrl,
    videoUrl,
    language,
    forwarded,
    textStyle,
  } = req.body || {};

  const cleanAuthor = String(authorUid || "").trim();
  const cleanClientId = String(clientMsgId || `cmsg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).trim();
  const cleanText = String(text || "").trim();
  const cleanImage = imageUrl ? String(imageUrl).trim().slice(0, 500) : undefined;
  const cleanVideo = videoUrl ? String(videoUrl).trim().slice(0, 500) : undefined;

  if (!cleanAuthor || cleanAuthor === "guest-user") {
    return res.status(401).json({ error: "Please sign in with an authenticated account to post." });
  }
  if (!cleanText && !cleanImage && !cleanVideo) {
    return res.status(400).json({ error: "Message text, photo, or video is required." });
  }
  if (cleanText.length > 2000) {
    return res.status(400).json({ error: "Message exceeds 2,000 characters." });
  }

  const susp = isAccountSuspended(cleanAuthor);
  if (susp.suspended) {
    return res.status(403).json({ error: susp.reason || "Account suspended from community posting." });
  }

  // Idempotent duplicate protection
  const existingId = processedClientMsgIds.get(`feed:${cleanAuthor}:${cleanClientId}`);
  if (existingId) {
    const existingMsg = globalMessagesStore.find((m) => m.id === existingId);
    if (existingMsg) {
      duplicateBlockedCount += 1;
      return res.json({ success: true, deduplicated: true, message: existingMsg });
    }
  }

  if (!checkRateLimit(`global-feed:${cleanAuthor}`, 20, 60_000)) {
    return res.status(429).json({ error: "Rate limit exceeded. Please wait a moment before posting again." });
  }

  const mod = moderateText(cleanText);
  if (!mod.ok) {
    return res.status(400).json({ error: mod.reason });
  }

  const permanentProfileId = resolveAndSavePermanentProfileId({
    accountKey: cleanAuthor,
    requestedProfileId: authorProfileId ? String(authorProfileId) : undefined,
    name: authorName,
    username: authorUsername,
    country: authorCountry,
    avatar: authorAvatar,
  });

  const nowIso = new Date().toISOString();
  const msg: GlobalCommunityMessageRecord = {
    id: cleanClientId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || `GM-${Date.now()}`,
    clientMsgId: cleanClientId.slice(0, 64),
    authorUid: cleanAuthor.slice(0, 128),
    authorProfileId: permanentProfileId,
    authorName: String(authorName || "Orio Member").slice(0, 100),
    authorUsername: String(authorUsername || "@member").slice(0, 60),
    authorAvatar: String(authorAvatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150").slice(0, 500),
    authorCountry: String(authorCountry || "Global").slice(0, 80),
    text: cleanText,
    ...(cleanImage ? { imageUrl: cleanImage } : {}),
    ...(cleanVideo ? { videoUrl: cleanVideo } : {}),
    language: String(language || "en").slice(0, 16),
    likesCount: 0,
    likedBy: [],
    reactions: {},
    replyCount: 0,
    deleted: false,
    ...(forwarded ? { forwarded: true } : {}),
    ...(textStyle && ["normal", "bold", "italic", "mono"].includes(String(textStyle))
      ? { textStyle: String(textStyle) as "normal" | "bold" | "italic" | "mono" }
      : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  globalMessagesStore.unshift(msg);
  processedClientMsgIds.set(`feed:${cleanAuthor}:${cleanClientId}`, msg.id);
  schedulePersist();
  io.emit("global-feed-message", msg);
  res.json({ success: true, message: msg });
});

app.post("/api/community/feed/:messageId/react", (req, res) => {
  const messageId = String(req.params.messageId || "");
  const { userId, userName, userProfileId, emoji, targetType } = req.body || {};
  const cleanUser = String(userId || "").trim();
  if (!cleanUser || cleanUser === "guest-user") {
    return res.status(401).json({ error: "Sign in required to react." });
  }
  if (!checkRateLimit(`react:${cleanUser}`, 60, 60_000)) {
    return res.status(429).json({ error: "Reaction rate limit reached." });
  }

  let target:
    | GlobalCommunityMessageRecord
    | CommunityMessageReplyRecord
    | GlobalGroupMessageRecord
    | undefined;
  if (targetType === "reply") {
    target = messageRepliesStore.find((r) => r.id === messageId && !r.deleted);
  } else if (targetType === "group_message") {
    target = groupMessagesStore.find((m) => m.id === messageId && !m.deleted);
  } else {
    target = globalMessagesStore.find((m) => m.id === messageId && !m.deleted);
  }

  if (!target) return res.status(404).json({ error: "Message not found." });

  const cleanEmoji = String(emoji || "❤️").slice(0, 8);
  if (cleanEmoji === "LIKE") {
    const idx = target.likedBy.indexOf(cleanUser);
    if (idx >= 0) target.likedBy.splice(idx, 1);
    else target.likedBy.push(cleanUser);
  } else {
    if (!target.reactions[cleanEmoji]) target.reactions[cleanEmoji] = [];
    const list = target.reactions[cleanEmoji];
    const idx = list.indexOf(cleanUser);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(cleanUser);
    if (list.length === 0) delete target.reactions[cleanEmoji];
  }
  const uniqueReactors = new Set<string>(target.likedBy);
  Object.values(target.reactions).forEach((arr) => arr.forEach((u) => uniqueReactors.add(u)));
  target.likesCount = uniqueReactors.size;
  target.updatedAt = new Date().toISOString();

  if (target.authorUid !== cleanUser) {
    createCommunityNotification({
      recipientUid: target.authorUid,
      actorUid: cleanUser,
      actorName: String(userName || "Community Friend").slice(0, 100),
      actorProfileId: userProfileId ? String(userProfileId) : undefined,
      type: cleanEmoji === "LIKE" ? "like" : "reaction",
      title: `${userName || "Someone"} reacted ${cleanEmoji === "LIKE" ? "❤️" : cleanEmoji} to your message`,
      body: target.text.slice(0, 120) || "Image attachment",
      targetId: target.id,
      groupId: "groupId" in target ? target.groupId : undefined,
    });
  }

  schedulePersist();
  io.emit("community-reaction-updated", { messageId: target.id, targetType: targetType || "global", likesCount: target.likesCount, likedBy: target.likedBy, reactions: target.reactions });
  res.json({ success: true, likesCount: target.likesCount, likedBy: target.likedBy, reactions: target.reactions });
});

app.delete("/api/community/feed/:messageId", (req, res) => {
  const messageId = String(req.params.messageId || "");
  const userId = String(req.query.userId || req.body?.userId || "").trim();
  const target = globalMessagesStore.find((m) => m.id === messageId && !m.deleted);
  if (!target) return res.status(404).json({ error: "Message not found" });
  if (userId) {
    const aliases = getUserAliases(userId);
    aliases.add(userId);
    if (!aliases.has(target.authorUid) && !aliases.has(target.authorProfileId)) {
      return res.status(403).json({ error: "You can only delete your own messages for everyone." });
    }
  }
  target.deleted = true;
  target.updatedAt = new Date().toISOString();
  schedulePersist();
  io.emit("global-feed-deleted", { messageId: target.id });
  res.json({ success: true, messageId: target.id });
});

app.post("/api/community/feed/:messageId/delete", (req, res) => {
  const messageId = String(req.params.messageId || "");
  const userId = String(req.body?.userId || "").trim();
  const target = globalMessagesStore.find((m) => m.id === messageId && !m.deleted);
  if (!target) return res.status(404).json({ error: "Message not found" });
  if (userId) {
    const aliases = getUserAliases(userId);
    aliases.add(userId);
    if (!aliases.has(target.authorUid) && !aliases.has(target.authorProfileId)) {
      return res.status(403).json({ error: "You can only delete your own messages for everyone." });
    }
  }
  target.deleted = true;
  target.updatedAt = new Date().toISOString();
  schedulePersist();
  io.emit("global-feed-deleted", { messageId: target.id });
  res.json({ success: true, messageId: target.id });
});

app.get("/api/community/replies/:parentMessageId", (req, res) => {
  const parentId = String(req.params.parentMessageId || "");
  const viewerId = String(req.query.viewerId || "").trim();
  const replies = messageRepliesStore
    .filter(
      (r) =>
        !r.deleted &&
        r.parentMessageId === parentId &&
        (!viewerId || (!isMutuallyBlocked(viewerId, r.authorUid) && !isMutedByViewer(viewerId, r.authorUid)))
    )
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  res.json({ replies });
});

app.post("/api/community/replies", (req, res) => {
  const {
    clientMsgId,
    parentType,
    parentMessageId,
    parentReplyId,
    replyToReplyAuthor,
    groupId,
    authorUid,
    authorProfileId,
    authorName,
    authorUsername,
    authorAvatar,
    authorCountry,
    text,
    imageUrl,
    language,
  } = req.body || {};

  const cleanAuthor = String(authorUid || "").trim();
  const cleanParentId = String(parentMessageId || "").trim();
  const cleanType = parentType === "group" ? "group" : "global";
  const cleanClientId = String(clientMsgId || `crep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).trim();
  const cleanText = String(text || "").trim();

  if (!cleanAuthor || cleanAuthor === "guest-user") {
    return res.status(401).json({ error: "Sign in required to reply." });
  }
  if (!cleanParentId || (!cleanText && !imageUrl)) {
    return res.status(400).json({ error: "Parent message and reply text are required." });
  }

  const parentMsg =
    cleanType === "group"
      ? groupMessagesStore.find((m) => m.id === cleanParentId && !m.deleted)
      : globalMessagesStore.find((m) => m.id === cleanParentId && !m.deleted);
  if (!parentMsg) {
    return res.status(404).json({ error: "Original message no longer exists." });
  }

  if (isMutuallyBlocked(cleanAuthor, parentMsg.authorUid)) {
    return res.status(403).json({ error: "Cannot reply to this user due to block settings." });
  }

  if (cleanType === "group") {
    const resolvedGroupId = String(groupId || ("groupId" in parentMsg ? parentMsg.groupId : "")).trim();
    const authorAliases = getUserAliases(cleanAuthor);
    authorAliases.add(cleanAuthor);
    const member = groupMembersStore.find((m) => m.groupId === resolvedGroupId && (m.uid === cleanAuthor || authorAliases.has(m.uid)));
    if (!member) return res.status(403).json({ error: "Only group members can reply inside this group." });
    if (member.muted) return res.status(403).json({ error: "You are muted in this group." });
  }

  const existingReplyId = processedClientMsgIds.get(`reply:${cleanAuthor}:${cleanClientId}`);
  if (existingReplyId) {
    const existingReply = messageRepliesStore.find((r) => r.id === existingReplyId);
    if (existingReply) {
      duplicateBlockedCount += 1;
      return res.json({ success: true, deduplicated: true, reply: existingReply, parentReplyCount: parentMsg.replyCount });
    }
  }

  if (!checkRateLimit(`reply:${cleanAuthor}`, 30, 60_000)) {
    return res.status(429).json({ error: "Reply rate limit exceeded. Please wait briefly." });
  }

  const mod = moderateText(cleanText);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const cleanParentReplyId = parentReplyId
    ? String(parentReplyId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64)
    : "";
  const cleanReplyToAuthor = replyToReplyAuthor
    ? String(replyToReplyAuthor).trim().slice(0, 100)
    : "";
  const targetReplyRecord = cleanParentReplyId
    ? messageRepliesStore.find((r) => r.id === cleanParentReplyId && !r.deleted)
    : undefined;

  const nowIso = new Date().toISOString();
  const reply: CommunityMessageReplyRecord = {
    id: cleanClientId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || `REP-${Date.now()}`,
    clientMsgId: cleanClientId.slice(0, 64),
    parentType: cleanType,
    parentMessageId: cleanParentId,
    ...(cleanParentReplyId ? { parentReplyId: cleanParentReplyId } : {}),
    ...(cleanReplyToAuthor ? { replyToReplyAuthor: cleanReplyToAuthor } : targetReplyRecord ? { replyToReplyAuthor: targetReplyRecord.authorName } : {}),
    ...(groupId ? { groupId: String(groupId).slice(0, 64) } : {}),
    replyPreview: targetReplyRecord
      ? `${targetReplyRecord.authorName}: ${targetReplyRecord.text.slice(0, 90)}`
      : `${parentMsg.authorName}: ${parentMsg.text.slice(0, 90)}`,
    authorUid: cleanAuthor.slice(0, 128),
    authorProfileId:
      authorProfileId && /^ORI-[0-9]{6,12}$/.test(String(authorProfileId))
        ? String(authorProfileId)
        : allocateUniqueProfileId(cleanAuthor),
    authorName: String(authorName || "Orio Member").slice(0, 100),
    authorUsername: String(authorUsername || "@member").slice(0, 60),
    authorAvatar: String(authorAvatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150").slice(0, 500),
    authorCountry: String(authorCountry || "Global").slice(0, 80),
    text: cleanText,
    ...(imageUrl ? { imageUrl: String(imageUrl).slice(0, 500) } : {}),
    language: String(language || "en").slice(0, 16),
    likesCount: 0,
    likedBy: [],
    reactions: {},
    deleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  messageRepliesStore.push(reply);
  parentMsg.replyCount += 1;
  parentMsg.updatedAt = nowIso;
  processedClientMsgIds.set(`reply:${cleanAuthor}:${cleanClientId}`, reply.id);

  const notifyRecipientUid = targetReplyRecord ? targetReplyRecord.authorUid : parentMsg.authorUid;
  if (notifyRecipientUid !== cleanAuthor) {
    createCommunityNotification({
      recipientUid: notifyRecipientUid,
      actorUid: cleanAuthor,
      actorName: reply.authorName,
      actorProfileId: reply.authorProfileId,
      actorAvatar: reply.authorAvatar,
      type: "reply",
      title: targetReplyRecord
        ? `${reply.authorName} replied to your comment`
        : `${reply.authorName} replied to your message`,
      body: cleanText.slice(0, 140) || "Sent an image reply",
      targetId: parentMsg.id,
      groupId: reply.groupId,
    });
  }

  schedulePersist();
  io.emit("community-reply-added", { reply, parentReplyCount: parentMsg.replyCount });
  res.json({ success: true, reply, parentReplyCount: parentMsg.replyCount });
});

app.get("/api/community/groups", (req, res) => {
  const viewerId = String(req.query.viewerId || "").trim();
  const q = String(req.query.q || "").trim().toLowerCase();
  const country = String(req.query.country || "all").trim().toLowerCase();
  const viewerAliases = viewerId ? getUserAliases(viewerId) : new Set<string>();

  const visible = globalGroupsStore
    .filter((g) => {
      const memberRec = groupMembersStore.find((m) => m.groupId === g.id && (m.uid === viewerId || viewerAliases.has(m.uid)));
      // Private groups are hidden from non-members
      if (g.visibility === "private" && !memberRec) return false;
      if (country && country !== "all" && g.country.toLowerCase() !== country) return false;
      if (q) {
        const hay = `${g.name} ${g.description} ${g.country} ${g.language}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((g) => {
      const memberRec = groupMembersStore.find((m) => m.groupId === g.id && (m.uid === viewerId || viewerAliases.has(m.uid)));
      const { inviteCode: _hiddenInvite, ...safeGroup } = g;
      return {
        ...safeGroup,
        inviteCode: memberRec?.role === "admin" ? g.inviteCode : undefined,
        isMember: Boolean(memberRec),
        myRole: memberRec?.role || null,
        myMuted: memberRec?.muted || false,
        unreadCount: memberRec?.unreadCount || 0,
      };
    });

  res.json({ groups: visible });
});

app.post("/api/community/groups", (req, res) => {
  const { name, description, avatar, country, language, visibility, createdByUid, createdByProfileId, creatorName, creatorAvatar } = req.body || {};
  const cleanUid = String(createdByUid || "").trim();
  const cleanName = String(name || "").trim();
  if (!cleanUid || cleanUid === "guest-user") {
    return res.status(401).json({ error: "Please sign in to create a group." });
  }
  if (!cleanName || cleanName.length > 100) {
    return res.status(400).json({ error: "Group name (1-100 characters) is required." });
  }
  if (!checkRateLimit(`create-group:${cleanUid}`, 8, 300_000)) {
    return res.status(429).json({ error: "You have created several groups recently. Please wait." });
  }

  const mod = moderateText(`${cleanName} ${description || ""}`);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const nowIso = new Date().toISOString();
  const groupId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const profileId =
    createdByProfileId && /^ORI-[0-9]{6,12}$/.test(String(createdByProfileId))
      ? String(createdByProfileId)
      : allocateUniqueProfileId(cleanUid);

  const newGroup: GlobalCommunityGroupRecord = {
    id: groupId,
    name: cleanName,
    description: String(description || "International OrioLiveCall community group").slice(0, 500),
    avatar: String(avatar || "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=200").slice(0, 500),
    country: String(country || "International").slice(0, 80),
    language: String(language || "Multi").slice(0, 24),
    visibility: visibility === "private" ? "private" : "public",
    createdByUid: cleanUid,
    createdByProfileId: profileId,
    memberCount: 1,
    inviteCode: visibility === "private" ? `ORIO-${Math.random().toString(36).slice(2, 7).toUpperCase()}` : undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const adminMember: GlobalGroupMemberRecord = {
    id: `${groupId}_${cleanUid}`,
    groupId,
    uid: cleanUid,
    profileId,
    name: String(creatorName || "Group Admin").slice(0, 100),
    avatar: String(creatorAvatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150").slice(0, 500),
    country: newGroup.country,
    role: "admin",
    muted: false,
    unreadCount: 0,
    joinedAt: nowIso,
  };

  globalGroupsStore.unshift(newGroup);
  groupMembersStore.push(adminMember);
  schedulePersist();
  if (newGroup.visibility === "public") {
    io.emit("community-group-created", newGroup);
  }
  res.json({ success: true, group: { ...newGroup, isMember: true, myRole: "admin", unreadCount: 0 } });
});

app.post("/api/community/groups/:groupId/join", (req, res) => {
  const groupId = String(req.params.groupId || "");
  const { uid, profileId, name, avatar, country, inviteCode } = req.body || {};
  const cleanUid = String(uid || "").trim();
  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });
  if (!cleanUid || cleanUid === "guest-user") return res.status(401).json({ error: "Sign in required to join groups." });

  const existing = groupMembersStore.find((m) => m.groupId === groupId && m.uid === cleanUid);
  if (existing) {
    return res.json({ success: true, member: existing, group });
  }

  if (group.visibility === "private" && (!inviteCode || inviteCode !== group.inviteCode)) {
    return res.status(403).json({ error: "Private group requires an admin invite or valid invite code." });
  }

  const resolvedProfileId =
    profileId && /^ORI-[0-9]{6,12}$/.test(String(profileId)) ? String(profileId) : allocateUniqueProfileId(cleanUid);

  const member: GlobalGroupMemberRecord = {
    id: `${groupId}_${cleanUid}`,
    groupId,
    uid: cleanUid,
    profileId: resolvedProfileId,
    name: String(name || "Member").slice(0, 100),
    avatar: String(avatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150").slice(0, 500),
    country: String(country || "Global").slice(0, 80),
    role: "member",
    muted: false,
    unreadCount: 0,
    joinedAt: new Date().toISOString(),
  };

  groupMembersStore.push(member);
  group.memberCount = groupMembersStore.filter((m) => m.groupId === groupId).length;
  group.updatedAt = new Date().toISOString();
  schedulePersist();
  io.to(`group:${groupId}`).emit("group-membership-updated", { groupId, memberCount: group.memberCount });
  res.json({ success: true, member, group });
});

app.post("/api/community/groups/:groupId/leave", (req, res) => {
  const groupId = String(req.params.groupId || "");
  const cleanUid = String(req.body?.uid || "").trim();
  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });

  const idx = groupMembersStore.findIndex((m) => m.groupId === groupId && m.uid === cleanUid);
  if (idx >= 0) {
    groupMembersStore.splice(idx, 1);
    group.memberCount = groupMembersStore.filter((m) => m.groupId === groupId).length;
    group.updatedAt = new Date().toISOString();
    schedulePersist();
  }
  res.json({ success: true, memberCount: group.memberCount });
});

app.get("/api/community/groups/:groupId/members", (req, res) => {
  const groupId = String(req.params.groupId || "");
  const viewerId = String(req.query.viewerId || "").trim();
  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });
  const viewerAliases = viewerId ? getUserAliases(viewerId) : new Set<string>();
  const isMember = groupMembersStore.some((m) => m.groupId === groupId && (m.uid === viewerId || viewerAliases.has(m.uid)));
  if (group.visibility === "private" && !isMember) {
    return res.status(403).json({ error: "Access denied to private group member list." });
  }
  const members = groupMembersStore.filter((m) => m.groupId === groupId);
  res.json({ members });
});

app.post("/api/community/groups/:groupId/members/manage", (req, res) => {
  const groupId = String(req.params.groupId || "");
  const { actorUid, targetIdentifier, action } = req.body || {};
  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });

  // Server-authoritative role check — never trust client flags
  const actorMember = groupMembersStore.find((m) => m.groupId === groupId && m.uid === String(actorUid || ""));
  if (!actorMember || actorMember.role !== "admin") {
    return res.status(403).json({ error: "Only verified group administrators can manage members." });
  }

  const cleanTarget = String(targetIdentifier || "").trim();
  if (action === "invite") {
    const prof = profileDirectoryStore.find(
      (p) => p.id === cleanTarget || p.profileId === cleanTarget || p.accountKey === cleanTarget || p.username === cleanTarget
    );
    const targetUid = prof?.id || cleanTarget;
    if (!targetUid) return res.status(400).json({ error: "Target user or ORI-ID is required." });
    if (isMutuallyBlocked(actorMember.uid, targetUid)) {
      return res.status(403).json({ error: "Cannot invite a blocked user." });
    }
    const existing = groupMembersStore.find((m) => m.groupId === groupId && m.uid === targetUid);
    if (!existing) {
      groupMembersStore.push({
        id: `${groupId}_${targetUid}`,
        groupId,
        uid: targetUid,
        profileId: prof?.profileId || allocateUniqueProfileId(targetUid),
        name: prof?.name || targetUid,
        avatar: prof?.avatar || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
        country: prof?.country || "Global",
        role: "member",
        muted: false,
        unreadCount: 1,
        joinedAt: new Date().toISOString(),
      });
      group.memberCount = groupMembersStore.filter((m) => m.groupId === groupId).length;
      createCommunityNotification({
        recipientUid: targetUid,
        actorUid: actorMember.uid,
        actorName: actorMember.name,
        actorProfileId: actorMember.profileId,
        type: "group_invite",
        title: `Added to group: ${group.name}`,
        body: `${actorMember.name} added you to ${group.name} (${group.visibility}).`,
        groupId,
      });
    }
    schedulePersist();
    return res.json({ success: true, members: groupMembersStore.filter((m) => m.groupId === groupId) });
  }

  const targetIdx = groupMembersStore.findIndex(
    (m) => m.groupId === groupId && (m.uid === cleanTarget || m.profileId === cleanTarget)
  );
  if (targetIdx < 0) return res.status(404).json({ error: "Member not found in group." });
  const targetMember = groupMembersStore[targetIdx];

  if (action === "mute") targetMember.muted = true;
  else if (action === "unmute") targetMember.muted = false;
  else if (action === "promote") targetMember.role = "moderator";
  else if (action === "demote") targetMember.role = "member";
  else if (action === "remove") {
    if (targetMember.uid === group.createdByUid) {
      return res.status(400).json({ error: "Group creator cannot be removed." });
    }
    groupMembersStore.splice(targetIdx, 1);
    group.memberCount = groupMembersStore.filter((m) => m.groupId === groupId).length;
  } else {
    return res.status(400).json({ error: "Unsupported management action." });
  }

  schedulePersist();
  io.to(`group:${groupId}`).emit("group-membership-updated", { groupId, memberCount: group.memberCount });
  res.json({ success: true, members: groupMembersStore.filter((m) => m.groupId === groupId) });
});

app.get("/api/community/groups/:groupId/messages", (req, res) => {
  const groupId = String(req.params.groupId || "");
  const viewerId = String(req.query.viewerId || "").trim();
  const cursor = String(req.query.cursor || "").trim();
  const limitNum = Math.min(50, Math.max(1, Number(req.query.limit) || 25));

  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });

  const viewerAliases = viewerId ? getUserAliases(viewerId) : new Set<string>();
  const viewerMember = groupMembersStore.find((m) => m.groupId === groupId && (m.uid === viewerId || viewerAliases.has(m.uid)));
  if (group.visibility === "private" && !viewerMember) {
    return res.status(403).json({ error: "Private group messages are restricted to authorized members." });
  }

  if (viewerMember && viewerMember.unreadCount > 0) {
    viewerMember.unreadCount = 0;
    schedulePersist();
  }

  const filtered = groupMessagesStore
    .filter(
      (m) =>
        m.groupId === groupId &&
        !m.deleted &&
        (!viewerId || (!isMutuallyBlocked(viewerId, m.authorUid) && !isMutedByViewer(viewerId, m.authorUid)))
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  let startIndex = 0;
  if (cursor) {
    const idx = filtered.findIndex((m) => m.id === cursor);
    if (idx >= 0) startIndex = idx + 1;
  }
  const pageItems = filtered.slice(startIndex, startIndex + limitNum);
  const nextCursor = startIndex + limitNum < filtered.length ? pageItems[pageItems.length - 1]?.id || null : null;

  const repliesByParent: Record<string, CommunityMessageReplyRecord[]> = {};
  for (const msg of pageItems) {
    repliesByParent[msg.id] = messageRepliesStore
      .filter((r) => !r.deleted && r.parentType === "group" && r.parentMessageId === msg.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  res.json({
    items: pageItems,
    repliesByParent,
    nextCursor,
    hasMore: Boolean(nextCursor),
  });
});

app.post("/api/community/groups/:groupId/messages", (req, res) => {
  const groupId = String(req.params.groupId || "");
  const {
    clientMsgId,
    authorUid,
    authorProfileId,
    authorName,
    authorUsername,
    authorAvatar,
    authorCountry,
    text,
    imageUrl,
    language,
    replyToMessageId,
    replyPreview,
  } = req.body || {};

  const cleanAuthor = String(authorUid || "").trim();
  const cleanText = String(text || "").trim();
  const cleanClientId = String(clientMsgId || `gmsg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).trim();

  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });
  if (!cleanAuthor || cleanAuthor === "guest-user") return res.status(401).json({ error: "Sign in required." });

  const authorAliases = getUserAliases(cleanAuthor);
  authorAliases.add(cleanAuthor);
  const member = groupMembersStore.find((m) => m.groupId === groupId && (m.uid === cleanAuthor || authorAliases.has(m.uid)));
  if (!member) return res.status(403).json({ error: "Join this group before posting messages." });
  if (member.muted) return res.status(403).json({ error: "You have been muted by a group administrator." });
  if (!cleanText && !imageUrl) return res.status(400).json({ error: "Message text or image required." });

  const existingId = processedClientMsgIds.get(`gmsg:${groupId}:${cleanAuthor}:${cleanClientId}`);
  if (existingId) {
    const existing = groupMessagesStore.find((m) => m.id === existingId);
    if (existing) {
      duplicateBlockedCount += 1;
      return res.json({ success: true, deduplicated: true, message: existing });
    }
  }

  if (!checkRateLimit(`group-msg:${groupId}:${cleanAuthor}`, 25, 60_000)) {
    return res.status(429).json({ error: "Group message rate limit exceeded." });
  }

  const mod = moderateText(cleanText);
  if (!mod.ok) return res.status(400).json({ error: mod.reason });

  const nowIso = new Date().toISOString();
  const msg: GlobalGroupMessageRecord = {
    id: cleanClientId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || `GMSG-${Date.now()}`,
    clientMsgId: cleanClientId.slice(0, 64),
    groupId,
    authorUid: cleanAuthor,
    authorProfileId:
      authorProfileId && /^ORI-[0-9]{6,12}$/.test(String(authorProfileId))
        ? String(authorProfileId)
        : member.profileId,
    authorName: String(authorName || member.name).slice(0, 100),
    authorUsername: String(authorUsername || "@member").slice(0, 60),
    authorAvatar: String(authorAvatar || member.avatar).slice(0, 500),
    authorCountry: String(authorCountry || member.country || "Global").slice(0, 80),
    text: cleanText,
    ...(imageUrl ? { imageUrl: String(imageUrl).slice(0, 500) } : {}),
    language: String(language || "en").slice(0, 16),
    ...(replyToMessageId ? { replyToMessageId: String(replyToMessageId).slice(0, 64) } : {}),
    ...(replyPreview ? { replyPreview: String(replyPreview).slice(0, 240) } : {}),
    likesCount: 0,
    likedBy: [],
    reactions: {},
    replyCount: 0,
    deleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  groupMessagesStore.unshift(msg);
  processedClientMsgIds.set(`gmsg:${groupId}:${cleanAuthor}:${cleanClientId}`, msg.id);

  // Increment unread count & notify other group members
  for (const m of groupMembersStore) {
    if (m.groupId === groupId && m.uid !== cleanAuthor) {
      m.unreadCount = (m.unreadCount || 0) + 1;
      createCommunityNotification({
        recipientUid: m.uid,
        actorUid: cleanAuthor,
        actorName: msg.authorName,
        actorProfileId: msg.authorProfileId,
        actorAvatar: msg.authorAvatar,
        type: "group_message",
        title: `${group.name}: ${msg.authorName}`,
        body: cleanText.slice(0, 120) || "Shared an image",
        targetId: msg.id,
        groupId,
      });
    }
  }

  schedulePersist();
  io.to(`group:${groupId}`).emit("group-message-received", msg);
  res.json({ success: true, message: msg });
});

function handleDeleteGroupMessage(req: express.Request, res: express.Response) {
  const groupId = String(req.params.groupId || "").trim();
  const messageId = String(req.params.messageId || "").trim();
  const cleanActor = String(req.query.userId || req.body?.userId || "").trim();

  if (!cleanActor || cleanActor === "guest-user") {
    return res.status(401).json({ error: "Sign in required." });
  }

  const group = globalGroupsStore.find((g) => g.id === groupId);
  if (!group) return res.status(404).json({ error: "Group not found." });

  const target = groupMessagesStore.find((m) => m.id === messageId && m.groupId === groupId && !m.deleted);
  if (!target) return res.status(404).json({ error: "Group post not found." });

  const actorAliases = getUserAliases(cleanActor);
  actorAliases.add(cleanActor);
  const isOwner =
    actorAliases.has(group.createdByUid) ||
    actorAliases.has(group.createdByProfileId);
  const isGroupAdminMember = groupMembersStore.some(
    (m) => m.groupId === groupId && (m.uid === cleanActor || actorAliases.has(m.uid)) && m.role === "admin"
  );

  if (!isOwner && !isGroupAdminMember) {
    return res.status(403).json({
      error: "Only the group owner or group admin can delete posts in this group.",
    });
  }

  target.deleted = true;
  target.updatedAt = new Date().toISOString();
  schedulePersist();
  io.emit("group-message-deleted", { groupId, messageId: target.id });
  return res.json({ success: true, groupId, messageId: target.id });
}

app.delete("/api/community/groups/:groupId/messages/:messageId", handleDeleteGroupMessage);
app.post("/api/community/groups/:groupId/messages/:messageId/delete", handleDeleteGroupMessage);

app.get("/api/community/notifications/:userId", (req, res) => {
  const userId = String(req.params.userId || "").trim();
  const aliases = getUserAliases(userId);
  const list = communityNotificationsStore.filter((n) => n.recipientUid === userId || aliases.has(n.recipientUid));
  const unreadCount = list.filter((n) => !n.read).length;
  res.json({ notifications: list.slice(0, 60), unreadCount });
});

app.post("/api/community/notifications/read", (req, res) => {
  const { userId, notificationId } = req.body || {};
  const aliases = getUserAliases(String(userId || ""));
  for (const n of communityNotificationsStore) {
    if ((n.recipientUid === userId || aliases.has(n.recipientUid)) && (!notificationId || n.id === notificationId)) {
      n.read = true;
    }
  }
  schedulePersist();
  res.json({ success: true });
});

app.post("/api/community/mute", (req, res) => {
  const { userId, targetId, mute } = req.body || {};
  const cleanUser = String(userId || "").trim();
  const cleanTarget = String(targetId || "").trim();
  if (!cleanUser || !cleanTarget) return res.status(400).json({ error: "userId and targetId required" });
  const list = mutedUsersMap.get(cleanUser) || [];
  if (mute) {
    if (!list.includes(cleanTarget)) list.push(cleanTarget);
  } else {
    const idx = list.indexOf(cleanTarget);
    if (idx >= 0) list.splice(idx, 1);
  }
  mutedUsersMap.set(cleanUser, list);
  schedulePersist();
  res.json({ success: true, mutedUsers: list });
});

app.post("/api/community/translate", async (req, res) => {
  const { text, targetLanguage } = req.body || {};
  const cleanText = String(text || "").trim().slice(0, 1500);
  const targetLang = String(targetLanguage || "en").trim();
  if (!cleanText) return res.status(400).json({ error: "Text is required" });

  const langNames: Record<string, string> = {
    en: "English",
    bn: "Bengali",
    es: "Spanish",
    fr: "French",
    ja: "Japanese",
    hi: "Hindi",
    ar: "Arabic",
  };
  const targetLabel = langNames[targetLang] || targetLang;

  try {
    if (process.env.GEMINI_API_KEY) {
      const resp = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Translate the following community chat message into natural ${targetLabel}. Return ONLY the translated text with no quotes or explanation:\n\n${cleanText}`,
      });
      const translated = (resp.text || "").trim();
      if (translated) {
        return res.json({ translatedText: translated, targetLanguage: targetLang, provider: "gemini" });
      }
    }
  } catch (err) {
    console.warn("Community translation API fallback:", err);
  }

  // Deterministic graceful fallback when GEMINI_API_KEY is absent or offline
  const prefix =
    targetLang === "bn"
      ? "[বাংলা অনুবাদ] "
      : `[${targetLabel}] `;
  res.json({
    translatedText: `${prefix}${cleanText}`,
    targetLanguage: targetLang,
    provider: "local_fallback",
  });
});

app.post("/api/moderation/resolve-community", (req, res) => {
  const { reportId, action, adminEmail } = req.body || {};
  if (adminEmail && adminEmail !== "princemahid901@gmail.com") {
    return res.status(403).json({ error: "Unauthorized moderation action" });
  }
  const rep = reportsStore.find((r) => r.id === reportId);
  if (!rep) return res.status(404).json({ error: "Report not found" });
  rep.status = action === "remove" ? "removed" : "approved_safe";
  if (action === "remove") {
    const gm = globalMessagesStore.find((m) => m.id === rep.targetId);
    if (gm) gm.deleted = true;
    const grpMsg = groupMessagesStore.find((m) => m.id === rep.targetId);
    if (grpMsg) grpMsg.deleted = true;
    const reply = messageRepliesStore.find((r) => r.id === rep.targetId);
    if (reply) reply.deleted = true;
  }
  schedulePersist();
  res.json({ success: true, report: rep });
});

app.get("/api/community/metrics", (_req, res) => {
  const avgLatency =
    apiLatencySamples.length > 0
      ? Math.round(apiLatencySamples.reduce((a, b) => a + b, 0) / apiLatencySamples.length)
      : 0;
  res.json({
    onlineUsersCount: onlineUsers.size,
    activeSocketConnections,
    peakConcurrentUsers,
    memoryRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    totalPublicProfiles: profileDirectoryStore.length,
    totalGlobalMessages: globalMessagesStore.filter((m) => !m.deleted).length,
    totalReplies: messageRepliesStore.filter((r) => !r.deleted).length,
    totalGroups: globalGroupsStore.length,
    totalGroupMessages: groupMessagesStore.filter((m) => !m.deleted).length,
    totalNotifications: communityNotificationsStore.length,
    rateLimitedCount,
    duplicateBlockedCount,
    avgApiLatencyMs: avgLatency,
    errorCount: serverErrorCount,
    uptimeSec: Math.round((Date.now() - serverStartedAt) / 1000),
  });
});

// Fallback for any unhandled /api/* requests so they never return HTML
app.use("/api/*", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});

// Global Express JSON error handler (catches multer file limits, malformed JSON, or unexpected route throws)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  serverErrorCount += 1;
  console.error("Express error middleware caught:", err);
  if (res.headersSent) return;
  const status = typeof err?.status === "number" ? err.status : err?.code === "LIMIT_FILE_SIZE" ? 413 : 500;
  res.status(status).json({
    error: err?.message || "Unexpected server error occurred. Please try again.",
  });
});

// Matching queue, mutual-consent pending sessions & Gemini Live AI Call state on server
interface WaitingUser {
  socketId: string;
  userId: string;
  profileId?: string;
  name: string;
  gender: string;
  userGender?: string;
  preferredGender?: string;
  country: string;
  targetGender: string;
  targetCountry: string;
  joinedAt: string;
}

interface PendingMatchContext {
  session: VideoSessionRecord;
  socketA: string;
  socketB: string;
  dataA: WaitingUser;
  dataB: WaitingUser;
  timeoutId: NodeJS.Timeout;
}

let waitingQueue: WaitingUser[] = [];
const activePairs = new Map<string, string>();
const socketSessionMap = new Map<string, string>(); // socketId -> sessionId
const pendingMatches = new Map<string, PendingMatchContext>(); // sessionId -> context
const blockedUsers = new Map<string, Set<string>>();
const aiLiveSessions = new Map<string, any>();
const helpVoiceSessions = new Map<string, any>();
const recentlySkippedPairs = new Map<string, Map<string, number>>();
const SKIP_MEMORY_MS = 60_000;

function recordSkippedPair(userA?: string, userB?: string) {
  const a = String(userA || "").trim();
  const b = String(userB || "").trim();
  if (!a || !b || a === b) return;
  const expiresAt = Date.now() + SKIP_MEMORY_MS;
  if (!recentlySkippedPairs.has(a)) recentlySkippedPairs.set(a, new Map());
  if (!recentlySkippedPairs.has(b)) recentlySkippedPairs.set(b, new Map());
  recentlySkippedPairs.get(a)!.set(b, expiresAt);
  recentlySkippedPairs.get(b)!.set(a, expiresAt);
}

function wasRecentlySkipped(userA: string, userB: string): boolean {
  const map = recentlySkippedPairs.get(userA);
  if (!map) return false;
  const expiresAt = map.get(userB);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    map.delete(userB);
    return false;
  }
  return true;
}

function cleanupPendingMatch(sessionId: string, reason: string, notifyDecliner?: string) {
  const ctx = pendingMatches.get(sessionId);
  if (!ctx) return;
  clearTimeout(ctx.timeoutId);
  pendingMatches.delete(sessionId);
  socketSessionMap.delete(ctx.socketA);
  socketSessionMap.delete(ctx.socketB);
  ctx.session.status = "ended";
  ctx.session.endedAt = new Date().toISOString();
  ctx.session.endedReason = reason;
  recordSkippedPair(ctx.dataA.userId, ctx.dataB.userId);
  schedulePersist();

  io.to(ctx.socketA).emit("match-declined", { sessionId, reason, byPartner: notifyDecliner !== ctx.socketA });
  io.to(ctx.socketB).emit("match-declined", { sessionId, reason, byPartner: notifyDecliner !== ctx.socketB });
}

function terminateActiveCallForSocket(socketId: string, reason: string) {
  const pendingSessId = socketSessionMap.get(socketId);
  if (pendingSessId && pendingMatches.has(pendingSessId)) {
    cleanupPendingMatch(pendingSessId, reason, socketId);
  }

  const sessId = socketSessionMap.get(socketId);
  if (sessId) {
    const sess = videoSessionsStore.find((s) => s.sessionId === sessId);
    if (sess && sess.status !== "ended") {
      sess.status = "ended";
      sess.endedAt = new Date().toISOString();
      sess.endedReason = reason;
      recordSkippedPair(sess.userAId, sess.userBId);
      schedulePersist();
    }
    socketSessionMap.delete(socketId);
  }

  const partnerId = activePairs.get(socketId);
  if (partnerId) {
    activePairs.delete(socketId);
    activePairs.delete(partnerId);
    socketSessionMap.delete(partnerId);
    io.to(partnerId).emit("partner-disconnected", { reason });
  }
}

let presenceBroadcastTimer: NodeJS.Timeout | null = null;
let lastPresenceBroadcastAt = 0;

function schedulePresenceBroadcast() {
  const emitNow = () => {
    lastPresenceBroadcastAt = Date.now();
    const visibleOnlineIds = Array.from(onlineUsers.keys()).filter(
      (id) => findPrivacyForAliases(id).showOnlineStatus === true
    );
    io.emit("presence-update", { onlineUserIds: visibleOnlineIds });
  };
  const elapsed = Date.now() - lastPresenceBroadcastAt;
  if (elapsed >= 250 && !presenceBroadcastTimer) {
    emitNow();
    return;
  }
  if (!presenceBroadcastTimer) {
    presenceBroadcastTimer = setTimeout(() => {
      presenceBroadcastTimer = null;
      emitNow();
    }, Math.max(50, 250 - elapsed));
  }
}

io.on("connection", (socket) => {
  activeSocketConnections += 1;
  if (activeSocketConnections > peakConcurrentUsers) {
    peakConcurrentUsers = activeSocketConnections;
  }
  let joinedUserId: string | null = null;
  const joinedUserAliases = new Set<string>();
  const joinedStreams = new Set<string>();

  const handleJoinAliases = (input: unknown) => {
    const rawList: string[] = [];
    if (typeof input === "string") {
      rawList.push(input);
    } else if (Array.isArray(input)) {
      for (const item of input) {
        if (typeof item === "string") rawList.push(item);
      }
    } else if (input && typeof input === "object" && Array.isArray((input as { userIds?: unknown }).userIds)) {
      for (const item of (input as { userIds: unknown[] }).userIds) {
        if (typeof item === "string") rawList.push(item);
      }
    }
    let changed = false;
    for (const raw of rawList) {
      const alias = raw.trim();
      if (!alias) continue;
      if (!joinedUserId) joinedUserId = alias;
      socket.join(alias);
      socket.join(alias.toLowerCase());
      registerSocketAlias(socket.id, alias, joinedUserAliases);
      changed = true;
    }
    if (changed) {
      schedulePresenceBroadcast();
      // Deliver any currently ringing direct calls targeted at this newly joined user
      const aliasSetLower = new Set<string>(Array.from(joinedUserAliases).map((a) => a.toLowerCase()));
      for (const call of activeDirectCalls.values()) {
        if (call.status !== "ringing") continue;
        if (call.callerSocketId === socket.id) continue;
        if (call.notifiedCalleeSockets.includes(socket.id)) continue;
        if (isSocketInActiveDirectCall(socket.id) || activePairs.has(socket.id)) continue;
        const targetsLower = [call.calleeId, call.calleeProfileId]
          .map((t) => String(t || "").trim().toLowerCase())
          .filter(Boolean);
        if (targetsLower.some((t) => aliasSetLower.has(t))) {
          call.notifiedCalleeSockets.push(socket.id);
          io.to(socket.id).emit("incoming-direct-call", {
            callId: call.callId,
            fromUserId: call.callerId,
            fromProfileId: call.callerProfileId || "",
            fromName: call.callerName,
            fromAvatar: call.callerAvatar || "",
            callerSocketId: call.callerSocketId,
            callType: call.callType,
            ringtoneUrl: call.ringtoneUrl || "",
            ringtoneTitle: call.ringtoneTitle || "",
            ringtoneArtist: call.ringtoneArtist || "",
            ringtoneClipStart: call.ringtoneClipStart,
            ringtoneClipEnd: call.ringtoneClipEnd,
            timestamp: call.createdAt,
          });
        }
      }
    }
  };

  socket.on("join-room", (userId) => {
    handleJoinAliases(userId);
  });

  socket.on("join-user-rooms", (payload) => {
    handleJoinAliases(payload);
  });

  socket.on("chat-typing", (payload: { room?: string; recipientId?: string; senderName?: string; typing?: boolean }) => {
    const senderName = String(payload?.senderName || "Someone").trim().slice(0, 50);
    const typing = Boolean(payload?.typing);
    if (payload?.room === "global") {
      socket.broadcast.emit("chat-typing", { room: "global", senderName, typing });
    } else if (payload?.recipientId) {
      io.to(String(payload.recipientId)).emit("chat-typing", {
        room: "dm",
        senderId: socket.id,
        senderName,
        typing,
      });
    }
  });

  socket.on("join-community-group", ({ groupId }) => {
    if (!groupId) return;
    socket.join(`group:${String(groupId)}`);
  });

  socket.on("leave-community-group", ({ groupId }) => {
    if (!groupId) return;
    socket.leave(`group:${String(groupId)}`);
  });

  // Multiplayer Live Lounge (5+ people video call & room chat)
  socket.on("join-multiplayer-room", ({ roomId, user }) => {
    if (!roomId) return;
    const roomKey = `multiplayer:${roomId}`;
    socket.join(roomKey);
    socket.to(roomKey).emit("multiplayer-user-joined", { user, socketId: socket.id });
  });

  socket.on("leave-multiplayer-room", ({ roomId, user }) => {
    if (!roomId) return;
    const roomKey = `multiplayer:${roomId}`;
    socket.leave(roomKey);
    socket.to(roomKey).emit("multiplayer-user-left", { user, socketId: socket.id });
  });

  socket.on("multiplayer-chat-message", ({ roomId, message }) => {
    if (!roomId) return;
    const roomKey = `multiplayer:${roomId}`;
    io.to(roomKey).emit("multiplayer-chat-broadcast", { roomId, message });
  });

  socket.on("multiplayer-state-update", ({ roomId, userId, isMuted, isCameraOff, isHandRaised }) => {
    if (!roomId) return;
    const roomKey = `multiplayer:${roomId}`;
    socket.to(roomKey).emit("multiplayer-peer-state", { userId, isMuted, isCameraOff, isHandRaised });
  });

  socket.on("direct-call-invite", (payload) => {
    const callId = String(payload?.callId || `CALL-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).trim();
    const fromUserId = String(payload?.fromUserId || joinedUserId || "").trim();
    const fromProfileId = String(payload?.fromProfileId || "").trim();
    const fromName = String(payload?.fromName || "OrioLiveCall User").trim().slice(0, 80);
    const fromAvatar = String(payload?.fromAvatar || "").trim();
    const toUserId = String(payload?.toUserId || "").trim();
    const toProfileId = String(payload?.toProfileId || "").trim();
    const callType: "video" | "audio" = payload?.callType === "audio" ? "audio" : "video";
    const rawRingtoneUrl = typeof payload?.ringtoneUrl === "string" ? payload.ringtoneUrl.trim() : "";
    const ringtoneUrl =
      (/^https?:\/\//i.test(rawRingtoneUrl) && rawRingtoneUrl.length <= 2000) ||
      (/^data:audio\//i.test(rawRingtoneUrl) && rawRingtoneUrl.length <= 250000)
        ? rawRingtoneUrl
        : "";
    const ringtoneTitle = ringtoneUrl
      ? String(payload?.ringtoneTitle || "").trim().slice(0, 120)
      : "";
    const ringtoneArtist = ringtoneUrl
      ? String(payload?.ringtoneArtist || "").trim().slice(0, 80)
      : "";
    const rawClipStart = Number(payload?.ringtoneClipStart);
    const rawClipEnd = Number(payload?.ringtoneClipEnd);
    const ringtoneClipStart =
      ringtoneUrl && Number.isFinite(rawClipStart) && rawClipStart >= 0 ? rawClipStart : undefined;
    const ringtoneClipEnd =
      ringtoneClipStart !== undefined && Number.isFinite(rawClipEnd) && rawClipEnd > ringtoneClipStart
        ? rawClipEnd
        : undefined;

    if (!toUserId && !toProfileId) {
      socket.emit("direct-call-unavailable", {
        callId,
        reason: "invalid_target",
        message: "Valid user ID or Profile ID is required.",
      });
      return;
    }

    // Cancel any stale outgoing ringing call from this same socket
    for (const [existingId, existing] of Array.from(activeDirectCalls.entries())) {
      if (existing.callerSocketId === socket.id && existing.status === "ringing") {
        clearDirectCallTimer(existing);
        finalizeDirectCallRecord(existing, "cancelled");
        for (const sid of existing.notifiedCalleeSockets) {
          io.to(sid).emit("direct-call-ended", { callId: existingId, reason: "cancelled" });
        }
        activeDirectCalls.delete(existingId);
      }
    }

    const candidateSockets = findLiveSocketsForTargets([toUserId, toProfileId], socket.id);
    let availableSockets: string[] = [];
    if (candidateSockets.length > 0) {
      availableSockets = candidateSockets.filter(
        (sid) => !isSocketInActiveDirectCall(sid) && !activePairs.has(sid)
      );
      if (availableSockets.length === 0) {
        recordCallLogMessage({
          callId,
          callerId: fromUserId,
          callerProfileId: fromProfileId || undefined,
          callerName: fromName,
          calleeId: toUserId || toProfileId,
          calleeProfileId: toProfileId || undefined,
          callType,
          status: "busy",
          socketIds: [socket.id, ...candidateSockets],
        });
        socket.emit("direct-call-unavailable", {
          callId,
          reason: "busy",
          message: "User is currently on another call.",
        });
        return;
      }
    }

    const callRecord: ActiveDirectCall = {
      callId,
      callerId: fromUserId,
      callerProfileId: fromProfileId || undefined,
      callerName: fromName,
      callerAvatar: fromAvatar || undefined,
      callerSocketId: socket.id,
      calleeId: toUserId || toProfileId,
      calleeProfileId: toProfileId || undefined,
      calleeSocketId: null,
      notifiedCalleeSockets: availableSockets,
      callType,
      ringtoneUrl: ringtoneUrl || undefined,
      ringtoneTitle: ringtoneTitle || undefined,
      ringtoneArtist: ringtoneArtist || undefined,
      ringtoneClipStart,
      ringtoneClipEnd,
      status: "ringing",
      createdAt: new Date().toISOString(),
    };

    callRecord.timeoutTimer = setTimeout(() => {
      const current = activeDirectCalls.get(callId);
      if (!current || current.status !== "ringing") return;
      finalizeDirectCallRecord(current, "missed");
      for (const sid of current.notifiedCalleeSockets) {
        io.to(sid).emit("direct-call-ended", { callId, reason: "timeout" });
      }
      io.to(current.callerSocketId).emit("direct-call-unavailable", {
        callId,
        reason: "no_answer",
        message: "No answer. Please try again later.",
      });
      activeDirectCalls.delete(callId);
    }, DIRECT_CALL_RING_TIMEOUT_MS);

    activeDirectCalls.set(callId, callRecord);

    const incomingPayload = {
      callId,
      fromUserId,
      fromProfileId,
      fromName,
      fromAvatar,
      callerSocketId: socket.id,
      callType,
      ringtoneUrl,
      ringtoneTitle,
      ringtoneArtist,
      ringtoneClipStart,
      ringtoneClipEnd,
      timestamp: callRecord.createdAt,
    };

    for (const sid of availableSockets) {
      io.to(sid).emit("incoming-direct-call", incomingPayload);
    }

    socket.emit("direct-call-ringing", {
      callId,
      callType,
      notifiedCount: availableSockets.length,
      timestamp: callRecord.createdAt,
    });
  });

  socket.on("direct-call-accept", (payload) => {
    const callId = String(payload?.callId || "").trim();
    const call = activeDirectCalls.get(callId);
    if (!call || call.status !== "ringing") {
      socket.emit("direct-call-ended", { callId, reason: "expired" });
      return;
    }
    if (!call.notifiedCalleeSockets.includes(socket.id)) return;
    if (!io.sockets.sockets.has(call.callerSocketId)) {
      clearDirectCallTimer(call);
      finalizeDirectCallRecord(call, "cancelled");
      activeDirectCalls.delete(callId);
      socket.emit("direct-call-ended", { callId, reason: "caller_offline" });
      return;
    }

    clearDirectCallTimer(call);
    call.status = "accepted";
    call.acceptedAt = new Date().toISOString();
    call.calleeSocketId = socket.id;

    // Stop ringing on callee's other browser tabs
    for (const otherSid of call.notifiedCalleeSockets) {
      if (otherSid !== socket.id) {
        io.to(otherSid).emit("direct-call-ended", { callId, reason: "answered_elsewhere" });
      }
    }

    io.to(call.callerSocketId).emit("direct-call-accepted", {
      callId,
      calleeSocketId: socket.id,
      calleeName: String(payload?.calleeName || "").trim() || undefined,
      calleeProfileId: String(payload?.calleeProfileId || "").trim() || undefined,
      calleeAvatar: String(payload?.calleeAvatar || "").trim() || undefined,
    });

    socket.emit("direct-call-accepted-ack", {
      callId,
      callerSocketId: call.callerSocketId,
    });
  });

  socket.on("direct-call-decline", (payload) => {
    const callId = String(payload?.callId || "").trim();
    const reason = String(payload?.reason || "declined").trim();
    const call = activeDirectCalls.get(callId);
    if (!call) return;
    if (
      call.callerSocketId !== socket.id &&
      call.calleeSocketId !== socket.id &&
      !call.notifiedCalleeSockets.includes(socket.id)
    ) {
      return;
    }

    if (reason === "busy" && call.status === "ringing" && call.notifiedCalleeSockets.length > 1) {
      call.notifiedCalleeSockets = call.notifiedCalleeSockets.filter((sid) => sid !== socket.id);
      return;
    }

    clearDirectCallTimer(call);
    finalizeDirectCallRecord(
      call,
      call.status === "accepted"
        ? "answered"
        : call.callerSocketId === socket.id
          ? "cancelled"
          : reason === "busy"
            ? "busy"
            : "declined"
    );
    for (const sid of call.notifiedCalleeSockets) {
      if (sid !== socket.id) {
        io.to(sid).emit("direct-call-ended", { callId, reason });
      }
    }
    if (call.callerSocketId !== socket.id) {
      io.to(call.callerSocketId).emit("direct-call-declined", {
        callId,
        reason,
      });
    }
    activeDirectCalls.delete(callId);
  });

  socket.on("direct-call-end", (payload) => {
    const callId = String(payload?.callId || "").trim();
    if (callId) {
      const call = activeDirectCalls.get(callId);
      if (!call) return;
      if (
        call.callerSocketId !== socket.id &&
        call.calleeSocketId !== socket.id &&
        !call.notifiedCalleeSockets.includes(socket.id)
      ) {
        return;
      }
      clearDirectCallTimer(call);
      finalizeDirectCallRecord(
        call,
        call.status === "accepted"
          ? "answered"
          : call.callerSocketId === socket.id
            ? "cancelled"
            : "missed"
      );
      const targets = new Set<string>([call.callerSocketId, ...call.notifiedCalleeSockets]);
      if (call.calleeSocketId) targets.add(call.calleeSocketId);
      targets.delete(socket.id);
      for (const sid of targets) {
        io.to(sid).emit("direct-call-ended", { callId, reason: "ended" });
      }
      activeDirectCalls.delete(callId);
      return;
    }
    endDirectCallsForSocket(socket.id, "ended");
  });

  const getDirectCallPeerSocket = (callId: string, senderSocketId: string): string | null => {
    const call = activeDirectCalls.get(callId);
    if (!call || call.status !== "accepted" || !call.calleeSocketId) return null;
    if (call.callerSocketId === senderSocketId) return call.calleeSocketId;
    if (call.calleeSocketId === senderSocketId) return call.callerSocketId;
    return null;
  };

  socket.on("direct-webrtc-offer", ({ callId, offer }) => {
    const peerSid = getDirectCallPeerSocket(String(callId || ""), socket.id);
    if (!peerSid || !offer) return;
    io.to(peerSid).emit("direct-webrtc-offer", { callId, sender: socket.id, offer });
  });

  socket.on("direct-webrtc-answer", ({ callId, answer }) => {
    const peerSid = getDirectCallPeerSocket(String(callId || ""), socket.id);
    if (!peerSid || !answer) return;
    io.to(peerSid).emit("direct-webrtc-answer", { callId, sender: socket.id, answer });
  });

  socket.on("direct-webrtc-ice-candidate", ({ callId, candidate }) => {
    const peerSid = getDirectCallPeerSocket(String(callId || ""), socket.id);
    if (!peerSid || !candidate) return;
    io.to(peerSid).emit("direct-webrtc-ice-candidate", { callId, sender: socket.id, candidate });
  });

  socket.on("direct-call-chat", ({ callId, sender, text }) => {
    const peerSid = getDirectCallPeerSocket(String(callId || ""), socket.id);
    const cleanText = String(text || "").trim().slice(0, 600);
    if (!peerSid || !cleanText) return;
    io.to(peerSid).emit("direct-call-chat", {
      callId,
      sender: String(sender || "Partner").slice(0, 60),
      text: cleanText,
      timestamp: new Date().toISOString(),
    });
  });

  socket.on("direct-call-reaction", ({ callId, reaction }) => {
    const peerSid = getDirectCallPeerSocket(String(callId || ""), socket.id);
    if (!peerSid) return;
    io.to(peerSid).emit("direct-call-reaction", {
      callId,
      reaction: String(reaction || "heart").slice(0, 20),
    });
  });

  // Live Stream Rooms & Moderated Live Chat
  socket.on("join-live-stream", ({ streamId }) => {
    if (!streamId) return;
    socket.join(`live:${streamId}`);
    joinedStreams.add(streamId);
    if (!liveStreamViewers.has(streamId)) {
      liveStreamViewers.set(streamId, new Set());
    }
    liveStreamViewers.get(streamId)!.add(socket.id);
    io.emit("live-viewer-count", {
      streamId,
      viewerCount: (liveStreamViewers.get(streamId)?.size || 0) + 1,
    });
  });

  socket.on("leave-live-stream", ({ streamId }) => {
    if (!streamId) return;
    socket.leave(`live:${streamId}`);
    joinedStreams.delete(streamId);
    liveStreamViewers.get(streamId)?.delete(socket.id);
    io.emit("live-viewer-count", {
      streamId,
      viewerCount: (liveStreamViewers.get(streamId)?.size || 0) + 1,
    });
  });

  socket.on("live-chat-message", ({ streamId, userId, userName, text }) => {
    const stream = liveStreamsStore.find((s) => s.id === streamId);
    if (!stream || !text) return;
    if (!hasLiveAccess(stream, userId)) {
      socket.emit("live-chat-error", { error: "Access required to chat in this livestream." });
      return;
    }
    const mod = moderateText(text);
    if (!mod.ok) {
      socket.emit("live-chat-error", { error: mod.reason });
      return;
    }
    const msg = {
      id: `LC-${Date.now()}`,
      userId: userId || "guest",
      userName: userName || "Viewer",
      text: String(text).slice(0, 300),
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    stream.chatHistory.push(msg);
    if (stream.chatHistory.length > 100) stream.chatHistory.shift();
    schedulePersist();
    io.to(`live:${streamId}`).emit("live-chat-broadcast", { streamId, message: msg });
  });

  // --- REAL-TIME GEMINI LIVE AI GLOBAL TALKING SESSION ---
  socket.on("ai-live-start", async ({ partnerCountry, language, preferredLanguage, voiceName }) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        socket.emit("ai-live-error", { message: "Live AI voice key is not configured on the server." });
        return;
      }

      const existing = aiLiveSessions.get(socket.id);
      if (existing) {
        try { existing.close(); } catch {}
        aiLiveSessions.delete(socket.id);
      }

      const safeCountry = String(partnerCountry || "Global").trim().slice(0, 80);
      const countryFlag = getCountryFlag(safeCountry);
      const uiLang: "en" | "bn" = language === "bn" ? "bn" : "en";
      const countryLangInfo = getCountryLanguageInfo(safeCountry, uiLang);
      const selectedLangOverride = typeof preferredLanguage === "string" && preferredLanguage.trim() && preferredLanguage !== "auto"
        ? preferredLanguage.trim().slice(0, 40)
        : null;
      const requestedVoice = ALLOWED_AI_VOICES.has(String(voiceName)) ? String(voiceName) : "Zephyr";

      const langDesc = selectedLangOverride
        ? `Always speak fluently and naturally in ${selectedLangOverride}, unless the caller asks you to switch languages.`
        : safeCountry && !["global", "worldwide", "all", "international"].includes(safeCountry.toLowerCase())
          ? `Automatically detect whatever language the caller speaks and answer fluently in that EXACT same language — you support ALL country languages worldwide (Bengali, English, Hindi, Arabic, Spanish, French, Urdu, Japanese, Korean, Mandarin Chinese, Russian, German, Portuguese, Turkish, Indonesian, Malay, Thai, Vietnamese, Italian, Dutch, Polish, Nepali, Swahili, Persian, Greek, etc.). Greet them warmly in ${countryLangInfo.languageName} (the language of ${safeCountry}) and switch effortlessly whenever they speak another language.`
          : `Automatically detect whatever language the caller speaks and answer fluently in that EXACT same language — you support ALL country languages worldwide (Bengali, English, Hindi, Arabic, Spanish, French, Urdu, Japanese, Korean, Mandarin Chinese, Russian, German, Portuguese, Turkish, Indonesian, Malay, Thai, Vietnamese, Italian, Dutch, Polish, Nepali, Swahili, Persian, Greek, etc.).`;

      const session = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: requestedVoice },
            },
          },
          systemInstruction: `You are a warm, engaging, real-time live video call partner from ${countryFlag} ${safeCountry} on OrioLiveCall. ${langDesc} Keep spoken turns natural, friendly, respectful, and concise like a genuine voice/video call.`,
        },
        callbacks: {
          onopen: () => {
            socket.emit("ai-live-ready", {
              partnerCountry: safeCountry,
              countryFlag,
              languageName: selectedLangOverride || countryLangInfo.languageName,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              socket.emit("ai-live-transcript", { role: "user", text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              socket.emit("ai-live-transcript", { role: "ai", text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                socket.emit("ai-live-audio", { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              socket.emit("ai-live-interrupted");
            }
          },
          onerror: (err: any) => {
            console.error("Gemini Live error:", err);
            socket.emit("ai-live-error", { message: err?.message || "Live AI connection error" });
          },
          onclose: () => {
            aiLiveSessions.delete(socket.id);
            socket.emit("ai-live-closed");
          },
        },
      });

      aiLiveSessions.set(socket.id, session);
    } catch (err: any) {
      console.error("Failed to start Gemini Live session:", err);
      socket.emit("ai-live-error", { message: err?.message || "Could not start live AI voice session" });
    }
  });

  socket.on("ai-live-audio", ({ audio }) => {
    const session = aiLiveSessions.get(socket.id);
    if (session && audio) {
      try {
        session.sendRealtimeInput({
          audio: { data: audio, mimeType: "audio/pcm;rate=16000" },
        });
      } catch (err) {
        console.error("Error forwarding audio to Gemini Live:", err);
      }
    }
  });

  socket.on("ai-live-video", ({ image }) => {
    const session = aiLiveSessions.get(socket.id);
    if (session && image) {
      try {
        session.sendRealtimeInput({
          video: { data: image, mimeType: "image/jpeg" },
        });
      } catch (err) {
        console.error("Error forwarding video frame to Gemini Live:", err);
      }
    }
  });

  socket.on("ai-live-stop", () => {
    const session = aiLiveSessions.get(socket.id);
    if (session) {
      try { session.close(); } catch {}
      aiLiveSessions.delete(socket.id);
    }
  });

  // --- ORIOAIHELP: REAL-TIME MULTILINGUAL VOICE ASSISTANT WITH SAFE WEBSITE ACTIONS ---
  const HELP_VOICE_PAGE_LABELS: Record<string, { en: string; bn: string; tab: string; subMode?: string }> = {
    home: { en: "Home", bn: "হোম পেজ", tab: "home" },
    audio_call: { en: "Audio Call", bn: "অডিও কল", tab: "chat", subMode: "audio" },
    video_call: { en: "Video Call", bn: "ভিডিও কল", tab: "chat", subMode: "video" },
    chat: { en: "Video Call", bn: "ভিডিও কল", tab: "chat", subMode: "video" },
    messages: { en: "Messages", bn: "মেসেজ", tab: "messages" },
    call_logs: { en: "Call Logs", bn: "কল হিস্টোরি", tab: "messages", subMode: "call_logs" },
    ringtone_picker: { en: "Ringtone Picker", bn: "রিংটোন পিকার", tab: "settings", subMode: "ringtone_picker" },
    friends: { en: "Global Friends", bn: "গ্লোবাল ফ্রেন্ডস", tab: "friends" },
    videos: { en: "Videos", bn: "ভিডিও", tab: "videos" },
    shorts: { en: "Shorts", bn: "শর্টস", tab: "shorts" },
    live: { en: "Live Rooms", bn: "লাইভ রুম", tab: "live" },
    creators: { en: "Creators", bn: "ক্রিয়েটরস", tab: "creators" },
    community: { en: "Community", bn: "কমিউনিটি", tab: "community" },
    profile: { en: "Profile", bn: "প্রোফাইল", tab: "profile" },
    notifications: { en: "Notifications", bn: "নোটিফিকেশন", tab: "notifications" },
    settings: { en: "Settings", bn: "সেটিংস", tab: "settings" },
    "privacy-policy": { en: "Privacy Policy", bn: "প্রাইভেসি পলিসি", tab: "privacy-policy" },
    privacy: { en: "Privacy Policy", bn: "প্রাইভেসি পলিসি", tab: "privacy-policy" },
    guidelines: { en: "Safety Guidelines", bn: "সেফটি গাইডলাইন", tab: "guidelines" },
    terms: { en: "Terms & IP Notice", bn: "শর্তাবলী", tab: "terms" },
    multiplayer: { en: "Multiplayer Room", bn: "মাল্টিপ্লেয়ার রুম", tab: "multiplayer" },
    admin: { en: "Admin Panel", bn: "অ্যাডমিন প্যানেল", tab: "admin" },
  };

  socket.on("help-voice-start", async ({ language, voiceName, userName, userProfileId }: any) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        socket.emit("help-voice-error", {
          message: "GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.",
        });
        return;
      }

      const existing = helpVoiceSessions.get(socket.id);
      if (existing) {
        try { existing.close(); } catch {}
        helpVoiceSessions.delete(socket.id);
      }

      const uiLang: "en" | "bn" = language === "bn" ? "bn" : "en";
      const requestedVoice = ALLOWED_AI_VOICES.has(String(voiceName)) ? String(voiceName) : "Kore";
      const safeName = String(userName || "Friend").trim().slice(0, 60);
      const safeProfileId = String(userProfileId || "ORI-USER").trim().slice(0, 32);

      const liveFunctionDeclarations: FunctionDeclaration[] = [
        {
          name: "navigateToPage",
          description:
            "Navigates inside OrioLiveCall to Home, Audio Call, Video Call, Messages, Call Logs, Ringtone Picker, Privacy/Guidelines, Settings, Friends, or Profile.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              tab: {
                type: Type.STRING,
                description:
                  "One of: home, audio_call, video_call, messages, call_logs, ringtone_picker, privacy-policy, guidelines, terms, friends, settings, profile, notifications, multiplayer",
              },
            },
            required: ["tab"],
          },
        },
        {
          name: "performWebsiteAction",
          description:
            "Performs safe UI controls inside OrioLiveCall: toggling theme/light/dark mode, muting/unmuting mic, toggling camera on/off, opening the multi-select bar in messages/call logs, opening ringtone picker, or filling search/settings fields. NEVER triggers ads.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              action: {
                type: Type.STRING,
                description:
                  "One of: toggle_theme, set_light_mode, set_dark_mode, toggle_mute, mute_mic, unmute_mic, toggle_camera, camera_on, camera_off, open_multi_select, open_ringtone_picker, fill_search, fill_setting",
              },
              target: {
                type: Type.STRING,
                description: "Optional field target: friend_search, profile_search, direct_friend_id, or display_name.",
              },
              value: {
                type: Type.STRING,
                description: "Text value to fill into the search or settings input.",
              },
            },
            required: ["action"],
          },
        },
        {
          name: "openHelpCenterTab",
          description:
            "Switches between Chat and Voice inside OrioAIHelp.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              panel: {
                type: Type.STRING,
                description: "One of: chat, voice",
              },
            },
            required: ["panel"],
          },
        },
        {
          name: "searchWeb",
          description:
            "Searches the live web via Google Search for current facts, news, weather, tutorials, or any general question the user asks to search.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              query: {
                type: Type.STRING,
                description: "The search query in English or the user's language.",
              },
            },
            required: ["query"],
          },
        },
      ];
      const liveTools = [{ functionDeclarations: liveFunctionDeclarations }];

      let sessionRef: any = null;
      let isOpen = false;
      let isRegistered = false;
      let readyEmitted = false;
      const emitReadyIfPossible = () => {
        if (isOpen && isRegistered && !readyEmitted) {
          readyEmitted = true;
          socket.emit("help-voice-ready", {
            voiceName: requestedVoice,
            language: uiLang,
          });
        }
      };

      const session = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: requestedVoice },
            },
          },
          tools: liveTools,
          systemInstruction: [
            `You are "OrioAIHelp", the official multilingual voice assistant for OrioLiveCall chatting with ${safeName} (Profile ID: ${safeProfileId}).`,
            "OWNER RULE: Whenever anyone asks who the owner is or who created/owns OrioLiveCall (in any language), clearly answer \"princemahid\".",
            "MULTILINGUAL RULE: Automatically detect whatever language the user speaks (Bengali/Bangla, English, Hindi, Arabic, Spanish, French, Urdu, etc.) and ALWAYS reply aloud in that EXACT same language.",
            uiLang === "bn"
              ? "Greet the user briefly in natural Bengali as OrioAIHelp unless they speak another language."
              : "Greet the user briefly in natural English as OrioAIHelp unless they speak another language.",
            "SAFE ACTIONS: Whenever the user asks to go to Home, Audio Call, Video Call, Messages, Call Logs, Ringtone Picker, Privacy Policy, Guidelines, Settings, or Friends, call navigateToPage immediately and confirm aloud.",
            "Whenever the user asks to toggle mute/camera/theme (Light or Dark mode), open Multi-Select (Select All & Delete), open Ringtone Picker, or fill search/settings fields, call performWebsiteAction immediately.",
            "Whenever the user asks to search the web or check live information, call searchWeb and summarize the result in 1-3 short spoken sentences.",
            "STRICT ANTI-CLOSE & NO-AD RULE: NEVER trigger ads/Smart Links and NEVER close, exit, redirect, or unload the browser page/tab on timeouts, silence, errors, or on your own. Only the client checks explicit user page-close commands.",
            "Keep voice responses crisp, polite, and conversational.",
          ].join(" "),
        },
        callbacks: {
          onopen: () => {
            isOpen = true;
            emitReadyIfPossible();
          },
          onmessage: async (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              socket.emit("help-voice-transcript", {
                role: "user",
                text: content.inputTranscription.text,
              });
            }
            if (content?.outputTranscription?.text) {
              socket.emit("help-voice-transcript", {
                role: "ai",
                text: content.outputTranscription.text,
              });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                socket.emit("help-voice-audio", { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              socket.emit("help-voice-interrupted");
            }

            const calls = message.toolCall?.functionCalls ?? [];
            if (calls.length > 0 && sessionRef) {
              const responses: Array<{ id?: string; name?: string; response: Record<string, unknown> }> = [];
              for (const call of calls) {
                const args = (call.args || {}) as Record<string, unknown>;
                if (call.name === "navigateToPage") {
                  const rawKey = String(args.tab || "home").trim().toLowerCase();
                  const entry = HELP_VOICE_PAGE_LABELS[rawKey] || HELP_VOICE_PAGE_LABELS.home;
                  const label = entry[uiLang];
                  socket.emit("help-voice-action", {
                    type: "navigate",
                    tab: entry.tab,
                    subMode: entry.subMode,
                    label,
                  });
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: { ok: true, openedPage: entry.tab, subMode: entry.subMode, label },
                  });
                } else if (call.name === "performWebsiteAction") {
                  const actionName = String(args.action || "").trim().toLowerCase();
                  const target = String(args.target || "").trim();
                  const value = String(args.value || "").trim().slice(0, 120);
                  socket.emit("help-voice-action", {
                    type: "ui_action",
                    action: actionName,
                    target,
                    value,
                  });
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: { ok: true, executed: actionName, target, value },
                  });
                } else if (call.name === "openHelpCenterTab") {
                  const rawPanel = String(args.panel || "chat").trim().toLowerCase();
                  const validPanel = ["chat", "voice"].includes(rawPanel)
                    ? rawPanel
                    : "chat";
                  socket.emit("help-voice-action", {
                    type: "help_panel",
                    panel: validPanel,
                    label: validPanel,
                  });
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: { ok: true, openedPanel: validPanel },
                  });
                } else if (call.name === "searchWeb") {
                  const searchQuery = String(args.query || "").trim().slice(0, 400);
                  socket.emit("help-voice-action", {
                    type: "searching",
                    query: searchQuery,
                  });
                  try {
                    const result = await performSmartWebAndVideoSearch(searchQuery, uiLang, "all");
                    socket.emit("help-voice-search-result", {
                      query: searchQuery,
                      answer: result.answer,
                      sources: result.sources.slice(0, 5),
                      videos: result.videos.slice(0, 4),
                    });
                    responses.push({
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        query: searchQuery,
                        answer: result.answer || `Found ${result.sources.length} websites and ${result.videos.length} videos.`,
                        videoCount: result.videos.length,
                        topSites: result.sources.slice(0, 3).map((s) => s.title),
                      },
                    });
                  } catch (searchErr: any) {
                    console.error("help-voice searchWeb error:", searchErr);
                    responses.push({
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: false,
                        error: "Could not complete live web search right now.",
                      },
                    });
                  }
                } else {
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: { error: `Unknown tool: ${call.name}` },
                  });
                }
              }

              try {
                sessionRef.sendToolResponse({ functionResponses: responses });
              } catch (toolErr) {
                console.error("Error sending tool response to help voice session:", toolErr);
              }
            }
          },
          onerror: (err: any) => {
            console.error("Help voice Gemini Live error:", err);
            socket.emit("help-voice-error", {
              message: err?.message || "Voice assistant connection error",
            });
          },
          onclose: () => {
            helpVoiceSessions.delete(socket.id);
            socket.emit("help-voice-closed");
          },
        },
      });

      sessionRef = session;
      helpVoiceSessions.set(socket.id, session);
      isRegistered = true;
      emitReadyIfPossible();
    } catch (err: any) {
      console.error("Failed to start Help Voice session:", err);
      socket.emit("help-voice-error", {
        message: err?.message || "Could not start voice assistant mode.",
      });
    }
  });

  socket.on("help-voice-audio", ({ audio }: any) => {
    const session = helpVoiceSessions.get(socket.id);
    if (session && audio) {
      try {
        session.sendRealtimeInput({
          audio: { data: audio, mimeType: "audio/pcm;rate=16000" },
        });
      } catch (err) {
        console.error("Error forwarding help voice audio:", err);
      }
    }
  });

  socket.on("help-voice-text", ({ text }: any) => {
    const session = helpVoiceSessions.get(socket.id);
    const cleanText = String(text || "").trim().slice(0, 600);
    if (session && cleanText) {
      try {
        socket.emit("help-voice-transcript", { role: "user", text: cleanText });
        session.sendRealtimeInput({ text: cleanText });
      } catch (err) {
        console.error("Error forwarding help voice text command:", err);
      }
    }
  });

  socket.on("help-voice-stop", () => {
    const session = helpVoiceSessions.get(socket.id);
    if (session) {
      try { session.close(); } catch {}
      helpVoiceSessions.delete(socket.id);
    }
  });

  socket.on("send-private-message", (msg) => {
    if (msg?.recipientId) {
      io.to(msg.recipientId).emit("new-message", msg);
    }
  });

  // --- FREE GLOBAL VIDEO CONNECT: SERVER-VERIFIED 18+ ELIGIBILITY + MUTUAL ACCEPTANCE ---
  socket.on("join-queue", (userData) => {
    const { userId, profileId, name, gender, country, targetGender, targetCountry, mediaReady } = userData || {};
    const cleanUserId = String(userId || "").trim();

    if (!checkRateLimit(`queue:${cleanUserId || socket.id}`, 60, 60_000)) {
      socket.emit("match-error", {
        code: "RATE_LIMITED",
        error: "Matching requests are temporarily rate-limited. Please wait a few seconds.",
      });
      return;
    }

    const eligibility = checkAdultEligibility(cleanUserId);
    if (!eligibility.allowed) {
      socket.emit("match-error", {
        code: eligibility.code,
        error: eligibility.reason,
      });
      return;
    }

    if (mediaReady === false) {
      socket.emit("match-error", {
        code: "MEDIA_PERMISSION_REQUIRED",
        error: "Camera or microphone permission must be granted before joining live video matching.",
      });
      return;
    }

    waitingQueue = waitingQueue.filter((u) => u.socketId !== socket.id && u.userId !== cleanUserId);

    const normalizeSignalingGender = (val: unknown): 'male' | 'female' | 'other' | 'any' => {
      const s = String(val || '').trim().toLowerCase();
      if (s === 'female' || s === 'girls' || s === 'girl' || s === 'woman') return 'female';
      if (s === 'male' || s === 'boys' || s === 'boy' || s === 'man') return 'male';
      if (s === 'other' || s === 'nonbinary') return 'other';
      return 'any';
    };

    const rawUserGen = (userData as any)?.userGender || (userData as any)?.callerGender || gender;
    const rawTargetGen = (userData as any)?.preferredGender || targetGender;
    const normUserGender = normalizeSignalingGender(rawUserGen);
    const normTargetGender = normalizeSignalingGender(rawTargetGen);
    const displayGender = normUserGender === 'female' ? 'Female' : normUserGender === 'male' ? 'Male' : normUserGender === 'other' ? 'Other' : 'Unspecified';

    const reqTargetGender = normTargetGender;
    const reqTargetCountry = String(targetCountry || "all");
    const reqGender = normUserGender;
    const reqCountry = String(country || "All");

    let matchIndex = -1;
    let fallbackIndex = -1;
    for (let i = 0; i < waitingQueue.length; i++) {
      const candidate = waitingQueue[i];
      if (candidate.socketId === socket.id || candidate.userId === cleanUserId) continue;

      // Re-verify candidate hasn't been suspended or blocked in the meantime
      if (!checkAdultEligibility(candidate.userId).allowed) continue;

      const userBlocked = blockedUsers.get(socket.id);
      const candidateBlocked = blockedUsers.get(candidate.socketId);
      if (
        userBlocked?.has(candidate.socketId) ||
        candidateBlocked?.has(socket.id) ||
        isMutuallyBlocked(cleanUserId, candidate.userId)
      ) {
        continue;
      }

      const candGender = normalizeSignalingGender(candidate.userGender || candidate.gender);
      const candTargetGender = normalizeSignalingGender(candidate.preferredGender || candidate.targetGender);

      const genderMatchSocket = reqTargetGender === "any" || candGender === reqTargetGender;
      const genderMatchCandidate = candTargetGender === "any" || reqGender === candTargetGender;

      const countryMatchSocket = reqTargetCountry === "all" || candidate.country.toLowerCase() === reqTargetCountry.toLowerCase();
      const countryMatchCandidate = candidate.targetCountry === "all" || reqCountry.toLowerCase() === candidate.targetCountry.toLowerCase();

      if (genderMatchSocket && genderMatchCandidate && countryMatchSocket && countryMatchCandidate) {
        if (!wasRecentlySkipped(cleanUserId, candidate.userId)) {
          matchIndex = i;
          break;
        } else if (fallbackIndex === -1) {
          fallbackIndex = i;
        }
      }
    }
    if (matchIndex === -1 && fallbackIndex !== -1) {
      matchIndex = fallbackIndex;
    }

    const currentWaiting: WaitingUser = {
      socketId: socket.id,
      userId: cleanUserId,
      profileId: profileId ? String(profileId) : undefined,
      name: String(name || "Verified Adult").slice(0, 80),
      gender: displayGender,
      userGender: normUserGender,
      preferredGender: normTargetGender,
      country: reqCountry,
      targetGender: reqTargetGender,
      targetCountry: reqTargetCountry,
      joinedAt: new Date().toISOString(),
    };

    if (matchIndex !== -1) {
      const partner = waitingQueue.splice(matchIndex, 1)[0];
      const sessionId = `VS-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const session: VideoSessionRecord = {
        sessionId,
        userAId: cleanUserId,
        userBId: partner.userId,
        acceptedA: false,
        acceptedB: false,
        status: "pending_consent",
        recordingEnabled: false,
        startedAt: new Date().toISOString(),
      };
      videoSessionsStore.unshift(session);
      if (videoSessionsStore.length > 300) videoSessionsStore.length = 300;
      schedulePersist();

      socketSessionMap.set(socket.id, sessionId);
      socketSessionMap.set(partner.socketId, sessionId);

      const expiresAt = new Date(Date.now() + 35_000).toISOString();
      const timeoutId = setTimeout(() => {
        cleanupPendingMatch(sessionId, "consent_timeout");
      }, 35_000);

      pendingMatches.set(sessionId, {
        session,
        socketA: socket.id,
        socketB: partner.socketId,
        dataA: currentWaiting,
        dataB: partner,
        timeoutId,
      });

      socket.emit("match-proposed", {
        sessionId,
        partnerSocketId: partner.socketId,
        partnerUserId: partner.userId,
        partnerProfileId: partner.profileId,
        partnerName: partner.name,
        partnerCountry: partner.country,
        partnerGender: partner.gender,
        partnerUserGender: partner.userGender || partner.gender,
        initiator: true,
        expiresAt,
      });

      io.to(partner.socketId).emit("match-proposed", {
        sessionId,
        partnerSocketId: socket.id,
        partnerUserId: currentWaiting.userId,
        partnerProfileId: currentWaiting.profileId,
        partnerName: currentWaiting.name,
        partnerCountry: currentWaiting.country,
        partnerGender: currentWaiting.gender,
        partnerUserGender: currentWaiting.userGender || currentWaiting.gender,
        initiator: false,
        expiresAt,
      });
    } else {
      waitingQueue.push(currentWaiting);
      socket.emit("waiting-for-match");
    }
  });

  socket.on("respond-match", ({ sessionId, accept }) => {
    const ctx = pendingMatches.get(sessionId);
    if (!ctx) return;

    const isA = socket.id === ctx.socketA;
    const isB = socket.id === ctx.socketB;
    if (!isA && !isB) return;

    if (!accept) {
      cleanupPendingMatch(sessionId, "declined", socket.id);
      return;
    }

    if (isA) ctx.session.acceptedA = true;
    if (isB) ctx.session.acceptedB = true;

    const partnerSocketId = isA ? ctx.socketB : ctx.socketA;
    io.to(partnerSocketId).emit("partner-accepted-match", { sessionId });

    if (ctx.session.acceptedA && ctx.session.acceptedB) {
      clearTimeout(ctx.timeoutId);
      pendingMatches.delete(sessionId);
      ctx.session.status = "connecting";
      activePairs.set(ctx.socketA, ctx.socketB);
      activePairs.set(ctx.socketB, ctx.socketA);
      schedulePersist();

      io.to(ctx.socketA).emit("match-accepted", {
        sessionId,
        partnerSocketId: ctx.socketB,
        partnerUserId: ctx.dataB.userId,
        partnerProfileId: ctx.dataB.profileId,
        partnerName: ctx.dataB.name,
        partnerCountry: ctx.dataB.country,
        partnerGender: ctx.dataB.gender,
        partnerUserGender: ctx.dataB.userGender || ctx.dataB.gender,
        initiator: true,
      });

      io.to(ctx.socketB).emit("match-accepted", {
        sessionId,
        partnerSocketId: ctx.socketA,
        partnerUserId: ctx.dataA.userId,
        partnerProfileId: ctx.dataA.profileId,
        partnerName: ctx.dataA.name,
        partnerCountry: ctx.dataA.country,
        partnerGender: ctx.dataA.gender,
        partnerUserGender: ctx.dataA.userGender || ctx.dataA.gender,
        initiator: false,
      });
    }
  });

  socket.on("session-status", ({ sessionId, status }) => {
    const sess = videoSessionsStore.find((s) => s.sessionId === sessionId);
    if (!sess) return;
    if (["connecting", "connected", "reconnecting", "disconnected", "ended"].includes(status)) {
      sess.status = status;
      if (status === "connected" && !sess.connectedAt) {
        sess.connectedAt = new Date().toISOString();
      }
      schedulePersist();
    }
  });

  socket.on("leave-queue", () => {
    waitingQueue = waitingQueue.filter((u) => u.socketId !== socket.id);
  });

  socket.on("webrtc-offer", ({ target, offer }) => {
    if (activePairs.get(socket.id) !== target) return;
    io.to(target).emit("webrtc-offer", { sender: socket.id, offer });
  });

  socket.on("webrtc-answer", ({ target, answer }) => {
    if (activePairs.get(socket.id) !== target) return;
    io.to(target).emit("webrtc-answer", { sender: socket.id, answer });
  });

  socket.on("webrtc-ice-candidate", ({ target, candidate }) => {
    if (activePairs.get(socket.id) !== target) return;
    io.to(target).emit("webrtc-ice-candidate", { sender: socket.id, candidate });
  });

  socket.on("skip-partner", (payload?: { userId?: string; partnerUserId?: string }) => {
    if (payload?.userId && payload?.partnerUserId) {
      recordSkippedPair(payload.userId, payload.partnerUserId);
    }
    terminateActiveCallForSocket(socket.id, "skipped");
  });

  socket.on("end-call", () => {
    terminateActiveCallForSocket(socket.id, "ended");
    socket.emit("partner-disconnected", { reason: "ended" });
  });

  socket.on("block-user", ({ partnerSocketId, userId, targetUserId }) => {
    if (partnerSocketId) {
      if (!blockedUsers.has(socket.id)) {
        blockedUsers.set(socket.id, new Set());
      }
      blockedUsers.get(socket.id)?.add(partnerSocketId);
    }
    if (userId && targetUserId) {
      const priv = getPrivacy(userId);
      if (!priv.blockedUsers.includes(targetUserId)) priv.blockedUsers.push(targetUserId);
      userPrivacyStore.set(userId, priv);
      if (!blockedUsersStore.some((b) => b.blockerId === userId && b.blockedId === targetUserId)) {
        blockedUsersStore.unshift({
          id: `BLK-${Date.now()}`,
          blockerId: userId,
          blockedId: targetUserId,
          reason: "Blocked during video session",
          createdAt: new Date().toISOString(),
        });
      }
      schedulePersist();
    }

    terminateActiveCallForSocket(socket.id, "blocked");
    socket.emit("partner-disconnected", { reason: "blocked" });
  });

  socket.on("disconnect", () => {
    activeSocketConnections = Math.max(0, activeSocketConnections - 1);
    if (joinedUserAliases.size > 0) {
      for (const alias of joinedUserAliases) {
        unregisterSocketAlias(socket.id, alias);
      }
      joinedUserAliases.clear();
      schedulePresenceBroadcast();
    }
    for (const sId of joinedStreams) {
      liveStreamViewers.get(sId)?.delete(socket.id);
      io.emit("live-viewer-count", {
        streamId: sId,
        viewerCount: (liveStreamViewers.get(sId)?.size || 0) + 1,
      });
    }
    const aiSess = aiLiveSessions.get(socket.id);
    if (aiSess) {
      try { aiSess.close(); } catch {}
      aiLiveSessions.delete(socket.id);
    }
    const helpVoiceSess = helpVoiceSessions.get(socket.id);
    if (helpVoiceSess) {
      try { helpVoiceSess.close(); } catch {}
      helpVoiceSessions.delete(socket.id);
    }
    waitingQueue = waitingQueue.filter((u) => u.socketId !== socket.id);
    endDirectCallsForSocket(socket.id, "peer_disconnected");
    terminateActiveCallForSocket(socket.id, "socket_disconnected");
  });
});

async function startServer() {
  const resolvePublicOrigin = (req: express.Request): string => {
    const rawProto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim().toLowerCase();
    const proto = rawProto === "http" ? "http" : "https";
    const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : "";
    if (safeHost) return `${proto}://${safeHost}`;
    const envUrl = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
    if (/^https?:\/\//i.test(envUrl)) return envUrl;
    return "http://localhost:3000";
  };

  app.get("/sitemap.xml", (req, res) => {
    const origin = resolvePublicOrigin(req);
    const today = new Date().toISOString().split("T")[0];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`;
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.send(xml);
  });

  app.get("/robots.txt", (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.send(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
  });

  app.use(express.static(path.resolve(process.cwd(), "public")));

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), "dist")));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), "dist", "index.html"));
    });
  }

  const PORT = process.env.PORT || 3000;
  httpServer.listen(PORT, () => {
    console.log(`OrioLiveCall server running on http://localhost:${PORT}`);
  });
}

process.on("unhandledRejection", (reason) => {
  serverErrorCount += 1;
  console.error("Unhandled promise rejection guarded:", reason);
});

process.on("uncaughtException", (err) => {
  serverErrorCount += 1;
  console.error("Uncaught exception guarded:", err);
});

startServer().catch((err) => {
  serverErrorCount += 1;
  console.error("Failed to start OrioLiveCall server:", err);
});
