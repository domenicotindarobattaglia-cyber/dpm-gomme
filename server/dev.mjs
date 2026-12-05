import { createServer } from 'node:http';
import { readFile,mkdir } from 'node:fs/promises';
import { makeHandler } from './http.mjs';
import { productionStore, localStore } from './store.mjs';

const demo=process.env.DPM_DEMO==='1';
const port=Number(process.env.PORT||4173);
const origin='http://127.0.0.1:'+port;
const sessions=new Map();
let store=productionStore;
if(demo) {
  const {openDemo,demoQuery,actor}=await import('./demo-db.mjs');
  await mkdir('.data',{recursive:true});
  const db=await openDemo(process.env.DPM_DEMO_MEMORY==='1' ? undefined : '.data/pg');
  store=localStore(db,demoQuery,actor,sessions);
  const close=()=>db.close().finally(()=>process.exit());
  process.on('SIGINT',close);process.on('SIGTERM',close);
}
const api=makeHandler({store,demo,sessions,origin:demo?origin:(process.env.DPM_ORIGIN||origin)});
const pages=new Map([
  ['/',['index.html','text/html']],['/index.html',['index.html','text/html']],
  ['/gestionale',['gestionale/index.html','text/html']],['/gestionale/',['gestionale/index.html','text/html']],
  ['/gestionale/app.css',['gestionale/app.css','text/css']],['/gestionale/app.mjs',['gestionale/app.mjs','text/javascript']],
  ['/assets/booking.mjs',['assets/booking.mjs','text/javascript']],
  ['/assets/invoice.mjs',['assets/invoice.mjs','text/javascript']],
  ['/assets/dpm-logo.jpg',['assets/dpm-logo.jpg','image/jpeg']],
  ['/assets/theme.js',['assets/theme.js','text/javascript']],
  ['/assets/app-icon-192.png',['assets/app-icon-192.png','image/png']],
  ['/assets/app-icon-512.png',['assets/app-icon-512.png','image/png']],
  ['/gestionale/manifest.webmanifest',['gestionale/manifest.webmanifest','application/manifest+json']],
  ['/gestionale/sw.js',['gestionale/sw.js','text/javascript']],
]);
createServer(async(req,res)=>{
  const path=new URL(req.url,origin).pathname;
  if(path==='/api/dpm') return api(req,res);
  const entry=pages.get(path);
  if(!entry) {res.writeHead(404);return res.end('Non trovato');}
  try {
    const data=await readFile(new URL('../'+entry[0],import.meta.url));
    res.writeHead(200,{'Content-Type':entry[1],'X-Content-Type-Options':'nosniff'});
    res.end(data);
  } catch {res.writeHead(404);res.end('Non trovato');}
}).listen(port,'127.0.0.1',()=>console.log((demo?'Demo locale':'Gestionale locale')+' · '+origin));
