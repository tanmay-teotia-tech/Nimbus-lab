const root=document.querySelector('#app'),overlay=document.querySelector('#overlay');
const paths={
 cloud:'<path d="M7 18h11a4 4 0 0 0 .4-8A6 6 0 0 0 7 8a5 5 0 0 0 0 10Z"/>',
 grid:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
 server:'<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.1M7 17.5h.1M11 6.5h6M11 17.5h6"/>',
 cpu:'<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 3v3m6-3v3m-6 12v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/>',
 ram:'<rect x="2" y="6" width="20" height="11" rx="2"/><path d="M6 10v3m4-3v3m4-3v3m4-3v3M6 17v3m4-3v3m4-3v3m4-3v3"/>',
 bill:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6m-6 4h3"/>',
 activity:'<path d="M2 12h5l3-8 4 16 3-8h5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 out:'<path d="M10 4H5v16h5m5-13 5 5-5 5m-6-5h11"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5zm-9 10 9 5 9-5m-18 4 9 5 9-5"/>',
 sliders:'<path d="M4 7h10m4 0h2M4 17h2m4 0h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
};
const icon=n=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+(paths[n]||paths.grid)+'</svg>';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'₹'+Number(v||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const time=v=>new Date(v).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
let state={user:null,page:'Overview',hosts:[],vms:[],events:[],catalog:{images:[],tenants:[]},policy:'best-fit',history:[],tenant:''};
async function api(url,method='GET',body){
 const r=await fetch(url,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data;
}
let toastTimer;
function toast(s){const el=document.querySelector('#toast');el.textContent=s;el.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.style.display='none',3800);}
const brand=()=>'<div class="brand"><div class="mark">'+icon('cloud')+'</div><div><strong>NimbusLab</strong><small>Cloud console</small></div></div>';
function login(){
 overlay.innerHTML='';root.innerHTML='<div class="login"><form id="loginForm" class="card loginbox">'+brand()+'<h2>Sign in to your console</h2><p class="muted">Access your lab infrastructure and usage.</p><label>Username<input name="username" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><div class="error" id="loginError"></div><button class="btn primary">Sign in</button></form></div>';
 document.querySelector('#loginForm').onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));try{state.user=await api('/api/login','POST',f);state.page='Overview';await refresh();}catch(err){document.querySelector('#loginError').textContent=err.message;}};
}
async function refresh(){
 const [hosts,vms,events,catalog,policy]=await Promise.all(['/api/hosts','/api/vms','/api/events','/api/catalog','/api/policy'].map(x=>api(x)));
 Object.assign(state,{hosts,vms,events,catalog,policy:policy.policy});
 if(!state.tenant||!catalog.tenants.some(t=>t.id===state.tenant))state.tenant=catalog.tenants[0]?.id||'';
 if(state.user.role==='admin')state.history=await api('/api/history');
 if(state.page==='Billing')state.bill=await api('/api/tenants/'+state.tenant+'/bill');
 render();
}
function metric(n,label,value,sub){return '<div class="metric"><div class="metricicon">'+icon(n)+'</div><div class="label">'+label+'</div><div class="value">'+value+'</div><div class="sub">'+sub+'</div></div>';}
function resource(label,used,total,unit,cls){return '<div class="resource"><div class="row"><b>'+label+'</b><span class="muted">'+used+' / '+total+' '+unit+'</span></div><div class="track"><div class="fill '+cls+'" style="width:'+Math.min(100,used/total*100)+'%"></div></div></div>';}
function hostCard(h){return '<div class="card host"><div class="hosthead"><div class="hostidentity"><div class="hosticon">'+icon('server')+'</div><div><h3>'+esc(h.id)+'</h3><div class="muted" style="font-size:11px">'+h.physicalCPU+' physical cores · '+h.totalCPU+' vCPU capacity</div></div></div><span class="tag '+(h.powered?'':'off')+'"><i class="dot"></i>'+(h.powered?'Online':'Powered off')+'</span></div>'+resource('CPU',h.usedCPU,h.totalCPU,'vCPU','')+resource('Memory',h.usedRAM,h.totalRAM,'GB','ram')+'<div class="hostfoot row"><span>'+h.vmCount+' running VMs</span><span>'+h.freeCPU+' vCPU · '+h.freeRAM+' GB free</span></div></div>';}
function eventTable(events){return '<div class="tablewrap">'+(events.length?'<table><thead><tr><th>Event</th><th>VM</th><th>Time</th></tr></thead><tbody>'+events.map(e=>'<tr><td><span class="pill">'+esc(e.kind)+'</span></td><td>'+esc(state.vms.find(v=>v.id===e.vm_id)?.name||'Infrastructure')+'</td><td class="muted">'+esc(time(e.at))+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">No events yet. Create a VM to begin.</div>')+'</div>';}
function heading(k,t,sub,buttons=''){return '<div class="heading"><div><div class="eyebrow">'+k+'</div><h1>'+t+'</h1><p class="muted">'+sub+'</p></div><div class="actions">'+buttons+'</div></div>';}
const createBtn=()=>'<button class="btn primary" data-do="create">'+icon('plus')+' Create VM</button>';
function overview(){
 const hs=state.hosts,admin=state.user.role==='admin',running=state.vms.filter(v=>v.status==='Running').length;
 const total=(k)=>hs.reduce((s,h)=>s+h[k],0);
 let out=heading('Infrastructure','Infrastructure overview','Monitor your simulated cloud resource pool.',createBtn());
 out+='<div class="metrics">'+metric('server','Physical hosts',hs.filter(h=>h.powered).length+' / '+hs.length,'Powered on')+metric('layers','Running VMs',running,admin?'Across all tenants':'Your tenant')+metric('cpu','Allocated CPU',total('usedCPU')+' / '+total('totalCPU'),'vCPU in use')+metric('ram','Allocated memory',total('usedRAM')+' / '+total('totalRAM'),'GB in use')+'</div>';
 out+='<div class="sectionhead"><div><h2>Host resource pool</h2><p class="muted">Live capacity and allocation by physical host</p></div>'+(admin?'<button class="btn small" data-do="consolidate">'+icon('layers')+' Consolidate</button>':'')+'</div><div class="hosts">'+hs.map(hostCard).join('')+'</div>';
 if(admin&&state.history.length){out+='<div class="card panel"><div class="sectionhead"><div><h2>CPU utilisation history</h2><p class="muted">Recent allocation snapshots, oldest to newest</p></div></div>'+hs.map(h=>'<div><b>'+esc(h.id)+'</b><div class="heat">'+state.history.map(s=>{let x=s.hosts.find(y=>y.id===h.id),pct=x?x.usedCPU/x.totalCPU:0;return '<i title="'+esc(time(s.at)+' · '+Math.round(pct*100)+'%')+'" style="background:hsl(245 75% '+(94-53*pct)+'%)"></i>';}).join('')+'</div></div>').join('')+'</div>';}
 out+='<div class="card tablecard"><div class="sectionhead"><h2>Recent activity</h2><button class="btn small" data-page="Activity">View all</button></div>'+eventTable(state.events.slice(0,5))+'</div>';return out;
}
function vmPage(){
 return heading('Compute','Virtual machines','Manage the lifecycle of your lab machines.',createBtn())+'<div class="card tablecard">'+(state.vms.length?'<div class="tablewrap"><table><thead><tr><th>Machine</th><th>Tenant</th><th>Resources</th><th>Host</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+state.vms.map(v=>'<tr><td><b>'+esc(v.name)+'</b><br><span class="muted">'+esc(state.catalog.images.find(i=>i.id===v.image)?.name||v.image)+'</span></td><td>'+esc(v.tenant_id)+'</td><td>'+v.cpu+' vCPU · '+v.ram+' GB</td><td>'+esc(v.host_id)+'</td><td><span class="tag '+v.status.toLowerCase()+'">'+esc(v.status)+'</span></td><td><div class="actions">'+(v.status!=='Terminated'?'<button class="btn small" data-action="'+(v.status==='Running'?'stop':'start')+'" data-id="'+v.id+'">'+(v.status==='Running'?'Stop':'Start')+'</button><button class="btn small" data-action="terminate" data-id="'+v.id+'">Terminate</button>':'')+(v.status==='Running'&&state.user.role==='admin'?'<button class="btn small" data-do="migrate" data-id="'+v.id+'">Migrate</button>':'')+'</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty">No virtual machines yet. Create your first VM.</div>')+'</div>';
}
function billing(){
 const b=state.bill||{total:0,periods:[]};
 return heading('Measured service','Usage & billing','Charges are calculated from running periods in the event log.')+'<div class="card panel"><label>Tenant<select id="billTenant">'+state.catalog.tenants.map(t=>'<option value="'+esc(t.id)+'" '+(t.id===state.tenant?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label><p class="muted" style="margin-top:18px">Simulated total</p><div class="billtotal">'+money(b.total)+'</div><p class="muted">₹'+state.catalog.rates.cpu+' per vCPU-hour · ₹'+state.catalog.rates.ram+' per GB-hour</p></div><div class="card tablecard"><div class="sectionhead"><h2>Running periods</h2></div><div class="tablewrap">'+(b.periods.length?'<table><thead><tr><th>VM</th><th>Start</th><th>End</th><th>Hours</th><th>Cost</th></tr></thead><tbody>'+b.periods.map(p=>'<tr><td>'+esc(state.vms.find(v=>v.id===p.vm)?.name||p.vm)+'</td><td>'+esc(time(p.start))+'</td><td>'+(p.active?'Running':esc(time(p.end)))+'</td><td>'+p.hours.toFixed(4)+'</td><td>'+money(p.cost)+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">No running periods recorded.</div>')+'</div></div>';
}
function settings(){return heading('Administration','Placement policy','Choose how new and restarted VMs are placed.')+'<div class="card panel"><label>Active policy<select id="policy"><option value="best-fit" '+(state.policy==='best-fit'?'selected':'')+'>Best-Fit</option><option value="first-fit" '+(state.policy==='first-fit'?'selected':'')+'>First-Fit</option></select></label><div class="actions" style="margin-top:15px"><button class="btn primary" data-do="save-policy">Save policy</button></div><p class="muted" style="margin-top:15px">Best-Fit minimises remaining CPU and RAM fractions. First-Fit selects the first host with sufficient capacity.</p></div>';}
function render(){
 const pages=[['Overview','grid'],['Virtual machines','server'],['Billing','bill'],['Activity','activity'],...(state.user.role==='admin'?[['Settings','sliders']]:[])];
 root.innerHTML='<div class="layout"><aside class="side">'+brand()+'<div class="navlabel">Workspace</div><nav>'+pages.map(([p,i])=>'<button class="nav '+(state.page===p?'active':'')+'" data-page="'+p+'">'+icon(i)+p+'</button>').join('')+'</nav><div class="sidefoot"><div class="profile"><div class="avatar">'+esc(state.user.id[0].toUpperCase())+'</div><div><b>'+esc(state.user.id)+'</b><small>'+esc(state.user.role)+'</small></div></div><button class="logout" data-do="logout">'+icon('out')+' Sign out</button></div></aside><main class="main"><header class="top"><div class="crumb">Console / <b>'+esc(state.page)+'</b></div><div class="live"><i class="dot"></i> System online</div></header><div class="content">'+(state.page==='Overview'?overview():state.page==='Virtual machines'?vmPage():state.page==='Billing'?billing():state.page==='Activity'?heading('Audit trail','Activity log','Lifecycle and infrastructure events.')+'<div class="card tablecard">'+eventTable(state.events)+'</div>':settings())+'</div></main></div>';
 const bt=document.querySelector('#billTenant');if(bt)bt.onchange=async()=>{state.tenant=bt.value;try{state.bill=await api('/api/tenants/'+state.tenant+'/bill');render();}catch(e){toast(e.message);}};
}
function modal(title,content){overlay.innerHTML='<div class="shade"><form class="modal" id="modalForm"><h2>'+title+'</h2>'+content+'<div class="error" id="modalError"></div><div class="actions"><button class="btn" type="button" data-do="close">Cancel</button><button class="btn primary" type="submit">Confirm</button></div></form></div>';return document.querySelector('#modalForm');}
function createModal(){
 const f=modal('Create virtual machine','<div class="formgrid"><label class="full">VM name<input name="name" maxlength="60" required placeholder="Python lab VM"></label><label class="full">Tenant<select name="tenant">'+state.catalog.tenants.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('')+'</select></label><label>vCPU<input name="cpu" type="number" min="1" max="24" value="2" required></label><label>RAM (GB)<input name="ram" type="number" min="1" max="32" value="4" required></label><label class="full">OS image<select name="image">'+state.catalog.images.map(i=>'<option value="'+i.id+'">'+esc(i.name)+'</option>').join('')+'</select></label></div>');
 f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));d.cpu=Number(d.cpu);d.ram=Number(d.ram);try{await api('/api/vms','POST',d);overlay.innerHTML='';await refresh();toast('VM created');}catch(err){document.querySelector('#modalError').textContent=err.message;}};
}
function migrateModal(id){
 const v=state.vms.find(x=>x.id===id);
 const f=modal('Migrate '+esc(v.name),'<label>Target host<select name="target">'+state.hosts.filter(h=>h.id!==v.host_id).map(h=>'<option value="'+h.id+'">'+h.id+' · '+h.freeCPU+' vCPU / '+h.freeRAM+' GB free</option>').join('')+'</select></label>');
 f.onsubmit=async e=>{e.preventDefault();try{await api('/api/vms/'+id,'PATCH',{action:'migrate',target:new FormData(f).get('target')});overlay.innerHTML='';await refresh();toast('VM migrated');}catch(err){document.querySelector('#modalError').textContent=err.message;}};
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;
 try{
  if(b.dataset.page){state.page=b.dataset.page;if(state.page==='Billing')state.bill=await api('/api/tenants/'+state.tenant+'/bill');render();return;}
  if(b.dataset.action){if(b.dataset.action==='terminate'&&!confirm('Terminate this VM permanently?'))return;await api('/api/vms/'+b.dataset.id,'PATCH',{action:b.dataset.action});await refresh();toast('VM updated');return;}
  switch(b.dataset.do){
   case 'create':createModal();break;
   case 'close':overlay.innerHTML='';break;
   case 'migrate':migrateModal(b.dataset.id);break;
   case 'logout':await api('/api/logout','POST',{});state.user=null;login();break;
   case 'save-policy':await api('/api/policy','PATCH',{policy:document.querySelector('#policy').value});await refresh();toast('Policy saved');break;
   case 'consolidate':{const r=await api('/api/consolidate','POST',{});await refresh();toast('Moved '+r.moved+' VMs · '+r.wattsSaved+' W saved (simulated)');break;}
  }
 }catch(err){toast(err.message);}
});
(async()=>{try{state.user=await api('/api/me');await refresh();}catch{login();}})();
