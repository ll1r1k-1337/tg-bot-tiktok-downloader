import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';

const TIKWM_API_URL = 'https://www.tikwm.com/api/';
const TIKWM_HOST = 'https://www.tikwm.com';
const REQUEST_TIMEOUT_MS = 15000;

interface TikwmResponse {
  code: number;
  msg?: string;
  data?: {
    play?: string;
  };
}

@Injectable()
export class TiktokService {
  private readonly logger = new Logger(TiktokService.name);

  async getVideoUrl(tiktokUrl: string): Promise<string | null> {
    try {
      const response = await axios.post<TikwmResponse>(
        TIKWM_API_URL,
        new URLSearchParams({ url: tiktokUrl, hd: '1' }),
        { timeout: REQUEST_TIMEOUT_MS },
      );

      const { code, msg, data } = response.data ?? {};

      if (code !== 0 || !data?.play) {
        this.logger.error(
          `tikwm API returned an error (code=${code}, msg=${msg ?? 'n/a'})`,
        );
        return null;
      }

      // tikwm returns either a full URL or a relative path starting with /
      const playUrl = data.play;
      return playUrl.startsWith('/') ? `${TIKWM_HOST}${playUrl}` : playUrl;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Error fetching video from tikwm API: ${message}`);
      return null;
    }
  }
}
