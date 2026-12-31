#!/usr/bin/env node
import {shellCommands} from './shell-commands.mjs'
import {spawnSync} from 'node:child_process'
import * as fs from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {runCodex} from './plugins/codex-orchestrator/codex-process.mjs'

const root=dirname(fileURLToPath(import.meta.url))
const name='codex-orchestrator', market='orchestrator-local'
const legacy='codex-orchestrator-marketplace'
const id=name+'@'+market
const load=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const manifest=dir=>load(join(dir,'.agents','plugins','marketplace.json'))
const normalize=dir=>resolve(dir.replace(/^\\\\\?\\/,''))
const same=(a,b)=>process.platform==='win32' ? normalize(a).toLowerCase()===normalize(b).toLowerCase() : normalize(a)===normalize(b)

export function completionMessage({version,updated=false,dryRun=false,verifyCommand='cxo status'}={}) {
  if(dryRun) {
    return [
      '[ANTEPRIMA] Installazione simulata: nessuna modifica eseguita.',
      updated
        ? '[ANTEPRIMA] Aggiornamento simulato: la configurazione esistente verrebbe conservata.'
        : '[ANTEPRIMA] Al termine dell’installazione reale verrà creata la configurazione globale con il preset openai (solo se mancante).',
    ].join('\n')
  }
  return [
    `Installato ${id} ${version}`,
    updated
      ? 'Aggiornamento completato: la configurazione esistente è stata conservata.'
      : 'Installazione completata: configurazione pronta con il preset openai.',
    'Dopo installazione o aggiornamento controlla Settings → Hooks → codex-orchestrator → UserPromptSubmit (o /hooks nella CLI) e scegli Trust se riconosci il comando node "${PLUGIN_ROOT}/hooks/user-prompt-submit.mjs".',
    `Verifica: ${verifyCommand}`,
    'Apri una nuova chat e usa $orchestrate per delegare, $setup per cambiare preset (openai, hybrid, external) e $analytics per la dashboard.',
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

const MARKETPLACE_NAME=/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/
const sleepMs=ms=>{try{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)}catch{}}
function retryFsSync(fn,label) {
  let last
  for(let attempt=0;attempt<3;attempt++) {
    try{return fn()}catch(error){
      last=error
      if(!['EPERM','EBUSY','EACCES'].includes(error?.code) || attempt===2) break
      sleepMs(150*(attempt+1))
    }
  }
  const hint=['EPERM','EBUSY','EACCES'].includes(last?.code)
    ? ' Se Codex è aperto, chiudilo e riprova.'
    : ''
  throw Error(`${label}: ${last?.message ?? last}.${hint}`)
}
function acquireInstallLock(lock) {
  const payload=JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()})+'\n'
  for(let attempt=0;attempt<2;attempt++) {
    try {
      const fd=fs.openSync(lock,'wx')
      fs.writeFileSync(fd,payload,'utf8')
      return fd
    } catch(error) {
      if(error?.code!=='EEXIST') throw error
      let stale=false
      try {
        const info=JSON.parse(fs.readFileSync(lock,'utf8'))
        if(Number.isInteger(info?.pid) && info.pid>0) {
          try {process.kill(info.pid,0)} catch(probe) {
            if(probe?.code==='ESRCH') stale=true
          }
        }
      } catch {}
      if(stale && attempt===0) {
        fs.rmSync(lock,{force:true})
        continue
      }
      throw Error(`Installazione già in corso o lock residuo: ${lock}. Se nessun installer è attivo, rimuovi il file e riprova.`)
    }
  }
  throw Error(`Impossibile acquisire il lock di installazione: ${lock}`)
}
export function localInventory(run,markets,config='') {
  const names=new Set()
  for(const m of Array.isArray(markets)?markets:[]) {
    if(typeof m?.name==='string' && MARKETPLACE_NAME.test(m.name)) names.add(m.name)
  }
  for(const reserved of [market,legacy]) {
    if(config.includes(`[marketplaces.${reserved}]`) || config.includes(`[plugins."${name}@${reserved}"]`))
      names.add(reserved)
  }
  const seen=new Set()
  const installed=[]
  for(const m of names) {
    const out=JSON.parse(run('codex',['plugin','list','--marketplace',m,'--json']))
    for(const item of out?.installed ?? []) {
      const key=item.pluginId ?? `${item.name}@${item.marketplaceName}`
      if(!seen.has(key)) {seen.add(key);installed.push(item)}
    }
  }
  return installed
}

// Salva soltanto configurazione e cache del plugin coinvolto.
export function transaction(home,markets,apply) {
  home=resolve(home)
  fs.mkdirSync(home,{recursive:true})
  const lock=join(home,'.orchestrator-install.lock')
  const fd=acquireInstallLock(lock)
  let backup,clean=true
  try {
    backup=fs.mkdtempSync(join(home,'.orchestrator-backup-'))
    const paths=['config.toml',join('orchestrator','config.json')]
    for(const key of new Set([market,legacy,...markets])) {
      if(!MARKETPLACE_NAME.test(key)) throw Error('Nome marketplace non valido')
      paths.push(join('plugins','cache',key,name))
    }
    for(const rel of paths) {
      for(let file=join(home,rel);file!==home;file=dirname(file)) {
        if(fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Collegamento non ammesso: '+file)
      }
      if(fs.existsSync(join(home,rel)))
        retryFsSync(()=>fs.cpSync(join(home,rel),join(backup,rel),{recursive:true}),`Backup fallito (${rel})`)
    }
    try {return apply()} catch(error) {
      clean=false
      try {
        for(const rel of paths.toReversed()) {
          const from=join(backup,rel),to=join(home,rel)
          if(rel.startsWith('plugins') && fs.existsSync(to)) {
            const failed=join(backup,'incomplete',rel)
            fs.mkdirSync(dirname(failed),{recursive:true})
            retryFsSync(()=>fs.renameSync(to,failed),`Spostamento cache fallito (${rel})`)
          }
          if(fs.existsSync(from))
            retryFsSync(()=>fs.cpSync(from,to,{recursive:true,force:true}),`Ripristino fallito (${rel})`)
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
    'skip-init':{type:'boolean'},'skip-tests':{type:'boolean'},'with-tests':{type:'boolean'},
    help:{type:'boolean',short:'h'}}})
  if(o.help) return console.log('node install.mjs [--dry-run|-n] [--with-tests] [--skip-tests] [--skip-init] [--skip-shell | --remove-shell] [--bin-dir DIR]')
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
  const config=join(home,'config.toml')
  const configText=fs.existsSync(config)?fs.readFileSync(config,'utf8'):''
  const markets=JSON.parse(run('codex',['plugin','marketplace','list','--json'])).marketplaces
  const installed=localInventory(run,markets,configText)
  const verifyList=['plugin','list','--marketplace',market,'--json']
  const updating=installed.some(x=>x.name===name && x.installed) ||
    fs.existsSync(join(home,'orchestrator','config.json'))
  const actions=migration(installed,markets,configText)
  if(!o['skip-init'] && !fs.existsSync(join(home,'orchestrator','config.json')))
    actions.push(['node',join(folder,'cli.mjs'),'preset','use','openai'])
  const runTests=Boolean(o['with-tests']) && !o['skip-tests']
  const tests=['node','--test',
    join(root,'config.test.mjs'),
    join(root,'routing.test.mjs'),
    join(root,'cli.test.mjs'),
    join(root,'plan-run.test.mjs'),
    join(root,'worktree.test.mjs'),
    join(root,'analytics.test.mjs'),
    join(root,'distribution.test.mjs'),
  ]
  if(o['dry-run']) {
    for(const action of [...(runTests?[tests]:[]),...actions,['codex',...verifyList]])
      console.log('[SIMULAZIONE]',JSON.stringify(action))
    shell()
    console.log(completionMessage({version:plugin.version,updated:updating,dryRun:true}))
    return
  }
  if(runTests) run('node',tests.slice(1))
  const names=installed.filter(x=>x.name===name && x.installed).map(x=>x.marketplaceName)
  transaction(home,names,()=>{
    for(const [cmd,...args] of actions) {
      console.log('[ESEGUO]',cmd,JSON.stringify(args))
      run(cmd,args)
    }
    const active=JSON.parse(run('codex',verifyList)).installed.filter(x=>x.name===name && x.installed)
    if(active.length!==1 || active[0].pluginId!==id || !active[0].enabled || active[0].version!==plugin.version)
      throw Error('Versione errata, plugin inattivo o duplicato')
    shell()
  })
  console.log(completionMessage({version:plugin.version,updated:updating}))
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {install(process.argv.slice(2))} catch(e) {console.error(e.message);process.exitCode=1}
}
