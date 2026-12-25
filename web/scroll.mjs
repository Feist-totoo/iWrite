// Android WebView's overlay scrollbar is transient and cannot be grabbed.
export function makeScrollRail(editor,rail){
 const thumb=rail.querySelector('div'),label=rail.querySelector('output')
 let pending=0,drag=null
 function measure(){
   pending=0
   const max=editor.scrollHeight-editor.clientHeight
   rail.hidden=!editor.clientHeight||max<=1
   if(rail.hidden)return
   rail.style.top=(editor.getBoundingClientRect().top-rail.offsetParent.getBoundingClientRect().top)+'px'
   const h=rail.clientHeight, size=Math.min(h,Math.max(42,h*editor.clientHeight/editor.scrollHeight))
   const ratio=Math.min(1,Math.max(0,editor.scrollTop/max))
   const top=(h-size)*ratio,percent=Math.round(ratio*100)
   thumb.style.height=size+'px'
   thumb.style.transform='translateY('+top+'px)'
   label.style.top=top+size/2+'px'
   label.value=percent+'%'
   rail.setAttribute('aria-valuenow',percent)
   return {travel:h-size,max,size,top}
 }
 function refresh(){if(!pending)pending=requestAnimationFrame(measure)}
 function move(e){
   if(drag?.id!==e.pointerId)return
   const {travel,max,origin}=drag
   editor.scrollTop=Math.max(0,Math.min(1,(e.clientY-origin)/travel))*max
   refresh()
 }
 rail.onpointerdown=e=>{
   if(e.button!==0||drag)return
   e.preventDefault()
   const m=measure()
   if(!m?.travel)return
   const y=rail.getBoundingClientRect().top,offset=e.clientY-y-m.top
   drag={...m,id:e.pointerId,origin:y+(offset>=0&&offset<=m.size?offset:m.size/2)}
   rail.setPointerCapture(e.pointerId)
   rail.classList.add('dragging')
   move(e)
 }
 rail.onpointermove=move
 rail.onpointerup=move
 rail.onlostpointercapture=()=>{drag=null;rail.classList.remove('dragging')}
 rail.onkeydown=e=>{
   const page=editor.clientHeight*.9
   const target={Home:0,End:editor.scrollHeight,ArrowUp:editor.scrollTop-40,
     ArrowDown:editor.scrollTop+40,PageUp:editor.scrollTop-page,PageDown:editor.scrollTop+page}[e.key]
   if(target!==undefined){e.preventDefault();editor.scrollTop=target}
 }
 rail.onwheel=e=>{e.preventDefault();editor.scrollTop+=e.deltaY*(e.deltaMode===1?36:e.deltaMode===2?editor.clientHeight:1)}
 editor.addEventListener('scroll',refresh,{passive:true})
 const observer=new ResizeObserver(refresh)
 observer.observe(editor)
 editor.classList.add('with-rail')
 document.fonts.ready.then(refresh)
 return refresh
}
