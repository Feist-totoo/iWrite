import test from 'node:test'
import assert from 'node:assert/strict'
import {matchShortcut,binding,validKey,freeKey,mergeTimes,WritingSession,progress} from '../web/writing.mjs'
test('idle limit, pause, optional net edits and monotonic merged totals',()=>{
 let now=0
 const device='a'.repeat(32), peer='b'.repeat(32),db={device}
 const s=new WritingSession(db,()=>now)
 s.type(10);now=500;s.pause();now=10000;s.tick()
 assert.equal(s.elapsed,500);assert.equal(s.net,0)
 s.start();s.type(6);s.type(-4);now=500000;s.tick()
 assert.equal(s.net,2);assert.equal(s.elapsed,90500)
 const times={[device]:20,[peer]:2000}
 assert.ok(mergeTimes(db.times,times));assert.ok(!mergeTimes(db.times,times))
 assert.equal(new WritingSession(db).total,92500)
})
test('Alt single keys, old bindings, repeats and IME',()=>{
 const list=[{shortcut:'Ctrl+M+1'},{shortcut:'Alt+K'},{shortcut:'Alt+;'}]
 assert.equal(binding(list[0]),'Alt+1')
 assert.equal(freeKey(list),'Alt+2')
 for(const k of ['Alt+F4','Alt+Tab','Ctrl+1','Alt+Shift+1','Alt+Space'])assert.ok(!validKey(k))
 const down=(code,flags={})=>matchShortcut({code,altKey:true,preventDefault(){},...flags},list)
 assert.equal(down('KeyK'),'Alt+K')
 assert.equal(down('Digit1'),'Alt+1')
 assert.equal(down('Semicolon'),'Alt+;')
 for(const flag of ['repeat','isComposing','ctrlKey','shiftKey','metaKey'])assert.equal(down('KeyK',{[flag]:true}),'')
 assert.equal(down('KeyK',{altKey:false}),'')
})

test('goals, manual pause, idle and restart preserve only measured progress',()=>{
 let t=0
 const device='c'.repeat(32),db={device,settings:{idleSeconds:30}}
 const s=new WritingSession(db,()=>t)
 s.type(500);t=3000;s.start(20,1)
 assert.equal(s.net,0)
 assert.equal(s.elapsed,3000)
 s.type(24);t+=15000;s.hold()
 assert.equal(progress(s.round),.25)
 s.type(70);t+=9000;s.tick()
 assert.equal(s.net,24)
 assert.equal(s.round.ms,15000)
 assert.equal(s.total,18000)
 const restored=new WritingSession(structuredClone(db),()=>t)
 t+=3600000;restored.tick()
 assert.ok(restored.paused)
 restored.hold();restored.type(-6)
 t+=45000;restored.tick()
 assert.equal(restored.round.ms,45000)
 assert.equal(restored.net,18)
 assert.equal(restored.since,null)
 restored.type(3);t+=15000;restored.tick()
 assert.equal(progress(restored.round),1)
 assert.equal(restored.total,63000)
 restored.finish()
 assert.equal(restored.net,0)
 assert.equal(restored.log.recent[0].net,21)
 assert.equal(restored.log.recent[0].ms,60000)
 assert.equal(restored.tracking,false)
})
test('practice goals are optional, bounded and local',()=>{
 const db={device:'f'.repeat(32)}
 const s=new WritingSession(db,()=>1)
 s.start();s.type(1)
 assert.equal(progress(s.round),null)
 assert.throws(()=>s.start(-1,0))
 assert.equal(s.net,1)
 s.start(3);s.type(-2)
 assert.equal(progress(s.round),0)
 for(let n=0;n<35;n++){s.start(n);s.finish()}
 assert.equal(s.log.recent.length,30)
 assert.equal(s.log.recent[0].words,34)
 assert.equal(s.log.recent.at(-1).words,5)
})
