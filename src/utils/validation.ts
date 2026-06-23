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

// Subset of Telegram's MessageEntity we care about for URL extraction.
export interface MessageEntityLike {
  type: string;
  offset: number;
  length: number;
  url?: string;
}

// Real-world shares wrap the link in extra text. Pull URL candidates from
// Telegram message entities first (exact offsets / hyperlink targets), then
// fall back to scanning the raw text, and validate each against the
// anti-look-alike check. Only the first valid TikTok URL is returned.
//
// Pure function (no Telegram context): kept here in utils alongside the
// validation it relies on, so it can be unit-tested directly.
export function extractTiktokUrl(
  text: string,
  entities: MessageEntityLike[] = [],
): string | null {
  const safeText = typeof text === 'string' ? text : '';
  const candidates: string[] = [];

  for (const entity of entities ?? []) {
    if (entity.type === 'url') {
      candidates.push(
        safeText.slice(entity.offset, entity.offset + entity.length),
      );
    } else if (entity.type === 'text_link' && entity.url) {
      candidates.push(entity.url);
    }
  }

  const matches = safeText.match(/https?:\/\/[^\s]+/g);
  if (matches) {
    // Strip trailing punctuation the greedy scan may have swallowed
    // (e.g. "...abc)." or "...abc,"). Entity candidates above are already
    // clean, so this only touches raw-text matches.
    candidates.push(...matches.map((m) => m.replace(/[).,!?;:'"\]]+$/, '')));
  }
  candidates.push(safeText.trim());

  for (const candidate of candidates) {
    if (isValidTiktokUrl(candidate)) {
      return candidate;
    }
  }
  return null;
}
