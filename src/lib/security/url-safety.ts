import { lookup } from "dns/promises";
import net from "net";
export {
  sanitizeInternalRedirectPath,
  resolveTrustedRequestOrigin,
} from "./origin";

/**
 * Validates that a Supabase Storage object path stays strictly within `${userId}/`
 * with no traversal or unexpected characters.
 */
export function validateSafeStoragePath(storagePath: string, userId: string): boolean {
  if (!storagePath || !userId) return false;
  if (
    storagePath.includes("..") ||
    storagePath.includes("\\") ||
    storagePath.includes("//") ||
    /[\u0000-\u001f\u007f]/.test(storagePath)
  ) {
    return false;
  }
  const expectedPrefix = `${userId}/`;
  if (!storagePath.startsWith(expectedPrefix)) {
    return false;
  }
  const rest = storagePath.slice(expectedPrefix.length);
  return /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(rest);
}

/**
 * Parses any IPv6 string (compressed or dotted-quad embedded) into 8 16-bit integers.
 */
function parseIpv6Hextets(rawIp: string): number[] | null {
  let addr = rawIp.trim().toLowerCase();
  const zoneIdx = addr.indexOf("%");
  if (zoneIdx >= 0) {
    addr = addr.slice(0, zoneIdx);
  }
  if (!addr) return null;

  // Handle trailing dotted IPv4 embedded in IPv6 (e.g. ::ffff:127.0.0.1, ::127.0.0.1, 64:ff9b::127.0.0.1)
  const lastColon = addr.lastIndexOf(":");
  if (lastColon >= 0 && addr.slice(lastColon + 1).includes(".")) {
    const v4Part = addr.slice(lastColon + 1);
    if (!net.isIPv4(v4Part)) return null;
    const octets = v4Part.split(".").map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  if (doubleColonParts.length === 2 && left.length + right.length >= 8) return null;

  const missing = doubleColonParts.length === 2 ? 8 - (left.length + right.length) : 0;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8) return null;

  const hextets: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    hextets.push(parseInt(g, 16));
  }
  return hextets;
}

function hextetsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, private, link-local,
 * CGNAT, multicast, transition/encapsulation, or unspecified address space.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Alibaba metadata
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0) return true; // 192.0.0.0/24 & 192.0.2.0/24 (TEST-NET-1)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
    if (a >= 224) return true; // multicast & reserved 240.0.0.0/4
    return false;
  }

  if (net.isIPv6(ip)) {
    const h = parseIpv6Hextets(ip);
    if (!h) return true;

    const allZeroPrefix = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0;
    // Unspecified (::) and Loopback (::1) and IPv4-compatible (::/96)
    if (allZeroPrefix && h[4] === 0 && h[5] === 0) {
      if (h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;
      return isBlockedIpAddress(hextetsToIpv4(h[6], h[7]));
    }
    // IPv4-mapped IPv6 (::ffff:0:0/96)
    if (allZeroPrefix && h[4] === 0 && h[5] === 0xffff) {
      return isBlockedIpAddress(hextetsToIpv4(h[6], h[7]));
    }
    // IPv4-translated SIIT (::ffff:0:0:0/96)
    if (allZeroPrefix && h[4] === 0xffff && h[5] === 0) {
      return isBlockedIpAddress(hextetsToIpv4(h[6], h[7]));
    }
    // NAT64: unconditionally block local-use 64:ff9b:1::/48 and inspect 64:ff9b::/96 embedded IPv4
    if (h[0] === 0x0064 && h[1] === 0xff9b) {
      if (h[2] === 1) return true;
      return isBlockedIpAddress(hextetsToIpv4(h[6], h[7]));
    }
    // Discard-only (100::/64)
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
    // Teredo (2001::/32), Benchmarking (2001:2::/48), Documentation (2001:db8::/32)
    if (h[0] === 0x2001 && (h[1] === 0 || h[1] === 2 || h[1] === 0x0db8)) return true;
    // 6to4 (2002::/16) embedding private/loopback IPv4
    if (h[0] === 0x2002) {
      return isBlockedIpAddress(hextetsToIpv4(h[1], h[2]));
    }
    // Unique Local Address fc00::/7
    if ((h[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((h[0] & 0xffc0) === 0xfe80) return true;
    // Deprecated site-local fec0::/10
    if ((h[0] & 0xffc0) === 0xfec0) return true;
    // Multicast ff00::/8
    if ((h[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

export interface PinnedPublicAddress {
  address: string;
  family: 4 | 6;
}

/**
 * Resolves DNS for a hostname, rejects if any returned A/AAAA record is non-public,
 * and returns a verified public address to pin against DNS rebinding (TOCTOU).
 */
export async function assertHostnameResolvesPublicly(
  hostname: string
): Promise<PinnedPublicAddress> {
  const cleanHost = hostname.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (
    !cleanHost ||
    cleanHost === "localhost" ||
    cleanHost.endsWith(".localhost") ||
    cleanHost.endsWith(".local") ||
    cleanHost.endsWith(".internal")
  ) {
    throw new Error("Localhost and internal hostnames cannot be accessed.");
  }

  const ipVersion = net.isIP(cleanHost);
  if (ipVersion === 4 || ipVersion === 6) {
    if (isBlockedIpAddress(cleanHost)) {
      throw new Error("Private or loopback IP addresses are blocked.");
    }
    return { address: cleanHost, family: ipVersion };
  }

  let records: { address: string; family: number }[];
  try {
    records = await lookup(cleanHost, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname "${cleanHost}".`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No DNS records found for "${cleanHost}".`);
  }

  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error("Target host resolves to a restricted private or internal network address.");
    }
  }

  const first = records[0];
  return {
    address: first.address,
    family: first.family === 6 ? 6 : 4,
  };
}
