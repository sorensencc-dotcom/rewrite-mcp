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

async function resolveSingleAsset(entry, siteDir, canonicalUrl, searchDirs, alt) {
  const asset = String(entry ?? '').trim();
  if (!asset) return { resolved: null, unresolved: null };

  const httpUrl = sanitizeHttpUrl(asset);
  if (httpUrl) {
    return { resolved: { src: httpUrl, absoluteUrl: httpUrl, alt }, unresolved: null };
  }

  let sourcePath = null;
  for (const dir of searchDirs) {
    if (!dir) continue;
    const candidate = path.resolve(dir, asset);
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
    return { resolved: null, unresolved: asset };
  }

  const baseName = path.basename(sourcePath);
  const assetsOut = path.join(siteDir, 'assets');
  await fs.mkdir(assetsOut, { recursive: true });
  await fs.copyFile(sourcePath, path.join(assetsOut, baseName));
  return {
    resolved: {
      src: `./assets/${encodeURIComponent(baseName)}`,
      absoluteUrl: `${canonicalUrl}assets/${encodeURIComponent(baseName)}`,
      alt
    },
    unresolved: null
  };
}

async function resolvePhotos(prospect, siteDir, canonicalUrl, searchDirs) {
  const rawPhotos = Array.isArray(prospect.verified_photos) ? prospect.verified_photos : [];
  const resolved = [];
  const unresolved = [];
  const alt = `${prospect.business_name} - ${prospect.niche || 'Local Service'}`;

  for (const entry of rawPhotos) {
    const result = await resolveSingleAsset(entry, siteDir, canonicalUrl, searchDirs, alt);
    if (result.resolved) resolved.push(result.resolved);
    else if (result.unresolved) unresolved.push(result.unresolved);
  }

  let beforeScreenshot = null;
  if (prospect.current_site_audit?.before_screenshot) {
    const beforeRes = await resolveSingleAsset(
      prospect.current_site_audit.before_screenshot,
      siteDir,
      canonicalUrl,
      searchDirs,
      `Previous site screenshot for ${prospect.business_name}`
    );
    beforeScreenshot = beforeRes.resolved;
  }

  return { resolved, unresolved, beforeScreenshot };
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

function getMonogram(businessName) {
  const words = String(businessName ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w));
  if (words.length === 0) return 'LS';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function formatAuditStatus(status) {
  const s = String(status ?? '').trim().toLowerCase();
  if (s === 'parked_domain') return 'Parked Domain';
  if (s === 'poor_mobile_ux') return 'Poor Mobile UX';
  if (s === 'no_website') return 'No Active Website';
  if (!s) return 'Current Site Issue';
  return s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function renderHtml(
  prospect,
  { baseUrl, slug, mode = 'preview', resolvedPhotos = [], beforeScreenshot = null }
) {
  const rawName = String(prospect.business_name ?? '').trim();
  const rawNiche = String(prospect.niche ?? 'Local Service').trim();
  const rawLocation = String(prospect.location ?? '').trim();
  const rawPhone = String(prospect.phone ?? '').trim();
  const rawEmail = String(prospect.email ?? '').trim();
  const rawHours = String(prospect.hours ?? '').trim();
  const rawBadge = String(prospect.differentiator_badge ?? 'Local Specialists').trim();
  const monogram = getMonogram(rawName);
  const cta = resolvePrimaryCta(prospect);
  const reviews = getValidReviews(prospect);
  const services = (prospect.services_offered || [])
    .map((s) => String(s ?? '').trim())
    .filter(Boolean);
  const audit =
    prospect.current_site_audit && typeof prospect.current_site_audit === 'object'
      ? prospect.current_site_audit
      : null;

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

  const telHref = normalizeTelHref(rawPhone);
  const ctaLabel =
    cta.href?.startsWith('tel:') && rawPhone ? `${cta.text} · ${rawPhone}` : cta.text;
  const primaryHref = cta.href || '#contact';

  const heroRatingHtml = reviews?.hasAggregate
    ? `
        <div class="hero-rating">
          <span class="stars" aria-hidden="true">&#9733;&#9733;&#9733;&#9733;&#9733;</span>
          <strong>${escapeHtml(reviews.rating)}/5</strong>
          <span>from ${escapeHtml(reviews.count)} Google reviews</span>
        </div>`
    : '';

  const heroRightHtml =
    resolvedPhotos.length > 0
      ? `
      <figure class="hero-media">
        <img src="${escapeHtml(resolvedPhotos[0].src)}" alt="${escapeHtml(resolvedPhotos[0].alt)}" loading="eager">
        ${
          rawLocation
            ? `<figcaption>${escapeHtml(rawName)} &middot; ${escapeHtml(rawLocation)}</figcaption>`
            : ''
        }
      </figure>`
      : `
      <aside class="dispatch-card" aria-label="Service snapshot">
        <div class="dispatch-kicker">Direct Dispatch</div>
        <div class="dispatch-business">${escapeHtml(rawName)}</div>
        <dl class="dispatch-list">
          ${rawLocation ? `<div><dt>Service Area</dt><dd>${escapeHtml(rawLocation)}</dd></div>` : ''}
          <div><dt>Hours</dt><dd>${escapeHtml(rawHours || 'Call for current availability')}</dd></div>
          ${
            rawPhone
              ? `<div><dt>Phone</dt><dd>${
                  telHref
                    ? `<a href="${escapeHtml(telHref)}">${escapeHtml(rawPhone)}</a>`
                    : escapeHtml(rawPhone)
                }</dd></div>`
              : ''
          }
          ${
            reviews?.hasAggregate
              ? `<div><dt>Google Rating</dt><dd><span class="amber-text">&#9733; ${escapeHtml(reviews.rating)}</span> (${escapeHtml(reviews.count)} reviews)</dd></div>`
              : ''
          }
        </dl>
        ${
          services.length > 0
            ? `<div class="dispatch-foot">${escapeHtml(services.length)} core services ready to book</div>`
            : ''
        }
      </aside>`;

  const factItems = [];
  if (rawLocation) factItems.push({ label: 'Service Area', value: rawLocation });
  if (services.length > 0) factItems.push({ label: 'Core Services', value: `${services.length} Listed` });
  if (reviews?.hasAggregate) {
    factItems.push({ label: 'Google Rating', value: `${reviews.rating}/5 (${reviews.count})` });
  }
  if (rawHours) factItems.push({ label: 'Availability', value: rawHours });

  const factsStripHtml =
    factItems.length > 0
      ? `
  <section class="facts-strip" aria-label="Business highlights">
    <div class="container facts-grid">
${factItems
  .map(
    (item) => `      <div class="fact">
        <span class="fact-label">${escapeHtml(item.label)}</span>
        <span class="fact-value">${escapeHtml(item.value)}</span>
      </div>`
  )
  .join('\n')}
    </div>
  </section>`
      : '';

  const servicesHtml =
    services.length > 0
      ? `
  <section class="section" id="services">
    <div class="container">
      <div class="section-head">
        <span class="eyebrow">What We Handle</span>
        <h2>Confirmed Services</h2>
      </div>
      <div class="services-grid">
${services
  .map(
    (svc, idx) => `        <article class="service-card">
          <span class="service-num">${String(idx + 1).padStart(2, '0')}</span>
          <h3>${escapeHtml(svc)}</h3>
        </article>`
  )
  .join('\n')}
      </div>
    </div>
  </section>`
      : '';

  const galleryPhotos = resolvedPhotos.length > 1 ? resolvedPhotos.slice(1) : [];
  const photosHtml =
    galleryPhotos.length > 0
      ? `
  <section class="section section-alt">
    <div class="container">
      <div class="section-head">
        <span class="eyebrow">Recent Work</span>
        <h2>On the Job</h2>
      </div>
      <div class="photo-grid">
${galleryPhotos
  .map(
    (p) =>
      `        <img class="work-photo" src="${escapeHtml(p.src)}" alt="${escapeHtml(p.alt)}" loading="lazy">`
  )
  .join('\n')}
      </div>
    </div>
  </section>`
      : '';

  const reviewCardHtml = reviews?.topQuote
    ? `
  <section class="section review-band">
    <div class="container">
      <div class="review-wrap">
        <span class="quote-mark" aria-hidden="true">&ldquo;</span>
        <div>
          <span class="eyebrow">Local Feedback</span>
          <blockquote>${escapeHtml(reviews.topQuote)}</blockquote>
          <div class="quote-meta">
            ${
              reviews.hasAggregate
                ? `<span class="amber-text">&#9733; ${escapeHtml(reviews.rating)}</span> &middot; `
                : ''
            }Google Review &middot; ${escapeHtml(rawName)}
          </div>
        </div>
      </div>
    </div>
  </section>`
    : '';

  const hasScore =
    audit && audit.mobile_score !== undefined && audit.mobile_score !== null && Number.isFinite(Number(audit.mobile_score));
  const mobileScore = hasScore ? Math.max(0, Math.min(100, Number(audit.mobile_score))) : null;
  const auditImprovements = [
    'Mobile-first layout built for phone screens',
    cta.href ? 'Direct tap-to-call button above the fold' : 'Clear direct contact section',
    services.length > 0 ? `${services.length} confirmed services laid out for fast scanning` : null,
    reviews?.hasAggregate ? `Real ${reviews.rating}/5 Google rating (${reviews.count} reviews) featured` : null,
    'Structured LocalBusiness schema for search clarity'
  ].filter(Boolean);

  const beforeAfterHtml =
    mode !== 'production' && audit
      ? `
  <section class="section section-alt compare-section" id="comparison">
    <div class="container">
      <div class="section-head">
        <span class="eyebrow">Before &amp; After</span>
        <h2>Current Site vs. This Preview</h2>
        <p class="section-sub">Private comparison prepared for ${escapeHtml(rawName)}. This page is hidden from Google while you review it.</p>
      </div>
      <div class="compare-grid">
        <article class="compare-card compare-before">
          <div class="compare-header">
            <span class="compare-tag tag-before">Before</span>
            <span class="compare-status">${escapeHtml(formatAuditStatus(audit.status))}</span>
          </div>
          ${
            beforeScreenshot
              ? `<img class="compare-shot" src="${escapeHtml(beforeScreenshot.src)}" alt="${escapeHtml(beforeScreenshot.alt)}" loading="lazy">`
              : ''
          }
          ${
            mobileScore !== null
              ? `<div class="score-block">
            <div class="score-row"><span>Mobile Score</span><strong>${escapeHtml(mobileScore)} / 100</strong></div>
            <div class="score-track" role="img" aria-label="Mobile score ${escapeHtml(mobileScore)} out of 100">
              <div class="score-fill" style="width:${mobileScore}%"></div>
            </div>
          </div>`
              : ''
          }
          <p class="compare-desc">${escapeHtml(audit.issue_description || 'Current site lacks a clear mobile landing page and tap-to-call path.')}</p>
        </article>
        <article class="compare-card compare-after">
          <div class="compare-header">
            <span class="compare-tag tag-after">After</span>
            <span class="compare-status">This Preview</span>
          </div>
          <ul class="compare-list">
${auditImprovements.map((item) => `            <li><span class="compare-check" aria-hidden="true">&#10003;</span><span>${escapeHtml(item)}</span></li>`).join('\n')}
          </ul>
        </article>
      </div>
    </div>
  </section>`
      : '';

  const phoneRowHtml = rawPhone
    ? `<div class="contact-item"><span>Phone</span><strong>${
        telHref ? `<a href="${escapeHtml(telHref)}">${escapeHtml(rawPhone)}</a>` : escapeHtml(rawPhone)
      }</strong></div>`
    : '';
  const emailRowHtml = rawEmail
    ? `<div class="contact-item"><span>Email</span><strong><a href="mailto:${escapeHtml(rawEmail)}">${escapeHtml(rawEmail)}</a></strong></div>`
    : '';

  const stickyCtaHtml = cta.href
    ? `
  <nav class="sticky-cta" aria-label="Quick contact">
    <div class="sticky-inner">
      <div class="sticky-meta">
        <span class="sticky-name">${escapeHtml(rawName)}</span>
        ${rawPhone ? `<span class="sticky-phone">${escapeHtml(rawPhone)}</span>` : ''}
      </div>
      <a class="btn btn-amber" href="${escapeHtml(cta.href)}">${escapeHtml(cta.text)}</a>
    </div>
  </nav>`
    : '';

  const footerHtml =
    mode === 'production'
      ? `&copy; ${new Date().getUTCFullYear()} ${escapeHtml(rawName)}`
      : `Preview prepared by <a href="https://rewritelabs.io">Rewrite Labs</a> for ${escapeHtml(rawName)} &middot; Hidden from search engines`;

  const topbarActionHtml = cta.href
    ? `<a class="nav-cta" href="${escapeHtml(cta.href)}">${escapeHtml(rawPhone || cta.text)}</a>`
    : `<a class="nav-cta" href="#contact">Contact</a>`;

  const jsonLd = buildJsonLd(prospect, canonicalUrl, resolvedPhotos);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${robotsMeta}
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
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <script type="application/ld+json">
${jsonLd}
  </script>
  <style>
    :root {
      --forest: #0d2118;
      --forest-mid: #143326;
      --forest-soft: #1b4332;
      --amber: #d97706;
      --amber-bright: #f59e0b;
      --amber-ink: #1c1917;
      --stone-bg: #f6f4ef;
      --surface: #ffffff;
      --ink: #1c1917;
      --muted: #57534e;
      --line: #e4e0d8;
      --before-bg: #fef2f2;
      --before-ink: #991b1b;
      --before-bar: #dc2626;
      --after-bg: #ecfdf5;
      --after-ink: #166534;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: var(--ink);
      background: var(--stone-bg);
      line-height: 1.55;
      -webkit-font-smoothing: antialiased;
      padding-bottom: ${cta.href ? '5.25rem' : '0'};
    }
    a { color: inherit; }
    a:focus-visible, .btn:focus-visible { outline: 3px solid var(--amber-bright); outline-offset: 2px; }
    .container { max-width: 1080px; margin: 0 auto; padding: 0 1.25rem; }

    /* Header */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 30;
      background: rgba(13, 33, 24, 0.96);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      color: #fff;
    }
    .nav-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      min-height: 68px;
    }
    .brand-link {
      display: flex;
      align-items: center;
      gap: 0.7rem;
      text-decoration: none;
      min-width: 0;
    }
    .monogram {
      width: 38px;
      height: 38px;
      flex: 0 0 38px;
      border-radius: 9px;
      background: var(--amber);
      color: #1c1917;
      font-family: "Barlow Condensed", sans-serif;
      font-weight: 800;
      font-size: 1.15rem;
      letter-spacing: 0.03em;
      display: grid;
      place-items: center;
    }
    .brand-text { display: flex; flex-direction: column; min-width: 0; }
    .brand-name {
      font-weight: 700;
      font-size: 0.98rem;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .brand-loc { font-size: 0.78rem; color: rgba(255, 255, 255, 0.7); }
    .nav-cta {
      flex-shrink: 0;
      text-decoration: none;
      font-weight: 600;
      font-size: 0.88rem;
      color: #fff;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.22);
      padding: 0.5rem 0.9rem;
      border-radius: 8px;
      white-space: nowrap;
    }
    .nav-cta:hover { background: rgba(255, 255, 255, 0.18); }

    /* Hero */
    .hero {
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(circle at 82% 20%, rgba(217, 119, 6, 0.18), transparent 44%),
        radial-gradient(circle at 12% 85%, rgba(27, 67, 50, 0.85), transparent 55%),
        linear-gradient(155deg, var(--forest) 0%, #091811 100%);
      color: #fff;
      padding: 3.25rem 0 3.75rem;
    }
    .hero::before {
      content: "";
      position: absolute;
      inset: 0;
      opacity: 0.08;
      background-image:
        repeating-linear-gradient(125deg, #fff 0, #fff 1px, transparent 1px, transparent 42px);
      pointer-events: none;
    }
    .hero-grid {
      position: relative;
      display: grid;
      gap: 2.25rem;
      align-items: center;
    }
    .hero-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.82rem;
      font-weight: 600;
      color: #fde68a;
      background: rgba(245, 158, 11, 0.14);
      border: 1px solid rgba(245, 158, 11, 0.35);
      padding: 0.4rem 0.8rem;
      border-radius: 999px;
      margin-bottom: 1.15rem;
    }
    .hero h1 {
      font-family: "Barlow Condensed", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: clamp(2.45rem, 6.4vw, 4.1rem);
      font-weight: 800;
      line-height: 0.98;
      letter-spacing: -0.01em;
      text-transform: uppercase;
      margin: 0 0 1rem;
    }
    .hero-lead {
      font-size: 1.05rem;
      color: rgba(255, 255, 255, 0.82);
      max-width: 52ch;
      margin: 0 0 1.25rem;
    }
    .hero-rating {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.92rem;
      color: rgba(255, 255, 255, 0.88);
      margin-bottom: 1.5rem;
    }
    .stars { color: var(--amber-bright); letter-spacing: 0.08em; }
    .hero-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      text-decoration: none;
      font-weight: 700;
      font-size: 0.98rem;
      padding: 0.9rem 1.35rem;
      border-radius: 10px;
      transition: transform 0.12s ease, background-color 0.12s ease;
    }
    .btn:hover { transform: translateY(-1px); }
    .btn-amber { background: var(--amber-bright); color: var(--amber-ink); }
    .btn-amber:hover { background: #fbbf24; }
    .btn-ghost {
      background: transparent;
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.3);
    }
    .btn-ghost:hover { background: rgba(255, 255, 255, 0.08); }

    /* Hero right column */
    .hero-media { margin: 0; border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,0.16); background: #0a1812; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); }
    .hero-media img { width: 100%; height: 340px; object-fit: cover; display: block; }
    .hero-media figcaption { padding: 0.7rem 1rem; font-size: 0.82rem; color: rgba(255,255,255,0.75); }
    .dispatch-card {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 16px;
      padding: 1.5rem;
      backdrop-filter: blur(8px);
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
    }
    .dispatch-kicker {
      font-size: 0.74rem;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--amber-bright);
      margin-bottom: 0.35rem;
    }
    .dispatch-business {
      font-family: "Barlow Condensed", sans-serif;
      font-size: 1.65rem;
      font-weight: 700;
      line-height: 1.1;
      margin-bottom: 1rem;
    }
    .dispatch-list { margin: 0; display: grid; gap: 0.75rem; }
    .dispatch-list > div {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding-bottom: 0.65rem;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      font-size: 0.9rem;
    }
    .dispatch-list > div:last-child { border-bottom: 0; padding-bottom: 0; }
    .dispatch-list dt { color: rgba(255, 255, 255, 0.66); }
    .dispatch-list dd { margin: 0; font-weight: 600; text-align: right; }
    .dispatch-list a { text-decoration: none; color: #fde68a; }
    .dispatch-foot {
      margin-top: 1.1rem;
      padding-top: 0.85rem;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      font-size: 0.82rem;
      color: rgba(255, 255, 255, 0.72);
    }
    .amber-text { color: var(--amber-bright); }

    /* Facts Strip */
    .facts-strip {
      background: var(--surface);
      border-bottom: 1px solid var(--line);
      padding: 1.1rem 0;
    }
    .facts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 1rem;
    }
    .fact { display: flex; flex-direction: column; gap: 0.15rem; }
    .fact-label {
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
      font-weight: 600;
    }
    .fact-value { font-size: 0.96rem; font-weight: 700; color: var(--ink); }

    /* Sections */
    .section { padding: 3.5rem 0; }
    .section-alt { background: var(--surface); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
    .section-head { margin-bottom: 1.75rem; }
    .eyebrow {
      display: inline-block;
      font-size: 0.74rem;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #92400e;
      margin-bottom: 0.35rem;
    }
    .section h2 {
      font-family: "Barlow Condensed", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: clamp(1.85rem, 4vw, 2.55rem);
      font-weight: 800;
      line-height: 1.04;
      text-transform: uppercase;
      margin: 0;
    }
    .section-sub { color: var(--muted); margin: 0.45rem 0 0; max-width: 60ch; }

    /* Services */
    .services-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.9rem;
    }
    .service-card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-left: 4px solid var(--forest-soft);
      border-radius: 12px;
      padding: 1.25rem 1.35rem;
      display: flex;
      align-items: baseline;
      gap: 1rem;
    }
    .service-num {
      font-family: "Barlow Condensed", sans-serif;
      font-size: 1.35rem;
      font-weight: 800;
      color: var(--amber);
      flex-shrink: 0;
    }
    .service-card h3 { margin: 0; font-size: 1.08rem; font-weight: 700; }

    /* Gallery */
    .photo-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
    .work-photo { width: 100%; height: 240px; object-fit: cover; border-radius: 12px; display: block; border: 1px solid var(--line); }

    /* Review */
    .review-band { background: #143326; color: #fff; }
    .review-band .eyebrow { color: #fde68a; }
    .review-wrap { display: flex; gap: 1rem; align-items: flex-start; max-width: 780px; }
    .quote-mark {
      font-family: Georgia, serif;
      font-size: 4.5rem;
      line-height: 0.7;
      color: var(--amber-bright);
      flex-shrink: 0;
      margin-top: 0.35rem;
    }
    .review-band blockquote {
      margin: 0.25rem 0 0.9rem;
      font-size: clamp(1.18rem, 2.5vw, 1.5rem);
      font-weight: 500;
      line-height: 1.4;
      color: #fff;
    }
    .quote-meta { font-size: 0.9rem; color: rgba(255, 255, 255, 0.76); }

    /* Steps */
    .steps-grid { display: grid; gap: 1rem; grid-template-columns: 1fr; }
    .step-card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 1.25rem 1.35rem;
    }
    .step-index {
      display: inline-grid;
      place-items: center;
      width: 30px;
      height: 30px;
      border-radius: 999px;
      background: var(--forest);
      color: #fde68a;
      font-weight: 700;
      font-size: 0.85rem;
      margin-bottom: 0.75rem;
    }
    .step-card h3 { margin: 0 0 0.3rem; font-size: 1rem; }
    .step-card p { margin: 0; color: var(--muted); font-size: 0.92rem; }

    /* Before vs After */
    .compare-grid { display: grid; gap: 1rem; grid-template-columns: 1fr; }
    .compare-card {
      border-radius: 14px;
      padding: 1.4rem;
      border: 1px solid var(--line);
      background: var(--stone-bg);
    }
    .compare-before { border-top: 4px solid var(--before-bar); }
    .compare-after { border-top: 4px solid var(--after-ink); background: #f8fcf9; }
    .compare-header { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 1rem; }
    .compare-tag {
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      padding: 0.28rem 0.65rem;
      border-radius: 999px;
    }
    .tag-before { background: var(--before-bg); color: var(--before-ink); }
    .tag-after { background: var(--after-bg); color: var(--after-ink); }
    .compare-status { font-size: 0.86rem; font-weight: 600; color: var(--muted); }
    .compare-shot { width: 100%; border-radius: 8px; border: 1px solid var(--line); margin-bottom: 1rem; display: block; }
    .score-block { margin-bottom: 0.95rem; }
    .score-row { display: flex; justify-content: space-between; font-size: 0.88rem; margin-bottom: 0.35rem; }
    .score-track { height: 10px; background: #e5e7eb; border-radius: 999px; overflow: hidden; }
    .score-fill { height: 100%; background: var(--before-bar); border-radius: 999px; }
    .compare-desc { margin: 0; color: var(--ink); font-size: 0.95rem; }
    .compare-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.65rem; }
    .compare-list li { display: flex; align-items: flex-start; gap: 0.6rem; font-size: 0.94rem; }
    .compare-check { color: var(--after-ink); font-weight: 800; }

    /* Contact band */
    .contact-band {
      background: var(--forest);
      color: #fff;
      padding: 3.25rem 0;
    }
    .contact-grid {
      display: grid;
      gap: 2rem;
      align-items: center;
    }
    .contact-band .eyebrow { color: #fde68a; }
    .contact-band h2 {
      font-family: "Barlow Condensed", sans-serif;
      font-size: clamp(1.9rem, 4vw, 2.7rem);
      font-weight: 800;
      text-transform: uppercase;
      margin: 0 0 0.75rem;
      line-height: 1.02;
    }
    .contact-details { display: grid; gap: 0.7rem; }
    .contact-item {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding-bottom: 0.65rem;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      font-size: 0.95rem;
    }
    .contact-item span { color: rgba(255, 255, 255, 0.68); }
    .contact-item a { color: #fde68a; text-decoration: none; }
    .contact-item:last-child { border-bottom: 0; padding-bottom: 0; }

    /* Footer */
    footer {
      background: #091811;
      color: rgba(255, 255, 255, 0.65);
      text-align: center;
      font-size: 0.82rem;
      padding: 1.15rem 1.25rem;
    }
    footer a { color: #fde68a; }

    /* Sticky mobile CTA */
    .sticky-cta {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 40;
      background: rgba(13, 33, 24, 0.97);
      backdrop-filter: blur(8px);
      border-top: 1px solid rgba(255, 255, 255, 0.14);
      padding: 0.7rem 1rem calc(0.7rem + env(safe-area-inset-bottom));
    }
    .sticky-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      max-width: 720px;
      margin: 0 auto;
    }
    .sticky-meta { display: flex; flex-direction: column; min-width: 0; color: #fff; }
    .sticky-name { font-weight: 700; font-size: 0.84rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sticky-phone { font-size: 0.76rem; color: rgba(255, 255, 255, 0.72); }
    .sticky-cta .btn { padding: 0.7rem 1rem; font-size: 0.88rem; white-space: nowrap; flex-shrink: 0; }

    @media (min-width: 760px) {
      body { padding-bottom: 0; }
      .sticky-cta { display: none; }
      .hero { padding: 4.5rem 0 4.75rem; }
      .hero-grid { grid-template-columns: 1.25fr 0.75fr; }
      .services-grid { grid-template-columns: repeat(2, 1fr); }
      .steps-grid { grid-template-columns: repeat(3, 1fr); }
      .compare-grid { grid-template-columns: repeat(2, 1fr); }
      .contact-grid { grid-template-columns: 1.1fr 0.9fr; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="container nav-inner">
      <a class="brand-link" href="#top">
        <span class="monogram" aria-hidden="true">${escapeHtml(monogram)}</span>
        <span class="brand-text">
          <span class="brand-name">${escapeHtml(rawName)}</span>
          ${rawLocation ? `<span class="brand-loc">${escapeHtml(rawLocation)}</span>` : ''}
        </span>
      </a>
      ${topbarActionHtml}
    </div>
  </header>

  <main id="top">
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <div class="hero-badge">${escapeHtml(rawBadge)}</div>
          <h1>${escapeHtml(rawNiche)}${rawLocation ? ` in ${escapeHtml(rawLocation)}` : ''}</h1>
          <p class="hero-lead">${escapeHtml(rawName)} serves ${escapeHtml(rawLocation || 'local homeowners')} with direct scheduling and clear estimates.</p>${heroRatingHtml}
          <div class="hero-actions">
            <a class="btn btn-amber" href="${escapeHtml(primaryHref)}">${escapeHtml(ctaLabel)}</a>
            ${services.length > 0 ? `<a class="btn btn-ghost" href="#services">View Services</a>` : ''}
          </div>
        </div>
        ${heroRightHtml}
      </div>
    </section>${factsStripHtml}${servicesHtml}${photosHtml}${reviewCardHtml}

    <section class="section">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow">Simple Process</span>
          <h2>How to Book</h2>
        </div>
        <div class="steps-grid">
          <article class="step-card">
            <span class="step-index">1</span>
            <h3>Reach Out Directly</h3>
            <p>${rawPhone ? `Call ${escapeHtml(rawPhone)} to describe the job and location.` : 'Send a message with your job details and location.'}</p>
          </article>
          <article class="step-card">
            <span class="step-index">2</span>
            <h3>Confirm Scope &amp; Timing</h3>
            <p>Review what is needed on-site and lock in a practical schedule.</p>
          </article>
          <article class="step-card">
            <span class="step-index">3</span>
            <h3>Complete the Job</h3>
            <p>Clear communication from arrival through cleanup.</p>
          </article>
        </div>
      </div>
    </section>${beforeAfterHtml}

    <section class="contact-band" id="contact">
      <div class="container contact-grid">
        <div>
          <span class="eyebrow">Direct Contact</span>
          <h2>Ready to Talk Through a Job?</h2>
          <div class="hero-actions" style="margin-top:1.1rem;">
            <a class="btn btn-amber" href="${escapeHtml(primaryHref)}">${escapeHtml(ctaLabel)}</a>
          </div>
        </div>
        <div class="contact-details">
          ${rawLocation ? `<div class="contact-item"><span>Service Area</span><strong>${escapeHtml(rawLocation)}</strong></div>` : ''}
          <div class="contact-item"><span>Hours</span><strong>${escapeHtml(rawHours || 'Call for current availability')}</strong></div>
          ${phoneRowHtml}
          ${emailRowHtml}
        </div>
      </div>
    </section>
  </main>

  <footer>
    ${footerHtml}
  </footer>${stickyCtaHtml}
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
    const {
      resolved: resolvedPhotos,
      unresolved: unresolvedPhotos,
      beforeScreenshot
    } = await resolvePhotos(prospect, siteDir, previewUrl, assetSearchDirs);

    const html = renderHtml(prospect, { baseUrl, slug, mode, resolvedPhotos, beforeScreenshot });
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
