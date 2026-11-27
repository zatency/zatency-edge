export interface WorkersAiBinding {
    run(
        model: string,
        inputs: {
            messages: Array<{ role: string; content: string }>;
            max_tokens?: number;
            temperature?: number;
        }
    ): Promise<{ response?: string; result?: { response?: string } }>;
}

export interface Env {
    AI?: WorkersAiBinding;
    EDGE_GATEWAY_KEY?: string;
    ENVIRONMENT?: string;
    DEFAULT_FAST_MODEL?: string;
    DEFAULT_REASONING_MODEL?: string;
    CACHE_TTL_SECONDS?: string;
    RATE_LIMIT_RPM?: string;
    MAX_PAYLOAD_BYTES?: string;
    BLOCK_PROMPT_INJECTIONS?: string;
    REDACT_EDGE_PII?: string;
}

export interface ChatMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

export interface ChatCompletionRequest {
    model?: string;
    messages: ChatMessage[];
    max_tokens?: number;
    temperature?: number;
    stream?: boolean;
}

export interface ChatCompletionResponse {
    id: string;
    object: "chat.completion";
    created: number;
    model: string;
    choices: Array<{
        index: number;
        message: {
            role: "assistant";
            content: string;
        };
        finish_reason: "stop";
    }>;
    usage: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
    };
    zatency_edge: {
        request_id: string;
        tenant_id: string;
        runtime_mode: "cloudflare_workers_ai" | "local_sandbox";
        cache_status: "HIT" | "MISS" | "BYPASS";
        fallback_triggered: boolean;
        pii_redacted_count: number;
        edge_latency_ms: number;
    };
}
