import { createHash } from "node:crypto";

const AGENT_PATTERNS = [
  ["claude", /\bclaude(?:desktop|code)?\b|anthropic/i],
  ["codex", /\bcodex\b|openai/i],
  ["cursor", /\bcursor\b/i],
  ["agent", /\bagent\b|bot|automation|headless/i],
];

function firstHeader(request, names) {
  for (const name of names) {
    const value = request.headers.get(name);
    if (value && value.trim()) return value.trim();
  }
  return null;
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function hostOf(value) {
  try { return new URL(value).host; } catch { return null; }
}

export function classifyAgent(request) {
  const client = firstHeader(request, ["mcp-client-name", "x-mcp-client-name", "x-client-name"]);
  const userAgent = request.headers.get("user-agent") || "";
  const haystack = [client, userAgent].filter(Boolean).join(" ");
  const match = AGENT_PATTERNS.find(([, pattern]) => pattern.test(haystack));
  return match ? { kind: match[0], client, userAgent } : { kind: null, client, userAgent };
}

export function buildDestinationKey(request, toolName = null) {
  const url = new URL(request.url);
  const declared = firstHeader(request, ["x-rewrite-destination", "x-mcp-destination"]);
  const destination = declared || [url.host, url.pathname, toolName || request.headers.get("mcp-name")].filter(Boolean).join(":");
  return { destination, destinationId: hash(destination) };
}

export function deriveReferralAttribution(request, { toolName = null, status = null } = {}) {
  const referrer = firstHeader(request, ["referer", "referrer"]);
  const agent = classifyAgent(request);
  const destination = buildDestinationKey(request, toolName);
  const referrerHost = hostOf(referrer);
  let source = referrerHost;
  let medium = referrer ? "referral" : "none";
  let reason = referrer ? "request_referrer" : "no_referrer";

  if (!referrer && agent.kind) {
    source = agent.kind;
    medium = "server_referral";
    reason = "agent_client_identity";
  }

  return {
    event: "mcp_request",
    source: source || "direct",
    medium,
    campaign: agent.kind ? `agent_${agent.kind}` : null,
    referrerHost,
    destination: destination.destination,
    destinationId: destination.destinationId,
    uniqueDestination: true,
    referralSource: source || "direct",
    agent: agent.kind,
    client: agent.client,
    status,
    attributionReason: reason,
  };
}

let telemetrySink = () => {};

export function setTelemetrySink(sink) {
  if (typeof sink !== "function") throw new TypeError("telemetry sink must be a function");
  telemetrySink = sink;
  return () => { telemetrySink = () => {}; };
}

export function recordRequestTelemetry(request, response, options = {}) {
  const event = deriveReferralAttribution(request, { ...options, status: response?.status ?? null });
  try { telemetrySink(event); } catch { /* telemetry must never affect the MCP response */ }
  return event;
}
