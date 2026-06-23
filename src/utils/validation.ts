export function isValidTiktokUrl(url: string): boolean {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return false;
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return false;
  }

  // Strip a single trailing dot so the fully-qualified form (tiktok.com.) is
  // accepted. This is safe against look-alikes: 'tiktok.com.evil.com' has no
  // trailing dot, so it is unaffected and still rejected.
  const host = parsedUrl.hostname.toLowerCase().replace(/\.$/, '');
  // Accept the apex domain and any subdomain (www., vm., vt., m., ...).
  return host === 'tiktok.com' || host.endsWith('.tiktok.com');
}

// Apex domains we trust to serve a resolved (watermark-free) play URL. This is
// an allow-list: if tikwm's response were spoofed/compromised, data.play could
// point anywhere, and the bot would relay it via replyWithVideo under its own
// trusted name (content injection / phishing). Restricting the host blocks that.
// The list is deliberately broad to cover tikwm + TikTok/ByteDance CDNs and may
// need extending as CDNs change — rejected hosts are logged so a missing one can
// be spotted and added.
const ALLOWED_PLAY_APEX_DOMAINS = [
  'tikwm.com',
  'tiktok.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokv.com',
  'ibyteimg.com',
  'muscdn.com',
  'byteoversea.com',
];

// Whether a resolved play URL's host is one of the trusted apex domains above.
// Host-only check (callers gate the protocol separately). Mirrors the
// anti-look-alike normalization of isValidTiktokUrl: lowercase and strip a
// single trailing dot, then require host === apex || host.endsWith('.' + apex),
// so 'tikwm.com.evil.com' is rejected.
export function isAllowedPlayHost(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return false;
  }

  return ALLOWED_PLAY_APEX_DOMAINS.some(
    (apex) => host === apex || host.endsWith('.' + apex),
  );
}
