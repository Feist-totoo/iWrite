import {uid} from './core.mjs'
export const presets={
 fog:['雾蓝','#E6EFF4','#263F53'], lotus:['藕荷','#F6EDEF','#563840'],
 reed:['苇岸','#EDEFE2','#354636'], dusk:['暮海','#172937','#DBE7EC'],
 plum:['夜梅','#302631','#ECDDE4'], cocoa:['可可','#342D29','#EFE2CC'],
 clay:['陶砂','#F3E5D9','#603C30'], graphite:['铅灰','#E8E8E7','#343639']
}
function light(hex){
 const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
 return r*.2126+g*.7152+b*.0722
}
function ratio(paper,ink){
 const a=light(paper),b=light(ink)
 return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
}
export function palette({name,paper,ink}){
 if(typeof name!=='string'||!name.trim()||name.length>16||![paper,ink].every(x=>typeof x==='string'&&/^#[a-f\d]{6}$/i.test(x)))throw Error('请使用六位色值，名称不超过 16 字')
 if(ratio(paper,ink)<4.5)throw Error('文字与纸张对比不足，请调整至 4.5 以上')
 return {name:name.trim(),paper,ink}
}
export function pairs(s){
 return Object.fromEntries((s.palettes||[]).flatMap(p=>{
   try{const c=palette(p);return /^[a-f0-9]{32}$/.test(p.id)?[['pair'+p.id,[c.name,c.paper,c.ink]]]:[]}catch{return []}
 }))
}
export function paintPair(root,[,paper,ink]){
 const mix=percent=>'color-mix(in srgb,'+ink+' '+percent+'%,'+paper+')'
 const props={paper,ink,surface:mix(2),side:mix(4),base:mix(7),tint:mix(12),sub:mix(76),line:mix(13),accent:ink,btn:ink,'btn-ink':paper}
 for(const [key,val] of Object.entries(props)){
   if(ink)root.style.setProperty('--'+key,val)
   else root.style.removeProperty('--'+key)
 }
 const dark=!!ink&&light(paper)<light(ink)
 root.style.colorScheme=ink?(dark?'dark':'light'):''
 return dark
}
export function customize({$,esc,db,modal,apply,close,toast},proposed){
 const s=db.settings,items=s.palettes=(s.palettes||[]).filter(p=>{try{return !!palette(p)}catch{return false}})
 const current=items.find(p=>'pair'+p.id===s.skin)
 const style=getComputedStyle(document.documentElement)
 const draft=proposed?palette(proposed):current||{name:'新配色',paper:style.getPropertyValue('--paper').trim(),ink:style.getPropertyValue('--ink').trim()}
 function swatch(id,title,hex){
   return '<div><label>'+title+'<input type="color" id="'+id+'" value="'+hex+'"></label>'+
    '<input id="'+id+'Hex" aria-label="'+title+'色值" maxlength="7" autocomplete="off" spellcheck="false" value="'+hex+'"></div>'
 }
 modal('自定义双色主题','<input id="pairTitle" maxlength="16" aria-label="配色名称" value="'+esc(draft.name)+'">'+
  '<div class="custom-pair">'+swatch('pairPaper','纸张',draft.paper)+swatch('pairInk','文字',draft.ink)+'<button id="invertTheme">对调</button></div>'+
  '<div class="theme-preview">第二章　山间来信\n　　雨停了。窗台上的水珠一颗接一颗，滚进了新长的叶子里。</div><p id="pairInfo" role="status"></p>'+
  '<button class="primary submit" data-act="savePair">保存并使用</button>'+
  '<p>也可以在助手中输入「设计一款低饱和灰蓝纸张、深蓝墨色的写作主题」。联网使用 DeepSeek 会产生费用，配色无需引用正文。</p>'+
  items.map((v,i)=>'<div class="row"><button class="theme-name" data-act="wear'+i+'"><i style="color:'+v.ink+';background:'+v.paper+'">文</i>'+esc(v.name)+'</button><button data-act="forget'+i+'">移除</button></div>').join(''),
  {savePair:()=>{
    const p=palette(read()),existing=items.find(t=>t.name===p.name)
    if(!existing&&items.length>=24)return toast('最多保留 24 个自定义主题')
    if(existing&&!confirmOverwrite(existing,p))return
    if(existing)Object.assign(existing,p)
    else items.push({...p,id:uid()})
    apply('pair'+(existing||items.at(-1)).id)
  },...Object.fromEntries(items.flatMap((v,i)=>[['wear'+i,()=>apply('pair'+v.id)],['forget'+i,()=>{
    items.splice(i,1);apply(s.skin==='pair'+v.id?'paper':s.skin)
  }]]))})
 let asked=''
 function confirmOverwrite(old,p){
   if(old.ink===p.ink&&old.paper===p.paper||asked===JSON.stringify(p))return true
   asked=JSON.stringify(p);toast('已有同名主题，再点一次覆盖，或修改名称');return false
 }
 const hex=id=>'#'+$(id+'Hex').value.trim().replace(/^#/,'').toUpperCase()
 const read=()=>({name:$('#pairTitle').value,paper:hex('#pairPaper'),ink:hex('#pairInk')})
 const ids=['#pairPaper','#pairInk']
 function render(){
   const c=read(),preview=$('.theme-preview'),save=$('[data-act=savePair]')
   const valid=ids.every(id=>/^#[0-9A-F]{6}$/.test(hex(id)))
   $('#invertTheme').disabled=!valid
   if(valid){
     for(const id of ids)$(id).value=hex(id)
     preview.style.background=c.paper;preview.style.color=c.ink
   }
   try{
     palette(c)
     $('#pairInfo').textContent='正文对比度 '+ratio(c.paper,c.ink).toFixed(2)+'∶1'
     save.disabled=false
   }catch(e){$('#pairInfo').textContent=e.message;save.disabled=true}
 }
 $('#pairTitle').oninput=render
 for(const id of ids){
   $(id).oninput=()=>{$(id+'Hex').value=$(id).value.toUpperCase();render()}
   $(id+'Hex').oninput=render
 }
 $('#invertTheme').onclick=()=>{const {ink,paper}=read();$('#pairPaperHex').value=ink;$('#pairInkHex').value=paper;render()}
 render()
}
