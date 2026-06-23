import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosResponse } from 'axios';

const TIKWM_API_URL = 'https://www.tikwm.com/api/';
const TIKWM_HOST = 'https://www.tikwm.com';
const REQUEST_TIMEOUT_MS = 7000;
const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [300, 900];
// Telegram refuses to download files larger than ~20 MB when sending by URL.
const TELEGRAM_URL_SIZE_LIMIT = 20 * 1024 * 1024;
// Global ceiling on concurrent tikwm calls. A single bot instance shares one
// outbound IP, so a burst of users (each retried up to 3x) can hammer the
// public tikwm API and get the IP banned, taking the service down for everyone.
// When the ceiling is reached we fail fast with BUSY rather than queueing — for
// a bot, an immediate "try again" is more honest than a silently stalled reply.
const MAX_CONCURRENT = 4;

export type VideoFailureReason =
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'TOO_LARGE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'BUSY'
  | 'UNKNOWN';

export type GetVideoResult =
  | { status: 'ok'; url: string }
  | { status: 'error'; reason: VideoFailureReason };

interface TikwmResponse {
  code: number;
  msg?: string;
  data?: {
    play?: string;
    size?: number;
  };
}

@Injectable()
export class TiktokService {
  private readonly logger = new Logger(TiktokService.name);
  // Number of resolveVideo calls currently talking to tikwm. Guards the global
  // MAX_CONCURRENT ceiling above. Incremented before the network work and
  // decremented in a finally so a slot can never leak on an error path.
  private inFlightCount = 0;

  async resolveVideo(tiktokUrl: string): Promise<GetVideoResult> {
    if (this.inFlightCount >= MAX_CONCURRENT) {
      this.logger.warn(
        `tikwm concurrency ceiling reached (${this.inFlightCount}/${MAX_CONCURRENT}); rejecting request as BUSY`,
      );
      return { status: 'error', reason: 'BUSY' };
    }

    this.inFlightCount++;
    try {
      return await this.resolveVideoUnthrottled(tiktokUrl);
    } finally {
      this.inFlightCount--;
    }
  }

  private async resolveVideoUnthrottled(
    tiktokUrl: string,
  ): Promise<GetVideoResult> {
    let response: AxiosResponse<TikwmResponse>;
    try {
      response = await this.requestWithRetry(tiktokUrl);
    } catch (error) {
      return { status: 'error', reason: this.classifyRequestError(error) };
    }

    const { code, msg, data } = response.data ?? {};

    if (code !== 0 || !data?.play) {
      this.logger.error(
        `tikwm API returned an error (code=${code}, msg=${msg ?? 'n/a'})`,
      );
      return { status: 'error', reason: this.classifyApiError(msg) };
    }

    if (typeof data.size === 'number' && data.size > TELEGRAM_URL_SIZE_LIMIT) {
      this.logger.warn(
        `Video exceeds Telegram send-by-URL limit (size=${data.size} bytes)`,
      );
      return { status: 'error', reason: 'TOO_LARGE' };
    }

    // tikwm returns either a full URL or a relative path starting with /
    const playUrl = data.play.startsWith('/')
      ? `${TIKWM_HOST}${data.play}`
      : data.play;

    // Defense-in-depth: only relay http(s) URLs from the third-party API to
    // Telegram, never something like data:/javascript:/ftp:.
    if (!this.isHttpUrl(playUrl)) {
      this.logger.error(`tikwm returned a non-http(s) play URL: ${playUrl}`);
      return { status: 'error', reason: 'UNKNOWN' };
    }

    return { status: 'ok', url: playUrl };
  }

  private async requestWithRetry(
    tiktokUrl: string,
  ): Promise<AxiosResponse<TikwmResponse>> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        return await axios.post<TikwmResponse>(
          TIKWM_API_URL,
          new URLSearchParams({ url: tiktokUrl }),
          { timeout: REQUEST_TIMEOUT_MS },
        );
      } catch (error) {
        lastError = error;
        if (attempt === MAX_RETRIES || !this.isTransient(error)) {
          throw error;
        }
        const backoff =
          RETRY_BACKOFF_MS[attempt] ??
          RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1];
        await this.delay(backoff);
      }
    }
    // Unreachable: the loop above always returns or throws.
    throw lastError;
  }

  // Retry only on transport-level transients (timeout, network, 5xx, 429).
  // Never retry application-level tikwm errors (a non-zero code is definitive).
  private isTransient(error: any): boolean {
    if (!error) return false;
    if (error.code === 'ECONNABORTED') return true;
    const status = error.response?.status;
    if (status !== undefined) return status >= 500 || status === 429;
    return typeof error.code === 'string';
  }

  private classifyRequestError(error: any): VideoFailureReason {
    const message =
      error instanceof Error ? error.message : String(error?.message ?? error);
    this.logger.error(`Error fetching video from tikwm API: ${message}`);

    const status = error?.response?.status;
    if (error?.code === 'ECONNABORTED') return 'TIMEOUT';
    if (status === 429) return 'RATE_LIMITED';
    if (status !== undefined && status >= 500) return 'NETWORK';
    if (status === undefined && typeof error?.code === 'string') return 'NETWORK';
    return 'UNKNOWN';
  }

  private classifyApiError(msg?: string): VideoFailureReason {
    // tikwm signals throttling as a non-zero code with a "...limit..." message.
    if (msg && msg.toLowerCase().includes('limit')) return 'RATE_LIMITED';
    return 'NOT_FOUND';
  }

  private isHttpUrl(url: string): boolean {
    try {
      const { protocol } = new URL(url);
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
