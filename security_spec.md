# SMART CBT — Security Specification & Dirty Dozen Threat Tests

## 1. Data Invariants
1. **Default Deny**: All unmatched Firestore paths are denied read and write (`allow read, write: if false;`).
2. **Verified Teacher / Admin Identity**: Every write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation (`users`)**: User profile records containing email, NIP, and phone are readable only by the document owner (`request.auth.uid == userId`) or a verified Admin.
4. **No Self-Escalation**: Non-admin users cannot set `role: "admin"` or mutate their own `role` or `isActive` flags.
5. **Answer Key Isolation (`questionBanks`)**: Bank soal documents containing answer keys and rubrics are readable and writable exclusively by authenticated teachers/admins—never exposed to unauthenticated clients or students.
6. **Referential Integrity**: Creating a `student` requires an existing `classes/{classId}` document; creating an `exam` requires existing `subjects/{subjectId}` and `classes/{classId}` documents.
7. **Immutable Audit Logs**: `auditLogs` are strictly append-only (no `update` or `delete` allowed even by teachers).
8. **Temporal & Ownership Integrity**: Every `create` enforces `createdAt == request.time`, `updatedAt == request.time`, and `ownerId == request.auth.uid`; every `update` enforces `createdAt == existing.createdAt`, `ownerId == existing.ownerId`, and `updatedAt == request.time`.
9. **Path Variable & Payload Size Hardening**: Every single-document operation validates `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) and every string field enforces explicit `.size()` bounds.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Question Bank Leak**: `GET /questionBanks/q1` with `auth = null`.
2. **Unverified Email Spoofing Admin**: `WRITE /classes/c1` with `auth.token.email = "ErlinBiki30@gmail.com"` and `email_verified = false`.
3. **Self-Role Escalation on Registration**: `CREATE /users/u2` with `role: "admin"` by non-admin user `u2`.
4. **Privilege Escalation via Profile Update**: `UPDATE /users/u2` changing `role` from `"teacher"` to `"admin"`.
5. **Shadow Ghost Field Injection**: `CREATE /students/s1` including unauthorized field `isExempt: true`.
6. **Orphan Student Creation**: `CREATE /students/s1` referencing non-existent `classId: "ghost_class_999"`.
7. **ID Poisoning / Denial of Wallet**: `CREATE /classes/../../malicious$$$...` (invalid characters or > 128 chars).
8. **Backdated Timestamp Tampering**: `CREATE /classes/c1` with client-supplied `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Ownership Hijack on Update**: `UPDATE /subjects/sub1` mutating `ownerId` to another UID.
10. **Audit Log Tampering**: `DELETE /auditLogs/a1` or `UPDATE /auditLogs/a1` attempting to erase history.
11. **Terminal State Bypass on Completed Exam**: `UPDATE /exams/e1` (non-admin) mutating `status: "completed"` back to `"active"`.
12. **PII Blanket Read**: `GET /users/adminUid` by a non-owner teacher UID.
