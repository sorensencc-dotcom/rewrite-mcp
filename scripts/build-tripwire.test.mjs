import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MOCK_PROSPECTS,
  buildSites,
  normalizeSlug,
  normalizeTelHref,
  parseArgs,
  safeJsonLd
} from './build-tripwire.mjs';
import {
  draftOutreachBatch,
  parseArgs as parseOutreachArgs
} from './draft-tripwire-outreach.mjs';

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'tripwire-test-'));

try {
  // 1. CLI arg validation rejects typos and supports --flag=value.
  assert.throws(() => parseArgs(['node', 'script', '--outdir', './x']), /Unknown option/);
  assert.equal(
    parseArgs(['node', 'script', '--mode=production', '--out=./custom']).mode,
    'production'
  );

  // 2. Phone and slug normalization.
  assert.equal(normalizeTelHref('+1 (704) 555-0192'), 'tel:+17045550192');
  assert.equal(normalizeTelHref('704+555-0192'), 'tel:7045550192');
  assert.equal(normalizeTelHref(''), null);
  assert.equal(normalizeSlug("Joe's Tree.Co / NC"), 'joe-s-tree-co-nc');
  assert.throws(() => normalizeSlug('..'), /Invalid prospect_id/);

  // 3. JSON-LD escapes </script> breakout sequences.
  const jsonLd = safeJsonLd({ name: 'Acme </script><script>alert(1)</script>' });
  assert.ok(!jsonLd.includes('</script>'), 'JSON-LD must not contain raw </script>');
  assert.deepEqual(JSON.parse(jsonLd), { name: 'Acme </script><script>alert(1)</script>' });

  // 4. Preview build: no double-escaping, noindex, Disallow: /, no sitemap, real email rendered,
  //    unresolved photo flagged instead of broken <img>, audit + gap split preserved.
  const previewOut = path.join(tmpRoot, 'preview');
  const { buildReport } = await buildSites(MOCK_PROSPECTS, {
    out: previewOut,
    baseUrl: 'https://preview.rewritelabs.io/',
    mode: 'preview'
  });

  assert.equal(buildReport.length, 2);
  assert.equal(buildReport[0].ready_for_outreach, true);
  assert.deepEqual(buildReport[0].blocking_gaps, []);
  assert.ok(buildReport[0].optional_gaps.includes('missing_verified_photos'));
  assert.equal(buildReport[0].current_site_audit?.status, 'parked_domain');
  assert.ok(buildReport[1].optional_gaps.includes('unresolved_photo:stump-grinder-action.jpg'));

  const divineHtml = await fs.readFile(
    path.join(previewOut, 'divine-axe-charlotte', 'index.html'),
    'utf8'
  );
  assert.ok(divineHtml.includes('<meta name="robots" content="noindex, nofollow">'));
  assert.ok(divineHtml.includes('tree removal &amp; arborist care'));
  assert.ok(!divineHtml.includes('&amp;amp;'), 'meta description must not double-escape entities');
  assert.ok(divineHtml.includes('mailto:estimates@divineaxe-example.com'));
  assert.ok(!divineHtml.includes('rewritelabs.io SSG'));
  assert.ok(divineHtml.includes('Current Site vs. This Preview'));
  assert.ok(divineHtml.includes('Parked Domain'));
  assert.ok(divineHtml.includes('0 / 100'));

  const morganHtml = await fs.readFile(
    path.join(previewOut, 'morgan-stump-removal', 'index.html'),
    'utf8'
  );
  assert.ok(!morganHtml.includes('stump-grinder-action.jpg'), 'unresolved photo must not render');
  assert.ok(!morganHtml.includes('&amp;amp;'));

  const previewRobots = await fs.readFile(path.join(previewOut, 'robots.txt'), 'utf8');
  assert.equal(previewRobots, 'User-agent: *\nDisallow: /\n');
  await assert.rejects(fs.stat(path.join(previewOut, 'sitemap.xml')));

  // 5. Production build with missing reviews + local photo asset + non-alphanumeric prospect_id.
  const assetsDir = path.join(tmpRoot, 'assets');
  await fs.mkdir(assetsDir, { recursive: true });
  await fs.writeFile(path.join(assetsDir, 'hero.jpg'), 'fake-jpg-bytes', 'utf8');

  const prodOut = path.join(tmpRoot, 'prod');
  const prodResult = await buildSites(
    [
      {
        prospect_id: "Oak & Pine's Yard",
        business_name: 'Oak & Pine Yard Care',
        niche: 'Lawn Care',
        location: 'Raleigh, NC',
        phone: '',
        email: 'hello@oakpine.example',
        hours: '',
        google_reviews: { count: 0, rating: 0, top_quote: '' },
        services_offered: ['Mowing'],
        primary_cta: { text: 'Email Us', action_type: 'mailto' },
        verified_photos: ['hero.jpg']
      }
    ],
    {
      out: prodOut,
      baseUrl: 'https://clients.rewritelabs.io',
      mode: 'production',
      assetsDir
    }
  );

  const slug = 'oak-pine-s-yard';
  assert.equal(prodResult.buildReport[0].prospect_id, slug);
  assert.equal(prodResult.buildReport[0].ready_for_outreach, true);

  const oakHtml = await fs.readFile(path.join(prodOut, slug, 'index.html'), 'utf8');
  assert.ok(!oakHtml.includes('noindex'));
  assert.ok(oakHtml.includes(`href="https://clients.rewritelabs.io/${slug}/"`));
  assert.ok(oakHtml.includes('property="og:image" content="https://clients.rewritelabs.io/oak-pine-s-yard/assets/hero.jpg"'));
  assert.ok(oakHtml.includes('src="./assets/hero.jpg"'));
  assert.ok(!oakHtml.includes('AggregateRating'), 'must not emit AggregateRating with 0 reviews');
  assert.ok(!oakHtml.includes('What Local Customers Say'), 'must not fabricate review quotes');
  assert.ok(!oakHtml.includes('href="#contact"'), 'must not emit dead #contact loop when mailto works');

  const prodRobots = await fs.readFile(path.join(prodOut, 'robots.txt'), 'utf8');
  assert.ok(prodRobots.includes('Sitemap: https://clients.rewritelabs.io/sitemap.xml'));
  const sitemapXml = await fs.readFile(path.join(prodOut, 'sitemap.xml'), 'utf8');
  assert.ok(sitemapXml.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'));
  assert.ok(sitemapXml.includes(`<loc>https://clients.rewritelabs.io/${slug}/</loc>`));

  // 6. Duplicate normalized slugs fail fast.
  await assert.rejects(
    buildSites(
      [
        { prospect_id: 'Acme Tree', business_name: 'A' },
        { prospect_id: 'acme-tree', business_name: 'B' }
      ],
      { out: path.join(tmpRoot, 'dup') }
    ),
    /Duplicate normalized slug/
  );

  // 7. End-to-end outreach drafting from build-report.json.
  assert.throws(() => parseOutreachArgs(['node', 'script', '--bogus']), /Unknown option/);
  const reportFromDisk = JSON.parse(
    await fs.readFile(path.join(previewOut, 'build-report.json'), 'utf8')
  );
  reportFromDisk.push({
    prospect_id: 'blocked-co',
    business_name: 'Blocked Tree Co',
    preview_url: 'https://preview.rewritelabs.io/blocked-co/',
    ready_for_outreach: false,
    blocking_gaps: ['missing_phone', 'missing_services'],
    optional_gaps: [],
    contact: { phone: null, email: 'x@example.com' },
    current_site_audit: null
  });

  const batch = await draftOutreachBatch(reportFromDisk, {
    outDir: previewOut,
    sender: 'Soren, Rewrite Labs'
  });

  assert.equal(batch.drafts.length, 2);
  assert.equal(batch.skipped.length, 1);
  assert.equal(batch.skipped[0].prospect_id, 'blocked-co');
  assert.match(batch.skipped[0].reason, /blocking_gaps:missing_phone/);

  const divineDraft = batch.drafts.find((d) => d.prospect_id === 'divine-axe-charlotte');
  assert.equal(divineDraft.primary_channel, 'email');
  assert.equal(divineDraft.email.to, 'estimates@divineaxe-example.com');
  assert.ok(divineDraft.email.body.includes('https://preview.rewritelabs.io/divine-axe-charlotte/'));
  assert.ok(divineDraft.email.body.includes('parked'));
  assert.ok(divineDraft.email.body.includes('127 Google reviews (4.5/5)'));
  assert.ok(divineDraft.sms.chars <= 320);

  const morganDraft = batch.drafts.find((d) => d.prospect_id === 'morgan-stump-removal');
  assert.equal(morganDraft.primary_channel, 'sms');
  assert.equal(morganDraft.email, null);
  assert.equal(morganDraft.sms.to, '(704) 555-0148');
  assert.ok(morganDraft.sms.body.includes('https://preview.rewritelabs.io/morgan-stump-removal/'));
  assert.ok(morganDraft.operator_notes[0].includes('2-3 real job-site photos'));

  const reviewMd = await fs.readFile(path.join(previewOut, 'outreach-drafts.md'), 'utf8');
  assert.ok(reviewMd.includes('# Tripwire outreach drafts'));
  assert.ok(reviewMd.includes('blocked-co'));

  console.log('OK: build-tripwire + outreach drafter self-check passed (7/7).');
} finally {
  await fs.rm(tmpRoot, { recursive: true, force: true });
}
