import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createHttpServer } from "../scripts/rewrite-mcp-http-entry.mjs";
import { callMcpTool } from "../scripts/mcp-http-client.mjs";

async function withServer(fn) {
  const server = createHttpServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/mcp`;
  try {
    await fn(url);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test("search_kb finds matching lines in isolated temp KB directory", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rewrite-mcp-kb-"));
  try {
    await fs.writeFile(
      path.join(tmpDir, "notes.md"),
      "# Architecture\nStateless MCP HTTP transport replaces legacy stdio.\n",
    );
    await withServer(async (url) => {
      const result = await callMcpTool(
        "search_kb",
        { query: "stateless mcp", rootDir: tmpDir },
        { url },
      );
      assert.equal(result.totalMatches, 1);
      assert.equal(result.matches[0].path, "notes.md");
      assert.equal(result.matches[0].line, 2);
      assert.match(result.matches[0].snippet, /Stateless MCP HTTP transport/);
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("drive_* tools proxy folder, list, upload, download, and delete via mcp:http", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rewrite-mcp-drive-"));
  const origFetch = globalThis.fetch;
  const origToken = process.env.GOOGLE_DRIVE_TOKEN;
  const calls = [];

  process.env.GOOGLE_DRIVE_TOKEN = "test-access-token";
  globalThis.fetch = async (input, init = {}) => {
    const reqUrl = typeof input === "string" ? input : input.url;
    if (reqUrl.startsWith("http://127.0.0.1:")) {
      return origFetch(input, init);
    }
    calls.push({ url: reqUrl, method: init.method || "GET" });

    if (reqUrl === "https://www.googleapis.com/drive/v3/files" && init.method === "POST") {
      return new Response(JSON.stringify({ id: "folder-123" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (reqUrl.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      return new Response(
        JSON.stringify({ files: [{ id: "file-1", name: "baseline-results-2026-12-10.json" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (reqUrl === "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable") {
      return new Response("", {
        status: 200,
        headers: { location: "https://upload.example.invalid/session-1" },
      });
    }
    if (reqUrl === "https://upload.example.invalid/session-1" && init.method === "PUT") {
      return new Response(JSON.stringify({ id: "uploaded-99", name: "sample.json" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (reqUrl === "https://www.googleapis.com/drive/v3/files/file-1?alt=media") {
      return new Response("hello-drive-bytes", { status: 200 });
    }
    if (reqUrl === "https://www.googleapis.com/drive/v3/files/file-1" && init.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response("Unexpected URL: " + reqUrl, { status: 500 });
  };

  try {
    await withServer(async (url) => {
      const folder = await callMcpTool("drive_ensure_folder", { name: "CIC Baselines" }, { url });
      assert.deepEqual(folder, { folderId: "folder-123", created: true });

      const listed = await callMcpTool("drive_list_files", { folderId: "folder-123" }, { url });
      assert.equal(listed.files.length, 1);
      assert.equal(listed.files[0].id, "file-1");

      const localUploadPath = path.join(tmpDir, "sample.json");
      await fs.writeFile(localUploadPath, JSON.stringify({ ok: true }));
      const uploaded = await callMcpTool(
        "drive_upload_file",
        { localPath: localUploadPath, folderId: "folder-123" },
        { url },
      );
      assert.equal(uploaded.id, "uploaded-99");
      assert.equal(uploaded.driveLink, "https://drive.google.com/file/d/uploaded-99/view");

      const downloadedPath = path.join(tmpDir, "downloaded.txt");
      const downloaded = await callMcpTool(
        "drive_download_file",
        { fileId: "file-1", outputPath: downloadedPath },
        { url },
      );
      assert.equal(downloaded.bytes, 17);
      assert.equal(await fs.readFile(downloadedPath, "utf8"), "hello-drive-bytes");

      const deleted = await callMcpTool("drive_delete_file", { fileId: "file-1" }, { url });
      assert.deepEqual(deleted, { fileId: "file-1", deleted: true });
    });
    assert.equal(calls.length, 6);
  } finally {
    globalThis.fetch = origFetch;
    if (origToken === undefined) delete process.env.GOOGLE_DRIVE_TOKEN;
    else process.env.GOOGLE_DRIVE_TOKEN = origToken;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
