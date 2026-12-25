/**
 * Shared External Fetch URL Policy (SSRF Defense — H-04)
 *
 * Allows only public http/https URLs and blocks loopback, private, link-local,
 * CGNAT, multicast, and IPv4-mapped IPv6 literals.
 */

function isPrivateIpv4(octets: number[]): boolean {
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return false;
  }
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function parseIpv4Literal(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  if (!parts.every((p) => /^\d{1,3}$/.test(p))) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

function isPrivateIpv6(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!bare.includes(':')) return false;

  if (bare === '::' || bare === '::1' || bare === '0:0:0:0:0:0:0:1' || bare === '0:0:0:0:0:0:0:0') {
    return true;
  }

  // IPv4-mapped IPv6 (dotted-quad e.g. ::ffff:169.254.169.254 or hex e.g. ::ffff:a9fe:a9fe)
  const v4Match = bare.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (v4Match) {
    const octets = parseIpv4Literal(v4Match[1]);
    return octets ? isPrivateIpv4(octets) : true;
  }
  const v4HexMatch = bare.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (v4HexMatch) {
    const hi = parseInt(v4HexMatch[1], 16);
    const lo = parseInt(v4HexMatch[2], 16);
    return isPrivateIpv4([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
  }

  // Unique local fc00::/7, link-local fe80::/10, multicast ff00::/8
  const firstHextet = bare.split(':')[0];
  if (firstHextet) {
    const val = parseInt(firstHextet, 16);
    if (Number.isFinite(val)) {
      if ((val & 0xfe00) === 0xfc00) return true;
      if ((val & 0xffc0) === 0xfe80) return true;
      if ((val & 0xff00) === 0xff00) return true;
    }
  }
  return false;
}

export function isSafeExternalFetchUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) return false;
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return false;
  }

  const ipv4 = parseIpv4Literal(hostname);
  if (ipv4) return !isPrivateIpv4(ipv4);

  if (hostname.includes(':')) {
    return !isPrivateIpv6(hostname);
  }

  return true;
}
