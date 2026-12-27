import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import cp from "node:child_process";

const ROOT = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function listTsFiles(dirRel) {
  const full = path.join(ROOT, dirRel);
  if (!fs.existsSync(full)) return [];
  const results = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const childRel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFiles(childRel));
    } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) {
      results.push(childRel);
    }
  }
  return results;
}

const MCP_FILES = [
  ...listTsFiles("src/lib/mcp"),
  ...listTsFiles("src/app/api/mcp"),
  ...listTsFiles("src/app/api/oauth/mcp"),
  ...listTsFiles("src/app/.well-known"),
  "src/app/actions/mcp-oauth.ts",
  "src/app/actions/mcp-tokens.ts",
  "src/lib/storage/create-signed-upload.ts",
  "src/lib/storage/probe-hosted-url.ts",
].filter((p) => fs.existsSync(path.join(ROOT, p)));

test("MCP token format regex and SHA-256 digest contract", () => {
  const tokenRegex = /^sh_mcp_[A-Za-z0-9_-]{43}$/;
  const validToken = `sh_mcp_${crypto.randomBytes(32).toString("base64url")}`;
  assert.equal(tokenRegex.test(validToken), true);
  assert.equal(validToken.length, 50);

  for (const bad of [
    "",
    "sh_mcp_short",
    `sh_mcp_${"A".repeat(42)}`,
    `sh_mcp_${"A".repeat(44)}`,
    `sk_live_${"A".repeat(43)}`,
    `sh_mcp_${"A".repeat(42)} `,
  ]) {
    assert.equal(tokenRegex.test(bad), false, `expected reject for ${bad}`);
  }

  const hash = crypto.createHash("sha256").update(validToken, "utf8").digest("hex");
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test("OAuth 2.1 PKCE S256 math contract", () => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier, "ascii").digest("base64url");
  const wrongVerifier = crypto.randomBytes(32).toString("base64url");
  const wrongChallenge = crypto.createHash("sha256").update(wrongVerifier, "ascii").digest("base64url");

  assert.equal(
    crypto.timingSafeEqual(Buffer.from(challenge), Buffer.from(challenge)),
    true
  );
  assert.notEqual(challenge, wrongChallenge);
});

test("OAuth redirect URI safety rules match src/lib/mcp/oauth.ts", () => {
  const oauthSrc = readText("src/lib/mcp/oauth.ts");
  assert.match(oauthSrc, /parsed\.protocol === "https:"/);
  assert.match(oauthSrc, /isLoopbackHostname\(parsed\.hostname\)/);
  assert.match(oauthSrc, /trimmed\.includes\("\*"\)/);
  assert.match(oauthSrc, /trimmed\.includes\("#"\)/);
  assert.match(oauthSrc, /parsed\.username \|\| parsed\.password/);
  assert.match(oauthSrc, /crypto\.timingSafeEqual/);
});

test("Zero select('*') and zero secret column exposure across all MCP/OAuth files", () => {
  assert.ok(MCP_FILES.length >= 18, `Expected >= 18 MCP files, found ${MCP_FILES.length}`);

  for (const rel of MCP_FILES) {
    const src = readText(rel);
    assert.equal(
      /\.select\(\s*["'`]\*["'`]\s*\)/.test(src),
      false,
      `Forbidden select("*") in ${rel}`
    );
    assert.equal(
      /encrypted_access_token|encrypted_refresh_token|gemini_api_key_encrypted/.test(src),
      false,
      `Forbidden encrypted column reference in ${rel}`
    );
  }
});

test("All 30 MCP tools are registered and destructive tools default dryRun to true", () => {
  const toolFiles = listTsFiles("src/lib/mcp/tools").concat("src/lib/mcp/server.ts");
  let count = 0;
  for (const rel of toolFiles) {
    const matches = readText(rel).match(/server\.registerTool\(/g) || [];
    count += matches.length;
  }
  assert.equal(count, 30, `Expected 30 registered MCP tools, found ${count}`);

  // Ensure no fake watchTimeMinutes estimate (`views * 1.8`) remains anywhere in analytics/MCP
  assert.equal(
    /views\s*\*\s*1\.8/.test(readText("src/app/actions/analytics.ts")),
    false,
    "Remove fake watchTimeMinutes estimate from analytics.ts"
  );
  assert.equal(
    /views\s*\*\s*1\.8/.test(readText("src/lib/mcp/services/read-services.ts")),
    false,
    "Remove fake watchTimeMinutes estimate from read-services.ts"
  );

  const publishToolsSrc = readText("src/lib/mcp/tools/publish-tools.ts");
  const dryRunMatches =
    publishToolsSrc.match(/dryRun:\s*z\.boolean\(\)\.optional\(\)\.default\(true\)/g) || [];
  assert.equal(dryRunMatches.length, 3, "Expected all 3 dryRun tools to default to true");
});

test("Batch delete enforces non-live scheduled-only and 'delete' confirmation", () => {
  const publishServices = readText("src/lib/mcp/services/publish-services.ts");
  assert.match(publishServices, /batch\.liveTaskCount > 0/);
  assert.match(publishServices, /batch\.inFlightTaskCount > 0/);
  assert.match(publishServices, /batch\.scheduledTaskCount === 0/);
  assert.match(publishServices, /input\.confirmText\.trim\(\)\.toLowerCase\(\) !== "delete"/);
});

test("submitFeedbackReportForUser omits status column on insert", () => {
  const writeServices = readText("src/lib/mcp/services/write-services.ts");
  const insertBlockMatch = writeServices.match(/\.from\("error_reports"\)[\s\S]*?\.insert\(\{([\s\S]*?)\}\)/);
  assert.ok(insertBlockMatch, "error_reports insert block not found");
  assert.equal(
    /\bstatus\s*:/.test(insertBlockMatch[1]),
    false,
    "error_reports insert MUST omit status column to match live DB column grants"
  );
});

test("OAuth migration enables RLS and revokes client privileges", () => {
  const sql = readText("supabase/migrations/20261221000000_mcp_oauth.sql");
  assert.match(sql, /ALTER TABLE public\.mcp_oauth_clients ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.mcp_oauth_clients FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /ALTER TABLE public\.mcp_oauth_codes ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.mcp_oauth_codes FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /code_challenge_method = 'S256'/);
});

test("OAuth consent keeps mcp:delete unchecked by default and enforces S256", () => {
  const consentSrc = readText("src/components/oauth/mcp-consent-client.tsx");
  const consentPageSrc = readText("src/app/oauth/mcp-consent/page.tsx");
  assert.match(consentSrc, /requestedScopes\.filter\(\(s\) => s !== "mcp:delete"\)/);
  assert.match(consentPageSrc, /codeChallengeMethod !== "S256"/);
});

test("Local stdio bridge has zero console.log and enforces runtime startup guards", () => {
  const bridgeSrc = readText("packages/social-hub-mcp-stdio/index.mjs");
  assert.equal(/console\.log\(/.test(bridgeSrc), false, "stdio bridge must never use console.log");
  assert.match(bridgeSrc, /isAllowedStorageSignedUrl/);

  const missingTok = cp.spawnSync(
    process.execPath,
    ["packages/social-hub-mcp-stdio/index.mjs"],
    { env: { PATH: process.env.PATH }, encoding: "utf8" }
  );
  assert.equal(missingTok.status, 1);
  assert.equal(missingTok.stdout.length, 0);

  const badTok = cp.spawnSync(
    process.execPath,
    ["packages/social-hub-mcp-stdio/index.mjs"],
    {
      env: { PATH: process.env.PATH, SOCIAL_HUB_MCP_TOKEN: "not-a-valid-token" },
      encoding: "utf8",
    }
  );
  assert.equal(badTok.status, 1);
  assert.equal(badTok.stdout.length, 0);

  const fakeTok = `sh_mcp_${"A".repeat(43)}`;
  const badUrl = cp.spawnSync(
    process.execPath,
    ["packages/social-hub-mcp-stdio/index.mjs"],
    {
      env: {
        PATH: process.env.PATH,
        SOCIAL_HUB_MCP_TOKEN: fakeTok,
        SOCIAL_HUB_MCP_URL: "http://evil.example.com/api/mcp",
      },
      encoding: "utf8",
    }
  );
  assert.equal(badUrl.status, 1);
  assert.equal(badUrl.stdout.length, 0);
});

test("Audit regressions: streaming body cap, bridge exit/redirect guards, and read/reschedule fixes", () => {
  // Streaming body reader used in all bounded MCP/OAuth endpoints
  const authSrc = readText("src/lib/mcp/auth.ts");
  assert.match(authSrc, /export async function readBoundedText/);
  assert.match(authSrc, /request\.body\.getReader\(\)/);
  assert.match(readText("src/app/api/oauth/mcp/register/route.ts"), /readBoundedText\(/);
  assert.match(readText("src/app/api/oauth/mcp/token/route.ts"), /readBoundedText\(/);
  assert.match(readText("src/app/api/mcp/upload-sign/route.ts"), /readBoundedText\(/);

  // Stdio bridge disables redirects on local file stream PUT and drains in-flight requests
  const bridgeSrc = readText("packages/social-hub-mcp-stdio/index.mjs");
  assert.match(bridgeSrc, /redirect:\s*"error"/);
  assert.match(bridgeSrc, /stdinClosed && inFlight === 0/);
  assert.match(bridgeSrc, /stream\.on\("error"/);

  // Read services filter calendar dates in SQL and history before paging
  const readSrc = readText("src/lib/mcp/services/read-services.ts");
  assert.match(readSrc, /draftsQuery\.gte\(/);
  assert.match(readSrc, /mappedAndFiltered\.slice\(from, to \+ 1\)/);

  // Reschedule does not silently fall through on failed YT/FB tasks without video IDs
  const pubSrc = readText("src/lib/mcp/services/publish-services.ts");
  assert.match(pubSrc, /cannot be rescheduled \(no remote video ID\)/);

  // Daily worker prunes expired OAuth codes/clients and >90d MCP audit logs
  const cleanupSrc = readText("src/app/api/workers/storage/cleanup/route.ts");
  assert.match(cleanupSrc, /mcp_oauth_codes/);
  assert.match(cleanupSrc, /mcp_audit_logs/);

  // No stale Phase 26 copy in Settings card
  const cardSrc = readText("src/components/settings/mcp-tokens-card.tsx");
  assert.equal(/arrive in Phase 26/.test(cardSrc), false);

  // Follow-up security & analytics regressions
  assert.match(readText("src/app/api/mcp/route.ts"), /export async function GET\(\): Promise<Response>/);
  assert.match(readText("src/app/api/mcp/route.ts"), /export const maxDuration = 60/);
  assert.match(authSrc, /checkRateLimit\(policy, `user:\$\{ctx\.userId\}`\)/);
  assert.match(readText("src/lib/analytics/youtube-stats.ts"), /YOUTUBE_VIDEO_ID_RE\.test\(cleanVideoId\)/);
  assert.match(readText("src/lib/analytics/meta-stats.ts"), /const uniquePeriod = safeDays <= 7 \? "week" : "days_28"/);
  assert.match(readText("src/app/api/oauth/mcp/token/route.ts"), /Duplicate parameter/);
  assert.match(readText("src/app/api/oauth/mcp/token/route.ts"), /if \(countErr\)/);
  assert.equal(
    /safeDefaults\.length > 0 \? safeDefaults : \["mcp:read"\]/.test(
      readText("src/components/oauth/mcp-consent-client.tsx")
    ),
    false,
    "OAuth consent must never inject unrequested mcp:read scope"
  );
  assert.match(pubSrc, /if \(remoteDeleteFailed\)/);
  assert.match(pubSrc, /REMOTE_DELETE_BUFFER_MS/);

  // MCP serverInfo exposes public PNG icons only + public/favicon.ico exists (no 404 fallback)
  const serverSrc = readText("src/lib/mcp/server.ts");
  assert.match(serverSrc, /icon-192x192\.png/);
  assert.match(serverSrc, /icon-512x512\.png/);
  assert.equal(/logo\.svg/.test(serverSrc), false);
  assert.match(serverSrc, /websiteUrl:/);
  assert.equal(fs.existsSync(path.join(ROOT, "public/favicon.ico")), true);
  assert.match(
    readText("src/app/api/oauth/mcp/register/route.ts"),
    /client_name: z\.string\(\)\.trim\(\)\.max\(100\)\.nullish\(\)/
  );
  assert.match(
    readText("src/app/api/oauth/mcp/register/route.ts"),
    /\.min\(1\)\.max\(10\)/
  );
  assert.match(
    readText("supabase/migrations/20261221010000_mcp_oauth_redirect_uris_limit.sql"),
    /BETWEEN 1 AND 10/
  );

  // Never silently truncate opaque OAuth state/resource (Google Keymaster HMAC tokens > 512 chars)
  const consentPageSrc = readText("src/app/oauth/mcp-consent/page.tsx");
  assert.equal(/pick\("state"\)\.slice\(0, 512\)/.test(consentPageSrc), false);
  assert.equal(/pick\("resource"\)\.slice\(0, 512\)/.test(consentPageSrc), false);
  assert.match(consentPageSrc, /state\.length > 8192/);
  assert.match(readText("src/app/actions/mcp-oauth.ts"), /state: z\.string\(\)\.max\(8192\)/);
  assert.match(
    readText("src/components/oauth/ai-client-icon.tsx"),
    /oauth-redirect-test\.googleusercontent\.com/
  );

  // V6.2 audit regressions: relay trust boundary, 503 RPC handling, cancel guard, cleanup & stdio
  const aiIconSrc = readText("src/components/oauth/ai-client-icon.tsx");
  const relayBlock = aiIconSrc.slice(aiIconSrc.indexOf("oauth-redirect.googleusercontent.com"));
  assert.match(relayBlock.slice(0, 350), /isVerifiedBrand:\s*false/);
  assert.match(relayBlock.slice(0, 350), /isSharedRelay:\s*true/);
  assert.match(readText("src/app/api/oauth/mcp/register/route.ts"), /replace\(\/\[\^\\x20-\\x7E\]\/g/);
  assert.match(readText("src/lib/mcp/oauth.ts"), /canonical\.length > 1024/);
  assert.match(readText("src/lib/mcp/auth.ts"), /mcpErrorResponse\(503,/);
  assert.match(
    readText("src/lib/mcp/services/publish-services.ts"),
    /if \(cancelledCount > 0 && !hadSkippedOrFailed/
  );
  assert.match(readText("src/app/oauth/mcp-consent/page.tsx"), /Array\.isArray\(sp\[k\]\)/);
  assert.match(readText("src/app/api/oauth/mcp/token/route.ts"), /const burnCode = async/);
  assert.match(readText("src/app/api/workers/storage/cleanup/route.ts"), /const pruneMcpRetention = async/);
  const stdioSrc = readText("packages/social-hub-mcp-stdio/index.mjs");
  assert.match(stdioSrc, /process\.stdout\.on\("error"/);
  assert.match(stdioSrc, /AbortSignal\.timeout\(65_000\)/);
  assert.match(stdioSrc, /EPIPE/);
});
