import { trace, SpanStatusCode, type Tracer } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { NodeSDK } from "@opentelemetry/sdk-node";

let sdkStarted = false;
let sdk: NodeSDK | null = null;

/** In-memory observability & FinOps counters exported at GET /metrics. */
const metrics = {
  totalRequests: 0,
  cacheHits: 0,
  cacheMisses: 0,
  rateLimitBlocks: 0,
  abortedStreams: 0,
  groqCalls: 0,
  visionCalls: 0,
  tokensSavedByCache: 0,
  tokensGenerated: 0,
  dlqJobsMoved: 0,
  latenciesMs: [] as number[],
};

export function initTelemetry(): { enabled: boolean; endpoint: string | null } {
  const endpoint = (process.env["OTEL_EXPORTER_OTLP_ENDPOINT"] || "").trim() || null;
  if (!sdkStarted && endpoint) {
    const exporter = new OTLPTraceExporter({ url: endpoint });
    sdk = new NodeSDK({
      serviceName: process.env["OTEL_SERVICE_NAME"] || "mindspace-api",
      traceExporter: exporter,
    });
    sdk.start();
    sdkStarted = true;
  }
  return { enabled: Boolean(endpoint), endpoint };
}

export async function shutdownTelemetry(): Promise<void> {
  if (sdk) {
    await sdk.shutdown().catch(() => {});
    sdk = null;
    sdkStarted = false;
  }
}

export function getTracer(): Tracer {
  return trace.getTracer("mindspace-api");
}

export async function withSpan<T>(
  name: string,
  attrs: Record<string, string | number | boolean>,
  fn: () => Promise<T>,
): Promise<T> {
  const tracer = getTracer();
  return tracer.startActiveSpan(name, { attributes: attrs }, async (span) => {
    try {
      const result = await fn();
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      span.recordException(err instanceof Error ? err : new Error(String(err)));
      throw err;
    } finally {
      span.end();
    }
  });
}

export function recordLatency(ms: number): void {
  metrics.totalRequests += 1;
  metrics.latenciesMs.push(ms);
  if (metrics.latenciesMs.length > 500) {
    metrics.latenciesMs.shift();
  }
}

export function recordCacheEvent(hit: boolean, estimatedTokens = 0): void {
  if (hit) {
    metrics.cacheHits += 1;
    metrics.tokensSavedByCache += estimatedTokens;
  } else {
    metrics.cacheMisses += 1;
  }
}

export function recordRateLimitBlock(): void {
  metrics.rateLimitBlocks += 1;
}

export function recordAbortedStream(): void {
  metrics.abortedStreams += 1;
}

export function recordTokensGenerated(count: number): void {
  metrics.tokensGenerated += count;
}

export function recordDlqMove(): void {
  metrics.dlqJobsMoved += 1;
}

export function recordLlmCall(isVision = false): void {
  metrics.groqCalls += 1;
  if (isVision) {
    metrics.visionCalls += 1;
  }
}

export function getMetricsSnapshot() {
  const sorted = [...metrics.latenciesMs].sort((a, b) => a - b);
  const p95Index = sorted.length > 0 ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
  const p95LatencyMs = sorted[p95Index] ?? 0;
  const avgLatencyMs =
    metrics.latenciesMs.length > 0
      ? metrics.latenciesMs.reduce((acc, v) => acc + v, 0) / metrics.latenciesMs.length
      : 0;
  const totalCacheChecks = metrics.cacheHits + metrics.cacheMisses;

  return {
    totalRequests: metrics.totalRequests,
    groqCalls: metrics.groqCalls,
    visionCalls: metrics.visionCalls,
    avgLatencyMs: Number(avgLatencyMs.toFixed(2)),
    cacheHits: metrics.cacheHits,
    cacheMisses: metrics.cacheMisses,
    cacheHitRate: totalCacheChecks > 0 ? Number((metrics.cacheHits / totalCacheChecks).toFixed(4)) : 0,
    rateLimitBlocks: metrics.rateLimitBlocks,
    abortedStreams: metrics.abortedStreams,
    tokensGenerated: metrics.tokensGenerated,
    tokensSavedByCache: metrics.tokensSavedByCache,
    dlqJobsMoved: metrics.dlqJobsMoved,
    p95LatencyMs: Number(p95LatencyMs.toFixed(2)),
  };
}
