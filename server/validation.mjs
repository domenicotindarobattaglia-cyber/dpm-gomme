import { HttpError } from './store.mjs';
import { invoiceRates, invoiceTotals } from '../assets/invoice.mjs';
const dateFormat = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
export const today = () => dateFormat.format(new Date());
export function addDays(day,n) {
  const d=new Date(day+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10);
}
// Offsets for Europe/Rome at local midnight, used only for calendar ranges.
export function midnight(day) {
  const noon=new Date(day+'T12:00:00Z');
  const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',hour:'numeric',hourCycle:'h23'}).format(noon);
  const approx=new Date(day+'T00:00:00Z'); approx.setUTCHours(-(+hour-12));
  const formattedDate=dateFormat.format(approx);
  const localHour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',hour:'numeric',hourCycle:'h23'}).format(approx);
  const correction=formattedDate<day ? Number(localHour)-24 : Number(localHour);
  return new Date(+approx-correction*3600000).toISOString();
}
const bad = label => {throw new HttpError(400,'Controlla '+label+'.');};
export function str(v,min,max,label='i dati inseriti') {
  if(typeof v!=='string') return min>0 ? bad(label) : '';
  const t=v.trim();
  if(t.length<min||t.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(t)) bad(label);
  return t;
}
export function one(v,choices,label='il valore selezionato') { return choices.includes(v)?v:bad(label); }
export function number(v,min,max,label='il valore numerico') {
  if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max) return bad(label);
  return v;
}
export function date(v) {
  if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||addDays(v,0)!==v) bad('la data');
  return v;
}
export function uuid(v) {
  if(typeof v!=='string'||!/^\p{ASCII}{36}$/u.test(v)||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)) bad('il riferimento');
  return v;
}
export function email(v,optional=true) {
  const s=str(v,optional?0:3,254,"l’indirizzo email");
  if(s&&!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(s)) bad("l’indirizzo email");
  return s;
}
export function phone(v) {
  let s=str(v,8,28,'il numero di telefono');
  if(!/^[+0-9 ()-]+$/.test(s)) bad('il numero di telefono');
  s=s.replace(/[ ()-]/g,'');
  if(s.startsWith('00')) s='+'+s.slice(2);
  if(!s.startsWith('+')) s='+39'+s;
  if(!/^\+[1-9][0-9]{7,14}$/.test(s)) bad('il numero di telefono');
  return s;
}
export function service(v) { return one(v,['cambio','nuove','foratura','equil','conv','deposito'],'il servizio'); }
export function invoiceDraft(b) {
  if(!Array.isArray(b.items)||b.items.length<1||b.items.length>12) bad('le righe della fattura');
  const items=b.items.map(item=>{
    if(!item||typeof item!=='object') bad('la riga della fattura');
    return {
      description:str(item.description,2,160,'la descrizione della riga'),
      quantity:number(item.quantity,1,999,'la quantità'),
      unitCents:number(item.unitCents,1,10000000,'il prezzo unitario'),
      rate:one(item.rate,invoiceRates,'l’aliquota IVA')
    };
  });
  const totals=invoiceTotals(items);
  if(totals.gross>10000000) bad('il totale della fattura (massimo 100.000 €)');
  const customer=str(b.customer,2,120,'il nome o la ragione sociale');
  const vat=str(b.vat,0,13,'la partita IVA').toUpperCase().replace(/^IT/,'');
  const taxCode=str(b.taxCode,0,16,'il codice fiscale').toUpperCase();
  const zip=str(b.zip,0,5,'il CAP');
  const province=str(b.province,0,2,'la provincia').toUpperCase();
  const recipientCode=str(b.recipientCode,0,7,'il codice destinatario').toUpperCase();
  if(vat&&!/^\d{11}$/.test(vat)) bad('la partita IVA');
  if(taxCode&&!/^(?:[A-Z0-9]{16}|\d{11})$/.test(taxCode)) bad('il codice fiscale');
  if(zip&&!/^\d{5}$/.test(zip)) bad('il CAP');
  if(province&&!/^[A-Z]{2}$/.test(province)) bad('la provincia');
  if(recipientCode&&!/^[A-Z0-9]{7}$/.test(recipientCode)) bad('il codice destinatario');
  return {
    customer, vat, taxCode, zip, province, recipientCode, items, totals,
    day:date(b.day),
    address:str(b.address,0,160,'l’indirizzo'),
    city:str(b.city,0,100,'il comune'),
    pec:email(b.pec), email:email(b.email)
  };
}
function localDateTime(v) {
  if(typeof v!=='string'||!/^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)) bad('data e ora');
  date(v.slice(0,10)); return v;
}
function book(b,desk) {
  const plate=str(b.plate,4,20,'la targa').replace(/[ -]/g,'').toUpperCase();
  if(!/^[A-Z0-9]{4,12}$/.test(plate)) bad('la targa');
  return {requestId:uuid(b.requestId),service:service(b.service),day:date(b.day),minute:number(b.minute,0,1439,'l’orario'),
    name:str(b.name,3,120,'il nome'),phone:phone(b.phone),plate,model:str(b.model,0,100),
    tyreSize:str(b.tyreSize,0,60),notes:str(b.notes,0,1200),
    ...(desk&&{email:email(b.email),leadId:b.leadId?uuid(b.leadId):null})};
}
export function validAction(a,b) {
  if(a==='book'||a==='booking') return book(b,a==='book');
  if(a==='lead') return {name:str(b.name,3,120,'il nome'),phone:phone(b.phone),email:email(b.email),
    subject:str(b.subject,2,180,'la richiesta'),notes:str(b.notes,0,1200),
    source:one(b.source,['telefono','whatsapp','officina'])};
  if(a==='block') return {from:localDateTime(b.from),to:localDateTime(b.to),notes:str(b.notes,2,1200,'il motivo')};
  const id=uuid(b.id);
  if(a==='move') return {id,day:date(b.day),minute:number(b.minute,0,1439)};
  if(a==='contact') {
    const status=one(b.status,['contacted','follow_up','closed']);
    const followUpAt=status==='follow_up' ? localDateTime(b.followUpAt) : null;
    return {id,status,followUpAt,channel:one(b.channel,['telefono','whatsapp','email','officina']),
      outcome:str(b.outcome,2,1200,'l’esito del contatto')};
  }
  if(a==='customer') return {id,name:str(b.name,3,120,'il nome'),phone:phone(b.phone),email:email(b.email)};
  if(a==='vehicle') return {id,model:str(b.model,0,100),tyreSize:str(b.tyreSize,0,60)};
  if(a==='status') {
    const status=one(b.status,['completed','cancelled','no_show']);
    return {id,status,...(status==='completed'&&{totalCents:number(b.totalCents,0,10000000,'l’importo')})};
  }
  if(a==='amount') return {id,totalCents:number(b.totalCents,0,10000000,'l’importo')};
  if(a==='void_payment') return {id};
  if(a==='payment') return {id,amountCents:number(b.amountCents,1,10000000,'l’importo'),method:one(b.method,['contanti','carta','bonifico','altro'])};
  if(a==='invoice') return {id,number:str(b.number,1,80,'il numero fattura'),day:date(b.day),
    amountCents:number(b.amountCents,0,10000000,'il totale fattura'),notes:str(b.notes,0,600)};
  throw new HttpError(404,'Operazione non disponibile.');
}
