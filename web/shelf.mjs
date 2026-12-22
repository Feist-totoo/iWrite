import {bookCover,validCoverImage} from './core.mjs'

export function jacket(i,escapedTitle){
 if(validCoverImage(i))return '<img class="jacket artwork" alt="" draggable="false" src="'+i+'">'
 if(Number.isInteger(i))return '<span class="jacket artwork" aria-hidden="true" style="--x:'+(i%3)+';--y:'+Math.floor(i/3)+'"></span>'
 return '<span class="jacket lettering"><b>'+escapedTitle+'</b></span>'
}

// The shelf only indexes live books, volumes and chapters. Writing stays in the vault.
export function indexBooks(rows,db,rowCount){
 const books=new Map(),volumes=new Map()
 for(const row of rows)if(!row.gone&&row.kind==='book'){
   books.set(row.id,{row,cover:bookCover(row),number:books.size+1,volumes:0,chapters:0,words:0,at:row.at,saved:!!db.settings.pins?.[row.id]})
 }
 for(const row of rows)if(!row.gone&&row.kind==='volume'){
   const b=books.get(row.parent)
   if(b){b.volumes++;b.at=Math.max(b.at,row.at);volumes.set(row.id,b)}
 }
 for(const row of rows)if(!row.gone&&row.kind==='chapter'){
   const b=volumes.get(row.parent)
   if(!b)continue
   b.chapters++;b.words+=rowCount(row);b.at=Math.max(b.at,row.at)
   const score=row.id===db.current?2:row.id===db.settings.lastChapter?.[b.row.id]?1:0
   if(!b.last||score>b.score||score===b.score&&row.at>b.last.at){b.last=row;b.score=score}
 }
 return [...books.values()]
}
const num=n=>String(n).padStart(2,'0')
export function sortBooks(list,order){
 return list.sort((a,b)=>order==='name'?a.row.title.localeCompare(b.row.title,'zh',{numeric:true}):order==='size'?b.words-a.words:b.at-a.at)
}
const stamp=ms=>{const d=new Date(ms);return [d.getFullYear(),num(d.getMonth()+1),num(d.getDate())].join('.')}
export function makeShelf(root,{esc,btn,icon,rowCount,changed,bookId,db,rows,open,create,menu,focusEditor}){
 let all=[],list=[],selected,onlyStars=false,drag,lastWheel=0,order='recent'
 const $=s=>root.querySelector(s)
 const index=()=>list.findIndex(b=>b.row.id===selected)
 const current=()=>list[index()]
 const button=(name,label,action,short=false)=>btn(name,label,action,!short)
 root.innerHTML='<div class="s-top"><div><h1>我的书架</h1><div class="s-kicker">MANUSCRIPT &nbsp; ARCHIVE</div></div>'+
 '<div class="s-actions">'+button('grid','切换书籍','switchBooks',true)+button('search','检索','sSearch')+button('markBook','收藏','sStars')+button('sort','排序','sSort',true)+(globalThis.desktop?.backupZip?button('export','备份 ZIP','backupZip'):'')+button('plus','新书','newbook')+'</div></div>'+
 '<div class="s-scene"><div class="s-haze"></div><div class="s-array"></div></div>'+
 '<div class="s-info" aria-live="polite"></div>'+
 '<div class="s-bottom"><div class="s-count"></div><div class="s-paging">'+button('back','上一本','sPrev',true)+'<input type="range" min="0" value="0" aria-label="选择书稿">'+button('right','下一本','sNext',true)+'</div><div class="s-total"></div>'+button('import','导入','import')+button('trash','回收站','trash',true)+'</div>'+
 '<div class="s-index" hidden><div class="row">'+icon('search')+'<input type="search" placeholder="搜索书名或简介" aria-label="搜索书名或简介">'+button('close','关闭检索','sClose',true)+'</div><div class="s-results"></div></div>'
 const query=$('.s-index input'),range=$('.s-paging input')
 function search(){
   const q=query.value.trim().toLowerCase()
   $('.s-results').innerHTML=list.filter(b=>(b.row.title+' '+(b.row.intro||'')).toLowerCase().includes(q)).map(b=>
     '<button data-id="'+b.row.id+'"><small>'+num(b.number)+'</small><span>'+esc(b.row.title)+'</span><small>'+b.words.toLocaleString()+' 字</small></button>'
   ).join('')||'<p>没有匹配的书稿</p>'
 }
 function closeSearch(){$('.s-index').hidden=true;root.focus({preventScroll:true})}
 function pick(i){
   if(!list.length)return
   selected=list[(i+list.length)%list.length].row.id
   draw()
 }
 function resume(){
   const b=current()
   if(!b)return
   if(b.last)open(b.last)
   else create('volume',b.row.id)
 }
 function draw(){
   const pos=index(),b=current(),n=list.length
   if(b&&db().settings.shelfSelected!==selected){
     db().settings.shelfSelected=selected;changed()
   }
   $('.s-count').innerHTML='<b>'+num(pos+1)+'</b> / '+num(n)
   $('.s-total').textContent=(onlyStars?'收藏':'全部')+' · '+list.reduce((n,b)=>n+b.words,0).toLocaleString()+' 字'
   $('.s-paging').style.visibility=n>1?'visible':'hidden'
   range.max=Math.max(0,n-1);range.value=Math.max(0,pos)
   $('[data-act=sStars]').setAttribute('aria-pressed',onlyStars)
   const sort=$('[data-act=sSort]')
   sort.title='排序 · '+({recent:'最近更新',name:'书名',size:'字数'})[order]
   root.classList.toggle('s-empty',!b)
   const scene=$('.s-array'),info=$('.s-info')
   if(!b){
     scene.replaceChildren()
     info.innerHTML='<h2>'+(onlyStars?'暂无收藏':'书架空空')+'</h2>'+(onlyStars?button('book','查看全部','sStars'):button('plus','创建第一本书','newbook'))
     return
   }
   const keep=new Set()
   // Keep a single physical copy per book, also when wrapping at either end.
   const left=Math.min(7,Math.floor((n-1)/2))
   for(let d=-left;d<=Math.min(14,n-left-1);d++){
     const item=list[(pos+d+n)%n],id=item.row.id
     let el=scene.querySelector('[data-id="'+id+'"]')
     if(!el){
       el=document.createElement('button');el.dataset.id=id;el.className='s-book'
       el.tabIndex=-1
       el.innerHTML='<i class="s-pages"></i><i class="s-cover"></i><i class="s-spine"><small></small><strong></strong><em></em></i>'
       scene.append(el)
     }
     keep.add(el)
     if(el.dataset.revision!==item.row.rev){
       el.querySelector('.s-cover').innerHTML=jacket(item.cover,esc(item.row.title))
       el.dataset.revision=item.row.rev
     }
     el.querySelector('strong').textContent=item.row.title
     el.querySelector('small').textContent=num(item.number)
     el.title=item.row.title
     el.setAttribute('aria-label',item.row.title)
     el.setAttribute('aria-current',d===0)
     el.style.setProperty('--slot',d)
     el.style.zIndex=20+d
   }
   for(const el of [...scene.children])if(!keep.has(el))el.remove()
   info.innerHTML='<div class="s-id">NO. '+String(b.number).padStart(3,'0')+'<i></i>'+stamp(b.at)+'</div>'+
     '<div class="s-name"><h2 title="'+esc(b.row.title)+'">'+esc(b.row.title)+'</h2>'+button('markBook',b.saved?'取消收藏':'收藏本书','sPin',true)+'</div>'+
     '<details class="s-details"><summary>书籍详情</summary><div class="s-meta">'+b.volumes+' 卷　'+b.chapters+' 章　'+b.words.toLocaleString()+' 字</div>'+
     '<div class="s-last">'+esc(b.last?.title||'还没有章节')+'</div>'+
     '<button class="s-intro" data-act="intro-'+b.row.id+'">'+esc(b.row.intro||'添加书籍简介')+'</button></details>'+
     '<div class="s-open"><button data-act="sOpen"><span>'+(b.last?'继续写作':'新建分卷')+'</span>'+icon('go')+'</button>'+button('dots','书籍管理','sManage',true)+'</div>'
   $('[data-act=sPin]').setAttribute('aria-pressed',b.saved)
 }
 function refresh(){
   if(root.hidden)return
   all=indexBooks(rows(),db(),rowCount)
   list=all.filter(b=>!onlyStars||b.saved)
   sortBooks(list,order)
   if(index()<0)selected=list[0]?.row.id
   draw()
   if(!$('.s-index').hidden)search()
 }
 function show(restore=false,id){
   if(!root.hidden)return
   selected=id||(restore&&db().settings.shelfSelected)||bookId();onlyStars=false
   order=db().settings.shelfSort||'recent'
   root.hidden=false;document.body.classList.add('shelving')
   db().settings.shelfOpen=true;refresh();root.focus({preventScroll:true});changed()
 }
 function hide(focus=true){
   if(root.hidden)return
   $('.s-sort')?.remove();root.hidden=true;document.body.classList.remove('shelving')
   $('.s-index').hidden=true
   db().settings.shelfOpen=false;changed()
   if(focus)focusEditor()
 }
 const actions={
   sPrev:()=>pick(index()-1),sNext:()=>pick(index()+1),sOpen:resume,
   sManage:()=>menu(current().row),
   sStars:()=>{onlyStars=!onlyStars;refresh()},
   sPin:()=>{
     const pins=db().settings.pins??={}
     if(pins[selected])delete pins[selected];else pins[selected]=true
     changed();refresh()
   },
   sSearch:()=>{query.value='';$('.s-index').hidden=false;search();query.focus()},
   sClose:closeSearch,
   sSort:()=>{
     const sort=$('.s-sort')
     if(sort){sort.remove();return}
     $('.s-actions').insertAdjacentHTML('beforeend','<div class="s-sort">'+Object.entries({recent:'最近更新',name:'书名',size:'字数'}).map(([id,l])=>'<button data-sort="'+id+'">'+(order===id?'✓　':'　　')+l+'</button>').join('')+'</div>')
   }
 }
 query.oninput=search
 range.oninput=()=>pick(+range.value)
 root.addEventListener('click',e=>{
   const target=e.target.closest('button'),act=target?.dataset.act
   if(act!=='sSort')$('.s-sort')?.remove()
   if(target?.dataset.sort){order=target.dataset.sort;db().settings.shelfSort=order;changed();refresh()}
   if(target?.dataset.id){
     if(target.closest('.s-index')){selected=target.dataset.id;closeSearch();draw()}
     else if(target.dataset.id===selected)resume()
     else{selected=target.dataset.id;draw()}
   }
   if(actions[act]){e.stopPropagation();actions[act]()}
 })
 const scene=$('.s-scene')
 scene.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return
   drag={x:e.clientX,y:e.clientY};e.target.setPointerCapture(e.pointerId)
 }
 scene.onpointercancel=()=>drag=null
 scene.onpointerup=e=>{
   if(!drag)return
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y
   drag=null
   if(Math.abs(dx)>32&&Math.abs(dx)>Math.abs(dy)){
     pick(index()+(dx<0?1:-1))
     const block=ev=>{ev.preventDefault();ev.stopPropagation()}
     scene.addEventListener('click',block,{capture:true,once:true})
     setTimeout(()=>scene.removeEventListener('click',block,true),200)
   }
 }
 root.addEventListener('wheel',e=>{
   if(e.target.closest('.s-index,.s-details[open]')||root.scrollHeight>root.clientHeight)return
   const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   if(Math.abs(d)>2&&Date.now()-lastWheel>220){lastWheel=Date.now();pick(index()+Math.sign(d))}
 },{passive:true})
 function key(e){
   if(!$('.s-index').hidden){
     if(e.key==='Enter'&&e.target===query){e.preventDefault();$('.s-results button')?.click()}
     return
   }
   if(e.target===range&&e.key.startsWith('Arrow'))return
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();pick(index()+(e.key==='ArrowLeft'?-1:1))}
   if(e.key==='Enter'&&(!e.target.closest('button')||e.target.closest('.s-paging'))){e.preventDefault();resume()}
   if(e.key==='/'||e.ctrlKey&&e.key==='f'){e.preventDefault();actions.sSearch()}
   if(e.ctrlKey&&e.key==='n'){e.preventDefault();create('book')}
 }
 return {show,hide,refresh,key,get selected(){return selected},get visible(){return !root.hidden},back(onRoot=hide){
   if(!$('.s-index').hidden)closeSearch()
   else if($('.s-sort'))$('.s-sort').remove()
   else onRoot()
 }}
}
