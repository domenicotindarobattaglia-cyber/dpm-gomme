import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDemo,demoQuery,actor,stranger } from '../server/demo-db.mjs';
import { addDays,invoiceDraft,midnight,today,validAction } from '../server/validation.mjs';
import { localStore } from '../server/store.mjs';

let db,store;
before(async()=>{db=await openDemo();store=localStore(db,demoQuery,actor,new Map());});
after(async()=>db?.close());
const fixture=(extra={})=>({requestId:randomUUID(),service:'cambio',name:'Cliente Test',phone:'+393330000111',
  plate:'TEST123',model:'Auto Demo',tyreSize:'195/65 R15',notes:'Richiesta controllata',...extra});
const getSlots=(service,p_web=true)=>store.rpc('dpm_slots',{p_service:service,p_web});
const book=(data,p_web=true)=>store.rpc('dpm_book',{p_data:data,p_web});
const action=(name,data,who=actor)=>store.rpc('dpm_operation',{p_action:name,p_data:data,p_actor:who});
const stats=()=>store.rpc('dpm_today',{p_day:today(),p_from:addDays(today(),-1),p_to:today()},'staff-token');

test('regole del calendario a Fermo, domenica, durata, griglia e ora legale',async()=>{
  const slots=await getSlots('nuove');
  assert.ok(slots.length>0);
  assert.ok(slots.every(s=>[0,30].includes(s.minute%60)));
  assert.ok(slots.every(s=>new Date(s.day+'T12:00Z').getUTCDay()!==0));
  assert.ok(slots.every(s=>+(new Date(s.ends_at))-+(new Date(s.starts_at))===3600000));
  assert.ok(slots.every(s=>Date.parse(s.starts_at)>=Date.now()+7200000-1000));
  assert.equal(midnight('2027-03-28'),'2027-03-27T23:00:00.000Z');
  assert.equal(midnight('2027-10-31'),'2027-10-30T22:00:00.000Z');
});

test('web → cliente e veicolo → coda, retry idempotente e sovrapposizioni',async()=>{
  const slot=(await getSlots('cambio'))[0];
  const data=fixture({day:slot.day,minute:slot.minute});
  const first=await book(data);
  assert.ok(first.id);
  assert.deepEqual(await book(data),first);
  await assert.rejects(book({...data,requestId:randomUUID()}),/SLOT_UNAVAILABLE/);
  const agenda=await store.select('dpm_agenda','staff-token',[['id','eq',first.id]]);
  const leads=await store.select('dpm_queue','staff-token',[['appointment_id','eq',first.id]]);
  assert.equal(agenda[0].plate,data.plate);
  assert.equal(agenda[0].notes,data.notes);
  assert.equal(agenda[0].service_name,'Cambio gomme stagionale');
  assert.equal(leads.length,1);
  assert.equal(leads[0].status,'new');
  const second=(await getSlots('cambio')).find(x=>x.day===slot.day&&x.minute>=slot.minute+60) || (await getSlots('cambio')).at(-1);
  await book(fixture({day:second.day,minute:second.minute,name:'Nome Diverso'}));
  const customers=await store.select('dpm_customers','staff-token',[['phone','eq',data.phone]]);
  assert.equal(customers.length,1);assert.equal(customers[0].name,data.name);
  assert.equal((await store.select('dpm_vehicles','staff-token',[['customer_id','eq',customers[0].id]])).length,1);
  assert.ok((await stats()).callbacks>=1);
  await action('status',{id:first.id,status:'cancelled'});
  assert.ok((await getSlots('cambio')).some(x=>x.day===slot.day&&x.minute===slot.minute));
  assert.equal((await store.select('dpm_queue','staff-token',[['appointment_id','eq',first.id]]))[0].status,'closed');
});

test('richiamo con esito, conversione lead, modifica e chiusure',async()=>{
  const c={name:'Cliente Preventivo',phone:'+393330000222',email:'cliente@example.test'};
  const l=await action('lead',{...c,subject:'Preventivo quattro gomme',source:'telefono'});
  const next=addDays(today(),1)+'T09:30';
  await action('contact',{id:l.id,status:'follow_up',followUpAt:next,channel:'telefono',outcome:'Vuole un preventivo.'});
  const contacts=await store.select('dpm_contacts','staff-token',[['lead_id','eq',l.id]]);
  assert.equal(contacts[0].outcome,'Vuole un preventivo.');
  const slot=(await getSlots('cambio',false)).find(s=>s.day>today());
  const a=await action('book',fixture({...c,day:slot.day,minute:slot.minute,leadId:l.id}));
  assert.equal((await store.select('dpm_queue','staff-token',[['id','eq',l.id]]))[0].appointment_id,a.id);
  const other=(await getSlots('cambio',false)).find(s=>s.day>slot.day);
  await action('move',{id:a.id,day:other.day,minute:other.minute});
  assert.equal(+new Date((await store.select('dpm_agenda','staff-token',[['id','eq',a.id]]))[0].starts_at),+new Date(other.starts_at));
  await assert.rejects(action('block',{from:other.day+'T07:00',to:other.day+'T20:00',notes:'Chiusura'}),{code:'23P01'});
  const block=await action('block',{from:slot.day+'T'+String(slot.minute/60|0).padStart(2,'0')+':'+String(slot.minute%60).padStart(2,'0'),
    to:slot.day+'T'+String(slot.minute/60|0).padStart(2,'0')+':'+(slot.minute%60===0?'15':'45'),notes:'Formazione'});
  assert.ok(!(await getSlots('cambio')).some(s=>s.day===slot.day&&s.minute===slot.minute));
  await action('status',{id:block.id,status:'cancelled'});
});

test('importi, incasso parziale, storno, fattura esterna e copia privata',async()=>{
  const b=await action('lead',{name:'Cliente Incassi',phone:'+393330000333',email:'conti@example.test',subject:'Cambio gomme',source:'officina'});
  const lead=(await store.select('dpm_queue','staff-token',[['id','eq',b.id]]))[0];
  const v=(await db.query("insert into public.dpm_vehicles(customer_id,plate) values ($1,'DEMO321') returning id",[lead.customer_id])).rows[0];
  const job=(await db.query(`insert into public.dpm_calendar (kind,status,source,customer_id,vehicle_id,service_id,starts_at,ends_at)
    values('appointment','confirmed','desk',$1,$2,'cambio',now()-interval '10 days 1 hour',now()-interval '10 days') returning id`,[lead.customer_id,v.id])).rows[0];
  await action('status',{id:job.id,status:'completed',totalCents:12000});
  const payParams={p_action:'payment',p_data:{id:job.id,amountCents:4500,method:'carta'},p_actor:actor,p_key:randomUUID()};
  const payment=await store.rpc('dpm_operation',payParams);
  assert.deepEqual(await store.rpc('dpm_operation',payParams),payment);
  assert.equal((await store.select('dpm_agenda','staff-token',[['id','eq',job.id]]))[0].balance_cents,7500);
  await assert.rejects(action('payment',{id:job.id,amountCents:8000,method:'contanti'}),/PAYMENT_LIMIT/);
  assert.equal((await stats()).received,4500);
  assert.equal((await stats()).outstanding,7500);
  await action('void_payment',{id:payment.id});
  assert.equal((await stats()).received,0);
  assert.equal((await stats()).outstanding,12000);
  const f=await action('invoice',{id:job.id,number:'TEST-01',day:today(),amountCents:12000});
  assert.equal((await stats()).invoiced,12000);
  await assert.rejects(action('invoice',{id:job.id,number:'test-01',day:today(),amountCents:12000}),{code:'23505'});
  await store.insert('dpm_invoice_files',{invoice_id:f.id,pdf_base64:Buffer.from('%PDF-1.4 test').toString('base64')});
  await assert.rejects(demoQuery(db,actor,'select pdf_base64 from public.dpm_invoice_files'),{code:'42501'});
  const claim=await store.rpc('dpm_claim_email',{p_id:f.id,p_recipient:'conti@example.test'});
  assert.equal(claim.recipient,'conti@example.test');
  await assert.rejects(store.rpc('dpm_claim_email',{p_id:f.id,p_recipient:'altro@example.test'}),/CHECK_EMAIL/);
});

test('invoker grants, account non abilitato, nessuna scrittura dal browser',async()=>{
  assert.equal((await demoQuery(db,stranger,'select * from public.dpm_agenda')).length,0);
  assert.equal((await demoQuery(db,stranger,'select * from public.dpm_customers')).length,0);
  assert.equal((await demoQuery(db,stranger,'select invoice_id from public.dpm_invoice_files')).length,0);
  assert.ok((await demoQuery(db,actor,'select * from public.dpm_agenda')).length>0);
  await assert.rejects(demoQuery(db,actor,'update public.dpm_calendar set notes=$1',['no']),{code:'42501'});
  await assert.rejects(demoQuery(db,actor,"select * from public.dpm_slots('cambio')"),{code:'42501'});
  await assert.rejects(action('lead',{},stranger),{code:'42501'});
  await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role anon');await tx.query('select * from public.dpm_customers');}),{code:'42501'});
});

test('bozze, revisione concorrente e simulazione idempotente fuori dal fatturato',async()=>{
  const previous=await stats();
  const data=invoiceDraft({customer:'Cliente Demo',day:today(),items:[
    {description:'Valvola',quantity:1,unitCents:102,rate:22},
    {description:'Valvola',quantity:1,unitCents:102,rate:22},
    {description:'Pneumatico',quantity:2,unitCents:4000,rate:10}
  ]});
  assert.deepEqual(data.totals,{net:8204,tax:845,gross:9049});
  const draft={p_id:randomUUID(),p_job:null,p_simulation:true,p_revision:0,p_data:data};
  const doc=await store.rpc('dpm_save_invoice_draft',draft);
  assert.equal(doc.revision,1);
  assert.deepEqual(await store.rpc('dpm_save_invoice_draft',draft),doc);
  const edit={...draft,p_revision:1,p_data:{...data,customer:'Nome rettificato'}};
  assert.equal((await store.rpc('dpm_save_invoice_draft',edit)).revision,2);
  await assert.rejects(store.rpc('dpm_save_invoice_draft',{...edit,p_data:data}),/INVOICE_DRAFT_CHANGED/);
  await assert.rejects(store.rpc('dpm_simulate_invoice_send',{p_id:draft.p_id,p_revision:1}),/INVOICE_DRAFT_CHANGED/);
  const submitted=await store.rpc('dpm_simulate_invoice_send',{p_id:draft.p_id,p_revision:2});
  assert.ok(submitted.simulated_at);
  assert.deepEqual(await store.rpc('dpm_simulate_invoice_send',{p_id:draft.p_id,p_revision:2}),submitted);
  await assert.rejects(store.rpc('dpm_save_invoice_draft',{...edit,p_revision:2}),/INVOICE_DRAFT_CHANGED/);
  await assert.rejects(demoQuery(db,actor,'select data from public.dpm_invoice_drafts'),{code:'42501'});
  const live=await store.rpc('dpm_save_invoice_draft',{...draft,p_id:randomUUID(),p_simulation:false});
  await assert.rejects(store.rpc('dpm_simulate_invoice_send',{p_id:live.id,p_revision:1}),/INVOICE_DRAFT_CHANGED/);
  assert.equal((await stats()).invoiced,previous.invoiced);
});

test('normalizzazione lato server, campi extra e valori non validi',()=>{
  const data=validAction('booking',fixture({day:today(),minute:480,phone:'333 000 0111',plate:'aa-000-bb',status:'completed',totalCents:99}));
  assert.equal(data.phone,'+393330000111');assert.equal(data.plate,'AA000BB');assert.equal(data.status,undefined);assert.equal(data.totalCents,undefined);
  assert.throws(()=>validAction('booking',fixture({day:'2026-02-31',minute:480})),{status:400});
  assert.throws(()=>validAction('payment',{id:randomUUID(),amountCents:0,method:'carta'}),{status:400});
});

test('simulazione 09–19:30 anche la domenica, avviso unico e visibile solo allo staff',async()=>{
  const simulated=await store.rpc('dpm_sim_slots',{p_service:'foratura',p_web:true});
  assert.ok(simulated.some(s=>new Date(s.day+'T12:00Z').getUTCDay()===0&&s.minute===540));
  assert.ok(simulated.every(s=>s.minute>=540&&s.minute<=1140));
  const slot=simulated.find(s=>s.day>today()&&s.minute===1140);
  const data=fixture({service:'foratura',day:slot.day,minute:slot.minute,phone:'+393330000777'});
  const book=()=>store.rpc('dpm_sim_book',{p_data:data,p_web:true});
  const result=await book();
  assert.deepEqual(await book(),result);
  const read=(who)=>demoQuery(db,who,'select appointment_id from public.dpm_notifications where appointment_id=$1',[result.id]);
  assert.equal((await read(actor)).length,1);
  assert.equal((await read(stranger)).length,0);
  assert.equal((await store.rpc('dpm_claim_notification',{p_id:result.id})).appointment_id,result.id);
  assert.equal(await store.rpc('dpm_claim_notification',{p_id:result.id}),null);
});
