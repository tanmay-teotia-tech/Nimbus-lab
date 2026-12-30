const {randomUUID}=require('node:crypto');
const config=require('./config');
class AppError extends Error { constructor(message,status=400){super(message);this.status=status;} }
const fail=(m,s)=>{throw new AppError(m,s);};
const now=()=>new Date().toISOString();
const id=()=>randomUUID();
function createService(db, clock=now) {
  async function hosts(q) {
    const rows=await q.query('SELECT * FROM hosts ORDER BY id');
    const running=await q.query("SELECT host_id,cpu,ram FROM vms WHERE status='Running'");
    return rows.map(h=>{
      const used=running.filter(v=>v.host_id===h.id);
      const cpu=used.reduce((s,v)=>s+v.cpu,0),ram=used.reduce((s,v)=>s+v.ram,0);
      return {id:h.id,powered:!!h.powered,physicalCPU:config.physicalCores,totalCPU:config.physicalCores*config.cpuOvercommit,totalRAM:config.ramGB,usedCPU:cpu,usedRAM:ram,freeCPU:config.physicalCores*config.cpuOvercommit-cpu,freeRAM:config.ramGB-ram,vmCount:used.length};
    });
  }
  async function policy(q){return (await q.query('SELECT value FROM settings WHERE id=$1',['policy']))[0].value;}
  function fits(h,c,r){return h.freeCPU>=c&&h.freeRAM>=r;}
  function choose(list,c,r,p,exclude) {
    const eligible=list.filter(h=>h.id!==exclude&&fits(h,c,r));
    if(p==='best-fit') eligible.sort((a,b)=>((a.freeCPU-c)/a.totalCPU+(a.freeRAM-r)/a.totalRAM)-((b.freeCPU-c)/b.totalCPU+(b.freeRAM-r)/b.totalRAM)||a.id.localeCompare(b.id));
    if(!eligible.length) {
      const maxRam=Math.max(...list.filter(h=>h.id!==exclude).map(h=>h.freeRAM),0);
      const maxCpu=Math.max(...list.filter(h=>h.id!==exclude).map(h=>h.freeCPU),0);
      if(maxRam<r) fail('no host has '+r+' GB free RAM',409);
      if(maxCpu<c) fail('no host has '+c+' free vCPU',409);
      fail('no single host has both '+c+' free vCPU and '+r+' GB free RAM',409);
    }
    return eligible[0];
  }
  async function event(q,vm,kind,data={},at=clock()){
    const seq=Number((await q.query('SELECT value FROM settings WHERE id=$1',['event-seq']))[0].value)+1;
    await q.query('UPDATE settings SET value=$1 WHERE id=$2',[String(seq),'event-seq']);
    await q.query('INSERT INTO events(id,vm_id,tenant_id,kind,at,data,seq) VALUES($1,$2,$3,$4,$5,$6,$7)',[id(),vm?.id||null,vm?.tenant_id||null,kind,at,JSON.stringify(data),seq]);
  }
  async function snapshot(q){
    await q.query('INSERT INTO snapshots(id,at,data) VALUES($1,$2,$3)',[id(),clock(),JSON.stringify(await hosts(q))]);
  }
  async function vmById(q,vmId){const v=(await q.query('SELECT * FROM vms WHERE id=$1',[vmId]))[0];if(!v)fail('VM not found',404);return v;}
  function allowed(user,tenant){if(user.role!=='admin'&&user.tenant_id!==tenant)fail('Access denied',403);}
  function admin(user){if(user.role!=='admin')fail('Admin access required',403);}
  function validate(input) {
    const name=typeof input.name==='string'?input.name.trim():'';
    if(!name||name.length>config.maxName)fail('Name must be 1–'+config.maxName+' characters');
    if(!Number.isInteger(input.cpu)||input.cpu<1||input.cpu>config.physicalCores*config.cpuOvercommit)fail('vCPU must be an integer from 1 to 24');
    if(!Number.isInteger(input.ram)||input.ram<1||input.ram>config.ramGB)fail('RAM must be an integer from 1 to 32 GB');
    if(!config.images.some(i=>i.id===input.image))fail('Select a valid OS image');
    return name;
  }
  async function create(user,input) {
    const name=validate(input);const tenant=input.tenant||user.tenant_id;
    if(!tenant)fail('Select a tenant');allowed(user,tenant);
    return db.transaction(async q=>{
      if(!(await q.query('SELECT id FROM tenants WHERE id=$1',[tenant])).length)fail('Tenant not found',404);
      const h=choose(await hosts(q),input.cpu,input.ram,await policy(q));
      await q.query('UPDATE hosts SET powered=1 WHERE id=$1',[h.id]);
      const v={id:id(),name,tenant_id:tenant,cpu:input.cpu,ram:input.ram,image:input.image,host_id:h.id,status:'Running',created:clock()};
      await q.query('INSERT INTO vms(id,name,tenant_id,cpu,ram,image,host_id,status,created) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',Object.values(v));
      await event(q,v,'created',{host:h.id},v.created);await event(q,v,'started',{cpu:v.cpu,ram:v.ram,host:h.id},v.created);
      await snapshot(q);return v;
    });
  }
  async function migrate(q,v,target) {
    if(v.status!=='Running')fail('Only running VMs can migrate',409);
    if(!target||target===v.host_id)fail('Select a different target host');
    const h=(await hosts(q)).find(x=>x.id===target);
    if(!h)fail('Target host not found',404);
    if(!fits(h,v.cpu,v.ram))fail('target '+target+' lacks '+(h.freeRAM<v.ram?'free RAM':'free vCPU'),409);
    await q.query('UPDATE hosts SET powered=1 WHERE id=$1',[target]);
    await q.query('UPDATE vms SET host_id=$1 WHERE id=$2',[target,v.id]);
    await event(q,v,'migrated',{from:v.host_id,to:target});v.host_id=target;
  }
  async function action(user,vmId,input) {
    return db.transaction(async q=>{
      const v=await vmById(q,vmId);allowed(user,v.tenant_id);
      if(input.action==='stop'){
        if(v.status!=='Running')fail('Only running VMs can stop',409);
        await q.query("UPDATE vms SET status='Stopped' WHERE id=$1",[v.id]);v.status='Stopped';await event(q,v,'stopped');
      } else if(input.action==='start'){
        if(v.status!=='Stopped')fail('Only stopped VMs can start',409);
        const hs=await hosts(q);const old=hs.find(h=>h.id===v.host_id);
        if(!fits(old,v.cpu,v.ram)){
          const h=choose(hs,v.cpu,v.ram,await policy(q),v.host_id);
          await event(q,v,'migrated',{from:v.host_id,to:h.id,reason:'restart placement'});
          v.host_id=h.id;await q.query('UPDATE vms SET host_id=$1 WHERE id=$2',[h.id,v.id]);
        }
        await q.query('UPDATE hosts SET powered=1 WHERE id=$1',[v.host_id]);
        await q.query("UPDATE vms SET status='Running' WHERE id=$1",[v.id]);v.status='Running';
        await event(q,v,'started',{cpu:v.cpu,ram:v.ram,host:v.host_id});
      } else if(input.action==='migrate'){admin(user);await migrate(q,v,input.target);}
      else if(input.action==='terminate'){
        if(v.status==='Terminated')fail('VM is already terminated',409);
        await q.query("UPDATE vms SET status='Terminated' WHERE id=$1",[v.id]);v.status='Terminated';await event(q,v,'terminated');
      } else fail('Unknown action');
      await snapshot(q);return v;
    });
  }
  async function bill(user,tenant) {
    allowed(user,tenant);
    const es=await db.query('SELECT * FROM events WHERE tenant_id=$1 ORDER BY seq',[tenant]);
    // A creation can share a timestamp with its start. Only lifecycle events affect intervals.
    const open=new Map(),periods=[];const end=Date.parse(clock());
    for(const e of es){
      if(e.kind==='started'){const d=JSON.parse(e.data);open.set(e.vm_id,{vm:e.vm_id,start:e.at,cpu:d.cpu,ram:d.ram});}
      if(e.kind==='stopped'||e.kind==='terminated'){
        const p=open.get(e.vm_id);if(p){periods.push({...p,end:e.at});open.delete(e.vm_id);}
      }
    }
    for(const p of open.values())periods.push({...p,end:new Date(end).toISOString(),active:true});
    const lines=periods.map(p=>{
      const hours=Math.max(0,(Date.parse(p.end)-Date.parse(p.start))/3600000);
      return {...p,hours,cost:hours*(p.cpu*config.cpuRate+p.ram*config.ramRate)};
    });
    return {tenant,currency:'INR',total:lines.reduce((s,l)=>s+l.cost,0),periods:lines};
  }
  async function listVms(user){
    if(user.role==='admin')return db.query('SELECT * FROM vms ORDER BY created DESC');
    return db.query('SELECT * FROM vms WHERE tenant_id=$1 ORDER BY created DESC',[user.tenant_id]);
  }
  async function events(user) {
    const rows=user.role==='admin'?await db.query('SELECT * FROM events ORDER BY seq DESC'):await db.query('SELECT * FROM events WHERE tenant_id=$1 ORDER BY seq DESC',[user.tenant_id]);
    return rows.map(e=>({...e,data:JSON.parse(e.data)}));
  }
  async function setPolicy(user,p) {admin(user);if(!['best-fit','first-fit'].includes(p))fail('Unknown policy');return db.transaction(async q=>{await q.query('UPDATE settings SET value=$1 WHERE id=$2',[p,'policy']);return p;});}
  async function consolidate(user) {
    admin(user);
    return db.transaction(async q=>{
      const before=await hosts(q);let moved=0;
      // Drain lightly loaded hosts into more occupied hosts, respecting both resources.
      const order=[...before].sort((a,b)=>a.vmCount-b.vmCount||b.id.localeCompare(a.id));
      const drained=new Set();
      for(const source of order){
        if(drained.has(source.id))continue;
        const all=await q.query("SELECT * FROM vms WHERE host_id=$1 AND status='Running' ORDER BY ram DESC,cpu DESC",[source.id]);
        const current=await hosts(q);
        const targets=current.filter(h=>h.id!==source.id&&!drained.has(h.id)&&h.vmCount>0).sort((a,b)=>b.vmCount-a.vmCount||a.id.localeCompare(b.id));
        const trial=targets.map(h=>({...h}));const plan=[];
        for(const v of all){const dest=trial.find(h=>fits(h,v.cpu,v.ram));if(!dest)break;dest.freeCPU-=v.cpu;dest.freeRAM-=v.ram;plan.push([v,dest.id]);}
        if(plan.length===all.length){for(const [v,target] of plan){await migrate(q,v,target);moved++;}drained.add(source.id);}
      }
      const after=await hosts(q);
      for(const h of after)if(h.vmCount===0){await q.query('UPDATE hosts SET powered=0 WHERE id=$1',[h.id]);}
      const final=await hosts(q);
      const watts=a=>a.reduce((s,h)=>s+(h.powered?config.wattsOn:config.wattsOff),0);
      const result={moved,wattsBefore:watts(before),wattsAfter:watts(final),wattsSaved:watts(before)-watts(final)};
      await event(q,null,'consolidated',result);await snapshot(q);return result;
    });
  }
  async function history(){return (await db.query('SELECT * FROM snapshots ORDER BY at DESC LIMIT 48')).reverse().map(s=>({at:s.at,hosts:JSON.parse(s.data)}));}
  return {hosts:()=>hosts(db),policy:()=>policy(db),create,action,bill,listVms,events,setPolicy,consolidate,history,AppError};
}
module.exports={createService,AppError};
