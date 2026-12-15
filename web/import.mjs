import {unzipSync,read,find} from './vendor.mjs'
const fail=m=>{throw Error(m||'文件无法识别，请另存为未加密的 DOCX 再导入')}
function modern(bytes){
  let quota=20*1024*1024
  const file=unzipSync(bytes,{filter:f=>{
    if(f.name!=='word/document.xml')return false
    if((quota-=f.originalSize)<0)fail('正文过大，请分卷导入')
    return true
  }})['word/document.xml']
  if(!file)fail()
  const xml=new TextDecoder(file[0]===255?'utf-16le':'utf-8').decode(file)
  if(/<!DOCTYPE/i.test(xml))fail()
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if(doc.querySelector('parsererror'))fail()
  const body=doc.getElementsByTagNameNS('*','body')[0]
  if(!body)fail()
  let out=[]
  function walk(el){
    switch(el.localName){
      case 't':out.push(el.textContent);return
      case 'tab':out.push('\t');return
      case 'br':case 'cr':out.push('\n');return
      case 'del':case 'moveFrom':case 'fallback':case 'Fallback':return
    }
    for(const child of el.children)walk(child)
    if(el.localName==='p')out.push('\n')
    if(el.localName==='tc'){if(out.at(-1)==='\n')out.pop();out.push('\t')}
    if(el.localName==='tr'){if(out.at(-1)==='\t')out.pop();out.push('\n')}
  }
  walk(body)
  return out.join('')
}
// MS-DOC: FibRgLw97.ccpText limits extraction to the main story. CLX maps CP to file offsets.
function legacy(bytes){
  const ole=read(bytes,{type:'array'})
  if(find(ole,'EncryptedPackage'))fail('请在 Word 中取消加密并另存一份')
  const stream=name=>new Uint8Array(find(ole,name)?.content||[])
  const word=stream('WordDocument'), fib=new DataView(word.buffer)
  if(fib.getUint16(0,true)!==0xa5ec||fib.getUint16(2,true)<0xc1)fail()
  const flags=fib.getUint16(10,true)
  if(flags&0x8100)fail('请在 Word 中取消加密并另存一份')
  const table=new DataView(stream(flags&512?'1Table':'0Table').buffer)
  const length=fib.getUint32(76,true)
  let i=fib.getUint32(418,true)
  const end=i+fib.getUint32(422,true)
  while(i<end&&table.getUint8(i)===1)i+=3+table.getUint16(i+1,true)
  if(i>=end||table.getUint8(i)!==2)fail()
  const size=table.getUint32(i+1,true), pieces=(size-4)/12
  i+=5
  if(i+size>end||end>table.byteLength||!Number.isInteger(pieces)||pieces<1||length>8000000)fail()
  const out=[]
  for(let k=0;k<pieces;k++){
    const start=table.getUint32(i+k*4,true)
    if(start>=length)break
    const n=Math.min(length,table.getUint32(i+4+k*4,true))-start
    const fc=table.getUint32(i+4*(pieces+1)+8*k+2,true)
    const compressed=!!(fc&0x40000000)
    const offset=(fc&0x3fffffff)/(compressed?2:1), stop=offset+n*(compressed?1:2)
    if(n<0||stop>word.length)fail()
    out.push(new TextDecoder(compressed?'windows-1252':'utf-16le').decode(word.subarray(offset,stop)))
  }
  return out.join('').replace(/\x13[^\x14\x15]*[\x14\x15]/g,'').replace(/[\x07\x0b\x0c]/g,'\n').replace(/[\x00-\x08\x0e-\x1f]/g,'')
}
export function extract(name,bytes){
  if(bytes.length>32*1024*1024)fail('单次导入上限为 32 MB')
  let text
  try {
    if(bytes[0]===0x50&&bytes[1]===0x4b)text=modern(bytes)
    else if(bytes[0]===0xd0&&bytes[1]===0xcf)text=legacy(bytes)
    else if(/\.txt$/i.test(name)){
      const charset=bytes[0]===255?'utf-16le':bytes[0]===254?'utf-16be':'utf-8'
      try{text=new TextDecoder(charset,{fatal:true}).decode(bytes)}
      catch{text=new TextDecoder('gb18030').decode(bytes)}
    }else fail()
  }catch(e){if(/[\u4e00-\u9fa5]/.test(e.message))throw e;fail()}
  if(!text.trim())fail('未提取到文字，暂不支持扫描图片')
  return text.replace(/\r\n?/g,'\n').trimEnd()
}
export function split(text,title,auto){
  if(!auto)return [{title,text}]
  const parts=[]
  let lines=[],heading=title,found=false
  function save(){if(lines.join('').trim()||found)parts.push({title:heading,text:lines.join('\n').trimEnd()})}
  for(const line of text.split('\n')){
    if(/^(?:第\s*[零〇一二两三四五六七八九十百千万\d０-９]+\s*[章节回篇]|chapter\s+\d+\b).{0,56}$/i.test(line.trim())){
      save(); found=true;heading=line.trim();lines=[]
    } else lines.push(line)
  }
  save()
  return parts.length?parts:[{title,text}]
}
