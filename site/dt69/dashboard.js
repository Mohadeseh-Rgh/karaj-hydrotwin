'use strict';
const $ = id => document.getElementById(id);
const issue = '2026-12-13';
const cutoff = '2025-09-22';
const teal = '#36e2d9';
const navy = '#233746';
const fmt = (x, n = 3) => Number.isFinite(x) ? x.toFixed(n) : 'N/A';
const date = s => new Intl.DateTimeFormat('en-GB', {day:'2-digit',month:'short',timeZone:'UTC'}).format(new Date(s + 'T00:00:00Z'));
const unique = values => [...new Set(values)];
let liveRows=null,forecastRevision=0;
let data, page, rowsForExport = [], privateData = {}, worker, perfRevision = 0;
const cache = new Map();
function get(name) {
  if (!cache.has(name)) cache.set(name, fetch('data/' + name + '.json').then(r => {
    if (!r.ok) throw Error('Verified data could not be loaded.');
    return r.json();
  }).catch(error => {cache.delete(name); throw error;}));
  return cache.get(name);
}
function options(id, values, desired) {
  const el = $(id);
  const old = desired ?? el.value;
  el.replaceChildren(...values.map(value => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value;
    return opt;
  }));
  if (values.map(String).includes(String(old))) el.value = old;
}
function layout(y, x, overrides = {}) {
  return {autosize:true,paper_bgcolor:'transparent',plot_bgcolor:'transparent',
    font:{color:'#c6dae5',size:11},margin:{l:54,r:16,t:22,b:48},
    xaxis:{title:x,gridcolor:'#2a4354',automargin:true,nticks:8},
    yaxis:{title:y,gridcolor:'#2a4354',automargin:true},showlegend:false,...overrides};
}
function plot(id,traces,style) {
  if (!$(id).clientWidth) return Promise.resolve();
  return Plotly.react($(id),traces,style,{responsive:true,displaylogo:false,displayModeBar:false});
}
const observedLine = (x,y,name,style={}) => ({x,y,name,type:'scatter',mode:'lines+markers',connectgaps:false,
  line:{color:teal,width:2.5},marker:{size:5},...style});
function band(x,lo,hi,color,name) {
  return [{x,y:lo,type:'scatter',mode:'lines',line:{width:0},hoverinfo:'skip',showlegend:false},
    {x,y:hi,type:'scatter',mode:'lines',line:{width:0},fill:'tonexty',fillcolor:color,name,hoverinfo:'skip'}];
}
function adjustDay(iso,step) {
  const d=new Date(iso+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+step);
  return d.toISOString().slice(0,10);
}
function forecastSeries() {
  const mode=$('forecastMode').value;
  if (mode==='analog') {
    const r=data.future_climate_analog;
    return {date:issue,x:r.map(v=>v.target_date),mid:r.map(v=>v.median),
      lo:r.map(v=>v.lo90_expanded),hi:r.map(v=>v.hi90_expanded),
      label:'DT63 climate analog median',bandLabel:'Expanded historical analog interval'};
  }
  if (mode==='replay') {
    const selected=$('replayDate').value;
    const r=privateData.replay[selected];
    const past=(privateData.daily??[]).filter(v=>v.unit==='Sira'&&v.date>=adjustDay(selected,-13)&&v.date<=selected);
    return {date:selected,x:r.map(v=>v.target_date),mid:r.map(v=>v.median),
      lo:r.map(v=>v.lo),hi:r.map(v=>v.hi),after:r.map(v=>v.observed),
      past,label:'Archived R11 median',bandLabel:'Archived 90% predictive interval'};
  }
  const r=data.future_weather_scenarios.filter(v=>v.mode===mode&&v.lead>0);
  return {date:issue,x:r.map(v=>v.date),mid:r.map(v=>v.physical_median),
    lo:r.map(v=>v.ensemble_q05),hi:r.map(v=>v.ensemble_q95),r,
    label:mode==='raw'?'DT62 raw median':'DT62 fit-adjusted median',bandLabel:'31-member weather spread (q05–q95)'};
}
async function renderForecast() {
  const mode=$('forecastMode').value,revision=++forecastRevision;
  $('replayControls').hidden=mode!=='replay';
  let s;
  if(mode==='online'){
    $('forecastSubtitle').textContent='Online daily scenario · '+KarajDailyForecast.date()+' to '+KarajDailyForecast.plus(KarajDailyForecast.date(),7)+' (UTC)';
    $('forecastNote').textContent='Checking current weather-driven forecast…';
    try{
      const result=await KarajDailyForecast.fetchToday();
      if(revision!==forecastRevision||$('forecastMode').value!==mode)return;
      const a=result.snapshot,r=result.rows;liveRows=r;
      $('dailyIssue').textContent=date(a.issue_date)+' '+a.issue_date.slice(0,4);
      s={date:a.issue_date,x:r.map(v=>v.date),mid:r.map(v=>v.median),lo:r.map(v=>v.q05),hi:r.map(v=>v.q95),live:r,generated:a.generated_utc,label:'DT76 daily median',bandLabel:'31-member weather spread (q05–q95)'};
    }catch(error){
      if(revision!==forecastRevision)return;
      liveRows=null;$('dailyIssue').textContent='Pending';
      $('forecastNote').textContent=error.message+' No archived values are shown as current.';
      $('forecastExtras').hidden=true;
      await plot('forecastPlot',[],layout('Streamflow (m³/s)','Target date',{paper_bgcolor:'#fcfefe',plot_bgcolor:'#fcfefe',font:{color:navy},xaxis:{type:'date',range:[KarajDailyForecast.date(),KarajDailyForecast.plus(KarajDailyForecast.date(),7)]},annotations:[{text:'Current forecast unavailable',xref:'paper',yref:'paper',x:.5,y:.5,showarrow:false}]}));
      return;
    }
  }else s=forecastSeries();
  const start=s.past?.[0]?.date??s.date;
  const end=adjustDay(s.x.at(-1),1);
  const blues='#007e84';
  const label=mode==='online'?'Online daily scenario':mode==='replay'?'Historical replay':'Dated research scenario';
  $('forecastSubtitle').textContent=label+' · Issued '+s.date+(mode==='online'?' · Today + seven days (UTC)':' · Seven target days');
  const traces=band(s.x,s.lo,s.hi,'rgba(0,126,132,.24)',s.bandLabel);
  if(s.past?.length) traces.push(observedLine(s.past.map(v=>v.date),s.past.map(v=>v.q),'Observations available at issue',{line:{color:navy,width:2.4}}));
  if(s.after) traces.push(observedLine(s.x,s.after,'Subsequent observations',{line:{color:navy,width:2.3,dash:'dash'},
    marker:{color:navy,symbol:'circle-open',size:7}}));
  traces.push(observedLine(s.x,s.mid,s.label,{line:{color:blues,width:3},marker:{color:blues,symbol:'diamond',size:7},
    customdata:s.x.map((_,i)=>'H'+(mode==='online'?i:i+1)),hovertemplate:'%{customdata} · %{x|%d %b %Y}<br>%{y:.2f} m³/s<extra></extra>'}));
  const ticks=unique(s.past?.length?[s.past[0].date,s.date,...s.x]:[s.date,...s.x]);
  await plot('forecastPlot',traces,layout('Streamflow (m³/s)','Target date',{
    paper_bgcolor:'#fcfefe',plot_bgcolor:'#fcfefe',font:{color:navy,size:11},margin:{l:50,r:13,t:28,b:82},
    legend:{orientation:'h',x:0,y:-.27,font:{size:10}},showlegend:true,
    xaxis:{type:'date',range:[start,end],tickmode:'array',tickvals:ticks,ticktext:ticks.map(d=>date(d)),tickangle:-25,automargin:true,title:'Target date'},
    yaxis:{title:'Streamflow (m³/s)',gridcolor:'#d4e1e4',automargin:true,rangemode:'tozero'},
    shapes:[
      {type:'rect',xref:'x',yref:'paper',x0:s.date,x1:end,y0:0,y1:1,fillcolor:'#e8f3f3',line:{width:0},layer:'below'},
      {type:'line',xref:'x',yref:'paper',x0:s.date,x1:s.date,y0:0,y1:1,line:{color:'#627a86',dash:'dot',width:1}},
    ],
    annotations:[{xref:'paper',yref:'paper',x:1,y:1.03,xanchor:'right',yanchor:'bottom',text:mode==='online'?'H0–H7 forecast window':'H1–H7 forecast window',showarrow:false,font:{color:blues,size:12}}],
  }));
  if(revision!==forecastRevision)return;
  if(mode==='online'){
    $('forecastNote').textContent='Generated '+s.generated+' · Open-Meteo GFS025 · H0 is modeled, not measured. Weather spread is not a calibrated prediction interval. Last observed Q: '+cutoff+'. Research only.';
  }else if (mode==='replay') {
    $('forecastNote').textContent='Retrospective archive view. Dashed observations occurred after the issue date and were used for verification.';
  } else if (mode==='analog') {
    $('forecastNote').textContent='Climatological analog scenario. Observation cutoff: '+cutoff+'. No target-day labels are available for this scenario.';
  } else {
    $('forecastNote').textContent='DT62 fixed research snapshot. Observation cutoff: '+cutoff+'. Target-day observations are unavailable. NWP initialization time and forecast skill have not been independently verified.';
  }
  $('forecastExtras').hidden=page!=='forecast'||!(s.r||s.live);
  if (!$('forecastExtras').hidden) {
    const headings=$('forecastExtras').querySelectorAll('h4');
    headings[0].textContent=s.live?'Physical model comparison':'Diagnostic residual interval';
    $('forecastExtras').querySelector('p').textContent=s.live?'Physical model and corrected forecast median.':'The diagnostic distribution uses its own center. The GFS ensemble spread is shown above.';
    headings[1].textContent=s.live?'Simulated snow storage and melt':'Simulated snow and soil storage';
    headings[2].textContent=s.live?'GFS weather median':'GFS weather spread';
    if(s.live){
      const r=s.live,dt=layout('Streamflow (m³/s)','Target date',{showlegend:true,xaxis:{type:'date',tickformat:'%d %b',nticks:8}});
      await plot('diagnosticPlot',[observedLine(s.x,r.map(v=>v.physics_median),'Physics median'),observedLine(s.x,s.mid,'Corrected median',{line:{color:'#ffd197',width:2}})],dt);
      await plot('storagePlot',[observedLine(s.x,r.map(v=>v.modeled_SWE_mm),'Simulated SWE'),observedLine(s.x,r.map(v=>v.modeled_melt_mm),'Daily snowmelt',{line:{color:'#ffd197',width:2}})],layout('mm','Target date',{showlegend:true,xaxis:{type:'date',tickformat:'%d %b',nticks:8}}));
      await renderWeather();return;
    }
    const dt=layout('Streamflow (m³/s)','Target date',{xaxis:{type:'date',tickformat:'%d %b',nticks:7}});
    await plot('diagnosticPlot',[...band(s.x,s.r.map(v=>v.diagnostic_q05),s.r.map(v=>v.diagnostic_q95),'#36e2d943','Residual interval'),
      observedLine(s.x,s.r.map(v=>v.diagnostic_median),'Diagnostic center')],dt);
    await plot('storagePlot',[observedLine(s.x,s.r.map(v=>v.snow_median_mm),'Simulated snow'),
      observedLine(s.x,s.r.map(v=>v.soil_median_mm),'Simulated soil',{line:{color:'#ffd197',width:2}})],
      layout('Storage (mm)','Target date',{showlegend:true,xaxis:{type:'date',tickformat:'%d %b',nticks:7}}));
    await renderWeather();
  }
}
async function renderWeather() {
  if($('forecastMode').value==='online'){
    if(!liveRows)return;
    const key=$('weatherVariable').value,field=key==='precipitation'?'precipitation_median_mm':'temperature_median_C';
    await plot('weatherPlot',[{x:liveRows.map(r=>r.date),y:liveRows.map(r=>r[field]),type:key==='precipitation'?'bar':'scatter',mode:'lines+markers',marker:{color:teal},name:'Weather median'}],layout(key==='precipitation'?'Precipitation (mm)':'Temperature (°C)','GFS target date'));
    return;
  }
  const rows=(await get('weather')).filter(r=>r.date>issue);
  const key=$('weatherVariable').value;
  await plot('weatherPlot',rows.map(r=>({type:'box',name:date(r.date),y:r[key],
    marker:{color:teal},boxpoints:false,showlegend:false})),
    layout(key==='precipitation'?'Precipitation (mm)':'Temperature (°C)','GFS target date'));
}
const variables={q:['Streamflow (m³/s)','q_mean'],p:['Precipitation (mm)','precip_mm'],
  t:['Modeled temperature (°C)','temp_mean_c'],swe:['Modeled SWE (mm)','swe_mean_mm'],
  melt:['Modeled snowmelt (mm)',null],sm1:['Modeled soil moisture, layer 1 (m³/m³)',null],sm3:['Modeled soil moisture, layer 3 (m³/m³)',null]};
function setHistoryOptions() {
  const resolution=$('resolution').value;
  const old=$('historyVariable').value;
  $('historyVariable').replaceChildren(...Object.entries(variables)
    .filter(([key,[,field]])=>resolution==='daily'||(field&&(resolution!=='yearly'||key!=='swe')))
    .map(([key,[label]])=>{const option=document.createElement('option');option.value=key;option.textContent=label;return option;}));
  if ([...$('historyVariable').options].some(o=>o.value===old)) $('historyVariable').value=old;
}
function renderHistory() {
  setHistoryOptions();
  const res=$('resolution').value, station=$('station').value;
  const from=$('historyFrom').value, through=$('historyTo').value, v=$('historyVariable').value;
  const [label,metric]=variables[v];
  const source=res==='daily'?(privateData.daily??[]):data[res==='yearly'?'historical_water_year':'historical_monthly'];
  const first=res==='monthly'?from.slice(0,7):from, last=res==='monthly'?through.slice(0,7):through;
  rowsForExport=source.filter(x=>x.unit===station).map(row=>{
    const period=res==='daily'?row.date:res==='monthly'?row.month:row.water_year;
    const y=Number(row.water_year);
    const lower=res==='yearly'?(y-1)+'-09-23':period;
    const upper=res==='yearly'?y+'-09-22':period;
    return {period,lower,upper,value:row[res==='daily'?v:metric],valid_streamflow_count:row.q_count??null};
  }).filter(x=>from<=through&&(!from||x.upper>=first)&&(!through||x.lower<=last));
  const points=rowsForExport;
  $('historyCsv').disabled=!points.length;
  $('historyPng').disabled=!points.length;
  $('historyStatus').textContent=points.length.toLocaleString('en')+' periods · '+
    points.filter(x=>Number.isFinite(x.value)).length.toLocaleString('en')+' valid values. '+
    (res==='daily'?'Private browser import. ':'Released aggregate series. ')+'The project water year starts 23 Sep.';
  return plot('historyPlot',[observedLine(points.map(x=>res==='monthly'?x.period+'-01':x.period),points.map(x=>x.value),station,
    {mode:points.length>100?'lines':'lines+markers',customdata:points.map(x=>x.valid_streamflow_count),
    hovertemplate:'%{x}<br>%{y:.3f}'+(res==='daily'?'':'<br>Q valid days: %{customdata}')+'<extra></extra>'})],
    layout(label,res==='yearly'?'Water year':'Date',{xaxis:{type:res==='yearly'?'linear':'date',nticks:7,automargin:true}}));
}
function dl(name,text) {
  const url=URL.createObjectURL(new Blob([text],{type:'text/csv'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function factList(id, entries) {
  $(id).replaceChildren(...entries.map(([k,v])=>{
    const d=document.createElement('div'),t=document.createElement('dt'),value=document.createElement('dd');
    t.textContent=k;value.textContent=String(v);d.append(t,value);return d;
  }));
}
function table(id, rows) {
  if (!rows.length) {$(id).replaceChildren();return;}
  const t=document.createElement('table'),thead=t.createTHead(),hr=thead.insertRow(),body=t.createTBody(),keys=Object.keys(rows[0]);
  for(const key of keys){const th=document.createElement('th');th.textContent=key;hr.append(th);}
  for(const row of rows){const tr=body.insertRow();for(const key of keys)tr.insertCell().textContent=row[key]??'N/A';}
  $(id).replaceChildren(t);
}
const diagnosticFiles={density:'observed_predicted_density',histogram:'error_histogram',reliability:'probability_reliability',
  quantiles:'quantile_comparison',acf:'residual_autocorrelation',month:'metrics_monthly',regime:'metrics_regime',season:'metrics_season',year:'metrics_water_year'};
function performanceOptions() {
  const model=$('perfModel').value;
  options('perfCase',unique(data.metrics_all.filter(r=>r.model===model).map(r=>r.case)),'sira0');
  options('perfLead',[1,2,3,4,5,6,7],$('perfLead').value||7);
}
async function renderSkill() {
  const rev=++perfRevision, model=$('perfModel').value,c=$('perfCase').value,h=Number($('perfLead').value), view=$('perfView').value;
  const m=data.metrics_all.find(r=>r.model===model&&r.case===c&&r.h===h);
  const fields=['NSE','MAE','RMSE','KGE','R2','Bias','PBIAS','CRPS','coverage','mean_width'];
  factList('skillMetrics',m?[['Matched pairs',m.n],...fields.map(k=>[k==='mean_width'?'Mean interval width':k,fmt(m[k])])]:[]);
  let rows=privateData.pairs;
  if (diagnosticFiles[view]) rows=await get(diagnosticFiles[view]);
  if(rev!==perfRevision||page!=='performance')return;
  rows=(rows??[]).filter(r=>r.model===model&&r.case===c&&r.h===h);
  $('skillStatus').textContent=rows.length ? rows.length+' stored entries for '+c+' · H'+h+'.' : 'This diagnostic is unavailable for the selected model, case and lead.';
  const map=(key)=>rows.map(row=>row[key]);
  const binCenter=(lo,hi)=>Number.isFinite(lo)&&Number.isFinite(hi)?(lo+hi)/2:Number.isFinite(lo)?lo:hi;
  let traces=[], axes=layout('','');
  const diagonal=(x,y)=>{const max=Math.max(1,...x.filter(Number.isFinite),...y.filter(Number.isFinite));return {x:[0,max],y:[0,max],mode:'lines',line:{dash:'dot',color:'#98aeb8'},hoverinfo:'skip'};};
  if(view==='histogram') {
    traces=[{type:'bar',x:rows.map(r=>r.lower+' to '+r.upper),y:map('count'),marker:{color:teal}}];axes=layout('Count','Residual bins (m³/s)',{xaxis:{type:'category',automargin:true,title:'Residual bins (m³/s)'}});
  } else if(view==='density'||view==='pairs'||view==='quantiles'||view==='reliability') {
    const xx=view==='density'?rows.map(r=>binCenter(r.observed_lower,r.observed_upper)):map(view==='pairs'?'observed':view==='quantiles'?'observed_quantile':'mean_probability');
    const yy=view==='density'?rows.map(r=>binCenter(r.predicted_lower,r.predicted_upper)):map(view==='pairs'?'median':view==='quantiles'?'predicted_quantile':'observed_frequency');
    const weights=map(view==='density'?'count':'n');
    traces=[diagonal(xx,yy),{type:'scatter',mode:'markers',x:xx,y:yy,
      customdata:weights,hovertemplate:'%{x:.3f}, %{y:.3f}'+(view==='density'||view==='reliability'?'<br>n = %{customdata}':'')+'<extra></extra>',
      marker:{color:view==='density'?weights:teal,size:view==='pairs'?5:8,colorscale:'Viridis',opacity:.8}}];
    axes=view==='reliability'?layout('Observed frequency','Mean predicted probability'):layout('Predicted (m³/s)','Observed (m³/s)');
  } else {
    const [x,y,xt,yt]=view==='acf'?['lag','correlation','Lag (days)','Correlation']:
      view==='residuals'?['target_date','error','Target date','Residual (m³/s)']:
      view==='year'?['water_year','NSE','Water year','NSE']:
      view==='month'?['month','NSE','Month','NSE']:view==='regime'?['regime','NSE','Flow regime','NSE']:['season','NSE','Season','NSE'];
    traces=[observedLine(map(x),map(y),yt)];axes=layout(yt,xt);
  }
  await plot('skillPlot',traces,axes);
}
function renderOutage() {
  const c=$('outageCase').value,k=$('outageMeasure').value;
  const source=data.outage_metrics;
  const cases=unique(source.map(v=>v.case));
  const out=source.filter(r=>r.case===c);
  const leads=[1,2,3,4,5,6,7];
  plot('outagePlot',[observedLine(leads,out.map(r=>r[k]),c)],layout(k,'Lead (days)',{xaxis:{tickvals:leads,title:'Lead (days)'}}));
  plot('outageHeat',[{type:'heatmap',x:leads,y:cases,z:cases.map(c=>leads.map(h=>source.find(r=>r.case===c&&r.h===h)?.[k]??null)),colorscale:'Viridis',hoverongaps:false}],layout('Stored case','Lead (days)'));
}
function renderTerrain() {
  const t=privateData.terrain;
  if(!t)return;
  $('relief').hidden=true;$('terrainPlot').hidden=false;
  const lats=t.latitude, lons=t.longitude, z=t.elevation.flat().filter(Number.isFinite);
  const north=Math.abs(lats.at(-1)-lats[0])*111195;
  const east=(lons.at(-1)-lons[0])*111195*Math.cos((lats[0]+lats.at(-1))*Math.PI/360);
  const relief=z.reduce((a,b)=>Math.max(a,b),-Infinity)-z.reduce((a,b)=>Math.min(a,b),Infinity);
  plot('terrainPlot',[{type:'surface',x:t.longitude,y:t.latitude,z:t.elevation,
    colorscale:'Earth',colorbar:{title:'m'},hovertemplate:'%{y:.4f}° N · %{x:.4f}° E<br>%{z} m<extra></extra>'}],
    layout('','',{margin:{l:0,r:8,t:5,b:0},scene:{xaxis:{title:'WGS84 longitude'},yaxis:{title:'WGS84 latitude'},
      zaxis:{title:'Elevation (m)'},aspectmode:'manual',aspectratio:{x:east/north,y:1,z:2.5*relief/north}}}));
}
function renderSafely(action) {
  Promise.resolve().then(action).catch(e=>{const el=$('appStatus');el.hidden=false;el.className='error';el.textContent=e.message;});
}
const pages=['overview','historical','gis','forecast','performance','outage','dss','import'];
function route() {
  if(!data)return;
  const id=location.hash.slice(1);
  page=pages.includes(id)?id:'overview';
  for(const key of pages)$(key).hidden=key!==page;
  for(const button of document.querySelectorAll('nav button')){
    if(button.dataset.page===page)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
  const featured=page==='forecast'||page==='overview';
  $('forecastCard').hidden=!featured;
  if(featured){$(page==='overview'?'forecastHome':'forecastDetail').append($('forecastCard'));renderSafely(renderForecast);}
  if(page==='historical')renderSafely(renderHistory);
  if(page==='performance')renderSafely(renderSkill);
  if(page==='outage')renderSafely(renderOutage);
  if(page==='dss')renderSafely(renderDss);
  if(page==='gis'&&!$('terrainPlot').hidden)renderSafely(renderTerrain);
  window.scrollTo(0,0);
}
function applyPrivate(next) {
  privateData=next;
  $('dailyOption').disabled=!next.daily;
  $('replayOption').disabled=!next.replay;
  $('terrainMode').disabled=!next.terrain;
  $('pairsOption').disabled=!next.pairs;
  $('residualsOption').disabled=!next.pairs;
  if(!next.daily&&$('resolution').value==='daily')$('resolution').value='monthly';
  if(next.replay)options('replayDate',Object.keys(next.replay).sort().reverse(),'2025-09-15');
  else if($('forecastMode').value==='replay')$('forecastMode').value='online';
  if(!next.pairs&&['pairs','residuals'].includes($('perfView').value))$('perfView').value='density';
  $('resetData').disabled=!Object.keys(next).length;
}
function bind() {
  document.querySelectorAll('nav button').forEach(b=>{b.onclick=()=>{if(location.hash==='#'+b.dataset.page)route();else location.hash=b.dataset.page;};});
  window.addEventListener('hashchange',route);
  $('forecastMode').onchange=$('replayDate').onchange=()=>renderSafely(renderForecast);
  $('weatherVariable').onchange=()=>renderSafely(renderWeather);
  for(const id of ['station','resolution','historyVariable','historyFrom','historyTo'])$(id).onchange=()=>renderSafely(renderHistory);
  $('perfModel').onchange=()=>{performanceOptions();renderSafely(renderSkill);};
  for(const id of ['perfCase','perfLead','perfView'])$(id).onchange=()=>renderSafely(renderSkill);
  for(const id of ['outageCase','outageMeasure'])$(id).onchange=()=>renderSafely(renderOutage);
  $('flatMap').onclick=()=>{$('relief').hidden=false;$('terrainPlot').hidden=true;};
  $('terrainMode').onclick=()=>renderSafely(renderTerrain);
  $('forecastPng').onclick=()=>Plotly.downloadImage('forecastPlot',{format:'png',filename:'Sira-H1-H7',width:1100,height:550});
  $('forecastSvg').onclick=()=>Plotly.downloadImage('forecastPlot',{format:'svg',filename:'Sira-H1-H7',width:1100,height:550});
  $('historyPng').onclick=()=>Plotly.downloadImage('historyPlot',{format:'png',filename:'KAHT-historical'});
  $('historyCsv').onclick=()=>dl('KAHT-filtered-historical.csv','period,value,valid_streamflow_count\n'+rowsForExport.map(r=>[r.period,r.value??'',r.valid_streamflow_count??''].join(',')).join('\n'));
  $('file').onchange=()=>{
    const f=$('file').files[0]; if(!f)return;
    if(worker)worker.terminate();
    worker=new Worker('import-worker.js');
    const active=worker;
    $('importReport').textContent='Validating locally…';
    worker.onmessage=({data:report})=>{
      if(worker!==active)return;
      $('importReport').textContent=report.message;
      $('importReport').className=report.error?'error':'';
      if(!report.error)applyPrivate({...privateData,...report.result});
    };
    worker.onerror=()=>{$('importReport').textContent='The local import worker failed.';$('importReport').className='error';};
    worker.postMessage(f);
  };
  $('resetData').onclick=()=>{
    if(worker)worker.terminate();worker=null;
    for(const id of ['forecastPlot','historyPlot','skillPlot','terrainPlot'])Plotly.purge(id);
    rowsForExport=[];perfRevision++;applyPrivate({});clearDssPrivate();
    $('file').value='';$('importReport').className='';$('importReport').textContent='Private data cleared from this tab.';
    $('flatMap').click();route();
  };
}
async function boot(){
  data=await get('overview');
  options('perfModel',unique(data.metrics_all.map(r=>r.model)));
  performanceOptions();
  options('outageCase',unique(data.outage_metrics.map(r=>r.case)),'all447');
  table('modelComparison',data.model_comparison);
  factList('provenance',[['Forecast snapshot',issue],['Observation coverage',data.metadata.observations_start+' to '+cutoff],
    ['Station-day archive',data.metadata.historical_station_rows.toLocaleString('en')],['Public source','DT69 released aggregates and dated scenario tables'],
    ['Colab package SHA-256','becfd8e0d7dc933088c255a17033bedbb12dc8ba32903d0132cc57e26a816682'],
    ['High-flow reference','38.68 m³/s statistical threshold'],['Forecast verification','No target-day observations after the archive cutoff']]);
  bind();$('appStatus').hidden=true;route();
  const refresh=()=>{if(['overview','forecast'].includes(page)&&$('forecastMode').value==='online')renderSafely(renderForecast);};
  setInterval(refresh,15*60*1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
}
renderSafely(boot);
