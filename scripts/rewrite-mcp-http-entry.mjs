import { createMcpHandler, localhostAllowedOrigins, McpServer, originValidationResponse } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { recordRequestTelemetry } from "./rewrite-mcp-telemetry.mjs";
import {
  driveDeleteFile,
  driveDownloadFile,
  driveEnsureFolder,
  driveListFiles,
  driveUploadFile,
  searchKb,
} from "./drive-workspace-tools.mjs";

const require = createRequire(import.meta.url);
const zodEntry = require.resolve("zod", {
  paths: [path.dirname(require.resolve("@modelcontextprotocol/server"))],
});
const { z } = await import(pathToFileURL(zodEntry).href);

const HANDSHAKE_VERSIONS = new Set(["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]);
const MAX_BODY = 4194304;

function jsonResult(data) {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

export const handler = createMcpHandler(() => {
  const server = new McpServer({ name: "rewrite-mcp", version: "2.29.3" });
  server.registerTool(
    "search_kb",
    {
      description: "Search the Rewrite Labs knowledge base and project docs",
      inputSchema: z.object({
        query: z.string(),
        rootDir: z.string().optional(),
        maxResults: z.number().int().positive().optional(),
      }),
    },
    async (args) => jsonResult(await searchKb(args)),
  );
  server.registerTool(
    "drive_ensure_folder",
    {
      description: "Ensure a Google Drive folder exists, creating it if folderId is omitted",
      inputSchema: z.object({
        name: z.string().optional(),
        folderId: z.string().optional(),
      }),
    },
    async (args) => jsonResult(await driveEnsureFolder(args)),
  );
  server.registerTool(
    "drive_list_files",
    {
      description: "List files in Google Drive",
      inputSchema: z.object({
        folderId: z.string().optional(),
        query: z.string().optional(),
        nameContains: z.string().optional(),
        mimeTypeContains: z.string().optional(),
        pageSize: z.number().int().positive().optional(),
        fields: z.string().optional(),
      }),
    },
    async (args) => jsonResult(await driveListFiles(args)),
  );
  server.registerTool(
    "drive_upload_file",
    {
      description: "Upload a file to Google Drive via resumable upload",
      inputSchema: z.object({
        fileName: z.string().optional(),
        folderId: z.string().optional(),
        localPath: z.string().optional(),
        contentBase64: z.string().optional(),
        contentText: z.string().optional(),
        contentType: z.string().optional(),
      }),
    },
    async (args) => jsonResult(await driveUploadFile(args)),
  );
  server.registerTool(
    "drive_download_file",
    {
      description: "Download a file from Google Drive by fileId",
      inputSchema: z.object({
        fileId: z.string(),
        outputPath: z.string().optional(),
      }),
    },
    async (args) => jsonResult(await driveDownloadFile(args)),
  );
  server.registerTool(
    "drive_delete_file",
    {
      description: "Delete a file from Google Drive by fileId",
      inputSchema: z.object({
        fileId: z.string(),
      }),
    },
    async (args) => jsonResult(await driveDeleteFile(args)),
  );
  return server;
});

function unsupportedVersion(version) {
  const payload = JSON.stringify({
    jsonrpc: "2.0",
    id: null,
    error: {
      code: -32022,
      message: "Unsupported protocol version",
      data: { supported: ["2026-07-28"], requested: version },
    },
  });
  return new Response(payload, {
    status: 400,
    headers: { "content-type": "application/json" },
  });
}

export async function mountedFetch(request) {
  const pathName = new URL(request.url).pathname;
  const length = request.headers.get("content-length");
  const oversized = length !== null && Number(length) > MAX_BODY;
  let response;
  if (pathName === "/mcp" && !oversized) {
    const version = request.headers.get("mcp-protocol-version");
    if (request.method === "GET") {
      response = new Response(null, { status: 405, headers: { allow: "POST" } });
    } else if (request.method === "POST" && HANDSHAKE_VERSIONS.has(version)) {
      response = unsupportedVersion(version);
    }
  }
  if (!response) {
    const rejected = originValidationResponse(request, localhostAllowedOrigins());
    response = rejected || await handler.fetch(request);
  }
  recordRequestTelemetry(request, response, {
    toolName: request.headers.get("mcp-name"),
  });
  return response;
}

export function createHttpServer() {
  const nodeHandler = toNodeHandler({ fetch: mountedFetch });
  return http.createServer((req, res) => {
    nodeHandler(req, res);
  });
}

const entryUrl = pathToFileURL(path.resolve(process.argv[1] || "")).href;
if (entryUrl === import.meta.url) {
  const port = Number(process.env.REWRITE_MCP_HTTP_PORT || 8769);
  const server = createHttpServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`rewrite-mcp HTTP entry http://127.0.0.1:${port}/mcp`);
  });
}
