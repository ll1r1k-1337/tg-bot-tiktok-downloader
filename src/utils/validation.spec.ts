import { isAllowedPlayHost, isValidTiktokUrl } from './validation';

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

describe('isAllowedPlayHost', () => {
  it.each([
    'https://www.tikwm.com/video/123.mp4',
    'https://cdn.tikwm.com/video.mp4',
    'https://v.tiktokcdn.com/x.mp4',
    'https://v16-web.tiktokcdn-us.com/x.mp4',
    'https://cdn.tiktok.com/x.mp4',
    'https://p16.ibyteimg.com/x.jpg',
  ])('accepts trusted CDN host %s', (url) => {
    expect(isAllowedPlayHost(url)).toBe(true);
  });

  it.each([
    'https://tikwm.com/x.mp4',
    'https://tiktokcdn.com/x.mp4',
  ])('accepts the apex domain %s', (url) => {
    expect(isAllowedPlayHost(url)).toBe(true);
  });

  it('accepts an upper/mixed-case host', () => {
    expect(isAllowedPlayHost('https://CDN.TikWM.com/x.mp4')).toBe(true);
  });

  it('accepts the fully-qualified trailing-dot form', () => {
    expect(isAllowedPlayHost('https://cdn.tikwm.com./x.mp4')).toBe(true);
  });

  it.each([
    'https://evil.com/x.mp4',
    'https://faketikwm.com/x.mp4',
    'https://tikwm.com.evil.com/x.mp4',
    'https://tikwm.com.evil.com./x.mp4',
  ])('rejects a host outside the allow-list %s', (url) => {
    expect(isAllowedPlayHost(url)).toBe(false);
  });

  it('rejects an unparseable value', () => {
    expect(isAllowedPlayHost('not a url')).toBe(false);
  });
});
