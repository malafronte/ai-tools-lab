import { writeFile, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { recentCache, report } from "./cache-ledger.mjs";

export async function renderReport() {
  const temp = report + "." + randomUUID();
  const data = JSON.stringify(recentCache()).replaceAll("<", "\\u003c");
  const html = `<!doctype html><html lang="it"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Codex Router · Cache</title>
<style>
*{box-sizing:border-box}body{font:15px/1.5 system-ui;color:#162e39;background:#f3f6f7;margin:auto;padding:4vw;max-width:1550px}
header,section,nav{display:flex;align-items:center;gap:14px;flex-wrap:wrap}header,nav{justify-content:space-between}
b,small{color:#20655f}b{letter-spacing:.13em;font-size:12px}h1{font-size:clamp(26px,4vw,40px);letter-spacing:-.04em;margin:4px 0}
p,small,th{font-size:13px;color:#516875}article,main,select,input,button{background:white;border:1px solid #d6e1e4;border-radius:12px}
article{flex:1;min-width:190px;padding:18px}strong{font-size:25px;display:block;margin:6px 0;letter-spacing:-.03em}
section{margin:22px 0}main{overflow:auto;max-height:62vh}table{width:100%;border-spacing:0;font-size:14px;font-variant-numeric:tabular-nums}
td,th{padding:12px 14px;text-align:right;white-space:nowrap;border-bottom:1px solid #e8eff0}th{position:sticky;top:0;background:#e6eeef;z-index:1}
:is(td,th):nth-child(-n+3){text-align:left}td small{display:block}tr:hover{background:#f4faf9}nav{margin:14px 0}
input,select,button{padding:10px 14px;font:inherit;max-width:100%}button{background:#095d57;color:white;cursor:pointer}
em{display:block;background:#dfe9e9;height:4px;min-width:72px;margin-top:5px;border-radius:4px}i{display:block;background:#078776;height:4px;border-radius:4px}
</style><header><div><b>CODEX ROUTER / CONSUMI</b><h1>Cache delle richieste</h1></div>
<button onclick="location.reload()">Aggiorna</button></header>
<small>Ultime 500 richieste · Dati locali · Aggiornati il ${new Date().toLocaleString("it-IT")}</small>
<section id="summary"></section><nav><select id="route"><option value="">Tutti i servizi</option></select>
<input type="search" id="query" placeholder="Modello o provider" aria-label="Modello o provider"><small id="total"></small></nav>
<main><table><thead><tr><th>Ora locale</th><th>Modello</th><th>Provider effettivo</th><th>Input</th><th>Riutilizzati</th><th>Cache hit</th><th>Costo USD</th><th>Risparmio USD</th><th>HTTP</th></tr></thead><tbody id="rows"></tbody></table></main>
<p>Il trattino indica un dato non comunicato o ancora in arrivo. I totali includono solo valori disponibili. La percentuale complessiva pesa ogni richiesta per i token di input. Lo sconto netto può essere negativo quando scrivere la cache ha un costo. Il codice 0 indica una richiesta interrotta.</p>
<script>
const data=${data};
const el=id=>document.getElementById(id), num=(x,d=0)=>x==null?"—":x.toLocaleString("it-IT",{maximumFractionDigits:d});
const usd=x=>x==null?"—":"$"+num(x,10),pct=x=>x==null?"—":num(x,2)+"%";
for(const p of [...new Set(data.map(x=>x.provider).filter(Boolean))].sort())el("route").add(new Option(p,p));
function show(){
 const a=data.filter(x=>(!el("route").value||el("route").value===x.provider)&&[x.model,x.endpoint,x.provider].join(" ").toLowerCase().includes(el("query").value.toLowerCase()));
 el("total").textContent=a.length+" richieste";el("summary").replaceChildren();el("rows").replaceChildren();
 const measured=a.filter(x=>x.hitPercent!=null),sum=(list,key)=>list.length?list.reduce((v,r)=>v+r[key],0):null;
 const hits=sum(measured,"cachedInputTokens"),input=sum(measured,"inputTokens");
 function add(parent,tag,text){const e=document.createElement(tag);e.textContent=text??"—";parent.append(e);return e}
 function card(name,val,n){const c=add(el("summary"),"article","");add(c,"small",name);add(c,"strong",val);add(c,"small",n+" di "+a.length+" richieste misurate")}
 card("Token riutilizzati",num(hits),measured.length);card("Cache hit",pct(input?100*hits/input:null),measured.length);
 for(const [k,l] of [["costUsd","Costo dichiarato"],["savingsUsd","Risparmio netto"]]){const list=a.filter(x=>x[k]!=null);card(l,usd(sum(list,k)),list.length)}
 for(const x of a){
 const tr=add(el("rows"),"tr",""),cell=v=>add(tr,"td",v),d=new Date(x.at);
 add(cell(d.toLocaleTimeString("it-IT")),"small",d.toLocaleDateString("it-IT"));
 add(cell(x.model),"small",x.provider);add(cell(x.endpoint),"small",x.source);
 cell(num(x.inputTokens));cell(num(x.cachedInputTokens));const rate=cell(pct(x.hitPercent));
 if(x.hitPercent!=null)add(add(rate,"em",""),"i","").style.width=x.hitPercent+"%";
 cell(usd(x.costUsd));cell(usd(x.savingsUsd));cell(x.status)}
}
el("query").oninput=el("route").onchange=show;show();
</script></html>`;
  try {
    await writeFile(temp, html, { flag: "wx", mode: 0o600 });
    await rename(temp, report);
  } finally {
    await unlink(temp).catch(() => {});
  }
}
