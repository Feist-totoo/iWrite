import {seal,openBox,channel,credentials,b64,ipOK,lanIP,uid} from './core.mjs'
async function fingerprint(rows){
  const ids=rows.map(row=>row.rev).sort().join('')
  return b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ids)))
}
export async function receive(account,nonce,box,commit,times={}) {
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
  let binding
  if(!routed){
    if(!/^[a-f0-9]{32}$/.test(incoming.bind)||incoming.rows?.length!==0)throw Error('请升级手机端')
    const devices=(account.devices||[]).filter(d=>d.client!==incoming.bind||d.user!==identity.user)
    if(devices.length>=32)throw Error('请移除旧设备')
    binding={user:identity.user,salt:account.salt,id:uid(),secret:b64(crypto.getRandomValues(new Uint8Array(32)))}
    const name=typeof incoming.name==='string'?incoming.name.trim().slice(0,40):''
    account.devices=[...devices,{...binding,client:incoming.bind,name,at:Date.now()}]
  }
  const seen=routed&&(!identity.lastSeen||Date.now()-identity.lastSeen>=60000)
  if(seen)identity.lastSeen=Date.now()
  const rows=await commit(incoming.rows,account,false,incoming.times,!!binding||!!seen)
  const hash=await fingerprint(rows)
  return seal(key,{rows:incoming.known===hash?[]:rows,hash,times,binding},'desktop')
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
        resolve({binding:response.binding,rows:response.rows,account:session.account,hash:response.hash,times:response.times})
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
      return {account:a,key:await channel(a,nonce),data:{user:a.user,rows:[],bind:db.device,name:login?.name||globalThis.AndroidInk?.modelName?.()||'Android'}}
    })
    if(!first.binding?.id)throw Error('请先升级电脑端')
    account={...first.binding,ip,name:login?.name||'Android'}
    await commit(first.rows,account,true,first.times)
  }
  const result=await rpc(ip,async nonce=>{
    const key=await channel(account,nonce)
    const known=await fingerprint(db.rows)
    return {key,id:account.id,data:{user:account.user,known,times:db.times,rows:known===account.ack?[]:db.rows}}
  })
  await commit(result.rows,account,false,result.times)
  account.ack=result.hash
}
