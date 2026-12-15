import test from 'node:test'
import assert from 'node:assert/strict'
import {credentials} from '../web/core.mjs'
import {matrix,pairingCode,parseCode,resetAccount,authorize} from '../web/pairing.mjs'
import decode from '../web/scan.mjs'

test('QR round trip, no secret, private addresses only',()=>{
  const ip='192.168.1.30',user='书库 / 灯塔 🌊',salt='f'.repeat(32)
  const text=pairingCode(ip,{user,salt,secret:'never-encode'})
  assert.ok(!text.includes('never-encode'))
  const qr=matrix(text),n=qr.getModuleCount(),w=(n+8)*5
  const pixels=new Uint8ClampedArray(4*w*w).fill(255)
  for(let i=0;i<w*w;i++){
    const x=Math.floor(i%w/5)-4,y=Math.floor(i/w/5)-4
    if(x>=0&&y>=0&&x<n&&y<n&&qr.isDark(y,x))pixels.fill(0,i*4,i*4+3)
  }
  assert.deepEqual(parseCode(decode(pixels,w,w).data),{ip,user,salt})
  for(const bad of ['8.8.8.8','127.0.0.1','192.168.1.30:80','192.168.1.30/'])assert.throws(()=>parseCode(text.replace(ip,bad)))
})
test('no bypass on availability, cancellation, blank or invalid password',async()=>{
  const a=await credentials('主账号','correct-123456')
  for(const code of [10,1,2,3,4,5,6,-1,-2,null,false,undefined])await assert.rejects(authorize(a,null,async()=>code))
  for(const pass of ['','incorrect-123456'])await assert.rejects(authorize(a,pass,async()=>0))
})
test('reset revokes only selected devices and preserves secondary login salt',async()=>{
  const a=await credentials('主账号','correct-123456')
  const b=await credentials('共享','second-123456',a.salt)
  const s={...a,users:[b],mode:'lan',devices:[{user:a.user},{user:b.user}]}
  await assert.rejects(resetAccount(s,s,'replace-123456',null,async()=>6))
  const r=await resetAccount(s,s,'replace-123456',null,async()=>0)
  assert.deepEqual(r.devices,[s.devices[1]])
  assert.equal(r.users[0],b)
  assert.equal(r.salt,a.salt)
  assert.notEqual(r.secret,a.secret)
  const other=await resetAccount(s,b,'replace-123456','second-123456')
  assert.equal(other.secret,a.secret)
  assert.deepEqual(other.devices,[s.devices[0]])
  assert.equal(s.devices.length,2)
})
