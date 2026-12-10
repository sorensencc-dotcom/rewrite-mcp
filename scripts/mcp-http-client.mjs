const PROTOCOL_VERSION = "2026-07-28";

export function getMcpHttpUrl() {
  if (process.env.REWRITE_MCP_HTTP_URL) {
    return process.env.REWRITE_MCP_HTTP_URL;
  }
  const port = Number(process.env.REWRITE_MCP_HTTP_PORT || 8769);
  return `http://127.0.0.1:${port}/mcp`;
}

async function parseMcpResponse(response) {
  const text = await response.text();
  const type = response.headers.get("content-type") || "";
  if (type.includes("text/event-stream")) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    const last = dataLines.at(-1);
    return last ? JSON.parse(last) : null;
  }
  return text ? JSON.parse(text) : null;
}

export async function callMcpTool(name, args = {}, { url = getMcpHttpUrl(), fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-protocol-version": PROTOCOL_VERSION,
      "mcp-method": "tools/call",
      "mcp-name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientInfo": { name: "rewrite-mcp-client", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

  const body = await parseMcpResponse(res);
  if (!res.ok || body?.error) {
    const msg = body?.error?.message || `MCP HTTP ${res.status}`;
    throw new Error(`mcp:http ${name} failed: ${msg}`);
  }
  const result = body?.result;
  if (result?.isError) {
    const errText = result?.content?.[0]?.text || "Unknown tool error";
    throw new Error(`mcp:http ${name} error: ${errText}`);
  }
  const rawText = result?.content?.[0]?.text;
  if (rawText === undefined) return result;
  try {
    return JSON.parse(rawText);
  } catch {
    return rawText;
  }
}
