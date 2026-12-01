# Production Deployment & Operations Runbook

This runbook lets an operator deploy, verify, back up, and operate the Vehicle KM Management System (`vehicle-km-system`) from a clean clone without guessing.

> **Safety rule:** Never run `prisma migrate dev`, `prisma migrate reset`, or `prisma db push --force-reset` against production. Always run `prisma migrate deploy` **before** deploying the new application release.

---

## 1. Prerequisites & Vercel Project Configuration

1. **Repository & Toolchain**: Node `>= 22` (see `.nvmrc`), `pnpm >= 12`.
2. **Vercel Project (Monorepo)**:
   - **Root Directory**: `apps/web`
   - **Framework Preset**: `Next.js` (also declared in `apps/web/vercel.json`)
   - **Node.js Version**: `22.x`
   - **Install Command**: `pnpm install --frozen-lockfile` (run from repo root if Vercel does not auto-detect pnpm workspaces)
   - **Build Command**: `pnpm --filter @vkm/web build`
   - **Vercel Cron**: `apps/web/vercel.json` schedules `GET /api/v1/internal/cron/alerts` hourly (`0 * * * *`). Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET` is configured in the project's Environment Variables.
3. **HTTPS Only**:
   - Production runs strictly over HTTPS (Vercel TLS).
   - `apps/web/next.config.ts` emits `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `NODE_ENV=production`.
   - `vkm_session` cookies are set with `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` in production.

---

## 2. Environment Variables (Names Only)

Configure these in **Vercel -> Project Settings -> Environment Variables** (Production):

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Primary Postgres connection string (Prisma Postgres pooled URL) |
| `DIRECT_URL` | Yes | Direct non-pooled Postgres URL used by `prisma migrate deploy` |
| `APP_TIMEZONE` | Yes | IANA timezone for reports & "today" boundaries (default `Asia/Kolkata`) |
| `SESSION_SECRET` | Yes | Random secret (`>= 32` chars) for HMAC rate-limit keys |
| `CRON_SECRET` | Yes | Random secret (`>= 16` chars) protecting `GET /api/v1/internal/cron/alerts` |
| `STORAGE_DRIVER` | Yes | Set to `s3` in production (`local` is for local development only) |
| `S3_ENDPOINT` | Yes (when `s3`) | S3-compatible endpoint URL (e.g. AWS S3, Cloudflare R2, or MinIO) |
| `S3_REGION` | Yes (when `s3`) | Bucket region (e.g. `ap-south-1` or `auto`) |
| `S3_BUCKET` | Yes (when `s3`) | Private bucket name for attachments |
| `S3_ACCESS_KEY_ID` | Yes (when `s3`) | IAM/S3 access key ID scoped to `S3_BUCKET` |
| `S3_SECRET_ACCESS_KEY` | Yes (when `s3`) | IAM/S3 secret access key |
| `ERROR_MONITOR_WEBHOOK_URL` | No | Optional webhook URL receiving JSON payloads (`requestId`, `path`, `name`, `message`, `timestamp`) on unhandled `500` errors |
| `LOG_LEVEL` | No | Pino log level (`info` default; `warn` or `debug` if needed) |

Optional business-rule overrides (see `packages/core/src/config.ts`):
`STALE_TRIP_HOURS`, `ANOMALY_TRIP_KM`, `MILEAGE_PLAUSIBILITY`, `EXPIRY_ALERT_DAYS`, `SERVICE_ALERT_KM`, `RESERVE_KM_TOLERANCE`, `DRIVER_EDIT_WINDOW_HOURS`.

---

## 3. Production Storage (S3-Compatible Bucket)

Files are **never public**. Drivers and admins upload directly via presigned `PUT` URLs (`POST /api/v1/attachments/upload-url`) and view via short-lived presigned `GET` URLs (`GET /api/v1/attachments/:id/url`).

1. **Block Public Access**: Enable **Block all public access** on the bucket.
2. **CORS Configuration**: Allow `PUT`, `GET`, and `HEAD` from your production origin (replace `https://app.example.com` with your Vercel domain):
   ```json
   [
     {
       "AllowedOrigins": ["https://app.example.com"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. **Lifecycle Rules**:
   - **Abort incomplete multipart uploads** after `1` day.
   - **Orphaned / deleted attachments**: Configure a lifecycle rule to expire non-current object versions after `30` days (and transition objects older than `365` days to infrequent-access/glacier if required by retention policy).

---

## 4. Clean-Clone Deployment Procedure (Migrate, Then Deploy)

Run from a clean clone on an operator workstation with production `DATABASE_URL` / `DIRECT_URL` exported in the shell (never committed to `.env`):

```bash
# 1. Clean clone & install
git clone <repo-url> vehicle-km-system
cd vehicle-km-system
pnpm install --frozen-lockfile

# 2. Apply production migrations FIRST (never migrate dev or reset)
pnpm --filter @vkm/db run migrate:deploy

# 3. Verify migration status
pnpm --filter @vkm/db exec prisma migrate status --schema=prisma/schema.prisma
```

4. **Deploy Application**: Push to `main` (or run `vercel --prod` from `apps/web`) so Vercel builds and serves the new release.
5. **MANUAL STOP — Create the First Admin Account**:
   Do **not** pass passwords on the command line. Run the interactive bootstrap script with production `DATABASE_URL` set:
   ```bash
   pnpm db:create-admin
   ```
   Enter the admin `loginId`, display `name`, and a strong password (hidden input). The script hashes the password with `argon2id` and writes a `USER_CREATED` audit row.
6. **Post-Deploy Verification**:
   - Open `https://<your-domain>/login` and sign in as the bootstrap admin.
   - Verify `Strict-Transport-Security`, `Content-Security-Policy`, and `X-Content-Type-Options: nosniff` headers on the response.
   - Test the cron endpoint:
     ```bash
     curl -i -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/v1/internal/cron/alerts
     ```
     Expect `200 OK` with `{ "data": { "evaluatedCount": ..., "createdCount": ..., "resolvedCount": ... } }`.

---

## 5. Backups & Restore Drill

### Enabling Backups (Prisma Postgres / Managed Postgres)
1. Enable **Point-in-Time Recovery (PITR)** and daily automated snapshots in your Prisma Postgres (or managed Postgres) dashboard, with at least `7`–`30` days retention.
2. Verify backup alerts are routed to the operations email/channel.

### One-Time Restore Drill (Human Must Perform Once Before Launch)
1. Create a **staging/scratch database** (or Prisma Postgres branch/restore target) from the latest production snapshot.
2. Point a temporary shell to the **staging** `DATABASE_URL` (never production) and verify schema + data:
   ```bash
   pnpm --filter @vkm/db exec prisma migrate status --schema=prisma/schema.prisma
   ```
3. Run read-only sanity queries (`SELECT COUNT(*) FROM "User"; SELECT COUNT(*) FROM "Trip"; SELECT COUNT(*) FROM "AuditLog";`) and confirm counts match expected production totals.
4. Confirm the `audit_log_no_update_delete` trigger is active on `"AuditLog"`.
5. Destroy the temporary staging database when finished and record the drill date in the team ops log.

---

## 6. Error Monitoring & Structured Logs

- Every API response includes an `X-Request-Id` header.
- `packages/core/src/logger.ts` emits structured Pino JSON logs with `requestId` bound and redacts `password`, `passwordHash`, `token`, `authorization`, and `cookie`.
- When `ERROR_MONITOR_WEBHOOK_URL` is set, unhandled `500` errors post `{ requestId, path, name, message, timestamp }` (without secrets or request bodies) to the webhook.

---

## 7. Operational Procedures

### Rollback
1. **Application rollback**: In **Vercel -> Deployments**, promote the previous known-good deployment (**Instant Rollback**).
2. **Database**: Because production migrations are forward-only (`prisma migrate deploy`), keep new migrations backward-compatible (additive columns/indexes) so a rolled-back app version still runs cleanly. Never edit or delete an already-applied migration.

### Secret Rotation
- **`SESSION_SECRET`**: Set the new `>= 32`-char secret in Vercel and redeploy. Existing sessions remain valid (session tokens are SHA-256 hashed); rate-limit buckets reset under the new HMAC key.
- **`CRON_SECRET`**: Update `CRON_SECRET` in Vercel Environment Variables and redeploy. Verify with `curl -H "Authorization: Bearer $CRON_SECRET" .../api/v1/internal/cron/alerts`.
- **`S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`**: Create a new IAM key pair, update Vercel env vars, redeploy, verify an attachment upload + download, then revoke the old IAM key.

### Create or Disable a User
- **Create user**: Sign in as Admin -> `/admin/drivers` -> **Add user** (or `POST /api/v1/users`). New users receive a temporary password and `mustChangePassword = true`.
- **Disable user**: Admin -> `/admin/drivers` -> **Deactivate** (or `POST /api/v1/users/:id/deactivate`). Blocked if the driver currently has an `ACTIVE` trip; close/admin-close the trip first.
- **Emergency admin bootstrap**: Run `pnpm db:create-admin` interactively against the target database.

### When a Migration Fails
1. **Do not** run `migrate reset` or edit existing files in `packages/db/prisma/migrations/`.
2. Check status:
   ```bash
   pnpm --filter @vkm/db exec prisma migrate status --schema=prisma/schema.prisma
   ```
3. Inspect `_prisma_migrations` in Postgres to see which migration failed and why.
4. If the failed migration left no partial DDL changes, fix the root cause (e.g., lock contention or missing permission), mark the failed attempt rolled back:
   ```bash
   pnpm --filter @vkm/db exec prisma migrate resolve --rolled-back <migration_name> --schema=prisma/schema.prisma
   ```
   and re-run `pnpm --filter @vkm/db run migrate:deploy`.
5. If DDL changes were partially applied manually, finish applying them cleanly, mark it applied with `--applied <migration_name>`, and add a new forward migration for any follow-up changes.
