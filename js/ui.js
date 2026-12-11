// 界面与交互
var UI = (function () {
  const VERSION = '0.28.5';
  const CREATOR = '大老师', WECHAT = 'lynchrrr';
  const $ = id => document.getElementById(id);
  const U = DATA.UNITS, B = DATA.BUILDINGS, TECH = DATA.TECHS;
  const S = () => GAME.S;
  const P = () => S().player;
  let sel = null; // {type:'city'|'army'|'tile', id, tile}
  let cityTab = 'gov';
  let cityFilter = 'all', citySort = 'pop', cityPage = 'overview', cityQueueIdle = false;
  let pendingTarget = -1;
  let moveMode = false;
  let battleQueue = [], marchEngagements = [], inTurn = false, batchingMarch = false, batchingOrders = false;
  const unitPick = new Set();
  const SAVE_PREFIX = 'hwhs_save_';
  const HALL_KEY = 'hwhs_hall';
  const CHANGELOG_KEY = 'hwhs_changelog_seen';
  let changelogSeen;
  try { changelogSeen = localStorage.getItem(CHANGELOG_KEY); } catch (e) {}
  function refreshChangelogSeal() {
    for (const seal of document.querySelectorAll('.changelog-new')) seal.hidden = changelogSeen === VERSION;
  }
  const DIFFICULTY_NAMES = DATA.DIFFICULTY.map(d => d.name);
  const REINFORCEMENT_DIFFICULTY_NOTE = DIFFICULTY_NAMES.slice(2).join('、') + '难度下，丁口常不足以补员，可以使用合营和急募。';
  let difficulty = 1, openingFaction = 'song';
  let animSpeed = +(localStorage.getItem('hwhs_anim') || 1);
  const fieldSpeeds = [[1.5, '慢'], [1, '常'], [.5, '快'], [0, '关']];
  const phone = matchMedia('(max-width: 600px), (max-height: 500px)');
  // 触屏：不显示键盘快捷键提示
  const TOUCH = matchMedia('(pointer: coarse)');
  const kb = key => TOUCH.matches ? '' : ' ' + key;
  const SET = Object.assign({ defend: 'all', follow: true, autosave: 'turn', promotion: 'historic', ui: 1, showRes: true, showSites: true, showNames: true, fieldGrid: true, fieldAutoNext: true, fieldSpeed: 1, govDelegate: false, govIncludeMartial: false, decisiveBattle: 'off' }, (() => { try { return JSON.parse(localStorage.getItem('hwhs_settings') || '{}'); } catch (e) { return {}; } })());
  if (!fieldSpeeds.some(([speed]) => speed === SET.fieldSpeed)) SET.fieldSpeed = 1;
  function saveSettings() {
    try { localStorage.setItem('hwhs_settings', JSON.stringify(SET)); } catch (e) {}
  }
  function fieldSpeed(value) {
    if (fieldSpeeds.some(([speed]) => speed === value)) {
      SET.fieldSpeed = value;
      saveSettings();
    }
    return SET.fieldSpeed;
  }
  function applyUISize() {
    const zoom = phone.matches ? '' : SET.ui;
    for (const id of ['side', 'endturn', 'modal', 'tip', 'toasts']) $(id).style.zoom = zoom;
    $('top').style.zoom = phone.matches ? '' : Math.min(1, SET.ui);
    document.documentElement.style.setProperty('--panel-zoom', zoom || 1);
    document.documentElement.style.setProperty('--hud-zoom', phone.matches ? 1 : Math.min(1, SET.ui));
    document.documentElement.style.setProperty('--phone-font-scale', SET.ui);
  }
  function applySettings() {
    RENDER.opts.showRes = SET.showRes; RENDER.opts.showSites = SET.showSites; RENDER.opts.showNames = SET.showNames;
    applyUISize();
    saveSettings();
  }
  let deferredToasts = [];
  const TU = () => GAME.unitName();
  const weekly = n => fmtAmount((n || 0) * 7 / 90);
  const CULTURE_NAME = { han: '中原', jurchen: '女真', tangut: '党项', bai: '白族', tibetan: '吐蕃', khitan: '契丹',
    mongol: '草原蒙古', korean: '高丽', japanese: '日本', viet: '交趾', cham: '占城', khmer: '高棉', burmese: '缅甸',
    turkic: '突厥', persian: '波斯', indian: '天竺', arab: '大食', frankish: '法兰克', greek: '希腊', georgian: '格鲁吉亚',
    rus: '斡罗思', cuman: '钦察', magyar: '马札儿', polish: '波兰', german: '日耳曼', english: '不列颠诸邦',
    iberian: '伊比利亚', moorish: '马格里布', italian: '意大利', norse: '北欧', ethiopian: '埃塞俄比亚与努比亚', filipino: '南洋群岛' };

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = n => { n = Math.round(n); return n >= 10000 ? (n / 10000).toFixed(1) + '万' : String(n); };
  const fmtShort = n => Math.abs(n) >= 10000 ? (n / 10000).toFixed(1) + '万' : Math.abs(n) >= 1000 ? (n / 1000).toFixed(1) + '千' : String(Math.round(n));
  const fmtAmount = n => (n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const upkeepText = ({ gold, food }) => `钱 ${weekly(gold)} 贯、粮 ${weekly(food)} 石`;
  const sgn = n => (n >= 0 ? '+' : '') + Math.round(n);
  function unitName(f, t) { return GAME.unitLabel(f, t); }
  function facSeal(f, cls) { const F = GAME.fac(f); return `<span class="seal ${cls || 'sm'}" style="background:${F.color}">${F.seal}</span>`; }
  function facName(f) { const F = GAME.fac(f); return F ? F.name : '?'; }
  function livingTileOwner(t) {
    const f = GAME.tileOwner(t);
    return GAME.fac(f)?.alive ? f : null;
  }
  function meter(v, max, cls) { return `<div class="meter ${cls || ''}"><i style="width:${Math.max(0, Math.min(100, v / max * 100))}%"></i></div>`; }

  const prose = 'p, li, .note, .story, .choice small, .ob-msg, .court-log > div > span:last-child, .loglist > div, .toast, .tresult > div, .tside > div, .battle .side, .cand';
  let layoutRoster, layoutRosterSize, layoutNames;
  function namePattern() {
    const roster = S()?.generals;
    if (layoutNames && layoutRoster === roster && layoutRosterSize === roster?.length) return layoutNames;
    layoutRoster = roster;
    layoutRosterSize = roster?.length;
    const people = roster ? roster.map(g => g.name) : DATA.GEN.map(row => row[0]);
    const terms = [...new Set(people.concat(COURT.OFFICES.map(office => office.name)))].filter(name => name.length >= 2);
    const escaped = terms.sort((a, b) => b.length - a.length).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    layoutNames = new RegExp('[（【《「『]?(?:' + escaped.join('|') + ')[，。；：！？、）】》」』]*', 'gu');
    return layoutNames;
  }
  // 只处理已呈现的文字。旧浏览器也能把姓名、数值与单位、段尾作为整体排布。
  function layoutText(root) {
    const keep = (text, cls = 'keep') => {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      return span;
    };
    for (const button of root.querySelectorAll('.choice, .record-link')) {
      const cls = button.matches('.choice') ? 'choice-label' : 'record-label';
      for (const node of [...button.childNodes]) if (node.nodeType === Node.TEXT_NODE && node.data.trim()) {
        const span = keep(node.data, cls);
        if (!button.title) span.title = node.data.trim();
        node.replaceWith(span);
      }
    }
    const metric = /[（【《「『]?(?:(?:岁入|岁出|兵源|行军力|忠诚|威胁度|好感|权威|士气|民心|城防|折损|胜算|成功率|射程|战力|效果|主战|主和|中立|工事|嫁妆|文教|仓储|户口|等级|钱|粮|兵|工|文|马|铁|统|武|智|政|攻|守|行|岁|第|余)[ \t　]*)?[+−-]?\d[\d,.]*(?:[/:／—–-]\d[\d,.]*)?(?: *[%％]| *(?:万人|贯\/季|万|人|贯|石|营|州|座|员|程|日|年|岁|季|月|旬|周|分|级|票|条|项|KB))?(?:\/[日季月年])?[，。；：！？、）】》」』]*/gu;
    const names = namePattern();
    const blocks = [...root.querySelectorAll(prose)];
    if (root.matches(prose)) blocks.unshift(root);
    for (const block of blocks) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
        acceptNode: n => n.data.trim() && n.parentElement.closest(prose) === block &&
          !n.parentElement.closest('.keep, .choice-label, .record-label, button:not(.choice, .plan), .chip, .skill, select')
          ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        const text = node.data;
        const ranges = [...text.matchAll(metric), ...text.matchAll(names)].map(m => [m.index, m.index + m[0].length]);
        if (node === nodes.at(-1)) {
          const tail = text.match(/[（【《「『]*\p{Script=Han}{2}(?:[ \t]+[+−])?[，。；：！？、）】》」』]*\s*$/u);
          if (tail) ranges.push([tail.index, tail.index + tail[0].trimEnd().length]);
        }
        if (!ranges.length) continue;
        ranges.sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const range of ranges) {
          const last = merged.at(-1);
          if (last && range[0] < last[1]) last[1] = Math.max(last[1], range[1]);
          else merged.push(range);
        }
        const fragment = document.createDocumentFragment();
        let end = 0;
        for (const [start, stop] of merged) {
          fragment.append(text.slice(end, start), keep(text.slice(start, stop)));
          end = stop;
        }
        fragment.append(text.slice(end));
        node.replaceWith(fragment);
      }
    }
  }

  // ---------- 启动 ----------
  function boot() {
    AUDIO.init();
    refreshSound();
    $('top').insertAdjacentHTML('beforeend', '<button id="mobile-research" type="button" data-act="tech"></button>');
    $('topmenu').querySelector('[data-act="chron"]').insertAdjacentHTML('afterend', '<button type="button" data-act="honors">功业</button>');
    $('mobilebar').insertAdjacentHTML('beforeend', `
      <button id="cancelpreview" type="button" class="btn hidden" data-act="cancelpreview">取消预览</button>
      <div id="mapzoom" role="group" aria-label="地图缩放">
        <button type="button" class="btn" data-act="zoomin" aria-label="放大地图">＋</button>
        <button type="button" class="btn" data-act="zoomout" aria-label="缩小地图">－</button>
      </div>`);
    RENDER.init($('map'), $('mini'));
    applySettings();
    phone.addEventListener('change', () => {
      applyUISize(); refreshTop(); setMenu(false); setMini(false); revealSelection();
      if (!$('modal-bg').classList.contains('hidden')) {
        if ($('modal').querySelector('.tech-tree')) showTech();
        if ($('modal').querySelector('[data-general-roster]')) showGenerals();
        if ($('modal').querySelector('.court-page')) showCourt();
        if ($('modal').querySelector('.dip-page')) showDiplomacy();
        if ($('modal').querySelector('.city-overview')) showCities();
        const armies = $('modal').querySelector('.army-overview');
        if (armies) showArmies(armies.dataset.sort);
        if ($('modal').querySelector('.settings-body')) showSettings();
      }
    });
    titleScreen();
    withLoading('研墨铺纸，绘制天下舆图……', () => { GEO.generate(); ensureBase(); const [c, r] = GEO.nearestHex(100, 36); RENDER.centerOn(GEO.idx(c, r), 0.45); });
    bindInput();
    GAME.on('log', e => {
      if (batchingOrders) return;
      if (inTurn || RENDER.isAnimating()) { if (['war', 'big'].includes(e.type) || e.hot) deferredToasts.push(e); }
      else { if (majorSound(e)) AUDIO.play('major'); toast(e.text, e.type); }
    });
    GAME.on('battle', r => battleQueue.push(r));
    GAME.on('change', () => { if (!inTurn && !batchingMarch) refreshTop(); RENDER.markDirty(); });
    GAME.on('event', () => {});
  }

  function titleScreen() {
    AUDIO.setMusic('title');
    $('title').classList.remove('hidden');
    // 山水长卷：首次显示与窗口改变大小时重绘
    const paintScene = () => {
      if ($('title').classList.contains('hidden')) return;
      if (typeof INKART === 'undefined' || typeof INKART.scene !== 'function') {
        if (!titleScreen.warned) console.warn('首页山水绘制函数未载入。');
        titleScreen.warned = true;
        return;
      }
      INKART.scene($('titlescene'));
    };
    requestAnimationFrame(paintScene);
    if (!titleScreen.bound) { titleScreen.bound = true; let tm = 0; addEventListener('resize', () => { clearTimeout(tm); tm = setTimeout(paintScene, 150); }); }
    const hasAuto = !!localStorage.getItem(SAVE_PREFIX + 'auto');
    $('titlemenu').innerHTML = `
      ${hasAuto ? '<button data-t="continue">继续征程</button>' : ''}
      <div class="title-options" role="group" aria-labelledby="difficulty-label">
        <div class="title-label" id="difficulty-label">难度</div>
        <div class="diff">${DATA.DIFFICULTY.map((d, i) => `<button data-d="${i}" class="${i === difficulty ? 'on' : ''}" title="${esc(difficultyDescription(d, i))}">${d.name}</button>`).join('')}</div>
      </div>
      <div class="title-options" role="group" aria-labelledby="faction-label">
        <div class="title-label" id="faction-label">开局势力</div>
        <div class="diff">${DATA.FACTIONS.filter(f => ['song', 'liuqiu'].includes(f.id)).map(f =>
          `<button data-start-faction="${f.id}" aria-pressed="${f.id === openingFaction}" class="${f.id === openingFaction ? 'on' : ''}" title="${esc(DATA.FACTION_INFO[f.id])}">${f.name}</button>`).join('')}</div>
      </div>
      <button data-t="new">新开天下</button>
      <button data-t="load">读取存档</button>
      <button data-t="import">导入存档</button>
      <button data-t="hall">功业榜</button>
      <button data-t="help">玩法说明</button>
      <button data-t="changelog">更新记录<span class="changelog-new" hidden>新</span></button>`;
    refreshChangelogSeal();
    $('titlemenu').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.d) { difficulty = +b.dataset.d; titleScreen(); return; }
      if (b.dataset.startFaction) { openingFaction = b.dataset.startFaction; titleScreen(); return; }
      const t = b.dataset.t;
      if (t === 'new') showNewGame([]);
      if (t === 'continue') loadSlot('auto');
      if (t === 'load') showSave(true);
      if (t === 'import') $('importfile').click();
      if (t === 'hall') showHall();
      if (t === 'help') showHelp();
      if (t === 'changelog') showChangelog();
    };
  }

  function withLoading(text, fn) {
    $('loadtext').textContent = text;
    $('loading').classList.remove('hidden');
    setTimeout(() => {
      try { fn(); }
      catch (e) { console.error(e); noticeBox('此事未成', '请稍候重试。'); }
      finally { $('loading').classList.add('hidden'); }
    }, 30);
  }
  let baseBuilt = false;
  function ensureBase() { if (!baseBuilt) { RENDER.buildBase(); baseBuilt = true; } }
  function startNew(custom = []) {
    withLoading('排兵布阵，诸国就位……', () => {
      GAME.newGame({ difficulty, player: openingFaction, custom });
      ensureBase();
      enterGame();
      const yf = S().armies.find(a => a.f === P() && a.name === '岳家军') || S().armies.find(a => a.f === P());
      RENDER.centerOn(yf ? yf.tile : GAME.city(GAME.fac(P()).capital).tile, phone.matches ? 1.15 : 1.3);
      if (yf) select({ type: 'army', id: yf.id, tile: yf.tile });
      processPending();
    });
  }
  const customRoles = { military: '武将', civil: '文官', both: '兼资' };
  const customStats = Object.keys(GAME.STAT_NAME);
  const customTotal = draft => customStats.reduce((sum, key) => sum + draft[key], 0);
  const customDifference = (draft, tier) => GAME.customPoints(tier, draft.age) - customTotal(draft);
  const customPointHint = difference => difference > 0 ? `还差 ${difference} 点` : difference < 0 ? `超出 ${-difference} 点` : '';
  function customGrowthText(g) {
    const { exp, step } = g.growth ?? GAME.customGrowth();
    return `每级 +${step} · 阅历 ×${exp}`;
  }
  function newCustomDraft() {
    const { defaultAge: age, defaultMilitary } = DATA.CUSTOM;
    const draft = { ...defaultMilitary, name: '', role: 'military', female: false, age,
      home: DATA.CITIES.find(c => c.f === openingFaction && c.cap).name, skill: '骁勇' };
    const difference = customDifference(draft, difficulty);
    const share = Math.trunc(difference / customStats.length), remainder = difference % customStats.length;
    customStats.forEach((key, i) => { draft[key] += share + (i < Math.abs(remainder) ? Math.sign(remainder) : 0); });
    return draft;
  }
  function draftArt(draft) {
    const role = draft.role === 'both' ? GAME.civil(draft) ? 'civil' : 'military' : draft.role;
    return PORTRAIT.genericKeys('han', draft.female, role, draft.age);
  }
  function showNewGame(drafts) {
    const limit = EVENTS.customSlots();
    const honors = EVENTS.customSlotHonors().map(h => `「${esc(h.name)}」${h.earned ? '（已得）' : ''}`).join('、');
    const needsEdit = drafts.some(g => customDifference(g, difficulty));
    openModal(`<h1>自创将领</h1><p>${DATA.FACTIONS.find(f => f.id === openingFaction).name} · 已录 ${drafts.length} / ${limit} 员</p>
      <p class="note">达成${honors}，以后开局各多一个名额。</p>
      ${drafts.map((g, i) => `<div class="row"><b>${esc(g.name)}</b><span class="grow">${customRoles[g.role]}${customDifference(g, difficulty) ? ' · ' + customPointHint(customDifference(g, difficulty)) : ''}</span>
        <button type="button" class="btn sm" data-edit-custom="${i}">修改</button></div>`).join('')}
      <div class="btns"><button class="btn" data-new-custom ${disabledBecause(drafts.length >= limit ? '已满自创名额' : '')}>添一员</button>
      <button class="btn red" data-new-start ${disabledBecause(needsEdit ? '请先按当前难度调整已录将领的属性点数' : '')}>${drafts.length ? '开局' : '跳过并开局'}</button></div>`, { width: '500px' });
    $('modal').onclick = e => {
      if (e.target.closest('[data-new-start]')) { closeModal(); startNew(drafts); }
      const edit = e.target.closest('[data-edit-custom]');
      if (!edit && !e.target.closest('[data-new-custom]')) return;
      const index = edit ? +edit.dataset.editCustom : drafts.length;
      editCustom(edit ? { ...drafts[index] } : newCustomDraft(), (draft, tier) => {
        if (drafts.some((g, i) => i !== index && g.name === draft.name)) return '此名已录';
        difficulty = tier;
        drafts[index] = draft;
        showNewGame(drafts);
        return '';
      }, () => showNewGame(drafts));
    };
  }
  function editCustom(draft, done, back, fixed = false) {
    const { ages, minStat, maxStat } = DATA.CUSTOM;
    const options = (values, selected) => values.map(([v, label]) =>
      `<option value="${v}" ${v === selected ? 'selected' : ''}>${label}</option>`).join('');
    let index = Math.max(0, draftArt(draft).indexOf(draft.art)), keys = [], tier = difficulty;
    const form = `<h1>${fixed ? '录用应募者' : '自创将领'}</h1><form id="custom-form" class="custom-form">
      <label>姓名 <input name="name" maxlength="14" value="${esc(draft.name)}" required></label>
      ${fixed ? `<p>${customRoles[draft.role]} · ${esc(GAME.city(draft.home).name)}籍 · ${draft.age} 岁</p>` : `
      <div class="custom-fields"><label>文武 <select name="role">${options(Object.entries(customRoles), draft.role)}</select></label>
      <label>性别 <select name="female">${options([['0','男'],['1','女']], draft.female ? '1' : '0')}</select></label>
      <label>难度 <select name="difficulty">${options(DATA.DIFFICULTY.map((d, i) => [i, d.name]), tier)}</select></label>
      <label>籍贯 <select name="home">${options(DATA.CITIES.filter(c => c.f === openingFaction).map(c => [esc(c.name), esc(c.name)]), draft.home)}</select></label>
      <label class="custom-field-wide">年龄 <select name="age">${options(Object.entries(ages).map(([age, info]) => [+age, info.label]), draft.age)}</select></label></div>`}
      <div class="custom-fields">${customStats.map(k => `<label>${GAME.STAT_NAME[k]} <input type="number" name="${k}" value="${draft[k]}" min="${minStat}" max="${maxStat}" required ${fixed ? 'readonly' : ''}></label>`).join('')}</div>
      <p class="note" data-custom-total></p>
      ${fixed ? `<p>特技 · ${esc(draft.skill)}</p>` : '<label>特技 <select name="skill"></select></label>'}
      <div class="row custom-art"><button type="button" class="btn" data-art="-1" aria-label="前一幅画像">前一幅</button><img alt="所选画像" width="96" height="96"><button type="button" class="btn" data-art="1" aria-label="后一幅画像">后一幅</button></div>
      <p class="neg" data-custom-error role="status"></p>
      </form>`;
    const footer = `<button type="button" class="btn" data-custom-back>返回</button>
      <button class="btn red" type="submit" form="custom-form">${fixed ? '录用' : '录入名册'}</button>`;
    openModal(form, { width: '550px', sheet: fixed, footer });
    const node = $('custom-form'), err = node.querySelector('[data-custom-error]');
    $('modal').querySelector('[data-custom-back]').onclick = back;
    function update() {
      const data = new FormData(node);
      draft.name = data.get('name');
      if (!fixed) {
        for (const k of ['age', ...customStats]) draft[k] = +data.get(k);
        tier = +data.get('difficulty');
        draft.home = data.get('home');
        draft.female = data.get('female') === '1';
        draft.role = data.get('role');
        const skills = GAME.customSkills(draft.role);
        draft.skill = skills.includes(data.get('skill')) ? data.get('skill') : skills.includes(draft.skill) ? draft.skill : skills[0];
        node.elements.skill.innerHTML = options(skills.map(k => [k, k]), draft.skill);
      }
      const total = customTotal(draft), target = GAME.customPoints(tier, draft.age);
      const hint = customPointHint(target - total);
      node.querySelector('[data-custom-total]').textContent = fixed ? `四维合计 ${total} · ${customGrowthText(draft)}` :
        `已配 ${total} / ${target}${hint ? ' · ' + hint : ''}`;
      keys = draftArt(draft);
      index = keys.length ? (index + keys.length) % keys.length : 0;
      draft.art = keys[index];
      const img = node.querySelector('img');
      img.hidden = !draft.art;
      if (draft.art) img.src = 'portraits/' + draft.art + '.webp';
      for (const b of node.querySelectorAll('[data-art]')) {
        b.disabled = keys.length < 2;
        b.dataset.disabledReason = '暂无其他画像';
      }
      showDisabledReasons(node);
    }
    update();
    node.oninput = () => { err.textContent = ''; update(); };
    node.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.art) { index += +b.dataset.art; update(); }
    };
    node.onsubmit = e => {
      e.preventDefault(); update();
      const named = GAME.customName(draft.name, !fixed);
      let reason = named.reason;
      if (!reason && !fixed && customDifference(draft, tier)) reason = `四项属性加起来必须是 ${GAME.customPoints(tier, draft.age)}。`;
      if (!reason && !fixed && draft.role !== 'both' && GAME.civil(draft) !== (draft.role === 'civil')) reason = '属性分配必须符合所选的文官或武将类型。';
      if (!reason) {
        draft.name = named.name;
        reason = done(draft, tier);
      }
      err.textContent = reason || '';
      if (reason) err.scrollIntoView({ block: 'nearest' });
    };
  }
  function showHire() {
    const roster = S().hireList, F = GAME.fac(P()), cost = GAME.hireCost();
    const used = S().flags.hireYear === S().year;
    const reason = used ? '今年已张榜，来年可再招贤。' : fundsShortfall(F.gold, cost);
    const board = `<p>每年可招贤一次，从三名应募者中选一人，录用后可更改姓名和画像。</p>
      <dl class="hire-metrics"><div><dt>张榜所费</dt><dd>${fmtAmount(cost)} 贯</dd></div>
        <div><dt>府库现存</dt><dd class="${F.gold < cost ? 'neg' : ''}">${fmtAmount(F.gold)} 贯</dd></div>
        <div><dt>今年榜期</dt><dd>${used ? '已张' : '未张'}</dd></div></dl>
      <div class="sheet-primary"><button class="btn red" data-hire-open ${disabledBecause(reason)}>张榜 · ${fmtAmount(cost)} 贯</button></div>`;
    const candidates = () => `<div class="hire-candidates">${roster.map((g, i) => `<article class="hire-candidate">
      ${PORTRAIT.img({ ...g, art: draftArt(g)[0] }, 48, 'alt=""')}
      <div><strong>${esc(g.name)}</strong> <span class="note">${customRoles[g.role]}</span><div class="note hire-skills">
        ${Object.entries(GAME.STAT_NAME).map(([key, label]) => `<span>${label} ${g[key]}</span>`).join('')}</div>
        <div class="note">${customGrowthText(g)}</div></div>
      <button class="btn sm" data-hire-choose="${i}">择录</button></article>`).join('')}</div>`;
    openModal(`<h1>招贤榜</h1>${roster ? candidates() : board}
      <div class="sheet-links">${roster ? '<button class="btn text-action" data-hire-decline>全部不录用</button>' : ''}
        <button class="btn text-action" data-act="gens">返回名册</button></div>`, { width: '550px', sheet: true });
    $('modal').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-hire-open') && GAME.openHire()) { refreshTop(); showHire(); }
      if (b.hasAttribute('data-hire-decline')) { S().hireList = null; showGenerals(); }
      if (b.dataset.hireChoose != null) {
        const i = +b.dataset.hireChoose;
        editCustom({ ...roster[i] }, d => {
          if (!GAME.acceptHire(i, d.name, d.art)) return '此人暂不可录。';
          showGenerals(); return '';
        }, showHire, true);
      }
    };
  }
  function engage(aid, tile) {
    const a = GAME.army(aid);
    if (!a) return;
    AUDIO.beginReplay();
    RENDER.centerOn(tile);
    const resolve = opts => {
      if (!opts) { refreshSide(); refreshTop(); setTimeout(processPending, 10); return; }
      if (!GAME.army(aid)) return;
      GAME.takeAnim();
      const snap = RENDER.snapshot();
      const rep = GAME.attack(a, tile, opts);
      a.path = [];
      if (rep && rep.win) guide('battle');
      const evs = GAME.takeAnim();
      RENDER.play(snap, evs, Math.max(animSpeed, 1), () => {
        afterAction(true);
        const still = GAME.army(aid);
        if (still && sel && sel.type === 'army' && sel.id === aid) { sel.tile = still.tile; RENDER.state.sel = { tile: still.tile, army: still.id }; showSavedPath(); }
        else if (!still && sel && sel.id === aid) select(null);
        refreshSide(); refreshTop(); flushDeferred(); setTimeout(processPending, 30);
      });
    };
    if (SET.decisiveBattle === 'auto' && !GAME.cityAt(tile)) {
      const chance = GAME.winChance(GAME.previewBattle(a, tile, {}).r);
      if (chance >= 0.9) {
        toast(`胜算 ${Math.round(chance * 100)}%，已自动决战`);
        resolve({});
        return;
      }
    }
    TACTIC.prebattle(a, tile, resolve);
  }
  function enterGame() {
    marchEngagements = [];
    GAME.hooks.engage = true;
    GAME.hooks.defend = (a, tile) => SET.defend === 'all' || (SET.defend === 'city' && !!GAME.cityAt(tile) && GAME.cityAt(tile).f === P());
    $('title').classList.add('hidden');
    for (const id of ['top', 'side', 'endturn', 'minimap', 'mobilebar']) $(id).classList.remove('hidden');
    setMenu(false); setMini(false);
    RENDER.buildPolitical(); RENDER.buildFog();
    refreshTop(); refreshSide();
    $('pseal').textContent = GAME.fac(P()).seal;
    $('pseal').style.background = GAME.fac(P()).color;
    updateSoundMood();
  }

  function refreshSound() {
    const muted = AUDIO.getSettings().muted;
    $('sound-toggle').textContent = muted ? '静' : '声';
    $('sound-toggle').setAttribute('aria-pressed', String(muted));
    $('sound-toggle').title = muted ? '恢复声音 (N)' : '静音 (N)';
    const toggle = $('modal').querySelector('[data-sound-switch]');
    if (toggle) {
      toggle.textContent = muted ? '已静音' : '静音';
      toggle.setAttribute('aria-pressed', String(muted));
    }
  }
  function toggleSound() {
    AUDIO.setSetting('muted', !AUDIO.getSettings().muted);
    refreshSound();
  }
  function updateSoundMood() {
    if (!AUDIO.supported() || !S()) return;
    const state = S(), player = P(), capital = GAME.city(GAME.fac(player).capital);
    const besieged = capital?.f === player && GEO.NBR[capital.tile].some(t => {
      const army = GAME.armyAt(t);
      return army && GAME.atWar(player, army.f);
    });
    const losses = new Set();
    for (let i = state.log.length - 1; i >= 0; i--) {
      const row = state.log[i];
      if ((state.turn - row.t) * state.scale > 180) break;
      if (row.kind === 'cityLost') losses.add(state.cities[row.city]?.name ?? row.city);
      else if (row.kind == null && row.type === 'war') {
        const legacy = row.text.match(/^(.+)失守于【/);
        if (legacy) losses.add(legacy[1]);
      }
      if (losses.size >= 3) break;
    }
    const war = Object.values(state.factions).some(f => f.alive && !f.rebel && f.id !== player && GAME.atWar(player, f.id));
    AUDIO.setMusic(state.flags.league?.stage === 'war' || besieged || losses.size >= 3 ? 'crisis' : war ? 'war' : 'peace');
  }

  // ---------- 顶栏 ----------
  function researchProgress(F, inc) {
    const tech = TECH[F.research];
    const cost = tech ? GAME.techCost(P(), F.research) : 0;
    const eta = tech && inc.sci > 0 ? Math.max(1, Math.ceil((cost - F.sci) / (inc.sci * GAME.E()))) : 0;
    return { tech, cost, eta, pct: cost ? GAME.clamp(F.sci / cost * 100, 0, 100) : 0 };
  }
  function capitalProgress() {
    const caps = S().cities.filter(c => c.origCap);
    return caps.filter(c => c.f === P()).length + '/' + caps.length;
  }
  function cityProgress() {
    return GAME.citiesOf(P()).length + '/' + S().cities.filter(c => c.f).length;
  }
  function showTreasury() {
    const F = GAME.fac(P()), inc = F.income || {};
    const { tech, cost, eta, pct } = researchProgress(F, inc);
    const amount = fmtAmount;
    const row = (label, value) => `<div class="row"><span class="grow">${label}</span><strong>${value}</strong></div>`;
    const resource = (name, value, unit, detail) => `<section class="treasury-group"><div class="sec">${name}<span class="r">${amount(value)} ${unit}</span></div>${detail}</section>`;
    const trib = inc.trib || 0;
    const { gold, food, governance } = GAME.factionUpkeep(P());
    const deficit = (inc.gold != null && inc.gold + trib < gold + governance) || (inc.food != null && inc.food < food);
    const reward = GAME.hostReward();
    openModal(`<h1>府库</h1>
      <p class="note treasury-date">公元 ${S().year} 年 · ${GAME.dateStr()} · 第 ${S().turn + 1} ${TU()}</p>
      ${deficit ? '<div class="treasury-alert"><button class="btn sm" type="button" data-act="armies">军费过高，可以遣散部分兵营</button></div>' : ''}
      <div class="treasury-grid">
        ${resource('钱', F.gold, '贯', row('收入 / 周', weekly(inc.gold)) + (inc.markets ? row('其中互市 / 周', weekly(inc.markets)) : '') + row('军费、俸禄与营缮 / 周', weekly(gold)) +
          (governance ? row('治理支出 / 周', weekly(governance)) : '') + row('每周岁币', `${weekly(trib)} 贯`) +
          `<button class="btn sm" data-act="reward-host" ${reward.ok ? '' : `disabled title="${esc(reward.msg)}"`}>犒赏三军${reward.cost ? ' ' + reward.cost + ' 贯' : ''}</button>`)}
        ${resource('粮', F.food, '石', row('诸州输粮 / 周', weekly(inc.food)) + row('军粮 / 周', weekly(food)) + row('粮食上限', fmtAmount(GAME.foodStorage(P()))))}
        ${resource('兵源', F.man, '', row('增兵源 / 周', weekly(inc.man)) + row('募兵每营', '耗 5（约五百人）'))}
        ${resource('马', F.horse, '匹', row('入马 / 周', weekly(inc.horse)) + row('骑兵每营', '耗 3 匹'))}
        ${resource('铁', F.iron, '', row('入铁 / 周', weekly(inc.iron)) + row('甲骑、火器每营', '耗 2'))}
        <section class="treasury-group"><div class="sec">研究<span class="r">${tech ? esc(tech.name) : '未定'}</span></div>
        ${row('文教 / 周', weekly(inc.sci))}
        ${tech ? row('研究进度', `${amount(F.sci)} / ${cost}${eta ? ' · 余 ' + eta + TU() : ''}`) + meter(pct, 100, 'gold') : ''}
        ${row('原都城', capitalProgress())}${row('城池', cityProgress())}</section>
      </div>`, { width: '620px' });
  }
  function refreshTop() {
    if (!S()) return;
    const F = GAME.fac(P()), inc = F.income || {};
    $('date').textContent = phone.matches ? GAME.dateStr(S().year, S().season) : GAME.dateStr();
    $('subdate').textContent = `公元 ${S().year} 年 · 第 ${S().turn + 1} 周`;
    $('menu-week').textContent = `第 ${S().turn + 1} 周`;
    $('endbtn').querySelector('span').textContent = inTurn ? '结算中' : '结束本周';
    const C = S().court;
    $('courtbox').innerHTML = C ? `<span class="k">权威</span> <b>${Math.round(C.auth)}</b><div class="lean"><i style="left:${(C.lean + 100) / 2}%"></i></div><span class="k">${C.lean > 20 ? '朝议主战' : C.lean < -20 ? '朝议主和' : '朝议未决'}</span>` : '';
    const gnet = (inc.gold || 0) - (inc.upkeep || 0) + (inc.trib || 0), fnet = (inc.food || 0) - (inc.foodUp || 0);
    const { tech: r, eta, pct } = researchProgress(F, inc);
    if (phone.matches) {
      const stats = [['钱', F.gold, gnet], ['粮', F.food, fnet], ['兵', F.man, inc.man], ['马', F.horse, inc.horse], ['铁', F.iron, inc.iron]];
      $('res').innerHTML = stats.map(([label, value, rate]) => `<button type="button" class="rbox resource-cell" data-act="treasury" aria-label="${label} ${fmtShort(value)}，查看府库">
        <span class="k">${label}${rate ? ` <span aria-hidden="true" class="${rate > 0 ? 'pos' : 'neg'}">${rate > 0 ? '▲' : '▼'}</span>` : ''}</span>
        <b class="${label === '钱' && value <= 0 ? 'neg' : ''}">${fmtShort(value)}</b></button>`).join('');
      $('mobile-research').style.setProperty('--research-pct', pct + '%');
      $('mobile-research').innerHTML = r ? `<strong>${esc(r.name)}</strong><span>${eta ? '余 ' + eta + TU() : '待计'}</span>` : '研究未定';
    } else $('res').innerHTML = `
      <button type="button" data-act="treasury" class="rbox resource-cell" title="收入 ${weekly(inc.gold)}，军费、俸禄、营缮与治理 ${weekly(inc.upkeep)}，岁币每周 ${weekly(inc.trib)} 贯。点按查看府库"><span class="k">钱</span> <b>${fmt(F.gold)}</b> <span class="d ${gnet >= 0 ? 'pos' : 'neg'}">${weekly(gnet)}/周</span></button>
      <button type="button" data-act="treasury" class="rbox resource-cell" title="诸州输粮 ${weekly(inc.food)}，军粮 ${weekly(inc.foodUp)}。点按查看府库"><span class="k">粮</span> <b>${fmt(F.food)}</b> <span class="d ${fnet >= 0 ? 'pos' : 'neg'}">${weekly(fnet)}/周</span></button>
      <div class="rbox" title="每营需兵源 5（约五百人）；每周 +${weekly(inc.man)}"><span class="k">兵源</span> <b>${fmt(F.man)}</b></div>
      <div class="rbox" title="骑兵每营耗马 3；每周 +${weekly(inc.horse)}"><span class="k">马</span> <b>${fmt(F.horse)}</b></div>
      <div class="rbox" title="甲骑、火器每营耗铁 2；每周 +${weekly(inc.iron)}"><span class="k">铁</span> <b>${fmt(F.iron)}</b></div>
      <div class="rbox" data-act="tech" style="cursor:pointer" title="每周文教 ${weekly(inc.sci)}"><span class="k">研究</span> <b style="font-size:14px">${r ? r.name : '<span class=neg>未定</span>'}</b> <span class="d">${r ? eta + TU() : ''}</span>
        <div class="bar"><i style="width:${pct}%"></i></div></div>
      <div class="rbox" title="攻占诸国原都城可获万国来朝"><span class="k">都城</span> <b>${capitalProgress()}</b></div>
      <div class="rbox" title="占领所有有主城池即可一统天下"><span class="k">城池</span> <b>${cityProgress()}</b></div>`;
    const idle = S().armies.filter(a => a.f === P() && a.mp > 0 && !(a.path && a.path.length) && !a.sentry).length;
    const routed = S().armies.filter(a => a.f === P() && a.path && a.path.length && a.mp > 0).length;
    const idleC = GAME.citiesOf(P()).filter(GAME.needsConstruction).length;
    const reminders = [
      idleC && `<button type="button" data-act="nextcity" title="下一座空闲城">${idleC} 城可营造<span class="keyhint">（Q）</span></button>`,
      idle && `<button type="button" data-act="nextidle" title="下一支待命军团">${idle} 军待命<span class="keyhint">（Tab）</span></button>`,
      routed && `<button type="button" data-act="nextrouted" title="下一支待续军团">${routed} 军待续</button>`,
    ].filter(Boolean).join('<span class="idle-divider" aria-hidden="true">·</span>');
    const taskLabel = '待办 ' + taskGroups().reduce((n, group) => n + group.items.length, 0);
    $('top-tasks').textContent = $('menu-tasks').textContent = taskLabel;
    $('idlehint').innerHTML = reminders + (routed ? '<button type="button" class="continue-all" data-act="contall">全军继续<span class="keyhint">（C）</span></button>' : '');
  }

  // ---------- 输入 ----------
  function setPendingTarget(t) {
    pendingTarget = t;
    $('cancelpreview').classList.toggle('hidden', t < 0);
    renderOrderBar();
  }
  function cancelPreview() { setPendingTarget(-1); showSavedPath(); RENDER.markDirty(); }
  function zoomCenter(factor) { RENDER.zoomAt(innerWidth / 2, innerHeight / 2, factor); }
  function setMenu(open) { $('menutoggle').setAttribute('aria-expanded', open); }
  function setMini(open) {
    $('maptoggle').setAttribute('aria-expanded', open);
    $('minimap').classList.toggle('mini-open', open);
    if (open) RENDER.markDirty();
  }
  function setDrawer(open) {
    const button = $('drawertoggle');
    button.setAttribute('aria-expanded', open);
    button.textContent = open ? '收起详情' : '详情';
    $('side').classList.toggle('drawer-closed', !open);
    renderOrderBar();
    requestAnimationFrame(revealSelection);
  }
  // ---------- 手机军令条：选中我军后代替详情抽屉，地图保持可见 ----------
  function myArmySel() { if (!sel || sel.type !== 'army') return null; const a = GAME.army(sel.id); return a && a.f === P() ? a : null; }
  function renderOrderBar() {
    const bar = $('orderbar');
    const a = phone.matches && S() ? myArmySel() : null;
    const drawerOpen = !$('side').classList.contains('drawer-closed') && !$('side').classList.contains('hidden');
    if (!a || drawerOpen) { bar.classList.add('hidden'); return; }
    const g = a.gen != null ? GAME.gen(a.gen) : null;
    const c = GAME.cityAt(a.tile);
    const head = `<div class="ob-head">${g ? PORTRAIT.img(g, 34) : ''}<div><b>${esc(GAME.armyName(a))}</b><span class="note">${a.units.length} 营 · ${fmt(GAME.sumStr(a.units, a.f))} 人 · 行军力 ${Math.round(a.mp * 10) / 10}/${GAME.armyMP(a)} · 士气 ${Math.round(a.morale)}</span></div>${c ? '<button type="button" class="btn" data-act="inspect-town">城池</button>' : ''}</div>`;
    let body;
    if (pendingTarget >= 0) {
      const t = pendingTarget, c = GAME.cityAt(t), ea = GAME.armyAt(t);
      const enemy = (ea && ea.f !== P() && GAME.atWar(P(), ea.f)) || (c && c.f !== P() && GAME.atWar(P(), c.f));
      const where = c?.name || (S().explored[t] ? GAME.frontierAt(t)?.name : '') || GEO.TERRAIN[GEO.terrain[t]].name;
      const pt = RENDER.state.pathTurns || [];
      body = `<div class="ob-msg">${enemy ? '<span class="neg">进攻</span> ' : '前往 '}<b>${esc(where)}</b>　${arrivalText(t, pt)}${enemy ? '　胜算 ' + odds(a, t) : ''}</div>
        <div class="ob-btns">${S().explored[t] ? `<button class="btn" data-act="terrain" data-arg="${t}">地势</button>` : ''}<button class="btn" data-act="cancelpreview">取消</button><button class="btn red ob-go" data-act="go">${enemy ? '进攻' : '出发'}</button></div>`;
    } else {
      const routed = !!a.path?.length;
      const foundation = GAME.frontierAt(a.tile)?.kind === 'foundation';
      body = `<div class="ob-msg note">${moveMode ? '轻点地图选择目标格' : '可轻点目标格预览路线'}</div>
        <div class="ob-btns">${routed ? `<button class="btn red" data-act="cont" ${disabledBecause(a.mp > 0 ? '' : '本周行军力已尽')}>继续行军</button>` : ''}<button class="btn ${routed ? '' : 'red'}" data-act="movemode" aria-pressed="${moveMode}" ${GAME.trainingArmy(a) ? 'disabled title="有营正在换装，军团必须留在原城"' : ''}>行军</button><button class="btn" data-act="drawertoggle">${foundation ? '地基' : '详情'}</button><button class="btn" data-act="desel" aria-label="取消选择">×</button></div>`;
    }
    bar.innerHTML = head + body;
    layoutText(bar);
    showDisabledReasons(bar);
    bar.classList.remove('hidden');
    requestAnimationFrame(revealSelection);
  }
  // 平滑移镜，避免画面一下子跳开
  let panAnim = 0;
  function smoothPan(dy) {
    cancelAnimationFrame(panAnim);
    const t0 = performance.now(), dur = 240; let done = 0;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      RENDER.pan(0, (e - done) * dy); done = e;
      if (k < 1) panAnim = requestAnimationFrame(step);
    };
    panAnim = requestAnimationFrame(step);
  }
  function revealSelection() {
    if (!phone.matches || !sel || $('side').classList.contains('hidden')) return;
    // 底部遮挡物：详情抽屉或军令条，取较高者
    let bottom = innerHeight;
    for (const id of ['side', 'orderbar']) {
      const el = $(id); if (el.classList.contains('hidden') || el.classList.contains('drawer-closed')) continue;
      const r = el.getBoundingClientRect(); if (r.height) bottom = Math.min(bottom, r.top);
    }
    if (bottom >= innerHeight) return;
    const top = $('top').getBoundingClientRect().bottom;
    const sy = (RENDER.ty(sel.tile) - RENDER.cam.y) * RENDER.cam.z;
    // 只在选中格确实被挡住时才移镜，且平滑过渡
    if (sy > bottom - 30 || sy < top + 24) smoothPan((top + bottom) / 2 - sy);
  }
  function preventPageZoom() {
    // iOS WebKit still exposes pinch as a gesture event over scrollable UI.
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(name, e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    }
  }
  function bindInput() {
    preventPageZoom();
    const cv = $('map');
    const pointers = new Map();
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const point = e => ({ x: e.clientX, y: e.clientY });
    let dragged = false, pinched = false, held = false, lastHover = -1, tipTimer, holdTimer;
    cv.addEventListener('pointerdown', e => {
      if (RENDER.isAnimating()) { RENDER.skipAnim(); return; }
      if (pointers.size && (e.pointerType !== 'touch' || [...pointers.values()][0].type !== 'touch')) return;
      clearTimeout(holdTimer);
      if (!pointers.size) { dragged = false; pinched = false; held = false; }
      pointers.set(e.pointerId, { ...point(e), button: e.button, type: e.pointerType });
      if (pointers.size > 1) pinched = true;
      else if (e.button === 0) {
        const t = RENDER.tileAtScreen(e.clientX, e.clientY);
        if (S()?.explored[t]) holdTimer = setTimeout(() => {
          held = true;
          $('tip').classList.add('hidden');
          showTileTerrain(t);
        }, 550);
      }
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      const next = point(e);
      if (p && held) return;
      if (p && pinched) {
        const [one, two] = pointers.values();
        const before = two ? distance(one, two) : 0;
        Object.assign(p, next);
        if (before > 0 && (p === one || p === two)) {
          const after = distance(one, two);
          if (after > 0) RENDER.zoomAt((one.x + two.x) / 2, (one.y + two.y) / 2, after / before);
        }
        return;
      }
      if (p && p.button === 0) {
        const dx = next.x - p.x, dy = next.y - p.y;
        const moved = p.type === 'mouse' ? Math.abs(dx) + Math.abs(dy) > 5 : distance(p, next) > 8;
        if (dragged || moved) {
          clearTimeout(holdTimer);
          dragged = true;
          RENDER.pan(dx, dy);
          Object.assign(p, next);
          cv.style.cursor = 'grabbing';
        }
        return;
      }
      if (e.pointerType === 'touch' || !S()) return;
      clearTimeout(tipTimer);
      const t = RENDER.tileAtScreen(next.x, next.y);
      if (t !== lastHover) { lastHover = t; hover(t); }
    });
    const finishPointer = e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      clearTimeout(holdTimer);
      pointers.delete(e.pointerId);
      cv.style.cursor = moveMode ? 'crosshair' : 'default';
      if (e.type !== 'pointerup' || dragged || pinched || held || !S()) return;
      if (p.type !== 'mouse' && distance(p, point(e)) > 8) return;
      if (document.elementFromPoint(e.clientX, e.clientY) !== cv) return;
      const armyHit = p.button === 0 && !moveMode ? RENDER.armyAtScreen(e.clientX, e.clientY) : null;
      const t = armyHit?.tile ?? RENDER.tileAtScreen(e.clientX, e.clientY);
      if (t < 0) return;
      if (p.button === 2 || (p.button === 0 && moveMode && !phone.matches)) orderMove(t);
      else if (p.button === 0) clickTile(t, p.type !== 'mouse', armyHit);
      if (p.type !== 'mouse') {
        clearTimeout(tipTimer);
        lastHover = -1;
        hover(t, false);
        tipTimer = setTimeout(() => {
          $('tip').classList.add('hidden');
          RENDER.state.hover = -1;
          RENDER.markDirty();
        }, 2800);
      }
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(name, finishPointer);
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('wheel', e => { e.preventDefault(); RENDER.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
    window.addEventListener('keydown', e => {
      if (e.key.toLowerCase() === 'n' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
          !e.target.closest?.('input, select, textarea, [contenteditable]')) {
        toggleSound(); e.preventDefault(); return;
      }
      if (!S() || !$('title').classList.contains('hidden')) return;
      if (e.target.tagName === 'INPUT' || $('tac-bg')?.classList.contains('hidden') === false) return;
      const modalOpen = !$('modal-bg').classList.contains('hidden');
      if (RENDER.isAnimating()) { if (e.key === ' ' || e.key === 'Escape' || e.key === 'Enter') { RENDER.skipAnim(); e.preventDefault(); } return; }
      if (e.key === 'Escape') { if (modalOpen) closeModal(); else if (pendingTarget >= 0) cancelPreview(); else { moveMode = false; select(null); } return; }
      if (modalOpen) return;
      const k = e.key;
      if (k === 'Enter') { endTurn(); e.preventDefault(); }
      else if (k === 'Tab') { nextIdle(); e.preventDefault(); }
      else if (k === 'q' || k === 'Q') nextIdleCity();
      else if (k === 'c' || k === 'C') { if (sel && sel.type === 'army' && GAME.army(sel.id) && (GAME.army(sel.id).path || []).length && !e.shiftKey) continueArmies([sel.id]); else continueAll(); }
      else if (k === 'm' || k === 'M') { if (sel && sel.type === 'army') { moveMode = !moveMode; cv.style.cursor = moveMode ? 'crosshair' : 'default'; refreshSide(); } }
      else if (k === 'ArrowLeft' || k === 'a') RENDER.pan(120, 0);
      else if (k === 'ArrowRight' || k === 'd') RENDER.pan(-120, 0);
      else if (k === 'ArrowUp' || k === 'w') RENDER.pan(0, 120);
      else if (k === 'ArrowDown' || k === 's') RENDER.pan(0, -120);
      else if (k === '=' || k === '+') zoomCenter(1.2);
      else if (k === '-') zoomCenter(1 / 1.2);
      else if (k === ' ' && sel && sel.type === 'army') { const a = myArmySel(); if (a) { sentryOrder(a); nextIdle(); } e.preventDefault(); }
    });
    // 小地图
    const mm = $('minimap');
    const mmMove = e => {
      const r = $('mini').getBoundingClientRect();
      const wx = (e.clientX - r.left) * RENDER.BW / r.width;
      const wy = (e.clientY - r.top) * RENDER.BH / r.height;
      RENDER.cam.x = wx - innerWidth / 2 / RENDER.cam.z;
      RENDER.cam.y = wy - innerHeight / 2 / RENDER.cam.z;
      RENDER.pan(0, 0);
    };
    let mmPointer = null;
    mm.addEventListener('pointerdown', e => {
      if (mmPointer !== null) return;
      if (RENDER.isAnimating() && e.pointerType !== 'mouse') { RENDER.skipAnim(); return; }
      mmPointer = e.pointerId;
      mm.setPointerCapture(mmPointer);
      mmMove(e);
    });
    mm.addEventListener('pointermove', e => { if (e.pointerId === mmPointer) mmMove(e); });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      mm.addEventListener(name, e => { if (e.pointerId === mmPointer) mmPointer = null; });
    }
    // 委托
    document.body.addEventListener('click', e => {
      const el = e.target.closest('[data-act]'); if (!el) return;
      if (el.id !== 'menutoggle' && el.closest('#topmenu')) setMenu(false);
      act(el.dataset.act, el.dataset.arg, el, e);
    });
    document.body.addEventListener('pointerdown', e => {
      if (!e.target.closest('#top')) setMenu(false);
    });
    $('side').addEventListener('change', e => {
      if (!e.target.matches('[data-recruit-count]')) return;
      const cost = e.target.closest('.recruit-row').querySelector('[data-recruit-cost]');
      cost.textContent = recruitCostText(JSON.parse(cost.dataset.cost), Number(e.target.value));
    });
    $('modal').addEventListener('input', e => {
      const input = e.target;
      if (input.matches('[data-gov-delegate], [data-gov-martial]')) {
        const key = input.hasAttribute('data-gov-delegate') ? 'govDelegate' : 'govIncludeMartial';
        SET[key] = input.checked;
        saveSettings();
        return;
      }
      if (!input.dataset.volume) return;
      AUDIO.setSetting(input.dataset.volume, input.valueAsNumber / 100);
      input.nextElementSibling.value = input.value + '%';
    });
    $('endbtn').onclick = endTurn;

    $('importfile').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      const failed = () => noticeBox('读取存档失败', '无法读取此存档，请选择其他存档。');
      rd.onerror = failed;
      rd.onload = async () => {
        let txt;
        try { txt = await unpackSave(String(rd.result).trim()); }
        catch (err) { failed(); return; }
        withLoading('正在读取存档……', () => {
          try { GAME.deserialize(txt); }
          catch (err) { failed(); return; }
          ensureBase(); enterGame(); centerCapital(); toast('存档已导入');
        });
      };
      rd.readAsText(f); e.target.value = '';
    };
    $('modal-bg').addEventListener('click', e => { if (e.target.id === 'modal-bg' && !modalLocked) closeModal(); });
  }

  function hover(t, previewPath = true) {
    RENDER.state.hover = t;
    const tip = $('tip');
    if (t < 0 || !S().explored[t]) { tip.classList.add('hidden'); if (previewPath) RENDER.state.path = null; RENDER.markDirty(); return; }
    const tr = GEO.TERRAIN[GEO.terrain[t]];
    const own = livingTileOwner(t), c = GAME.cityAt(t), a = GAME.armyAt(t);
    const y = GAME.tileYield(t);
    const pass = GEO.passAt(t);
    let h = `<b>${pass ? pass.name + ' · ' : ''}${tr.name}</b>${GEO.river[t] ? ' · 临河' : ''}${GEO.resource[t] ? ' · <span class=skill>' + GEO.resource[t] + '</span>' : ''}`;
    if (!GEO.isWater(t)) h += `<br>粮 ${y.food}　工 ${y.prod}　钱 ${y.gold}${tr.def ? '　守 +' + Math.round(tr.def * 100) + '%' : ''}　行军耗 ${pass?.move ?? tr.move}`;
    if (pass) h += `<br>${pass.road} · 辎重可通`;
    else if (GEO.passRidge(t)) h += '<br>山道狭险，辎重不可越脊转运';
    if (own) h += `<br>${facSeal(own)} ${facName(own)}${own !== P() ? '　' + relText(own) : ''}`;
    if (c) h += `<br>${own ? '城' : '荒城'}：<b>${esc(c.name)}</b>　户口 ${c.pop} 万`;
    if (a && (a.f === P() || S().visible[t])) h += `<br>军：${esc(GAME.armyName(a))}（${a.units.length} 营，${fmt(GAME.sumStr(a.units, a.f))} 人）`;
    const frontier = GAME.frontierAt(t);
    if (frontier) {
      const label = frontier.kind !== 'foundation' ? DATA.FRONTIER.guards[frontier.kind].name : frontier.days == null ? '筑城地基' :
        GAME.foundationOrder(t).blocked ? '筑城暂停' : '正在筑城';
      h += `<br><b>${esc(frontier.name)}</b>　${label}`;
    }
    const site = GAME.siteAt(t);
    if (site) { const ST = DATA.SITES[site.type]; const cd = ST.repeat === 'season' && site.cd[P()] > S().T; h += `<br><b class="skill">${site.name}</b>　${ST.desc}${cd ? '　<span class=neg>（近期已寻访）</span>' : ''}`; }
    if (t === GAME.captivityTile) h += `<br><b>${DATA.CAPTIVITY[0]}</b>　两位被俘皇帝的关押地点`;
    // 预览路径
    if (pendingTarget >= 0) { tip.innerHTML = h + '<br><span class=pos>再点目标格即出发</span>'; tip.classList.remove('hidden'); RENDER.markDirty(); return; }
    if (!previewPath) { tip.innerHTML = h; tip.classList.remove('hidden'); RENDER.markDirty(); return; }
    showSavedPath();
    if (sel && sel.type === 'army') {
      const ar = GAME.army(sel.id);
      if (ar && ar.f === P() && t !== ar.tile) {
        const p = GAME.findPath(ar, t, 3000);
        if (p && p.length) {
          const full = [ar.tile, ...p];
          RENDER.state.path = full;
          RENDER.state.pathTurns = pathTurns(ar, full);
          const enemy = (a && a.f !== P() && GAME.atWar(P(), a.f)) || (c && c.f !== P() && GAME.atWar(P(), c.f));
          if (enemy) h += `<br><span class=neg>进攻！</span> 估算胜算：${odds(ar, t)}`;
          else h += `<br>${arrivalText(t, RENDER.state.pathTurns)}`;
        }
      }
    }
    tip.innerHTML = h; tip.classList.remove('hidden');
    RENDER.markDirty();
  }
  function showSavedPath() {
    RENDER.state.path = null; RENDER.state.pathTurns = null;
    if (!sel || sel.type !== 'army') return;
    const a = GAME.army(sel.id);
    if (a && a.f === P() && a.path && a.path.length) { const full = [a.tile, ...a.path]; RENDER.state.path = full; RENDER.state.pathTurns = pathTurns(a, full); }
  }
  function pathTurns(a, full) {
    const out = []; let mp = a.mp, turn = 1;
    const max = GAME.armyMP(a);
    let prog = a.progTo === full[1] ? (a.prog || 0) : 0;
    let from = full[0];
    for (let k = 1; k < full.length;) {
      const step = GAME.routeStep(a, from, full, k);
      if (step.kind === 'blocked' || step.kind === 'wait') break;
      if (step.kind === 'attack') {
        if (mp <= 0) { out.push([from, turn]); turn++; }
        from = step.to;
        break;
      }
      if (step.kind === 'pass') {
        if (step.cost > mp + 1e-9) {
          if (step.cost > max + 1e-9) break;
          out.push([from, turn]); turn++; mp = max;
        }
        mp = Math.max(0, mp - step.cost);
      } else {
        let need = step.cost - prog;
        while (need > mp + 1e-9) { need -= mp; out.push([from, turn]); turn++; mp = max; }
        mp = Math.max(0, mp - need);
      }
      prog = 0;
      from = step.to; k = step.end + 1;
    }
    out.push([from, turn]);
    return out.filter((x, i, arr) => i === arr.length - 1 || x[1] !== (arr[i + 1] || [])[1]);
  }
  function arrivalText(goal, turns) {
    const last = turns.at(-1);
    return last?.[0] === goal ? `约 ${last[1]} ${TU()}抵达` : '前路受阻';
  }
  function odds(a, t) {
    const path = RENDER.state.path;
    const from = path?.at(-1) === t ? path.at(-2) : a.tile;
    const r = GAME.previewBattle(a, t, {}, from).r;
    return r > 0.68 ? '<span class=pos>大优</span>' : r > 0.55 ? '<span class=pos>占优</span>' : r > 0.45 ? '双方机会相近' : r > 0.32 ? '<span class=neg>劣势</span>' : '<span class=neg>以卵击石</span>';
  }
  function relText(f) {
    const r = GAME.getRel(P(), f);
    if (r.war) return '<span class=neg>交战</span>';
    if (r.vassal?.lord === P()) return '<span class=pos>藩属</span>';
    if (GAME.pact(P(), f, 'iron')) return '<span class=pos>长期盟友</span>';
    if (r.ally) return '<span class=pos>同盟</span>';
    if (r.truce > 0) return `和约（${GAME.weeks(r.truce)} 周）`;
    return r.op >= 0 ? '通好' : '冷淡';
  }

  function clickTile(t, touch, armyHit) {
    const a = GAME.armyAt(t), c = GAME.cityAt(t);
    const visA = a && (a.f === P() || S().visible[t]);
    if (armyHit && (armyHit.f === P() || !myArmySel())) { select({ type: 'army', id: armyHit.id, tile: armyHit.tile }); return; }
    if (sel && sel.type === 'army' && sel.tile === t && c) { select({ type: 'city', id: c.id, tile: t }); return; }
    const myA = sel && sel.type === 'army' && GAME.army(sel.id);
    if (myA && myA.f === P() && t !== myA.tile && !(visA && a.f === P())) {
      if (pendingTarget === t) { orderMove(t); return; }
      const p = GAME.findPath(myA, t, Infinity);
      if (!p || !p.length) { toast('无路可达'); return; }
      const full = [myA.tile, ...p];
      RENDER.state.path = full; RENDER.state.pathTurns = pathTurns(myA, full);
      setPendingTarget(t);
      if (!phone.matches) toast(`路线已定 · ${arrivalText(t, RENDER.state.pathTurns)}。再点一次出发，${touch ? '可点「取消预览」撤回' : 'Esc 取消'}`);
      RENDER.markDirty();
      return;
    }
    if (c && S().explored[t]) select({ type: 'city', id: c.id, tile: t });
    else if (visA) select({ type: 'army', id: a.id, tile: t });
    else if (S().explored[t]) select({ type: 'tile', tile: t });
    else select(null);
  }
  function select(s) {
    cancelAnimationFrame(panAnim);
    sel = s; unitPick.clear(); setPendingTarget(-1);
    moveMode = false;
    $('map').style.cursor = 'default';
    RENDER.state.sel = s ? { tile: s.tile, army: s.type === 'army' ? s.id : null } : null;
    RENDER.wakeSelection();
    showSavedPath();
    refreshSide(); RENDER.markDirty();
    if (phone.matches) setDrawer(!!s && !myArmySel());
  }
  function orderMove(t) {
    if (!sel || sel.type !== 'army') return;
    const a = GAME.army(sel.id);
    if (!a || a.f !== P()) return;
    const tgtArmy = GAME.armyAt(t), tgtCity = GAME.cityAt(t);
    if (tgtArmy && tgtArmy.f === a.f && tgtArmy !== a) {
      select({ type: 'army', id: tgtArmy.id, tile: t });
      return;
    }
    setPendingTarget(-1);
    const other = (tgtArmy && tgtArmy.f !== P() && tgtArmy.f) || (tgtCity && tgtCity.f !== P() && tgtCity.f);
    if (other && !GAME.atWar(P(), other) && !GAME.allied(P(), other) && GEO.dist(a.tile, t) <= 1) {
      courtVote('war', other, () => { GAME.declareWar(P(), other); RENDER.buildPolitical(); doMove(a, t); });
      return;
    }
    doMove(a, t);
  }
  function doMove(a, t) {
    AUDIO.beginReplay();
    GAME.takeAnim();
    const snap = RENDER.snapshot();
    const mp0 = a.mp, tile0 = a.tile, nm = GAME.armyName(a);
    const res = GAME.moveArmyTo(a.id, t);
    if (res.ok) guide('move');
    if (res.ok && res.battles && res.battles.some(b => b.win)) guide('battle');
    if (res.ok) {
      const still = GAME.army(a.id);
      if (mp0 <= 0) toast(`${nm}本${TU()}行军力已尽（已行军或已交战），路线已定，下${TU()}按 C 继续`);
      else if (still && still.tile === tile0 && !(res.battles && res.battles.length)) {
        const passed = still.prog > 0 ? '只推进了一段' : '暂留原地';
        toast(`${nm}前路险阻，本${TU()}${passed}，下${TU()}再行`);
      }
    }
    moveMode = false; $('map').style.cursor = 'default';
    if (!res.ok) { GAME.takeAnim(); toast(res.msg || '无法抵达'); return; }
    RENDER.state.path = null;
    const battles = res.battles || [];
    marchEngagements.push(...battles.filter(b => b.engage));
    refreshSight();
    const fin = () => {
      afterAction(battles.some(b => !b.engage));
      const still = GAME.army(a.id);
      if (still && sel) { sel.tile = still.tile; RENDER.state.sel = { tile: still.tile, army: still.id }; showSavedPath(); }
      else select(null);
      refreshSide(); flushDeferred();
      setTimeout(processPending, 30);
    };
    RENDER.play(snap, GAME.takeAnim(), Math.max(animSpeed, animSpeed ? 1 : 0), fin);
  }
  function continueArmies(ids) {
    if (RENDER.isAnimating()) return;
    AUDIO.beginReplay();
    GAME.takeAnim();
    const snap = RENDER.snapshot();
    let battles = 0; const engs = [];
    batchingMarch = true;
    try {
      for (const id of ids) for (const b of GAME.continueArmy(id)) { if (b.engage) engs.push(b); else battles++; }
    } finally { batchingMarch = false; }
    const evs = GAME.takeAnim();
    if (!evs.length && !engs.length) { showSavedPath(); refreshSide(); refreshTop(); toast('本周暂不能续行'); return; }
    marchEngagements.push(...engs);
    refreshSight();
    RENDER.state.path = null;
    RENDER.play(snap, evs, Math.max(animSpeed, animSpeed ? 1 : 0), () => {
      afterAction(battles);
      if (sel && sel.type === 'army') { const a = GAME.army(sel.id); if (a) { sel.tile = a.tile; RENDER.state.sel = { tile: a.tile, army: a.id }; showSavedPath(); } else select(null); }
      refreshSide(); flushDeferred();
      setTimeout(processPending, 30);
    });
  }
  function continueAll() {
    const ids = S().armies.filter(a => a.f === P() && a.path && a.path.length && a.mp > 0).map(a => a.id);
    if (!ids.length) { toast('没有可继续的路线'); return; }
    continueArmies(ids);
  }
  function majorSound(e) {
    return /^合纵共讨：|即位，百司奉诏如常。$|^【[^】]+】亡国。$/.test(e.text);
  }
  // 回合结束提示：我朝战报优先，天下大事最多两条，合计不超过五条
  function flushDeferred() {
    const L = deferredToasts; deferredToasts = [];
    if (L.some(majorSound)) AUDIO.play('major');
    const shortage = L.find(e => e.type === 'regen');
    const own = L.filter(e => e.type !== 'world' && e !== shortage).slice(shortage ? -3 : -4);
    if (shortage) own.push(shortage);
    const world = L.filter(e => e.type === 'world').slice(-Math.min(2, 5 - own.length));
    for (const e of [...world, ...own]) toast(e.text, e.type);
  }
  function refreshSight(major = false) {
    if (major) GAME.assignTerritory(false);
    GAME.updateVisibility();
    if (RENDER.buildFog() || major) RENDER.buildPolitical();
  }
  function afterAction(major) {
    refreshSight(major);
    refreshTop(); RENDER.markDirty();
    flushBattles(false);
  }
  function nextIdle(routed = false) {
    const list = S().armies.filter(a => a.f === P() && a.mp > 0 && !a.sentry && !!a.path?.length === routed);
    if (!list.length) { toast('所有军队均已下令'); return; }
    let k = sel && sel.type === 'army' ? list.findIndex(a => a.id === sel.id) : -1;
    const a = list[(k + 1) % list.length];
    select({ type: 'army', id: a.id, tile: a.tile });
    RENDER.centerOn(a.tile);
  }
  function sentryOrder(a) {
    GAME.setSentry(a);
    moveMode = false;
    $('map').style.cursor = 'default';
    cancelPreview();
    refreshSide();
    refreshTop();
  }
  function nextIdleCity() {
    const list = GAME.citiesOf(P()).filter(GAME.needsConstruction).sort((a, b) => b.pop - a.pop);
    if (!list.length) { toast('目前没有可安排营造的空闲城市'); return; }
    let k = sel && sel.type === 'city' ? list.findIndex(c => c.id === sel.id) : -1;
    const c = list[(k + 1) % list.length];
    openTownTask(c, !GAME.constructionState(c).buildings.length);
  }
  function openTownTask(c, works = false) {
    select({ type: 'city', id: c.id, tile: c.tile });
    cityTab = 'gov';
    setDrawer(true);
    refreshSide();
    RENDER.centerOn(c.tile);
    const panel = $('side'), heading = works ? panel.querySelector('#city-great-works') : null;
    panel.scrollTop = heading ? heading.offsetTop - (panel.querySelector('.ph')?.offsetHeight || 0) : 0;
  }
  function centerCapital() { const c = GAME.city(GAME.fac(P()).capital); if (c) RENDER.centerOn(c.tile, 0.9); }

  // ---------- 侧栏 ----------
  function refreshSide(anchor) {
    const el = $('side');
    if (!S()) return;
    const anchorTop = anchor && el.contains(anchor) ? anchor.getBoundingClientRect().top : null;
    const hadFocus = anchorTop != null && document.activeElement === anchor;
    el.classList.toggle('city-drawer', sel?.type === 'city');
    if (!sel) { el.innerHTML = overviewHTML(); layoutText(el); showDisabledReasons(el); return; }
    if (sel.type === 'city') {
      const c = GAME.city(sel.id);
      el.innerHTML = !GAME.fac(c.f)?.alive ? ruinHTML(c) : c.f === P() ? cityHTML(c) : foreignCityHTML(c);
    }
    else if (sel.type === 'army') { const a = GAME.army(sel.id); if (!a) { sel = null; el.innerHTML = overviewHTML(); layoutText(el); showDisabledReasons(el); return; } el.innerHTML = a.f === P() ? armyHTML(a) : foreignArmyHTML(a); }
    else el.innerHTML = tileHTML(sel.tile);
    if (sel.type !== 'tile') {
      const stationed = GAME.armyAt(sel.tile);
      const visibleArmy = stationed && (stationed.f === P() || S().visible[sel.tile]);
      const switchTo = sel.type === 'army' && GAME.cityAt(sel.tile) ? '<button class="btn sm" data-act="inspect-town">查看城池</button>' :
        sel.type === 'city' && visibleArmy ? '<button class="btn sm" data-act="inspect-army">查看驻军</button>' : '';
      el.querySelector('.ph').insertAdjacentHTML('afterend', `<button class="record-link terrain-link" data-act="terrain" data-arg="${sel.tile}">察看地势 · ${tileTerrainName(sel.tile)}</button>${switchTo}`);
    }
    layoutText(el); showDisabledReasons(el);
    renderOrderBar();
    if (anchorTop != null) {
      const { act, arg } = anchor.dataset;
      const replacement = el.querySelector(`[data-act="${act}"][data-arg="${arg}"]`);
      if (replacement) {
        el.scrollTop += replacement.getBoundingClientRect().top - anchorTop;
        if (hadFocus && !replacement.disabled) replacement.focus({ preventScroll: true });
      }
    }
  }
  function overviewHTML() {
    const F = GAME.fac(P());
    const cs = GAME.citiesOf(P());
    const pop = cs.reduce((s, c) => s + c.pop, 0);
    const wars = Object.keys(S().factions).filter(f => f !== P() && GAME.fac(f).alive && f !== 'rebel' && GAME.atWar(P(), f));
    const recent = S().log.slice(-8).reverse();
    return `<div class="ph">${facSeal(P(), '')}<div><h2>${F.name}</h2><div class="sub">${GAME.dateStr()}</div></div></div>
      <div class="stat"><div><b>${cs.length}</b><span>州府</span></div><div><b>${pop}</b><span>户口(万)</span></div><div><b>${S().armies.filter(a => a.f === P()).length}</b><span>军团</span></div><div><b>${Object.keys(F.techs).length}</b><span>科技</span></div></div>
      <div class="sec">交战国</div>
      <div class="chips">${wars.length ? wars.map(f => `<span class="chip red" data-act="dip">${facName(f)}</span>`).join('') : '<span class="note">没有交战国</span>'}</div>
      ${guideHTML()}
      <div class="sec">近期消息</div>
      <div class="loglist">${recent.map(logRow).join('')}</div>
      <p class="note">${TOUCH.matches ? '轻点城池或军队查看详情。选中军队后，点目标格查看路线，再点一次或点「出发」。单指拖动地图，双指缩放。' : '左键选取城池或军队；选中军队后左键点目标格显示路线，<b>再点一次</b>出发（右键可直接出发）。未走完的路线按 <kbd>C</kbd> 继续，<kbd>Shift+C</kbd> 全军继续。拖动平移，滚轮缩放，<kbd>Enter</kbd> 结束本周。'}</p>`;
  }
  function tileTerrainName(t) { return (GEO.passAt(t)?.name || GEO.TERRAIN[GEO.terrain[t]].name) + (GEO.river[t] ? ' · 临河' : ''); }
  function showTileTerrain(t) {
    if (S()?.explored[t]) openModal(`<h1>${tileTerrainName(t)}</h1>${passHTML(t)}<div class="sec">地形修正</div>${TACTIC.terrainRowsHTML(GAME.tileTerrainRows(t))}`, { width: '440px', sheet: true });
  }
  function passHTML(t) {
    const p = GEO.passAt(t);
    if (p) return `<div class="sec">${p.road}</div><p class="note">${p.description}</p>`;
    return GEO.passRidge(t) ? '<p class="note">山道狭险，辎重不可越脊转运。</p>' : '';
  }
  function frontierHTML(tile) {
    const p = GAME.frontierAt(tile);
    if (!p || !S().explored[tile]) return '';
    if (p.kind !== 'foundation') {
      return `<div class="sec">${esc(p.name)} · ${DATA.FRONTIER.guards[p.kind].name}</div>
        <p class="note">这座山寨有守军。攻下后可获得钱粮，并选择招降部众或收缴宝物。</p>`;
    }
    const info = GAME.foundationOrder(tile);
    const { gold, food, man } = DATA.FRONTIER.cost;
    let status = info.msg || (p.claimed ? '已占领地基，可以下令筑城' : '军团已到达，可以占领地基');
    if (p.days != null) {
      const turns = Math.ceil(p.days / S().scale);
      status = `筑城还需要 ${turns} 周${info.blocked ? `。工程暂停，${info.msg}。阻碍解除后会继续施工` : ''}`;
    }
    return `<div class="sec">${esc(p.name)} · 筑城地基</div>
      <p>${esc(status)}。</p><p class="note">筑城需钱 ${gold} 贯、粮 ${food}、丁口 ${man}，用时约 26 周。</p>
      ${!info.ok ? '' : `<button class="btn red" data-act="frontier-order" data-arg="${info.action}">${info.action === 'claim' ? '占领地基' : '下令筑城'}</button>`}`;
  }
  function tileHTML(t) {
    const tr = GEO.TERRAIN[GEO.terrain[t]], y = GAME.tileYield(t), own = livingTileOwner(t);
    const pass = GEO.passAt(t);
    return `<div class="ph"><div><h2>${pass?.name || tr.name}</h2><div class="sub">${GEO.river[t] ? '临河 · ' : ''}${GEO.resource[t] ? '物产：' + GEO.resource[t] : '无特产'}</div></div><button class="x" data-act="desel">×</button></div>
      ${passHTML(t)}
      ${frontierHTML(t)}
      ${t === GAME.captivityTile ? `<div class="sec">${DATA.CAPTIVITY[0]}</div><p>两位被俘皇帝的关押地点。</p>` : ''}
      <div class="stat"><div><b>${y.food}</b><span>粮</span></div><div><b>${y.prod}</b><span>工</span></div><div><b>${y.gold}</b><span>钱</span></div><div><b>${fmtAmount(pass?.move ?? tr.move)}</b><span>行军耗</span></div></div>
      <div class="sec">地形修正</div>${TACTIC.terrainRowsHTML(GAME.tileTerrainRows(t))}
      ${own ? `<p>${facSeal(own)} 属【${facName(own)}】${own !== P() ? '　' + relText(own) : ''}</p>` : '<p class="note">无主领地</p>'}`;
  }
  function ruinHTML(c) {
    return `<div class="ph"><span class="seal" style="background:#756e62">荒</span>
      <div><h2>${esc(c.name)}</h2><div class="sub">荒城 · 户口 ${c.pop} 万</div></div><button class="x" data-act="desel">×</button></div>
      <p class="note">这座城池目前没有归属。</p>`;
  }

  function selectedUnits(owner) {
    return (owner.units || owner.garrison).flatMap((u, i) => unitPick.has(u) ? [i] : []);
  }
  function recoveryText() {
    const rates = DATA.UNIT_RECOVERY;
    return `军团每周休整，本国城内 +${weekly(rates.city)}、本国境内 +${weekly(rates.home)}、盟境近援 +${weekly(rates.ally)}，都会消耗丁口。缺粮或欠饷时补员减少，严重时会损失兵员。`;
  }
  function refillCostText(cost) {
    return Object.entries({ gold: '钱', man: '丁口', horse: '马', iron: '铁' })
      .filter(([key]) => cost[key] > 0).map(([key, name]) => `${name} ${fmtAmount(cost[key])}`).join('、');
  }
  function unitButton(act, label, info, attrs = '') {
    const title = info.ok ? (info.cost ? refillCostText(info.cost) : '') : info.msg;
    return `<button type="button" class="btn sm" data-act="${act}" ${attrs}${info.ok ? '' : ' disabled'}${title ? ' title="' + esc(title) + '"' : ''}>${label}</button>`;
  }
  function recruitCostText(cost, count) {
    return `钱 ${cost.gold * count} 贯 · 丁口 ${cost.man * count}${cost.horse ? ' · 马 ' + cost.horse * count : ''}${cost.iron ? ' · 铁 ' + cost.iron * count : ''} · 工 ${cost.prod * count}`;
  }
  function transferButton(a, c) {
    const selected = c.garrison.filter(u => unitPick.has(u));
    const possible = GAME.transferOptions(a, true, selected.length ? selected : c.garrison);
    return batchButton('transfer-army', selected.length ? '补入所选' : '全部补入（补满为止）', a.id,
      possible.length ? '' : '没有可补入的守军，或军团编制已满');
  }
  function showTransfer(a, toArmy) {
    const c = a && GAME.cityAt(a.tile);
    if (a?.f !== P() || c?.f !== P()) { toast('军团必须驻扎在本国城池'); return; }
    const source = toArmy ? c.garrison : a.units;
    const selected = source.filter(u => unitPick.has(u));
    const chosen = GAME.transferOptions(a, toArmy, toArmy && !selected.length ? source : selected);
    const rows = chosen.map(u => ({ u, name: unitName(a.f, u.t), detail: `${fmt(GAME.sumStr([u], P()))} 人` }));
    showBatch(toArmy ? '补入守军' : '留驻所选', rows, {
      note: toArmy ? `调入${esc(GAME.armyName(a))}，编制上限 ${GAME.armyCap(a)} 营。` : '所选兵营将编入本城守军。',
      total: items => `已选 ${items.length} 营（${fmt(GAME.sumStr(items.map(row => row.u)))} 人） · 合计 0 贯`,
      apply(items) {
        const count = GAME.transferUnits(a.id, toArmy, items.map(row => row.u));
        unitPick.clear();
        if (!GAME.army(a.id)) select({ type: 'city', id: c.id, tile: c.tile });
        toast(toArmy ? `已补入 ${count} 营` : `已留驻 ${count} 营`);
      },
    });
  }
  function formWithOfficers(c, requested) {
    const indices = (gid) => requested.flatMap(u => {
      const idx = c.garrison.indexOf(u);
      return idx < 0 ? [] : [idx];
    }).slice(0, GAME.capFor(gid));
    const strength = gid => {
      const chosen = GAME.formationUnits(c, gid, indices(gid));
      return { camps: chosen.length, troops: GAME.sumStr(chosen.map(i => c.garrison[i]), c.f) };
    };
    const form = (gid, deputy) => {
      const a = c.f === P() && GAME.formArmy(c.id, gid, indices(gid), deputy);
      if (!a) { toast(GAME.armyAt(c.tile) ? '城中已驻一军' : '所选军营或将领已不可用于组军'); return; }
      select({ type: 'army', id: a.id, tile: a.tile });
      guide('form', true);
      toast(`已组建军团，编入 ${a.units.length} 营${a.deputy == null ? '' : '，副将为' + GAME.gen(a.deputy).name}。本周行军力减半。`);
    };
    const pickChief = () => pickGeneral('组建军团 · 选主将', g => !(g.wound > 0), g => strength(g.id).troops * 101 + g.tong, gid => {
      if (gid == null) { form(null, null); return; }
      const { camps, troops } = strength(gid);
      pickGeneral('组建军团 · 选副将', g => g.id !== gid && !(g.wound > 0), g => g.tong + g.zhi,
        did => form(gid, did), '跳过副将', { back: pickChief, skip: true, effect: g => {
          const bonus = Math.round(GAME.adviserBonus({ deputy: g.id }) * 100);
          return `${camps} 营 · ${fmt(troops)} 人 · ${GAME.civil(g) ? '参军，计策 ' + (bonus >= 0 ? '+' : '−') + Math.abs(bonus) + '%' : '主将离任时可接管'}`;
        } });
    }, true, { keepOpen: true, effect: g => {
      const { camps, troops } = strength(g.id);
      return `可带 ${camps} 营 · ${fmt(troops)} 人`;
    } });
    pickChief();
  }
  function unitCounterNotes(t) {
    const groups = { 克: [], 畏: [], 相持: [], 强于: [] };
    for (const id of Object.keys(U)) {
      if (id === t || Math.abs(U[t].grade - U[id].grade) > 1) continue;
      const { label } = DATA.matchup(t, id);
      if (groups[label]) groups[label].push(U[id].name);
    }
    const tags = Object.entries(groups).map(([label, list]) => {
      const names = list.slice(0, 3).join('、') || '无';
      const title = '平原交锋 · ' + list.join('、');
      return `<span title="${esc(title)}">${label}：${esc(names)}${list.length > 3 ? '…' : ''}</span>`;
    });
    return `<span class="note counter-notes"><b>${DATA.UNIT_GRADES[U[t].grade]}</b>　${tags.join('　')}</span>`;
  }
  function refitUnit(owner, index) {
    const info = GAME.upgradeInfo(owner, index);
    if (!info.ok) { toast(info.msg); return; }
    const { u, id, work, cost } = info;
    const seasonWork = GAME.cityYield(info.c).prod;
    const duration = seasonWork ? '约 ' + Math.ceil(work / (seasonWork * GAME.E())) + ' ' + TU() : '工事暂滞';
    openModal(`<h1>兵营换装</h1><div class="row" data-refit-preview>${UNITART.img(owner.f, u.t, 70)}<span>${esc(unitName(owner.f, u.t))} → ${esc(unitName(owner.f, id))}</span>${UNITART.img(owner.f, id, 70)}</div>
      <p>费${refillCostText(cost) || '工'}，需工 ${work} · ${duration}。</p><p class="note">换装期间此营留城。完工后保留当时兵员与历战积功。</p>
      <div class="btns"><button class="btn red" data-refit-confirm>确认换装</button></div>`, { width: '490px' });
    $('modal').querySelector('[data-refit-confirm]').onclick = () => {
      const outcome = GAME.queueUpgrade(owner, index);
      if (!outcome.ok) { toast(outcome.msg); return; }
      closeModal(); refreshTop(); refreshSide();
    };
  }
  function unitPanel(owner, extra = '', dismissalLock = '') {
    const army = !!owner.units, units = owner.units || owner.garrison;
    if (!units.length) return '<div class="note">城中无兵。</div>';
    const canRefill = !army || GAME.cityAt(owner.tile)?.f === owner.f;
    const batch = canRefill ? GAME.reinforcementInfo(owner) : null;
    const picked = selectedUnits(owner);
    const join = picked.length >= 2 ? GAME.consolidationInfo(owner, picked) : null;
    const refill = batch ? unitButton('reinforce-all', army ? '全军补员' : '守军补员', batch) : '';
    const combine = join ? unitButton('consolidate-units', '合营', join) : '';
    const fee = batch?.ok ? `补员需${refillCostText(batch.cost)}。${batch.share < 1 ? '缺粮，本次只能补一半缺员。' : ''}` :
      batch?.msg !== '兵员已足' ? batch?.msg : '';
    const notes = [join?.msg, fee].filter(Boolean).map(text => `<p class="note unit-order-note">${esc(text)}</p>`).join('');
    const rows = units.map((u, i) => {
      const selected = unitPick.has(u);
      const single = canRefill ? GAME.reinforcementInfo(owner, [i]) : null;
      const refillBtn = single ? unitButton('reinforce-unit', '补', single, `data-arg="${i}" aria-label="补员第 ${i + 1} 营"`) : '';
      const training = u.training != null, rank = GAME.unitRank(u);
      const dismiss = army ? `<button class="btn sm" data-act="dismiss-unit" data-arg="${i}" aria-label="遣散第 ${i + 1} 营" ${disabledBecause(training ? '此营正在换装' : '') || dismissalLock}>散</button>` : '';
      const upgrade = canRefill && DATA.UPGRADES[u.t] ? GAME.upgradeInfo(owner, i) : null;
      const refit = upgrade ? unitButton('refit-unit', training ? '换装中' : '换装', upgrade, `data-arg="${i}"`) : '';
      const cost = single?.ok ? refillCostText(single.cost) : u.s < 100 && single?.msg !== batch?.msg ? single?.msg : '';
      return `<div class="row unit-row${selected ? ' sel' : ''}"><button type="button" class="unit-select" data-act="${army ? 'apick' : 'gpick'}" data-arg="${i}" aria-pressed="${selected}">
        ${UNITART.img(owner.f, u.t, 34)}<span class="grow"><span class="unit-name">${esc(unitName(owner.f, u.t))}${rank ? `<span class="chip unit-rank${rank === 2 ? ' elite' : ''}" title="${rank === 2 ? '精锐，攻守加二成' : '老练，攻守加一成'}">${rank === 2 ? '精' : '老'}</span>` : ''}</span><span class="cost">约 ${fmt(GAME.sumStr([u], P()))} 人</span><span class="meter"><i style="width:${u.s}%"></i></span>${unitCounterNotes(u.t)}</span>
        </button><div class="unit-actions">${refillBtn}${dismiss}${refit}</div>${cost ? `<span class="note unit-order-note">${esc(cost)}</span>` : ''}</div>`;
    }).join('');
    const orders = extra + refill + combine;
    return (orders ? `<div class="btns garrison-actions">${orders}</div>` : '') + notes + rows;
  }

  function cityTitle(c) { return `<span class="chip city-tier">${GAME.cityTier(c).name}</span> ${esc(c.name)}`; }
  function cityQueueName(c, q) {
    if (q.kind === 'tier') return '升为' + DATA.CITY_TIERS[q.id].name;
    if (q.kind === 'work') return DATA.GREAT_WORKS[q.id].name;
    if (q.kind === 'change') return '换装 · ' + esc(unitName(c.f, q.id));
    if (q.kind === 'elite') {
      const a = GAME.army(q.army);
      return '补募背嵬军 · ' + (a ? esc(GAME.armyName(a)) : '原军已撤，请退还军资');
    }
    return q.kind === 'b' ? B[q.id].name + (q.level ? ' ' + q.level + ' 级' : '') : '募' + unitName(c.f, q.id);
  }
  function cityQueueRows(c, rate, recruitOnly = false) {
    let weeks = 0;
    return c.queue.map((q, index) => {
      weeks += projectWeeks(q, rate);
      if (recruitOnly && q.kind !== 'u' && q.kind !== 'elite') return '';
      const duration = Number.isFinite(weeks)
        ? `${recruitOnly ? '预计还要' : '预计'} ${weeks} 周`
        : '当前城中没有足够的工';
      const cancel = recruitOnly ? '' : `<button class="btn sm" data-act="deq" data-arg="${index}">撤</button>`;
      return `<div class="row" data-queue-index="${index}"><span class="grow">${cityQueueName(c, q)}<br>${meter(q.prog, q.cost, 'gold')}</span><span class="cost">${duration}</span>${cancel}</div>`;
    }).join('');
  }
  function eliteCard(a) {
    const info = GAME.eliteInfo(a), k = info.k;
    return `<div class="row elite-card"><div><b>岳家军亲兵</b><div class="note">招募要求本城有军营和马监。岳家军主将可以招募，其他主将须先研究背嵬法，费用高 30%。每军最多三营。兵种训练按整个势力判断。</div></div>
      ${a ? `<button class="btn sm" data-act="recruit-elite" data-arg="${a.id}" ${disabledBecause(info.reason)}>${k && !info.reason ? '补募背嵬 ' + k.gold + ' 贯' : '补募背嵬'}</button>` : ''}</div>`;
  }
  function governorPolicy(c, g, y) {
    const neutral = GAME.cityYield(c, null);
    const change = k => neutral[k] ? Math.round((y[k] / neutral[k] - 1) * 100) + '%' : sgn(y[k] - neutral[k]);
    const { penalty, happyPenalty } = GAME.governorEffects(g);
    const penaltyText = [penalty ? '产出 −' + +(penalty * 100).toFixed(1) + '%' : '', happyPenalty ? '民心 −' + fmtAmount(happyPenalty) : ''].filter(Boolean).join('、');
    return `<div class="note" data-governor-policy>知州施政：${[['food','粮'],['prod','工'],['gold','钱'],['sci','文']].map(([k,n]) => n + ' ' + (y[k] >= neutral[k] && neutral[k] ? '+' : '') + change(k)).join('、')}、民心 ${sgn(GAME.loyaltyTarget(c) - GAME.loyaltyTarget(c, null))}</div>
      <div class="note">主政经验 ${fmtAmount(g.govExp || 0)} · 每周 +${weekly(GAME.GOVERN_SERVICE)}，营造、赈济和稳定民心另记功</div>
      ${penaltyText ? `<div class="neg">知州不谙政务：${penaltyText}</div>` : ''}`;
  }
  function cityDevelopment(c) {
    const up = GAME.tierUpgrade(c), role = DATA.CITY_ROLES[c.role];
    const pending = GAME.roleTime(c, DATA.CITY_ROLE_CHANGE.delay);
    const wait = GAME.roleTime(c, DATA.CITY_ROLE_CHANGE.cooldown);
    let h = '<div class="sec">城池等级与定位</div>';
    if (up) {
      const missing = up.needs.filter(([met]) => !met);
      h += `<div class="row"><span class="grow">${up.queued ? '升等已入营造队列' : `升为${up.name}需工 ${up.cost}`}</span><button class="btn sm" data-act="city-upgrade" ${disabledBecause(up.queued ? '升级已在队列中' : missing.length ? '未满足升级条件' : '')}>升为${up.name}</button></div>`;
      if (missing.length && !up.queued) h += '<ul class="note city-upgrade-needs">' + missing.map(([, text]) => `<li>须${text}</li>`).join('') + '</ul>';
    }
    if (c.tier === 0) return h + '<div class="note">升级为州后可以选择定位。</div>';
    h += `<div class="row"><span class="grow">定位 ${role?.name || '未定'}${pending ? ` <span class="chip red">正在更改定位</span><br><span class="note">${GAME.weeks(pending)} 周后生效</span>` : role ? `<br><span class="note">${role.desc}</span>` : ''}</span>
      <button class="btn sm" data-act="city-role-menu" ${disabledBecause(wait ? `还要等 ${GAME.weeks(wait)} 周才能再次更改定位` : role ? fundsShortfall(GAME.fac(c.f).gold, DATA.CITY_ROLE_CHANGE.gold) : '')}>${role ? '改定位' : '选定位'}</button></div>`;
    if (wait) h += `<div class="note">还要等 ${GAME.weeks(wait)} 周才能再次更改定位。</div>`;
    else if (role) h += `<div class="note">改定位需钱 ${DATA.CITY_ROLE_CHANGE.gold} 贯。</div>`;
    return h;
  }
  function showCityRoles(c) {
    const change = DATA.CITY_ROLE_CHANGE;
    const terms = c.role ? `更改定位需要 ${change.gold} 贯，${GAME.weeks(change.delay)} 周后生效，${GAME.weeks(change.cooldown)} 周后才能再次更改。` : '首次设置定位免费，立即生效。';
    openModal(`<h1>${esc(c.name)} · 择业</h1><p class="note">${terms}</p><div class="choices">${Object.entries(DATA.CITY_ROLES).map(([id, role]) =>
      `<button class="choice" data-act="city-role" data-arg="${id}" ${disabledBecause(c.role === id ? '本城已行此业' : '')}>${role.name}<small>${role.desc}</small></button>`).join('')}</div>`, { width: '560px', sheet: true });
  }
  function cityHTML(c) {
    const y = GAME.cityYield(c), tg = GAME.loyaltyTarget(c), g = GAME.gen(c.governor);
    const tier = GAME.cityTier(c), next = DATA.CITY_TIERS[c.tier + 1];
    const tabs = [['gov', '内政'], ['mil', '军务'], ['trade', '海贸']];
    const promotion = c.tier <= 1 && c.tierPromotedAt != null && S().T - c.tierPromotedAt < 1 - 1e-8
      ? ` <span class="chip city-promotion">新升${tier.name}</span>` : '';
    let h = `<div class="ph">${facSeal(c.f, '')}<div><h2>${cityTitle(c)}${c.cap ? ' <span class="chip red">都城</span>' : ''}${promotion}</h2><div class="sub">户口 ${c.pop}/${tier.pop} 万 · 仓储 ${Math.round(c.store)}/${Math.round(GAME.growthTh(c))}</div></div><button class="x" data-act="desel">×</button></div>
      ${c.pop >= tier.pop ? `<div class="note city-pop-full">户口已达到上限，${next?.upgrade ? `升为${next.name}后才能继续增长` : `已达${tier.name}级上限`}。</div>` : ''}
      ${tier.vacantPct && !g ? '<div class="note">府没有知州时，各项产出降低 10%。</div>' : ''}
      <div class="stat"><div><b class="${y.food - y.foodNeed >= 0 ? 'pos' : 'neg'}">${weekly(y.food - y.foodNeed)}</b><span>余粮/周</span></div><div><b>${weekly(y.prod)}</b><span>工/周</span></div><div><b>${weekly(y.gold)}</b><span>钱/周${y.trade ? '（海贸 ' + weekly(y.trade) + '）' : ''}</span></div><div><b>${weekly(y.sci)}</b><span>文/周</span></div></div>
      <div class="row"><span>民心 ${Math.round(c.loyalty)}</span><div class="grow">${meter(c.loyalty, 100, c.loyalty < 30 ? 'red' : '')}</div><span class="cost">趋向 ${tg}</span></div>
      <div class="row"><span>城防 ${Math.round(c.wall)}/${GAME.maxWall(c)}</span><div class="grow">${meter(c.wall, GAME.maxWall(c), 'gold')}</div></div>
      ${seekCityButton(c)}
      <div class="tabs">${tabs.map(([k, n]) => `<button data-act="ctab" data-arg="${k}" class="${cityTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    if (cityTab === 'gov') {
      h += cityDevelopment(c);
      if (GAME.beaconThreat(c)) h += '<p class="note neg">烽燧发现敌军靠近。</p>';
      h += `<div class="sec">营造队列 ${c.queue.length && !c.queue[0].timed ? `<span class="r"><button class="btn sm" data-act="hurry" ${disabledBecause(fundsShortfall(GAME.fac(P()).gold, GAME.hurryCost(c)))}>加急 ${GAME.hurryCost(c)} 贯</button></span>` : ''}</div>`;
      h += cityQueueRows(c, y.prod * GAME.E()) || '<div class="note">空闲——请择一项营建或征兵。</div>';
      {
        const gold = GAME.fac(P()).gold, rk = GAME.reliefCost(c), mk = GAME.migrateCost(c);
        const rOk = GAME.reliefReady(c), mOk = GAME.migrateOk(c);
        const mWhy = c.cap ? '都城无需' : c.pop >= Math.min(12, tier.pop) ? '户口已足' : '约 103 周一次';
        h += `<div class="sec">安民</div><div class="btns">
          <button class="btn sm" data-act="relief" ${disabledBecause(rOk ? fundsShortfall(gold, rk) : '52 周内已赈济')} title="民心 +15，民变风险 −15；一年一次">赈济 ${rk} 贯${rOk ? '' : '（一年一次）'}</button>
          <button class="btn sm" data-act="migrate" ${disabledBecause(mOk ? fundsShortfall(gold, mk) : mWhy)} title="户口 +1 万；户口十二万以下、非都城，两年一次">移民实边 ${mk} 贯${mOk ? '' : '（' + mWhy + '）'}</button></div>`;
      }
      h += `<div class="sec">知州</div>`;
      h += g ? `<div class="row">${PORTRAIT.img(g, 34)}<span class="grow">${esc(g.name)}　政 ${g.zheng}${g.skill ? ' <span class=skill>' + g.skill + '</span>' : ''}</span>
      <button class="btn sm" aria-pressed="${!!c.delegated}" data-act="delegate">${c.delegated ? '已委政' : '委政'}</button><button class="btn sm" data-act="govoff">卸任</button></div>${governorPolicy(c,g,y)}` : `<div class="row"><span class="grow note">无人主政</span><button class="btn sm" data-act="govpick">任命</button></div>`;
      const buildings = Object.keys(c.buildings).filter(b => c.buildings[b]);
      h += `<div class="sec">已建设施</div><div class="chips">${buildings.map(id => {
        const level = DATA.FACILITIES[id]?.[c.buildings[id] - 1];
        const queued = c.queue.some(q => q.kind === 'b' && q.id === id);
        return `<button type="button" class="btn sm" data-act="demolish" data-arg="${id}" title="${esc(level?.[4] || B[id].desc)}"
          ${disabledBecause(queued ? '正在升级' : '')}>拆除${B[id].name}${level ? ' ' + c.buildings[id] + ' 级' : ''}</button>`;
      }).join('') || '<span class="note">无</span>'}</div>`;
      const state = GAME.constructionState(c);
      if (state.complete) h += '<div class="note city-buildings-full">本城设施已全部建成</div>';
      else {
        h += '<div class="sec">营造设施</div>';
        if (GAME.buildingFull(c)) h += '<div class="note">普通建筑位置已满。升级城池或拆除普通建筑后可继续建造。</div>';
        for (const id of Object.keys(B)) {
          const info = GAME.buildingInfo(c, id);
          if (info.done || info.noSpace || info.unavailable || (!DATA.FACILITIES[id] && info.blocked)) continue;
          const reason = info.blocked || info.reason;
          const label = info.level > 1 ? '升级' : '建造';
          const restriction = DATA.FACILITY_RULES[id];
          h += `<div class="row"><span class="grow"><b>${B[id].name}${info.weeks ? ' ' + info.level + ' 级' : ''}</b><br>
            <span class="note">${info.desc}${restriction ? '。限' + restriction : ''} · ${constructionDetail(c, id).detail}</span>
            ${reason ? `<br><span class="neg note">${esc(reason)}</span>` : ''}</span>
            <button class="btn sm" data-act="build" data-arg="${id}" ${disabledBecause(reason)}>${label}</button></div>`;
        }
      }
      if (c.buildings.granary) {
        const level = DATA.FACILITIES.granary[c.buildings.granary - 1][3];
        h += `<div class="row"><b>常平仓</b><span class="note">粮草上限 +${level.storage} 石 · 灾害影响减轻 ${Math.round(level.disaster * 100)}% · 每周多入库 ${weekly(y.granaryIntake)} 石</span></div>`;
      }
      const completed = Object.keys(c.works || {});
      const works = GAME.workOptions(c);
      if (completed.length || works.length) h += '<div id="city-great-works" class="sec">大工程</div>';
      for (const id of completed) {
        const work = DATA.GREAT_WORKS[id];
        h += `<div class="row"><span class="grow"><b>${work.name}</b><br><span class="note">${work.desc}</span></span><span class="cost">已竣工</span></div>`;
      }
      for (const id of works) {
        const work = DATA.GREAT_WORKS[id], weeks = projectWeeks({ cost: GAME.workCost(c, id), prog: 0 }, y.prod * GAME.E());
        h += `<div class="row"><span class="grow"><b>${work.name}</b><br><span class="note">${work.desc} · ${Number.isFinite(weeks) ? '约 ' + weeks + ' 周' : '当前产出不足以完工'}</span></span><button class="btn sm" data-act="great-work" data-arg="${id}" ${disabledBecause(fundsShortfall(GAME.fac(P()).gold, work.gold))}>修造 ${work.gold} 贯</button></div>`;
      }
    } else if (cityTab === 'mil') {
      const cap = c.garrison.length;
      const gcap = GAME.garrisonCap(c);
      h += `<div class="sec">守军（${cap}/${gcap} 营）${cap > gcap ? '<span class="neg">超编，可遣散</span>' : ''}</div>`;
      const picked = selectedUnits(c).length;
      const a = GAME.armyAt(c.tile), stationed = a?.f === P() ? a : null;
      const actions = (stationed ? transferButton(stationed, c) :
        `<button class="btn sm red" data-act="form">组建军团${picked ? '（' + picked + '）' : ''}</button>`) +
        `<button class="btn sm" data-act="dismiss-garrison" ${disabledBecause(picked ? '' : '请先选择兵营')}>遣散所选</button>`;
      h += unitPanel(c, actions);
      if (cap) h += `<div class="note">选择一营或多营进行调动。围城时守军停补，平时每周休整 +${weekly(DATA.UNIT_RECOVERY.garrison)}，耗用丁口。</div>`;
      if (a && a.f === P()) h += `<div class="row click" data-act="selarmy" data-arg="${a.id}"><span class="grow">城中驻有：<b>${esc(GAME.armyName(a))}</b>（${a.units.length} 营）</span><span class="cost">选取 ›</span></div>`;
      h += `<div class="sec">征兵<span class="r"><button class="btn sm" data-act="unit-study">兵种训练</button></span></div>`;
      const recruitProgress = cityQueueRows(c, y.prod * GAME.E(), true);
      if (recruitProgress) h += `<div class="recruit-progress"><div class="note">征兵进度</div>${recruitProgress}</div>`;
      if (!c.buildings.stable) h += '<p class="note">骑兵类需要在有马监的城池招募和换装。</p>';
      if (c.f === 'song') h += eliteCard(a?.f === P() ? a : null);
      for (const u of GAME.unitOptions(c)) {
        const k = GAME.unitCost(c, u), ok = GAME.canAffordUnit(c, u);
        h += `<div class="row recruit-row">${UNITART.img(P(), u, 52, 'big')}<span class="grow"><b>${unitName(P(), u)}</b>${U[u].home ? ' <span class="chip">本地</span>' : ''} <span class="note">攻${fmtAmount(U[u].atk * (1 + GAME.unitTier(P(), u).atk))} 守${fmtAmount(U[u].def * (1 + GAME.unitTier(P(), u).def))} 行${U[u].mv} · ${GAME.unitTier(P(), u).name}</span><br><span class="note">${U[u].desc}</span>${unitCounterNotes(u)}</span>
          <span class="cost" data-recruit-cost data-cost="${esc(JSON.stringify(k))}">每营 · ${recruitCostText(k, 1)}</span>
          <span class="recruit-order"><label>数量 <select data-recruit-count aria-label="${esc(unitName(P(), u))}征兵数量">
            ${[1, 2, 3, 4, 5].map(n => `<option value="${n}">${n} 营</option>`).join('')}</select></label>
            <button type="button" class="btn sm" data-act="recruit" data-arg="${u}" ${disabledBecause(ok ? '' : '户口或军资不足')}>排入队列</button></span></div>`;
      }
    } else {
      if (c.buildings.quechang) h += '<div class="sec">榷场</div><p class="note">' + (GAME.borderMarketOpen(c)
        ? `通市如常，每周约得钱 ${weekly(DATA.STATE_ECONOMY.borderMarketGold)} 贯。` : '边境还未停战，暂不开启互市。') + '</p>';
      const slots = GAME.tradeSlots(c);
      if (!c.port) h += '<div class="note">此城不临海，无法开设海路。</div>';
      else if (!slots) h += '<div class="note">需建<b>市舶司</b>后才能开通海贸航线。</div>';
      else {
        h += `<div class="sec">航线 ${Math.min(c.trade.length, slots)}/${slots}</div>`;
        h += c.trade.map((t, i) => { const b = GAME.city(t); return `<div class="row">${facSeal(b.f)}<span class="grow">${b.name}（${facName(b.f)}）</span><span class="cost">${i < slots ? '+' + weekly(GAME.routeValue(c, b)) + ' 贯' : '暂歇'}</span><button class="btn sm" data-act="cutroute" data-arg="${t}">罢</button></div>`; }).join('') || '<div class="note">暂无航线。</div>';
        if (c.trade.length < slots) {
          const tg2 = GAME.routeTargets(c).slice(0, 10);
          h += `<div class="sec">可通商港口</div>`;
          h += tg2.map(b => `<div class="row click" data-act="route" data-arg="${b.id}">${facSeal(b.f)}<span class="grow">${b.name}（${facName(b.f)}）<br><span class="note">相距 ${GEO.dist(c.tile, b.tile)} 程</span></span><span class="cost">+${weekly(GAME.routeValue(c, b))} 贯/周</span></div>`).join('') || '<div class="note">没有可达港口。对方必须在同一海域、已结识且没在交战。研究远洋前，航线最远 48 程。</div>';
        }
      }
      const inb = S().cities.filter(o => o.trade.includes(c.id) && o.trade.indexOf(c.id) < GAME.tradeSlots(o));
      if (inb.length) h += `<div class="sec">来港番舶</div>` + inb.map(o => `<div class="row">${facSeal(o.f)}<span class="grow">${o.name}（${facName(o.f)}）</span><span class="cost">+${Math.round(GAME.routeValue(o, c) * 0.5)}</span></div>`).join('');
    }
    return h;
  }
  function foreignCityHTML(c) {
    const vis = S().visible[c.tile];
    return `<div class="ph">${facSeal(c.f, '')}<div><h2>${cityTitle(c)}</h2><div class="sub"><button type="button" class="record-link" data-act="nation" data-arg="${c.f}">${esc(facName(c.f))}</button> · ${c.cap ? '都城' : '城池'}</div></div><button class="x" data-act="desel">×</button></div>
      <div class="stat"><div><b>${c.pop}</b><span>户口</span></div><div><b>${vis ? Math.round(c.wall) : '?'}</b><span>城防</span></div><div><b>${vis ? c.garrison.length : '?'}</b><span>守军(营)</span></div><div><b>${c.f === 'rebel' ? '—' : Math.round(GAME.getRel(P(), c.f).op)}</b><span>好感</span></div></div>
      <p>关系：${c.f === 'rebel' ? '<span class=neg>乱军</span>' : relText(c.f)}</p>
      ${vis ? '' : '<p class="note">这座城池在视野外，目前显示的是上次取得的情报。</p>'}
      <div class="btns"><button class="btn" data-act="dip">外交</button></div>${seekCityButton(c)}`;
  }
  function seekCityButton(c) {
    const kind = GAME.seekKind(c);
    if (!kind) return '';
    const reason = GAME.seekReason(c) || (S().generals.some(g => g.f === P() && GAME.availableIdle(g)) ? '' : '暂无闲散将领');
    const title = kind === 'seek' ? '寻访' : '潜访';
    return `<div class="btns"><button type="button" class="btn" data-act="seek-city" ${disabledBecause(reason)}>${title}</button>
      ${reason ? '<small class="note">' + esc(reason) + '</small>' : ''}</div>`;
  }
  function showSeek(c, scout, back) {
    const agents = scout ? [scout] : S().generals.filter(g => g.f === P() && GAME.availableIdle(g))
      .sort((a, b) => b.zhi - a.zhi || b.zheng - a.zheng || a.id - b.id);
    const towns = c ? [c] : S().cities.filter(town => S().explored[town.tile] && GAME.seekKind(town));
    const label = (kind) => kind === 'seek' ? '寻访' : '潜访';
    const heading = c ? label(GAME.seekKind(c)) + ' · ' + c.name : scout.name + ' · 寻访';
    const rows = towns.flatMap(town => agents.map(g => {
      const kind = GAME.seekKind(town), title = c ? g.name : town.name, reason = GAME.seekReason(town, g, kind);
      const risk = kind === 'infiltrate' ? GAME.infiltrationRisk(g) : 0;
      const hint = risk ? `潜访 · ${risk >= .25 ? '恐遭拘捕' : '可能遭到盘查'}` :
        c ? `智 ${g.zhi} · 政 ${g.zheng}` : `寻访 · 民心 ${Math.round(town.loyalty)}`;
      const chance = GAME.seekChance(g, town);
      const outlook = chance >= .65 ? '把握较大' : chance >= .4 ? '尚可' : '难料';
      return `<div class="row"><span class="grow"><b>${esc(title)}</b> <span class="chip seek-outlook">${outlook}</span><br><small>${esc(reason || hint)}</small></span>
        <button type="button" class="btn" data-seek-order="${g.id}" data-seek-city="${town.id}" ${disabledBecause(reason)}>遣往</button></div>`;
    })).join('');
    openModal(`<h1>${esc(heading)}</h1><p class="note">派空闲将领寻访。约 13 周后回报，期间不能领军或担任官职。
      收到回报后，再等约 52 周才能寻访同一座城池。${!c || GAME.seekKind(c) === 'infiltrate' ? '秘密寻访敌城时，将领可能被俘。' : ''}</p>
      <div class="scroll seek-orders">${rows || '<p class="note">没有可派出的将领或可寻访的城池。</p>'}</div>
      <div class="btns"><button type="button" class="btn" data-seek-back>返回</button></div>`, { width: '520px', onClose: back || (() => {}) });
    $('modal').onclick = e => {
      if (e.target.closest('[data-seek-back]')) { closeModal(); return; }
      const b = e.target.closest('[data-seek-order]');
      if (!b || b.disabled) return;
      const g = GAME.gen(+b.dataset.seekOrder), town = GAME.city(+b.dataset.seekCity);
      const kind = GAME.seekKind(town);
      if (!GAME.orderSeek(g.id, town.id, kind)) { toast(GAME.seekReason(town, g, kind)); return; }
      toast(g.name + '已往' + town.name + label(kind));
      closeModal(); refreshSide();
    };
  }
  function genBlock(g, f) {
    if (!g) return `<div class="row"><span class="gseal" style="background:#777">军</span><span class="grow">偏师（无主将）<br><span class="note">统兵上限 4 营，战力 -10%</span></span></div>`;
    return `<div class="row card-link" data-act="genview" data-arg="${g.id}">${PORTRAIT.img(g, 64, 'alt=""')}<div class="grow"><button class="record-link" type="button"><b>${esc(g.name)}</b></button>${g.hist ? ' <span class="chip red">史</span>' : ''}${GAME.versatile(g) ? ' <span class="chip">文武兼资</span>' : ''} <span class="note">${S().year - g.birth}岁</span><br>
      <span class="gstats">统<b>${g.tong}</b> 武<b>${g.wu}</b> 智<b>${g.zhi}</b> 政<b>${g.zheng}</b></span>
      <div style="display:flex;align-items:center;gap:6px;font-size:12px">${GAME.cnNum(g.lv || 1)}级<div class="grow" style="flex:1">${meter((g.exp || 0) - 0, GAME.nextLv(g), 'gold')}</div><span class="cost">${Math.round(g.exp || 0)}/${GAME.nextLv(g)}</span></div>
      ${g.custom === true ? `<div class="note">自创 · ${customGrowthText(g)}</div>` : ''}
      ${GAME.skillList(g).map(k => `<span class="skill" title="${esc(DATA.SKILLS[k] || '')}">【${esc(k)}】</span>`).join('')}${(g.items || []).map(i => `<span class="chip" title="${esc(DATA.ITEMS[i].desc)}">${esc(DATA.ITEMS[i].name)}</span>`).join(' ')}</div></div>`;
  }
  function mergeButton(other, action, label, info) {
    const hint = `${action}-${other.id}-hint`;
    return `<div class="army-merge-order"><button type="button" class="btn sm" data-act="${action}" data-arg="${other.id}"${info.ok ? '' :
      ` aria-disabled="true" aria-describedby="${hint}" title="${esc(info.msg)}"`}>${label}</button>${info.ok ? '' :
      `<small class="note" id="${hint}">${esc(info.msg)}</small>`}</div>`;
  }
  function armyHTML(a) {
    const c = GAME.cityAt(a.tile), inOwn = c && c.f === P();
    const near = S().armies.filter(o => o !== a && o.f === P() && GEO.dist(o.tile, a.tile) === 1);
    const fortHint = '驻守满一周，守方战力 +10%；在本国城中，士气恢复 +50%。';
    const dismissal = GAME.dismissalReason(a);
    const training = GAME.trainingArmy(a);
    const trainingLock = disabledBecause(training ? '有营正在换装，军团必须留在原城' : '');
    const locked = dismissal ? `disabled title="${esc(dismissal)}"` : '';
    const cap = GAME.armyCap(a), over = a.units.length > cap;
    let h = `<div class="ph"><div><h2>${esc(GAME.armyName(a))}</h2><div class="sub">${over ? `<span class="neg">超编 ${a.units.length}/${cap}，不可再并</span>` : `${a.units.length}/${cap} 营`} · ${fmt(GAME.sumStr(a.units, a.f))} 人${inOwn ? ' · 驻' + c.name : ''}</div></div><button class="x" data-act="desel">×</button></div>`;
    const supply = GAME.supplyStatus(a, true);
    const supplyLoss = GAME.supplyLossFactor(a.f);
    if (!supply.ok) h += `<p class="army-supply"><span class="chip red">断粮</span> ${esc(supply.reason)}
      ${GAME.supplyPenalty(a) === 1 ? '本周还有存粮。' : `每周士气减约 ${weekly(8 * supplyLoss)}，损兵约 ${weekly(3 * supplyLoss)}%。`}断粮时不能补员，士气也更难恢复。</p>`;
    h += frontierHTML(a.tile) + genBlock(GAME.gen(a.gen), a.f);
    const deputy = GAME.gen(a.deputy);
    if (deputy) h += `<div class="sec">${GAME.civil(deputy) ? '参军' : '副将'}</div>` + genBlock(deputy, a.f);
    if (GAME.weakCommand(GAME.gen(a.gen)) < 1) h += '<p class="neg">主将不擅长领兵 · 统兵限三营，士气恢复减半。</p>';
    h += `<div class="row"><span>士气 ${Math.round(a.morale)}</span><div class="grow">${meter(a.morale, GAME.moraleCap(a.f), a.morale < 40 ? 'red' : '')}</div><span class="cost">行军力 ${Math.round(a.mp * 10) / 10}/${Math.round(GAME.armyMP(a) * 10) / 10}</span></div>`;
    h += `<div class="btns"><button class="btn ${moveMode ? 'red' : ''}" data-act="movemode" ${trainingLock}>行军${kb('M')}</button>${a.path && a.path.length ? `<button class="btn red" data-act="cont" ${disabledBecause(a.mp > 0 ? '' : '本周行军力已尽')}>继续行军${kb('C')}</button><button class="btn" data-act="stop">取消路线</button>` : ''}<button class="btn" data-act="sentry" aria-pressed="${!!a.sentry}" title="${fortHint}">驻守（筑垒）${kb('␣')}</button><button class="btn" data-act="reward" ${disabledBecause(GAME.rewardReady(a) ? fundsShortfall(GAME.fac(P()).gold, GAME.rewardCost(a)) : '26 周内已犒军')} title="士气 +30，主将经验 +15；26 周一次">犒军 ${GAME.rewardCost(a)} 贯</button><button class="btn" data-act="genpick">${a.gen != null ? '换将' : '任将'}</button>${a.gen != null ? '<button class="btn" data-act="deputy-pick">副将</button>' : ''}${inOwn ? `<button class="btn" data-act="disband" ${trainingLock} title="诸营并入守军，编内每营每周军饷约 0.06 贯，超编约 0.12 贯，满编人数各阶相同">解散入城</button>` : ''}<button class="btn" data-act="dismiss-army" ${trainingLock || locked}>遣散全军</button></div>`;
    if (inOwn && a.f === 'song') h += eliteCard(a);
    if (training) h += '<p class="neg">有营换装，军团必须留在原城。可在城池的营造队列取消换装。</p>';
    h += `<p class="note">${a.fortT != null ? (GAME.fortified(a) ? '已筑垒。' : '筑垒中。') : ''}${fortHint}</p>`;
    const exposure = GAME.expeditionRate(a);
    if (exposure) h += `<p class="neg">水土不服，每周损员约 ${fmtAmount((1 - Math.pow(1 - exposure, 7 / 90)) * 100)}%${GEO.terrain[a.tile] === GEO.T.TUNDRA ? '（仅计冬日）' : ''}。</p>`;
    if (GAME.canSail(a)) h += `<p class="note">舟师足以运载全军，可以渡江或渡海。</p>`;
    if (near.length) h += `<div class="army-merge"><div class="sec">相邻友军</div>` + near.map(o => `<div class="army-merge-row"><b>${esc(GAME.armyName(o))}（${o.units.length} 营）</b>
      <div class="army-merge-orders">${mergeButton(o, 'merge', '并入本军', GAME.mergeInfo(a.id, o.id))}${mergeButton(o, 'merge-out', '本军并入对方', GAME.mergeInfo(o.id, a.id))}</div></div>`).join('') + '</div>';
    h += `<div class="sec">各营</div><div class="note army-upkeep">每周军饷 ${upkeepText(GAME.armyUpkeep(a))}</div>`;
    if (dismissal) h += `<div class="note neg">${esc(dismissal)}</div>`;
    const leaving = inOwn ? batchButton('transfer-city', '留驻所选', a.id, selectedUnits(a).length ? '' : '请先选择兵营') : '';
    h += unitPanel(a, leaving, locked);
    if (inOwn && c.garrison.length) {
      h += `<div class="sec">城中守军可补入</div>`;
      h += `<div class="btns">${transferButton(a, c)}</div>`;
      h += c.garrison.map((u, i) => `<div class="row unit-row"><button type="button" class="unit-select" data-act="garrison-pick" data-arg="${i}" aria-pressed="${unitPick.has(u)}" ${u.training == null ? '' : 'disabled'}>
        ${UNITART.img(P(), u.t, 34)}<span class="grow">${unitName(P(), u.t)} · ${fmt(GAME.sumStr([u], P()))} 人${u.training == null ? '' : ' · 正在换装'}</span></button></div>`).join('');
    }
    h += `<p class="note">${TOUCH.matches ? '轻点目标格查看路线，再点一次或点「出发」' : '选中后右键目标格行军，或左键点两次'}。目标格是交战中的敌军时才会进攻。</p><p class="note">${recoveryText()}</p>`;
    return h;
  }
  function foreignArmyHTML(a) {
    const g = GAME.gen(a.gen), d = GAME.gen(a.deputy);
    const camp = a.frontier != null && GAME.frontierAt(a.tile);
    const foundation = !camp && GAME.frontierAt(a.tile)?.kind === 'foundation';
    const cnt = {}; for (const u of a.units) cnt[u.t] = (cnt[u.t] || 0) + 1;
    return `<div class="ph">${facSeal(a.f, '')}<div><h2>${esc(GAME.armyName(a))}</h2><div class="sub">【${camp ? DATA.FRONTIER.guards[camp.kind].name : facName(a.f)}】${a.units.length} 营 · ${fmt(GAME.sumStr(a.units, a.f))} 人</div></div><button class="x" data-act="desel">×</button></div>
      ${genBlock(g, a.f)}
      ${d ? `<div class="sec">${GAME.civil(d) ? '参军' : '副将'}</div>` + genBlock(d, a.f) : ''}
      ${GAME.weakCommand(g) < 1 ? '<p class="neg">主将不擅长领兵</p>' : ''}
      <div class="chips">${Object.entries(cnt).map(([t, n]) => `<span class="chip uchip">${UNITART.img(a.f, t, 22)}${unitName(a.f, t)}×${n}</span>`).join('')}</div>
      <p>${camp ? '正在守寨' : '关系：' + (a.f === 'rebel' ? '<span class=neg>乱军</span>' : relText(a.f))}　士气 ${Math.round(a.morale)}</p>
      ${camp ? '<p class="note">攻下山寨可获得钱粮，并选择招降部众或收缴宝物。</p>' : ''}
      ${foundation ? frontierHTML(a.tile) : ''}`;
  }

  function dismissSelected(owner, indices) {
    const result = GAME.dismissUnits(owner, indices);
    if (!result.ok) { toast(result.msg); return; }
    unitPick.clear();
    if (owner.units && !GAME.army(owner.id)) {
      const c = GAME.cityAt(owner.tile);
      select(c?.f === P() ? { type: 'city', id: c.id, tile: c.tile } : null);
    } else {
      showSavedPath(); refreshSide(); RENDER.markDirty();
    }
    refreshTop();
    const detail = result.abroad ? '客军散于异域，无可收还' : `收还丁口 ${fmtAmount(result.man)}`;
    toast(`已遣散 ${result.indices.length} 营。${detail}。`);
  }
  function confirmDismissArmy(a) {
    const indices = a.units.map((u, i) => i);
    const info = GAME.dismissalInfo(a, indices);
    if (!info.ok) { toast(info.msg); return; }
    const detail = info.abroad ? '客军散于异域，无可收还。' : `可收还丁口 ${fmtAmount(info.man)}。`;
    confirmBox(`遣散全军 ${indices.length} 营，每周可省${upkeepText(info.upkeep)}。${detail}确认遣散吗？`, () => dismissSelected(a, indices));
  }
  function finishUnitOrder(result, text) {
    if (!result.ok) { toast(result.msg); return; }
    unitPick.clear();
    showSavedPath();
    refreshSide();
    refreshTop();
    RENDER.markDirty();
    toast(text(result));
  }

  // ---------- 动作 ----------
  function act(k, arg, el, ev) {
    const F = S() ? GAME.fac(P()) : null;
    const c = sel && sel.type === 'city' ? GAME.city(sel.id) : null;
    const a = sel && sel.type === 'army' ? GAME.army(sel.id) : null;
    switch (k) {
      case 'sound': toggleSound(); break;
      case 'menutoggle': setMenu(el.getAttribute('aria-expanded') !== 'true'); break;
      case 'maptoggle': setMini(el.getAttribute('aria-expanded') !== 'true'); break;
      case 'drawertoggle': setDrawer(el.getAttribute('aria-expanded') !== 'true'); break;
      case 'terrain': showTileTerrain(+arg); break;
      case 'seek-city': if (c && GAME.seekKind(c)) showSeek(c); break;
      case 'frontier-order':
        if (sel && GAME.orderFoundation(sel.tile, arg)) {
          toast(arg === 'claim' ? '地基已据' : '已发钱粮营筑');
          refreshTop(); refreshSide(); RENDER.markDirty();
        } else toast(GAME.foundationOrder(sel?.tile).msg || '筑城条件已变化');
        break;
      case 'inspect-town': {
        const town = GAME.cityAt(sel?.tile);
        if (town) select({ type: 'city', id: town.id, tile: town.tile });
        break;
      }
      case 'inspect-army': {
        const unit = GAME.armyAt(sel?.tile);
        if (unit && (unit.f === P() || S().visible[unit.tile])) select({ type: 'army', id: unit.id, tile: unit.tile });
        break;
      }
      case 'zoomin': zoomCenter(1.2); break;
      case 'zoomout': zoomCenter(1 / 1.2); break;
      case 'cancelpreview': cancelPreview(); break;
      case 'go': if (pendingTarget >= 0) orderMove(pendingTarget); else toast('请先选择目标格'); break;
      case 'desel': select(null); break;
      case 'ctab': cityTab = arg; refreshSide(); break;
      case 'unit-study': showUnitStudy(); break;
      case 'ranks': showRankList(); break;
      case 'build':
        if (c?.f === P() && GAME.queueBuilding(c.id, arg)) { guide('build'); refreshSide(); refreshTop(); }
        else toast(c?.f === P() && GAME.buildingFull(c) ? '城中营造已满' : '条件未满足，或这一项已在营造队列中');
        break;
      case 'great-work': {
        const work = DATA.GREAT_WORKS[arg];
        if (!work || c?.f !== P()) { toast('这座城目前不能修建这项工程'); break; }
        confirmBox(`在${c.name}修建${work.name}，需要 ${work.gold} 贯。完工后${work.desc}。`, () => {
          if (c.f === P() && GAME.queueWork(c.id, arg)) { toast(`${work.name}已入营造队列。`); refreshSide(); refreshTop(); }
          else toast(c.f === P() && F.gold < work.gold ? '钱不够，无法开工' : '城市条件已变化，请重新选择');
        });
        break;
      }
      case 'city-upgrade':
        if (c?.f === P() && GAME.queueTier(c.id)) refreshSide();
        else {
          const rank = c?.f === P() && GAME.tierUpgrade(c);
          toast(rank?.queued ? '已在筹备升等' : rank?.needs.filter(([met]) => !met).map(([, need]) => need).join('、') || '这座城池当前无法升级');
        }
        break;
      case 'city-role-menu': if (c?.f === P()) showCityRoles(c); break;
      case 'city-role':
        if (c?.f === P() && GAME.setCityRole(c.id, arg)) { closeModal(); refreshSide(); refreshTop(); }
        else if (c?.f === P() && c.role === arg) toast('此城已循此业');
        else if (c?.f === P() && GAME.roleTime(c, DATA.CITY_ROLE_CHANGE.cooldown)) toast('暂时不能再次更改定位');
        else toast(c?.f === P() && c.role && F.gold < DATA.CITY_ROLE_CHANGE.gold ? '府库不足，暂不可改制' : '此城暂不可定此业');
        break;
      case 'demolish':
        if (c?.f !== P() || !c.buildings[arg] || !B[arg]) { toast('此建筑已不在册'); break; }
        confirmBox(`拆除${c.name}的${B[arg].name}，可腾出一处，旧费不返。`, () => {
          if (c.f === P() && GAME.demolishBuilding(c.id, arg)) { refreshSide(); refreshTop(); RENDER.markDirty(); }
          else toast('此建筑已不可拆除');
        });
        break;
      case 'recruit': {
        const count = Number(el.closest('.recruit-row').querySelector('[data-recruit-count]').value);
        const queued = c?.f === P() ? GAME.queueUnits(c.id, arg, count) : 0;
        if (queued) guide('recruit', true);
        else { toast('仅排入 0 营，户口或军资不足'); break; }
        toast(queued < count ? `仅排入 ${queued} 营` : `已排入 ${queued} 营`);
        refreshSide(el); refreshTop();
        break;
      }
      case 'deq':
        if (c?.f !== P() || !c.queue[+arg]) { toast('此项军令工单已不在列'); break; }
        GAME.dequeue(c.id, +arg); refreshSide(); refreshTop(); break;
      case 'hurry':
        if (c?.f === P() && GAME.hurry(c.id)) { toast(`已加急，下${TU()}完工`); refreshSide(); refreshTop(); }
        else toast(c?.f === P() && c.queue[0] ? '府库不足，暂不可加急' : '暂无在办事务可加急');
        break;
      case 'relief':
        if (c?.f === P() && GAME.relief(c.id)) { refreshSide(); refreshTop(); }
        else toast(c?.f !== P() ? '此城不可赈济' : !GAME.reliefReady(c) ? '近年已赈济此城' : '府库不足，暂不可赈济');
        break;
      case 'migrate':
        if (c?.f === P() && GAME.migrate(c.id)) { refreshSide(); refreshTop(); }
        else toast(c?.f !== P() || !GAME.migrateOk(c) ? '城中户额已盈，或迁民未久' : '府库不足，暂不可迁民');
        break;
      case 'reward':
        if (a?.f === P() && GAME.rewardArmy(a.id)) { refreshSide(); refreshTop(); }
        else toast(a?.f !== P() ? '此军不在册' : !GAME.rewardReady(a) ? '26 周内已经犒军' : '府库不足，暂不可犒军');
        break;
      case 'donate-open': showDonation(); break;
      case 'donate': { const d = GAME.donateInfo(P()); const n = arg === 'all' ? d.left : Math.ceil(d.cap / 4); const got = GAME.donate(P(), n); if (!got) toast('这期捐资额度已用完或国库不足'); showTech(); refreshTop(); break; }
      case 'govpick':
        if (c?.f === P()) pickGovernor(c);
        else toast('此城不可任命知州');
        break;
      case 'govoff':
        if (c?.f !== P() || c.governor == null) { toast('此城暂无知州可卸'); break; }
        GAME.unassign(c.governor); refreshSide(); break;
      case 'delegate':
        if (c?.f === P() && c.governor != null) { c.delegated = !c.delegated; refreshSide(); }
        else toast('请先为本城任命知州');
        break;
      case 'delegate-all':
        showDelegationBatch(arg === 'on', returnToList(showCities)); break;
      case 'recruit-elite':
        if (GAME.army(+arg)?.f === P() && GAME.queueElite(+arg)) { refreshSide(el); refreshTop(); }
        else toast(GAME.eliteInfo(GAME.army(+arg)).reason || '此军不可募背嵬');
        break;
      case 'gpick':
      case 'apick': {
        const u = (a?.units || c?.garrison)?.[+arg];
        if (u) { unitPick.has(u) ? unitPick.delete(u) : unitPick.add(u); refreshSide(); }
        break;
      }
      case 'reinforce-unit':
      case 'reinforce-all': {
        const result = GAME.reinforceUnits(a || c, k === 'reinforce-all' ? null : [+arg]);
        finishUnitOrder(result, r => `已补足 ${r.indices.length} 营，费${refillCostText(r.cost)}。`);
        break;
      }
      case 'refit-unit': refitUnit(a || c, +arg); break;
      case 'consolidate-units': {
        const owner = a || c;
        finishUnitOrder(GAME.consolidateUnits(owner, selectedUnits(owner)), r => `已合 ${r.indices.length} 营为 ${r.retained} 营。`);
        break;
      }
      case 'dismiss-garrison': dismissSelected(c, selectedUnits(c)); break;
      case 'form': {
        if (c?.f !== P() || GAME.armyAt(c.tile)) { toast('此城暂时无法组建军团'); break; }
        const requested = c.garrison.filter(u => unitPick.has(u));
        formWithOfficers(c, requested.length ? requested : c.garrison.slice());
        break;
      }
      case 'selarmy': {
        const x = GAME.army(+arg);
        if (x) select({ type: 'army', id: x.id, tile: x.tile });
        else toast('此军已不在册');
        break;
      }
      case 'route': {
        if (c?.f !== P()) { toast('航线必须从本国港口开通'); break; }
        const result = GAME.openRoute(c.id, +arg);
        if (result.ok) { refreshSide(); refreshTop(); RENDER.markDirty(); }
        else toast(result.msg);
        break;
      }
      case 'cutroute':
        if (c?.f !== P() || !c.trade.includes(+arg)) { toast('此海路已不在册'); break; }
        c.trade = c.trade.filter(t => t !== +arg); refreshSide(); RENDER.markDirty(); break;
      case 'movemode': moveMode = !moveMode; $('map').style.cursor = moveMode ? 'crosshair' : 'default'; refreshSide(); break;
      case 'stop': a.path = []; cancelPreview(); refreshSide(); refreshTop(); break;
      case 'cont': continueArmies([a.id]); break;
      case 'court': showCourt(); break;
      case 'settings': showSettings(); break;
      case 'guideoff': S().guide = S().guide || {}; S().guide.off = 1; refreshSide(); break;
      case 'gototile': { closeModal(); const t = +arg; RENDER.centerOn(t); RENDER.flash(t); break; }
      case 'nextcity': nextIdleCity(); break;
      case 'contall': continueAll(); break;
      case 'contall-panel': closeModal(); continueAll(); break;
      case 'nextidle': nextIdle(); break;
      case 'nextrouted': nextIdle(true); break;
      case 'sentry': if (a?.f === P()) sentryOrder(a); else toast('此军不可下令驻守'); break;
      case 'genpick':
        if (a?.f !== P()) { toast('此军已不可任将'); break; }
        pickGeneral(a.gen != null ? '更换主将' : '任命主将', g => !(g.wound > 0), g => g.tong, gid => {
          if (GAME.setArmyGeneral(a.id, gid)) refreshSide();
          else toast('这名将领暂时不能指挥这支军队');
        }, true);
        break;
      case 'deputy-pick':
        if (a?.f === P() && a.gen != null) pickGeneral('任免副将', g => g.status === 'idle' && !(g.wound > 0), g => g.tong + g.zhi, gid => {
          if (GAME.setDeputy(a.id, gid)) refreshSide();
          else toast('这名将领已有职务或受了伤，也可能是这支军队已没有主将');
        }, a.deputy != null ? '撤去副将' : false);
        else toast('请先为本军任命主将');
        break;
      case 'disband': {
        const home = a && GAME.cityAt(a.tile);
        if (!home || a.f !== P() || home.f !== P()) { toast('必须先进入本国城池，才能解散军团并编入守军'); break; }
        if (GAME.trainingArmy(a)) { toast('有营正在换装，暂不可解军'); break; }
        GAME.disband(a.id); select({ type: 'city', id: home.id, tile: home.tile });
        break;
      }
      case 'dismiss-unit': dismissSelected(a, [+arg]); break;
      case 'dismiss-army': if (a) confirmDismissArmy(a); break;
      case 'transfer-city': showTransfer(GAME.army(+arg), false); break;
      case 'transfer-army': showTransfer(GAME.army(+arg), true); break;
      case 'garrison-pick': {
        const unit = a && GAME.cityAt(a.tile)?.garrison[+arg];
        if (unit && unit.training == null) { unitPick.has(unit) ? unitPick.delete(unit) : unitPick.add(unit); refreshSide(); }
        break;
      }
      case 'merge':
      case 'merge-out': {
        if (el.getAttribute('aria-disabled') === 'true') { toast(el.title); break; }
        if (a?.f !== P()) { toast('本军已不在册'); break; }
        const receiver = k === 'merge' ? a.id : +arg, source = k === 'merge' ? +arg : a.id;
        const result = GAME.mergeArmies(receiver, source);
        if (result.ok) {
          if (!GAME.army(a.id)) {
            const merged = GAME.army(receiver);
            select({ type: 'army', id: merged.id, tile: merged.tile });
            if (phone.matches) setDrawer(true);
          } else { unitPick.clear(); showSavedPath(); refreshSide(); RENDER.markDirty(); }
          refreshTop(); toast(result.msg);
        } else toast(result.msg);
        break;
      }
      case 'tech': showTech(); break;
      case 'treasury': showTreasury(); break;
      case 'reward-host': {
        const reward = GAME.hostReward();
        if (reward.ok) confirmBox(`拨钱 ${reward.cost} 贯犒赏三军，全国军团士气 +20。一年一次。`, () => {
          toast(GAME.hostReward(P(), true).msg); refreshTop(); refreshSide(); showTreasury();
        }, showTreasury);
        else toast(reward.msg);
        break;
      }
      case 'settech':
        if (!GAME.availableTechs(P()).includes(arg)) { toast('这项科技已研究完成，或需要先完成前置科技'); break; }
        GAME.setResearch(P(), arg); guide('research'); showTech(); refreshTop(); break;
      case 'techfilter': techFilter = arg; showTech(); break;
      case 'techfold': {
        ev.preventDefault();
        const group = el.parentElement;
        group.open = !group.open;
        techFolds.set(arg, group.open);
        break;
      }
      case 'techcolumn': {
        const open = el.getAttribute('aria-expanded') !== 'true';
        techFolds.set('desktop:' + arg, open);
        el.setAttribute('aria-expanded', open);
        for (const col of $('modal').querySelectorAll(`.tech-era-cell[data-column="${arg}"] > div`)) col.classList.toggle('hidden', !open);
        break;
      }
      case 'techdesc': el.setAttribute('aria-expanded', el.getAttribute('aria-expanded') !== 'true'); break;
      case 'gens': showGenerals(); break;
      case 'hire': showHire(); break;
      case 'genspage': if (arg === 'vault') showVault(); else showGenerals(); break;
      case 'genfilter': genFilter = arg; genPage = 0; showGenerals(); break;
      case 'genview': showGeneral(+arg); break;
      case 'dip': showDiplomacy(); break;
      case 'dipfilter': dipFilter = arg; showDiplomacy(); break;
      case 'nation': showNation(arg); break;
      case 'cities': showCities(); break;
      case 'city-page': cityPage = arg; showCities(); break;
      case 'city-idle-filter': cityQueueIdle = !cityQueueIdle; showCities(); break;
      case 'city-filter': cityFilter = arg; showCities(); break;
      case 'city-sort': citySort = arg; showCities(); break;
      case 'city-governor': {
        const town = GAME.city(+arg);
        if (town?.f === P()) pickGovernor(town, returnToList(showCities));
        break;
      }
      case 'city-unassign':
      case 'city-delegate': {
        const town = GAME.city(+arg);
        if (town?.f !== P() || town.governor == null) break;
        const back = returnToList(showCities);
        if (k === 'city-unassign') { GAME.unassign(town.governor); toast(`已卸任${town.name}知州`); }
        else town.delegated = !town.delegated;
        refreshSide(); refreshTop(); back();
        break;
      }
      case 'city-plan-build': {
        const town = GAME.city(+arg);
        if (town?.f === P()) pickBuilding(returnToList(showCities), town);
        break;
      }
      case 'batch-build':
      case 'batch-governor':
      case 'batch-relief':
      case 'batch-loyalty':
      case 'batch-captive':
      case 'batch-army-reward': {
        const render = el.closest('.task-overview') ? showTasks :
          k === 'batch-loyalty' || k === 'batch-captive' ? showGenerals :
          k === 'batch-army-reward' ? () => showArmies(arg) : showCities;
        const batch = { 'batch-build': pickBuilding, 'batch-governor': showGovBatch, 'batch-relief': showReliefBatch,
          'batch-loyalty': showLoyaltyBatch, 'batch-captive': showCaptiveBatch, 'batch-army-reward': showArmyRewardBatch };
        batch[k](returnToList(render));
        break;
      }
      case 'tasks': showTasks(); break;
      case 'task-town':
      case 'task-works': {
        const town = GAME.city(+arg);
        if (town?.f === P()) { closeModal(); openTownTask(town, k === 'task-works'); }
        break;
      }
      case 'task-general': showGeneral(+arg, { back: returnToList(showTasks) }); break;
      case 'list-reward-army': {
        const army = GAME.army(+arg);
        if (army?.f !== P()) break;
        const sort = el.closest('.army-overview').dataset.sort, back = returnToList(() => showArmies(sort));
        if (!GAME.rewardArmy(army.id)) toast('26 周内已经犒军，或府库不足');
        refreshTop(); refreshSide(); back();
        break;
      }
      case 'armies': showArmies(arg); break;
      case 'chron': showChronicle(arg); break;
      case 'honors': showHonors(); break;
      case 'retire': confirmBox('确认禅位后，将按当前功业结算本局。之后仍可读取已有存档。', () => showSettlement('retire'), showSettings); break;
      case 'save': showSave(false); break;
      case 'help': showHelp(); break;
      case 'changelog': showChangelog(); break;
      case 'goto': { const [type, id] = arg.split(':'); closeModal(); if (type === 'c') { const x = GAME.city(+id); select({ type: 'city', id: x.id, tile: x.tile }); RENDER.centerOn(x.tile); } else { const x = GAME.army(+id); if (x) { select({ type: 'army', id: x.id, tile: x.tile }); RENDER.centerOn(x.tile); } } break; }
      case 'mclose': closeModal(); break;
    }
  }

  // ---------- 弹窗 ----------
  let modalLocked = false, modalOnClose = null;
  function fundsShortfall(gold, cost) {
    return gold < cost ? `府库不足，尚缺 ${fmtAmount(Math.ceil(cost - gold))} 贯` : '';
  }
  function disabledBecause(reason) {
    return reason ? `disabled data-disabled-reason="${esc(reason)}"` : '';
  }
  let disabledReasonId = 0;
  function showDisabledReasons(root) {
    for (const button of root.querySelectorAll('button:disabled:not([aria-describedby])')) {
      const reason = document.createElement('small');
      reason.className = 'disabled-reason';
      reason.id = 'disabled-reason-' + ++disabledReasonId;
      reason.textContent = button.dataset.disabledReason || button.title || '此项暂不可行';
      button.setAttribute('aria-describedby', reason.id);
      const field = document.createElement('span');
      field.className = 'disabled-field';
      button.replaceWith(field);
      field.append(button, reason);
    }
  }
  function openModal(html, opts = {}) {
    const bg = $('modal-bg'), modal = $('modal');
    if (bg.classList.contains('hidden')) AUDIO.play('paper');
    modalLocked = !!opts.lock; modalOnClose = opts.onClose || null;
    modal.onclick = null;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    bg.classList.toggle('modal-sheet', !!opts.sheet);
    modal.innerHTML = `<header class="modal-heading">
      ${opts.sheet ? '<span class="sheet-handle" aria-hidden="true"></span>' : '<span class="heading-corner" data-decoration aria-hidden="true"></span>'}
      ${opts.lock ? '' : '<button type="button" class="mclose" data-act="mclose" aria-label="关闭">×</button>'}</header>
      <div class="modal-content">${html}</div>${opts.footer ? '<footer class="modal-footer">' + opts.footer + '</footer>' : ''}`;
    const heading = modal.querySelector('.modal-heading');
    const title = modal.querySelector('.modal-content > h1');
    if (title) {
      title.id = 'modal-title';
      heading.append(title);
      modal.setAttribute('aria-labelledby', title.id);
      modal.removeAttribute('aria-label');
    } else {
      heading.classList.add('titleless');
      modal.removeAttribute('aria-labelledby');
      modal.setAttribute('aria-label', '结算');
    }
    const handle = heading.querySelector('.sheet-handle');
    if (handle && !modalLocked) {
      let start;
      handle.onpointerdown = e => { start = e.clientY; handle.setPointerCapture(e.pointerId); };
      handle.onpointercancel = () => { start = undefined; };
      handle.onpointerup = e => {
        if (start !== undefined && e.clientY - start >= 56) closeModal();
        start = undefined;
      };
    }
    layoutText(modal);
    showDisabledReasons(modal);
    for (const table of modal.querySelectorAll('table.t')) {
      const scroll = document.createElement('div');
      scroll.className = 'table-scroll';
      table.replaceWith(scroll);
      scroll.append(table);
    }
    modal.style.width = opts.width || '';
    $('modal-bg').classList.remove('hidden');
  }
  const modalScroller = panel => panel.closest('.modal-content');
  function closeModal() {
    if (!$('modal-bg').classList.contains('hidden')) AUDIO.play('paper');
    $('modal-bg').classList.add('hidden'); $('modal').innerHTML = '';
    const f = modalOnClose; modalOnClose = null; modalLocked = false;
    if (f) f();
    else setTimeout(processPending, 10);
  }
  function confirmBox(text, yes, cancel, modern = false) {
    const actions = `<button class="btn" id="cn">${modern ? '取消' : '作罢'}</button><button class="btn red" id="cy">${modern ? '确认' : '准奏'}</button>`;
    openModal(`<h1>${modern ? '确认操作' : '请旨'}</h1><div class="story">${esc(text)}</div>`,
      { width: '520px', sheet: true, footer: actions, onClose: cancel });
    $('cy').onclick = () => { modalOnClose = null; closeModal(); yes(); }; $('cn').onclick = closeModal;
  }
  function noticeBox(title, text, onClose) {
    openModal(`<h1>${esc(title)}</h1><div class="story">${esc(text)}</div>`, {
      width: '520px', sheet: true, footer: '<button class="btn red" id="notice-ok">知道了</button>', onClose,
    });
    $('notice-ok').onclick = closeModal;
  }
  function pickGeneral(title, filter, sortKey, cb, allowNone, options = {}) {
    const noneLabel = typeof allowNone === 'string' ? allowNone : '不设主将';
    const noneCap = typeof allowNone === 'string' ? '' : '4';
    const list = S().generals.filter(g => g.f === P() && GAME.availableIdle(g) && filter(g)).sort((x, y) => sortKey(y) - sortKey(x));
    const ready = '<p class="note">目前没有空闲将领。可以等科举、等将领来投，或在将领名册中召回人选。</p>';
    const choose = id => `<button class="btn sm" type="button" data-pg="${id}">${id < 0 && options.skip ? '跳过' : '选'}</button>`;
    const recommend = g => options.effect && g === list[0] ? ' <span class="chip pos">荐</span>' : '';
    const modalOptions = { width: options.effect ? '920px' : '720px', onClose: options.back || (() => {}), footer: options.footer };
    if (phone.matches) {
      const cards = list.map(g => recordCard(
        `${PORTRAIT.img(g, 40, 'alt=""')}<div class="record-name"><button type="button" class="record-link" data-pg-gen="${g.id}"><b>${esc(g.name)}</b></button>${generalBadges(g)}${recommend(g)}</div>
        <span class="note">${stanceTag(g)} · 可统 ${GAME.capFor(g.id)} 营</span>`,
        `<div class="chips">${generalStatChips(g)}</div>${options.effect ? '<p class="note">' + options.effect(g) + '</p>' : ''}`, choose(g.id))).join('');
      const none = allowNone ? recordCard(`<b>${noneLabel}</b>${noneCap ? ' <span class="note">可统 4 营</span>' : ''}`, '', choose(-1)) : '';
      openModal(`<h1>${title}</h1><div class="record-list record-picker">${options.effect ? cards + none : none + cards}${list.length ? '' : ready}</div>`, modalOptions);
    } else {
      let h = `<h1>${title}</h1><div class="scroll" style="max-height:60vh"><table class="t general-picker-table"><tr><th>姓名</th><th>年</th><th>统</th><th>武</th><th>智</th><th>政</th><th>特技</th><th>立场</th><th>统兵</th>${options.effect ? '<th>' + (options.effectHeading || '效果') + '</th>' : ''}<th></th></tr>`;
      const none = allowNone ? `<tr><td>${noneLabel}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td>${noneCap}</td>${options.effect ? '<td></td>' : ''}<td>${choose(-1)}</td></tr>` : '';
      if (!options.effect) h += none;
      for (const g of list) h += `<tr><td>${PORTRAIT.img(g, 30)} <b>${esc(g.name)}</b>${g.hist ? ' <span class=chip>史</span>' : ''}${recommend(g)}</td><td>${S().year - g.birth}</td><td>${g.tong}</td><td>${g.wu}</td><td>${g.zhi}</td><td>${g.zheng}</td><td>${GAME.skillList(g).map(k => `<span class="skill" title="${DATA.SKILLS[k]}">${k}</span>`).join(' ')}</td><td>${stanceTag(g)}</td><td>${GAME.capFor(g.id)}</td>${options.effect ? '<td>' + options.effect(g) + '</td>' : ''}<td>${choose(g.id)}</td></tr>`;
      if (options.effect) h += none;
      h += `</table>${list.length ? '' : ready}</div>`;
      openModal(h, modalOptions);
    }
    $('modal').onclick = e => {
      const info = e.target.closest('[data-pg-gen]');
      if (info) { showGeneral(+info.dataset.pgGen, { back: () => pickGeneral(title, filter, sortKey, cb, allowNone, options), readOnly: true }); return; }
      const b = e.target.closest('[data-pg]'); if (!b) return; const id = +b.dataset.pg;
      if (!options.keepOpen || id < 0) {
        modalOnClose = () => {};
        closeModal();
      }
      cb(id < 0 ? null : id); refreshTop();
    };
  }

  const TECH_BRANCHES = ['农桑', '工技', '兵学', '文治', '航海'];
  const techFolds = new Map();
  let techFilter = null;
  function filterTabs(action, label, choices, selected) {
    return `<div class="filter-tabs" role="group" aria-label="${label}">${choices.map(([id, name]) =>
      `<button type="button" class="btn ${selected === id ? 'red' : ''}" data-act="${action}" data-arg="${id}" aria-pressed="${selected === id}">${name}</button>`).join('')}</div>`;
  }
  function techCard({ id, t, known, can, cur }, sci) {
    const cost = GAME.techCost(P(), id);
    const lessons = GAME.fac(P()).techLessons[id];
    const name = `<b>${esc(t.name)}</b>`;
    const desc = esc(t.desc);
    const requirements = (t.req || []).filter(key => !phone.matches || !GAME.fac(P()).techs[key]);
    const choose = `data-act="settech" data-arg="${id}"`;
    return `<article class="tech ${known ? 'known' : can ? 'avail' : 'lock'} ${cur ? 'cur' : ''}" ${can ? choose : ''}>
      <div class="tech-title">${can ? `<button type="button" class="tech-pick" ${choose}>${name}</button>` : name}
        ${known ? '<span class="note">已学</span>' : `<span class="cost">${cost}</span>`}</div>
      ${phone.matches ? `<p class="tech-desc">${desc}</p>` : `<button type="button" class="tech-desc" data-act="techdesc" title="${desc}" aria-expanded="false"><span>${desc}</span></button>`}
      ${requirements.length && !known ? `<span class="cost tech-req">需 ${requirements.map((r, i) => `<span class="keep">${esc(TECH[r].name)}${i + 1 < requirements.length ? '、' : ''}</span>`).join('')}</span>` : ''}
      ${!known && lessons ? `<span class="note pos">缴获习得 · 所需文教 −${lessons * 20}%</span>` : ''}
      ${cur ? meter(sci, cost, 'gold') : ''}</article>`;
  }
  function showTech() {
    const F = GAME.fac(P());
    const av = new Set(GAME.availableTechs(P()));
    const eras = (DATA.ERAS || ['', '中兴', '开海', '万国']).slice(1);
    const techs = Object.entries(TECH).map(([id, t]) => ({ id, t, known: !!F.techs[id], can: av.has(id), cur: F.research === id }));
    techs.sort((a, b) => a.t.cost - b.t.cost);
    const branchTech = TECH_BRANCHES.map(branch => techs.filter(x => x.t.branch === branch));
    const active = TECH[F.research]?.branch || branchTech.find(group => group.some(x => x.can))?.[0]?.t.branch || TECH_BRANCHES[0];
    const filter = techFilter ?? (phone.matches ? 'available' : 'all');
    const filtered = list => list.filter(x => filter === 'all' || (filter === 'available' ? x.can : x.known));
    const cards = list => filtered(list).map(x => techCard(x, F.sci)).join('');
    const branchTitle = (br, entries) => `<b>${br}</b> <span class="note">已学 ${entries.filter(x => x.known).length} / 共 ${entries.length}</span>
      ${entries.some(x => x.cur) ? '<span class="tech-current" aria-label="研究中">研</span>' : ''}`;
    const eraTech = (entries, index) => entries.filter(x => (x.t.era || 1) === index + 1);
    const mobileBranch = (br, index) => {
      const entries = branchTech[index];
      return `<details class="tech-branch" ${(techFolds.get(br) ?? (br === active)) ? 'open' : ''}>
        <summary data-act="techfold" data-arg="${br}">${branchTitle(br, entries)}</summary>
        ${eras.map((era, i) => {
          const list = eraTech(entries, i), content = cards(list);
          if (!content) return '';
          const key = br + ':' + i, open = techFolds.get(key) ?? !list.every(x => x.known);
          return `<details class="tech-era" ${open ? 'open' : ''}><summary data-act="techfold" data-arg="${key}">${era}</summary>${content}</details>`;
        }).join('') || '<p class="note">此分支暂无符合条件的科技。</p>'}</details>`;
    };
    const desktopOpen = TECH_BRANCHES.map((_, i) => techFolds.get('desktop:' + i) ?? true);
    const desktopTree = () => `<div class="techgrid tech-columns">${TECH_BRANCHES.map((br, i) =>
      `<button class="tech-column" type="button" data-act="techcolumn" data-arg="${i}" aria-expanded="${desktopOpen[i]}">${branchTitle(br, branchTech[i])}</button>`).join('')}</div>
      ${eras.map((era, i) => {
        const row = branchTech.map(entries => cards(eraTech(entries, i)));
        if (!row.some(Boolean)) return '';
        return `<section class="tech-era-row"><h2>${era}</h2><div class="techgrid">${row.map((content, col) =>
          `<div class="tech-era-cell" data-column="${col}"><div ${desktopOpen[col] ? '' : 'class="hidden"'}>${content}</div></div>`).join('')}</div></section>`;
      }).join('')}`;
    const research = TECH[F.research];
    const needed = research ? GAME.techCost(P(), F.research) : 0;
    const overview = `<section class="research-summary"><div class="ledger-head"><strong>${research ? esc(research.name) : '还没选择研究项目'}</strong>
      ${research ? '<span class="chip">研习中</span>' : ''}</div>
      <div class="ledger-meta"><span>每周文教 ${weekly(F.income.sci)}</span><span>已积 ${Math.round(F.sci)}${research ? ' / ' + needed : ''}</span></div>
      ${research ? meter(F.sci, needed, 'gold') : ''}</section>
      <button type="button" class="btn text-action" data-act="donate-open">捐资助学</button>`;
    const h = `<h1>格物致知</h1><div class="tech-panel ${phone.matches ? 'ledger tech-ledger' : ''}">${overview}
      ${filterTabs('techfilter', '科技筛选', [['all', '全部'], ['available', '只看可研'], ['known', '只看已学']], filter)}
      <div class="scroll tech-tree">${phone.matches ? TECH_BRANCHES.map(mobileBranch).join('') : desktopTree()}</div></div>`;
    openModal(h, { width: '1040px' });
  }

  function showDonation() {
    const dn = GAME.donateInfo(P()), F = GAME.fac(P());
    const reason = dn.left ? fundsShortfall(F.gold, dn.rate) : '这期捐资已达到上限。';
    const affordable = Math.floor(Math.max(0, F.gold) / dn.rate) * dn.rate;
    const part = Math.min(dn.left * dn.rate, Math.ceil(dn.cap / 4) * dn.rate, affordable);
    openModal(`<h1>捐资助学</h1><p class="note">每 ${dn.rate} 贯折文教 1，这期还可增加文教 ${dn.left}。</p>
      <div class="tech-donations"><button type="button" class="btn" data-act="donate" data-arg="part" ${disabledBecause(reason)}>捐 ${part || dn.rate} 贯</button>
      <button type="button" class="btn red" data-act="donate" data-arg="all" ${disabledBecause(reason)}>尽捐 ${Math.min(dn.cost, affordable) || dn.rate} 贯</button></div>`,
      { width: '520px', sheet: true, onClose: showTech });
  }

  const GEN_STATUSES = [['idle', '候命'], ['army', '统军'], ['gov', '知州'], ['court', '朝臣']];
  const GEN_SORT = [
    ['total', '综合', g => g.tong + g.wu + g.zhi + g.zheng],
    ...Object.entries(GAME.STAT_NAME).map(([k, title]) => [k, title, g => g[k]]),
    ['lv', '级', g => g.lv || 1], ['loyalty', '忠诚', g => g.loyalty ?? 0], ['wins', '战绩', g => g.wins || 0],
    ['age', '年龄', g => S().year - g.birth],
  ];
  const GEN_PAGE_SIZE = 48;
  let genFilter = 'all', genSort = 'total', genDir = -1, genPage = 0;
  function recordCard(head, detail, buttons, attrs = '') {
    return `<article class="record-card ${attrs ? 'card-link' : ''}" ${attrs}><div class="record-head">${head}</div>
      ${detail}${buttons ? `<div class="record-actions">${buttons}</div>` : ''}</article>`;
  }
  function sortControl(key, heading) {
    const current = genSort === key;
    return `<button type="button" class="${phone.matches ? 'btn sort-chip' : 'record-link'} ${current ? 'selected-sort' : ''}" data-g-sort="${key}"
      aria-pressed="${current}">${heading}${current ? (genDir < 0 ? ' ▼' : ' ▲') : ''}</button>`;
  }
  function generalStatChips(g) {
    return Object.entries(GAME.STAT_NAME).map(([key, label]) => `<span class="chip ${genSort === key ? 'red gen-sort-stat' : ''}">${label} <b>${g[key]}</b></span>`).join('');
  }
  function statusText(g) {
    if (g.busy) {
      const days = Math.max(0, Math.round((g.busy.until - S().T) * 90));
      return (g.busy.kind === 'seek' ? '寻访中' : '潜访中') + ' · ' + esc(GAME.city(g.busy.city)?.name || '在途') + ' · 约 ' + days + ' 日';
    }
    if (g.status === 'army') { const a = GAME.army(g.loc); return a ? (a.deputy === g.id ? '副 ' : '统 ') + esc(GAME.armyName(a)) : '统军'; }
    if (g.status === 'gov') return '知 ' + esc(GAME.city(g.loc)?.name || '州府');
    if (g.status === 'idle') return '<span class="pos">候命</span>';
    if (g.status === 'court') { const o = COURT.OFFICES.find(o => o.id === COURT.officeOf(g)); return '<span class="skill">' + (o ? o.name : '朝臣') + '</span>'; }
    if (g.status === 'captive') {
      const where = generalLocation(g);
      return '陷于' + esc(facName(g.capBy)) + ' · ' + (where ? esc(GAME.city(where.id).name) : '下落未明');
    }
    return { dead: '已故', future: '未出仕', gone: '离任', cand: '待选' }[g.status] || '未详';
  }
  function captiveTenure(g) {
    const days = Math.max(0, Math.round(S().T * 90) - Math.round((g.capT ?? S().T) * 90));
    return days ? '被俘约 ' + Math.ceil(days / 7) + ' 周' : '新近被俘';
  }
  function stanceTag(g) { COURT.ensure(g); const c = g.stance === 'war' ? 'neg' : g.stance === 'peace' ? 'pos' : ''; return `<span class="${c}">${COURT.STANCE_NAME[g.stance]}</span>`; }
  function generalName(g) {
    return `<b>${esc(g.name)}</b>${generalBadges(g)}`;
  }
  function generalBadges(g) {
    return `${g.hist ? ' <span class="chip red">史</span>' : ''}${GAME.versatile(g) ? ' <span class="chip">文武兼资</span>' : ''}${g.wound > 0 ? ` <span class="chip red" title="余 ${GAME.weeks(g.wound)} 周，养伤期间不可领兵">负伤</span>` : ''}${g.custom === true ? ' <span class="chip">自创</span>' : ''}`;
  }
  function generalTags(g) {
    return GAME.skillList(g).map(k => `<span class="skill" title="${esc(DATA.SKILLS[k] || '')}">${esc(k)}</span>`).join(' ') +
      (g.items || []).map(i => ` <span class="chip" title="${esc(DATA.ITEMS[i].desc)}">${esc(DATA.ITEMS[i].name)}</span>`).join('');
  }
  function generalLocation(g) {
    if (g.status === 'army') {
      const a = GAME.army(g.loc);
      if (a && (a.f === P() || S().visible[a.tile])) return { type: 'army', id: a.id, tile: a.tile };
    }
    if (g.status === 'gov') {
      const c = GAME.city(g.loc);
      if (c && (c.f === P() || S().explored[c.tile])) return { type: 'city', id: c.id, tile: c.tile };
    }
    if (g.status === 'captive') {
      const c = GAME.city(g.jail);
      if (c && c.f === g.capBy && S().explored[c.tile]) return { type: 'city', id: c.id, tile: c.tile };
    }
    return null;
  }
  function generalButtons(g, detail = false, readOnly = false) {
    const button = (k, text, extra = '') => `<button type="button" class="btn sm ${detail && (k === 'recruit' || k === 'assign') ? 'red' : ''}" data-g="${k}" data-id="${g.id}" ${extra}>${text}</button>`;
    if (g.status === 'captive' && g.capBy === P() && !readOnly) {
      return button('recruit', '招降') + button('release', '释放') + button('exec', '斩');
    }
    if (g.status === 'captive' && g.f === P() && !readOnly) {
      return button('ransom', '赎回') + button('exchange', '换俘') + (!detail && generalLocation(g) ? button('find', '寻') : '');
    }
    if (readOnly || g.f !== P() || !GEN_STATUSES.some(([status]) => status === g.status)) return '';
    const rank = detail ? COURT.rankTerms(g) : null;
    if (g.busy) return rank ? button('rank', '封爵', disabledBecause(rank.reason)) : '';
    return button('reward', '赏', 'aria-label="赏赐 50 贯" title="赏赐 50 贯，忠诚 +12"') +
      (rank ? button('rank', '封爵', disabledBecause(rank.reason) || `title="${esc(rank.requirements)}"`) : '') +
      (GAME.availableIdle(g) ? button('gov', '任知州') + button('seek', '寻访') +
        (detail ? button('assign', '任将', g.wound > 0 ? 'disabled title="负伤期间不可领兵"' : '') : '') : button('recall', '召回')) +
      (generalLocation(g) ? button('find', '寻') : '');
  }
  function pickExchange(g, redraw) {
    const options = GAME.exchangeOptions(g);
    const rows = options.map(({ prisoner, cost }) => `<button type="button" class="choice" data-exchange="${prisoner.id}">${esc(prisoner.name)}
      <small>${cost ? '须补钱 ' + cost + ' 贯' : '交换将领无需补钱'}</small></button>`).join('');
    openModal(`<h1 class="captive-exchange">择将换俘</h1><p class="note">与【${esc(facName(g.capBy))}】换回${esc(g.name)}，各遣其将归国。</p>
      <div class="scroll" style="max-height:56vh">${rows ? '<div class="choices">' + rows + '</div>' : '<p class="note">我朝手中并无该国俘将。</p>'}</div>
      <div class="record-actions"><button type="button" class="btn" data-general-back>返回</button></div>`, { width: '540px', onClose: redraw });
    $('modal').onclick = e => {
      if (e.target.closest('[data-general-back]')) { redraw(); return; }
      const chosen = e.target.closest('[data-exchange]');
      if (!chosen) return;
      const result = GAME.exchangeCaptive(g.id, +chosen.dataset.exchange);
      if (result.ok) { refreshTop(); refreshSide(); redraw(); }
      else toast(result.msg);
    };
  }
  function handleGeneralAction(k, id, redraw) {
    const g = GAME.gen(id);
    if (k === 'seek') { if (GAME.availableIdle(g)) showSeek(null, g, redraw); return; }
    if (k === 'rank') {
      const terms = COURT.rankTerms(g);
      if (!terms || terms.reason) return;
      confirmBox(`晋封${g.name}为${terms.name}，费钱 ${terms.cost} 贯，忠诚 +${terms.loyalty}。`, () => {
        const result = COURT.grantRank(g);
        if (result.ok) AUDIO.play('rank');
        toast(result.msg); refreshTop(); refreshSide(); redraw();
      }, redraw);
      return;
    }
    if (k === 'find') {
      const where = generalLocation(g);
      if (where) { closeModal(); select(where); RENDER.centerOn(where.tile); }
      return;
    }
    if (k === 'ransom') {
      const { cost, chance, reason } = GAME.ransomInfo(g);
      if (reason) { toast(reason); return; }
      const terms = GAME.atWar(P(), g.capBy) ? `许赎约 ${Math.round(chance * 100)}%，不允则不费国帑，13 周内不能再次请求。`
        : '两国未交兵，对方有意许赎。';
      confirmBox(`遣使赎${g.name}，若得归朝，须付钱 ${cost} 贯。\n${terms}`, () => {
        const result = GAME.ransomCaptive(id);
        if (!result.ok) toast(result.msg);
        refreshTop(); refreshSide(); redraw();
      }, redraw);
      return;
    }
    if (k === 'exchange') { pickExchange(g, redraw); return; }
    if (k === 'gov') { if (appointable(g)) pickCity(g, redraw); return; }
    if (k === 'assign') { pickArmyFor(g, redraw); return; }
    if (k === 'recall') GAME.unassign(id);
    if (k === 'reward') {
      if (COURT.reward(id)) { AUDIO.play('coin'); toast(`赏赐${g.name}，忠诚升至 ${Math.round(g.loyalty)}`); guide('reward'); }
      else toast('国库不足');
    }
    if (k === 'recruit') {
      const r = GAME.recruitCaptive(id, P());
      toast(r ? `${g.name}感恩归降！` : `${g.name}不屈，拒降。`);
    }
    if (k === 'release') { GAME.releaseCaptive(id); toast(`释放${g.name}，敌国感念`); }
    if (k === 'exec') { GAME.executeCaptive(id); toast(`斩${g.name}于市`); }
    refreshTop(); refreshSide(); RENDER.markDirty();
    redraw();
  }
  function showGenerals() {
    const seats = GAME.citiesOf(P()), filled = seats.filter(c => c.governor != null).length, vacancies = seats.length - filled;
    const mine = S().generals.filter(g => g.f === P() && GEN_STATUSES.some(([status]) => status === g.status)).map(g => COURT.ensure(g));
    const missing = S().generals.filter(g => g.f === P() && g.status === 'captive');
    const caps = S().generals.filter(g => g.status === 'captive' && g.capBy === P());
    const value = GEN_SORT.find(([id]) => id === genSort)[2];
    const roster = mine.filter(g => genFilter === 'all' || g.status === genFilter)
      .sort((a, b) => genDir * (value(a) - value(b)) || a.id - b.id);
    const pages = phone.matches && innerHeight >= innerWidth ? Math.max(1, Math.ceil(roster.length / GEN_PAGE_SIZE)) : 1;
    genPage = Math.min(genPage, pages - 1);
    const cards = pages > 1 ? roster.slice(genPage * GEN_PAGE_SIZE, (genPage + 1) * GEN_PAGE_SIZE) : roster;
    const pager = pages > 1 ? `<nav class="btns" aria-label="百官分页">
      <button type="button" class="btn sm" data-g-page="${genPage - 1}" ${disabledBecause(genPage === 0 ? '已在第一页' : '')}>上一页</button>
      <span class="note">${genPage + 1} / ${pages}</span>
      <button type="button" class="btn sm" data-g-page="${genPage + 1}" ${disabledBecause(genPage === pages - 1 ? '已在最后一页' : '')}>下一页</button>
    </nav>` : '';
    const filters = [['all', '全部 ' + mine.length], ...GEN_STATUSES.map(([id, title]) => [id, title + ' ' + mine.filter(g => g.status === id).length])];
    const sortHead = (key, label) => `<th aria-sort="${genSort === key ? (genDir < 0 ? 'descending' : 'ascending') : 'none'}">${sortControl(key, label)}</th>`;
    const desktopName = g => `${PORTRAIT.img(g, 30, 'alt=""')} <button type="button" class="record-link">${generalName(g)}</button>`;
    const card = g => {
      return `<article class="ledger-entry" data-general="${g.id}">
        <button type="button" class="ledger-link roster-entry record-link" aria-label="查看${esc(g.name)}">
          ${PORTRAIT.img(g, 44, 'alt=""')}<span class="roster-info"><span class="roster-name">${generalName(g)}<small>${GAME.cnNum(g.lv || 1)}级</small></span>
          <span class="ledger-meta">${statusText(g)}</span><span class="ledger-meta ledger-stats">${Object.entries(GAME.STAT_NAME).map(([k, title]) => `<span>${title} ${g[k]}</span>`).join('')}</span></span>
        </button></article>`;
    };
    const captiveCard = g => recordCard(
      `${PORTRAIT.img(g, 44, 'alt=""')}<div class="record-name"><button type="button" class="record-link"><b>${esc(g.name)}</b></button>${generalBadges(g)}
      <span class="note">${g.f === P() ? statusText(g) + ' · ' + captiveTenure(g) : esc(facName(g.f)) + ' · 被俘'}</span></div>`,
      `<div class="chips">${generalStatChips(g)}</div>`, generalButtons(g), `data-general="${g.id}"`);
    const list = phone.matches ? `${pager}<div class="record-list">${cards.map(card).join('')}</div>${pager}` :
      `<table class="t general-table"><tr><th>姓名</th>${sortHead('total', '综合')}${sortHead('age', '年')}${sortHead('lv', '级')}
        ${Object.entries(GAME.STAT_NAME).map(([k, n]) => sortHead(k, n)).join('')}<th>特技 / 宝物</th><th>立场</th>${sortHead('loyalty', '忠诚')}<th>职守</th>${sortHead('wins', '战绩')}<th></th></tr>
      ${roster.map(g => `<tr class="card-link" data-general="${g.id}"><td>${desktopName(g)}</td><td>${GEN_SORT[0][2](g)}</td>
        <td>${S().year - g.birth}</td><td>${g.lv || 1}</td>${Object.keys(GAME.STAT_NAME).map(k => `<td>${g[k]}</td>`).join('')}
        <td>${generalTags(g)}</td><td>${stanceTag(g)}</td><td class="${g.loyalty < 40 ? 'neg' : ''}">${Math.round(g.loyalty)}${g.loyal ? ' 忠' : ''}</td>
        <td>${statusText(g)}</td><td>${g.wins || 0} 胜</td><td class="record-actions-cell">${generalButtons(g)}</td></tr>`).join('')}</table>`;
    const captiveList = phone.matches ? `<div class="record-list">${caps.map(captiveCard).join('')}</div>` :
      `<table class="t"><tr><th>姓名</th><th>原属</th><th>四维</th><th>特技</th><th></th></tr>${caps.map(g =>
        `<tr class="card-link" data-general="${g.id}"><td>${desktopName(g)}</td><td>${esc(facName(g.f))}</td><td>${generalStatChips(g)}</td><td>${generalTags(g)}</td><td class="record-actions-cell">${generalButtons(g)}</td></tr>`).join('')}</table>`;
    const missingList = phone.matches ? `<div class="record-list">${missing.map(captiveCard).join('')}</div>` :
      `<table class="t"><tr><th>姓名</th><th>关押地点</th><th>时日</th><th>四维</th><th></th></tr>${missing.map(g =>
        `<tr class="card-link" data-general="${g.id}"><td>${desktopName(g)}</td><td>${statusText(g)}</td><td>${captiveTenure(g)}</td>
          <td>${generalStatChips(g)}</td><td class="record-actions-cell">${generalButtons(g)}</td></tr>`).join('')}</table>`;
    const top = `<div class="ledger-head roster-toolbar">${generalTabs('roster')}<div class="btns"><button type="button" class="btn sm" data-act="hire">张榜招贤</button><button class="btn sm" data-act="ranks">封爵</button>${batchButton('batch-loyalty', '赏赐忠诚偏低者')}</div></div>
      <p class="note governor-count">州郡 ${seats.length} 座 · 知州缺 ${vacancies} 员</p>
      ${filterTabs('genfilter', '职守筛选', filters, genFilter)}`;
    openModal(`<h1>文武百官</h1><div class="${phone.matches ? 'ledger roster-ledger' : ''}">${top}
      ${phone.matches ? `<div class="roster-sort"><label>排序 <select aria-label="将领排序" data-roster-order>
        ${GEN_SORT.map(([key, title]) => `<option value="${key}" ${genSort === key ? 'selected' : ''}>${title}</option>`).join('')}</select></label>
        <button type="button" class="btn sm" data-g-direction>${genDir < 0 ? '高在先' : '低在先'}</button></div>` : ''}
      <div class="scroll" data-general-roster style="max-height:68vh">${roster.length ? list : '<p class="note">此列暂无将领。</p>'}
      ${missing.length ? '<div class="sec">陷敌诸将</div>' + missingList : ''}
      ${caps.length ? '<div class="task-head"><h2 class="sec">囚中敌将</h2>' + batchButton('batch-captive', '批量处置') + '</div>' + captiveList : ''}</div></div>`, { width: '1040px' });
    $('modal').querySelector('[data-roster-order]')?.addEventListener('change', e => {
      genSort = e.target.value; genDir = -1; genPage = 0; showGenerals();
    });
    $('modal').onclick = e => {
      if (e.target.closest('[data-g-direction]')) { genDir = -genDir; genPage = 0; showGenerals(); return; }
      const sort = e.target.closest('[data-g-sort]');
      if (sort) {
        const key = sort.dataset.gSort;
        genDir = genSort === key ? -genDir : -1; genSort = key; genPage = 0;
        showGenerals();
        return;
      }
      const page = e.target.closest('[data-g-page]');
      if (page && !page.disabled) { genPage = +page.dataset.gPage; showGenerals(); return; }
      const button = e.target.closest('[data-g]');
      if (button) { handleGeneralAction(button.dataset.g, +button.dataset.id, returnToList(showGenerals)); return; }
      const row = e.target.closest('[data-general]');
      if (row) showGeneral(+row.dataset.general);
    };
  }
  function generalTabs(page) {
    return filterTabs('genspage', '百官与府库', [['roster', '百官'], ['vault', '府库']], page);
  }
  function showVault() {
    const officers = S().generals.filter(g => g.f === P() && GAME.itemOfficer(g));
    const groups = Object.entries(DATA.ITEM_SLOTS).map(([slot, title]) => {
      const items = S().vault.filter(id => DATA.ITEMS[id].slot === slot);
      if (!items.length) return '';
      return `<section><h2 class="sec">${title}</h2>${items.map(id => {
        const it = DATA.ITEMS[id], locked = GAME.itemMoveReason(id);
        const choices = officers.map(g => ({ g, gain: GAME.itemGain(g, id), reason: GAME.itemEquipReason(g, id) }))
          .sort((a, b) => b.gain - a.gain || a.g.id - b.g.id);
        const options = choices.map(({g, gain, reason}) => {
          const owner = GAME.isItemOldOwner(g, id) ? ' · 旧主' : '';
          return `<option value="${g.id}" ${reason ? 'disabled' : ''}>${esc(g.name)}${owner} · 四维 +${gain}${reason ? ' · ' + esc(reason) : ''}</option>`;
        }).join('');
        const available = choices.some(c => !c.reason);
        return `<article class="vault-item"><p class="general-term"><b>${esc(it.name)}</b> ${esc(it.desc)}</p>
          ${it.hist ? `<p class="note">${esc(it.hist)}</p>` : ''}<p class="note">旧主 ${esc(GAME.itemOldOwners(id).join('、') || '未详')}</p>
          <form class="vault-grant" data-vault-grant="${id}">
            <select aria-label="择将受赐${esc(it.name)}" ${locked || !available ? 'disabled' : ''}>
              <option value="">择将受赐</option>${options}</select>
            <button type="submit" class="btn sm" ${disabledBecause(locked ? '此物已有归属' : '须先择将')}>赐予</button>
          </form>${locked || !available ? `<p class="note">${esc(locked || '暂无合宜人选。')}</p>` : ''}</article>`;
      }).join('')}</section>`;
    }).join('');
    openModal(`<h1>文武百官</h1>${generalTabs('vault')}
      <div class="scroll" data-treasure-vault style="max-height:68vh">${groups || '<p class="note">府库暂无宝物。</p>'}</div>`, { width: '640px' });
    const panel = $('modal').querySelector('[data-treasure-vault]');
    for (const form of panel.querySelectorAll('[data-vault-grant]')) {
      const select = form.querySelector('select'), button = form.querySelector('button');
      select.onchange = () => { button.disabled = !select.value; };
      form.onsubmit = e => {
        e.preventDefault();
        if (!select.value) return;
        const reason = GAME.grantItem(GAME.gen(+select.value), form.dataset.vaultGrant);
        if (reason) { toast(reason, 'war'); return; }
        const top = modalScroller(panel).scrollTop;
        refreshSide(); showVault();
        modalScroller($('modal').querySelector('[data-treasure-vault]')).scrollTop = top;
      };
    }
  }
  function generalItems(g, readOnly) {
    const canRecover = !readOnly && g.f === P() && GAME.itemOfficer(g);
    return Object.entries(DATA.ITEM_SLOTS).map(([slot, title]) => {
      const items = (g.items || []).filter(id => DATA.ITEMS[id].slot === slot);
      const rows = items.map(id => {
        const it = DATA.ITEMS[id], locked = GAME.itemMoveReason(id);
        return `<div class="equipped-item"><span>${esc(it.name)} <small class="note">${esc(it.desc)}</small></span>
          ${canRecover ? `<button type="button" class="btn sm" data-recover-item="${id}" ${disabledBecause(locked ? '此物尚不可收回' : '')}>收归府库</button>` : ''}</div>
          ${canRecover && locked ? `<small class="note">${esc(locked)}</small>` : ''}`;
      }).join('');
      return `<div class="general-term" data-item-slot="${slot}"><b>${title}</b>${rows || ' · 无'}</div>`;
    }).join('');
  }
  function showGeneral(id, { back = showGenerals, readOnly = false } = {}) {
    const g = GAME.gen(id);
    if (!g) return;
    if (g.f === P()) COURT.ensure(g);
    const service = S().flags.annals?.service?.[g.id];
    const chips = `<span class="chip">${Math.max(0, S().year - g.birth)} 岁</span><span class="chip">${esc(facName(g.f))}</span><span class="chip">${esc(CULTURE_NAME[g.cul || GAME.fac(g.f)?.culture] || '未详')}</span>`;
    const statBar = (label, val, max, css = '', suffix = '') => `<div class="row"><b>${label}</b><div class="grow">${meter(val, max, css)}</div><span>${val}${suffix}</span></div>`;
    const names = (pairs, empty) => pairs.length ? pairs.map(([name, desc]) => `<p class="general-term"><b>${esc(name)}</b> ${esc(desc)}</p>`).join('') : `<p class="note">${empty}</p>`;
    const skills = GAME.skillList(g).map(k => [k, DATA.SKILLS[k] || '']);
    const buttons = generalButtons(g, true, readOnly);
    const rank = readOnly ? null : COURT.rankTerms(g);
    const next = GAME.nextLv(g);
    openModal(`<h1>将领详情</h1><div class="scroll general-detail" style="max-height:72vh">
      <div class="record-head general-profile">${PORTRAIT.img(g, 96, 'alt=""')}
        <div class="record-name"><h2>${generalName(g)}</h2><div class="chips">${chips}</div><div class="general-duty">${statusText(g)}
         ${g.status === 'captive' ? ' · ' + captiveTenure(g) : ''}
         ${generalLocation(g) ? `<button type="button" class="btn sm" data-g="find" data-id="${g.id}">${g.status === 'captive' ? '寻' : '前往'}</button>` : ''}</div></div></div>
      <div class="general-bars">${Object.entries(GAME.STAT_NAME).map(([k, label]) => statBar(label, g[k] || 0, 100)).join('')}
        ${statBar('等级 ' + (g.lv || 1), Math.round(g.exp || 0), next, 'gold', ' / ' + next)}</div>
      ${g.growth ? `<p class="note">${customGrowthText(g)}</p>` : ''}
      <div class="general-detail-grid">
        <section><div class="sec">特技</div>${names(skills, '暂无特技。')}</section>
        <section><div class="sec">宝物</div>${generalItems(g, readOnly)}</section>
      </div>
      <div class="sec">心志</div><div class="chips">
        <span class="chip">立场 ${COURT.STANCE_NAME[g.stance] || '未详'}</span>
        <span class="chip">忠诚 ${g.loyalty == null ? '未详' : Math.round(g.loyalty)}</span>
        <span class="chip">野心 ${g.amb ?? '未详'}</span><span class="chip">精忠 ${g.loyal == null && g.f !== P() ? '未详' : g.loyal ? '是' : '否'}</span>
      </div><p class="note">立场影响廷议投票，忠诚影响是否继续任职。野心越高越容易争权，忠心的将领较少叛离。</p>
      <div class="sec">战绩</div><div class="chips"><span class="chip">胜 ${g.wins || 0} 阵</span>
        ${g.rank || rank ? `<span class="chip">爵位 ${DATA.RANKS[g.rank || 0].name}</span>` : ''}
        ${service ? `<span class="chip">本纪 · 胜 ${service.wins || 0} / 败 ${service.losses || 0}</span>` : ''}</div>
      ${rank ? `<p class="note">升为${rank.name} · ${rank.requirements}。当前${rank.label} ${rank.merit}。</p>` : ''}
      <p class="note">${g.bio ? '<b>游戏设定</b><br>' + esc(g.bio) : '<b>游戏中的特点</b><br>' + esc(EVENTS.generalBio(g)) + '。'}</p>
      <div class="record-actions"><button class="btn" type="button" data-general-back>返回</button>${buttons}</div></div>`, { width: '640px' });
    $('modal').onclick = e => {
      if (e.target.closest('[data-general-back]')) { back(); return; }
      const recover = e.target.closest('[data-recover-item]');
      if (recover && !readOnly) {
        const reason = GAME.recoverItem(g, recover.dataset.recoverItem);
        if (reason) { toast(reason, 'war'); return; }
        const top = modalScroller($('modal').querySelector('.general-detail')).scrollTop;
        refreshSide(); showGeneral(id, { back, readOnly });
        modalScroller($('modal').querySelector('.general-detail')).scrollTop = top;
        return;
      }
      const button = e.target.closest('[data-g]');
      if (!button) return;
      const k = button.dataset.g;
      const redraw = k === 'release' || k === 'exec' ? back : () => showGeneral(id, { back, readOnly });
      handleGeneralAction(k, id, redraw);
    };
  }
  function pickArmyFor(g, back) {
    if (g.wound > 0) { toast('此将负伤，暂不可领军'); return; }
    const armies = S().armies.filter(a => a.f === P());
    const cap = GAME.capFor(g.id);
    const rows = armies.map(a => {
      const leader = GAME.gen(a.gen);
      return `<div class="row"><div class="grow"><b>${esc(GAME.armyName(a))}</b><br><span class="note">${a.units.length} 营 · ${leader ? '现任 ' + esc(leader.name) : '主将空缺'}</span></div>
        <button class="btn sm" type="button" data-assign-army="${a.id}">${leader ? '改任' : '任将'}</button></div>`;
    }).join('');
    openModal(`<h1>择军任将</h1><p class="note">${esc(g.name)}可统 ${cap} 营。</p><div class="scroll" style="max-height:60vh">${rows || '<p class="note">暂无军团。</p>'}</div>
      <div class="record-actions"><button type="button" class="btn" data-general-back>返回</button></div>`, { width: '560px' });
    $('modal').onclick = e => {
      if (e.target.closest('[data-general-back]')) { back(); return; }
      const button = e.target.closest('[data-assign-army]');
      if (!button) return;
      const a = GAME.army(+button.dataset.assignArmy);
      if (!a || a.f !== P() || !GAME.availableIdle(g)) { toast('军团或将领已不可任命'); return; }
      const appoint = () => {
        if (GAME.setArmyGeneral(a.id, g.id)) { refreshSide(); refreshTop(); RENDER.markDirty(); back(); }
        else toast('这名将领暂时不能指挥这支军队');
      };
      if (a.units.length <= cap) { appoint(); return; }
      confirmBox(`本军有 ${a.units.length} 营，改任后统兵上限为 ${cap} 营，超编时不可再并营。仍准改任？`, appoint);
    };
  }
  function pickCity(g, back) {
    const list = GAME.citiesOf(P()).map(c => ({ c, gain: GAME.governorGain(g.id, c.id) }))
      .sort((a, b) => (a.c.governor != null) - (b.c.governor != null) || b.gain.score - a.gain.score || a.c.id - b.c.id);
    const rows = items => items.map(({ c, gain }) => {
      const previous = GAME.gen(c.governor), marker = list[0]?.c === c ? ' ' + recommendBadge : '';
      const change = governorEffect(gain) + (previous ? ' · 将替换 ' + esc(previous.name) : '');
      return `<button type="button" class="ledger-link ledger-head" data-pc="${c.id}"><span><strong>${esc(c.name)}</strong>${marker}
        <span class="note">${change}</span></span><span class="ledger-state">任命</span></button>`;
    }).join('');
    const group = (label, items) => items.length ? `<h2 class="ledger-heading">${label}</h2>${rows(items)}` : '';
    openModal(`<h1>任命${esc(g.name)}为知州</h1><div class="ledger city-picker-ledger">
      ${group('知州空缺', list.filter(({ c }) => c.governor == null))}${group('已有知州', list.filter(({ c }) => c.governor != null))}
      ${list.length ? '' : '<p class="note">没有可以任职的城池。</p>'}</div>`,
      { width: '680px', onClose: back, footer: govPreference() });
    $('modal').onclick = e => {
      const button = e.target.closest('[data-pc]');
      if (button) afterGovAssignment(g.id, GAME.city(+button.dataset.pc), back);
    };
  }

  let dipFilter = 'all';
  function landNeighbors() {
    const near = new Set(), p = P();
    for (let tile = 0; tile < S().tileCity.length; tile++) {
      if (GAME.tileOwner(tile) !== p) continue;
      for (const next of GEO.NBR[tile]) {
        const neighbor = GAME.tileOwner(next);
        if (neighbor && neighbor !== p) near.add(neighbor);
      }
    }
    if (GAME.fac('liuqiu')?.alive && GAME.fac('song').alive && (p === 'song' || p === 'liuqiu')) {
      const coast = S().cities.find(c => c.name === '泉州');
      const island = GAME.citiesOf('liuqiu').some(c => c.port && coast?.seas.some(sea => c.seas.includes(sea)));
      if (island && coast.f === 'song') near.add(p === 'song' ? 'liuqiu' : 'song');
    }
    return near;
  }
  function powerText(f, myPower) {
    const rank = GAME.greatPowerRank(f);
    if (rank) return `<span class="${rank === '方兴' ? 'note' : 'neg'}">${rank}</span>`;
    const ratio = GAME.totalPower(f) / (myPower + 1);
    return ratio > 1.5 ? '<span class="neg">远胜我</span>' : ratio > 1 ? '略胜我' :
      ratio > 0.5 ? '略逊' : '<span class="pos">弱小</span>';
  }
  function tributeText(r) {
    const vassal = r.vassal?.lord === P() ? `<span class="pos">藩贡比例 ${Math.round(DATA.VASSAL.tribute * 100)}%</span>` : '';
    if (!r.trib) return vassal || '无';
    const pay = r.trib.from === P();
    return `<span class="${pay ? 'neg' : 'pos'}">${pay ? '余期应纳' : '余期应收'} · ${GAME.tributeText(r.trib.amt, r.trib.turns)}</span>` + (vassal ? ' · ' + vassal : '');
  }
  function opinionText(r) {
    const op = Math.round(r.op), width = Math.min(100, Math.abs(op)) / 2;
    const color = op >= 0 ? 'pos' : 'neg';
    return `<span class="opinion ${color}">${op ? sgn(op) : 0}<span class="opinion-bar" aria-hidden="true"><i style="width:${width}%;left:${op < 0 ? 50 - width : 50}%"></i></span></span>`;
  }
  function diplomacyButtons(f, myPower, inline = false) {
    const r = GAME.getRel(P(), f);
    const btn = (action, text, main, extra = '') => `<button type="button" class="btn sm ${main && !inline ? 'red' : ''}" data-d="${action}" data-f="${f}" ${extra}>${text}</button>`;
    const envoy = btn('envoy', `遣使 ${GAME.envoyCost(P())}`, !r.war);
    const member = GAME.leagueMember(f);
    const intrigue = member ? btn('intrigue', '离间') : '';
    const terms = GAME.vassalTerms(f, myPower);
    const invest = terms?.ok ? btn('vassal', '册封', false, 'title="册为藩属，罢兵输贡，从我征伐"') : '';
    const marry = GAME.marriageTerms(f)?.ok ? btn('marry', '联姻', false, 'title="宗室女下嫁，155 周内对方不犯边"') : '';
    if (r.war) return btn('peace', '议和', true, `title="和约 ${GAME.weeks(GAME.peaceTruce(P(), f))} 周"`) + envoy + btn('bribe', '收买敌将') + intrigue +
      (EVENTS.erShengRansomTerms(f) ? btn('qin-ransom', '以岁币赎还渊圣') : '') +
      (member ? btn('separate', '单独媾和', false, 'title="愿纳岁币，换取此国单独罢兵退盟，和约约 309 周"') : '') + invest;
    const breach = GAME.warBreach(P(), f);
    const warning = breach.names.length ? `title="宣战将违反${esc(breach.names.join('、'))}，降低邻国和对方盟友的好感"` : '';
    return envoy + btn('war', '宣战 · ' + GAME.casusBelli(P(), f).name, false, warning) +
      (GAME.allied(P(), f) ? '' : btn('ally', '结盟', false, 'title="远交结盟，可求援兵"')) + btn('pacts', '议约') + btn('trib', '索贡') + intrigue + invest + marry;
  }
  function pactLines(a, b) {
    return Object.entries(GAME.PACTS).flatMap(([kind, rule]) => {
      const accord = GAME.pact(a, b, kind);
      if (!accord) return [];
      const foe = accord.foe ? ` · 共防${facName(accord.foe)}` : '';
      return [`${rule.name}${foe} · 余 ${GAME.pactWeeks(accord)} 周`];
    });
  }
  function showPacts(f, redraw, finish) {
    const rivals = GAME.commonRivals(P(), f);
    const choices = [['market'], ['truce'], ...(rivals.length ? rivals.map(id => ['defense', id]) : [['defense']]), ['iron']];
    const rows = choices.map(([kind, foe]) => {
      const { ok, msg } = GAME.pactTerms(P(), f, kind, foe);
      return `<button class="choice" data-pact="${kind}" data-foe="${foe || ''}" ${ok ? '' : 'disabled'}>
        ${GAME.PACTS[kind].name}${foe ? ' · 共防' + esc(facName(foe)) : ''}<small>${esc(msg)}</small></button>`;
    }).join('');
    const active = pactLines(P(), f);
    openModal(`<h1>与${esc(facName(f))}议约</h1>${active.length ? `<p class="note">${active.map(esc).join('、')}</p>` : ''}
      <div class="choices">${rows}</div>`, { width: '520px', onClose: redraw });
    $('modal').onclick = e => {
      const b = e.target.closest('[data-pact]');
      if (b && !b.disabled) finish(GAME.signPact(P(), f, b.dataset.pact, b.dataset.foe || undefined));
    };
  }
  function showIntrigue(f, redraw, finish) {
    const others = S().flags.league?.members.filter(m => m !== f) || [];
    if (!GAME.leagueMember(f) || !others.length) { redraw(); return; }
    const choices = others.map(m => {
      const { cost, chance } = GAME.intrigueTerms(f, m);
      return `<button class="choice" data-intrigue="${m}">${esc(facName(m))}<small>费钱 ${cost} 贯，事成约 ${Math.round(chance * 100)}%</small></button>`;
    }).join('');
    openModal(`<h1>离间合纵</h1><div class="story">欲离间【${esc(facName(f))}】与何国？</div><div class="choices">${choices}</div>`, { width: '520px', onClose: redraw });
    $('modal').onclick = e => {
      const target = e.target.closest('[data-intrigue]');
      if (target) finish(GAME.intrigue(f, target.dataset.intrigue));
    };
  }
  function showBribe(f, redraw, finish) {
    const officers = S().generals.filter(g => g.f === f).map(g => ({ g, terms: GAME.bribeTerms(g.id) })).filter(row => row.terms.cost != null)
      .sort((a, b) => b.terms.chance - a.terms.chance);
    const choices = officers.map(({ g, terms }) => `<button class="choice" data-bribe="${g.id}" ${disabledBecause(terms.ok ? '' : fundsShortfall(GAME.fac(P()).gold, terms.cost) || terms.msg)}>${esc(g.name)}
      <small>忠诚 ${Math.round(g.loyalty)} · 费钱 ${terms.cost} 贯 · 事成约 ${Math.round(terms.chance * 100)}%${terms.ok ? '' : ' · ' + esc(terms.msg)}</small></button>`).join('');
    openModal(`<h1>收买敌将</h1><div class="scroll" style="max-height:60vh">${choices ? '<div class="choices">' + choices + '</div>' : '<p class="note">该国暂无忠诚不足五十的在任将领。</p>'}</div>`, { width: '540px', onClose: redraw });
    $('modal').onclick = e => {
      const pick = e.target.closest('[data-bribe]');
      if (!pick || pick.disabled) return;
      const id = +pick.dataset.bribe, terms = GAME.bribeTerms(id);
      if (terms.ok) confirmBox(`遣使密谒${GAME.gen(id).name}，费钱 ${terms.cost} 贯。`, () => {
        const result = GAME.bribeGeneral(id);
        refreshSide(); finish(result);
      }, () => showBribe(f, redraw, finish));
    };
  }
  function diplomacyAction(action, f, redraw) {
    const finish = result => { toast(result.msg); refreshTop(); redraw(); };
    if (action === 'qin-ransom') {
      const terms = EVENTS.erShengRansomTerms(f);
      if (!terms) { finish({ msg: '现在无法赎回这名将领。' }); return; }
      const text = [EVENTS.erShengRansomText(terms), EVENTS.peaceTerms(f)].filter(Boolean).join('\n\n');
      confirmBox(text, () => courtVote('peace', f, () => {
        const result = EVENTS.ransomErSheng(f);
        if (!result.ok) { finish(result); return; }
        closeModalQuiet();
        toast(result.msg);
        refreshTop();
        refreshSide();
        processPending();
      }, esc(EVENTS.erShengRansomText(terms)), redraw), redraw);
      return;
    }
    if (action === 'bribe') { showBribe(f, redraw, finish); return; }
    if (action === 'envoy') { finish(GAME.sendEnvoy(P(), f)); return; }
    if (action === 'pacts') { showPacts(f, redraw, finish); return; }
    if (action === 'ally') { finish(GAME.proposeAlliance(P(), f)); return; }
    if (action === 'trib') { finish(GAME.demandTribute(P(), f)); return; }
    if (action === 'marry') {
      const terms = GAME.marriageTerms(f);
      if (!terms?.ok) { toast(terms?.msg || '此邦不可议婚。'); return; }
      confirmBox(`议以宗室女下嫁【${facName(f)}】，费钱 ${terms.cost} 贯，好感 +25。该国155 周内不犯边。${terms.conflict ? '\n\n' + terms.conflict : ''}`,
        () => finish(GAME.marry(f, !!terms.conflict)), redraw);
      return;
    }
    if (action === 'vassal') {
      confirmBox(`册封【${facName(f)}】为藩。两国自此休兵结盟，其国每周按收入的 ${Math.round(DATA.VASSAL.tribute * 100)}% 入贡，并从我朝出征。`,
        () => { const result = GAME.investVassal(f); RENDER.buildPolitical(); finish(result); }, redraw);
      return;
    }
    if (action === 'intrigue') { showIntrigue(f, redraw, finish); return; }
    if (action === 'war') {
      const cause = GAME.casusBelli(P(), f);
      const opinion = cause.kind === 'none' ? '无名出师，依远近减他国好感 0.8 至 8。' : '出师有名，第三国不因举兵而减好感。';
      const violation = GAME.warBreach(P(), f);
      const breach = violation.names.length ? `宣战将违反${violation.names.join('、')}，按远近额外降低好感 ${violation.penalty / 10} 至 ${violation.penalty}。` : '';
      const ties = cause.kind === 'none' || breach ? '敌国盟友所减加倍。' : '';
      const rivals = cause.kind === 'reclaim' ? '敌国的宿敌好感 +5。' : ties ? '敌国的宿敌好感 +3。' : '';
      const terms = `出师名分：${cause.name}。\n${opinion}${breach}${ties}${rivals}敌国好感降至 −30 或更低，其盟国或应约参战。`;
      confirmBox(terms, () => courtVote('war', f, () => {
        GAME.declareWar(P(), f); RENDER.buildPolitical(); refreshTop(); redraw();
      }, cause.name, redraw), redraw);
      return;
    }
    if (action === 'peace' || action === 'separate') {
      const separate = action === 'separate';
      const terms = EVENTS.peaceTerms(f);
      const vote = () => courtVote('peace', f, () => {
        const result = GAME.proposePeace(P(), f, null, separate);
        if (!result.ok && result.counter) {
          const truce = GAME.peaceTruce(P(), f, { separate });
          confirmBox([result.msg + `　和约 ${GAME.weeks(truce)} 周，允否？`, terms].filter(Boolean).join('\n\n'),
            () => finish(GAME.proposePeace(P(), f, result.counter, separate)), redraw);
        } else finish(result);
      }, esc(terms), redraw);
      if (terms) confirmBox(`拟与【${facName(f)}】议和。\n\n${terms}`, vote, redraw);
      else vote();
    }
  }
  function threatSummary() {
    const { score, parts, level } = GAME.playerThreat(), league = S().flags.league;
    const pct = n => (Math.round(n * 1000) / 10) + '%';
    const labels = [['share', '疆土', '我方城池占所有有主城池的比例'], ['rank', '国力', '国力第一加四分，第二、第三加二分'],
      ['speed', '拓土', '按最近 103 周夺取城池的占比和难度计算'], ['broken', '背约', '按难度统计最近 258 周违反和约或盟约的次数']];
    const chips = labels.map(([key, label, description]) => `<span class="chip" title="${description}">${label} ${pct(parts[key])}</span>`).join('');
    return `<div class="sec" title="疆土、国力、拓土与背约四项合计。诸国视此议定合纵。">天下侧目 ${pct(score)} · ${['安定', '警惕', '合纵', '共讨'][level]}</div>
      <div class="chips">${chips}</div>
      ${league ? `<p class="note"><b>${league.stage === 'war' ? '共讨诸国' : '合纵诸国'}</b>　${esc(facName(league.leader))}（盟主${GAME.leagueMember(league.leader) ? '' : '，已和'}）${league.members.filter(f => f !== league.leader).map(f => '、' + esc(facName(f))).join('')}</p>` : ''}`;
  }
  function showDiplomacy() {
    const me = GAME.fac(P()), myPower = GAME.totalPower(P());
    const near = dipFilter === 'neighbors' ? landNeighbors() : null;
    const list = Object.keys(me.met).filter(f => f !== P() && f !== 'rebel' && GAME.fac(f)?.alive)
      .filter(f => dipFilter === 'all' || (dipFilter === 'war' ? GAME.atWar(P(), f) :
        dipFilter === 'allies' ? GAME.allied(P(), f) : near.has(f)));
    list.sort((a, b) => (GAME.atWar(P(), b) - GAME.atWar(P(), a)) || (GAME.totalPower(b) - GAME.totalPower(a)));
    const choices = [['war', '交战中'], ['allies', '盟友'], ['neighbors', '邻国'], ['all', '全部']];
    const rows = list.map(f => {
      const r = GAME.getRel(P(), f), cities = GAME.citiesOf(f).length;
      const great = GAME.greatPowerRank(f) ? '<span class="chip red" title="列强">强</span>' : '';
      const name = `<button type="button" class="record-link"><b>${esc(facName(f))}</b></button>` +
        (great && ' ' + great) +
        (GAME.leagueMember(f) ? ' <span class="chip red">合纵</span>' : '') +
        (r.marriage ? ' <span class="chip">姻亲</span>' : '');
      const relation = relText(f), power = powerText(f, myPower), opinion = opinionText(r), tribute = tributeText(r);
      const accords = pactLines(P(), f);
      if (phone.matches) return `<article class="ledger-entry" data-nation="${f}">
        <button type="button" class="ledger-link nation-entry" aria-label="${esc(facName(f))}">${facSeal(f)}<span class="nation-entry-info">
          <span class="ledger-head"><strong>${esc(facName(f))} ${great}</strong><span class="ledger-state ${r.war ? 'neg' : ''}">${relation}</span></span>
          <span class="ledger-meta">${GAME.leagueMember(f) ? '<span class="neg">合纵</span>' : ''}${r.marriage ? '<span>姻亲</span>' : ''}
            <span>好感 ${sgn(Math.round(r.op))}</span><span>${cities} 城</span><span>国力 ${power}</span>${accords.map(a => `<span>${esc(a)}</span>`).join('')}</span></span></button></article>`;
      return `<tr class="card-link" data-nation="${f}"><td>${facSeal(f)}</td><td>${name}</td><td>${cities}</td><td>${power}</td><td>${opinion}</td>
        <td>${relation}${accords.map(a => `<div class="note">${esc(a)}</div>`).join('')}</td><td>${tribute}</td><td><div class="record-actions">${diplomacyButtons(f, myPower, true)}</div></td></tr>`;
    }).join('');
    const listHTML = !rows ? '<p class="note">此列暂无邦国。</p>' : phone.matches ? `<div class="ledger nation-ledger">${rows}</div>` :
      `<table class="t dip-table"><tr><th></th><th>国</th><th>城</th><th>国力</th><th>好感</th><th>关系</th><th>岁币</th><th>操作</th></tr>${rows}</table>`;
    openModal(`<h1>鸿胪寺</h1><div class="scroll dip-page ${phone.matches ? 'ledger' : ''}" style="max-height:70vh">${threatSummary()}
      ${filterTabs('dipfilter', '外交筛选', choices, dipFilter)}${listHTML}
      <p class="note">这里只列出已结识的国家。陆地接壤或隔海相邻都算邻国。派使者和通商可以提高好感。无理由宣战或违反条约会降低邻国和对方盟友的好感。</p></div>`, { width: '980px' });
    $('modal').onclick = e => {
      const action = e.target.closest('[data-d]');
      if (action) { diplomacyAction(action.dataset.d, action.dataset.f, showDiplomacy); return; }
      const row = e.target.closest('[data-nation]');
      if (row) showNation(row.dataset.nation);
    };
  }
  function showNation(f) {
    const F = GAME.fac(f);
    if (!F || f === P()) return;
    const redraw = () => showNation(f);
    const original = DATA.FACTIONS.find(x => x.id === f)?.name;
    const nationName = original && original !== F.name ? `${F.name}（${original}）` : F.name;
    const history = DATA.FACTION_INFO[f + '@' + F.name] || DATA.FACTION_INFO[f];
    const cs = GAME.citiesOf(f), cap = GAME.city(F.capital);
    const population = cs.reduce((total, c) => total + c.pop, 0);
    const aggr = F.aggr >= 0.7 ? '好战' : F.aggr >= 0.5 ? '尚武' : F.aggr >= 0.3 ? '守成' : '恭顺';
    const r = GAME.getRel(P(), f);
    const front = [], allies = [], accords = [];
    for (const [key, rel] of Object.entries(S().rel)) {
      const [a, b] = key.split('|');
      const other = a === f ? b : b === f ? a : null;
      if (!other || other === 'rebel' || !GAME.fac(other)?.alive) continue;
      if (rel.war) front.push(facName(other));
      if (GAME.allied(f, other)) allies.push(facName(other) + (GAME.pact(f, other, 'iron') ? '（长期盟友）' : ''));
      if (other !== P() && GAME.fac(P()).met[other]) for (const line of pactLines(f, other)) accords.push(`${facName(other)} · ${line}`);
    }
    const value = GEN_SORT[0][2];
    const leaders = S().generals.filter(g => g.f === f && ['army', 'gov', 'court'].includes(g.status))
      .sort((a, b) => value(b) - value(a) || a.id - b.id).slice(0, 3);
    const leaderLinks = leaders.map(g => `<button type="button" class="record-link nation-leader" data-nation-gen="${g.id}">
      ${PORTRAIT.img(g, 36, 'alt=""')} ${generalName(g)}</button>`).join('');
    const row = (label, content) => `<div class="row"><b>${label}</b><span class="grow">${content}</span></div>`;
    const actions = f !== 'rebel' && F.alive ? diplomacyButtons(f) : '';
    openModal(`<h1>国家简介</h1><div class="scroll nation-detail" data-nation-detail="${f}" style="max-height:72vh">
      <div class="record-head general-profile">${facSeal(f, 'nation-seal')}<div class="record-name"><h2>${esc(nationName)}</h2>
        <div class="chips"><span class="chip">${esc(CULTURE_NAME[F.culture] || '未详')}</span><span class="chip">${aggr}</span></div></div></div>
      <div class="nation-grid">${row('都城', esc(cap?.name || '未定'))}${row('城数', cs.length)}
        ${row('户口', population + ' 万')}${row('国力', powerText(f, GAME.totalPower(P())))}</div>
      <div class="sec">与我关系</div><div class="chips"><span class="chip">${f === 'rebel' ? '交战' : relText(f)}</span>
        <span class="chip">好感 ${opinionText(r)}</span><span class="chip">岁币 ${tributeText(r)}</span>
        ${pactLines(P(), f).map(a => `<span class="chip">${esc(a)}</span>`).join('')}
        ${r.marriage ? '<span class="chip">姻亲</span>' : ''}</div>
      ${phone.matches && actions ? `<div class="ledger-actions nation-actions">${actions}</div>` : ''}
      ${row('交战中', esc(front.join('、') || '无'))}${row('盟友', esc(allies.join('、') || '无'))}
      ${accords.length ? row('他邦约款', accords.map(esc).join('<br>')) : ''}
      <div class="sec">名将</div><div class="nation-leaders">${leaderLinks || '<span class="note">没有这名将领的情报。</span>'}</div>
      <div class="sec">史略</div><p class="nation-history">${esc(history || '此为群起的义军，未有一朝可纪。')}</p>
      <div class="record-actions"><button type="button" class="btn sm" data-nation-back>返回</button><button type="button" class="btn sm" data-nation-map>舆图上查看</button>
        ${phone.matches ? '' : actions}</div><p class="note" role="status" id="nation-tip"></p>
      </div>`, { width: '660px' });
    $('modal').onclick = e => {
      if (e.target.closest('[data-nation-back]')) { showDiplomacy(); return; }
      if (e.target.closest('[data-nation-map]')) {
        if (!cap || !S().explored[cap.tile]) { $('nation-tip').textContent = '还未查明地点'; return; }
        closeModal(); select({ type: 'city', id: cap.id, tile: cap.tile }); RENDER.centerOn(cap.tile);
        return;
      }
      const leader = e.target.closest('[data-nation-gen]');
      if (leader) { showGeneral(+leader.dataset.nationGen, { back: redraw, readOnly: true }); return; }
      const action = e.target.closest('[data-d]');
      if (action) diplomacyAction(action.dataset.d, f, redraw);
    };
  }
  // ---------- 廷议 ----------
  function courtVote(motion, f, onPass, extra, onCancel, policy = false) {
    if (policy && COURT.planRemaining(motion, f)) { onCancel?.(); return; }
    const res = COURT.vote(motion, f, policy);
    const lean = S().court.lean;
    if (!policy && !res.reasons.length && res.pass && ((motion === 'war' && lean > 40) || (motion === 'peace' && lean < -40))) { COURT.applyVote(res, false); toast('群臣附议，所议已施行'); refreshTop(); onPass(); return; }
    const list = arr => arr.map(([g, w]) => `<button type="button" class="vm record-link" data-v-gen="${g.id}" title="${COURT.STANCE_NAME[g.stance]} · 忠诚 ${Math.round(g.loyalty)}">${PORTRAIT.img(g, 26, 'alt=""')}${esc(g.name)}${w > 1 ? '<sup>' + w + '</sup>' : ''}</button>`).join('') || '<span class="note">无</span>';
    const tot = res.sw + res.ow || 1;
    const subj = policy ? `${COURT.PLANS[motion].name} · ${facName(f)}` : motion === 'war' ? `向【${facName(f)}】宣战` : `与【${facName(f)}】议和`;
    let h = `<h1>廷议</h1><div class="story" style="text-align:center;padding-bottom:4px">议题：<b>${subj}</b>${extra ? '<br><span class="note">' + extra + '</span>' : ''}</div>
      <div class="vote-bar"><i style="width:${res.sw / tot * 100}%"></i></div>
      <div style="display:flex;justify-content:space-between;font-size:14px;margin:2px 0 10px"><span class="pos">赞成 ${res.sw}</span><span>时议偏向${res.empSide === 'war' ? '主战' : '主和'}（${res.ew} 票）</span><span class="neg">反对 ${res.ow}</span></div>
      ${res.reasons.length ? `<p class="note">${res.reasons.map(esc).join('。')}。</p>` : ''}
      <div class="sec">赞成</div><div class="vlist">${list(res.sup)}</div>
      <div class="sec">反对</div><div class="vlist">${list(res.opp)}</div>
      ${res.abs.length ? `<div class="sec">缄默</div><div class="vlist">${list(res.abs)}</div>` : ''}
      <p class="note">宰相等朝臣三票，知州与统兵将领各一票。诸臣兼察平日立场、粮秣、战势与约款。</p><div class="choices">`;
    if (res.pass) h += `<button class="choice" data-v="pass">依群臣所议施行<small>${policy && !COURT.canRewardPlan() ? '这期的廷议成效已记录' : '权威 +2'}</small></button>`;
    else h += `<button class="choice" data-v="force">乾纲独断，执意施行<small>权威 −12，反对者忠诚 −8</small></button>`;
    h += `<button class="choice" data-v="no">${res.pass ? '暂且作罢' : '从众作罢'}</button></div>`;
    const present = () => {
      openModal(h, { width: '720px', onClose: onCancel || (() => {}) });
      $('modal').onclick = e => {
        const info = e.target.closest('[data-v-gen]');
        if (info) { showGeneral(+info.dataset.vGen, { back: present, readOnly: true }); return; }
        const b = e.target.closest('[data-v]'); if (!b) return;
        const v = b.dataset.v;
        if (v !== 'no') modalOnClose = null;
        closeModal();
        if (v === 'no') return;
        if (!COURT.applyVote(res, v === 'force')) { onCancel?.(); return; }
        refreshTop();
        onPass();
      };
    };
    present();
  }
  function showCourtPlan(motion) {
    const border = motion === 'war' ? landNeighbors() : new Set();
    const targets = Object.keys(GAME.fac(P()).met).filter(f => GAME.fac(f)?.alive && f !== 'rebel' &&
      (GAME.atWar(P(), f) || (border.has(f) && !GAME.allied(P(), f))));
    const plan = COURT.PLANS[motion];
    const active = COURT.activePlan();
    const options = targets.map(f => {
      const remaining = COURT.planRemaining(motion, f);
      const reason = remaining ? `此议施行中，尚余 ${GAME.weeks(COURT.activePlan().until - S().T)} 周` : '';
      return `<button class="choice" data-plan-target="${f}" ${disabledBecause(reason)}>${esc(facName(f))}</button>`;
    }).join('');
    openModal(`<h1>${plan.name}</h1><p class="note">${plan.description}。施行 ${GAME.weeks(COURT.PLAN_SEASONS)} 周${active ? '，改用新政策会结束当前政策' : ''}。</p>
      <div class="choices">${options || '暂时没有可以议和的国家。'}</div>`,
      { width: '520px', onClose: showCourt });
    $('modal').onclick = e => {
      const b = e.target.closest('[data-plan-target]');
      if (b && !b.disabled) courtVote(motion, b.dataset.planTarget, showCourt, plan.description, () => showCourtPlan(motion), true);
    };
  }
  function showCourt(openOffice) {
    const C = S().court, emp = COURT.emperor(), regent = COURT.regency();
    const fake = { id: 900000 + emp.birth, name: emp.name, f: P(), birth: emp.birth, art: emp.art, tong: 40, wu: 30, zhi: 70, zheng: 75, cul: 'han' };
    const mem = COURT.members().map(x => x[0]);
    const cnt = k => mem.filter(g => g.stance === k).length;
    const officeEffects = {
      zaixiang: '钱', shumi: '募兵工耗', sansi: '粮、钱', hanlin: '文教', yushi: '忠诚',
      dianqian: '京城城防', gongbu: '营造工耗', shibo: '海贸', taiyi: '调养',
    };
    const occupied = COURT.OFFICES.filter(o => COURT.holder(o.id)).length;
    const offices = COURT.OFFICES.map(o => {
      const g = COURT.holder(o.id);
      const pct = Math.round(COURT.bonus(o.id) * 100);
      const score = o.stat === 'trade' ? '智政均值' : GAME.STAT_NAME[o.stat];
      const effect = `${officeEffects[o.id]} ${o.id === 'gongbu' || o.id === 'shumi' ? '−' : '+'}${pct}%`;
      const title = `<b>${o.name}</b>`;
      const holder = g ? `<button type="button" class="record-link" data-court-gen="${g.id}">${PORTRAIT.img(g, 32, 'alt=""')} ${esc(g.name)}</button>` : '<span class="note">虚位以待</span>';
      const actions = `<button type="button" class="btn sm" data-o="set" data-k="${o.id}">${g ? '改任' : '任命'}</button>${g ? `<button type="button" class="btn sm" data-o="off" data-k="${o.id}">罢免</button>` : ''}`;
      if (phone.matches) {
        const post = `<span class="office-post"><span class="office-name">${title}${g ? `<span class="note">${esc(g.name)}</span>` : ''}</span>
          <span class="note office-duty">${o.desc}</span></span>`;
        if (!g) return `<article class="ledger-entry office-vacant">${post}${actions}</article>`;
        return `<details class="ledger-entry ledger-fold" ${openOffice === o.id ? 'open' : ''}>
          <summary data-office="${o.id}">${post}<span class="court-effect">${effect}</span></summary>
          <div class="office-detail"><div class="office-holder">${holder}
            <span class="note">${score} ${fmtAmount(COURT.officeScore(o, g))} · ${COURT.STANCE_NAME[g.stance] || '中立'} · 忠诚 ${Math.round(g.loyalty)}</span></div>
            <div class="ledger-actions">${actions}</div></div></details>`;
      }
      return `<tr><td>${title}</td><td class="note office-duty">${o.desc}</td><td><div class="office-holder">${holder}${g ? `<span class="chip office-score">看${score} ${fmtAmount(COURT.officeScore(o, g))}</span>` : ''}</div></td>
        <td>${g ? stanceTag(g) : ''}</td><td>${g ? Math.round(g.loyalty) : ''}</td><td>${g ? effect : ''}</td>
        <td class="record-actions-cell">${actions}</td></tr>`;
    }).join('');
    const logs = S().log.filter(e => /罢|独断|相位|叛|挂冠|即皇帝位|登第/.test(e.text)).slice(-6).reverse()
      .map(e => `<div><span class="d">${e.d}</span><span>${esc(e.text)}</span></div>`).join('');
    const reign = COURT.reignNote(emp.title, emp.note);
    const stances = `<span class="neg">主战 ${cnt('war')}</span><span>中立 ${cnt('mid')}</span><span class="pos">主和 ${cnt('peace')}</span>`;
    const rulerLabel = P() === 'song' ? '皇帝' : '国王';
    const tip = '君主的权威影响民心和将领忠诚。朝臣讨论战事时也会考虑军情、军粮和条约。';
    const plan = COURT.activePlan();
    const portrait = PORTRAIT.img(fake, phone.matches ? 56 : 80, 'alt=""');
    const overview = phone.matches ? `<section class="reign-summary"><div class="ledger-head">${portrait}<div class="grow"><strong>${esc(emp.title)} ${esc(emp.name)}</strong>
      <div class="ledger-meta"><span>权威 ${Math.round(C.auth)}</span><span>朝议 ${sgn(Math.round(C.lean))}</span></div>
      <div class="ledger-meta court-stance-line">${stances}</div></div></div>
      <details class="ledger-fold"><summary class="text-action">时议</summary><div class="reign-details"><p class="note">${esc(reign)}</p><p class="note">宗室可下嫁 ${C.clan.brides} 人</p><p class="note">${tip}</p></div></details></section>` :
      `<div class="court-top"><div class="court-emperor">${portrait}<h2>在位${rulerLabel}</h2>
        <div class="note">${esc(emp.title)} ${esc(emp.name)} · ${S().year - emp.birth}岁<br>时议：${esc(reign)}</div></div>
        <div class="court-stats">
          <div class="row court-metric"><span>${rulerLabel}权威</span><div class="grow">${meter(C.auth, 100, 'gold')}</div><b>${Math.round(C.auth)}</b></div>
          <div class="row court-metric"><span>朝议倾向</span><div class="grow"><div class="lean big"><i style="left:${(C.lean + 100) / 2}%"></i></div><div class="court-lean-caption"><span class="pos">主和</span><span class="neg">主战</span></div></div><b>${Math.round(C.lean)}</b></div>
          <p class="note">${tip}</p><div class="chips court-stances">${stances}<span class="chip" title="约每 77 周增加一人，最多三人">宗室可下嫁 ${C.clan.brides} 人</span></div>
        </div></div>`;
    const h = `<h1>${P() === 'song' ? '朝堂' : esc(facName(P())) + '朝堂'}</h1><div class="scroll court-page ${phone.matches ? 'ledger' : ''}" style="max-height:74vh">${overview}
      ${regent ? `<div class="row">${PORTRAIT.img(regent, 56, 'alt=""')}<div><b>${esc(regent.title)} ${esc(regent.name)}</b><div class="note">${C.regency ? '垂帘听政' : '太后在朝'}</div></div></div>` : ''}
      <div class="sec">本朝方略</div>
      ${plan ? `<p class="note">${COURT.PLANS[plan.motion].name} · ${esc(facName(plan.target))} · 余 ${GAME.weeks(plan.until - S().T)} 周<br>${COURT.PLANS[plan.motion].description}。</p>` : ''}
      <div class="record-actions"><button class="btn sm" data-plan="war">整饬边备</button><button class="btn sm" data-plan="peace">遣使求和</button></div>
      <div class="sec office-section">百官 <span class="note">九职 · 在任 ${occupied} · 空缺 ${COURT.OFFICES.length - occupied}</span></div>
      ${phone.matches ? `<div class="office-list">${offices}</div>` :
        `<table class="t court-table"><tr><th>官职</th><th>职掌</th><th>现任</th><th>立场</th><th>忠诚</th><th>效果</th><th></th></tr>${offices}</table>`}
      <div class="sec">近日朝堂</div><div class="loglist court-log">${logs || '<div class="note">无事</div>'}</div></div>`;
    openModal(h, { width: '980px' });
    $('modal').onclick = e => {
      const planButton = e.target.closest('[data-plan]');
      if (planButton) { showCourtPlan(planButton.dataset.plan); return; }
      const info = e.target.closest('[data-court-gen]');
      if (info) { showGeneral(+info.dataset.courtGen, { back: () => showCourt(info.closest('details')?.querySelector('[data-office]')?.dataset.office) }); return; }
      const b = e.target.closest('[data-o]'); if (!b) return;
      const k = b.dataset.k, O = COURT.OFFICES.find(o => o.id === k);
      if (b.dataset.o === 'off') { const g = COURT.holder(k); COURT.vacate(k); if (g) g.loyalty -= 10; showCourt(); refreshTop(); return; }
      pickGeneral('任' + O.name + '（看' + (O.stat === 'trade' ? '智政均值' : GAME.STAT_NAME[O.stat]) + '）', g => true, g => COURT.officeScore(O, g), gid => {
        if (gid != null) { COURT.assign(k, gid); guide('office'); refreshSide(); refreshTop(); }
        setTimeout(() => showCourt(k), 20);
      });
    };
  }
  function showSettings() {
    const audio = AUDIO.getSettings();
    const opt = (k, v, label) => `<button type="button" class="btn sm ${SET[k] === v ? 'red' : ''}" aria-pressed="${SET[k] === v}" data-set="${k}" data-v="${v}">${label}</button>`;
    const row = (name, inner) => `<div class="row setting-row"><span>${name}</span><span class="grow setting-options">${inner}</span></div>`;
    const volume = (key, name) => {
      const value = Math.round(audio[key] * 100);
      return row(name, `<span class="sound-level"><input type="range" min="0" max="100" value="${value}" aria-label="${name}" data-volume="${key}"><output>${value}%</output></span>`);
    };
    const switches = [['showRes', '物产'], ['showSites', '奇遇点'], ['showNames', '国名']];
    const switchRows = switches.map(([key, label]) => phone.matches
      ? row(label, `<button type="button" class="settings-switch" role="switch" aria-label="${label}" aria-checked="${SET[key]}" data-set="${key}" data-v="${!SET[key]}"><span>${SET[key] ? '显示' : '隐藏'}</span></button>`)
      : opt(key, !SET[key], (SET[key] ? '隐藏' : '显示') + label));
    const group = (title, contents) => `<section class="settings-group"><h2 class="ledger-heading">${title}</h2>${contents}</section>`;
    const h = `<h1>设置</h1><div class="settings-body ${phone.matches ? 'ledger' : ''}">
      ${group('战斗与结算', row('周结算动画', [0, 1, 2].map(v => `<button type="button" class="btn sm ${animSpeed === v ? 'red' : ''}" aria-pressed="${animSpeed === v}" data-anim="${v}">${['关闭', '常速', '快速'][v]}</button>`).join('')) +
        row('临阵动画', fieldSpeeds.map(([speed, label]) => opt('fieldSpeed', speed, label)).join('')) +
        row('敌军来犯', opt('defend', 'all', '逐战过问') + opt('defend', 'city', '仅守城时过问') + opt('defend', 'off', '全部交由守将')) +
        row('悬殊之战', opt('decisiveBattle', 'off', '照常军议') + opt('decisiveBattle', 'auto', '胜算 90% 以上直接自动决战') + '<small class="note">仅用于主动进攻的野战，攻城照常军议。</small>') +
        row('敌军行动镜头', opt('follow', true, '跟随') + opt('follow', false, '不跟随')) +
        row('行动后自动选下一营', opt('fieldAutoNext', true, '开启') + opt('fieldAutoNext', false, '关闭')) +
        row('战场格线', opt('fieldGrid', true, '显示') + opt('fieldGrid', false, '隐藏')))}
      ${group('存档与委政', row('自动存档', opt('autosave', 'turn', '每周') + opt('autosave', 'season', '每 13 周') + opt('autosave', 'off', '关闭')) +
        row('晋升令', opt('promotion', 'all', '逐一过问') + opt('promotion', 'historic', '手动安排史实名将，其他人按特长晋升') + opt('promotion', 'auto', '全部按特长晋升')) +
        row('委政留底（钱和粮）', [0, 200, 500, 1000, 2000].map(n => `<button type="button" class="btn sm ${S().delegationReserve === n ? 'red' : ''}" aria-pressed="${S().delegationReserve === n}" data-reserve="${n}">${n} 贯／石</button>`).join('')))}
      ${group('画面与指引', row('界面字号', opt('ui', 0.9, '小') + opt('ui', 1, '中') + opt('ui', 1.15, '大') + opt('ui', 1.3, '特大')) +
        (phone.matches ? switchRows.join('') : row('地图显示', switchRows.join(''))) +
        row('新手引导', `<button class="btn sm" data-guide="1">${S()?.guide?.off ? '重新显示' : '隐藏'}</button>`))}
      ${group('声音', volume('master', '总音量') + volume('music', '音乐') + volume('effects', '音效') +
        row('静音', `<button type="button" class="btn sm" data-act="sound" data-sound-switch aria-label="静音" aria-pressed="${audio.muted}">${audio.muted ? '已静音' : '静音'}</button>`))}
      ${group('终局', `<button class="btn" data-act="retire" ${disabledBecause(S().settlement ? '本局已结算' : '')}>禅位并结算</button>`)}
      <p class="note">设置保存在本浏览器中。</p>
      <section class="settings-about" aria-labelledby="about-title">
        <h2 id="about-title" class="sec">关于</h2>
        <p><strong>还我河山</strong></p>
        <div class="row"><span>制作人</span><strong>${CREATOR}</strong></div>
        <div class="row"><span>微信</span><strong id="about-wechat">${WECHAT}</strong>
          <button type="button" class="btn sm" data-copy-wechat>复制</button></div>
        <p class="note">试玩中，欢迎加微信反馈问题与建议。</p>
      </section></div>`;
    openModal(h, { width: '620px' });
    const redraw = () => {
      const top = $('modal').querySelector('.modal-content').scrollTop;
      showSettings();
      $('modal').querySelector('.modal-content').scrollTop = top;
    };
    $('modal').onclick = async e => {
      if (e.target.closest('[data-copy-wechat]')) {
        const wechat = $('about-wechat');
        try {
          await navigator.clipboard.writeText(wechat.textContent);
          toast('已复制微信号');
        } catch (error) {
          if (!wechat.isConnected) return;
          const range = document.createRange();
          range.selectNodeContents(wechat);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          toast('已选中微信号，请手动复制');
        }
        return;
      }
      const a = e.target.closest('[data-anim]');
      const reserve = e.target.closest('[data-reserve]');
      if (reserve) { S().delegationReserve = +reserve.dataset.reserve; redraw(); return; }
      if (a) { animSpeed = +a.dataset.anim; localStorage.setItem('hwhs_anim', animSpeed); redraw(); return; }
      const g = e.target.closest('[data-guide]');
      if (g && S()) { S().guide = S().guide || {}; S().guide.off = !S().guide.off; refreshSide(); redraw(); return; }
      const b = e.target.closest('[data-set]'); if (!b) return;
      const k = b.dataset.set; let v = b.dataset.v;
      v = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v;
      SET[k] = v; applySettings();
      if (k === 'showNames' && S()) RENDER.buildPolitical();
      RENDER.markDirty(); redraw();
    };
  }
  // ---------- 新手引导 ----------
  const GUIDE = [['research', '在「科技」中选定研究方向'], ['build', '在城池「内政」页营建一座建筑'], ['recruit', '在城池「军务」页征募一营兵'], ['form', '点选守军，择将组建军团'],
    ['move', '选中军队，点目标格两次出发'], ['battle', '打赢一场战斗'], ['gov', '任命一位知州'], ['office', '在「朝堂」任命一位朝臣'], ['reward', '在「将领」中赏赐一位将领'], ['turns', '结束三周']];
  function guide(k, quiet = false) { const s = S(); if (!s) return; s.guide = s.guide || {}; if (k === 'turns') { s.guide.nT = (s.guide.nT || 0) + 1; if (s.guide.nT < 3) return; } if (!s.guide[k]) { s.guide[k] = 1; if (!quiet && !s.guide.off) toast('已成：' + GUIDE.find(x => x[0] === k)[1]); } }
  function guideHTML() {
    const g = S().guide || {};
    if (g.off) return '';
    const done = GUIDE.filter(x => g[x[0]]).length;
    if (done === GUIDE.length) return '';
    return `<div class="sec">新手引导 <span class="r cost">${done}/${GUIDE.length}　<a data-act="guideoff" style="cursor:pointer">收起</a></span></div>` +
      GUIDE.map(([k, t]) => `<div class="row" style="padding:2px 4px">${g[k] ? '<span class="pos">已</span>' : '<span class="note">未</span>'}<span class="${g[k] ? 'note' : ''}">${t}</span></div>`).join('');
  }
  const appointable = g => g?.f === P() && GAME.availableIdle(g);
  const serving = g => g.f === P() && GEN_STATUSES.some(([status]) => status === g.status);
  const ourCaptives = () => S().generals.filter(g => g.status === 'captive' && g.capBy === P());
  const govPreference = () => `<label class="inline-choice"><input type="checkbox" data-gov-delegate ${SET.govDelegate ? 'checked' : ''}>同时委政</label>`;
  const recommendBadge = '<span class="chip pos">荐</span>';

  function governorEffect(gain) {
    const metric = (label, value) => label + ' ' + (value >= 0 ? '+' : '−') + fmtAmount(Math.abs(value));
    return [metric('粮', gain.food), metric('工', gain.prod), metric('钱', gain.gold), metric('文', gain.sci), '· ' + metric('民心目标', gain.loyalty)].join(' ');
  }
  function assignGov(gid, c, delegate = SET.govDelegate) {
    if (c?.f !== P() || !appointable(GAME.gen(gid)) || !GAME.assignGovernor(gid, c.id)) return false;
    if (delegate) c.delegated = true;
    return true;
  }
  function afterGovAssignment(gid, c, back) {
    if (assignGov(gid, c)) {
      guide('gov', true);
      toast(`已任命${GAME.gen(gid).name}为${c.name}知州${c.delegated ? '，并开启委政' : ''}`);
    } else toast('这名将领暂时不能担任此城的知州');
    refreshSide(); refreshTop(); back?.();
  }
  function pickGovernor(c, back) {
    const gains = new Map(S().generals.filter(appointable).map(g => [g.id, GAME.governorGain(g.id, c.id)]));
    pickGeneral('任命知州 · ' + esc(c.name), g => gains.has(g.id), g => gains.get(g.id).score,
      gid => afterGovAssignment(gid, c, back), false, {
        effect: g => governorEffect(gains.get(g.id)), effectHeading: '此城变化', footer: govPreference(), back,
      });
  }
  function returnToList(render) {
    const modal = $('modal');
    const scroll = [...modal.querySelectorAll('.modal-content, .scroll, .table-scroll')].map(node => [node.scrollTop, node.scrollLeft]);
    const folds = new Set([...modal.querySelectorAll('details[data-army-row][open]')].map(node => node.dataset.armyRow));
    return () => {
      render();
      for (const node of modal.querySelectorAll('details[data-army-row]')) node.open = folds.has(node.dataset.armyRow);
      [...modal.querySelectorAll('.modal-content, .scroll, .table-scroll')].forEach((node, i) => {
        if (scroll[i]) [node.scrollTop, node.scrollLeft] = scroll[i];
      });
    };
  }
  function batchButton(action, label, arg = '', reason = '') {
    return `<button type="button" class="btn sm" data-act="${action}" data-arg="${arg}" ${disabledBecause(reason)}>${label}</button>`;
  }
  function showBatch(title, rows, { note = '', back, apply, total, update, footer = '' }) {
    const content = rows.map((row, i) => `<li class="batch-row" data-batch-row="${i}">
      <label class="batch-item"><input type="checkbox" data-batch-check="${i}" ${row.selected === false ? '' : 'checked'}>
        <span><strong>${esc(row.name)}</strong><br><span class="note" data-batch-detail>${esc(row.detail || '')}</span></span>
      </label>${row.control || ''}</li>`).join('');
    openModal(`<h1>${title}</h1>${note ? '<p class="note">' + note + '</p>' : ''}
      ${rows.length ? '<ul class="batch-list">' + content + '</ul>' : '<p class="note">当前没有可办理的项目。</p>'}`,
      { width: '680px', onClose: back, footer: `${footer}<p data-batch-total aria-live="polite"></p>
        <div class="btns"><button class="btn" type="button" data-batch-cancel>取消</button>
        <button class="btn red" type="button" data-batch-confirm>确认</button></div>` });
    const root = $('modal'), confirm = root.querySelector('[data-batch-confirm]');
    const checks = [...root.querySelectorAll('[data-batch-check]')];
    const chosen = () => rows.filter((row, i) => checks[i].checked);
    const renderTotal = () => {
      const selected = chosen();
      const cost = selected.reduce((sum, row) => sum + (row.cost || 0), 0);
      const F = GAME.fac(P()), grain = selected.reduce((sum, row) => sum + (row.food || 0), 0);
      const shortage = [cost ? fundsShortfall(F.gold, cost) : '', grain > 0 && F.food < grain ?
        '粮还差 ' + Math.ceil(grain - F.food) + ' 石' : ''].filter(Boolean).join('，');
      confirm.disabled = !selected.length || !!shortage;
      root.querySelector('[data-batch-total]').textContent =
        (total ? total(selected, cost) : `已选 ${selected.length} 项 · 合计 ${cost} 贯`) + (shortage ? ' · ' + shortage : '');
      update?.(root, selected);
    };
    root.querySelector('.batch-list')?.addEventListener('change', renderTotal);
    renderTotal();
    root.querySelector('[data-batch-cancel]').onclick = closeModal;
    confirm.onclick = () => {
      const selected = chosen();
      modalOnClose = () => {};
      try {
        batchingOrders = true;
        apply(selected);
      } finally { batchingOrders = false; }
      refreshTop(); refreshSide(); RENDER.markDirty();
      if (back) back(); else { modalOnClose = null; closeModal(); }
    };
  }
  function showGovBatch(back) {
    const candidates = S().generals.filter(g => appointable(g) &&
      (SET.govIncludeMartial || Math.max(g.tong, g.wu) - g.zheng < 10));
    const vacancies = GAME.citiesOf(P()).filter(c => c.governor == null);
    const pairs = vacancies.map(c => ({
      c, candidates: candidates.map(g => ({ g, gain: GAME.governorGain(g.id, c.id) }))
        .sort((a, b) => b.gain.score - a.gain.score || a.g.id - b.g.id),
    }));
    const available = pairs.flatMap(({ c, candidates }) => candidates.map(choice => ({ c, ...choice })))
      .filter(row => row.gain.score > 0)
      .sort((a, b) => b.gain.score - a.gain.score || a.c.id - b.c.id || a.g.id - b.g.id);
    const filled = new Set(), used = new Set(), rows = [];
    for (const { c, g, gain } of available) {
      if (filled.has(c.id) || used.has(g.id)) continue;
      filled.add(c.id); used.add(g.id);
      const options = pairs.find(pair => pair.c === c).candidates.map(({ g: candidate, gain: change }) =>
        `<option value="${candidate.id}" ${candidate === g ? 'selected' : ''}>${esc(candidate.name)} · ${governorEffect(change)}</option>`).join('');
      rows.push({ c, gid: g.id, name: c.name, detail: governorEffect(gain),
        control: `<label class="batch-select"><span>拟任人选</span><select data-gov-choice aria-label="${esc(c.name)}拟任人选">${options}</select></label>` });
    }
    showBatch('一键补缺', rows, {
      back, footer: govPreference(),
      note: '已为有正收益的空缺城池推荐人选。你可以取消某项，或改选其他空闲将领。',
      update(root) {
        const picks = [...root.querySelectorAll('[data-gov-choice]')];
        const checks = [...root.querySelectorAll('[data-batch-check]')];
        picks.forEach((select, i) => {
          rows[i].gid = Number(select.value);
          const row = select.closest('li');
          row.querySelector('[data-batch-detail]').textContent = governorEffect(GAME.governorGain(rows[i].gid, rows[i].c.id));
        });
        picks.forEach((select, i) => {
          // 已选行只能选未被其他已选项占用的人。
          const occupied = new Set(rows.flatMap((row, j) => i !== j && checks[j].checked ? [row.gid] : []));
          for (const option of select.options) option.disabled = occupied.has(Number(option.value)) && !option.selected;
          checks[i].disabled = !checks[i].checked && occupied.has(rows[i].gid);
        });
      },
      apply(selected) {
        const count = selected.filter(row => row.c.governor == null && assignGov(row.gid, row.c)).length;
        if (count) guide('gov', true);
        toast(`已任命 ${count} 名知州`);
      },
    });
  }
  function showRankList() {
    const rows = S().generals.filter(serving).map(g => ({ g, info: COURT.rankTerms(g) }))
      .sort((a, b) => Number(!!b.info && !b.info.reason) - Number(!!a.info && !a.info.reason) || b.g.rank - a.g.rank || a.g.id - b.g.id);
    openModal(`<h1>封爵</h1><div class="record-list">${rows.map(({ g, info }) => `<div class="row rank-row">${PORTRAIT.img(g, 32, 'alt=""')}
      <span class="grow"><b>${esc(g.name)}</b> · ${GAME.civil(g) ? '文臣' : '武将'} · ${DATA.RANKS[g.rank || 0].name}
      <br><span class="note">${info ? '晋爵依据：' + info.label + '。' + esc(info.requirements) + '。当前 ' + info.merit + '。' : '晋爵依据：' + (GAME.rankIdentity(g) === 'civil' ? '文臣功绩' : '主将胜场') + '。'}</span></span>
      <button class="btn sm" data-rank-grant="${g.id}" ${disabledBecause(info?.reason || (!info ? '已达到最高爵位' : ''))}>封爵</button></div>`).join('')}</div>`,
      { width: '640px', onClose: showGenerals });
    $('modal').onclick = e => {
      const button = e.target.closest('[data-rank-grant]');
      if (!button || button.disabled) return;
      const g = GAME.gen(+button.dataset.rankGrant), terms = COURT.rankTerms(g);
      if (!terms || terms.reason) return;
      confirmBox(`为${g.name}授予${terms.name}爵位，花钱 ${terms.cost} 贯，忠诚 +${terms.loyalty}。${terms.effect}。`, () => {
        toast(COURT.grantRank(g).msg); refreshTop(); refreshSide(); showRankList();
      }, showRankList, true);
    };
  }
  function showUnitStudy() {
    const F = GAME.fac(P()), tiers = DATA.UNIT_STUDY.tiers;
    const effect = tier => `攻击 +${Math.round(tier.atk * 100)}%，防御 +${Math.round(tier.def * 100)}%`;
    const rows = Object.keys(DATA.UNIT_STUDY.costs).map(id => {
      const info = GAME.unitStudyInfo(P(), id);
      const current = tiers[info.current - 1], next = tiers[info.next - 1];
      const ready = info.facilities?.filter(facility => facility.ready).map(facility => facility.name);
      const status = info.order ? info.lacks.length ?
        `暂停：缺少${info.lacks.join('、')}，重建后自动继续。还需 ${info.order.left} 周。` :
        `正在训练，还需 ${info.order.left} 周。` : '';
      return `<div class="row recruit-row">${UNITART.img(P(), id, 52, 'big')}
        <span class="grow"><b>${unitName(P(), id)}</b> · ${current.name}<br><span class="note">${effect(current)}</span>
          ${next ? `<br><span class="note">升为${next.name} · ${effect(next)}</span>` : ''}
          ${ready?.length && !info.order ? `<br><span class="note">已满足：${ready.join('、')}</span>` : ''}
          ${status ? `<br><span class="note${info.lacks.length ? ' neg' : ''}">${esc(status)}</span>` : ''}</span>
        ${info.gold != null ? `<span class="cost">${info.gold} 贯 · ${info.food} 石 · ${info.weeks} 周</span>` : ''}
        ${info.order ? `<button class="btn sm" data-study-cancel="${id}">取消训练</button>` :
          `<button class="btn sm" data-study-order="${id}" ${disabledBecause(info.done ? '已到最高阶段' : info.reason)}>训练</button>`}</div>`;
    }).join('');
    openModal(`<h1>兵种训练</h1><p class="note">训练完成后，现役和新招募的同类兵营都会升阶。各阶满编均为 500 人。府库有钱 ${fmtAmount(F.gold)} 贯、粮 ${fmtAmount(F.food)} 石。</p>${rows}`,
      { width: '680px' });
    $('modal').onclick = e => {
      const button = e.target.closest('[data-study-order], [data-study-cancel]');
      if (!button || button.disabled) return;
      const id = button.dataset.studyCancel || button.dataset.studyOrder, info = GAME.unitStudyInfo(P(), id);
      if (!info) return;
      if (button.dataset.studyCancel) {
        if (!info.order) return;
        confirmBox(`取消${unitName(P(), id)}训练，退还一半费用：钱 ${fmtAmount(info.refund.gold)} 贯、粮 ${fmtAmount(info.refund.food)} 石。`, () => {
          if (GAME.cancelUnitStudy(P(), id)) toast('训练已取消');
          refreshTop(); refreshSide(); showUnitStudy();
        }, showUnitStudy, true);
        return;
      }
      if (info.reason !== '') return;
      confirmBox(`训练${unitName(P(), id)}至${tiers[info.next - 1].name}，花钱 ${info.gold} 贯、粮 ${info.food} 石，需要 ${info.weeks} 周。`, () => {
        toast(GAME.startUnitStudy(P(), id) ? '训练已开始' : '目前无法开始训练');
        refreshTop(); refreshSide(); showUnitStudy();
      }, showUnitStudy, true);
    };
  }
  function projectWeeks(q, rate) {
    const remaining = Math.max(0, q.cost - q.prog);
    return q.timed ? Math.max(1, Math.ceil(remaining)) : rate > 0 ? Math.max(1, Math.ceil(remaining / rate)) : Infinity;
  }
  function constructionDetail(c, id) {
    const info = GAME.buildingInfo(c, id), rate = GAME.cityYield(c).prod * GAME.E();
    const work = info.weeks ? 0 : info.cost;
    const eta = c.queue.reduce((sum, q) => sum + projectWeeks(q, rate), 0) +
      projectWeeks({ cost: info.weeks || work, prog: 0, timed: info.weeks }, rate);
    const price = info.weeks ? `钱 ${info.gold} 贯、粮 ${info.food} 石` : `工 ${work}`;
    return { work, gold: info.gold, food: info.food, detail: price + ' · ' + (Number.isFinite(eta) ? '预计 ' + eta + ' 周完工' : '当前产出不足以完工') };
  }
  function pickBuilding(back, c = null) {
    const own = c ? [c] : GAME.citiesOf(P());
    const choices = new Map();
    const workTowns = [];
    for (const town of own) {
      const projects = GAME.constructionState(town);
      for (const id of c ? GAME.buildOptions(town, true) : projects.buildings) {
        if (!choices.has(id)) choices.set(id, []);
        choices.get(id).push(town);
      }
      if (!projects.buildings.length && projects.works.length && !town.queue.length) workTowns.push(town);
    }
    const list = [...choices.entries()].sort((a, b) => c ? GAME.buildingCost(c, a[0]) - GAME.buildingCost(c, b[0]) :
      b[1].length - a[1].length || B[a[0]].prod - B[b[0]].prod);
    const cards = list.map(([id, towns], i) => {
      const info = GAME.buildingInfo(towns[0], id);
      const mixed = !c && towns.some(town => GAME.buildingInfo(town, id).level !== info.level);
      const label = DATA.FACILITIES[id] && !mixed ? ' ' + info.level + ' 级' : '';
      const desc = mixed ? '各城的升级效果见下一页' : info.desc;
      return `<button type="button" class="choice" data-building-choice="${id}" ${c ? disabledBecause(info.reason) : ''}>
        ${B[id].name}${label}${i === 0 ? ' ' + recommendBadge : ''}<small>${esc(desc)} · ${c ? constructionDetail(c, id).detail : towns.length + ' 城可建'}</small></button>`;
    }).join('');
    const works = workTowns.map(town => `<button type="button" class="choice" data-act="task-works" data-arg="${town.id}">
      ${esc(town.name)} · 查看大工程</button>`).join('');
    openModal(`<h1>${c ? esc(c.name) + ' · 排营造' : '批量营造'}</h1><div class="choices">${cards + works || (c && GAME.constructionState(c).complete ? '<p class="note">本城设施已全部建成</p>' : '<p class="note">目前没有可安排的设施。</p>')}</div>`,
      { width: '600px', onClose: back });
    $('modal').onclick = e => {
      const button = e.target.closest('[data-building-choice]');
      if (!button) return;
      const id = button.dataset.buildingChoice;
      if (c) {
        if (c.f === P() && GAME.queueBuilding(c.id, id)) {
          guide('build', true); toast(`已为${c.name}排入${B[id].name}`); refreshTop(); refreshSide(); back();
        } else toast('条件已变化，暂时无法排入营造队列');
        return;
      }
      const rows = choices.get(id).map(town => {
        const info = GAME.buildingInfo(town, id), quote = constructionDetail(town, id);
        return { name: town.name, c: town, ...quote, cost: info.gold,
          detail: `${DATA.FACILITIES[id] ? info.level + ' 级 · ' : ''}${info.desc} · ${quote.detail}` };
      });
      showBatch('批量营造 · ' + B[id].name, rows, {
        back, note: '按当前产出和队列估算完工时间。排入队列时扣除所需钱粮。',
        total: selected => `已选 ${selected.length} 城 · 合计 ${selected.reduce((sum, row) => sum + row.work, 0)} 工 · ${selected.reduce((sum, row) => sum + row.gold, 0)} 贯 · ${selected.reduce((sum, row) => sum + row.food, 0)} 石`,
        apply(selected) {
          const count = selected.filter(row => row.c.f === P() && GAME.queueBuilding(row.c.id, id)).length;
          if (count) guide('build', true);
          toast(`已为 ${count} 座城排入${B[id].name}`);
        },
      });
    };
  }
  function showReliefBatch(back) {
    const gold = GAME.fac(P()).gold;
    const rows = GAME.citiesOf(P()).filter(GAME.reliefReady).sort((a, b) => a.loyalty - b.loyalty).map(c => {
      const cost = GAME.reliefCost(c);
      return { c, name: c.name, cost, selected: c.loyalty < 45 && gold >= cost,
        detail: `民心 ${fmtAmount(c.loyalty)} → ${fmtAmount(Math.min(100, c.loyalty + 15))} · ${cost} 贯` };
    });
    showBatch('批量赈济', rows, {
      back, apply(selected) {
        const count = selected.filter(({ c }) => c.f === P() && GAME.relief(c.id, true)).length;
        toast(`已赈济 ${count} 座城`);
      },
    });
  }
  function showLoyaltyBatch(back) {
    const rows = S().generals.filter(g => serving(g) && g.loyalty < 100)
      .sort((a, b) => a.loyalty - b.loyalty).map(g => {
        const { cost, loyalty } = COURT.rewardTerms(g);
        return { g, cost, name: g.name, selected: g.loyalty < 50,
          detail: `忠诚 ${fmtAmount(g.loyalty)} → ${fmtAmount(loyalty)} · ${cost} 贯` };
      });
    showBatch('赏赐忠诚偏低者', rows, {
      back, apply(selected) {
        const count = selected.filter(({ g }) => serving(g) && COURT.reward(g.id)).length;
        if (count) { guide('reward', true); AUDIO.play('coin'); }
        toast(`已赏赐 ${count} 名将领`);
      },
    });
  }
  function showArmyRewardBatch(back) {
    const rows = S().armies.filter(a => a.f === P() && GAME.rewardReady(a)).map(a => {
      const cost = GAME.rewardCost(a);
      return { a, name: GAME.armyName(a), cost,
        detail: `士气 ${fmtAmount(a.morale)} → ${fmtAmount(Math.min(GAME.moraleCap(a.f), a.morale + 30))}${a.gen == null ? '' : ' · 主将经验 +15'} · ${cost} 贯` };
    });
    showBatch('犒赏可犒诸军', rows, {
      back, note: '逐支军团犒赏，每军 26 周一次。每年一次的全国犒赏单独计算。',
      apply(selected) {
        const count = selected.filter(({ a }) => a.f === P() && GAME.rewardArmy(a.id)).length;
        toast(`已犒赏 ${count} 支军团`);
      },
    });
  }
  function showCaptiveBatch(back) {
    const captives = ourCaptives();
    const rows = captives.map(g => {
      const chance = GAME.captiveRecruitChance(g.id), prospect = chance >= .5 ? '把握较大' : chance >= .25 ? '有一定把握' : '把握较低';
      return `<li class="batch-row"><span><strong>${esc(g.name)}</strong><br>
        <span class="note">${esc(facName(g.f))} · 招降${prospect}</span></span>
        <label class="batch-select"><span>处置</span><select data-captive-order="${g.id}" aria-label="${esc(g.name)}处置">
          <option value="">暂押</option><option value="recruit">招降</option><option value="release">释放</option><option value="exec">斩</option>
        </select></label></li>`;
    }).join('');
    openModal(`<h1>批量处置俘将</h1>${rows ? '<ul class="batch-list">' + rows + '</ul>' : '<p class="note">当前没有囚中敌将。</p>'}`, {
      width: '620px', onClose: back, footer: '<p data-batch-total aria-live="polite"></p><div class="btns"><button class="btn" type="button" data-batch-cancel>取消</button><button class="btn red" type="button" data-captive-confirm>确认处置</button></div>',
    });
    const root = $('modal'), orders = [...root.querySelectorAll('[data-captive-order]')], confirm = root.querySelector('[data-captive-confirm]');
    const update = () => {
      const count = orders.filter(select => select.value).length;
      confirm.disabled = !count;
      root.querySelector('[data-batch-total]').textContent = `将处置 ${count} 人 · 合计 0 贯`;
    };
    for (const order of orders) order.onchange = update;
    update();
    root.querySelector('[data-batch-cancel]').onclick = closeModal;
    confirm.onclick = () => {
      let joined = 0, refused = 0, released = 0, executed = 0;
      for (const order of orders) {
        const id = Number(order.dataset.captiveOrder);
        if (!order.value || GAME.captiveRecruitChance(id) == null) continue;
        if (order.value === 'recruit') {
          if (GAME.recruitCaptive(id, P())) joined++; else refused++;
        } else if (order.value === 'release') { GAME.releaseCaptive(id); released++; }
        else if (order.value === 'exec') { GAME.executeCaptive(id); executed++; }
      }
      toast(`招降成功 ${joined} 人、失败 ${refused} 人，释放 ${released} 人，斩 ${executed} 人`);
      refreshTop(); refreshSide(); back();
    };
  }
  function showDelegationBatch(enable, back) {
    const rows = GAME.citiesOf(P()).filter(c => c.governor != null && !!c.delegated !== enable).map(c => ({
      c, name: c.name, detail: esc(GAME.gen(c.governor).name) + (enable ? '将负责该城的营建、征兵和赈济' : '，收回委政后由你管理城务'),
    }));
    showBatch(enable ? '批量委政' : '批量收回委政', rows, {
      back, apply(selected) {
        let count = 0;
        for (const { c } of selected) if (c.f === P() && c.governor != null) { c.delegated = enable; count++; }
        toast(enable ? `已为 ${count} 座城开启委政` : `已收回 ${count} 座城的委政`);
      },
    });
  }
  function taskGroups() {
    const towns = GAME.citiesOf(P()), generals = S().generals.filter(serving);
    return [
      { type: 'city', title: '缺知州', items: towns.filter(c => c.governor == null), action: 'batch-governor', label: '一键补缺' },
      { type: 'city', title: '可安排营造', items: towns.filter(GAME.needsConstruction), action: 'batch-build', label: '批量营造' },
      { type: 'city', title: '民心低于 45', items: towns.filter(c => c.loyalty < 45), action: 'batch-relief', label: '批量赈济' },
      { type: 'loyalty', title: '忠诚低于 40', items: generals.filter(g => g.loyalty < 40), action: 'batch-loyalty', label: '批量赏赐' },
      { type: 'captive', title: '待处置俘将', items: ourCaptives(), action: 'batch-captive', label: '批量处置' },
      { type: 'army', title: '路线未走完', items: S().armies.filter(a => a.f === P() && a.path?.length), action: 'armies', label: '查看军团' },
    ];
  }
  const considerMartial = () => `<label class="inline-choice"><input type="checkbox" data-gov-martial ${SET.govIncludeMartial ? 'checked' : ''}>也考虑武将</label>`;
  function showTasks() {
    const groups = taskGroups().filter(group => group.items.length);
    const content = groups.map(({ type, title, items, action, label }) => {
      const rows = items.map(item => {
        const button = (act, arg, name, detail) => `<button type="button" class="ledger-link task-link" data-act="${act}" data-arg="${arg}"><strong>${esc(name)}</strong><span class="note">${detail}</span></button>`;
        if (type === 'city') {
          const works = action === 'batch-build' && !GAME.constructionState(item).buildings.length;
          return button(works ? 'task-works' : 'task-town', item.id, item.name,
            works ? '查看大工程' : title === '民心低于 45' ? '民心 ' + fmtAmount(item.loyalty) : '查看内政');
        }
        if (type === 'army') return button('goto', 'a:' + item.id, GAME.armyName(item), item.mp > 0 ? '可以继续行军' : '本周行军力已用完');
        return button('task-general', item.id, item.name, type === 'loyalty' ? '忠诚 ' + fmtAmount(item.loyalty) : esc(facName(item.f)));
      }).join('');
      return `<section><div class="task-head"><h2 class="sec">${title} · ${items.length}</h2>
        <div class="btns">${action === 'batch-governor' ? considerMartial() : ''}${batchButton(action, label)}</div></div><div class="task-links">${rows}</div></section>`;
    }).join('');
    openModal(`<h1>待办 ${groups.reduce((sum, group) => sum + group.items.length, 0)}</h1><div class="task-overview">
      ${content || '<p class="note">当前没有待办。</p>'}</div>`, { width: '760px' });
  }
  function governorList(cities) {
    const rows = cities.map(c => {
      const g = GAME.gen(c.governor), y = GAME.cityYield(c);
      const name = g ? esc(g.name) : '知州空缺';
      const production = `粮 ${weekly(y.food)} · 工 ${weekly(y.prod)} · 钱 ${weekly(y.gold)} · 文 ${weekly(y.sci)}`;
      const actions = batchButton('city-governor', g ? '更换' : '任命', c.id) +
        batchButton('city-unassign', '卸任', c.id, g ? '' : '知州空缺') +
        batchButton('city-delegate', c.delegated ? '收回委政' : '委政', c.id, g ? '' : '请先任命知州');
      if (phone.matches) return recordCard(
        `<div class="record-name"><strong>${esc(c.name)}</strong><span class="note">${name} · ${c.delegated ? '已委政' : '未委政'}</span></div>`,
        `<p class="note">${production}</p>`, actions, `data-gov-city="${c.id}"`);
      return `<tr data-gov-city="${c.id}"><td>${cityTitle(c)}</td><td>${name}</td><td>${production}</td>
        <td>${c.delegated ? '已委政' : '未委政'}</td><td class="record-actions-cell">${actions}</td></tr>`;
    }).join('');
    const intro = '<div class="btns governor-tools">' + batchButton('batch-governor', '一键补缺') + considerMartial() + '</div>';
    return intro + (!rows ? '<p class="note">没有符合筛选条件的城池。</p>' : phone.matches ? '<div class="record-list">' + rows + '</div>' :
      `<table class="t"><tr><th>城池</th><th>现任知州</th><th>当前每周产出</th><th>委政</th><th>操作</th></tr>${rows}</table>`);
  }
  function showCities() {
    const own = GAME.citiesOf(P());
    const cities = own.filter(c => (cityFilter === 'all' || c.tier === +cityFilter) &&
      (cityPage !== 'overview' || !cityQueueIdle || GAME.needsConstruction(c)))
      .sort((a, b) => (citySort === 'tier' ? b.tier - a.tier : 0) || b.pop - a.pop);
    const tiers = filterTabs('city-filter', '按级别筛选', [['all', '全境'],
      ...DATA.CITY_TIERS.map((tier, i) => [String(i), tier.name])], cityFilter);
    const orders = filterTabs('city-sort', '排序', [['pop', '按户口排序'], ['tier', '按级别排序']], citySort);
    const pages = filterTabs('city-page', '州府页面', [['overview', '概览'], ['governor', '知州']], cityPage);
    const actions = `<div class="btns city-batch-tools">${batchButton('batch-build', '批量营造')}${batchButton('batch-relief', '赈济')}${phone.matches ? '' :
      `<button type="button" class="btn sm" data-act="city-idle-filter" aria-pressed="${cityQueueIdle}">可安排营造</button>`}</div>`;
    const delegation = batchButton('delegate-all', '诸州委政', 'on') + batchButton('delegate-all', '诸州收回委政', 'off');
    const open = list => openModal(`<h1>州府一览</h1><div class="city-overview">${pages}${tiers}${list}</div>`,
      { width: '960px', footer: delegation });
    if (cityPage === 'governor') { open(governorList(cities)); return; }
    const queueButton = c => batchButton('city-plan-build', '排营造', c.id, GAME.buildOptions(c, true).length ? '' : '没有可排入的建筑');
    const empty = '<p class="note">境内暂无此等城池。</p>';
    let list;
    if (phone.matches) {
      const issue = c => {
        if (GAME.enemyAdjacent(c.tile, P())) return { text: '敌军压境', rank: 0 };
        if (c.loyalty < 45) return { text: `民心 ${Math.round(c.loyalty)} · 恐生民变`, rank: 1 };
        if (GAME.needsConstruction(c) && c.governor == null && c.tier >= 2) {
          return { text: '可安排营造 · 知州空缺', rank: 2 };
        }
        return null;
      };
      const pending = new Map(cities.map(c => [c, issue(c)]).filter(([, reason]) => reason));
      const row = c => {
        const tier = GAME.cityTier(c).name;
        const status = c.delegated ? '委政' : c.governor == null ? '缺知州' : c.queue.length ? '营造中' : '闲';
        const details = pending.get(c);
        return `<div class="city-row-tools"><button type="button" class="city-ledger-row ${details ? 'city-pending' : ''}" data-act="goto" data-arg="c:${c.id}" data-city-row="${c.id}" data-city-tier="${tier}">
          <span class="city-imprint" aria-hidden="true">${esc(c.name[0])}</span><strong>${esc(c.name)}</strong>
          ${details ? `<span class="city-issue">${details.text}</span>` : `<span class="city-status"><span class="city-tier chip">${tier}</span><span class="chip">${status}</span></span>`}
          <span class="city-pop">${fmtAmount(c.pop)} 万</span><span class="city-next" aria-hidden="true"></span></button>${queueButton(c)}</div>`;
      };
      const needs = [...pending.keys()].sort((a, b) => pending.get(a).rank - pending.get(b).rank);
      const normal = cities.filter(c => !pending.has(c)).map(row).join('');
      list = `<div class="city-list-toolbar"><span class="note">${cities.length <= 99 ? GAME.cnNum(cities.length) : cities.length}城 · 委政 ${cities.filter(c => c.delegated).length}</span>
        <details class="city-order"><summary class="text-action">排序 · ${citySort === 'tier' ? '级别' : '户口'}</summary>${orders}</details></div>
        <section class="city-tasks"><div class="task-head"><h2>待办</h2>${batchButton('tasks', $('top-tasks').textContent)}</div>${needs.map(row).join('')}</section>
        ${normal ? `<section class="city-other"><h2>诸城</h2>${normal}</section>` : ''}${cities.length ? '' : empty}`;
    } else {
      const rows = cities.map(c => {
        const y = GAME.cityYield(c), q = c.queue[0], g = GAME.gen(c.governor);
        const loyalty = Math.round(c.loyalty);
        return `<tr class="click" data-act="goto" data-arg="c:${c.id}" style="cursor:pointer"><td><b>${cityTitle(c)}</b></td><td>${fmtAmount(c.pop)}</td>
          <td class="${loyalty < 30 ? 'neg' : ''}">${loyalty}</td><td>${sgn(y.food - y.foodNeed)}</td><td>${fmtAmount(y.prod)}</td><td>${fmtAmount(y.gold)}</td><td>${fmtAmount(y.sci)}</td><td>${c.garrison.length}</td>
          <td>${q ? cityQueueName(c, q) : '<span class="neg">空闲</span>'}</td><td>${g ? esc(g.name) : ''}</td><td>${c.delegated ? '已委' : '未委'}</td><td>${queueButton(c)}</td></tr>`;
      }).join('');
      list = `${orders}<table class="t city-list"><tr><th>城</th><th>户口（万）</th><th>民心</th><th>粮</th><th>工</th><th>钱</th><th>文</th><th>守军（营）</th><th>营造</th><th>知州</th><th>委政</th><th>操作</th></tr>
        ${rows || '<tr><td colspan="12">' + empty + '</td></tr>'}</table>`;
    }
    open(actions + list);
  }
  function showArmies(sort) {
    const rows = S().armies.filter(a => a.f === P()).map(a => ({ a, upkeep: GAME.armyUpkeep(a) }));
    if (sort === 'gold' || sort === 'food') rows.sort((a, b) => b.upkeep[sort] - a.upkeep[sort]);
    const sortButtons = [['gold', '按钱饷排序'], ['food', '按粮饷排序']].map(([key, label]) =>
      `<button class="btn sm ${sort === key ? 'red' : ''}" type="button" data-act="armies" data-arg="${key}" aria-pressed="${sort === key}">${label}</button>`).join('');
    const ready = rows.filter(({ a }) => a.path?.length && a.mp > 0).length;
    const march = ready ? `<button type="button" class="btn sm red" data-act="contall-panel">${ready} 军待续 · 全军继续</button>` : '';
    const mobile = phone.matches;
    const reward = a => batchButton('list-reward-army', '犒军 ' + GAME.rewardCost(a) + ' 贯', a.id,
      GAME.rewardReady(a) ? fundsShortfall(GAME.fac(P()).gold, GAME.rewardCost(a)) : '26 周内已经犒军');
    const items = rows.map(({ a, upkeep }) => {
      const c = GAME.cityAt(a.tile), own = GAME.tileOwner(a.tile);
      const goal = a.path?.at(-1);
      const route = goal == null ? '' : `${a.mp > 0 ? '待续' : '已定路线'} · ${esc(GAME.cityAt(goal)?.name || GEO.TERRAIN[GEO.terrain[goal]]?.name || '野外')}`;
      const name = esc(GAME.armyName(a)), leader = esc(GAME.gen(a.gen)?.name || '主将空缺');
      const troops = fmt(GAME.sumStr(a.units, a.f)), morale = Math.round(a.morale);
      const where = esc(c?.name || (own ? facName(own) + '境内' : '荒野'));
      const state = route || (a.sentry ? '驻守' : a.mp > 0 ? '<span class="pos">待命</span>' : '已动');
      if (mobile) return `<details class="ledger-entry ledger-fold" data-army-row="${a.id}"><summary>
        <span class="ledger-head"><strong>${name}</strong><span class="ledger-state">${where}</span></span>
        <span class="ledger-meta"><span>${state}</span><span>${troops} 人</span><span>士气 ${morale}</span></span></summary>
        <div class="ledger-detail"><p class="ledger-meta"><span>${leader}</span><span>${a.units.length} 营</span><span>每周军饷 ${upkeepText(upkeep)}</span></p>
        <button type="button" class="btn sm" data-act="goto" data-arg="a:${a.id}">查看军团</button>${reward(a)}</div></details>`;
      return `<tr data-act="goto" data-arg="a:${a.id}" style="cursor:pointer"><td><b>${name}</b></td><td>${a.gen != null ? leader : '—'}</td>
        <td>${a.units.length}</td><td>${troops}</td><td>${morale}</td><td>${where}</td><td>${state}</td><td class="army-upkeep">${upkeepText(upkeep)}</td><td>${reward(a)}</td></tr>`;
    }).join('');
    const list = mobile ? items || '<p class="note">暂无军团。</p>' : `<table class="t"><tr><th>军</th><th>主将</th><th>营</th><th>兵力</th><th>士气</th><th>位置</th><th>状态</th><th>每周军饷</th><th>操作</th></tr>${items}</table>`;
    openModal(`<h1>诸军</h1><div class="army-overview ${mobile ? 'ledger' : ''}" data-sort="${sort === 'gold' || sort === 'food' ? sort : ''}">
      <div class="btns ledger-tabs">${sortButtons}${march}${batchButton('batch-army-reward', '犒赏可犒诸军', sort || '')}</div><div class="scroll" style="max-height:65vh">${list}</div></div>`, { width: '760px' });
  }
  function logRow(e) { return `<div class="${e.type}" ${e.tile != null ? `data-act="gototile" data-arg="${e.tile}" style="cursor:pointer"` : ''}><span class="d">${e.d}</span>${esc(e.text)}${e.tile != null ? ' ◎' : ''}</div>`; }
  // 史册：「大事」为逐条记事；「本纪」由 EVENTS.annals() 提供（若有）
  function showChronicle(tab) {
    let annals = '';
    if (typeof EVENTS !== 'undefined' && EVENTS.annals) { try { annals = EVENTS.annals() || ''; } catch (e) { console.error(e); } }
    tab = annals ? (tab || 'annals') : 'log';
    const tabs = annals ? `<div class="tabs"><button class="${tab === 'annals' ? 'on' : ''}" data-act="chron" data-arg="annals">本纪</button><button class="${tab === 'log' ? 'on' : ''}" data-act="chron" data-arg="log">大事</button></div>` : '';
    const L = S().log.slice().reverse();
    const body = tab === 'annals' ? `<div class="scroll annals" style="max-height:70vh">${annals}</div>`
      : `<div class="scroll loglist" style="max-height:70vh">${L.map(logRow).join('')}</div><p class="note">可点带 ◎ 的消息查看对应地点。</p>`;
    openModal(`<h1>史册</h1>${tabs}${body}`, { width: '720px' });
  }

  // ---------- 存档 ----------
  function slotMeta(k) {
    try { const m = localStorage.getItem(SAVE_PREFIX + k + '_meta'); return m ? JSON.parse(m) : null; } catch (e) { return null; }
  }
  // 存档压缩：gzip + base64（浏览器不支持时退回明文）
  function b64(buf) { const u8 = new Uint8Array(buf); let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
  function unb64(str) { const bin = atob(str); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
  async function packSave(str) {
    if (typeof CompressionStream === 'undefined') return str;
    const buf = await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    return 'GZ1:' + b64(buf);
  }
  async function unpackSave(str) {
    if (!str || !str.startsWith('GZ1:')) return str;
    return await new Response(new Blob([unb64(str.slice(4))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  let saving = false;
  async function saveSlot(k, quiet) {
    if (saving) return false;
    saving = true;
    const key = SAVE_PREFIX + k, staged = key + '_pending';
    try {
      const meta = { date: GAME.dateStr(), year: S().year, turn: S().turn, cities: GAME.citiesOf(P()).length, at: new Date().toLocaleString('zh-CN') };
      const data = await packSave(GAME.serialize());
      meta.kb = Math.round(data.length / 1024);
      const metaKey = key + '_meta', previousMeta = localStorage.getItem(metaKey);
      localStorage.setItem(staged, data);
      localStorage.removeItem(staged);
      localStorage.setItem(metaKey, JSON.stringify(meta));
      try { localStorage.setItem(key, data); }
      catch (e) {
        if (previousMeta == null) localStorage.removeItem(metaKey);
        else localStorage.setItem(metaKey, previousMeta);
        throw e;
      }
      if (!quiet) toast('已存档');
      return true;
    } catch (e) {
      if (!quiet) noticeBox('存档未成', '请清理存档栏，或改用「导出存档文件」。', () => showSave(false));
      else toast('自动存档未成，请清理存档栏或导出存档', 'war');
      return false;
    } finally { saving = false; }
  }
  async function loadSlot(k) {
    const raw = localStorage.getItem(SAVE_PREFIX + k);
    if (!raw) { toast('此栏无存档'); return; }
    let d;
    try { d = await unpackSave(raw); } catch (e) { noticeBox('读取存档失败', '无法读取此存档，请选择其他存档。'); return; }
    withLoading('正在读取存档……', () => { closeModalQuiet(); GAME.deserialize(d); ensureBase(); enterGame(); select(null); centerCapital(); toast('读档完成：' + GAME.dateStr()); processPending(); });
  }
  function closeModalQuiet() { $('modal-bg').classList.add('hidden'); modalOnClose = null; modalLocked = false; }
  function returnToTitle() {
    closeModalQuiet();
    select(null);
    for (const id of ['top', 'side', 'endturn', 'minimap', 'tip', 'mobilebar', 'orderbar']) $(id).classList.add('hidden');
    titleScreen();
  }
  function exportSave() {
    const data = GAME.serialize();
    const blob = new Blob([data], { type: 'application/json' });
    downloadBlob(blob, `还我河山_${S().year}_${GAME.dateStr()}.json`);
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url; a.download = name;
    try {
      document.body.appendChild(a);
      a.click();
    } finally {
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  }
  function showSave(fromTitle) {
    const slots = ['auto', '1', '2', '3', '4', '5'];
    let h = `<h1>${fromTitle ? '读取存档' : '存档'}</h1><div class="scroll save-slots">`;
    for (const k of slots) {
      const m = slotMeta(k);
      h += `<div class="slot"><span class="seal sm" style="background:${k === 'auto' ? '#555' : 'var(--red)'}">${k === 'auto' ? '自' : k}</span><div style="flex:1">${m ? `<b>${m.date}</b>（${m.year}）　州府 ${m.cities}<br><span class="note">${m.at}${m.kb ? '　' + m.kb + ' KB' : ''}</span>` : '<span class="note">空</span>'}</div>
        ${!fromTitle && k !== 'auto' ? `<button class="btn sm" data-s="save" data-k="${k}">存入</button>` : ''}${m ? `<button class="btn sm" data-s="load" data-k="${k}">读取</button> <button class="btn sm" data-s="del" data-k="${k}">删</button>` : ''}</div>`;
    }
    h += `</div><div class="btns" style="justify-content:center;margin-top:12px">${fromTitle ? '' : '<button class="btn red" data-s="export">导出存档文件</button>'}<button class="btn" data-s="import">导入存档文件</button>${fromTitle ? '' : '<button class="btn" data-s="title">返回标题</button>'}</div>
      <p class="note" style="text-align:center">自动存档写入「自」栏，可在「设置」中选择每周、每 13 周或关闭。清除浏览器数据可能删除存档，请用「导出存档文件」长期保存。</p>`;
    openModal(h, { width: '640px' });
    $('modal').onclick = e => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      const k = b.dataset.k, s = b.dataset.s;
      if (s === 'save') { saveSlot(k).then(ok => { if (ok) showSave(fromTitle); }); }
      if (s === 'load') loadSlot(k);
      if (s === 'del') { localStorage.removeItem(SAVE_PREFIX + k); localStorage.removeItem(SAVE_PREFIX + k + '_meta'); showSave(fromTitle); }
      if (s === 'export') exportSave();
      if (s === 'import') $('importfile').click();
      if (s === 'title') returnToTitle();
    };
  }
  function difficultyDescription(d, index) {
    const opening = [
      '其他国家资源略多，进攻较慢。金和西夏的守军较少，开局有 26 周停战期。',
      '其他国家资源较多，攻势更强。金和西夏增加守军，开局有 13 周停战期。',
      '其他国家资源充足，攻势更强。金和西夏开局增加边境守军，各国更容易联合进攻。',
      '其他国家资源最多、战力最强。开局钱粮紧张，敌军进攻最积极，还可能渡海进攻。',
    ][index];
    const { coalition, occupation } = d;
    return opening + `联合进攻时最多有 ${coalition.waveMax} 国同时宣战。新占城池最多需要 ${GAME.weeks(occupation.seasons)} 周恢复。` +
      (index >= 2 ? REINFORCEMENT_DIFFICULTY_NOTE : '') +
      (index === 3 ? '其他势力缺粮时只承受一半惩罚。' : index === 2 ? '其他势力缺粮时承受四分之三的惩罚。' : '');
  }
  function terrainGuideHTML() {
    const { byTerrain, highGround, crossing, landing, water, expedition } = DATA.TERRAIN_COMBAT;
    const pct = m => (m < 1 ? '−' : '+') + (Math.round(Math.abs(m - 1) * 1000) / 10) + '%';
    const names = { cav: '骑兵', inf: '步兵', bow: '弓兵', defBow: '守方弓兵', fire: '火器', siege: '野战砲车' };
    const land = Object.entries(GEO.T).filter(([k]) => k !== 'SEA' && k !== 'LAKE');
    const perTile = land.map(([k, id]) => {
      const terrain = GEO.TERRAIN[id], row = byTerrain[k] || {};
      const rules = Object.entries(names).filter(([group]) => row[group] && row[group] !== 1)
        .map(([group, name]) => name + ' ' + pct(row[group]));
      if (k === 'MTN') rules.unshift('自动野战取山地和沙盘防守加成中较高的一项');
      else if (terrain.def) rules.unshift('守方全军 ' + pct(1 + terrain.def));
      return `<div><dt>${terrain.name}</dt><dd>${rules.join('，') || '各营照常交兵'}</dd></div>`;
    }).join('');
    const terrains = keys => keys.map(k => GEO.TERRAIN[GEO.T[k]].name).join('、');
    return `<h3>地形与交战</h3><p>双方在守军所在格交锋。地形会影响各营战力，还会给守军和擅长防守的将领带来加成。轻骑、骑射、甲骑和背嵬都按骑兵计算。砲车攻城时不受野战地形惩罚。</p>
      <dl class="terrain-guide">${perTile}</dl>
      <ul><li>山地自动野战中，超出守军人数的进攻兵力只能发挥部分战力。城池、关隘和临阵指挥按原有规则结算。</li>
      <li>开阔平地上，双方只用同一种兵时，自动战的基础攻防取平均值。</li>
      <li>居高临下。从${terrains(highGround.from)}攻${terrains(highGround.to)}，攻方全军 ${pct(highGround.mult)}。</li>
      <li>渡河进攻。从不临河的格子攻入临河格，攻方 ${pct(crossing.att)}，守方 ${pct(crossing.def)}。守方同时得到临河和当前地形的防守加成。双方都在临河格时，按守军所在格的地形计算。</li>
      <li>舟师在临河陆地发挥 ${Math.round(water.riverNavy * 100)}% 战力，在其余陆地发挥 ${Math.round(water.landNavy * 100)}%。非水军在水面作战，战力为平日的 ${Math.round(water.embarked * 100)}%。</li>
      <li>自海面或湖面登岸，攻方非水军 ${pct(landing.mult)}。主将善「水战」，登岸折减减半，为 ${pct(1 - (1 - landing.mult) * (1 - landing.skillRelief))}。</li>
      <li>「守险」利守丘陵、山地、森林、高原。「水战」利于水面与临河作战。点开地块详情或长按已探明的地图格，可察该处地势。</li></ul>
      ${expedition.enabled ? `<p>军队在境外时，每季按剩余兵力的一定比例减员，${Object.entries(expedition.rates).map(([k, rate]) => GEO.TERRAIN[GEO.T[k]].name + (k === 'TUNDRA' ? '冬季' : '') + ' ' + Math.round(rate * 100) + '%').join('、')}。在本国境内不会有这项损耗。游牧势力适应沙漠和冻原，南洋和天竺势力适应雨林，在这些地形不会减员。</p>` : ''}`;
  }
  function counterGuideHTML() {
    const triangle = DATA.TRIANGLE;
    const groupNames = { inf: '枪步', cav: '骑军', bow: '弓弩' };
    const arrows = ['M140 48L91 111', 'M110 137H214', 'M233 110L180 48'];
    const coordinates = [[160, 27], [60, 141], [261, 141]];
    const representative = { inf: 'inf', cav: 'cav', bow: 'bow' };
    const edges = triangle.map((a, i) => [representative[a], representative[triangle[(i + 1) % triangle.length]]]);
    const pairs = [...edges, ['hbow','inf'], ['pike','hcav'], ['inf','hcav']];
    const rows = pairs.map(([a, b]) => {
      const { label } = DATA.matchup(a, b);
      return `<tr><td>${U[a].name}</td><td>${label}</td><td>${U[b].name}</td></tr>`;
    }).join('');
    const names = triangle.map((type, i) => {
      const [x, y] = coordinates[i];
      return `<rect x="${x - 40}" y="${y - 22}" width="80" height="32" rx="4" fill="#efe6cf" stroke="#a29376"/><text x="${x}" y="${y}" text-anchor="middle">${groupNames[type]}</text>`;
    }).join('');
    return `<h3>兵种相克</h3><svg class="counter-chart" viewBox="0 0 320 160" role="img" aria-label="同等枪步克骑军，骑军克弓弩，弓弩克枪步">
      <defs><marker id="counter-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#a8302a"/></marker></defs>
      <g fill="none" stroke="#a8302a" stroke-width="2" marker-end="url(#counter-arrow)">${arrows.map(path => `<path d="${path}"/>`).join('')}</g>
      <g fill="currentColor" font-size="17">${names}</g>
      <g fill="#a8302a" text-anchor="middle" font-size="14">${edges.map(([a, b], i) => `<text x="${103 + 57 * i}" y="${i === 1 ? 126 : 77}">${DATA.matchup(a, b).label}</text>`).join('')}</g>
      </svg>
      <p>表中按双方各用一营满员部队在平原交战计算。克制对手的兵种占优势，相持的兵种都有机会获胜。同级弓骑和枪步相持，擅长抗骑的部队也能对付高一级的骑兵。</p>
      <table class="counter-guide-table"><thead><tr><th>我方</th><th>对位</th><th>对手</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  function showChangelog() {
    const records = CHANGELOG.map(({ version, date, entries }, i) => {
      const items = entries.map(([title, description]) => `<li><strong>${esc(title)}</strong> ${esc(description)}</li>`).join('');
      return `<details${i === 0 ? ' open' : ''}><summary><b>${esc(version)}</b><time datetime="${esc(date)}">${esc(date)}</time></summary><ul>${items}</ul></details>`;
    }).join('');
    openModal(`<h1>更新记录</h1><div class="changelog">${records}</div>`, { width: '660px' });
    changelogSeen = VERSION;
    try { localStorage.setItem(CHANGELOG_KEY, VERSION); } catch (e) {}
    refreshChangelogSeal();
  }
  function showHelp() {
    const prefecture = DATA.CITY_TIERS[1].upgrade, superior = DATA.CITY_TIERS[2].upgrade;
    openModal(`<h1>玩法说明</h1><div class="scroll help" style="max-height:72vh;max-width:760px">
      <h3>大势</h3><p>绍兴十年（1140）七月，岳飞在郾城获胜。你从宋高宗赵构开始执政，可以指挥岳飞、韩世忠等将领。经营江南，北伐中原，进而西出玉门、南下天竺、远征大食与拂菻。<b>占领所有有主城池</b>即为一统天下。每周结算城池产出、军费和在办事项。</p>
      <h3>难度</h3><p>难度越高，邻国越容易进攻，加入围攻的敌国越多，新占领的城池也越难治理。敌人容易进攻守备薄弱或刚易主的城池，任命知州和赈济可以稳定新占城池。</p>
      <ul class="difficulty-help">${DATA.DIFFICULTY.map((d, i) => `<li><b>${d.name}</b>　${difficultyDescription(d, i)}</li>`).join('')}</ul>
      <h3>周结算动画</h3><p>结束本周后，视野内的行军、交战会依次演示：兵锋推进、刀兵相交、伤亡跳字与胜负印章。${TOUCH.matches ? '轻点地图跳过' : '点按地图或按空格可跳过'}。可于「设置」的「周结算动画」切换常速、快速或关闭。</p>
      ${TOUCH.matches ? '<h3>手机操作</h3><ul><li>单指拖动地图，双指缩放，点一下可选中城池或军队。</li><li>选中我军后，底部出现<b>军令条</b>：轻点地图上的目的地，军令条显示路线和预计胜算，点<b>「出发」</b>（或再点一次该格）即行军；点「取消」重选。</li><li>「详情」可展开军团或城池的全部信息；点右下的「结束本周」。</li></ul>' : ''}
      <h3>${TOUCH.matches ? '键鼠操作' : '操作'}</h3><ul><li>左键选城池/军队；拖动平移地图；滚轮缩放；点小地图跳转。</li><li>选中军队后<b>右键</b>目标格即行军，目标格是交战中的敌军时才会进攻；或按 <kbd>M</kbd> 后左键。</li>
      <li>选中军队后<b>左键点目标格</b>先显示路线与抵达时间，<b>再点一次</b>即出发（右键可直接出发）。远途路线会保留，下周按 <kbd>C</kbd> 或点「继续行军」接着走，<kbd>Shift+C</kbd>／「全军继续」令所有有路线的军团一齐前进。</li>
      <li>只有本周的行军力足以连续穿过本国军队，并停在空格，才能穿行。行军力不足时，军团停在友军前面，下周可以继续。</li>
      <li><kbd>Enter</kbd> 结束本周，<kbd>Tab</kbd> 下一支待命军，<kbd>空格</kbd> 令其驻守，<kbd>Esc</kbd> 取消。</li></ul>
      <h3>内政</h3><ul><li>城池按户口耕作周边地块，产出粮、工、钱、文。余粮使户口增长；工用于营建与征兵；钱用于军饷、加急；文推动科技。</li>
      <li>民心低于 25 易生民变。寺观、常平仓、知州、奢侈物产（茶丝瓷香料）可安民；战争拖得越久，民众越容易厌战。</li>
      <li>任命政务高的将领为知州，可以提高该城的产出。每周产生的工优先用于「营造队列」第一项。可在队列里查看进度和预计完工时间。</li></ul>
      <h3>边地筑城与讨伐</h3><ul>
      <li>地图上的「基」可以建城。派军队到达后，在军团详情点「占领地基」，再投入钱、粮和丁口。约 26 周可以建成县城。敌军可以来抢地基，占住后工程暂停，夺回后按原进度继续。</li>
      <li>「寨」是山匪、流寇或边寨守军驻守的地方。攻下后获得钱粮，还可以选择招降部众或收缴宝物。获得的宝物可在府库查看。</li></ul>
      <h3>城池等级与定位</h3><ul>
      <li>城分县、州、府、京。舆图以方印示县、圆角方印示州、外加一道框示府、内外双框示京。户口上限依次为 ${DATA.CITY_TIERS.map(t => t.pop).join('、')} 万，建筑限 ${DATA.CITY_TIERS.slice(0, 3).map(t => t.buildings).join('、')} 处，京城不限。营造中的建筑会先占用一个位置。拆除可以腾出位置，已花费的工不会退还。</li>
      <li>县有 ${prefecture.pop} 万户口、${prefecture.buildings} 处建筑和知州时，可花 ${prefecture.prod} 工升级为州。州有 ${superior.pop} 万户口、${superior.buildings} 处建筑和政务达到 ${superior.governor} 的知州，且已建成城墙和草市、书院、市舶司、军营中的任意一项时，可花 ${superior.prod} 工升级为府。府没有知州时，产出降低 10%。</li>
      <li>都城自动成为京。迁都后原都城降为府。城池易主时降一级并清除原定位。户口超过上限时暂停增长。</li>
      <li>州以上可定为${Object.values(DATA.CITY_ROLES).map(r => r.name).join('、')}。首次设置定位免费，立即生效。更改要花 80 贯，26 周后生效，103 周后才能再次更改。</li></ul>
      <h3>军事</h3><ul><li>在城中「军务」页征兵，招到的兵会编入守军。选中守军并任命将领即可<b>组建军团</b>。主将<b>统</b>越高，可统营数越多（最多十营）。</li>
      <li>新兵、精兵和老兵的满编人数都是 500 人。${recoveryText()}城市未被围困时，守军每周恢复 ${weekly(DATA.UNIT_RECOVERY.garrison)} 点兵力，消耗丁口。</li>
      <li>军团入本国城池后，可逐营补员或全军补员。城守可在「军务」补员。按缺额急募，钱和丁口多花 30%，马和铁按缺员比例消耗。每营补员后要等 13 周才能再次急募。附近有敌军或本周已经交战时，不能急募。</li>
      <li>在同一军团或同一城守军点选两营以上同兵种残营，可免费合营。合营会保留剩余兵员，撤销空营并节省军饷。野外也可合营，本周已交战时不能合营。</li>
      <li>${REINFORCEMENT_DIFFICULTY_NOTE}</li>
      <li>遣散兵营可省军饷，在本国境内按现有兵力收还半数征募丁口。「解散入城」会把各营都编入守军。</li>
      <li>各营通过参战积累战功。满 3 点成为老练，攻防提高 10%；满 8 点成为精锐，攻防提高 20%。补入新兵会降低平均战功，合营时按各营剩余兵力计算。</li>
      <li>本国有军营的城中可对守军或驻军换装，完工保留兵员与积功。附近有敌军时不能换装。</li>
      <li>战力取决于兵力、相克、主将统武智、特技、地形与士气。砲车与床子弩可损城防。</li>
      <li>舟师足够（每三营陆军配一营舟师）的军团可渡海。军队离境过远、粮尽或国库亏空会减员。</li></ul>
      ${counterGuideHTML()}${terrainGuideHTML()}
      <h3>科举与将领</h3><ul><li>每三年春季殿试放榜，可从候选人中录用将领。朱熹、虞允文、陆游、范成大等人会在历史上的登第年份出现。</li>
      <li>武将大多会在历史上开始任职的年份前来投奔。战败的敌将可能被俘，可招降、释放或处斩。</li>
      <li>我方将领被俘后，可以在「文武百官 · 陷敌诸将」派使者赎回、交换战俘，也可以攻下关押城池救人。议和时双方归还对方将领，想招降要在议和前完成。</li></ul>
      <h3>战前军议与临阵指挥</h3><ul><li>我军进攻时先开<b>战前军议</b>：可见双方将领、兵种、地形与胜算；可选一项<b>计策</b>（火攻、夜袭、水淹、诱敌、激将、疑兵），计策成功率取决于双方主将的智谋、地形和季节。</li>
      <li>可以选「自动决战」，也可以在六角战场亲自指挥。自动决战按军议所列地形调整战力，临阵还要看各营所在格的地形。临阵中，每营每轮可移动后攻击一次。弓弩、火器和砲车可以远攻，砲车适合攻打城墙，夹击敌营可以增加伤害。</li>${TACTIC.fieldRulesHTML()}<li>进入战场后，可在「更多」中打开「战场说明」。</li>
      <li><b>敌军来犯</b>：敌军行动结束后，每次敌人进攻我方城池或军团，都会询问防守方式。可以先选守方计策（劫营、火攻、坚壁、疑兵），再选「亲自守城/迎战」或「交由守将」。亲自防守时，由敌军先行动。可在「设置」中改为仅守城时过问或全部交由守将。</li></ul>
      <h3>奇遇与将领成长</h3><ul><li>地图上的菱形标记为奇遇点：古战场（经验）、名山古刹（士气兵员）、隐士草庐（特技）、遗迹（宝物）、义军营寨（兵员）、牧马场、商队、屯粮所、藏书楼。带兵经过即可触发。</li>
      <li>将领可以通过作战、治理城池和奇遇获得经验。知州每周获得主政经验，完成营建、赈济和稳定民心还会获得额外经验。晋升时，主将侧重统武，知州侧重政智，参军侧重谋略，可选精修或习得新特技（至多三项）。</li>
      <li>宝物每人至多三件，同类只可佩一件，兵书与经籍可各佩一部。可在将领详情收归府库，再由「文武百官」的「府库」赐给他人，每件约每 13 周可转手一次。俘获敌将可缴其宝物。</li>
      <li>本局最先佩戴宝物的将领是旧主。收回旧主的宝物，忠诚降低 15，归还时增加 15。对其他将领，收回降低 6，赏赐增加 5。按说岳故事，岳飞也算沥泉枪的旧主。</li></ul>
      <h3>朝堂</h3><ul><li>「朝堂」中可任命宰相、枢密使、三司使、翰林学士、御史中丞、殿前都指挥使，另有工部尚书掌营建、提举市舶司掌海贸、太医局令督促养伤。</li>
      <li>朝臣分主战、主和和中立三派，投票也受粮食、战况和条约影响。可提议整顿边防或派使者求和，每项执行约 52 周。强行通过未获支持的提案会降低权威，也会降低反对者的忠诚。</li>
      <li>君主权威影响民心和忠诚。将领忠诚过低会辞官，甚至带兵叛逃。可以赏赐将领、任命要职，或在「朝堂」任命御史中丞。宋朝各位皇帝会依次继位，朝堂风向也会改变。</li></ul>
      <h3>海贸</h3><ul><li>沿海城池建好<b>市舶司</b>后可开辟航线，与同一海域、已结识且未交战的外国港口通商。航线越远、对方港口越大，收益越高。研究「远洋」后，航线没有距离限制。</li></ul>
      <h3>钱款用途</h3><ul><li><b>捐资助学</b>（科技面板）：每花 5 贯获得 1 点文教，每期约 13 周，额度约等于 6.5 周的文教产量。</li><li><b>赈济</b>（城池·内政）：民心 +15、民变风险 −15，每城一年一次。</li><li><b>移民实边</b>（城池·内政）：户口 +1 万，限十二万以下且户口未盈的非都城，每城两年一次。</li><li><b>犒军</b>（军团）：士气 +30、主将经验 +15，每军 26 周一次。</li><li>其他国家钱款充足时也会使用这些措施。</li></ul>
      <h3>外交</h3><p>可以在鸿胪寺派使者改善关系、宣战、议和、结盟、索贡，也可以谈判为期约 103 周的条约。互市增加双方收入，不侵约约定双方停战，共守约约定共同防御指定国家的进攻。${DATA.PACT_PRIORITY}</p>
      <p>国家会在附近争夺城市，再用新领地养兵和训练主力。对方正忙于别处战事时，有些国家会趁机撕毁普通条约。违约会损害本国信用。</p>
      <h3>剑门关</h3><p>地图上有一段从兴元经过利州通往成都的金牛道。通过关道消耗 1.5 点行军力，军队可以绕过附近山脊，辎重需要走关道或其他可通行的路。</p>
      <h3>合纵连横</h3><ul>
      <li>鸿胪寺的「天下侧目」根据城池占比、国力排名、近期扩张和违约记录计算。威胁度过高时，邻国可能派使者交涉、结盟，随后一同宣战。</li>
      <li>有宣战理由时，可以说明原因来缓和关系。反复送礼会提高费用，并缩短对方暂不参加盟约的时间。对方已加入围攻时，送礼只能延缓约 39 周。</li>
      <li>可以挑选盟约中的两国施离间计，让它们关系恶化并退出联盟。交战时可付岁币单独议和，换取 约 309 周的和约。也可与远方国家结盟，共同应对进攻。</li></ul>
      <h3>封爵与册封藩属</h3><ul>
      <li>在将领详情中，可以逐级封爵。文臣看功绩，武将看主将胜场，两种路线都需要满足等级、君主权威和费用条件。封爵也能提高忠诚。侯及以上的将领在远地统领重兵且忠诚较低时，朝廷可能讨论召回、安抚或暂不处理。</li>
      <li>两名伯及以上的将领带兵，且君主权威足够时，朝臣可能建议通过杯酒释兵权收回兵权。</li>
      <li>鸿胪寺可册封有好感或有意议和的弱国。藩属会进贡并协助作战。满约 258 周且好感达到 70 后，可能请求归附。</li></ul>
      <h3>宗室联姻</h3><ul>
      <li>两国停战且关系良好时，可在鸿胪寺安排宗室联姻。联姻国 155 周内不会进攻我方，258 周内较少加入针对我方的联盟。</li>
      <li>较强的邻国可能在获胜后派使者求亲。可以准备嫁妆同意、改付岁币或拒绝。保护期限随难度变化。战时同意联姻会让对方更愿意议和，战斗仍会继续。</li>
      <li>联姻满约 386 周后，如果对方国力较弱，可能由外孙继位并请求成为宋朝的藩属。</li></ul>
      <h3>存档</h3><p>在「设置」中可选择每周、每 13 周或关闭自动存档。你也可以手动保存到五个栏位。要长期保存，请使用「导出存档文件」。</p></div>`, { width: '820px' });
  }

  function showHonors() {
    const { entries, total, rating } = EVENTS.achievements();
    const cats = ['武功', '疆土', '文治', '人物', '外交', '奇遇', '挑战'];
    const groups = cats.map((cat, i) => {
      const group = entries.filter(x => x.cat === cat);
      const achieved = group.filter(x => x.date).length;
      const cards = group.map(x => {
        const hidden = !x.date && cat === '挑战';
        const name = hidden ? '？？' : x.name;
        const text = hidden ? '终局时依本局功业揭晓。' : x.desc;
        return recordCard(`<b>${name}</b><span class="chip ${x.date ? 'red' : ''}">+${x.pts}</span>`,
          `<div class="${x.date ? '' : 'note'}">${text}</div><span class="note">${esc(x.date || '待成')}</span>`, '');
      }).join('');
      return `<details class="honor-group" ${i === 0 ? 'open' : ''}><summary><b>${cat}</b> <span class="note">${achieved} / ${group.length}</span></summary>
        <div class="record-list honor-cards">${cards}</div></details>`;
    }).join('');
    openModal(`<h1>功业</h1><div class="honor-summary"><b>${total}</b> 功业分 <span class="chip red">${rating}</span></div>
      <div class="scroll honor-page" style="max-height:70vh">${groups}</div>`, { width: '760px' });
  }
  function hallEntries() {
    try {
      const raw = JSON.parse(localStorage.getItem(HALL_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter(x => x && Number.isFinite(x.total)).slice(0, 20) : [];
    } catch (e) { return []; }
  }
  function showHall() {
    const hall = hallEntries();
    const rows = hall.map(row => recordCard(
      `<b>${esc(EVENTS.scoreRating(row.total, row.result === '社稷倾覆' ? 'defeat' : null))}</b><span class="chip red">${row.total} 分</span><span class="note">${esc(row.date)}</span>`,
      `<span class="note">${esc(row.result)} · ${DIFFICULTY_NAMES[row.difficulty] || DIFFICULTY_NAMES[1]} · ${row.years} 年</span>`, '')).join('');
    openModal(`<h1>功业榜</h1><div class="scroll" style="max-height:72vh">${rows ? '<div class="record-list">' + rows + '</div>' :
      '<p class="note">功业榜还没有记录。</p>'}</div>`, { width: '640px' });
  }
  function drawSettlementScroll(score) {
    const sheet = document.createElement('canvas');
    sheet.id = 'settlement-scroll';
    sheet.width = 1080;
    sheet.setAttribute('role', 'img');
    sheet.setAttribute('aria-label', `还我河山战局结算长卷，${score.title}，${score.rating}，${score.total} 分`);
    const ctx = sheet.getContext('2d');
    const draws = [], lettering = [];
    const ink = '#342b20', muted = '#6f5d44', cinnabar = '#a23227', paper = '#f5ead2';
    const left = 66, right = sheet.width - left, middle = sheet.width / 2, width = right - left;
    let y = 0;
    const face = (size, bold = false) => `${bold ? 'bold ' : ''}${size}px ${RENDER.FONT}`;
    const text = (value, x, top, size, opts = {}) => {
      draws.push(() => {
        ctx.font = face(size, opts.bold);
        ctx.textAlign = opts.align || 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = opts.color || ink;
        ctx.fillText(value, x, top, opts.width ?? sheet.width);
        lettering.push(value);
      });
    };
    const line = (x1, x2, top, color = '#c5b28b') => draws.push(() => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x1, top);
      ctx.lineTo(x2, top);
      ctx.stroke();
    });
    const section = title => {
      y += 48;
      text(title, left, y, 48, { bold: true });
    };
    const paragraph = (value, x, available, size, leading) => {
      ctx.font = face(size);
      let part = '';
      for (const char of value) {
        if (part && ctx.measureText(part + char).width > available) {
          text(part, x, y, size);
          y += leading;
          part = '';
        }
        part += char;
      }
      if (part) {
        text(part, x, y, size);
        y += leading;
      }
    };

    text('还我河山', middle, 136, 118, { align: 'center', bold: true });
    const seal = { unify: '一统', retire: '禅位', defeat: '社稷倾覆' }[score.type];
    draws.push(() => {
      ctx.save();
      ctx.translate(861, 143);
      ctx.rotate(-.105);
      const size = seal.length === 4 ? 98 : 86;
      ctx.fillStyle = cinnabar;
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.strokeStyle = paper;
      ctx.lineWidth = 2;
      ctx.strokeRect(6 - size / 2, 6 - size / 2, size - 12, size - 12);
      ctx.font = face(35, true);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = paper;
      if (seal.length === 4) {
        ctx.fillText(seal.slice(0, 2), 0, -19);
        ctx.fillText(seal.slice(2), 0, 19);
      } else ctx.fillText(seal, 0, 0);
      ctx.restore();
      lettering.push(seal);
    });
    text(`${score.rating}　·　${score.total} 分`, middle, 241, 54, { align: 'center', color: cinnabar, bold: true });
    const difficultyName = DIFFICULTY_NAMES[score.difficulty] || DIFFICULTY_NAMES[1];
    text(`公元 ${score.start}—${score.end} 年　·　历 ${score.years} 年　·　${difficultyName}`,
      middle, 314, 33, { align: 'center', color: muted, width });
    y = 339;
    line(left, right, y, muted);

    const cities = GAME.citiesOf(P());
    const captured = Object.keys(S().flags.achievementProgress.capturedCapitals).map(id => GAME.city(+id)).filter(Boolean);
    const capital = cities.find(c => c.id === GAME.fac(P()).capital);
    const map = document.createElement('canvas');
    map.width = width;
    map.height = Math.round(width * RENDER.BH / RENDER.BW);
    RENDER.drawOverview(map.getContext('2d'), map.width, map.height, { captured, capital });
    section('占领舆图');
    const mapTop = y + 37;
    draws.push(() => ctx.drawImage(map, left, mapTop));
    y = mapTop + map.height + 34;
    let territory = 0;
    for (let tile = 0; tile < S().tileCity.length; tile++) if (GAME.tileOwner(tile) === P()) territory++;
    const people = cities.reduce((sum, c) => sum + c.pop, 0);
    const landShare = (territory / S().tileCity.length * 100).toFixed(1);
    text(`城池 ${cities.length} / ${S().cities.length}　·　户口 ${people} 万　·　疆域占全图 ${landShare}%`,
      left, y, 34, { color: muted, width });
    y += 38;
    line(left, right, y);

    section('积分');
    // 旧版结算档保存了分项数值，仍可从当时的局面读回同值分项的依据。
    const priorRows = score.rows.some(row => row.length < 3) ? EVENTS.finalScore(score.type, false).rows : [];
    for (const [i, [label, value, basis]] of score.rows.entries()) {
      const prior = priorRows[i];
      const matched = prior?.[0] === label && Math.abs(prior[1] - value) < .01 ? prior[2] : null;
      y += 58;
      text(label, left, y, 36);
      text(basis || matched || '依结算簿', left + 194, y, 33, { color: muted, width: 575 });
      text(String(value), right, y, 36, { align: 'right' });
      line(left, right, y + 29);
    }
    y += 66;
    text(`难度计功 ×${score.factor.toFixed(1)}`, left, y, 38);
    text(`总分 ${score.total}`, right, y, 46, { bold: true, color: cinnabar, align: 'right' });
    y += 34;

    section('本局功业');
    const honors = [...score.honors].sort((a, b) => b.pts - a.pts);
    const listed = honors.slice(0, 12);
    if (!honors.length) {
      y += 56;
      text('本局还没有达成任何功业。', left, y, 34, { color: muted });
    }
    for (const [i, honor] of listed.entries()) {
      if (i % 2 === 0) y += 55;
      const x = i % 2 === 0 ? left : middle + 12;
      text(honor.name, x, y, 36, { width: 310 });
      text(`+${honor.pts}`, x + width / 2 - 27, y, 33, { color: cinnabar, align: 'right' });
    }
    if (honors.length > listed.length) {
      y += 50;
      text(`共 ${honors.length} 项，余 ${honors.length - listed.length} 项未列`, left, y, 34, { color: muted });
    }
    y += 42;
    line(left, right, y);

    const chronicle = EVENTS.settlementChronicle();
    section('大事记');
    y += 60;
    if (!chronicle.events.length) paragraph('本卷未记大事。', left, width, 35, 50);
    for (const [date, fact] of chronicle.events) {
      text(date, left, y, 33, { color: cinnabar, width: 268 });
      paragraph(fact, left + 294, width - 294, 35, 49);
      y += 8;
    }
    y += 8;
    text('史官评语', left, y, 36, { bold: true, color: cinnabar });
    y += 55;
    paragraph(score.assessment, left, width, 35, 52);
    y += 12;
    line(left, right, y);
    section('将相列传');
    y += 84;
    for (const [i, { g, wins }] of chronicle.generals.entries()) {
      const x = left + i * width / 3, top = y - 32;
      const drawPortrait = () => {
        ctx.drawImage(PORTRAIT.get(g, drawPortrait), x, top, 78, 78);
        ctx.strokeStyle = '#c5b28b';
        ctx.strokeRect(x, top, 78, 78);
      };
      draws.push(drawPortrait);
      text(g.name, x + 92, y - 7, 36, { bold: true, width: width / 3 - 105 });
      text(`胜 ${wins} 场`, x + 92, y + 34, 33, { color: muted });
    }
    if (!chronicle.generals.length) text('本局还没有列传。', left, y, 34, { color: muted });
    y += 88;
    line(left, right, y);
    text(`制作人 ${CREATOR} · 微信 ${WECHAT}`, middle, y + 42, 31, { align: 'center', color: muted });
    text('更多游戏　小红书搜索「模拟游戏大全」', middle, y + 88, 31, { align: 'center', color: muted });
    sheet.height = y + 148;
    const wash = ctx.createLinearGradient(0, 0, sheet.width, 0);
    wash.addColorStop(0, '#e3cba1');
    wash.addColorStop(.09, paper);
    wash.addColorStop(.91, paper);
    wash.addColorStop(1, '#e3cba1');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    for (const [inset, weight, color] of [[19, 4, ink], [28, 1.5, muted]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
      ctx.strokeRect(inset, inset, sheet.width - inset * 2, sheet.height - inset * 2);
    }
    for (const draw of draws) draw();
    sheet._lettering = lettering;
    return sheet;
  }
  function previewSettlementPng(blob) {
    const dialog = document.createElement('dialog');
    dialog.className = 'settlement-preview';
    dialog.innerHTML = '<header><span>长按图片保存到相册</span><button type="button" class="btn">关闭</button></header><img alt="还我河山战局结算长卷">';
    const url = URL.createObjectURL(blob);
    function cleanup() { dialog.remove(); URL.revokeObjectURL(url); }
    try {
      dialog.querySelector('img').src = url;
      dialog.querySelector('button').onclick = () => dialog.close();
      dialog.addEventListener('close', cleanup, { once: true });
      document.body.append(dialog);
      dialog.showModal();
    } catch (error) {
      cleanup();
      throw error;
    }
  }
  async function saveSettlementScroll(canvas, score, button) {
    button.disabled = true;
    try {
      const blob = await new Promise((resolve, reject) => canvas.toBlob(
        png => png?.size ? resolve(png) : reject(new Error('空白长卷')), 'image/png'));
      if (!canvas.isConnected) return;
      const filename = `还我河山-结算-公元${score.end}-${score.rating}.png`;
      if (phone.matches || TOUCH.matches) {
        try {
          const data = { files: [new File([blob], filename, { type: 'image/png' })] };
          if (navigator.share && navigator.canShare?.(data)) {
            await navigator.share(data);
            return;
          }
        } catch (error) {
          if (error.name === 'AbortError') return;
          toast('分享未成，请长按图片保存。', 'scroll-error');
        }
        if (canvas.isConnected) previewSettlementPng(blob);
      } else downloadBlob(blob, filename);
    } catch (error) {
      toast('长卷未能保存，请再试。', 'scroll-error');
    } finally {
      button.disabled = false;
    }
  }
  function showSettlement(result) {
    const ending = GAME.finishGame(result);
    const score = ending.score = EVENTS.settlementScore(ending);
    let canvas;
    try { canvas = drawSettlementScroll(score); }
    catch (error) { toast('长卷未能绘成。', 'scroll-error'); }
    openModal(`<div class="scroll settlement-page">${canvas ? '' : `<h1>${esc(score.title)}</h1><p class="note">${esc(score.rating)} · ${score.total} 分</p>`}</div>
      <div class="record-actions">
        <button type="button" class="btn" data-settlement="title">再开天下</button>
        ${ending.type === 'unify' ? '<button type="button" class="btn" data-settlement="continue">继续经营</button>' : ''}
        <button type="button" class="btn" data-settlement="record" ${disabledBecause(ending.recorded ? '此卷已录' : '')}>${ending.recorded ? '已录入功业榜' : '录入功业榜'}</button>
        ${canvas ? '<button type="button" class="btn red" data-settlement="save">保存长卷</button>' : ''}
      </div><p class="note settlement-feedback" role="status"></p>`, { width: '820px', lock: true });
    if (canvas) $('modal').querySelector('.settlement-page').append(canvas);
    $('modal').onclick = e => {
      const b = e.target.closest('[data-settlement]');
      if (!b) return;
      if (b.dataset.settlement === 'save') { saveSettlementScroll(canvas, score, b); return; }
      if (b.dataset.settlement === 'title') { returnToTitle(); return; }
      if (b.dataset.settlement === 'continue') {
        ending.continued = true;
        closeModal();
        return;
      }
      if (ending.recorded) return;
      const entry = { date: new Date().toLocaleDateString('zh-CN'), rating: score.rating, total: score.total,
        difficulty: score.difficulty, scale: score.scale, result: score.title, years: score.years };
      const status = $('modal').querySelector('.settlement-feedback');
      try {
        localStorage.setItem(HALL_KEY, JSON.stringify([entry, ...hallEntries()].slice(0, 20)));
        ending.recorded = true;
        b.disabled = true; b.textContent = '已录入功业榜';
        status.textContent = '本局已录入功业榜。';
      } catch (e) {
        status.textContent = '本浏览器存储空间可能不足。可以删除不用的存档，或导出存档文件后再试。';
      }
    };
  }

  // ---------- 事件 ----------
  function processPending() {
    if (!S() || inTurn || RENDER.isAnimating() || $('tac-bg')?.classList.contains('hidden') === false ||
        !$('title').classList.contains('hidden') || !$('modal-bg').classList.contains('hidden')) return;
    if (battleQueue.length) { flushBattles(true); return; }
    if (S().defeat && !S().settlement) GAME.finishGame('defeat');
    const settlement = S().settlement;
    if (settlement && !settlement.continued) {
      const ev = settlement.type === 'unify' ? 'endingUnify' : 'endingDefeat';
      if (settlement.type === 'unify') {
        const arrival = S().pending.findIndex(p => (p.ev === 'erShengReturn' || p.ev === 'erShengCoffin') && EVENTS.presentable(p));
        if (arrival >= 0) { showEvent(S().pending.splice(arrival, 1)[0]); return; }
      }
      const index = S().pending.findIndex(p => p.ev === ev);
      if (index >= 0) showEvent(S().pending.splice(index, 1)[0], settlement.type);
      else showSettlement(settlement.type);
      return;
    }
    const p = S().pending.shift();
    if (!p) {
      while (marchEngagements.length) {
        const { aid, tile } = marchEngagements.shift(), a = GAME.army(aid);
        if (a?.f !== P() || a.mp <= 0 || !a.path?.length) continue;
        const step = GAME.routeStep(a, a.tile, a.path);
        if (step.kind !== 'attack' || step.to !== tile) continue;
        engage(aid, tile);
        return;
      }
      refreshTop(); refreshSide(); return;
    }
    if (p.ev === 'levelup') {
      const batch = EVENTS.takeLevelBatch(p, SET.promotion);
      if (batch.length) showLevelBatch(batch);
      else processPending();
      return;
    }
    if (!EVENTS.presentable(p)) return processPending();
    showEvent(p);
  }
  function showLevelBatch(batch) {
    AUDIO.play('rank');
    const groups = new Map();
    for (const [index, p] of batch.entries()) {
      const row = groups.get(p.gen) || [];
      row.push({ p, index, view: EVENTS.view(p) });
      groups.set(p.gen, row);
    }
    const rows = [...groups].map(([id, levels]) => {
      const g = GAME.gen(id);
      return `<div class="promotion-row" data-promotion-gen="${id}"><b>${esc(g.name)}</b><div class="promotion-orders">${levels.map(({ p, index, view }) =>
        `<label><span>第 ${p.lv} 级</span><select aria-label="${esc(g.name)}第 ${p.lv} 级精修" data-level="${index}">
          <option value="">依所长</option>${view.choices.map((c, i) => `<option value="${i}">${esc(c.t)}</option>`).join('')}</select></label>`).join('')}</div></div>`;
    }).join('');
    openModal(`<h1>诸臣叙功</h1><p class="note">可为诸臣择定精修，未择者各依所长。</p><div class="promotion-list">${rows}</div>`, {
      lock: true, width: '620px', sheet: true, footer: '<button class="btn red" id="settle-levels">依所长择定</button>',
    });
    $('settle-levels').onclick = () => {
      const choices = new Map();
      for (const select of $('modal').querySelectorAll('[data-level]')) {
        const p = batch[+select.dataset.level];
        if (select.value !== '') choices.set(p, p.opts[+select.value]);
      }
      EVENTS.settleLevels(batch, choices);
      closeModal(); refreshSide(); refreshTop();
    };
  }
  function eventStory(text) {
    if (!text.split('\n').some(line => line.startsWith('· '))) return esc(text);
    return text.split(/((?:^|\n)· [^\n]*(?:\n· [^\n]*)*)/).map((part, i) => {
      if (i % 2 === 0) return esc(part);
      return '<ul class="story-list">' + part.trimStart().split('\n').map(line => '<li>' + esc(line.slice(2)) + '</li>').join('') + '</ul>';
    }).join('');
  }

  function showEvent(p, ending) {
    const cue = p.ev === 'levelup' ? 'rank' : p.ev === 'court_newemp' || p.ev === 'endingDefeat' ? 'major' : 'event';
    AUDIO.play(cue);
    const v = EVENTS.view(p, TOUCH.matches);
    if (v.type === 'pick') {
      const chosen = new Set();
      const render = () => {
        let h = `<h1>${v.title}</h1><div class="story">${esc(v.text)}</div><div style="text-align:center">`;
        for (const id of v.options) {
          const g = GAME.gen(id);
          const track = p.ev === 'recommend' ? '荐士' : g.zheng >= g.wu ? '进士' : '武举';
          const home = g.kejuCity != null ? GAME.city(g.kejuCity) : null;
          const skills = GAME.skillList(g).map(skill => `<span class="chip" title="${esc(DATA.SKILLS[skill] || '')}">${esc(skill)}</span>`).join('');
          h += `<div class="cand ${chosen.has(id) ? 'on' : ''}" data-c="${id}">${PORTRAIT.img(g, 56, 'style="float:right;width:56px;height:56px"')}<b>${esc(g.name)}</b>${g.hist ? ' <span class="chip red">史</span>' : ''}<br><span class="note">${track}　${S().year - g.birth}岁${home ? '<br>' + esc(home.name) + '籍' : ''}</span><br>统 ${g.tong}　武 ${g.wu}<br>智 ${g.zhi}　政 ${g.zheng}${skills ? `<div class="chips candidate-skills">${skills}</div>` : ''}</div>`;
        }
        const decision = p.ev === 'recommend' ? (chosen.size ? `准录 ${chosen.size}/${v.max} 人入仕` : '不录用任何候选人') : `钦点 ${chosen.size}/${v.max} 人，放榜`;
        h += `</div><div class="choices" style="margin-top:10px"><button class="choice" id="kj">${decision}</button></div>`;
        openModal(h, { lock: true, width: '760px' });
        $('modal').onclick = e => {
          const c = e.target.closest('[data-c]');
          if (c) { const id = +c.dataset.c; if (chosen.has(id)) chosen.delete(id); else if (chosen.size < v.max) chosen.add(id); render(); return; }
          if (e.target.closest('#kj')) { $('modal').onclick = null; EVENTS.resolve(p, [...chosen]); closeModal(); refreshSide(); }
        };
      };
      render();
      return;
    }
    const pg = v.gen != null ? GAME.gen(v.gen) : null;
    const portraits = v.portraits?.map(key => {
      const person = COURT.ER_SHENG[key];
      return `<span>${PORTRAIT.img(person, 84, 'alt=""')}<small>${esc(person.title)}</small></span>`;
    }).join('');
    let h = `<h1>${esc(v.title)}</h1>${portraits ? `<div class="ending-portraits">${portraits}</div>` :
      pg ? `<div style="text-align:center">${PORTRAIT.img(pg, 84)}</div>` : ''}<div class="story">${eventStory(v.text)}</div><div class="choices">`;
    v.choices.forEach((c, i) => { h += `<button class="choice" data-ch="${i}" ${disabledBecause(c.disabled ? c.d || '暂时不能选择这一项' : '')}>${esc(c.t)}${c.d && !c.disabled ? `<small>${esc(c.d)}</small>` : ''}</button>`; });
    h += `</div>`;
    openModal(h, { lock: true, width: '700px' });
    $('modal').onclick = e => {
      const b = e.target.closest('[data-ch]'); if (!b || b.disabled) return;
      $('modal').onclick = null;
      const gold = GAME.fac(P()).gold;
      EVENTS.resolve(p, +b.dataset.ch);
      if (GAME.fac(P()).gold > gold) AUDIO.play('coin');
      if (ending) { showSettlement(ending); return; }
      closeModal();
      RENDER.buildPolitical(); RENDER.buildFog(); refreshSide(); refreshTop();
    };
  }
  function myResult(r) {
    if (r.att === P() || r.draw) return r.result;
    if (!r.win && !/城破/.test(r.result)) return r.city ? '守住城池' : '击退来犯';
    const map = { '敌军败退': '我军败退', '敌军溃散': '我军溃散', '守军全军覆没': '我军覆没', '攻城小胜': '城防受损', '城破': '城池陷落', '守军全灭，城墙仍未攻破': '守军全灭，城墙仍在', '获胜': '我军失利' };
    return map[r.result] || r.result;
  }
  function battleWounds(r) {
    return (r.wounded || []).map(id => GAME.gen(id)?.name).filter(Boolean).join('、');
  }
  function battleReinforcements(r) {
    return ['a', 'd'].flatMap((key, i) => (r.allies?.[key] || []).map(force =>
      (i ? '守方' : '攻方') + `援军 · ${force.name}${force.entered === false ? '（未入阵）' : ''}　兵 ${fmt(force.before)} → ${fmt(force.after)}`));
  }
  function battleLoss(r, key) {
    let before = r.before[key], after = r.after[key];
    for (const force of r.allies?.[key] || []) if (force.entered !== false) {
      before += force.before; after += force.after;
    }
    return { before, lost: Math.max(0, before - after) };
  }
  function battleCaptives(r) {
    const notes = (r.fieldCaptives || []).map(c => c.by === P() ? '生擒敌将' + c.name :
      (c.from === P() ? '我将' : '') + `${c.name}为【${facName(c.by)}】所俘`);
    if (r.capturedGenerals?.length) notes.push('被俘：' + r.capturedGenerals.join('、'));
    for (const id of r.fieldRescued || []) {
      const g = GAME.gen(id);
      if (g) notes.push((g.f === P() ? '我将' : '') + g.name + '脱险');
    }
    return notes;
  }
  function battleRow(r) {
    const mine = r.att === P();
    const win = mine ? r.win : !r.win;
    const loot = battleLoot(r), wounded = battleWounds(r);
    const deputyLine = id => GAME.gen(id) ? `<br><span class="note">副将 ${esc(GAME.gen(id).name)}</span>` : '';
    return `<tr><td>${facSeal(r.att)} ${esc(r.attName)}${deputyLine(r.attDeputy)}</td><td>${fmt(r.before.a)} → ${fmt(r.after.a)}</td><td>攻</td><td>${facSeal(r.def)} ${esc(r.defName)}${r.city ? '（' + esc(r.city) + '）' : ''}${deputyLine(r.defDeputy)}</td><td class="${r.draw ? '' : win ? 'pos' : 'neg'}"><b>${esc(myResult(r))}</b>${r.captured ? '<br>' + esc(r.captured) : ''}${r.deputyCaptured ? '<br>' + esc(r.deputyCaptured) + '被俘' : ''}${wounded ? '<br>负伤：' + esc(wounded) : ''}${loot ? '<br>' + esc(loot) : ''}${[...battleReinforcements(r), ...battleCaptives(r)].map(note => '<br>' + esc(note)).join('')}</td></tr>`;
  }
  function battleLoot(r) {
    const items = Object.values(r.loot || {}).flat();
    const rows = items.length ? [`缴得${GAME.itemNames(items)}，已入府库。`] : [];
    for (const out of r.fieldLoot || []) {
      const tally = [['gold', '钱'], ['food', '粮'], ['horse', '马'], ['iron', '铁']]
        .filter(([key]) => out[key]).map(([key, name]) => name + ' ' + out[key]);
      if (out.items?.length) tally.push(GAME.itemNames(out.items));
      if (tally.length) rows.push((out.side ? '守方' : '攻方') + '缴获 ' + tally.join('、') + '。');
    }
    return rows.join(' ');
  }
  function flushBattles(chain) {
    if (!battleQueue.length) { if (chain) processPending(); return; }
    const list = battleQueue; battleQueue = [];
    if (list.length === 1 && (list[0].att === P() || list[0].manual || list[0].plan)) {
      const r = list[0];
      const ga = GAME.gen(r.attGen), gd = GAME.gen(r.defGen);
      const win = r.att === P() ? r.win : !r.win, wounded = battleWounds(r);
      const card = (key, g, faction, name) => `<div class="side">${g ? PORTRAIT.img(g, 72) : facSeal(faction, '')}
        <h3>${esc(name)}</h3><div>${g ? `统 ${g.tong}　武 ${g.wu}　智 ${g.zhi}` : '无主将'}</div>
        ${GAME.gen(key === 'a' ? r.attDeputy : r.defDeputy) ? '<div class="note">副将 ' + esc(GAME.gen(key === 'a' ? r.attDeputy : r.defDeputy).name) + '</div>' : ''}
        <div>本部兵 ${fmt(r.before[key])} → <b>${fmt(r.after[key])}</b></div>
        ${r.city ? `<div class="report-wall">${key === 'd' ? '城防 ' + Math.round(r.before.wall) + ' → ' + Math.round(r.after.wall) : ''}</div>` : ''}</div>`;
      const loss = key => {
        const { before, lost } = battleLoss(r, key);
        return fmt(lost) + ' 人（' + (before ? Math.round(lost / before * 100) : 0) + '%）';
      };
      const units = (key, faction, name) => {
        const before = r.unitStrength.before[key], after = r.unitStrength.after[key];
        const types = [...new Set([...Object.keys(before), ...Object.keys(after)])];
        const rows = types.map(t => [unitName(faction, t), before[t] || 0, after[t] || 0]).sort((a, b) => b[1] - a[1]);
        if (rows.length > 4) {
          const rest = rows.splice(3);
          rows.push(['余部', rest.reduce((n, row) => n + row[1], 0), rest.reduce((n, row) => n + row[2], 0)]);
        }
        return `<div class="report-units"><b>${name}</b>${rows.length ? rows.map(([t, a, d]) => `<div><span>${esc(t)}</span><span>${fmt(a)} → ${fmt(d)}</span></div>`).join('') : '<div>无兵</div>'}</div>`;
      };
      openModal(`<h1>${r.att === P() ? '战报' : '守御战报'}</h1><div class="battle report-battle">
        ${card('a', ga, r.att, r.attName)}<div class="vs">战</div>${card('d', gd, r.def, r.defName)}</div>
        <p class="report-loss"><span>攻方折损 ${loss('a')}</span><span>守方折损 ${loss('d')}</span></p>
        ${r.unitStrength ? `<div class="report-forces">${units('a', r.att, '攻方本部各营')}${units('d', r.def, '守方本部各营')}</div>` : ''}
        ${[...battleReinforcements(r), ...battleCaptives(r)].map(note => `<p class="note">${esc(note)}</p>`).join('')}
        <div class="bres ${r.draw ? '' : win ? 'win' : 'lose'}">${r.draw ? '和' : win ? '捷' : '挫'}　${esc(myResult(r))}</div>${r.plan ? `<p class="note" style="text-align:center">${esc(r.plan)}</p>` : ''}${r.captured ? `<p style="text-align:center">${esc(r.captured)}</p>` : ''}${r.deputyCaptured ? `<p style="text-align:center">${esc(r.deputyCaptured)}被俘</p>` : ''}${wounded ? `<p class="note report-wounds">负伤：${esc(wounded)}</p>` : ''}
        ${r.killedGenerals?.length ? `<p class="note">阵亡 ${esc(r.killedGenerals.join('、'))}</p>` : ''}
        ${battleLoot(r) ? `<p class="note">${esc(battleLoot(r))}</p>` : ''}
        ${r.fieldOrders?.length ? `<details class="note"><summary>战况记录</summary>${r.fieldOrders.map(line => '<p>' + esc(line) + '</p>').join('')}</details>` : ''}
        <div class="choices"><button class="choice" data-act="mclose" style="text-align:center">知道了</button></div>`, { width: '640px', onClose: () => { RENDER.buildPolitical(); refreshSide(); setTimeout(processPending, 10); } });
      RENDER.flash(r.tile);
      return;
    }
    const rows = list.map(r => {
      const loss = side => fmt(battleLoss(r, side).lost);
      const result = esc(myResult(r)), win = r.att === P() ? r.win : !r.win;
      const deputy = id => GAME.gen(id) ? ' · 副将 ' + esc(GAME.gen(id).name) : '';
      const wounded = battleWounds(r);
      const notes = [...battleReinforcements(r), ...battleCaptives(r), r.captured, r.deputyCaptured && r.deputyCaptured + '被俘', wounded && '负伤：' + wounded, battleLoot(r)].filter(Boolean);
      return `<details class="ledger-entry ledger-fold"><summary>
        <span class="ledger-head"><strong class="${r.draw ? '' : win ? 'pos' : 'neg'}">${result}</strong><span class="ledger-state">${esc(r.city || '野战')}</span></span>
        <span class="report-match"><span>${esc(r.attName)}</span><span>攻</span><span>${esc(r.defName)}</span></span>
        <span class="ledger-meta"><span>攻折损 ${loss('a')} 人</span><span>守折损 ${loss('d')} 人</span></span></summary>
        <div class="ledger-detail"><p class="note">攻方兵力 ${fmt(r.before.a)} → ${fmt(r.after.a)}${deputy(r.attDeputy)}</p>
        <p class="note">守方兵力 ${fmt(r.before.d)} → ${fmt(r.after.d)}${deputy(r.defDeputy)}</p>
        ${notes.map(note => '<p class="note">' + esc(note) + '</p>').join('')}</div></details>`;
    }).join('');
    openModal(`<h1>本${TU()}战报</h1><div class="scroll report-index" style="max-height:65vh">
      <div class="ledger ledger-mobile">${rows}</div>
      <div class="ledger-desktop"><table class="t"><tr><th>攻方</th><th>兵力</th><th></th><th>守方</th><th>兵力</th><th>结果</th></tr>${list.map(battleRow).join('')}</table></div></div>`,
      { width: '900px', onClose: () => setTimeout(processPending, 10) });
  }

  // ---------- 回合 ----------
  function endTurn() {
    if (inTurn || !S() || !$('modal-bg').classList.contains('hidden')) return;
    if (S().defeat) { toast('社稷已倾'); return; }
    if (RENDER.isAnimating()) return;
    AUDIO.beginReplay();
    AUDIO.play('turn');
    inTurn = true; $('endbtn').classList.add('busy'); $('endbtn').querySelector('span').textContent = '结算中';
    setTimeout(() => {
      let snap = null;
      try {
        GAME.takeAnim();
        snap = RENDER.snapshot();
        GAME.endTurn();
        RENDER.buildPolitical(); RENDER.buildFog();
        if (SET.autosave === 'turn' || (SET.autosave === 'season' && S().turn % 13 === 0)) saveSlot('auto', true);
        guide('turns');
      } catch (e) { console.error(e); toast('每周结算出错，部分事务可能已经执行。建议读取最近的存档，重新进行这一周。', 'war'); }
      const evs = GAME.takeAnim();
      inTurn = false; $('endbtn').querySelector('span').textContent = '结束本周';
      const budget = [0, 3000, 1500][animSpeed] || 0;
      const done = (used = 0) => {
        $('endbtn').classList.remove('busy');
        RENDER.buildPolitical(); RENDER.buildFog();
        if (sel && sel.type === 'army' && !GAME.army(sel.id)) select(null);
        if (sel && sel.type === 'army') { const a = GAME.army(sel.id); sel.tile = a.tile; RENDER.state.sel = { tile: a.tile, army: a.id }; }
        showSavedPath(); refreshSide(); refreshTop();
        toast(GAME.dateStr(), 'big');
        runDefenses(() => { updateSoundMood(); flushDeferred(); processPending(); }, Math.max(0, budget - used));
      };
      if (snap) RENDER.play(snap, evs, animSpeed, done, SET.follow, budget); else done();
    }, 30);
  }

  // 敌军来犯：逐一询问亲自守御还是交由守将
  function runDefenses(cb, budget) {
    const q = GAME.takeDefenses();
    let skip = false, n = 0;
    const next = () => {
      let d, a = null;
      while (!a && (d = q.shift())) a = GAME.defenseValid(d);
      if (!a) {
        if (n) {
          GAME.sweepItemTransfers(); // 亲自守御在回合演武后才结算。
          RENDER.buildPolitical(); RENDER.buildFog();
          if (sel && sel.type === 'army' && !GAME.army(sel.id)) select(null);
          refreshSide(); refreshTop();
        }
        cb(); return;
      }
      n++;
      const fight = opts => {
        GAME.takeAnim();
        const snap = RENDER.snapshot();
        GAME.attack(a, d.tile, opts);
        const evs = GAME.takeAnim();
        RENDER.play(snap, evs, animSpeed, used => {
          budget = Math.max(0, budget - used);
          RENDER.buildPolitical(); RENDER.buildFog(); refreshTop(); next();
        }, true, budget);
      };
      if (skip) { fight({}); return; }
      RENDER.centerOn(d.tile);
      TACTIC.defend(a, d.tile, opts => { if (opts.skipAll) skip = true; fight(opts.skipAll ? {} : opts); }, q.length);
    };
    next();
  }
  function toast(text, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = text;
    layoutText(el);
    $('toasts').appendChild(el);
    while ($('toasts').children.length > 5) $('toasts').firstChild.remove();
    setTimeout(() => { el.style.transition = 'opacity .5s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 500); }, type === 'big' ? 2200 : 3800);
  }

  function fieldGrid(value) {
    if (typeof value === 'boolean') { SET.fieldGrid = value; applySettings(); }
    return SET.fieldGrid;
  }
  return { boot, select, toast, fieldGrid, fieldSpeed, fieldSpeeds,
    fieldSettings: () => ({ speed: fieldSpeed(), autoNext: SET.fieldAutoNext }), processPending, engage, showSettlement, layoutText };
})();
window.addEventListener('DOMContentLoaded', () => UI.boot(), { once: true });
