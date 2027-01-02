#!/usr/bin/env node
/**
 * scripts/build-tripwire.mjs
 *
 * Zero-dependency Node.js static site generator for rewritelabs.io tripwire previews.
 * Compiles prospect manifest JSON into mobile-first static HTML bundles with
 * LocalBusiness JSON-LD, Open Graph metadata, llms.txt, robots.txt, optional
 * production sitemap.xml, and structured data-gap reporting.
 *
 * Usage:
 *   node scripts/build-tripwire.mjs
 *   node scripts/build-tripwire.mjs --write-sample ./prospect_manifest.json
 *   node scripts/build-tripwire.mjs --manifest ./prospect_manifest.json --out ./dist
 *   node scripts/build-tripwire.mjs --manifest ./prospect_manifest.json --out ./dist --mode production --base-url https://preview.rewritelabs.io
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs as parseCliArgs } from 'node:util';

const DEFAULT_BASE_URL = 'https://preview.rewritelabs.io';
const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

export const MOCK_PROSPECTS = [
  {
    prospect_id: 'divine-axe-charlotte',
    business_name: 'Divine Axe of Valor Tree Service',
    niche: 'Tree Removal & Arborist Care',
    location: 'Charlotte, NC',
    phone: '(704) 555-0192',
    email: 'estimates@divineaxe-example.com',
    hours: 'Mon-Sat 7:00 AM - 6:00 PM',
    google_reviews: {
      count: 127,
      rating: 4.5,
      top_quote:
        'Fast, clean, and explained why topping trees hurts long-term health. Left our yard spotless.'
    },
    differentiator_badge: 'We Never Top Trees - Safe, Arborist-Approved Pruning',
    services_offered: [
      'Hazardous Tree Removal',
      'Crown Thinning & Structural Pruning',
      'Stump Grinding & Root Clearing',
      '24/7 Storm Damage Cleanup'
    ],
    current_site_audit: {
      status: 'parked_domain',
      issue_description: 'Current domain is parked with no active landing page or click-to-call.',
      mobile_score: 0
    },
    primary_cta: {
      text: 'Call Now for a Free Estimate',
      action_type: 'tel'
    },
    verified_photos: []
  },
  {
    prospect_id: 'morgan-stump-removal',
    business_name: 'Morgan Stump & Lot Clearing',
    niche: 'Stump Grinding & Land Clearing',
    location: 'Matthews, NC',
    phone: '(704) 555-0148',
    email: '',
    hours: '',
    google_reviews: {
      count: 84,
      rating: 4.8,
      top_quote:
        'Cleared four huge oak stumps that kept hitting my mower deck. Done in under two hours.'
    },
    differentiator_badge: 'Deep-Grind Stump Removal - Lawn-Ready Finish',
    services_offered: [
      'Residential Stump Grinding',
      'Surface Root Removal',
      'Backyard Brush & Lot Clearing'
    ],
    current_site_audit: {
      status: 'poor_mobile_ux',
      issue_description: 'Legacy desktop-only page with broken mobile viewport and buried phone number.',
      mobile_score: 28
    },
    primary_cta: {
      text: 'Call for Same-Week Stump Quote',
      action_type: 'tel'
    },
    verified_photos: ['stump-grinder-action.jpg']
  }
];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeJsonLd(data) {
  return JSON.stringify(data, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function normalizeSlug(rawId) {
  const slug = String(rawId ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || slug === '.' || slug === '..') {
    throw new Error(`Invalid prospect_id "${rawId}": must contain alphanumeric characters`);
  }
  return slug;
}

export function normalizeBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid --base-url "${rawUrl}": must be a valid http(s) URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid --base-url "${rawUrl}": protocol must be http or https`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

function cleanPhoneDigits(phone) {
  const trimmed = String(phone ?? '').trim();
  const hasLeadingPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasLeadingPlus ? `+${digits}` : digits;
}

export function normalizeTelHref(phone) {
  const cleaned = cleanPhoneDigits(phone);
  return cleaned ? `tel:${cleaned}` : null;
}

function sanitizeHttpUrl(raw) {
  if (!raw) return null;
  try {
    const parsed = new URL(String(raw));
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function resolvePrimaryCta(prospect) {
  const actionType = String(prospect.primary_cta?.action_type || 'tel').toLowerCase();
  const telHref = normalizeTelHref(prospect.phone);
  const email = String(prospect.email ?? '').trim();
  const mailtoHref = email ? `mailto:${email}` : null;
  const cleanedDigits = cleanPhoneDigits(prospect.phone);
  const smsHref = cleanedDigits ? `sms:${cleanedDigits}` : null;
  const customUrl = sanitizeHttpUrl(prospect.primary_cta?.url);

  let href = null;
  if (actionType === 'tel') href = telHref || mailtoHref;
  else if (actionType === 'sms') href = smsHref || telHref || mailtoHref;
  else if (actionType === 'mailto') href = mailtoHref || telHref;
  else if (actionType === 'url') href = customUrl || telHref || mailtoHref;
  else href = telHref || mailtoHref;

  const defaultText =
    href?.startsWith('mailto:') ? 'Email for a Free Estimate' : 'Call for a Free Estimate';
  const text = String(prospect.primary_cta?.text || defaultText).trim();
  return { text, href, actionType };
}

function getValidReviews(prospect) {
  const reviews = prospect.google_reviews;
  if (!reviews || typeof reviews !== 'object') return null;
  const rating = Number(reviews.rating);
  const count = Number(reviews.count);
  const hasAggregate =
    Number.isFinite(rating) && rating > 0 && rating <= 5 && Number.isInteger(count) && count >= 1;
  const topQuote = String(reviews.top_quote ?? '').trim();
  return {
    hasAggregate,
    rating: hasAggregate ? rating : null,
    count: hasAggregate ? count : null,
    topQuote: topQuote || null
  };
}

function parsePostalAddress(location) {
  const match = String(location ?? '')
    .trim()
    .match(/^([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/);
  if (!match) return undefined;
  return {
    '@type': 'PostalAddress',
    addressLocality: match[1].trim(),
    addressRegion: match[2],
    postalCode: match[3] || undefined
  };
}

export function detectDataGaps(prospect, unresolvedPhotos = []) {
  const blocking = [];
  const optional = [];

  const cta = resolvePrimaryCta(prospect);
  const services = (prospect.services_offered || []).map((s) => String(s ?? '').trim()).filter(Boolean);
  const reviews = getValidReviews(prospect);

  if (!cta.href) blocking.push('missing_contact_channel');
  if (!cleanPhoneDigits(prospect.phone)) {
    if (cta.actionType === 'tel' || cta.actionType === 'sms') blocking.push('missing_phone');
    else optional.push('missing_phone');
  }
  if (services.length === 0) blocking.push('missing_services');

  if (!String(prospect.email ?? '').trim()) optional.push('missing_email');
  if (!String(prospect.hours ?? '').trim()) optional.push('missing_business_hours');
  if (!Array.isArray(prospect.verified_photos) || prospect.verified_photos.length === 0) {
    optional.push('missing_verified_photos');
  }
  if (!reviews?.hasAggregate) optional.push('missing_google_reviews');
  if (!reviews?.topQuote) optional.push('missing_review_quote');
  for (const photo of unresolvedPhotos) {
    optional.push(`unresolved_photo:${photo}`);
  }

  return {
    blocking_gaps: [...new Set(blocking)],
    optional_gaps: [...new Set(optional)]
  };
}

async function resolvePhotos(prospect, siteDir, canonicalUrl, searchDirs) {
  const rawPhotos = Array.isArray(prospect.verified_photos) ? prospect.verified_photos : [];
  const resolved = [];
  const unresolved = [];

  for (const entry of rawPhotos) {
    const photo = String(entry ?? '').trim();
    if (!photo) continue;

    const httpUrl = sanitizeHttpUrl(photo);
    if (httpUrl) {
      resolved.push({ src: httpUrl, absoluteUrl: httpUrl, alt: prospect.business_name });
      continue;
    }

    let sourcePath = null;
    for (const dir of searchDirs) {
      if (!dir) continue;
      const candidate = path.resolve(dir, photo);
      try {
        const stat = await fs.stat(candidate);
        if (stat.isFile()) {
          sourcePath = candidate;
          break;
        }
      } catch {
        // Try next search directory.
      }
    }

    if (!sourcePath) {
      unresolved.push(photo);
      continue;
    }

    const baseName = path.basename(sourcePath);
    const assetsOut = path.join(siteDir, 'assets');
    await fs.mkdir(assetsOut, { recursive: true });
    await fs.copyFile(sourcePath, path.join(assetsOut, baseName));
    resolved.push({
      src: `./assets/${encodeURIComponent(baseName)}`,
      absoluteUrl: `${canonicalUrl}assets/${encodeURIComponent(baseName)}`,
      alt: `${prospect.business_name} - ${prospect.niche || 'Local Service'}`
    });
  }

  return { resolved, unresolved };
}

export function buildJsonLd(prospect, canonicalUrl, resolvedPhotos = []) {
  const reviews = getValidReviews(prospect);
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: prospect.business_name,
    description: `${prospect.niche || 'Local Service'} in ${prospect.location || 'your area'}. ${prospect.differentiator_badge || ''}`.trim(),
    url: canonicalUrl,
    telephone: String(prospect.phone ?? '').trim() || undefined,
    email: String(prospect.email ?? '').trim() || undefined,
    openingHours: String(prospect.hours ?? '').trim() || undefined,
    areaServed: String(prospect.location ?? '').trim() || undefined,
    address: parsePostalAddress(prospect.location),
    image: resolvedPhotos.length > 0 ? resolvedPhotos.map((p) => p.absoluteUrl) : undefined,
    aggregateRating: reviews?.hasAggregate
      ? {
          '@type': 'AggregateRating',
          ratingValue: reviews.rating,
          reviewCount: reviews.count
        }
      : undefined
  };
  return safeJsonLd(schema);
}

export function renderHtml(prospect, { baseUrl, slug, mode = 'preview', resolvedPhotos = [] }) {
  const rawName = String(prospect.business_name ?? '').trim();
  const rawNiche = String(prospect.niche ?? 'Local Service').trim();
  const rawLocation = String(prospect.location ?? '').trim();
  const rawPhone = String(prospect.phone ?? '').trim();
  const rawEmail = String(prospect.email ?? '').trim();
  const rawHours = String(prospect.hours ?? '').trim();
  const rawBadge = String(prospect.differentiator_badge ?? 'Trusted Local Specialists').trim();
  const cta = resolvePrimaryCta(prospect);
  const reviews = getValidReviews(prospect);
  const services = (prospect.services_offered || [])
    .map((s) => String(s ?? '').trim())
    .filter(Boolean);

  const canonicalUrl = `${baseUrl}/${slug}/`;
  const rawTitle = rawLocation ? `${rawName} | ${rawNiche} in ${rawLocation}` : `${rawName} | ${rawNiche}`;
  const ratingSnippet = reviews?.hasAggregate
    ? ` Rated ${reviews.rating}/5 across ${reviews.count} Google reviews.`
    : '';
  const rawMetaDesc = `${rawName} provides ${rawNiche.toLowerCase()}${rawLocation ? ` in ${rawLocation}` : ''}.${ratingSnippet} ${cta.text}.`;

  const ogImage = resolvedPhotos[0]?.absoluteUrl || null;
  const robotsMeta =
    mode === 'production'
      ? ''
      : '\n  <meta name="robots" content="noindex, nofollow">';

  const ratingHtml = reviews?.hasAggregate
    ? `
      <div class="rating-row">
        <span class="rating-stars" aria-label="Rated ${escapeHtml(reviews.rating)} out of 5 stars">&#9733; ${escapeHtml(reviews.rating)}</span>
        <span>(${escapeHtml(reviews.count)} Google Reviews)</span>
      </div>`
    : '';

  const ctaLabel =
    cta.href?.startsWith('tel:') && rawPhone ? `${cta.text}: ${rawPhone}` : cta.text;
  const heroCtaHtml = cta.href
    ? `<a class="cta-btn" href="${escapeHtml(cta.href)}">${escapeHtml(ctaLabel)}</a>`
    : `<a class="cta-btn" href="#contact">${escapeHtml(cta.text)}</a>`;

  const photosHtml =
    resolvedPhotos.length > 0
      ? `
    <section class="card">
      <h2>Recent Work</h2>
      <div class="photo-grid">
${resolvedPhotos
  .map(
    (p, idx) =>
      `        <img class="work-photo" src="${escapeHtml(p.src)}" alt="${escapeHtml(p.alt)}" loading="${idx === 0 ? 'eager' : 'lazy'}">`
  )
  .join('\n')}
      </div>
    </section>`
      : '';

  const servicesHtml =
    services.length > 0
      ? `
    <section class="card">
      <h2>Confirmed Services</h2>
      <ul class="service-list">
${services
  .map(
    (svc) => `        <li class="service-item">
          <span class="check" aria-hidden="true">&#10003;</span>
          <span>${escapeHtml(svc)}</span>
        </li>`
  )
  .join('\n')}
      </ul>
    </section>`
      : '';

  const reviewCardHtml = reviews?.topQuote
    ? `
    <section class="card">
      <h2>What Local Customers Say</h2>
      <blockquote>&ldquo;${escapeHtml(reviews.topQuote)}&rdquo;</blockquote>
      <div class="quote-meta">Google Review &middot; ${escapeHtml(rawName)}</div>
    </section>`
    : '';

  const telHref = normalizeTelHref(rawPhone);
  const phoneRowHtml = rawPhone
    ? `<p class="contact-line"><strong>Phone:</strong> ${
        telHref ? `<a href="${escapeHtml(telHref)}">${escapeHtml(rawPhone)}</a>` : escapeHtml(rawPhone)
      }</p>`
    : '';
  const emailRowHtml = rawEmail
    ? `<p class="contact-line"><strong>Email:</strong> <a href="mailto:${escapeHtml(rawEmail)}">${escapeHtml(rawEmail)}</a></p>`
    : '';

  const stickyCtaHtml = cta.href
    ? `
  <nav class="sticky-cta" aria-label="Quick contact">
    <a class="cta-btn" href="${escapeHtml(cta.href)}">${escapeHtml(cta.text)}${
      cta.href.startsWith('tel:') && rawPhone ? ` (${escapeHtml(rawPhone)})` : ''
    }</a>
  </nav>`
    : '';

  const footerHtml =
    mode === 'production'
      ? `&copy; ${new Date().getUTCFullYear()} ${escapeHtml(rawName)}`
      : `Preview prepared by <a href="https://rewritelabs.io">Rewrite Labs</a> for ${escapeHtml(rawName)}`;

  const topbarMeta = [rawLocation, rawPhone].filter(Boolean).map(escapeHtml).join(' &middot; ');
  const jsonLd = buildJsonLd(prospect, canonicalUrl, resolvedPhotos);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">${robotsMeta}
  <title>${escapeHtml(rawTitle)}</title>
  <meta name="description" content="${escapeHtml(rawMetaDesc)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(rawTitle)}">
  <meta property="og:description" content="${escapeHtml(rawMetaDesc)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">${
    ogImage ? `\n  <meta property="og:image" content="${escapeHtml(ogImage)}">` : ''
  }
  <meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">
  <script type="application/ld+json">
${jsonLd}
  </script>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --ink: #0f172a;
      --muted: #475569;
      --accent: #166534;
      --accent-hover: #14532d;
      --focus: #15803d;
      --badge-bg: #dcfce7;
      --star: #a16207;
      --border: #e2e8f0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: var(--ink);
      background: var(--bg);
      line-height: 1.55;
      padding-bottom: ${cta.href ? '5.5rem' : '2rem'};
    }
    a { color: var(--accent); }
    a:focus-visible, .cta-btn:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
    .wrap { max-width: 720px; margin: 0 auto; padding: 1.25rem; }
    header { background: var(--surface); border-bottom: 1px solid var(--border); padding: 0.9rem 1.25rem; }
    .topbar { max-width: 720px; margin: 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
    .brand { font-weight: 700; font-size: 1.05rem; }
    .location-pill { font-size: 0.85rem; color: var(--muted); }
    .hero { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 1.75rem 1.4rem; margin-top: 1.25rem; }
    .badge { display: inline-block; background: var(--badge-bg); color: var(--accent); font-weight: 600; font-size: 0.82rem; padding: 0.35rem 0.7rem; border-radius: 999px; margin-bottom: 0.85rem; }
    h1 { font-size: clamp(1.6rem, 4.5vw, 2.2rem); line-height: 1.18; margin: 0 0 0.75rem; }
    .rating-row { font-size: 0.95rem; color: var(--muted); margin-bottom: 1.25rem; }
    .rating-stars { color: var(--star); font-weight: 700; margin-right: 0.35rem; }
    .cta-btn { display: inline-block; width: 100%; text-align: center; background: var(--accent); color: #ffffff; text-decoration: none; font-weight: 700; font-size: 1.05rem; padding: 0.95rem 1.25rem; border-radius: 10px; }
    .cta-btn:hover { background: var(--accent-hover); }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 1.4rem; margin-top: 1rem; }
    h2 { font-size: 1.15rem; margin: 0 0 0.85rem; }
    .service-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.6rem; }
    .service-item { display: flex; align-items: flex-start; gap: 0.55rem; }
    .check { color: var(--accent); font-weight: 700; }
    .photo-grid { display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .work-photo { width: 100%; height: 220px; object-fit: cover; border-radius: 10px; display: block; border: 1px solid var(--border); }
    blockquote { margin: 0; font-style: italic; color: var(--ink); }
    .quote-meta { margin-top: 0.6rem; font-size: 0.85rem; color: var(--muted); }
    .contact-line { margin: 0 0 0.5rem; }
    .contact-line:last-child { margin-bottom: 0; }
    footer { text-align: center; font-size: 0.82rem; color: var(--muted); margin-top: 1.5rem; }
    .sticky-cta { position: fixed; left: 0; right: 0; bottom: 0; background: var(--surface); border-top: 1px solid var(--border); padding: 0.75rem 1rem; z-index: 20; }
    .sticky-cta .cta-btn { max-width: 720px; margin: 0 auto; display: block; }
    @media (min-width: 640px) {
      .sticky-cta { display: none; }
      body { padding-bottom: 2rem; }
      .cta-btn { width: auto; min-width: 260px; }
    }
  </style>
</head>
<body>
  <header>
    <div class="topbar">
      <div class="brand">${escapeHtml(rawName)}</div>
      ${topbarMeta ? `<div class="location-pill">${topbarMeta}</div>` : ''}
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <div class="badge">${escapeHtml(rawBadge)}</div>
      <h1>${escapeHtml(rawNiche)}${rawLocation ? ` in ${escapeHtml(rawLocation)}` : ''}</h1>${ratingHtml}
      ${heroCtaHtml}
    </section>${photosHtml}${servicesHtml}${reviewCardHtml}

    <section class="card" id="contact">
      <h2>Hours &amp; Direct Contact</h2>
      ${rawLocation ? `<p class="contact-line"><strong>Service Area:</strong> ${escapeHtml(rawLocation)}</p>` : ''}
      <p class="contact-line"><strong>Hours:</strong> ${escapeHtml(rawHours || 'Call for current availability')}</p>
      ${phoneRowHtml}
      ${emailRowHtml}
    </section>

    <footer>
      ${footerHtml}
    </footer>
  </main>${stickyCtaHtml}
</body>
</html>
`;
}

function renderLlmsTxt(prospect, canonicalUrl) {
  const reviews = getValidReviews(prospect);
  const services = (prospect.services_offered || [])
    .map((s) => String(s ?? '').trim())
    .filter(Boolean);
  const lines = [
    `# ${prospect.business_name}`,
    `> ${prospect.niche || 'Local Service'}${prospect.location ? ` in ${prospect.location}` : ''}`,
    '',
    `- URL: ${canonicalUrl}`,
    `- Phone: ${String(prospect.phone ?? '').trim() || 'N/A'}`
  ];
  if (String(prospect.email ?? '').trim()) lines.push(`- Email: ${String(prospect.email).trim()}`);
  if (String(prospect.hours ?? '').trim()) lines.push(`- Hours: ${String(prospect.hours).trim()}`);
  if (reviews?.hasAggregate) {
    lines.push(`- Google Rating: ${reviews.rating}/5 (${reviews.count} reviews)`);
  }
  if (String(prospect.differentiator_badge ?? '').trim()) {
    lines.push(`- Differentiator: ${String(prospect.differentiator_badge).trim()}`);
  }
  if (services.length > 0) {
    lines.push(`- Services: ${services.join(', ')}`);
  }
  return `${lines.join('\n')}\n`;
}

export async function buildSites(prospects, options = {}) {
  const mode = options.mode || 'preview';
  if (mode !== 'preview' && mode !== 'production') {
    throw new Error(`Invalid --mode "${mode}": expected "preview" or "production"`);
  }

  const baseUrl = normalizeBaseUrl(options.baseUrl || DEFAULT_BASE_URL);
  const outDir = path.resolve(options.out || './dist');
  const assetSearchDirs = [options.assetsDir, options.manifestDir].filter(Boolean);

  await fs.mkdir(outDir, { recursive: true });

  const seenSlugs = new Set();
  const buildReport = [];
  const sitemapUrls = [];

  for (const prospect of prospects) {
    if (!prospect || typeof prospect !== 'object' || !prospect.prospect_id || !prospect.business_name) {
      throw new Error('Invalid prospect entry: missing prospect_id or business_name');
    }

    const slug = normalizeSlug(prospect.prospect_id);
    if (seenSlugs.has(slug)) {
      throw new Error(`Duplicate normalized slug "${slug}" (from prospect_id "${prospect.prospect_id}")`);
    }
    seenSlugs.add(slug);

    const siteDir = path.join(outDir, slug);
    await fs.mkdir(siteDir, { recursive: true });

    const previewUrl = `${baseUrl}/${slug}/`;
    const { resolved: resolvedPhotos, unresolved: unresolvedPhotos } = await resolvePhotos(
      prospect,
      siteDir,
      previewUrl,
      assetSearchDirs
    );

    const html = renderHtml(prospect, { baseUrl, slug, mode, resolvedPhotos });
    const htmlPath = path.join(siteDir, 'index.html');
    await fs.writeFile(htmlPath, html, 'utf8');
    await fs.writeFile(path.join(siteDir, 'llms.txt'), renderLlmsTxt(prospect, previewUrl), 'utf8');

    const { blocking_gaps, optional_gaps } = detectDataGaps(prospect, unresolvedPhotos);
    const reviews = getValidReviews(prospect);
    sitemapUrls.push(previewUrl);

    buildReport.push({
      prospect_id: slug,
      business_name: prospect.business_name,
      location: String(prospect.location ?? '').trim() || null,
      contact: {
        phone: String(prospect.phone ?? '').trim() || null,
        email: String(prospect.email ?? '').trim() || null
      },
      google_reviews: reviews?.hasAggregate
        ? { rating: reviews.rating, count: reviews.count }
        : null,
      mode,
      output_file: htmlPath,
      bytes: Buffer.byteLength(html, 'utf8'),
      preview_url: previewUrl,
      ready_for_outreach: blocking_gaps.length === 0,
      blocking_gaps,
      optional_gaps,
      current_site_audit: prospect.current_site_audit || null
    });
  }

  if (mode === 'production') {
    const robotsTxt = `User-agent: *\nAllow: /\nSitemap: ${baseUrl}/sitemap.xml\n`;
    await fs.writeFile(path.join(outDir, 'robots.txt'), robotsTxt, 'utf8');

    const sitemapXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<urlset xmlns="${SITEMAP_NS}">`,
      ...sitemapUrls.map((url) => `  <url><loc>${escapeHtml(url)}</loc></url>`),
      '</urlset>',
      ''
    ].join('\n');
    await fs.writeFile(path.join(outDir, 'sitemap.xml'), sitemapXml, 'utf8');
  } else {
    const robotsTxt = 'User-agent: *\nDisallow: /\n';
    await fs.writeFile(path.join(outDir, 'robots.txt'), robotsTxt, 'utf8');
    await fs.rm(path.join(outDir, 'sitemap.xml'), { force: true });
  }

  await fs.writeFile(
    path.join(outDir, 'build-report.json'),
    JSON.stringify(buildReport, null, 2),
    'utf8'
  );

  return { outDir, mode, baseUrl, buildReport };
}

function printHelp() {
  console.log(`Usage: node scripts/build-tripwire.mjs [options]

Options:
  --manifest <path>       Path to prospect manifest JSON (array or single object)
  --out <dir>             Output directory (default: ./dist)
  --base-url <url>        Base URL for canonical/OG links (default: ${DEFAULT_BASE_URL})
  --mode <mode>           "preview" (noindex, Disallow: /) or "production" (default: preview)
  --assets-dir <dir>      Directory to resolve local verified_photos filenames
  --write-sample <path>   Write built-in sample manifest JSON and exit
  -h, --help              Show this help text`);
}

export function parseArgs(argv) {
  const { values } = parseCliArgs({
    args: argv.slice(2),
    strict: true,
    allowPositionals: false,
    options: {
      manifest: { type: 'string' },
      out: { type: 'string', default: './dist' },
      'base-url': { type: 'string', default: DEFAULT_BASE_URL },
      mode: { type: 'string', default: 'preview' },
      'assets-dir': { type: 'string' },
      'write-sample': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false }
    }
  });
  return {
    manifest: values.manifest || null,
    out: values.out,
    baseUrl: values['base-url'],
    mode: values.mode,
    assetsDir: values['assets-dir'] || null,
    writeSample: values['write-sample'] || null,
    help: values.help
  };
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    printHelp();
    return;
  }

  if (args.writeSample) {
    const samplePath = path.resolve(args.writeSample);
    await fs.mkdir(path.dirname(samplePath), { recursive: true });
    await fs.writeFile(samplePath, JSON.stringify(MOCK_PROSPECTS, null, 2), 'utf8');
    console.log(`Wrote sample manifest to ${samplePath}`);
    return;
  }

  let prospects = MOCK_PROSPECTS;
  let manifestDir = null;
  if (args.manifest) {
    const manifestPath = path.resolve(args.manifest);
    manifestDir = path.dirname(manifestPath);
    const raw = await fs.readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(raw);
    prospects = Array.isArray(parsed) ? parsed : [parsed];
    console.log(`Loaded ${prospects.length} prospect(s) from ${manifestPath}`);
  } else {
    console.log(`No --manifest provided; using ${MOCK_PROSPECTS.length} built-in mock prospect(s).`);
  }

  const { buildReport, mode } = await buildSites(prospects, {
    out: args.out,
    baseUrl: args.baseUrl,
    mode: args.mode,
    assetsDir: args.assetsDir,
    manifestDir
  });

  console.log(`\nTripwire build summary (mode=${mode}):`);
  for (const item of buildReport) {
    const blocking = item.blocking_gaps.length ? item.blocking_gaps.join(', ') : 'none';
    const optional = item.optional_gaps.length ? item.optional_gaps.join(', ') : 'none';
    console.log(
      `- ${item.prospect_id}: ${item.bytes} bytes | ready=${item.ready_for_outreach} | blocking=[${blocking}] | optional=[${optional}]`
    );
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error(`Build failed: ${err.message}`);
    process.exit(1);
  });
}
