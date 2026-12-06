// Engagement : série de jours, objectif de la semaine et badges.
// Données : GET /api/me/engagement/.
// Dépend de dashboardApp.js (apiGet, escapeHtml, animateCount, showToast,
// revealChildren, profileReady, cachedProfile, SECTION_LOADERS) : à charger
// APRÈS lui.

// État partagé avec dashboardApp.js (cartes "Vu", recommandations).
const engagementState = {
  data: null,
  watched: new Set(),
};

const WEEKDAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

function plural(n, word) {
  return `${n.toLocaleString('fr-FR')} ${word}${n > 1 ? 's' : ''}`;
}

// ----- Héros -----

function streakMessage(streak) {
  if (streak.current === 0) return 'Revenez demain pour lancer une série.';
  if (streak.current >= streak.best && streak.current > 1) return 'Record personnel ! Ne cassez pas la chaîne.';
  return `Record : ${plural(streak.best, 'jour')}. Revenez demain pour continuer.`;
}

function renderStreakCard(streak) {
  const el = document.getElementById('hero-streak');
  if (!el) return;
  el.classList.toggle('is-cold', streak.current === 0);
  el.innerHTML = `
    <span class="hero-label">Série en cours</span>
    <div class="hero-value"><i class="fas fa-fire"></i><span id="hero-streak-n">0</span><small>jour${streak.current > 1 ? 's' : ''}</small></div>
    <div class="week-dots" aria-label="Activité de la semaine">
      ${streak.week.map((d, i) => `
        <div class="week-dot${d.active ? ' is-active' : ''}${d.is_today ? ' is-today' : ''}"
             title="${new Date(d.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}${d.active ? ' · actif' : ''}">
          <span>${d.active ? '<i class="fas fa-check"></i>' : ''}</span>${WEEKDAY_LETTERS[i]}
        </div>`).join('')}
    </div>
    <p class="hero-hint">${escapeHtml(streakMessage(streak))}</p>`;
  animateCount(document.getElementById('hero-streak-n'), streak.current, { duration: 700 });

  const side = document.getElementById('sidebar-streak');
  if (side) {
    side.classList.toggle('is-cold', streak.current === 0);
    side.querySelector('strong').textContent = plural(streak.current, 'jour');
    side.querySelector('small').textContent = `Série en cours · record ${streak.best}`;
  }
}

function renderGoalCard(goal) {
  const el = document.getElementById('hero-goal');
  if (!el) return;
  const r = 30;
  const circumference = 2 * Math.PI * r;
  const ratio = Math.min(goal.done / goal.target, 1);
  const left = Math.max(goal.target - goal.done, 0);
  el.innerHTML = `
    <span class="hero-label">Objectif de la semaine</span>
    <div class="goal-ring${goal.reached ? ' is-reached' : ''}">
      <svg viewBox="0 0 74 74" aria-hidden="true">
        <circle class="ring-track" cx="37" cy="37" r="${r}" fill="none" stroke-width="8"></circle>
        <circle class="ring-fill" cx="37" cy="37" r="${r}" fill="none" stroke-width="8"
                stroke-dasharray="${circumference}" stroke-dashoffset="${circumference}"></circle>
      </svg>
      <div class="hero-value">${Math.min(goal.done, goal.target)}<small>/ ${goal.target}</small></div>
    </div>
    <p class="hero-hint">${goal.reached
      ? '<i class="fas fa-circle-check" style="color:var(--success)"></i> Objectif atteint, bravo !'
      : `Encore ${plural(left, 'contenu')} à terminer d'ici dimanche.`}</p>`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.querySelector('.ring-fill').style.strokeDashoffset = String(circumference * (1 - ratio));
  }));
}

// ----- Badges -----

function renderBadgeTile(b) {
  const pct = Math.round((b.progress / b.target) * 100);
  return `
    <div class="badge-tile${b.earned ? '' : ' is-locked'}" title="${escapeHtml(b.description)}">
      <div class="badge-icon"><i class="${b.earned ? escapeHtml(b.icon) : 'fas fa-lock'}"></i></div>
      <strong>${escapeHtml(b.label)}</strong>
      <small>${escapeHtml(b.description)}</small>
      ${b.earned ? '' : `<div class="mini-bar" aria-label="${b.progress} sur ${b.target}"><span style="--p:${pct}%"></span></div>`}
    </div>`;
}

function renderBadges(badges) {
  // Accueil : badges gagnés d'abord, puis les plus proches d'être débloqués.
  const sorted = [...badges].sort((a, b) =>
    (b.earned - a.earned) || (b.progress / b.target - a.progress / a.target));

  const strip = document.getElementById('badges-strip');
  if (strip) {
    // 6 sur l'accueil (gagnés + les plus proches) ; tous dans Progression.
    strip.innerHTML = sorted.slice(0, 6).map(renderBadgeTile).join('');
    revealChildren(strip, 0.05);
  }
  const grid = document.getElementById('badges-grid');
  if (grid) grid.innerHTML = badges.map(renderBadgeTile).join('');
  const count = document.getElementById('badges-count');
  if (count) {
    count.textContent = `${badges.filter((b) => b.earned).length} / ${badges.length} débloqués`;
  }
}

// ----- Chargement & récompenses -----

// Compare l'ancien et le nouvel état pour célébrer ce qui vient d'arriver.
function celebrateChanges(previous, next) {
  if (!previous) return;
  const before = new Set(previous.badges.filter((b) => b.earned).map((b) => b.key));
  next.badges
    .filter((b) => b.earned && !before.has(b.key))
    .forEach((b) => showToast(`Badge débloqué : ${b.label}`, { icon: b.icon, reward: true }));
  if (next.weekly_goal.reached && !previous.weekly_goal.reached) {
    showToast('Objectif de la semaine atteint !', { icon: 'fas fa-bullseye', reward: true });
  }
}

async function refreshEngagement() {
  try {
    const data = await apiGet('/api/me/engagement/');
    const previous = engagementState.data;
    engagementState.data = data;
    engagementState.watched = new Set(data.watched_ids);

    renderStreakCard(data.streak);
    renderGoalCard(data.weekly_goal);
    renderBadges(data.badges);
    celebrateChanges(previous, data);
    document.dispatchEvent(new CustomEvent('engagement:updated', { detail: data }));
    return data;
  } catch (err) {
    console.error('Engagement:', err);
    return null;
  }
}

async function initEngagement() {
  // /api/me/ enregistre la visite du jour : on attend qu'il ait répondu pour
  // que la série et les points incluent aujourd'hui.
  await profileReady;
  const data = await refreshEngagement();

  // Petit rappel discret, seulement quand une série est en cours.
  if (data && cachedProfile && cachedProfile.first_visit_today && data.streak.current > 1) {
    showToast(`${data.streak.current} jours d'affilée, continuez !`, { icon: 'fas fa-fire', reward: true });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (getToken()) initEngagement();
});
