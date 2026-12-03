// 战斗体验：战前军议（计策、胜算）与临阵指挥（六角小战场）
var TACTIC = (function () {
  const U = DATA.UNITS;
  const S = () => GAME.S;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const T = GEO.T;
  const isPhone = () => matchMedia('(max-width: 600px), (max-height: 500px)').matches;
  let root = null;
  let boardResize = null, boardKeys = null;
  function overlay(html, wide) {
    if (!root) { root = document.createElement('div'); root.id = 'tac-bg'; document.body.appendChild(root); }
    const previous = root.firstElementChild;
    if (!previous) AUDIO.play('paper');
    const scroll = previous?.querySelector('.tac-body');
    const scrollTop = isPhone() ? scroll?.scrollTop : previous?.scrollTop;
    root.innerHTML = `<div id="tac" class="${wide ? 'wide' : ''}">${html}</div>`;
    root.classList.remove('hidden');
    const panel = root.firstElementChild;
    UI.layoutText(panel);
    if (scrollTop && !wide) {
      const region = isPhone() ? panel.querySelector('.tac-body') : panel;
      if (region) region.scrollTop = scrollTop;
    }
    return panel;
  }
  function close() {
    boardResize?.disconnect();
    boardResize = null;
    if (boardKeys) window.removeEventListener('keydown', boardKeys);
    boardKeys = null;
    if (root && !root.classList.contains('hidden')) {
      AUDIO.play('paper'); root.classList.add('hidden'); root.innerHTML = '';
    }
  }
  function unitName(f, t) { return DATA.CULTURE_UNIT_NAME[GAME.fac(f).culture]?.[t] || U[t].name; }
  function seal(f) { const F = GAME.fac(f); return `<span class="seal sm" style="background:${F.color}">${F.seal}</span>`; }
  function winProb(r) { return GAME.winChance(r); }
  function commandNotes(side) {
    const g = GAME.gen(side.gen), d = GAME.gen(side.deputy);
    const adviser = GAME.adviserBonus(side);
    return (g && GAME.weakCommand(g) < 1 ? '<div class="neg">主将不知兵</div>' : '') +
      (d ? `<div class="note">${GAME.civil(d) ? '参军' : '副将'} ${esc(d.name)}${GAME.civil(d) ? ' · 计策 ' + (adviser >= 0 ? '+' : '−') + Math.abs(Math.round(adviser * 100)) + '%' : ''}</div>` : '');
  }
  function lineupCounters(own, enemy) {
    const main = GAME.primaryType(GAME.strengthByType(enemy.units));
    if (!main) return '';
    const rows = own.units.map((u, i) => {
      const { label, rate } = DATA.matchup(u.t, main);
      return `<li data-counter="${label}">${i + 1} 营 · ${esc(unitName(own.f, u.t))} <b title="平原交锋胜面 ${rate}%" class="${rate > 65 ? 'pos' : rate < 35 ? 'neg' : ''}">${label}</b></li>`;
    }).join('');
    return `<section class="lineup-counters"><b>各营对位 · 敌军主力 ${esc(unitName(enemy.f, main))}</b><ul>${rows}</ul></section>`;
  }

  // ---------- 计策（数据见 js/stratagems.js） ----------
  const MODKEY = { att: { foeLoss: 'preD', myLoss: 'preA', foeMorale: 'dMorale', myMorale: 'aMorale', foeMult: 'dMult', myMult: 'aMult' },
                   def: { foeLoss: 'preA', myLoss: 'preD', foeMorale: 'aMorale', myMorale: 'dMorale', foeMult: 'aMult', myMult: 'dMult' } };
  const EFF_TEXT = { foeLoss: v => `敌兵员 −${Math.round(v * 100)}%`, myLoss: v => `我军折损 ${Math.round(v * 100)}%`, foeMorale: v => `敌士气 ${v > 0 ? '+' : '−'}${Math.abs(v)}`, myMorale: v => `我军士气 ${v > 0 ? '+' : '−'}${Math.abs(v)}`,
    foeMult: v => `敌战力 ${v < 1 ? '−' : '+'}${Math.round(Math.abs(1 - v) * 100)}%`, myMult: v => `我军战力 ${v < 1 ? '−' : '+'}${Math.round(Math.abs(1 - v) * 100)}%`, noTerrain: () => '敌不得地利', noWall: () => '敌不得城防', wallHit: v => `城防 −${Math.round(v * 100)}%` };
  function toMods(eff, side, city) {
    const m = {};
    for (const k in eff || {}) {
      if (MODKEY[side][k]) {
        const mk = MODKEY[side][k];
        m[mk] = k.endsWith('Mult') ? (m[mk] || 1) * eff[k] : (m[mk] || 0) + eff[k];
      } else if (side === 'att' && (k === 'noTerrain' || k === 'noWall' || (k === 'wallHit' && city))) m[k] = eff[k];
    }
    return m;
  }
  function effText(eff, side, city) {
    return Object.keys(eff || {}).filter(k => EFF_TEXT[k] && (MODKEY[side][k] || (side === 'att' && (k !== 'wallHit' || city)))).map(k => EFF_TEXT[k](eff[k])).join('，');
  }
  function plansFor(a, tile, side) {
    side = side || 'att';
    const B = GAME.battleSides(a, tile);
    const myUnits = side === 'att' ? a.units : B.D.units;
    const own = side === 'att' ? B.A : B.D, foe = side === 'att' ? B.D : B.A;
    const g = GAME.campaignCommand(own, side, B.ctx), eg = GAME.campaignCommand(foe, side === 'att' ? 'def' : 'att', B.ctx);
    const zd = ((g ? g.zhi : 40) - (eg ? eg.zhi : 45)) / 100;
    const sk = g ? (GAME.hasSkill(g, '运筹') ? 0.1 : 0) + (g.zhi >= 85 ? 0.05 : 0) + (side === 'def' && GAME.hasSkill(g, '坚守') ? 0.05 : 0) : 0;
    const tkey = Object.keys(T).find(k => T[k] === GEO.terrain[tile]);
    const season = S().season, river = !!GEO.river[tile];
    const city = !!(B.c && B.c.f === B.defF);
    const cav = myUnits.filter(u => DATA.TERRAIN_COMBAT.groups[u.t] === 'cav').length / Math.max(1, myUnits.length);
    const test = n => {
      if (!n) return true;
      if (n.anyOf && !n.anyOf.some(test)) return false;
      if (n.terrain && !n.terrain.includes(tkey)) return false;
      if (n.river && !river) return false;
      if (n.city === true && !city) return false;
      if (n.city === false && city) return false;
      if (n.water != null && n.water !== !!B.water) return false;
      if (n.season && !n.season.includes(season)) return false;
      if (n.foeZhiMax != null && eg && eg.zhi > n.foeZhiMax) return false;
      if (n.cavMin != null && cav < n.cavMin) return false;
      if (n.unitAny && !myUnits.some(u => n.unitAny.includes(DATA.unitBase(u.t)))) return false;
      if (n.skill && !(g && GAME.hasSkill(g, n.skill))) return false;
      return true;
    };
    const list = [];
    for (const x of (window.STRATAGEMS || [])) {
      if (x.side !== side && x.side !== 'both') continue;
      const n = x.need || {};
      const needGen = n.needGen != null ? n.needGen : side === 'att';
      if (needGen && !g) continue;
      const b = x.bonus || {};
      let ch = x.base + zd + sk + GAME.adviserBonus(own) + ((b.season || {})[season] || 0) + ((b.terrain || {})[tkey] || 0) + (b.cav || 0) * cav;
      if (b.foeZhiLow) ch += eg ? (60 - eg.zhi) / 100 : 0.2;
      if (!g) ch -= 0.1;
      const mods = toMods(x.eff, side, city), failMods = toMods(x.failEff, side, city);
      const et = effText(x.eff, side, city), ft = effText(x.failEff, side, city);
      list.push({ id: x.id, name: x.name, chance: clamp(ch, 0.05, 0.85), desc: x.desc + (et ? '：' + et : ''), fail: x.fail + (ft ? '：' + ft : ''),
        mods, failMods, ok: test(n), why: x.why || '形势不合', hist: x.hist });
    }
    return { list, g, eg, note: !g ? (side === 'att' ? '偏师无主将，无从施计。' : '守军无主将，计策难成') : null };
  }

  // 计策列表：只列可施之策，不合形势者收起
  let showAllPlans = false;
  function planGrid(list, pick) {
    const ok = list.filter(x => x.ok), no = list.filter(x => !x.ok);
    const btn = x => `<button class="plan ${pick === x.id ? 'on' : ''}" data-p="${x.id}" ${x.ok ? (x.hist ? 'title="' + esc(x.hist) + '"' : '') : 'disabled title="' + esc(x.hist || '') + '"'}><span class="plan-head"><b>${x.name}</b><span class="cost ${x.ok ? '' : 'plan-condition note'}">${x.ok ? Math.round(x.chance * 100) + '%' : x.why}</span></span><span class="note">${x.desc}</span></button>`;
    return `<div class="plans">${ok.length ? ok.map(btn).join('') : '<span class="note">眼下形势，无计可施。</span>'}</div>` +
      (no.length ? `<button type="button" class="note plan-more" data-more="1" aria-expanded="${showAllPlans}">${showAllPlans ? '收起' : '展开'} 不合形势之策 ${no.length} 条</button>` + (showAllPlans ? `<div class="plans">${no.map(btn).join('')}</div>` : '') : '');
  }
  // ---------- 战前军议 ----------
  function terrainRowsHTML(rows) {
    if (!rows.length) return '<p class="note terrain-neutral">此处交兵，地形无加减。</p>';
    const sides = { att: '攻方', def: '守方', both: '两军' };
    return '<ul class="terrain-mods" aria-label="地形修正">' + rows.map(({ role, label, mult }) => {
      const pct = Math.round(Math.abs(mult - 1) * 1000) / 10;
      return `<li><span class="note">${sides[role]}</span> ${esc(label)} <b class="${mult > 1 ? 'pos' : 'neg'}">${mult > 1 ? '+' : '−'}${pct}%</b></li>`;
    }).join('') + '</ul>';
  }
  function prebattle(a, tile, done) {
    const B = GAME.battleSides(a, tile);
    const P = plansFor(a, tile, 'att');
    const g = GAME.gen(a.gen), eg = GAME.gen(B.D.gen);
    const c = B.c && B.c.f === B.defF ? B.c : null;
    let pick = null;
    const terr = GEO.TERRAIN[B.tt];
    const unitsHTML = (units, f) => { const m = {}; for (const u of units) m[u.t] = (m[u.t] || 0) + 1; return Object.entries(m).map(([t, n]) => `<span class="chip uchip">${UNITART.img(f, t, 22)}${unitName(f, t)}×${n}</span>`).join(' '); };
    const canManual = FIELD.canCommand(B);
    const render = () => {
      const plan = pick ? P.list.find(x => x.id === pick) : null;
      const base = GAME.previewBattle(a, tile, {});
      const pv = plan ? GAME.previewBattle(a, tile, plan.mods) : base;
      const p0 = winProb(base.r), p1 = winProb(pv.r);
      const pExp = plan ? plan.chance * p1 + (1 - plan.chance) * winProb(GAME.previewBattle(a, tile, plan.failMods).r) : p0;
      const fmt = n => n >= 10000 ? (n / 10000).toFixed(1) + '万' : Math.round(n);
      const side = (title, gg, f, units, extra) => `<div class="tside">${gg ? PORTRAIT.img(gg, 64) : seal(f)}<div><b style="font-size:18px">${esc(title)}</b><br>${gg ? `${gg.name}　统${gg.tong} 武${gg.wu} 智${gg.zhi}` : '无主将'}${gg && GAME.skillList(gg).length ? '<br><span class="skill">' + GAME.skillList(gg).map(k => '【' + k + '】').join('') + '</span>' : ''}<br>${unitsHTML(units, f)}<br><span class="note">${extra}</span></div></div>`;
      const h = `<div class="tac-body"><h1>战前军议</h1>
        <div class="tvs">${side(GAME.armyName(a), g, a.f, a.units, `兵 ${fmt(GAME.sumStr(a.units))}　士气 ${Math.round(a.morale)}`)}
        <div class="vsx">战</div>
        ${side(B.defArmy ? GAME.armyName(B.defArmy) : c.name + '守军', eg, B.defF, B.D.units, `兵 ${fmt(GAME.sumStr(B.D.units))}　士气 ${Math.round(B.D.morale)}${c ? '　城防 ' + Math.round(c.wall) : ''}`)}</div>
        <div class="note" style="text-align:center">战场 · ${GEO.passAt(tile)?.name || terr.name}${GEO.river[tile] ? ' · 临河' : ''}${c ? '　攻城战' : ''}${B.water ? '　水战' : ''}${commandNotes(B.A)}${commandNotes(B.D)}</div>
        ${B.fortMult > 1 ? '<div class="note" style="text-align:center">守方 · 筑垒 +10%</div>' : ''}
        <div class="odds"><span>胜面</span><div class="obar"><i style="width:${Math.round(pExp * 100)}%"></i></div><b>${Math.round(pExp * 100)}%</b></div>
        ${terrainRowsHTML(GAME.battleTerrainRows(B, plan?.mods))}
        ${lineupCounters(B.A, B.D)}
        <div class="note" style="text-align:center">预计我军折损约 ${Math.round(pv.lossA * 100)}%，敌军折损约 ${Math.round(Math.min(0.95, pv.lossD) * 100)}%${plan ? `（计成时；计策成功率 ${Math.round(plan.chance * 100)}%）` : ''}</div>
        <div class="sec">计策 <span class="r note">${P.note || (eg ? `我将智 ${g.zhi} 对敌将智 ${eg.zhi}` : '敌无主将，计策易成')}</span></div>
        ${planGrid(P.list, pick)}</div>
        <div class="choices tac-actions">
          <button class="choice" data-go="auto">${plan ? '施' + plan.name + '，' : ''}自动决战<small>由主将临机指挥，即刻分晓</small></button>
          ${canManual ? `<button class="choice" data-go="manual">${plan ? '施' + plan.name + '，' : ''}临阵指挥<small>亲自布阵调度，于六角战场上逐营交锋</small></button>` : ''}
          <button class="choice" data-go="cancel">按兵不动<small>暂不交战，军队留在原地</small></button>
        </div>`;
      const el = overlay(h);
      el.onclick = e => {
        if (e.target.closest('[data-more]')) { showAllPlans = !showAllPlans; render(); return; }
        const pb = e.target.closest('[data-p]');
        if (pb && !pb.disabled) { pick = pick === pb.dataset.p ? null : pb.dataset.p; render(); return; }
        const go = e.target.closest('[data-go]'); if (!go) return;
        const k = go.dataset.go;
        if (k === 'cancel') { close(); done(null); return; }
        // 施计
        let mods = {}, planText = '';
        if (plan) {
          const ok = Math.random() < plan.chance;
          mods = ok ? plan.mods : plan.failMods;
          planText = `${plan.name}${ok ? '成功：' + plan.desc.split('：').pop() : '失败：' + plan.fail.split('：').pop()}`;
          if (window.UI && UI.toast) UI.toast(`${plan.name}${ok ? '得手！' : '未成……'}`, ok ? 'big' : 'war');
        }
        if (k === 'auto') { close(); done({ mods, plan: planText }); }
        else { close(); muster(a, tile, mods, planText, done, 0); }
      };
    };
    render();
  }

  // ---------- 临阵指挥 ----------
  const FR = 16, FW = Math.ceil(FR * (3 + Math.sqrt(3) * FIELD.COLS)),
    FH = FR * (3 + 1.5 * (FIELD.ROWS - 1));
  const paint = { paper: '#f6f0df', old: '#e6dbbf', ink: '#221e19', faint: '#6b5f4f',
    red: '#a8302a', gold: '#7d5f16', blue: '#3d5a8a', pine: '#3f6636' };
  const px = i => FR * (1.5 + Math.sqrt(3) * FIELD.x(i));
  const py = i => FR * (1.5 + 1.5 * FIELD.y(i));
  const HEX_POINTS = FIELD.CELLS.map(i => Array.from({ length: 6 }, (_, k) => {
    const a = (k * 60 - 90) * Math.PI / 180;
    return [px(i) + Math.cos(a) * FR, py(i) + Math.sin(a) * FR];
  }));
  const waterArt = new Set(['river', 'water', 'ford', 'ferry', 'bridge', 'ice']);
  const roads = new Set(['road', 'bridge', 'gate', 'ferry', 'ford', 'pass', 'village', 'hall']);
  function patches(terrain, kind) {
    const match = typeof kind === 'string' ? i => terrain[i] === kind : i => kind.has(terrain[i]);
    const seen = new Set(), groups = [];
    for (const i of FIELD.CELLS) {
      if (seen.has(i) || !match(i)) continue;
      const cells = [i];
      seen.add(i);
      for (let k = 0; k < cells.length; k++) for (const j of FIELD.NBR[cells[k]]) {
        if (!seen.has(j) && match(j)) { seen.add(j); cells.push(j); }
      }
      groups.push(cells);
    }
    return groups;
  }
  function contours(cells, reachesEdge = false, straight = false) {
    // 相邻格的内边相抵，只留下整片的岸线和内洲。
    const edges = new Map(), key = ([x, y]) => Math.round(x * 100) + ',' + Math.round(y * 100);
    for (const i of cells) {
      const pts = HEX_POINTS[i];
      for (let k = 0; k < 6; k++) {
        const a = pts[k], b = pts[(k + 1) % 6], ka = key(a), kb = key(b);
        if (!edges.delete(kb + '/' + ka)) edges.set(ka + '/' + kb, { ka, kb, a });
      }
    }
    const next = new Map([...edges.values()].map(e => [e.ka, e]));
    const shape = new Path2D();
    for (const first of next.keys()) {
      const pts = [];
      let at = first;
      while (next.has(at)) {
        const e = next.get(at);
        next.delete(at); pts.push(e.a); at = e.kb;
      }
      if (pts.length < 3) continue;
      if (straight) {
        shape.moveTo(...pts[0]);
        for (const p of pts.slice(1)) shape.lineTo(...p);
        shape.closePath();
        continue;
      }
      const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const bank = pts.map((p, i) => {
        const [x, y] = midpoint(p, midpoint(pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]));
        if (!reachesEdge) return [x, y];
        // 岸线越出纸幅，卷幅裁去水道的两端。
        return [p[0] < FR * 1.45 ? -FR : p[0] > px(FIELD.COLS - 1) + 5 ? FW + FR : x,
          p[1] < FR * 1.10 ? -FR : p[1] > FH - FR * 1.10 ? FH + FR : y];
      });
      shape.moveTo(...midpoint(bank.at(-1), bank[0]));
      for (let i = 0; i < bank.length; i++) shape.quadraticCurveTo(...bank[i], ...midpoint(bank[i], bank[(i + 1) % bank.length]));
      shape.closePath();
    }
    return shape;
  }
  function centre(cells) {
    return [cells.reduce((a, i) => a + px(i), 0) / cells.length, cells.reduce((a, i) => a + py(i), 0) / cells.length];
  }
  const fromGrid = ([x, y]) => [FR * (1.5 + Math.sqrt(3) * x), FR * (1.5 + 1.5 * y)];
  function drawWater(g, terrain, grid, r) {
    const { brush, wash } = INKART;
    const channel = new Path2D();
    for (const band of grid.riverBands.values()) {
      if (!band.cells.size) continue;
      let previous;
      for (const [a, b] of band.lines) {
        if (!previous || previous[0] !== a[0] || previous[1] !== a[1]) channel.moveTo(...fromGrid(a));
        channel.lineTo(...fromGrid(b));
        previous = b;
      }
    }
    for (const cells of patches(terrain, waterArt)) {
      const shape = contours(cells, true);
      g.save();
      g.clip(shape, 'evenodd');
      g.fillStyle = 'rgba(77,110,131,.23)'; g.fillRect(0, 0, FW, FH);
      g.lineJoin = 'round';
      for (const [w, a] of [[37, .08], [21, .08], [9, .07]]) {
        g.lineWidth = w; g.strokeStyle = 'rgba(56,83,101,' + a + ')'; g.stroke(shape);
      }
      for (const w of [31, 22, 12, 5]) {
        g.lineWidth = w; g.strokeStyle = 'rgba(246,240,223,.18)'; g.stroke(channel);
      }
      const set = new Set(cells);
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k], bank = FIELD.NBR[i].find(j => !set.has(j));
        if (bank != null && r() < .72) {
          const x = px(i) * .47 + px(bank) * .53, y = py(i) * .47 + py(bank) * .53;
          wash(g, x, y, 13 + r() * 24, 7 + r() * 14, r() < .17 ? '146,112,57' : '47,77,91', .09 + r() * .16);
          if (r() < .24) brush(g, [[x - 13, y + 1], [x - 4, y - 1], [x + 9, y]], .8, 1.7, 'rgba(49,65,61,.28)');
        }
        if (k % 13 !== 0) continue;
        const y = py(i) + (r() - .4) * 17, x = px(i), len = 13 + 45 * r();
        brush(g, [[x - len, y], [x - len * .4, y - 2], [x + len * .4, y + 1], [x + len, y - 2]], .45, 1.5, 'rgba(61,90,110,.33)');
      }
      g.restore();
    }
  }
  function ridge(cells) {
    const inPatch = new Set(cells);
    function walk(start) {
      const queue = [start], previous = new Map([[start, null]]);
      for (let k = 0; k < queue.length; k++) for (const j of FIELD.NBR[queue[k]]) {
        if (inPatch.has(j) && !previous.has(j)) { queue.push(j); previous.set(j, queue[k]); }
      }
      return { tip: queue.at(-1), previous };
    }
    const { tip, previous } = walk(walk(cells[0]).tip), line = [];
    for (let i = tip; i != null; i = previous.get(i)) line.push(i);
    return line;
  }
  function drawRidge(g, cells, tall, r) {
    const { wash, peak } = INKART;
    const axis = ridge(cells);
    const knots = axis.filter((_, k) => k % (tall ? 2 : 3) === 0);
    const width = Math.min(tall ? 64 : 82, 18 + Math.sqrt(cells.length) * 3.6);
    for (let k = 0; k < cells.length; k += tall ? 5 : 8) {
      const i = cells[k];
      wash(g, px(i), py(i), width, width * .70, '107,95,79', tall ? .26 : .15);
    }
    for (const i of axis) wash(g, px(i), py(i) + 3, width * .64, width * .32, '107,95,79', tall ? .18 : .13);
    for (const i of knots) {
      const w = width * (.7 + .7 * r()), h = (tall ? 13 : 5) + w * (tall ? .65 : .22) * (.53 + r() * .48);
      const y = py(i) + FR * .62;
      peak(g, r, px(i), y, w * 1.6, h, tall ? {
        top: 'rgba(34,30,25,.63)', mid: 'rgba(85,78,66,.48)', lw: 1.7, ia: .68, cun: 9, dots: 2,
      } : {
        top: 'rgba(107,95,79,.31)', mid: 'rgba(107,95,79,.17)', lw: .8, ia: .32, cun: 4, dots: 0,
      });
    }
  }
  function tree(g, x, y, r) {
    const { brush } = INKART, h = 7 + r() * 21, wide = 2 + h * .19;
    brush(g, [[x - 1, y], [x + 1, y - h]], .8, 1.2, 'rgba(34,30,25,.60)');
    for (let k = 1; k <= 3; k++) {
      const yy = y - h + h * k * .19;
      brush(g, [[x - wide * k * .55, yy + 3], [x + .5, yy], [x + wide * k * .63, yy + 4]],
        1.1 + k * .25, .67, k === 3 ? 'rgba(63,102,54,.70)' : 'rgba(63,102,54,.54)');
    }
  }
  function drawForest(g, cells, r) {
    const { wash } = INKART, set = new Set(cells);
    for (let k = 0; k < cells.length; k += 5) {
      const i = cells[k];
      wash(g, px(i), py(i), 29 + r() * 28, 15 + r() * 13, '63,102,54', .24);
    }
    const canopies = Math.max(2, Math.round(cells.length * 1.8));
    for (let k = 0; k < canopies; k++) {
      const i = cells[Math.floor(r() * cells.length)], core = FIELD.NBR[i].filter(j => set.has(j)).length >= 4;
      if (!core && k > cells.length * .64 && r() < .64) continue;
      const x = px(i) + (r() - .5) * 23, y = py(i) + (r() - .55) * 23;
      if (r() < (core ? .55 : .25)) tree(g, x, y, r);
      else {
        g.fillStyle = 'rgba(63,102,54,.55)';
        g.beginPath(); g.ellipse(x, y, 1 + r() * 2.5, .7 + r() * 1.2, r() * 3, 0, Math.PI * 2); g.fill();
      }
    }
  }
  function roof(g, x, y, size, hall = false) {
    g.fillStyle = paint.old; g.fillRect(x - size * .65, y - 1, size * 1.3, size * .62);
    INKART.brush(g, [[x - size, y], [x - size * .46, y - size * .35], [x, y - size * .8],
      [x + size * .48, y - size * .37], [x + size, y]], .8, hall ? 3.1 : 2.05, paint.ink);
    g.fillStyle = paint.ink; g.fillRect(x - size * .12, y + 1, size * .24, size * .47);
  }
  function drawCrossings(g, terrain) {
    for (const kind of ['bridge', 'ford', 'ferry']) for (const cells of patches(terrain, kind)) {
      const accesses = [...new Set(cells.flatMap(i => FIELD.NBR[i].filter(j => !waterArt.has(terrain[j]) && roads.has(terrain[j]))))];
      const line = accesses.length > 1 ? accesses : cells;
      let a = line[0], b = line.at(-1);
      for (const i of line) for (const j of line) if (FIELD.dist(i, j) > FIELD.dist(a, b)) { a = i; b = j; }
      const [x, y] = centre(cells), angle = a === b ? -.3 : Math.atan2(py(b) - py(a), px(b) - px(a));
      const length = a === b ? 13 : Math.min(66, Math.hypot(py(b) - py(a), px(b) - px(a)) / 2);
      g.save(); g.translate(x, y); g.rotate(angle);
      const { brush } = INKART;
      if (kind === 'bridge') {
        brush(g, [[-length, 3], [-length * .54, -3], [0, -5], [length * .54, -3], [length, 3]], 4.7, 5.8, paint.old);
        brush(g, [[-length, 2], [-length * .45, -3], [0, -5], [length * .45, -3], [length, 2]], 1.9, 2.6, paint.ink);
        brush(g, [[-length, 6], [-length * .48, 1], [0, -1], [length * .48, 1], [length, 6]], 1.2, 2.1, paint.gold);
      } else if (kind === 'ford') {
        for (let k = -3; k <= 3; k++) {
          g.fillStyle = k % 2 ? paint.faint : paint.old; g.beginPath();
          g.ellipse(length * k / 4, k % 2 * 2, 2.5, 1.7, 0, 0, Math.PI * 2); g.fill();
        }
      } else {
        brush(g, [[-length, 2], [-length * .56, 2], [-length * .42, 5]], 3.8, 3, paint.gold);
        brush(g, [[length, 2], [length * .6, 2], [length * .43, 5]], 3.8, 3, paint.gold);
        brush(g, [[-11, 1], [-6, 6], [6, 6], [11, 1]], 2.5, 3.25, paint.ink);
        brush(g, [[-2, 3], [-2, -9], [5, 1], [-2, 1]], 1.35, 1.5, paint.faint);
      }
      g.restore();
    }
  }
  function drawTerrain(canvas, terrain, grid, dpr, gridLines = true) {
    canvas.width = Math.ceil(FW * dpr); canvas.height = Math.ceil(FH * dpr);
    const g = canvas.getContext('2d'), { brush, wash } = INKART;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = paint.paper; g.fillRect(0, 0, FW, FH);
    const r = INKART.rng(grid.tile + 1140);
    for (const cells of patches(terrain, 'hill')) drawRidge(g, cells, false, r);
    for (const cells of patches(terrain, 'mountain')) drawRidge(g, cells, true, r);
    for (const cells of patches(terrain, 'forest')) drawForest(g, cells, r);
    for (const cells of patches(terrain, 'grass')) {
      const shape = contours(cells);
      g.save(); g.clip(shape, 'evenodd');
      g.fillStyle = 'rgba(145,155,74,.22)'; g.fillRect(0, 0, FW, FH);
      for (const i of cells) {
        const x = px(i), y = py(i);
        wash(g, x, y, 19, 13, '125,139,66', .12);
        for (let k = 0; k < 4; k++) {
          const gx = x + (r() - .5) * 23, gy = y + (r() - .5) * 19;
          brush(g, [[gx - 3, gy - 3], [gx, gy], [gx + 2, gy - 5 - r() * 3]], .8, .5, 'rgba(108,125,57,.44)');
        }
      }
      g.restore();
    }
    for (const cells of patches(terrain, 'swamp')) {
      const shape = contours(cells);
      g.save(); g.clip(shape, 'evenodd');
      g.fillStyle = 'rgba(82,105,89,.15)'; g.fillRect(0, 0, FW, FH);
      if (cells.length >= 5) {
        const creek = ridge(cells).map(i => [px(i) + (r() - .5) * 17, py(i) + (r() - .5) * 13]);
        g.beginPath(); g.moveTo(...creek[0]);
        for (let k = 1; k < creek.length - 1; k++) {
          const [x, y] = creek[k], [nx, ny] = creek[k + 1];
          g.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
        }
        g.lineTo(...creek.at(-1));
        g.lineCap = 'round'; g.lineWidth = 5 + r() * 5;
        g.strokeStyle = 'rgba(64,105,115,.24)'; g.stroke();
      }
      for (let k = 0; k < cells.length; k += 2) {
        const i = cells[k], x = px(i) + (r() - .5) * 12, y = py(i) + (r() - .5) * 12;
        wash(g, x, y, 21 + r() * 20, 10 + r() * 14, '52,87,70', .20);
        if (r() < .29) {
          g.fillStyle = 'rgba(77,115,122,.25)'; g.beginPath();
          g.ellipse(x - 3, y + 2, 8 + r() * 10, 3 + r() * 4, -.3 + r() * .7, 0, Math.PI * 2); g.fill();
        }
        for (let n = -1; n <= 1; n++) brush(g, [[x + n, y + 2], [x + 3 * n, y - 8 - r() * 6]], 1.1, .4, 'rgba(63,92,51,.68)');
      }
      g.restore();
    }
    for (const i of FIELD.CELLS) if (terrain[i] === 'plain' && r() < .06) {
      const x = px(i), y = py(i);
      brush(g, [[x - 4, y], [x + 1, y - 1], [x + 7, y]], .6, .9, 'rgba(107,95,79,.24)');
    }
    drawWater(g, terrain, grid, r);
    for (const cells of patches(terrain, 'ice')) {
      g.save(); g.clip(contours(cells, true), 'evenodd');
      g.fillStyle = 'rgba(243,247,238,.64)'; g.fillRect(0, 0, FW, FH);
      for (let n = 0; n < cells.length; n += 3) {
        const i = cells[n], x = px(i), y = py(i);
        brush(g, [[x - 12, y - 4], [x - 2, y + 1], [x + 4, y - 3], [x + 15, y + 3]], .85, .8, 'rgba(79,107,128,.44)');
      }
      g.restore();
    }
    for (const i of FIELD.CELLS) if (roads.has(terrain[i]) && !waterArt.has(terrain[i])) {
      for (const j of FIELD.NBR[i]) {
        if (j <= i || !roads.has(terrain[j]) || waterArt.has(terrain[j]) || ![terrain[i], terrain[j]].includes('road')) continue;
        brush(g, [[px(i), py(i)], [px(j), py(j)]], 1.2, 2.9, 'rgba(125,95,22,.38)');
      }
    }
    for (const cells of patches(terrain, 'pass')) {
      const [x, y] = centre(cells);
      wash(g, x, y, 24, 19, '246,240,223', .88);
      for (const d of [-1, 1]) brush(g, [[x + 14 * d, y - 9], [x + 7 * d, y - 2], [x + 12 * d, y + 8]],
        2.25, .7, 'rgba(34,30,25,.65)');
      brush(g, [[x - 6, y + 11], [x - 1, y + 3], [x + 3, y - 11]], 1.4, 2.3, paint.gold);
    }
    for (const cells of patches(terrain, 'village')) {
      const [x, y] = centre(cells);
      wash(g, x, y, 28, 12, '125,95,22', .24);
      const count = 3 + Math.min(2, cells.length - 1);
      for (let k = 0; k < count; k++) roof(g, x + (k % 3 - 1) * 12 + r() * 3, y + Math.floor(k / 3) * 12 - 5, 5 + r() * 3);
    }
    for (const i of FIELD.CELLS) {
      const x = px(i), y = py(i), t = terrain[i];
      if (t === 'camp') brush(g, [[x - 8, y + 4], [x, y - 7], [x + 8, y + 4], [x - 8, y + 4]], .8, 1.7, paint.gold);
      if (t === 'wall' || t === 'gate') {
        for (const j of FIELD.NBR[i]) if (j > i && (terrain[j] === 'wall' || terrain[j] === 'gate')) {
          const a = x, b = y + 5, c = px(j), d = py(j) + 5;
          brush(g, [[a, b], [c, d]], 5, 7.5, 'rgba(107,95,79,.79)');
          brush(g, [[a, b - 3], [c, d - 3]], 1.4, 2.1, 'rgba(34,30,25,.64)');
        }
        g.fillStyle = paint.faint;
        for (let k = -8; k <= 8; k += 5) g.fillRect(x + k, y - 1, 2.5, 3.3);
      }
      if (t === 'hall' || t === 'gate') roof(g, x, y, t === 'hall' ? 13 : 10, true);
    }
    drawCrossings(g, terrain);
    if (gridLines) {
      g.globalAlpha = .12; g.lineWidth = .55; g.strokeStyle = paint.faint;
      // 每段格线只描一次，避免相邻格重描加深。
      const edges = new Set();
      g.beginPath();
      for (const points of HEX_POINTS) for (let k = 0; k < 6; k++) {
        const a = points[k], b = points[(k + 1) % 6];
        const ka = a.map(v => Math.round(v * 10)).join(','), kb = b.map(v => Math.round(v * 10)).join(',');
        const key = ka < kb ? ka + '/' + kb : kb + '/' + ka;
        if (edges.has(key)) continue;
        edges.add(key); g.moveTo(...a); g.lineTo(...b);
      }
      g.stroke(); g.globalAlpha = 1;
    }
  }
  function muster(a, tile, mods, plan, done, me) {
    const B = GAME.battleSides(a, tile), options = FIELD.candidates(GAME, a, tile, me, B);
    const open = selected => {
      const reinforcement = [[], []];
      reinforcement[me] = selected;
      reinforcement[1 - me] = FIELD.calls(GAME, a, tile, 1 - me, B, mods);
      field(a, tile, mods, plan, done, me, reinforcement);
    };
    if (!options.length) { open([]); return; }
    const panel = overlay(`<div class="field-sheet tac-body"><h1>飞符调援</h1>
      <p class="note">可调两军。奉召者本回合止行，战罢仍归原处。</p>
      <fieldset aria-label="援军">${options.map(o => `<label class="field-recruit"><input type="checkbox" value="${o.id}">
        <b>${esc(GAME.armyName(o))}</b><span class="chip">第 ${GEO.dist(o.tile, tile) === 1 ? 3 : 5} 回入阵</span>
        <span>兵 ${GAME.sumStr(o.units)}</span></label>`).join('')}</fieldset>
      <div class="disabled-why" id="field-call-limit" hidden>援军以两军为限</div>
      <div class="sheet-primary"><button class="btn red" id="field-call">赴战布阵</button></div></div>`);
    panel.classList.add('field-muster');
    const checks = [...panel.querySelectorAll('input')];
    for (const check of checks) check.onchange = () => {
      const full = checks.filter(c => c.checked).length >= 2;
      for (const c of checks) c.disabled = full && !c.checked;
      panel.querySelector('#field-call-limit').hidden = !full || checks.length <= 2;
    };
    panel.querySelector('#field-call').onclick = () => open(options.filter((o, i) => checks[i].checked));
  }
  function field(a, tile, mods, planText, done, me = 0, reinforcement = [[], []], seed = Math.floor(Math.random() * 4294967296)) {
    AUDIO.play('battle');
    const st = FIELD.create(GAME, a, tile, { seed, mods, reinforcements: reinforcement, commandSide: me });
    const armyTitles = st.forces.map(list => list[0].title);
    const lineSetting = UI.fieldGrid();
    const el = overlay(`<header class="field-header">
      <div class="thead"><div class="tg">${seal(st.facs[0])}<div><b>${esc(armyTitles[0])}</b><div class="mbar"><i id="m0"></i></div></div></div>
      <b class="tround" id="tround">布阵</b>
      <div class="tg r"><div><b>${esc(armyTitles[1])}</b><div class="mbar red"><i id="m1"></i></div></div>${seal(st.facs[1])}</div></div>
      <div class="field-status"><span id="field-weather"></span><span id="field-phase"></span>
        <button type="button" class="btn text" id="field-more" aria-label="更多" aria-expanded="false">⋯ 更多</button>
        <div class="field-menu" id="field-menu" hidden></div>
      </div>
      <div id="field-dispatch" hidden><button type="button" id="field-brief" class="btn text">战况记录</button>
        <span id="field-fast" aria-label="敌军回放已提速" hidden>速</span>
        <button type="button" id="field-skip" class="btn text" hidden>快进</button></div>
      </header>
      <div class="tboard"><canvas id="tcv" aria-label="六角战场"></canvas><span class="field-north" aria-label="上北下南">北</span>
        <canvas id="field-mini" aria-label="战场小图"></canvas>
        <div id="field-aim" hidden><span></span><button class="btn" type="button">取消</button></div>
        <div id="field-preview" hidden></div>
        <div id="field-contact" role="status"></div>
        <div id="field-banner" aria-hidden="true"></div>
        <button class="btn text field-overview" type="button">全图</button>
      </div>
      <div class="field-controls">
        <div id="field-main"><div id="tinfo" class="note"></div>
          <div id="field-flags" class="field-unit-actions"></div>
          <div id="field-selected-actions" class="field-unit-actions" hidden></div>
          <div id="field-inline" hidden><div class="field-order-tabs"></div><div class="field-action-list"></div><h3>战况</h3><div id="tlog" class="note"></div></div>
        </div>
        <div class="field-form field-commands">
          <button class="btn" id="field-forms" type="button">阵形</button><button class="btn" id="field-aid" type="button">援军</button>
          <button class="btn red" id="field-start" type="button">击鼓开阵</button>
        </div>
        <div class="field-fight field-commands" hidden>
          <button class="btn" id="field-orders" type="button">计 <small id="field-points"></small></button>
          <button class="btn" id="field-next" type="button">下一营</button>
          <button class="btn red" id="tend" type="button">结束本回合 <span></span></button>
        </div>
      </div>
      <div id="field-sheet" class="field-sheet-back" hidden><section role="dialog" aria-modal="true" aria-labelledby="field-sheet-title">
        <header><h2 id="field-sheet-title"></h2><button class="btn text" type="button" data-sheet-close>返回</button></header>
        <div id="field-sheet-body"></div><footer id="field-sheet-actions" hidden></footer>
      </section></div>
      <div id="field-duel" class="field-duel" role="dialog" aria-modal="true" aria-label="斗将" hidden>
        <section><h2>斗将</h2><div id="field-duel-bouts"></div>
        <div class="btns"><button class="btn red" data-duel="next">再斗一合</button>
          <button class="btn" data-duel="leave">收兵回阵</button><button class="btn red" data-duel="close">掩卷</button></div></section>
      </div>`, true);
    el.classList.add('large-field');
    const $ = selector => el.querySelector(selector);
    const cv = $('#tcv'), g = cv.getContext('2d'), mini = $('#field-mini'), mg = mini.getContext('2d');
    const layer = document.createElement('canvas'), miniLayer = document.createElement('canvas');
    let gridLines = lineSetting;
    const view = { w: 0, h: 0, fit: 1, zoom: 1, x: 0, y: 0, dpr: 1 };
    const floats = [];
    let selected = null, reach = new Map(), reachOutline = null, targets = new Set(), frame = 0, gameOver = false, lastRound = 0;
    let touch = null, tap = null, press = 0, terrainKey = '', shownForm = 'command', aimed = null;
    let replay = null, preview = null, endConfirm = 0, endTimer = 0, lastMover = null, latest = '';
    let threatFocus = null, showThreats = false, orderTab = 'tactic', sheetOrigin = null;
    const threatCache = new Map();
    const pointers = new Map();
    const scale = () => view.fit * view.zoom;
    const minZoom = () => 44 / (FR * Math.sqrt(3) * view.fit);
    const visible = st.onField;
    const enemyUnit = u => u.side !== me && !u.wagon;
    const look = (x, y, zoom) => {
      view.zoom = clamp(zoom, 1, Math.max(9, minZoom() * 1.8));
      view.x = view.w / 2 - x * scale();
      view.y = view.h / 2 - y * scale();
      constrain();
    };
    function constrain() {
      const s = scale();
      view.x = FW * s < view.w ? (view.w - FW * s) / 2 : clamp(view.x, view.w - FW * s, 0);
      view.y = FH * s < view.h ? (view.h - FH * s) / 2 : clamp(view.y, view.h - FH * s, 0);
      cv.dataset.zoom = view.zoom.toFixed(3);
      redraw();
    }
    function redraw() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function reset() { look(FW / 2, FH / 2, 1); }
    function zoom(x, y, multiplier) {
      const old = scale(), wx = (x - view.x) / old, wy = (y - view.y) / old;
      view.zoom = clamp(view.zoom * multiplier, 1, Math.max(9, minZoom() * 1.8));
      view.x = x - wx * scale(); view.y = y - wy * scale();
      constrain();
    }
    function paintUnit(u, compact) {
      const [x, y] = unitPoint(u), color = GAME.fac(u.f).color;
      if (u.wagon) {
        INKART.wash(g, x, y, 12, 9, '125,95,22', .30);
        g.fillStyle = paint.faint; g.fillRect(x - 8, y - 5, 12, 8);
        g.strokeStyle = paint.ink; g.lineWidth = 1.1;
        g.beginPath(); g.arc(x - 5, y + 4, 3.1, 0, 2 * Math.PI); g.stroke();
        g.beginPath(); g.arc(x + 2, y + 4, 3.1, 0, 2 * Math.PI); g.stroke();
        INKART.brush(g, [[x + 4, y], [x + 9, y + 1], [x + 12, y - 2]], 0.9, 1.5, paint.ink);
      } else {
        const acted = st.started && u.side === me && u.done;
        g.save();
        if (acted) g.globalAlpha *= .60;
        UNITART.token(g, u.f, u.t, x, y, FR * 0.64, { flip: u.side === 1, sel: u.id === selected?.id });
        g.restore();
        if (st.started && u.side === me && (u.done || u.moved)) {
          g.strokeStyle = paint.ink; g.lineWidth = 1.35; g.beginPath();
          if (acted) { g.moveTo(x + 2, y + 7); g.lineTo(x + 5, y + 10); g.lineTo(x + 10, y + 3); }
          else g.arc(x, y, FR * .83, Math.PI, Math.PI * 2);
          g.stroke();
        }
        if (u.side !== me && u.side === 1 && (replay ? u.guard : st.holding(u))) {
          g.fillStyle = paint.paper; g.strokeStyle = paint.red; g.lineWidth = .8;
          g.fillRect(x - 16, y - 15, 13, 13); g.strokeRect(x - 16, y - 15, 13, 13);
          g.fillStyle = paint.red; g.textAlign = 'center'; g.font = '10px "WenKai", serif'; g.fillText('守', x - 9.5, y - 5);
        }
        g.save();
        g.strokeStyle = u.routed || u.morale < 45 ? paint.red : 'rgba(107,95,79,.60)';
        g.lineWidth = u.routed ? 1.45 : .9;
        if (u.routed) g.setLineDash([2.8, 2.2]);
        g.beginPath(); g.arc(x, y, FR * .75, 0, Math.PI * 2); g.stroke();
        g.restore();
        g.fillStyle = color; g.fillRect(x - 4, y + 7, 8, 2.6);
        if (u.decoy && u.side === me) {
          INKART.brush(g, [[x + 6, y + 4], [x + 6, y - 15], [x + 17, y - 11], [x + 6, y - 7]], 1.2, 1.4, paint.gold);
        }
      }
      const flag = replay ? u.banner : st.flag(u);
      if (flag) {
        INKART.brush(g, [[x + 6, y + 6], [x + 6, y - 18]], .75, .95, paint.ink);
        g.fillStyle = color;
        g.beginPath(); g.moveTo(x + 6, y - 18); g.quadraticCurveTo(x + 10, y - 21, x + 20, y - 17);
        g.lineTo(x + 18, y - 4); g.quadraticCurveTo(x + 13, y - 7, x + 6, y - 6); g.closePath(); g.fill();
        if (!compact) {
          g.font = '12px "WenKai", serif'; g.textAlign = 'center'; g.fillStyle = paint.paper;
          const first = /^(完颜|耶律|慕容|诸葛|欧阳|司马|上官|独孤|拓跋|长孙)/u.exec(flag.name)?.[0] || flag.name[0];
          g.fillText(first, x + 12, y - 8, 13);
        }
      }
    }
    function paintNumbers(units, s, dpr) {
      const radius = FR * 0.64 * s, boxes = [], glyph = 6.8;
      const tokens = units.map(u => {
        const [x, y] = unitPoint(u);
        return { u, x: x * s + view.x, y: y * s + view.y };
      });
      const order = tokens.filter(o => o.x + radius >= 0 && o.x - radius <= view.w &&
        o.y + radius >= 0 && o.y - radius <= view.h).sort((a, b) => a.y - b.y || a.x - b.x);
      const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const coversToken = (box, p) => {
        const dx = p.x - clamp(p.x, box.left, box.right), dy = p.y - clamp(p.y, box.top, box.bottom);
        return dx * dx + dy * dy < (radius - 1) ** 2;
      };
      g.save();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = '11.5px "WenKai", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let numbers = 0, wagons = 0;
      for (const { u, x, y } of order) {
        const value = u.wagon ? '辎重' : String(Math.round(u.hp * 5)), h = 14;
        const w = (u.wagon ? g.measureText(value).width : glyph * value.length) + 5;
        const trialAt = (cx, top) => {
          const left = clamp(cx - w / 2, 0, view.w - w);
          top = clamp(top, 0, view.h - h);
          return { left, right: left + w, top, bottom: top + h };
        };
        const vacant = trial => !boxes.some(other => intersects(trial, other));
        const clear = trial => vacant(trial) && !order.some(p => coversToken(trial, p));
        const dx = radius + w * .35, bottom = y + radius * .55, top = y - radius - h - 1;
        const signs = [trialAt(x + dx, bottom), trialAt(x - dx, bottom), trialAt(x, top)];
        let box = signs.find(clear);
        if (!box) {
          const step = 6, max = Math.max(view.w, view.h) + step;
          let spare;
          for (let offset = step; offset < max && !box; offset += step) {
            for (let k = -offset; k <= offset && !box; k += step) {
              for (const trial of [trialAt(x + k, y + offset), trialAt(x + k, y - offset),
                trialAt(x + offset, y + k), trialAt(x - offset, y + k)]) {
                if (clear(trial)) { box = trial; break; }
                if (!spare && vacant(trial)) spare = trial;
              }
            }
            if (offset >= radius + 2 * h && spare) box ||= spare;
          }
          box ||= spare || signs[0];
        }
        boxes.push(box);
        if (u.wagon) wagons++;
        else numbers++;
        g.fillStyle = paint.paper; g.strokeStyle = 'rgba(107,95,79,.54)'; g.lineWidth = .65;
        g.beginPath(); g.roundRect(box.left, box.top, w, h, 2); g.fill(); g.stroke();
        g.fillStyle = paint.ink;
        const baseline = box.top + h / 2 + .5;
        if (u.wagon) g.fillText(value, box.left + w / 2, baseline);
        else for (let i = 0; i < value.length; i++) g.fillText(value[i], box.left + 2.5 + glyph * (i + .5), baseline);
      }
      cv.dataset.numberSigns = String(numbers);
      cv.dataset.wagonSigns = String(wagons);
      g.restore();
    }
    function paintWeather(dpr) {
      if (st.weather === 'clear') return;
      g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const random = INKART.rng(st.seed ^ 0x12a9c);
      if (st.weather === 'fog') for (let i = 0; i < 11; i++) {
        INKART.wash(g, random() * view.w, random() * view.h, 66 + random() * 150, 19 + random() * 32, '246,240,223', .55);
      }
      if (st.weather === 'rain') {
        g.strokeStyle = 'rgba(62,86,100,.25)'; g.lineWidth = 1.1;
        g.beginPath();
        const drift = -Math.sin(st.wind * Math.PI / 4) * 7 + 3;
        for (let i = 0; i < view.w * view.h / 2000; i++) {
          const x = random() * view.w, y = random() * view.h, len = 5 + random() * 13;
          g.moveTo(x, y); g.lineTo(x + drift, y + len);
        }
        g.stroke();
      }
      if (st.weather === 'snow') {
        g.fillStyle = 'rgba(204,213,208,.20)'; g.fillRect(0, 0, view.w, view.h);
        for (let i = 0; i < view.w * view.h / 1700; i++) {
          const x = random() * view.w, y = random() * view.h;
          g.fillStyle = 'rgba(107,95,79,.25)'; g.beginPath(); g.arc(x, y, 1 + random() * 1.6, 0, Math.PI * 2); g.fill();
          g.fillStyle = 'rgba(255,255,250,.85)'; g.beginPath(); g.arc(x, y - .7, 1.25, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
    }
    function paintEvents() {
      const { brush, wash } = INKART;
      for (const i of st.flooded) wash(g, px(i), py(i), 22, 17, '50,99,125', .40);
      for (const i of st.fire.keys()) {
        const x = px(i), y = py(i);
        wash(g, x, y - 1, 23, 16, '168,48,42', .48);
        brush(g, [[x - 7, y + 4], [x - 5, y - 4], [x, y - 1], [x + 2, y - 12], [x + 7, y - 4], [x + 10, y + 4]],
          2.2, 2.8, 'rgba(168,48,42,.79)');
        brush(g, [[x + 2, y - 14], [x + 5, y - 18], [x + 9, y - 20]], 2, 4, 'rgba(80,59,45,.24)');
      }
      for (const [i, ladder] of st.ladders) {
        const x = px(i), y = py(i);
        g.save(); g.translate(x, y); g.rotate(-.5);
        g.strokeStyle = ladder.ready <= st.round ? paint.gold : paint.faint; g.lineWidth = 1.5;
        g.beginPath();
        for (const xx of [-5, 5]) { g.moveTo(xx, -13); g.lineTo(xx, 14); }
        for (let yy = -10; yy <= 11; yy += 5) { g.moveTo(-5, yy); g.lineTo(5, yy); }
        g.stroke(); g.restore();
      }
    }
    function paintFloats(now, s, dpr, visibleUnits) {
      const pending = replay ? replay.events : st.events;
      while (pending.length) {
        const item = pending.shift();
        if (!item.amount) continue;
        if (item.order) {
          const previous = floats.findIndex(f => f.order && f.pos === item.pos);
          if (previous >= 0) floats.splice(previous, 1);
        }
        floats.push({ ...item, since: now, duration: item.order ? 1350 : item.replayDuration || 1200 });
      }
      for (let i = floats.length - 1; i >= 0; i--) {
        if (now - floats[i].since >= floats[i].duration) floats.splice(i, 1);
      }
      const visibleOrder = floats.findLast(item => item.order);
      cv.dataset.orderFloat = visibleOrder?.amount || '';
      cv.dataset.damageFloats = floats.filter(item => !item.order).map(item => item.amount).join(',');
      g.save();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = paint.red; g.strokeStyle = paint.paper;
      g.lineWidth = 3; g.lineJoin = 'round';
      for (const item of floats) {
        const p = (now - item.since) / item.duration;
        const x = px(item.pos) * s + view.x, y = py(item.pos) * s + view.y;
        const fontSize = 15, lines = [''];
        g.font = 'bold ' + fontSize + 'px "WenKai", serif';
        for (const ch of String(item.amount)) {
          const line = lines.length - 1;
          if (g.measureText(lines[line] + ch).width > view.w - 20) lines.push(ch);
          else lines[line] += ch;
        }
        const half = Math.max(...lines.map(line => g.measureText(line).width)) / 2 + 6;
        const left = clamp(x, half, view.w - half);
        let bottom = y - FR * .77 * s - 7 - 13 * p;
        if (item.order) {
          const radius = FR * .81 * s, textHeight = lines.length * (fontSize + 3);
          const neighbors = visibleUnits.filter(u => Math.abs(px(u.pos) * s + view.x - left) < half + radius)
            .map(u => py(u.pos) * s + view.y).sort((a, b) => b - a);
          for (const cy of neighbors) {
            if (bottom + 3 > cy - radius && bottom - textHeight < cy + radius) bottom = cy - radius - 7;
          }
        }
        g.globalAlpha = Math.min(1, (1 - p) * 2.3);
        lines.forEach((line, i) => {
          const top = bottom - (lines.length - i - 1) * (fontSize + 3);
          g.strokeText(line, left, top); g.fillText(line, left, top);
        });
      }
      g.restore();
    }
    function draw(now) {
      frame = 0;
      if (!cv.isConnected || !view.w) return;
      const dpr = view.dpr, s = scale(), key = dpr + ':' + st.terrain.join(',');
      if (terrainKey !== key) {
        const stamp = performance.now();
        drawTerrain(layer, st.terrain, st.grid, dpr, gridLines);
        cv.dataset.terrainMs = (performance.now() - stamp).toFixed(2);
        miniLayer.width = mini.width; miniLayer.height = mini.height;
        miniLayer.getContext('2d').drawImage(layer, 0, 0, miniLayer.width, miniLayer.height);
        terrainKey = key;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = paint.paper; g.fillRect(0, 0, view.w, view.h);
      g.setTransform(s * dpr, 0, 0, s * dpr, view.x * dpr, view.y * dpr);
      g.drawImage(layer, 0, 0, FW, FH);
      paintWeather(dpr);
      paintEvents();
      if (!replay) paintThreats();
      if (!st.started) for (const side of [0, 1]) for (const i of st.zones[side]) {
        const x = px(i), y = py(i);
        g.strokeStyle = side === me ? paint.red : paint.faint; g.globalAlpha = 0.28;
        g.beginPath(); g.moveTo(x - 7, y + 5); g.lineTo(x + 7, y - 5); g.stroke(); g.globalAlpha = 1;
      }
      if (!replay && !aimed && reachOutline) {
        for (const i of reach.keys()) INKART.wash(g, px(i), py(i), 13, 14, '63,102,54', .60);
        g.strokeStyle = paint.pine; g.lineWidth = 1.5 / s; g.stroke(reachOutline);
      }
      if (!replay && !aimed) for (const i of targets) {
        g.strokeStyle = paint.red; g.lineWidth = Math.max(1.4, 2 / s);
        g.beginPath(); g.arc(px(i), py(i), 12, 0, 2 * Math.PI); g.stroke();
      }
      if (aimed) for (const i of aimed.cells) {
        const points = HEX_POINTS[i], x = px(i), y = py(i);
        g.beginPath();
        for (const [hx, hy] of points) g.lineTo(x + (hx - x) * .92, y + (hy - y) * .92);
        g.closePath();
        g.fillStyle = 'rgba(166,65,57,.15)'; g.fill();
        g.strokeStyle = 'rgba(166,65,57,.77)'; g.lineWidth = Math.max(1.25 / s, .85); g.stroke();
      }
      for (const force of st.forces[me].slice(1).concat(st.forces[1 - me].slice(1))) {
        if (force.announced) continue;
        const i = st.marker(force);
        if (i == null) continue;
        const x = px(i), y = py(i), dx = (FW / 2 - x) / FW, dy = (FH / 2 - y) / FH, len = Math.hypot(dx, dy);
        const ex = dx * 21 / len, ey = dy * 21 / len;
        INKART.brush(g, [[x, y], [x + ex, y + ey]], 1.3, 2.1, paint.ink);
        INKART.brush(g, [[x + ex * .62 - ey * .28, y + ey * .62 + ex * .28], [x + ex, y + ey],
          [x + ex * .62 + ey * .28, y + ey * .62 - ex * .28]], 0.8, 1.45, paint.ink);
        g.fillStyle = paint.ink; g.strokeStyle = paint.paper; g.lineWidth = 2;
        g.font = Math.max(12, 12 / s) + 'px "WenKai", serif';
        g.textAlign = 'center'; g.strokeText('第' + force.arrival + '回', x + ex * 1.65, y + ey * 1.65 + 9);
        g.fillText('第' + force.arrival + '回', x + ex * 1.65, y + ey * 1.65 + 9);
      }
      if (st.city && s >= 1.2) {
        g.font = Math.max(8, 12 / s) + 'px "WenKai", serif';
        g.textAlign = 'center'; g.fillStyle = paint.ink; g.strokeStyle = paint.paper; g.lineWidth = 2;
        for (const i of [st.grid.hall, ...st.grid.gates]) {
          if (i !== st.grid.hall && st.terrain[i] !== 'gate') continue;
          const name = i === st.grid.hall ? '府衙' : '城门';
          g.strokeText(name, px(i), py(i) + 11); g.fillText(name, px(i), py(i) + 11);
        }
      }
      const visibleUnits = replay ? replay.units : st.units.concat(st.decoys).filter(visible);
      for (const u of visibleUnits) {
        const effect = replay?.effects.get(u.id);
        if (effect?.opacity === 0) continue;
        g.save();
        if (effect?.opacity != null) g.globalAlpha = effect.opacity;
        paintUnit(u, s < 1);
        if (effect?.flash) {
          const [x, y] = unitPoint(u);
          INKART.wash(g, x, y, 16, 16, '251,239,195', effect.flash);
        }
        g.restore();
      }
      paintShot();
      paintNumbers(visibleUnits.filter(u => replay?.effects.get(u.id)?.opacity == null), s, dpr);
      paintFloats(now, s, dpr, visibleUnits);
      mg.setTransform(1, 0, 0, 1, 0, 0);
      mg.drawImage(miniLayer, 0, 0);
      const mw = mini.width / FW, mh = mini.height / FH;
      for (const u of visibleUnits) {
        mg.fillStyle = GAME.fac(u.f).color; mg.beginPath();
        mg.arc(px(u.pos) * mw, py(u.pos) * mh, 2.8, 0, 2 * Math.PI); mg.fill();
      }
      mg.strokeStyle = paint.ink; mg.lineWidth = 1.5;
      mg.strokeRect(-view.x * mw / s, -view.y * mh / s, view.w * mw / s, view.h * mh / s);
      if (floats.length) redraw();
    }
    function size() {
      const previousLayout = cv.dataset.layout;
      const rect = cv.parentElement.getBoundingClientRect();
      const first = view.w === 0, cx = (view.w / 2 - view.x) / scale(), cy = (view.h / 2 - view.y) / scale();
      view.w = rect.width; view.h = rect.height; view.dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      cv.width = Math.ceil(view.w * view.dpr); cv.height = Math.ceil(view.h * view.dpr);
      const m = mini.getBoundingClientRect();
      const mw = Math.max(1, Math.floor(m.width * view.dpr)), mh = Math.max(1, Math.floor(m.height * view.dpr));
      if (mini.width !== mw || mini.height !== mh) {
        mini.width = mw; mini.height = mh;
        miniLayer.width = mw; miniLayer.height = mh;
        if (layer.width) miniLayer.getContext('2d').drawImage(layer, 0, 0, mw, mh);
      }
      view.fit = Math.max(0.01, Math.min(view.w / FW, view.h / FH));
      const portrait = innerWidth < innerHeight;
      cv.dataset.layout = portrait ? 'portrait' : 'landscape';
      if (first && (portrait || st.city)) {
        const own = st.units.filter(u => visible(u) && u.side === me).map(u => u.pos);
        if (!own.length) own.push(st.city ? st.grid.hall : FIELD.CENTER);
        const focus = cells => {
          const points = cells.map(i => [px(i), py(i)]);
          const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
          const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
          const fit = Math.min(view.w / (right - left + 66), view.h / (bottom - top + 78));
          const zoom = Math.min(minZoom(), fit / view.fit);
          return { x: (left + right) / 2, y: (top + bottom) / 2, zoom };
        };
        let opening = focus(own);
        if (st.city) {
          if (me) opening = focus([...own, st.grid.hall]);
          else {
            const [x, y] = centre(own);
            const wall = st.grid.defense.reduce((best, i) =>
              (px(i) - x) ** 2 + (py(i) - y) ** 2 < (px(best) - x) ** 2 + (py(best) - y) ** 2 ? i : best);
            const joint = focus([...own, wall]);
            // 宽卷兼收城角；窄幅先留足我军各营，只在能看清时纳入城角。
            if (joint.zoom * view.fit * FR * Math.sqrt(3) >= 30) opening = joint;
          }
        }
        look(opening.x, opening.y, opening.zoom);
      } else if (first) reset();
      else look(cx, cy, view.zoom);
      if (previousLayout && previousLayout !== cv.dataset.layout) update(threatFocus || selected);
    }
    boardResize = new ResizeObserver(size);
    boardResize.observe(cv.parentElement);
    size();
    const onMap = e => {
      const r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    function cellAt(p) {
      const wx = (p.x - view.x) / scale(), wy = (p.y - view.y) / scale();
      let nearest = -1, best = FR * FR * 1.15;
      for (const i of FIELD.CELLS) {
        const d = (px(i) - wx) ** 2 + (py(i) - wy) ** 2;
        if (d < best) { nearest = i; best = d; }
      }
      return nearest;
    }
    function touchMetrics() {
      const [a, b] = pointers.values();
      return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(b.x - a.x, b.y - a.y) } :
        { x: a.x, y: a.y, span: 0 };
    }
    cv.tabIndex = -1;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.onpointerdown = e => {
      if (e.button > 0 || gameOver) return;
      if (replay) { finishReplay(); return; }
      cv.focus({ preventScroll: true });
      dismissMenu();
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, onMap(e));
      const p = touchMetrics();
      touch = { ...p, ox: p.x, oy: p.y, moved: pointers.size > 1 || touch?.moved };
      if (e.pointerType === 'touch') {
        const unit = st.at(cellAt(p));
        clearTimeout(press);
        if (unit?.side !== me && !unit?.wagon && unit && pointers.size === 1) press = setTimeout(() => {
          if (touch && !touch.moved) {
            touch.moved = true;
            threatFocus = unit; update(unit);
          }
        }, 450);
      }
    };
    cv.onpointermove = e => {
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse' && !replay && st.started) {
          const u = st.at(cellAt(onMap(e)));
          const foe = u && enemyUnit(u) ? u : null;
          if (threatFocus !== foe) { threatFocus = foe; update(foe || selected); }
        }
        return;
      }
      pointers.set(e.pointerId, onMap(e));
      const p = touchMetrics(), shift = Math.hypot(p.x - touch.ox, p.y - touch.oy);
      if (touch.span && p.span) zoom(touch.x, touch.y, p.span / touch.span);
      if (touch.moved || shift > 5) {
        clearTimeout(press); touch.moved = true;
        view.x += p.x - touch.x; view.y += p.y - touch.y; constrain();
      }
      Object.assign(touch, p);
    };
    cv.onpointerleave = e => {
      if (e.pointerType === 'mouse' && !pointers.size && threatFocus) { threatFocus = null; update(); }
    };
    function pointerEnd(e, cancel) {
      clearTimeout(press);
      if (!pointers.has(e.pointerId)) return;
      const p = onMap(e), moved = touch.moved;
      pointers.delete(e.pointerId);
      if (pointers.size) { const m = touchMetrics(); touch = { ...m, ox: m.x, oy: m.y, moved: true }; return; }
      touch = null;
      if (moved || cancel) return;
      const previous = tap, acted = tapBoard(p);
      tap = acted ? null : { ...p, time: performance.now() };
      if (!acted && previous && tap.time - previous.time < 290 && Math.hypot(p.x - previous.x, p.y - previous.y) < 24) reset();
    }
    cv.onpointerup = e => pointerEnd(e, false);
    cv.onpointercancel = e => pointerEnd(e, true);
    cv.ondblclick = () => { if (!replay) reset(); };
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      if (!replay) { const p = onMap(e); zoom(p.x, p.y, Math.exp(-e.deltaY * .002)); }
    }, { passive: false });
    mini.onclick = e => {
      if (replay) { finishReplay(); return; }
      const r = mini.getBoundingClientRect();
      look((e.clientX - r.left) / r.width * FW, (e.clientY - r.top) / r.height * FH, Math.max(minZoom(), view.zoom));
    };
    $('.field-overview').onclick = reset;
    const isMobileField = () => matchMedia('(orientation: portrait) and (max-width: 600px)').matches;
    const unitLabel = u => u.wagon ? '辎重' : unitName(u.f, u.t);
    const pad = '<button type="button" class="btn" data-sheet-close>返回</button>';
    function dismissMenu() {
      $('#field-menu').hidden = true;
      $('#field-more').setAttribute('aria-expanded', 'false');
    }
    function closeSheet(focus = true) {
      $('#field-sheet').hidden = true;
      if (focus) (sheetOrigin?.isConnected ? sheetOrigin : cv).focus({ preventScroll: true });
    }
    function openSheet(title, body, actions = '') {
      sheetOrigin = document.activeElement;
      dismissMenu();
      $('#field-sheet-title').textContent = title;
      $('#field-sheet-body').innerHTML = body;
      const footer = $('#field-sheet-actions');
      footer.innerHTML = actions;
      footer.hidden = !actions;
      $('#field-sheet').hidden = false;
      for (const button of $('#field-sheet').querySelectorAll('[data-sheet-close]')) button.onclick = () => closeSheet();
      $('#field-sheet').querySelector('[data-sheet-close]').focus();
    }
    $('#field-sheet').onclick = e => { if (e.target.id === 'field-sheet') closeSheet(); };
    function clearAim() { aimed = null; $('#field-aim').hidden = true; redraw(); }
    function clearPreview() { preview = null; $('#field-preview').hidden = true; redraw(); }
    function setAim(label, cells, action) {
      if (!cells.length) return;
      clearPreview();
      closeSheet(false);
      aimed = { cells, action };
      $('#field-aim span').textContent = label;
      $('#field-aim').hidden = false;
      redraw();
    }
    $('#field-aim button').onclick = clearAim;
    function issueOrder(i, action) {
      if (i == null || replay) return false;
      closeSheet(false);
      look(px(i), py(i), Math.max(minZoom(), view.zoom));
      return action();
    }
    function orderPanels(panel) {
      const tabs = panel.querySelector('.field-order-tabs'), pane = panel.querySelector('.field-action-list');
      tabs.innerHTML = [['tactic','计策'], ['skill','战技']].map(([id, label]) =>
        `<button class="btn text" type="button" data-field-tab="${id}" aria-pressed="${orderTab === id}">${label}</button>`).join('');
      tabs.onclick = e => {
        const tab = e.target.closest('[data-field-tab]');
        if (tab) { orderTab = tab.dataset.fieldTab; orderPanels(panel); }
      };
      const own = st.orders[me];
      if (orderTab === 'tactic') {
        const actions = Object.entries(DATA.FIELD_STRATAGEMS).map(([id, spec]) =>
          ({ id, spec, cells: [...st.tacticTargets(me, id).keys()] }));
        pane.innerHTML = actions.map(({ id, spec, cells }) => {
          const why = own.points < 1 ? '计点不足' : own.used >= 2 ? '本回用计已足' :
            spec.once && own.once.has(id) ? '本战已用' : '此时无可施计之处';
          return `<button class="btn" type="button" data-field-tactic="${id}" ${cells.length ? '' : 'disabled'}>
            <b>${esc(spec.name)}</b><span>${esc(spec.text)}</span>
            <small>${cells.length ? '约 ' + Math.round(st.tacticChance(me, id) * 100) + '% 可成' : why}</small></button>`;
        }).join('');
        pane.onclick = e => {
          const chose = e.target.closest('[data-field-tactic]');
          const action = actions.find(row => row.id === chose?.dataset.fieldTactic);
          if (!action?.cells.length || st.phase !== me || replay) return;
          const { id, spec, cells } = action;
          if (spec.aim) setAim('择地施行' + spec.name, cells, i => issueOrder(i, () => st.cast(me, id, i)));
          else if (issueOrder(cells[0], () => st.cast(me, id))) { lastMover = null; update(); finished(); }
        };
      } else {
        const skills = st.skills(me);
        pane.innerHTML = skills.length ? skills.map(({ id, name, text, g, used, available }) =>
          `<button class="btn" type="button" data-field-skill="${esc(id)}" ${available ? '' : 'disabled'}>
          <b>${esc(name)} · ${esc(g.name)}</b><span>${esc(text)}</span>${available ? '' : '<small>' +
          (used ? '本战已用' : '将旗未近，或缺可用之地') + '</small>'}</button>`).join('') :
          '<p class="note">阵中暂无可发战技的将领。</p>';
        pane.onclick = e => {
          const choice = e.target.closest('[data-field-skill]');
          const skill = skills.find(row => row.id === choice?.dataset.fieldSkill);
          if (!skill?.available || st.phase !== me || replay) return;
          if (skill.gates.length) setAim('择门攻取', skill.gates, i => issueOrder(i, () => st.useSkill(me, skill.id, i)));
          else if (issueOrder(skill.holder.pos, () => st.useSkill(me, skill.id))) { lastMover = null; update(); finished(); }
        };
      }
    }
    function showOrders(tab = 'tactic') {
      orderTab = tab;
      openSheet('计策与战技', '<div class="field-order-tabs"></div><div class="field-action-list"></div>');
      orderPanels($('#field-sheet-body'));
    }
    function showLog() {
      const rows = latest ? [latest, ...st.history.slice().reverse()] : st.history.slice().reverse();
      openSheet('战况记录', rows.length ? '<ol class="field-log-book">' + rows.map(line => '<li>' + esc(line) + '</li>').join('') + '</ol>' :
        '<p class="note">尚无战况。</p>');
    }
    function moreMenu() {
      const menu = $('#field-menu'), show = menu.hidden;
      if (!show) { dismissMenu(); return; }
      const action = (id, title) => `<button class="btn text" type="button" data-field-more="${id}">${title}</button>`;
      menu.innerHTML = (st.started ? action('auto', '全军自动') +
        (me === 1 && st.city ? '' : action('retreat', '鸣金撤退')) + action('log', '战况记录') +
        `<button class="btn text" type="button" data-field-more="threat" aria-pressed="${showThreats}">敌威 ${showThreats ? '显' : '隐'}</button>` : '') +
        `<button class="btn text" type="button" data-field-more="grid" aria-pressed="${gridLines}">显格线 ${gridLines ? '已显' : '已隐'}</button>` +
        action('help', '战场说明') + `<span class="field-speed-label">临阵动画</span><div class="field-speeds" role="group" aria-label="临阵动画">${
          UI.fieldSpeeds.map(([speed, label]) => `<button class="btn text" type="button" data-field-speed="${speed}" aria-pressed="${speed === UI.fieldSpeed()}">${label}</button>`).join('')}</div>`;
      menu.hidden = false;
      $('#field-more').setAttribute('aria-expanded', 'true');
    }
    $('#field-more').onclick = moreMenu;
    $('#field-menu').onclick = e => {
      const speed = e.target.closest('[data-field-speed]');
      if (speed && !replay) {
        UI.fieldSpeed(+speed.dataset.fieldSpeed);
        for (const option of $('#field-menu').querySelectorAll('[data-field-speed]')) option.setAttribute('aria-pressed', option === speed);
        return;
      }
      const action = e.target.closest('[data-field-more]')?.dataset.fieldMore;
      if (!action || replay) return;
      if (action === 'auto' || action === 'retreat') confirmCommand(action);
      else if (action === 'log') showLog();
      else if (action === 'help') openSheet('战场说明', '<p>点选我营，再点可达之地行军。点敌营先看约折，再点同处即可出击。</p>' +
        '<p>尚有待令诸营时，三秒内两按结束本回合。</p><p>Enter 结束本回合，Tab 择下一营，Esc 罢选，Z 悔一步。布阵时按 1 至 5 可换阵，敌军行动时按空格或点战场可快进。</p>');
      else {
        if (action === 'grid') { gridLines = UI.fieldGrid(!gridLines); terrainKey = ''; }
        if (action === 'threat') showThreats = !showThreats;
        dismissMenu(); redraw();
      }
    };
    function confirmCommand(action) {
      const auto = action === 'auto';
      const text = auto ? '余下诸回合交由主将指挥，不能再收回。' :
        (me ? '撤出战场，此战记败，败军退往可守之地。' : '撤出战场，此战记败，军队退回原格。') +
        '已折兵马照计，士气受挫，阵中已擒之将仍从战果议定。';
      openSheet(auto ? '全军自动' : '鸣金撤退', '<p class="story">' + text + '</p>', pad +
        `<button class="btn red" type="button" id="field-confirm-command">${auto ? '交由主将' : '鸣金撤退'}</button>`);
      $('#field-confirm-command').onclick = () => {
        closeSheet(false); clearAim(); clearPreview();
        if (auto) st.auto();
        else st.retreat(me);
        selected = null; update(); finished();
      };
    }
    function formation(key) {
      if (st.started) return;
      shownForm = key;
      st.deploy(me, key);
      selected = null;
      closeSheet();
      update();
    }
    $('#field-forms').onclick = () => {
      openSheet('阵形', '<div class="field-forms">' + Object.entries(FIELD.forms).map(([key, name]) =>
        `<button class="btn" data-form="${key}" type="button" aria-pressed="${shownForm === key}">${name}</button>`).join('') + '</div>');
      for (const button of $('#field-sheet-body').querySelectorAll('[data-form]')) button.onclick = () => formation(button.dataset.form);
    };
    $('#field-aid').onclick = () => {
      const bearings = ['东', '东南', '西南', '西', '西北', '东北'];
      const rows = st.forces.flatMap((forces, side) => forces.slice(1).map(f =>
        `<li>${side === me ? '我方' : '敌方'} ${esc(f.title)}，第 ${f.arrival} 回自${bearings[f.direction]}入阵</li>`));
      openSheet('援军', rows.length ? '<ul>' + rows.join('') + '</ul>' : '<p class="note">此战无援军入阵。</p>');
    };
    function showDuel() {
      const dialog = $('#field-duel'), duel = st.duel;
      dialog.hidden = !duel;
      if (!duel) return;
      const officers = duel.generals.map(g => {
        const gear = slot => (g.items || []).map(id => DATA.ITEMS[id]).find(item => item?.slot === slot)?.name || '无';
        return `<div>${PORTRAIT.img(g, 48)}<b>${esc(g.name)} · 武 ${g.wu}</b>
          <small>兵器 ${esc(gear('weapon'))}</small><small>坐骑 ${esc(gear('mount'))}</small></div>`;
      });
      const rounds = duel.rounds.map((line, i) => `<li><b>第${'一二三四五'[i]}合</b> ${esc(line)}</li>`).join('');
      $('#field-duel-bouts').innerHTML = `<div class="field-duel-pair">${officers.join('')}</div>
        ${rounds ? '<ol>' + rounds + '</ol>' : !duel.conclusion ? '<p>两将出阵，勒马相望。</p>' : ''}
        ${duel.conclusion ? '<p>' + esc(duel.conclusion) + '</p>' : ''}`;
      $('[data-duel="next"]').hidden = $('[data-duel="leave"]').hidden = duel.done;
      $('[data-duel="close"]').hidden = !duel.done;
      $('[data-duel="' + (duel.done ? 'close' : 'next') + '"]').focus();
    }
    $('[data-duel="next"]').onclick = () => { st.duelRound(); update(); showDuel(); };
    $('[data-duel="leave"]').onclick = () => { st.duelRound(true); update(); showDuel(); };
    $('[data-duel="close"]').onclick = () => { st.dismissDuel(); showDuel(); update(); finished(); };
    function pendingUnits() {
      return st.alive(me).filter(u => !u.routed && (!u.done && (!u.moved || st.targets(u).length || st.works().some(i => st.gateable(u, i))) ||
        u.done && st.reach(u).size));
    }
    function nextUnit(from = selected, pan = true) {
      const units = pendingUnits();
      selected = units.find(u => u.id > (from?.id ?? -1)) || units[0] || null;
      threatFocus = null;
      clearPreview(); clearAim();
      if (selected && pan) look(px(selected.pos), py(selected.pos), Math.max(view.zoom, minZoom()));
      update();
    }
    function restoreMove() {
      if (!lastMover || replay || !st.undoMove(lastMover)) return;
      selected = lastMover; lastMover = null;
      clearPreview();
      look(px(selected.pos), py(selected.pos), view.zoom);
      update();
    }
    function selectedOrders() {
      const pane = $('#field-selected-actions');
      pane.replaceChildren();
      if (replay || st.phase !== me || st.over) return;
      const button = (name, id, action) => {
        const b = document.createElement('button');
        b.className = 'btn'; b.type = 'button'; b.textContent = name; b.dataset.fieldAction = id; b.onclick = action;
        pane.append(b);
      };
      if (lastMover && st.canUndo(lastMover)) button('悔一步', 'undo', restoreMove);
      if (!selected || selected.side !== me || selected.routed) return;
      const list = st.duelTargets(selected), walls = st.ladderTargets(selected);
      if (!selected.done || st.reach(selected).size) button('待命', 'wait', () => {
        const u = selected;
        if (st.wait(u)) { lastMover = null; afterAction(u); }
      });
      if (list.length) button('挑战', 'duel', () => setAim('择敌将挑战', list.map(u => u.pos), i => {
        if (!st.challenge(selected, st.at(i))) return false;
        showDuel(); return true;
      }));
      if (walls.length) button('架梯', 'ladder', () => setAim('择城垣架梯', walls, i => st.ladder(selected, i)));
      if (isMobileField() && st.flag(selected)) button('战技', 'skill', () => showOrders('skill'));
    }
    function roundLabel() {
      return !st.started ? '布阵' : (replay?.enemy || st.phase !== me ? '敌军行动' : '我军行动');
    }
    function update(inspect = selected) {
      const ready = st.started && !replay && st.phase === me && !st.over;
      reach = selected && ready ? st.reach(selected) : new Map();
      reachOutline = reach.size ? contours(reach.keys(), false, true) : null;
      targets = new Set();
      if (selected && ready && !selected.done && !selected.wagon && !selected.routed) {
        for (const u of st.targets(selected)) targets.add(u.pos);
        for (const i of st.works()) if (st.gateable(selected, i)) targets.add(i);
      }
      if (!replay) threatCache.clear();
      el.dataset.phase = !st.started ? 'formation' : st.over && !replay ? 'settled' : (ready || replay && !replay.enemy) ? 'player' : 'enemy';
      el.dataset.round = st.round;
      $('#tround').textContent = !st.started ? '布阵' : '第 ' + st.round + ' 回 / ' + st.maxR;
      $('#field-phase').textContent = roundLabel();
      const enemies = (replay ? replay.units : st.units.concat(st.decoys)).filter(u => enemyUnit(u) && visible(u)).length;
      $('#field-contact').textContent = st.over && !replay ? '' : (lastRound ? '第 ' + lastRound + ' 回已过 · ' : '') +
        (enemies ? '敌军 ' + enemies + ' 营' : '阵中无敌营');
      $('#field-weather').textContent = DATA.FIELD_SKIES[st.weather] + ' · ' + DATA.FIELD_WINDS[st.wind] + '风';
      $('#field-weather').dataset.weather = st.weather;
      for (const side of [0,1]) $('#m' + side).style.width = Math.min(st.morale[side], 100) + '%';
      const brief = $('#field-brief');
      $('#field-dispatch').hidden = !st.started;
      $('#field-skip').hidden = !replay;
      $('#field-fast').hidden = !replay?.accelerated;
      brief.disabled = !ready;
      brief.textContent = latest || st.log[0] || '战况记录';
      $('#field-more').disabled = !!replay || st.over;
      $('.field-overview').disabled = !!replay;
      $('.field-form').hidden = st.started;
      $('.field-fight').hidden = !st.started;
      $('#field-selected-actions').hidden = !ready;
      $('#field-inline').hidden = !st.started;
      $('#field-orders').disabled = !ready;
      $('#field-next').disabled = !ready;
      const count = ready ? pendingUnits().length : 0;
      const end = $('#tend');
      end.disabled = !ready;
      end.classList.toggle('field-all-issued', ready && count === 0);
      end.firstChild.nodeValue = endConfirm && count ? '尚有 ' + count + ' 营未动，再点结束 ' : '结束本回合 ';
      end.querySelector('span').textContent = endConfirm || !count ? '' : count;
      const order = st.orders[me];
      $('#field-points').textContent = order.points + '/' + order.max;
      const info = $('#tinfo');
      if (typeof inspect === 'number') {
        const t = st.terrain[inspect], ft = DATA.FIELD_TERRAIN[t];
        info.textContent = ft.name + (st.gates[inspect] > 0 ? ' · 门固 ' + Math.ceil(st.gates[inspect]) : '') +
          (ft.crossing ? ' · 半渡可击' : ft.high ? ' · 居高临下' : t === 'pass' ? ' · 隘口易守' : '');
      } else if (inspect && visible(inspect)) {
        const t = st.terrain[inspect.pos], ft = DATA.FIELD_TERRAIN[t], flag = st.flag(inspect);
        const defense = inspect.wagon ? 0 : Math.round((ft.units[DATA.TERRAIN_COMBAT.groups[inspect.t]]?.defense - 1) * 100);
        info.textContent = unitLabel(inspect) + ' · 兵 ' + Math.round(inspect.hp * 5) +
          (inspect.wagon || inspect.decoy ? '' : ' · 士气 ' + Math.round(inspect.morale) + (inspect.routed ? ' · 溃退' : '')) +
          ' · ' + ft.name + (defense ? ' 守' + (defense > 0 ? '+' : '−') + Math.abs(defense) + '%' : '') +
          (flag ? ' · 将旗 ' + flag.name : '');
        if (inspect.side !== me && st.holding(inspect)) {
          const ours = st.alive(me);
          const guard = ours.some(u => FIELD.dist(u.pos, inspect.pos) === 1) ? '短兵相接，固守不退' :
            ours.some(u => guardRange(inspect).attack.has(u.pos)) ? '据阵固守' : '据守待战，敌未近不出';
          info.textContent += ' · ' + guard;
        }
      } else info.textContent = !st.started ? '点选我军一营，择地列阵' : '点选我军一营';
      $('#tlog').textContent = [latest, ...st.log].filter(Boolean).join('\n');
      const flags = $('#field-flags');
      flags.replaceChildren();
      if (!st.started && selected && !selected.wagon) {
        for (const [id, general] of [[0, selected.force.chief], [1, selected.force.deputy]]) {
          if (!general) continue;
          const button = document.createElement('button');
          button.className = 'btn'; button.type = 'button';
          button.textContent = '设为' + (id ? '副将' : '主将') + '坐镇';
          button.onclick = () => { st.assignFlag(selected, !!id); update(); };
          flags.appendChild(button);
        }
      }
      selectedOrders();
      if (ready && !isMobileField()) orderPanels($('#field-inline'));
      if (!ready) for (const button of $('#field-inline').querySelectorAll('button')) button.disabled = true;
      redraw();
    }
    function afterAction(u) {
      latest = st.log[0] || latest;
      if (finished()) return;
      if (UI.fieldSettings().autoNext && !pendingUnits().includes(u)) nextUnit(u);
      else update();
    }
    function showPreview(i, u) {
      const estimate = u && u.side !== me ? st.previewStrike(selected, u) : null;
      if (u && !estimate) return false;
      preview = { i, u, attacker: selected };
      const pane = $('#field-preview');
      const range = values => values[0] === values[1] ? String(values[0]) : values.join('–');
      const modifiers = estimate?.terrain.map(({ type, percent }) =>
        (type === 'high' ? '居高' : DATA.FIELD_TERRAIN[type].crossing ? '半渡' : DATA.FIELD_TERRAIN[type].name + '守') +
        ' ' + (percent < 0 ? '−' : '+') + Math.abs(percent) + '%') || [];
      pane.innerHTML = estimate ? `<div><b>${esc(unitLabel(u))}</b>
        <span>敌约折 ${range(estimate.enemy)} · 我约折 ${range(estimate.own)}</span>
        <small>${[estimate.counter > 0 ? '克' : estimate.counter < 0 ? '畏' : '平', ...modifiers,
          estimate.ambush ? '伏击首击' : '明阵交锋'].join(' · ')}</small></div><button class="btn" type="button">出击</button>` :
        '<div><b>攻打城垣</b><span>可损城防</span></div><button class="btn" type="button">出击</button>';
      pane.hidden = false;
      pane.querySelector('button').onclick = strikePreview;
      redraw();
      return true;
    }
    function strikePreview() {
      if (!preview || replay || st.phase !== me) return false;
      const { i, u, attacker } = preview;
      clearPreview();
      const trace = st.recordActions(() => u ? st.strike(attacker, u) : st.strikeGate(attacker, i));
      if (trace.value) { lastMover = null; play(trace, false, () => afterAction(attacker)); }
      return trace.value;
    }
    function tapBoard(p) {
      if (st.over || st.duel || replay) return false;
      const i = cellAt(p);
      if (i < 0) { clearPreview(); return false; }
      if (aimed) {
        if (!aimed.cells.includes(i)) { clearAim(); return false; }
        const { action } = aimed;
        clearAim();
        if (action(i)) { lastMover = null; update(i); if (!st.duel) finished(); }
        return true;
      }
      const u = st.at(i) || st.decoys.find(v => v.pos === i && visible(v));
      if (preview?.i === i) return strikePreview();
      clearPreview();
      if (!st.started) {
        if (selected && st.place(selected, i)) { update(selected); return true; }
        selected = u?.side === me && !u.wagon ? u : null;
        update(selected || i); return !!selected;
      }
      if (selected && st.phase === me) {
        if (targets.has(i)) return showPreview(i, u);
        if (reach.has(i)) {
          const mover = selected;
          const trace = st.recordActions(() => st.move(mover, i, true));
          if (trace.value) {
            lastMover = mover;
            play(trace, false, () => afterAction(mover));
            return true;
          }
        }
      }
      selected = u?.side === me && !u.wagon && !u.decoy && !u.routed ? u : null;
      threatFocus = u && enemyUnit(u) ? u : null;
      if (selected && view.zoom < minZoom()) look(px(selected.pos), py(selected.pos), minZoom());
      update(u && visible(u) ? u : i);
      return !!u;
    }
    function finished() {
      if (!st.over || gameOver || replay) return false;
      gameOver = true;
      const { winner, reason } = st.result;
      const win = (me === 0 && winner === 'att') || (me === 1 && winner === 'def');
      const text = reason === 'hall' ? '府衙已定，城池遂下。' :
        reason === 'annihilation' ? winner === 'none' ? '两军俱覆。' : win ? '敌阵兵尽，此战告捷。' : '我军阵中兵尽。' :
        winner === 'none' ? '两军相持，各自收兵。' :
        reason === 'supplies' ? '攻势已尽，守军固城。' :
        win ? '敌军阵脚大乱，鸣金退走。' : '我军阵线不支，鸣金收兵。';
      overlayEnd(text, win ? 'win' : winner === 'none' ? 'draw' : 'lose', () => {
        close(); done({ manual: st.result, plan: (planText ? planText + '；' : '') + '临阵指挥 · ' + text });
      });
      return true;
    }
    function banner(text) {
      const label = $('#field-banner');
      label.textContent = text;
      label.classList.remove('field-banner-run');
      void label.offsetWidth;
      label.classList.add('field-banner-run');
      return label;
    }
    function unitPoint(u) {
      const offset = replay?.effects.get(u.id);
      return [px(u.pos) + (offset?.x || 0), py(u.pos) + (offset?.y || 0)];
    }
    function paintShot() {
      if (!replay?.arrow) return;
      const { step, progress: f } = replay.arrow, x = px(step.from), y = py(step.from), dx = px(step.target) - x, dy = py(step.target) - y;
      INKART.brush(g, [[x + dx * Math.max(0, f - .26), y + dy * Math.max(0, f - .26)], [x + dx * f, y + dy * f]],
        1, 1.6, paint.red);
    }
    function guardRange(u) {
      if (!threatCache.has(u)) threatCache.set(u, st.threat(u));
      return threatCache.get(u);
    }
    function paintThreats() {
      if (!st.started || (!showThreats && !threatFocus)) return;
      if (showThreats) {
        const all = new Set(st.units.filter(u => enemyUnit(u) && visible(u) && !u.routed).flatMap(u => [...guardRange(u).attack]));
        g.strokeStyle = 'rgba(168,48,42,.29)'; g.lineWidth = 1;
        g.beginPath();
        for (const i of all) { g.moveTo(px(i) - 7, py(i) + 7); g.lineTo(px(i) + 7, py(i) - 7); }
        g.stroke();
      }
      if (!threatFocus || !visible(threatFocus)) return;
      const { moves, attack } = guardRange(threatFocus);
      for (const i of moves) INKART.wash(g, px(i), py(i), 13, 14, '168,48,42', .28);
      g.save(); g.setLineDash([3, 3]); g.lineWidth = 1; g.strokeStyle = 'rgba(168,48,42,.73)';
      for (const i of attack) { g.beginPath(); g.arc(px(i), py(i), 10, 0, Math.PI * 2); g.stroke(); }
      g.restore();
    }
    function finishReplay() {
      if (!replay) return;
      const animation = replay;
      replay = null;
      cancelAnimationFrame(animation.raf);
      if (!cv.isConnected) return;
      st.events.unshift(...animation.events, ...animation.unplayed);
      el.dataset.actionPlaybackMs = (performance.now() - animation.start).toFixed(1);
      if (animation.enemy) {
        el.dataset.playbackMs = el.dataset.actionPlaybackMs;
        el.dataset.animatedSteps = animation.played;
      }
      animation.done();
    }
    function playbackWaves(trace, enemy) {
      const engaged = new Set(trace.steps.filter(step => step.kind === 'strike').map(step => step.id));
      const waves = [];
      for (const step of trace.steps) {
        const distant = enemy && step.kind === 'move' && step.side !== me && !engaged.has(step.id) &&
          !step.after.some(u => u.side === me && !u.wagon && !u.decoy && FIELD.dist(u.pos, step.pos) === 1);
        const current = waves.at(-1);
        if (distant && current?.distant && current.steps.every(other => other.id !== step.id)) current.steps.push(step);
        else waves.push({ steps: [step], distant });
      }
      return waves;
    }
    function replayEntry(step, before) {
      if (step.kind === 'move') return { step, duration: clamp(180 * (step.route.length - 1), 360, 900) };
      const impact = step.shot ? 400 : 220, recover = 600;
      const counter = step.counterAt != null, returned = recover + 120;
      const survives = new Set(step.after.map(u => u.id));
      const fallen = before.filter(u => !survives.has(u.id));
      const duration = fallen.reduce((end, u) => Math.max(end, (u.id === step.id && counter ? returned : impact) + 400),
        recover + (counter ? 350 : 0));
      return { step, duration, impact, recover, counter, returned, fallen };
    }
    function paintReplayEntry(animation, entry, time) {
      const { step, duration, impact, recover, counter, returned, fallen } = entry;
      const emit = (key, events) => {
        if (entry[key]) return;
        entry[key] = true;
        for (const event of events) {
          animation.unplayed.delete(event);
          animation.events.push({ ...event, replayDuration: 1200 * animation.speed });
        }
        if (step.kind === 'strike') AUDIO.play('clash');
      };
      if (step.kind === 'move') {
        const progress = clamp(time / duration, 0, 1) * (step.route.length - 1);
        const i = Math.min(step.route.length - 2, Math.floor(progress));
        const [a, b] = [step.route[i], step.route[i + 1]], f = progress - i;
        animation.effects.set(step.id, { x: px(a) - px(step.route[0]) + (px(b) - px(a)) * f,
          y: py(a) - py(step.route[0]) + (py(b) - py(a)) * f });
        if (time >= duration) emit('hit', step.events);
        return;
      }
      const dx = px(step.target) - px(step.from), dy = py(step.target) - py(step.from);
      const write = (id, effect) => { if (id != null) animation.effects.set(id, { ...animation.effects.get(id), ...effect }); };
      const lunge = (id, p) => write(id, { x: dx * p, y: dy * p });
      const flash = (id, elapsed, span) => {
        if (elapsed < 0 || elapsed >= span) return;
        const f = 1 - elapsed / span;
        write(id, { x: Math.sin(elapsed / 12) * 3.4 * f, flash: f });
      };
      if (step.shot && time < impact) animation.arrow = { step, progress: clamp(time / impact, 0, 1) };
      if (!step.shot && time < recover) lunge(step.id, .5 * Math.min(1, time / impact, (recover - time) / 180));
      if (time >= impact) emit('hit', counter ? step.events.slice(0, step.counterAt) : step.events);
      flash(step.targetId, time - impact, 200);
      if (counter && time >= recover) {
        lunge(step.targetId, -.25 * Math.max(0, Math.min(1, (time - recover) / 120, (recover + 350 - time) / 150)));
        if (time >= returned) emit('reply', step.events.slice(step.counterAt));
        flash(step.id, time - returned, 140);
      }
      for (const u of fallen) {
        const since = u.id === step.id && counter ? returned : impact;
        if (time >= since) write(u.id, { opacity: clamp(1 - (time - since) / 400, 0, 1) });
      }
    }
    function play(trace, enemy, done, phaseBanner) {
      const speed = UI.fieldSettings().speed;
      const start = performance.now();
      const steps = trace.steps, waves = playbackWaves(trace, enemy);
      el.dataset.recordedSteps = steps.length;
      el.dataset.playbackWaves = waves.length;
      el.dataset.parallelMoves = Math.max(0, ...waves.map(wave => wave.distant ? wave.steps.length : 0));
      el.dataset.actionPlaybackMs = '0';
      delete el.dataset.fastAfterMs;
      if (!speed || !steps.length) {
        el.dataset.playbackMs = '0';
        el.dataset.animatedSteps = '0';
        if (enemy) {
          cv.classList.remove('field-snap');
          void cv.offsetWidth;
          cv.classList.add('field-snap');
        }
        done(); return;
      }
      const shownEvents = new Set(steps.flatMap(step => step.events));
      st.events = st.events.filter(event => !shownEvents.has(event));
      const animation = replay = { enemy, start, done, speed, units: trace.before, events: [],
        unplayed: enemy ? new Set() : shownEvents, effects: new Map(), played: 0, arrow: null };
      let index = 0, waveStart = 0, current = null;
      let clockStart = start, timelineOffset = 0, bannerEnd = Infinity;
      if (enemy && speed > .5) {
        const arm = () => { if (replay === animation) bannerEnd = performance.now(); };
        const fade = phaseBanner.getAnimations()[0];
        if (fade) fade.finished.then(arm, () => {});
        else arm();
      }
      function beginWave() {
        const wave = waves[index], step = wave.steps[0];
        const a = step.route?.[0] ?? step.from, b = step.route?.at(-1) ?? step.target;
        const [x, y] = centre([a, b]), s = scale();
        const inFrame = i => {
          const sx = view.x + px(i) * s, sy = view.y + py(i) * s;
          return sx >= 30 && sx <= view.w - 30 && sy >= 30 && sy <= view.h - 30;
        };
        const pan = wave.distant ? !wave.steps.some(move => inFrame(move.route[0]) || inFrame(move.pos)) : !inFrame(a) || !inFrame(b);
        const entries = wave.steps.map(item => replayEntry(item, animation.units));
        const sameCamp = wave.steps.length === 1 && waves[index + 1]?.steps[0].id === step.id;
        const duration = Math.max(...entries.map(e => e.duration));
        let pause = index + 1 < waves.length && !sameCamp ? 250 : 0;
        // 战果印章盖住战场前，末次交锋的折损仍按原长显示。
        if (st.over && index + 1 === waves.length && step.kind === 'strike' && step.events.some(event => event.amount < 0)) {
          const lastHit = entries[0].counter ? entries[0].returned : entries[0].impact;
          pause = Math.max(0, lastHit + 1200 - duration);
        }
        return { entries, pan, x: view.x, y: view.y, tx: view.w / 2 - x * s, ty: view.h / 2 - y * s,
          duration, pause };
      }
      update();
      function tick(now) {
        if (replay !== animation || !cv.isConnected) return;
        const threshold = bannerEnd + 8000;
        if (!animation.accelerated && now >= threshold) {
          const row = current ||= beginWave();
          const cutoff = (threshold - start) / speed;
          const actionEnd = waveStart + (row.pan ? 300 : 0) + row.duration;
          if (index + 1 < waves.length || cutoff < actionEnd) {
            // 保留越过八秒时的播放进度，镜头转场和进行中的动作不重来。
            timelineOffset = cutoff;
            clockStart = threshold;
            animation.speed = .5;
            animation.accelerated = true;
            el.dataset.fastAfterMs = (now - bannerEnd).toFixed(1);
            $('#field-fast').hidden = false;
          }
        }
        const elapsedTotal = timelineOffset + (now - clockStart) / animation.speed;
        animation.effects.clear(); animation.arrow = null;
        while (index < waves.length) {
          const row = current ||= beginWave(), cameraMs = row.pan ? 300 : 0, elapsed = elapsedTotal - waveStart;
          if (row.pan && !row.arrived) {
            const f = clamp(elapsed / cameraMs, 0, 1), q = f * f * (3 - 2 * f);
            view.x = row.x + (row.tx - row.x) * q;
            view.y = row.y + (row.ty - row.y) * q;
            constrain();
            row.arrived = f === 1;
          }
          const time = elapsed - cameraMs;
          if (time >= 0 && !row.complete) {
            for (const entry of row.entries) paintReplayEntry(animation, entry, time);
            if (time >= row.duration) {
              animation.units = waves[index].steps.at(-1).after;
              animation.played += row.entries.length;
              row.complete = true;
              animation.effects.clear(); animation.arrow = null;
            }
          }
          if (time < row.duration + row.pause) break;
          waveStart += cameraMs + row.duration + row.pause;
          index++; current = null;
        }
        if (index === waves.length) { finishReplay(); return; }
        redraw();
        animation.raf = requestAnimationFrame(tick);
      }
      animation.raf = requestAnimationFrame(tick);
    }
    function enemyTurn(transition) {
      const since = performance.now();
      transition();
      if (st.over || st.phase === me) {
        if (!finished()) { banner('第 ' + st.round + ' 回 · 我军行动'); update(); }
        return;
      }
      const trace = st.recordActions(() => st.aiPhase(st.phase));
      const phaseBanner = banner('敌军行动');
      play(trace, true, () => {
        const moving = new Set(trace.steps.filter(step => step.side !== me && step.kind === 'move').map(step => step.id));
        const strikes = trace.steps.filter(step => step.side !== me && step.kind === 'strike').length;
        const hp = units => units.reduce((sum, u) => sum + (u.side === me && !u.wagon && !u.decoy ? u.hp : 0), 0);
        const loss = Math.max(0, Math.round((hp(trace.before) - hp(st.units)) * 5));
        latest = '敌军进 ' + moving.size + ' 营、攻 ' + strikes + ' 次，我折 ' + loss;
        if (!st.over) st.advance();
        if (!finished()) banner('第 ' + st.round + ' 回 · 我军行动');
        update();
        el.dataset.enemyTotalMs = (performance.now() - since).toFixed(1);
      }, phaseBanner);
    }
    function start() {
      if (st.started) return;
      dismissMenu(); closeSheet(false);
      selected = null;
      enemyTurn(() => st.start());
    }
    function endRound() {
      if (!st.started || st.over || st.duel || st.phase !== me || replay) return;
      const awaiting = pendingUnits();
      if (awaiting.length && endConfirm <= performance.now()) {
        endConfirm = performance.now() + 3000;
        clearTimeout(endTimer);
        endTimer = setTimeout(() => { endConfirm = 0; if (cv.isConnected) update(); }, 3000);
        update(); return;
      }
      clearTimeout(endTimer);
      endConfirm = 0;
      clearAim(); clearPreview(); dismissMenu(); closeSheet(false);
      selected = lastMover = threatFocus = null;
      lastRound = st.round;
      enemyTurn(() => st.advance());
    }
    $('#field-start').onclick = start;
    $('#tend').onclick = endRound;
    $('#field-orders').onclick = () => showOrders();
    $('#field-next').onclick = () => nextUnit();
    $('#field-brief').onclick = showLog;
    $('#field-skip').onclick = finishReplay;
    boardKeys = e => {
      if (!cv.isConnected || gameOver || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === ' ' && replay?.enemy) { e.preventDefault(); finishReplay(); return; }
      if (st.duel || replay) return;
      if (key === 'escape') {
        e.preventDefault();
        if (!$('#field-sheet').hidden) closeSheet();
        else if (!$('#field-menu').hidden) dismissMenu();
        else if (aimed || preview) { clearAim(); clearPreview(); }
        else { selected = threatFocus = null; update(); }
        return;
      }
      if (!$('#field-sheet').hidden) return;
      const form = ['wedge','wings','circle','line','road'][Number(key) - 1];
      if (!st.started && form) { e.preventDefault(); formation(form); }
      if (!st.started || st.phase !== me) return;
      if (key === 'enter') { e.preventDefault(); endRound(); }
      if (key === 'tab' && !e.shiftKey) { e.preventDefault(); nextUnit(); }
      if (key === 'z') { e.preventDefault(); restoreMove(); }
    };
    window.addEventListener('keydown', boardKeys);
    update();
  }

  // ---------- 敌军来犯：守方军议 ----------
  function defend(a, tile, done, left) {
    const B = GAME.battleSides(a, tile);
    const P = plansFor(a, tile, 'def');
    const g = GAME.gen(B.D.gen), eg = GAME.gen(a.gen);
    const c = B.c && B.c.f === B.defF ? B.c : null;
    let pick = null;
    const terr = GEO.TERRAIN[B.tt];
    const unitsHTML = (units, f) => { const m = {}; for (const u of units) m[u.t] = (m[u.t] || 0) + 1; return Object.entries(m).map(([t, n]) => `<span class="chip uchip">${UNITART.img(f, t, 22)}${unitName(f, t)}×${n}</span>`).join(' '); };
    const fmt = n => n >= 10000 ? (n / 10000).toFixed(1) + '万' : Math.round(n);
    const defName = B.defArmy ? GAME.armyName(B.defArmy) : c.name + '守军';
    const render = () => {
      const plan = pick ? P.list.find(x => x.id === pick) : null;
      const pv = GAME.previewBattle(a, tile, plan ? plan.mods : {});
      const pOk = 1 - winProb(pv.r);
      const pExp = plan ? plan.chance * pOk + (1 - plan.chance) * (1 - winProb(GAME.previewBattle(a, tile, plan.failMods).r)) : pOk;
      const side = (title, gg, f, units, extra) => `<div class="tside">${gg ? PORTRAIT.img(gg, 64) : seal(f)}<div><b style="font-size:18px">${esc(title)}</b><br>${gg ? `${gg.name}　统${gg.tong} 武${gg.wu} 智${gg.zhi}` : '无主将'}${gg && GAME.skillList(gg).length ? '<br><span class="skill">' + GAME.skillList(gg).map(k => '【' + k + '】').join('') + '</span>' : ''}<br>${unitsHTML(units, f)}<br><span class="note">${extra}</span></div></div>`;
      const h = `<div class="tac-body"><h1 style="color:#8e2a20">敌军来犯</h1>
        <div class="story" style="text-align:center">${seal(a.f)} ${esc(GAME.fac(a.f).name)}${esc(GAME.armyName(a))}进逼${c ? '【' + esc(c.name) + '】' : '我军营垒'}，${g ? esc(g.name) + '请示方略' : '守军待命'}。</div>
        <div class="tvs">${side(defName, g, B.defF, B.D.units, `兵 ${fmt(GAME.sumStr(B.D.units))}　士气 ${Math.round(B.D.morale)}${c ? '　城防 ' + Math.round(c.wall) : ''}`)}
        <div class="vsx">守</div>
        ${side(GAME.armyName(a), eg, a.f, a.units, `兵 ${fmt(GAME.sumStr(a.units))}　士气 ${Math.round(a.morale)}`)}</div>
        <div class="note" style="text-align:center">战场 · ${GEO.passAt(tile)?.name || terr.name}${GEO.river[tile] ? ' · 临河' : ''}${c ? '　守城战' : ''}${B.water ? '　水战' : ''}${commandNotes(B.D)}${commandNotes(B.A)}</div>
        ${B.fortMult > 1 ? '<div class="note" style="text-align:center">我军 · 筑垒 +10%</div>' : ''}
        <div class="odds"><span>守住</span><div class="obar"><i style="width:${Math.round(pExp * 100)}%"></i></div><b>${Math.round(pExp * 100)}%</b></div>
        ${terrainRowsHTML(GAME.battleTerrainRows(B, plan?.mods))}
        ${lineupCounters(B.D, B.A)}
        <div class="note" style="text-align:center">预计我军折损约 ${Math.round(Math.min(0.95, pv.lossD) * 100)}%，敌军折损约 ${Math.round(pv.lossA * 100)}%${plan ? `（计成时；计策成功率 ${Math.round(plan.chance * 100)}%）` : ''}</div>
        <div class="sec">守策 <span class="r note">${!g ? '守军无主将，计策难成' : eg ? `我将智 ${g.zhi} 对敌将智 ${eg.zhi}` : '敌无主将，计策易成'}</span></div>
        ${planGrid(P.list, pick)}</div>
        <div class="choices tac-actions">
          ${FIELD.canCommand(B) ? `<button class="choice" data-go="manual">${plan ? '施' + plan.name + '，' : ''}亲自${c ? '守城' : '迎战'}<small>于六角战场上调度各营，敌军先攻</small></button>` : ''}
          <button class="choice" data-go="auto">${plan ? '施' + plan.name + '，' : ''}交由守将<small>自动结算，即刻分晓</small></button>
          ${left > 0 ? `<button class="choice" data-go="all">本回合其余 ${left + 1} 战皆交守将<small>不再逐一过问</small></button>` : ''}
        </div>`;
      const el = overlay(h);
      el.onclick = e => {
        if (e.target.closest('[data-more]')) { showAllPlans = !showAllPlans; render(); return; }
        const pb = e.target.closest('[data-p]');
        if (pb && !pb.disabled) { pick = pick === pb.dataset.p ? null : pb.dataset.p; render(); return; }
        const go = e.target.closest('[data-go]'); if (!go) return;
        const k = go.dataset.go;
        if (k === 'all') { close(); done({ mods: {}, skipAll: true }); return; }
        let mods = {}, planText = '';
        if (plan) {
          const ok = Math.random() < plan.chance;
          mods = ok ? plan.mods : plan.failMods;
          planText = `守方${plan.name}${ok ? '成功：' + plan.desc.split('：').pop() : '失败：' + plan.fail.split('：').pop()}`;
          if (window.UI && UI.toast) UI.toast(`${plan.name}${ok ? '得手！' : '未成……'}`, ok ? 'big' : 'war');
        }
        close();
        if (k === 'auto') done({ mods, plan: planText });
        else muster(a, tile, mods, planText, done, 1);
      };
    };
    render();
  }
  function overlayEnd(text, winner, cb) {
    if (winner !== 'draw') AUDIO.play(winner === 'win' ? 'win' : 'lose');
    const box = document.createElement('div');
    box.className = 'tresult ' + (winner === 'win' ? 'win' : 'lose');
    box.innerHTML = `<div class="stamp">${winner === 'win' ? '捷' : winner === 'lose' ? '败' : '和'}</div><div>${esc(text)}</div><button class="btn red">收兵回营</button>`;
    UI.layoutText(box);
    document.getElementById('tac').appendChild(box);
    box.querySelector('button').onclick = cb;
  }
  return { prebattle, defend, field, plansFor, close, terrainRowsHTML };
})();
