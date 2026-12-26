import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import {
  createElement,
  Play,
  Square,
  RefreshCw,
  GitBranch,
  Image,
  Files,
  FileText,
  MessageSquare,
  PenLine,
  ArrowLeft,
  Trash2,
  Save,
  Bold,
  Italic,
  Heading2,
  Link,
  Code,
  List,
  Upload,
  ArrowUpRight,
  Check,
  Search,
  ChevronRight,
  Plus,
  Eye,
  FolderOpen,
  CloudUpload,
  History,
  Terminal,
  Undo2,
  Redo2,
} from 'lucide';
import { undo, redo } from '@codemirror/commands';
const icons = {
  Play,
  Square,
  RefreshCw,
  GitBranch,
  Image,
  Files,
  FileText,
  MessageSquare,
  PenLine,
  ArrowLeft,
  Trash2,
  Save,
  Bold,
  Italic,
  Heading2,
  Link,
  Code,
  List,
  Upload,
  ArrowUpRight,
  Check,
  Search,
  ChevronRight,
  Plus,
  Eye,
  FolderOpen,
  CloudUpload,
  History,
  Terminal,
  Undo2,
  Redo2,
};
const $ = (s) => document.querySelector(s),
  main = $('main'),
  dialog = $('dialog');
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const icon = (n) => `<i data-icon="${n}"></i>`;
function decorate() {
  document
    .querySelectorAll('i[data-icon]')
    .forEach((i) => i.replaceWith(createElement(icons[i.dataset.icon])));
}
const btn = (act, label, ic, cls = '', extra = '') =>
  `<button type="button" data-do="${esc(act)}" class="${cls}" ${extra}>${ic ? icon(ic) : ''}${label}</button>`;
function folder(key, label = '') {
  const hint = '在文件资源管理器中打开';
  return btn('reveal:' + key, label, 'FolderOpen', 'folder', `title="${hint}" aria-label="${hint}"`);
}
const src = (f) => '/image/' + encodeURIComponent(f);
const image = (f) => (f ? `<img loading="lazy" src="${src(f)}" alt="${esc(f)}">` : '');
let page = 'home',
  filter = 'all',
  query = '',
  items = [],
  columns = [],
  local = [],
  images = [],
  git,
  editor,
  editing,
  draftKey,
  baseline,
  initialBackup,
  initialLabel,
  views,
  timer,
  pick,
  dirty = false;
let drafts = JSON.parse(localStorage.getItem('nyan.admin.drafts') || '{}');
function notify(msg) {
  clearTimeout(timer);
  $('#toast').textContent = msg;
  timer = setTimeout(() => ($('#toast').textContent = ''), 4000);
}
function modal(html) {
  $('#dialog').innerHTML = `<div class="bar">${btn('close', '关闭 ×', '', 'push')}</div>` + html;
  decorate();
  dialog.showModal();
}
function error(e) {
  modal(`<h2>操作未完成</h2><pre>${esc(e.message)}</pre>`);
}
async function api(key, data = {}) {
  const res = await fetch('/api/' + key, {
    method: 'POST',
    headers: { 'X-Admin': $('meta[name=token]').content, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
let previewTimer,
  previewRequest = 0,
  lastPreview;
async function updatePreview(action = 'previewStatus') {
  clearTimeout(previewTimer);
  const request = ++previewRequest;
  let delay = 6000;
  try {
    const info = await api(action);
    if (request !== previewRequest) return;
    const { state, port, error } = info;
    if (state === 'starting' || state === 'stopping') delay = 500;
    const key = JSON.stringify(info);
    if (lastPreview === key) return;
    lastPreview = key;
    const panel = $('#preview');
    if (state === 'running') {
      const url = 'http://127.0.0.1:' + Number(port);
      panel.innerHTML =
        `<a href="${url}" target="_blank" rel="noopener" title="打开预览 · ${url}">预览 :${Number(port)} ↗</a>` +
        btn('stopPreview', '停止服务器', 'Square', 'danger');
    } else if (state === 'starting') {
      panel.innerHTML = '<small>正在启动…</small>' + btn('stopPreview', '停止服务器', 'Square', 'danger');
    } else if (state === 'stopping') {
      panel.innerHTML = '<small>正在停止…</small>';
    } else {
      panel.innerHTML = btn('startPreview', '启动预览服务器', 'Play', 'outline');
      if (error) notify('预览失败：' + error.slice(0, 120));
    }
    decorate();
  } catch (e) {
    if (action !== 'previewStatus') throw e;
    if (request === previewRequest) {
      lastPreview = null;
      $('#preview').innerHTML = btn('previewStatus', '重新检查预览', 'RefreshCw');
      decorate();
    }
  } finally {
    if (request === previewRequest) previewTimer = setTimeout(() => updatePreview(), delay);
  }
}
function nav() {
  $('#nav').innerHTML = [
    ['home', '内容', 'Files'],
    ['columns', '专栏', 'List'],
    ['assets', '图库', 'Image'],
    ['git', 'Git', 'GitBranch'],
  ]
    .map(([k, t, i]) => btn(k, t, i, (page === 'edit' ? 'home' : page) === k ? 'active' : ''))
    .join('');
}
async function go(where) {
  dialog.close();
  if (dirty) {
    stash();
    if (dirty) throw Error('草稿存储已满，请先保存到工作区');
  }
  const data = await api('library');
  items = data.items;
  columns = data.columns;
  local = data.local;
  images = data.images;
  git = await api('status', { history: where === 'git' });
  editor?.destroy();
  editor = null;
  editing = null;
  dirty = false;
  page = where;
  nav();
  if (page === 'home') {
    home();
    refreshViews();
  }
  if (page === 'columns') columnPage();
  if (page === 'assets') gallery();
  if (page === 'git') repository();
  decorate();
  window.scrollTo(0, 0);
}
const names = {
  all: '全部',
  post: '文章',
  note: '动态',
  cloud: '云草稿',
  local: '本地暂存',
  draft: '自动备份',
};
function matches(d, type) {
  return type === 'all' || (type === 'cloud' ? d.draft : d.kind === type && !d.draft);
}
function home() {
  main.innerHTML = `<section class="hero"><h1>内容管理<span>_</span></h1>
 <div class="bar">${folder('project', '项目目录')}${btn('post', '写文章', 'PenLine', 'primary') + btn('note', '发动态', 'Plus', 'outline')}</div></section>
 <button data-do="git" class="strip">${icon('GitBranch')}${esc(git.branch)} <span>${git.files.length} 个文件有改动</span><span>↑ ${git.ahead} 待推送</span><b class="push">Git</b>${icon('ChevronRight')}</button>
 <section class="filters"><div class="bar">${Object.entries(names)
   .map(([k, v]) =>
     btn(
       'filter:' + k,
       v +
         ' <small>' +
         (k === 'draft'
           ? Object.keys(drafts).length
           : k === 'local'
             ? local.length
             : items.filter((t) => matches(t, k)).length) +
         '</small>',
       '',
       k === filter ? 'active' : '',
     ),
   )
   .join('')}</div>
 <label class="search">${icon('Search')}<input id="query" placeholder="搜索标题、正文、标签" value="${esc(query)}"></label></section>
 <div id="list"></div>`;
  $('#query').oninput = (e) => {
    query = e.target.value;
    rows();
  };
  rows();
}
const published = (d) => d.kind === 'post' && !!d.id && !d.draft;
function viewLabel(path) {
  if (views === undefined) return '读取中…';
  if (!views) return '暂不可用';
  const value = views[path] ?? 0;
  return Number.isSafeInteger(value) ? value.toLocaleString('zh-CN') : '暂不可用';
}
function postStatus(post, showDate = true) {
  const path = '/blog/' + post.id.replace(/\.mdx?$/, '');
  return `<span class="post-status"><b>已发布</b><span>阅读量 <span data-count="${esc(path)}">${viewLabel(path)}</span></span>${showDate ? `<span>发布日期 ${esc(post.date)}</span>` : ''}</span>`;
}
async function refreshViews() {
  if (!items.some(published)) return;
  views = await api('views').catch(() => null);
  document.querySelectorAll('[data-count]').forEach((el) => (el.textContent = viewLabel(el.dataset.count)));
}
function rows() {
  const draft = filter === 'draft';
  const disk = filter === 'local';
  $('#list').innerHTML =
    (draft ? Object.values(drafts) : disk ? local : items)
      .map((d, i) => {
        if (
          (!draft && !disk && !matches(d, filter)) ||
          ![d.title, d.body, d.tags, d.summary].join(' ').toLowerCase().includes(query.toLowerCase())
        )
          return '';
        const row = btn(
          (draft ? 'draft:' : disk ? 'local:' : 'edit:') + i,
          `<time>${esc(d.date)}<br><span>${esc(d.time)}</span></time><span class="type">${icon(d.kind === 'post' ? 'FileText' : 'MessageSquare')}${draft ? '自动备份' : disk ? '本地暂存' : d.draft ? '云草稿' : names[d.kind]}</span><div class="copy"><strong>${esc(d.title || d.body.slice(0, 150) || '未命名')}</strong><p>${esc(d.summary || d.tags || (draft ? '本地草稿' : ''))}</p>${!draft && !disk && published(d) ? postStatus(d, false) : ''}</div>${image(d.image)}${icon('ChevronRight')}`,
          '',
          'row',
        );
        return draft || disk ? row : `<div class="entry">${row}${folder('item:' + i)}</div>`;
      })
      .join('') || '<p class="empty">这里还没有内容</p>';
  decorate();
}
function gallery() {
  main.innerHTML =
    `<div class="bar"><h1>图库<span>_</span></h1>${folder('images', '打开 Explorer')}${btn('upload', '上传图片', 'Upload', 'primary push')}</div><p>src/assets/img/ · 点击图片复制 Markdown</p>` +
    grid();
}
function grid() {
  return (
    '<div class="grid">' +
    images
      .map((f, i) => {
        const tile = btn('img:' + i, image(f) + '<span>' + esc(f) + '</span>', '', 'tile');
        return `<div class="asset">${tile}${folder('image:' + i)}</div>`;
      })
      .join('') +
    '</div>'
  );
}
function choose(mode) {
  pick = mode;
  modal(
    `<div class="bar">${folder('images', '打开 Explorer')}${btn('upload', '上传图片', 'Upload', 'primary push')}</div>` +
      grid(),
  );
}
function markdownImage(f) {
  return (
    '![](' +
    '../'.repeat(2 + (editing?.id?.split('/').length || 1) - 1) +
    'assets/img/' +
    encodeURIComponent(f) +
    ')'
  );
}
function useImage(f) {
  if (page !== 'edit')
    return navigator.clipboard.writeText(markdownImage(f)).then(() => notify('已复制 Markdown'));
  dialog.close();
  if (pick === 'body') wrap(markdownImage(f), '', false);
  else {
    editing.image = f;
    cover();
    changed();
  }
}
async function upload(file, mode) {
  if (!file) return;
  const target = draftKey;
  const name = await uploadImage(file);
  if (page !== 'edit' || target !== draftKey) {
    if (page === 'assets') {
      gallery();
      decorate();
    }
    notify('已上传');
  } else {
    pick = mode;
    useImage(name);
  }
}
async function uploadImage(file) {
  if (file.size > 11 * 1024 * 1024) throw Error('图片不能超过 11 MB');
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const { file: name } = await api('upload', { name: file.name, data });
  if (!images.includes(name)) images.unshift(name);
  return name;
}
function columnOptions(selected) {
  const missing = selected && !columns.some(c => c.id === selected);
  return '<option value="">不加入专栏</option>' +
    (missing ? `<option selected value="${esc(selected)}">原专栏已不存在，请重新选择</option>` : '') +
    columns.map(c => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
}
const sortNames = { asc: '发布从早到晚', desc: '发布从晚到早', manual: '手动排序' };
function columnPage() {
  main.innerHTML = `<div class="bar"><h1>专栏 <span>${columns.length}</span></h1>
    ${btn('column', '新建专栏', 'Plus', 'primary push')}</div>
    <p>新专栏会随文章或云草稿同步。单独修改专栏后，请在 Git 页提交专栏文件和新增封面。</p>
    ${columns.map((c,i) => {
      const count = c.members.filter(p => !p.draft).length;
      return `<button class="column-card" data-do="column:${i}">${image(c.image)}
        <span>${esc(c.name)}<small>${count ? count + ' 篇已发布' : '空专栏 · 已隐藏'} · ${sortNames[c.sort]}</small>
        <code>src/content/columns/${esc(c.id)}.json</code></span>${icon('ChevronRight')}</button>`;
    }).join('') || '<h2>还没有专栏</h2>'}`;
}

function columnDialog(c) {
  const index = columns.indexOf(c);
  modal(`<div class="column-form">
    <h2>${c ? '编辑' : '新建'}专栏</h2>
    <label>名称<input id="column-name" required value="${esc(c?.name)}"></label>
    <label>简介（可选）<textarea id="column-summary" rows="3">${esc(c?.summary)}</textarea></label>
    <label>封面<select id="column-cover"><option value="">无封面</option>
      ${images.map(f => `<option ${c?.image === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
    <div id="column-image">${image(c?.image)}</div>
    <label>上传新封面<input id="column-upload" type="file" accept="image/png,image/jpeg,image/gif,image/webp"></label>
    <label>文章顺序<select id="column-sort">${Object.entries(sortNames).map(([key,label]) =>
      `<option value="${key}" ${c?.sort === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <div id="column-order"><small>拖动文章或使用上下按钮调整。新文章排在末尾。</small>
    <ol>${(c?.members || []).map(p => `<li draggable="true" data-key="${esc(p.key)}">
      <span>${p.draft ? '〔草稿〕' : ''}${esc(p.title)}</span>
      <button type="button" aria-label="上移">↑</button><button type="button" aria-label="下移">↓</button></li>`).join('')}</ol></div>
    <p role="alert"></p>
    ${btn('saveColumn:' + index, page === 'edit' ? '创建并选用' : '保存到工作区', 'Save', 'primary')}
  </div>`);
  const sort = $('#column-sort');
  const list = $('#column-order ol');
  sort.onchange = () => { $('#column-order').hidden = sort.value !== 'manual'; };
  sort.onchange();
  const cover = $('#column-cover');
  const input = $('#column-upload');
  cover.onchange = () => {
    input.value = '';
    $('#column-image').innerHTML = image(cover.value);
  };
  let previewURL;
  const release = () => { if (previewURL) URL.revokeObjectURL(previewURL); };
  dialog.addEventListener('close', release, { once:true });
  input.onchange = () => {
    release();
    if (!input.files.length) return cover.onchange();
    previewURL = URL.createObjectURL(input.files[0]);
    $('#column-image').innerHTML = `<img alt="" src="${previewURL}">`;
  };
  let dragged;
  for (const row of list.children) {
    row.ondragstart = e => {
      dragged = row;
      e.dataTransfer.setData('text/plain', row.dataset.key);
    };
    row.ondragend = () => { dragged = null; };
    row.ondragover = e => e.preventDefault();
    row.ondrop = e => {
      e.preventDefault();
      if (!dragged || dragged === row) return;
      const rect = row.getBoundingClientRect();
      if (e.clientY < rect.top + rect.height / 2) row.before(dragged);
      else row.after(dragged);
    };
    row.querySelector('button').onclick = e => {
      row.previousElementSibling?.before(row);
      e.target.focus();
    };
    row.lastElementChild.onclick = e => {
      row.nextElementSibling?.after(row);
      e.target.focus();
    };
  }
  $('#column-name').focus();
}

async function submitColumn(c) {
  const form = $('.column-form');
  if (!$('#column-name').reportValidity()) return;
  form.inert = true;
  try {
    const file = $('#column-upload').files[0];
    const data = {
      id:c?.id, rev:c?.rev, name:$('#column-name').value, summary:$('#column-summary').value,
      sort:$('#column-sort').value, order:Array.from(form.querySelectorAll('li'), li => li.dataset.key),
      image:file ? await uploadImage(file) : $('#column-cover').value,
    };
    const saved = await api('saveColumn', data);
    dialog.close();
    if (page === 'edit') {
      columns.push(saved);
      $('[name=column]').innerHTML = columnOptions(saved.id);
      changed();
    } else await go('columns');
    notify('专栏已保存到工作区');
  } catch (e) {
    if (!dialog.open) throw e;
    form.querySelector('[role=alert]').textContent = e.message;
  } finally {
    form.inert = false;
  }
}

function field(key, label, type = 'text', placeholder = '') {
  return `<label>${label}<input name="${key}" type="${type}" placeholder="${placeholder}" value="${esc(editing[key])}" ${key === 'slug' && editing.id && (!editing.draft || editing.id.includes('/')) ? 'disabled' : ''}></label>`;
}
function edit(d, key) {
  const now = new Date();
  const date = new Date(+now - now.getTimezoneOffset() * 60000).toISOString();
  draftKey = key || d.localId || (d.id != null ? d.kind + ':' + d.id : crypto.randomUUID());
  if (!key && drafts[draftKey] && drafts[draftKey].rev !== d.rev) {
    draftKey = crypto.randomUUID();
  }
  if (!key && drafts[draftKey]) {
    if (confirm('发现未保存的草稿，继续编辑草稿？')) d = drafts[draftKey];
    else if (confirm('确定丢弃该草稿？')) drop();
    else return;
  }
  editing = {
    date: date.slice(0, 10),
    time: date.slice(11, 16),
    author: '洛濔',
    slug: d.id?.replace(/\.mdx?$/, '') || '',
    body: '',
    title: '',
    summary: '',
    ...d,
  };
  page = 'edit';
  nav();
  const post = d.kind === 'post';
  const live = published(editing);
  const controls = post
    ? btn('discard', '放弃编辑', 'ArrowLeft') +
      btn('localSave', '暂存至本地', 'Save', 'outline') +
      btn('cloudSave', live ? '下架至草稿箱' : '保存至云草稿', 'CloudUpload', 'outline') +
      btn('postSave', live ? '发布编辑' : '保存并发布', 'ArrowUpRight', 'primary')
    : btn('home', '返回', 'ArrowLeft') + btn('save', '保存', 'Save', 'primary');
  main.innerHTML = `<div class="bar top"><h2>${d.id != null ? '编辑' : '新建'}${names[d.kind]}</h2><small id="saved" class="push">${drafts[draftKey] ? '自动备份' : d.localId ? '本地暂存' : d.draft ? '云草稿' : ''}</small><div class="bar controls">${controls}</div></div>
 ${live ? '<div class="published-info">' + postStatus(items.find((p) => p.kind === 'post' && p.id === editing.id) || editing) + btn('deletePost', '删除文章', 'Trash2', 'danger') + '</div>' : ''}
 <section class="workspace"><div class="paper">
 ${post ? '<input name="title" id="title" placeholder="文章标题" value="' + esc(d.title) + '">' : ''}
 <div class="toolbar bar">${
   post
     ? Object.entries({
         Heading2: '二级标题',
         Bold: '粗体',
         Italic: '斜体',
         List: '列表',
         Code: '代码',
         Link: '链接',
         Image: '插图',
         Undo2: '撤销',
         Redo2: '重做',
       })
         .map(([i, t]) => btn('tool:' + i, '', i, '', `title="${t}" aria-label="${t}"`))
         .join('') + btn('view', '预览', 'Eye', 'push')
     : '<h2>这一刻，想说点什么？</h2>'
 }</div>
 <div class="panes"><div id="md"></div><article hidden></article></div><small id="count"></small></div>
 <aside>${d.id != null ? '<code class="source">' + esc(post ? 'src/content/blog/' + d.id : 'src/content/notes.ts') + '</code>' + folder('current', '在文件资源管理器中打开') : '<code class="source">' + (post ? 'src/content/blog/' : 'src/content/notes.ts') + '</code>'}
 ${post ? field('slug', '网址名', 'text', 'my-first-post') + '<label>摘要<textarea rows="3" name="summary">' + esc(d.summary) + '</textarea></label>' + field('tags', '标签', 'text', '用逗号分隔') + field('author', '作者') : ''}
 ${post ? '<div><label>专栏<select name="column">' + columnOptions(editing.column) + '</select></label>' + btn('column', '新建专栏', 'Plus') + '</div>' : ''}
 <div class="dates">${field('date', '日期', 'date') + field('time', '时间', 'time')}</div>
 <label>${post ? '封面' : '配图'}</label><div id="cover"></div>
 <p>${post ? '本地暂存仅保留在这台电脑。云草稿会推送至公开仓库，网站不展示正文。' : '保存到工作区后，在 Git 中提交和推送。'}</p>
 ${d.localId ? btn('removeLocal', '删除本地暂存', 'Trash2', 'danger') : d.id != null && !live ? btn(post ? 'deletePost' : 'remove', '删除' + names[d.kind], 'Trash2', 'danger') : ''}
 ${post ? '' : btn('discard', '丢弃草稿', '', 'muted')}</aside></section>`;
  editor = new EditorView({
    parent: $('#md'),
    doc: editing.body,
    extensions: [
      basicSetup,
      oneDark,
      EditorView.lineWrapping,
      keymap.of([indentWithTab]),
      ...(post ? [markdown()] : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) changed();
      }),
    ],
  });
  main.querySelectorAll('[name]').forEach((el) => (el.oninput = changed));
  $('#md').onpaste = (e) => {
    const file = e.clipboardData.files[0];
    if (file) {
      e.preventDefault();
      upload(file, post ? 'body' : 'cover').catch(error);
    }
  };
  cover();
  resetBaseline();
  preview();
  decorate();
  if (post) $('#title').focus();
  else editor.focus();
  window.scrollTo(0, 0);
}
function cover() {
  $('#cover').innerHTML =
    image(editing.image) +
    btn('cover', editing.image ? '更换' : '选择图片', 'Image', 'outline') +
    (editing.image ? btn('clear', '移除') : '');
  decorate();
}
function read() {
  main.querySelectorAll('[name]').forEach((el) => (editing[el.name] = el.value));
  editing.body = editor.state.doc.toString();
  return editing;
}
function snapshot() {
  const d = read();
  return JSON.stringify([
    d.title,
    d.slug,
    d.summary,
    d.tags,
    d.column,
    d.author,
    d.date,
    d.time,
    d.body,
    d.image || '',
  ]);
}
function resetBaseline() {
  baseline = snapshot();
  initialBackup = drafts[draftKey];
  initialLabel = $('#saved').textContent;
}
function hasChanges() {
  return page === 'edit' && snapshot() !== baseline;
}
function changed() {
  dirty = true;
  if (hasChanges()) stash();
  else {
    // Undoing all edits should restore any backup that existed before opening.
    if (initialBackup) drafts[draftKey] = initialBackup;
    else delete drafts[draftKey];
    localStorage.setItem('nyan.admin.drafts', JSON.stringify(drafts));
    dirty = false;
    $('#saved').textContent = initialLabel;
  }
  preview();
}
function stash() {
  drafts[draftKey] = { ...read() };
  try {
    localStorage.setItem('nyan.admin.drafts', JSON.stringify(drafts));
    $('#saved').textContent = '浏览器已自动备份';
    dirty = false;
  } catch {
    $('#saved').textContent = '草稿存储已满，请手动保存';
  }
}
function drop() {
  delete drafts[draftKey];
  localStorage.setItem('nyan.admin.drafts', JSON.stringify(drafts));
  dirty = false;
}
function preview() {
  $('#count').textContent =
    editor.state.doc.length + ' 字符 · Ctrl + S ' + (editing.kind === 'post' ? '暂存至本地' : '保存');
  const a = $('article');
  if (a.hidden) return;
  a.innerHTML = DOMPurify.sanitize(marked.parse(editor.state.doc.toString()), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'input', 'button', 'form'],
    FORBID_ATTR: ['style', 'id', 'name', 'data-do', 'data-icon'],
    ALLOW_DATA_ATTR: false,
  });
  a.querySelectorAll('img').forEach((img) => {
    const raw = img.getAttribute('src') || '';
    if (raw.includes('assets/img/')) {
      try {
        img.src = src(decodeURIComponent(raw.split('/').pop()));
      } catch {}
    }
  });
  a.querySelectorAll('a').forEach((a) => {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  });
}
function wrap(left, right = '', selection = true) {
  const { from, to } = editor.state.selection.main;
  const value = selection ? editor.state.sliceDoc(from, to) : '';
  editor.dispatch({
    changes: { from, to, insert: left + value + right },
    selection: { anchor: from + left.length, head: from + left.length + value.length },
  });
  editor.focus();
}

function renderHistory(loading = false) {
  const { branch, upstream, head, remote, ahead, behind, warning, checkedAt, log } = git;
  const comparison = !remote
    ? '无法比较'
    : ahead && behind
      ? '分支已分叉'
      : ahead
        ? '本地领先'
        : behind
          ? '云端领先'
          : '已同步';
  const stamp = checkedAt ? '上次检查 ' + new Date(checkedAt).toLocaleString('zh-CN', { hour12: false }) : '';
  const info = loading
    ? '正在检查云端…'
    : warning
      ? warning + '，显示本地记录 ' + stamp
      : !upstream
        ? '当前分支未设置上游'
        : stamp || '仅显示本地记录';
  $('#remote').innerHTML = `<div class="sync">
    <div class="tips"><span class="here">本地 · ${esc(branch || 'HEAD')} <code>${head.slice(0, 7)}</code></span>
    <span class="there">云端 · ${esc(upstream || '未设置')} <code>${remote.slice(0, 7)}</code></span></div>
    <div class="counts">${comparison}　↑ ${ahead} 待推送　↓ ${behind} 待拉取</div>
    <small class="${warning ? 'danger' : ''}">${esc(info)}</small>
    ${upstream.startsWith('origin/') ? btn('remote', '刷新云端', 'RefreshCw', 'outline', loading ? 'disabled' : '') : ''}
    </div>`;
  $('#commits').textContent = '提交树 · 最近 ' + log.length + ' 条';
  $('#tree').innerHTML = commitTree(log, head, remote);
  decorate();
}

// Each lane points to the next ancestor. A merge adds lanes, a common ancestor joins them.
function commitTree(log, head, remote) {
  let lanes = [];
  let width = 1;
  const rows = log.map((commit) => {
    const { id, parents } = commit;
    const previous = lanes;
    const col = previous.includes(id) ? previous.indexOf(id) : previous.length;
    lanes = previous.filter((tip) => tip !== id);
    lanes.splice(col, 0, ...parents.filter((p) => !lanes.includes(p)));
    width = Math.max(width, col + 1, lanes.length);
    const x = (i) => 12 + i * 20;
    const line = (from, to, y) => {
      const a = x(from),
        b = x(to);
      return `<path d="M${a} ${y} C${a} ${y + 26} ${b} ${y + 24} ${b} ${y + 50}" stroke="${from || to ? '#a58af8' : '#777'}"/>`;
    };
    let edges = '';
    previous.forEach((tip, i) => {
      edges += line(i, i, 0);
      if (tip !== id) edges += line(i, lanes.indexOf(tip), 50);
    });
    for (const p of parents) edges += line(col, lanes.indexOf(p), 50);
    return { commit, edges, left: x(col) };
  });
  return rows
    .map(
      ({ commit: { id, author, date, subject }, edges, left }) =>
        `<div class="history"><div class="graph" style="width:${width * 20 + 4}px">
    <svg width="100%" height="100%" viewBox="0 0 ${width * 20 + 4} 100" preserveAspectRatio="none" fill="none" stroke-width="2" aria-hidden="true">${edges}</svg>
    <i style="left:${left}px" class="${id === head ? 'here' : id === remote ? 'there' : ''}"></i></div>
    <div class="commit"><div>${id === head ? '<b class="here">本地 HEAD</b>' : ''}${id === remote ? '<b class="there">云端</b>' : ''}${esc(subject)}</div>
    <small><code title="${id}">${id.slice(0, 7)}</code>　${esc(author)} · ${esc(date)}</small></div></div>`,
    )
    .join('');
}

async function refreshRemote() {
  const current = git;
  renderHistory(true);
  try {
    const result = await api('status', { refresh: true, history: true });
    if (git !== current || page !== 'git') return;
    if (result.head !== current.head || result.branch !== current.branch) {
      current.warning = '本地分支已变更，请刷新页面';
    } else {
      // Keep the working file indices stable while the user is selecting files.
      git = { ...result, files: current.files };
    }
  } catch (e) {
    current.warning = e.message;
  }
  if (page === 'git') renderHistory();
}

function repository() {
  const { files } = git;
  main.innerHTML = `<div class="bar"><h1>Git<span>_</span></h1>${btn('build', '检查构建', 'Terminal', 'outline push')}</div>
 <div id="remote"></div>
 <div class="repo"><section><h2>工作区 · ${files.length}</h2>
 ${files.map(({ code, path }, i) => `<div class="file"><input aria-label="${esc(path)}" type="checkbox" value="${i}">${btn('diff:' + i, '<code>' + esc(code) + '</code>' + esc(path) + icon('ChevronRight'))}${folder('git:' + i)}</div>`).join('') || '<p>没有未提交的改动</p>'}
 </section><aside><label>提交说明<textarea rows="3" id="message" placeholder="这次改了什么？"></textarea></label>
 <div class="bar">${btn('commit', '提交', 'Check', 'outline') + btn('push', '推送', 'CloudUpload', 'outline')}</div>
 ${btn('publish', '构建、提交并推送', 'ArrowUpRight', 'primary')}
 <p>提交选中文件的全部改动。推送包含本地所有待推送提交，会触发生产部署。</p></aside></div>
 <h2 id="commits">提交树</h2><section id="tree"></section>`;
  renderHistory();
  if (git.upstream.startsWith('origin/')) refreshRemote();
}
async function savePost(op) {
  const post = { ...read() };
  const draft = op === 'cloudSave';
  main.inert = true;
  try {
    if (op === 'localSave') {
      const saved = await api('localDraft', post);
      drop();
      Object.assign(editing, saved);
      draftKey = saved.localId;
      $('#saved').textContent = '已暂存至本地';
      resetBaseline();
      notify('已暂存至本地，可从「本地暂存」继续编辑');
      return;
    }
    if (!draft && (!post.slug || !post.title.trim() || !post.summary.trim() || !post.body.trim())) {
      throw Error('发布前请填写标题、网址名、摘要和正文。');
    }
    const live = published(post);
    if (
      live &&
      !draft &&
      !hasChanges() &&
      !initialBackup &&
      !post.localId &&
      !git.files.some((f) => f.path === 'src/content/blog/' + post.id) &&
      !git.ahead
    ) {
      return notify('文章没有改动');
    }
    if (post.column && !columns.some(c => c.id === post.column)) throw Error('原专栏已不存在，请重新选择');
    const state = await api('status');
    const lines = [
      live
        ? draft
          ? '下架文章并将当前内容移入云草稿箱？部署后原网址将不再显示文章。'
          : '将本次编辑发布到 nyan.work 并退出？'
        : draft
          ? '保存至公开仓库的云草稿并退出编辑？'
          : '保存并发布到 nyan.work，退出编辑？',
    ];
    lines.push('将提交文章、引用的本地图片及新专栏资料和封面，推送到 origin/main。仓库中的源码和图片公开可见。');
    if (state.ahead) lines.push('同时推送之前的 ' + state.ahead + ' 个本地提交。');
    if (!confirm(lines.join('\n'))) return;
    $('#saved').textContent = '正在检查、构建并推送…';
    const result = await api('syncPost', { post, draft, head: state.head });
    if (result.failed) {
      Object.assign(editing, { id: result.item.id, rev: result.item.rev, draft });
      const slug = $('[name=slug]');
      slug.value = result.item.id.replace(/\.mdx?$/, '');
      slug.disabled = !draft;
      stash();
      throw Error('文件已写入工作区，尚未确认推送成功。可重试或到 Git 页检查。\n' + result.failed);
    }
    drop();
    filter = draft ? 'cloud' : 'post';
    query = '';
    await go('home');
    notify(
      (draft ? (live ? '已移入云草稿，等待下架部署' : '云草稿已推送') : '已推送，等待网站部署') +
        (result.retained ? '，本地暂存已保留' : ''),
    );
  } catch (e) {
    if ($('#saved')) $('#saved').textContent = '操作未完成';
    throw e;
  } finally {
    main.inert = false;
  }
}
async function action(act) {
  const [op, k, index] = act.split(':');
  if (['startPreview', 'stopPreview', 'previewStatus'].includes(op)) return updatePreview(op);
  if (op === 'remote') return refreshRemote();
  if (op === 'reveal') {
    if (k === 'current' || k === 'item') {
      const item = k === 'current' ? editing : items[index];
      return api('reveal', { kind: item.kind, file: item.id });
    }
    const file = k === 'git' ? git.files[index].path : images[index];
    return api('reveal', { kind: k, file });
  }
  if (['home', 'git', 'assets', 'columns'].includes(op)) {
    if (hasChanges() && !confirm('确定退出编辑？浏览器会保留已有的自动备份。')) return;
    return go(op);
  }
  if (op === 'refresh') {
    if (page === 'edit') return notify('编辑中，返回列表后刷新');
    return go(page);
  }
  if (op === 'close') dialog.close();
  if (op === 'column') return columnDialog(columns[k]);
  if (op === 'saveColumn') return submitColumn(columns[k]);
  if (op === 'filter') {
    filter = k;
    home();
    decorate();
  }
  if (op === 'edit') edit(items[k]);
  if (op === 'local') edit(local[k]);
  if (op === 'draft') {
    const d = Object.values(drafts)[k];
    if (d.id != null && !items.some((t) => t.kind === d.kind && t.id === d.id && t.rev === d.rev)) {
      if (!confirm('原文件已变化。以新内容打开这份草稿，保留原文件？')) return;
      edit({ ...d, id: undefined, rev: undefined, slug: '' }, Object.keys(drafts)[k]);
    } else edit(d, Object.keys(drafts)[k]);
  }
  if (op === 'post' || op === 'note') edit({ kind: op });
  if (op === 'cover') choose('cover');
  if (op === 'clear') {
    editing.image = '';
    cover();
    changed();
  }
  if (op === 'img') return useImage(images[k]);
  if (op === 'upload') {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp';
    input.onchange = () => upload(input.files[0], pick).catch(error);
    input.click();
  }
  if (op === 'view') {
    const a = $('article');
    a.hidden = !a.hidden;
    $('.panes').classList.toggle('split', !a.hidden);
    $('[data-do=view]').classList.toggle('active', !a.hidden);
    preview();
  }
  if (op === 'tool') {
    if (k === 'Image') return choose('body');
    if (k === 'Undo2') return undo(editor);
    if (k === 'Redo2') return redo(editor);
    const tick = String.fromCharCode(96);
    wrap(
      ...{
        Bold: ['**', '**'],
        Italic: ['*', '*'],
        Heading2: ['## '],
        List: ['- '],
        Code: [tick, tick],
        Link: ['[', '](https://)'],
      }[k],
    );
  }
  if (op === 'localSave' || op === 'cloudSave' || op === 'postSave') return savePost(op);
  if (op === 'deletePost') {
    const { id, rev } = editing;
    const state = await api('status');
    const lines = [
      `确认删除「${editing.title || id}」并推送到 origin/main？`,
      '文章将从网站和仓库当前版本移除，不进入草稿箱。配图和 Git 历史会保留。',
    ];
    if (hasChanges()) lines.push('本次未保存的编辑会丢失。');
    if (state.ahead) lines.push('同时推送之前的 ' + state.ahead + ' 个本地提交。');
    if (!confirm(lines.join('\n'))) return;
    main.inert = true;
    try {
      await api('deletePost', { id, rev, head: state.head });
      drop();
      await go('home');
      notify('删除已推送，等待网站部署');
    } finally {
      main.inert = false;
    }
    return;
  }
  if (op === 'discard' && !hasChanges()) return go('home');
  if (['save', 'remove', 'discard', 'removeLocal'].includes(op)) {
    if (
      op !== 'save' &&
      !confirm(
        op === 'discard'
          ? '确定放弃本次编辑并退出？本次自动备份将被清除，已保存的文件会保留。'
          : op === 'removeLocal'
            ? '删除这份本地暂存并退出？'
            : '确定从工作区删除这条内容并退出？',
      )
    )
      return;
    if (op !== 'discard') {
      main.inert = true;
      try {
        await api(op, read());
      } finally {
        main.inert = false;
      }
    }
    drop();
    filter = 'all';
    query = '';
    await go('home');
    notify(op === 'save' ? '已保存到工作区，尚未提交' : op === 'discard' ? '已放弃编辑' : '已删除');
  }
  if (op === 'diff') {
    const file = git.files[k].path;
    const text = await api('diff', { file });
    modal(
      '<h2>' +
        esc(file) +
        '</h2><pre>' +
        text
          .split('\n')
          .map(
            (l) =>
              `<span class="${l.startsWith('+') ? 'green' : l.startsWith('-') ? 'danger' : ''}">${esc(l)}</span>`,
          )
          .join('\n') +
        '</pre>',
    );
  }
  if (op === 'build') {
    notify('正在构建…');
    const result = await api(op);
    modal('<h2>构建通过</h2><pre>' + esc(result.log) + '</pre>');
  }
  if (['commit', 'push', 'publish'].includes(op)) {
    const paths = Array.from(main.querySelectorAll(':checked'), (c) => git.files[c.value].path);
    const message = $('#message').value;
    if (op !== 'push' && (!paths.length || !message.trim())) return notify('请勾选文件并填写提交说明');
    const summary = op === 'push' ? '' : message + '\n' + paths.join('\n') + '\n';
    if (
      !confirm(
        (op === 'publish' ? '检查整个工作区构建，成功后提交选中文件并推送。\n' : '') +
          summary +
          (op === 'commit'
            ? '确认提交到本地？'
            : '将向 origin/main 推送 ' +
              (git.ahead + Number(op === 'publish')) +
              ' 个提交，触发生产部署。确认继续？'),
      )
    )
      return;
    notify('正在处理 Git 操作…');
    try {
      const result = await api(op, { head: git.head, branch: git.branch, paths, message });
      notify(result.message);
    } catch (e) {
      if (op === 'publish') e.message += '\n请核对最新状态。如已提交，重试时只需推送。';
      throw e;
    } finally {
      await go('git');
      $('#message').value = message;
    }
  }
}
let pending = false;
async function run(act) {
  if (pending) return;
  pending = true;
  document.body.classList.add('busy');
  try {
    await action(act);
  } catch (e) {
    error(e);
  } finally {
    pending = false;
    document.body.classList.remove('busy');
  }
}
document.onclick = (e) => {
  const b = e.target.closest('button[data-do]');
  if (b) run(b.dataset.do);
};
document.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && page === 'edit') {
    e.preventDefault();
    if (!dialog.open) run(editing.kind === 'post' ? 'localSave' : 'save');
  }
};
window.onbeforeunload = (e) => {
  if (hasChanges()) {
    e.preventDefault();
    e.returnValue = true;
  }
};
window.addEventListener('focus', () => updatePreview());
updatePreview();
run('home');
