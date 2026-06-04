import { isValidTiktokUrl } from './validation';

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
  ])('rejects look-alike host %s', (url) => {
    expect(isValidTiktokUrl(url)).toBe(false);
  });
});
