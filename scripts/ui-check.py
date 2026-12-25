"""Optional browser checks. Needs `pip install playwright` and a running app on BASE (default http://localhost:8787).
Signed in behaviour is checked against stubbed API responses, so no account or database is touched."""
import json, os, re, sys
from playwright.sync_api import sync_playwright
BASE=os.environ.get('BASE','http://localhost:8787'); fails=[]
def check(ok,label):
    print(('PASS ' if ok else 'FAIL ')+label); (None if ok else fails.append(label))
STUB="window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback('stub-token'),20);return 'w'+Math.random()},remove(){},reset(){}};"
PAGES=['Overview','Action centre','Study workspace','Academics','Finance','Campus guide','Fresher guide','Community','Opportunities','Announcements','Profile & settings']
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
    pg.wait_for_selector('.toast'); pg.get_by_text('Saved to your workspace').wait_for(); check(True,'save shows a toast')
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
    pg.get_by_text('Payments needing attention').wait_for(timeout=6000); check(True,'action centre lists unpaid payments')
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
    # campus navigation: search, permission flow, routing, failures (all stubbed, no real coordinates)
    CFG={'university':{'id':'oau','name':'Test University'},'centre':{'lat':7.52,'lng':4.52,'zoom':16,'status':'unverified','source':'test'},'tiles':{'urlTemplate':'https://tiles.test/{z}/{x}/{y}.png','attribution':'© test','maxZoom':19},'routing':{'provider':'osrm','attribution':'Routing by test'}}
    LOCS=[{'id':'l1','name':'Test Library','category':'library','description':'Reading rooms','aliases':'Reading hall','lat':7.5205,'lng':4.5205,'source':'Test survey','verified':True,'verifiedAt':'2026-12-01T00:00:00Z','updatedAt':''},
          {'id':'l2','name':'Test Faculty','category':'faculty','description':'','aliases':'','lat':7.5215,'lng':4.5215,'source':'Draft','verified':False,'verifiedAt':'','updatedAt':''}]
    ROUTE={'provider':'osrm','distance':640,'duration':512,'geometry':[[4.5205,7.5205],[4.521,7.521],[4.5215,7.5215]],'steps':[{'distance':300,'duration':240,'name':'Faculty Road','type':'depart','modifier':'north','location':[4.5205,7.5205]},{'distance':340,'duration':272,'name':'Library Avenue','type':'turn','modifier':'left','location':[4.521,7.521]},{'distance':0,'duration':0,'name':'','type':'arrive','modifier':'','location':[4.5215,7.5215]}]}
    def setup(pg,geo,routefail=False,locs=LOCS):
        pg.route(re.compile(r'tiles\.test'),lambda r:r.abort())
        pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
        pg.route(re.compile(r'.*/api/campus/config.*'),lambda r:r.fulfill(json=CFG))
        pg.route(re.compile(r'.*/api/campus/locations.*'),lambda r:r.fulfill(json={'items':locs}))
        pg.route('**/api/campus/route',lambda r:r.fulfill(status=502,json={'error':'The routing service is unavailable right now.','fallback':True}) if routefail else r.fulfill(json=ROUTE))
        pg.add_init_script("window.__geo=0;"+geo)
    ALLOW="navigator.geolocation.getCurrentPosition=(ok)=>{window.__geo++;ok({coords:{latitude:7.5205,longitude:4.5205,accuracy:12}})};navigator.geolocation.watchPosition=()=>1;navigator.geolocation.clearWatch=()=>{};"
    DENY="navigator.geolocation.getCurrentPosition=(ok,err)=>{window.__geo++;err({code:1})};navigator.geolocation.watchPosition=()=>1;navigator.geolocation.clearWatch=()=>{};"
    SLOW="navigator.geolocation.getCurrentPosition=(ok,err)=>{window.__geo++;err({code:3})};navigator.geolocation.watchPosition=()=>1;"
    def open_campus(pg):
        pg.goto(BASE); pg.wait_for_selector('.content'); pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Campus guide')).first.click()
        pg.wait_for_selector('.campus-map',timeout=8000)
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); setup(pg,ALLOW); open_campus(pg)
    check(pg.evaluate('window.__geo')==0,'location is never requested just by opening the map')
    check(pg.locator('.campus-map').is_visible(),'interactive map renders')
    pg.get_by_label('Search buildings, faculties, offices and facilities').fill('reading')
    pg.get_by_role('button',name=re.compile('Test Library')).first.click()
    check('Verified location' in pg.inner_text('.map-card') and 'Test survey' in pg.inner_text('.map-card'),'selected place shows verification and source (alias search works)')
    pg.get_by_role('button',name='Get directions').click()
    check('Use your location?' in pg.inner_text('.content'),'permission is explained before it is requested')
    check(pg.evaluate('window.__geo')==0,'still no location request before consent')
    pg.get_by_role('button',name='Use my location').click(); pg.get_by_text('Directions to Test Library').wait_for()
    pg.wait_for_selector('.route-summary'); t=pg.inner_text('.content')
    check('9 min' in t and '640 m' in t,'duration and distance shown'); check('Turn left onto Library Avenue' in t,'turn by turn instructions shown')
    check('Following your location' in t,'live tracking is on and can be stopped')
    check(pg.evaluate('window.__geo')==1,'location requested exactly once, after consent')
    pg.get_by_role('button',name='End directions').click(); check(pg.locator('.route-summary').count()==0,'directions can be ended')
    pg.screenshot(path='/home/claude/ui-map.png'); ctx.close()
    # denied permission: search and manual start still work
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); setup(pg,DENY); open_campus(pg)
    pg.get_by_label('Search buildings, faculties, offices and facilities').fill('faculty'); pg.get_by_role('button',name=re.compile('Test Faculty')).first.click()
    check('Unverified location' in pg.inner_text('.map-card'),'unverified places are labelled as such')
    pg.get_by_role('button',name='Get directions').click(); pg.get_by_role('button',name='Use my location').click()
    pg.get_by_text('Location access is blocked').wait_for(); check(True,'denied permission explains what to do')
    pg.get_by_label('Search for a starting place').fill('library'); pg.get_by_role('button',name=re.compile('Test Library')).last.click()
    pg.wait_for_selector('.route-summary'); check('From: Test Library' in pg.inner_text('.content'),'manual start point produces a route after denial'); ctx.close()
    # timeout then routing outage: estimate fallback is labelled
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); setup(pg,SLOW,routefail=True); open_campus(pg)
    pg.get_by_label('Search buildings, faculties, offices and facilities').fill('library'); pg.get_by_role('button',name=re.compile('Test Library')).first.click(); pg.get_by_role('button',name='Get directions').click(); pg.get_by_role('button',name='Use my location').click()
    pg.get_by_text('took too long').wait_for(); check(True,'location timeout has its own message and retry')
    pg.get_by_label('Search for a starting place').fill('faculty'); pg.get_by_role('button',name=re.compile('Test Faculty')).last.click(); pg.wait_for_selector('.route-summary')
    t=pg.inner_text('.content'); check('straight line estimate' in t.lower() and 'estimate' in t,'routing failure falls back to a labelled estimate'); ctx.close()
    # no locations: honest empty state, map still usable
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); setup(pg,ALLOW,locs=[]); open_campus(pg)
    check('No campus locations have been added' in pg.inner_text('.navigator'),'empty state is honest about missing data'); ctx.close()
    # study workspace journey against a stubbed API
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); store={'mats':[],'outs':[],'qs':[]}
    pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
    pg.route('**/api/me',lambda r:r.fulfill(json={'user':user})); pg.route('**/api/workspace',lambda r:r.fulfill(json={'ok':True,'workspaceRev':4}))
    pg.route('**/api/entitlements',lambda r:r.fulfill(json={'plan':{'name':'Free','premium':False,'expiresAt':None},'ai':{'available':True,'limit':20,'used':2,'resetsAt':'2027-01-01'}}))
    def mats(route):
        req=route.request
        if req.method=='POST':
            body=json.loads(req.post_data); store['mats'].append({'id':'m1','title':body['title'],'course':body.get('course',''),'topic':'','semester':'','session':'','sourceType':'text','fileName':'','sizeBytes':10,'characters':80,'outputs':0,'updatedAt':'2026-12-01T00:00:00Z'})
            route.fulfill(status=201,json={'id':'m1','characters':80,'sourceType':'text'})
        else: route.fulfill(json={'items':store['mats'],'limits':{'materials':10,'premium':False}})
    pg.route(re.compile(r'.*/api/study/materials$'),mats)
    def detail(route):
        m=store['mats'][0] if store['mats'] else None
        if route.request.method=='DELETE': store['mats'].clear(); route.fulfill(json={'ok':True}); return
        route.fulfill(json={'material':{**m,'content':'[[Page 1]] Mitosis divides one cell into two.'},'outputs':store['outs'],'questions':store['qs']})
    pg.route(re.compile(r'.*/api/study/materials/m1$'),detail)
    pg.route('**/api/study/materials/m1/generate',lambda r:(store['outs'].append({'id':'o1','kind':'flashcards','createdAt':'2026-12-01T00:00:00Z','content':[{'front':'What is mitosis?','back':'Cell division into two cells','page':'Page 1'}],'progress':{}}),r.fulfill(status=201,json={'id':'o1'})))
    pg.route('**/api/study/outputs/o1/progress',lambda r:r.fulfill(json={'ok':True}))
    pg.route('**/api/study/materials/m1/ask',lambda r:r.fulfill(json={'answer':'Mitosis makes two cells [Page 1].','citations':['Page 1'],'found':True}))
    pg.goto(BASE); pg.wait_for_selector('.content')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Study workspace')).first.click()
    pg.get_by_text('No study materials yet').wait_for(); check(True,'study empty state')
    check('2 of 20' in pg.inner_text('.content') or 'AI requests this month' in pg.inner_text('.content'),'plan and AI usage are shown')
    pg.get_by_role('button',name='+ Add material').click(); pg.get_by_label('Title').fill('Cell biology'); pg.get_by_label('Course code').fill('BIO101'); pg.get_by_label('Notes or text').fill('Mitosis divides one cell into two identical cells.')
    pg.get_by_role('button',name='Add material',exact=True).click(); pg.get_by_role('button',name='Flashcards').wait_for(); check(True,'material is created and opened')
    pg.get_by_role('button',name='Key concepts · Premium').wait_for(); check(True,'premium tools are labelled for free plan')
    pg.get_by_role('button',name='Flashcards').click(); pg.get_by_text('What is mitosis?').wait_for(); check(True,'generated flashcards are shown')
    pg.get_by_role('button',name=re.compile('Show answer')).click(); pg.get_by_text('Cell division into two cells').wait_for(); check(True,'flashcard flips')
    pg.get_by_role('button',name='I know this').click(); check(pg.get_by_role('button',name='I know this').get_attribute('aria-pressed')=='true','progress is marked')
    pg.get_by_label('Your question').fill('What is mitosis?'); pg.get_by_role('button',name='Ask',exact=True).click(); pg.get_by_text('Sources in your material: Page 1').wait_for(); check(True,'answers show citations')
    overflow=pg.evaluate('document.documentElement.scrollWidth-window.innerWidth'); check(overflow<=1,'study view has no horizontal overflow')
    pg.get_by_role('button',name='Delete').click(); pg.get_by_role('button',name='Confirm').click(); pg.get_by_text('No study materials yet').wait_for(); check(True,'delete asks for confirmation and removes the material')
    ctx.close()

    # notifications and owner console (stubbed API)
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page(); state={'read':False,'prefs':[],'ops':[{'id':'m1','name':'Mo Mod','email':'m@example.test','status':'active','university':'Obafemi Awolowo University','role':'moderator'}],'actions':[]}
    owner=dict(user); owner['roles']=['platform_admin']
    pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
    pg.route('**/api/me',lambda r:r.fulfill(json={'user':owner})); pg.route('**/api/workspace',lambda r:r.fulfill(json={'ok':True,'workspaceRev':4}))
    def notes(r):
        items=[{'id':'n1','kind':'payment','title':'Premium is active','detail':'Your higher limits apply now.','read_at':'2026-12-01T00:00:00Z' if state['read'] else '','created_at':'2026-12-01T00:00:00Z','target_type':'','target_id':''}]
        r.fulfill(json={'items':items,'unread':0 if state['read'] else 1,'preferences':[{'kind':'payment','label':'Payments','enabled':True}]})
    pg.route(re.compile(r'.*/api/notifications$'),notes)
    pg.route('**/api/notifications/read',lambda r:(state.update(read=True),r.fulfill(json={'ok':True})))
    pg.route('**/api/notifications/preferences',lambda r:(state['prefs'].append(r.request.post_data),r.fulfill(json={'ok':True})))
    pg.route(re.compile(r'.*/api/payments$'),lambda r:r.fulfill(json={'enabled':False,'testMode':True,'items':[],'payments':[]}))
    pg.route('**/api/owner/operators',lambda r:r.fulfill(json={'items':state['ops']}))
    pg.route('**/api/owner/operators/m1',lambda r:(state['actions'].append(json.loads(r.request.post_data)['action']),r.fulfill(json={'ok':True})))
    pg.route('**/api/admin/invitations',lambda r:r.fulfill(json={'code':'CODE-SHOWN-ONCE','expiresAt':'2027-01-01T00:00:00Z'},status=201) if r.request.method=='POST' else r.fulfill(json={'items':[]}))
    pg.route('**/api/owner/analytics',lambda r:r.fulfill(json={'generatedAt':'2026-12-23T00:00:00Z','users':{'total':12,'active':12,'last7':3,'last30':9},'signedInNow':2,'activeLast7Days':5,'universities':[{'name':'Obafemi Awolowo University','students':12}],'verification':[],'payments':[],'subscriptions':{'active':0,'everSubscribed':0},'features':{'communities':1,'posts':2},'ai':{'last30Days':[],'inputTokens':0,'outputTokens':0,'estimatedCostUsd':None}}))
    pg.route('**/api/admin/payment-settings',lambda r:r.fulfill(json={'mode':'test','paystack':{'secretKeyPresent':False,'secretKeyMatchesMode':False,'webhookSecretPresent':False,'webhookPath':'/api/payments/webhook/paystack'},'remita':{'available':False,'reason':'Needs official docs.'},'ai':{'geminiKeyPresent':False,'model':''},'email':{'relayConfigured':False},'items':[]}))
    for path in ['**/api/admin/verification','**/api/admin/reports','**/api/admin/catalog','**/api/admin/payments','**/api/admin/campus/**']:
        pg.route(path,lambda r:r.fulfill(json={'items':[]}))
    pg.goto(BASE); pg.wait_for_selector('.content')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Action centre')).first.click()
    pg.get_by_text('Premium is active').wait_for(); check('1 new' in pg.inner_text('.content'),'notification shows as unread')
    pg.get_by_role('button',name='Mark read').click(); pg.wait_for_function("!document.querySelector('.content').innerText.includes('1 new')",timeout=5000); check(True,'mark read persists through the server')
    pg.get_by_role('button',name='Settings',exact=True).click(); pg.get_by_role('checkbox',name='Payments').uncheck(); pg.wait_for_timeout(300); check(any('"enabled": false' in x or '"enabled":false' in x for x in state['prefs']),'preference change is saved')
    pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Profile')).first.click()
    pg.get_by_text('Administrators and moderators').wait_for(); pg.get_by_text('Mo Mod').wait_for(); check(True,'owner sees operators')
    pg.get_by_role('button',name='Suspend').click(); pg.get_by_role('dialog').get_by_role('button',name='Confirm').click(); pg.wait_for_timeout(300); check(state['actions']==['suspend'],'suspend asks for confirmation then calls the server')
    pg.get_by_label('Email').last.fill('new@example.test'); pg.get_by_role('button',name='Create invitation').click(); pg.get_by_text('CODE-SHOWN-ONCE').wait_for(); check(True,'invitation code is shown once')
    pg.get_by_text('Platform analytics').wait_for(); check('Registered accounts' in pg.inner_text('.content') and 'No payment records yet.' in pg.inner_text('.content'),'analytics show recorded counts and no invented revenue')
    check('Cost estimate needs' in pg.inner_text('.content'),'AI cost is not guessed')
    check(pg.evaluate('document.documentElement.scrollWidth-window.innerWidth')<=1,'owner console has no horizontal overflow on a phone')
    ctx.close()

    # password show and hide
    ctx=b.new_context(viewport={'width':390,'height':800}); pg=ctx.new_page()
    pg.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(body=STUB,content_type='text/javascript'))
    pg.goto(BASE); pg.wait_for_selector('.content'); pg.click('[aria-label="Toggle navigation"]'); pg.get_by_role('button',name=re.compile('^Profile')).first.click()
    field=pg.get_by_role('textbox',name='Password',exact=True)
    pg.get_by_role('button',name='Show password').wait_for()
    pw=pg.locator('input[name="password"]'); pw.fill('s3cret-value')
    check(pw.get_attribute('type')=='password','password is hidden by default')
    pg.get_by_role('button',name='Show password').click(); check(pw.get_attribute('type')=='text' and pw.input_value()=='s3cret-value','Show reveals the password and keeps the text')
    check(pg.get_by_role('button',name='Hide password').get_attribute('aria-pressed')=='true','toggle reports its state')
    pg.get_by_role('button',name='Hide password').click(); check(pw.get_attribute('type')=='password','Hide masks it again')
    check(field.count()==1,'field keeps its own accessible name')
    check(pg.evaluate('document.documentElement.scrollWidth-window.innerWidth')<=1,'no overflow with the toggle on a phone')
    ctx.close()
    b.close()
print('\n%d failed'%len(fails)); sys.exit(1 if fails else 0)
