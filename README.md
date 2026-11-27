# Zatency Edge

**Enterprise Zero-Trust Edge AI Gateway & Semantic Cache Runtime built on Cloudflare Workers AI.**

Deploys globally across Cloudflare’s edge network in TypeScript—combining sub-50ms edge inference, automatic Small Language Model (SLM) complexity routing, circuit-breaker failover, NFKC prompt-injection defense, inline PII redaction, per-tenant RPM rate limiting, and Edge Cache deduplication behind an OpenAI-compatible API.

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![TypeScript 5.7+](https://img.shields.io/badge/TypeScript-5.7%2B-3178C6?logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Cloudflare Workers AI](https://img.shields.io/badge/Cloudflare-Workers%20AI-F38020?logo=cloudflare&logoColor=white)](https://cloudflare.com)
[![Engineered by Zatency](https://img.shields.io/badge/Engineered%20by-Zatency-0f172a.svg)](https://zatency.com)

---

## Architecture Overview

```text
                       ┌──────────────────────────────────────┐
                       │  Client / Edge App / Mobile Runtime  │
                       │  POST /v1/chat/completions           │
                       └──────────────────┬───────────────────┘
                                          │
                                          ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                          Zatency Edge (Cloudflare Worker)                       │
│                                                                                 │
│  1. Zero-Trust Edge Firewall   ──► Constant-time zek-... auth + NFKC anti-jailbreak│
│  2. Edge PII & Rate Limiter    ──► Per-tenant RPM guard + inline PII/secret scrub│
│  3. Edge Cache Lookup          ──► SHA-256 tenant-scoped deduplication           │
│  4. Dynamic SLM Router         ──► Complexity routing + circuit-breaker failover │
└─────────────────────────────────────────┬───────────────────────────────────────┘
                                          │
                                          ▼
                       ┌──────────────────────────────────────┐
                       │  Cloudflare Workers AI               │
                       │  (Llama 3.2 3B / Llama 3.3 70B FP8)  │
                       └──────────────────────────────────────┘
```

### Core Capabilities
* **Native Cloudflare Workers AI Execution:** Connects directly to `env.AI` (`@cf/meta/llama-3.2-3b-instruct` for fast tasks, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for multi-step reasoning) with automatic circuit-breaker fallback.
* **Edge Zero-Trust Security:** Enforces constant-time Bearer key verification (`zek-...`), NFKC Unicode normalization against prompt injections, per-tenant RPM rate limiting, and inline PII/secret redaction before inference.
* **Tenant-Isolated Edge Cache:** Caches deterministic completions (`temperature <= 0.3`) via `caches.default` scoped by `X-Tenant-ID` across Cloudflare PoPs.
* **Zero-Config Local Sandbox:** Boots immediately via `npm test` or `npx wrangler dev` in local sandbox mode without needing live API credentials.

---

## Quickstart (30 Seconds)

```bash
git clone https://github.com/zatency/zatency-edge.git
cd zatency-edge
npm install

# Run TypeScript strict typecheck & automated Vitest suite
npm run typecheck
npm test

# Start local Cloudflare Worker dev server on port 8787
npm run dev
```

### Deploy to Cloudflare Workers
```bash
# Optional: configure an edge gateway Bearer key
npx wrangler secret put EDGE_GATEWAY_KEY

# Deploy globally to Cloudflare's edge network
npm run deploy
```

---

## API Reference

### OpenAI-Compatible Edge Inference (`POST /v1/chat/completions`)
```bash
curl -X POST http://localhost:8787/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "X-Tenant-ID: acme-corp" \
  -d '{
    "model": "zatency-edge-auto",
    "messages": [
      {"role": "user", "content": "Summarize our zero-trust edge inference architecture."}
    ]
  }'
```

---

## Configuration

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DEFAULT_FAST_MODEL` | `@cf/meta/llama-3.2-3b-instruct` | Primary low-latency Workers AI SLM for routine prompts. |
| `DEFAULT_REASONING_MODEL` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Deep-reasoning Workers AI model for complex tasks. |
| `CACHE_TTL_SECONDS` | `300` | Cloudflare Edge Cache TTL for deterministic prompts. |
| `RATE_LIMIT_RPM` | `120` | Per-tenant requests-per-minute ceiling (`HTTP 429` on breach). |
| `MAX_PAYLOAD_BYTES` | `262144` | Maximum allowed JSON request payload size (`256 KB`). |
| `EDGE_GATEWAY_KEY` | *(empty — open local mode)* | Constant-time Bearer token (`zek-...`) enforced on `/v1/*`. |

---

## Observability Endpoints
* **`GET /health`** — Edge liveness probe and active runtime mode (`cloudflare_workers_ai` vs. `local_sandbox`).
* **`GET /ready`** — Readiness probe verifying `env.AI` binding state.
* **`GET /metrics`** — Prometheus metrics (`zatency_edge_requests_total`, `zatency_edge_cache_hits_total`, `zatency_edge_rate_limited_total`, `zatency_edge_injections_blocked_total`, `zatency_edge_pii_redactions_total`, `zatency_edge_fallbacks_total`).
* **`GET /v1/models`** — Lists available edge routing profiles and Cloudflare Workers AI models.

---

## Open-Core vs. Enterprise Edition

| Capability | Community Edition (Apache 2.0) | Zatency Edge Enterprise |
| :--- | :---: | :---: |
| Cloudflare Workers AI routing & circuit-breaker fallback | ✅ | ✅ |
| NFKC prompt-injection firewall & inline PII redaction | ✅ | ✅ |
| Tenant-scoped Edge Cache (`caches.default`) & RPM limiter | ✅ | ✅ |
| OpenAI-compatible `/v1/chat/completions` & `/metrics` | ✅ | ✅ |
| Distributed semantic vector caching via Cloudflare Vectorize | Roadmap | ✅ |
| Global multi-region token quota enforcement (Durable Objects) | — | ✅ |
| Custom fine-tuned LoRA SLM weights on Workers AI | — | ✅ |
| Immutable SOC 2 / HIPAA / EU AI Act edge audit log export | — | ✅ |

Need dedicated Cloudflare Enterprise deployment, custom edge SLMs, or enterprise SLAs?  
👉 **[Schedule an Architecture Session at zatency.com](https://zatency.com/contact)**

## License
Licensed under the [Apache License 2.0](LICENSE).
