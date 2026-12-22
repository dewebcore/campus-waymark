"""Optional browser checks. Needs `pip install playwright` and a running app on BASE (default http://localhost:8787).
Signed in behaviour is checked against stubbed API responses, so no account or database is touched."""
import json, os, re, sys
from playwright.sync_api import sync_playwright
BASE=os.environ.get('BASE','http://localhost:8787'); fails=[]
def check(ok,label):
    print(('PASS ' if ok else 'FAIL ')+label); (None if ok else fails.append(label))
STUB="window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback('stub-token'),20);return 'w'+Math.random()},remove(){},reset(){}};"
PAGES=['Overview','Action centre','Academics','Finance','Campus guide','Fresher guide','Community','Opportunities','Announcements','Profile & settings']
user={'id':'u1','email':'s@example.test','name':'Sam','faculty':'Science','department':'Physics','level':'200','university':'Obafemi Awolowo University','roles':[],'workspaceRev':3,'entries':[],'readNoticeIds':[]}
with sync_playwright() as p:
    b=p.chromium.launch()
    for width,height in [(360,740),(1280,800)]:
        ctx=b.new_context(viewport={'width':width,'height':height}); pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'Failed to load resource' not in m.text and 'turnstile' not in m.text.lower() else None)
        pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
        pg.goto(BASE); pg.wait_for_selector('.content')
        for name in PAGES:
            if width<=720: pg.click('[aria-label="Toggle navigation"]')
            pg.get_by_role('button',name=re.compile('^'+re.escape(name))).first.click(); pg.wait_for_timeout(250)
            overflow=pg.evaluate('document.documentElement.scrollWidth-window.innerWidth')
            check(overflow<=1,f'{width}px {name}: no horizontal overflow ({overflow})')
        check(not errs,f'{width}px no console or page errors {errs[:2]}')
        if width==360:
            pg.screenshot(path='/home/claude/ui-360.png',full_page=False)
        ctx.close()
    # entry flow, dialog focus and persistence
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); pg.goto(BASE); pg.wait_for_selector('.content')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Finance')).first.click()
    add=pg.get_by_role('button',name='+ Add entry'); add.click()
    check(pg.get_by_role('dialog').is_visible(),'editor opens as dialog')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    check(pg.get_by_role('dialog').count()==0,'Escape closes editor')
    check(pg.evaluate("document.activeElement?.textContent")=='+ Add entry','focus returns to Add button')
    add.click(); pg.get_by_label('Title').fill('   '); pg.get_by_label('Amount (NGN)').fill('1000'); pg.get_by_role('button',name='Save entry').click(); pg.wait_for_timeout(100)
    check(pg.get_by_role('dialog').is_visible(),'blank title is rejected')
    pg.get_by_label('Title').fill('Allowance'); pg.get_by_role('dialog').locator('select').first.select_option('Income'); pg.get_by_label('Amount (NGN)').fill('100000'); pg.get_by_role('button',name='Save entry').click()
    pg.wait_for_selector('.toast'); check('Saved' in pg.inner_text('.toast'),'save shows a toast')
    pg.reload(); pg.wait_for_selector('.content'); pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Finance')).first.click()
    check('Allowance' in pg.inner_text('.content') and '100,000' in pg.inner_text('.content'),'entry and totals persist after reload')
    check('Saved on this device' in pg.inner_text('body'),'signed out status says saved on this device')
    ctx.close()
    # Turnstile retry: first script load is blocked, then succeeds
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); state={'n':0}
    def ts(route):
        state['n']+=1
        route.abort() if state['n']==1 else route.fulfill(body=STUB,content_type='text/javascript')
    pg.route(re.compile(r'challenges\.cloudflare\.com'),ts); pg.goto(BASE); pg.wait_for_selector('.content')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Profile')).first.click()
    pg.wait_for_timeout(600)
    check(pg.get_by_text('Loading security check').count()==0 and pg.get_by_text('Try again').count()==0,'sign in shows no security widget by default')
    check(not pg.get_by_role('button',name='Sign in').is_disabled(),'sign in is usable without a challenge')
    pg.get_by_text('New here? Create an account').click()
    pg.get_by_text('Try again').first.wait_for(timeout=8000); check(True,'Turnstile load failure shows retry on registration')
    check(pg.get_by_role('button',name='Submit for manual review').is_disabled(),'submit stays disabled without a token')
    pg.get_by_text('Try again').first.click(); pg.wait_for_function("[...document.querySelectorAll('form button.primary')].some(b=>/manual review/.test(b.textContent)&&!b.disabled)",timeout=8000)
    check(True,'retry loads the widget and enables submit')
    pg.get_by_text('Back to sign in').click(); pg.get_by_text('Forgot your password?').click()
    pg.wait_for_selector('text=Recover your account'); check(pg.locator('.turnstile-box').count()==1,'recovery shows exactly one security check')
    ctx.close()
    # signed in: sync retry, conflict merge, communities, payments (all stubbed)
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); puts=[]; mode={'put':0}
    pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
    pg.route('**/api/me',lambda r:r.fulfill(json={'user':user}))
    def workspace(route):
        body=json.loads(route.request.post_data); puts.append(body); mode['put']+=1
        if mode['put']==1: route.fulfill(status=500,json={'error':'x'})
        elif mode['put']==2: route.fulfill(status=409,json={'conflict':True,'workspaceRev':7,'entries':[{'id':'remote1','area':'academic','title':'From laptop','detail':'','date':'','category':'Lecture','status':'Open','amount':0,'source':''}],'readNoticeIds':[],'profile':{}})
        else: route.fulfill(json={'ok':True,'workspaceRev':body['baseRev']+1})
    pg.route('**/api/workspace',workspace)
    pg.route(re.compile(r'.*/api/communities(\?.*)?$'),lambda r:r.fulfill(json={'items':[{'id':'c1','area':'course','title':'CSC 101','course_code':'CSC101','description':'Intro','member_count':4,'joined':0}]}))
    pg.route('**/api/communities/c1/posts',lambda r:r.fulfill(json={'items':[]}))
    pg.route('**/api/communities/c1/join',lambda r:r.fulfill(status=500,json={'error':'Join failed.'}))
    pays={'enabled':True,'testMode':True,'items':[{'id':'dues','label':'Approved item','amountMinor':500000,'currency':'NGN'}],'payments':[
      {'reference':'cw-1','purpose':'Approved item','amountMinor':500000,'currency':'NGN','status':'pending','createdAt':'2026-12-01T00:00:00Z'},
      {'reference':'cw-2','purpose':'Approved item','amountMinor':500000,'currency':'NGN','status':'verified','createdAt':'2026-12-02T00:00:00Z'},
      {'reference':'cw-3','purpose':'Approved item','amountMinor':500000,'currency':'NGN','status':'failed','createdAt':'2026-12-03T00:00:00Z'}]}
    pg.route(re.compile(r'.*/api/payments$'),lambda r:r.fulfill(json=pays))
    pg.route('**/api/payments/cw-1/verify',lambda r:r.fulfill(json={'reference':'cw-1','status':'verified','needsReview':False}))
    pg.goto(BASE); pg.wait_for_selector('.content')
    pg.get_by_text('Not synced yet').wait_for(state='attached',timeout=8000); check(True,'failed save is flagged, not silent')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Academics')).first.click()
    pg.get_by_role('button',name='+ Add entry').click(); pg.get_by_label('Title').fill('Local note'); pg.get_by_role('button',name='Save entry').click()
    pg.get_by_text('Merged changes saved from another device.').wait_for(state='attached',timeout=15000); check(True,'conflict is merged with a notice')
    pg.get_by_text('Synced to your account').wait_for(state='attached',timeout=15000); check(True,'retry eventually confirms sync')
    check(any(x.get('baseRev')==7 for x in puts),'retry after conflict uses the server revision')
    final=[x for x in puts if x.get('baseRev')==7][-1]; ids={e['title'] for e in final['entries']}
    check({'Local note','From laptop'}<=ids,'merge keeps both devices entries')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Community')).first.click()
    pg.get_by_role('button',name='Join community').wait_for(); check(pg.get_by_role('button',name='+ Add entry').count()==0,'community has no dead local add control')
    pg.get_by_role('button',name='Join community').click(); pg.get_by_text('Join failed.').wait_for(); check(pg.get_by_role('button',name='Join community').is_visible(),'failed join rolls back')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Finance')).first.click()
    pg.get_by_text('Test mode').wait_for(); t=pg.inner_text('.content')
    check('Pending confirmation' in t and 'Successful' in t and 'Failed' in t,'payment states are labelled')
    pg.get_by_role('button',name='Check status').first.click(); pg.get_by_text('Payment status: Successful').wait_for(); check(True,'manual check updates status')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Action centre')).first.click()
    check(pg.get_by_text('Payments needing attention').is_visible(),'action centre lists unpaid payments')
    ctx.close()
    # payment return and cancel urls
    for q,expected in [('?payment_return=1&reference=cw-1','Payment status'),('?payment_cancel=cw-3','Payment status')]:
        ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page()
        pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
        pg.route('**/api/me',lambda r:r.fulfill(json={'user':user})); pg.route('**/api/workspace',lambda r:r.fulfill(json={'ok':True,'workspaceRev':4}))
        pg.route(re.compile(r'.*/api/payments$'),lambda r:r.fulfill(json=pays))
        pg.route(re.compile(r'.*/api/payments/cw-\d/(verify|cancel)'),lambda r:r.fulfill(json={'reference':'x','status':'verified' if 'cw-1' in r.request.url else 'cancelled','needsReview':False}))
        pg.goto(BASE+'/'+q); pg.get_by_text(expected).first.wait_for(timeout=6000)
        check('payment_' not in pg.url,'return query is removed from the address'); ctx.close()
    b.close()
print('\n%d failed'%len(fails)); sys.exit(1 if fails else 0)
