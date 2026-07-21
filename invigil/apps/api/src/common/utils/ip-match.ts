/** Match client IP against exact IPs or IPv4 CIDR entries (e.g. 10.0.0.0/8). */
export function ipMatchesAllowlist(clientIp: string, allowlist: string[]): boolean {
  if (!allowlist.length) return true;
  const ip = normalizeIp(clientIp);
  if (!ip) return false;
  for (const entry of allowlist) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed.includes('/')) {
      if (ipv4InCidr(ip, trimmed)) return true;
    } else if (ip === normalizeIp(trimmed)) {
      return true;
    }
  }
  return false;
}

function normalizeIp(ip: string): string | null {
  const raw = String(ip || '').trim();
  if (!raw) return null;
  if (raw.startsWith('::ffff:')) return raw.slice(7);
  return raw;
}

function ipv4InCidr(ip: string, cidr: string): boolean {
  const [network, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  if (!network || !Number.isFinite(bits) || bits < 0 || bits > 32) return false;
  const ipNum = ipv4ToNumber(ip);
  const netNum = ipv4ToNumber(network);
  if (ipNum === null || netNum === null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

function ipv4ToNumber(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = (num << 8) + n;
  }
  return num >>> 0;
}
