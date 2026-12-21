'use strict';
importScripts('../dt69/vendor/jszip.min.js','../dt69/vendor/papaparse.min.js');
const MB=1024*1024, MAX_FILE=24*MB, MAX_ITEM=24*MB, MAX_EXPANDED=75*MB;
const decoder=new TextDecoder('utf-8',{fatal:true});
const stationNames=['Sira','Morud','Nashtarud'];
const weather=['p','t','swe','melt','sm1','sm3'];
function check(condition,message) {if(!condition)throw Error(message);}
function sha(buffer) {
  return crypto.subtle.digest('SHA-256',buffer).then(bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''));
}
function iso(s) {
  return typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
}
function number(s,label) {
  if(s===undefined||s===null||String(s).trim()==='')return null;
  check(/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(String(s))&&Number.isFinite(Number(s)),'فیلد عددی نامعتبر: '+label+'.');
  return Number(s);
}
function parse(blob,max) {
  const out=Papa.parse(decoder.decode(blob),{header:true,skipEmptyLines:'greedy'});
  check(!out.errors.length&&!Object.keys(out.meta.renamedHeaders??{}).length,'CSV نامعتبر یا نام ستون تکراری.');
  check(out.data.length&&out.data.length<=max,'تعداد سطرهای CSV غیرمنتظره است.');
  return out;
}
function daily(blob) {
  const {data,meta}=parse(blob,60000);
  const long=['date','unit','q',...weather];
  const alias={date:'date',unit:'station',q:'q_m3s',p:'precip_mm',t:'temp_c',swe:'swe_mm',melt:'snowmelt_mm',sm1:'soil1_m3m3',sm3:'soil3_m3m3'};
  const input=long.every(k=>meta.fields.includes(k))?Object.fromEntries(long.map(k=>[k,k])):alias;
  check(long.every(k=>meta.fields.includes(input[k])),'CSV روزانه ایستگاه با واحدهای DT69 یا HydroTwin مورد نیاز است.');
  const keys=new Set();
  return data.map(row=>{
    const x={date:row[input.date],unit:row[input.unit]};
    check(iso(x.date)&&stationNames.includes(x.unit),'تاریخ ISO یا ایستگاه نامعتبر است.');
    const key=x.date+'|'+x.unit;
    check(!keys.has(key),'کلید ایستگاه-تاریخ تکراری.');
    keys.add(key);
    for(const k of ['q',...weather]){
      const v=number(row[input[k]],k);
      if(v!==null)check(k==='t'?(v>=-80&&v<=65):v>=0&&(!/^sm/.test(k)||v<=1),'مقدار خارج از محدوده واحدهای مورد انتظار: '+k+'.');
      x[k]=v;
    }
    return x;
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
function pairRows(blob) {
  const {data,meta}=parse(blob,180000);
  const fields=['model','case','h','issue_date','target_date','observed','median','lo','hi','error'];
  check(fields.every(k=>meta.fields.includes(k)),'ستون‌های زوج آرشیوشده موجود نیستند.');
  const keys=new Set();
  return data.map(r=>{
    const row={model:r.model,case:r.case,h:number(r.h,'h'),issue_date:r.issue_date,target_date:r.target_date};
    check(/^[A-Za-z0-9_-]{1,32}$/.test(row.model)&&/^[A-Za-z0-9_-]{1,32}$/.test(row.case),'نام مدل یا سناریو نامعتبر است.');
    check(iso(row.issue_date)&&iso(row.target_date)&&Number.isInteger(row.h)&&row.h>=1&&row.h<=7&&
      (Date.parse(row.target_date)-Date.parse(row.issue_date))/86400000===row.h,'Invalid issue and target date pair.');
    const key=[row.model,row.case,row.h,row.issue_date].join('|');
    check(!keys.has(key),'زوج پیش‌بینی تکراری.');
    keys.add(key);
    for(const k of ['observed','median','lo','hi','error'])row[k]=number(r[k],k);
    check(row.lo===null||row.hi===null||row.lo<=row.hi,'بازه آرشیوشده وارونه است.');
    return row;
  });
}
function dataReplay(pairs) {
  const byDate={};
  for(const p of pairs) {
    if(p.model==='R11_terminal'&&p.case==='sira0') (byDate[p.issue_date]??=[]).push(p);
  }
  for(const [day,rows] of Object.entries(byDate)){
    if(rows.length!==7||rows.some(r=>r.lo===null||r.hi===null||r.median===null))delete byDate[day];
    else rows.sort((a,b)=>a.h-b.h);
  }
  return Object.keys(byDate).length?byDate:null;
}
function geom(raw) {
  const geo=JSON.parse(decoder.decode(raw));
  check(geo.type==='FeatureCollection'&&Array.isArray(geo.features)&&geo.features.length<=50000,'GeoJSON از نوع FeatureCollection مورد نیاز است.');
  const ref=geo.crs;
  check(!ref||/CRS84|4326/i.test(ref.properties?.name??''),'از مختصات WGS84 استفاده کنید.');
  let count=0;
  function coordinates(c,depth=0) {
    check(Array.isArray(c)&&c.length>0&&depth<7,'مختصات GeoJSON نامعتبر است.');
    if(typeof c[0]==='number'){
      check(c.length>=2&&c.every(Number.isFinite)&&Math.abs(c[0])<=180&&Math.abs(c[1])<=90,'طول یا عرض جغرافیایی نامعتبر است.');
      check(++count<=500000,'هندسه بیش از اندازه بزرگ است.');
    }else c.forEach(v=>coordinates(v,depth+1));
  }
  for(const f of geo.features){
    check(f.type==='Feature','عارضه GeoJSON نامعتبر است.');
    if(f.geometry)coordinates(f.geometry.coordinates);
  }
  return geo.features.length;
}
function terrain(raw) {
  const t=JSON.parse(decoder.decode(raw));
  const x=t.longitude,y=t.latitude,z=t.elevation_m;
  check(t.crs==='EPSG:4326'&&Array.isArray(x)&&Array.isArray(y)&&Array.isArray(z)&&x.length>1&&y.length>1&&x.length*y.length<=160000&&
    x.every((n,i)=>Number.isFinite(n)&&Math.abs(n)<=180&&(!i||n>x[i-1]))&&
    y.every(n=>Number.isFinite(n)&&Math.abs(n)<=90)&&z.length===y.length&&
    z.every(row=>Array.isArray(row)&&row.length===x.length&&row.every(n=>n===null||Number.isFinite(n))),'Invalid WGS84 elevation grid.');
  return {longitude:x,latitude:y,elevation:z};
}
function zipDirectory(buffer) {
  const v=new DataView(buffer),n=v.byteLength;
  let end=-1;
  for(let i=n-22;i>=Math.max(0,n-65557);i--){
    if(v.getUint32(i,true)===0x06054b50&&v.getUint16(i+20,true)===n-i-22){end=i;break;}
  }
  check(end!==-1,'فهرست ZIP نامعتبر است.');
  const length=v.getUint16(end+10,true),cdSize=v.getUint32(end+12,true);
  let offset=v.getUint32(end+16,true), limit=offset+cdSize;
  check(!v.getUint16(end+4,true)&&!v.getUint16(end+6,true)&&length===v.getUint16(end+8,true)&&
    length>0&&length<=128&&limit===end,'Unsupported ZIP structure.');
  const entries=new Map();let total=0;
  for(let i=0;i<length;i++){
    check(offset+46<=limit&&v.getUint32(offset,true)===0x02014b50,'عضو ZIP نامعتبر است.');
    const flags=v.getUint16(offset+8,true),mode=v.getUint16(offset+10,true),size=v.getUint32(offset+24,true),
      compressed=v.getUint32(offset+20,true),nl=v.getUint16(offset+28,true),ex=v.getUint16(offset+30,true),cl=v.getUint16(offset+32,true);
    check(!(flags&1)&&(mode===0||mode===8)&&offset+46+nl+ex+cl<=limit&&size<=MAX_ITEM&&compressed<=n,'عضو ZIP از محدودیت عبور کرده یا از رمزگذاری پشتیبانی‌نشده استفاده می‌کند.');
    const path=decoder.decode(buffer.slice(offset+46,offset+46+nl));
    check(path.length<200&&/^[A-Za-z0-9_.\/-]+$/.test(path)&&!path.startsWith('/')&&
      !path.split('/').some(part=>part==='..'||part==='.')&&!entries.has(path),'Unsafe or duplicate ZIP path.');
    check((total+=size)<=MAX_EXPANDED,'حجم بازشده ZIP بیش از حد مجاز است.');
    entries.set(path,size);offset+=46+nl+ex+cl;
  }
  check(offset===limit,'طول فهرست ZIP مطابقت ندارد.');
  return entries;
}
function boundedRead(file,expected) {
  return new Promise((resolve,reject)=>{
    const stream=file.internalStream('uint8array'),target=new Uint8Array(expected);
    let offset=0;
    stream.on('data',block=>{
      if(offset+block.length>expected){stream.pause();reject(Error('حجم عضو بازشده ZIP از اندازه اعلام‌شده بیشتر است.'));return;}
      target.set(block,offset);offset+=block.length;
    }).on('error',reject).on('end',()=>offset===expected?resolve(target):reject(Error('عضو فشرده ZIP ناقص است.'))).resume();
  });
}
async function archive(buffer) {
  const files=zipDirectory(buffer);
  const zip=await JSZip.loadAsync(buffer);
  const read=path=>{
    const entry=zip.file(path);
    check(entry&&files.has(path),'فایل موردنیاز موجود نیست: '+path+'.');
    return boundedRead(entry,files.get(path));
  };
  const manifest=JSON.parse(decoder.decode(await read('MANIFEST.json')));
  check(manifest&&typeof manifest==='object'&&!Array.isArray(manifest),'فهرست آرشیو نامعتبر است.');
  let verified=0;
  for(const [path,hash] of Object.entries(manifest)){
    check(/^[a-f0-9]{64}$/.test(hash)&&hash===await sha(await read(path)),'یکپارچگی آرشیو برای این فایل تأیید نشد: '+path+'.');
    verified++;
  }
  for(const path of ['metadata.json','private/historical_station_daily.csv','private/r11_outage_forecast_pairs.csv']){
    check(typeof manifest[path]==='string','عضو موردنیاز آرشیو تأییدنشده: '+path+'.');
  }
  const meta=JSON.parse(decoder.decode(await read('metadata.json')));
  check(meta.release==='DT69_HANDOFF','بسته پژوهشی پشتیبانی نمی‌شود.');
  const history=daily(await read('private/historical_station_daily.csv'));
  const pairs=pairRows(await read('private/r11_outage_forecast_pairs.csv'));
  check(history.length===meta.historical_station_rows&&pairs.length===meta.r11_paired_rows&&
    history[0].date===meta.observations_start&&history.at(-1).date===meta.observations_end,
    'Archive rows or dates do not match its metadata.');
  for(const unit of stationNames)check(history.filter(r=>r.unit===unit&&r.q!==null).length===meta.q_counts[unit],'تعداد مقادیر دبی با فراداده آرشیو مطابقت ندارد.');
  const result={daily:history,pairs,replay:dataReplay(pairs)};
  if(manifest['assets/terrain_grid.json']){
    result.terrain=terrain(await read('assets/terrain_grid.json'));

  }
  let features=0;
  for(const path of files.keys())if(path.startsWith('private/gis/')&&path.endsWith('.geojson')){
    features+=geom(await read(path));
  }
  return {result,message:verified+' عضو فهرست تأییدشدۀ آرشیو · '+history.length.toLocaleString('en')+' سطر ایستگاه-روز · '+
    pairs.length.toLocaleString('en')+' archived pairs · '+features+' geometry features validated for WGS84 bounds.'};
}
self.onmessage=async({data:file})=>{
  try {
    check(file instanceof Blob&&file.size>0&&file.size<=MAX_FILE,'فایل پشتیبانی‌شده حداکثر ۲۴ مگابایت را انتخاب کنید.');
    const buffer=await file.arrayBuffer(),digest=await sha(buffer),ext=file.name.split('.').at(-1).toLowerCase();
    let answer;
    if(ext==='zip')answer=await archive(buffer);
    else if(ext==='csv'){
      const rows=daily(buffer);
      answer={result:{daily:rows},message:rows.length.toLocaleString('en')+' سطر ایستگاه-روز اعتبارسنجی شد · '+rows[0].date+' تا '+rows.at(-1).date+'.'};
    }else if(ext==='geojson'){
      answer={result:{geometryValidated:true},message:geom(buffer)+' عارضه GeoJSON اعتبارسنجی شد. همپوشانی نیازمند کنترل مستقل مختصات است.'};
    }else throw Error('ZIP مدل DT69، CSV ایستگاه یا GeoJSON انتخاب کنید.');
    self.postMessage({...answer,message:answer.message+' SHA-256 '+digest});
  }catch(error){self.postMessage({error:true,message:error.message||'ورود داده خصوصی نامعتبر است.'});}
};
