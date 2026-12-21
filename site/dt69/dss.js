/* Aggregate Q142-Q147 DSS extension. Private daily input never leaves this tab. */
'use strict';
let dssSnapshot, dssPrivate = [], dssRows = [], dssBound = false;
const dssNames={baseline:'Routine',scheduled:'Scheduled',random:'Random',risk:'Risk-based',uncertainty:'Uncertainty',scheduled_flow:'Scheduled flow',risk_flow:'Risk-based flow',value:'Information value',all:'All sources'};
const dssRuleName={point:'Point forecast',probability:'Probability'};
const dssPct=x=>(100*x).toFixed(1)+'%';
async function renderDss(){
  if(!dssSnapshot){dssSnapshot=await get('dss');if(dssSnapshot.release!=='Q142–Q147'||dssSnapshot.n!==2550||dssSnapshot.rows.length!==288)throw Error('DSS summary failed schema checks.');}
  if(!dssBound){
    for(const id of ['dssRatio','dssCost','dssPolicy','dssRule'])$(id).onchange=()=>renderSafely(renderDss);
    $('dssExport').onclick=()=>dl('KAHT-Q147-comparison.csv','policy,rule,NSE,hits,misses,false_alerts,queries,decision_loss,query_cost,total_loss\n'+dssRows.map(r=>[r.policy,r.rule,r.NSE,r.hits,r.misses,r.false_alerts,r.queries,r.decision_loss,r.query_cost,r.total_loss].join(',')).join('\n'));
    $('dssFile').onchange=()=>importDssPrivate($('dssFile').files[0]);
    $('dssDate').onchange=()=>renderSafely(renderDssDaily);$('dssClear').onclick=clearDssPrivate;dssBound=true;
  }
  if(page!=='dss')return;
  const ratio=Number($('dssRatio').value),cost=Number($('dssCost').value);
  const sel=dssSnapshot.selected.find(r=>r.ratio===ratio&&r.query_unit_cost===cost);
  const policy=$('dssPolicy').value==='auto'?sel.policy:$('dssPolicy').value;
  const rule=$('dssRule').value==='auto'?sel.rule:$('dssRule').value;
  dssRows=dssSnapshot.rows.filter(r=>r.ratio===ratio&&r.query_unit_cost===cost&&r.rule===rule);
  const r=dssRows.find(r=>r.policy===policy);
  if(!r)throw Error('No stored case for selection.');
  $('dssChoice').textContent='Showing '+dssNames[policy]+' · '+dssRuleName[rule]+' · '+(rule==='probability'?'P(Q ≥ 38.68) ≥ '+dssPct(1/(1+ratio)):'Q ≥ 38.68 m³/s')+'. Validation selected '+dssNames[sel.policy]+' / '+dssRuleName[sel.rule]+'.';
  factList('dssMetrics',[['NSE',fmt(r.NSE,4)],['High-flow detection',dssPct(r.POD)+' · '+r.hits+'/54'],['Missed days',r.misses],['False alert days',r.false_alerts],['False alarm ratio',dssPct(r.FAR)],['Monitoring queries',r.queries],['Total loss (units)',fmt(r.total_loss,2)]]);
  factList('dssActions',Object.entries(dssSnapshot.actions));
  table('dssTable',dssRows.map(v=>({Policy:dssNames[v.policy],NSE:fmt(v.NSE,4),Detected:v.hits,Missed:v.misses,'False alerts':v.false_alerts,Queries:v.queries,'Loss (units)':fmt(v.total_loss,2)})));
  const selectedIndex=dssRows.indexOf(r);$('dssTable').querySelectorAll('tbody tr')[selectedIndex]?.setAttribute('data-selected','true');
  await Promise.all([
    plot('dssDetection',[{type:'bar',x:['Detected','Missed','False alerts'],y:[r.hits,r.misses,r.false_alerts],marker:{color:['#36e2d9','#ffd197','#f18f79']},text:[r.hits,r.misses,r.false_alerts],textposition:'outside',cliponaxis:false}],layout('Days','',{yaxis:{rangemode:'tozero',gridcolor:'#2a4354'}})),
    plot('dssLoss',[{type:'bar',name:'Decision loss',x:dssRows.map(v=>dssNames[v.policy]),y:dssRows.map(v=>v.decision_loss),marker:{color:'#36e2d9'}},{type:'bar',name:'Monitoring cost',x:dssRows.map(v=>dssNames[v.policy]),y:dssRows.map(v=>v.query_cost),marker:{color:'#ffd197'}}],layout('Hypothetical cost units','',{barmode:'stack',showlegend:true,legend:{orientation:'h',y:1.16},xaxis:{tickangle:-30,automargin:true},margin:{l:54,r:10,t:38,b:80}}))
  ]);
  if(dssPrivate.length)await renderDssDaily();
}
function clearDssPrivate(){
  dssPrivate=[];$('dssFile').value='';$('dssDate').disabled=true;$('dssDate').value='';$('dssClear').disabled=true;$('dssDaily').hidden=true;$('dssImportStatus').className='note';$('dssImportStatus').textContent='No private daily data loaded.';
  if(typeof Plotly!=='undefined')Plotly.purge('dssDailyPlot');
}
async function importDssPrivate(file){
  clearDssPrivate();if(!file)return;
  try{
    if(file.size>3*1024*1024)throw Error('Daily CSV exceeds 3 MB.');
    const text=(await file.text()).replace(/^\uFEFF/,'').trim(),lines=text.split(/\r?\n/);
    const header=lines.shift().split(',');const fields=['date','observed_m3s','initial_forecast_m3s','final_forecast_m3s','exceedance_probability','requested_data','recommendation','warning_recommended','estimated_daily_volume_Mm3','policy','rule'];
    if(fields.some(k=>!header.includes(k))||new Set(header).size!==header.length||lines.length!==2550)throw Error('Expected the original 2,550-day Q145_Q146_daily_DSS.csv.');
    const actions=['Routine monitoring','Request additional observation / increased monitoring','Review / increased monitoring','Recommend warning'];
    const rows=lines.map((line,i)=>{
      const cells=line.split(',');if(cells.length!==header.length)throw Error('Invalid column count at line '+(i+2));
      const v=Object.fromEntries(header.map((key,j)=>[key,cells[j]]));
      const cols=['observed_m3s','initial_forecast_m3s','final_forecast_m3s','exceedance_probability','estimated_daily_volume_Mm3'];
      if(!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||!Number.isFinite(Date.parse(v.date))||cols.some(k=>v[k].trim()===''||!Number.isFinite(Number(v[k]))||Number(v[k])<0)||Number(v.exceedance_probability)>1||!actions.includes(v.recommendation)||!['True','False'].includes(v.warning_recommended)||!['none','rain','snow','soil','temperature','flow'].includes(v.requested_data)||v.policy!=='risk_flow'||v.rule!=='probability')throw Error('Invalid record at line '+(i+2));
      for(const k of cols)v[k]=Number(v[k]);
      return v;
    });
    if(rows[0].date!=='2018-09-30'||rows.at(-1).date!=='2025-09-22'||rows.some((r,i)=>i&&Date.parse(r.date)-Date.parse(rows[i-1].date)!==86400000))throw Error('Dates must be continuous, 2018-09-30 to 2025-09-22.');
    dssPrivate=rows;$('dssDate').min=rows[0].date;$('dssDate').max=rows.at(-1).date;$('dssDate').value='2019-04-02';$('dssDate').disabled=false;$('dssClear').disabled=false;$('dssDaily').hidden=false;
    $('dssImportStatus').textContent='2,550 records validated locally. No server transfer.';await renderDssDaily();
  }catch(e){clearDssPrivate();$('dssImportStatus').textContent=e.message;$('dssImportStatus').className='error';}
}
async function renderDssDaily(){
  const i=dssPrivate.findIndex(r=>r.date===$('dssDate').value);if(i<0)return;
  const r=dssPrivate[i],win=dssPrivate.slice(Math.max(0,i-7),i+8),x=win.map(v=>v.date);
  factList('dssDailyMetrics',[['Observed Q (retrospective)',fmt(r.observed_m3s,2)+' m³/s'],['Initial forecast',fmt(r.initial_forecast_m3s,2)+' m³/s'],['Updated forecast',fmt(r.final_forecast_m3s,2)+' m³/s'],['Exceedance probability',dssPct(r.exceedance_probability)],['Estimated Sira volume',fmt(r.estimated_daily_volume_Mm3,2)+' Mm³']]);
  $('dssDailyDecision').textContent=r.date+' · Requested: '+r.requested_data+' · '+r.recommendation+'.';
  await plot('dssDailyPlot',[observedLine(x,win.map(v=>v.observed_m3s),'Observed',{line:{color:'#e7f3fa',width:2.5}}),observedLine(x,win.map(v=>v.initial_forecast_m3s),'Initial',{line:{color:'#83a7cf',dash:'dot',width:2}}),observedLine(x,win.map(v=>v.final_forecast_m3s),'DSS forecast'),{x,y:x.map(()=>38.68),name:'Research threshold',mode:'lines',line:{color:'#ffd197',dash:'dash'}}],layout('Streamflow (m³/s)','Target date',{showlegend:true,legend:{orientation:'h',y:-.22},margin:{l:54,r:12,t:18,b:78}}));
}
