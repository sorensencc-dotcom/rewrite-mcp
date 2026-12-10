#!/usr/bin/env node
/**
 * run-baseline-pipeline.js
 * @version 1.0.0
 * @date 2026-05-31
 *
 * CIC Complete Pipeline: Baseline → Upload → Report
 * Runs consistency baseline and uploads results to Google Drive in one command.
 */

import { spawn } from 'node:child_process';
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
 * Run a shell command and wait for completion
 */
function runCommand(command, args = []) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, { stdio: 'inherit' });
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Command failed with exit code ${code}`));
      } else {
        resolve();
      }
    });
    proc.on('error', reject);
  });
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
 * Main pipeline
 */
async function main() {
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║  CIC Baseline Pipeline: Consistency → Drive Upload      ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');

  try {
    // Step 1: Run baseline harness
    console.log('📊 Step 1: Running baseline consistency harness...\n');
    await runCommand('node', ['baseline-consistency-harness.js']);

    // Step 2: Find the baseline results file
    console.log('\n🔍 Step 2: Locating baseline results...');
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = `baseline-results-${dateStr}.json`;
    const filePath = path.join(__dirname, fileName);

    try {
      await fs.access(filePath);
    } catch {
      throw new Error(`Baseline results file not found: ${filePath}`);
    }

    console.log(`✓ Found: ${fileName}\n`);

    // Step 3: Upload to Drive
    console.log('☁️  Step 3: Uploading to Google Drive...');
    const result = await uploadFile(filePath);

    console.log('✓ Upload complete\n');

    // Final report
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║  ✓ Pipeline Complete                                   ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');

    console.log(`File:     ${fileName}`);
    console.log(`File ID:  ${result.id}`);
    console.log(`Drive:    https://drive.google.com/file/d/${result.id}/view\n`);

  } catch (err) {
    console.error('\n✗ Pipeline failed:', err.message);
    process.exit(1);
  }
}

main();
