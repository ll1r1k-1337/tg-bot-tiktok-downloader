import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosResponse } from 'axios';

const TIKWM_API_URL = 'https://www.tikwm.com/api/';
const TIKWM_HOST = 'https://www.tikwm.com';
const REQUEST_TIMEOUT_MS = 7000;
const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [300, 900];
// Transport-level error codes (axios/Node) we treat as transient network
// failures worth a retry. Anything else with a string `code` (e.g.
// ERR_BAD_OPTION, ERR_FR_TOO_MANY_REDIRECTS) is a definitive client error and
// must not be retried.
const NETWORK_ERROR_CODES = new Set([
  'ECONNABORTED', // axios timeout
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);
// Telegram refuses to download files larger than ~20 MB when sending by URL.
const TELEGRAM_URL_SIZE_LIMIT = 20 * 1024 * 1024;

export type VideoFailureReason =
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'TOO_LARGE'
  | 'TIMEOUT'
  | 'NETWORK'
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

  async resolveVideo(tiktokUrl: string): Promise<GetVideoResult> {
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
      // Log only the host, never the full URL: play links can carry signed
      // tokens / query params we don't want in logs.
      this.logger.error(
        `tikwm returned a non-http(s) play URL (host=${this.hostOf(playUrl)})`,
      );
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
  // Never retry application-level tikwm errors (a non-zero code is definitive)
  // nor definitive client-side errors (4xx, non-network error codes).
  private isTransient(error: any): boolean {
    if (!error) return false;
    const status = error.response?.status;
    if (status !== undefined) return status >= 500 || status === 429;
    return typeof error.code === 'string' && NETWORK_ERROR_CODES.has(error.code);
  }

  private classifyRequestError(error: any): VideoFailureReason {
    const message =
      error instanceof Error ? error.message : String(error?.message ?? error);
    this.logger.error(`Error fetching video from tikwm API: ${message}`);

    const status = error?.response?.status;
    if (error?.code === 'ECONNABORTED') return 'TIMEOUT';
    if (status === 429) return 'RATE_LIMITED';
    if (status !== undefined && status >= 500) return 'NETWORK';
    if (
      status === undefined &&
      typeof error?.code === 'string' &&
      NETWORK_ERROR_CODES.has(error.code)
    ) {
      return 'NETWORK';
    }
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

  // Best-effort host for logging without leaking the full URL (path/query).
  private hostOf(url: string): string {
    try {
      return new URL(url).host || '[no-host]';
    } catch {
      return '[unparseable]';
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
