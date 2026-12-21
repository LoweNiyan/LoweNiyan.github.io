const byId = id => document.getElementById(id);
const formatDate = date => {
  const [, month, day] = date.split('-');
  return Number(month) + '月' + Number(day) + '日';
};

function element(className, text, tag = 'span') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function tags(entry) {
  return (entry.tags ?? []).map(tag => element('tag', tag, 'button'));
}

document.addEventListener('astro:page-load', () => {
  const data = byId('moments-data');
  if (!data) return;
  const entries = JSON.parse(data.textContent);
  const cards = new Map([...document.querySelectorAll('#log_container [data-entry-id]')]
    .map(card => [card.dataset.entryId, card]));
  const container = byId('viewport_container');
  const viewport = container.querySelector('.log-viewport');
  const modal = byId('modal');
  const track = byId('log_container');
  const overlay = byId('index_overlay');
  const button = byId('index_btn');
  const input = byId('index_search');
  const list = byId('index_list');
  const chips = byId('search_chips');
  const hint = viewport.querySelector('.kb-hint');
  const terms = new Set();
  const tag = new URLSearchParams(location.search).get('tag');
  if (tag) terms.add(tag);
  let hintTimer, activeCard;

  function toggleModal(entry) {
    if (entry) {
      const card = cards.get(entry.id);
      activeCard = card.querySelector('.card-preview') ?? card;
      const image = byId('modal_img');
      image.classList.toggle('has-img', !!entry.image);
      if (entry.image) image.src = entry.image;
      else image.removeAttribute('src');
      byId('modal_title').textContent = entry.title ?? '';
      byId('modal_body').textContent = entry.content || entry.summary || '';
      byId('modal_tags').replaceChildren(...tags(entry));
      byId('modal_time').textContent = [formatDate(entry.date), entry.time, entry.author].filter(Boolean).join('  ');
      const link = byId('modal_link');
      link.hidden = !entry.url;
      if (entry.url) link.href = entry.url;
      modal.querySelector('.modal-scroll').scrollTop = 0;
    }
    track.inert = !!entry;
    modal.inert = !entry;
    modal.classList.toggle('active', !!entry);
    container.scrollTo({ top: entry ? container.clientHeight : 0 });
    const focus = entry ? modal.querySelector('.modal-close') : activeCard;
    focus?.focus({ preventScroll: true });
  }

  function toggleIndex(open) {
    const rect = button.getBoundingClientRect();
    overlay.style.setProperty('--origin', (rect.left + rect.width / 2) + 'px ' + (rect.top + rect.height / 2) + 'px');
    overlay.classList.toggle('active', open);
    overlay.inert = !open;
    track.inert = open || !modal.inert;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'close' : 'index';
    if (!open) {
      button.focus({ preventScroll: true });
      history.replaceState(history.state, '', location.pathname);
    }
  }

  // Entries are already ordered by date on the server.
  function renderList() {
    const queries = [...terms, input.value.trim()].filter(Boolean).map(term => term.toLowerCase());
    const fragment = document.createDocumentFragment();
    let date;
    for (const entry of entries) {
      const fields = [entry.title, ...(entry.tags ?? []), entry.type === 'note' && entry.content];
      if (!queries.every(q => fields.some(field => field && field.toLowerCase().includes(q)))) continue;
      if (entry.date !== date) {
        date = entry.date;
        fragment.append(element('index-date', formatDate(date), 'div'));
      }
      const item = element('index-item', '', 'div');
      const wrap = element('index-item-text-wrap', '');
      const text = entry.title || entry.content;
      const title = element('index-item-text', text.length > 30 ? text.slice(0, 30) + '…' : text,
        entry.type === 'article' ? 'a' : 'span');
      if (entry.type === 'article') {
        title.href = entry.url;
        title.classList.add('article-link');
      } else {
        item.tabIndex = 0;
      }
      wrap.append(title, ...tags(entry));
      item.append(element('index-badge index-badge-' + entry.type, entry.type === 'article' ? 'A' : 'N'),
        wrap, element('index-item-time', entry.time));
      item.dataset.entryId = entry.id;
      fragment.append(item);
    }
    list.replaceChildren(fragment);
  }

  function renderSearch() {
    chips.replaceChildren();
    for (const term of terms) {
      const chip = element('search-chip', term);
      const remove = element('search-chip-remove', '×', 'button');
      remove.setAttribute('aria-label', '移除 ' + term);
      remove.onclick = () => {
        terms.delete(term);
        renderSearch();
      };
      chip.append(remove);
      chips.append(chip);
    }
    renderList();
  }

  input.oninput = renderList;
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === 'Backspace' && !input.value) {
      terms.delete([...terms].at(-1));
      renderSearch();
    } else if (event.key === 'Enter' && input.value.trim()) {
      terms.add(input.value.trim());
      input.value = '';
      renderSearch();
    }
  };
  container.addEventListener('click', ({ target }) => {
    if (target.closest('.article-link')) return;
    const tag = target.closest('.tag');
    const item = target.closest('[data-entry-id]');
    if (tag) {
      if (!modal.inert) toggleModal();
      terms.clear();
      terms.add(tag.textContent);
      input.value = '';
      renderSearch();
      toggleIndex(true);
    } else if (target === button || target === overlay) {
      toggleIndex(overlay.inert);
    } else if (target === modal || target.closest('.modal-close')) {
      toggleModal();
    } else if (item && list.contains(item)) {
      toggleIndex(false);
      cards.get(item.dataset.entryId)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    } else if (item) {
      toggleModal(entries.find(entry => entry.id === item.dataset.entryId));
    }
  });

  function scrollBy(delta) {
    viewport.scrollBy({ left: delta * 3, behavior: 'instant' });
    hint.style.opacity = '0.2';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.style.opacity = '', 1000);
  }
  viewport.addEventListener('wheel', event => {
    if (!overlay.inert || !modal.inert || !event.deltaY || event.ctrlKey) return;
    event.preventDefault();
    scrollBy(event.deltaY);
  }, { passive: false });

  function onKey(event) {
    if (event.defaultPrevented || event.isComposing || byId('nav-sidebar')?.classList.contains('open')) return;
    if (event.key === 'Escape') {
      if (!overlay.inert) toggleIndex(false);
      else if (!modal.inert) toggleModal();
      return;
    }
    if (!modal.inert || event.target.closest('input, textarea, [contenteditable]')) return;
    if (['Enter', ' '].includes(event.key) && event.target.matches('[data-entry-id]')) {
      event.preventDefault();
      event.target.click();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.toLowerCase() === 'i') toggleIndex(overlay.inert);
    if (overlay.inert && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      scrollBy(event.key === 'ArrowRight' ? 100 : -100);
    }
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('astro:before-swap', () => {
    document.removeEventListener('keydown', onKey);
    clearTimeout(hintTimer);
  }, { once: true });
  renderSearch();
  if (location.hash === '#index' || tag) toggleIndex(true);
});
