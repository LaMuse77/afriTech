// API_BASE et ROUTES viennent de config.js (chargé avant ce fichier).
const TOKEN_KEY = 'afi_token';

function escapeHtml(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function authHeaders() {
  const token = getToken();
  return token ? { Authorization: `Token ${token}` } : {};
}

async function apiGet(path) {
  const res = await fetch(`${API_BASE}${path}`, { headers: authHeaders() });
  if (res.status === 401) {
    logout();
    throw new Error('Non authentifié');
  }
  if (!res.ok) throw new Error(`Erreur API: ${res.status}`);
  return res.json();
}

// Suit la pagination DRF ({count, next, results}, PAGE_SIZE = 12) pour
// récupérer TOUTES les pages. `next` est une URL absolue : on n'en garde que
// chemin + query pour rester sur API_BASE (évite un http:// renvoyé derrière
// le proxy Render, bloqué en mixed content).
async function apiGetAll(path) {
  let data = await apiGet(path);
  if (Array.isArray(data)) return data;
  const items = [...(data.results || [])];
  while (data.next) {
    const next = new URL(data.next, window.location.href);
    data = await apiGet(next.pathname + next.search);
    items.push(...(data.results || []));
  }
  return items;
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  window.location.href = ROUTES.login;
}

// File d'attente : plusieurs récompenses d'affilée (points + badge + niveau)
// s'affichent l'une après l'autre au lieu de s'écraser.
const toastQueue = [];
let toastBusy = false;

function showToast(message, { icon = 'fas fa-bell', reward = false } = {}) {
  toastQueue.push({ message, icon, reward });
  if (!toastBusy) nextToast();
}

function nextToast() {
  const toast = document.getElementById('toast');
  const item = toastQueue.shift();
  if (!toast || !item) { toastBusy = false; return; }
  toastBusy = true;
  toast.classList.toggle('toast--reward', item.reward);
  toast.innerHTML = `<i class="${escapeHtml(item.icon)}"></i><span>${escapeHtml(item.message)}</span>`;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(nextToast, 450);
  }, item.reward ? 3800 : 5000);
}

const prefersReducedMotion =
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function animateCount(el, target, { suffix = '', duration = 1100 } = {}) {
  if (!el) return;
  if (prefersReducedMotion) {
    el.textContent = target.toLocaleString('fr-FR') + suffix;
    return;
  }
  const start = performance.now();
  function tick(now) {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    const value = Math.round(target * eased);
    el.textContent = value.toLocaleString('fr-FR') + suffix;
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// On retire la classe en fin d'animation, sinon le transform reste figé
// et casse les effets de survol.
function revealChildren(container, step = 0.08) {
  if (!container) return;
  Array.from(container.children).forEach((child, i) => {
    child.style.setProperty('--delay', `${i * step}s`);
    child.classList.add('reveal');
    child.addEventListener('animationend', function cleanup() {
      child.classList.remove('reveal');
      child.style.removeProperty('--delay');
    }, { once: true });
  });
}

function formatRelativeDate(isoDate) {
  const diffDays = Math.floor((Date.now() - new Date(isoDate).getTime()) / 86400000);
  if (diffDays <= 0) return "Aujourd'hui";
  if (diffDays < 7) return `Il y a ${diffDays} jour${diffDays > 1 ? 's' : ''}`;
  const weeks = Math.floor(diffDays / 7);
  return `Il y a ${weeks} semaine${weeks > 1 ? 's' : ''}`;
}

function formatEventDate(isoDate) {
  return new Date(isoDate).toLocaleString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long',
    hour: '2-digit', minute: '2-digit',
  });
}

const CATEGORY_BADGES = {
  spotlight: { label: 'CEO & Leaders Spotlight', color: '#a855f7' },
  strategic: { label: 'Strategic Talk', color: '#3b82f6' },
  decoding:  { label: 'Market & Strategy Decoding', color: '#00d4ff' },
  learning:  { label: 'AFI Learning', color: '#22c55e' },
};

// ----- Stat-grid Accueil -----
// stat-contents : depuis /api/me/ (profile.completed_contents)
// stat-events   : total d'événements sur la plateforme (pas juste ceux du membre)
// stat-points   : total de membres actifs de la Communauté

function renderProfileIdentity(profile) {
  const firstName = profile.first_name || profile.username || 'membre';
  document.getElementById('welcome-name').textContent = firstName;
  document.getElementById('avatar').textContent = firstName.charAt(0);
  const dateEl = document.getElementById('welcome-date');
  if (dateEl) {
    dateEl.textContent = new Date().toLocaleDateString('fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long',
    });
  }
  animateCount(document.getElementById('stat-contents'), profile.completed_contents);
}

async function loadTotalEventsStat() {
  try {
    // ?all=true : on veut le total de tous les événements, pas seulement
    // les événements à venir (EventViewSet filtre par défaut sur starts_at
    // >= maintenant). `count` vient de la pagination DRF.
    const data = await apiGet('/api/events/?all=true');
    animateCount(document.getElementById('stat-events'), data.count ?? 0);
  } catch (err) {
    console.error('Total événements:', err);
  }
}

async function loadTotalMembersStat() {
  try {
    const data = await apiGet('/api/community/stats/');
    animateCount(document.getElementById('stat-points'), data.total_members ?? 0);
  } catch (err) {
    console.error('Total membres communauté:', err);
  }
}

const NEW_CONTENT_DAYS = 14;

function isWatched(v) {
  return typeof engagementState !== 'undefined' && engagementState.watched.has(v.youtube_id);
}

function compactNumber(n) {
  return new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
}

function renderVideoCard(v) {
  const badge = CATEGORY_BADGES[v.category] || { label: v.category, color: '#64748b' };
  const thumb = escapeHtml(v.thumbnail_url);
  const watchUrl = escapeHtml(v.watch_url);
  const watched = isWatched(v);
  const isNew = (Date.now() - new Date(v.published_at).getTime()) / 86400000 <= NEW_CONTENT_DAYS;
  const leftTag = watched
    ? '<span class="thumb-pill thumb-pill--watched"><i class="fas fa-check"></i> Vu</span>'
    : (isNew ? '<span class="thumb-pill thumb-pill--new">Nouveau</span>' : '<span></span>');
  return `
    <div class="content-card${watched ? ' is-watched' : ''}" data-card-id="${escapeHtml(v.youtube_id)}">
      <div class="thumbnail" style="--thumb: url('${thumb}')">
        <a href="${watchUrl}" target="_blank" rel="noopener" class="play-overlay"
           aria-label="Regarder « ${escapeHtml(v.title)} »" data-youtube-id="${escapeHtml(v.youtube_id)}">
          <i class="fas fa-play"></i>
        </a>
        <div class="thumb-tags">
          ${leftTag}
          ${v.duration ? `<span class="thumb-pill">${escapeHtml(v.duration)}</span>` : ''}
        </div>
      </div>
      <div class="content-info">
        <span class="badge" style="--badge-color: ${badge.color}">${escapeHtml(badge.label)}</span>
        <h3>${escapeHtml(v.title)}</h3>
        <p class="meta">
          <span><i class="far fa-clock"></i>${formatRelativeDate(v.published_at)}</span>
          ${v.view_count ? `<span><i class="far fa-eye"></i>${compactNumber(v.view_count)} vues</span>` : ''}
        </p>
      </div>
    </div>`;
}

// Envoie le clic sur "Regarder" vers /api/content/<youtube_id>/watch/ pour
// incrémenter completed_contents + community_points côté serveur. Ne bloque
// jamais l'ouverture de la vidéo (lien target="_blank") en attendant la
// réponse, et échoue silencieusement si ça rate (pas critique).
document.addEventListener('click', (e) => {
  const link = e.target.closest('.play-overlay');
  if (!link) return;

  const youtubeId = link.dataset.youtubeId;
  if (!youtubeId) return;

  postJson(`/api/content/${encodeURIComponent(youtubeId)}/watch/`, {})
    .then((res) => {
      if (!res.first_time) return;
      if (cachedProfile) {
        cachedProfile.completed_contents += 1;
        animateCount(document.getElementById('stat-contents'), cachedProfile.completed_contents);
      }
      // Recalcule série / objectif / badges et signale ce qui vient d'être débloqué.
      if (typeof refreshEngagement === 'function') refreshEngagement();
    })
    .catch(() => {});
});

function renderEventDate(iso) {
  const d = new Date(iso);
  return `
    <div class="event-date" aria-hidden="true">
      <b>${d.getDate()}</b>
      <span>${d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}</span>
    </div>`;
}

function formatCountdown(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff < 0) return null;
  const hours = Math.floor(diff / 3600000);
  if (hours < 1) return 'Commence bientôt';
  if (hours < 24) return `Dans ${hours} h`;
  const days = Math.ceil(diff / 86400000);
  return days === 1 ? 'Demain' : `Dans ${days} jours`;
}

function formatEventTime(iso) {
  return new Date(iso).toLocaleString('fr-FR', {
    weekday: 'long', hour: '2-digit', minute: '2-digit',
  });
}

function renderEvent(ev) {
  const statusClass = `status-${ev.status}`;
  const right = ev.status === 'open'
    ? `<a href="${ROUTES.home}#Evenements" class="btn btn-primary btn-sm">Réserver</a>`
    : `<span class="event-status ${statusClass}">${escapeHtml(ev.status_label)}</span>`;
  const countdown = formatCountdown(ev.starts_at);
  return `
    <div class="event-item">
      ${renderEventDate(ev.starts_at)}
      <div class="event-body">
        <strong>${escapeHtml(ev.title)}</strong><br>
        <small>${formatEventTime(ev.starts_at)}${ev.location ? ' • ' + escapeHtml(ev.location) : ''}</small>
        ${countdown ? `<br><span class="countdown">${countdown}</span>` : ''}
      </div>
      ${right}
    </div>`;
}

function renderAdminEvent(ev) {
  const count = ev.reservation_count ?? 0;
  const isPast = new Date(ev.starts_at).getTime() < Date.now();
  const statusTag = isPast
    ? '<span class="event-status status-past">Passé</span>'
    : `<span class="event-status status-${escapeHtml(ev.status)}">${escapeHtml(ev.status_label)}</span>`;
  return `
    <div class="event-item${isPast ? ' event-item--past' : ''}" data-event-id="${ev.id}">
      ${renderEventDate(ev.starts_at)}
      <div class="event-body">
        <strong>${escapeHtml(ev.title)}</strong> ${statusTag}<br>
        <small>${formatEventDate(ev.starts_at)}${ev.location ? ' • ' + escapeHtml(ev.location) : ''}
          • ${count} inscrit${count > 1 ? 's' : ''}</small>
      </div>
      <div class="event-actions">
        <button type="button" class="btn btn-sm btn-ghost" data-action="reservations">
          <i class="fas fa-users"></i> Réservations
        </button>
        <button type="button" class="btn btn-sm btn-ghost" data-action="edit">
          <i class="fas fa-pen"></i> Modifier
        </button>
        <button type="button" class="btn btn-sm btn-danger" data-action="delete">
          <i class="fas fa-trash"></i> Supprimer
        </button>
      </div>
    </div>`;
}

let cachedProfile = null;
let profileReady = null; // Promise résolue quand /api/me/ a répondu (ou échoué)

function isStaff() {
  return !!(cachedProfile && cachedProfile.is_staff);
}

// Sections dont l'API est réservée aux admins (IsAdminUser côté serveur) :
// on masque leur entrée de menu pour les membres normaux.
const STAFF_ONLY_SECTIONS = ['newsletter', 'stats'];

function applyRoleToUi() {
  STAFF_ONLY_SECTIONS.forEach((name) => {
    const link = document.querySelector(`.nav-menu a[data-section="${name}"]`);
    if (link) link.closest('li').hidden = !isStaff();
  });
  const card = document.getElementById('event-create-card');
  if (card) card.hidden = !isStaff();
  const title = document.querySelector('#section-events .section-title');
  if (title && !isStaff()) {
    title.innerHTML = '<i class="fas fa-calendar"></i> Événements à venir';
  }
}

async function loadProfile() {
  try {
    cachedProfile = await apiGet('/api/me/');
  } catch (err) {
    console.error('Profil:', err);
    return;
  }
  renderProfileIdentity(cachedProfile);
  applyRoleToUi();
  if (isStaff()) initEventCreation();

  // Indépendants du profil : si l'un échoue, l'autre carte continue de
  // s'afficher normalement (pas de Promise.all qui ferait tout échouer).
  loadTotalEventsStat();
  loadTotalMembersStat();
}

function renderProfileCard(profile) {
  const card = document.getElementById('profile-card');
  if (!card) return;
  const eng = typeof engagementState !== 'undefined' ? engagementState.data : null;
  const name = profile.first_name || profile.username;
  const rows = [
    ['Email', profile.email || '—'],
    ['Formule', profile.tier_label || '—'],
    ['Contenus terminés', profile.completed_contents],
    ['Événements réservés', profile.events_attended],
    ['Heures de formation', `${profile.training_hours} h`],
  ];
  if (eng) {
    rows.splice(2, 0, ['Série en cours', `${eng.streak.current} j (record ${eng.streak.best} j)`]);
  }
  card.innerHTML = `
    <div class="profile-head">
      <div class="avatar">${escapeHtml(name.charAt(0))}</div>
      <div>
        <strong>${escapeHtml(name)}</strong>
        <small>@${escapeHtml(profile.username)}</small>
      </div>
    </div>
    ${rows.map(([label, value]) => `
      <div class="profile-row">
        <span class="profile-label">${escapeHtml(label)}</span>
        <span class="profile-value">${escapeHtml(value)}</span>
      </div>`).join('')}`;
}

async function loadProfileSection() {
  try {
    const profile = cachedProfile || await apiGet('/api/me/');
    renderProfileCard(profile);
  } catch (err) {
    console.error('Profil (section):', err);
  }
}

let contentCache = [];
let contentPromise = null;

// Un seul chargement (toutes pages) partagé par l'Accueil, Mes Contenus et la
// recherche. En cas d'échec on oublie la promesse pour pouvoir réessayer.
function fetchAllContents() {
  if (!contentPromise) {
    contentPromise = apiGetAll('/api/content/?ordering=-published_at')
      .then((videos) => (contentCache = videos))
      .catch((err) => { contentPromise = null; throw err; });
  }
  return contentPromise;
}

const contentFilters = { category: 'all', hideWatched: false };

function filteredContents() {
  return contentCache.filter((v) =>
    (contentFilters.category === 'all' || v.category === contentFilters.category)
    && !(contentFilters.hideWatched && isWatched(v)));
}

function renderContentFilters() {
  const bar = document.getElementById('content-filters');
  if (!bar) return;
  const counts = {};
  contentCache.forEach((v) => { counts[v.category] = (counts[v.category] || 0) + 1; });
  const chips = [['all', { label: 'Tout', color: null }, contentCache.length]]
    .concat(Object.entries(CATEGORY_BADGES)
      .filter(([key]) => counts[key])
      .map(([key, meta]) => [key, meta, counts[key]]));
  bar.innerHTML = chips.map(([key, meta, n]) => `
    <button type="button" class="chip${contentFilters.category === key ? ' is-active' : ''}" data-category="${key}">
      ${meta.color ? `<span class="dot" style="--badge-color:${meta.color}"></span>` : ''}
      ${escapeHtml(meta.label)} <em>${n}</em>
    </button>`).join('');
}

function renderContentsProgress() {
  const el = document.getElementById('contents-progress');
  if (!el || !contentCache.length) return;
  const seen = contentCache.filter(isWatched).length;
  el.textContent = `${seen} / ${contentCache.length} contenus vus`;
}

function renderContentsGrid() {
  const grid = document.getElementById('contents-full');
  if (!grid) return;
  const items = filteredContents();
  grid.innerHTML = items.length
    ? items.map(renderVideoCard).join('')
    : `<p class="empty-state">${contentCache.length
      ? 'Rien à afficher avec ces filtres. Bravo si vous avez tout vu !'
      : 'Aucun contenu disponible.'}</p>`;
  if (items.length) revealChildren(grid, 0.03);
  renderContentsProgress();
}

function initContentFilters() {
  const bar = document.getElementById('content-filters');
  bar?.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip[data-category]');
    if (!chip) return;
    contentFilters.category = chip.dataset.category;
    renderContentFilters();
    rerunSearchOr(renderContentsGrid);
  });
  document.getElementById('hide-watched')?.addEventListener('change', (e) => {
    contentFilters.hideWatched = e.target.checked;
    rerunSearchOr(renderContentsGrid);
  });
}

// Si une recherche est en cours, on la relance (elle respecte les filtres),
// sinon on réaffiche la vue normale.
function rerunSearchOr(fallback) {
  const input = document.querySelector('.search-wrapper input');
  const q = input ? input.value.trim() : '';
  if (q) runSearch(q); else fallback();
}

async function loadAllContents() {
  const grid = document.getElementById('contents-full');
  if (!grid) return;
  try {
    await fetchAllContents();
    renderContentFilters();
    renderContentsGrid();
  } catch (err) {
    console.error('Contenus:', err);
    grid.innerHTML = '<p class="empty-state">Impossible de charger les contenus.</p>';
  }
}

// Recherche : tri à bulles, avec sortie anticipée si un passage ne fait
// aucun échange.
function bubbleSort(arr, compare) {
  const n = arr.length;
  for (let i = 0; i < n - 1; i++) {
    let swapped = false;
    for (let j = 0; j < n - 1 - i; j++) {
      if (compare(arr[j], arr[j + 1]) > 0) {
        const tmp = arr[j];
        arr[j] = arr[j + 1];
        arr[j + 1] = tmp;
        swapped = true;
      }
    }
    if (!swapped) break;
  }
  return arr;
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function scoreContent(video, q) {
  const title = normalizeText(video.title);
  const category = normalizeText(video.category);
  const description = normalizeText(video.description);

  let score = 0;
  if (title.includes(q)) score += 100;
  if (title.startsWith(q)) score += 50;
  if (category.includes(q)) score += 40;
  if (description.includes(q)) score += 20;
  return score;
}

function scoreEvent(ev, q) {
  const title = normalizeText(ev.title);
  const badge = normalizeText(ev.badge);
  const location = normalizeText(ev.location);
  const description = normalizeText(ev.description);

  let score = 0;
  if (title.includes(q)) score += 100;
  if (title.startsWith(q)) score += 50;
  if (badge.includes(q)) score += 40;
  if (location.includes(q)) score += 40;
  if (description.includes(q)) score += 20;
  return score;
}

const SEARCH_CONFIGS = {
  home: {
    gridId: 'recommendations',
    getItems: () => contentCache,
    resetView: () => renderRecommendations(),
    ensureLoaded: () => (contentCache.length ? null : loadAllContents()),
    score: scoreContent,
    render: renderVideoCard,
    tieBreak: (a, b) => new Date(b.published_at) - new Date(a.published_at),
    revealStep: 0.08,
    label: 'contenu',
  },
  contents: {
    gridId: 'contents-full',
    getItems: () => filteredContents(),
    resetView: () => renderContentsGrid(),
    ensureLoaded: () => (contentCache.length ? null : loadAllContents()),
    score: scoreContent,
    render: renderVideoCard,
    tieBreak: (a, b) => new Date(b.published_at) - new Date(a.published_at),
    revealStep: 0.08,
    label: 'contenu',
  },
  events: {
    gridId: 'events-full',
    getItems: () => eventCache,
    ensureLoaded: () => (eventCache.length ? null : loadAllEvents()),
    score: scoreEvent,
    render: (ev) => (isStaff() ? renderAdminEvent(ev) : renderEvent(ev)),
    tieBreak: (a, b) => new Date(a.starts_at) - new Date(b.starts_at),
    revealStep: 0.1,
    label: 'événement',
  },
};

function getActiveSectionName() {
  const active = document.querySelector('.dashboard-section.active');
  return active ? active.id.replace('section-', '') : null;
}

async function runSearch(query) {
  const section = getActiveSectionName();
  const config = SEARCH_CONFIGS[section];
  if (!config) return;

  const grid = document.getElementById(config.gridId);
  if (!grid) return;

  await config.ensureLoaded();

  const q = normalizeText(query);

  if (!q && config.resetView) {
    config.resetView();
    return;
  }

  if (!q) {
    const items = config.getItems();
    grid.innerHTML = items.length
      ? items.map(config.render).join('')
      : `<p class="empty-state">Aucun ${config.label} disponible.</p>`;
    if (items.length) revealChildren(grid, config.revealStep);
    return;
  }

  const scored = config.getItems()
    .map((item) => ({ item, score: config.score(item, q) }))
    .filter((entry) => entry.score > 0);

  bubbleSort(scored, (a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return config.tieBreak(a.item, b.item);
  });

  grid.innerHTML = scored.length
    ? scored.map((entry) => config.render(entry.item)).join('')
    : `<p class="empty-state">Aucun résultat pour « ${escapeHtml(query)} ».</p>`;
  if (scored.length) revealChildren(grid, config.revealStep);
}

function initSearch() {
  const input = document.querySelector('.search-wrapper input');
  if (!input) return;

  let debounce;
  input.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => runSearch(input.value.trim()), 200);
  });

  input.addEventListener('focus', () => {
    const section = getActiveSectionName();
    const config = SEARCH_CONFIGS[section];
    input.placeholder = config
      ? `Rechercher un ${config.label}…`
      : 'Rechercher…';
  });
}

let adminEventsById = {};
let eventCache = [];

// Admin : tous les événements (CRUD + inscrits). Membre : uniquement les
// événements publics à venir (l'API admin lui renverrait un 403).
async function loadAllEvents() {
  const list = document.getElementById('events-full');
  if (!list) return;
  try {
    await profileReady;
    const staff = isStaff();
    const events = await apiGetAll(staff ? '/api/admin/events/' : '/api/events/');
    eventCache = events;
    adminEventsById = {};
    events.forEach((ev) => { adminEventsById[ev.id] = ev; });
    list.innerHTML = events.length
      ? events.map(staff ? renderAdminEvent : renderEvent).join('')
      : `<p class="empty-state">${staff ? 'Aucun événement.' : 'Aucun événement à venir.'}</p>`;
    if (events.length) revealChildren(list, 0.1);
  } catch (err) {
    console.error('Événements:', err);
    list.innerHTML = '<p class="empty-state">Impossible de charger les événements.</p>';
  }
}

async function sendJson(method, path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
}

const postJson = (path, body) => sendJson('POST', path, body);
const putJson = (path, body) => sendJson('PUT', path, body);

async function deleteResource(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok && res.status !== 204) {
    throw await res.json().catch(() => ({}));
  }
}

function firstApiError(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.detail) return data.detail;
  const firstKey = Object.keys(data)[0];
  const val = data[firstKey];
  const msg = Array.isArray(val) ? val[0] : val;
  return firstKey && msg ? `${firstKey} : ${msg}` : msg;
}

let editingEventId = null; // null = création

function isoToLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    + `T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function startEventEdit(ev) {
  const form = document.getElementById('event-create-form');
  const f = form.elements;
  editingEventId = ev.id;

  f.title.value = ev.title || '';
  f.badge.value = ev.badge || '';
  f.description.value = ev.description || '';
  f.location.value = ev.location || '';
  f.starts_at.value = isoToLocalInput(ev.starts_at);
  f.join_url.value = ev.join_url || '';
  f.status.value = ev.status || 'open';

  document.getElementById('event-form-title').innerHTML =
    '<i class="fas fa-pen"></i> Modifier l\'événement';
  document.getElementById('event-form-subtitle').textContent =
    'Les changements seront répercutés sur la landing.';
  document.getElementById('event-submit-btn').textContent = 'Enregistrer les modifications';
  document.getElementById('event-cancel-btn').hidden = false;
  document.getElementById('event-create-feedback').textContent = '';

  document.getElementById('event-create-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function resetEventForm() {
  const form = document.getElementById('event-create-form');
  editingEventId = null;
  form.reset();
  document.getElementById('event-form-title').innerHTML =
    '<i class="fas fa-plus-circle"></i> Créer un événement';
  document.getElementById('event-form-subtitle').textContent =
    'Il apparaîtra sur la landing et sera ouvert à la réservation.';
  document.getElementById('event-submit-btn').textContent = "Publier l'événement";
  document.getElementById('event-cancel-btn').hidden = true;
}

async function deleteEvent(id) {
  const ev = adminEventsById[id];
  const label = ev ? ev.title : 'cet événement';
  if (!window.confirm(`Supprimer « ${label} » ? Cette action est irréversible.`)) return;
  try {
    await deleteResource(`/api/admin/events/${id}/`);
    showToast('Événement supprimé.');
    if (editingEventId === id) resetEventForm();
    loadAllEvents();
  } catch (data) {
    showToast(firstApiError(data) || 'Suppression impossible.');
  }
}


function initAdminEventList() {
  const list = document.getElementById('events-full');
  if (!list) return;
  list.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const row = btn.closest('[data-event-id]');
    const id = row && row.dataset.eventId;
    if (!id) return;
    if (btn.dataset.action === 'edit' && adminEventsById[id]) {
      startEventEdit(adminEventsById[id]);
    } else if (btn.dataset.action === 'delete') {
      deleteEvent(id);
    } else if (btn.dataset.action === 'reservations') {
      openReservationsModal(id);
    }
  });
}


function initEventCreation() {
  const card = document.getElementById('event-create-card');
  const form = document.getElementById('event-create-form');
  const feedback = document.getElementById('event-create-feedback');
  if (!card || !form) return;

  // Appelé uniquement pour les admins (cf. loadProfile) ; la publication
  // reste de toute façon protégée côté serveur (IsAdminUser).
  card.hidden = false;

  document.getElementById('event-cancel-btn').addEventListener('click', resetEventForm);
  initAdminEventList();

  // form.elements et pas form.title (qui renverrait l'attribut title de l'élément).
  const f = form.elements;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.textContent = '';
    feedback.classList.remove('form-error--success');

    const submitBtn = document.getElementById('event-submit-btn');
    const isEdit = editingEventId != null;
    submitBtn.disabled = true;
    submitBtn.textContent = isEdit ? 'Enregistrement…' : 'Publication…';

    const payload = {
      title: f.title.value.trim(),
      badge: f.badge.value.trim(),
      description: f.description.value.trim(),
      location: f.location.value.trim(),
      starts_at: f.starts_at.value ? new Date(f.starts_at.value).toISOString() : '',
      join_url: f.join_url.value.trim(),
      status: f.status.value,
    };

    try {
      if (isEdit) {
        await putJson(`/api/admin/events/${editingEventId}/`, payload);
        feedback.classList.add('form-error--success');
        feedback.textContent = 'Événement mis à jour.';
        resetEventForm();
      } else {
        await postJson('/api/admin/events/', payload);
        feedback.classList.add('form-error--success');
        feedback.textContent = 'Événement publié. Il est maintenant visible sur la landing.';
        form.reset();
      }
      loadAllEvents();
    } catch (data) {
      feedback.textContent = firstApiError(data) || 'Opération impossible.';
    } finally {
      // Toujours restaurer le libellé selon le mode courant (après succès,
      // resetEventForm a déjà remis le mode création).
      submitBtn.disabled = false;
      submitBtn.textContent = editingEventId != null
        ? 'Enregistrer les modifications'
        : "Publier l'événement";
    }
  });
}

const RECOMMENDATIONS_COUNT = 6;

// Les plus récents que le membre n'a pas encore vus ; complété par les vus
// si tout a été regardé.
function renderRecommendations() {
  const grid = document.getElementById('recommendations');
  if (!grid) return;
  const unseen = contentCache.filter((v) => !isWatched(v));
  const picks = unseen.concat(contentCache.filter(isWatched)).slice(0, RECOMMENDATIONS_COUNT);
  grid.innerHTML = picks.length
    ? picks.map(renderVideoCard).join('')
    : '<p class="empty-state">Aucun contenu disponible.</p>';
  if (picks.length) revealChildren(grid);
}

async function loadVideos() {
  const grid = document.getElementById('recommendations');
  if (!grid) return;
  try {
    await fetchAllContents();
    renderRecommendations();
    const hint = document.getElementById('stat-contents-hint');
    if (hint) hint.textContent = `Sur ${contentCache.length} disponibles`;
  } catch (err) {
    console.error('Vidéos:', err);
    grid.innerHTML = '<p class="empty-state">Impossible de charger les contenus.</p>';
  }
}

// Accueil : les prochains événements publics (à venir uniquement).
async function loadEvents() {
  const list = document.getElementById('events-list');
  if (!list) return;
  try {
    const data = await apiGet('/api/events/');
    const events = (data.results || []).slice(0, 4);
    list.innerHTML = events.length
      ? events.map(renderEvent).join('')
      : '<p class="empty-state">Aucun événement à venir.</p>';
    if (events.length) revealChildren(list, 0.1);
  } catch (err) {
    console.error('Prochains événements:', err);
    list.innerHTML = '<p class="empty-state">Impossible de charger les événements.</p>';
  }
}

// ----- Newsletter -----
// Uniquement les emails saisis dans le formulaire "AFI Weekly" de la landing
// (modèle Subscriber). Les emails de réservation restent dans Événements >
// Réservations : ce sont deux listes distinctes.

function renderSubscriberRow(sub) {
  const statusLabel = sub.is_active ? 'Actif' : 'Désabonné';
  const statusClass = sub.is_active ? 'sub-status--active' : 'sub-status--inactive';
  const date = new Date(sub.subscribed_at).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
  return `
    <tr>
      <td>${escapeHtml(sub.email)}</td>
      <td><span class="sub-status ${statusClass}">${statusLabel}</span></td>
      <td>${escapeHtml(date)}</td>
    </tr>`;
}

async function loadSubscribers() {
  const body = document.getElementById('subscribers-body');
  const summary = document.getElementById('newsletter-summary');
  if (!body) return;
  try {
    const data = await apiGet('/api/newsletter/subscribers/');
    const subs = data.results || [];
    if (summary) {
      const week = subs.filter((s) => Date.now() - new Date(s.subscribed_at).getTime() < 7 * 86400000).length;
      const tiles = [
        ['fas fa-envelope', 'Abonnés', data.count, 'Au total'],
        ['fas fa-circle-check', 'Actifs', data.active_count,
          data.count ? `${Math.round((data.active_count / data.count) * 100)} % de la liste` : '—'],
        ['fas fa-arrow-trend-up', 'Nouveaux', week, '7 derniers jours'],
      ];
      summary.innerHTML = tiles.map(([icon, label, value, hint]) => `
        <div class="stat-card">
          <p><i class="${icon}"></i> ${label}</p>
          <div class="stat-value">${Number(value).toLocaleString('fr-FR')}</div>
          <p class="stat-hint">${hint}</p>
        </div>`).join('');
    }
    body.innerHTML = subs.length
      ? subs.map(renderSubscriberRow).join('')
      : '<tr><td colspan="3" class="empty-state">Aucun abonné pour le moment.</td></tr>';
  } catch (err) {
    console.error('Abonnés newsletter:', err);
    const msg = String(err).includes('403')
      ? 'Accès réservé aux administrateurs.'
      : 'Impossible de charger les abonnés.';
    body.innerHTML = `<tr><td colspan="3" class="empty-state">${msg}</td></tr>`;
  }
}

const SECTION_LOADERS = {
  contents: loadAllContents,
  events: loadAllEvents,
  profile: loadProfileSection,
  newsletter: loadSubscribers,
};
const loadedSections = new Set();

function activateSection(target, links, sections) {
  links.forEach(l => l.classList.toggle('active', l.dataset.section === target));
  sections.forEach(s => s.classList.toggle('active', s.id === `section-${target}`));

  if (target === 'profile') loadedSections.delete('profile');
  if (SECTION_LOADERS[target] && !loadedSections.has(target)) {
    loadedSections.add(target);
    SECTION_LOADERS[target]();
  }

  const searchInput = document.querySelector('.search-wrapper input');
  if (searchInput && searchInput.value.trim() && SEARCH_CONFIGS[target]) {
    runSearch(searchInput.value.trim());
  }
}

function initSidebar() {
  const links = document.querySelectorAll('.nav-menu a[data-section]');
  const sections = document.querySelectorAll('.dashboard-section');

  links.forEach(link => {
    link.setAttribute('href', `#${link.dataset.section}`);
    link.addEventListener('click', (e) => {
      e.preventDefault();
      activateSection(link.dataset.section, links, sections);
    });
  });

  document.querySelectorAll('[data-section-link]').forEach((el) => {
    const go = (e) => {
      e.preventDefault();
      activateSection(el.dataset.sectionLink, links, sections);
      window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') go(e);
    });
  });
}


document.addEventListener('DOMContentLoaded', () => {
  if (!getToken()) {
    logout();
    return;
  }

  initSidebar();
  initSearch();
  initContentFilters();
  document.addEventListener('engagement:updated', () => {
    if (contentCache.length) {
      if (!document.querySelector('.search-wrapper input')?.value.trim()) {
        renderRecommendations();
        if (loadedSections.has('contents')) renderContentsGrid();
      }
      renderContentsProgress();
    }
    if (loadedSections.has('profile') && cachedProfile) renderProfileCard(cachedProfile);
  });
  initReservationsModal(); // ← ajouté
  revealChildren(document.querySelector('.stats-grid'), 0.1);
  profileReady = loadProfile();
  loadVideos();
  loadEvents();

  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', logout);
});

// this is add 
function formatReservationDate(isoDate) {
  return new Date(isoDate).toLocaleString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function renderReservationItem(r) {
  return `
    <div class="reservation-item">
      <div>
        <strong>${escapeHtml(r.full_name || r.name || r.email)}</strong>
        <small>${escapeHtml(r.email || '')}${r.username ? ' • @' + escapeHtml(r.username) : ''}</small>
      </div>
      <small>${formatReservationDate(r.created_at)}</small>
    </div>`;
}

async function openReservationsModal(eventId) {
  const modal = document.getElementById('reservations-modal');
  if (!modal) return;
  const list = modal.querySelector('.reservations-modal__list');
  const title = modal.querySelector('.reservations-modal__title');
  const sub = modal.querySelector('.reservations-modal__sub');

  const ev = adminEventsById[eventId];
  title.textContent = ev ? ev.title : 'Réservations';
  list.innerHTML = '<p class="empty-state">Chargement…</p>';
  modal.classList.add('is-open');

  try {
    const reservations = await apiGetAll(`/api/admin/reservations/?event=${encodeURIComponent(eventId)}`);
    sub.textContent = `${reservations.length} réservation${reservations.length > 1 ? 's' : ''}`;
    list.innerHTML = reservations.length
      ? reservations.map(renderReservationItem).join('')
      : '<p class="empty-state">Aucune réservation pour le moment.</p>';
  } catch (err) {
    console.error('Réservations:', err);
    list.innerHTML = '<p class="empty-state">Impossible de charger les réservations.</p>';
  }
}

function closeReservationsModal() {
  document.getElementById('reservations-modal')?.classList.remove('is-open');
}

function initReservationsModal() {
  const modal = document.getElementById('reservations-modal');
  if (!modal) return;
  modal.querySelector('.reservations-modal__overlay')?.addEventListener('click', closeReservationsModal);
  modal.querySelector('.reservations-modal__close')?.addEventListener('click', closeReservationsModal);
}