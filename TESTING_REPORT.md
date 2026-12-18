# Testing report

**Method.** Real headless Chromium (Playwright) against your actual `MT_admin_panel.html` and generated pages, served over HTTP.
The Firebase CDN modules were replaced by an in-memory/localStorage mock (`scripts/seo/tests/mock_firebase.py`) because the
test environment has no internet access. The generator was run on the data the browser test created.
Re-run: `python3 scripts/seo/tests/admin_test.py` and `public_test.py` (needs Playwright + the mock).

## Admin panel – 39/39 checks passed
Existing login (wrong password rejected / correct works) · existing Blogs page still opens · existing sidebar unchanged, **SEO Pages** added ·
SEO Pages opens without reload · empty state · auto title/slug/public URL · validation blocks empty/thin publish · SEO checklist, Google preview, character counters ·
Preview Page renders the real page · Save Draft → table row (ID, slug, status) · duplicate slug prevented · reserved slug (`about`) prevented ·
Edit loads the saved record (incl. FAQs, links) · XSS payload (`<script>`, `onerror`, `javascript:`) stripped · Publish → status Published ·
delete confirmation (cancel keeps row; confirm deletes only that record) · import preview (257 new) and import (257 imported, total 258) · re-import detects duplicates ·
show 25/10, Next, page numbers, search by city and slug, sorting asc/desc, status filter · legacy record slug locked · existing logout · data persists after logout/login · no JavaScript errors.

## Generator & public page – 18/19 checks passed (the 1 “fail” was an over-strict test, see note)
Title, meta description, canonical, robots, Open Graph · exactly one H1, several H2 · JSON-LD parses (LocalBusiness/TaxiService, Service, BreadcrumbList, FAQPage), no ratings/reviews ·
existing header and footer present · call/WhatsApp buttons · booking form and quote modal (pre-filled route) work · FAQ and internal link rendered · injected script absent ·
no JS errors · 390 px mobile layout has no horizontal scroll.
*Note:* the heading-order check also counted the site’s existing footer `h4`s; the page body hierarchy (H1 → H2 → H3) is correct.

Generator lifecycle (Node, fixtures): create → file + sitemap entry ✔ · second run unchanged (idempotent, no commit churn) ✔ · slug change → “page moved” stub ✔ ·
unpublish/delete → files removed, sitemap block emptied ✔ · existing 306 sitemap entries byte-identical ✔ · slug equal to existing page (`about`) skipped ✔ ·
thin page skipped ✔ · imported legacy records never regenerated ✔.

## NOT tested (needs your live accounts – please verify after setup)
* Real Firestore **security rules** (use Firebase Console → Rules Playground: an unauthenticated write to `seoPages` must be denied; a read of a draft must be denied; a read of a published page must be allowed).
* Real Firebase Storage upload, real Google login, the GitHub Action run and the GitHub Pages deployment after the bot commit, Google Search Console / Rich Results validation of the live URL.
* Tablet-size layout was not screenshot-tested separately (responsive CSS breakpoints at 1100 px and 700 px).

Screenshots: `docs/`.
