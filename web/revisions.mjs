import {uid,seal,openBox,derive,validate,pack,unpack,maxBytes} from './core.mjs'

// Keep edits to adjacent versions small. JS slices and the editor both use UTF-16.
export function compact(row){
 let base=row.text
 const history=row.history.map(({text,...data})=>{
   let a=0,b=0,n=Math.min(base.length,text.length)
   while(a<n&&base[a]===text[a])a++
   while(b<n-a&&base[base.length-b-1]===text[text.length-b-1])b++
   const patch=[a,b,text.slice(a,text.length-b)]
   base=text
   return {...data,patch}
 })
 return {...row,history}
}
export function expand(row){
 let base=row.text,left=maxBytes
 return {...row,history:row.history.map(({patch,...data})=>{
   const [a,b,chunk]=patch
   if(![a,b].every(i=>Number.isSafeInteger(i)&&i>=0)||a+b>base.length||typeof chunk!=='string'||(left-=a+b+chunk.length)<0)throw Error('历史版本损坏')
   base=base.slice(0,a)+chunk+base.slice(base.length-b)
   return {...data,text:base}
 })}
}

export function nativePages(desktop,android){
 if(desktop?.pages)return desktop.pages
 if(android?.pages)return async(op,items)=>{
   const response=android.pages(op,JSON.stringify(items))
   if(!response)throw Error('无法读写版本库，请检查存储空间')
   return JSON.parse(response)
 }
}

// An immutable page per revision, a small encrypted manifest per autosave.
// A failed save leaves the previous manifest intact. Prune only after its
// replacement was acknowledged, retaining both generations and daily points.
export function revisionStore(io,clock=()=>Date.now(),warn=()=>{}){
 let lastBackup='',warning=false
 async function daily(k,vault,day){
   if(!k.wrapped||lastBackup===day||!vault.rows.some(r=>r.kind==='chapter'&&r.text)&&!vault.privateBooks?.length)return
   try{
     if(!(await io('list',[])).includes(day)){
       const raw=await pack(k,{...vault,sync:null})
       await io('daily',[day,raw])
     }
     lastBackup=day;warning=false
   }catch{
     if(!warning)warn('自动备份未完成，请检查空间并手动备份 YM')
     warning=true
   }
 }
 let index=new Map(),days=[],prior=[],pending,updates=0,scope
 const all=(ids,points)=>[...new Set([...ids,...points.flatMap(p=>p.ids)])]
 async function loadRows(k,ids){
   const list=[]
   for(let i=0;i<ids.length;i+=64){
     const batch=ids.slice(i,i+64)
     const pages=new Map(await io('get',batch))
     list.push(...await Promise.all(batch.map(async id=>{
       if(!pages.has(id))throw Error('缺少书稿版本，请从备份恢复')
       return expand(await openBox(k.key,pages.get(id),'iwrite/row/'+id))
     })))
   }
   validate(list)
   return list
 }
 async function open(password,raw){
   const obj=JSON.parse(raw)
   if(obj.version!==2)return unpack(password,raw)
   if(!io)throw Error('此环境不支持本地版本库')
   const k=await derive(password,obj.salt)
   const {vault,ids,points}=await openBox(k.key,obj.box,'iwrite/index/2')
   vault.rows=await loadRows(k,ids)
   index=new Map(vault.rows.map((r,i)=>[r.rev,ids[i]]))
   days=points;prior=all(ids,days);scope=k.salt
   return {keys:k,vault}
 }
 async function stage(k,vault){
   if(!io)return pack(k,vault)
   const {rows,...rest}=vault
   const meta=structuredClone(rest),next=new Map(),fresh=[]
   const ids=rows.map(row=>{
     let id=scope===k.salt&&index.get(row.rev)
     if(!id){
       id=uid()
       fresh.push([id,compact(row)])
     }
     next.set(row.rev,id)
     return id
   })
   const now=clock(),day=new Date(now).toLocaleDateString('sv-SE')
   const points=(scope===k.salt?days:[]).slice()
   if(ids.length&&points[0]?.day!==day&&rows.some(r=>r.text))points.unshift({day,at:now,ids})
   points.splice(7)
   for(let i=0;i<fresh.length;i+=48){
     const batch=await Promise.all(fresh.slice(i,i+48).map(async ([id,row])=>[id,await seal(k.key,row,'iwrite/row/'+id)]))
     await io('put',batch)
   }
   const box=await seal(k.key,{vault:meta,ids,points},'iwrite/index/2')
   pending={points,next,refs:all(ids,points),salt:k.salt,count:fresh.length,k,vault,day:day.replaceAll('-','')}
   return JSON.stringify({version:2,salt:k.salt,wrapped:k.wrapped,box})
 }
 async function committed(recover=false){
   if(!pending)return
   index=pending.next;days=pending.points;scope=pending.salt
   const keep=all(prior,[{ids:pending.refs}])
   prior=pending.refs;updates+=pending.count
   const {k,vault,day}=pending;pending=null
   await daily(k,vault,day)
   if(updates>=64&&!recover){
     updates=0
     // A busy DB may delay reclamation. It cannot invalidate a committed save.
     try{await io('sweep',keep)}catch{}
   }
 }
 return {stage,committed,open,points:()=>days,loadRows,list:()=>io?io('list',[]):[],restore:day=>io('restore',[day])}
}
