import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {serve} from '../desktop/server.cjs'
import {lanIP} from '../web/core.mjs'
import {sameSubnet} from '../desktop/server.cjs'
import {mergeTimes} from '../web/writing.mjs'
import {receive,phoneSync} from '../web/sync.mjs'
import {addBook,blank,channel,credentials,derive,edit,insert,ipOK,merge,openBox,pack,seal,uid,unpack} from '../web/core.mjs'

test('encrypted vault, tamper and wrong passphrase',async()=>{
 const v=blank();addBook(v,'风吹过的山丘')
 const k=await derive('vault-demo-0123456'),raw=await pack(k,v)
 assert.ok(!raw.includes(v.rows[0].title))
 assert.deepEqual((await unpack('vault-demo-0123456',raw)).vault,v)
 await assert.rejects(unpack('different-demo',raw))
 const copy=JSON.parse(raw)
 copy.box=copy.box.slice(0,24)+(copy.box[24]==='A'?'B':'A')+copy.box.slice(25)
 await assert.rejects(unpack('vault-demo-0123456',JSON.stringify(copy)))
})
test('LAN allows only canonical private IPv4 on the listening subnet',()=>{
 for(const ip of ['localhost','127.0.0.1','192.168.01.1','::1','8.8.8.8','172.32.0.1','10.0.0.256','169.254.0.1'])assert.ok(!lanIP(ip))
 for(const ip of ['172.31.4.11','10.0.0.2','192.168.20.11'])assert.ok(lanIP(ip))
 const local={address:'192.168.10.9',netmask:'255.255.255.0'}
 assert.ok(sameSubnet(local,'192.168.10.4',lanIP))
 assert.ok(!sameSubnet(local,'192.168.11.4',lanIP))
})
test('Tailscale address validation',()=>{
 for(const s of ['127.0.0.1','192.168.1.1','100.63.255.255','100.128.0.0','100.100.100.100','100.70.0.999','100.70.1.1:80','100.70.0.01','host.name'])assert.equal(ipOK(s),false)
 for(const s of ['100.64.0.1','100.123.45.67','100.127.255.254'])assert.ok(ipOK(s))
})
test('offline edit vs delete, concurrent revisions survive repeated sync and resolution',()=>{
 const a=blank();addBook(a,'纪事')
 const b=structuredClone(a);b.device=uid()
 edit(a,a.rows[2],{gone:true})
 edit(b,b.rows[2],{text:'这段不能丢'})
 const x=merge(a.rows,b.rows)
 assert.equal(x.length,4)
 assert.deepEqual(x,merge(b.rows,a.rows))
 assert.deepEqual(x,merge(x,x))
 const chosen=x.find(r=>r.text)
 const db={...b,rows:x}
 edit(db,chosen,{gone:false},false,true)
 assert.equal(merge(db.rows,a.rows).length,3)
 assert.equal(merge(db.rows,b.rows).find(r=>r.id===b.current).text,'这段不能丢')
})
test('real TCP listener, account login, encrypted first download and bidirectional sync',async t=>{
 const a=blank(),b=blank()
 a.times={[a.device]:800};b.times={[b.device]:400}
 const user='临时账号',password='test-only-abcdefghijk',ip='100.69.23.45'
 const v=addBook(a,'本机测试书')
 a.rows[2].text='开头'.repeat(160000)
 insert(a,'chapter','测试后记',v.id,'末尾')
 addBook(b,'手机稿')
 a.sync=await credentials(user,password)
 const transport=[]
 const server=await serve('127.0.0.1',async host=>host==='127.0.0.1',async(nonce,body)=>{
    transport.push(body)
    return receive(a.sync,nonce,body,async (incoming,account,login,times)=>{mergeTimes(a.times,times);return a.rows=merge(a.rows,incoming)},a.times)
 },a.sync.salt,0)
 t.after(()=>{server.shutdown();delete globalThis.window;delete globalThis.AndroidInk})
 let socket
 globalThis.window={}
 globalThis.AndroidInk={
    connect(address){
      assert.ok([ip,'192.168.1.2'].includes(address))
      socket=net.connect(server.address().port,'127.0.0.1')
      const stream=createInterface({input:socket,crlfDelay:Infinity})
      let received=false
      const finish=window.syncFinish
      stream.once('line',nonce=>{
        stream.once('line',box=>{received=true;transport.push(box);finish(box,'')})
        window.syncChallenge(nonce)
      })
      stream.on('close',()=>{if(!received)finish('','认证失败')})
      return true
    },
    answer(box){socket.write(box+'\n')}
 }
 const commit=async(rows,account,login,times)=>{mergeTimes(b.times,times);b.sync=account;b.rows=merge(b.rows,rows)}
 await assert.rejects(phoneSync(b,commit,{ip,user,password:'different-incorrect'}))
 await assert.rejects(phoneSync(b,commit,{ip,user:'另一个账号',password}))
 assert.equal(b.rows.length,3)
 await phoneSync(b,commit,{ip,user,password})
 assert.deepEqual(a.rows,b.rows)
 assert.equal(a.rows.length,7)
 assert.deepEqual(a.times,b.times);assert.equal(a.times[b.device],400)
 await phoneSync(b,commit)
 assert.ok(transport.at(-1).length<512 && transport.at(-2).length<512,'unchanged sync should not transfer manuscripts')
 edit(a,a.rows.find(r=>r.title==='测试后记'),{text:'只改后记'})
 await phoneSync(b,commit)
 assert.deepEqual(a.rows,b.rows)
 assert.ok(transport.at(-1).length<5000&&transport.at(-2).length<5000,'editing the afterword must not resend the long chapter')
 edit(a,a.rows.find(r=>r.id===a.current),{text:'电脑修改'})
 edit(b,b.rows.find(r=>r.id===a.current),{text:'手机修改'})
 await phoneSync(b,commit)
 assert.deepEqual(a.rows,b.rows);assert.equal(a.rows.length,8)
 const texts=a.rows.filter(x=>x.id===a.current).map(x=>x.text).sort()
 assert.deepEqual(texts,['手机修改','电脑修改'].sort())
 assert.ok(transport.every(m=>!m.includes(user)&&!m.includes(password)&&!m.includes('手机修改')))
 const other=b.rows.find(r=>r.text==='电脑修改')
 edit(b,other,{text:'继续写作'})
 await phoneSync(b,commit)
 insert(a,'person','江南',v.parent).shortcut='Ctrl+M+2'
 insert(b,'material','码头',v.parent,'石阶')
 await phoneSync(b,commit)
 assert.deepEqual(a.rows,b.rows)
 assert.ok(b.rows.some(r=>r.shortcut==='Ctrl+M+2'))
 assert.equal(a.rows.filter(r=>r.id===a.current).length,2,'typing must not resolve a conflict')
 assert.equal(a.sync.devices.length,1)
 assert.notEqual(b.sync.secret,a.sync.secret)
 const old=b.sync
 a.sync.users=[await credentials('同一书库',password,a.sync.salt)]
 await phoneSync(b,commit,{ip:'192.168.1.2',user:'同一书库',password})
 assert.equal(a.sync.devices.length,2)
 a.sync.devices=a.sync.devices.filter(d=>d.id!==old.id)
 await assert.rejects(phoneSync({...b,sync:old},commit))
 await phoneSync(b,commit)
 assert.equal(a.sync.devices.length,1)
})
test('a saved request cannot be opened under another session or direction',async()=>{
 const acc=await credentials('测试','test-only-1234567')
 const key=await channel(acc,acc.salt+uid()+uid())
 const request=await seal(key,{user:acc.user,rows:[]},'phone')
 await assert.rejects(openBox(key,request,'desktop'))
 await assert.rejects(receive(acc,acc.salt+uid()+uid(),request,()=>[]))
})
