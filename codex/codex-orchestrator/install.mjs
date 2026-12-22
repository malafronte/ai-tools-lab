#!/usr/bin/env node
import {shellCommands} from './shell-commands.mjs'
import {spawnSync} from 'node:child_process'
import * as fs from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {runCodex} from './codex-process.mjs'

const root=dirname(fileURLToPath(import.meta.url))
const name='codex-orchestrator', market='orchestrator-local'
const legacy='codex-orchestrator-marketplace'
const id=name+'@'+market
const load=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const manifest=dir=>load(join(dir,'.agents','plugins','marketplace.json'))
const normalize=dir=>resolve(dir.replace(/^\\\\\?\\/,''))
const same=(a,b)=>process.platform==='win32' ? normalize(a).toLowerCase()===normalize(b).toLowerCase() : normalize(a)===normalize(b)

export function completionMessage({version,updated=false,dryRun=false,verifyCommand='codex-orchestrator status'}={}) {
  if(dryRun) {
    return [
      '[ANTEPRIMA] Installazione simulata: nessuna modifica eseguita.',
      updated
        ? '[ANTEPRIMA] Aggiornamento simulato: il setup esistente verrebbe conservato.'
        : '[ANTEPRIMA] Dopo un’installazione reale verranno mostrati il comando di verifica e l’invito a $orchestrator-setup.',
    ].join('\n')
  }
  return [
    `Installato ${id} ${version}`,
    updated
      ? 'Aggiornamento completato: il setup esistente è stato conservato.'
      : 'Installazione completata: nessun setup, hook o automazione è stata attivata.',
    `Verifica: ${verifyCommand}`,
    'Avvia $orchestrator-setup per configurare il plugin o rivedere le tue scelte.',
  ].join('\n')
}

function execute(cmd,args) {
  const result=cmd==='node' ? spawnSync(process.execPath,args,{encoding:'utf8'}) : runCodex(args)
  if(result.error) throw result.error
  if(result.status!==0) throw Error([cmd,...args].join(' ')+'\n'+result.stderr+'\n'+result.stdout)
  return result.stdout
}

export function migration(installed,markets,config='') {
  if(!Array.isArray(installed) || !Array.isArray(markets)) throw Error('Inventario Codex non valido')
  const actions=[]
  const removed=new Set()
  const removePlugin=key=>{
    if(!removed.has(key)) actions.push(['codex','plugin','remove',key])
    removed.add(key)
  }
  for(const item of installed) {
    if(item.name===name && item.installed && item.marketplaceName!==market) removePlugin(item.pluginId)
  }
  if(config.includes('[plugins."'+name+'@'+legacy+'"]')) removePlugin(name+'@'+legacy)
  for(const m of markets) {
    if(m.name===market && same(m.root,root)) continue
    let offered
    try {offered=manifest(normalize(m.root)).plugins} catch {}
    const reserved=m.name===market || m.name===legacy
    if(offered?.length!==1 || offered[0].name!==name) {
      if(reserved && (offered || installed.some(x=>x.marketplaceName===m.name && x.name!==name)))
        throw Error('Marketplace condiviso o diverso, migrazione interrotta: '+m.name)
      if(!reserved) continue
    }
    if(m.name===market && installed.some(x=>x.pluginId===id && x.installed)) removePlugin(id)
    actions.push(['codex','plugin','marketplace','remove',m.name])
  }
  if(!markets.some(m=>m.name===legacy) && config.includes('[marketplaces.'+legacy+']'))
    actions.push(['codex','plugin','marketplace','remove',legacy])
  actions.push(['codex','plugin','marketplace','add',root,'--json'],['codex','plugin','add',id,'--json'])
  return actions
}

// Salva soltanto configurazione e cache del plugin coinvolto.
export function transaction(home,markets,apply) {
  home=resolve(home)
  fs.mkdirSync(home,{recursive:true})
  const lock=join(home,'.orchestrator-install.lock')
  const fd=fs.openSync(lock,'wx')
  let backup,clean=true
  try {
    backup=fs.mkdtempSync(join(home,'.orchestrator-backup-'))
    const paths=['config.toml',join('orchestrator','config.json')]
    for(const key of new Set([market,legacy,...markets])) {
      if(!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(key)) throw Error('Nome marketplace non valido')
      paths.push(join('plugins','cache',key,name))
    }
    for(const rel of paths) {
      for(let file=join(home,rel);file!==home;file=dirname(file)) {
        if(fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Collegamento non ammesso: '+file)
      }
      if(fs.existsSync(join(home,rel))) fs.cpSync(join(home,rel),join(backup,rel),{recursive:true})
    }
    try {return apply()} catch(error) {
      clean=false
      try {
        for(const rel of paths.toReversed()) {
          const from=join(backup,rel),to=join(home,rel)
          if(rel.startsWith('plugins') && fs.existsSync(to)) {
            const failed=join(backup,'incomplete',rel)
            fs.mkdirSync(dirname(failed),{recursive:true})
            fs.renameSync(to,failed)
          }
          if(fs.existsSync(from)) fs.cpSync(from,to,{recursive:true,force:true})
          else if(rel==='config.toml' || rel===join('orchestrator','config.json')) fs.rmSync(to,{force:true})
        }
        clean=true
      } catch(restore) {
        throw Error(error.message+'\nRipristino incompleto: '+restore.message+'. Backup: '+backup)
      }
      throw Error(error.message+'\nConfigurazione e cache precedente ripristinate.')
    }
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(lock)
    if(backup && clean) fs.rmSync(backup,{recursive:true,force:true})
  }
}

export function install(argv,run=execute,home=resolve(process.env.CODEX_HOME || join(homedir(),'.codex'))) {
  const {values:o}=parseArgs({args:argv,options:{'dry-run':{type:'boolean',short:'n'},
    'skip-shell':{type:'boolean'},'remove-shell':{type:'boolean'},'bin-dir':{type:'string'},
    'skip-init':{type:'boolean'},'skip-tests':{type:'boolean'},help:{type:'boolean',short:'h'}}})
  if(o.help) return console.log('node install.mjs [--dry-run|-n] [--skip-tests] [--skip-init] [--skip-shell | --remove-shell] [--bin-dir DIR]')
  if(o['skip-shell'] && o['remove-shell']) throw Error('Opzioni shell incompatibili')
  const shell=()=>!o['skip-shell'] && shellCommands({bin:o['bin-dir'],remove:o['remove-shell'],dry:o['dry-run']})
  if(o['remove-shell']) return shell()
  const [major,minor]=process.versions.node.split('.').map(Number)
  if(major<22 || major===22 && minor<12) throw Error('Serve Node.js 22.12+')
  const folder=join(root,'plugins',name)
  const plugin=load(join(folder,'.codex-plugin','plugin.json'))
  if(manifest(root).name!==market || manifest(root).plugins[0]?.name!==name || plugin.name!==name ||
    plugin.version!==load(join(folder,'plugin.json')).version) throw Error('Manifest incoerenti')
  console.log(run('codex',['--version']).trim())
  const list=['plugin','list','--json']
  const inventory=()=>JSON.parse(run('codex',list)).installed
  const installed=inventory()
  const markets=JSON.parse(run('codex',['plugin','marketplace','list','--json'])).marketplaces
  const config=join(home,'config.toml')
  const updating=installed.some(x=>x.name===name && x.installed) ||
    fs.existsSync(join(home,'orchestrator','config.json'))
  const actions=migration(installed,markets,fs.existsSync(config)?fs.readFileSync(config,'utf8'):'')
  if(!o['skip-init']) actions.push(['node',join(folder,'cli.mjs'),'init','global'])
  const tests=['node','--test',join(root,'orchestrator.test.mjs')]
  if(o['dry-run']) {
    for(const action of [...(o['skip-tests']?[]:[tests]),...actions,['codex',...list]])
      console.log('[SIMULAZIONE]',JSON.stringify(action))
    shell()
    console.log(completionMessage({version:plugin.version,updated:updating,dryRun:true}))
    return
  }
  if(!o['skip-tests']) run('node',tests.slice(1))
  const names=installed.filter(x=>x.name===name && x.installed).map(x=>x.marketplaceName)
  transaction(home,names,()=>{
    for(const [cmd,...args] of actions) {
      console.log('[ESEGUO]',cmd,JSON.stringify(args))
      run(cmd,args)
    }
    const active=inventory().filter(x=>x.name===name && x.installed)
    if(active.length!==1 || active[0].pluginId!==id || !active[0].enabled || active[0].version!==plugin.version)
      throw Error('Versione errata, plugin inattivo o duplicato')
    shell()
  })
  console.log(completionMessage({version:plugin.version,updated:updating}))
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {install(process.argv.slice(2))} catch(e) {console.error(e.message);process.exitCode=1}
}
