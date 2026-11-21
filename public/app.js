(()=>{
'use strict';
let N=64;
const T=26,CAP=32,BOOSTS=[1,1.5,2,2.5],DAYS=['MON','TUE','WED','THU','FRI','SAT'];
const MONO="'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace";
const SERIF="'Instrument Serif',Georgia,serif";
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAUNCH=RM?.01:1.0;
const $=s=>document.querySelector(s);
const cv=$('#c'),g=cv.getContext('2d'),spk=$('#spark'),sg=spk.getContext('2d');
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,f)=>a+(b-a)*f;
const pad=i=>String(i+1).padStart(2,'0');
const fmt=v=>Math.round(v).toLocaleString('en-US');
const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formatAsOf=s=>new Date(s).toLocaleString('en-GB',{timeZone:'UTC',year:'numeric',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})+' UTC';
const LIVE_CACHE_KEY='cloud-chamber-live-snapshot-v1';
const LIVE_LINEUP_KEY='cloud-chamber-live-lineup-v1';
function creatorName(i,limit){
  const row=demoRoster[i],name=row?row.name:'C-'+pad(i);
  return limit&&name.length>limit?name.slice(0,limit-1)+'…':name;
}
function creatorInfo(i){
  const row=demoRoster[i];
  return row?row.name+' · '+(demoRosterSource==='file'?'FILE':'LIVE')+' START #'+row.position:'C-'+pad(i);
}
function normalizeLiveSnapshot(raw){
  if(!raw||typeof raw!=='object'||!Array.isArray(raw.rows)||typeof raw.asOf!=='string'||!Number.isFinite(Date.parse(raw.asOf)))throw new Error('The public response is missing a valid timestamp or creator list.');
  if(typeof raw.capturedAt!=='string'||!Number.isFinite(Date.parse(raw.capturedAt)))throw new Error('The public response is missing its capture timestamp.');
  const rows=raw.rows.map((r,n)=>{
    if(!r||typeof r.id!=='string'||typeof r.name!=='string'||!Number.isInteger(r.position)||!Number.isInteger(r.delta)||typeof r.isNew!=='boolean')throw new Error('Creator row '+(n+1)+' does not match the public leaderboard schema.');
    return{id:r.id,name:r.name,position:r.position,delta:r.delta,isNew:r.isNew};
  }).sort((a,b)=>a.position-b.position);
  if(!rows.length)throw new Error('The public leaderboard returned no creators.');
  return{asOf:raw.asOf,capturedAt:raw.capturedAt,rows};
}
function parseCsvSnapshot(text){
  const records=[];let row=[],field='',quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){
      if(ch==='"'&&text[i+1]==='"'){field+='"';i++}
      else if(ch==='"')quoted=false;
      else field+=ch;
    }else if(ch==='"'&&field==='')quoted=true;
    else if(ch===','){row.push(field);field=''}
    else if(ch==='\n'||ch==='\r'){
      row.push(field);field='';
      if(row.some(v=>v.trim()))records.push(row);
      row=[];
      if(ch==='\r'&&text[i+1]==='\n')i++;
    }else field+=ch;
  }
  if(quoted)throw new Error('CSV contains an unclosed quoted field.');
  row.push(field);if(row.some(v=>v.trim()))records.push(row);
  if(records.length<2)throw new Error('CSV must contain a header and at least one creator row.');
  const headers=records.shift().map(v=>v.trim());
  const index=Object.fromEntries(headers.map((h,i)=>[h,i]));
  for(const name of['id','name','position','delta','isNew','asOf','capturedAt'])if(index[name]===undefined)throw new Error('CSV is missing the required '+name+' column.');
  const value=(r,key)=>String(r[index[key]]||'').trim();
  const rows=records.map((r,n)=>{
    const position=Number(value(r,'position')),delta=Number(value(r,'delta')),isNew=value(r,'isNew').toLowerCase();
    if(!Number.isInteger(position)||!Number.isInteger(delta)||!['true','false'].includes(isNew))throw new Error('CSV row '+(n+2)+' has an invalid position, delta or isNew value.');
    return{id:value(r,'id'),name:value(r,'name'),position,delta,isNew:isNew==='true'};
  });
  return{asOf:value(records[0],'asOf'),capturedAt:value(records[0],'capturedAt'),rows};
}
async function loadDataFile(file){
  try{
    let raw;
    const text=await file.text();
    if(file.name.toLowerCase().endsWith('.csv'))raw=parseCsvSnapshot(text);
    else{
      raw=JSON.parse(text);
      if(Array.isArray(raw.snapshots)){
        if(!raw.snapshots.length)throw new Error('The JSON file has no snapshots.');
        raw.snapshots.sort((a,b)=>Date.parse(a.asOf)-Date.parse(b.asOf));
        raw=raw.snapshots[raw.snapshots.length-1];
      }
    }
    const snapshot=normalizeLiveSnapshot(raw);
    if(livePhase==='locked'&&liveBaseline){
      if(Date.parse(snapshot.asOf)<=Date.parse(liveBaseline.asOf))throw new Error('This file has no newer snapshot than your locked baseline.');
      liveResult=liveVerdict(liveBaseline,snapshot);
      livePhase='verdict';
    }else{
      livePicks=[];liveBaseline=snapshot;liveResult=null;livePhase='draft';
    }
    liveSnapshot=snapshot;mode='file';liveNextFetch=0;liveLastAttempt=0;
    liveProgress=[];clearPersistedLiveLineup();
    setLiveError('');renderLivePanel();say('FILE LOADED. FILE DATA IS NOT LIVE.');
  }catch(error){
    setLiveError(error&&error.message?error.message:'Unable to read data file.','file');
  }
}
function rankChangeLabel(row){
  if(row.isNew)return'NEW';
  return row.delta>0?'↑'+row.delta:row.delta<0?'↓'+Math.abs(row.delta):'→0';
}
function livePoint(row,G,count){
  const rankProgress=count<2?1:(count-row.position)/(count-1);
  const radius=G.R*(.12+.88*Math.sqrt(clamp(rankProgress,0,1)));
  const bend=clamp(row.delta*.018,-.72,.72);
  return{x:G.vx+radius*Math.cos(bend),y:G.vy-radius*Math.sin(bend)*G.sy,
    cx:G.vx+radius*.52,cy:G.vy-radius*Math.sin(bend)*G.sy*1.7};
}
try{document.fonts&&document.fonts.load&&(document.fonts.load('italic 40px "Instrument Serif"'),document.fonts.load('12px "JetBrains Mono"'),document.fonts.load('bold 12px "JetBrains Mono"'))}catch(e){}

let W=0,H=0,DPR=1,seed=0,monster=false,sim=null,other=null;
let t=0,playing=false,phase='draft',locked=false,picks=[],speed=1,last=0,now=0,bootAt=0;
let lastTick=0,soundOn=false,soundMuted=false,launchAt=-9,shakeAt=-9,justAdded=-1,msgTimer=0,wasDone=false;
let rings=[],pings=[],flashes=[],parts=[],mouse=null,vcache=null,entryCode='';
const shown={tot:0,rows:[]};
let mode='demo',liveSnapshot=null,liveBaseline=null,livePicks=[],livePhase='draft',liveResult=null,liveProgress=[];
let demoRoster=[],demoRosterAsOf='',demoRosterSource='none',pendingDemoSnapshot=null;
let liveErrorText='',liveLastAttempt=0,liveNextFetch=0,liveTimer=0,liveHover=null,liveLoading=false,liveCacheError='',livePersistenceError='';
let snapshotHistory=[],historyLoading=true,historyError='',historyExpanded=false;
const LIVE_URL='https://leaderboard.motion.game/api/leaderboard',UPDATE_MS=4*60*60*1000,UPDATE_GRACE_MS=7*60*1000;

/* ---------- simulation ---------- */
function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let x=Math.imul(a^a>>>15,1|a);x=x+Math.imul(x^x>>>7,61|x)^x;return((x^x>>>14)>>>0)/4294967296}}
function gauss(r){let u=0;while(!u)u=r();return Math.sqrt(-2*Math.log(u))*Math.cos(6.283185307179586*r())}
function build(sd,mon){
  const r=rng(sd),rm=rng(sd^0x9e3779b9);
  const hasRoster=demoRoster.length===N,talent=[],prior=[];
  for(let i=0;i<N;i++){
    const row=hasRoster?demoRoster[i]:null;
    const rankStrength=row?clamp((N+1-row.position)/N,.1,1):1;
    const momentum=row?clamp(row.delta,-20,20):0;
    const k=Math.exp(0.9*gauss(r))*Math.exp(momentum*.018);
    talent.push(k*rankStrength);
    prior.push(row?rankStrength*Math.exp(.12*gauss(r)):k*Math.exp(.5*gauss(r)));
  }
  const ord=[...prior.keys()].sort((a,b)=>prior[b]-prior[a]);
  const stars=new Array(N);
  ord.forEach((id,p)=>{stars[id]=8-Math.floor(p*8/N)});
  const bAt=[],bAmp=[];
  for(let i=0;i<N;i++){bAt.push(r()<0.18?Math.floor(r()*T):-1);bAmp.push(Math.min(40,2+Math.pow(1-r(),-0.625)))}
  let monId=-1,monAt=-1;
  if(mon){monId=Math.floor(rm()*N);monAt=8+Math.floor(rm()*6)}
  const initial=new Float64Array(N);
  if(hasRoster)for(let i=0;i<N;i++)initial[i]=Math.max(.1,N+1-demoRoster[i].position);
  const cum=[initial];
  for(let k=1;k<=T;k++){
    const a=new Float64Array(N),p=cum[k-1];
    for(let i=0;i<N;i++){
      let b=1;
      if(bAt[i]>=0&&k>=bAt[i])b+=bAmp[i]*Math.exp(-(k-bAt[i])/4);
      let v=talent[i]*(0.6+0.8*r())*b;
      if(i===monId&&k>=monAt)v+=60*Math.exp(-(k-monAt)/4)*(0.8+0.4*rm());
      a[i]=p[i]+v;
    }
    cum.push(a);
  }
  const sc=[],rk=[],lead=[-1],hand=[];
  for(let k=0;k<=T;k++){
    const c=cum[k];let mx=0;
    for(let i=0;i<N;i++)if(c[i]>mx)mx=c[i];
    const s=new Float64Array(N);
    for(let i=0;i<N;i++)s[i]=mx?1000*c[i]/mx:0;
    const o=[...s.keys()].sort((a,b)=>s[b]-s[a]);
    const q=new Int16Array(N);
    o.forEach((id,p)=>{q[id]=p+1});
    sc.push(s);rk.push(q);
    if(k>0){lead.push(o[0]);if(o[0]!==lead[k-1])hand.push({k,from:lead[k-1],to:o[0]})}
  }
  const idx=[...Array(N).keys()];
  for(let i=N-1;i>0;i--){const j=Math.floor(r()*(i+1));[idx[i],idx[j]]=[idx[j],idx[i]]}
  const b0=new Float64Array(N);
  idx.forEach((id,p)=>{b0[id]=((p+.5)/N-.5)*2.2});
  const th=[b0];
  for(let k=1;k<=T;k++){
    const a=new Float64Array(N);
    for(let i=0;i<N;i++){
      const dr=k>=2?rk[k-1][i]-rk[k][i]:0;
      a[i]=clamp(th[k-1][i]+0.006*dr,-1.3,1.3);
    }
    th.push(a);
  }
  return{stars,sc,rk,th,lead,hand,monId,monAt};
}
function kfr(tt){const k=Math.min(T,Math.floor(tt));return[k,k>=T?0:tt-k,Math.min(T,k+1)]}
function scoreAt(S,i,tt){const[k,f,k2]=kfr(tt);return lerp(S.sc[k][i],S.sc[k2][i],f)}
function thAt(S,i,tt){const[k,f,k2]=kfr(tt);return lerp(S.th[k][i],S.th[k2][i],f)}
function lineupAt(S,tt){return picks.reduce((a,p)=>a+scoreAt(S,p.i,tt)*p.b,0)}
const starSum=()=>picks.reduce((a,p)=>a+sim.stars[p.i],0);
function tl(tt){
  const m=Math.round((9+4*tt)*60),d=Math.min(5,Math.floor(m/1440)),mm=m%1440;
  return DAYS[d]+' '+String(Math.floor(mm/60)).padStart(2,'0')+':'+String(mm%60).padStart(2,'0');
}

/* ---------- geometry ---------- */
function geo(w,h,exp){
  const mob=!exp&&w<=720,vx=w*(w>720?.09:.05),vy=h*(mob?.34:.5),pan=exp?0:(w>720?310:16);
  const R=Math.max(100,Math.min(w-vx-pan-30,h*1.1));
  return{vx,vy,R,sy:Math.min(1,h*(mob?.22:.42)/(R*.95))};
}
function pos(s,th,G){const r=G.R*Math.sqrt(s/1000);return[G.vx+r*Math.cos(th),G.vy-r*Math.sin(th)*G.sy]}
function dpos(i,G){const r=G.R*(0.14+0.1*sim.stars[i])*.95,th=sim.th[0][i];return[G.vx+r*Math.cos(th),G.vy-r*Math.sin(th)*G.sy]}
function trail(S,i,tt,G){
  const[k,f,k2]=kfr(tt),pts=[[G.vx,G.vy]];
  for(let j=1;j<=k;j++)pts.push(pos(S.sc[j][i],S.th[j][i],G));
  if(f>0)pts.push(pos(lerp(S.sc[k][i],S.sc[k2][i],f),lerp(S.th[k][i],S.th[k2][i],f),G));
  return pts;
}
function head(S,i,tt,G){return pos(scoreAt(S,i,tt),thAt(S,i,tt),G)}
function segDist(px,py,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy;
  let u=l?((px-a[0])*dx+(py-a[1])*dy)/l:0;u=clamp(u,0,1);
  return Math.hypot(px-(a[0]+u*dx),py-(a[1]+u*dy));
}
function nearest(mx,my){
  const G=geo(W,H,false);
  if(phase==='draft'){
    let best=-1,bd=18,bp=null;
    for(let i=0;i<N;i++){const p=dpos(i,G),d=Math.hypot(mx-p[0],my-p[1]);if(d<bd){bd=d;best=i;bp=p}}
    return best<0?null:{i:best,x:bp[0],y:bp[1]};
  }
  if(phase==='live'&&t>0){
    let best=-1,bd=14,be=null;
    for(let i=0;i<N;i++){
      const pts=trail(sim,i,t,G);
      for(let n=1;n<pts.length;n++){const d=segDist(mx,my,pts[n-1],pts[n]);if(d<bd){bd=d;best=i;be=pts[pts.length-1]}}
    }
    return best<0?null:{i:best,x:be[0],y:be[1]};
  }
  return null;
}
function nearestLive(mx,my){
  if(livePhase!=='draft'||!liveSnapshot)return null;
  const G=geo(W,H,false);let best=null,bd=15;
  for(const row of liveSnapshot.rows){
    const p=livePoint(row,G,liveSnapshot.rows.length),d=Math.hypot(mx-p.x,my-p.y);
    if(d<bd){bd=d;best={row,x:p.x,y:p.y}}
  }
  return best;
}

/* ---------- verdict ---------- */
function codeFor(){
  let h=2166136261;
  const s=seed+'|'+monster+'|'+picks.map(p=>p.i+':'+p.b).join(',');
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}
  const c=(h>>>0).toString(36).toUpperCase().padStart(7,'0');
  return(c.slice(0,4)+'-'+c.slice(4,8)).replace(/-$/,'');
}
function optimum(fin,bs){
  const b=[...bs].sort((x,y)=>y-x),order=[...Array(N).keys()].sort((x,y)=>fin[y]-fin[x]);
  const dp=Array.from({length:6},()=>new Float64Array(CAP+1).fill(-1));
  dp[0][0]=0;
  const take=order.map(()=>Array.from({length:6},()=>new Uint8Array(CAP+1)));
  order.forEach((c,n)=>{
    const st=sim.stars[c];
    for(let j=5;j>=1;j--)for(let s=CAP;s>=st;s--){
      const pv=dp[j-1][s-st];
      if(pv<0)continue;
      const v=pv+b[j-1]*fin[c];
      if(v>dp[j][s]){dp[j][s]=v;take[n][j][s]=1}
    }
  });
  let bs_=0,bv=-1;
  for(let s=0;s<=CAP;s++)if(dp[5][s]>bv){bv=dp[5][s];bs_=s}
  const ids=[];let j=5,s=bs_;
  for(let n=order.length-1;n>=0&&j>0;n--){
    if(take[n][j][s]){ids.push(order[n]);s-=sim.stars[order[n]];j--}
  }
  return{v:bv,ids:ids.reverse()};
}
function percentile(fin,bs,mine){
  const r=rng(seed^0x51ed),arr=[...bs];let beat=0,tot=0;
  for(let n=0;n<2000;n++){
    let ids,sum,tries=0;
    do{ids=[];while(ids.length<5){const c=Math.floor(r()*N);if(!ids.includes(c))ids.push(c)}
      sum=ids.reduce((a,c)=>a+sim.stars[c],0)}while(sum>CAP&&++tries<60);
    if(sum>CAP)continue;
    for(let i=4;i>0;i--){const j=Math.floor(r()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]]}
    let sc=0;for(let i=0;i<5;i++)sc+=fin[ids[i]]*arr[i];
    tot++;if(mine>sc)beat++;
  }
  return tot?beat/tot:0;
}
function verdict(){
  if(picks.length!==5)return null;
  const key=seed+'|'+monster+'|'+picks.map(p=>p.i+':'+p.b).join(',');
  if(vcache&&vcache.key===key)return vcache;
  const fin=sim.sc[T],bs=picks.map(p=>p.b);
  const mine=picks.reduce((a,p)=>a+fin[p.i]*p.b,0),opt=optimum(fin,bs);
  const calm=monster?other:sim,mons=monster?sim:other;
  vcache={key,mine,opt:opt.v,optIds:opt.ids,cap:opt.v?mine/opt.v:0,pct:percentile(fin,bs,mine),wd:lineupAt(calm,T)-lineupAt(mons,T)};
  return vcache;
}

/* ---------- audio ---------- */
let AC=null,master=null,noise=null,ambient=null,ambientStopTimer=0;
function audioInit(){
  if(AC)return true;
  try{
    AC=new(window.AudioContext||window.webkitAudioContext)();
    master=AC.createGain();master.gain.value=.44;master.connect(AC.destination);
    noise=AC.createBuffer(1,Math.floor(AC.sampleRate*.16),AC.sampleRate);
    const d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
    return true;
  }catch(e){AC=null;return false}
}
function startAmbient(){
  if(!AC)return;
  clearTimeout(ambientStopTimer);
  if(!ambient){
    const bus=AC.createGain();bus.gain.value=.0001;bus.connect(master);
    const filter=AC.createBiquadFilter();filter.type='lowpass';filter.frequency.value=1050;filter.Q.value=.55;filter.connect(bus);
    const sources=[];
    [[220,.22],[261.63,.14],[329.63,.07]].forEach(([frequency,volume])=>{
      const osc=AC.createOscillator(),gain=AC.createGain();
      osc.type='sine';osc.frequency.value=frequency;gain.gain.value=volume;
      osc.connect(gain);gain.connect(filter);osc.start();sources.push(osc);
    });
    const drift=AC.createOscillator(),depth=AC.createGain();
    drift.frequency.value=.045;depth.gain.value=85;drift.connect(depth);depth.connect(filter.frequency);drift.start();sources.push(drift);
    ambient={bus,filter,sources};
  }
  const at=AC.currentTime;
  ambient.bus.gain.cancelScheduledValues(at);
  ambient.bus.gain.setTargetAtTime(.5,at,1.6);
}
function stopAmbient(){
  if(!AC||!ambient)return;
  const fading=ambient,at=AC.currentTime;
  fading.bus.gain.cancelScheduledValues(at);
  fading.bus.gain.setTargetAtTime(.0001,at,.8);
  clearTimeout(ambientStopTimer);
  ambientStopTimer=setTimeout(()=>{
    if(soundOn||ambient!==fading)return;
    fading.sources.forEach(source=>{source.stop();source.disconnect()});
    fading.filter.disconnect();fading.bus.disconnect();
    ambient=null;ambientStopTimer=0;
  },3500);
}
function syncSoundButton(){
  el.snd.textContent='Sound: '+(soundOn?'on':soundMuted?'off':'tap to start');
  el.snd.classList.toggle('on',soundOn);
  el.snd.setAttribute('aria-pressed',String(soundOn));
}
function requestSound(withCue){
  if(soundMuted)return;
  if(!audioInit()){
    soundMuted=true;el.snd.textContent='Sound: unavailable';el.snd.classList.remove('on');el.snd.setAttribute('aria-pressed','false');
    return;
  }
  el.snd.textContent='Sound: starting...';
  const start=()=>{
    if(soundMuted)return;
    soundOn=true;startAmbient();
    if(withCue)tone(392,523.25,.42,.16);
    syncSoundButton();
  };
  const blocked=()=>{
    if(soundMuted)return;
    soundOn=false;el.snd.textContent='Sound: tap to start';el.snd.classList.remove('on');el.snd.setAttribute('aria-pressed','false');
  };
  if(AC.state==='running')start();
  else AC.resume().then(start,blocked);
}
function autoStartSound(){
  if(soundOn){
    if(AC&&AC.state!=='running')AC.resume().then(()=>{},()=>{soundOn=false;syncSoundButton()});
    return;
  }
  if(!soundMuted)requestSound(false);
}
function unlockSoundOnGesture(e){
  if(e.type==='keydown'&&e.key.toLowerCase()==='s')return;
  if(e.target&&e.target.closest&&e.target.closest('#snd'))return;
  autoStartSound();
}
function click(at,vol){
  if(!AC)return;
  const s=AC.createBufferSource();s.buffer=noise;
  const lp=AC.createBiquadFilter();lp.type='lowpass';lp.frequency.value=1050+Math.random()*750;lp.Q.value=.65;
  const gn=AC.createGain();gn.gain.setValueAtTime(.0001,at);gn.gain.linearRampToValueAtTime(Math.min(vol*.12,.07),at+.008);gn.gain.exponentialRampToValueAtTime(.0001,at+.13);
  s.connect(lp);lp.connect(gn);gn.connect(master);s.start(at);s.stop(at+.15);
}
function sTick(n){if(!soundOn||!AC)return;const b=AC.currentTime;for(let i=0;i<n;i++)click(b+Math.random()*.4,.12+Math.random()*.3)}
function tone(f0,f1,dur,vol,type){
  if(!soundOn||!AC)return;
  const o=AC.createOscillator(),gn=AC.createGain(),b=AC.currentTime;
  o.type=type||'sine';o.frequency.setValueAtTime(f0,b);o.frequency.exponentialRampToValueAtTime(f1,b+dur);
  gn.gain.setValueAtTime(.0001,b);gn.gain.linearRampToValueAtTime(Math.min(vol*.16,.12),b+.025);gn.gain.exponentialRampToValueAtTime(.0001,b+dur);
  o.connect(gn);gn.connect(master);o.start(b);o.stop(b+dur+.05);
}
const boom=()=>tone(95,32,.7,.7);
const bell=()=>{tone(880,870,.9,.18);tone(1320,1300,.7,.1)};
const blip=()=>{if(soundOn&&AC)click(AC.currentTime,.5)};

/* ---------- drawing ---------- */
function drawStarRings(x,G,a){
  x.font='10px '+MONO;x.textBaseline='bottom';
  for(const s of[2,4,6,8]){
    const r=G.R*(0.14+0.1*s)*.95;
    x.beginPath();x.setLineDash([2,6]);x.strokeStyle='rgba(233,230,223,'+.14*a+')';x.lineWidth=1;
    x.ellipse(G.vx,G.vy,r,r*G.sy,0,-1.3,1.3);x.stroke();
    x.setLineDash([]);x.fillStyle='rgba(233,230,223,'+.45*a+')';
    x.fillText('★'+s,G.vx+r*Math.cos(1.3)+5,G.vy-r*Math.sin(1.3)*G.sy);
  }
}
function drawScoreRings(x,G){
  x.font='10px '+MONO;x.textBaseline='bottom';
  for(const v of[25,100,250,500,1000]){
    const r=G.R*Math.sqrt(v/1000);
    x.beginPath();x.setLineDash([2,6]);x.strokeStyle='rgba(233,230,223,.14)';x.lineWidth=1;
    x.ellipse(G.vx,G.vy,r,r*G.sy,0,-1.3,1.3);x.stroke();
    x.setLineDash([]);x.fillStyle='rgba(233,230,223,.4)';
    x.fillText(String(v),G.vx+r*Math.cos(1.3)+5,G.vy-r*Math.sin(1.3)*G.sy);
  }
}
function vertex(x,G){
  x.strokeStyle='rgba(233,230,223,.7)';x.lineWidth=1;x.beginPath();
  x.moveTo(G.vx-8,G.vy);x.lineTo(G.vx+8,G.vy);x.moveTo(G.vx,G.vy-8);x.lineTo(G.vx,G.vy+8);x.stroke();
}
function dots(x,G,ease,o){
  const sel=new Set(picks.map(p=>p.i)),order=[...Array(N).keys()].sort((a,b)=>sel.has(a)-sel.has(b));
  x.textBaseline='middle';
  for(const i of order){
    const p=dpos(i,G);let px=p[0],py=p[1];
    if(ease){px=lerp(px,G.vx,ease);py=lerp(py,G.vy,ease);
      x.beginPath();x.strokeStyle='rgba(233,230,223,.1)';x.moveTo(p[0],p[1]);x.lineTo(px,py);x.stroke()}
    const ap=(RM||o.exp)?1:clamp((now-bootAt-i*.012)/.5,0,1),isel=sel.has(i),st=sim.stars[i];
    x.beginPath();x.arc(px,py,isel?5:1.8+st*.32,0,6.2832);
    x.fillStyle=isel?'rgba(255,74,43,'+ap+')':'rgba(233,230,223,'+(.28+.07*st)*ap+')';x.fill();
    if(isel){x.beginPath();x.arc(px,py,9,0,6.2832);x.strokeStyle='rgba(255,74,43,.5)';x.lineWidth=1;x.stroke()}
  }
  if(!ease){
    x.font='bold 11px '+MONO;x.fillStyle='#ff4a2b';
    for(const p of picks){const q=dpos(p.i,G);x.fillText(creatorName(p.i,12)+' ★'+sim.stars[p.i]+' ×'+p.b,q[0]+12,q[1])}
  }
}
function drawDraft(x,G,o){drawStarRings(x,G,1);vertex(x,G);dots(x,G,0,o)}
function drawLaunch(x,G,o){
  const p=clamp((now-launchAt)/LAUNCH,0,1),e=p*p*(3-2*p);
  drawStarRings(x,G,1-e);vertex(x,G);dots(x,G,e,o);
}
function drawLive(x,G,tt,o){
  const S=sim,[k]=kfr(tt),sel=new Map(picks.map(p=>[p.i,p]));
  drawScoreRings(x,G);vertex(x,G);
  /* ghosts: same picks in the other world */
  if(picks.length&&tt>0){
    for(const p of picks){
      const pts=trail(other,p.i,tt,G);
      if(pts.length>1){
        x.beginPath();x.moveTo(pts[0][0],pts[0][1]);for(let n=1;n<pts.length;n++)x.lineTo(pts[n][0],pts[n][1]);
        x.setLineDash([1,5]);x.strokeStyle='rgba(233,230,223,.45)';x.lineWidth=1.2;x.stroke();x.setLineDash([]);
        const e=pts[pts.length-1],a=head(S,p.i,tt,G);
        if(Math.hypot(e[0]-a[0],e[1]-a[1])>3){
          x.beginPath();x.moveTo(a[0],a[1]);x.lineTo(e[0],e[1]);x.setLineDash([3,4]);
          x.strokeStyle='rgba(255,74,43,.5)';x.lineWidth=1;x.stroke();x.setLineDash([]);
        }
        x.beginPath();x.arc(e[0],e[1],4.5,0,6.2832);x.strokeStyle='rgba(233,230,223,.7)';x.lineWidth=1.2;x.stroke();
      }
    }
  }
  const order=[...Array(N).keys()].sort((a,b)=>(sel.has(a)-sel.has(b))||(S.sc[k][a]-S.sc[k][b]));
  const topc=[...Array(N).keys()].sort((a,b)=>S.sc[k][b]-S.sc[k][a]).slice(0,3);
  const heads=[],flow=(o.exp||RM)?0:-((now*11)%6.1);
  x.lineJoin='round';x.lineCap='round';
  for(const i of order){
    const hot=sel.has(i),cur=scoreAt(S,i,tt),pts=trail(S,i,tt,G);
    if(pts.length<2)continue;
    x.beginPath();x.moveTo(pts[0][0],pts[0][1]);for(let n=1;n<pts.length;n++)x.lineTo(pts[n][0],pts[n][1]);
    const a=hot?1:.1+.55*Math.sqrt(cur/1000),col=hot?'255,74,43':'233,230,223',hv=o.ret&&o.ret.i===i;
    x.setLineDash([]);x.strokeStyle='rgba('+col+','+(a*.28)+')';x.lineWidth=hot?1.4:.8;x.stroke();
    x.setLineDash([.1,6]);x.lineDashOffset=flow;
    x.strokeStyle=hv?'rgba(255,255,255,1)':'rgba('+col+','+a+')';x.lineWidth=hot?3:(hv?3.5:2);x.stroke();
    x.setLineDash([]);x.lineDashOffset=0;
    const e=pts[pts.length-1];
    x.beginPath();x.arc(e[0],e[1],hot?4:2.4,0,6.2832);x.fillStyle='rgba('+col+','+Math.min(1,a+.2)+')';x.fill();
    if(hot||topc.includes(i))heads.push([i,e,hot,cur]);
  }
  x.textBaseline='middle';
  const edge=G.vx+G.R*1.02,labeled=new Set(heads.map(h=>h[0]));
  heads.sort((a,b)=>a[1][1]-b[1][1]);
  let prevY=-99;
  for(const[i,e,hot,cur]of heads){
    const p=sel.get(i),txt=creatorName(i,12)+' ★'+S.stars[i]+(hot?' ×'+p.b:'')+'  '+Math.round(cur*(hot?p.b:1));
    x.font=(hot?'bold ':'')+'11px '+MONO;
    const tw=x.measureText(txt).width,flip=e[0]+9+tw>edge+60,ly=Math.max(e[1]-1,prevY+13);
    prevY=ly;
    if(Math.abs(ly-(e[1]-1))>3){x.strokeStyle='rgba(233,230,223,.18)';x.lineWidth=1;x.beginPath();x.moveTo(e[0],e[1]);x.lineTo(flip?e[0]-9:e[0]+9,ly);x.stroke()}
    x.fillStyle=hot?'#ff4a2b':'rgba(233,230,223,.8)';
    x.textAlign=flip?'right':'left';x.fillText(txt,flip?e[0]-9:e[0]+9,ly);x.textAlign='left';
  }
  if(o.v){
    x.font='bold 10px '+MONO;
    for(const i of o.v.optIds){
      if(sel.has(i))continue;
      const e=head(S,i,tt,G);
      x.strokeStyle='#e9e6df';x.lineWidth=1.2;x.beginPath();
      x.moveTo(e[0],e[1]-7);x.lineTo(e[0]+7,e[1]);x.lineTo(e[0],e[1]+7);x.lineTo(e[0]-7,e[1]);x.closePath();x.stroke();
      if(!labeled.has(i)){x.fillStyle='#e9e6df';x.fillText(creatorName(i,12)+' ★'+S.stars[i]+'  OPTIMUM',e[0]+12,e[1])}
    }
  }
}
function drawRankPhoto(x,G,o,w=W,h=H){
  const rows=liveSnapshot?liveSnapshot.rows:[],count=rows.length,selected=new Set(livePicks);
  x.fillStyle='#07080a';x.fillRect(0,0,w,h);
  x.font='10px '+MONO;x.textBaseline='bottom';x.fillStyle='rgba(233,230,223,.42)';
  for(const rank of [...new Set([1,Math.ceil(count/2),count])]){
    if(!rank)continue;
    const p=livePoint({position:rank,delta:0},G,count);
    const radius=Math.hypot(p.x-G.vx,(p.y-G.vy)/Math.max(.01,G.sy));
    x.beginPath();x.setLineDash([2,6]);x.strokeStyle='rgba(233,230,223,.13)';x.lineWidth=1;
    x.ellipse(G.vx,G.vy,radius,radius*G.sy,0,-1.3,1.3);x.stroke();x.setLineDash([]);
    x.fillText('#'+rank,G.vx+radius*Math.cos(1.3)+5,G.vy-radius*Math.sin(1.3)*G.sy);
  }
  vertex(x,G);
  const labels=[];
  for(const row of rows){
    const p=livePoint(row,G,count),hot=selected.has(row.id),hover=o.ret&&o.ret.id===row.id;
    x.beginPath();x.moveTo(G.vx,G.vy);x.quadraticCurveTo(p.cx,p.cy,p.x,p.y);
    x.strokeStyle=hot?'rgba(255,74,43,.75)':hover?'rgba(233,230,223,.8)':'rgba(233,230,223,.18)';
    x.lineWidth=hot?1.8:1;x.stroke();
    x.beginPath();x.arc(p.x,p.y,hot?4.5:2.4,0,6.2832);
    x.fillStyle=hot?'#ff4a2b':row.position===1?'#e9e6df':'rgba(233,230,223,.7)';x.fill();
    if(hot||row.position<=3||hover)labels.push({row,p,hot});
  }
  x.font='10px '+MONO;x.textBaseline='middle';
  labels.sort((a,b)=>a.p.y-b.p.y);
  let prevY=-999;
  for(const item of labels){
    const {row,p,hot}=item,name=row.name.length>24?row.name.slice(0,22)+'…':row.name;
    const text='#'+row.position+' '+name+' '+rankChangeLabel(row),y=Math.max(p.y,prevY+13);
    prevY=y;x.fillStyle=hot?'#ff4a2b':'rgba(233,230,223,.82)';
    x.fillText(text,p.x+8,y);
  }
  if(o.ret)drawReticle(x,w,o.ret);
  x.fillStyle='#8d8a83';x.font='10px '+MONO;x.textBaseline='alphabetic';
  x.fillText('RANK PHOTO · RADIUS = CURRENT RANK · BEND = RANK CHANGE (↑ = IMPROVED)',24,h-18);
}
function drawFx(x,G,o){
  for(const r of rings){
    const dur=r.c==='t'?1.0:1.7,p=(now-r.b)/dur;if(p<0||p>1)continue;
    const rad=G.R*(.04+p*1.0),al=Math.pow(1-p,2)*(r.c==='m'?.75:r.c==='l'?.5:.2);
    x.beginPath();x.ellipse(G.vx,G.vy,rad,rad*G.sy,0,-1.3,1.3);
    x.strokeStyle=(r.c==='m'?'rgba(255,74,43,':'rgba(233,230,223,')+al+')';x.lineWidth=r.c==='t'?1:2;x.stroke();
  }
  for(const p of pings){
    const q=(now-p.b)/.5;if(q<0||q>1)continue;
    x.beginPath();x.arc(p.x,p.y,6+q*26,0,6.2832);
    x.strokeStyle=(p.hot?'rgba(255,74,43,':'rgba(233,230,223,')+(1-q)*.8+')';x.lineWidth=1.5;x.stroke();
  }
  for(const f of flashes){
    const a=(now-f.b)/1.5;if(a<0||a>1)continue;
    const e=head(sim,f.i,t,G),rad=26-14*Math.min(1,a*3);
    x.beginPath();x.arc(e[0],e[1],rad,0,6.2832);x.setLineDash([4,4]);x.strokeStyle='rgba(255,74,43,'+(1-a)+')';x.lineWidth=1.5;x.stroke();x.setLineDash([]);
    x.fillStyle='rgba(255,74,43,'+(1-a)+')';x.font='bold 10px '+MONO;x.textBaseline='bottom';
    x.fillText('NEW DENOMINATOR',e[0]-40,e[1]-rad-4);
  }
  for(const p of parts){x.fillStyle=(p.hot?'rgba(255,74,43,':'rgba(233,230,223,')+clamp(p.life,0,1)*.8+')';x.fillRect(p.x,p.y,1.6,1.6)}
}
function drawReticle(x,w,r){
  x.save();x.setLineDash([]);x.strokeStyle='#ff4a2b';x.lineWidth=1.2;
  x.beginPath();x.arc(r.x,r.y,11,0,6.2832);x.stroke();
  x.beginPath();for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){x.moveTo(r.x+dx*11,r.y+dy*11);x.lineTo(r.x+dx*18,r.y+dy*18)}x.stroke();
  x.font='11px '+MONO;x.textBaseline='middle';
  const tw=x.measureText(r.txt).width+12,fl=r.x+22+tw>w-8,bx=fl?r.x-22-tw:r.x+22,by=r.y-26;
  x.fillStyle='rgba(7,8,10,.85)';x.fillRect(bx,by-9,tw,18);
  x.strokeStyle='#2b2c30';x.strokeRect(bx+.5,by-8.5,tw-1,17);
  x.fillStyle='#e9e6df';x.fillText(r.txt,bx+6,by);x.restore();
}
function drawPlate(x,w,h,o){
  const v=o.v;
  x.textBaseline='alphabetic';x.fillStyle='#e9e6df';
  x.font='italic 52px '+SERIF;x.fillText('Cloud / Chamber',28,64);
  x.font='12px '+MONO;x.fillStyle='#8d8a83';
  x.fillText('SIMULATED WEEK '+seed.toString(36).toUpperCase()+(monster?'  ·  MONSTER LOOSE':'  ·  CALM')+'   ENTRY '+(entryCode||'------'),30,88);
  const top=sim.lead[T];x.fillText('SIM DENOMINATOR  '+creatorName(top,18)+' = 1000',30,106);
  if(sim.monId>=0){x.fillStyle='#ff4a2b';x.fillText(creatorName(sim.monId,18)+' WENT NUCLEAR AT '+tl(sim.monAt),30,124)}
  const base=h-34-picks.length*20;
  x.font='bold 13px '+MONO;x.fillStyle='#e9e6df';
  x.fillText('LINEUP '+fmt(lineupAt(sim,T))+'   STARS '+starSum()+'/'+CAP,30,base-8);
  x.font='12px '+MONO;
  picks.forEach((p,n)=>{x.fillStyle='#ff4a2b';
    x.fillText(creatorName(p.i,16)+'  ★'+sim.stars[p.i]+'  ×'+p.b+'   '+fmt(scoreAt(sim,p.i,T)*p.b),30,base+n*20+14)});
  if(v){
    x.textAlign='right';x.fillStyle='#e9e6df';x.font='bold 40px '+MONO;
    x.fillText(Math.round(v.cap*100)+'%',w-30,h-96);
    x.font='12px '+MONO;x.fillStyle='#8d8a83';
    x.fillText('OF THE HINDSIGHT OPTIMUM ('+fmt(v.opt)+')',w-30,h-76);
    x.fillText('BEAT '+Math.round(v.pct*100)+'% OF 2,000 RANDOM LINEUPS',w-30,h-58);
    x.fillStyle=v.wd>0?'#ff4a2b':'#8d8a83';
    x.fillText((monster?'MONSTER TAX ':'MONSTER EXPOSURE ')+(v.wd>0?'−':'+')+fmt(Math.abs(v.wd)),w-30,h-40);
    x.textAlign='left';
  }
  x.fillStyle='#8d8a83';x.font='10px '+MONO;x.textAlign='right';
  const source=demoRosterSource==='live'?'LIVE ROSTER AS OF '+formatAsOf(demoRosterAsOf):demoRosterSource==='file'?'FILE ROSTER · NOT LIVE':'SIMULATED ROSTER';
  x.fillText('DEMO · '+source+' · SIMULATED PLAY · ASSUMED CAP 32 / 1–8 STARS / 1–2.5× BOOSTS · UNOFFICIAL FAN TOOL · MOTION.GAME / DOCS.MOTION.GAME',w-30,h-14);x.textAlign='left';
}
function render(x,w,h,exp,tt,ph,o){
  o=o||{};o.exp=exp;
  const G=geo(w,h,exp);
  x.save();x.setLineDash([]);x.fillStyle='#07080a';x.fillRect(0,0,w,h);x.textAlign='left';
  if(ph==='draft')drawDraft(x,G,o);
  else if(ph==='launch')drawLaunch(x,G,o);
  else drawLive(x,G,tt,o);
  if(!exp)drawFx(x,G,o);
  if(o.ret)drawReticle(x,w,o.ret);
  if(exp)drawPlate(x,w,h,o);
  x.restore();
}

/* ---------- DOM ---------- */
const el={panel:$('#panel'),rows:$('#rows'),ph:$('#ph'),cnt:$('#cnt'),tot:$('#tot'),stars:$('#stars'),ceil:$('#ceil'),entry:$('#entry'),seal:$('#seal'),
 code:$('#code'),lock:$('#lock'),watch:$('#watch'),live:$('#live'),tax:$('#taxline'),dlog:$('#dlog'),dcount:$('#dcount'),
 verdict:$('#verdict'),l1:$('#l1'),l2:$('#l2'),l3:$('#l3'),msg:$('#msg'),bar:$('#bar'),range:$('#range'),play:$('#play'),when:$('#when'),
 mon:$('#mon'),snd:$('#snd'),spd:$('#spd'),mode:$('#mode'),refresh:$('#refresh'),loadFile:$('#loadFile'),dataFile:$('#dataFile'),badge:$('#modeBadge'),error:$('#liveError'),
 metric:$('#metric'),budgetLabel:$('#budgetLabel'),ceilingLabel:$('#ceilingLabel'),liveChooser:$('#liveChooser'),
 liveCandidates:$('#liveCandidates'),liveSearch:$('#liveSearch'),chooserTitle:$('#chooserTitle'),chooserMeta:$('#chooserMeta'),
 newWeek:$('#new'),share:$('#share'),save:$('#save'),note:$('#note'),historyCount:$('#historyCount'),
 historyToggle:$('#historyToggle'),historyRefresh:$('#historyRefresh'),historyStatus:$('#historyStatus'),historyBody:$('#historyBody')};
function setText(e,s){if(e._s!==s){e._s=s;e.textContent=s}}
function renderSnapshotHistory(){
  const count=snapshotHistory.length,latest=snapshotHistory[count-1];
  el.historyCount.textContent=historyError?'ERROR':count+' '+(count===1?'SNAPSHOT':'SNAPSHOTS');
  el.historyToggle.disabled=historyLoading||!!historyError||!count;
  el.historyToggle.textContent=historyError?'Archive unavailable':!count?'No snapshots yet':historyExpanded?'Hide snapshots':'Show recent snapshots';
  el.historyToggle.setAttribute('aria-expanded',String(historyExpanded));
  el.historyRefresh.disabled=historyLoading;
  el.historyStatus.textContent=historyLoading?'Checking collected snapshots…':
    historyError?'Archive unavailable: '+historyError:
    latest?'Latest: '+formatAsOf(latest.asOf)+' · '+latest.rows.length+' creators':
    'No snapshots collected yet.';
  el.historyBody.hidden=historyLoading||!!historyError||!historyExpanded||!count;
  if(el.historyBody.hidden)return;
  const recent=snapshotHistory.slice(-6).reverse();
  const older=count>recent.length?'<div class="hint">Showing the 6 most recent of '+count+' snapshots.</div>':'';
  const entries=recent.map(snapshot=>
    '<details class="archive-snapshot"><summary><span>'+escapeHtml(formatAsOf(snapshot.asOf))+'</span><b>'+snapshot.rows.length+' CREATORS</b></summary>'+
    '<div class="archive-capture">SOURCE CAPTURED '+escapeHtml(formatAsOf(snapshot.capturedAt))+'</div>'+
    '<div class="archive-rows">'+snapshot.rows.map(row=>
      '<div class="archive-row"><span>#'+row.position+'</span><span class="name" title="'+escapeHtml(row.name)+'">'+escapeHtml(row.name)+'</span><span>'+escapeHtml(rankChangeLabel(row))+'</span></div>'
    ).join('')+'</div></details>'
  ).join('');
  el.historyBody.innerHTML=older+entries+'<a href="/api/history" target="_blank" rel="noopener">Open full JSON archive</a>';
}
async function fetchSnapshotHistory(){
  historyLoading=true;renderSnapshotHistory();
  try{
    const response=await fetch('/api/history',{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('Snapshot history returned HTTP '+response.status+'.');
    const data=await response.json();
    if(!data||!Array.isArray(data.snapshots))throw new Error('Snapshot history response does not contain a snapshots list.');
    snapshotHistory=data.snapshots.map(normalizeLiveSnapshot).sort((a,b)=>Date.parse(a.asOf)-Date.parse(b.asOf));
    historyError='';
  }catch(error){
    historyError=error&&error.message?error.message:'Unable to load snapshot history.';
  }finally{
    historyLoading=false;
    if(livePhase==='locked'){
      updateLockedProgress(snapshotHistory);
      if(mode==='live')renderLivePanel();
    }
    renderSnapshotHistory();
  }
}
function nextLiveFetchAt(asOf){
  return Date.parse(asOf)+UPDATE_MS+UPDATE_GRACE_MS;
}
function configureDemoRoster(snapshot,source){
  demoRoster=snapshot.rows.slice().sort((a,b)=>a.position-b.position);
  demoRosterAsOf=snapshot.asOf;demoRosterSource=source;N=demoRoster.length;
}
function applyDemoRoster(snapshot,source){
  configureDemoRoster(snapshot,source);pendingDemoSnapshot=null;mode='demo';resetWeek(false);
}
function loadCachedSnapshot(){
  try{
    const raw=localStorage.getItem(LIVE_CACHE_KEY);
    if(!raw)return false;
    const cached=JSON.parse(raw);
    const attempted=Number(cached.lastAttempt);
    if(Number.isFinite(attempted)&&attempted>0)liveLastAttempt=attempted;
    if(cached.snapshot){
      liveSnapshot=normalizeLiveSnapshot(cached.snapshot);
      if(!liveLastAttempt)liveLastAttempt=Date.parse(liveSnapshot.capturedAt);
      liveNextFetch=Math.max(nextLiveFetchAt(liveSnapshot.asOf),liveLastAttempt+UPDATE_MS);
      configureDemoRoster(liveSnapshot,'live');
    }else if(liveLastAttempt)liveNextFetch=liveLastAttempt+UPDATE_MS;
    return!!liveSnapshot;
  }catch(error){
    liveCacheError='Saved leaderboard cache could not be read; requesting a fresh public snapshot.';
    return false;
  }
}
function saveCachedSnapshot(snapshot,attemptedAt){
  try{
    localStorage.setItem(LIVE_CACHE_KEY,JSON.stringify({snapshot,lastAttempt:attemptedAt}));
    liveCacheError='';
  }catch(error){
    liveCacheError='Browser storage is unavailable; the live roster may need to reload next visit.';
  }
}
function persistLiveLineup(){
  try{
    if(livePhase!=='locked'||!liveBaseline||livePicks.length!==5){
      localStorage.removeItem(LIVE_LINEUP_KEY);
      livePersistenceError='';
      return;
    }
    localStorage.setItem(LIVE_LINEUP_KEY,JSON.stringify({
      version:1,baseline:liveBaseline,picks:livePicks,progress:liveProgress
    }));
    livePersistenceError='';
  }catch(error){
    livePersistenceError='Your locked picks could not be saved in this browser.';
  }
}
function restoreLiveLineup(){
  try{
    const raw=localStorage.getItem(LIVE_LINEUP_KEY);
    if(!raw)return false;
    const saved=JSON.parse(raw);
    if(!saved||saved.version!==1||!Array.isArray(saved.picks))throw new Error('Saved lineup format is invalid.');
    liveBaseline=normalizeLiveSnapshot(saved.baseline);
    livePicks=Array.from(new Set(saved.picks.filter(id=>typeof id==='string')));
    if(livePicks.length!==5||livePicks.some(id=>!liveBaseline.rows.some(row=>row.id===id)))
      throw new Error('Saved lineup does not contain five valid creators.');
    liveProgress=(Array.isArray(saved.progress)?saved.progress:[]).filter(item=>
      item&&typeof item.asOf==='string'&&Number.isFinite(Date.parse(item.asOf))&&Array.isArray(item.rows)
    ).map(item=>({
      asOf:item.asOf,
      rows:item.rows.filter(row=>row&&typeof row.id==='string'&&typeof row.name==='string'&&
        (row.position===null||Number.isInteger(row.position))&&
        (row.delta===null||Number.isInteger(row.delta))
      ).map(row=>({id:row.id,name:row.name,position:row.position,delta:row.delta,isNew:row.isNew===true}))
    })).filter(item=>Date.parse(item.asOf)>Date.parse(liveBaseline.asOf));
    if(!liveSnapshot||Date.parse(liveSnapshot.asOf)<Date.parse(liveBaseline.asOf))liveSnapshot=liveBaseline;
    if(!liveLastAttempt)liveLastAttempt=Date.parse(liveSnapshot.capturedAt);
    liveNextFetch=Math.max(liveNextFetch,nextLiveFetchAt(liveSnapshot.asOf),liveLastAttempt+UPDATE_MS);
    livePhase='locked';liveResult=null;mode='live';
    return true;
  }catch(error){
    liveBaseline=null;livePicks=[];liveProgress=[];livePhase='draft';
    livePersistenceError='Saved LIVE picks could not be restored. Start a new draft.';
    return false;
  }
}
function clearPersistedLiveLineup(){
  liveProgress=[];
  try{
    localStorage.removeItem(LIVE_LINEUP_KEY);
    livePersistenceError='';
  }catch(error){
    livePersistenceError='The previous locked picks could not be cleared from this browser.';
  }
}
function summarizeLiveProgress(snapshot){
  const current=new Map(snapshot.rows.map(row=>[row.id,row]));
  const baseline=new Map(liveBaseline.rows.map(row=>[row.id,row]));
  return{
    asOf:snapshot.asOf,
    rows:livePicks.map(id=>{
      const row=current.get(id),start=baseline.get(id);
      return{id,name:row?row.name:start?start.name:id,position:row?row.position:null,
        delta:row?row.delta:null,isNew:row?row.isNew:false};
    })
  };
}
function updateLockedProgress(snapshots){
  if(livePhase!=='locked'||!liveBaseline)return;
  const afterBaseline=(snapshots||[]).filter(snapshot=>snapshot&&
    Date.parse(snapshot.asOf)>Date.parse(liveBaseline.asOf));
  if(liveSnapshot&&Date.parse(liveSnapshot.asOf)>Date.parse(liveBaseline.asOf))afterBaseline.push(liveSnapshot);
  const unique=new Map(afterBaseline.map(snapshot=>[snapshot.asOf,snapshot]));
  const ordered=Array.from(unique.values()).sort((a,b)=>Date.parse(a.asOf)-Date.parse(b.asOf));
  const progressByDate=new Map(liveProgress.map(item=>[item.asOf,item]));
  ordered.forEach(snapshot=>progressByDate.set(snapshot.asOf,summarizeLiveProgress(snapshot)));
  liveProgress=Array.from(progressByDate.values())
    .filter(item=>Date.parse(item.asOf)>Date.parse(liveBaseline.asOf))
    .sort((a,b)=>Date.parse(a.asOf)-Date.parse(b.asOf)).slice(-30);
  const latest=ordered[ordered.length-1];
  if(latest){
    if(!liveSnapshot||Date.parse(latest.asOf)>Date.parse(liveSnapshot.asOf)){
      liveSnapshot=latest;
      saveCachedSnapshot(latest,liveLastAttempt);
    }
    liveResult=liveVerdict(liveBaseline,latest);
    liveNextFetch=Math.max(liveNextFetch,nextLiveFetchAt(latest.asOf),liveLastAttempt+UPDATE_MS);
  }
  persistLiveLineup();
}
function setLiveError(message,source='live'){
  liveErrorText=message||'';
  el.error.hidden=!liveErrorText;
  const state=liveSnapshot&&mode==='live'?'The last LIVE snapshot remains visible; no simulated data replaced it.':
    liveSnapshot&&mode==='file'?'The current imported file remains visible.':
    demoRoster.length?'The cached demo roster remains visible; its play is simulated.':'DEMO remains simulated without a live roster.';
  el.error.textContent=liveErrorText?(source==='file'?'DATA FILE ERROR — ':'LIVE DATA ERROR — ')+liveErrorText+' '+state:'';
}
function updateModeControls(){
  const isLive=mode==='live';
  const isFile=mode==='file';
  const liveRoster=mode==='demo'&&demoRosterSource==='live'&&demoRoster.length;
  const fileRoster=mode==='demo'&&demoRosterSource==='file'&&demoRoster.length;
  el.badge.textContent=isLive&&liveSnapshot?'LIVE · '+formatAsOf(liveSnapshot.asOf):
    isFile&&liveSnapshot?'FILE DATA · NOT LIVE · '+formatAsOf(liveSnapshot.asOf):
    liveRoster?'DEMO · LIVE ROSTER / SIM PLAY':
    fileRoster?'DEMO · FILE ROSTER / SIM PLAY':
    liveLoading?'DEMO · LOADING LIVE ROSTER':liveErrorText?'DEMO · NO LIVE ROSTER':'DEMO · SIMULATED';
  el.badge.classList.toggle('live',isLive);
  el.mode.textContent=mode!=='demo'?'DEMO · SIMULATED PLAY':liveErrorText?'RETRY LIVE ROSTER':'LOAD LIVE RANK PHOTO';
  el.bar.hidden=mode!=='demo'||phase==='draft';
  el.refresh.hidden=!isLive;
  el.play.hidden=mode!=='demo';el.range.hidden=mode!=='demo';el.spd.hidden=mode!=='demo';
  el.newWeek.hidden=mode!=='demo';el.mon.hidden=mode!=='demo';el.share.hidden=mode!=='demo';
  if(isLive&&liveSnapshot){
    el.l1.textContent='LIVE RANK PHOTO · '+liveSnapshot.rows.length+' CREATORS';
    el.l2.textContent='AS OF '+formatAsOf(liveSnapshot.asOf);
    el.l3.textContent='SCORES, STARS AND RARITY ARE NOT IN THIS SOURCE';
    el.metric.textContent='PICKS';
    el.budgetLabel.textContent='DATA';
    el.stars.textContent='RANK + CHANGE';
    el.ceilingLabel.textContent='AS OF';
    el.ceil.textContent=formatAsOf(liveSnapshot.asOf);
    el.note.textContent='LIVE · LAST UPDATED '+formatAsOf(liveSnapshot.asOf)+'. Rank photo only: radius = rank, bend = rank change. Scores, stars and rarity are not supplied. Unofficial fan tool. Data and rules from motion.game / docs.motion.game.';
    scheduleLiveRefresh();
  }else if(isFile&&liveSnapshot){
    el.l1.textContent='IMPORTED RANK PHOTO · '+liveSnapshot.rows.length+' CREATORS';
    el.l2.textContent='FILE DATA · NOT LIVE · AS OF '+formatAsOf(liveSnapshot.asOf);
    el.l3.textContent='SCORES, STARS AND RARITY ARE NOT IN THIS FILE';
    el.metric.textContent='PICKS';
    el.budgetLabel.textContent='DATA';
    el.stars.textContent='RANK + CHANGE';
    el.ceilingLabel.textContent='AS OF';
    el.ceil.textContent=formatAsOf(liveSnapshot.asOf);
    el.note.textContent='FILE DATA · NOT LIVE. Rank photo only: radius = rank, bend = rank change. Scores, stars and rarity are not supplied. Unofficial fan tool. Data and rules from motion.game / docs.motion.game.';
    clearTimeout(liveTimer);
  }else{
    el.l1.textContent='WEEK '+seed.toString(36).toUpperCase()+' · '+N+' '+(demoRoster.length?'CREATORS · SIMULATED PLAY':'CANDIDATES ARMED');
    el.l2.textContent=demoRoster.length?'LIVE START RANKS · SIMULATED SCORE PATHS':'ASSUMED CAP '+CAP+' · PICK 5 · SIM BOOSTS 1–2.5×';
    el.l3.textContent=pendingDemoSnapshot?'NEW LIVE ROSTER AVAILABLE · APPLY ON NEXT WEEK':
      demoRoster.length?(demoRosterSource==='live'?'ROSTER AS OF '+formatAsOf(demoRosterAsOf):'FILE ROSTER · NOT LIVE · AS OF '+formatAsOf(demoRosterAsOf)):'';
    el.metric.textContent=demoRoster.length?'SIM SCORE':'SCORE';
    el.budgetLabel.textContent=demoRoster.length?'SIM STARS':'STARS';
    el.ceilingLabel.textContent=demoRoster.length?'SIM CEILING':'CEILING';
    el.note.textContent=liveRoster
      ?'DEMO · LIVE ROSTER AS OF '+formatAsOf(demoRosterAsOf)+' · NAMES, RANKS AND RANK CHANGES ARE LIVE; SCORE PATHS AND MOVEMENT ARE SIMULATED. ASSUMED GAME VALUES: CAP 32, 1–8 STAR TIERS, 1/1.5/2/2.5× BOOSTS. Unofficial fan tool. Data and rules from motion.game / docs.motion.game.'
      :fileRoster
      ?'DEMO · FILE ROSTER · NOT LIVE · SCORE PATHS, MOVEMENT, STARS, BOOSTS AND MONSTER EFFECTS ARE SIMULATED. Unofficial fan tool. Data and rules from motion.game / docs.motion.game.'
      :'DEMO (SIMULATED) · ASSUMED VALUES: STAR CAP 32 (docs example), 1–8 STAR TIERS, 1/1.5/2/2.5× BOOSTS. NOT MOTION CARD DATA. Unofficial fan tool. Data and rules from motion.game / docs.motion.game. KEYS: space play · ←/→ step · R new · M monster · S sound · L lock.';
    if(liveCacheError)el.note.textContent+=' '+liveCacheError;
    clearTimeout(liveTimer);
    if((demoRosterSource==='live'&&liveSnapshot)||(!liveSnapshot&&liveLastAttempt))scheduleLiveRefresh();
  }
  if(livePersistenceError)el.note.textContent+=' '+livePersistenceError;
}
function renderLiveCandidates(){
  if(!liveSnapshot)return;
  const term=el.liveSearch.value.trim().toLocaleLowerCase();
  const chosen=new Set(livePicks);
  const rows=liveSnapshot.rows.filter(r=>!term||r.name.toLocaleLowerCase().includes(term));
  el.chooserTitle.textContent=mode==='file'?'IMPORTED CREATOR RANKS':'LIVE CREATOR RANKS';
  el.chooserMeta.textContent=liveSnapshot.rows.length+' CREATORS';
  el.liveCandidates.innerHTML=rows.map(r=>
    '<div class="row"><span class="name" title="'+escapeHtml(r.name)+'">'+escapeHtml(r.name)+'</span>'+
    '<span class="rank">#'+r.position+'</span><span class="move">'+rankChangeLabel(r)+'</span>'+
    '<button class="pick" data-live-pick="'+escapeHtml(r.id)+'"'+(livePhase!=='draft'||(!chosen.has(r.id)&&livePicks.length>=5)?' disabled':'')+'>'+
    (chosen.has(r.id)?'✓':'PICK')+'</button></div>').join('')||
    '<div class="hint">No creators match that name.</div>';
}
function renderDemoCandidates(){
  const term=el.liveSearch.value.trim().toLocaleLowerCase();
  const chosen=new Set(picks.map(p=>p.i));
  const rows=demoRoster.map((row,i)=>({row,i})).filter(item=>!term||item.row.name.toLocaleLowerCase().includes(term));
  el.chooserTitle.textContent=(demoRosterSource==='live'?'LIVE':'FILE')+' START RANKS · SIMULATED PLAY';
  el.chooserMeta.textContent=demoRoster.length+' CREATORS';
  el.liveCandidates.innerHTML=rows.map(({row,i})=>
    '<div class="row"><span class="name" title="'+escapeHtml(row.name)+'">'+escapeHtml(row.name)+'</span>'+
    '<span class="rank">#'+row.position+'</span><span class="move">'+rankChangeLabel(row)+'</span>'+
    '<button class="pick" data-demo-pick="'+i+'"'+(!chosen.has(i)&&picks.length>=5?' disabled':'')+'>'+
    (chosen.has(i)?'✓':'PICK')+'</button></div>').join('')||
    '<div class="hint">No creators match that name.</div>';
}
function renderLiveProgress(){
  const baseline=new Map(liveBaseline.rows.map(row=>[row.id,row]));
  const rowsFor=progress=>{
    const current=new Map(progress.rows.map(row=>[row.id,row]));
    return livePicks.map(id=>{
      const before=baseline.get(id),row=current.get(id);
      let movement='not present in both snapshots';
      if(before&&row&&row.position!==null){
        const change=before.position-row.position;
        movement='#'+before.position+' → #'+row.position+'  '+
          (change>0?'↑'+change:change<0?'↓'+Math.abs(change):'→0')+
          ' · '+(row.delta===null?'no rank change':rankChangeLabel(row));
      }
      return'<div class="dl"><span>'+escapeHtml(row?row.name:before?before.name:id)+'</span><b>'+escapeHtml(movement)+'</b></div>';
    }).join('');
  };
  if(!liveProgress.length)return'<div class="hint">Your five picks are saved in this browser. Progress will appear when a newer public snapshot is collected.</div>';
  const latest=liveProgress[liveProgress.length-1];
  const entries=liveProgress.slice(-6).reverse().map(progress=>
    '<details class="archive-snapshot"><summary><span>'+escapeHtml(formatAsOf(progress.asOf))+'</span><b>5 PICKS</b></summary>'+
    '<div class="archive-rows">'+rowsFor(progress)+'</div></details>'
  ).join('');
  return'<div class="h2"><span>RANK PROGRESS</span><span>'+liveProgress.length+' SNAPSHOTS</span></div>'+
    '<div class="hint">Locked at '+escapeHtml(formatAsOf(liveBaseline.asOf))+' · saved in this browser.</div>'+
    rowsFor(latest)+'<div class="h2"><span>RECENT CHECKS</span><span>NEWEST FIRST</span></div>'+entries;
}
function renderLivePanel(){
  if(!liveSnapshot)return;
  const byId=new Map(liveSnapshot.rows.map(r=>[r.id,r]));
  const baseline=new Map(liveBaseline?liveBaseline.rows.map(r=>[r.id,r]):[]);
  const selected=livePicks.map(id=>({row:byId.get(id)||baseline.get(id),current:byId.get(id)})).filter(item=>item.row);
  el.rows.innerHTML=selected.length?selected.map(({row,current})=>
    '<div class="row live-pick"><span class="id">'+(current?'#'+row.position:'OUT')+'</span><span class="name" title="'+escapeHtml(row.name)+'">'+escapeHtml(row.name)+'</span>'+
    '<span class="sc">'+(current?rankChangeLabel(row):'NOT LISTED')+'</span><button class="x" data-live-remove="'+escapeHtml(row.id)+'" aria-label="Remove '+escapeHtml(row.name)+'"'+(livePhase==='draft'?'':' disabled')+'>✕</button></div>').join('')
    :'<div class="hint">'+(livePhase==='draft'?'Choose five creators by name or by selecting their tracks. This feed has ranks and rank changes only; there is no score or star cap.':'No creators selected.')+'</div>';
  el.liveChooser.hidden=livePhase!=='draft';
  if(livePhase==='draft'){
    el.ph.textContent='DRAFT · LIVE RANKS';
    el.lock.textContent='Lock picks';
    el.lock.disabled=selected.length!==5;
    el.watch.hidden=false;
    el.watch.textContent='or just watch ranks';
  }else if(livePhase==='locked'){
    el.ph.textContent=liveProgress.length?'LOCKED · TRACKING PROGRESS':'LOCKED · WAITING FOR UPDATE';
    el.lock.textContent='Start new draft';
    el.lock.disabled=false;
    el.watch.hidden=true;
    const waitHint=mode==='file'?'Your picks are fixed. Use Load data file with a later public snapshot to compare ranks.':
      'Your five picks are fixed. The app will check after the next expected public update ('+escapeHtml(formatAsOf(new Date(liveNextFetch).toISOString()))+').';
    el.rows.insertAdjacentHTML('beforeend','<div class="hint">'+waitHint+'</div>'+renderLiveProgress());
  }else if(livePhase==='verdict'){
    el.ph.textContent='RANK VERDICT';
    el.lock.textContent='Draft again';
    el.lock.disabled=false;
    el.watch.hidden=true;
    const verdictRows=(liveResult||[]).map(r=>'<div class="dl"><span>'+escapeHtml(r.name)+'</span><b>'+
      (r.from==null||r.to==null?'not present in both snapshots':'#'+r.from+' → #'+r.to+'  '+(r.change>0?'↑'+r.change:r.change<0?'↓'+Math.abs(r.change):'→0'))+'</b></div>').join('');
    el.rows.insertAdjacentHTML('beforeend','<div class="h2"><span>NEXT SNAPSHOT</span><span>'+escapeHtml(formatAsOf(liveSnapshot.asOf))+'</span></div>'+
      (verdictRows||'<div class="hint">No selected creators were present in both snapshots.</div>'));
  }else{
    el.ph.textContent='WATCHING · LIVE RANKS';
    el.lock.textContent='Start draft';
    el.lock.disabled=false;
    el.watch.hidden=true;
  }
  el.cnt.textContent=selected.length+'/5';
  el.tot.textContent=selected.length+'/5';
  el.stars.textContent='RANK + CHANGE';
  el.ceil.textContent=formatAsOf(liveSnapshot.asOf);
  el.entry.hidden=true;el.live.hidden=true;el.verdict.hidden=true;
  el.range.disabled=true;el.play.disabled=true;
  renderLiveCandidates();
  updateModeControls();
}
function scheduleLiveRefresh(){
  const demoRosterActive=mode==='demo'&&demoRosterSource==='live';
  if(mode!=='live'&&!demoRosterActive&&!(mode==='demo'&&!liveSnapshot&&liveLastAttempt))return;
  clearTimeout(liveTimer);
  const wait=Math.max(0,liveNextFetch-Date.now());
  if(wait<=0){
    if(mode==='live'){el.refresh.disabled=false;el.refresh.textContent='Check next update'}
    liveTimer=setTimeout(()=>fetchLiveSnapshot(true,mode==='live'),1000);
    return;
  }
  if(mode==='live'){
    el.refresh.disabled=true;
    el.refresh.textContent='Next update · '+new Date(liveNextFetch).toLocaleTimeString('en-GB',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hour12:false})+' UTC';
  }
  liveTimer=setTimeout(()=>fetchLiveSnapshot(true,mode==='live'),wait);
}
function liveVerdict(before,after){
  const next=new Map(after.rows.map(r=>[r.id,r]));
  return livePicks.map(id=>{
    const a=before.rows.find(r=>r.id===id),b=next.get(id);
    return{name:b?b.name:a?a.name:id,from:a?a.position:null,to:b?b.position:null,change:a&&b?a.position-b.position:null};
  });
}
async function fetchLiveSnapshot(scheduled,showPhoto=true){
  const attemptedAt=Date.now();
  if(liveLastAttempt&&attemptedAt<liveNextFetch){
    if(showPhoto&&liveSnapshot&&demoRosterSource==='live'){mode='live';renderLivePanel()}
    else say('NEXT SOURCE CHECK AFTER '+formatAsOf(new Date(liveNextFetch).toISOString()));
    return;
  }
  liveLoading=true;el.mode.disabled=true;el.refresh.disabled=true;updateModeControls();
  try{
    const response=await fetch(LIVE_URL,{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('Public leaderboard returned HTTP '+response.status+'.');
    const snapshot=normalizeLiveSnapshot(await response.json());
    const previous=demoRosterSource==='file'?null:liveSnapshot;
    if(previous&&Date.parse(snapshot.asOf)<=Date.parse(previous.asOf)){
      liveLastAttempt=attemptedAt;
      liveNextFetch=Math.max(nextLiveFetchAt(previous.asOf),attemptedAt+UPDATE_MS);
      saveCachedSnapshot(previous,attemptedAt);
      setLiveError('');
      if(showPhoto){mode='live';say('No newer public snapshot yet. Current rank photo is unchanged.');renderLivePanel()}
      else{mode='demo';renderPanel()}
      return;
    }
    liveSnapshot=snapshot;
    if(livePhase==='draft')livePicks=livePicks.filter(id=>snapshot.rows.some(r=>r.id===id));
    if(livePhase==='locked'&&liveBaseline)updateLockedProgress([snapshot]);
    liveLastAttempt=attemptedAt;
    liveNextFetch=Math.max(nextLiveFetchAt(snapshot.asOf),attemptedAt+UPDATE_MS);
    saveCachedSnapshot(snapshot,attemptedAt);
    setLiveError('');
    if(showPhoto||livePhase==='locked'){mode='live';renderLivePanel()}
    else{
      mode='demo';
      if(!demoRoster.length||(phase==='draft'&&!picks.length))applyDemoRoster(snapshot,'live');
      else{pendingDemoSnapshot=snapshot;renderPanel()}
    }
    if(previous&&livePhase==='verdict')say('NEW RANK SNAPSHOT LOADED. VERDICT USES RANKS ONLY.');
  }catch(error){
    liveLastAttempt=attemptedAt;
    liveNextFetch=Math.max(liveNextFetch,attemptedAt+UPDATE_MS);
    saveCachedSnapshot(liveSnapshot,attemptedAt);
    setLiveError(error&&error.message?error.message:'Unable to load public leaderboard.');
    if((showPhoto||livePhase==='locked')&&liveSnapshot){mode='live';renderLivePanel()}
    else{mode='demo';renderPanel()}
  }finally{
    liveLoading=false;
    el.mode.disabled=false;
    if(mode==='live'||mode==='demo')updateModeControls();
  }
}
function toggleMode(){
  if(mode!=='demo'){
    const source=mode==='file'?'file':'live';
    if(liveSnapshot){applyDemoRoster(liveSnapshot,source);if(source==='live')scheduleLiveRefresh()}
    else{mode='demo';intro();renderPanel();updateModeControls();focusPanel()}
    return;
  }
  if(liveSnapshot&&demoRosterSource==='live'&&Date.now()<liveNextFetch){mode='live';renderLivePanel();focusPanel();return}
  focusPanel();
  fetchLiveSnapshot(false,true);
}
function liveAction(){
  if(livePhase==='draft'){
    if(livePicks.length!==5)return;
    liveBaseline=liveSnapshot;liveResult=null;livePhase='locked';
    liveProgress=[];
    if(mode==='live')persistLiveLineup();
    else clearPersistedLiveLineup();
  }else if(livePhase==='verdict'||livePhase==='watching'||livePhase==='locked'){
    livePicks=[];liveBaseline=liveSnapshot;liveResult=null;liveProgress=[];livePhase='draft';
    clearPersistedLiveLineup();
  }
  renderLivePanel();focusPanel();
}
function typeInto(e,txt){
  e._tk=(e._tk||0)+1;const id=e._tk;e._s=txt;
  if(RM){e.textContent=txt;return}
  let n=0;(function step(){if(e._tk!==id)return;n+=2;e.textContent=txt.slice(0,n)+(n<txt.length?'▌':'');if(n<txt.length)setTimeout(step,16)})();
}
function say(m){el.msg.textContent=m;clearTimeout(msgTimer);msgTimer=setTimeout(()=>{el.msg.textContent=''},3000)}
function renderPanel(){
  if(mode!=='demo'){renderLivePanel();return}
  el.liveChooser.hidden=!demoRoster.length||phase!=='draft';
  el.watch.textContent='or just watch the week';
  el.stars.textContent=starSum()+'/'+CAP;
  el.ceil.textContent=fmt(picks.reduce((a,p)=>a+1000*p.b,0));
  el.tot.textContent='0';
  updateModeControls();
  const ed=phase==='draft';
  el.rows.innerHTML=picks.length?picks.map((p,n)=>
    '<div class="row'+(p.i===justAdded?' new':'')+'"><span class="id" title="'+escapeHtml(creatorInfo(p.i))+'">'+escapeHtml(creatorName(p.i,12))+'</span><span class="st">★'+sim.stars[p.i]+'</span>'+
    '<button data-b="'+n+'"'+(ed?'':' disabled')+'>×'+p.b+'</button><span class="sc" data-n="'+n+'">0</span>'+
    (ed?'<button class="x" data-x="'+n+'" aria-label="Remove">✕</button>':'<span></span>')+'</div>').join('')
    :demoRoster.length?'<div class="hint">Choose five creators from the live roster. Scores, stars and week movement in this DEMO are simulated; the 32-star cap is assumed. Tap a simulated boost to cycle it, then lock the lineup.</div>':
      '<div class="hint">Tap dots to draft five creators. Distance from the vertex = stars (14-day form). Stars are your budget: cap '+CAP+'. Tap a boost to cycle it. Then lock in and watch the week fire.</div>';
  if(!el.liveChooser.hidden)renderDemoCandidates();
  justAdded=-1;
  el.ph.textContent=ed?'DRAFT · SUNDAY':(locked?'LOCKED LINEUP':'WATCHING');
  el.cnt.textContent=picks.length+'/5';
  el.lock.textContent=ed?'Lock lineup · starts Mon 09:00':'Re-draft';
  el.lock.disabled=ed&&picks.length!==5;
  el.watch.hidden=!ed;
  const inLive=!ed,done=phase==='live'&&t>=T-1e-6;
  el.entry.hidden=!(inLive&&locked&&picks.length===5);
  el.live.hidden=!(inLive&&picks.length>0);
  el.verdict.hidden=!(done&&locked&&picks.length===5);
  if(!el.verdict.hidden)renderVerdict();
  el.range.disabled=ed;el.play.disabled=ed;
  shown.rows=[];
}
function focusPanel(){
  if(document.documentElement.hasAttribute('data-mobile-page'))el.panel.scrollIntoView({behavior:'auto',block:'start'});
  else el.panel.scrollTop=0;
}
function renderVerdict(){
  const v=verdict();if(!v)return;
  const lost=v.optIds.filter(i=>!picks.some(p=>p.i===i));
  el.verdict.innerHTML=
   '<div class="h2"><span>VERDICT</span><span>WEEK '+seed.toString(36).toUpperCase()+'</span></div>'+
   '<div class="big">'+fmt(v.mine)+' <small>/ '+fmt(v.opt)+' optimum</small></div>'+
   '<div class="meter"><i id="mt"></i></div>'+
   '<div class="sub"><span>CAPTURE '+Math.round(v.cap*100)+'%</span><span>BEAT '+Math.round(v.pct*100)+'% OF RANDOM</span></div>'+
   '<div id="taxline" style="margin-top:8px">'+(monster?'MONSTER TAX ':'MONSTER EXPOSURE ')+'<b>'+(v.wd>0?'−':'+')+fmt(Math.abs(v.wd))+'</b></div>'+
   '<div class="hint">'+(lost.length?'YOU PASSED ON: '+lost.map(i=>escapeHtml(creatorName(i,18))+' ★'+sim.stars[i]).join(' · '):'YOU FOUND THE SIMULATED HINDSIGHT OPTIMUM.')+'</div>';
  const m=$('#mt');requestAnimationFrame(()=>requestAnimationFrame(()=>{if(m)m.style.width=Math.round(v.cap*100)+'%'}));
  setTimeout(()=>{
    if(document.documentElement.hasAttribute('data-mobile-page'))el.verdict.scrollIntoView({behavior:RM?'auto':'smooth',block:'center'});
    else try{el.panel.scrollTo({top:el.panel.scrollHeight,behavior:RM?'auto':'smooth'})}catch(e){el.panel.scrollTop=el.panel.scrollHeight}
  },60);
}
function drawSpark(){
  const w=496,h=88;sg.clearRect(0,0,w,h);
  if(!picks.length)return;
  const calm=monster?other:sim,mons=monster?sim:other;
  const ys=(S,k)=>picks.reduce((a,p)=>a+S.sc[k][p.i]*p.b,0);
  let mx=1;for(let k=0;k<=T;k++)mx=Math.max(mx,ys(calm,k),ys(mons,k));
  const X=k=>6+(w-12)*k/T,Y=v=>h-8-(h-20)*v/mx,kk=Math.floor(t);
  sg.strokeStyle='#2b2c30';sg.lineWidth=2;sg.beginPath();sg.moveTo(6,h-8);sg.lineTo(w-6,h-8);sg.stroke();
  if(mons.monAt>=0){sg.setLineDash([2,4]);sg.strokeStyle='rgba(255,74,43,.5)';sg.beginPath();sg.moveTo(X(mons.monAt),6);sg.lineTo(X(mons.monAt),h-8);sg.stroke();sg.setLineDash([])}
  const line=(S,col)=>{
    sg.beginPath();for(let k=0;k<=kk;k++){const v=ys(S,k);k?sg.lineTo(X(k),Y(v)):sg.moveTo(X(k),Y(v))}
    if(kk<T&&t>kk){const f=t-kk;sg.lineTo(X(t),Y(lerp(ys(S,kk),ys(S,kk+1),f)))}
    sg.strokeStyle=col;sg.lineWidth=3;sg.lineJoin='round';sg.stroke();
  };
  line(calm,'rgba(233,230,223,.8)');line(mons,'#ff4a2b');
}
function renderDlog(){
  const k=Math.floor(t),hs=sim.hand.filter(h=>h.k<=k).slice(-4).reverse();
  el.dcount.textContent=sim.hand.filter(h=>h.k<=k).length+' HANDOFFS';
  el.dlog.innerHTML=hs.length?hs.map(h=>'<div class="dl"><span>'+tl(h.k)+'</span><span>'+(h.from<0?'<b>'+escapeHtml(creatorName(h.to,18))+'</b> SETS THE MARK':escapeHtml(creatorName(h.from,14))+' → <b>'+escapeHtml(creatorName(h.to,14))+'</b>')+'</span></div>').join(''):'<div class="hint">No denominator yet.</div>';
}

/* ---------- events ---------- */
function onTick(k){
  if(!RM)rings.push({b:now,c:'t'});
  let moved=0;if(k>1)for(let i=0;i<N;i++)if(sim.rk[k][i]!==sim.rk[k-1][i])moved++;
  sTick(clamp(Math.round(moved/2),3,28));
  if(sim.hand.some(h=>h.k===k)){const h=sim.hand.find(h=>h.k===k);if(!RM)flashes.push({i:h.to,b:now});renderDlog()}
  if(sim.monId>=0&&k===sim.monAt){
    rings.push({b:now,c:'m'});shakeAt=now;boom();say(creatorName(sim.monId)+' WENT NUCLEAR IN THIS SIMULATED WEEK.');
  }
}
function frameLive(){
  const G=geo(W,H,false);let ret=null;
  if(mouse&&liveSnapshot){
    let best=null,bd=18;
    for(const row of liveSnapshot.rows){
      const p=livePoint(row,G,liveSnapshot.rows.length),d=Math.hypot(mouse.x-p.x,mouse.y-p.y);
      if(d<bd){bd=d;best={row,p}}
    }
    if(best)ret={id:best.row.id,x:best.p.x,y:best.p.y,txt:best.row.name+'  #'+best.row.position+'  '+rankChangeLabel(best.row)};
  }
  g.setTransform(DPR,0,0,DPR,0,0);
  drawRankPhoto(g,G,{ret});
  setText(el.when,'AS OF '+formatAsOf(liveSnapshot.asOf)+' · '+livePhase.toUpperCase());
}
function setHash(){try{history.replaceState(null,'','#'+seed.toString(36)+(monster?'.m':''))}catch(e){}}
function parseHash(){
  const p=location.hash.slice(1).split('.');let s=parseInt(p[0],36);
  if(!s)s=(Math.random()*4294967295)>>>0;
  seed=s>>>0;monster=p[1]==='m';
}
function syncMon(){el.mon.classList.toggle('on',monster);el.mon.textContent=monster?'Monster: on':'Summon a monster'}
function intro(){
  bootAt=now;
  typeInto(el.l1,'WEEK '+seed.toString(36).toUpperCase()+' · '+(monster?'MONSTER LOOSE':'CALM')+' · '+N+' CANDIDATES ARMED');
}
function resetWeek(keep){
  sim=build(seed,monster);other=build(seed,!monster);
  if(!keep)picks=[];
  phase='draft';locked=false;t=0;playing=false;lastTick=0;vcache=null;wasDone=false;
  rings=[];pings=[];flashes=[];parts=[];entryCode='';
  el.l3.textContent='';setHash();syncMon();intro();renderPanel();focusPanel();
}
function newWeek(){
  const next=pendingDemoSnapshot||(liveSnapshot&&demoRosterSource==='live'&&demoRosterAsOf!==liveSnapshot.asOf?liveSnapshot:null);
  if(next)configureDemoRoster(next,'live');
  pendingDemoSnapshot=null;seed=(Math.random()*4294967295)>>>0;monster=false;resetWeek(false);
}
function startLaunch(){
  phase='launch';launchAt=now;t=0;playing=false;lastTick=0;wasDone=false;
  entryCode=locked?codeFor():'';el.code.textContent=entryCode;
  rings.push({b:now,c:'l'});bell();renderPanel();
  if(locked){el.seal.classList.remove('pop');void el.seal.offsetWidth;el.seal.classList.add('pop')}
  el.l1.textContent!==''&&typeInto(el.l1,'WEEK '+seed.toString(36).toUpperCase()+' · LINEUP '+(locked?'LOCKED · ENTRY '+entryCode:'NOT ENTERED · WATCHING'));
}
function lock(){if(phase==='draft'&&picks.length===5){locked=true;startLaunch()}}
function watch(){if(phase==='draft'){locked=false;startLaunch()}}
function redraft(){phase='draft';locked=false;t=0;playing=false;vcache=null;wasDone=false;rings=[];flashes=[];parts=[];el.l3.textContent='';intro();renderPanel();focusPanel()}
function togglePlay(){if(phase!=='live')return;if(t>=T)t=0;lastTick=Math.floor(t);playing=!playing}
function toggleMonster(){
  monster=!monster;
  const keep=picks.slice();resetWeek(true);picks=keep;renderPanel();
}
function toggleSound(){
  if(soundOn){soundMuted=true;soundOn=false;stopAmbient();syncSoundButton()}
  else{soundMuted=false;requestSound(true)}
}
function share(){
  const url=location.href.split('#')[0].replace(/\?test.*$/,'')+'#'+seed.toString(36)+(monster?'.m':'');
  const done=()=>say('CHALLENGE LINK COPIED: SAME WEEK, SAME CREATORS. BEAT MY CAPTURE %.');
  try{navigator.clipboard.writeText(url).then(done,()=>say('COPY THE ADDRESS BAR: #'+seed.toString(36)+(monster?'.m':'')))}catch(e){say('COPY THE ADDRESS BAR: #'+seed.toString(36)+(monster?'.m':''))}
}
function savePlate(){
  if(mode!=='demo'){saveLivePlate();return}
  const c=document.createElement('canvas');c.width=1600;c.height=1000;
  const v=picks.length===5?verdict():null;
  render(c.getContext('2d'),1600,1000,true,T,'live',{v});
  c.toBlob(b=>{const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='cloud-chamber-'+seed.toString(36)+'.png';a.click()});
}
function saveLivePlate(){
  const c=document.createElement('canvas'),w=1600,h=1000;c.width=w;c.height=h;
  const x=c.getContext('2d'),G=geo(w,h-145,true);
  x.fillStyle='#07080a';x.fillRect(0,0,w,h);
  x.fillStyle='#e9e6df';x.font='italic 52px '+SERIF;x.fillText('Cloud / Chamber',28,62);
  x.fillStyle='#ff4a2b';x.font='12px '+MONO;x.fillText((mode==='live'?'LIVE':'FILE DATA · NOT LIVE')+' RANK PHOTO · AS OF '+formatAsOf(liveSnapshot.asOf),30,88);
  drawRankPhoto(x,G,{exp:true},w,h-120);
  x.fillStyle='#e9e6df';x.font='12px '+MONO;x.fillText('LOCKED PICKS · RANK ONLY',30,h-92);
  const byId=new Map(liveSnapshot.rows.map(r=>[r.id,r]));
  livePicks.map(id=>byId.get(id)).filter(Boolean).forEach((r,n)=>{
    x.fillStyle='#ff4a2b';x.fillText('#'+r.position+'  '+r.name+'  '+rankChangeLabel(r),30,h-68+n*17);
  });
  x.fillStyle='#8d8a83';x.font='10px '+MONO;x.textAlign='right';
  x.fillText((mode==='live'?'LIVE · LAST UPDATED '+formatAsOf(liveSnapshot.asOf):'FILE DATA · NOT LIVE')+' · UNOFFICIAL FAN TOOL · DATA AND RULES FROM MOTION.GAME / DOCS.MOTION.GAME',w-30,h-14);
  x.textAlign='left';
  c.toBlob(b=>{const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='cloud-chamber-live-'+liveSnapshot.asOf.slice(0,10)+'.png';a.click()});
}

cv.addEventListener('pointermove',e=>{mouse={x:e.clientX,y:e.clientY}});
cv.addEventListener('pointerleave',()=>{mouse=null});
cv.addEventListener('pointerdown',e=>{
  mouse={x:e.clientX,y:e.clientY};
  if(mode!=='demo'){
    const h=nearestLive(e.clientX,e.clientY);
    if(!h)return;
    const at=livePicks.indexOf(h.row.id);
    if(at>=0)livePicks.splice(at,1);
    else if(livePicks.length>=5)say('FIVE CREATORS MAX');
    else livePicks.push(h.row.id);
    renderLivePanel();
    return;
  }
  if(phase!=='draft'){if(phase==='live'&&locked)say('LINEUP IS LOCKED. RE-DRAFT TO CHANGE IT.');return}
  const h=nearest(e.clientX,e.clientY);if(!h)return;
  const at=picks.findIndex(p=>p.i===h.i);
  if(at>=0){picks.splice(at,1);pings.push({x:h.x,y:h.y,b:now,hot:false})}
  else if(picks.length>=5){say('FIVE CREATORS MAX');return}
  else if(starSum()+sim.stars[h.i]>CAP){say('ASSUMED STAR CAP '+CAP+': '+creatorName(h.i)+' IS ★'+sim.stars[h.i]+' AND WOULD PUT YOU AT '+(starSum()+sim.stars[h.i]))}
  else{picks.push({i:h.i,b:1});justAdded=h.i;pings.push({x:h.x,y:h.y,b:now,hot:true});blip()}
  vcache=null;renderPanel();
});
el.rows.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(mode!=='demo'){
    if(b.dataset.liveRemove!==undefined)livePicks=livePicks.filter(id=>id!==b.dataset.liveRemove);
    renderLivePanel();
    return;
  }
  if(phase!=='draft')return;
  if(b.dataset.b!==undefined){const p=picks[+b.dataset.b];p.b=BOOSTS[(BOOSTS.indexOf(p.b)+1)%BOOSTS.length]}
  else if(b.dataset.x!==undefined)picks.splice(+b.dataset.x,1);
  vcache=null;renderPanel();
});
el.liveCandidates.addEventListener('click',e=>{
  if(mode==='demo'){
    const b=e.target.closest('button[data-demo-pick]');
    if(!b||phase!=='draft')return;
    const i=Number(b.dataset.demoPick);
    if(!Number.isInteger(i)||i<0||i>=demoRoster.length)return;
    const at=picks.findIndex(p=>p.i===i);
    if(at>=0)picks.splice(at,1);
    else if(picks.length>=5)say('FIVE CREATORS MAX');
    else if(starSum()+sim.stars[i]>CAP)say('ASSUMED STAR CAP '+CAP+': '+creatorName(i)+' WOULD PUT YOU AT '+(starSum()+sim.stars[i]));
    else{picks.push({i,b:1});justAdded=i}
    vcache=null;renderPanel();
    return;
  }
  const b=e.target.closest('button[data-live-pick]');
  if(!b||livePhase!=='draft')return;
  const id=b.dataset.livePick,at=livePicks.indexOf(id);
  if(at>=0)livePicks.splice(at,1);
  else if(livePicks.length>=5)say('FIVE CREATORS MAX');
  else livePicks.push(id);
  renderLivePanel();
});
el.liveSearch.addEventListener('input',()=>mode==='demo'?renderDemoCandidates():renderLiveCandidates());
el.historyToggle.addEventListener('click',()=>{
  if(historyLoading||historyError||!snapshotHistory.length)return;
  historyExpanded=!historyExpanded;renderSnapshotHistory();
});
el.historyRefresh.addEventListener('click',fetchSnapshotHistory);
el.loadFile.addEventListener('click',()=>el.dataFile.click());
el.dataFile.addEventListener('change',()=>{
  const file=el.dataFile.files&&el.dataFile.files[0];
  if(file)loadDataFile(file);
  el.dataFile.value='';
});
window.addEventListener('dragover',e=>{
  if(e.dataTransfer&&Array.from(e.dataTransfer.types).includes('Files'))e.preventDefault();
});
window.addEventListener('drop',e=>{
  if(!e.dataTransfer||!e.dataTransfer.files||!e.dataTransfer.files.length)return;
  e.preventDefault();
  loadDataFile(e.dataTransfer.files[0]);
});
el.mode.addEventListener('click',toggleMode);
el.refresh.addEventListener('click',()=>fetchLiveSnapshot(false));
el.lock.addEventListener('click',()=>mode!=='demo'?liveAction():(phase==='draft'?lock():redraft()));
el.watch.addEventListener('click',()=>{
  if(mode!=='demo'){livePicks=[];liveBaseline=liveSnapshot;liveResult=null;livePhase='watching';renderLivePanel()}
  else watch();
});
el.play.addEventListener('click',togglePlay);
el.range.addEventListener('input',e=>{if(phase!=='live')return;t=+e.target.value;playing=false;lastTick=Math.floor(t);renderDlog()});
el.spd.addEventListener('click',()=>{speed=speed===1?2:speed===2?4:1;el.spd.textContent=speed+'×'});
$('#new').addEventListener('click',newWeek);
el.mon.addEventListener('click',toggleMonster);
el.snd.addEventListener('click',toggleSound);
addEventListener('pointerdown',unlockSoundOnGesture);
addEventListener('keydown',unlockSoundOnGesture);
$('#share').addEventListener('click',share);
$('#save').addEventListener('click',savePlate);
addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT'&&e.target.type!=='range')return;
  const k=e.key.toLowerCase();
  if(e.code==='Space'){e.preventDefault();togglePlay()}
  else if(k==='r')newWeek();
  else if(k==='m')toggleMonster();
  else if(k==='s')toggleSound();
  else if(k==='l'){phase==='draft'?lock():redraft()}
  else if((e.key==='ArrowRight'||e.key==='ArrowLeft')&&phase==='live'){
    t=clamp(Math.round(t)+(e.key==='ArrowRight'?1:-1),0,T);playing=false;lastTick=Math.floor(t);el.range.value=t;renderDlog();e.preventDefault();
  }
});

/* ---------- loop ---------- */
function resize(){W=innerWidth;H=innerHeight;DPR=Math.min(2,devicePixelRatio||1);cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR)}
function frame(ts){
  const dt=Math.min(.05,(ts-last)/1000||0);last=ts;now=ts/1000;
  if(mode!=='demo'){
    frameLive();
    requestAnimationFrame(frame);
    return;
  }
  if(phase==='launch'&&now-launchAt>=LAUNCH){phase='live';t=0;playing=true;lastTick=0;renderPanel();renderDlog()}
  if(phase==='live'&&playing){
    t=Math.min(T,t+dt*.9*speed);
    const fl=Math.floor(t);
    for(let k=lastTick+1;k<=fl;k++)onTick(k);
    lastTick=Math.max(lastTick,fl);
    if(t>=T)playing=false;
    el.range.value=t;
  }
  const done=phase==='live'&&t>=T-1e-6;
  if(done!==wasDone){wasDone=done;renderPanel();if(done&&locked&&picks.length===5)bell()}
  /* particles */
  if(!RM&&phase==='live'&&playing){
    const G=geo(W,H,false),ids=new Set(picks.map(p=>p.i));
    [...Array(N).keys()].sort((a,b)=>sim.sc[Math.floor(t)][b]-sim.sc[Math.floor(t)][a]).slice(0,6).forEach(i=>ids.add(i));
    for(const i of ids)if(Math.random()<.18&&parts.length<320){
      const hp=head(sim,i,t,G);parts.push({x:hp[0],y:hp[1],vx:(Math.random()-.5)*26,vy:(Math.random()-.5)*26,life:1,hot:picks.some(p=>p.i===i)});
    }
  }
  for(const p of parts){p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt*1.1}
  parts=parts.filter(p=>p.life>0);
  rings=rings.filter(r=>now-r.b<1.8);pings=pings.filter(p=>now-p.b<.6);flashes=flashes.filter(f=>now-f.b<1.6);
  /* hover */
  let ret=null;
  if(mouse){const h=nearest(mouse.x,mouse.y);
    if(h){const row=demoRoster[h.i];ret={i:h.i,x:h.x,y:h.y,txt:phase==='draft'
      ?creatorName(h.i,14)+(row?'  START #'+row.position:'')+'  SIM ★'+sim.stars[h.i]
      :creatorName(h.i,12)+(row?'  START #'+row.position:'')+'  SIM RANK '+sim.rk[Math.min(T,Math.floor(t))][h.i]+'  SIM SCORE '+Math.round(scoreAt(sim,h.i,t))}}}
  cv.style.cursor=ret?'pointer':'crosshair';
  const sa=RM?0:Math.max(0,1-(now-shakeAt)/.6);
  g.setTransform(DPR,0,0,DPR,(Math.random()-.5)*10*sa*DPR,(Math.random()-.5)*10*sa*DPR);
  render(g,W,H,false,t,phase,{ret,v:(done&&locked&&picks.length===5)?verdict():null});
  /* header + panel numbers */
  if(phase==='draft')setText(el.l2,demoRoster.length?'LIVE START RANKS · SIMULATED SCORE PATHS':'ASSUMED CAP '+CAP+' · PICK 5 · SIM BOOSTS 1–2.5×');
  else{const top=sim.lead[Math.max(1,Math.floor(t))];setText(el.l2,'SIM DENOMINATOR  '+creatorName(top,16)+' = 1000'+(W>720?'  ·  simulated score fraction':''))}
  if(phase==='live'&&sim.monId>=0&&t>=sim.monAt)setText(el.l3,creatorName(sim.monId)+' WENT NUCLEAR AT '+tl(sim.monAt)+' · SIMULATED');
  else if(demoRoster.length&&phase!=='live')setText(el.l3,(demoRosterSource==='live'?'LIVE':'FILE')+' ROSTER AS OF '+formatAsOf(demoRosterAsOf)+(pendingDemoSnapshot?' · UPDATE READY NEXT WEEK':''));
  else if(phase!=='live')setText(el.l3,'');
  const tot=phase==='draft'?0:lineupAt(sim,t);
  shown.tot=RM?tot:shown.tot+(tot-shown.tot)*(1-Math.pow(.0005,dt));
  setText(el.tot,fmt(shown.tot));
  document.querySelectorAll('.sc').forEach(e=>{
    const n=+e.dataset.n,p=picks[n];if(!p)return;
    const v=phase==='draft'?0:scoreAt(sim,p.i,t)*p.b;
    shown.rows[n]=RM?v:(shown.rows[n]||0)+(v-(shown.rows[n]||0))*(1-Math.pow(.0005,dt));
    setText(e,fmt(shown.rows[n]));
  });
  if(phase==='live'&&picks.length){
    drawSpark();
    const calm=monster?other:sim,mons=monster?sim:other,wd=lineupAt(calm,t)-lineupAt(mons,t);
    const html=(monster?'MONSTER TAX ':'MONSTER EXPOSURE ')+'<b>'+(Math.round(wd)>0?'−':'+')+fmt(Math.abs(wd))+'</b>';
    if(el.tax._h!==html&&!el.tax.closest('#verdict')){el.tax._h=html;el.tax.innerHTML=html}
  }
  setText(el.play,phase==='live'&&playing?'||':'▶');
  setText(el.when,phase==='draft'?'SUNDAY · DRAFT':phase==='launch'?'MON 07:00 · LOCKED':tl(t)+'  ·  TICK '+Math.floor(t)+'/'+T);
  requestAnimationFrame(frame);
}

parseHash();resize();now=0;
const hasCachedSnapshot=loadCachedSnapshot();
const hasRestoredLiveLineup=restoreLiveLineup();
sim=build(seed,monster);other=build(seed,!monster);
syncMon();setHash();intro();renderPanel();
const historyLoad=fetchSnapshotHistory();
autoStartSound();
addEventListener('resize',resize);
requestAnimationFrame(frame);
if(hasRestoredLiveLineup){
  historyLoad.then(()=>{
    if(Date.now()>=liveNextFetch)fetchLiveSnapshot(true,true);
    else scheduleLiveRefresh();
  });
}else if(hasCachedSnapshot){
  if(Date.now()>=liveNextFetch)fetchLiveSnapshot(true,false);
  else scheduleLiveRefresh();
}else if(liveLastAttempt&&Date.now()<liveNextFetch){
  setLiveError('No cached live roster is available yet. The next public check is after '+formatAsOf(new Date(liveNextFetch).toISOString())+'.');
  updateModeControls();scheduleLiveRefresh();
}else fetchLiveSnapshot(true,false);
if(/[?&]test\b/.test(location.search))window.__cc={
  dots(){const G=geo(W,H,false);return sim.stars.map((s,i)=>{const p=dpos(i,G);return{i,s,x:p[0],y:p[1]}})},
  state(){return{phase,t,locked,picks:picks.map(p=>p.i),v:vcache,monster,seed}}
};
})();
