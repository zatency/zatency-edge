import { checkTenantRateLimit } from "./ratelimit";
import {
    executeEdgeInference,
    selectTargetModel,
    sha256Hex,
} from "./router";
import {
    detectPromptInjection,
    redactEdgePii,
    verifyEdgeAuth,
} from "./security";
import { ChatCompletionRequest, ChatCompletionResponse, Env } from "./types";

const metricsState = {
    requestsTotal: 0,
    cacheHits: 0,
    cacheMisses: 0,
    rateLimitedTotal: 0,
    injectionsBlocked: 0,
    piiRedactionsTotal: 0,
    fallbacksTotal: 0,
};

function securityHeaders(requestId: string, extra: Record<string, string> = {}): Headers {
    return new Headers({
        "Content-Type": "application/json",
        "X-Request-ID": requestId,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        ...extra,
    });
}

function jsonResponse(
    body: unknown,
    status: number,
    requestId: string,
    extraHeaders: Record<string, string> = {}
): Response {
    return new Response(JSON.stringify(body, null, 2), {
        status,
        headers: securityHeaders(requestId, extraHeaders),
    });
}
export default {
    async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
        const startedAt = performance.now();
        const url = new URL(request.url);
        const requestId =
            request.headers.get("X-Request-ID") ?? `ze-${crypto.randomUUID().slice(0, 12)}`;
        const tenantId = (request.headers.get("X-Tenant-ID") ?? "default").trim() || "default";

        metricsState.requestsTotal += 1;

        if (request.method === "GET" && url.pathname === "/health") {
            return jsonResponse(
                {
                    status: "ok",
                    service: "zatency-edge",
                    version: "0.1.0",
                    runtime: env.AI ? "cloudflare_workers_ai" : "local_sandbox",
                },
                200,
                requestId
            );
        }

        if (request.method === "GET" && url.pathname === "/ready") {
            return jsonResponse(
                {
                    status: "ready",
                    workers_ai_bound: Boolean(env.AI && typeof env.AI.run === "function"),
                    environment: env.ENVIRONMENT ?? "local",
                },
                200,
                requestId
            );
        }

        if (request.method === "GET" && url.pathname === "/metrics") {
            const prom = [
                "# HELP zatency_edge_requests_total Total HTTP requests handled at the edge",
                "# TYPE zatency_edge_requests_total counter",
                `zatency_edge_requests_total ${metricsState.requestsTotal}`,
                "# HELP zatency_edge_cache_hits_total Semantic & exact edge cache hits",
                "# TYPE zatency_edge_cache_hits_total counter",
                `zatency_edge_cache_hits_total ${metricsState.cacheHits}`,
                "# HELP zatency_edge_rate_limited_total Requests rejected by tenant RPM limiter",
                "# TYPE zatency_edge_rate_limited_total counter",
                `zatency_edge_rate_limited_total ${metricsState.rateLimitedTotal}`,
                "# HELP zatency_edge_injections_blocked_total Prompt injections blocked at edge",
                "# TYPE zatency_edge_injections_blocked_total counter",
                `zatency_edge_injections_blocked_total ${metricsState.injectionsBlocked}`,
                "# HELP zatency_edge_pii_redactions_total PII/secret tokens scrubbed at edge",
                "# TYPE zatency_edge_pii_redactions_total counter",
                `zatency_edge_pii_redactions_total ${metricsState.piiRedactionsTotal}`,
                "# HELP zatency_edge_fallbacks_total Circuit-breaker SLM fallbacks executed",
                "# TYPE zatency_edge_fallbacks_total counter",
                `zatency_edge_fallbacks_total ${metricsState.fallbacksTotal}`,
            ].join("\n");

            return new Response(prom, {
                status: 200,
                headers: {
                    "Content-Type": "text/plain; version=0.0.4",
                    "X-Request-ID": requestId,
                },
            });
        }

        if (request.method === "GET" && url.pathname === "/v1/models") {
            const fastModel = env.DEFAULT_FAST_MODEL ?? "@cf/meta/llama-3.2-3b-instruct";
            const reasoningModel =
                env.DEFAULT_REASONING_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
            return jsonResponse(
                {
                    object: "list",
                    data: [
                        { id: "zatency-edge-auto", object: "model", owned_by: "zatency" },
                        { id: fastModel, object: "model", owned_by: "cloudflare-workers-ai" },
                        { id: reasoningModel, object: "model", owned_by: "cloudflare-workers-ai" },
                    ],
                },
                200,
                requestId
            );
        }
        if (request.method === "POST" && url.pathname === "/v1/chat/completions") {
            if (!verifyEdgeAuth(request, env.EDGE_GATEWAY_KEY)) {
                return jsonResponse(
                    { error: { message: "Unauthorized edge gateway token", type: "auth_error" } },
                    401,
                    requestId
                );
            }

            const contentType = request.headers.get("Content-Type") ?? "";
            if (!contentType.toLowerCase().includes("application/json")) {
                return jsonResponse(
                    { error: { message: "Content-Type must be application/json", type: "invalid_request_error" } },
                    415,
                    requestId
                );
            }

            const rpmLimit = Number(env.RATE_LIMIT_RPM ?? "120");
            const rl = checkTenantRateLimit(tenantId, rpmLimit);
            const rlHeaders: Record<string, string> = {
                "X-RateLimit-Limit": String(rl.limit),
                "X-RateLimit-Remaining": String(rl.remaining),
                "X-RateLimit-Reset": String(rl.resetSeconds),
            };

            if (!rl.allowed) {
                metricsState.rateLimitedTotal += 1;
                return jsonResponse(
                    {
                        error: {
                            message: `Tenant '${tenantId}' exceeded edge rate limit (${rpmLimit} RPM)`,
                            type: "rate_limit_exceeded",
                        },
                    },
                    429,
                    requestId,
                    { ...rlHeaders, "Retry-After": String(rl.resetSeconds) }
                );
            }

            const maxBytes = Number(env.MAX_PAYLOAD_BYTES ?? "262144");
            const rawBody = await request.text();
            if (new TextEncoder().encode(rawBody).length > maxBytes) {
                return jsonResponse(
                    { error: { message: `Payload exceeds ${maxBytes} bytes limit`, type: "payload_too_large" } },
                    413,
                    requestId,
                    rlHeaders
                );
            }

            let payload: ChatCompletionRequest;
            try {
                payload = JSON.parse(rawBody) as ChatCompletionRequest;
            } catch {
                return jsonResponse(
                    { error: { message: "Invalid JSON request body", type: "invalid_request_error" } },
                    400,
                    requestId,
                    rlHeaders
                );
            }

            if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
                return jsonResponse(
                    { error: { message: "`messages` must be a non-empty array", type: "invalid_request_error" } },
                    400,
                    requestId,
                    rlHeaders
                );
            }

            const blockInjections = (env.BLOCK_PROMPT_INJECTIONS ?? "true") === "true";
            const redactPii = (env.REDACT_EDGE_PII ?? "true") === "true";

            let totalRedacted = 0;
            const sanitizedMessages = [];

            for (const msg of payload.messages) {
                if (blockInjections) {
                    const matchedRule = detectPromptInjection(msg.content);
                    if (matchedRule) {
                        metricsState.injectionsBlocked += 1;
                        return jsonResponse(
                            {
                                error: {
                                    message: "Request blocked by Zatency Edge Zero-Trust Injection Firewall",
                                    type: "security_policy_violation",
                                    request_id: requestId,
                                },
                            },
                            403,
                            requestId,
                            rlHeaders
                        );
                    }
                }

                if (redactPii) {
                    const { sanitized, redactedCount } = redactEdgePii(msg.content);
                    totalRedacted += redactedCount;
                    sanitizedMessages.push({ ...msg, content: sanitized });
                } else {
                    sanitizedMessages.push(msg);
                }
            }

            metricsState.piiRedactionsTotal += totalRedacted;
            const targetModel = selectTargetModel(payload, env);
            const ttlSeconds = Number(env.CACHE_TTL_SECONDS ?? "300");

            const edgeCache =
                typeof caches !== "undefined" && "default" in caches
                    ? (caches as unknown as { default: Cache }).default
                    : null;

            let cacheKeyRequest: Request | null = null;
            if (edgeCache && ttlSeconds > 0 && (payload.temperature ?? 0.2) <= 0.3) {
                const digest = await sha256Hex(
                    JSON.stringify({ tenantId, model: targetModel, messages: sanitizedMessages })
                );
                cacheKeyRequest = new Request(`https://zatency.internal{digest}`);
                const cached = await edgeCache.match(cacheKeyRequest);
                if (cached) {
                    metricsState.cacheHits += 1;
                    const cachedBody = (await cached.json()) as ChatCompletionResponse;
                    cachedBody.zatency_edge.request_id = requestId;
                    cachedBody.zatency_edge.cache_status = "HIT";
                    cachedBody.zatency_edge.edge_latency_ms = Math.max(
                        0.1,
                        Number((performance.now() - startedAt).toFixed(2))
                    );
                    return jsonResponse(cachedBody, 200, requestId, {
                        ...rlHeaders,
                        "X-Zatency-Cache": "HIT",
                    });
                }
            }

            metricsState.cacheMisses += 1;
            const result = await executeEdgeInference(
                payload,
                sanitizedMessages,
                targetModel,
                env,
                {
                    requestId,
                    tenantId,
                    cacheStatus: edgeCache ? "MISS" : "BYPASS",
                    piiRedactedCount: totalRedacted,
                    startedAt,
                }
            );

            if (result.zatency_edge.fallback_triggered) {
                metricsState.fallbacksTotal += 1;
            }

            if (edgeCache && cacheKeyRequest && ttlSeconds > 0) {
                const cacheable = new Response(JSON.stringify(result), {
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": `public, max-age=${ttlSeconds}`,
                    },
                });
                if (ctx && typeof ctx.waitUntil === "function") {
                    ctx.waitUntil(edgeCache.put(cacheKeyRequest, cacheable));
                } else {
                    await edgeCache.put(cacheKeyRequest, cacheable);
                }
            }

            return jsonResponse(result, 200, requestId, {
                ...rlHeaders,
                "X-Zatency-Cache": result.zatency_edge.cache_status,
                "X-Zatency-Model": result.model,
            });
        }

        return jsonResponse(
            { error: { message: `Route ${request.method} ${url.pathname} not found` } },
            404,
            requestId
        );
    },
};
