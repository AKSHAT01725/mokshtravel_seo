#!/usr/bin/env node
// Moksh Travel – SEO Pages generator.
//
// Reads PUBLISHED documents of the Firestore collection `seoPages` (public read is allowed by the
// Firestore rules only for status == "published") and turns them into real static HTML pages
// (<slug>.html in the site root => https://www.mokshtravel.com/<slug>) on GitHub Pages.
// It also:
//   * maintains a clearly-marked block inside sitemap.xml (existing entries are never touched),
//   * writes small "page moved" stubs for old slugs after a slug change,
//   * removes generated pages that were unpublished / archived / deleted in the admin panel.
// It NEVER overwrites or deletes a file it did not create itself (tracked in scripts/seo/manifest.json).
//
// Usage:  node scripts/seo/build-seo-pages.mjs [--input docs.json] [--dry-run] [--force]
// Needs Node 18+ (global fetch). No npm dependencies. No secrets.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.SEO_SITE_ROOT || path.join(HERE, '..', '..'));
const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'moksh-tours-and-travel-e29ab';
const COLLECTION = 'seoPages';
const MANIFEST = path.join(HERE, 'manifest.json');
const SITEMAP = path.join(ROOT, 'sitemap.xml');
const BLOCK_START = '<!-- SEO-PAGES:START (managed automatically by scripts/seo/build-seo-pages.mjs – do not edit between these markers) -->';
const BLOCK_END = '<!-- SEO-PAGES:END -->';
const MAX_AUTO_REMOVALS = 25;

const core = await import(pathToFileURL(path.join(ROOT, 'js/seo-core.js')));
const { renderSeoPage, renderRedirectStub } = await import(pathToFileURL(path.join(ROOT, 'js/seo-render.js')));
const { SITE, normalizeDoc, validateDoc, validateSlug, publicUrl, canonicalFor } = core;

let legacySkipped = 0;
const report = { generated: [], unchanged: 0, redirects: [], removed: [], skipped: [], errors: [], sitemapEntries: 0 };
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');

// ── Firestore REST (public, unauthenticated; rules only expose published documents) ──
function decode(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('referenceValue' in v) return v.referenceValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  return null;
}
async function fetchPublished() {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`;
  const docs = [];
  let last = null;
  for (;;) {
    const q = {
      from: [{ collectionId: COLLECTION }],
      where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'published' } } },
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: 300
    };
    if (last) q.startAt = { values: [{ referenceValue: last }], before: false };
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
    if (!res.ok) throw new Error(`Firestore query failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const rows = (await res.json()).filter(r => r.document);
    for (const r of rows) {
      const f = Object.fromEntries(Object.entries(r.document.fields || {}).map(([k, v]) => [k, decode(v)]));
      f._docId = r.document.name.split('/').pop();
      docs.push(f);
    }
    if (rows.length < 300) break;
    last = rows[rows.length - 1].document.name;
  }
  return docs;
}

// ── helpers ──
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return d; } };
const manifest = readJson(MANIFEST, { version: 1, files: [] });
const owned = new Map(manifest.files.map(f => [f.file, f]));
const dryRun = flag('dry-run');
const exists = (p) => fs.existsSync(p);
const isForeign = (file) => (exists(path.join(ROOT, file)) && !owned.has(file));
const slugTaken = (slug) => isForeign(slug + '.html') || (exists(path.join(ROOT, slug)) && fs.statSync(path.join(ROOT, slug)).isDirectory());
const dateOnly = (ts) => { const d = ts ? new Date(ts) : new Date(); return isNaN(d) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10); };

// ── main ──
let raw;
if (opt('input')) raw = readJson(path.resolve(opt('input')), []);
else raw = await fetchPublished();
console.log(`Fetched ${raw.length} published SEO page record(s).`);

const wanted = new Map(); // file -> { type, html, slug, id, doc }
const slugsSeen = new Set();
for (const rec of raw.sort((a, b) => String(a.slug).localeCompare(String(b.slug)))) {
  const tag = `#${rec.id ?? rec._docId} ${rec.slug}`;
  try {
    if (rec.source === 'legacy-import') { legacySkipped++; continue; }
    const d = { ...normalizeDoc(rec), id: rec.id ?? rec._docId, previousSlugs: Array.isArray(rec.previousSlugs) ? rec.previousSlugs : [], updatedAt: rec.updatedAt, source: 'managed' };
    d.status = 'published';
    const { errors } = validateDoc(d);
    if (Object.keys(errors).length) { report.skipped.push(`${tag}: invalid – ${Object.values(errors).join(' ')}`); continue; }
    if (slugsSeen.has(d.slug)) { report.skipped.push(`${tag}: duplicate slug in database`); continue; }
    const file = `${d.slug}.html`;
    if (slugTaken(d.slug)) { report.skipped.push(`${tag}: "${file}" already exists on the website and was not created by this tool – NOT overwritten`); continue; }
    slugsSeen.add(d.slug);
    wanted.set(file, { type: 'page', slug: d.slug, id: d.id, html: renderSeoPage(d), doc: d });
  } catch (e) { report.errors.push(`${tag}: ${e.message}`); }
}
// redirect stubs for previous slugs
for (const { doc } of [...wanted.values()]) {
  for (const old of doc.previousSlugs) {
    const file = `${old}.html`;
    if (!old || validateSlug(old) || wanted.has(file) || slugsSeen.has(old) || isForeign(file)) continue;
    wanted.set(file, { type: 'redirect', slug: old, id: doc.id, html: renderRedirectStub(publicUrl(doc)).replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- moksh-seo-redirect -->'), doc });
  }
}

// removals (only files we created ourselves)
const toRemove = manifest.files.filter(f => !wanted.has(f.file));
if (toRemove.length > MAX_AUTO_REMOVALS && !flag('force')) {
  console.error(`Refusing to remove ${toRemove.length} generated pages in one run (limit ${MAX_AUTO_REMOVALS}). Re-run with --force if this is intended.`);
  process.exit(2);
}
if (report.errors.length && !raw.length && manifest.files.length) { console.error('Errors and no records – aborting without changes.'); process.exit(1); }

const newManifest = [];
for (const [file, w] of wanted) {
  const full = path.join(ROOT, file);
  const h = sha(w.html);
  const prev = owned.get(file);
  const onDisk = exists(full) ? fs.readFileSync(full, 'utf8') : null;
  if (onDisk === w.html) report.unchanged++;
  else {
    if (!dryRun) fs.writeFileSync(full, w.html);
    (w.type === 'page' ? report.generated : report.redirects).push(file + (prev ? ' (updated)' : ' (new)'));
  }
  newManifest.push({ file, type: w.type, slug: w.slug, id: w.id, sha1: h });
}
for (const f of toRemove) {
  const full = path.join(ROOT, f.file);
  const body = exists(full) ? fs.readFileSync(full, 'utf8') : null;
  if (body && (body.includes('moksh-seo-page') || body.includes('moksh-seo-redirect'))) { if (!dryRun) fs.unlinkSync(full); report.removed.push(f.file); }
  else if (body) report.skipped.push(`${f.file}: no longer published but was modified outside this tool – left in place and dropped from the manifest`);
}
newManifest.sort((a, b) => a.file.localeCompare(b.file));
if (!dryRun) fs.writeFileSync(MANIFEST, JSON.stringify({ version: 1, files: newManifest }, null, 2) + '\n');

// ── sitemap ──
if (exists(SITEMAP)) {
  let xml = fs.readFileSync(SITEMAP, 'utf8');
  const eol = xml.includes('\r\n') ? '\r\n' : '\n';
  const s = xml.indexOf(BLOCK_START), e = xml.indexOf(BLOCK_END);
  const outside = s >= 0 && e > s ? xml.slice(0, s) + xml.slice(e + BLOCK_END.length) : xml;
  const existingLocs = new Set([...outside.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1]));
  const entries = [];
  for (const [, w] of wanted) {
    if (w.type !== 'page') continue;
    const d = w.doc, url = publicUrl(d);
    if (/noindex/i.test(d.robots)) continue;
    if (canonicalFor(d) !== url) continue;           // canonical points elsewhere – do not list
    if (existingLocs.has(url)) { report.skipped.push(`sitemap: ${url} already listed outside the managed block`); continue; }
    entries.push(`  <url>${eol}    <loc>${url}</loc>${eol}    <lastmod>${dateOnly(d.updatedAt)}</lastmod>${eol}    <priority>0.7</priority>${eol}  </url>`);
  }
  report.sitemapEntries = entries.length;
  const block = `  ${BLOCK_START}${eol}${entries.join(eol)}${entries.length ? eol : ''}  ${BLOCK_END}`;
  let next;
  if (s >= 0 && e > s) {
    const lineStart = xml.lastIndexOf('\n', s) + 1;
    next = xml.slice(0, lineStart) + block + xml.slice(e + BLOCK_END.length);
  } else {
    const close = xml.lastIndexOf('</urlset>');
    next = xml.slice(0, close).replace(/\s*$/, eol) + block + eol + xml.slice(close);
  }
  if (next !== xml && !dryRun) fs.writeFileSync(SITEMAP, next);
} else report.errors.push('sitemap.xml not found – sitemap not updated');

// ── report ──
const lines = [
  `Imported legacy records (served from their existing files, never regenerated): ${legacySkipped}`,
  `Generated: ${report.generated.length}  Unchanged: ${report.unchanged}  Redirect stubs: ${report.redirects.length}  Removed: ${report.removed.length}  Skipped: ${report.skipped.length}  Errors: ${report.errors.length}  Sitemap entries: ${report.sitemapEntries}${dryRun ? '  (DRY RUN – nothing written)' : ''}`,
  ...report.generated.map(x => '  + ' + x), ...report.redirects.map(x => '  → ' + x), ...report.removed.map(x => '  - ' + x),
  ...report.skipped.map(x => '  ! ' + x), ...report.errors.map(x => '  ✗ ' + x)
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### SEO pages build\n```\n' + lines.join('\n') + '\n```\n');
process.exit(report.errors.length ? 1 : 0);
