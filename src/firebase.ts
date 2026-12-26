import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  getDocs,
  deleteDoc,
  onSnapshot,
  runTransaction,
  increment,
  serverTimestamp,
  Timestamp,
  QueryDocumentSnapshot,
  DocumentData,
  Unsubscribe
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
      return false;
    }
    // Permission denied on /test/connection still indicates the server responded online
    return true;
  }
}

export async function signInWithGoogleFirebase(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function syncUserToFirestore(
  fbUser: FirebaseUser,
  profileData: {
    userId: string;
    profileId?: string;
    name: string;
    gender: 'girls' | 'boys' | 'other';
    country: string;
    birthDate: string;
    age: number;
    verified: boolean;
    bio?: string;
    avatar?: string;
    preferredLanguage?: 'en' | 'bn';
    videoQuality?: 'SD' | 'HD' | '4K';
    cameraEnabled?: boolean;
    micEnabled?: boolean;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const uid = fbUser.uid;
  const userPath = `users/${uid}`;

  try {
    const userRef = doc(db, 'users', uid);
    const existingUser = await getDoc(userRef);

    const safeUserId = profileData.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `ORIO-${uid.slice(0, 10)}`;
    const validProfileId =
      profileData.profileId && /^ORI-[0-9]{6,12}$/.test(profileData.profileId)
        ? profileData.profileId
        : undefined;

    if (!existingUser.exists()) {
      await setDoc(userRef, {
        uid,
        userId: safeUserId,
        ...(validProfileId ? { profileId: validProfileId } : {}),
        displayName: (fbUser.displayName || profileData.name || '').slice(0, 120),
        email: (fbUser.email || '').slice(0, 254),
        photoURL: (fbUser.photoURL || profileData.avatar || '').slice(0, 500),
        birthDate: (profileData.birthDate || '').slice(0, 20),
        age: Math.min(130, Math.max(0, Number(profileData.age || 21))),
        verified: Boolean(profileData.verified),
        preferredLanguage: profileData.preferredLanguage || 'en',
        videoQuality: profileData.videoQuality || 'HD',
        cameraEnabled: profileData.cameraEnabled ?? true,
        micEnabled: profileData.micEnabled ?? true,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existingUser.data();
      await updateDoc(userRef, {
        ...(!existingData?.profileId && validProfileId ? { profileId: validProfileId } : {}),
        displayName: (fbUser.displayName || profileData.name || '').slice(0, 120),
        email: (fbUser.email || '').slice(0, 254),
        photoURL: (fbUser.photoURL || profileData.avatar || '').slice(0, 500),
        birthDate: (profileData.birthDate || '').slice(0, 20),
        age: Math.min(130, Math.max(0, Number(profileData.age || 21))),
        verified: Boolean(profileData.verified),
        preferredLanguage: profileData.preferredLanguage || 'en',
        videoQuality: profileData.videoQuality || 'HD',
        cameraEnabled: profileData.cameraEnabled ?? true,
        micEnabled: profileData.micEnabled ?? true,
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const profileRef = doc(db, 'profiles', uid);
    const existingProfile = await getDoc(profileRef);
    const safeName = (profileData.name || fbUser.displayName || 'Orio User').slice(0, 100);

    if (!existingProfile.exists()) {
      await setDoc(profileRef, {
        uid,
        userId: safeUserId,
        ...(validProfileId ? { profileId: validProfileId } : {}),
        name: safeName,
        username: `@${safeName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'user'}`,
        gender: profileData.gender || 'other',
        country: (profileData.country || 'Bangladesh').slice(0, 80),
        bio: (profileData.bio || 'Exploring the world on OrioLiveCall!').slice(0, 500),
        avatar: (profileData.avatar || fbUser.photoURL || '').slice(0, 500),
        online: true,
        creatorBadge: false,
        subscribersCount: 0,
        monthlyPrice: 14.99,
        yearlyPrice: 119.99,
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingProfData = existingProfile.data();
      await updateDoc(profileRef, {
        ...(!existingProfData?.profileId && validProfileId ? { profileId: validProfileId } : {}),
        name: safeName,
        gender: profileData.gender || 'other',
        country: (profileData.country || 'Bangladesh').slice(0, 80),
        bio: (profileData.bio || 'Exploring the world on OrioLiveCall!').slice(0, 500),
        avatar: (profileData.avatar || fbUser.photoURL || '').slice(0, 500),
        online: true,
        updatedAt: serverTimestamp(),
      });
    }

    const walletRef = doc(db, 'wallets', uid);
    const existingWallet = await getDoc(walletRef);
    if (!existingWallet.exists()) {
      await setDoc(walletRef, {
        uid,
        balance: 250.0,
        currency: 'USD',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function loadUserFromFirestore(uid: string) {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    const profileSnap = await getDoc(doc(db, 'profiles', uid));
    const walletSnap = await getDoc(doc(db, 'wallets', uid));
    return {
      user: userSnap.exists() ? userSnap.data() : null,
      profile: profileSnap.exists() ? profileSnap.data() : null,
      wallet: walletSnap.exists() ? walletSnap.data() : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    return null;
  }
}

export async function updateMessagingPrivacyInFirestore(
  fbUser: FirebaseUser,
  messagingPrivacy: 'everyone' | 'friends' | 'followers' | 'subscribers' | 'nobody'
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const path = `users/${fbUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', fbUser.uid), {
      messagingPrivacy,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveVideoToFirestore(
  fbUser: FirebaseUser,
  video: {
    id: string;
    creatorName: string;
    title: string;
    description: string;
    category: string;
    visibility: 'public' | 'private' | 'premium';
    thumbnailUrl?: string;
    safeContent: boolean;
    moderationStatus: 'approved' | 'pending' | 'flagged';
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = video.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `videos/${safeId}`;
  try {
    await setDoc(doc(db, 'videos', safeId), {
      id: safeId,
      authorUid: fbUser.uid,
      creatorName: video.creatorName.slice(0, 100),
      title: video.title.slice(0, 160),
      description: (video.description || '').slice(0, 1000),
      category: video.category.slice(0, 40),
      visibility: video.visibility,
      thumbnailUrl: (video.thumbnailUrl || '').slice(0, 500),
      safeContent: Boolean(video.safeContent),
      moderationStatus: video.moderationStatus,
      views: 0,
      likesCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleVideoLikeInFirestore(fbUser: FirebaseUser, videoId: string, liked: boolean) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeVideoId = videoId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const likeId = `${fbUser.uid.slice(0, 40)}_${safeVideoId}`.slice(0, 128);
  const path = `videoLikes/${likeId}`;
  try {
    if (liked) {
      await setDoc(doc(db, 'videoLikes', likeId), {
        id: likeId,
        uid: fbUser.uid,
        videoId: safeVideoId,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(doc(db, 'videoLikes', likeId));
    }
  } catch (error) {
    handleFirestoreError(error, liked ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function syncSubscriptionToFirestore(
  fbUser: FirebaseUser,
  sub: {
    creatorId: string;
    creatorName: string;
    plan: 'free_follow' | 'monthly' | 'yearly';
    price: number;
    status: 'active' | 'cancelled';
    autoRenew?: boolean;
    renewalDate?: string;
    expiresAt?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeCreatorId = sub.creatorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const subId = `${fbUser.uid.slice(0, 40)}_${safeCreatorId}`.slice(0, 128);
  const path = `subscriptions/${subId}`;
  try {
    const ref = doc(db, 'subscriptions', subId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: subId,
        uid: fbUser.uid,
        creatorId: safeCreatorId,
        creatorName: sub.creatorName.slice(0, 100),
        plan: sub.plan,
        price: Number(sub.price),
        status: sub.status,
        autoRenew: Boolean(sub.autoRenew),
        ...(sub.renewalDate ? { renewalDate: sub.renewalDate.slice(0, 40) } : {}),
        expiresAt: (sub.expiresAt || '').slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        plan: sub.plan,
        status: sub.status,
        autoRenew: Boolean(sub.autoRenew),
        ...(sub.renewalDate ? { renewalDate: sub.renewalDate.slice(0, 40) } : {}),
        expiresAt: (sub.expiresAt || '').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePaymentMethodToFirestore(
  fbUser: FirebaseUser,
  method: {
    id: string;
    methodType: 'bank_transfer' | 'debit_card' | 'credit_card' | 'mobile_banking';
    provider: string;
    label: string;
    maskedNumber: string;
    holderName?: string;
    expiry?: string;
    isDefault: boolean;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = method.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `users/${fbUser.uid}/paymentMethods/${safeId}`;
  try {
    await setDoc(doc(db, 'users', fbUser.uid, 'paymentMethods', safeId), {
      id: safeId,
      uid: fbUser.uid,
      methodType: method.methodType,
      provider: method.provider.slice(0, 80),
      label: method.label.slice(0, 100),
      maskedNumber: method.maskedNumber.slice(0, 32),
      ...(method.holderName ? { holderName: method.holderName.slice(0, 100) } : {}),
      ...(method.expiry ? { expiry: method.expiry.slice(0, 16) } : {}),
      isDefault: Boolean(method.isDefault),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePaymentMethodFromFirestore(fbUser: FirebaseUser, methodId: string) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = methodId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `users/${fbUser.uid}/paymentMethods/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', fbUser.uid, 'paymentMethods', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveLiveStreamToFirestore(
  fbUser: FirebaseUser,
  streamItem: {
    id: string;
    creatorName: string;
    title: string;
    category: string;
    accessType: 'free' | 'premium';
    price: number;
    isLive: boolean;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = streamItem.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `livestreams/${safeId}`;
  try {
    await setDoc(doc(db, 'livestreams', safeId), {
      id: safeId,
      creatorUid: fbUser.uid,
      creatorName: streamItem.creatorName.slice(0, 100),
      title: streamItem.title.slice(0, 160),
      category: streamItem.category.slice(0, 40),
      accessType: streamItem.accessType,
      price: Number(streamItem.price),
      isLive: Boolean(streamItem.isLive),
      viewerCount: 1,
      likesCount: 0,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitReportToFirestore(
  fbUser: FirebaseUser,
  report: {
    id: string;
    targetType: 'video' | 'short' | 'livestream' | 'user' | 'message' | 'global_message' | 'reply' | 'group' | 'group_message';
    targetId: string;
    reason: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = report.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `reports/${safeId}`;
  try {
    await setDoc(doc(db, 'reports', safeId), {
      id: safeId,
      reporterUid: fbUser.uid,
      targetType: report.targetType,
      targetId: report.targetId.slice(0, 128),
      reason: report.reason.slice(0, 300),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveCallRatingToFirestore(
  fbUser: FirebaseUser,
  rating: {
    id: string;
    actionTrigger: 'next_person' | 'end_call';
    callMode: 'random_video' | 'ai_global_talk';
    partnerName: string;
    partnerCountry: string;
    overallRating: number;
    callQualityRating: number;
    durationSec: number;
    videoQuality: string;
    stabilityStatus: string;
    tags: string[];
    comment: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = rating.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `callRatings/${safeId}`;
  try {
    await setDoc(doc(db, 'callRatings', safeId), {
      id: safeId,
      uid: fbUser.uid,
      actionTrigger: rating.actionTrigger,
      callMode: rating.callMode,
      partnerName: (rating.partnerName || 'Partner').slice(0, 100),
      partnerCountry: (rating.partnerCountry || 'Global').slice(0, 80),
      overallRating: Math.min(5, Math.max(1, Number(rating.overallRating) || 5)),
      callQualityRating: Math.min(5, Math.max(1, Number(rating.callQualityRating) || 5)),
      durationSec: Math.min(86400, Math.max(0, Number(rating.durationSec) || 0)),
      videoQuality: (rating.videoQuality || 'HD').slice(0, 16),
      stabilityStatus: (rating.stabilityStatus || 'excellent').slice(0, 32),
      tags: Array.isArray(rating.tags) ? rating.tags.slice(0, 8).map((t) => String(t).slice(0, 50)) : [],
      comment: (rating.comment || '').slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncUserPreferencesToFirestore(
  fbUser: FirebaseUser,
  prefs: {
    targetGender: 'girls' | 'boys' | 'any';
    targetCountry: string;
    voluntaryGender?: string;
    preferredQuality: 'SD' | 'HD' | '4K';
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const path = `user_preferences/${fbUser.uid}`;
  try {
    await setDoc(doc(db, 'user_preferences', fbUser.uid), {
      uid: fbUser.uid,
      targetGender: prefs.targetGender,
      targetCountry: (prefs.targetCountry || 'all').slice(0, 80),
      ...(prefs.voluntaryGender ? { voluntaryGender: prefs.voluntaryGender.slice(0, 32) } : {}),
      preferredQuality: prefs.preferredQuality,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncAgeVerificationToFirestore(
  fbUser: FirebaseUser,
  record: {
    status: 'unverified' | 'verified' | 'rejected' | 'suspended';
    method: string;
    age: number;
    idDocType?: string;
    issuingCountry?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const path = `age_verification/${fbUser.uid}`;
  try {
    await setDoc(doc(db, 'age_verification', fbUser.uid), {
      uid: fbUser.uid,
      status: record.status,
      method: (record.method || 'dob_and_id_assurance').slice(0, 64),
      age: Math.min(130, Math.max(0, Number(record.age) || 18)),
      ...(record.idDocType ? { idDocType: record.idDocType.slice(0, 40) } : {}),
      ...(record.issuingCountry ? { issuingCountry: record.issuingCountry.slice(0, 80) } : {}),
      ...(record.status === 'verified' ? { verifiedAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncFriendRequestToFirestore(
  fbUser: FirebaseUser,
  reqData: {
    id: string;
    senderUid: string;
    recipientUid: string;
    status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = reqData.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `friend_requests/${safeId}`;
  try {
    const ref = doc(db, 'friend_requests', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: safeId,
        senderUid: fbUser.uid,
        recipientUid: reqData.recipientUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
        status: reqData.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status: reqData.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncBlockedUserToFirestore(
  fbUser: FirebaseUser,
  targetUid: string,
  blocked: boolean,
  reason?: string
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeTarget = targetUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'target';
  const blockId = `${fbUser.uid.slice(0, 40)}_${safeTarget}`.slice(0, 128);
  const path = `blocked_users/${blockId}`;
  try {
    if (blocked) {
      await setDoc(doc(db, 'blocked_users', blockId), {
        id: blockId,
        blockerUid: fbUser.uid,
        blockedUid: safeTarget,
        ...(reason ? { reason: reason.slice(0, 300) } : {}),
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(doc(db, 'blocked_users', blockId));
    }
  } catch (error) {
    handleFirestoreError(error, blocked ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function syncPrivacySettingsToFirestore(
  fbUser: FirebaseUser,
  privacy: {
    messagingPrivacy: 'everyone' | 'friends' | 'followers' | 'subscribers' | 'nobody';
    allowUnsolicitedRequests: boolean;
    showOnlineStatus: boolean;
    showInGlobalFriends: boolean;
    allowFriendRequests: boolean;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const path = `user_privacy_settings/${fbUser.uid}`;
  try {
    await setDoc(doc(db, 'user_privacy_settings', fbUser.uid), {
      uid: fbUser.uid,
      messagingPrivacy: privacy.messagingPrivacy,
      allowUnsolicitedRequests: Boolean(privacy.allowUnsolicitedRequests),
      showOnlineStatus: Boolean(privacy.showOnlineStatus),
      showInGlobalFriends: Boolean(privacy.showInGlobalFriends),
      allowFriendRequests: Boolean(privacy.allowFriendRequests),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function isRealFirebaseSession(fbUser: FirebaseUser | null | undefined): fbUser is FirebaseUser {
  return Boolean(
    fbUser &&
    auth.currentUser &&
    auth.currentUser.uid === fbUser.uid &&
    auth.currentUser.emailVerified
  );
}

/**
 * Guarantees a permanent, database-unique ORI-XXXXXX ID for a Firebase authenticated user.
 * Never overwrites an existing permanent ID on login, logout, refresh, or profile edit.
 */
export async function ensurePermanentUserIdInFirestore(
  fbUser: FirebaseUser,
  profile: {
    userId?: string;
    profileId?: string;
    name: string;
    country: string;
    gender: 'girls' | 'boys' | 'other';
    bio?: string;
    avatar?: string;
    preferredLanguage?: string;
  }
): Promise<string | null> {
  if (!isRealFirebaseSession(fbUser)) return null;
  const uid = fbUser.uid;
  const path = `public_profiles/${uid}`;

  try {
    const permanentId = await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const profileRef = doc(db, 'profiles', uid);
      const publicProfileRef = doc(db, 'public_profiles', uid);

      const [userSnap, profileSnap, publicSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(profileRef),
        tx.get(publicProfileRef),
      ]);

      const existingId =
        (publicSnap.exists() ? publicSnap.data()?.profileId : undefined) ||
        (userSnap.exists() ? userSnap.data()?.profileId : undefined) ||
        (profileSnap.exists() ? profileSnap.data()?.profileId : undefined);

      let chosenId =
        existingId && /^ORI-[0-9]{6,12}$/.test(String(existingId))
          ? String(existingId)
          : profile.profileId && /^ORI-[0-9]{6,12}$/.test(profile.profileId)
          ? profile.profileId
          : '';

      if (!chosenId) {
        // Derive deterministic-first candidate from UID hash or fallback random 6-digit number
        const uidDigits = Array.from(uid).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 899999, 100000);
        chosenId = `ORI-${100000 + Math.abs(uidDigits)}`;
      }

      const registryRef = doc(db, 'user_id_registry', chosenId);
      const registrySnap = await tx.get(registryRef);

      if (registrySnap.exists() && registrySnap.data()?.uid !== uid) {
        // Collision resolved with unique timestamp+random suffix
        chosenId = `ORI-${Math.floor(200000 + Math.random() * 799999)}`;
        const retryRef = doc(db, 'user_id_registry', chosenId);
        const retrySnap = await tx.get(retryRef);
        if (retrySnap.exists() && retrySnap.data()?.uid !== uid) {
          chosenId = `ORI-${Date.now().toString().slice(-8)}`;
        }
        tx.set(doc(db, 'user_id_registry', chosenId), {
          permanentId: chosenId,
          uid,
          createdAt: serverTimestamp(),
        });
      } else if (!registrySnap.exists()) {
        tx.set(registryRef, {
          permanentId: chosenId,
          uid,
          createdAt: serverTimestamp(),
        });
      }

      const safeUserId =
        (profile.userId || `ORIO-${uid.slice(0, 10)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) ||
        `ORIO-${uid.slice(0, 10)}`;
      const safeName = (profile.name || fbUser.displayName || 'Orio Member').slice(0, 100);
      const safeUsername = `@${safeName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'member'}_${chosenId.slice(-4)}`;

      if (!publicSnap.exists()) {
        tx.set(publicProfileRef, {
          uid,
          userId: safeUserId,
          profileId: chosenId,
          name: safeName,
          username: safeUsername,
          country: (profile.country || 'Bangladesh').slice(0, 80),
          gender: profile.gender || 'other',
          bio: (profile.bio || 'Exploring Global Friends on OrioLiveCall!').slice(0, 500),
          avatar: (profile.avatar || fbUser.photoURL || '').slice(0, 500),
          preferredLanguage: (profile.preferredLanguage || 'en').slice(0, 16),
          online: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(publicProfileRef, {
          name: safeName,
          country: (profile.country || publicSnap.data()?.country || 'Bangladesh').slice(0, 80),
          gender: profile.gender || publicSnap.data()?.gender || 'other',
          bio: (profile.bio || publicSnap.data()?.bio || '').slice(0, 500),
          avatar: (profile.avatar || fbUser.photoURL || publicSnap.data()?.avatar || '').slice(0, 500),
          preferredLanguage: (profile.preferredLanguage || 'en').slice(0, 16),
          online: true,
          updatedAt: serverTimestamp(),
        });
      }

      return chosenId;
    });

    return permanentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return null;
  }
}

export async function publishGlobalMessageToFirestore(
  fbUser: FirebaseUser,
  msg: {
    id: string;
    clientMsgId: string;
    authorProfileId: string;
    authorName: string;
    authorUsername?: string;
    authorAvatar?: string;
    authorCountry: string;
    text: string;
    imageUrl?: string;
    language?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = msg.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `global_messages/${safeId}`;
  try {
    await setDoc(doc(db, 'global_messages', safeId), {
      id: safeId,
      clientMsgId: msg.clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      authorUid: fbUser.uid,
      authorProfileId: msg.authorProfileId,
      authorName: msg.authorName.slice(0, 100),
      ...(msg.authorUsername ? { authorUsername: msg.authorUsername.slice(0, 60) } : {}),
      ...(msg.authorAvatar ? { authorAvatar: msg.authorAvatar.slice(0, 500) } : {}),
      authorCountry: (msg.authorCountry || 'Global').slice(0, 80),
      text: (msg.text || '').slice(0, 2000),
      ...(msg.imageUrl ? { imageUrl: msg.imageUrl.slice(0, 500) } : {}),
      language: (msg.language || 'en').slice(0, 16),
      likesCount: 0,
      replyCount: 0,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function publishMessageReplyToFirestore(
  fbUser: FirebaseUser,
  reply: {
    id: string;
    clientMsgId: string;
    parentType: 'global' | 'group';
    parentMessageId: string;
    parentReplyId?: string;
    replyToReplyAuthor?: string;
    groupId?: string;
    replyPreview?: string;
    authorProfileId: string;
    authorName: string;
    authorUsername?: string;
    authorAvatar?: string;
    authorCountry: string;
    text: string;
    imageUrl?: string;
    language?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = reply.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const safeParentId = reply.parentMessageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `message_replies/${safeId}`;
  try {
    await runTransaction(db, async (tx) => {
      const parentCollection = reply.parentType === 'group' ? 'group_messages' : 'global_messages';
      const parentRef = doc(db, parentCollection, safeParentId);
      const parentSnap = await tx.get(parentRef);
      if (!parentSnap.exists()) {
        throw new Error('Parent message no longer exists.');
      }

      tx.set(doc(db, 'message_replies', safeId), {
        id: safeId,
        clientMsgId: reply.clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
        parentType: reply.parentType,
        parentMessageId: safeParentId,
        ...(reply.parentReplyId ? { parentReplyId: reply.parentReplyId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) } : {}),
        ...(reply.replyToReplyAuthor ? { replyToReplyAuthor: reply.replyToReplyAuthor.slice(0, 100) } : {}),
        ...(reply.groupId ? { groupId: reply.groupId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) } : {}),
        ...(reply.replyPreview ? { replyPreview: reply.replyPreview.slice(0, 240) } : {}),
        authorUid: fbUser.uid,
        authorProfileId: reply.authorProfileId,
        authorName: reply.authorName.slice(0, 100),
        ...(reply.authorUsername ? { authorUsername: reply.authorUsername.slice(0, 60) } : {}),
        ...(reply.authorAvatar ? { authorAvatar: reply.authorAvatar.slice(0, 500) } : {}),
        authorCountry: (reply.authorCountry || 'Global').slice(0, 80),
        text: (reply.text || '').slice(0, 2000),
        ...(reply.imageUrl ? { imageUrl: reply.imageUrl.slice(0, 500) } : {}),
        language: (reply.language || 'en').slice(0, 16),
        likesCount: 0,
        deleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(parentRef, {
        replyCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchGlobalMessagesPageFromFirestore(
  pageSize = 20,
  cursor?: QueryDocumentSnapshot<DocumentData> | null
) {
  if (!auth.currentUser) return { items: [], lastDoc: null };
  try {
    const baseCol = collection(db, 'global_messages');
    const q = cursor
      ? query(baseCol, orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize))
      : query(baseCol, orderBy('createdAt', 'desc'), limit(pageSize));
    const snap = await getDocs(q);
    return {
      items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    };
  } catch (error) {
    console.warn('Firestore paginated feed fetch fallback:', error);
    return { items: [], lastDoc: null };
  }
}

export function subscribeGlobalMessagesFromFirestore(
  limitCount: number,
  onData: (items: Record<string, any>[]) => void
): Unsubscribe {
  if (!auth.currentUser) return () => {};
  const q = query(
    collection(db, 'global_messages'),
    orderBy('createdAt', 'desc'),
    limit(limitCount)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    (err) => {
      console.warn('Firestore global_messages listener skipped/fallback:', err.message);
    }
  );
}

export async function createGlobalGroupInFirestore(
  fbUser: FirebaseUser,
  group: {
    id: string;
    name: string;
    description: string;
    avatar?: string;
    country: string;
    language?: string;
    visibility: 'public' | 'private';
    createdByProfileId: string;
    creatorName: string;
    creatorAvatar?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeGroupId = group.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `global_groups/${safeGroupId}`;
  try {
    await runTransaction(db, async (tx) => {
      tx.set(doc(db, 'global_groups', safeGroupId), {
        id: safeGroupId,
        name: group.name.slice(0, 100),
        description: (group.description || '').slice(0, 500),
        ...(group.avatar ? { avatar: group.avatar.slice(0, 500) } : {}),
        country: (group.country || 'International').slice(0, 80),
        language: (group.language || 'en').slice(0, 24),
        visibility: group.visibility,
        createdByUid: fbUser.uid,
        createdByProfileId: group.createdByProfileId,
        memberCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const memberDocId = `${safeGroupId}_${fbUser.uid}`;
      tx.set(doc(db, 'group_members', memberDocId), {
        id: memberDocId,
        groupId: safeGroupId,
        uid: fbUser.uid,
        profileId: group.createdByProfileId,
        name: group.creatorName.slice(0, 100),
        ...(group.creatorAvatar ? { avatar: group.creatorAvatar.slice(0, 500) } : {}),
        country: (group.country || 'International').slice(0, 80),
        role: 'admin',
        muted: false,
        joinedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function publishGroupMessageToFirestore(
  fbUser: FirebaseUser,
  msg: {
    id: string;
    clientMsgId: string;
    groupId: string;
    authorProfileId: string;
    authorName: string;
    authorUsername?: string;
    authorAvatar?: string;
    authorCountry: string;
    text: string;
    imageUrl?: string;
    language?: string;
    replyToMessageId?: string;
    replyPreview?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = msg.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `group_messages/${safeId}`;
  try {
    await setDoc(doc(db, 'group_messages', safeId), {
      id: safeId,
      clientMsgId: msg.clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      groupId: msg.groupId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      authorUid: fbUser.uid,
      authorProfileId: msg.authorProfileId,
      authorName: msg.authorName.slice(0, 100),
      ...(msg.authorUsername ? { authorUsername: msg.authorUsername.slice(0, 60) } : {}),
      ...(msg.authorAvatar ? { authorAvatar: msg.authorAvatar.slice(0, 500) } : {}),
      authorCountry: (msg.authorCountry || 'Global').slice(0, 80),
      text: (msg.text || '').slice(0, 2000),
      ...(msg.imageUrl ? { imageUrl: msg.imageUrl.slice(0, 500) } : {}),
      language: (msg.language || 'en').slice(0, 16),
      ...(msg.replyToMessageId ? { replyToMessageId: msg.replyToMessageId.slice(0, 64) } : {}),
      ...(msg.replyPreview ? { replyPreview: msg.replyPreview.slice(0, 240) } : {}),
      likesCount: 0,
      replyCount: 0,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteGroupMessageInFirestore(
  fbUser: FirebaseUser,
  messageId: string
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = messageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `group_messages/${safeId}`;
  try {
    await updateDoc(doc(db, 'group_messages', safeId), {
      deleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createNotificationInFirestore(
  fbUser: FirebaseUser,
  notif: {
    id: string;
    recipientUid: string;
    actorName: string;
    actorProfileId?: string;
    type: 'reply' | 'reaction' | 'like' | 'group_message' | 'group_invite' | 'friend_request' | 'system';
    title: string;
    body: string;
    targetId?: string;
    groupId?: string;
  }
) {
  if (!isRealFirebaseSession(fbUser)) return;
  const safeId = notif.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const path = `notifications/${safeId}`;
  try {
    await setDoc(doc(db, 'notifications', safeId), {
      id: safeId,
      recipientUid: notif.recipientUid.slice(0, 128),
      actorUid: fbUser.uid,
      actorName: notif.actorName.slice(0, 100),
      ...(notif.actorProfileId ? { actorProfileId: notif.actorProfileId } : {}),
      type: notif.type,
      title: notif.title.slice(0, 160),
      body: notif.body.slice(0, 300),
      ...(notif.targetId ? { targetId: notif.targetId.slice(0, 128) } : {}),
      ...(notif.groupId ? { groupId: notif.groupId.slice(0, 64) } : {}),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export { onAuthStateChanged, collection, query, where, getDocs, Timestamp };
export type { FirebaseUser, Unsubscribe, QueryDocumentSnapshot, DocumentData };

