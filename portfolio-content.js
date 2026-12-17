/* Public content: uses the existing page HTML as a fallback when the API is unavailable. */
(() => {
  'use strict';
  const endpoint = '/api/portfolio';
  const formatDate = value => {
    const parts = String(value).split('-');
    return parts.length === 3 ? parts[1] + '/' + parts[2] + '/' + parts[0] : value;
  };
  const videoId = value => {
    try {
      const url = new URL(value);
      const id = url.searchParams.get('v');
      return url.origin === 'https://www.youtube.com' && /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
    } catch { return null; }
  };
  const expandable = (article, content, full) => {
    // Never use innerHTML for stored article text.
    const words = full.trim().split(/\s+/);
    if (words.length <= 50) { content.textContent = full; return; }
    const short = words.slice(0, 50).join(' ') + '…';
    content.textContent = short;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'read-more-btn';
    button.textContent = 'Read More';
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const expanded = button.getAttribute('aria-expanded') === 'true';
      content.textContent = expanded ? short : full;
      button.textContent = expanded ? 'Read More' : 'Read Less';
      button.setAttribute('aria-expanded', String(!expanded));
    });
    article.append(button);
  };
  const blog = document.querySelector('.blog-posts');
  // Preserve the original article and implement Read More even if D1 is not available.
  if (blog) {
    blog.querySelectorAll('.blog-post').forEach(article => {
      const content = article.querySelector('p');
      if (!content) return;
      const clone = content.cloneNode(true);
      clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
      expandable(article, content, clone.textContent);
    });
  }
  fetch(endpoint, { cache: 'no-store' }).then(response => {
    if (!response.ok) throw new Error('Content unavailable');
    return response.json();
  }).then(data => {
    const cards = document.querySelectorAll('.sermon-card');
    if (cards.length === 3 && Array.isArray(data.videos) && data.videos.length === 3) {
      data.videos.forEach((video, i) => {
        const id = videoId(video.url);
        if (!id) return;
        const card = cards[i];
        card.href = video.url;
        const image = card.querySelector('img');
        image.alt = video.title;
        image.onerror = () => {
          image.onerror = null;
          image.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
        };
        image.src = 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg';
        card.querySelector('.sermon-label').textContent = formatDate(video.date);
        card.querySelector('.sermon-title').textContent = video.title;
      });
    }
    const strengths=document.querySelector('.strengths-grid');
    if(strengths && Array.isArray(data.strengths)){
      const fragment=document.createDocumentFragment();
      const legacy=new Set(['livstyle.pdf','working_genius.pdf','clifton_strengths.pdf','mbti.pdf','Enneagram.pdf','DISC.pdf']);
      const make=(className,value,element='div')=>{const node=document.createElement(element);node.className=className;node.textContent=value||'';return node;};
      data.strengths.forEach(item=>{
        // Only original static files or our published R2 delivery endpoint may be linked.
        if(!legacy.has(item.pdf)&&!/^\/api\/portfolio\?pdf=[a-f0-9-]{36}\.pdf$/.test(item.pdf))return;
        const card=document.createElement('a');card.className='strength-card';card.href=item.pdf;card.target='_blank';card.rel='noopener';
        const description=make('strength-detail','','p');
        const text=String(item.description||''),emphasis=String(item.emphasis||'');
        const i=emphasis?text.indexOf(emphasis):-1;
        if(i>=0){
          const strong=document.createElement('strong');strong.textContent=emphasis;
          description.append(document.createTextNode(text.slice(0,i)),strong,document.createTextNode(text.slice(i+emphasis.length)));
        }else description.textContent=text;
        card.append(make('strength-icon',item.icon),make('strength-name',item.title),make('strength-type',item.type),description,make('pdf-badge','📄 View Full Report','span'));
        fragment.append(card);
      });
      if(!fragment.childNodes.length){const empty=document.createElement('p');empty.textContent='No assessments are currently published.';fragment.append(empty);}
      strengths.replaceChildren(fragment);
    }
    if (blog && Array.isArray(data.posts)) {
      const fragment = document.createDocumentFragment();
      [...data.posts].sort((a,b) => b.date.localeCompare(a.date)).forEach(post => {
        const article = document.createElement('article');
        article.className = 'blog-post';
        const title = document.createElement('h2');
        title.textContent = post.title;
        const date = document.createElement('div');
        date.className = 'blog-post-date';
        date.textContent = formatDate(post.date);
        const body = document.createElement('p');
        article.append(title, date, body);
        expandable(article, body, post.body);
        fragment.append(article);
      });
      if (!data.posts.length) {
        const empty = document.createElement('p');
        empty.textContent = 'No articles have been published yet.';
        fragment.append(empty);
      }
      blog.replaceChildren(fragment);
    }
  }).catch(() => { /* Original site remains readable if the backend is temporarily unavailable. */ });
})();
