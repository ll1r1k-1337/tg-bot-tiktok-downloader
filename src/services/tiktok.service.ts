import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

@Injectable()
export class TiktokService {
  private readonly logger = new Logger(TiktokService.name);

  constructor(private configService: ConfigService) {}

  async getVideoUrl(tiktokUrl: string): Promise<string | null> {
    try {
      const options = {
        method: 'POST',
        url: 'https://www.tikwm.com/api/',
        params: { url: tiktokUrl, hd: 1 },
      };

      const response = await axios.request(options);

      if (response.data && response.data.data && response.data.data.play) {
        // tikwm returns either a full URL or a relative path starting with /
        const playUrl = response.data.data.play;
        return playUrl.startsWith('/') ? `https://www.tikwm.com${playUrl}` : playUrl;
      }

      this.logger.error('Unexpected response format from API', response.data);
      return null;
    } catch (error: any) {
      this.logger.error('Error fetching video from API', error.message);
      return null;
    }
  }
}
