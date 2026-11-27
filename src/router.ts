import { ChatCompletionRequest, ChatCompletionResponse, ChatMessage, Env } from "./types";

export function selectTargetModel(req: ChatCompletionRequest, env: Env): string {
    const fastModel = env.DEFAULT_FAST_MODEL ?? "@cf/meta/llama-3.2-3b-instruct";
    const reasoningModel =
        env.DEFAULT_REASONING_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

    if (req.model && req.model !== "auto" && req.model !== "zatency-edge-auto") {
        return req.model;
    }

    const combinedChars = req.messages.reduce((acc, m) => acc + m.content.length, 0);
    const lastPrompt = req.messages.at(-1)?.content.toLowerCase() ?? "";
    const requiresDeepReasoning =
        combinedChars > 600 ||
        /\b(architect|analyze|compare|synthesize|audit|contract|multi-step)\b/.test(lastPrompt);

    return requiresDeepReasoning ? reasoningModel : fastModel;
}

export async function sha256Hex(payload: string): Promise<string> {
    const data = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

function estimateTokens(text: string): number {
    return Math.max(1, Math.ceil(text.length / 4));
}

export async function executeEdgeInference(
    req: ChatCompletionRequest,
    sanitizedMessages: ChatMessage[],
    targetModel: string,
    env: Env,
    meta: {
        requestId: string;
        tenantId: string;
        cacheStatus: "HIT" | "MISS" | "BYPASS";
        piiRedactedCount: number;
        startedAt: number;
    }
): Promise<ChatCompletionResponse> {
    const fastFallbackModel = env.DEFAULT_FAST_MODEL ?? "@cf/meta/llama-3.2-3b-instruct";
    const promptText = sanitizedMessages.map((m) => m.content).join("\n");

    let activeModel = targetModel;
    let assistantContent = "";
    let fallbackTriggered = false;
    let runtimeMode: "cloudflare_workers_ai" | "local_sandbox" = "local_sandbox";

    if (env.AI && typeof env.AI.run === "function") {
        runtimeMode = "cloudflare_workers_ai";
        try {
            const aiResult = await env.AI.run(activeModel, {
                messages: sanitizedMessages,
                max_tokens: req.max_tokens ?? 512,
                temperature: req.temperature ?? 0.2,
            });
            assistantContent =
                aiResult.response ??
                aiResult.result?.response ??
                "No response returned from Cloudflare Workers AI.";
        } catch (primaryErr) {
            if (activeModel !== fastFallbackModel) {
                fallbackTriggered = true;
                activeModel = fastFallbackModel;
                const fallbackResult = await env.AI.run(activeModel, {
                    messages: sanitizedMessages,
                    max_tokens: req.max_tokens ?? 512,
                    temperature: req.temperature ?? 0.2,
                });
                assistantContent =
                    fallbackResult.response ??
                    fallbackResult.result?.response ??
                    "No response returned from fallback Workers AI model.";
            } else {
                throw primaryErr;
            }
        }
    } else {
        const lastUserMsg =
            sanitizedMessages.filter((m) => m.role === "user").at(-1)?.content ?? "";
        assistantContent = `[Zatency Edge Sandbox • ${activeModel}] Processed edge request safely: "${lastUserMsg}"`;
    }

    const promptTokens = estimateTokens(promptText);
    const completionTokens = estimateTokens(assistantContent);
    const elapsedMs = Math.max(0.1, Number((performance.now() - meta.startedAt).toFixed(2)));

    return {
        id: `chatcmpl-${meta.requestId}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: activeModel,
        choices: [
            {
                index: 0,
                message: {
                    role: "assistant",
                    content: assistantContent,
                },
                finish_reason: "stop",
            },
        ],
        usage: {
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
            total_tokens: promptTokens + completionTokens,
        },
        zatency_edge: {
            request_id: meta.requestId,
            tenant_id: meta.tenantId,
            runtime_mode: runtimeMode,
            cache_status: meta.cacheStatus,
            fallback_triggered: fallbackTriggered,
            pii_redacted_count: meta.piiRedactedCount,
            edge_latency_ms: elapsedMs,
        },
    };
}
