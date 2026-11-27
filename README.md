# zatency-edge — Global Zero-Trust Edge AI Gateway & Semantic Cache Runtime

**Sub-50ms Global Inference on Cloudflare Workers AI—Combining Complexity-Based SLM Routing, Circuit-Breaker Failover, NFKC Prompt-Injection Defense, Inline PII Redaction, Per-Tenant RPM Rate Limiting, and Tenant-Isolated Edge Cache Deduplication.**

[![Zatency Platform](https://img.shields.io/badge/Zatency-Platform_v4.2-0F172A?style=flat-square&logo=googlechrome&logoColor=white)](https://zatency.com)
[![Port](https://img.shields.io/badge/Default_Port-8787-2563EB?style=flat-square&logo=cloudflare&logoColor=white)](#api-reference)
[![License](https://img.shields.io/badge/License-Apache_2.0-22C55E?style=flat-square&logo=apache&logoColor=white)](https://www.apache.org/licenses/LICENSE-2.0)
[![Edge Runtime](https://img.shields.io/badge/Runtime-Cloudflare_Workers_AI-F38020?style=flat-square&logo=cloudflare&logoColor=white)](#execution-lifecycle--architecture)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7_plus-3178C6?style=flat-square&logo=typescript&logoColor=white)](#quickstart)

---

## Sections
- [Overview](#overview)
- [Execution Lifecycle & Architecture](#execution-lifecycle--architecture)
- [Core Capabilities](#core-capabilities)
- [Edge Latency & Resilience Benchmarks](#edge-latency--resilience-benchmarks)
- [Quickstart](#quickstart)
- [API Reference](#api-reference)
- [Configuration](#configuration)
- [Security & Observability](#security--observability)
- [Open-Core vs. Enterprise Edition](#open-core-vs-enterprise-edition)
- [Ecosystem Integration](#ecosystem-integration)

---

## Overview

**`zatency-edge`** is the globally distributed edge AI inference gateway and PoP-level security runtime of the **[Zatency Platform](https://github.com/zatency)**. Centralizing all AI inference in a single cloud region introduces unacceptable round-trip latency for mobile, retail, IoT, and distributed enterprise applications—while exposing edge endpoints to unauthenticated abuse and PII leakage.

Engineered in strict **TypeScript** for **Cloudflare Workers AI**, `zatency-edge` executes at the network edge within milliseconds of end users—enforcing constant-time authentication, NFKC prompt-injection defense, per-tenant RPM rate limiting, inline PII/secret redaction, SHA-256 Edge Cache deduplication, and automatic complexity routing across fast and deep-reasoning models with circuit-breaker failover.

---

## Execution Lifecycle & Architecture

`zatency-edge` runs on default local port **`:8787`** (`wrangler dev`) and across global Cloudflare PoPs—inspecting edge requests, serving cached completions, and routing inference across `env.AI` models with automatic fallback to core VPC `zatency-shield` (`:8080`):

```mermaid
sequenceDiagram
    autonumber
    participant Client as Global App / Mobile / IoT Edge
    participant Edge as zatency-edge (:8787 Worker)
    participant EdgeCache as Cloudflare Edge Cache (caches.default)
    participant WorkersAI as Cloudflare Workers AI (env.AI)
    participant Shield as zatency-shield (:8080 Core)

    Client->>+Edge: POST /v1/chat/completions (Bearer zek-..., X-Tenant-ID)
    Edge->>Edge: Constant-time auth, 256KB payload cap & tenant RPM check
    Edge->>Edge: NFKC prompt-injection firewall & inline PII/secret scrub

    alt Security, Quota, or Payload Violation
        Edge-->>Client: 401 / 403 / 413 / 429 Error Response
    else Request Validated
        Edge->>+EdgeCache: Lookup SHA-256 digest (X-Tenant-ID scoped)
        EdgeCache-->>-Edge: Cache HIT (<15ms) or Cache MISS
        opt Cache MISS -> Edge Inference & Failover
            Edge->>+WorkersAI: Complexity route (Llama 3.2 3B / Llama 3.3 70B FP8)
            WorkersAI-->>-Edge: Model completion or circuit-breaker timeout
            opt Circuit Breaker / Failover Triggered
                Edge->>+Shield: Failover to core VPC zatency-shield (:8080)
                Shield-->>-Edge: Core VPC completion
            end
            Edge->>EdgeCache: Populate regional Edge Cache (TTL)
        end
        Edge-->>-Client: 200 OK (OpenAI-compatible JSON)
    end
```

---

## Core Capabilities

- **Native Cloudflare Workers AI Execution:** Connects directly to `env.AI` (`@cf/meta/llama-3.2-3b-instruct` for routine tasks, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for multi-step reasoning) with dynamic complexity routing (`zatency-edge-auto`) and circuit-breaker fallback.
- **Edge Zero-Trust Perimeter Firewall:** Enforces constant-time Bearer key verification (`zek-...`), NFKC Unicode normalization against prompt injections, 256 KB payload size caps, per-tenant RPM rate limiting, and inline PII/secret redaction before inference.
- **Tenant-Isolated Edge Cache:** Caches deterministic completions (`temperature <= 0.3`) via `caches.default` partitioned by `X-Tenant-ID` across global Cloudflare PoPs.
- **Zero-Config Local Sandbox:** Boots immediately via `npm test` or `npm run dev` (`wrangler dev` on port `:8787`) in local sandbox mode without needing live Cloudflare credentials.

---

## Edge Latency & Resilience Benchmarks

| Edge Execution Stage | Runtime Mechanism | Typical Latency | Operational & Security Guarantee |
| :--- | :--- | :---: | :--- |
| **Zero-Trust Ingress & PII Scrub** | V8 Isolate constant-time auth + NFKC guard | **< 1.5 ms** | Blocks injections & redacts PII at nearest PoP |
| **Tenant Edge Cache Hit** | `caches.default` SHA-256 lookup | **< 15 ms (global)** | Zero inference compute cost on repeated queries |
| **Dynamic SLM Complexity Routing** | `Llama 3.2 3B` vs. `Llama 3.3 70B FP8` | **< 50 ms TTFT** | Optimal cost-to-intelligence ratio per prompt |
| **Circuit-Breaker Failover** | Automatic fallback to core `zatency-shield` | **Zero downtime** | Continuous availability across regional outages |

---

## Quickstart

### 1. Run Local Sandbox & Automated Test Suite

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

### 2. Deploy Globally to Cloudflare Workers

```bash
# Optional: configure an edge gateway Bearer key
npx wrangler secret put EDGE_GATEWAY_KEY

# Deploy globally to Cloudflare's edge network
npm run deploy
```

---

## API Reference

All `/v1/*` endpoints support constant-time Bearer token authentication (`Authorization: Bearer zek-...`) when `EDGE_GATEWAY_KEY` is configured and expose Prometheus telemetry at `GET /metrics`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/v1/chat/completions` | OpenAI-compatible edge inference with complexity routing, inline PII redaction, and Edge Cache deduplication. |
| `GET` | `/v1/models` | Lists available edge routing profiles (`zatency-edge-auto`) and bound Cloudflare Workers AI models. |
| `GET` | `/health` | Edge liveness probe and active runtime mode (`cloudflare_workers_ai` vs. `local_sandbox`). |
| `GET` | `/ready` | Readiness probe verifying `env.AI` binding state. |
| `GET` | `/metrics` | Prometheus OpenMetrics endpoint (`zatency_edge_requests_total`, `zatency_edge_cache_hits_total`, `zatency_edge_injections_blocked_total`). |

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

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `DEFAULT_FAST_MODEL` | `@cf/meta/llama-3.2-3b-instruct` | Primary low-latency Workers AI SLM for routine prompts. |
| `DEFAULT_REASONING_MODEL` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Deep-reasoning Workers AI model for complex multi-step tasks. |
| `CACHE_TTL_SECONDS` | `300` | Cloudflare Edge Cache TTL (in seconds) for deterministic prompts. |
| `RATE_LIMIT_RPM` | `120` | Per-tenant requests-per-minute ceiling (`HTTP 429` on breach). |
| `MAX_PAYLOAD_BYTES` | `262144` | Maximum allowed JSON request payload size (`256 KB`). |
| `EDGE_GATEWAY_KEY` | *(empty — open local mode)* | Constant-time Bearer token (`zek-...`) enforced on `/v1/*` endpoints. |
| `ZATENCY_SHIELD_URL` | *(optional)* | Core VPC `zatency-shield` (`:8080`) fallback URL for circuit-breaker failover. |

---

## Security & Observability

- **V8 Isolate Hardening:** Executes inside isolated Cloudflare Worker sandboxes with constant-time Bearer token verification, strict `256 KB` payload bounds, and per-tenant RPM rate limiting.
- **Health & Readiness Probes:** Exposes `GET /health` (liveness and active mode: `cloudflare_workers_ai` vs. `local_sandbox`) and `GET /ready` (`env.AI` binding state).
- **Prometheus Telemetry:** Exposes `GET /metrics` (`zatency_edge_requests_total`, `zatency_edge_cache_hits_total`, `zatency_edge_rate_limited_total`, `zatency_edge_injections_blocked_total`, `zatency_edge_pii_redactions_total`, `zatency_edge_fallbacks_total`).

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

> **Enterprise Deployment:** Evaluating dedicated Cloudflare Enterprise deployment, custom edge SLMs, or enterprise SLAs? [Schedule an Architecture Session](https://zatency.com/contact) or review the [System Architecture Blueprint](https://zatency.com/architecture).

---

## Ecosystem Integration

- **Core VPC Gateway Failover:** Routes complex workloads and circuit-breaker failovers directly into **[`zatency-shield`](https://github.com/zatency/zatency-shield)** (`:8080`) inside your private cloud VPC.
- **Custom Domain SLMs:** Serves lightweight domain-distilled SLMs compiled and quantized by **[`zatency-forge`](https://github.com/zatency/zatency-forge)** (`:8087`).
- **Tamper-Evident Edge Compliance:** Streams edge policy blocks, PII redaction counts, and inference receipts into **[`zatency-ledger`](https://github.com/zatency/zatency-ledger)** (`:8085`) for **GDPR, DPDP, SOC 2 Type II, and EU AI Act** audits.

---

## License

Licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).