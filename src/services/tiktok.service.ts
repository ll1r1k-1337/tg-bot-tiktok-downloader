import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

@Injectable()
export class TiktokService {
  private readonly logger = new Logger(TiktokService.name);

  constructor(private configService: ConfigService) {}

  async getVideoUrl(tiktokUrl: string): Promise<string | null> {
    try {
      const apiKey = this.configService.get<string>('TIKTOK_API_KEY');

      // Using TikTok Download Without Watermark API from RapidAPI (example)
      // Since specific API wasn't provided, I will use a popular structure.
      // Replace with actual API details if you use a specific one.
      const options = {
        method: 'GET',
        url: 'https://tiktok-download-without-watermark.p.rapidapi.com/analysis',
        params: { url: tiktokUrl, hd: '1' },
        headers: {
          'X-RapidAPI-Key': apiKey,
          'X-RapidAPI-Host': 'tiktok-download-without-watermark.p.rapidapi.com'
        }
      };

      const response = await axios.request(options);

      if (response.data && response.data.data && response.data.data.play) {
        return response.data.data.play;
      }

      this.logger.error('Unexpected response format from API', response.data);
      return null;
    } catch (error) {
      this.logger.error('Error fetching video from API', error.message);
      return null;
    }
  }
}
