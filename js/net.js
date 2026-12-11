// Conexão entre os PCs usando PeerJS (WebRTC direto, servidor público grátis só pra "apresentar" os PCs).
// Topologia estrela: a dona da sala (host) recebe tudo e repassa pra todas.
// Funciona com qualquer número de jogadoras (o limite da sala é MAX_PLAYERS, lá embaixo).

const PREFIX = 'irmascantoras-v1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sem I e O pra não confundir

const PEER_OPTS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  },
};

function randomCode() {
  let c = '';
  for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return c;
}

const NO_PEER = 'Não consegui carregar o sistema de salas. Confere a internet e recarrega a página (F5).';
const handlers = {};

/** "crachá" deste navegador/aba: se der F5 e voltar, a sala sabe que é a mesma pessoa */
let memToken = '';   // se o navegador bloquear o armazenamento, vale só enquanto a aba estiver aberta
function clientToken() {
  let t = '';
  try { t = sessionStorage.getItem('ic-token') || ''; } catch (e) { /* bloqueado */ }
  if (!t) t = memToken;
  if (!t) {
    t = memToken = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem('ic-token', t); } catch (e) { /* ok */ }
  }
  return t;
}
let peer = null;
let hostConn = null;        // (convidada) conexão com a host
const conns = new Map();    // (host) peerId -> conexão
const tokens = new Map();   // (host) peerId -> token (privado, nunca enviado pras outras jogadoras)
let clockOffset = 0;        // (convidada) relógio da host - meu relógio

export const net = {
  isHost: false,
  myId: null,
  code: null,
  players: [],              // [{ id, name, ready }]

  on(type, fn) { (handlers[type] ||= []).push(fn); },

  /** horário no relógio da host (pra sincronizar o começo) */
  hostNow() { return Date.now() + clockOffset; },

  /** manda pra todo mundo, inclusive pra mim */
  broadcast(msg) {
    msg = { ...msg, from: net.myId };   // cópia: não mexe no objeto de quem chamou
    if (net.isHost) {
      deliver(msg);
      for (const c of conns.values()) safeSend(c, msg);
    } else {
      deliver(msg);
      safeSend(hostConn, { ...msg, _relay: true });
    }
  },

  createRoom(name) {
    if (typeof Peer === 'undefined') return Promise.reject(new Error(NO_PEER));
    return new Promise((resolve, reject) => {
      let tries = 0, done = false, cur = null;
      // servidor de conexão travado: não fica "Criando sala…" pra sempre
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { if (cur) cur.destroy(); } catch (e) { /* ok */ }
        reject('Não consegui criar a sala (o servidor de conexão não respondeu). Confere a internet e tenta de novo.');
      }, 15000);
      const attempt = () => {
        const code = randomCode();
        const p = cur = new Peer(PREFIX + code, PEER_OPTS);
        p.on('open', (id) => {
          if (peer === p) { reconnectTries = 0; return; }   // voltou depois de cair: a sala continua igual
          if (done) { p.destroy(); return; }
          done = true;
          clearTimeout(timer);
          peer = p;
          net.isHost = true;
          net.myId = id;
          net.code = code;
          tokens.clear();
          net.players = [{ id, name: cleanName(name), ready: false }];
          p.on('connection', onGuestConnection);
          p.on('disconnected', () => scheduleReconnect(p));
          emit('players', net.players);
          resolve(code);
        });
        p.on('error', (err) => {
          if (peer === p) return emit('neterror', err);
          p.destroy();
          if (done) return;
          if (err.type === 'unavailable-id' && tries++ < 5) attempt();
          else { done = true; clearTimeout(timer); reject(friendlyError(err)); }
        });
      };
      attempt();
    });
  },

  joinRoom(code, name) {
    if (typeof Peer === 'undefined') return Promise.reject(new Error(NO_PEER));
    return new Promise((resolve, reject) => {
      code = code.toUpperCase().trim();
      const p = new Peer(PEER_OPTS);
      let done = false;
      const fail = (e) => { if (!done) { done = true; p.destroy(); reject(e); } };
      const timer = setTimeout(() => fail('Não consegui conectar. Confere o código e tenta de novo.'), 12000);

      p.on('error', (err) => {
        if (done) return emit('neterror', err);
        clearTimeout(timer);
        fail(friendlyError(err));
      });
      p.on('open', (id) => {
        if (done) return;   // (reconexão com o servidor: a conexão com a sala já existe)
        const c = p.connect(PREFIX + code, { reliable: true });
        c.on('open', () => {
          clearTimeout(timer);
          done = true;
          peer = p;
          hostConn = c;
          net.isHost = false;
          net.myId = id;
          net.code = code;
          safeSend(c, { type: 'hello', name, token: clientToken() });
          syncClock();
          // só vigia depois de entrar: se a tentativa falhar, o erro já aparece (sem "a dona saiu" + recarregar)
          watchConn(c, () => emit('hostgone'));
          resolve(code);
        });
        c.on('data', (msg) => {
          if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
          if (msg.type === 'full') { net.full = true; return emit('full'); }
          if (msg.type === 'hb') return safeSend(c, { type: 'hbr' });
          if (msg.type === 'hbr') return;
          if (msg.type === 'pong') return onPong(msg);
          if (msg.type === 'players') {
            if (!Array.isArray(msg.players)) return;
            net.players = msg.players;
            return emit('players', net.players);   // igual na dona e na convidada: a lista
          }
          deliver(msg);
        });
      });
    });
  },

  /** (host) marca/desmarca "pronta" de uma jogadora e avisa todas */
  setReady(ready) {
    if (net.isHost) {
      const me = net.players.find((p) => p.id === net.myId);
      if (me) me.ready = ready;
      pushPlayers();
    } else {
      safeSend(hostConn, { type: 'ready', ready });
    }
  },
};

/* ---------------- interno ---------------- */

// caiu a conexão com o servidor do PeerJS: tenta voltar com calma (1s, 2s, 4s… até 30s), não em loop
let reconnectTries = 0;
function scheduleReconnect(p) {
  const wait = Math.min(30000, 1000 * 2 ** Math.min(reconnectTries++, 5));
  setTimeout(() => {
    if (p.destroyed || !p.disconnected) return;
    try { p.reconnect(); } catch (e) { /* tenta de novo no próximo "disconnected" */ }
  }, wait);
}

function emit(type, data) { (handlers[type] || []).forEach((fn) => fn(data)); }
function deliver(msg) { emit(msg.type, msg); }
function safeSend(c, msg) { try { if (c && c.open) c.send(msg); } catch (e) { console.warn(e); } }

function pushPlayers() {
  const pub = net.players.map(({ id, name, ready }) => ({ id, name, ready }));
  const msg = { type: 'players', players: pub };
  for (const c of conns.values()) safeSend(c, msg);
  emit('players', pub);
}

/** quantas pessoas cabem numa sala (contando a dona). Pra deixar entrar 4, é só trocar aqui. */
export const MAX_PLAYERS = 3;

function findPeerByToken(token) {
  if (!token) return null;
  for (const [id, t] of tokens) if (t === token) return id;
  return null;
}

function onGuestConnection(c) {
  c.on('data', (msg) => {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;   // mensagem esquisita: ignora
    switch (msg.type) {
      case 'hello': {
        if (net.players.some((p) => p.id === c.peer)) break;          // "oi" repetido: ignora
        const token = String(msg.token || '').slice(0, 40);
        const oldId = findPeerByToken(token);
        if (net.players.length >= MAX_PLAYERS && !oldId) {
          safeSend(c, { type: 'full' });
          setTimeout(() => { try { c.close(); } catch (e) { /* ok */ } }, 500);
          break;
        }
        // voltou depois de um F5? (mesmo "crachá" do navegador) -> tira a versão antiga
        if (oldId) {
          const oc = conns.get(oldId);
          conns.delete(oldId);
          tokens.delete(oldId);
          net.players = net.players.filter((p) => p.id !== oldId);
          try { if (oc) oc.close(); } catch (e) { /* já fechou */ }
          emit('guestreplaced', { oldId, newId: c.peer });
        }
        conns.set(c.peer, c);
        if (token) tokens.set(c.peer, token);
        net.players.push({ id: c.peer, name: uniqueName(cleanName(msg.name)), ready: false });
        pushPlayers();
        emit('guestjoined', c.peer);
        break;
      }
      case 'ping':
        safeSend(c, { type: 'pong', t0: msg.t0, th: Date.now() });
        break;
      case 'hb':
        safeSend(c, { type: 'hbr' });
        break;
      case 'hbr':
        break;
      case 'ready': {
        const pl = net.players.find((p) => p.id === c.peer);
        if (pl) { pl.ready = !!msg.ready; pushPlayers(); }
        break;
      }
      default:
        // convidadas só podem mandar a nota ao vivo e a final (comandos de jogo são só da dona da sala)
        // (e só de quem já entrou na sala com "hello")
        if (msg._relay && conns.get(c.peer) === c && GUEST_CAN_SEND.has(msg.type) && sizeOk(msg)) {
          delete msg._relay;
          msg.from = c.peer;
          deliver(msg);
          for (const [id, other] of conns) if (id !== c.peer) safeSend(other, msg);
        }
    }
  });
  watchConn(c, () => {
    conns.delete(c.peer);
    tokens.delete(c.peer);
    const pl = net.players.find((p) => p.id === c.peer);
    net.players = net.players.filter((p) => p.id !== c.peer);
    pushPlayers();
    if (pl) emit('guestleft', pl);
    try { c.close(); } catch (e) { /* já fechou */ }
  });
}

/** nome limpo: sem caracteres invisíveis, sem espaços sobrando, até 16 letras */
export function cleanName(x) {
  const n = String(x || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g, '').replace(/\s+/g, ' ').trim();
  return [...n].slice(0, 16).join('') || 'Amiga';
}
/** duas com o mesmo nome? a segunda vira "Bia 2" */
function uniqueName(name) {
  const taken = (n) => net.players.some((p) => p.name.toLowerCase() === n.toLowerCase());
  if (!taken(name)) return name;
  for (let i = 2; ; i++) { const n = [...name].slice(0, 13).join('') + ' ' + i; if (!taken(n)) return n; }
}
/** tamanho máximo das mensagens que a dona da sala repassa (evita alguém travar a sala de propósito) */
const MAX_SIZE = { photos: 1300000 };
function sizeOk(msg) {
  try { return JSON.stringify(msg).length <= (MAX_SIZE[msg.type] || 4000); } catch (e) { return false; }
}

const GUEST_CAN_SEND = new Set(['live', 'final', 'suggest', 'react', 'photos', 'photo-hide', 'avatar', 'voz', 'cast', 'pose']);

/**
 * "Sinal de vida": a cada 2s manda um oi; se a outra ponta passar 12s sem responder, ela saiu.
 * (Fechar a aba ou cair a internet nem sempre avisa a conexão na hora.)
 * Se o MEU relógio estiver atrasado (janela minimizada), não julga — pra não expulsar ninguém à toa.
 */
function watchConn(c, onGone) {
  let lastSeen = Date.now(), lastTick = Date.now(), gone = false;
  const bye = () => { if (gone) return; gone = true; clearInterval(iv); onGone(); };
  c.on('data', () => { lastSeen = Date.now(); });
  c.on('close', bye);
  const iv = setInterval(() => {
    const now = Date.now();
    const gap = now - lastTick;
    lastTick = now;
    if (gap < 5000 && now - lastSeen > 12000) return bye();
    safeSend(c, { type: 'hb' });
  }, 2000);
}

// Mede a diferença de relógio com a host (5 pings, fica com o mais rápido)
let pingResults = [];
function syncClock() {
  pingResults = [];
  for (let i = 0; i < 5; i++) setTimeout(() => safeSend(hostConn, { type: 'ping', t0: Date.now() }), i * 300);
}
function onPong({ t0, th }) {
  if (!Number.isFinite(t0) || !Number.isFinite(th)) return;   // resposta estranha: não estraga o relógio
  const t1 = Date.now();
  pingResults.push({ rtt: t1 - t0, offset: th - (t0 + t1) / 2 });
  pingResults.sort((a, b) => a.rtt - b.rtt);
  clockOffset = pingResults[0].offset;
}

function friendlyError(err) {
  switch (err && err.type) {
    case 'peer-unavailable': return 'Sala não encontrada. Confere o código!';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed': return 'Problema de internet. Tenta de novo daqui a pouco.';
    case 'browser-incompatible': return 'Esse navegador não funciona. Usa o Chrome ou o Edge.';
    default: return 'Deu ruim na conexão. Tenta de novo.';
  }
}
