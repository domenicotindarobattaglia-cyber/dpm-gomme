import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir,access } from 'node:fs/promises';

const port=process.env.DPM_TEST_PORT||'4189';
const origin='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['server/dev.mjs'],{env:{...process.env,PORT:port,DPM_DEMO:'1',DPM_DEMO_MEMORY:'1'},stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{
    child.once('error',reject);child.once('exit',c=>reject(Error('Il server di test si è fermato ('+c+').')));
    child.stdout.on('data',x=>{if(String(x).includes(origin))resolve();});
  });
  const mac='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const executablePath=process.env.DPM_CHROME||await access(mac).then(()=>mac).catch(()=>undefined);
  browser=await chromium.launch({executablePath,args:['--no-sandbox'],headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  const page=await context.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const req=(op,body)=>context.request.post(origin+'/api/dpm?op='+op,{headers:{origin},data:body});
  const direct=(op)=>context.request.get(origin+'/api/dpm?op='+op);
  assert.equal((await direct('clients')).status(),401);
  assert.equal((await context.request.post(origin+'/api/dpm?op=login',{headers:{origin:'https://example.test'},data:{}})).status(),403);
  const external=(s)=>s.startsWith('/gestionale')?s:'/gestionale/#'+s;

  await page.goto(origin+'/');
  await page.getByRole('button',{name:/Riparazione foratura/}).click();
  await page.getByRole('button',{name:'Avanti',exact:true}).click();
  await page.locator('.day:not([disabled])').first().click();
  const slot=page.locator('.slot:not([disabled])').first();
  const time=await slot.textContent();
  await slot.click();
  await page.getByRole('button',{name:'Avanti',exact:true}).click();
  await page.getByLabel('Nome e cognome').fill('Cliente Prova Web');
  await page.getByLabel('Telefono').fill('333 000 9021');
  await page.getByLabel('Targa').fill('AA000ZZ');
  await page.getByLabel('Modello auto').fill('Panda demo');
  await page.getByLabel('Misura gomme').fill('175/65 R14');
  await page.getByLabel('Note').fill('Pneumatico anteriore destro.');
  await page.getByRole('button',{name:'Avanti',exact:true}).click();
  await page.getByRole('button',{name:'Conferma prenotazione'}).click();
  await page.getByRole('heading',{name:'Prenotazione confermata!'}).waitFor();
  assert.ok((await page.getByRole('link',{name:'Aggiungi al mio calendario'}).getAttribute('href')).includes('dates='));
  console.log('✓ Prenotazione web e riferimento salvato');

  await page.goto(origin+external('leads'));
  await page.getByRole('button',{name:'Entra nella demo'}).click();
  await page.getByRole('link',{name:'Cliente Prova Web'}).click();
  await page.getByRole('heading',{name:'Riparazione foratura',exact:true}).waitFor();
  await page.getByRole('button',{name:'Registra contatto'}).click();
  await page.getByLabel('Esito della conversazione').fill('Confermata la targa e spiegato intervento.');
  await page.getByRole('button',{name:'Salva',exact:true}).click();
  await page.getByText('Confermata la targa e spiegato intervento.').waitFor();
  await page.getByRole('link',{name:'Apri appuntamento'}).click();
  await page.getByText('Pneumatico anteriore destro.').waitFor();
  assert.ok((await page.locator('.meta').innerText()).includes(time));
  await page.getByRole('link',{name:'Scheda cliente'}).click();
  await page.getByRole('heading',{name:'Cliente Prova Web'}).waitFor();
  await page.getByText('Panda demo · 175/65 R14').waitFor();
  await page.getByRole('button',{name:'Modifica scheda'}).click();
  await page.getByLabel('Email (facoltativa)').fill('prova@example.test');
  await page.getByRole('button',{name:'Salva',exact:true}).click();
  await page.getByText('prova@example.test').waitFor();
  console.log('✓ Richiamo, storico lavoro, scheda cliente e veicolo');

  const slots=await (await direct('slots&service=nuove')).json();
  const s=slots[0];
  const bookings=[1,2].map(n=>req('booking',{requestId:randomUUID(),service:'nuove',day:s.day,minute:s.minute,
    name:'Doppia Richiesta '+n,phone:'333 100 200'+n,plate:'ZZ000A'+n}));
  const codes=(await Promise.all(bookings)).map(r=>r.status()).sort();
  assert.deepEqual(codes,[201,409]);
  console.log('✓ Due richieste sullo stesso orario: una sola conferma');

  const config=await (await direct('config')).json();
  const lead=await req('action',{action:'lead',name:'Cliente Preventivo',phone:'333 000 9022',subject:'Preventivo quattro gomme',source:'telefono'});
  assert.equal(lead.status(),200);
  const upcoming=(await (await direct('slots&service=equil')).json()).find(x=>x.day>config.today);
  await page.goto(origin+external('agenda'));
  await page.getByRole('heading',{name:'Agenda',exact:true}).waitFor();
  await page.getByRole('button',{name:'+ Prenota'}).click();
  const dlg=page.getByRole('dialog');
  await dlg.getByLabel('Nome e cognome').fill('Cliente Banco Prova');
  await dlg.getByLabel('Telefono').fill('333 000 9030');
  await dlg.getByLabel('Servizio').selectOption('equil');
  await dlg.getByLabel('Giorno').fill(upcoming.day);
  await dlg.getByLabel('Orario').getByRole('option',{name:'Scegli un orario'}).waitFor({state:'attached'});
  await dlg.getByLabel('Orario').selectOption(String(upcoming.minute));
  await dlg.getByLabel('Targa').fill('AB123ZZ');
  await dlg.getByRole('button',{name:'Prenota',exact:true}).click();
  await page.getByRole('heading',{name:'Equilibratura',exact:true}).waitFor();
  await page.getByRole('button',{name:'Annulla',exact:true}).click();
  await dlg.getByRole('button',{name:'Annulla impegno'}).click();
  await page.getByText('Annullato',{exact:true}).waitFor();
  console.log('✓ Inserimento manuale e annullamento appuntamento');

  await page.goto(origin+external('home'));
  await page.getByRole('heading',{name:'Panoramica officina'}).waitFor();
  await mkdir('test-results',{recursive:true});
  await page.locator('#toast').waitFor({state:'hidden'});
  await page.screenshot({path:'test-results/gestionale-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'test-results/gestionale-mobile.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.goto(origin+external('billing'));
  await page.getByRole('heading',{name:'Incassi e fatture'}).waitFor();
  await page.getByText('Fatturato registrato',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Esci',exact:true}).click();
  await page.getByRole('heading',{name:'Accesso officina'}).waitFor();
  assert.equal((await direct('clients')).status(),401);
  assert.deepEqual(errors,[]);
  console.log('✓ Cruscotto desktop e mobile, incassi e logout');
} finally {
  await browser?.close();
  child.kill('SIGTERM');
}
