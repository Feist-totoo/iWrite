const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
async function pack(){
 const dest='dist/Writing',runtime=path.dirname(require('electron'))
 const stage=fs.mkdtempSync(path.join(os.tmpdir(),'yinmo-stage-'))
 const {createPackage}=await import('@electron/asar')
 const {default:pngToIco}=await import('png-to-ico')
 const {NtExecutable,NtExecutableResource}=await import('pe-library')
 const {Resource,Data}=await import('resedit')
 fs.mkdirSync(dest,{recursive:true})
 fs.cpSync(runtime,dest,{recursive:true,filter:p=>!['electron.exe','default_app.asar'].includes(path.basename(p))})
 const exe=NtExecutable.from(fs.readFileSync(path.join(runtime,'electron.exe')),{ignoreCert:true})
 const res=NtExecutableResource.from(exe)
 const icon=Data.IconFile.from(await pngToIco('web/mark.png'))
 for(const group of Resource.IconGroupEntry.fromEntries(res.entries)){
    Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,icon.icons.map(v=>v.data))
 }
 for(const vi of Resource.VersionInfo.fromEntries(res.entries)){
    vi.setFileVersion(1,5,0,0,1033);vi.setProductVersion(1,5,0,0,1033)
    vi.setStringValues({lang:1033,codepage:1200},{ProductName:'想要写作',FileDescription:'想要写作 · 私密写作',CompanyName:'Yinmo',InternalName:'Yinmo',OriginalFilename:'想要写作.exe',LegalCopyright:'Yinmo 2026'})
    vi.outputToResourceEntries(res.entries)
 }
 res.outputResource(exe)
 fs.writeFileSync(path.join(dest,'想要写作.exe'),Buffer.from(exe.generate()))
 for(const name of ['web','desktop'])fs.cpSync(name,path.join(stage,name),{recursive:true})
 const {name,main,productName,version}=require('../package.json')
 fs.writeFileSync(path.join(stage,'package.json'),JSON.stringify({name,productName,main,version}))
 fs.copyFileSync('build/hello.node',path.join(dest,'resources/hello.node'))
 await createPackage(stage,path.join(dest,'resources/app.asar'))
 if(fs.existsSync('README.md'))fs.copyFileSync('README.md',path.join(dest,'使用说明.md'))
 console.log('Windows x64 build complete')
}
pack().catch(e=>{console.error(e);process.exitCode=1})
