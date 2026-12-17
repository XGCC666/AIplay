// Create a functional minor update, retaining the bundled fallback for replay.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
async function demo(){
fs.mkdirSync('.tmp',{recursive:true})
const staging=fs.mkdtempSync(path.resolve('.tmp','minor-'))
try {
for(const file of fs.readdirSync('runtime',{recursive:true,withFileTypes:true})){
  if(!file.isFile())continue
  const src=path.join(file.parentPath,file.name)
  const dest=path.join(staging,path.relative('runtime',src))
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.writeFileSync(dest,fs.readFileSync(src),{flag:'wx'})
}
const m=path.join(staging,'runtime-manifest.json'),js=path.join(staging,'ui','app.js')
const meta=JSON.parse(fs.readFileSync(m))
meta.runtimeVersion=meta.runtimeVersion.replace(/\d+$/,n=>String(Number(n)+1))
fs.writeFileSync(m,JSON.stringify(meta,null,2))
for(const [id,name] of [[1,'runtime'],[2,'probe']]){
  cp.execFileSync(process.execPath,['tools/release.cjs',String(id),'dist/'+name+'.hub',staging],{windowsHide:true})
}
}
finally {await fs.promises.rm(staging,{recursive:true,force:true,maxRetries:3})}
}
demo().catch(err=>{console.error(err);process.exitCode=1})
