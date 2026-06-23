import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectBot } from 'nestjs-telegraf';
import { Telegraf } from 'telegraf';

// How often we ping Telegram to confirm the bot can still reach the API.
const HEARTBEAT_INTERVAL_MS = 30_000;
// Per-pulse timeout: telegraf has no per-call timeout, so we race getMe()
// against this to avoid a hung request piling up during a network partition.
const HEARTBEAT_TIMEOUT_MS = 10_000;
// A pulse older than this means several heartbeats in a row failed (≈3× the
// interval) — treat the bot as unhealthy so the liveness probe restarts it.
// Keep this >= the Helm probe's failureThreshold × periodSeconds so Kubernetes
// never kills the pod faster than a single transient blip can recover.
const STALE_THRESHOLD_MS = 90_000;
// Grace window after boot before the first successful pulse must land. The
// initial pulse is fired asynchronously at bootstrap, so allow time for it
// (plus a retry or two) before reporting unhealthy.
const STARTUP_GRACE_MS = 60_000;

/**
 * Tracks whether the long-polling bot can still reach the Telegram API.
 *
 * The process can be alive (HTTP server answering) while Telegraf's long
 * polling is silently dead — e.g. the token was revoked, or there is a network
 * partition to api.telegram.org. A plain "process is up" health check would
 * stay green and the single-replica pod would never be restarted.
 *
 * Telegraf exposes no clean "is polling alive?" signal, so as a pragmatic
 * liveness proxy we periodically call `getMe()` (a real API round-trip, not the
 * cached `botInfo`). A heartbeat is used deliberately instead of user activity:
 * an idle bot receives no updates, and the absence of users must not look like
 * the absence of health.
 */
@Injectable()
export class BotHealthService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(BotHealthService.name);
  private readonly startedAt = Date.now();
  // 0 means "no successful pulse yet" — kept distinct from startedAt so a bot
  // that can never reach Telegram (e.g. revoked token) does not look healthy
  // just because it booted recently.
  private lastHealthyAt = 0;
  // Becomes true once any heartbeat has actually completed (settled). While
  // lastHealthyAt is still 0 this distinguishes "the first pulse is still in
  // flight" (legitimately within the startup grace) from "a pulse already
  // completed and failed" (e.g. a revoked token) — the latter is positive
  // evidence of a problem, so we must not keep reporting healthy.
  private hasCompletedHeartbeat = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(@InjectBot() private readonly bot: Telegraf) {}

  onApplicationBootstrap(): void {
    // Fire one pulse immediately, but do NOT await it — bootstrap must not block
    // on a Telegram round-trip.
    void this.heartbeat();
    this.timer = setInterval(() => {
      void this.heartbeat();
    }, HEARTBEAT_INTERVAL_MS);
    // Don't let the heartbeat timer keep the event loop alive on shutdown.
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /**
   * True while the bot is considered able to reach Telegram. Before the first
   * pulse lands we allow a startup grace window; after it, we require a recent
   * successful pulse.
   */
  isHealthy(): boolean {
    const now = Date.now();
    if (this.lastHealthyAt === 0) {
      // Honour the startup grace ONLY while the first pulse may still be in
      // flight. Once a heartbeat has completed without success, report unhealthy
      // immediately rather than masking a known-bad handshake for the full grace.
      return (
        !this.hasCompletedHeartbeat && now - this.startedAt < STARTUP_GRACE_MS
      );
    }
    return now - this.lastHealthyAt < STALE_THRESHOLD_MS;
  }

  // One liveness pulse. Never throws: a failed/timed-out getMe is caught and
  // logged, and simply leaves lastHealthyAt unadvanced — which is exactly what
  // makes the health state eventually go stale.
  private async heartbeat(): Promise<void> {
    try {
      await this.withTimeout(this.bot.telegram.getMe(), HEARTBEAT_TIMEOUT_MS);
      this.lastHealthyAt = Date.now();
    } catch (error) {
      this.logger.warn(
        `Telegram heartbeat failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      // A pulse has now settled (success or failure) — drop the startup grace.
      this.hasCompletedHeartbeat = true;
    }
  }

  // telegraf's getMe() has no timeout option, so race it against a timer.
  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`getMe timed out after ${ms}ms`)),
        ms,
      );
      // Mirror the heartbeat interval's unref: a per-pulse timer must not keep
      // the event loop alive at shutdown, or a SIGTERM during an in-flight pulse
      // would delay container exit and widen the 409 getUpdates conflict window.
      timer.unref?.();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
}
