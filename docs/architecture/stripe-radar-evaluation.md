# Stripe Radar Account Evaluations API — Endpoint Audit (`rewrite-mcp`)

**Issue:** `sorensencc-dotcom/rewrite-mcp#28`  
**Date:** 2026-12-15

## Endpoint Inventory & Exposure Classification

| Surface | Entrypoint | Bind / Auth | Public-Facing Metered? |
| :--- | :--- | :--- | :--- |
| MCP HTTP Entry | `scripts/rewrite-mcp-http-entry.mjs` | `127.0.0.1:8769`, `localhostAllowedOrigins()` | **No** (localhost-only, non-metered) |
| Control Plane | `apps/control-plane/src/server.mjs` | Internal runtime host/port | **No** (internal control plane) |
| Skill Gateway | `apps/skill-gateway/index.js` | Express (`PORT \|\| 3000`), `cors()`, `POST /api/skill/:skillName/invoke`, `POST /api/workflow/:workflowId/run` | **Potentially Yes** if exposed behind a public ingress with metered billing or trial tokens |

## Evaluation Summary

1. **Current State:** `rewrite-mcp` does not currently process Stripe payments, issue public trial tokens, or expose an unauthenticated public metered API in production.
2. **When Stripe Radar Account Evaluations API Applies:** If `apps/skill-gateway` (or a future public MCP/API gateway) is exposed externally with self-serve API key / trial-token signup or metered usage:
   - Call Stripe Radar's Account Evaluations API at **account signup / API key issuance / trial activation** (not per-RPC inside the hot path) to score automated token-farming and multi-account abuse signals before granting free-tier or metered credits.
   - Pair with per-IP/per-key rate limiting and server-side referral attribution (`skills-runtime/referral-attribution.js`) so abusive automated signups and legitimate AI-agent referrals (`claude`, `chatgpt`, `perplexity`) are cleanly separated.
3. **Recommendation:** Keep Stripe Radar out of localhost-only `rewrite-mcp-http-entry.mjs` (YAGNI); gate `apps/skill-gateway` with API-key auth + Stripe Radar Account Evaluations only if/when public self-serve metered access is enabled.
