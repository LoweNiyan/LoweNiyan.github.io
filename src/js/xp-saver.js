import { reducedMotion } from './preferences';

const { sin, cos, PI, random } = Math;
const tau = PI * 2;
const pick = list => list[Math.floor(random() * list.length)];

function pipes(ctx, w, h) {
  const unit = Math.min(w, h) / 13;
  const radius = unit * .32;
  const colors = [4, 120, 226, 48, 185, 300];
  const occupied = new Set();
  const segments = [];
  const directions = [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]];
  const add = (p, d) => p.map((v, i) => v + d[i]);
  // Orthographic projection with a small tilt to expose the depth runs.
  const project = ([x,y,z]) => [w/2 + unit*(.94*x + .342*z), h/2 + unit*(.077*x + .974*y - .212*z)];
  const depth = ([x,y,z]) => .916*z - .333*x + .225*y;
  function free(p) {
    const [x,y] = project(p);
    return Math.abs(p[2]) <= 4 && x > radius && x < w-radius && y > radius && y < h-radius && !occupied.has(p.join());
  }

  function extend(pipe) {
    let { point, dir, hue } = pipe;
    if (!point || !free(add(point, dir)) || random() < .29) {
      dir = point && pick(directions.filter(d => free(add(point, d))));
      if (!dir) {
        for (let i = 0; i < 60; i++) {
          point = [Math.round((random()-.5)*w/unit), Math.round((random()-.5)*h/unit), Math.round(random()*8)-4];
          if (free(point) && (dir = pick(directions.filter(d => free(add(point,d)))))) break;
        }
        if (!dir) return;
        occupied.add(point.join());
        hue = pick(colors);
      }
    }
    const end = add(point, dir);
    occupied.add(end.join());
    const last = pipe.last;
    if (last && pipe.dir === dir && last.end === point && last.length < 3) {
      last.end = end;
      last.length++;
    } else {
      pipe.last = { start: point, end, hue, length: 1, joint: !last || pipe.dir !== dir };
      segments.push(pipe.last);
    }
    Object.assign(pipe, { point: end, dir, hue });
  }

  function draw({ start, end, hue, joint, length }, fraction) {
    const [x,y] = project(start);
    const [u,v] = project(end);
    const dx = u-x, dy = v-y;
    const size = Math.hypot(dx,dy);
    const r = radius;
    const color = light => 'hsl(' + hue + ' 96% ' + light + '%)';
    const nx = -dy/size, ny = dx/size;
    const side = nx + ny*1.4 > 0 ? r : -r;
    const g = ctx.createLinearGradient(x-nx*side,y-ny*side,x+nx*side,y+ny*side);
    for (const [stop,light] of [[0,22],[.2,53],[.28,93],[.37,55],[.63,36],[.9,10],[1,26]]) {
      g.addColorStop(stop, color(light));
    }
    function ball(a,b,r) {
      const shine = ctx.createRadialGradient(a-r*.32,b-r*.42,0,a,b,r);
      shine.addColorStop(0,'white');
      shine.addColorStop(.22,color(60));
      shine.addColorStop(.85,color(13));
      shine.addColorStop(1,color(30));
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.arc(a,b,r,0,tau);
      ctx.fill();
    }
    const progress = 1-(1-fraction)/length;
    const a = x+dx*progress, b = y+dy*progress;
    const toward = depth(end) > depth(start);
    if (!toward) ball(a,b,r);
    ctx.strokeStyle = g;
    ctx.lineWidth = 2*r;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(a,b);
    ctx.stroke();
    if (toward) ball(a,b,r);
    if (joint) ball(x,y,r*1.22);
  }

  const streams = colors.slice(0,4).map((hue,i) => {
    const point = [i%2 ? 3 : -3, i<2 ? -3 : 3, 0];
    occupied.add(point.join());
    return { point, dir: directions[i], hue };
  });
  let step = 0;
  return t => {
    const tick = t*3 + 14;
    while (step <= tick) {
      streams.forEach(extend);
      step++;
    }
    const growing = new Set(streams.map(p => p.last));
    segments.sort((a,b) => depth(a.start)+depth(a.end)-depth(b.start)-depth(b.end));
    for (const s of segments) draw(s, growing.has(s) ? tick%1 : 1);
  };
}

function mystify(ctx,w,h) {
  const bounce = x => 1 - Math.abs(x%2-1);
  const shapes = [0,1].map(() => Array.from({ length: 4 }, () =>
    [random()*2, random()*2, .15+random()*.27, .2+random()*.34]));
  ctx.lineWidth = 1.4;
  return t => {
    shapes.forEach((points,k) => {
      for (let j = 20; j >= 0; j--) {
        const time = t+2-j*.034;
        ctx.strokeStyle = 'hsl('+(time*36+170*k)+' 100% '+(60-j*2.3)+'%)';
        ctx.beginPath();
        for (const [x,y,vx,vy] of points) ctx.lineTo(w*bounce(x+time*vx), h*bounce(y+time*vy));
        ctx.closePath();
        ctx.stroke();
      }
    });
  };
}

function stars(ctx,w,h) {
  const field = Array.from({ length: 1300 }, () => [random()-.5, random()-.5, random()]);
  ctx.translate(w/2,h/2);
  ctx.strokeStyle = 'white';
  return t => {
    for (const [x,y,phase] of field) {
      const z = 1-(phase+t*.32)%1;
      if (Math.abs(x)>z/2 || Math.abs(y)>z/2) continue;
      ctx.globalAlpha = 1-z*z;
      ctx.lineWidth = .6+2*(1-z)**3;
      ctx.beginPath();
      ctx.moveTo(x*w/z,y*h/z);
      ctx.lineTo(x*w/(z+.009),y*h/(z+.009));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };
}

// Deform the six faces of a cube, then light and depth-sort the facets.
function flower(ctx,w,h) {
  const scale = Math.min(w,h)*.175;
  return t => {
    const a = t*.68, b = t*.41;
    const faces = [];
    const cx = w/2+(w/2-scale*2.1)*sin(t*.49);
    const cy = h/2+(h/2-scale*2.1)*sin(t*.67);
    for (let face=0; face<6; face++) {
      const grid = [];
      for (let i=0; i<=16; i++) {
        grid[i] = [];
        for (let j=0; j<=16; j++) {
          const u = i/8-1, v = j/8-1;
          const bulge = (1-u*u)*(1-v*v)*(.18+.87*sin(t*1.4));
          const p = [u,v,(face%2 ? 1 : -1)*(1+bulge)];
          const x = p[face%3], y = p[(face+1)%3], z = p[(face+2)%3];
          const d = z*cos(a)-x*sin(a);
          grid[i][j] = [x*cos(a)+z*sin(a), y*cos(b)-d*sin(b), d*cos(b)+y*sin(b)];
          if (!i || !j) continue;
          const corners = [grid[i-1][j-1],grid[i][j-1],grid[i][j],grid[i-1][j]];
          const [l,m,n] = corners[1].map((q,k) => q-corners[0][k]);
          const [r,s,f] = corners[3].map((q,k) => q-corners[0][k]);
          const nx=m*f-n*s, ny=n*r-l*f, nz=l*s-m*r;
          if (nz*(face%2 ? 1 : -1) <= 0) continue;
          const light = Math.max(0,(nz-.5*nx-.65*ny)*Math.sign(nz)/Math.hypot(nx,ny,nz)/1.3);
          faces.push({ corners, depth: corners.reduce((sum,p) => sum+p[2],0), hue: face*60+t*12, light });
        }
      }
    }
    faces.sort((a,b) => a.depth-b.depth);
    for (const { corners,hue,light } of faces) {
      ctx.fillStyle = ctx.strokeStyle = 'hsl('+hue+' 95% '+(12+light*42+light**24*42)+'%)';
      ctx.beginPath();
      for (const [x,y] of corners) ctx.lineTo(cx+x*scale,cy+y*scale);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  };
}

const scenes = [
  ['三维管道', pipes],
  ['变幻线', mystify],
  ['星空飞行', stars],
  ['三维花盒', flower],
];

class XpSaver extends HTMLElement {
  connectedCallback() {
    this.events = new AbortController();
    const { signal } = this.events;
    const canvas = this.querySelector('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    const [name, create] = pick(scenes);
    canvas.setAttribute('aria-label', name);
    let time = 0, last = 0, draw;

    const render = () => {
      ctx.save();
      ctx.resetTransform();
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      draw(time);
    };
    const resize = () => {
      const scale = Math.min(1, 1280 / Math.max(innerWidth, innerHeight));
      canvas.width = Math.round(innerWidth * scale);
      canvas.height = Math.round(innerHeight * scale);
      draw = create(ctx, canvas.width, canvas.height);
      render();
    };
    const frame = now => {
      this.frame = requestAnimationFrame(frame);
      if (now - last < 1000 / 30 - 1) return;
      if (last) time += Math.min(.1, (now - last) / 1000);
      last = now;
      // Clear the crowded pipe network and start growing a new one.
      if (create === pipes && time >= 30) {
        time = 0;
        draw = create(ctx, canvas.width, canvas.height);
      }
      render();
    };
    const update = () => {
      cancelAnimationFrame(this.frame);
      last = 0;
      if (!reducedMotion() && !document.hidden) this.frame = requestAnimationFrame(frame);
    };
    document.addEventListener('visibilitychange', update, { signal });
    document.addEventListener('motionchange', update, { signal });
    window.addEventListener('resize', resize, { signal });
    resize();
    update();
  }

  disconnectedCallback() {
    this.events.abort();
    cancelAnimationFrame(this.frame);
  }
}

customElements.define('xp-saver', XpSaver);
