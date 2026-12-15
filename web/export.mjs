import {zipSync} from './vendor.mjs'
import {un64} from './core.mjs'
function layout(ctx,text,width){
  const rows=[]
  const seg=Intl.Segmenter?new Intl.Segmenter('zh',{granularity:'grapheme'}):null
  const cache=new Map()
  for(const p of text.split('\n')){
    let line='',w=0
    for(const item of seg?seg.segment(p):Array.from(p)){
      const char=typeof item==='string'?item:item.segment
      if(!cache.has(char))cache.set(char,ctx.measureText(char).width)
      const cw=cache.get(char)
      if(w+cw>width&&line){rows.push(line);line='';w=0}
      line+=char;w+=cw
    }
    rows.push(line)
  }
  return rows
}
export async function poster(title,text,dark=false){
  const canvas=document.createElement('canvas')
  canvas.width=1080
  const ctx=canvas.getContext('2d',{alpha:false})
  const font='38px "SimSun", "Noto Serif CJK SC", serif'
  ctx.font=font
  const rows=layout(ctx,text,900)
  const pages=Math.max(1,Math.ceil(rows.length/158))
  if(pages>36)throw Error('本章过长，请先拆章再导出长图')
  const files={}
  for(let i=0;i<pages;i++){
    const lines=rows.slice(i*158,(i+1)*158)
    canvas.height=340+lines.length*72
    ctx.fillStyle=dark?'#192423':'#faf7ee'
    ctx.fillRect(0,0,1080,canvas.height)
    ctx.fillStyle=dark?'#95c1ad':'#32695a'
    ctx.fillRect(90,85,52,7)
    ctx.font='bold 50px "SimSun", serif'
    ctx.fillText(title,88,177,904)
    ctx.font=font
    ctx.fillStyle=dark?'#e1e3dc':'#293834'
    lines.forEach((l,j)=>ctx.fillText(l,90,278+j*72,900))
    ctx.fillStyle=dark?'#87a79d':'#789088'
    ctx.font='26px serif'
    ctx.textAlign='center'
    ctx.fillText(pages===1?'·   完   ·':(i+1)+'  /  '+pages,540,canvas.height-63)
    const uri=canvas.toDataURL('image/png')
    if(!uri.startsWith('data:image/png;base64,'))throw Error('图片过大，请分章导出')
    const data=un64(uri.split(',')[1])
    if(pages===1)return {ext:'png',data}
    files[String(i+1).padStart(2,'0')+'.png']=data
    await new Promise(resolve=>setTimeout(resolve,0))
  }
  return {ext:'zip',data:zipSync(files,{level:0})}
}
