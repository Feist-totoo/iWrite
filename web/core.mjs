import {validBold,remapBold} from './formatting.mjs'
export {typeset} from './formatting.mjs'
const utf = new TextEncoder()
const dec = new TextDecoder('utf-8',{fatal:true})
const random = n => crypto.getRandomValues(new Uint8Array(n))
export const uid = () => [...random(16)].map(x => x.toString(16).padStart(2,'0')).join('')
export function b64(data) {
  const a = new Uint8Array(data)
  let s=''
  for(let i=0;i<a.length;i+=16384) s+=String.fromCharCode(...a.subarray(i,i+16384))
  return btoa(s)
}
export const un64 = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0))
export const count = s => (s.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{Script=Latin}\d]+|[^\s\p{P}\p{S}\p{M}]/gu)||[]).length
export const ipOK = ip => /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.(?:0|[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])){2}$/.test(ip) && ip!=='100.100.100.100'
export function lanIP(ip){
 if(typeof ip!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip))return false
 const parts=ip.split('.')
 if(parts.some(n=>Number(n)>255||String(Number(n))!==n))return false
 const [a,b]=parts.map(Number)
 return a===10||a===172&&b>=16&&b<=31||a===192&&b===168
}
export const maxBytes=128*1024*1024

export async function derive(password,salt=b64(random(16))) {
  if(un64(salt).length!==16) throw Error('书库文件损坏')
  const p=await crypto.subtle.importKey('raw',utf.encode(password),'PBKDF2',false,['deriveKey'])
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:un64(salt),iterations:600000,hash:'SHA-256'},p,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  return {key,salt}
}
export async function seal(key,object,context) {
  const bytes=utf.encode(JSON.stringify(object))
  if(bytes.length>maxBytes) throw Error('书库已超过 128 MiB，请先导出并清理历史版本')
  const iv=random(12)
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf.encode(context)},key,bytes)
  return b64(iv)+'.'+b64(cipher)
}
export async function openBox(key,box,context) {
  const parts=box.split('.')
  if(parts.length!==2)throw Error('无效密文')
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(parts[0]),additionalData:utf.encode(context)},key,un64(parts[1]))
  return JSON.parse(dec.decode(bytes))
}
export async function pack(keys,vault) {
  return JSON.stringify({version:1,salt:keys.salt,...(keys.wrapped?{wrapped:keys.wrapped}:{}),box:await seal(keys.key,vault,'yinmo/vault/1')})
}
export async function unpack(password,raw) {
  const {version,salt,box}=JSON.parse(raw)
  if(version!==1)throw Error('不支持的书库版本')
  const keys=await derive(password,salt)
  const vault=await openBox(keys.key,box,'yinmo/vault/1')
  validate(vault.rows)
  return {keys,vault}
}
export async function credentials(user,password,salt=uid()){
  user=user.normalize('NFC').trim()
  if(!user||user.length>64||password.length<12||!password.trim())throw Error('请填写账号，密码至少 12 位')
  if(!/^[a-f0-9]{32}$/.test(salt))throw Error('无效的同步请求')
  const p=await crypto.subtle.importKey('raw',utf.encode(password),'PBKDF2',false,['deriveBits'])
  const secret=b64(await crypto.subtle.deriveBits({name:'PBKDF2',salt:utf.encode('yinmo/account/1/'+salt+'/'+user),iterations:600000,hash:'SHA-256'},p,256))
  return {user,salt,secret}
}
export async function channel(account,nonce) {
  if(!/^[a-f0-9]{96}$/.test(nonce)||!nonce.startsWith(account.salt))throw Error('电脑账号已变更，请重新登录')
  const secret=await crypto.subtle.importKey('raw',un64(account.secret),'HKDF',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'HKDF',salt:utf.encode(nonce),info:utf.encode('yinmo/sync/1'),hash:'SHA-256'},secret,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export const blank=()=>({device:uid(),rows:[],current:null,settings:{size:20,font:'song',spacing:1.88,width:776,skin:'dark',margin:20},sync:null})
export function insert(db,kind,title,parent=null,text=''){
  const id=uid()
  const row={id,kind,title,parent,text,history:[],at:Date.now(),rev:uid(),v:{[db.device]:1},gone:false,
    order:1+db.rows.reduce((n,r)=>r.parent===parent?Math.max(n,r.order):n,0)}
  db.rows.push(row)
  return row
}
export function addBook(db,title,first=true){
  const book=insert(db,'book',title)
  const vol=insert(db,'volume','第一卷',book.id)
  if(first)db.current=insert(db,'chapter','第一章',vol.id).id
  return vol
}
// Old cover numbers point to retired illustrations. Keep the rows readable.
export function bookCover(row){
  return row.coverImage || row.coverStyle || null
}
export const validCoverImage=src=>typeof src==='string'&&src.length<=96*1024&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(src)
export function edit(db,row,changes,backup=false,resolve=false) {
  const now=Date.now()
  if(row.bold?.length&&'text' in changes&&changes.text!==row.text&&!('bold' in changes))
    changes={...changes,bold:remapBold(row.text,changes.text,row.bold)}
  // Editing a remote head must not accidentally acknowledge our own competing edit.
  if(!resolve && db.rows.some(r=>r.id===row.id && r!==row && r.v[db.device]>(row.v[db.device]||0)))db.device=uid()
  if((backup||now-row.at>300000 || now-(row.history[0]?.at||0)>300000) && row.text && ('text' in changes || backup)){
    row.history=[{at:now,text:row.text,title:row.title,...(row.bold?.length?{bold:row.bold}:{})},...row.history].slice(0,20)
  }
  if(resolve){
    for(const r of db.rows.filter(r=>r.id===row.id && r!==row)){
      for(const [id,n] of Object.entries(r.v)) row.v[id]=Math.max(row.v[id]||0,n)
    }
    db.rows=db.rows.filter(r=>r.id!==row.id || r===row)
  }
  row.v[db.device]=(row.v[db.device]||0)+1
  Object.assign(row,changes,{at:now,rev:uid()})
}
const isId=s=>typeof s==='string' && /^[a-f0-9]{32}$/.test(s)
export function validate(rows){
  const fail=()=>{throw Error('书库数据不完整，请检查版本')}
  if(!Array.isArray(rows)||rows.length>100000)fail()
  const byId=new Map()
  for(const r of rows){
    if(!r||!isId(r.id)||!isId(r.rev)||!['book','volume','chapter','person','material'].includes(r.kind)||
      (r.shortcut!=null&&(typeof r.shortcut!=='string'||r.shortcut.length>32))||
      (r.intro!=null&&(typeof r.intro!=='string'||r.intro.length>4000))||
      (r.cover!=null&&(!Number.isInteger(r.cover)||r.cover<0||r.cover>8))||
      (r.coverChosen!=null&&typeof r.coverChosen!=='boolean')||
      (r.coverStyle!=null&&(r.kind!=='book'||!Number.isInteger(r.coverStyle)||r.coverStyle<0||r.coverStyle>3))||
      (r.coverImage!=null&&(r.kind!=='book'||!validCoverImage(r.coverImage)))||
      typeof r.text!=='string'||typeof r.title!=='string'||typeof r.gone!=='boolean'||!Number.isFinite(r.order)||!Number.isFinite(r.at)||
      (r.bold!=null&&(r.kind!=='chapter'||!validBold(r.bold,r.text)))||
      !Array.isArray(r.history)||r.history.some(h=>typeof h.text!=='string'||!validBold(h.bold,h.text)||typeof h.title!=='string'||!Number.isFinite(h.at))||
      !r.v||!Object.keys(r.v).length||Object.entries(r.v).some(([k,n])=>!isId(k)||!Number.isSafeInteger(n)||n<1))fail()
    if(byId.has(r.id)&&byId.get(r.id).kind!==r.kind)fail()
    byId.set(r.id,r)
  }
  for(const r of rows)if(r.kind==='book'?r.parent!==null:byId.get(r.parent)?.kind!==(r.kind==='chapter'?'volume':'book'))fail()
}
const dominates=(x,y)=>Object.keys(y).every(k=>x[k]>=y[k])&&Object.keys(x).some(k=>x[k]>(y[k]||0))
// Keep every concurrent head. Timestamps only affect display order, never causality.
export function merge(a,b){
  validate(a);validate([...a,...b])
  const groups=new Map()
  for(const row of [...a,...b]){
    let g=groups.get(row.id)||[]
    if(g.some(x=>x.rev===row.rev||dominates(x.v,row.v)))continue
    g=g.filter(x=>!dominates(row.v,x.v))
    groups.set(row.id,[...g,row])
  }
  const rows=[...groups.values()].flat().sort((x,y)=>x.id.localeCompare(y.id)||Number(x.gone)-Number(y.gone)||y.at-x.at||x.rev.localeCompare(y.rev))
  validate(rows)
  return rows
}
export function primary(rows){return [...new Map([...rows].reverse().map(r=>[r.id,r])).values()].sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id))}
export const children=(rows,parent)=>rows.filter(r=>r.parent===parent&&!r.gone&&r.kind!=='person'&&r.kind!=='material')
export function txt(rows,row){
  const parts=[]
  function visit(r){
    parts.push(r.title)
    if(r.kind==='chapter')parts.push(r.text)
    else for(const c of children(rows,r.id))visit(c)
  }
  visit(row)
  return '\ufeff'+parts.join('\n\n').replace(/\r?\n/g,'\r\n')
}
