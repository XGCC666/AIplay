import fs from 'node:fs'
import path from 'node:path'

const repositories:Record<string,string>={
  '1092790':'VedalAI/neuro-inscryption', '413150':'mlkgrnt/junimo-bridge',
  '2868840':'VedalAI/neuro-sts2', '2379780':'coder/balatrobot',
  '105600':'Pekotaker/NeuroCompanion','2835570':'VedalAI/neuro-buckshotroulette-reference',
  '367520':'VedalAI/neuro-hollow-knight','1091500':'VedalAI/neuro-cyberpunk',
  '646570':'ForgottenArbiter/CommunicationMod'
}
export function sourceFor(id:string) {
  const name=Object.hasOwn(repositories,id)?repositories[id]:''
  return name?{name,url:'https://github.com/'+name}:undefined
}

export function readSteamApps(roots:string[]) {
  const apps=new Map<string,{name:string,folder:string}>()
  for(const root of roots){
    const dir=path.join(root,'steamapps')
    let files:string[]
    try{files=fs.readdirSync(dir)}catch{continue}
    for(const file of files) {
      const id=/^appmanifest_(\d{1,10})\.acf$/i.exec(file)?.[1]
      if(!id||apps.has(id)||['228980','250820','1070560','1391110','1628350','1826330','1281930','404790'].includes(id))continue
      try{
        const full=path.join(dir,file)
        if(fs.lstatSync(full).size>2*1024*1024||!fs.lstatSync(full).isFile()) continue
        const s=fs.readFileSync(full,'utf8')
        const get=(key:string)=>new RegExp('"'+key+'"\\s+"([^"\\r\\n]+)"','i').exec(s)?.[1].trim()||''
        const name=get('name'),sub=get('installdir')
        if(get('appid')!==id || !name || !sub || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(sub) ||
           /^(steamworks |steam linux runtime|steamvr$)|dedicated server$/i.test(name) ||
           (get('StateFlags') && !(Number(get('StateFlags'))&4))) continue
        const folder=path.join(dir,'common',sub)
        if(fs.statSync(folder).isDirectory())apps.set(id,{name:name.slice(0,160),folder})
      }catch{/* A broken manifest must not suppress other libraries. */}
    }
  }
  return apps
}
