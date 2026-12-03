// 北向六角战场。地貌只依舆图，交兵随机数只依本局种子。
var FIELD = (function () {
  const COLS = 30, ROWS = 24, SIZE = COLS * ROWS;
  const U = DATA.UNITS, FT = DATA.FIELD_TERRAIN, COMBAT = DATA.COMBAT;
  const cell = (c, r) => r * COLS + c;
  const col = i => i % COLS, row = i => (i / COLS) | 0;
  const xs = Float64Array.from({ length: SIZE }, (_, i) => col(i) + 0.5 * (row(i) & 1));
  const ys = Int8Array.from({ length: SIZE }, (_, i) => row(i));
  const axs = Int8Array.from({ length: SIZE }, (_, i) => col(i) - (row(i) >> 1));
  const x = i => xs[i], y = i => ys[i];
  const { abs, max, min, round, floor } = Math;
  function dist(i, j) {
    const a = axs[i] - axs[j], b = ys[i] - ys[j];
    return max(abs(a), abs(b), abs(a + b));
  }
  const CELLS = Array.from({ length: SIZE }, (_, i) => i);
  const NBR = CELLS.map(i => {
    const c = col(i), r = row(i), side = (r & 1) ? 1 : -1;
    return [[c - 1, r], [c + 1, r], [c, r - 1], [c + side, r - 1], [c, r + 1], [c + side, r + 1]]
      .filter(([a, b]) => a >= 0 && a < COLS && b >= 0 && b < ROWS).map(([a, b]) => cell(a, b));
  });
  const CENTER = cell(14, 11), CX = x(CENTER), CY = y(CENTER);
  const EDGE = CELLS.filter(i => NBR[i].length < 6);
  const STEP_X = 5 / COLS, STEP_Y = 5 / ROWS;
  const HEX_H = Math.sqrt(3) / 2;
  // 内陆两种行奇偶共享投影，临近地图边缘时仍以实际经纬度取格。
  let projection;
  const projections = () => [30, 31].map(r => {
    const c = 75, origin = GEO.idx(c, r);
    const [lon, lat] = GEO.lonlatOf(c, r);
    return CELLS.map(i => {
      const fx = (x(i) - CX) * STEP_X, fy = (y(i) - CY) * STEP_Y;
      const t = GEO.idx(...GEO.nearestHex(lon + fx * GEO.DLON, lat - fy * GEO.DLAT));
      const rowOffset = round(fy), stagger = fx + (r & 1) * 0.5 - ((r + rowOffset) & 1) * 0.5;
      return { fx, fy, delta: t - origin, nearEdge: abs(fy - rowOffset) > 0.32 || abs(stagger - round(stagger)) > 0.32 };
    });
  });
  const TKEY = Object.keys(GEO.T);
  const distributions = Object.fromEntries(Object.entries(DATA.FIELD_GEN).map(([name, weights]) => [name, Object.entries(weights)]));
  const clamp = (v, a, b) => max(a, min(b, v));
  const height = t => !!FT[t].high;
  const water = t => t === 'water' || t === 'river';
  const openLand = t => !water(t) && t !== 'mountain' && t !== 'wall' && t !== 'gate';
  const group = t => DATA.TERRAIN_COMBAT.groups[t];
  function rng(seed) {
    let state = seed | 0;
    return () => {
      state = state + 0x6D2B79F5 | 0;
      let n = Math.imul(state ^ state >>> 15, 1 | state);
      n ^= n + Math.imul(n ^ n >>> 7, 61 | n);
      return ((n ^ n >>> 14) >>> 0) / 4294967296;
    };
  }
  const riverPoint = ([lon, lat]) => [lon / (GEO.DLON * STEP_X), -lat * HEX_H / (GEO.DLAT * STEP_Y)];
  function riverSegment(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    return { a, b, dx, dy, length2: dx * dx + dy * dy };
  }
  function nearestOn(s, x, y) {
    return clamp(((x - s.a[0]) * s.dx + (y - s.a[1]) * s.dy) / s.length2, 0, 1);
  }
  const rivers = GEO.RIVERS.map((rv, k) => {
    const raw = rv.pts.map(riverPoint), points = [[...raw[0], 0]];
    let along = 0;
    for (let i = 1; i < raw.length; i++) {
      const [ax, ay] = raw[i - 1], [bx, by] = raw[i];
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), count = Math.ceil(len / 2.5);
      for (let n = 1; n <= count; n++) {
        const u = n / count, t = along + u * len;
        const meander = Math.sin(Math.PI * u) * (Math.sin(t * .24 + k) * .71 + Math.sin(t * .52 + k * 2) * .26);
        points.push([ax + u * dx - dy / len * meander, ay + u * dy + dx / len * meander, t]);
      }
      along += len;
    }
    return { id: k, width: rv.width, ferry: rv.name === '长江', points,
      segments: points.slice(1).map((b, i) => riverSegment(points[i], b)) };
  });
  function localRivers(cx, cy) {
    const [ox, oy] = riverPoint([cx, cy]);
    const inside = p => p[0] >= ox - CX && p[0] <= ox + COLS - CX &&
      p[1] >= oy - CY * HEX_H && p[1] <= oy + (ROWS - CY) * HEX_H;
    const near = ({ a, b }) => max(a[0], b[0]) >= ox - CX - 3 && min(a[0], b[0]) <= ox + COLS - CX + 3 &&
      max(a[1], b[1]) >= oy - CY * HEX_H - 3 && min(a[1], b[1]) <= oy + (ROWS - CY) * HEX_H + 3;
    const toGrid = p => [CX + p[0] - ox, CY + (p[1] - oy) / HEX_H];
    const bands = new Map(), segments = [];
    for (const river of rivers) {
      const { id, width, ferry, points } = river;
      const here = river.segments.filter(near);
      if (!here.length) continue;
      // 总图只记干流。折线止于窗内时，接就近汇流口，或顺原河势续出画幅。
      for (const index of [0, points.length - 1]) {
        const end = points[index];
        if (!inside(end)) continue;
        const tile = GEO.idx(...GEO.nearestHex(...GEO.RIVERS[id].pts[index ? GEO.RIVERS[id].pts.length - 1 : 0]));
        if (GEO.isWater(tile)) continue;
        let joining = null, closest = (width / 2 + 2) ** 2;
        for (const other of rivers) if (other !== river) for (const s of other.segments) {
          if (!near(s)) continue;
          const t = nearestOn(s, end[0], end[1]), x = s.a[0] + s.dx * t, y = s.a[1] + s.dy * t;
          const d = (x - end[0]) ** 2 + (y - end[1]) ** 2;
          if (d < closest) { closest = d; joining = [x, y]; }
        }
        const prior = points[index ? index - 1 : 1], dx = end[0] - prior[0], dy = end[1] - prior[1];
        const extension = joining || [end[0] + dx * 30 / Math.hypot(dx, dy), end[1] + dy * 30 / Math.hypot(dx, dy)];
        const reach = Math.hypot(extension[0] - end[0], extension[1] - end[1]);
        if (reach < .03) continue;
        const tip = [...extension, end[2] + (index ? reach : -reach)];
        if (index) here.push(riverSegment(end, tip));
        else here.unshift(riverSegment(tip, end));
      }
      bands.set(id, { width, cells: new Map(), lines: here.map(s => [toGrid(s.a), toGrid(s.b)]) });
      for (const s of here) segments.push({ ...s, id, width, ferry });
    }
    return { ox, oy, bands, segments };
  }
  const directions = [
    [1, 0], [0.5, 1], [-0.5, 1], [-1, 0], [-0.5, -1], [0.5, -1],
  ];
  function direction(tile, from) {
    const tr = GEO.rowOf(tile), fr = GEO.rowOf(from);
    const dx = GEO.colOf(from) - GEO.colOf(tile) + 0.5 * ((fr & 1) - (tr & 1));
    const dy = fr - tr;
    let best = 3, score = 0;
    directions.forEach(([vx, vy], i) => {
      const dot = vx * dx + 0.75 * vy * dy;
      if (dot > score) { best = i; score = dot; }
    });
    return best;
  }
  const ordered = directions.map(([dx, dy]) => {
    const priority = CELLS.map(i => 100 * (dx * x(i) + dy * y(i)) - Math.abs(x(i) - CX) - Math.abs(y(i) - CY));
    return [...CELLS].sort((a, b) => priority[b] - priority[a]);
  });
  function zoneEdge(dir) {
    const [dx, dy] = directions[dir];
    const edge = dx > 0 ? COLS - 1 : 0, end = dy > 0 ? ROWS - 1 : 0;
    if (dy === 0) return CELLS.filter(i => Math.abs(col(i) - edge) < 4);
    return CELLS.filter(i => Math.abs(row(i) - end) < 4 && (dx > 0 ? x(i) >= CX - 3 : x(i) <= CX + 3));
  }
  const STARTS = directions.map((_, i) => zoneEdge(i));
  const DEFENSE = CELLS.filter(i => Math.abs(col(i) - col(CENTER)) <= 3 && Math.abs(row(i) - row(CENTER)) <= 2);
  const CASTLE = CELLS.filter(i => dist(i, CENTER) <= 2);
  const castleSites = CELLS.filter(i => dist(i, CENTER) <= 6).map(i => ({ i, ring: CELLS.filter(j => dist(i, j) <= 2) }));
  const outlets = [cell(29, 11), cell(14, 23), cell(0, 11), cell(14, 0)];
  const roadCost = { mountain: 28, hill: 5, forest: 4, swamp: 7, river: 15, water: Infinity, wall: Infinity, bridge: 1, ferry: 1, ford: 1 };
  const sightLines = new Map();
  function sightLine(i, j) {
    const key = i * SIZE + j;
    if (sightLines.has(key)) return sightLines.get(key);
    const tiles = [], steps = dist(i, j);
    for (let n = 1; n < steps; n++) {
      const q = axs[i] + (axs[j] - axs[i]) * n / steps + .0001;
      const r = y(i) + (y(j) - y(i)) * n / steps + .0002, s = -q - r;
      let a = round(q), b = round(r), c = round(s);
      if (abs(a - q) > abs(b - r) && abs(a - q) > abs(c - s)) a = -b - c;
      else if (abs(b - r) > abs(c - s)) b = -a - c;
      tiles.push(cell(a + (b >> 1), b));
    }
    sightLines.set(key, tiles);
    return tiles;
  }
  const skies = Object.keys(DATA.FIELD_SKIES);
  const windVectors = DATA.FIELD_WINDS.map((_, i) => [-Math.sin(i * Math.PI / 4), Math.cos(i * Math.PI / 4)]);
  function climate(lon, lat) {
    if (lon >= 96 && lon < 108 && lat >= 25 && lat <= 34) return 'sichuan';
    if (lon >= 108 && lon <= 123 && lat >= 25 && lat <= 33) return 'jiangnan';
    return lat >= 33 ? 'north' : 'other';
  }
  function path(start, goal, cost) {
    if (start === goal) return [start];
    const costs = new Float64Array(SIZE).fill(Infinity), parent = new Int16Array(SIZE).fill(-1);
    // 代价为小整数，按代价分桶，越过河岭比绕行缓坡更费。
    const heuristic = new Int8Array(SIZE).fill(-1);
    const estimate = i => heuristic[i] >= 0 ? heuristic[i] : (heuristic[i] = dist(i, goal));
    const buckets = []; buckets[estimate(start)] = [start];
    costs[start] = 0;
    for (let d = 0; d < buckets.length; d++) {
      const bucket = buckets[d];
      if (!bucket) continue;
      for (const i of bucket) {
        if (costs[i] + estimate(i) !== d) continue;
        if (i === goal) {
          const route = [i];
          while (route.at(-1) !== start) route.push(parent[route.at(-1)]);
          return route.reverse();
        }
        for (const j of NBR[i]) {
          const next = costs[i] + cost(j, i);
          if (next >= costs[j]) continue;
          costs[j] = next; parent[j] = i;
          (buckets[next + estimate(j)] ||= []).push(j);
        }
      }
    }
    return [];
  }
  function project(lon, lat, cx, cy) {
    const r = clamp(Math.round(CY + (cy - lat) / (GEO.DLAT * STEP_Y)), 0, ROWS - 1);
    const c = clamp(Math.round(CX + (lon - cx) / (GEO.DLON * STEP_X) - 0.5 * (r & 1)), 0, COLS - 1);
    return cell(c, r);
  }
  function geography(tile, city, towns) {
    projection ||= projections();
    const col0 = GEO.colOf(tile), row0 = GEO.rowOf(tile);
    const cx = GEO.lonlatOf(col0, row0), parity = row0 & 1;
    const inland = col0 > 3 && col0 < GEO.W - 4 && row0 > 3 && row0 < GEO.H - 4;
    const projected = projection[parity];
    const area = GEO.ring(tile, 2);
    const seed = Math.floor(GEO.hash(tile, 0, 0) * 65535);
    const riverInfo = new Array(SIZE);
    const { ox, oy, bands: riverBands, segments } = localRivers(...cx);
    const terrain = CELLS.map(i => {
      const { fx, fy, delta, nearEdge } = projected[i];
      const lon = cx[0] + fx * GEO.DLON, lat = cx[1] - fy * GEO.DLAT;
      const main = inland ? tile + delta : GEO.idx(...GEO.nearestHex(lon, lat));
      const rx = ox + x(i) - CX, ry = oy + (y(i) - CY) * HEX_H;
      let best = Infinity;
      for (const s of segments) {
        const t = nearestOn(s, rx, ry);
        const dx = rx - s.a[0] - t * s.dx, dy = ry - s.a[1] - t * s.dy, d = dx * dx + dy * dy;
        const along = s.a[2] + t * (s.b[2] - s.a[2]);
        const radius = s.width / 2 * (1 + .13 * Math.sin(along * .37 + s.id) + .07 * Math.sin(along * 1.31));
        if (d > max(s.width === 1 ? .61 : 0, radius) ** 2) continue;
        const band = riverBands.get(s.id);
        if (!band.cells.has(i) || d < band.cells.get(i).distance) band.cells.set(i, { along, distance: d });
        // 汇流处保留各条河的完整河带，通行属性从较宽的主河取。
        if (riverInfo[i] && (s.width < riverInfo[i].width || s.width === riverInfo[i].width && d >= best)) continue;
        best = d;
        riverInfo[i] = { id: s.id, width: s.width, along, ferry: s.ferry };
      }
      if (GEO.isWater(main)) return 'water';
      const rv = riverInfo[i];
      if (rv) return rv.width === 1 && (floor(rv.along + rv.id) % 6 === 0) ? 'ford' : 'river';
      // 两个不同频段的噪声一起改变坡势与格线过渡。
      const n = GEO.fbm(fx * 3.25, fy * 3.25, seed);
      let base = GEO.terrain[main];
      if (nearEdge) {
        const shift = (GEO.fbm(fx * 1.9, fy * 1.9, seed + 31) - 0.5) * 0.66;
        const rr = clamp(row0 + round(fy + shift), 0, GEO.H - 1);
        const cc = clamp(col0 + round(fx + shift + parity * 0.5 - (rr & 1) * 0.5), 0, GEO.W - 1);
        const drift = GEO.idx(cc, rr);
        if (!GEO.isWater(drift)) base = GEO.terrain[drift];
      }
      const wet = lon >= 109 && lon <= 122 && lat >= 26 && lat <= 32 && ['PLAIN', 'FOREST', 'HILL'].includes(TKEY[base]);
      // 普通噪声集中在中位附近，混入格点散布以保留表中小比例地貌。
      let p = clamp(0.5 + (n - 0.5) * 1.55 + (GEO.hash(i, tile, seed) - 0.5) * 0.20, 0, 0.9999);
      for (const [kind, fraction] of distributions[wet ? 'WETLAND' : TKEY[base]]) {
        p -= fraction;
        if (p < 0) return kind;
      }
      return 'plain';
    });
    const riversBeforeRoads = terrain.slice();
    const pass = !city && GEO.passAt(tile);
    const villages = [];
    for (const t of area) {
      if (t === tile || !towns(t)) continue;
      const [lon, lat] = GEO.lonlatOf(GEO.colOf(t), GEO.rowOf(t));
      const p = project(lon, lat, ...cx);
      villages.push(p);
      for (const i of [p, ...NBR[p]]) if (openLand(terrain[i])) terrain[i] = 'village';
    }
    let hall = CENTER, castle = CASTLE, gates = [];
    if (city) {
      let cost = Infinity;
      for (const site of castleSites) {
        const score = dist(site.i, CENTER) + site.ring.reduce((n, i) => n +
          (terrain[i] === 'water' ? 50 : riverInfo[i] ? 8 : 0), 0);
        if (score < cost) { hall = site.i; castle = site.ring; cost = score; }
      }
      gates = [hall - 2, hall + 2];
      for (const i of castle) {
        if (terrain[i] === 'water' || riverInfo[i]) continue;
        terrain[i] = gates.includes(i) ? 'gate' : dist(i, hall) === 2 ? 'wall' : 'village';
      }
      terrain[hall] = 'hall';
    }
    const writeRoad = i => {
      const t = terrain[i];
      if (t === 'river') terrain[i] = riverInfo[i].ferry ? 'ferry' : 'bridge';
      else if (t === 'mountain' && NBR[i].some(j => riversBeforeRoads[j] !== 'mountain')) terrain[i] = 'pass';
      else if (!['water', 'wall', 'gate', 'hall', 'village', 'ford', 'ferry', 'bridge', 'pass'].includes(t)) terrain[i] = 'road';
    };
    if (!GEO.isWater(tile)) {
      const makeRoad = (j, end) => path(j, end, i => roadCost[terrain[i]] ?? 2).forEach(writeRoad);
      for (const i of [...outlets, ...villages]) {
        const j = terrain[i] !== 'water' ? i : EDGE.filter(p => terrain[p] !== 'water')
          .reduce((best, p) => best == null || dist(i, p) < dist(i, best) ? p : best, null);
        if (j != null) makeRoad(j, hall);
      }
      if (pass) for (const i of CELLS) {
        const depth = y(i) - CY, side = abs(x(i) - (CX - depth * 0.65));
        if (abs(depth) <= 2) terrain[i] = side <= 1 ? (riverInfo[i] ? 'bridge' : 'pass') : 'mountain';
        else if (abs(depth) <= 6 && side <= 1) terrain[i] = riverInfo[i] ? 'bridge' : 'road';
      }
      // 六向岸缘须有进军道路。隔绝水域的方向由真实可通岸缘接替。
      const linked = () => flood(hall, i => terrain[i] !== 'wall' && !water(terrain[i]) && terrain[i] !== 'mountain');
      let land = linked();
      for (const zone of STARTS) {
        if (zone.some(i => land.has(i) && openLand(terrain[i]))) continue;
        const j = zone.find(i => terrain[i] !== 'water');
        if (j != null) { makeRoad(j, hall); land = linked(); }
      }
      return { tile, city, terrain, surface: riversBeforeRoads, riverInfo, riverBands, res: cx, land, hall, gates,
        zones: STARTS.map(zone => zone.some(i => land.has(i) && openLand(terrain[i])) ? zone :
          [...land].filter(i => EDGE.includes(i)).length ? [...land].filter(i => EDGE.includes(i)) : [...land]),
        defense: city ? castle : DEFENSE, pass };
    }
    const wetCells = flood(CENTER, i => water(terrain[i]));
    const banks = STARTS.map(zone => zone.some(i => wetCells.has(i)) ? zone : [...wetCells].filter(i => EDGE.includes(i)));
    return { tile, city, terrain, surface: riversBeforeRoads, riverInfo, riverBands, res: cx, zones: banks, defense: DEFENSE, hall, gates, land: null };
  }
  function flood(start, test, parent) {
    const q = [start], visited = new Set(q);
    for (let k = 0; k < q.length; k++) for (const j of NBR[q[k]]) if (!visited.has(j) && test(j)) {
      visited.add(j); q.push(j);
      if (parent) parent[j] = q[k];
    }
    return visited;
  }
  let cachedCities, mapCityCount, maps = new Map();
  function map(G, tile, city) {
    if (G.S.cities !== cachedCities) {
      cachedCities = G.S.cities; mapCityCount = cachedCities.length; maps = new Map();
    } else if (mapCityCount !== cachedCities.length) {
      for (const city of cachedCities.slice(mapCityCount)) for (const i of GEO.ring(city.tile, 2)) {
        maps.delete(i * 2); maps.delete(i * 2 + 1);
      }
      mapCityCount = cachedCities.length;
    }
    const key = tile * 2 + +!!city;
    if (maps.has(key)) return maps.get(key);
    const generated = geography(tile, !!city, t => !!G.cityAt(t));
    if (maps.size >= 2048) maps.delete(maps.keys().next().value);
    maps.set(key, generated);
    return generated;
  }
  function connected(grid, dir) {
    return !grid.land || grid.zones[dir].some(i => grid.land.has(i) && openLand(grid.terrain[i])) &&
      grid.defense.some(i => grid.land.has(i) && (openLand(grid.terrain[i]) || grid.terrain[i] === 'gate'));
  }
  const briefLabels = Array.from({ length: 16 }, (_, flags) =>
    ['守军凭河', '隘口难攻', '谷道可进', '守军据险'].filter((_, i) => flags & (1 << i)).join(' · ') || '守军得地利');
  function summaryGrid(grid, dir) {
    grid.summaries ||= [];
    if (grid.summaries[dir]) return grid.summaries[dir];
    const cover = grid.defense.filter(i => ['hill', 'mountain', 'forest'].includes(grid.terrain[i])).length / grid.defense.length;
    let advance = null, distance = Infinity;
    for (const i of grid.zones[dir]) if (grid.land?.has(i)) {
      const d = dist(i, grid.hall);
      if (d < distance) { advance = i; distance = d; }
    }
    const canPass = i => !water(grid.terrain[i]) && grid.terrain[i] !== 'mountain' && grid.terrain[i] !== 'wall';
    if (!grid.approaches) {
      grid.dry = flood(grid.hall, i => canPass(i) && !grid.riverInfo[i]);
      grid.approaches = new Int16Array(SIZE).fill(-1);
      flood(grid.hall, canPass, grid.approaches);
    }
    const dry = grid.dry.has(advance);
    const across = advance != null && !dry && grid.riverInfo.some(Boolean);
    const route = [];
    for (let i = advance; i != null && i >= 0; i = grid.approaches[i]) route.push(i);
    const choke = route.some(i => grid.terrain[i] === 'pass');
    const crossing = route.filter(i => grid.riverInfo[i]).map(i => grid.terrain[i]);
    const river = across ? crossing.includes('bridge') ? 0.035 : 0.07 : 0;
    const delta = clamp(cover * 0.15 + river + (choke ? 0.045 : 0), -0.15, 0.15);
    const flags = Number(across) | (Number(choke) << 1) | (Number(delta < 0) << 2) |
      (Number(delta >= 0 && cover >= 0.15) << 3);
    const mult = 1 + Math.round(delta * 10000) / 10000;
    return grid.summaries[dir] = { mult, label: briefLabels[flags], flags };
  }
  let briefs, briefCities, briefState, briefCount, remap;
  function preparedBriefs(S) {
    if (typeof FIELD_BRIEFS === 'undefined') return null;
    if (!briefs) {
      const { cities, runs } = FIELD_BRIEFS;
      const raw = atob(runs), count = (GEO.W * GEO.H + cities.length) * directions.length;
      const words = new Uint16Array(count);
      for (let i = 0, out = 0; i < raw.length;) {
        const n = raw.charCodeAt(i++);
        if (n > 127) {
          const v = raw.charCodeAt(i++) | raw.charCodeAt(i++) << 8;
          words.fill(v, out, out + n - 127); out += n - 127;
        } else for (let k = 0; k <= n; k++) words[out++] = raw.charCodeAt(i++) | raw.charCodeAt(i++) << 8;
      }
      briefCities = new Map(cities.map((tile, i) => [tile, GEO.W * GEO.H + i]));
      const decoded = [];
      briefs = Array.from(words, v => decoded[v] ||= { mult: 1 + ((v >> 4) - 1500) / 10000, label: briefLabels[v & 15], flags: v & 15 });
    }
    if (S.cities !== briefState || S.cities.length !== briefCount) {
      briefState = S.cities; briefCount = S.cities.length;
      const changed = new Set(briefCities.keys());
      for (const c of briefState) if (!changed.delete(c.tile)) changed.add(c.tile);
      remap = new Set();
      for (const tile of changed) for (const i of GEO.ring(tile, 2)) remap.add(i);
    }
    return briefs;
  }
  function summary(G, tile, origin, city) {
    const dir = direction(tile, origin), values = preparedBriefs(G.S);
    const index = city ? briefCities?.get(tile) : tile;
    if (values && index != null && !remap.has(tile) && !GEO.isWater(tile)) return values[index * directions.length + dir];
    return summaryGrid(map(G, tile, city), dir);
  }

  const moves = { inf: 3, bow: 3, siege: 2, fire: 2, navy: 4, cav: 5, hbow: 5, hcav: 5, elite: 5 };
  const ranges = { bow: 3, hbow: 2, fire: 2, siege: 3, navy: 2 };
  const forms = { command: '依主将布阵', wedge: '锋矢', wings: '鹤翼', circle: '方圆', line: '雁行', road: '长蛇' };
  const base = t => DATA.unitBase(t);
  const ranged = t => U[t]?.tacticalRange ?? ranges[base(t)] ?? 0;
  const movePoints = t => U[t].tacticalMove ?? moves[base(t)];
  function canCommand(B) {
    return !B.water || [B.A, B.D].every(force => force.units.length && force.units.every(u => group(u.t) === 'navy'));
  }
  function candidates(G, a, tile, side, B = G.battleSides(a, tile)) {
    const f = side ? B.defF : a.f, foe = side ? a.f : B.defF;
    return GEO.ring(tile, 2).map(G.armyAt).filter(other => {
      if (!other || other === a || other === B.defArmy || !other.units.length || other.frontier != null) return false;
      if (other.f !== f && (other.f === foe || !G.allied(f, other.f) || G.allied(foe, other.f))) return false;
      if (other.battleTurn === G.S.turn || G.trainingArmy(other)) return false;
      if (B.water && other.units.some(u => group(u.t) !== 'navy')) return false;
      const c = G.cityAt(other.tile);
      return !(c?.f === other.f && G.enemyAdjacent(c.tile, other.f));
    });
  }
  function calls(G, a, tile, side, B = G.battleSides(a, tile), mods = {}) {
    const odds = G.previewBattle(a, tile, mods).r;
    if ((side ? 1 - odds : odds) > 0.72) return [];
    return candidates(G, a, tile, side, B).sort((p, q) =>
      G.sumStr(q.units) / GEO.dist(q.tile, tile) - G.sumStr(p.units) / GEO.dist(p.tile, tile) || p.id - q.id).slice(0, 2);
  }
  function create(G, army, tile, options = {}) {
    const { mods = {}, seed = 0, reinforcements = [[], []], commandSide = null } = options;
    const B = G.battleSides(army, tile), city = B.c?.f === B.defF ? B.c : null;
    const grid = map(G, tile, !!city), dir = direction(tile, army.tile);
    const mountainField = !city && GEO.terrain[tile] === GEO.T.MTN;
    const openPlain = !city && !B.water && GEO.terrain[tile] === GEO.T.PLAIN && !GEO.river[tile];
    const mountainCover = t => mountainField && (height(t) || t === 'pass' || t === 'forest');
    const terrain = grid.terrain.slice(), random = rng(seed), skyRandom = rng(seed ^ 0x45bc2901);
    const facs = [army.f, B.defF], caps = facs.map(f => G.moraleCap(f));
    const season = G.S.season ?? 0, weatherOdds = DATA.FIELD_WEATHER[climate(...grid.res)][season];
    function chooseWeather(from) {
      let roll = skyRandom() * (1 - (weatherOdds[skies.indexOf(from)] || 0));
      for (let i = 0; i < skies.length; i++) {
        if (skies[i] === from) continue;
        roll -= weatherOdds[i];
        if (roll < 0) return skies[i];
      }
      return from || 'clear';
    }
    const st = {
      grid, terrain, dir, city, seed, facs, units: [], forces: [[], []],
      zones: [grid.zones[dir], grid.defense], occupancy: new Array(SIZE).fill(null),
      morale: [B.A.morale + (mods.aMorale || 0), B.D.morale + (mods.dMorale || 0)].map((m, i) => clamp(m, 5, caps[i])),
      round: 1, phase: 0, firstContact: null, maxR: G.fac(army.f).food < G.armyUpkeep(army).food ? 12 : city ? 24 : 20,
      started: false, result: null, over: false, events: [], log: [], generals: [],
      starving: [false, false], hallSince: null, gates: {}, wall: city?.wall || 0, outcome: [],
      weather: chooseWeather(), wind: floor(skyRandom() * 8), fire: new Map(), flooded: new Set(), decoys: [], dispatches: [],
      orders: [0, 1].map(() => ({ points: 0, max: 0, used: 0, once: new Set(), skills: new Set() })),
      ladders: new Map(), walls: new Map(), duel: null, duels: new Set(),
      booty: [0, 1].map(() => ({ gold: 0, food: 0, horse: 0, iron: 0, items: [] })),
    };
    const terrainBeforeIce = new Set(['river', 'ford', 'ferry']);
    if (season === 3 && grid.res[1] >= 33) for (const i of CELLS) {
      if (grid.riverInfo[i]?.width <= 2 && terrainBeforeIce.has(terrain[i])) terrain[i] = 'ice';
    }
    st.wall = city && mods.wallHit ? Math.max(0, st.wall - Math.round(G.maxWall(city) * mods.wallHit * G.siegeDamage(army.f))) : st.wall;
    for (const i of grid.gates) if (terrain[i] === 'gate') {
      const hp = mods.noWall ? 0 : st.wall / 2;
      if (hp <= 0) terrain[i] = 'plain';
      else st.gates[i] = hp;
    }
    if (city && (mods.noWall || st.wall <= 0)) for (const i of grid.defense) if (terrain[i] === 'wall') terrain[i] = 'plain';
    const walls = grid.defense.filter(i => terrain[i] === 'wall');
    for (const i of walls) st.walls.set(i, st.wall / walls.length);
    if (B.fortMult > 1) {
      const slots = st.zones[1].filter(i => ['plain', 'grass', 'road', 'village'].includes(terrain[i]));
      slots.sort((a, b) => (dist(a, CENTER) || 20) - (dist(b, CENTER) || 20));
      for (const i of slots.slice(0, 4 + (seed >>> 0) % 3)) terrain[i] = 'camp';
    }
    const before = { a: G.sumStr(B.A.units), d: G.sumStr(B.D.units), wall: city?.wall || 0 };
    const unitBefore = { a: G.strengthByType(B.A.units), d: G.strengthByType(B.D.units) };
    const at = i => st.occupancy[i];
    const alive = side => st.units.filter(u => u.side === side && u.hp > 0 && u.pos >= 0 && !u.wagon);
    const history = [];
    const note = msg => {
      st.log.unshift(msg);
      if (st.log.length > 10) st.log.pop();
      if (commandSide != null) history.push(msg);
    };
    const dispatch = (msg, pos) => {
      note(msg); st.dispatches.push(msg);
      if (pos != null) st.events.push({ pos, amount: msg, order: true });
    };
    let sightVersion = 0, recording = null, undo = null;
    const viewUnits = () => {
      const units = st.units.concat(st.decoys).filter(valid);
      const guard = holding(units.find(u => u.side === 1 && able(u)));
      return units.map(u => ({ ...u, banner: flag(u), guard: guard && !u.wagon && !u.routed }));
    };
    function recordActions(action) {
      const trace = { before: viewUnits(), steps: [] };
      recording = trace.steps;
      try { trace.value = action(); }
      finally { recording = null; }
      return trace;
    }
    function actionFrame(kind, u, detail, eventStart = st.events.length) {
      if (!recording) return;
      recording.push({ kind, side: u.side, id: u.id, pos: u.pos, ...detail,
        after: viewUnits(), events: st.events.slice(eventStart) });
    }
    function position(u, pos, route) {
      const from = u.pos;
      if (u.pos >= 0) st.occupancy[u.pos] = null;
      u.pos = pos;
      if (pos >= 0) st.occupancy[pos] = u;
      sightVersion++;
      if (st.started) for (const other of alive(u.side)) {
        if (other.routed && !underCommand(other)) other.rallyAt = null;
      }
      if (recording && st.started && from >= 0 && pos >= 0 && from !== pos)
        actionFrame('move', u, { route: route || [from, pos] });
    }
    function moveCost(u, i) {
      const t = terrain[i];
      if (u.wagon) return openLand(t) && !FT[t].crossing ? 1 : null;
      if (u.side === 0 && t === 'gate') return null;
      if (u.side === 0 && t === 'wall' && !(group(u.t) === 'inf' && st.ladders.get(i)?.ready <= st.round)) return null;
      if (B.water && group(u.t) === 'navy' && !water(t)) return null;
      const cost = FT[t].units[group(u.t)].move;
      return cost != null && t === 'ford' && st.weather === 'rain' ? cost + 1 : cost;
    }
    function addForce(side, source, armyRef, arrival, from) {
      const force = { side, army: armyRef, f: source.f, chief: G.gen(source.gen), deputy: G.gen(source.deputy),
        arrival, direction: from, roster: [], lost: new Set(), flags: new Map(), initial: G.sumStr(source.units),
        title: armyRef ? G.armyName(armyRef) : city?.name + '守军' };
      st.forces[side].push(force);
      for (const u of source.units) {
        const loss = arrival === 1 ? (side ? mods.preD : mods.preA) : 0;
        const hp = loss ? Math.max(1, Math.round(u.s * (1 - loss * (0.8 + random() * 0.4)))) : u.s;
        const morale = arrival === 1 ? st.morale[side] : clamp(source.morale ?? st.morale[side], 5, caps[side]);
        const t = { id: st.units.length, side, f: source.f, force, u, t: u.t, hp, hp0: hp, pos: -1,
          morale, routed: false, seen: 0, effects: [], done: false, moved: false };
        force.roster.push(t); st.units.push(t);
      }
      const byStrength = force.roster.slice().sort((a, b) => b.hp - a.hp || a.id - b.id);
      if (force.chief && byStrength[0]) force.flags.set(force.chief, byStrength[0]);
      if (force.deputy && byStrength[1]) force.flags.set(force.deputy, byStrength[1]);
      return force;
    }
    addForce(0, B.A, army, 1, dir);
    addForce(1, B.D, B.defArmy, 1, (dir + 3) % 6);
    for (const side of [0, 1]) {
      const possible = candidates(G, army, tile, side, B);
      for (const a of [...new Set(reinforcements[side])].filter(a => possible.includes(a)).slice(0, 2)) {
        if (st.forces[1 - side].some(f => f.army === a)) continue;
        addForce(side, a, a, GEO.dist(a.tile, tile) === 1 ? 3 : 5, direction(tile, a.tile));
      }
    }
    function wagon(side) {
      const force = st.forces[side][0], hp = Math.max(1, ...force.roster.map(u => u.hp));
      const w = { id: st.units.length, side, f: force.f, force, hp, hp0: hp, pos: -1, wagon: true };
      st.units.push(w);
      return w;
    }
    const wagons = B.water ? [] : [wagon(0), city ? null : wagon(1)];
    const roughField = [GEO.T.MTN, GEO.T.HILL, GEO.T.FOREST].includes(GEO.terrain[tile]);
    const riverField = !!GEO.river[tile];
    const crossings = ['bridge', 'ford', 'ferry'];
    function centerOf(side) {
      const troops = alive(side);
      if (!troops.length) return null;
      return [troops.reduce((n, u) => n + x(u.pos), 0) / troops.length,
        troops.reduce((n, u) => n + y(u.pos), 0) / troops.length];
    }
    const formationDist = (px, py, [qx, qy]) => (px - qx) ** 2 + (py - qy) ** 2 * 0.75;
    function deployScore(u, i, mode) {
      const [dx, dy] = directions[dir];
      const front = (u.side ? 1 : -1) * (dx * (x(i) - CX) + dy * (y(i) - CY));
      const lateral = Math.abs(dy * (x(i) - CX) - dx * (y(i) - CY));
      const t = terrain[i], rear = u.wagon || ranged(u.t) && base(u.t) !== 'hbow';
      if (u.wagon) return -front * 5 - lateral;
      const bank = !u.side ? 0 : FT[t].crossing ? -10 : riverField && NBR[i].some(j => crossings.includes(terrain[j])) ? 8 : 0;
      const useful = u.side === 1 ? (FT[t].units[group(u.t)].defense - 1) * 60 + (ranged(u.t) && height(t) ? 3 : 0)
        + bank + (t === 'wall' ? 6 : 0) + (t === 'gate' ? -2 : 0) : 0;
      const avoid = (FT[t].crossing ? 20 : 0) + (group(u.t) === 'cav' && ['forest', 'swamp'].includes(t) ? 30 : 0);
      if (mode === 'road') return (t === 'road' || t === 'bridge' || t === 'pass' ? 18 : 0) - lateral - Math.abs(front) * 0.12 - avoid;
      if (mode === 'circle') return -dist(i, u.side ? CENTER : st.zones[0].reduce((a, b) => dist(a, CENTER) <= dist(b, CENTER) ? a : b)) - avoid;
      if (mode === 'line') return -Math.abs(front + lateral * 0.6) * 2 + 0.7 * lateral - avoid;
      if (mode === 'wings') return 1.6 * front + lateral - avoid;
      if (mode === 'wedge') return front * 1.5 - lateral * 2.7 - avoid;
      // 野战守军依险列阵，弓弩再靠后；攻军仍以前锋向敌。
      const attackDepth = mountainField ? (u.side ? -front * (rear ? 2 : 1) : front / 5) :
        u.side && !city ? -front * (rear ? 4 : 2) : rear ? -front : front;
      return useful + attackDepth - lateral * (group(u.t) === 'cav' ? 0.28 : 0.78) - avoid;
    }
    function canDeploy(u, i) {
      return !at(i) && moveCost(u, i) != null &&
        (u.side !== 0 || B.water || !grid.land || grid.land.size <= 1 || grid.land.has(i) || group(u.t) === 'navy');
    }
    function keepWagonsBehind() {
      for (const w of wagons) {
        if (!w) continue;
        const troops = alive(w.side), own = centerOf(w.side), foe = centerOf(1 - w.side);
        if (!own || !foe) continue;
        const distance = i => Math.sqrt(formationDist(x(i), y(i), foe));
        const required = w.side ? Math.max(...troops.map(u => distance(u.pos))) + 2 : Math.sqrt(formationDist(...own, foe)) + .01;
        if (w.pos >= 0 && distance(w.pos) >= required) continue;
        let best = w.pos, score = Infinity, backup = w.pos, farthest = w.pos < 0 ? -Infinity : distance(w.pos);
        for (const i of w.side ? grid.land : st.zones[0]) if (canDeploy(w, i) && !st.zones[1 - w.side].includes(i)) {
          const away = distance(i);
          if (away > farthest) { backup = i; farthest = away; }
          if (away < required) continue;
          const offset = formationDist(x(i), y(i), own);
          if (offset < score) { best = i; score = offset; }
        }
        position(w, score < Infinity ? best : backup);
      }
    }
    function deploy(side, mode = 'command') {
      if (st.started || !Object.hasOwn(forms, mode)) return false;
      const force = st.forces[side][0], w = wagons[side];
      const list = force.roster.slice().sort((a, b) => Number(!!ranged(a.t)) - Number(!!ranged(b.t)) || a.id - b.id);
      const tip = list[0];
      const aim = mode === 'wedge' ? centerOf(1 - side) : null;
      if (w) list.unshift(w);
      for (const u of list) position(u, -1);
      for (const u of list) {
        let best = -1, score = -Infinity;
        for (const i of st.zones[side]) {
          if (!canDeploy(u, i)) continue;
          const value = u === tip && aim ? -formationDist(x(i), y(i), aim) : deployScore(u, i, mode);
          if (value > score) { best = i; score = value; }
        }
        position(u, best);
      }
      keepWagonsBehind();
      return true;
    }
    function place(u, i) {
      if (st.started || !u || u.force.arrival !== 1 || !st.zones[u.side].includes(i) || moveCost(u, i) == null) return false;
      const other = at(i), from = u.pos;
      if (other === u || other && (other.side !== u.side || from < 0 || moveCost(other, from) == null)) return false;
      if (other) position(other, -1);
      position(u, i);
      if (other) position(other, from);
      return true;
    }
    function flag(u) {
      if (!u || u.wagon || u.decoy) return null;
      for (const [g, holder] of u.force.flags) if (holder === u && !u.force.lost.has(g)) return g;
      return null;
    }
    function assignFlag(u, deputy = false) {
      if (st.started || !u || u.wagon || u.force.arrival !== 1 || u.pos < 0) return false;
      const g = deputy ? u.force.deputy : u.force.chief;
      if (!g) return false;
      const old = u.force.flags.get(g), existing = flag(u);
      if (existing && existing !== g) {
        if (old) u.force.flags.set(existing, old);
        else u.force.flags.delete(existing);
      }
      u.force.flags.set(g, u);
      return true;
    }
    deploy(0); deploy(1);
    for (const side of [0, 1]) {
      // 文职副帅在军制中称参军，沿用同一个坐镇席。
      const force = st.forces[side][0];
      const z = Math.max(force.chief?.zhi || 0, force.deputy?.zhi || 0);
      st.orders[side].points = st.orders[side].max = clamp(floor((z - 40) / 15), 0, 4);
    }

    function edgeSlots(force) {
      const orderedCells = ordered[force.direction];
      const [dx, dy] = directions[force.direction];
      return orderedCells.filter(i => {
        if (!EDGE.includes(i)) return false;
        if (!dy) return col(i) === (dx > 0 ? COLS - 1 : 0);
        return row(i) === (dy > 0 ? ROWS - 1 : 0) && (dx > 0 ? x(i) >= CX - 3 : x(i) <= CX + 3);
      });
    }
    function arrivalSlots(force) {
      const slots = edgeSlots(force);
      if (slots.some(i => openLand(terrain[i])) || B.water) return slots;
      return ordered[force.direction].filter(i => EDGE.includes(i) && openLand(terrain[i]));
    }
    function arrive() {
      for (const forces of st.forces) for (const force of forces) {
        if (st.round < force.arrival) continue;
        let entered = false;
        const slots = force.arrival > 1 ? arrivalSlots(force) : st.zones[force.side];
        for (const u of force.roster) if (u.hp > 0 && u.pos < 0) {
          const i = slots.find(i => !at(i) && moveCost(u, i) != null && (group(u.t) !== 'cav' || terrain[i] !== 'swamp'));
          if (i != null) { position(u, i); entered = true; }
        }
        if (entered && force.arrival > 1 && !force.announced) {
          note(force.title + '已入阵'); force.announced = true;
        }
      }
    }
    function marker(force) { return arrivalSlots(force).find(i => !water(terrain[i])) ?? arrivalSlots(force)[0]; }
    const tech = new Map(), weak = new Map();
    const stats = u => FT[terrain[u.pos]].units[group(u.t)];
    const valid = u => u && u.hp > 0 && u.pos >= 0;
    const able = u => valid(u) && !u.wagon && !u.routed;
    const inOffice = (g, f) => g && !f.lost.has(g) && able(f.flags.get(g));
    const officers = side => st.forces[side].flatMap(f => [...f.flags].filter(([g]) => inOffice(g, f))
      .map(([g, holder]) => ({ g, holder })));
    function underCommand(u) {
      return officers(u.side).some(({ holder }) => dist(holder.pos, u.pos) <= 3);
    }
    const effect = (u, key) => u.effects?.reduce((n, e) => n + (e.until >= st.round ? e[key] || 0 : 0), 0) || 0;
    const movement = u => movePoints(u.t) + Number(st.weather === 'snow') + effect(u, 'move');
    const sight = [new Map(), new Map()];
    let seenVersion = -1, seenWeather;
    function seesCell(side, i) {
      if (seenVersion !== sightVersion || seenWeather !== st.weather) {
        seenVersion = sightVersion; seenWeather = st.weather; sight[0].clear(); sight[1].clear();
      }
      if (!sight[side].has(i)) sight[side].set(i, alive(side).some(u => {
        const d = dist(u.pos, i);
        const reach = Math.max(1, (group(u.t) === 'cav' ? 4 : 3) + Number(height(terrain[u.pos])) - (st.weather === 'fog' ? 2 : 0));
        return d <= reach && !sightLine(u.pos, i).some(p => terrain[p] === 'forest' || terrain[p] === 'mountain');
      }));
      return sight[side].get(i);
    }
    function canSee(side, u) {
      if (!valid(u)) return false;
      if (u.side === side || side === commandSide) return true;
      if (!st.started) return false;
      const nearby = () => NBR[u.pos].some(i => at(i)?.side === side && !at(i)?.wagon);
      return u.revealed === st.round || (terrain[u.pos] === 'forest' ? nearby() : seesCell(side, u.pos));
    }
    function visibleTo(side, u) {
      if (!canSee(side, u)) return false;
      if (u.side !== side && side !== commandSide) u.seen |= 1 << side;
      return true;
    }
    const foesSeen = side => st.units.concat(st.decoys).filter(u => u.side !== side && visibleTo(side, u));
    function observe() { for (const u of st.units) if (valid(u)) visibleTo(1 - u.side, u); }
    function command(u, role) {
      const F = u.force;
      const commandAt = (g, scale) => {
        if (!g || F.lost.has(g)) return null;
        const holder = F.flags.get(g);
        if (!able(holder)) return null;
        const bonus = role === 'att' ? (g.wu - 50) / 180 + (g.tong - 50) / 300 :
          (g.tong - 50) / 180 + (g.zhi - 50) / 300;
        return { g, bonus: bonus * scale, near: dist(u.pos, holder.pos) <= 3 };
      };
      const chief = commandAt(F.chief, 1), deputy = commandAt(F.deputy, 0.8);
      const selected = chief?.near ? chief : deputy?.near ? deputy : chief || deputy;
      return selected ? { g: selected.g, mult: 1 + selected.bonus * (selected.near ? 1 : 0.5) } : { g: null, mult: 0.9 };
    }
    function power(u, role, foe, morale = u.morale) {
      if (u.wagon) return 0.75;
      const t = terrain[u.pos], dest = terrain[foe.pos], type = U[u.t], ft = FT[t];
      const { g, mult } = command(u, role);
      const ctx = { city: role === 'att' ? dest === 'wall' || dest === 'gate' : t === 'wall' || t === 'gate',
        rough: ['hill', 'mountain', 'forest', 'pass'].includes(t), river: !!st.grid.riverInfo[u.pos], water: water(t) };
      if (!tech.has(u.f)) tech.set(u.f, G.techFx(u.f).unit);
      if (!weak.has(g)) weak.set(g, G.weakCommand(g));
      let amount = role === 'att' ? type.atk : type.def;
      if (base(u.t) === 'navy') amount = ctx.water ? type.sea : amount * (ctx.river ? 0.8 : 0.5);
      if (role === 'att') amount *= stats(u).attack;
      else if (u.side === 0 || !mods.noTerrain) amount *= stats(u).defense;
      if (role === 'att') {
        if (st.weather === 'rain' && ['bow', 'hbow', 'fire'].includes(base(u.t))) amount *= .75;
        if (st.weather === 'snow' && group(u.t) === 'cav') amount *= .90;
        if (u.climbed === st.round || u.side === 0 && dest === 'wall' && st.ladders.get(foe.pos)?.ready <= st.round && group(u.t) === 'inf') amount *= .80;
      } else if (ft.crossing && effect(u, 'water')) amount *= (1 + stats(u).defense) / (2 * stats(u).defense);
      if (role === 'att' && ft.high && ['plain', 'grass', 'swamp', 'ford', 'ferry'].includes(dest)) amount *= 1.15;
      if (role === 'def' && u.side === 1 && !mods.noTerrain && mountainCover(t)) amount *= 1.75;
      else if (role === 'def' && u.side === 1 && !mods.noTerrain && mountainField) amount *= 1.15;
      if (role === 'def' && t === 'wall' && !U[foe.t]?.siege) amount *= 1.6;
      const improvements = tech.get(u.f);
      amount *= (1 + (improvements[base(u.t)] || 0)) * (1 + (improvements.all || 0));
      amount *= mult * G.skillMult(g, u, ctx, role) * weak.get(g);
      if (g && role === 'def') amount *= 1 + G.itemSum(g, 'armor');
      if (g && group(u.t) === 'bow') amount *= 1 + G.itemSum(g, 'bow');
      if (u.f !== G.S.player && u.f !== 'rebel') amount *= G.difficultyRules().aiBattle;
      if (u.side === 0 && role === 'att') amount *= G.campaignOffense(u.f);
      amount *= G.greatPowerCommand(u.f, u.force.chief?.id);
      return amount * (1 + effect(u, role)) * (0.55 + 0.45 * morale / 100) * (1 + 0.1 * G.unitRank(u.u))
        * (u.side ? mods.dMult || 1 : mods.aMult || 1);
    }
    function range(u, i = u.pos) {
      const t = terrain[i];
      return (ranged(u.t) || 1) + Number(group(u.t) === 'bow' && (height(t) || t === 'wall'));
    }
    function zoc(u, i, observe = visibleTo) {
      return !effect(u, 'zoc') && NBR[i].some(j => able(at(j)) && at(j).side !== u.side && observe(u.side, at(j)));
    }
    function reach(u, retreating = false, visibleOnly = false, parents = null, fresh = false) {
      const steps = new Map();
      const observe = fresh ? canSee : visibleTo;
      const remount = u?.done && effect(u, 'rideOn') && !u.rideSpent;
      if (!valid(u) || u.wagon || !retreating && (u.routed || !fresh && !remount && (u.done || u.moved))) return steps;
      const mv = movement(u), left = new Map([[u.pos, mv]]), q = [u.pos];
      for (let k = 0; k < q.length; k++) {
        const i = q[k], m = left.get(i);
        if (m <= 0 || (i !== u.pos && zoc(u, i, observe))) continue;
        for (const j of NBR[i]) {
          if (at(j) && (!visibleOnly || observe(u.side, at(j)))) continue;
          const cost = moveCost(u, j);
          if (cost == null) continue;
          // 一步可越过昂贵地形，仍不得沿隘口旁横穿敌军。
          if (i === u.pos && zoc(u, i, observe) && zoc(u, j, observe) && NBR[i].some(p => at(p)?.side === 1 - u.side &&
              observe(u.side, at(p)) && terrain[p] === 'pass' && NBR[j].includes(p))) continue;
          const budget = m - cost >= 0 ? m - cost : i === u.pos ? 0 : -1;
          if (budget < 0 || (left.get(j) ?? -1) >= budget) continue;
          left.set(j, budget); steps.set(j, budget); q.push(j);
          parents?.set(j, i);
        }
      }
      return steps;
    }
    const targetable = (u, target, from = u.pos) => target?.side !== u.side && visibleTo(u.side, target) && dist(from, target.pos) <= range(u, from);
    const gateable = (u, i, from = u.pos) => (u.side ? st.ladders.has(i) : st.gates[i] > 0 || U[u.t].siege && st.walls.has(i)) &&
      dist(from, i) <= (U[u.t].siege ? range(u, from) : 1) && (seesCell(u.side, i) || dist(from, i) <= 1);
    const works = () => [...new Set([...Object.keys(st.gates).map(Number), ...st.walls.keys(), ...st.ladders.keys()])];
    const targets = (u, from = u.pos) => foesSeen(u.side).filter(o => dist(from, o.pos) <= range(u, from));
    function movementPath(u, i, parents) {
      if (!parents) return null;
      const route = [i];
      while (route[0] !== u.pos) route.unshift(parents.get(route[0]));
      return route;
    }
    function move(u, i, remember = false) {
      if (!st.started || st.over || u.side !== st.phase) return false;
      const known = remember ? st.units.filter(v => v.side !== u.side && canSee(u.side, v)) : null;
      const parents = recording ? new Map() : null, legal = reach(u, false, false, parents);
      if (!legal.has(i)) {
        if (!reach(u, false, true).has(i)) return false;
        // 暗处的拦路营不用于筹划。行军遇阻，停在相近的可抵达格。
        const next = [...legal.keys()].reduce((best, j) => dist(j, i) < dist(best, i) ? j : best, u.pos);
        if (next === u.pos) return false;
        i = next;
      }
      const before = remember ? {
        u, phase: st.phase, round: st.round, from: u.pos, to: i, moved: u.moved, rideSpent: u.rideSpent,
        climbed: u.climbed, flags: st.units.map(v => [v, v.seen, v.rallyAt]),
        decoys: st.decoys.length, events: st.events.length, log: st.log[0],
      } : null;
      position(u, i, movementPath(u, i, parents)); u.moved = true;
      if (u.done) u.rideSpent = true;
      if (u.side === 0 && terrain[i] === 'wall') u.climbed = st.round;
      revealDecoys(u.side);
      observe();
      undo = before && before.decoys === st.decoys.length && before.events === st.events.length &&
        before.log === st.log[0] && !st.units.some(v => v.side !== u.side && canSee(u.side, v) && !known.includes(v)) ? before : null;
      return true;
    }
    function canUndo(u) {
      return undo?.u === u && undo.phase === st.phase && undo.round === st.round && u.pos === undo.to &&
        !st.over && undo.events === st.events.length && undo.log === st.log[0] && !at(undo.from);
    }
    function undoMove(u) {
      if (!canUndo(u)) return false;
      const { from, moved, rideSpent, climbed, flags } = undo;
      undo = null;
      position(u, from);
      Object.assign(u, { moved, rideSpent, climbed });
      for (const [unit, seen, rallyAt] of flags) { unit.seen = seen; unit.rallyAt = rallyAt; }
      return true;
    }
    function threat(u) {
      const moves = [...reach(u, false, false, null, true).keys()];
      const attack = new Set();
      for (const from of [u.pos, ...moves]) for (const i of CELLS) {
        if (dist(from, i) > 0 && dist(from, i) <= range(u, from)) attack.add(i);
      }
      return { moves, attack };
    }
    function wait(u) {
      if (!st.started || st.over || !able(u) || u.side !== st.phase) return false;
      undo = null;
      u.moved = u.done = u.rideSpent = true;
      return true;
    }
    function averageMorale(units) {
      return units.reduce((n, u) => n + u.morale * u.hp, 0) / Math.max(1, units.reduce((n, u) => n + u.hp, 0));
    }
    const battleBeat = () => 2 * st.round + st.phase;
    function updateMorale() { for (const side of [0, 1]) st.morale[side] = averageMorale(alive(side)); }
    function unitMorale(u, delta) {
      if (!valid(u) || u.wagon || u.decoy) return;
      u.morale = clamp(u.morale + delta, 0, caps[u.side]);
      if (u.morale >= 20 || u.routed) return;
      u.routed = true; u.rallyAt = underCommand(u) ? battleBeat() : null;
      note((DATA.CULTURE_UNIT_NAME[G.fac(u.f).culture]?.[u.t] || U[u.t].name) + '一营溃退');
      for (const i of NBR[u.pos]) if (at(i)?.side === u.side) unitMorale(at(i), -5);
    }
    function changeMorale(side, delta) { for (const u of alive(side)) unitMorale(u, delta); updateMorale(); }
    function revealDecoys(side) {
      st.decoys = st.decoys.filter(u => u.side === side || !NBR[u.pos].some(i => at(i)?.side === side) && at(u.pos)?.side !== side);
    }
    function eliminate(u, foe) {
      const pos = u.pos;
      u.hp = 0;
      position(u, -1);
      if (u.wagon) {
        st.starving[u.side] = true;
        st.maxR = Math.min(st.maxR, st.round + 3);
        changeMorale(u.side, -15);
        note('辎重遭焚，粮道已绝');
        return;
      }
      const enemy = foe && foe.side !== u.side;
      if (enemy) {
        const out = st.booty[foe.side], n = u.hp0 / 100;
        out.gold += Math.ceil(n * 8); out.food += Math.ceil(n * 15);
        if (group(u.t) === 'cav') out.horse += Math.ceil(n * 5);
        if (['hcav', 'elite'].includes(base(u.t)) || group(u.t) === 'inf' && U[u.t].iron > 0) out.iron += Math.ceil(n * 4);
        if (U[u.t].grade === 2 && random() < .03) {
          const culture = G.fac(u.f).culture;
          const left = (DATA.FIELD_TROPHIES[culture] || []).filter(id => !G.S.itemsTaken[id] && !st.booty.some(b => b.items.includes(id)));
          if (left.length) out.items.push(left[floor(random() * left.length)]);
        }
        unitMorale(foe, 3);
      }
      const g = flag(u);
      if (g) {
        u.force.lost.add(g);
        if (g === u.force.chief) {
          changeMorale(u.side, -25);
          const deputy = u.force.deputy;
          note(deputy && !u.force.lost.has(deputy) ? g.name + '旗落，' + deputy.name + '接掌' : g.name + '将旗陨落');
        }
        const roll = random(), captor = enemy ? foe.f : null;
        if (roll < 0.175 && captor && captor !== 'rebel') st.outcome.push({ id: g.id, captor, captorSide: foe.side });
        else if (roll < 0.375 && !g.wound) st.outcome.push({ id: g.id, wound: 2 + Math.floor(random() * 3) });
      }
      note((DATA.CULTURE_UNIT_NAME[G.fac(u.f).culture]?.[u.t] || U[u.t].name) + '一营溃灭');
      st.events.push({ pos, amount: 0 });
    }
    function impact(u, amount, foe, shock = 0, flood = false) {
      const lost = Math.min(u.hp, amount);
      u.hp -= lost;
      st.events.push({ pos: u.pos, amount: -Math.round(lost * 5) });
      if (u.hp < 9.5) eliminate(u, foe);
      else unitMorale(u, -(flood ? 0 : lost * .45) - shock);
      return lost;
    }
    function estimate(a, b, shot = !!ranged(a.t), hp = a.hp, morale = a.morale) {
      const close = dist(a.pos, b.pos) === 1;
      const ai = COMBAT.index[a.t], bi = COMBAT.index[b.t];
      const match = b.wagon ? 1 : (close ? COMBAT.closeFactors : COMBAT.factors)[ai][bi];
      const flank = NBR[b.pos].filter(i => at(i) && at(i) !== a && at(i).side === a.side && !at(i).wagon).length;
      const ratio = power(a, 'att', b, morale) / Math.max(0.1, power(b, 'def', a));
      return 24 * Math.pow(ratio * match, 0.8) * (0.4 + 0.6 * hp / 100) * (1 + 0.12 * Math.min(2, flank)) *
        (shot && close ? 0.7 : 1) * (shot && (b.side === 0 || !mods.noTerrain) ? FT[terrain[b.pos]].shot || 1 : 1);
    }
    function previewStrike(u, foe) {
      if (!st.started || !able(u) || u.done || st.over || u.side !== st.phase || !foe ||
          foe.side === u.side || !canSee(u.side, foe) || dist(u.pos, foe.pos) > range(u)) return null;
      if (foe.decoy) return { enemy: [8, 20], own: [0, 0], counter: 0, terrain: [] };
      const close = dist(u.pos, foe.pos) === 1, shot = !!ranged(u.t);
      const from = terrain[u.pos], to = terrain[foe.pos], ft = FT[to];
      const ambush = commandSide == null && !(u.seen & (1 << foe.side)) && !canSee(foe.side, u);
      const matrix = close ? COMBAT.closeMatches : COMBAT.matches;
      const interval = (target, mean) => [.85, 1.15].map(k => Math.round(Math.min(target.hp, mean * k) * 5));
      const mean = estimate(u, foe, shot) * (ambush ? st.weather === 'fog' ? 1.40 : 1.30 : 1);
      const shock = (ambush ? 10 : 0) + (NBR[foe.pos].some(i => able(at(i)) && at(i) !== u && at(i).side === u.side) ? 5 : 0);
      const retaliation = close && !shot && able(foe) && !foe.wagon && !ft.crossing ? [1.15, .85].map((roll, i) => {
        const hp = foe.hp - mean * roll, morale = foe.morale - mean * roll * .45 - shock;
        const amount = hp < 9.5 || morale < 20 ? 0 : estimate(foe, u, false, hp, morale) * (ranged(foe.t) ? .30 : .55);
        return Math.round(Math.min(u.hp, amount * (i ? 1.15 : .85)) * 5);
      }) : [0, 0];
      const defense = foe.wagon || (foe.side === 1 && mods.noTerrain) ? 1 : FT[to].units[group(foe.t)].defense;
      return { enemy: interval(foe, mean), own: retaliation, counter: foe.wagon ? 0 : matrix[COMBAT.index[u.t]][COMBAT.index[foe.t]],
        terrain: [
          defense !== 1 ? { type: to, percent: Math.round((defense - 1) * 100) } : null,
          FT[from].high && ['plain', 'grass', 'swamp', 'ford', 'ferry'].includes(to) ? { type: 'high', percent: 15 } : null,
        ].filter(Boolean), ambush };
    }
    const lasting = u => !u.wagon && u.hp >= 9.5;
    function battleStrength() {
      const initial = [0, 0], remaining = [0, 0];
      for (const u of st.units) {
        if (u.wagon || (!u.entered && u.pos < 0 && u.force.arrival > st.maxR)) continue;
        initial[u.side] += u.hp0;
        if (lasting(u)) remaining[u.side] += u.hp;
      }
      return { initial, remaining };
    }
    function finish(winner, reason, strength = battleStrength()) {
      if (st.over) return;
      st.over = true;
      const frac = strength.remaining.map((n, side) => n / Math.max(strength.initial[side], 1));
      const r = winner === 'att' ? 0.62 + 0.3 * frac[0] : winner === 'def' ? 0.38 - 0.25 * frac[1] : 0.5;
      const forceRows = st.forces.map(forces => forces.map(force => ({
        army: force.army, f: force.f, name: force.title, gen: force.chief?.id, deputy: force.deputy?.id,
        before: force.initial, morale: averageMorale(force.roster),
        units: force.roster.map(u => ({ unit: u.u, strength: Math.round(u.hp), attended: u.entered || u.pos >= 0, counterWin: !!u.counterWin })),
      })));
      st.result = { before, unitBefore, winner, reason, r, wall: city && winner === 'att' ? 0 : st.wall,
        capturesCity: !!city && winner === 'att', forces: forceRows, outcome: st.outcome.slice(),
        booty: st.booty, dispatches: st.dispatches.slice() };
    }
    function check() {
      updateMorale();
      const strength = battleStrength(), { initial, remaining } = strength;
      if (!remaining[0] || !remaining[1]) {
        finish(remaining[0] ? 'att' : remaining[1] ? 'def' : 'none', 'annihilation', strength);
        return true;
      }
      for (const side of [0, 1]) {
        // 尚有未入阵的部队时，空阵平均士气为零，须待其入阵方可判溃。
        if (!alive(side).some(lasting)) continue;
        const main = st.forces[side][0];
        const noFlags = main.flags.size === 2 && [...main.flags.keys()].every(g => main.lost.has(g));
        if (remaining[side] < initial[side] * 0.28 || st.morale[side] < 12 || noFlags) {
          finish(side ? 'att' : 'def', 'rout', strength); break;
        }
      }
      return st.over;
    }
    function strike(u, foe, volley = false) {
      if (!st.started || st.over || !able(u) || !volley && u.done || u.side !== st.phase || !targetable(u, foe)) return false;
      undo = null;
      const hit = { from: u.pos, target: foe.pos, targetId: foe.id, shot: !!ranged(u.t) }, eventStart = st.events.length;
      if (foe.decoy) {
        if (dist(u.pos, foe.pos) === 1) {
          st.decoys = st.decoys.filter(flag => flag !== foe);
          note('敌旗原是疑兵');
        } else st.events.push({ pos: foe.pos, amount: -Math.round(8 + random() * 12) });
        if (!volley) u.done = true;
        actionFrame('strike', u, hit, eventStart);
        return true;
      }
      const close = dist(u.pos, foe.pos) === 1, shot = !!ranged(u.t);
      const a = COMBAT.index[u.t], b = COMBAT.index[foe.t], matrix = close ? COMBAT.closeMatches : COMBAT.matches;
      if (!foe.wagon) st.firstContact ??= st.round;
      const hitAt = foe.pos, shelling = u.side === 0 && terrain[hitAt] === 'wall' && U[u.t].siege;
      const ambush = commandSide == null && !(u.seen & (1 << foe.side)) && !visibleTo(foe.side, u);
      const flank = NBR[hitAt].some(i => able(at(i)) && at(i) !== u && at(i).side === u.side);
      const crossing = FT[terrain[hitAt]].crossing;
      const shock = (ambush ? 10 : 0) + (flank ? 5 : 0) + (crossing ? (effect(foe, 'water') ? 4 : 8) : 0);
      const mult = ambush ? (st.weather === 'fog' ? 1.40 : 1.30) : 1;
      if (ambush) dispatch('伏兵骤发，敌营失措', u.pos);
      u.revealed = st.round; u.seen |= 1 << foe.side;
      const lost = impact(foe, estimate(u, foe, shot) * (0.85 + random() * 0.3) * mult, u, shock);
      if (shelling) damageWorks(hitAt, 5 * G.siegeDamage(u.f));
      if (foe.hp <= 0 && !foe.wagon && matrix[a][b] > 0) u.counterWin = true;
      let returned = 0;
      if (!volley && close && !shot && able(foe) && !FT[terrain[foe.pos]].crossing) {
        hit.counterAt = st.events.length - eventStart;
        returned = impact(u, estimate(foe, u, false) * (0.85 + random() * 0.3) * (ranged(foe.t) ? 0.30 : 0.55), foe);
        if (u.hp <= 0 && matrix[b][a] > 0) foe.counterWin = true;
      }
      if (!volley) {
        if (u.extraStrike === st.round) u.extraStrike = null;
        else u.done = true;
      }
      if (commandSide != null) {
        const name = v => v.wagon ? '辎重' : DATA.CULTURE_UNIT_NAME[G.fac(v.f).culture]?.[v.t] || U[v.t].name;
        note(name(u) + '攻' + name(foe) + '，折 ' + Math.round(lost * 5) + (returned ? '，反击折 ' + Math.round(returned * 5) : ''));
      }
      check();
      actionFrame('strike', u, hit, eventStart);
      return true;
    }
    function damageWorks(i, amount) {
      const gate = st.gates[i] > 0, remaining = gate ? st.gates[i] : st.walls.get(i);
      if (!remaining) return;
      const loss = Math.min(remaining, amount), next = Math.max(0, remaining - loss);
      st.wall = Math.max(0, st.wall - loss);
      if (gate) st.gates[i] = next;
      else st.walls.set(i, next);
      st.events.push({ pos: i, amount: -Math.round(loss) });
      if (next <= 1e-8 || st.wall <= 1e-8) {
        terrain[i] = 'plain'; st.walls.delete(i); delete st.gates[i]; st.ladders.delete(i);
        dispatch(gate ? '城门攻破' : '城垣崩开', i); sightVersion++;
        if (st.wall <= 1e-8) for (const j of works()) {
          terrain[j] = 'plain'; st.walls.delete(j); delete st.gates[j]; st.ladders.delete(j);
        }
      }
    }
    function strikeGate(u, i) {
      if (!st.started || st.over || !able(u) || u.done || u.side !== st.phase || !gateable(u, i)) return false;
      undo = null;
      const eventStart = st.events.length;
      if (u.side) { st.ladders.delete(i); dispatch('守军打落云梯', i); }
      else {
        const ram = st.gates[i] > 0 && group(u.t) === 'siege' && dist(u.pos, i) === 1 ? 2 : 1;
        damageWorks(i, ram * (6 + U[u.t].atk * .25) * (U[u.t].siege || 1) * G.siegeDamage(army.f) * u.hp / 100);
      }
      u.done = true;
      actionFrame('strike', u, { from: u.pos, target: i, shot: !!ranged(u.t) }, eventStart);
      return true;
    }
    function ladderTargets(u) {
      return st.started && able(u) && !u.done && !u.moved && u.side === 0 && st.phase === 0 && group(u.t) === 'inf' ?
        NBR[u.pos].filter(i => terrain[i] === 'wall' && !st.ladders.has(i)) : [];
    }
    function ladder(u, i) {
      if (!ladderTargets(u).includes(i)) return false;
      st.ladders.set(i, { ready: st.round + 1, builder: u, origin: u.pos });
      u.done = true;
      dispatch('云梯将架，来回可登', i);
      return true;
    }
    function phaseOrders(side) {
      const homes = st.zones[side], foes = foesSeen(side);
      for (const u of alive(side)) {
        if (u.morale < 20) unitMorale(u, 0);
        if (u.routed) {
          if (underCommand(u)) { u.rallyAt ??= battleBeat(); continue; }
          const distance = i => Math.min(...homes.map(j => dist(i, j)));
          let best = u.pos, depth = distance(u.pos);
          for (const i of reach(u, true).keys()) if (distance(i) < depth) { best = i; depth = distance(i); }
          if (best !== u.pos) position(u, best);
          if (underCommand(u)) u.rallyAt = battleBeat();
          continue;
        }
        if (u.provoked !== st.round) continue;
        const nearest = foes.reduce((v, foe) => !v || dist(u.pos, foe.pos) < dist(u.pos, v.pos) ? foe : v, null);
        const goal = nearest?.pos ?? st.zones[1 - side][0];
        let best = null;
        for (const i of reach(u).keys()) if (!['wall', 'gate', 'pass'].includes(terrain[i]) &&
            (best == null || dist(i, goal) < dist(best, goal))) best = i;
        if (best != null) move(u, best);
      }
      revealDecoys(side); observe();
    }
    function rallyRouted() {
      const rallied = new Set();
      for (const side of [0, 1]) for (const u of alive(side)) {
        if (!u.routed || !underCommand(u)) continue;
        u.rallyAt ??= battleBeat();
        if (battleBeat() - u.rallyAt < 2) continue;
        u.routed = false; u.morale = 35; u.rallyAt = null;
        rallied.add(u);
        dispatch((DATA.CULTURE_UNIT_NAME[G.fac(u.f).culture]?.[u.t] || U[u.t].name) + '一营收拢', u.pos);
      }
      return rallied;
    }
    function changeWeather() {
      if (skyRandom() < .10) st.weather = chooseWeather(st.weather);
      if (skyRandom() < .10) st.wind = (st.wind + 1 + floor(skyRandom() * 7)) % 8;
      if (st.weather === 'rain' && st.fire.size) { st.fire.clear(); note('雨至，林火尽息'); }
      const spread = [], [dx, dy] = windVectors[st.wind];
      for (const [i, info] of st.fire) {
        const u = at(i);
        if (valid(u)) impact(u, u.hp * .08, info.source, 10);
        if (--info.left <= 0) st.fire.delete(i);
        for (const j of NBR[i]) {
          const dot = dx * (x(j) - x(i)) + dy * (y(j) - y(i)) * HEX_H;
          if (dot >= .50 && ['forest', 'grass'].includes(terrain[j]) && !st.fire.has(j) && skyRandom() < .40) spread.push([j, info.source]);
        }
      }
      for (const [i, source] of spread) st.fire.set(i, { left: 3, source });
      if (spread.length) dispatch('火借风势，漫入邻地', spread[0][0]);
    }
    function start() {
      if (st.started) return false;
      st.started = true;
      for (const u of st.units) if (u.pos >= 0) u.entered = true;
      arrive();
      phaseOrders(0);
      return !check();
    }
    function advance() {
      if (!st.started || st.over) return false;
      undo = null;
      if (st.phase === 0) { st.phase = 1; rallyRouted(); phaseOrders(1); return !check(); }
      if (city) {
        const holder = at(grid.hall), clear = holder?.side === 0 && !holder.wagon &&
          !NBR[grid.hall].some(i => at(i)?.side === 1 && !at(i).wagon);
        if (clear && st.hallSince?.unit === holder && st.hallSince.round < st.round) { finish('att', 'hall'); return false; }
        st.hallSince = clear ? { unit: holder, round: st.round } : null;
      }
      if (st.round >= st.maxR) { finish(city ? 'def' : 'none', 'supplies'); return false; }
      st.round++;
      st.phase = 0;
      for (const u of st.units) { u.done = false; u.moved = false; u.rideSpent = false; }
      st.decoys = st.decoys.filter(u => u.until >= st.round);
      for (const order of st.orders) order.used = 0;
      changeWeather();
      for (const [i, work] of st.ladders) if (work.ready === st.round &&
          (!able(work.builder) || work.builder.pos !== work.origin)) st.ladders.delete(i);
      for (const side of [0, 1]) {
        if (st.starving[side]) changeMorale(side, -4);
      }
      const rallied = rallyRouted();
      for (const side of [0, 1]) for (const u of alive(side)) if (!rallied.has(u) && terrain[u.pos] === 'village') unitMorale(u, 2);
      arrive();
      for (const u of st.units) if (u.pos >= 0) u.entered = true;
      phaseOrders(0);
      return !check();
    }
    function retreat(side) {
      if (!st.started || st.over) return false;
      finish(side ? 'att' : 'def', 'retreat');
      return true;
    }

    function caster(side) {
      return officers(side).filter(({ holder }) => holder.force === st.forces[side][0])
        .reduce((best, candidate) => !best || candidate.g.zhi > best.g.zhi ? candidate : best, null);
    }
    function lowWaterCells(i) {
      const entry = grid.riverInfo[i], band = entry && grid.riverBands.get(entry.id);
      if (!band) return [];
      const downstream = [...band.cells].filter(([, p]) => p.along > entry.along && p.along <= entry.along + 4).map(([p]) => p);
      return CELLS.filter(p => ['plain', 'grass', 'swamp'].includes(terrain[p]) && downstream.some(j => dist(p, j) <= 2));
    }
    function tacticTargets(side, id) {
      const spec = DATA.FIELD_STRATAGEMS[id], order = st.orders[side], source = caster(side);
      const list = new Map();
      if (!spec || !st.started || st.over || st.duel || st.phase !== side || !source || order.points < 1 ||
          order.used >= 2 || spec.once && order.once.has(id)) return list;
      const units = alive(side).filter(able);
      const near = (i, distance) => units.some(u => dist(u.pos, i) <= distance);
      if (id === 'rally') {
        const chief = st.forces[side][0].chief, holder = chief && st.forces[side][0].flags.get(chief);
        if (chief && inOffice(chief, holder?.force || st.forces[side][0])) {
          list.set(holder.pos, alive(side).filter(u => dist(u.pos, holder.pos) <= 3));
        }
        return list;
      }
      if (id === 'provoke') {
        for (const foe of foesSeen(side)) if (!foe.wagon && !foe.decoy && ['wall', 'pass'].includes(terrain[foe.pos])) list.set(foe.pos, [foe]);
        return list;
      }
      for (const i of CELLS) {
        const t = terrain[i];
        if (id === 'fire' && !['rain', 'snow'].includes(st.weather) && ['forest', 'grass'].includes(t) && !st.fire.has(i) && near(i, 3)) {
          list.set(i, [i]);
        } else if (id === 'flood' && grid.riverInfo[i] && !['ice', 'water'].includes(t) && near(i, 1)) {
          const cells = lowWaterCells(i);
          if (cells.length) list.set(i, cells);
        } else if (id === 'rocks' && ['pass', 'plain', 'road', 'grass'].includes(t)) {
          const high = units.find(u => height(terrain[u.pos]) && NBR[u.pos].includes(i));
          if (high) list.set(i, [i, ...NBR[high.pos].filter(j => j !== i && ['pass', 'plain', 'road', 'grass'].includes(terrain[j]))].slice(0, 3));
        } else if (id === 'feint' && !at(i) && openLand(t) && seesCell(side, i) && !st.decoys.some(u => u.pos === i)) {
          const next = NBR[i].find(j => !at(j) && openLand(terrain[j]) && seesCell(side, j) && !st.decoys.some(u => u.pos === j));
          if (next != null) list.set(i, [i, next]);
        } else if (id === 'bridge' && t === 'bridge' && near(i, 1)) list.set(i, [i]);
      }
      return list;
    }
    function tacticChance(side, id) {
      const source = caster(side);
      if (!source || !DATA.FIELD_STRATAGEMS[id]) return 0;
      const foe = st.forces[1 - side][0].chief;
      return clamp(DATA.FIELD_STRATAGEMS[id].base + (source.g.zhi - (foe?.zhi ?? 55)) / 200 +
        (G.hasSkill(source.g, '运筹') ? .10 : 0), .05, .95);
    }
    function cast(side, id, i) {
      const candidates = tacticTargets(side, id);
      if (i == null && id === 'rally') i = candidates.keys().next().value;
      const area = candidates.get(i), spec = DATA.FIELD_STRATAGEMS[id], order = st.orders[side];
      if (!area) return false;
      undo = null;
      const source = caster(side).holder;
      order.points--; order.used++; order.once.add(id);
      if (random() >= tacticChance(side, id)) {
        dispatch(spec.name + '未成，敌营有备', i);
        return true;
      }
      if (id === 'fire') st.fire.set(i, { left: 3, source });
      if (id === 'flood' || id === 'rocks') for (const j of area) {
        if (id === 'flood') { terrain[j] = 'swamp'; st.flooded.add(j); }
        const u = at(j);
        if (valid(u)) impact(u, u.hp * .15, source, id === 'flood' ? 15 : 0, id === 'flood');
      }
      if (id === 'feint') for (const pos of area) st.decoys.push({
        side, f: facs[side], pos, hp: 60, t: 'inf', decoy: true, seen: 0, until: st.round + 2,
      });
      if (id === 'provoke') area[0].provoked = st.round + 1;
      if (id === 'bridge') terrain[i] = 'river';
      if (id === 'rally') for (const u of area) unitMorale(u, 15);
      dispatch(spec.success, i);
      sightVersion++; observe(); check();
      return true;
    }
    function skills(side) {
      return officers(side).flatMap(({ g, holder }) => Object.entries(DATA.FIELD_SKILLS)
        .filter(([key]) => G.hasSkill(g, key))
        .map(([key, [name, text]]) => {
          const id = g.id + ':' + key, used = st.orders[side].skills.has(id);
          const available = st.started && !st.over && !st.duel && st.phase === side && !used;
          const gates = key === '攻城' && side === 0 && available ?
            Object.keys(st.gates).map(Number).filter(i => st.gates[i] > 0 && seesCell(side, i)) : [];
          const boats = key !== '水战' || alive(side).some(u => group(u.t) === 'navy');
          return { key, id, name, text, g, holder, used, gates,
            available: available && boats && (key !== '攻城' || gates.length > 0) };
        }));
    }
    function useSkill(side, id, target) {
      const skill = skills(side).find(s => s.id === id && s.available);
      if (!skill || skill.key === '攻城' && !skill.gates.includes(target)) return false;
      undo = null;
      const { key, holder, name } = skill;
      const troops = alive(side), near = troops.filter(u => dist(u.pos, holder.pos) <= 3);
      const modify = (units, effects, turns = 1) => {
        for (const u of units) u.effects.push({ ...effects, until: st.round + turns - 1 });
      };
      st.orders[side].skills.add(id);
      if (key === '撼山' || key === '大汗') {
        modify(troops, { att: .25, move: 1 });
        if (key === '大汗') modify(troops.filter(u => group(u.t) === 'cav'), { rideOn: 1 });
      } else if (key === '骁勇') {
        if (holder.done) holder.done = false;
        else holder.extraStrike = st.round;
      } else if (key === '铁骑') modify(near.filter(u => group(u.t) === 'cav'), { move: 2, zoc: 1 });
      else if (key === '神射') {
        for (const u of near) if (['bow', 'hbow'].includes(base(u.t))) {
          const foe = targets(u).find(v => !v.wagon);
          if (foe) strike(u, foe, true);
        }
      } else if (key === '坚守') modify(near, { def: .30 }, 2);
      else if (key === '守险') modify(near.filter(u => height(terrain[u.pos]) || terrain[u.pos] === 'pass'), { def: .40 }, 2);
      else if (key === '水战') {
        const boats = troops.filter(u => group(u.t) === 'navy');
        modify(troops.filter(u => boats.some(v => dist(v.pos, u.pos) <= 3)), { att: .30, def: .30 }, 2);
        modify(troops, { water: 1 }, 2);
      } else if (key === '攻城') damageWorks(target, st.gates[target] / 2);
      else if (key === '运筹') { st.orders[side].max++; st.orders[side].points++; }
      else if (key === '疾行') modify(near, { move: 2 });
      dispatch(skill.g.name + '施展' + name, target ?? (holder.pos >= 0 ? holder.pos : null));
      return true;
    }
    function duelTargets(u) {
      if (!st.started || st.over || st.duel || !able(u) || u.side !== st.phase || !flag(u)) return [];
      const g = flag(u);
      return NBR[u.pos].map(at).filter(v => able(v) && v.side !== u.side && flag(v) && !st.duels.has(pair(g, flag(v))));
    }
    const pair = (a, b) => Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id);
    function duelLine(duel, kind, a = duel.generals[0], b = duel.generals[1]) {
      const lines = DATA.FIELD_DUEL_LINES[kind];
      const start = (seed + 11 * a.id + 7 * b.id + duel.rounds.length) >>> 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[(start + i) % lines.length].replaceAll('{a}', a.name).replaceAll('{b}', b.name);
        if (duel.lines.has(line)) continue;
        duel.lines.add(line);
        return line;
      }
    }
    function challenge(u, v) {
      if (!duelTargets(u).includes(v)) return null;
      const a = flag(u), b = flag(v), boldness = (b.amb ?? 40) / 380 + (b.loyalty ?? 75) / 750;
      const contest = { units: [u, v], generals: [a, b], score: [0, 0], rounds: [], lines: new Set(), done: false };
      st.duels.add(pair(a, b)); st.duel = contest;
      if (!G.hasSkill(b, '骁勇') && random() >= clamp(.39 + (b.wu - a.wu) / 105 + boldness, .05, .92)) {
        changeMorale(v.side, -8);
        contest.conclusion = duelLine(contest, '拒战');
        dispatch(contest.conclusion, v.pos);
        contest.done = true;
        check();
      }
      return contest;
    }
    function duelRound(withdraw = false) {
      const duel = st.duel;
      if (!duel || duel.done) return false;
      if (withdraw) {
        duel.conclusion = duelLine(duel, '收兵');
        duel.done = true; return true;
      }
      const value = g => g.wu + (g.items || []).reduce((n, id) => n + (DATA.ITEMS[id]?.slot === 'mount' ? 2 * (DATA.ITEMS[id].mv || 0) : 0), 0);
      const rolls = duel.generals.map(g => value(g) + (random() - .5) * 36);
      const margin = abs(rolls[0] - rolls[1]);
      if (margin < 3) duel.rounds.push(duelLine(duel, '相持'));
      else {
        const win = Number(rolls[1] > rolls[0]);
        duel.score[win]++;
        duel.rounds.push(duelLine(duel, margin < 11 ? '小胜' : '大胜', duel.generals[win], duel.generals[1 - win]));
      }
      if (duel.rounds.length < 5 && Math.max(...duel.score) < 3) return true;
      duel.done = true;
      if (duel.score[0] === duel.score[1]) { duel.conclusion = duelLine(duel, '收兵'); return true; }
      const wi = Number(duel.score[1] > duel.score[0]), [winner, loser] = [duel.units[wi], duel.units[1 - wi]];
      const [a, b] = [duel.generals[wi], duel.generals[1 - wi]];
      changeMorale(winner.side, 15); changeMorale(loser.side, -20);
      const roll = random();
      let outcome = '负伤';
      if (roll < .05) {
        loser.force.lost.add(b);
        st.outcome.push({ id: b.id, killed: true }); outcome = '阵斩';
      } else if (roll < .15 && winner.f !== 'rebel') {
        loser.force.lost.add(b);
        st.outcome.push({ id: b.id, captor: winner.f, captorSide: winner.side }); outcome = '被擒';
      } else st.outcome.push({ id: b.id, wound: 2 + floor(random() * 3) });
      duel.conclusion = duelLine(duel, outcome, a, b);
      dispatch(duel.conclusion, loser.pos);
      check();
      return true;
    }
    function dismissDuel() {
      if (!st.duel?.done) return false;
      st.duel = null;
      return true;
    }

    const armyPower = units => units.reduce((n, u) => n + (u.wagon ? 0 : u.hp * (U[u.t].atk + U[u.t].def)), 0);
    function aiOrders(side, own, foes) {
      if (!foes.length || st.over) return;
      const openings = skills(side).filter(s => s.available);
      for (const s of openings) {
        const engaged = foes.some(v => dist(s.holder.pos, v.pos) <= 5);
        const charged = own.some(u => foes.some(v => dist(u.pos, v.pos) <= movement(u) + range(u)));
        if (s.key === '运筹' || s.key === '攻城' && s.gates.length || engaged ||
          charged && ['大汗', '撼山', '铁骑', '疾行'].includes(s.key)) {
          if (s.key === '神射' && !own.some(u => ['bow', 'hbow'].includes(base(u.t)) && dist(u.pos, s.holder.pos) <= 3 && targets(u).length)) continue;
          if (s.key === '骁勇' && !targets(s.holder).length) continue;
          useSkill(side, s.id, s.gates[0]);
        }
      }
      if (!caster(side) || !st.orders[side].points) return;
      for (let attempts = 0; attempts < 2 && !st.over; attempts++) {
        let best = null, rank = 0;
        for (const id of Object.keys(DATA.FIELD_STRATAGEMS)) for (const [i, cells] of tacticTargets(side, id)) {
          const foeCount = foes.filter(v => !v.wagon && cells.includes(v.pos)).length;
          const ownCount = own.filter(v => cells.includes(v.pos)).length;
          let value = 0;
          if (id === 'rally') value = cells.reduce((n, u) => n + (u.morale < 65 ? 2 : 0), 0) - 2;
          if (id === 'provoke') value = side ? 2 : 4;
          if (id === 'fire' || id === 'rocks' || id === 'flood') value = foeCount * 4 - ownCount * 6;
          if (id === 'bridge' && side && !ownCount) value = foes.some(v => dist(i, v.pos) <= 1) ? 4 : 0;
          if (id === 'feint' && !city && st.round < 5 && !st.decoys.some(u => u.side === side)) {
            value = foes.some(v => dist(v.pos, i) >= 2 && dist(v.pos, i) <= 4) ? 1 : 0;
          }
          value *= tacticChance(side, id);
          if (value > rank) { rank = value; best = [id, i]; }
        }
        if (!best) break;
        cast(side, ...best);
      }
    }
    function enemyBank(i, foes) {
      return FT[terrain[i]].crossing && foes.some(o => dist(o.pos, i) <= 2);
    }
    function holding(u) {
      if (u?.side !== 1 || !able(u)) return false;
      const attackers = st.units.filter(v => v.side === 0 && canSee(1, v));
      return armyPower(alive(1).filter(able)) < 1.5 * armyPower(attackers) || !attackers.length;
    }
    const closeSupport = u => [u, ...NBR[u.pos].map(at).filter(v => able(v) && v.side === u.side && !v.wagon)];
    function guardSortie(u, foes) {
      const legal = reach(u);
      const strength = armyPower(closeSupport(u));
      for (const i of NBR[u.pos]) {
        if (!legal.has(i) || enemyBank(i, foes)) continue;
        const foe = foes.find(v => !v.wagon && !v.decoy && dist(i, v.pos) <= range(u, i) &&
          strength >= armyPower(closeSupport(v)));
        if (!foe) continue;
        const home = u.pos;
        const cavalry = group(u.t) === 'cav';
        const exposed = FT[terrain[foe.pos]].crossing || closeSupport(foe).length === 1;
        if (!move(u, i) || !strike(u, foe)) return false;
        if (cavalry && exposed && !st.over && able(u) && !zoc(u, u.pos) &&
            !at(home) && moveCost(u, home) != null) position(u, home);
        observe();
        return true;
      }
      return false;
    }
    function aiPhase(side) {
      if (!st.started || st.over || side !== st.phase) return false;
      const own = alive(side).filter(able), known = foesSeen(side), enemyPower = armyPower(known);
      const attackOdds = enemyPower ? armyPower(own) / enemyPower : 1;
      if (attackOdds < 0.19 && st.round > 2 && (side === 0 || !city)) return retreat(side);
      const focus = new Map();
      const routes = new Map();
      const aggression = side === 0 || attackOdds >= 1.5;
      aiOrders(side, own, known);
      const routeFrom = (u, goal) => {
        if (goal == null || goal === u.pos) return u.pos;
        const key = group(u.t) + ':' + u.pos + ':' + goal;
        if (routes.has(key)) return routes.get(key);
        const route = path(u.pos, goal, i => {
          const t = terrain[i];
          if (i === goal) return 2;
          if (group(u.t) === 'cav' && ['forest', 'swamp'].includes(t)) return Infinity;
          const cost = moveCost(u, i);
          if (cost == null) return Infinity;
          const unit = at(i);
          return Math.round(cost * 2) + (unit && visibleTo(side, unit) ? 9 : 0);
        });
        const guide = route[Math.min(4, route.length - 1)] ?? goal;
        routes.set(key, guide);
        return guide;
      };
      const noise = (3 - G.S.difficulty) * 0.14;
      // 攻方通常令近兵先开路，山道狭窄时，两军都先以弓弩压阵。
      const rangedFirst = side || mountainField ? 1 : -1;
      const formLine = !side && openPlain;
      const order = u => formLine ? group(u.t) === 'cav' ? 0 : ranged(u.t) ? 1 : 2 :
        rangedFirst * Number(!ranged(u.t));
      for (const u of own.sort((a, b) => order(a) - order(b) || a.id - b.id)) {
        if (st.over) break;
        if (!able(u) || u.done) continue;
        const foes = foesSeen(side);
        const isCav = group(u.t) === 'cav', isBow = ranged(u.t) > 0 && !isCav;
        const canRaid = aggression || foes.some(o => FT[terrain[o.pos]].crossing && dist(o.pos, u.pos) <= 2);
        if (side && !canRaid && !targets(u).length && guardSortie(u, foes)) continue;
        const eligible = i => !(isCav && ['forest', 'swamp'].includes(terrain[i])) &&
          (i === u.pos || !enemyBank(i, foes));
        const gates = Object.keys(st.gates).map(Number).filter(i => st.gates[i] > 0 && side === 0);
        const structures = works();
        const ladderSite = ladderTargets(u).find(i => st.grid.hall != null && dist(i, st.grid.hall) <= 2);
        const objective = gates.length && city ? gates.reduce((a, b) => dist(u.pos, a) <= dist(u.pos, b) ? a : b) :
          city && !side ? grid.hall :
          (foes.reduce((best, o) => !best || dist(u.pos, o.pos) < dist(u.pos, best.pos) ? o : best, null)?.pos ?? CENTER);
        const guide = canRaid ? routeFrom(u, objective) : u.pos;
        const flagHolder = flag(u);
        if (!side && u.moved) u.lastAdvance = st.round;
        const mustAdvance = formLine && st.round - (u.lastAdvance ?? (u.force.arrival - 1)) > 2;
        const foot = formLine && !mustAdvance ? own.filter(v => v !== u && group(v.t) !== 'cav' && able(v)) : [];
        const front = foot.reduce((n, v) => Math.min(n, dist(v.pos, objective)), 40);
        let best = { i: u.pos, target: null, gate: null }, bestScore = -Infinity;
        for (const i of [u.pos, ...reach(u, false, true).keys()]) {
          if (!eligible(i) || side && city && !canRaid && !st.zones[1].includes(i)) continue;
          const t = terrain[i], m = FT[t].units[group(u.t)];
          const nearby = foes.reduce((n, o) => Math.min(n, dist(i, o.pos)), 99);
          const threats = foes.filter(o => !o.wagon && dist(i, o.pos) <= 2).length;
          const shield = flagHolder && threats ? threats * 1.2 : 0;
          const cover = (m.defense - 1) * (side ? mountainField ? 18 : 11 : 3) + (isBow && height(t) ? 1.6 : 0);
          const choke = t === 'pass' || t === 'road' && NBR[i].filter(p => terrain[p] === 'mountain').length >= 3;
          const wallHold = side && !canRaid ? (['wall', 'camp'].includes(t) ? 5 : 0) + (choke ? 4 : 0) : 0;
          const bankHold = side && !canRaid && NBR[i].some(p => terrain[p] === 'river') ? 1.5 : 0;
          const safety = isBow ? (nearby === 1 ? -5 : 0) : 0;
          const flank = isCav && canRaid ? own.filter(v => NBR[i].includes(v.pos)).length * -0.35 : 0;
          const toward = canRaid && objective != null ? -dist(i, guide) * 1.3 - dist(i, objective) * 0.25 :
            -dist(i, u.pos) * 0.9;
          const hall = !side && city && i === grid.hall ? 25 : 0;
          let formation = 0;
          if (foot.length) {
            const ahead = front - dist(i, objective);
            const support = foot.filter(v => dist(i, v.pos) <= 3).length;
            const exposed = support ? 0 : foes.filter(v => !v.wagon && dist(i, v.pos) <= range(v)).length;
            // 骑营先探两三格。步弓相援，孤营在敌阵射程外候后队跟上。
            formation = support * 2 - Math.max(0, ahead - (isCav ? 3 : 1)) * 2 - exposed * 6;
            if (st.round <= 2) formation += ahead * .8;
          }
          const score = formation + cover + wallHold + bankHold + safety + flank + toward + hall - shield + (noise ? noise * random() : 0);
          const bowR = range(u, i);
          let victim = null, hitScore = 0;
          const guard = side === 1 && (mountainField ? mountainCover(t) :
            st.zones[1].includes(i) && (city || roughField || riverField && !FT[t].crossing));
          if (i === u.pos || canRaid || guard) for (const foe of foes) {
            const distance = dist(i, foe.pos);
            if (distance > bowR) continue;
            const match = foe.wagon ? 0 : (distance === 1 ? COMBAT.closeMatches : COMBAT.matches)[COMBAT.index[u.t]][COMBAT.index[foe.t]];
            const priority = isCav && (foe.wagon || ['bow', 'siege'].includes(group(foe.t))) ? 3 : 0;
            const value = 8 + priority + (focus.get(foe) || 0) + (100 - foe.hp) * 0.065 +
              (FT[terrain[foe.pos]].crossing ? 2.5 : 0) + match * 1.6 - (distance === 1 && isBow ? 2 : 0);
            if (value > hitScore) { hitScore = value; victim = foe; }
          }
          const gate = !victim ? structures.find(g => gateable(u, g, i)) : null;
          const value = score + (victim ? hitScore : gate != null ? 7.5 : 0);
          if (value > bestScore) { best = { i, target: victim, gate }; bestScore = value; }
        }
        if (ladderSite != null && !best.target && best.gate == null && ladder(u, ladderSite)) {
          if (!side) u.lastAdvance = st.round;
          continue;
        }
        if (mustAdvance && best.i === u.pos && !best.target && best.gate == null) {
          const goals = [...reach(u).keys()].filter(eligible);
          best.i = goals.reduce((first, i) => first == null || dist(i, guide) < dist(first, guide) ? i : first, null) ?? u.pos;
        }
        if (best.i !== u.pos && !move(u, best.i)) continue;
        if (best.target) {
          strike(u, best.target);
          focus.set(best.target, 1.5);
        } else if (best.gate != null) strikeGate(u, best.gate);
        if (u.extraStrike == null && !u.done) {
          const foe = targets(u).find(v => !v.wagon);
          if (foe && best.target) strike(u, foe);
        }
        if (u.done && effect(u, 'rideOn')) {
          const moves = [...reach(u).keys()];
          const next = moves.reduce((j, i) => dist(i, objective) < dist(j, objective) ? i : j, u.pos);
          if (next !== u.pos) move(u, next);
        }
        if (!side && (u.moved || u.done)) u.lastAdvance = st.round;
      }
      return true;
    }
    function auto() {
      if (!st.started) start();
      while (!st.over) {
        aiPhase(st.phase);
        advance();
      }
      return st.result;
    }
    return Object.assign(st, { at, alive, deploy, place, flag, assignFlag, marker, moveCost, range, reach, threat,
      movePoints, movement, targets, gateable, works, move, strike, strikeGate, start, advance, retreat, aiPhase, auto,
      recordActions, previewStrike, canUndo, undoMove, holding, wait, history,
      onField: valid, visibleTo, seesCell, tacticTargets, tacticChance, cast, skills, useSkill, duelTargets, challenge, duelRound, dismissDuel,
      ladderTargets, ladder });
  }

  return { COLS, ROWS, CELLS, CENTER, NBR, cell, x, y, dist, directions, direction,
    map, connected, preparedBriefs, summary, summaryGrid, canCommand, candidates, calls, create, rng, forms };
})();
