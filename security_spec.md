# GAMERECHARGES · Phase 0 Payload-First Security Specification

## 1. Data Invariants & Master Source of Truth
- **Master Admin Authority**: Only verified users (`request.auth.token.email_verified == true`) matching the bootstrapped administrator email (`zjosejhoel@gmail.com`) or existing in `/admins/{uid}` have administrative privileges.
- **PII Split Collection Isolation (Pillar 6)**: User data is split across `/cloud_users_public/{userDocId}` (nick, role, credits, gamerPoints, isVip, blocked) and `/cloud_users_private/{userDocId}` (email, whatsapp, passwordHash). Both require `ownerId == request.auth.uid` and `isAdmin()` for writes, and `/cloud_users_private` strictly restricts reads to `existing().ownerId == request.auth.uid && isAdmin()` so non-owners/non-admins can never read PII.
- **Strict Key & Size Enforcement (Pillars 2 & 3)**: Every collection enforces `keys().hasAll(...)` and `keys().hasOnly(...)` inside a standalone `isValid[Entity]()` helper called on both `create` and `update`. All string fields have `.size()` boundaries and IDs match `^[a-zA-Z0-9_\-]+$`.
- **Temporal & Immutable Integrity**: `createdAt` must equal `request.time` on creation and remain immutable (`incoming().createdAt == existing().createdAt`) on update; `updatedAt` must equal `request.time` on every write.
- **Secure List Queries (Pillar 8)**: Every `allow list` rule evaluates `existing().ownerId == request.auth.uid` without any `get()` or `exists()` calls inside `list`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on `/cloud_backups`**: Includes unauthorized field `"isSuperAdmin": true` -> Rejected by `hasOnly()`.
2. **Email Spoofing (`email_verified: false`)**: Attacker sets `email: "zjosejhoel@gmail.com"` with `email_verified: false` -> Rejected by `isSignedIn()`.
3. **Owner Spoofing (`ownerId != request.auth.uid`)**: Attacker attempts to create `/catalog_items/item-1` with `ownerId: "victim-uid"` -> Rejected by `data.ownerId == request.auth.uid`.
4. **ID Poisoning (>128 chars or special chars)**: Document ID contains spaces/slashes or 1500 chars -> Rejected by `isValidId()`.
5. **PII Leak Attempt on `/cloud_users_private`**: Authenticated non-owner attempts `get` or `list` on `/cloud_users_private/usr-1` -> Rejected by `existing().ownerId == request.auth.uid && isAdmin()`.
6. **Unbounded String / Value Poisoning**: `priceBs` set to `-50` or string `"100"` in `/catalog_items` -> Rejected by `data.priceBs is number && data.priceBs > 0 && data.priceBs <= 100000`.
7. **Immutable `createdAt` Tampering**: Update payload modifies `createdAt` -> Rejected by `incoming().createdAt == existing().createdAt`.
8. **Client-Spoofed `updatedAt` Timestamp**: Update payload passes past/future timestamp instead of `request.time` -> Rejected by `incoming().updatedAt == request.time`.
9. **Terminal State Bypass on `/cloud_orders`**: Non-admin tries to mutate an order already in `status == 'aprobado'` -> Rejected by `existing().status != 'aprobado' || isAdmin()`.
10. **Terminal State Bypass on `/cloud_gift_codes`**: Non-admin tries to revert a gift code from `status == 'canjeado'` to `'activo'` -> Rejected by `existing().status != 'canjeado' || isAdmin()`.
11. **Self-Assigned Admin Creation in `/admins`**: Non-bootstrapped user attempts to create `/admins/{uid}` -> Rejected by `isBootstrappedAdmin()`.
12. **Blanket List Query Scraping**: Client attempts `getDocs(collection(db, 'cloud_orders'))` without `where('ownerId', '==', uid)` -> Rejected by `allow list: if isSignedIn() && existing().ownerId == request.auth.uid`.
