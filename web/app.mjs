import {privacyUI} from './privacy.mjs'
import {paintPair,customize,pairs,presets} from './palette.mjs'
import {workbench} from './workbench.mjs'
import {nativePages,revisionStore} from './revisions.mjs'
import {makeEditing} from './editing.mjs'
import {layout,layoutControls,bindLayout} from './formatting.mjs'
import {createChat} from './chat.mjs'
import {manualUI} from './manual.mjs'
import {folderUI} from './folder.mjs'
import {practiceUI} from './practice.mjs'
import {WritingSession,mergeTimes,binding,validKey,freeKey,shortcuts,keyCombo,matchShortcut} from './writing.mjs'
import {uid,blank,addBook,bookCover,insert,primary,children,edit,merge,pack,unpack,derive,credentials,count,txt,b64,maxBytes,ipOK,lanIP} from './core.mjs'
import {icon,button as btn} from './icons.mjs'
import {phoneSync,receive} from './sync.mjs'
import {extract,split} from './import.mjs'
import {createConnectionUI} from './connect.mjs'
import {makeShelf} from './shelf.mjs'
import {makeBrowser} from './browse.mjs'
import {coverOptions,bindCoverPhoto} from './cover.mjs'
import {bindPress} from './press.mjs'
import {makeScrollRail} from './scroll.mjs'
import {windowsDrafts} from './drafts.mjs'
import {poster,draftArchive} from './export.mjs'

const $=s=>document.querySelector(s)
const android=window.AndroidInk, desktop=window.desktop
document.body.classList.toggle('android',!!android)
const store=revisionStore(nativePages(desktop,android),undefined,message=>toast(message))
let confidential=null,closingPrivate=false,quit=false
let drafts=desktop?.saveDrafts?windowsDrafts(desktop,store):null
async function nativeSave(k,data){
 const previous=recovery
 await api.write(await store.stage(k,data))
 await store.committed(previous)
}
const editor=$('#body'),title=$('#title'),dlg=$('dialog')
const refreshRail=makeScrollRail(editor,$('#scrollRail'))
const editing=makeEditing(editor,$('#editbar'),$('#bodyInk'),{
  options:()=>layout(db.settings),save:textChanged,search:()=>actions.search(),toast:message=>toast(message)
})
const hasKeyboard=()=>!android||document.documentElement.classList.contains('physical-keys')
const narrow=()=>matchMedia('(max-width:760px)').matches
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const now=()=>new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const date=n=>new Date(n).toLocaleString('zh-CN',{hour12:false})
const compact=(n,l,a=n,cls='')=>btn(n,l,a,false,cls)
const choice=(n,label,desc,act)=>'<button class="choice" data-act="'+act+'">'+icon(n)+'<span><strong>'+esc(label)+'</strong><small>'+esc(desc)+'</small></span>'+icon('right')+'</button>'
const field=(label,id,val='',type='text',extra='')=>'<label for="'+id+'">'+esc(label)+'</label><input type="'+type+'" autocomplete="off" id="'+id+'" value="'+esc(val)+'" '+extra+'>'
const pwdField=(label,id,extra='',hint='')=>'<label for="'+id+'">'+esc(label)+'</label><div class="pwd-wrap"><input type="password" autocomplete="off" id="'+id+'" '+extra+'><button type="button" class="pwd-eye" data-toggle-pwd="'+id+'" aria-label="显示密码" aria-pressed="false">'+icon('eye')+'</button></div>'+(hint?'<div class="field-hint" id="hint-'+id+'">'+hint+'</div>':'')
const submit=label=>'<button class="submit primary" type="submit">'+label+'</button>'
const link=(label,a)=>'<button class="link" data-act="'+a+'">'+label+'</button>'
const sep='<i class="sep"></i>',space='<i class="space"></i>'
const kindName={book:'书籍',volume:'分卷',chapter:'章节',person:'角色',material:'素材'}
const byId=id=>rows.find(r=>r.id===id)
const current=()=>byId(db?.current)
const byKey=(r)=>[r,...(r.parent?byKey(byId(r.parent)):[])]
const visible=r=>r&&!byKey(r).some(n=>n.gone)
const names=(r)=>byKey(r).reverse().map(n=>n.title).join('  /  ')
const coll=new Set(),positions=new Map()
let db,keys,rows=[],saveTimer,deadline,dirty=0,persisted=0,writing,serial=Promise.resolve(),toastTimer,autoTimer
let liveIp='',lastSync='',syncError='',synching=false,recovery=false,recentIds=[]
let initialRaw,activeAction={},lastMatch=-1
function bindPwdFeedback(pwdId,repeatId,minLen=10){
  const p=$('#'+pwdId),r=repeatId?$('#'+repeatId):null
  const updatePwd=()=>{
    const h=$('#hint-'+pwdId)
    if(!p||!h)return
    const n=p.value.length,trimmed=p.value.trim().length
    const pct=Math.min(100,Math.round((trimmed/minLen)*100))
    const ok=trimmed>=minLen
    const msg=n===0?'至少 '+minLen+' 位字符，建议混合字母与数字':ok?'长度达标，请牢记口令':'还需 '+Math.max(1,minLen-trimmed)+' 位'
    h.className='field-hint'+(ok?' ok':'')
    h.innerHTML='<div class="strength-bar"><div class="strength-fill'+(ok?' ok':'')+'" style="width:'+pct+'%"></div></div><span>'+msg+'</span>'
  }
  const updateRepeat=()=>{
    const h=repeatId?$('#hint-'+repeatId):null
    if(!r||!p||!h)return
    if(!r.value){h.className='field-hint';h.textContent='';return}
    const match=r.value===p.value
    h.className='field-hint '+(match?'ok':'warn')
    h.textContent=match?'两次输入一致':'两次输入不一致'
  }
  if(p){p.addEventListener('input',()=>{updatePwd();updateRepeat()});updatePwd()}
  if(r){r.addEventListener('input',updateRepeat);updateRepeat()}
}
const api={
  read:async prev=>desktop?desktop.load(prev):android?android.load(prev):localStorage.getItem(prev?'prev':'library'),
  write:async raw=>{
    if(desktop)await desktop.save(raw,recovery)
    else if(android){if(!android.save(raw,recovery))throw Error('无法写入书库，请检查剩余空间')}
    else{
      const last=localStorage.getItem('library')
      if(last&&!recovery)localStorage.setItem('prev',last)
      localStorage.setItem('library',raw)
    }
    recovery=false
  },
  export:async(name,bytes)=>{
    name=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
    if(desktop)return desktop.exportFile(name,b64(bytes))
    if(android)return new Promise((resolve,reject)=>{
      const mime={txt:'text/plain',png:'image/png',zip:'application/zip',ym:'application/octet-stream'}[name.split('.').pop()]
      window.exportDone=status=>{window.exportDone=null;status<0?reject(Error('无法写入文件')):resolve(!!status)}
      android.exportFile(name,mime,b64(bytes))
    })
    const a=document.createElement('a')
    a.download=name;a.href=URL.createObjectURL(new Blob([bytes]));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);return true
  }
}
function toast(msg){
  const n=$('#notice')
  n.textContent=msg;n.hidden=false
  if(n.showPopover){if(!n.hasAttribute('popover'))n.setAttribute('popover','manual');if(!n.matches(':popover-open'))n.showPopover()}
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>{n.hidePopover?.();n.hidden=true},3600)
}
const error=e=>toast(e.message||'操作失败，请重试')
async function attempt(fn){try{await fn()}catch(e){error(e)}}
let stopScan
function close(){stopScan?.();stopScan=null;dlg.classList.remove('sheet');delete dlg.dataset.manual;delete dlg.dataset.sync;delete dlg.dataset.connect;delete dlg.dataset.merge;dlg.close();$('#dialog').replaceChildren();activeAction={}}
function modal(heading,body,actions={},onSubmit){
  close()
  $('#dialog').innerHTML='<div class="row head"><h2>'+esc(heading)+'</h2>'+space+compact('close','关闭','dismiss')+'</div>'+body
  activeAction=actions
  dlg.showModal()
  const form=dlg.querySelector('form')
  if(form)wire(form,onSubmit)
  const first=dlg.querySelector('input:not([type=checkbox]):not([type=range])')
  if(first&&(!android||hasKeyboard())&&!$('#practice')){first.focus();first.select()}
}
function wire(form,fn){
  form.onsubmit=e=>{
    e.preventDefault()
    const submitter=form.querySelector('[type=submit]')
    if(submitter.disabled)return
    submitter.disabled=true
    attempt(async()=>{try{await fn()}finally{submitter.disabled=false}})
  }
}
function confirmBox(label,info,action,ok='确定'){
  modal(label,'<p>'+esc(info)+'</p><div class="actions row">'+link('取消','dismiss')+'<button class="primary" data-act="go">'+ok+'</button></div>',{go:()=>{close();return action()}})
}
function status(){
  const el=$('#saved')
  el.className=''
  el.innerHTML=dirty!==persisted?'保存中…':icon('check')+(drafts?'已保存 TXT':'已加密保存')
}
function changed(){
  dirty++;status();clearTimeout(saveTimer)
  saveTimer=setTimeout(()=>attempt(flush),400)
  deadline??=setTimeout(()=>attempt(flush),2200)
}
function draftNotice(change){
  if(!change)return
  if(change.branches)toast('TXT 与应用同时有修改，已保留分支，请对比合并')
  else if(change.missing)toast('已从恢复快照补回 '+change.missing+' 个缺失的 TXT')
  else if(change.updated)toast('已读入 '+change.updated+' 个外部修改的 TXT')
}
let scanDrafts=false,spaceHint=false
function warnCapacity(vault){
 if(spaceHint)return
 const chars=vault.rows.reduce((n,r)=>n+r.text.length+r.history.reduce((a,h)=>a+h.text.length,0)+(r.coverImage?.length||0),0)
 if(chars>maxBytes*.23){
   const used=new TextEncoder().encode(JSON.stringify(vault)).length
   if(used>maxBytes*.8){spaceHint=true;toast('书库快照接近备份与同步上限，请先导出 YM，再到书库空间整理历史')}
 }
}
async function flush(scan=false){
  if(drafts&&scan===true)scanDrafts=true
  clearTimeout(saveTimer);clearTimeout(deadline);deadline=null
  while(db&&(writing||dirty!==persisted||scanDrafts)){
    if(writing){await writing;continue}
    writing=(async()=>{
      try{
        for(let retry=0;;retry++){
          if(scanDrafts){
            scanDrafts=false
            const change=await drafts.refresh(db)
            if(change){dirty++;render();draftNotice(change)}
          }
          if(dirty===persisted){status();break}
          const target=dirty
          try{
            if(confidential){
              const {parent,entry,key,native}=confidential
              entry.raw=await pack(key,db)
              if(native)await native.save(keys,parent)
              else await nativeSave(keys,parent)
            }else if(drafts)await drafts.save(keys,db)
            else await nativeSave(keys,db)
          }catch(e){
            if(e.message!=='TXT_CHANGED'||retry>=2)throw e
            scanDrafts=true
            continue
          }
          persisted=target;status();warnCapacity(db)
          break
        }
      }catch(e){
        $('#saved').className='danger';$('#saved').textContent='保存失败 · 点击重试'
        if(drafts)throw Error(e.message==='TXT_CHANGED'?'外部编辑器正在写入，请稍后重试':e.message)
        throw Error(e.message?.includes('128 MiB')?e.message:'保存失败，请检查磁盘空间，先别退出')
      }
    })()
    try{await writing}finally{writing=null}
  }
}
function splash(body){
  $('#start').innerHTML='<div class="welcome"><div class="land"></div><div class="intro">'+body+'</div></div>'
}
function welcome(){
  splash('<div class="welcome-hero"><img class="welcome-mark" src="mark.svg" alt=""><h1>想要写作</h1><p class="welcome-sub">在本机写作，电脑和手机可通过局域网同步</p><div class="pills"><span>离线优先</span><span>'+(drafts?'TXT 明文存稿':'本地加密')+'</span><span>多端直连</span></div></div>'+
    choice('pen','开始写第一本书','新手 · 输入书名，自动创建第一卷和第一章','begin')+
    choice('book','导入已有书稿','从其他软件迁移 · Word、TXT 或整个文件夹','expert')+
    (android?choice('sync','连接电脑书库','扫描电脑二维码，输入同步密码','pair'):'')+
    '<div class="start-foot">'+link('从 .ym 加密备份恢复','restore')+'</div>')
}
async function localKey(wrapped=''){
 if(desktop)return desktop.localKey(wrapped)
 if(android){
   const result=android.deviceKey(wrapped)
   if(!result)throw Error('系统密钥不可用')
   return JSON.parse(result)
 }
 throw Error('请在 Windows 或 Android 应用内打开书库')
}
async function saveLocal(vault,migrating=false){
 const {secret,wrapped}=await localKey()
 const k={...await derive(secret),wrapped}
 if(drafts)await drafts.open(k,vault,{recovery,migrating})
 else await nativeSave(k,vault)
 recovery=false
 enter(vault,k)
}
async function setup(kind){
 const fresh=kind==='new'
 splash('<div class="step-row">'+link('返回','welcome')+'</div><h1>'+(fresh?'开始写第一本书':'本机书库')+'</h1>'+
   '<p>这台设备会自动打开书库。仅在同步时需要登录。</p><form>'+
   (fresh?field('书名','bookname','','text','required maxlength="100" placeholder="给故事起个名字"'):'')+
   submit(fresh?'开始写作':kind==='pair'?'连接电脑':'进入书库')+'</form>')
 const form=$('#start form')
 wire(form,async()=>{
   const name=$('#bookname')?.value.trim()
   if(fresh&&!name)throw Error('请填写书名')
   const next=blank()
   if(narrow())next.settings.size=18
   if(fresh)addBook(next,name)
   form.parentElement.inert=true
   try{await saveLocal(next)}finally{if(form.parentElement)form.parentElement.inert=false}
   if(kind==='pair')syncDialog();else tour(fresh)
   if(fresh&&hasKeyboard())editor.focus()
 })
 if(!fresh)form.requestSubmit()
 else if(!android)$('#bookname').focus()
}
async function unlock(raw,prev=false,restore=false){
 let wrapped
 try{wrapped=JSON.parse(raw).wrapped}catch{
   if(restore||prev)throw Error('文件无法读取，请选择其他备份')
   splash('<h1>本机存档损坏</h1>'+link('打开上次存档','previous')+link('本机自动备份','dailyRestore')+link('恢复备份','restore'))
   return
 }
 const open=async pass=>{
   const state=await store.open(pass,raw)
   if(wrapped&&desktop&&state.vault.settings?.gate&&!restore){
     splash('<h1>已锁定</h1><p>验证当前 Windows 用户后打开书库。</p><form>'+submit('使用 Windows Hello 打开')+'</form>')
     await new Promise(resolve=>wire($('#start form'),async()=>{await privacy.verify();resolve()}))
   }
   if(prev||restore){state.vault.device=uid();state.vault.sync=null}
   const migrating=drafts&&!restore&&!prev&&state.vault.txtFormat!==1&&state.vault.rows.some(r=>r.kind==='chapter'&&!r.gone)
   const start=async()=>{
     if(wrapped&&!restore){
       state.keys.wrapped=wrapped
       let change
       if(drafts)change=await drafts.open(state.keys,state.vault,{recovery:prev,migrating})
       else if(prev){recovery=true;await nativeSave(state.keys,state.vault)}
       enter(state.vault,state.keys)
       draftNotice(change)
     }else{
       recovery=prev
       await saveLocal(state.vault,migrating)
     }
   }
   if(migrating){
     splash('<h1>改用 TXT 保存正文</h1><p>每章一个 UTF-8 文件，按书籍和分卷整理。能访问这个目录的人也能阅读正文。</p>'+
       '<p>%LOCALAPPDATA%\\YinmoWriter\\书稿</p><p>原加密书库会单独保留。以后启动直接打开，无需再次确认。</p>'+
       '<form>'+submit('迁移并打开')+'</form>'+link('打开书稿目录','draftFolder'))
     wire($('#start form'),start)
   }else if(drafts){
     try{await start()}catch(e){
       splash('<h1>无法打开书稿</h1><p>'+esc(e.message)+'</p>'+link('打开书稿目录','draftFolder')+link('重试','boot'))
     }
   }else await start()
 }
 if(wrapped){
   try{await open((await localKey(wrapped)).secret);return}
   catch{
     splash('<h1>无法打开本机书库</h1><p>系统密钥不可用或文件损坏。请在原设备上重试，或从备份恢复。</p>'+link('重试','boot')+link('打开上次存档','previous')+link('本机自动备份','dailyRestore')+link('恢复备份','restore'))
     return
   }
 }
 splash('<h1>'+(restore?'恢复加密备份':'升级旧书库')+'</h1><p>'+(restore?'输入导出时设置的备份口令。':'只需输入一次旧版的本机口令。之后这台设备将自动打开书库。')+'</p>'+
   '<form>'+pwdField(restore?'备份口令':'旧版口令','pwd','required')+submit(restore?'恢复书库':'打开并升级')+'</form>'+
   '<div class="start-foot">'+(restore||prev?link('返回','boot'):link('打开上次存档','previous'))+'</div>')
 wire($('#start form'),async()=>{
   const panel=$('#start')
   panel.inert=true
   try{await open($('#pwd').value)}catch(e){throw Error(e.name==='OperationError'?'旧口令错误或文件损坏':e.message)}
   finally{panel.inert=false}
 })
}
async function boot(){
  initialRaw=await api.read(false)
  if(initialRaw==='error')return splash('<h1>无法读取书库</h1>'+link('重试','boot')+link('本机自动备份','dailyRestore'))
  if(initialRaw)await unlock(initialRaw)
  else welcome()
}
async function dailyRestore(){
 const days=await store.list()
 modal('本机自动备份','<p>每天首次保存非空书稿时生成独立加密副本，保留 7 天。仅可在原设备打开。恢复会替换当前索引并停用同步，Windows 会核对现存的 TXT。</p>'+
    (days.map((day,i)=>choice('clock',day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6),'恢复本机加密书库','archive'+i)).join('')||'<p>没有自动备份</p>'),
    Object.fromEntries(days.map((day,i)=>['archive'+i,()=>confirmBox('确认恢复 '+day+' 的存档？','将替换当前索引，可能缺少最近的修改。',async()=>unlock(await store.restore(day),true),'恢复')])))
}

const bench=workbench({$,modal,close,esc,toast,db:()=>db,rows:()=>rows,changed,flush,output:api.export,open:openChapter,current,attempt,
  record:(delta,id,type)=>{session.type(delta,id,type);clearTimeout(treeTimer);treeTimer=setTimeout(tree,450)}
})
$('#refText').addEventListener('blur',pauseTime)
const shelf=makeShelf($('#library'),{
  esc,btn,icon,rowCount,changed,bookId:()=>current()&&bookId(),
  db:()=>db,rows:()=>rows,open:openChapter,create,menu,
  focusEditor:()=>{words();if(current()&&hasKeyboard())editor.focus({preventScroll:true})}
})
const browser=makeBrowser($('#switcher'),{
  rows:()=>rows,db:()=>db,esc,rowCount,open:openChapter,create,manage:menu,home:showShelf,changed
})
function leaveDesk(){
  bench.hide()
  close();chat.hide();hideNotes();focus(false);remember();pauseTime()
  document.body.classList.remove('drawer','catalog-open')
  $('#findbar').hidden=true;$('#tour').hidden=true
}
function showShelf(id){
  leaveDesk()
  browser.hide()
  shelf.show(false,id)
}
function switchBooks(){
  const id=shelf.visible?shelf.selected:bookId()
  leaveDesk()
  shelf.hide(false)
  browser.show(id)
}
function enter(vault,k){
  lastSync=vault.sync?.lastAt?date(vault.sync.lastAt):''
  db=vault;keys=k;initialRaw=null;dirty=persisted=0;recentIds=[]
  document.body.classList.add('in-editor')
  $('#start').replaceChildren();$('#start').hidden=true;$('main').hidden=false
  session=new WritingSession(db);checkpoint=0
  practice=practiceUI({$,session,modal,close,changed,toast,confirmBox,editor,tick,esc})
  if(!confidential)chat.init(k)
  volume()
  $('#nav').innerHTML=compact('back','返回切书页','switchBooks')+compact('bars','目录','panel')+btn('library','书架','library',true,'shelf-entry')+compact('pen','返回编辑器','leaveShelf','shelf-back')
  $('#new').innerHTML=compact('search','搜索','filter')+compact('sort','排序')+compact('fold','折叠或展开')+compact('dots','更多','catalogMore')
  $('#foot').innerHTML=btn('library','书架','library',true,'foot-shelf')+btn('import','导入','import')+space+compact('trash','回收站')+compact('help','使用指南')+compact('plus','新建','create')
  $('#fab').innerHTML=compact('plus','新建章节','create')
  $('#words').innerHTML=icon('stats')+'<span></span>'
  $('#findkeys').innerHTML=compact('up','上一处','before')+compact('down','下一处','after')+compact('close','关闭查找','endFind')
  $('#exitFocus').innerHTML=icon('focus')
  render();status()
  if(android&&hasKeyboard()&&current()&&!db.settings.switchOpen&&!db.settings.shelfOpen)editor.focus({preventScroll:true})
  if(db.settings.switchOpen)browser.show(db.settings.switchSelected)
  else if(db.settings.shelfOpen)shelf.show(true)
  warnCapacity(db)
  if(db.sync&&!confidential)attempt(()=>automatic(null,false,true))
  clearInterval(autoTimer)
  autoTimer=setInterval(()=>attempt(automatic),30000)
}
let suspended=false
window.resumeInk=()=>{
 suspended=false
 if(db?.sync&&dlg.dataset.sync!=='login')attempt(()=>automatic(null,false,true))
}

function settings(){
  const s=db.settings,root=document.documentElement
  skins={...classic,...presets,...pairs(s)}
  if(!Object.prototype.hasOwnProperty.call(skins,s.skin))s.skin='paper'
  root.dataset.skin=s.skin
  root.style.setProperty('--margin',(s.margin||20)+'px')
  const dark=paintPair(root,skins[s.skin])
  android?.theme(skins[s.skin][1],dark||s.skin==='dark')
  root.style.setProperty('--size',s.size+'px')
  root.style.setProperty('--width',s.width+'px')
  root.style.setProperty('--font',s.font==='song'?'var(--serif)':'var(--sans)')
  root.style.setProperty('--spacing',s.spacing)
  const opt=layout(s)
  root.style.setProperty('--indentLeft',opt.left+'em')
  root.style.setProperty('--indentRight',opt.right+'em')
  requestAnimationFrame(editing.resize)
  refreshRail()
}

let session,practice,section='person',sortMode='order',checkpoint=0
function quick(){
 if(!db)return
 const label=synching?'同步中':syncError?'同步离线':lastSync?lastSync+' 已同步':liveIp?'等待手机':'私密同步'
 const cls=synching?'syncing':syncError?'offline':lastSync?'online':liveIp?'waiting':''
 $('#quick').innerHTML='<button type="button" class="txt" data-act="export">TXT</button>'+(confidential?btn('lock','锁定并返回','lockPrivate',true):btn('cloud',label,'sync',true,cls))+compact('notes','角色与素材','notes','wide')+(confidential?'':compact('chat','聊天','chat'))+compact('dots','更多','tools')
 chat.badge()
}
const totals=new WeakMap()
function rowCount(row){
 const cached=totals.get(row)
 if(cached?.rev===row.rev)return cached.n
 const n=count(row.text)
 totals.set(row,{rev:row.rev,n})
 return n
}
let catalogBook
function tree(){
 const id=bookId(),book=byId(id)
 if(catalogBook!==id){
   catalogBook=id
   document.body.classList.remove('drawer','catalog-open')
   $('#filter').value='';$('#filter').hidden=true;$('#tree').scrollTop=0
 }
 $('#currentBook').innerHTML=book?'<button data-ref="'+id+'" data-kind="book" data-act="menu-'+id+'" title="书籍管理"><span>'+esc(book.title)+'</span>'+icon('more')+'</button>':''
 const q=$('#filter').value.trim().toLowerCase()
 const volumes=book?children(rows,id):[]
 const parts=new Map(volumes.map(v=>[v.id,[]]))
 let total=0
 for(const r of rows)if(!r.gone&&r.kind==='chapter'&&parts.has(r.parent)){parts.get(r.parent).push(r);total++}
 $('#shelfTitle').textContent='篇章 ('+total+')'
 const match=r=>!q||[r.title,r.intro,r.text].some(s=>s?.toLowerCase().includes(q))
 function sorted(items){
   if(sortMode==='time')items.sort((a,b)=>b.at-a.at)
   if(sortMode==='name')items.sort((a,b)=>a.title.localeCompare(b.title,'zh',{numeric:true}))
   return items
 }
 function leaf(r,include=false){
   const ch=r.kind==='chapter',kids=ch?[]:parts.get(r.id),closed=!q&&coll.has(r.id)
   const matched=include||match(r)
   const inner=closed?'':sorted(kids).map(item=>leaf(item,matched)).join('')
   if(!inner&&!matched)return ''
   const date=new Date(r.at),pad=n=>String(n).padStart(2,'0')
   const meta='更新于 '+pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes())+'，'+rowCount(r)+' 字'
   const snippet=(r.intro||r.text).trimStart().slice(0,110).replace(/\s+/g,' ')
   const excerpt=(snippet?'<small>'+esc(snippet)+'</small>':'')+(ch?'<small>'+meta+'</small>':'')
   return '<div class="entry '+r.kind+(r.id===db.current?' active':'')+'"><button data-ref="'+r.id+'" data-kind="'+r.kind+'" data-act="pick-'+r.id+'">'+(ch?'':icon(closed?'right':'down'))+'<span><b>'+esc(r.title)+(r.kind==='volume'?' ('+kids.length+')':'')+'</b>'+excerpt+'</span></button>'+(r.kind==='volume'?compact('listplus','新建章节','into-'+r.id):'')+compact('more','管理','menu-'+r.id,'opts')+'</div>'+inner
 }
 $('#tree').innerHTML=sorted(volumes).map(v=>leaf(v)).join('')||'<p class="muted">'+(q?'本书中没有匹配项':'暂无分卷')+'</p>'
 chat.bindCards()
}
function catalog(){
 if(innerWidth<1160)chat.hide()
 if(innerWidth<1160)hideNotes()
 document.body.classList.toggle(narrow()?'drawer':'catalog-open')
 tree()
}
function filter(){
 $('#filter').hidden=!$('#filter').hidden
 $('#filter').value='';tree()
 if(!$('#filter').hidden)$('#filter').focus()
}
function sort(){
 const items={order:'手动顺序',time:'最近更新',name:'标题顺序'}
 modal('目录排序',Object.entries(items).map(([k,v])=>btn(k===sortMode?'check':'sort',v,k)).join('<br>'),Object.fromEntries(Object.keys(items).map(k=>[k,()=>{sortMode=k;tree();close()}])))
}
function fold(){
 const groups=children(rows,bookId())
 const collapse=groups.some(r=>!coll.has(r.id))
 for(const r of groups)collapse?coll.add(r.id):coll.delete(r.id)
 $('#filter').value='';tree()
}
function tools(){
 const recents=recentIds.filter(id=>id!==db.current).map(byId).filter(r=>r&&r.kind==='chapter'&&visible(r)).slice(0,2)
 const recentHtml=recents.length?'<div class="recent-bar"><span class="recent-label">最近打开</span><div class="recent-list">'+
   recents.map(r=>'<button type="button" class="recent-item" data-act="pick-'+r.id+'">'+icon('chapter')+'<span>'+esc(r.title)+'</span></button>').join('')+
   '</div></div>':''
 const items=[['copy','复制…','copyMenu'],['clock','历史版本','clock'],['import','导入…','importMenu'],['focus','专注写作','focus'],
   ['notes','角色与素材','notes','small-only'],['keyboard','快捷键','shortcuts','wide-only'],['help','使用手册','help']]
 const dock=[['split',$('#reference').hidden?'分屏':'关闭分屏','split'],['share','分享','share'],['palette','主题','themes'],['tune','设置','tune']]
 modal('写作工具',recentHtml+'<div class="grid">'+items.map(([g,label,id,cls])=>btn(g,label,id,true,cls)).join('')+
   '</div><div class="dock">'+dock.map(a=>btn(...a)).join('')+'</div>')
 dlg.classList.add('sheet')
 dlg.querySelector('.grid button').focus({preventScroll:true})
}
function importMenu(){
 modal('导入',choice('import','导入文件','选择一份或多份 Word、TXT 文稿','import')+
   choice('folder','按目录导入','选择文件夹，按原有目录批量分类','folder'))
}
function copyMenu(){
 modal('复制','<div class="menu">'+btn('copy','复制标题','copyTitle')+btn('copy','复制正文','copyBody')+btn('copy','标题和正文','copyAll')+'</div>')
}
function shortcutGuide(){
 const pairs=[['分屏','Ctrl+Shift+L'],['加粗','Ctrl+B'],['撤回 / 恢复','Ctrl+Z / Ctrl+Y'],['查找 / 排版','Ctrl+F / Ctrl+Shift+F'],['保存 / 新章','Ctrl+S / Ctrl+N'],
  ['上章 / 下章','Ctrl+PgUp / PgDn'],['小键盘切章','Ctrl+[ / Ctrl+]'],['目录','Ctrl+Shift+D'],['角色与素材','Ctrl+Shift+M'],['插入角色名','Alt+绑定键'],
  ['写作统计','Ctrl+Shift+E'],['切换书架','Ctrl+Shift+B'],['专注写作','F11'],['关闭面板','Esc'],['快捷键列表','Ctrl+/']]
 modal('键盘快捷键','<div class="key-list">'+pairs.map(([a,b])=>'<div><span>'+a+'</span><kbd>'+b+'</kbd></div>').join('')+'</div>'+link('设置角色名快捷键','people'))
}
function copy(value){
 const el=document.createElement('textarea')
 el.value=value;(dlg.open?dlg:document.body).append(el);el.select()
 const ok=document.execCommand('copy');el.remove()
 toast(ok?'已复制':'请手动复制')
}
function share(){
 if(!current())return toast('请先打开章节')
 const s=current().title+'\n\n'+editor.value
 if(android&&s.length<200000)android.share(s)
 else modal('分享章节',choice('copy','复制标题和正文','复制后可粘贴到其他应用','both')+choice('export','保存文件','TXT 或长图','export'),{both:()=>{close();copy(s)},export:()=>exportDialog()})
}
function tick(){
 if(!session)return
 const delta=session.tick()
 if(session.elapsed-checkpoint>=15000||delta&&session.since===null){checkpoint=session.elapsed;changed()}
 practice.render()
}
function stats(){practice.stats()}
setInterval(tick,1000)
let skins
const classic={paper:['白天','#FAF9F6'],green:['护眼','#D7E8D5'],dark:['黑夜','#1C1D1F'],yellow:['书黄','#F4E9CE']}
function customTheme(proposed){
 customize({$,esc,db,modal,close,toast,apply:id=>{db.settings.skin=id;settings();changed();close()}},proposed)
}
function themes(){
 return '<div class="swatches">'+Object.entries(skins).map(([id,[label,color,ink]])=>'<button data-act="'+id+'" aria-pressed="'+(db.settings.skin===id)+'"><i style="background:'+color+';color:'+(ink||(id==='dark'?'#eae8e3':'#263428'))+'">文</i>'+esc(label)+'</button>').join('')+'</div>'+link('自定义配色 · 管理主题','customTheme')
}
const bookId=()=>current()&&byId(current().parent).parent
const entries=(kind=section)=>rows.filter(r=>r.parent===bookId()&&r.kind===kind&&!r.gone)
function hideNotes(){
 $('#notes').hidden=true;document.body.classList.remove('rightOpen')
}
function showNotes(kind='person'){
  bench.hide()
 if(innerWidth<1460)chat.hide()
 if(innerWidth<1160)document.body.classList.remove('catalog-open')
 if(!current())return toast('请先打开章节')
 document.body.classList.remove('drawer')
 section=kind;$('#notes').hidden=false;document.body.classList.add('rightOpen')
 $('#notequery').value='';noteList()
}
function noteList(){
 if($('#notes').hidden)return
 if(!current())return hideNotes()
 const list=entries(),q=$('#notequery').value.trim().toLowerCase()
 $('#notehead').innerHTML='<b>'+esc(byId(bookId()).title)+'</b>'+space+compact('plus','添加','addNote')+compact('close','收起','hideNotes')
 $('#tabs').innerHTML=btn('people','角色名字库','people',true,section==='person'?'chosen':'')+btn('material','素材库','materials',true,section==='material'?'chosen':'')
 $('#notequery').placeholder=section==='person'?'搜索名字、备注':'搜索素材'
 $('#items').innerHTML=list.map((r,i)=>{
   if(!(r.title+r.text).toLowerCase().includes(q))return ''
   const duplicate=binding(r)&&list.filter(x=>binding(x)===binding(r)).length>1
   return '<div class="item"><div class="row"><button class="put" data-ref="'+r.id+'" data-kind="'+r.kind+'" title="插入正文" data-act="put-'+r.id+'">'+esc(r.title)+'</button>'+space+compact('pen','编辑','editNote-'+r.id)+'</div><small>'+esc(r.text.slice(0,120))+'</small><div class="row"><small>'+esc(duplicate?'快捷键冲突，请修改':binding(r))+'</small>'+space+(i?compact('up','上移','raise-'+r.id):'')+(i<list.length-1?compact('down','下移','lower-'+r.id):'')+compact('trash','删除','delNote-'+r.id)+'</div></div>'
 }).join('')||'<p class="muted">'+(q?'没有匹配项':'点右上角 ＋ 添加'+kindName[section])+'</p>'
 chat.bindCards()
 $('#notefoot').innerHTML='<small>点'+(section==='person'?'名字插入角色名':'标题插入素材正文')+'</small>'
}
function noteForm(r){
 const person=section==='person',key=r?binding(r):freeKey(entries())
 const taken=k=>entries().find(x=>x!==r&&binding(x)===k)
 const options=()=>shortcuts.map(k=>{
   const owner=taken(k)
   return '<option value="'+esc(k)+'"'+(owner?' disabled':'')+'>'+esc(k)+(owner?' · '+esc(owner.title):'')+'</option>'
 }).join('')
 modal((r?'编辑':'添加')+kindName[section],'<form>'+field(person?'名字':'标题','noteName',r?.title||'','text','required maxlength="80"')+'<label>'+(person?'角色备注':'素材正文')+'</label><textarea id="noteText" rows="5">'+esc(r?.text||'')+'</textarea>'+
 (person?'<label for="shortcut">插入快捷键</label><select id="shortcut"><option value="">不绑定</option>'+options()+'</select><p id="keyHint">从列表选择，或聚焦后按 Alt + 字母、数字或标点。仅在正文中生效。</p>':'')+submit('保存')+'</form>',{},()=>{
   const name=$('#noteName').value.trim(),text=$('#noteText').value
   if(!name||!person&&!text.trim())throw Error('请填写标题和内容')
   const shortcut=person?$('#shortcut').value:''
   if(shortcut&&(!validKey(shortcut)||taken(shortcut)))throw Error('该组合已占用或不可用，请换一个')
   const row=r||insert(db,section,name,bookId())
   edit(db,row,{title:name,text,shortcut})
   close();$('#notequery').value='';render();changed()
 })
 if(person){
   const select=$('#shortcut'),hint=$('#keyHint')
   select.value=key
   if(key&&taken(key))hint.textContent=key+' 已被其他角色使用，请重新选择。'
   select.onchange=()=>hint.textContent=select.value?'正文中按 '+select.value+' 插入角色名':'不使用快捷键'
   select.onkeydown=e=>{
     const combo=keyCombo(e)
     if(!combo)return
     e.preventDefault()
     const owner=taken(combo)
     if(owner){hint.textContent=combo+' 已绑定「'+owner.title+'」，请选择其他键。';return}
     select.value=combo
     select.onchange()
   }
 }
}
function put(r){
 if(!current()||r.parent!==bookId())return
 if(innerWidth<960)hideNotes()
 const value=r.kind==='person'?r.title:r.text
 editing.insert(value)
}
function noteAction(action,r){
 if(action==='editNote')return noteForm(r)
 if(action==='put')return put(r)
 if(action==='delNote')return confirmBox('移入回收站',r.title,()=>{edit(db,r,{gone:true});render();changed()},'移入')
 const list=entries(),i=list.indexOf(r)
 list.splice(i,1);list.splice(i+(action==='raise'?-1:1),0,r)
 list.forEach((x,j)=>{if(x.order!==j+1)edit(db,x,{order:j+1})})
 render();changed()
}
function remember(){
  if(editor.dataset.cid&&editor.clientHeight)positions.set(editor.dataset.cid,[editor.selectionStart,editor.scrollTop])
}
function render(restorePosition=false){
  settings()
  rows=primary(db.rows)
  let c=current()
  if(!visible(c)||c.kind!=='chapter'){
    const live=r=>r.kind==='chapter'&&visible(r)
    const volumes=new Set(catalogBook?children(rows,catalogBook).map(r=>r.id):[])
    c=rows.find(r=>volumes.has(r.parent)&&live(r))||rows.find(live)
    db.current=c?.id||null
  }
  shelf.refresh();browser.refresh();bench.refresh();quick();tree();noteList();tick();$('#fab').hidden=!c;$('#meta').hidden=!c
  const b=c?byId(bookId()):null
  if(b)(db.settings.lastChapter??={})[b.id]=c.id
  const bar=$('#bookBar')
  $('header')?.classList.toggle('has-book',!!b)
  if(bar){bar.hidden=!b;bar.innerHTML=b?'<span>'+esc(b.title)+'</span>'+icon('down'):''}
  const conflict=db.rows.length-rows.length
  $('#warning').hidden=!conflict
  $('#warning').innerHTML=conflict?'有 '+conflict+' 个分支已保留。'+link('对比与合并','conflict'):''
  $('#sheet').hidden=!c;$('#empty').hidden=!!c
  if(!c){
    editor.value=title.value=editor.dataset.cid=''
    editing.load(null)
    $('#path').textContent=$('#words span').textContent=''
    $('#empty').innerHTML=icon('book')+'<h2>开始写作</h2><div class="row">'+btn('plus','新建书籍','newbook',true,'primary')+btn('import','导入 Word / TXT','import')+'</div>'+link('从加密备份恢复','restore')
    focus(false)
    return
  }
  $('#path').textContent=names(c)
  if(editor.dataset.cid!==c.id||editor.value!==c.text&&!editing.composing(c)){
    remember()
    restorePosition=true
    editor.dataset.cid=c.id;editor.value=c.text
    const [pos]=positions.get(c.id)||[0]
    editor.setSelectionRange(pos,pos)
  }
  editing.load(c)
  if(title.value!==c.title)title.value=c.title
  words()
  if(restorePosition&&editor.clientHeight)editor.scrollTop=positions.get(c.id)?.[1]||0
}
function words(){
  refreshRail()
  if(!db||!current())return
  tick()
  const text=editor.value, selected=editor.selectionEnd-editor.selectionStart
  $('#words span').textContent=(selected?count(text.slice(editor.selectionStart,editor.selectionEnd))+' / ':'')+rowCount(current())+' 字'
  title.style.height='auto';title.style.height=title.scrollHeight+'px'
}
function openChapter(r){
  if(!r)return
  const prev=editor.dataset.cid||db?.current
  if(prev&&prev!==r.id)recentIds=[prev,...recentIds.filter(id=>id!==prev&&id!==r.id)].slice(0,6)
  remember()
  browser.hide()
  shelf.hide(false)
  db.current=r.id
  coll.delete(r.parent)
  document.body.classList.remove('drawer')
  if(dlg.open)close()
  $('#findbar').hidden=true;$('#query').value='';lastMatch=-1
  $('#filter').value=''
  render(true);changed();editor.focus({preventScroll:true});$('#tree .active')?.scrollIntoView({block:'nearest'})
}
function pick(r){
  if(r.kind==='chapter')openChapter(r)
  else {if(coll.has(r.id))coll.delete(r.id);else coll.add(r.id);tree()}
}
function create(kind,parent){
  const siblings=children(rows,parent||null)
  const label=kindName[kind],def=kind==='book'?'':('第'+(siblings.length+1)+(kind==='volume'?'卷':'章'))
  modal('新建'+label,'<form>'+(parent?'<p>'+esc(names(byId(parent)))+'</p>':'')+field(label+'名称','name',def,'text','maxlength="120" required')+introField()+submit('创建')+'</form>',{},()=>{
    const name=$('#name').value.trim()
    if(!name)throw Error('请填写名称')
    const intro=$('#intro').value.trim()
    close()
    if(kind==='book'){
      const volume=addBook(db,name)
      const book=db.rows.find(r=>r.id===volume.parent)
      if(intro)book.intro=intro
    }
    else{
      let c=insert(db,kind,name,parent)
      if(intro)c.intro=intro
      if(kind==='volume')c=insert(db,'chapter','第一章',c.id)
      db.current=c.id
    }
    rows=primary(db.rows);openChapter(current())
  })
}
function createMenu(){
  const c=current()
  if(!c)return create('book')
  const [,v,b]=byKey(c)
  modal('新建',choice('chapter','新章节',v.title,'addCh')+choice('volume','新分卷',b.title,'addVol')+choice('book','新书籍','同时创建第一卷和第一章','newbook'),{
    addCh:()=>create('chapter',v.id),addVol:()=>create('volume',b.id)
  })
}
function introField(value='',id='intro'){
  return '<label for="'+id+'">简介</label><textarea class="intro-text" id="'+id+'" maxlength="4000" rows="3" placeholder="选填，不计入正文字数">'+esc(value)+'</textarea>'
}
function introDialog(r,coverOnly=false){
  const isBook=r.kind==='book'
  let readCover
  const cover=isBook?bookCover(r):null
  const rev=r.rev
  modal(coverOnly?'编辑封面':kindName[r.kind]+'简介','<p>'+esc(names(r))+'</p><form>'+(coverOnly?'':introField(r.intro))+
    (isBook?coverOptions(cover,esc(r.title)):'')+submit('保存')+'</form>',{},async()=>{
    if(byId(r.id)?.rev!==rev)throw Error('内容已变动，请重新打开')
    const changes={}
    if(!coverOnly&&$('#intro').value.trim()!==(r.intro||''))changes.intro=$('#intro').value.trim()
    if(isBook){
      const chosen=readCover()
      if(chosen!==cover){
        changes.cover=null
        changes.coverChosen=false
        changes.coverStyle=typeof chosen==='number'?chosen:null
        changes.coverImage=typeof chosen==='string'?chosen:null
      }
    }
    if(!Object.keys(changes).length)return close()
    const original=byId(r.id),copy=structuredClone(original)
    const next={...db,rows:db.rows.map(item=>item===original?copy:item)}
    edit(next,copy,changes)
    if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)throw Error('书库空间不足，请先整理空间')
    db.rows=next.rows;db.device=next.device
    close();changed();render();await flush();toast('已保存')
  })
  if(isBook)readCover=bindCoverPhoto(dlg.querySelector('form'),attempt,cover)
}
function rename(r){
  modal('重命名','<form>'+field('名称','name',r.title,'text','maxlength="160" required')+submit('保存')+'</form>',{},()=>{
    const text=$('#name').value.trim()
    if(!text)throw Error('请填写名称')
    edit(db,r,{title:text});close();changed();render()
  })
}
function menu(r){
  const next={book:'volume',volume:'chapter'}[r.kind]
  const sib=children(rows,r.parent),idx=sib.indexOf(r)
  const move=n=>{
    const sorted=sib.slice()
    sorted.splice(idx,1);sorted.splice(idx+n,0,r)
    sorted.forEach((it,i)=>{if(it.order!==i+1)edit(db,it,{order:i+1})})
    close();changed();render()
  }
  modal(kindName[r.kind]+'管理','<p>'+esc(r.title)+'</p>'+(r.intro?'<div class="intro-preview">'+esc(r.intro)+'</div>':'')+'<div class="menu">'+
    btn('chapter',(r.intro?'编辑':'添加')+'简介','editIntro')+
    (r.kind==='book'?btn('image','编辑封面','editCover')+(confidential?'':btn('lock','复制为私密书籍','copySecret')):'')+
    (r.kind==='chapter'&&(drafts||android?.revealChapter)?btn('folder','在文件管理器中打开','revealChapter'):'')+
    (next?btn('plus','新建'+kindName[next],'add'):'')+btn('pen','重命名','rename')+
    (r.parent?btn('volume',next?'移动到其他书籍':'移动到其他分卷','transfer'):'')+
    (idx>0?btn('up','上移','up'):'')+(idx<sib.length-1?btn('down','下移','down'):'')+
    btn('export','导出 TXT','txt')+btn('trash','移至回收站','remove',true,'danger')+'</div>',{
      copySecret:()=>privacy.copy(r),editIntro:()=>introDialog(r),editCover:()=>introDialog(r,true),revealChapter:()=>revealChapter(r),
      add:()=>create(next,r.id),rename:()=>rename(r),up:()=>move(-1),down:()=>move(1),txt:()=>exportDialog(r),
      transfer:()=>{
        const items=rows.filter(x=>x.kind===byId(r.parent).kind&&visible(x)&&x.id!==r.parent)
        if(!items.length)return toast('请先创建其他'+(next?'书籍':'分卷'))
        modal('移动到','<form><select id="target">'+items.map(x=>'<option value="'+x.id+'">'+esc(names(x))+'</option>').join('')+'</select>'+submit('移动')+'</form>',{},()=>{
          const parent=$('#target').value
          edit(db,r,{parent,order:Math.max(0,...children(rows,parent).map(x=>x.order))+1})
          close();changed();render()
        })
      },
      remove:()=>confirmBox('移至回收站',r.title+' 及下属内容可从回收站恢复。',()=>{edit(db,r,{gone:true});close();changed();render()},'移入')
    })
}

function trash(){
  const list=rows.filter(r=>r.gone)
  modal('回收站',list.length?list.map((r,i)=>choice('undo',r.title,'恢复'+kindName[r.kind],'take'+i)).join(''):'<p>回收站为空</p>',
    Object.fromEntries(list.map((r,i)=>['take'+i,()=>{for(const node of byKey(r))if(node.gone)edit(db,node,{gone:false});close();changed();render();toast('已恢复')}])) )
}
function versions(){
  const r=current()
  if(!r)return
  modal('本章历史',r.history.length?'<p>保留最近 20 个快照。选中后可预览并恢复。</p>'+r.history.map((h,i)=>choice('clock',date(h.at),count(h.text)+' 字 · '+h.text.trim().slice(0,24),'rev'+i)).join(''):'<p>还没有快照。排版前或持续编辑时会自动保留。</p>',
    Object.fromEntries(r.history.map((h,i)=>['rev'+i,()=>modal('预览历史版本','<p>'+date(h.at)+'</p><div class="preview">'+esc(h.text)+'</div><button class="submit primary" data-act="recover">恢复此版本</button>',{recover:()=>{
      edit(db,r,{text:h.text,title:h.title,bold:h.bold||[]},true);close();render();changed();toast('已恢复')
    }})])))
}
function conflicts(){
 const groups=new Map()
 for(const r of db.rows){
   if(!groups.has(r.id))groups.set(r.id,[])
   groups.get(r.id).push(r)
 }
 const pending=[...groups.values()].filter(g=>g.length>1)
 if(!pending.length){close();return}
 const list=pending[0],first=list[0]
 const editable=['chapter','person','material'].includes(first.kind)
 const hasIntro=['chapter','book','volume'].includes(first.kind)&&list.some(r=>r.intro)
 const check=()=>{
   const live=db.rows.filter(r=>r.id===first.id)
   if(live.length!==list.length||live.some(r=>!list.includes(r)))throw Error('分支已更新，请复制草稿后重新打开对比')
 }
 const actions={}
 const previews=list.map((r,i)=>{
   actions['take'+i]=()=>{
     check()
     if(editable)for(const other of list)if(r!==other&&(other.text!==r.text||other.title!==r.title||other.intro!==r.intro)){
       const copy=insert(db,r.kind,other.title+'（分支副本）',other.parent,other.text)
       if(other.intro)copy.intro=other.intro
       if(other.bold)copy.bold=other.bold
     }
     edit(db,r,{},false,true);changed();render();conflicts()
   }
   actions['append'+i]=()=>{
     const area=$('#mergedText'),text=r.text
     area.setRangeText(text,area.selectionStart,area.selectionEnd,'end');area.focus()
   }
   actions['useIntro'+i]=()=>{$('#mergedIntro').value=r.intro||''}
   return '<details '+(i===0?'open':'')+'><summary>分支 '+(i+1)+' · '+esc(r.title)+(r.gone?'（已删除）':'')+'</summary><p>'+esc(names(r))+' · '+date(r.at)+'</p>'+
     (hasIntro?'<div class="intro-preview">'+esc(r.intro||'暂无简介')+'</div>'+link('采用此简介','useIntro'+i):'')+
     (r.text?'<div class="preview">'+esc(r.text)+'</div>':'')+link('保留此版','take'+i)+(editable?link('插入到合稿','append'+i):'')+'</details>'
 }).join('')
 const form='<form>'+field('合稿标题','mergedName',first.title,'text','required maxlength="160"')+
   (hasIntro?introField(first.intro,'mergedIntro'):'')+
   (editable?'<label>合稿正文</label><textarea id="mergedText" rows="8">'+esc(first.text)+'</textarea>':'')+
   submit('确认合并分支')+'</form>'
 modal('分支合并 · 剩余 '+pending.length+' 项','<p>可稍后再处理。保留单版会将其他不同正文另存副本。手动合并会把原文收入历史。</p>'+previews+form,actions,async()=>{
   check()
   const title=$('#mergedName').value.trim()
   if(!title)throw Error('请填写标题')
   const text=editable?$('#mergedText').value:first.text
   const history=[...list.map(({at,title,text,bold})=>({at,title,text,...(bold?.length?{bold}:{})})),...first.history].slice(0,Math.max(6,list.length))
   const next={...db,rows:db.rows.map(r=>r.id===first.id?structuredClone(r):r)}
   const intro=hasIntro?{intro:$('#mergedIntro').value.trim()}:{}
   edit(next,next.rows.find(r=>r.id===first.id),{title,text,history,gone:false,...intro},false,true)
   if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)throw Error('合稿超过书库容量，请先整理空间')
   db.rows=next.rows;changed();render();await flush();conflicts()
 })
 dlg.dataset.merge='true'
}
function textChanged(changes,backup,diff,formatOnly,inputType){
  const c=current()
  if(!c||editor.dataset.cid!==c.id)return
  const n=diff?count(changes.text):rowCount(c)
  if(diff&&!formatOnly)session.type(n-rowCount(c),bookId(),inputType)
  if(!diff)changes={bold:changes.bold}
  edit(db,c,changes,backup);totals.set(c,{rev:c.rev,n});changed();words()
  bench.reflect(c)
  clearTimeout(treeTimer);treeTimer=setTimeout(()=>{if(db)tree()},500)
}
function find(step=1){
  const q=$('#query').value
  if(!q){$('#matches').textContent='';return}
  const list=[]
  for(let i=editor.value.indexOf(q);i!==-1;i=editor.value.indexOf(q,i+q.length))list.push(i)
  if(!list.length){$('#matches').textContent='无匹配';return}
  lastMatch=(lastMatch+step+list.length)%list.length
  $('#matches').textContent=(lastMatch+1)+' / '+list.length
  const i=list[lastMatch]
  editor.focus();editor.setSelectionRange(i,i+q.length)
  editing.revealCaret(true)
}
function tune(){
  db.settings.margin??=20
  const s=db.settings
  modal('想要写作 · 设置',themes()+
    '<label>正文字体</label><select id="font"><option value="song">宋体</option><option value="sans">系统黑体</option></select>'+
    [['size','字号',14,32,1],...(narrow()?[['margin','左右边距',12,40,2]]:[['width','正文宽度',520,1160,20]])].map(([k,l,min,max,step])=>
      '<label>'+l+'　<output id="o'+k+'">'+s[k]+'</output></label><input type="range" data-opt="'+k+'" value="'+s[k]+'" min="'+min+'" max="'+max+'" step="'+step+'">').join('')+
      layoutControls(s)+(confidential?link('锁定并返回普通书库','lockPrivate'):link('隐私与私密书籍','privacy'))+link('键盘快捷键','shortcuts')+link('角色名字与快捷键','people')+(confidential?'':link('DeepSeek 设置','aiSettings'))+link('使用手册','help')+'<button class="submit primary" data-act="dismiss">完成</button>',
    Object.fromEntries(Object.keys(skins).map(id=>[id,()=>skin(id)])))
  function skin(v){s.skin=v;settings();changed();tune()}
  bindLayout(dlg,s,()=>{settings();changed()})
  $('#font').value=s.font
  $('#font').onchange=e=>{s.font=e.target.value;settings();changed()}
  for(const el of dlg.querySelectorAll('[data-opt]'))el.oninput=()=>{
    const k=el.dataset.opt;$('#o'+k).textContent=el.value;s[k]=+el.value;settings();changed()
  }
}
function focus(on){
  document.body.classList.toggle('focus',on);$('#exitFocus').hidden=!on
  if(on){bench.hide();chat.hide();$('#tour').hidden=true;hideNotes();$('#findbar').hidden=true;editor.focus()}
}
async function draftFolder(){
  const result=await desktop.revealDraft()
  if(!result.selected)modal('书稿目录',field('文件夹','draftPath',result.path,'text','readonly'))
}
async function revealChapter(r){
  if(drafts){
    close()
    await flush(true)
    const result=await desktop.revealDraft(drafts.pathFor(r.id))
    if(!result.selected)modal('章节文件',field('文件位置','chapterPath',result.path,'text','readonly'))
    return
  }
  confirmBox('在文件管理器中打开','将「'+r.title+'」另存为明文 TXT，放在下载/想要写作（Android 9 手动选位置）。副本会保留，修改不会写回书库。',async()=>{
    const chapter=byId(r.id)
    if(!visible(chapter)||chapter.kind!=='chapter')throw Error('该章节已移除')
    android.revealChapter(chapter.title,txt(rows,chapter))
  },'保存并打开')
}
async function exportData(r,image=false){
  const vault=db
  const gen=image?await poster(r.title,r.text,db.settings.skin==='dark',skins[db.settings.skin]):{ext:'txt',data:new TextEncoder().encode(txt(rows,r))}
  if(db!==vault)return
  const name=(r.title.trim()||'未命名').slice(0,75)+'.'+gen.ext
  if(await api.export(name,gen.data)){close();toast('已导出 '+gen.ext.toUpperCase())}
}
let makingZip=false
async function backupZip(){
  if(confidential)return toast('私密空间不提供明文 ZIP')
  if(makingZip||!desktop?.backupZip)return
  makingZip=true
  try{
    if(dlg.open)close()
    toast('正在打包全部存稿…')
    await flush(true)
    const {count,branches,data}=draftArchive(rows,db.rows)
    const d=new Date(),two=n=>String(n).padStart(2,'0')
    const stamp=d.getFullYear()+two(d.getMonth()+1)+two(d.getDate())+'-'+two(d.getHours())+two(d.getMinutes())+two(d.getSeconds())
    const result=await desktop.backupZip(stamp,b64(data))
    if(!result.selected){
      modal('备份已保存','<p>资源管理器未能定位文件，请复制路径打开。</p>'+field('压缩包位置','zipPath',result.path,'text','readonly'))
    }else toast('已备份 '+count+' 章'+(branches?'、'+branches+' 个分支':'')+' · ZIP 未加密')
  }catch(e){modal('无法备份存稿','<p>'+esc(e.message)+'</p>')}
  finally{makingZip=false}
}
function exportDialog(r=current()){
  const list=r?byKey(r):[]
  modal('导出',(drafts?choice('folder','打开书稿目录','按书籍 / 分卷保存，每章一个明文 TXT','draftFolder'):'')+'<p>TXT 和图片是明文副本，请选择可信位置。</p>'+
    (r?.kind==='chapter'?choice('image','本章长图 · PNG','过长时分图保存为 ZIP','long'):'')+
    list.map((n,i)=>choice('export',({chapter:'本章',volume:'本卷',book:'整本书'})[n.kind]+' · TXT',n.title,'txt'+i)).join('')+
    choice('chapter','合集 · 合并导出 TXT','跨书选篇、调整顺序，合成一个文件','collect')+
    (!confidential&&desktop?.backupZip?choice('export','一键备份全部存稿 · ZIP','明文 TXT，按书籍、分卷、章节整理，完成后定位文件','backupZip'):'')+
    choice('lock','加密备份 · YM','保留整个书库与历史，不含同步账号','backup')+
    '<div class="row">'+link('合并加密备份','restore')+space+link('书库空间','storage')+'</div>',
    {collect:()=>bench.collect(r),long:()=>exportData(r,true),backup,...Object.fromEntries(list.map((n,i)=>['txt'+i,()=>exportData(n)]))})
}
async function files(input){
  const list=Array.from(input).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
  if(!list.length)return
  const vault=db
  const docs=[]
  let length=0
  for(const [i,file] of list.entries()){
    if(file.size>32*1024*1024)throw Error('文件超过 32 MB，请分卷导入')
    try{
      const text=extract(file.name,new Uint8Array(await file.arrayBuffer()))
      length+=new TextEncoder().encode(text).length
      if(length>maxBytes)throw Error('总字数过多，请分批导入')
      docs.push({title:file.name.replace(/\.(?:docx?|txt)$/i,'').slice(0,150)||'未命名',text})
    }catch(e){throw Error('第 '+(i+1)+' 个文件 · '+e.message)}
  }
  if(!db||db!==vault)return
  const c=current(),volume=c?byId(c.parent):null
  let parts
  modal('导入预览','<form><select id="destination"><option value="new">导入为新书</option>'+
    (volume?'<option value="append">追加到 '+esc(names(volume))+'</option>':'')+'</select>'+
    '<div id="bookfield">'+field('新书名','newtitle',list.length===1?docs[0].title:'','text','maxlength="100" placeholder="输入书名"')+'</div>'+
    '<label class="row"><input id="auto" type="checkbox" '+(list.length===1?'checked':'')+'>按“第 X 章”自动分章</label>'+
    '<p id="totals"></p><select id="chapterpreview"></select><div id="excerpt" class="preview"></div>'+submit('确认导入')+'</form>',{},async()=>{
      const fresh=$('#destination').value==='new',name=$('#newtitle').value.trim()
      if(fresh&&!name)throw Error('请填写书名')
      if(parts.length>4000)throw Error('分章过多，请关闭自动分章')
      const next={...db,rows:[...db.rows]}
      const v=fresh?addBook(next,name,false):volume
      next.current=parts.map(p=>insert(next,'chapter',p.title,v.id,p.text))[0].id
      if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)throw Error('书库空间不足，未导入')
      db.rows=next.rows;db.current=next.current
      rows=primary(db.rows);close();openChapter(current());await flush()
      toast('已导入 '+parts.length+' 章')
    })

  const preview=()=>{$('#excerpt').textContent=parts[+$('#chapterpreview').value].text.slice(0,3000)}
  const update=()=>{
    parts=docs.flatMap(d=>split(d.text,d.title,$('#auto').checked))
    $('#totals').textContent=docs.length+' 个文件 · '+parts.length+' 章 · '+parts.reduce((n,p)=>n+count(p.text),0).toLocaleString('zh-CN')+' 字　预览前 3000 字'
    $('#chapterpreview').innerHTML=parts.map((p,i)=>'<option value="'+i+'">'+(i+1)+'　'+esc(p.title)+'</option>').join('')
    preview()
  }
  $('#chapterpreview').onchange=preview;$('#auto').onchange=update
  $('#destination').onchange=e=>$('#bookfield').hidden=e.target.value==='append'
  update()
}
async function commit(incoming,account,login=false,times,bound=false){
  if(!db||(!login&&db.sync!==account))throw Error('书库或账号已变更')
  const combined=merge(db.rows,incoming)
  if(account)account.lastAt=Date.now()
  if(new TextEncoder().encode(JSON.stringify({...db,rows:combined,sync:account})).length>maxBytes)throw Error('合并后书库超过 128 MiB，请先整理书库')
  if(mergeTimes(db.times,times)||bound)changed()
  if(login||combined.length!==db.rows.length||combined.some((r,i)=>r!==db.rows[i])){
    const c=current()
    db.sync=account;db.rows=combined
    if(dlg.open&&!dlg.dataset.sync&&!dlg.dataset.merge){close();toast('书库已更新，请重新打开操作')}
    render();changed()
    if(c&&c.rev!==current()?.rev)toast('收到另一台设备的修改')
  }
  await flush()
  lastSync=date(Date.now());syncError='';quick()
  if(desktop&&dlg.open&&dlg.dataset.sync==='open')syncDialog()
  return combined
}
async function automatic(login,manual=false,opening=false){
  if(manual&&(synching||suspended))throw Error('正在连接，请稍后再试')
  if(confidential||!db||synching||suspended||(!db.sync&&!login)||(!opening&&!manual&&(dlg.open||document.hidden&&android)))return
  const original=db.sync
  const vault=db
  synching=true;quick()
  try{
    if(desktop){
      const info=await desktop.host(db.sync.salt,db.sync.mode)
      if(db!==vault)return
      liveIp=info.ip||''
      if(info.error)throw Error(info.error)
    }else if(android){
      await phoneSync(db,(...args)=>{
        if(vault!==db||!login&&args[2]&&original!==db.sync||login&&db.sync===original&&dlg.dataset.sync!=='login')throw Error('本次登录已取消')
        return commit(...args)
      },login)
      changed()
    }else throw Error('请使用 Windows 或 Android 客户端')
    syncError=''
    if(manual)toast(android?'书库已同步':'已开启私密同步')
  }catch(e){
    if(vault===db)syncError=e.message
    if(manual)throw e
  }finally{
    synching=false;quick()
    if(vault===db&&dlg.open&&dlg.dataset.sync==='open'&&!login)syncDialog()
  }
}
function backup(){
 modal('导出加密备份','<p>此口令仅供跨设备恢复备份，日常打开书库无需输入。</p><form>'+
  pwdField('备份口令','backupPwd','required minlength="10" placeholder="至少 10 位"')+
  pwdField('确认口令','backupRepeat','required')+submit('保存备份')+'</form>',{},async()=>{
   const pass=$('#backupPwd').value,form=$('#dialog form')
   if(pass.trim().length<10||pass!==$('#backupRepeat').value)throw Error('口令至少 10 位，两次输入须一致')
   const k=await derive(pass)
   if(drafts)await flush(true)
   const raw=await pack(k,{...db,settings:{...db.settings,gate:false,backgroundHost:false},sync:null,device:uid()})
   if(form===$('#dialog form')&&await api.export('想要写作书库-'+new Date().toISOString().slice(0,10)+'.ym',new TextEncoder().encode(raw))){close();toast('备份已保存')}
 })
}
const syncDialog=createConnectionUI({
  $,dlg,desktop,android,modal,close,esc,field,pwdField,submit,link,icon,btn,bindPwdFeedback,toast,
  db:()=>db,automatic,flush,changed,quick,scanner:stop=>stopScan=stop,
  status:()=>({liveIp,lastSync,syncError,synching,suspended}),
  resetStatus:()=>{liveIp=lastSync=syncError=''}
})
function storage(){
  const used=new TextEncoder().encode(JSON.stringify(db)).length
  const history=db.rows.reduce((sum,row)=>sum+row.history.length,0)
  modal('书库空间','<h3>'+(used/1048576).toFixed(2)+' MiB · 备份和同步上限 128 MiB</h3><p>包含正文、回收站和 '+history+' 个历史快照。清理前建议先导出加密备份。</p>'+
    (confidential?'':link('自动恢复点 · 最近 7 个写作日','checkpoints'))+(history?link('清理全部历史快照','clearHistory'):'')+link('导出备份','export'),{
    checkpoints:()=>{
      const points=store.points()
      modal('自动恢复点','<p>每天首次保存时记录，保留最近 7 个写作日。选择一天，将当时的书稿恢复为副本。不会覆盖现稿。</p>'+
       (points.map((p,i)=>choice('clock',date(p.at),p.ids.length+' 条书库记录','point'+i)).join('')||'<p>保存书稿后会自动生成恢复点。</p>'),
       Object.fromEntries(points.map((p,i)=>['point'+i,async()=>{
         const old=primary(await store.loadRows(keys,p.ids))
         const books=old.filter(b=>b.kind==='book'&&!b.gone)
         modal('从恢复点复制一本书',books.map((b,i)=>choice('book',b.title,p.day,'retrieve'+i)).join('')||'<p>暂无书籍</p>',
           Object.fromEntries(books.map((b,i)=>['retrieve'+i,async()=>{
             const next={...db,rows:[...db.rows]}
             function copyRow(r,parent=null){
               const row=insert(next,r.kind,r.title+(parent?'':' · 恢复 '+p.day),parent,r.text)
               for(const k of ['intro','bold','shortcut','coverImage','coverStyle'])if(r[k]!=null)row[k]=r[k]
               for(const child of old)if(child.parent===r.id&&!child.gone)copyRow(child,row.id)
             }
             copyRow(b)
             if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)throw Error('没有足够的书库空间')
             db.rows=next.rows;close();render();changed();await flush();toast('已恢复为新书');showShelf()
           }])))
       }])))
    },
    clearHistory:()=>confirmBox('清理历史快照','将删除所有历史快照，保留正文和回收站。这项更改会同步到另一台设备。',async()=>{
      for(const row of db.rows)if(row.history.length)edit(db,row,{history:[]})
      changed();await flush();storage()
    },'清理')
  })
}
const folder=folderUI({$,esc,modal,close,submit,toast,attempt,android,invoke:(...args)=>chat.invoke(...args),vault:()=>db,apply:async next=>{
 db.rows=next.rows;db.current=next.current;rows=primary(db.rows)
 chat.hide();$('#tour').hidden=true;openChapter(current());await flush()
}})
const chat=createChat({$,esc,icon,modal,close,confirmBox,submit,field,toast,attempt,android,current,names,kindName,folder,
 enabled:()=>!confidential,preview:()=>db?.settings.previewAI,available:()=>confidential?[]:rows.filter(r=>visible(r)&&!db.settings.noAI?.includes(byKey(r).at(-1).id)),prepare:()=>{bench.hide();if(innerWidth<1460)hideNotes();if(innerWidth<1160)document.body.classList.remove('catalog-open');document.body.classList.remove('drawer');$('#tour').hidden=true},
 theme:customTheme,
 material:(a,done)=>{
   const book=byId(a.book)
   if(!visible(book)||book.kind!=='book')return toast('目标书籍已移除')
   modal('存入《'+book.title+'》','<p>核对内容后再保存。素材将参与书库同步。</p><form>'+field('标题','proposalName',a.title,'text','required maxlength="100"')+
     '<label for="proposal">素材正文</label><textarea id="proposal" required maxlength="4000">'+esc(a.text)+'</textarea>'+submit('保存到素材库')+'</form>',{},async()=>{
     if(!visible(byId(a.book)))throw Error('目标书籍已移除')
     const next={...db,rows:[...db.rows]}
     insert(next,'material',$('#proposalName').value.trim(),a.book,$('#proposal').value)
     if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)throw Error('书库空间不足')
     db.rows=next.rows;close();render();changed();await flush();done();toast('已存入素材库')
   })
 }
})
bindPress({
  attach:id=>!confidential&&attempt(()=>chat.attach(id)),
  open:id=>attempt(()=>{
    const item=byId(id)
    if(!visible(item)||dlg.open)return
    if(item.kind==='book')introDialog(item,true)
    else if(item.kind==='chapter')menu(item)
  })
})
const {guide,tour,volume}=manualUI({$,modal,esc,close,link})

const privacy=privacyUI({$,desktop,esc,modal,field,pwdField,submit,close,toast,changed,db:()=>db,link,choice,flush,open:async state=>{
  if(confidential||synching||makingZip)throw Error('请等待当前操作结束')
  suspended=true
  leaveDesk();shelf.hide(false);browser.hide()
  try{
    await serial;await flush(true);await chat.flush()
    if(state.create){(db.privateBooks??=[]).push(state.entry);changed();await flush()}
    if(desktop&&db.sync)await desktop.host(false)
  }catch(e){suspended=false;throw e}
  confidential={...state,parent:db,native:drafts}
  chat.stop()
  drafts=null;scanDrafts=false;catalogBook=null;positions.clear()
  document.body.classList.add('in-private')
  enter(state.inner,keys)
  toast('私密空间 · 自动加密保存')
}})
async function lockPrivate(){
 if(!confidential||closingPrivate)return
 closingPrivate=true
 pauseTime();document.body.inert=true;document.body.style.visibility='hidden'
 try{await flush();location.reload()}
 catch(e){closingPrivate=false;document.body.inert=false;document.body.style.visibility='';throw e}
}
const actions={
  dailyRestore,privacy:()=>confidential?lockPrivate():privacy.overview(),lockPrivate,
  quit:()=>{quit=true;desktop.win('close')},
  customTheme:()=>customTheme(),
  split:()=>{hideNotes();chat.hide();bench.split();words()},
  draftFolder,
  goChat:chat.show,goAssistant:()=>chat.openKind("assistant"),goRole:()=>chat.openKind("role"),folder:()=>folder(),chat:chat.toggle,aiSettings:chat.settings,
  begin:()=>setup('new'),expert:()=>setup('expert'),pair:()=>setup('pair'),boot,welcome,
  previous:async()=>{const raw=await api.read(true);if(raw)confirmBox('恢复上次存档','解锁成功后将替换当前存档，并关闭同步。仅在当前书库无法打开时使用。',()=>unlock(raw,true),'继续恢复');else toast('暂无上次存档')},
  restore:()=>{close();$('#restore').click()},dismiss:close,
  library:showShelf,switchBooks,leaveShelf:()=>shelf.hide(),panel:catalog,tools,filter,sort,fold,share,stats,hideNotes,addNote:()=>noteForm(),people:()=>showNotes(),materials:()=>showNotes('material'),notes:()=>$('#notes').hidden?showNotes():hideNotes(),
  copyMenu,importMenu,shortcuts:shortcutGuide,copyAll:()=>copy(title.value+'\n\n'+editor.value),copyTitle:()=>copy(title.value),copyBody:()=>copy(editor.value),
  themes:()=>modal('主题',themes(),Object.fromEntries(Object.keys(skins).map(id=>[id,()=>{db.settings.skin=id;settings();changed();close()}]))),
  catalogMore:()=>modal('书库','<div class="menu">'+btn('plus','新建','create')+btn('import','导入文件','import')+btn('import','按目录导入','folder')+btn('trash','回收站')+btn('help','使用手册','help')+'</div>'),
  create:createMenu,newbook:()=>create('book'),import:()=>$('#upload').click(),
  export:()=>exportDialog(),format:editing.format,undo:editing.undo,redo:editing.redo,
  search:()=>{$('#findbar').hidden=false;$('#query').focus();$('#query').select()},
  endFind:()=>{$('#findbar').hidden=true;editor.focus()},before:()=>find(-1),after:()=>find(),
  backupZip,backup,sync:()=>syncDialog(),trash,help:guide,clock:versions,conflict:conflicts,tune,storage,focus:()=>focus(true)
}
document.addEventListener('click',e=>{
  const eyeBtn=e.target.closest('[data-toggle-pwd]')
  if(eyeBtn){
    const input=$('#'+eyeBtn.dataset.togglePwd)
    if(input){
      const show=input.type==='password'
      input.type=show?'text':'password'
      eyeBtn.setAttribute('aria-pressed',String(show))
      eyeBtn.setAttribute('aria-label',show?'隐藏密码':'显示密码')
      eyeBtn.innerHTML=icon(show?'eyeOff':'eye')
      input.focus()
    }
    return
  }
  const copyBtn=e.target.closest('[data-copy-text]')
  if(copyBtn){copy(copyBtn.dataset.copyText);return}
  const target=e.target.closest('[data-act]')
  if(!target)return
  const id=target.dataset.act
  if(confidential&&['sync','pair','goChat','goAssistant','goRole','chat','aiSettings','folder','boot','previous','draftFolder'].includes(id))return toast('私密空间已关闭联网和同步')
  if(id.startsWith('win-'))return desktop.win(id.slice(4))
  attempt(async()=>{
    const [op,key]=id.split('-')
    if(['editNote','put','delNote','raise','lower'].includes(op))return noteAction(op,byId(key))
    if(op==='into')return create('chapter',key)
    if(op==='intro')return introDialog(byId(key))
    if(id.startsWith('pick-'))return pick(byId(id.slice(5)))
    if(id.startsWith('menu-'))return menu(byId(id.slice(5)))
    const action=activeAction[id]||actions[id]
    if(action){
      if(dlg.open&&!activeAction[id]&&id!=='dismiss')close()
      target.disabled=true
      try{await action()}finally{target.disabled=false}
    }
  })
})
dlg.addEventListener('close',()=>{if(!dlg.open){activeAction={};$('#dialog').replaceChildren();delete dlg.dataset.sync}})
dlg.addEventListener('cancel',e=>{e.preventDefault();close()})
$('#exitFocus').onclick=()=>focus(false)
$('#saved').onclick=()=>attempt(()=>flush(true))
$('#upload').onchange=e=>{const selected=Array.from(e.target.files);e.target.value='';attempt(()=>files(selected))}
$('#restore').onchange=e=>attempt(async()=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  if(file.size>176*1024*1024)throw Error('备份文件过大')
  const raw=await file.text()
  if(db){
    const password=pwdField('备份解锁口令','backupPass','required placeholder="输入备份口令"')
    modal('合并备份','<p>保留现有书库，并导入备份中的稿件。</p><form>'+password+submit('确认合并')+'</form>',{},async()=>{
      const vault=db
      let state
      try{state=await unpack($('#backupPass').value,raw)}catch{throw Error('口令错误或文件损坏')}
      if(db!==vault||!$('#backupPass'))return
      const combined=merge(db.rows,state.vault.rows)
      if(new TextEncoder().encode(JSON.stringify({...db,rows:combined})).length>maxBytes)throw Error('书库空间不足')
      for(const entry of state.vault.privateBooks||[]){
        const list=db.privateBooks??=[]
        if(!list.some(x=>x.raw===entry.raw))list.push({...entry,id:uid()})
      }
      mergeTimes(db.times,state.vault.times);db.rows=combined;close();changed();render();await flush();toast('已合并备份')
    })
  }else await unlock(raw,false,true)
})
title.oninput=()=>{
  const c=current();if(!c)return
  edit(db,c,{title:title.value.trim()||'未命名章节'});changed();tree();$('#path').textContent=names(c)
}
title.onblur=()=>{if(db&&current())title.value=current().title}
title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();editor.focus()}}
editor.addEventListener('blur',e=>{
  if(!$('#practice')&&!e.relatedTarget?.closest('[data-act=stats]'))pauseTime()
})
editor.onselect=words
editor.onkeyup=words
editor.onclick=words
$('#query').oninput=()=>{lastMatch=-1;$('#matches').textContent=''}
$('#query').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();find(e.shiftKey?-1:1)}}
window.backAction=()=>{
  if(dlg.open)close()
  else if(!$('#chat').hidden)chat.hide()
  else if(browser.visible)browser.back()
  else if(shelf.visible)shelf.back(android?()=>attempt(async()=>{await flush();android.minimize()}):undefined)
  else if(!$('#notes').hidden)hideNotes()
  else if(!$('#reference').hidden)bench.hide()
  else if(document.body.classList.contains('focus'))focus(false)
  else if(document.body.classList.contains('drawer'))document.body.classList.remove('drawer')
  else if(!$('#findbar').hidden)actions.endFind()
  else if(!db&&$('#bookname'))welcome()
  else if(confidential)attempt(lockPrivate)
  else if(db)switchBooks()
  else if(android)attempt(async()=>{await flush();android.minimize()})
}
function jumpChapter(delta){
 const chapters=children(rows,bookId()).flatMap(volume=>children(rows,volume.id))
 const next=chapters[chapters.indexOf(current())+delta]
 if(!next)return toast(delta<0?'已经是第一章':'已经是最后一章')
 openChapter(next)
}
if(android)window.tabletShortcut=(key,shiftKey)=>{
  const el=document.activeElement
  if(!db||dlg.open||!current()||editing.composing(current())||!el)return
  if(el!==editor&&el.closest('textarea,input,select,[contenteditable=true],#chat'))return
  el.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,shiftKey,bubbles:true,cancelable:true}))
}
function handleDeskKey(e){
 const key=e.key.toLowerCase()
 if(!e.ctrlKey||e.altKey||e.metaKey)return false
 const commands=e.shiftKey?{l:actions.split,e:stats,d:catalog,m:actions.notes}:{
   '/':shortcutGuide,pageup:()=>jumpChapter(-1),pagedown:()=>jumpChapter(1),
   '[':()=>jumpChapter(-1),']':()=>jumpChapter(1)
 }
 const fn=Object.hasOwn(commands,key)&&commands[key]
 if(!fn)return false
 e.preventDefault()
 if(!e.repeat)attempt(fn)
 return true
}
window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||!db)return
  if(dlg.open){
    if(dlg.classList.contains('sheet')&&e.key.startsWith('Arrow')){
      const buttons=[...dlg.querySelectorAll('button')].filter(b=>b.offsetWidth&&!b.disabled)
      const i=buttons.indexOf(document.activeElement)
      const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2}[e.key]
      if(i>=0&&delta){e.preventDefault();buttons[(i+delta+buttons.length)%buttons.length].focus()}
    }
    return
  }
  if(e.key==='Escape'){
    e.preventDefault()
    if(!browser.visible&&!shelf.visible&&$('#chat').hidden&&$('#notes').hidden&&!document.body.matches('.focus,.drawer')&&$('#findbar').hidden&&document.body.classList.contains('catalog-open')){
      document.body.classList.remove('catalog-open')
    }else window.backAction()
    if(hasKeyboard()&&!browser.visible&&!shelf.visible&&!dlg.open&&current())editor.focus({preventScroll:true})
    return
  }
  if(e.target.closest('#chat'))return
  if(e.target===$('#refText')&&e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();attempt(()=>flush(true));return}
  if(e.target!==editor&&e.target.closest('textarea,input,select,[contenteditable=true]'))return
  if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='b'){e.preventDefault();shelf.visible?shelf.hide():showShelf();return}
  if(browser.visible){browser.key(e);return}
  if(shelf.visible){shelf.key(e);return}
  if(current()&&handleDeskKey(e))return
  if(e.key==='F11'){e.preventDefault();focus(!document.body.classList.contains('focus'));return}
  if(e.target===editor&&(e.ctrlKey||e.altKey)){
    const list=entries('person')
    const key=matchShortcut(e,list)
    if(key){
      const hits=list.filter(r=>binding(r)===key)
      if(hits.length===1)put(hits[0]);else toast('快捷键重复，请在角色库中修改')
      return
    }
  }
  if(!e.ctrlKey||e.altKey)return
  const k=e.key.toLowerCase()
  const fn={s:()=>flush(true),n:()=>current()?create('chapter',current().parent):createMenu(),f:e.shiftKey?editing.format:actions.search}[k]
  if(fn){e.preventDefault();attempt(fn)}
})

let treeTimer,touch
function pauseTime(){
 if(session){session.pause();if(checkpoint!==session.elapsed){checkpoint=session.elapsed;changed()};practice.render()}
}
window.pauseInk=()=>{pauseTime();attempt(flush)}
$('#notequery').oninput=noteList
$('#filter').oninput=tree
$('#shade').onclick=()=>{hideNotes();document.body.classList.remove('drawer')}
dlg.onclick=e=>{if(e.target===dlg)close()}
document.addEventListener('touchstart',e=>{touch=e.target.closest('#scrollRail,#switcher,#library')?null:e.touches[0]},{passive:true})
document.addEventListener('touchend',e=>{
 if(!db||!touch||!$('#chat').hidden||shelf.visible||browser.visible||document.body.classList.contains('focus'))return
 const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY
 if(dlg.open){if(dlg.classList.contains('sheet')&&dy>85&&dlg.scrollTop===0)close();return}
 if(Math.abs(dx)<60||Math.abs(dx)<2*Math.abs(dy))return
 if(!$('#notes').hidden){if(dx>0)hideNotes();return}
 if(document.body.classList.contains('drawer')){if(dx<0)$('#shade').click();return}
 if(dx<0&&touch.clientX>innerWidth-56)showNotes()
 if(dx>0&&touch.clientX<56&&narrow())catalog()
},{passive:true})
window.applyInsets=(t=0,b=0,l=0,r=0,ime=false,keyboard=false)=>{
  const d=document.documentElement,s=d.style
  s.setProperty('--sat',Number(t)+'px')
  s.setProperty('--sab',Number(b)+'px')
  s.setProperty('--sal',Number(l)+'px')
  s.setProperty('--sar',Number(r)+'px')
  d.classList.toggle('ime-open',!!ime)
  d.classList.toggle('physical-keys',!!keyboard)
  if(db)words()
}
let previousWidth=innerWidth
window.addEventListener('resize',()=>{
  const before=previousWidth
  previousWidth=innerWidth
  if(!db)return
  if(before!==innerWidth){
    const c=document.body.classList
    if(narrow())c.remove('catalog-open')
    else if(c.contains('drawer')){c.remove('drawer');c.add('catalog-open')}
    if(innerWidth<1460&&!$('#chat').hidden)hideNotes()
    if(innerWidth<1160&&(!$('#chat').hidden||!$('#notes').hidden))c.remove('catalog-open')
    if(before>=960&&innerWidth<960&&document.activeElement===editor)hideNotes()
  }
  words()
  if(document.activeElement===editor)requestAnimationFrame(()=>editing.revealCaret())
})

document.addEventListener('visibilitychange',()=>{if(document.hidden){window.pauseInk();if(stopScan)close();if(android&&confidential&&!window.exportDone)attempt(lockPrivate)}})
window.addEventListener('blur',window.pauseInk)
if(desktop){
  document.body.classList.add('has-win')
  if(drafts)window.addEventListener('focus',()=>{if(db)attempt(()=>flush(true))})
  $('#windows').innerHTML=compact('minus','最小化','win-min')+compact('max','最大化或还原','win-max')+compact('close','关闭窗口','win-close')
  desktop.onSync((nonce,box)=>{
    if(!db?.sync||suspended||confidential)return null
    const account=db.sync
    const task=serial.then(async()=>{
      if(!account||db.sync!==account||suspended)return null
      if(drafts)await flush(true)
      if(db.sync!==account||suspended)return null
      return receive(account,nonce,box,commit,db.times,db.rows)
    })
    serial=task.catch(()=>{})
    return task.catch(()=>null)
  })
  desktop.onClose(async()=>{try{pauseTime();await flush();await chat.flush()
    if(!quit&&!confidential&&db?.sync&&db.settings.backgroundHost){desktop.win('min');return false}
    return true}catch(e){error(e);return false}})
  desktop.onLock(()=>{suspended=true;if(dlg.dataset.connect)close();window.pauseInk();if(confidential)attempt(lockPrivate)})
  desktop.onResume(window.resumeInk)
}
attempt(boot)
