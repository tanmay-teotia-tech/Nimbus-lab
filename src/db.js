const {Pool} = require('pg');
const {DatabaseSync} = require('node:sqlite');
const config = require('./config');
const bcrypt = require('bcryptjs');
const schema = [
  'CREATE TABLE IF NOT EXISTS hosts (id TEXT PRIMARY KEY, powered INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, password TEXT NOT NULL, role TEXT NOT NULL, tenant_id TEXT)',
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS vms (id TEXT PRIMARY KEY, name TEXT NOT NULL, tenant_id TEXT NOT NULL, cpu INTEGER NOT NULL, ram INTEGER NOT NULL, image TEXT NOT NULL, host_id TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, vm_id TEXT, tenant_id TEXT, kind TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL, seq INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS events_vm ON events(vm_id, at)',
  'CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, at TEXT NOT NULL, data TEXT NOT NULL)'
];
function createDb(url = process.env.DATABASE_URL) {
  const pool = url ? new Pool({connectionString:url, max:5, connectionTimeoutMillis:10000}) : null;
  if (!pool && process.env.NODE_ENV === 'production') throw Error('DATABASE_URL is required in production');
  const sqlite = pool ? null : new DatabaseSync(process.env.SQLITE_PATH || ':memory:');
  let queue = Promise.resolve();
  const wrap = client => ({
    async query(sql, args=[]) {
      if (pool) return (await client.query(sql,args)).rows;
      const values=[];
      const statement = sqlite.prepare(sql.replace(/\$(\d+)/g,(_,n)=>{values.push(args[Number(n)-1]);return '?';}));
      if (/^\s*(SELECT|WITH|PRAGMA)/i.test(sql)) return statement.all(...values);
      statement.run(...values); return [];
    }
  });
  const direct = wrap(pool);
  async function transaction(fn) {
    if (pool) {
      const client = await pool.connect();
      try { await client.query('BEGIN'); await client.query('SELECT pg_advisory_xact_lock(736421)'); const out=await fn(wrap(client)); await client.query('COMMIT'); return out; }
      catch(e){await client.query('ROLLBACK'); throw e;} finally {client.release();}
    }
    const run = queue.then(async()=>{sqlite.exec('BEGIN IMMEDIATE');try {const out=await fn(direct);sqlite.exec('COMMIT');return out;}catch(e){sqlite.exec('ROLLBACK');throw e;}});
    queue=run.catch(()=>{}); return run;
  }
  async function init() {
    await transaction(async db=>{
      for(const sql of schema) await db.query(sql);
      for(let i=1;i<=config.hosts;i++) await db.query('INSERT INTO hosts(id,powered) VALUES($1,1) ON CONFLICT(id) DO NOTHING',['host-0'+i]);
      for(const [id,name] of [['atlas','Atlas Lab'],['orbit','Orbit Projects']])
        await db.query('INSERT INTO tenants(id,name) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[id,name]);
      await db.query('INSERT INTO settings(id,value) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',['policy',config.defaultPolicy]);
      await db.query('INSERT INTO settings(id,value) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',['event-seq','0']);
      const password=process.env.DEMO_PASSWORD || (process.env.NODE_ENV !== 'production' ? 'nimbus-demo' : null);
      if(password) for(const [id,role,tenant] of [['admin','admin',null],['atlas','tenant','atlas'],['orbit','tenant','orbit']]){
        const hash=await bcrypt.hash(password,10);
        await db.query('INSERT INTO users(id,password,role,tenant_id) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING',[id,hash,role,tenant]);
      }
    });
  }
  return {query:direct.query, transaction, init, close:async()=>{if(pool) await pool.end();else sqlite.close();}};
}
module.exports={createDb};
