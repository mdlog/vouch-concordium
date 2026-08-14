/**
 * SSRF guard: Vouch fetches attacker-influenced target endpoints, so a request
 * must point at a public HTTPS host — never localhost, link-local, or private
 * ranges that would let a caller use Vouch to reach internal infrastructure.
 */
const PRIVATE_HOST = /^(localhost|127\.|0\.0\.0\.0|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc00:|fe80:)/i;

export function isPublicHttpsUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || PRIVATE_HOST.test(host)) return false;
  return true;
}

export function assertPublicHttpsUrl(raw: string): void {
  if (!isPublicHttpsUrl(raw)) {
    throw new Error(`endpoint must be a public https URL, got: ${raw}`);
  }
}

/**
 * Target-URL policy. Default: public HTTPS only (SSRF-safe). With allowLocal
 * (opt-in, for testing or self-hosted agents on a trusted network), any http(s)
 * URL is permitted — never enable this on a public multi-tenant deployment.
 */
export function isAllowedTargetUrl(raw: string, opts: { allowLocal?: boolean } = {}): boolean {
  if (opts.allowLocal) {
    try {
      const u = new URL(raw);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }
  return isPublicHttpsUrl(raw);
}
