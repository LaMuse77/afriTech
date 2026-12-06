// API_BASE et ROUTES viennent de config.js (chargé avant ce fichier).

const CATEGORY_BADGES = {
  spotlight: { label: 'CEO & Leaders Spotlight', class: 'badge-spotlight' },
  strategic: { label: 'Strategic Talk', class: 'badge-spotlight' },
  decoding:  { label: 'Market Decoding', class: 'badge-decoding' },
  learning:  { label: 'AFI Learning', class: 'badge-learning' },
};

/** Échappe une chaîne pour une insertion sûre dans du HTML. */
function escapeHtml(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Renvoie une date relative en français (ex: "Il y a 3 jours"). */
function formatRelativeDate(isoDate) {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return "Aujourd'hui";
  if (diffDays < 7) return `Il y a ${diffDays} jour${diffDays > 1 ? 's' : ''}`;

  const diffWeeks = Math.floor(diffDays / 7);
  return `Il y a ${diffWeeks} semaine${diffWeeks > 1 ? 's' : ''}`;
}

function renderVideoCard(video, featured = false) {
  const badge = CATEGORY_BADGES[video.category] || { label: video.category, class: '' };
  const title = escapeHtml(video.title);
  const watchUrl = escapeHtml(video.watch_url);

  return `
    <article class="video-card ${featured ? 'featured-video' : ''}" data-video-id="${escapeHtml(video.youtube_id)}">
      <div class="thumbnail-wrapper">
        <img src="${escapeHtml(video.thumbnail_url)}" alt="${title}" loading="lazy">
        <div class="thumbnail-overlay">
          <a href="${watchUrl}" target="_blank" rel="noopener" class="play-btn-circle" aria-label="Regarder la vidéo">
            <i class="fas fa-play"></i>
          </a>
        </div>
        ${video.duration ? `<span class="video-duration">${escapeHtml(video.duration)}</span>` : ''}
      </div>
      <div class="video-info">
        <div class="meta-top">
          <span class="video-badge ${escapeHtml(badge.class)}">${escapeHtml(badge.label)}</span>
          <span class="video-date">${formatRelativeDate(video.published_at)}</span>
        </div>
        <h3>${title}</h3>
      </div>
    </article>
  `;
}

function renderMessage(text) {
  return `<p class="no-videos">${escapeHtml(text)}</p>`;
}

function renderSkeletons(count) {
  return Array.from({ length: count }, (_, i) => `
    <div class="video-skeleton ${i === 0 ? 'featured-video' : ''}" aria-hidden="true">
      <div class="video-skeleton__thumb"></div>
      <div class="video-skeleton__body"><span></span><span></span></div>
    </div>
  `).join('');
}

/* On demande les pages par numéro plutôt que de suivre `next` : derrière le
   proxy de production, cette URL absolue peut revenir en http. */
async function fetchVideos(category, page = 1) {
  const params = new URLSearchParams({ ordering: '-published_at', page });
  if (category) params.set('category', category);
  const res = await fetch(`${API_BASE}/api/content/?${params}`);
  if (!res.ok) throw new Error(`Erreur API: ${res.status}`);
  const data = await res.json();
  return {
    videos: data.results || [],
    total: data.count || 0,
    hasMore: Boolean(data.next),
  };
}

function renderLoadMore(shown, total) {
  return `
    <div class="load-more">
      <p class="load-more__status" role="status">${shown} vidéos sur ${total}</p>
      <button type="button" class="btn btn-outline load-more__button">Charger plus</button>
    </div>
  `;
}

/* Ajoute les pages suivantes sous les cartes déjà affichées. */
function setupLoadMore(container, category, requestId, firstPage) {
  let page = 1;
  let shown = firstPage.videos.length;
  let total = firstPage.total;

  const box = container.querySelector('.load-more');
  if (!box) return;
  const button = box.querySelector('button');
  const status = box.querySelector('.load-more__status');

  // aria-disabled plutôt que disabled : un bouton désactivé perd le focus clavier.
  const setLoading = (loading, label) => {
    button.setAttribute('aria-disabled', String(loading));
    button.textContent = label;
  };

  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    setLoading(true, 'Chargement…');
    status.textContent = `${shown} vidéos sur ${total}`;

    try {
      const next = await fetchVideos(category, page + 1);
      if (container.afiRequestId !== requestId) return;

      const hadFocus = document.activeElement === button;
      const marker = box.previousElementSibling;
      box.insertAdjacentHTML('beforebegin', next.videos
        .map((video) => renderVideoCard(video, video.is_featured))
        .join(''));

      page += 1;
      shown += next.videos.length;
      total = next.total;
      if (window.afiReveal) window.afiReveal(container);

      if (next.hasMore) {
        status.textContent = `${shown} vidéos sur ${total}`;
        setLoading(false, 'Charger plus');
        return;
      }

      box.remove();
      // Le bouton disparaît : le clavier reprend sur la première nouvelle carte.
      const firstNewLink = marker.nextElementSibling && marker.nextElementSibling.querySelector('a');
      if (hadFocus && firstNewLink) firstNewLink.focus({ preventScroll: true });
    } catch (err) {
      console.error('Erreur lors du chargement des vidéos suivantes:', err);
      if (container.afiRequestId !== requestId) return;
      status.textContent = 'Le chargement a échoué. Vérifiez votre connexion.';
      setLoading(false, 'Réessayer');
    }
  });
}

/* Remplit une grille de vidéos, éventuellement limitée à un format.
   Si l'utilisateur change de format pendant le chargement, seule la dernière
   requête est affichée. */
async function loadVideos(container, category) {
  if (!container) return;

  const requestId = (container.afiRequestId || 0) + 1;
  container.afiRequestId = requestId;
  container.setAttribute('aria-busy', 'true');
  container.innerHTML = renderSkeletons(3);

  let html;
  let firstPage = null;
  try {
    firstPage = await fetchVideos(category);
    const { videos, total, hasMore } = firstPage;
    html = videos.length
      ? videos.map((video, i) => renderVideoCard(video, video.is_featured || i === 0)).join('')
        + (hasMore ? renderLoadMore(videos.length, total) : '')
      : renderMessage(category
        ? 'Aucune vidéo dans ce format pour le moment.'
        : 'Aucune vidéo disponible pour le moment.');
  } catch (err) {
    console.error('Erreur lors du chargement des vidéos:', err);
    html = renderMessage('Impossible de charger les vidéos pour le moment.');
  }

  if (container.afiRequestId !== requestId) return;
  container.innerHTML = html;
  container.removeAttribute('aria-busy');
  if (firstPage) setupLoadMore(container, category, requestId, firstPage);
  if (window.afiReveal) window.afiReveal(container);
}

window.afiLoadVideos = loadVideos;

/* Nombre d'abonnés YouTube du bouton "Rejoindre les X abonnés", mis à jour
   par `manage.py sync_youtube`. En cas d'échec, on garde la valeur du HTML. */
async function loadSubscriberCount() {
  const target = document.getElementById('yt-subscribers');
  if (!target) return;

  try {
    const res = await fetch(`${API_BASE}/api/youtube-stats/`);
    if (!res.ok) throw new Error(`Erreur API: ${res.status}`);
    const stats = await res.json();
    if (typeof stats.youtube_subscribers === 'number') {
      target.textContent = stats.youtube_subscribers.toLocaleString('fr-FR');
    }
  } catch (err) {
    console.error("Erreur lors du chargement du nombre d'abonnés:", err);
  }
}

document.addEventListener('DOMContentLoaded', () => loadVideos(document.getElementById('videos-grid')));
document.addEventListener('DOMContentLoaded', loadSubscriberCount);
