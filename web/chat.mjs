import {hash,uri,respond,asksImport,importHelp} from './agent.mjs'
import {uid,seal,openBox} from './core.mjs'

let ticket=0
const waiting=new Map()
window.aiComplete=n=>{
 const pending=waiting.get(n)
 if(!pending)return
 waiting.delete(n)
 try{
   const {value,error}=JSON.parse(window.WritingAI.take(n))
   if(error)throw Error(error)
   pending.resolve(value)
 }catch(e){pending.reject(e)}
}
function native(op,id,value=''){
 if(window.desktop?.assistant)return window.desktop.assistant(op,id,value)
 if(!window.WritingAI)return Promise.reject(Error('unsupported'))
 return new Promise((resolve,reject)=>{
   waiting.set(++ticket,{resolve,reject})
   window.WritingAI.invoke(ticket,op,id,value)
 })
}
const assistant=()=>({kind:'assistant',id:uid(),name:'新会话',log:[]})
const roleCard=()=>({kind:'role',id:uid(),name:'林初',persona:'写同人文的朋友。说话简短，喜欢聊剧情和人物，不替对方作决定。',log:[]})
const stamp=at=>new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const warning='聊天使用 DeepSeek 公网 API，按用量计费。会向服务商发送消息、近期对话、备忘或角色设定，以及本轮引用的标题、哈希和按需读取的原文。哈希只用于定位，不能匿名化正文。回复可能有误。'
const fault=e=>({'401':'密钥无效，请重新设置','402':'DeepSeek 余额不足','429':'请求频繁，请稍后再试','400':'请求无效，请缩短上下文','403':'此密钥无访问权限',key:'系统无法解密密钥，请重新设置',store:'本机存储失败，请检查磁盘空间',missing:'引用已删除或不可见，请重新选择',network:'连接超时或网络不可用',response:'模型未返回有效回复',unsupported:'请更新本机应用',limit:'对话过长，请清理旧会话'})[e.message]||'请求失败，请稍后重试'

export function createChat({$,esc,icon,modal,close,confirmBox,submit,field,toast,attempt,android,available,current,names,kindName,prepare,folder,material}){
 const root=$('#chat'),context='iwrite/chat/v1'
 let state,key,id,ready,configured=false,thread,refs=[],job,queue=Promise.resolve(),status='',broken=false,page=80
 const drafts=new Map(),links=new Map()
 const invoke=async(op,value)=>{await ready;return native(op,id,value)}
 const active=()=>thread.kind==='role'
 const header=()=>document.querySelector('[data-act=chat]')
 function badge(){
   header()?.classList.toggle('unread',!!state?.threads.some(t=>t.unread))
 }
 function init(keys){
   key=keys.key
   ready=(async()=>{
     id=await hash('chat:'+keys.salt)
     const raw=await native('load',id)
     state=raw?await openBox(key,raw,context):{threads:[assistant(),roleCard()]}
     configured=await native('has',id)
     thread=state.threads.find(t=>t.id===state.current)||state.threads[0]
     badge()
   })().catch(()=>{broken=true})
 }
 function save(){
   if(broken||!state)return
   queue=queue.then(async()=>{
     const box=await seal(key,state,context)
     if(box.length>12*1024*1024)throw Error('limit')
     await native('save',id,box)
     if(status){status='';feedback()}
   }).catch(e=>{status=e.message==='limit'||e.message.includes('24 MB')?'聊天空间已满，清理会话后重试':'聊天未保存，请检查存储空间';toast(status);feedback()})
   return queue
 }
 const show=async()=>{
   await ready
   if(broken)return toast('本机对话无法读取，原记录已保留。请检查应用版本和系统密钥。')
   prepare();root.hidden=false;thread.unread=false;draw();badge()
 }
 const hide=()=>{root.hidden=true;refs=[]}
 function button(a,label,path=''){
   return '<button type="button" data-chat="'+a+'" title="'+label+'" aria-label="'+label+'">'+(path?icon(path):label)+'</button>'
 }
 function change(next){
   thread=next;thread.unread=false;state.current=thread.id;page=80;refs=[]
   close();draw();save();badge()
 }
 function draw(){
   const role=active(),list=state.threads.filter(t=>t.kind===thread.kind)
   root.innerHTML='<div class="chatbar row"><div class="chat-mode" data-role="'+role+'">'+button('assistant','助手')+button('role','角色聊天')+'</div><i class="space"></i>'+button('key','DeepSeek 设置','key')+button('help','使用手册','help')+button('close','收起','close')+'</div>'+
   '<div class="chatbar row chat-switch"><select aria-label="切换会话" id="thread">'+list.map(t=>'<option value="'+t.id+'" '+(t===thread?'selected':'')+'>'+(t.unread?'● ':'')+esc(t.name)+'</option>').join('')+'</select>'+button('new',role?'创建角色卡':'新会话','plus')+button('edit',role?'编辑角色卡':'会话设置','tune')+'</div>'+
   '<div id="messages" role="log" aria-label="消息"></div><div id="composer"><div id="refList"></div><textarea id="prompt" maxlength="6000" rows="3" placeholder="'+(role?'发消息…':'输入问题，点引用或拖入条目…')+'" aria-label="消息内容"></textarea><div class="row">'+(role?'':button('refs','＋ 引用'))+'<i class="space"></i><span id="chatState"></span>'+button('send','发送')+'</div></div>'
   $('#thread').onchange=e=>change(list.find(t=>t.id===e.target.value))
   const input=$('#prompt')
   input.value=drafts.get(thread.id)||''
   input.oninput=()=>drafts.set(thread.id,input.value)
   input.onkeydown=e=>{
     if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&(!android||e.ctrlKey)){e.preventDefault();attempt(()=>send())}
   }
   messages();chips();feedback()
 }
 function feedback(){
   const label=$('#chatState')
   if(!label)return
   label.textContent=status||(job?job.note:!configured?'未设置密钥':active()&&thread.interval?'主动消息已开':'DeepSeek · 联网')
   const send=root.querySelector('[data-chat=send]')
   send.textContent=job?'停止':'发送'
   send.setAttribute('aria-label',send.textContent)
 }
 function messages(){
   const log=$('#messages')
   if(!log)return
   let html=!configured?'<div class="chat-warning">联网聊天需配置 API Key。离线导入 Word、TXT 可直接使用。'+button('key','设置密钥')+'</div>':''
   if(!thread.log.length)html+='<div class="chat-start"><b>'+esc(active()?thread.name:'写作助手')+'</b><p>'+(active()?'聊天只使用这张角色卡和本会话记录。可在右上角调整设定和主动消息。':'点「引用」选择一章、一卷或整本书。试试问“这章里两个人互相怎么称呼？”')+'</p>'+(!active()?button('folder','按目录导入旧稿'):'')+'</div>'
   if(thread.log.length>page)html+=button('older','更早的消息')
   for(const [i,m] of thread.log.entries()){
     if(i<thread.log.length-page)continue
     const me=m.role==='user',name=me?'我':m.local?'本机':active()?thread.name:'助手'
     html+='<div class="message '+(me?'mine':'')+'"><span class="avatar">'+esc(Array.from(name)[0])+'</span><div><small>'+esc(name)+'　'+stamp(m.at)+'</small><div class="bubble">'+(m.refs||[]).map(r=>'<b>↳ '+esc(r.title)+'</b>').join('')+esc(m.text)+'</div>'+
     (m.trace?.length?'<small>'+esc(m.trace.join(' · '))+'</small>':'')+
     (m.actions||[]).map((a,j)=>button('action:'+i+':'+j,a.type==='folder'?'选择文件夹':a.saved?'已存入素材库':'预览素材')).join('')+'</div></div>'
   }
   log.innerHTML=html;log.scrollTop=log.scrollHeight
 }
 function chips(){
   if(!$('#refList'))return
   $('#refList').innerHTML=refs.map(r=>'<button type="button" data-chat="remove:'+r.id+'" title="'+esc(names(r))+'">'+kindName[r.kind]+' · '+esc(r.title)+' ×</button>').join('')+
    (refs.length?'<small>本轮允许读取上述范围，按需发送原文</small>':'')
 }
 function addRef(row){
   if(!row||refs.some(r=>r.id===row.id))return
   if(refs.length>=8)return toast('每次最多引用 8 项')
   refs.push(row);chips()
 }
 function pick(){
   const list=available(),ids=new Set()
   let r=current()
   while(r){ids.add(r.id);r=list.find(x=>x.id===r.parent)}
   list.sort((a,b)=>Number(ids.has(b.id))-Number(ids.has(a.id)))
   modal('引用书稿','<p>只授权本次提问。书和卷包含下属章节，不含角色、素材、历史版本。</p><input id="refSearch" type="search" placeholder="查找书、卷、章、角色、素材"><div id="refPicker"></div>')
   const box=$('#refPicker')
   function listRows(){
     const q=$('#refSearch').value.toLowerCase()
     box.innerHTML=list.filter(r=>!q||names(r).toLowerCase().includes(q)).slice(0,100).map(r=>'<button data-select="'+r.id+'"><small>'+(ids.has(r.id)?'当前':'')+kindName[r.kind]+'</small><span>'+esc(names(r))+'</span></button>').join('')||'<p>没有可引用的内容</p>'
   }
   box.onclick=e=>{
     const id=e.target.closest('[data-select]')?.dataset.select
     if(id){addRef(list.find(r=>r.id===id));close()}
   }
   $('#refSearch').oninput=listRows;listRows()
 }
 function bindCards(){
   for(const node of document.querySelectorAll('[data-ref]:not([draggable])')){
     const {ref,kind}=node.dataset
     node.draggable=!android
     if(!links.has(ref))links.set(ref,uri({id:ref,kind}))
     links.get(ref).then(link=>node.dataset.link=link)
   }
 }
 let drag
 document.addEventListener('dragstart',e=>{
   const node=e.target.closest('[data-ref]')
   if(!node?.dataset.link)return
   drag=node.dataset
   e.dataTransfer.effectAllowed='copy'
   e.dataTransfer.setData('application/x-iwrite-ref',drag.link)
   e.dataTransfer.setData('text/plain',drag.link)
 })
 document.addEventListener('dragend',()=>{drag=null})
 document.addEventListener('dragover',e=>{
   if(drag&&e.target.closest('#chat,[data-act=chat]')){e.preventDefault();e.dataTransfer.dropEffect='copy'}
 })
 async function attach(ref){
   const row=available().find(r=>r.id===ref)
   if(!row)return toast('条目已失效')
   await show()
   if(broken)return
   if(active())change(state.threads.find(t=>t.kind==='assistant'))
   addRef(row)
 }
 document.addEventListener('drop',async e=>{
   if(!drag)return
   e.preventDefault()
   const {ref,link}=drag
   drag=null
   if(!e.target.closest('#chat,[data-act=chat]')||link!==e.dataTransfer.getData('application/x-iwrite-ref'))return
   await attach(ref)
 })
 // Narrow screens cannot display a drawer and the composer at once.
 if(android){
   let held,zone,timer,gesture=false
   const reset=()=>{clearTimeout(timer);held=null;zone?.remove();zone=null}
   const inside=y=>zone&&y>=zone.getBoundingClientRect().top
   document.addEventListener('touchstart',e=>{
     reset()
     const node=e.target.closest('[data-ref]')
     if(!node||e.touches.length!==1)return
     held={node,x:e.touches[0].clientX,y:e.touches[0].clientY}
     timer=setTimeout(()=>{
       if(!held||!node.isConnected)return
       zone=document.createElement('div')
       zone.id='dropZone';zone.textContent='拖到这里，引用到助手'
       document.body.append(zone)
     },420)
   },{passive:true})
   document.addEventListener('touchmove',e=>{
     if(!held)return
     const {clientX:x,clientY:y}=e.touches[0]
     if(!zone){
       if(Math.hypot(x-held.x,y-held.y)>9)reset()
       return
     }
     e.preventDefault()
     gesture=true
     zone.classList.toggle('over',!!inside(y))
   },{passive:false})
   document.addEventListener('touchend',e=>{
     if(zone){
       e.preventDefault();e.stopImmediatePropagation()
       if(gesture&&inside(e.changedTouches[0].clientY))attempt(()=>attach(held.node.dataset.ref))
     }
     gesture=false;reset()
   },{passive:false,capture:true})
   document.addEventListener('touchcancel',()=>{gesture=false;reset()})
   document.addEventListener('contextmenu',e=>{if(e.target.closest('[data-ref]'))e.preventDefault()})
 }


 async function settings(){
   await ready
   if(broken)return toast('无法读取本机对话，请检查系统密钥')
   if(job)return toast('请先停止当前请求')
   modal('DeepSeek · 密钥','<p>'+warning+'</p><p>密钥由本机系统保护，聊天单独加密，均不随书库同步或导出。同一系统账户可打开应用。不要在聊天里粘贴密钥或密码，泄露后请在服务商后台撤销。移除密钥不能撤回已发送的数据。</p><form>'+
     field(configured?'已配置 · 输入新密钥可替换':'API Key','apiKey','','password','required maxlength="256" placeholder="sk-…" spellcheck="false"')+
     '<label class="consent"><input required type="checkbox" id="consent"> 我了解联网、原文传输和费用风险</label>'+submit('在本机保存')+'</form>'+
     (configured?'<button class="link" data-act="forget">移除本机密钥并关闭主动消息</button>':''),{
       forget:()=>confirmBox('移除密钥','已有会话仍留在本机。',async()=>{
         if(!await invoke('forget'))return toast('移除失败')
         configured=false;for(const t of state.threads)t.interval=0
         await save();if(!root.hidden)draw();toast('已移除密钥')
       },'移除')
     },async()=>{
       let value=$('#apiKey').value.trim()
       if(!/^sk-[a-zA-Z0-9_-]{9,253}$/.test(value))throw Error('请检查 API Key 的格式')
       $('#apiKey').value=''
       try{await invoke('key',value);configured=true;close();if(!root.hidden)draw();toast('已保存在本机，首次发送时验证')}
       catch{toast('无法保存密钥，请检查系统密钥服务')}
       finally{value=''}
     })
 }
 function editCard(fresh=false){
   if(job)return toast('请先停止当前请求')
   const t=fresh?{...roleCard(),name:'',persona:''}:thread,role=t.kind==='role'
   modal(role?'角色卡':'会话设置','<form>'+field(role?'角色名':'会话名','threadName',t.name,'text','required maxlength="40"')+
     (role?'<label for="persona">性格、关系和说话习惯</label><textarea id="persona" maxlength="2500" required placeholder="例：同人社的校对，熟悉设定，喜欢用短句。">'+esc(t.persona)+'</textarea><label for="proactive">主动发消息</label><select id="proactive"><option value="0">关闭</option><option value="15">空闲 15 分钟后</option><option value="30">空闲 30 分钟后</option><option value="60">空闲 60 分钟后</option></select><p>开启后，应用在前台时可自动发送角色设定、备忘和近期聊天到 DeepSeek，按用量收费。只允许一张卡开启，每天最多 3 次。等你回复后再发。</p>':'')+
     '<label for="memo">随每次提问发送的备忘</label><textarea id="memo" maxlength="1600" placeholder="例：设定时间为原作结局两年后。">'+esc(t.memo||'')+'</textarea>'+submit('保存')+'</form>'+
     (fresh?'':'<div class="row"><button data-act="wipe">清空消息</button><i class="space"></i><button data-act="removeThread">删除'+(role?'角色卡':'会话')+'</button></div>'),{
       wipe:()=>confirmBox('清空消息','此会话的消息将从本机删除，备忘保留。',()=>{t.log=[];t.interval=0;change(t)},'清空'),
       removeThread:()=>confirmBox('删除「'+t.name+'」','同时删除本机消息和备忘。',()=>{
         state.threads=state.threads.filter(x=>x!==t);drafts.delete(t.id)
         let next=state.threads.find(x=>x.kind===t.kind)
         if(!next){next=role?roleCard():assistant();state.threads.push(next)}
         change(next)
       },'删除')
     },()=>{
       const interval=role?Number($('#proactive').value):0
       if(interval&&!configured)throw Error('请先设置密钥，或将主动消息设为关闭')
       const name=$('#threadName').value.trim(),persona=role?$('#persona').value.trim():''
       if(!name||role&&!persona)throw Error('请填写名称和角色设定')
       if(interval)for(const other of state.threads)other.interval=0
       Object.assign(t,{name,persona,memo:$('#memo').value.trim(),interval,last:Date.now()})
       if(fresh)state.threads.push(t)
       change(t)
     })
   if(role)$('#proactive').value=String(t.interval||0)
 }
 function stop(){
   if(!job)return
   job=null;feedback();toast('已停止后续调用。发出的请求仍可能计费')
 }
 async function send(auto=null){
   if(job){if(!auto)stop();return}
   const t=auto||thread,role=t.kind==='role',input=$('#prompt')
   const text=auto?'':input.value.trim()
   if(!text&&!auto)return toast('请输入消息')
   if(/sk-[a-z0-9_-]{9,}/i.test(text))return toast('疑似 API Key，已阻止发送')
   const local=!role&&!refs.length&&asksImport(text)
   if(!configured&&!local)return settings()
   const rows=role||!refs.length?[]:available().map(({id,kind,parent,title,text})=>({id,kind,parent,title,text})),targets=role?[]:refs.map(x=>rows.find(r=>r.id===x.id))
   if(targets.some(x=>!x))return toast('引用已失效，请移除后重选')
   const token=job={note:'正在回复…'}
   const alive=()=>job===token
   try{
     if(!auto){
       const refsSent=await Promise.all(targets.map(async r=>({title:r.title,uri:await uri(r)})))
       if(!alive())return
       if(!role&&!local&&t.name==='新会话')t.name=text.slice(0,22)
       t.log.push({role:'user',text,refs:refsSent,at:Date.now(),local})
       drafts.delete(t.id);input.value='';refs=[];chips()
       $('#thread').selectedOptions[0].textContent=t.name
       messages()
     }
     t.last=Date.now();feedback();await save()
     if(status||!alive()||auto&&(document.hidden||!document.hasFocus()))return
     const reply=local?{text:importHelp,local:true,actions:[{type:'folder'}]}:await respond({
       thread:t,rows,ids:targets.map(r=>r.id),proactive:!!auto,alive,
       progress:note=>{token.note=note+'…';feedback()},
       request:body=>invoke('request',JSON.stringify(body))
     })
     if(!alive())return
     t.log.push({...reply,role:'assistant',at:Date.now(),auto:!!auto})
     job=null;feedback()
     if(thread!==t||root.hidden){
       t.unread=true;badge();toast('收到一条新消息')
       if(!root.hidden&&t.kind===thread.kind)draw()
     }else messages()
     await save()
   }catch(e){
     if(alive()){
       if(!auto){
         job=null;feedback()
         t.log.push({role:'assistant',text:fault(e)+'。可重新发送，书稿需重新引用。',local:true,at:Date.now()})
         if(t===thread){messages();if(!input.value){input.value=text;drafts.set(t.id,text)}}
         await save()
       }else toast('主动消息失败 · '+fault(e))
     }
   }finally{if(alive()){job=null;feedback()}}
 }
 function trigger(){
   if(!configured||broken||job||document.hidden||!document.hasFocus()||$('dialog').open||document.body.classList.contains('focus'))return
   const t=state.threads.find(x=>x.interval)
   if(!t||t.kind!=='role'||t.log.at(-1)?.auto||drafts.get(t.id)||Date.now()-t.last<t.interval*60000)return
   const today=new Date().toDateString()
   if(state.day!==today){state.day=today;state.sent=0}
   if(state.sent>=3)return
   state.sent++;attempt(()=>send(t))
 }
 setInterval(trigger,30000)
 root.onclick=e=>{
   const el=e.target.closest('[data-chat]')
   if(!el)return
   const [cmd,a,b]=el.dataset.chat.split(':')
   attempt(async()=>{
     switch(cmd){
       case 'role':case 'assistant':
         if(thread.kind!==cmd)change(state.threads.find(t=>t.unread&&t.kind===cmd)||state.threads.find(t=>t.kind===cmd));break
       case 'new':if(active())editCard(true);else{const t=assistant();state.threads.unshift(t);change(t)}break
       case 'edit':editCard();break
       case 'key':await settings();break
       case 'help':hide();document.querySelector('#foot [data-act=help]').click();break
       case 'older':{const list=$('#messages'),h=list.scrollHeight;page+=80;messages();list.scrollTop=list.scrollHeight-h;break}
       case 'close':hide();break
       case 'refs':pick();break
       case 'remove':refs=refs.filter(r=>r.id!==a);chips();break
       case 'folder':folder();break
       case 'send':await send();break
       case 'action':{
         const action=thread.log[a].actions[b]
         if(action.type==='folder')folder(action.group)
         else if(!action.saved)material(action,()=>{action.saved=true;save();messages()})
       }
     }
   })
 }
 async function openKind(kind){
   await show()
   if(!broken&&kind&&thread.kind!==kind)change(state.threads.find(t=>t.kind===kind))
 }
 return {init,invoke,openKind,settings,bindCards,show,hide,badge,toggle:()=>root.hidden?show():hide(),flush:()=>queue}
}
