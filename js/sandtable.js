// 临阵沙盘。投影、贴图与拾取共用格心和顶面，绘制不读取战斗随机数。
var SANDTABLE = (function () {
  const R = 16, SQUASH = .92, HEX_W = Math.sqrt(3) * R, ROW_H = 1.5 * R * SQUASH;
  const W = Math.ceil(R * 3 + HEX_W * FIELD.COLS), H = Math.ceil(66 + ROW_H * (FIELD.ROWS - 1));
  const P = DATA.FIELD_SAND_PALETTE;
  const PAPER = '#f6f0df', INK = '#221e19';
  const x = i => 24 + HEX_W * FIELD.x(i), ground = i => 34 + ROW_H * FIELD.y(i);
  const vx = [0, HEX_W / 2, HEX_W / 2, 0, -HEX_W / 2, -HEX_W / 2];
  const vy = [-R, -R / 2, R / 2, R, R / 2, -R / 2].map(n => n * SQUASH);
  const edgeNeighbors = FIELD.CELLS.map(i => vx.map((a,k) => {
    const j=(k+1)%6, ex=x(i)+a+vx[j], ey=ground(i)+vy[k]+vy[j];
    return FIELD.NBR[i].find(n=>Math.abs(x(n)-ex)<.1 && Math.abs(ground(n)-ey)<.1);
  }));
  const links = new Set(['road', 'bridge', 'ford', 'ferry', 'pass', 'gate', 'hall', 'village']);
  const wetlands = new Set(['river', 'water', 'ford', 'ferry', 'bridge', 'ice']);
  const ornamented = new Set(['hill','mountain','pass','forest','swamp','river','water','ice','ford',
    'ferry','bridge','village','wall','gate','hall','camp']);
  const limit = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function shade(hex, factor) {
    const n = Number.parseInt(hex.slice(1), 16);
    return 'rgb(' + [n >> 16, (n >> 8) & 255, n & 255].map(k => Math.min(255, k * factor) | 0).join(',') + ')';
  }
  function poly(g, color, points) {
    g.beginPath(); g.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) g.lineTo(...points[i]);
    g.closePath(); g.fillStyle = color; g.fill();
  }
  function ellipse(g, color, x, y, rx, ry) {
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = color; g.fill();
  }
  function hex(g, x, y, factor = 1) {
    g.beginPath(); g.moveTo(x, y + vy[0] * factor);
    for (let j = 1; j < 6; j++) g.lineTo(x + vx[j] * factor, y + vy[j] * factor);
    g.closePath();
  }
  function stroke(g, color, n, points) {
    g.beginPath(); g.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) g.lineTo(...points[i]);
    g.strokeStyle = color; g.lineWidth = n; g.stroke();
  }
  function stamp(w, h, density, painter) {
    const c = canvas(w * density, h * density), g = c.getContext('2d');
    g.setTransform(density, 0, 0, density, 0, 0);
    painter(g);
    return { c, w, h };
  }
  const put = (g, image, x, y) => g.drawImage(image.c, x, y, image.w, image.h);

  function peak(g, x, y, s, snow) {
    ellipse(g, '#45382230', x + 3 * s, y + 4 * s, 9 * s, 2.5 * s);
    poly(g, '#c0ad83', [[x - 10*s,y+4*s], [x - 2*s,y-12*s], [x-3*s,y+4*s]]);
    poly(g, '#897657', [[x-3*s,y+4*s], [x-2*s,y-12*s], [x+10*s,y+4*s]]);
    poly(g, '#a18b63', [[x-2*s,y-12*s], [x+3*s,y-3*s], [x+1*s,y+4*s], [x-3*s,y+4*s]]);
    if (snow) poly(g, P.snow, [[x-2*s,y-12*s], [x-4.8*s,y-6.4*s], [x+2*s,y-6.7*s]]);
  }
  function tree(g, x, y, s, light) {
    ellipse(g, '#3440233b', x+2*s, y+.6*s, 3.8*s, 1.45*s);
    stroke(g, P.darkWood, .8*s, [[x,y], [x,y-5*s]]);
    for (const [tip, foot, wide] of [[-11,-3,2.3],[-8.2,-.8,3.4]]) {
      poly(g, light ? P.lightPine : '#627d49', [[x,y+tip*s], [x-wide*s,y+foot*s], [x,y+(foot+.4)*s]]);
      poly(g, P.pine, [[x,y+tip*s], [x+wide*s,y+foot*s], [x,y+(foot+.4)*s]]);
    }
  }
  function house(g, x, y, s, seal = false) {
    ellipse(g, '#52402932', x+2*s,y+2*s,6.3*s,2.3*s);
    g.fillStyle = P.plaster; g.fillRect(x-4*s,y-4*s,8*s,6*s);
    poly(g, '#c7b88f', [[x+4*s,y-4*s],[x+6*s,y-6*s],[x+6*s,y],[x+4*s,y+2*s]]);
    poly(g, P.clay, [[x-5.6*s,y-3.8*s],[x-1*s,y-9*s],[x+5.2*s,y-3.8*s]]);
    poly(g, '#a67551', [[x-1*s,y-9*s],[x+1.8*s,y-10*s],[x+7*s,y-5*s],[x+5.2*s,y-3.8*s]]);
    g.fillStyle = P.darkWood; g.fillRect(x-.9*s,y-1.5*s,1.8*s,3.5*s);
    if (seal) {
      g.fillStyle = '#9c3326';
      for (const n of [-3, 2]) g.fillRect(x+n*s,y-3.5*s,1*s,5.5*s);
      stroke(g, '#ab8155', .8*s, [[x-4.8*s,y-3.8*s],[x+4.8*s,y-3.8*s]]);
    }
  }
  function waves(g, variant, strong = false) {
    g.beginPath();
    for (let j = 0; j < (strong ? 3 : 2); j++) {
      const x = (j % 2 ? 0 : -7) + variant * .6, y = -5 + j * 4;
      g.moveTo(x, y); g.quadraticCurveTo(x+3,y-1.8,x+7,y-.15);
    }
    g.strokeStyle = '#eff5db78'; g.lineWidth = .65; g.stroke();
  }
  function hull(g, sail = P.plaster, s = 1) {
    g.save(); g.scale(s, s);
    ellipse(g, '#3e575956', 1, 3, 9.4, 2.1);
    poly(g, P.darkWood, [[-9,-.8],[-6,3],[5,3],[9,-1],[3,.5],[-5,.8]]);
    stroke(g, P.wood, 1, [[-7,0], [4,.6],[8,-.6]]);
    stroke(g, '#3b2b21', .85, [[-.9,1],[-.9,-10]]);
    poly(g, sail, [[-.5,-9],[.1,-2.2],[5.2,-2.3],[3.9,-6]]);
    stroke(g, '#e8dfb06a', .6, [[0,-3.3],[4.6,-3.6]]);
    g.restore();
  }
  function masonry(g, gate, vertical) {
    g.save();
    if (vertical) g.rotate(.39);
    const x = -13, y = -5;
    ellipse(g, '#35352d30', 2, 6, 13, 2.4);
    g.fillStyle = '#666e65'; g.fillRect(x,y,26,10);
    g.fillStyle = P.lightStone; g.fillRect(x,y-1.7,26,2);
    for (let n=-12; n<13; n+=5) {
      g.fillStyle = P.stone; g.fillRect(n,y-3.2,3,3.6);
      g.fillStyle = '#a8ad96'; g.fillRect(n,y-3.2,3,.75);
    }
    for (let row=0;row<3;row++) {
      stroke(g, '#414b454a', .55, [[x,y+row*3],[13,y+row*3]]);
      for (let n=x+3+row%2*2;n<13;n+=5) stroke(g,'#424c454a',.55,[[n,y+row*3],[n,y+row*3+2.7]]);
    }
    if (gate) {
      g.fillStyle = '#352b23';
      g.beginPath(); g.moveTo(-4.5,5); g.lineTo(-4.5,-.5); g.quadraticCurveTo(0,-7.8,4.5,-.5); g.lineTo(4.5,5); g.closePath(); g.fill();
      g.fillStyle = P.wood; g.fillRect(-3,0,6,4.75);
      stroke(g, '#483323', .6, [[0,-.5],[0,4.7]]);
      ellipse(g, '#c39a54', -1.2, 2, .35, .4); ellipse(g, '#c39a54', 1.2, 2, .35, .4);
    }
    g.restore();
  }
  function decor(g, t, variant, angle) {
    switch (t) {
      case 'mountain':
        peak(g, 5, 1.6, .65, false); peak(g, -2, 1.4, .88 + variant*.035, true); break;
      case 'pass':
        peak(g, -8, -1, .54, false); peak(g, 7, -2, .51, false); break;
      case 'hill': {
        const light = g.createLinearGradient(-4,-6,4,4);
        light.addColorStop(0,'#e4c891'); light.addColorStop(1,'#a58450');
        g.beginPath(); g.moveTo(-10,4); g.bezierCurveTo(-6,-.4,-6,-6,-.5,-6);
        g.bezierCurveTo(4,-5.5,7,-1,10,3); g.closePath(); g.fillStyle = light; g.fill();
        break;
      }
      case 'forest':
        for (const [i, spots] of [[0,[[-5,-2],[3.5,-3],[-.5,3]]],[1,[[-5.8,-2],[1.5,-3],[6,2],[-2,3]]],[2,[[-6,-2],[3,-4],[5.5,2],[-3,3],[.5,5]]],[3,[[-6,-2],[0,-3],[6,2],[-3,3]]]]) {
          if (variant === i) spots.forEach(([x,y], n) => tree(g,x,y,.57+((i+n)%3)*.17,n%2===0));
        }
        break;
      case 'swamp':
        ellipse(g, '#708c8247', 1, 2, 8, 4);
        for (let j=0;j<5;j++) {
          const x=-7+j*2.9, y=(j%2)*2;
          stroke(g, '#69764b', .68, [[x,y+4],[x+.6,y-1],[x+1.5,y-4]]);
          stroke(g, '#9a8958', .8, [[x+1.2,y-3],[x+1.55,y-5]]);
        }
        break;
      case 'ice':
        stroke(g, '#f1f5eabb', .8, [[-8,4],[-4,1],[-1,2],[3,-4],[9,-6]]);
        stroke(g, '#759b9b89', .5, [[-1,2],[2,5],[5,3]]); break;
      case 'ford':
      case 'ferry':
        waves(g,variant);
        for (let j=0;j<4;j++) ellipse(g, '#7f8065', -6+j*4.2, (j%2)*2, 1.45+(j%2)*.35, .85);
        if (t === 'ferry') {
          g.save(); g.rotate(angle); g.fillStyle = P.wood; g.fillRect(-2,-2,4,12);
          for (let j=0;j<5;j++) stroke(g, '#503924aa', .5, [[-2,-1+j*2],[2,-1+j*2]]);
          g.translate(5,-1); hull(g,P.plaster,.55); g.restore();
        }
        break;
      case 'bridge':
        waves(g,variant);
        g.save(); g.translate(0,-4); g.rotate(angle);
        g.fillStyle = P.darkWood; g.fillRect(-16,-3.55,32,8.4);
        g.fillStyle = P.wood; g.fillRect(-16,-4.1,32,7.4);
        for (let n=-14;n<16;n+=2.8) stroke(g, '#4b3223aa', .6, [[n,-3.8],[n,3.3]]);
        stroke(g, '#c08c61', .85, [[-16,-4],[16,-4]]);
        stroke(g, '#c08c61', .7, [[-16,3],[16,3]]);
        g.restore(); break;
      case 'water':
      case 'river': waves(g, variant, t === 'water'); break;
      case 'village':
        house(g,-4.4,-.9,.68); house(g,4.8,2,.78);
        if (variant===2) house(g,3,-5.4,.48);
        break;
      case 'hall':
        house(g,0,1,1.53,true); house(g,0,-5.5,.86,true);
        stroke(g,'#ddd0a4',1, [[-5,5.7],[5,5.7]]); break;
      case 'wall':
      case 'gate': masonry(g,t==='gate', angle>.2); break;
      case 'camp':
        g.save(); g.setLineDash([1.4,.6]); stroke(g,P.wood,1.3,[[-9,2],[-6,-5],[6,-5],[9,2],[4,5],[-3,5],[-9,2]]); g.restore();
        poly(g,'#b99a65',[[-4,2],[0,-4],[4,2]]); break;
    }
  }
  const TILE_BOX = { w: 42, h: 57, ax: 21, ay: 37 };
  function create(state) {
    const { grid, terrain } = state, rowCache = [], tiles = [];
    const tileArt = new Map();
    const renderDensity = 2, rowBox = 70, rowTop = 39;
    const directions = FIELD.CELLS.map(i => FIELD.NBR[i].filter(n => links.has(grid.terrain[n])));
    const distances = FIELD.CELLS.map(i => FIELD.dist(i, FIELD.CENTER));
    let showGrid = true, dirtyCount = 0, initial = false;

    function describe(i) {
      const t = terrain[i];
      const substrate = ['road','camp'].includes(t) ? grid.surface?.[i] : null;
      const original = DATA.FIELD_TERRAIN[substrate]?.sand;
      const base = original && !wetlands.has(substrate) ? original : DATA.FIELD_TERRAIN[t].sand;
      const variant = (GEO.hash(i, grid.tile, 41) * 4) | 0;
      const bump = base.lift === 0 ? (variant - 1.5) * .6 : 0;
      const lift = t === 'camp' ? Math.max(1, base.lift) : base.lift + bump;
      const access = t === 'wall' || t === 'gate' ? FIELD.NBR[i].find(j => ['wall','gate'].includes(terrain[j])) :
        (t === 'bridge' || t === 'ferry') ? directions[i][0] : undefined;
      const angle = access == null ? Math.PI/3 : Math.atan2(ground(access)-ground(i),x(access)-x(i));
      const key = [t,base.top,lift,variant,Math.round(angle*10),showGrid].join(':');
      return { t, variant, lift, angle, key, top: shade(base.top, 1 + (variant - 1.5) * .04) };
    }
    function masks(info) {
      if (tileArt.has(info.key)) return tileArt.get(info.key);
      const { t, variant, lift, top, angle } = info;
      const make = painter => stamp(TILE_BOX.w,TILE_BOX.h,3,g=>{g.translate(TILE_BOX.ax,TILE_BOX.ay); painter(g);});
      const face = (g, elevation) => {
        const height = 6 + elevation;
        for (let k=1;k<=3;k++) {
          const j=k+1;
          poly(g, shadeColor(top,k===2 ? .62 : .74),
            [[vx[k],vy[k]],[vx[j],vy[j]],[vx[j],vy[j]+height],[vx[k],vy[k]+height]]);
        }
        hex(g,0,0); g.fillStyle=top; g.fill();
        if (showGrid) { g.strokeStyle='#6b5f4f59'; g.lineWidth=.6; g.stroke(); }
        if (variant % 2 === 0) {
          stroke(g,'#f7e9bd3a',.55,[[vx[5]+.9,vy[5]+1],[0,vy[0]+1],[vx[1]-.9,vy[1]+1]]);
        }
      };
      const result = { full: make(g => { face(g,lift); decor(g,t,variant,angle); }),
        relief() { return this.reliefStamp ||= make(g=>face(g,lift)); },
        flat() { return this.flatStamp ||= make(g=>face(g,0)); },
        ornaments() { return this.decorStamp ||= make(g=>decor(g,t,variant,angle)); } };
      tileArt.set(info.key,result); return result;
    }
    function shadeColor(rgb, factor) {
      return rgb.replace(/\d+/g, v => (Number(v) * factor) | 0);
    }
    function paintTile(g,i) {
      const info=tiles[i], yy=ground(i)-info.lift, xx=x(i);
      put(g,masks(info).full,xx-TILE_BOX.ax,yy-TILE_BOX.ay);
      if (!links.has(info.t) || ['bridge','ferry','ford'].includes(info.t)) return;
      const adjacent=directions[i].filter(n=>links.has(terrain[n]));
      if (!adjacent.length) return;
      g.save(); hex(g,xx,yy,.993); g.clip();
      g.setLineDash([2.25,1.5]); g.beginPath();
      for (const n of adjacent) {
        g.moveTo(xx, yy);
        g.lineTo((xx+x(n))*.5,(yy+ground(n)-tiles[n].lift)*.5);
      }
      g.strokeStyle='#8f69389c'; g.lineWidth=1.35; g.stroke(); g.restore();
    }
    function rebuild(row, affected) {
      const layer = rowCache[row] ||= canvas(W*renderDensity,rowBox*renderDensity);
      const gy = ground(row*FIELD.COLS)-rowTop;
      const g=layer.getContext('2d');
      g.setTransform(renderDensity,0,0,renderDensity,0,-gy*renderDensity);
      if (!affected) g.clearRect(0,gy,W,rowBox);
      else {
        g.save(); g.beginPath();
        for (const i of affected) g.rect(x(i)-18,gy,36,rowBox);
        g.clip(); g.clearRect(0,gy,W,rowBox);
      }
      for(let i=row*FIELD.COLS;i<(row+1)*FIELD.COLS;i++) {
        if (!affected || affected.some(j=>Math.abs(i-j)<=1)) paintTile(g,i);
      }
      if (affected) g.restore();
    }
    function update(gridLines) {
      if (!initial || gridLines!==showGrid) {
        showGrid=gridLines; tileArt.clear();
        for (const i of FIELD.CELLS) tiles[i]=describe(i);
        for (let r=0;r<FIELD.ROWS;r++) rebuild(r);
        initial=true; dirtyCount=FIELD.CELLS.length;
        return true;
      }
      const changed=new Set();
      for (const i of FIELD.CELLS) if (terrain[i]!==tiles[i].t) {
        changed.add(i); FIELD.NBR[i].forEach(i=>changed.add(i));
      }
      if (!changed.size) return false;
      const rows=new Map();
      for (const i of changed) {
        tiles[i]=describe(i);
        const row=FIELD.y(i);
        if (!rows.has(row)) rows.set(row,[]);
        rows.get(row).push(i);
      }
      for (const [row, selected] of rows) rebuild(row,selected);
      dirtyCount=changed.size; return true;
    }
    function paintRow(g,row,left=0,right=W) {
      const w=right-left;
      if (w>0) g.drawImage(rowCache[row],left*renderDensity,0,w*renderDensity,rowBox*renderDensity,
        left,ground(row*FIELD.COLS)-rowTop,w,rowBox);
    }
    function miniature(g,w,h) {
      g.setTransform(w/W,0,0,h/H,0,0); g.fillStyle=P.tableEdge; g.fillRect(0,0,W,H);
      for(let r=0;r<FIELD.ROWS;r++) paintRow(g,r);
      g.setTransform(1,0,0,1,0,0);
    }
    const h = i => tiles[i]?.lift || 0;
    const y = i => ground(i)-h(i) - (terrain[i]==='bridge' ? 4 : terrain[i]==='ferry' ? 1 : 0);
    const surface = i => ground(i)-h(i);
    function at(wx,wy) {
      const rough=Math.floor((wy-34)/ROW_H);
      for(let row=Math.min(FIELD.ROWS-1,rough+2);row>=Math.max(0,rough-1);row--) {
        const col=Math.round((wx-24)/HEX_W-(row&1)*.5);
        if(col<0||col>=FIELD.COLS) continue;
        const i=FIELD.cell(col,row), d=Math.abs(wy-surface(i))/SQUASH;
        if(d<=R && Math.abs(wx-x(i))<=Math.min(HEX_W/2,(R-d)*Math.sqrt(3))) return i;
      }
      return -1;
    }
    function trace(g,i,inset=1) { hex(g,x(i),surface(i),inset); }
    function edge(g,i,area) {
      const xx=x(i), yy=surface(i);
      g.beginPath();
      for (let k=0;k<6;k++) {
        const j=edgeNeighbors[i][k], n=(k+1)%6;
        if (area.has(j) && Math.abs(h(i)-h(j))<1.2) continue;
        g.moveTo(xx+vx[k],yy+vy[k]);g.lineTo(xx+vx[n],yy+vy[n]);
      }
      g.stroke();
    }
    function covered(i, height) {
      const yy=y(i), xx=x(i);
      for (const j of FIELD.NBR[i]) if (FIELD.y(j)>FIELD.y(i)) {
        const t=terrain[j], overlap=Math.max(0,1-Math.abs(xx-x(j))/24);
        if (!overlap) continue;
        const ornament=t==='mountain' ? 10 : t==='wall' || t==='gate' ? 9 : t==='forest' ? 7 : 0;
        const top=surface(j)-vy[3]-ornament;
        if (Math.max(0, yy-top)*overlap>height*.38) return true;
      }
      return false;
    }
    function unfold(g,progress,rise) {
      for(const i of FIELD.CELLS) {
        const a=tiles[i], xx=x(i)-TILE_BOX.ax, yy=ground(i)-TILE_BOX.ay;
        const d=distances[i];
        if(!rise) {
          if (d > progress * 33 + 1) continue;
          g.globalAlpha=limit(progress*33+1-d);
          put(g,masks(a).flat(),xx,yy);
        } else {
          const p=limit((progress*700-d*20)/Math.max(120,700-d*20)), q=1-(1-p)**3;
          const y=yy-a.lift*q;
          const art=masks(a);
          if(q===0) put(g,art.flat(),xx,yy);
          else if(q===1) put(g,art.full,xx,y);
          else {
            put(g,art.relief(),xx,y);
            if(q>.66 && ornamented.has(a.t)) {
              g.globalAlpha=limit((q-.66)/.34);
              put(g,art.ornaments(),xx,y); g.globalAlpha=1;
            }
          }
        }
      }
      g.globalAlpha=1;
    }
    return { update, at, x, y, surface, paintRow, trace, edge, miniature, unfold, covered,
      rowTop: r=>ground(r*FIELD.COLS)-rowTop, rowBox, dirty: ()=>dirtyCount };
  }

  const models = {
    inf: ['步',5], bow: ['弓',5], cav: ['骑',3], hbow: ['射',3], hcav: ['甲',3],
    elite: ['背',5], fire: ['火',5], siege: ['砲',1], navy: ['舟',1], elephant: ['象',1],
    wagon: ['粮',1], decoy: ['旗',0],
  };
  const miniSlots = [[-7.2,-1.2],[0,-2.3],[7,-1.1],[-4,2.4],[3.8,2.7]];
  const mounts = [[-5.7,-2],[5,-2],[0,2.1]];
  const pieces = new Map(), figures = new Map(), bases = new Map(), formations = new Map();
  const kind = u => u.wagon ? 'wagon' : u.decoy ? 'decoy' : DATA.UNITS[u.t]?.group === 'elephant' ? 'elephant' : DATA.unitBase(u.t);
  const count = (u, hp=u.hp) => hp > 0 ? Math.max(1,Math.ceil(limit(hp/100)*models[kind(u)][1])) : 0;
  const factionColor = (f, gray) => gray ? '#746c59' : GAME.fac(f).color;
  const profile = f => DATA.FIELD_MODEL_CULTURES[GAME.fac(f).culture] || 'west';
  function head(g,x,y,helmet) {
    ellipse(g,'#dfb88d',x,y,1.65,1.8);
    if(helmet==='steppe') {
      poly(g,'#594331',[[x-2,y-.1],[x-.7,y-3.15],[x+.25,y-3.9],[x+1.9,y-1.3],[x+2.1,y+.2]]);
      stroke(g,'#dbb980',.6,[[x-1.7,y-.6],[x+1.7,y-.6]]);
      stroke(g,'#614a32',.85,[[x+.5,y+.4],[x+1.1,y+1.9]]);
    } else if(helmet==='west') {
      ellipse(g,'#b5aba0',x,y-1,1.8,1.75);
      stroke(g,'#525753',.85,[[x-1.75,y-.4],[x+1.65,y-.4]]);
      stroke(g,'#d7cbb7',.68,[[x+.6,y-2.3],[x+.85,y+.8]]);
    } else {
      ellipse(g,'#303532',x,y-1.25,1.9,1.13);
      stroke(g,'#5f543e',.72,[[x-2.4,y-.65],[x+2.4,y-.65]]);
      stroke(g,'#afa47a',.47,[[x-.8,y-2.05],[x-.1,y-2.85]]);
    }
  }
  function arch(g,x=3,y=-7) {
    g.beginPath(); g.arc(x,y,3.65,-1.12,1.12);g.strokeStyle='#543a24';g.lineWidth=.85;g.stroke();
    stroke(g,'#f0dcac',.38,[[x+1.6,y-3.3],[x+1.6,y+3.3]]);
  }
  function spear(g,x=3,y=0) {
    stroke(g,'#5a422c',.78,[[x,y],[x+.1,y-14.6]]);
    poly(g,'#d9dad1',[[x-1,y-13.4],[x+.1,y-17.3],[x+1.3,y-13.4]]);
  }
  function man(g,color,helmet,k) {
    stroke(g,'#382b22',1.15,[[-1.2,-3.5],[-1.4,-.2],[-2.3,0]]);
    stroke(g,'#3d3025',1.15,[[1.3,-3.5],[1.35,0],[2.15,0]]);
    poly(g,color,[[-2.25,-8.5],[1.65,-8.7],[2.7,-3.1],[-2.8,-2.95]]);
    poly(g,shade(color,1.26),[[-2.25,-8.5],[-.4,-8.6],[-.9,-3],[-2.8,-3]]);
    stroke(g,'#382a256e',.7,[[-2.4,-5.65],[2.2,-5.65]]);
    stroke(g,'#dab18a',.85,[[-1.8,-7.6],[-3.15,-5.35],[.95,-6.55]]);
    head(g,-.1,-10.2,helmet);
    if(k==='bow') arch(g,2.1,-7.1);
    else if(k==='fire') {
      stroke(g,'#805c34',1.2,[[-2,-5.85],[3,-7.1],[7.6,-8.3]]);
      stroke(g,'#3c403d',1,[[1,-6.7],[7.9,-8.35]]);
      g.beginPath(); g.moveTo(8,-8.6); g.bezierCurveTo(9,-7.9,9.8,-10.2,11,-9.9);
      g.strokeStyle='#ede4cbad'; g.lineWidth=.8; g.stroke();
    } else {
      spear(g,3.2,-.2);
      if(k==='elite') {
        for (const y of [-8,-6.9,-5.6]) stroke(g,'#eac98b',.5,[[-1.65,y],[1.45,y+.1]]);
        poly(g,color,[[3.2,-15],[7.4,-13.9],[3.2,-12.8]]);
      } else {
        ellipse(g,shade(color,.83),-2.6,-4.9,1.25,2.6);
        stroke(g,'#ddc58f',.55,[[-3,-5.9],[-2.2,-5.9],[-2.2,-4.4]]);
      }
    }
  }
  function horse(g,color,helmet,k) {
    const armor=k==='hcav', coat=armor ? '#524236' : '#80593d';
    for(const n of [-4.9,-2.6,2.4,4.6]) stroke(g,'#453225',.9,[[n,-4.7],[n+Math.sign(n)*.6,-.4]]);
    stroke(g,coat,1.3,[[-4.6,-5.3],[-7.6,-6.1],[-8.8,-3.7]]);
    ellipse(g,coat,-.1,-5.8,5.5,2.45);
    poly(g,coat,[[2.7,-6.3],[5.25,-9],[5.8,-10.1],[7.55,-8.7],[5.7,-5.25]]);
    stroke(g,'#d3ad74',.66,[[5.55,-8.35],[6.65,-7.45]]);
    if(armor) {
      poly(g,'#727468',[[5,-8.65],[4.9,-4.4],[-4.6,-3.4],[-5.4,-6.5],[-2.6,-7.7],[2.9,-6.7]]);
      for (const n of [-3,-.7,1.6,3.9]) stroke(g,'#bcc1ad',.47,[[n,-6.2],[n+.35,-4]]);
    }
    poly(g,color,[[-1.8,-11.05],[1.3,-11.45],[2.1,-6.25],[-2.1,-6.25]]);
    stroke(g,shade(color,1.35),.7,[[-1.2,-10.9],[-1.4,-7.1]]);
    head(g,-.35,-12.5,helmet);
    if(k==='hbow') arch(g,2.8,-9);
    else { g.save(); g.translate(4,-4); g.rotate(.58); spear(g,0); g.restore(); }
  }
  function machine(g,k,color,helmet) {
    switch(k) {
      case 'navy':
        hull(g,shade(color,1.48),1.22);
        for(const n of [-6,-3,1,5]) stroke(g,P.clay,.7,[[n,2.1],[n+2.5,6]]);
        break;
      case 'elephant':
        for(const n of [-5,-2,3,6]) stroke(g,'#515b5b',1.8,[[n,-4.3],[n+.15,0]]);
        ellipse(g,'#727e7c',-.85,-6,7.8,4.3);
        ellipse(g,'#909b90',4.1,-7,2.45,3.15);
        ellipse(g,'#69746d',6.65,-6.4,2.85,3);
        stroke(g,'#65716e',1.6,[[8,-6.3],[9.5,-3.2],[8.9,-.1],[9.95,.5]]);
        stroke(g,P.plaster,.75,[[8,-5.2],[10.4,-4.9]]);
        g.fillStyle=color;g.fillRect(-4.95,-9.9,5.7,5);
        g.fillStyle=P.wood;g.fillRect(-5,-13,6,2.6);head(g,-2,-13.8,helmet);
        break;
      case 'siege':
        ellipse(g,'#493720',-5,1,2.6,2.2); ellipse(g,'#493720',5,1,2.6,2.2);
        stroke(g,P.wood,1.8,[[-8,.7],[7,.7],[2.3,-9],[-3.5,.7],[3.9,.7]]);
        stroke(g,'#a17b4c',1.45,[[-6,-6],[2,-7.5],[8,-13]]);
        ellipse(g,'#7c7f68',-6,-6.7,2,1.35);
        stroke(g,'#c7b183',.7,[[1.9,-7.6],[2.45,-2.2],[-.8,-2.2],[2.5,-7.7]]);
        break;
      case 'wagon':
        ellipse(g,'#77644c',-6,-4,3.8,2.35); ellipse(g,'#65513b',-9,-4.9,1.9,1.65);
        stroke(g,'#47382a',1,[[-8,-3.5],[-8,.3],[-5,-3.4],[-4.7,.5]]);
        stroke(g,'#f1e2bf',.72,[[-10.5,-6.6],[-10,-5.65],[-8.8,-6.7]]);
        stroke(g,'#684d31',1,[[-6,-3.9],[3,-3.7]]);
        g.fillStyle=P.wood; g.fillRect(0,-5.8,10,5.1);
        for(const n of [2.1,5.2,8]) ellipse(g,'#c8a976',n,-6.1,1.9,1.65);
        for(const n of [2,8]) {
          ellipse(g,'#413027',n,1,2.1,1.9);
          ellipse(g,'#a18358',n,1,1.33,1.15);
        }
        break;
    }
  }
  function figure(u,gray) {
    const k=kind(u), helmet=profile(u.f), color=factionColor(u.f,gray), key=[k,helmet,color].join(':');
    if (!figures.has(key)) figures.set(key,stamp(30,25,3,g=>{
      g.translate(15,19);
      if(['cav','hbow','hcav'].includes(k)) horse(g,color,helmet,k);
      else if(['wagon','siege','navy','elephant'].includes(k)) machine(g,k,color,helmet);
      else man(g,color,helmet,k);
    }));
    return figures.get(key);
  }
  function pawn(u,knob,side) {
    const color=factionColor(u.f,side), key=[color,knob,u.decoy].join(':');
    if (!pieces.has(key)) pieces.set(key,stamp(33,23,3,g=>{
      g.translate(16.5,10);
      ellipse(g,'#3024184d',2.2,5.6,12.9,4.55);
      g.fillStyle='#67492e';g.fillRect(-11.8,-.8,23.6,4.2);
      ellipse(g,'#67492e',0,3.8,11.8,4.9);
      const grain=g.createLinearGradient(-10,-5,11,3.7);
      grain.addColorStop(0,'#eed8a5');grain.addColorStop(.56,'#d5b784');grain.addColorStop(1,'#b68754');
      ellipse(g,grain,0,-1,11.8,5.05);
      g.beginPath();g.ellipse(0,-1.2,9.1,3.6,0,0,Math.PI*2);g.strokeStyle=color;g.lineWidth=1.2;g.stroke();
      g.beginPath();g.ellipse(0,-1.1,10.8,4.5,0,Math.PI*1.02,Math.PI*1.61);
      g.strokeStyle='#f9e8b8cc';g.lineWidth=.7;g.stroke();
      g.save();g.translate(0,-1.1);g.scale(1,.54);label(g,knob,0,.25,12.5,color);g.restore();
    }));
    return pieces.get(key);
  }
  function footing(u,gray) {
    const color=factionColor(u.f,gray);
    if(!bases.has(color)) bases.set(color,stamp(34,19,3,g=>{
      g.translate(17,9);
      ellipse(g,'#342b214b',1.5,4.4,14.2,4.5);
      ellipse(g,shade(color,.74),0,2.15,13.3,5.75);
      const clay=g.createLinearGradient(-12,-3,12,4);
      clay.addColorStop(0,'#d1b789');clay.addColorStop(1,'#a58558');
      ellipse(g,clay,0,.4,13.3,5.46);
      g.beginPath();g.ellipse(0,.36,12.4,4.85,0,0,Math.PI*2);g.strokeStyle=color;g.lineWidth=.85;g.stroke();
    }));
    return bases.get(color);
  }
  function label(g,t,x,y,size,color) {
    g.font='bold '+size+'px "WenKai","Kaiti SC",serif';
    g.textBaseline='middle';g.textAlign='center';g.fillStyle=color;g.fillText(t,x,y);
  }
  function formation(u, gray, color, knob, n, slots) {
    const k = kind(u), key = [k, profile(u.f), color, knob, n].join(':');
    if (!formations.has(key)) {
      formations.set(key, stamp(48, 32, 3, g => {
        g.translate(24, 22);
        put(g, footing(u, gray), -17, -9);
        const art = figure(u, gray);
        for (let j = 0; j < n; j++) put(g, art, slots[j][0] - 15, slots[j][1] - 19);
        if (!u.wagon) {
          g.fillStyle = color; g.fillRect(-13.1, -4.75, 7.5, 7.25);
          label(g, knob, -9.35, -1, 6.8, PAPER);
        }
      }));
    }
    return formations.get(key);
  }
  function piece(g,u,x,y,options={}) {
    const { blend=1, selected=false, gray=false, moving=false, motion=0, guard=false,
      flag, glyph, lost, forceOutline=false, hp=u.hp }=options;
    const k=kind(u), color=factionColor(u.f,gray), knob=glyph || models[k][0];
    if(forceOutline) {
      g.beginPath();g.ellipse(x,y,12.8,6.1,0,0,Math.PI*2);
      g.strokeStyle='#fae3b1cb';g.lineWidth=1.4;g.setLineDash([2,1.75]);g.stroke();g.setLineDash([]);
      return;
    }
    const alpha=g.globalAlpha;
    if(u.decoy) {
      stroke(g,P.darkWood,1.25,[[x,y+3],[x,y-17]]);
      poly(g,color,[[x,y-17],[x+11,y-16],[x+8,y-12],[x+11,y-8],[x,y-8]]);
    } else {
      if(blend<1) {
        g.globalAlpha=alpha*(1-blend);
        if(u.wagon) {
          ellipse(g,'#342b214d',x+1,y+3,7.5,3);
          g.fillStyle=P.darkWood;g.fillRect(x-5,y-3,10,6);
          poly(g,'#af8759',[[x-5,y-3],[x-2,y-5],[x+7,y-5],[x+5,y-3]]);
          stroke(g,'#e4c794',.7,[[x-4,y-2],[x+4,y-2]]);
        } else put(g,pawn(u,models[k][0],gray),x-16.5,y-10);
      }
      if(blend>0) {
        g.globalAlpha=alpha*blend;
        const n=count(u,hp);
        const slots=models[k][1]===3 ? mounts : models[k][1]===1 ? [[0,0]] : miniSlots;
        if (!u.routed && !moving) put(g, formation(u, gray, color, knob, n, slots), x - 24, y - 22);
        else {
          put(g,footing(u,gray),x-17,y-9);
          const art=figure(u,gray);
          for(let j=0;j<n;j++) {
            let [dx,dy]=slots[j];
            if(u.routed) { dx*=1.27;dy+=(j%2?2:-.5); }
            const bob=moving ? Math.sin(motion*12+j*1.35)*.85 : 0;
            const xx=x+dx, yy=y+dy+bob;
            if(!u.routed) put(g,art,xx-15,yy-19);
            else {
              g.save();g.translate(xx,yy);g.rotate(j%2 ? .24 : -.29);
              put(g,art,-15,-19);g.restore();
            }
          }
          if(!u.wagon) {
            g.fillStyle=color;g.fillRect(x-13.1,y-4.75,7.5,7.25);
            label(g,knob,x-9.35,y-1,6.8,PAPER);
          }
        }
        if(lost) for(let j=n;j<Math.min(lost.before,slots.length);j++) {
          const [dx,dy]=slots[j];
          g.save();g.globalAlpha*=1-lost.progress;g.translate(x+dx+lost.progress*3,y+dy);
          g.rotate(lost.progress*(j%2?1.4:-1.4));put(g,figure(u,gray),-15,-19);g.restore();
        }
      }
    }
    g.globalAlpha=alpha;
    if(!u.decoy&&!u.wagon) {
      g.beginPath();g.ellipse(x,y+.7,13.2,5.6,0,0,Math.PI*2);g.lineWidth=u.routed?1.25:.85;
      g.strokeStyle=u.routed||u.morale<45?'#a8302a':'#554c3ab0';
      if(u.routed) g.setLineDash([2,1.5]);g.stroke();g.setLineDash([]);
    }
    if(selected||u.moved&&!u.done) {
      g.beginPath();g.ellipse(x,y+1,14.6,7.1,0,Math.PI,selected?Math.PI*3:Math.PI*2);
      g.strokeStyle=selected?'#f0c85c':'#4e4534';g.lineWidth=selected?1.8:1.1;g.stroke();
    }
    if(gray&&!u.wagon) stroke(g,INK,1.1,[[x+6.2,y+2.8],[x+8.6,y+4.8],[x+12.6,y-.25]]);
    if(guard) {
      g.fillStyle=PAPER;g.strokeStyle='#a8302a';g.lineWidth=.75;
      g.fillRect(x+6.7,y-13.9,9,8.8);g.strokeRect(x+6.7,y-13.9,9,8.8);
      label(g,'守',x+11.2,y-9.3,7.8,'#a8302a');
    }
    if(flag) {
      const fx=x+5.8, fy=y-22.5, first=/^(完颜|耶律|慕容|司马|诸葛|欧阳|宇文|独孤|长孙)/u.exec(flag.name)?.[0] || flag.name[0];
      stroke(g,P.darkWood,1.1,[[fx,y+1],[fx,fy]]);
      poly(g,color,[[fx,fy],[fx+13,fy+.5],[fx+10,fy+5.2],[fx+13,fy+10],[fx,fy+9.4]]);
      label(g,first,fx+5.3,fy+5.1,first.length>1?5.8:8.2,PAPER);
    }
  }

  function table(g,w,h) {
    const grain=g.createLinearGradient(0,0,w,h);
    grain.addColorStop(0,P.table); grain.addColorStop(1,P.tableEdge);
    g.fillStyle=grain; g.fillRect(0,0,w,h);
    g.strokeStyle='#c89f6937'; g.lineWidth=.75;
    g.beginPath();
    for(let y=7;y<h;y+=13) {g.moveTo(0,y);g.quadraticCurveTo(w*.66,y-3,w,y+4);}
    g.stroke();
  }

  // 过场用舆图现成画面推镜，结束后原大地图镜头仍在原位。
  function transition({ panel, tile, board, field, camera, roster, speed, leave, startSound, done }) {
    const source=document.getElementById('map'), recap=canvas(source.width,source.height);
    recap.getContext('2d').drawImage(source,0,0);
    const map={ x:RENDER.cam.x,y:RENDER.cam.y,z:RENDER.cam.z,w:innerWidth,h:innerHeight };
    const highlight=GEO.ring(tile,2);
    const fx=(RENDER.tx(tile)-map.x)*map.z, fy=(RENDER.ty(tile)-map.y)*map.z;
    const surface=canvas(1,1), g=surface.getContext('2d'), wood=canvas(1,1);
    surface.className='sand-transition';surface.setAttribute('aria-hidden','true');
    document.body.append(surface);panel.inert=true;
    const direction=leave?'leave':'enter';
    panel.dataset.sandTransition=direction;
    const start=performance.now(), ease=n=>1-(1-limit(n))**3;
    const part=(n,from,length)=>limit((n-from)/length);
    const dropSpan=100+Math.min(360,Math.max(0,roster.length-1)*22);
    const duration=speed ? (leave?900:1600+dropSpan)*speed : 150;
    const order=roster.slice().sort((a,b)=>FIELD.y(a.pos)-FIELD.y(b.pos));
    let raf=0, sound=false, frames=0, beginFrame=0, work=0, ended=false, bounds;
    let riseFrames=0, riseFirst=0, riseLast=0;

    function mapFocus(p,w,h) {
      const zoom=1+1.1*ease(p), x=(1-ease(p))*fx+ease(p)*w*.5, y=(1-ease(p))*fy+ease(p)*h*.5;
      const sx=w/map.w, sy=h/map.h, ox=x-fx*zoom*sx, oy=y-fy*zoom*sy;
      g.drawImage(recap,ox,oy,w*zoom,h*zoom);
      if(!p) return;
      const halo=new Path2D();halo.rect(0,0,w,h);
      for(const i of highlight) {
        const a=ox+(RENDER.tx(i)-map.x)*map.z*zoom*sx, b=oy+(RENDER.ty(i)-map.y)*map.z*zoom*sy;
        for(let k=0;k<6;k++) {
          const v=(k*60-90)*Math.PI/180;
          const xx=a+Math.cos(v)*20*map.z*zoom*sx, yy=b+Math.sin(v)*20*map.z*zoom*sy;
          if(k) halo.lineTo(xx,yy);else halo.moveTo(xx,yy);
        }
        halo.closePath();
      }
      g.fillStyle='rgba(46,34,23,'+(.62*ease(p))+')';g.fill(halo,'evenodd');
    }
    function sand(w,h,fill,heights,arrived) {
      g.save();
      const margin=w*(1-ease(fill))*.5, upper=h*(1-ease(fill))*.45;
      g.beginPath();g.rect(margin,upper,w-2*margin,h-2*upper);g.clip();
      g.drawImage(wood,0,0,w,h);
      const rect=bounds, dest=camera();
      const scale=Math.min(rect.width/W,rect.height/H)*.95;
      const k=leave?1-ease(arrived):arrived>=0?ease(arrived):0;
      const x=rect.x+(rect.width-W*scale)*.5, y=rect.y+(rect.height-H*scale)*.5;
      const z=scale+(dest.scale-scale)*k;
      g.transform(z,0,0,z,x+(rect.x+dest.x-x)*k,y+(rect.y+dest.y-y)*k);
      if(heights>=1) {
        let n=0;
        for(let r=0;r<FIELD.ROWS;r++) {
          board.paintRow(g,r);
          while(n<order.length && FIELD.y(order[n].pos)===r) {
            const u=order[n], delay=order.length>1?n/(order.length-1)*(dropSpan-100):0;
            const p=leave?limit(1-arrived*6):part(arrived*dropSpan,delay,100);
            if(p>0) {
              g.globalAlpha=p;
              piece(g,u,board.x(u.pos),board.y(u.pos)-(!leave?10*(1-ease(p)):0),
                { blend:z*HEX_W>=36?1:0, flag:u.flag });
              g.globalAlpha=1;
            }
            n++;
          }
        }
      } else board.unfold(g,heights<0?fill:heights,heights>=0);
      g.restore();
    }
    function clean() {
      if(ended) return false;
      ended=true;cancelAnimationFrame(raf);surface.remove();panel.inert=false;
      delete panel.dataset.sandTransition;
      window.removeEventListener('keydown',key,true);
      return true;
    }
    function finish(skipped=false) {
      if(!clean()) return;
      if(!leave&&!sound) startSound();
      const elapsed=performance.now()-start;
      panel.dispatchEvent(new CustomEvent('sandtable-transition',{ bubbles:true,
        detail:{ direction,skipped,elapsed,frames,fps:frames>1?(frames-1)*1000/Math.max(1,performance.now()-beginFrame):0,
          riseFps:riseFrames>1?(riseFrames-1)*1000/(riseLast-riseFirst):null,
          drawMs:frames?work/frames:0 }}));
      done();
    }
    function key(e) {
      if(e.ctrlKey || e.metaKey || e.altKey) return;
      // 阻止先前取得焦点的大地图按钮响应浏览器默认的回车或空格。
      e.preventDefault();
      e.stopImmediatePropagation();
      if(e.code==='Space'||e.key===' ') finish(true);
    }
    surface.addEventListener('click',()=>finish(true));
    window.addEventListener('keydown',key,true);
    function draw(now) {
      const stamp=performance.now(), elapsed=Math.max(0,now-start), w=innerWidth,h=innerHeight;
      if(!frames)beginFrame=now;
      const dpr=Math.min(devicePixelRatio,2);
      if(surface.width!==Math.ceil(w*dpr)||surface.height!==Math.ceil(h*dpr)) {
        surface.width=Math.ceil(w*dpr);surface.height=Math.ceil(h*dpr);
        wood.width=w;wood.height=h;
        table(wood.getContext('2d'),w,h);
        bounds=field.getBoundingClientRect();
      }
      g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
      if(!speed) {
        g.globalAlpha=leave?limit(elapsed/150):1-limit(elapsed/150);
        mapFocus(0,w,h);g.globalAlpha=1;
      } else {
        const t=elapsed/speed;
        if(leave) {
          const fall=part(t,135,425), fade=part(t,550,350);
          mapFocus(1-fade,w,h);
          if (fade<1) sand(w,h,1-fade,1-ease(fall),part(t,0,135));
        } else if(t<400) mapFocus(part(t,0,400),w,h);
        else if(t<900) {mapFocus(1,w,h);sand(w,h,part(t,400,500),-1,-1);}
        else {
          if(!sound) {sound=true;startSound();}
          if(t<1600) {
            if(!riseFrames) riseFirst=now;
            riseFrames++;riseLast=now;
          }
          sand(w,h,1,part(t,900,700),t>=1600?part(t,1600,dropSpan):-1);
        }
      }
      frames++;work+=performance.now()-stamp;
      if(elapsed>=duration) finish();else raf=requestAnimationFrame(draw);
    }
    raf=requestAnimationFrame(draw);
    return clean;
  }

  return { R,W,H,HEX_W,SQUASH,x,ground,create,piece,count,kind,table,canvas,transition };
})();
