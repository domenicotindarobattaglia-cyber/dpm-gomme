import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';

export const actor = '10000000-0000-4000-8000-000000000001';
export const stranger = '10000000-0000-4000-8000-000000000002';
const migrations = new URL('../supabase/migrations/', import.meta.url);

export async function openDemo(path) {
  const db = await PGlite.create(path);
  const files = (await readdir(migrations)).filter(f => f.endsWith('.sql')).sort();
  await db.exec(`
    create schema if not exists dpm_local;
    create table if not exists dpm_local.migrations (name text primary key);
  `);
  if (!(await db.query('select 1 from pg_roles where rolname=$1',['anon'])).rows.length) {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated,service_role;
      insert into auth.users values ('${actor}'),('${stranger}');
    `);
  }
  for(const name of files) {
    if ((await db.query('select 1 from dpm_local.migrations where name=$1',[name])).rows.length) continue;
    const sql = await readFile(new URL(name,migrations),'utf8');
    await db.transaction(async tx => {
      await tx.exec(sql);
      await tx.query('insert into dpm_local.migrations values($1)',[name]);
    });
  }
  await db.query('insert into public.dpm_staff values ($1) on conflict do nothing',[actor]);
  return db;
}

export async function demoQuery(db,actorId,sql,params=[]) {
  return db.transaction(async tx => {
    await tx.exec(actorId ? 'set local role authenticated' : 'set local role service_role');
    if(actorId) await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actorId]);
    return (await tx.query(sql,params)).rows;
  });
}
