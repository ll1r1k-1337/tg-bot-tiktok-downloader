export function isValidTiktokUrl(url: string): boolean {
  try {
    const parsedUrl = new URL(url);
    const validDomains = ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'];
    return validDomains.includes(parsedUrl.hostname);
  } catch {
    return false;
  }
}
