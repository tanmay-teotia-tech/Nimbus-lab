const express=require('express');
const session=require('express-session');
const bcrypt=require('bcryptjs');
const crypto=require('node:crypto');
const path=require('node:path');
const {createDb}=require('./db');
const {createService,AppError}=require('./service');
const config=require('./config');

class DatabaseSessions extends session.Store {
  constructor(db){super();this.db=db;}
  get(id,cb){this.db.query('SELECT data,expires FROM sessions WHERE id=$1',[id]).then(rows=>{
    if(!rows[0]||rows[0].expires<new Date().toISOString())return cb(null,null);
    cb(null,JSON.parse(rows[0].data));
  }).catch(cb);}
  set(id,data,cb){const expires=data.cookie?.expires||new Date(Date.now()+86400000).toISOString();
    this.db.transaction(q=>q.query('INSERT INTO sessions(id,data,expires) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires',[id,JSON.stringify(data),new Date(expires).toISOString()])).then(()=>cb?.()).catch(e=>cb?.(e));}
  destroy(id,cb){this.db.transaction(q=>q.query('DELETE FROM sessions WHERE id=$1',[id])).then(()=>cb?.()).catch(e=>cb?.(e));}
}
async function createApp(options={}) {
  const db=options.db||createDb();await db.init();
  const svc=createService(db,options.clock);
  const app=express();app.disable('x-powered-by');
  if(process.env.NODE_ENV==='production'&&!process.env.SESSION_SECRET)throw Error('SESSION_SECRET is required in production');
  if(process.env.NODE_ENV==='production')app.set('trust proxy',1);
  app.use(express.json({limit:'16kb'}));
  app.use(session({store:new DatabaseSessions(db),secret:process.env.SESSION_SECRET||'local-development-only-nimbus',resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:86400000}}));
  app.use('/api',(req,res,next)=>{
    if(['POST','PATCH','PUT','DELETE'].includes(req.method)&&req.get('origin')){
      let origin;try{origin=new URL(req.get('origin'));}catch{return res.status(403).json({error:'Invalid origin'});}
      if(origin.host!==req.get('host'))return res.status(403).json({error:'Invalid origin'});
    }next();
  });
  app.get('/health',(_,res)=>res.json({roll_no:process.env.ROLL_NO||'local-demo',problem:1,commit:(process.env.RENDER_GIT_COMMIT||process.env.VERCEL_GIT_COMMIT_SHA||process.env.COMMIT_SHA||'local').slice(0,7)}));
  app.post('/api/login',async(req,res)=>{
    const user=typeof req.body?.username==='string'?(await db.query('SELECT * FROM users WHERE id=$1',[req.body.username]))[0]:null;
    if(!user||typeof req.body.password!=='string'||!await bcrypt.compare(req.body.password,user.password))throw new AppError('Invalid username or password',401);
    await new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));
    req.session.user={id:user.id,role:user.role,tenant_id:user.tenant_id};
    res.json(req.session.user);
  });
  app.post('/api/logout',(req,res,next)=>req.session.destroy(e=>e?next(e):res.json({ok:true})));
  app.use('/api',(req,res,next)=>req.session.user?next():res.status(401).json({error:'Please sign in'}));
  app.get('/api/me',(req,res)=>res.json(req.session.user));
  app.get('/api/catalog',async(req,res)=>res.json({images:config.images,rates:{cpu:config.cpuRate,ram:config.ramRate},tenants:req.session.user.role==='admin'?await db.query('SELECT * FROM tenants ORDER BY name'):await db.query('SELECT * FROM tenants WHERE id=$1',[req.session.user.tenant_id])}));
  app.get('/api/hosts',async(_,res)=>res.json(await svc.hosts()));
  app.get('/api/vms',async(req,res)=>res.json(await svc.listVms(req.session.user)));
  app.post('/api/vms',async(req,res)=>res.status(201).json(await svc.create(req.session.user,req.body||{})));
  app.patch('/api/vms/:id',async(req,res)=>res.json(await svc.action(req.session.user,req.params.id,req.body||{})));
  app.get('/api/tenants/:id/bill',async(req,res)=>res.json(await svc.bill(req.session.user,req.params.id)));
  app.get('/api/events',async(req,res)=>res.json(await svc.events(req.session.user)));
  app.get('/api/policy',async(_,res)=>res.json({policy:await svc.policy()}));
  app.patch('/api/policy',async(req,res)=>res.json({policy:await svc.setPolicy(req.session.user,req.body?.policy)}));
  app.post('/api/consolidate',async(req,res)=>res.json(await svc.consolidate(req.session.user)));
  app.get('/api/history',async(req,res)=>{
    if(req.session.user.role!=='admin')throw new AppError('Admin access required',403);
    res.json(await svc.history());
  });
  app.use('/api',(_,res)=>res.status(404).json({error:'Endpoint not found'}));
  app.use(express.static(path.join(__dirname,'../public')));
  app.use((err,req,res,next)=>{
    if(err.status&&err.status<500)return res.status(err.status).json({error:err.message});
    console.error(err);res.status(500).json({error:'Unable to complete request'});
  });
  return {app,db,svc};
}
if(require.main===module)createApp().then(({app})=>app.listen(process.env.PORT||3000,()=>console.log('NimbusLab listening'))).catch(e=>{console.error(e);process.exit(1);});
module.exports={createApp};
