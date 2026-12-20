const floor = 188;
const catX = 54;
const ink = '#21182f';
const cream = '#fff4dc';
const pink = '#ff4269';
const gold = '#ffd681';
const digits = n => String(n).padStart(5, '0');

const cat = [
  '          ##     ## ',
  '          #W#   #W# ',
  '          #WP###PW# ',
  '          #WWWWWWW# ',
  '         #WWW#WWW#W#',
  '         #WWW#WWW#W#',
  '          #PWWWWWW# ',
  '     #####W#######  ',
  '   ##WWWWWWRRRRR#   ',
  '  #WWWWWWWWWWGW#    ',
  '  #WWWWWWWWWWWW#    ',
  '   #WWWWWWWWWW#     ',
  '    ##########      ',
];
const fish = [
  '  ####  #',
  ' #######G',
  '##B#####G',
  ' #######G',
  '  ####  #',
];

function renderer(ctx) {
  const { canvas } = ctx;
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function sprite(rows, x, y, palette) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== ' ') rect(x + i * 2, y + j * 2, 2, 2, palette[row[i]]);
      }
    });
  }

  function skyline(distance) {
    const width = canvas.width;
    const sky = ctx.createLinearGradient(0, 0, 0, floor);
    sky.addColorStop(0, '#282049');
    sky.addColorStop(.49, '#98568b');
    sky.addColorStop(.84, '#ff916f');
    sky.addColorStop(1, '#ffd499');
    rect(0, 0, width, floor, sky);
    for (let i = 0; i < 55; i++) {
      const x = (i * 173 + 31) % width;
      const y = (i * i * 17 + 11) % 85;
      rect(x, y, 1, 1, cream);
      if (i % 9 === 0) {
        rect(x - 1, y, 3, 1, '#ffa7ac');
        rect(x, y - 2, 1, 5, cream);
      }
    }
    for (let y = -31; y <= 31; y++) {
      const half = Math.round(Math.sqrt(31 * 31 - y * y));
      if (y < 0 || y % 6 !== 0) rect(width * .78 - half, 99 + y, 2 * half, 1, y < 0 ? '#ffe5a2' : '#ffba84');
    }
    for (let i = 0; i < 8; i++) {
      const x = (i * 293 - distance * .04 % 800 + 800) % 800 - 100;
      const y = 48 + i * 37 % 74;
      rect(x, y, 82, 2, '#ffb5ae66');
      rect(x + 17, y - 3, 34, 3, '#ffb5ae66');
      rect(x + 68, y + 4, 40, 1, '#ffb5ae66');
    }
    // Tile each skyline in world coordinates so buildings never pop on resize.
    for (const near of [false, true]) {
      const step = near ? 37 : 23;
      const scroll = distance * (near ? .34 : .13);
      for (let i = Math.floor(scroll / step); i * step - scroll < width; i++) {
        const x = i * step - scroll;
        const roof = (near ? 129 : 102) + (i * 37 + i * i * 13) % 47;
        const shade = near ? '#392449' : '#744577';
        rect(x, roof, step + 1, floor - roof, shade);
        rect(x + 4, roof - 4, 11, 5, shade);
        if (i % 4 === 1) {
          rect(x + 9, roof - 24, 2, 23, shade);
          rect(x + 9, roof - 25, 2, 2, '#ff6789');
          rect(x + 3, roof - 14, 14, 1, shade);
        }
        for (let j = 0; j < 12; j++) {
          if ((i * 7 + j * 13) % 5 < 2) {
            rect(x + 4 + j % 3 * 6, roof + 5 + Math.floor(j / 3) * 8, 3, 4, near ? '#fbad86' : '#bb7794');
          }
        }
      }
    }
    rect(0, floor, width, 36, ink);
    rect(0, floor, width, 2, '#ffa496');
    rect(0, floor + 3, width, 3, '#884968');
    for (let x = -(distance % 48); x < width; x += 48) {
      rect(x, floor + 2, 2, 7, ink);
      rect(x + 13, floor + 14, 24, 2, '#402642');
      rect(x + 3, floor + 23, 16, 2, '#402642');
    }
  }

  function drawCat(height, stride, crashed) {
    const x = catX;
    const y = floor - 32 - Math.round(height);
    const jump = height > 0;
    rect(x + 4, floor - 2, 29, 2, '#160b2988');
    const swing = jump ? 4 : Math.round(Math.sin(stride) * 4);
    for (const [offset, dx] of [[10,-swing],[26,swing]]) {
      rect(x + offset, y + 24, 6, 5, ink);
      rect(x + offset + dx, y + 27, 9, 5, ink);
      rect(x + offset + dx + 2, y + 28, 5, 2, cream);
    }
    for (let i = 0; i < 8; i++) {
      const ty = y + 18 - Math.round(i * 1.3 + Math.sin(stride * .5 + i * .55) * 2);
      rect(x + 4 - i * 2, ty, 6, 7, ink);
      rect(x + 5 - i * 2, ty + 2, 4, 3, cream);
    }
    sprite(cat, x, y, { '#':ink, W:cream, P:'#ff91a0', R:pink, G:gold });
    if (crashed) {
      rect(x + 25, y + 8, 4, 4, cream);
      rect(x + 33, y + 8, 4, 4, cream);
      rect(x + 25, y + 10, 4, 2, ink);
      rect(x + 33, y + 10, 4, 2, ink);
    }
  }

  function box(x, height) {
    const top = floor - height;
    rect(x, top, 26, height, ink);
    rect(x + 2, top + 2, 22, height - 4, '#cf7253');
    rect(x + 2, top + 2, 22, 6, '#ffb477');
    rect(x + 10, top + 2, 6, 9, gold);
    rect(x + 16, floor - 9, 6, 5, cream);
    rect(x + 17, floor - 7, 4, 1, ink);
  }

  return ({distance, obstacles, height, state}) => {
    skyline(distance);
    if (state === 'ready') {
      const x = canvas.width * .65;
      box(x, 24);
      sprite(fish, x + 4, floor - 86, {'#':gold, G:'#ff955c', B:ink});
    }
    for (const item of obstacles) {
      box(item.x, item.height);
      if (item.caught) {
        if (item.x > catX - 33) {
          ctx.fillStyle = gold;
          ctx.font = 'bold 13px monospace';
          ctx.fillText('+25', catX + 16, 85 + (item.x - catX) * .35);
        }
      } else {
        sprite(fish, item.x + 4, floor - 86, {'#':gold, G:'#ff955c', B:ink});
      }
    }
    drawCat(height, distance / 11, state === 'over');
  };
}

class NyanRun extends HTMLElement {
  connectedCallback() {
    const screen = this.querySelector('.screen');
    const canvas = this.querySelector('.game');
    const draw = renderer(canvas.getContext('2d'));
    const prompt = this.querySelector('.prompt');
    const scoreText = this.querySelector('#score');
    const bestText = this.querySelector('#best');
    const pause = this.querySelector('.pause');
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    const recordKey = 'nyan.run.best';
    let best = 0;
    try { best = Number(localStorage.getItem(recordKey)) || 0; } catch {}
    bestText.textContent = digits(best);

    const game = {state:'ready', distance:0, height:0, obstacles:[], bonus:0};
    let velocity = 0, previous = 0, frame, retryAt = 0;
    const score = () => Math.floor(game.distance / 10) + game.bonus;
    function change(state) {
      game.state = state;
      pause.disabled = state === 'ready' || state === 'over';
      pause.textContent = state === 'paused' ? 'RESUME [P]' : 'PAUSE [P]';
      prompt.hidden = state === 'running';
      prompt.textContent = {paused:'PAUSED - TAP OR PRESS P', over:'GAME OVER'}[state] || '';
      cancelAnimationFrame(frame);
      previous = 0;
      if (state === 'running') frame = requestAnimationFrame(tick);
      draw(game);
    }
    function jump() {
      if (game.state === 'paused') return change('running');
      if (game.state === 'over' && performance.now() < retryAt) return;
      if (game.state !== 'running') {
        Object.assign(game, {distance:0, height:0, bonus:0, obstacles:[]});
        scoreText.textContent = digits(0);
        change('running');
      }
      if (!game.height) velocity = 380;
    }
    function tick(now) {
      const dt = previous ? Math.min((now - previous) / 1000, .04) : 0;
      previous = now;
      const speed = Math.min(190 + game.distance * .013, 355, canvas.width * .76);
      const dx = speed * dt;
      game.distance += dx;
      // A jump lasts 0.8 seconds and peaks 76 pixels above the roof.
      game.height = Math.max(0, game.height + velocity * dt - 475 * dt * dt);
      velocity -= 950 * dt;
      if (game.height === 0 && velocity < 0) velocity = 0;
      const last = game.obstacles.at(-1);
      if (!last || last.x + last.gap < canvas.width) {
        game.obstacles.push({
          x: last ? canvas.width + 10 : Math.max(canvas.width, catX + 300),
          height: Math.random() < .45 ? 34 : 24,
          gap: speed * (1.2 + Math.random() * .65), caught:false
        });
      }
      let hit = false;
      for (const item of game.obstacles) {
        item.x -= dx;
        const overlap = item.x < catX + 34 && item.x + 26 > catX + 7;
        if (overlap && game.height < item.height - 3) hit = true;
        if (overlap && game.height >= 51 && !item.caught) {
          item.caught = true;
          game.bonus += 25;
        }
      }
      if (game.obstacles[0].x < -32) game.obstacles.shift();
      scoreText.textContent = digits(score());
      if (hit) {
        retryAt = now + 350;
        if (score() > best) {
          best = score();
          bestText.textContent = digits(best);
          try { localStorage.setItem(recordKey, String(best)); } catch {}
        }
        return change('over');
      }
      draw(game);
      frame = requestAnimationFrame(tick);
    }
    const togglePause = () => {
      if (game.state === 'running') change('paused');
      else if (game.state === 'paused') change('running');
    };
    screen.addEventListener('click', jump, { signal });
    pause.addEventListener('click', () => { togglePause(); screen.focus({preventScroll:true}); }, { signal });
    document.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('a,button:not(.screen),input')) return;
      if (event.defaultPrevented || event.isComposing || this.closest('[inert]')) return;
      const starting = game.state === 'ready' || game.state === 'over';
      const playKey = event.key.length === 1 || ['Enter','ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(event.key);
      if (starting ? !playKey : !['Space','ArrowUp','KeyP'].includes(event.code)) return;
      event.preventDefault();
      if (!event.repeat) !starting && event.code === 'KeyP' ? togglePause() : jump();
    }, { signal });
    const autoPause = () => {
      if (game.state === 'running' && (document.hidden || this.closest('[inert]'))) change('paused');
    };
    document.addEventListener('visibilitychange', autoPause, { signal });
    const sidebar = new MutationObserver(autoPause);
    sidebar.observe(this.closest('#page-content'), {attributes:true,attributeFilter:['inert']});
    const resize = new ResizeObserver(() => {
      canvas.width = Math.max(320, Math.min(640, Math.round(screen.clientWidth / 1.45)));
      draw(game);
    });
    resize.observe(screen);
    signal.addEventListener('abort', () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      sidebar.disconnect();
    });
  }

  disconnectedCallback() {
    this.controller.abort();
  }
}
if (!customElements.get('nyan-run')) customElements.define('nyan-run', NyanRun);
