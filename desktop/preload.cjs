const {ipcRenderer:ipc,contextBridge}=require('electron')
contextBridge.exposeInMainWorld('desktop',{
  hello:verify=>ipc.invoke('hello',verify),
  load:previous=>ipc.invoke('load',previous),
  save:(raw,recover)=>ipc.invoke('save',raw,recover),
  exportFile:(name,data)=>ipc.invoke('export',name,data),
  host:(on,mode)=>ipc.invoke('host',on,mode),
  localKey:wrapped=>ipc.invoke('localKey',wrapped),
  onResume:fn=>ipc.on('resume',()=>fn()),
  onSync:fn=>ipc.on('incoming',async(_,nonce,box)=>{
    let result=null
    try{result=await fn(nonce,box)}finally{ipc.send('return',nonce,result)}
  }),
  onClose:fn=>ipc.on('closing',async()=>ipc.send('ready-close',await fn())),
  onLock:fn=>ipc.on('lock',()=>fn()),
  win:cmd=>ipc.send('win',cmd)
})
