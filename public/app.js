'use strict';
const $=s=>document.querySelector(s);
const BU_LABEL={'PRIMARY-CARE':'Primary Care','CARDIO-METABOLIC':'Cardio-Metabolic','DERMA':'Derma','Ophthalmic':'Ophthalmic','OPHTHALMIC':'Ophthalmic'};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONL=['January','February','March','April','May','June','July','August','September','October','November','December'];
const C={navy:'#104A82',navy2:'#2F6CA8',soft:'#BCCBDD',orange:'#F58220',up:'#0E7C4A',down:'#C0392B',line:'#EEF2F6',muted:'#667085'};
let DS=null;
const dlg=document.getElementById('dlg');
$('#dlgX').addEventListener('click',()=>dlg.close());

/* ---------- api ---------- */
async function api(url,opts={}){
  const o={method:opts.method||'GET',headers:{},credentials:'same-origin'};
  if(opts.body instanceof FormData)o.body=opts.body;
  else if(opts.body!==undefined){o.headers['Content-Type']='application/json';o.body=JSON.stringify(opts.body)}
  let res;
  try{res=await fetch(url,o)}catch(e){throw new Error('Cannot reach the server. Check your connection and try again.')}
  let data={};try{data=await res.json()}catch(e){}
  if(res.status===401&&url!=='/api/login'&&url!=='/api/me'){showLogin('Your session has ended. Sign in again.');throw new Error(data.error||'Signed out')}
  if(res.status===403&&data.mustChange){forcePassword();throw new Error(data.error)}
  if(!res.ok)throw new Error(data.error||'Request failed ('+res.status+').');
  return data;
}

/* ---------- formatting ---------- */
const nf0=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const nf2=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function compact(v){const a=Math.abs(v);if(a>=1e6)return (v/1e6).toFixed(a>=1e8?0:1)+'M';if(a>=1e3)return (v/1e3).toFixed(a>=1e5?0:1)+'K';return nf0.format(v)}
function money(v,full){const s=v<0?'−':'';v=Math.abs(v);return s+'SAR '+(full?nf0.format(v):compact(v))}
function growth(c,p){if(!p)return c>0?null:0;return c/p-1}
function gtxt(g){if(g===null)return '<span class="new">New</span>';const cl=g>0.0005?'up':g<-0.0005?'down':'muted';const ar=g>0.0005?'▲':g<-0.0005?'▼':'';return `<span class="${cl}">${ar} ${(g*100).toFixed(1)}%</span>`}
function gplain(g){return g===null?'New':(g*100).toFixed(1)+'%'}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),2800)}

/* ---------- model ---------- */
let M,S,ME;
function buildModel(){
  const P=DS.p.map(([name,code,cat,bu,type])=>({name,code:code||'',cat,bu:BU_LABEL[bu]||bu,type:String(type).toUpperCase().includes('OUT')?'Out-sourced':'In-house'}));
  let cy=0;DS.rows.forEach(r=>{if(r[2]>cy)cy=r[2]});
  let maxM=0;DS.rows.forEach(r=>{if(r[2]===cy&&r[3]>maxM&&r[4]>0)maxM=r[3]});
  const bus=[...new Set(P.map(p=>p.bu))].sort((a,b)=>BU_ORDER(a)-BU_ORDER(b));
  M={P,R:DS.r,rows:DS.rows,cy,py:cy-1,maxM,bus};
}
function BU_ORDER(b){const o=['Primary Care','Cardio-Metabolic','Derma','Ophthalmic'];const i=o.indexOf(b);return i<0?9:i}
function resetFilters(){S={m1:1,m2:M.maxM,regions:new Set(allowedRegions()),bu:'',cat:'',type:'',metric:'n'}}
function allowedRegions(){return ME.regions==='ALL'?M.R.slice():M.R.filter(r=>ME.regions.includes(r))}
const MET={n:{k:6,label:'Net sale value',money:true},s:{k:5,label:'Sales-out value',money:true},u:{k:4,label:'Units',money:false}};
function fmtM(v,full){return MET[S.metric].money?money(v,full):(full?nf0.format(v):compact(v))}
function period(){const a=MON[S.m1-1],b=MON[S.m2-1];const r=S.m1===S.m2?a:a+'–'+b;return `${r} ${M.cy} vs ${r} ${M.py}`}
function prodOk(p){const P=M.P[p];return (!S.bu||P.bu===S.bu)&&(!S.cat||P.cat===S.cat)&&(!S.type||P.type===S.type)}
function rowsF(allMonths){
  const reg=new Set([...S.regions].map(r=>M.R.indexOf(r)));
  return M.rows.filter(r=>(r[2]===M.cy||r[2]===M.py)&&reg.has(r[1])&&(allMonths||(r[3]>=S.m1&&r[3]<=S.m2))&&prodOk(r[0]));
}
function blank(){return{cy:{u:0,s:0,n:0},py:{u:0,s:0,n:0}}}
function add(o,r){const k=r[2]===M.cy?'cy':'py';o[k].u+=r[4];o[k].s+=r[5];o[k].n+=r[6]}
function total(rows){const o=blank();rows.forEach(r=>add(o,r));return o}
function group(rows,fn){const m=new Map();rows.forEach(r=>{const k=fn(r);if(!m.has(k))m.set(k,blank());add(m.get(k),r)});return m}
const mk=()=>S.metric;

/* ---------- charts ---------- */
let CH=[];
function killCharts(){CH.forEach(c=>c.destroy());CH=[]}
function chart(id,cfg){const el=document.getElementById(id);if(!el||!window.Chart)return;
  cfg.options=Object.assign({responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{labels:{boxWidth:12,font:{family:'Manrope',size:12,weight:'600'},usePointStyle:true,pointStyle:'rectRounded'}}}},cfg.options||{});
  CH.push(new Chart(el,cfg))}
if(window.Chart){Chart.defaults.font.family='Manrope, system-ui, Arial, sans-serif';Chart.defaults.color=C.muted;Chart.defaults.borderColor=C.line}
const tickFmt=v=>MET[S.metric].money?compact(v):compact(v);

/* ---------- auth ---------- */
function showLogin(msg){killCharts();dlg.open&&dlg.close();ME=null;DS=null;
  $('#boot').classList.add('hidden');$('#app').classList.add('hidden');$('#login').classList.remove('hidden');
  $('#lerr').textContent=msg||'';$('#lu').focus()}
$('#loginForm').addEventListener('submit',async e=>{e.preventDefault();
  const btn=e.target.querySelector('button[type=submit]');btn.disabled=true;$('#lerr').textContent='';
  try{const r=await api('/api/login',{method:'POST',body:{username:$('#lu').value,password:$('#lp').value}});
    $('#lp').value='';await enter(r.user)}
  catch(err){$('#lerr').textContent=err.message}
  finally{btn.disabled=false}});
async function signOut(){try{await api('/api/logout',{method:'POST'})}catch(e){}showLogin('')}
$('#mout').onclick=()=>{$('#um').open=false;signOut()};
$('#mpw').onclick=()=>{$('#um').open=false;passwordForm(false)};
$('#ftog').onclick=()=>$('#filters').classList.toggle('open');
async function enter(user){
  ME=user;
  if(user.mustChange){$('#login').classList.add('hidden');$('#boot').classList.add('hidden');forcePassword();return}
  $('#login').classList.add('hidden');$('#boot').classList.remove('hidden');$('#boot').textContent='Loading data…';
  try{DS=await api('/api/data')}catch(e){$('#boot').textContent=e.message;return}
  $('#boot').classList.add('hidden');start(user);
}
function forcePassword(){passwordForm(true)}
function passwordForm(forced){
  $('#dlgT').textContent=forced?'Set a new password':'Change password';
  $('#dlgB').innerHTML=`${forced?'<p class="banner">Choose a new password before you continue.</p>':''}<form id="pwf" class="pwform">
   <label class="field"><span>Current password</span><input id="pc" type="password" required autocomplete="current-password"></label>
   <label class="field"><span>New password (8+ characters)</span><input id="pn1" type="password" minlength="8" required autocomplete="new-password"></label>
   <label class="field"><span>Repeat new password</span><input id="pn2" type="password" minlength="8" required autocomplete="new-password"></label>
   <div class="err" id="pwerr"></div><div class="tools"><button class="btn" type="submit">Save password</button>${forced?'<button class="btn ghost" type="button" id="pwout">Sign out</button>':''}</div></form>`;
  $('#dlgX').classList.toggle('hidden',forced);
  if(!dlg.open)dlg.showModal();
  dlg.oncancel=forced?(e=>e.preventDefault()):null;
  if(forced)$('#pwout').onclick=()=>{$('#dlgX').classList.remove('hidden');dlg.oncancel=null;dlg.close();signOut()};
  $('#pwf').onsubmit=async e=>{e.preventDefault();
    if($('#pn1').value!==$('#pn2').value){$('#pwerr').textContent='The new passwords do not match.';return}
    try{const r=await api('/api/me/password',{method:'POST',body:{current:$('#pc').value,next:$('#pn1').value}});
      $('#dlgX').classList.remove('hidden');dlg.oncancel=null;dlg.close();toast('Password changed');
      if(forced)await enter(r.user);else ME=r.user}
    catch(err){$('#pwerr').textContent=err.message}};
}

/* ---------- navigation ---------- */
const PAGES=[
 {id:'overview',t:'Overview',f:pageOverview},
 {id:'bu',t:'BU & Category',f:pageBU},
 {id:'products',t:'Products',f:pageProducts},
 {id:'regions',t:'Regions',f:pageRegions},
 {id:'pv',t:'Price & Volume',f:pagePV},
 {id:'data',t:'Data',f:pageData,admin:true,nofilter:true},
 {id:'users',t:'Users',f:pageUsers,admin:true,nofilter:true}];
let CUR='overview';
function initials(n){return String(n||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('')}
function start(u){ME=u;buildModel();resetFilters();
  $('#login').classList.add('hidden');$('#app').classList.remove('hidden');
  $('#av').textContent=initials(u.name);
  $('#who').innerHTML=`<b>${esc(u.name)}</b><small>${u.role==='admin'?'Admin':'Viewer'}, ${u.regions==='ALL'?'all regions':esc(u.regions.join(', '))}</small>`;
  let h='';PAGES.forEach(p=>{if(p.admin&&u.role!=='admin')return;if(p.id==='data')h+='<span class="gap"></span>';h+=`<button type="button" data-p="${p.id}" class="${p.admin?'admin':''}">${p.t}</button>`});
  $('#nav').innerHTML=h;$('#nav').onclick=e=>{const b=e.target.closest('button[data-p]');if(b)go(b.dataset.p)};
  go('overview');
}
function go(id){CUR=id;document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.p===id));
  const on=$('#nav button.on');if(on&&on.scrollIntoView)on.scrollIntoView({block:'nearest',inline:'nearest'});
  render();window.scrollTo(0,0)}
function scopeText(){
  const all=S.regions.size===M.R.length;
  const reg=all?'all regions':S.regions.size?[...S.regions].map(r=>r[0]+r.slice(1).toLowerCase()).join(', '):'no regions';
  return `${periodShort()}, ${reg}${S.bu?', '+S.bu:''}${S.cat?', '+S.cat:''}${S.type?', '+S.type.toLowerCase():''}`}
function periodShort(){return `${MON[S.m1-1]}${S.m1!==S.m2?'–'+MON[S.m2-1]:''} ${M.cy}`}
function render(){const p=PAGES.find(x=>x.id===CUR);killCharts();
  $('#ptitle').textContent=p.t;
  $('#asof').textContent=`Data through ${MONL[M.maxM-1]} ${M.cy}`;
  $('#fbar').classList.toggle('hidden',!!p.nofilter);
  if(!p.nofilter){$('#filters').innerHTML=filterBar();bindFilters();$('#fsum').textContent=scopeText()}
  $('#page').innerHTML='';p.f($('#page'))}

/* ---------- filters ---------- */
let MORE=false;
function opt(v,l,sel){return `<option value="${esc(v)}"${v===sel?' selected':''}>${esc(l)}</option>`}
function filterBar(){
  const mo=sel=>MON.slice(0,M.maxM).map((m,i)=>opt(String(i+1),m,String(sel))).join('');
  const reg=allowedRegions();
  const regLbl=S.regions.size===reg.length?(reg.length===M.R.length?'All regions':'All my regions'):S.regions.size===0?'None':[...S.regions].join(', ');
  const cats=[...new Set(M.P.filter(p=>!S.bu||p.bu===S.bu).map(p=>p.cat))].sort();
  const more=MORE||S.cat||S.type;
  return `
  <div class="f period">Period (${M.cy} vs ${M.py})<div class="pr"><select id="fm1" aria-label="From month">${mo(S.m1)}</select><span>to</span><select id="fm2" aria-label="To month">${mo(S.m2)}</select></div></div>
  ${reg.length>1?`<div class="f">Region<details class="multi" id="freg"><summary>${esc(regLbl)}</summary><div class="pop">
    <label><input type="checkbox" data-all ${S.regions.size===reg.length?'checked':''}> All</label>
    ${reg.map(r=>`<label><input type="checkbox" value="${r}" ${S.regions.has(r)?'checked':''}> ${r}</label>`).join('')}</div></details></div>`:''}
  <label class="f">Business unit<select id="fbu">${opt('','All units',S.bu)}${M.bus.map(b=>opt(b,b,S.bu)).join('')}</select></label>
  <div class="more ${more?'':'closed'}">
    <label class="f">Category<select id="fcat">${opt('','All categories',S.cat)}${cats.map(c=>opt(c,c,S.cat)).join('')}</select></label>
    <label class="f">Source<select id="ftype">${opt('','In-house and out-sourced',S.type)}${opt('In-house','In-house',S.type)}${opt('Out-sourced','Out-sourced',S.type)}</select></label>
  </div>
  ${more&&(S.cat||S.type)?'':`<div class="f"><span>&nbsp;</span><button class="linkbtn" id="fmoreB" type="button">${more?'Fewer filters':'More filters'}</button></div>`}
  <span class="spacer"></span>
  <div class="f">Show<div class="seg" id="fmet">${Object.keys(MET).map(k=>`<button type="button" data-m="${k}" class="${S.metric===k?'on':''}">${k==='n'?'Net value':k==='s'?'Sales-out':'Units'}</button>`).join('')}</div></div>
  <div class="f"><span>&nbsp;</span><button class="btn ghost sm" id="freset" type="button">Reset</button></div>`}
function bindFilters(){
  $('#fm1').onchange=e=>{S.m1=+e.target.value;if(S.m2<S.m1)S.m2=S.m1;render()};
  $('#fm2').onchange=e=>{S.m2=+e.target.value;if(S.m1>S.m2)S.m1=S.m2;render()};
  $('#fbu').onchange=e=>{S.bu=e.target.value;S.cat='';render()};
  $('#fcat').onchange=e=>{S.cat=e.target.value;render()};
  $('#ftype').onchange=e=>{S.type=e.target.value;render()};
  $('#fmet').onclick=e=>{const b=e.target.closest('button');if(b){S.metric=b.dataset.m;render()}};
  $('#freset').onclick=()=>{resetFilters();MORE=false;render()};
  if($('#fmoreB'))$('#fmoreB').onclick=()=>{MORE=!MORE;render()};
  const d=$('#freg');if(!d)return;
  d.addEventListener('change',e=>{const t=e.target;if(t.dataset.all!==undefined){S.regions=new Set(t.checked?allowedRegions():[])}
    else{t.checked?S.regions.add(t.value):S.regions.delete(t.value)}
    render();const nd=$('#freg');if(nd)nd.open=true});
}
document.addEventListener('click',e=>{
  const d=$('#freg');if(d&&d.open&&!d.contains(e.target))d.open=false;
  const u=$('#um');if(u&&u.open&&!u.contains(e.target))u.open=false});

/* ---------- CSV ---------- */
function csv(name,head,rows){const q=v=>{v=v==null?'':String(v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
  const txt='\ufeff'+[head,...rows].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:'text/csv;charset=utf-8'}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}

/* ---------- pages ---------- */
function emptyState(el){el.innerHTML='<div class="panel empty">No sales match these filters. Widen the period or clear a filter.</div>'}

const BUC=['#104A82','#F58220','#0E8C7A','#5B9BD5','#8A6FB8'];
function buColor(b){const i=M.bus.indexOf(b);return BUC[(i<0?4:i)%BUC.length]}
function pageOverview(el){
  const rows=rowsF(false);if(!rows.length)return emptyState(el);
  const t=total(rows),k=mk(),g=growth(t.cy[k],t.py[k]);
  const active=new Set(rows.filter(r=>r[2]===M.cy&&r[4]>0).map(r=>r[0])).size;
  const activeP=new Set(rows.filter(r=>r[2]===M.py&&r[4]>0).map(r=>r[0])).size;
  const apC=t.cy.u?t.cy.n/t.cy.u:0,apP=t.py.u?t.py.n/t.py.u:0;
  const chip=g===null?'<span class="chip up">New sales</span>':`<span class="chip ${g>=0?'up':'down'}">${g>=0?'▲':'▼'} ${(Math.abs(g)*100).toFixed(1)}% vs ${M.py}</span>`;
  const kp=(l,c,p,f,lead)=>`<div class="kpi${lead?' lead':''}"><div class="l">${l}</div><div class="v num">${f(c)}</div><div class="d num">${gtxt(growth(c,p))} <span class="muted">from ${f(p)}</span></div></div>`;
  const bu=group(rows,r=>M.P[r[0]].bu),bl=M.bus.filter(b=>bu.has(b)).sort((a,b)=>bu.get(b).cy[k]-bu.get(a).cy[k]);
  const buMax=Math.max(...bl.map(b=>bu.get(b).cy[k]),1);
  const list=prodTable(rows).filter(x=>x.chg!==0).sort((a,b)=>b.chg-a.chg);
  const gains=list.filter(x=>x.chg>0).slice(0,5),drops=list.filter(x=>x.chg<0).slice(-5).reverse();
  const mv=x=>`<div class="mv" data-i="${x.i}"><span>${esc(x.name)}</span><small>${esc(x.bu)}</small><b class="${x.chg>=0?'up':'down'} num">${x.chg>=0?'+':''}${fmtM(x.chg)}</b></div>`;
  el.innerHTML=`
  <div class="hero"><div><h1>${MET[k].label} <em>${fmtM(t.cy[k])}</em> in ${periodShort()}</h1>
    <p>Against ${fmtM(t.py[k])} in the same months of ${M.py}. Nahdi pharmacies, ${S.regions.size===M.R.length?'all regions':[...S.regions].join(', ')}${S.bu?', '+esc(S.bu):''}${S.cat?', '+esc(S.cat):''}.</p></div>${chip}</div>
  <div class="kpis">
    ${kp('Net sale value',t.cy.n,t.py.n,v=>money(v),true)}
    ${kp('Units sold',t.cy.u,t.py.u,compact)}
    ${kp('Average net price',apC,apP,v=>'SAR '+nf2.format(v))}
    ${kp('Products selling',active,activeP,v=>nf0.format(v))}
  </div>
  <div class="grid g32">
    <div class="panel"><h3>Month by month</h3><p class="sub">${MET[k].label}, ${M.cy} against ${M.py}</p><div class="chart tall"><canvas id="c1"></canvas></div></div>
    <div class="panel"><h3>Business units</h3><p class="sub">${MET[k].label} and growth, ${periodShort()}</p><div class="bul">
      ${bl.map(b=>{const o=bu.get(b),sh=t.cy[k]?o.cy[k]/t.cy[k]:0;return `<div class="bur"><span class="n">${esc(b)}</span><span class="g">${gtxt(growth(o.cy[k],o.py[k]))}</span>
        <div class="track"><i style="width:${(o.cy[k]/buMax*100).toFixed(1)}%;background:${buColor(b)}"></i></div>
        <small class="num">${fmtM(o.cy[k])}, ${(sh*100).toFixed(0)}% of total</small></div>`}).join('')}
    </div></div>
  </div>
  <div class="grid g2 stack">
    <div class="panel"><h3>Regions</h3><p class="sub">${MET[k].label}, ${periodShort()} against ${M.py}</p><div class="chart"><canvas id="c3"></canvas></div></div>
    <div class="panel"><h3>Biggest movers</h3><p class="sub">Change in ${MET[k].label.toLowerCase()} by product. Select one for detail.</p>
      <div class="movers"><div>${gains.map(mv).join('')||'<p class="muted">No gains in this view.</p>'}</div><div>${drops.map(mv).join('')||'<p class="muted">No declines in this view.</p>'}</div></div></div>
  </div>`;
  el.querySelectorAll('.mv').forEach(d=>d.onclick=()=>productDetail(+d.dataset.i));
  const all=rowsF(true),cyM=Array(12).fill(0),pyM=Array(12).fill(0);
  all.forEach(r=>{const v=r[MET[k].k];if(r[2]===M.cy)cyM[r[3]-1]+=v;else pyM[r[3]-1]+=v});
  chart('c1',{type:'line',data:{labels:MON,datasets:[
    {label:String(M.cy),data:cyM.map((v,i)=>i<M.maxM?v:null),borderColor:C.navy,backgroundColor:'rgba(16,74,130,.08)',fill:true,borderWidth:2.5,pointRadius:3,pointBackgroundColor:C.navy,tension:.3},
    {label:String(M.py),data:pyM,borderColor:C.soft,borderWidth:2,borderDash:[5,5],pointRadius:0,tension:.3}]},
    options:{interaction:{mode:'index',intersect:false},scales:{y:{beginAtZero:true,ticks:{callback:tickFmt},grid:{color:C.line},border:{display:false}},x:{grid:{display:false}}},
     plugins:{legend:{position:'top',align:'end'},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fmtM(c.parsed.y,true)}`}}}}});
  const rg=group(rows,r=>M.R[r[1]]);const rl=[...rg.keys()].sort((a,b)=>rg.get(b).cy[k]-rg.get(a).cy[k]);
  chart('c3',{type:'bar',data:{labels:rl.map(r=>r[0]+r.slice(1).toLowerCase()),datasets:[
    {label:String(M.py),data:rl.map(r=>rg.get(r).py[k]),backgroundColor:C.soft,borderRadius:4},
    {label:String(M.cy),data:rl.map(r=>rg.get(r).cy[k]),backgroundColor:C.navy,borderRadius:4}]},
    options:{scales:{y:{ticks:{callback:tickFmt},grid:{color:C.line},border:{display:false}},x:{grid:{display:false}}},
     plugins:{legend:{position:'top',align:'end'},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fmtM(c.parsed.y,true)}`,afterBody:it=>{const r=rg.get(rl[it[0].dataIndex]);return 'Growth '+gplain(growth(r.cy[k],r.py[k]))}}}}}});
}

const OPEN=new Set();
function pageBU(el){
  const rows=rowsF(false);if(!rows.length)return emptyState(el);
  const k=mk(),bu=group(rows,r=>M.P[r[0]].bu),cat=group(rows,r=>M.P[r[0]].bu+'|'+M.P[r[0]].cat),t=total(rows);
  const line=(cls,name,o,attr='')=>`<tr class="${cls}" ${attr}><td>${name}</td><td class="num">${nf0.format(o.py.u)}</td><td class="num">${nf0.format(o.cy.u)}</td><td>${gtxt(growth(o.cy.u,o.py.u))}</td><td class="num">${nf0.format(o.py.n)}</td><td class="num">${nf0.format(o.cy.n)}</td><td>${gtxt(growth(o.cy.n,o.py.n))}</td><td class="num">${t.cy[k]?(o.cy[k]/t.cy[k]*100).toFixed(1):'0.0'}%</td></tr>`;
  let body='',exp=[];
  M.bus.filter(b=>bu.has(b)).forEach(b=>{const o=bu.get(b);const open=OPEN.has(b);
    body+=line('bu',(open?'▾ ':'▸ ')+esc(b),o,`data-b="${esc(b)}"`);exp.push([b,'',o]);
    [...cat.keys()].filter(x=>x.startsWith(b+'|')).sort((x,y)=>cat.get(y).cy[k]-cat.get(x).cy[k]).forEach(x=>{
      exp.push([b,x.split('|')[1],cat.get(x)]);if(open)body+=line('cat',esc(x.split('|')[1]),cat.get(x))})});
  body+=line('tot','Total',t);
  el.innerHTML=`<div class="panel"><div class="ph"><div><h3>Business unit and category</h3><p class="sub">${period()}. Values in SAR. Select a unit to show its categories.</p></div>
    <div class="tools"><button class="btn ghost sm" id="expAll" type="button">Expand all</button><button class="btn ghost sm" id="csvBU" type="button">Export CSV</button></div></div>
    <div class="tw"><table><thead><tr><th>Unit / category</th><th>Units ${M.py}</th><th>Units ${M.cy}</th><th>Growth</th><th>Net value ${M.py}</th><th>Net value ${M.cy}</th><th>Growth</th><th>Share</th></tr></thead><tbody id="butb">${body}</tbody></table></div></div>
  <div class="panel" style="margin-top:18px"><h3>Categories ranked</h3><p class="sub">${MET[k].label}, ${period()}</p><div class="chart tall"><canvas id="c5"></canvas></div></div>`;
  $('#butb').onclick=e=>{const tr=e.target.closest('tr[data-b]');if(!tr)return;const b=tr.dataset.b;OPEN.has(b)?OPEN.delete(b):OPEN.add(b);render()};
  $('#expAll').onclick=()=>{const all=M.bus.every(b=>OPEN.has(b));M.bus.forEach(b=>all?OPEN.delete(b):OPEN.add(b));render()};
  $('#csvBU').onclick=()=>csv('bu_category.csv',['Business unit','Category',`Units ${M.py}`,`Units ${M.cy}`,'Units growth',`Net value ${M.py}`,`Net value ${M.cy}`,'Net growth'],
    exp.map(([b,c,o])=>[b,c||'(all)',o.py.u,o.cy.u,gplain(growth(o.cy.u,o.py.u)),o.py.n.toFixed(2),o.cy.n.toFixed(2),gplain(growth(o.cy.n,o.py.n))]));
  const cl=[...cat.keys()].sort((x,y)=>cat.get(y).cy[k]-cat.get(x).cy[k]);
  chart('c5',{type:'bar',data:{labels:cl.map(x=>x.split('|')[1]),datasets:[
    {label:String(M.py),data:cl.map(x=>cat.get(x).py[k]),backgroundColor:C.soft},
    {label:String(M.cy),data:cl.map(x=>cat.get(x).cy[k]),backgroundColor:C.navy}]},
    options:{indexAxis:'y',scales:{x:{ticks:{callback:tickFmt},grid:{color:C.line}},y:{grid:{display:false}}},
     plugins:{tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fmtM(c.parsed.x,true)}`,afterBody:it=>{const o=cat.get(cl[it[0].dataIndex]);return 'Growth '+gplain(growth(o.cy[k],o.py[k]))}}}}}});
}

let PSORT={col:'cyv',dir:-1},PQ='',PPAGE=0,PFLAG='';
function prodTable(rows){
  const k=mk(),g=group(rows,r=>r[0]);const t=total(rows);
  const list=[...g.entries()].map(([i,o])=>{const p=M.P[i];return{i,name:p.name,code:p.code,bu:p.bu,cat:p.cat,type:p.type,o,
    pyv:o.py[k],cyv:o.cy[k],chg:o.cy[k]-o.py[k],gr:growth(o.cy[k],o.py[k]),share:t.cy[k]?o.cy[k]/t.cy[k]:0,
    flag:o.py.u>0&&o.cy.u===0?'lost':o.py.u===0&&o.cy.u>0?'new':''}});
  return list}
function pageProducts(el){
  const rows=rowsF(false);if(!rows.length)return emptyState(el);
  const k=mk(),list=prodTable(rows);
  const movers=list.filter(x=>x.chg!==0).sort((a,b)=>b.chg-a.chg);
  const mv=x=>`<div class="mv" data-i="${x.i}"><span>${esc(x.name)}</span><small>${esc(x.bu)}, ${esc(x.cat)}</small><b class="${x.chg>=0?'up':'down'} num">${x.chg>=0?'+':''}${fmtM(x.chg)}</b></div>`;
  el.innerHTML=`<div class="movers">
   <div class="panel"><h3>Largest gains</h3><p class="sub">Change in ${MET[k].label.toLowerCase()}, ${period()}</p>${movers.filter(x=>x.chg>0).slice(0,8).map(mv).join('')||'<p class="muted">No gains.</p>'}</div>
   <div class="panel"><h3>Largest declines</h3><p class="sub">Change in ${MET[k].label.toLowerCase()}, ${period()}</p>${movers.filter(x=>x.chg<0).slice(-8).reverse().map(mv).join('')||'<p class="muted">No declines.</p>'}</div></div>
  <div class="panel" style="margin-top:18px"><div class="ph"><div><h3>All products</h3><p class="sub">${list.length} SKUs. Select a row for its monthly detail.</p></div>
   <div class="tools"><input type="search" id="pq" placeholder="Search product or code" value="${esc(PQ)}">
   <select id="pflag" class="btn ghost sm" style="font-weight:400">${opt('','All SKUs',PFLAG)}${opt('new','New this year',PFLAG)}${opt('lost','No sales this year',PFLAG)}${opt('down','Declining',PFLAG)}</select>
   <button class="btn ghost sm" id="pcsv" type="button">Export CSV</button></div></div>
   <div class="tw"><table><thead id="pth"></thead><tbody id="ptb"></tbody></table></div><div class="pager" id="ppg"></div></div>`;
  el.querySelectorAll('.mv').forEach(d=>d.onclick=()=>productDetail(+d.dataset.i));
  const cols=[['name','Product'],['code','Code'],['bu','Unit'],['cat','Category'],['pyv',`${M.py}`],['cyv',`${M.cy}`],['chg','Change'],['gr','Growth'],['share','Share']];
  const draw=()=>{
    let L=list.filter(x=>(!PQ||(x.name+' '+x.code).toLowerCase().includes(PQ.toLowerCase()))&&(!PFLAG||(PFLAG==='down'?x.chg<0:x.flag===PFLAG)));
    L.sort((a,b)=>{let va=a[PSORT.col],vb=b[PSORT.col];if(va===null)va=Infinity;if(vb===null)vb=Infinity;
      return (typeof va==='string'?va.localeCompare(vb):va-vb)*PSORT.dir});
    const per=25,pages=Math.max(1,Math.ceil(L.length/per));if(PPAGE>=pages)PPAGE=pages-1;
    $('#pth').innerHTML='<tr>'+cols.map(([c,l])=>`<th class="s" data-c="${c}">${l}${PSORT.col===c?(PSORT.dir<0?' ↓':' ↑'):''}</th>`).join('')+'<th>Trend '+M.cy+'</th></tr>';
    $('#ptb').innerHTML=L.slice(PPAGE*per,PPAGE*per+per).map(x=>`<tr class="click" data-i="${x.i}"><td>${esc(x.name)}${x.flag==='new'?'<span class="tag n">New</span>':x.flag==='lost'?'<span class="tag x">No sales</span>':''}</td><td>${esc(x.code||'N/A')}</td><td>${esc(x.bu)}</td><td>${esc(x.cat)}</td><td class="num">${fmtM(x.pyv,true)}</td><td class="num">${fmtM(x.cyv,true)}</td><td class="num ${x.chg>=0?'up':'down'}">${x.chg>=0?'+':''}${fmtM(x.chg,true)}</td><td>${gtxt(x.gr)}</td><td class="num">${(x.share*100).toFixed(1)}%</td><td>${spark(x.i,rows)}</td></tr>`).join('')||'<tr><td colspan="10" class="empty">No products match this search.</td></tr>';
    $('#ppg').innerHTML=`<span>${L.length} shown</span><button class="btn ghost sm" id="pp" ${PPAGE?'':'disabled'} type="button">Previous</button><span>Page ${PPAGE+1} of ${pages}</span><button class="btn ghost sm" id="pn" ${PPAGE<pages-1?'':'disabled'} type="button">Next</button>`;
    $('#pp').onclick=()=>{PPAGE--;draw()};$('#pn').onclick=()=>{PPAGE++;draw()};
    $('#pth').onclick=e=>{const th=e.target.closest('th[data-c]');if(!th)return;const c=th.dataset.c;PSORT=PSORT.col===c?{col:c,dir:-PSORT.dir}:{col:c,dir:['name','code','bu','cat'].includes(c)?1:-1};draw()};
    $('#ptb').onclick=e=>{const tr=e.target.closest('tr[data-i]');if(tr)productDetail(+tr.dataset.i)};
    $('#pcsv').onclick=()=>csv('products.csv',['Product','Code','Business unit','Category','Source',`${MET[k].label} ${M.py}`,`${MET[k].label} ${M.cy}`,'Change','Growth','Share',`Units ${M.py}`,`Units ${M.cy}`],
      L.map(x=>[x.name,x.code,x.bu,x.cat,x.type,x.pyv.toFixed(2),x.cyv.toFixed(2),x.chg.toFixed(2),gplain(x.gr),(x.share*100).toFixed(1)+'%',x.o.py.u,x.o.cy.u]));
  };
  $('#pq').oninput=e=>{PQ=e.target.value;PPAGE=0;draw()};
  $('#pflag').onchange=e=>{PFLAG=e.target.value;PPAGE=0;draw()};
  SPK=null;draw();
}
let SPK=null;
function spark(i,rows){
  if(!SPK){SPK=new Map();rows.forEach(r=>{if(r[2]!==M.cy)return;if(!SPK.has(r[0]))SPK.set(r[0],Array(12).fill(0));SPK.get(r[0])[r[3]-1]+=r[4]})}
  const a=(SPK.get(i)||[]).slice(S.m1-1,S.m2);if(a.length<2)return '';
  const mx=Math.max(...a,1),w=70,h=18,st=w/(a.length-1);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="${C.navy}" stroke-width="1.5" points="${a.map((v,j)=>(j*st).toFixed(1)+','+(h-1-(v/mx)*(h-2)).toFixed(1)).join(' ')}"/></svg>`}

function productDetail(i){
  const p=M.P[i],k=mk();
  const reg=new Set([...S.regions].map(r=>M.R.indexOf(r)));
  const rows=M.rows.filter(r=>r[0]===i&&reg.has(r[1])&&(r[2]===M.cy||r[2]===M.py));
  const cyM=Array(12).fill(0),pyM=Array(12).fill(0);rows.forEach(r=>(r[2]===M.cy?cyM:pyM)[r[3]-1]+=r[MET[k].k]);
  const inP=rows.filter(r=>r[3]>=S.m1&&r[3]<=S.m2),rg=group(inP,r=>M.R[r[1]]),t=total(inP);
  $('#dlgT').textContent=p.name;
  $('#dlgB').innerHTML=`<dl class="pv"><dt>Code</dt><dd>${esc(p.code||'N/A')}</dd><dt>Unit / category</dt><dd>${esc(p.bu)} / ${esc(p.cat)}</dd><dt>Source</dt><dd>${p.type}</dd>
   <dt>${MET[k].label}</dt><dd class="num">${fmtM(t.cy[k],true)} vs ${fmtM(t.py[k],true)} ${gtxt(growth(t.cy[k],t.py[k]))}</dd></dl>
   <div class="chart"><canvas id="dc1"></canvas></div>
   <div class="tw" style="margin-top:14px"><table><thead><tr><th>Region</th><th>Units ${M.py}</th><th>Units ${M.cy}</th><th>${M.py}</th><th>${M.cy}</th><th>Growth</th></tr></thead><tbody>
   ${[...rg.entries()].sort((a,b)=>b[1].cy[k]-a[1].cy[k]).map(([r,o])=>`<tr><td>${r}</td><td class="num">${nf0.format(o.py.u)}</td><td class="num">${nf0.format(o.cy.u)}</td><td class="num">${fmtM(o.py[k],true)}</td><td class="num">${fmtM(o.cy[k],true)}</td><td>${gtxt(growth(o.cy[k],o.py[k]))}</td></tr>`).join('')}</tbody></table></div>`;
  dlg.showModal();
  const old=CH.findIndex(c=>c.canvas&&c.canvas.id==='dc1');if(old>-1){CH[old].destroy();CH.splice(old,1)}
  chart('dc1',{type:'bar',data:{labels:MON,datasets:[{label:String(M.py),data:pyM,backgroundColor:C.soft},{label:String(M.cy),data:cyM.map((v,j)=>j<M.maxM?v:null),backgroundColor:C.navy}]},
    options:{scales:{y:{ticks:{callback:tickFmt},grid:{color:C.line}},x:{grid:{display:false}}},plugins:{tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fmtM(c.parsed.y,true)}`}}}}});
}

function heat(g){if(g===null)return 'background:#EAF1F8';const v=Math.max(-.5,Math.min(.5,g))/.5;
  const mix=(a,b,t)=>Math.round(a+(b-a)*t);
  const [r,gg,b]=v>=0?[mix(255,14,v*.8),mix(255,124,v*.8),mix(255,74,v*.8)]:[mix(255,192,-v*.8),mix(255,57,-v*.8),mix(255,43,-v*.8)];
  return `background:rgb(${r},${gg},${b});color:${Math.abs(v)>.6?'#fff':'inherit'}`}
function pageRegions(el){
  const rows=rowsF(false);if(!rows.length)return emptyState(el);
  const k=mk(),rg=group(rows,r=>M.R[r[1]]),rb=group(rows,r=>M.R[r[1]]+'|'+M.P[r[0]].bu),t=total(rows);
  const regs=[...rg.keys()].sort((a,b)=>rg.get(b).cy[k]-rg.get(a).cy[k]);const bus=M.bus.filter(b=>rows.some(r=>M.P[r[0]].bu===b));
  el.innerHTML=`<div class="grid g2">
  <div class="panel"><h3>Region ranking</h3><p class="sub">${MET[k].label}, ${period()}</p><div class="tw"><table><thead><tr><th>Region</th><th>${M.py}</th><th>${M.cy}</th><th>Growth</th><th>Share</th><th></th></tr></thead><tbody>
   ${regs.map(r=>{const o=rg.get(r),sh=t.cy[k]?o.cy[k]/t.cy[k]:0;return `<tr class="click" data-r="${r}"><td>${r}</td><td class="num">${fmtM(o.py[k])}</td><td class="num">${fmtM(o.cy[k])}</td><td>${gtxt(growth(o.cy[k],o.py[k]))}</td><td class="num">${(sh*100).toFixed(1)}%</td><td><div class="bar"><i style="width:${(sh*100/Math.max(...regs.map(x=>rg.get(x).cy[k]/t.cy[k]))).toFixed(1)}%"></i></div></td></tr>`}).join('')}
   </tbody></table></div></div>
  <div class="panel"><h3>Growth by region and unit</h3><p class="sub">Green is growth, red is decline. Colour caps at ±50%.</p><div class="tw"><table><thead><tr><th>Region</th>${bus.map(b=>`<th>${esc(b)}</th>`).join('')}<th>Total</th></tr></thead><tbody>
   ${regs.map(r=>`<tr><td>${r}</td>${bus.map(b=>{const o=rb.get(r+'|'+b);if(!o)return '<td>–</td>';const g=growth(o.cy[k],o.py[k]);return `<td class="num" style="${heat(g)}">${gplain(g)}</td>`}).join('')}<td class="num" style="${heat(growth(rg.get(r).cy[k],rg.get(r).py[k]))}"><b>${gplain(growth(rg.get(r).cy[k],rg.get(r).py[k]))}</b></td></tr>`).join('')}
   </tbody></table></div></div></div>
  <div class="panel" style="margin-top:18px"><div class="ph"><div><h3 id="rdT"></h3><p class="sub">Top products and monthly trend. Select a region above to switch.</p></div></div>
   <div class="grid g2"><div class="chart"><canvas id="c6"></canvas></div><div class="tw" id="rdTop"></div></div></div>`;
  const drawR=reg=>{
    CH.filter(c=>c.canvas.id==='c6').forEach(c=>c.destroy());CH=CH.filter(c=>c.canvas.id!=='c6');
    $('#rdT').textContent=reg;const ri=M.R.indexOf(reg);
    const all=rowsF(true).filter(r=>r[1]===ri),cyM=Array(12).fill(0),pyM=Array(12).fill(0);
    all.forEach(r=>(r[2]===M.cy?cyM:pyM)[r[3]-1]+=r[MET[k].k]);
    chart('c6',{type:'line',data:{labels:MON,datasets:[{label:String(M.cy),data:cyM.map((v,j)=>j<M.maxM?v:null),borderColor:C.navy,backgroundColor:C.navy,borderWidth:2.5,tension:.25},{label:String(M.py),data:pyM,borderColor:C.soft,backgroundColor:C.soft,borderDash:[5,4],tension:.25}]},
      options:{interaction:{mode:'index',intersect:false},scales:{y:{ticks:{callback:tickFmt},grid:{color:C.line}},x:{grid:{display:false}}},plugins:{tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fmtM(c.parsed.y,true)}`}}}}});
    const pl=prodTable(rows.filter(r=>r[1]===ri)).sort((a,b)=>b.cyv-a.cyv).slice(0,10);
    $('#rdTop').innerHTML=`<table><thead><tr><th>Top 10 products</th><th>${M.cy}</th><th>Growth</th></tr></thead><tbody>${pl.map(x=>`<tr class="click" data-i="${x.i}"><td>${esc(x.name)}</td><td class="num">${fmtM(x.cyv)}</td><td>${gtxt(x.gr)}</td></tr>`).join('')}</tbody></table>`;
    $('#rdTop').onclick=e=>{const tr=e.target.closest('tr[data-i]');if(tr)productDetail(+tr.dataset.i)};
  };
  el.querySelectorAll('tr[data-r]').forEach(tr=>tr.onclick=()=>drawR(tr.dataset.r));
  drawR(regs[0]);
}

function pv(rows){const g=group(rows,r=>r[0]);let vol=0,pr=0;
  g.forEach(o=>{const pp=o.py.u?o.py.n/o.py.u:(o.cy.u?o.cy.n/o.cy.u:0);const v=(o.cy.u-o.py.u)*pp;vol+=v;pr+=(o.cy.n-o.py.n)-v});
  const t=total(rows);return{py:t.py.n,cy:t.cy.n,vol,pr}}
function pagePV(el){
  const rows=rowsF(false);if(!rows.length)return emptyState(el);
  const a=pv(rows),bu=M.bus.map(b=>[b,pv(rows.filter(r=>M.P[r[0]].bu===b))]).filter(x=>x[1].py||x[1].cy);
  el.innerHTML=`<div class="grid g32"><div class="panel"><h3>What moved net sale value</h3><p class="sub">${period()}, SAR</p><div class="chart tall"><canvas id="c7"></canvas></div></div>
  <div class="panel"><h3>How to read this</h3><dl class="pv"><dt>${M.py} net value</dt><dd class="num">${money(a.py,true)}</dd><dt>Volume effect</dt><dd class="num ${a.vol>=0?'up':'down'}">${a.vol>=0?'+':''}${money(a.vol,true)}</dd><dt>Price and mix effect</dt><dd class="num ${a.pr>=0?'up':'down'}">${a.pr>=0?'+':''}${money(a.pr,true)}</dd><dt>${M.cy} net value</dt><dd class="num">${money(a.cy,true)}</dd></dl>
   <p class="muted" style="margin:0">Volume effect is the change in units at last year's average net price, worked out per SKU and added up. Price and mix is everything else.</p>
   <p class="note">The source file holds one reference net price per SKU for both years, so the price effect mostly reflects shifts in product mix rather than list-price changes.</p></div></div>
  <div class="panel" style="margin-top:18px"><h3>By business unit</h3><p class="sub">${period()}, SAR</p><div class="tw"><table><thead><tr><th>Unit</th><th>${M.py}</th><th>Volume effect</th><th>Price and mix</th><th>${M.cy}</th><th>Growth</th></tr></thead><tbody>
  ${bu.map(([b,x])=>`<tr><td>${esc(b)}</td><td class="num">${nf0.format(x.py)}</td><td class="num ${x.vol>=0?'up':'down'}">${nf0.format(x.vol)}</td><td class="num ${x.pr>=0?'up':'down'}">${nf0.format(x.pr)}</td><td class="num">${nf0.format(x.cy)}</td><td>${gtxt(growth(x.cy,x.py))}</td></tr>`).join('')}
  <tr class="tot"><td>Total</td><td class="num">${nf0.format(a.py)}</td><td class="num">${nf0.format(a.vol)}</td><td class="num">${nf0.format(a.pr)}</td><td class="num">${nf0.format(a.cy)}</td><td>${gtxt(growth(a.cy,a.py))}</td></tr></tbody></table></div></div>`;
  const s1=a.py,s2=a.py+a.vol,s3=s2+a.pr;
  chart('c7',{type:'bar',data:{labels:[`${M.py}`,'Volume','Price and mix',`${M.cy}`],datasets:[{data:[[0,s1],[s1,s2],[s2,s3],[0,a.cy]],
    backgroundColor:[C.soft,a.vol>=0?C.up:C.down,a.pr>=0?C.up:C.down,C.navy],barPercentage:.6}]},
    options:{plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>{const v=[a.py,a.vol,a.pr,a.cy][c.dataIndex];return money(v,true)}}}},
     scales:{y:{beginAtZero:true,ticks:{callback:v=>compact(v)},grid:{color:C.line}},x:{grid:{display:false}}}}});
}

/* ---------- admin: data ---------- */
function pageData(el){
  const zp=M.P.filter((p,i)=>M.rows.some(r=>r[0]===i&&r[4]>0&&r[6]===0)).map(p=>p.name);
  const nc=M.P.filter(p=>!p.code).map(p=>p.name);
  const yrs=[...new Set(M.rows.map(r=>r[2]))].sort();
  el.innerHTML=`<div class="grid g2">
  <div class="panel"><h3>Current data</h3><dl class="pv"><dt>Source file</dt><dd>${esc(DS.src||'')}</dd><dt>Loaded</dt><dd>${esc(DS.at||'')}</dd><dt>Rows</dt><dd class="num">${nf0.format(M.rows.length)}</dd><dt>Products</dt><dd class="num">${M.P.length}</dd><dt>Regions</dt><dd>${M.R.join(', ')}</dd><dt>Years</dt><dd>${yrs.join(', ')}</dd><dt>Latest month</dt><dd>${MONL[M.maxM-1]} ${M.cy}</dd></dl>
   <h3 style="margin-top:18px">Upload history</h3><div class="tw" id="hist"><p class="muted">Loading…</p></div></div>
  <div class="panel"><h3>Load a new month</h3><p class="sub">Upload the Nahdi sell-out workbook (.xlsx). The sheet must be named "Nahdi Sales Out". Save it in Excel first so formula values are stored.</p>
   <label class="drop" id="drop"><input type="file" id="file" accept=".xlsx" hidden>Drop the .xlsx file here, or select to browse</label><div id="prev"></div></div></div>
  <div class="panel" style="margin-top:18px"><h3>Data checks</h3><p class="sub">Items to correct in the source file</p>
   <dl class="pv"><dt>Products without Jamjoom code</dt><dd>${nc.length?nc.map(esc).join('<br>'):'None'}</dd>
   <dt>Products selling with zero net price</dt><dd>${zp.length?zp.map(esc).join('<br>'):'None'}</dd></dl></div>`;
  api('/api/admin/history').then(r=>{const h=$('#hist');if(!h)return;
    h.innerHTML=r.history.length?`<table><thead><tr><th>File</th><th>Rows</th><th>Latest</th><th>By</th><th>Date</th></tr></thead><tbody>${r.history.map(x=>`<tr><td>${esc(x.file)}</td><td class="num">${nf0.format(x.rows)}</td><td>${esc(x.latest)}</td><td>${esc(x.by)}</td><td>${esc(x.at.slice(0,16).replace('T',' '))}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">No uploads yet. The dashboard is showing the starting data.</p>'}).catch(e=>{const h=$('#hist');if(h)h.innerHTML=`<p class="err">${esc(e.message)}</p>`});
  const drop=$('#drop'),fi=$('#file');
  ['dragover','dragenter'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over')}));
  ['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over')}));
  drop.addEventListener('drop',e=>{if(e.dataTransfer.files[0])sendFile(e.dataTransfer.files[0])});
  fi.onchange=()=>{if(fi.files[0])sendFile(fi.files[0]);fi.value=''};
}
async function sendFile(f){
  const pv=$('#prev');pv.innerHTML='<p class="muted">Uploading and checking the file…</p>';
  const fd=new FormData();fd.append('file',f);
  let r;try{r=await api('/api/admin/upload',{method:'POST',body:fd})}catch(e){pv.innerHTML=`<p class="err">${esc(e.message)}</p>`;return}
  const s=r.summary;
  pv.innerHTML=`<dl class="pv"><dt>File</dt><dd>${esc(s.fileName)}</dd><dt>Rows</dt><dd class="num">${nf0.format(s.rowsRead)} read, ${nf0.format(s.rowsKept)} kept</dd><dt>Products</dt><dd class="num">${s.products}</dd><dt>Regions</dt><dd>${esc(s.regions.join(', '))}</dd><dt>Years</dt><dd>${s.years.join(', ')}</dd><dt>Latest month</dt><dd>${MONL[s.latestMonth-1]||'?'} ${s.currentYear}</dd><dt>${s.currentYear} net value</dt><dd class="num">${money(s.currentYearNet,true)}</dd></dl>
    ${s.recalculated?`<p class="note">${nf0.format(s.recalculated)} rows had no stored formula value, so values were recalculated from units and price.</p>`:''}
    <div class="tools" style="margin-top:10px"><button class="btn accent" id="apply" type="button">Replace data for everyone</button><button class="btn ghost" id="cancel" type="button">Cancel</button></div>`;
  $('#apply').onclick=async()=>{$('#apply').disabled=true;
    try{await api(`/api/admin/upload/${r.id}/confirm`,{method:'POST'});DS=await api('/api/data');buildModel();resetFilters();render();toast('Data replaced')}
    catch(e){pv.insertAdjacentHTML('beforeend',`<p class="err">${esc(e.message)}</p>`);$('#apply').disabled=false}};
  $('#cancel').onclick=()=>{pv.innerHTML=''};
}

/* ---------- admin: users ---------- */
let ULIST=[];
async function pageUsers(el){
  el.innerHTML='<div class="panel loading">Loading users…</div>';
  try{ULIST=(await api('/api/admin/users')).users}catch(e){el.innerHTML=`<div class="panel err">${esc(e.message)}</div>`;return}
  if(CUR!=='users')return;
  el.innerHTML=`<div class="panel"><div class="ph"><div><h3>Users</h3><p class="sub">Admins can load data and manage users. Viewers see the dashboard only, limited to their regions.</p></div>
   <div class="tools"><button class="btn" id="nu" type="button">Add user</button></div></div>
   <div class="tw"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Regions</th><th>Status</th><th></th></tr></thead><tbody>
   ${ULIST.map((u,i)=>`<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${u.role==='admin'?'Admin':'Viewer'}</td><td>${u.regions==='ALL'?'All':esc(u.regions.join(', '))}</td><td>${u.active?(u.mustChange?'Password change pending':'Active'):'<span class="down">Disabled</span>'}</td>
   <td><button class="btn ghost sm" data-e="${i}" type="button">Edit</button> ${u.id===ME.id?'':`<button class="btn warn sm" data-d="${i}" type="button">Delete</button>`}</td></tr>`).join('')}
   </tbody></table></div></div>`;
  $('#nu').onclick=()=>userForm(-1);
  el.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>userForm(+b.dataset.e));
  el.querySelectorAll('[data-d]').forEach(b=>b.onclick=async()=>{const u=ULIST[+b.dataset.d];if(!confirm(`Delete ${u.name}?`))return;
    try{await api('/api/admin/users/'+u.id,{method:'DELETE'});toast('User deleted');render()}catch(e){toast(e.message)}});
}
function userForm(i){
  const u=i>=0?ULIST[i]:{name:'',username:'',role:'user',regions:'ALL',active:true};
  const self=i>=0&&u.id===ME.id;
  $('#dlgT').textContent=i>=0?'Edit user':'Add user';
  $('#dlgB').innerHTML=`<form id="uf">
   <label class="field"><span>Full name</span><input id="un" value="${esc(u.name)}" required maxlength="80"></label>
   <label class="field"><span>Username</span><input id="uu" value="${esc(u.username)}" required autocomplete="off" pattern="[A-Za-z0-9._\\-]{3,40}"></label>
   <label class="field"><span>${i>=0?'New password (leave blank to keep)':'Temporary password'}</span><input id="upw" type="password" minlength="8" ${i>=0?'':'required'} autocomplete="new-password"></label>
   ${self?'':'<p class="muted" style="margin:-6px 0 12px;font-size:12.5px">The user will be asked to change a password you set here.</p>'}
   <label class="field"><span>Role</span><select id="ur" ${self?'disabled':''}><option value="user"${u.role==='user'?' selected':''}>Viewer</option><option value="admin"${u.role==='admin'?' selected':''}>Admin</option></select></label>
   <div class="field"><span>Regions</span><div class="chk"><label><input type="checkbox" id="uall" ${u.regions==='ALL'?'checked':''}> All regions</label>
   ${M.R.map(r=>`<label><input type="checkbox" class="ureg" value="${r}" ${u.regions==='ALL'||u.regions.includes(r)?'checked':''}> ${r}</label>`).join('')}</div></div>
   <label class="field" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="ua" ${u.active?'checked':''} ${self?'disabled':''} style="width:auto"> <span style="margin:0">Active</span></label>
   <div class="err" id="uerr"></div><button class="btn" type="submit">${i>=0?'Save changes':'Add user'}</button></form>`;
  dlg.showModal();
  $('#uall').onchange=e=>document.querySelectorAll('.ureg').forEach(c=>c.checked=e.target.checked);
  document.querySelectorAll('.ureg').forEach(c=>c.onchange=()=>{$('#uall').checked=[...document.querySelectorAll('.ureg')].every(x=>x.checked)});
  $('#uf').onsubmit=async e=>{e.preventDefault();
    const regs=[...document.querySelectorAll('.ureg:checked')].map(c=>c.value);
    const body={name:$('#un').value,username:$('#uu').value,password:$('#upw').value||undefined,role:$('#ur').value,
      regions:$('#uall').checked?'ALL':regs,active:$('#ua').checked};
    try{const r=await api(i>=0?'/api/admin/users/'+u.id:'/api/admin/users',{method:i>=0?'PUT':'POST',body});
      if(self){ME=r.user}
      dlg.close();toast(i>=0?'Changes saved':'User added');start(ME);go('users')}
    catch(err){$('#uerr').textContent=err.message}};
}

/* ---------- boot ---------- */
(async()=>{try{const r=await api('/api/me');await enter(r.user)}catch(e){showLogin('')}})();
