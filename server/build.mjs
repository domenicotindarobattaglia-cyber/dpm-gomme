import { cp,mkdir,rm } from 'node:fs/promises';

const root=new URL('../',import.meta.url);
const dist=new URL('dist/',root);
await rm(dist,{recursive:true,force:true});
await mkdir(dist,{recursive:true});
for(const p of ['index.html','gestionale','assets']) {
  await cp(new URL(p,root),new URL(p,dist),{recursive:true});
}
console.log('Build statico pronto. API Node in api/dpm.mjs.');
