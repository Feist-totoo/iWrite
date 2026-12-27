import {seal,openBox,channel,credentials,b64,ipOK,lanIP,uid} from './core.mjs'
// Authorize the entire ancestry, including conflicts. A partial grant must
// never gain access via a moved parent or a forged ID in an incoming delta.
export function scoped(rows,books){
 if(!Array.isArray(books))return rows
 const roots=new Set(books),parents=new Map()
 for(const row of rows){
   if(!parents.has(row.id))parents.set(row.id,new Set())
   parents.get(row.id).add(row.parent)
 }
 const allowed=(r,n=0)=>n<3&&parents.has(r)&&[...parents.get(r)].every(p=>p===null?roots.has(r):allowed(p,n+1))
 return rows.filter(r=>allowed(r.id))
}
export function checkScope(existing,sent,books){
 if(!Array.isArray(books)||!sent.length)return
 const before=new Set(scoped(existing,books).map(x=>x.id))
 const blocked=new Set(existing.filter(x=>!before.has(x.id)).map(x=>x.id))
 const valid=new Set(scoped([...existing,...sent],books))
 if(sent.some(r=>blocked.has(r.id)||!valid.has(r)))throw Error('超出书籍授权范围')
}
export async function fingerprint(rows){
  const ids=rows.map(row=>row.rev).sort().join('')
  return b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ids)))
}
const previousHeads=new WeakMap()
export async function receive(account,nonce,box,commit,times={},local=[]) {
  const routed=/^([a-f0-9]{32}):/.exec(box)
  const candidates=routed?(account.devices||[]).filter(d=>d.id===routed[1]):[account,...account.users||[]]
  let key,incoming,identity
  for(const candidate of candidates){
    key=await channel(candidate,nonce)
    try{incoming=await openBox(key,box.slice(routed?33:0),'phone')}catch{continue}
    identity=candidate;break
  }
  if(!identity||incoming.user!==identity.user)throw Error('账号或设备未授权')
  // A user may have removed this device while WebCrypto was running.
  if(routed?!account.devices?.includes(identity):identity!==account&&!account.users?.includes(identity))throw Error('授权已撤销')
  const owner=identity.user===account.user?account:account.users?.find(x=>x.user===identity.user)
  if(!owner)throw Error('账号已撤销')
  const scope=owner.books
  if(scope&&!incoming.v2)throw Error('请升级手机使用分书同步')
  if(!Array.isArray(incoming.rows))throw Error('同步数据无效')
  checkScope(local,incoming.rows,scope)
  let binding
  if(!routed){
    if(!/^[a-f0-9]{32}$/.test(incoming.bind)||incoming.rows?.length!==0)throw Error('请升级手机端')
    const devices=(account.devices||[]).filter(d=>d.client!==incoming.bind||d.user!==identity.user)
    if(devices.length>=32)throw Error('请移除旧设备')
    binding={...(scope?{books:scope}:{}),...(incoming.v2?{v2:true}:{}),user:identity.user,salt:account.salt,id:uid(),secret:b64(crypto.getRandomValues(new Uint8Array(32)))}
    const name=typeof incoming.name==='string'?incoming.name.trim().slice(0,40):''
    account.devices=[...devices,{...binding,client:incoming.bind,name,at:Date.now()}]
  }
  const seen=routed&&(!identity.lastSeen||Date.now()-identity.lastSeen>=60000)
  if(seen)identity.lastSeen=Date.now()
  const rows=scoped(await commit(incoming.rows,account,false,scope?{}:incoming.times,!!binding||!!seen),scope)
  const hash=await fingerprint(rows)
  const equal=incoming.known===hash
  const delta=incoming.v2&&!equal
  const cached=previousHeads.get(identity)
  const have=new Set(delta&&Array.isArray(incoming.have)?incoming.have:cached&&cached.hash===incoming.known?cached.rev:[])
  if(incoming.v2&&routed)previousHeads.set(identity,{hash,rev:rows.map(r=>r.rev)})
  const response=equal?[]:rows.filter(r=>!have.has(r.rev))
  return seal(key,{rows:response,hash,times:scope?{}:times,binding,...(incoming.v2?{v2:true}:{}),...(delta?{heads:rows.map(r=>r.rev)}:{})},'desktop')
}
// The first round only requests the library. No writing is sent before the computer proves it has the same key.
function rpc(ip,make){
  return new Promise((resolve,reject)=>{
    let session,reason
    window.syncChallenge=async nonce=>{
      try{
        session=await make(nonce)
        AndroidInk.answer((session.id?session.id+':':'')+await seal(session.key,session.data,'phone'))
      }catch(e){reason=e;AndroidInk.answer('')}
    }
    window.syncFinish=async(box,error)=>{
      window.syncChallenge=window.syncFinish=null
      try{
        if(reason)throw reason
        if(error)throw Error(error)
        const response=await openBox(session.key,box,'desktop')
        resolve({...response,account:session.account})
      }catch(e){reject(e)}
    }
    if(!AndroidInk.connect(ip))reject(Error('同步正在进行'))
  })
}
export async function phoneSync(db,commit,login){
  const ip=login?.ip||db.sync?.ip
  if(!ipOK(ip)&&!lanIP(ip))throw Error('请输入局域网或 Tailscale IPv4 地址')
  let account=db.sync
  if(login||!account?.id){
    const first=await rpc(ip,async nonce=>{
      if(login?.salt&&nonce.slice(0,32)!==login.salt)throw Error('电脑账号已变化，请重新扫码')
      const a=login?await credentials(login.user,login.password,nonce.slice(0,32)):account
      return {account:a,key:await channel(a,nonce),data:{v2:true,user:a.user,rows:[],bind:db.device,name:login?.name||globalThis.AndroidInk?.modelName?.()||'Android'}}
    })
    if(!first.binding?.id)throw Error('请先升级电脑端')
    account={...first.binding,heads:first.heads,ip,name:login?.name||'Android'}
    await commit(first.rows,account,true,first.times)
  }
  const result=await rpc(ip,async nonce=>{
    const key=await channel(account,nonce)
    const source=scoped(db.rows,account.books)
    const known=await fingerprint(source)
    const agreed=account.v2&&known===account.ack
    const heads=new Set(account.v2?account.heads:[])
    const rows=agreed?[]:source.filter(r=>!heads.has(r.rev))
    return {key,id:account.id,data:{v2:true,user:account.user,known,times:account.books?{}:db.times,rows,...(!agreed?{have:source.map(r=>r.rev)}:{})}}
  })
  await commit(result.rows,account,false,result.times)
  account.ack=result.hash
  account.v2=result.v2===true
  if(result.heads)account.heads=result.heads
  else if(await fingerprint(scoped(db.rows,account.books))===result.hash)account.heads=scoped(db.rows,account.books).map(r=>r.rev)
  else delete account.heads
  account.lastAt=Date.now()
}
