// Moksh Travel – SEO Pages: renders a stored SEO page into a complete, crawlable HTML document.
// Shared by the build script (production pages) and the admin panel ("Preview Page") so that
// what you preview is exactly what is published.
import { escapeHtml as E, escapeAttr as A, sanitizeHtml, safeUrl, htmlToText } from './seo-sanitize.js';
import { SITE, SECTION_KINDS, buildJsonLd, canonicalFor, publicUrl } from './seo-core.js';
import { HEADER, HERO_CTA, FOOTER, FLOAT_AND_MODALS } from './seo-shell.js';

const sub = (tpl, d) => {
  const route = `${d.fromCity} to ${d.toCity}`;
  return tpl.replaceAll('{{WA_ROUTE}}', encodeURIComponent(route)).replaceAll('{{ROUTE}}', E(route)).replaceAll('{{FROM}}', A(d.fromCity)).replaceAll('{{TO}}', A(d.toCity));
};

const ld = (obj) => `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2).replace(/</g, '\\u003c')}\n</script>`;
const absImg = (u) => { const s = safeUrl(u, { allowMailTel: false }); return !s ? '' : s.startsWith('/') ? SITE.origin + s : s; };

export function renderSeoPage(d, { preview = false, base = '' } = {}) {
  const url = publicUrl(d);
  const canonical = canonicalFor(d);
  const route = `${d.fromCity} to ${d.toCity}`;
  const title = d.metaTitle || d.title;
  const desc = d.metaDescription || '';
  const h1 = d.h1 || d.title;
  const robots = preview ? 'noindex,nofollow' : (d.robots || 'index,follow,max-image-preview:large');
  const ogTitle = d.og?.title || title, ogDesc = d.og?.description || desc;
  const ogImg = absImg(d.og?.image) || SITE.logo;
  const twTitle = d.twitter?.title || ogTitle, twDesc = d.twitter?.description || ogDesc;
  const twImg = absImg(d.twitter?.image) || ogImg;
  const twCard = (d.twitter?.image || d.og?.image) ? 'summary_large_image' : 'summary';
  const c = d.content || {};
  const ri = c.routeInfo || {};
  const sections = c.sections || [];
  const jsonld = buildJsonLd(d);

  const infoItems = [
    ['fa-route', 'Route', `${route}`.replace(' to ', ' → ')],
    ri.distance && ['fa-road', 'Approx. Distance', ri.distance],
    ri.duration && ['fa-clock', 'Approx. Travel Time', ri.duration],
    ri.serviceType && ['fa-car', 'Service Type', ri.serviceType],
    ri.tripType && ['fa-arrows-left-right', 'Trip Type', ri.tripType],
    ri.fare && ['fa-indian-rupee-sign', 'Fare', ri.fare]
  ].filter(Boolean);
  const infoStrip = `<div class="service-detail">
    <div class="service-detail-head">
      <div class="service-eyebrow"><i class="fas fa-map-signs"></i>Route Overview</div>
      <h2>${E(d.fromCity)} <em>&rarr; ${E(d.toCity)}</em></h2>
    </div>
    <div class="td-info-strip">
${infoItems.map(([i, l, v]) => `        <div class="td-info-item"><i class="fas ${i}"></i><div><span>${E(l)}</span><strong>${E(v)}</strong></div></div>`).join('\n')}
    </div>
  </div>`;

  const sectionHtml = sections.map(s => {
    const k = SECTION_KINDS[s.kind] || SECTION_KINDS.general;
    return `  <div class="service-detail">
    <div class="service-detail-head">
      <div class="service-eyebrow"><i class="fas ${k.icon}"></i>${E(k.eyebrow)}</div>
      ${s.heading ? `<h2>${E(s.heading)}</h2>` : ''}
    </div>
    <div class="seo-rich">${sanitizeHtml(s.html)}</div>
  </div>`;
  }).join('\n\n');

  const imgs = (d.images || []).filter(i => safeUrl(i.url, { allowMailTel: false }));
  const gallery = imgs.length ? `  <div class="service-detail">
    <div class="seo-gallery">
${imgs.map(i => `      <figure><img src="${A(safeUrl(i.url, { allowMailTel: false }))}" alt="${A(i.alt)}" loading="lazy" decoding="async">${i.caption ? `<figcaption>${E(i.caption)}</figcaption>` : ''}</figure>`).join('\n')}
    </div>
  </div>` : '';

  const faqs = (d.faqs || []).filter(q => q.q && htmlToText(q.a));
  const faqHtml = faqs.length ? `<section id="faq">
  <div class="section-header-center">
    <div class="section-tag">FAQ</div>
    <h2 class="section-title">${E(route)} Taxi &mdash; FAQs</h2>
  </div>
  <div class="faq-list">
${faqs.map(q => `    <div class="faq-item">
      <button class="faq-question" onclick="toggleFaq(this)">
        <span>${E(q.q)}</span><span class="faq-icon"><i class="fas fa-plus"></i></span>
      </button>
      <div class="faq-answer"><div class="faq-answer-inner">${sanitizeHtml(q.a)}</div></div>
    </div>`).join('\n')}
  </div>
</section>` : '';

  const links = (c.internalLinks || []).filter(l => safeUrl(l.url, { allowMailTel: false }));
  const linksHtml = links.length ? `<section id="moreRoutes">
  <div class="section-header-center">
    <div class="section-tag">More Routes</div>
    <h2 class="section-title">Related <em>Routes &amp; Travel Guides</em></h2>
  </div>
  <div class="tag-list" style="justify-content:center;">
${links.map(l => `    <a href="${A(safeUrl(l.url, { allowMailTel: false }))}" class="tag-pill"><i class="fas fa-route"></i>&nbsp; ${E(l.label)}</a>`).join('\n')}
  </div>
</section>` : '';

  const ctaHead = c.cta?.heading || `Need a cab from ${route}?`;
  const ctaText = c.cta?.text || 'Share your trip details to check availability and the latest fare.';
  const waText = encodeURIComponent(`Hello Moksh Travel, please share cab availability and fare for ${route}.`);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${base ? `<base href="${A(base)}">` : ''}<title>${E(title)}</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<link rel="icon" type="image/png" sizes="512x512" href="/android-chrome-512x512.png">
<link rel="icon" type="image/png" sizes="192x192" href="/android-chrome-192x192.png">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="icon" href="/favicon.ico">
<link rel="canonical" href="${A(canonical)}">
<meta name="description" content="${A(desc)}">
${d.secondaryKeywords?.length || d.focusKeyword ? `<meta name="keywords" content="${A([d.focusKeyword, ...(d.secondaryKeywords || [])].filter(Boolean).join(', '))}">\n` : ''}<meta name="robots" content="${A(robots)}">
<meta property="og:title" content="${A(ogTitle)}">
<meta property="og:description" content="${A(ogDesc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${A(canonical)}">
<meta property="og:site_name" content="Moksh Travel">
<meta property="og:locale" content="en_IN">
<meta property="og:image" content="${A(ogImg)}">
<meta name="twitter:card" content="${twCard}">
<meta name="twitter:title" content="${A(twTitle)}">
<meta name="twitter:description" content="${A(twDesc)}">
<meta name="twitter:image" content="${A(twImg)}">
<meta name="geo.region" content="IN-GJ">
<meta name="geo.placename" content="${A(d.fromCity)}">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/seo-page.css">
<script type="text/javascript" src="https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js"></script>
${jsonld.map(ld).join('\n')}
<script async src="/js/analytics.js"></script>
</head>
<body class="pg-route" data-pick="${A(d.fromCity)}" data-drop="${A(d.toCity)}"${preview ? ' data-seo-preview="1"' : ''}>
<!-- moksh-seo-page id=${A(d.id)} slug=${A(d.slug)} (generated – edit it in Admin Panel → SEO Pages) -->

${sub(HEADER, d)}

<section class="page-hero">
  <div class="page-hero-row">
    <div class="page-hero-inner">
      <div class="eyebrow"><span class="dot"></span>Taxi Service Enquiry</div>
      <h1>${E(h1)}</h1>
      ${c.intro ? `<p>${E(c.intro)}</p>` : ''}
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="/">Home</a><i class="fas fa-chevron-right"></i>
        <a href="/routes/">Routes</a><i class="fas fa-chevron-right"></i>
        <span>${E(route)}</span>
      </nav>
    </div>
    ${sub(HERO_CTA, d)}
  </div>
</section>

<section id="routeDetail">

${infoStrip}

${sectionHtml}

${gallery}

</section>

<section id="cta">
  <div class="cta-inner">
    <div class="section-tag">Book Now</div>
    <h2 class="section-title">${E(ctaHead)}</h2>
    <p class="section-sub" style="margin:0 auto 8px;">${E(ctaText)}</p>
    <div class="cta-phone">97277 29334</div>
    <div class="cta-btns">
      <button class="contact-btn contact-btn-gold" onclick="openQuoteModal()"><i class="fas fa-calendar-check"></i> Request a Free Quote</button>
      <a href="tel:${SITE.phone}" class="contact-btn contact-btn-outline"><i class="fas fa-phone"></i> Call Now</a>
      <a href="https://wa.me/919727729334?text=${waText}" target="_blank" rel="noopener" class="contact-btn contact-btn-green"><i class="fab fa-whatsapp"></i> WhatsApp</a>
    </div>
  </div>
</section>

${faqHtml}

${linksHtml}

${sub(FOOTER, d)}

${sub(FLOAT_AND_MODALS, d)}<script src="/js/script.js" defer></script>
</body>
</html>
`;
}

/** A minimal stub used when a page slug changed: points visitors and search engines to the new URL. */
export function renderRedirectStub(toUrl) {
  const u = A(toUrl);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>Page moved | Moksh Travel</title>
<meta name="robots" content="noindex,follow"><link rel="canonical" href="${u}">
<meta http-equiv="refresh" content="0; url=${u}"><meta name="viewport" content="width=device-width, initial-scale=1.0">
</head><body><p>This page has moved to <a href="${u}">${E(toUrl)}</a>.</p>
<script>location.replace(${JSON.stringify(toUrl).replace(/</g, '\\u003c')});</script></body></html>
`;
}
