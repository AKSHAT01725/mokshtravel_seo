// Moksh Travel – SEO Pages: HTML sanitiser (shared by the admin panel AND the page generator).
// Pure string processing (no DOM) so the exact same allow-list runs in the browser and in Node.
// Only a small set of formatting tags is kept; scripts, styles, iframes, event handlers and
// javascript:/data: URLs are always removed.

const ALLOWED_TAGS = {
  p: [], br: [], hr: [], strong: [], b: [], em: [], i: [], u: [],
  ul: [], ol: [], li: [], h3: [], h4: [], blockquote: [],
  a: ['href', 'title', 'target', 'rel'],
  img: ['src', 'alt', 'title', 'width', 'height'],
  table: [], thead: [], tbody: [], tr: [], th: [], td: []
};
const VOID_TAGS = new Set(['br', 'hr', 'img']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'textarea', 'select', 'option', 'svg', 'math', 'form', 'button', 'input']);
const REMAP = { h1: 'h3', h2: 'h3', h5: 'h4', h6: 'h4', div: 'p', section: 'p', article: 'p', span: null, font: null, strike: null, s: null, mark: null };

export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function escapeAttr(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function decodeBasic(s) {
  return String(s).replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&colon;/gi, ':').replace(/&tab;/gi, '').replace(/&newline;/gi, '')
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
}

/** Returns a safe URL string or '' when the URL is not acceptable. */
export function safeUrl(u, { allowMailTel = true } = {}) {
  let v = decodeBasic(u ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, '').trim();
  if (!v) return '';
  if (/^(https?:)\/\//i.test(v)) { try { new URL(v); return v; } catch (e) { return ''; } }
  if (allowMailTel && /^(mailto:|tel:)[^\s]+$/i.test(v)) return v;
  if (v.startsWith('#')) return v;
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v) && !v.startsWith('//')) return v; // relative path
  return '';
}

const TOKEN = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g;
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

export function sanitizeHtml(input) {
  const html = String(input ?? '');
  let out = '';
  const stack = [];
  let dropDepthTag = null;
  let dropDepth = 0;
  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(html)) !== null) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    const isTag = m[1] !== undefined;
    if (!isTag) {
      if (dropDepthTag) continue;
      out += tok === '<' ? '&lt;' : tok.replace(/&(?!(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, '&amp;').replace(/>/g, '&gt;');
      continue;
    }
    let name = m[1].toLowerCase();
    const closing = tok.startsWith('</');
    if (dropDepthTag) {
      if (name === dropDepthTag) { if (closing) { dropDepth--; if (dropDepth <= 0) dropDepthTag = null; } else if (!/\/\s*>$/.test(tok)) dropDepth++; }
      continue;
    }
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing && !/\/\s*>$/.test(tok)) { dropDepthTag = name; dropDepth = 1; }
      continue;
    }
    if (name in REMAP) { if (REMAP[name] === null) continue; name = REMAP[name]; }
    if (!(name in ALLOWED_TAGS)) continue;
    if (closing) {
      const idx = stack.lastIndexOf(name);
      if (idx === -1) continue;
      while (stack.length > idx) out += `</${stack.pop()}>`;
      continue;
    }
    let attrs = '';
    const allowed = ALLOWED_TAGS[name];
    const found = {};
    let a;
    ATTR.lastIndex = 0;
    while ((a = ATTR.exec(m[2] || '')) !== null) {
      const an = a[1].toLowerCase();
      if (!allowed.includes(an) || an in found) continue;
      found[an] = a[2] ?? a[3] ?? a[4] ?? '';
    }
    if (name === 'a') {
      const href = safeUrl(found.href);
      if (!href) { /* anchor without a safe link: keep text only */ continue; }
      attrs += ` href="${escapeAttr(href)}"`;
      if (found.title) attrs += ` title="${escapeAttr(decodeBasic(found.title))}"`;
      if (found.target === '_blank' || /^https?:\/\//i.test(href) && !/mokshtravel\.com/i.test(href)) attrs += ' target="_blank" rel="noopener noreferrer"';
    } else if (name === 'img') {
      const src = safeUrl(found.src, { allowMailTel: false });
      if (!src) continue;
      attrs += ` src="${escapeAttr(src)}" alt="${escapeAttr(decodeBasic(found.alt || ''))}" loading="lazy" decoding="async"`;
      if (/^\d{1,4}$/.test(found.width || '')) attrs += ` width="${found.width}"`;
      if (/^\d{1,4}$/.test(found.height || '')) attrs += ` height="${found.height}"`;
    } else {
      for (const an of allowed) if (found[an] !== undefined) attrs += ` ${an}="${escapeAttr(decodeBasic(found[an]))}"`;
    }
    out += `<${name}${attrs}>`;
    if (!VOID_TAGS.has(name)) stack.push(name);
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out.trim();
}

/** Plain text (for counting words, descriptions, etc.). */
export function htmlToText(html) {
  return decodeBasic(String(html ?? '').replace(/<(br|\/p|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
