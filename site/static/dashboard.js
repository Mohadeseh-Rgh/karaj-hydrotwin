const staticRelease = document.documentElement.dataset.release === 'public';
let workspaceReady = false;
let activeView = 'overview';
let stationFeatures = [];
let mapDrawn = false;
const scenarios = new Map();

const chartLayout = {...theme, margin:{l:44,r:16,t:16,b:44}};
const asset = name => 'static/assets/' + name;

function renderVisiblePlot(id, data, layout) {
  const target = $(id);
  if (!target.clientWidth) return Promise.resolve();
  return Plotly.react(target, data, {...layout,autosize:true}, cfg);
}

const plotWidths = new WeakMap();
const plotObserver = new ResizeObserver(entries => {
  for (const entry of entries) {
    const plot = entry.target;
    const width = Math.round(entry.contentRect.width);
    if (!width || plotWidths.get(plot) === width) continue;
    plotWidths.set(plot, width);
    if (plot.classList.contains('js-plotly-plot')) Plotly.Plots.resize(plot);
  }
});
document.querySelectorAll('.chart,.mini,.geo-plot').forEach(plot => plotObserver.observe(plot));

function recordScenario(output) {
  const key = JSON.stringify([output.issue, output.mask, output.duration, output.cost, output.receipt, output.restored]);
  scenarios.set(key, {
    'Issue date': output.issue,
    'Availability mask': output.mask,
    'Days': output.duration,
    'Simulated receipt': output.restored < 0 ? 'None' : output.stations[output.restored].name,
    'Acquisition cost': output.cost,
    'Receipt probability': pct(output.receipt),
    'H7 median (m³/s)': output.median[6],
    'H7 exceedance': pct(output.prob[6]),
    'Bayes risk': output.risk,
  });
  if (scenarios.size > 20) scenarios.delete(scenarios.keys().next().value);
  showTable('scenarioTable', [...scenarios.values()].filter(row => row['Issue date'] === output.issue));
}

function stationDetail(name) {
  selectedStation = name;
  const feature = stationFeatures.find(f => f.properties.name === name);
  if (!feature) return;
  const {station_id, verification} = feature.properties;
  const [lon, lat] = feature.geometry.coordinates;
  const data = out?.stations.find(item => item.name === name);
  const details = [name, station_id, lat.toFixed(6) + '° N, ' + lon.toFixed(6) + '° E', verification].filter(Boolean);
  if (!station_id) details.push('Upstream watershed area: 849.39 km²');
  else if (data) {
    details.push('Observation at issue: ' + (data.available ? 'available' : 'missing'));
    details.push('Last flow: ' + fmt(data.last_q) + ' m³/s', 'Age: ' + (data.age ?? '—') + ' days');
    details.push('Model-inferred contamination: ' + pct(data.contamination));
  } else details.push(workspaceReady ? 'Run a forecast for observation diagnostics.' : 'Observation diagnostics require a research workspace.');
  $('stationDetail').textContent = details.join('\n');
}

const fullScreenControls = [
  [$('reliefViewport').parentElement, $('reliefFullscreen'), 'Fullscreen'],
  [$('gis').parentElement, $('gisFullscreen'), 'Fullscreen map'],
];

function updateFullScreen() {
  for (const [frame, button, label] of fullScreenControls) {
    const active = document.fullscreenElement === frame || frame.classList.contains('expanded-map');
    button.setAttribute('aria-pressed', String(active));
    button.textContent = active ? 'Exit fullscreen' : label;
  }
  if (mapDrawn && activeView === 'stations') requestAnimationFrame(() => Plotly.Plots.resize($('gis')));
}

function closeExpandedMaps() {
  for (const [frame] of fullScreenControls) frame.classList.remove('expanded-map');
  updateFullScreen();
}

async function fullScreen(frame) {
  if (document.fullscreenElement === frame) {
    await document.exitFullscreen();
  } else if (frame.classList.contains('expanded-map')) {
    closeExpandedMaps();
  } else {
    try {
      await frame.requestFullscreen();
    } catch {
      frame.classList.add('expanded-map');
    }
  }
  updateFullScreen();
}

for (const [frame, button] of fullScreenControls) button.onclick = () => fullScreen(frame);
document.addEventListener('fullscreenchange', updateFullScreen);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeExpandedMaps();
});

const viewport = $('reliefViewport');
const relief = viewport.querySelector('img');
let zoom = 1;
function zoomRelief(value) {
  const x = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
  const y = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
  zoom = Math.max(1, Math.min(4, value));
  relief.style.width = zoom * 100 + '%';
  viewport.classList.toggle('zoomed', zoom > 1);
  viewport.scrollTo(zoom === 1 ? 0 : x * viewport.scrollWidth - viewport.clientWidth / 2,
    zoom === 1 ? 0 : y * viewport.scrollHeight - viewport.clientHeight / 2);
  $('reliefIn').disabled = zoom >= 4;
  $('reliefOut').disabled = zoom === 1;
}
$('reliefIn').onclick = () => zoomRelief(zoom * 1.4);
$('reliefOut').onclick = () => zoomRelief(zoom / 1.4);
$('reliefReset').onclick = () => zoomRelief(1);
let dragStart;
viewport.onpointerdown = event => {
  if (zoom === 1 || event.button !== 0) return;
  viewport.setPointerCapture(event.pointerId);
  dragStart = [event.clientX, event.clientY, viewport.scrollLeft, viewport.scrollTop];
  viewport.classList.add('panning');
};
viewport.onpointermove = event => {
  if (!dragStart) return;
  viewport.scrollTo(dragStart[2] - event.clientX + dragStart[0], dragStart[3] - event.clientY + dragStart[1]);
};
viewport.onlostpointercapture = () => {
  dragStart = null;
  viewport.classList.remove('panning');
};
zoomRelief(1);

// Local equirectangular projection in kilometers, centered at the dam.
// The approved shaded relief is displayed independently of this coordinate plot.
function project([longitude, latitude]) {
  return [(longitude - 51.090833) * 111.195 * Math.cos(35.956667 * Math.PI / 180),
    (latitude - 35.956667) * 111.195];
}

function layerTrace(features, name, color) {
  const x = [], y = [];
  function addLine(coordinates) {
    for (const position of coordinates) {
      const [east, north] = project(position);
      x.push(east);
      y.push(north);
    }
    x.push(null);
    y.push(null);
  }
  for (const {geometry} of features) {
    if (!geometry) continue;
    if (geometry.type === 'LineString') addLine(geometry.coordinates);
    if (geometry.type === 'Polygon' || geometry.type === 'MultiLineString') geometry.coordinates.forEach(addLine);
    if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(polygon => polygon.forEach(addLine));
  }
  return {x, y, name, type:'scattergl', mode:'lines', line:{color,width:1}, hoverinfo:'skip'};
}
async function loadMap() {
  if (mapDrawn) { Plotly.Plots.resize($('gis')); return; }
  try {
    const data = await api(asset('KAHT_stations_WGS84.geojson'));
    stationFeatures = data.features.filter(feature => feature.properties.name !== 'Morud');
    const layerSpecs = [['upstream_basins.geojson', 'Watersheds', '#629eb5'],
      ['stream_segments.geojson', 'Drainage', '#4779a5']];
    const traces = workspaceReady ? await Promise.all(layerSpecs.map(async ([name, label, color]) => {
      const layer = await api('/api/gis/' + name);
      return layerTrace(layer.features, label, color);
    })) : [];
    const coordinates = stationFeatures.map(feature => project(feature.geometry.coordinates));
    const names = stationFeatures.map(feature => feature.properties.name);
    traces.push({
      x: coordinates.map(point => point[0]), y: coordinates.map(point => point[1]),
      customdata:names, text:names, hovertemplate:'%{text}<extra></extra>', type:'scatter',
      mode:'markers',
      marker:{size:13,color:['#36e2d9','#ffca77','#f6f7f9'],line:{color:'#102437',width:2}},
      name:'Stations and dam',
    });
    await Plotly.newPlot('gis', traces, {...chartLayout, dragmode:'pan', hovermode:'closest', showlegend:workspaceReady,
      margin:{l:58,r:14,t:46,b:50},
      legend:{orientation:'h',x:0,y:1.08,font:{size:10}},
      xaxis:{...theme.xaxis,type:'linear',title:'East of dam (km)',nticks:6,automargin:true,constrain:'domain'},
      yaxis:{...theme.yaxis,type:'linear',title:'North of dam (km)',nticks:7,automargin:true,
        scaleanchor:'x',scaleratio:1,constrain:'domain'}},
      {...cfg, displayModeBar:true, scrollZoom:true, modeBarButtonsToRemove:['select2d','lasso2d','toImage']});
    $('gis').on('plotly_click', event => {
      const name = event.points.find(point => point.customdata)?.customdata;
      if (name) stationDetail(name);
    });
    mapDrawn = true;
    stationDetail(selectedStation || 'Sira');
  } catch (error) {
    $('stationDetail').textContent = 'Could not load the geographic layers. ' + error.message;
  }
}
const dam = document.createElement('button');
dam.type = 'button';
dam.dataset.station = 'Amir Kabir Dam';
dam.textContent = dam.dataset.station;
document.querySelector('.station-picker').append(dam);
document.querySelectorAll('[data-station]').forEach(button => {
  button.onclick = () => stationDetail(button.dataset.station);
});

const availability = {
  forecast:'Forecasts and exports require an authenticated research workspace with the frozen model.',
  decision:'Bayes risk and EVSI/NEVA require an actual forecast. Risk-based acquisition is the development reference.',
  scenarios:'Outage simulations and scenario comparisons require the frozen model service.',
  upload:'Validation, upload and inference require an authenticated research workspace.',
  audit:'The frozen Seasonal RBPF uses 64 particles and a seven-day climate availability lag. Execution history and human overrides are private to each research workspace.',
};
async function publicPerformance() {
  try {
    const report = await api(asset('r11_approved_summary.json'));
    Plotly.react('perfChart', [{type:'bar', x:['Seasonal RBPF','Seasonal Gaussian'],
      y:[report.crps.rbpf,report.crps.gaussian],marker:{color:['#36e2d9','#67bcf4']}}],
      {...chartLayout, yaxis:{...theme.yaxis,title:'Mean H7 CRPS (m³/s)',rangemode:'tozero'}}, cfg);
    showTable('policyTable', report.policy);
    $('perfStatus').textContent = 'R11 seven-scenario forecast mean and exploratory policy results. 2,550 unique issue dates and 54 H7 Q95 events.';
  } catch (error) { $('perfStatus').textContent = error.message; }
}
async function renderPublicForecast(){
  if(workspaceReady||!staticRelease||!['overview','forecast'].includes(activeView))return;
  const chart=$('forecast'),card=chart.closest('section');
  const title=card.querySelector('h2'),legend=card.querySelector('.legend');
  title.textContent='Probabilistic Sira streamflow | Today + 7 days';
  legend.textContent='Checking current forecast · UTC';
  try{
    const {snapshot:s,rows}=await KarajDailyForecast.fetchToday();
    if(!['overview','forecast'].includes(activeView))return;
    const days=rows.map(r=>r.lead_days),dates=rows.map(r=>r.date);
    legend.textContent='Issued '+s.issue_date+' UTC · Weather-member Q05–Q95, not calibrated prediction interval · H0 is modeled, not observed · Research only';
    await renderVisiblePlot('forecast',[
      {x:days,y:rows.map(r=>r.q05),mode:'lines',line:{width:0},hoverinfo:'skip'},
      {x:days,y:rows.map(r=>r.q95),mode:'lines',line:{width:0},fill:'tonexty',fillcolor:'rgba(50,175,221,.16)',hoverinfo:'skip'},
      {x:days,y:rows.map(r=>r.median),customdata:dates,mode:'lines+markers',line:{color:'#42e4d0',width:2.8,dash:'dash'},name:'Median',hovertemplate:'%{customdata}<br>H%{x}: %{y:.2f} m³/s<extra>Median</extra>'}
    ],{...theme,xaxis:{...theme.xaxis,type:'linear',range:[-.25,7.25],tickmode:'array',tickvals:days,ticktext:dates.map((d,i)=>'H'+i+' · '+d.slice(5)),fixedrange:true},yaxis:{...theme.yaxis,title:'m³/s',automargin:true}});
    const climate=$('rain').closest('section');climate.querySelector('h2').textContent='Forecast climate conditions';
    $('soil').previousElementSibling.textContent='Modeled snowmelt (mm)';
    for(const [id,key,color] of [['rain','precipitation_median_mm','#50a5ef'],['snow','modeled_SWE_mm','#7bd9ee'],['soil','modeled_melt_mm','#42e4a8']]){
      await renderVisiblePlot(id,[{x:dates,y:rows.map(r=>r[key]),type:id==='rain'?'bar':'scatter',mode:'lines',marker:{color},line:{color,width:2},hovertemplate:'%{x|%d %b %Y}<br>%{y:.2f}<extra></extra>'}],{...theme,margin:{l:44,r:12,t:8,b:32},xaxis:{...theme.xaxis,type:'date',nticks:5,tickformat:'%d %b',automargin:true},yaxis:{...theme.yaxis,nticks:5,automargin:true,rangemode:'tozero'}});
    }
  }catch(error){
    if(!['overview','forecast'].includes(activeView))return;
    legend.textContent=error.message+' No archived values are shown as current.';
    await renderVisiblePlot('forecast',[],{...theme,annotations:[{text:'Current forecast unavailable',xref:'paper',yref:'paper',x:.5,y:.5,showarrow:false}]});
    for(const id of ['rain','snow','soil'])await renderVisiblePlot(id,[],theme);
  }
}
function renderPublic(v) {
  document.querySelector('.grid').hidden = true;
  document.querySelector('.bar').hidden = true;
  document.querySelector('.panelbottom').hidden = true;
  $('auditPanel').hidden = true;
  $('exportPanel').hidden = true;
  groups.forEach(section => section.hidden = true);
  if (v === 'stations') groups[0].hidden = false;
  const showForecast=staticRelease&&['overview','forecast'].includes(v);
  if(showForecast){groups[2].hidden=false;groups[3].hidden=false;}
  document.querySelector('.layout').hidden = v !== 'stations'&&!showForecast;
  document.querySelector('.layout').classList.toggle('detail',showForecast);
  $('publicNotice').hidden = !availability[v]||showForecast;
  if (availability[v]&&!showForecast) {
    const message = document.createElement('p');
    message.textContent = availability[v];
    $('publicNotice').replaceChildren(message);
  }
  if (v === 'upload') {
    const actions = document.createElement('div');
    actions.className = 'actions extra';
    for (const [extension, label] of [['csv','CSV'],['xlsx','Excel']]) {
      const link = document.createElement('a');
      link.href = staticRelease ? asset('KAHT_daily_upload_template.' + extension) :
        (extension === 'csv' ? '/api/template' : '/api/template.xlsx');
      link.download = '';
      link.textContent = 'Download ' + label + ' template';
      actions.append(link);
    }
    $('publicNotice').append(actions);
  }
  if (showForecast){$('viewDesc').textContent='Weather-driven DT76 research forecast · current UTC day through H7 · no live discharge telemetry';renderPublicForecast();}
  if (v === 'performance') publicPerformance();
}
function updateView() {
  const v = location.hash.slice(1);
  closeExpandedMaps();
  activeView = Object.hasOwn(descriptions, v) ? v : 'overview';
  renderView(activeView);
  document.querySelectorAll('[data-view]').forEach(button => {
    if (button.dataset.view === activeView) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  $('reliefPanel').hidden = activeView !== 'overview';
  $('scenarioPanel').hidden = !workspaceReady || activeView !== 'scenarios';
  if (!workspaceReady) renderPublic(activeView);
  if (activeView === 'stations') loadMap();
  window.scrollTo(0, 0);
}
function view(v) {
  if (location.hash === '#' + v) updateView();
  else location.hash = v;
}
document.querySelectorAll('[data-open]').forEach(button => button.onclick = () => view(button.dataset.open));
window.addEventListener('hashchange', updateView);
async function boot() {
  try {
    if (!staticRelease) {
      const health = await api('/api/health');
      workspaceReady = health.authorized;
      $('accessPanel').hidden = workspaceReady;
    }
    updateView();
    if (workspaceReady) {
      await meta();
      await run();
    }
  } catch (error) { $('busy').textContent = error.message; }
}
boot();
if(staticRelease){setInterval(renderPublicForecast,15*60*1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)renderPublicForecast();});}
