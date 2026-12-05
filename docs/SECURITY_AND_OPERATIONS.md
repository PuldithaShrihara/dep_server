# Security, Credential Rotation, Storage & Recovery Guide

## 1. Exposed Credentials & Required Manual Rotation Procedure (Phase 1.2)
Previous versions of the repository contained hardcoded default admin credentials in `server/utils/seedDefaultUsers.js` and legacy documentation (`server/AUTHENTICATION_SUMMARY.md`). Those hardcoded password overwrites have been removed from runtime startup.

**Manual Production Rotation Checklist (Do NOT commit secrets to git):**
1. **Rotate Default Admin Passwords**: Log into the deployed system as each existing administrator account (`sadmin`, `sysadmin`, or any legacy seeded account) and change the password via **Profile & Security → Change Password** (enforces 8+ chars, uppercase, lowercase, number, special character). Changing the password automatically increments `tokenVersion` and revokes all older sessions.
2. **Rotate `JWT_SECRET`**: Generate a new 64-byte random hex secret (`node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`), set it in Render Environment Variables, and redeploy. All users will be required to sign in again.
3. **Rotate MongoDB Atlas Credentials**: Create a new database user in MongoDB Atlas with least-privilege `readWrite` permissions on the target database, update `MONGO_URI` in Render Environment Variables, verify `/api/ready` returns `200 ready`, and then revoke the old database user.
4. **Configure `ALLOWED_ORIGINS`**: Set `ALLOWED_ORIGINS=https://your-frontend.onrender.com` in Render to restrict CORS strictly to trusted frontend origins.
5. **Remove/Disable Legacy Seed Scripts**: Avoid running legacy root helper scripts (`createAllUsers.js`, `seedUser.js`, `showCredentials.js`) against production.

## 2. Persistent File Storage on Render (Phase 1.7)
Render Web Services use an ephemeral filesystem by default — files uploaded to `server/uploads` are lost on redeploy unless persistent storage is attached.
- **Option A (Render Persistent Disk)**: Mount a Render Persistent Disk (e.g., `/var/data/uploads`) and set `UPLOAD_STORAGE_DIR=/var/data/uploads`.
- **Option B (External Object Storage)**: Set `STORAGE_PROVIDER=s3` (with `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) or `STORAGE_PROVIDER=cloudinary` (`CLOUDINARY_URL`).
- Confidential HR/employee documents are stored outside `/uploads/products` and served exclusively via authenticated, permission-checked `GET /api/files/:id/download`.

## 3. Reliable Scheduled Automation on Render (Phase 3.1)
Because Render Web Services can restart, sleep, or scale horizontally, do not rely solely on in-process timers in production:
- Configure a **Render Cron Job** (e.g., hourly `0 * * * *`) to call:
  `POST https://<your-api>/api/automation/trigger` with header `x-automation-secret: <AUTOMATION_WEBHOOK_SECRET>`.
- Every scheduled job uses a database-backed `AutomationRun` idempotency key (`jobKey + periodKey`) to prevent duplicate execution across restarts or multiple instances.

## 4. Backup, Restoration & Rollback Procedures (Phase 1.10)
- **Automated MongoDB Backups**: Enable MongoDB Atlas Continuous Cloud Backup / Daily Snapshots in Atlas Console.
- **Logical Export Snapshot**:
  ```bash
  node server/scripts/backupDatabase.js --out=./backups/snapshot-YYYY-MM-DD
  ```
- **Safe Non-Destructive Restore (Dry-Run First)**:
  ```bash
  node server/scripts/backupDatabase.js --restore=./backups/snapshot-YYYY-MM-DD --dry-run
  node server/scripts/backupDatabase.js --restore=./backups/snapshot-YYYY-MM-DD --apply
  ```
- **Database Migration Dry-Run & Rollback**:
  ```bash
  node server/migrations/migrateRunner.js --dry-run
  node server/migrations/migrateRunner.js --apply
  node server/migrations/migrateRunner.js --rollback --apply
  ```
- **Health & Readiness Endpoints**:
  - Liveness: `GET /api/health`
  - Readiness (DB + Storage + Email): `GET /api/ready`
