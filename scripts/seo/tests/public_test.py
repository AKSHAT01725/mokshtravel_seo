import json, re, sys
from playwright.sync_api import sync_playwright
res=[]
def chk(n,c,x=''):
    res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n+(' — '+str(x) if x and not c else ''))
U='http://localhost:8766/ahmedabad-to-vadodara-taxi-service.html'
def route(r):
    u=r.request.url
    if u.startswith('http://localhost'): return r.continue_()
    return r.fulfill(status=200, body='', content_type='text/css' if 'css' in u else 'text/javascript')
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1280,'height':900}); ctx.route('**/*',route); pg=ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(U); pg.wait_for_timeout(800)
    g=lambda sel,a: pg.get_attribute(sel,a)
    chk('title', pg.title()=='Ahmedabad to Vadodara Taxi Service | One Way & Round Trip Cab', pg.title())
    chk('meta description unique/present', 'Book an Ahmedabad to Vadodara taxi' in g('meta[name=description]','content'))
    chk('canonical', g('link[rel=canonical]','href')=='https://www.mokshtravel.com/ahmedabad-to-vadodara-taxi-service')
    chk('robots index', 'index,follow' in g('meta[name=robots]','content'))
    chk('og tags', g('meta[property="og:title"]','content') and g('meta[property="og:url"]','content').endswith('vadodara-taxi-service'))
    chk('exactly one H1', pg.locator('h1').count()==1)
    chk('H2 headings present, no skipped hierarchy', pg.locator('h2').count()>=4 and pg.evaluate("[...document.querySelectorAll('h1,h2,h3,h4')].map(h=>+h.tagName[1]).every((l,i,a)=>i==0||l-a[i-1]<=1)"))
    ld=pg.evaluate("[...document.querySelectorAll('script[type=\"application/ld+json\"]')].map(s=>JSON.parse(s.textContent))")
    types=[ (x['@type'] if isinstance(x['@type'],str) else '/'.join(x['@type'])) for x in ld]; print('  JSON-LD:',types)
    chk('JSON-LD valid + 4 types', len(ld)==4 and {'Service','BreadcrumbList','FAQPage'}<=set(types) and any('LocalBusiness' in t for t in types))
    chk('no fake ratings in JSON-LD', 'aggregateRating' not in json.dumps(ld) and 'review' not in json.dumps(ld).lower())
    chk('existing header present', pg.locator('#siteHeader .logo').count()==1 and pg.locator('#mainMenu').count()==1)
    chk('existing footer present', pg.locator('footer.footer').count()==1 and 'Moksh Travel' in pg.inner_text('footer.footer'))
    chk('tel/WhatsApp buttons', pg.locator('a[href^="tel:"]').count()>=2 and pg.locator('a[href*="wa.me"]').count()>=2)
    chk('booking form + quote modal present', pg.locator('#heroBookForm').count()==1 and pg.locator('#quoteForm').count()==1)
    chk('quote modal opens', (pg.click('.contact-btn-gold') or True) and pg.wait_for_timeout(300) is None and pg.evaluate("getComputedStyle(document.getElementById('quoteModal')).display")!='none')
    chk('FAQ present + rendered', pg.locator('.faq-item').count()==1)
    chk('internal link rendered', pg.locator('a[href="/routes/vadodara-ahmedabad-taxi-service"]').count()>=1)
    chk('script/onerror not in page', '<script>window.__xss' not in pg.content() and 'onerror' not in pg.content())
    chk('no JS errors', not errs, errs[:2])
    pg.screenshot(path='/home/claude/test/shot_public_desktop.png')
    m=ctx.new_page(); m.set_viewport_size({'width':390,'height':800}); m.goto(U); m.wait_for_timeout(600)
    chk('mobile: no horizontal scroll', m.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), m.evaluate("document.documentElement.scrollWidth"))
    m.screenshot(path='/home/claude/test/shot_public_mobile.png')
    b.close()
print(sum(res),'/',len(res)); sys.exit(0 if all(res) else 1)
