'use strict';

function initCreative({api, state, setView, showToast, openConfirmModal}) {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const upgrade = '此功能需要新版主程序，请打开 AIplay.exe 1.0.0 或更高版本。';
  const kinds = {guide:'攻略', weights:'权重', adapter:'游戏接口'};
  const scopes = {reward:'选牌', combat:'战斗', shop:'商店', all:'通用'};
  const gameName = id => state.games.find(g=>g.id===id)?.name || ({'mock-spire':'模拟牌桌','paper-garden':'纸上花园','night-train':'夜班列车'})[id] || id;
  async function call(name,...args) {
    if (!api?.[name]) return {ok:false,error:upgrade};
    try { return await api[name](...args); }
    catch { return {ok:false,error:'主程序没有响应，请稍后重试。'}; }
  }
  const notice = res => { if (res.error) showToast(res.error,'error'); return res.ok; };
  function press(button, action) {
    button.onclick = async () => {
      button.disabled = true;
      try { await action(); } catch (e) { showToast(e.message,'error'); }
      finally { button.disabled = false; }
    };
  }

  // The list belongs to one particular form revision, including its unsaved key.
  let revision = 0, models = [];
  const modelStatus = $('cfg-models-status'), picker = $('cfg-model-select'), filter = $('cfg-model-filter');
  function invalidateModels() {
    revision++; models = []; filter.value = ''; picker.replaceChildren();
    $('model-picker').hidden = true;
    $('btn-fetch-models').disabled = false;
    modelStatus.textContent = api?.listModels ? '也可手填模型名称' : upgrade;
  }
  function filterModels() {
    const matches = models.filter(name=>name.toLowerCase().includes(filter.value.trim().toLowerCase()));
    picker.replaceChildren(new Option(matches.length?'选择模型…':'没有匹配项',''), ...matches.map(name=>new Option(name,name)));
    if (matches.includes($('cfg-model').value)) picker.value = $('cfg-model').value;
    modelStatus.textContent = `显示 ${matches.length} / ${models.length} 个 · 选好后保存配置`;
  }
  filter.oninput = filterModels;
  picker.onchange = () => {
    if (!picker.value) return;
    $('cfg-model').value = picker.value;
    $('cfg-model').dispatchEvent(new Event('input',{bubbles:true}));
  };
  for (const id of ['cfg-base','cfg-provider','cfg-key','clear-key']) {
    $(id).addEventListener(id==='cfg-provider'||id==='clear-key'?'change':'input',()=>{
      if (id!=='cfg-key') $('cfg-key').value = '';
      invalidateModels();
    });
  }
  $('btn-fetch-models').onclick = async () => {
    invalidateModels();
    const ticket = revision;
    $('btn-fetch-models').disabled = true;
    modelStatus.textContent = '正在读取模型列表…';
    const r = await call('listModels',{provider:$('cfg-provider').value,baseUrl:$('cfg-base').value.trim(),
      apiKey:$('cfg-key').value.trim(),clearKey:$('clear-key').checked});
    if (ticket!==revision) return;
    $('btn-fetch-models').disabled = false;
    if (!r.ok) { modelStatus.textContent = r.error || '已取消'; return; }
    models = r.models;
    $('model-picker').hidden = false;
    filterModels();
  };
  invalidateModels();

  const examples = {
    chat:'我总是在最后一回合贪伤害，怎么判断该不该留防御？',
    guide:'选牌时先看缺不缺过牌。打击不值得再拿，但战斗能斩杀就直接打。',
    weights:'选牌：耸肩无视 82，防御 45，打击 30',
    adapter:'water_left: 给左边干燥的薄荷浇水\nwait: 等待下一轮'
  };
  const help = {
    chat:'聊游戏，也可以聊别的。复盘时请贴出关键局面，工作台不会自动读取牌桌。',
    guide:'用一句话写下「什么时候，怎么做，什么情况下例外」。离线可直接收录 220 字以内的经验。',
    weights:'说说你在什么局面喜欢哪张牌。离线时请写上分数，例如「选牌：打击 30，防御 45」。',
    adapter:'描述你的游戏、玩家看见的局面和可以做的事。离线用「动作名: 动作说明」，每行一个；右页可编辑观测。'
  };
  const game = $('studio-game'), offline = $('studio-offline'), input = $('studio-input'), thread = $('studio-thread');
  let mode = 'chat', active = '', session, epoch = 0, busy = false, initialized = false;
  const sessions = new Map();
  function chooseGame(id) {
    const games = new Map([['sts2','杀戮尖塔 2'],['mock-spire','模拟牌桌']]);
    for (const g of state.games) games.set(g.id,g.name);
    if (!games.has(id)) games.set(id,gameName(id));
    game.replaceChildren(...Array.from(games,([key,name])=>new Option(name,key)));
    game.value = id;
  }
  function setBusy(value) {
    busy = value;
    $('btn-studio-cancel').hidden = !busy;
    $('btn-studio-send').disabled = busy;
    $('btn-studio-send').textContent = busy?'正在写…':offline.checked?'离线整理':'发送';
  }
  function stop() {
    epoch++;
    if (busy) void call('cancelStudio');
    setBusy(false);
  }
  function drawThread() {
    thread.replaceChildren();
    if (!session.messages.length) {
      thread.append(el('span',offline.checked?'本机整理　/　不用模型':'新对话　/　只发送本栏消息','folio'),el('p',help[mode]));
      thread.append(el('p','试试这样写：'+examples[mode],'writing-sample'));
    }
    for (const msg of session.messages) {
      const row = el('div',null,'utterance '+msg.role);
      row.append(el('b',msg.role==='user'?'我':offline.checked?'离线整理':'AIplay'),el('p',msg.content));
      thread.append(row);
    }
    if(mode==='chat' && !offline.checked && session.messages.at(-1)?.role==='assistant') {
      const reuse=el('button','把这次复盘带去写攻略 →','sub-nav-link');
      reuse.onclick=()=>{
        const summary=session.messages.slice(-2).map(x=>x.content).join('\n');
        switchSession('guide');
        session.input=input.value=('把这次复盘提炼成一条可复用的攻略：\n'+summary).slice(0,16000);
        input.focus();
      };
      thread.append(reuse);
    }
    thread.scrollTop = thread.scrollHeight;
  }
  function drawDraft() {
    $('studio-try-output')?.remove();
    $('studio-intro').hidden = !!session.draft;
    $('studio-draft-card').hidden = !session.draft;
    if (session.draft) renderItem('studio',session.draft);
    else $('studio-draft-card').replaceChildren();
  }
  function switchSession(next=mode) {
    const key = JSON.stringify([next,game.value,offline.checked]);
    if (active!==key) {
      stop(); active=key; mode=next;
      if (!sessions.has(key)) sessions.set(key,{messages:[],input:''});
      session=sessions.get(key);
      input.value=session.input;
      drawThread(); drawDraft();
    }
    input.placeholder = examples[mode];
    for (const btn of document.querySelectorAll('[data-mode]')) btn.classList.toggle('active',btn.dataset.mode===mode);
    $('studio-status').textContent = !api?.studioChat ? upgrade : offline.checked ? '离线整理仅用本机规则。自由聊天请配置模型后取消勾选。' :
      `当前模型：${state.desk?.update?.config?.model || '请先配置'} · 只发送当前对话，退出程序后清空。`;
  }
  for (const btn of document.querySelectorAll('[data-mode]')) btn.onclick=()=>switchSession(btn.dataset.mode);
  offline.onchange = game.onchange = ()=>switchSession();
  input.oninput=()=>{ session.input=input.value; };
  $('studio-example').onclick=()=>{ session.input=input.value=examples[mode]; input.focus(); };
  $('studio-clear').onclick=async()=>{
    if(session.draft && !await openConfirmModal({title:'清空这页？',message:'当前对话和右页草稿会一起清空。已收藏的作品仍在工坊里。',confirmLabel:'清空'}))return;
    stop(); sessions.delete(active); active=''; switchSession();
  };
  $('btn-studio-cancel').onclick=()=>{ stop(); showToast('已停止，输入仍在。'); };
  input.onkeydown=e=>{ if (!e.isComposing && e.ctrlKey && e.key==='Enter') $('btn-studio-send').click(); };
  $('btn-studio-send').onclick=async()=>{
    const content=input.value.trim();
    if (!content || busy) return input.focus();
    const messages=[...session.messages,{role:'user',content}].slice(-20);
    const ticket=++epoch;
    setBusy(true);
    const r=await call('studioChat',{mode,gameId:game.value,messages,offline:offline.checked});
    if(ticket!==epoch)return;
    setBusy(false);
    if(!notice(r))return;
    if(input.value.trim()===content) input.value=session.input='';
    session.messages=[...messages,{role:'assistant',content:r.text}].slice(-20);
    drawThread();
    if(r.draft){
      if(session.draft && !await openConfirmModal({title:'换成新草稿？',message:`刚整理好「${r.draft.title}」。替换后会丢弃右页未保存的修改。`,confirmLabel:'换成新稿',cancelLabel:'保留原稿'}))return;
      if(ticket===epoch){session.draft=r.draft;drawDraft();}
    }
  };

  async function fork(item) {
    if(!api?.saveWorkshop)return showToast(upgrade,'warn');
    const target=JSON.stringify([item.kind,item.gameId,initialized?offline.checked:!(state.desk?.update?.config?.enabled && ['openai','ollama'].includes(state.desk.update.config.provider))]);
    if(sessions.get(target)?.draft && !await openConfirmModal({title:'替换未保存的草稿？',message:'只替换这个游戏和模式下的草稿，原作和收藏都会保留。',confirmLabel:'替换草稿'}))return;
    stop();setView('studio');chooseGame(item.gameId);switchSession(item.kind);
    session.draft=structuredClone(item);delete session.draft.builtin;delete session.draft.id;
    session.draft.title=(item.title.slice(0,43)+' · 改稿');session.draft.author='我';drawDraft();
    showToast('可以直接编辑右页。左栏发消息会生成另一份草稿。');
  }

  // Build controls from known fields only. No model or file content is interpreted as markup.
  function renderItem(place,item) {
    const editing=place==='studio', b=item.body, adapter=item.kind==='adapter';
    const container=editing?$('studio-draft-card'):$('workshop-detail');
    container.replaceChildren();container.scrollTop=0;
    const card=editing?el('div',null,'proof-body'):container;
    if(editing)container.append(card);
    const origin=editing?'可编辑草稿':item.builtin?'内置':item.id?'我的作品':'文件预览 · 未收藏';
    card.append(el('span',`${origin}　/　${kinds[item.kind]}　/　${gameName(item.gameId)}`,'folio'));
    const output=el('div',null,'try-output');output.id=place+'-try-output';output.setAttribute('role','status');
    function field(parent,obj,key,label,max,options) {
      const wrap=el('label',label,'proof-field');
      const control=el(options?'select':max>100?'textarea':'input');
      if (options) for (const [value,text] of Object.entries(options)) control.add(new Option(text,value));
      else if(typeof obj[key]==='number') {control.type='number';control.min=key==='weight'?0.5:0;control.max=key==='weight'?5:100;control.step=key==='weight'?0.1:1;}
      else control.maxLength=max;
      control.value=obj[key]??'';
      control.oninput=()=>{obj[key]=control.type==='number'?control.valueAsNumber:control.value;output.replaceChildren();};
      wrap.append(control);parent.append(wrap);
    }
    if (editing) {
      const row=el('div',null,'proof-row');card.append(row);
      field(row,item,'title','标题',48);field(row,item,'author','作者',32);
      field(card,item,'description','简介',180);
    } else {
      card.append(el('h2',item.title),el('p',`${item.author}　·　${item.description || '暂无简介'}`,'muted'));
    }
    if(item.kind==='guide') {
      if(editing){field(card,b,'situation','适用局面',40);field(card,b,'weight','重视程度',5);field(card,b,'lesson','攻略正文',220);}
      else card.append(el('h3',`${b.situation || '通用'}　× ${b.weight}`),el('p',b.lesson,'lesson'));
    } else if(adapter){
      if(editing){field(card,b,'game','游戏协议名称',90);field(card,b,'context','观测样本',2400);}
      else card.append(el('h3',b.game),el('p',b.context,'lesson'));
    } else if(editing){
      const row=el('div',null,'proof-row');card.append(row);
      field(row,b,'scope','适用局面',0,scopes);field(row,b,'skipThreshold','跳过阈值',100);
    } else card.append(el('h3',`${scopes[b.scope]}　/　跳过阈值 ${b.skipThreshold}`));
    const rows=adapter?b.actions:b.entries;
    if(rows){
      const list=el('div',null,'score-list');card.append(list);
      const buildRows=()=>{
        list.replaceChildren();output.replaceChildren();
        rows.forEach((entry,i)=>{
          const row=el('div',null,'proof-row');list.append(row);
          if(editing){
            if(adapter){field(row,entry,'name','动作名',48);field(row,entry,'description','动作说明',180);}
            else {
              field(row,entry,'id','名称',64);field(row,entry,'score','评分',100);field(row,entry,'notes','理由',180);
              const aliases=el('input');aliases.value=entry.aliases.join('，');aliases.placeholder='别名用逗号分隔';aliases.setAttribute('aria-label','别名');
              aliases.oninput=()=>{entry.aliases=aliases.value.split(/[,，]/).map(x=>x.trim()).filter(Boolean);output.replaceChildren();};row.append(aliases);
            }
            const del=el('button','移除','sub-nav-link');del.disabled=rows.length===1;del.onclick=()=>{rows.splice(i,1);buildRows();};row.append(del);
          } else {
            row.append(el('b',adapter?entry.name:entry.id+'　'+entry.score+' 分'),el('span',adapter?entry.description:[entry.aliases.join(' / '),entry.notes].filter(Boolean).join(' · ')));
          }
        });
        if(editing && rows.length<(adapter?24:100)){
          const add=el('button',adapter?'+ 添加动作':'+ 添加评分','sub-nav-link');
          add.onclick=()=>{rows.push(adapter?{name:'',description:''}:{id:'',score:50,aliases:[],notes:''});buildRows();list.scrollTop=list.scrollHeight;};list.append(add);
        }
      };
      buildRows();
    }
    const testRow=el('div',null,'head-actions'), scene=el('input');scene.id=place+'-try-scene';
    scene.maxLength=3000;scene.placeholder=adapter?'可换一段观测，留空用样例':'输入局面，或直接试一手';scene.setAttribute('aria-label','试用局面');
    scene.oninput=()=>output.replaceChildren();testRow.append(scene);
    const actions=el('div',null,'head-actions');
    if(editing) {
      const tools=el('div',null,'proof-tools');tools.append(testRow,actions);container.append(tools);
      $('studio-thread').after(output);
    }else card.append(testRow,output,actions);
    function button(id,label,fn,parent=actions) {
      const btn=el('button',label,'paper-btn small'+(id==='try'?' primary':''));btn.id=`btn-${place}-${id}`;
      press(btn,fn);parent.append(btn);
    }
    button('try','试一手',async()=>{
      const r=await call('tryWorkshop',item,scene.value);
      output.textContent=r.ok?r.lines.join('\n'):r.error;
    },testRow);
    if(!editing)button('fork','拿来改写',()=>fork(item));
    if(editing || item.builtin || !item.id)button('save',editing?'存入工坊':'收藏副本',async()=>{
      const r=await call('saveWorkshop',item);if(!notice(r))return;
      showToast('已存入「我的」，尚未应用到游戏。');
      if(!editing){selectKind('mine');$('workshop-search').value='';await refresh(r.item.id);}
    });
    if(!adapter)button('apply','应用到游戏',async()=>{
      const copy=structuredClone(item);
      if(!await openConfirmModal({title:`应用到《${gameName(copy.gameId)}》？`,message:`「${copy.title}」将写入并启用，之后可能作为参考发送给配置的模型。`,confirmLabel:'确认应用'}))return;
      const r=await call('applyWorkshop',copy);if(notice(r))showToast(r.message);
    });
    button('export','导出投稿包',async()=>{if(notice(await call('exportWorkshop',item)))showToast('投稿包已保存。');});
    if(adapter){
      button('export-bridge','导出演练桥',async()=>{if(notice(await call('exportAdapter',item)))showToast('已导出。用 Node.js 24 手动运行，演练桥不会操作游戏。');});
      card.append(el('small','演练只验证观测和动作注册。接入真实游戏还需要对应的游戏插件。'));
    }
    if(!editing && !item.builtin && item.id)button('remove','移除',async()=>{
      if(await openConfirmModal({title:'移除个人作品？',message:'已应用的攻略和权重会保留。',danger:true,confirmLabel:'移除'}) && notice(await call('removeWorkshop',item.id)))await refresh();
    });
  }

  let items=[], kind='all', selected='', version=0;
  function drawList() {
    const needle=$('workshop-search').value.trim().toLowerCase();
    const matches=items.filter(x=>(kind==='all'||kind===x.kind||kind==='mine'&&!x.builtin) &&
      [x.title,x.author,x.description,x.gameId,gameName(x.gameId)].join(' ').toLowerCase().includes(needle));
    const list=$('workshop-list'), detail=$('workshop-detail');
    list.replaceChildren();detail.replaceChildren();
    const current=matches.find(x=>x.id===selected)||matches[0];
    if(!current){list.textContent='这里还没有符合条件的作品。';detail.textContent='换个关键词，或去工作台创作一份。';return;}
    selected=current.id;
    for(const item of matches){
      const btn=el('button',null,'work-slip');
      btn.setAttribute('aria-pressed',String(item===current));
      btn.append(el('small',`${item.builtin?'内置':'我的'}　/　${kinds[item.kind]}　·　${gameName(item.gameId)}`),el('b',item.title));
      btn.onclick=()=>{selected=item.id;drawList();};list.append(btn);
    }
    renderItem('workshop',current);
  }
  function selectKind(value){
    kind=value;selected='';
    for(const btn of document.querySelectorAll('[data-ws-kind]')) btn.classList.toggle('active',btn.dataset.wsKind===kind);
  }
  async function refresh(id) {
    const ticket=++version;
    const r=await call('listWorkshop');if(ticket!==version)return;
    $('workshop-status').textContent=r.ok?`本地作品库 · ${r.items.length} 份作品 · 投稿包可互传，导入只预览。`:r.error;
    items=r.items||[];if(id)selected=id;drawList();
  }
  for(const btn of document.querySelectorAll('[data-ws-kind]')) btn.onclick=()=>{selectKind(btn.dataset.wsKind);drawList();};
  $('workshop-search').oninput=drawList;
  press($('btn-workshop-refresh'),()=>refresh());
  press($('btn-workshop-import'),async()=>{
    const r=await call('importWorkshop');if(!notice(r))return;
    version++;selected='';
    for(const btn of document.querySelectorAll('.work-slip'))btn.setAttribute('aria-pressed','false');
    renderItem('workshop',r.item);
  });
  return {
    fork,
    async fromProfile(gameId,id){
      const res=await call('workshopProfile',gameId,id);
      if(notice(res))await fork(res.item);
    },
    enter(view){
      if(view==='workshop')void refresh();
      if(view!=='studio')return;
      if(!initialized){
        const c=state.desk?.update?.config;
        offline.checked=!(c?.enabled && ['openai','ollama'].includes(c.provider));initialized=true;
      }
      chooseGame(game.value);switchSession();
    },
    configChanged(){
      invalidateModels();stop();
      // Never replay a previous provider's conversation to the next one.
      for(const [key,value] of sessions) {
        if(!JSON.parse(key)[2]) {value.messages=[];value.input='';}
      }
      active='';session=null;initialized=false;
      thread.replaceChildren();input.value='';$('studio-draft-card').replaceChildren();$('studio-try-output')?.remove();
      if(state.view==='studio')switchSession();
    }
  };
}
