import { app, nativeImage } from 'electron'
import assert from 'node:assert/strict'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import WebSocket from 'ws'
import { once } from 'node:events'
import { createServer } from 'node:http'

const sleep = (n: number) => new Promise(r => setTimeout(r, n))

export async function selfCheck({ desk, win, home, command, update, info, mcp, playbooks, weights, games, art, getMock, breakNext }: any) {
  const root = process.env.PORTABLE_EXECUTABLE_DIR || process.cwd()
  const log: any = { packaged: app.isPackaged, exe: process.versions.electron, shellApi: info().shellApiVersion }
  const js = (code: string) => win.webContents.executeJavaScript(code)
  const click = (selector: string) => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const wait = async (fn: () => any, step: string) => {
    const end = Date.now() + 18000
    while (!(await fn())) {
      if (Date.now() > end) {
        throw Error(step + ' ' + JSON.stringify({ error: desk.error, mode: desk.mode, count: desk.sent, events: desk.events.slice(-4) }))
      }
      await sleep(15)
    }
  }
  const shot = async (n: string, size?:{width:number,height:number}) => {
    await sleep(300)
    for (let i = 0; i < 12; i++) {
      try {
        win.webContents.invalidate()
        await sleep(140)
        const frame = await win.webContents.capturePage(size?{x:0,y:0,...size}:undefined,{stayHidden:true})
        const buf = frame.toPNG()
        if (!frame.isEmpty() && buf.length > 10000) {
          fs.writeFileSync(join(home, n + '.png'), buf)
          return
        }
      } catch (e) {
        if (i === 11) throw e
      }
    }
    throw Error('未取得有效画面 ' + n)
  }

  // Check immediately after the first state push, before a normal splash could time out.
  const splashSkipped = await js(`document.querySelector('#boot-splash')?.hidden === true`)
  assert(splashSkipped, '离屏启动未跳过开机动画')

  // 1. Encrypted storage & key preservation across MCP switch
  const fixtureKey = 'dummy-self-check-v3'
  await command('config', { provider: 'openai', apiKey: fixtureKey, baseUrl: 'https://example.invalid/v1', model: 'fixture' })
  assert(!fs.readFileSync(join(home, 'preferences.json'), 'utf8').includes(fixtureKey))
  assert(info().config.hasKey)
  await command('config', { provider: 'mcp' })
  assert(info().config.hasKey, 'switching to mcp must preserve encrypted key')
  const previous=fs.readFileSync(join(home,'preferences.json'))
  const before=fs.readdirSync(join(home,'games'))
  const check=await js('window.hubApi.runDiagnostics()')
  assert(check.isolatedMode && check.ws.listening && check.ws.port===desk.listenerStatus().port)
  const boot=await js(`(async()=>{
    const api=window.hubApi;
    let seen=0,meta;
    const off=api.onEvent((type,d)=>{
      if(type!=='desk')return;
      seen++;
      if(JSON.stringify(d.games).includes('data:image/'))throw Error('图像进入状态广播');
      meta={...d.bootMeta,selfCheck:d.isSelfCheck,phase:d.launchProgress?.phase,prefs:d.uiPrefs};
    });
    await api.requestState();off();off();
    await api.requestState();
    return {seen,meta};
  })()`)
  assert.equal(boot.seen,1)
  assert.deepEqual(boot.meta,{appVersion:app.getVersion(),isolatedMode:true,wsPort:check.ws.port,selfCheck:true,phase:'idle',
    prefs:{animationsEnabled:true,reduceMotion:false,soundEnabled:false}})
  await assert.rejects(command('games-launch','sts2'),/离屏自检/)
  await assert.rejects(command('weights-deploy-spireadvisor',{}),/隔离模式/)
  log.bootCheck={...boot,splashSkipped}
  log.promptSupport=await js(`(()=>{try{window.prompt('界面兼容检查');return true}catch{return false}})()`)
  assert(check.storage.hasKey && check.storage.encryptionAvailable && !check.mcp.running)
  // Inspect only the isolated fixtures. Never put the modal contents or tokens in the report/errors.
  const checkRedaction = (text: string) => {
    assert(!text.includes(fixtureKey) && !text.includes(mcp.getToken()) && !/\bBearer\s+\S+|\bsk-[\w-]{12,}/i.test(text), '体检中存在明文凭据')
  }
  checkRedaction(JSON.stringify(check))
  assert(await js(`document.querySelector('#app-modal').hidden && document.querySelector('#btn-open-diagnostics').clientWidth > 0`))
  await click('#btn-open-diagnostics')
  await wait(() => js(`document.querySelector('#app-modal').clientWidth > 0 && document.querySelectorAll('#app-modal .diag-card').length === 6`), '打开六卡体检')
  const modal = await js(`(() => {
    const dialog = document.querySelector('#app-modal');
    const cards = [...dialog.querySelectorAll('.diag-card')];
    return {html:dialog.outerHTML, cards:cards.filter(c => c.clientWidth && c.clientHeight && c.innerText.trim()).length,
      current:dialog.innerText.includes('127.0.0.1:${check.ws.port}') && dialog.innerText.includes('已加密保存')};
  })()`)
  checkRedaction(modal.html)
  assert(modal.cards === 6 && modal.current, '体检未显示六张有效卡片或当前隔离实例状态')
  await click('#btn-modal-close')
  assert(await js(`document.querySelector('#app-modal').hidden && !document.querySelector('#app-modal .diag-card')`), '体检窗口未关闭')
  log.diagnostics = {ok:true,cards:modal.cards,noPlaintext:true,closed:true}
  assert.deepEqual(fs.readdirSync(join(home,'games')),before)
  const pref=await js('window.hubApi.saveUiPrefs({reduceMotion:true, animationsEnabled:false})')
  assert(pref.ok && pref.uiPrefs.reduceMotion && !pref.uiPrefs.soundEnabled)
  assert(previous.equals(fs.readFileSync(join(home,'preferences.json'))))
  assert(!(await js('window.hubApi.cancelLaunch()')).canceled)
  const changed=await command('config',{provider:'openai',baseUrl:'https://moved.invalid/v1'})
  assert(changed.keyCleared && !info().config.hasKey)
  log.desktopCheck={isolated:true,wsPort:check.ws.port,uiPrefsIndependent:true,keyChange:true}
  await command('config', { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', clearKey: true })
  assert(!info().config.hasKey)
  log.encryptedStorage = true

  // 2. Game Library auto-scan
  const scanned = games.scan()
  log.detectedGames = scanned.map((g: any) => ({ id: g.id, detected: g.detected, modReady: g.modReady }))
  const plan=await js("window.hubApi.planInstall('sts2')")
  assert(plan?.ok && plan.plan.sources.some((s:string)=>s.includes('VedalAI/neuro-sts2')))
  await assert.rejects(command('mod-exec',plan.plan.id),/退出游戏/)
  const previews:string[]=[]
  for(const g of scanned.filter((g:any)=>g.community)){
    if(g.tier==='community')await assert.rejects(command('games-launch',g.id),/安装预览/)
    const {plan}=await js(`window.hubApi.planInstall(${JSON.stringify(g.id)},true,false)`)
    assert(plan.sources.length && plan.notes.length && plan.steps.length)
    assert.equal(plan.executable,!!g.canInstall)
    if(g.id==='inscryption')assert(plan.notes.some((n:string)=>n.includes('.neuro')&&n.includes('暂停')))
    if(g.id==='stardew')assert(plan.notes.some((n:string)=>n.includes('7850')&&n.includes('无鉴权')))
    checkRedaction(JSON.stringify(plan))
    previews.push(g.id)
  }
  log.libraryCheck={adapted:scanned.filter((g:any)=>g.tier==='adapted').length,community:scanned.filter((g:any)=>g.tier==='community').length,
    other:scanned.filter((g:any)=>g.tier==='other').length,preview:true,previews,writesBlocked:true}
  const creative=info().runtimeVersion==='1.0.0'
  const deck=creative || info().runtimeVersion==='0.9.0'
  const idsOnDesk=scanned.filter((g:any)=>g.detected && g.tier!=='other').slice(0,24).map((g:any)=>g.id)
  // Resolve only IDs. Decode the actual IPC response in Chromium and compare with the displayed source.
  // No image bytes or local game paths are stored in the report.
  assert.deepEqual(await js(`window.hubApi.getGameArt({exePath:'not-a-game.exe'})`),{icon:'',cover:''})
  const artCheck=()=>js(`(async()=>{
    const result=[];
    for(const id of ${JSON.stringify(idsOnDesk)}) {
      const art=await window.hubApi.getGameArt(id);
      const row={id};
      const card=[...document.querySelectorAll('.rom-cart,.kraft-sleeve')].find(c=>c.dataset.gameId===id);
      if(${deck} && !card)throw Error('缺少卡带或纸套 '+id);
      for(const kind of ['icon','cover']){
        const url=art[kind];
        if(!url){row[kind]=null;continue}
        const icon=kind==='icon';
        if(!url.startsWith(icon?'data:image/png;base64,':'data:image/jpeg;base64,') || url.length>180000)throw Error('缩略图格式异常 '+id);
        const img=new Image();img.src=url;await img.decode();
        if(!img.naturalWidth||Math.max(img.naturalWidth,img.naturalHeight)>(icon?64:384))throw Error('缩略图大小异常 '+id);
        row[kind]=[img.naturalWidth,img.naturalHeight];
        if(card && (icon || card.matches('.rom-cart'))){
          const el=card.querySelector(icon?'img.cart-icon':'img.cart-cover');
          if(!el || el.src!==url)throw Error('卡面未使用本机图片 '+id+' '+kind);
          await el.decode();
          if(!el.clientWidth || !el.clientHeight || getComputedStyle(el).visibility!=='visible')throw Error('卡面图像不可见 '+id+' '+kind);
        }
      }
      result.push(row);
    }
    return result;
  })()`)
  if(deck)await wait(()=>js(`(async()=>{
    for(const id of ${JSON.stringify(idsOnDesk)}){
      const art=await window.hubApi.getGameArt(id);
      const card=[...document.querySelectorAll('.rom-cart,.kraft-sleeve')].find(c=>c.dataset.gameId===id);
      if(!card || (art.icon && !card.querySelector('img.cart-icon')?.complete) || (art.cover && card.matches('.rom-cart') && !card.querySelector('img.cart-cover')?.complete))return false;
    }
    return true;
  })()`),'等待本机卡面图像')
  log.gameArt=await artCheck()
  if(process.argv.includes('--require-local-art')){
    for(const id of ['sts2','balatro','inscryption','stardew','steam-105600',...(games.get('scorchpot')?['scorchpot']:[])]){
      const row=log.gameArt.find((r:any)=>r.id===id)
      assert(row?.icon && row?.cover,'本机验收缺少图标或封面 '+id)
    }
    if(!games.get('scorchpot')){
      assert.deepEqual(await js(`window.hubApi.getGameArt('scorchpot')`),{icon:'',cover:''})
      const cached=await art.readSteam('3966510',games.steamRoots)
      const icon=nativeImage.createFromDataURL(cached.icon),cover=nativeImage.createFromDataURL(cached.cover)
      assert(!icon.isEmpty() && !cover.isEmpty(),'喂龙高手缓存缺图')
      log.cacheOnly={appId:'3966510',installed:false,ipcBlocked:true,icon:icon.getSize(),cover:cover.getSize()}
    }
  }
  // Dismiss only the isolated key-rotation notice before measuring the normal desktop.
  if(deck && await js(`document.querySelector('#toast-text')?.textContent.includes('已清除旧地址的密钥')`)){
    await click('#btn-toast-close')
    assert(await js(`document.querySelector('#toast-bar').hidden`))
  }
  log.viewportChecks=[]
  // Pin the CSS viewport: native window sizing can round up by a pixel at fractional DPI.
  const views = ['games','play','weights','playbook','settings','update',...(creative?['studio','workshop']:[])]
  if(creative){
    const served:string[]=[]
    const modelServer=createServer((req,res)=>{
      served.push(req.url||'')
      req.resume()
      res.end(JSON.stringify(req.url==='/v1/models'?{data:[{id:'test-paper'},{id:'test-ink'}]}:{choices:[{message:{content:'隔离模型回信'}}]}))
    })
    modelServer.listen(0,'127.0.0.1');await once(modelServer,'listening')
    try{
      const port=(modelServer.address() as any).port
      await click('#nav-settings')
      await js(`(()=>{const field=(id,value,event)=>{const n=document.getElementById(id);n.value=value;n.dispatchEvent(new Event(event))};
        field('cfg-provider','openai','change');field('cfg-base','http://127.0.0.1:${port}','input')})()`)
      await click('#btn-fetch-models')
      await wait(()=>js(`document.querySelector('#cfg-model-select').options.length===3`),'读取模型列表')
      await js(`(()=>{const f=document.querySelector('#cfg-model-filter');f.value='ink';f.dispatchEvent(new Event('input'));
        const p=document.querySelector('#cfg-model-select');p.selectedIndex=1;p.dispatchEvent(new Event('change'))})()`)
      assert.equal(await js(`document.querySelector('#cfg-model').value`),'test-ink')
      await js(`(()=>{const key=document.querySelector('#cfg-key'),base=document.querySelector('#cfg-base');key.value='temporary-fixture';base.value+='/v1';base.dispatchEvent(new Event('input'))})()`)
      assert(await js(`document.querySelector('#model-picker').hidden && !document.querySelector('#cfg-key').value && !document.querySelector('#cfg-model-select').options.length`),'换地址未清除临时密钥或列表')
      await click('#btn-save-model')
      await wait(()=>info().config.model==='test-ink' && js(`!document.querySelector('#btn-save-model').disabled`),'保存测试模型')
      await click('#nav-studio')
      await js(`if(document.querySelector('#studio-offline').checked)document.querySelector('#studio-offline').click()`)
      await click('#studio-example');await click('#btn-studio-send')
      await wait(()=>js(`document.querySelector('#studio-thread').innerText.includes('隔离模型回信')`),'在线聊天夹具')
      await click('#studio-thread button')
      assert(await js(`document.querySelector('#studio-input').value.includes('隔离模型回信')`))
      assert.deepEqual(served,['/v1/models','/v1/chat/completions'])
    }finally{modelServer.close()}
    await click('#studio-offline');await click('#studio-mode-weights');await click('#studio-example');await click('#btn-studio-send')
    await wait(()=>js(`!!document.querySelector('#btn-studio-try')`),'离线生成权重')
    await click('#btn-studio-try')
    await wait(()=>js(`document.querySelector('#studio-try-output').textContent.includes('82 分')`),'草稿试用')
    await click('#btn-studio-save')
    await wait(()=>js(`window.hubApi.listWorkshop().then(r=>r.items.filter(x=>!x.builtin).length===1)`),'工坊收藏')
    await click('#nav-workshop');await click('[data-ws-kind="guide"]')
    const search=(term:string)=>js(`(()=>{const input=document.querySelector('#workshop-search');input.value=${JSON.stringify(term)};input.dispatchEvent(new Event('input'))})()`)
    await search('进农场后')
    await wait(()=>js(`!!document.querySelector('#btn-workshop-apply')`),'查找攻略')
    const farmEntries=()=>playbooks.getBook('stardew').entries
    assert.equal(farmEntries().length,0)
    await click('#btn-workshop-apply');await click('#app-modal-foot .ghost')
    assert.equal(farmEntries().length,0)
    await click('#btn-workshop-apply');await click('#app-modal-foot .primary')
    await wait(()=>farmEntries().length===1,'确认后写入攻略本')
    assert.equal(farmEntries()[0].title,'进农场后先看清脚下')
    assert(farmEntries()[0].enabled)
    await search('');await click('[data-ws-kind="adapter"]')
    await wait(()=>js(`!!document.querySelector('#btn-workshop-export-bridge')`),'筛选接口')
    await click('#btn-workshop-try')
    await wait(()=>js(`document.querySelector('#workshop-try-output').textContent.includes('发送 0 个动作')`),'工坊接口演练')
    assert(!desk.sent && !desk.socket)
    await click('#btn-workshop-fork')
    assert(await js(`!!document.querySelector('#btn-studio-export-bridge')`))
    await js(`(()=>{const g=document.querySelector('#studio-game');g.value='sts2';g.dispatchEvent(new Event('change'))})()`)
    await click('#studio-mode-weights')
    await click('#btn-studio-try')
    assert(await js(`document.querySelectorAll('#studio-try-output').length===1`))
    await click('#btn-toast-close')
    await command('config',{provider:'ollama',baseUrl:'http://127.0.0.1:11434',clearKey:true})
    log.creative={served,picker:true,addressInvalidation:true,chat:true,reviewToGuide:true,offline:true,weights:true,saved:true,guideCancel:true,guideApply:true,adapter:true,fork:true,sent:desk.sent}
  }
  for (const [width,height] of [[960,640],[1280,720]]) {
    const size = {width,height}
    win.webContents.enableDeviceEmulation({screenPosition:'desktop',screenSize:size,viewPosition:{x:0,y:0},deviceScaleFactor:0,viewSize:size,scale:1})
    try {
      await wait(() => js(`innerWidth === ${width} && innerHeight === ${height}`), `设置视口 ${width}x${height}`)
      const metrics = await js(`(async () => {
        const metrics = {width:innerWidth,height:innerHeight,views:{},overflow:[],ellipsizedPaths:0};
        const required = {
          games:${deck} ? ['#deck-machine','#slot-target','#eink-window','#btn-pause','.rom-cart'] : ['#cnt-tier-adapted','#cnt-tier-community','#cnt-tier-other'],
          play:${deck} ? ['#stage-viewport','#deck-machine','#btn-pause'] : ['#btn-preview-sts2-curtain','#btn-preview-balatro-curtain','#btn-preview-inscryption-curtain','#btn-preview-stardew-curtain','#btn-preview-scorchpot-curtain'],
          weights:['#weight-create-form','.two-col-inline','.playbook-side-col'],
          studio:['#studio-game','#studio-input','#studio-draft-card','#btn-studio-try','#btn-studio-save'],
          workshop:['#workshop-list','#workshop-detail','#btn-workshop-import'],
          settings:['.experience-card','#pref-animations','#pref-reduce-motion','#pref-sound','#btn-settings-diagnostics','#btn-settings-preview-sts2','#btn-settings-preview-balatro']
        };
        const visible = el => el?.clientWidth > 0 && el.clientHeight > 0 && getComputedStyle(el).visibility === 'visible';
        for (const name of ${JSON.stringify(views)}) {
          document.querySelector('#nav-'+name).click();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const view = document.querySelector('#view-'+name);
          if (!visible(view) || !visible(document.querySelector('#btn-open-diagnostics'))) throw Error('页面或体检按钮不可见: '+name);
          for (const selector of required[name] || []) {
            if (!visible(document.querySelector(selector))) throw Error('控件不可见: '+selector);
          }
          if(${deck} && (name==='games'||name==='play')){
            const box=id=>document.querySelector(id).getBoundingClientRect();
            const machine=box('#deck-machine'),slot=box('#slot-target'),pause=box('#btn-pause');
            if(machine.left<innerWidth/2 || machine.right>innerWidth+1 || slot.top<0 || pause.bottom>innerHeight+1 || pause.width<48)throw Error('机身、槽口或急停越界 '+name);
            if(name==='games'){
              metrics.machineWidth=Math.round(machine.width);
              if(metrics.machineWidth!==(innerWidth===960?232:300))throw Error('机身宽度不符 '+metrics.machineWidth);
            }
            if(name==='play'){
              const stage=box('#stage-viewport');
              if(stage.right>machine.left+1 || stage.width<200 || stage.height<160 || stage.bottom>innerHeight+1)throw Error('原生画框边界异常');
              for(let el=document.querySelector('#stage-viewport');el;el=el.parentElement){
                const style=getComputedStyle(el);
                if(style.transform!=='none' && !new DOMMatrix(style.transform).isIdentity || parseFloat(style.zoom)!==1)throw Error('原生画框祖先发生变换 '+el.id);
              }
              metrics.stage=[stage.x,stage.y,stage.width,stage.height];
            }
          }
          metrics.views[name] = 0;
          for (const el of document.querySelectorAll('html,body,main,header,nav,section,aside,article,footer,form,fieldset,div,ul,ol,li,details,summary,label,button')) {
            if (!visible(el)) continue;
            metrics.views[name]++;
            const dx = el.scrollWidth - el.clientWidth;
            if (dx <= 0) continue;
            // A path is a text leaf, not a container. Require its full tooltip and a bounded box.
            if (el.matches('.game-path[title]') && !el.childElementCount && el.title === el.textContent) {
              const css = getComputedStyle(el), box = el.getBoundingClientRect(), card = el.parentElement.getBoundingClientRect();
              if (css.textOverflow === 'ellipsis' && css.overflowX === 'hidden' && box.left >= card.left && box.right <= card.right) {
                metrics.ellipsizedPaths++;
                continue;
              }
            }
            metrics.overflow.push([name,el.id || el.className || el.tagName,dx]);
          }
        }
        return metrics;
      })()`)
      assert.deepEqual(Object.keys(metrics.views),views)
      assert.deepEqual(metrics.overflow,[],`${width}x${height} 横溢: ${JSON.stringify(metrics.overflow)}`)
      log.viewportChecks.push(metrics)
      if(creative){
        await wait(()=>js(`!!document.querySelector('#btn-workshop-try')`),'接口试用按钮')
        await click('#btn-workshop-try');await shot(`workshop-${width}x${height}`,size)
        await click('#nav-studio');await shot(`studio-${width}x${height}`,size)
        assert(await js(`['#btn-studio-try','#btn-studio-save','#btn-studio-apply'].every(id=>{const el=document.querySelector(id);const r=el.getBoundingClientRect();return r.top>0 && r.bottom<=innerHeight && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el})`),'草稿操作按钮不在可点击位置')
      }
      await click('#nav-games')
      if(deck)await shot(`deck-${width}x${height}`,size)
    } finally {
      win.webContents.disableDeviceEmulation()
      await click('#nav-games')
    }
  }
  win.setSize(1320,840)
  await shot('games')
  if(deck && process.argv.includes('--require-local-art')){
    // Feed the offscreen renderer genuine pointer input, then cancel while inside the slot.
    // No launch is allowed in this instance; a live insertion is verified on the desktop.
    const {x,y,overX,overY}=await js(`(()=>{
      const cart=document.querySelector('#cart-grid .rom-cart[data-game-id="stardew"]').getBoundingClientRect();
      const slot=document.querySelector('#slot-target').getBoundingClientRect();
      return {x:Math.round(cart.x+cart.width/2),y:Math.round(cart.y+cart.height/2),
        overX:Math.round(slot.x+slot.width/2),overY:Math.round(slot.y+(slot.height-cart.height)/2+8)};
    })()`)
    const mouse=(type:string,x:number,y:number)=>win.webContents.sendInputEvent({type,x,y,button:'left',clickCount:1,modifiers:type==='mouseUp'?[]:['leftbuttondown']})
    win.webContents.focus()
    mouse('mouseDown',x,y)
    mouse('mouseMove',x+4,y)
    await sleep(50)
    assert(!await js(`!!document.querySelector('#drag-layer .drag-clone')`),'未到拖动阈值就抬起')
    mouse('mouseMove',x+8,y)
    await wait(()=>js(`!!document.querySelector('#drag-layer .drag-clone')`),'抬起卡带')
    mouse('mouseMove',overX,overY)
    await wait(()=>js(`document.querySelector('#deck-machine').classList.contains('door-open')`),'卡带进入吸附区')
    const drag=await js(`(async()=>{
      const copy=document.querySelector('#drag-layer .drag-clone');
      const orig=document.querySelector('#cart-grid .rom-cart[data-game-id="stardew"]');
      const art=await window.hubApi.getGameArt('stardew');
      const matrix=new DOMMatrix(getComputedStyle(copy).transform);
      return {scale:Math.hypot(matrix.a,matrix.b),tilt:Math.atan2(matrix.b,matrix.a)*180/Math.PI,
        emptySlot:!!orig.closest('.vacant') && getComputedStyle(orig).opacity==='0',
        realIcon:copy.querySelector('.cart-icon')?.src===art.icon,
        realCover:copy.querySelector('.cart-cover')?.src===art.cover};
    })()`)
    assert(drag.realIcon && drag.realCover && drag.emptySlot && Math.abs(drag.scale-1.025)<0.001 && Math.abs(drag.tilt)<=2.001,JSON.stringify(drag))
    await shot('drag-stardew')
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})
    await wait(()=>js(`!document.querySelector('#drag-layer .drag-clone,#cart-grid .vacant,#deck-machine.door-open')`),'Esc 归还卡带')
    mouse('mouseUp',overX,overY)
    assert(!desk.socket && !desk.sent)
    log.drag={...drag,escape:true}

    // Exercise externally initiated connections without starting a game, loader, or HTTP bridge.
    const fixture=new WebSocket(desk.url)
    try{
      await once(fixture,'open')
      fixture.send(JSON.stringify({game:'Stardew Valley',command:'startup'}))
      fixture.send(JSON.stringify({game:'Stardew Valley',command:'context',data:{message:'JunimoBridge 已连接 · 等待手动进入农场'}}))
      await wait(()=>desk.gameId==='stardew' && desk.context.length && desk.paused,'隔离菜单状态')
      await wait(()=>js(`!!document.querySelector('#docked-cart-holder .cart-icon')?.naturalWidth && !!document.querySelector('#eink-game-icon')?.naturalWidth`),'外部握手后同步露签和屏幕')
      const inserted=await js(`(async()=>{
        const get=s=>document.querySelector(s), box=s=>get(s).getBoundingClientRect();
        const icon=(await window.hubApi.getGameArt('stardew')).icon;
        const header=box('#docked-cart-holder .sticker-header'),lip=box('.aluminum-front-lip');
        const shown=s=>get(s).src===icon && get(s).naturalWidth>0 && box(s).width>0 && box(s).height>0;
        return {realIcon:shown('#docked-cart-holder .cart-icon') && shown('#eink-game-icon'),
          labelHeight:header.height,clearance:lip.top-header.bottom,
          waiting:/农场/.test(get('#eink-window').innerText),paused:/暂停|停手/.test(get('#eink-window').innerText),
          eject:/退带/.test(get('#btn-eject-or-launch').innerText)};
      })()`)
      assert(inserted.realIcon && inserted.waiting && inserted.paused && inserted.eject && inserted.labelHeight===25 && inserted.clearance>=-1,JSON.stringify(inserted))
      await shot('fixture-stardew-menu')
      assert(desk.paused && !desk.sent)
      await click('#btn-eject-or-launch')
      await wait(()=>!desk.socket && js(`!document.querySelector('#cart-grid .vacant') && !!document.querySelector('#cart-grid .rom-cart[data-game-id="stardew"]')`),'退带断开并归位')
      log.menuFixture={...inserted,ejected:true,sent:0}
    }finally{fixture.terminate()}
  }

  // 3. Long English 2000-char zero-overflow & pure-Chinese rail check at 1280x800
  win.setSize(1280, 800)
  await sleep(120)
  await click('#demo')
  await wait(() => desk.proposal, '初次连接')
  const mock = getMock()
  assert(desk.state().mock)
  const hugeEnglish =
    '## You are in combat\n### It is currently round 1\n# You currently have 3 Energy\n# You currently have 80 HP out of 80 max HP and 0 Block\n' +
    'LONG_ENGLISH_PAYLOAD_SENTINEL '.repeat(80)
  mock.pushContext(hugeEnglish)
  await sleep(220)
  const layoutCheck = await js(`(() => {
    const rail = document.getElementById('companion-rail').getBoundingClientRect();
    const drawer = document.getElementById('rail-drawer').getBoundingClientRect();
    const visibleMainText = document.getElementById('companion-rail').innerText;
    const rawCollapsed = document.getElementById('rail-drawer').classList.contains('collapsed');
    return {
      vh: window.innerHeight,
      vw: window.innerWidth,
      docScrollH: document.documentElement.scrollHeight,
      drawerBottom: Math.round(drawer.bottom),
      railBottom: Math.round(rail.bottom),
      rawCollapsed,
      leakedEnglish: visibleMainText.includes('LONG_ENGLISH_PAYLOAD_SENTINEL')
    };
  })()`)
  assert(layoutCheck.drawerBottom <= layoutCheck.vh + 2, 'bottom drawer overflowed viewport: ' + JSON.stringify(layoutCheck))
  assert(!layoutCheck.leakedEnglish, 'raw English leaked into collapsed main companion rail')
  log.overflowCheck = layoutCheck

  // 4. Multi-step plan + semi single-step vs full-plan + auto 10-round speed check
  const ids = new Set<string>()
  const acks = new Set<string>()
  const record=(s: any) => {
    if (s.pending) ids.add(s.pending.id)
    if (s.lastResult) acks.add(s.lastResult.id)
  }
  desk.on('state',record)
  const beforeCalls = desk.llmCalls
  await click('[data-mode=semi]')
  await wait(() => desk.mode === 'semi' && desk.proposal, '半自动提案')
  await shot('v3-semi-plan')
  // Confirm single step (Option A default)
  const n0 = desk.sent
  await click('#btn-confirm')
  await wait(() => desk.accepted === n0 + 1, '只出第一步回执')
  await wait(() => desk.proposal, '第二步提案')
  // Confirm full remaining plan in semi-auto
  const proposalId=desk.proposal.proposalId
  assert(desk.proposal.steps.length>1,'未生成后续连招')
  const rendered=()=>js(`document.querySelector('#btn-confirm').dataset.id===${JSON.stringify(proposalId)} && !document.querySelector('#btn-confirm-all').disabled && !document.querySelector('#btn-confirm-all').hidden`)
  log.proposalRenderLag=!(await rendered())
  await wait(rendered,'等待第二步提案渲染')
  await click('#btn-confirm-all')
  await wait(() => mock.round >= 2 && desk.proposal, '整套连招完成第1回合')

  // Pause guard
  await click('#btn-pause')
  await wait(() => desk.paused, '急停')
  const sentAtPause = desk.sent
  await click('[data-mode=auto]')
  await sleep(180)
  assert.equal(desk.sent, sentAtPause)

  // Resume auto to finish 10 rounds
  await click('#btn-pause')
  await wait(() => mock.round >= 11 && desk.accepted >= 40, '托管跑完10回合')
  await shot('v3-auto-complete')
  assert.equal(desk.rejected, 0)
  desk.off('state',record)
  log.multiStepLoop = {
    rounds: mock.round - 1,
    accepted: desk.accepted,
    llmCalls: desk.llmCalls - beforeCalls,
    planHits: desk.planHits,
    stats: desk.state().stats,
  }
  assert(desk.planHits >= 20, 'expected multi-step plan hits >= 20, got ' + desk.planHits)

  // Disconnect & run draw-on-third mutation brake test!
  await click('#leave')
  await wait(() => !desk.socket, '断开第1局')
  await command('mock', { mutationMode: 'draw-on-third', mutationRound: 1, maxRounds: 2 })
  await wait(() => desk.proposal, '突变演示连接')
  const mockMut = getMock()
  await click('[data-mode=auto]')
  await wait(() => mockMut.mutationTriggered && /摸到了新牌/.test(desk.mutationNotice || desk.events.map((e: any) => e.message).join(' ')), '抽牌突变刹车')
  // Verify whirlwind_bonus was actually played before round 1 ended!
  await wait(() => mockMut.receivedActions.length >= 5, '重算并打出新摸的旋风斩后结束回合')
  const firstFive = mockMut.receivedActions.slice(0, 5)
  const bonusIdx = firstFive.findIndex((a: any) => a.data?.card_id === 'whirlwind_bonus')
  const endIdx = firstFive.findIndex((a: any) => a.name === 'end_turn')
  assert(bonusIdx === 3 && endIdx === 4, 'end_turn must NOT run before newly drawn card! ' + JSON.stringify(firstFive))
  log.mutationBrake = { triggered: true, bonusPlayedBeforeEndTurn: true, notice: desk.mutationNotice }
  await shot('v3-mutation-brake')
  await click('#leave')
  await wait(() => !desk.socket, '断开突变演示')

  // 5. Local MCP Server check
  const mcpSt = await mcp.start(0)
  assert(mcpSt.running)
  const initRes = await fetch(mcpSt.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + mcp.getToken() },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', clientInfo: { name: 'self-check' } } }),
  })
  assert.equal(initRes.status, 200)
  const sid=initRes.headers.get('mcp-session-id')
  assert(sid)
  await initRes.json()
  const headers={'Content-Type':'application/json',Authorization:'Bearer '+mcp.getToken(),'MCP-Session-Id':sid}
  const initialized=await fetch(mcpSt.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})})
  assert.equal(initialized.status,202)
  const toolsRes = await fetch(mcpSt.url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  })
  const toolsJson: any = await toolsRes.json()
  assert(toolsJson.result.tools.length >= 6)
  await mcp.stop()
  log.mcpSelfCheck = { ok: true, tools: toolsJson.result.tools.length }

  // 6. Dual-game Playbook (with loss > win weight priority) & Weight Library isolation + GitHub sts2-advisor compatibility
  playbooks.recordRunReflection(
    'sts2',
    { runId: 'sc-win', gameName: '杀戮尖塔 2', outcome: 'win', stageLabel: '第 3 幕 · 第 50 层', summary: '通关' },
    [{ title: '尖塔胜局节奏', lesson: '保持过牌流畅', situation: '战斗' }],
    'auto'
  )
  playbooks.recordRunReflection(
    'sts2',
    { runId: 'sc-loss', gameName: '杀戮尖塔 2', outcome: 'loss', stageLabel: '第 1 幕 · 第 8 层', summary: '未过关' },
    [{ title: '尖塔跳过杂牌', lesson: '超过18张后杂牌优先跳过', situation: '选牌阶段' }],
    'auto'
  )
  playbooks.addEntry('balatro', { title: '小丑牌保利息', lesson: '前期尽量维持 $25 吃满 $5 利息', situation: '商店', outcome: 'loss' })
  const stsPrompt = playbooks.selectForPrompt('sts2')
  const balPrompt = playbooks.selectForPrompt('balatro')
  assert.equal(stsPrompt[0].outcome, 'loss', 'failed reflection must outrank win reflection')
  assert(stsPrompt[0].weight > stsPrompt[1].weight, 'loss reflection weight must exceed win reflection weight')
  assert(stsPrompt.every((e: any) => !e.lesson.includes('利息')))
  assert(balPrompt.every((e: any) => !e.lesson.includes('跳过')))
  log.playbookIsolation = { sts2: stsPrompt.length, balatro: balPrompt.length, lossWeight: stsPrompt[0].weight, winWeight: stsPrompt[1].weight }

  if (weights) {
    const sampleTierPath = join(home, 'ironclad-sample.json')
    fs.writeFileSync(
      sampleTierPath,
      JSON.stringify({
        character: 'ironclad',
        cards: [
          { id: 'Bloodletting', baseTier: 'S', synergies: ['exhaust', 'scaling'], notes: 'Great energy' },
          { id: 'Armaments', baseTier: 'C', synergies: ['block'], notes: 'Slow' },
        ],
      })
    )
    const imported = await weights.importLocalFile('sts2', sampleTierPath, 'v0.111.1')
    assert.equal(imported.format, 'sts2-advisor-tiers')
    const guidance = weights.buildGuidanceForState('sts2', '## Card Reward\n- 放血 (Bloodletting)\n- 武装 (Armaments)', [])
    assert(guidance && guidance.matched.length === 2)
    assert.equal(weights.buildGuidanceForState('balatro', '- 放血', []), null)
    log.weightsSelfCheck = { ok: true, format: imported.format, matched: guidance.matched.length }
  }

  const builtinUrl = win.webContents.getURL()
  assert(info().builtin && info().activeSerial === 0)
  const checkedUpdate=async (cmd:string,...args:any[]) => {
    await update(cmd,...args)
    const versions = join(home,'versions')
    const slot = JSON.parse(fs.readFileSync(join(versions,'active-v2.json'),'utf8'))
    const current = info()
    assert(!slot.testing && slot.high === current.serial)
    if (slot.current) {
      assert(/^[a-f0-9-]{36}$/.test(slot.current) && current.activeSerial>0, '签名包未激活')
      if(cmd==='pull')assert.equal(current.activeSerial,slot.high)
      const dir = join(versions,slot.current)
      const manifest = JSON.parse(fs.readFileSync(join(dir,'runtime-manifest.json'),'utf8'))
      assert.equal(win.webContents.getURL(),pathToFileURL(join(dir,manifest.entries.ui)).href,'界面未从激活槽位加载')
    } else {
      assert(!slot.current && current.activeSerial === 0 && win.webContents.getURL() === builtinUrl,'未回到内置界面')
    }
    const {runtime} = await js('window.hubApi.runDiagnostics()')
    assert.equal(runtime.source,slot.current ? 'update' : 'builtin')
    assert.equal(runtime.serial,current.activeSerial)
    assert.equal(runtime.version,current.runtimeVersion)
    if(['0.9.0','1.0.0'].includes(current.runtimeVersion)){
      await wait(()=>js(`!!document.querySelector('#deck-machine') && !!document.querySelector('#cart-grid .rom-cart')`),'新版桌面激活')
    }
  }
  const next=process.argv.find(a=>a.startsWith('--self-check-next='))?.slice('--self-check-next='.length)
  if(next){
    const prior=process.argv.find(a=>a.startsWith('--self-check-hub='))?.slice('--self-check-hub='.length)
    assert(prior && isAbsolute(prior) && isAbsolute(next),'双槽验证需提供两个签名包绝对路径')
    await checkedUpdate('pull','',fs.readFileSync(prior))
    const first=basename(prior)==='runtime-v0.4.0.hub'?40:12
    assert.equal(info().activeSerial,first)
    assert.equal(info().runtimeVersion,first===40?'0.4.0':'0.9.0')
    log.hotUpdate=await checkSignedUpdate(root,info,checkedUpdate,next)
    assert.equal(log.hotUpdate.serial,41)
    assert.equal(log.hotUpdate.restoredSerial,first)
    for(const file of [prior,next])await assert.rejects(update('pull','',fs.readFileSync(file)),/已安装过/)
    assert.equal(info().activeSerial,first)
    await checkedUpdate('rollback')
    assert(info().builtin && info().serial===41)
    log.slotChain={serials:[first,41,first,0],replayBlocked:true,high:info().serial}
  }else log.hotUpdate=await checkSignedUpdate(root,info,checkedUpdate)
  return { ...log, ok: log.hotUpdate.ok }
}

export async function checkSignedUpdate(root:string,info:()=>any,update:Function,
  explicit=process.argv.find(a=>a.startsWith('--self-check-hub='))?.slice('--self-check-hub='.length)){
  const before=info()
  // The portable launcher starts Electron in its extraction directory. Resolve relative
  // names beside the EXE, including the documented .\dist\file.hub from the project root.
  let source = explicit ?? join(root,'runtime-v'+before.runtimeVersion+'.hub')
  if (explicit && !isAbsolute(explicit) && process.env.PORTABLE_EXECUTABLE_DIR) {
    const fromParent = resolve(dirname(root),explicit)
    source = dirname(fromParent).toLowerCase() === root.toLowerCase() ? fromParent : resolve(root,explicit)
  }
  if(!fs.existsSync(source)) return {ok:false,skipped:true,reason:'缺少签名更新包'}
  const raw=fs.readFileSync(source)
  await update('pull','',raw)
  const loaded=info()
  assert(!loaded.builtin && loaded.serial>before.serial,'更新未从签名包加载')
  if(!explicit) assert.equal(loaded.runtimeVersion,before.runtimeVersion)
  if(basename(source).toLowerCase()==='runtime-v1.0.0.hub') {
    assert.equal(loaded.runtimeVersion,'1.0.0')
    assert.equal(loaded.activeSerial,41)
  }
  if(basename(source).toLowerCase()==='runtime-v0.9.0.hub') {
    assert.equal(loaded.runtimeVersion,'0.9.0')
    assert.equal(loaded.activeSerial,12,'v0.9.0 发行序号不符')
  }
  if(basename(source).toLowerCase()==='runtime-v0.8.0.hub') {
    assert.equal(loaded.runtimeVersion,'0.8.0')
    assert.equal(loaded.activeSerial,11,'v0.8.0 发行序号不符')
  }
  if(basename(source).toLowerCase()==='runtime-v0.7.0.hub') {
    assert.equal(loaded.runtimeVersion,'0.7.0')
    assert.equal(loaded.activeSerial,10,'v0.7.0 候选包发行序号不符')
  }
  if(before.activeSerial!==undefined) assert.equal(loaded.activeSerial,loaded.serial)
  await update('rollback')
  const restored=info()
  assert.equal(restored.runtimeVersion,before.runtimeVersion)
  assert.equal(restored.builtin,before.builtin)
  assert.equal(restored.activeSerial,before.activeSerial)
  if(before.activeSerial!==undefined) assert.equal(restored.serial,loaded.serial)
  return {ok:true,before:before.runtimeVersion,installed:loaded.runtimeVersion,builtin:loaded.builtin,
    serial:loaded.activeSerial ?? loaded.serial,rolledBack:true,restoredSerial:restored.activeSerial,highestSerial:restored.serial}

}
