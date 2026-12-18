#!/usr/bin/env node
// Builds seo-existing-index.json: (1) every path already used on the website (reserved slugs) and
// (2) the existing /routes/*.html pages with their city pair + metadata, so the admin panel can
// preview and import them (Import Existing Pages). Read-only: it never modifies a page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.SEO_SITE_ROOT || path.join(HERE, '..', '..'));
const manifest = (() => { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'manifest.json'), 'utf8')); } catch (e) { return { files: [] }; } })();
const generated = new Set(manifest.files.map(f => f.file));
const un = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&rarr;/g, '→').trim();
const pick = (html, re) => { const m = html.match(re); return m ? un(m[1]) : ''; };

const reserved = new Set();
for (const n of fs.readdirSync(ROOT, { withFileTypes: true })) {
  if (n.name.startsWith('.') || n.name === 'node_modules') continue;
  if (n.isDirectory()) reserved.add(n.name.toLowerCase());
  else if (!generated.has(n.name)) reserved.add(n.name.replace(/\.[^.]+$/, '').toLowerCase());
}

const routes = [];
const dir = path.join(ROOT, 'routes');
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
  if (!f.endsWith('.html') || f === 'index.html') continue;
  const html = fs.readFileSync(path.join(dir, f), 'utf8');
  const slug = f.replace(/\.html$/, '');
  let from = pick(html, /<body[^>]*\sdata-pick="([^"]*)"/), to = pick(html, /<body[^>]*\sdata-drop="([^"]*)"/);
  routes.push({
    slug, file: `routes/${f}`, path: `/routes/${slug}`, fromCity: from, toCity: to,
    title: pick(html, /<title>([\s\S]*?)<\/title>/), metaDescription: pick(html, /<meta\s+name="description"\s+content="([^"]*)"/),
    canonicalUrl: pick(html, /<link\s+rel="canonical"\s+href="([^"]*)"/), robots: pick(html, /<meta\s+name="robots"\s+content="([^"]*)"/),
    h1: un(pick(html, /<h1[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, '')),
    ogImage: pick(html, /<meta\s+property="og:image"\s+content="([^"]*)"/)
  });
}
const out = { version: 1, reserved: [...reserved].sort(), routes };
fs.writeFileSync(path.join(ROOT, 'seo-existing-index.json'), JSON.stringify(out) + '\n');
console.log(`seo-existing-index.json: ${out.reserved.length} reserved names, ${routes.length} existing route pages (${routes.filter(r => !r.fromCity || !r.toCity).length} without a city pair).`);
