import { randomBytes } from 'node:crypto';
import { dispatchAppointment, notificationFeed, notificationAction } from './notifications.mjs';
import { HttpError, upstream } from './store.mjs';
import { str, one, date, uuid, email, service, validAction, today, addDays, midnight, invoiceDraft, number } from './validation.mjs';

const env=process.env;
const sessionCookie='dpm_session';
const pageSize=25;
const cbStatus=['new','follow_up','contacted','closed'];
const agStatus=['confirmed','completed','cancelled','no_show','blocked'];
const actions=['book','move','lead','contact','customer','vehicle','block','status','amount','payment','void_payment','invoice'];
const safeUrl = v => {try {const u=new URL(v); return u.protocol==='https:' && !u.username && !u.password ? u.href : null;} catch{return null;}};
const authError=() => new HttpError(401,'Accedi al gestionale.');
const forbidden=() => new HttpError(403,'Account non abilitato per D.P.M. Gomme.');
const cfgError=() => new HttpError(503,'Le prenotazioni online non sono ancora attive.');
const asDate=v=>v instanceof Date?v.toISOString().slice(0,10):v;
const lookup=(s,table,token,col,value,columns)=>s.select(table,token,[[col,'eq',value]],{limit:1,columns}).then(rows=>rows[0]);
const requireFound=v=>{if(!v) throw new HttpError(404,'Elemento non trovato.');return v;};
const cookieVal=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1);

async function jsonBody(req,max=16384) {
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) throw new HttpError(415,'Formato richiesta non valido.');
  if(Number(req.headers['content-length'])>max) throw new HttpError(413,'Il file o il messaggio è troppo grande.');
  let value=req.body;
  if(value===undefined) {
    const chunks=[]; let size=0;
    for await(const chunk of req) {
      size+=chunk.length;
      if(size>max) throw new HttpError(413,'Il file o il messaggio è troppo grande.');
      chunks.push(chunk);
    }
    value=Buffer.concat(chunks).toString();
  }
  if(Buffer.isBuffer(value)) value=value.toString();
  if(typeof value==='string') {
    try {value=JSON.parse(value);} catch {throw new HttpError(400,'Richiesta non valida.');}
  }
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new HttpError(400,'Richiesta non valida.');
  if(Buffer.byteLength(JSON.stringify(value))>max) throw new HttpError(413,'Il file o il messaggio è troppo grande.');
  return value;
}
function setSession(res,token,age,demo) {
  res.setHeader('Set-Cookie',sessionCookie+'='+token+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age='+age+(demo?'':'; Secure'));
}
function pag(p) {
  const page=Number(p.get('page')||1);
  if(!Number.isInteger(page)||page<1||page>10000) throw new HttpError(400,'Pagina non valida.');
  return {offset:(page-1)*pageSize,limit:pageSize+1};
}
const pack=rows=>({items:rows.slice(0,pageSize),hasMore:rows.length>pageSize});
const pdfBuffer=s=>Buffer.from(s,'base64');

export function makeHandler({store,demo=false,sessions,origin=env.DPM_ORIGIN,fetcher=upstream}={}) {
  const getStore=typeof store==='function'?store:()=>store;
  const simulation=demo||(env.VERCEL_ENV==='preview'&&env.DPM_SIMULATION==='1'&&Boolean(origin));
  const privacy=safeUrl(env.DPM_PRIVACY_URL);
  const publicEnabled=simulation||Boolean(privacy&&origin&&env.TURNSTILE_SITE_KEY&&env.TURNSTILE_SECRET_KEY);
  const emailEnabled=!simulation&&Boolean(env.RESEND_API_KEY&&env.DPM_INVOICE_FROM);
  const slotFunction=simulation?'dpm_sim_slots':'dpm_slots';
  const bookingFunction=simulation?'dpm_sim_book':'dpm_book';
  const operationFunction=simulation?'dpm_sim_operation':'dpm_operation';
  async function dispatch(s,id) {
    await dispatchAppointment(s,id,simulation).catch(e=>console.warn('Notifiche non inviate',{code:e.code||e.name}));
  }
  async function staff(s,req) {
    const token=cookieVal(req);
    if(!token) throw authError();
    let user;
    try{user=await s.auth('user',token);}catch(e){if([400,401,403].includes(e.upstreamStatus||e.status))throw authError();throw e;}
    if(!user?.id) throw authError();
    const member=await lookup(s,'dpm_staff',token,'user_id',user.id,'user_id');
    if(!member) throw forbidden();
    return {user,token};
  }
  async function verifyChallenge(body) {
    if(simulation) return;
    if(!publicEnabled) throw cfgError();
    const token=str(body.challenge,1,2048,'la verifica antispam');
    const data=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token})
    });
    if(!data?.success||data.hostname!==new URL(origin).hostname||data.action!=='booking') {
      throw new HttpError(400,'Completa di nuovo la verifica antispam.');
    }
  }

  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
    try {
      const p=new URL(req.url,'http://localhost').searchParams;
      const op=p.get('op');
      const method=req.method;
      if(method!=='GET'&&method!=='POST') throw new HttpError(405,'Metodo non consentito.');
      if(method==='POST'&&(!origin||req.headers.origin!==origin)) throw new HttpError(403,'Origine della richiesta non valida.');
      if(op==='config'&&method==='GET') return send(200,{demo,simulation,enabled:publicEnabled,today:today(),privacy,siteKey:simulation?null:env.TURNSTILE_SITE_KEY||null});
      const s=getStore();
      if(op==='login'&&method==='POST') {
        const b=await jsonBody(req);
        if(demo) {
          const key=randomBytes(32).toString('hex');
          const now=Date.now();
          for(const [k,exp] of sessions) if(exp<=now) sessions.delete(k);
          if(sessions.size>=500) sessions.delete(sessions.keys().next().value);
          sessions.set(key,now+3600000);
          setSession(res,key,3600,demo);
        } else {
          let token;
          try {
            token=await s.auth('token?grant_type=password',null,{email:email(b.email,false),password:(typeof b.password==='string'&&b.password.length>0&&b.password.length<=256) ? b.password : (()=>{throw new HttpError(400,'Controlla la password.');})()});
          } catch(e) {if(e.status)throw e; if(e.upstreamStatus===429)throw new HttpError(429,'Troppi tentativi. Riprova tra poco.');if(e.upstreamStatus>=400&&e.upstreamStatus<500)throw new HttpError(401,'Email o password non valide.');throw e;}
          if(!token?.access_token||!token?.user?.id) throw authError();
          if(!await lookup(s,'dpm_staff',token.access_token,'user_id',token.user.id)) throw forbidden();
          setSession(res,token.access_token,Math.min(3600,token.expires_in || 3600),demo);
        }
        return send(200,{ok:true});
      }
      if(op==='logout'&&method==='POST') {
        const token=cookieVal(req);
        setSession(res,'',0,demo);
        if(token) await s.auth('logout?scope=local',token,{}).catch(()=>{});
        return send(200,{ok:true});
      }
      if(op==='slots'&&method==='GET') {
        if(!publicEnabled) throw cfgError();
        const slots=await s.rpc(slotFunction,{p_service:service(p.get('service')),p_web:true});
        return send(200,slots.map(x=>({day:asDate(x.day),minute:x.minute})));
      }
      if(op==='booking'&&method==='POST') {
        if(!publicEnabled) throw cfgError();
        const b=await jsonBody(req);
        const data=validAction(op,b);
        await verifyChallenge(b);
        const booking=await s.rpc(bookingFunction,{p_data:data,p_web:true});
        await dispatch(s,booking.id);
        return send(201,booking);
      }

      const {user,token}=await staff(s,req);
      const day=today(), opt=method==='GET'?pag(p):{};
      if(op==='me'&&method==='GET') {
        const services=await s.select('dpm_services',token,[['active','eq',true]],{limit:50,order:'name.asc'});
        return send(200,{demo,simulation,emailEnabled,email:user.email,today:day,services});
      }
      if(op==='notifications'&&method==='GET') return send(200,await notificationFeed(s,user,token));
      if(op==='notifications'&&method==='POST') {
        const b=await jsonBody(req);
        return send(200,await notificationAction(s,user,b.action,b));
      }
      if(op==='overview'&&method==='GET') {
        const from=date(p.get('from')||day.slice(0,7)+'-01'), to=date(p.get('to')||day);
        if(to<from||addDays(from,366)<to) throw new HttpError(400,'Scegli un periodo di al massimo un anno.');
        const [stats,agenda,queue,upcoming]=await Promise.all([
          s.rpc('dpm_today',{p_day:day,p_from:from,p_to:to},token),
          s.select('dpm_agenda',token,[['starts_at','gte',midnight(day)],['starts_at','lt',midnight(addDays(day,1))]],{limit:30,order:'starts_at.asc'}),
          s.select('dpm_queue',token,[['follow_up_at','lte',new Date().toISOString()]],{limit:6,order:'follow_up_at.asc'}),
          s.select('dpm_agenda',token,[['status','eq','confirmed'],['starts_at','gte',midnight(addDays(day,1))]],{limit:4,order:'starts_at.asc'})
        ]);
        return send(200,{stats,agenda,queue,upcoming,from,to});
      }
      if(op==='agenda'&&method==='GET') {
        const from=date(p.get('from')||day),to=date(p.get('to')||addDays(from,6));
        if(to<from||addDays(from,92)<to) throw new HttpError(400,'Scegli un periodo di al massimo tre mesi.');
        const filters=[['ends_at','gt',midnight(from)],['starts_at','lt',midnight(addDays(to,1))]];
        if(p.get('status')) filters.push(['status','eq',one(p.get('status'),agStatus)]);
        return send(200,pack(await s.select('dpm_agenda',token,filters,{...opt,order:'starts_at.asc,id.asc'})));
      }
      if(op==='desk-slots'&&method==='GET') {
        const skip=p.get('skip')?uuid(p.get('skip')):null;
        const slots=await s.rpc(slotFunction,{p_service:service(p.get('service')),p_web:false,p_skip:skip,p_day:date(p.get('day'))});
        return send(200,slots.map(x=>({day:asDate(x.day),minute:x.minute})));
      }
      if(op==='leads'&&method==='GET') {
        const filter=p.get('status')||'due';
        const terms=filter==='due'?[['follow_up_at','not.is','null']]:filter==='all'?[]:[['status','eq',one(filter,cbStatus)]];
        return send(200,pack(await s.select('dpm_queue',token,terms,{...opt,order:filter==='due'?'follow_up_at.asc,id.asc':'created_at.desc,id.desc'})));
      }
      if(op==='lead-detail'&&method==='GET') {
        const id=uuid(p.get('id'));
        const [lead,contacts]=await Promise.all([
          lookup(s,'dpm_queue',token,'id',id),
          s.select('dpm_contacts',token,[['lead_id','eq',id]],{...opt,order:'created_at.desc,id.desc'})
        ]);
        return send(200,{lead:requireFound(lead),contacts:pack(contacts)});
      }
      if(op==='clients'&&method==='GET') {
        const q=str(p.get('q'),0,100);
        const field=one(p.get('field')||'name',['name','phone']);
        return send(200,pack(await s.select('dpm_customers',token,q?[[field,'ilike',q]]:[],{...opt,order:'name.asc,id.asc'})));
      }
      if(op==='client-detail'&&method==='GET') {
        const id=uuid(p.get('id'));
        const filter=[['customer_id','eq',id]];
        const [client,vehicles,appointments,leads,invoices]=await Promise.all([
          lookup(s,'dpm_customers',token,'id',id),
          s.select('dpm_vehicles',token,filter,{...opt,order:'plate.asc'}),
          s.select('dpm_agenda',token,filter,{...opt,order:'starts_at.desc,id.desc'}),
          s.select('dpm_queue',token,filter,{...opt,order:'created_at.desc,id.desc'}),
          s.select('dpm_billing',token,filter,{...opt,order:'issued_on.desc,id.desc'})
        ]);
        return send(200,{client:requireFound(client),vehicles:pack(vehicles),appointments:pack(appointments),leads:pack(leads),invoices:pack(invoices)});
      }
      if(op==='job'&&method==='GET') {
        const id=uuid(p.get('id'));
        const filter=[['appointment_id','eq',id]];
        const [job,payments,invoices]=await Promise.all([
          lookup(s,'dpm_agenda',token,'id',id),
          s.select('dpm_payments',token,filter,{...opt,order:'paid_at.desc,id.desc'}),
          s.select('dpm_billing',token,filter,{...opt,order:'issued_on.desc,id.desc'})
        ]);
        return send(200,{job:requireFound(job),payments:pack(payments),invoices:pack(invoices)});
      }
      if(op==='unpaid'&&method==='GET') {
        return send(200,pack(await s.select('dpm_agenda',token,[['balance_cents','gt',0]],{...opt,order:'completed_at.desc,id.desc'})));
      }
      if(op==='invoices'&&method==='GET') {
        return send(200,pack(await s.select('dpm_billing',token,[],{...opt,order:'issued_on.desc,id.desc'})));
      }
      if(op==='invoice-drafts'&&method==='GET') {
        const result=pack(await s.select('dpm_invoice_drafts',null,[['simulation','eq',simulation]],{...opt,order:'updated_at.desc,id.desc'}));
        return send(200,{...result,items:result.items.map(draft=>({
          id:draft.id,customer:draft.data.customer,gross:draft.data.totals.gross,
          updated_at:draft.updated_at,simulated_at:draft.simulated_at
        }))});
      }
      if(op==='invoice-draft'&&method==='GET') {
        return send(200,requireFound(await s.select('dpm_invoice_drafts',null,
          [['id','eq',uuid(p.get('id'))],['simulation','eq',simulation]],{limit:1}).then(rows=>rows[0])));
      }
      if(op==='invoice-draft'&&method==='POST') {
        const b=await jsonBody(req);
        const result=await s.rpc('dpm_save_invoice_draft',{
          p_id:uuid(b.id),p_job:b.jobId?uuid(b.jobId):null,p_simulation:simulation,
          p_revision:number(b.revision,0,1000000,'la versione della bozza'),p_data:invoiceDraft(b)
        });
        return send(200,result);
      }
      if(op==='invoice-simulate'&&method==='POST') {
        if(!simulation) throw new HttpError(403,'La simulazione è disponibile nell’anteprima di prova.');
        const b=await jsonBody(req),id=uuid(b.id);
        const existing=requireFound(await s.select('dpm_invoice_drafts',null,
          [['id','eq',id],['simulation','eq',true]],{limit:1}).then(rows=>rows[0]));
        const {vat,taxCode,address,zip,city,province}=existing.data;
        if(!(vat||taxCode)||!address||!zip||!city||!province) {
          throw new HttpError(400,'Completa i dati fiscali e l’indirizzo del cliente prima della prova.');
        }
        return send(200,await s.rpc('dpm_simulate_invoice_send',{
          p_id:id,p_revision:number(b.revision,1,1000000,'la versione della bozza')
        }));
      }
      if(op==='invoice-detail'&&method==='GET') {
        const id=uuid(p.get('id'));
        const [invoice,file]=await Promise.all([lookup(s,'dpm_billing',token,'id',id),
          lookup(s,'dpm_invoice_files',token,'invoice_id',id,'invoice_id,recipient,requested_at,sent_at')]);
        return send(200,{invoice:requireFound(invoice),file:file||null});
      }
      if(op==='invoice-file'&&method==='GET') {
        const file=requireFound(await lookup(s,'dpm_invoice_files',null,'invoice_id',uuid(p.get('id')),'pdf_base64'));
        res.setHeader('Content-Type','application/pdf');
        res.setHeader('Content-Disposition','attachment; filename="copia-fattura.pdf"');
        return res.end(pdfBuffer(file.pdf_base64));
      }
      if(op==='invoice-file'&&method==='POST') {
        const b=await jsonBody(req,2800000),id=uuid(b.id);
        const content=str(b.pdf,8,2796204,'il PDF');
        const pdf=pdfBuffer(content);
        if(pdf.length>2097152||pdf.subarray(0,5).toString()!=='%PDF-'||pdf.toString('base64')!==content) {
          throw new HttpError(400,'Allega il PDF della fattura già emessa (massimo 2 MB).');
        }
        await s.insert('dpm_invoice_files',{invoice_id:id,pdf_base64:content});
        return send(201,{ok:true});
      }
      if(op==='invoice-send'&&method==='POST') {
        if(!emailEnabled) throw new HttpError(503,'Invio email non configurato.');
        const b=await jsonBody(req),id=uuid(b.id),recipient=email(b.recipient,false);
        const file=await s.rpc('dpm_claim_email',{p_id:id,p_recipient:recipient});
        if(file.sent_at) return send(200,{ok:true});
        let result;
        try {
          result=await fetcher('https://api.resend.com/emails',{
            method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'dpm-invoice/'+id},
            body:JSON.stringify({from:env.DPM_INVOICE_FROM,to:[file.recipient],subject:'Copia fattura · D.P.M. Gomme',
              text:'Buongiorno, in allegato trova la copia della fattura già emessa. D.P.M. Gomme',
              attachments:[{filename:'copia-fattura.pdf',content:file.pdf_base64}]})
          });
          if(!result?.id) throw Error('NO_PROVIDER_ID');
        } catch {throw new HttpError(502,'Invio non confermato. Puoi riprovare al medesimo indirizzo.');}
        await s.update('dpm_invoice_files',id,{sent_at:new Date().toISOString(),provider_id:result.id});
        return send(200,{ok:true});
      }
      if(op==='action'&&method==='POST') {
        const b=await jsonBody(req);
        const a=one(b.action,actions,'l’operazione');
        const result=await s.rpc(operationFunction,{p_action:a,p_data:validAction(a,b),p_actor:user.id,p_key:b.operationId?uuid(b.operationId):null});
        if(a==='book')await dispatch(s,result.id);
        return send(200,result);
      }
      throw new HttpError(404,'Operazione non disponibile.');
    } catch(e) {
      const mapped={
        'SLOT_UNAVAILABLE':[409,'Questo orario non è più disponibile. Scegline un altro.'],
        'BOOKING_LIMIT':[429,'Troppe prenotazioni per questo numero. Riprova più tardi.'],
        'PUSH_DEVICE_LIMIT':[409,'Hai raggiunto il limite di 10 dispositivi.'],
        'PUSH_DEVICE_OWNED':[409,'Questo browser è associato a un altro account.'],
        'PAYMENT_LIMIT':[409,'L’importo non è compatibile con il saldo dell’intervento.'],
        'INVOICE_DRAFT_CHANGED':[409,'La bozza è cambiata. Chiudi il modulo e aggiorna la pagina.'],
        'INVOICE_JOB_UNAVAILABLE':[409,'L’intervento collegato deve risultare completato.'],
        'CHECK_EMAIL':[409,'Verifica il precedente tentativo nel pannello del provider prima di inviare di nuovo.'],
        '23P01':[409,'L’orario si sovrappone a un altro impegno.'],
        '23505':[409,'Esiste già una registrazione con questi dati.'],
        'P0002':[409,'L’elemento non esiste più o il suo stato è cambiato. Aggiorna la pagina.'],
        '42501':[403,'Operazione non consentita.'],
        '23503':[400,'Controlla i riferimenti inseriti.'],
        '23514':[400,'Controlla i valori inseriti.'],
        '23502':[400,'Compila tutti i campi obbligatori.'],
        '22023':[400,'Controlla i valori inseriti.']
      };
      if(e instanceof HttpError) return send(e.status,{error:e.message});
      const d=mapped[e.message]||mapped[e.code];
      if(d) return send(d[0],{error:d[1]});
      console.error('dpm request failed',{code:e.code||e.name,status:e.upstreamStatus});
      return send(500,{error:'Operazione non riuscita. Riprova tra poco.'});
    }
  };
}
