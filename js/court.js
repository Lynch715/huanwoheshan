// 朝堂：皇帝、官职、主战/主和、权威、廷议、忠诚与叛逃
var COURT = (function () {
  const S = () => GAME.S;
  const P = () => GAME.S.player;
  const rnd = Math.random;

  const OFFICES = [
    { id: 'zaixiang', name: '宰相', stat: 'zheng', desc: '总领百官：全国钱 +，民心 +' },
    { id: 'shumi', name: '枢密使', stat: 'tong', desc: '掌天下兵马：征兵工耗 −，士气恢复 +' },
    { id: 'sansi', name: '三司使', stat: 'zheng', desc: '掌钱谷：全国粮 +，钱 +' },
    { id: 'hanlin', name: '翰林学士', stat: 'zhi', desc: '掌制诰文教：全国文 +' },
    { id: 'yushi', name: '御史中丞', stat: 'zhi', desc: '纠察百官：将领忠诚 +，权臣难起' },
    { id: 'dianqian', name: '殿前都指挥使', stat: 'tong', desc: '宿卫京师：都城城防 +，权威 +' },
    { id: 'gongbu', name: '工部尚书', stat: 'zheng', desc: '掌土木营缮，减营建与升等工耗，加快修城', divisor: 250, cap: 0.20 },
    { id: 'shibo', name: '提举市舶司', stat: 'trade', desc: '总舶务，增海贸收益，全国可多开一条航线', divisor: 200, cap: 0.25 },
    { id: 'taiyi', name: '太医局令', stat: 'zhi', desc: '调理伤病，疫疠损失减半，本国将领延寿两年' },
  ];
  const gong = { name: '赵㬎', title: '宋恭帝', birth: 1271, start: 1274, end: 1277, lean: -15, note: '天子冲龄，寿和太后与群臣共议社稷' };
  const EMPERORS = [
    { name: '赵构', art: 'emperor_赵构', title: '宋高宗', birth: 1107, start: 1127, end: 1162, lean: -35, note: '南渡不久，许多朝臣主张议和' },
    { name: '赵昚', art: 'emperor_赵昚', title: '宋孝宗', birth: 1127, start: 1162, end: 1189, lean: 30, note: '朝野希望振作，再次讨论收复失地' },
    { name: '赵惇', art: 'emperor_赵惇', title: '宋光宗', birth: 1147, start: 1189, end: 1194, lean: -5, note: '内廷多事，百官观望' },
    { name: '赵扩', art: 'emperor_赵扩', title: '宋宁宗', birth: 1168, start: 1194, end: 1224, lean: 10, note: '权在宰辅，朝议纷纭' },
    { name: '赵昀', art: 'emperor_赵昀', title: '宋理宗', birth: 1205, start: 1224, end: 1264, lean: 5, note: '理学大兴，清议日盛' },
    { name: '赵禥', art: 'emperor_赵禥', title: '宋度宗', birth: 1240, start: 1264, end: 1274, lean: -15, note: '太平已久，朝中更倾向维持现状' },
  ];
  const LATE_REIGN_NOTE = '朝局未定，百官共议边备与民生';
  const WAR = ['岳飞', '韩世忠', '刘锜', '吴璘', '岳云', '张宪', '牛皋', '杨再兴', '王贵', '李显忠', '张浚', '赵鼎', '虞允文', '辛弃疾', '陆游', '魏胜', '李宝', '毕再遇', '孟珙', '余玠', '文天祥', '王坚', '张珏', '陈亮', '胡铨', '韩侂胄', '岳雷', '吴挺', '赵葵', '李庭芝', '张世杰', '陆秀夫', '王彦', '杜杲', '彭义斌', '向士璧'];
  const PEACE = ['秦桧', '张俊', '万俟卨', '史浩', '史弥远', '汤思退', '贾似道', '刘光世', '范文虎', '丁大全'];
  const LOYAL = ['岳飞', '韩世忠', '岳云', '张宪', '岳雷', '文天祥', '陆秀夫', '张世杰', '孟珙', '余玠', '王坚', '张珏', '辛弃疾', '虞允文', '李庭芝', '刘锜', '姜才'];
  const AMB = { '秦桧': 95, '韩侂胄': 82, '史弥远': 88, '贾似道': 92, '张俊': 60, '吴曦': 90, '刘整': 70, '吕文焕': 55, '范文虎': 65 };
  const STANCE_NAME = { war: '主战', peace: '主和', mid: '中立' };
  const servingStatus = g => !!g && ['idle', 'army', 'gov', 'court'].includes(g.status);
  const serving = g => servingStatus(g) && g.f === P();
  const regent = { id: -21, name: '谢道清', title: '寿和太后', birth: 1210, female: true, f: 'song', art: 'emperor_谢道清', zhi: 81, zheng: 86, tong: 40, wu: 30 };
  const ER_SHENG = {
    qin: { id: -22, name: '赵桓', title: '钦宗', birth: 1100, f: 'song', art: 'emperor_赵桓', zheng: 60, wu: 30 },
    wei: { id: -23, name: '韦氏', title: '韦太后', birth: 1080, female: true, f: 'song', art: 'emperor_韦太后', zheng: 65, wu: 30 },
  };

  function init() {
    const s = S();
    const clan = { brides: 2, t: s.T };
    if (s.court) {
      s.court.clan ??= clan; s.court.regency ??= false; s.court.plan ??= null;
      s.court.planRewardSeason ??= null;
      return;
    }
    s.court = { auth: 55, lean: -20, offices: {}, emp: 0, wins: 0, losses: 0, lastEv: -9, log: [], commandReleased: false, regency: false, clan, plan: null, planRewardSeason: null };
    // 开局朝臣
    const byName = n => s.generals.find(g => g.name === n && g.f === P() && GAME.availableIdle(g));
    const put = (o, n) => { const g = byName(n); if (g) assign(o, g.id); };
    put('zaixiang', '秦桧'); put('shumi', '张浚'); put('hanlin', '赵鼎');
  }
  function ensure(g) {
    g.rank ??= 0;
    if (g.stance) return g;
    if (WAR.includes(g.name)) g.stance = 'war';
    else if (PEACE.includes(g.name)) g.stance = 'peace';
    else {
      const mil = !GAME.civil(g);
      const r = GEO.hash(g.id, 17, 5);
      g.stance = mil ? (r < 0.55 ? 'war' : r < 0.9 ? 'mid' : 'peace') : (r < 0.25 ? 'war' : r < 0.6 ? 'mid' : 'peace');
    }
    g.amb = AMB[g.name] != null ? AMB[g.name] : Math.round(15 + GEO.hash(g.id, 3, 9) * 45);
    if (LOYAL.includes(g.name)) g.loyal = true;
    if (g.loyalty == null) g.loyalty = 75;
    return g;
  }
  function emperor() {
    const s = S(); const c = s.court;
    if (P() === 'liuqiu') {
      const ruler = s.generals.find(g => g.name === DATA.LIUQIU.ruler);
      if (!c.islandRuler || s.year >= c.islandRuler.end) {
        c.islandRuler = !c.islandRuler ? { ...ruler, title: '流求国王', start: 1140, end: 1170, lean: 0, note: ruler.bio } :
          { name: GAME.pick(['欢斯安', '欢斯宁', '欢斯明']), title: '流求国王', birth: s.year - 28,
            start: s.year, end: s.year + 30, lean: 0, note: '流求国王负责海岛防务和港口事务。' };
      }
      if (ruler && c.islandRuler.name === ruler.name && c.islandRuler.birth === ruler.birth) c.islandRuler.art ??= ruler.art;
      return c.islandRuler;
    }
    if (c.emp < EMPERORS.length) return EMPERORS[c.emp];
    if (!c.genEmp && s.year >= gong.start && s.year < gong.end) return gong;
    if (!c.genEmp) c.genEmp = { name: '赵' + GAME.pick(['昕', '昶', '昱', '昉', '晟', '暄', '曜', '曦']), title: '宋' + GAME.pick(['世宗', '显宗', '睿宗', '宪宗', '昭宗', '宣宗']), birth: s.year - 22, start: s.year, end: s.year + 25 + Math.floor(rnd() * 15), lean: Math.round(rnd() * 60 - 25), note: LATE_REIGN_NOTE };
    updateEmperorArt(c.genEmp, s.year);
    return c.genEmp;
  }
  function updateEmperorArt(emp, year) {
    const age = year - emp.birth;
    const band = age >= 50 ? 'old' : age >= 35 ? 'middle' : 'young';
    let hash = 0;
    for (let i = 0; i < emp.name.length; i++) hash = Math.imul(hash, 31) + emp.name.charCodeAt(i);
    const variant = ((hash >>> 0) % (band === 'middle' ? 4 : 3)) + 1;
    emp.art = `generic/emperor_${band}_${variant}`;
  }
  // 旧档可能保留当时的性情说明或已经排队的即位文案。
  function reignNote(title, note) {
    return EMPERORS.find(emp => emp.title === title)?.note || (note && note !== '宗室入继大统' ? note : LATE_REIGN_NOTE);
  }
  function officeOf(g) { const o = S().court.offices; for (const k in o) if (o[k] === g.id) return k; return null; }
  function holder(k) { const s = S(); if (!s.court) return null; const id = s.court.offices[k]; return id == null ? null : GAME.gen(id); }
  function assign(k, gid) {
    const c = S().court;
    const g = GAME.gen(gid);
    if (!g || g.busy || g.f !== P()) return false;
    GAME.unassign(gid);
    const old = holder(k); if (old) { old.status = 'idle'; old.loc = null; }
    c.offices[k] = gid; g.status = 'court'; g.loc = k;
    ensure(g);
    g.loyalty = Math.min(100, (g.loyalty || 70) + 5);
    return true;
  }
  function vacate(k) { const c = S().court; const g = holder(k); if (g) { g.status = 'idle'; g.loc = null; } delete c.offices[k]; }
  // 官职加成（0~0.25 量级）
  function bonus(k) {
    if (!S() || !S().court) return 0;
    const g = holder(k); if (!g) return 0;
    const O = OFFICES.find(o => o.id === k);
    const civil = O.stat !== 'tong' && GAME.civil(g) ? 1.2 : 1;
    if (k === 'taiyi') return 0.25 + Math.max(0, (g.zhi - 50) / 200) * civil;
    if (O.divisor) return Math.min(O.cap, Math.max(0, (officeScore(O, g) - 50) / O.divisor) * civil);
    return Math.max(0, (officeScore(O, g) - 45) / 220) * civil;
  }
  function officeScore(o, g) { return o.stat === 'trade' ? (g.zhi + g.zheng) / 2 : g[o.stat]; }
  function regency() { return P() === 'song' && S().year >= 1264 && S().year <= 1276 ? regent : null; }

  // ---------- 廷议 ----------
  // motion: 'war' | 'peace'
  function members() {
    const s = S(); const out = [];
    for (const g of s.generals) {
      if (g.f !== P()) continue;
      let w = 0;
      if (g.status === 'court') w = 3; else if (g.status === 'gov') w = 1; else if (g.status === 'army') w = 1; else if (g.status === 'idle' && g.hist) w = 1;
      if (w) out.push([ensure(g), w]);
    }
    return out;
  }
  const PLANS = {
    war: { name: '整饬边备', description: '加强这段边境的补给，军粮多用 10%。供应充足时，军团每周多恢复约 0.23 点士气' },
    peace: { name: '遣使求和', description: '派使者谈判，对方的议和意愿 +12' },
  };
  const PLAN_SEASONS = 4;
  function activePlan() {
    const plan = S().court?.plan;
    return plan && GAME.fac(plan.target)?.alive && !GAME.coalitionDue(plan.until) ? plan : null;
  }
  function planRemaining(motion, target) {
    const plan = activePlan();
    return plan?.motion === motion && plan.target === target ? Math.ceil((Math.round(plan.until * 90) - Math.round(S().T * 90)) / 90) : 0;
  }
  const planSeason = () => S().year * 4 + S().season;
  const canRewardPlan = () => S().court.planRewardSeason !== planSeason();
  function frontArmy(a) {
    if (a.f !== P() || a.frontier != null) return null;
    const plan = activePlan();
    if (plan?.motion !== 'war') return null;
    const owner = GAME.tileOwner(a.tile);
    return owner === plan.target || (owner === P() && GEO.NBR[a.tile].some(t => GAME.tileOwner(t) === plan.target)) ? plan : null;
  }
  function motionContext(motion, target, policy) {
    if (!GAME.fac(target)?.alive) return { weight: 0, reasons: [] };
    const F = GAME.fac(P()), other = GAME.fac(target), war = GAME.atWar(P(), target);
    const score = war ? GAME.warScore(P(), target) : 0;
    const reasons = [];
    let weight = 0;
    function add(points, reason) { weight += points; reasons.push(reason); }
    if (motion === 'war') {
      if (F.food < Math.max(40, F.income.foodUp || 0)) add(policy ? -2 : -3, '仓廪告乏，军粮难继');
      if (F.warWeary >= 30) add(-2, '用兵日久，民力已疲');
      const cause = GAME.casusBelli(P(), target);
      if (cause.kind !== 'none') add(2, cause.name);
      const r = GAME.getRel(P(), target);
      if (!policy && (r.truce > 0 || GAME.pact(P(), target, 'truce'))) add(-3, '和约还未到期，违约会损害国家信誉');
      if (policy && war && score < 0) add(3, '敌兵方锐，宜固守边备');
      if (!policy && GAME.totalPower(target) > GAME.totalPower(P()) * 1.45) add(-2, '敌军势盛，出师未易');
    } else {
      if (F.food < Math.max(40, F.income.foodUp || 0)) add(2, '仓廪告乏，宜息兵积粮');
      if (F.warWeary >= 30) add(2, '用兵日久，宜休养民力');
      if (score <= -5) add(2, '连战不利，宜求缓兵');
      if (score >= 5) add(-2, '战势方利，诸臣愿乘胜');
      if (other.warWeary >= 30) add(1, '敌军也已疲惫，派使者可能谈成和约');
    }
    return { weight, reasons };
  }
  function vote(motion, target, policy = false) {
    const c = S().court;
    const context = motionContext(motion, target, policy);
    const sup = [], opp = [], abs = [];
    for (const [g, w] of members()) {
      let score = g.stance === motion ? 3 : g.stance === 'mid' ? (g.loyalty > 55 || c.auth > 60 ? 1 : 0) :
        g.loyalty > 88 && c.auth > 70 ? 0 : -3;
      score += context.weight;
      const v = Math.sign(score);
      (v > 0 ? sup : v < 0 ? opp : abs).push([g, w]);
    }
    const sw = sup.reduce((s, x) => s + x[1], 0), ow = opp.reduce((s, x) => s + x[1], 0);
    // 时议加权
    const emp = emperor();
    const ew = Math.round(Math.abs(emp.lean) / 10);
    const empSide = emp.lean >= 0 ? 'war' : 'peace';
    const supT = sw + (empSide === motion ? ew : 0), oppT = ow + (empSide !== motion ? ew : 0);
    return { motion, target, policy, reasons: context.reasons, sup, opp, abs, sw: supT, ow: oppT, pass: supT >= oppT, emp, empSide, ew };
  }
  function applyVote(res, forced) {
    const c = S().court;
    if (res.policy && (!GAME.fac(res.target)?.alive || planRemaining(res.motion, res.target))) return false;
    if (res.pass && (!res.policy || canRewardPlan())) {
      if (res.policy) c.planRewardSeason = planSeason();
      c.auth = Math.min(100, c.auth + 2);
      c.lean += res.motion === 'war' ? 6 : -6;
    } else if (!res.pass && forced) {
      c.auth = Math.max(0, c.auth - 12);
      for (const [g] of res.opp) g.loyalty = Math.max(0, g.loyalty - 8);
      c.lean += res.motion === 'war' ? 3 : -3;
      GAME.log(`朝廷强行通过了${res.motion === 'war' ? '出兵' : '议和'}提案，${res.opp.length} 名反对的朝臣忠诚下降。`, 'big');
    }
    c.lean = Math.max(-100, Math.min(100, c.lean));
    if (res.policy && (res.pass || forced) && GAME.fac(res.target)?.alive) {
      c.plan = { motion: res.motion, target: res.target, until: S().T + PLAN_SEASONS };
      GAME.log(`朝廷决定对${GAME.fac(res.target).name}执行「${PLANS[res.motion].name}」，为期 ${GAME.weeks(PLAN_SEASONS)} 周。`, 'dip');
    }
    return res.pass || forced;
  }

  function rankTerms(g, automated = false) {
    if (automated ? !servingStatus(g) || !GAME.fac(g.f)?.alive || GAME.fac(g.f).rebel : !serving(g)) return null;
    const F = GAME.fac(g.f), player = g.f === P();
    const authority = player ? S().court.auth : Math.min(75, 45 + GAME.citiesOf(g.f).length + S().difficulty * 3);
    const rank = (g.rank || 0) + 1, title = DATA.RANKS[rank];
    if (!title) return null;
    const identity = GAME.rankIdentity(g), scholar = identity === 'civil';
    const merit = scholar ? Math.floor((g.civilMerit || 0) + 1e-8) : g.wins || 0;
    const label = scholar ? '文臣功绩' : '主将胜场';
    const requirements = `需要 ${title.lv} 级、${label} ${title.wins}、权威 ${title.auth}、钱 ${title.cost} 贯`;
    const full = title.limit && S().generals.filter(o => o.f === g.f && o.rank === rank &&
      o.status !== 'dead' && o.status !== 'gone').length >= title.limit;
    const missing = [];
    if (g.busy) missing.push('正在外出办事');
    if ((g.lv || 1) < title.lv) missing.push(`当前 ${g.lv || 1} 级，需要 ${title.lv} 级`);
    if (merit < title.wins) missing.push(`${label} ${merit}/${title.wins}`);
    if (authority < title.auth) missing.push(`权威还差 ${Math.ceil(title.auth - authority)}`);
    if (F.gold < title.cost) missing.push(`钱还差 ${Math.ceil(title.cost - F.gold)} 贯`);
    const effect = scholar ? '每级增加政务和税收加成、民心目标及谋略' : '每级增加指挥战力和每周士气';
    return { ...title, rank, identity, reason: full ? '郡王二席已满。' : missing.join('，') || null, requirements, scholar, merit, label, effect, loyalty: 10 + 5 * rank };
  }
  function grantRank(g, automated = false) {
    const terms = rankTerms(g, automated);
    if (!terms || terms.reason) return { ok: false, msg: terms?.reason || '此人已不可晋爵。' };
    ensure(g);
    GAME.fac(g.f).gold -= terms.cost;
    g.rank = terms.rank;
    g.rankIdentity = terms.identity;
    g.loyalty = Math.min(100, g.loyalty + terms.loyalty);
    const msg = `授予${g.name}${terms.name}爵位。`;
    if (g.f === P()) GAME.log(msg, 'big');
    return { ok: true, msg };
  }
  function powerBase(id) {
    const g = GAME.gen(id), rules = DATA.OVERMIGHTY;
    if (!serving(g) || g.rank < 4 || g.status !== 'army' || g.loyalty >= 60) return null;
    const seat = GAME.city(GAME.fac(P()).capital);
    if (!seat) return null;
    const armies = S().armies.filter(a => a.f === P() && a.gen === id);
    const troops = armies.reduce((sum, a) => sum + GAME.sumStr(a.units, a.f), 0);
    if (troops <= rules.troops + (g.powerGuard || 0) || !armies.some(a => GEO.dist(a.tile, seat.tile) > rules.distance)) return null;
    return { g, armies, troops };
  }
  function recallCommand(g) {
    if (g.status === 'army') GAME.unassign(g.id);
  }
  function commandEvents() {
    const s = S(), rules = DATA.OVERMIGHTY;
    const active = s.generals.filter(g => serving(g) && g.rank >= 3);
    for (const g of active) {
      if (g.powerLast != null && s.T + 0.001 < g.powerLast + rules.cooldown) continue;
      if (!powerBase(g.id) || s.pending.some(p => p.ev === 'court_overmighty' && p.gen === g.id)) continue;
      if (Math.random() < Math.min(0.75, rules.base + rules.ignore * (g.powerIgnored || 0))) {
        g.powerLast = s.T;
        s.pending.push({ ev: 'court_overmighty', gen: g.id });
      }
    }
    if (!s.flags.releaseCommandOffered && s.court.auth >= 55 &&
        active.filter(g => g.status === 'army').length >= 2 && !s.pending.some(p => p.ev === 'court_overmighty')) {
      s.flags.releaseCommandOffered = true;
      s.pending.push({ ev: 'releaseCommand' });
    }
  }
  function answerOvermighty(id, answer) {
    const command = powerBase(id);
    if (!command) return;
    const { g, armies } = command, rules = DATA.OVERMIGHTY, c = S().court;
    if (answer === 'recall') {
      const revolt = g.loyalty < 35 && Math.random() < rules.mutiny;
      g.loyalty = Math.max(0, g.loyalty - 20);
      if (revolt) { GAME.mutiny(g, armies); return; }
      recallCommand(g);
      c.auth = Math.min(100, c.auth + 3);
    } else if (answer === 'comfort') {
      const F = GAME.fac(P());
      if (F.gold < rules.comfort) { GAME.log('府库的钱不够，未能发放加官的赏钱。', 'war'); return; }
      F.gold -= rules.comfort;
      g.loyalty = Math.min(100, g.loyalty + 15);
      g.powerGuard = (g.powerGuard || 0) + rules.raise;
    } else {
      c.auth = Math.max(0, c.auth - 4);
      g.powerIgnored = (g.powerIgnored || 0) + 1;
    }
  }

  // ---------- 每回合 ----------
  function turn() {
    const s = S(); if (!s.court || !GAME.fac(P()).alive) return;
    const c = s.court, e = GAME.E();
    // 皇帝更替
    const emp = emperor();
    if (P() === 'song' && s.year >= emp.end) {
      const old = emp;
      if (c.emp < EMPERORS.length) c.emp++; else c.genEmp = null;
      const nw = emperor();
      c.auth = Math.round(50 + (c.auth - 50) / 2);
      if (!EVENTS.offer({ ev: 'court_newemp', old: old.title, name: nw.title, nm: nw.name, note: nw.note }, 'succession')) GAME.log(nw.title + '即位，百司奉诏如常。', 'big');
    }
    // 度宗朝以太后在朝；恭帝即位后始垂帘听政。
    if (P() === 'song' && !c.regency && s.year >= 1274 && s.year <= 1276) {
      c.regency = true;
      s.pending.push({ ev: 'info', title: '寿和太后听政', text: '度宗晏驾，恭帝践阼。寿和太后谢道清垂帘听政，与群臣共议社稷。' });
    }
    if (c.regency && s.year > 1276) c.regency = false;
    for (const g of OFFICES.map(o => holder(o.id)).filter(GAME.civil)) {
      const seat = GAME.city(GAME.fac(P()).capital);
      const amount = 36 * e;
      GAME.addCivilMerit(g, amount / 12, amount * (1 + (seat ? GAME.bldFx(seat).training || 0 : 0)));
    }
    // 朝议倾向随时议与群臣立场变化
    let st = 0, n = 0;
    for (const k in c.offices) { const g = GAME.gen(c.offices[k]); if (g) { ensure(g); st += g.stance === 'war' ? 1 : g.stance === 'peace' ? -1 : 0; n++; } }
    c.mom = (c.mom || 0) * Math.max(0, 1 - 0.25 * e * 4);
    const target = emperor().lean * 0.6 + (n ? st / n * 40 : 0) + c.mom * 1.5;
    const weary = GAME.fac(P()).warWeary;
    c.lean += ((target - weary / 4) - c.lean) * 0.15 * e * 4;
    c.lean = Math.max(-100, Math.min(100, c.lean));
    c.auth = Math.max(0, Math.min(100, c.auth));
    // 权威回归
    c.auth += ((50 + (holder('dianqian') ? 5 : 0)) - c.auth) * 0.05 * e * 4;
    // 将领忠诚
    const yb = holder('yushi') ? 2 : 0;
    for (const g of s.generals) {
      if (g.f !== P() || !['idle', 'army', 'gov', 'court'].includes(g.status)) continue;
      ensure(g);
      let t = 65 + (c.auth - 50) / 2 + (g.status === 'court' || g.status === 'gov' ? 8 : 0) + (g.status === 'army' ? 4 : 0) + yb * 3;
      if (g.stance === 'war' && c.lean < -30) t -= 10;
      if (g.stance === 'peace' && c.lean > 30) t -= 10;
      if (g.amb > 70) t -= (g.amb - 70) / 2;
      if (g.loyal) t = Math.max(t, 80);
      t += 2 * g.rank - (c.commandReleased && !GAME.civil(g) ? 3 : 0);
      g.loyalty += Math.max(-3 * e * 4, Math.min(3 * e * 4, t - g.loyalty));
      g.loyalty = Math.max(0, Math.min(100, g.loyalty));
      // 叛逃 / 辞官
      if (!g.loyal && g.loyalty < 25 && rnd() < 0.08 * e) desert(g);
    }
    if (s.newSeason) commandEvents();
  }
  function desert(g) {
    const s = S();
    if (g.status === 'army') {
      const a = GAME.army(g.loc);
      let to = null, bd = 9;
      if (a?.gen === g.id) for (const o of s.cities) if (o.f !== P() && o.f !== 'rebel' && GAME.atWar(P(), o.f)) { const d = GEO.dist(o.tile, a.tile); if (d < bd) { bd = d; to = o.f; } }
      if (a && to) {
        GAME.setDeputy(a.id, null);
        a.f = to; a.path = []; g.f = to; g.status = 'army'; g.rank = 0;
        const carried = g.items?.length ? `同时带走了${GAME.itemNames(g.items)}。` : '';
        GAME.log(`${g.name}忠诚过低，带着 ${a.units.length} 营投奔了【${GAME.fac(to).name}】！${carried}`, 'war', a.tile);
        s.pending.push({ ev: 'info', title: '将领叛逃', text: `${g.name}因忠诚过低，带兵投奔了【${GAME.fac(to).name}】。${carried}\n\n可以在「将领」里赏赐忠诚偏低的人，或在「朝堂」任命御史中丞。` });
        S().court.auth = Math.max(0, S().court.auth - 6);
        return;
      }
    }
    GAME.unassign(g.id);
    g.status = 'gone';
    GAME.log(`${g.name}因忠诚过低而辞去了官职。`, 'war');
  }
  function candidates() {
    const s = S(), c = s.court;
    const wars = Object.values(s.factions).some(f => f.alive && f.id !== 'rebel' && f.id !== P() && GAME.atWar(P(), f.id));
    const weary = GAME.fac(P()).warWeary, pool = [];
    const zx = holder('zaixiang');
    if (wars && c.lean < -25 && weary > 25) pool.push({ ev: 'court_peace' });
    if (!wars && c.lean > 35) pool.push({ ev: 'court_war' });
    if (zx && zx.amb > 70 && c.auth < 55 && !holder('yushi')) pool.push({ ev: 'court_powerful', gen: zx.id });
    const mem = members().map(x => x[0]);
    const hawks = mem.filter(g => g.stance === 'war'), doves = mem.filter(g => g.stance === 'peace');
    if (hawks.length && doves.length) pool.push({ ev: 'court_feud', a: GAME.pick(hawks).id, b: GAME.pick(doves).id });
    pool.push({ ev: 'court_remon', gen: (GAME.pick(mem) || {}).id });
    const low = mem.filter(g => g.loyalty < 45 && !g.loyal);
    if (low.length) pool.push({ ev: 'court_grudge', gen: GAME.pick(low).id });
    return pool.filter(p => p.ev !== 'court_remon' || p.gen != null);
  }
  // 由战斗/攻城调用
  function onWin(big) { const c = S().court; if (!c) return; c.mom = Math.min(20, (c.mom || 0) + (big ? 4 : 0.6)); c.auth = Math.min(100, c.auth + (big ? 2 : 0.3)); }
  function onLoss(big) { const c = S().court; if (!c) return; c.mom = Math.max(-20, (c.mom || 0) - (big ? 5 : 0.6)); c.auth = Math.max(0, c.auth - (big ? 4 : 0.4)); }
  function rewardTerms(g) { return { cost: 50, loyalty: Math.min(100, (g.loyalty ?? (g.stance ? 0 : 75)) + 12) }; }
  function reward(gid) {
    const g = GAME.gen(gid), F = GAME.fac(P());
    if (!g) return false;
    const { cost, loyalty } = rewardTerms(g);
    if (F.gold < cost) return false;
    F.gold -= cost; ensure(g); g.loyalty = loyalty;
    return true;
  }
  function marriageDecree(auth, lean, loyalty) {
    const c = S().court;
    c.auth = GAME.clamp(c.auth + auth, 0, 100);
    c.lean = GAME.clamp(c.lean + lean, -100, 100);
    for (const g of S().generals) if (serving(g) && ensure(g).stance === 'war') {
      g.loyalty = GAME.clamp(g.loyalty + loyalty, 0, 100);
    }
  }

  // ---------- 朝堂事件 ----------
  const G = id => GAME.gen(id);
  const DEFS = {
    court_overmighty: {
      title: p => G(p.gen).name + '拥兵自重',
      text: p => `${G(p.gen).name}长年率领重兵镇守远方。监察官员担心军队只听他的命令，请朝廷尽早处理。`,
      choices: [
        { t: '诏令还朝', d: '下令交出兵权，忠诚 −20。将领服从时，权威 +3。忠诚低于 35 时，将领可能抗命', fn: p => answerOvermighty(p.gen, 'recall') },
        { t: '加官安抚', d: p => `花费 ${DATA.OVERMIGHTY.comfort} 贯，忠诚 +15。日后带兵超过 ${DATA.OVERMIGHTY.troops + (G(p.gen).powerGuard || 0) + DATA.OVERMIGHTY.raise} 人时，朝廷才会再议他的兵权`, fn: p => answerOvermighty(p.gen, 'comfort') },
        { t: '暂且隐忍', d: '权威 −4，此人日后愈易恃兵', fn: p => answerOvermighty(p.gen, 'ignore') },
      ],
    },
    releaseCommand: {
      title: '杯酒释兵权',
      text: () => '有朝臣建议效仿宋太祖杯酒释兵权，在宫中设宴，用优厚的俸禄换取诸将交还兵权。',
      choices: [
        { t: '设燕收兵柄', d: '伯及以上者解兵权，忠诚 +10，权威 +10。自此武将忠诚所趋 −3', fn: () => {
          for (const g of S().generals) if (serving(g) && g.rank >= 3) {
            recallCommand(g);
            g.loyalty = Math.min(100, g.loyalty + 10);
          }
          S().court.auth = Math.min(100, S().court.auth + 10);
          S().court.commandReleased = true;
        } },
        { t: '仍任诸将领兵', fn: () => {} },
      ],
    },
    court_newemp: {
      title: '新君即位',
      text: p => `先帝${p.old}龙驭上宾（或内禅退位），陛下以${p.name}${p.nm}即皇帝位，承继大统。时，${reignNote(p.name, p.note)}。百官各怀心思，朝局为之一变。`,
      choices: [
        { t: '大赦天下，安抚百官', d: '钱 −100，群臣忠诚 +8，权威 +5', fn: () => { GAME.fac(P()).gold -= 100; for (const g of S().generals) if (g.f === P() && g.loyalty != null) g.loyalty = Math.min(100, g.loyalty + 8); S().court.auth += 5; } },
        { t: '整肃朝纲', d: '权威 +10，群臣忠诚 −3', fn: () => { S().court.auth = Math.min(100, S().court.auth + 10); for (const g of S().generals) if (g.f === P() && g.loyalty != null) g.loyalty -= 3; } },
      ],
    },
    court_peace: {
      title: '主和派上书',
      text: () => '连年用兵，府库空虚，主和诸臣联名上书：「兵连祸结，民不聊生。愿陛下遣使议和，与民休息。」',
      choices: [
        { t: '同意派使者议和', d: '与实力最强的敌国议和（需要对方同意），主和派忠诚 +5', fn: () => {
          const s = S(); let best = null, bp = -1;
          for (const f in s.factions) if (f !== P() && f !== 'rebel' && GAME.fac(f).alive && GAME.atWar(P(), f)) { const pw = GAME.totalPower(f); if (pw > bp) { bp = pw; best = f; } }
          for (const g of members().map(x => x[0])) if (g.stance === 'peace') g.loyalty += 5;
          if (best) { const r = GAME.proposePeace(P(), best); GAME.log(r.msg, 'dip'); }
        } },
        { t: '驳回，战事继续', d: '主和派忠诚 −6，朝议倾向主战 +8', fn: () => { for (const g of members().map(x => x[0])) if (g.stance === 'peace') g.loyalty -= 6; S().court.lean += 8; } },
      ],
    },
    court_war: {
      title: '北伐提议',
      text: () => '主战诸臣慷慨陈词：「中原遗民，南望王师又一年！今兵精粮足，正宜挥师北上，克复神州。」',
      choices: [
        { t: '嘉奖忠勇，整军备战', d: '主战派忠诚 +6，权威 +2（不必立即开战）', fn: () => { for (const g of members().map(x => x[0])) if (g.stance === 'war') g.loyalty += 6; S().court.auth += 2; } },
        { t: '时机未到', d: '主战派忠诚 −6，朝议倾向主和', fn: () => { for (const g of members().map(x => x[0])) if (g.stance === 'war') g.loyalty -= 6; S().court.lean -= 8; } },
      ],
    },
    court_powerful: {
      title: '权臣擅权',
      text: p => `宰相${G(p.gen).name}久居相位，门生故吏遍布朝野，台谏噤声，奏章多不得上达天听。`,
      choices: [
        { t: '罢免宰相', d: p => `${G(p.gen).name}将离任，权威 −8，该将领的忠诚大幅下降`, fn: p => { const g = G(p.gen); vacate('zaixiang'); g.loyalty -= 30; S().court.auth -= 8; GAME.log(`${g.name}被罢免宰相职务。`, 'big'); } },
        { t: '优容之', d: '权威 −5，钱 +80（权臣进献）', fn: () => { S().court.auth -= 5; GAME.fac(P()).gold += 80; } },
        { t: '任御史中丞以制衡', d: '需在朝堂中任命御史中丞；本次权威 −2', fn: () => { S().court.auth -= 2; } },
      ],
    },
    court_feud: {
      title: '文武相争',
      text: p => `主战的${G(p.a).name}与主和的${G(p.b).name}在朝堂上争执不下，互相弹劾。`,
      choices: p => [
        { t: `支持${G(p.a).name}`, d: '朝议倾向主战 +12，对方忠诚 −12', fn: () => { S().court.lean += 12; G(p.b).loyalty -= 12; G(p.a).loyalty += 5; } },
        { t: `支持${G(p.b).name}`, d: '朝议倾向主和 +12，对方忠诚 −12', fn: () => { S().court.lean -= 12; G(p.a).loyalty -= 12; G(p.b).loyalty += 5; } },
        { t: '各打五十大板', d: '双方忠诚 −5，权威 +3', fn: () => { G(p.a).loyalty -= 5; G(p.b).loyalty -= 5; S().court.auth += 3; } },
      ],
    },
    court_remon: {
      title: '谏臣直言',
      text: p => `${G(p.gen).name}上疏直言时弊，言辞激切，指斥宫闱用度奢靡、边备废弛。`,
      choices: [
        { t: '虚心纳谏', d: '钱 −40，全国民心略升，进谏者忠诚 +10', fn: p => { GAME.fac(P()).gold -= 40; G(p.gen).loyalty += 10; for (const c of GAME.citiesOf(P())) GAME.changeCityLoyalty(c, 2); } },
        { t: '留中不发', d: '无事', fn: () => {} },
        { t: '因诽谤惩处他', d: '权威 +4，群臣忠诚 −4', fn: p => { S().court.auth += 4; for (const g of members().map(x => x[0])) g.loyalty -= 4; } },
      ],
    },
    court_grudge: {
      title: '将相怨望',
      text: p => `${G(p.gen).name}多次抱怨赏赐配不上功劳。近臣私下禀报，担心他可能叛变。`,
      choices: [
        { t: '厚加封赏', d: '钱 −120，该将领忠诚 +30', fn: p => { GAME.fac(P()).gold -= 120; G(p.gen).loyalty += 30; } },
        { t: '温言抚慰', d: '该将领忠诚 +10，权威 −2', fn: p => { G(p.gen).loyalty += 10; S().court.auth -= 2; } },
        { t: '解除他的兵权', d: '解除这名将领的职务，忠诚 −15，权威 +3', fn: p => { GAME.unassign(p.gen); G(p.gen).loyalty -= 15; S().court.auth += 3; } },
      ],
    },
  };
  function register() { if (typeof EVENTS !== 'undefined') Object.assign(EVENTS.DEFS, DEFS); }
  register();
  return { candidates, OFFICES, EMPERORS, ER_SHENG, STANCE_NAME, init, ensure, emperor, regency, updateEmperorArt, reignNote, holder, assign, vacate, bonus, officeOf, officeScore,
    vote, applyVote, activePlan, planRemaining, canRewardPlan, frontArmy, PLANS, PLAN_SEASONS, turn, onWin, onLoss, rewardTerms, reward, members, rankTerms, grantRank, powerBase, marriageDecree };
})();
if (typeof module !== 'undefined') module.exports = COURT;
