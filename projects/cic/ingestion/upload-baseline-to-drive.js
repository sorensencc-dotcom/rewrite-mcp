#!/usr/bin/env node
/**
 * upload-baseline-to-drive.js
 * @version 1.0.0
 * @date 2026-05-31
 *
 * Uploads baseline-results-YYYY-MM-DD.json to Google Drive folder.
 * Uses refresh token to ensure access token is fresh.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { callMcpTool } from '../../../scripts/mcp-http-client.mjs';

dotenv.config({ path: 'C:/Users/soren/cic/.env' });

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { GOOGLE_DRIVE_FOLDER_ID } = process.env;

if (!GOOGLE_DRIVE_FOLDER_ID) {
  console.error('Missing GOOGLE_DRIVE_FOLDER_ID in .env');
  process.exit(1);
}

/**
 * Upload file to Drive folder via mcp:http
 */
async function uploadFile(filePath) {
  const fileName = path.basename(filePath);
  return callMcpTool('drive_upload_file', {
    fileName,
    folderId: GOOGLE_DRIVE_FOLDER_ID,
    localPath: filePath,
  });
}

/**
 * Main
 */
async function main() {
  const dateStr = new Date().toISOString().split('T')[0];
  const fileName = `baseline-results-${dateStr}.json`;
  const filePath = path.join(__dirname, fileName);

  try {
    // Check file exists
    await fs.access(filePath);

    console.log(`Uploading: ${fileName}`);
    const result = await uploadFile(filePath);

    console.log('✓ Upload complete');
    console.log(`File ID: ${result.id}`);
    console.log(`Drive link: https://drive.google.com/file/d/${result.id}/view`);

  } catch (err) {
    console.error('✗ Upload failed:', err.message);
    process.exit(1);
  }
}

main();
