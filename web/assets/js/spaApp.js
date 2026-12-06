/* Coquille SPA de la landing : routeur, transitions entre écrans, navigation.

   - Routage par hash (#/formats, #/formats/spotlight) : fonctionne à l'identique
     sous Django, Live Server et l'hébergement statique, sans règle serveur.
   - Les anciennes ancres (#Evenements...) restent valides : le lien du dashboard
     et les liens déjà partagés sont redirigés vers la route correspondante.
   - Chaque écran est un élément [data-view] de index.html.
   - Les animations utilisent l'API Web Animations : aucune dépendance. */
(function () {
  'use strict';

  /* fx : style du rideau (columns, rows ou iris). */
  const SCREENS = [
    { key: 'accueil', path: '', label: 'Accueil', icon: 'fa-house', fx: 'columns', color: '#00381C',
      title: 'Africa Fintech Inside | Média & communauté de la fintech africaine',
      description: "Africa Fintech Inside (AFI) : média et communauté dédiés à la fintech et à la finance africaine. Interviews de CEO, analyses de marché, événements et newsletter hebdomadaire." },
    { key: 'presentation', path: 'presentation', label: 'Présentation', icon: 'fa-compass', fx: 'columns', color: '#002815',
      description: "Découvrez Africa Fintech Inside, la plateforme média et communautaire dédiée à l'écosystème financier africain." },
    { key: 'organisation', path: 'organisation', label: 'Organisation', icon: 'fa-sitemap', fx: 'rows', color: '#4C725F',
      description: "Une équipe pluridisciplinaire d'experts de la finance, de la fintech, des médias et du développement d'écosystèmes." },
    { key: 'formats', path: 'formats', label: 'Formats', icon: 'fa-layer-group', fx: 'columns', color: '#00381C',
      description: 'CEO & Leaders Spotlight, Strategic Talk, Market & Strategy Decoding et AFI Learning : tous les formats AFI.' },
    { key: 'evenements', path: 'evenements', label: 'Événements', icon: 'fa-calendar-days', fx: 'rows', color: '#101828',
      description: "Fintech After Hours, Executive Roundtables, AFI Summit : réservez votre place aux événements AFI." },
    { key: 'partenaires', path: 'partenaires', label: 'Partenaires', icon: 'fa-handshake', fx: 'columns', color: '#4C725F',
      description: 'Les organisations qui accompagnent AFI dans la transformation financière du continent.' },
    { key: 'actualites', path: 'actualites', label: 'Actualités', icon: 'fa-circle-play', fx: 'rows', color: '#0b0f19',
      description: 'Les dernières vidéos et analyses de la chaîne YouTube Africa Fintech Inside.' },
    { key: 'newsletter', path: 'newsletter', label: 'AFI Weekly', icon: 'fa-envelope-open-text', fx: 'iris', color: '#002815',
      description: "Recevez chaque semaine les analyses, actualités clés et opportunités de l'écosystème." },
    { key: 'contact', path: 'contact', label: 'Contact', icon: 'fa-comments', fx: 'columns', color: '#101828',
      description: 'Suivez Africa Fintech Inside sur vos réseaux préférés.' },
  ];

  const NOT_FOUND = {
    key: 'introuvable', path: 'introuvable', label: 'Page introuvable', icon: 'fa-compass',
    fx: 'columns', color: '#101828', description: "Cette page n'existe pas.",
  };

  const LEGACY_ANCHORS = { hero: '', partenaire: 'partenaires' };

  /* Éléments qui apparaissent en fondu quand ils entrent à l'écran. */
  const REVEAL_SELECTOR = [
    '.hero-badge', '.hero-title', '#Hero h2', '#Hero p', '.hero-cta .btn',
    '.section-header-center', '.section-title-block', '.text-rich p', '.org-text',
    '.ambition-box', '.slice-item', '.service-card', '.format-card', '.carousel',
    '.center-action', '.newsletter-box', '.social-links li', '.video-card',
    '.format-hero > *', '.back-link', '.not-found > *',
  ].join(',');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const byId = (id) => document.getElementById(id);

  const main = byId('contenu');
  const curtain = byId('route-curtain');
  const curtainLabel = byId('route-curtain-label');
  const curtainIcon = byId('route-curtain-icon');
  const pager = byId('view-pager');
  const sheet = byId('nav-sheet');
  const navRight = document.querySelector('.main-header .right');
  const indicator = byId('nav-indicator');
  const progress = byId('scroll-progress');
  const appTitle = byId('app-title');
  const metaDescription = document.querySelector('meta[name="description"]');

  const scrollMemory = new Map();
  let current = null;
  let target = null;
  let transitioning = false;
  let restoreScroll = false;
  let clickOrigin = null;

  /* ---------- Résolution des routes ---------- */

  function formatCard(slug) {
    return document.querySelector(`.format-card[data-format="${CSS.escape(slug)}"]`);
  }

  function formatRoute(slug) {
    const card = formatCard(slug);
    if (!card) return null;
    const label = card.querySelector('h3').textContent.trim();
    return {
      key: `formats/${slug}`,
      path: `formats/${slug}`,
      view: 'format',
      nav: 'formats',
      slug,
      label,
      icon: card.dataset.icon,
      fx: 'iris',
      color: '#0b0f19',
      description: card.querySelector('p').textContent.trim(),
    };
  }

  function plainRoute(screen) {
    return { ...screen, view: screen.key, nav: screen.key };
  }

  function resolve(hash) {
    let raw = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
    try { raw = decodeURIComponent(raw); } catch (err) { raw = '\0'; }
    let path = raw.toLowerCase();
    if (path in LEGACY_ANCHORS) path = LEGACY_ANCHORS[path];

    const [head, slug, extra] = path.split('/');
    if (head === 'formats' && slug && !extra) {
      return formatRoute(slug) || plainRoute(NOT_FOUND);
    }
    const screen = SCREENS.find((s) => s.path === path);
    return plainRoute(screen || NOT_FOUND);
  }

  const hrefFor = (route) => `#/${route.path}`;

  function orderOf(route) {
    const base = route.key.split('/')[0];
    const index = SCREENS.findIndex((s) => s.key === base);
    return (index < 0 ? SCREENS.length : index) + (route.slug ? 0.5 : 0);
  }

  /* ---------- Apparition des éléments ---------- */

  const revealObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        entries
          .filter((entry) => entry.isIntersecting)
          .forEach((entry, i) => {
            entry.target.style.setProperty('--i', Math.min(i, 8));
            entry.target.classList.add('is-in');
            revealObserver.unobserve(entry.target);
          });
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 })
    : null;

  function reveal(scope) {
    scope.querySelectorAll(REVEAL_SELECTOR).forEach((el) => {
      el.setAttribute('data-reveal', '');
      if (el.classList.contains('is-in')) return;
      if (revealObserver) revealObserver.observe(el);
      else el.classList.add('is-in');
    });
  }

  function resetReveal(scope) {
    if (revealObserver) revealObserver.disconnect();
    scope.querySelectorAll('.is-in').forEach((el) => el.classList.remove('is-in'));
  }

  /* Appelé après une injection de contenu (cartes vidéo de l'API). */
  window.afiReveal = function (scope) {
    if (scope && scope.closest('.view.is-active')) reveal(scope);
  };

  function splitHeroTitle() {
    const title = document.querySelector('.hero-title');
    if (!title) return;
    const text = title.textContent.trim();
    let index = 0;
    title.setAttribute('aria-label', text);
    title.innerHTML = text.split(/\s+/).map((word) => {
      const letters = Array.from(word).map((letter) =>
        `<span class="hero-letter" style="--l:${index++}">${letter}</span>`).join('');
      return `<span class="hero-word" aria-hidden="true">${letters}</span>`;
    }).join(' ');
  }

  /* ---------- Rideau de transition ---------- */

  function curtainPanels() {
    return Array.from(curtain.querySelectorAll('.route-curtain__panel'))
      .filter((panel) => getComputedStyle(panel).display !== 'none');
  }

  function keyframes(fx, closing, direction) {
    if (fx === 'iris') {
      const { x, y } = clickOrigin || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      return closing
        ? [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${radius}px at ${x}px ${y}px)` }]
        : [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.04)' }];
    }
    const axis = fx === 'rows' ? 'X' : 'Y';
    const start = fx === 'rows' ? 'left' : 'bottom';
    const end = fx === 'rows' ? 'right' : 'top';
    const forward = direction >= 0;
    const origin = closing === forward ? start : end;
    return closing
      ? [{ transform: `scale${axis}(0)`, transformOrigin: origin }, { transform: `scale${axis}(1)`, transformOrigin: origin }]
      : [{ transform: `scale${axis}(1)`, transformOrigin: origin }, { transform: `scale${axis}(0)`, transformOrigin: origin }];
  }

  function animatePanels(route, closing, direction) {
    const panels = curtainPanels();
    const frames = keyframes(route.fx, closing, direction);
    const duration = route.fx === 'iris' ? 420 : 320;
    return Promise.all(panels.map((panel, i) => panel.animate(frames, {
      duration,
      delay: (direction >= 0 ? i : panels.length - 1 - i) * 38,
      easing: 'cubic-bezier(0.76, 0, 0.24, 1)',
      fill: 'both',
    }).finished));
  }

  function setCurtainContent(route) {
    curtainLabel.textContent = route.label;
    curtainIcon.className = `fas ${route.icon}`;
  }

  async function cover(route, direction) {
    curtain.dataset.fx = route.fx;
    curtain.style.setProperty('--curtain-color', route.color);
    setCurtainContent(route);
    curtain.hidden = false;
    curtain.classList.add('is-covering');
    await animatePanels(route, true, direction);
  }

  async function uncover(route, direction) {
    curtain.classList.remove('is-covering');
    await animatePanels(route, false, direction);
    curtain.hidden = true;
    curtain.querySelectorAll('.route-curtain__panel').forEach((panel) => {
      panel.getAnimations().forEach((animation) => animation.cancel());
    });
  }

  /* ---------- Affichage d'un écran ---------- */

  function setActiveNav(route) {
    document.querySelectorAll('[data-nav]').forEach((link) => {
      const active = link.dataset.nav === route.nav;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    const inSheet = !!sheet.querySelector(`[data-nav="${route.nav}"]`);
    byId('tab-more').classList.toggle('is-active', inSheet);
    appTitle.textContent = route.slug ? 'Formats' : route.label;
    moveIndicator();
  }

  function moveIndicator() {
    const link = navRight.querySelector('.menu [data-nav].is-active');
    if (!link) {
      indicator.style.opacity = '0';
      return;
    }
    const box = navRight.getBoundingClientRect();
    const rect = link.getBoundingClientRect();
    indicator.style.opacity = '1';
    indicator.style.width = `${rect.width}px`;
    indicator.style.transform = `translateX(${rect.left - box.left}px)`;
  }

  function renderPager(route) {
    const siblings = route.slug
      ? Array.from(document.querySelectorAll('.format-card')).map((c) => formatRoute(c.dataset.format))
      : SCREENS.map(plainRoute);
    const index = siblings.findIndex((s) => s.key === route.key);
    if (index < 0) {
      pager.hidden = true;
      pager.innerHTML = '';
      return;
    }

    const link = (item, rel, caption, arrow) => (item ? `
      <a class="view-pager__link view-pager__link--${rel}" href="${hrefFor(item)}" rel="${rel}">
        <small>${caption}</small>
        <strong>${rel === 'prev' ? `<i class="fas ${arrow}"></i> ` : ''}<span></span>${rel === 'next' ? ` <i class="fas ${arrow}"></i>` : ''}</strong>
      </a>` : '<span></span>');

    const prev = siblings[index - 1];
    const next = siblings[index + 1];
    pager.innerHTML = link(prev, 'prev', 'Précédent', 'fa-arrow-left') + link(next, 'next', 'Suivant', 'fa-arrow-right');
    if (prev) pager.querySelector('[rel="prev"] span').textContent = prev.label;
    if (next) pager.querySelector('[rel="next"] span').textContent = next.label;
    pager.hidden = false;
  }

  function fillFormatView(route) {
    const card = formatCard(route.slug);
    byId('format-icon').className = `fas ${route.icon}`;
    byId('format-kicker').textContent = `Format ${card.dataset.number}`;
    byId('format-title').textContent = route.label;
    byId('format-lead').textContent = route.description;
    if (window.afiLoadVideos) {
      window.afiLoadVideos(byId('format-videos'), route.slug);
    }
  }

  function closeOverlays() {
    if (sheet.open) sheet.close();
    const openModalClose = document.querySelector('.reserve-modal.is-open [data-reserve-close]');
    if (openModalClose) openModalClose.click();
  }

  function show(route, { focus }) {
    const previous = current;
    if (previous) scrollMemory.set(previous.key, window.scrollY);

    const nextView = document.querySelector(`[data-view="${route.view}"]`);
    document.querySelectorAll('.view.is-active').forEach((view) => {
      resetReveal(view);
      view.classList.remove('is-active');
    });
    nextView.classList.add('is-active');

    if (route.slug) fillFormatView(route);
    renderPager(route);

    document.title = route.title || `${route.label} | Africa Fintech Inside`;
    if (metaDescription) metaDescription.content = route.description;

    const top = restoreScroll ? (scrollMemory.get(route.key) || 0) : 0;
    window.scrollTo({ top, left: 0, behavior: 'instant' });
    current = route;
    updateProgress();

    if (focus) {
      const heading = nextView.querySelector('h1, h2');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
    }
    if (window.afiTrack) {
      // Volontairement distinct de "Page View" : cet événement alimente la
      // statistique du dashboard et doit rester compté une fois par visite.
      window.afiTrack('Screen View', { screen: route.key });
    }
  }

  function startReveal() {
    const view = main.querySelector('.view.is-active');
    if (view) reveal(view);
    if (!pager.hidden) reveal(pager);
  }

  /* ---------- Cycle de navigation ---------- */

  const canAnimate = () => !reduceMotion && !document.hidden && typeof curtain.animate === 'function';

  /* Pendant une transition, seule la dernière destination demandée compte :
     des clics rapides ne provoquent jamais une file d'animations. */
  async function sync() {
    target = resolve(window.location.hash);
    setActiveNav(target);
    closeOverlays();
    if (transitioning) return;
    if (current && current.key === target.key) {
      if (!restoreScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    transitioning = true;
    while (target.key !== current.key) {
      const destination = target;
      const direction = orderOf(destination) >= orderOf(current) ? 1 : -1;
      try {
        if (canAnimate()) await cover(destination, direction);
        const final = target;
        setCurtainContent(final);
        show(final, { focus: true });
        startReveal();
        if (canAnimate() && !curtain.hidden) await uncover(destination, direction);
      } catch (err) {
        // Une animation interrompue ne doit jamais bloquer la navigation.
        console.warn('Transition interrompue:', err);
        curtain.hidden = true;
        if (current.key !== target.key) show(target, { focus: true });
        startReveal();
      }
    }
    transitioning = false;
    restoreScroll = false;
    clickOrigin = null;
  }

  function navigate(hash) {
    window.history.pushState(null, '', hash);
    restoreScroll = false;
    sync();
  }

  /* ---------- Événements globaux ---------- */

  document.addEventListener('click', (event) => {
    const moreTab = event.target.closest('#tab-more');
    if (moreTab) {
      sheet.showModal();
      return;
    }
    if (event.target === sheet || event.target.closest('[data-sheet-close]')) {
      sheet.close();
      return;
    }

    const link = event.target.closest('a[href^="#"]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
    const hash = link.getAttribute('href');

    // Réseaux sociaux dont l'URL n'est pas encore renseignée.
    if (hash === '#') {
      event.preventDefault();
      return;
    }
    if (hash === '#contenu') {
      event.preventDefault();
      const heading = main.querySelector('.view.is-active h1, .view.is-active h2');
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus();
      }
      return;
    }

    event.preventDefault();
    clickOrigin = { x: event.clientX, y: event.clientY };
    if (!event.detail) {
      const rect = link.getBoundingClientRect();
      clickOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    navigate(hrefFor(resolve(hash)));
  });

  function onHistoryChange() {
    restoreScroll = true;
    const route = resolve(window.location.hash);
    if (window.location.hash && window.location.hash !== hrefFor(route)) {
      window.history.replaceState(null, '', hrefFor(route));
    }
    sync();
  }

  window.addEventListener('popstate', onHistoryChange);
  window.addEventListener('hashchange', onHistoryChange);

  let progressQueued = false;
  function updateProgress() {
    progressQueued = false;
    const range = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.transform = `scaleX(${range > 0 ? Math.min(window.scrollY / range, 1) : 0})`;
  }
  window.addEventListener('scroll', () => {
    if (progressQueued) return;
    progressQueued = true;
    requestAnimationFrame(updateProgress);
  }, { passive: true });

  window.addEventListener('resize', () => {
    moveIndicator();
    updateProgress();
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveIndicator);

  /* ---------- Démarrage ---------- */

  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  splitHeroTitle();

  target = resolve(window.location.hash);
  if (window.location.hash && window.location.hash !== hrefFor(target)) {
    window.history.replaceState(null, '', hrefFor(target));
  }
  setActiveNav(target);
  show(target, { focus: false });
  startReveal();

  window.afiRouter = { navigate };
})();
