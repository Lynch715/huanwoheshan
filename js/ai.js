// 电脑势力：内政、征兵、行军、外交
var AI = (function () {
  const U = DATA.UNITS;
  const S = () => GAME.S;
  const rand = Math.random;

  // 电脑之间的兵事节奏（单位：季）
  const AI_WAR_RATE = 0.14;    // 每季按好战度起衅的概率系数（原 0.06，对我朝仍为 0.06）
  const AI_WAR_COOLDOWN = 6;   // 上次宣战后至少隔一年半再起新衅（对我朝仍为 10）
  const AI_WAR_MIN = 4;        // 电脑之间开战至少一年后才议和
  const MARCHES_PER_SEASON = 2;
  const AI_ASSAULT = 0.8;      // 攻电脑城池时，军力达到城防的倍数即敢攻（原 0.9）
  const REGIONAL_START_WEEK = 104;
  const elapsedWeeks = () => Math.floor(Math.round(S().T * 90) / 7);

  function turn(f, marches) {
    const F = GAME.fac(f);
    if (!F.alive) return;
    const cities = GAME.citiesOf(f);
    if (f === S().player) GAME.classifySupplies();
    if (f === S().player && GAME.seasonPulses(1)) {
      governSong(F);
      seekRespite(F, cities);
    }
    // 本次任官、组军只改将领身份，复用归属名单，挑选时仍读最新身份。
    let officers;
    const roster = () => officers ??= S().generals.filter(g => g.f === f);
    if (f === S().player || F.rebel) fillDeputies(f, S().armies, roster);
    if (f === 'rebel' && !cities.length) {
      for (let i = 0; i < GAME.seasonPulses(MARCHES_PER_SEASON); i++) {
        if (marches) marches.push({ time: GAME.seasonPulseTime(MARCHES_PER_SEASON, i), march: rebelArmies });
        else rebelArmies();
      }
      return;
    }
    let enemies = enemiesOf(f);
    if (!F.rebel) manageGrain(F, cities, enemies);
    const review = [13, 10, 8, 6][S().difficulty];
    if (!F.rebel && (S().turn === 0 || (S().turn + (F.capital || 0)) % review === 0)) governCities(cities, roster);
    const regional = regionalTurn(F, cities, enemies);
    if (regional?.opened) enemies = enemiesOf(f);
    research(f);
    const preparing = regional && regionalPrepare(F, cities, enemies, regional.plan);
    if (!preparing) {
      maintainUnits(F);
      if (f === S().player) dismissForDebt(F, cities, enemies);
      economy(f, cities, enemies);
      if (f !== S().player && !F.rebel && typeof COURT !== 'undefined') awardRanks(F, roster);
    }
    const declared = f !== 'rebel' && (opportunisticBreach(F, cities, enemies) || diplomacy(f, enemies));
    military(f, cities, declared ? enemiesOf(f) : enemies, roster, marches, regional?.plan);
  }

  function regionalArea(c) {
    const [lon, lat] = GEO.lonlatOf(GEO.colOf(c.tile), GEO.rowOf(c.tile));
    if (lon < 24 && lat >= 39) return 'westEurope';
    if (lon < 54 && lat >= 40) return 'eastEurope';
    if (lon < 28) return 'mediterranean';
    if (lon < 67) return 'westAsia';
    if (lon < 93) return lat >= 33 ? 'centralAsia' : 'southAsia';
    return lat < 29 && lon < 120 ? 'southeastAsia' : 'eastAsia';
  }

  function regionalLeaders(week) {
    const s = S(), period = [16, 13, 10, 8][s.difficulty];
    if (s.flags.regionalLeaders?.until > week) return s.flags.regionalLeaders.ids;
    const groups = new Map(), field = {};
    for (const a of s.armies) if (a.frontier == null && a.morale >= 45) field[a.f] = (field[a.f] || 0) + GAME.sumStr(a.units);
    for (const F of Object.values(s.factions)) {
      const f = F.id;
      if (!F.alive || F.rebel || f === s.player || f === 'liuqiu' || GAME.greatPowerPhase(f) || GAME.mongolCampaign(f) ||
          GAME.atWar(f, s.player)) continue;
      const cities = GAME.citiesOf(f), capital = GAME.city(F.capital);
      if (!capital || capital.f !== f || cities.length < 4 || (field[f] || 0) < 2000 ||
          F.food < 35 || foodBudgetTight(F) && F.gold < 200) continue;
      if (!s.cities.some(c => c.f && c.f !== f && c.f !== s.player && c.f !== 'rebel' && c.f !== 'liuqiu' &&
          !protectedTown(c, f) && !GAME.greatPowerBlocks(c, f, 'diplomacy') && cities.some(h => GEO.dist(c.tile, h.tile) <= 6))) continue;
      const score = cities.length * 4 + Math.min(8, field[f] / 1250) + cities.reduce((n, c) => n + c.pop, 0) / 100;
      const region = regionalArea(capital), list = groups.get(region) || [];
      list.push({ f, score });
      groups.set(region, list);
    }
    const ids = [...groups.values()].flatMap(list => list.sort((a, b) => b.score - a.score || (a.f < b.f ? -1 : 1))
      .slice(0, s.difficulty >= 2 ? 2 : 1).map(row => row.f));
    s.flags.regionalLeaders = { ids, until: week + period };
    return ids;
  }

  function regionalTurn(F, cities, enemies) {
    const s = S(), f = F.id, week = elapsedWeeks();
    if (week < REGIONAL_START_WEEK || !regionalLeaders(week).includes(f) || f === s.player || f === 'liuqiu' ||
        GAME.greatPowerPhase(f) || GAME.mongolCampaign(f)) return null;
    const plan = F.regionalPlan ||= {};
    if (enemies.includes(s.player)) {
      plan.target = null;
      plan.review = week;
      return { plan };
    }
    const current = GAME.city(plan.target);
    if (current && current.f === plan.enemy && week < plan.review && GAME.atWar(f, current.f)) return { plan };
    if (plan.target == null && week < plan.review) return { plan };
    plan.target = null;
    plan.enemy = null;
    plan.review = week + [16, 13, 10, 8][s.difficulty];
    if (foodBudgetTight(F) || F.gold < 50) return { plan };
    const armies = s.armies.filter(a => a.f === f && a.frontier == null && a.morale >= 45 && GAME.sumStr(a.units) >= 1500);
    if (!armies.length) return { plan };
    const wars = enemies.filter(id => id !== 'rebel'), stock = weeklyGrain(F);
    const launch = s.difficulty > 0 && !wars.length && F.food >= 70 && F.food + Math.min(0, stock) * 12 >= 60 &&
      s.T >= (F.lastWar ?? -Infinity) + AI_WAR_COOLDOWN && !GAME.vassalLord(f);
    const eligible = new Map();
    const mayTarget = id => {
      if (eligible.has(id)) return eligible.get(id);
      const rel = GAME.getRel(f, id);
      const ok = wars.includes(id) || launch && rel.op <= 25 && !rel.ally && !rel.vassal && !rel.marriage &&
        !GAME.peacePledges(f, id).length && !Object.keys(rel.pacts || {}).some(kind => GAME.pact(f, id, kind)) &&
        !GAME.vassalLord(id) && !GAME.allied(id, s.player) && GAME.pact(id, s.player, 'defense')?.foe !== f &&
        s.cities.filter(c => c.f === id).length <= cities.length + 1;
      eligible.set(id, ok);
      return ok;
    };
    const candidates = [];
    for (const c of s.cities) {
      if (!c.f || c.f === f || c.f === s.player || c.f === 'rebel' || c.f === 'liuqiu' || !GAME.fac(c.f)?.alive ||
          protectedTown(c, f) || GAME.greatPowerBlocks(c, f, 'diplomacy')) continue;
      let distance = 7;
      for (const h of cities) distance = Math.min(distance, GEO.dist(h.tile, c.tile));
      if (distance > 6 || !mayTarget(c.f)) continue;
      const defenders = GAME.sumStr(c.garrison) + (GAME.armyAt(c.tile)?.units.reduce((n, u) => n + u.s * 5, 0) || 0);
      if (!wars.includes(c.f) && defenders > 2500) continue;
      const armyDistance = Math.min(...armies.map(a => GEO.dist(a.tile, c.tile)));
      if (armyDistance > 13) continue;
      const score = distance * 3 + armyDistance * .65 + defenders / 300 + c.wall * .055 - Math.min(5, c.pop / 5) - (c.port ? 1 : 0);
      candidates.push({ c, score });
    }
    candidates.sort((a, b) => a.score - b.score || a.c.id - b.c.id);
    const supplied = GAME.supplyForMarch(f);
    let target;
    for (const { c } of candidates.slice(0, 6)) {
      const attackers = armies.map(a => ({ a, distance: GEO.dist(a.tile, c.tile) }))
        .sort((a, b) => a.distance - b.distance || a.a.id - b.a.id).slice(0, 3);
      if (attackers.some(({ a, distance }) => {
        if (distance > 13) return false;
        const canFeed = tile => supplied(tile, a);
        const route = GAME.findPath(a, c.tile, 400, canFeed, c.f);
        return route?.length <= 15 && (distance <= 2 || canFeed(route.at(-2) ?? a.tile) || canFeed(route.at(-3) ?? a.tile));
      })) {
        target = c;
        break;
      }
    }
    if (!target) return { plan };
    const opened = !GAME.atWar(f, target.f);
    if (opened) GAME.declareWar(f, target.f);
    if (!GAME.atWar(f, target.f)) return { plan };
    plan.enemy = target.f;
    plan.target = target.id;
    plan.review = week + [32, 26, 24, 22][s.difficulty];
    return { plan, opened };
  }

  function regionalPrepare(F, cities, enemies, plan) {
    const week = elapsedWeeks(), weekly = weeklyGrain(F);
    const newTowns = cities.filter(c => c.recentCapture && Math.round((S().T - c.recentCapture.t) * 90) < 26 * 7);
    if (newTowns.length && week % 4 === 0 && weekly < 2) prioritizeFood(F, newTowns);
    if (foodBudgetTight(F)) {
      if (F.food >= 35 && week % 4 === 0 && GAME.foodStorage(F.id, cities) >= F.food + 100) {
        EVENTS.buyFamineGrain(F.id, 1, { target: Math.max(110, -weekly * 12), reserve: 115 });
      }
      if (foodBudgetTight(F)) return false;
    }
    if (plan.unit == null) {
      const counts = {};
      const count = (units, weight) => {
        for (const u of units) {
          const unit = DATA.unitBase(u.t);
          if (['inf', 'bow', 'cav'].includes(unit)) counts[unit] = (counts[unit] || 0) + u.s * weight;
        }
      };
      for (const c of cities) count(c.garrison, 1);
      for (const a of S().armies) if (a.f === F.id && a.frontier == null) count(a.units, 3);
      plan.unit = Object.keys(counts).filter(id => id !== 'cav' || cities.some(c => c.buildings.stable))
        .sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1))[0];
    }
    const id = plan.unit, info = GAME.unitStudyInfo(F.id, id, true);
    if (!info || info.done || info.order || Object.keys(F.unitStudies || {}).length >= DATA.UNIT_STUDY.aiConcurrent[S().difficulty] ||
        F.gold < 45 && (F.income.gold || 0) <= (F.income.upkeep || 0)) return false;
    const reserve = enemies.some(foe => foe !== 'rebel') ? 60 : 45, foodNeed = info.food + reserve - Math.min(0, weekly) * 8;
    const netGold = ((F.income.gold || 0) + (F.income.trib || 0) - (F.income.upkeep || 0)) * GAME.E();
    const canSave = (gold, food) => F.gold + Math.max(0, netGold) * 13 >= gold + reserve &&
      F.food + Math.max(0, weekly) * 13 >= food;
    if (info.lacks.length) {
      const key = info.facilities.find(x => !x.ready)?.key;
      if (cities.some(c => c.queue.some(q => q.kind === 'b' && q.id === key))) return false;
      const spots = cities.filter(c => !c.queue.length).sort((a, b) => b.pop - a.pop || a.id - b.id);
      for (const c of spots) {
        const b = GAME.buildingInfo(c, key);
        if (b.blocked || b.unavailable || b.done || b.noSpace) continue;
        if (b.reason === '' && F.gold - b.gold >= reserve && F.food - b.food >= reserve && GAME.queueBuilding(c.id, key)) return true;
        if (week % 4 === 0 && F.food < b.food + reserve) EVENTS.buyFamineGrain(F.id, 1, { target: b.food + reserve, reserve: reserve + b.gold });
        return canSave(b.gold, b.food + reserve);
      }
      return false;
    }
    if (week % 4 === 0 && F.food < foodNeed && F.food + 100 <= GAME.foodStorage(F.id, cities)) {
      EVENTS.buyFamineGrain(F.id, 1, { target: foodNeed, reserve: info.gold + reserve });
    }
    if (F.gold - info.gold >= reserve && F.food >= foodNeed && GAME.startUnitStudy(F.id, id, true)) return true;
    // 暂缓非急需支出，粮钱更紧张时仍执行常规补粮与生产。
    if (weekly < 1 && week % 4 === 0) prioritizeFood(F, cities);
    return canSave(info.gold, foodNeed);
  }

  function awardRanks(F, roster) {
    const level = S().difficulty, interval = [24, 16, 12, 8][level];
    if (S().turn % interval !== 0 || F.gold < 160) return;
    const reserve = level === 3 ? 100 : 180;
    const ready = [];
    for (const g of roster()) {
      if ((g.lv || 1) < 2) continue;
      const army = g.status === 'army' ? GAME.army(g.loc) : null;
      const town = g.status === 'gov' ? GAME.city(g.loc) : null;
      const civil = GAME.rankIdentity(g) === 'civil';
      let use = 0;
      if (civil && town?.f === F.id) use = town.pop * 6;
      if (civil && army?.deputy === g.id) use = GAME.sumStr(army.units) / 70;
      if (!civil && army?.gen === g.id) use = GAME.sumStr(army.units) / 40;
      if (!use) continue;
      const terms = COURT.rankTerms(g, true);
      if (terms && !terms.reason && F.gold - terms.cost >= reserve) ready.push({ g, score: use / terms.cost });
    }
    ready.sort((a, b) => b.score - a.score || a.g.id - b.g.id);
    if (ready.length) COURT.grantRank(ready[0].g, true);
  }

  function militaryMix(f, cities) {
    const counts = {};
    const count = (units, weight) => {
      for (const u of units) {
        const base = DATA.unitBase(u.t);
        counts[base] = (counts[base] || 0) + u.s * weight;
      }
    };
    for (const c of cities) count(c.garrison, 1);
    for (const a of S().armies) if (a.f === f && a.frontier == null) count(a.units, 2);
    return counts;
  }

  function trainUnitTypes(F, cities, enemies) {
    const { aiInterval, aiConcurrent } = DATA.UNIT_STUDY, level = S().difficulty;
    const interval = excessCash(F) ? Math.min(4, aiInterval[level]) : aiInterval[level];
    if (F.rebel || foodBudgetTight(F) || S().turn % interval !== 0 || Object.keys(F.unitStudies || {}).length >= aiConcurrent[level]) return;
    const counts = militaryMix(F.id, cities);
    if (F.id === 'liuqiu') counts.navy = (counts.navy || 0) * 2;
    const smart = F.id !== S().player;
    const income = F.income || {};
    const netGold = ((income.gold || 0) + (income.trib || 0) - (income.upkeep || 0)) * 7 / 90;
    const goldReserve = (level === 3 ? 35 : 80) - (smart ? Math.min(0, netGold) * 8 : 0);
    const foodReserve = enemies.some(f => f !== 'rebel') ? 60 : 32;
    const foodAfterReserve = F.food - foodReserve + Math.min(0, weeklyGrain(F)) * 8;
    const value = (id, info) => {
      if (!smart) return counts[id];
      const earlier = DATA.UNIT_STUDY.tiers[info.current - 1], later = DATA.UNIT_STUDY.tiers[info.next - 1];
      const unit = U[id];
      const gain = id === 'navy' ? unit.sea * (later.atk - earlier.atk) : unit.atk * (later.atk - earlier.atk);
      const defense = (id === 'navy' ? unit.sea : unit.def) * (later.def - earlier.def);
      return counts[id] * (gain + defense) / (info.gold + info.food * .8 + info.weeks * 2);
    };
    const choices = Object.keys(counts).map(id => ({ id, info: GAME.unitStudyInfo(F.id, id, true) }))
      .filter(({ id, info }) => info?.reason === '' && (!smart || counts[id] >= 150) &&
        F.gold - info.gold >= goldReserve && info.food <= foodAfterReserve)
      .map(({ id, info }) => ({ id, info, value: value(id, info) }))
      .sort((a, b) => b.value - a.value || a.info.gold - b.info.gold);
    return choices.length > 0 && GAME.startUnitStudy(F.id, choices[0].id, true);
  }

  function maintainUnits(F) {
    const s = S(), acted = s._unitMaintenance ||= {};
    if (!GAME.seasonPulses(1) || acted[F.id] === s.turn) return;
    const reserve = Math.max(100, 2 * (F.income.upkeep || 0));
    let refill = null, regroup = null;
    for (const a of s.armies) {
      if (a.f !== F.id || a.frontier != null || a.battleTurn === s.turn) continue;
      const groups = {};
      a.units.forEach((u, i) => {
        if (u.s >= 100) return;
        const group = groups[u.t] ||= { indices: [], strength: 0 };
        group.indices.push(i);
        group.strength += u.s;
      });
      for (const { indices, strength } of Object.values(groups)) {
        if (indices.length < 2) continue;
        if (strength > (indices.length - 1) * 100 + 1e-9) {
          regroup ??= { a, indices };
          continue;
        }
        if (GAME.consolidateUnits(a, indices, true).ok) {
          acted[F.id] = s.turn;
          return;
        }
      }
      if (refill || F.gold <= reserve || GAME.cityAt(a.tile)?.f !== F.id) continue;
      for (let i = 0; i < a.units.length; i++) {
        if (a.units[i].s >= 75) continue;
        const info = GAME.reinforcementInfo(a, [i], true);
        if (info.ok && F.gold - info.cost.gold >= reserve) { refill = { a, i }; break; }
      }
    }
    if (regroup && GAME.consolidateUnits(regroup.a, regroup.indices, true).ok) acted[F.id] = s.turn;
    else if (refill && GAME.reinforceUnits(refill.a, [refill.i], true).ok) acted[F.id] = s.turn;
  }

  function dismissForDebt(F, cities, enemies) {
    const s = S(), season = s.year * 4 + s.season;
    const debt = (s._dismissalDebt ||= { since: null, season, dismissed: 0 });
    if (debt.season !== season) { debt.season = season; debt.dismissed = 0; }
    if (F.gold >= 0) { debt.since = null; return; }
    debt.since ??= s.T;
    if (debt.dismissed >= 4 || !GAME.coalitionDue(debt.since + 2)) return;
    const capital = GAME.city(F.capital);
    if (s.flags.league?.stage === 'war' || cities.length <= 3 || capital?.f !== F.id || GAME.enemyAdjacent(capital.tile, F.id)) return;

    function dismiss(owner, indices) {
      const result = GAME.dismissUnits(owner, indices.slice(0, 4 - debt.dismissed));
      if (result.ok) debt.dismissed += result.indices.length;
    }
    const over = c => c.garrison.length - GAME.garrisonCap(c);
    for (const c of cities.filter(c => over(c) > 0).sort((a, b) => over(b) - over(a))) {
      if (debt.dismissed >= 4) return;
      const cap = GAME.garrisonCap(c);
      dismiss(c, c.garrison.slice(cap).map((u, i) => cap + i));
    }
    if (debt.dismissed >= 4) return;

    const front = [...s.cities, ...s.armies].filter(o => enemies.includes(o.f)).map(o => o.tile);
    const armies = s.armies.filter(a => a.f === F.id && !GAME.dismissalReason(a)).map(a => ({
      a, distance: front.reduce((nearest, tile) => Math.min(nearest, GEO.dist(a.tile, tile)), Infinity), power: armyPower(a),
    }));
    armies.sort((a, b) => b.distance - a.distance || a.power - b.power);
    for (const { a } of armies) {
      if (debt.dismissed >= 4) break;
      const indices = a.units.map((u, i) => i).sort((i, j) => unitPower(a.units[i]) - unitPower(a.units[j]));
      dismiss(a, indices);
    }
  }

  function governSong(F) {
    const s = S(), flags = s.flags, season = s.year * 4 + s.season;
    const expenses = (F.income.upkeep || 0) + Math.max(0, -(F.income.trib || 0));
    if (flags.autoRankSeason !== season && F.gold >= expenses * 3) {
      let officer = null;
      for (const g of s.generals) {
        if (g.f !== s.player || !g.wins || (officer && officer.wins >= g.wins)) continue;
        const terms = COURT.rankTerms(g);
        if (terms && !terms.reason) officer = g;
      }
      if (officer && COURT.grantRank(officer).ok) flags.autoRankSeason = season;
    }
    if (flags.autoVassalT != null && !GAME.coalitionDue(flags.autoVassalT + 8)) return;
    const power = GAME.totalPower(s.player);
    let choice = null, opinion = DATA.VASSAL.opinion - 1;
    for (const f of GAME.playerBorders()) {
      const op = GAME.getRel(s.player, f).op;
      if (op > opinion && op >= DATA.VASSAL.opinion && GAME.vassalTerms(f, power)?.ok) {
        choice = f;
        opinion = op;
      }
    }
    if (choice && GAME.investVassal(choice).ok) flags.autoVassalT = s.T;
  }

  function shoreUpDefenses(f, cities) {
    const { peaceCities } = GAME.difficultyRules().command;
    return f === S().player && peaceCities && S().year >= 1195 && cities.length <= peaceCities;
  }

  function seekRespite(F, cities) {
    if (!shoreUpDefenses(F.id, cities)) return;
    const rivals = enemiesOf(F.id).filter(f => f !== 'rebel').sort((a, b) => GAME.warScore(F.id, a) - GAME.warScore(F.id, b));
    for (const rival of rivals) {
      const separate = GAME.leagueMember(rival);
      const terms = GAME.proposePeace(F.id, rival, false, separate);
      if (terms.ok) break;
      if (terms.counter && F.gold >= terms.counter * 20 && GAME.proposePeace(F.id, rival, terms.counter, separate).ok) break;
    }
  }

  function marriageAnswer(p) {
    const { player, flags } = S();
    if (GAME.totalPower(player) > GAME.totalPower(p.from)) return 1;
    const terms = GAME.marriageRequestTerms(p.from);
    if (terms.war) {
      return terms.enabled && flags.lastCityLoss != null && !GAME.coalitionDue(flags.lastCityLoss + 2) ? 0 : 1;
    }
    const tribute = p.amt ?? GAME.marriageTribute(p.from);
    return GAME.fac(player).gold >= tribute * DATA.MARRIAGE.tributeSeasons ? 2 : 1;
  }

  function eventAnswer(p) {
    if (p.ev === 'allycall' && GAME.mongolCampaign(p.enemy) && S().year < DATA.MONGOL_RISE.songWarYear) return 1;
    if (p.ev === 'defenseCall' && GAME.defenseObligation(S().player, p.enemy, p.iron).reason) return 1;
    if (p.ev === 'marriageRequest') return marriageAnswer(p);
    if (p.ev === 'cityPromotion') {
      const c = GAME.city(p.city);
      return c.role ? 0 : Object.keys(DATA.CITY_ROLES).indexOf(preferredRole(c, isBorder(c, enemiesOf(c.f))));
    }
    if (p.ev === 'vassalAnnex') {
      const owned = S().cities.filter(c => c.f).length;
      const extraShare = GAME.citiesOf(p.from).length * (1 - DATA.VASSAL.share) / owned;
      return GAME.playerThreat().score + extraShare >= GAME.difficultyRules().coalition.threat ? 1 : 0;
    }
    return 0;
  }

  function enemiesOf(f) {
    const out = [];
    for (const x in S().factions) if (x !== f && GAME.fac(x).alive && GAME.atWar(f, x)) out.push(x);
    return out;
  }

  function prisonersTurn() {
    for (const g of S().generals) {
      if (g.status !== 'captive' || g.capT === S().T || g.capBy === S().player || !GAME.fac(g.capBy)?.alive) continue;
      if (g.f === S().player) {
        if (typeof COURT !== 'undefined') COURT.ensure(g);
        if (!(g.hist && g.loyal) && rand() < 0.05) GAME.defectCaptive(g);
      } else GAME.recruitCaptive(g.id, g.capBy);
    }
  }

  function research(f) {
    const F = GAME.fac(f);
    if (F.research) return;
    const av = GAME.availableTechs(f);
    if (!av.length) return;
    const foodTech = !F.rebel && foodBudgetTight(F) && ['weitian', 'changping'].find(id => av.includes(id));
    if (foodTech) { F.research = foodTech; return; }
    const smart = f !== S().player && !F.rebel;
    let value = () => 0;
    if (smart) {
      const cities = GAME.citiesOf(f), ports = cities.filter(c => c.port).length;
      const mix = militaryMix(f, cities);
      const soldiers = Object.values(mix).reduce((sum, n) => sum + n, 0);
      const atWar = enemiesOf(f).some(enemy => enemy !== 'rebel');
      const seaShare = (mix.navy || 0) / Math.max(1, soldiers);
      const tradeShare = ports / Math.max(1, cities.length);
      const short = F.food < 150 && weeklyGrain(F) <= 1;
      const equipment = new Set(Object.keys(mix).flatMap(base => {
        const before = U[base], next = U[DATA.UPGRADES[base]];
        return [before?.tech, next?.tech].filter(Boolean);
      }));
      value = id => {
        const fx = GAME.techEff(id);
        const support = (fx.foodPct || 0) * (short ? 6 : 2) + (fx.supply || 0) * (short ? 4 : 2) +
          (fx.prodPct || 0) * 2 + (fx.sciPct || 0) * 2 + (fx.goldPct || 0) * 2 +
          (fx.tradePct || 0) * tradeShare * 2 + (fx.seaMP || 0) * seaShare / 2;
        const relevantUnits = Object.entries(fx.unit || {}).reduce((sum, [type, bonus]) =>
          sum + bonus * (type === 'all' ? 1 : (mix[type] || 0) / Math.max(1, soldiers)), 0);
        const forces = relevantUnits * 4 + (fx.landMP || 0) * .35 + (fx.morale || 0) * .07 +
          (equipment.has(id) ? .25 : 0) + (id === 'haichuan' || id === 'zhinanzhen' ? tradeShare * .3 : 0);
        return support + forces * (atWar ? 1.7 : 1);
      };
    }
    // 先为每项抽一次浮动。排序只使用固定分数。
    const options = av.filter(id => !smart || id !== 'beiwei' || f === 'song').map(id => ({
      id, score: DATA.TECHS[id].cost * (1 - (F.techLessons[id] || 0) * .2) / (1 + value(id)) + rand() * (smart ? 35 : 60),
    }));
    options.sort((a, b) => a.score - b.score);
    if (options.length) F.research = options[0].id;
  }

  function chooseUnit(c, atWarNow, sustainable) {
    const F = GAME.fac(c.f);
    const smart = c.f !== S().player && !F.rebel;
    const opts = GAME.unitOptions(c).filter(u => GAME.canAffordUnit(c, u) && (!smart || sustainable(u)));
    if (!opts.length) return null;
    const nomad = DATA.NOMAD[F.culture];
    const local = {};
    if (smart) for (const unit of c.garrison) {
      const base = DATA.unitBase(unit.t);
      local[base] = (local[base] || 0) + unit.s / 100;
    }
    const w = {};
    for (const o of opts) {
      const base = DATA.unitBase(o);
      let v = 1;
      if (base === 'inf') v = nomad ? 1.5 : 3.5;
      if (base === 'bow') v = 2.5;
      if (base === 'cav') v = nomad ? 3 : 1.5;
      if (base === 'hbow') v = 4;
      if (base === 'hcav') v = 2.5;
      if (base === 'fire') v = 3;
      if (base === 'siege') v = atWarNow ? 0.8 : 0.1;
      if (base === 'navy') v = ['japan', 'england', 'venice', 'sicily', 'denmark', 'norway', 'goryeo', 'byz'].includes(c.f) ? 0.6 : 0.05;
      if (base === 'elite') v = 1.5;
      if (smart) {
        if (base === 'navy' && c.f === 'liuqiu') v = 2.5;
        const tier = F.unitTiers?.[base] || 1;
        v *= (1 + .22 * (tier - 1)) / (1 + .4 * (local[base] || 0));
      }
      w[o] = o === 'mongol_keshig' && GAME.mongolCampaign(c.f) ? 6 : U[o].home ? v * 0.5 : v;
    }
    let tot = 0; for (const k in w) tot += w[k];
    let x = rand() * tot;
    for (const k in w) { x -= w[k]; if (x <= 0) return k; }
    return opts[0];
  }

  let borderCache = { state: null, key: '', set: null };
  function isBorder(c, enemies) {
    const key = c.f + '|' + GAME.S.turn + '|' + enemies.length;
    if (borderCache.state !== S() || borderCache.key !== key) {
      const es = new Set(enemies); es.add('rebel');
      const foes = S().cities.filter(o => o.f !== c.f && es.has(o.f));
      const set = new Set();
      for (const m of GAME.citiesOf(c.f)) for (const o of foes) if (GEO.dist(o.tile, m.tile) <= 7) { set.add(m.id); break; }
      borderCache = { state: S(), key, set };
    }
    return borderCache.set.has(c.id);
  }

  // 富余程度 0–1：库存超出储备（约八季军费，至少 400）的部分，相对储备的倍数
  function richness(F) {
    const inc = F.income || {};
    const reserve = Math.max(400, (inc.upkeep || 0) * 8);
    return Math.max(0, Math.min(1, (F.gold - reserve) / (reserve * 3)));
  }

  function preferredRole(c, border) {
    if (c.port && c.buildings.shibosi) return 'commerce';
    if (border) return 'military';
    const capital = GAME.city(GAME.fac(c.f).capital);
    if (capital && GEO.dist(c.tile, capital.tile) <= 4) return 'learning';
    const y = GAME.cityYield(c);
    return [['grain', y.food], ['industry', y.prod], ['commerce', y.gold], ['learning', y.sci]]
      .reduce((best, entry) => entry[1] > best[1] ? entry : best)[0];
  }

  function governCities(cities, roster) {
    if (!cities.length) return;
    const suited = g => g && g.zheng >= 60 && !(g.wound > 0) &&
      (GAME.civil(g) || g.zheng >= g.tong && GAME.versatile(g));
    const candidates = roster().filter(g => GAME.availableIdle(g) && suited(g));
    if (!candidates.length) return;
    const F = GAME.fac(cities[0].f), grainWeight = foodBudgetTight(F) ? 2 : 1;
    const urgency = c => Math.max(0, 55 - c.loyalty);
    const priority = c => c.pop + (c.cap ? 4 : 0) + urgency(c) * 2 + (c.buildings.academy || 0) * 3;
    const seats = cities.map(c => ({ c, score: priority(c) })).sort((a, b) => b.score - a.score || a.c.id - b.c.id);
    for (const { c } of seats) {
      if (!candidates.length) break;
      let best = null, benefit = c.governor == null ? 0 : 2;
      for (const g of candidates) {
        const gain = GAME.governorGain(g.id, c.id);
        const score = (gain.food * grainWeight + gain.prod + gain.gold + gain.sci) * GAME.E() +
          gain.loyalty * (urgency(c) > 0 ? 1 : .25);
        if (score > benefit) { best = g; benefit = score; }
      }
      if (!best) continue;
      const previous = GAME.gen(c.governor);
      if (GAME.assignGovernor(best.id, c.id)) {
        candidates.splice(candidates.indexOf(best), 1);
        if (GAME.availableIdle(previous) && suited(previous)) candidates.push(previous);
      }
    }
  }

  function bestBuilding(options, border, c) {
    let best = null, high = 0;
    for (const id of options) {
      const e = GAME.bldEff(id), B = DATA.BUILDINGS[id];
      const food = (e.food || 0) * 1.3 + (e.foodPct || 0) * 25;
      const prod = (e.prod || 0) + (e.prodPct || 0) * 20;
      const gold = (e.gold || 0) + (e.goldPct || 0) * 20 + (e.tradeSlot || 0) * 6;
      const sci = (e.sci || 0) * 0.8 + (e.sciPct || 0) * 10;
      const def = (e.wall || 0) * (border ? 0.15 : 0.04) + (e.recruitCost || 0) * 10;
      const bias = c ? { grain: food, industry: prod, commerce: gold, military: def, learning: sci }[c.role] || 0 : 0;
      const need = c ? (c.store < 0 ? food : 0) + (c.loyalty < 40 ? (e.happy || 0) : 0) : 0;
      const val = (food + prod + gold + sci + def + bias + need + (e.happy || 0) * 0.5 +
        (e.horse || 0) * 2 + (e.iron || 0) * 2) / Math.max(30, B.prod || 50);
      if (val > high) { best = id; high = val; }
    }
    return high > 0.04 ? best : null;
  }
  function delegatedTurn() {
    const s = S(), F = GAME.fac(s.player), report = [];
    if (!F.alive || s.defeat) return;
    const canSpend = ({ gold = 0, food = 0 }) => (!gold && !food) ||
      (F.gold - gold >= s.delegationReserve && F.food - food >= s.delegationReserve);
    for (const c of GAME.citiesOf(s.player)) {
      if (!c.delegated || c.governor == null) continue;
      if (c.loyalty < 35 && canSpend({ gold: GAME.reliefCost(c) }) && GAME.relief(c.id, true)) report.push(c.name + '赈济');
      if (c.queue.length) continue;
      if (GAME.queueTier(c.id, true)) { report.push(c.name + '筹备升等'); continue; }
      const short = c.garrison.length < GAME.garrisonCap(c) * 0.6;
      if (short && F.gold > s.delegationReserve) {
        const unit = GAME.unitOptions(c).filter(u => !['siege', 'navy'].includes(DATA.unitBase(u)) &&
          canSpend(GAME.unitCost(c, u)) && GAME.canAffordUnit(c, u))
          .sort((a, b) => U[b].def - U[a].def || U[b].atk - U[a].atk)[0];
        if (unit && GAME.queueUnit(c.id, unit)) { report.push(c.name + '募' + U[unit].name + '一营'); continue; }
      }
      const building = bestBuilding(GAME.buildOptions(c).filter(id => canSpend(GAME.buildingInfo(c, id))), short, c);
      if (building && GAME.queueBuilding(c.id, building)) report.push(c.name + '营' + DATA.BUILDINGS[building].name);
    }
    if (report.length) GAME.log('诸州委政：' + report.join('，') + '。', 'eco');
  }

  function weeklyGrain(F) {
    return ((F.income.food || 0) - (F.income.foodUp || 0)) * 7 / 90;
  }
  function foodBudgetTight(F) {
    return F.food < 40 || weeklyGrain(F) < 0 && F.food < Math.max(110, -weeklyGrain(F) * 12);
  }
  function cashReserve(F) {
    return Math.max(240, (F.income.upkeep || 0) * 26 * 7 / 90);
  }
  function excessCash(F) {
    return !F.rebel && F.gold > cashReserve(F) + 300;
  }
  const militaryOrder = q => ['u', 'elite', 'change'].includes(q.kind);
  function manageGrain(F, cities, enemies) {
    const weekly = weeklyGrain(F);
    const stressed = F.food < 0 || weekly < 0 && F.food < Math.max(180, -weekly * 20);
    F.foodPressureDays = stressed ? (F.foodPressureDays || 0) + S().scale : 0;
    if (F.food < 40) {
      const target = Math.min(GAME.foodStorage(F.id, cities), Math.max(90, 40 - weekly * 8));
      EVENTS.buyFamineGrain(F.id, Math.min(8, Math.ceil((target - F.food) / 100)));
    }
    if (F.foodPressureDays < 56 || weekly >= 0) return;
    const surplus = cities.filter(c => c.garrison.length > 0 && !GAME.enemyAdjacent(c.tile, F.id)).map(c => ({
      c, keep: (isBorder(c, enemies) ? 1 : 0) + Number(c.cap),
    })).sort((a, b) => a.keep - b.keep || b.c.garrison.length - a.c.garrison.length || a.c.id - b.c.id);
    // 先减负担较重的超编和后方守军，保留正在接敌的部队。
    let needed = Math.min(6, Math.ceil(-weekly * 90 / 7 / 0.5));
    for (const { c, keep } of surplus) {
      if (needed <= 0) break;
      for (let i = c.garrison.length - 1; i >= 0 && c.garrison.length > keep && needed > 0; i--) {
        if (c.garrison[i].training != null) continue;
        c.garrison.splice(i, 1);
        needed--;
      }
    }
  }
  function prioritizeFood(F, cities) {
    for (const c of cities) {
      if (c.queue[0] && !militaryOrder(c.queue[0])) continue;
      const id = ['farm', 'granary'].find(id => {
        const info = GAME.buildingInfo(c, id);
        return info.reason === '' && (!info.food || F.food - info.food >= 25);
      });
      if (id && GAME.queueBuilding(c.id, id) && c.queue.length > 1) c.queue.unshift(c.queue.pop());
    }
  }
  function investCash(F, cities) {
    if (!excessCash(F) || S().turn % 4 || foodBudgetTight(F)) return false;
    let ordered = false;
    for (const c of cities) {
      if (!excessCash(F)) break;
      if (c.queue.length) continue;
      const id = ['farm', 'granary', 'arsenal', 'stable', 'waterFort', 'shibosi', 'clinic', 'academy', 'beacon', 'walls', 'market']
        .find(id => {
          const info = GAME.buildingInfo(c, id);
          return info.reason === '' && F.gold - info.gold >= cashReserve(F) &&
            F.food - info.food + Math.min(0, weeklyGrain(F)) * 8 >= 55;
        });
      if (!id || !GAME.queueBuilding(c.id, id)) continue;
      if (F.gold - GAME.hurryCost(c) >= cashReserve(F)) GAME.hurry(c.id);
      ordered = true;
    }
    return ordered;
  }

  function assessBuilding(c, id, quote, y, needs) {
    const row = DATA.FACILITIES[id];
    const effect = row?.[quote.level - 1][3] || GAME.bldEff(id);
    const current = row?.[quote.level - 2]?.[3];
    const change = key => (effect[key] || 0) - (current?.[key] || 0);
    const food = change('food') + (GEO.river[c.tile] ? change('riverFood') : 0) +
      (c.port ? change('coastFood') : 0) + y.food * change('foodPct');
    // 用本城的产量和可通航港口估算收益。常平仓的入库增量由结算按实计算。
    const trade = change('tradeSlot') > 0 ? GAME.routeTargets(c).slice(0, change('tradeSlot'))
      .reduce((sum, port) => sum + GAME.routeValue(c, port), 0) : 0;
    const gold = change('gold') + (c.port ? change('coastGold') : 0) +
      (y.gold - y.trade) * change('goldPct') + y.trade * change('tradePct') + trade +
      (id === 'quechang' ? DATA.STATE_ECONOMY.borderMarketGold : 0);
    const work = change('prod') + y.prod * change('prodPct');
    const learning = change('sci') + y.sci * change('sciPct');
    const elapsed = quote.weeks || Math.ceil(quote.cost * 90 / Math.max(1, y.prod * 7));
    const horizon = Math.max(0, 65 - elapsed) * 7 / 90;
    let value = horizon * (food * needs.foodWeight + gold * needs.goldWeight + work * 1.35 + learning * .75);
    value += change('happy') * (c.loyalty < 45 ? 4 : c.loyalty < 65 ? 2 : 1);
    value += change('wall') * (needs.threat ? 1.15 : needs.border ? .55 : .07);
    value += change('recruitCost') * (needs.border ? 90 : 32) + change('iron') * 4;
    value += change('storage') * .025 + change('disaster') * (c.store < 0 ? 35 : 16);
    value += change('medicine') * (needs.border && c.garrison.length >= 3 ? 125 : 20) + change('sight') * (needs.border ? 8 : 1);
    if (needs.scholar) value += change('training') * 180;
    if (id === 'stable' && needs.horse) value += 21 + change('horse') * 2;
    if (id === 'arsenal' && quote.level > needs.arsenal) value += needs.drills * (quote.level === 1 ? 20 : 12);
    if (id === 'waterFort' && quote.level > needs.waterFort) value += needs.fleet * 10;
    if (id === 'dock' && c.port && needs.fleet) value += 14;
    if (needs.promotion) {
      const u = needs.promotion;
      if (quote.level === 1 && GAME.buildingCount(c) < u.buildings) value += 9;
      if (id === u.need && !c.buildings[id] || u.anyOf?.includes(id) && !u.anyOf.some(b => c.buildings[b])) value += 24;
    }
    return (value - quote.gold * needs.goldCost - quote.food * needs.foodWeight * .30) / (elapsed + 4);
  }

  function developCities(F, cities, enemies) {
    const level = S().difficulty;
    const hostility = enemies.some(f => f !== 'rebel');
    const weekly = weeklyGrain(F);
    const upkeep = (F.income.upkeep || 0) * 7 / 90;
    const cashFloor = Math.max([90, 75, 65, 55][level], upkeep * 10);
    const grainFloor = (hostility ? 65 : 50) - Math.min(0, weekly) * 8;
    const goldCost = .24 - richness(F) * .12;
    const slots = Math.max(1, Math.ceil(cities.length * [.65, .75, .83, .9][level]));
    const fundedSlots = Math.max(1, Math.ceil(cities.length * [.20, .25, .32, .40][level]));
    let available = slots, funded = fundedSlots;
    for (const c of cities) {
      const active = c.queue[0];
      if (!active || !['b', 'tier', 'work'].includes(active.kind)) continue;
      available--;
      if (active.timed || active.kind === 'work') funded--;
    }
    const canSpend = ({ gold, food }) => (!gold || F.gold - gold >= cashFloor) && (!food || F.food - food >= grainFloor);
    const ships = [...cities.flatMap(c => c.garrison), ...S().armies.filter(a => a.f === F.id && a.frontier == null).flatMap(a => a.units)];
    const fleet = Math.min(3, fleetStrength(ships) / 1000);
    const drills = ['inf', 'bow', 'cav'].filter(id => (F.unitTiers?.[id] || 1) < 3 && !F.unitStudies?.[id]).length;
    const facility = id => cities.reduce((best, c) => Math.max(best, c.buildings[id] || 0,
      c.queue.find(q => q.kind === 'b' && q.id === id)?.level || 0), 0);
    const arsenal = facility('arsenal'), waterFort = facility('waterFort');
    const orders = [];
    for (const c of cities) {
      if (c.queue.length) continue;
      const threat = GAME.enemyAdjacent(c.tile, F.id);
      const canPromote = !threat && GAME.canUpgradeCity(c);
      const urgent = canPromote && c.pop >= GAME.cityTier(c).pop - 2;
      if (!threat && !urgent && available <= 0 || threat && c.garrison.length < 2) continue;
      const border = threat || isBorder(c, enemies);
      if (!urgent && hostility && (border || c.cap) && c.garrison.length < 2) continue;
      const y = GAME.cityYield(c);
      const u = DATA.CITY_TIERS[c.tier + 1]?.upgrade, gov = GAME.gen(c.governor);
      const promotion = u && !c.cap && c.pop >= u.pop - 1 && gov && gov.zheng >= (u.governor || 0) ? u : null;
      if (canPromote) {
        const weeks = Math.ceil(GAME.tierUpgrade(c).cost * 90 / Math.max(1, y.prod * 7));
        const score = (50 + y.food + y.prod + y.gold) / (weeks + 4);
        orders.push({ c, score, tier: true, urgent });
        if (urgent) continue;
      }
      const needs = { border, threat, arsenal, waterFort, drills, fleet, promotion, goldCost,
        foodWeight: c.store < 0 ? 4 : weekly < .5 || F.food < 120 ? 2.7 : 1.45,
        goldWeight: F.gold < cashFloor + 160 ? 1.75 : 1,
        scholar: GAME.civil(gov) && (gov.lv || 1) < 10,
        horse: DATA.NOMAD[F.culture] || border && F.horse > 5 };
      const full = GAME.buildingFull(c);
      for (const id in DATA.BUILDINGS) {
        if (threat && id !== 'walls' && id !== 'wengcheng') continue;
        const quote = GAME.buildingInfo(c, id, full);
        if (quote.reason !== '' || quote.weeks && funded <= 0 || !canSpend(quote)) continue;
        if (id === 'arsenal' && quote.level <= arsenal || id === 'waterFort' && quote.level <= waterFort) continue;
        const score = assessBuilding(c, id, quote, y, needs);
        if (score > 0.15) orders.push({ c, id, score, quote, threat });
      }
    }
    const nationalFacility = new Set();
    for (const order of orders.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || b.score - a.score || a.c.id - b.c.id)) {
      const { c, id, quote, tier, threat, urgent } = order;
      if ((available <= 0 && !threat && !urgent) || (quote?.weeks && funded <= 0) || c.queue.length ||
          nationalFacility.has(id) || quote && !canSpend(quote)) continue;
      if (!(tier ? GAME.queueTier(c.id) : GAME.queueBuilding(c.id, id))) continue;
      available--;
      if (quote?.weeks) funded--;
      if (id === 'arsenal' || id === 'waterFort') nationalFacility.add(id);
      // 仓底留足，再决定是否值得让升城和紧急城防提早完工。
      if (!quote?.weeks && (tier || threat) && F.gold - GAME.hurryCost(c) >= cashReserve(F) && excessCash(F)) GAME.hurry(c.id);
    }
  }

  function openTradeRoutes(cities) {
    // 海贸不再依赖营造/征兵和换季正好落在同一周。
    for (const c of cities) {
      const slots = GAME.tradeSlots(c);
      for (const t of c.trade.length < slots ? GAME.routeTargets(c) : []) {
        if (c.trade.length >= slots || !GAME.openRoute(c.id, t.id).ok) break;
      }
    }
  }

  function economy(f, cities, enemies) {
    const F = GAME.fac(f), preserveGrain = !F.rebel && foodBudgetTight(F);
    const developed = f !== S().player && f !== 'liuqiu' && f !== 'rebel';
    if (developed && elapsedWeeks() % 4 === 0) openTradeRoutes(cities);
    if (preserveGrain) {
      prioritizeFood(F, cities);
      return false;
    }
    const invested = !developed && investCash(F, cities);
    const orders = GAME.seasonPulses(1);
    const advanced = f !== 'rebel' && S().turn % DATA.UNIT_STUDY.aiInterval[S().difficulty] === 0;
    if (advanced && !developed) {
      const level = S().difficulty;
      const priority = f === 'liuqiu' ? ['arsenal', 'granary', 'waterFort', 'shibosi', 'beacon', 'clinic', 'academy'] :
        ['stable', 'arsenal', 'granary', 'clinic', 'beacon', 'academy', 'waterFort', 'shibosi'];
      const candidates = cities.filter(c => !c.queue.length).sort((a, b) => Number(!!GAME.beaconThreat(b)) - Number(!!GAME.beaconThreat(a)) || b.pop - a.pop);
      let left = level === 3 && cities.length > 3 ? 2 : 1;
      for (const c of candidates) {
        if (!left || F.gold < 115 || F.food < 80) break;
        const building = priority.find(id => {
          if ((id === 'arsenal' || id === 'waterFort') && cities.some(other => other !== c &&
              ((other.buildings[id] || 0) >= (c.buildings[id] || 0) + 1 ||
              other.queue.some(q => q.kind === 'b' && q.id === id)))) return false;
          const info = GAME.buildingInfo(c, id);
          return info.reason === '' && F.gold - info.gold >= 55 && F.food - info.food >= 40;
        });
        if (building && GAME.queueBuilding(c.id, building)) left--;
      }
    }
    const training = !invested && trainUnitTypes(F, cities, enemies);
    const growthRoom = developed && F.food + Math.min(0, weeklyGrain(F)) * 16 >= 130 && excessCash(F);
    const wealthyRecruit = !invested && S().turn % 4 === 0 && (developed ? growthRoom : !training && excessCash(F));
    if (developed && (orders || elapsedWeeks() % [5, 4, 3, 2][S().difficulty] === 0)) developCities(F, cities, enemies);
    if (!orders && !S().newSeason && !wealthyRecruit) return;
    const rk = richness(F);
    const atWarNow = enemies.filter(e => e !== 'rebel').length > 0;
    const armies = S().armies.filter(a => a.f === f && a.frontier == null);
    // 残营按实兵计，尚未完成的征募则按满营预留钱粮与兵额。
    const campCount = troops => developed ? GAME.sumStr(troops) / 500 : troops.length;
    let units = armies.reduce((s, a) => s + campCount(a.units), 0) + cities.reduce((s, c) => s + campCount(c.garrison), 0);
    const expansionBudget = growthRoom && (atWarNow || F.regionalPlan?.target != null)
      ? Math.min(cities.length, Math.floor((F.gold - cashReserve(F) - 300) / 50)) : 0;
    const targetUnits = Math.round((cities.length * (atWarNow ? 3.2 : 2) + 2 + (GAME.mongolCampaign(f) ? 10 : 0)) * (1 + 0.5 * rk) + expansionBudget);
    const inc = F.income || {};
    // 量入为出：粮钱入不敷出时不再扩军
    const broke = (F.food < 150 && weeklyGrain(F) < 0) || (F.gold < 100 && (inc.gold || 0) + (inc.trib || 0) - (inc.upkeep || 0) < 0);
    if (S().newSeason && !broke && f !== 'rebel' && F.gold >= DATA.STATE_ECONOMY.projectReserve) {
      const reserve = Math.max(DATA.STATE_ECONOMY.projectReserve, (F.income.upkeep || 0) * 4);
      if (S().newYear && armies.some(a => a.morale < 85)) {
        const reward = GAME.hostReward(f);
        if (reward.ok && F.gold - reward.cost >= reserve) GAME.hostReward(f, true);
      }
      for (const c of cities) {
        if (F.gold <= reserve || c.queue.length || c.tier < 2 || GAME.enemyAdjacent(c.tile, f)) continue;
        const id = GAME.workOptions(c).find(id => F.gold - DATA.GREAT_WORKS[id].gold >= reserve);
        if (id) GAME.queueWork(c.id, id);
      }
    }
    if (!orders && !wealthyRecruit) return;
    const defending = shoreUpDefenses(f, cities) && atWarNow;
    const reserve = Math.max(500, (F.income.upkeep || 0) * 3);
    const canRush = c => F.gold - GAME.hurryCost(c) >= reserve;
    const smartRecruit = f !== S().player && !F.rebel;
    const recruitReserve = S().difficulty === 3 ? 35 : 55;
    // 将已经排队的营也计入粮耗，避免多个城分别通过同一份粮草预算。
    let committedGrain = 0;
    for (const c of cities) for (const q of c.queue) {
      if (q.kind === 'u' || q.kind === 'elite') {
        committedGrain += U[q.id].food;
        if (smartRecruit) units++;
      }
    }
    const canSustainRecruit = type => F.rebel || (!smartRecruit || F.gold - Math.ceil(U[type].gold) >= recruitReserve) &&
      F.food + 12 * Math.min(0, weeklyGrain(F) - (committedGrain + U[type].food) * 7 / 90) >= 40;
    let rushRecruits = wealthyRecruit && growthRoom ? Math.min(3, Math.ceil(cities.length / 6)) : 0;
    const recruit = (c, type) => {
      if (!canSustainRecruit(type) || !GAME.queueUnit(c.id, type)) return false;
      committedGrain += U[type].food;
      if (smartRecruit) units++;
      if (rushRecruits && c.queue[0].cost > GAME.cityYield(c).prod * GAME.E() * 3 &&
          F.gold - GAME.hurryCost(c) >= cashReserve(F) + 150 && GAME.hurry(c.id)) rushRecruits--;
      return true;
    };
    for (const c of cities) {
      if (c.tier > 0 && !c.role) GAME.setCityRole(c.id, preferredRole(c, isBorder(c, enemies)));
      const border = isBorder(c, enemies);
      const emergency = defending && (border || c.cap);
      if (c.queue.length) {
        const pending = c.queue[0];
        if (emergency && (pending.kind === 'u' || pending.kind === 'b' && pending.id === 'walls') && canRush(c)) GAME.hurry(c.id);
        continue;
      }
      if (emergency && c.garrison.length < GAME.garrisonCap(c)) {
        const unit = GAME.unitOptions(c).filter(type => !['navy', 'siege'].includes(DATA.unitBase(type)) && GAME.canAffordUnit(c, type) && canSustainRecruit(type))
          .sort((a, b) => U[b].def - U[a].def || U[b].atk - U[a].atk)[0];
        if (unit && recruit(c, unit)) {
          if (canRush(c)) GAME.hurry(c.id);
          continue;
        }
      }
      const ready = !developed && GAME.canUpgradeCity(c);
      if (ready && c.pop >= GAME.cityTier(c).pop - 2 && GAME.queueTier(c.id)) continue;
      const full = c.garrison.length >= GAME.garrisonCap(c);
      const wantG = 1 + (border ? 2 : 0) + (c.cap ? 1 : 0);
      let did = false;
      if (!full && (c.garrison.length < wantG || (!broke && units < targetUnits && (wealthyRecruit || rand() < 0.6))) && F.gold > 40) {
        const u = chooseUnit(c, atWarNow, canSustainRecruit);
        if (u && recruit(c, u)) did = true;
      }
      if (!did && !broke && F.gold > (smartRecruit ? 180 : 250) && c.buildings.barracks) {
        did = improveEquipment(c, F, smartRecruit, atWarNow && border);
      }
      // 富余而守军已满：淘汰残兵与步卒，换练精兵
      if (!did && full && rk > 0.2 && !broke && rand() < 0.5 * rk) {
        const better = chooseUnit(c, atWarNow, canSustainRecruit);
        if (better && better !== 'inf' && better !== 'siege' && better !== 'navy') {
          let wi = -1, ws = 1e9;
          for (let i = 0; i < c.garrison.length; i++) { const u = c.garrison[i]; const sc = U[u.t].atk + U[u.t].def + u.s / 20; if ((u.t === 'inf' || u.s < 60) && sc < ws) { ws = sc; wi = i; } }
          if (wi >= 0 && U[better].atk + U[better].def > U[c.garrison[wi].t].atk + U[c.garrison[wi].t].def &&
              recruit(c, better)) {
            const removed = c.garrison.splice(wi, 1);
            if (smartRecruit) units -= campCount(removed);
            did = true;
          }
        }
      }
      if (!did && ready) did = GAME.queueTier(c.id);
      if (!did && !developed) {
        const opts = GAME.buildOptions(c);
        const needWalls = c.tier === 1 && GAME.buildingCount(c) >= GAME.cityTier(c).buildings - 2;
        const pri = [(border || needWalls) && 'walls', 'farm', 'quechang', 'market', 'temple', 'granary', 'academy', 'barracks', 'smithy', 'shibosi', DATA.NOMAD[F.culture] && 'stable', 'walls', 'workshop', c.port && rand() < 0.3 && 'dock'].filter(Boolean);
        let b = pri.find(p => opts.includes(p));
        // 清单以外的新建筑：按效果粗估价值，择优而建
        if (!b && opts.length) {
          const LEG = ['walls', 'farm', 'market', 'temple', 'granary', 'academy', 'barracks', 'smithy', 'shibosi', 'stable', 'workshop', 'dock'];
          b = bestBuilding(opts.filter(id => !LEG.includes(id)), border);
        }
        if (b) GAME.queueBuilding(c.id, b);
        else if (F.gold > 60 && !full && !broke) {
          const u = chooseUnit(c, atWarNow, canSustainRecruit);
          if (u) recruit(c, u);
        }
      }
    }
    // 每季拨一次加急工费；周制不能在同一季反复支用整季额度。
    if (F.gold > 350 && (S().turn === 0 || S().newSeason)) {
      const cs = cities.filter(c => c.queue.length && c.queue[0].kind !== 'work').sort((a, b) => (isBorder(b, enemies) ? 1 : 0) - (isBorder(a, enemies) ? 1 : 0));
      for (const c of cs.slice(0, 2 + Math.round(6 * rk))) if (F.gold - GAME.hurryCost(c) > 200) GAME.hurry(c.id);
    }
    // 海贸
    if (!developed && S().newSeason) for (const c of cities) {
      while (c.trade.length < GAME.tradeSlots(c)) {
        const t = GAME.routeTargets(c)[0];
        if (!t || !GAME.openRoute(c.id, t.id).ok) break;
      }
    }
  }
  function improveEquipment(c, F, smart, front) {
    const stationed = GAME.armyAt(c.tile);
    const canSpareArmy = stationed?.f === c.f && !stationed.path?.length && (!smart || !front);
    const owners = canSpareArmy ? [c, stationed] : [c];
    const rate = smart ? GAME.cityYield(c).prod * GAME.E() : 1;
    const reserve = smart ? Math.max(135, 12 * (F.income.upkeep || 0) * 7 / 90) : 200;
    let best = null;
    for (const owner of owners) {
      const orders = new Map();
      (owner.units || owner.garrison).forEach((u, index) => {
        if (u.training != null) return;
        if (!orders.has(u.t)) orders.set(u.t, GAME.upgradeInfo(owner, index, true));
        const order = orders.get(u.t);
        if (!order.ok || F.gold - order.cost.gold < reserve) return;
        const weeks = Math.ceil(order.work / rate);
        if (smart && (u.s < 60 || weeks > (front ? 8 : 12))) return;
        const next = U[order.id], prev = U[u.t];
        const gain = (next.atk + next.def - prev.atk - prev.def) + (next.sea || 0) - (prev.sea || 0);
        const cost = smart ? order.cost.gold + order.cost.horse * 4 + order.cost.iron * 6 + weeks * 2 : order.cost.gold + order.work * 2;
        const score = gain * (u.s / 100) * (1 + 0.1 * GAME.unitRank(u)) / (1 + cost);
        if (!best || score > best.score) best = { owner, index, score };
      });
    }
    return !!best && GAME.queueUpgrade(best.owner, best.index, true).ok;
  }

  // ---------- 外交 ----------
  function neighbors(f) {
    const S0 = S();
    S0._nb = S0._nb || {};
    const cache = S0._nb[f];
    if (cache && S0.T - cache.t < 8) return cache.list;
    const mine = GAME.citiesOf(f);
    const set = new Set();
    for (const o of S0.cities) {
      if (o.f === f || o.f === 'rebel' || GAME.steppeProtected(o)) continue;
      for (const m of mine) if (GEO.dist(o.tile, m.tile) <= 10) { set.add(o.f); break; }
    }
    const list = [...set];
    S0._nb[f] = { t: S0.T, list };
    return list;
  }

  function protectedTown(c, f) {
    return GAME.steppeProtected(c) || c?.name === '兴庆' && c.f === 'xia' && f !== 'mongol' &&
      GAME.mongolCampaign('mongol') && S().year < DATA.MONGOL_RISE.songWarYear;
  }

  function focusesOnSong(f) {
    const { player, difficulty } = S();
    return f !== player && f !== 'rebel' && GAME.atWar(f, player) &&
      ((GAME.difficultyRules().command.focusSong ?? difficulty >= 2) || GAME.leagueMember(f));
  }
  function islandRaidPort(c, home) {
    return c.port && DATA.LIUQIU.raidPorts.includes(c.name) &&
      home.some(h => h.origF === 'liuqiu' && GEO.dist(h.tile, c.tile) <= 9 && h.seas.some(sea => c.seas.includes(sea)));
  }
  function fleetStrength(units) {
    return GAME.sumStr(units.filter(u => DATA.unitBase(u.t) === 'navy'));
  }
  function tryIslandRaid(F, realWars) {
    const { difficulty, turn, player, armies, cities } = S();
    if (!difficulty || realWars || F.id === player || F.food < 25 ||
        turn - (F.lastIslandRaid ?? -13) < 13) return false;
    const home = GAME.citiesOf(F.id);
    const fleet = armies.filter(a => a.f === F.id && a.frontier == null && GAME.canSail(a) && a.morale >= 63)
      .sort((a, b) => fleetStrength(b.units) - fleetStrength(a.units))[0];
    if (!fleet || fleetStrength(fleet.units) < 750) return false;
    const limits = [null, { defense: .48, opinion: 7, chance: .05 },
      { defense: .55, opinion: 9, chance: .10 }, { defense: .66, opinion: 10, chance: .11 }][difficulty];
    const options = [];
    for (const c of cities) {
      if (c.f === F.id || c.f === 'rebel' || !islandRaidPort(c, home) || !GAME.fac(c.f)?.alive) continue;
      const relation = GAME.getRel(F.id, c.f);
      if (relation.op > limits.opinion || relation.truce > 0 || GAME.allied(F.id, c.f) ||
          GAME.pact(F.id, c.f, 'truce') || c.f === player && GAME.marriageProtects(F.id)) continue;
      const defenders = GAME.armyAt(c.tile)?.units || [];
      if (GAME.sumStr(c.garrison) + GAME.sumStr(defenders) > GAME.garrisonCap(c) * 500 * limits.defense ||
          fleetStrength(fleet.units) <= 1.25 * (fleetStrength(c.garrison) + fleetStrength(defenders))) continue;
      const ratio = opposition(fleet, c.tile);
      if (ratio <= (difficulty === 3 ? 1.21 : 1)) options.push({ c, ratio, score: ratio + GAME.sumStr(c.garrison) / 1800 });
    }
    const target = options.sort((a, b) => a.score - b.score || a.c.id - b.c.id)[0]?.c;
    if (!target || rand() >= limits.chance) return false;
    GAME.declareWar(F.id, target.f);
    if (!GAME.atWar(F.id, target.f)) return false;
    F.lastIslandRaid = turn;
    F.islandRaid = { city: target.id, army: fleet.id, until: turn + 16 };
    return true;
  }
  function breachLog(f, target, message, town) {
    const p = S().player, met = GAME.fac(p).met;
    if (target === p || met[f] && met[target]) GAME.log(message, 'dip', town?.tile, target === p);
  }
  function breachTarget(F, target, power) {
    const f = F.id, p = S().player, country = GAME.fac(target);
    if (!country?.alive || target === 'liuqiu' || focusesOnSong(target) || GAME.mongolCampaign(target) ||
        GAME.vassalLord(target) || (target === p && (GAME.marriageProtects(f) ||
        !GAME.coalitionDue(GAME.difficultyRules().coalition.warDelay)))) return false;
    const r = GAME.getRel(f, target);
    if (r.war || r.vassal || r.marriage || r.league || r.coalitionAlly || r.op > 40 || GAME.pact(f, target, 'iron')) return false;
    const pact = GAME.pact(f, target, 'truce'), defense = GAME.pact(f, target, 'defense');
    if (!(r.ally || GAME.weeks(r.truce) > 8 || pact && GAME.pactWeeks(pact) > 8 || defense && GAME.pactWeeks(defense) > 8)) return false;
    // 即将到期的停战等自然结束。另有战事转移对方兵力时，才考虑承担违约代价。
    return enemiesOf(target).some(e => e !== f && e !== 'rebel') &&
      power >= (GAME.totalPower(target) + 1) * 1.45;
  }
  function breachApproach(a, c, supplied) {
    if (GEO.dist(a.tile, c.tile) > 9 || !supplied(a.tile, a) || !supplied(c.tile, a)) return false;
    const { Pa, Pd } = GAME.previewBattle(a, c.tile, undefined, c.tile, true);
    if (Pa < 1.35 * Pd || !Pa) return false;
    // 从目标向外找连续的陆路，直到本国控制的前线。守约期间军队仍不能借道闯入。
    const seen = new Set([c.tile]);
    let band = [c.tile];
    for (let distance = 1; distance <= 4 && band.length; distance++) {
      const next = [];
      for (const tile of band) for (const step of GEO.NBR[tile]) {
        if (seen.has(step) || GEO.isWater(step) || !supplied(step, a)) continue;
        seen.add(step);
        const owner = GAME.tileOwner(step), blocker = GAME.armyAt(step);
        if (owner === a.f && (!blocker || blocker === a) && GAME.findPath(a, step, 350, supplied)) return true;
        if (owner === c.f && (!blocker || blocker.f === c.f)) next.push(step);
      }
      band = next;
    }
    return false;
  }
  function opportunisticBreach(F, cities, enemies) {
    const week = elapsedWeeks(), f = F.id;
    if (week <= 50) return false;
    const canBetray = S().difficulty > 0 && f !== S().player && f !== 'liuqiu' && F.aggr >= 0.65 &&
      !GAME.mongolCampaign(f) && !GAME.greatPowerFront(f) && !GAME.vassalLord(f);
    if (!canBetray && !F.breachIntent) return false;
    const ready = () => canBetray && cities.length >= 3 && F.food >= 80 && F.food + Math.min(0, weeklyGrain(F)) * 12 >= 60 &&
      !foodBudgetTight(F) && !enemies.some(e => e !== 'rebel') && S().T - F.lastWar >= AI_WAR_COOLDOWN;
    const isPossible = c => c && !protectedTown(c, f) && !GAME.greatPowerBlocks(c, f, 'diplomacy') &&
      GAME.sumStr(c.garrison) <= GAME.garrisonCap(c) * 500 * 0.65;
    if (F.breachIntent) {
      const { city, army, target, week: start } = F.breachIntent;
      if (week < start + 4) return false;
      F.breachIntent = null;
      const c = GAME.city(city), a = GAME.army(army);
      if (!ready() || !isPossible(c) || c.f !== target || !a || a.f !== f || a.morale < 60 ||
          !breachTarget(F, target, GAME.totalPower(f)) || !breachApproach(a, c, GAME.supplyForMarch(f))) {
        if (GAME.fac(target)?.alive && !GAME.atWar(f, target)) {
          const accord = GAME.warBreach(f, target).penalty ? '，先前的条约继续有效。' : '。';
          breachLog(f, target, `${F.name}放弃了进攻${GAME.fac(target).name}的计划${accord}`, c);
        }
        return false;
      }
      breachLog(f, target, `${F.name}见${GAME.fac(target).name}正与别国交战、${c.name}防守薄弱，决定违约开战。`, c);
      GAME.declareWar(f, target);
      return GAME.atWar(f, target);
    }
    if (week < (F.lastBreachReview ?? 0) + 26 || !ready()) return false;
    F.lastBreachReview = week;
    const power = GAME.totalPower(f);
    for (const target of neighbors(f)) {
      if (!breachTarget(F, target, power)) continue;
      const towns = GAME.citiesOf(target).filter(c => isPossible(c) && cities.some(h => GEO.dist(h.tile, c.tile) <= 6))
        .sort((a, b) => GAME.sumStr(a.garrison) - GAME.sumStr(b.garrison) || a.id - b.id);
      if (!towns.length) continue;
      const armies = S().armies.filter(a => a.f === f && a.frontier == null && a.morale >= 60 &&
        GAME.sumStr(a.units) >= 1500 && !GAME.trainingArmy(a));
      const supplied = GAME.supplyForMarch(f);
      for (const c of towns) for (const a of armies) {
        if (!breachApproach(a, c, supplied)) continue;
        F.breachIntent = { target, city: c.id, army: a.id, week };
        breachLog(f, target, `${F.name}见${GAME.fac(target).name}陷入战事，正在评估攻打${c.name}。现有条约仍然有效。`, c);
        return false;
      }
    }
    return false;
  }
  function diplomacy(f, enemies) {
    const F = GAME.fac(f), P = S().player;
    const rules = GAME.difficultyRules().coalition;
    let changed = false;
    const focusSong = focusesOnSong(f);
    // 与电脑议和
    for (const e of enemies) {
      if (e === P || e === 'rebel') continue;
      if (GAME.greatPowerFront(f) === e || GAME.greatPowerFront(e) === f) continue;
      if (S().year < DATA.MONGOL_RISE.musterEnd && GAME.fac('jin').alive &&
          (GAME.mongolCampaign(f) && DATA.MONGOL_RISE.opponents.includes(e) ||
           GAME.mongolCampaign(e) && DATA.MONGOL_RISE.opponents.includes(f))) continue;
      if ((GAME.mongolCampaign(f) || GAME.mongolCampaign(e)) && S().T - (GAME.getRel(f, e).since ?? 0) < 20) continue;
      const commonFoe = f !== P && enemies.includes(P) && GAME.atWar(e, P);
      // 电脑之间开战未满一年不议和（同仇抗宋者除外），免得刚交兵就罢手
      // 开局即有的战事没有 since，按开局（T=0）计
      const since = GAME.getRel(f, e).since ?? 0;
      if (f !== P && !focusSong && !commonFoe && S().T + 1e-9 < since + AI_WAR_MIN) continue;
      if (rand() < (commonFoe ? rules.peaceRate : 0.2) * GAME.E() &&
          GAME.aiWantsPeace(f, e) > (commonFoe ? -5 : 15) && GAME.aiWantsPeace(e, f) > (commonFoe ? -20 : -5)) {
        GAME.makePeace(f, e);
        changed = true;
      }
    }
    const realWars = enemies.filter(e => e !== 'rebel' && GAME.atWar(f, e)).length;
    const threat = f !== P ? GAME.playerThreat() : null;
    // 常规拓边。对我朝的宣战沿用原先的频率与门槛（难度已按此标定）；
    // 电脑之间更常兴兵，也敢打势均力敌或腹背受敌的邻国。玩家势力（含托管）一律沿用原规则。
    if (f === 'liuqiu') return tryIslandRaid(F, realWars) || changed;
    if (realWars >= 2 || focusSong || GAME.mongolCampaign(f) &&
        enemies.some(e => DATA.MONGOL_RISE.opponents.includes(e)) && GAME.citiesOf(f).length < DATA.MONGOL_RISE.westCities) return changed;
    const lively = f !== P;
    const expansionReady = S().T - F.lastWar >= (lively ? AI_WAR_COOLDOWN : 10);
    const songReady = lively && S().T - (F.lastMainWar ?? -99) >= 10;
    if (!expansionReady && !songReady) return changed;
    const roll = rand();
    // 对我朝：仍是原先的概率与十季冷却，但冷却只看涉及我朝的宣战
    const songOk = songReady && roll <= F.aggr * 0.06 * GAME.E();
    const expansionOk = expansionReady && roll <= F.aggr * (lively ? AI_WAR_RATE : 0.06) * GAME.E();
    if (!songOk && !expansionOk) return changed;
    const myP = GAME.totalPower(f);
    const cands = neighbors(f).filter(o => {
      if (o === P ? !songOk : !expansionOk) return false;
      if (f === P && GAME.mongolCampaign(o) && S().year < DATA.MONGOL_RISE.songWarYear) return false;
      const OF = GAME.fac(o);
      if (!OF.alive) return false;
      const r = GAME.getRel(f, o);
      if (r.war || GAME.allied(f, o) || r.truce > 0 || GAME.pact(f, o, 'truce') ||
          elapsedWeeks() > 50 && GAME.pact(f, o, 'defense') || r.op > 25) return false;
      const ratio = myP / (GAME.totalPower(o) + 1);
      if (o === P) {
        if (GAME.mongolCampaign(f) && S().year < DATA.MONGOL_RISE.songWarYear) return false;
        if (GAME.marriageProtects(f) || S().T < rules.warDelay || (threat?.active && threat.border.has(f))) return false;
        return ratio > (F.aggr > 0.7 ? 1.0 : 1.35);
      }
      if (!lively) return ratio > (F.aggr > 0.7 ? 1.0 : 1.35);
      if (focusesOnSong(o)) return false;
      const busy = enemiesOf(o).some(x => x !== f && x !== P && x !== 'rebel');
      return ratio > (F.aggr > 0.7 ? 0.9 : 1.15) * (busy ? 0.8 : 1);
    });
    if (!cands.length) return changed;
    cands.sort((a, b) => GAME.totalPower(a) - GAME.totalPower(b));
    GAME.declareWar(f, cands[0]);
    return true;
  }
  function pactsTurn() {
    const signed = new Set();
    for (const F of Object.values(S().factions)) {
      const f = F.id;
      if (!F.alive || F.rebel || f === S().player || signed.has(f)) continue;
      for (const other of neighbors(f)) {
        if (!GAME.fac(other)?.alive || other === S().player || signed.has(other)) continue;
        const r = GAME.getRel(f, other);
        if (r.war || r.op < 10) continue;
        const foe = r.op >= 25 && !GAME.allied(f, other) && GAME.commonRivals(f, other)[0];
        const offers = [...(r.op >= 70 ? [['iron']] : []), ...(foe ? [['defense', foe]] : []), ['market'], ['truce']];
        if (!offers.some(([kind, target]) => GAME.signPact(f, other, kind, target).ok)) continue;
        signed.add(f);
        signed.add(other);
        break;
      }
    }
  }

  // ---------- 军事 ----------
  function unitPower(u, f) { return GAME.unitPower(u, f) / 2 * (1 + 0.1 * GAME.unitRank(u)); }
  function armyPower(a) { return a.units.reduce((s, u) => s + unitPower(u, a.f), 0) * (a.gen != null ? 1.1 : 0.9); }
  function cityDefense(c) {
    let p = c.garrison.reduce((s, u) => s + U[u.t].def * u.s * (1 + GAME.unitTier(c.f, u.t).def) / 100, 0) * 1.2 + c.wall * 0.6 + 4;
    const a = GAME.armyAt(c.tile); if (a && a.f === c.f) p += armyPower(a) * 1.2;
    return p;
  }

  // 远处且尚无路线时仅计目标地势；行至阵前，再以真正接敌的一格复核渡河、登岸与高差。
  function opposition(a, tile) {
    const path = a.path;
    const origin = GEO.dist(a.tile, tile) === 1 ? a.tile :
      path?.length > 1 && path[path.length - 1] === tile ? path[path.length - 2] : tile;
    const { Pa, Pd } = GAME.previewBattle(a, tile, undefined, origin, true);
    return Pd / Math.max(Pa, 0.001);
  }

  function commandValue(g, naval) {
    if (!g) return 0;
    const skill = name => GAME.hasSkill(g, name);
    return g.tong * .55 + g.wu * .3 + g.zhi * .15 + GAME.rankBonus(g).command * 90 +
      (skill('撼山') || skill('大汗') ? 16 : 0) + (skill('攻城') ? 7 : 0) + (skill('疾行') ? 5 : 0) +
      (skill('运筹') ? 7 : 0) + (naval && skill('水战') ? 16 : 0);
  }

  function fillDeputies(f, armies, roster) {
    const vacancies = armies.filter(a => a.f === f && a.frontier == null && a.gen != null && a.deputy == null);
    if (!vacancies.length) return;
    const idle = roster().filter(g => GAME.availableIdle(g) && !(g.wound > 0));
    const priority = vacancies.map(a => ({ a, troops: GAME.sumStr(a.units) }))
      .sort((a, b) => b.troops - a.troops || a.a.id - b.a.id);
    for (const { a } of priority) {
      if (!idle.length) break;
      const chief = GAME.gen(a.gen);
      const supplement = g => Math.max(0, g.tong - chief.tong) * .8 + Math.max(0, g.wu - chief.wu) * .6 +
        Math.max(0, g.zhi - chief.zhi) + (GAME.civil(g) ? Math.max(0, g.zhi - 50) * .3 : 0) +
        (GAME.hasSkill(g, '运筹') && !GAME.hasSkill(chief, '运筹') ? 8 : 0);
      let best = -1, value = 0;
      for (let i = 0; i < idle.length; i++) {
        const score = supplement(idle[i]);
        if (score > value) { best = i; value = score; }
      }
      if (best >= 0) GAME.setDeputy(a.id, idle.splice(best, 1)[0].id);
    }
  }

  function military(f, cities, enemies, roster, marches, plan) {
    const F = GAME.fac(f);
    const atWarNow = enemies.length > 0;
    const fightSong = f !== S().player && f !== 'rebel' && enemies.includes(S().player);
    const rules = f !== S().player && f !== 'rebel' ? GAME.difficultyRules().command : null;
    const horde = GAME.mongolCampaign(f) && f !== S().player;
    const raid = F.islandRaid;
    const raiding = raid && raid.until >= S().turn && enemies.includes(GAME.city(raid.city)?.f);
    const regionalWar = !fightSong && plan?.target != null && enemies.includes(plan.enemy);
    const rate = Math.max(f === 'liuqiu' ? (raiding ? 13 : S().difficulty === 3 ? 7 : 5) : 0, horde ? DATA.MONGOL_RISE.sorties : MARCHES_PER_SEASON,
      Math.floor(GAME.greatPowerBonus(f, 'sorties')), fightSong ? rules.sorties ?? 0 : 0,
      regionalWar ? [4, 6, 7, 8][S().difficulty] : 0);
    const sorties = GAME.seasonPulses(rate);
    const acted = S()._militaryTurn ||= {};
    if (!sorties || acted[f] === S().turn) return;
    acted[f] = S().turn;
    const armies = S().armies.filter(a => a.f === f && a.frontier == null);
    const aiWar = f !== S().player && !fightSong && enemies.some(e => e !== 'rebel');
    const maxArmies = Math.max(1, Math.round(cities.length / 3) + (atWarNow ? 1 : 0) + (aiWar ? 1 : 0) + (GAME.mongolCampaign(f) ? 3 : 0) +
      Math.round(2 * richness(F)) + (fightSong ? rules.armies : 0) + Math.floor(GAME.greatPowerBonus(f, 'armies')));
    const defending = atWarNow && shoreUpDefenses(f, cities);
    const lead = (units, minCamps = 0) => {
      const naval = units.some(u => DATA.unitBase(u.t) === 'navy');
      let best, value = 0;
      for (const g of roster()) {
        if (!GAME.availableIdle(g) || g.wound > 0 || (GAME.civil(g) && g.tong < 65) || GAME.capFor(g.id) < minCamps) continue;
        const score = commandValue(g, naval);
        if (score > value) { best = g; value = score; }
      }
      return best;
    };
    // 组建
    if (armies.length < maxArmies && (F.rebel || !foodBudgetTight(F))) {
      const target = regionalWar ? GAME.city(plan.target) : null;
      const score = c => c.garrison.length * 3 - (target ? GEO.dist(c.tile, target.tile) : 0);
      const cs = cities.slice().sort((a, b) => score(b) - score(a) || a.id - b.id);
      for (const c of cs) {
        if (armies.length >= maxArmies) break;
        const keep = isBorder(c, enemies) ? (defending ? 4 : 2) : 1;
        if (c.garrison.length < keep + 3 || GAME.armyAt(c.tile)) continue;
        if (!atWarNow && rand() > 0.15) continue;
        const g = lead(c.garrison)?.id ?? null;
        const cap = GAME.capFor(g);
        const take = Math.min(cap, c.garrison.length - keep);
        const idx = c.garrison.map((u, i) => i).sort((i, j) => (U[c.garrison[j].t].atk) - (U[c.garrison[i].t].atk)).slice(0, take);
        const a = GAME.formArmy(c.id, g, idx);
        if (a) armies.push(a);
      }
    }
    // 补将
    for (const a of armies) {
      const old = GAME.gen(a.gen);
      if (old && (GAME.cityAt(a.tile)?.f !== f || a.path?.length || GAME.enemyAdjacent(a.tile, f))) continue;
      const g = lead(a.units, a.units.length - Math.floor(GAME.greatPowerBonus(f, 'camps')));
      const naval = a.units.some(u => DATA.unitBase(u.t) === 'navy');
      if (g && (!old || commandValue(g, naval) >= commandValue(old, naval) + 12)) GAME.setArmyGeneral(a.id, g.id);
    }
    fillDeputies(f, armies, roster);
    for (let round = 0; round < sorties; round++) {
      const time = GAME.seasonPulseTime(rate, round);
      const march = () => {
        if (!GAME.fac(f).alive) return;
        // 别国可能刚打下一城，续发的军令须重查城主和前线所在。
        const home = marches ? GAME.citiesOf(f) : cities;
        const foes = marches ? enemiesOf(f) : enemies;
        const es = new Set(foes);
        const threatensSong = f !== S().player && f !== 'rebel' && es.has(S().player);
        const finalSiege = threatensSong && rules.finalSiegeInterval && GAME.citiesOf(S().player).length <= rules.finalSiegeCities;
        const ctx = { f, time, es, finalSiege, defending, rules, fightSong: threatensSong,
          eCities: S().cities.filter(c => es.has(c.f) && !protectedTown(c, f) && !GAME.greatPowerBlocks(c, f, 'battle')),
          eArmies: S().armies.filter(o => es.has(o.f) && o.frontier == null && !protectedTown(GAME.cityAt(o.tile), f)),
          focusSong: focusesOnSong(f), supplied: GAME.supplyForMarch(f) };
        const target = regionalWar && !threatensSong ? GAME.city(plan.target) : null;
        if (target && target.f === plan.enemy && es.has(target.f)) {
          ctx.regionFront = target.f;
          ctx.regionTarget = target;
          ctx.regionArmy = armies.filter(a => S().armies.includes(a) && a.morale >= 45)
            .map(a => ({ id: a.id, score: armyPower(a) - GEO.dist(a.tile, target.tile) * 20 }))
            .sort((a, b) => b.score - a.score || a.id - b.id)[0]?.id;
        }
        for (const a of armies) {
          if (!S().armies.includes(a) || S()._defQ?.some(item => item.aid === a.id)) continue;
          if (round && a.mp > 0 && a.aiGoal == null) continue;
          a.mp = GAME.armyMP(a) / GAME.mpFactor();
          try { armyAct(a, home, foes, ctx); } catch (e) { console.error('AI army', e); }
        }
      };
      if (marches) marches.push({ time, march });
      else march();
    }
  }

  function nearestOwnCity(a, cities, free = false) {
    let best = null, bd = 1e9;
    for (const c of cities) {
      if (c.f !== a.f || (free && c.tile !== a.tile && GAME.armyAt(c.tile))) continue;
      const d = GEO.dist(c.tile, a.tile);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  function siegeReady(c, ctx) {
    if (!c) return true;
    const state = S(), f = ctx.f;
    if (c.f !== f && GAME.mongolCampaign(f) && f !== state.player &&
        state.T + 1e-9 < (GAME.fac(f).mongolCaptureT ?? -Infinity) + DATA.MONGOL_RISE.captureInterval) return false;
    if (c.f !== state.player) return true;
    if (state._defQ?.some(item => item.tile === c.tile)) return false;
    const { siegeInterval, lateSiegeInterval } = ctx.rules;
    const raid = f === 'liuqiu' ? GAME.fac(f).islandRaid : null;
    const interval = raid?.city === c.id && raid.until >= state.turn ? 7 / 90 : ctx.finalSiege ? ctx.rules.finalSiegeInterval : state.T >= 4 ? lateSiegeInterval ?? siegeInterval : siegeInterval;
    return ctx.time + 1e-9 >= (c.lastSiege ?? -Infinity) + interval;
  }

  function foundationTarget(a, ctx, supplied, oddsAgainst) {
    if (!ctx.es.has(S().player) || !supplied(a.tile)) return null;
    const points = ctx.foundations ??= GAME.contestedFoundations(a);
    let best = null, length = 7;
    for (const p of points) {
      const distance = GEO.dist(p.tile, a.tile);
      if (distance > 4 || distance >= length || !GAME.supplyForFoundation(a, p, supplied)) continue;
      const guard = GAME.armyAt(p.tile);
      if (guard && guard !== a && (!ctx.es.has(guard.f) || oddsAgainst(p.tile) > 1.05)) continue;
      if (S().armies.some(o => o !== a && o.f === a.f && o._foundationGoal === p.tile && o.path?.length)) continue;
      const route = GAME.findPath(a, p.tile, 350, supplied);
      if (!route || route.length >= length || route.some(tile => tile !== p.tile && !supplied(tile))) continue;
      best = { tile: p.tile, route };
      length = route.length;
    }
    return best;
  }

  function isolatedCity(c, ctx) {
    const enclaves = ctx.enclaves ??= new Map();
    if (!enclaves.has(c.id)) enclaves.set(c.id, GAME.cityIsEnclave(c));
    return enclaves.get(c.id);
  }

  function armyAct(a, cities, enemies, ctx) {
    if (GAME.trainingArmy(a)) return;
    const f = a.f;
    const supplied = tile => ctx.supplied(tile, a);
    const here = GAME.cityAt(a.tile);
    // 城中补员
    if (here && here.f === f) {
      const keep = isBorder(here, enemies) ? (ctx.defending ? 4 : 2) : 1;
      while (a.units.length < GAME.armyCap(a) && here.garrison.length > keep) {
        let bi = -1;
        for (let i = 0; i < here.garrison.length; i++) {
          const u = here.garrison[i];
          if (u.training == null && (bi < 0 || U[u.t].atk > U[here.garrison[bi].t].atk)) bi = i;
        }
        if (bi < 0 || !GAME.transferToArmy(a.id, bi)) break;
      }
    }
    const avg = a.units.reduce((s, u) => s + u.s, 0) / Math.max(1, a.units.length);
    const myP = armyPower(a);
    const rules = ctx.rules;
    const estimates = new Map();
    const oddsAgainst = tile => {
      if (!estimates.has(tile)) estimates.set(tile, opposition(a, tile));
      return estimates.get(tile);
    };
    const horde = GAME.mongolCampaign(f) && f !== S().player;
    const rise = GAME.greatPowerPhase(f) === 'peak';
    const assault = c => f === 'liuqiu' ? (S().difficulty === 3 ? .81 : 1.05) : ctx.fightSong && c.f === S().player ? (ctx.finalSiege ? rules.finalAssault : rules.assault) :
      f === S().player ? 0.9 : horde ? DATA.MONGOL_RISE.assault : rise ? DATA.GREAT_POWERS[f].bonuses.assault :
        ctx.regionFront === c.f ? [0.79, 0.77, 0.75, 0.72][S().difficulty] : AI_ASSAULT;
    const front = horde ? facCampaignFront(f, ctx.es) : ctx.focusSong ? S().player : GAME.greatPowerFront(f) || ctx.regionFront;
    const otherFront = owner => front && owner !== front ? (horde ? 15 : 8) : 0;
    let goal = null;
    let groundwork = null, intercept = null;
    const raid = f === 'liuqiu' ? GAME.fac(f).islandRaid : null;
    const raidCity = raid?.army === a.id && raid.until >= S().turn ? GAME.city(raid.city) : null;
    const raidTarget = raidCity && ctx.es.has(raidCity.f) && islandRaidPort(raidCity, cities) && GAME.canSail(a);
    const shortOfFood = a.supplySince != null && !supplied(a.tile);
    const heldSite = f !== S().player && a.sentry && !ctx.es.has(S().player) && GAME.frontierAt(a.tile);
    const withdrawFromSite = heldSite?.kind === 'foundation' && (heldSite.claimed || heldSite.days != null);
    const worn = avg < (horde || rise ? 32 : rules?.retreat ?? 45) || a.morale < (horde || rise ? 20 : rules?.morale ?? 30) ||
      shortOfFood && (avg < 75 || a.morale < 55);
    const undermanned = rules && a.units.length <= 2 && a.units.length < GAME.armyCap(a) / 2;
    if (worn || undermanned || withdrawFromSite) {
      // 围城不退：兵员和士气尚能一战，且紧邻的电脑城池守备已弱，方可续攻。
      const pressOn = !withdrawFromSite && !undermanned && !shortOfFood && f !== S().player && avg >= 30 && a.morale >= 15 &&
        ctx.eCities.find(c => ctx.es.has(c.f) && c.f !== S().player && c.f !== 'rebel' &&
          GEO.dist(c.tile, a.tile) === 1 && !(a.badTargets?.[c.id] > S().T) && oddsAgainst(c.tile) * AI_ASSAULT <= 1);
      const c = pressOn || nearestOwnCity(a, cities, shortOfFood || !!rules);
      if (c && c.tile !== a.tile) goal = c.tile;
      else return;
    } else if (raidTarget && siegeReady(raidCity, ctx)) {
      goal = raidCity.tile;
    } else if (enemies.length) {
      // 威胁：敌军靠近我方城市
      let threat = null, td = 1e9;
      for (const o of ctx.eArmies) {
        const d = GEO.dist(o.tile, a.tile);
        if (d > 9 || !S().armies.includes(o)) continue;
        if (ctx.fightSong && !siegeReady(GAME.cityAt(o.tile), ctx)) continue;
        if (d > 4 && !cities.some(c => GEO.dist(c.tile, o.tile) <= 3)) continue;
        const risk = oddsAgainst(o.tile);
        const score = d + risk + otherFront(o.f) + (supplied(o.tile) ? 0 : 2);
        if (risk < 1.15 && score < td) { td = score; threat = o; }
      }
      // 进攻目标城市
      let tgt = null, best = 1e9;
      for (const c of ctx.eCities) {
        if (!ctx.es.has(c.f)) continue;
        if (f === 'liuqiu' && c.origF !== f && (!S().difficulty || !islandRaidPort(c, cities) || !GAME.canSail(a))) continue;
        if (ctx.defending && c.origF !== f && !cities.some(own => GEO.dist(own.tile, c.tile) <= 4)) continue;
        const d = GEO.dist(c.tile, a.tile);
        if (d > 22) continue;
        if (a.badTargets && a.badTargets[c.id] > S().T) continue;
        const againstSong = ctx.fightSong && c.f === S().player;
        if (againstSong && !siegeReady(c, ctx)) continue;
        const risk = oddsAgainst(c.tile), def = myP * risk;
        const reconquest = rules && c.recentCapture?.from === f && S().T - c.recentCapture.t < rules.reconquest;
        if (risk * assault(c) > 1) continue;
        const border = againstSong && cities.some(home => GEO.dist(home.tile, c.tile) <= 7);
        const north = f === 'jin' && border && S().T < 20 ? rules.northPush : 0;
        const weakness = border && c.recentCapture && S().T - c.recentCapture.t < rules.reconquest ? (100 - c.loyalty) * rules.unrestWeight : 0;
        const enclave = f !== S().player && f !== 'liuqiu' && d <= 5 && risk <= 0.9 && supplied(a.tile) &&
          (supplied(c.tile) || GEO.NBR[c.tile].some(supplied)) && isolatedCity(c, ctx) ? 4 : 0;
        const score = d + def / 15 * (border ? rules.defenseWeight : 1) - (c.cap ? 3 : 0) -
          north - weakness - (reconquest ? 8 : 0) + otherFront(c.f) + (supplied(c.tile) ? 0 : 2) -
          (ctx.regionArmy === a.id && ctx.regionTarget === c ? 9 : 0);
        if (score - enclave < best) { best = score - enclave; tgt = c; }
      }
      const point = foundationTarget(a, ctx, supplied, oddsAgainst);
      if (point && (point.tile === a.tile || (!threat || threat.tile === point.tile) && (!tgt || point.route.length <= GEO.dist(tgt.tile, a.tile)))) {
        groundwork = point;
        goal = point.tile;
      } else if (threat && (!tgt || td < GEO.dist(tgt.tile, a.tile) + oddsAgainst(tgt.tile) + otherFront(tgt.f) - (horde ? 4 : 0))) goal = threat.tile;
      else if (tgt) goal = tgt.tile;
      else {
        if (f !== S().player && avg >= 65 && a.morale >= 65 && supplied(a.tile)) {
          for (const o of ctx.eArmies) {
            if (GEO.dist(o.tile, a.tile) > 4 || !S().armies.includes(o) || GAME.tileOwner(o.tile) === o.f) continue;
            const attackingPlayer = ctx.fightSong && o.f === S().player;
            const relievingEnclave = f !== 'liuqiu' && ctx.eCities.some(c => c.f === o.f && GEO.dist(c.tile, o.tile) <= 3 && isolatedCity(c, ctx));
            if (!attackingPlayer && !relievingEnclave) continue;
            goal = intercept = GAME.supplyChoke(a, o, supplied);
            if (goal != null || f === 'liuqiu') break;
          }
        }
        // 集结于前线城市
        if (goal == null && ctx.frontier === undefined) {
          let fr0 = null, fd = 1e9;
          for (const c of cities) {
            let ed = 1e9;
            for (const o of ctx.eCities) { const d = GEO.dist(o.tile, c.tile) + otherFront(o.f); if (d < ed) ed = d; }
            if (ed < fd) { fd = ed; fr0 = c; }
          }
          ctx.frontier = fr0;
        }
        const fr = ctx.regionArmy === a.id && ctx.regionTarget ? cities.filter(c => !GAME.armyAt(c.tile) || c.tile === a.tile)
          .slice().sort((x, y) => GEO.dist(x.tile, ctx.regionTarget.tile) - GEO.dist(y.tile, ctx.regionTarget.tile) || x.id - y.id)[0] : ctx.frontier;
        if (goal == null && fr && fr.tile !== a.tile && !GAME.armyAt(fr.tile)) goal = fr.tile;
      }
    } else {
      let site = null, sd = 6;
      if (a.gen != null && GAME.S.sites) for (const st of GAME.S.sites) { const d = GEO.dist(st.tile, a.tile); if (d < sd && GAME.siteUsable(st, a) && !GAME.armyAt(st.tile)) { const o = GAME.tileOwner(st.tile); if (!o || o === f || GAME.allied(f, o)) { sd = d; site = st; } } }
      if (site) { goal = site.tile; }
      const c = site || (here && here.f === f) ? null : nearestOwnCity(a, cities);
      if (c && !GAME.armyAt(c.tile)) goal = c.tile;
      // 和平时期：多余军团解散
      if (here && here.f === f && S().armies.filter(x => x.f === f && x.frontier == null).length > Math.max(2, cities.length / 3) && rand() < 0.05 * GAME.E()) { GAME.disband(a.id); return; }
    }
    if (groundwork) a._foundationGoal = goal;
    else if (a._foundationGoal != null) delete a._foundationGoal;
    if (goal == null) return;
    if (groundwork) {
      if (a.tile === goal) { GAME.holdFoundation(a); return; }
      a.path = groundwork.route;
      a.aiGoal = goal;
    }
    if (f === 'liuqiu' && !GEO.isWater(goal) && !GEO.coastal(goal) && GAME.tileOwner(goal) !== f) return;
    if (a.aiGoal !== goal || !a.path || !a.path.length) {
      const p = GAME.findPath(a, goal, 2500, supplied);
      if (!p) {
        a.badTargets = a.badTargets || {};
        const c = GAME.cityAt(goal); if (c) a.badTargets[c.id] = S().T + 2;
        a.aiGoal = null; a.path = [];
        return;
      }
      a.path = p; a.aiGoal = goal;
    }
    if (f === 'liuqiu' && a.path.some(tile => !GEO.isWater(tile) && !GEO.coastal(tile) && GAME.tileOwner(tile) !== f)) {
      a.path = [];
      a.aiGoal = null;
      return;
    }
    // 通过行军入口确认确实即将交战。排入待守队列时也计一次，免得同回合重复派兵。
    const result = GAME.advance(a, (tile, defender) => {
      const city = GAME.cityAt(tile);
      if (protectedTown(city, f) || city?.f === defender && (horde || ctx.fightSong) && !siegeReady(city, ctx)) return false;
      const limit = city && city.f === defender ? 1 / assault(city) : 1.15;
      if (opposition(a, tile) > limit) {
        if (city && a.aiGoal === tile) (a.badTargets ||= {})[city.id] = S().T + 2;
        a.aiGoal = null; a.path = [];
        return false;
      }
      if (ctx.fightSong && defender === S().player && city?.f === S().player) city.lastSiege = ctx.time;
      return true;
    });
    if (result.some(report => report?.captured)) ctx.enclaves?.clear();
    if (a.tile === goal) {
      if (groundwork) GAME.holdFoundation(a);
      else if (intercept != null && f !== 'liuqiu') GAME.setSentry(a);
    }
  }

  function facCampaignFront(f, enemies) {
    const front = GAME.fac(f).mongolFront;
    return enemies.has(front) ? front : null;
  }

  function rebelArmies() {
    for (const a of S().armies.filter(x => x.f === 'rebel' && x.frontier == null)) {
      let tgt = null, bd = 1e9;
      for (const c of S().cities) {
        if (c.f === 'rebel') continue;
        const d = GEO.dist(c.tile, a.tile);
        if (d >= 10 || d >= bd) continue;
        const risk = opposition(a, c.tile);
        if (risk * AI_ASSAULT <= 1 && d + risk < bd) { bd = d + risk; tgt = c; }
      }
      if (tgt) {
        a.mp = GAME.armyMP(a) / GAME.mpFactor();
        if (!a.path || !a.path.length || a.aiGoal !== tgt.tile) { a.path = GAME.findPath(a, tgt.tile, 1500) || []; a.aiGoal = tgt.tile; }
        GAME.advance(a, tile => opposition(a, tile) * AI_ASSAULT <= 1);
      }
      // 乱军渐散
      if (rand() < 0.04 / MARCHES_PER_SEASON) for (const u of a.units) u.s -= 15;
    }
  }

  return { turn, delegatedTurn, prisonersTurn, pactsTurn, armyPower, cityDefense, eventAnswer, foodBudgetTight };
})();
if (typeof module !== 'undefined') module.exports = AI;
