import {draftLayout} from './export.mjs'
import {edit,pack,primary,uid,maxBytes} from './core.mjs'

// Keep file identities private to this PC. Account credentials, notes and
// revision history never go in the chapter files or their names.
function snapshot(db){
 const files=new Map()
 for(const [path,row] of draftLayout(primary(db.rows),db.rows).files){
   if(row)files.set(path.toLowerCase(),{path,row:{...row,v:{...row.v}}})
 }
 return files
}
export function windowsDrafts(native,store){
 let disk=new Map()
 function pathFor(id){
   for(const {path,row} of disk.values())if(row.id===id)return path
   throw Error('章节已移除，无法定位')
 }
 // Read a revision before deciding whether a change was local, external, or both.
 async function refresh(db){
   if(!disk.size)return null
   const changes=await native.readDrafts([...disk.values()].map(({path,row})=>({path,text:row.text})))
   if(!changes.length)return null
   const revisions=new Map(db.rows.map(r=>[r.rev,r]))
   const updates=[],missing=[],forks=[]
   for(const {path,text} of changes){
     const saved=disk.get(path.toLowerCase())
     if(text==null){missing.push(path);continue}
     const base=saved.row
     const now=revisions.get(base.rev)
     if(now){
       updates.push({now,text})
     }else if(!db.rows.some(r=>r.id===base.id&&r.text===text&&!r.gone)){
       const fork=structuredClone(base)
       edit({device:uid(),rows:[fork]},fork,{text},true)
       forks.push(fork)
     }
   }
   // Do not partially adopt a batch of oversized external edits.
   const next={...db,rows:[...db.rows,...forks]}
   for(const {now,text} of updates){
     const copy=structuredClone(now)
     next.rows[next.rows.indexOf(now)]=copy
     edit(next,copy,{text},true)
   }
   if(new TextEncoder().encode(JSON.stringify(next)).length>maxBytes)
     throw Error('TXT 修改会使书库超过 128 MiB，请先缩小文件或清理历史')
   db.device=next.device
   db.rows=next.rows
   for(const {path,text} of changes){
     const key=path.toLowerCase()
     if(text==null)disk.delete(key)
     else disk.get(key).row.text=text
   }
   return {updated:updates.length,branches:forks.length,missing:missing.length}
 }
 async function save(keys,db,recovery=false,migrating=false){
   // Capture plaintext and recovery state before yielding to WebCrypto.
   const next=snapshot(db),ops=[]
   for(const [key,{path,row}] of next){
     const old=disk.get(key)
     if(old?.row.text!==row.text||old.path!==path){
       ops.push({path,before:old?.row.text??null,after:row.text})
     }
   }
   for(const [key,{path,row}] of disk){
     if(!next.has(key))ops.push({path,before:row.text,after:null})
   }
   const raw=await (store?.stage||pack)(keys,{...db,txtFormat:1})
   await native.saveDrafts(raw,ops,recovery,migrating)
   await store?.committed(recovery)
   disk=next
 }
 async function open(keys,db,{recovery=false,migrating=false}={}){
   const indexed=db.txtFormat===1
   delete db.txtFormat
   disk=indexed?snapshot(db):new Map()
   const change=await refresh(db)
   if(!indexed||change||recovery)await save(keys,db,recovery,migrating)
   return change
 }
 return {open,refresh,save,pathFor}
}
