# OrioLiveCall Security Specification

## 1. Data Invariants
1. **PII Isolation**: Private user records (`/users/{userId}`) containing `email`, `birthDate`, and `age` can ONLY be read or written by the authenticated owner (`request.auth.uid == userId`) or a verified admin (`exists(/databases/$(database)/documents/admins/$(request.auth.uid))`).
2. **Public Profile Integrity & Sanitization**: Public profiles (`/profiles/{userId}` and `/public_profiles/{userId}`) require `uid == request.auth.uid`, validated string lengths, no PII fields (`email`, `birthDate`, `phone`), and immutable `uid`/`userId`/`profileId` after creation. Users cannot self-assign `creatorBadge: true` unless unchanged or admin.
3. **Permanent User ID Uniqueness & Immutability**: `/user_id_registry/{permanentId}` enforces one-time registration of `ORI-[0-9]{6,12}` tied to `request.auth.uid`. Non-admins cannot update or delete registry records or change `profileId` once assigned.
4. **Wallet & Transaction Master Gate**: `/wallets/{userId}` and `/wallets/{userId}/transactions/{txId}` are strictly scoped to the wallet owner (`request.auth.uid == userId`). Transactions require a valid parent wallet (`exists(/databases/$(database)/documents/wallets/$(userId))`) and positive numeric `amount`.
5. **Private Message & Block Isolation**: Messages in `/messages/{messageId}` can only be read (`get`/`list`) if `resource.data.senderId == request.auth.uid || resource.data.recipientId == request.auth.uid`, and created only if `incoming().senderId == request.auth.uid`.
6. **Global Community Feed & Threaded Replies**: `/global_messages/{messageId}` requires authenticated verified writers (`authorUid == request.auth.uid`), idempotent `clientMsgId`, bounded `text <= 2000`, `createdAt == request.time`, and immutable author metadata. `/message_replies/{replyId}` enforces parent message existence (`exists(/databases/$(database)/documents/global_messages/...)` or `group_messages/...`).
7. **Private Group Access & Role Enforcement**: `/global_groups/{groupId}` and `/group_messages/{messageId}` enforce private group isolation: private groups (`visibility == 'private'`) and their messages can ONLY be read or listed by verified group members (`/group_members/{groupId}_{uid}`) or admins. Muted members (`muted == true`) are blocked from creating messages in Firestore rules. Only verified group admins (`role == 'admin'`) can promote/mute/remove other members.
8. **Notification Privacy**: `/notifications/{notificationId}` can only be read/listed/deleted by `recipientUid == request.auth.uid` or admin, and created only by verified actors (`actorUid == request.auth.uid`) with `read == false`.
9. **Verified Email Mandate**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
10. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time` on creation/update, and `createdAt` is immutable on update.
11. **ID Poisoning Guard**: All document IDs are validated with `isValidId(id)` (`size() <= 128 && matches('^[a-zA-Z0-9_\\-]+$')`).
12. **Moderation Report Confidentiality**: `/reports/{reportId}` supports reporting `video`, `short`, `livestream`, `user`, `message`, `global_message`, `reply`, `group`, `group_message`, can only be read/listed by the reporter (`reporterUid == request.auth.uid`) or an admin, and non-admins can only create `status: 'pending'` reports.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: Writing `/users/user123` or `/global_messages/m1` with `request.auth == null`.
2. **Unverified Email Write**: Writing `/public_profiles/user123` or `/global_messages/m1` with `email_verified: false`.
3. **Identity Spoofing**: Creating `/global_messages/m1` with `authorUid: "other_user"`.
4. **PII Blanket Read**: Non-owner `user456` reading `/users/user123` (contains email & birthDate).
5. **Shadow Ghost Field**: Creating `/public_profiles/user123` with extra field `isAdmin: true` or `email: "leak@example.com"`.
6. **ID Poisoning**: Writing `/global_messages/${'a'.repeat(500)}` (>128 chars) or invalid chars `$id`.
7. **Timestamp Forgery**: Creating `/global_messages/m1` with client-forged `createdAt: "2020-01-01"`.
8. **Immutable Field Tampering**: Updating `/public_profiles/user123` changing `profileId` or updating `/user_id_registry/ORI-100001` as a non-admin.
9. **Orphaned Reply / Transaction**: Creating `/message_replies/r1` referencing non-existent `parentMessageId`, or `/wallets/no_wallet/transactions/tx1`.
10. **Private Group Scraping**: Non-member `attacker` reading `/global_groups/priv_1` or listing `/group_messages` for `groupId == "priv_1"`.
11. **Muted Member Posting**: Creating `/group_messages/gm1` where `/group_members/{groupId}_{uid}` has `muted: true`.
12. **Privilege Escalation in Group**: Non-admin member updating `/group_members/g1_user2` to `role: 'admin'`.
13. **Cross-User Notification Snooping**: `user456` reading or listing `/notifications` where `recipientUid == "user123"`.
14. **Moderation Report Tampering**: Non-admin creating `/reports/r1` with `status: 'removed'` or updating another user's report.
15. **Profile ID Hijacking**: Non-admin claiming an already-taken `/user_id_registry/ORI-100001` or changing `profileId` on `/users/user123`.
