// Moksh Travel – SEO Pages: shared core (slugs, validation, JSON-LD, SEO quality checks).
// Used by the admin panel (browser) and by scripts/seo/build-seo-pages.mjs (Node).
import { sanitizeHtml, htmlToText, safeUrl } from './seo-sanitize.js';

export const SITE = {
  origin: 'https://www.mokshtravel.com',
  name: 'Moksh Travel',
  phone: '+919727729334',
  phoneDisplay: '+91 97277 29334',
  email: 'mokshtravell@gmail.com',
  logo: 'https://www.mokshtravel.com/logo.jpeg',
  address: { streetAddress: '1600 Bhavsar No Khacho, Opp Swaminarayan Temple', addressLocality: 'Ahmedabad', addressRegion: 'Gujarat', postalCode: '380018', addressCountry: 'IN' }
};

export const STATUSES = ['draft', 'published', 'archived'];
export const PAGE_TYPE = 'city-to-city-taxi';
export const ROBOTS_OPTIONS = [
  'index,follow,max-image-preview:large',
  'index,follow',
  'noindex,follow',
  'noindex,nofollow'
];
export const SECTION_KINDS = {
  overview: { label: 'Route overview', eyebrow: 'Route Overview', icon: 'fa-map-signs' },
  route: { label: 'Route information', eyebrow: 'Route Information', icon: 'fa-road' },
  service: { label: 'Taxi service information', eyebrow: 'Taxi Service', icon: 'fa-taxi' },
  vehicles: { label: 'Available vehicles', eyebrow: 'Vehicles', icon: 'fa-car-side' },
  pricing: { label: 'Pricing information', eyebrow: 'Pricing', icon: 'fa-indian-rupee-sign' },
  general: { label: 'General content', eyebrow: 'Details', icon: 'fa-circle-info' }
};

// Paths that already exist on the website and can never be used as a root-level SEO slug.
export const RESERVED_SLUGS = new Set([
  'index', 'about', 'reviews', 'tripdarshan', 'cancellation-policy', '404', 'routes', 'blog', 'css', 'js', 'admin',
  'mt_admin_panel', 'sitemap', 'robots', 'scripts', 'functions', 'api', 'assets', 'images', 'favicon', 'logo',
  'cname', 'site', 'manifest', 'seo-existing-index'
]);

export function slugify(text) {
  return String(text ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/[|·•–—]+/g, ' ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/g, '');
}
/** Suggested slug from an SEO title: uses the part before a "|" or " - " separator. */
export function slugFromTitle(title) {
  const head = String(title ?? '').split(/\s[|–—-]\s|[|]/)[0];
  return slugify(head);
}
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function validateSlug(slug, extraReserved) {
  if (!slug) return 'URL slug is required.';
  if (slug.length > 100) return 'URL slug must be 100 characters or fewer.';
  if (!SLUG_RE.test(slug)) return 'Use only lowercase letters, numbers and single hyphens (no spaces, slashes or dots).';
  if (RESERVED_SLUGS.has(slug) || (extraReserved && extraReserved.has(slug))) return 'This slug is reserved because a page or folder with this name already exists on the website.';
  return '';
}

export function pagePath(doc) {
  if (doc.source === 'legacy-import') return doc.legacyPath || `/routes/${doc.slug}`;
  return `/${doc.slug}`;
}
export function publicUrl(doc) { return SITE.origin + pagePath(doc); }
export function canonicalFor(doc) { return (doc.canonicalUrl && doc.canonicalUrl.trim()) || publicUrl(doc); }

export function suggestTitle(from, to) {
  return from && to ? `${from} to ${to} Taxi Service | One Way & Round Trip Cab` : '';
}
export function suggestSlug(from, to) { return from && to ? slugify(`${from} to ${to} taxi service`) : ''; }

const txt = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const list = (v) => Array.isArray(v) ? v : [];

/** Turn raw form data into the exact object stored in Firestore (without timestamps / id). */
export function normalizeDoc(f) {
  const kw = Array.isArray(f.secondaryKeywords) ? f.secondaryKeywords : String(f.secondaryKeywords || '').split(',');
  const sections = list(f.content?.sections).map(s => ({
    kind: SECTION_KINDS[s.kind] ? s.kind : 'general',
    heading: txt(s.heading, 160),
    html: sanitizeHtml(s.html || '')
  })).filter(s => htmlToText(s.html) || /<img\b/i.test(s.html));
  return {
    pageType: PAGE_TYPE,
    fromCity: txt(f.fromCity, 80), toCity: txt(f.toCity, 80),
    title: txt(f.title, 200), slug: txt(f.slug, 100).toLowerCase(),
    status: STATUSES.includes(f.status) ? f.status : 'draft',
    metaTitle: txt(f.metaTitle, 200), metaDescription: txt(f.metaDescription, 500),
    focusKeyword: txt(f.focusKeyword, 120),
    secondaryKeywords: kw.map(k => txt(k, 80)).filter(Boolean).slice(0, 30),
    canonicalUrl: txt(f.canonicalUrl, 500),
    robots: ROBOTS_OPTIONS.includes(f.robots) ? f.robots : ROBOTS_OPTIONS[0],
    og: { title: txt(f.og?.title, 200), description: txt(f.og?.description, 500), image: txt(f.og?.image, 500) },
    twitter: { title: txt(f.twitter?.title, 200), description: txt(f.twitter?.description, 500), image: txt(f.twitter?.image, 500) },
    h1: txt(f.h1, 200),
    content: {
      intro: txt(f.content?.intro, 1500),
      routeInfo: {
        distance: txt(f.content?.routeInfo?.distance, 60), duration: txt(f.content?.routeInfo?.duration, 60),
        serviceType: txt(f.content?.routeInfo?.serviceType, 80), tripType: txt(f.content?.routeInfo?.tripType, 80),
        fare: txt(f.content?.routeInfo?.fare, 120)
      },
      sections,
      internalLinks: list(f.content?.internalLinks).map(l => ({ label: txt(l.label, 120), url: txt(l.url, 300) })).filter(l => l.label && l.url).slice(0, 30),
      cta: { heading: txt(f.content?.cta?.heading, 160), text: txt(f.content?.cta?.text, 400) }
    },
    faqs: list(f.faqs).map(q => ({ q: txt(q.q, 300), a: sanitizeHtml(q.a || '') })).filter(q => q.q || htmlToText(q.a)).slice(0, 40),
    images: list(f.images).map(i => ({ url: txt(i.url, 600), alt: txt(i.alt, 200), caption: txt(i.caption, 200) })).filter(i => i.url).slice(0, 20),
    schemaData: {
      localBusiness: f.schemaData?.localBusiness !== false,
      service: f.schemaData?.service !== false,
      breadcrumb: f.schemaData?.breadcrumb !== false,
      faq: f.schemaData?.faq !== false
    }
  };
}

/** Hard validation: returns { errors: {field: message}, warnings: [] }. Errors block saving. */
export function validateDoc(d, { extraReserved } = {}) {
  const errors = {};
  if (!d.fromCity) errors.fromCity = 'From City is required.';
  if (!d.toCity) errors.toCity = 'To City is required.';
  if (d.fromCity && d.toCity && d.fromCity.toLowerCase() === d.toCity.toLowerCase()) errors.toCity = 'From and To cities must be different.';
  if (!d.title) errors.title = 'SEO Page Title is required.';
  const se = validateSlug(d.slug, extraReserved);
  if (se) errors.slug = se;
  if (!STATUSES.includes(d.status)) errors.status = 'Invalid status.';
  if (d.canonicalUrl) {
    try { const u = new URL(d.canonicalUrl); if (u.protocol !== 'https:') errors.canonicalUrl = 'Canonical URL must start with https://'; } catch (e) { errors.canonicalUrl = 'Canonical URL is not a valid URL.'; }
  }
  for (const k of ['og', 'twitter']) {
    const img = d[k].image;
    if (img && !safeUrl(img, { allowMailTel: false })) errors[k + 'Image'] = 'Image URL is not valid.';
  }
  d.images.forEach((im, i) => { if (!safeUrl(im.url, { allowMailTel: false })) errors['image' + i] = `Image ${i + 1}: URL is not valid.`; });
  d.content.internalLinks.forEach((l, i) => { if (!safeUrl(l.url, { allowMailTel: false })) errors['link' + i] = `Internal link ${i + 1}: URL is not valid.`; });
  d.faqs.forEach((q, i) => { if (!q.q || !htmlToText(q.a)) errors['faq' + i] = `FAQ ${i + 1} needs both a question and an answer.`; });
  if (d.status === 'published') {
    if (!d.metaDescription) errors.metaDescription = 'Meta description is required before publishing.';
    if (!d.h1 && !d.title) errors.h1 = 'Main H1 heading is required before publishing.';
    const words = htmlToText(d.content.sections.map(s => s.html).join(' ') + ' ' + d.content.intro).split(' ').filter(Boolean).length;
    if (words < 80) errors.content = 'Add more genuine page content before publishing (at least ~80 words). Thin pages are not published.';
  }
  if (JSON.stringify(d).length > 700000) errors.content = 'This page is too large to store. Reduce content size.';
  return { errors };
}

// ───────────────────────── JSON-LD ─────────────────────────
export function buildJsonLd(d) {
  const url = publicUrl(d);
  const route = `${d.fromCity} to ${d.toCity}`;
  const out = [];
  const sd = d.schemaData || {};
  const business = {
    '@type': ['LocalBusiness', 'TaxiService'], '@id': SITE.origin + '/#business', name: SITE.name, url: SITE.origin + '/',
    image: SITE.logo, logo: SITE.logo, telephone: SITE.phone, email: SITE.email,
    address: { '@type': 'PostalAddress', ...SITE.address }
  };
  if (sd.localBusiness !== false) out.push({ '@context': 'https://schema.org', ...business, areaServed: [d.fromCity, d.toCity].map(n => ({ '@type': 'City', name: n })) });
  if (sd.service !== false) {
    out.push({
      '@context': 'https://schema.org', '@type': 'Service', name: `${route} taxi service`, serviceType: 'Intercity taxi service',
      description: d.metaDescription || undefined,
      provider: { '@type': 'LocalBusiness', '@id': SITE.origin + '/#business', name: SITE.name, url: SITE.origin + '/', telephone: SITE.phone },
      areaServed: [d.fromCity, d.toCity].map(n => ({ '@type': 'City', name: n })), url
    });
  }
  if (sd.breadcrumb !== false) {
    out.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.origin + '/' },
        { '@type': 'ListItem', position: 2, name: 'Routes', item: SITE.origin + '/routes/' },
        { '@type': 'ListItem', position: 3, name: route, item: url }
      ]
    });
  }
  const faqs = (d.faqs || []).filter(q => q.q && htmlToText(q.a));
  if (sd.faq !== false && faqs.length) {
    out.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(q => ({ '@type': 'Question', name: q.q, acceptedAnswer: { '@type': 'Answer', text: sanitizeHtml(q.a) } })) });
  }
  return JSON.parse(JSON.stringify(out)); // strips undefined
}

// ───────────────────────── Quality checks ─────────────────────────
// ctx: { others: [docs without this one], legacyPairs: [{from,to,url}] }
const has = (hay, needle) => needle && String(hay || '').toLowerCase().includes(String(needle).toLowerCase());
export function qualityChecks(d, ctx = {}) {
  const r = [];
  const add = (level, msg) => r.push({ level, msg });
  const mt = d.metaTitle || d.title, md = d.metaDescription;
  if (!mt) add('warn', 'Meta title is empty.');
  else if (mt.length < 30) add('warn', `Meta title is short (${mt.length} chars). Around 30–60 characters usually displays well.`);
  else if (mt.length > 60) add('warn', `Meta title is ${mt.length} characters and may be truncated in search results (about 60 is a common guide).`);
  else add('ok', `Meta title length looks good (${mt.length}).`);
  if (!md) add('warn', 'Meta description is empty.');
  else if (md.length < 70) add('warn', `Meta description is short (${md.length} chars). About 70–160 is a common guide.`);
  else if (md.length > 160) add('warn', `Meta description is ${md.length} characters and may be truncated (about 160 is a common guide).`);
  else add('ok', `Meta description length looks good (${md.length}).`);

  const fk = d.focusKeyword;
  const bodyText = htmlToText((d.content?.sections || []).map(s => s.html).join(' '));
  if (!fk) add('info', 'No focus keyword set; keyword checks are skipped.');
  else {
    add(has(mt, fk) ? 'ok' : 'warn', has(mt, fk) ? 'Focus keyword appears in the meta title.' : 'Focus keyword is not in the meta title.');
    add(has(md, fk) ? 'ok' : 'warn', has(md, fk) ? 'Focus keyword appears in the meta description.' : 'Focus keyword is not in the meta description.');
    add(has(d.h1 || d.title, fk) ? 'ok' : 'warn', has(d.h1 || d.title, fk) ? 'Focus keyword appears in the H1.' : 'Focus keyword is not in the H1.');
    add(has(d.slug, fk.toLowerCase().replace(/\s+/g, '-')) ? 'ok' : 'info', has(d.slug, fk.toLowerCase().replace(/\s+/g, '-')) ? 'Focus keyword appears in the slug.' : 'Focus keyword is not in the slug (optional).');
    add(has((d.content?.intro || '') + ' ' + bodyText, fk) ? 'ok' : 'warn', has((d.content?.intro || '') + ' ' + bodyText, fk) ? 'Focus keyword appears in the page content.' : 'Focus keyword is not used in the page content.');
  }
  if (!d.h1) add('info', 'No custom H1: the SEO Page Title will be used as the H1.');
  const sections = d.content?.sections || [];
  if (!sections.length) add('warn', 'No content sections yet. Add H2 sections for route, service, vehicles and pricing.');
  else if (sections.some(s => !s.heading)) add('warn', 'Some content sections have no H2 heading.');
  else add('ok', `Heading structure: 1 H1 and ${sections.length} H2 section heading(s).`);
  const inlineImgs = sections.flatMap(s => [...(s.html || '').matchAll(/<img\b[^>]*>/gi)].map(m => m[0]));
  const missingAlt = d.images.filter(i => !i.alt).length + inlineImgs.filter(t => !/\balt="[^"]+"/i.test(t)).length;
  if (missingAlt) add('warn', `${missingAlt} image(s) are missing alt text.`);
  else if (d.images.length || inlineImgs.length) add('ok', 'All images have alt text.');
  const slugUrl = publicUrl(d);
  if (!d.canonicalUrl) add('info', `No canonical URL set; the page will use ${slugUrl}.`);
  else if (d.canonicalUrl !== slugUrl) add('warn', 'Canonical URL differs from the page URL. The page will be excluded from the sitemap.');
  else add('ok', 'Canonical URL matches the page URL.');
  if (/noindex/i.test(d.robots)) add('warn', 'Robots is set to noindex: search engines are asked not to index this page.');
  const linkCount = (d.content?.internalLinks || []).length + sections.reduce((n, s) => n + [...(s.html || '').matchAll(/<a\b[^>]*href="(\/(?!\/)|https:\/\/www\.mokshtravel\.com)/gi)].length, 0);
  add(linkCount ? 'ok' : 'warn', linkCount ? `${linkCount} internal link(s) found.` : 'No internal links. Add links to related routes, the blog or the booking page.');
  const words = (htmlToText((d.content?.intro || '') + ' ' + sections.map(s => s.html).join(' '))).split(' ').filter(Boolean).length;
  add(words >= 300 ? 'ok' : 'warn', words >= 300 ? `Content length: about ${words} words.` : `Content is about ${words} words. Pages with useful, route-specific detail (300+ words) tend to serve visitors better.`);
  add((d.faqs || []).length >= 3 ? 'ok' : 'info', `${(d.faqs || []).length} FAQ(s). A few real, route-specific questions are recommended.`);
  if (ctx.others) {
    const dupT = ctx.others.find(o => o.metaTitle && mt && o.metaTitle.trim().toLowerCase() === mt.trim().toLowerCase());
    if (dupT) add('warn', `Duplicate meta title also used by page #${dupT.id} (${dupT.slug}).`);
    const dupD = ctx.others.find(o => o.metaDescription && md && o.metaDescription.trim().toLowerCase() === md.trim().toLowerCase());
    if (dupD) add('warn', `Duplicate meta description also used by page #${dupD.id} (${dupD.slug}).`);
    const dupR = ctx.others.find(o => o.fromCity?.toLowerCase() === d.fromCity?.toLowerCase() && o.toCity?.toLowerCase() === d.toCity?.toLowerCase());
    if (dupR) add('warn', `Another SEO page already exists for ${d.fromCity} → ${d.toCity} (#${dupR.id}, ${dupR.slug}). Two pages for the same route can compete with each other.`);
  }
  const leg = (ctx.legacyPairs || []).find(p => p.from.toLowerCase() === (d.fromCity || '').toLowerCase() && p.to.toLowerCase() === (d.toCity || '').toLowerCase());
  if (leg) add('warn', `An existing page already covers this route: ${leg.url}. A second page for the same route may be treated as duplicate content.`);
  if (d.fromCity && d.toCity && d.slug && !(d.slug.includes(slugify(d.fromCity)) && d.slug.includes(slugify(d.toCity)))) add('info', 'The slug does not contain both city names.');
  return r;
}
