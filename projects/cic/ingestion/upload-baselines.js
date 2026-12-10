#!/usr/bin/env node
/**
 * upload-baselines.js
 * @version 2.0.0
 * @date 2026-05-31
 *
 * CIC Drive Sync Engine:
 * - Ensures Drive folder exists
 * - Uploads all baseline-results-*.json files
 * - Applies timestamp + versioning
 * - Writes manifest.json to Drive
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import { callMcpTool } from '../../../scripts/mcp-http-client.mjs';

dotenv.config({ path: 'C:/Users/soren/cic/.env' });

const { GOOGLE_DRIVE_FOLDER_ID } = process.env;

const ROOT = process.cwd();

/* ----------------------------- DRIVE HELPERS ------------------------------ */

async function ensureFolder(folderId) {
  if (folderId) return folderId;

  console.log('No folder ID provided — creating folder "CIC Baselines" via mcp:http');
  const { folderId: createdId } = await callMcpTool('drive_ensure_folder', { name: 'CIC Baselines' });
  console.log(`✓ Created folder: ${createdId}`);
  return createdId;
}

/* ----------------------------- VERSIONING -------------------------------- */

function computeVersion(existingFiles, baseName) {
  const matches = existingFiles
    .filter(f => f.startsWith(baseName))
    .map(f => {
      const m = f.match(/v(\d+)/);
      return m ? parseInt(m[1], 10) : 0;
    });

  const next = matches.length === 0 ? 1 : Math.max(...matches) + 1;
  return next;
}

/* ----------------------------- MAIN SYNC --------------------------------- */

async function main() {
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║  CIC Drive Sync Engine: Versioned Baseline Upload       ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');

  try {
    // Ensure folder exists
    const folderId = await ensureFolder(GOOGLE_DRIVE_FOLDER_ID);

    // Find all baseline files
    const files = await fs.readdir(ROOT);
    const baselines = files.filter(f => f.startsWith('baseline-results-') && f.endsWith('.json'));

    if (baselines.length === 0) {
      console.log('ℹ️  No baseline files found in:', ROOT);
      return;
    }

    console.log(`📦 Found ${baselines.length} baseline file(s)\n`);

    const manifest = [];

    for (const file of baselines) {
      const filePath = path.join(ROOT, file);
      const bytes = await fs.readFile(filePath);

      const baseName = file.replace('.json', '');
      const version = computeVersion(baselines, baseName);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('-').slice(0, -1).join('-');

      const driveName = `${baseName}-v${version}-${timestamp}.json`;

      console.log(`⬆️  Uploading ${file}`);
      console.log(`   → ${driveName}`);

      const uploaded = await callMcpTool('drive_upload_file', {
        fileName: driveName,
        folderId,
        contentBase64: bytes.toString('base64'),
      });

      manifest.push({
        localFile: file,
        driveFile: driveName,
        driveId: uploaded.id,
        version,
        timestamp,
        driveLink: `https://drive.google.com/file/d/${uploaded.id}/view`
      });

      console.log(`   ✓ ${uploaded.id}\n`);
    }

    // Write manifest.json locally
    const manifestPath = path.join(ROOT, 'manifest.json');
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));

    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║  ✓ Sync Complete                                       ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');

    console.log(`Files uploaded: ${manifest.length}`);
    console.log(`Manifest: ${manifestPath}\n`);

    for (const entry of manifest) {
      console.log(`${entry.driveFile}`);
      console.log(`  ID: ${entry.driveId}`);
      console.log(`  Link: ${entry.driveLink}\n`);
    }

  } catch (err) {
    console.error('\n✗ Sync failed:', err.message);
    process.exit(1);
  }
}

main();
