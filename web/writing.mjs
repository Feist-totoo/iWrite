// Each device owns a monotonic clock. Restored backups use a fresh device ID.
export function mergeTimes(into,other={}){
  let changed=false
  for(const [id,n] of Object.entries(other||{})){
    if(/^[0-9a-f]{32}$/.test(id)&&Number.isSafeInteger(n)&&n>0&&n<1e14&&n>(into[id]||0)){
      into[id]=n
      changed=true
    }
  }
  return changed
}
export function duration(ms){
  const n=Math.floor(ms/1000)
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':')
}
export class WritingSession {
  constructor(db,clock=()=>Math.trunc(performance.now())){
    this.db=db
    db.times??={}
    this.clock=clock
    this.since=null
    this.elapsed=0
    this.tracking=false
    this.net=0
    this.idle=90000
  }
  tick(at=this.clock()){
    if(this.since===null)return 0
    const delta=Math.max(0,Math.min(this.end,at)-this.since)
    this.since=at>=this.end?null:at
    if(delta){
      this.elapsed+=delta
      const {times,device}=this.db
      times[device]=(times[device]||0)+delta
    }
    return delta
  }
  type(delta){
    const now=this.clock()
    this.tick(now)
    this.since=now
    this.end=now+this.idle
    if(this.tracking)this.net+=delta
  }
  pause(){
    const delta=this.tick()
    this.since=null
    return delta
  }
  get total(){return Object.values(this.db.times).reduce((sum,v)=>sum+v,0)}
}

// The final key is deliberately a number. Letter prefixes never overlap editing commands.
export const prefixes=['Ctrl','Alt','Alt+Shift','Ctrl+Shift','Ctrl+M','Ctrl+K','Ctrl+J']
export const digits=Array.from({length:9},(_,k)=>String(k+1))
export function freeKey(list){
  return digits.map(n=>'Ctrl+'+n).find(combo=>!list.some(r=>r.shortcut===combo))||''
}
export function validKey(combo){
  const parts=combo.split('+')
  return digits.includes(parts.pop())&&prefixes.includes(parts.join('+'))
}
export class Chord {
  constructor(){this.reset()}
  reset(){this.held=new Set();this.invalid=false}
  up(e){
    this.held.delete(e.code)
    if(!e.ctrlKey&&!e.altKey)this.reset()
  }
  down(e,active){
    if(e.isComposing||e.keyCode===229||e.metaKey||e.getModifierState?.('AltGraph')){this.reset();return null}
    if(!e.ctrlKey&&!e.altKey){this.reset();return null}
    if(e.ctrlKey&&e.altKey){this.invalid=true;return null}
    if(/^(Control|Alt|Shift)/.test(e.code))return null
    if(/^Key[A-Z]$/.test(e.code)){
      this.held.add(e.code)
      const prefix='Ctrl+'+e.code.slice(-1)
      if(e.ctrlKey&&!e.shiftKey&&prefixes.includes(prefix)&&active.some(k=>k.startsWith(prefix+'+'))){
        e.preventDefault()
      }
      return null
    }
    const match=/^(?:Digit|Numpad)([1-9])$/.exec(e.code)
    if(!match||this.invalid||this.held.size>1)return null
    const parts=[e.ctrlKey?'Ctrl':'Alt']
    if(e.shiftKey)parts.push('Shift')
    if(this.held.size)parts.push([...this.held][0].slice(-1))
    parts.push(match[1])
    const combo=parts.join('+')
    if(!validKey(combo)||!active.includes(combo))return null
    e.preventDefault()
    return e.repeat?null:combo
  }
}
