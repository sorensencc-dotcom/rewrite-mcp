#!/usr/bin/env node
/**
 * cic-pipeline.js
 * @version 3.0.0
 * @date 2026-05-31
 *
 * Full CIC Pipeline Automation:
 * 1) Run baseline consistency harness
 * 2) Pick newest baseline file
 * 3) Compute SHA-256 signature
 * 4) Upload to Google Drive (resumable)
 * 5) Delete old Drive versions (keeps only latest)
 * 6) Write manifest.json with metadata
 * 7) Send Slack/Discord notifications
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fetch from 'node-fetch';
import dotenv from 'dotenv';
import { callMcpTool } from '../../../scripts/mcp-http-client.mjs';

dotenv.config({ path: 'C:/Users/soren/cic/.env' });

const {
  GOOGLE_DRIVE_FOLDER_ID,
  SLACK_WEBHOOK_URL,
  DISCORD_WEBHOOK_URL
} = process.env;

const DRY_RUN = process.argv.includes('--dry-run');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;

/* ======================== BASELINE HARNESS ======================== */

async function runBaselineHarness() {
  console.log('\n▶ Step 1: Running baseline consistency harness...\n');

  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['baseline-consistency-harness.js'], {
      cwd: ROOT,
      stdio: 'inherit'
    });

    proc.on('exit', (code) => {
      if (code === 0) {
        console.log('✓ Baseline harness complete\n');
        resolve();
      } else {
        reject(new Error(`Baseline harness exited with code ${code}`));
      }
    });
  });
}

/* ======================== FILE SELECTION ======================== */

async function getNewestBaseline() {
  console.log('▶ Step 2: Finding newest baseline...');

  const files = await fs.readdir(ROOT);
  const baselines = files.filter(
    f => f.startsWith('baseline-results-') && f.endsWith('.json')
  );

  if (baselines.length === 0) {
    throw new Error('No baseline-results-*.json files found');
  }

  const withStats = await Promise.all(
    baselines.map(async f => ({
      name: f,
      mtime: (await fs.stat(path.join(ROOT, f))).mtimeMs
    }))
  );

  withStats.sort((a, b) => b.mtime - a.mtime);
  const newest = withStats[0];

  console.log(`✓ Newest baseline: ${newest.name}\n`);
  return newest.name;
}

/* ======================== CRYPTO ======================== */

async function sha256File(filePath) {
  const data = await fs.readFile(filePath);
  const hash = crypto.createHash('sha256').update(data).digest('hex');
  return { hash, bytes: data };
}

/* ======================== DRIVE VIA MCP:HTTP ======================== */

async function ensureFolder(folderId) {
  if (folderId) {
    return folderId;
  }

  console.log('▶ Creating "CIC Baselines" folder on Drive via mcp:http...');
  const { folderId: createdId } = await callMcpTool('drive_ensure_folder', { name: 'CIC Baselines' });
  console.log(`✓ Created folder: ${createdId}\n`);
  return createdId;
}

async function listDriveBaselines(folderId) {
  const { files } = await callMcpTool('drive_list_files', {
    folderId,
    nameContains: 'baseline-results-',
    fields: 'files(id,name,createdTime)',
  });
  return files || [];
}

async function deleteOldVersions(folderId, keepName) {
  console.log('▶ Cleaning old versions from Drive...');

  const files = await listDriveBaselines(folderId);
  const toDelete = files.filter(f => f.name !== keepName);

  if (toDelete.length === 0) {
    console.log('✓ No old versions to delete\n');
    return;
  }

  console.log(`Deleting ${toDelete.length} old version(s)...`);

  for (const f of toDelete) {
    try {
      await callMcpTool('drive_delete_file', { fileId: f.id });
      console.log(`  ✓ Deleted ${f.name}`);
    } catch (err) {
      console.warn(`  ✗ Failed to delete ${f.name}: ${err.message}`);
    }
  }

  console.log();
}

/* ======================== NOTIFICATIONS ======================== */

async function notifySlack(message) {
  if (!SLACK_WEBHOOK_URL) {
    return;
  }

  try {
    await fetch(SLACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message })
    });
  } catch (err) {
    console.warn(`Slack notification failed: ${err.message}`);
  }
}

async function notifyDiscord(message) {
  if (!DISCORD_WEBHOOK_URL) {
    return;
  }

  try {
    await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message })
    });
  } catch (err) {
    console.warn(`Discord notification failed: ${err.message}`);
  }
}

/* ======================== MANIFEST ======================== */

async function writeManifest(entry) {
  const manifestPath = path.join(ROOT, 'manifest.json');
  let manifest = [];

  try {
    const existing = await fs.readFile(manifestPath, 'utf8');
    manifest = JSON.parse(existing);
  } catch {
    manifest = [];
  }

  manifest.push(entry);
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log('✓ manifest.json updated\n');
}

/* ======================== MAIN PIPELINE ======================== */

async function main() {
  const dryRunLabel = DRY_RUN ? ' [DRY-RUN]' : '';
  console.log('\n╔════════════════════════════════════════════════════════╗');
  console.log(`║  CIC Complete Pipeline: Baseline → Upload → Notify${dryRunLabel.padEnd(8)}║`);
  console.log('╚════════════════════════════════════════════════════════╝');

  try {
    // 1) Run baseline harness
    await runBaselineHarness();

    // 2) Pick newest baseline
    const newestName = await getNewestBaseline();
    const baselinePath = path.join(ROOT, newestName);

    // 3) Compute SHA-256
    console.log('▶ Step 3: Computing SHA-256...');
    const { hash, bytes } = await sha256File(baselinePath);
    console.log(`✓ SHA-256: ${hash}\n`);

    // 4) Ensure Drive folder via mcp:http
    let folderId = GOOGLE_DRIVE_FOLDER_ID;
    if (DRY_RUN) {
      console.log('⧗ [dry-run] Would ensure Drive folder exists\n');
      folderId = GOOGLE_DRIVE_FOLDER_ID || 'DRY_RUN_FAKE_FOLDER';
    } else {
      console.log('▶ Step 4: Ensuring Google Drive folder via mcp:http...');
      folderId = await ensureFolder(GOOGLE_DRIVE_FOLDER_ID);
    }

    // 5) Versioned filename (ISO timestamp)
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .split('-')
      .slice(0, -1)
      .join('-');

    const driveName = `${newestName.replace('.json', '')}-${timestamp}.json`;

    // 6) Upload to Drive via mcp:http
    console.log(`▶ Step 5: Uploading to Google Drive via mcp:http...`);
    console.log(`  Local:  ${newestName}`);
    console.log(`  Drive:  ${driveName}`);

    let uploaded = { id: 'DRY_RUN_NO_UPLOAD' };

    if (DRY_RUN) {
      console.log(`⧗ [dry-run] Would upload: ${driveName}\n`);
    } else {
      uploaded = await callMcpTool('drive_upload_file', {
        fileName: driveName,
        folderId,
        contentBase64: bytes.toString('base64'),
      });
      console.log(`✓ Uploaded: ${uploaded.id}\n`);
    }

    // 7) Delete old versions
    if (DRY_RUN) {
      console.log('⧗ [dry-run] Would delete old Drive versions\n');
    } else {
      await deleteOldVersions(folderId, driveName);
    }

    // 8) Write manifest
    console.log('▶ Step 6: Writing manifest...');
    const manifestEntry = {
      localFile: newestName,
      driveFile: driveName,
      driveId: uploaded.id,
      sha256: hash,
      driveLink: `https://drive.google.com/file/d/${uploaded.id}/view`,
      timestamp: new Date().toISOString()
    };

    if (DRY_RUN) {
      console.log('⧗ [dry-run] Would write manifest entry:');
      console.log(JSON.stringify(manifestEntry, null, 2) + '\n');
    } else {
      await writeManifest(manifestEntry);
    }

    // 9) Notifications
    console.log('▶ Step 7: Sending notifications...');
    const notifMessage = [
      '🚀 CIC Baseline Pipeline Complete',
      `Local: ${newestName}`,
      `Drive: ${driveName}`,
      `SHA-256: ${hash}`,
      `Link: https://drive.google.com/file/d/${uploaded.id}/view`
    ].join('\n');

    if (DRY_RUN) {
      console.log('⧗ [dry-run] Would send Slack/Discord notification:');
      console.log(notifMessage + '\n');
    } else {
      await notifySlack(notifMessage);
      await notifyDiscord(notifMessage);
      console.log('✓ Notifications sent\n');
    }

    // Final report
    const status = DRY_RUN ? '⧗ CIC Pipeline Dry-Run Complete' : '✓ CIC Pipeline Complete';
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log(`║  ${status.padEnd(56)}║`);
    console.log('╚════════════════════════════════════════════════════════╝\n');

    console.log(`File:       ${newestName}`);
    console.log(`Drive ID:   ${uploaded.id}${DRY_RUN ? ' (simulated)' : ''}`);
    console.log(`SHA-256:    ${hash}`);
    console.log(`Manifest:   ${path.join(ROOT, 'manifest.json')}${DRY_RUN ? ' (not written)' : ''}\n`);

  } catch (err) {
    console.error('\n✗ CIC Pipeline failed:', err.message);
    process.exit(1);
  }
}

main();
