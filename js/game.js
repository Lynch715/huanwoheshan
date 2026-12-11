// 核心规则：状态、经济、军事、外交、回合
var GAME = (function () {
  const T = GEO.T, TERR = GEO.TERRAIN, U = DATA.UNITS, B = DATA.BUILDINGS, TECH = DATA.TECHS;
  const TIERS = DATA.CITY_TIERS, ROLES = DATA.CITY_ROLES, ROLE_CHANGE = DATA.CITY_ROLE_CHANGE;
  const CUSTOM = DATA.CUSTOM, FACILITIES = DATA.FACILITIES, STUDY = DATA.UNIT_STUDY;
  const NO_CITY_ROLE = Object.freeze({});
  let S = null;
  const listeners = { log: [], battle: [], event: [], change: [] };
  const hooks = { engage: false, defend: null };
  // 敌军攻我：若 UI 接管（亲自守御），先记下，待敌方回合结束后逐一交战
  function deferDefense(a, next, df) {
    if (a.f === S.player || df !== S.player || !hooks.defend || !hooks.defend(a, next)) return false;
    (S._defQ = S._defQ || []).push({ aid: a.id, tile: next });
    a.mp = 0; a.path = [];
    return true;
  }
  function on(k, fn) { listeners[k].push(fn); }
  function emit(k, d) { for (const fn of listeners[k]) fn(d); }

  const SEASONS = ['春', '夏', '秋', '冬'];
  const ERAS = [[1131, '绍兴'], [1163, '隆兴'], [1165, '乾道'], [1174, '淳熙'], [1190, '绍熙'], [1195, '庆元'], [1201, '嘉泰'], [1205, '开禧'], [1208, '嘉定'], [1225, '宝庆'], [1228, '绍定'], [1234, '端平'], [1237, '嘉熙'], [1241, '淳祐'], [1253, '宝祐'], [1259, '开庆'], [1260, '景定'], [1265, '咸淳'], [1275, '德祐'], [1276, '景炎'], [1278, '祥兴'], [1280, '兴宋'], [1300, '大同'], [1340, '永昌']];
  const NUM = '〇一二三四五六七八九十';
  function cnNum(n) {
    if (n <= 10) return NUM[n];
    if (n < 20) return '十' + NUM[n - 10];
    const t = Math.floor(n / 10), o = n % 10;
    return NUM[t] + '十' + (o ? NUM[o] : '');
  }
  const MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  function dayName(d) { if (d <= 10) return '初' + NUM[d]; if (d < 20) return '十' + NUM[d - 10]; if (d === 20) return '二十'; if (d < 30) return '廿' + NUM[d - 20]; return '三十'; }
  function eraYear(y) {
    let era = ERAS[0];
    for (const e of ERAS) if (y >= e[0]) era = e;
    const n = y - era[0] + 1;
    return era[1] + (n === 1 ? '元' : cnNum(n)) + '年';
  }
  function dateStr(y, s) {
    if (y) return eraYear(y) + SEASONS[s || 0];
    if (!S.scale || S.scale >= 90) return eraYear(S.year) + SEASONS[S.season];
    const m = Math.floor(S.doy / 30), d = S.doy % 30 + 1;
    return eraYear(S.year) + MONTHS[m] + dayName(d);
  }
  const SCALE_NAME = { 7: '周', 10: '旬', 30: '月', 90: '季' };
  function unitName() { return '周'; }
  function weeks(seasons) { return Math.max(0, Math.ceil((seasons * 90 - 1e-6) / 7)); }
  function E() { return (S.scale || 90) / 90; }
  function seasonPulses(rate) {
    const days = Math.round(S.T * 90);
    return Math.ceil((days + S.scale) * rate / 90) - Math.ceil(days * rate / 90);
  }
  function seasonPulseTime(rate, step) {
    return (Math.ceil(Math.round(S.T * 90) * rate / 90) + step) / rate;
  }
  function mpFactor() { return { 7: 0.5, 10: 0.7, 30: 1, 90: 1 }[S.scale] || 1; }
  let ANIM = [];
  let battleCache;
  let liveSupply, routeSupply;
  function rec(e) {
    ANIM.push(e);
    if (e.k === 'mv' || e.k === 'die' || e.k === 'new' || e.k === 'cap' || e.k === 'bt') liveSupply = null;
    if (e.k === 'cap') routeSupply?.clear();
    if (battleCache) {
      if (e.k === 'bt') {
        battleCache.armies.delete(e.aid);
        battleCache.armies.delete(e.did);
        battleCache.cities.delete(e.city);
      } else if (e.k === 'die' || e.k === 'new' || e.k === 'gain') {
        if (e.id != null) battleCache.armies.delete(e.id);
        if (e.city != null) battleCache.cities.delete(e.city);
      } else if (e.k === 'cap') battleCache.cities.delete(e.city);
    }
    return e;
  }
  function takeAnim() { const a = ANIM; ANIM = []; return a; }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ri = (a, b) => Math.floor(rnd(a, b + 1));
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function difficultyRules() { return DATA.DIFFICULTY[S.difficulty] || DATA.DIFFICULTY[1]; }
  const northStart = f => f === 'jin' || f === 'xia';
  function reachedEra(F) {
    return Object.keys(F.techs).reduce((era, id) => Math.max(era, TECH[id]?.era || 1), 1);
  }

  // ---------- 初始化 ----------
  function fac(id) { return S.factions[id]; }
  function city(id) { return S.cities[id]; }
  function gen(id) { return id == null ? null : S.generals[id]; }
  function army(id) { return S.armies.find(a => a.id === id); }

  function newGame(opts) {
    opts = opts || {};
    GEO.generate();
    const N = GEO.W * GEO.H;
    S = {
      v: 2, unitStrengthFormat: 1, turn: 0, year: 1140, season: 2, doy: 189, scale: opts.scale || 7, T: 0, player: opts.player === 'liuqiu' ? 'liuqiu' : 'song', factions: {}, cities: [], armies: [], generals: [],
      tileCity: new Int32Array(N).fill(-1), explored: new Uint8Array(N), visible: new Uint8Array(N),
      rel: {}, flags: { coalition: {}, league: null, leagueWave: null, broken: [], songDefeats: [], releaseCommandOffered: false, recommendYear: null }, log: [], nextArmy: 1, difficulty: DATA.DIFFICULTY[opts.difficulty] ? +opts.difficulty : 1, victory: false, pending: [],
      settlement: null, vault: [], itemsTaken: {}, itemMoved: {}, itemFirst: {}, delegationReserve: 500, nextUpgrade: 1,
    };
    S.flags.marriageDefeats = {};
    S.flags.marriageAskedFrom = {};
    S.flags.lastCityLoss = S.flags.autoRankSeason = S.flags.autoVassalT = null;
    S.flags.marriageAsked = S.flags.marriageReprisal = null;
    S.flags.regenManWarned = false;
    if (typeof EVENTS !== 'undefined') { EVENTS.initAchievements(S); EVENTS.initSchedule(S); EVENTS.initErSheng(S); }
    for (const d of DATA.FACTIONS) {
      S.factions[d.id] = {
        id: d.id, name: d.name, seal: d.seal, color: d.color, culture: d.culture, aggr: d.aggr,
        gold: 150, food: 200, man: 40, horse: 10, iron: 10, sci: 0, research: null, techs: {}, techLessons: {}, alive: true,
        warWeary: 0, met: {}, capital: -1, lastWar: -99, score: 0, income: {},
      };
      for (const t of (DATA.START_TECH[d.id] || [])) S.factions[d.id].techs[t] = 1;
      S.factions[d.id].recruitEra = reachedEra(S.factions[d.id]);
      S.factions[d.id].unitTiers = {};
      S.factions[d.id].unitStudies = {};
    }
    addRebelFaction();
    const island = fac('liuqiu');
    const { gold, food, man, horse, iron, techs } = DATA.LIUQIU;
    Object.assign(island, { gold, food, man, horse, iron });
    for (const id of techs) island.techs[id] = 1;
    const song = fac('song');
    Object.assign(song, { gold: 600, food: 600, man: 120, horse: 30, iron: 40 });
    song.gold *= difficultyRules().startReserve; song.food *= difficultyRules().startReserve;
    Object.assign(fac('jin'), { gold: 400, food: 500, man: 120, horse: 80, iron: 40 });
    // 城市
    const occupied = [];
    for (const c of DATA.CITIES) {
      const t = placeCity(c.lon, c.lat, occupied);
      if (t < 0) continue;
      occupied.push(t);
      const cc = addCity(c.name, c.f, t, c.pop, c.cap);
      if (c.cap) fac(c.f).capital = cc.id;
    }
    for (const cc of S.cities) setupCity(cc);
    assignTerritory(true);
    placeCaptivityLandmark();
    // 将领
    for (const row of DATA.GEN) addHistorical(row);
    for (const [name, birth, tong, wu, zhi, zheng, exp, skill, bio, fixedIdentity] of DATA.LIUQIU.people) {
      addGeneral({ name, f: 'liuqiu', birth, tong, wu, zhi, zheng, skill, bio, fixedIdentity, art: 'liuqiu_' + name,
        growth: { exp, step: CUSTOM.step }, status: 'idle' });
    }
    // 关系
    for (const a in S.factions) for (const b in S.factions) if (a < b) {
      const r = getRel(a, b);
      r.op = fac(a).culture === fac(b).culture ? ri(10, 30) : ri(-15, 15);
    }
    const wars = [['song', 'jin'], ['mongol', 'jin'], ['xiliao', 'seljuk'], ['zengid', 'crusader'], ['almoravid', 'castile'], ['almoravid', 'portugal'], ['ghor', 'ghazni'],
      ['chola', 'chalukya'], ['cuman', 'rus'], ['khmer', 'champa'], ['khmer', 'daviet'], ['sicily', 'byz'], ['georgia', 'seljuk'], ['naiman', 'kerait']];
    for (const [a, b] of wars) { const r = getRel(a, b); r.war = true; r.op = -40; }
    getRel('jin', 'xia').op = 30;
    getRel('song', 'dali').op = 25; getRel('song', 'goryeo').op = 20;
    getRel('song', 'liuqiu').op = 10;
    meet('liuqiu', 'song', true);
    setupStartArmies();
    distributeStartSurplus();
    generateSites();
    ensureFrontier();
    for (const draft of opts.custom || []) createCustom(draft, S.difficulty);
    if (typeof COURT !== 'undefined') COURT.init();
    // 初始已知
    const knownF = ['song', 'jin', 'xia', 'dali', 'tubo', 'goryeo', 'japan', 'daviet', 'champa', 'khmer', 'pagan', 'mayi', 'liuqiu'];
    for (const cc of S.cities) {
      if (S.player === 'song' ? knownF.includes(cc.f) :
          cc.f === S.player || cc.port && GEO.dist(cc.tile, city(fac(S.player).capital).tile) <= 8) for (const t of GEO.ring(cc.tile, 5)) S.explored[t] = 1;
    }
    if (S.player === 'song') for (const nm of ['坦焦尔', '甘吉', '波隆纳鲁瓦', '巴士拉', '尸罗夫', '忽鲁谟斯', '苏哈尔', '亚丁', '马拉巴尔', '勃固', '高达', '羯陵伽', '果阿']) {
      const cc = S.cities.find(x => x.name === nm);
      if (cc) for (const t of GEO.ring(cc.tile, 2)) S.explored[t] = 1;
    }
    for (const f of knownF.concat(['chola', 'lanka', 'abbasid', 'seljuk', 'oman', 'yemen', 'pala', 'chalukya'])) meet('song', f, true);
    updateVisibility();
    // 开局舆图已经落定。先编好自动战摘要和属地物产，按地改制仍沿用原缓存失效点。
    if (typeof FIELD !== 'undefined') FIELD.preparedBriefs(S);
    for (const c of S.cities) workTileYields(c);
    if (S.player === 'liuqiu') {
      log('流求控制台湾本岛和澎湖。舟师可以渡海前往泉州，港口也可以开设通商航线。', 'info');
      return S;
    }
    log('绍兴十年七月，岳飞大破金兀术于郾城，兵锋直指汴京。', 'big');
    log('岳飞和张宪的军团带着约 26 周的军粮，可以向北行军。', 'mil');
    S.pending.push({ ev: 'jinpai' });
    return S;
  }

  function addRebelFaction() {
    S.factions.rebel = {
      id: 'rebel', name: '义军', seal: '义', color: '#6b5a48', culture: 'han', aggr: 1, gold: 0, food: 0, man: 0, horse: 0, iron: 0, sci: 0, research: null,
      techs: {}, techLessons: {}, alive: true, warWeary: 0, met: {}, capital: -1, lastWar: 0, score: 0, income: {}, rebel: true,
    };
  }

  function placeCity(lon, lat, occupied) {
    const [c, r] = GEO.nearestHex(lon, lat);
    const start = GEO.idx(c, r);
    const cands = GEO.ring(start, 3);
    let best = -1, bd = 1e9;
    for (const t of cands) {
      if (GEO.isWater(t)) continue;
      let ok = true;
      for (const o of occupied) if (GEO.dist(o, t) < 2) { ok = false; break; }
      if (!ok) continue;
      const d = GEO.dist(start, t) + (t === start ? -0.5 : 0);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  function addCity(name, f, tile, pop, cap = false) {
    const c = {
      id: S.cities.length, name, f, origF: f, tile, pop, store: 0, loyalty: 70, unrest: 0,
      buildings: {}, queue: [], garrison: [], wall: 0, governor: null, delegated: false, cap, origCap: cap, trade: [], recentCapture: null, lastSiege: null,
      port: GEO.coastal(tile), seas: [...GEO.seaBodiesOf(tile)], culture: fac(f).culture, battleTurn: null, seekReady: null,
    };
    S.cities.push(c);
    return c;
  }

  function setupCity(c) {
    const f = fac(c.f);
    if (c.pop >= 7 || c.cap) c.buildings.walls = 1;
    if (c.pop >= 10) c.buildings.market = 1;
    if (c.f === 'song') {
      if (c.pop >= 7) c.buildings.farm = 1;
      if (c.pop >= 8) c.buildings.academy = 1;
      if (['泉州', '广州', '明州'].includes(c.name)) { c.buildings.shibosi = 1; c.buildings.dock = 1; }
      if (['楚州', '临安', '建康', '鄂州'].includes(c.name)) c.buildings.dock = 1;
    } else {
      if (c.pop >= 9 && Math.random() < 0.5) c.buildings.temple = 1;
      if (c.port && c.pop >= 8 && f.techs.zhinanzhen) c.buildings.shibosi = 1;
    }
    if (c.f === 'liuqiu') {
      c.buildings.dock = 1;
      c.buildings.shibosi = 1;
      if (c.cap) c.buildings.waterFort = 1;
    }
    if (horseDistrict(c) && (c.cap && DATA.NOMAD[f.culture] || ['海州', '汴京', '会宁', '兴庆'].includes(c.name))) c.buildings.stable = 1;
    if (c.cap) c.buildings.temple = 1;
    initCityTier(c);
    c.wall = maxWall(c);
    // 开局戍军按史局配置，编制上限另由 garrisonCap 计算。
    const n = 1 + Math.floor(c.pop / 4) + (c.cap ? 2 : 0) + (c.f === 'song' ? 1 : 0) +
      (northStart(c.f) ? difficultyRules().northGarrison : 0);
    const nomad = DATA.NOMAD[f.culture];
    for (let i = 0; i < n; i++) {
      const t = nomad ? (i % 2 ? 'hbow' : (i % 3 === 0 ? 'inf' : 'cav')) : (i % 3 === 2 ? 'bow' : (i % 4 === 3 ? 'cav' : 'inf'));
      c.garrison.push(mkUnit(c.f === 'liuqiu' && i === 0 ? 'navy' : t));
    }
    c.loyalty = 65 + (c.cap ? 10 : 0);
  }
  function mkUnit(t, s) { return { t, s: s || 100, refT: null, xp: 0 }; }
  function unitRank(u) { return u.xp >= 8 ? 2 : u.xp >= 3 ? 1 : 0; }
  function measureXP(xp) { return Math.round(xp * 100) / 100; }
  function refillUnit(u, strength) {
    strength = Math.min(100, strength);
    if (strength <= u.s) return;
    u.xp = measureXP((u.xp || 0) * u.s / strength);
    u.s = strength;
  }

  function addGeneral(o) {
    const g = Object.assign({ id: S.generals.length, loc: null, busy: null, seek: null,
      loyalty: 80, exp: 0, wins: 0, rank: 0, powerGuard: 0, powerIgnored: 0 }, o);
    if (!g.cul) g.cul = o.f === 'rebel' ? 'han' : fac(o.f).culture;
    S.generals.push(g);
    return g;
  }
  function addHistorical([name, f, birth, tong, wu, zhi, zheng, skill, avail = birth + 20]) {
    const target = f === S.player && (DATA.SEEK[name]?.rebel || GEO.hash(name) % 2) ? DATA.SEEK[name] : null;
    const g = addGeneral({ name, f, birth, tong, wu, zhi, zheng, skill, hist: true, female: DATA.FEMALE.has(name),
      avail, status: 'future', seek: target ? { city: target.city } : null });
    if (avail <= S.year && (!target || target.historical)) enterService(g);
    return g;
  }
  function enterService(g) {
    if (!fac(g.f)?.alive) {
      const hosts = Object.values(S.factions).filter(F => F.alive && !F.rebel && F.culture === g.cul && citiesOf(F.id).length);
      if (!hosts.length) { g.status = 'gone'; return; }
      g.f = pick(hosts).id;
    }
    g.status = 'idle';
  }
  const availableIdle = g => g?.status === 'idle' && !g.busy;

  function seekKind(c) {
    if (!c) return null;
    if (c.f === S.player) return 'seek';
    if (c.f && atWar(S.player, c.f) &&
        GEO.ring(c.tile, 3).some(t => !GEO.isWater(t) && tileOwner(t) === S.player)) return 'infiltrate';
    return null;
  }
  function seekReason(c, g, kind = seekKind(c)) {
    if (!kind || seekKind(c) !== kind) return '只能去本国州城，或离本国领土不超过三格的敌城';
    if (c.seekReady != null && !coalitionDue(c.seekReady)) {
      return '之前已派人寻访，还要等 ' + Math.max(1, Math.ceil((c.seekReady - S.T) * 90 / 7 - .01)) + ' 周';
    }
    if (g && (g.f !== S.player || !availableIdle(g))) return '请派空闲将领';
    return '';
  }
  function orderSeek(gid, cid, kind) {
    const g = gen(gid), c = city(cid);
    if (!g || seekReason(c, g, kind)) return false;
    g.busy = { kind, city: cid, until: S.T + 1 };
    c.seekReady = S.T + 5;
    const command = kind === 'seek' ? '寻访' : '潜访';
    log(`${g.name}已前往${c.name}${command}，13 周后回来。`, 'info', c.tile);
    emit('change');
    return true;
  }
  function seekChance(scout, c, target) {
    return clamp(.35 + studySearch(c) + rankBonus(scout).strategy + (scout.zhi + scout.zheng - 100) / 300 + (c.loyalty - 50) / 200 +
      (target?.seekAttempts >= 1 ? .20 : 0), .15, .85);
  }
  const infiltrationRisk = g => clamp(.20 - (g.zhi - 50) / 200, .05, .35);
  const seekingOffer = g => S.pending.some(p => (p.ev === 'seekFound' || p.ev === 'historicalRecommend') && p.gen === g.id);
  function seekTargets(c, kind) {
    return S.generals.filter(g => g.seek?.city === c.name && g.status === 'future' && g.f === S.player &&
      S.year >= (DATA.SEEK[g.name].first ?? g.avail) && !seekingOffer(g) &&
      (kind !== 'infiltrate' || DATA.SEEK[g.name].rebel)).sort((a, b) => a.id - b.id);
  }
  function seekReport(scout, c, text) {
    log(`${scout.name}报${c.name}见闻，${text}`, 'info', c.tile);
    S.pending.push({ ev: 'info', title: '寻访回报', text: scout.status === 'captive' ? text : `${scout.name}从${c.name}回来。${text}` });
  }
  function seekFindOther(scout, c) {
    const roll = Math.random(), chanceToFind = .53 + studySearch(c) + rankBonus(scout).strategy;
    const chance = roll < chanceToFind ? roll * .53 / chanceToFind : roll;
    const F = fac(scout.f);
    if (chance < .20) {
      F.gold += 30; F.food += 40;
      return seekReport(scout, c, '当地居民送来 30 贯和 40 石粮。');
    }
    if (chance < .35) {
      F.man += 12;
      return seekReport(scout, c, '有流民前来投奔，增加 12 点兵源。');
    }
    if (chance < .43) {
      const items = Object.keys(DATA.ITEMS).filter(id => !S.itemsTaken[id]);
      const local = (DATA.FIELD_TROPHIES[c.culture] || []).filter(id => items.includes(id));
      const id = pick(local.length ? local : items);
      if (id) {
        S.vault.push(id); S.itemsTaken[id] = 1;
        return seekReport(scout, c, '访得遗宝' + itemNames([id]) + '，已收入府库。');
      }
    } else if (chance < .53) {
      const g = randomGeneral(scout.f, 'civil', 62, c.culture);
      const stats = ['zheng', 'zhi', 'tong', 'wu'];
      const sum = stats.reduce((n, k) => n + g[k], 0);
      const bound = clamp(sum, 230, 270);
      const desired = Math.abs(bound - sum);
      let need = desired;
      while (need > 0) {
        for (const k of stats) {
          if (need === 0) break;
          const v = g[k] + Math.sign(bound - sum);
          if (v >= 15 && v <= 95) { g[k] = v; need--; }
        }
      }
      return seekReport(scout, c, `乡中贤士${g.name}愿效朝廷，已入仕候命。`);
    }
    seekReport(scout, c, '遍访坊里，未有所得。');
  }
  function settleSeek(p, accept) {
    const g = gen(p.gen), c = city(p.city);
    if (!g || g.f !== S.player || g.status !== 'future' || g.seek?.city !== c?.name) return false;
    if (!accept) { g.seekGuaranteed = true; return true; }
    enterService(g);
    g.seekJoined = true;
    delete g.seekGuaranteed;
    const loyalist = DATA.SEEK[g.name].rebel;
    if (loyalist) {
      S.flags.loyalistReturned = true;
      const home = city(nearestJail(g.f, c.tile));
      if (home) {
        const count = ri(1, 2);
        for (let i = 0; i < count; i++) home.garrison.push(mkUnit('song_bazi'));
        recordUnits(home);
        log(`${g.name}率义军${cnNum(count)}营归宋，屯于${home.name}。`, 'big', home.tile);
      }
      if (g.name === '辛弃疾') S.pending = S.pending.filter(e => e.ev !== 'xinReturn');
    } else log(`${g.name}受礼来朝，已入仕候命。`, 'big', c.tile);
    return true;
  }
  function seekTurn() {
    for (const scout of S.generals) {
      const order = scout.busy;
      if (!order || !coalitionDue(order.until)) continue;
      scout.busy = null;
      const c = city(order.city);
      if (!c || scout.f !== S.player || !availableIdle(scout)) continue;
      const here = seekKind(c);
      if ((order.kind !== here && here !== 'seek') || !here) {
        seekReport(scout, c, '城中情势有变，未获通报。');
        continue;
      }
      if (here === 'infiltrate' && Math.random() < infiltrationRisk(scout)) {
        takeCaptive(scout, c.f, c.tile);
        seekReport(scout, c, `${scout.name}行迹为${fac(c.f).name}所察，已羁于${c.name}。`);
        continue;
      }
      const [g] = seekTargets(c, here);
      if (g) {
        const found = g.seekGuaranteed || Math.random() < seekChance(scout, c, g);
        g.seekAttempts = (g.seekAttempts || 0) + 1;
        if (found) {
          addCivilMerit(scout, 1, 12);
          S.pending.push({ ev: 'seekFound', gen: g.id, city: c.id, scout: scout.id });
          continue;
        }
      }
      seekFindOther(scout, c);
    }
  }
  function civil(g) {
    return !!g && (g.fixedIdentity ? g.fixedIdentity === 'civil' : g.zhi + g.zheng >= g.tong + g.wu);
  }
  function rankIdentity(g) { return g?.rankIdentity || (civil(g) ? 'civil' : 'martial'); }
  function versatile(g) { return !!g && Object.keys(STAT_NAME).every(k => g[k] >= 70); }
  function genName(culture, female = false) {
    const N = DATA.NAMES[culture] || DATA.NAMES.han;
    let s;
    if (N === DATA.NAMES.han) {
      const roll = Math.random(), compoundRate = 0.025;
      const compound = roll < compoundRate;
      const names = compound ? DATA.HAN_COMPOUND_SURNAMES : DATA.HAN_SURNAMES;
      const within = compound ? roll / compoundRate : (roll - compoundRate) / (1 - compoundRate);
      s = names[Math.min(names.length - 1, Math.floor(within * names.length))];
    } else {
      s = typeof N.s === 'string' ? N.s[ri(0, N.s.length - 1)] : pick(N.s);
    }
    if (female) return ['han', 'bai', 'korean', 'japanese', 'viet'].includes(culture) ? s + pick(N.female) : pick(N.female);
    let g;
    if (typeof N.g === 'string') {
      const initials = N === DATA.NAMES.han ? DATA.HAN_NAME_INITIALS : N.g;
      g = initials[ri(0, initials.length - 1)];
      if (Math.random() < 0.6) {
        const index = ri(0, N.g.length - 1);
        g += N.g[index] === g ? N.g[(index + 1) % N.g.length] : N.g[index];
      }
    }
    else {
      const index = ri(0, N.g.length - 1);
      g = N.g[index];
      if (g.length === 2 && g[0] === g[1]) g = N.g[(index + 1) % N.g.length];
    }
    return s + g;
  }
  function randomGeneral(f, type, q, culture) {
    q = q || 45;
    const st = () => clamp(Math.round(q + rnd(-12, 22)), 20, 92);
    const cul = culture || (f === 'rebel' ? 'han' : fac(f).culture);
    const female = Math.random() < 0.06;
    let g = { name: genName(cul, female), f, cul, female, birth: S.year - ri(22, 40), tong: st(), wu: st(), zhi: st(), zheng: st(), skill: '', hist: false, status: 'idle' };
    if (type === 'civil') { g.tong = clamp(g.tong - 20, 15, 80); g.wu = clamp(g.wu - 25, 10, 80); g.zheng = clamp(g.zheng + 12, 30, 95); g.zhi = clamp(g.zhi + 8, 30, 95); }
    if (type === 'mil') { g.zheng = clamp(g.zheng - 15, 15, 80); g.tong += 5; g.wu += 6; g.tong = Math.min(g.tong, 95); g.wu = Math.min(g.wu, 96); }
    if (Math.random() < 0.3) {
      const pool = type === 'civil' ? ['治世', '理财', '劝农', '教化'] : ['骁勇', '坚守', '守险', '铁骑', '神射', '攻城', '疾行', '水战'];
      g.skill = pick(pool);
    }
    return addGeneral(g);
  }
  const civilSkills = ['运筹', '治世', '理财', '劝农', '教化'];
  function customSkills(role) {
    return Object.keys(DATA.SKILLS).filter(k => role === 'both' || (role === 'civil' ? civilSkills.includes(k) :
      k === '运筹' || !civilSkills.includes(k)));
  }
  function customName(value, ignoreRoster = false) {
    const name = String(value ?? '').normalize('NFC').trim();
    if (!/^[\p{L}\p{M}· ]{1,14}$/u.test(name)) return { reason: '姓名须为 1 到 14 个字符，只能用文字和间隔点' };
    if (DATA.GEN.some(row => row[0] === name)) return { reason: '此名与史实人物相重' };
    if (!ignoreRoster && S?.generals.some(g => g.name === name && !g.hist)) return { reason: '此名已经入册' };
    return { name };
  }
  function customAge(age) { return Object.hasOwn(CUSTOM.ages, age) ? +age : CUSTOM.defaultAge; }
  function customPoints(difficulty, age = CUSTOM.defaultAge) {
    return CUSTOM.points[difficulty] + CUSTOM.ages[customAge(age)].points;
  }
  function customGrowth(age = CUSTOM.legacyAge) {
    return { exp: CUSTOM.ages[customAge(age)].exp, step: CUSTOM.step };
  }
  function customInfo(draft, opening = false, difficulty = S.difficulty) {
    const named = customName(draft.name);
    if (named.reason) return named;
    const { tong, wu, zhi, zheng, home, age, female, skill, role, art } = draft;
    const stats = [tong, wu, zhi, zheng];
    const c = opening ? S.cities.find(c => c.name === home && c.origF === S.player) : city(home);
    if (!c || (opening ? c.origF !== S.player : c.f !== S.player)) return { reason: '请选择本势力的城池作为籍贯' };
    if (!stats.every(n => Number.isInteger(n) && n >= CUSTOM.minStat && n <= CUSTOM.maxStat)) {
      return { reason: `每项属性须为 ${CUSTOM.minStat} 到 ${CUSTOM.maxStat}` };
    }
    const points = customPoints(difficulty, age);
    if (opening && stats.reduce((sum, n) => sum + n, 0) !== points) return { reason: `四项属性加起来必须是 ${points}` };
    if (!['civil', 'military', 'both'].includes(role) || !customSkills(role).includes(skill)) return { reason: '特技必须符合所选的文官或武将类型' };
    if (opening && role !== 'both' && civil(draft) !== (role === 'civil')) return { reason: '属性分配必须符合所选的文官或武将类型' };
    const profile = { ...named, f: S.player, cul: fac(S.player).culture, home: c.id, female: !!female, tong, wu, zhi, zheng, skill, hist: false, custom: true,
      birth: S.year - customAge(age), status: 'idle', growth: opening ? customGrowth(age) : { ...(draft.growth ?? customGrowth()) } };
    if (art && /^generic\/[a-z_]+[1-4]$/.test(art)) profile.art = art;
    return { profile };
  }
  function createCustom(draft, difficulty) {
    const { profile } = customInfo(draft, true, difficulty);
    return profile ? addGeneral(profile) : null;
  }
  function hireCost() { return S.difficulty === 0 ? 200 : 300; }
  function openHire() {
    if (S.hireList) return true;
    const F = fac(S.player), owned = citiesOf(S.player), cost = hireCost();
    const songSeats = owned.filter(c => c.origF === S.player);
    const seats = songSeats.length ? songSeats : owned;
    if (S.flags.hireYear === S.year || F.gold < cost || !seats.length) return false;
    F.gold -= cost;
    S.flags.hireYear = S.year;
    const offered = new Set();
    const { count, minOffset, maxOffset, ages } = CUSTOM.hire;
    const base = customPoints(S.difficulty);
    S.hireList = Array.from({ length: count }, () => {
      const c = pick(seats), female = Math.random() < 0.5, role = pick(['civil', 'military']);
      const rolls = Array(4).fill(CUSTOM.minStat);
      for (let n = ri(base + minOffset, base + maxOffset) - rolls.length * CUSTOM.minStat; n > 0; n--) {
        const i = pick([0, 1, 2, 3].filter(i => rolls[i] < CUSTOM.maxStat));
        rolls[i]++;
      }
      rolls.sort((a, b) => b - a);
      const [tong, wu, zhi, zheng] = role === 'civil' ? [rolls[2], rolls[3], rolls[0], rolls[1]] : rolls;
      const type = civil({ tong, wu, zhi, zheng }) ? 'civil' : 'military';
      let name;
      do { name = genName(F.culture, female); } while (offered.has(name) || customName(name).reason);
      offered.add(name);
      const age = pick(ages);
      return { name, home: c.id, female, role: type, age, skill: pick(customSkills(type)), tong, wu, zhi, zheng, growth: customGrowth(age) };
    });
    return true;
  }
  function acceptHire(index, name, art) {
    const draft = S.hireList?.[index];
    if (!draft) return null;
    const { profile } = customInfo({ ...draft, name, art });
    if (!profile) return null;
    const g = addGeneral(profile);
    S.hireList = null;
    log(`${g.name}应募加入朝廷，目前可安排职务。`, 'big', city(g.home).tile);
    return g;
  }

  function setupStartArmies() {
    const H = (lon, lat) => { const [c, r] = GEO.nearestHex(lon, lat); return GEO.idx(c, r); };
    const G = (n, f) => S.generals.find(g => g.name === n && g.f === f && g.status === 'idle');
    const mk = (f, commander, tile, units, name) => {
      const g = typeof commander === 'string' ? G(commander, f) : commander;
      const free = x => !GEO.isWater(x) && !armyAt(x) && (!cityAt(x) || cityAt(x).f === f);
      if (!free(tile)) tile = GEO.ring(tile, 3).find(free);
      if (tile == null) return null;
      if (northStart(f)) {
        const size = Math.min(units.length + difficultyRules().northArmy, capFor(g?.id));
        while (units.length < size) units.push(units.length % 2 ? 'bow' : 'cav');
      }
      const a = createArmyRaw(f, tile, units.map(t => mkUnit(t)), g ? g.id : null, name);
      a.morale = 90;
      return a;
    };
    const yue = mk('song', '岳飞', H(114.0, 33.6), ['elite', 'elite', 'cav', 'cav', 'inf', 'inf', 'inf', 'bow', 'bow'], '岳家军');
    const zhang = mk('song', '张宪', H(113.6, 34.3), ['cav', 'inf', 'inf', 'bow'], '');
    for (const a of [yue, zhang]) if (a) a.rationsUntil = S.T + 2;
    const han = mk('song', '韩世忠', city(S.cities.find(c => c.name === '楚州').id).tile, ['inf', 'inf', 'inf', 'bow', 'bow', 'navy', 'navy'], '韩家军');
    const liang = G('梁红玉', 'song');
    if (han && liang) setDeputy(han.id, liang.id);
    mk('song', '刘锜', H(115.8, 33.0), ['song_bazi', 'song_bazi', 'song_bazi', 'bow', 'bow', 'bow'], '八字军');
    mk('song', '吴璘', S.cities.find(c => c.name === '兴元').tile, ['inf', 'inf', 'inf', 'bow', 'bow', 'cav'], '吴家军');
    mk('song', '张俊', S.cities.find(c => c.name === '庐州').tile, ['inf', 'inf', 'inf', 'bow', 'bow', 'cav'], '');
    mk('song', '杨沂中', S.cities.find(c => c.name === '临安').tile, ['inf', 'inf', 'bow', 'bow', 'cav'], '殿前司');
    mk('jin', '完颜宗弼', S.cities.find(c => c.name === '汴京').tile, ['hcav', 'hcav', 'cav', 'cav', 'cav', 'inf', 'inf', 'bow', 'bow'], '');
    mk('jin', '韩常', H(114.6, 34.0), ['cav', 'cav', 'inf', 'inf', 'bow'], '');
    mk('jin', '完颜撒离喝', S.cities.find(c => c.name === '京兆').tile, ['cav', 'cav', 'inf', 'inf', 'inf', 'bow'], '');
    mk('jin', '李成', S.cities.find(c => c.name === '洛阳').tile, ['inf', 'inf', 'inf', 'bow'], '');
    mk('jin', '孔彦舟', S.cities.find(c => c.name === '徐州').tile, ['inf', 'inf', 'inf', 'bow'], '');
    mk('jin', '完颜突合速', S.cities.find(c => c.name === '燕京').tile, ['hcav', 'cav', 'cav', 'inf', 'inf'], '');
    const [seat, south, penghu] = citiesOf('liuqiu');
    mk('liuqiu', '秋水', seat.tile, ['navy', 'navy', 'inf', 'bow'], '流求舟师');
    mk('liuqiu', '越洲', penghu.tile, ['navy', 'inf', 'bow'], '澎湖巡防军');
    assignGovernor(G('七安', 'liuqiu').id, south.id);
    // 其余势力：每国将领领一军于都城
    for (const f in S.factions) {
      if (['song', 'jin', 'liuqiu', 'rebel'].includes(f)) continue;
      const F = fac(f);
      if (F.capital < 0) continue;
      const cap = city(F.capital);
      const gens = S.generals.filter(g => g.f === f && g.status === 'idle');
      const nomad = DATA.NOMAD[F.culture];
      const size = Math.min(7, 3 + Math.floor(cap.pop / 4));
      const gg = gens.sort((a, b) => b.tong - a.tong)[0] || randomGeneral(f, 'mil', 50);
      const units = [];
      for (let i = 0; i < size; i++) units.push(nomad ? (i % 2 ? 'hbow' : 'cav') : (i % 3 === 0 ? 'bow' : (i === 1 && F.techs.jiaqi ? 'hcav' : (i % 4 === 3 ? 'cav' : 'inf'))));
      mk(f, gg, cap.tile, units, '');
    }
    const extra = difficultyRules().command.northHosts || 0;
    if (!extra) return;
    const song = citiesOf('song');
    const distance = c => Math.min(...song.map(s => GEO.dist(c.tile, s.tile)));
    const bases = citiesOf('jin').concat(citiesOf('xia')).sort((a, b) => distance(a) - distance(b));
    for (const c of bases.slice(0, extra)) {
      const g = S.generals.filter(g => g.f === c.f && g.status === 'idle' && !civil(g))
        .sort((a, b) => b.tong - a.tong)[0] || randomGeneral(c.f, 'mil', 65);
      const types = [fac(c.f).techs.jiaqi ? 'hcav' : 'cav', 'cav', 'inf', 'bow', 'inf', 'siege', 'bow', 'cav'];
      mk(c.f, g, c.tile, types.slice(0, capFor(g.id)), '边军');
    }
  }

  function distributeStartSurplus() {
    for (const a of S.armies) {
      const excess = a.units.splice(armyCap(a));
      if (!excess.length) continue;
      for (const ally of S.armies) {
        if (!excess.length) break;
        if (ally.f !== a.f || !GEO.NBR[a.tile].includes(ally.tile)) continue;
        const indices = mergeIndices(ally, excess);
        if (!indices.length) continue;
        moveMergeUnits(ally, excess, indices);
        ally.mp = armyMP(ally);
        recordUnits(ally);
      }
      if (excess.length) {
        const local = cityAt(a.tile) || city(S.tileCity[a.tile]);
        const home = local?.f === a.f ? local : citiesOf(a.f).reduce((nearest, c) =>
          !nearest || GEO.dist(a.tile, c.tile) < GEO.dist(a.tile, nearest.tile) ? c : nearest, null);
        home.garrison.push(...excess);
        recordUnits(home);
      }
      a.mp = armyMP(a);
      recordUnits(a);
    }
  }

  // ---------- 关系 ----------
  function relKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function getRel(a, b) {
    const k = relKey(a, b);
    if (!S.rel[k]) S.rel[k] = { war: false, truce: 0, ally: false, op: 0, score: 0, trib: null, vassal: null, marriage: null };
    return S.rel[k];
  }
  function atWar(a, b) {
    if (a === b) return false;
    if (a === 'rebel' || b === 'rebel') return true;
    return getRel(a, b).war;
  }
  function allied(a, b) { return a !== b && a !== 'rebel' && b !== 'rebel' && !!(getRel(a, b).ally || pact(a, b, 'iron')); }
  const IRON_PACT_WEEKS = 260, PACT_COOPERATION_WEEKS = 104, PACT_AID_WEEKS = 26;
  const PACTS = {
    market: { name: '互市约', seasons: 8, income: 8 },
    truce: { name: '不侵约', seasons: 8 },
    defense: { name: '共守约', seasons: 8 },
    iron: { name: '长期盟约', seasons: IRON_PACT_WEEKS * 7 / 90 },
  };
  function pact(a, b, kind) {
    const r = S.rel[relKey(a, b)], accord = r?.pacts?.[kind];
    return !r?.war && accord && !coalitionDue(accord.until) && (!accord.foe || fac(accord.foe)?.alive) ? accord : null;
  }
  function pactWeeks(accord) {
    return weeks((Math.round(accord.until * 90) - Math.round(S.T * 90)) / 90);
  }
  function peacePledges(a, b) {
    const r = getRel(a, b);
    const terms = [];
    if (Math.round(r.truce * 90) > 0) terms.push({ name: '和约', seasons: Math.ceil(Math.round(r.truce * 90) / 90) });
    for (const kind of ['truce', 'iron']) {
      const accord = pact(a, b, kind);
      if (!accord) continue;
      const seasons = (Math.round(accord.until * 90) - Math.round(S.T * 90)) / 90;
      terms.push({ name: PACTS[kind].name, seasons: kind === 'iron' ? seasons : Math.ceil(seasons) });
    }
    return terms;
  }
  function ironPartner(a) {
    return Object.keys(fac(a).met).find(b => fac(b)?.alive && pact(a, b, 'iron'));
  }
  function pactCooperation(a, b) {
    return Math.min(PACT_COOPERATION_WEEKS, Math.floor((getRel(a, b).cooperationDays || 0) / 7));
  }
  function recordPactAid(a, b) {
    const r = getRel(a, b);
    r.cooperationDays = Math.min(PACT_COOPERATION_WEEKS * 7, (r.cooperationDays || 0) + PACT_AID_WEEKS * 7);
  }
  function warBreach(a, b) {
    const r = getRel(a, b), names = peacePledges(a, b).map(pledge => pledge.name);
    if (r.ally && !r.vassal && !r.coalitionAlly) names.push('同盟');
    if (pact(a, b, 'defense')) names.push(PACTS.defense.name);
    const long = names.includes(PACTS.iron.name);
    return { names, long, penalty: long ? 25 : names.length ? 10 : 0 };
  }
  function commonRivals(a, b) {
    const hostile = (side, foe) => {
      const r = getRel(side, foe);
      return r.war || (!allied(side, foe) && r.op <= -10);
    };
    return Object.keys(S.factions).filter(f => f !== a && f !== b && f !== 'rebel' && fac(f).alive &&
      hostile(a, f) && hostile(b, f) && (atWar(a, f) || atWar(b, f)));
  }
  function pactTerms(a, b, kind, foe) {
    const reject = msg => ({ ok: false, msg });
    if (!Object.hasOwn(PACTS, kind) || a === b || a === 'rebel' || b === 'rebel' || !fac(a)?.alive || !fac(b)?.alive) return reject('此约无从议定。');
    const r = getRel(a, b), F = fac(a), B = fac(b);
    if (r.war) return reject('两国正在交战，必须先议和。');
    if (pact(a, b, kind)) return reject(kind === 'iron' ? '盟约仍然有效。任一方受到进攻时，另一方应参战，已有条约优先。' : '原条约还没到期。');
    if (r.brokenBy?.[a] && r.op < 55) return reject(`【${B.name}】因我方曾违约，须等好感达到 55。`);
    const rule = PACTS[kind];
    if (kind === 'iron') {
      const progress = `合作 ${pactCooperation(a, b)}/${PACT_COOPERATION_WEEKS} 周，好感 ${Math.floor(r.op)}/70`;
      const partner = ironPartner(a) || ironPartner(b);
      if (partner) return reject(`已有长期盟约，每国只能维持一份。${progress}。`);
      if (r.vassal || vassalLord(a) || vassalLord(b)) return reject('附庸不能另签长期盟约。');
      if (r.op < 70 || pactCooperation(a, b) < PACT_COOPERATION_WEEKS) {
        return reject(`${progress}。好感达到 60 后，互市期间遵守停战或防御承诺，每周增加合作记录。每次按约参战增加 ${PACT_AID_WEEKS} 周的记录。`);
      }
      return { ok: true, msg: `${progress}。盟约持续 ${IRON_PACT_WEEKS} 周。任一方受到进攻时，另一方应参战，已有条约优先。` };
    }
    if (kind === 'market') {
      const own = citiesOf(a), foreign = citiesOf(b);
      const near = own.some(c => foreign.some(d => GEO.dist(c.tile, d.tile) <= 8 ||
        (c.port && d.port && GEO.dist(c.tile, d.tile) <= 48 && c.seas.some(s => d.seas.includes(s)))));
      if (!near) return reject('两国没有邻近城池，也没有同一海域的港口。');
      if (r.op < 20) return reject(`【${B.name}】要待两国好感满 20，方许互市。`);
      return { ok: true, msg: `两国开放互市，凡 ${weeks(rule.seasons)} 周，每国每周约得钱 ${+(rule.income * 7 / 90).toFixed(2)} 贯。` };
    }
    if (kind === 'truce') {
      if (r.truce > 0) return reject('已经签有停战条约，到期后可再谈。');
      if (r.op < 10 && ((totalPower(a) + 1) / (totalPower(b) + 1) < 1.25 || r.op < -20) && B.warWeary < 30) return reject(`【${B.name}】不愿停战，要等关系好转或对方战况不利。`);
      return { ok: true, msg: `两国约定 ${weeks(rule.seasons)} 周内不互相进攻，双方也不加入针对对方的联盟。违反条约会降低附近国家和对方盟友的好感。` };
    }
    if (allied(a, b)) return reject('双方已经结盟，可以互相支援。');
    if (foe === S.player && (marriageProtects(a) || marriageProtects(b))) {
      const kin = marriageProtects(a) ? F : B;
      return reject(`【${kin.name}】已有宋室姻亲护约，不可立约共防宋。`);
    }
    if (!commonRivals(a, b).includes(foe)) return reject('目标必须是两国共同忌惮的国家，而且已与至少一方交战。');
    if (r.op < 25 || (r.op < 45 && (totalPower(a) + 1) / (totalPower(b) + 1) < 0.45)) return reject(`【${B.name}】暂时不愿支援，可以提高双方好感或增强我方实力。`);
    return { ok: true, msg: `凡 ${weeks(rule.seasons)} 周，若【${fac(foe).name}】向${F.name}或${B.name}兴兵，另一方应约参战。` };
  }
  function signPact(a, b, kind, foe) {
    const terms = pactTerms(a, b, kind, foe);
    if (!terms.ok) return terms;
    const r = getRel(a, b), rule = PACTS[kind];
    (r.pacts ||= {})[kind] = { until: S.T + rule.seasons, ...(kind === 'defense' ? { foe } : {}) };
    r.op = clamp(r.op + 6, -100, 100);
    if (kind === 'iron') liveSupply = null;
    if (kind === 'truce' || kind === 'iron') honorLeagueTruce(a, b);
    meet(a, b, true);
    const msg = kind === 'iron' ? `${fac(a).name}与${fac(b).name}签订长期盟约，有效期 ${IRON_PACT_WEEKS} 周。` :
      `【${fac(a).name}】与【${fac(b).name}】立${rule.name}${kind === 'defense' ? '以防' + fac(foe).name : ''}，为期 ${weeks(rule.seasons)} 周。`;
    if (a === S.player || b === S.player || (fac(S.player).met[a] && fac(S.player).met[b])) log(msg, 'dip');
    return { ok: true, msg };
  }
  function pactIncome(f) {
    let income = 0;
    for (const b of Object.keys(fac(f).met)) {
      const accord = fac(b)?.alive && pact(f, b, 'market');
      if (accord) income += PACTS.market.income * termShare(accord.until);
    }
    return income;
  }
  function defenseCallReady(call) {
    const { ally, enemy, until, answered } = call, p = S.player;
    const active = call.iron ? !!pact(p, ally, 'iron') : pact(p, ally, 'defense')?.foe === enemy;
    return !answered && fac(ally)?.alive && fac(enemy)?.alive && !atWar(p, ally) &&
      atWar(ally, enemy) && !atWar(p, enemy) &&
      (active || (!call.iron && Number.isFinite(until) && coalitionDue(until) && !coalitionDue(until + 1)));
  }
  function defenseObligation(a, enemy, iron = false) {
    const pledges = peacePledges(a, enemy);
    const marriage = enemy === S.player && marriageProtects(a);
    const relationship = getRel(a, enemy);
    const reasons = [...pledges.map(p => p.name), ...(marriage ? ['姻亲护约'] : [])];
    if (iron && relationship.ally && !relationship.coalitionAlly && !reasons.includes(PACTS.iron.name)) reasons.push('同盟');
    if (iron && pact(a, enemy, 'defense')) reasons.push(PACTS.defense.name);
    if (iron && enemy === S.player && mongolCampaign(a) && S.year < DATA.MONGOL_RISE.songWarYear) reasons.push('对宋开战限制');
    const reason = reasons.join('、');
    const breach = pledges.length ? '若另行宣战，须背弃与' + fac(enemy).name + '的' +
      pledges.map(p => `${p.name}（尚余 ${weeks(p.seasons)} 周）`).join('、') +
      '，附近国家和敌方盟友会降低好感' + (a === S.player ? '，围攻我方的风险会提高。' : '。') : '';
    return { reason, breach };
  }
  function logBlockedDefense(a, ally, reason, iron = false) {
    if (a === S.player || ally === S.player || (fac(S.player).met[a] && fac(S.player).met[ally])) {
      log(iron ? `${fac(a).name}有在先的${reason}，无法按长期盟约支援${fac(ally).name}。` :
        `【${fac(a).name}】以${reason}在先，未能赴援【${fac(ally).name}】。`, 'dip');
    }
  }
  function joinPactDefense(a, ally, enemy, iron = false) {
    declareWar(a, enemy, false, true);
    if (!atWar(a, enemy)) {
      if (iron) logBlockedDefense(a, ally, '开战限制', true);
      return false;
    }
    recordPactAid(a, ally);
    if (iron && (a === S.player || ally === S.player || (fac(S.player).met[a] && fac(S.player).met[ally]))) {
      log(`${fac(a).name}按长期盟约参战，支援${fac(ally).name}抵御${fac(enemy).name}。`, 'dip');
    }
    return true;
  }
  function answerDefense(call, agree) {
    if (!defenseCallReady(call)) return;
    const { ally, enemy } = call;
    const p = S.player;
    call.answered = true;
    const { reason } = defenseObligation(p, enemy, call.iron);
    if (reason) { logBlockedDefense(p, ally, reason, call.iron); return; }
    const r = getRel(p, ally);
    if (agree && joinPactDefense(p, ally, enemy, call.iron)) r.op = clamp(r.op + 20, -100, 100);
    else {
      if (agree && call.iron) return;
      if (call.iron) { delete r.pacts.iron; r.ally = false; liveSupply = null; }
      if (r.pacts?.defense?.foe === enemy) delete r.pacts.defense;
      r.op = clamp(r.op - (call.iron ? 50 : 35), -100, 100);
      r.cooperationDays = 0;
      (r.brokenBy ||= {})[p] = true;
      S.flags.broken.push({ f: ally, t: S.T });
      S._playerThreat = null;
      if (call.iron) warOpinions(p, ally, { kind: 'ally' }, 25);
      log(call.iron ? `我方拒绝支援${fac(ally).name}，长期盟约解除。这次拒绝记为违约。` :
        `我朝未援【${fac(ally).name}】，共守约遂废。`, 'dip');
    }
  }
  function vassalLord(f) {
    if (f === S.player || f === 'rebel') return null;
    if (S.rel[relKey(S.player, f)]?.vassal?.lord === S.player) return S.player;
    return S.flags.greatPowers && Object.keys(S.flags.greatPowers).find(lord => lord !== f &&
      S.rel[relKey(lord, f)]?.vassal?.lord === lord) || null;
  }
  function endVassalage(r) {
    r.vassal = null;
    r.ally = false;
    r.trib = null;
    S._playerThreat = null;
  }
  // 从 a 视角的战争分
  function warScore(a, b) { const r = getRel(a, b); return a < b ? r.score : -r.score; }
  function addWarScore(a, b, v) { const r = getRel(a, b); r.score += a < b ? v : -v; }

  function meet(a, b, silent) {
    if (a === b || b === 'rebel') return;
    const A = fac(a), Bf = fac(b);
    if (!A || !Bf || A.met[b]) return;
    A.met[b] = 1; Bf.met[a] = 1;
    if (a === S.player && !silent) log(`遣使与【${Bf.name}】初通音讯。`, 'dip');
  }

  // 某势力的城池是否临近我朝（用于决定天下大事是否提示玩家）
  function nearPlayer(f, range = 10) {
    const mine = citiesOf(S.player);
    if (!mine.length) return false;
    for (const c of S.cities) if (c.f === f) for (const m of mine) if (GEO.dist(c.tile, m.tile) <= range) return true;
    return false;
  }
  function casusBelli(a, b) {
    if (citiesOf(b).some(c => c.origF === a || a === 'song' && DATA.SONG_RECLAIM.has(c.name))) return { kind: 'reclaim', name: '收复故土' };
    const relation = getRel(a, b);
    if (S.T - (relation.struckBy?.[b] ?? -Infinity) <= 4 || relation.brokenBy?.[b]) return { kind: 'provoked', name: '对方先犯' };
    if (Object.values(S.factions).some(F => F.alive && F.id !== a && F.id !== b && F.id !== 'rebel' &&
        (allied(a, F.id) || pact(a, F.id, 'defense')?.foe === b) && atWar(b, F.id))) {
      return { kind: 'ally', name: '援救盟国' };
    }
    return { kind: 'none', name: '没有宣战理由' };
  }
  function landBorders(owned, excluded) {
    const border = new Set();
    for (const c of owned) for (const tile of cityTiles(c)) for (const next of GEO.NBR[tile]) {
      const owner = tileOwner(next);
      if (owner && !excluded.has(owner) && owner !== 'rebel') border.add(owner);
    }
    return border;
  }
  function warOpinions(a, b, cause, penalty) {
    const base = (cause.kind === 'none' ? -8 : 0) - penalty;
    if (!base && cause.kind !== 'reclaim') return;
    const excluded = new Set([a, b]), seats = S.cities.filter(c => excluded.has(c.f));
    const border = base ? landBorders(seats, excluded) : new Set();
    const vicinity = new Set();
    if (base) for (const c of S.cities) {
      if (!c.f || excluded.has(c.f) || border.has(c.f) || vicinity.has(c.f)) continue;
      if (seats.some(seat => GEO.dist(seat.tile, c.tile) <= 15)) vicinity.add(c.f);
    }
    for (const F of Object.values(S.factions)) {
      if (!F.alive || F.rebel || excluded.has(F.id)) continue;
      const ties = getRel(F.id, b);
      const hostile = ties.war || ties.op < -30;
      const delta = hostile ? (cause.kind === 'reclaim' ? 5 : base ? 3 : 0)
        : base * (border.has(F.id) ? 1 : vicinity.has(F.id) ? 0.5 : 0.1) * (allied(F.id, b) ? 2 : 1);
      const opinion = getRel(F.id, a);
      opinion.op = clamp(opinion.op + delta, -100, 100);
    }
  }
  function declareWar(a, b, quiet, answering = false, primaryAttack = !answering) {
    if (b === S.player && mongolCampaign(a) && S.year < DATA.MONGOL_RISE.songWarYear) return;
    if (a === b || atWar(a, b) || (b === S.player && marriageProtects(a))) return;
    liveSupply = null;
    const r = getRel(a, b);
    const cause = casusBelli(a, b), breach = warBreach(a, b);
    if (breach.penalty) {
      (r.brokenBy ||= {})[a] = true;
      if (a === S.player) {
        S.flags.broken.push({ f: b, t: S.T });
        S._playerThreat = null;
      }
    }
    if (a === S.player) S.flags.lastSortie = { kind: cause.kind, t: S.T };
    warOpinions(a, b, cause, breach.penalty);
    if (r.vassal) endVassalage(r);
    r.war = true; r.ally = false; r.truce = 0; r.op = Math.min(r.op, -30); r.score = 0; r.trib = null; r.since = S.T;
    r.cooperationDays = 0;
    delete r.pacts;
    delete r.coalitionAlly;
    delete r.league;
    fac(a).lastWar = S.T;
    // 涉及我朝的宣战另记一笔：电脑之间的战事不应推迟其对我朝起衅的冷却
    if (a === S.player || b === S.player) fac(a).lastMainWar = S.T;
    breakRoutesBetween(a, b);
    if (!quiet) {
      if (b === S.player) log(`【${fac(a).name}】向我朝宣战！`, 'war');
      else if (a === S.player) log(`我朝以「${cause.name}」向【${fac(b).name}】宣战。`, 'war');
      else if (fac(S.player).met[a] && fac(S.player).met[b]) log(`【${fac(a).name}】与【${fac(b).name}】开战。`, 'world', null, nearPlayer(a) || nearPlayer(b));
    }
    if ((!quiet || breach.long) && breach.names.length && (a === S.player || b === S.player || (fac(S.player).met[a] && fac(S.player).met[b]))) {
      log(`${fac(a).name}向${fac(b).name}宣战，违反${breach.names.join('、')}。`, 'dip');
    }
    // 藩属从王师出征；同奉一主的诸国不因敌方旧盟倒戈。
    if (a === S.player || powerState(a)) for (const f in S.factions) {
      if (f !== b && fac(f).alive && vassalLord(f) === a) declareWar(f, b, false, true);
    }
    const lord = vassalLord(a);
    // 盟友参战
    for (const f in S.factions) {
      if (f === a || f === b || !fac(f).alive || f === 'rebel') continue;
      if ((lord && (f === lord || vassalLord(f) === lord)) || vassalLord(f) === a) continue;
      const hasAlliance = getRel(f, b).ally;
      const iron = primaryAttack ? pact(f, b, 'iron') : null;
      if (iron && !atWar(f, a)) {
        const { reason } = defenseObligation(f, a, true);
        if (f === S.player) S.pending.push({ ev: 'defenseCall', ally: b, enemy: a, until: iron.until, iron: true });
        else if (reason) logBlockedDefense(f, b, reason, true);
        else joinPactDefense(f, b, a, true);
        continue;
      }
      const defense = answering ? null : pact(f, b, 'defense');
      const hasDefense = defense?.foe === a;
      if ((!hasAlliance && !hasDefense) || allied(f, a) || atWar(f, a)) continue;
      if (hasDefense) {
        const { reason } = defenseObligation(f, a);
        // 有在先约款时按共守的退援规则办理，即便双方另有盟约。
        if (reason || !hasAlliance) {
          if (f === S.player) S.pending.push({ ev: 'defenseCall', ally: b, enemy: a, until: defense.until });
          else if (reason) logBlockedDefense(f, b, reason);
          else joinPactDefense(f, b, a);
          continue;
        }
      }
      if (!hasAlliance || (a === S.player && getRel(f, b).coalitionAlly)) continue;
      if (f === S.player) EVENTS.offer({ ev: 'allycall', a: f, enemy: a, ally: b, answering }, 'allianceCall');
      else joinPactDefense(f, b, a);
    }
  }
  function leagueOpponent(a, b) {
    const other = a === S.player ? b : b === S.player ? a : null;
    if (!other || !atWar(a, b)) return null;
    const wave = S.flags.leagueWave;
    return leagueMember(other) || (wave?.cool === null && wave.members.includes(other)) ? other : null;
  }
  function peaceTruce(a, b, { separate = false, truce = 24 } = {}) {
    if (a !== S.player && b !== S.player) return 12;
    if (separate) return 24;
    return leagueOpponent(a, b) ? difficultyRules().coalition.waveCool : truce;
  }
  function tributeText(amt, turns) {
    return `每周约 ${+(amt * 7 / 90).toFixed(2)} 贯，共 ${weeks(turns)} 周`;
  }
  function makePeace(a, b, trib, terms) {
    liveSupply = null;
    const r = getRel(a, b), withPlayer = a === S.player || b === S.player;
    const wasAtWar = r.war, leagueFoe = leagueOpponent(a, b);
    r.truce = peaceTruce(a, b, terms);
    r.war = false; r.score = 0; r.op = Math.max(r.op, -10);
    honorLeagueTruce(a, b);
    if (r.marriage) delete r.marriage.peaceBonus;
    r.trib = trib || null; // {from, to, amt, turns}
    fac(a).warWeary = Math.max(0, fac(a).warWeary - 20); fac(b).warWeary = Math.max(0, fac(b).warWeary - 20);
    if (withPlayer) {
      const o = a === S.player ? b : a;
      log(`与【${fac(o).name}】议和` + (trib ? `，${fac(trib.from).name}输贡${tributeText(trib.amt, trib.turns)}。` : '。'), 'dip');
    } else if (fac(S.player).met[a] && fac(S.player).met[b]) log(`【${fac(a).name}】与【${fac(b).name}】议和。`, 'world');
    const { returning, releasing } = peaceCaptives(a, b);
    for (const g of [...returning, ...releasing]) returnCaptive(g);
    const home = a === S.player ? returning : b === S.player ? releasing : [];
    const away = a === S.player ? releasing : b === S.player ? returning : [];
    if (wasAtWar && typeof EVENTS !== 'undefined') EVENTS.erShengPeace(a, b);
    if (home.length) log(`议和后，${home.map(g => g.name).join('、')}归朝。`, 'dip');
    if (away.length) log(`按和约送回${away.map(g => g.name).join('、')}。`, 'dip');
    if (wasAtWar && withPlayer) {
      if (leagueFoe) {
        const entry = S.flags.coalition[leagueFoe] ||= { gifts: [] };
        entry.until = S.T + 8;
        if (leagueMember(leagueFoe)) leaveLeague(leagueFoe, true);
      }
      closeLeagueWave();
    }
  }

  // ---------- 势力强弱 ----------
  function unitLabel(f, type) {
    if (f === 'liuqiu') return DATA.LIUQIU.unitNames[type] || U[type].name;
    return DATA.CULTURE_UNIT_NAME[fac(f)?.culture]?.[type] || U[type].name;
  }
  function unitPower(u, f) { const d = U[u.t], tier = unitTier(f, u.t); return (d.atk * (1 + tier.atk) + d.def * (1 + tier.def)) * u.s / 100; }
  function militaryPower(f) {
    let p = 0;
    for (const a of S.armies) if (a.f === f) for (const u of a.units) p += unitPower(u, f);
    for (const c of S.cities) if (c.f === f) for (const u of c.garrison) p += unitPower(u, f) * 0.8;
    return p;
  }
  function citiesOf(f) { return S.cities.filter(c => c.f === f); }
  function totalPower(f) { const cs = citiesOf(f); return militaryPower(f) + cs.reduce((s, c) => s + c.pop * 3, 0); }
  // 存档中的季数保留两位小数，原本的整日可按 90 日一季还原。
  function coalitionDue(t) { return Math.round(S.T * 90) >= Math.round(t * 90); }
  function termShare(until) { return clamp((Math.round(until * 90) - Math.round(S.T * 90)) / S.scale, 0, 1); }
  function playerThreat() {
    if (S._playerThreat?.turn === S.turn) return S._playerThreat;
    const p = S.player, power = totalPower(p), owned = citiesOf(p);
    const rules = difficultyRules().coalition;
    const rank = 1 + Object.values(S.factions).filter(F => F.alive && F.id !== p && !F.rebel && totalPower(F.id) > power).length;
    const cityCount = Math.max(1, S.cities.filter(c => c.f).length);
    const share = (owned.length + S.cities.filter(c => c.f && vassalLord(c.f) === p).length * DATA.VASSAL.share) / cityCount;
    const recent = owned.filter(c => c.recentCapture?.from && c.recentCapture.from !== 'rebel' &&
      c.recentCapture.from !== p && !coalitionDue(c.recentCapture.t + 8)).length;
    const parts = { share, rank: rank === 1 ? 0.04 : rank <= 3 ? 0.02 : 0,
      speed: recent / cityCount * rules.speedW,
      broken: S.flags.broken.filter(entry => !coalitionDue(entry.t + 20)).length * rules.brokenW };
    const score = parts.share + parts.rank + parts.speed + parts.broken;
    const level = score >= rules.threat + rules.leagueGap ? 3 : score >= rules.threat ? 2 : score >= rules.threat * 0.6 ? 1 : 0;
    const active = level >= 2;
    const border = active ? landBorders(owned, new Set([p])) : new Set();
    return S._playerThreat = { turn: S.turn, power, rank, share, score, active, border, parts, level };
  }
  function coalitionCandidate(f, opinion = Infinity) {
    if (mongolCampaign(f) && S.year < DATA.MONGOL_RISE.songWarYear) return false;
    const p = S.player, F = fac(f);
    if (!F?.alive || F.warWeary >= 70 || vassalLord(f)) return false;
    const r = getRel(f, p);
    if (r.war || r.ally || r.op >= opinion || peacePledges(f, p).length || marriageProtects(f)) return false;
    if (marriageRecent(f, DATA.MARRIAGE.influence) &&
        playerThreat().score < difficultyRules().coalition.threat + DATA.MARRIAGE.threat) return false;
    return greatPowerPhase(f) === 'peak' || Object.values(S.factions).filter(other => other.alive && !other.rebel &&
      other.id !== f && other.id !== p && atWar(f, other.id)).length < 2;
  }
  function leagueMember(f) { return S.flags.league?.members.includes(f) ?? false; }
  function honorLeagueTruce(a, b) {
    const other = a === S.player ? b : b === S.player ? a : null;
    if (other && S.flags.league?.stage === 'ally' && leagueMember(other)) leaveLeague(other);
  }
  function clearLeagueTies(members, leaving) {
    const rules = difficultyRules().coalition;
    for (const [i, a] of members.entries()) for (const b of members.slice(i + 1)) {
      if (leaving && a !== leaving && b !== leaving) continue;
      const r = getRel(a, b);
      if (!r.league) continue;
      delete r.league;
      r.ally = !r.war && fac(a).alive && fac(b).alive && r.op >= rules.allyAt;
      if (!r.ally) delete r.coalitionAlly;
    }
  }
  function bindLeague(a, b) {
    if (atWar(a, b)) makePeace(a, b);
    const r = getRel(a, b);
    if (!r.ally) r.coalitionAlly = true;
    r.ally = r.league = true;
  }
  function dissolveLeague(lostCapital) {
    const league = S.flags.league;
    if (!league) return;
    clearLeagueTies(league.members);
    S.flags.league = null;
    if (lostCapital) S.pending.push({ ev: 'info', title: '盟主丧师，诸国离心',
      text: `我军攻下【${fac(league.leader).name}】都城${lostCapital.name}。联盟瓦解，各国不再联合围攻。` });
  }
  function leaveLeague(f, peace = false) {
    const league = S.flags.league;
    clearLeagueTies(league.members, f);
    league.members = league.members.filter(m => m !== f);
    if (league.members.length < 2) dissolveLeague();
    else if (league.leader === f && (!peace || league.stage !== 'war')) {
      league.leader = league.members.reduce((a, b) => totalPower(a) >= totalPower(b) ? a : b);
    }
  }
  function closeLeagueWave() {
    const wave = S.flags.leagueWave;
    if (wave && wave.cool == null && !wave.members.some(f => fac(f)?.alive && atWar(S.player, f))) {
      wave.cool = S.T + difficultyRules().coalition.waveCool;
      if (S.flags.league) S.flags.league.cool = wave.cool;
    }
  }
  function coalitionTurn() {
    const { coalition: record, league, leagueWave } = S.flags;
    const rules = difficultyRules().coalition;
    S.flags.broken = S.flags.broken.filter(entry => !coalitionDue(entry.t + 20));
    for (const [f, entry] of Object.entries(record)) {
      entry.gifts = recentCoalitionGifts(entry);
      if (entry.asked == null && entry.until == null && !entry.gifts.length) delete record[f];
    }
    closeLeagueWave();
    const threat = playerThreat();
    if (league) {
      if (!fac(league.leader)?.alive ||
          (threat.score < rules.threat - 0.03 && !league.members.some(f => atWar(S.player, f)))) dissolveLeague();
      else if (coalitionReady()) coalitionWar();
      return;
    }
    if (leagueWave && (leagueWave.cool == null || !coalitionDue(leagueWave.cool))) return;
    if (!threat.active || !coalitionDue(rules.warDelay) ||
        S.pending.some(p => p.ev === 'coalitionQuestion')) return;
    // 覆亡之虞足以让态度尚冷淡的邻国重议合纵，明约与厚礼仍有约束。
    const opinion = rules.opinion + (threat.level === 3 ? 25 : 0);
    const candidates = [...threat.border].filter(f => (record[f]?.until == null || coalitionDue(record[f].until)) && coalitionCandidate(f, opinion));
    const powers = new Map(candidates.map(f => [f, totalPower(f)]));
    const ratioEff = rules.ratio * Math.max(rules.ratioFloor, 1 - (threat.score - rules.threat) * rules.ratioSlope);
    for (const [f, entry] of Object.entries(record)) {
      if (entry.until != null && !coalitionDue(entry.until)) continue;
      if (!powers.has(f) || entry.until != null) record[f] = { gifts: entry.gifts };
    }
    if (candidates.length < 2 || [...powers.values()].reduce((sum, power) => sum + power, 0) < threat.power * ratioEff) return;
    const ready = candidates.filter(f => record[f]?.asked != null &&
      coalitionDue(record[f].joinAt ?? record[f].asked + (record[f].ready ? 1 : 2)));
    if (ready.length >= 2) {
      const weight = f => powers.get(f) * (greatPowerPhase(f) === 'peak' ? 1.35 : 1);
      ready.sort((a, b) => weight(b) - weight(a));
      const members = ready.slice(0, rules.waveMax), leader = members[0], delay = threat.level === 3 ? 1 : 2;
      S.flags.league = { leader, members, stage: 'ally', t: S.T + delay, cool: leagueWave?.cool ?? null };
      for (const f of candidates) if (record[f]) record[f] = { gifts: record[f].gifts };
      for (const [i, a] of members.entries()) for (const b of members.slice(i + 1)) bindLeague(a, b);
      S.pending.push({ ev: 'leagueMuster', leader, members: members.slice(), delay });
      return;
    }
    // 诸使换季集议。免约与会盟已有各自的日期，可在周制逐日历检查到期。
    if (!S.newSeason) return;
    const members = candidates.filter(f => record[f]?.asked == null);
    if (!members.length) return;
    for (const f of members) {
      (record[f] ||= { gifts: [] }).asked = S.T;
      meet(S.player, f, true);
    }
    const recent = S.flags.lastSortie;
    const justified = recent && recent.kind !== 'none' && S.T - recent.t <= 4;
    S.pending.push({ ev: 'coalitionQuestion', members, justified: !!justified });
  }
  function recentCoalitionGifts(entry) {
    return (entry?.gifts || []).filter(t => !coalitionDue(t + 40));
  }
  function coalitionGiftTerms(p) {
    const common = playerThreat().level === 3, history = new Set();
    const members = p.members.filter(f => fac(f)?.alive && S.flags.coalition[f]?.asked != null);
    const terms = members.map(f => {
      const gifts = recentCoalitionGifts(S.flags.coalition[f]);
      for (const t of gifts) history.add(t);
      return { f, seasons: common ? 3 : Math.max(2, 8 - 2 * gifts.length), gifts };
    });
    const base = Math.max(40 + 30 * members.length, (fac(S.player).income.gold || 0) * 0.4);
    const mult = difficultyRules().coalition.giftMult;
    return { cost: Math.ceil(base * (1 + 0.6 * history.size) * mult - 1e-9), opinion: common ? 8 : 15, terms };
  }
  function answerCoalition(p, answer) {
    const terms = coalitionGiftTerms(p);
    const F = fac(S.player);
    if (!terms.terms.length) return;
    const gift = answer === 'gift' && F.gold >= terms.cost;
    if (gift) F.gold -= terms.cost;
    else if (answer === 'gift') log('府库的钱不够，未能送出礼物。', 'dip');
    const plus = gift ? terms.opinion : answer === 'explain' && p.justified ? 8 : 0;
    for (const { f, seasons, gifts } of terms.terms) {
      const r = getRel(S.player, f), entry = S.flags.coalition[f];
      r.op = Math.min(100, r.op + plus);
      if (gift) S.flags.coalition[f] = { gifts: [...gifts, S.T], until: S.T + seasons };
      else entry.joinAt = S.T + (answer === 'ignore' ? 1 : 2);
    }
  }
  function coalitionReady() {
    const league = S.flags.league;
    return league?.stage === 'ally' && coalitionDue(league.t) &&
      (league.cool == null || coalitionDue(league.cool));
  }
  function coalitionWar() {
    for (const f of S.flags.league.members.slice()) {
      if (!coalitionCandidate(f)) leaveLeague(f);
      if (!S.flags.league) return;
    }
    const league = S.flags.league;
    league.stage = 'war'; league.t = S.T; league.cool = null;
    S.flags.leagueWave = { members: league.members.slice(), cool: null };
    for (const f of league.members) declareWar(f, S.player, true, true, true);
    log(`合纵共讨：${league.members.map(f => fac(f).name).join('、')}同日出师，犯我疆境。`, 'war');
  }
  function conquestOpinion() {
    const loss = difficultyRules().coalition.dislike;
    for (const f in S.factions) if (f !== S.player && f !== 'rebel' && fac(f).alive) {
      const r = getRel(S.player, f);
      r.op = Math.max(-100, r.op - loss);
    }
  }
  function occupationPressure(c) {
    if (c.f !== S.player || !c.recentCapture || S.T - c.recentCapture.t >= difficultyRules().occupation.seasons) return 0;
    const governor = gen(c.governor), relief = c.reliefT != null && c.reliefT >= c.recentCapture.t && S.T - c.reliefT < 4;
    return (governor ? 0.65 : 1) * (relief ? 0.6 : 1);
  }

  // ---------- 领土 ----------
  function cityRadius(c) { return c.pop >= 14 ? 3 : 2; }
  function assignTerritory(full) {
    const N = GEO.W * GEO.H;
    const best = new Float32Array(N).fill(1e9);
    const owner = new Int32Array(N).fill(-1);
    for (const c of S.cities) {
      const R = cityRadius(c);
      for (const t of GEO.ring(c.tile, R)) {
        if (GEO.isWater(t)) continue;
        let d = GEO.dist(c.tile, t) - c.pop * 0.02;
        if (!full && S.tileCity[t] === c.id) d -= 0.6; // 粘性
        if (t === c.tile) d = -99;
        if (d < best[t]) { best[t] = d; owner[t] = c.id; }
      }
    }
    S.tileCity = owner;
    S._terrVer = (S._terrVer || 0) + 1;
  }
  function tileOwner(t) { const c = S.tileCity[t]; return c >= 0 ? S.cities[c].f : null; }
  function cityAt(t) { const c = S.tileCity[t]; if (c >= 0 && S.cities[c].tile === t) return S.cities[c]; return null; }
  function cityIsEnclave(c) {
    if (!c.f || !S.cities.some(o => o !== c && o.f === c.f)) return false;
    const reached = new Set([c.tile]);
    const pending = [c.tile];
    for (const tile of pending) for (const next of GEO.NBR[tile]) {
      if (reached.has(next) || tileOwner(next) !== c.f || GEO.passRidge(next)) continue;
      if (S.tileCity[next] !== c.id) return false;
      reached.add(next);
      pending.push(next);
    }
    return true;
  }
  function armyAt(t) {
    for (const a of S.armies) if (a.tile === t) return a;
  }
  function supplyMap(f, cache, { ignoreBlockade = false, ignoreRidge = false, ignoreDistance = false } = {}) {
    const key = f + (ignoreBlockade ? ':open' : '') + (ignoreRidge ? ':ridge' : '') + (ignoreDistance ? ':distance' : '');
    if (cache.has(key)) return cache.get(key);
    const range = DATA.NOMAD[fac(f)?.culture] ? 7 : 4;
    const land = new Uint8Array(GEO.terrain.length), sea = new Uint8Array(GEO.terrain.length);
    const blocked = new Map(), blockedTiles = new Uint8Array(GEO.terrain.length);
    const foes = new Set(Object.keys(S.factions).filter(o => atWar(f, o)));
    const landCost = tile => !ignoreDistance && foes.has(tileOwner(tile)) ? 2 : 1;
    const owned = S.cities.filter(c => c.f === f);
    if (!ignoreBlockade) {
      for (const a of S.armies) if (foes.has(a.f)) {
        blocked.set(a.tile, a.f); blockedTiles[a.tile] = 1;
        for (const i of GEO.NBR[a.tile]) if (!blockedTiles[i]) {
          blocked.set(i, a.f); blockedTiles[i] = 1;
        }
      }
      for (const c of S.cities) if (foes.has(c.f) && c.garrison.some(u => u.s > 0)) {
        blocked.set(c.tile, c.f); blockedTiles[c.tile] = 1;
      }
    }
    const landCosts = new Uint8Array(GEO.terrain.length);
    function spread(steps, distance, bySea) {
      // 按余程由多至少展开，使较长的安全绕道可以胜过较近的敌境路。
      const queues = Array.from({ length: steps + 2 }, () => []);
      for (const c of owned) if (!blockedTiles[c.tile] && (!bySea || c.port)) {
        distance[c.tile] = steps + 1;
        queues[steps + 1].push(c.tile);
      }
      for (let remaining = steps + 1; remaining > 1; remaining--) for (const tile of queues[remaining]) {
        if (distance[tile] !== remaining) continue;
        for (const i of GEO.NBR[tile]) {
          // 每步至少用一程，先略过即使取最低耗粮也不能改善的格。
          if (remaining - 1 <= distance[i] || blockedTiles[i]) continue;
          let cost = 1;
          if (bySea) {
            if (GEO.terrain[i] !== T.SEA) continue;
          } else {
            cost = landCosts[i] || (landCosts[i] = !GEO.isWater(i) && (ignoreRidge || !GEO.passRidge(i)) ? landCost(i) : 255);
          }
          const next = remaining - cost;
          if (next <= distance[i]) continue;
          distance[i] = next;
          queues[next].push(i);
        }
      }
    }
    spread(range, land, false);
    spread(6, sea, true);
    const map = { land, sea, blocked, range, landCost };
    cache.set(key, map);
    return map;
  }
  function supplyLastLeg(map, tile) {
    if (GEO.isWater(tile)) return -1;
    const cost = map.landCost(tile);
    // 封锁和险脊截断途经之处，军团可从相邻的安全格接粮。
    return GEO.NBR[tile].find(i => map.land[i] > cost ||
      GEO.terrain[i] === T.SEA && map.sea[i] > cost) ?? -1;
  }
  function supplyReaches(map, tile) {
    return !!(map.land[tile] || map.sea[tile]) || supplyLastLeg(map, tile) >= 0;
  }
  function supplyBlocker(open, blocked, tile) {
    const destination = tile;
    const onWater = GEO.isWater(destination);
    if (!open.land[tile] && !open.sea[tile]) tile = supplyLastLeg(open, tile);
    const land = !!open.land[tile], distance = land ? open.land : open.sea;
    while (tile >= 0) {
      if ((onWater || tile !== destination) && blocked.has(tile)) return blocked.get(tile);
      const next = distance[tile] + (land ? open.landCost(tile) : 1);
      tile = GEO.NBR[tile].find(i => distance[i] === next) ?? -1;
    }
    return null;
  }
  function currentSupply() {
    if (!liveSupply || liveSupply.world !== S || liveSupply.armies !== S.armies || liveSupply.territory !== S.tileCity || liveSupply.turn !== S.turn) {
      liveSupply = { world: S, armies: S.armies, territory: S.tileCity, turn: S.turn, maps: new Map() };
    }
    return liveSupply.maps;
  }
  const hasRations = a => a?.f === 'song' && a.rationsUntil != null && !coalitionDue(a.rationsUntil);
  function supplyStatus(a, describe = false) {
    if (!a || a.frontier != null || cityAt(a.tile)?.f === a.f) return { ok: true };
    if (hasRations(a)) return { ok: true, rations: true };
    const cache = currentSupply(), map = supplyMap(a.f, cache), ok = supplyReaches(map, a.tile);
    if (ok || !describe) return { ok };
    const open = supplyMap(a.f, cache, { ignoreBlockade: true });
    if (!supplyReaches(open, a.tile) && supplyReaches(supplyMap(a.f, cache, { ignoreRidge: true }), a.tile)) {
      return { ok: false, reason: '山路险绝，粮道不通。' };
    }
    const openRoute = supplyReaches(open, a.tile) ? open : supplyMap(a.f, cache, { ignoreBlockade: true, ignoreRidge: true });
    if (supplyReaches(openRoute, a.tile)) {
      const foe = supplyBlocker(openRoute, map.blocked, a.tile);
      if (foe) return { ok: false, reason: `粮道为${fac(foe).name}军所断。` };
      return { ok: false, reason: '山路险绝，粮道不通。' };
    }
    const shortened = supplyMap(a.f, cache, { ignoreBlockade: true, ignoreRidge: true, ignoreDistance: true });
    return { ok: false, reason: supplyReaches(shortened, a.tile) ? '深入敌境，粮道过远。' : '附近无本国州郡。' };
  }
  function supplyForMarch(f) {
    const cache = routeSupply || currentSupply();
    return (tile, a) => hasRations(a) || cityAt(tile)?.f === f || supplyReaches(cache.get(f) || supplyMap(f, cache), tile);
  }
  function supplyChoke(a, enemy, supplied) {
    if (hasRations(enemy)) return null;
    const map = supplyMap(enemy.f, routeSupply || currentSupply());
    if (map.land[enemy.tile] > map.range - 1 || !supplyReaches(map, enemy.tile)) return null;
    const approaches = GEO.NBR[enemy.tile].filter(i => map.land[i] > 1 && map.land[i] > map.land[enemy.tile]);
    if (!approaches.length) return null;
    let best = null, bestScore = 0;
    for (const i of GEO.ring(enemy.tile, 2)) {
      if (i === enemy.tile || GEO.isWater(i) || cityAt(i) || armyAt(i) || !canEnter(a.f, i, a) || !supplied(i)) continue;
      const cut = approaches.filter(j => j === i || GEO.NBR[i].includes(j)).length;
      const score = cut * 3 - GEO.dist(a.tile, i);
      if (cut && score > bestScore) { best = i; bestScore = score; }
    }
    return best;
  }
  const supplyLossFactor = f => f === S.player ? difficultyRules().supplyLoss : 1;
  const supplyPenalty = a => a?.supplySince != null && coalitionDue(a.supplySince + E()) && !supplyStatus(a).ok
    ? 1 - .08 * supplyLossFactor(a.f) : 1;
  function classifySupplies() {
    if (S._supplyTurn === S.turn) return;
    S._supplyTurn = S.turn;
    const stamp = typeof performance === 'undefined' ? 0 : performance.now();
    liveSupply = null;
    routeSupply = currentSupply();
    for (const a of S.armies) {
      if (supplyStatus(a).ok) a.supplySince = null;
      else if (a.supplySince == null) {
        a.supplySince = S.T;
        if (a.f === S.player) log(`${armyName(a)}粮道不通，本周还有存粮。`, 'mil', a.tile);
      }
    }
    S._supplyMs = typeof performance === 'undefined' ? 0 : performance.now() - stamp;
  }
  let ctCache = new Map(), ctState, ctVer = -1;
  function cityTiles(c) {
    if (ctState !== S || ctVer !== S._terrVer) { ctCache = new Map(); ctState = S; ctVer = S._terrVer; }
    let out = ctCache.get(c.id);
    if (out) return out;
    out = [];
    for (const t of GEO.ring(c.tile, 3)) if (S.tileCity[t] === c.id) out.push(t);
    ctCache.set(c.id, out);
    return out;
  }

  // ---------- 城市产出 ----------
  function tileYield(t) {
    const tr = TERR[GEO.terrain[t]];
    let food = tr.food, prod = tr.prod, gold = tr.gold;
    if (GEO.river[t]) { food += 1; gold += 1; }
    const r = GEO.resource[t];
    if (r === '马' || r === '铁') prod += 1;
    else if (r === '茶' || r === '丝' || r === '瓷' || r === '香料') gold += 2;
    else if (r === '盐' || r === '毛皮') gold += 1;
    else if (r === '鱼') food += 2;
    return { food, prod, gold };
  }
  function hasTech(f, t) { return !!fac(f).techs[t]; }

  // ---------- 科技与建筑效果（数据驱动） ----------
  // 新条目在 DATA.TECHS[id].eff / DATA.BUILDINGS[id].eff 里写效果；旧条目没写 eff 时用下面的默认表。
  // 字段说明见 AGENTS.md「科技与建筑效果」。
  const LEGACY_TECH = {
    zhanchengdao: { foodPct: 0.1 }, nongshu: { foodPct: 0.1, growth: 0.2 }, mianfang: { goldPct: 0.1 },
    yinshua: { sciPct: 0.2 }, lixue: { sciPct: 0.1, happy: 5 }, chengfang: { wallPct: 0.5 },
    paoche: { siegePct: 0.5 }, huochong: { unit: { fire: 0.4 } }, shenbigong: { unit: { bow: 0.25 } },
    lianbing: { morale: 3 }, wujing: { unit: { all: 0.1 } }, kejugaige: { keju: 1 }, caoyun: { supply: 0.25 },
    yichuan: { landMP: 1 }, honglu: { diplo: 1 }, shuishi: { seaMP: 2, unit: { navy: 0.4 } },
    yuanyang: { tradePct: 0.5, tradeSlot: 1, tradeRange: true },
  };
  const LEGACY_BLD = {
    walls: { wall: 40 }, farm: { food: 3, riverFood: 2 }, granary: { food: 2, happy: 5, noFamine: true },
    market: { goldPct: 0.325 }, shibosi: { gold: 3.9, tradeSlot: 1 }, smithy: { prod: 3, iron: 1 },
    academy: { sci: 3, happy: 2, keju: 1 }, barracks: { recruitCost: 0.25 }, temple: { happy: 8 },
    dock: { dock: true }, stable: { horse: 2 }, workshop: { gold: 4, tradePct: 0.2 },
  };
  function techEff(id) { const t = DATA.TECHS[id]; return (t && t.eff) || LEGACY_TECH[id] || {}; }
  function bldEff(id) { const b = DATA.BUILDINGS[id]; return FACILITIES[id]?.[0][3] || b?.eff || LEGACY_BLD[id] || {}; }
  function mergeEff(out, e) {
    for (const k in e) {
      const v = e[k];
      if (typeof v === 'number') out[k] = (out[k] || 0) + v;
      else if (typeof v === 'boolean') out[k] = out[k] || v;
      else if (v && typeof v === 'object') { const o = out[k] || (out[k] = {}); for (const j in v) o[j] = (o[j] || 0) + v[j]; }
    }
    return out;
  }
  // 势力科技效果汇总（缓存在 F._fx，下划线字段不入存档）
  function techFx(f) {
    const F = fac(f); if (!F) return {};
    const ids = Object.keys(F.techs), key = ids.length;
    if (F._fx && F._fx.k === key) return F._fx.v;
    const v = {}; for (const id of ids) if (F.techs[id]) mergeEff(v, techEff(id));
    if (!v.unit) v.unit = {};
    F._fx = { k: key, v };
    return v;
  }
  // 城池建筑效果汇总（缓存在 c._bfx）
  function bldFx(c) {
    const bd = c.buildings, works = Object.keys(c.works || {});
    const key = Object.keys(bd).filter(k => bd[k]).map(k => k + '=' + bd[k]).join(',') + '|' + works.join(',');
    if (c._bfx && c._bfx.k === key) return c._bfx.v;
    const v = {}; for (const id in bd) if (bd[id]) mergeEff(v, FACILITIES[id]?.[bd[id] - 1]?.[3] || bldEff(id));
    for (const id of works) if (DATA.GREAT_WORKS[id]) mergeEff(v, DATA.GREAT_WORKS[id].eff);
    c._bfx = { k: key, v };
    return v;
  }
  function cityTier(c) { return TIERS[c.tier]; }
  function buildingCount(c) {
    let count = 0;
    for (const id in c.buildings) if (c.buildings[id] && Object.hasOwn(c.buildings, id)) count++;
    return count;
  }
  function buildingFull(c) {
    const limit = cityTier(c).buildings;
    if (!Number.isFinite(limit)) return false;
    let count = Object.keys(c.buildings).filter(id => c.buildings[id] && !FACILITIES[id]).length;
    if (count >= limit) return true;
    for (const q of c.queue) if (q.kind === 'b' && !FACILITIES[q.id] && ++count >= limit) return true;
    return false;
  }
  function initCityTier(c) {
    if (c.cap) c.tier = 3;
    else if (!Number.isInteger(c.tier) || c.tier < 0 || c.tier > 2) {
      const buildings = buildingCount(c);
      const reserved = buildings + c.queue.filter(q => q.kind === 'b').length;
      c.tier = 0;
      // 已达到升等门槛、或旧城规模已抵下一级可容纳的上限，径授较高一等。
      for (let i = 1; i <= 2; i++) {
        const prev = TIERS[i - 1], next = TIERS[i].upgrade;
        if ((c.pop >= next.pop && buildings >= next.buildings) ||
            c.pop >= prev.pop || reserved >= prev.buildings) c.tier = i;
      }
    }
    c.role = c.tier > 0 && Object.hasOwn(ROLES, c.role) ? c.role : null;
    c.roleT = c.role && Number.isFinite(c.roleT) ? c.roleT : null;
  }
  function setCapital(c) {
    const F = fac(c.f), previous = city(F.capital);
    const before = cityTier(c).name;
    if (previous && previous !== c && previous.cap && previous.f === c.f) {
      previous.cap = false;
      previous.tier = 2;
      previous.wall = Math.min(previous.wall, maxWall(previous));
    }
    F.capital = c.id;
    c.cap = true;
    c.tier = 3;
    c.queue = c.queue.filter(q => q.kind !== 'tier');
    if (c !== previous && c.f === S.player) {
      log(cityPromotionText(c.name, before, c.tier) + '。', 'eco', c.tile);
      S.pending.push({ ev: 'cityPromotion', city: c.id, before, tier: c.tier });
    }
  }
  function loseCityTier(c) {
    c.cap = false;
    c.tier = Math.max(0, c.tier - 1);
    c.role = c.roleT = null;
    c.tierPromotedAt = null;
  }
  function roleTime(c, seasons) {
    return c.roleT == null ? 0 : Math.max(0, Math.round((c.roleT + seasons - S.T) * 90)) / 90;
  }
  function cityRoleFx(c) {
    if (!c.role || c.tier === 0 || (c.roleT != null && roleTime(c, ROLE_CHANGE.delay))) return NO_CITY_ROLE;
    return ROLES[c.role] || NO_CITY_ROLE;
  }
  function setCityRole(cid, id) {
    const c = city(cid);
    if (!c || c.tier === 0 || !Object.hasOwn(ROLES, id) || id === c.role) return false;
    if (c.role) {
      const F = fac(c.f);
      if (roleTime(c, ROLE_CHANGE.cooldown) || F.gold < ROLE_CHANGE.gold) return false;
      F.gold -= ROLE_CHANGE.gold;
      c.roleT = S.T;
    }
    c.role = id;
    c.wall = Math.min(c.wall, maxWall(c));
    return true;
  }
  // 属地列表在划界或换档时重建，旧缓存随列表释放。
  const workTileCache = new WeakMap();
  function workTileYields(c) {
    const owned = cityTiles(c);
    const cached = workTileCache.get(owned);
    if (cached && cached.port === c.port) return cached;
    const tiles = owned.filter(t => t !== c.tile);
    if (c.port) for (const n of GEO.ring(c.tile, 1)) if (GEO.isWater(n)) tiles.push(n);
    const ys = tiles.map(t => tileYield(t)).sort((a, b) => (b.food * 1.3 + b.prod + b.gold * 0.9) - (a.food * 1.3 + a.prod + a.gold * 0.9));
    const result = { port: c.port, center: tileYield(c.tile), yields: ys };
    workTileCache.set(owned, result);
    return result;
  }
  function governorEffects(g) {
    if (!g) return { food: 0, prod: 0, gold: 0, sci: 0, happy: 0, penalty: 0, happyPenalty: 0, unrest: 0 };
    const rank = rankBonus(g), scholar = civil(g), weak = Math.max(0, 60 - g.zheng), k = scholar ? 1.15 : 1;
    const martialPenalty = !scholar && !versatile(g) ? 0.1 : 0;
    const happyPenalty = weak / 2;
    const teaching = scholar && g.zheng >= 60 ? g.zhi / 40 * Math.min(1, (g.zheng - 60) / 20) + (hasSkill(g, '教化') ? 3 : 0) : 0;
    const b = clamp((g.zheng - 45) / 110, 0, 0.45) * (hasSkill(g, '治世') ? 1.5 : 1) * 0.6;
    return {
      food: (b + (hasSkill(g, '劝农') ? 0.3 : 0)) * k, prod: b * k + rank.admin,
      gold: (b + (hasSkill(g, '理财') ? 0.3 : 0)) * k + rank.tax,
      sci: teaching * (1 + rank.admin),
      happy: ((g.zheng - 50) / 8 + (hasSkill(g, '教化') ? 10 : 0)) * k - happyPenalty + rank.happy,
      penalty: 1 - (1 - Math.min(0.35, weak / 80)) * (1 - martialPenalty), happyPenalty, unrest: weak / 200,
    };
  }
  function cityYield(c, governor = gen(c.governor)) {
    const f = c.f, { center: cy, yields: ys } = workTileYields(c);
    let food = 3, prod = 2, gold = 2, sci = 1 + c.pop * 0.25;
    food += cy.food; prod += cy.prod; gold += cy.gold;
    const n = Math.min(ys.length, c.pop + 1);
    for (let i = 0; i < n; i++) { food += ys[i].food; prod += ys[i].prod; gold += ys[i].gold; }
    gold += c.pop * 0.6;
    if (f === 'song') gold += (2 + c.pop * 0.6) * DATA.STATE_ECONOMY.songTax;
    const bx = bldFx(c), tx = techFx(f);
    food += (bx.food || 0) + (bx.riverFood && GEO.river[c.tile] ? bx.riverFood : 0) + (bx.coastFood && c.port ? bx.coastFood : 0);
    prod += bx.prod || 0; gold += (bx.gold || 0) + (bx.coastGold && c.port ? bx.coastGold : 0); sci += bx.sci || 0;
    gold *= 1 + (bx.goldPct || 0);
    food *= 1 + (bx.foodPct || 0); prod *= 1 + (bx.prodPct || 0); sci *= 1 + (bx.sciPct || 0);
    let fm = (f === 'liuqiu' ? DATA.LIUQIU.grain : 1) + (tx.foodPct || 0), pm = 1 + (tx.prodPct || 0), gm = 1 + (tx.goldPct || 0), sm = 1 + (tx.sciPct || 0);
    if (f === S.player && typeof COURT !== 'undefined' && S.court) { gm += COURT.bonus('zaixiang') * 0.7 + COURT.bonus('sansi') * 0.5; fm += COURT.bonus('sansi'); sm += COURT.bonus('hanlin') * 1.2; }
    const g = governor, gov = governorEffects(g);
    fm += gov.food; pm += gov.prod; gm += gov.gold; sci += gov.sci;
    const lm = clamp(0.45 + c.loyalty / 110, 0.5, 1.15);
    const tier = cityTier(c), role = cityRoleFx(c);
    const tierMul = (1 + tier.yieldPct) * (g ? 1 - gov.penalty : 1 + (tier.vacantPct || 0));
    const trade = tradeIncome(c) * (1 - gov.penalty);
    const borderTrade = c.buildings.quechang && borderMarketOpen(c) ? DATA.STATE_ECONOMY.borderMarketGold : 0;
    const foodFactor = fm * tierMul * (1 + (role.foodPct || 0));
    const granaryFood = (FACILITIES.granary[(c.buildings.granary || 0) - 1]?.[3].food || 0) *
      (1 + (bx.foodPct || 0)) * foodFactor;
    const res = {
      food: Math.round(food * foodFactor - granaryFood), granaryFood,
      prod: Math.round(prod * pm * lm * tierMul * (1 + (role.prodPct || 0))),
      gold: Math.round(gold * gm * lm * tierMul * (1 + (role.goldPct || 0)) + trade + borderTrade),
      sci: Math.round(sci * sm * lm * tierMul * (1 + (role.sciPct || 0)) * 10) / 10,
      trade: Math.round(trade),
    };
    if (f !== S.player && f !== 'rebel') {
      const k = difficultyRules().aiYield;
      res.prod = Math.round(res.prod * k); res.gold = Math.round(res.gold * k);
    }
    const rise = greatPowerStrength(f);
    if (rise) for (const key of ['food', 'prod', 'gold']) res[key] = Math.round(res[key] * (1 + (DATA.GREAT_POWERS[f].bonuses[key] - 1) * rise));
    const occupation = occupationPressure(c);
    if (occupation) {
      const multiplier = 1 - difficultyRules().occupation.production * occupation;
      res.food = Math.round(res.food * multiplier);
      res.prod = Math.round(res.prod * multiplier);
      res.gold = Math.round(res.gold * multiplier);
      res.sci = Math.round(res.sci * multiplier * 10) / 10;
    }
    if (rise) res.granaryFood *= 1 + (DATA.GREAT_POWERS[f].bonuses.food - 1) * rise;
    if (occupation) res.granaryFood *= 1 - difficultyRules().occupation.production * occupation;
    res.food += res.granaryFood;
    res.foodNeed = Math.round(c.pop * 1.6);
    res.granaryIntake = (Math.max(0, res.food - res.foodNeed) - Math.max(0, res.food - res.granaryFood - res.foodNeed)) * .3;
    return res;
  }
  function loyaltyTarget(c, governor = gen(c.governor)) {
    const F = fac(c.f);
    let t = 58;
    t += (bldFx(c).happy || 0) + (techFx(c.f).happy || 0);
    t += cityRoleFx(c).happy || 0;
    t += governorEffects(governor).happy;
    t += Math.min(10, luxuryCount(c.f) * 2);
    t -= Math.min(20, F.warWeary / 8);
    t -= c.unrest;
    if (c.pop > 12) t -= (c.pop - 12) * 1.2;
    if (F.food < 0) t -= 15 * (F.rebel ? 1 : foodStress(F));
    if (F.gold < 0) t -= 10;
    t += Math.min(3, c.garrison.length) * 2;
    if (c.cap) t += 10;
    if (c.culture !== F.culture) t -= 8;
    if (F.id === S.player && S.flags.morale) t += S.flags.morale;
    if (F.id === S.player && S.court && typeof COURT !== 'undefined') t += COURT.bonus('zaixiang') * 25 + (S.court.auth - 50) / 10;
    return clamp(Math.round(t), 0, 100);
  }
  function governorGain(gid, cid) {
    const c = city(cid), g = gen(gid);
    if (!c || !g) return null;
    const before = cityYield(c), after = cityYield(c, g);
    const food = after.food - before.food, prod = after.prod - before.prod, gold = after.gold - before.gold;
    const sci = Math.round((after.sci - before.sci) * 10) / 10;
    const loyalty = loyaltyTarget(c, g) - loyaltyTarget(c);
    return { food, prod, gold, sci, loyalty, score: food + prod + gold + sci + loyalty / 2 };
  }
  const luxCache = {};
  function luxuryCount(f) {
    const ck = luxCache[f];
    if (ck && ck.t === S.turn && ck.v === S._terrVer) return ck.n;
    const n = luxuryCountRaw(f);
    luxCache[f] = { t: S.turn, v: S._terrVer, n };
    return n;
  }
  function luxuryCountRaw(f) {
    const set = new Set();
    for (const c of S.cities) if (c.f === f) for (const t of cityTiles(c)) { const r = GEO.resource[t]; if (r && r !== '马' && r !== '铁' && r !== '鱼') set.add(r); }
    return set.size;
  }
  function strategicIncome(f) {
    let horse = 0, iron = 0;
    for (const c of S.cities) if (c.f === f) {
      for (const t of cityTiles(c)) { const r = GEO.resource[t]; if (r === '马') horse += 0.5; if (r === '铁') iron += 0.5; if (GEO.terrain[t] === T.STEPPE) horse += 0.08; }
      const bx = bldFx(c); horse += bx.horse || 0; iron += bx.iron || 0;
    }
    horse += DATA.NOMAD[fac(f).culture] ? 2 : 1;
    { const tx = techFx(f); horse += tx.horse || 0; iron += tx.iron || 0; }
    if (f === 'song') horse += 2; // 茶马互市
    return { horse: Math.round(horse * 10) / 10, iron: Math.round(iron * 10) / 10 };
  }
  function growthTh(c) {
    return (10 + c.pop * 5) * (1 - Math.min(0.5, techFx(c.f).growth || 0)) * (1 - (cityRoleFx(c).growth || 0));
  }
  function garrisonCap(c) { return 4 + Math.floor(c.pop / 4) + cityTier(c).garrison + (cityRoleFx(c).garrison || 0) + Math.floor(greatPowerBonus(c.f, 'garrison')); }
  function supplyMultiplier(f) { return 1 - Math.min(0.6, techFx(f).supply || 0); }
  function armyUpkeep(a, units = a.units, foodMul = supplyMultiplier(a.f), total = { gold: 0, food: 0 }) {
    const front = typeof COURT !== 'undefined' && COURT.frontArmy(a);
    const fm = foodMul * (hasSkill(gen(a.gen), '运筹') ? 0.5 : 1) * (front ? 1 + 0.1 * termShare(front.until) : 1);
    for (const u of units) {
      const base = DATA.unitBase(u.t);
      total.gold += (['hcav', 'elite', 'fire'].includes(base) ? 2.5 : (['cav', 'hbow', 'navy'].includes(base) ? 2 : 1.5));
      total.food += U[u.t].food * fm;
    }
    return total;
  }
  function maxWall(c) {
    let w = 10 + c.pop * 2;
    w += bldFx(c).wall || 0;
    if (c.f) w *= 1 + (techFx(c.f).wallPct || 0);
    w += cityTier(c).wall + (cityRoleFx(c).wall || 0);
    if (c.cap && c.f === S.player && S.court && typeof COURT !== 'undefined') w *= 1 + COURT.bonus('dianqian') * 1.5;
    return Math.round(w);
  }

  // ---------- 海贸 ----------
  function officeBonus(f, office) {
    return f === S.player && S.court && typeof COURT !== 'undefined' ? COURT.bonus(office) : 0;
  }
  function hasOffice(f, office) {
    return f === S.player && S.court && typeof COURT !== 'undefined' && !!COURT.holder(office);
  }
  function baseTradeSlots(c) {
    const n = bldFx(c).tradeSlot || 0;
    return n ? n + (techFx(c.f).tradeSlot || 0) : 0;
  }
  function tradeSlots(c) {
    const n = baseTradeSlots(c);
    if (!n || !hasOffice(c.f, 'shibo')) return n;
    const extra = S.cities.find(o => o.f === c.f && o.trade.length && o.trade.length > baseTradeSlots(o));
    return n + Number(!extra || extra === c);
  }
  function routeValue(a, b) {
    const d = GEO.dist(a.tile, b.tile);
    let v = 3 + d / 5 + b.pop / 2 + a.pop / 4;
    v *= 1 + (bldFx(a).tradePct || 0);
    v *= 1 + (techFx(a.f).tradePct || 0);
    v *= 1 + (cityRoleFx(a).tradePct || 0);
    v *= 1 + officeBonus(a.f, 'shibo');
    return Math.round(v);
  }
  function tradeIncome(c) {
    let s = 0;
    const slots = c.trade.length ? tradeSlots(c) : 0;
    for (let i = 0; i < Math.min(c.trade.length, slots); i++) s += routeValue(c, city(c.trade[i]));
    // 他国航线带来的收入
    if (c._inbound) s += Math.min(15, c._inbound);
    return s;
  }
  function routeReason(a, b) {
    if (!a?.port || !b?.port || !fac(a.f)?.alive || !fac(b.f)?.alive) return '请选择两座有归属的港口';
    if (a.f === b.f) return '两个港口属于同一国，无需开通互市航线';
    if (b.f === 'rebel' || atWar(a.f, b.f)) return '正在交战的国家不能通商';
    if (!fac(a.f).met[b.f]) return '两国还未建立外交往来';
    if (a.trade.includes(b.id)) return '此海路早已通航';
    if (!a.seas.some(s => b.seas.includes(s))) return '两港不在同一海域';
    if (!techFx(a.f).tradeRange && GEO.dist(a.tile, b.tile) > 48) return '航线超过 48 程，必须先研究远洋';
    return '';
  }
  function canRoute(a, b) { return !routeReason(a, b); }
  function routeTargets(a) { return S.cities.filter(b => canRoute(a, b)).sort((x, y) => routeValue(a, y) - routeValue(a, x)); }
  function openRoute(aid, bid) {
    const a = city(aid), b = city(bid);
    const reason = routeReason(a, b);
    if (reason) return { ok: false, msg: reason };
    const slots = tradeSlots(a);
    if (a.trade.length >= slots) return { ok: false, msg: slots ? `海路已满（${a.trade.length}/${slots} 条）` : '这座港口没有可开通的航线' };
    a.trade.push(bid);
    getRel(a.f, b.f).op += 5;
    if (a.f === S.player) log(`${a.name}市舶司开辟至【${fac(b.f).name}】${b.name}的海路。`, 'eco');
    if (b.f === S.player) log(`【${fac(a.f).name}】商船自${a.name}抵达${b.name}，互市开通。`, 'eco');
    return { ok: true, msg: '海路已通' };
  }
  function breakRoutesBetween(fa, fb) {
    for (const c of S.cities) {
      if (c.f !== fa && c.f !== fb) continue;
      c.trade = c.trade.filter(t => { const o = city(t).f; return !((c.f === fa && o === fb) || (c.f === fb && o === fa)); });
    }
  }
  function computeInbound() {
    for (const c of S.cities) c._inbound = 0;
    for (const c of S.cities) if (c.trade.length) {
      const slots = tradeSlots(c);
      for (let i = 0; i < Math.min(c.trade.length, slots); i++) {
        const b = city(c.trade[i]);
        b._inbound += Math.round(routeValue(c, b) * 0.5);
      }
    }
  }

  // ---------- 生产 ----------
  function borderMarketOpen(c) {
    return cityTiles(c).some(t => GEO.NBR[t].some(n => {
      const f = tileOwner(n);
      if (!f || f === c.f || f === 'rebel') return false;
      const rel = S.rel[relKey(c.f, f)];
      return !!rel && !rel.war && rel.truce > 0;
    }));
  }
  function horseDistrict(c) {
    return GEO.lonlatOf(GEO.colOf(c.tile), GEO.rowOf(c.tile))[1] >= 33 ||
      GEO.ring(c.tile, 2).some(t => GEO.resource[t] === '马');
  }
  function facilityHere(c, id) {
    if (id === 'stable') return horseDistrict(c);
    if (id === 'waterFort') return c.port || !!GEO.river[c.tile];
    return id !== 'shibosi' || c.port;
  }
  function fundShortfalls(F, gold, food) {
    const short = [];
    if (gold > 0 && F.gold < gold) short.push('钱还差 ' + Math.ceil(gold - F.gold) + ' 贯');
    if (food > 0 && F.food < food) short.push('粮还差 ' + Math.ceil(food - F.food) + ' 石');
    return short;
  }
  function buildingInfo(c, id, full = buildingFull(c)) {
    const b = B[id], rows = FACILITIES[id], level = (c.buildings[id] || 0) + 1;
    const row = rows?.[level - 1], [gold, food, weeks, , desc] = row || [0, 0, 0];
    if (level > (rows?.length || 1)) return { level, done: true };
    const details = { level, gold, food, weeks, desc: desc || b.desc };
    const queued = c.queue.some(q => q.kind === 'b' && q.id === id);
    if (queued) return { ...details, blocked: '正在营造' };
    if (!facilityHere(c, id) || b.coastal && !c.port || b.river && !GEO.river[c.tile] ||
        b.only && ![].concat(b.only).includes(c.f) || b.capital && !c.cap) return { ...details, unavailable: true };
    if (!row && full) return { ...details, noSpace: true };
    if (b.tech && !hasTech(c.f, b.tech)) return { ...details, blocked: '需要研究' + TECH[b.tech].name };
    if (b.minPop && c.pop < b.minPop) return { ...details, blocked: '户口至少 ' + b.minPop + ' 万' };
    if (b.needB && ![].concat(b.needB).every(x => c.buildings[x])) return { ...details, blocked: '需要' + [].concat(b.needB).map(x => B[x].name).join('、') };
    if (id === 'quechang' && !borderMarketOpen(c)) return { ...details, blocked: '需要与和约国接壤' };
    return { ...details, cost: weeks ? 0 : buildingCost(c, id), reason: fundShortfalls(fac(c.f), gold, food).join('，') };
  }
  function buildOptions(c, includeUnaffordable = false) {
    const full = buildingFull(c);
    return Object.keys(B).filter(id => {
      const item = buildingInfo(c, id, full);
      return Object.hasOwn(item, 'reason') && (includeUnaffordable || !item.reason);
    });
  }
  function constructionState(c) {
    const full = buildingFull(c);
    const entries = Object.keys(B).map(id => buildingInfo(c, id, full));
    const availableWorks = workOptions(c);
    const buildings = Object.keys(B).filter((id, i) => entries[i].reason === '');
    const works = availableWorks.filter(id => fac(c.f).gold >= DATA.GREAT_WORKS[id].gold);
    const complete = !c.queue.some(q => ['b', 'work'].includes(q.kind)) && !availableWorks.length &&
      entries.every(x => x.done || x.unavailable || x.noSpace);
    return { ready: buildings.length > 0 || works.length > 0, complete, buildings, works };
  }
  function needsConstruction(c) { return !c.queue.length && constructionState(c).ready; }
  function cavalryType(id) { return !!U[id]?.horse; }
  function horseRequirement(c, id) { return cavalryType(id) && !c.buildings.stable; }
  function unitTier(f, id) {
    return STUDY.tiers[(S?.factions[f]?.unitTiers?.[DATA.unitBase(id)] || 1) - 1] || STUDY.tiers[0];
  }
  function factionFacility(f, effect) {
    let best = 0;
    for (const c of S.cities) if (c.f === f) best = Math.max(best, bldFx(c)[effect] || 0);
    return best;
  }
  function studyFacilities(id, tier, cities) {
    const required = [];
    if (tier >= 3) required.push(['arsenal', '军器监']);
    if (cavalryType(id)) required.push(['stable', '马监']);
    return required.map(([key, name]) => ({ key, name, ready: cities.some(c => c.buildings[key]) }));
  }
  function unitStudyPrice(f, id, tier, automatic, discount) {
    const [money, grain, weeks] = STUDY.costs[id][tier - 2];
    const price = (1 - discount) * (automatic && f !== S.player ? STUDY.aiPrice[S.difficulty] : 1);
    return { gold: Math.ceil(money * price - 1e-9), food: Math.ceil(grain * price - 1e-9), weeks };
  }
  function studyRefund(F, id, order) {
    // 旧订单未保存实付款，按当时可享受的最高设施折扣估算，避免退多。
    const paid = order.paid || unitStudyPrice(F.id, id, order.tier, F.id !== S.player, FACILITIES.arsenal.at(-1)[3].drillDiscount);
    return { gold: paid.gold / 2, food: paid.food / 2 };
  }
  function unitStudyInfo(f, id, automatic = false) {
    const F = fac(f), rows = STUDY.costs[id];
    if (!F?.alive || !rows || F.rebel) return null;
    const current = F.unitTiers?.[id] || 1, next = current + 1;
    const order = F.unitStudies?.[id];
    if (current >= STUDY.tiers.length && !order) return { current, done: true };
    const facilities = studyFacilities(id, order?.tier || next, citiesOf(f));
    const lacks = facilities.filter(x => !x.ready).map(x => x.name);
    if (order) return { current, next: order.tier, order, facilities, lacks, refund: studyRefund(F, id, order) };
    const discount = factionFacility(f, 'drillDiscount');
    const { gold, food, weeks } = unitStudyPrice(f, id, next, automatic, discount);
    const reasons = [];
    if (id === 'elite' && f !== 'song') reasons.push('只有南宋可以训练背嵬军');
    if (U[id].nomad && !DATA.NOMAD[F.culture]) reasons.push('只有游牧势力可以训练弓骑');
    if (U[id].tech && !hasTech(f, U[id].tech)) reasons.push('需要研究' + TECH[U[id].tech].name);
    if (lacks.length) reasons.push('缺少' + lacks.join('、'));
    reasons.push(...fundShortfalls(F, gold, food));
    return { current, next, gold, food, weeks, discount, facilities, lacks, reason: reasons.join('，') };
  }
  function startUnitStudy(f, id, automatic = false) {
    if (f !== S.player && !automatic) return false;
    const F = fac(f), info = unitStudyInfo(f, id, automatic);
    if (!info || info.reason !== '') return false;
    F.gold -= info.gold;
    F.food -= info.food;
    (F.unitStudies ||= {})[id] = { tier: info.next, left: info.weeks, paid: { gold: info.gold, food: info.food } };
    if (!automatic) emit('change');
    return true;
  }
  function cancelUnitStudy(f, id, automatic = false) {
    const F = fac(f), order = F?.unitStudies?.[id];
    if (!order || !STUDY.costs[id] || f !== S.player && !automatic) return false;
    const refund = studyRefund(F, id, order);
    F.gold += refund.gold;
    F.food += refund.food;
    delete F.unitStudies[id];
    if (!automatic) emit('change');
    return refund;
  }
  function completeUnitStudies(F, grainPaused = false) {
    const orders = Object.entries(F.unitStudies || {});
    if (!orders.length) return;
    const cities = citiesOf(F.id);
    for (const [id, order] of orders) {
      const lacks = studyFacilities(id, order.tier, cities).filter(x => !x.ready);
      if (lacks.length) {
        order.pausedWeeks = (order.pausedWeeks || 0) + 1;
        const rebuilding = lacks.every(({ key }) =>
          cities.some(c => c.queue.some(q => q.kind === 'b' && q.id === key)));
        if (F.id !== S.player && order.pausedWeeks >= (rebuilding ? 16 : 8)) cancelUnitStudy(F.id, id, true);
        continue;
      }
      delete order.pausedWeeks;
      if (grainPaused) continue;
      if (--order.left > 0) continue;
      (F.unitTiers ||= {})[id] = order.tier;
      delete F.unitStudies[id];
      if (F.id === S.player) log(`${U[id].name}训练完成，升为${unitTier(F.id, id).name}。`, 'mil');
    }
  }
  function unitOptions(c) {
    const out = [];
    const F = fac(c.f);
    for (const id in U) {
      const u = U[id];
      if (u.home && (c.origF ?? c.f) !== u.home && !(id === 'mongol_keshig' && mongolCampaign(c.f)) &&
          !(u.home === c.f && greatPowerStrength(c.f) > 0 && DATA.GREAT_POWERS[c.f].foreignRecruit)) continue;
      if (u.tech && !hasTech(c.f, u.tech)) continue;
      if (id === 'elite' || u.upgradeOnly || (u.only && c.f !== u.only)) continue;
      if (u.nomad && !DATA.NOMAD[F.culture]) continue;
      if (u.needDock && !bldFx(c).dock) continue;
      if (horseRequirement(c, id)) continue;
      out.push(id);
    }
    return out;
  }
  function unitCost(c, id) {
    const u = U[id];
    let prod = u.prod;
    { const rc = Math.min(0.6, (bldFx(c).recruitCost || 0) + (cityRoleFx(c).recruitCost || 0)); if (rc) prod = Math.round(prod * (1 - rc)); }
    if (c.f === S.player && typeof COURT !== 'undefined' && S.court) prod = Math.round(prod * (1 - COURT.bonus('shumi')));
    return { prod, gold: Math.ceil(u.gold), man: u.man, horse: (u.horse || 0), iron: (u.iron || 0) };
  }
  function canAffordUnit(c, id) {
    const F = fac(c.f), k = unitCost(c, id);
    return F.gold >= k.gold && F.man >= k.man && F.horse >= k.horse && F.iron >= k.iron && c.pop >= 2;
  }
  function queueUnit(cid, id) {
    const c = city(cid), F = fac(c.f);
    if (!unitOptions(c).includes(id)) return false;
    if (!canAffordUnit(c, id)) return false;
    const k = unitCost(c, id);
    F.gold -= k.gold; F.man -= k.man; F.horse -= k.horse; F.iron -= k.iron;
    c.queue.push({ kind: 'u', id, prog: 0, cost: k.prod, paid: k });
    return true;
  }
  function queueUnits(cid, id, count) {
    const c = city(cid);
    if (!c || c.f !== S.player || !Number.isInteger(count) || count < 1 || count > 5 || !unitOptions(c).includes(id)) return 0;
    let queued = 0;
    while (queued < count && queueUnit(cid, id)) queued++;
    return queued;
  }
  function eliteOrder(a, requireStable = true) {
    const c = a && cityAt(a.tile), g = a && gen(a.gen);
    if (!c || c.f !== 'song' || a.f !== c.f) return { reason: '军团必须驻扎在南宋控制的城池' };
    const missing = [];
    if (!c.buildings.barracks) missing.push('本城缺少军营');
    if (requireStable && horseRequirement(c, 'elite')) missing.push('本城缺少马监');
    if (!g) missing.push('军团需要任命主将');
    const kin = g?.hist && DATA.YUE_GUARD.has(g.name);
    if (!kin && !hasTech(c.f, 'beiwei')) missing.push('需要岳家军主将，或研究背嵬法');
    if (missing.length) return { reason: missing.join('，') };
    const k = unitCost(c, 'elite');
    if (!kin) for (const key of Object.keys(k)) k[key] = Math.ceil(k[key] * 1.3);
    return { c, k };
  }
  function eliteInfo(a) {
    const info = eliteOrder(a);
    if (info.reason) return info;
    const { c, k } = info, F = fac(c.f), booked = c.queue.filter(q => q.kind === 'elite' && q.army === a.id).length;
    const refitted = c.queue.filter(q => q.kind === 'change' && q.id === 'elite' && q.army === a.id).length;
    if (a.units.filter(u => eliteUnit(u.t)).length + booked + refitted >= 3) return { ...info, reason: '本军已有三营背嵬或已募足' };
    if (a.units.length + booked >= armyCap(a)) return { ...info, reason: '军团编制已满' };
    if (c.pop < 2 || ['gold', 'man', 'horse', 'iron'].some(key => F[key] < k[key])) return { ...info, reason: '户口或钱粮军资不足' };
    return info;
  }
  function eliteUnit(type) { return DATA.unitBase(type) === 'elite'; }
  function guardRefitReady(owner) {
    const g = owner?.units && gen(owner.gen);
    return !!(g && owner.f === 'song' && hasTech('song', 'beiwei') && (versatile(g) || g.hist && DATA.YUE_GUARD.has(g.name)));
  }
  function remainingElite(a) {
    const orders = cityAt(a.tile)?.queue.filter(q => ['elite', 'change'].includes(q.kind) && q.id === 'elite' && q.army === a.id).length || 0;
    return 3 - orders - a.units.filter(u => eliteUnit(u.t)).length;
  }
  function queueElite(aid) {
    const a = army(aid), info = eliteInfo(a);
    if (info.reason) return false;
    const { c, k } = info, F = fac(c.f);
    for (const key of ['gold', 'man', 'horse', 'iron']) F[key] -= k[key];
    c.queue.push({ kind: 'elite', id: 'elite', army: aid, prog: 0, cost: k.prod, paid: k });
    return true;
  }
  function trainingArmy(a) { return a.units.some(u => u.training != null); }
  function upgradeInfo(owner, index, automated = false) {
    const u = checkedUnits(owner, automated)?.[index], id = DATA.UPGRADES[u?.t];
    if (!u || !id) return { msg: '这支兵营没有可换的装备' };
    if (u.training != null) return { id, msg: '此营正在换装' };
    const c = owner.units ? cityAt(owner.tile) : owner;
    if (!c || c.f !== owner.f || !c.buildings.barracks) return { id, msg: '必须驻扎在本国有军营的城池' };
    if (horseRequirement(c, id)) return { id, msg: '本城需要建成马监' };
    if (owner.battleTurn === S.turn || enemyAdjacent(c.tile, c.f)) return { id, msg: '临敌不及换装' };
    const F = fac(c.f), tech = U[id].tech;
    let next = unitCost(c, id);
    if (id === 'beiwei_guard' && !guardRefitReady(owner)) return { id, msg: '必须研究背嵬法，并由岳家军系或文武兼备的宋朝将领带兵' };
    if (id === 'elite') {
      if (c.f !== 'song') return { id, msg: '背嵬军仅宋可练' };
      const eligible = owner.units ? eliteOrder(owner) : null;
      if (eligible?.reason || (!owner.units && !hasTech(c.f, tech))) return { id, msg: eligible?.reason || '请先研究背嵬法' };
      const ordered = c.queue.filter(q => ['elite', 'change'].includes(q.kind) && q.id === 'elite' && q.army === owner.id).length;
      if (owner.units && owner.units.filter(x => eliteUnit(x.t)).length + ordered >= 3) return { id, msg: '本军背嵬已足三营' };
      next = eligible?.k || Object.fromEntries(Object.entries(next).map(([key, value]) => [key, Math.ceil(value * 1.3)]));
    } else if (!hasTech(c.f, tech)) return { id, msg: '必须先研究' + TECH[tech].name };
    const previous = unitCost(c, u.t);
    const cost = Object.fromEntries(['gold','man','horse','iron'].map(k => [k, Math.ceil(Math.max(0, next[k] - previous[k]) * 1.2)]));
    const work = Math.max(1, next.prod - previous.prod);
    if (Object.keys(cost).some(k => F[k] < cost[k])) return { id, cost, work, msg: '军资未足' };
    return { ok: true, id, cost, work, c, u };
  }
  function queueUpgrade(owner, index, automated = false) {
    const info = upgradeInfo(owner, index, automated);
    if (!info.ok) return info;
    const { c, u, id, cost, work } = info, F = fac(c.f);
    for (const [key, value] of Object.entries(cost)) F[key] -= value;
    const job = S.nextUpgrade++;
    u.training = job;
    c.queue.push({ kind: 'change', id, job, army: owner.units ? owner.id : null, prog: 0, cost: work, paid: cost });
    if (owner.units) { owner.path = []; owner.prog = 0; owner.progTo = null; owner.progFrac = 0; }
    return info;
  }
  function upgradeSubject(c, order) {
    const owner = order.army == null ? c : army(order.army);
    const u = (owner?.units || owner?.garrison)?.find(u => u.training === order.job);
    return { owner, u };
  }
  function queueBuilding(cid, id) {
    const c = city(cid);
    if (!c || !Object.hasOwn(B, id)) return false;
    const info = buildingInfo(c, id);
    if (info.reason !== '') return false;
    const F = fac(c.f);
    F.gold -= info.gold;
    F.food -= info.food;
    c.queue.push({ kind: 'b', id, prog: 0, cost: info.weeks || info.cost, ...(info.weeks ? {
      timed: true, level: info.level, paid: { gold: info.gold, food: info.food },
    } : {}) });
    return true;
  }
  function buildingCost(c, id) { return Math.round(B[id].prod * (1 - (cityRoleFx(c).buildCost || 0)) * (1 - officeBonus(c.f, 'gongbu'))); }
  function workOptions(c) {
    if (c.tier < 2) return [];
    return Object.keys(DATA.GREAT_WORKS).filter(id => !c.works?.[id] && !c.queue.some(q => q.kind === 'work' && q.id === id));
  }
  function workCost(c, id) { return Math.round(DATA.GREAT_WORKS[id].work * (1 - officeBonus(c.f, 'gongbu'))); }
  function queueWork(cid, id) {
    const c = city(cid), work = DATA.GREAT_WORKS[id];
    if (!c || !work || !workOptions(c).includes(id) || fac(c.f).gold < work.gold) return false;
    fac(c.f).gold -= work.gold;
    c.queue.push({ kind: 'work', id, prog: 0, cost: workCost(c, id), paid: work.gold });
    return true;
  }
  function demolishBuilding(cid, id) {
    const c = city(cid);
    if (!c?.buildings[id] || !Object.hasOwn(B, id) || c.queue.some(q => q.kind === 'b' && q.id === id)) return false;
    delete c.buildings[id];
    c.wall = Math.min(c.wall, maxWall(c));
    const slots = tradeSlots(c);
    if (c.trade.length > slots) {
      c.trade.length = slots;
      computeInbound();
    }
    if (c.f === S.player) log(`${c.name}拆去${B[id].name}，腾出一个建筑位置。`, 'eco', c.tile);
    return true;
  }
  function tierGovernor(c, u) { const g = gen(c.governor); return !!g && g.zheng >= (u.governor || 0); }
  const TIER_CHECKS = [
    (c, u) => c.pop >= u.pop,
    (c, u) => buildingCount(c) >= u.buildings,
    tierGovernor,
    (c, u) => !u.need || !!c.buildings[u.need],
    (c, u) => !u.anyOf || u.anyOf.some(b => c.buildings[b]),
  ];
  const hasTierOrder = c => c.queue.some(q => q.kind === 'tier');
  function canUpgradeCity(c) {
    const u = TIERS[c.tier + 1]?.upgrade;
    return !!u && !c.cap && TIER_CHECKS[0](c, u) && tierGovernor(c, u) &&
      TIER_CHECKS[1](c, u) && TIER_CHECKS[3](c, u) && TIER_CHECKS[4](c, u) && !hasTierOrder(c);
  }
  function tierUpgrade(c) {
    const id = c.tier + 1, next = TIERS[id], u = next?.upgrade;
    if (!u || c.cap) return null;
    const needs = [
      [TIER_CHECKS[0](c, u), `户口至少 ${u.pop} 万`],
      [TIER_CHECKS[1](c, u), `已建至少 ${u.buildings} 处`],
      [TIER_CHECKS[2](c, u), u.governor ? `知州政务至少 ${u.governor}` : '已任知州'],
    ];
    if (u.need) needs.push([TIER_CHECKS[3](c, u), `已建${B[u.need].name}`]);
    if (u.anyOf) needs.push([TIER_CHECKS[4](c, u), `已建${u.anyOf.map(b => B[b].name).join('、')}之一`]);
    const queued = hasTierOrder(c);
    return { id, name: next.name, needs, queued, cost: Math.round(u.prod * (1 - officeBonus(c.f, 'gongbu'))), ok: !queued && needs.every(([met]) => met) };
  }
  function queueTier(cid, delegated = false) {
    const c = city(cid);
    if (!c || !canUpgradeCity(c)) return false;
    const id = c.tier + 1;
    c.queue.push({ kind: 'tier', id, prog: 0, cost: tierUpgrade(c).cost, ...(delegated ? { delegated } : {}) });
    return true;
  }
  function dequeue(cid, k) {
    const c = city(cid), q = c.queue[k];
    if (!q) return;
    if (['u', 'elite', 'change'].includes(q.kind)) {
      const F = fac(c.f), uc = q.paid || unitCost(c, q.id);
      for (const key of ['gold','man','horse','iron']) F[key] += uc[key];
    }
    if (q.kind === 'change') {
      const { u } = upgradeSubject(c, q);
      if (u) delete u.training;
    }
    if (q.kind === 'b' && q.paid) for (const key of ['gold', 'food']) {
      fac(c.f)[key] += Math.floor(q.paid[key] * (1 - clamp(q.prog / q.cost, 0, 1)));
    }
    if (q.kind === 'work') fac(c.f).gold += Math.floor(q.paid * (1 - clamp(q.prog / q.cost, 0, 1)));
    c.queue.splice(k, 1);
  }
  // ---------- 用钱之道：捐资助学、赈济、犒军、移民实边 ----------
  // 冷却以 S.T（季）计，与时间单位无关
  const DONATE_RATE = 5; // 每 5 贯折 1 分文教
  function donateInfo(f) {
    const F = fac(f);
    const cap = Math.max(10, Math.round(((F.income && F.income.sci) || 0) * 0.5)); // 每季可捐上限 = 半季文教
    const used = F.don && F.don.y === S.year && F.don.s === S.season ? F.don.v : 0;
    const left = Math.max(0, cap - used);
    return { rate: DONATE_RATE, cap, left, cost: left * DONATE_RATE };
  }
  function donate(f, sci) {
    const F = fac(f), d = donateInfo(f);
    sci = Math.min(Math.floor(sci), d.left, Math.floor(Math.max(0, F.gold) / DONATE_RATE));
    if (sci <= 0) return 0;
    F.gold -= sci * DONATE_RATE; F.sci += sci;
    F.don = { y: S.year, s: S.season, v: d.cap - d.left + sci };
    if (f === S.player) log(`捐资助学 ${sci * DONATE_RATE} 贯，文教 +${sci}。`, 'sci');
    return sci;
  }
  function reliefCost(c) { return Math.round(30 + c.pop * 12); }
  function reliefReady(c) { return !(c.reliefT != null && S.T - c.reliefT < 4); }
  function relief(cid, quiet = false) {
    const c = city(cid), F = fac(c.f), k = reliefCost(c);
    if (!reliefReady(c) || F.gold < k) return false;
    const needed = c.loyalty < 80 || c.unrest >= 10;
    F.gold -= k; c.unrest = Math.max(0, c.unrest - 15); c.reliefT = S.T;
    changeCityLoyalty(c, 15);
    if (c.f === S.player && !quiet) log(`开仓赈济${c.name}，耗钱 ${k} 贯，民心大悦。`, 'eco', c.tile);
    if (needed) governExp(c, 6, '开仓赈济');
    return true;
  }
  function rewardCost(a) { return 20 + a.units.length * 12; }
  function rewardReady(a) { return !(a.rewT != null && S.T - a.rewT < 2); }
  function rewardArmy(aid) {
    const a = army(aid); if (!a) return false;
    const F = fac(a.f), k = rewardCost(a);
    if (!rewardReady(a) || F.gold < k) return false;
    F.gold -= k; a.morale = Math.min(moraleCap(a.f), a.morale + 30); a.rewT = S.T;
    if (a.gen != null) gainExp(a.gen, 15);
    if (a.f === S.player) log(`犒赏${armyName(a)}，耗钱 ${k} 贯，将士欢跃。`, 'mil', a.tile);
    return true;
  }
  function hostReward(f = S.player, execute = false) {
    const F = fac(f);
    const armies = S.armies.filter(a => a.f === f && a.frontier == null);
    const troops = armies.reduce((sum, a) => sum + sumStr(a.units, a.f), 0);
    const cost = Math.ceil(troops / DATA.STATE_ECONOMY.rewardTroopsPerGold);
    if (!troops) return { cost, msg: '无军可犒' };
    if (F.rewardYear === S.year) return { cost, msg: '今年已犒赏三军' };
    if (F.gold < cost) return { cost, msg: '府库不足' };
    if (execute) {
      F.gold -= cost;
      F.rewardYear = S.year;
      for (const a of armies) a.morale = Math.min(moraleCap(f), a.morale + 20);
      if (f === S.player) log(`诏犒三军，发钱 ${cost} 贯，将士振奋。`, 'mil');
    }
    return { ok: true, cost, msg: '三军已受犒赏' };
  }
  function migrateCost(c) { return 120 + c.pop * 30; }
  function migrateOk(c) { return c.pop < Math.min(12, cityTier(c).pop) && !c.cap && !(c.migT != null && S.T - c.migT < 8); }
  function migrate(cid) {
    const c = city(cid), F = fac(c.f), k = migrateCost(c);
    if (!migrateOk(c) || F.gold < k) return false;
    F.gold -= k; c.pop++; c.store = 0; changeCityLoyalty(c, -3); c.migT = S.T;
    if (c.f === S.player) log(`募民实${c.name}，耗钱 ${k} 贯，户口增至 ${c.pop} 万。`, 'eco', c.tile);
    return true;
  }
  function hurryCost(c) { const q = c.queue[0]; if (!q) return 0; return Math.max(0, Math.ceil((q.cost - q.prog) * 2.2)); }
  function hurry(cid) {
    const c = city(cid), F = fac(c.f), k = hurryCost(c);
    if (!c.queue[0] || c.queue[0].timed || F.gold < k) return false;
    F.gold -= k; c.queue[0].prog = c.queue[0].cost; return true;
  }

  // ---------- 军队 ----------
  const FORT_BONUS = 1.10;
  function fortified(a, time = S.T) {
    // 存档按两位小数记录季数，容许一整回合的时间差因取整而略短。
    return !!(a && a.sentry && a.fortT != null && time - a.fortT >= E() - 0.01);
  }
  function setSentry(a) {
    a.sentry = true;
    a.fortT ??= S.T;
    a.path = [];
    a.prog = 0; a.progTo = null; a.progFrac = 0;
  }
  function clearSentry(a) { a.sentry = false; a.fortT = null; }

  // 列强以季为刻，开疆、藩属与补兵共用存档中的国势状态。
  const powerRules = DATA.GREAT_POWER_RULES;
  const powers = DATA.GREAT_POWERS;
  const powerState = f => S?.flags.greatPowers?.[f];
  const historicalFigure = name => S.generals.find(g => g.hist && g.name === name);
  function greatPowerPhase(f) {
    const state = powerState(f);
    if (!state) return null;
    if (!fac(f).alive) return 'fallen';
    if (state.declineAt != null || S.year >= powers[f].decline) return 'decline';
    return S.year >= powers[f].peak[0] && S.year < powers[f].peak[1] ? 'peak' : 'rise';
  }
  function greatPowerStrength(f) {
    const row = powerState(f);
    if (!row || f === S.player || !fac(f).alive) return 0;
    if (row.declineAt != null) return clamp(1 - (S.T - row.declineAt) / powerRules.fadeSeasons, 0, 1);
    return greatPowerPhase(f) === 'peak' ? 1 : S.year < powers[f].peak[0] ? 0.5 : 0;
  }
  function greatPowerBonus(f, key) {
    const strength = greatPowerStrength(f);
    return strength ? strength * powers[f].bonuses[key] : 0;
  }
  function greatPowerCommand(f, id) {
    const bonus = greatPowerBonus(f, 'leader'), g = bonus && gen(id);
    return g?.status === 'army' && g.f === f && powers[f].leaders.some(([name, start, end]) =>
      g.name === name && S.year >= start && S.year <= end) ? 1 + bonus : 1;
  }
  function greatPowerRank(f) {
    const phase = greatPowerPhase(f);
    if (phase === 'rise') return '方兴';
    if (phase !== 'peak') return null;
    const seats = citiesOf(f).length;
    const field = S.armies.reduce((n, a) => n + (a.f === f && a.frontier == null ? sumStr(a.units, a.f) : 0), 0);
    return seats >= 16 && field >= 26000 ? '鼎盛' : seats >= 8 && field >= 12000 ? '强盛' : '方兴';
  }
  function powerCityLimit(f) {
    const rule = powers[f];
    return powerState(f)?.declineAt != null ? rule.maxCities : (rule.campaignSize.findLast(([year]) => S.year >= year)?.[1] ?? rule.maxCities);
  }
  function greatPowerBlocks(c, f, mode) {
    if (!c || c.f === f || f === S.player) return false;
    const defender = powers[c.f];
    if (mode !== 'battle' && defender && S.year < defender.protectUntil && (c.cap || defender.core.includes(c.name))) return true;
    if (S.year < powerRules.capitalUntil && c.cap &&
        (powerState(c.f) || mongolCampaign(c.f)) && (powerState(f) || mongolCampaign(f))) return true;
    const row = powerState(f);
    if (!row) return false;
    if (citiesOf(f).length >= powerCityLimit(f)) return true;
    if (row.declineAt != null) return false;
    if (greatPowerPhase(f) === 'rise' && c.origF !== f && c.origF !== powers[f].targets[0] && c.f !== S.player) return true;
    return mode !== 'diplomacy' && c.f !== S.player && row.captureAt != null && !coalitionDue(row.captureAt + powerRules.captureInterval);
  }
  function beginPowerDecline(f, at = S.T) {
    const row = powerState(f);
    if (!row || row.declineAt != null) return;
    row.declineAt = at;
    row.front = null;
    log(`${fac(f).name}盛势渐歇，诸军收锋。`, 'world');
  }
  const powerOfficeStatuses = ['idle', 'army', 'gov', 'court'];
  function powerLeader(f, [name, first, last]) {
    if (S.year < first || S.year > last) return null;
    const g = historicalFigure(name);
    return g?.f === f && powerOfficeStatuses.includes(g.status) ? g : null;
  }
  function powerHasLeadership(rule, row) {
    const f = rule.id;
    const incumbent = gen(row.leaderId);
    let successor = null;
    for (const [name, first, last] of rule.leaders) {
      const g = historicalFigure(name);
      if (g?.f !== f || S.year > last || S.year < Math.min(first, g.avail)) continue;
      const available = powerOfficeStatuses.includes(g.status);
      // 遭俘仍保有名位的只限已经主事的首领。
      if (g === incumbent && (available || g.status === 'captive')) return true;
      if (available) successor ??= g;
    }
    row.leaderId = successor?.id ?? null;
    return !!successor || S.generals.some(g => g.f === f && g.zheng >= 75 && g.tong >= 65 &&
      powerOfficeStatuses.includes(g.status));
  }
  function powerLeaderTransfer(rule) {
    for (const [name, first, last, origin] of rule.leaders) {
      if (!origin || S.year < first || S.year > last) continue;
      const g = historicalFigure(name);
      if (g?.f !== origin || origin === S.player || !['idle', 'army', 'gov', 'court'].includes(g.status)) continue;
      unassign(g.id);
      g.f = rule.id;
    }
  }
  function powerSpawn(rule, base, size, leader, reservedTile) {
    const f = rule.id;
    const tile = GEO.ring(base.tile, 4).find(t => t !== reservedTile && !GEO.isWater(t) && !armyAt(t) &&
      (cityAt(t)?.f === f || !cityAt(t) && tileOwner(t) === f));
    if (tile == null) return null;
    const g = leader && availableIdle(leader) && !(leader.wound > 0) ? leader : null;
    const units = Array.from({ length: size }, (_, i) => mkUnit(rule.troops[i % rule.troops.length]));
    const a = createArmyRaw(f, tile, units, g?.id ?? null, base.name + '分军');
    a.morale = moraleCap(f);
    return a;
  }
  function risePower(rule) {
    const f = rule.id, F = fac(f);
    if (f === S.player) return;
    let seats = citiesOf(f);
    if (!seats.length) {
      const c = S.cities.find(c => rule.core.includes(c.name) && c.f && c.f !== S.player && !steppeProtected(c) && !greatPowerBlocks(c, f));
      if (!c || !captureCity(c, f)) return;
      F.alive = true;
      setCapital(c);
      seats = [c];
    }
    const row = (S.flags.greatPowers ||= {})[f] = { peakCities: seats.length, declineAt: null, seenBorder: false, front: null, leaderId: null };
    const base = seats.find(c => c.cap) || seats[0];
    powerLeaderTransfer(rule);
    if (!base.cap) setCapital(base);
    if (seats.length <= 2) {
      base.loyalty = Math.max(65, base.loyalty);
      base.unrest = Math.min(10, base.unrest);
      base.wall = Math.max(base.wall, Math.round(maxWall(base) * .75));
    }
    const small = seats.length <= 2;
    F.gold += small ? 260 * seats.length : 0;
    F.food += small ? 240 * seats.length : 0;
    const leaders = rule.leaders.map(entry => powerLeader(f, entry)).filter(Boolean);
    const raised = small ? 2 : greatPowerPhase(f) === 'peak' ? 2 : 0;
    for (let i = 0; i < raised; i++) powerSpawn(rule, base, small && greatPowerPhase(f) === 'rise' ? 4 : 7, leaders[i]);
    for (const g of leaders) if (g.status === 'gov') {
      const a = S.armies.find(a => a.f === f && a.gen == null);
      if (a) setArmyGeneral(a.id, g.id);
    }
    const leader = historicalFigure(rule.leaders[0][0]);
    meet(S.player, f, true);
    log(`${rule.title}兴兵立势，自此列于诸强。`, 'world');
    if (S.player === 'song') S.pending.push({ ev: 'greatPowerRise', from: f, gen: leader?.id });
    return row;
  }
  function greatPowerCapture(old, f, c, byArmy) {
    const loser = powerState(old);
    if (loser && (f === S.player || powers[f] || mongolCampaign(f)) && atWar(old, f) &&
        citiesOf(old).length * 2 < loser.peakCities) beginPowerDecline(old);
    const row = powerState(f);
    if (!row) return;
    const seats = citiesOf(f);
    row.peakCities = Math.max(row.peakCities, seats.length);
    if (!greatPowerStrength(f) || f === S.player) return;
    const rule = powers[f];
    if (c.f !== old && old !== 'rebel' && byArmy) row.captureAt = S.T;
    const guard = Math.floor(greatPowerBonus(f, 'garrison'));
    for (let i = 0; i < guard; i++) c.garrison.push(mkUnit(rule.troops[i + 1], 80));
    if (guard) recordUnits(c);
    if (byArmy && S.armies.filter(a => a.f === f && a.frontier == null).length < powerArmyLimit(f, seats.length)) {
      // 攻城军在易主结算返回后才入城，分军先从城外空格起营。
      for (let i = 0; i < Math.floor(greatPowerBonus(f, 'reserve')); i++) powerSpawn(rule, c, 5, null, c.tile);
    }
  }
  function greatPowerFront(f) {
    const row = powerState(f);
    return row?.front && greatPowerPhase(f) === 'peak' && atWar(f, row.front) ? row.front : null;
  }
  function powerArmyLimit(f, count) { return 2 + Math.ceil(count / 2) + Math.floor(greatPowerBonus(f, 'armies')); }
  function powerDiplomacy(rule, row, seats, borders) {
    const f = rule.id;
    for (const rival of rule.targets) if (vassalLord(rival) === f) {
      const r = getRel(f, rival), vassal = citiesOf(rival);
      if (coalitionDue(r.vassal.since + powerRules.annexSeasons) && vassal.length * 3 < seats.length &&
          seats.length + vassal.length <= powerCityLimit(f) && !vassal.some(c => greatPowerBlocks(c, f, 'diplomacy'))) {
        annexVassalTo(rival, f);
        seats = citiesOf(f);
        row.peakCities = Math.max(row.peakCities, seats.length);
      }
    }
    if (seats.length >= powerCityLimit(f)) { row.front = null; return; }
    const front = row.front;
    if (front && atWar(f, front) && S.cities.some(c => c.f === front &&
        (rule.targets.includes(front) || rule.targets.includes(c.origF)) && !greatPowerBlocks(c, f, 'diplomacy') &&
        !steppeProtected(c) && (borders.has(front) || seats.some(own => GEO.dist(own.tile, c.tile) <= 10)))) return;
    for (const target of rule.targets) {
      // 原目标已被第三国占取时，仍可争夺故地；不据此撕毁宋约。
      const claims = S.cities.filter(c => (c.f === target || c.origF === target) && c.f && c.f !== f && !greatPowerBlocks(c, f, 'diplomacy') &&
        !steppeProtected(c) && (borders.has(c.f) || seats.some(own => GEO.dist(own.tile, c.tile) <= 10)));
      const heirs = new Set([target, ...claims.map(c => c.f)]);
      for (const rival of heirs) {
        if (rival === S.player || rival === 'rebel' || !fac(rival)?.alive || vassalLord(rival) === f || vassalLord(f) === rival || !claims.some(c => c.f === rival)) continue;
        const r = getRel(f, rival);
        if (borders.has(rival) && rival === target && !vassalLord(rival) && !greatPowerPhase(rival) &&
            citiesOf(rival).length * 3 < seats.length && r.op >= 0) {
          sealVassalage(rival, f);
          continue;
        }
        if (r.war) { row.front = rival; return; }
        if (r.ally || peacePledges(f, rival).length || vassalLord(rival)) continue;
        declareWar(f, rival, true);
        row.front = rival;
        return;
      }
    }
    row.front = null;
  }
  function powerMuster(rule, row, seats, near, strengths) {
    const f = rule.id, strength = greatPowerStrength(f), F = fac(f);
    const share = near ? powerRules.borderShare : powerRules.remoteShare;
    const { gold = 0, governance = 0, food = 0 } = F.income;
    const sustain = 500 * Math.max(0, Math.min((gold - governance) / 3, food / 2.5));
    const target = Math.max(sustain, strengths[S.player] * share * powerRules.difficulty[S.difficulty]);
    const own = S.armies.filter(a => a.f === f && a.frontier == null);
    const actual = own.reduce((n, a) => n + sumStr(a.units, a.f), 0);
    let budget = Math.floor(Math.min(rule.bonuses.muster * strength, Math.max(0, target - actual)) / 5);
    if (budget <= 0) return;
    const front = row.front ? citiesOf(row.front) : citiesOf(S.player);
    const distances = new Map(seats.map(c => [c, front.reduce((n, o) => Math.min(n, GEO.dist(c.tile, o.tile)), Infinity)]));
    const bases = seats.slice().sort((a, b) => distances.get(a) - distances.get(b) || a.id - b.id);
    const before = budget;
    for (const a of own) {
      if (budget <= 0) break;
      if (a.supplySince != null || tileOwner(a.tile) !== f && cityAt(a.tile)?.f !== f) continue;
      let joined = 0;
      for (const u of a.units) {
        const amount = Math.min(100 - u.s, budget);
        if (amount <= 0 || u.training) continue;
        refillUnit(u, u.s + amount);
        budget -= amount;
        joined += amount;
      }
      while (budget >= 100 && a.units.length < armyCap(a)) {
        a.units.push(mkUnit(rule.troops[a.units.length % rule.troops.length]));
        budget -= 100;
        joined += 100;
      }
      if (joined) { a.morale = Math.min(moraleCap(f), a.morale + 12 * strength); recordUnits(a); }
    }
    const available = rule.leaders.map(entry => powerLeader(f, entry)).filter(g => g && availableIdle(g));
    for (const base of bases) {
      if (budget < 300 || own.length >= powerArmyLimit(f, seats.length)) break;
      const n = Math.min(7, Math.floor(budget / 100));
      const a = powerSpawn(rule, base, n, available[0]);
      if (a) { own.push(a); budget -= n * 100; available.shift(); }
    }
    // 征募所发军饷随实际募得人丁给付；征发余粮只补新军一期所用。
    const raised = (before - budget) / 100;
    F.gold += raised * 13;
    F.food += raised * 7;
  }
  function greatPowersTurn() {
    const eligible = Object.values(powers).filter(rule => S.year >= rule.rise && rule.id !== S.player);
    if (!eligible.length) return;
    const borders = playerBorders(), strengths = Object.create(null);
    strengths[S.player] = S.armies.reduce((n, a) => n + (a.f === S.player && a.frontier == null ? sumStr(a.units, a.f) : 0), 0);
    for (const rule of eligible) {
      const f = rule.id;
      const row = powerState(f) || (S.year <= rule.peak[1] ? risePower(rule) : null);
      if (!row || !fac(f).alive) continue;
      const seats = citiesOf(f), near = borders.has(f);
      row.peakCities = Math.max(row.peakCities, seats.length);
      if (S.year >= rule.decline) beginPowerDecline(f);
      let phase = greatPowerPhase(f);
      if (phase === 'rise' || phase === 'peak') {
        if (powerHasLeadership(rule, row)) row.noLeaderAt = null;
        else if (phase === 'peak') {
          row.noLeaderAt ??= S.T;
          if (coalitionDue(row.noLeaderAt + 8)) {
            beginPowerDecline(f);
            phase = 'decline';
          }
        }
      }
      if (near && !row.seenBorder) {
        row.seenBorder = true;
        meet(S.player, f, true);
        if (S.player === 'song' && !atWar(S.player, f) && greatPowerStrength(f) > 0) S.pending.push({ ev: 'greatPowerBorder', from: f });
      }
      if (phase === 'peak') {
        const nearPowers = landBorders(seats, new Set([f]));
        powerDiplomacy(rule, row, seats, nearPowers);
      }
      if (phase === 'peak' || phase === 'rise' && S.year >= rule.musterFrom) powerMuster(rule, row, citiesOf(f), near, strengths);
    }
  }
  function greatPowerBorderOrder(f, friendly) {
    if (!powerState(f) || !fac(f).alive || atWar(S.player, f)) return false;
    const r = getRel(S.player, f);
    if (friendly) {
      r.op = clamp(r.op + 18, -100, 100);
      r.truce = Math.max(r.truce, powerRules.borderTruce);
      honorLeagueTruce(S.player, f);
    } else {
      r.op = clamp(r.op - 12, -100, 100);
      for (const c of citiesOf(S.player)) if (landBorders([c], new Set([S.player])).has(f)) c.wall = Math.min(maxWall(c), c.wall + 40);
    }
    return true;
  }
  function migrateGreatPowers() {
    if (!S.flags.greatPowers) {
      const states = S.flags.greatPowers = {};
      const border = playerBorders();
      const year = S.year + S.doy / 360;
      for (const rule of Object.values(powers)) if (S.year >= rule.rise) {
        states[rule.id] = { peakCities: citiesOf(rule.id).length,
          declineAt: S.year >= rule.decline ? S.T - (year - rule.decline) * 4 : null, seenBorder: border.has(rule.id), front: null };
      }
    }
    for (const [f, row] of Object.entries(S.flags.greatPowers)) {
      if (row.leaderId !== undefined) continue;
      // 旧档仅补最先符合当年任期的首领，不能将其次的俘虏追认为已接任。
      const term = powers[f]?.leaders.find(([, first, last]) => S.year >= first && S.year <= last);
      const g = term && historicalFigure(term[0]);
      row.leaderId = g?.f === f && (powerOfficeStatuses.includes(g.status) || g.status === 'captive') ? g.id : null;
    }
  }

  function mongolCampaign(f) {
    return f === 'mongol' && fac(f)?.alive && fac(f).mongolBoost && S.year >= DATA.MONGOL_RISE.start && S.year <= DATA.MONGOL_RISE.end;
  }
  function moraleCap(f) { return 100 + (mongolCampaign(f) ? DATA.MONGOL_RISE.morale : greatPowerBonus(f, 'morale')); }
  function siegeDamage(f) { return 1 + (mongolCampaign(f) ? DATA.MONGOL_RISE.wallDamage : greatPowerBonus(f, 'siege')); }
  function campaignOffense(f) { return mongolCampaign(f) ? difficultyRules().mongolOffense : 1 + greatPowerBonus(f, 'offense'); }
  function steppeProtected(c) {
    const rule = DATA.MONGOL_RISE;
    return S.year < rule.start && !!c && (rule.tribes.includes(c.origF) && rule.tribes.includes(c.f) ||
      c.name === '兴庆' && c.f === 'xia');
  }
  function createArmyRaw(f, tile, units, genId, name, record = true) {
    const chief = gen(genId);
    if (chief?.busy || chief?.wound > 0) genId = null;
    const a = { id: S.nextArmy++, f, tile, units, gen: genId, deputy: null, morale: 75, path: [], mp: 0, name: name || '', sentry: false, fortT: null,
      expeditionWarned: false, battleTurn: null, supplySince: null };
    S.armies.push(a);
    if (genId != null) { const g = gen(genId); g.status = 'army'; g.loc = a.id; }
    a.mp = armyMP(a);
    if (record) rec({ k: 'new', id: a.id, f, tile, gen: genId, n: units.length, str: sumStr(units, f) });
    return a;
  }
  function armyCap(a) { return capFor(a.gen) + Math.floor(greatPowerBonus(a.f, 'camps')); }
  function capFor(genId) { const g = gen(genId); return g ? g.tong < 50 ? 3 : Math.min(10, 4 + Math.floor(g.tong / 20)) : 4; }
  function weakCommand(g) { return g && g.tong < 50 ? 1 - (50 - g.tong) / 200 : 1; }
  const commandBattleSkills = new Set(['撼山', '大汗', '骁勇', '坚守', '守险', '攻城', '水战', '铁骑', '神射']);
  function battleCommand(side, role, terrain) {
    const chief = gen(side.gen), deputy = gen(side.deputy);
    if (!chief || !deputy) return chief;
    const skills = skillList(chief).slice();
    let best = null, gain = 0;
    for (const skill of skillList(deputy)) {
      if (skills.includes(skill) || !commandBattleSkills.has(skill)) continue;
      const candidate = { ...chief, skills: [...skills, skill] };
      const value = side.units.reduce((sum, u) => sum + u.s *
        (terrainPower(u.t, role, role, terrain, candidate) * skillMult(candidate, u, terrain, role) -
          terrainPower(u.t, role, role, terrain, chief) * skillMult(chief, u, terrain, role)), 0);
      if (value > gain) { gain = value; best = skill; }
    }
    if (best) skills.push(best);
    else if (hasSkill(deputy, '运筹') && !skills.includes('运筹')) skills.push('运筹');
    const bonus = k => chief[k] + Math.max(0, deputy[k] - chief[k]) * 0.3;
    return { ...chief, skills, tong: bonus('tong'), wu: bonus('wu'), zhi: bonus('zhi') };
  }
  function adviserBonus(side) {
    const deputy = gen(side.deputy);
    return civil(deputy) ? Math.min(0.2, (deputy.zhi - 50) / 200) : 0;
  }
  function armyName(a) {
    if (a.name) return a.name;
    const g = gen(a.gen);
    return g ? g.name + '部' : '偏师';
  }
  function canSail(a) {
    const nav = a.units.filter(u => DATA.unitBase(u.t) === 'navy').length;
    return nav > 0 && nav * 3 >= a.units.length - nav || !!difficultyRules().command.transports &&
      a.f !== S.player && a.f !== 'rebel' && atWar(a.f, S.player);
  }
  function armyMP(a, onWater) {
    let mv = 99;
    for (const u of a.units) if (DATA.unitBase(u.t) !== 'navy') mv = Math.min(mv, U[u.t].mv);
    if (mv !== 99 && mongolCampaign(a.f) && a.f !== S.player) mv += DATA.MONGOL_RISE.march;
    if (mv === 99) mv = 6;
    mv += greatPowerBonus(a.f, 'march');
    mv += techFx(a.f).landMP || 0;
    if (northStart(a.f)) {
      const { northMarch, northMarchEnd } = difficultyRules().command;
      if (northMarch && S.T < northMarchEnd && atWar(a.f, S.player)) mv += northMarch;
    }
    const g = gen(a.gen);
    if (g) { if (hasSkill(g, '疾行')) mv += 2; if (hasSkill(g, '运筹') || hasSkill(g, '大汗')) mv += 1; mv += itemSum(g, 'mv'); }
    return mv * mpFactor();
  }
  function seaMP(a) { return 6 + (techFx(a.f).seaMP || 0); }
  function canEnter(f, t, a) {
    if (GEO.isWater(t)) return a ? canSail(a) && GEO.terrain[t] === T.SEA : false;
    const o = tileOwner(t);
    if (!o || o === f || atWar(f, o) || allied(f, o)) return true;
    return false;
  }
  function moveCost(a, from, to) {
    if (GEO.isWater(to)) return 6 / seaMP(a);
    let c = GEO.passAt(to)?.move ?? TERR[GEO.terrain[to]].move;
    if (GEO.isWater(from)) c = Math.max(c, 2); // 登陆
    return c;
  }
  function marchFoe(f, tile, occupant) {
    if (occupant && occupant.f !== f) return occupant.f;
    const c = cityAt(tile);
    return c && c.f !== f && !allied(f, c.f) ? c.f : null;
  }
  // 友军连占的各格必须作为一段走完，最后一格须能直接落脚。
  function routeStep(a, from, route, start = 0) {
    const f = a.f;
    let cost = 0, passing = false;
    for (let i = start; i < route.length; i++) {
      const to = route[i], o = armyAt(to);
      const valid = GEO.NBR[from]?.includes(to);
      const foe = valid && marchFoe(f, to, o);
      if (foe && !passing && atWar(f, foe) && (f === S.player || !steppeProtected(cityAt(to)) && !greatPowerBlocks(cityAt(to), f, 'battle'))) return { kind: 'attack', to, foe };
      if (!valid || foe || !canEnter(f, to, a)) return { kind: passing ? 'wait' : 'blocked' };
      cost += moveCost(a, from, to);
      if (!o || o === a) return { kind: passing ? 'pass' : 'move', to, end: i, cost };
      passing = true;
      from = to;
    }
    return { kind: 'wait' };
  }
  // A* 寻路；目标可为敌方单位/城市所在格
  const pathTileCount = GEO.W * GEO.H;
  const pathMarks = new Uint8Array(pathTileCount), pathPass = new Uint8Array(pathTileCount);
  const pathOccupants = new Uint8Array(pathTileCount), pathScores = new Float64Array(pathTileCount);
  const pathSupplyCosts = new Uint8Array(pathTileCount);
  const pathParents = new Int16Array(pathTileCount), pathTransit = new Array(pathTileCount);
  function findPath(a, goal, maxIter, supplied, plannedEnemy = null) {
    if (a.tile === goal) return [];
    if (trainingArmy(a)) return null;
    maxIter = maxIter || 6000;
    const f = a.f;
    // 单次同步搜索复用定长地图缓存，读写顺序沿用原有候选顺序。
    pathMarks.fill(0); pathPass.fill(0); pathOccupants.fill(0);
    if (supplied) pathSupplyCosts.fill(0);
    let target = null;
    for (const o of S.armies) {
      if (o.tile === goal) target = o;
      pathOccupants[o.tile] |= o.f === f ? 1 : 2;
    }
    if (target && (target.f === f || target.f !== plannedEnemy && !atWar(f, target.f))) return null;
    // 本次搜索内军队、邦交与地形均不变。仍用行军入口的规则求值，随后复用结果。
    const passage = new Map(), stepCosts = [[], []], foes = [];
    const terrain = GEO.terrain;
    function passable(n, tt) {
      if (pathPass[n]) return pathPass[n] === 1;
      const key = tt === T.SEA || tt === T.LAKE ? tt : tileOwner(n);
      let allowed = passage.get(key);
      if (allowed === undefined) {
        allowed = canEnter(f, n, a) || plannedEnemy != null && key === plannedEnemy;
        passage.set(key, allowed);
      }
      pathPass[n] = allowed ? 1 : 2;
      return allowed;
    }
    // 从空格展开。优先选择足以走完的穿营段，只有窄路时也可先定路线，待前军挪开再走。
    const maxMarch = Math.max(a.mp, armyMP(a));
    // 二叉堆按原有同分顺序取格，直接走相邻空格时只记前一格。
    const hk = [], hv = [];
    function push(key, score) {
      let i = hk.length;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (hv[parent] <= score) break;
        hk[i] = hk[parent]; hv[i] = hv[parent];
        i = parent;
      }
      hk[i] = key; hv[i] = score;
    }
    function pop() {
      const first = hk[0], key = hk.pop(), score = hv.pop();
      if (hk.length) {
        let i = 0;
        for (;;) {
          const left = 2 * i + 1, right = left + 1;
          let child = left;
          if (right < hk.length && hv[right] < hv[left]) child = right;
          if (child >= hk.length || hv[child] >= score) break;
          hk[i] = hk[child]; hv[i] = hv[child];
          i = child;
        }
        hk[i] = key; hv[i] = score;
      }
      return first;
    }
    pathMarks[a.tile] = 1; pathScores[a.tile] = 0; pathParents[a.tile] = -1;
    push(a.tile, GEO.dist(a.tile, goal));
    let it = 0, cur, gc, bestPass;
    const offer = (n, stepCost, via) => {
      const ng = gc + stepCost;
      if (pathMarks[n] === 0 || ng < pathScores[n]) {
        pathMarks[n] = 1;
        pathScores[n] = ng;
        pathParents[n] = cur; pathTransit[n] = via;
        push(n, ng + GEO.dist(n, goal));
      }
    };
    const branch = (from, used, via) => {
      const costs = stepCosts[GEO.isWater(from) ? 1 : 0], count = via?.length || 0, passing = count > 0;
      for (const n of GEO.NBR[from]) {
        const tt = terrain[n], occupant = pathOccupants[n];
        if (pathMarks[n] === 2 || !passable(n, tt)) continue;
        if ((occupant & 2) && (n !== goal || passing)) continue;
        if (foes[n] === undefined) foes[n] = marchFoe(f, n, n === goal ? target : null);
        const foe = foes[n];
        if (foe && (n !== goal || passing || foe !== plannedEnemy && !atWar(f, foe))) continue;
        const nextCost = used + (tt === T.MTN && GEO.passAt(n) ? moveCost(a, from, n) : (costs[tt] ??= moveCost(a, from, n)));
        if (occupant & 1) {
          bestPass ||= new Map();
          if (nextCost >= (bestPass.get(n) ?? Infinity)) continue;
          bestPass.set(n, nextCost);
          branch(n, nextCost, via ? [...via, n] : [n]);
        } else {
          const wait = passing && nextCost > maxMarch + 1e-9 ? GEO.NBR.length : 0;
          const baseCost = nextCost + wait + count * 0.001;
          // 等长时优先空地，以免队列变动后耽搁行军。
          if (pathMarks[n] && gc + baseCost >= pathScores[n]) continue;
          let supplyCost = 0;
          if (supplied && n !== goal) {
            const status = pathSupplyCosts[n] || (pathSupplyCosts[n] = supplied(n) ? 1 : 2);
            if (status === 2) supplyCost = 1.5;
          }
          offer(n, baseCost + supplyCost, via);
        }
      }
    };
    while (hk.length && it++ < maxIter) {
      cur = pop();
      if (pathMarks[cur] === 2) continue;
      if (cur === goal) {
        const route = [];
        for (let t = cur; pathParents[t] >= 0; t = pathParents[t]) {
          route.push(t);
          const via = pathTransit[t];
          if (via) for (let i = via.length - 1; i >= 0; i--) route.push(via[i]);
        }
        return route.reverse();
      }
      pathMarks[cur] = 2;
      gc = pathScores[cur];
      bestPass = null;
      branch(cur, 0, null);
    }
    return null;
  }
  // 沿路径行进；遇敌即战。返回事件列表
  function advance(a, allowAttack) {
    const out = [];
    if (trainingArmy(a)) return out;
    const origin = a.tile;
    if (a.path && a.path.length && a.sentry) clearSentry(a);
    while (a.path && a.path.length && a.mp > 0) {
      const step = routeStep(a, a.tile, a.path);
      if (step.kind === 'wait') {
        a.prog = 0; a.progTo = null; a.progFrac = 0;
        break;
      }
      if (step.kind === 'blocked') { a.path = []; break; }
      const next = step.to;
      if (step.kind === 'attack') {
        if (allowAttack && !allowAttack(next, step.foe)) break;
        if (a.f === S.player && hooks.engage) { out.push({ engage: true, aid: a.id, tile: next }); break; }
        a.path = [];
        if (deferDefense(a, next, step.foe)) break;
        out.push(attack(a, next));
        break;
      }
      if (step.kind === 'pass') {
        a.prog = 0; a.progTo = null; a.progFrac = 0;
        if (a.mp + 1e-9 < step.cost) break;
        const path = a.path.splice(0, step.end + 1);
        let from = a.tile;
        // 先落在已验证的空格，途经友军时只记录移动，不让两军同时占格。
        a.tile = next;
        a.mp = Math.max(0, a.mp - step.cost);
        for (const to of path) {
          rec({ k: 'mv', id: a.id, f: a.f, from, to });
          if (a.f === 'song' && to === captivityTile) EVENTS.erShengReach(to);
          const st = siteAt(to); if (st) visitSite(a, st);
          if (a.f === S.player) revealAround(to, armySight(a));
          from = to;
        }
        if (GEO.isWater(a.tile) && !canSail(a)) { a.path = []; break; }
        continue;
      }
      const cost = step.cost;
      if (a.progTo !== next) { a.prog = 0; a.progTo = next; }
      const need = cost - a.prog;
      if (a.mp + 1e-9 < need) { // 行军力不足：在途推进，下回合继续
        const f0 = a.prog / cost;
        a.prog += a.mp; a.mp = 0; a.progFrac = a.prog / cost;
        rec({ k: 'mvp', id: a.id, f: a.f, from: a.tile, to: next, f0, f1: a.progFrac });
        break;
      }
      a.mp -= need; a.prog = 0; a.progTo = null; a.progFrac = 0;
      rec({ k: 'mv', id: a.id, f: a.f, from: a.tile, to: next });
      a.tile = next;
      if (a.f === 'song' && next === captivityTile) EVENTS.erShengReach(next);
      const st = siteAt(next); if (st) visitSite(a, st);
      a.path.shift();
      if (a.f === S.player) revealAround(a.tile, armySight(a));
      if (GEO.isWater(a.tile) && !canSail(a)) { a.path = []; break; }
    }
    if (a.f === S.player && a.tile !== origin && S.armies.includes(a)) {
      if (a.f === 'song') EVENTS.erShengReach();
      warnExpedition(a, expeditionRate(a));
    }
    return out;
  }
  function moveArmyTo(aid, goal) {
    const a = army(aid);
    if (!a) return { ok: false };
    if (trainingArmy(a)) return { ok: false, msg: '有营正在换装，军团必须留在原城' };
    const p = findPath(a, goal, a.f === S.player ? Infinity : undefined);
    if (!p) return { ok: false, msg: '无路可达' };
    a.path = p;
    const res = advance(a);
    emit('change');
    return { ok: true, battles: res };
  }

  // ---------- 战斗 ----------
  const TC = DATA.TERRAIN_COMBAT;
  const terrainUnits = Object.fromEntries(Object.entries(TC.byTerrain).map(([key, row]) => [T[key], row]));
  const heights = new Set(TC.highGround.from.map(key => T[key]));
  const lowlands = new Set(TC.highGround.to.map(key => T[key]));
  function battleTerrain(origin, tile, city) {
    const tt = GEO.terrain[tile], water = GEO.isWater(tile), river = !!GEO.river[tile];
    return { tt, city, water, river, rough: tt === T.HILL || tt === T.MTN || tt === T.FOREST || tt === T.PLATEAU,
      downhill: heights.has(GEO.terrain[origin]) && lowlands.has(tt),
      crossing: river && !GEO.river[origin], landing: !water && GEO.isWater(origin) };
  }
  function unitTerrainMult(type, role, ctx) {
    const row = terrainUnits[ctx.tt], group = TC.groups[type];
    if (!row || (ctx.city && group === 'siege')) return 1;
    if (group === 'bow' && role === 'def' && row.defBow) return row.defBow;
    return row[group] || 1;
  }
  function navyLandMult(ctx) { return ctx.river ? TC.water.riverNavy : TC.water.landNavy; }
  function landingMult(g) { return hasSkill(g, '水战') ? TC.landing.mult + (1 - TC.landing.mult) * TC.landing.skillRelief : TC.landing.mult; }
  // 临阵反击可更换攻防属性，但地形所认的攻守两军从开战至终局不变。
  function terrainPower(type, statRole, role, ctx, g) {
    const unit = U[type];
    const navy = DATA.unitBase(type) === 'navy';
    let base = statRole === 'att' ? unit.atk : unit.def;
    if (ctx.water) base = navy ? unit.sea : base * TC.water.embarked;
    else if (navy) base *= navyLandMult(ctx);
    if (role === 'att') {
      if (ctx.downhill) base *= TC.highGround.mult;
      if (ctx.crossing) base *= TC.crossing.att;
      if (ctx.landing && !navy) base *= landingMult(g);
    }
    return base * unitTerrainMult(type, role, ctx);
  }
  // 原临河守势与本格守势相加；兵种适应和将领特技另乘。
  function terrainDefense(ctx, noTerrain) {
    return noTerrain ? 1 : (ctx.crossing ? TC.crossing.def : 1) + TERR[ctx.tt].def;
  }
  const mountainDefense = 1.16;
  const mountainExtraAttack = 0.21;
  function openMountain(tile, city) {
    return GEO.terrain[tile] === T.MTN && !city && !GEO.passAt(tile);
  }
  function mountainAttackShare(B) {
    const attack = sumStr(B.A.units), defense = sumStr(B.D.units);
    return defense > 0 && attack > defense ? (defense + (attack - defense) * mountainExtraAttack) / attack : 1;
  }
  const terrainGroupName = { cav: '骑兵', inf: '步卒', bow: '弓弩', fire: '火器', siege: '砲车', navy: '舟师', elephant: '战象' };
  const terrainAction = { [T.PLAIN]: '驰平原', [T.STEPPE]: '驰草原', [T.HILL]: '据丘陵', [T.MTN]: '入山',
    [T.FOREST]: '入林', [T.JUNGLE]: '入雨林', [T.PLATEAU]: '上高原' };
  function battleTerrainRows(B, M = {}) {
    const ctx = B.ctx, rows = [];
    const add = (role, label, mult) => rows.push({ role, label, mult });
    const mountain = !M.noTerrain && openMountain(B.tile, B.c);
    for (const [role, side] of [['att', B.A], ['def', B.D]]) {
      const groups = new Set(side.units.filter(u => u.s > 0).map(u => TC.groups[u.t]));
      if (!groups.size) continue;
      const g = battleCommand(side, role, ctx), hasLand = [...groups].some(t => t !== 'navy');
      for (const group of groups) {
        const mult = unitTerrainMult(group, role, ctx);
        if (mult !== 1) add(role, terrainGroupName[group] + terrainAction[ctx.tt], mult);
      }
      if (groups.has('navy') && !ctx.water) add(role, ctx.river ? '舟师入河' : '舟师陆战', navyLandMult(ctx));
      if (hasLand && ctx.water) add(role, '陆军舟上交锋', TC.water.embarked);
      if (role === 'att') {
        if (ctx.downhill) add(role, '居高临下', TC.highGround.mult);
        if (ctx.crossing) add(role, '渡河强攻', TC.crossing.att);
        if (ctx.landing && hasLand) add(role, hasSkill(g, '水战') ? '陆军登岸（水战减损）' : '陆军登岸', landingMult(g));
      } else {
        if (!mountain && !M.noTerrain && TERR[ctx.tt].def) add(role, TERR[ctx.tt].name + '守势', 1 + TERR[ctx.tt].def);
        if (!M.noTerrain && ctx.crossing) add(role, '据河待渡', TC.crossing.def);
        if (ctx.rough && hasSkill(g, '守险')) add(role, '主将守险', TC.skills.roughDefense);
      }
      if ((ctx.river || ctx.water) && hasSkill(g, '水战')) add(role, '主将水战', TC.skills.waterBattle);
    }
    const field = battleFieldSummary(B, M);
    if (mountain) {
      add('def', field?.mult > mountainDefense ? field.label : '山地野战守势', Math.max(mountainDefense, field?.mult || 1));
      const share = mountainAttackShare(B);
      if (share < 1) add('att', '山路狭窄，多出的兵力只能部分参战', share);
    } else if (field && field.mult !== 1) add('def', field.label, field.mult);
    return rows;
  }
  function tileTerrainRows(tile) {
    const ctx = battleTerrain(tile, tile, !!cityAt(tile)), tt = ctx.tt, rows = [];
    const add = (role, label, mult) => rows.push({ role, label, mult });
    if (openMountain(tile, cityAt(tile))) add('def', '山地野战守势', mountainDefense);
    else if (TERR[tt].def) add('def', TERR[tt].name + '守势', 1 + TERR[tt].def);
    for (const [key, mult] of Object.entries(terrainUnits[tt] || {})) {
      if (key === 'siege' && ctx.city) continue;
      const group = key === 'defBow' ? 'bow' : key;
      add(key === 'defBow' ? 'def' : 'both', terrainGroupName[group] + terrainAction[tt] + (key === 'siege' ? '野战' : ''), mult);
    }
    if (heights.has(tt)) add('att', '自此下攻平原、草原或沙漠', TC.highGround.mult);
    if (lowlands.has(tt)) add('att', '自丘陵或山地下攻此地', TC.highGround.mult);
    if (ctx.river) {
      add('att', '自无河格渡河强攻', TC.crossing.att);
      add('def', '敌自无河格来，据河待渡', TC.crossing.def);
    }
    if (ctx.water) add('both', '陆军舟上交锋', TC.water.embarked);
    else add('both', ctx.river ? '舟师入河' : '舟师陆战', navyLandMult(ctx));
    if (ctx.water || GEO.NBR[tile].some(GEO.isWater)) add('att', '陆军自水面登岸（水战减损一半）', TC.landing.mult);
    return rows;
  }
  function skillMult(g, u, ctx, role, terrainRole = role) {
    if (!g) return 1;
    let m = 1;
    const H = x => hasSkill(g, x);
    if (H('撼山')) m *= 1.2;
    if (H('大汗')) m *= 1.25;
    if (H('骁勇') && role === 'att') m *= 1.15;
    if (H('坚守') && role === 'def' && ctx.city) m *= 1.35;
    if (H('守险') && terrainRole === 'def' && ctx.rough) m *= TC.skills.roughDefense;
    if (H('攻城') && role === 'att' && ctx.city) m *= 1.4;
    if (H('水战') && (ctx.water || ctx.river)) m *= TC.skills.waterBattle;
    if (H('铁骑') && TC.groups[u.t] === 'cav') m *= 1.25;
    if (H('神射') && ['bow', 'hbow'].includes(DATA.unitBase(u.t))) m *= 1.3;
    return m;
  }
  const COMBAT = DATA.COMBAT;
  function battleStrength(units) {
    const counts = [], indices = [];
    let total = 0;
    for (const u of units) {
      const index = COMBAT.index[u.t];
      if (counts[index] === undefined) indices.push(index);
      counts[index] = (counts[index] || 0) + u.s;
      total += u.s;
    }
    return { counts, indices, total };
  }
  function coastalCombat(f, type, ctx) {
    const navy = DATA.unitBase(type) === 'navy';
    const coast = ctx.water || ctx.river || ctx.crossing || ctx.coastal || ctx.landing;
    if (!coast) return 1;
    if (navy) return 1 + factionFacility(f, 'fleet') + (f === 'liuqiu' ? DATA.LIUQIU.navy : 0);
    return f === 'liuqiu' ? 1 + DATA.LIUQIU.coast : 1;
  }
  function unitTrainingFactor(f, type, role, ctx) {
    const tier = unitTier(f, type);
    return coastalCombat(f, type, ctx) + (role === 'att' ? tier.atk : tier.def);
  }
  function sidePower(side, enemy, role, ctx, strength = battleStrength(enemy.units), tech = techFx(side.f), morale = side.morale,
    g = battleCommand(side, role, ctx)) {
    let p = 0, siegeP = 0;
    const f = side.f;
    // 一侧同种各营的敌情、地势与主将均相同，兵力仍逐营按原顺序结算。
    const perUnit = [];
    for (const u of side.units) {
      const index = COMBAT.index[u.t];
      if (perUnit[index] === undefined) {
        let m = 1;
        // 攻守两侧各施加一半的倍率，使一对一的战力比与临阵一致。
        const weights = COMBAT.weights[index];
        if (strength.total > 0) for (const enemyIndex of strength.indices) m += weights[enemyIndex] * strength.counts[enemyIndex] / strength.total;
        const base = DATA.unitBase(u.t);
        m *= (1 + (tech.unit[base] || 0)) * (1 + (tech.unit.all || 0));
        if (base === 'bow' && g) m *= 1 + itemSum(g, 'bow');
        m *= skillMult(g, u, ctx, role) * unitTrainingFactor(f, u.t, role, ctx);
        const attack = terrainPower(u.t, role, role, ctx, g);
        const basePower = ctx.exchange ? (attack + terrainPower(u.t, role === 'att' ? 'def' : 'att', role, ctx, g)) / 2 : attack;
        perUnit[index] = basePower * m;
      }
      let v = perUnit[index] * u.s / 100 * (1 + 0.1 * unitRank(u));
      if (U[u.t].siege && role === 'att' && ctx.city) {
        const sv = v * U[u.t].siege * (1 + (tech.siegePct || 0));
        siegeP += sv;
        if (u.t === 'siege') v = sv * 0.5;
      }
      p += v;
    }
    if (g) {
      if (role === 'att') p *= 1 + (g.wu - 50) / 180 + (g.tong - 50) / 300;
      else p *= 1 + (g.tong - 50) / 180 + (g.zhi - 50) / 300;
    } else p *= 0.9;
    p *= 1 + rankBonus(g).command;
    if (g && role === 'def') p *= 1 + itemSum(g, 'armor');
    p *= (0.55 + 0.45 * clamp(morale, 0, moraleCap(f)) / 100) * weakCommand(gen(side.gen));
    if (f !== S.player && f !== 'rebel') p *= difficultyRules().aiBattle;
    if (role === 'att') p *= campaignOffense(f);
    p *= greatPowerCommand(f, side.gen);
    return { p, siegeP };
  }
  // 双方战力（不含随机、不修改状态）
  function battleSides(a, tile, M, originTile = a.tile, defArmy = armyAt(tile), c = cityAt(tile), defUnits) {
    const ctx = battleTerrain(originTile, tile, !!(c && c.f !== a.f));
    ctx.coastal = !!c?.port || GEO.coastal(tile);
    const defF = defArmy ? defArmy.f : c.f;
    const D = { f: defF, units: defUnits || [], gen: null, morale: 70 };
    if (defArmy) {
      if (!defUnits) D.units.push(...defArmy.units);
      D.gen = defArmy.gen; D.deputy = defArmy.deputy; D.morale = defArmy.morale;
    }
    if (c && c.f === defF) {
      if (!defUnits) D.units.push(...c.garrison);
      if (D.gen == null) D.gen = c.governor;
    }
    const A = { f: a.f, units: a.units, gen: a.gen, deputy: a.deputy, morale: a.morale };
    const fortMult = fortified(defArmy) ? FORT_BONUS : 1;
    return { defArmy, army: a, c, water: ctx.water, tt: ctx.tt, ctx, defF, D, A, fortMult, tile, originTile };
  }
  const fieldCampaign = { get S() { return S; }, cityAt };
  function battleFieldSummary(B, M) {
    if (typeof FIELD === 'undefined' || B.water || M.noTerrain) return null;
    return FIELD.summary(fieldCampaign, B.tile, B.originTile, B.c?.f === B.defF);
  }
  function battlePowers(B, M, wall = B.c?.wall, cached) {
    M = M || {};
    const { A, D, ctx, c, defF } = B;
    const aMorale = clamp(A.morale + (M.aMorale || 0), 5, moraleCap(A.f));
    const dMorale = clamp(D.morale + (M.dMorale || 0), 5, moraleCap(D.f));
    // 只在开阔平地的自动战里，让双方唯一且相同的兵种共用基础攻防均值。
    const type = A.units[0]?.t;
    const exchange = type != null && D.units.length > 0 && ctx.tt === T.PLAIN &&
      !c && !ctx.coastal && !ctx.river && !ctx.downhill && !ctx.landing &&
      !GEO.passAt(B.tile) && !GEO.passAt(B.originTile) &&
      A.units.every(u => u.t === type) && D.units.every(u => u.t === type);
    const combat = exchange ? { ...ctx, exchange } : ctx;
    const pa = sidePower(A, D, 'att', combat, cached?.dStrength, cached?.aTech, aMorale, cached?.aCommand);
    const pd = sidePower(D, A, 'def', combat, cached?.aStrength, cached?.dTech, dMorale, cached?.dCommand);
    const field = battleFieldSummary(B, M)?.mult || 1;
    const mountain = !M.noTerrain && openMountain(B.tile, c);
    // 野外山地只取一份守势。渡河、驻守和城关防御仍按各自规则计算。
    const defense = mountain ? Math.max(mountainDefense, field) + (ctx.crossing ? TC.crossing.def - 1 : 0) :
      terrainDefense(ctx, M.noTerrain);
    let Pd = pd.p * supplyPenalty(B.defArmy) * defense;
    if (c && c.f === defF && !M.noWall) Pd = Pd * 1.2 + wall * 0.6 + 4;
    else if (c && c.f === defF) Pd += 4;
    let Pa = pa.p * supplyPenalty(B.army) * (mountain ? mountainAttackShare(B) : 1);
    Pa *= M.aMult || 1; Pd *= (M.dMult || 1) * B.fortMult * (mountain ? 1 : field);
    return { pa, pd, Pa, Pd };
  }
  // 自动战双方战力各乘一个独立的均匀扰动
  const NOISE = [0.85, 1.15];
  // 一场自动战的伤亡只由当场战况决定，不随回合天数放大。
  const AUTO_BATTLE_LOSS = .7;
  function winChance(r) {
    const k = r / Math.max(1e-6, 1 - r), [lo, hi] = NOISE, n = 48;
    let p = 0;
    for (let i = 0; i < n; i++) { const u = lo + (hi - lo) * (i + 0.5) / n; p += clamp((k * u - lo) / (hi - lo), 0, 1); }
    return p / n;
  }
  const sameValues = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
  const noValues = [];
  const emptyRoster = { units: noValues, strength: { counts: [], indices: [], total: 0 } };
  function cachedRoster(index, owner, units) {
    const prev = index.get(owner.id);
    if (prev?.units === units && prev.snapshot.length === units.length && units.every((u, i) => {
      const [type, strength, xp] = prev.snapshot[i];
      return type === u.t && strength === u.s && xp === u.xp;
    })) return prev;
    const next = { units, snapshot: units.map(u => [u.t, u.s, u.xp]), strength: battleStrength(units), garrisons: new WeakMap() };
    index.set(owner.id, next);
    return next;
  }
  function combinedRoster(armyRoster, cityRoster) {
    if (!armyRoster || !cityRoster) return armyRoster || cityRoster || emptyRoster;
    let joined = armyRoster.garrisons.get(cityRoster);
    if (!joined) {
      // 两军按原来的逐营顺序相加，避免合并小计改变浮点舍入。
      const units = armyRoster.units.concat(cityRoster.units);
      joined = { units, strength: battleStrength(units) };
      armyRoster.garrisons.set(cityRoster, joined);
    }
    return joined;
  }
  function cachedBattleCommand(roster, side, role, terrain, chief, deputy) {
    if (!chief || !deputy) return gen(side.gen) || null;
    const key = (terrain.tt << 8) | (role === 'def' ? 1 : 0) | (terrain.city ? 2 : 0) |
      (terrain.water ? 4 : 0) | (terrain.river ? 8 : 0) | (terrain.rough ? 16 : 0) |
      (terrain.downhill ? 32 : 0) | (terrain.crossing ? 64 : 0) | (terrain.landing ? 128 : 0);
    const commands = roster.commands ||= new Map();
    const prev = commands.get(key);
    if (prev?.chief === chief && prev.deputy === deputy) return prev.value;
    const value = battleCommand(side, role, terrain);
    commands.set(key, { chief, deputy, value });
    return value;
  }
  function cachedCommander(index, id) {
    const g = gen(id);
    if (!g) return null;
    const prev = index.get(g), skills = g.skills || noValues, items = g.items || noValues;
    if (prev && prev.wu === g.wu && prev.tong === g.tong && prev.zhi === g.zhi && prev.skill === g.skill &&
        sameValues(prev.skills, skills) && sameValues(prev.items, items)) return prev;
    const next = { wu: g.wu, tong: g.tong, zhi: g.zhi, skill: g.skill, skills: skills.slice(), items: items.slice() };
    index.set(g, next);
    return next;
  }
  function previewOdds(a, tile, origin) {
    if (battleCache?.state !== S || battleCache.turn !== S.turn) {
      battleCache = { state: S, turn: S.turn, armies: new Map(), cities: new Map(), commanders: new WeakMap(), odds: new WeakMap() };
    }
    const { armies, cities, commanders, odds } = battleCache;
    const d = armyAt(tile), c = cityAt(tile), f = d ? d.f : c.f;
    const defended = c?.f === f;
    const ar = cachedRoster(armies, a, a.units);
    const dr = d && cachedRoster(armies, d, d.units);
    const cr = defended && cachedRoster(cities, c, c.garrison);
    const aTech = techFx(a.f), dTech = techFx(f);
    const aChief = cachedCommander(commanders, a.gen), aDeputy = cachedCommander(commanders, a.deputy);
    const dChief = cachedCommander(commanders, d?.gen ?? (defended ? c.governor : null)), dDeputy = cachedCommander(commanders, d?.deputy);
    const inputs = [ar, dr, cr, a.f, f, a.morale, d?.morale, c?.f, c?.wall, S.difficulty, S.player,
      mongolCampaign(a.f), mongolCampaign(f), fortified(d), GEO.terrain[tile], GEO.terrain[origin], GEO.river[tile], GEO.river[origin],
      aTech, dTech, aChief, aDeputy, dChief, dDeputy, supplyPenalty(a), supplyPenalty(d)];
    let byTile = odds.get(a);
    if (!byTile) { byTile = new Map(); odds.set(a, byTile); }
    const key = tile * GEO.W * GEO.H + origin;
    const prev = byTile.get(key);
    if (prev && sameValues(prev.inputs, inputs)) return prev.result;
    const defenders = combinedRoster(dr, cr);
    const B = battleSides(a, tile, undefined, origin, d || null, c || null, defenders.units);
    const aCommand = cachedBattleCommand(ar, B.A, 'att', B.ctx, aChief, aDeputy);
    const dCommand = cachedBattleCommand(defenders, B.D, 'def', B.ctx, dChief, dDeputy);
    const { Pa, Pd } = battlePowers(B, undefined, c?.wall, { aTech, dTech, aCommand, dCommand, aStrength: ar.strength, dStrength: defenders.strength });
    const result = { Pa, Pd };
    byTile.set(key, { inputs, result });
    return result;
  }
  function previewBattle(a, tile, M, originTile = a.tile, oddsOnly = false) {
    if (oddsOnly && !M) return previewOdds(a, tile, originTile);
    M = M || {};
    const B = battleSides(a, tile, M, originTile);
    const sd = M.preD ? 1 - M.preD : 1, sa = M.preA ? 1 - M.preA : 1;
    const c = B.c;
    const wall = c && M.wallHit ? Math.max(0, c.wall - Math.round(maxWall(c) * M.wallHit * siegeDamage(a.f))) : c?.wall;
    let { Pa, Pd } = battlePowers(B, M, wall);
    Pa *= sa; Pd *= sd;
    const r = Pa / (Pa + Pd + 0.001);
    return { r, Pa, Pd, lossA: (0.08 + 0.55 * (1 - r) * (1 - r)) * AUTO_BATTLE_LOSS + (M.preA || 0), lossD: (0.08 + 0.55 * r * r) * AUTO_BATTLE_LOSS + (M.preD || 0), aStr: sumStr(B.A.units, B.A.f), dStr: sumStr(B.D.units, B.D.f), B };
  }
  function strengthByType(units, minimum = 1) {
    const counts = {};
    for (const u of units) if (u.s >= minimum) counts[u.t] = (counts[u.t] || 0) + u.s;
    return counts;
  }
  function reportTroops(units) {
    return Object.fromEntries(Object.entries(strengthByType(units, 10)).map(([type, strength]) => [type, strength * 5]));
  }
  function primaryType(counts) {
    return Object.keys(counts).reduce((best, type) => best == null || counts[type] > counts[best] ? type : best, null);
  }
  function learnCapturedTech(f, lost, tile) {
    const F = fac(f);
    if (!F?.alive || f === 'rebel') return;
    const counts = {};
    for (const u of lost) counts[u.t] = (counts[u.t] || 0) + 1;
    const learned = new Set();
    for (const [t, count] of Object.entries(counts)) {
      const tech = U[t].tech;
      if (count >= 3 && tech && !hasTech(f, tech) && (F.techLessons[tech] || 0) < 2) learned.add(tech);
    }
    for (const tech of learned) {
      F.techLessons[tech] = (F.techLessons[tech] || 0) + 1;
      if (f === S.player) log(`战中缴得军械，参悟${TECH[tech].name}，所需文教永减二成。`, 'mil', tile);
    }
  }
  function battleProgress(rep, entrants, attended, counterWins, survivors, foes, manual) {
    for (const [i, key, enemy] of [[0, 'a', 'd'], [1, 'd', 'a']]) {
      const f = i === 0 ? rep.att : rep.def;
      const forces = new Set(survivors[i]), opposing = new Set(survivors[1 - i]);
      const wins = !rep.draw && (!manual || manual.winner !== 'none') && (i === 0 ? rep.win : !rep.win);
      const main = manual ? null : primaryType(foes[enemy]);
      learnCapturedTech(f, entrants[1 - i].filter(u => !opposing.has(u)), rep.tile);
      for (const u of attended[i]) if (forces.has(u)) {
        const counterWin = manual ? counterWins.has(u) : COMBAT.matches[COMBAT.index[u.t]][COMBAT.index[main]] > 0;
        const gain = 1 + Number(wins && rep.before[key] < rep.before[enemy]) + Number(wins && counterWin);
        u.xp = measureXP((u.xp || 0) + gain);
      }
    }
  }
  function attack(a, tile, opts) {
    opts = opts || {};
    if (a.f !== S.player && (steppeProtected(cityAt(tile)) || greatPowerBlocks(cityAt(tile), a.f, 'battle'))) return null;
    if (a.sentry) clearSentry(a);
    const M = opts.mods || {};
    const B = battleSides(a, tile, M);
    const { defArmy, c, tt, defF, D, A } = B;
    const point = !c && defArmy && defArmy.frontier == null ? frontierAt(tile) : null;
    const takePoint = activeFoundation(point) && (a.f === S.player || canContestFoundation(a) && supplyForFoundation(a, point));
    meet(a.f, defF);
    const entrants = [A.units.slice(), D.units.slice()];
    const foes = opts.manual?.unitBefore || { a: strengthByType(A.units), d: strengthByType(D.units) };
    a.battleTurn = S.turn;
    if (defArmy) defArmy.battleTurn = S.turn;
    if (c?.f === defF) c.battleTurn = S.turn;
    if (a.f !== 'rebel' && defF !== 'rebel' && defF !== a.f) (getRel(a.f, defF).struckBy ||= {})[a.f] = S.T;
    const before = opts.manual ? opts.manual.before : { a: sumStr(A.units, A.f), d: sumStr(D.units, D.f), wall: c ? c.wall : 0 };
    const unitBefore = a.f === S.player || defF === S.player
      ? { a: reportTroops(A.units, A.f), d: reportTroops(D.units, D.f) } : null;
    const fullWall = a.f === S.player && c?.f === defF && before.wall >= maxWall(c) - 0.01;
    const apply = (units, loss, f) => {
      const recovery = factionFacility(f, 'medicine');
      for (const u of units) u.s = Math.round(u.s * (1 - clamp(loss * (1 - recovery) * rnd(0.75, 1.25), 0, 0.95)));
    };
    let r, wallLoss = 0;
    if (M.aMorale) a.morale = clamp(a.morale + M.aMorale, 5, moraleCap(a.f));
    if (M.dMorale && defArmy) defArmy.morale = clamp(defArmy.morale + M.dMorale, 5, moraleCap(defF));
    const manual = opts.manual;
    const forces = manual?.forces;
    const allies = forces?.map(side => side.slice(1)) || [[], []];
    if (!forces) {
      if (M.preA) apply(A.units, M.preA, a.f);
      if (M.preD) apply(D.units, M.preD, defF);
      if (M.wallHit && c && c.f === defF) c.wall = Math.max(0, c.wall - Math.round(maxWall(c) * M.wallHit * siegeDamage(a.f)));
    }
    if (manual) {
      r = manual.r;
      if (forces) for (const side of forces) for (const force of side) {
        const medicine = factionFacility(force.f, 'medicine');
        for (const row of force.units) {
          row.unit.s = Math.min(row.unit.s, Math.round(row.strength + Math.max(0, row.unit.s - row.strength) * medicine));
        }
        if (force.army) {
          force.army.morale = clamp(force.morale, 5, moraleCap(force.f));
          force.army.mp = 0;
          force.army.battleTurn = S.turn;
        }
      }
      if (c && c.f === defF && manual.wall != null) {
        wallLoss = Math.max(0, Math.round(c.wall - manual.wall)); c.wall = Math.max(0, manual.wall);
      }
    } else {
      const { pa, Pa: Pa0, Pd: Pd0 } = battlePowers(B, M);
      const Pa = Pa0 * rnd(NOISE[0], NOISE[1]), Pd = Pd0 * rnd(NOISE[0], NOISE[1]);
      r = Pa / (Pa + Pd + 0.001);
      const lossD = (0.08 + 0.55 * r * r) * AUTO_BATTLE_LOSS;
      const lossA = (0.08 + 0.55 * (1 - r) * (1 - r)) * AUTO_BATTLE_LOSS;
      apply(A.units, lossA, a.f);
      apply(D.units, lossD, defF);
      if (c && c.f === defF) {
        wallLoss = Math.round((pa.siegeP * 0.6 + Pa * 0.08 * r) * siegeDamage(a.f));
        c.wall = Math.max(0, c.wall - wallLoss);
      }
    }
    // 清除残兵
    const prune = arr => { for (let i = arr.length - 1; i >= 0; i--) if (arr[i].s < 10) arr.splice(i, 1); };
    prune(a.units);
    if (defArmy) prune(defArmy.units);
    if (c) prune(c.garrison);
    const camp = defArmy?.frontier != null;
    const draw = manual?.winner === 'none' && (!!forces || camp && a.units.length > 0 && defArmy.units.length > 0);
    const attWin = forces ? manual.winner === 'att' : camp ? a.units.length > 0 && (!defArmy.units.length || !draw && r > 0.5) : r > 0.5;
    const fieldSurvivors = forces?.map(side => side.filter(force => force.units.some(row => row.attended && row.unit.s >= 10)));
    const captorFor = (side, preferred) => {
      if (!forces) return preferred;
      if (!draw && attWin !== (side === 0)) return null;
      const survivors = fieldSurvivors[side] || [];
      return survivors.some(force => force.f === preferred) ? preferred : survivors[0]?.f ?? null;
    };
    const bt = rec({ k: 'bt', aid: a.id, af: a.f, from: a.tile, tile, did: defArmy ? defArmy.id : null, df: defF, city: c ? c.id : null });
    const defTile0 = defArmy ? defArmy.tile : -1;
    const rep = {
      tile, att: a.f, def: defF, attName: armyName(a), attGen: a.gen, defGen: D.gen, defName: defArmy ? armyName(defArmy) : (c ? c.name + '守军' : ''),
      city: c ? c.name : null, before, after: { a: sumStr(a.units, a.f), d: sumStr(D.units.filter(u => u.s >= 10), D.f), wall: c ? c.wall : 0 }, ratio: r, result: '', captured: null, wallLoss,
    };
    rep.attDeputy = A.deputy ?? null;
    rep.defDeputy = D.deputy ?? null;
    if (forces) rep.fieldCaptives = [];
    if (unitBefore) rep.unitStrength = { before: unitBefore, after: { a: reportTroops(A.units, A.f), d: reportTroops(D.units, D.f) } };
    a.mp = 0;
    const F_a = fac(a.f), F_d = fac(defF);
    if (!draw) addWarScore(a.f, defF, attWin ? 2 : -2);
    if (attWin) { a.morale = Math.min(moraleCap(a.f), a.morale + 8); bumpExp(a.gen, true); }
    const xk = 1.2;
    gainExp(a.gen, Math.round((attWin ? 12 + (before.d - sumStr(D.units.filter(u => u.s >= 10), D.f)) / 150 : 6) * xk), true, 'command');
    if (D.gen != null) gainExp(D.gen, Math.round((attWin ? 6 : 12 + (before.a - sumStr(a.units, a.f)) / 150) * xk), true, 'command');
    else { a.morale = Math.max(5, a.morale - 15); }
    if (!draw && !forces) {
      const loser = attWin ? defArmy : a, captor = attWin ? a.f : defF;
      const deputy = gen(loser?.deputy);
      if (deputy && captor !== 'rebel' && Math.random() < 0.175) {
        takeCaptive(deputy, captor, tile, rep);
        rep.deputyCaptured = deputy.name;
        if (deputy.f === S.player || captor === S.player) log(`${deputy.name}兵败被俘。`, 'war', tile);
      }
    }
    if (forces) for (const outcome of manual.outcome) {
      const g = gen(outcome.id);
      if (!g || !['idle', 'army', 'gov', 'court'].includes(g.status)) continue;
      if (outcome.captor) {
        if (captorFor(outcome.captorSide, outcome.captor) === outcome.captor) fieldCapture(g, outcome.captor, rep);
        else (rep.fieldRescued ||= []).push(g.id);
      } else if (outcome.killed) {
        killGeneral(g, '阵亡');
        (rep.killedGenerals ||= []).push(g.name);
      } else if (outcome.wound) {
        woundGeneral(g, outcome.wound);
        (rep.wounded ||= []).push(g.id);
      }
    }
    if (manual?.dispatches?.length) rep.fieldOrders = manual.dispatches.slice();
    if (manual?.booty) {
      rep.fieldLoot = manual.booty.flatMap(({ gold, food, horse, iron, items }, side) => {
        if (!(gold || food || horse || iron || items.length)) return [];
        const f = side ? F_d : F_a;
        f.gold += gold; f.food += food; f.horse += horse; f.iron += iron;
        const won = [];
        for (const id of items) {
          if (S.itemsTaken[id] || !DATA.ITEMS[id]) continue;
          if (f.id === S.player) { S.vault.push(id); S.itemsTaken[id] = 1; won.push(id); }
          else {
            const officer = S.generals.find(g => g.f === f.id && itemOfficer(g) && !itemEquipReason(g, id));
            if (officer && equipItem(officer, id)) won.push(id);
          }
        }
        return [{ side, gold, food, horse, iron, items: won }];
      });
    }
    rep.allies = { a: [], d: [] };
    allies.forEach((side, i) => {
      const winning = !draw && attWin === (i === 0);
      for (const force of side) {
        const other = force.army;
        prune(other.units);
        if (!other.units.length) destroyArmy(other, captorFor(1 - i, i === 0 ? defF : a.f), rep);
        else {
          for (const row of force.units) if (row.attended && other.units.includes(row.unit)) {
            row.unit.xp = measureXP((row.unit.xp || 0) + 1 + Number(winning && row.counterWin));
          }
          if (force.units.some(row => row.attended)) gainExp(force.gen, winning ? 12 : 6, true, 'command');
          recordUnits(other);
        }
        rep.allies[i === 0 ? 'a' : 'd'].push({ id: other.id, f: force.f, name: force.name,
          gen: force.gen, before: force.before, after: sumStr(other.units, other.f), entered: force.units.some(row => row.attended) });
      }
    });
    // 处理守方野战军
    if (defArmy) {
      if (attWin) defArmy.morale = Math.max(5, defArmy.morale - 20);
      else if (!draw) { defArmy.morale = Math.min(moraleCap(defF), defArmy.morale + 8); bumpExp(defArmy.gen, true); }
      if (camp) {
        if (attWin || !defArmy.units.length) {
          rep.result = '寨破，守军溃散';
          clearCamp(defArmy, attWin ? a.f : null);
        } else rep.result = draw ? '两军相持，寨未攻下' : '攻寨失利';
      }
      else if (defArmy.units.length === 0) {
        rep.result = c?.garrison.length ? '守方野战军覆没' :
          rep.allies.d.some(force => force.after > 0) ? '守方主力全灭，援军仍在' : '守军全军覆没';
        destroyArmy(defArmy, captorFor(0, a.f), rep);
      }
      else if (attWin && !c) {
        const back = retreatTile(defArmy, a.tile);
        if (back >= 0 && (forces || r < 0.8)) { defArmy.tile = back; defArmy.path = []; clearSentry(defArmy); rep.result = '敌军败退'; }
        else { rep.result = '敌军溃散'; destroyArmy(defArmy, captorFor(0, a.f), rep); }
      }
    }
    if (a.units.length === 0) {
      const loss = rep.allies.a.some(force => force.after > 0) ? '攻方主力全灭，援军仍在' : '攻方全军覆没';
      rep.result = (rep.result ? rep.result + '；' : '') + loss;
      destroyArmy(a, captorFor(1, defF), rep);
    }
    // 攻城
    if (c && c.f === defF && (a.units.length || manual?.capturesCity)) {
      const stillDef = (armyAt(tile) && armyAt(tile).f === defF) || c.garrison.length > 0;
      if (forces ? manual.capturesCity : !stillDef && (c.wall <= maxWall(c) * 0.4 || r > 0.65)) {
        if (captureCity(c, a.f, a.units.length ? a : null, rep)) {
          rep.result = '城破';
          rep.captured = c.name;
          if (a.units.length) a.tile = tile;
          if (forces) {
            rep.after.d = 0;
            if (rep.unitStrength) rep.unitStrength.after.d = {};
          }
        } else rep.result = '守城未下';
      } else if (!stillDef) {
        rep.result = rep.allies.d.some(force => force.entered && force.after > 0)
          ? '守方本部覆没，援军守住城池' : '守军全灭，城墙仍未攻破';
      } else rep.result = rep.result || (attWin ? '攻城小胜' : '攻城不利');
    }
    if (takePoint && !draw && attWin && manual?.winner !== 'none' && a.units.length &&
        GEO.NBR[a.tile].includes(tile) && !armyAt(tile) && atWar(a.f, defF) && canEnter(a.f, tile, a)) {
      const from = a.tile;
      a.tile = tile;
      a.path = [];
      a.prog = 0; a.progTo = null; a.progFrac = 0;
      rec({ k: 'mv', id: a.id, f: a.f, from, to: tile });
      rep.occupiedPoint = point.name;
      rep.result = `${rep.result || '获胜'}，占住${point.name}地基`;
      if (a.f === S.player) {
        revealAround(tile, armySight(a));
        log(`已夺回${point.name}地基${point.days != null && !foundationBlocker(point) ? '，筑城将继续' : ''}。`, 'mil', tile);
      } else holdFoundation(a);
    }
    if (draw && manual?.reason === 'annihilation') rep.result = '两军俱覆';
    if (!rep.result) rep.result = draw ? '两军相持，各自收兵' : attWin ? '获胜' : '失利';
    rep.win = attWin;
    if (draw) rep.draw = true;
    if (!draw && !forces && manual?.winner !== 'none') {
      const [lost, deputy] = attWin ? [rep.defGen, rep.defDeputy] : [rep.attGen, rep.attDeputy];
      for (const id of new Set([lost, deputy])) {
        const g = gen(id);
        if (!g || !['idle', 'army', 'gov', 'court', 'captive'].includes(g.status)) continue;
        if (g.f !== S.player) g.loyalty = Math.max(0, (g.loyalty ?? 80) - 7);
        if (!(g.wound > 0) && Math.random() < 0.20) {
          woundGeneral(g, ri(2, 4));
          (rep.wounded ||= []).push(g.id);
        }
      }
    }
    const mainRows = forces?.map(side => side[0].units);
    const attended = mainRows?.map(rows => rows.filter(row => row.attended).map(row => row.unit));
    const counterWins = mainRows?.flatMap(rows => rows.filter(row => row.counterWin).map(row => row.unit));
    battleProgress(rep, entrants, attended || manual?.attended || entrants, new Set(counterWins || manual?.counterWins),
      [S.armies.includes(a) ? a.units : [], [
        ...(defArmy && S.armies.includes(defArmy) ? defArmy.units : []),
        ...(c?.f === defF ? c.garrison : []),
      ]], foes, opts.manual);
    if (!draw && ((rep.att === S.player && !attWin) || (rep.def === S.player && attWin))) {
      const losses = S.flags.songDefeats;
      losses.push(S.T);
      if (losses.length > DATA.VASSAL.defeats) losses.shift();
      const enemy = rep.att === S.player ? rep.def : rep.att;
      const enemyShare = rep.att === S.player ? 1 - rep.ratio : rep.ratio;
      if (enemy !== 'rebel' && (rep.captured || enemyShare >= DATA.MARRIAGE.defeatRatio)) S.flags.marriageDefeats[enemy] = S.T;
    }
    if (opts.plan) rep.plan = opts.plan;
    if (opts.manual) rep.manual = true;
    if (a.f === S.player || defF === S.player) {
      rep.fullWall = fullWall;
      rep.enemyArmyEliminated = a.f === S.player ? !!defArmy && !S.armies.includes(defArmy) : !S.armies.includes(a);
    }
    Object.assign(bt, {
      win: attWin, draw, result: rep.result, lossA: before.a - rep.after.a, lossD: before.d - rep.after.d,
      aStr: S.armies.includes(a) ? sumStr(a.units, a.f) : 0, aN: a.units.length,
      dStr: defArmy && S.armies.includes(defArmy) ? sumStr(defArmy.units, defArmy.f) : 0, dN: defArmy ? defArmy.units.length : 0,
      retreat: defArmy && S.armies.includes(defArmy) && defArmy.tile !== defTile0 ? defArmy.tile : null,
      capture: rep.captured && S.armies.includes(a) && a.tile === tile, player: a.f === S.player || defF === S.player,
      manual: !!opts.manual,
    });
    if (!draw && typeof COURT !== 'undefined' && S.court) {
      if (a.f === S.player) attWin ? COURT.onWin(!!rep.captured) : COURT.onLoss(false);
      else if (defF === S.player) attWin ? COURT.onLoss(!!rep.captured) : COURT.onWin(false);
    }
    if (a.f === S.player || defF === S.player) emit('battle', rep);
    if (typeof EVENTS !== 'undefined' && EVENTS.onBattle) { try { EVENTS.onBattle(rep); } catch (e) { console.error(e); } }
    if (a.f !== S.player && defF !== S.player && c && rep.captured && fac(S.player).met[a.f]) log(`【${F_a.name}】攻陷【${F_d.name}】${c.name}。`, 'world');
    return rep;
  }
  // 取出待决的守御战（仍然有效者）
  function takeDefenses() {
    const q = S._defQ || []; S._defQ = [];
    return q;
  }
  function defenseValid(d) {
    const a = army(d.aid);
    if (!a || !a.units.length || GEO.dist(a.tile, d.tile) !== 1) return null;
    const ea = armyAt(d.tile), c = cityAt(d.tile);
    const df = ea ? ea.f : c ? c.f : null;
    if (df !== S.player || !atWar(a.f, df)) return null;
    return a;
  }
  function sumStr(units) { return units.reduce((s, u) => s + u.s, 0) * 5; }
  function rankBonus(g) {
    const n = g?.rank || 0, scholar = rankIdentity(g) === 'civil';
    return scholar ? { admin: .025 * n, tax: .02 * n, happy: n, strategy: .012 * n, command: 0, morale: 0 } :
      { admin: 0, tax: 0, happy: 0, strategy: 0, command: .022 * n, morale: .25 * n };
  }
  function addCivilMerit(g, points, experience = 0) {
    if (!g || rankIdentity(g) !== 'civil' || points <= 0) return;
    g.civilMerit = (g.civilMerit || 0) + points;
    if (experience) gainExp(g.id, experience, false, 'govern');
  }
  function studySearch(c) { return c ? bldFx(c).search || 0 : 0; }

  function bumpExp(gid, win) { const g = gen(gid); if (g && win) g.wins++; }
  // ---------- 将领成长 ----------
  const LV = [0, 0, 40, 100, 180, 280, 400, 550, 730, 940, 1200];
  function hasSkill(g, x) { return !!g && (g.skill === x || (g.skills || []).includes(x)); }
  function skillList(g) { return [g.skill, ...(g.skills || [])].filter(Boolean); }
  function itemSum(g, k) { let v = 0; for (const id of (g.items || [])) v += DATA.ITEMS[id][k] || 0; return v; }
  function nextLv(g) { return LV[Math.min(10, (g.lv || 1) + 1)]; }
  const STAT_NAME = { tong: '统', wu: '武', zhi: '智', zheng: '政' };
  const ITEM_STATS = Object.keys(STAT_NAME);
  const TRAINING = {
    command: { stats: ['tong', 'wu'], skills: ['骁勇', '铁骑', '神射', '坚守', '攻城', '守险', '疾行', '水战'] },
    govern: { stats: ['zheng', 'zhi'], skills: ['治世', '理财', '劝农', '教化'] },
    staff: { stats: ['zhi', 'tong'], skills: ['运筹', '守险', '坚守'] },
  };
  const GOVERN_SERVICE = 9;
  function trainingRole(g) {
    if (g.status === 'gov') return 'govern';
    if (g.status === 'court' || (g.status === 'army' && army(g.loc)?.deputy === g.id)) return 'staff';
    if (g.status === 'army') return 'command';
    return civil(g) ? 'govern' : 'command';
  }
  const levelRolls = () => Array.from({ length: 5 }, () => ri(0, 9999));
  function levelStats(g, role, rolls) {
    const track = TRAINING[role] || TRAINING[trainingRole(g)];
    const stats = ITEM_STATS.map((s, i) => ({ s, score: g[s] + rolls[i] / 400 }));
    stats.sort((a, b) => b.score - a.score);
    return [...track.stats, ...stats.map(x => x.s).filter(s => !track.stats.includes(s))].filter(s => g[s] < 120);
  }
  const statOption = (g, s, v) => ({ k: 'stat', s, v: Math.min(v, 120 - g[s]) });
  const trainingStep = g => g.growth?.step ?? 3;
  const focusStep = g => g.custom === true ? CUSTOM.focusStep : 4;
  function levelOptions(g, role = trainingRole(g), rolls = levelRolls()) {
    const track = TRAINING[role] || TRAINING[trainingRole(g)];
    const available = levelStats(g, role, rolls);
    const opts = available.slice(0, 2).map(s => statOption(g, s, trainingStep(g)));
    const own = skillList(g);
    const pool = DATA.SKILL_POOL.filter(x => track.skills.includes(x) && !own.includes(x));
    if (own.length < 3 && pool.length) opts.push({ k: 'skill', s: pool[Math.floor(rolls[4] * pool.length / 10000)] });
    else if (available[2]) opts.push(statOption(g, available[2], focusStep(g)));
    return opts.length ? opts : [{ k: 'max' }];
  }
  function optText(o) {
    if (o.k === 'stat') return `${STAT_NAME[o.s]} +${o.v}`;
    return o.k === 'skill' ? `习得特技【${o.s}】` : '各项能力已达上限';
  }
  function validTraining(g, o) {
    if (o?.k === 'stat') return ITEM_STATS.includes(o.s) && g[o.s] < 120 && o.v > 0;
    return o?.k === 'skill' && DATA.SKILL_POOL.includes(o.s) && !hasSkill(g, o.s) && skillList(g).length < 3;
  }
  function prepareLevel(p) {
    const g = gen(p.gen);
    if (!g) return;
    if (g.custom !== true && !p.rolls && p.opts?.length && p.opts.every(o => validTraining(g, o))) return;
    p.rolls ||= levelRolls();
    p.opts = levelOptions(g, p.track, p.rolls);
  }
  function preferredLevel(p) {
    prepareLevel(p);
    const g = gen(p.gen), role = trainingRole(g), track = TRAINING[role];
    const stats = p.opts.filter(o => o.k === 'stat');
    const suited = stats.filter(o => track.stats.includes(o.s));
    return (suited.length ? suited : stats).reduce((best, o) => !best || g[o.s] > g[best.s] ? o : best, null) || p.opts[0];
  }
  function resolveLevel(p, o) {
    const g = gen(p.gen);
    if (!g || g.f !== S.player || ['dead', 'gone', 'captive'].includes(g.status) || o.k === 'max') return;
    if (validTraining(g, o)) { applyLevel(g, o); return; }
    const stat = levelStats(g, p.track, p.rolls || [0, 0, 0, 0])[0];
    const step = o.k === 'skill' ? focusStep(g) : g.custom === true ? Math.max(trainingStep(g), o.v) : o.v;
    const alternate = stat && statOption(g, stat, step);
    if (alternate) applyLevel(g, alternate);
    log(`${g.name}原拟精修「${optText(o)}」，今${alternate ? '改为' + optText(alternate) : '各项能力已达上限'}。`, 'info');
  }
  function applyLevel(g, o) {
    if (o.k === 'stat') g[o.s] = Math.min(120, g[o.s] + o.v);
    else if (o.k === 'skill' && !hasSkill(g, o.s)) {
      if (!g.skill) g.skill = o.s;
      else (g.skills ||= []).push(o.s);
    }
  }
  const AI_LEVEL_VALUE = {
    govern: { zheng: 1.5, zhi: 1, '治世': 6, '理财': 6, '劝农': 6, '教化': 6 },
    command: { tong: 1.5, wu: 1.2, '骁勇': 6, '坚守': 5, '守险': 4, '攻城': 7, '铁骑': 4, '神射': 4, '疾行': 7, '水战': 4 },
    staff: { zhi: 1.5, tong: 1, '运筹': 6, '守险': 5, '坚守': 5 },
  };
  function aiLevelOption(g, track, opts) {
    const role = AI_LEVEL_VALUE[track] ? track : trainingRole(g);
    const weights = AI_LEVEL_VALUE[role], primary = TRAINING[role].stats[0];
    const troops = g.status === 'army' ? army(g.loc)?.units : null;
    const score = o => {
      const base = weights[o.s] ?? .5;
      if (o.k !== 'skill') return (o.v || 0) * (o.s === primary && g[primary] < 80 ? base + .75 : base);
      const type = { '铁骑': 'cav', '神射': 'bow', '水战': 'navy' }[o.s];
      const matches = type && troops?.some(u => {
        const base = DATA.unitBase(u.t);
        return base === type || type === 'cav' && ['hbow', 'hcav', 'elite'].includes(base) || type === 'bow' && base === 'hbow';
      });
      return base + (matches ? 3 : 0);
    };
    return opts.reduce((best, o) => score(o) > score(best) ? o : best);
  }
  function gainExp(gid, amt, share = true, role) {
    const g = gen(gid); if (!g || g.status === 'dead') return;
    if (share && g.status === 'army') {
      const a = army(g.loc);
      if (a?.gen === g.id && a.deputy != null && a.deputy !== g.id) gainExp(a.deputy, amt / 2, false, 'staff');
    }
    if (g.growth) amt *= g.growth.exp;
    g.lv = g.lv || 1; g.exp = (g.exp || 0) + amt;
    while (g.lv < 10 && g.exp + 1e-8 >= nextLv(g)) {
      g.lv++;
      const track = role || trainingRole(g), rolls = levelRolls(), opts = levelOptions(g, track, rolls);
      if (g.f === S.player) { S.pending.push({ ev: 'levelup', gen: g.id, lv: g.lv, turn: S._levelTurn ?? S.turn, opts, track, rolls }); log(`${g.name}积功晋升至 ${g.lv} 级。`, track === 'govern' ? 'eco' : 'mil'); }
      else applyLevel(g, aiLevelOption(g, track, opts));
    }
  }
  function governExp(c, amount, merit) {
    const g = gen(c.governor);
    if (!g || g.f !== c.f || g.status !== 'gov' || g.loc !== c.id) return;
    g.govExp = (g.govExp || 0) + amount;
    addCivilMerit(g, amount / 12);
    gainExp(g.id, amount * (civil(g) ? 1 + (bldFx(c).training || 0) : 1), false, 'govern');
    if (merit && c.f === S.player) log(`${c.name}${merit}，${g.name}经验 +${amount}。`, 'eco', c.tile);
  }
  function settleOccupation(c, before) {
    const capture = c.recentCapture;
    if (!capture || capture.settled || before >= 55 || c.loyalty < 55 || S.T - capture.t >= difficultyRules().occupation.seasons) return;
    capture.settled = true;
    governExp(c, 10, '新附民安');
  }
  function setCityLoyalty(c, value) {
    const before = c.loyalty;
    c.loyalty = value;
    settleOccupation(c, before);
  }
  function changeCityLoyalty(c, delta) { setCityLoyalty(c, clamp(c.loyalty + delta, 0, 100)); }
  function itemEquipReason(g, id) {
    const item = DATA.ITEMS[id];
    if (!g || !item) return '无此人或宝物。';
    if (g.items?.includes(id)) return '已佩此物。';
    if (g.items?.some(other => DATA.ITEMS[other].slot === item.slot)) return `已有${DATA.ITEM_SLOTS[item.slot]}。`;
    if (g.items?.length >= 3) return '已佩三件。';
    return '';
  }
  function itemStatGain(g, id, k) {
    return Math.max(0, Math.min(DATA.ITEMS[id][k] || 0, 120 - g[k]));
  }
  function itemGain(g, id) {
    return ITEM_STATS.reduce((sum, k) => sum + itemStatGain(g, id, k), 0);
  }
  function equipItem(g, id) {
    if (itemEquipReason(g, id)) return false;
    (g.items ||= []).push(id);
    const fx = (g.itemFx ||= {})[id] = {};
    for (const k of ITEM_STATS) {
      if (!DATA.ITEMS[id][k]) continue;
      fx[k] = itemStatGain(g, id, k);
      g[k] += fx[k];
    }
    S.itemsTaken[id] = 1;
    if (g.id != null) S.itemFirst[id] ??= g.id;
    return true;
  }
  function unequipItem(g, id) {
    const idx = g?.items?.indexOf(id) ?? -1;
    if (idx < 0) return false;
    const fx = g.itemFx?.[id];
    for (const k of ITEM_STATS) if (fx?.[k]) g[k] = Math.max(1, g[k] - fx[k]);
    if (g.itemFx) delete g.itemFx[id];
    g.items.splice(idx, 1);
    if (DATA.ITEMS[id].mv && g.status === 'army') {
      const a = army(g.loc);
      if (a) a.mp = Math.min(a.mp, armyMP(a));
    }
    return true;
  }
  function migrateItemFx(g, originals) {
    if (!g.items?.length) return;
    for (const id of g.items) {
      S.itemsTaken[id] = 1;
      S.itemFirst[id] ??= g.id;
    }
    if (g.itemFx) return;
    const original = g.hist ? originals.get(g.name) : null;
    const available = ITEM_STATS.map((k, i) => Math.max(0, g[k] - (original?.[i + 3] ?? 30)));
    g.itemFx = {};
    for (const id of g.items) {
      const fx = g.itemFx[id] = {};
      ITEM_STATS.forEach((k, i) => {
        if (!DATA.ITEMS[id][k]) return;
        fx[k] = Math.min(DATA.ITEMS[id][k], available[i]);
        available[i] -= fx[k];
      });
    }
  }
  function itemNames(ids = []) { return ids.map(id => `【${DATA.ITEMS[id].name}】`).join('、'); }
  function itemOfficer(g) { return !!g && !g.busy && ['idle', 'army', 'gov', 'court'].includes(g.status); }
  function isItemOldOwner(g, id) {
    return (g.id != null && S.itemFirst[id] === g.id) || (g.hist && DATA.ITEMS[id].owner === g.name);
  }
  function itemOldOwners(id) {
    return [...new Set([gen(S.itemFirst[id])?.name, DATA.ITEMS[id].owner].filter(Boolean))];
  }
  function itemMoveReason(id) {
    const moved = S.itemMoved[id];
    const seasonStart = S.T - (S.doy % 90) / 90;
    return moved != null && moved >= seasonStart - 1e-8 ? '这件宝物还在转手冷却期，约每 13 周可转手一次。' : '';
  }
  function storeItem(g, id) {
    unequipItem(g, id);
    S.vault.push(id);
    S.itemMoved[id] = S.T;
  }
  function recoverItem(g, id) {
    if (g?.f !== S.player || !itemOfficer(g) || !g.items?.includes(id)) return '此物不可收归府库。';
    const reason = itemMoveReason(id);
    if (reason) return reason;
    const own = isItemOldOwner(g, id);
    storeItem(g, id);
    g.loyalty = clamp((g.loyalty ?? 75) - (own ? 15 : 6), 0, 100);
    log(`${g.name}所佩${itemNames([id])}收归府库。` + (own ? '对收回原有宝物感到不满。' : ''), 'info');
    emit('change');
    return '';
  }
  function grantItem(g, id) {
    if (!S.vault.includes(id) || g?.f !== S.player || !itemOfficer(g)) return '此物不可赐予该将。';
    const reason = itemMoveReason(id) || itemEquipReason(g, id);
    if (reason) return reason;
    const own = isItemOldOwner(g, id);
    equipItem(g, id);
    S.vault.splice(S.vault.indexOf(id), 1);
    S.itemMoved[id] = S.T;
    g.loyalty = clamp((g.loyalty ?? 75) + (own ? 15 : 5), 0, 100);
    log(`${own ? '赐还' : '赐予'}${g.name}${itemNames([id])}。`, 'info');
    emit('change');
    return '';
  }
  function returnItemToPool(g, id) {
    unequipItem(g, id);
    delete S.itemsTaken[id];
  }
  function settleCaptiveItems(g, rep) {
    const by = g.capBy;
    if (!by || by === g.f || !g.items?.length) return false;
    const ids = [...g.items];
    if (by === S.player) {
      for (const id of ids) storeItem(g, id);
      if (rep) (rep.loot ||= {})[g.id] = ids;
      log(`生擒敌将${g.name}，缴得${itemNames(ids)}，已入府库。`, 'war', rep?.tile);
      return true;
    }
    if (g.f !== S.player) return false;
    for (const id of ids) {
      const recipient = pick(S.generals.filter(other => other.f === by && itemOfficer(other) && !itemEquipReason(other, id)));
      if (recipient) {
        unequipItem(g, id);
        equipItem(recipient, id);
        S.itemMoved[id] = S.T;
      } else returnItemToPool(g, id);
    }
    return true;
  }
  function sweepItemTransfers() {
    for (const g of S.generals) {
      if (!g.items?.length) continue;
      if (g.status === 'captive') settleCaptiveItems(g);
      else if (g.status === 'dead' || g.status === 'gone') {
        const ids = [...g.items];
        if (g.f === S.player) {
          for (const id of ids) storeItem(g, id);
          log(`${g.name}遗物${itemNames(ids)}收归府库。`, 'info');
        } else for (const id of ids) returnItemToPool(g, id);
      }
    }
  }

  // ---------- 奇遇点 ----------
  let captivityTile;
  function placeCaptivityLandmark() {
    const anchor = GEO.idx(...GEO.nearestHex(DATA.CAPTIVITY[2], DATA.CAPTIVITY[3]));
    const tale = S.flags.erSheng;
    captivityTile = tale?.mapTile ?? GEO.ring(anchor, 2).find(t => !GEO.isWater(t) && !cityAt(t));
    if (tale) tale.mapTile = captivityTile;
  }
  function siteAt(t) { if (!S.sites) return null; for (const st of S.sites) if (st.tile === t && !st.used) return st; return null; }
  function siteName(type, t) {
    const own = tileOwner(t), cul = own ? fac(own).culture : '';
    if (type === 'temple') {
      if (['arab', 'turkic', 'persian', 'moorish'].includes(cul)) return '清真古寺';
      if (['frankish', 'english', 'german', 'iberian', 'italian', 'polish', 'magyar', 'norse', 'greek', 'rus', 'georgian'].includes(cul)) return '修道院';
      if (cul === 'indian') return '古神庙';
      return pick(['名山古刹', '道观', '石窟寺', '古刹']);
    }
    if (type === 'volunteers' && own === 'jin') return '抗金义军';
    if (type === 'volunteers') return pick(['义军营寨', '乡勇寨', '山寨豪杰']);
    if (type === 'caravan') return ['arab', 'turkic', 'persian'].includes(cul) ? '驼队' : '商队';
    return DATA.SITES[type].name;
  }
  function generateSites() {
    S.sites = [];
    const occupied = t => cityAt(t) || GEO.passAt(t) || S.sites.some(x => GEO.dist(x.tile, t) < 2);
    for (const [name, type, lon, lat] of DATA.LANDMARKS) {
      if (!DATA.SITES[type]) continue;
      const [c, r] = GEO.nearestHex(lon, lat);
      const t = GEO.ring(GEO.idx(c, r), 2).find(x => !GEO.isWater(x) && !occupied(x));
      if (t != null) S.sites.push({ id: S.sites.length, tile: t, type, name, used: false, cd: {}, gens: [], famous: true });
    }
    const W = [['battlefield', 14], ['temple', 12], ['hermit', 7], ['ruins', 11], ['volunteers', 10], ['stud', 9], ['caravan', 12], ['granary', 10], ['library', 7]];
    const tot = W.reduce((s, x) => s + x[1], 0);
    const land = [];
    for (let i = 0; i < GEO.W * GEO.H; i++) if (!GEO.isWater(i) && GEO.terrain[i] !== GEO.T.TUNDRA) land.push(i);
    for (let i = land.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [land[i], land[j]] = [land[j], land[i]]; }
    let n = 0;
    for (const t of land) {
      if (n >= 150) break;
      if (t === captivityTile || cityAt(t) || GEO.passAt(t) || S.sites.some(x => GEO.dist(x.tile, t) < 4) || S.cities.some(c => GEO.dist(c.tile, t) < 2)) continue;
      let x = Math.random() * tot, type = 'caravan';
      for (const [k, w] of W) { x -= w; if (x <= 0) { type = k; break; } }
      if (type === 'stud' && GEO.terrain[t] !== GEO.T.STEPPE) type = 'granary';
      if (type === 'caravan' && GEO.terrain[t] === GEO.T.MTN) type = 'hermit';
      S.sites.push({ id: S.sites.length, tile: t, type, name: siteName(type, t), used: false, cd: {}, gens: [] });
      n++;
    }
  }
  // ---------- 边地 ----------
  function ensureFrontier() {
    const { foundations, camps, campAdditions, guards } = DATA.FRONTIER;
    const rows = S.frontier ? campAdditions : [...foundations, ...camps, ...campAdditions];
    S.frontier ??= [];
    const missing = rows.filter(([name]) => !S.frontier.some(p => p.name === name));
    if (!missing.length) return;
    const blocked = new Set([...S.sites, ...S.armies].map(x => x.tile));
    const fertile = new Set([T.PLAIN, T.STEPPE, T.HILL, T.FOREST, T.PLATEAU, T.JUNGLE]);
    const rough = new Set([T.MTN, T.HILL, T.FOREST, T.JUNGLE]);
    for (const [name, lon, lat, kind, chief] of missing) {
      const origin = GEO.idx(...GEO.nearestHex(lon, lat));
      let site = null, best = Infinity;
      for (const tile of GEO.ring(origin, 4)) {
        if (GEO.isWater(tile) || blocked.has(tile) || tileOwner(tile) ||
            S.frontier.some(p => GEO.dist(p.tile, tile) < 3)) continue;
        const terrain = GEO.terrain[tile];
        if (terrain === T.TUNDRA || (!kind && !fertile.has(terrain))) continue;
        let nearby = null, distance = Infinity;
        for (const c of S.cities) {
          const d = GEO.dist(c.tile, tile);
          if (d < distance) { nearby = c; distance = d; }
        }
        if (distance < 3) continue;
        const preferred = kind === 'hill' ? rough.has(terrain) :
          kind === 'rover' ? terrain === T.STEPPE || terrain === T.PLAIN || terrain === T.DESERT :
          !!GEO.river[tile];
        const score = GEO.dist(origin, tile) * 2 + (preferred ? -1 : 0) + (distance < 4 ? 2 : 0);
        if (score < best) { best = score; site = { tile, culture: nearby?.culture }; }
      }
      if (!site) continue;
      const p = { id: S.frontier.length, tile: site.tile, name, kind: kind || 'foundation' };
      S.frontier.push(p);
      if (!kind) continue;
      const guard = guards[kind];
      const g = addGeneral({ name: chief, cul: site.culture, f: 'rebel', birth: S.year - 30,
        tong: guard.tong, wu: guard.wu, zhi: 62, zheng: 45, skill: guard.skill });
      const a = createArmyRaw('rebel', p.tile, guard.units.map(t => mkUnit(t)), g.id, name, false);
      a.frontier = p.id;
      a.morale = 85;
      setSentry(a);
      a.mp = 0;
    }
  }
  function frontierAt(tile) {
    return S.frontier.find(p => p.tile === tile && p.city == null && !p.cleared);
  }
  function activeFoundation(p) {
    return p?.kind === 'foundation' && p.city == null && !p.cleared && (p.claimed || p.days != null);
  }
  function canContestFoundation(a) {
    return a.f !== S.player && a.f !== 'rebel' && a.f !== 'liuqiu' && atWar(a.f, S.player);
  }
  function contestedFoundations(a) {
    return canContestFoundation(a) ? S.frontier.filter(activeFoundation) : [];
  }
  function supplyForFoundation(a, p, supplied = supplyForMarch(a.f)) {
    if (!supplied(a.tile, a)) return false;
    if (supplied(p.tile, a)) return true;
    // 守军作用到周边时，进攻方须至少能从一侧把粮送到阵前。
    return !!armyAt(p.tile) && GEO.NBR[p.tile].some(tile => !GEO.isWater(tile) && supplied(tile, a));
  }
  function holdFoundation(a) {
    const p = frontierAt(a.tile);
    if (!activeFoundation(p) || !canContestFoundation(a)) return;
    if (!a.sentry && S.visible[p.tile]) {
      log(`【${fac(a.f).name}】占住了${p.name}地基${p.days != null ? '，筑城暂停' : ''}。`, 'war', p.tile);
    }
    setSentry(a);
  }
  function foundationBlocker(p) {
    const owner = tileOwner(p.tile), a = armyAt(p.tile);
    if (a && a.f !== S.player) return { army: a };
    if (owner && owner !== S.player) return { owner };
    return null;
  }
  function foundationOrder(tile) {
    const p = frontierAt(tile), F = fac(S.player), a = armyAt(tile);
    if (p?.kind !== 'foundation') return { ok: false, msg: '这里没有可建城的地基' };
    if (S.defeat || !F.alive) return { ok: false, msg: '本国已灭亡，无法筑城' };
    const blocker = foundationBlocker(p);
    if (blocker) {
      const msg = blocker.army ? S.visible[tile] ? `有${fac(blocker.army.f).name}军占据地基` : '有外军占据地基' :
        `地基位于${fac(blocker.owner).name}境内`;
      return { ok: false, blocked: true, msg };
    }
    if (p.days != null) return { ok: false, msg: '正在筑城' };
    if (a?.f !== S.player) return { ok: false, msg: '军团必须到达地基' };
    if (!p.claimed) return { ok: true, action: 'claim' };
    const { cost } = DATA.FRONTIER;
    if (Object.keys(cost).some(k => F[k] < cost[k])) return { ok: false, msg: '钱、粮或丁口不足' };
    return { ok: true, action: 'build' };
  }
  function orderFoundation(tile, action) {
    const info = foundationOrder(tile);
    if (!info.ok || info.action !== action) return false;
    const p = frontierAt(tile);
    if (action === 'claim') {
      p.claimed = true;
      log(`我军已占领${p.name}地基，可以在这里筑城。`, 'mil', tile);
    } else {
      const F = fac(S.player);
      for (const [k, n] of Object.entries(DATA.FRONTIER.cost)) F[k] -= n;
      p.days = DATA.FRONTIER.days;
      log(`${p.name}已支付钱粮并开始筑城。`, 'mil', tile);
    }
    return true;
  }
  function settleFoundations() {
    if (S.defeat || !fac(S.player).alive) return;
    let built = false;
    for (const p of S.frontier) {
      if (p.days == null || p.city != null || foundationBlocker(p)) continue;
      p.days = Math.max(0, p.days - S.scale);
      if (p.days > 0) continue;
      const c = addCity(p.name, S.player, p.tile, DATA.FRONTIER.pop);
      p.city = c.id;
      initCityTier(c);
      c.tierPromotedAt = S.T;
      c.wall = maxWall(c);
      rec({ k: 'gain', tile: p.tile, f: S.player, text: p.name + '筑成' });
      log(`${p.name}新县筑成，迁民${cnNum(c.pop)}万户，入我版籍。`, 'big', p.tile);
      built = true;
    }
    if (built) assignTerritory(false);
  }
  function clearCamp(a, by) {
    const p = S.frontier[a.frontier];
    const g = gen(a.gen);
    a.gen = null;
    destroyArmy(a, by);
    p.cleared = true;
    if (g) { g.status = 'gone'; g.loc = null; }
    if (by !== S.player) return;
    if (g) { g.frontierHold = true; p.captive = g.id; }
    const guard = DATA.FRONTIER.guards[p.kind], F = fac(by);
    F.gold += guard.gold;
    F.food += guard.food;
    p.spoils = true;
    S.pending.unshift({ ev: 'frontierSpoils', point: p.id });
    rec({ k: 'gain', tile: p.tile, f: by, text: '夺得钱粮' });
    log(`我军攻破${p.name}，获钱 ${guard.gold}、粮 ${guard.food}。`, 'war', p.tile);
  }
  function campSpoils(id) {
    const p = S.frontier[id];
    if (!p?.spoils) return null;
    const rule = DATA.FRONTIER.guards[p.kind];
    return { name: p.name, rule, g: gen(p.captive), item: rule.items.find(k => !S.itemsTaken[k]) };
  }
  function resolveCampSpoils(id, choice) {
    const reward = campSpoils(id);
    if (!reward || (choice !== 'recruit' && choice !== 'loot')) return;
    const p = S.frontier[id], F = fac(S.player);
    const { g, rule, item } = reward;
    p.spoils = false;
    delete p.captive;
    if (g) delete g.frontierHold;
    if (choice === 'recruit') {
      F.man += rule.man;
      if (g) joinCaptor(g, S.player);
      log(`${p.name}降众入籍，得丁口 ${rule.man}${g ? '，' + g.name + '来归' : ''}。`, 'mil', p.tile);
    } else if (item) {
      S.vault.push(item);
      S.itemsTaken[item] = 1;
      log(`于${p.name}缴获【${DATA.ITEMS[item].name}】，收入府库。`, 'big', p.tile);
    } else {
      F.gold += DATA.FRONTIER.bonusGold;
      F.iron += DATA.FRONTIER.bonusIron;
      log(`清点${p.name}所藏，再得钱 ${DATA.FRONTIER.bonusGold}、铁 ${DATA.FRONTIER.bonusIron}。`, 'mil', p.tile);
    }
  }

  function siteUsable(st, a) {
    if (st.used) return false;
    const T = DATA.SITES[st.type];
    if (T.repeat === 'season') return !(st.cd[a.f] > S.T);
    if (T.repeat === 'gen') return a.gen != null && !st.gens.includes(a.gen);
    if (st.type === 'hermit') return a.gen != null;
    return true;
  }
  function visitSite(a, st) {
    if (!siteUsable(st, a)) return;
    const g = gen(a.gen), F = fac(a.f), me = a.f === S.player;
    let msg = '', short = '', big = false;
    switch (st.type) {
      case 'battlefield': gainExp(g.id, 80); st.gens.push(g.id); msg = `${g.name}凭吊${st.name}，遥想当年金戈铁马，于兵法若有所悟。`; short = '经验+80'; break;
      case 'temple': st.cd[a.f] = S.T + 1; a.morale = moraleCap(a.f); for (const u of a.units) refillUnit(u, Math.min(100, u.s + 20)); msg = `大军驻于${st.name}，将士焚香祈福，士气大振。`; short = '士气全满'; break;
      case 'hermit': {
        st.used = true; big = true;
        const own = skillList(g);
        const pool = DATA.SKILL_POOL.filter(x => !own.includes(x));
        if (own.length < 3 && pool.length) { const sk = pick(pool); applyLevel(g, { k: 'skill', s: sk }); msg = `${g.name}三顾草庐，隐士授以秘策，习得特技【${sk}】。`; short = '特技【' + sk + '】'; }
        else { const k = pick(['tong', 'wu', 'zhi', 'zheng']); g[k] = Math.min(120, g[k] + 4); msg = `${g.name}得隐士指点，${STAT_NAME[k]} +4。`; short = STAT_NAME[k] + '+4'; }
        break;
      }
      case 'ruins': {
        st.used = true; big = true;
        const left = g ? Object.keys(DATA.ITEMS).filter(k => !DATA.ITEMS[k].fieldOnly && !S.itemsTaken[k] && !itemEquipReason(g, k)) : [];
        const id = left.length && Math.random() < 0.75 ? pick(left) : null;
        if (id && equipItem(g, id)) { msg = `于${st.name}掘得宝物【${DATA.ITEMS[id].name}】（${DATA.ITEMS[id].desc}），归${g.name}所有。`; short = '得' + DATA.ITEMS[id].name; }
        else { const v = ri(150, 300); F.gold += v; msg = `于${st.name}掘得金银 ${v} 贯。`; short = '钱+' + v; }
        break;
      }
      case 'volunteers': {
        st.used = true; big = true;
        const n = ri(2, 3); let joined = 0, extra = [];
        for (let i = 0; i < n; i++) { const u = mkUnit(Math.random() < 0.6 ? 'inf' : 'bow', 80); if (a.units.length < armyCap(a)) { a.units.push(u); joined++; } else extra.push(u); }
        if (extra.length) { const c = citiesOf(a.f).sort((x, y) => GEO.dist(x.tile, a.tile) - GEO.dist(y.tile, a.tile))[0]; if (c) c.garrison.push(...extra); }
        msg = `${st.name}豪杰闻王师至，率众来投，得 ${n} 营` + (extra.length ? `（${extra.length} 营因军团已满，归入附近城池）` : '') + '。';
        short = '义军' + n + '营'; break;
      }
      case 'stud': st.cd[a.f] = S.T + 1; F.horse += 15; msg = `于${st.name}收得良马十五匹。`; short = '马+15'; break;
      case 'caravan': { st.used = true; const v = ri(120, 260); F.gold += v; msg = `截获${st.name}，得钱 ${v} 贯。`; short = '钱+' + v; break; }
      case 'granary': st.used = true; F.food += 200; msg = `缴获${st.name}存粮二百石。`; short = '粮+200'; break;
      case 'library': { st.used = true; big = true; const add = F.research ? Math.round(techCost(a.f, F.research) * 0.3) : 120; F.sci += add; msg = `于${st.name}得古籍善本，学士研读，格物大进（文教 +${add}）。`; short = '文+' + add; break; }
    }
    rec({ k: 'gain', tile: st.tile, text: short, f: a.f });
    if (me) S.flags.achievementProgress.visits[st.id] = true;
    if (me) { log(msg, big ? 'big' : 'eco', st.tile); if (big) S.pending.push({ ev: 'info', title: st.name, text: msg }); }
  }
  function continueArmy(aid) { const a = army(aid); if (!a || !a.path || !a.path.length) return []; const r = advance(a); emit('change'); return r; }
  function retreatTile(a, fromTile) {
    let best = -1, bs = -1e9;
    for (const n of GEO.NBR[a.tile]) {
      if (n === fromTile || armyAt(n) || GEO.isWater(n)) continue;
      const o = tileOwner(n);
      if (o && o !== a.f && !allied(a.f, o)) { if (!atWar(a.f, o)) continue; }
      const c = cityAt(n); if (c && c.f !== a.f) continue;
      const s = GEO.dist(n, fromTile) * 2 + (o === a.f ? 3 : 0) + Math.random();
      if (s > bs) { bs = s; best = n; }
    }
    return best;
  }
  function fieldCapture(g, byF, rep) {
    const seized = takeCaptive(g, byF, rep.tile, rep);
    rep.fieldCaptives.push({ name: g.name, from: g.f, by: byF });
    return seized;
  }
  function destroyArmy(a, byF, rep) {
    const g = gen(a.gen);
    releaseCommand(a);
    if (g && !rep?.fieldRescued?.includes(g.id)) {
      const roll = Math.random();
      const famous = g.hist && g.tong >= 90;
      if (roll < 0.35 && byF && byF !== 'rebel') {
        const seized = rep?.fieldCaptives ? fieldCapture(g, byF, rep) : takeCaptive(g, byF, rep?.tile ?? a.tile, rep);
        if (rep && !rep.fieldCaptives) rep.captured = (rep.captured ? rep.captured + '，' : '') + '俘获' + g.name;
        if (byF === S.player && !seized) log(`生擒敌将${g.name}！`, 'war');
        else if (g.f === S.player) log(`${g.name}兵败，为【${fac(byF).name}】所俘！`, 'war');
      }
      else if (roll < 0.45 && !famous) {
        killGeneral(g, '阵亡');
        if (rep?.fieldCaptives) (rep.killedGenerals ||= []).push(g.name);
        else if (rep) rep.result += `，${g.name}阵亡`;
      }
      else { g.status = 'idle'; g.loc = null; }
    }
    S.armies = S.armies.filter(x => x !== a);
    rec({ k: 'die', id: a.id });
  }
  function killGeneral(g, why) {
    if (g.status === 'army') leaveCommand(g);
    if (g.status === 'gov') clearGovernor(city(g.loc));
    if (g.status === 'court' && S.court) { for (const k in S.court.offices) if (S.court.offices[k] === g.id) delete S.court.offices[k]; }
    if (g.f === S.player && g.hist && ['idle','army','gov','court'].includes(g.status)) S.flags.lastOfficerDeath = { gen: g.id, t: S.T };
    if (g.status === 'captive') clearCaptivity(g);
    g.status = 'dead'; g.loc = null; g.busy = null;
    if (g.f === S.player) log(`${g.name}${why}。`, why === '阵亡' ? 'war' : 'info');
  }
  function captureCity(c, f, byArmy, rep) {
    if (c.f !== f && f !== S.player && (steppeProtected(c) || greatPowerBlocks(c, f))) return false;
    const old = c.f, F_old = fac(old), F_new = fac(f);
    const hostileCapital = f === S.player && old !== 'rebel' && old !== f && c.cap;
    const wasCap = c.cap;
    if (old === S.player && f !== old) S.flags.lastCityLoss = S.T;
    if (!S.flags.capLost && old === S.player && f !== old && F_old.capital === c.id) S.flags.capLost = true;
    rec({ k: 'cap', city: c.id, from: old, to: f });
    // 知州
    const g = gen(c.governor);
    if (g) {
      g.status = 'idle'; g.loc = null;
      if (Math.random() < 0.4 && f !== 'rebel') takeCaptive(g, f, c.tile, rep);
    }
    clearGovernor(c);
    for (const a of S.armies.filter(x => x.tile === c.tile && x.f === old)) destroyArmy(a, f);
    for (const order of c.queue) if (order.kind === 'change') {
      const { u } = upgradeSubject(c, order);
      if (u) delete u.training;
    }
    c.garrison = []; c.queue = [];
    const loot = c.pop * 12;
    F_new.gold += loot;
    c.f = f; c.loyalty = 30; c.unrest = 30; c.pop = Math.max(1, c.pop - 1);
    if (old !== f) loseCityTier(c);
    for (const prisoner of S.generals) {
      if (prisoner.status !== 'captive' || prisoner.jail !== c.id) continue;
      if (prisoner.f === f) {
        returnCaptive(prisoner);
        if (f === S.player) log(`王师克复${c.name}，救出${prisoner.name}。`, 'war', c.tile);
      } else {
        // 解交前先清点原看押国所缴之物。
        settleCaptiveItems(prisoner);
        prisoner.capBy = f;
        if (f === S.player) settleCaptiveItems(prisoner, rep);
      }
    }
    c.siegeStart = c.siegeLast = null;
    c.recentCapture = { from: old, t: S.T };
    S._playerThreat = null;
    if (f === S.player && old !== f) {
      const occupation = difficultyRules().occupation;
      c.loyalty = occupation.loyalty; c.unrest = occupation.unrest;
    }
    c.trade = [];
    for (const o of S.cities) o.trade = o.trade.filter(t => !(t === c.id && atWar(o.f, f)));
    c.wall = Math.round(maxWall(c) * 0.3);
    addWarScore(f, old, 8);
    if (wasCap && old !== f) {
      const rest = citiesOf(old).sort((a, b) => b.pop - a.pop);
      if (rest.length) setCapital(rest[0]);
      if (old === S.player && rest.length) log(`都城陷落！朝廷移跸${rest[0].name}。`, 'war');
    }
    if (f === S.player) {
      log(`王师克复${c.name}，缴获钱 ${loot} 贯。`, 'war', c.tile);
      const notice = { ev: 'captured', city: c.id };
      if (byArmy) S.pending.push(notice); // 战后按实况改为处置或撤去。
      else EVENTS.offer(notice, 'battle');
      revealAround(c.tile, 3);
      if (old !== f && old !== 'rebel' && Math.random() < 0.3) EVENTS.offerFormerOfficial(c, F_old.culture);
    }
    if (old === S.player) log(`${c.name}失守于【${F_new.name}】！`, 'war', c.tile, false, { kind: 'cityLost', city: c.id });
    // 天下大事：电脑之间攻城略地
    if (old !== S.player && f !== S.player && old !== f && old !== 'rebel' && f !== 'rebel') {
      const known = fac(S.player).met[f] || fac(S.player).met[old];
      const near = citiesOf(S.player).some(m => GEO.dist(m.tile, c.tile) <= 12);
      if (wasCap && known) log(`【${F_new.name}】攻陷【${F_old.name}】都城${c.name}！`, 'world', c.tile, true);
      else if (near && known) log(`【${F_new.name}】攻取【${F_old.name}】之${c.name}。`, 'world', c.tile);
    }
    if (f === 'rebel' && c.f === 'rebel') { F_new.capital = F_new.capital >= 0 ? F_new.capital : c.id; }
    if (hostileCapital && getRel(S.player, old).marriage) {
      getRel(S.player, old).marriage = null;
      for (const F of Object.values(S.factions)) if (F.alive && !F.rebel && F.id !== old && F.id !== S.player) {
        const ties = getRel(S.player, F.id);
        ties.op = Math.max(-100, ties.op - 5);
      }
      log(`王师克【${F_old.name}】都城，旧姻遂绝，他邦多有离心。`, 'dip', c.tile);
    }
    if (hostileCapital && S.flags.league?.leader === old) dissolveLeague(c);
    if (citiesOf(old).length === 0 && old !== 'rebel') factionDies(old, f, false, rep);
    else if (hostileCapital) conquestOpinion();
    if (f === 'song') EVENTS.erShengReach();
    if (old === S.player || f === S.player) checkVictory();
    if (old !== f) greatPowerCapture(old, f, c, byArmy);
    if (old !== f && mongolCampaign(f) && byArmy) {
      const rule = DATA.MONGOL_RISE;
      if (f !== S.player) F_new.mongolCaptureT = S.T;
      for (let i = 0; i < rule.garrison; i++) {
        const type = i < 2 ? 'mongol_keshig_guard' : 'hbow';
        c.garrison.push(mkUnit(type, 85));
      }
      recordUnits(c);
      if ((F_new.mongolReserveT ?? -Infinity) + rule.reserveInterval > S.T + 1e-9) return true;
      const t = byArmy ? GEO.ring(c.tile, 4).find(t => t !== c.tile && !GEO.isWater(t) && !cityAt(t) && !armyAt(t)) : c.tile;
      if (t != null) {
        const reserve = EVENTS.spawnArmy(f, t, ['hbow', 'hbow', 'hbow', 'hbow'], null, c.name + '分军');
        if (reserve) { reserve.morale = moraleCap(f); F_new.mongolReserveT = S.T; }
      }
    }
    return true;
  }
  function factionDies(f, by, annexed = false, rep) {
    const F = fac(f);
    if (F.alive && f !== S.player && f !== 'rebel' && by === S.player) {
      S.flags.achievementProgress.conquests++;
      conquestOpinion();
    }
    F.alive = false;
    for (const g of S.generals) if (g.status === 'captive' && g.capBy === f) {
      returnCaptive(g);
      if (g.f === S.player && g.status === 'idle') {
        log(by === g.f ? `王师灭【${F.name}】，救回${g.name}。` : `【${F.name}】已亡，${g.name}脱囚归朝。`, 'war');
      } else if (by === g.f && g.status === 'idle') log(`【${fac(by).name}】灭【${F.name}】，救回${g.name}。`, 'world');
    }
    for (const a of S.armies.filter(a => a.f === f)) destroyArmy(a, by);
    for (const g of S.generals) if (g.f === f && (g.status === 'idle' || g.status === 'future')) {
      if (g.status === 'idle' && by && by !== 'rebel' && Math.random() < 0.5) takeCaptive(g, by, city(F.capital)?.tile, rep);
      else if (g.status === 'idle') g.status = 'gone';
      else g.f = by === 'rebel' ? f : g.f; // 未出仕者
    }
    for (const k in S.rel) if (k.split('|').includes(f)) {
      const r = S.rel[k];
      if (r.vassal) endVassalage(r);
      r.war = false; r.ally = false; r.trib = null; r.marriage = null;
      delete r.pacts;
    }
    if (S.flags.league?.leader === f) dissolveLeague();
    else if (leagueMember(f)) leaveLeague(f);
    closeLeagueWave();
    if (f === S.player) {
      S.defeat = true;
      if (S.settlement?.continued) log('社稷倾覆……', 'big');
      else finishGame('defeat');
    }
    else if (!annexed && (fac(S.player).met[f] || by === S.player)) log(`【${F.name}】亡国。`, by === S.player ? 'big' : 'world', null, by !== S.player);
    if (f === 'jin') EVENTS.erShengReach();
  }

  function mutiny(g, armies) {
    for (const a of armies) {
      setDeputy(a.id, null);
      rec({ k: 'die', id: a.id });
      a.f = 'rebel'; a.path = []; a.aiGoal = null; a.mp = 0;
      clearSentry(a);
      a.prog = 0; a.progTo = null; a.progFrac = 0;
      rec({ k: 'new', id: a.id, f: a.f, tile: a.tile, gen: a.gen, n: a.units.length, str: sumStr(a.units, a.f) });
      const c = cityAt(a.tile);
      if (c?.f === S.player) captureCity(c, 'rebel');
    }
    g.f = 'rebel';
    g.rank = 0;
    log(`${g.name}违抗命令，带领全军起兵自立。`, 'war', armies[0].tile);
  }

  // ---------- 将领管理 ----------
  function clearGovernor(c) {
    if (c) { c.governor = null; c.delegated = false; }
  }
  function releaseCommand(a) {
    for (const id of [a.gen, a.deputy]) {
      const g = gen(id);
      if (g?.status === 'army' && g.loc === a.id) { g.status = 'idle'; g.loc = null; }
    }
    a.gen = a.deputy = null;
  }
  function repairCommands() {
    const byId = new Map(S.armies.map(a => [a.id, a]));
    const officers = new Set();
    for (const a of S.armies) {
      for (const role of ['gen', 'deputy']) {
        const g = gen(a[role]), preferred = byId.get(g?.loc);
        const shouldKeepOther = preferred && preferred !== a && preferred.f === g.f &&
          (preferred.gen === g.id || preferred.deputy === g.id);
        if (!g || g.status !== 'army' || g.wound > 0 || g.f !== a.f || officers.has(g.id) || shouldKeepOther) { a[role] = null; continue; }
        officers.add(g.id);
        g.loc = a.id;
      }
      if (a.gen == null && a.deputy != null) { a.gen = a.deputy; a.deputy = null; }
    }
    for (const g of S.generals) if (g.status === 'army' && !officers.has(g.id)) { g.status = 'idle'; g.loc = null; }
  }
  function leaveCommand(g) {
    const a = army(g.loc);
    if (!a) return;
    if (a.deputy === g.id) a.deputy = null;
    if (a.gen !== g.id) return;
    a.gen = a.deputy;
    a.deputy = null;
    if (a.gen != null && a.f === S.player) log(`${gen(a.gen).name}接掌${a.name || g.name + '部'}。`, 'mil', a.tile);
  }
  function setDeputy(aid, gid) {
    const a = army(aid), g = gen(gid);
    if (!a || (gid != null && (a.frontier != null || a.gen == null || !availableIdle(g) || g.wound > 0 || g.f !== a.f || a.gen === gid))) return false;
    const old = gen(a.deputy);
    if (old) { old.status = 'idle'; old.loc = null; }
    a.deputy = gid ?? null;
    if (g) { g.status = 'army'; g.loc = aid; }
    return true;
  }
  function assignGovernor(gid, cid) {
    const g = gen(gid), c = city(cid);
    if (!g || !c || g.busy || g.f !== c.f) return false;
    if (c.governor === gid) return true;
    unassign(gid);
    if (c.governor != null) unassign(c.governor);
    c.governor = gid; g.status = 'gov'; g.loc = cid;
    g.govExp ??= 0;
    return true;
  }
  function unassign(gid) {
    const g = gen(gid);
    if (g.status === 'court' && S.court) { for (const k in S.court.offices) if (S.court.offices[k] === gid) delete S.court.offices[k]; }
    if (g.status === 'gov') clearGovernor(city(g.loc));
    if (g.status === 'army') leaveCommand(g);
    g.status = 'idle'; g.loc = null;
  }
  function setArmyGeneral(aid, gid) {
    const a = army(aid), g = gen(gid);
    if (!a || (gid != null && (!g || g.busy || g.wound > 0 || g.f !== a.f || !['idle', 'army', 'gov', 'court'].includes(g.status)))) return false;
    if (a.gen === gid) return true;
    if (gid == null) { if (a.gen != null) unassign(a.gen); return true; }
    const previous = gen(a.gen);
    if (previous) { previous.status = 'idle'; previous.loc = null; }
    unassign(gid);
    a.gen = gid; g.status = 'army'; g.loc = a.id;
    return true;
  }
  // 由城中守军组建军团
  function formationUnits(c, gid, unitIdx) {
    let elite = 0;
    return [...new Set(unitIdx)].filter(i => c.garrison[i] && c.garrison[i].training == null &&
      (!eliteUnit(c.garrison[i].t) || ++elite <= 3)).sort((a, b) => b - a).slice(0, capFor(gid));
  }
  function formArmy(cid, gid, unitIdx, deputyId = null) {
    const c = city(cid), deputy = gen(deputyId);
    if (!c || armyAt(c.tile)) return null;
    const g = gen(gid);
    if (gid != null && (!g || g.busy || g.f !== c.f || g.wound > 0 || !['idle', 'army', 'gov', 'court'].includes(g.status))) return null;
    if (deputyId != null && (!g || gid === deputyId || !availableIdle(deputy) || deputy.f !== c.f || deputy.wound > 0)) return null;
    const units = formationUnits(c, gid, unitIdx).map(i => c.garrison.splice(i, 1)[0]).reverse();
    if (!units.length) return null;
    if (gid != null) unassign(gid);
    const a = createArmyRaw(c.f, c.tile, units, gid, '');
    if (deputyId != null) setDeputy(a.id, deputyId);
    a.mp = armyMP(a) / 2;
    emit('change');
    return a;
  }
  function woundGeneral(g, seasons) {
    if (g.status === 'army') unassign(g.id);
    g.wound = Math.max(g.wound || 0, seasons);
    if (g.f === S.player) log(`${g.name}受伤，需要休养 ${weeks(g.wound)} 周。`, 'mil');
  }
  function transferToArmy(aid, gidx) {
    const a = army(aid), c = a && cityAt(a.tile);
    if (!c || c.f !== a.f) return false;
    if (a.units.length >= armyCap(a) || !c.garrison[gidx] || c.garrison[gidx].training != null) return false;
    if (eliteUnit(c.garrison[gidx].t) && remainingElite(a) <= 0) return false;
    a.units.push(c.garrison.splice(gidx, 1)[0]);
    clearSentry(a);
    return true;
  }
  function transferToCity(aid, uidx) {
    const a = army(aid), c = a && cityAt(a.tile);
    if (!c || c.f !== a.f || !a.units[uidx] || a.units[uidx].training != null) return false;
    c.garrison.push(a.units.splice(uidx, 1)[0]);
    clearSentry(a);
    if (!a.units.length) disband(aid);
    return true;
  }
  function transferUnits(aid, toArmy, units) {
    const a = army(aid), c = a && cityAt(a.tile);
    if (!c || a.f !== S.player || c.f !== a.f) return 0;
    const source = toArmy ? c.garrison : a.units;
    const order = toArmy ? transferToArmy : transferToCity;
    let moved = 0;
    for (const u of units) {
      const index = source.indexOf(u);
      if (index >= 0 && order(aid, index)) moved++;
    }
    if (moved) {
      recordUnits(c);
      if (army(aid)) recordUnits(a);
    }
    return moved;
  }
  function transferOptions(a, toArmy, units) {
    const valid = units.filter(u => u.training == null);
    if (!toArmy) return valid;
    let elites = Math.max(0, remainingElite(a));
    return valid.filter(u => !eliteUnit(u.t) || elites-- > 0)
      .slice(0, Math.max(0, armyCap(a) - a.units.length));
  }
  function disband(aid) {
    const a = army(aid); if (!a) return;
    if (trainingArmy(a)) return;
    clearSentry(a);
    const c = cityAt(a.tile);
    if (c && c.f === a.f) c.garrison.push(...a.units);
    releaseCommand(a);
    S.armies = S.armies.filter(x => x !== a);
    rec({ k: 'die', id: a.id, quiet: true });
  }
  function enemyAdjacent(tile, f) {
    return GEO.NBR[tile].some(t => {
      const a = armyAt(t);
      return a && atWar(f, a.f);
    });
  }
  function checkedUnits(owner, automated) {
    if (!owner || (!automated && owner.f !== S.player) || !fac(owner.f)?.alive) return null;
    if (owner.units) return army(owner.id) === owner ? owner.units : null;
    return city(owner.id) === owner ? owner.garrison : null;
  }
  function unitIndices(units, indices) {
    return [...new Set(indices)].filter(i => Number.isInteger(i) && i >= 0 && i < units.length);
  }
  function recordUnits(owner) {
    const units = owner.units || owner.garrison;
    rec({ k: 'gain', id: owner.units ? owner.id : null, city: owner.units ? null : owner.id,
      tile: owner.tile, f: owner.f, n: units.length, str: sumStr(units, owner.f), quiet: true });
  }
  const refillResources = { gold: '钱', man: '丁口', horse: '马', iron: '铁' };
  const refillReady = u => u.refT == null || coalitionDue(u.refT + 1);

  function reinforcementInfo(owner, indices = null, automated = false) {
    const units = checkedUnits(owner, automated);
    if (!units) return { ok: false, msg: '此军不可补员' };
    if (owner.units && cityAt(owner.tile)?.f !== owner.f) return { ok: false, msg: '进入本国城池后才能补员' };
    if (owner.battleTurn === S.turn || enemyAdjacent(owner.tile, owner.f)) {
      return { ok: false, msg: owner.units && !supplyStatus(owner).ok ? '临敌不及补员，军中又已断粮' : '临敌不及补员' };
    }
    const selected = indices == null ? units.map((u, i) => i) : unitIndices(units, indices);
    const wounded = selected.filter(i => units[i].s < 100);
    if (!wounded.length) return { ok: false, msg: '兵员已足' };
    const available = wounded.filter(i => refillReady(units[i]));
    if (!available.length || (indices != null && available.length !== wounded.length)) {
      return { ok: false, msg: '最近已补员，要等 13 周才能再次补员' };
    }
    const F = fac(owner.f), cost = { gold: 0, man: 0, horse: 0, iron: 0 };
    const share = 1 - foodStress(F) / 2;
    const goldFactor = automated && owner.f !== S.player ? difficultyRules().refillGold : 1;
    for (const i of available) {
      const u = units[i], base = U[u.t], missing = (100 - u.s) * share / 100;
      cost.gold += base.gold * missing * 1.3 * goldFactor;
      cost.man += base.man * missing * 1.3;
      cost.horse += (base.horse || 0) * missing;
      cost.iron += (base.iron || 0) * missing;
    }
    const missing = Object.keys(cost).filter(k => cost[k] > 0 && F[k] + 1e-9 < cost[k]);
    if (missing.length) return { ok: false, cost, msg: missing.map(k => refillResources[k]).join('、') + '不足' };
    return { ok: true, cost, indices: available, share };
  }
  function reinforceUnits(owner, indices = null, automated = false) {
    const result = reinforcementInfo(owner, indices, automated);
    if (!result.ok) return result;
    const F = fac(owner.f), units = owner.units || owner.garrison;
    for (const [key, amount] of Object.entries(result.cost)) if (amount) F[key] = Math.max(0, F[key] - amount);
    for (const i of result.indices) {
      const u = units[i];
      refillUnit(u, u.s + (100 - u.s) * result.share);
      u.refT = S.T;
    }
    recordUnits(owner);
    return result;
  }

  function consolidationInfo(owner, indices, automated = false) {
    const units = checkedUnits(owner, automated);
    if (!units) return { ok: false, msg: '此军不可合营' };
    if (owner.battleTurn === S.turn) return { ok: false, msg: '本周已经交战，不能合营' };
    const selected = unitIndices(units, indices).sort((a, b) => a - b);
    if (selected.length < 2) return { ok: false, msg: '至少选择两营' };
    if (selected.some(i => units[i].training != null)) return { ok: false, msg: '换装完成后才能合营' };
    const type = units[selected[0]].t;
    if (selected.some(i => units[i].t !== type)) return { ok: false, msg: '兵种不同，不可合营' };
    if (selected.some(i => units[i].s >= 100)) return { ok: false, msg: '请选择尚未满员的营' };
    const strength = selected.reduce((sum, i) => sum + units[i].s, 0);
    const retained = Math.ceil((strength - 1e-9) / 100);
    if (owner.units && DATA.unitBase(type) === 'navy' && retained < selected.length && GEO.isWater(owner.tile)) {
      const navy = units.filter(u => DATA.unitBase(u.t) === 'navy').length;
      if ((navy - selected.length + retained) * 3 < units.length - navy) return { ok: false, msg: '合营后舟师不足以运载全军，请先登岸' };
    }
    return { ok: true, indices: selected, strength, retained };
  }
  function consolidateUnits(owner, indices, automated = false) {
    const result = consolidationInfo(owner, indices, automated);
    if (!result.ok) return result;
    const units = owner.units || owner.garrison;
    const { indices: selected, retained } = result;
    let left = result.strength;
    const xp = measureXP(selected.reduce((sum, i) => sum + (units[i].xp || 0) * units[i].s, 0) / result.strength);
    const lastRefill = selected.reduce((latest, i) => Math.max(latest, units[i].refT ?? -Infinity), -Infinity);
    for (const i of selected.slice(0, retained)) {
      units[i].s = Math.min(100, left);
      units[i].xp = xp;
      units[i].refT = Number.isFinite(lastRefill) ? lastRefill : null;
      left -= units[i].s;
    }
    for (const i of selected.slice(retained).reverse()) units.splice(i, 1);
    if (owner.units) {
      clearSentry(owner);
      owner.mp = Math.min(owner.mp, armyMP(owner));
    }
    recordUnits(owner);
    return result;
  }

  function dismissalReason(owner) {
    if (!owner || owner.f !== S.player || (owner.units ? army(owner.id) !== owner : city(owner.id) !== owner)) return '此军不可遣散';
    if (owner.units && (owner.battleTurn === S.turn || enemyAdjacent(owner.tile, owner.f))) return '临敌不可散军';
    return '';
  }
  function dismissalInfo(owner, idxs) {
    const reason = dismissalReason(owner);
    if (reason) return { ok: false, msg: reason };
    const units = owner.units || owner.garrison;
    const indices = unitIndices(units, idxs);
    if (!indices.length) return { ok: false, msg: '未选兵营' };
    const selected = indices.map(i => units[i]);
    if (selected.some(u => u.training != null)) return { ok: false, msg: '换装中的兵营不可遣散' };
    const home = tileOwner(owner.tile) === S.player ? city(S.tileCity[owner.tile]) : null;
    const man = home ? selected.reduce((n, u) => n + unitCost(home, u.t).man * u.s / 100 * 0.5, 0) : 0;
    return { ok: true, indices, man, abroad: !home, upkeep: owner.units ? armyUpkeep(owner, selected) : null };
  }
  function dismissUnits(owner, idxs) {
    const result = dismissalInfo(owner, idxs);
    if (!result.ok) return result;
    const units = owner.units || owner.garrison;
    for (const i of result.indices.sort((a, b) => b - a)) units.splice(i, 1);
    fac(owner.f).man += result.man;
    if (owner.units) {
      if (units.length) {
        owner.mp = Math.min(owner.mp, armyMP(owner));
        recordUnits(owner);
      } else disband(owner.id);
    }
    return result;
  }
  function mergeIndices(a, units) {
    const places = armyCap(a) - a.units.length, indices = [];
    let elite = remainingElite(a);
    for (let i = 0; i < units.length && indices.length < places; i++) {
      const u = units[i], guard = eliteUnit(u.t);
      if (u.training != null || (guard && elite <= 0)) continue;
      if (guard) elite--;
      indices.push(i);
    }
    return indices;
  }
  function moveMergeUnits(a, units, indices) {
    a.units.push(...indices.map(i => units[i]));
    for (let i = indices.length - 1; i >= 0; i--) units.splice(indices[i], 1);
  }
  function planMerge(a, b) {
    const fail = msg => ({ ok: false, moved: 0, left: b?.units.length ?? 0, msg });
    if (!a || !b) return fail('一军已不在册');
    if (a === b) return fail('不可自并');
    if (a.f !== b.f) return fail('异国军团不可并入');
    if (GEO.dist(a.tile, b.tile) !== 1) return fail('两军不相邻');
    const cap = armyCap(a);
    if (a.units.length >= cap) return fail(`本军已满编（${a.units.length}/${cap} 营）`);
    if (!b.units.length) return fail('对方军团没有可合并的兵营');
    const indices = mergeIndices(a, b.units);
    if (!indices.length) return fail(trainingArmy(b) && b.units.every(u => u.training != null) ? '彼军诸营正在换装' : '背嵬已足三营');
    const moved = indices.length, left = b.units.length - moved;
    const msg = left ? `并入 ${moved} 营，余 ${left} 营留彼军` : `并入 ${moved} 营，合为一军`;
    return { ok: true, moved, left, msg, indices };
  }
  function mergeInfo(aid, bid) {
    const { indices, ...result } = planMerge(army(aid), army(bid));
    return result;
  }
  function mergeArmies(aid, bid) { // b 并入 a（相邻）
    const a = army(aid), b = army(bid), { indices, ...result } = planMerge(a, b);
    if (!result.ok) return result;
    const sourceName = armyName(b);
    moveMergeUnits(a, b.units, indices);
    clearSentry(a); clearSentry(b);
    recordUnits(a);
    if (!b.units.length) { releaseCommand(b); S.armies = S.armies.filter(x => x !== b); rec({ k: 'die', id: b.id, quiet: true }); }
    else recordUnits(b);
    if (a.f === S.player) log(`${sourceName}拨营入${armyName(a)}。${result.msg}。`, 'mil', a.tile);
    return result;
  }
  function nearestJail(f, tile) {
    const capital = city(fac(f)?.capital);
    let best = capital?.f === f ? capital : null, distance = Infinity;
    if (best && tile == null) return best.id;
    for (const c of S.cities) {
      if (c.f !== f) continue;
      if (tile == null) return c.id;
      const steps = GEO.dist(c.tile, tile);
      if (steps < distance) { best = c; distance = steps; }
    }
    return best?.id ?? null;
  }
  function takeCaptive(g, f, tile, rep) {
    if (g.status === 'army' || g.status === 'gov') unassign(g.id);
    g.status = 'captive'; g.capBy = f; g.loc = null; g.busy = null;
    g.jail = nearestJail(f, tile); g.capT = S.T;
    delete g.capRansomT;
    // 我朝战利品须随当场战报呈上，余者待回合末统一清点。
    return f === S.player && settleCaptiveItems(g, rep);
  }
  function clearCaptivity(g) {
    // 同一回合内脱身、释放或转投，先清点尚未结算的俘获。
    settleCaptiveItems(g);
    delete g.capBy; delete g.jail; delete g.capT; delete g.capRansomT;
    g.loc = null;
  }
  function returnCaptive(g) {
    g.status = fac(g.f)?.alive ? 'idle' : 'gone';
    clearCaptivity(g);
  }
  function repairCaptivity(g) {
    if (!fac(g.capBy)?.alive) { returnCaptive(g); return; }
    const jail = city(g.jail);
    if (!jail || jail.f !== g.capBy) g.jail = nearestJail(g.capBy, jail?.tile);
    g.capT ??= S.T;
    g.loc = null;
  }
  function peaceCaptives(a, b) {
    const returning = [], releasing = [];
    for (const g of S.generals) if (g.status === 'captive') {
      if (g.f === a && g.capBy === b) returning.push(g);
      else if (g.f === b && g.capBy === a) releasing.push(g);
    }
    return { returning, releasing };
  }
  function joinCaptor(g, f) {
    if (f === S.player) S.flags.achievementProgress.recruits++;
    clearCaptivity(g);
    g.f = f; g.status = 'idle'; g.loyalty = 55; g.rank = 0;
  }
  function captiveRecruitChance(gid, f = S.player) {
    const g = gen(gid);
    if (!g || g.status !== 'captive' || g.capBy !== f) return null;
    if (g.name === '完颜宗弼') return 0.1;
    return (g.hist ? 0.3 : 0.6) - (g.loyalty > 90 ? 0.2 : 0);
  }
  function recruitCaptive(gid, f) {
    const chance = captiveRecruitChance(gid, f), g = gen(gid);
    if (chance == null) return null;
    if (Math.random() < chance) {
      joinCaptor(g, f);
      return true;
    }
    g.loyalty -= 10;
    return false;
  }
  function bribeTerms(gid, f = S.player) {
    const g = gen(gid);
    if (!g || g.f === 'rebel' || !fac(g.f)?.alive || !atWar(f, g.f) || !(g.loyalty < 50) ||
        !['idle', 'army', 'gov', 'court'].includes(g.status)) return { msg: '只能招降正在与我方交战且忠诚低于 50 的将领' };
    const cost = Math.round(500 + Math.max(g.tong, g.wu, g.zheng, g.zhi) * 16 + (g.rank || 0) * 100);
    const chance = clamp(0.45 + (50 - g.loyalty) / 75 + getRel(f, g.f).op / 250, 0.05, 0.85);
    if (g.bribedT != null && !coalitionDue(g.bribedT + 4)) return { cost, chance, msg: '使者刚回来，一年内不能再次派出' };
    return fac(f).gold < cost ? { cost, chance, msg: '府库不足' } : { cost, chance, ok: true };
  }
  function bribeGeneral(gid, f = S.player) {
    const terms = bribeTerms(gid, f);
    if (!terms.ok) return terms;
    const g = gen(gid);
    fac(f).gold -= terms.cost;
    g.bribedT = S.T;
    const joined = Math.random() < terms.chance;
    const msg = joined ? `${g.name}密受金帛，解印来归。` : `${g.name}受了金帛，终不肯来。`;
    if (joined) {
      unassign(g.id);
      g.f = f; g.loyalty = 55; g.rank = 0;
      if (f === S.player) S.flags.achievementProgress.recruits++;
    }
    if (f === S.player) log(msg, 'dip');
    return { ok: true, joined, msg };
  }
  function releaseCaptive(gid) {
    const g = gen(gid);
    if (!g || g.status !== 'captive') return;
    const by = g.capBy;
    returnCaptive(g);
    if (by && fac(g.f)?.alive) getRel(by, g.f).op += 12;
  }
  function executeCaptive(gid) {
    const g = gen(gid); if (g?.status !== 'captive') return;
    const by = g.capBy;
    g.status = 'dead'; clearCaptivity(g);
    if (by && fac(g.f)?.alive) getRel(by, g.f).op -= 15;
  }
  function ransomCost(g) {
    const base = (g.tong + g.wu + g.zhi + g.zheng) * 1.2 + (g.hist ? 120 : 0);
    const opinion = g.capBy ? clamp(getRel(g.f, g.capBy).op, -100, 100) : 0;
    return Math.round(base * difficultyRules().ransom * (1 - opinion / 500));
  }
  function heldAbroad(g) {
    return g?.status === 'captive' && g.f === S.player && g.capBy !== g.f && fac(g.capBy)?.alive;
  }
  function ransomInfo(g) {
    if (!heldAbroad(g)) return { reason: '此将并未陷于敌国。' };
    const by = g.capBy, cost = ransomCost(g), atWarNow = atWar(g.f, by), r = getRel(g.f, by);
    if (!atWarNow && r.op < -30) return { reason: `【${fac(by).name}】怨意未消，不许赎归。` };
    const chance = atWarNow ? clamp(0.35 + r.op / 200 - Math.max(0, warScore(g.f, by)) / 200, 0, 1) : 1;
    const reason = g.capRansomT != null && Math.round(S.T * 90) - Math.round(g.capRansomT * 90) < 90 ? '13 周内无法再次提出赎回这名将领。'
      : fac(g.f).gold < cost ? '国库不足。' : '';
    return { cost, chance, reason };
  }
  function ransomCaptive(gid) {
    const g = gen(gid), { cost, chance, reason } = ransomInfo(g);
    if (reason) return { ok: false, msg: reason };
    const by = g.capBy, r = getRel(g.f, by);
    g.capRansomT = S.T;
    if (Math.random() >= chance) {
      r.op = clamp(r.op - 5, -100, 100);
      return { ok: false, msg: `【${fac(by).name}】不许赎归，未费国帑，好感 −5。` };
    }
    fac(g.f).gold -= cost; fac(by).gold += cost;
    r.op = clamp(r.op + 5, -100, 100);
    returnCaptive(g);
    const msg = `费钱 ${cost} 贯，赎得${g.name}归朝。`;
    log(msg, 'dip');
    return { ok: true, msg };
  }
  function exchangeOptions(g) {
    if (!heldAbroad(g)) return [];
    const minimum = Math.ceil(ransomCost(g) * 0.8);
    return S.generals.filter(prisoner => prisoner.status === 'captive' && prisoner.f === g.capBy && prisoner.capBy === g.f)
      .map(prisoner => ({ prisoner, cost: Math.max(0, minimum - ransomCost(prisoner)) }));
  }
  function exchangeCaptive(gid, otherId) {
    const g = gen(gid), option = exchangeOptions(g).find(({ prisoner }) => prisoner.id === otherId);
    if (!option) return { ok: false, msg: '无此俘将可换。' };
    const { prisoner, cost } = option;
    if (cost && fac(g.f).gold < cost) return { ok: false, msg: '国库不足。' };
    fac(g.f).gold -= cost; fac(prisoner.f).gold += cost;
    returnCaptive(g); returnCaptive(prisoner);
    const msg = `与【${fac(prisoner.f).name}】交换俘将，${g.name}归朝。`;
    log(msg, 'dip');
    return { ok: true, msg };
  }
  function defectCaptive(g) {
    if (!heldAbroad(g)) return;
    const by = g.capBy;
    joinCaptor(g, by);
    log(`${g.name}在囚受降，已转投【${fac(by).name}】。`, 'dip', null, true);
  }
  function captivityTurn() {
    for (const g of S.generals) {
      if (g.status !== 'captive') continue;
      if (S.newSeason) repairCaptivity(g);
      if (!heldAbroad(g) || g.capT === S.T) continue;
      const cunning = hasSkill(g, '运筹') ? 0.01 : 0;
      const chance = 0.02 + Math.max(0, g.wu - 70) / 1000 + Math.max(0, g.zhi - 70) / 1000 + cunning;
      if (Math.random() < chance * E()) {
        returnCaptive(g);
        log(`${g.name}伺隙脱身，间道归朝。`, 'dip', null, true);
      }
    }
  }

  // ---------- 外交（玩家发起） ----------
  function envoyCost(f) { return Math.round(60 / (1 + (techFx(f).diplo || 0))); }
  function sendEnvoy(f, to) {
    const F = fac(f), k = envoyCost(f);
    if (F.gold < k) return { ok: false, msg: '国库不足' };
    F.gold -= k;
    const r = getRel(f, to);
    const before = r.op;
    const envoy = f === S.player && typeof COURT !== 'undefined' ? COURT.holder('zaixiang') : null;
    r.op = Math.min(100, before + 15 + 7 * (techFx(f).diplo || 0) + Math.round(100 * rankBonus(envoy).strategy));
    if (r.op > before && (r.envoyMerit?.[f] ?? -Infinity) <= S.T - 4 * 7 / 90 + .005) {
      (r.envoyMerit ||= {})[f] = S.T;
      addCivilMerit(envoy, 1, 12);
    }
    return { ok: true, msg: `使者带去厚礼，【${fac(to).name}】好感升至 ${Math.round(r.op)}。` };
  }
  function aiWantsPeace(ai, other) {
    const r = getRel(ai, other);
    const ws = warScore(ai, other);
    const ratio = (totalPower(other) + 1) / (totalPower(ai) + 1);
    let w = -ws * 2 + (ratio - 1) * 40 + fac(ai).warWeary / 3 + r.op / 4;
    if (S.T - fac(ai).lastWar < 6) w -= 25;
    if (other === S.player && r.war && r.marriage?.peaceBonus) w += r.marriage.peaceBonus;
    const plan = other === S.player && typeof COURT !== 'undefined' && COURT.activePlan();
    if (plan?.motion === 'peace' && plan.target === ai) w += 12;
    const league = S.flags.league;
    if (other === S.player && league?.stage === 'war' && ai !== league.leader && leagueMember(ai)) {
      w += atWar(league.leader, other) ? -20 : 25;
    }
    return w;
  }
  function proposePeace(f, to, payTrib, separate = false) {
    if (!atWar(f, to) || !fac(to)?.alive || (separate && (f !== S.player || !leagueMember(to)))) {
      return { ok: false, msg: '此议已不可行。' };
    }
    const w = aiWantsPeace(to, f) + (payTrib ? 30 : 0) + (separate && S.flags.league.leader !== to ? 15 : 0);
    if (w > 10 && (!separate || payTrib)) {
      makePeace(f, to, payTrib ? { from: f, to, amt: payTrib, turns: 20 } : null, { separate });
      return { ok: true, msg: `【${fac(to).name}】许和。` };
    }
    // 对方索要岁币
    if (!payTrib && w > (separate ? -20 : -25)) {
      const amt = Math.round(10 + totalPower(to) / 60);
      return { ok: false, counter: amt, msg: `【${fac(to).name}】要求岁币${tributeText(amt, 20)}，方可议和。` };
    }
    return { ok: false, msg: `【${fac(to).name}】拒绝议和。` };
  }
  function intrigueTerms(f, withFaction) {
    if (f === withFaction || !leagueMember(f) || !leagueMember(withFaction)) return null;
    const zhi = Object.values(S.court?.offices || {}).reduce((best, id) => {
      const g = gen(id);
      return g?.f === S.player && g.status === 'court' ? Math.max(best, g.zhi) : best;
    }, 0);
    const marriage = marriageRecent(f, DATA.MARRIAGE.influence) ? DATA.MARRIAGE.intrigue : 0;
    return { cost: envoyCost(S.player) * 2, chance: clamp(0.35 + zhi / 300 - getRel(f, withFaction).op / 200 + marriage, 0, 1) };
  }
  function intrigue(f, withFaction) {
    const terms = intrigueTerms(f, withFaction), F = fac(S.player);
    if (!terms) return { ok: false, msg: '此计已不可行。' };
    if (F.gold < terms.cost) return { ok: false, msg: '国库不足。' };
    F.gold -= terms.cost;
    if (Math.random() >= terms.chance) {
      const r = getRel(S.player, f);
      r.op = Math.max(-100, r.op - 10);
      return { ok: false, msg: `离间计被【${fac(f).name}】发现，该国对我方好感 −10。` };
    }
    const r = getRel(f, withFaction);
    r.op = Math.max(-100, r.op - 30);
    if (r.op < difficultyRules().coalition.allyAt - 15) {
      r.ally = false;
      delete r.league;
      delete r.coalitionAlly;
      leaveLeague(f);
      return { ok: true, msg: `【${fac(f).name}】与【${fac(withFaction).name}】失和，遂退出合纵。` };
    }
    return { ok: true, msg: `【${fac(f).name}】与【${fac(withFaction).name}】互生嫌隙，两国好感 −30。` };
  }
  function demandTribute(f, to) {
    const ratio = totalPower(f) / (totalPower(to) + 1);
    const r = getRel(f, to);
    if (ratio > 2.2 && !r.war) {
      const amt = Math.max(5, Math.round(citiesOf(to).reduce((s, c) => s + c.pop, 0) * 0.6));
      r.trib = { from: to, to: f, amt, turns: 24 }; r.op -= 25;
      return { ok: true, msg: `【${fac(to).name}】畏我兵威，愿输贡${tributeText(amt, r.trib.turns)}。` };
    }
    r.op -= 10;
    return { ok: false, msg: `【${fac(to).name}】怒斥我使，拒不纳贡。` };
  }
  function proposeAlliance(f, to) {
    const r = getRel(f, to);
    let common = false;
    for (const x in S.factions) if (fac(x).alive && atWar(f, x) && atWar(to, x) && x !== 'rebel') common = true;
    if (r.war) return { ok: false, msg: '正在交战的国家无法结盟。' };
    if (r.op >= 70 || (r.op >= 40 && common)) {
      liveSupply = null;
      r.ally = true;
      delete r.coalitionAlly;
      if (f === S.player && leagueMember(to)) leaveLeague(to);
      return { ok: true, msg: `与【${fac(to).name}】歃血为盟。` };
    }
    return { ok: false, msg: `【${fac(to).name}】婉拒结盟（需好感 70，或 40 且有共同的敌人）。` };
  }
  function isKnownDiplomaticNeighbor(f, neighbors) {
    return !!fac(S.player).met[f] && (neighbors ?? playerDiplomaticNeighbors()).has(f);
  }
  function vassalTerms(f, power = totalPower(S.player), neighbors) {
    if (f === S.player || f === 'rebel' || !fac(f)?.alive || vassalLord(f)) return null;
    if (!isKnownDiplomaticNeighbor(f, neighbors)) return { ok: false, msg: '只能册封已经结识的邻国。' };
    const r = getRel(S.player, f), rules = DATA.VASSAL;
    if (totalPower(f) >= power * rules.power) return { ok: false, msg: '对方国力必须低于我方的四分之一。' };
    if (r.op < rules.opinion && (!r.war || aiWantsPeace(f, S.player) <= 0)) {
      return { ok: false, msg: '好感必须达到 40，或对方与我方交战已久且愿意议和。' };
    }
    return { ok: true };
  }
  function investVassal(f) {
    const terms = vassalTerms(f);
    if (!terms?.ok) return terms || { ok: false, msg: '目前无法册封这个国家。' };
    return sealVassalage(f);
  }
  function sealVassalage(f, p = S.player) {
    const r = getRel(p, f);
    if (r.war) makePeace(p, f);
    if (leagueMember(f)) leaveLeague(f);
    r.vassal = { lord: p, since: S.T };
    r.ally = true;
    delete r.coalitionAlly;
    S._playerThreat = null;
    const msg = p === S.player ? `【${fac(f).name}】受册为藩，奉诏输贡。` : `【${fac(f).name}】受【${fac(p).name}】招抚，称藩输贡。`;
    log(msg, p === S.player ? 'dip' : 'world');
    return { ok: true, msg };
  }
  function annexVassalTo(f, p) {
    if (p === S.player || vassalLord(f) !== p) return false;
    const seats = citiesOf(f);
    for (const c of seats) {
      if (c.governor != null) unassign(c.governor);
      rec({ k: 'cap', city: c.id, from: f, to: p });
      c.f = p;
      loseCityTier(c);
      c.queue = c.queue.filter(q => q.kind !== 'tier');
      c.wall = Math.min(c.wall, maxWall(c));
      c.recentCapture = c.siegeStart = c.siegeLast = null;
      c.lastSiege = null;
    }
    for (const c of S.cities) c.trade = c.trade.filter(t => !atWar(c.f, city(t).f));
    factionDies(f, null, true);
    S._playerThreat = null;
    log(`${fac(p).name}吞并${fac(f).name}，${seats.length} 座城池归该国。`, 'world');
    updateVisibility();
    checkVictory();
    return true;
  }
  function payVassalTributes() {
    const e = E();
    let received = false;
    for (const F of Object.values(S.factions)) {
      const lord = F.alive && fac(vassalLord(F.id));
      if (!lord?.alive) continue;
      const amt = Math.min(Math.max(0, F.gold), (F.income.gold || 0) * DATA.VASSAL.tribute * e);
      F.gold -= amt;
      lord.gold += amt;
      F.income.trib -= amt / e;
      lord.income.trib += amt / e;
      if (amt > 0 && lord.id === S.player) received = true;
    }
    if (received) rec({ k: 'sound', cue: 'coin' });
  }
  function vassalTurn() {
    const p = S.player, rules = DATA.VASSAL, league = S.flags.league;
    const recent = S.flags.songDefeats.filter(t => !coalitionDue(t + 2)).length;
    for (const F of Object.values(S.factions)) {
      const f = F.id;
      if (!F.alive || vassalLord(f) !== p) continue;
      const r = getRel(p, f), tribute = r.trib;
      if (league?.stage === 'war' && recent >= rules.defeats && r.op < 10 &&
          tribute?.from === f && tribute.to === p && tribute.amt > (F.income.gold || 0) * rules.extra &&
          Math.random() < rules.unrest) {
        endVassalage(r);
        log(`【${F.name}】不堪重贡，宣布自立。`, 'dip');
        if (league.members.length < difficultyRules().coalition.waveMax && coalitionCandidate(f)) {
          for (const m of league.members) bindLeague(f, m);
          league.members.push(f);
          S.flags.leagueWave.members.push(f);
          declareWar(f, p, true, true);
          log(`【${F.name}】自立后从诸国合纵，举兵犯境。`, 'war');
        }
      }
    }
  }

  // ---------- 宗室联姻 ----------
  function marriageRecent(f, seasons) {
    const marriage = S.rel[relKey(S.player, f)]?.marriage;
    return !!marriage && !coalitionDue(marriage.t + seasons);
  }
  function marriageProtects(f) {
    const marriage = S.rel[relKey(S.player, f)]?.marriage;
    return !!marriage && !coalitionDue(marriage.t + (marriage.protection ?? DATA.MARRIAGE.protection));
  }
  function marriageConflict(f) {
    const partners = Object.values(S.factions).filter(o => o.id !== f && o.alive && pact(f, o.id, 'defense')?.foe === S.player);
    if (!partners.length) return '';
    return `【${fac(f).name}】与${partners.map(o => `【${o.name}】`).join('、')}立有针对我朝的共守约。若成婚，姻亲护约在先，共守约仍在，护约期内不得依共守向我朝出兵。`;
  }
  function marriageTerms(f) {
    const p = S.player, rules = DATA.MARRIAGE;
    if (f === p || f === 'rebel' || !fac(f)?.alive || !fac(p).met[f]) return null;
    const r = getRel(p, f);
    let reason = null;
    if (r.war || r.op < rules.opinion) reason = '两国必须停战，且好感达到 30。';
    else if (!S.court?.clan?.brides) reason = '目前没有可安排联姻的宗室女子。';
    else if (fac(p).gold < rules.cost) reason = '国帑不足。';
    return { ok: reason == null, cost: rules.cost, msg: reason, conflict: reason ? '' : marriageConflict(f) };
  }
  function bindMarriage(f, opinion, terms = {}) {
    const r = getRel(S.player, f);
    S.court.clan.brides--;
    r.op = clamp(r.op + opinion, -100, 100);
    r.marriage = { t: S.T, ...terms };
    if (!r.war && leagueMember(f) && S.flags.league.stage === 'ally') leaveLeague(f);
  }
  function marry(f, confirmed = false) {
    const terms = marriageTerms(f);
    if (!terms?.ok) return terms || { ok: false, msg: '此邦不可议婚。' };
    if (terms.conflict && !confirmed) return { ok: false, msg: terms.conflict };
    fac(S.player).gold -= terms.cost;
    bindMarriage(f, 25);
    const msg = `宗室女子嫁到【${fac(f).name}】，两国结为姻亲。`;
    log(msg, 'dip');
    return { ok: true, msg };
  }
  function marriageTribute(f) { return Math.round(10 + totalPower(f) / 100); }
  function marriageRequestTerms(f) {
    const our = fac(S.player), rules = difficultyRules();
    const cost = Math.ceil(Math.max(150, (our.income.gold || 0) * 0.5) * rules.coalition.giftMult);
    return { cost, enabled: our.gold >= cost && !!S.court?.clan?.brides,
      war: atWar(S.player, f), protection: rules.requestProtection,
      conflict: atWar(S.player, f) ? '' : marriageConflict(f) };
  }
  function answerMarriageRequest(f, answer, amount) {
    const p = S.player, clan = S.court?.clan;
    if (!clan?.brides || !fac(f)?.alive) return;
    const r = getRel(p, f);
    if (answer === 'accept') {
      const terms = marriageRequestTerms(f);
      if (!terms.enabled) return false;
      fac(p).gold -= terms.cost;
      bindMarriage(f, 30, terms.war ? { protection: 0, peaceBonus: 20 } : { protection: terms.protection });
      COURT.marriageDecree(-6, -10, -5);
    } else if (answer === 'refuse') {
      r.op = Math.max(-100, r.op - 30);
      COURT.marriageDecree(4, 0, 5);
      if (!r.war && Math.random() < DATA.MARRIAGE.reprisal) S.flags.marriageReprisal = { f, t: S.T + 1 };
    } else {
      r.trib = { from: p, to: f, amt: amount ?? marriageTribute(f), turns: DATA.MARRIAGE.tributeSeasons };
      r.op = Math.min(100, r.op + 10);
    }
  }
  function canAcceptMarriageHeir(f) {
    if (!fac(f)?.alive || vassalLord(f)) return false;
    const marriage = getRel(S.player, f).marriage, rules = DATA.MARRIAGE;
    return !!marriage && coalitionDue(marriage.t + rules.heirSeasons) &&
      totalPower(f) < totalPower(S.player) * rules.heirPower && isKnownDiplomaticNeighbor(f);
  }
  function acceptMarriageHeir(f) {
    if (!canAcceptMarriageHeir(f)) return { ok: false, msg: '此议已不可行。' };
    return sealVassalage(f);
  }
  function playerBorders() {
    return landBorders(citiesOf(S.player), new Set([S.player]));
  }
  function playerDiplomaticNeighbors() {
    const near = playerBorders(), p = S.player;
    if ((p === 'song' || p === 'liuqiu') && fac('song')?.alive && fac('liuqiu')?.alive) {
      const port = S.cities.find(c => c.name === '泉州' && c.f === 'song');
      if (port && citiesOf('liuqiu').some(c => c.port && port.seas.some(sea => c.seas.includes(sea)))) {
        near.add(p === 'song' ? 'liuqiu' : 'song');
      }
    }
    return near;
  }
  function marriageTurn() {
    const p = S.player, rules = DATA.MARRIAGE, clan = S.court?.clan;
    if (!clan || !fac(p).alive) return;
    const refill = Math.floor((Math.round(S.T * 90) - Math.round(clan.t * 90)) / (rules.refill * 90));
    if (refill > 0) {
      clan.brides = Math.min(rules.bridesMax, clan.brides + refill);
      clan.t += refill * rules.refill;
    }
    const flags = S.flags, reprisal = flags.marriageReprisal;
    if (reprisal && coalitionDue(reprisal.t)) {
      flags.marriageReprisal = null;
      if (fac(reprisal.f)?.alive && !pact(reprisal.f, p, 'iron')) declareWar(reprisal.f, p);
    }
    for (const [f, t] of Object.entries(flags.marriageDefeats)) {
      if (!fac(f)?.alive || coalitionDue(t + rules.defeatWindow)) delete flags.marriageDefeats[f];
    }
    if (clan.brides && (flags.marriageAsked == null || coalitionDue(flags.marriageAsked + rules.demandCool)) &&
        !S.pending.some(q => q.ev === 'marriageRequest')) {
      const canAsk = f => fac(f)?.alive && !vassalLord(f) && (flags.marriageAskedFrom[f] == null ||
        coalitionDue(flags.marriageAskedFrom[f] + rules.countryDemandCool));
      const willing = Object.entries(flags.marriageDefeats).sort((a, b) => b[1] - a[1]);
      let from = willing.find(([f]) => canAsk(f))?.[0];
      if (!from && S.newSeason) {
        let power = playerThreat().power * rules.demandPower;
        for (const f of playerBorders()) if (canAsk(f)) {
          const strength = totalPower(f);
          if (strength > power) { power = strength; from = f; }
        }
      }
      if (from) {
        meet(p, from, true);
        flags.marriageAsked = S.T;
        flags.marriageAskedFrom[from] = S.T;
        S.pending.push({ ev: 'marriageRequest', from, amt: marriageTribute(from) });
      }
    }
    for (const f of Object.keys(fac(p).met)) {
      const marriage = S.rel[relKey(p, f)]?.marriage;
      if (marriage && !marriage.heirAsked && canAcceptMarriageHeir(f) && Math.random() < rules.heirChance * E()) {
        marriage.heirAsked = true;
        S.pending.push({ ev: 'marriageHeir', from: f });
      }
    }
  }

  // ---------- 视野 ----------
  function armySight(a) { return a.units.some(u => TC.groups[u.t] === 'cav') ? 3 : 2; }
  function revealAround(t, r) {
    for (const x of GEO.ring(t, r)) {
      S.explored[x] = 1; S.visible[x] = 1;
      const o = tileOwner(x); if (o && o !== S.player) meet(S.player, o);
    }
  }
  function citySight(c) { return (c.pop >= 10 ? 3 : 2) + (bldFx(c).sight || 0); }
  function beaconThreat(c) {
    return c.buildings.beacon ? S.armies.find(a => a.f !== c.f && atWar(a.f, c.f) &&
      GEO.dist(a.tile, c.tile) <= citySight(c)) : null;
  }
  function beaconWarnings() {
    for (const c of citiesOf(S.player)) {
      const foe = beaconThreat(c);
      if (foe && !c.beaconAlert) log(`${c.name}的烽燧发现${fac(foe.f).name}军队靠近。`, 'war', c.tile);
      c.beaconAlert = !!foe;
    }
  }
  function updateVisibility() {
    S.visible.fill(0);
    for (const c of S.cities) if (c.f === S.player) revealAround(c.tile, citySight(c));
    for (const a of S.armies) if (a.f === S.player) revealAround(a.tile, armySight(a));
    for (const c of S.cities) if (c.f === S.player) for (const t of c.trade) revealAround(city(t).tile, 1);
    for (const c of S.cities) if (c.f !== S.player && c.trade.some(t => city(t).f === S.player)) revealAround(c.tile, 1);
    for (const a of S.armies) if (a.f !== S.player && S.visible[a.tile]) meet(S.player, a.f);
  }

  // ---------- 科技 ----------
  function availableTechs(f) {
    const out = [];
    for (const id in TECH) {
      if (hasTech(f, id)) continue;
      const t = TECH[id];
      if (t.req && !t.req.every(r => hasTech(f, r))) continue;
      out.push(id);
    }
    return out;
  }
  const ERA_COST = { 1: 1, 2: 1.3, 3: 2.1 }; // 后期时代加价，见 BALANCE_REPORT 第六批
  function techCost(f, id) {
    const n = Object.keys(fac(f).techs).length;
    const era = TECH[id].era || 1;
    const cut = 1 - 0.2 * (fac(f).techLessons[id] || 0);
    return Math.round(TECH[id].cost * 5 * (1 + n * 0.05) * (ERA_COST[era] || 1) * cut);
  }
  function setResearch(f, id) { fac(f).research = id; }

  // ---------- 回合结算 ----------
  function factionUpkeep(f, cities = citiesOf(f)) {
    const total = { gold: 0, food: 0, governance: 0 };
    const foodMul = supplyMultiplier(f);
    for (const a of S.armies) if (a.f === f && a.frontier == null) armyUpkeep(a, a.units, foodMul, total);
    for (const c of cities) {
      total.gold += Object.keys(c.buildings).length * 0.5;
      const cap = garrisonCap(c);
      c.garrison.forEach((u, i) => {
        const over = i >= cap;
        total.gold += (over ? 1.6 : 0.8);
        total.food += (over ? 1 : 0.5) * foodMul;
      });
    }
    total.gold += S.generals.filter(g => g.f === f && ['idle', 'army', 'gov', 'court'].includes(g.status)).length * 2;
    if (f === S.player) total.governance = total.gold * Math.max(0, cities.length - 40) * difficultyRules().debt.governance;
    return total;
  }
  function cityPromotionText(name, before, tier) { return `${name}由${before}升${TIERS[tier].name}`; }
  function log(text, type, tile, hot, details) {
    const e = { t: S.turn, d: dateStr(), text, type: type || 'info', ...details };
    if (tile != null && tile >= 0) e.tile = tile;
    if (hot) e.hot = true; // 天下大事：回合结束时弹出提示
    S.log.push(e);
    if (S.log.length > 400) S.log.shift();
    emit('log', e);
  }

  function recoverUnits(F, units, amount) {
    const multiplier = F.id === 'rebel' ? 0 : F.id === S.player ? 1 : difficultyRules().regenMan;
    let cost = 0;
    if (multiplier) for (const u of units) {
      if (u.s < 100) cost += Math.min(100 - u.s, amount) * U[u.t].man * multiplier / 100;
    }
    const available = Math.max(0, F.man);
    const ratio = cost > 0 ? Math.min(1, available / cost) : 1;
    if (ratio < 1 && F.id === S.player && !S.flags.regenManWarned) {
      S.flags.regenManWarned = true;
      log('丁口匮乏，诸营不得补员', 'regen', null, true);
    }
    if (cost > 0) F.man = Math.max(0, available - cost * ratio);
    if (ratio <= 0) return false;
    let changed = false;
    for (const u of units) if (u.s < 100) {
      refillUnit(u, u.s + Math.min(100 - u.s, amount) * ratio);
      changed = true;
    }
    return changed;
  }

  function foodStorage(f, cities = citiesOf(f)) {
    return 300 + cities.reduce((total, c) => total + c.pop * 12 + (bldFx(c).storage || 0), 0);
  }
  function foodStress(F) {
    return F.food >= 0 || F.rebel ? 0 : F.id === S.player ? 1 : difficultyRules().debt.aiFoodStress;
  }
  function desertForFood(F, units, stress) {
    if (!stress || F.foodDeficitDays < 28 || !units.length) return false;
    const keep = 1 - Math.min(0.5, 0.02 * stress * S.scale / 7);
    for (const u of units) u.s *= keep;
    return true;
  }
  function processFaction(f, tributeRelations, automated) {
    const F = fac(f);
    if (!F.alive) return;
    const cs = citiesOf(f);
    if (!cs.length && f !== 'rebel') { factionDies(f, null); return; }
    const markets = pactIncome(f);
    let goldIn = markets, foodIn = 0, sciIn = 0, popTot = 0, prodTot = 0;
    const e = E();
    const player = f === S.player, rules = difficultyRules(), stress = foodStress(F);
    const aiShortage = (!player || automated) && !F.rebel && AI.foodBudgetTight(F);
    F.foodDeficitDays = stress ? (F.foodDeficitDays || 0) + S.scale : 0;
    for (const c of cs) {
      governExp(c, GOVERN_SERVICE * e);
      const y = cityYield(c);
      goldIn += y.gold; sciIn += y.sci; popTot += c.pop; prodTot += y.prod;
      // 生长
      const surplus = y.food - y.foodNeed;
      c.store = Math.min(growthTh(c) + (bldFx(c).storage || 0), c.store + surplus * e);
      foodIn += Math.round(c.pop * 0.5 + Math.max(0, surplus - y.granaryFood) * 0.3) + y.granaryIntake;
      const th = growthTh(c);
      if (c.store >= th && c.pop < cityTier(c).pop) { c.pop++; c.store = 0; }
      else if (c.store < -10) {
        if (bldFx(c).noFamine) c.store = 0;
        else { c.pop = Math.max(1, c.pop - 1); c.store = 0; if (f === S.player) log(`${c.name}粮食不足，人口减少。`, 'eco'); }
      }
      if (stress && F.food <= -30 && c.pop > 1 && !bldFx(c).noFamine && Math.random() < rules.debt.famine * stress * e) {
        c.pop--;
        if (player) log(`${c.name}因缺粮减少一万人口。`, 'eco', c.tile);
      }
      // 生产
      let q = c.queue[0];
      while (q?.kind === 'elite' && army(q.army)?.f !== c.f) {
        dequeue(c.id, 0);
        if (player) log(`${c.name}原领兵军团已撤，背嵬军资退归府库。`, 'eco', c.tile);
        q = c.queue[0];
      }
      let change = q?.kind === 'change' ? upgradeSubject(c, q) : null;
      if (change && (!change.u || change.owner.tile !== c.tile || change.owner.f !== f)) {
        dequeue(c.id, 0);
        if (player) log(`${c.name}正在换装的营已解散，换装费用已退还府库。`, 'eco', c.tile);
        q = c.queue[0];
        change = q?.kind === 'change' ? upgradeSubject(c, q) : null;
      }
      const reinforce = q?.kind === 'elite' ? army(q.army) : null;
      if (q && (!aiShortage || !['u', 'elite', 'change'].includes(q.kind)) &&
          (q.kind !== 'elite' || (eliteOrder(reinforce, false).c === c && reinforce.units.length < armyCap(reinforce) &&
          reinforce.units.filter(u => eliteUnit(u.t)).length < 3)) &&
          (q.kind !== 'change' || (c.buildings.barracks && change.u && change.owner.tile === c.tile && change.owner.f === f &&
            (q.id !== 'elite' || !change.owner.units || (eliteOrder(change.owner, false).c === c && change.owner.units.filter(u => eliteUnit(u.t)).length < 3)) &&
            (q.id !== 'beiwei_guard' || guardRefitReady(change.owner))))) {
        const speed = !player && q.kind === 'u' ? rules.command.recruitSpeed ?? 1 : 1;
        q.prog += q.timed ? 1 : y.prod * e * speed;
        if (q.prog >= q.cost) {
          c.queue.shift();
          if (q.kind === 'b') { c.buildings[q.id] = q.level || 1; if (q.id === 'walls') c.wall = maxWall(c);
            if (player) log(`${c.name}${B[q.id].name}${q.level ? '升到 ' + q.level + ' 级' : '已建成'}。`, 'eco');
            governExp(c, 4); }
          else if (q.kind === 'work') {
            (c.works ||= {})[q.id] = { f, date: dateStr() };
            governExp(c, 12, '完成大工程');
            if (player) {
              S.flags.achievementProgress.works++;
              const text = `${c.name}${DATA.GREAT_WORKS[q.id].name}竣工。`;
              log(text, 'eco', c.tile);
              S.pending.push({ ev: 'info', title: '工程竣工', text });
            }
          }
          else if (q.kind === 'tier' && q.id === c.tier + 1 && !c.cap) {
            const before = cityTier(c).name;
            c.tier = q.id;
            governExp(c, 8, '城市升级完成');
            if (player) {
              log(cityPromotionText(c.name, before, c.tier) + '。', 'eco', c.tile);
              c.tierPromotedAt = S.T + e;
              if (c.tier >= 2) S.pending.push({ ev: 'cityPromotion', city: c.id, before, tier: c.tier });
            }
          }
          else if (q.kind === 'elite') {
            reinforce.units.push(mkUnit('elite'));
            recordUnits(reinforce);
            if (player) log(`${armyName(reinforce)}已招募一营背嵬军。`, 'mil', c.tile);
          } else if (q.kind === 'change') {
            change.u.t = q.id;
            delete change.u.training;
            recordUnits(change.owner);
            if (player) log(`${c.name}练成${U[q.id].name}一营。`, 'mil', c.tile);
          } else if (q.kind === 'u') {
            const u = mkUnit(q.id, 100);
            c.garrison.push(u);
            c.pop = Math.max(1, c.pop - (U[q.id].man >= 5 ? 0 : 0));
            if (f === S.player) log(`${c.name}招募了一营${U[q.id].name}。`, 'mil');
          }
        }
      }
      // 民心
      c.unrest = Math.max(0, c.unrest - 2 * e);
      const tg = loyaltyTarget(c);
      const loyalty = c.loyalty + clamp(tg - c.loyalty, -4 * e, 4 * e);
      setCityLoyalty(c, Math.max(0, loyalty - rules.debt.hunger * stress * e * (1 - (bldFx(c).disaster || 0))));
      // 城防恢复
      const mw = maxWall(c);
      const besieged = GEO.NBR[c.tile].some(n => { const a = armyAt(n); return a && atWar(a.f, f); });
      if (!besieged) c.wall = Math.min(mw, c.wall + Math.max(3, mw * 0.1) * e / (1 - officeBonus(f, 'gongbu')));
      // 守军休整
      const deserted = desertForFood(F, c.garrison, stress);
      if (deserted) c.garrison = c.garrison.filter(u => u.s >= 8);
      const recovered = !besieged && recoverUnits(F, c.garrison, DATA.UNIT_RECOVERY.garrison * e * (1 - stress / 2));
      if (deserted || recovered) recordUnits(c);
      // 民变
      const revolt = (c.loyalty < 25 ? 0.12 : 0) + (c.loyalty < 45 ? rules.occupation.revolt * occupationPressure(c) + governorEffects(gen(c.governor)).unrest : 0);
      if (revolt > 0 && f !== 'rebel' && Math.random() < revolt * e) rebellion(c);
    }
    // 军费
    const { gold: upGold, food: upFood, governance } = factionUpkeep(f, cs);
    // 岁币
    let trib = 0, received = false;
    for (const r of tributeRelations) {
      if (!r.trib) continue;
      if (r.trib.from === f) {
        trib -= r.trib.amt;
        if (f === S.player && r.trib.amt > 0) S.flags.achievementProgress.paidTribute = true;
      }
      if (r.trib.to === f) {
        trib += r.trib.amt;
        if (player && r.trib.amt > 0) received = true;
      }
    }
    if (received) rec({ k: 'sound', cue: 'coin' });
    const st = strategicIncome(f);
    F.income = { gold: Math.round(goldIn), markets, upkeep: Math.round(upGold + governance), governance: Math.round(governance), trib, food: foodIn, foodUp: Math.round(upFood), sci: Math.round(sciIn * 10) / 10, horse: st.horse, iron: st.iron, man: Math.round(popTot * 0.12 * 10) / 10, prod: prodTot };
    F.gold += (goldIn - upGold - governance + trib) * e;
    const foodCap = foodStorage(f, cs);
    F.food = Math.min(Math.max(foodCap, F.food), F.food + (foodIn - upFood) * e);
    completeUnitStudies(F, aiShortage);
    if (F.food >= 0) F.foodDeficitDays = 0;
    F.man = Math.min(popTot * 1.6 + 20, F.man + popTot * 0.12 * e);
    F.horse = Math.min(300, F.horse + st.horse * e);
    F.iron = Math.min(300, F.iron + st.iron * e);
    if (F.food < -50) F.food = -50;
    if (F.gold < -200) F.gold = -200;
    // 科研
    if (!F.research || hasTech(f, F.research)) F.research = null;
    if (!F.research && f === S.player) { const av = availableTechs(f).sort((a, b) => TECH[a].cost - TECH[b].cost); if (av.length) { F.research = av[0]; log(`官员已开始研究【${TECH[av[0]].name}】（可于科技中更改）。`, 'sci'); } }
    if (F.research) {
      F.sci += sciIn * e;
      const cost = techCost(f, F.research);
      if (F.sci >= cost) {
        F.sci -= cost; F.techs[F.research] = 1;
        if (f === S.player) { S.flags.lastStudy = { id: F.research, t: S.T }; log(`完成研究：【${TECH[F.research].name}】。`, 'sci'); }
        else if (f !== 'rebel' && rules.eraRecruit) F.pendingRecruitEra = Math.max(F.pendingRecruitEra || 1, TECH[F.research].era || 1);
        F.research = null;
      }
    } else F.sci += sciIn * 0.5 * e;
    if (!aiShortage && F.pendingRecruitEra > F.recruitEra) {
      F.recruitEra = F.pendingRecruitEra;
      delete F.pendingRecruitEra;
      const ordered = cs.slice().sort((a, b) => b.pop - a.pop);
      for (let i = 0; i < rules.eraRecruit; i++) {
        const c = ordered.find(c => c.garrison.length < garrisonCap(c)) || ordered[i % ordered.length];
        c.garrison.push(mkUnit(i % 2 ? 'bow' : DATA.NOMAD[F.culture] && c.buildings.stable ? 'cav' : 'inf'));
      }
    }
    // 厌战
    let wars = 0;
    for (const x in S.factions) if (x !== f && fac(x).alive && x !== 'rebel' && atWar(f, x)) wars++;
    F.warWeary = clamp(F.warWeary + (wars ? 0.8 * wars : -3) * e, 0, 160);
    F.score = popTot + cs.length * 5 + Object.keys(F.techs).length * 3;
  }

  function rebellion(c) {
    const n = Math.max(2, Math.floor(c.pop / 3));
    let t = -1;
    for (const x of GEO.ring(c.tile, 2)) if (x !== c.tile && !GEO.isWater(x) && !armyAt(x) && !cityAt(x)) { t = x; break; }
    if (t < 0) return;
    const R = fac('rebel'); R.alive = true;
    const g = randomGeneral('rebel', 'mil', 40);
    createArmyRaw('rebel', t, Array.from({ length: n }, () => mkUnit(Math.random() < 0.7 ? 'inf' : 'bow', 80)), g.id, '');
    c.loyalty = 40; c.pop = Math.max(1, c.pop - 1);
    if (c.f === S.player) log(`${c.name}民变蜂起，乱民聚众 ${n * 500} 人！`, 'war', c.tile);
  }

  const expeditionRates = Object.fromEntries(Object.entries(TC.expedition.rates).map(([key, rate]) => [T[key], rate]));
  function expeditionTime(tt) {
    const e = E();
    if (tt !== T.TUNDRA) return e;
    // 军需先于历日推进结算。跨季一步只计其中落在冬季的天数。
    const start = S.doy / 90;
    return Math.max(0, Math.min(4, start + e) - Math.max(3, start));
  }
  function expeditionRate(a) {
    const tt = GEO.terrain[a.tile], rate = expeditionRates[tt];
    if (!TC.expedition.enabled || !rate || tileOwner(a.tile) === a.f || cityAt(a.tile)?.f === a.f) return 0;
    const culture = fac(a.f).culture;
    if ((tt === T.DESERT || tt === T.TUNDRA) && DATA.NOMAD[culture]) return 0;
    if (tt === T.JUNGLE && TC.expedition.jungleCultures.includes(culture)) return 0;
    return expeditionTime(tt) > 0 ? rate : 0;
  }
  function expeditionRetention(rate, time) {
    if (time === 1) return 1 - rate;
    // 水土损耗至多每季 3%，二项式十项后的截断误差低于双精度的末位。
    // 只用基本运算，避免分数幂在各版引擎的末位差异累入兵力。
    let retained = 1, term = 1;
    for (let k = 1; k <= 10; k++) {
      term *= (k - 1 - time) * rate / k;
      retained += term;
    }
    return retained;
  }
  function warnExpedition(a, rate) {
    if (rate && !a.expeditionWarned) {
      const terrain = GEO.TERRAIN[GEO.terrain[a.tile]].name;
      log(`${armyName(a)}屯于境外${terrain}，水土不服，每周损员约 ${+((1 - Math.pow(1 - rate, 7 / 90)) * 100).toFixed(2)}%。`, 'mil', a.tile);
    }
    a.expeditionWarned = !!rate;
  }
  function armyUpkeepTurn() {
    const e = E();
    const debt = difficultyRules().debt;
    for (const a of S.armies) {
      if (a.frontier != null) continue;
      const F = fac(a.f);
      const territory = tileOwner(a.tile), own = territory === a.f;
      const inCity = cityAt(a.tile)?.f === a.f;
      if (inCity) a.supplySince = null;
      const cut = a.supplySince != null;
      const hungry = cut && coalitionDue(a.supplySince + e);
      const hunger = hungry ? supplyLossFactor(a.f) * e : 0;
      const rates = DATA.UNIT_RECOVERY;
      const recovery = inCity ? rates.city : own ? rates.home : allied(a.f, territory) ? rates.ally : 0;
      let penalty = 0;
      if (!own && !inCity) {
        let nd = 99;
        for (const c of S.cities) if (c.f === a.f) nd = Math.min(nd, GEO.dist(c.tile, a.tile));
        if (nd > 8) penalty += 4;
        if (!TC.expedition.enabled && GEO.terrain[a.tile] === T.DESERT) penalty += 3;
      }
      const stress = foodStress(F);
      if (F.gold < 0) { penalty += 3; a.morale -= (a.f === S.player ? debt.morale : 5) * e; }
      // 周制原先加倍正回复，负回复照旧。换算到每季后保留这条损耗界线。
      const heal = (cut ? 0 : Math.max(0, recovery - 2 * penalty) * (1 - stress / 2)) - Math.max(0, penalty - recovery / 2);
      const hk = e;
      const rate = expeditionRate(a);
      const deserted = desertForFood(F, a.units, stress);
      if (deserted && a.f === S.player && F.foodDeficitDays - S.scale < 28) {
        log(`${armyName(a)}已缺粮四周，有士兵逃离。`, 'mil', a.tile);
      }
      if (a.f === S.player) warnExpedition(a, rate);
      const retained = (rate ? expeditionRetention(rate, expeditionTime(GEO.terrain[a.tile])) : 1) * (1 - .03 * hunger);
      let changed = !!rate || deserted;
      if (heal > 0) {
        if (retained !== 1) for (const u of a.units) u.s *= retained;
        changed = recoverUnits(F, a.units, heal * hk) || changed;
      } else {
        for (const u of a.units) {
          const strength = Math.max(1, u.s * retained + heal * hk);
          if (strength !== u.s) changed = true;
          u.s = strength;
        }
      }
      const oldCount = a.units.length;
      a.units = a.units.filter(u => u.s >= 8);
      if (changed || a.units.length !== oldCount) recordUnits(a);
      if (a.f === S.player && F.gold <= -100 && a.units.length && Math.random() < debt.desertion * e) {
        const weakest = a.units.reduce((index, u, i) => u.s < a.units[index].s ? i : index, 0);
        a.units.splice(weakest, 1);
        rec({ k: 'gain', tile: a.tile, f: a.f, text: '欠饷逃卒' });
        log(`${armyName(a)}欠饷，逃散一营。`, 'mil', a.tile);
      }
      a.morale = Math.min(moraleCap(a.f), a.morale + rankBonus(gen(a.gen)).morale);
      const mr = 5 + (techFx(a.f).morale || 0) + (a.f === S.player && S.court && typeof COURT !== 'undefined' ? COURT.bonus('shumi') * 20 : 0);
      const moraleRecovery = (a.morale < 75 ? mr : 1) * e * (weakCommand(gen(a.gen)) < 1 ? 0.5 : 1);
      const fortRecovery = inCity && fortified(a, S.T + e) ? 1.5 : 1;
      const front = F.food >= 0 && typeof COURT !== 'undefined' && COURT.frontArmy(a);
      const frontMorale = front ? 3 * e * termShare(front.until) : 0;
      a.morale = clamp(a.morale + (cut ? -8 * hunger : moraleRecovery * fortRecovery + frontMorale), 5, moraleCap(a.f));
      a.mp = armyMP(a);
      if (a.progTo != null && (!a.path || a.path[0] !== a.progTo || GEO.dist(a.tile, a.progTo) !== 1)) { a.prog = 0; a.progTo = null; a.progFrac = 0; }
    }
    S.armies = S.armies.filter(a => { if (!a.units.length) { releaseCommand(a); return false; } return true; });
  }

  function diplomacyTurn() {
    const e = E();
    const p = S.player, rules = difficultyRules().coalition;
    const united = new Set(Object.keys(S.factions).filter(f => f !== p && f !== 'rebel' && fac(f).alive && atWar(p, f)));
    for (const k in S.rel) {
      const r = S.rel[k];
      if (!r.war && r.op >= 60 && r.pacts?.market && (r.truce > 0 || r.ally || r.pacts.truce || r.pacts.defense)) {
        const [a, b] = k.split('|');
        if (fac(a)?.alive && fac(b)?.alive && pact(a, b, 'market') && (r.truce > 0 || r.ally || pact(a, b, 'truce') || pact(a, b, 'defense'))) {
          r.cooperationDays = Math.min(PACT_COOPERATION_WEEKS * 7, (r.cooperationDays || 0) + S.scale);
        }
      }
      if (r.pacts) {
        for (const [kind, accord] of Object.entries(r.pacts)) {
          if (coalitionDue(accord.until) || (accord.foe && !fac(accord.foe)?.alive)) delete r.pacts[kind];
        }
        if (!Object.keys(r.pacts).length) delete r.pacts;
      }
      if (r.truce > 0) r.truce = Math.max(0, r.truce - e);
      if (r.trib) { r.trib.turns -= e; if (r.trib.turns <= 0) r.trib = null; }
      if (r.war) r.op = Math.max(-100, r.op - 0.5 * e);
      if (united.size >= 2) {
        const [a, b] = k.split('|');
        if (united.has(a) && united.has(b)) {
          r.op = Math.min(100, r.op + rules.rapport * 0.5 * e);
          if (!r.war && !r.ally && r.op >= rules.allyAt && Math.random() < 0.25 * e) { r.ally = true; r.coalitionAlly = true; }
        }
      }
      else r.op += (r.op > 0 ? -0.3 : 0.5) * e;
      r.op = clamp(r.op, -100, 100);
    }
    // 航线增好感
    for (const c of S.cities) for (const t of c.trade) { const r = getRel(c.f, city(t).f); r.op = Math.min(100, r.op + 0.5 * e); }
  }

  function generalsTurn() {
    for (const g of S.generals) {
      if (g.wound > 0 && g.status !== 'dead') {
        g.wound = Math.max(0, g.wound - E() * (1 + officeBonus(g.f, 'taiyi')));
        if (g.wound < 1e-8) {
          g.wound = 0;
          if (g.f === S.player) log(`${g.name}创愈，可复领兵。`, 'mil');
        }
      }
      if (g.status === 'future' && S.year >= g.avail) {
        if (seekingOffer(g)) continue;
        if (g.f === S.player && g.seek && (!DATA.SEEK[g.name].historical || g.seekGuaranteed)) {
          const c = S.cities.find(c => c.name === g.seek.city);
          if (!g.seekGuaranteed && S.newYear && S.year >= g.avail + 8 && c?.f && c.f !== S.player && Math.random() < .30) {
            g.f = c.f;
            enterService(g);
            log(`${g.name}久不见用，转投${fac(g.f).name}。`, 'info', c.tile);
          }
          continue;
        }
        if (g.f === S.player && fac(g.f).alive && g.zheng > g.wu + 5) continue;
        enterService(g);
        if (g.f === S.player && g.status === 'idle') {
          log(`${g.name}慕义来投，愿效犬马。`, 'big');
          emit('event', { kind: 'newgen', gen: g.id });
        }
      }
    }
    if (S.season === 3 && S.newSeason) {
      for (const g of S.generals) {
        if (['dead', 'gone', 'future'].includes(g.status)) continue;
        const age = S.year - g.birth;
        const onset = hasOffice(g.f, 'taiyi') ? 54 : 52;
        if (age > onset && Math.random() < (age - onset) * 0.012) killGeneral(g, `病逝，享年${age}`);
      }
    }
    // AI 自动补将
    const idle = {}, seats = {}, civilIdle = {}, vacancies = {}, withoutChief = new Set();
    for (const g of S.generals) if (availableIdle(g)) {
      idle[g.f] = (idle[g.f] || 0) + 1;
      if (g.zheng >= 60 && civil(g)) civilIdle[g.f] = true;
    }
    for (const c of S.cities) if (c.f) {
      seats[c.f] = (seats[c.f] || 0) + 1;
      if (c.governor == null) vacancies[c.f] = true;
    }
    for (const a of S.armies) if (a.frontier == null && a.gen == null) withoutChief.add(a.f);
    for (const f in S.factions) if (f !== S.player && f !== 'rebel' && fac(f).alive && (idle[f] || 0) < Math.ceil((seats[f] || 0) / 6) && Math.random() < 0.3 * E()) {
      const civilChance = vacancies[f] && !civilIdle[f] ? (withoutChief.has(f) ? .35 : .6) : .2;
      randomGeneral(f, Math.random() < civilChance ? 'civil' : 'mil', 45 + Math.min(20, seats[f]));
    }
  }

  function endTurn(automated = false) {
    if (S.defeat) return;
    S._levelTurn = S.turn + 1;
    try { return settleTurn(automated); }
    finally { delete S._levelTurn; }
  }
  function settleTurn(automated) {
    S._defQ = [];
    classifySupplies();
    // 长回合的军令仍按季内时点落地。受托军队可在对方两次出击之间应战。
    const marches = S.scale >= 30 ? [] : null;
    if (automated && fac(S.player).alive) AI.turn(S.player, marches);
    for (const f in S.factions) if (f !== S.player && fac(f).alive) AI.turn(f, marches);
    if (marches) for (const { march } of marches.sort((a, b) => a.time - b.time)) march();
    AI.delegatedTurn();
    routeSupply = null;
    computeInbound();
    // 结算期间可能因亡国停贡，保留关系引用，逐国读取当下的贡约。
    const tributeRelations = Object.values(S.rel).filter(r => r.trib);
    for (const f in S.factions) processFaction(f, tributeRelations, automated);
    if (fac(S.player).alive) payVassalTributes();
    armyUpkeepTurn();
    diplomacyTurn();
    // 时间推进
    S.turn++;
    S.T += E();
    const oldSeason = S.season, oldYear = S.year;
    S.doy += S.scale;
    while (S.doy >= 360) { S.doy -= 360; S.year++; }
    S.season = Math.floor(Math.floor(S.doy / 30) / 3);
    S.newSeason = S.season !== oldSeason || S.year !== oldYear;
    S.newYear = S.year !== oldYear;
    seekTurn();
    if (S.newYear) EVENTS.historicalRecommendations();
    generalsTurn();
    captivityTurn();
    if (S.newYear) AI.prisonersTurn();
    if (S.newSeason) { assignTerritory(false); vassalTurn(); AI.pactsTurn(); }
    settleFoundations();
    coalitionTurn();
    marriageTurn();
    EVENTS.turn();
    if (S.newSeason) greatPowersTurn();
    beaconWarnings();
    if (typeof COURT !== 'undefined') COURT.turn();
    sweepItemTransfers();
    updateVisibility();
    const reps = [];
    checkVictory();
    emit('change');
    return reps;
  }

  function checkVictory() {
    let cityCount = 0, own = 0, capCount = 0, ownCaps = 0;
    for (const c of S.cities) {
      if (c.f) cityCount++;
      if (c.f === S.player) own++;
      if (c.origCap) {
        capCount++;
        if (c.f === S.player) ownCaps++;
      }
    }
    S.capProgress = { own: ownCaps, total: capCount };
    if (!S.victory && capCount > 0 && ownCaps === capCount) {
      S.victory = true;
      log('史官记曰：万国来朝。', 'big');
    }
    if (!own) { S.defeat = true; finishGame('defeat'); }
    else if (own === cityCount) finishGame('unify');
  }
  function finishGame(type) {
    if (S.settlement) return S.settlement;
    S.settlement = { type, score: null, continued: false, recorded: false };
    const ev = type === 'unify' ? 'endingUnify' : type === 'defeat' ? 'endingDefeat' : null;
    if (ev && !S.pending.some(p => p.ev === ev)) S.pending.unshift({ ev });
    if (type === 'unify') log('史官记曰：海内一统。', 'big');
    if (type === 'defeat') log('社稷倾覆……', 'big');
    return S.settlement;
  }

  // ---------- 存档 ----------
  function encodeTA(ta) { let s = ''; const u8 = new Uint8Array(ta.buffer); for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
  function decodeTA(str, Ctor) { const bin = atob(str); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Ctor(u8.buffer); }
  function serialize() {
    const o = {};
    for (const k in S) if (k[0] !== '_') o[k] = S[k];
    o.tileCity = encodeTA(new Int16Array(S.tileCity)); o.tileCityFmt = 16; o.explored = encodeTA(S.explored); o.visible = undefined;
    // 已故/离去的非史实人物只留名
    o.generals = S.generals.map(g => (!g.hist && !g.custom && !g.female && !g.items?.length && !g.frontierHold && (g.status === 'dead' || g.status === 'gone')) ? { id: g.id, name: g.name, f: g.f, status: g.status, birth: g.birth, tong: 0, wu: 0, zhi: 0, zheng: 0 } : g);
    const timeShift = Math.round(S.T * 100) / 100 - S.T;
    return JSON.stringify(o, function (k, v) {
      if (k === '_fx' || k === '_bfx') return undefined;
      // 保持移交至今的时差，避免 T 入档舍入后越过季界。
      if (this === S.itemMoved || (k === 'refT' && typeof v === 'number')) return v + timeShift;
      return typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v;
    });
  }
  function deserialize(str) {
    GEO.generate();
    const o = JSON.parse(str);
    o.tileCity = o.tileCityFmt === 16 ? Int32Array.from(decodeTA(o.tileCity, Int16Array)) : decodeTA(o.tileCity, Int32Array);
    o.explored = decodeTA(o.explored, Uint8Array);
    o.visible = new Uint8Array(GEO.W * GEO.H);
    o.pending = (o.pending || []).filter(p => p.ev !== 'vassalAnnex');
    if (!o.scale) { o.doy = o.season * 90 + 1; o.T = o.turn; }
    o.scale = 7;
    S = o;
    if (!S.unitStrengthFormat) {
      // 旧档用营的百分比和所属势力的训练阶计算人数。换算后保留超编兵员。
      for (const owner of [...S.armies, ...S.cities]) {
        const tiers = S.factions[owner.f]?.unitTiers;
        for (const unit of owner.units || owner.garrison) {
          const tier = tiers?.[DATA.unitBase(unit.t)] || 1;
          unit.s *= [1, 1.1, 1.2][tier - 1] || 1;
        }
      }
      S.unitStrengthFormat = 1;
    }
    S.delegationReserve ??= 500;
    S.nextUpgrade ??= 1;
    S.flags.hireYear ??= null;
    S.hireList ??= null;
    S.settlement ??= null;
    S.vault ??= [];
    S.itemsTaken ??= {};
    S.itemMoved ??= {};
    S.itemFirst ??= {};
    for (const id of S.vault) S.itemsTaken[id] = 1;
    if (typeof EVENTS !== 'undefined') { EVENTS.initAchievements(S); EVENTS.initSchedule(S); EVENTS.initErSheng(S); }
    placeCaptivityLandmark();
    S.difficulty = DATA.DIFFICULTY[S.difficulty] ? +S.difficulty : 1;
    S.flags.coalition ??= {};
    for (const entry of Object.values(S.flags.coalition)) entry.gifts ??= [];
    S.flags.league ??= null;
    S.flags.leagueWave ??= null;
    S.flags.broken ??= [];
    S.flags.songDefeats ??= [];
    S.flags.releaseCommandOffered ??= false;
    S.flags.regenManWarned ??= false;
    S.flags.marriageAsked ??= null;
    S.flags.marriageReprisal ??= null;
    S.flags.marriageDefeats ??= {};
    S.flags.marriageAskedFrom ??= {};
    for (const p of S.pending) if (p.ev === 'marriageRequest') S.flags.marriageAskedFrom[p.from] ??= S.flags.marriageAsked ?? S.T;
    S.flags.lastCityLoss ??= S.cities.reduce((last, c) => c.f !== S.player && c.recentCapture?.from === S.player ?
      Math.max(last ?? -Infinity, c.recentCapture.t) : last, null);
    S.flags.autoRankSeason ??= null;
    S.flags.regionalLeaders ??= null;
    S.flags.autoVassalT ??= null;
    S.flags.recommendYear ??= null;
    // 旧档可能保存了汇总值，按当前版本的建筑与科技数据重算。
    const inTraining = new Set();
    for (const c of S.cities) {
      delete c._bfx;
      initCityTier(c);
      c.tierPromotedAt ??= null;
      c.recentCapture ??= null;
      c.lastSiege ??= null;
      c.battleTurn ??= null;
      c.seekReady ??= null;
      c.works ??= {};
      c.delegated = c.governor != null && !!c.delegated;
      for (const q of c.queue) {
        if (q.kind === 'change') {
          const { owner, u } = upgradeSubject(c, q);
          if (u?.training != null && owner.tile === c.tile && owner.f === c.f) inTraining.add(u);
        } else if (q.kind === 'u') {
          q.paid ??= unitCost(c, q.id);
        } else if (q.kind === 'work' && q.cost > DATA.GREAT_WORKS[q.id]?.work) {
          const cost = workCost(c, q.id);
          q.prog = Math.min(cost, q.prog * cost / q.cost);
          q.cost = cost;
        }
      }
      for (const u of c.garrison) {
        u.refT ??= null; u.xp ??= 0;
        if (u.training != null && !inTraining.has(u)) delete u.training;
      }
    }
    for (const F of Object.values(S.factions)) {
      delete F._fx;
      F.unitTiers ??= {};
      F.unitStudies ??= {};
      F.techLessons ??= {};
      F.recruitEra ??= reachedEra(F);
      F.lastMainWar ??= -99;
      F.rewardYear ??= null;
      F.mongolMusterYear ??= null;
      F.mongolWestRival ??= null;
      F.foodDeficitDays ??= 0;
      F.foodPressureDays ??= 0;
      F.regionalPlan ??= null;
      F.breachIntent ??= null;
      F.lastBreachReview ??= null;
      F.mongolXiaAloneYear ??= null;
      F.mongolCaptureT ??= null;
      F.mongolReserveT ??= null;
    }
    for (const r of Object.values(S.rel)) {
      if (r.war) r.since ??= 0;
      r.vassal ??= null;
      r.marriage ??= null;
      r.cooperationDays ??= 0;
    }
    for (const a of S.armies) {
      a.fortT ??= null; a.expeditionWarned ??= false; a.battleTurn ??= null;
      a.deputy ??= null;
      a.supplySince ??= null;
      a.rationsUntil ??= null;
      for (const u of a.units) {
        u.refT ??= null; u.xp ??= 0;
        if (u.training != null && !inTraining.has(u)) delete u.training;
      }
    }
    const originals = new Map(DATA.GEN.map(row => [row[0], row]));
    for (const g of S.generals) {
      g.rank ??= 0;
      if (g.rank) g.rankIdentity ??= rankIdentity(g);
      if (!g.custom && fac('liuqiu') && g.bio) {
        const original = DATA.LIUQIU.people.find(row => row[0] === g.name);
        if (original) {
          g.bio = original[8];
          g.fixedIdentity ??= original[9];
          if (g.birth === original[1]) g.art ??= 'liuqiu_' + g.name;
        }
      }
      g.civilMerit ??= (g.govExp || 0) / 12;
      if (g.status === 'gov') g.govExp ??= 0;
      g.wound ??= Math.max(0, (S.flags.battleEvents?.wounds?.[g.id]?.until ?? S.T) - S.T);
      g.bribedT ??= null;
      g.female ??= DATA.FEMALE.has(g.name) && !!g.hist;
      g.custom ??= false;
      if (g.custom === true) g.growth ??= customGrowth();
      g.busy ??= null;
      g.seek ??= g.hist && DATA.SEEK[g.name] ? { city: DATA.SEEK[g.name].city } : null;
      g.powerGuard ??= 0;
      g.powerIgnored ??= 0;
      if (!g.cul) g.cul = fac(g.f)?.culture || 'han';
      migrateItemFx(g, originals);
    }
    repairCommands();
    for (const g of S.generals) if (g.status === 'captive') repairCaptivity(g);
    for (const p of S.pending) {
      // 旧档的封爵奏议与「边将自专」曾共用编号，只有前者在发出时记过 powerLast。
      if (p.ev === 'overmighty' && gen(p.gen)?.powerLast === S.T) p.ev = 'court_overmighty';
      // 旧档中叠约时已经发出的求援，也按仍在施行的在先约款办理。
      if (p.ev !== 'allycall' || p.answering) continue;
      const defense = pact(S.player, p.ally, 'defense');
      if (defense?.foe === p.enemy && defenseCallReady(p) && defenseObligation(S.player, p.enemy).reason) {
        p.ev = 'defenseCall';
        p.until = defense.until;
      }
    }
    const knownNames = new Set(S.generals.map(g => g.name));
    for (const row of DATA.GEN_ADDITIONS) if (!knownNames.has(row[0])) {
      addHistorical(row);
      knownNames.add(row[0]);
    }
    if (!S.sites) generateSites();
    ensureFrontier();
    for (const p of S.frontier) if (p.spoils && !S.pending.some(e => e.ev === 'frontierSpoils' && e.point === p.id)) {
      S.pending.push({ ev: 'frontierSpoils', point: p.id });
    }
    if (typeof COURT !== 'undefined') {
      COURT.init();
      S.court.commandReleased ??= false;
      if (S.court.genEmp) COURT.updateEmperorArt(S.court.genEmp, S.year);
    }
    migrateGreatPowers();
    updateVisibility();
    emit('change');
    return S;
  }

  return {
    terrainPower, terrainDefense, battleTerrainRows, tileTerrainRows, expeditionRate,
    equipItem, unequipItem, itemNames, itemOfficer, isItemOldOwner, itemOldOwners, itemMoveReason, itemEquipReason, itemGain, recoverItem, grantItem, sweepItemTransfers,
    get S() { return S; }, on, emit, newGame, garrisonCap, hooks, donateInfo, donate, reliefCost, reliefReady, relief, rewardCost, rewardReady, rewardArmy, migrateCost, migrateOk, migrate, techFx, bldFx, techEff, bldEff, growthTh, winChance, takeDefenses, defenseValid, previewBattle, strengthByType, battleSides, sidePowerPub: (...x) => sidePower(...x), skillMult: (...x) => skillMult(...x), itemSum: (...x) => itemSum(...x), hasSkill, skillList, levelOptions, optText, applyLevel, gainExp, nextLv, siteAt, siteUsable, continueArmy, STAT_NAME, takeAnim, E, unitName, weeks, mpFactor, armyMP, SCALE_NAME, serialize, deserialize, endTurn, log, dateStr, cnNum, cityPromotionText, seasonPulses, seasonPulseTime,
    foodStorage, buildingInfo, constructionState, needsConstruction, unitTier, unitStudyInfo, startUnitStudy, cancelUnitStudy, unitLabel, unitPower, unitTrainingFactor, coastalCombat, factionFacility, horseRequirement,
    fac, city, gen, army, armyAt, cityAt, tileOwner, cityTiles, cityYield, tileYield, loyaltyTarget, setCityLoyalty, changeCityLoyalty, governorEffects, governorGain, GOVERN_SERVICE, civil, versatile, rankIdentity, rankBonus, addCivilMerit, studySearch, beaconThreat, weakCommand, campaignCommand: battleCommand, adviserBonus, maxWall, strategicIncome, luxuryCount,
    prepareLevel, preferredLevel, resolveLevel,
    frontierAt, foundationOrder, orderFoundation, contestedFoundations, supplyForFoundation, holdFoundation, cityIsEnclave, campSpoils, resolveCampSpoils,
    cityTier, cityRoleFx, setCapital, buildingCount, buildingFull, buildingCost, demolishBuilding, tierUpgrade, canUpgradeCity, queueTier, roleTime, setCityRole,
    workOptions, workCost, queueWork, hostReward, bribeTerms, bribeGeneral, borderMarketOpen, moraleCap, siegeDamage, campaignOffense, mongolCampaign, steppeProtected, woundGeneral,
    greatPowerPhase, greatPowerRank, greatPowerBonus, greatPowerCommand, greatPowerBlocks, greatPowerFront, greatPowerBorderOrder,
    buildOptions, unitOptions, unitCost, canAffordUnit, queueUnit, queueUnits, queueElite, eliteInfo, queueBuilding, dequeue, hurry, hurryCost,
    upgradeInfo, queueUpgrade, trainingArmy, unitRank, primaryType,
    createArmyRaw, formationUnits, formArmy, transferToArmy, transferToCity, transferUnits, transferOptions, disband, dismissUnits, dismissalReason, dismissalInfo, enemyAdjacent, armyUpkeep, factionUpkeep, mergeInfo, mergeArmies, setSentry, fortified, armyCap, capFor, armyName, armyMP, canSail, findPath, routeStep, advance, moveArmyTo, attack, mkUnit,
    reinforcementInfo, reinforceUnits, consolidationInfo, consolidateUnits, supplyStatus, supplyForMarch, supplyChoke, supplyPenalty, supplyLossFactor, classifySupplies,
    get captivityTile() { return captivityTile; },
    assignGovernor, unassign, setArmyGeneral, setDeputy, captiveRecruitChance, recruitCaptive, releaseCaptive, executeCaptive, randomGeneral, addGeneral, killGeneral,
    availableIdle, seekKind, seekReason, orderSeek, seekChance, infiltrationRisk, settleSeek, seekingOffer, enterService,
    customSkills, customName, customPoints, customGrowth, customInfo, hireCost, openHire, acceptHire,
    ransomCost, ransomInfo, ransomCaptive, exchangeOptions, exchangeCaptive, peaceCaptives, defectCaptive,
    getRel, atWar, allied, warScore, casusBelli, declareWar, peaceTruce, makePeace, tributeText, meet, sendEnvoy, envoyCost, proposePeace, demandTribute, proposeAlliance, aiWantsPeace,
    PACTS, pact, pactWeeks, pactTerms, signPact, commonRivals, peacePledges, vassalLord, pactCooperation, recordPactAid, warBreach,
    defenseCallReady, defenseObligation, answerDefense,
    leagueMember, coalitionGiftTerms, answerCoalition, intrigueTerms, intrigue,
    vassalTerms, investVassal, mutiny,
    marriageTerms, marry, marriageProtects, marriageTribute, marriageRequestTerms, answerMarriageRequest, canAcceptMarriageHeir, acceptMarriageHeir,
    playerBorders, playerDiplomaticNeighbors, coalitionDue,
    totalPower, militaryPower, playerThreat, difficultyRules, citiesOf, hasTech, availableTechs, techCost, setResearch, tradeSlots, routeTargets, routeValue, openRoute, canRoute, captureCity,
    nearPlayer, updateVisibility, revealAround, assignTerritory, sumStr, rebellion, factionDies, checkVictory, finishGame, rnd, ri, pick, clamp,
  };
})();
if (typeof module !== 'undefined') module.exports = GAME;
