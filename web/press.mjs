// A stationary press edits the item under the finger. Dragging a reference to
// the assistant must not also open the chapter or its menu on release.
export function bindPress({open,attach}){
  let held,timer,zone
  const reset=()=>{clearTimeout(timer);held=null;zone?.remove();zone=null}
  const hit=target=>{
    const book=target.closest('.s-book,.s-results [data-id],[data-book-id]')
    if(book)return {node:book,id:book.dataset.bookId||book.dataset.id}
    const row=target.closest('#tree .chapter')
    const ref=row?.querySelector('[data-ref]')||target.closest('[data-ref]')
    if(ref)return {node:row||ref,id:row?ref.dataset.ref:null,ref:ref.dataset.ref}
  }
  document.addEventListener('contextmenu',e=>{
    const item=hit(e.target)
    if(!item?.id&&!held)return
    e.preventDefault()
    if(!held&&item?.id)open(item.id)
  })
  document.addEventListener('touchstart',e=>{
    reset()
    const item=hit(e.target)
    if(!item||e.touches.length!==1)return
    held={...item,x:e.touches[0].clientX,y:e.touches[0].clientY}
    timer=setTimeout(()=>{
      if(!held?.node.isConnected)return reset()
      held.ready=true
      if(!held.ref)return
      zone=document.createElement('div')
      zone.id='dropZone'
      zone.textContent=held.id?'松开管理章节 · 拖到这里引用到助手':'拖到这里，引用到助手'
      document.body.append(zone)
    },450)
  },{passive:true})
  document.addEventListener('touchmove',e=>{
    if(!held)return
    const {clientX:x,clientY:y}=e.touches[0]
    if(Math.hypot(x-held.x,y-held.y)>10){
      if(!zone)return reset()
      held.moved=true
    }
    if(zone){
      e.preventDefault()
      zone.classList.toggle('over',!!held.moved&&y>=zone.getBoundingClientRect().top)
    }
  },{passive:false})
  document.addEventListener('touchend',e=>{
    const item=held
    const drop=item?.moved&&zone&&e.changedTouches[0].clientY>=zone.getBoundingClientRect().top
    reset()
    if(!item?.ready)return
    e.preventDefault();e.stopImmediatePropagation()
    if(!item.node.isConnected)return
    if(drop)attach(item.ref)
    else if(item.id&&!item.moved)open(item.id)
  },{passive:false,capture:true})
  document.addEventListener('touchcancel',reset)
  window.addEventListener('blur',reset)
}
