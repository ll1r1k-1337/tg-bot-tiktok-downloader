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
