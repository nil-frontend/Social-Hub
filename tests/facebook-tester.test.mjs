import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function loadFacebookProfileModule() {
  const tsSrc = read("src/lib/meta/facebook-profile.ts");
  const { outputText } = ts.transpileModule(tsSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    exports: mod.exports,
    module: mod,
    URL,
    Set,
    encodeURIComponent,
  });
  return mod.exports;
}

const {
  parseFacebookProfileInput,
  isValidFacebookProfileIdentifier,
  buildSafeFacebookProfileUrl,
} = loadFacebookProfileModule();

test("Facebook tester migration enforces RLS, access gate, cap trigger, and column grants", () => {
  const sql = read("supabase/migrations/20261226000000_facebook_tester_requests.sql");
  assert.match(sql, /ALTER TABLE public\.facebook_tester_requests ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.facebook_tester_requests FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /CREATE POLICY "Users can view own facebook tester requests"[\s\S]*?current_user_access_allowed\(\)/);
  assert.match(sql, /char_length\(admin_note\) <= 300/);
  assert.match(sql, /facebook_profile_id !~ '\^\[0-9\]\{26,\}\$'/);
  assert.match(sql, /CREATE TRIGGER trg_facebook_tester_request_cap/);
  assert.match(sql, /pg_advisory_xact_lock/);

  const insertGrant = sql.match(/GRANT INSERT \(([\s\S]*?)\) ON TABLE public\.facebook_tester_requests/);
  assert.ok(insertGrant, "INSERT column grant missing");
  assert.equal(/\bstatus\b/.test(insertGrant[1]), false, "INSERT grant MUST omit status");
  assert.equal(/\breviewed_by\b/.test(insertGrant[1]), false, "INSERT grant MUST omit reviewed_by");

  const selectGrant = sql.match(/GRANT SELECT \(([\s\S]*?)\) ON TABLE public\.facebook_tester_requests/);
  assert.ok(selectGrant, "SELECT column grant missing");
  assert.equal(/\breviewed_by\b/.test(selectGrant[1]), false, "SELECT grant MUST hide reviewed_by");
});

test("Facebook tester actions omit status on insert, enforce auth, fail-closed rate limit, and safe errors", () => {
  const src = read("src/app/actions/facebook-requests.ts");
  assert.match(src, /requireApprovedUser\(\)/);
  assert.match(src, /RATE_LIMITS\.TESTER_REQUEST_SUBMIT/);
  assert.match(src, /typeof rawInput !== "string"/);
  assert.match(src, /parseFacebookProfileInput\(cleanedInput\)/);
  assert.match(src, /MAX_ACTIVE_TESTER_REQUESTS/);

  const insertMatch = src.match(/\.from\("facebook_tester_requests"\)[\s\S]*?\.insert\(\{([\s\S]*?)\}\)/);
  assert.ok(insertMatch, "insert call missing");
  assert.equal(/\bstatus\s*:/.test(insertMatch[1]), false, "action insert MUST omit status");
  assert.equal(/select\(\s*["'`]\*["'`]\s*\)/.test(src), false, "no select('*') allowed");
  assert.equal(/return\s*\{[^}]*insertErr\.message/.test(src), false, "do not return raw DB insert error");
});

test("parseFacebookProfileInput blocks SSRF/reserved endpoints and handles real edge cases", () => {
  const src = read("src/lib/meta/facebook-profile.ts");
  assert.equal(/fetch\(/.test(src), false, "parser must never perform HTTP fetches");

  assert.deepEqual({ ...parseFacebookProfileInput("100001234567890") }, {
    ok: true,
    profileId: "100001234567890",
    isNumericId: true,
    profileUrl: "https://www.facebook.com/profile.php?id=100001234567890",
  });
  assert.equal(parseFacebookProfileInput("https://www.facebook.com/profile.php?id=100001234567890&sk=about").ok, true);
  assert.equal(parseFacebookProfileInput("https://www.facebook.com/people/John-Doe/100001234567890/").ok, true);
  assert.equal(parseFacebookProfileInput("https://www.facebook.com/@john.doe").ok, true);
  assert.equal(parseFacebookProfileInput("id: 100001234567890").ok, true);

  // Rejected vectors
  for (const bad of [
    "",
    "1234",
    "12345678901234567890123456", // 26 digits
    "john..doe",
    ".johndoe",
    "johndoe.",
    "people",
    "profile.php",
    "https://www.facebook.com/people/",
    "https://www.facebook.com/people/John-Doe/1234",
    "https://www.facebook.com/people/John-Doe/pfbid0abc/",
    "https://www.facebook.com/sharer.php?u=https://evil.com",
    "https://www.facebook.com/login.php",
    "https://evil.com/profile.php?id=100001234567890",
    "https://user:pass@www.facebook.com/john.doe",
    "https://www.facebook.com:8443/john.doe",
    "javascript:alert(1)",
  ]) {
    assert.equal(parseFacebookProfileInput(bad).ok, false, `expected reject for: ${bad}`);
  }

  assert.equal(isValidFacebookProfileIdentifier("12345678901234567890123456"), false);
  assert.equal(isValidFacebookProfileIdentifier("sharer.php"), false);
  assert.equal(buildSafeFacebookProfileUrl("sharer.php"), "https://www.facebook.com/");
});

test("Admin action enforces requireAdminUser, transition map, concurrency guard, and audits fb_tester_*", () => {
  const adminSrc = read("src/app/actions/admin.ts");
  const fnSlice = adminSrc.slice(adminSrc.indexOf("export async function updateFacebookTesterRequestAction"));
  assert.ok(fnSlice.length > 0);
  assert.match(fnSlice.slice(0, 1400), /requireAdminUser\(\)/);
  assert.match(fnSlice.slice(0, 1400), /adminFbRequestActionSchema/);
  assert.match(fnSlice.slice(0, 2600), /allowedTransitions/);
  assert.match(fnSlice.slice(0, 2600), /\.eq\("status", reqRow\.status\)/);
  assert.match(fnSlice.slice(0, 2600), /\.maybeSingle\(\)/);
  assert.match(fnSlice.slice(0, 3200), /fb_tester_\$\{status\}/);
});
