import {count,edit,children,uid} from './core.mjs'

export function anthology(chapters,titles=true,separate=true){
 if(!chapters.length)throw Error('至少选择一篇')
 const contents=chapters.map(c=>(titles?c.title+'\n\n':'')+c.text)
 return '\ufeff'+contents.join(separate?'\n\n＊　＊　＊\n\n':'\n\n').replace(/\r\n?|\n/g,'\r\n')
}
export function workbench({$,modal,close,esc,toast,db,rows,changed,flush,output,open,current,record,attempt}){
 const shelf=()=>children(rows(),null)
 const chapters=b=>children(rows(),b.id).flatMap(v=>children(rows(),v.id))
 const sources=()=>shelf().flatMap(b=>[...chapters(b),...rows().filter(x=>x.parent===b.id&&!x.gone&&['person','material'].includes(x.kind))])
 const get=id=>rows().find(x=>x.id===id)
 const owner=c=>c?.kind==='chapter'?get(get(c.parent)?.parent):get(c?.parent)
 function collect(r){
   const books=shelf()
   const available=new Map(books.flatMap(b=>chapters(b).map(c=>[c.id,c])))
   if(!available.size)return toast('暂无可导出的章节')
   const counts=new Map()
   const pick=b=>b?.kind==='book'?chapters(b):b?.kind==='volume'?children(rows(),b.id):b?[b]:[]
   const first=r?.kind==='book'?r:owner(r)||books[0]
   let selected=pick(r).map(c=>c.id),editing=''
   const data=db().settings
   const groups=data.anthologies??=[]
   modal('合集 · 导出为一个 TXT','<div class="collect"><div class="row"><select id="collections" aria-label="已存合集"></select><button type="button" id="dropList">移除</button></div>'+
    '<input id="bundleName" maxlength="90" aria-label="合集名称" placeholder="合集名称"><div class="row"><select id="bookSource" aria-label="从书中选篇">'+books.map(b=>'<option value="'+b.id+'">'+esc(b.title)+'</option>').join('')+'</select><button id="pickAll">全选本书</button></div>'+
    '<div id="sourceList" class="piece-list"></div><div class="row"><b id="bundleSize"></b><i class="space"></i><button id="clearList">清空</button></div><div id="bundleOrder" class="piece-list"></div>'+
    '<div class="row options"><label><input id="partTitle" type="checkbox" checked>保留篇名</label><label><input id="partRule" type="checkbox">篇间分隔符</label></div>'+
    '<p>可跨书选篇。保存的合集仅在本机记录篇序，导出时取各篇当前正文。TXT 为明文。</p><div class="row"><button id="saveList">保存合集</button><i class="space"></i><button class="primary" data-act="bundleOut">合并导出</button></div></div>',{
      bundleOut:async()=>{
        const name=title()
        const text=anthology(selected.map(id=>available.get(id)),$('#partTitle').checked,$('#partRule').checked)
        if(await output(name+'.txt',new TextEncoder().encode(text))){if($('#bundleOrder'))close();toast('已合并导出 '+selected.length+' 篇')}
      }
    })
   const name=$('#bundleName'),src=$('#bookSource'),menu=$('#collections'),list=$('#sourceList'),out=$('#bundleOrder')
   src.value=first.id
   const title=()=>name.value.trim().replace(/[. ]+$/,'').slice(0,88)||'未命名合集'
   function menus(){
     menu.innerHTML='<option value="">新合集</option>'+groups.map(g=>'<option value="'+g.id+'">'+esc(g.name)+'</option>').join('')
     menu.value=editing
     $('#dropList').disabled=!editing
   }
   function draw(){
     const chosen=new Set(selected)
     for(const el of list.querySelectorAll('input'))el.checked=chosen.has(el.value)
     $('#bundleSize').textContent='篇序　'+selected.length+' 篇 · '+selected.reduce((n,id)=>{if(!counts.has(id))counts.set(id,count(available.get(id).text));return n+counts.get(id)},0).toLocaleString()+' 字'
     const y=out.scrollTop
     out.innerHTML=selected.map((id,i)=>{
       const c=available.get(id)
       return '<div class="row"><span>'+ (i+1)+'　'+esc(c.title)+'<small>'+esc(owner(c)?.title)+'</small></span>'+['上移','下移','移除'].map((l,k)=>'<button aria-label="'+l+'" data-index="'+i+'" data-move="'+k+'" '+(k===0&&!i||k===1&&i===selected.length-1?'disabled':'')+'>'+['↑','↓','×'][k]+'</button>').join('')+'</div>'
     }).join('')||'<small>勾选上方章节，按选择顺序合并。</small>'
     out.scrollTop=y
   }
   function source(){
     list.innerHTML=children(rows(),src.value).map(v=>'<small>'+esc(v.title)+'</small>'+children(rows(),v.id).map(c=>'<label><input type="checkbox" value="'+c.id+'">'+esc(c.title)+'</label>').join('')).join('')
     draw()
   }
   src.onchange=source
   list.onchange=e=>{const x=e.target;selected=x.checked?[...selected,x.value]:selected.filter(id=>id!==x.value);draw()}
   out.onclick=e=>{
     const b=e.target.closest('[data-move]')
     if(!b)return
     const i=+b.dataset.index,k=+b.dataset.move
     const [id]=selected.splice(i,1)
     if(k!==2)selected.splice(i+(k?1:-1),0,id)
     draw()
   }
   $('#pickAll').onclick=()=>{selected=[...new Set([...selected,...chapters(get(src.value)).map(c=>c.id)])];draw()}
   $('#clearList').onclick=()=>{selected=[];draw()}
   menu.onchange=()=>{
     editing=menu.value
     const group=groups.find(g=>g.id===editing)
     name.value=group?.name||''
     selected=(group?.ids||[]).filter(id=>available.has(id))
     if(group&&selected.length!==group.ids.length)toast('已跳过移入回收站或不可用的章节')
     menus();draw()
   }
   $('#dropList').onclick=()=>{const i=groups.findIndex(g=>g.id===editing);if(i<0)return;groups.splice(i,1);editing='';menus();changed();toast('已移除合集，原稿不变，可重新保存当前篇序')}
   $('#saveList').onclick=()=>{
     if(!selected.length)return toast('至少选择一篇')
     if(!editing){editing=uid();groups.push({id:editing})}
     Object.assign(groups.find(g=>g.id===editing),{name:title(),ids:selected.slice()})
     menus();changed();toast('合集已保存')
   }
   name.value=first.title+' · 合集'
   menus();source()
 }
 const pane=$('#reference'),area=$('#refText'),pick=$('#splitPicker')
 let refId,revision
 function hide(){
   pane.hidden=true;refId=null;area.value='';pick.replaceChildren()
   document.body.classList.remove('paired')
 }
 function reflect(r){if(r?.id===refId&&area.readOnly){area.value=r.text;revision=r.rev}}
 function refresh(){
   if(!refId)return
   const items=sources(),r=items.find(x=>x.id===refId)
   if(!r||!current())return hide()
   pick.innerHTML=items.map(x=>'<option value="'+x.id+'">'+esc(owner(x)?.title+' / '+(x.kind==='chapter'?get(x.parent).title:x.kind==='material'?'素材':'角色')+' / '+x.title)+'</option>').join('')
   pick.value=refId
   const locked=r.id===current().id||r.kind!=='chapter'
   $('#swapRef').disabled=locked
   area.readOnly=locked
   $('#refHint').textContent=locked?'只读参照':'可编辑 · 自动保存'
   if(revision!==r.rev||area.value!==r.text){
     const y=area.scrollTop
     area.value=r.text;revision=r.rev;area.scrollTop=y
   }
 }
 function split(){
   if(!pane.hidden)return hide()
   if(!current())return toast('请先打开章节')
   const items=sources()
   refId=(items.find(r=>r.id!==current().id&&owner(r)===owner(current()))||items.find(r=>r.id!==current().id)||current()).id
   document.body.classList.remove('drawer','catalog-open')
   document.body.classList.add('paired')
   pane.hidden=false;refresh()
 }
 pick.onchange=()=>{refId=pick.value;area.scrollTop=0;refresh()}
 $('#swapRef').onclick=()=>{
   const next=get(refId)
   refId=current().id;open(next);refresh()
 }
 $('#closeRef').onclick=hide
 area.oninput=e=>{
   const r=get(refId)
   if(!r||area.readOnly||revision!==r.rev){refresh();return toast('参照内容有更新，请重试')}
   const delta=count(area.value)-count(r.text)
   edit(db(),r,{text:area.value})
   revision=r.rev;record(delta,owner(r).id,e.inputType);changed()
 }
 area.onblur=()=>attempt(()=>flush())
 $('#refWidth').oninput=e=>document.documentElement.style.setProperty('--reference',e.target.value+'%')
 return {collect,split,refresh,hide,reflect}
}
