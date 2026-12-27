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
export async function poster(title,text,dark=false,pair){
  const custom=pair?.[2]
  const paper=custom?pair[1]:dark?'#192423':'#faf7ee'
  const ink=custom||(dark?'#e1e3dc':'#293834')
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
    ctx.fillStyle=paper
    ctx.fillRect(0,0,1080,canvas.height)
    ctx.fillStyle=custom||(dark?'#95c1ad':'#32695a')
    ctx.fillRect(90,85,52,7)
    ctx.font='bold 50px "SimSun", serif'
    ctx.fillText(title,88,177,904)
    ctx.font=font
    ctx.fillStyle=ink
    lines.forEach((l,j)=>ctx.fillText(l,90,278+j*72,900))
    ctx.fillStyle=custom||(dark?'#87a79d':'#789088')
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


// Windows working files and ZIP backups use the same deterministic tree.
export function draftLayout(live, revisions){
  const groups=new Map(),variants=new Map()
  for(const row of live){
    if(row.gone||!['book','volume','chapter'].includes(row.kind))continue
    if(!groups.has(row.parent))groups.set(row.parent,[])
    groups.get(row.parent).push(row)
  }
  for(const r of revisions){
    if(r.gone||r.kind!=='chapter')continue
    if(!variants.has(r.id))variants.set(r.id,[])
    variants.get(r.id).push(r)
  }
  const files=new Map()
  let count=0,branches=0
  function label(n,title){
    const safe=title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,42)
      .replace(/[\uD800-\uDBFF]$/,'').replace(/[. ]+$/,'')
    return String(n).padStart(4,'0')+' '+(safe||'未命名')
  }
  function walk(parent,prefix){
    const list=groups.get(parent)||[]
    list.forEach((r,i)=>{
      const path=prefix+label(i+1,r.title)
      if(r.kind!=='chapter'){
        if(groups.has(r.id))walk(r.id,path+'/')
        else files.set(path+'/',null)
        return
      }
      count++
      files.set(path+'.txt',r)
      let index=0
      for(const other of variants.get(r.id)||[]){
        if(other.rev===r.rev)continue
        files.set(prefix+label(i+1,other.title)+'（分支 '+(++index)+'）.txt',other)
        branches++
      }
    })
  }
  walk(null,'')
  return {files,count,branches}
}
export function draftArchive(live,revisions){
  const {files:layout,count,branches}=draftLayout(live,revisions)
  if(!count)throw Error('书库里还没有可备份的章节')
  if(layout.size>=65535)throw Error('目录和文件数量已超过单个 ZIP 的上限')
  const files=Object.create(null),encoder=new TextEncoder()
  for(const [path,row] of layout)files[path]=row?encoder.encode(row.text):new Uint8Array()
  return {count,branches,data:zipSync(files,{level:4})}
}
