# SONARA Firestore Security Specification

## Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`/themes/{themeId}`, `/eqProfiles/{profileId}`, `/collections/{collectionId}`) belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Subcollection documents must carry an immutable `ownerId` equal to both `userId` and `request.auth.uid`, and parent user document `/users/{userId}` must exist (Master Gate).
3. All document IDs must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. All strings and arrays have strict size caps to prevent resource exhaustion.
5. `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on both creation and update.
6. No arbitrary shadow fields are accepted (`hasOnly` on create and `affectedKeys().hasOnly(...)` on update).

## Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read**: `GET /users/alice` with `auth == null`.
2. **Cross-user profile read**: `GET /users/alice` as `bob`.
3. **Unverified email write**: `CREATE /users/bob` with `email_verified: false`.
4. **UID spoofing**: `CREATE /users/alice` as `bob` with `{ uid: "alice" }`.
5. **Shadow field injection**: `UPDATE /users/alice` adding `{ isAdmin: true }`.
6. **ID poisoning**: `CREATE /users/alice/themes/<200-char-junk>` with invalid characters.
7. **Orphaned subcollection write**: `CREATE /users/alice/themes/t1` before `/users/alice` exists.
8. **Immutable timestamp tampering**: `UPDATE /users/alice` modifying `createdAt`.
9. **Client-forged timestamp**: `CREATE /users/alice/themes/t1` with past `createdAt != request.time`.
10. **Invalid hex color poisoning**: `CREATE /users/alice/themes/t1` with `accentColor: "javascript:alert(1)"`.
11. **Array overflow**: `CREATE /users/alice/collections/c1` with 101 `trackIds`.
12. **EQ out-of-bounds value**: `CREATE /users/alice/eqProfiles/eq1` with `bass: 999` or wrong `bands.size()`.
