// Regras resolvidas pela dona. Um único efeito e uma defesa por jogadora.
export const powers = {
  ink: '🦑 Lula', shake: '🌀 Terremoto', flip: '🙃 Mundo invertido',
  chip: '🐿️ Esquilo', ghost: '👻 Fantasma', kiss: '💋 Beijo',
  shield: '🛡️ Escudo', mirror: '🪞 Espelho'
};
const descriptions = {
  ink: 'Cobre parte da letra com tinta.',
  shake: 'Faz a linha atual tremer.',
  flip: 'Vira a linha de cabeça para baixo.',
  chip: 'Separa as letras. Com “Me ouvir” ligado, a adversária ouve a própria voz mais aguda.',
  ghost: 'Oculta palavras alternadas da linha atual.',
  kiss: 'Espalha beijos por cima da letra.',
  shield: 'Bloqueia o ataque sem atingir ninguém.',
  mirror: 'Devolve o ataque para quem lançou.'
};
const defense = key => key === 'shield' || key === 'mirror';
export const poses = { star: '⭐ Estrela', diva: '💃 Diva', arms: '🙌 Braços' };
export const venues = { classic: '🎤 Estúdio', bar: '🍹 Bar de esquina', arena: '🏟️ Estádio', bath: '🛁 Banheiro', wedding: '💐 Casamento' };
export const stock = [
  ['outfit','disco','🪩 Disco',15], ['outfit','gala','👗 Gala',25],
  ['wings','angel','🪽 Anjo',20], ['wings','fairy','🦋 Fada',25],
  ['hat','egg','🍳 Ovo frito',10], ['hat','alien','👽 Antenas',15],
  ...Object.entries(venues).slice(1).map(([id,label],i) => ['venue',id,label,[15,40,10,30][i]])
];
export const charges = (p, score) => 2 + Math.floor((score || 0)/800) - p.used;
export const newPlayer = () => ({ used:0, ready:0, guard:'', until:0, safe:0, hits:0 });
export function resolve(players, a, b, key, now, score) {
  const p = players[a];
  if (!p || typeof key!=='string' || !Object.hasOwn(powers,key) || p.ready > now || charges(p,score)<1) return;
  const defend = defense(key);
  if (defend) {
    b = a;
    p.guard = key;
    p.until = now+8000;
  } else if (!Number.isInteger(b) || !players[b] || a===b || players[b].safe>now) return;
  p.used++;
  p.ready = now+5000;
  const target = players[b];
  const block = !defend && target.until>now ? target.guard : '';
  if (block) { target.guard=''; target.until=0; }
  const victim = defend || block==='shield' ? -1 : block==='mirror' ? a : b;
  if (victim>=0) players[victim].safe=now+4500;
  return {a,b,key,victim,block,used:p.used,ready:p.ready,until:p.until};
}

export function loadWallet() {
  try {
    const w = JSON.parse(localStorage.getItem('ic-show'));
    if (Number.isSafeInteger(w?.coins) && w.coins>=0 && Array.isArray(w.items)) return w;
  } catch {}
  return { coins:0, items:[] };
}
export function purchase(wallet,id) {
  const item = stock.find(x=>x[1]===id);
  if (!item || wallet.coins<item[3] || wallet.items.includes(id)) return false;
  wallet.coins-=item[3];
  wallet.items.push(id);
  return true;
}
export const reward = score => score>0 ? 5+Math.floor(score/1000) : 0;

const $ = id => document.getElementById(id);
export function showController(net,state,mic,toast) {
  const card = document.querySelector('.lyrics-card');
  let timer, crowdTimer;
  const guide=$('power-guide'), tip=$('power-tip');
  for (const [key,label] of Object.entries(powers)) {
    const row=document.createElement('div');
    const [icon,...name]=label.split(' ');
    row.innerHTML=`<span aria-hidden="true">${icon}</span><div><strong>${name.join(' ')}</strong><p>${descriptions[key]}</p></div>`;
    row.id='guide-'+key;
    $(defense(key)?'defense-list':'attack-list').append(row);
  }
  for (const button of document.querySelectorAll('[data-guide]')) {
    button.onclick=()=>{
      tip.hidden=true;
      guide.showModal();
      guide.scrollTop=0;
    };
  }
  guide.querySelector('button').onclick=()=>guide.close();
  guide.onclick=e=>{
    const r=guide.getBoundingClientRect();
    if (e.target===guide && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)) guide.close();
  };
  function clearEffect() {
    clearTimeout(timer);
    delete card.dataset.fx;
    mic.squirrel(false);
  }
  function crowd(text,kind='') {
    $('crowd').dataset.kind=kind;
    if ($('audience-sound').checked && kind) mic.cheer(kind);
    clearTimeout(crowdTimer);
    $('crowd').textContent=text;
    crowdTimer=setTimeout(()=>{ $('crowd').textContent=''; },2200);
  }
  function game(msg) {
    const g=state.game;
    if (g && !g.finished && g.round===msg.round) return g;
  }
  net.on('players',()=>{
    const g=state.game;
    if (!g?.duel || g.finished) return;
    for (const option of [...$('rival').options]) {
      if (!net.players.some(p=>p.id===g.players[option.value].id)) option.remove();
    }
    if (!$('rival').options.length) $('powers').hidden=true;
  });
  net.on('cast', msg=>{
    const g=game(msg);
    if (!net.isHost || !g?.duel || !g.started) return;
    const a=g.players.findIndex(p=>p.id===msg.from);
    if (a<0 || !Number.isInteger(msg.b) || !net.players.some(p=>p.id===g.players[msg.b]?.id)) return;
    const result=resolve(g.party,a,msg.b,msg.key,net.hostNow(),state.live[msg.from]);
    if (result) net.broadcast({type:'spell',round:g.round,...result});
    else if (a>=0) net.broadcast({type:'busy',round:g.round,a});
  });
  net.on('busy',msg=>{
    if (game(msg)?.myIndex===msg.a) toast('Espere um instante. Nenhuma carga foi gasta.');
  });
  net.on('spell',msg=>{
    const g=game(msg);
    if (!g?.duel) return;
    const {a,b,key,victim,block,used,ready,until}=msg;
    const p=g.party[a];
    Object.assign(p,{used,ready,until});
    if (a===b) p.guard=key;
    if (block) g.party[b].until=0;
    const name=i=>g.players[i].name;
    const action=block ? powers[block]+' de '+name(b)+(victim===a?' devolveu!':' bloqueou!') : a===b?'': ' → '+name(b);
    toast(name(a)+' • '+powers[key]+' '+action,2600);
    if (victim>=0 && victim===g.myIndex) {
      clearEffect();
      card.dataset.fx=key;
      if (key==='chip') mic.squirrel(true);
      timer=setTimeout(clearEffect,3500);
    }
  });
  net.on('pose',msg=>{
    const g=game(msg);
    if (!net.isHost || !g?.started || typeof msg.pose!=='string' || !Object.hasOwn(poses,msg.pose) || !Number.isInteger(msg.gap)) return;
    const i=g.players.findIndex(x=>x.id===msg.from);
    const p=g.party[i], gap=g.gaps.get(msg.gap);
    if (!p || !gap || p.lastGap>=msg.gap) return;
    const t=(net.hostNow()-g.at)/1000;
    if (t<gap.start-2 || t>gap.end+2) return;
    net.broadcast({type:'poseResult',round:g.round,i,pose:msg.pose,gap:msg.gap});
  });
  net.on('poseResult',msg=>{
    const g=game(msg);
    if (!g) return;
    const i=msg.i, p=g.party[i], gap=g.gaps.get(msg.gap);
    if (!p || !gap || p.lastGap>=msg.gap) return;
    p.lastGap=msg.gap;
    p.pose=msg.pose;
    const hit=msg.pose===gap.goal;
    if (hit) p.hits++;
    crowd(g.players[i].name+' • '+poses[msg.pose]+(hit?' +1 🏅':' • Quase!'));
    if (i===g.myIndex) $('poses').querySelectorAll('button').forEach(b=>b.disabled=true);
  });
  function start(g,msg) {
    g.duel=!!msg.duel && g.players.length>1;
    g.party=g.players.map(newPlayer);
    g.gaps=new Map();
    g.lines.forEach((l,i)=>{
      const start=i ? g.lines[i-1].end : 0;
      if (l.t-start>=5) g.gaps.set(i,{start,end:l.t,goal:Object.keys(poses)[(i+g.round)%3]});
    });
    $('screen-game').dataset.venue=msg.venue || 'classic';
    $('crowd').textContent='';
    delete $('crowd').dataset.kind;
    $('poses').hidden=true;
    $('powers').hidden=!g.duel || g.myIndex<0;
    $('rival').replaceChildren();
    g.players.forEach((p,i)=>{ if (i!==g.myIndex) $('rival').add(new Option(p.name,i)); });
    tip.hidden=true;
    $('spells').replaceChildren();
    for (const [key,label] of Object.entries(powers)) {
      const btn=document.createElement('button');
      btn.textContent=label.split(' ')[0];
      btn.type='button';
      btn.setAttribute('aria-describedby','guide-'+key);
      const hint=()=>{
        if (guide.open) return;
        tip.innerHTML=`<strong>${label} · ${defense(key)?'até 8 s':'3,5 s'}</strong> ${descriptions[key]}`;
        tip.hidden=false;
      };
      btn.onpointerenter=e=>{ if (e.pointerType==='mouse') hint(); };
      btn.onfocus=()=>{ if (btn.matches(':focus-visible')) hint(); };
      btn.onpointerleave=btn.onblur=()=>{ tip.hidden=true; };
      btn.onkeydown=e=>{ if (e.key==='Escape') tip.hidden=true; };
      btn.setAttribute('aria-label',label);
      btn.disabled=true;
      btn.onclick=()=>{
        tip.hidden=true;
        net.broadcast({type:'cast',round:g.round,key,b:Number($('rival').value)});
      };
      $('spells').append(btn);
    }
    $('encore').hidden=true;
  }
  function tick(g,k,active) {
    const me=g.party[g.myIndex];
    if (!me) return;
    const gap=active<0 ? g.gaps.get(k+1) : null;
    if (g.gap!==gap) {
      g.gap=gap;
      $('poses').hidden=!gap;
      if (gap) {
        $('poses').textContent='Imite '+poses[gap.goal]+' ';
        for (const [pose,label] of Object.entries(poses)) {
          const b=document.createElement('button');
          b.textContent=label;
          b.disabled=me.lastGap===k+1;
          b.onclick=()=>net.broadcast({type:'pose',round:g.round,pose,gap:k+1});
          $('poses').append(b);
        }
      }
    }
    if (!g.duel || performance.now()<g.nextHud) return;
    g.nextHud=performance.now()+200;
    const now=net.hostNow(), n=charges(me,state.live[net.myId]);
    const seconds=Math.ceil((me.ready-now)/1000);
    const guard=me.until>now ? powers[me.guard].split(' ')[0]+Math.ceil((me.until-now)/1000)+'s' : '';
    const label='⚡'+n+(seconds>0?' · '+seconds+'s':'')+guard;
    if ($('energy').textContent!==label) $('energy').textContent=label;
    for (const b of $('spells').children) {
      const disabled=seconds>0 || n<1;
      if (b.disabled!==disabled) b.disabled=disabled;
    }
  }
  function stop() {
    guide.close();
    tip.hidden=true;
    clearEffect();
    clearTimeout(crowdTimer);
  }
  return { start,tick,stop,crowd };
}
