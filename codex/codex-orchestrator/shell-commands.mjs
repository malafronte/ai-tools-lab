import * as fs from 'node:fs'
import {join,resolve,delimiter} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'

const resolver=fileURLToPath(new URL('./resolve-cli.mjs',import.meta.url))
const windows=process.platform==='win32'
const marker='codex-orchestrator generated launcher'
function script(ext,target) {
  if(ext==='.ps1') return "\uFEFF# "+marker+"\r\n& node '"+target.replaceAll("'","''")+"' --run @args\r\nexit $LASTEXITCODE\r\n"
  if(ext==='.cmd') return '@rem '+marker+'\r\n@echo off\r\nsetlocal DisableDelayedExpansion\r\nnode "'+target.replaceAll('%','%%')+'" --run %*\r\nexit /b %errorlevel%\r\n'
  return "#!/bin/sh\n# "+marker+"\nexec node '"+target.replaceAll("'","'\\''")+"' --run \"$@\"\n"
}

export function shellCommands({bin=join(homedir(),'.local','bin'),remove=false,dry=false,
  target=resolver,path=process.env.PATH??''}={}) {
  if(!bin.trim() || /[\r\n]/.test(bin+target)) throw Error('Percorso del comando non valido')
  bin=resolve(bin)
  const key=p=>windows?resolve(p).toLowerCase():resolve(p)
  const dirs=path.split(delimiter).filter(Boolean)
  const extensions=windows?['.ps1','.cmd']:['']
  const changes=[]
  for(const name of ['codex-orchestrator','cxo']) {
    const files=extensions.map(ext=>({file:join(bin,name+ext),data:script(ext,target)}))
    const occupied=files.some(({file,data})=>{
      const stat=fs.lstatSync(file,{throwIfNoEntry:false})
      return stat && (!stat.isFile() || stat.size>16384 || fs.readFileSync(file,'utf8')!==data)
    })
    const conflict=!remove && [bin,...dirs].some(dir=>(windows?['','.ps1','.cmd','.exe','.bat','.com']:[''])
      .some(ext=>!(key(dir)===key(bin) && extensions.includes(ext)) && fs.existsSync(join(dir,name+ext))))
    if(conflict || occupied) {
      console.warn('Nome già occupato, nessuna modifica per',name)
      continue
    }
    for(const entry of files) if(fs.existsSync(entry.file)===remove) changes.push(entry)
  }
  const done=[]
  try {
    for(const entry of changes) {
      console.log(dry?'[SIMULAZIONE]':'[SHELL]',remove?'Rimuovi':'Crea',entry.file)
      if(dry) continue
      if(remove) fs.unlinkSync(entry.file)
      else {
        fs.mkdirSync(bin,{recursive:true})
        fs.writeFileSync(entry.file,entry.data,{flag:'wx',mode:0o755})
      }
      done.push(entry)
    }
  } catch(error) {
    for(const {file,data} of done.reverse()) {
      if(remove) fs.writeFileSync(file,data,{flag:'wx',mode:0o755})
      else fs.unlinkSync(file)
    }
    throw error
  }
  if(!remove && !dirs.some(dir=>key(dir)===key(bin)))
    console.warn('Aggiungi al PATH della shell la cartella',bin,'e riapri il terminale. Vedi STRATEGIA.md.')
}
