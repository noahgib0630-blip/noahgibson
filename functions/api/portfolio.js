/* Cloudflare Pages Function, mounted at /api/portfolio.
   Bind PORTFOLIO_DB (D1) and ADMIN_PIN (encrypted secret). Never commit a real PIN. */
const SESSION_SECONDS = 8 * 60 * 60;
const COOKIE = '__Host-ng_portfolio';
const LIMITS = [{window: 900, max: 5}, {window: 86400, max: 15}];
const MAX_REQUEST = 160000;
const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply = (data, status=200, extra={}) => new Response(JSON.stringify(data), {status, headers:{...headers,...extra}});
const now = () => Math.floor(Date.now()/1000);
function err(message, status=400) { const error=new Error(message); error.status=status; throw error; }
function isConfigured(env) { return Boolean(env.PORTFOLIO_DB); }
function sameOrigin(request) { return request.headers.get('Origin') === new URL(request.url).origin; }
const hex = bytes => Array.from(bytes, x=>x.toString(16).padStart(2,'0')).join('');
async function hash(value) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))); }
function readCookie(request) {
  const raw = (request.headers.get('Cookie') || '').split(';').find(c=>c.trim().startsWith(COOKIE+'='));
  const value = raw?.trim().slice(COOKIE.length+1) || '';
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
}
function cookie(value, maxAge) { return COOKIE+'='+value+'; Path=/; Max-Age='+maxAge+'; Secure; HttpOnly; SameSite=Strict'; }
async function session(db, request) {
  const token = readCookie(request);
  if (!token) return null;
  const tokenHash = await hash(token);
  const row = await db.prepare('SELECT token_hash FROM portfolio_sessions WHERE token_hash=? AND expires>?').bind(tokenHash,now()).first();
  return row ? tokenHash : null;
}
async function getContent(db) {
  const row = await db.prepare('SELECT version,content FROM portfolio_content WHERE id=1').first();
  if (!row) err('Database is not initialized. Run the provided schema.',503);
  return {version:row.version,...JSON.parse(row.content)};
}
async function updateContent(db, version, data) {
  if (!Number.isInteger(version) || version<1) err('Invalid content version.');
  const result = await db.prepare('UPDATE portfolio_content SET content=?, version=version+1 WHERE id=1 AND version=?')
    .bind(JSON.stringify({videos:data.videos,posts:data.posts}),version).run();
  if (result.meta.changes !== 1) err('Content changed in another tab. Refresh and try again.',409);
  return {version:version+1,videos:data.videos,posts:data.posts};
}
function field(value, name, max, min=1) {
  if (typeof value!=='string') err(name+' must be text.');
  value=value.trim();
  if (value.length<min || value.length>max) err(name+' must be '+min+'–'+max+' characters.');
  return value;
}
function date(value) {
  if (typeof value!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) err('Enter a valid date.');
  const date=new Date(value+'T00:00:00Z');
  if (!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value) err('Enter a valid date.');
  return value;
}
function videoURL(value) {
  let u;
  try { u=new URL(value); } catch {err('Enter a valid YouTube link.');}
  const host=u.hostname.toLowerCase();
  if(u.protocol!=='https:'||u.username||u.password||u.port) err('Use an HTTPS YouTube link.');
  let id;
  if(host==='youtu.be') id=u.pathname.split('/')[1];
  else if(['www.youtube.com','youtube.com','m.youtube.com'].includes(host))
    id=u.searchParams.get('v') || u.pathname.match(/^\/(?:live|shorts|embed)\/([^/]+)/)?.[1];
  if(!/^[a-zA-Z0-9_-]{11}$/.test(id||'')) err('Enter a valid YouTube video link.');
  return 'https://www.youtube.com/watch?v='+id;
}
function validateVideo(v) {
  if (!v || typeof v!=='object') err('Invalid video.');
  return {url:videoURL(field(v.url,'YouTube link',1000)),title:field(v.title,'Title',200),date:date(v.date)};
}
function validatePost(p) {
  if (!p||typeof p!=='object') err('Invalid article.');
  return {title:field(p.title,'Title',200),date:date(p.date),body:field(p.body,'Article',100000)};
}
async function reserveAttempt(db) {
  const time=now();
  // Global limits protect even against distributed guesses. Atomic updates before comparison.
  // A fixed window may allow a burst at the boundary; the daily limit is a second cap.
  const statements=LIMITS.map(({window,max})=>{
    const bucket=window+':'+Math.floor(time/window);
    const expires=(Math.floor(time/window)+1)*window;
    return db.prepare('INSERT INTO portfolio_login_limits(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts < ? RETURNING attempts')
      .bind(bucket,expires,max);
  });
  const results=await db.batch(statements);
  return results.reduce((wait,r,i)=>r.results?.length===1?wait:Math.max(wait,(Math.floor(time/LIMITS[i].window)+1)*LIMITS[i].window-time),0);
}
export async function onRequest({request,env}) {
  try {
    if (!isConfigured(env)) return reply({error:'Cloudflare D1 binding is missing.'},503);
    const db=env.PORTFOLIO_DB;
    if(request.method==='GET') return reply(await getContent(db));
    if(request.method!=='POST') return reply({error:'Method not allowed.'},405,{'Allow':'GET, POST'});
    if(!sameOrigin(request)) return reply({error:'Origin not allowed.'},403);
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||'')) return reply({error:'JSON required.'},415);
    if(Number(request.headers.get('Content-Length')||0)>MAX_REQUEST) return reply({error:'Request too large.'},413);
    // Bound streaming reads even if Content-Length is absent or untrusted.
    const reader=request.body?.getReader(); if(!reader) return reply({error:'Missing request body.'},400);
    let count=0; const decoder=new TextDecoder(); let text='';
    while(true){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>MAX_REQUEST){await reader.cancel();return reply({error:'Request too large.'},413);}text+=decoder.decode(value,{stream:true});}
    text+=decoder.decode();
    let data; try{data=JSON.parse(text);}catch{return reply({error:'Invalid request.'},400);}
    if(!data||typeof data!=='object')return reply({error:'Invalid request.'},400);
    if(data.action==='login'){
      if(!/^[0-9]{4}$/.test(env.ADMIN_PIN||'')) return reply({error:'Admin PIN is not configured.'},503);
      const retry=await reserveAttempt(db);
      if(retry) return reply({error:'Too many sign-in attempts. Try again in about '+Math.ceil(retry/60)+' minutes.'},429,{'Retry-After':String(retry)});
      const pin=typeof data.pin==='string'?data.pin:'';
      // Hash both values and compare every byte; the PIN never leaves the server.
      const a=await hash(pin),b=await hash(env.ADMIN_PIN);let mismatch=0;
      for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);
      if(mismatch!==0||!/^\d{4}$/.test(pin))return reply({error:'Incorrect PIN.'},401);
      const token=hex(crypto.getRandomValues(new Uint8Array(32)));
      const tokenHash=await hash(token),expires=now()+SESSION_SECONDS;
      await db.batch([
        db.prepare('DELETE FROM portfolio_sessions WHERE expires <= ?').bind(now()),
        db.prepare('DELETE FROM portfolio_login_limits WHERE expires <= ?').bind(now()),
        db.prepare('INSERT INTO portfolio_sessions(token_hash,expires) VALUES(?,?)').bind(tokenHash,expires)
      ]);
      return reply({ok:true},200,{'Set-Cookie':cookie(token,SESSION_SECONDS)});
    }
    const tokenHash=await session(db,request);
    if(!tokenHash)return reply({error:'Please sign in.'},401);
    if(data.action==='session')return reply({ok:true});
    if(data.action==='logout'){
      await db.prepare('DELETE FROM portfolio_sessions WHERE token_hash=?').bind(tokenHash).run();
      return reply({ok:true},200,{'Set-Cookie':cookie('',0)});
    }
    const content=await getContent(db);
    if(data.version!==content.version)err('Content changed in another tab. Refresh and try again.',409);
    if(data.action==='saveVideos'){
      if(!Array.isArray(data.videos)||data.videos.length!==3)err('Exactly three sermons are required.');
      content.videos=data.videos.map(validateVideo);
    }else if(data.action==='savePost'){
      const post=validatePost(data.post);
      if(data.post.id){
        const i=content.posts.findIndex(p=>p.id===data.post.id);
        if(i<0)err('Article not found.',404);
        content.posts[i]={...post,id:content.posts[i].id};
      }else{
        if(content.posts.length>=100)err('This dashboard supports up to 100 articles.');
        content.posts.unshift({...post,id:crypto.randomUUID()});
      }
    }else if(data.action==='deletePost'){
      const i=content.posts.findIndex(p=>p.id===data.id);
      if(i<0)err('Article not found.',404);
      content.posts.splice(i,1);
    }else return reply({error:'Unknown action.'},400);
    // Prevent the single D1 row and response from growing without bound.
    if(new TextEncoder().encode(JSON.stringify(content)).byteLength>750000)err('Content storage limit reached.',413);
    return reply(await updateContent(db,data.version,content));
  }catch(error){
    if(error.status)return reply({error:error.message},error.status);
    console.error('Portfolio API error',error?.message);
    return reply({error:'The portfolio service is unavailable. Try again later.'},500);
  }
}
