// @effect-diagnostics nodeBuiltinImport:off
import * as NodeDns from "node:dns/promises";
import * as NodeNet from "node:net";

const MAX_REDIRECT_HOPS = 3;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "instance-data",
]);

function parseIpv4Octets(ip: string): readonly [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: Array<number> = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

export function isBlockedIpv4Address(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8 ("this" host / local)
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata 169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved/broadcast
  return false;
}

function expandIpv6Words(rawIp: string): ReadonlyArray<number> | null {
  const withoutZone = rawIp.split("%")[0]!.toLowerCase();
  let normalized = withoutZone;

  // Handle dotted-quad tail in IPv4-mapped/compatible IPv6 (e.g. ::ffff:127.0.0.1)
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.includes(".")) {
    const v4Part = normalized.slice(lastColon + 1);
    const octets = parseIpv4Octets(v4Part);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if ((halves.length === 1 && left.length !== 8) || (halves.length === 2 && missing < 1)) {
    return null;
  }

  const full = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  if (full.length !== 8) return null;

  const words: Array<number> = [];
  for (const group of full) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    words.push(Number.parseInt(group, 16));
  }
  return words;
}

export function isBlockedIpv6Address(ip: string): boolean {
  const words = expandIpv6Words(ip);
  if (!words) return true;
  const [w0, w1, w2, w3, w4, w5, w6, w7] = words as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];

  // :: (unspecified) and ::1 (loopback)
  const allZeroPrefix = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0;
  if (allZeroPrefix && w5 === 0 && w6 === 0 && (w7 === 0 || w7 === 1)) {
    return true;
  }

  // IPv4-mapped (::ffff:a.b.c.d) or IPv4-compatible (::a.b.c.d) or NAT64 (64:ff9b::a.b.c.d)
  const isV4Mapped = allZeroPrefix && (w5 === 0xffff || w5 === 0);
  const isNat64 = w0 === 0x0064 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0;
  if (isV4Mapped || isNat64) {
    const v4 = `${(w6 >> 8) & 0xff}.${w6 & 0xff}.${(w7 >> 8) & 0xff}.${w7 & 0xff}`;
    return isBlockedIpv4Address(v4);
  }

  if ((w0 & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique Local (includes AWS fd00:ec2::254)
  if ((w0 & 0xffc0) === 0xfe80) return true; // fe80::/10 Link-Local
  if ((w0 & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const trimmed = ip.trim().replace(/^\[|\]$/g, "");
  const clean = trimmed.split("%")[0]!;
  const version = NodeNet.isIP(clean);
  if (version === 4) return isBlockedIpv4Address(clean);
  if (version === 6) return isBlockedIpv6Address(trimmed);
  return false;
}

export function isBlockedHostnameOrIp(rawHostname: string): boolean {
  const host = rawHostname.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }
  const cleanIp = host.split("%")[0]!;
  if (NodeNet.isIP(cleanIp) !== 0) {
    return isBlockedIpAddress(host);
  }
  // Reject non-dotted numeric/hex single-label IPv4 forms if unnormalized
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }
  return false;
}

export function assertPublicUrlSync(
  url: URL,
  label: string,
  createError: (message: string) => Error,
  allowPrivateHosts = false,
): void {
  if (allowPrivateHosts) return;
  if (isBlockedHostnameOrIp(url.hostname)) {
    throw createError(
      `${label} cannot target loopback, private network (RFC1918), or link-local addresses.`,
    );
  }
}

export async function assertPublicUrlResolved(
  url: URL,
  label: string,
  createError: (message: string) => Error,
  allowPrivateHosts = false,
): Promise<void> {
  assertPublicUrlSync(url, label, createError, allowPrivateHosts);
  if (allowPrivateHosts) return;
  const host = url.hostname.trim().replace(/^\[|\]$/g, "").split("%")[0]!;
  if (NodeNet.isIP(host) !== 0) return;
  let records: ReadonlyArray<{ readonly address: string; readonly family: number }>;
  try {
    records = await NodeDns.lookup(host, { all: true, verbatim: true });
  } catch {
    // Let fetch report standard DNS failure if host does not resolve.
    return;
  }
  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw createError(
        `${label} resolved to a blocked loopback, private network, or link-local IP address.`,
      );
    }
  }
}

export async function fetchWithSsrfGuard(input: {
  readonly url: string;
  readonly init: RequestInit;
  readonly label: string;
  readonly createError: (message: string) => Error;
  readonly allowPrivateHosts?: boolean | undefined;
  readonly followRedirects?: boolean | undefined;
}): Promise<Response> {
  let currentUrl = new URL(input.url);
  const maxHops = input.followRedirects === false ? 0 : MAX_REDIRECT_HOPS;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    if (currentUrl.protocol !== "https:" && currentUrl.protocol !== "http:") {
      throw input.createError(`${input.label} must use http:// or https://.`);
    }
    await assertPublicUrlResolved(
      currentUrl,
      input.label,
      input.createError,
      input.allowPrivateHosts === true,
    );
    // @effect-diagnostics-next-line globalFetch:off -- Outbound HTTP boundary with SSRF hostname/IP + manual redirect validation.
    const res = await fetch(currentUrl.toString(), {
      ...input.init,
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!location || hop >= maxHops) {
        return res;
      }
      currentUrl = new URL(location, currentUrl);
      continue;
    }
    return res;
  }

  throw input.createError(`${input.label} exceeded maximum redirect hops.`);
}

export async function readResponseTextBounded(
  res: Response,
  maxBytes: number,
  onTooLarge: () => Error,
): Promise<string> {
  const rawLength = res.headers.get("content-length");
  if (rawLength !== null) {
    const contentLength = Number(rawLength);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw onTooLarge();
    }
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Array<Uint8Array> = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw onTooLarge();
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalBytes).toString("utf8");
}
