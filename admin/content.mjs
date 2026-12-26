import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import ts from 'typescript';
import { parseDocument } from 'yaml';
import { orderArticles } from '../src/utils/column-order.mjs';

const blog = 'src/content/blog/',
  notes = 'src/content/notes.ts',
  images = 'src/assets/img/';
export const hash = (data) => createHash('sha256').update(data).digest('hex');
export function check(ok, msg = '参数无效') {
  if (!ok) throw Error(msg);
}
export function safe(file) {
  const absolute = path.resolve(file);
  check(
    absolute.startsWith(process.cwd() + path.sep) &&
      fs.realpathSync(file) === absolute &&
      !fs.lstatSync(file).isSymbolicLink(),
    '路径不安全',
  );
  return file;
}
const read = (file) => fs.readFileSync(safe(file), 'utf8');
export function picture(name) {
  check(
    typeof name === 'string' && !/[\\/:]/.test(name) && /\.(png|jpe?g|gif|webp)$/.test(name),
    '图片名无效',
  );
  return safe(images + name);
}
function replace(file, text) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, text, { flag: 'wx' });
  fs.renameSync(tmp, file);
}
export function article(id) {
  check(
    fs.readdirSync(safe(blog), { recursive: true }).some((f) => f.replaceAll('\\', '/') === id) &&
      /\.mdx?$/.test(id),
    '文章不存在',
  );
  const raw = read(blog + id);
  const m = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  check(m, '文章头格式错误 ' + id);
  const doc = parseDocument(m[1]);
  check(!doc.errors.length, 'YAML 格式错误 ' + id);
  const { title, summary, pubDate, time = '', author = '', tags = [], image = '' } = doc.toJS();
  return {
    doc,
    raw,
    item: {
      id,
      kind: 'post',
      draft: doc.get('draft') === true,
      title,
      summary,
      date: pubDate,
      time,
      author,
      column: doc.get('column') || '',
      columnJoined: doc.get('columnJoined'),
      tags: tags.join(', '),
      image: path.basename(image),
      body: raw.slice(m[0].length),
      rev: hash(raw),
    },
  };
}
// Read literal fields without importing or executing the site's TypeScript.
function parseNotes() {
  const raw = read(notes);
  const source = ts.createSourceFile(notes, raw, ts.ScriptTarget.Latest, true);
  const arr = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((s) => [...s.declarationList.declarations])
    .find((d) => d.name.getText() === 'notes')?.initializer;
  check(!source.parseDiagnostics.length && arr && ts.isArrayLiteralExpression(arr), '无法解析 notes.ts');
  const rev = hash(raw);
  const items = arr.elements.map((node, i) => {
    check(ts.isObjectLiteralExpression(node));
    const data = Object.fromEntries(
      node.properties.map((p) => {
        check(ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer), '动态仅支持字符串字段');
        return [p.name.text, p.initializer.text];
      }),
    );
    return {
      id: String(i),
      kind: 'note',
      date: data.date,
      time: data.time,
      body: data.content,
      image: path.basename(data.image || ''),
      rev,
    };
  });
  return { raw, arr, items, rev };
}
const columnDir = 'src/content/columns/';
export function columnFile(id) {
  check(typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/.test(id), '专栏编号无效');
  return columnDir + id + '.json';
}
export function readColumn(id) {
  const raw = read(columnFile(id));
  return { ...JSON.parse(raw), id, rev: hash(raw) };
}
function columnList() {
  return fs.readdirSync(safe(columnDir)).filter(f => f.endsWith('.json'))
    .map(f => readColumn(f.slice(0, -5)));
}
function members(column, posts) {
  return orderArticles(column, posts.filter(p => p.kind === 'post' && p.column === column.id)
    .map(p => ({
      key: p.columnJoined || p.id.replace(/\.mdx?$/, ''),
      title: p.title || p.id, draft: p.draft, date: p.date + 'T' + (p.time || '00:00'),
    })));
}
export function saveColumn(data) {
  const id = data.id || randomUUID().replaceAll('-', '').slice(0, 12);
  const file = columnFile(id);
  const name = data.name.trim();
  check(name, '请填写专栏名称');
  check(!columnList().some(c => c.id !== id && c.name === name), '已有同名专栏');
  check(['asc', 'desc', 'manual'].includes(data.sort));
  if (data.image) picture(data.image);
  let order = [];
  if (data.id) {
    const current = readColumn(id);
    check(current.rev === data.rev, '专栏已改变，请刷新');
    order = current.order;
    if (data.sort === 'manual') {
      const keys = members(current, posts()).map(p => p.key);
      const requested = new Set(data.order);
      check(Array.isArray(data.order) && keys.length === data.order.length &&
        keys.every(key => requested.has(key)), '文章列表已改变，请刷新');
      order = data.order;
    }
  }
  const raw = JSON.stringify({ name, summary: data.summary.trim(), image: data.image || '',
    sort: data.sort, order }, null, 2) + '\n';
  if (data.id) replace(file, raw);
  else fs.writeFileSync(file, raw, { flag: 'wx' });
  return readColumn(id);
}
function posts() {
  const files = fs.readdirSync(safe(blog), { recursive: true }).filter((f) => /\.mdx?$/.test(f));
  return files.map((f) => article(f.replaceAll('\\', '/')).item);
}
export function library() {
  const items = [...posts(), ...parseNotes().items];
  return {
    columns: columnList().map(c => ({ ...c, members: members(c, items) })),
    items: items.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)),
    local: localDrafts(),
    images: fs.readdirSync(safe(images)).filter((f) => /\.(png|jpe?g|gif|webp)$/.test(f)),
  };
}
const localDir = '.nyan-drafts';
const draftName = /^[0-9a-f-]{36}\.json$/;
function localDrafts() {
  if (!fs.existsSync(localDir)) return [];
  return fs
    .readdirSync(safe(localDir))
    .filter((name) => draftName.test(name))
    .map((name) => {
      const raw = read(localDir + '/' + name);
      return { ...JSON.parse(raw), localId: name, localRev: hash(raw) };
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}
export function localDraft(d, remove = false) {
  check(d.kind === 'post');
  if (!fs.existsSync(localDir)) fs.mkdirSync(localDir);
  const name = d.localId ?? randomUUID() + '.json';
  check(typeof name === 'string' && draftName.test(name));
  const file = safe(localDir) + '/' + name;
  if (d.localId) check(hash(read(file)) === d.localRev, '本地草稿已改变，请刷新后核对');
  if (remove) {
    check(d.localId);
    fs.unlinkSync(file);
    return {};
  }
  const raw = JSON.stringify({ ...d, localRev: undefined, savedAt: Date.now() }, null, 2);
  if (d.localId) replace(file, raw);
  else fs.writeFileSync(file, raw, { flag: 'wx' });
  return { localId: name, localRev: hash(raw) };
}
export function save(d, remove = false) {
  check(d.kind === 'post' || d.kind === 'note');
  check(!remove || d.id);
  if (!remove) {
    check(
      /^\d{4}-\d\d-\d\d$/.test(d.date) &&
        new Date(d.date).toISOString().startsWith(d.date) &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time || '00:00'),
      '日期或时间无效',
    );
    if (d.kind !== 'post' || !d.draft) check(d.body.trim(), '请填写正文');
    if (d.image) picture(d.image);
  }
  const stale = '文件已被修改，请保留草稿并刷新后核对';
  if (d.kind === 'note') {
    const { raw, arr, rev } = parseNotes();
    const node = arr.elements[d.id];
    const value = JSON.stringify({
      type: 'note',
      date: d.date,
      time: d.time || '00:00',
      content: d.body,
      image: d.image ? images + d.image : undefined,
    });
    let next;
    if (d.id != null) {
      check(node && d.rev === rev, stale);
      const tail = raw.slice(node.end);
      next = raw.slice(0, node.getStart()) + (remove ? tail.replace(/^\s*,/, '') : value + tail);
    } else next = raw.slice(0, arr.getStart() + 1) + '\n  ' + value + ',' + raw.slice(arr.getStart() + 1);
    replace(notes, next);
    return { id: d.id ?? '0' };
  }
  if (d.draft && !d.id && !d.slug) d.slug = 'draft-' + randomUUID().slice(0, 12);
  const rename = d.id && d.slug && d.slug !== d.id.replace(/\.mdx?$/, '');
  if (!d.id || rename)
    check(
      /^[a-z0-9][a-z0-9_-]{0,99}$/.test(d.slug) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(d.slug),
      '网址名请使用小写字母、数字、短横线或下划线',
    );
  const id = rename ? d.slug + path.extname(d.id) : d.id || d.slug + '.md';
  const file = blog + id;
  let doc = parseDocument('{}');
  doc.contents.flow = false;
  if (d.id) {
    const current = article(d.id);
    check(current.item.rev === d.rev, stale);
    if (remove) {
      fs.unlinkSync(blog + d.id);
      return {};
    }
    check(!rename || (current.item.draft && !d.id.includes('/')), '已发布文章的网址名不能修改');
    doc = current.doc;
    if (!current.item.draft && !d.draft) {
      const fields = ['title', 'summary', 'date', 'time', 'author', 'tags', 'image', 'body', 'column'];
      const normalized = (s) => (s ?? '').replace(/\r\n?/g, '\n');
      if (!fields.some((key) => normalized(current.item[key]) !== normalized(d[key]))) return current.item;
      const now = new Date();
      doc.set('updatedDate', new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10));
    }
  }
  if (!d.id || rename) {
    safe(blog);
    check(
      !fs.readdirSync(blog).some((f) => f.toLowerCase().replace(/\.mdx?$/, '') === d.slug),
      '该网址已存在',
    );
  }
  check(d.draft || (d.title?.trim() && d.summary?.trim()), '请填写标题和摘要');
  if (d.column) {
    readColumn(d.column);
    if (doc.get('column') !== d.column) doc.set('columnJoined', Date.now() + '-' + randomUUID().slice(0, 8));
  } else doc.delete('columnJoined');
  doc.set('draft', d.draft === true);
  doc.set('title', d.title || '');
  doc.set('summary', d.summary || '');
  const props = {
    column: d.column,
    pubDate: d.date,
    time: d.time,
    author: d.author,
    tags: d.tags
      ?.split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean),
    image: d.image ? path.relative(path.dirname(file), images + d.image).replaceAll('\\', '/') : '',
  };
  for (const [key, value] of Object.entries(props)) {
    if (value?.length) doc.set(key, value);
    else doc.delete(key);
  }
  const raw = '---\n' + doc.toString({ lineWidth: 0 }) + '---\n' + d.body;
  if (d.id && !rename) replace(file, raw);
  else fs.writeFileSync(file, raw, { flag: 'wx' });
  if (rename) fs.unlinkSync(blog + d.id);
  return article(id).item;
}
export function upload({ name, data }) {
  safe(images);
  const ext = path.extname(name).toLowerCase();
  const buf = Buffer.from(data, 'base64');
  const signatures = {
    '.png': '89504e470d0a1a0a',
    '.jpg': 'ffd8ff',
    '.jpeg': 'ffd8ff',
    '.gif': '47494638',
    '.webp': '52494646',
  };
  check(
    Object.hasOwn(signatures, ext) &&
      buf.subarray(0, 8).toString('hex').startsWith(signatures[ext]) &&
      (ext !== '.webp' || buf.toString('ascii', 8, 12) === 'WEBP'),
    '仅支持 PNG、JPEG、GIF、WebP 图片',
  );
  const file =
    path
      .parse(name)
      .name.replace(/[^\p{L}\d_-]/gu, '-')
      .slice(0, 50) +
    '-' +
    hash(buf).slice(0, 8) +
    ext;
  if (!fs.existsSync(images + file)) fs.writeFileSync(images + file, buf, { flag: 'wx' });
  else check(hash(fs.readFileSync(picture(file))) === hash(buf), '图片名称冲突');
  return { file };
}
