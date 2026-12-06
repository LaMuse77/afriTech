// Section "Statistiques" : affiche les snapshots de /api/site-stats/, groupés.
// - Audience du site : alimentée par `manage.py sync_stats` (Mixpanel).
// - Chaîne YouTube   : alimentée par `manage.py sync_youtube`.
// Dépend de fonctions déjà définies dans dashboardApp.js : apiGet,
// escapeHtml, formatRelativeDate, revealChildren.
// Ce fichier doit être chargé APRÈS dashboardApp.js.

// L'ordre des clés ici = l'ordre d'affichage des cartes.
const STATS_GROUPS = [
  {
    title: 'Audience du site (7 derniers jours)',
    icon: 'fas fa-chart-line',
    hint: 'via Mixpanel · sync_stats',
    metrics: {
      pageviews_7d: { label: 'Pages vues', icon: 'fas fa-eye' },
      video_clicks_7d: { label: 'Clics sur les vidéos', icon: 'fas fa-play-circle' },
      youtube_cta_clicks_7d: { label: 'Clics vers YouTube', icon: 'fab fa-youtube' },
      reserve_clicks_7d: { label: 'Clics « Réserver »', icon: 'fas fa-hand-pointer' },
      event_registrations_7d: { label: 'Réservations confirmées', icon: 'fas fa-calendar-check' },
      newsletter_signups_7d: { label: 'Inscriptions newsletter', icon: 'fas fa-envelope-open-text' },
    },
  },
  {
    title: 'Chaîne YouTube',
    icon: 'fab fa-youtube',
    hint: 'via YouTube · sync_youtube',
    metrics: {
      youtube_subscribers: { label: 'Abonnés', icon: 'fas fa-users' },
      youtube_total_views: { label: 'Vues totales', icon: 'fas fa-eye' },
      youtube_video_count: { label: 'Vidéos publiées', icon: 'fas fa-video' },
      youtube_recent_likes: { label: 'Likes (20 dernières vidéos)', icon: 'fas fa-thumbs-up' },
      youtube_recent_comments: { label: 'Commentaires (20 dernières vidéos)', icon: 'fas fa-comments' },
      youtube_total_likes: { label: 'Likes (toutes les vidéos)', icon: 'fas fa-heart' },
      youtube_total_comments: { label: 'Commentaires (toutes les vidéos)', icon: 'fas fa-comment-dots' },
    },
  },
];

// Taux de conversion calculés à partir de deux métriques déjà présentes.
const STATS_RATIOS = [
  {
    group: 0,
    label: 'Taux de réservation',
    icon: 'fas fa-percent',
    numerator: 'event_registrations_7d',
    denominator: 'reserve_clicks_7d',
    hint: 'Réservations confirmées / clics « Réserver »',
  },
  {
    group: 1,
    label: 'Vues moyennes par vidéo',
    icon: 'fas fa-chart-simple',
    numerator: 'youtube_total_views',
    denominator: 'youtube_video_count',
    hint: 'Vues totales / vidéos publiées',
    format: 'number',
  },
];

function formatStatValue(value) {
  return typeof value === 'number'
    ? value.toLocaleString('fr-FR')
    : escapeHtml(JSON.stringify(value));
}

function renderSiteStatCard(meta, value, hint) {
  return `
    <div class="stat-card stat-card--info">
      <p><i class="${meta.icon}"></i> ${escapeHtml(meta.label)}</p>
      <div class="stat-value">${value}</div>
      <p class="stat-hint">${hint}</p>
    </div>`;
}

function renderStatsGroupTitle(group) {
  return `
    <div class="stats-group-title">
      <i class="${group.icon}"></i> ${escapeHtml(group.title)}
      <span>${escapeHtml(group.hint)}</span>
    </div>`;
}

function renderStatsGroups(snapshots) {
  const byKey = Object.fromEntries(snapshots.map((s) => [s.metric_key, s]));
  const known = new Set();
  let html = '';

  STATS_GROUPS.forEach((group, index) => {
    const cards = Object.entries(group.metrics)
      .filter(([key]) => byKey[key])
      .map(([key, meta]) => {
        known.add(key);
        const snap = byKey[key];
        return renderSiteStatCard(meta, formatStatValue(snap.value),
          `Mis à jour ${formatRelativeDate(snap.fetched_at).toLowerCase()}`);
      });

    STATS_RATIOS.filter((r) => r.group === index).forEach((ratio) => {
      const num = byKey[ratio.numerator];
      const den = byKey[ratio.denominator];
      if (!num || !den || typeof den.value !== 'number' || den.value === 0) return;
      const display = ratio.format === 'number'
        ? Math.round(num.value / den.value).toLocaleString('fr-FR')
        : `${Math.round((num.value / den.value) * 100)} %`;
      cards.push(renderSiteStatCard(ratio, display, escapeHtml(ratio.hint)));
    });

    if (cards.length) html += renderStatsGroupTitle(group) + cards.join('');
  });

  // Métriques ajoutées côté backend mais pas encore déclarées ici.
  const others = snapshots.filter((s) => !known.has(s.metric_key));
  if (others.length) {
    html += renderStatsGroupTitle({ title: 'Autres', icon: 'fas fa-chart-bar', hint: '' });
    html += others.map((s) => renderSiteStatCard(
      { label: s.metric_key || 'Statistique', icon: 'fas fa-chart-bar' },
      formatStatValue(s.value),
      `Mis à jour ${formatRelativeDate(s.fetched_at).toLowerCase()}`,
    )).join('');
  }
  return html;
}

// ----- Engagement des membres (GET /api/admin/engagement/) -----

function renderEngagementTiles(d) {
  const tiles = [
    ['fas fa-user-check', 'Actifs aujourd\'hui', d.active_today, `sur ${d.members_total.toLocaleString('fr-FR')} membres`],
    ['fas fa-users', 'Actifs sur 7 jours', d.active_7d,
      d.members_total ? `${Math.round((d.active_7d / d.members_total) * 100)} % des membres` : '—'],
    ['fas fa-circle-play', 'Contenus terminés', d.completions_7d, '7 derniers jours'],
  ];
  return `<div class="stats-grid">${tiles.map(([icon, label, value, hint]) => `
    <div class="stat-card">
      <p><i class="${icon}"></i> ${escapeHtml(label)}</p>
      <div class="stat-value">${Number(value).toLocaleString('fr-FR')}</div>
      <p class="stat-hint">${escapeHtml(hint)}</p>
    </div>`).join('')}</div>`;
}

// Une seule série → une seule teinte ; valeur exacte au survol (data-tip).
function renderDailyActiveChart(days) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const label = (iso) => new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
  return `
    <div class="panel">
      <div class="section-title"><i class="fas fa-chart-column"></i> Membres actifs par jour</div>
      <div class="col-chart" role="img"
           aria-label="${escapeHtml(days.map((d) => `${label(d.date)} : ${d.count}`).join(', '))}">
        ${days.map((d) => `
          <div class="col" style="--h:${Math.round((d.count / max) * 100)}%"
               data-tip="${escapeHtml(new Date(d.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' }))} · ${d.count} actif${d.count > 1 ? 's' : ''}">
            <span></span>
          </div>`).join('')}
      </div>
      <div class="col-labels">${days.map((d) => `<span>${escapeHtml(label(d.date))}</span>`).join('')}</div>
    </div>`;
}

function renderBarList(title, icon, rows, valueLabel) {
  if (!rows.length) {
    return `
      <div class="panel">
        <div class="section-title"><i class="${icon}"></i> ${escapeHtml(title)}</div>
        <p class="empty-state">Pas encore de données.</p>
      </div>`;
  }
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `
    <div class="panel">
      <div class="section-title"><i class="${icon}"></i> ${escapeHtml(title)}</div>
      <div class="bar-list">
        ${rows.map((r) => `
          <a class="bar-row" ${r.href ? `href="${escapeHtml(r.href)}" target="_blank" rel="noopener"` : ''}
             title="${escapeHtml(r.label)} · ${r.value.toLocaleString('fr-FR')} ${valueLabel}">
            <span class="bar-label">${escapeHtml(r.label)}</span>
            <span class="bar-value">${r.value.toLocaleString('fr-FR')}</span>
            <span class="bar-track"><span class="bar-fill" style="--w:${Math.round((r.value / max) * 100)}%"></span></span>
          </a>`).join('')}
      </div>
    </div>`;
}

async function loadAdminEngagement() {
  const target = document.getElementById('admin-engagement');
  if (!target) return;
  try {
    const d = await apiGet('/api/admin/engagement/');
    target.innerHTML = `
      <div class="stats-group-title" style="margin-bottom:1rem"><i class="fas fa-fire"></i> Engagement des membres
        <span>activité sur le dashboard</span></div>
      ${renderEngagementTiles(d)}
      <div class="admin-grid">
        ${renderDailyActiveChart(d.daily_active)}
        ${renderBarList('Vidéos les plus terminées', 'fas fa-circle-check',
          d.most_completed.map((v) => ({ label: v.title, value: v.completions })), 'membres')}
      </div>
      <div class="admin-grid" style="grid-template-columns:1fr">
        ${renderBarList('Top vidéos YouTube (vues)', 'fab fa-youtube',
          d.top_videos.map((v) => ({ label: v.title, value: v.views, href: v.watch_url })), 'vues')}
      </div>`;
  } catch (err) {
    console.error('Engagement admin:', err);
    target.innerHTML = '';
  }
}

async function loadStatsSection() {
  loadAdminEngagement();
  const grid = document.getElementById('site-stats-grid');
  if (!grid) return;
  try {
    const data = await apiGet('/api/site-stats/');
    // Normalise en tableau, quelle que soit la forme renvoyée par le backend :
    // liste directe, pagination DRF ({results: [...]}), ou objet unique.
    const snapshots = Array.isArray(data)
      ? data
      : (data.results || [data]);

    grid.innerHTML = snapshots.length
      ? renderStatsGroups(snapshots)
      : '<p class="empty-state">Aucune statistique disponible pour le moment. Lancez <code>sync_stats</code> et <code>sync_youtube</code>.</p>';
    if (snapshots.length) revealChildren(grid, 0.08);
  } catch (err) {
    console.error('Stats:', err);
    grid.innerHTML = String(err.message).includes('403')
      ? '<p class="empty-state">Accès réservé aux administrateurs.</p>'
      : '<p class="empty-state">Impossible de charger les statistiques.</p>';
  }
}

SECTION_LOADERS.stats = loadStatsSection;
