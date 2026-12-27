import {button} from './icons.mjs'
import {difference,formatState,isBold,lineBreak,spliceBold} from './formatting.mjs'

const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b)
const sentence=/[。！？.!?；;\r\n]$/u
export class History {
 past=[]
 future=[]
 group=null
 record(before,after,type,now=performance.now()){
   this.future.length=0
   const last=this.past.at(-1)
   const typing=type==='insertText'
   const canGroup=before.start===before.end&&after.start===after.end&&
     (typing||type==='deleteContentBackward'||type==='deleteContentForward')
   if(canGroup&&this.group===type&&last&&now-last.at<1500&&last.after.end===before.start){
     last.after=after
     last.at=now
   }else{
     this.past.push({before,after,type,at:now})
   }
   this.group=canGroup&&!(typing&&sentence.test(after.text[after.end-1]))?type:null
   // Strings are shared between adjacent undo entries. Bound large manuscripts.
   let chars=0
   for(let i=this.past.length-1;i>=0;i--){
     chars+=this.past[i].before.text.length
     if(i<this.past.length-1&&(chars>4e6||this.past.length-i>150)){
       this.past.splice(0,i+1)
       break
     }
   }
 }
 step(redo){
   this.group=null
   const entry=(redo?this.future:this.past).pop()
   if(!entry)return
   const to=redo?this.past:this.future
   to.push(entry)
   return redo?entry.after:entry.before
 }
}

export function makeEditing(editor,bar,ink,{options,save,search,toast}){
 const controls=[['bold','加粗'],['undo','撤回'],['redo','恢复'],['search','查找'],['format','一键排版']]
 bar.innerHTML=controls.map(([id,label])=>button(id,label,id,false).replace('data-act','data-edit')).join('')
 const keys=Object.fromEntries([...bar.children].map(el=>[el.dataset.edit,el]))
 let text='',bold=[],history=new History(),id,override=null,pending,composition
 const cache=new Map()
 function capture(){
   return {text,bold,start:editor.selectionStart,end:editor.selectionEnd,scroll:editor.scrollTop}
 }
 function active(s){
   if(override&&override.at===s.start&&s.start===s.end)return override.value
   return isBold(s.bold,s.start,s.end)
 }
 function status(){
   if(composition)return
   const state=capture()
   if(override&&(state.start!==override.at||state.end!==override.at))override=null
   keys.bold.setAttribute('aria-pressed',String(active(state)))
   keys.undo.disabled=!history.past.length
   keys.redo.disabled=!history.future.length
 }
 function scroll(){
   if(ink.hidden)return
   ink.scrollTop=editor.scrollTop
   ink.scrollLeft=editor.scrollLeft
 }
 function resize(){
   if(ink.hidden)return
   ink.style.width=editor.clientWidth+'px'
   ink.style.height=editor.clientHeight+'px'
   scroll()
 }
 function paint(){
   ink.hidden=!bold.length
   ink.replaceChildren()
   if(bold.length){
     // Text nodes only. Simulate heavier strokes without changing line metrics.
     const frag=document.createDocumentFragment()
     let pos=0
     for(const [a,b] of bold){
       const strong=document.createElement('strong')
       strong.textContent=text.slice(a,b)
       frag.append(text.slice(pos,a),strong)
       pos=b
     }
     frag.append(text.slice(pos))
     ink.append(frag)
     resize()
   }
   status()
 }
 function load(row){
   const ranges=row?.bold||[],value=row?.text||''
   if(id===row?.id&&text===value&&same(bold,ranges)){status();return}
   if(id&&id!==row?.id){
     history.group=null
     cache.set(id,{text,bold,history})
     if(cache.size>4)cache.delete(cache.keys().next().value)
   }
   id=row?.id;text=value;bold=ranges
   const previous=cache.get(id)
   history=previous&&previous.text===text&&same(previous.bold,bold)?previous.history:new History()
   cache.delete(id)
   override=pending=composition=null
   paint()
 }
 function apply(state,backup=false,formatOnly=false){
   const diff=text!==state.text
   text=state.text;bold=state.bold
   if(editor.value!==text)editor.value=text
   editor.focus({preventScroll:true})
   editor.setSelectionRange(state.start,state.end)
   editor.scrollTop=state.scroll
   paint()
   save({text,bold},backup,diff,formatOnly)
 }
 function step(redo=false){
   if(composition)return
   const formatOnly=(redo?history.future:history.past).at(-1)?.type==='format'
   const state=history.step(redo)
   override=pending=null
   if(state)apply(state,false,formatOnly)
 }
 function toggle(){
   if(composition)return
   const before=capture(),{start,end}=before,on=!active(before)
   history.group=null
   if(start===end){
     override={at:start,value:on}
     editor.focus({preventScroll:true});status()
   }else{
     override=null
     const after={...before,bold:spliceBold(bold,start,end,end-start,on)}
     history.record(before,after,'bold')
     apply(after)
   }
 }
 function format(){
   if(composition)return
   const before=capture(),after=formatState(before,options())
   if(before===after)return toast('无需调整')
   override=null
   history.record(before,after,'format')
   apply(after,true,true)
   toast('已排版，可撤回')
 }
 // Programmatic insertion has no native caret scrolling in several WebViews.
 function revealCaret(center=false){
   if(editor.scrollHeight<=editor.clientHeight)return
   const probe=editor.cloneNode()
   probe.style.cssText='position:absolute;visibility:hidden;top:0;left:0;height:1px;padding-bottom:0;width:'+editor.clientWidth+'px'
   probe.value=text.slice(0,editor.selectionEnd)
   editor.parentElement.append(probe)
   const bottom=probe.scrollHeight,line=parseFloat(getComputedStyle(probe).lineHeight)
   probe.remove()
   if(center)editor.scrollTop=bottom-editor.clientHeight/2
   else if(bottom+line>editor.scrollTop+editor.clientHeight)editor.scrollTop=bottom+line-editor.clientHeight
   else if(bottom-line<editor.scrollTop)editor.scrollTop=bottom-2*line
 }
 function commit(before,type){
   const next=editor.value
   if(text===next){paint();return}
   const start=type==='deleteContentBackward'?Math.min(editor.selectionStart,before.start):before.start
   let ranges=bold
   if(bold.length||override?.value){
     const [a,b,n]=difference(text,next,start,before.end)
     ranges=spliceBold(bold,a,b,n,active(before))
   }
   const after={...capture(),text:next,bold:ranges}
   if(type==='insertText'&&next.slice(start,after.end).includes('\n'))type='insertLineBreak'
   history.record(before,after,type)
   if(override)override.at=after.end
   text=next;bold=ranges
   paint()
   save({text,bold},false,true,false,type)
 }
 function insert(value){
   if(composition)return
   const before=capture()
   editor.focus({preventScroll:true})
   editor.setRangeText(value,before.start,before.end,'end')
   commit(before,'command')
   revealCaret()
 }
 editor.addEventListener('compositionstart',()=>{
   composition=capture()
   pending=null
   // Let the platform paint its own underlined composing text.
   ink.hidden=true
 })
 editor.addEventListener('compositionend',()=>{
   const before=composition
   composition=pending=null
   if(before)commit(before,'insertText')
 })
 editor.addEventListener('beforeinput',e=>{
   if(composition||e.isComposing)return
   pending=null
   if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){
     if(e.cancelable){e.preventDefault();step(e.inputType==='historyRedo')}
     return
   }
   if(e.inputType==='insertLineBreak'||e.inputType==='insertParagraph'){
     const enter=lineBreak(options())
     if(enter!=='\n'&&e.cancelable){e.preventDefault();insert(enter);return}
   }
   pending=capture()
 })
 editor.addEventListener('input',e=>{
   if(composition){
     // Android keyboards may leave a suggestion underline on a committed word.
     // Real pre-edit events use insertCompositionText. Hardware insertText /
     // delete events explicitly marked non-composing must still be saved.
     if(e.isComposing||!['insertText','insertLineBreak','deleteContentBackward','deleteContentForward'].includes(e.inputType))return
     pending=composition
     composition=null
   }
   if(/^history(Undo|Redo)$/.test(e.inputType)){
     editor.value=text
     step(e.inputType==='historyRedo')
     return
   }
   const before=pending||capture()
   pending=null
   commit(before,e.inputType)
 })
 editor.addEventListener('keydown',e=>{
   if(e.isComposing||composition||e.keyCode===229)return
   if(e.shiftKey&&e.key==='Enter'){e.preventDefault();insert('\n');return}
   if(e.key.startsWith('Arrow')||['Home','End','PageUp','PageDown'].includes(e.key))history.group=null
   if(!e.ctrlKey||e.altKey)return
   const k=e.key.toLowerCase()
   if(k==='z'||k==='y'||k==='b'&&!e.shiftKey){
     e.preventDefault()
     if(k==='b')toggle()
     else step(k==='y'||e.shiftKey)
   }
 })
 editor.addEventListener('scroll',scroll)
 editor.addEventListener('pointerdown',()=>{history.group=null})
 editor.addEventListener('blur',()=>{history.group=null})
 editor.addEventListener('select',status)
 document.addEventListener('selectionchange',()=>{if(document.activeElement===editor)status()})
 new ResizeObserver(resize).observe(editor)
 const actions={bold:toggle,undo:()=>step(),redo:()=>step(true),format,search}
 for(const [name,el] of Object.entries(keys)){
   el.onpointerdown=e=>{if(!composition)e.preventDefault()}
   el.onclick=actions[name]
 }
 status()
 return {load,insert,format,undo:actions.undo,redo:actions.redo,resize,revealCaret,
   composing:row=>!!composition&&id===row.id&&text===row.text}
}
