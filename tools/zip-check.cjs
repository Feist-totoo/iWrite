const {launchWebView2}=require('./wv2-driver.cjs')
const {unzipSync}=require('fflate')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
async function run(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'writing-zip-'))
 const app=await launchWebView2({localAppData:tmp,exe:process.argv[2]})
 const p=app.page,dir=path.join(tmp,'YinmoWriter','Backups')
 const act=id=>p.locator('[data-act='+id+']:visible').first().click()
 p.setDefaultTimeout(6000)
 try{
  await act('begin');await p.fill('#bookname','山川');await p.click('button.submit')
  await p.fill('#body','第一本\n第二段');await act('library')
  await act('newbook');await p.fill('#name','湖水');await p.click('dialog button.submit')
  await p.fill('#body','最新正文🌊');await act('library')
  await act('backupZip')
  for(let i=0;i<80&&(!fs.existsSync(dir)||!fs.readdirSync(dir).some(n=>n.endsWith('.zip')));i++)await p.waitForTimeout(100)
  const names=fs.readdirSync(dir)
  assert.equal(names.length,1)
  const file=path.join(dir,names[0]),zip=unzipSync(fs.readFileSync(file))
  assert.equal(Object.keys(zip).length,2)
  assert.ok(Object.keys(zip).every(k=>k.split('/').length===3&&k.endsWith('.txt')))
  assert.deepEqual(Object.values(zip).map(v=>Buffer.from(v).toString()).sort(),['第一本\n第二段','最新正文🌊'].sort())
  console.log('PASS',Object.keys(zip))
  execFileSync('powershell.exe',['-NoProfile','-Command',`
    $shell=New-Object -ComObject Shell.Application
    for($i=0;$i -lt 30;$i++){
      foreach($w in $shell.Windows()){
        if($w.Document.Folder.Self.Path -eq $env:CHECK_DIR -and $w.Document.SelectedItems().Item(0).Path -eq $env:CHECK_FILE){
          $w.Quit()
          exit 0
        }
      }
      Start-Sleep -Milliseconds 200
    }
    exit 1`],{windowsHide:true,env:{...process.env,CHECK_DIR:dir,CHECK_FILE:file}})
  console.log('PASS Explorer selected ZIP')
 }finally{await app.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})