// Regras do duelo automático resolvidas pela dona da sala.
// Sem cliques durante a música: combos de linhas boas disparam ataques, e linhas Perfeitas dão defesa.
export const powers = {
  ink: '🦑 Lula', shake: '🌀 Terremoto', flip: '🙃 Mundo invertido',
  chip: '🐿️ Esquilo', ghost: '👻 Fantasma', kiss: '💋 Beijo',
  shield: '🛡️ Escudo', mirror: '🪞 Espelho'
};
export const ATTACKS = ['ink', 'shake', 'flip', 'chip', 'ghost', 'kiss'];
export const COMBO_NEED = 3;
export const ATTACK_MS = 3500;
export const COOLDOWN_MS = 9000;
export const SAFE_MS = 9000;
export const GUARD_COOLDOWN_MS = 15000;

const VALID_GRADES = new Set(['perfect', 'great', 'good', 'ok', 'miss']);
const descriptions = {
  ink: 'Cobre parte da letra com tinta.',
  shake: 'Faz a linha atual tremer.',
  flip: 'Vira a linha de cabeça para baixo.',
  chip: 'Separa as letras. Com “Me ouvir” ligado, a adversária ouve a própria voz mais aguda.',
  ghost: 'Oculta palavras alternadas da linha atual.',
  kiss: 'Espalha beijos por cima da letra.',
  shield: 'Ganha com 1 linha ✨ Perfeito. Bloqueia o próximo ataque.',
  mirror: 'Outro ✨ Perfeito com escudo ativo vira Espelho e devolve o ataque!'
};
const defense = key => key === 'shield' || key === 'mirror';
export const venues = { classic: '🎤 Estúdio', bar: '🍹 Bar de esquina', arena: '🏟️ Estádio', bath: '🛁 Banheiro', wedding: '💐 Casamento' };
export const stock = [
  ['outfit','disco','🪩 Disco',15], ['outfit','gala','👗 Gala',25],
  ['wings','angel','🪽 Anjo',20], ['wings','fairy','🦋 Fada',25],
  ['hat','egg','🍳 Ovo frito',10], ['hat','alien','👽 Antenas',15],
  ...Object.entries(venues).slice(1).map(([id,label],i) => ['venue',id,label,[15,40,10,30][i]])
];

export const newPlayer = () => ({ combo:0, guard:'', guardReady:0, ready:0, safe:0, lastKey:'', lastHit:0 });
const snapshot = p => ({ combo:p.combo, guard:p.guard, guardReady:p.guardReady, ready:p.ready, safe:p.safe });
const ownsLine = (w, i) => w === -1 || w === i;

/** Quanto tempo (ms) até a próxima linha útil da jogadora i (0 = cantando agora, Infinity = sem linhas restantes) */
export function nextLineDelay(i, { who, lines, active = -1, lt = 0 } = {}) {
  if (!lines?.length || !who?.length) return 0;
  if (active >= 0 && lines[active] && ownsLine(who[active], i)) {
    const rem = lines[active].end - lt;
    const nextMine = active + 1 < lines.length && ownsLine(who[active + 1], i) && lines[active + 1].t - lines[active].end < 1.5;
    if (rem >= 0.8 || nextMine) return 0;
  }
  const start = active >= 0 ? active + 1 : 0;
  for (let j = start; j < lines.length; j++) {
    if (ownsLine(who[j], i) && lines[j].end > lt) return Math.max(0, (lines[j].t - lt) * 1000);
  }
  return Infinity;
}

/** Escolhe o alvo automático: quem está solando agora (Revezamento) ou a líder disponível (Juntas/pausa) */
export function pickTarget(players, a, opts = {}) {
  const { now = 0, connected = null, scores = [], who = null, active = -1, mode = 'turns' } = opts;
  const eligible = [];
  for (let i = 0; i < players.length; i++) {
    if (i === a || !players[i]) continue;
    if (connected && !connected[i]) continue;
    if (players[i].safe > now) continue;
    const delay = nextLineDelay(i, opts);
    if (!Number.isFinite(delay)) continue;
    eligible.push({ i, delay, score: scores[i] || 0, lastHit: players[i].lastHit || 0 });
  }
  if (!eligible.length) return -1;
  if (mode === 'turns' && active >= 0 && who && who[active] >= 0 && who[active] !== a) {
    const onStage = eligible.find(x => x.i === who[active] && x.delay === 0);
    if (onStage) return onStage.i;
  }
  eligible.sort((x, y) => (y.score - x.score) || (x.lastHit - y.lastHit) || (x.delay - y.delay) || (x.i - y.i));
  return eligible[0].i;
}

export function pickAttack(lastKey = '', rand = Math.random) {
  const pool = ATTACKS.filter(k => k !== lastKey);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(rand() * pool.length)));
  return pool[idx];
}

/** Tenta disparar um ataque automático quando o combo de `a` está cheio e o intervalo terminou */
export function fireAttack(players, a, opts = {}) {
  const now = opts.now || 0;
  const p = players[a];
  if (!p || p.combo < COMBO_NEED || p.ready > now) return null;
  const b = pickTarget(players, a, opts);
  if (b < 0) return null;
  const key = pickAttack(p.lastKey, opts.rand);
  p.combo = 0;
  p.ready = now + COOLDOWN_MS;
  p.lastKey = key;
  const target = players[b];
  const block = target.guard || '';
  if (block) {
    target.guard = '';
    target.guardReady = now + GUARD_COOLDOWN_MS;
  }
  const victim = block === 'shield' ? -1 : block === 'mirror' ? a : b;
  let armed = false;
  if (victim >= 0) {
    const rawDelay = nextLineDelay(victim, opts);
    const delayMs = Number.isFinite(rawDelay) ? Math.min(rawDelay, 25000) : 0;
    armed = delayMs > 0;
    players[victim].safe = now + delayMs + SAFE_MS;
    players[victim].lastHit = now;
  }
  return { a, b, key, victim, block, armed };
}

/** Processa o resultado de uma linha cantada por `a` (combo, defesa automática e disparo) */
export function resolveLine(players, a, grade, opts = {}) {
  const now = opts.now || 0;
  const p = players[a];
  if (!p || typeof grade !== 'string' || !VALID_GRADES.has(grade)) return null;
  let guardEvent = '';
  if (grade === 'miss') {
    if (p.combo < COMBO_NEED) p.combo = 0;
  } else if (grade === 'good' || grade === 'great' || grade === 'perfect') {
    p.combo = Math.min(COMBO_NEED, p.combo + 1);
    if (grade === 'perfect') {
      if (!p.guard && p.guardReady <= now) {
        p.guard = 'shield';
        guardEvent = 'shield';
      } else if (p.guard === 'shield') {
        p.guard = 'mirror';
        guardEvent = 'mirror';
      }
    }
  }
  const attack = p.combo >= COMBO_NEED ? fireAttack(players, a, opts) : null;
  return {
    a, grade, guardEvent, attack,
    aState: snapshot(p),
    bState: attack ? snapshot(players[attack.b]) : null,
  };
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
export function showController(net,state,mic,colorOf) {
  const card = document.querySelector('.lyrics-card');
  let timer, crowdTimer, noticeTimer, activeFx = '';
  const guide=$('power-guide');
  for (const [key,label] of Object.entries(powers)) {
    const row=document.createElement('div');
    const [icon,...name]=label.split(' ');
    row.innerHTML=`<span aria-hidden="true">${icon}</span><div><strong>${name.join(' ')}</strong><p>${descriptions[key]}</p></div>`;
    row.id='guide-'+key;
    $(defense(key)?'defense-list':'attack-list').append(row);
  }
  for (const button of document.querySelectorAll('[data-guide]')) {
    button.onclick=()=>{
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
    activeFx='';
    delete card.dataset.fx;
    mic.squirrel(false);
  }
  function clearArmed(g) {
    if (g) g.pendingFx=null;
    delete card.dataset.armed;
  }
  function applyEffect(g, key) {
    clearArmed(g);
    clearEffect();
    activeFx=key;
    card.dataset.fx=key;
    if (key==='chip') mic.squirrel(true);
    timer=setTimeout(()=>{
      clearEffect();
      if (state.game===g && !g.finished) renderHud(g);
    }, ATTACK_MS);
    renderHud(g);
  }
  function isSingingNow(g, strict = true) {
    const i = g.active;
    if (!(i >= 0) || !g.lines?.[i]) return false;
    if (!ownsLine(g.who[i], g.myIndex)) return false;
    if (!strict) return true;
    const rem = g.lines[i].end - (g.lt || 0);
    const nextMine = i + 1 < g.lines.length && ownsLine(g.who[i + 1], g.myIndex) && g.lines[i + 1].t - g.lines[i].end < 1.5;
    return rem >= 0.8 || nextMine;
  }
  function notice(text) {
    clearTimeout(noticeTimer);
    $('power-notice').textContent=text;
    noticeTimer=setTimeout(()=>{ $('power-notice').textContent=''; },3200);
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
  function buildOpts(g, now) {
    return {
      now,
      connected: g.players.map(p => net.players.some(x => x.id === p.id)),
      scores: g.players.map(p => state.live[p.id] || 0),
      who: g.who,
      lines: g.lines,
      active: g.active ?? -1,
      lt: g.lt ?? 0,
      mode: state.mode,
    };
  }
  function syncScoreboardGuards(g) {
    g.players.forEach((_, i) => {
      const el = $('pguard-' + i);
      if (!el) return;
      const guard = g.party[i]?.guard || '';
      const icon = guard === 'shield' ? '🛡️' : guard === 'mirror' ? '🪞' : '';
      if (el.textContent !== icon) {
        el.textContent = icon;
        el.title = guard ? powers[guard] : '';
      }
    });
  }
  function pulseCombo() {
    const el = $('combo-hud');
    if (!el) return;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  function renderHud(g) {
    if (!g?.duel) return;
    syncScoreboardGuards(g);
    const me = g.party?.[g.myIndex];
    if (!me) return;
    const now = net.hostNow();
    const pips = $('combo-pips');
    if (pips) {
      [...pips.children].forEach((dot, idx) => dot.classList.toggle('on', idx < me.combo));
    }
    const cd = Math.ceil((me.ready - now) / 1000);
    const comboText = me.combo >= COMBO_NEED
      ? (cd > 0 ? '⚡ em ' + cd + 's' : '⚡ Pronto!')
      : cd > 0 && me.combo === 0 ? '⏳ ' + cd + 's' : `${me.combo}/${COMBO_NEED}`;
    const cEl = $('combo-text');
    if (cEl && cEl.textContent !== comboText) cEl.textContent = comboText;
    const cHud = $('combo-hud');
    if (cHud) cHud.dataset.state = me.combo >= COMBO_NEED ? 'ready' : me.combo > 0 ? 'warm' : '';

    const gEl = $('guard-badge');
    if (gEl) {
      const gcd = Math.ceil((me.guardReady - now) / 1000);
      const gText = me.guard ? powers[me.guard] : gcd > 0 ? '🛡️ em ' + gcd + 's' : '✨ Perfeito = 🛡️';
      if (gEl.textContent !== gText) gEl.textContent = gText;
      gEl.dataset.guard = me.guard || (gcd > 0 ? 'wait' : '');
    }

    const iEl = $('incoming-badge');
    if (iEl) {
      if (activeFx) {
        iEl.hidden = false;
        iEl.dataset.kind = 'active';
        iEl.textContent = powers[activeFx] + '!';
      } else if (g.pendingFx) {
        iEl.hidden = false;
        iEl.dataset.kind = 'armed';
        iEl.textContent = '⚠️ ' + powers[g.pendingFx.key] + ' na próxima';
      } else {
        iEl.hidden = true;
        iEl.textContent = '';
        delete iEl.dataset.kind;
      }
    }
  }

  net.on('players',()=>{
    const g=state.game;
    if (!g?.duel || g.finished) return;
    const rivals = g.players.filter((p, i) => i !== g.myIndex && net.players.some(x => x.id === p.id));
    if (!rivals.length) $('powers').hidden=true;
  });

  net.on('cast', msg=>{
    const g=game(msg);
    if (!net.isHost || !g?.duel || !g.started) return;
    const a=g.players.findIndex(p=>p.id===msg.from);
    const line=msg.line;
    if (a<0 || !Number.isInteger(line) || line<0 || line>=g.lines.length) return;
    if (!ownsLine(g.who[line], a) || g.seenLines[a].has(line)) return;
    if (typeof msg.grade !== 'string' || !VALID_GRADES.has(msg.grade)) return;
    g.seenLines[a].add(line);
    const res = resolveLine(g.party, a, msg.grade, buildOpts(g, net.hostNow()));
    if (res) net.broadcast({ type:'spell', round:g.round, ...res });
  });

  net.on('spell', msg=>{
    const g=game(msg);
    if (!g?.duel) return;
    const { a, guardEvent, attack, aState, bState } = msg;
    if (g.party[a] && aState) Object.assign(g.party[a], aState);
    if (attack && g.party[attack.b] && bState) Object.assign(g.party[attack.b], bState);
    if (a === g.myIndex && (msg.grade === 'good' || msg.grade === 'great' || msg.grade === 'perfect' || attack)) pulseCombo();

    const name = i => g.players[i]?.name || '?';
    if (attack) {
      const { b, key, victim, block, armed } = attack;
      const fxName = powers[key] || '';
      let text;
      if (block === 'shield') text = `${name(a)} • ${fxName} — ${powers.shield} de ${name(b)} bloqueou!`;
      else if (block === 'mirror') text = `${name(a)} • ${fxName} — ${powers.mirror} de ${name(b)} devolveu!`;
      else text = `${name(a)} 🔥 Combo! • ${fxName} → ${name(b)}${armed ? ' (próxima linha)' : ''}`;
      notice(text);

      if (victim >= 0 && victim === g.myIndex) {
        if (isSingingNow(g, true)) applyEffect(g, key);
        else {
          g.pendingFx = { key, from: a, reflected: block === 'mirror' };
          card.dataset.armed = key;
        }
      }
    } else if (guardEvent && powers[guardEvent]) {
      notice(`${name(a)} ✨ Perfeito! • ${powers[guardEvent]}`);
    }
    renderHud(g);
  });

  function onLine(g, line, grade) {
    if (!g?.duel || !g.started || g.finished || g.myIndex < 0) return;
    net.broadcast({ type:'cast', round:g.round, line, grade });
  }

  function start(g,msg) {
    g.duel=!!msg.duel && g.players.length>1;
    g.party=g.players.map(newPlayer);
    g.seenLines=g.players.map(()=>new Set());
    g.pendingFx=null;
    g.nextHud=0;
    clearArmed(g);
    clearEffect();
    $('screen-game').dataset.venue=msg.venue || 'classic';
    $('crowd').textContent='';
    delete $('crowd').dataset.kind;
    $('power-notice').textContent='';
    $('powers').hidden=!g.duel || g.myIndex<0;
    $('encore').hidden=true;
    renderHud(g);
  }

  function tick(g) {
    if (!g?.duel || g.finished) return;
    if (g.pendingFx && g.myIndex >= 0 && isSingingNow(g, false)) {
      const fx = g.pendingFx;
      applyEffect(g, fx.key);
      notice((fx.reflected ? '🪞 Espelho devolveu ' : '⚡ ') + powers[fx.key] + '!');
    }
    const nowPerf = performance.now();
    if (nowPerf < (g.nextHud || 0)) return;
    g.nextHud = nowPerf + 250;
    if (net.isHost && g.started) {
      const now = net.hostNow();
      for (let i = 0; i < g.party.length; i++) {
        if (g.party[i].combo < COMBO_NEED || g.party[i].ready > now) continue;
        const attack = fireAttack(g.party, i, buildOpts(g, now));
        if (attack) {
          net.broadcast({
            type: 'spell', round: g.round, a: i, grade: '', guardEvent: '', attack,
            aState: snapshot(g.party[i]), bState: snapshot(g.party[attack.b]),
          });
        }
      }
    }
    renderHud(g);
  }

  function stop() {
    guide.close();
    clearTimeout(noticeTimer);
    $('power-notice').textContent='';
    clearArmed(state.game);
    clearEffect();
    clearTimeout(crowdTimer);
  }
  return { start, tick, stop, crowd, onLine };
}
