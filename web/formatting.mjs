const flags={
 enterIndent:'段首增加两个全角空格',enterBlank:'段尾增加一个空行',
 trimSpaces:'删除空格',trimBlank:'删除空行',indent:'段首增加两个全角空格',blank:'段尾增加一个空行'
}
const defaults={left:0,right:0,enterIndent:false,enterBlank:false,trimSpaces:true,trimBlank:true,indent:true,blank:false}
export function layout(settings){
 const options={...defaults,...settings.layout}
 for(const side of ['left','right'])options[side]=Math.max(0,Math.min(10,parseInt(options[side],10)||0))
 return options
}
export function layoutControls(s){
 const opt=layout(s)
 const checks=keys=>'<div class="flag-grid">'+keys.map(k=>'<label class="flag"><input type="checkbox" data-layout="'+k+'" '+(opt[k]?'checked':'')+'>'+flags[k]+'</label>').join('')+'</div>'
 const section=(name,body)=>'<fieldset class="format-options"><legend>'+name+'</legend>'+body+'</fieldset>'
 const spacing=Number(s.spacing)||1.88
 const steps=[...new Set([1,1.15,1.25,1.5,1.75,1.88,2,2.5,2.6,spacing])].sort((a,b)=>a-b)
 return section('段落格式','<div class="layout-grid">'+['left','right'].map(k=>
   '<label>'+(k==='left'?'左':'右')+'缩进（字符）<input type="number" min="0" max="10" step="1" data-layout="'+k+'" value="'+opt[k]+'"></label>').join('')+
   '<label>行间距<select id="spacing">'+steps.map(step=>'<option value="'+step+'" '+(spacing===step?'selected':'')+'>'+(step===1?'单':step)+'倍行距</option>').join('')+'</select></label></div>')+
   section('回车排版',checks(['enterIndent','enterBlank']))+
   section('一键排版',checks(['trimSpaces','indent','trimBlank','blank']))
}
export function bindLayout(form,s,update){
 form.querySelector('#spacing').onchange=e=>{s.spacing=+e.target.value;update()}
 for(const el of form.querySelectorAll('[data-layout]')){
   el.oninput=()=>{
     const k=el.dataset.layout
     s.layout??={}
     s.layout[k]=el.type==='checkbox'?el.checked:el.value
     s.layout[k]=layout(s)[k]
     update()
   }
   if(el.type==='number')el.onchange=()=>{el.value=layout(s)[el.dataset.layout]}
 }
}
export function lineBreak(opt){
 return (opt.enterBlank?'\n\n':'\n')+(opt.enterIndent?'　　':'')
}
export function typeset(text,opt=defaults){
 const lines=[]
 for(let p of text.split(/\r\n?|\n/)){
   if(!p.trim()){
     if(!opt.trimBlank)lines.push(opt.trimSpaces?'':p)
     continue
   }
   // Retain word separators in Latin prose, even when cleaning Chinese spacing.
   if(opt.trimSpaces)p=p.trim().replace(/[ \t　]+/g,(gap,i,s)=>
     /[\p{Script=Latin}\d]/u.test(s[i-1])&&/[\p{Script=Latin}\d]/u.test(s[i+gap.length])?' ':'')
   if(opt.indent)p='　　'+p.trimStart()
   if(opt.blank&&lines.length&&lines.at(-1).trim())lines.push('')
   lines.push(p)
 }
 return lines.join('\n')
}

// UTF-16 offsets match textarea.selectionStart/End. Ranges are half-open.
export function validBold(bold,text){
 if(bold==null)return true
 let end=-1
 return Array.isArray(bold)&&bold.every(r=>{
   if(!Array.isArray(r)||r.length!==2||!r.every(Number.isSafeInteger)||r[0]<=end||r[0]<0||r[1]<=r[0]||r[1]>text.length)return false
   end=r[1]
   return true
 })
}
function extend(out,start,end){
 if(end<=start)return
 const last=out.at(-1)
 if(last&&last[1]>=start)last[1]=Math.max(last[1],end)
 else out.push([start,end])
}
export function isBold(ranges,start,end=start){
 return ranges.some(([a,b])=>a<=start&&b>=end&&(start!==end||start>a))
}
export function spliceBold(ranges,start,end,length,active){
 const out=[],shift=length-(end-start)
 for(const [a,b] of ranges)if(a<start)extend(out,a,Math.min(b,start))
 if(active)extend(out,start,start+length)
 for(const [a,b] of ranges)if(b>end)extend(out,Math.max(a,end)+shift,b+shift)
 return out
}
// Selection anchors disambiguate insertion into repeated characters.
export function difference(before,after,start=before.length,end=start){
 let a=0,b=before.length,c=after.length
 start=Math.min(start,b);end=Math.min(end,b)
 while(a<start&&a<c&&before.charCodeAt(a)===after.charCodeAt(a))a++
 while(b>end&&c>a&&before.charCodeAt(b-1)===after.charCodeAt(c-1)){b--;c--}
 while(a<b&&a<c&&before.charCodeAt(a)===after.charCodeAt(a))a++
 return [a,b,c-a]
}
export function remapBold(before,after,ranges){
 if(!ranges?.length)return []
 const [a,b,n]=difference(before,after,0)
 return spliceBold(ranges,a,b,n,isBold(ranges,a,b))
}
// Formatting changes whitespace only. Walk both texts once, keeping the same
// characters bold and moving the selection with them, even for repeated lines.
export function formatState(state,opt){
 const {text,bold,start,end}=state,after=typeset(text,opt)
 if(after===text)return state
 const marks=[],selection=[]
 let j=0,r=0
 for(let i=0;i<=text.length;i++){
   if(i===text.length||!/\s/.test(text[i]))while(j<after.length&&/\s/.test(after[j]))j++
   if(start===i)selection[0]=j
   if(end===i)selection[1]=j
   if(i===text.length||/\s/.test(text[i]))continue
   while(r<bold.length&&bold[r][1]<=i)r++
   if(r<bold.length&&bold[r][0]<=i){
     if(marks.at(-1)?.source===r)marks.at(-1).end=j+1
     else marks.push({start:j,end:j+1,source:r})
   }
   j++
 }
 const spans=[]
 for(const m of marks)extend(spans,m.start,m.end)
 return {...state,text:after,bold:spans,start:selection[0],end:selection[1]}
}
