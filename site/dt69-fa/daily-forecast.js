(()=>{"use strict";
const url=new URL("../api/dt76/latest.json",document.currentScript.src);
const date=()=>new Date().toISOString().slice(0,10);
const plus=(d,i)=>new Date(Date.parse(d+"T00:00:00Z")+i*86400000).toISOString().slice(0,10);
let pending=null;
async function fetchToday(){
 if(pending)return pending;
 pending=(async()=>{const u=new URL(url);u.searchParams.set("check",Date.now());const res=await fetch(u,{cache:"no-store"});if(!res.ok)throw Error("منبع پیش‌بینی در دسترس نیست");
 const s=await res.json(),d=date();
 if(s.issue_date!==d)throw Error("پیش‌بینی امروز در انتظار است؛ آخرین تاریخ صدور: "+(s.issue_date||"ناموجود")+" (UTC).");
 const rows=[s.today,...(s.forecast||[])];
 if(s.schema_version!=="1.1"||s.date_timezone!=="UTC"||s.release!=="DT76"||s.forecast_validated!==false||s.public_alerts!==false||!Number.isFinite(Date.parse(s.generated_utc))||new Date(s.generated_utc).toISOString().slice(0,10)!==d||rows.length!==8||!rows.every((r,i)=>r&&r.lead_days===i&&r.date===plus(d,i)&&[r.q05,r.median,r.q95,r.modeled_SWE_mm,r.modeled_melt_mm,r.precipitation_median_mm,r.temperature_median_C,r.physics_median].every(Number.isFinite)&&0<=r.q05&&r.q05<=r.median&&r.median<=r.q95))throw Error("پیش‌بینی جاری در اعتبارسنجی پذیرفته نشد.");
 return {snapshot:s,rows};})();
 try{return await pending}finally{pending=null}
}
window.KarajDailyForecast={fetchToday,date,plus};
})();