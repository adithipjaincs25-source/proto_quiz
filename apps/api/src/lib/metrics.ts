import type { Pool } from 'pg';
import type { RealtimeHub } from '@/lib/realtime.js';

export class MetricsRegistry {
  public httpRequestsTotal = 0;
  public httpErrorsTotal = 0;
  public durationSumMs = 0;
  public durationCount = 0;
  public cacheHits = 0;
  public cacheMisses = 0;
  public writeQueueDepth = 0;

  recordRequest(durationMs: number, statusCode: number): void {
    this.httpRequestsTotal++;
    if (statusCode >= 500) this.httpErrorsTotal++;
    this.durationSumMs += durationMs;
    this.durationCount++;
  }

  renderPrometheus(params: { pgPool?: Pool; hub?: RealtimeHub }): string {
    const totalCount = params.pgPool ? (params.pgPool as unknown as { totalCount?: number }).totalCount ?? 0 : 0;
    const idleCount = params.pgPool ? (params.pgPool as unknown as { idleCount?: number }).idleCount ?? 0 : 0;
    const sseActive = params.hub?.connectionCount ?? 0;

    return [
      '# HELP http_requests_total Total HTTP requests handled',
      '# TYPE http_requests_total counter',
      `http_requests_total ${this.httpRequestsTotal}`,
      '# HELP http_errors_total Total HTTP 5xx responses',
      '# TYPE http_errors_total counter',
      `http_errors_total ${this.httpErrorsTotal}`,
      '# HELP http_request_duration_ms_sum Sum of HTTP request durations in ms',
      '# TYPE http_request_duration_ms_sum counter',
      `http_request_duration_ms_sum ${this.durationSumMs.toFixed(2)}`,
      '# HELP sse_connections_active Active SSE connections on this instance',
      '# TYPE sse_connections_active gauge',
      `sse_connections_active ${sseActive}`,
      '# HELP pg_pool_total Total PostgreSQL pool connections',
      '# TYPE pg_pool_total gauge',
      `pg_pool_total ${totalCount}`,
      '# HELP pg_pool_idle Idle PostgreSQL pool connections',
      '# TYPE pg_pool_idle gauge',
      `pg_pool_idle ${idleCount}`,
      '# HELP cache_hits_total L1/Redis cache hits',
      '# TYPE cache_hits_total counter',
      `cache_hits_total ${this.cacheHits}`,
      '# HELP cache_misses_total L1/Redis cache misses',
      '# TYPE cache_misses_total counter',
      `cache_misses_total ${this.cacheMisses}`,
      '# HELP write_queue_depth Current async write queue depth',
      '# TYPE write_queue_depth gauge',
      `write_queue_depth ${this.writeQueueDepth}`,
      '',
    ].join('\n');
  }
}
