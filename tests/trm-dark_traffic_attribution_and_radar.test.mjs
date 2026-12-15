import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDestinationKey,
  deriveReferralAttribution,
  setTelemetrySink,
  recordRequestTelemetry,
} from "../scripts/rewrite-mcp-telemetry.mjs";

test("attributes Claude visits server-side when the browser referrer is absent", () => {
  const request = new Request("https://mcp.example.test/mcp", {
    headers: {
      "mcp-client-name": "Claude Desktop",
      "mcp-name": "search_kb",
      "user-agent": "Claude/1.0",
    },
  });
  const event = deriveReferralAttribution(request);
  assert.equal(event.source, "claude");
  assert.equal(event.medium, "server_referral");
  assert.equal(event.attributionReason, "agent_client_identity");
  assert.equal(event.destination, "mcp.example.test:/mcp:search_kb");
  assert.match(event.destinationId, /^[a-f0-9]{16}$/);
});

test("uses a real server-side referrer and keeps a unique destination", () => {
  const request = new Request("https://mcp.example.test/mcp", {
    headers: {
      referer: "https://docs.example.test/guide",
      "x-rewrite-destination": "campaign-landing-42",
    },
  });
  const event = deriveReferralAttribution(request, { toolName: "search_kb", status: 200 });
  assert.deepEqual(
    { source: event.source, medium: event.medium, referrerHost: event.referrerHost, status: event.status },
    { source: "docs.example.test", medium: "referral", referrerHost: "docs.example.test", status: 200 },
  );
  assert.equal(event.destination, "campaign-landing-42");
  assert.equal(event.destinationId, buildDestinationKey(request, "other-tool").destinationId);
});

test("telemetry sink receives events without changing request handling", () => {
  const events = [];
  const restore = setTelemetrySink((event) => events.push(event));
  try {
    const request = new Request("https://mcp.example.test/mcp", {
      headers: { "x-mcp-client-name": "Codex", "mcp-name": "search_kb" },
    });
    const event = deriveReferralAttribution(request);
    assert.equal(event.source, "codex");
    recordRequestTelemetry(request, new Response(null, { status: 200 }));
    assert.equal(events.length, 1);
    assert.equal(events[0].destinationId, event.destinationId);
  } finally {
    restore();
  }
});
