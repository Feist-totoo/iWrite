const empty=()=>({ms:0,added:0,removed:0,pasted:0})
export const localDay=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
function sample(db,day,id){
 const journal=db.journal??={}
 const daily=journal[day]??={}
 return daily[id]??=empty()
}
export function addTime(db,ms,end,id){
 if(!id)return
 const now=new Date(end-1)
 const today=Math.min(ms,end-new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime())
 if(today>0)sample(db,localDay(now),id).ms+=today
 if(ms>today)sample(db,localDay(new Date(end-ms)),id).ms+=ms-today
}
export function addCount(db,delta,at,id,type){
 if(!id||!delta)return
 const row=sample(db,localDay(new Date(at)),id)
 if(delta<0)row.removed-=delta
 else if(type==='insertFromPaste'||type==='insertFromDrop')row.pasted+=delta
 else row.added+=delta
}
export function report(journal={},book='',period='month',at=new Date()){
 const from=new Date(at.getFullYear(),at.getMonth(),at.getDate())
 if(period==='week')from.setDate(from.getDate()-(from.getDay()+6)%7)
 else from.setDate(1)
 if(period==='year')from.setMonth(0)
 const to=new Date(from)
 if(period==='week')to.setDate(to.getDate()+7)
 else if(period==='month')to.setMonth(to.getMonth()+1)
 else to.setFullYear(to.getFullYear()+1)
 const days=[],total=empty()
 for(let d=new Date(from);d<to;d.setDate(d.getDate()+1)){
   const date=localDay(d),v=empty()
   for(const [id,item] of Object.entries(journal[date]||{}))if(!book||book===id)
     for(const k of Object.keys(v))v[k]+=item[k]||0
   for(const k of Object.keys(v))total[k]+=v[k]
   days.push({...v,date,net:v.added+v.pasted-v.removed})
 }
 let streak=0,best=0,active=0
 for(const d of days){
   if(d.ms||d.added||d.pasted||d.removed){active++;best=Math.max(best,++streak)}else streak=0
 }
 return {days,active,best,total,net:total.added+total.pasted-total.removed,from,to}
}
export function journalView({db,modal,esc,duration,back}){
 let period='month',book='',at=new Date()
 modal('长期写作统计','<div class="journal"><div class="row"><select id="dateRange" aria-label="统计周期"><option value="week">按周</option><option value="month" selected>按月</option><option value="year">按年</option></select>'+
  '<select id="bookRange" aria-label="按书统计"><option value="">全部书籍</option>'+db.rows.filter(x=>x.kind==='book'&&!x.gone).map(x=>'<option value="'+x.id+'">'+esc(x.title)+'</option>').join('')+'</select></div>'+
  '<div class="row"><button id="priorRange" aria-label="上一期">‹</button><b id="rangeLabel"></b><button id="nextRange" aria-label="下一期">›</button></div>'+
  '<div id="rangeBody"></div><p>从 1.8 起按本机日期记录，手动暂停期间不统计。粘贴、删除和撤回按实际字数变化计算，导入和排版不计。深色表示当天写作更久。</p>'+
  '<button class="link" data-act="backStats">返回本轮记录</button></div>',{backStats:back})
 const $=s=>document.getElementById(s)
 const metric=(t,v)=>'<span><small>'+t+'</small><b>'+v+'</b></span>'
 function draw(){
   const {days,total,net,from,to,active,best}=report(db.journal,book,period,at)
   $('rangeLabel').textContent=period==='week'?days[0].date+' — '+days.at(-1).date.slice(5):days[0].date.slice(0,period==='year'?4:7)
   $('nextRange').disabled=to>new Date()
   $('nextRange').onclick=()=>{at=to;draw()}
   $('priorRange').onclick=()=>{at=new Date(+from-1);draw()}
   const daily=d=>d.date+'　'+duration(d.ms)+'　净增 '+d.net+' 字'
   const lifetime=Object.values(db.journal||{}).reduce((n,day)=>n+Object.entries(day).reduce((sum,[id,v])=>sum+(!book||book===id?v.ms:0),0),0)
   const values=[metric('净增字数',net),metric('有效时长',duration(total.ms)),metric('写作天数',active),metric('最长连续',best+' 天'),metric('输入增量',total.added),metric('粘贴增量',total.pasted),metric('删除',total.removed),metric('平均净增 / 时',total.ms>=60000?Math.round(net*3600000/total.ms):'—')]
   $('rangeBody').innerHTML='<div class="ledger">'+values.join('')+'</div>'+(period==='year'?'':'<div class="weeknames">'+[...'一二三四五六日'].map(x=>'<span>'+x+'</span>').join('')+'</div>')+'<div class="heat '+period+'">'+
     days.map((d,i)=>'<button title="'+daily(d)+'" aria-label="'+daily(d)+'" data-i="'+i+'" style="'+(!i?'grid-column-start:'+((from.getDay()+6)%7+1)+';':'')+(d.ms>1550000?'color:var(--paper);':'')+'--intensity:'+(d.ms||d.net?Math.min(100,22+Math.round(d.ms/45000)):0)+'%">'+(period==='year'?'':Number(d.date.slice(-2)))+'</button>').join('')+
     '</div><p id="daily"></p><small>'+(book?'本书':'全部书籍')+' · 本机累计 '+duration(lifetime)+'</small>'
   $('daily').textContent=daily(days.find(x=>x.date===localDay(new Date()))||days.at(-1))
   $('rangeBody').onclick=e=>{const d=days[e.target.dataset.i];if(d)$('daily').textContent=daily(d)}
 }
 $('dateRange').onchange=e=>{period=e.target.value;at=new Date();draw()}
 $('bookRange').onchange=e=>{book=e.target.value;draw()}
 draw()
}
