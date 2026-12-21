(()=>{"use strict";
const base=new URL("../",document.currentScript.src);
const api=new URL("api/dt76/latest.json",base);
const els=[...document.querySelectorAll("[data-daily-forecast]")];
const iso=d=>d.toISOString().slice(0,10);
const add=(d,i)=>iso(new Date(Date.parse(d)+i*86400000));
const fmt=n=>Number.isFinite(n)?n.toFixed(2):"—";
function render(s,error){
 const today=iso(new Date()),end=add(today,7);
 const rows=s&&[s.today,...(s.forecast||[])];
 const valid=s&&s.release==="DT76"&&s.forecast_validated===false&&s.public_alerts===false&&s.issue_date===today&&rows.length===8&&rows.every((r,i)=>r&&r.lead_days===i&&r.date===add(today,i)&&[r.q05,r.median,r.q95].every(Number.isFinite)&&0<=r.q05&&r.q05<=r.median&&r.median<=r.q95);
 for(const el of els){
  el.querySelector("[data-window]").textContent=today+" → "+end+" (UTC)";
  el.querySelector("[data-fresh]").textContent=valid?"Current weather-driven research scenario · "+s.generated_utc: error?"Current forecast unavailable; retry after source recovery.":"Current forecast pending. Latest issue: "+(s?.issue_date||"unavailable")+". Archived values are not today's prediction.";
  const tbody=el.querySelector("tbody");tbody.replaceChildren();
  if(valid)for(const r of rows){const tr=document.createElement("tr");for(const v of [r.lead_days===0?"Today / H0":"H"+r.lead_days,r.date,fmt(r.median),fmt(r.q05),fmt(r.q95),fmt(r.precipitation_median_mm),fmt(r.modeled_melt_mm)]){const td=document.createElement("td");td.textContent=v;tr.append(td)}tbody.append(tr)}
  el.querySelector("[data-results]").hidden=!valid;
 }
}
let busy=false;
async function refresh(){if(busy)return;busy=true;try{const u=new URL(api);u.searchParams.set("check",Date.now());const r=await fetch(u,{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);render(await r.json(),false)}catch(e){render(null,true)}finally{busy=false}}
for(const e of els)e.querySelector("[data-refresh]").addEventListener("click",refresh);
refresh();setInterval(refresh,15*60*1000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
})();