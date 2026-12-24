// Run the actual per-user installer only if the user has no registered installation.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {execFileSync,spawnSync} = require('node:child_process')
const assert = require('node:assert/strict')
const {unzipSync} = require('fflate')
const {launchWebView2} = require('../wv2-driver.cjs')
const {version,productName} = require('../../package.json')

const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{CB979E64-CB61-4E37-9D52-2D83E0EBB902}_is1'
const reg = field => spawnSync('reg.exe',['query',key,'/reg:64',...(field?['/v',field]:[])],{windowsHide:true})
const pkg = path.resolve(__dirname,'../../dist','iWrite-v'+version+'-Windows-x64')
const setup = pkg+'-Setup.exe'
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'iwrite-install-'))
const installed = path.join(temp,'Installed')
const profile = path.join(temp,'Profile')
const name = productName+'.exe'
const exe = path.join(installed,name)
const uninstall = path.join(installed,'unins000.exe')
const vault = path.join(profile,'YinmoWriter','library.ym')
const run = (exe,options) => execFileSync(exe,['/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-',...options],{windowsHide:true,timeout:90000})
const install = () => {
  run(setup,['/DIR='+installed,'/GROUP='+path.basename(temp),'/NOICONS','/MERGETASKS=!desktopicon'])
  assert.equal(reg('UninstallString').status,0)
  assert.ok(fs.existsSync(uninstall))
}
const draft='安装测试。第九章，末班车。'
async function start(appPath,first=false){
  const app=await launchWebView2({exe:appPath,localAppData:profile})
  try{
    const p=app.page
    p.setDefaultTimeout(11000)
    if(first){
      await p.click('[data-act=begin]')
      await p.fill('#bookname','隔离测试')
      await p.click('button.submit')
      await p.fill('#body',draft)
      await p.waitForFunction(()=>document.querySelector('#saved').textContent.includes('已保存 TXT'))
    }
    await p.waitForSelector('#body')
    assert.equal(await p.inputValue('#body'),draft)
    assert.equal(fs.readFileSync(path.join(profile,'YinmoWriter','书稿','0001 隔离测试','0001 第一卷','0001 第一章.txt'),'utf8'),draft)
    assert.equal(await p.isVisible('#catalog'),false)
    assert.equal(await p.textContent('#currentBook'),'隔离测试')
  }finally{await app.close()}
}
async function main(){
  const check=reg()
  if(check.error||check.status!==1)throw Error('Existing installation or registry unavailable. Run in a clean test account.')
  assert.ok(fs.existsSync(setup))
  const portable=unzipSync(fs.readFileSync(pkg+'.zip'))
  const expected='Writing/'+name
  assert.ok(portable[expected])
  const extracted=path.join(temp,'Portable')
  fs.mkdirSync(extracted)
  for(const [item,bytes] of Object.entries(portable)){
    assert.ok(item.startsWith('Writing/')&&item==='Writing/'+path.basename(item))
    fs.writeFileSync(path.join(extracted,path.basename(item)),bytes)
  }
  fs.mkdirSync(profile)
  try{
    install()
    assert.ok(fs.readFileSync(exe).equals(portable[expected]))
    await start(exe,true)
    console.log('PASS install, app identity with ZIP, launch and TXT save')
    install()
    await start(exe)
    console.log('PASS in-place reinstall and re-open')
  }finally{
    if(fs.existsSync(uninstall))run(uninstall,[])
  }
  for(let i=0;i<60&&fs.existsSync(uninstall);i++)await new Promise(resolve=>setTimeout(resolve,100))
  assert.ok(!fs.existsSync(exe)&&!fs.existsSync(uninstall))
  assert.equal(reg().status,1)
  assert.ok(fs.existsSync(vault))
  await start(path.join(extracted,name))
  console.log('PASS uninstall, registration removed, original draft reopened in extracted ZIP')
}
main().catch(e=>{console.error(e.message.slice(0,750));process.exitCode=1})
