import axios from 'axios';
import { TiktokService } from './tiktok.service';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('TiktokService', () => {
  let service: TiktokService;

  beforeEach(() => {
    service = new TiktokService();
    jest.clearAllMocks();
    // Silence Nest Logger output during tests.
    jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
  });

  it('returns the absolute play URL as-is', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: 'https://cdn.tikwm.com/video.mp4' } },
    });

    await expect(service.getVideoUrl('https://vm.tiktok.com/x')).resolves.toBe(
      'https://cdn.tikwm.com/video.mp4',
    );
  });

  it('prefixes the tikwm host for a relative play path', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: 0, data: { play: '/video/123.mp4' } },
    });

    await expect(service.getVideoUrl('https://vm.tiktok.com/x')).resolves.toBe(
      'https://www.tikwm.com/video/123.mp4',
    );
  });

  it('returns null when the API reports an error code', async () => {
    mockedAxios.post.mockResolvedValue({
      data: { code: -1, msg: 'Url parsing is failed.' },
    });

    await expect(service.getVideoUrl('https://vm.tiktok.com/x')).resolves.toBeNull();
  });

  it('returns null when play is missing', async () => {
    mockedAxios.post.mockResolvedValue({ data: { code: 0, data: {} } });

    await expect(service.getVideoUrl('https://vm.tiktok.com/x')).resolves.toBeNull();
  });

  it('returns null when the request throws', async () => {
    mockedAxios.post.mockRejectedValue(new Error('timeout of 15000ms exceeded'));

    await expect(service.getVideoUrl('https://vm.tiktok.com/x')).resolves.toBeNull();
  });
});
