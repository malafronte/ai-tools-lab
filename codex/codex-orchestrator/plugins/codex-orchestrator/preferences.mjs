import {randomUUID} from 'node:crypto'
import {categories,check} from './engine.mjs'

const dimensions = ['overall','style','accuracy','layout','clarity','creativity','compliance','other']
function validate(entry) {
  check(categories.includes(entry.category) && dimensions.includes(entry.dimension),
    'Categoria o dimensione non valida. Dimensioni: '+dimensions.join(', '))
  check(entry.rating===null || Number.isInteger(entry.rating) && entry.rating>=1 && entry.rating<=5,
    'Voto da 1 a 5 oppure -')
  check(typeof entry.summary==='string' && entry.summary.length<=300 &&
    !/[\x00-\x1f]/.test(entry.summary) && (entry.summary.trim() || entry.rating!==null),
    'Usare una sintesi di massimo 300 caratteri o un voto')
  check(['direct','implicit'].includes(entry.source) && Number.isFinite(entry.at),'Feedback non valido')
  return entry
}
function values(score,text) {
  return {rating:score==='-' ? null : Number(score),summary:text==='-' ? '' : text?.trim()}
}
export function update(entries,args,c,lookup) {
  const [action,...rest]=args
  if (['edit','delete','archive','restore'].includes(action)) {
    const [id,score,text]=rest
    const index=entries.findIndex(e=>e.id===id)
    check(index>=0,'Preferenza non trovata')
    if(action==='archive' || action==='restore') {
      entries[index].archived=action==='archive'
      return entries[index]
    }
    if(action==='delete') {
      entries.splice(index,1)
      return {deleted:id}
    }
    const edited=validate({...entries[index],...values(score,text),source:'direct',at:Date.now()})
    entries[index]=edited
    return edited
  }
  check(action==='direct' || action==='implicit','Specificare direct o implicit')
  check(action==='direct' || c.feedback.implicit,'Apprendimento implicito disattivato')
  const [category,dimension,score,text,run]=rest
  check(rest.length===4 || rest.length===5,'Indicare categoria, dimensione, voto, sintesi ed eventuale ciclo')
  const entry=validate({id:randomUUID(),category,dimension,source:action,...values(score,text),at:Date.now()})
  if(run && run!=='-') {
    const s=lookup(run)
    check(s.run===run && s.action==='verified' && (s.category ?? 'general')===category,
      'Il feedback richiede un ciclo verificato della stessa categoria')
    const {model,effort}=s.routes[s.attempt-1]
    Object.assign(entry,{run,role:s.role,model,effort})
  }
  // Una sola valutazione per dimensione e prodotto. Una sintesi non sostituisce un voto diretto.
  const i=entries.findIndex(e=>e.category===category && e.dimension===dimension &&
    (entry.run ? e.run===entry.run : !e.run && e.summary===entry.summary))
  if(i>=0) {
    const prev=entries[i]
    if (prev.archived || (prev.source==='direct' && action==='implicit') ||
        (prev.source===action && prev.rating===entry.rating && prev.summary===entry.summary))
      return {unchanged:prev.id}
    entry.id=prev.id
    entries[i]=entry
  } else entries.push(entry)
  return entry
}

export function weigh(entries,c,now=Date.now()) {
  return entries.map(e=>{
    validate(e)
    const days=Math.max(0,now-e.at)/86400000
    const strength=e.archived ? 0 : e.source==='direct' ? 1 : c.feedback.implicit ? 0.4 : 0
    return {...e,weight:strength*2**(-days/c.feedback.halfLifeDays)}
  }).sort((a,b)=>b.weight-a.weight || b.at-a.at)
}

export function ratings(entries) {
  const votes=new Map()
  for (const e of entries) {
    if (!e.run || !e.weight || e.rating===null || e.dimension!=='overall') continue
    const key=JSON.stringify([e.category,e.role,e.model,e.effort])
    if (!votes.has(key)) votes.set(key,new Map())
    const prev=votes.get(key).get(e.run)
    if (!prev || prev.weight<e.weight) votes.get(key).set(e.run,e)
  }
  return [...votes.values()].map(group=>{
    const list=[...group.values()]
    const {category,role,model,effort}=list[0]
    const weight=list.reduce((n,e)=>n+e.weight,0)
    return {category,role,model,effort,weight,samples:list.length,
      // Con un solo voto si riporta il valore esatto, senza errori di arrotondamento.
      rating:list.length===1 ? list[0].rating : list.reduce((n,e)=>n+e.weight*e.rating,0)/weight}
  })
}
