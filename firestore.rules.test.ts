/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Maps each adversarial payload from security_spec.md to its expected PERMISSION_DENIED outcome.
 */

export const dirtyDozenPayloads = [
  { name: 'Unauthenticated Write', path: 'global_messages/msg1', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified Email Write', path: 'public_profiles/user123', emailVerified: false, expected: 'PERMISSION_DENIED' },
  { name: 'Identity Spoofing', path: 'global_messages/msg1', payload: { authorUid: 'victim_uid' }, expected: 'PERMISSION_DENIED' },
  { name: 'PII Blanket Read', path: 'users/user123', readerUid: 'user456', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow Ghost Field / PII Leak', path: 'public_profiles/user123', payload: { isAdmin: true, email: 'leak@test.com' }, expected: 'PERMISSION_DENIED' },
  { name: 'ID Poisoning', path: `global_messages/${'a'.repeat(500)}`, expected: 'PERMISSION_DENIED' },
  { name: 'Timestamp Forgery', path: 'global_messages/msg1', payload: { createdAt: '2020-01-01' }, expected: 'PERMISSION_DENIED' },
  { name: 'Immutable Profile ID Tampering', path: 'public_profiles/user123', payload: { profileId: 'ORI-999999' }, expected: 'PERMISSION_DENIED' },
  { name: 'Permanent ID Registry Overwrite', path: 'user_id_registry/ORI-100001', payload: { uid: 'attacker_uid' }, expected: 'PERMISSION_DENIED' },
  { name: 'Orphaned Reply (Master Gate)', path: 'message_replies/rep1', payload: { parentType: 'global', parentMessageId: 'non_existent_msg' }, expected: 'PERMISSION_DENIED' },
  { name: 'Private Group Unauthorized Read', path: 'group_messages/gm1', groupVisibility: 'private', readerUid: 'non_member', expected: 'PERMISSION_DENIED' },
  { name: 'Muted Group Member Post', path: 'group_messages/gm2', memberMuted: true, expected: 'PERMISSION_DENIED' },
  { name: 'Group Role Escalation', path: 'group_members/g1_user2', actorRole: 'member', payload: { role: 'admin' }, expected: 'PERMISSION_DENIED' },
  { name: 'Cross-User Notification Read', path: 'notifications/n1', recipientUid: 'user123', readerUid: 'user456', expected: 'PERMISSION_DENIED' },
  { name: 'Moderation Report Tampering', path: 'reports/r1', payload: { status: 'removed' }, expected: 'PERMISSION_DENIED' },
];
