import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { article, check, hash, localDraft, save, columnFile, readColumn, picture } from './content.mjs';
import { marked } from 'marked';

const run = promisify(execFile);
const options = {
  windowsHide: true,
  timeout: 120000,
  maxBuffer: 8 * 1024 * 1024,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0' },
};
async function git(...args) {
  return (await run('git', ['-c', 'core.quotepath=false', ...args], options)).stdout;
}
const checked = new Map();
async function fetchBranch(upstream) {
  const ref = 'refs/heads/' + upstream.slice('origin/'.length);
  await run(
    'git',
    [
      '-c',
      'credential.interactive=false',
      'fetch',
      '--no-tags',
      '--no-recurse-submodules',
      '--no-write-fetch-head',
      'origin',
      ref + ':refs/remotes/' + upstream,
    ],
    { ...options, timeout: 15000 },
  );
  checked.set(upstream, Date.now());
}

export async function status({ history = false, refresh = false } = {}) {
  const fields = (await git('status', '--porcelain=v1', '-z', '--no-renames', '-uall'))
    .split('\0')
    .filter(Boolean);
  const files = fields.map((f) => ({ code: f.slice(0, 2), path: f.slice(3) }));
  const branch = (await git('branch', '--show-current')).trim();
  const upstream = branch
    ? (await git('for-each-ref', '--format=%(upstream:short)', 'refs/heads/' + branch)).trim()
    : '';
  let warning = '';
  if (refresh && upstream.startsWith('origin/')) {
    try {
      await fetchBranch(upstream);
    } catch (err) {
      warning = err.stderr?.includes("couldn't find remote ref")
        ? '云端分支不存在，请检查上游设置'
        : '云端刷新失败，请检查网络或 Git 凭据';
    }
  }
  const head = (await git('rev-parse', 'HEAD')).trim();
  const remote = upstream
    ? await git('rev-parse', '--verify', '--end-of-options', '@{upstream}^{commit}').then(
        (s) => s.trim(),
        () => '',
      )
    : '';
  const [behind, ahead] = remote
    ? (await git('rev-list', '--left-right', '--count', remote + '...' + head))
        .trim()
        .split(/\s+/)
        .map(Number)
    : [0, 0];
  const result = {
    files,
    head,
    branch,
    upstream,
    remote,
    behind,
    ahead,
    warning,
    checkedAt: checked.get(upstream),
  };
  if (history) {
    const tips = remote ? [head, remote] : [head];
    const raw = await git('log', '--topo-order', '-40', '--format=%H%x00%P%x00%as%x00%an%x00%s', ...tips);
    result.log = raw
      .trimEnd()
      .split('\n')
      .map((line) => {
        const [id, parents, date, author, subject] = line.split('\0');
        return { id, parents: parents.split(' ').filter(Boolean), date, author, subject };
      });
  }
  return result;
}
export async function diff({ file }) {
  const entry = (await status()).files.find((f) => f.path === file);
  check(entry, '文件状态已变化，请刷新');
  if (entry.code === '??') {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 512000) return '大文件或特殊文件，未预览';
    const text = fs.readFileSync(file, 'utf8');
    return text.includes('\0')
      ? '二进制文件'
      : text
          .split('\n')
          .map((s) => '+' + s)
          .join('\n');
  }
  return (
    (await git('diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', file)).slice(0, 512000) ||
    '工作区与 HEAD 一致，请检查暂存区'
  );
}
export async function build() {
  const { stdout } = await run(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], options);
  return stdout.slice(-1500);
}
function canPush(s) {
  check(
    s.branch === 'main' && s.upstream === 'origin/main' && s.remote && !s.behind,
    '只支持推送未落后的 main → origin/main，请先在终端检查分支',
  );
}
export async function change(action, d) {
  const s = await status();
  check(s.head === d.head && s.branch === d.branch, '分支或提交已变化，请刷新');
  if (action !== 'commit') canPush(s);
  if (action !== 'push') {
    check(d.message.trim() && d.paths.length, '请选择文件并填写提交说明');
    for (const p of d.paths) {
      const f = s.files.find((f) => f.path === p);
      check(
        f && ['??', ' M', ' D', 'M ', 'A ', 'D '].includes(f.code),
        '文件状态已变化、部分暂存或冲突，请检查 ' + p,
      );
    }
    if (action === 'publish') {
      const snapshot = () =>
        d.paths.map((p) => (fs.existsSync(p) ? hash(fs.readFileSync(p)) : null)).join(',');
      const before = snapshot();
      await build();
      check(
        before === snapshot() && (await status()).head === s.head,
        '构建期间文件或提交有变化，请重新检查',
      );
    }
    // Only stage the selected paths. Other staged files stay out of this commit.
    await git('add', '-A', '--', ...d.paths);
    await git('commit', '--only', '-m', d.message.trim(), '--', ...d.paths);
  }
  if (action !== 'commit') {
    const current = await status();
    canPush(current);
    check(
      current.ahead > 0 && (action === 'publish' || current.head === s.head),
      '没有待推送提交或 HEAD 已改变',
    );
    await git('push', 'origin', current.head + ':refs/heads/main');
  }
  return { message: action === 'commit' ? '已提交到本地' : '已推送至 origin/main' };
}

// Include the cover and local Markdown images, never the rest of the worktree.
function postImages(post) {
  const names = new Set([post.image]);
  marked.walkTokens(marked.lexer(post.body), (token) => {
    if (token.type !== 'image') return;
    const match = token.href.match(/^(?:\.\.\/)+assets\/img\/([^/?#]+)$/);
    if (match) names.add(decodeURIComponent(match[1]));
  });
  return [...names].filter(Boolean).map((name) => 'src/assets/img/' + name);
}

async function checkPostHead(head) {
  const before = await status({ refresh: true });
  check(!before.warning, before.warning);
  canPush(before);
  check(head === before.head, '本地提交已变化，请刷新后重试');
  return before;
}

export async function deletePost({ id, rev, head }) {
  const before = await checkPostHead(head);
  const { raw, item } = article(id);
  check(item.rev === rev, '文章已被修改，请刷新后核对');
  const file = 'src/content/blog/' + id;
  check(!before.files.some((f) => f.path === file), '文章有未提交的更改，请先在 Git 页核对');
  await git('ls-files', '--error-unmatch', '--', file);
  save(item, true);
  try {
    return await change('publish', {
      head,
      branch: before.branch,
      paths: [file],
      message: '删除文章：' + (item.title || id),
    });
  } catch (err) {
    if ((await git('rev-parse', 'HEAD')).trim() === head) {
      if (!fs.existsSync(file)) fs.writeFileSync(file, raw, { flag: 'wx' });
      if ((await git('diff', '--cached', '--name-only', '--diff-filter=D', '--', file)).trim()) {
        await git('restore', '--staged', '--', file);
      }
      throw err;
    }
    throw Error('删除已在本地提交，推送未确认。请到 Git 页检查并重试推送。');
  }
}

export async function syncPost({ post, head, draft }) {
  check(post.kind === 'post' && typeof draft === 'boolean');
  const before = await checkPostHead(head);
  const assets = postImages(post);
  if (post.column) {
    const file = columnFile(post.column);
    const column = readColumn(post.column);
    // Existing column edits are published separately from a post's cloud draft.
    if (!(await git('ls-tree', '--name-only', 'HEAD', '--', file)).trim()) {
      assets.push(file);
      if (column.image) assets.push(picture(column.image));
    }
  }
  const item = save({ ...post, draft });
  try {
    const state = await status();
    const files = new Set(['src/content/blog/' + item.id, ...assets]);
    if (post.id) files.add('src/content/blog/' + post.id);
    const paths = state.files.filter((f) => files.has(f.path)).map((f) => f.path);
    const live = post.id && !post.draft;
    const operation = draft ? (live ? '下架文章' : '保存文章草稿') : live ? '发布编辑' : '发布文章';
    const message = operation + '：' + (item.title.trim() || item.id);
    if (paths.length) await change('publish', { head, branch: before.branch, paths, message });
    else if (state.ahead) await change('push', { head, branch: before.branch });
    else check((await git('ls-files', '--', 'src/content/blog/' + item.id)).trim(), '文章文件被 Git 忽略');
  } catch (e) {
    // A rejected push may already have created a commit. Keep the new revision for retries.
    return { item, failed: (e.stderr || e.stdout || e.message).slice(-1800) };
  }
  if (post.localId) {
    try {
      localDraft(post, true);
    } catch {
      return { item, retained: true };
    }
  }
  return { item };
}
