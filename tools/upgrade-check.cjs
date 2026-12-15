const {_electron}=require('playwright-core')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'yinmo-upgrade-'))
async function check(){
  for(let i=0;i<3;i++){
    const app=await _electron.launch({executablePath:path.resolve(i?'dist/Writing/想要写作.exe':'dist/Yinmo/隐墨.exe'),env:{...process.env,LOCALAPPDATA:tmp}})
    try{
      const p=await app.firstWindow()
      p.setDefaultTimeout(9000)
      if(!i){
        await p.click('[data-act=begin]')
        await p.fill('#bookname','旧书')
        await p.fill('#repeat','example-upgrade')
      }
      if(i<2){await p.fill('#pwd','example-upgrade');await p.click('button.submit')}
      await p.waitForSelector('#body')
      if(i)assert.equal(await p.inputValue('#body'),i===1?'原稿':'原稿续写')
      if(i<2){
        await p.fill('#body',i?'原稿续写':'原稿')
        await p.waitForFunction(()=>document.querySelector('#saved').textContent.includes('已加密'))
      }
    }finally{await app.close()}
  }
  console.log('PASS 1.0 -> 1.3 -> automatic restart, existing encrypted manuscript')
}
check().catch(e=>{console.error(e);process.exitCode=1})
