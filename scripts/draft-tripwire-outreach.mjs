#!/usr/bin/env node
/**
 * scripts/draft-tripwire-outreach.mjs
 *
 * Zero-dependency template drafter that reads build-report.json from
 * build-tripwire.mjs and writes reviewable email + SMS outreach drafts
 * (outreach-drafts.json and outreach-drafts.md) for ready prospects.
 *
 * Usage:
 *   node scripts/draft-tripwire-outreach.mjs --report ./dist/build-report.json
 *   node scripts/draft-tripwire-outreach.mjs --report ./dist/build-report.json --sender "Soren, Rewrite Labs"
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs as parseCliArgs } from 'node:util';

function cleanSentence(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function toSecondPerson(sentence) {
  if (/^Current\s+/i.test(sentence)) return sentence.replace(/^Current\s+/i, 'Your current ');
  if (/^Legacy\s+/i.test(sentence)) {
    return sentence.replace(/^Legacy\s+/i, 'Your current site is a legacy ');
  }
  return sentence;
}

function buildAuditHook(audit) {
  if (!audit || typeof audit !== 'object') return null;
  const desc = toSecondPerson(cleanSentence(audit.issue_description));
  const hasScore = Number.isFinite(Number(audit.mobile_score));
  const score = hasScore ? Number(audit.mobile_score) : null;

  if (audit.status === 'parked_domain') {
    return desc || 'Your current domain loads a parked page with no click-to-call button.';
  }
  if (audit.status === 'poor_mobile_ux') {
    if (desc && score !== null && !desc.includes(String(score))) {
      return `${desc} It currently scores ${score}/100 on mobile.`;
    }
    if (desc) return desc;
    if (score !== null) return `Your current site scores ${score}/100 on mobile.`;
  }
  return desc || null;
}

function buildSubject(entry) {
  const name = entry.business_name;
  const status = entry.current_site_audit?.status;
  if (status === 'parked_domain') return `Mobile preview for ${name} (your domain is currently parked)`;
  if (status === 'poor_mobile_ux') return `Faster mobile preview for ${name}`;
  return `Quick mobile preview for ${name}`;
}

function mapOptionalFollowUps(optionalGaps = []) {
  const asks = [];
  for (const gap of optionalGaps) {
    if (gap === 'missing_verified_photos' || String(gap).startsWith('unresolved_photo:')) {
      asks.push('2-3 real job-site photos');
    } else if (gap === 'missing_business_hours') {
      asks.push('operating hours');
    } else if (gap === 'missing_email') {
      asks.push('preferred estimate email');
    }
  }
  return [...new Set(asks)];
}

export function draftForProspect(entry, { sender = 'Rewrite Labs', includeUnready = false } = {}) {
  if (!entry || typeof entry !== 'object' || !entry.prospect_id || !entry.business_name) {
    return {
      skipped: true,
      prospect_id: entry?.prospect_id || 'unknown',
      reason: 'invalid_report_entry'
    };
  }

  if (!includeUnready && entry.ready_for_outreach !== true) {
    return {
      skipped: true,
      prospect_id: entry.prospect_id,
      business_name: entry.business_name,
      reason: `blocking_gaps:${(entry.blocking_gaps || []).join(',') || 'not_ready'}`
    };
  }

  const emailTo = String(entry.contact?.email ?? '').trim() || null;
  const phoneTo = String(entry.contact?.phone ?? '').trim() || null;
  if (!emailTo && !phoneTo) {
    return {
      skipped: true,
      prospect_id: entry.prospect_id,
      business_name: entry.business_name,
      reason: 'no_contact_channel'
    };
  }

  const previewUrl = String(entry.preview_url ?? '').trim();
  if (!previewUrl) {
    return {
      skipped: true,
      prospect_id: entry.prospect_id,
      business_name: entry.business_name,
      reason: 'missing_preview_url'
    };
  }

  const name = entry.business_name;
  const location = String(entry.location ?? '').trim();
  const auditHook = buildAuditHook(entry.current_site_audit);
  const reviews =
    entry.google_reviews &&
    Number.isFinite(Number(entry.google_reviews.rating)) &&
    Number(entry.google_reviews.count) >= 1
      ? { rating: Number(entry.google_reviews.rating), count: Number(entry.google_reviews.count) }
      : null;

  const openerLine = location
    ? `I checked out ${name} in ${location}.`
    : `I checked out ${name} online.`;

  const proofLine = reviews
    ? `You already have ${reviews.count} Google reviews (${reviews.rating}/5), so I put your real rating, services, and a tap-to-call button into a fast mobile preview:`
    : 'I put your services and a tap-to-call button into a fast mobile preview:';

  const emailParagraphs = [
    `Hi ${name} team,`,
    auditHook ? `${openerLine} ${auditHook}` : openerLine,
    `${proofLine}\n${previewUrl}`,
    'This preview is private and hidden from Google. Open it on your phone and let me know if you want to put it live on your domain.',
    `Best,\n${sender}`
  ];

  const email = emailTo
    ? {
        to: emailTo,
        subject: buildSubject(entry),
        body: emailParagraphs.join('\n\n')
      }
    : null;

  const mobileScore = Number.isFinite(Number(entry.current_site_audit?.mobile_score))
    ? Number(entry.current_site_audit.mobile_score)
    : null;
  const smsLead =
    entry.current_site_audit?.status === 'parked_domain'
      ? 'saw your site is parked'
      : entry.current_site_audit?.status === 'poor_mobile_ux'
        ? mobileScore !== null
          ? `saw your site scores ${mobileScore}/100 on mobile`
          : 'saw your mobile site needs a tune-up'
        : 'put together a fast mobile preview for you';

  const smsBody = `Hi ${name}, ${smsLead}. Built a private mobile preview with tap-to-call: ${previewUrl} - ${sender}`;
  const sms = phoneTo
    ? {
        to: phoneTo,
        body: smsBody,
        chars: smsBody.length
      }
    : null;

  const followUpAsks = mapOptionalFollowUps(entry.optional_gaps);

  return {
    skipped: false,
    status: 'draft_for_review',
    prospect_id: entry.prospect_id,
    business_name: name,
    preview_url: previewUrl,
    primary_channel: email ? 'email' : 'sms',
    email,
    sms,
    audit_status: entry.current_site_audit?.status || null,
    operator_notes: followUpAsks.length
      ? [`Ask client for: ${followUpAsks.join(', ')}`]
      : []
  };
}

export function renderMarkdownReview(batch) {
  const lines = [
    '# Tripwire outreach drafts',
    '',
    `- Generated: ${batch.generated_at}`,
    `- Drafts ready for review: ${batch.drafts.length}`,
    `- Skipped: ${batch.skipped.length}`,
    ''
  ];

  for (const draft of batch.drafts) {
    lines.push(`## ${draft.business_name} (\`${draft.prospect_id}\`)`);
    lines.push('');
    lines.push(`- Primary channel: ${draft.primary_channel}`);
    lines.push(`- Preview URL: ${draft.preview_url}`);
    if (draft.audit_status) lines.push(`- Audit status: ${draft.audit_status}`);
    if (draft.operator_notes.length > 0) {
      lines.push(`- Notes: ${draft.operator_notes.join('; ')}`);
    }
    lines.push('');

    if (draft.email) {
      lines.push(`### Email (to \`${draft.email.to}\`)`);
      lines.push('');
      lines.push(`**Subject:** ${draft.email.subject}`);
      lines.push('');
      lines.push('```text');
      lines.push(draft.email.body);
      lines.push('```');
      lines.push('');
    }

    if (draft.sms) {
      lines.push(`### SMS (to \`${draft.sms.to}\`, ${draft.sms.chars} chars)`);
      lines.push('');
      lines.push('```text');
      lines.push(draft.sms.body);
      lines.push('```');
      lines.push('');
    }
  }

  if (batch.skipped.length > 0) {
    lines.push('## Skipped prospects');
    lines.push('');
    for (const item of batch.skipped) {
      lines.push(`- \`${item.prospect_id}\`: ${item.reason}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export async function draftOutreachBatch(reportEntries, options = {}) {
  const entries = Array.isArray(reportEntries) ? reportEntries : [reportEntries];
  const drafts = [];
  const skipped = [];

  for (const entry of entries) {
    const result = draftForProspect(entry, options);
    if (result.skipped) skipped.push(result);
    else drafts.push(result);
  }

  const batch = {
    generated_at: new Date().toISOString(),
    sender: options.sender || 'Rewrite Labs',
    drafts,
    skipped
  };

  if (options.outDir) {
    const outDir = path.resolve(options.outDir);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(
      path.join(outDir, 'outreach-drafts.json'),
      JSON.stringify(batch, null, 2),
      'utf8'
    );
    await fs.writeFile(
      path.join(outDir, 'outreach-drafts.md'),
      renderMarkdownReview(batch),
      'utf8'
    );
  }

  return batch;
}

function printHelp() {
  console.log(`Usage: node scripts/draft-tripwire-outreach.mjs [options]

Options:
  --report <path>      Path to build-report.json (default: ./dist/build-report.json)
  --out <dir>          Output directory for outreach-drafts.json/.md (default: report directory)
  --sender <name>      Sender signature name (default: Rewrite Labs)
  --include-unready    Include entries where ready_for_outreach is false
  -h, --help           Show this help text`);
}

export function parseArgs(argv) {
  const { values } = parseCliArgs({
    args: argv.slice(2),
    strict: true,
    allowPositionals: false,
    options: {
      report: { type: 'string', default: './dist/build-report.json' },
      out: { type: 'string' },
      sender: { type: 'string', default: 'Rewrite Labs' },
      'include-unready': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }
    }
  });
  return {
    report: values.report,
    out: values.out || null,
    sender: values.sender,
    includeUnready: values['include-unready'],
    help: values.help
  };
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    printHelp();
    return;
  }

  const reportPath = path.resolve(args.report);
  const raw = await fs.readFile(reportPath, 'utf8');
  const reportEntries = JSON.parse(raw);
  const outDir = args.out ? path.resolve(args.out) : path.dirname(reportPath);

  const batch = await draftOutreachBatch(reportEntries, {
    outDir,
    sender: args.sender,
    includeUnready: args.includeUnready
  });

  console.log(`Tripwire outreach drafts written to ${outDir}:`);
  for (const draft of batch.drafts) {
    const channels = [draft.email ? 'email' : null, draft.sms ? `sms(${draft.sms.chars}c)` : null]
      .filter(Boolean)
      .join('+');
    console.log(`- ${draft.prospect_id}: primary=${draft.primary_channel} [${channels}]`);
  }
  for (const item of batch.skipped) {
    console.log(`- ${item.prospect_id}: skipped (${item.reason})`);
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error(`Drafting failed: ${err.message}`);
    process.exit(1);
  });
}
