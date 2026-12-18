// Moksh Travel Admin – SEO Pages module.
// Loaded by MT_admin_panel.html as <script type="module" src="js/seo-admin.js">.
// Re-uses the existing Firebase app / login (js/firebase-config.js). Data lives in Firestore:
//   seoPages/{id}      – the SEO page records           seoSlugs/{slug} – slug lock (guarantees unique slugs)
//   seoMeta/counter    – next numeric ID
import { auth, db, watchAuthState } from './firebase-config.js';
import {
  collection, doc, getDocs, getDoc, runTransaction, writeBatch, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import {
  SITE, SECTION_KINDS, ROBOTS_OPTIONS, STATUSES, normalizeDoc, validateDoc, validateSlug, slugFromTitle,
  suggestTitle, suggestSlug, publicUrl, pagePath, qualityChecks, buildJsonLd
} from './seo-core.js';
import { sanitizeHtml, escapeHtml as E, escapeAttr as A, htmlToText, safeUrl } from './seo-sanitize.js';
import { renderSeoPage } from './seo-render.js';

const COL = 'seoPages', LOCKS = 'seoSlugs', META = 'seoMeta';
const REPO_ACTIONS = 'https://github.com/AKSHAT01725/mokshtravel/actions/workflows/seo-pages.yml';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.getElementById('page-seopages');

const S = {
  docs: [], loaded: false, loading: false, search: '', status: 'all', pageSize: 10, page: 1,
  sort: { key: 'id', dir: 'asc' }, view: 'list', editing: null, F: null, dirty: false,
  existing: { reserved: new Set(), routes: [] }, touched: new Set(), saving: false
};

// ───────────── helpers ─────────────
const tsDate = (t) => !t ? null : (t.toDate ? t.toDate() : new Date(t));
const fmtDate = (t) => { const d = tsDate(t); return d && !isNaN(d) ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const plainToHtml = (t) => String(t || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => `<p>${E(p).replace(/\n/g, '<br>')}</p>`).join('');
const htmlToPlain = (h) => String(h || '').replace(/<\/(p|li)>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim();
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setPath = (o, p, v) => { const k = p.split('.'); const last = k.pop(); let c = o; for (const x of k) c = c[x] ??= {}; c[last] = v; };

function toast(msg, type = 'info') {
  let box = $('.sp-toasts'); if (!box) { box = document.createElement('div'); box.className = 'sp-toasts'; document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'sp-toast ' + type; t.setAttribute('role', 'status'); t.textContent = msg; box.appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? 7000 : 3500);
}
function fbError(e) {
  const c = e?.code || '';
  if (c === 'permission-denied') return 'Permission denied. Only authorised administrators can change SEO pages – check that your admin email is listed in the Firestore rules.';
  if (c === 'unavailable') return 'Network problem – could not reach the database. Please try again.';
  return e?.message || 'Unexpected error';
}
function modal({ title, body, footer = '', cls = '', onClose }) {
  const m = document.createElement('div'); m.className = 'sp-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
  m.innerHTML = `<div class="sp-modal-card ${cls}"><div class="sp-modal-h"><span>${title}</span><button class="x" aria-label="Close">&times;</button></div><div class="sp-modal-b">${body}</div>${footer ? `<div class="sp-modal-f">${footer}</div>` : ''}</div>`;
  const close = () => { m.remove(); onClose && onClose(); };
  $('.x', m).onclick = close; m.addEventListener('mousedown', e => { if (e.target === m) close(); });
  document.body.appendChild(m); return { el: m, close };
}
function confirmBox({ title, message, okLabel = 'Confirm', danger = false }) {
  return new Promise(res => {
    const m = modal({ title, body: message, footer: `<button class="sp-btn" data-a="no">Cancel</button><button class="sp-btn ${danger ? 'danger' : 'primary'}" data-a="yes">${okLabel}</button>`, onClose: () => res(false) });
    $('[data-a=no]', m.el).onclick = () => { res(false); m.close(); };
    $('[data-a=yes]', m.el).onclick = () => { res(true); m.el.remove(); };
  });
}
function askFields({ title, fields, okLabel = 'OK' }) {
  return new Promise(res => {
    const body = fields.map((f, i) => `<div class="sp-f" style="margin-bottom:12px"><label>${E(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</label><input data-i="${i}" type="text" placeholder="${A(f.placeholder || '')}" value="${A(f.value || '')}"></div>`).join('') + '<div class="sp-err" data-e></div>';
    const m = modal({ title: E(title), body, footer: `<button class="sp-btn" data-a="no">Cancel</button><button class="sp-btn primary" data-a="yes">${E(okLabel)}</button>`, onClose: () => res(null) });
    const go = () => {
      const vals = $$('input', m.el).map(i => i.value.trim());
      const bad = fields.findIndex((f, i) => f.required && !vals[i]);
      if (bad >= 0) { $('[data-e]', m.el).textContent = `${fields[bad].label} is required.`; return; }
      res(vals); m.el.remove();
    };
    $('[data-a=no]', m.el).onclick = () => { res(null); m.close(); };
    $('[data-a=yes]', m.el).onclick = go;
    $$('input', m.el).forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
    $('input', m.el).focus();
  });
}

// ───────────── data layer (Firestore) ─────────────
async function loadExisting() {
  try {
    const r = await fetch('/seo-existing-index.json?_=' + Date.now(), { cache: 'no-store' });
    if (r.ok) { const j = await r.json(); S.existing = { reserved: new Set(j.reserved || []), routes: j.routes || [] }; }
  } catch (e) { console.warn('seo-existing-index.json not available', e); }
}
async function loadAll(force = false) {
  if (S.loading || (S.loaded && !force)) return;
  S.loading = true; renderList();
  try {
    const [snap] = await Promise.all([getDocs(collection(db, COL)), loadExisting()]);
    S.docs = snap.docs.map(d => ({ ...d.data(), _docId: d.id }));
    S.loaded = true;
  } catch (e) { console.error(e); toast('Could not load SEO pages: ' + fbError(e), 'error'); S.docs = []; S.loaded = false; S.loadError = fbError(e); }
  S.loading = false; renderList();
}
const byId = (id) => S.docs.find(d => String(d.id) === String(id));

async function createPage(data) {
  const user = auth.currentUser; if (!user) throw new Error('You are signed out.');
  const counterRef = doc(db, META, 'counter');
  const lockRef = doc(db, LOCKS, data.slug);
  return runTransaction(db, async (tx) => {
    const [c, l] = await Promise.all([tx.get(counterRef), tx.get(lockRef)]);
    if (l.exists()) throw Object.assign(new Error('This slug is already used by another SEO page.'), { slugTaken: true });
    const id = c.exists() ? Number(c.data().next) || 1 : 1;
    tx.set(doc(db, COL, String(id)), {
      ...data, id, previousSlugs: [], source: 'managed', createdBy: user.uid, updatedBy: user.uid,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), publishedAt: data.status === 'published' ? serverTimestamp() : null
    });
    tx.set(lockRef, { pageId: id, slug: data.slug, createdAt: serverTimestamp() });
    tx.set(counterRef, { next: id + 1 });
    return id;
  });
}
async function updatePage(id, data) {
  const user = auth.currentUser; if (!user) throw new Error('You are signed out.');
  const pageRef = doc(db, COL, String(id));
  return runTransaction(db, async (tx) => {
    const cur = await tx.get(pageRef);
    if (!cur.exists()) throw new Error('This SEO page no longer exists (it may have been deleted).');
    const old = cur.data();
    let previousSlugs = Array.isArray(old.previousSlugs) ? old.previousSlugs.filter(s => s !== data.slug) : [];
    if (old.source === 'legacy-import') data.slug = old.slug; // legacy slugs are fixed
    if (data.slug !== old.slug) {
      const nl = doc(db, LOCKS, data.slug);
      if ((await tx.get(nl)).exists()) throw Object.assign(new Error('This slug is already used by another SEO page.'), { slugTaken: true });
      tx.set(nl, { pageId: Number(id), slug: data.slug, createdAt: serverTimestamp() });
      tx.delete(doc(db, LOCKS, old.slug));
      if (old.status === 'published' || old.publishedAt) previousSlugs = [...new Set([...previousSlugs, old.slug])];
    }
    const publishedAt = data.status === 'published' ? (old.publishedAt || serverTimestamp()) : (old.publishedAt || null);
    tx.set(pageRef, {
      ...data, id: old.id, source: old.source || 'managed', ...(old.legacyPath ? { legacyPath: old.legacyPath } : {}), previousSlugs,
      createdBy: old.createdBy || user.uid, createdAt: old.createdAt || serverTimestamp(), updatedBy: user.uid, updatedAt: serverTimestamp(), publishedAt
    });
  });
}
async function deletePage(id) {
  const pageRef = doc(db, COL, String(id));
  return runTransaction(db, async (tx) => {
    const cur = await tx.get(pageRef); if (!cur.exists()) return;
    tx.delete(pageRef); tx.delete(doc(db, LOCKS, cur.data().slug));
  });
}

// ───────────── list view ─────────────
function filtered() {
  const q = S.search.trim().toLowerCase();
  let rows = S.docs.filter(d => (S.status === 'all' || d.status === S.status) &&
    (!q || [d.fromCity, d.toCity, d.title, d.slug].some(v => String(v || '').toLowerCase().includes(q))));
  const { key, dir } = S.sort, m = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    let x, y;
    if (key === 'id') { x = Number(a.id); y = Number(b.id); }
    else if (key === 'createdAt') { x = tsDate(a.createdAt)?.getTime() || 0; y = tsDate(b.createdAt)?.getTime() || 0; }
    else { x = String(a[key] || '').toLowerCase(); y = String(b[key] || '').toLowerCase(); }
    return (x < y ? -1 : x > y ? 1 : 0) * m;
  });
  return rows;
}
function pageNumbers(cur, total) {
  if (total <= 7) return [...Array(total)].map((_, i) => i + 1);
  const s = new Set([1, 2, total - 1, total, cur - 1, cur, cur + 1]); const a = [...s].filter(n => n >= 1 && n <= total).sort((x, y) => x - y);
  const out = []; a.forEach((n, i) => { if (i && n - a[i - 1] > 1) out.push('…'); out.push(n); }); return out;
}
function mountList() {
  root.innerHTML = `
  <div class="sp-head">
    <div><h2>SEO Pages</h2><p>Manage SEO titles, meta descriptions and content for city-to-city taxi routes.</p></div>
    <div class="sp-head-actions">
      <button class="sp-btn" id="spImport"><i class="fas fa-file-import"></i> Import Existing Pages</button>
      <button class="sp-btn" id="spRefresh"><i class="fas fa-rotate"></i> Refresh</button>
      <button class="sp-btn primary" id="spAdd"><i class="fas fa-plus"></i> Add SEO Page</button>
    </div>
  </div>
  <div class="sp-banner"><i class="fas fa-circle-info"></i><div>Publishing a page saves it to the database. The public page file and sitemap entry are generated automatically by the site build (runs about every 10 minutes). Use <a href="${REPO_ACTIONS}" target="_blank" rel="noopener">Run workflow</a> on GitHub to publish immediately. Drafts and archived pages are never public.</div></div>
  <div class="sp-card">
    <div class="sp-controls">
      <label>Show <select id="spSize">${[10, 25, 50, 100].map(n => `<option ${n === S.pageSize ? 'selected' : ''}>${n}</option>`).join('')}</select> entries</label>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <label>Status <select id="spStatus"><option value="all">All</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option></select></label>
        <label>Search: <input id="spSearch" type="search" placeholder="City, title or slug…" value="${A(S.search)}"></label>
      </div>
    </div>
    <div class="sp-wrap"><table class="sp-table"><thead><tr>
      ${[['id', 'ID'], ['fromCity', 'From City'], ['toCity', 'To City'], ['title', 'Title'], ['slug', 'Slug'], ['createdAt', 'Created'], ['status', 'Status']].map(([k, l]) => `<th class="sortable" data-sort="${k}">${l}<i class="fas fa-sort si"></i></th>`).join('')}<th>Action</th>
    </tr></thead><tbody id="spBody"></tbody></table></div>
    <div class="sp-foot"><div id="spInfo"></div><div class="sp-pager" id="spPager"></div></div>
  </div>`;
  $('#spStatus').value = S.status;
  $('#spAdd').onclick = () => openForm(null);
  $('#spRefresh').onclick = () => loadAll(true);
  $('#spImport').onclick = openImport;
  $('#spSize').onchange = (e) => { S.pageSize = +e.target.value; S.page = 1; renderList(); };
  $('#spStatus').onchange = (e) => { S.status = e.target.value; S.page = 1; renderList(); };
  $('#spSearch').oninput = debounce((e) => { S.search = e.target.value; S.page = 1; renderList(); }, 200);
  $$('th.sortable', root).forEach(th => th.onclick = () => {
    const k = th.dataset.sort; S.sort = { key: k, dir: S.sort.key === k && S.sort.dir === 'asc' ? 'desc' : 'asc' }; renderList();
  });
  $('#spBody').onclick = (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    if (b.dataset.act === 'edit') openForm(b.dataset.id); else if (b.dataset.act === 'del') askDelete(b.dataset.id);
  };
}
function renderList() {
  if (S.view !== 'list' || !$('#spBody')) return;
  const body = $('#spBody');
  $$('th.sortable', root).forEach(th => { const on = th.dataset.sort === S.sort.key; th.classList.toggle('sorted', on); $('.si', th).className = 'fas si ' + (on ? (S.sort.dir === 'asc' ? 'fa-sort-up' : 'fa-sort-down') : 'fa-sort'); });
  if (S.loading) { body.innerHTML = `<tr class="sp-state"><td colspan="8"><span class="sp-spin"></span>Loading SEO pages…</td></tr>`; $('#spInfo').textContent = ''; $('#spPager').innerHTML = ''; return; }
  if (S.loadError && !S.loaded) { body.innerHTML = `<tr class="sp-state"><td colspan="8" style="color:#c53030"><i class="fas fa-triangle-exclamation"></i> ${E(S.loadError)}</td></tr>`; return; }
  const rows = filtered(), total = rows.length, pages = Math.max(1, Math.ceil(total / S.pageSize));
  if (S.page > pages) S.page = pages;
  const start = (S.page - 1) * S.pageSize, slice = rows.slice(start, start + S.pageSize);
  if (!slice.length) {
    body.innerHTML = `<tr class="sp-state"><td colspan="8">${S.docs.length ? 'No SEO pages match your search or filter.' : '<i class="fas fa-magnifying-glass-chart" style="font-size:26px;display:block;margin-bottom:8px"></i>No SEO pages yet. Click “Add SEO Page” to create one, or “Import Existing Pages” to bring in your current route pages.'}</td></tr>`;
  } else {
    body.innerHTML = slice.map(d => `<tr>
      <td>${E(d.id)}</td><td>${E(d.fromCity)}</td><td>${E(d.toCity)}</td>
      <td><div class="t-title" title="${A(d.title)}">${E(d.title)}</div></td>
      <td class="t-slug">${E(d.slug)}${d.source === 'legacy-import' ? '<span class="sp-tag" title="Existing page imported from /routes/">Legacy</span>' : ''}</td>
      <td>${fmtDate(d.createdAt)}</td>
      <td><span class="sp-badge ${A(d.status)}">${E((d.status || '').replace(/^./, c => c.toUpperCase()))}</span></td>
      <td><div class="sp-acts"><button class="sp-ico" data-act="edit" data-id="${A(d.id)}" title="Edit" aria-label="Edit"><i class="fas fa-pen"></i></button><button class="sp-ico del" data-act="del" data-id="${A(d.id)}" title="Delete" aria-label="Delete"><i class="fas fa-trash"></i></button></div></td></tr>`).join('');
  }
  const all = S.docs.length;
  $('#spInfo').textContent = total ? `Showing ${start + 1} to ${start + slice.length} of ${total} entries${total !== all ? ` (filtered from ${all} total entries)` : ''}` : `Showing 0 of ${all} entries`;
  const pg = $('#spPager');
  pg.innerHTML = `<button data-p="prev" ${S.page <= 1 ? 'disabled' : ''}>Previous</button>` +
    pageNumbers(S.page, pages).map(n => n === '…' ? '<span>…</span>' : `<button data-p="${n}" class="${n === S.page ? 'cur' : ''}">${n}</button>`).join('') +
    `<button data-p="next" ${S.page >= pages ? 'disabled' : ''}>Next</button>`;
  pg.onclick = (e) => { const b = e.target.closest('button[data-p]'); if (!b) return; const p = b.dataset.p; S.page = p === 'prev' ? S.page - 1 : p === 'next' ? S.page + 1 : +p; renderList(); };
}
async function askDelete(id) {
  const d = byId(id); if (!d) return;
  const legacy = d.source === 'legacy-import';
  const ok = await confirmBox({
    title: 'Delete SEO page?', danger: true, okLabel: 'Delete',
    message: `<p>You are about to delete <b>#${E(d.id)} – ${E(d.fromCity)} → ${E(d.toCity)}</b> (<code>${E(d.slug)}</code>).</p><p>${legacy ? 'Only this database record is removed. The existing page file on the website is <b>not</b> deleted.' : (d.status === 'published' ? 'Its public page and sitemap entry will be removed the next time the site build runs.' : 'This cannot be undone.')}</p>`
  });
  if (!ok) return;
  try { await deletePage(id); S.docs = S.docs.filter(x => String(x.id) !== String(id)); renderList(); toast('SEO page deleted.', 'success'); }
  catch (e) { console.error(e); toast('Delete failed: ' + fbError(e), 'error'); }
}

// ───────────── rich-text editor (small, dependency-free; output is always sanitised) ─────────────
const RTE = new Map(); // id -> { get(), set(html) }
let savedRange = null;
const saveSel = () => { const s = getSelection(); savedRange = s.rangeCount ? s.getRangeAt(0).cloneRange() : null; };
const restoreSel = () => { if (!savedRange) return; const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); };
const TB = [['bold', '<b>B</b>', 'Bold'], ['italic', '<i>I</i>', 'Italic'], ['|'], ['h3', 'H3', 'Heading 3'], ['h4', 'H4', 'Heading 4'], ['p', '¶', 'Paragraph'], ['|'],
  ['ul', '<i class="fas fa-list-ul"></i>', 'Bullet list'], ['ol', '<i class="fas fa-list-ol"></i>', 'Numbered list'], ['|'],
  ['link', '<i class="fas fa-link"></i>', 'Insert link'], ['unlink', '<i class="fas fa-link-slash"></i>', 'Remove link'], ['image', '<i class="fas fa-image"></i>', 'Insert image'], ['|'],
  ['clear', '<i class="fas fa-eraser"></i>', 'Clear formatting'], ['src', '&lt;/&gt;', 'Edit HTML source']];
function rteMarkup(id) {
  return `<div class="sp-rte" data-rte="${id}"><div class="sp-rte-bar">${TB.map(t => t[0] === '|' ? '<span class="sep"></span>' : `<button type="button" data-cmd="${t[0]}" title="${t[2]}" aria-label="${t[2]}">${t[1]}</button>`).join('')}</div><div class="sp-rte-body" contenteditable="true" spellcheck="true"></div><textarea class="sp-rte-src" spellcheck="false"></textarea></div>`;
}
function initRte(el, html, onChange) {
  const body = $('.sp-rte-body', el), src = $('.sp-rte-src', el);
  body.innerHTML = sanitizeHtml(html || '');
  const get = () => el.classList.contains('src') ? sanitizeHtml(src.value) : sanitizeHtml(body.innerHTML);
  const emit = debounce(() => onChange(get()), 250);
  body.addEventListener('input', emit); src.addEventListener('input', emit);
  body.addEventListener('keyup', saveSel); body.addEventListener('mouseup', saveSel); body.addEventListener('blur', saveSel);
  body.addEventListener('paste', (e) => {
    e.preventDefault();
    const h = e.clipboardData.getData('text/html'), t = e.clipboardData.getData('text/plain');
    document.execCommand('insertHTML', false, h ? sanitizeHtml(h) : plainToHtml(t)); emit();
  });
  el.addEventListener('mousedown', (e) => { if (e.target.closest('.sp-rte-bar button')) e.preventDefault(); });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-cmd]'); if (!b) return;
    const c = b.dataset.cmd;
    if (c === 'src') {
      if (el.classList.contains('src')) { body.innerHTML = sanitizeHtml(src.value); el.classList.remove('src'); }
      else { src.value = sanitizeHtml(body.innerHTML).replace(/></g, '>\n<'); el.classList.add('src'); }
      onChange(get()); return;
    }
    if (el.classList.contains('src')) return;
    body.focus(); restoreSel();
    if (c === 'bold' || c === 'italic') document.execCommand(c);
    else if (c === 'h3' || c === 'h4' || c === 'p') document.execCommand('formatBlock', false, c);
    else if (c === 'ul') document.execCommand('insertUnorderedList');
    else if (c === 'ol') document.execCommand('insertOrderedList');
    else if (c === 'unlink') document.execCommand('unlink');
    else if (c === 'clear') { document.execCommand('removeFormat'); document.execCommand('formatBlock', false, 'p'); }
    else if (c === 'link' || c === 'image') {
      saveSel();
      const v = await askFields(c === 'link'
        ? { title: 'Insert link', okLabel: 'Insert', fields: [{ label: 'URL (e.g. /blog/my-guide or https://…)', required: true, placeholder: '/routes/vadodara-ahmedabad-taxi-service' }] }
        : { title: 'Insert image', okLabel: 'Insert', fields: [{ label: 'Image URL', required: true, placeholder: 'https://… or /image.webp' }, { label: 'Alt text (describe the image)', required: true }] });
      if (!v) return;
      body.focus(); restoreSel();
      if (c === 'link') {
        const u = safeUrl(v[0]); if (!u) { toast('That link is not allowed.', 'error'); return; }
        if (getSelection().isCollapsed) document.execCommand('insertHTML', false, `<a href="${A(u)}">${E(u)}</a>`); else document.execCommand('createLink', false, u);
      } else {
        const u = safeUrl(v[0], { allowMailTel: false }); if (!u) { toast('That image URL is not allowed.', 'error'); return; }
        document.execCommand('insertHTML', false, `<img src="${A(u)}" alt="${A(v[1])}">`);
      }
    }
    emit();
  });
  RTE.set(el.dataset.rte, { get, set: (h) => { body.innerHTML = sanitizeHtml(h || ''); } });
}

// ───────────── editor form ─────────────
const STARTER = [['route', 'Route information'], ['service', 'Taxi service'], ['vehicles', 'Available vehicles'], ['pricing', 'Pricing and fare information']];
const blank = () => ({
  fromCity: '', toCity: '', title: '', slug: '', status: 'draft', metaTitle: '', metaDescription: '', focusKeyword: '', secondaryKeywords: '',
  canonicalUrl: '', robots: ROBOTS_OPTIONS[0], og: { title: '', description: '', image: '' }, twitter: { title: '', description: '', image: '' }, h1: '',
  content: { intro: '', routeInfo: { distance: '', duration: '', serviceType: 'Outstation Taxi', tripType: 'One-Way & Round Trip', fare: 'On enquiry' },
    sections: STARTER.map(([kind, heading]) => ({ kind, heading, html: '' })), internalLinks: [], cta: { heading: '', text: '' } },
  faqs: [], images: [], schemaData: { localBusiness: true, service: true, breadcrumb: true, faq: true }
});
function toForm(d) {
  const f = blank(), c = clone(d);
  for (const k of ['fromCity', 'toCity', 'title', 'slug', 'status', 'metaTitle', 'metaDescription', 'focusKeyword', 'canonicalUrl', 'robots', 'h1']) f[k] = c[k] ?? f[k];
  f.secondaryKeywords = (c.secondaryKeywords || []).join(', ');
  f.og = { ...f.og, ...(c.og || {}) }; f.twitter = { ...f.twitter, ...(c.twitter || {}) };
  f.content = { ...f.content, ...(c.content || {}), routeInfo: { ...f.content.routeInfo, ...(c.content?.routeInfo || {}) }, cta: { ...f.content.cta, ...(c.content?.cta || {}) } };
  f.content.sections = (c.content?.sections || []).map(s => ({ kind: s.kind, heading: s.heading, html: s.html }));
  if (!f.content.sections.length && c.source !== 'legacy-import') f.content.sections = blank().content.sections;
  f.content.internalLinks = c.content?.internalLinks || [];
  f.faqs = (c.faqs || []).map(q => ({ q: q.q, aText: htmlToPlain(q.a) }));
  f.images = c.images || []; f.schemaData = { ...f.schemaData, ...(c.schemaData || {}) };
  return f;
}
function collectRaw() {
  const f = clone(S.F);
  f.faqs = f.faqs.map(q => ({ q: q.q, a: plainToHtml(q.aText) }));
  return f;
}
function syncEditors() { for (const [id, r] of RTE) { if (id.startsWith('s')) { const i = +id.slice(1); if (S.F.content.sections[i]) S.F.content.sections[i].html = r.get(); } } }

const fld = (path, label, { type = 'text', req = false, help = '', ph = '', ro = false, cnt = false, tag = 'input', ex = '' } = {}) => {
  const v = getPath(S.F, path) ?? '';
  const ctl = tag === 'textarea' ? `<textarea data-f="${path}" placeholder="${A(ph)}" ${ex}>${E(v)}</textarea>` : `<input type="${type}" data-f="${path}" value="${A(v)}" placeholder="${A(ph)}" ${ro ? 'readonly' : ''} ${ex}>`;
  return `<div class="sp-f" data-wrap="${path}"><label>${label}${req ? ' <span class="req">*</span>' : ''}${cnt ? `<span class="cnt" data-cnt="${path}"></span>` : ''}</label>${ctl}${help ? `<div class="help">${help}</div>` : ''}<div class="err" data-err="${path}"></div></div>`;
};
function formHtml() {
  const F = S.F, isNew = !S.editing, legacy = S.editing?.source === 'legacy-import';
  return `
  <div class="sp-head"><div><h2>${isNew ? 'Add SEO Page' : `Edit SEO Page <span style="color:#68748a;font-weight:600">#${E(S.editing.id)}</span>`}</h2><p>Route page for city-to-city taxi service. Content is sanitised before it is saved and published.</p></div>
    <div class="sp-head-actions"><button class="sp-btn" data-act="cancel"><i class="fas fa-arrow-left"></i> Back to list</button></div></div>
  ${legacy ? `<div class="sp-banner warn"><i class="fas fa-triangle-exclamation"></i><div><b>Imported existing page.</b> This record mirrors the live page at <code>${E(pagePath(S.editing))}</code>. Its live HTML file is not generated or changed by the admin panel, so edits here update the record only. The slug is locked.</div></div>` : ''}
  <div id="spFormErrors" class="sp-banner warn" style="display:none"></div>
  <div class="sp-form-grid"><div>
    <div class="sp-card"><h3><i class="fas fa-route"></i> Route Information</h3><div class="sp-card-b"><div class="sp-grid2">
      ${fld('fromCity', 'From City', { req: true, ph: 'Ahmedabad' })}${fld('toCity', 'To City', { req: true, ph: 'Vadodara' })}
      <div class="sp-full">${fld('title', 'SEO Page Title', { req: true, ph: 'Ahmedabad to Vadodara Taxi Service | One Way & Round Trip Cab' })}</div>
      <div class="sp-full sp-f" data-wrap="slug"><label>URL Slug <span class="req">*</span></label>
        <div class="sp-inline"><input type="text" data-f="slug" value="${A(F.slug)}" placeholder="ahmedabad-to-vadodara-taxi-service" ${legacy ? 'readonly' : ''}><button type="button" class="sp-btn" data-act="slug-auto" ${legacy ? 'disabled' : ''} title="Regenerate from the title"><i class="fas fa-wand-magic-sparkles"></i> Suggest</button></div>
        <div class="help">Lowercase letters, numbers and hyphens. Suggested from the title; you can edit it.</div><div class="err" data-err="slug"></div></div>
      <div class="sp-full sp-f"><label>Public URL</label><div class="sp-url" id="spPubUrl"></div></div>
      <div class="sp-f"><label>Page Status</label><select data-f="status">${STATUSES.map(s => `<option value="${s}" ${F.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select><div class="help">Only <b>Published</b> pages become public.</div></div>
      <div class="sp-f"><label>Page Type</label><input type="text" value="City-to-City Taxi Service" readonly></div>
    </div></div></div>

    <div class="sp-card"><h3><i class="fas fa-magnifying-glass-chart"></i> SEO Metadata</h3><div class="sp-card-b"><div class="sp-grid2">
      <div class="sp-full">${fld('metaTitle', 'Meta Title', { cnt: true, help: 'Recommended: about 30–60 characters.' })}</div>
      <div class="sp-full">${fld('metaDescription', 'Meta Description', { tag: 'textarea', cnt: true, help: 'Recommended: about 70–160 characters. Write a unique summary for this route.' })}</div>
      ${fld('focusKeyword', 'Focus Keyword', { ph: 'ahmedabad to vadodara taxi' })}${fld('secondaryKeywords', 'Secondary Keywords', { ph: 'comma, separated, keywords' })}
      <div class="sp-full">${fld('canonicalUrl', 'Canonical URL', { ph: 'Leave empty to use the page URL', help: 'Leave empty unless this page should point to a different preferred URL.' })}</div>
      <div class="sp-f"><label>Meta Robots</label><select data-f="robots">${ROBOTS_OPTIONS.map(r => `<option ${F.robots === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div><div></div>
      ${fld('og.title', 'Open Graph Title', { ph: 'Defaults to meta title' })}${fld('og.description', 'Open Graph Description', { ph: 'Defaults to meta description' })}
      <div class="sp-full sp-f" data-wrap="og.image"><label>Open Graph Image URL</label><div class="sp-inline"><input type="text" data-f="og.image" value="${A(F.og.image)}" placeholder="https://… (1200×630 recommended)"><button type="button" class="sp-btn" data-act="upload-og"><i class="fas fa-upload"></i> Upload</button></div><div class="err" data-err="ogImage"></div></div>
      ${fld('twitter.title', 'Twitter Card Title', { ph: 'Defaults to Open Graph title' })}${fld('twitter.description', 'Twitter Card Description', { ph: 'Defaults to Open Graph description' })}
      <div class="sp-full sp-f" data-wrap="twitter.image"><label>Twitter Card Image URL</label><div class="sp-inline"><input type="text" data-f="twitter.image" value="${A(F.twitter.image)}" placeholder="https://…"><button type="button" class="sp-btn" data-act="upload-tw"><i class="fas fa-upload"></i> Upload</button></div><div class="err" data-err="twitterImage"></div></div>
    </div></div></div>

    <div class="sp-card"><h3><i class="fas fa-pen-to-square"></i> Page Content</h3><div class="sp-card-b"><div class="sp-grid2">
      <div class="sp-full">${fld('h1', 'Main H1 Heading', { help: 'One H1 per page. Empty = the SEO Page Title is used.' })}</div>
      <div class="sp-full">${fld('content.intro', 'Introduction', { tag: 'textarea', help: 'Shown under the H1 in the page header (plain text).' })}</div>
      ${fld('content.routeInfo.distance', 'Approx. Distance', { ph: 'e.g. 110 km' })}${fld('content.routeInfo.duration', 'Approx. Travel Time', { ph: 'e.g. About 2 hours' })}
      ${fld('content.routeInfo.serviceType', 'Service Type')}${fld('content.routeInfo.tripType', 'Trip Type')}
      <div class="sp-full">${fld('content.routeInfo.fare', 'Fare Display', { help: 'Do not state a fixed price unless it is accurate and maintained. “On enquiry” is safe.' })}</div>
    </div>
    <div style="margin:22px 0 10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><b>Content sections (H2 + rich text with H3 subheadings)</b>
      <div class="sp-inline"><select id="spNewKind">${Object.entries(SECTION_KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select><button type="button" class="sp-btn sm" data-act="sec-add"><i class="fas fa-plus"></i> Add section</button></div></div>
    <div id="spSections"></div><div class="sp-err" data-err="content"></div></div></div>

    <div class="sp-card"><h3><i class="fas fa-circle-question"></i> Frequently Asked Questions</h3><div class="sp-card-b"><div id="spFaqs"></div><button type="button" class="sp-btn sm" data-act="faq-add"><i class="fas fa-plus"></i> Add FAQ</button></div></div>
    <div class="sp-card"><h3><i class="fas fa-link"></i> Internal Links (related routes &amp; guides)</h3><div class="sp-card-b"><div id="spLinks"></div><button type="button" class="sp-btn sm" data-act="link-add"><i class="fas fa-plus"></i> Add link</button><datalist id="spLinkList"></datalist></div></div>
    <div class="sp-card"><h3><i class="fas fa-images"></i> Images</h3><div class="sp-card-b"><div id="spImages"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="sp-btn sm" data-act="img-add"><i class="fas fa-plus"></i> Add image by URL</button><button type="button" class="sp-btn sm" data-act="img-upload"><i class="fas fa-upload"></i> Upload image</button></div><div class="help" style="margin-top:8px;font-size:11.5px;color:#68748a">Every image needs descriptive alt text. Uploads go to Firebase Storage (JPEG/PNG/WebP, max 3 MB).</div></div></div>
    <div class="sp-card"><h3><i class="fas fa-bullhorn"></i> Call-to-Action Section</h3><div class="sp-card-b"><div class="sp-grid2">
      ${fld('content.cta.heading', 'CTA Heading', { ph: 'Need a cab from … to …?' })}${fld('content.cta.text', 'CTA Text', { ph: 'Share your trip details to check availability and the latest fare.' })}
      <div class="sp-full help" style="font-size:12px;color:#68748a">The call, WhatsApp and quote-request buttons use your existing Moksh Travel contact details.</div></div></div></div>
    <div class="sp-card"><h3><i class="fas fa-code"></i> Schema Markup (JSON-LD)</h3><div class="sp-card-b">
      ${[['localBusiness', 'LocalBusiness (Moksh Travel business details from your website)'], ['service', 'Service (taxi service for this route)'], ['breadcrumb', 'BreadcrumbList (Home › Routes › this page)'], ['faq', 'FAQPage (only when FAQs exist; matches the visible FAQs)']].map(([k, l]) => `<label style="display:flex;gap:9px;align-items:center;margin-bottom:9px;font-size:13px"><input type="checkbox" data-schema="${k}" ${F.schemaData[k] !== false ? 'checked' : ''}> ${l}</label>`).join('')}
      <details style="margin-top:10px"><summary style="cursor:pointer;font-size:12.5px;color:#2854c5;font-weight:600">Preview generated JSON-LD</summary><pre id="spJsonLd" style="max-height:300px;overflow:auto;background:#f4f6fb;padding:12px;border-radius:8px;font-size:11.5px"></pre></details>
      <div class="help" style="font-size:11.5px;color:#68748a;margin-top:8px">Generated only from the data on this page. No ratings, reviews or unverified business claims are added.</div></div></div>
  </div>
  <aside class="sp-aside">
    <div class="sp-card"><h3><i class="fab fa-google"></i> Search result preview</h3><div class="sp-serp"><div class="u" id="spSerpU"></div><div class="t" id="spSerpT"></div><div class="d" id="spSerpD"></div></div></div>
    <div class="sp-card"><h3><i class="fas fa-list-check"></i> SEO checklist</h3><ul class="sp-check" id="spChecks"></ul><div class="sp-note">These are recommendations to help you write better pages – not a guaranteed ranking score.</div></div>
  </aside></div>
  <div class="sp-sticky-bar">
    <button class="sp-btn" data-act="cancel">Cancel</button>
    <button class="sp-btn" data-act="preview"><i class="fas fa-eye"></i> Preview Page</button>
    ${!isNew && S.editing.status !== 'archived' ? '<button class="sp-btn ghost-danger" data-act="archive"><i class="fas fa-box-archive"></i> Archive</button>' : ''}
    <button class="sp-btn" data-act="save-draft"><i class="fas fa-floppy-disk"></i> Save Draft</button>
    <button class="sp-btn primary" data-act="publish"><i class="fas fa-cloud-arrow-up"></i> ${S.editing?.status === 'published' ? 'Update' : 'Publish'}</button>
  </div>
  <input type="file" id="spFile" accept="image/jpeg,image/png,image/webp" hidden>`;
}

function renderRepeaters() {
  const F = S.F;
  RTE.clear();
  $('#spSections').innerHTML = F.content.sections.length ? F.content.sections.map((s, i) => `<div class="sp-item" data-sec="${i}">
    <div class="sp-item-h"><span>Section ${i + 1}</span><div class="ctl"><button class="sp-mini" data-act="sec-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up"><i class="fas fa-arrow-up"></i></button><button class="sp-mini" data-act="sec-down" data-i="${i}" ${i === F.content.sections.length - 1 ? 'disabled' : ''} title="Move down"><i class="fas fa-arrow-down"></i></button><button class="sp-mini del" data-act="sec-del" data-i="${i}" title="Remove"><i class="fas fa-trash"></i></button></div></div>
    <div class="sp-grid2" style="margin-bottom:10px"><div class="sp-f"><label>Type</label><select data-sec-kind="${i}">${Object.entries(SECTION_KINDS).map(([k, v]) => `<option value="${k}" ${s.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>
    <div class="sp-f"><label>H2 Heading</label><input type="text" data-sec-heading="${i}" value="${A(s.heading)}"></div></div>
    ${rteMarkup('s' + i)}</div>`).join('') : '<div class="sp-empty">No content sections yet. Add a section above.</div>';
  F.content.sections.forEach((s, i) => initRte($(`[data-rte="s${i}"]`), s.html, (h) => { F.content.sections[i].html = h; dirty(); refreshAside(); }));
  $('#spFaqs').innerHTML = F.faqs.length ? F.faqs.map((q, i) => `<div class="sp-item"><div class="sp-item-h"><span>FAQ ${i + 1}</span><div class="ctl"><button class="sp-mini" data-act="faq-up" data-i="${i}" ${i === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up"></i></button><button class="sp-mini" data-act="faq-down" data-i="${i}" ${i === F.faqs.length - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down"></i></button><button class="sp-mini del" data-act="faq-del" data-i="${i}"><i class="fas fa-trash"></i></button></div></div>
    <div class="sp-f" style="margin-bottom:10px"><label>Question</label><input type="text" data-faq-q="${i}" value="${A(q.q)}"></div><div class="sp-f"><label>Answer</label><textarea data-faq-a="${i}">${E(q.aText)}</textarea></div></div>`).join('') : '<div class="sp-empty">No FAQs yet. Add a few real, route-specific questions.</div>';
  $('#spLinks').innerHTML = F.content.internalLinks.length ? F.content.internalLinks.map((l, i) => `<div class="sp-item"><div class="sp-item-h"><span>Link ${i + 1}</span><div class="ctl"><button class="sp-mini" data-act="link-up" data-i="${i}" ${i === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up"></i></button><button class="sp-mini" data-act="link-down" data-i="${i}" ${i === F.content.internalLinks.length - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down"></i></button><button class="sp-mini del" data-act="link-del" data-i="${i}"><i class="fas fa-trash"></i></button></div></div>
    <div class="sp-grid2"><div class="sp-f"><label>Link text</label><input type="text" data-link-l="${i}" value="${A(l.label)}"></div><div class="sp-f"><label>URL</label><input type="text" list="spLinkList" data-link-u="${i}" value="${A(l.url)}" placeholder="/routes/… or /blog/…"></div></div></div>`).join('') : '<div class="sp-empty">No internal links yet. Link to the return route, related routes and the blog guide.</div>';
  $('#spImages').innerHTML = F.images.length ? F.images.map((im, i) => `<div class="sp-item"><div class="sp-item-h"><span>Image ${i + 1}</span><div class="ctl"><button class="sp-mini" data-act="img-up" data-i="${i}" ${i === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up"></i></button><button class="sp-mini" data-act="img-down" data-i="${i}" ${i === F.images.length - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down"></i></button><button class="sp-mini del" data-act="img-del" data-i="${i}"><i class="fas fa-trash"></i></button></div></div>
    <div class="sp-grid2"><div class="sp-f sp-full"><label>Image URL</label><input type="text" data-img-u="${i}" value="${A(im.url)}"></div><div class="sp-f"><label>Alt text <span class="req">*</span></label><input type="text" data-img-a="${i}" value="${A(im.alt)}"></div><div class="sp-f"><label>Caption (optional)</label><input type="text" data-img-c="${i}" value="${A(im.caption)}"></div></div></div>`).join('') : '<div class="sp-empty">No images added.</div>';
  const dl = $('#spLinkList'); if (dl) dl.innerHTML = [...S.docs.filter(d => d.status === 'published').map(d => [pagePath(d), `${d.fromCity} to ${d.toCity}`]), ...S.existing.routes.map(r => [r.path, r.title])].slice(0, 700).map(([u, l]) => `<option value="${A(u)}">${E(l)}</option>`).join('');
}

const dirty = () => { S.dirty = true; };
function updateCounters() {
  const set = (p, min, max) => { const el = $(`[data-cnt="${p}"]`); if (!el) return; const n = (getPath(S.F, p) || '').length; el.textContent = `${n} chars`; el.className = 'cnt ' + (n >= min && n <= max ? 'ok' : n ? 'bad' : ''); };
  set('metaTitle', 30, 60); set('metaDescription', 70, 160);
}
function currentDoc() {
  const d = normalizeDoc(collectRaw());
  return { ...d, id: S.editing?.id ?? '(new)', source: S.editing?.source || 'managed', legacyPath: S.editing?.legacyPath, previousSlugs: S.editing?.previousSlugs || [] };
}
const refreshAside = debounce(() => {
  if (S.view !== 'form' || !$('#spChecks')) return;
  updateCounters();
  const d = currentDoc();
  $('#spPubUrl').textContent = d.slug ? publicUrl(d) : SITE.origin + '/…';
  const t = d.metaTitle || d.title || 'Page title', desc = d.metaDescription || 'Add a meta description to control how this page appears in search results.';
  $('#spSerpU').textContent = `www.mokshtravel.com › ${d.slug || '…'}`;
  $('#spSerpT').textContent = t.length > 60 ? t.slice(0, 58) + '…' : t;
  $('#spSerpD').textContent = desc.length > 160 ? desc.slice(0, 157) + '…' : desc;
  const others = S.docs.filter(x => String(x.id) !== String(S.editing?.id));
  const checks = qualityChecks(d, { others, legacyPairs: S.existing.routes.map(r => ({ from: r.fromCity, to: r.toCity, url: r.path })) });
  const empty = S.F.content.sections.filter(s => s.heading && !htmlToText(s.html)).length;
  if (empty) checks.unshift({ level: 'warn', msg: `${empty} section(s) have a heading but no content and will not be published.` });
  const ic = { ok: 'fa-circle-check', warn: 'fa-triangle-exclamation', info: 'fa-circle-info' };
  $('#spChecks').innerHTML = checks.map(c => `<li class="${c.level}"><i class="fas ${ic[c.level]}"></i><span>${E(c.msg)}</span></li>`).join('');
  try { $('#spJsonLd').textContent = d.fromCity && d.toCity ? JSON.stringify(buildJsonLd(d), null, 2) : 'Enter From City and To City to generate JSON-LD.'; } catch (e) { }
}, 250);

function setVal(path, val) { setPath(S.F, path, val); const el = $(`[data-f="${path}"]`); if (el) el.value = val; }
function autoFill(changed) {
  const F = S.F, t = S.touched;
  if (changed === 'fromCity' || changed === 'toCity') {
    if (!t.has('title')) setVal('title', suggestTitle(F.fromCity, F.toCity));
    if (!t.has('h1')) setVal('h1', F.fromCity && F.toCity ? `${F.fromCity} to ${F.toCity} Taxi Service` : '');
    if (!t.has('focusKeyword')) setVal('focusKeyword', F.fromCity && F.toCity ? `${F.fromCity} to ${F.toCity} taxi`.toLowerCase() : '');
  }
  if (['fromCity', 'toCity', 'title'].includes(changed)) {
    if (!t.has('metaTitle')) setVal('metaTitle', F.title);
    if (!S.editing && !t.has('slug')) setVal('slug', slugFromTitle(F.title));
  }
}
async function slugConflict(slug) {
  const mine = S.editing?.id;
  if (S.docs.some(d => d.slug === slug && String(d.id) !== String(mine))) return true;
  if (S.docs.some(d => (d.previousSlugs || []).includes(slug) && String(d.id) !== String(mine))) return true;
  try { const l = await getDoc(doc(db, LOCKS, slug)); if (l.exists() && String(l.data().pageId) !== String(mine)) return true; } catch (e) { /* tx re-checks */ }
  return false;
}
function showErrors(errors, extra = []) {
  $$('.sp-f.has-err').forEach(x => x.classList.remove('has-err')); $$('[data-err]').forEach(x => x.textContent = '');
  const box = $('#spFormErrors'); const list = [...Object.values(errors), ...extra];
  if (!list.length) { box.style.display = 'none'; return; }
  for (const [k, v] of Object.entries(errors)) { const e = $(`[data-err="${k}"]`); if (e) { e.textContent = v; e.closest('.sp-f')?.classList.add('has-err'); } }
  box.style.display = 'flex'; box.innerHTML = `<i class="fas fa-triangle-exclamation"></i><div><b>Please fix the following:</b><ul style="margin:6px 0 0 18px">${list.map(x => `<li>${E(x)}</li>`).join('')}</ul></div>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function openForm(id) {
  S.view = 'form'; S.dirty = false; S.saving = false;
  root.innerHTML = `<div class="sp-state" style="padding:50px;text-align:center;color:#68748a"><span class="sp-spin"></span>Loading…</div>`;
  S.editing = null;
  if (id != null) {
    try {
      const snap = await getDoc(doc(db, COL, String(id)));          // always read the actual saved record
      if (!snap.exists()) { toast('This SEO page no longer exists.', 'error'); await loadAll(true); return backToList(); }
      S.editing = { ...snap.data(), _docId: snap.id };
    } catch (e) { toast('Could not load the page: ' + fbError(e), 'error'); return backToList(); }
    S.F = toForm(S.editing); S.touched = new Set(['title', 'slug', 'h1', 'metaTitle', 'focusKeyword']);
  } else { S.F = blank(); S.touched = new Set(); if (!S.loaded) await loadAll(); }
  root.innerHTML = formHtml(); renderRepeaters(); refreshAside(); updateCounters(); bindForm();
  window.scrollTo?.(0, 0); document.querySelector('.main')?.scrollTo?.(0, 0);
}
async function backToList(force) {
  if (!force && S.dirty && !(await confirmBox({ title: 'Discard changes?', message: 'You have unsaved changes. Leave without saving?', okLabel: 'Discard', danger: true }))) return;
  S.view = 'list'; S.dirty = false; S.editing = null; RTE.clear(); mountList(); renderList();
}

function bindForm() {
  root.oninput = (e) => {
    const t = e.target;
    if (t.dataset.f) {
      const p = t.dataset.f; let v = t.value; setPath(S.F, p, v); dirty();
      if (['title', 'slug', 'h1', 'metaTitle', 'focusKeyword'].includes(p) && e.isTrusted) S.touched.add(p);
      if (['fromCity', 'toCity', 'title'].includes(p)) autoFill(p);
      if (p === 'status') {/* handled on change */}
    } else if (t.dataset.secHeading != null) S.F.content.sections[+t.dataset.secHeading].heading = t.value;
    else if (t.dataset.faqQ != null) S.F.faqs[+t.dataset.faqQ].q = t.value;
    else if (t.dataset.faqA != null) S.F.faqs[+t.dataset.faqA].aText = t.value;
    else if (t.dataset.linkL != null) S.F.content.internalLinks[+t.dataset.linkL].label = t.value;
    else if (t.dataset.linkU != null) S.F.content.internalLinks[+t.dataset.linkU].url = t.value;
    else if (t.dataset.imgU != null) S.F.images[+t.dataset.imgU].url = t.value;
    else if (t.dataset.imgA != null) S.F.images[+t.dataset.imgA].alt = t.value;
    else if (t.dataset.imgC != null) S.F.images[+t.dataset.imgC].caption = t.value;
    else return;
    dirty(); refreshAside();
  };
  root.onchange = (e) => {
    const t = e.target;
    if (t.dataset.secKind != null) { S.F.content.sections[+t.dataset.secKind].kind = t.value; dirty(); }
    else if (t.dataset.schema) { S.F.schemaData[t.dataset.schema] = t.checked; dirty(); refreshAside(); }
    else if (t.dataset.f === 'status') { S.F.status = t.value; dirty(); }
    else if (t.dataset.f === 'slug') {
      t.value = S.F.slug = slugFromTitle(t.value) === '' && !t.value ? '' : t.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
      slugCheck();
    }
    refreshAside();
  };
  root.onclick = onFormClick;
  $('#spFile').onchange = onFilePicked;
}
const slugCheck = async () => {
  const s = S.F.slug; const e = $('[data-err="slug"]'); if (!e) return;
  const bad = validateSlug(s, S.editing?.source === 'legacy-import' ? null : S.existing.reserved);
  e.textContent = bad || ''; e.closest('.sp-f')?.classList.toggle('has-err', !!bad);
  if (!bad && s && await slugConflict(s)) { e.textContent = 'This slug is already used by another SEO page.'; e.closest('.sp-f')?.classList.add('has-err'); }
};
const mv = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
let uploadTarget = null;
async function onFormClick(e) {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act, i = +b.dataset.i, F = S.F;
  const rerender = () => { syncEditors(); renderRepeaters(); dirty(); refreshAside(); };
  if (a === 'cancel') return backToList();
  if (a === 'slug-auto') { setVal('slug', slugFromTitle(F.title || suggestTitle(F.fromCity, F.toCity))); S.touched.add('slug'); slugCheck(); dirty(); return refreshAside(); }
  if (a === 'sec-add') { syncEditors(); const k = $('#spNewKind').value; F.content.sections.push({ kind: k, heading: SECTION_KINDS[k].label === 'General content' ? '' : SECTION_KINDS[k].label, html: '' }); return rerender(); }
  if (a === 'sec-up' || a === 'sec-down') { syncEditors(); mv(F.content.sections, i, a === 'sec-up' ? -1 : 1); return rerender(); }
  if (a === 'sec-del') { syncEditors(); const s = F.content.sections[i]; if (htmlToText(s.html) && !(await confirmBox({ title: 'Remove section?', message: `Remove “${E(s.heading || 'Untitled')}” and its content?`, okLabel: 'Remove', danger: true }))) return; F.content.sections.splice(i, 1); return rerender(); }
  if (a === 'faq-add') { F.faqs.push({ q: '', aText: '' }); return rerender(); }
  if (a === 'faq-up' || a === 'faq-down') { mv(F.faqs, i, a === 'faq-up' ? -1 : 1); return rerender(); }
  if (a === 'faq-del') { F.faqs.splice(i, 1); return rerender(); }
  if (a === 'link-add') { F.content.internalLinks.push({ label: '', url: '' }); return rerender(); }
  if (a === 'link-up' || a === 'link-down') { mv(F.content.internalLinks, i, a === 'link-up' ? -1 : 1); return rerender(); }
  if (a === 'link-del') { F.content.internalLinks.splice(i, 1); return rerender(); }
  if (a === 'img-add') { F.images.push({ url: '', alt: '', caption: '' }); return rerender(); }
  if (a === 'img-up' || a === 'img-down') { mv(F.images, i, a === 'img-up' ? -1 : 1); return rerender(); }
  if (a === 'img-del') { F.images.splice(i, 1); return rerender(); }
  if (a === 'img-upload') { uploadTarget = 'gallery'; return $('#spFile').click(); }
  if (a === 'upload-og') { uploadTarget = 'og.image'; return $('#spFile').click(); }
  if (a === 'upload-tw') { uploadTarget = 'twitter.image'; return $('#spFile').click(); }
  if (a === 'preview') return openPreview();
  if (a === 'save-draft') return save('draft');
  if (a === 'publish') return save('published');
  if (a === 'archive') return save('archived');
}
async function onFilePicked(e) {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toast('Please choose a JPEG, PNG or WebP image.', 'error');
  if (file.size > 3 * 1024 * 1024) return toast('Image is larger than 3 MB. Please compress it first.', 'error');
  toast('Uploading image…');
  try {
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js');
    const r = ref(getStorage(), `seo-pages/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`);
    await uploadBytes(r, file, { contentType: file.type });
    const url = await getDownloadURL(r);
    syncEditors();
    if (uploadTarget === 'gallery') { S.F.images.push({ url, alt: '', caption: '' }); renderRepeaters(); }
    else { setVal(uploadTarget, url); }
    dirty(); refreshAside(); toast('Image uploaded. Add alt text for it.', 'success');
  } catch (err) { console.error(err); toast('Upload failed: ' + fbError(err) + ' (Firebase Storage must be enabled and its rules deployed – see the README).', 'error'); }
}
function openPreview() {
  syncEditors(); const d = currentDoc();
  if (!d.fromCity || !d.toCity) return toast('Enter From City and To City first.', 'error');
  let html = renderSeoPage({ ...d, slug: d.slug || 'preview' }, { preview: true, base: location.origin + '/' }).replace('<script async src="/js/analytics.js"></script>', '');
  const m = modal({ title: `Preview – ${E(d.fromCity)} → ${E(d.toCity)} <span style="font-weight:500;color:#68748a;font-size:12px">(unsaved preview, not indexed)</span>`, cls: 'full',
    body: `<div style="display:flex;gap:8px;margin:-6px 0 10px"><button class="sp-btn sm" data-v="d">Desktop</button><button class="sp-btn sm" data-v="m">Mobile</button></div>`, footer: '' });
  const bd = $('.sp-modal-b', m.el); bd.style.cssText = 'flex:1;display:flex;flex-direction:column;padding:12px 16px;min-height:0';
  const fr = document.createElement('iframe'); fr.className = 'sp-frame'; fr.setAttribute('sandbox', 'allow-scripts allow-popups'); fr.srcdoc = html; bd.appendChild(fr);
  $$('[data-v]', bd).forEach(btn => btn.onclick = () => fr.classList.toggle('mobile', btn.dataset.v === 'm'));
}

async function save(target) {
  if (S.saving) return;
  syncEditors();
  const legacy = S.editing?.source === 'legacy-import';
  const raw = collectRaw(); if (target) raw.status = target;
  const data = normalizeDoc(raw);
  if (legacy) data.slug = S.editing.slug;
  const { errors } = validateDoc(data, { extraReserved: legacy ? null : S.existing.reserved });
  if (legacy) { delete errors.content; delete errors.h1; delete errors.metaDescription; }
  if (!errors.slug && data.slug && await slugConflict(data.slug)) errors.slug = 'This slug is already used by another SEO page.';
  const empty = S.F.content.sections.filter(s => !htmlToText(s.html) && !/<img/i.test(s.html)).length;
  showErrors(errors, []);
  if (Object.keys(errors).length) return toast('Please fix the highlighted problems.', 'error');
  if (S.editing && !legacy && data.slug !== S.editing.slug && S.editing.status === 'published' &&
    !(await confirmBox({ title: 'Change the live URL?', okLabel: 'Change URL', message: `<p>This page is published at <code>/${E(S.editing.slug)}</code>. The new URL will be <code>/${E(data.slug)}</code>.</p><p>The old address will show a “page moved” notice that points to the new URL (GitHub Pages cannot send a true 301 redirect). Continue?</p>` }))) return;
  if (S.editing?.status === 'published' && data.status !== 'published' &&
    !(await confirmBox({ title: data.status === 'archived' ? 'Archive this page?' : 'Unpublish this page?', okLabel: 'Yes, continue', danger: true, message: '<p>The public page and its sitemap entry will be removed the next time the site build runs.</p>' }))) return;
  S.saving = true; $$('.sp-sticky-bar button').forEach(x => x.disabled = true);
  try {
    let id = S.editing?.id;
    if (S.editing) await updatePage(id, data); else id = await createPage(data);
    const snap = await getDoc(doc(db, COL, String(id)));
    const fresh = { ...snap.data(), _docId: snap.id }, ix = S.docs.findIndex(x => String(x.id) === String(id));
    if (ix >= 0) S.docs[ix] = fresh; else S.docs.push(fresh);
    S.dirty = false; S.saving = false;
    toast(data.status === 'published' ? (empty ? 'Saved (empty sections were skipped). ' : '') + 'Saved & published. The live page appears after the next site build (≈10 min).' : data.status === 'archived' ? 'Page archived.' : 'Draft saved.', 'success');
    await backToList(true);
  } catch (err) {
    console.error(err); S.saving = false; $$('.sp-sticky-bar button').forEach(x => x.disabled = false);
    if (err.slugTaken) { showErrors({ slug: err.message }); } else toast('Save failed: ' + fbError(err), 'error');
  }
}

// ───────────── import existing pages ─────────────
async function openImport() {
  if (!S.loaded) await loadAll();
  await loadExisting();
  const have = new Set(S.docs.map(d => d.slug)), haveUrl = new Set(S.docs.map(d => pagePath(d)));
  const rows = S.existing.routes.map(r => {
    let st = 'new', why = '';
    if (!r.fromCity || !r.toCity) { st = 'invalid'; why = 'No city pair found'; }
    else if (have.has(r.slug) || haveUrl.has(r.path)) { st = 'duplicate'; why = 'Already in SEO Pages'; }
    return { ...r, st, why };
  });
  const cnt = (s) => rows.filter(r => r.st === s).length;
  if (!rows.length) return toast('No existing route pages were found (seo-existing-index.json is missing or empty). Run the “SEO pages” GitHub workflow once.', 'error');
  const m = modal({ title: 'Import existing route pages', cls: 'wide',
    body: `<div class="sp-banner"><i class="fas fa-shield-halved"></i><div>This only creates <b>database records</b> that mirror your current pages, so you can see and manage their titles and slugs here. <b>No page file is changed, overwritten or deleted</b>, and imported pages stay at their current URLs.</div></div>
    <div class="sp-imp-sum"><span><b>${cnt('new')}</b> new</span><span><b>${cnt('duplicate')}</b> already imported (skipped)</span><span><b>${cnt('invalid')}</b> invalid (skipped)</span></div>
    <div class="sp-controls" style="padding:0 0 10px;border:0"><label>Filter: <input id="spImpQ" placeholder="city or slug"></label><label><input type="checkbox" id="spImpAll" checked style="min-width:0"> Select all new</label></div>
    <div class="sp-wrap" style="max-height:340px;overflow:auto"><table class="sp-table" style="min-width:640px"><thead><tr><th></th><th>From</th><th>To</th><th>Title</th><th>Existing URL</th><th>Result</th></tr></thead><tbody id="spImpBody"></tbody></table></div>
    <div id="spImpProg" style="display:none"><div class="sp-progress"><i></i></div><div id="spImpMsg" style="font-size:12.5px"></div></div>`,
    footer: `<button class="sp-btn" data-a="x">Close</button><button class="sp-btn primary" data-a="go"><i class="fas fa-file-import"></i> Import selected</button>` });
  const body = $('#spImpBody', m.el), sel = new Set(rows.filter(r => r.st === 'new').map(r => r.slug));
  const draw = () => {
    const q = $('#spImpQ', m.el).value.toLowerCase();
    body.innerHTML = rows.filter(r => !q || `${r.fromCity} ${r.toCity} ${r.slug}`.toLowerCase().includes(q)).slice(0, 400).map(r => `<tr><td>${r.st === 'new' ? `<input type="checkbox" data-s="${A(r.slug)}" ${sel.has(r.slug) ? 'checked' : ''}>` : ''}</td><td>${E(r.fromCity)}</td><td>${E(r.toCity)}</td><td><div class="t-title" title="${A(r.title)}">${E(r.title)}</div></td><td class="t-slug">${E(r.path)}</td><td>${r.st === 'new' ? '<span class="sp-badge published">Ready</span>' : `<span class="sp-badge archived">${E(r.why)}</span>`}</td></tr>`).join('');
  };
  draw();
  $('#spImpQ', m.el).oninput = debounce(draw, 150);
  $('#spImpAll', m.el).onchange = (e) => { sel.clear(); if (e.target.checked) rows.filter(r => r.st === 'new').forEach(r => sel.add(r.slug)); draw(); };
  body.onchange = (e) => { const s = e.target.dataset.s; if (!s) return; e.target.checked ? sel.add(s) : sel.delete(s); };
  $('[data-a=x]', m.el).onclick = () => m.close();
  $('[data-a=go]', m.el).onclick = async (ev) => {
    const pick = rows.filter(r => r.st === 'new' && sel.has(r.slug)); if (!pick.length) return toast('Nothing selected.', 'error');
    ev.target.disabled = true; $('#spImpProg', m.el).style.display = 'block';
    const res = await importRows(pick, (done, total) => { $('.sp-progress i', m.el).style.width = Math.round(done / total * 100) + '%'; $('#spImpMsg', m.el).textContent = `Imported ${done} of ${total}…`; });
    $('#spImpMsg', m.el).innerHTML = `<b>Done.</b> Imported: ${res.ok} · Skipped (duplicates): ${cnt('duplicate') + (rows.filter(r => r.st === 'new').length - pick.length)} · Invalid: ${cnt('invalid')} · Failed: ${res.failed.length}${res.failed.length ? '<br>' + res.failed.slice(0, 5).map(f => E(f)).join('<br>') : ''}`;
    await loadAll(true); toast(`Imported ${res.ok} page(s).`, res.failed.length ? 'error' : 'success');
  };
}
async function importRows(rows, progress) {
  const user = auth.currentUser, out = { ok: 0, failed: [] }; const CH = 100; let done = 0;
  for (let i = 0; i < rows.length; i += CH) {
    const part = rows.slice(i, i + CH);
    try {
      const start = await runTransaction(db, async (tx) => { const r = doc(db, META, 'counter'); const c = await tx.get(r); const n = c.exists() ? Number(c.data().next) || 1 : 1; tx.set(r, { next: n + part.length }); return n; });
      const batch = writeBatch(db);
      part.forEach((r, k) => {
        const id = start + k;
        batch.set(doc(db, COL, String(id)), {
          id, pageType: 'city-to-city-taxi', source: 'legacy-import', legacyPath: r.path, fromCity: r.fromCity, toCity: r.toCity, title: r.h1 || r.title, slug: r.slug, previousSlugs: [],
          status: 'published', metaTitle: r.title, metaDescription: r.metaDescription || '', focusKeyword: '', secondaryKeywords: [], canonicalUrl: r.canonicalUrl || '', robots: r.robots || ROBOTS_OPTIONS[0],
          og: { title: '', description: '', image: r.ogImage || '' }, twitter: { title: '', description: '', image: '' }, h1: r.h1 || '',
          content: { intro: '', routeInfo: {}, sections: [], internalLinks: [], cta: {} }, faqs: [], images: [], schemaData: { localBusiness: false, service: false, breadcrumb: false, faq: false },
          createdBy: user.uid, updatedBy: user.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), publishedAt: serverTimestamp()
        });
        batch.set(doc(db, LOCKS, r.slug), { pageId: id, slug: r.slug, createdAt: serverTimestamp() });
      });
      await batch.commit(); out.ok += part.length;
    } catch (e) { console.error(e); out.failed.push(`Batch ${i / CH + 1}: ${fbError(e)}`); }
    done += part.length; progress(done, rows.length);
  }
  return out;
}

// ───────────── wiring into the existing admin panel ─────────────
function enter() {
  if (!root) return;
  if (!root.dataset.mounted) { root.dataset.mounted = '1'; S.view = 'list'; mountList(); }
  if (S.view === 'list') { renderList(); loadAll(); }
}
if (root) {
  const orig = window.showPage;
  window.showPage = function (name, el) {
    orig && orig(name, el);
    if (name === 'seopages') {
      const t = document.getElementById('pageTitle'); if (t) t.textContent = 'SEO Pages';
      const c = document.getElementById('crumbCurrent'); if (c) c.textContent = 'SEO Pages';
      enter();
    }
  };
  watchAuthState((u) => { if (!u) { S.docs = []; S.loaded = false; S.view = 'list'; S.editing = null; root.innerHTML = ''; delete root.dataset.mounted; } });
  window.addEventListener('beforeunload', (e) => { if (S.view === 'form' && S.dirty) { e.preventDefault(); e.returnValue = ''; } });
}
