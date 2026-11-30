// Protótipo do redesenho do Hub. ?d=a|b escolhe a direção; ?theme=light liga o tema claro (opção).
(() => {
  const q = new URLSearchParams(location.search);
  const dir = q.get('d') === 'b' ? 'b' : 'a';
  const root = document.documentElement;
  root.dataset.dir = dir;
  if (q.get('theme') === 'light') root.dataset.theme = 'light';
  document.querySelectorAll('[data-keep-query]').forEach((a) => { a.href = `${a.getAttribute('href')}?d=${dir}${q.get('theme') ? `&theme=${q.get('theme')}` : ''}`; });

  const SERIES = { zero: 'English from Zero', explorers: 'Little Explorers', speak: 'Speak Now', word: 'Word Power', travel: 'Travel English',
    tech: 'Tech English', business: 'Business English', exam: 'Exam Skills', life: 'Grammar for Life', mastery: 'Advanced & Mastery' };
  const LEVEL = { A1: 'Iniciante', A2: 'Básico', B1: 'Intermediário', B2: 'Intermediário superior', C1: 'Avançado', C2: 'Proficiente' };
  const SKILL = { reading: 'Leitura', vocabulary: 'Vocabulário', speaking: 'Fala', writing: 'Escrita', grammar: 'Gramática', listening: 'Compreensão oral' };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shortTitle = (it) => it.title.replace(/^(English from Zero|Little Explorers|Speak Now [A-C][12]|Word Power [A-C][12]|Office English A2|Business English [A-C][12]|Exam Skills [A-C][12]|Test Skills( B1)?|Travel Stories B1|English for Travelers A1|Advanced Communication C1|Mastery C2):\s*/, '')
    .replace(/\s+[A-C][12]$/, '').replace(/ — .*/, '');

  const COVERS = window.HUB_COVERS || {};
  const coverHTML = (it) => {
    const art = COVERS[it.id];
    return `<div class="cov cov--${it.collection} lv-${it.level}${art ? ` has-art ink-${art.ink}` : ''}">${art ? `<div class="cov__art" style="background-image:url('capas/${art.file}')"></div>` : ''}<div class="cov__inner">
      <span class="cov__series">${esc(SERIES[it.collection])}</span>
      <span class="cov__title">${esc(shortTitle(it))}</span>
      <span class="cov__level">${it.level}</span>
      <span class="cov__brand">Wise Wolf Hub</span></div></div>`;
  };
  const bookHTML = (it) => `<button class="book" type="button" data-id="${it.id}" aria-label="${esc(it.title)}, nível ${it.level}">
      <div class="book__back cov cov--${it.collection}"></div>
      <div class="book__spine cov cov--${it.collection} lv-${it.level}"><span>${esc(shortTitle(it))}</span></div>
      <div class="book__pages"></div>
      <div class="book__front">${coverHTML(it)}</div></button>`;
  window.HubProto = { bookHTML, coverHTML, SERIES, LEVEL, SKILL, shortTitle, esc };

  const byId = Object.fromEntries((window.HUB_CATALOG || []).map((it) => [it.id, it]));

  // Livro abrindo (diálogo acessível)
  const reader = document.querySelector('.reader');
  let lastFocus = null;
  const openBook = (id) => {
    const it = byId[id]; if (!it || !reader) return;
    lastFocus = document.activeElement;
    reader.querySelector('.reader__cover').innerHTML = `${coverHTML(it)}<div class="reader__endpaper">${esc(SERIES[it.collection])}</div>`;
    reader.querySelector('.reader__cover').style.setProperty('--w', 'min(300px, 38vw)');
    reader.querySelector('.reader__page').innerHTML = `<span class="kicker" style="color:inherit;opacity:.7">${esc(SERIES[it.collection])} · ${it.level} ${LEVEL[it.level]}</span>
      <h3 id="reader-title">${esc(it.title)}</h3>
      <div style="display:flex;flex-wrap:wrap;gap:6px">${it.skills.map((s) => `<span class="chip">${SKILL[s] || s}</span>`).join('')}</div>
      <p style="font-size:14px;opacity:.85">Aula pronta com leitura, prática e gabarito. Use como está, imprima com o seu logo ou envie ao aluno sem cadastro.</p>
      <div class="reader__actions"><button class="btn btn--primary">Abrir aula</button><button class="btn" style="background:transparent;color:inherit;border-color:oklch(0.8 0.01 85)">Enviar ao aluno</button></div>`;
    reader.classList.add('is-open'); reader.removeAttribute('hidden');
    requestAnimationFrame(() => reader.classList.add('is-opened'));
    reader.querySelector('.reader__close').focus();
  };
  const closeBook = () => { reader?.classList.remove('is-open', 'is-opened'); lastFocus?.focus?.(); };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.book[data-id]'); if (b && !b.closest('.stack')) openBook(b.dataset.id);
    if (e.target.closest('.reader__close') || e.target === reader) closeBook();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBook(); });

  // Estante
  const shelves = document.querySelector('[data-shelves]');
  if (shelves) {
    const state = { group: 'level', skill: '', theme: '', age: '' };
    const render = () => {
      const items = window.HUB_CATALOG.filter((it) => (!state.skill || it.skills.includes(state.skill)) && (!state.theme || it.theme === state.theme) && (!state.age || it.age === state.age || it.age === 'all'));
      const keys = state.group === 'level' ? ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] : Object.keys(SKILL);
      document.querySelector('[data-count]').textContent = `${items.length} de ${window.HUB_CATALOG.length} aulas`;
      shelves.innerHTML = keys.map((k) => {
        const row = items.filter((it) => (state.group === 'level' ? it.level === k : it.skills.includes(k)));
        if (!row.length) return '';
        const label = state.group === 'level' ? `${k} <span class="muted" style="font-family:var(--font-body);font-size:15px;font-weight:600">${LEVEL[k]}</span>` : SKILL[k];
        return `<section class="shelf" aria-label="Prateleira ${state.group === 'level' ? k : SKILL[k]}"><div class="shelf__label"><h2>${label}</h2><span class="muted">${row.length} aulas</span></div>
          <div class="shelf__track">${row.map(bookHTML).join('')}</div><div class="shelf__plank" aria-hidden="true"></div></section>`;
      }).join('');
    };
    document.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => {
      state.group = b.dataset.group; document.querySelectorAll('[data-group]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); render();
    }));
    document.querySelectorAll('[data-filter]').forEach((s) => s.addEventListener('change', () => { state[s.dataset.filter] = s.value; render(); }));
    render();
  }

  // Livros soltos (login, painel)
  document.querySelectorAll('[data-books]').forEach((el) => {
    const ids = el.dataset.books.split(',');
    el.insertAdjacentHTML('beforeend', ids.map((i) => window.HUB_CATALOG[Number(i)]).filter(Boolean).map(bookHTML).join(''));
  });
})();
