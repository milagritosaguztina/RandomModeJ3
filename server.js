const express=require('express'),http=require('http'),fs=require('fs'),path=require('path');
const app=express(),srv=http.createServer(app),io=require('socket.io')(srv,{maxHttpBufferSize:2e6});
const rooms=new Map(),ls=re=>fs.readdirSync(__dirname).filter(f=>re.test(f));
// Objetos fijos: "obj-Nombre.jpg" (salas normales y Emi vs Lobo) y "bk-Nombre.jpg" (Billzo vs Kojiro)
const emi=ls(/^obj-.+\.(jpe?g|png|webp)$/i),bil=ls(/^bk-.+\.(jpe?g|png|webp)$/i);
const CFG={'emi vs lobo':{imgs:['/f/r1.jpg','/f/r2.jpg'],files:emi},'billzo vs kojiro':{imgs:['/f/b1.jpg','/f/b2.jpg'],files:bil}};
const OK=new Set([...emi,...bil,'r1.jpg','r2.jpg','b1.jpg','b2.jpg']);
const norm=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase().slice(0,30);
app.get('/',(q,s)=>s.sendFile(path.join(__dirname,'index.html')));
app.get('/f/:name',(q,s)=>OK.has(q.params.name)?s.sendFile(path.join(__dirname,q.params.name)):s.sendStatus(404));
app.get('/obj/:room/:id',(req,res)=>{
  const o=rooms.get(req.params.room)?.objs.find(o=>o.id===req.params.id);
  o?.data?res.type('jpg').send(o.data):res.sendStatus(404);
});
const send=k=>{const r=rooms.get(k);if(!r)return;
  io.to(k).emit('state',{key:k,title:r.title,host:r.host,players:r.players,phase:r.phase,pair:r.pair,draws:r.draws,imgs:r.imgs,
    objs:r.objs.map(o=>({id:o.id,name:o.name,url:o.url}))});};
io.on('connection',s=>{
  let k,me;
  s.on('enter',(d,cb)=>{
    if(typeof cb!=='function')return;
    const key=norm(d?.room),name=String(d?.name||'').trim().slice(0,20);
    if(!key||!name||!d.pid)return cb('Escribe tu nombre y el de la sala.');
    let r=rooms.get(key);
    if(d.create){
      if(r&&r.host!==d.pid)return cb('Ya existe una sala con ese nombre.');
      if(!r){const c=CFG[key]||{imgs:null,files:emi};
        r={title:String(d.room).trim().slice(0,30),host:d.pid,players:[],phase:'lobby',pair:[],draws:[],imgs:c.imgs,
        objs:c.files.map((f,i)=>({id:'f'+i,name:f.replace(/^(obj|bk)-/,'').replace(/\.\w+$/,''),url:'/f/'+encodeURIComponent(f)}))};rooms.set(key,r);}
    }
    if(!r)return cb('Esa sala no existe.');
    k=key;me=String(d.pid);s.join(k);
    const p=r.players.find(p=>p.id===me);
    p?p.name=name:r.players.push({id:me,name});
    clearTimeout(r.timer);cb();send(k);
  });
  const on=(ev,hostOnly,fn)=>s.on(ev,d=>{const r=rooms.get(k);if(!r||(hostOnly&&r.host!==me))return;fn(r,d);send(k);});
  on('start',true,(r,pair)=>{
    if(r.phase==='lobby'&&r.objs.length&&Array.isArray(pair)&&new Set(pair).size===2&&pair.every(i=>r.players.some(p=>p.id===i))){r.pair=pair;r.draws=[];r.last={};r.phase='chest';}
  });
  on('next',true,r=>{if(r.phase==='chest')r.phase=r.imgs?'round':'lobby';});
  on('again',true,r=>{r.phase='lobby';});
  on('draw',false,r=>{
    if(r.phase!=='chest'||!r.pair.includes(me)||Date.now()-((r.last||={})[me]||0)<3000)return;
    let left=r.objs.filter(o=>!r.draws.some(d=>d.o===o.id));
    if(!left.length)left=r.objs.filter(o=>r.objs.length<2||o.id!==r.draws[0]?.o);
    if(!left.length)return;
    r.last[me]=Date.now();r.seq=(r.seq||0)+1;r.draws.unshift({o:left[Math.random()*left.length|0].id,by:me,n:r.seq});r.draws.length=Math.min(r.draws.length,30);
  });
  on('add',true,(r,d)=>{
    if(r.phase!=='lobby'||r.objs.length>=60||!Buffer.isBuffer(d?.data)||d.data.length>3e5)return;
    const id='o'+Date.now()+Math.random().toString(36).slice(2,6);
    r.objs.push({id,name:String(d.name||'Objeto').slice(0,24),data:d.data,url:`/obj/${encodeURIComponent(k)}/${id}`});
  });
  on('del',true,(r,id)=>{if(r.phase==='lobby')r.objs=r.objs.filter(o=>o.id!==id);});
  s.on('disconnect',()=>{const key=k,r=rooms.get(key);if(!r||io.sockets.adapter.rooms.get(key))return;
    r.timer=setTimeout(()=>rooms.delete(key),18e5);});
});
srv.listen(process.env.PORT||3000,()=>console.log('Baúl listo'));
