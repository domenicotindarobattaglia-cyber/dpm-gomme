import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { sendNotification } from 'web-push';
import { HttpError } from './store.mjs';

const env=process.env;
const pushDomains=['fcm.googleapis.com','push.services.mozilla.com','push.apple.com','notify.windows.com','wns.windows.com'];
const pushTable='dpm_push_subscriptions';
const settingsTable='dpm_notification_settings';
const bookingTime=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

export function pushKey() {
  return env.DPM_VAPID_PUBLIC_KEY&&env.DPM_VAPID_PRIVATE_KEY ? env.DPM_VAPID_PUBLIC_KEY : null;
}
function telegramKey() {
  const key=Buffer.from(env.DPM_NOTIFICATION_KEY||'','base64url');
  return key.length===32?key:null;
}
export function normalizedEndpoint(raw) {
  try {
    if(typeof raw!=='string'||raw.length>1400)throw Error();
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash
      ||!pushDomains.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))throw Error();
    return u.href;
  }catch{throw new HttpError(400,'Questo indirizzo push non è supportato.');}
}
function validKey(raw,bytes) {
  if(typeof raw!=='string'||!/^[-_A-Za-z0-9]+$/.test(raw)||Buffer.from(raw,'base64url').length!==bytes){
    throw new HttpError(400,'Chiavi della sottoscrizione push non valide.');
  }
  return raw;
}
function encryptToken(token,key) {
  const iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([c.update(token,'utf8'),c.final()]);
  return [iv,c.getAuthTag(),encrypted].map(b=>b.toString('base64url')).join('.');
}
function decryptToken(stored,key) {
  const [iv,tag,data]=stored.split('.').map(v=>Buffer.from(v,'base64url'));
  const d=createDecipheriv('aes-256-gcm',key,iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data),d.final()]).toString('utf8');
}
async function telegram(token,method,data) {
  try {
    const res=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(2800),redirect:'error'
    });
    const body=await res.json();
    if(!res.ok||!body.ok)throw Error();
    return body.result;
  }catch{throw new HttpError(502,'Telegram non ha accettato la richiesta. Controlla il bot e la chat.');}
}
async function ownSettings(s,uid,columns) {
  const rows=await s.select(settingsTable,null,[['user_id','eq',uid]],{limit:1,columns});
  return rows[0]||{};
}
export async function notificationFeed(s,user,token) {
  const [events,prefs,devices]=await Promise.all([
    s.select('dpm_notifications',token,[],{limit:25,order:'created_at.desc',columns:'appointment_id,service_name,starts_at,created_at'}),
    ownSettings(s,user.id,'last_read_at,telegram_bot_name'),
    s.select(pushTable,null,[['user_id','eq',user.id]],{limit:10,columns:'id'})
  ]);
  const lastRead=prefs.last_read_at?Date.parse(prefs.last_read_at):0;
  return {events,unread:events.filter(e=>Date.parse(e.created_at)>lastRead).length,
    lastReadAt:prefs.last_read_at||null,publicPushKey:pushKey(),devices:devices.length,
    telegramAvailable:Boolean(telegramKey()),telegramBot:prefs.telegram_bot_name||null};
}
export async function notificationAction(s,user,name,b) {
  const uid=user.id;
  if(name==='read') {
    await s.save(settingsTable,'user_id',{user_id:uid,last_read_at:new Date().toISOString()});
  }else if(name==='push-on') {
    if(!pushKey()) throw new HttpError(503,'Web Push non è attivo su questo ambiente.');
    const endpoint=normalizedEndpoint(b.endpoint);
    const p256dh=validKey(b.keys?.p256dh,65);
    const auth=validKey(b.keys?.auth,16);
    await s.rpc('dpm_register_push',{p_user:uid,p_endpoint:endpoint,p_p256dh:p256dh,p_auth:auth});
  }else if(name==='push-off') {
    await s.remove(pushTable,[['user_id',uid],['endpoint',normalizedEndpoint(b.endpoint)]]);
  }else if(name==='telegram-on') {
    const key=telegramKey();
    if(!key)throw new HttpError(503,'Il collegamento Telegram non è configurato sul server.');
    const bot=String(b.token||'').trim();
    const chat=String(b.chat||'').trim();
    if(!/^\d{6,16}:[\w-]{25,80}$/.test(bot)||! /^-?\d{5,20}$/.test(chat))throw new HttpError(400,'Inserisci token del bot e ID numerico della chat.');
    const botInfo=await telegram(bot,'getMe',{});
    if(!botInfo?.username)throw new HttpError(400,'Il bot non è valido.');
    await telegram(bot,'getChat',{chat_id:chat});
    await s.save(settingsTable,'user_id',{user_id:uid,telegram_token_enc:encryptToken(bot,key),telegram_chat:chat,telegram_bot_name:botInfo.username});
  }else if(name==='telegram-off') {
    await s.save(settingsTable,'user_id',{user_id:uid,telegram_token_enc:null,telegram_chat:null,telegram_bot_name:null});
  }else if(name==='telegram-test') {
    const key=telegramKey();
    const p=await ownSettings(s,uid,'telegram_token_enc,telegram_chat');
    if(!key||!p.telegram_token_enc)throw new HttpError(400,'Collega prima un bot Telegram.');
    await telegram(decryptToken(p.telegram_token_enc,key),'sendMessage',{
      chat_id:p.telegram_chat,text:'D.P.M. Gomme · Notifica di prova. Il collegamento è attivo.'
    });
  }else throw new HttpError(400,'Azione notifiche non disponibile.');
  return {ok:true};
}
export async function dispatchAppointment(s,id,simulation=false) {
  if(!id||(!pushKey()&&!telegramKey()))return;
  const event=await s.rpc('dpm_claim_notification',{p_id:id});
  if(!event)return;
  const title=simulation?'Nuova prenotazione di prova':'Nuova prenotazione';
  const text=event.service_name+' · '+bookingTime.format(new Date(event.starts_at));
  const tag='dpm-'+event.appointment_id;
  const tasks=[];
  if(pushKey()){
    const subscriptions=await s.select(pushTable,null,[],{limit:100});
    for(const device of subscriptions){
      tasks.push((async()=>{
        try {
          await sendNotification(
            {endpoint:normalizedEndpoint(device.endpoint),keys:{p256dh:device.p256dh,auth:device.auth_key}},
            JSON.stringify({title,body:text,tag,url:'/gestionale/#job/'+event.appointment_id}),
            {timeout:3000,TTL:120,urgency:'normal',vapidDetails:{
              subject:env.DPM_VAPID_SUBJECT||'https://'+(env.VERCEL_URL||'example.test'),
              publicKey:env.DPM_VAPID_PUBLIC_KEY,privateKey:env.DPM_VAPID_PRIVATE_KEY
            }}
          );
        }catch(e){
          if([404,410].includes(e.statusCode))await s.remove(pushTable,[['id',device.id]]);
          else throw e;
        }
      })());
    }
  }
  const key=telegramKey();
  if(key){
    const prefs=await s.select(settingsTable,null,[['telegram_token_enc','not.is','null']],{limit:25,columns:'telegram_token_enc,telegram_chat'});
    for(const p of prefs) tasks.push((async()=>telegram(decryptToken(p.telegram_token_enc,key),'sendMessage',{
      chat_id:p.telegram_chat,text:title+' · D.P.M. Gomme\n'+text
    }))());
  }
  const results=await Promise.allSettled(tasks);
  const errors=results.filter(r=>r.status==='rejected').length;
  if(errors)console.warn('Consegne notifiche non riuscite',errors);
}
