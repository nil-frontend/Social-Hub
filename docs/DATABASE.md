# Database Architecture & Schema Reference

Social-Hub uses **Supabase PostgreSQL** (`public` and `storage` schemas) with Row Level Security (RLS), column-level privilege restrictions, integrity triggers, `pg_cron` job scheduling, `pg_net` async HTTP dispatch, and Supabase Vault secrets.

> **Complete Production Replica Script:** [full_production_schema.sql](./database/full_production_schema.sql) recreates the entire production database cleanly from scratch (verified 1-to-1 against live Postgres columns, constraints, indexes, triggers, functions, RLS policies, column grants, storage bucket policies, and cron jobs).

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "on_auth_user_created trigger"
    PROFILES ||--o{ SOCIAL_ACCOUNTS : "user_id (CASCADE)"
    PROFILES ||--o{ VIDEO_DRAFTS : "user_id (CASCADE)"
    PROFILES ||--o{ PUBLISH_TASKS : "user_id (CASCADE)"
    VIDEO_DRAFTS ||--o{ PUBLISH_TASKS : "draft_id (SET NULL)"
    SOCIAL_ACCOUNTS ||--o{ PUBLISH_TASKS : "social_account_id (CASCADE)"

    PROFILES {
        uuid id PK
        text email
        text full_name
        text avatar_url
        text role "user | admin"
        text approval_status "pending | approved | rejected | suspended"
        timestamptz email_confirmed_at
        timestamptz access_starts_at
        timestamptz access_expires_at
        text restriction_reason
        uuid approved_by FK "service_role ONLY"
        timestamptz approved_at
        timestamptz dpdp_consent_at
        text dpdp_consent_version
        text gemini_api_key_encrypted "service_role ONLY"
        text gemini_api_key_hint
        timestamptz gemini_api_key_updated_at
        timestamptz created_at
        timestamptz updated_at
    }

    SOCIAL_ACCOUNTS {
        uuid id PK
        uuid user_id FK
        text platform "youtube | facebook | instagram"
        text platform_account_id
        text account_name
        text account_avatar_url
        text encrypted_access_token "service_role ONLY"
        text encrypted_refresh_token "service_role ONLY"
        timestamptz token_expires_at
        jsonb platform_metadata
        boolean is_active
        timestamptz connected_at
        timestamptz updated_at
    }

    VIDEO_DRAFTS {
        uuid id PK
        uuid user_id FK
        uuid batch_id "nullable bulk-upload group"
        text draft_type "single | batch"
        jsonb batch_payload
        text title
        text description
        text[] tags
        text category_id
        text privacy_status "public | unlisted | private"
        boolean made_for_kids
        timestamptz scheduled_publish_at
        text thumbnail_url
        text original_filename
        bigint file_size_bytes
        timestamptz created_at
        timestamptz updated_at
    }

    PUBLISH_TASKS {
        uuid id PK
        uuid user_id FK
        uuid draft_id FK
        uuid social_account_id FK
        text status "pending | scheduled | uploading | processing | published | failed | cancelled"
        int progress_percent "0..100"
        text platform_video_id
        text platform_video_url
        text error_message
        text error_code
        text error_stage
        jsonb error_details
        text storage_path
        text hosted_video_url
        text container_id
        text caption
        timestamptz scheduled_publish_at
        int retry_count
        timestamptz next_retry_at
        timestamptz started_at
        timestamptz completed_at
        timestamptz created_at
    }

    RATE_LIMIT_BUCKETS {
        text bucket_key PK "scope:identifier"
        timestamptz window_start
        int request_count
    }

    INSTAGRAM_TESTER_REQUESTS {
        uuid id PK
        uuid user_id FK
        text instagram_username
        text submitted_input
        text status "pending_admin | invite_sent | connected | rejected"
        text admin_note
        timestamptz invited_at
        timestamptz connected_at
        uuid reviewed_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    FACEBOOK_TESTER_REQUESTS {
        uuid id PK
        uuid user_id FK
        text facebook_profile_id
        text submitted_input
        text status "pending_admin | invite_sent | connected | rejected"
        text admin_note
        timestamptz invited_at
        timestamptz connected_at
        uuid reviewed_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    ADMIN_AUDIT_LOGS {
        uuid id PK
        uuid admin_id FK
        text action
        uuid target_user_id FK
        uuid target_request_id FK
        uuid target_report_id FK
        jsonb details
        timestamptz created_at
    }

    ERROR_REPORTS {
        uuid id PK
        uuid user_id FK
        text report_type "bug | feature"
        uuid task_id FK
        text platform
        text channel_name
        text route
        text error_code
        text title
        text error_summary
        text user_note
        jsonb diagnostic_payload
        text status "open | investigating | planned | resolved"
        text admin_note
        uuid resolved_by FK
        timestamptz resolved_at
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 2. Security, RLS & Column Privilege Design

Every table in `public` and `storage` has **Row Level Security enabled**. In addition, Postgres `REVOKE ALL` + explicit column `GRANT`s protect encrypted secrets even against a compromised browser session querying PostgREST directly:

| Table | `anon` Access | `authenticated` Access | `service_role` Access |
| :--- | :--- | :--- | :--- |
| `public.profiles` | None | `SELECT` non-secret columns (`id`, `email`, `full_name`, `avatar_url`, `role`, `approval_status`, `email_confirmed_at`, `access_starts_at`, `access_expires_at`, `restriction_reason`, `approved_at`, `dpdp_consent_at`, `dpdp_consent_version`, `gemini_api_key_hint`, `gemini_api_key_updated_at`, timestamps); `UPDATE` (`full_name`, `avatar_url`, `updated_at`) where `auth.uid() = id` | Full access (admin approvals, consent backfill, key encryption) |
| `public.social_accounts` | None | `SELECT` non-secret columns (`PUBLIC_CHANNEL_COLUMNS`, excluding `encrypted_*_token`); `UPDATE` (`is_active`, `account_name`, `account_avatar_url`, `platform_metadata`, `updated_at`); `DELETE` where `auth.uid() = user_id` and `current_user_access_allowed()` | Full access (OAuth upserts & token reads/refreshes) |
| `public.video_drafts` | None | `ALL` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) scoped strictly to `auth.uid() = user_id` and `current_user_access_allowed()` | Full access |
| `public.publish_tasks` | None | `ALL` scoped to `auth.uid() = user_id` and `current_user_access_allowed()`, protected by `trg_publish_tasks_tenant_integrity` trigger | Full access (background workers & RPC claims) |
| `public.instagram_tester_requests` | None | `SELECT` own rows; `INSERT` restricted (`user_id, instagram_username, submitted_input`, `status = 'pending_admin'`); `DELETE` own `'pending_admin'` rows only when `current_user_access_allowed()` | Full access (admin invite/reject & OAuth sync) |
| `public.facebook_tester_requests` | None | `SELECT` own rows (excl. `reviewed_by`); `INSERT` restricted (`user_id, facebook_profile_id, submitted_input`, `status = 'pending_admin'`); `DELETE` own `'pending_admin'` rows only when `current_user_access_allowed()` | Full access (admin invite/connect/reject & OAuth `/me` sync) |
| `public.error_reports` | None | `SELECT` own rows; `INSERT` own rows (`status = 'open'`) when `current_user_access_allowed()` | Full access (admin triage status & replies) |
| `public.admin_audit_logs` | None | None (`REVOKE ALL` + RLS enabled with no client policies) | Full access (`admin.ts` audit trail) |
| `public.rate_limit_buckets` | None | None (`REVOKE ALL` + RLS enabled with no client policies) | Full access via `check_rate_limit()` |
| `public.mcp_api_tokens` | None | `SELECT` (safe cols only — `token_hash` revoked) | Full access; verified via `verify_mcp_api_token()` |
| `public.mcp_audit_logs` | None | None (`REVOKE ALL` + RLS enabled) | Full access (90d redacted MCP audit trail; anonymized on delete) |
| `public.mcp_oauth_clients` | None | None (`REVOKE ALL` + RLS enabled) | Full access (OAuth 2.1 dynamic public clients) |
| `public.mcp_oauth_codes` | None | None (`REVOKE ALL` + RLS enabled) | Full access (single-use 5m hashed PKCE `S256` codes) |

### Integrity Trigger (`trg_publish_tasks_tenant_integrity`)
Runs `BEFORE INSERT OR UPDATE` on `public.publish_tasks` via `enforce_publish_task_tenant_integrity()`:
1. Rejects `social_account_id` unless owned by `NEW.user_id`.
2. Rejects `draft_id` unless owned by `NEW.user_id`.
3. Rejects `storage_path` unless strictly formatted as `{user_id}/{folder}/{filename}` without `..` or `\`.
4. Rejects `hosted_video_url` unless it uses `https://`, has no embedded credentials (`@`), and does not target `localhost`, `.local`/`.internal`/`.localhost`, or RFC1918/loopback/link-local/CGNAT IP literals.
5. Rejects `platform_video_url` if non-empty and not `http://` or `https://`.
6. For non-`service_role` sessions, blocks reopening terminal `'cancelled'` or already-released `'published'` rows (allowing `'published' -> 'cancelled'` only when `OLD.scheduled_publish_at > NOW()`), blocks reopening `'failed'` rows outside incrementing `retry_count` (`< 10`), prevents downward `retry_count` edits, and rejects backdated `scheduled_publish_at` (`< NOW() - 1m`).

---

## 3. Database Functions & Cron Jobs

| Function | Privilege | Schedule / Caller | Purpose |
| :--- | :--- | :--- | :--- |
| `handle_new_user()` | Trigger only (`PUBLIC/anon/authenticated` revoked) | `AFTER INSERT OR UPDATE ON auth.users` | Syncs user profile row & `email_confirmed_at` into `public.profiles` |
| `enforce_publish_task_tenant_integrity()` | Trigger only (`PUBLIC/anon/authenticated` revoked) | `BEFORE INSERT OR UPDATE ON public.publish_tasks` | Enforces cross-tenant & URL/path safety invariants |
| `is_user_access_allowed(uuid)` | `service_role` only (`SECURITY DEFINER`) | Claim RPCs & background jobs | Verifies confirmed email, `'approved'` status, and `[access_starts_at, access_expires_at]` UTC bounds |
| `current_user_access_allowed()` | `authenticated`, `service_role` (`SECURITY INVOKER`) | RLS policies | Gates PostgREST/client DB & Storage access to approved, active-window users |
| `check_rate_limit(text, int, int)` | `service_role` only | `src/lib/rate-limit.ts` | Atomic fixed-window counter in `rate_limit_buckets` |
| `verify_mcp_api_token(text)` | `service_role` only (`SECURITY DEFINER`) | `src/lib/mcp/auth.ts` | Atomic SHA-256 token lookup enforcing non-revoked, non-expired, and live `is_user_access_allowed(user_id)` |
| `claim_due_instagram_initiate_tasks(int)` | `service_role` only | `/api/workers/instagram/initiate` | `FOR UPDATE SKIP LOCKED` round-robin (`ROW_NUMBER()` per tenant) claim of due Instagram tasks for active allowed users |
| `claim_due_instagram_publish_tasks(int)` | `service_role` only | `/api/workers/instagram/publish` | `FOR UPDATE SKIP LOCKED` claim of `processing` containers for active allowed users |
| `dispatch_due_instagram_jobs()` | `service_role` only | `pg_cron` every minute (`* * * * *`) | Reads Vault `cron_secret` & `app_base_url`, calls worker webhooks via `net.http_post` for allowed users |
| `dispatch_storage_cleanup_job()` | `service_role` only | `pg_cron` daily (`30 3 * * *`) | Invokes `/api/workers/storage/cleanup` |
| *Inline SQL GC* | `postgres` cron | `pg_cron` hourly (`15 * * * *`) (`social_hub_rate_limit_gc`) | Purges expired rows (`window_start < NOW() - INTERVAL '1 day'`) |

---

## 4. Storage Configuration (`scheduled-videos`)
- **Visibility:** Private (`public = false`)
- **Size ceiling:** `1073741824` bytes (`1 GB`) — UI warns when files `> 50 MB` on Supabase Free tier and routes large Reels through Hosted HTTPS URLs.
- **Allowed MIME types:** `video/mp4`, `video/quicktime`, `video/webm`.
- **Object RLS Policies:** `authenticated` users can `INSERT`, `SELECT`, and `DELETE` objects only under folder prefix `(storage.foldername(name))[1] = auth.uid()::text` AND `public.current_user_access_allowed()`.

---

## 5. Migration History (`supabase/migrations/`)

| Migration | Summary |
| :--- | :--- |
| [20261122000000_initial_schema.sql](../supabase/migrations/20261122000000_initial_schema.sql) | Core tables (`profiles`, `social_accounts`, `video_drafts`, `publish_tasks`), signup trigger, indexes & base RLS |
| [20261201000000_instagram_scheduler.sql](../supabase/migrations/20261201000000_instagram_scheduler.sql) | Scheduler columns, `scheduled-videos` bucket, atomic claim RPCs, `pg_cron` + `pg_net` dispatchers |
| [20261201110000_user_gemini_settings.sql](../supabase/migrations/20261201110000_user_gemini_settings.sql) | Adds `gemini_api_key_encrypted`, `gemini_api_key_hint`, and `gemini_api_key_updated_at` to `profiles` |
| [20261201120000_hosted_video_url.sql](../supabase/migrations/20261201120000_hosted_video_url.sql) | Adds `hosted_video_url` column & updates Instagram claim/dispatch functions for >50 MB URLs |
| [20261201130000_security_and_ratelimit.sql](../supabase/migrations/20261201130000_security_and_ratelimit.sql) | `rate_limit_buckets`, `check_rate_limit` RPC, locked `search_path` + `service_role` grants, tenant integrity trigger |
| [20261201140000_privilege_and_rls_lockdown.sql](../supabase/migrations/20261201140000_privilege_and_rls_lockdown.sql) | Table-level `REVOKE ALL` + safe-column `GRANT`s, trigger function privilege revocations, stricter URL trigger rules |
| [20261208000000_admin_approval_and_ig_tester_queue.sql](../supabase/migrations/20261208000000_admin_approval_and_ig_tester_queue.sql) | User approval/date-window columns (`profiles`), `instagram_tester_requests`, `admin_audit_logs`, worker access checks & admin RLS gates |
| [20261208000001_current_user_access_invoker.sql](../supabase/migrations/20261208000001_current_user_access_invoker.sql) | Hardens `current_user_access_allowed()` as `SECURITY INVOKER` |
| [20261209000000_batch_drafts_support.sql](../supabase/migrations/20261209000000_batch_drafts_support.sql) | Adds `draft_type` (`single \| batch`), `batch_payload` (`JSONB`), and batch draft lookup index on `video_drafts` |
| [20261213000000_security_audit_hardening.sql](../supabase/migrations/20261213000000_security_audit_hardening.sql) | Adds `dpdp_consent_at` & `dpdp_consent_version` on `profiles` + trigger sync, enforces publish-task lifecycle/retry/schedule guards inside Postgres, and adds multi-tenant round-robin fairness to Instagram task claiming |
| [20261213010000_trigger_calendar_compat.sql](../supabase/migrations/20261213010000_trigger_calendar_compat.sql) | Allows cancelling legacy future-scheduled (`published` with `scheduled_publish_at > NOW()`) tasks in Calendar while blocking terminal reopening |
| [20261219000000_video_drafts_batch_id.sql](../supabase/migrations/20261219000000_video_drafts_batch_id.sql) | Adds nullable `batch_id UUID` column + partial index `idx_video_drafts_user_batch_id` on `video_drafts` for deterministic Bulk Scheduled Uploads grouping |
| [20261220000000_mcp_tokens_and_audit.sql](../supabase/migrations/20261220000000_mcp_tokens_and_audit.sql) | Adds `mcp_api_tokens` (SHA-256 hash revoked from client reads, mandatory expiry `<= 365d`), `mcp_audit_logs` (`service_role` only), and `verify_mcp_api_token()` RPC |
| [20261221000000_mcp_oauth.sql](../supabase/migrations/20261221000000_mcp_oauth.sql) | Adds `service_role`-only `mcp_oauth_clients` and `mcp_oauth_codes` (mandatory PKCE `S256`, 5m single-use hashed codes) for RFC 9728 / OAuth 2.1 discovery |
| [20261221010000_mcp_oauth_redirect_uris_limit.sql](../supabase/migrations/20261221010000_mcp_oauth_redirect_uris_limit.sql) | Relaxes `mcp_oauth_clients.redirect_uris` cap from `1..5` to `1..10` for RFC 7591 DCR interoperability (e.g., Gemini callbacks) |
| [20261226000000_facebook_tester_requests.sql](../supabase/migrations/20261226000000_facebook_tester_requests.sql) | Adds `public.facebook_tester_requests` with strict RLS, column-level least-privilege grants, partial unique active index, and admin approval statuses |

> **Note (Phase 19 replica parity):** `public.error_reports`, `admin_audit_logs.target_report_id`, `publish_tasks.error_{code,stage,details}`, and the `next_retry_at` claim/dispatch filters live in [full_production_schema.sql](./database/full_production_schema.sql) and live production, but were applied directly without a standalone file in `supabase/migrations/`. Always bootstrap fresh databases from `docs/database/full_production_schema.sql`.

---

## 6. Recreating Production from Scratch

1. Create a new Supabase project and open **SQL Editor**.
2. Paste and execute the full contents of [full_production_schema.sql](./database/full_production_schema.sql).
3. Add the two required Vault secrets so `pg_cron` can call your Next.js workers securely:
   ```sql
   SELECT vault.create_secret('<YOUR_CRON_SECRET>', 'cron_secret');
   SELECT vault.create_secret('https://your-production-domain.com', 'app_base_url');
   ```
4. Enable **Leaked Password Protection** in **Supabase Dashboard → Authentication → Settings**.
