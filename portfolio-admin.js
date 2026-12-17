(() => {
  'use strict';
  const $ = id=>document.getElementById(id);
  const endpoint='/api/portfolio';
  let state=null, editId=null, strengthEditId=null, busy=false, signedIn=false;
  const status=(message,error=false)=>{const node=$('status');node.textContent=message;node.hidden=!message;node.classList.toggle('error',error);};
  const show=(id,visible)=>{$(id).hidden=!visible;};
  const button=(label,kind,fn)=>{const b=document.createElement('button');b.type='button';b.className=kind;b.textContent=label;b.addEventListener('click',fn);return b;};
  const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  const displayDate=s=>{const [y,m,d]=s.split('-');return m+'/'+d+'/'+y;};
  async function request(action,extra={}){
    const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',body:JSON.stringify({action,...extra})});
    const data=await res.json().catch(()=>({error:'Could not reach the portfolio service.'}));
    if(!res.ok){const e=new Error(data.error||'Request failed.');e.code=res.status;throw e;}return data;
  }
  async function load(){
    const res=await fetch(endpoint,{cache:'no-store'});if(!res.ok)throw new Error('Content is unavailable. Check the Cloudflare database setup.');
    state=await res.json();
  }
  function loginView(){signedIn=false;show('login-panel',true);show('dashboard',false);show('logout',false);$('pin').value='';}
  function dashboard(){signedIn=true;show('login-panel',false);show('dashboard',true);show('logout',true);renderVideos();renderPosts();renderStrengths();closeStrengthEditor();switchTab('videos');}
  async function task(control,fn){
    if(busy)return;busy=true;if(control)control.disabled=true;status('');
    try{await fn();}catch(e){
      if(e.code===401&&signedIn){loginView();status('Session expired. Please sign in again.',true);}
      else status(e.message,true);
    }finally{busy=false;if(control)control.disabled=false;}
  }
  $('login-form').addEventListener('submit',e=>{e.preventDefault();task(e.submitter,async()=>{await request('login',{pin:$('pin').value});$('pin').value='';await load();dashboard();});});
  $('logout').addEventListener('click',()=>task($('logout'),async()=>{await request('logout');state=null;loginView();status('Signed out.');}));
  function switchTab(tab){
    show('videos-panel',tab==='videos');show('blog-panel',tab==='blog');show('strengths-panel',tab==='strengths');
    for(const [key,id] of [['videos','tab-videos'],['blog','tab-blog'],['strengths','tab-strengths']]){$(id).classList.toggle('active',key===tab);$(id).setAttribute('aria-pressed',String(key===tab));}
  }
  $('tab-videos').addEventListener('click',()=>switchTab('videos'));
  $('tab-blog').addEventListener('click',()=>{switchTab('blog');});
  $('tab-strengths').addEventListener('click',()=>switchTab('strengths'));
  function input(id,label,type,value,parent){
    const l=document.createElement('label');l.htmlFor=id;l.textContent=label;
    const field=document.createElement('input');field.id=id;field.type=type;field.value=value;field.required=true;parent.append(l,field);return field;
  }
  function extractId(value){
    try{const u=new URL(value);if(u.protocol!=='https:')return null;let id=u.hostname==='youtu.be'?u.pathname.split('/')[1]:['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)?(u.searchParams.get('v')||u.pathname.match(/^\/(?:live|shorts|embed)\/([^/]+)/)?.[1]):null;return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null;}catch{return null;}
  }
  function renderVideos(){
    const container=$('video-fields');container.replaceChildren();
    state.videos.forEach((v,i)=>{
      const row=document.createElement('div');row.className='panel video-row';
      const media=document.createElement('div'),thumb=document.createElement('div');thumb.className='video-thumb';
      const image=document.createElement('img');image.alt='YouTube thumbnail';image.addEventListener('error',()=>{image.hidden=true;});image.addEventListener('load',()=>{image.hidden=false;});thumb.append(image);
      const num=document.createElement('div');num.className='video-num';num.textContent='Video '+(i+1);media.append(thumb,num);
      const fields=document.createElement('div');fields.className='video-fields';const url=input('video-url-'+i,'YouTube link','url',v.url,fields);url.maxLength=1000;
      function thumbnail(){const id=extractId(url.value);image.hidden=true;if(id)image.src='https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';else image.removeAttribute('src');}
      thumbnail();url.addEventListener('change',thumbnail);
      const two=document.createElement('div');two.className='two-col';const a=document.createElement('div'),b=document.createElement('div');
      input('video-title-'+i,'Sermon title','text',v.title,a).maxLength=200;input('video-date-'+i,'Date preached','date',v.date,b);two.append(a,b);fields.append(two);row.append(media,fields);container.append(row);
    });
  }
  $('videos-form').addEventListener('submit',e=>{e.preventDefault();task(e.submitter,async()=>{
    const videos=state.videos.map((v,i)=>({url:$('video-url-'+i).value,title:$('video-title-'+i).value,date:$('video-date-'+i).value}));
    state=await request('saveVideos',{version:state.version,videos});renderVideos();status('Sermons saved. Your homepage has been updated.');
  });});
  function renderPosts(){
    const list=$('post-list');list.replaceChildren();const posts=[...state.posts].sort((a,b)=>b.date.localeCompare(a.date));$('tab-blog').textContent='Blog posts ('+posts.length+')';
    if(!posts.length){const p=document.createElement('p');p.className='empty';p.textContent='No published posts yet.';list.append(p);}
    posts.forEach(post=>{
      const row=document.createElement('article');row.className='post-row';const info=document.createElement('div');const h=document.createElement('h3');h.textContent=post.title;const p=document.createElement('p');p.className='helper';p.textContent=displayDate(post.date)+' · Published';info.append(h,p);
      const actions=document.createElement('div');actions.className='actions';
      actions.append(button('Edit','secondary',()=>openEditor(post)),button('Delete','danger',()=>{
        if(!window.confirm('Permanently delete “'+post.title+'”?'))return;
        task(null,async()=>{state=await request('deletePost',{version:state.version,id:post.id});renderPosts();status('Article deleted.');});
      }));row.append(info,actions);list.append(row);
    });
  }
  function openEditor(post=null){editId=post?.id||null;$('editor-title').textContent=editId?'Edit article':'New post';$('publish-post').textContent=editId?'Save changes':'Publish article';$('post-title').value=post?.title||'';$('post-date').value=post?.date||today();$('post-body').value=post?.body||'';show('article-preview',false);show('posts-list-view',false);show('editor-view',true);$('post-title').focus();}
  function closeEditor(){editId=null;show('editor-view',false);show('article-preview',false);show('posts-list-view',true);}
  $('new-post').addEventListener('click',()=>openEditor());
  $('cancel-post').addEventListener('click',()=>{if(window.confirm('Discard unsaved article changes?'))closeEditor();});
  $('preview-post').addEventListener('click',()=>{const visible=$('article-preview').hidden;show('article-preview',visible);$('preview-title').textContent=$('post-title').value||'Untitled article';$('preview-date').textContent=$('post-date').value?displayDate($('post-date').value):'';$('preview-body').textContent=$('post-body').value||'Your article will appear here.';if(visible)$('article-preview').scrollIntoView({behavior:'smooth',block:'nearest'});});
  $('post-form').addEventListener('submit',e=>{e.preventDefault();task(e.submitter,async()=>{
    const post={id:editId,title:$('post-title').value,date:$('post-date').value,body:$('post-body').value};const wasEditing=Boolean(editId);
    state=await request('savePost',{version:state.version,post});closeEditor();renderPosts();status(wasEditing?'Article updated.':'Article published. Your blog has been updated.');
  });});
  const safePdf = href => typeof href==='string' && (['livstyle.pdf','working_genius.pdf','clifton_strengths.pdf','mbti.pdf','Enneagram.pdf','DISC.pdf'].includes(href)||/^\/api\/portfolio\?pdf=[a-f0-9-]{36}\.pdf$/.test(href));
  function renderStrengths(){
    const list=$('strength-list');list.replaceChildren();
    const strengths=state.strengths||[];
    $('tab-strengths').textContent='Assessments ('+strengths.length+')';
    if(!strengths.length){const p=document.createElement('p');p.className='empty';p.textContent='No assessments yet.';list.append(p);}
    strengths.forEach((item,i)=>{
      const row=document.createElement('article');row.className='post-row';
      const info=document.createElement('div');info.className='strength-row-info';
      const icon=document.createElement('div');icon.className='strength-row-icon';icon.textContent=item.icon;
      const copy=document.createElement('div');copy.className='strength-row-copy';
      const h=document.createElement('h3');h.textContent=item.title;
      const type=document.createElement('p');type.className='helper';type.textContent=item.type;
      const link=document.createElement('a');link.className='helper';link.textContent=item.pdfName||'View PDF';link.target='_blank';link.rel='noopener';
      if(safePdf(item.pdf))link.href=item.pdf;
      copy.append(h,type,link);info.append(icon,copy);
      const actions=document.createElement('div');actions.className='actions';
      const reorder=document.createElement('div');reorder.className='strength-order';
      const move=direction=>task(null,async()=>{state=await request('moveStrength',{version:state.version,id:item.id,direction});renderStrengths();status('Assessment order saved.');});
      const up=button('↑','secondary',()=>move('up')),down=button('↓','secondary',()=>move('down'));
      up.disabled=i===0;down.disabled=i===strengths.length-1;up.setAttribute('aria-label','Move '+item.title+' up');down.setAttribute('aria-label','Move '+item.title+' down');reorder.append(up,down);
      actions.append(reorder,button('Edit / PDF','secondary',()=>openStrengthEditor(item)),button('Delete','danger',()=>{
        if(!window.confirm('Remove “'+item.title+'” from your public website? Uploaded replacement PDFs will be removed too.'))return;
        task(null,async()=>{state=await request('deleteStrength',{version:state.version,id:item.id});renderStrengths();status('Assessment removed.');});
      }));
      row.append(info,actions);list.append(row);
    });
  }
  function closeStrengthEditor(){strengthEditId=null;$('strength-form').reset();$('file-info').textContent='';show('strength-editor-view',false);show('strengths-list-view',true);show('strength-preview',false);}
  function openStrengthEditor(item=null){
    strengthEditId=item?.id||null;
    $('strength-editor-title').textContent=item?'Edit assessment':'Add assessment';
    $('strength-title').value=item?.title||'';
    $('strength-type').value=item?.type||'';
    $('strength-icon').value=item?.icon||'📄';
    $('strength-description').value=item?.description||'';
    $('strength-emphasis').value=item?.emphasis||'';
    $('strength-pdf').value='';$('strength-pdf').required=!item;
    $('file-info').textContent='';
    const current=$('current-pdf');current.replaceChildren();
    if(item){current.append(document.createTextNode('Current report: '));const a=document.createElement('a');a.textContent=item.pdfName||'View PDF';if(safePdf(item.pdf))a.href=item.pdf;a.target='_blank';a.rel='noopener';current.append(a);}
    else current.textContent='Choose the report to publish with this assessment.';
    show('strengths-list-view',false);show('strength-editor-view',true);show('strength-preview',false);$('strength-title').focus();
  }
  $('new-strength').addEventListener('click',()=>openStrengthEditor());
  $('cancel-strength').addEventListener('click',()=>{if(window.confirm('Discard unsaved assessment changes?'))closeStrengthEditor();});
  $('strength-pdf').addEventListener('change',()=>{const file=$('strength-pdf').files[0];$('file-info').textContent=file?file.name+' · '+(file.size/1048576).toFixed(2)+' MB selected':'';});
  function strengthForm(){return {id:strengthEditId,title:$('strength-title').value,type:$('strength-type').value,icon:$('strength-icon').value,description:$('strength-description').value,emphasis:$('strength-emphasis').value};}
  $('preview-strength').addEventListener('click',()=>{
    const data=strengthForm();show('strength-preview',true);
    $('strength-preview-icon').textContent=data.icon||'📄';$('strength-preview-title').textContent=data.title||'Assessment name';$('strength-preview-type').textContent=data.type||'Assessment type';
    const p=$('strength-preview-description');p.replaceChildren();const text=data.description||'Your description will appear here.';
    const i=data.emphasis?text.indexOf(data.emphasis):-1;
    if(i>=0){const strong=document.createElement('strong');strong.textContent=data.emphasis;p.append(document.createTextNode(text.slice(0,i)),strong,document.createTextNode(text.slice(i+data.emphasis.length)));}else p.textContent=text;
    $('strength-preview').scrollIntoView({behavior:'smooth',block:'nearest'});
  });
  $('strength-form').addEventListener('submit',e=>{e.preventDefault();task(e.submitter,async()=>{
    const file=$('strength-pdf').files[0];
    if(file&&(file.size>10*1024*1024||!file.name.toLowerCase().endsWith('.pdf')))throw new Error('Please choose a PDF no larger than 10 MB.');
    const form=new FormData();form.append('data',JSON.stringify({action:'saveStrength',version:state.version,strength:strengthForm()}));
    if(file)form.append('pdf',file);
    const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',body:form});
    const data=await response.json().catch(()=>({error:'Could not reach the portfolio service.'}));
    if(!response.ok){const error=new Error(data.error||'Unable to save assessment.');error.code=response.status;throw error;}
    state=data;closeStrengthEditor();renderStrengths();status('Assessment saved. Your website has been updated.');
  });});
  (async()=>{try{await request('session');await load();dashboard();}catch{loginView();}})();
})();
