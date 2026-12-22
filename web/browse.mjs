import {indexBooks,sortBooks} from './shelf.mjs'
import {icon,button} from './icons.mjs'

const covers=['松山','灯塔','电车','雪狐','云帆','秋亭','月城','春湖','夜读']
export const jacket=(i)=>'<i class="jacket" aria-hidden="true" style="--x:'+(i%3)+';--y:'+Math.floor(i/3)+'"></i>'
export const coverOptions=chosen=>'<fieldset class="covers"><legend>封面</legend>'+covers.map((name,i)=>
 '<label title="'+name+'"><input type="radio" name="cover" aria-label="'+name+'" value="'+i+'" '+(i===chosen?'checked':'')+'>'+jacket(i)+'</label>').join('')+'</fieldset>'

export function makeBrowser(root,{rows,db,esc,rowCount,open,create,manage,home,changed}){
 const $=s=>root.querySelector(s)
 const action=(glyph,title,key)=>button(glyph,title,key,false)
 root.innerHTML='<div class="wall"></div>'+
   '<div class="browse-top">'+action('back','返回主书架','homeShelf')+
   '<div class="browse-heading"><b>切换书籍</b><small></small></div>'+action('more','书籍管理','manageBook')+'</div>'+
   '<div class="browse-bottom">'+action('plus','新建书籍','newbook')+
   '<div class="seek">'+action('back','上一本','prevBook')+'<output></output>'+
   '<input type="range" min="0" value="0" aria-label="切换书籍">'+action('right','下一本','nextBook')+'</div>'+
   action('search','查找书籍','findBook')+'</div>'+
   '<div class="book-list" hidden><div class="row"><input type="search" placeholder="搜索书名或简介" aria-label="搜索书名或简介">'+
   action('close','关闭搜索','closeList')+'</div><div class="book-results"></div></div>'
 const wall=$('.wall'),range=$('.seek input'),panel=$('.book-list'),search=$('.book-list input')
 let list=[],at=0,touch,wheel=0
 const selected=()=>list[at]?.row.id
 function results(){
   const q=search.value.trim().toLowerCase()
   $('.book-results').innerHTML=list.map(({row,cover,chapters,words},i)=>{
     if(q&&!(row.title+' '+(row.intro||'')).toLowerCase().includes(q))return ''
     return '<button data-open="'+i+'">'+jacket(cover)+'<span>'+esc(row.title)+'<small>'+chapters+' 章 · '+words.toLocaleString()+' 字</small></span>'+icon('right')+'</button>'
   }).join('')||'<p>没有找到匹配的书籍</p>'
 }
 function pick(i){
   const n=list.length
   if(!n)return
   at=(i+n)%n
   if(db().settings.switchSelected!==selected()){
     db().settings.switchSelected=selected()
     changed()
   }
   range.value=at
   $('.seek output').textContent=(at+1)+' / '+n
   $('.browse-heading small').textContent=list[at].row.title
   const keep=new Set()
   // Keep one instance per book. Only the nearest eight neighbours need art.
   const left=Math.min(4,Math.floor((n-1)/2))
   for(let d=-left;d<=Math.min(4,n-1-left);d++){
     const pos=(at+d+n)%n,book=list[pos],{row,cover,last,words,chapters}=book
     let card=wall.querySelector('[data-pos="'+pos+'"]')
     if(!card){
       card=document.createElement('button')
       card.dataset.pos=pos
       card.className='manuscript'
       const desc=row.intro||last?.title||'还没有章节'
       card.innerHTML=jacket(cover)+'<b>'+esc(row.title)+'</b><span class="blurb">'+esc(desc.slice(0,180))+
        '</span><span class="book-stats"><span>'+chapters+' 章 · '+words.toLocaleString()+' 字</span>'+icon('go')+'</span>'
       wall.append(card)
     }
     keep.add(card)
     card.tabIndex=d===0?0:-1
     card.dataset.slot=d
     card.setAttribute('aria-current',d===0)
     card.setAttribute('aria-label',(d?'选中':(last?'继续写作':'新建分卷'))+'《'+row.title+'》')
     card.title=card.getAttribute('aria-label')
   }
   for(const card of [...wall.children])if(!keep.has(card))card.remove()
 }
 function refresh(id=selected()){
   if(root.hidden)return
   list=indexBooks(rows(),db(),rowCount)
   for(const b of list)b.cover=b.row.cover??((b.number-1)%covers.length)
   sortBooks(list,db().settings.shelfSort)
   wall.replaceChildren()
   range.max=Math.max(0,list.length-1)
   for(const el of root.querySelectorAll('.seek button,.seek input'))el.disabled=list.length<2
   $('[data-act=manageBook]').disabled=!list.length
   if(!list.length){
     $('.browse-heading small').textContent='暂无书籍'
     $('.seek output').textContent='0 / 0'
     wall.innerHTML=button('plus','创建第一本书','newbook',true,'primary')
   }else pick(Math.max(0,list.findIndex(b=>b.row.id===id)))
   if(!panel.hidden)results()
 }
 function resume(i){
   const book=list[i]
   if(!book)return
   if(book.last)open(book.last)
   else create('volume',book.row.id)
 }
 function closeList(){
   panel.hidden=true
   root.focus({preventScroll:true})
 }
 const local={
   homeShelf:()=>home(selected()),
   manageBook:()=>manage(list[at].row),
   prevBook:()=>pick(at-1),nextBook:()=>pick(at+1),
   findBook:()=>{panel.hidden=false;search.value='';results();search.focus()},
   closeList
 }
 search.oninput=results
 range.oninput=()=>pick(+range.value)
 root.onclick=e=>{
   const target=e.target.closest('button')
   if(!target)return
   const {act,pos,open}=target.dataset
   if(local[act]){e.stopPropagation();local[act]()}
   else if(open!==undefined)resume(+open)
   else if(pos!==undefined)Number(pos)===at?resume(at):pick(+pos)
 }
 wall.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return
   touch={id:e.pointerId,x:e.clientX,y:e.clientY}
   e.target.closest('button')?.setPointerCapture(e.pointerId)
 }
 wall.onpointercancel=()=>{touch=null}
 wall.onpointerup=e=>{
   if(touch?.id!==e.pointerId)return
   const dx=e.clientX-touch.x,dy=e.clientY-touch.y
   touch=null
   if(Math.max(Math.abs(dx),Math.abs(dy))<28)return
   const delta=Math.abs(dx)>Math.abs(dy)?dx:dy
   pick(at+(delta<0?1:-1))
   const block=ev=>{ev.preventDefault();ev.stopPropagation()}
   wall.addEventListener('click',block,{capture:true,once:true})
   setTimeout(()=>wall.removeEventListener('click',block,true),180)
 }
 wall.onwheel=e=>{
   const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
   if(Math.abs(d)>2&&Date.now()-wheel>230){wheel=Date.now();pick(at+Math.sign(d))}
 }
 return {
   get visible(){return !root.hidden},refresh,
   show(id){
     root.hidden=false;document.body.classList.add('browsing')
     db().settings.switchOpen=true
     refresh(id);root.focus({preventScroll:true});changed()
   },
   hide(){
     if(root.hidden)return
     root.hidden=true;panel.hidden=true;document.body.classList.remove('browsing')
     db().settings.switchOpen=false;changed()
   },
   back(){if(panel.hidden)local.homeShelf();else closeList()},
   key(e){
     if(!panel.hidden){
       if(e.key==='Enter'&&e.target===search){e.preventDefault();$('.book-results button')?.click()}
       return
     }
     if(e.key==='/'||e.ctrlKey&&e.key==='f'){e.preventDefault();local.findBook();return}
     if(e.target===range)return
     if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
       e.preventDefault();pick(at+(e.key==='ArrowRight'?1:-1))
       if(e.target.closest('.manuscript'))$('.manuscript[aria-current=true]')?.focus({preventScroll:true})
     }
     if(e.key==='Enter'&&e.target===root){e.preventDefault();resume(at)}
   }
 }
}
