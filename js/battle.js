// 战斗体验：战前军议（计策、胜算）与临阵指挥（六角小战场）
var TACTIC = (function () {
  const U = DATA.UNITS;
  const S = () => GAME.S;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const T = GEO.T;
  const isPhone = () => matchMedia('(max-width: 600px), (max-height: 500px)').matches;
  let root = null;
  let boardResize = null, boardKeys = null, sandTransition = null;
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
    sandTransition?.();
    sandTransition = null;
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
  function fieldRulesHTML() {
    return '<li>一方兵力低于战前的 28%、士气低于 12，或同时丢失主将和副将的将旗时，就会溃败。只有主将时，单丢将旗不会导致溃败。</li>' +
      '<li>攻城时，同一个攻方营必须连续两个回合结束时都占着府衙，而且这两次府衙相邻格都没有敌营，才能靠占领府衙破城。</li>' +
      '<li>野战最多 20 回合，攻城最多 24 回合。攻方开战时缺粮，战斗最多 12 回合。辎重被焚也会缩短战斗期限。到期后，守方保住还未攻破的城池，野战双方各自收兵。</li>';
  }
  function commandNotes(side) {
    const g = GAME.gen(side.gen), d = GAME.gen(side.deputy);
    const adviser = GAME.adviserBonus(side);
    return (g && GAME.weakCommand(g) < 1 ? '<div class="neg">主将不擅长领兵</div>' : '') +
      (d ? `<div class="note">${GAME.civil(d) ? '参军' : '副将'} ${esc(d.name)}${GAME.civil(d) ? ' · 计策 ' + (adviser >= 0 ? '+' : '−') + Math.abs(Math.round(adviser * 100)) + '%' : ''}</div>` : '');
  }
  function lineupCounters(own, enemy) {
    const main = GAME.primaryType(GAME.strengthByType(enemy.units));
    if (!main) return '';
    const rows = own.units.map((u, i) => {
      const { label, rate } = DATA.matchup(u.t, main);
      return `<li data-counter="${label}">${i + 1} 营 · ${esc(unitName(own.f, u.t))} <b title="平原交锋胜算 ${rate}%" class="${rate > 65 ? 'pos' : rate < 35 ? 'neg' : ''}">${label}</b></li>`;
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
    return { list, g, eg, note: !g ? (side === 'att' ? '偏师无主将，无从施计。' : '守军没有主将，计策较难成功') : null };
  }

  // 计策列表：只列可施之策，不合形势者收起
  let showAllPlans = false;
  function orderButton(attrs, body, key, reason = '') {
    const id = esc(key + '-reason');
    const button = `<button type="button" ${attrs}${reason ? ` disabled aria-describedby="${id}"` : ''}>${body}</button>`;
    return reason ? `<div class="disabled-field">${button}<small id="${id}" class="disabled-reason">${esc(reason)}</small></div>` : button;
  }
  function planGrid(list, pick) {
    const ok = list.filter(x => x.ok), no = list.filter(x => !x.ok);
    const btn = x => orderButton(`class="btn plan" data-p="${x.id}" aria-pressed="${pick === x.id}"${x.hist ? ` title="${esc(x.hist)}"` : ''}`,
      `<span class="plan-head"><b>${x.name}</b>${x.ok ? `<span class="cost">${Math.round(x.chance * 100)}%</span>` : ''}</span><span class="note">${x.desc}</span>`,
      'plan-' + x.id, x.ok ? '' : x.why);
    return `<div class="plans">${ok.length ? ok.map(btn).join('') : '<span class="note">眼下形势，无计可施。</span>'}</div>` +
      (no.length ? `<button type="button" class="btn text-action plan-more" data-more="1" aria-expanded="${showAllPlans}">${showAllPlans ? '收起' : '展开'} 当前不能用的计策 ${no.length} 条</button>` + (showAllPlans ? `<div class="plans">${no.map(btn).join('')}</div>` : '') : '');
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
        <div class="odds"><span>胜算</span><div class="obar"><i style="width:${Math.round(pExp * 100)}%"></i></div><b>${Math.round(pExp * 100)}%</b></div>
        ${terrainRowsHTML(GAME.battleTerrainRows(B, plan?.mods))}
        ${lineupCounters(B.A, B.D)}
        <div class="note" style="text-align:center">预计我军折损约 ${Math.round(pv.lossA * 100)}%，敌军折损约 ${Math.round(Math.min(0.95, pv.lossD) * 100)}%${plan ? `（计策成功时，计策成功率 ${Math.round(plan.chance * 100)}%）` : ''}</div>
        <div class="sec">计策 <span class="r note">${P.note || (eg ? `我将智 ${g.zhi} 对敌将智 ${eg.zhi}` : '敌方没有主将，计策更容易成功')}</span></div>
        ${planGrid(P.list, pick)}</div>
        <div class="choices tac-actions">
          <button class="btn choice${canManual ? '' : ' red'}" data-go="auto">${plan ? '施' + plan.name + '，' : ''}自动决战<small>由主将指挥，立即结算战斗</small></button>
          ${canManual ? `<button class="btn choice red" data-go="manual">${plan ? '施' + plan.name + '，' : ''}临阵指挥<small>亲自布阵，在六角战场上指挥各营</small></button>` : ''}
          <button class="btn choice text-action" data-go="cancel">暂不出战<small>暂不交战，军队留在原地</small></button>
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
  const { R: FR, W: FW, H: FH } = SANDTABLE;
  const paint = { paper: '#f6f0df', old: '#e6dbbf', ink: '#221e19', faint: '#6b5f4f',
    red: '#a8302a', gold: '#7d5f16', blue: '#3d5a8a', pine: '#3f6636' };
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
    const st = FIELD.create(GAME, a, tile, { seed, mods, reinforcements: reinforcement, commandSide: me });
    const armyTitles = st.forces.map(list => list[0].title);
    const lineSetting = UI.fieldGrid();
    const el = overlay(`<header class="field-header">
      <div class="thead"><div class="tg">${seal(st.facs[0])}<div><b>${esc(armyTitles[0])}</b><div class="mbar"><i id="m0"></i></div></div></div>
      <b class="tround" id="tround">布阵</b>
      <div class="tg r"><div><div class="field-defender-name"><b>${esc(armyTitles[1])}</b><small id="field-city-guard" hidden>据城固守</small></div><div class="mbar red"><i id="m1"></i></div></div>${seal(st.facs[1])}</div></div>
      <div class="field-status"><span id="field-weather"></span><span id="field-phase"></span>
        <button type="button" class="btn text-action" id="field-more" aria-label="更多" aria-expanded="false">⋯ 更多</button>
        <div class="field-menu" id="field-menu" hidden></div>
      </div>
      <div id="field-dispatch" hidden><button type="button" id="field-brief" class="btn text-action">战况记录</button>
        <span id="field-fast" aria-label="敌军回放已提速" hidden>速</span>
        <button type="button" id="field-skip" class="btn text-action" hidden>快进</button></div>
      </header>
      <div class="tboard"><canvas id="tcv" aria-label="六角战场"></canvas><span class="field-north" aria-label="上北下南">北</span>
        <canvas id="field-mini" aria-label="战场小图"></canvas>
        <div id="field-aim" hidden><span></span><button class="btn" type="button">取消</button></div>
        <div id="field-preview" hidden></div>
        <div id="field-contact" role="status"></div>
        <div id="field-banner" aria-hidden="true"></div>
        <button class="btn field-overview" type="button">全图</button>
      </div>
      <div class="field-controls">
        <div id="field-main"><div id="tinfo" class="note"></div>
          <div id="field-flags" class="field-unit-actions"></div>
          <div id="field-selected-actions" class="field-unit-actions" hidden></div>
          <div id="field-inline" hidden><div class="filter-tabs field-order-tabs" role="group" aria-label="临阵方略"></div><div class="field-action-list"></div><h3>战况</h3><div id="tlog" class="note"></div></div>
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
        <small class="disabled-reason" id="field-wait-reason" hidden></small>
      </div>
      <div id="field-sheet" class="field-sheet-back" hidden><section role="dialog" aria-modal="true" aria-labelledby="field-sheet-title">
        <header><h2 id="field-sheet-title"></h2><button class="btn text-action" type="button" data-sheet-close>返回</button></header>
        <div id="field-sheet-body"></div><footer id="field-sheet-actions" hidden></footer>
      </section></div>
      <div id="field-duel" class="field-duel" role="dialog" aria-modal="true" aria-label="斗将" hidden>
        <section><h2>斗将</h2><div id="field-duel-bouts"></div>
        <div class="btns"><button class="btn red" data-duel="next">再斗一合</button>
          <button class="btn" data-duel="leave">结束斗将</button><button class="btn red" data-duel="close">关闭</button></div></section>
      </div>`, true);
    el.classList.add('large-field');
    const $ = selector => el.querySelector(selector);
    const cv = $('#tcv'), g = cv.getContext('2d'), mini = $('#field-mini'), mg = mini.getContext('2d');
    const controlRegions = el.querySelectorAll(':scope > .field-header, :scope > .tboard, :scope > .field-controls');
    const board = SANDTABLE.create(st), miniLayer = SANDTABLE.canvas(1,1), wood = SANDTABLE.canvas(1,1);
    const weatherLayer = SANDTABLE.canvas(1,1), signArt = new Map();
    const castle = new Set(st.city ? st.grid.defense : []), cityGuard = $('#field-city-guard');
    let weatherKey = '';
    const { x: px, y: py } = board;
    cv.sandPoint = i => [px(i), py(i)];
    const centre = cells => [cells.reduce((a,i)=>a+px(i),0)/cells.length, cells.reduce((a,i)=>a+py(i),0)/cells.length];
    let gridLines = lineSetting;
    const view = { w: 0, h: 0, fit: 1, zoom: 1, x: 0, y: 0, dpr: 1 };
    const floats = [], figures = new Map();
    let near = false, modelMix = 0, mixFrom = 0, mixStart = 0, miniatureDirty = true, frameGuard = false;
    let selected = null, reach = new Map(), targets = new Set(), frame = 0, gameOver = false, lastRound = 0;
    let touch = null, tap = null, press = 0, shownForm = 'command', aimed = null;
    let replay = null, preview = null, endConfirm = 0, endTimer = 0, lastMover = null, latest = '';
    let threatFocus = null, showThreats = false, orderTab = 'tactic', sheetOrigin = null;
    const threatCache = new Map();
    const pointers = new Map();
    const scale = () => view.fit * view.zoom;
    function unfold(leave, callback) {
      const speed = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : UI.fieldSettings().speed;
      const roster=st.units.concat(st.decoys).filter(visible).map(u=>({...u,flag:st.flag(u)}));
      sandTransition = SANDTABLE.transition({ panel:el, tile, board, field:cv, roster, speed, leave,
        camera:()=>({ x:view.x,y:view.y,scale:scale() }), startSound:()=>AUDIO.play('battle'), done:()=>{
          sandTransition=null;
          callback();
        } });
    }
    const minZoom = () => 44 / (FR * Math.sqrt(3) * view.fit);
    const visible = st.onField;
    const enemyUnit = u => u.side !== me && !u.wagon;
    const sameUnit = (u, other) => other != null && (u === other || u.id != null && u.id === other.id);
    const holds = u => me === 0 && u.side === 1 && !u.wagon && !u.decoy && !u.routed && (replay ? u.guard : frameGuard);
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
    function paintUnit(u, point, effect, now, outline = false) {
      const [x,y] = point;
      const concealed = u.side === me && st.started && !u.wagon && !u.decoy &&
        st.terrain[u.pos] === 'forest' && !(u.seen & 1 << (1 - me)) && u.revealed !== st.round;
      const hp = effect?.hp ?? u.hp, remaining = u.wagon || u.decoy ? 0 : SANDTABLE.count(u,hp);
      let entry = figures.get(u.id);
      if (!entry) { entry = { count: remaining }; figures.set(u.id,entry); }
      if (entry.count > remaining) { entry.before = entry.count; entry.since = now; }
      entry.count = remaining;
      const progress = (now - (entry.since ?? -Infinity)) / 300;
      const loss = progress < 1 && modelMix > 0 ? { before: entry.before, progress } : null;
      if (loss) redraw();
      g.save(); g.globalAlpha = (effect?.opacity ?? 1) * (concealed ? .55 : 1);
      SANDTABLE.piece(g,u,x,y,{ blend:modelMix, selected:sameUnit(u, selected), gray:st.started && u.side===me && u.done,
        moving:effect?.moving, motion:effect?.motion, guard:near && modelMix > .5 && holds(u) && !castle.has(u.pos),
        flag:replay ? u.banner : st.flag(u), glyph:u.wagon || u.decoy ? null : unitName(u.f,u.t)[0],
        hp, lost: loss, forceOutline: outline });
      if (!outline && effect?.flash) INKART.wash(g,x,y,16,10,'251,239,195',effect.flash);
      g.restore();
    }
    function paintNumbers(units, s, dpr) {
      const dense = SANDTABLE.HEX_W * s < 20, boxes = [];
      let numbers = 0, wagons = 0, compact = 0;
      const tokens = [];
      for (const u of units) {
        const [wx, wy] = unitPoint(u), x = wx*s+view.x, y = wy*s+view.y;
        const transform = b => ({ left: x+b.left*s, right: x+b.right*s, top: y+b.top*s, bottom: y+b.bottom*s });
        const shape = SANDTABLE.pieceBounds(u,modelMix,replay ? u.banner : st.flag(u),
          near && modelMix > .5 && holds(u) && !castle.has(u.pos));
        const bounds = transform(shape.bounds);
        if (bounds.right >= 0 && bounds.left <= view.w && bounds.bottom >= 0 && bounds.top <= view.h) {
          tokens.push({ u,x,y,bounds, marks:shape.marks?.map(transform), priority: sameUnit(u, selected) || sameUnit(u, preview?.u) });
        }
      }
      const intersects = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const order = tokens.filter(o => (!dense || o.priority) && replay?.effects.get(o.u.id)?.opacity == null)
        .sort((a,b) => Number(b.priority)-Number(a.priority) || a.y-b.y || a.x-b.x);
      g.save();
      g.setTransform(dpr,0,0,dpr,0,0);
      for (const token of order) {
        const { u,x,y,bounds:b } = token, value = u.wagon ? '辎重' : String(Math.round(u.hp*5));
        const attempt = small => {
          const font = small ? 10 : 12, glyph = small ? 5.2 : 6.8, pad = small ? 2 : 5;
          const w = (u.wagon ? font*2 : glyph*value.length)+pad, h = small ? 12 : 14;
          const at = (left,top) => {
            left = clamp(left,0,view.w-w);top = clamp(top,0,view.h-h);
            return { left,right:left+w,top,bottom:top+h };
          };
          const clear = box => !boxes.some(other => intersects(box,other)) && !tokens.some(other => {
            if (!intersects(box,other.bounds)) return false;
            return !small || (other.marks ? other.marks.some(mark => intersects(box,mark)) : other!==token);
          });
          const base = y+7*s, edge = x-w/2;
          const candidates = small ? [
            [edge,y+3.4*s], [edge-4,y+3.4*s], [edge+4,y+3.4*s], [edge,base],
            [b.right-3,base-h/2], [b.left-w+3,base-h/2], [edge,b.top-h-1], [x-w,base], [x,base],
          ] : [
            [b.right+2,base-h/2], [b.left-w-2,base-h/2],
            [edge,b.bottom+2], [edge,b.top-h-2],
            [b.right+2,b.bottom-h], [b.left-w-2,b.bottom-h],
            [x-w,b.bottom+2], [x,b.bottom+2],
            [x-w,b.top-h-2], [x,b.top-h-2],
          ];
          let box;
          for (const [left,top] of candidates) {
            const trial = at(left,top);
            if (clear(trial)) { box=trial; break; }
          }
          if (!box && small && token.priority) {
            box = candidates.map(([left,top]) => at(left,top)).find(box => !boxes.some(other => intersects(box,other)));
          }
          return box && { box,w,h,font,glyph,pad,small };
        };
        const sign = attempt(false) || attempt(true);
        if (!sign) continue;
        const { box,w,h,font,glyph,pad,small } = sign, key = font+':'+value;
        boxes.push(box);
        if (u.wagon) wagons++; else numbers++;
        if (small) compact++;
        let art = signArt.get(key);
        if (!art) {
          const image = SANDTABLE.canvas(Math.ceil((w+2)*3),(h+2)*3), ink = image.getContext('2d');
          ink.setTransform(3,0,0,3,3,3);
          ink.fillStyle = paint.paper; ink.strokeStyle = 'rgba(107,95,79,.54)'; ink.lineWidth = .65;
          ink.beginPath(); ink.roundRect(0,0,w,h,2); ink.fill(); ink.stroke();
          ink.fillStyle = paint.ink; ink.font = font+'px "WenKai", serif'; ink.textAlign = 'center'; ink.textBaseline = 'middle';
          if (u.wagon) ink.fillText(value,w/2,h/2+.5);
          else for (let i=0;i<value.length;i++) ink.fillText(value[i],pad/2+glyph*(i+.5),h/2+.5);
          signArt.set(key,art=image);
        }
        g.drawImage(art,box.left-1,box.top-1,art.width/3,art.height/3);
      }
      cv.dataset.numberSigns = String(numbers);
      cv.dataset.wagonSigns = String(wagons);
      cv.dataset.compactSigns = String(compact);
      g.restore();
    }
    function drawWeather(g) {
      if (st.weather === 'clear') return;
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
    }
    function paintWeather(dpr) {
      if (st.weather === 'clear') return;
      const key = [st.weather, st.wind, view.w, view.h].join(':');
      if (weatherKey !== key) {
        weatherKey = key;
        weatherLayer.width = Math.ceil(view.w);
        weatherLayer.height = Math.ceil(view.h);
        drawWeather(weatherLayer.getContext('2d'));
      }
      g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.drawImage(weatherLayer, 0, 0);
      g.restore();
    }
    function paintTileScene(i, s, threat) {
      const x = px(i), y = board.surface(i), { brush, wash } = INKART;
      if (st.flooded.has(i)) {
        board.trace(g,i); g.fillStyle='rgba(63,114,135,.38)'; g.fill();
      }
      if (st.fire.has(i)) {
        g.save(); board.trace(g,i); g.clip();
        wash(g,x,y,16,12,'168,48,42',.48); g.restore();
        brush(g,[[x-7,y+4],[x-4,y-5],[x,y-1],[x+2,y-12],[x+8,y+4]],2.2,2.8,'#9e3226cf');
        brush(g,[[x+2,y-14],[x+6,y-19],[x+10,y-19]],2,4,'#503b3d77');
      }
      const ladder=st.ladders.get(i);
      if (ladder) {
        g.save();g.translate(x,y);g.rotate(-.5);
        g.strokeStyle=ladder.ready<=st.round?paint.gold:paint.faint;g.lineWidth=1.5;g.beginPath();
        for(const xx of [-5,5]) {g.moveTo(xx,-13);g.lineTo(xx,14);}
        for(let yy=-10;yy<=11;yy+=5) {g.moveTo(-5,yy);g.lineTo(5,yy);}
        g.stroke();g.restore();
      }
      if (!st.started) {
        const side = st.zones[0].includes(i) ? 0 : st.zones[1].includes(i) ? 1 : -1;
        if (side >= 0) {
          g.strokeStyle=side===me?'#a8302a63':'#49392463';g.lineWidth=.85;
          g.beginPath();g.moveTo(x-7,y+4);g.lineTo(x+7,y-4);g.stroke();
        }
      }
      if (threat?.all.has(i)) {
        g.strokeStyle='#a8302a59';g.lineWidth=1;
        g.beginPath();g.moveTo(x-7,y+6);g.lineTo(x+7,y-6);g.stroke();
      }
      if (threat?.moves.has(i)) { board.trace(g,i,.91); g.fillStyle='#9d302644';g.fill(); }
      if (threat?.attack.has(i)) {
        g.setLineDash([2.6,2.6]);g.lineWidth=Math.max(1,1/s);g.strokeStyle='#a8302ac7';
        g.beginPath();g.ellipse(x,y,10.5,7.2,0,0,Math.PI*2);g.stroke();g.setLineDash([]);
      }
      if (aimed?.tiles.has(i)) {
        board.trace(g,i,.93);g.fillStyle='#a6413945';g.fill();
        g.strokeStyle='#a64139cd';g.lineWidth=1.45/s;g.stroke();
      }
      if (replay || aimed) return;
      if (selected && reach.has(i)) {
        board.trace(g,i);g.fillStyle='rgba(111,158,93,.60)';g.fill();
        g.strokeStyle=paint.pine;g.lineWidth=1.5/s;board.edge(g,i,reach);
      }
      if (targets.has(i)) {
        g.strokeStyle=paint.red;g.lineWidth=Math.max(1.3,2/s);
        g.beginPath();g.ellipse(x,py(i),12.5,8.3,0,0,Math.PI*2);g.stroke();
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
      const time = performance.now(), dpr = view.dpr, s = scale();
      if (board.update(gridLines)) {
        cv.dataset.terrainDirty = board.dirty();
        cv.dataset.terrainMs ||= (performance.now() - time).toFixed(2);
        miniatureDirty = true;
      }
      const nextNear = near ? SANDTABLE.HEX_W*s>32 : SANDTABLE.HEX_W*s>=36;
      if (nextNear!==near) { near=nextNear;mixFrom=modelMix;mixStart=now; }
      const fraction = mixStart ? clamp((now-mixStart)/200,0,1) : 1;
      modelMix = mixFrom + (Number(near)-mixFrom)*fraction;
      cv.dataset.models = near ? 'mini' : 'chess';
      cv.dataset.modelBlend = modelMix.toFixed(2);
      if (fraction<1) redraw();
      g.setTransform(dpr,0,0,dpr,0,0);
      g.drawImage(wood,0,0,view.w,view.h);
      g.setTransform(s*dpr,0,0,s*dpr,view.x*dpr,view.y*dpr);
      const units = replay ? replay.units : st.units.concat(st.decoys).filter(visible);
      frameGuard = !replay && me===0 && st.holding(units.find(u=>u.side===1&&!u.wagon&&!u.decoy&&!u.routed));
      const hideCityGuard = !castle.size || !units.some(u => castle.has(u.pos) && holds(u));
      if (cityGuard.hidden !== hideCityGuard) cityGuard.hidden = hideCityGuard;
      const left = clamp(-view.x/s,0,FW), right = clamp((view.w-view.x)/s,0,FW);
      const top = -view.y/s, bottom = (view.h-view.y)/s;
      const rows = Array.from({length:FIELD.ROWS},()=>[]), high=[], silhouettes=[];
      const onScreen = [], aiming = aimed?.tiles;
      const threat = replay ? null : threatLayers();
      for (const u of units) {
        const effect = replay?.effects.get(u.id);
        if (effect?.opacity===0) continue;
        const point = unitPoint(u);
        if (point[0]<left-28 || point[0]>right+28 || point[1]<top-20 || point[1]>bottom+30) continue;
        onScreen.push(u);
        const entry = { u, point, effect };
        if (sameUnit(u, selected) || sameUnit(u, preview?.u) || effect?.moving || effect?.acting) high.push(entry);
        else {
          rows[FIELD.y(u.pos)].push(entry);
          if (board.covered(u.pos,modelMix>.4?13:8)) silhouettes.push(entry);
        }
      }
      const marks = new Map();
      for (const list of st.forces) for (const force of list.slice(1)) if(!force.announced) {
        const i=st.marker(force);
        if (i!=null) marks.set(i,force);
      }
      for(let row=0;row<FIELD.ROWS;row++) {
        const yy=board.rowTop(row);
        if(yy>bottom+24 || yy+board.rowBox<top-24) continue;
        board.paintRow(g,row,left,right);
        const hasTerrainEffects=st.fire.size||st.ladders.size||st.flooded.size;
        if (!st.started || reach.size || targets.size || aiming || threat || hasTerrainEffects || marks.size || st.city) {
          for(let j=0;j<FIELD.COLS;j++) {
            const i=FIELD.cell(j,row), xx=px(i);
            if (xx<left-29||xx>right+29) continue;
            paintTileScene(i,s,threat);
            if(marks.has(i)) paintArrival(i,marks.get(i),s);
            if(st.city && s>=1.2 && (i===st.grid.hall || st.terrain[i]==='gate')) {
              const name=i===st.grid.hall?'府衙':'城门';
              g.font=Math.max(8,12/s)+'px "WenKai", serif';g.textAlign='center';
              g.fillStyle=paint.ink;g.strokeStyle=paint.paper;g.lineWidth=1.8;
              g.strokeText(name,xx,py(i)+11);g.fillText(name,xx,py(i)+11);
            }
          }
        }
        for(const {u,point,effect} of rows[row]) paintUnit(u,point,effect,now);
      }
      paintWeather(dpr);
      for(const {u,point,effect} of silhouettes) paintUnit(u,point,effect,now,true);
      for(const {u,point,effect} of high) paintUnit(u,point,effect,now);
      paintShot();
      paintNumbers(onScreen,s,dpr);
      paintFloats(now,s,dpr,onScreen);
      if (miniatureDirty) {
        board.miniature(miniLayer.getContext('2d'),mini.width,mini.height);
        miniatureDirty=false;
      }
      mg.setTransform(1,0,0,1,0,0);mg.drawImage(miniLayer,0,0);
      const mw=mini.width/FW,mh=mini.height/FH;
      for(const u of units) {
        mg.fillStyle=GAME.fac(u.f).color;mg.beginPath();
        mg.arc(px(u.pos)*mw,py(u.pos)*mh,2.8,0,2*Math.PI);mg.fill();
      }
      mg.strokeStyle=paint.ink;mg.lineWidth=1.5;
      mg.strokeRect(-view.x*mw/s,-view.y*mh/s,view.w*mw/s,view.h*mh/s);
      if (floats.length) redraw();
      if (cv.sandFrame) cv.sandFrame(performance.now()-time,now);
    }
    function paintArrival(i,force,s) {
      const x=px(i),y=board.surface(i),dx=(FW/2-x)/FW,dy=(FH/2-y)/FH,len=Math.hypot(dx,dy)||1;
      const ex=dx*21/len,ey=dy*21/len;
      INKART.brush(g,[[x,y],[x+ex,y+ey]],1.3,2.1,paint.ink);
      INKART.brush(g,[[x+ex*.62-ey*.28,y+ey*.62+ex*.28],[x+ex,y+ey],
        [x+ex*.62+ey*.28,y+ey*.62-ex*.28]],.8,1.45,paint.ink);
      g.fillStyle=paint.ink;g.strokeStyle=paint.paper;g.lineWidth=2;
      g.font=Math.max(12,12/s)+'px "WenKai", serif';g.textAlign='center';
      const label='第'+force.arrival+'回';
      g.strokeText(label,x+ex*1.65,y+ey*1.65+9);g.fillText(label,x+ex*1.65,y+ey*1.65+9);
    }
    function size() {
      const previousLayout = cv.dataset.layout;
      const rect = cv.parentElement.getBoundingClientRect();
      const first = view.w === 0, cx = (view.w / 2 - view.x) / scale(), cy = (view.h / 2 - view.y) / scale();
      view.w = rect.width; view.h = rect.height; view.dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      cv.width = Math.ceil(view.w * view.dpr); cv.height = Math.ceil(view.h * view.dpr);
      wood.width = Math.max(1,Math.ceil(view.w)); wood.height = Math.max(1,Math.ceil(view.h));
      SANDTABLE.table(wood.getContext('2d'),wood.width,wood.height);
      const m = mini.getBoundingClientRect();
      const mw = Math.max(1, Math.floor(m.width * view.dpr)), mh = Math.max(1, Math.floor(m.height * view.dpr));
      if (mini.width !== mw || mini.height !== mh) {
        mini.width = mw; mini.height = mh;
        miniLayer.width = mw; miniLayer.height = mh;
        miniatureDirty = true;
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
      return board.at((p.x-view.x)/scale(),(p.y-view.y)/scale());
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
    function syncControlLayer() {
      const blocked = gameOver || !$('#field-sheet').hidden || !$('#field-duel').hidden;
      for (const region of controlRegions) region.inert = blocked;
    }
    function closeSheet(focus = true) {
      $('#field-sheet').hidden = true;
      syncControlLayer();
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
      $('#field-sheet header [data-sheet-close]').hidden = !!actions;
      syncControlLayer();
      const close = $('#field-sheet [data-sheet-close]:not([hidden])');
      close.onclick = () => closeSheet();
      close.focus();
    }
    $('#field-sheet').onclick = e => { if (e.target.id === 'field-sheet') closeSheet(); };
    function clearAim() { aimed = null; $('#field-aim').hidden = true; redraw(); }
    function clearPreview() { preview = null; $('#field-preview').hidden = true; redraw(); }
    function setAim(label, cells, action) {
      if (!cells.length) return;
      clearPreview();
      closeSheet(false);
      aimed = { cells, tiles: new Set(cells), action };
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
        `<button class="btn" type="button" data-field-tab="${id}" aria-pressed="${orderTab === id}">${label}</button>`).join('');
      tabs.onclick = e => {
        const tab = e.target.closest('[data-field-tab]');
        if (tab) {
          orderTab = tab.dataset.fieldTab;
          orderPanels(panel);
          tabs.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        }
      };
      const own = st.orders[me];
      if (orderTab === 'tactic') {
        const actions = Object.entries(DATA.FIELD_STRATAGEMS).map(([id, spec]) =>
          ({ id, spec, cells: [...st.tacticTargets(me, id).keys()] }));
        pane.innerHTML = actions.map(({ id, spec, cells }) => {
          const why = own.points < 1 ? '计点不足' : own.used >= 2 ? '本回用计已足' :
            spec.once && own.once.has(id) ? '本战已用' : '现在没有可用计策的目标';
          const chance = cells.length ? `<small>约 ${Math.round(st.tacticChance(me, id) * 100)}% 可成</small>` : '';
          return orderButton(`class="btn" data-field-tactic="${id}"`, `<b>${esc(spec.name)}</b><span>${esc(spec.text)}</span>${chance}`,
            panel.id + '-tactic-' + id, cells.length ? '' : why);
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
          orderButton(`class="btn" data-field-skill="${esc(id)}"`, `<b>${esc(name)} · ${esc(g.name)}</b><span>${esc(text)}</span>`,
            panel.id + '-skill-' + id, available ? '' : used ? '本战已用' : '将旗离得太远，或没有合适的地形')).join('') :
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
      openSheet('计策与战技', '<div class="filter-tabs field-order-tabs" role="group" aria-label="临阵方略"></div><div class="field-action-list"></div>');
      orderPanels($('#field-sheet-body'));
    }
    function showLog() {
      const rows = latest ? [latest, ...st.history.slice().reverse()] : st.history.slice().reverse();
      openSheet('战况记录', rows.length ? '<ol class="field-log-book">' + rows.map(line => '<li>' + esc(line) + '</li>').join('') + '</ol>' :
        '<p class="note">暂无战况记录。</p>');
    }
    function moreMenu() {
      const menu = $('#field-menu'), show = menu.hidden;
      if (!show) { dismissMenu(); return; }
      const action = (id, title) => `<button class="btn text-action" type="button" data-field-more="${id}">${title}</button>`;
      menu.innerHTML = (st.started ? action('auto', '自动决战') +
        (me === 1 && st.city ? '' : action('retreat', '撤退')) + action('log', '战况记录') +
        `<button class="btn text-action" type="button" data-field-more="threat" aria-pressed="${showThreats}">敌威 ${showThreats ? '显' : '隐'}</button>` : '') +
        `<button class="btn text-action" type="button" data-field-more="grid" aria-pressed="${gridLines}">显格线 ${gridLines ? '已显' : '已隐'}</button>` +
        action('help', '战场说明') + `<span class="field-speed-label">临阵动画</span><div class="filter-tabs field-speeds" role="group" aria-label="临阵动画">${
          UI.fieldSpeeds.map(([speed, label]) => `<button class="btn" type="button" data-field-speed="${speed}" aria-pressed="${speed === UI.fieldSpeed()}">${label}</button>`).join('')}</div>`;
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
      else if (action === 'help') openSheet('战场说明', '<p>先选中我方一营，再点能到达的格子行军。点敌营可查看预计折损，再点一次即可出击。</p>' +
        '<p>还有营待命时，请在三秒内按两次「结束本回合」。</p>' +
        '<p>按 Enter 结束本回合，按 Tab 选下一营，按 Esc 取消选择。按 Z 撤回所选营上一次符合撤回条件的行军令。布阵时按 1 到 5 可换阵。敌军行动时，可按空格或点战场快进。</p>' +
        '<ul>' + fieldRulesHTML() + '</ul>');
      else {
        if (action === 'grid') gridLines = UI.fieldGrid(!gridLines);
        if (action === 'threat') showThreats = !showThreats;
        dismissMenu(); redraw();
      }
    };
    function confirmCommand(action) {
      const auto = action === 'auto';
      const text = auto ? '从现在起由主将指挥，确认后无法收回指挥权。' :
        (me ? '撤退会判为战败，军队会退到可以驻守的地方。' : '撤退会判为战败，军队会退回出战前的格子。') +
        '已有折损会计入战果，士气会下降，战斗中被俘的将领按战果处理。';
      openSheet(auto ? '自动决战' : '撤退', '<p class="story">' + text + '</p>', pad +
        `<button class="btn red" type="button" id="field-confirm-command">${auto ? '交由主将' : '撤退'}</button>`);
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
      syncControlLayer();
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
      if (lastMover && st.canUndo(lastMover)) button('撤回行军', 'undo', restoreMove);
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
      const waitReason = $('#field-wait-reason');
      waitReason.hidden = !st.started || ready || st.over;
      waitReason.textContent = waitReason.hidden ? '' : roundLabel() + '，暂缓发令';
      for (const button of [brief, $('#field-more'), $('.field-overview'), $('#field-orders'), $('#field-next'), end]) {
        if (button.disabled && !waitReason.hidden) button.setAttribute('aria-describedby', waitReason.id);
        else button.removeAttribute('aria-describedby');
      }
      end.classList.toggle('field-all-issued', ready && count === 0);
      end.firstChild.nodeValue = endConfirm && count ? '尚有 ' + count + ' 营未动，再点结束 ' : '结束本回合 ';
      end.querySelector('span').textContent = endConfirm || !count ? '' : count;
      const order = st.orders[me];
      $('#field-points').textContent = order.points + '/' + order.max;
      const info = $('#tinfo');
      if (typeof inspect === 'number') info.dataset.cell = inspect;
      else delete info.dataset.cell;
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
            ours.some(u => guardRange(inspect).attack.has(u.pos)) ? '据阵固守' : '原地防守，敌人靠近后才出击';
          info.textContent += ' · ' + guard;
        }
      } else info.textContent = !st.started ? '选中我方一营，再选格子布阵' : '点选我军一营';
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
      if (!ready) for (const button of $('#field-inline').querySelectorAll('button:enabled')) {
        button.disabled = true;
        if (!waitReason.hidden) button.setAttribute('aria-describedby', waitReason.id);
      }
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
      syncControlLayer();
      const { winner, reason } = st.result;
      const win = (me === 0 && winner === 'att') || (me === 1 && winner === 'def');
      const text = reason === 'hall' ? '攻方占领府衙，城池失守。' :
        reason === 'annihilation' ? winner === 'none' ? '双方均已失去全部兵力。' : win ? '敌军已全灭，我方获胜。' : '我方兵力已全部损失。' :
        winner === 'none' ? '两军相持，各自收兵。' :
        reason === 'supplies' ? '战斗到期，守方保住城池。' :
        win ? '敌军溃败并撤离战场。' : '我军战败并撤离战场。';
      overlayEnd(text, win ? 'win' : winner === 'none' ? 'draw' : 'lose', () => {
        if (sandTransition) return;
        unfold(true, () => {
          close();done({ manual:st.result, plan:(planText ? planText + '；' : '') + '临阵指挥 · ' + text });
        });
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
    function threatLayers() {
      if (!st.started || (!showThreats && !threatFocus)) return null;
      const all=new Set(), target=threatFocus && visible(threatFocus) ? guardRange(threatFocus) : null;
      if(showThreats) for(const u of st.units) if(enemyUnit(u) && visible(u) && !u.routed) {
        for(const i of guardRange(u).attack) all.add(i);
      }
      return { all,moves:new Set(target?.moves),attack:target?.attack || new Set() };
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
        animation.effects.set(step.id, { moving:true,motion:progress,x: px(a) - px(step.route[0]) + (px(b) - px(a)) * f,
          y: py(a) - py(step.route[0]) + (py(b) - py(a)) * f });
        if (time >= duration) emit('hit', step.events);
        return;
      }
      const dx = px(step.target) - px(step.from), dy = py(step.target) - py(step.from);
      const write = (id, effect) => { if (id != null) animation.effects.set(id, { ...animation.effects.get(id), ...effect }); };
      const lunge = (id, p) => write(id, { acting:true, x: dx * p, y: dy * p });
      const flash = (id, elapsed, span) => {
        if (elapsed < 0 || elapsed >= span) return;
        const f = 1 - elapsed / span;
        write(id, { x: Math.sin(elapsed / 12) * 3.4 * f, flash: f });
      };
      if (step.shot && time < impact) { animation.arrow = { step, progress:clamp(time/impact,0,1) }; write(step.id,{acting:true}); }
      if (time>=impact && step.targetId!=null) write(step.targetId,{ hp:step.after.find(u=>u.id===step.targetId)?.hp || 0 });
      if (counter && time>=returned) write(step.id,{ hp:step.after.find(u=>u.id===step.id)?.hp || 0 });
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
      if (st.started || sandTransition) return;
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
      if ((key === 'enter' || key === 'tab') && e.target.closest?.('button, a, input, select, textarea')) return;
      if (key === 'enter') { e.preventDefault(); endRound(); }
      if (key === 'tab' && !e.shiftKey) { e.preventDefault(); nextUnit(); }
      if (key === 'z') { e.preventDefault(); if (selected === lastMover) restoreMove(); }
    };
    window.addEventListener('keydown', boardKeys);
    update();
    unfold(false, redraw);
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
    const canManual = FIELD.canCommand(B);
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
        <div class="note" style="text-align:center">预计我军折损约 ${Math.round(Math.min(0.95, pv.lossD) * 100)}%，敌军折损约 ${Math.round(pv.lossA * 100)}%${plan ? `（计策成功时，计策成功率 ${Math.round(plan.chance * 100)}%）` : ''}</div>
        <div class="sec">守策 <span class="r note">${!g ? '守军没有主将，计策较难成功' : eg ? `我将智 ${g.zhi} 对敌将智 ${eg.zhi}` : '敌方没有主将，计策更容易成功'}</span></div>
        ${planGrid(P.list, pick)}</div>
        <div class="choices tac-actions">
          ${canManual ? `<button class="btn choice red" data-go="manual">${plan ? '施' + plan.name + '，' : ''}亲自${c ? '守城' : '迎战'}<small>在六角战场指挥各营，由敌军先行动</small></button>` : ''}
          <button class="btn choice${canManual ? '' : ' red'}" data-go="auto">${plan ? '施' + plan.name + '，' : ''}交由守将<small>立即自动结算</small></button>
          ${left > 0 ? `<button class="btn choice" data-go="all">本回合剩下的 ${left + 1} 场战斗全部交由守将<small>跳过其余防守选择</small></button>` : ''}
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
    box.innerHTML = `<div class="stamp">${winner === 'win' ? '捷' : winner === 'lose' ? '败' : '和'}</div><div>${esc(text)}</div><button class="btn red">查看战报</button>`;
    UI.layoutText(box);
    document.getElementById('tac').appendChild(box);
    const button = box.querySelector('button');
    button.onclick = cb;
    button.focus({ preventScroll: true });
  }
  return { prebattle, defend, field, plansFor, close, terrainRowsHTML, fieldRulesHTML };
})();
