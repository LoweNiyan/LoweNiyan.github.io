import http from 'node:http';
import { fork, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { build as bundle } from 'esbuild';
import { library, save, picture, upload, check, safe, hash, localDraft, saveColumn } from './content.mjs';
import { status, diff, change, build, syncPost, deletePost } from './git.mjs';

const host = '127.0.0.1:' + Number(process.env.ADMIN_PORT || 3000);
const url = 'http://' + host;
const open = process.argv.includes('--open');
const project = hash(fs.realpathSync.native(process.cwd()));
async function stopPrevious() {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) }).catch((err) => {
    if (err.cause?.code !== 'ECONNREFUSED') throw err;
  });
  if (!response) return;
  check(response.headers.get('x-nyan-project') === project, '端口已被其他服务占用，未停止该服务。');
  const token = (await response.text()).match(/name="token" content="([^"]+)"/)?.[1];
  check(token, '无法识别旧后台');
  const result = await fetch(url + '/api/shutdown', {
    method: 'POST',
    headers: { Origin: url, 'X-Admin': token },
    body: JSON.stringify({ project }),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  const data = await result.json();
  check(result.ok && data.stopped, data.error || '无法关闭旧后台');
  console.log('已关闭旧后台');
}
function launch() {
  console.log('nyan.work  /  ' + url);
  if (open) {
    spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' })
      .on('error', () => console.log('请在浏览器打开 ' + url))
      .unref();
  }
}
const token = randomUUID();
const js = (await bundle({ entryPoints: ['admin/app.js'], bundle: true, write: false, minify: true }))
  .outputFiles[0].contents;
const files = {
  '/': ['text/html; charset=utf-8', fs.readFileSync('admin/index.html', 'utf8').replace('__TOKEN__', token)],
  '/app.js': ['text/javascript', js],
  '/style.css': ['text/css', fs.readFileSync('admin/style.css')],
  '/pixel.otf': ['font/otf', fs.readFileSync('src/assets/fonts/TianChengBit-Regular.otf')],
  '/dos.ttf': ['font/ttf', fs.readFileSync('src/assets/fonts/Good Old DOS.ttf')],
};
async function reveal({ kind, file }) {
  check(process.platform === 'win32', '文件资源管理器仅支持 Windows');
  let target;
  switch (kind) {
    case 'project':
      target = '.';
      break;
    case 'images':
      target = safe('src/assets/img');
      break;
    case 'image':
      target = picture(file);
      break;
    case 'note':
      target = safe('src/content/notes.ts');
      break;
    case 'post':
      check(
        library().items.some((item) => item.kind === 'post' && item.id === file),
        '文章不存在',
      );
      target = safe('src/content/blog/' + file);
      break;
    case 'git':
      check(
        (await status()).files.some((item) => item.path === file),
        '文件状态已变化，请刷新',
      );
      target = file;
      while (!fs.existsSync(target)) target = path.dirname(target);
      if (target !== '.') safe(target);
      break;
    default:
      throw Error('未知文件类型');
  }
  const absolute = path.resolve(target);
  const args = fs.statSync(target).isDirectory() ? [absolute] : ['/select,', absolute];
  await new Promise((resolve, reject) => {
    const child = spawn(path.join(process.env.SystemRoot, 'explorer.exe'), args, { stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
  return {};
}
let preview;
let previewState = { state: 'stopped' };
function startPreview() {
  if (preview) return previewState;
  const child = fork(new URL('./preview.mjs', import.meta.url), [], {
    windowsHide: true,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  preview = child;
  previewState = { state: 'starting' };
  const timeout = setTimeout(() => {
    previewState = { state: 'failed', error: '启动超时，请检查后台终端' };
    child.kill();
  }, 90000);
  child.once('message', ({ port, error }) => {
    clearTimeout(timeout);
    if (preview !== child || previewState.state !== 'starting') return;
    previewState = error ? { state: 'failed', error } : { state: 'running', port };
  });
  child.on('error', (error) => {
    if (preview === child) previewState = { state: 'failed', error: error.message };
  });
  child.once('close', () => {
    clearTimeout(timeout);
    if (preview !== child) return;
    preview = null;
    if (previewState.state === 'failed') return;
    previewState =
      previewState.state === 'stopping'
        ? { state: 'stopped' }
        : { state: 'failed', error: '预览进程已退出，请检查后台终端' };
  });
  return previewState;
}
function stopPreview() {
  if (!preview || previewState.state === 'stopping') return previewState;
  const child = preview;
  const ready = previewState.state === 'running' && child.connected;
  previewState = { state: 'stopping' };
  if (ready) {
    child.send('stop');
    const timeout = setTimeout(() => {
      if (preview === child) child.kill();
    }, 3000);
    child.once('close', () => clearTimeout(timeout));
  } else child.kill();
  return previewState;
}
let busy = false;
let checkingRemote;
const api = {
  startPreview,
  stopPreview,
  previewStatus: () => previewState,
  shutdown: (data) => {
    check(data.project === project, '项目目录不匹配');
    stopPreview();
    server.close();
    return { stopped: true };
  },
  reveal,
  library,
  saveColumn,
  status: (data) => {
    if (!data.refresh) return status(data);
    checkingRemote ??= status({ refresh: true, history: true }).finally(() => {
      checkingRemote = null;
    });
    return checkingRemote;
  },
  diff,
  upload,
  syncPost,
  deletePost,
  views: async () => {
    const response = await fetch('https://nyan.work/api/views', { signal: AbortSignal.timeout(6000) });
    check(response.ok, '阅读量暂不可用');
    return response.json();
  },
  localDraft: (d) => localDraft(d),
  removeLocal: (d) => localDraft(d, true),
  save: (d) => save(d),
  remove: (d) => save(d, true),
  build: async () => ({ message: '构建通过', log: await build() }),
  commit: (d) => change('commit', d),
  push: (d) => change('push', d),
  publish: (d) => change('publish', d),
};
if (process.argv.includes('--restart')) await stopPrevious();
const server = http
  .createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    try {
      check(req.headers.host === host, 'Host 不匹配');
      const url = req.url;
      if (req.method === 'GET') {
        if (url === '/') res.setHeader('X-Nyan-Project', project);
        if (url.startsWith('/image/')) {
          const file = picture(decodeURIComponent(url.slice(7)));
          res.setHeader('Content-Type', 'image/' + file.split('.').pop().replace(/^jpg$/, 'jpeg'));
          return res.end(fs.readFileSync(file));
        }
        if (!Object.hasOwn(files, url)) return res.writeHead(404).end();
        res.setHeader('Content-Type', files[url][0]);
        return res.end(files[url][1]);
      }
      const key = url.slice(5);
      check(
        req.method === 'POST' &&
          url.startsWith('/api/') &&
          Object.hasOwn(api, key) &&
          req.headers.origin === 'http://' + host &&
          req.headers['x-admin'] === token,
        '访问被拒绝，请刷新页面',
      );
      const parts = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        check(size <= 16 * 1024 * 1024, '请求太大，图片请控制在 11 MB 内');
        parts.push(chunk);
      }
      check(!busy || key === 'previewStatus', '正在处理其他操作，请稍后重试');
      const exclusive = !['status', 'views', 'previewStatus'].includes(key);
      if (exclusive) busy = true;
      try {
        const result = await api[key](JSON.parse(Buffer.concat(parts).toString()));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } finally {
        if (exclusive) busy = false;
      }
    } catch (e) {
      res
        .writeHead(400, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: (e.stderr || e.stdout || e.message).slice(-3000) }));
    }
  })
  .on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error('端口已占用，请更换 ADMIN_PORT 或关闭占用端口的程序。');
    } else console.error(err.message);
    process.exitCode = 1;
  })
  .listen(Number(host.split(':')[1]), '127.0.0.1', launch);
