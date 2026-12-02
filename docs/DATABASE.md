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
```

---

## 2. Security, RLS & Column Privilege Design

Every table in `public` and `storage` has **Row Level Security enabled**. In addition, Postgres `REVOKE ALL` + explicit column `GRANT`s protect encrypted secrets even against a compromised browser session querying PostgREST directly:

| Table | `anon` Access | `authenticated` Access | `service_role` Access |
| :--- | :--- | :--- | :--- |
| `public.profiles` | None | `SELECT` non-secret columns (`id`, `email`, `full_name`, `avatar_url`, `gemini_api_key_hint`, `gemini_api_key_updated_at`, timestamps); `UPDATE` (`full_name`, `avatar_url`, `updated_at`) where `auth.uid() = id` | Full access (writes `gemini_api_key_encrypted`) |
| `public.social_accounts` | None | `SELECT` non-secret columns (`PUBLIC_CHANNEL_COLUMNS`, excluding `encrypted_*_token`); `UPDATE` (`is_active`, `account_name`, `account_avatar_url`, `platform_metadata`, `updated_at`); `DELETE` where `auth.uid() = user_id` | Full access (OAuth upserts & token reads/refreshes) |
| `public.video_drafts` | None | `ALL` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) scoped strictly to `auth.uid() = user_id` | Full access |
| `public.publish_tasks` | None | `ALL` scoped to `auth.uid() = user_id` + protected by `trg_publish_tasks_tenant_integrity` trigger | Full access (background workers & RPC claims) |
| `public.rate_limit_buckets` | None | None (`REVOKE ALL` + RLS enabled with no client policies) | Full access via `check_rate_limit()` |

### Integrity Trigger (`trg_publish_tasks_tenant_integrity`)
Runs `BEFORE INSERT OR UPDATE` on `public.publish_tasks` via `enforce_publish_task_tenant_integrity()`:
1. Rejects `social_account_id` unless owned by `NEW.user_id`.
2. Rejects `draft_id` unless owned by `NEW.user_id`.
3. Rejects `storage_path` unless strictly formatted as `{user_id}/{folder}/{filename}` without `..` or `\`.
4. Rejects `hosted_video_url` unless it uses `https://`, has no embedded credentials (`@`), and does not target `localhost`, `.local`/`.internal`/`.localhost`, or RFC1918/loopback/link-local/CGNAT IP literals.
5. Rejects `platform_video_url` if non-empty and not `http://` or `https://`.

---

## 3. Database Functions & Cron Jobs

| Function | Privilege | Schedule / Caller | Purpose |
| :--- | :--- | :--- | :--- |
| `handle_new_user()` | Trigger only (`PUBLIC/anon/authenticated` revoked) | `AFTER INSERT OR UPDATE ON auth.users` | Syncs user profile row into `public.profiles` |
| `enforce_publish_task_tenant_integrity()` | Trigger only (`PUBLIC/anon/authenticated` revoked) | `BEFORE INSERT OR UPDATE ON public.publish_tasks` | Enforces cross-tenant & URL/path safety invariants |
| `check_rate_limit(text, int, int)` | `service_role` only | `src/lib/rate-limit.ts` | Atomic fixed-window counter in `rate_limit_buckets` |
| `claim_due_instagram_initiate_tasks(int)` | `service_role` only | `/api/workers/instagram/initiate` | `FOR UPDATE SKIP LOCKED` claim of due Instagram tasks |
| `claim_due_instagram_publish_tasks(int)` | `service_role` only | `/api/workers/instagram/publish` | `FOR UPDATE SKIP LOCKED` claim of `processing` containers |
| `dispatch_due_instagram_jobs()` | `service_role` only | `pg_cron` every minute (`* * * * *`) | Reads Vault `cron_secret` & `app_base_url`, calls worker webhooks via `net.http_post` |
| `dispatch_storage_cleanup_job()` | `service_role` only | `pg_cron` daily (`30 3 * * *`) | Invokes `/api/workers/storage/cleanup` |
| *Inline SQL GC* | `postgres` cron | `pg_cron` hourly (`15 * * * *`) (`social_hub_rate_limit_gc`) | Purges expired rows (`window_start < NOW() - INTERVAL '1 day'`) |

---

## 4. Storage Configuration (`scheduled-videos`)
- **Visibility:** Private (`public = false`)
- **Size ceiling:** `1073741824` bytes (`1 GB`) — UI warns when files `> 50 MB` on Supabase Free tier and routes large Reels through Hosted HTTPS URLs.
- **Allowed MIME types:** `video/mp4`, `video/quicktime`, `video/webm`.
- **Object RLS Policies:** `authenticated` users can `INSERT`, `SELECT`, and `DELETE` objects only under folder prefix `(storage.foldername(name))[1] = auth.uid()::text`.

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
