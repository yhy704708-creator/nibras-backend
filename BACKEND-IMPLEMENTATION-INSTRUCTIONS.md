# Backend Implementation Instructions - Nibras Platform

> Date: 2026-12-10
> Purpose: Complete backend implementation for remaining features

## Priority 1: Subscription Expiry Enforcement

### Current State
- Frontend now tracks `subscription_starts_at` and `subscription_expires_at`
- When payment is approved, 30-day subscription is set
- Backend needs to enforce this server-side

### Required Changes

**1. Add expiry check middleware**
```typescript
// src/middleware/subscriptionCheck.ts
export function checkSubscriptionActive(student: StudentRecord): boolean {
  if (!student.subscription_expires_at) {
    return Boolean(student.subscription_paid); // Legacy support
  }
  const expiresAt = new Date(student.subscription_expires_at);
  return expiresAt > new Date();
}
```

**2. Protect learning/training endpoints**
- `/api/db` queries for lessons, assignments, exams, trainings
- Check subscription before returning data
- Return 403 if subscription expired

**3. Add endpoint to check subscription status**
```typescript
// GET /api/student/subscription-status
// Returns: { active, daysRemaining, expiresAt, startsAt }
```

---

## Priority 2: Device Ban Enforcement

### Current State
- Migration 0009 adds `device_fingerprint` and `is_device_banned` columns
- Frontend UI for banning devices in TeacherPortal

### Required Changes

**1. Capture device fingerprint on login/register**
```typescript
// POST /api/auth/login
// Accept: { phone, password, deviceFingerprint }
// Check if device is banned before allowing login
```

**2. Enforce ban on registration**
```typescript
// POST /api/auth/register
// Accept: { ..., deviceFingerprint }
// If deviceFingerprint is banned, reject registration
```

**3. Add admin endpoint to ban/unban devices**
```typescript
// POST /api/admin/students/:id/ban-device
// POST /api/admin/students/:id/unban-device
```

---

## Priority 3: Audit Log System

### Current State
- Migration 0009 creates `audit_log` table
- Frontend needs UI to display audit log

### Required Changes

**1. Add audit logging to admin actions**
```typescript
// Log these actions:
- Student approval/rejection
- Payment approval/rejection
- Device ban/unban
- Forum post/comment deletion
- Admin account creation/deletion
- Permission changes
```

**2. Add endpoint to retrieve audit log**
```typescript
// GET /api/admin/audit-log
// Returns: Array of audit entries
// Filterable by admin_id, action, date range
```

**3. Implement in all admin endpoints**
```typescript
// Example:
async function approveStudent(studentId: string, adminId: string) {
  // ... approval logic ...
  await logAudit({
    adminId,
    action: 'student_approved',
    targetType: 'student',
    targetId: studentId,
    details: JSON.stringify({ approvedAt: new Date().toISOString() }),
  });
}
```

---

## Priority 4: Monthly Quotas

### Current State
- No quota system exists
- Frontend has AI model catalog

### Required Changes

**1. Add quota tracking table**
```sql
CREATE TABLE IF NOT EXISTS ai_usage (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  tokens_used INTEGER NOT NULL,
  request_count INTEGER DEFAULT 1,
  month_year TEXT NOT NULL, -- Format: YYYY-MM
  created_at TEXT NOT NULL
);

CREATE INDEX idx_ai_usage_student ON ai_usage (student_id, month_year);
```

**2. Add quota checking logic**
```typescript
// Check quota before allowing AI usage
async function canUseAI(studentId: string, modelId: string): Promise<boolean> {
  const currentUsage = await getMonthlyUsage(studentId);
  const quota = getQuotaForPlan(student.subscription_tier);
  return currentUsage < quota.limit;
}
```

**3. Add endpoints**
```typescript
// POST /api/student/ai-usage/record
// Record AI usage (tokens, model, etc.)

// GET /api/student/ai-usage/current
// Get current month usage
```

---

## Priority 5: Forum Comment Limits

### Current State
- No limits on forum comments
- Non-subscribed students should have 2 comments/day limit

### Required Changes

**1. Add comment limit check**
```typescript
async function canPostComment(studentId: string): Promise<boolean> {
  const isSubscribed = await checkSubscriptionActive(studentId);
  if (isSubscribed) return true; // No limit for subscribed
  
  const today = new Date().toISOString().split('T')[0];
  const commentCount = await countCommentsToday(studentId, today);
  return commentCount < 2; // 2 comments/day for non-subscribed
}
```

**2. Enforce in comment creation**
```typescript
// POST /api/forum/comments
// Check limit before creating comment
```

---

## Priority 6: Forum Moderator Assignment

### Current State
- Only super admins can moderate
- Need to assign specific moderators

### Required Changes

**1. Add forum_moderators table**
```sql
CREATE TABLE IF NOT EXISTS forum_moderators (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  assigned_by TEXT NOT NULL,
  permissions TEXT NOT NULL, -- JSON: { canPin, canDelete, canMute }
  scope TEXT NOT NULL, -- 'all' or specific grade_id
  created_at TEXT NOT NULL
);
```

**2. Check moderator permissions**
```typescript
async function canModerateForum(userId: string, action: string): Promise<boolean> {
  const moderator = await getForumModerator(userId);
  if (!moderator) return false;
  const permissions = JSON.parse(moderator.permissions);
  return permissions[action] === true;
}
```

---

## Priority 7: Private Payment Proofs (Future)

### Current State
- Payment proofs stored with public URLs
- Need private storage with signed URLs

### Required Changes (Phase 2)

**1. Move proofs to private storage**
```typescript
// Use R2 private bucket or similar
// Generate signed URLs with expiry
const signedUrl = await generateSignedUrl(proofKey, 3600); // 1 hour
```

**2. Add proof retention policy**
```typescript
// Delete proofs after 7 days or on terminal decision
async function cleanupOldProofs() {
  const oldProofs = await getProofsOlderThan(7);
  for (const proof of oldProofs) {
    await deleteFromStorage(proof.key);
    await deleteProofRecord(proof.id);
  }
}
```

---

## Migration Instructions

### Apply all migrations:
```bash
# Wrangler will auto-apply migrations in order
wrangler deploy

# Or manually:
wrangler d1 execute nibras --file=migrations/0007_student_access_rejection_reason.sql
wrangler d1 execute nibras --file=migrations/0008_subscription_expiry.sql
wrangler d1 execute nibras --file=migrations/0009_device_bans_and_audit.sql
```

### Verify migrations:
```bash
wrangler d1 execute nibras --command="SELECT name FROM sqlite_master WHERE type='table';"
```

---

## Testing Checklist

- [ ] Subscription expiry blocks learning/training access
- [ ] Device ban prevents login/register
- [ ] Audit log records all admin actions
- [ ] AI quota limits enforced
- [ ] Forum comment limits for non-subscribed
- [ ] Forum moderator permissions work
- [ ] All existing tests still pass
- [ ] New tests added for each feature

---

## Notes

- Frontend changes are complete and tested
- Backend needs to implement enforcement (not just tracking)
- All new features should log to audit_log
- Maintain backward compatibility with legacy `subscription_paid` flag
- Use transactions for multi-step operations (payment approval + subscription setup)
