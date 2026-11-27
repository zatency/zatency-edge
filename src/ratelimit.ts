interface BucketEntry {
    count: number;
    windowStartMs: number;
}

const tenantBuckets = new Map<string, BucketEntry>();

export interface RateLimitResult {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetSeconds: number;
}

/**
 * Isolate-local fixed-window RPM limiter protecting Workers AI upstream quotas.
 */
export function checkTenantRateLimit(
    tenantId: string,
    rpmLimit: number,
    nowMs: number = Date.now()
): RateLimitResult {
    if (rpmLimit <= 0) {
        return { allowed: true, limit: 0, remaining: 0, resetSeconds: 60 };
    }

    const windowMs = 60_000;
    const existing = tenantBuckets.get(tenantId);

    if (!existing || nowMs - existing.windowStartMs >= windowMs) {
        tenantBuckets.set(tenantId, { count: 1, windowStartMs: nowMs });
        return {
            allowed: true,
            limit: rpmLimit,
            remaining: Math.max(0, rpmLimit - 1),
            resetSeconds: 60,
        };
    }

    const resetSeconds = Math.max(1, Math.ceil((existing.windowStartMs + windowMs - nowMs) / 1000));
    if (existing.count >= rpmLimit) {
        return {
            allowed: false,
            limit: rpmLimit,
            remaining: 0,
            resetSeconds,
        };
    }

    existing.count += 1;
    return {
        allowed: true,
        limit: rpmLimit,
        remaining: Math.max(0, rpmLimit - existing.count),
        resetSeconds,
    };
}
