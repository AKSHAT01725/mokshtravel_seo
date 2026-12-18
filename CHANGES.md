# Files created / modified

## Modified (existing files – minimal, additive edits)
| File | Change |
|---|---|
| `MT_admin_panel.html` | +1 stylesheet link; +1 sidebar item **SEO Pages** (between Blogs and Settings); +1 empty `<div id="page-seopages">`; `goToPage` index map updated (`seopages:11, settings:12`) because a nav item was inserted; +1 `<script type="module" src="js/seo-admin.js">`. Nothing else changed. |
| `js/firebase-config.js` | One line: `export { auth }` → `export { auth, db, app }` (re-uses the existing Firebase app). |

## New
| File | Purpose |
|---|---|
| `js/seo-admin.js` | Admin module: table, search, sort, pagination, editor, rich-text editor, FAQ/link/image editors, preview, import, Firestore transactions |
| `css/seo-admin.css` | Admin styles for the module (light/blue) |
| `js/seo-sanitize.js` | HTML sanitiser shared by admin + generator |
| `js/seo-core.js` | Slugs, validation, JSON-LD, SEO checks (shared) |
| `js/seo-render.js`, `js/seo-shell.js` | Page renderer shared by admin “Preview” and the generator; shell derived from your existing route pages |
| `css/seo-page.css` | Small stylesheet for generated pages (rich-text styling, H2 styled like existing H3) |
| `scripts/seo/build-seo-pages.mjs` | Generator (Firestore → static pages + sitemap + cleanup) |
| `scripts/seo/scan-existing.mjs` | Builds `seo-existing-index.json` (reserved names + existing route metadata for import) |
| `scripts/seo/manifest.json` | List of files the generator owns (starts empty) |
| `scripts/seo/tests/*` | Browser test scripts + Firebase mocks used for the testing report |
| `.github/workflows/seo-pages.yml` | Runs the generator every 10 min / on demand and commits changes |
| `firebase/firestore-seo-pages.rules`, `firebase/storage-seo-pages.rules` | Security rules to merge |
| `seo-existing-index.json` | Generated index of existing pages (refreshed by the workflow) |
| `SEO_PAGES_README.md`, `CHANGES.md`, `TESTING_REPORT.md`, `docs/*.png` | Documentation |

No existing page, image, asset, `sitemap.xml`, `robots.txt` or CSS file was modified or removed. (`sitemap.xml` is only touched by the workflow, inside its marked block.)
