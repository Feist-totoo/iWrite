const {app,safeStorage,BrowserWindow,session,protocol,ipcMain:ipc,dialog,powerMonitor}=require('electron')
const {readFile,rename,copyFile,open,mkdir,writeFile}=require('node:fs/promises')
const path=require('node:path')
const {network,serve}=require('./server.cjs')
const root='yinmo://local/'
protocol.registerSchemesAsPrivileged([{scheme:'yinmo',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
app.setPath('userData',path.join(process.env.LOCALAPPDATA,'YinmoWriter','profile'))
const folder=path.join(process.env.LOCALAPPDATA,'YinmoWriter')
const vault=path.join(folder,'library.ym')
let win,server,allowClose=false,generation=0,closing=false
const pending=new Map()
function stop(){
  generation++
  server?.shutdown();server=null
  for(const done of pending.values())done(null)
}
function request(nonce,box){
  return new Promise(resolve=>{
    const timer=setTimeout(()=>done(null),30000)
    function done(response){clearTimeout(timer);pending.delete(nonce);resolve(response)}
    pending.set(nonce,done)
    win.webContents.send('incoming',nonce,box)
  })
}
function trusted(e){return e.senderFrame===win.webContents.mainFrame && e.senderFrame.url===root+'index.html'}
function handle(key,fn){ipc.handle(key,(e,...args)=>{if(!trusted(e))throw Error('origin');return fn(...args)})}
// Use the signed-in Windows user's encryption context, independent of sync.
handle('localKey',wrapped=>{
  if(!safeStorage.isEncryptionAvailable())throw Error('系统密钥不可用')
  if(!wrapped){
    const secret=require('node:crypto').randomBytes(32).toString('hex')
    return {secret,wrapped:safeStorage.encryptString('writing-v2:'+secret).toString('base64')}
  }
  const data=safeStorage.decryptString(Buffer.from(wrapped,'base64'))
  if(!/^writing-v2:[a-f0-9]{64}$/.test(data))throw Error('密钥无效')
  return {secret:data.slice(11),wrapped}
})
let checkingHello=false,lockEpoch=0
handle('hello',async verify=>{
  if(typeof verify!=='boolean'||checkingHello)return 4
  if(Number(require('node:os').release().split('.')[2])<22000)return -2
  if(verify&&!win.isFocused())return 6
  const epoch=lockEpoch
  checkingHello=true
  try{
    const api=require(app.isPackaged?path.join(process.resourcesPath,'hello.node'):path.join(__dirname,'../build/hello.node'))
    const result=await api.check(verify?win.getNativeWindowHandle().readBigUInt64LE():0n)
    if(epoch!==lockEpoch||win.isDestroyed()||win.isMinimized())return 6
    return result
  }catch{return -1}finally{checkingHello=false}
})
handle('load',async previous=>{
  try{return await readFile(vault+(previous?'.prev':''),'utf8')}
  catch(e){if(e.code!=='ENOENT')throw e
    if(!previous){try{return await readFile(vault+'.prev','utf8')}catch(err){if(err.code!=='ENOENT')throw err}}
    return null}
})
handle('save',async(raw,recover)=>{
  if(typeof raw!=='string'||raw.length>34*1024*1024)throw Error('size')
  await mkdir(folder,{recursive:true})
  const file=await open(vault+'.new','w')
  try{await file.writeFile(raw);await file.sync()}finally{await file.close()}
  if(!recover){
    try{await copyFile(vault,vault+'.prev.new');await rename(vault+'.prev.new',vault+'.prev')}
    catch(e){if(e.code!=='ENOENT')throw e}
  }
  await rename(vault+'.new',vault)
})
handle('export',async(name,data)=>{
  if(!/^[^\\/:*?"<>|]+\.(txt|png|zip|ym)$/.test(name))throw Error('filename')
  const out=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('documents'),name)})
  if(out.canceled)return false
  if(out.filePath.toLowerCase().startsWith(vault.toLowerCase()))throw Error('vault')
  await writeFile(out.filePath,Buffer.from(data,'base64'))
  return true
})
handle('host',async (on,mode)=>{
  if(!on){stop();return {}}
  if(!/^[a-f0-9]{32}$/.test(on))throw Error('salt')
  const current=++generation
  try{
    const {ip}=await network(mode)
    if(current!==generation)return {}
    if(server?.address()?.address===ip&&server.salt===on)return {ip}
    server?.shutdown();server=null
    const s=await serve(ip,async peer=>{
      const now=await network(mode)
      return now.ip===ip&&(now.allows?now.allows(peer):now.peers.includes(peer))
    },request,on)
    s.salt=on
    if(current!==generation){s.shutdown();return {}}
    server=s
    return {ip}
  }catch(e){if(current===generation)stop()
    return {error:e.code==='EADDRINUSE'?'同步端口已占用':mode==='lan'?'未找到可用的局域网地址':'请先连接 Tailscale'}}
})
ipc.on('return',(e,nonce,result)=>{if(trusted(e))pending.get(nonce)?.(result)})
ipc.on('win',(e,cmd)=>{
  if(!trusted(e))return
  if(cmd==='min')win.minimize()
  if(cmd==='max')win.isMaximized()?win.unmaximize():win.maximize()
  if(cmd==='close')win.close()
})
ipc.on('ready-close',(e,ok)=>{
  if(!trusted(e))return
  closing=false
  if(ok){allowClose=true;win.close()}
})
if(!app.requestSingleInstanceLock())app.quit()
else {
  app.on('second-instance',()=>{win?.restore();win?.focus()})
  app.whenReady().then(()=>{
    protocol.handle('yinmo',async req=>{
      const f=req.url.slice(root.length)
      if(!req.url.startsWith(root)||!/^[\w-]+\.(html|css|mjs|svg|png)$/.test(f))return new Response('',{status:404})
      const type={html:'text/html',css:'text/css',mjs:'text/javascript',svg:'image/svg+xml',png:'image/png'}[f.split('.').pop()]
      return new Response(await readFile(path.join(__dirname,'../web',f)),{headers:{'Content-Type':type,'Cache-Control':'no-store'}})
    })
    session.defaultSession.setPermissionRequestHandler((_,__,cb)=>cb(false))
    win=new BrowserWindow({width:1340,height:870,minWidth:820,minHeight:570,frame:false,backgroundColor:'#1c1d1f',title:'想要写作',
      icon:path.join(__dirname,'../web/mark.png'),
      webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,spellcheck:false,devTools:!app.isPackaged,preload:path.join(__dirname,'preload.cjs')}})
    win.setMenu(null)
    win.webContents.on('will-navigate',e=>e.preventDefault())
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('before-input-event',(e,i)=>{if(i.key==='F5'||(i.control && i.key.toLowerCase()==='r'))e.preventDefault()})
    win.on('close',e=>{
      if(allowClose||win.webContents.isCrashed()||!win.webContents.getURL()){stop();return}
      e.preventDefault()
      if(!closing){closing=true;win.webContents.send('closing');setTimeout(()=>closing=false,5000)}
    })
    for(const key of ['lock-screen','suspend'])powerMonitor.on(key,()=>{lockEpoch++;stop();win.webContents.send('lock')})
    for(const key of ['unlock-screen','resume'])powerMonitor.on(key,()=>win.webContents.send('resume'))
    win.loadURL(root+'index.html')
  })
  app.on('window-all-closed',()=>{stop();app.quit()})
}
