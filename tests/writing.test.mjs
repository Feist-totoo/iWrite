import test from 'node:test'
import assert from 'node:assert/strict'
import {Chord,validKey,freeKey,mergeTimes,WritingSession} from '../web/writing.mjs'
test('idle limit, pause, optional net edits and monotonic merged totals',()=>{
 let now=0
 const device='a'.repeat(32), peer='b'.repeat(32),db={device}
 const s=new WritingSession(db,()=>now)
 s.type(10);now=500;s.pause();now=10000;s.tick()
 assert.equal(s.elapsed,500);assert.equal(s.net,0)
 s.tracking=true;s.type(6);s.type(-4);now=500000;s.tick()
 assert.equal(s.net,2);assert.equal(s.elapsed,90500)
 const times={[device]:20,[peer]:2000}
 assert.ok(mergeTimes(db.times,times));assert.ok(!mergeTimes(db.times,times))
 assert.equal(new WritingSession(db).total,92500)
})
test('shortcut whitelist, multiple held keys, repeats and IME',()=>{
 for(const k of [...'CVXZYSAFWQ'].map(x=>'Ctrl+'+x).concat(['Alt+F4','Ctrl+Shift+M+2','Alt+0','Ctrl+C+1']))assert.ok(!validKey(k))
 assert.equal(freeKey([{shortcut:'Ctrl+1'}]),'Ctrl+2')
 const chord=new Chord()
 const down=(code,flags={})=>chord.down({code,ctrlKey:true,preventDefault(){},...flags},['Ctrl+M+2','Ctrl+2'])
 assert.equal(down('KeyM'),null);assert.equal(down('Digit2'),'Ctrl+M+2')
 assert.equal(down('Digit2',{repeat:true}),null)
 assert.equal(down('Digit2',{isComposing:true}),null)
 assert.equal(down('Digit2'),'Ctrl+2')
})
