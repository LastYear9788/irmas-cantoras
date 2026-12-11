import { sanitizeAvatar } from './avatar.js?v=26';

// Sem WebGL. Só atualiza o SVG ao trocar de look, pose ou linha.
export class MiniStage {
  constructor(parent) {
    this.parent=parent;
    this.figs=[];
    this.lite=true;
    this.mini=true;
  }
  dispose() { this.clear(); }
  clear() {
    for (const f of this.figs) clearTimeout(f.timeout);
    this.figs=[];
    this.parent.replaceChildren();
  }
  setPlayers(list) {
    this.clear();
    list.forEach(({cfg},i)=>{
      const el=document.createElement('div');
      el.className='mini-doll';
      this.figs.push({el,miss:0});
      this.parent.append(el);
      this.setLook(i,cfg);
    });
  }
  setLook(i,cfg) {
    const f=this.figs[i], c=sanitizeAvatar(cfg);
    const hat={egg:'🍳',alien:'👽'}[c.hat] || {laco:'🎀',gatinho:'🐱',coroa:'👑',estrela:'⭐',flor:'🌸',fone:'🎧'}[c.acc] || '';
    f.el.dataset.win=c.victory;
    const wing=c.wings==='angel'?'white':c.accColor;
    const sides=[-1,1].map(s=>`<g transform="translate(50 0) scale(${s} 1)">
      ${c.wings!=='off'?`<path fill="${wing}" d="M12 87Q52 48 45 69Q41 92 12 95Z"/>`:''}
      <ellipse cx="10" cy="110" rx="9" ry="6" fill="${c.shoes}"/>
      <path class="arm" d="M13 78L28 89" stroke="${c.skin}" stroke-width="9" stroke-linecap="round"/>
      ${['chiquinha','odango','cachos'].includes(c.hair)?`<circle cx="30" cy="32" r="15" fill="${c.hairColor}"/>`:''}
    </g>`).join('');
    f.el.innerHTML=`<svg viewBox="0 0 100 120" aria-hidden="true">
      ${sides}
      <path d="M38 68L62 68L${c.outfit==='gala'?81:73} 105H${c.outfit==='gala'?19:27}Z" fill="${c.main}"/>
      <path d="M33 88H67" stroke="${c.detail}" stroke-width="${c.outfit==='disco'?9:4}"/>
      <rect x="15" y="12" width="70" height="${c.hair==='longo'?70:57}" rx="28" fill="${c.hairColor}"/>
      <ellipse cx="50" cy="49" rx="30" ry="25" fill="${c.skin}"/>
      <path fill="${c.hairColor}" d="M19 44Q23 8 61 21Q79 25 81 43L63 32Q35 46 19 44"/>
      <g fill="${c.eye}"><ellipse cx="37" cy="52" rx="4" ry="6"/><ellipse cx="63" cy="52" rx="4" ry="6"/></g>
      <ellipse class="mouth" cx="50" cy="64" rx="5" ry="2" fill="#9e3753"/>
      <path d="M77 92L64 72" stroke="#564267" stroke-width="5"/>
      <circle cx="64" cy="72" r="7" fill="${c.micColor}"/>
      <text x="54" y="26" font-size="23">${hat}</text></svg>`;
  }
  setInput(i,input) {
    const f=this.figs[i];
    const mode=input.win?'win':input.pose || (input.dance?'dance':input.singing?'sing':'idle');
    if (mode!==f.mode) {
      f.mode=mode;
      f.el.dataset.mode=mode;
    }
  }
  react(i,kind) {
    const f=this.figs[i];
    f.miss=kind==='miss'?f.miss+1:0;
    if (f.miss>=2) {
      f.miss=0;
      f.el.classList.add('faint');
      f.timeout=setTimeout(()=>f.el.classList.remove('faint'),1500);
    }
  }
}
