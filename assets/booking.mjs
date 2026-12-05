
{
const ICON={
 swap:'<path d="M5 9h11l-3-3M19 15H8l3 3" stroke="#fdca00" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
 tyre:'<circle cx="12" cy="12" r="8.5" stroke="#fdca00" stroke-width="2.2" fill="none"/><circle cx="12" cy="12" r="3.5" fill="#fdca00"/>',
 nail:'<path d="M7 17l8-8M13 7l4 4" stroke="#fdca00" stroke-width="2.2" stroke-linecap="round"/><circle cx="7" cy="17" r="2" fill="#fdca00"/>',
 bal:'<path d="M12 4v16M5 8h14M5 8l-2.5 6h5zM19 8l-2.5 6h5z" stroke="#fdca00" stroke-width="2" fill="none" stroke-linejoin="round"/>',
 align:'<path d="M4 12h16M8 7v10M16 7v10" stroke="#fdca00" stroke-width="2.2" stroke-linecap="round"/>',
 box:'<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8" stroke="#fdca00" stroke-width="2" fill="none" stroke-linejoin="round"/>'
};
const SERV=[
 {id:'cambio',n:'Cambio gomme stagionale',d:'Estive ↔ invernali, con equilibratura',m:45,i:'swap'},
 {id:'nuove',n:'Montaggio gomme nuove',d:'Smontaggio, montaggio ed equilibratura',m:60,i:'tyre'},
 {id:'foratura',n:'Riparazione foratura',d:'Controllo e riparazione dello pneumatico',m:30,i:'nail'},
 {id:'equil',n:'Equilibratura',d:'Se senti vibrazioni sul volante',m:30,i:'bal'},
 {id:'conv',n:'Convergenza',d:'Se l\'auto tira da un lato',m:45,i:'align'},
 {id:'deposito',n:'Deposito gomme',d:'Custodiamo noi le gomme fuori stagione',m:30,i:'box'}
];
const S={step:1,svc:null,day:null,time:null,f:{nome:'',tel:'',targa:'',auto:'',misura:'',note:''}};
const app=document.getElementById('app');
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hm=m=>Math.floor(m/60)+':'+String(m%60).padStart(2,'0');
const key=d=>d.toISOString().slice(0,10);
let DAYS=[], config, availability=[], requestId=null, challenge=null, widget=null, stateMessage='', inFlight=false;
const note=document.getElementById('booking-note');
function focusStep(){
  const heading=app.querySelector('h2');
  if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
  const move=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  app.scrollIntoView({behavior:move,block:'start'});
}
function removeChallenge(){
  if(widget!==null&&window.turnstile)window.turnstile.remove(widget);
  widget=null;challenge=null;
}
const fmt=(d,options)=>d.toLocaleDateString('it-IT',{...options,timeZone:'UTC'});
async function api(op,{params={},body}={}){
  const res=await fetch('/api/dpm?'+new URLSearchParams({op,...params}),body===undefined?{}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const result=await res.json().catch(()=>({}));
  if(!res.ok) throw Object.assign(new Error(result.error||'Servizio temporaneamente non disponibile.'),{status:res.status});
  return result;
}
function slots(d){
  const rows=availability.filter(r=>r.day===key(d)).map(r=>({ok:true,t:r.minute}));
  return [false,true].map(pm=>({pm,list:rows.filter(r=>(r.t>=720)===pm)})).filter(p=>p.list.length);
}
async function loadSlots(){
  app.innerHTML='<div class="booking-loader" role="status"><h2>Controllo gli orari disponibili…</h2></div>';
  try {
    availability=await api('slots',{params:{service:S.svc}});
    S.step=2;render();focusStep();
  } catch(e) { app.innerHTML='<h2>Non riesco a caricare gli orari</h2><p>'+esc(e.message)+'</p><button class="btn retry" id="retry-slots">Riprova</button><button class="btn ghost retry" id="services">Cambia servizio</button>'; }
}
let captchaLoad;
async function setupChallenge(){
  if(!config.siteKey)return;
  challenge=null;widget=null;
  try {
    if(!captchaLoad) captchaLoad=new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      const timer=setTimeout(()=>reject(new Error('timeout')),10000);
      tag.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      tag.onload=()=>{clearTimeout(timer);window.turnstile.ready(resolve)};
      tag.onerror=()=>{clearTimeout(timer);tag.remove();reject(new Error('captcha'))};
      document.head.append(tag);
    }).catch(e=>{captchaLoad=null;throw e;});
    await captchaLoad;
    if(S.step!==4||!document.querySelector('#captcha')||widget!==null)return;
    const btn=document.querySelector('#next');
    widget=window.turnstile.render('#captcha',{sitekey:config.siteKey,action:'booking',
      callback:t=>{challenge=t;btn.disabled=false;},
      'expired-callback':()=>{challenge=null;btn.disabled=true;},
      'error-callback':()=>{challenge=null;btn.disabled=true;document.querySelector('#msg').textContent='Verifica non disponibile. Ricarica la pagina o passa in officina.';}
    });
  } catch {
    const msg=document.querySelector('#msg');if(msg)msg.textContent='Verifica non disponibile. Ricarica la pagina o passa in officina.';
  }
}
async function submit(){
  if(inFlight||config.siteKey&&!challenge)return;
  const btn=document.querySelector('#next');
  btn.disabled=true;btn.textContent='Salvataggio…';inFlight=true;
  const back=document.querySelector('#back');back.disabled=true;
  requestId??=crypto.randomUUID();
  try {
    S.confirmed=await api('booking',{body:{requestId,challenge,service:S.svc,day:key(DAYS[S.day]),minute:S.time,
      name:S.f.nome,phone:S.f.tel,plate:S.f.targa,model:S.f.auto,tyreSize:S.f.misura,notes:S.f.note}});
    removeChallenge();S.step=5;render();focusStep();
  } catch(e) {
    if(e.status===409){removeChallenge();S.time=null;requestId=null;stateMessage=e.message;await loadSlots();}
    else {
      btn.textContent='Conferma prenotazione';back.disabled=false;
      document.querySelector('#msg').textContent=e.message;
      if(widget!==null){challenge=null;window.turnstile.reset(widget);}
      else btn.disabled=false;
    }
  } finally {inFlight=false;}
}
const freeCount=d=>slots(d).reduce((n,p)=>n+p.list.filter(s=>s.ok).length,0);
const fmtDay=d=>fmt(d,{weekday:'long',day:'numeric',month:'long'});
const prog=()=>'<div class="prog">'+[1,2,3,4].map(i=>'<i class="'+(i<=S.step?'on':'')+'"></i>').join('')+'</div><p class="step-lbl">Passo '+S.step+' di 4</p>';

function render(){
  if(S.step===1){
    app.innerHTML=prog()+'<h2>Di cosa ha bisogno la tua auto?</h2><div class="svc">'+SERV.map(s=>
      '<button class="opt'+(S.svc===s.id?' sel':'')+'" data-s="'+s.id+'"><span class="ico"><svg viewBox="0 0 24 24">'+ICON[s.i]+'</svg></span><span><strong>'+s.n+'</strong><small>'+s.d+' · circa '+s.m+' min</small></span></button>').join('')+
      '</div><div class="nav"><button class="btn" id="next" '+(S.svc?'':'disabled')+'>Avanti</button></div>';
  }
  if(S.step===2){
    const sel=S.day!=null?DAYS[S.day]:null;
    let html=prog()+'<h2>Scegli giorno e orario</h2><div class="days" id="days">'+DAYS.map((d,i)=>{
      const off=!freeCount(d);
      return '<button class="day'+(S.day===i?' sel':'')+'" data-d="'+i+'" '+(off?'disabled':'')+'><small>'+fmt(d,{weekday:'short'})+'</small><b>'+d.getUTCDate()+'</b><small>'+fmt(d,{month:'short'})+'</small></button>'}).join('')+'</div>';
    if(stateMessage) html+='<p class="msg" role="alert">'+esc(stateMessage)+'</p>';
    if(!availability.length)html+='<p class="empty">Nessun orario disponibile nei prossimi 21 giorni per questo servizio.</p>';
    else if(!sel)html+='<div class="empty">Tocca un giorno qui sopra per vedere gli orari liberi.</div>';
    else{
      html+='<p class="month">'+fmtDay(sel)+'</p>';
      for(const p of slots(sel)){
        html+='<p class="part">'+(p.pm?'Pomeriggio':'Mattina')+'</p><div class="slots">'+p.list.map(s=>'<button class="slot'+(S.time===s.t?' sel':'')+'" data-t="'+s.t+'" '+(s.ok?'':'disabled')+'>'+hm(s.t)+'</button>').join('')+'</div>';
      }
    }
    app.innerHTML=html+'<div class="nav"><button class="btn ghost" id="back">Indietro</button><button class="btn" id="next" '+(S.time!=null?'':'disabled')+'>Avanti</button></div>';
    const sd=app.querySelector('.day.sel');
    const strip=app.querySelector('.days');
    if(sd&&strip){
      const offset=sd.offsetLeft-strip.offsetLeft;
      if(offset<strip.scrollLeft||offset+sd.offsetWidth>strip.scrollLeft+strip.clientWidth)
        strip.scrollLeft=Math.max(0,offset-strip.clientWidth/2+sd.offsetWidth/2);
    }
  }
  if(S.step===3){
    const f=S.f,inp=(id,lab,ph,type,opt)=>'<label for="'+id+'">'+lab+(opt?' <em>(facoltativo)</em>':'')+'</label><input id="'+id+'" type="'+(type||'text')+'" placeholder="'+ph+'" value="'+esc(f[id])+'">';
    app.innerHTML=prog()+'<h2>I tuoi dati</h2>'+inp('nome','Nome e cognome','Mario Rossi')+inp('tel','Telefono','333 123 4567','tel')+
      '<div class="row2"><div>'+inp('targa','Targa','AB123CD')+'</div><div>'+inp('auto','Modello auto','Fiat Panda',null,true)+'</div></div>'+
      inp('misura','Misura gomme','es. 175/65 R14',null,true)+'<label for="note">Note <em>(facoltativo)</em></label><textarea id="note" rows="3" placeholder="Es. ho già le gomme in deposito da voi">'+esc(f.note)+'</textarea>'+
      '<p class="msg" id="msg" role="alert"></p>'+(config.privacy?'<p class="note booking-notice">Usiamo i tuoi dati per gestire l’appuntamento. <a href="'+esc(config.privacy)+'" target="_blank" rel="noopener noreferrer">Informativa privacy</a></p>':'')+'<div class="nav"><button class="btn ghost" id="back">Indietro</button><button class="btn" id="next">Avanti</button></div>';
  }
  if(S.step===4){
    const s=SERV.find(x=>x.id===S.svc),f=S.f;
    const r=[['Servizio',s.n],['Quando',fmtDay(DAYS[S.day])+', ore '+hm(S.time)],['Nome',f.nome],['Telefono',f.tel],['Auto',f.targa.toUpperCase()+(f.auto?' · '+f.auto:'')]];
    if(f.misura)r.push(['Misura gomme',f.misura]);if(f.note)r.push(['Note',f.note]);
    app.innerHTML=prog()+'<h2>Controlla e conferma</h2><div class="sum">'+r.map(x=>'<div><span>'+x[0]+'</span><b>'+esc(x[1])+'</b></div>').join('')+
      '</div><div class="booking-notice" id="captcha"></div><p class="msg" id="msg" role="alert"></p><div class="nav"><button class="btn ghost" id="back">Modifica</button><button class="btn" id="next" '+(config.siteKey?'disabled':'')+'>Conferma prenotazione</button></div>';
    setupChallenge();
  }
  if(S.step===5){
    const s=SERV.find(x=>x.id===S.svc);
    app.innerHTML='<div class="done"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#111"/><circle cx="50" cy="50" r="42" fill="none" stroke="#3a3a3a" stroke-width="8" stroke-dasharray="6 5"/><circle cx="50" cy="50" r="30" fill="#fdca00"/><path d="M37 51l9 9 17-19" stroke="#111" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'+
      '<h2>Prenotazione confermata!</h2><p>'+(config.simulation?'Prova registrata per ':'Ti aspettiamo ')+'<b>'+esc(fmtDay(DAYS[S.day]))+' alle '+hm(S.time)+'</b> per: '+esc(s.n.toLowerCase())+'.</p><p>Riferimento <b>'+esc(S.confirmed.id.slice(0,8).toUpperCase())+'</b></p>'+
      (config.simulation?'<p class="note">La prova è visibile nell’agenda, nei richiami e nelle notifiche del gestionale.</p><div class="acts"><a class="btn ghost" href="/gestionale/#job/'+esc(S.confirmed.id)+'" target="_blank" rel="noopener">Apri nel gestionale demo</a></div>'
      :'<div class="acts"><a class="btn wab" href="'+waLink(s)+'" target="_blank" rel="noopener">Scrivi all’officina su WhatsApp</a><a class="btn ghost cal" href="'+calLink(s)+'" target="_blank" rel="noopener">Aggiungi al mio calendario</a></div><p class="note">L’appuntamento è già in agenda.</p>')+
      '<div class="nav"><button class="btn ghost" id="again" style="flex:1">Nuova prenotazione</button></div></div>';
  }
}
function waLink(s){
  const t='Ciao D.P.M. Gomme, vi scrivo per il mio appuntamento '+S.confirmed.id.slice(0,8).toUpperCase()+' del '+fmtDay(DAYS[S.day])+' alle '+hm(S.time)+'.';
  return 'https://wa.me/393928668059?text='+encodeURIComponent(t);
}
function calLink(s){
  const stamp=t=>new Date(t).toISOString().replace(/[-:]|\.\d{3}/g,'');
  return 'https://calendar.google.com/calendar/render?'+new URLSearchParams({action:'TEMPLATE',text:'D.P.M. Gomme – '+s.n,
    dates:stamp(S.confirmed.starts_at)+'/'+stamp(S.confirmed.ends_at),ctz:'Europe/Rome',
    location:'Via S. Marco 33/A, 63900 Fermo FM',details:'Per spostare: 392 866 8059'});
}
function readForm(){for(const k of Object.keys(S.f)){const el=document.getElementById(k);if(el&&S.f[k]!==el.value.trim()){S.f[k]=el.value.trim();requestId=null;}}}
function validate(){
  readForm();let bad=[];
  if(S.f.nome.length<3)bad.push('nome');
  if(S.f.tel.replace(/\D/g,'').length<9)bad.push('tel');
  if(S.f.targa.replace(/\s/g,'').length<5)bad.push('targa');
  for(const k of ['nome','tel','targa'])document.getElementById(k).classList.toggle('err',bad.includes(k));
  document.getElementById('msg').textContent=bad.length?'Controlla i campi in rosso: nome, telefono e targa servono per la prenotazione.':'';
  return !bad.length;
}
app.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.s){S.svc=b.dataset.s;S.day=null;S.time=null;requestId=null;stateMessage='';render();app.querySelector('.opt.sel')?.focus({preventScroll:true});return}
  if(b.dataset.d){S.day=+b.dataset.d;S.time=null;requestId=null;stateMessage='';render();app.querySelector('.day.sel')?.focus({preventScroll:true});return}
  if(b.dataset.t){S.time=+b.dataset.t;requestId=null;stateMessage='';render();app.querySelector('.slot.sel')?.focus({preventScroll:true});return}
  if(b.id==='back'){if(S.step===3)readForm();if(S.step===4)removeChallenge();S.step--;render();focusStep();return}
  if(b.id==='retry-slots'){loadSlots();return}
  if(b.id==='services'){S.step=1;render();return}
  if(b.id==='next'){if(S.step===1){loadSlots();return}if(S.step===4){submit();return}if(S.step===3&&!validate())return;S.step++;render();focusStep();return}
  if(b.id==='again'){requestId=null;stateMessage='';S.step=1;S.svc=null;S.day=null;S.time=null;S.f={nome:'',tel:'',targa:'',auto:'',misura:'',note:''};render();focusStep()}
});
async function init(){
  try {
    config=await api('config');
    if(!config.enabled) throw new Error('Per fissare un appuntamento contatta l’officina.');
    const start=Date.parse(config.today+'T12:00:00Z');
    DAYS=Array.from({length:21},(_,i)=>new Date(start+i*86400000));
    if(config.simulation){
      document.getElementById('simulation-banner').hidden=false;
      document.getElementById('opening-hours').textContent='Calendario di prova · tutti i giorni, dalle 9:00 alle 19:30';
    }
    render();
  } catch(e) {app.innerHTML='<h2>Prenotazioni online non disponibili</h2><p>'+esc(e.message)+'</p><p><a href="tel:+393928668059">Chiama l’officina · 392 866 8059</a></p>';}
}
init();
}
