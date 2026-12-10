import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const KB_EXTENSIONS = new Set([".md", ".txt", ".json", ".mjs", ".js", ".ts"]);
const KB_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".claude",
  "graft",
  ".next",
]);
const KB_SEARCH_ROOTS = ["docs", "projects", "README.md"];

export async function searchKb({ query, rootDir, maxResults = 20 }) {
  const needle = String(query || "").trim();
  if (!needle) {
    return { query: needle, totalMatches: 0, matches: [] };
  }
  const needleLower = needle.toLowerCase();
  const baseDir = rootDir ? path.resolve(rootDir) : path.resolve(process.env.REWRITE_MCP_KB_ROOT || REPO_ROOT);
  const matches = [];

  async function scanFile(filePath) {
    if (matches.length >= maxResults) return;
    let text;
    try {
      text = await fs.readFile(filePath, "utf8");
    } catch {
      return;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needleLower)) {
        matches.push({
          path: path.relative(baseDir, filePath).replaceAll("\\", "/"),
          line: i + 1,
          snippet: lines[i].trim().slice(0, 200),
        });
        if (matches.length >= maxResults) return;
      }
    }
  }

  async function walk(targetPath) {
    if (matches.length >= maxResults) return;
    let stat;
    try {
      stat = await fs.stat(targetPath);
    } catch {
      return;
    }
    if (stat.isFile()) {
      if (KB_EXTENSIONS.has(path.extname(targetPath))) {
        await scanFile(targetPath);
      }
      return;
    }
    if (!stat.isDirectory()) return;
    let entries;
    try {
      entries = await fs.readdir(targetPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (matches.length >= maxResults) return;
      if (KB_SKIP_DIRS.has(entry.name)) continue;
      await walk(path.join(targetPath, entry.name));
    }
  }

  if (rootDir || process.env.REWRITE_MCP_KB_ROOT) {
    await walk(baseDir);
  } else {
    for (const rel of KB_SEARCH_ROOTS) {
      await walk(path.join(baseDir, rel));
      if (matches.length >= maxResults) break;
    }
  }

  return { query: needle, totalMatches: matches.length, matches };
}

export async function getDriveAccessToken() {
  if (process.env.GOOGLE_DRIVE_TOKEN) {
    return process.env.GOOGLE_DRIVE_TOKEN;
  }
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  if (!clientId || !refreshToken) {
    throw new Error(
      "Missing Google Drive credentials: set GOOGLE_DRIVE_TOKEN or GOOGLE_CLIENT_ID + GOOGLE_DRIVE_REFRESH_TOKEN",
    );
  }
  const params = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (process.env.GOOGLE_CLIENT_SECRET) {
    params.set("client_secret", process.env.GOOGLE_CLIENT_SECRET);
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });
  if (!res.ok) {
    throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  if (!json.access_token) {
    throw new Error("Token refresh response missing access_token");
  }
  return json.access_token;
}

export async function driveEnsureFolder({ name = "CIC Baselines", folderId }) {
  if (folderId) {
    return { folderId, created: false };
  }
  const accessToken = await getDriveAccessToken();
  const res = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!res.ok) {
    throw new Error(`Folder creation failed: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  return { folderId: json.id, created: true };
}

export async function driveListFiles({
  folderId,
  query,
  nameContains,
  mimeTypeContains,
  pageSize = 100,
  fields = "files(id,name,mimeType,size,createdTime)",
}) {
  const accessToken = await getDriveAccessToken();
  let q = query;
  if (!q) {
    const clauses = ["trashed = false"];
    if (folderId) clauses.push(`'${folderId}' in parents`);
    if (nameContains) clauses.push(`name contains '${nameContains}'`);
    if (mimeTypeContains) clauses.push(`mimeType contains '${mimeTypeContains}'`);
    q = clauses.join(" and ");
  }
  const params = new URLSearchParams({
    q,
    fields,
    pageSize: String(pageSize),
    spaces: "drive",
  });
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`List files failed: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  return { files: json.files || [] };
}

export async function driveUploadFile({
  fileName,
  folderId,
  localPath,
  contentBase64,
  contentText,
  contentType = "application/json",
}) {
  const accessToken = await getDriveAccessToken();
  let bytes;
  if (localPath) {
    bytes = await fs.readFile(localPath);
  } else if (contentBase64 !== undefined) {
    bytes = Buffer.from(contentBase64, "base64");
  } else if (contentText !== undefined) {
    bytes = Buffer.from(contentText, "utf8");
  } else {
    throw new Error("driveUploadFile requires localPath, contentBase64, or contentText");
  }

  const resolvedName = fileName || (localPath ? path.basename(localPath) : "upload.json");
  const metadata = { name: resolvedName };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const startRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(metadata),
    },
  );
  if (!startRes.ok) {
    throw new Error(`Failed to start upload: ${startRes.status} ${await startRes.text()}`);
  }
  const uploadUrl = startRes.headers.get("location");
  if (!uploadUrl) {
    throw new Error("Missing resumable upload URL");
  }

  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Length": String(bytes.length),
      "Content-Type": contentType,
    },
    body: bytes,
  });
  if (!uploadRes.ok) {
    throw new Error(`Upload failed: ${uploadRes.status} ${await uploadRes.text()}`);
  }
  const uploaded = await uploadRes.json();
  return {
    id: uploaded.id,
    name: uploaded.name || resolvedName,
    driveLink: `https://drive.google.com/file/d/${uploaded.id}/view`,
    uploaded,
  };
}

export async function driveDownloadFile({ fileId, outputPath }) {
  const accessToken = await getDriveAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    throw new Error(`Download failed: ${res.status} ${await res.text()}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (outputPath) {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, buf);
    return { fileId, outputPath, bytes: buf.length };
  }
  return { fileId, contentBase64: buf.toString("base64"), bytes: buf.length };
}

export async function driveDeleteFile({ fileId }) {
  const accessToken = await getDriveAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    throw new Error(`Delete failed: ${res.status} ${await res.text()}`);
  }
  return { fileId, deleted: true };
}
