const net=require('node:net')
const os=require('node:os')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const {promisify}=require('node:util')
const exec=promisify(require('node:child_process').execFile)
const port=47231, maxWire=34*1024*1024
async function network(mode){
  if(mode==='lan'){
    const {lanIP}=await import('../web/core.mjs')
    const candidates=Object.entries(os.networkInterfaces()).filter(([name])=>!/tailscale|loopback|vmware|virtualbox|vEthernet|wintun|vpn/i.test(name))
      .flatMap(([,addrs])=>addrs||[]).filter(a=>!a.internal&&lanIP(a.address)&&a.netmask)
    const local=candidates[0]
    if(!local)throw Error('no LAN')
    return {ip:local.address,allows:peer=>sameSubnet(local,peer,lanIP)}
  }
  const {ipOK}=await import('../web/core.mjs')
  const exe=path.join(process.env.ProgramFiles,'Tailscale','tailscale.exe')
  const {stdout}=await exec(exe,['status','--json'],{timeout:5000,windowsHide:true,maxBuffer:8*1024*1024})
  const state=JSON.parse(stdout)
  const ip=state.TailscaleIPs?.find(ipOK)
  if(state.BackendState!=='Running'||!ip||!Object.entries(os.networkInterfaces()).some(([name,addrs])=>/tailscale/i.test(name)&&addrs?.some(a=>a.address===ip)))throw Error('offline')
  const peers=Object.values(state.Peer||{}).flatMap(p=>p.TailscaleIPs||[]).filter(ipOK)
  return {ip,peers}
}
// A fresh challenge for each connection prevents reusing a previous encrypted request.
function serve(address,verify,exchange,salt,listenPort=port){
  const sockets=new Set()
  const server=net.createServer({allowHalfOpen:true},socket=>{
    socket.on('error',()=>socket.destroy())
    if(sockets.size>=4)return socket.destroy()
    sockets.add(socket)
    socket.on('close',()=>sockets.delete(socket))
    socket.setTimeout(35000,()=>socket.destroy())
    socket.on('end',()=>socket.destroy())
    const nonce=salt+randomBytes(32).toString('hex')
    socket.pause()
    verify(socket.remoteAddress).then(ok=>{
      if(!ok||socket.destroyed)return socket.destroy()
      socket.write(nonce+'\n')
      let size=0,chunks=[]
      socket.on('data',function receive(buf){
        size+=buf.length
        if(size>maxWire)return socket.destroy()
        chunks.push(buf)
        if(buf.indexOf(10)===-1)return
        socket.off('data',receive);socket.pause()
        const box=Buffer.concat(chunks).toString('ascii').trimEnd()
        chunks=[]
        if(!/^(?:[0-9a-f]{32}:)?[\w+/]{16}\.[A-Za-z0-9+/=]+$/.test(box))return socket.destroy()
        exchange(nonce,box).then(response=>{
          if(!response||response.length>maxWire)return socket.destroy()
          socket.end(response+'\n',()=>socket.destroy())
        }).catch(()=>socket.destroy())
      })
      socket.resume()
    }).catch(()=>socket.destroy())
  })
  server.shutdown=()=>{for(const s of sockets)s.destroy();server.close()}
  return new Promise((res,rej)=>{
    server.on('error',rej)
    server.listen({host:address,port:listenPort,exclusive:true},()=>res(server))
  })
}
function sameSubnet(local,peer,lanIP){
  if(!lanIP(peer)||peer===local.address)return false
  const ip=local.address.split('.'),other=peer.split('.')
  return local.netmask.split('.').every((mask,i)=>(ip[i]&mask)===(other[i]&mask))
}
module.exports={network,serve,sameSubnet}
