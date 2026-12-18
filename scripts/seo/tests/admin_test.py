import json, re, sys
from playwright.sync_api import sync_playwright
from mock_firebase import MOCKS
BASE='http://localhost:8765'
res=[]
def chk(name, cond, extra=''):
    res.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ')+name+(' — '+str(extra) if extra and not cond else ''))

def route(r):
    u=r.request.url
    if u.startswith('https://www.gstatic.com/firebasejs/10.12.0/'):
        f=u.rsplit('/',1)[1]
        return r.fulfill(status=200, content_type='application/javascript', body=MOCKS[f])
    if u.startswith('http://localhost'): return r.continue_()
    return r.fulfill(status=200, body='', content_type='text/css' if u.endswith('.css') or 'css' in u else 'text/javascript')

with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1360,'height':900}); pg=ctx.new_page()
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    ctx.route('**/*', route)
    pg.goto(BASE+'/MT_admin_panel.html'); pg.wait_for_selector('#loginScreen')
    # existing login: wrong password
    pg.fill('#loginEmail','admin@x.com'); pg.fill('#loginPass','nope'); pg.click('#loginBtn')
    pg.wait_for_selector('#loginError', state='visible'); chk('existing login: wrong password rejected', 'Invalid' in pg.inner_text('#loginError'))
    pg.fill('#loginPass','correct'); pg.click('#loginBtn'); pg.wait_for_selector('#adminApp', state='visible')
    chk('existing login works', pg.is_visible('#adminApp'))
    # existing nav still works (Blogs) and SEO sidebar item exists
    pg.click("text=Blogs"); chk('existing Blogs page still opens', pg.is_visible('#page-blogs'))
    nav=pg.locator(".nav-item", has_text="SEO Pages"); chk('SEO Pages sidebar item present', nav.count()==1)
    items=[t.strip() for t in pg.locator('.nav-item').all_inner_texts()]; print('  sidebar:', [re.sub(r'\s+\d+$','',i) for i in items])
    nav.click(); pg.wait_for_selector('#spAdd')
    chk('SEO Pages screen opens', pg.is_visible('#page-seopages') and pg.inner_text('#pageTitle')=='SEO Pages')
    chk('empty state shown', 'No SEO pages yet' in pg.inner_text('#spBody'))
    pg.screenshot(path='shot_list_empty.png')
    # ---- add page
    pg.click('#spAdd'); pg.wait_for_selector('[data-f=fromCity]')
    pg.fill('[data-f=fromCity]','Ahmedabad'); pg.fill('[data-f=toCity]','Vadodara')
    chk('auto title', pg.input_value('[data-f=title]')=='Ahmedabad to Vadodara Taxi Service | One Way & Round Trip Cab', pg.input_value('[data-f=title]'))
    chk('auto slug from title', pg.input_value('[data-f=slug]')=='ahmedabad-to-vadodara-taxi-service', pg.input_value('[data-f=slug]'))
    pg.wait_for_timeout(500)
    chk('public url preview', 'https://www.mokshtravel.com/ahmedabad-to-vadodara-taxi-service' in pg.inner_text('#spPubUrl'))
    # validation: publish without description/content
    pg.click('[data-act=publish]'); pg.wait_for_selector('#spFormErrors', state='visible')
    chk('validation blocks thin/empty publish', 'Meta description is required' in pg.inner_text('#spFormErrors'))
    pg.fill('[data-f=metaDescription]','Book an Ahmedabad to Vadodara taxi with Moksh Travel. One-way and round-trip cabs for business, airport and family trips. Call for fare.')
    long=' '.join(f'Route detail sentence {i} about the Ahmedabad Vadodara expressway drive and pickup planning.' for i in range(25))
    body=pg.locator('[data-rte=s0] .sp-rte-body'); body.click(); pg.keyboard.insert_text(long)
    pg.locator('[data-rte=s1] .sp-rte-body').click(); pg.keyboard.insert_text('Private cab service with direct pickup and drop.')
    # XSS attempt through source editor
    pg.click('[data-rte=s1] [data-cmd=src]'); pg.fill('[data-rte=s1] .sp-rte-src','<p>Safe text</p><script>window.__xss=1</script><img src=x onerror="window.__xss=2"><a href="javascript:alert(1)">bad</a>')
    pg.click('[data-rte=s1] [data-cmd=src]')
    pg.click('[data-act=faq-add]'); pg.fill('[data-faq-q="0"]','How long is the trip?'); pg.fill('[data-faq-a="0"]','About 2 hours depending on traffic.')
    pg.click('[data-act=link-add]'); pg.fill('[data-link-l="0"]','Vadodara to Ahmedabad'); pg.fill('[data-link-u="0"]','/routes/vadodara-ahmedabad-taxi-service')
    pg.wait_for_timeout(500)
    chk('checklist renders', pg.locator('#spChecks li').count()>5)
    chk('serp preview', 'Ahmedabad to Vadodara' in pg.inner_text('#spSerpT'))
    chk('char counters', 'chars' in pg.inner_text('[data-cnt=metaDescription]'))
    # preview
    pg.click('[data-act=preview]'); pg.wait_for_selector('iframe.sp-frame'); pg.wait_for_timeout(500)
    fr=pg.frame_locator('iframe.sp-frame'); chk('preview renders H1', 'Ahmedabad to Vadodara Taxi Service' in fr.locator('h1').inner_text())
    pg.click('.sp-modal .x')
    pg.screenshot(path='shot_form.png', full_page=False)
    pg.click('[data-act=save-draft]'); pg.wait_for_selector('#spBody tr td:nth-child(7)')
    chk('save draft -> row in list', pg.locator('#spBody tr').count()==1 and 'Draft' in pg.inner_text('#spBody'))
    chk('id/slug in row', pg.inner_text('#spBody tr td:nth-child(1)')=='1' and 'ahmedabad-to-vadodara-taxi-service' in pg.inner_text('#spBody'))
    # duplicate slug
    pg.click('#spAdd'); pg.wait_for_selector('[data-f=fromCity]'); pg.fill('[data-f=fromCity]','Ahmedabad'); pg.fill('[data-f=toCity]','Vadodara')
    pg.fill('[data-f=metaDescription]','x'); pg.click('[data-act=save-draft]'); pg.wait_for_selector('#spFormErrors', state='visible')
    chk('duplicate slug prevented', 'already used' in pg.inner_text('#spFormErrors'), pg.inner_text('#spFormErrors'))
    pg.fill('[data-f=slug]','about'); pg.dispatch_event('[data-f=slug]','change'); pg.click('[data-act=save-draft]'); pg.wait_for_timeout(300)
    chk('reserved slug (existing page) prevented', 'reserved' in pg.inner_text('#spFormErrors'))
    pg.click('[data-act=cancel]'); pg.wait_for_timeout(200)
    if pg.locator('.sp-modal').count(): pg.click('.sp-modal [data-a=yes]')
    pg.wait_for_selector('#spBody')
    # edit + publish
    pg.click('#spBody [data-act=edit]'); pg.wait_for_selector('[data-f=fromCity]')
    chk('edit loads saved record', pg.input_value('[data-f=fromCity]')=='Ahmedabad' and pg.input_value('[data-faq-q="0"]')=='How long is the trip?' and pg.input_value('[data-link-u="0"]').startswith('/routes/'))
    src_html=pg.evaluate("document.querySelector('[data-rte=s1] .sp-rte-body').innerHTML")
    chk('XSS stripped in saved content', 'script' not in src_html.lower() and 'onerror' not in src_html and 'javascript:' not in src_html, src_html)
    chk('xss flag not set', pg.evaluate('window.__xss')is None)
    pg.click('[data-act=publish]'); pg.wait_for_selector('#spBody tr td:nth-child(7)')
    chk('publish -> status Published', 'Published' in pg.inner_text('#spBody'))
    # delete confirmation: cancel then confirm
    pg.click('#spBody [data-act=del]'); pg.wait_for_selector('.sp-modal'); pg.click('.sp-modal [data-a=no]')
    chk('delete cancel keeps row', pg.locator('#spBody tr').count()==1 and pg.locator('.sp-modal').count()==0)
    # import existing
    pg.click('#spImport'); pg.wait_for_selector('#spImpBody tr'); 
    summ=pg.inner_text('.sp-imp-sum'); print('  import summary:', summ.replace('\n',' | '))
    chk('import preview shows 257 new', '257' in summ)
    pg.click('.sp-modal [data-a=go]'); pg.wait_for_function("document.querySelector('#spImpMsg') && document.querySelector('#spImpMsg').innerText.includes('Done')", timeout=60000)
    chk('import reports imported 257', 'Imported: 257' in pg.inner_text('#spImpMsg'), pg.inner_text('#spImpMsg'))
    pg.click('.sp-modal [data-a=x]'); pg.wait_for_timeout(500)
    info=pg.inner_text('#spInfo'); chk('total entries 258', 'of 258 entries' in info, info)
    # import again -> duplicates skipped
    pg.click('#spImport'); pg.wait_for_selector('.sp-imp-sum'); chk('re-import detects duplicates', '257' in pg.inner_text('.sp-imp-sum') and 'already imported' in pg.inner_text('.sp-imp-sum')); pg.click('.sp-modal [data-a=x]')
    # pagination/search/sort/size
    pg.select_option('#spSize','25'); pg.wait_for_timeout(200); chk('show 25 entries', pg.locator('#spBody tr').count()==25)
    pg.select_option('#spSize','10'); pg.click('#spPager button[data-p=next]'); chk('next page', pg.inner_text('#spInfo').startswith('Showing 11 to 20'))
    pg.click('#spPager button[data-p="3"]'); chk('page number click', pg.inner_text('#spInfo').startswith('Showing 21 to 30'))
    pg.fill('#spSearch','kota'); pg.wait_for_timeout(400); n=pg.locator('#spBody tr').count(); chk('search by city/slug', 0<n<10 and all('kota' in t.lower() for t in pg.locator('#spBody tr').all_inner_texts()), n)
    pg.fill('#spSearch','vadodara-taxi'); pg.wait_for_timeout(400); chk('search by slug finds managed page', 'ahmedabad-to-vadodara-taxi-service' in pg.inner_text('#spBody'))
    pg.fill('#spSearch',''); pg.wait_for_timeout(300)
    pg.click('th[data-sort=fromCity]'); pg.wait_for_timeout(200); first=pg.inner_text('#spBody tr:first-child td:nth-child(2)'); pg.click('th[data-sort=fromCity]'); pg.wait_for_timeout(200); last=pg.inner_text('#spBody tr:first-child td:nth-child(2)')
    chk('sorting asc/desc', first!=last and first<last, (first,last))
    pg.select_option('#spStatus','draft'); pg.wait_for_timeout(200); chk('status filter (drafts = 0)', 'No SEO pages match' in pg.inner_text('#spBody')); pg.select_option('#spStatus','all')
    pg.screenshot(path='shot_list.png')
    # legacy edit: slug locked
    pg.fill('#spSearch','agra'); pg.wait_for_timeout(300); pg.click('#spBody tr:first-child [data-act=edit]'); pg.wait_for_selector('[data-f=slug]')
    chk('legacy slug read-only + warning', pg.get_attribute('[data-f=slug]','readonly') is not None and 'Imported existing page' in pg.inner_text('#page-seopages')); pg.click('[data-act=cancel]')
    # delete managed
    pg.fill('#spSearch','ahmedabad-to-vadodara'); pg.wait_for_timeout(300); pg.click('#spBody [data-act=del]'); pg.click('.sp-modal [data-a=yes]'); pg.wait_for_timeout(500)
    pg.fill('#spSearch',''); pg.wait_for_timeout(300)
    chk('delete removes only that record', 'of 257 entries' in pg.inner_text('#spInfo'), pg.inner_text('#spInfo'))
    # persistence across logout/login + reload
    pg.click('.logout-btn'); pg.wait_for_selector('#loginScreen', state='visible'); chk('existing logout works', pg.is_visible('#loginScreen'))
    pg.fill('#loginEmail','admin@x.com'); pg.fill('#loginPass','correct'); pg.click('#loginBtn'); pg.wait_for_selector('#adminApp', state='visible')
    pg.locator('.nav-item', has_text='SEO Pages').click(); pg.wait_for_selector('#spBody tr td:nth-child(2)')
    chk('data persists after logout/login', 'of 257 entries' in pg.inner_text('#spInfo'), pg.inner_text('#spInfo'))
    chk('no uncaught JS errors', not errs, errs[:3])
    # keep a published managed page for generator test
    pg.click('#spAdd'); pg.wait_for_selector('[data-f=fromCity]'); pg.fill('[data-f=fromCity]','Ahmedabad'); pg.fill('[data-f=toCity]','Vadodara')
    pg.fill('[data-f=metaDescription]','Book an Ahmedabad to Vadodara taxi with Moksh Travel. One-way and round-trip cabs for business, airport and family trips. Call for fare.')
    pg.locator('[data-rte=s0] .sp-rte-body').click(); pg.keyboard.insert_text(long)
    pg.click('[data-act=faq-add]'); pg.fill('[data-faq-q="0"]','How long is the trip?'); pg.fill('[data-faq-a="0"]','About 2 hours depending on traffic.')
    pg.click('[data-act=link-add]'); pg.fill('[data-link-l="0"]','Vadodara to Ahmedabad'); pg.fill('[data-link-u="0"]','/routes/vadodara-ahmedabad-taxi-service')
    pg.click('[data-act=publish]'); pg.wait_for_selector('#spBody tr td:nth-child(7)'); pg.wait_for_timeout(300)
    store=pg.evaluate("localStorage.getItem('__mockfs')"); json.dump(json.loads(store), open('store.json','w'))
    pg.screenshot(path='shot_list_final.png')
    b.close()
fails=[n for n,ok in res if not ok]; print(f'\n{len(res)-len(fails)}/{len(res)} passed'); sys.exit(1 if fails else 0)
