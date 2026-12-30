const {test}=require('node:test');
const assert=require('node:assert/strict');
const request=require('supertest');
const {createApp}=require('../src/server');
const {createDb}=require('../src/db');
test('console lifecycle, tenant separation, placement, billing and consolidation',async()=>{
 let tick=Date.parse('2026-01-01T00:00:00Z');
 const db=createDb('');const {app,svc}=await createApp({db,clock:()=>new Date(tick).toISOString()});
 const admin=request.agent(app),atlas=request.agent(app),orbit=request.agent(app);
 try {
  assert.equal((await request(app).get('/health')).body.problem,1);
  for(const [agent,username] of [[admin,'admin'],[atlas,'atlas'],[orbit,'orbit']])
   assert.equal((await agent.post('/api/login').send({username,password:'nimbus-demo'})).status,200);
  const payload={name:'Python lab',tenant:'atlas',cpu:4,ram:8,image:'ubuntu'};
  const a=await atlas.post('/api/vms').send(payload);assert.equal(a.status,201);const vm=a.body;
  assert.equal((await orbit.get('/api/vms')).body.length,0);
  assert.equal((await orbit.get('/api/tenants/atlas/bill')).status,403);
  assert.equal((await orbit.patch('/api/vms/'+vm.id).send({action:'stop'})).status,403);
  assert.equal((await atlas.post('/api/vms').send({...payload,tenant:'orbit'})).status,403);
  assert.equal((await atlas.patch('/api/vms/'+vm.id).send({action:'migrate',target:'host-02'})).status,403);
  tick+=3600000;
  assert.equal((await atlas.patch('/api/vms/'+vm.id).send({action:'stop'})).status,200);
  assert.equal((await svc.hosts())[0].usedCPU,0);
  tick+=3600000;
  let bill=(await atlas.get('/api/tenants/atlas/bill')).body;assert.equal(bill.total,16);
  assert.equal((await atlas.patch('/api/vms/'+vm.id).send({action:'start'})).status,200);
  tick+=1800000;
  assert.equal((await admin.patch('/api/vms/'+vm.id).send({action:'migrate',target:'host-02'})).status,200);
  assert.equal((await atlas.patch('/api/vms/'+vm.id).send({action:'terminate'})).status,200);
  bill=(await atlas.get('/api/tenants/atlas/bill')).body;assert.equal(bill.total,24);assert.equal(bill.periods.length,2);
  assert.equal((await atlas.patch('/api/vms/'+vm.id).send({action:'start'})).status,409);
  assert.equal((await admin.patch('/api/policy').send({policy:'first-fit'})).status,200);
  const big=await admin.post('/api/vms').send({...payload,ram:32,cpu:24});assert.equal(big.status,201);
  const second=await admin.post('/api/vms').send({...payload,ram:32,cpu:24});assert.equal(second.status,201);
  assert.notEqual(big.body.host_id,second.body.host_id);
  assert.equal((await admin.post('/api/vms').send({...payload,ram:33})).status,400);
  const c=await admin.post('/api/consolidate').send({});assert.equal(c.status,200);
  assert.ok((await admin.get('/api/events')).body.some(e=>e.kind==='migrated'));
  assert.ok((await admin.get('/api/history')).body.length);
 } finally {await db.close();}
});
test('capacity rejection and restart relocation',async()=>{
 const db=createDb('');const {svc}=await createApp({db});const admin={role:'admin'};
 try{
  const spec={name:'full',tenant:'atlas',cpu:24,ram:32,image:'debian'};
  const first=await svc.create(admin,spec);
  await svc.action(admin,first.id,{action:'stop'});
  for(let i=0;i<4;i++)await svc.create(admin,spec);
  await assert.rejects(svc.create(admin,spec),/no host has 32 GB free RAM/);
  await assert.rejects(svc.action(admin,first.id,{action:'start'}),/no host has 32 GB free RAM/);
  const all=await svc.listVms(admin);await svc.action(admin,all.find(v=>v.status==='Running').id,{action:'stop'});
  const restart=await svc.action(admin,first.id,{action:'start'});assert.equal(restart.status,'Running');
 }finally{await db.close();}
});
