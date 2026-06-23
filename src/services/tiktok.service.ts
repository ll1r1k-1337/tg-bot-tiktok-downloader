import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosResponse } from 'axios';
import { CircuitBreaker } from './circuit-breaker';

const TIKWM_API_URL = 'https://www.tikwm.com/api/';
const TIKWM_HOST = 'https://www.tikwm.com';
const REQUEST_TIMEOUT_MS = 7000;
const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [300, 900];
// Telegram refuses to download files larger than ~20 MB when sending by URL.
const TELEGRAM_URL_SIZE_LIMIT = 20 * 1024 * 1024;
// Trip the breaker after this many consecutive infrastructure failures, then
// keep it OPEN for this long before admitting a single probe request.
const BREAKER_FAILURE_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 30_000;

export type VideoFailureReason =
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'TOO_LARGE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'SERVICE_UNAVAILABLE'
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
  // In-memory circuit breaker around the tikwm dependency. An instance field
  // (not a module singleton) so it matches Nest's default singleton-per-process
  // scope — correct under the single-replica mandate — and stays isolated
  // between unit tests that each `new TiktokService()`.
  private readonly breaker = new CircuitBreaker({
    failureThreshold: BREAKER_FAILURE_THRESHOLD,
    cooldownMs: BREAKER_COOLDOWN_MS,
  });

  async resolveVideo(tiktokUrl: string): Promise<GetVideoResult> {
    // Short-circuit while the breaker is OPEN: skip axios entirely so a tikwm
    // outage doesn't cost every user up to 7s × 3 attempts. This is not itself
    // a new failure, so we record nothing here.
    if (!this.breaker.canRequest()) {
      this.logger.warn('tikwm circuit breaker is OPEN — short-circuiting');
      return { status: 'error', reason: 'SERVICE_UNAVAILABLE' };
    }

    let response: AxiosResponse<TikwmResponse>;
    try {
      response = await this.requestWithRetry(tiktokUrl);
    } catch (error) {
      // Thrown transport errors (timeout/network/5xx/429) are infrastructure
      // failures — count them toward tripping the breaker.
      this.breaker.onFailure();
      return { status: 'error', reason: this.classifyRequestError(error) };
    }

    // A Cloudflare challenge (or any proxy hiccup) returns HTML / a non-JSON
    // body with HTTP 200, so axios doesn't throw. Detect it by the absence of a
    // numeric `code`: that is a service failure, NOT a missing video. Treating
    // it as NOT_FOUND would mislead users with "video deleted / private".
    if (!this.isTikwmJson(response.data)) {
      this.logger.error(
        // Log only the shape/headers, never the body (could be a full HTML page).
        `tikwm returned a non-JSON response (type=${typeof response.data}, ` +
          `content-type=${response.headers?.['content-type'] ?? 'n/a'})`,
      );
      this.breaker.onFailure();
      return { status: 'error', reason: 'SERVICE_UNAVAILABLE' };
    }

    // The service answered with a well-formed JSON body — the dependency is
    // healthy regardless of the application-level outcome below.
    this.breaker.onSuccess();

    const { code, msg, data } = response.data;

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

  // A genuine tikwm JSON response is an object carrying a numeric `code`.
  // A string/HTML body (Cloudflare challenge, error page) or a missing/empty
  // body fails this check and is treated as a service failure, not NOT_FOUND.
  private isTikwmJson(data: unknown): data is TikwmResponse {
    return (
      typeof data === 'object' &&
      data !== null &&
      typeof (data as { code?: unknown }).code === 'number'
    );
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
