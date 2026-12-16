# Security Specification — FocusChange AI

## 1. Data Invariants
1. **Strict Account Isolation & Shared Teacher RBAC**: Every document in `/users/{userId}` and its subcollections (`students`, `sessions`, `alerts`, `analyses`, `objects`) belongs strictly to `ownerId == userId`. Access is granted ONLY to `request.auth.uid == userId` (Owner) OR an explicitly invited and verified teacher in `/users/{userId}/members/{request.auth.uid}` (`role == 'teacher'`), with `request.auth.token.email_verified == true`.
2. **Master Gate Integrity**: Subcollection writes (`students`, `sessions`, `alerts`, `analyses`, `objects`) verify that the parent `/users/{userId}` document exists and has `ownerId == userId`.
3. **Atomic Invite Acceptance**: Accepting a pending Gmail invitation in `/teacherInvites/{inviteId}` MUST atomically update `status -> 'active'`, `teacherUid -> request.auth.uid` AND create `/users/{ownerUid}/members/{request.auth.uid}` (`role: 'teacher'`) in the same `writeBatch`, verified via `existsAfter` and `getAfter`.
4. **Tiered Identity Separation**: Only the Storage Owner (`request.auth.uid == userId`) can update `settings`, invite or revoke teachers, or delete `students`/`sessions`/`alerts`/`objects`. Teachers (`role == 'teacher'`) can read shared Storage and collaborate on classroom records (`students`, `sessions`, `alerts`, `analyses`, `objects`, `classContext`, `activity`) without modifying owner `settings` or membership.
5. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` can never change after creation; `createdAt` and `updatedAt` MUST equal `request.time`.
6. **Bounded Arrays & Strings**: Every string enforces `.size()` limits (including optional `phoneNumber` <= 24 chars matching `^[+0-9().\s-]{0,24}$`) and every array enforces bounded `.size()` limits to prevent resource poisoning.
7. **Zero Blanket Reads / Query Trust**: Every `read` (`get` and `list`) checks `resource.data.ownerId == userId` (or `ownerUid`/`invitedEmail == request.auth.token.email.lower()` for invites) plus verified email.

## 2. "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read/write to `/users/{uid}/students/{id}` or `/teacherInvites/{id}`.
2. Unverified email token (`email_verified: false`) attempting create/update on `/users/{uid}`, `/teacherInvites/{id}`, or `/users/{uid}/members/{uid}`.
3. Cross-tenant `get` or `list` by uninvited User B on `/users/{userA_uid}/students`.
4. Uninvited user trying to create `/users/{userA_uid}/members/{userB_uid}` without a matching pending `TeacherInvite`.
5. Teacher trying to escalate role (`role: 'admin'` or `'owner'`) or read/update another teacher's invite.
6. Teacher attempting to modify owner-only `settings` on `/users/{ownerUid}` or delete students/sessions/alerts/objects.
7. Shadow-field injection (`isAdmin: true` or `role: "superadmin"`) in `/users/{uid}`, `/teacherInvites/{id}`, or `/users/{uid}/students/{id}`.
8. Oversized document ID (`id` > 128 chars or containing `/..` or spaces) in path variables.
9. Oversized string payload (`name` > 64 chars or `summary` > 2000 chars) on `create` or `update`.
10. Client-spoofed `createdAt` or `updatedAt` not matching `request.time`.
11. Mutating immutable `ownerId`, `invitedEmail`, or `createdAt` during an `update`, or reopening an `'active'` invite back to `'pending'`.
12. Orphaned `MeasurementSession` or `AlertRecord` pointing to a non-existent `studentId`.

