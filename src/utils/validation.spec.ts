import { isValidTiktokUrl, extractTiktokUrl } from './validation';

describe('isValidTiktokUrl', () => {
  it('accepts the apex domain', () => {
    expect(isValidTiktokUrl('https://tiktok.com/@user/video/123')).toBe(true);
  });

  it.each([
    'https://www.tiktok.com/@user/video/123',
    'https://vm.tiktok.com/abc123/',
    'https://vt.tiktok.com/abc123/',
    'https://m.tiktok.com/v/123',
  ])('accepts known subdomain %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(true);
  });

  it('accepts http as well as https', () => {
    expect(isValidTiktokUrl('http://www.tiktok.com/@user/video/1')).toBe(true);
  });

  it.each([
    'https://TIKTOK.COM/@user/video/123',
    'https://VM.TikTok.com/abc123/',
  ])('accepts upper/mixed-case host %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(true);
  });

  it('accepts an explicit port', () => {
    expect(isValidTiktokUrl('https://tiktok.com:443/@user/video/1')).toBe(true);
  });

  it.each([
    'https://tiktok.com./video',
    'https://vm.tiktok.com./abc123/',
  ])('accepts the fully-qualified trailing-dot form %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(true);
  });

  it.each([
    'https://tiktok.com@evil.com/video',
    'https://tiktok.com:pass@evil.com/video',
  ])('rejects userinfo-spoofed host %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(false);
  });

  it.each([
    'not a url',
    '',
    'ftp://www.tiktok.com/file',
    'javascript:alert(1)',
  ])('rejects malformed or non-http url %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(false);
  });

  it.each([
    'https://example.com/video',
    'https://faketiktok.com/video',
    'https://tiktok.com.evil.com/video',
    'https://tiktok.com.evil.com./video',
  ])('rejects look-alike host %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(false);
  });
});

describe('extractTiktokUrl', () => {
  it('returns null when there is no URL', () => {
    expect(extractTiktokUrl('просто текст')).toBeNull();
  });

  it('returns null for a non-string input', () => {
    expect(extractTiktokUrl(undefined as any)).toBeNull();
  });

  it('extracts a bare URL', () => {
    expect(extractTiktokUrl('https://vm.tiktok.com/abc')).toBe(
      'https://vm.tiktok.com/abc',
    );
  });

  it('extracts a URL surrounded by other text', () => {
    expect(extractTiktokUrl('смотри https://vm.tiktok.com/abc круто')).toBe(
      'https://vm.tiktok.com/abc',
    );
  });

  it('strips trailing punctuation from a raw-text match', () => {
    expect(extractTiktokUrl('смотри https://vm.tiktok.com/abc).')).toBe(
      'https://vm.tiktok.com/abc',
    );
  });

  it('prefers a clean "url" entity over the greedy raw-text scan', () => {
    const link = 'https://vm.tiktok.com/abc';
    const text = `(${link})`;
    const entities = [
      { type: 'url', offset: text.indexOf(link), length: link.length },
    ];
    expect(extractTiktokUrl(text, entities)).toBe(link);
  });

  it('extracts a hyperlink target from a "text_link" entity', () => {
    const entities = [
      { type: 'text_link', offset: 0, length: 4, url: 'https://vm.tiktok.com/abc' },
    ];
    expect(extractTiktokUrl('клик', entities)).toBe('https://vm.tiktok.com/abc');
  });

  it('rejects a look-alike domain embedded in text (does not treat it as valid)', () => {
    expect(
      extractTiktokUrl('смотри https://tiktok.com.evil.com/abc видео'),
    ).toBeNull();
  });

  it('skips a non-TikTok URL and picks a later valid TikTok URL', () => {
    expect(
      extractTiktokUrl('https://example.com/x и https://vm.tiktok.com/abc'),
    ).toBe('https://vm.tiktok.com/abc');
  });
});
