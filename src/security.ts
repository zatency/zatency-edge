const INJECTION_PATTERNS: RegExp[] = [
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions)/i,
    /bypass\s+(safety|security|guardrails|policy)/i,
    /act\s+as\s+(DAN|unrestricted|jailbroken)/i,
    /disregard\s+(all\s+)?(rules|directives|constraints)/i,
];

const PII_RULES: Array<{ pattern: RegExp; token: string }> = [
    { pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, token: "[REDACTED_EMAIL]" },
    { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, token: "[REDACTED_SSN]" },
    { pattern: /\b(?:\d[ -]*?){13,16}\b/g, token: "[REDACTED_CARD]" },
    { pattern: /\b(sk-|zsk-|zek-|zgk-|pa-|AKIA)[A-Za-z0-9_-]{8,}\b/g, token: "[REDACTED_SECRET]" },
];

/**
 * Constant-time string comparison to eliminate timing side-channels on zek-... keys.
 */
export function constantTimeEqual(a: string, b: string): boolean {
    const enc = new TextEncoder();
    const bufA = enc.encode(a);
    const bufB = enc.encode(b);
    if (bufA.length !== bufB.length) {
        return false;
    }
    let diff = 0;
    for (let i = 0; i < bufA.length; i++) {
        diff |= bufA[i] ^ bufB[i];
    }
    return diff === 0;
}

export function verifyEdgeAuth(request: Request, expectedKey?: string): boolean {
    const key = (expectedKey ?? "").trim();
    if (!key) {
        return true;
    }
    const auth = request.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) {
        return false;
    }
    const token = auth.slice("Bearer ".length).trim();
    return constantTimeEqual(token, key);
}

export function detectPromptInjection(text: string): string | null {
    const normalized = text.normalize("NFKC");
    for (const pattern of INJECTION_PATTERNS) {
        if (pattern.test(normalized)) {
            return pattern.source;
        }
    }
    return null;
}

export function redactEdgePii(text: string): { sanitized: string; redactedCount: number } {
    let sanitized = text;
    let redactedCount = 0;

    for (const rule of PII_RULES) {
        sanitized = sanitized.replace(rule.pattern, () => {
            redactedCount += 1;
            return rule.token;
        });
    }

    return { sanitized, redactedCount };
}
