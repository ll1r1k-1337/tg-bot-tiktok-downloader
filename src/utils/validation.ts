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

  const host = parsedUrl.hostname.toLowerCase();
  // Accept the apex domain and any subdomain (www., vm., vt., m., ...).
  return host === 'tiktok.com' || host.endsWith('.tiktok.com');
}
