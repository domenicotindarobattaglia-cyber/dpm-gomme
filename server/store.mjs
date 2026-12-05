const env = process.env;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const escapeLike = v => '%' + String(v).replace(/[\\%_]/g, '\\$&') + '%';

export async function upstream(url, options) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), ...options });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || 'UPSTREAM');
    error.code = data?.code;
    error.upstreamStatus = response.status;
    throw error;
  }
  return data;
}

export function productionStore() {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  const secret = env.SUPABASE_SECRET_KEY;
  if (!url || !key || !secret) throw new HttpError(503, 'Gestionale non ancora collegato al database.');
  const auth = (path, token, body) => upstream(url + '/auth/v1/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey:key, 'Content-Type':'application/json', ...(token && { Authorization:'Bearer '+token }) },
    ...(body !== undefined && { body:JSON.stringify(body) })
  });
  const rest = (path, token, options={}) => upstream(url + '/rest/v1/' + path, {
    ...options,
    headers: { apikey:token ? key : secret, 'Content-Type':'application/json',
      ...(token && { Authorization:'Bearer '+token }), ...options.headers }
  });
  return {
    auth,
    rpc: (fn, args, token) => rest('rpc/'+fn,token,{method:'POST',body:JSON.stringify(args)}),
    select: (table, token, filters=[], opt={}) => {
      const q = new URLSearchParams({select:opt.columns || '*',limit:opt.limit ?? 26,offset:opt.offset ?? 0});
      for (const [col,op,value] of filters) q.append(col, op+'.'+(op==='ilike' ? escapeLike(value) : value));
      if (opt.order) q.set('order',opt.order);
      return rest(table+'?'+q,token);
    },
    save: (table,key,data) => rest(table+'?on_conflict='+key,null,{
      method:'POST',body:JSON.stringify(data),headers:{Prefer:'resolution=merge-duplicates,return=minimal'}
    }),
    remove: (table,filters) => {
      const q = new URLSearchParams(filters.map(([field,value])=>[field,'eq.'+value]));
      return rest(table+'?'+q,null,{method:'DELETE',headers:{Prefer:'return=minimal'}});
    },
    insert: (table,data) => rest(table,null,{method:'POST',body:JSON.stringify(data),headers:{Prefer:'return=minimal'}}),
    update: (table,id,data) => rest(table+'?invoice_id=eq.'+id,null,{method:'PATCH',body:JSON.stringify(data),headers:{Prefer:'return=minimal'}}),
  };
}

export function localStore(db, demoQuery, actor, sessions) {
  const query = (token,sql,params) => demoQuery(db,token ? actor : null,sql,params);
  return {
    rpc: async (fn,args,token) => {
      const vals=Object.values(args);
      const params=Object.entries(args).map(([k],i)=> k+' => $'+(i+1)).join(',');
      const rows=await query(token,'select to_jsonb(x) as value from public.'+fn+'('+params+') x',vals);
      return ['dpm_slots','dpm_sim_slots'].includes(fn) ? rows.map(r=>r.value) : rows[0]?.value;
    },
    select: (table,token,filters=[],opt={}) => {
      const vals=[];
      const operators={eq:'=',lt:'<',lte:'<=',gte:'>=',gt:'>',ilike:'ilike'};
      const clauses=filters.map(([col,op,v])=>{
        if(op==='not.is') return col+' is not null';
        vals.push(op==='ilike'?escapeLike(v):v);
        return col+' '+operators[op]+' $'+vals.length;
      });
      const order=opt.order?.split(',').map(d=>d.replace('.', ' ')).join(',');
      const sql='select '+(opt.columns || '*')+' from public.'+table
        +(clauses.length?' where '+clauses.join(' and '):'')+(order?' order by '+order:'')
        +' limit '+(opt.limit ?? 26)+' offset '+(opt.offset ?? 0);
      return query(token,sql,vals);
    },
    save: (table,key,data) => {
      const fields=Object.keys(data);
      return query(null,'insert into public.'+table+' ('+fields.join(',')+') values ('
        +fields.map((_,i)=>'$'+(i+1)).join(',')+') on conflict ('+key+') do update set '
        +fields.filter(f=>f!==key).map(f=>f+'=excluded.'+f).join(','),Object.values(data));
    },
    remove: (table,filters) => query(null,'delete from public.'+table+' where '
      +filters.map(([field],i)=>field+'=$'+(i+1)).join(' and '),filters.map(([,value])=>value)),
    insert: (table,data) => query(null,'insert into public.'+table+' ('+Object.keys(data).join(',')+') values ('
      +Object.values(data).map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(data)),
    update: (table,id,data) => query(null,'update public.'+table+' set '
      +Object.keys(data).map((k,i)=>k+'=$'+(i+2)).join(',')+' where invoice_id=$1',[id,...Object.values(data)]),
    auth: async (path,token) => {
      if (!(sessions.get(token)>Date.now())) throw new HttpError(401,'Accedi al gestionale.');
      if (path==='user') return {id:actor,email:'titolare@example.test'};
      sessions.delete(token);
    }
  };
}
