# Moksh Travel – SEO Pages Management System

Admin Panel → **SEO Pages** lets you create, edit, publish and delete city-to-city taxi route pages.
Published pages become real, crawlable static HTML pages at `https://www.mokshtravel.com/<slug>` and are
added to `sitemap.xml` automatically.

## What I found in your project (before changing anything)

| Item | Finding |
|---|---|
| Hosting | **GitHub Pages** (`CNAME` = www.mokshtravel.com, repo `AKSHAT01725/mokshtravel`, branch `main`). Purely static – no server. |
| Admin | One file, `MT_admin_panel.html`, Firebase email/password login, module script, light-blue theme. |
| Database | Firestore project `moksh-tours-and-travel-e29ab` (existing config reused, nothing replaced). Blogs are stored in `siteContent/blogCards`. |
| Public pages | 257 existing pages in `/routes/` (+44 duplicates of `*-to-*-taxi` at the site root), blog in `/blog/`, `sitemap.xml` has 306 URLs. |

Because GitHub Pages cannot run server code, a Firestore record can’t become a page by itself. The chosen architecture:

```
Admin panel ──save──▶ Firestore (seoPages)
                         │  (public read allowed ONLY for status = "published")
GitHub Action (every 10 min / "Run workflow") ──▶ scripts/seo/build-seo-pages.mjs
        ├─ writes  <slug>.html  (static, server-rendered HTML, same header/footer/booking widgets as your route pages)
        ├─ updates sitemap.xml  (only inside a clearly marked block)
        ├─ writes "page moved" stubs for old slugs, removes pages that were unpublished/archived/deleted
        └─ commits to main  ──▶ GitHub Pages deploys
```
No secrets/service-account keys are needed anywhere. Nothing private is in frontend code (the Firebase web config was already public).

## One-time setup (required – about 10 minutes)

1. **Upload the files.** Copy the project (or just the new/changed files listed in `CHANGES.md`) into your GitHub repo and push to `main`.
2. **Firestore rules** – Firebase Console → Firestore Database → Rules. Open `firebase/firestore-seo-pages.rules`,
   paste the helper function and the three `match` blocks **inside your existing** `match /databases/{database}/documents { … }`,
   replace `REPLACE_WITH_YOUR_ADMIN_EMAIL` with the e-mail you use to sign in to the admin panel, click **Publish**.
   (Do not replace your whole rules file – your bookings/blog rules must stay.)
3. **GitHub Actions permission** – GitHub repo → Settings → Actions → General → *Workflow permissions* → **Read and write permissions** → Save.
4. **First run** – GitHub repo → Actions → **SEO pages** → *Run workflow*. It creates `seo-existing-index.json` (needed by the import tool) and adds the empty managed block to `sitemap.xml`.
5. *(Optional, only for image upload buttons)* Firebase Console → Storage → *Get started* (this may require the Blaze plan), then add `firebase/storage-seo-pages.rules` to the Storage rules. Without Storage you can still paste image URLs (e.g. `/udaipur.webp`).
6. Open `https://www.mokshtravel.com/MT_admin_panel.html`, sign in, click **SEO Pages**.

## Daily use

* **+ Add SEO Page** → enter From/To city. Title, H1, slug and focus keyword are suggested automatically (all editable).
* Fill meta description, content sections (H2 + rich text with H3), FAQs, internal links, images (with alt text), CTA, schema options.
* **Preview Page** shows the exact HTML that will be published (desktop/mobile). **Save Draft** keeps it private. **Publish** / **Update** makes it public.
* Within ~10 minutes the page and sitemap entry appear. For instant publishing click *Run workflow* (link is shown in the admin banner).
* **Archive**, setting status to Draft, or **Delete** removes the public page and sitemap entry on the next build.
* Changing the slug of a published page leaves a small “page moved” page at the old URL (noindex + canonical + instant redirect to the new URL).
* **Import Existing Pages** – previews your 257 current `/routes/` pages and creates database records so they appear in the table. It does **not** touch any HTML file.

## Safety guarantees built in

* The generator only ever writes/deletes files it created itself (tracked in `scripts/seo/manifest.json`). If a slug equals an existing file/folder (`about`, `routes`, `blog`, `index` …) it is rejected in the admin **and** skipped by the generator.
* Slug uniqueness is enforced by the database (`seoSlugs/<slug>` lock document created in the same transaction as the page) – not just by JavaScript.
* All rich text is sanitised (allow-list) when saved and again when pages are generated; scripts, iframes, event handlers, `javascript:` links are removed.
* Pages with under ~80 words of content cannot be published (no thin pages).
* Safety brake: the generator refuses to remove more than 25 generated pages in one run unless you tick *force*.
* Drafts/archived pages are never readable by the public (Firestore rules) and never in the sitemap. `noindex` pages and pages whose canonical points elsewhere are also kept out of the sitemap.
* Existing sitemap URLs are never edited – only the block between `SEO-PAGES:START/END` is rewritten.

## Known limitations (please read)

1. **No real HTTP 301 on GitHub Pages.** Old slugs get a “page moved” stub (meta-refresh, canonical, noindex). For true 301s you would need Cloudflare/Netlify/Firebase Hosting in front of the site.
2. **Imported (legacy) pages are mirrors.** Their live HTML stays exactly as is; editing the record in the admin does not change the live page (the slug is locked). To manage a route from the admin, create a new page (different slug) and later retire the old file yourself – the editor warns when a page for the same route already exists, to avoid duplicate content.
3. **Publishing is not instant** (≤10 min, GitHub can delay scheduled runs; scheduled workflows are paused by GitHub after 60 days with no repository activity – the generator’s commits count as activity only when something changes, so run it manually once in a while or push any commit).
4. Verify once that the bot’s commit triggers a GitHub Pages deployment (Actions → “pages build and deployment”). If it does not, create a fine-grained Personal Access Token (Contents: read/write), store it as repo secret `PAT_TOKEN` and use it in the `actions/checkout` step (`token: ${{ secrets.PAT_TOKEN }}`).
5. The admin list loads all records once (one Firestore read per record) and filters/sorts/paginates in the browser. This is fast and cheap for a few thousand pages; beyond ~5,000 pages switch to server-side pagination.
6. Generated pages deliberately do **not** include the “4.9/5 rating” badge that the hand-made pages show, to avoid repeating an unverified rating claim; header, footer, branding, call/WhatsApp/booking widgets are identical to your route pages. The site’s own footer uses `h4` headings after `h2`; that is part of your existing footer.
7. Admin access = the e-mail allow-list in the Firestore rules. (Your existing login accepts any Firebase Authentication user; the rules decide who may write SEO data.)
