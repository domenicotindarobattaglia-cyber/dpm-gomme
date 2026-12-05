import { invoiceRates, invoiceTotals } from '/assets/invoice.mjs';

const shell=document.querySelector('#shell'), dialog=document.querySelector('#dialog'), toast=document.querySelector('#toast');
const TZ='Europe/Rome';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash=c=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(Number(c||0)/100);
const dateLabel=(v,options={day:'numeric',month:'short'})=>v?new Intl.DateTimeFormat('it-IT',{...options,timeZone:TZ}).format(new Date(String(v).length===10?v+'T12:00:00Z':v)):'—';
const clock=v=>dateLabel(v,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const localDay=v=>v?new Intl.DateTimeFormat('sv-SE',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v)):'';
const plus=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const minuteStr=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const dateTime=v=>dateLabel(v,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const toCents=v=>/^\d{1,6}(?:[.,]\d{1,2})?$/.test(v)?Math.round(Number(v.replace(',','.'))*100):null;
const paths={
  wheel:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 7v3m5 2h-3m-2 2v3m-2-5H7"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  phone:'<path d="M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-3l-5-2-2 2a13 13 0 0 1-7-7l2-2z"/>',
  users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3M16 5a3 3 0 0 1 0 6m5 9v-3a4 4 0 0 0-3-4"/>',
  euro:'<path d="M18 5a6 6 0 0 0-9 5v4a6 6 0 0 0 9 5M5 10h10m-10 4h9"/>',
  invoice:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  external:'<path d="M13 5h6v6m0-6-9 9m8 0v5H5V6h5"/>',
  logout:'<path d="M10 4H4v16h6m5-12 4 4-4 4m4-4H9"/>',
  bell:'<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20a2 2 0 0 0 4 0"/>',
  eye:'<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  eyeOff:'<path d="M3 3l18 18M10 6.2A10.7 10.7 0 0 1 12 6c6.5 0 10 6 10 6a13 13 0 0 1-3.1 3.4M6.5 7.8A14 14 0 0 0 2 12s3.5 6 10 6c1.4 0 2.7-.3 3.8-.8M10.2 10.2a2.5 2.5 0 0 0 3.6 3.6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>'
};
const ico=n=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[n]+'</svg>';
const sections=[
  ['home','grid','Panoramica'],['agenda','calendar','Agenda'],['leads','phone','Richiami'],
  ['clients','users','Clienti'],['billing','euro','Incassi e fatture']
];
const statusNames={confirmed:'Confermato',completed:'Completato',cancelled:'Annullato',no_show:'Non presentato',blocked:'Chiusura',new:'Da contattare',follow_up:'Da richiamare',contacted:'Contattato',closed:'Chiuso',void:'Stornato'};
const pill=x=>'<span class="pill '+esc(x)+'">'+esc(statusNames[x]||x)+'</span>';
const brand=()=>'<a href="#home" class="brand"><span class="mark">'+ico('wheel')+'</span><span><b>D.P.M. GOMME</b><small>Officina digitale</small></span></a>';
const empty=text=>'<p class="empty">'+esc(text)+'</p>';
const button=(text,action,opt='')=>'<button type="button" class="btn '+opt+'" data-action="'+action+'">'+esc(text)+'</button>';
const link=(text,href,opt='')=>'<a class="btn '+opt+'" href="'+esc(href)+'">'+esc(text)+'</a>';
const panel=(title,body,suffix='')=>'<section class="panel"><div class="section-title"><h2>'+esc(title)+'</h2>'+suffix+'</div>'+body+'</section>';
const field=(label,name,value='',opts={})=>{
  const {type='text',required=false,min,max,autocomplete,accept,placeholder}=opts;
  const attrs=' name="'+name+'"'+(required?' required':'')+(autocomplete?' autocomplete="'+autocomplete+'"':'')
    +(min!==undefined?' min="'+esc(min)+'"':'')+(max!==undefined?' '+(type==='text'||type==='tel'||type==='email'?'maxlength':'max')+'="'+esc(max)+'"':'')
    +(accept?' accept="'+accept+'"':'')+(placeholder?' placeholder="'+esc(placeholder)+'"':'');
  return '<label class="field"><span>'+esc(label)+'</span>'+(type==='textarea'?'<textarea'+attrs+' maxlength="'+(max||1200)+'">'+esc(value)+'</textarea>'
    :'<input type="'+type+'" value="'+esc(value)+'"'+attrs+'>')+'</label>';
};
const options=(arr,selected)=>arr.map(([k,v])=>'<option value="'+esc(k)+'"'+(selected===k?' selected':'')+'>'+esc(v)+'</option>').join('');
const select=(label,name,arr,selected,required=false)=>'<label class="field"><span>'+esc(label)+'</span><select name="'+name+'"'+(required?' required':'')+'>'+options(arr,selected)+'</select></label>';
const heading=(label,sub,actions='',kicker='Area officina')=>'<header class="page-head"><div class="title-set"><div class="kicker">'+esc(kicker)+'</div><h1>'+esc(label)+'</h1><p>'+esc(sub)+'</p></div><div class="actions">'+actions+'</div></header>';
const pager=result=>result.hasMore||state.page>1?'<div class="pager">'+(state.page>1?button('Indietro','prev','small'):'')+'Pagina '+state.page+(result.hasMore?button('Avanti','next','small'):'')+'</div>':'';
const anyMore=(...result)=>({hasMore:result.some(r=>r.hasMore)});
const row=(title,sub,right='',href='')=>'<div class="row"><div>'+(href?'<a class="row-title" href="'+esc(href)+'">':'<span class="row-title">')+esc(title)+(href?'</a>':'</span>')+'<div class="row-desc">'+esc(sub)+'</div></div><div class="row-right">'+right+'</div></div>';
const detail=(items)=>'<dl class="meta">'+items.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v||'—')+'</dd></div>').join('')+'</dl>';

let config={demo:false}, me=null, request=0, toastId;
let state={section:'home',id:null,page:1,view:null,filters:{}};
let currentData=null;
let noticeState=null, newestSeen=null, noticePending=false;
const themeButton=()=>'<button type="button" class="theme-toggle" data-theme-toggle>Tema</button>';
function repaintTheme(){document.dispatchEvent(new Event('dpm:theme-controls'));}
function badgeMarkup(){
  return '<span class="notice-count" '+(noticeState?.unread?'':'hidden')+'>'+Number(noticeState?.unread||0)+'</span>';
}
const moneyFields=[
  ['worked','Valore lavori','Lavori completati nel periodo','wheel'],
  ['received','Incassato','Pagamenti registrati nel periodo','euro'],
  ['invoiced','Fatturato registrato','Lordo fatture già emesse','invoice'],
  ['outstanding','Da incassare','Saldo aperto su tutti i lavori','clock']
];

async function api(op, params={}, body) {
  const res=await fetch('/api/dpm?'+new URLSearchParams({op,...params}),body===undefined?{}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const result=await res.json().catch(()=>({}));
  if(!res.ok) {
    if(res.status===401&&me&&op!=='login') {me=null;if(dialog.open)dialog.close();login('La sessione è scaduta. Accedi di nuovo.');}
    throw Object.assign(new Error(result.error||'Il servizio non risponde. Riprova.'),{status:res.status});
  }
  return result;
}
function notify(text) {
  toast.textContent=text;toast.hidden=false;clearTimeout(toastId);toastId=setTimeout(()=>toast.hidden=true,3200);
}
function getRoute() {
  const [section,id]=location.hash.slice(1).split('/');
  if(section==='notifications'||sections.some(n=>n[0]===section)) return {section,id:null};
  if(['job','lead','client','invoice','invoice-draft'].includes(section)&&/^[a-f0-9-]{36}$/i.test(id||'')) return {section,id};
  return {section:'home',id:null};
}
const parent={job:'agenda',lead:'leads',client:'clients',invoice:'billing','invoice-draft':'billing'};
function frame(content) {
  const active=parent[state.section]||state.section;
  return '<div class="frame"><aside class="side">'+brand()+'<p class="navlabel">GESTIONE OFFICINA</p><nav class="nav" aria-label="Gestionale">'
    +sections.map(([key,icon,label])=>'<a href="#'+key+'" '+(active===key?'aria-current="page"':'')+'>'+ico(icon)+esc(label)+'</a>').join('')
    +'</nav><div class="sidefoot"><a class="footlink" href="/" target="_blank" rel="noopener">'+ico('external')+'Pagina prenotazioni</a><button type="button" class="footlink" data-action="logout">'+ico('logout')+'Esci</button></div></aside>'
    +'<div class="workspace"><header class="topbar"><span class="online '+(me.simulation?'demo':'')+'"><i class="dot" aria-hidden="true"></i>'
    +(me.simulation?'Simulazione · dati di prova':'Area riservata')+'</span><div class="top-actions">'
    +'<a class="notice-link" href="#notifications" '+(active==='notifications'?'aria-current="page"':'')+'>'+ico('bell')+'<span>Notifiche</span>'+badgeMarkup()+'</a>'
    +themeButton()+'</div></header><main id="content" tabindex="-1">'+content+'</main></div></div>';
}
function login(error='') {
  ++request;
  const demoEmail=config.simulation&&!config.demo?'demo-dpm@example.test':'';
  const passwordInput='<div class="field"><label for="login-password">Password</label>'
    +'<div class="password-field"><input id="login-password" name="password" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required>'
    +'<button class="password-toggle" data-action="toggle-password" type="button" aria-controls="login-password" aria-label="Mostra password" title="Mostra password">'+ico('eye')+'</button></div></div>';
  shell.innerHTML='<main class="login-screen"><section class="login-card panel"><div class="login-theme">'+themeButton()+'</div>'+brand()+'<div class="kicker">Area riservata</div><h1>Accesso officina</h1>'
    +'<p>'+(config.simulation?'Ambiente di prova. Usa solo dati inventati.':'Accedi con l’account autorizzato dell’officina.')+'</p>'
    +'<form id="login" class="form">'
    +(config.demo?'':field('Email','email',demoEmail,{type:'email',required:true,autocomplete:'username'})+passwordInput)
    +'<p class="error" role="alert">'+esc(error)+'</p><button class="btn primary" type="submit">'+(config.demo?'Entra nella demo':'Accedi')+'</button></form><a class="back" href="/">← Torna alle prenotazioni</a></section></main>';
  repaintTheme();
}
function metric(label,value,sub,icon,highlight=false) {
  return '<article class="metric'+(highlight?' highlight':'')+'"><div class="mt">'+esc(label)+'<span class="mi">'+ico(icon)+'</span></div>'
    +'<strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></article>';
}
function jobRow(j,withDay=false) {
  const title=j.kind==='block'?j.notes:j.service_name;
  const who=j.kind==='block'?'Disponibilità sospesa':(j.request_name||j.customer_name)+' · '+j.plate;
  return '<a href="#job/'+j.id+'" class="row jobrow"><span class="job-time">'+esc(clock(j.starts_at))
    +(withDay?'<small>'+esc(dateLabel(j.starts_at))+'</small>':'')+'</span><span><span class="row-title">'+esc(title)
    +'</span><span class="row-desc">'+esc(who)+'</span></span>'+pill(j.status)+'</a>';
}
function leadRow(l) {
  const timing=l.follow_up_at?' · '+dateTime(l.follow_up_at):'';
  return row(l.customer_name,l.subject+timing,pill(l.status),'#lead/'+l.id);
}
const invoiceRow=f=>row('Fattura '+f.number,f.customer_name+' · '+dateLabel(isoDate(f.issued_on)),cash(f.gross_cents),'#invoice/'+f.id);
const isoDate=v=>String(v).slice(0,10);
function renderHome(d){
  const money=d.stats;
  const metrics=[
    ['Appuntamenti oggi',money.today,'Confermati o completati','calendar',true],
    ['Richiami da fare',money.callbacks,'Scaduti o da prendere in carico','phone'],
    ['Incassato nel mese',cash(money.received),'Pagamenti registrati','euro'],
    ['Clienti in archivio',money.customers,'Anagrafiche uniche per telefono','users'],
  ];
  return heading('Panoramica officina',dateLabel(me.today,{weekday:'long',day:'numeric',month:'long',year:'numeric'}),button('Nuovo cliente','lead-new')+button('+ Prenota','book','primary'))
    +'<div class="metrics">'+metrics.map(a=>metric(...a)).join('')+'</div><div class="split">'
    +'<div class="stack">'+panel('Appuntamenti di oggi',d.agenda.length?d.agenda.map(j=>jobRow(j)).join(''):empty('Nessun appuntamento in agenda oggi.'),link('Apri agenda','#agenda','small'))
    +panel('Prossimi appuntamenti',d.upcoming.length?d.upcoming.map(j=>jobRow(j,true)).join(''):empty('Nessuna prenotazione futura.'))+'</div>'
    +panel('Da richiamare',d.queue.length?d.queue.map(leadRow).join(''):empty('Nessun richiamo scaduto.'),link('Vedi richiami','#leads','small'))+'</div>';
}
const agStates=['confirmed','completed','cancelled','no_show','blocked'];
function renderAgenda(d) {
  const f=state.filters, from=f.from||me.today, to=f.to||plus(from,6);
  return heading('Agenda','Prenotazioni online e inserite in officina. Orari di Fermo.',button('Blocca orario','block')+button('+ Prenota','book','primary'))
    +'<form class="toolbar" data-filter>'+field('Dal','from',from,{type:'date',required:true})+field('Al','to',to,{type:'date',required:true})
    +select('Stato','status',[['','Tutti'],...agStates.map(k=>[k,statusNames[k]])],f.status||'')+'<button class="btn" type="submit">Applica</button></form>'
    +panel('Calendario',d.items.length?agendaGroups(d.items):empty('Nessun impegno in questo periodo.'),'<span>'+esc(dateLabel(from))+' – '+esc(dateLabel(to))+'</span>')+pager(d);
}
function renderLeads(d) {
  const f=state.filters;
  return heading('Richiami e richieste','Cosa ha chiesto ogni cliente, chi è già stato sentito e quando richiamarlo.',button('+ Nuovo cliente','lead-new','primary'))
    +'<form class="toolbar" data-filter>'+select('Mostra','status',[['due','Da contattare / richiamare'],['all','Tutti'], ...['new','follow_up','contacted','closed'].map(k=>[k,statusNames[k]])],f.status||'due')
    +'<button class="btn" type="submit">Applica</button></form>'
    +panel('Coda contatti',d.items.length?d.items.map(leadRow).join(''):empty('Nessuna richiesta in questo stato.'))+pager(d);
}
function renderClients(d) {
  const f=state.filters;
  return heading('Clienti e veicoli','Anagrafiche, targhe e storico di richieste, lavori e fatture.',button('+ Nuovo cliente','lead-new','primary'))
    +'<form class="toolbar" data-filter>'+select('Cerca per','field',[['name','Nome'],['phone','Telefono']],f.field||'name')+field('Cerca cliente','q',f.q||'',{max:100})
    +'<button class="btn" type="submit">Cerca</button></form>'
    +panel('Archivio clienti',d.items.length?d.items.map(c=>row(c.name,c.phone,c.email?'Email presente':'','#client/'+c.id)).join(''):empty('Nessun cliente corrisponde alla ricerca.'))+pager(d);
}
function renderBilling(d) {
  const {overview:o,invoices:f,unpaid:u,drafts}=d;
  return heading('Incassi e fatture','Prepara le fatture e controlla gli incassi dell’officina.',button('+ Nuova fattura','draft-new','primary'))
    +'<form class="toolbar" data-filter>'+field('Dal','from',o.from,{type:'date',required:true})+field('Al','to',o.to,{type:'date',required:true})
    +'<button class="btn" type="submit">Applica</button></form><div class="metrics">'
    +moneyFields.map(([key,label,sub,icon],i)=>metric(label,cash(o.stats[key]),sub,icon,i===1)).join('')+'</div>'
    +'<div class="split"><div class="stack">'+panel('Bozze e prove di invio',drafts.items.length?drafts.items.map(draft=>row(
      draft.customer,(draft.simulated_at?'Invio simulato':'Bozza')+' · '+dateTime(draft.updated_at),cash(draft.gross),'#invoice-draft/'+draft.id
    )).join(''):empty('Nessuna bozza. Usa «Nuova fattura» per iniziare.'))
    +panel('Fatture emesse',f.items.length?f.items.map(invoiceRow).join(''):empty('Per archiviare una fattura già emessa, apri un intervento completato.'))
    +'</div>'+panel('Lavori da incassare',u.items.length?u.items.map(j=>row(j.service_name,j.customer_name+' · '+dateLabel(j.completed_at),cash(j.balance_cents),'#job/'+j.id)).join(''):empty('Nessun saldo aperto.'))
    +'</div>'+pager(anyMore(f,u,drafts));
}
function renderJob(d) {
  const j=d.job, block=j.kind==='block', done=j.status==='completed', pending=j.status==='confirmed', outstanding=j.total_cents-j.received_cents;
  const ready=+new Date(j.starts_at)<=Date.now();
  const back='<a class="back" href="#agenda">← Agenda</a>';
  const buttons=(pending?button('Sposta','move')+(ready?button('Non presentato','no-show')+button('Completa lavoro','complete','primary'):''):'')
    +(['confirmed','blocked'].includes(j.status)?button('Annulla','cancel','danger'):'')
    +(done?button('Nuova fattura','draft-new','primary')+button('Registra fattura già emessa','invoice-new')
      +(outstanding>0?button('+ Incasso','payment'):''):'');
  const contact=j.phone?'<div class="actions">'+link('Chiama','tel:'+j.phone,'small')
    +'<a class="btn small" href="https://wa.me/'+esc(j.phone.replace('+',''))+'" target="_blank" rel="noopener noreferrer">WhatsApp</a>'
    +link('Scheda cliente','#client/'+j.customer_id,'small')+'</div>':'';
  const info=panel(block?'Dettagli chiusura':'Dettagli appuntamento',detail([
    ['Giorno',dateLabel(j.starts_at,{weekday:'long',day:'numeric',month:'long',year:'numeric'})],
    ['Orario',clock(j.starts_at)+' – '+(localDay(j.starts_at)!==localDay(j.ends_at)?dateTime(j.ends_at):clock(j.ends_at))],
    ['Stato',statusNames[j.status]],['Origine',j.source==='web'?'Prenotazione online':'Officina'],
    ...(!block?[['Cliente',j.request_name||j.customer_name],['Telefono',j.phone],['Targa',j.plate],['Modello',j.model],['Misura gomme',j.tyre_size],
    ['Riferimento',j.id.slice(0,8).toUpperCase()]]:[])
  ])+(j.notes?'<p class="notes">'+esc(j.notes)+'</p>':'<div style="height:12px"></div>')+contact);
  return back+heading(block?'Blocco agenda':j.service_name,block?'Fascia non prenotabile':j.customer_name,buttons)
    +(done?'<div class="split">'+info+'<div class="stack">'+panel('Saldo intervento',detail([['Totale lordo',cash(j.total_cents)],['Incassato',cash(j.received_cents)],['Da incassare',cash(outstanding)]])+
      '<div class="form">'+button('Correggi importo','amount','small')+'</div>')+
      panel('Incassi',d.payments.items.length?d.payments.items.map(p=>row(cash(p.amount_cents),dateTime(p.paid_at)+' · '+p.method,
        p.void_at?pill('void'):button('Storna','void-payment/'+p.id,'small danger'))).join(''):empty('Nessun incasso registrato.'))+
      panel('Fatture',d.invoices.items.length?d.invoices.items.map(invoiceRow).join(''):empty('Nessuna fattura registrata.'))+'</div></div>'
      +pager(anyMore(d.payments,d.invoices)):info);
}
function renderLead(d) {
  const l=d.lead;
  const wa=l.phone.replace('+','');
  return '<a class="back" href="#leads">← Richiami</a>'+heading(l.subject,l.customer_name,
    (l.appointment_id?link('Apri appuntamento','#job/'+l.appointment_id):l.status!=='closed'?button('Fissa appuntamento','book'):'')+button('Registra contatto','contact','primary'))
    +'<div class="split">'+panel('Dettagli richiesta',detail([['Stato',statusNames[l.status]],['Canale',l.source],
      ['Prossimo richiamo',dateTime(l.follow_up_at)],['Telefono',l.phone]])+(l.notes?'<p class="notes">'+esc(l.notes)+'</p>':'<div style="height:12px"></div>')
      +'<div class="actions">'+link('Chiama','tel:'+l.phone,'small')+'<a class="btn small" href="https://wa.me/'+esc(wa)+'" target="_blank" rel="noopener noreferrer">WhatsApp</a>'
      +link('Scheda cliente','#client/'+l.customer_id,'small')+'</div>')
    +panel('Storico contatti',d.contacts.items.length?d.contacts.items.map(c=>row(c.outcome,dateTime(c.created_at)+' · '+c.channel)).join(''):empty('Non è ancora stato registrato un contatto.'))+'</div>'+pager(d.contacts);
}
function renderClient(d) {
  const c=d.client;
  return '<a class="back" href="#clients">← Clienti</a>'+heading(c.name,c.phone,button('Modifica scheda','edit-client')+button('+ Prenota','book','primary'))
    +'<div class="split"><div class="stack">'+panel('Contatti',detail([['Telefono',c.phone],['Email',c.email],['Cliente dal',dateLabel(c.created_at)]]))
    +panel('Veicoli',d.vehicles.items.length?d.vehicles.items.map(v=>row(v.plate,[v.model,v.tyre_size].filter(Boolean).join(' · ')||'Dettagli non inseriti',
      button('Modifica','vehicle/'+v.id,'small'))).join(''):empty('Nessun veicolo registrato.'))+'</div>'
    +'<div class="stack">'+panel('Storico interventi',d.appointments.items.length?d.appointments.items.map(j=>jobRow(j,true)).join(''):empty('Nessun appuntamento.'))
    +panel('Richieste',d.leads.items.length?d.leads.items.map(leadRow).join(''):empty('Nessuna richiesta.'))
    +panel('Fatture',d.invoices.items.length?d.invoices.items.map(invoiceRow).join(''):empty('Nessuna fattura.'))+'</div></div>'
    +pager(anyMore(d.vehicles,d.appointments,d.leads,d.invoices));
}
function renderInvoice(d) {
  const f=d.invoice,pdf=d.file;
  const recipient=pdf?.recipient||f.email;
  const actions=(pdf?link('Scarica PDF','/api/dpm?op=invoice-file&id='+f.id):button('Allega copia PDF','upload','primary'))
    +(pdf&&!pdf.sent_at&&recipient&&me.emailEnabled?button('Invia copia via email','send-invoice','primary'):'');
  return '<a class="back" href="#billing">← Incassi e fatture</a>'+heading('Fattura '+f.number,f.customer_name,actions)
    +'<div class="stack">'+panel('Documento registrato',detail([['Data emissione',dateLabel(isoDate(f.issued_on),{day:'numeric',month:'short',year:'numeric'})],['Totale lordo',cash(f.gross_cents)],
      ['Email destinatario',recipient],['Stato email',pdf?.sent_at?'Accettata dal servizio · '+dateTime(pdf.sent_at):pdf?.requested_at?'Invio da verificare':'Non inviata']])
      +(f.notes?'<p class="notes">'+esc(f.notes)+'</p>':'<div style="height:12px"></div>')+'<div class="actions">'+link('Apri intervento','#job/'+f.appointment_id,'small')
      +link('Scheda cliente','#client/'+f.customer_id,'small')+'</div>')
    +'<p class="info">Questo archivio gestisce copie di fatture già emesse. Non emette fatture elettroniche e non trasmette documenti al Sistema di Interscambio.'
    +(!me.emailEnabled?' L’invio email non è configurato.':!recipient?' Aggiungi prima l’email alla scheda cliente.':'')+'</p></div>';
}

function renderInvoiceDraft(draft) {
  const {data:d,simulated_at,appointment_id}=draft;
  const actions=simulated_at?'':button('Modifica bozza','draft-edit')
    +(me.simulation?button('Simula invio','draft-simulate','primary')
      :'<a class="btn primary" href="https://ivaservizi.agenziaentrate.gov.it/portale/" target="_blank" rel="noopener noreferrer">Apri Fatture e Corrispettivi</a>');
  return '<a class="back" href="#billing">← Incassi e fatture</a>'
    +heading(simulated_at?'Invio simulato':'Bozza fattura',d.customer,actions)
    +(simulated_at?'<p class="info">Prova completata il '+esc(dateTime(simulated_at))+'. Il documento è rimasto nel gestionale demo.</p>'
      :me.simulation?'<p class="info">La simulazione registra un esito di prova. Usa dati fittizi.</p>'
        :'<p class="info">Per emettere la fattura, riporta questi dati nel tuo software di fatturazione o su Fatture e Corrispettivi.</p>')
    +'<div class="split">'+panel('Intestatario',detail([
      ['Nome o ragione sociale',d.customer],['Codice fiscale',d.taxCode],['Partita IVA',d.vat],['Indirizzo',d.address],
      ['Comune', [d.zip,d.city,d.province].filter(Boolean).join(' ')],['Codice destinatario',d.recipientCode],['PEC',d.pec],['Email di cortesia',d.email]
    ])+(appointment_id?'<div class="actions">'+link('Apri intervento','#job/'+appointment_id,'small')+'</div>':''))
    +panel('Riepilogo fattura',detail([['Data documento',dateLabel(d.day,{day:'numeric',month:'short',year:'numeric'})],
      ['Imponibile',cash(d.totals.net)],['IVA',cash(d.totals.tax)],['Totale lordo',cash(d.totals.gross)]])
      +d.items.map(item=>row(item.description,item.quantity+' × '+cash(item.unitCents)+' · IVA '+item.rate+'%',cash(item.quantity*item.unitCents))).join(''))
    +'</div>';
}


function agendaGroups(items) {
  let day='';
  return items.map(job=>{
    const current=localDay(job.starts_at);
    if(day===current)return jobRow(job);
    day=current;
    return '<h3 class="agenda-day">'+esc(dateLabel(job.starts_at,{weekday:'long',day:'numeric',month:'long'}))+'</h3>'+jobRow(job);
  }).join('');
}
const foregroundKey='dpm-foreground-notifications';
function foregroundAlerts() {
  try{return localStorage.getItem(foregroundKey)==='1';}catch{return false;}
}
function setForegroundAlerts(enabled) {
  try{
    if(enabled)localStorage.setItem(foregroundKey,'1');
    else localStorage.removeItem(foregroundKey);
  }catch{}
}
async function showForegroundAlert(event) {
  if(!foregroundAlerts()||!('Notification' in window)||Notification.permission!=='granted')return;
  const title='Nuova prenotazione';
  const options={body:event.service_name+' · '+dateTime(event.starts_at),tag:'dpm-'+event.appointment_id,
    icon:'/assets/app-icon-192.png',data:{target:'/gestionale/#job/'+event.appointment_id}};
  try{
    const registration=await navigator.serviceWorker?.getRegistration('/gestionale/');
    if(registration?.active){await registration.showNotification(title,options);return;}
    const alert=new Notification(title,options);
    alert.onclick=()=>{window.focus();location.hash='#job/'+event.appointment_id;alert.close();};
  }catch{}
}
function renderNotifications(d) {
  const hasPush='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
  const blocked=hasPush&&Notification.permission==='denied';
  const delivery=d.publicPushKey && hasPush
    ?(blocked?'<p class="info">Le notifiche sono bloccate. Abilitale dalle impostazioni di questo sito nel browser.</p>'
      :'<div class="actions">'+button('Attiva su questo dispositivo','push-on','primary')+button('Disattiva su questo dispositivo','push-off')+'</div>')
    :'<p class="info">'+(d.publicPushKey?'Su iPhone e iPad, aggiungi il gestionale alla schermata Home e riaprilo da lì.':'Web Push non è attivo in questo ambiente.')+'</p>';
  const botActions=d.telegramBot
    ?'<p class="notes">Bot collegato: @'+esc(d.telegramBot)+'</p><div class="actions">'+button('Invia una prova','telegram-test')+button('Scollega','telegram-off')+'</div>'
    :'<p class="notes muted">Apri il bot in Telegram, premi Avvia, poi collega il token e l’ID della chat.</p>'
      +(d.telegramAvailable?button('Collega Telegram','telegram-on','primary'):'<p class="info">Collegamento Telegram non configurato.</p>');
  const notifications=d.events.length?d.events.map(e=>row(e.service_name,dateTime(e.starts_at),
    (!d.lastReadAt||+new Date(e.created_at)>+new Date(d.lastReadAt))?'<span class="pill new">Nuova</span>':'',
    '#job/'+e.appointment_id)).join(''):empty('Non ci sono ancora notifiche.');
  return heading('Notifiche','Apri un avviso per vedere il relativo appuntamento.',d.unread?button('Segna come lette','notice-read'):'')
    +'<div class="split">'+panel('Nuove prenotazioni',notifications)+'<div class="stack">'
    +panel('Notifiche sul dispositivo','<p class="notes muted">'+(foregroundAlerts()
      ?'Su questo browser gli avvisi sono attivi mentre il gestionale è aperto.'
      :'Con Web Push attivo ricevi avvisi anche con il gestionale chiuso.')+' Dispositivi associati: '+d.devices+'.</p>'+delivery)
    +panel('Telegram',botActions)+'</div></div>';
}
async function loadNoticeBadge() {
  if(!me||noticePending||document.hidden)return;
  noticePending=true;
  const user=me;
  try{
    const data=await api('notifications');
    if(me!==user)return;
    const event=data.events[0];
    const isNew=event&&newestSeen!==null&&newestSeen!==event.appointment_id;
    newestSeen=event?.appointment_id||'empty';
    noticeState=data;
    const badge=shell.querySelector('.notice-count');
    if(badge){badge.hidden=!data.unread;badge.textContent=data.unread;}
    if(isNew){
      notify('Nuova prenotazione · '+event.service_name);
      void showForegroundAlert(event);
      if(!dialog.open&&['home','notifications'].includes(state.section))refresh({quiet:true});
    }
  }catch(e){if(e.status===401){noticeState=null;newestSeen=null;}}
  finally{noticePending=false;}
}
window.setInterval(loadNoticeBadge,8000);
document.addEventListener('visibilitychange',loadNoticeBadge);
async function togglePush(enable){
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))
    throw Error('Apri il gestionale in un browser compatibile.');
  if(!enable) {
    setForegroundAlerts(false);
    const registration=await navigator.serviceWorker.getRegistration('/gestionale/');
    const sub=await registration?.pushManager.getSubscription();
    if(sub){
      await api('notifications',{}, {action:'push-off',endpoint:sub.endpoint});
      await sub.unsubscribe();
    }
    return 'Notifiche disattivate su questo dispositivo.';
  }
  if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')
    throw Error('Permesso non concesso. Controlla le impostazioni del browser.');
  let subscription;
  try {
    const registration=await navigator.serviceWorker.register('/gestionale/sw.js');
    const ready=await Promise.race([
      navigator.serviceWorker.ready,
      new Promise(resolve=>setTimeout(()=>resolve(null),5000))
    ]);
    if(!ready||ready.scope!==registration.scope)throw Error('Servizio notifiche non disponibile.');
    subscription=await registration.pushManager.getSubscription();
    const key=currentData.publicPushKey;
    if(!subscription){
      const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'=')),c=>c.charCodeAt(0));
      subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
    }
  } catch {
    setForegroundAlerts(true);
    return 'Avvisi attivi mentre il gestionale è aperto.';
  }
  await api('notifications',{}, {action:'push-on',...subscription.toJSON()});
  setForegroundAlerts(false);
  return 'Notifiche attive su questo dispositivo.';
}


async function refresh({quiet=false,focus=false}={}) {
  if(!me)return;
  const tick=++request;
  const {section,id,page,filters}=state;
  const params={...filters,page,...(id&&{id})};
  const screens={
    home:['overview',renderHome],agenda:['agenda',renderAgenda],leads:['leads',renderLeads],clients:['clients',renderClients],
    notifications:['notifications',renderNotifications],job:['job',renderJob],lead:['lead-detail',renderLead],client:['client-detail',renderClient],
    invoice:['invoice-detail',renderInvoice],'invoice-draft':['invoice-draft',renderInvoiceDraft]
  };
  if(!quiet){
    currentData=null;
    shell.innerHTML=frame('<p class="empty" role="status">Caricamento…</p>');repaintTheme();
  }
  try {
    let html;
    if(section==='billing'){
      const [overview,invoices,unpaid,drafts]=await Promise.all([api('overview',filters),api('invoices',{page}),api('unpaid',{page}),api('invoice-drafts',{page})]);
      if(tick!==request)return;
      currentData={overview,invoices,unpaid,drafts};
      html=renderBilling(currentData);
    }else{
      const [op,render]=screens[section];
      const data=await api(op,params);
      if(tick!==request)return;
      currentData=data;if(section==='notifications')noticeState=data;html=render(data);
    }
    if(dialog.open&&quiet)return;
    shell.innerHTML=frame(html);repaintTheme();
    if(focus)document.querySelector('#content')?.focus({preventScroll:true});
  }catch(e){if(tick===request&&me&&!quiet){shell.innerHTML=frame('<p class="error" role="alert">'+esc(e.message)+'</p><div class="form">'+button('Riprova','refresh')+link('Panoramica','#home')+'</div>');repaintTheme();}}
}
function route() {
  state={...getRoute(),page:1,filters:{}};
  if(dialog.open)dialog.close();
  refresh({focus:true});
  loadNoticeBadge();
}
document.querySelector('.skip').addEventListener('click',e=>{ const main=document.querySelector('#content'); if(main){e.preventDefault();main.focus();} });
window.addEventListener('hashchange',()=>{if(me){route();window.scrollTo(0,0);}});

function formModal(title,fields,submit,{label='Salva',notice='',init}={}) {
  dialog.innerHTML='<header class="dialog-head"><h2 id="modal-title">'+esc(title)+'</h2><button class="icon-btn" type="button" aria-label="Chiudi">×</button></header>'
    +(notice?'<p class="notes mini muted">'+esc(notice)+'</p>':'')+'<form class="form">'+fields+'<p class="error" role="alert"></p>'
    +'<div class="actions"><button type="submit" class="btn primary">'+esc(label)+'</button></div></form>';
  const form=dialog.querySelector('form'),close=dialog.querySelector('.icon-btn'),submitBtn=form.querySelector('button[type=submit]');
  form.dataset.operationId=crypto.randomUUID();
  close.addEventListener('click',()=>dialog.close());
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(submitBtn.disabled)return;
    const fd=new FormData(form), data=Object.fromEntries(fd);
    const error=form.querySelector('.error');error.textContent='';
    submitBtn.disabled=true;close.disabled=true;
    try {
      const result=await submit(data,form);
      if(dialog.open)dialog.close();
      notify(result?.message||'Modifica salvata.');
      if(result?.href&&location.hash!==result.href)location.hash=result.href;
      else refresh();
    }catch(errorValue){error.textContent=errorValue.message;}
    finally{submitBtn.disabled=false;close.disabled=false;}
  });
  if(!dialog.open)dialog.showModal();
  init?.(form);
}
dialog.addEventListener('cancel',e=>{if(dialog.querySelector('.icon-btn')?.disabled)e.preventDefault();});
const action=(a,data={})=>api('action',{}, {action:a,operationId:dialog.querySelector('form')?.dataset.operationId,...data});
const required={required:true};
const ident=(c={})=>field('Nome e cognome','name',c.name||'',{required:true,max:120})
  +'<div class="grid2">'+field('Telefono','phone',c.phone||'',{type:'tel',required:true,max:28})+field('Email (facoltativa)','email',c.email||'',{type:'email',max:254})+'</div>';
const amountField=(label,value)=>field(label,'amount',value,{required:true,max:11,placeholder:'es. 75,00'});
function cents(v){const c=toCents(v);if(c===null||c>10000000)throw Error('Inserisci un importo valido in euro.');return c;}

function scheduleForm({job=null,c={},leadId=null}={}) {
  const requestId=crypto.randomUUID();
  const isMove=!!job;
  const services=me.services.map(s=>[s.id,s.name+' · '+s.minutes+' min']);
  formModal(isMove?'Sposta appuntamento':'Nuovo appuntamento',
    (isMove?'':ident(c)+select('Servizio','service',services,services[0]?.[0],true))
    +'<div class="grid2">'+field('Giorno','day',job?localDay(job.starts_at):me.today,{type:'date',required:true,min:me.today,max:plus(me.today,90)})
    +select('Orario','minute',[['','Caricamento…']],'',true)+'</div>'
    +(isMove?'':'<div class="grid2">'+field('Targa','plate','',{required:true,max:20})+field('Modello','model','',{max:100})+'</div>'
      +field('Misura gomme','tyreSize','',{max:60})+field('Note','notes','',{type:'textarea'})),
    async(d,form)=>{
      if(!d.minute)throw Error('Scegli un orario disponibile.');
      const result=await action(isMove?'move':'book',{...d,minute:Number(d.minute),requestId,...(isMove?{id:job.id}:{leadId})});
      return {message:isMove?'Appuntamento spostato.':'Appuntamento inserito.',href:'#job/'+result.id};
    },{label:isMove?'Conferma spostamento':'Prenota',notice:'Gli orari sono quelli dell’officina a Fermo.',init:form=>{
      let tick=0;
      const load=async()=>{
        const i=++tick, selectEl=form.elements.minute, msg=form.querySelector('.error');
        selectEl.innerHTML=options([['','Caricamento…']],'');msg.textContent='';
        if(!form.elements.day.value)return;
        try{
          const slots=await api('desk-slots',{service:job?.service_id||form.elements.service.value,day:form.elements.day.value,...(job&&{skip:job.id})});
          if(i!==tick||!form.isConnected)return;
          selectEl.innerHTML=options([['',slots.length?'Scegli un orario':'Nessun orario libero'],...slots.map(s=>[String(s.minute),minuteStr(s.minute)])],'');
        }catch(e){if(i===tick&&form.isConnected){msg.textContent=e.message;selectEl.innerHTML=options([['','Nessun orario']],'');}}
      };
      form.elements.day.addEventListener('change',load);
      form.elements.service?.addEventListener('change',load);
      load();
    }});
}
function confirmModal(title,notice,fn,label='Conferma'){
  formModal(title,'',fn,{notice,label});
}

function invoiceLine(item={}) {
  const rates=[['','Scegli IVA'],...invoiceRates.map(rate=>[String(rate),rate+'%'])];
  return '<fieldset class="invoice-line form"><legend>Voce fattura</legend>'
    +field('Descrizione','description',item.description,{required:true,max:160})
    +'<div class="grid2">'+field('Quantità','quantity',item.quantity||1,{type:'number',required:true,min:1,max:999})
    +field('Prezzo unitario netto (€)','unit',item.unitCents==null?'':(item.unitCents/100).toFixed(2),{required:true,max:10})+'</div>'
    +'<div class="grid2">'+select('Aliquota IVA','rate',rates,item.rate?String(item.rate):'',true)
    +'<button type="button" class="btn small invoice-remove" data-remove-line>Rimuovi voce</button></div></fieldset>';
}

function readInvoiceLines(form) {
  return [...form.querySelectorAll('.invoice-line')].map(line=>({
    description:line.querySelector('[name=description]').value,
    quantity:Number(line.querySelector('[name=quantity]').value),
    unitCents:toCents(line.querySelector('[name=unit]').value),
    rate:Number(line.querySelector('[name=rate]').value)
  }));
}

function invoiceDraftForm({draft,job}={}) {
  const data=draft?.data||{};
  const items=data.items||[{description:job?.service_name||'',rate:me.simulation?22:null}];
  formModal(draft?'Modifica bozza':'Nuova fattura',
    field('Nome o ragione sociale','customer',data.customer||job?.customer_name,{required:true,max:120})
    +'<div class="grid2">'+field('Codice fiscale','taxCode',data.taxCode,{max:16})
    +field('Partita IVA','vat',data.vat,{max:13})+'</div>'
    +field('Indirizzo','address',data.address,{max:160})
    +'<div class="grid2">'+field('Comune','city',data.city,{max:100})+field('CAP','zip',data.zip,{max:5})+'</div>'
    +'<div class="grid2">'+field('Provincia','province',data.province,{max:2})+field('Codice destinatario','recipientCode',data.recipientCode,{max:7})+'</div>'
    +'<div class="grid2">'+field('PEC','pec',data.pec,{type:'email',max:254})+field('Email di cortesia','email',data.email||job?.email||'',{type:'email',max:254})+'</div>'
    +field('Data documento','day',data.day||me.today,{type:'date',required:true})
    +'<div data-invoice-lines>'+items.map(invoiceLine).join('')+'</div><div class="actions"><button type="button" class="btn small" data-add-line>+ Aggiungi voce</button>'
    +(me.simulation&&!draft&&!job?'<button type="button" class="btn small" data-fill-demo>Compila dati di prova</button>':'')
    +'</div><output class="invoice-totals" data-invoice-totals></output>',
    async (fields,form)=>{
      const {customer,day,taxCode,vat,address,city,zip,province,recipientCode,pec,email}=fields;
      const result=await api('invoice-draft',{},{
        customer,day,taxCode,vat,address,city,zip,province,recipientCode,pec,email,
        id:draft?.id||form.dataset.operationId,jobId:draft?.appointment_id||job?.id||null,
        revision:draft?.revision||0,items:readInvoiceLines(form)
      });
      return {href:'#invoice-draft/'+result.id,message:'Bozza salvata.'};
    },{
      label:'Salva bozza',
      notice:job?'Intervento collegato · Totale registrato '+cash(job.total_cents)+'. Inserisci i prezzi unitari al netto dell’IVA.'
        :me.simulation?'Usa dati fittizi. Puoi provare l’invio dopo aver salvato.':'Prepara i dati del cliente e le voci da riportare nel documento fiscale.',
      init:form=>{
        const lines=form.querySelector('[data-invoice-lines]');
        const add=form.querySelector('[data-add-line]');
        const output=form.querySelector('[data-invoice-totals]');
        const update=()=>{
          const items=readInvoiceLines(form);
          const valid=items.filter(item=>item.quantity>0&&item.quantity<=999&&item.unitCents>0&&invoiceRates.includes(item.rate));
          const {net,tax,gross}=invoiceTotals(valid);
          output.textContent='Imponibile '+cash(net)+' · IVA '+cash(tax)+' · Totale '+cash(gross);
          add.disabled=items.length>=12;
          for(const remove of lines.querySelectorAll('[data-remove-line]')) remove.disabled=items.length===1;
        };
        form.addEventListener('input',update);
        add.addEventListener('click',()=>{
          lines.insertAdjacentHTML('beforeend',invoiceLine());
          lines.lastElementChild.querySelector('input').focus();
          update();
        });
        lines.addEventListener('click',e=>{
          const remove=e.target.closest('[data-remove-line]');
          if(!remove)return;
          remove.closest('.invoice-line').remove();
          add.focus();
          update();
        });
        form.querySelector('[data-fill-demo]')?.addEventListener('click',()=>{
          const example={customer:'Cliente Demo',taxCode:'RSSMRA80A01D542A',address:'Via della Prova 10',
            city:'Fermo',zip:'63900',province:'FM',recipientCode:'0000000',email:'cliente@example.test'};
          for(const [name,value] of Object.entries(example)) form.elements[name].value=value;
          const line=lines.firstElementChild;
          line.querySelector('[name=description]').value='Montaggio ed equilibratura pneumatici';
          line.querySelector('[name=quantity]').value='1';
          line.querySelector('[name=unit]').value='80';
          line.querySelector('[name=rate]').value='22';
          update();
          form.elements.customer.focus();
        });
        update();
      }
    });
}

function show(actionName) {
  const d=currentData;
  if(!d)return;
  const [name,id]=actionName.split('/');
  if(name==='telegram-on')formModal('Collega Telegram',
    field('Token del bot','token','',{type:'password',required:true,autocomplete:'off'})
    +field('ID numerico della chat','chat','',{required:true,max:22}),
    data=>api('notifications',{}, {action:'telegram-on',...data}),
    {notice:'Usa il token di un bot dedicato. Premi Avvia nella chat del bot prima di collegarla.'});
  if(name==='telegram-off')confirmModal('Scollega Telegram','Gli avvisi in app restano attivi.',
    ()=>api('notifications',{}, {action:'telegram-off'}),'Scollega');
  if(name==='book'){
    if(state.section==='lead')scheduleForm({c:{name:d.lead.customer_name,phone:d.lead.phone,email:d.lead.email},leadId:d.lead.id});
    else if(state.section==='client')scheduleForm({c:d.client});
    else scheduleForm();
  }
  if(name==='move')scheduleForm({job:d.job});
  if(name==='lead-new')formModal('Nuovo cliente',ident()+field('Cosa cerca il cliente?','subject','',{required:true,max:180})
    +select('Canale','source',[['telefono','Telefono'],['whatsapp','WhatsApp'],['officina','In officina']],'telefono')
    +field('Note','notes','',{type:'textarea'}),async data=>{
      const r=await action('lead',data);return {href:'#lead/'+r.id,message:'Cliente aggiunto ai richiami.'};
    });
  if(name==='block')formModal('Blocca un orario',field('Dalle','from','',{type:'datetime-local',required:true})
    +field('Alle','to','',{type:'datetime-local',required:true})+field('Motivo','notes','',{type:'textarea',required:true}),
    async data=>{const r=await action('block',data);return {href:'#job/'+r.id,message:'Fascia oraria bloccata.'};},
    {notice:'Usa l’ora di Fermo. Se c’è un appuntamento, spostalo prima di bloccare la fascia.',label:'Blocca'});
  if(name==='contact')formModal('Registra contatto',
    select('Canale','channel',[['telefono','Telefono'],['whatsapp','WhatsApp'],['email','Email'],['officina','In officina']],'telefono')
    +field('Esito della conversazione','outcome','',{type:'textarea',required:true})
    +select('Prossima azione','status',[['contacted','Segna come contattato'],['follow_up','Programma un richiamo'],['closed','Chiudi richiesta']],'contacted')
    +'<div id="follow-up" hidden>'+field('Data e ora del richiamo','followUpAt','',{type:'datetime-local'})+'</div>',
    data=>action('contact',{id:d.lead.id,...data}),{init:form=>{
      const update=()=>{const yes=form.elements.status.value==='follow_up';
        form.querySelector('#follow-up').hidden=!yes;form.elements.followUpAt.required=yes;};
      form.elements.status.addEventListener('change',update);update();
    }});
  if(name==='edit-client')formModal('Modifica scheda cliente',ident(d.client),data=>action('customer',{id:d.client.id,...data}));
  if(name==='vehicle'){
    const v=d.vehicles.items.find(x=>x.id===id);
    if(v)formModal('Modifica veicolo '+v.plate,field('Modello','model',v.model||'',{max:100})
      +field('Misura gomme','tyreSize',v.tyre_size||'',{max:60}),data=>action('vehicle',{id,...data}));
  }
  if(name==='complete')formModal('Completa intervento',amountField('Totale lordo del lavoro (€)',''),
    data=>action('status',{id:d.job.id,status:'completed',totalCents:cents(data.amount)}),
    {label:'Completa intervento',notice:'L’incasso si registra dopo, separatamente. Inserisci 0 se il lavoro è gratuito.'});
  if(name==='amount')formModal('Correggi totale intervento',amountField('Nuovo totale lordo (€)',(d.job.total_cents/100).toFixed(2)),
    data=>action('amount',{id:d.job.id,totalCents:cents(data.amount)}),{notice:'Il totale non può essere inferiore agli incassi registrati.'});
  if(name==='cancel')confirmModal('Annullare questo impegno?','L’orario verrà liberato. La registrazione resterà nello storico.',
    ()=>action('status',{id:d.job.id,status:'cancelled'}),'Annulla impegno');
  if(name==='no-show')confirmModal('Cliente non presentato?','Questa azione chiude l’appuntamento senza importi.',
    ()=>action('status',{id:d.job.id,status:'no_show'}),'Segna non presentato');
  if(name==='payment')formModal('Registra incasso',amountField('Importo incassato (€)',((d.job.total_cents-d.job.received_cents)/100).toFixed(2))
    +select('Metodo','method',[['carta','Carta'],['contanti','Contanti'],['bonifico','Bonifico'],['altro','Altro']],'carta'),
    data=>action('payment',{id:d.job.id,amountCents:cents(data.amount),method:data.method}),{label:'Registra incasso'});
  if(name==='void-payment')confirmModal('Stornare la registrazione?','L’importo uscirà dal totale incassato. Non è un rimborso al cliente.',
    ()=>action('void_payment',{id}),'Storna registrazione');
  if(name==='draft-new')invoiceDraftForm({job:d.job});
  if(name==='draft-edit')invoiceDraftForm({draft:d});
  if(name==='draft-simulate')confirmModal('Simulare l’invio?','Verrà registrato un esito di prova nel gestionale demo.',
    async()=>{await api('invoice-simulate',{}, {id:d.id,revision:d.revision});return {message:'Prova di invio completata.'};},'Conferma simulazione');
  if(name==='invoice-new')formModal('Registra fattura già emessa',field('Numero fattura','number','',{required:true,max:80})
    +field('Data emissione','day',me.today,{type:'date',required:true,max:me.today})
    +amountField('Totale lordo (€)',(d.job.total_cents/100).toFixed(2))+field('Note','notes','',{type:'textarea',max:600}),
    async data=>{const r=await action('invoice',{id:d.job.id,...data,amountCents:cents(data.amount)});return {href:'#invoice/'+r.id,message:'Fattura archiviata.'};},
    {notice:'Copia i dati dal documento emesso con il software di fatturazione. Questo passaggio non invia nulla allo SdI.'});
  if(name==='upload')formModal('Allega copia della fattura',field('File PDF (max 2 MB)','file','',{type:'file',required:true,accept:'application/pdf,.pdf'}),
    async ({file})=>{
      if(!file?.size||file.size>2097152)throw Error('Scegli un PDF fino a 2 MB.');
      const pdf=await new Promise((ok,fail)=>{const reader=new FileReader();
        reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>fail(Error('Impossibile leggere il file.'));reader.readAsDataURL(file);});
      return api('invoice-file',{}, {id:d.invoice.id,pdf});
    },{label:'Allega PDF',notice:'Carica solo il documento già emesso e verifica che sia del cliente corretto.'});
  if(name==='send-invoice'){
    const recipient=d.file?.recipient||d.invoice.email;
    confirmModal('Inviare la copia via email?','Destinatario: '+recipient+'. Verifica che il PDF associato alla fattura sia corretto.',
      async()=>{await api('invoice-send',{}, {id:d.invoice.id,recipient});return {message:'Email accettata dal servizio di invio.'};},'Invia email');
  }
}
shell.addEventListener('click',async e=>{
  const btn=e.target.closest('button[data-action]');
  if(!btn)return;
  const k=btn.dataset.action;
  if(k==='toggle-password'){
    const input=btn.form.elements.password;
    const reveal=input.type==='password';
    const label=reveal?'Nascondi password':'Mostra password';
    input.type=reveal?'text':'password';
    btn.setAttribute('aria-label',label);
    btn.title=label;
    btn.innerHTML=ico(reveal?'eyeOff':'eye');
  }else if(['notice-read','push-on','push-off','telegram-test'].includes(k)){
    btn.disabled=true;
    try{
      const message=k==='push-on'||k==='push-off'
        ?await togglePush(k==='push-on')
        :await api('notifications',{}, {action:k==='notice-read'?'read':k}).then(()=>
          k==='notice-read'?'Notifiche segnate come lette.':'Messaggio accettato da Telegram.');
      notify(message);await refresh({quiet:true});
    }catch(error){notify(error.message);}
    finally{btn.disabled=false;}
  }else if(k==='logout'){
    try{await api('logout',{},{});me=null;noticeState=null;newestSeen=null;login();}catch(e){notify(e.message);}
  }else if(k==='prev'||k==='next'){state.page+=k==='prev'?-1:1;refresh();}
  else if(k==='refresh')refresh();
  else show(k);
});
shell.addEventListener('submit',async e=>{
  const form=e.target;
  e.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  if(form.id==='login'){
    const b=form.querySelector('button[type="submit"]');b.disabled=true;
    try{await api('login',{},data);me=await api('me');route();}
    catch(e){form.querySelector('.error').textContent=e.message;}
    finally{b.disabled=false;}
  }else if(form.matches('[data-filter]')){
    state.filters=Object.fromEntries(Object.entries(data).filter(x=>x[1]!==''));state.page=1;refresh();
  }
});
(async()=>{
  shell.innerHTML='<main><p class="empty" role="status">Apertura gestionale…</p></main>';
  try{config=await api('config');me=await api('me');route();}
  catch(e){login(e.status===401?'':e.message);}
})();
