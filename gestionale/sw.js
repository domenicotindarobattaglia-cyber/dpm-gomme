self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  let payload={};
  try{payload=event.data?.json()||{};}catch{}
  const target=typeof payload.url==='string'&&/^\/gestionale\/#job\/[a-f0-9-]{36}$/.test(payload.url)
    ?payload.url:'/gestionale/#notifications';
  event.waitUntil(self.registration.showNotification(payload.title||'D.P.M. Gomme',{
    body:payload.body||'Apri il gestionale per vedere le novità.',
    tag:payload.tag||'dpm-update',
    icon:'/assets/app-icon-192.png',
    data:{target}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const target=new URL(event.notification.data?.target||'/gestionale/#notifications',self.location.origin);
    if(target.origin!==self.location.origin||target.pathname!=='/gestionale/')return;
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(c=>new URL(c.url).pathname==='/gestionale/');
    if(existing){await existing.navigate(target.href);await existing.focus();}
    else await self.clients.openWindow(target.href);
  })());
});
