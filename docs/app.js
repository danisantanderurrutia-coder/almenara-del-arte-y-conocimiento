// ============================================================================
// Gestor de proyectos creativos
// ============================================================================

const state = {
  db: null,
  activeTab: 'home',
  selectedEpisodeId: null,
  selectedPageId: null,
  selectedPanelId: null,
  vaultFilter: 'all',
  saveTimer: null,
  UploadCallback: null,
  lightTableFullscreen: false
};

const SHOT_PRESETS = [
  'Plano General Panorámico (Extreme Wide Shot)',
  'Plano Medio (Medium Shot)',
  'Primerísimo Primer Plano (Extreme Close-Up)',
  'Plano Americano (Cowboy Shot)',
  'Sobre el Hombro (Over-the-Shoulder)',
  'Plano Holandés / Inclinado (Dutch Angle)'
];

function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

function getActiveUniverse() {
  if (!state.db || !Array.isArray(state.db.universes)) return null;
  let u = state.db.universes.find((x) => x.id === state.db.activeUniverseId);
  if (!u && state.db.universes.length > 0) {
    u = state.db.universes[0];
    state.db.activeUniverseId = u.id;
  }
  return u;
}

function getActiveEpisode(u) {
  if (!u || !Array.isArray(u.episodes) || u.episodes.length === 0) return null;
  let ep = u.episodes.find((e) => e.id === state.selectedEpisodeId);
  if (!ep) {
    ep = u.episodes[0];
    state.selectedEpisodeId = ep.id;
  }
  return ep;
}

function getActivePage(ep) {
  if (!ep || !Array.isArray(ep.pages) || ep.pages.length === 0) return null;
  let pg = ep.pages.find((p) => p.id === state.selectedPageId);
  if (!pg) {
    pg = ep.pages[0];
    state.selectedPageId = pg.id;
  }
  return pg;
}

function getActivePanel(pg) {
  if (!pg || !Array.isArray(pg.panels) || pg.panels.length === 0) return null;
  let pan = pg.panels.find((p) => p.id === state.selectedPanelId);
  if (!pan) {
    pan = pg.panels[0];
    state.selectedPanelId = pan.id;
  }
  return pan;
}

// ============================================================================
// PERSISTENCIA EN DISCO LOCAL O NAVEGADOR (GITHUB PAGES / ESTÁTICO)
// ============================================================================
const STATIC_DB_STORAGE_KEY = 'almenara_studio_db_v1';

function normalizeAssetUrlsForStatic(db) {
  if (!db || !Array.isArray(db.universes)) return db;
  db.universes.forEach((u) => {
    if (u.bannerUrl && u.bannerUrl.startsWith('/universes/')) {
      u.bannerUrl = '.' + u.bannerUrl;
    }
    if (Array.isArray(u.assets)) {
      u.assets.forEach((a) => {
        if (a && a.url && a.url.startsWith('/universes/')) {
          a.url = '.' + a.url;
        }
      });
    }
  });
  return db;
}

async function loadStudioState() {
  try {
    const res = await fetch('/api/state');
    if (res.ok) {
      const data = await res.json();
      if (data.ok) {
        state.staticMode = false;
        state.db = data.db;
        renderAll();
        return;
      }
    }
  } catch (e) {
    // Fallback to static mode (GitHub Pages)
  }

  state.staticMode = true;
  const savedRaw = localStorage.getItem(STATIC_DB_STORAGE_KEY);
  if (savedRaw) {
    try {
      state.db = normalizeAssetUrlsForStatic(JSON.parse(savedRaw));
      const statusText = document.getElementById('saveStatusText');
      if (statusText) statusText.textContent = 'Guardado en navegador';
      renderAll();
      return;
    } catch (e) {
      // Ignore corrupted localStorage and reload seed JSON
    }
  }

  const resStatic = await fetch('./data/studio-db.json');
  const staticDb = await resStatic.json();
  state.db = normalizeAssetUrlsForStatic(staticDb);
  const statusText = document.getElementById('saveStatusText');
  if (statusText) statusText.textContent = 'Modo web (GitHub Pages)';
  renderAll();
}

function scheduleSave(immediate = false) {
  const statusText = document.getElementById('saveStatusText');
  if (statusText) statusText.textContent = state.staticMode ? 'Guardando...' : 'Guardando en disco...';
  if (state.saveTimer) clearTimeout(state.saveTimer);

  const runSave = async () => {
    if (state.staticMode) {
      try {
        localStorage.setItem(STATIC_DB_STORAGE_KEY, JSON.stringify(state.db));
        if (statusText) statusText.textContent = 'Guardado en navegador';
      } catch (e) {
        if (statusText) statusText.textContent = 'Espacio lleno (exporta JSON)';
      }
      return;
    }
    try {
      const res = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ db: state.db })
      });
      const out = await res.json();
      if (out.ok && statusText) {
        statusText.textContent = 'Sincronizado en disco local';
      }
    } catch (e) {
      if (statusText) statusText.textContent = 'Error al guardar en disco';
    }
  };

  if (immediate) {
    runSave();
  } else {
    state.saveTimer = setTimeout(runSave, 450);
  }
}

// ============================================================================
// CONSTRUCTOR AUTOMÁTICO DE PROMPTS DE IA POR VIÑETA
// ============================================================================
function buildPanelAiPrompt(universe, panel) {
  const parts = [];
  if (universe.aiStylePrompt) parts.push(universe.aiStylePrompt.trim());
  if (panel.shotType) parts.push(panel.shotType.trim());
  if (panel.cameraAngle) parts.push(panel.cameraAngle.trim());

  if (Array.isArray(panel.characterIds) && panel.characterIds.length > 0) {
    panel.characterIds.forEach((cid) => {
      const c = (universe.characters || []).find((ch) => ch.id === cid);
      if (c) {
        parts.push(`Character (${c.name}): ${c.aiPromptTags}`);
      }
    });
  }

  if (panel.actionDescription) {
    parts.push(`Action: ${panel.actionDescription.trim()}`);
  }

  if (panel.locationId) {
    const loc = (universe.locations || []).find((l) => l.id === panel.locationId);
    if (loc) {
      parts.push(`Environment (${loc.name}): ${loc.aiPromptTags}`);
    }
  }

  if (panel.lightingMood) {
    parts.push(`Lighting & atmosphere: ${panel.lightingMood.trim()}`);
  }

  let prompt = parts.filter(Boolean).join(', ');
  const ar = panel.aspectRatio || universe.aspectRatioDefault || '--ar 16:9';
  if (ar) prompt += ` ${ar}`;
  if (universe.negativePrompt) {
    prompt += ` --no ${universe.negativePrompt.trim()}`;
  }
  return prompt;
}

// ============================================================================
// RENDERIZADO GENERAL (OPCIÓN 03: CINEMATIC DIRECTOR'S DECK)
// ============================================================================
const FORMAT_LABELS = { comic: 'Cómic', webtoon: 'Webtoon', novel: 'Novela', poem: 'Poemario' };

function projectCounts(u) {
  if (u.format === 'poem') return [[(u.poems || []).length, 'poemas']];
  return [
    [(u.episodes || []).length, 'capítulos'],
    [(u.characters || []).length, 'personajes'],
    [(u.assets || []).length, 'imágenes']
  ];
}

function selectProject(id) {
  const p = state.db.universes.find((x) => x.id === id);
  if (!p) return;
  state.db.activeUniverseId = id;
  state.selectedEpisodeId = null;
  state.selectedPageId = null;
  state.selectedPanelId = null;
  state.activeTab = p.format === 'poem' ? 'poem' : 'dashboard';
  scheduleSave();
  renderAll();
}

function renderAll() {
  if (!state.db) return;
  const u = getActiveUniverse();
  const isHome = state.activeTab === 'home' || !u;
  if (u && !isHome) {
    if (u.format === 'poem' && state.activeTab !== 'poem') state.activeTab = 'poem';
    if (u.format !== 'poem' && state.activeTab === 'poem') state.activeTab = 'dashboard';
  }
  const tab = isHome ? 'home' : state.activeTab;

  document.documentElement.style.setProperty('--accent', (!isHome && u && u.accentColor) || '#d4d4d8');
  renderBrand();
  renderProjectMenu(u, isHome);

  const sub = document.getElementById('projectTabs');
  sub.classList.toggle('hidden', isHome || !u || u.format === 'poem');
  document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
  document.querySelectorAll('.tab-pane').forEach((pane) => pane.classList.toggle('active', pane.id === `tab-${tab}`));

  if (tab === 'home') renderHome();
  else if (tab === 'poem') renderPoemario(u);
  else if (tab === 'dashboard') renderCinematicDirectorDashboard(u);
  else if (tab === 'timeline') renderTimelineTab(u);
  else if (tab === 'script') renderScriptTab(u);
  else if (tab === 'composer') renderComposerTab(u);
  else if (tab === 'vault') renderVaultTab(u);
}

function renderBrand() {
  const b = window.BRAND ? window.BRAND.get() : null;
  if (!b) return;
  document.getElementById('brandMark').innerHTML = b.svg;
  document.getElementById('brandName').textContent = b.name;
  document.title = b.name;
}

function renderProjectMenu(activeU, isHome) {
  document.getElementById('projectMenuLabel').textContent = isHome || !activeU ? 'Proyectos' : activeU.name;
  const list = document.getElementById('projectMenuList');
  list.innerHTML =
    `<button class="menu-row ${isHome ? 'active' : ''}" data-go="home">Inicio</button><div class="menu-sep"></div>` +
    state.db.universes
      .map(
        (u) => `<button class="menu-row ${!isHome && activeU && u.id === activeU.id ? 'active' : ''}" data-uid="${esc(u.id)}">
          <span class="menu-name">${esc(u.name)}</span><span class="menu-tag">${FORMAT_LABELS[u.format] || ''}</span></button>`
      )
      .join('');
  list.querySelectorAll('[data-uid]').forEach((el) =>
    el.addEventListener('click', () => { closeProjectMenu(); selectProject(el.dataset.uid); })
  );
  list.querySelector('[data-go="home"]').addEventListener('click', () => { closeProjectMenu(); switchTab('home'); });
}

function closeProjectMenu() { document.getElementById('projectMenu').classList.add('hidden'); }

// ============================================================================
// LANDING (ALMENARA DEL ARTE Y EL CONOCIMIENTO — FARO, PORTALES & TOMOS)
// ============================================================================
let homeFormatFilter = 'all';
let homeSearchQuery = '';
let homeViewMode = localStorage.getItem('almenara_view_mode') || 'gallery'; // 'gallery' | 'index'
let homeBeaconActive = localStorage.getItem('almenara_beacon_active') !== 'false';
let homeEpigraph =
  localStorage.getItem('almenara_epigraph_v2') ||
  '«Iluminando la oscuridad del universo a través del pensamiento libre.»';
let beaconRafId = null;
let beaconAngleDeg = 25;

const PORTALS_STORAGE_KEY = 'almenara_knowledge_portals_v1';
const DEFAULT_KNOWLEDGE_PORTALS = [
  {
    id: 'science-lab',
    tag: 'LABORATORIO DE CIENCIA',
    name: 'Science Lab',
    description: 'Investigación científica, experimentos, notas técnicas y modelos de conocimiento.',
    url: 'https://danisantanderurrutia-coder.github.io/knowledge-lab/',
    theme: 'science'
  },
  {
    id: 'ventana-cosmica',
    tag: 'OBSERVATORIO & EXOBIOLOGÍA',
    name: 'Ventana Cósmica',
    description: 'Exploración del universo, fenómenos anómalos, astrobiología y vida extraterrestre.',
    url: 'https://danisantanderurrutia-coder.github.io/ventana-cosmica/',
    theme: 'cosmic'
  }
];

function getKnowledgePortals() {
  try {
    const raw = localStorage.getItem(PORTALS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch (e) {}
  return DEFAULT_KNOWLEDGE_PORTALS.map((p) => Object.assign({}, p));
}

function saveKnowledgePortals(portals) {
  localStorage.setItem(PORTALS_STORAGE_KEY, JSON.stringify(portals));
}

function renderPortalIcon(theme) {
  if (theme === 'science') {
    return `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="24" cy="24" rx="18" ry="7.5" transform="rotate(30 24 24)"/><ellipse cx="24" cy="24" rx="18" ry="7.5" transform="rotate(-30 24 24)"/><ellipse cx="24" cy="24" rx="18" ry="7.5" transform="rotate(90 24 24)"/><circle cx="24" cy="24" r="3.2" fill="currentColor" stroke="none"/></svg>`;
  }
  return `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="10"/><path d="M6 29c5 4.2 14.2 4.4 23.6.5 9.4-3.9 15-10.2 12.4-14.5-1.5-2.5-5.6-3.5-11-2.8"/><circle cx="37" cy="11" r="1.8" fill="currentColor" stroke="none"/><circle cx="11" cy="13" r="1.4" fill="currentColor" stroke="none"/><circle cx="36" cy="37" r="1.3" fill="currentColor" stroke="none"/></svg>`;
}

function formatPortalHost(url) {
  try {
    const u = new URL(url);
    return (u.host + u.pathname).replace(/\/$/, '');
  } catch (e) {
    return url;
  }
}

function openPortalsConfigModal() {
  const portals = getKnowledgePortals();
  const body = `
    <p class="portals-modal-hint">Edita el nombre, la descripción o la URL de GitHub Pages de cada acceso directo cuando renombres o muevas tus repositorios.</p>
    <form id="portalsConfigForm" class="portals-config-form">
      ${portals
        .map(
          (p, i) => `
        <div class="portal-config-block">
          <div class="portal-config-head">Portal ${i + 1} · ${esc(p.theme === 'science' ? 'Ciencia' : 'Cosmos')}</div>
          <label class="form-label">Nombre
            <input type="text" class="form-input" name="name_${i}" value="${esc(p.name)}" required />
          </label>
          <label class="form-label">Etiqueta superior
            <input type="text" class="form-input" name="tag_${i}" value="${esc(p.tag)}" />
          </label>
          <label class="form-label">Descripción
            <input type="text" class="form-input" name="desc_${i}" value="${esc(p.description)}" />
          </label>
          <label class="form-label">URL (GitHub Pages o local)
            <input type="url" class="form-input" name="url_${i}" value="${esc(p.url)}" required />
          </label>
        </div>
      `
        )
        .join('')}
      <div class="modal-actions" style="display:flex;justify-content:space-between;gap:10px;margin-top:16px;">
        <button type="button" id="btnResetPortals" class="btn-secondary btn-sm">Restaurar por defecto</button>
        <div style="display:flex;gap:8px;">
          <button type="button" id="btnCancelPortals" class="btn-secondary btn-sm">Cancelar</button>
          <button type="submit" class="btn-accent btn-sm">Guardar portales</button>
        </div>
      </div>
    </form>
  `;
  openModal('Configurar Portales del Conocimiento', body);

  const form = document.getElementById('portalsConfigForm');
  const btnCancel = document.getElementById('btnCancelPortals');
  const btnReset = document.getElementById('btnResetPortals');

  if (btnCancel) btnCancel.addEventListener('click', closeModal);
  if (btnReset) {
    btnReset.addEventListener('click', () => {
      localStorage.removeItem(PORTALS_STORAGE_KEY);
      closeModal();
      renderHome();
      if (typeof showToast === 'function') showToast('Portales restaurados por defecto');
    });
  }
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const updated = portals.map((p, i) => ({
        id: p.id,
        theme: p.theme,
        name: String(fd.get(`name_${i}`) || p.name).trim(),
        tag: String(fd.get(`tag_${i}`) || p.tag).trim(),
        description: String(fd.get(`desc_${i}`) || p.description).trim(),
        url: String(fd.get(`url_${i}`) || p.url).trim()
      }));
      saveKnowledgePortals(updated);
      closeModal();
      renderHome();
      if (typeof showToast === 'function') showToast('Portales actualizados');
    });
  }
}

// Extrae una vista previa viva según el formato (tríptico de viñetas, versos o capitular de novela)
function renderLiveFormatPreview(u) {
  const assets = Array.isArray(u.assets) ? u.assets : [];

  // 1. CÓMIC / WEBTOON -> Mini-tira de hasta 3 viñetas reales
  if (u.format === 'comic' || u.format === 'webtoon') {
    const stripImgs = [];
    if (u.bannerUrl) stripImgs.push(u.bannerUrl);
    assets.forEach((a) => {
      if (a && a.url && !stripImgs.includes(a.url) && stripImgs.length < 3) {
        stripImgs.push(a.url);
      }
    });

    if (stripImgs.length >= 2) {
      return `
        <div class="pc-live-preview pc-preview-triptych">
          ${stripImgs
            .slice(0, 3)
            .map(
              (url, idx) => `
              <div class="triptych-cell cell-${idx + 1}">
                <img src="${esc(url)}" alt="" loading="lazy" />
              </div>
            `
            )
            .join('')}
          <div class="pc-cover-fade"></div>
          <span class="pc-preview-badge">SECUENCIA · ${stripImgs.length} VIÑETAS</span>
        </div>
      `;
    } else if (stripImgs.length === 1) {
      return `
        <div class="pc-live-preview pc-cover">
          <img src="${esc(stripImgs[0])}" alt="${esc(u.name)}" loading="lazy" />
          <div class="pc-cover-fade"></div>
          <span class="pc-preview-badge">ARTE BASE</span>
        </div>
      `;
    }
  }

  // 2. POEMARIO -> Composición tipográfica de versos en papel oscuro
  if (u.format === 'poem') {
    const firstPoem = Array.isArray(u.poems) && u.poems.length > 0 ? u.poems[0] : null;
    const verses = firstPoem && firstPoem.body
      ? firstPoem.body
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 3)
      : ['En el silencio de la página en blanco', 'aguarda el primer verso su destello.'];

    return `
      <div class="pc-live-preview pc-preview-poem">
        <div class="poem-preview-lines">
          ${verses.map((v) => `<span>${esc(v)}</span>`).join('')}
        </div>
        <span class="pc-preview-badge">LÍRICA · ${(u.poems || []).length} POEMAS</span>
      </div>
    `;
  }

  // 3. NOVELA -> Extracto con Letra Capitular (Drop Cap) + Ilustración sutil de fondo
  if (u.format === 'novel') {
    const firstEp = Array.isArray(u.episodes) && u.episodes[0] ? u.episodes[0] : null;
    const rawProse = firstEp && firstEp.proseContent
      ? firstEp.proseContent.replace(/\[\[ILUSTRACION:[^\]]+\]\]/g, '').trim()
      : u.synopsis || 'En los archivos antiguos, cada capítulo abre una puerta hacia lo desconocido...';
    const cleanExcerpt = rawProse.slice(0, 145) + (rawProse.length > 145 ? '…' : '');
    const firstLetter = cleanExcerpt.charAt(0) || 'A';
    const restText = cleanExcerpt.slice(1);
    const bgUrl = u.bannerUrl || (assets[0] ? assets[0].url : '');

    return `
      <div class="pc-live-preview pc-preview-novel">
        ${bgUrl ? `<div class="novel-preview-bg" style="background-image:url('${esc(bgUrl)}')"></div>` : ''}
        <div class="novel-dropcap-box">
          <span class="novel-dropcap">${esc(firstLetter)}</span>
          <p class="novel-excerpt-text">${esc(restText)}</p>
        </div>
        <span class="pc-preview-badge">MANUSCRITO</span>
      </div>
    `;
  }

  // Fallback minimalista con textura
  return `
    <div class="pc-live-preview pc-cover-minimal">
      <div class="pc-minimal-pattern"></div>
    </div>
  `;
}

// Motor físico del Haz de Faro Giratorio + Iluminación y Sombras Dinámicas sobre botones y tarjetas
function startAlmenaraBeaconEngine() {
  if (beaconRafId) {
    cancelAnimationFrame(beaconRafId);
    beaconRafId = null;
  }

  const stage = document.querySelector('.almenara-landing');
  if (!stage) return;

  const originEl = document.getElementById('almenaraLighthouseOrigin');
  let mouseX = -9999;
  let mouseY = -9999;
  let lastMouseMove = 0;

  stage.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    lastMouseMove = performance.now();
  });

  const tick = (now) => {
    if (state.activeTab !== 'home' || !document.body.contains(stage)) {
      beaconRafId = null;
      return;
    }

    if (homeBeaconActive) {
      // Giro lento y orgánico de faro (360 grados cada ~22 segundos)
      beaconAngleDeg = (beaconAngleDeg + 0.26) % 360;
    }

    const rad = (beaconAngleDeg * Math.PI) / 180;
    stage.style.setProperty('--beacon-angle', `${beaconAngleDeg.toFixed(2)}deg`);

    // Coordenadas de origen de la Almenara (el emblema del faro en la cabecera)
    let ox = window.innerWidth * 0.18;
    let oy = 140;
    if (originEl) {
      const oRect = originEl.getBoundingClientRect();
      ox = oRect.left + oRect.width / 2;
      oy = oRect.top + oRect.height / 2;
    }
    stage.style.setProperty('--beacon-ox', `${ox.toFixed(1)}px`);
    stage.style.setProperty('--beacon-oy', `${oy.toFixed(1)}px`);

    // Vector unitario de dirección del rayo del faro
    // En CSS conic-gradient(from Angle at ox oy), 0deg apunta arriba (0, -1) y gira en sentido horario
    const beamDirX = Math.sin(rad);
    const beamDirY = -Math.cos(rad);

    // Actualizar cada superficie interactiva (.beacon-surface: tarjetas, botones, píldoras)
    const surfaces = stage.querySelectorAll('.beacon-surface');
    const mouseRecentlyMoved = now - lastMouseMove < 2200;

    surfaces.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;

      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const vx = cx - ox;
      const vy = cy - oy;
      const dist = Math.hypot(vx, vy) || 1;
      const ux = vx / dist;
      const uy = vy / dist;

      // Producto escalar entre el vector del haz del faro y el vector hacia el elemento
      const dot = ux * beamDirX + uy * beamDirY;
      // El haz principal barre con un cono suave (dot > 0.72 se ilumina progresivamente hasta 1.0)
      const beamHit = homeBeaconActive ? Math.max(0, (dot - 0.68) / 0.32) : 0;
      const intensity = Math.pow(beamHit, 1.5);

      // Posición de la luz en el borde de la tarjeta orientada hacia el faro
      const lightLocalX = Math.round(r.width / 2 - ux * (r.width * 0.48));
      const lightLocalY = Math.round(r.height / 2 - uy * (r.height * 0.48));

      // Si el usuario está moviendo el ratón cerca, combinamos la luz del ratón con la del faro
      let finalX = lightLocalX;
      let finalY = lightLocalY;
      let mouseBoost = 0;

      if (mouseRecentlyMoved) {
        const mxLocal = mouseX - r.left;
        const myLocal = mouseY - r.top;
        const mDist = Math.hypot(mouseX - cx, mouseY - cy);
        if (mDist < 340) {
          mouseBoost = Math.max(0, 1 - mDist / 340) * 0.85;
          finalX = Math.round(mxLocal * 0.7 + lightLocalX * 0.3);
          finalY = Math.round(myLocal * 0.7 + lightLocalY * 0.3);
        }
      }

      const totalLight = Math.min(1, intensity + mouseBoost);

      // Sombra proyectada en sentido opuesto a la fuente de luz de la Almenara
      const shadowOffsetX = (ux * (6 + intensity * 12)).toFixed(1);
      const shadowOffsetY = (uy * (8 + intensity * 14)).toFixed(1);

      el.style.setProperty('--light-x', `${finalX}px`);
      el.style.setProperty('--light-y', `${finalY}px`);
      el.style.setProperty('--beam-intensity', totalLight.toFixed(3));
      el.style.setProperty('--shadow-x', `${shadowOffsetX}px`);
      el.style.setProperty('--shadow-y', `${shadowOffsetY}px`);
    });

    beaconRafId = requestAnimationFrame(tick);
  };

  beaconRafId = requestAnimationFrame(tick);
}

function renderHome() {
  const c = document.getElementById('tab-home');
  const ps = state.db.universes || [];
  const brand = window.BRAND ? window.BRAND.get() : { name: 'Almenara del Arte y el Conocimiento', svg: '' };
  const portals = getKnowledgePortals();

  const totalChapters = ps.reduce((acc, u) => acc + ((u.episodes || []).length), 0);
  const totalPoems = ps.reduce((acc, u) => acc + ((u.poems || []).length), 0);
  const totalChars = ps.reduce((acc, u) => acc + ((u.characters || []).length), 0);
  const totalAssets = ps.reduce((acc, u) => acc + ((u.assets || []).length), 0);

  const filtered = ps.filter((u) => {
    const matchFormat = homeFormatFilter === 'all' || u.format === homeFormatFilter;
    const q = homeSearchQuery.trim().toLowerCase();
    const matchQuery =
      !q ||
      (u.name || '').toLowerCase().includes(q) ||
      (u.genre || '').toLowerCase().includes(q) ||
      (u.synopsis || '').toLowerCase().includes(q);
    return matchFormat && matchQuery;
  });

  const featured = ps.find((x) => x.id === state.db.activeUniverseId) || ps[0] || null;
  const featuredCover =
    featured && (featured.bannerUrl || (featured.assets && featured.assets[0] && featured.assets[0].url))
      ? featured.bannerUrl || featured.assets[0].url
      : '';

  c.innerHTML = `
    <div class="almenara-landing ${homeBeaconActive ? 'beacon-on' : 'beacon-paused'}">
      <!-- TEXTURA DE PIZARRA DE ROCA OSCURA -->
      <div class="almenara-slate-bg" aria-hidden="true"></div>
      <!-- HAZ DE LUZ GIRATORIO DEL FARO / ALMENARA (CONO ATMOSFÉRICO + NÚCLEO) -->
      <div class="almenara-lighthouse-beam" aria-hidden="true"></div>
      <div class="almenara-lighthouse-core" aria-hidden="true"></div>

      <!-- 1. CABECERA EDITORIAL CON EMBLEMA DE LA ALMENARA Y EPÍGRAFE EDITABLE -->
      <section class="almenara-hero">
        <div class="almenara-hero-left">
          <div class="almenara-crest-row">
            <div id="almenaraLighthouseOrigin" class="almenara-crest-beacon" title="Foco de la Almenara">
              <div class="crest-halo"></div>
              <div class="crest-icon">${brand.svg || '✦'}</div>
            </div>
            <div>
              <div class="almenara-eyebrow">
                <span class="almenara-eyebrow-dot"></span>
                <span>OBSERVATORIO DE ARTE, ESCRITURA &amp; CIENCIA</span>
                <button id="btnToggleBeacon" class="beacon-toggle-pill" title="Pausar o activar el giro del haz de luz del faro">
                  ${homeBeaconActive ? '✦ Faro: Girando' : '◦ Faro: Fijo'}
                </button>
              </div>
              <h1 class="almenara-title">${esc(brand.name)}</h1>
            </div>
          </div>

          <blockquote id="almenaraEpigraphBox" class="almenara-epigraph" title="Haz clic para editar tu epígrafe o lema personal">
            <span>${esc(homeEpigraph)}</span>
            <small class="epigraph-edit-hint">✎ editar lema</small>
          </blockquote>
        </div>

        <div class="almenara-metrics beacon-surface">
          <div class="almenara-metric">
            <strong>${String(ps.length).padStart(2, '0')}</strong>
            <span>Obras</span>
          </div>
          <div class="almenara-metric">
            <strong>${String(totalChapters).padStart(2, '0')}</strong>
            <span>Capítulos</span>
          </div>
          <div class="almenara-metric">
            <strong>${String(totalChars).padStart(2, '0')}</strong>
            <span>Personajes</span>
          </div>
          ${
            totalPoems > 0
              ? `
          <div class="almenara-metric">
            <strong>${String(totalPoems).padStart(2, '0')}</strong>
            <span>Poemas</span>
          </div>`
              : ''
          }
          <div class="almenara-metric">
            <strong>${String(totalAssets).padStart(2, '0')}</strong>
            <span>Grabados</span>
          </div>
        </div>
      </section>

      <!-- 1.5 PORTALES DEL CONOCIMIENTO (SCIENCE LAB & VENTANA CÓSMICA) -->
      <section class="almenara-portals" aria-label="Portales del Conocimiento">
        <div class="almenara-portals-head">
          <div class="almenara-portals-kicker">
            <span class="portals-kicker-dot"></span>
            <span>PORTALES DE CIENCIA &amp; EXPLORACIÓN</span>
          </div>
          <button id="btnConfigPortals" class="portals-config-btn" title="Editar nombres y URLs de los portales">
            ✎ Configurar enlaces
          </button>
        </div>
        <div class="almenara-portals-grid">
          ${portals
            .map(
              (p) => `
            <a
              class="almenara-portal-card beacon-surface portal-theme-${esc(p.theme || 'science')}"
              href="${esc(p.url)}"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div class="portal-card-grid-bg" aria-hidden="true"></div>
              <div class="portal-card-icon">${renderPortalIcon(p.theme)}</div>
              <div class="portal-card-body">
                <span class="portal-card-tag">${esc(p.tag)}</span>
                <h2 class="portal-card-title">${esc(p.name)}</h2>
                <p class="portal-card-desc">${esc(p.description)}</p>
                <div class="portal-card-footer">
                  <span class="portal-card-url">${esc(formatPortalHost(p.url))}</span>
                  <span class="portal-card-cta">Abrir portal <span class="arrow">↗</span></span>
                </div>
              </div>
            </a>
          `
            )
            .join('')}
        </div>
      </section>

      ${
        featured
          ? `
      <!-- 2. BANDA DE OBRA EN CURSO (SPOTLIGHT) -->
      <section class="almenara-spotlight beacon-surface" data-uid="${esc(featured.id)}" style="--card-accent:${esc(featured.accentColor || '#e4e4e7')}">
        ${
          featuredCover
            ? `<div class="spotlight-backdrop" style="background-image:url('${esc(featuredCover)}')"></div>`
            : ''
        }
        <div class="spotlight-content">
          <div class="spotlight-meta">
            <span class="spotlight-tag">TOMO EN CURSO</span>
            <span class="pc-dot" style="background:${esc(featured.accentColor || '#a3a3a3')}"></span>
            <span class="pc-type">${esc(FORMAT_LABELS[featured.format] || 'Obra')}</span>
            ${featured.genre ? `<span class="spotlight-genre">· ${esc(featured.genre)}</span>` : ''}
          </div>
          <h2 class="spotlight-name">${esc(featured.name)}</h2>
          <p class="spotlight-synopsis">
            ${esc(
              featured.synopsis ||
                (featured.format === 'poem' && featured.poems && featured.poems[0]
                  ? featured.poems[0].body.split('\n').slice(0, 2).join(' / ')
                  : 'Continuar la escritura, guion técnico y composición visual de esta obra.')
            )}
          </p>
        </div>
        <div class="spotlight-right">
          <div class="pc-stats">
            ${projectCounts(featured)
              .map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`)
              .join('')}
          </div>
          <span class="spotlight-cta beacon-surface">Continuar obra <span class="arrow">→</span></span>
        </div>
      </section>
      `
          : ''
      }

      <!-- 3. BARRA DE FILTROS, BUSCADOR Y CONMUTADOR DE VISTA (GALERÍA / ÍNDICE) -->
      <div class="almenara-toolbar">
        <div class="almenara-filters">
          ${[
            ['all', 'Todos', ps.length],
            ['comic', 'Cómics', ps.filter((x) => x.format === 'comic').length],
            ['webtoon', 'Webtoons', ps.filter((x) => x.format === 'webtoon').length],
            ['novel', 'Novelas', ps.filter((x) => x.format === 'novel').length],
            ['poem', 'Poemarios', ps.filter((x) => x.format === 'poem').length]
          ]
            .filter(([key, , count]) => key === 'all' || count > 0)
            .map(
              ([key, label, count]) => `
              <button class="almenara-filter-pill beacon-surface ${homeFormatFilter === key ? 'active' : ''}" data-filter="${key}">
                <span>${label}</span>
                <small>${count}</small>
              </button>
            `
            )
            .join('')}
        </div>

        <div class="almenara-toolbar-right">
          <input
            type="text"
            id="homeSearchInput"
            class="almenara-search"
            placeholder="Filtrar catálogo..."
            value="${esc(homeSearchQuery)}"
          />
          <div class="view-mode-switch" role="group" aria-label="Modo de vista">
            <button class="view-mode-btn ${homeViewMode === 'gallery' ? 'active' : ''}" data-view="gallery" title="Vista Galería de Tomos">⊞ Tomos</button>
            <button class="view-mode-btn ${homeViewMode === 'index' ? 'active' : ''}" data-view="index" title="Vista Índice Editorial">≡ Índice</button>
          </div>
          <button class="btn-secondary btn-sm beacon-surface" id="btnHomeNewTop">+ Nuevo proyecto</button>
        </div>
      </div>

      <!-- 4. CATÁLOGO DE OBRAS: MODO GALERÍA DE TOMOS vs. MODO ÍNDICE EDITORIAL -->
      ${
        homeViewMode === 'index'
          ? `
          <div class="almenara-index-table">
            <div class="index-row index-head">
              <span>N.º</span>
              <span>Obra / Título</span>
              <span>Formato</span>
              <span>Género &amp; Notas</span>
              <span>Volumen</span>
              <span></span>
            </div>
            ${filtered
              .map((u, idx) => {
                const cover = u.bannerUrl || (u.assets && u.assets[0] ? u.assets[0].url : '');
                const countsText = projectCounts(u)
                  .map(([n, l]) => `${n} ${l}`)
                  .join(' · ');
                return `
                  <button class="index-row beacon-surface" data-uid="${esc(u.id)}" style="--card-accent:${esc(u.accentColor || '#a1a1aa')}">
                    <span class="index-num">N.º ${String(idx + 1).padStart(2, '0')}</span>
                    <span class="index-title-cell">
                      <span class="pc-dot" style="background:${esc(u.accentColor || '#a3a3a3')}"></span>
                      <strong>${esc(u.name)}</strong>
                    </span>
                    <span class="index-format">${esc(FORMAT_LABELS[u.format] || 'Obra')}</span>
                    <span class="index-genre">${esc(u.genre || u.synopsis || '—')}</span>
                    <span class="index-counts">${esc(countsText)}</span>
                    <span class="index-arrow">→</span>
                    ${
                      cover
                        ? `<div class="index-hover-cover"><img src="${esc(cover)}" alt="" /></div>`
                        : ''
                    }
                  </button>
                `;
              })
              .join('')}
          </div>
          `
          : `
          <div class="project-grid">
            ${filtered
              .map((u, idx) => {
                const poemExcerpt =
                  u.format === 'poem' && Array.isArray(u.poems) && u.poems[0] && u.poems[0].body
                    ? u.poems[0].body
                        .split('\n')
                        .filter((l) => l.trim())
                        .slice(0, 2)
                        .join(' / ')
                    : '';
                const summaryText =
                  u.synopsis ||
                  poemExcerpt ||
                  (u.format === 'poem'
                    ? 'Colección de poemas y versos.'
                    : 'Universo narrativo en desarrollo.');

                return `
                  <button class="project-card beacon-surface" data-uid="${esc(u.id)}" style="--card-accent:${esc(u.accentColor || '#a1a1aa')}">
                    <!-- Lomo de encuadernación estilo edición física Criterion -->
                    <div class="pc-book-spine"></div>

                    <!-- Vista previa viva según el formato (Tríptico de viñetas / Versos / Capitular) -->
                    ${renderLiveFormatPreview(u)}

                    <div class="pc-body">
                      <div class="pc-top">
                        <div class="pc-top-left">
                          <span class="pc-catalog-num">N.º ${String(idx + 1).padStart(2, '0')}</span>
                          <span class="pc-dot" style="background:${esc(u.accentColor || '#a3a3a3')}"></span>
                          <span class="pc-type">${FORMAT_LABELS[u.format] || 'Proyecto'}</span>
                          ${u.genre ? `<span class="pc-genre">· ${esc(u.genre)}</span>` : ''}
                        </div>
                        <span class="pc-arrow">→</span>
                      </div>

                      <div class="pc-name">${esc(u.name)}</div>
                      <p class="pc-synopsis ${u.format === 'poem' && !u.synopsis ? 'is-verse' : ''}">${esc(summaryText)}</p>

                      <div class="pc-foot">
                        <div class="pc-stats">
                          ${projectCounts(u)
                            .map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`)
                            .join('')}
                        </div>
                        <span class="pc-edition-stamp">EDICIÓN LOCAL</span>
                      </div>
                    </div>
                  </button>
                `;
              })
              .join('')}

            <button class="project-card project-new beacon-surface" id="btnHomeNew">
              <span class="pn-plus">+</span>
              <span class="pn-title">Abrir nuevo tomo o proyecto</span>
              <span class="pn-sub">Cómic · Webtoon · Novela · Poemario</span>
            </button>
          </div>
          `
      }
    </div>
  `;

  // Eventos de selección de obra
  c.querySelectorAll('[data-uid]').forEach((el) =>
    el.addEventListener('click', () => selectProject(el.dataset.uid))
  );

  // Filtros por formato
  c.querySelectorAll('[data-filter]').forEach((btn) =>
    btn.addEventListener('click', () => {
      homeFormatFilter = btn.dataset.filter;
      renderHome();
    })
  );

  // Conmutador Galería vs. Índice
  c.querySelectorAll('[data-view]').forEach((btn) =>
    btn.addEventListener('click', () => {
      homeViewMode = btn.dataset.view;
      localStorage.setItem('almenara_view_mode', homeViewMode);
      renderHome();
    })
  );

  // Activar / Pausar el giro del faro
  const btnBeacon = document.getElementById('btnToggleBeacon');
  if (btnBeacon) {
    btnBeacon.addEventListener('click', () => {
      homeBeaconActive = !homeBeaconActive;
      localStorage.setItem('almenara_beacon_active', String(homeBeaconActive));
      renderHome();
    });
  }

  // Editar epígrafe personal con un clic
  const epigraphBox = document.getElementById('almenaraEpigraphBox');
  if (epigraphBox) {
    epigraphBox.addEventListener('click', () => {
      const next = prompt('Edita el epígrafe o lema de tu estudio:', homeEpigraph);
      if (next !== null && next.trim()) {
        homeEpigraph = next.trim();
        localStorage.setItem('almenara_epigraph_v2', homeEpigraph);
        renderHome();
      }
    });
  }

  // Configurar portales de conocimiento (Science Lab / Ventana Cósmica)
  const btnConfigPortals = document.getElementById('btnConfigPortals');
  if (btnConfigPortals) {
    btnConfigPortals.addEventListener('click', openPortalsConfigModal);
  }

  // Buscador instantáneo
  const searchInp = document.getElementById('homeSearchInput');
  if (searchInp) {
    searchInp.addEventListener('input', (e) => {
      homeSearchQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderHome();
      const nextInp = document.getElementById('homeSearchInput');
      if (nextInp) {
        nextInp.focus();
        nextInp.setSelectionRange(pos, pos);
      }
    });
  }

  const btnNew = document.getElementById('btnHomeNew');
  if (btnNew) btnNew.addEventListener('click', () => openUniverseModal(null));
  const btnTopNew = document.getElementById('btnHomeNewTop');
  if (btnTopNew) btnTopNew.addEventListener('click', () => openUniverseModal(null));

  // Iniciar motor de iluminación y sombras del Faro
  startAlmenaraBeaconEngine();
}

// ============================================================================
// POEMARIO
// ============================================================================
function renderPoemario(u) {
  const c = document.getElementById('tab-poem');
  if (!Array.isArray(u.poems)) u.poems = [];
  let sel = u.poems.find((p) => p.id === state.selectedPoemId);
  if (!sel && u.poems.length) { sel = u.poems[0]; state.selectedPoemId = sel.id; }
  c.innerHTML = `
    <div class="poem-layout">
      <aside class="poem-list">
        <div class="poem-list-head"><span>${esc(u.name)}</span>
          <button class="btn-secondary btn-sm" id="btnEditPoemario" title="Ajustes del proyecto">⚙</button></div>
        <button class="btn-accent btn-sm poem-add" id="btnAddPoem">+ Nuevo poema</button>
        ${u.poems.length ? u.poems.map((p, i) => `<button class="poem-item ${sel && p.id === sel.id ? 'active' : ''}" data-pid="${esc(p.id)}"><span class="poem-n">${String(i + 1).padStart(2, '0')}</span>${esc(p.title || 'Sin título')}</button>`).join('') : '<div class="empty-note">Sin poemas todavía.</div>'}
      </aside>
      <section class="poem-editor">
        ${sel ? `
          <input id="poemTitle" class="poem-title" placeholder="Título" value="${esc(sel.title)}" />
          <textarea id="poemBody" class="poem-body" placeholder="Escribe aquí...">${esc(sel.body)}</textarea>
          <div class="poem-foot"><span id="poemMeta">${(sel.body || '').split('\n').filter((l) => l.trim()).length} versos</span>
            <button class="btn-danger btn-sm" id="btnDelPoem">Eliminar poema</button></div>`
        : '<div class="empty-note big">Crea un poema para empezar.</div>'}
      </section>
    </div>`;
  document.getElementById('btnEditPoemario').addEventListener('click', () => openUniverseModal(u));
  document.getElementById('btnAddPoem').addEventListener('click', () => {
    const p = { id: 'poem-' + Date.now(), title: '', body: '', createdAt: new Date().toISOString() };
    u.poems.push(p); state.selectedPoemId = p.id; scheduleSave(); renderPoemario(u);
  });
  c.querySelectorAll('.poem-item').forEach((el) => el.addEventListener('click', () => { state.selectedPoemId = el.dataset.pid; renderPoemario(u); }));
  if (sel) {
    document.getElementById('poemTitle').addEventListener('input', (e) => {
      sel.title = e.target.value; scheduleSave();
      const it = c.querySelector('.poem-item.active'); if (it) it.lastChild.textContent = sel.title || 'Sin título';
    });
    document.getElementById('poemBody').addEventListener('input', (e) => {
      sel.body = e.target.value; scheduleSave();
      document.getElementById('poemMeta').textContent = sel.body.split('\n').filter((l) => l.trim()).length + ' versos';
    });
    document.getElementById('btnDelPoem').addEventListener('click', () => {
      if (!confirm('¿Eliminar este poema?')) return;
      u.poems = u.poems.filter((p) => p.id !== sel.id); state.selectedPoemId = null; scheduleSave(true); renderPoemario(u);
    });
  }
}

// ============================================================================
// 1. PESTAÑA PRINCIPAL: CINEMATIC DIRECTOR'S DECK SHOWCASE (OPCIÓN 03)
// ============================================================================
function renderCinematicDirectorDashboard(u) {
  const container = document.getElementById('tab-dashboard');
  const heroAsset = u.bannerUrl || (u.assets && u.assets[0] ? u.assets[0].url : '');
  const totalPages = (u.episodes || []).reduce((acc, ep) => acc + (ep.pages || []).length, 0);
  const totalPanels = (u.episodes || []).reduce(
    (acc, ep) => acc + (ep.pages || []).reduce((pAcc, pg) => pAcc + (pg.panels || []).length, 0),
    0
  );

  const gp = u.globalPerspective || null;
  const globalPerspectiveHTML = gp
    ? `
    <!-- PERSPECTIVA GLOBAL DE LA HISTORIA -->
    <div class="panel-card" style="margin-bottom:28px;border-color:rgba(245,158,11,0.35);background:linear-gradient(180deg,rgba(20,16,10,0.88),rgba(10,12,18,0.92))">
      <div class="panel-card-header">
        <div class="panel-card-title">🧭 Perspectiva Global de la Historia & Arquitectura Narrativa</div>
        <span class="format-badge">VISIÓN MACRO • ${esc(u.name)}</span>
      </div>

      <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:20px;margin-bottom:18px">
        <div style="display:flex;flex-direction:column;gap:12px">
          <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-left:3px solid var(--accent);border-radius:10px;padding:14px">
            <label style="color:var(--accent)">1. Premisa & Motor del Protagonista</label>
            <p style="font-size:13px;color:#e4e4e7;line-height:1.6">${esc(gp.premise || '')}</p>
          </div>
          <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-left:3px solid #38bdf8;border-radius:10px;padding:14px">
            <label style="color:#38bdf8">2. Estructura Narrativa (In Media Res & Flashback)</label>
            <p style="font-size:13px;color:#e4e4e7;line-height:1.6">${esc(gp.narrativeStructure || '')}</p>
          </div>
          <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-left:3px solid #10b981;border-radius:10px;padding:14px">
            <label style="color:#10b981">3. Dualidad: El Mar vs. El Desierto & Evolución</label>
            <p style="font-size:13px;color:#e4e4e7;line-height:1.6">${esc(gp.dualitiesAndSymbolism || '')}</p>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:12px">
          <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:12px;padding:14px">
            <label style="color:var(--accent)">✦ Pregunta Central & Ejes Filosóficos por Personaje</label>
            <p style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px">${esc(gp.centralQuestion || '')}</p>
            <div style="display:flex;flex-direction:column;gap:8px">
              ${(gp.thematicAxes || [])
                .map(
                  (ax) => `
                  <div style="background:rgba(0,0,0,0.45);border:1px solid var(--border-subtle);border-radius:8px;padding:9px 12px">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
                      <strong style="font-size:12.5px;color:var(--accent)">${esc(ax.pillar)}</strong>
                      <span style="font-family:var(--font-mono);font-size:10.5px;color:#bae6fd">${esc(ax.character)}</span>
                    </div>
                    <div style="font-size:11.5px;color:#cbd5e1">${esc(ax.description)}</div>
                  </div>
                `
                )
                .join('')}
            </div>
          </div>

          ${
            gp.seasonsPlan
              ? `
              <div style="background:rgba(168,85,247,0.1);border:1px solid rgba(168,85,247,0.35);border-radius:10px;padding:12px 14px">
                <label style="color:#c084fc">📚 Proyección de Temporadas y Tomos</label>
                <p style="font-size:12px;color:#e9d5ff;line-height:1.55">${esc(gp.seasonsPlan)}</p>
              </div>
            `
              : ''
          }
        </div>
      </div>
    </div>
    `
    : '';

  container.innerHTML = `
    <!-- HERO BILLBOARD GIGANTE A PANTALLA COMPLETA -->
    <div class="director-hero-billboard" style="background-image:url('${esc(heroAsset)}')">
      <div class="director-hero-content">
        <div style="display:flex;gap:10px;align-items:center">
          <span class="format-badge">${u.format === 'novel' ? 'NOVELA ILUSTRADA' : u.format === 'webtoon' ? 'WEBTOON ORIGINAL' : 'SERIE DE CÓMIC'}</span>
          <span class="genre-pill">${esc(u.genre)}</span>
        </div>
        <h1 class="director-hero-title">${esc(u.name)}</h1>
        <p style="font-size:15px;color:#d4d4d8;line-height:1.6">${esc(u.synopsis)}</p>
        <div style="font-family:var(--font-mono);font-size:11px;color:#d4d4d8;background:rgba(6,6,8,0.85);padding:9px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.08);border-left:3px solid var(--accent)">
          <strong>ADN IA:</strong> ${esc(u.aiStylePrompt)}
        </div>
        <div style="display:flex;gap:12px;margin-top:6px">
          <button class="btn-accent" id="btnDirOpenComposer" style="padding:11px 22px;font-size:13.5px">▶ Abrir Mesa de Maquetación</button>
          <button class="btn-secondary" id="btnDirOpenScript" style="padding:11px 20px;font-size:13.5px;background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.2)">✎ Guion & Prompts IA</button>
          <button class="btn-secondary" id="btnDirEditUniv" style="padding:11px 18px">⚙ Editar ADN Visual</button>
        </div>
      </div>

      <div class="director-hero-stats">
        <div class="hero-stat-pill">
          <strong>${(u.episodes || []).length}</strong>
          <span>Capítulos</span>
        </div>
        <div class="hero-stat-pill">
          <strong>${totalPages}p / ${totalPanels}v</strong>
          <span>Páginas & Viñetas</span>
        </div>
        <div class="hero-stat-pill">
          <strong>${(u.characters || []).length}</strong>
          <span>Personajes IA</span>
        </div>
        <div class="hero-stat-pill">
          <strong>${(u.assets || []).length}</strong>
          <span>Arte en Disco</span>
        </div>
      </div>
    </div>

    ${globalPerspectiveHTML}

    <!-- FILA 1: PÓSTERS DE PERSONAJES (CONCEPT ART CARDS A SANGRE COMPLETA) -->
    <div class="director-section-header">
      <h2 class="director-section-title">✦ Reparto & Concept Art Cards (Consistencia IA)</h2>
      <button class="btn-accent btn-sm" id="btnDirAddChar">+ Nuevo Personaje</button>
    </div>
    <div class="director-poster-row">
      ${(u.characters || [])
        .map((c) => {
          const refAsset = (u.assets || []).find((a) => a.id === c.referenceAssetId) || (u.assets || [])[0];
          const imgUrl = refAsset ? refAsset.url : '';
          return `
            <div class="director-poster-card" data-cid="${esc(c.id)}">
              ${imgUrl ? `<img src="${esc(imgUrl)}" alt="${esc(c.name)}" />` : ''}
              <span class="trading-role-badge">${esc(c.role)}</span>
              ${c.seedOrLora ? `<span class="trading-seed-badge">${esc(c.seedOrLora.split('|')[0])}</span>` : ''}
              <div class="director-poster-gradient">
                <div style="font-family:var(--font-display);font-size:22px;font-weight:800;color:#fff">${esc(c.name)}</div>
                <div style="font-size:11.5px;color:#cbd5e1;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(c.bio)}</div>
                <div style="font-family:var(--font-mono);font-size:10px;color:#7dd3fc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px">${esc(c.aiPromptTags)}</div>
                <div style="display:flex;gap:6px;margin-top:8px">
                  <button class="btn-accent btn-sm btn-dir-copy-char" data-prompt="${esc(c.aiPromptTags)}">Copiar Prompt</button>
                  <button class="btn-secondary btn-sm btn-dir-edit-char" data-cid="${esc(c.id)}">Editar</button>
                  <button class="btn-danger btn-sm btn-dir-del-char" data-cid="${esc(c.id)}">✕</button>
                </div>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>

    <!-- FILA 2: CAPÍTULOS / EPISODIOS Y ESCENARIOS -->
    <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:24px;margin-bottom:28px">
      <div class="panel-card" style="margin-bottom:0">
        <div class="panel-card-header">
          <div class="panel-card-title">📚 Capítulos y Episodios en Producción</div>
          <button class="btn-accent btn-sm" id="btnDirNewEpisode">+ Nuevo Capítulo</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px">
          ${(u.episodes || [])
            .map(
              (ep) => `
              <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:14px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px">
                <div>
                  <div style="font-family:var(--font-display);font-weight:800;font-size:16px">${esc(ep.title)}</div>
                  <div style="font-size:12px;color:var(--text-muted);margin-top:2px">${esc(ep.synopsis || '')}</div>
                  <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent);margin-top:6px">
                    ● ${esc(ep.status || 'En curso')} • ${(ep.pages || []).length} página(s)
                  </div>
                </div>
                <div style="display:flex;gap:8px;flex-shrink:0">
                  <button class="btn-secondary btn-sm btn-open-ep-script" data-epid="${esc(ep.id)}">✎ Guion & IA</button>
                  <button class="btn-accent btn-sm btn-open-ep-composer" data-epid="${esc(ep.id)}">▣ Maquetar</button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="panel-card" style="margin-bottom:0">
        <div class="panel-card-header">
          <div class="panel-card-title">🏛️ Escenarios & Prompts de Ambiente</div>
          <button class="btn-secondary btn-sm" id="btnDirAddLocation">+ Nuevo Escenario</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px">
          ${(u.locations || [])
            .map(
              (loc) => `
              <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:14px;padding:14px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <div style="font-family:var(--font-display);font-weight:800;font-size:15px">${esc(loc.name)}</div>
                  <div style="display:flex;gap:6px">
                    <button class="btn-ghost btn-sm btn-copy-loc-prompt" data-prompt="${esc(loc.aiPromptTags)}">Copiar</button>
                    <button class="btn-secondary btn-sm btn-edit-loc" data-lid="${esc(loc.id)}">Editar</button>
                    <button class="btn-danger btn-sm btn-del-loc" data-lid="${esc(loc.id)}">✕</button>
                  </div>
                </div>
                <p style="font-size:12px;color:var(--text-muted);margin-bottom:8px">${esc(loc.description)}</p>
                <div class="prompt-chip-box">${esc(loc.aiPromptTags)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    </div>

    <!-- FILA 3: TOMAS GENERADAS CON IA EN DISCO -->
    <div class="director-section-header">
      <h2 class="director-section-title">🎬 Últimas Tomas de Arte IA Guardadas en Disco</h2>
      <button class="btn-secondary btn-sm" id="btnDirUploadArt">⬆ Subir Nuevo Arte IA</button>
    </div>
    <div class="director-poster-row">
      ${(u.assets || [])
        .map(
          (a) => `
          <div class="director-poster-card" style="height:250px">
            <img src="${esc(a.url)}" alt="${esc(a.title)}" />
            <span class="trading-seed-badge">${esc(a.category || 'panel')}</span>
            <div class="director-poster-gradient">
              <div style="font-family:var(--font-display);font-size:16px;font-weight:700;color:#fff">${esc(a.title)}</div>
              <div style="font-family:var(--font-mono);font-size:10px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.promptUsed || '')}</div>
            </div>
          </div>
        `
        )
        .join('')}
    </div>
  `;

  document.getElementById('btnDirOpenComposer').addEventListener('click', () => switchTab('composer'));
  document.getElementById('btnDirOpenScript').addEventListener('click', () => switchTab('script'));
  document.getElementById('btnDirEditUniv').addEventListener('click', () => openUniverseModal(u));
  document.getElementById('btnDirAddChar').addEventListener('click', () => openCharacterModal(u, null));
  document.getElementById('btnDirNewEpisode').addEventListener('click', () => openEpisodeModal(u, null));
  document.getElementById('btnDirAddLocation').addEventListener('click', () => openLocationModal(u, null));
  document.getElementById('btnDirUploadArt').addEventListener('click', () => triggerFileUpload(() => renderAll()));

  container.querySelectorAll('.btn-dir-copy-char').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      navigator.clipboard.writeText(btn.dataset.prompt);
      showToast('✦ Prompt del personaje copiado');
    });
  });

  container.querySelectorAll('.btn-dir-edit-char').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const c = (u.characters || []).find((x) => x.id === btn.dataset.cid);
      if (c) openCharacterModal(u, c);
    });
  });

  container.querySelectorAll('.btn-dir-del-char').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      u.characters = (u.characters || []).filter((x) => x.id !== btn.dataset.cid);
      scheduleSave();
      renderAll();
    });
  });

  container.querySelectorAll('.btn-open-ep-script').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedEpisodeId = btn.dataset.epid;
      switchTab('script');
    });
  });
  container.querySelectorAll('.btn-open-ep-composer').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedEpisodeId = btn.dataset.epid;
      switchTab('composer');
    });
  });

  container.querySelectorAll('.btn-copy-loc-prompt').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigator.clipboard.writeText(btn.dataset.prompt);
      showToast('Prompt del escenario copiado');
    });
  });
  container.querySelectorAll('.btn-edit-loc').forEach((btn) => {
    btn.addEventListener('click', () => {
      const loc = (u.locations || []).find((l) => l.id === btn.dataset.lid);
      if (loc) openLocationModal(u, loc);
    });
  });
  container.querySelectorAll('.btn-del-loc').forEach((btn) => {
    btn.addEventListener('click', () => {
      u.locations = (u.locations || []).filter((l) => l.id !== btn.dataset.lid);
      scheduleSave();
      renderAll();
    });
  });
}

// ============================================================================
// 2. PESTAÑA: LÍNEA DE TIEMPO NODAL MULTICARRIL
// ============================================================================
function renderTimelineTab(u) {
  const container = document.getElementById('tab-timeline');
  const events = u.timeline || [];

  const lanesMap = {};
  events.forEach((ev) => {
    const laneName = ev.lane || 'Trama Principal';
    if (!lanesMap[laneName]) lanesMap[laneName] = [];
    lanesMap[laneName].push(ev);
  });
  const laneNames = Object.keys(lanesMap);

  container.innerHTML = `
    <div class="panel-card">
      <div class="panel-card-header">
        <div>
          <div class="panel-card-title">⧖ Mapa Cronológico Nodal — "${esc(u.name)}"</div>
          <small style="color:var(--text-muted)">Nodos conectados por carril narrativo con salto directo al guion de cada episodio</small>
        </div>
        <button id="btnAddTimelineEvent" class="btn-accent">+ Añadir Hito Cronológico</button>
      </div>

      ${
        laneNames.length === 0
          ? `<p style="color:var(--text-muted);padding:20px 0">Aún no hay eventos en la línea de tiempo. Añade el primer hito cronológico.</p>`
          : `<div class="timeline-lanes-container">
              ${laneNames
                .map(
                  (lane) => `
                  <div class="timeline-lane">
                    <div class="timeline-lane-title">⟐ CARRIL NARRATIVO: ${esc(lane)}</div>
                    <div class="timeline-track">
                      ${lanesMap[lane]
                        .map((ev) => {
                          const linkedEp = (u.episodes || []).find((e) => e.id === ev.linkedEpisodeId);
                          return `
                            <div class="timeline-node" style="border-top-color:${esc(ev.color || u.accentColor || '#38bdf8')}">
                              <div class="timeline-date">${esc(ev.dateLabel)}</div>
                              <div class="timeline-node-title">${esc(ev.title)}</div>
                              <div class="timeline-node-desc">${esc(ev.description)}</div>
                              ${
                                linkedEp
                                  ? `<button class="btn-ghost btn-sm btn-jump-ep" data-epid="${esc(linkedEp.id)}" style="text-align:left;color:var(--accent)">↪ Abrir Guion: ${esc(linkedEp.title)}</button>`
                                  : ''
                              }
                              <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:6px">
                                <button class="btn-secondary btn-sm btn-edit-tl" data-tlid="${esc(ev.id)}">Editar</button>
                                <button class="btn-danger btn-sm btn-del-tl" data-tlid="${esc(ev.id)}">✕</button>
                              </div>
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </div>
                `
                )
                .join('')}
            </div>`
      }
    </div>
  `;

  document.getElementById('btnAddTimelineEvent').addEventListener('click', () => openTimelineModal(u, null));

  container.querySelectorAll('.btn-edit-tl').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ev = (u.timeline || []).find((x) => x.id === btn.dataset.tlid);
      if (ev) openTimelineModal(u, ev);
    });
  });

  container.querySelectorAll('.btn-del-tl').forEach((btn) => {
    btn.addEventListener('click', () => {
      u.timeline = (u.timeline || []).filter((x) => x.id !== btn.dataset.tlid);
      scheduleSave();
      renderTimelineTab(u);
    });
  });

  container.querySelectorAll('.btn-jump-ep').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedEpisodeId = btn.dataset.epid;
      switchTab('script');
    });
  });
}

// ============================================================================
// 3. PESTAÑA: GUIONISTA TÉCNICO & PROMPT STUDIO CON PRESETS DE CÁMARA
// ============================================================================
function renderScriptTab(u) {
  const container = document.getElementById('tab-script');
  const ep = getActiveEpisode(u);

  if (!ep) {
    container.innerHTML = `
      <div class="panel-card">
        <p>No hay capítulos en este universo todavía.</p>
        <button id="btnFirstEp" class="btn-accent" style="margin-top:12px">+ Crear Primer Capítulo</button>
      </div>
    `;
    document.getElementById('btnFirstEp').addEventListener('click', () => openEpisodeModal(u, null));
    return;
  }

  const pg = getActivePage(ep);

  container.innerHTML = `
    <div class="script-workspace">
      <div class="episode-sidebar">
        <div class="section-label-row">
          <span class="section-label">CAPÍTULOS</span>
          <button id="btnAddEpScript" class="btn-icon-tiny">+ Cap</button>
        </div>
        <div>
          ${(u.episodes || [])
            .map(
              (item) => `
              <div class="episode-item ${item.id === ep.id ? 'active' : ''}" data-epid="${esc(item.id)}">
                <div style="font-weight:700;font-size:13px">${esc(item.title)}</div>
                <div style="font-size:11px;color:var(--text-muted)">${(item.pages || []).length} pág(s) • ${esc(item.status || '')}</div>
              </div>
            `
            )
            .join('')}
        </div>

        <div class="section-label-row" style="margin-top:18px">
          <span class="section-label">PÁGINAS DEL CAPÍTULO</span>
          <button id="btnAddPageScript" class="btn-icon-tiny">+ Pág</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${(ep.pages || [])
            .map(
              (p) => `
              <button class="btn-secondary btn-sm page-select-btn ${pg && p.id === pg.id ? 'btn-accent' : ''}" data-pgid="${esc(p.id)}">
                Pág ${p.pageNumber} (${(p.panels || []).length}v)
              </button>
            `
            )
            .join('')}
        </div>

        <div style="margin-top:18px;padding-top:12px;border-top:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:8px">
          <button id="btnGoToComposerFromScript" class="btn-accent" style="width:100%;justify-content:center">
            ▣ Abrir en Mesa de Luz
          </button>
          <button id="btnEditEpMeta" class="btn-ghost btn-sm">Editar título / estado</button>
        </div>
      </div>

      <div>
        <div class="panel-card">
          <div class="panel-card-header">
            <div>
              <div class="panel-card-title">${esc(ep.title)}</div>
              <small style="color:var(--text-muted)">${esc(ep.synopsis || '')}</small>
            </div>
            <div style="display:flex;gap:8px;align-items:center">
              <label style="margin:0">Modo:</label>
              <select id="epModeSelect" style="width:220px">
                <option value="comic" ${ep.type === 'comic' ? 'selected' : ''}>Guion de Cómic / Manga</option>
                <option value="webtoon" ${ep.type === 'webtoon' ? 'selected' : ''}>Guion de Webtoon Vertical</option>
                <option value="novel" ${ep.type === 'novel' ? 'selected' : ''}>Novela Ligera Ilustrada</option>
              </select>
            </div>
          </div>

          ${
            ep.historicalContext
              ? `
              <div style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);border-left:4px solid var(--accent);border-radius:10px;padding:12px 14px;margin-bottom:14px">
                <label style="color:var(--accent)">📜 Contexto Histórico, Folclórico y Enfoque Estético del Capítulo</label>
                <div style="font-size:12.5px;color:#e4e4e7;white-space:pre-line;line-height:1.6">${esc(ep.historicalContext)}</div>
              </div>
              `
              : ''
          }

          ${
            ep.type === 'novel' || ep.proseContent
              ? `
              <div style="display:flex;flex-direction:column;gap:12px">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <label>Manuscrito & Guion Literario Completo del Capítulo (Cuadro por Cuadro)</label>
                  <div style="display:flex;gap:8px">
                    <button id="btnInsertNovelAsset" class="btn-secondary btn-sm">+ Insertar Ilustración IA</button>
                    <button id="btnPreviewNovelLayout" class="btn-accent btn-sm">Ver en Mesa de Maquetación</button>
                  </div>
                </div>
                <textarea id="novelProseTextarea" rows="${ep.type === 'novel' ? '15' : '9'}" style="font-size:13.5px;line-height:1.65;font-family:Georgia,serif;padding:14px">${esc(ep.proseContent || '')}</textarea>
              </div>
              `
              : ''
          }
        </div>

        ${
          pg
            ? `
            <div class="panel-card">
              <div class="panel-card-header">
                <div class="panel-card-title">
                  🎬 Página ${pg.pageNumber} — Storyboard & Constructor de Prompts IA (${pg.pageNumber % 2 === 0 ? 'Pág. Par / Izquierda' : 'Pág. Impar / Derecha • Cliffhanger'})
                </div>
                <div style="display:flex;gap:8px">
                  <button id="btnAddPanelToPage" class="btn-accent btn-sm">+ Añadir Viñeta</button>
                  ${
                    (ep.pages || []).length > 1
                      ? `<button id="btnDeleteCurrentPage" class="btn-danger btn-sm">Eliminar Pág ${pg.pageNumber}</button>`
                      : ''
                  }
                </div>
              </div>

              <div id="panelsScriptList">
                ${(pg.panels || [])
                  .map((panel, idx) => {
                    const assembledPrompt = buildPanelAiPrompt(u, panel);
                    const assignedAsset = (u.assets || []).find((a) => a.id === panel.assetId);
                    return `
                      <div class="panel-script-card" data-panid="${esc(panel.id)}">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                          <div style="display:flex;align-items:center;gap:10px">
                            <span class="format-badge">VIÑETA ${idx + 1}</span>
                            <span style="font-size:12px;color:var(--text-muted)">${(panel.bubbles || []).length} bocadillo(s)</span>
                          </div>
                          <div style="display:flex;gap:6px">
                            <button class="btn-secondary btn-sm btn-upload-for-panel" data-panid="${esc(panel.id)}">⬆ Subir Arte IA a Viñeta</button>
                            <button class="btn-danger btn-sm btn-del-panel" data-panid="${esc(panel.id)}">✕</button>
                          </div>
                        </div>

                        <!-- SELECTOR RÁPIDO DE PLANOS DE CÁMARA -->
                        <div class="shot-preset-bar">
                          ${SHOT_PRESETS.map(
                            (sp) =>
                              `<button type="button" class="shot-preset-chip" data-panid="${esc(panel.id)}" data-shot="${esc(sp)}">🎥 ${esc(sp.split('(')[0].trim())}</button>`
                          ).join('')}
                        </div>

                        <div class="panel-script-grid">
                          <div style="display:flex;flex-direction:column;gap:10px">
                            <div class="row-2">
                              <div>
                                <label>Encuadre / Plano de Cámara</label>
                                <input type="text" class="pan-input" data-field="shotType" data-panid="${esc(panel.id)}" value="${esc(panel.shotType || '')}" />
                              </div>
                              <div>
                                <label>Ángulo de Cámara</label>
                                <input type="text" class="pan-input" data-field="cameraAngle" data-panid="${esc(panel.id)}" value="${esc(panel.cameraAngle || '')}" />
                              </div>
                            </div>

                            <div class="row-2">
                              <div>
                                <label>Escenario</label>
                                <select class="pan-select-loc" data-panid="${esc(panel.id)}">
                                  <option value="">-- Sin escenario específico --</option>
                                  ${(u.locations || [])
                                    .map(
                                      (loc) =>
                                        `<option value="${esc(loc.id)}" ${panel.locationId === loc.id ? 'selected' : ''}>${esc(loc.name)}</option>`
                                    )
                                    .join('')}
                                </select>
                              </div>
                              <div>
                                <label>Aspect Ratio (--ar)</label>
                                <input type="text" class="pan-input" data-field="aspectRatio" data-panid="${esc(panel.id)}" value="${esc(panel.aspectRatio || u.aspectRatioDefault || '--ar 16:9')}" />
                              </div>
                            </div>

                            <div>
                              <label>Personajes en Escena (Inyecta su Trading Card en el Prompt)</label>
                              <div class="char-tag-selector">
                                ${(u.characters || [])
                                  .map((c) => {
                                    const isSel = (panel.characterIds || []).includes(c.id);
                                    return `<button type="button" class="char-pill-toggle ${isSel ? 'selected' : ''}" data-panid="${esc(panel.id)}" data-cid="${esc(c.id)}">${isSel ? '✓ ' : '+ '}${esc(c.name)}</button>`;
                                  })
                                  .join('')}
                              </div>
                            </div>

                            <div>
                              <label>Acción Visual de la Viñeta</label>
                              <textarea class="pan-input" data-field="actionDescription" data-panid="${esc(panel.id)}" rows="2">${esc(panel.actionDescription || '')}</textarea>
                            </div>

                            <div>
                              <label>Iluminación y Atmósfera</label>
                              <input type="text" class="pan-input" data-field="lightingMood" data-panid="${esc(panel.id)}" value="${esc(panel.lightingMood || '')}" />
                            </div>
                          </div>

                          <div style="display:flex;flex-direction:column;gap:10px">
                            <div class="assembled-prompt-box">
                              <div style="display:flex;justify-content:space-between;align-items:center">
                                <label style="margin:0;color:#38bdf8">✦ PROMPT IA LISTO PARA GENERAR</label>
                                <button class="btn-accent btn-sm btn-copy-panel-prompt" data-panid="${esc(panel.id)}">Copiar Prompt</button>
                              </div>
                              <div class="assembled-prompt-text" id="prompt-preview-${esc(panel.id)}">${esc(assembledPrompt)}</div>
                            </div>

                            <div style="display:flex;gap:12px;align-items:center;background:var(--bg-card);padding:10px;border-radius:8px;border:1px solid var(--border-subtle)">
                              ${
                                assignedAsset
                                  ? `<img src="${esc(assignedAsset.url)}" style="width:105px;height:76px;object-fit:cover;border-radius:6px;border:1px solid var(--accent)" />`
                                  : `<div style="width:105px;height:76px;border-radius:6px;background:#05070c;display:flex;align-items:center;justify-content:center;font-size:11px;color:#64748b;text-align:center;padding:6px">Sin arte asignado</div>`
                              }
                              <div style="flex:1">
                                <label>Arte IA Asignado a la Viñeta</label>
                                <select class="pan-select-asset" data-panid="${esc(panel.id)}">
                                  <option value="">-- Seleccionar de la Bóveda IA --</option>
                                  ${(u.assets || [])
                                    .map(
                                      (a) =>
                                        `<option value="${esc(a.id)}" ${panel.assetId === a.id ? 'selected' : ''}>${esc(a.title)}</option>`
                                    )
                                    .join('')}
                                </select>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          `
            : ''
        }
      </div>
    </div>
  `;

  document.getElementById('btnAddEpScript').addEventListener('click', () => openEpisodeModal(u, null));
  document.getElementById('btnEditEpMeta').addEventListener('click', () => openEpisodeModal(u, ep));

  container.querySelectorAll('.episode-item').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedEpisodeId = el.dataset.epid;
      state.selectedPageId = null;
      state.selectedPanelId = null;
      renderScriptTab(u);
    });
  });

  container.querySelectorAll('.page-select-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPageId = btn.dataset.pgid;
      state.selectedPanelId = null;
      renderScriptTab(u);
    });
  });

  // Chips de selección rápida de plano de cámara
  container.querySelectorAll('.shot-preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const panel = pg.panels.find((p) => p.id === chip.dataset.panid);
      if (!panel) return;
      panel.shotType = chip.dataset.shot;
      scheduleSave();
      renderScriptTab(u);
    });
  });

  document.getElementById('btnAddPageScript').addEventListener('click', () => {
    if (!Array.isArray(ep.pages)) ep.pages = [];
    const nextNum = ep.pages.length + 1;
    const newPage = {
      id: 'page-' + Date.now(),
      pageNumber: nextNum,
      layoutTemplate: ep.type === 'webtoon' ? 'webtoon-strip' : 'cinematic-3',
      gutterSize: 12,
      pageBackground: '#07090e',
      borderColor: u.accentColor || '#38bdf8',
      panels: [
        {
          id: 'panel-' + Date.now(),
          panelNumber: 1,
          shotType: 'Plano General Panorámico (Extreme Wide Shot)',
          cameraAngle: 'Nivel de ojos (Eye Level)',
          locationId: (u.locations[0] && u.locations[0].id) || '',
          characterIds: (u.characters[0] && [u.characters[0].id]) || [],
          actionDescription: 'Nueva escena de apertura de la página.',
          lightingMood: 'Iluminación cinematográfica de alto contraste',
          aspectRatio: u.aspectRatioDefault || '--ar 16:9',
          assetId: '',
          imageZoom: 100,
          imageOffsetX: 50,
          imageOffsetY: 50,
          bubbles: []
        }
      ]
    };
    ep.pages.push(newPage);
    state.selectedPageId = newPage.id;
    scheduleSave();
    renderScriptTab(u);
  });

  document.getElementById('btnGoToComposerFromScript').addEventListener('click', () => {
    switchTab('composer');
  });

  document.getElementById('epModeSelect').addEventListener('change', (e) => {
    ep.type = e.target.value;
    if (ep.type === 'webtoon' && pg) {
      pg.layoutTemplate = 'webtoon-strip';
    }
    scheduleSave();
    renderScriptTab(u);
  });

  const proseArea = document.getElementById('novelProseTextarea');
  if (proseArea) {
    proseArea.addEventListener('input', () => {
      ep.proseContent = proseArea.value;
      scheduleSave();
    });
    document.getElementById('btnPreviewNovelLayout').addEventListener('click', () => {
      switchTab('composer');
    });
    document.getElementById('btnInsertNovelAsset').addEventListener('click', () => {
      openInsertIllustrationModal(u, ep);
    });
  }

  const btnAddPanel = document.getElementById('btnAddPanelToPage');
  if (btnAddPanel && pg) {
    btnAddPanel.addEventListener('click', () => {
      const nextP = (pg.panels || []).length + 1;
      pg.panels.push({
        id: 'panel-' + Date.now(),
        panelNumber: nextP,
        shotType: 'Plano Medio (Medium Shot)',
        cameraAngle: 'Frontal',
        locationId: (u.locations[0] && u.locations[0].id) || '',
        characterIds: [],
        actionDescription: 'Describe la acción visual de la viñeta...',
        lightingMood: 'Luz dramática',
        aspectRatio: u.aspectRatioDefault || '--ar 16:9',
        assetId: '',
        imageZoom: 100,
        imageOffsetX: 50,
        imageOffsetY: 50,
        bubbles: []
      });
      scheduleSave();
      renderScriptTab(u);
    });
  }

  const btnDelPage = document.getElementById('btnDeleteCurrentPage');
  if (btnDelPage && pg) {
    btnDelPage.addEventListener('click', () => {
      ep.pages = ep.pages.filter((x) => x.id !== pg.id);
      ep.pages.forEach((p, idx) => (p.pageNumber = idx + 1));
      state.selectedPageId = ep.pages[0] ? ep.pages[0].id : null;
      scheduleSave();
      renderScriptTab(u);
    });
  }

  container.querySelectorAll('.pan-input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const panel = pg.panels.find((p) => p.id === inp.dataset.panid);
      if (!panel) return;
      panel[inp.dataset.field] = inp.value;
      const previewEl = document.getElementById(`prompt-preview-${panel.id}`);
      if (previewEl) previewEl.textContent = buildPanelAiPrompt(u, panel);
      scheduleSave();
    });
  });

  container.querySelectorAll('.pan-select-loc').forEach((sel) => {
    sel.addEventListener('change', () => {
      const panel = pg.panels.find((p) => p.id === sel.dataset.panid);
      if (!panel) return;
      panel.locationId = sel.value;
      const previewEl = document.getElementById(`prompt-preview-${panel.id}`);
      if (previewEl) previewEl.textContent = buildPanelAiPrompt(u, panel);
      scheduleSave();
    });
  });

  container.querySelectorAll('.char-pill-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = pg.panels.find((p) => p.id === btn.dataset.panid);
      if (!panel) return;
      if (!Array.isArray(panel.characterIds)) panel.characterIds = [];
      const cid = btn.dataset.cid;
      if (panel.characterIds.includes(cid)) {
        panel.characterIds = panel.characterIds.filter((x) => x !== cid);
      } else {
        panel.characterIds.push(cid);
      }
      scheduleSave();
      renderScriptTab(u);
    });
  });

  container.querySelectorAll('.pan-select-asset').forEach((sel) => {
    sel.addEventListener('change', () => {
      const panel = pg.panels.find((p) => p.id === sel.dataset.panid);
      if (!panel) return;
      panel.assetId = sel.value;
      scheduleSave();
      renderScriptTab(u);
    });
  });

  container.querySelectorAll('.btn-copy-panel-prompt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = pg.panels.find((p) => p.id === btn.dataset.panid);
      if (!panel) return;
      const prompt = buildPanelAiPrompt(u, panel);
      navigator.clipboard.writeText(prompt);
      showToast('✦ Prompt IA copiado al portapapeles');
    });
  });

  container.querySelectorAll('.btn-upload-for-panel').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = pg.panels.find((p) => p.id === btn.dataset.panid);
      if (!panel) return;
      triggerFileUpload((newAsset) => {
        panel.assetId = newAsset.id;
        scheduleSave(true);
        renderScriptTab(u);
      }, buildPanelAiPrompt(u, panel));
    });
  });

  container.querySelectorAll('.btn-del-panel').forEach((btn) => {
    btn.addEventListener('click', () => {
      pg.panels = pg.panels.filter((p) => p.id !== btn.dataset.panid);
      scheduleSave();
      renderScriptTab(u);
    });
  });
}

// ============================================================================
// 4. PESTAÑA: MESA DE LUZ & MAQUETADOR (CÓMIC, WEBTOON Y NOVELA)
// ============================================================================
function renderComposerTab(u) {
  const container = document.getElementById('tab-composer');
  const ep = getActiveEpisode(u);
  if (!ep) {
    container.innerHTML = `<div class="panel-card">Crea primero un capítulo en el Guionista.</div>`;
    return;
  }

  const pg = getActivePage(ep);
  const activePanel = getActivePanel(pg);

  container.innerHTML = `
    <div class="composer-layout ${state.lightTableFullscreen ? 'lighttable-fullscreen' : ''}">
      <div class="panel-card composer-left-controls">
        <div class="panel-card-header">
          <div class="panel-card-title">▣ Estructura de Página</div>
        </div>

        <div style="display:flex;flex-direction:column;gap:12px">
          <div>
            <label>Capítulo / Episodio</label>
            <select id="compEpisodeSelect">
              ${(u.episodes || [])
                .map((e) => `<option value="${esc(e.id)}" ${e.id === ep.id ? 'selected' : ''}>${esc(e.title)}</option>`)
                .join('')}
            </select>
          </div>

          <div>
            <label>Formato de Salida</label>
            <select id="compFormatMode">
              <option value="comic" ${ep.type === 'comic' ? 'selected' : ''}>Página de Cómic / Manga</option>
              <option value="webtoon" ${ep.type === 'webtoon' ? 'selected' : ''}>Tira Webtoon Vertical</option>
              <option value="novel" ${ep.type === 'novel' ? 'selected' : ''}>Novela Ligera Ilustrada</option>
            </select>
          </div>

          ${
            ep.type !== 'novel' && pg
              ? `
              <div>
                <div class="section-label-row">
                  <label style="margin:0">Selector de Página</label>
                  <button id="btnCompNewPage" class="btn-icon-tiny">+ Página</button>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
                  ${(ep.pages || [])
                    .map(
                      (p) => `
                      <button class="btn-secondary btn-sm comp-page-btn ${p.id === pg.id ? 'btn-accent' : ''}" data-pgid="${esc(p.id)}">
                        Pág ${p.pageNumber}
                      </button>
                    `
                    )
                    .join('')}
                </div>
              </div>

              <div>
                <label>Plantilla de Viñetas (Layout Grid)</label>
                <select id="compLayoutSelect">
                  <option value="cinematic-3" ${pg.layoutTemplate === 'cinematic-3' ? 'selected' : ''}>Cinemático 3 Viñetas (1 Panorámica + 2)</option>
                  <option value="diagonal-action" ${pg.layoutTemplate === 'diagonal-action' ? 'selected' : ''}>⚡ Manga Acción Diagonal (Slash Cut)</option>
                  <option value="grid-4" ${pg.layoutTemplate === 'grid-4' ? 'selected' : ''}>Clásico 4 Viñetas (Rejilla 2x2)</option>
                  <option value="manga-4" ${pg.layoutTemplate === 'manga-4' ? 'selected' : ''}>Manga Dinámico 4 Viñetas</option>
                  <option value="vertical-3" ${pg.layoutTemplate === 'vertical-3' ? 'selected' : ''}>3 Franjas Widescreen</option>
                  <option value="hero-2" ${pg.layoutTemplate === 'hero-2' ? 'selected' : ''}>Splash Heroico 2 Viñetas</option>
                  <option value="webtoon-strip" ${pg.layoutTemplate === 'webtoon-strip' ? 'selected' : ''}>Tira Webtoon Vertical Continua</option>
                </select>
              </div>

              <div class="row-2">
                <div>
                  <label>Calle / Gutter (${pg.gutterSize || 12}px)</label>
                  <input type="range" id="compGutterRange" min="0" max="32" value="${pg.gutterSize || 12}" style="width:100%" />
                </div>
                <div>
                  <label>Color de Marco</label>
                  <input type="color" id="compBorderColor" value="${esc(pg.borderColor || '#38bdf8')}" style="width:100%;height:34px;background:transparent;border:none" />
                </div>
              </div>
            `
              : ''
          }

          <div style="padding-top:12px;border-top:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:8px">
            <button id="btnExportPagePng" class="btn-accent" style="width:100%;justify-content:center">
              ⬇ Exportar Página en PNG (2x HD)
            </button>
            <button id="btnPrintPagePdf" class="btn-secondary" style="width:100%;justify-content:center">
              🖨️ Imprimir / Guardar PDF
            </button>
          </div>
        </div>
      </div>

      <!-- MESA DE LUZ CENTRAL -->
      <div class="composer-canvas-stage">
        <div style="width:100%;display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
          <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted)">
            ✦ MESA DE LUZ INTERACTIVA • Haz clic en una viñeta para encuadrar • Arrastra los bocadillos con el ratón
          </span>
          <button id="btnToggleLightTable" class="btn-secondary btn-sm">
            ${state.lightTableFullscreen ? '⤓ Mostrar Paneles Laterales' : '⤢ Modo Mesa de Luz Completa'}
          </button>
        </div>
        ${
          ep.type === 'novel'
            ? renderNovelIllustratedSheet(u, ep)
            : renderComicOrWebtoonSheet(u, ep, pg, activePanel)
        }
      </div>

      <!-- INSPECTOR DERECHO -->
      <div class="panel-card composer-right-controls">
        ${
          ep.type === 'novel'
            ? `
            <div class="panel-card-header">
              <div class="panel-card-title">📖 Edición Ilustrada</div>
            </div>
            <p style="font-size:13px;color:var(--text-muted);margin-bottom:14px">
              Inserta ilustraciones de tu bóveda IA en cualquier punto del manuscrito:
            </p>
            <button id="btnNovelQuickInsert" class="btn-accent" style="width:100%;justify-content:center;margin-bottom:12px">
              + Insertar Ilustración IA
            </button>
            <button id="btnNovelBackToScript" class="btn-secondary" style="width:100%;justify-content:center">
              ✎ Editar Manuscrito
            </button>
          `
            : activePanel
            ? `
            <div class="panel-card-header">
              <div class="panel-card-title">🎯 Viñeta #${activePanel.panelNumber}</div>
              <button id="btnUploadDirectToActivePanel" class="btn-icon-tiny">⬆ Subir IA</button>
            </div>

            <div style="display:flex;flex-direction:column;gap:12px">
              <div>
                <label>Arte IA en esta Viñeta</label>
                <select id="compPanelAssetSelect">
                  <option value="">-- Sin imagen --</option>
                  ${(u.assets || [])
                    .map(
                      (a) =>
                        `<option value="${esc(a.id)}" ${activePanel.assetId === a.id ? 'selected' : ''}>${esc(a.title)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="row-2">
                <div>
                  <label>Zoom (${activePanel.imageZoom || 100}%)</label>
                  <input type="range" id="compZoomRange" min="80" max="220" value="${activePanel.imageZoom || 100}" style="width:100%" />
                </div>
                <div>
                  <label>Encuadre X / Y</label>
                  <div style="display:flex;gap:4px">
                    <input type="range" id="compPanX" min="0" max="100" value="${activePanel.imageOffsetX ?? 50}" style="width:50%" />
                    <input type="range" id="compPanY" min="0" max="100" value="${activePanel.imageOffsetY ?? 50}" style="width:50%" />
                  </div>
                </div>
              </div>

              <div style="border-top:1px solid var(--border-subtle);padding-top:12px">
                <label>💬 Bocadillos & Onomatopeyas (Drag & Drop)</label>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0">
                  <button class="btn-secondary btn-sm btn-add-bubble" data-btype="speech">+ 💬 Diálogo</button>
                  <button class="btn-secondary btn-sm btn-add-bubble" data-btype="caption">+ 🟨 Cartela</button>
                  <button class="btn-secondary btn-sm btn-add-bubble" data-btype="thought">+ 💭 Pensamiento</button>
                  <button class="btn-secondary btn-sm btn-add-bubble" data-btype="sfx">+ 💥 SFX Bangers</button>
                </div>

                <div style="display:flex;flex-direction:column;gap:10px;max-height:340px;overflow-y:auto;margin-top:10px">
                  ${(activePanel.bubbles || [])
                    .map(
                      (b) => `
                      <div style="background:var(--bg-input);border:1px solid var(--border-subtle);border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:6px">
                        <div style="display:flex;justify-content:space-between;align-items:center">
                          <input type="text" class="bub-speaker-input" data-bid="${esc(b.id)}" value="${esc(b.speaker || '')}" placeholder="Personaje" style="padding:4px 8px;font-size:11px;width:72%" />
                          <button class="btn-danger btn-sm btn-del-bubble" data-bid="${esc(b.id)}">✕</button>
                        </div>
                        <textarea class="bub-text-input" data-bid="${esc(b.id)}" rows="2" style="font-size:12px;min-height:48px">${esc(b.text || '')}</textarea>
                        <div style="display:flex;align-items:center;gap:8px">
                          <span style="font-size:10px;color:var(--text-dim)">Ancho:</span>
                          <input type="range" class="bub-width-input" data-bid="${esc(b.id)}" min="25" max="92" value="${b.width || 65}" style="flex:1" />
                        </div>
                      </div>
                    `
                    )
                    .join('')}
                </div>
              </div>
            </div>
          `
            : `<p style="color:var(--text-muted)">Haz clic en una viñeta para editarla.</p>`
        }
      </div>
    </div>
  `;

  document.getElementById('btnToggleLightTable').addEventListener('click', () => {
    state.lightTableFullscreen = !state.lightTableFullscreen;
    renderComposerTab(u);
  });

  document.getElementById('compEpisodeSelect').addEventListener('change', (e) => {
    state.selectedEpisodeId = e.target.value;
    state.selectedPageId = null;
    state.selectedPanelId = null;
    renderComposerTab(u);
  });

  document.getElementById('compFormatMode').addEventListener('change', (e) => {
    ep.type = e.target.value;
    if (ep.type === 'webtoon' && pg) pg.layoutTemplate = 'webtoon-strip';
    else if (ep.type === 'comic' && pg && pg.layoutTemplate === 'webtoon-strip') {
      pg.layoutTemplate = 'cinematic-3';
    }
    scheduleSave();
    renderComposerTab(u);
  });

  container.querySelectorAll('.comp-page-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPageId = btn.dataset.pgid;
      state.selectedPanelId = null;
      renderComposerTab(u);
    });
  });

  const btnNewPg = document.getElementById('btnCompNewPage');
  if (btnNewPg) {
    btnNewPg.addEventListener('click', () => {
      const nextNum = (ep.pages || []).length + 1;
      const newPage = {
        id: 'page-' + Date.now(),
        pageNumber: nextNum,
        layoutTemplate: ep.type === 'webtoon' ? 'webtoon-strip' : 'cinematic-3',
        gutterSize: 12,
        pageBackground: '#07090e',
        borderColor: u.accentColor || '#38bdf8',
        panels: [
          {
            id: 'panel-' + Date.now() + '-1',
            panelNumber: 1,
            shotType: 'Plano General',
            cameraAngle: 'Frontal',
            locationId: '',
            characterIds: [],
            actionDescription: 'Viñeta 1',
            lightingMood: '',
            aspectRatio: '--ar 16:9',
            assetId: '',
            imageZoom: 100,
            imageOffsetX: 50,
            imageOffsetY: 50,
            bubbles: []
          },
          {
            id: 'panel-' + Date.now() + '-2',
            panelNumber: 2,
            shotType: 'Plano Medio',
            cameraAngle: 'Frontal',
            locationId: '',
            characterIds: [],
            actionDescription: 'Viñeta 2',
            lightingMood: '',
            aspectRatio: '--ar 1:1',
            assetId: '',
            imageZoom: 100,
            imageOffsetX: 50,
            imageOffsetY: 50,
            bubbles: []
          },
          {
            id: 'panel-' + Date.now() + '-3',
            panelNumber: 3,
            shotType: 'Primer Plano',
            cameraAngle: 'Contrapicado',
            locationId: '',
            characterIds: [],
            actionDescription: 'Viñeta 3',
            lightingMood: '',
            aspectRatio: '--ar 4:3',
            assetId: '',
            imageZoom: 100,
            imageOffsetX: 50,
            imageOffsetY: 50,
            bubbles: []
          }
        ]
      };
      ep.pages.push(newPage);
      state.selectedPageId = newPage.id;
      scheduleSave();
      renderComposerTab(u);
    });
  }

  const layoutSel = document.getElementById('compLayoutSelect');
  if (layoutSel && pg) {
    layoutSel.addEventListener('change', () => {
      pg.layoutTemplate = layoutSel.value;
      scheduleSave();
      renderComposerTab(u);
    });
  }

  const gutterRange = document.getElementById('compGutterRange');
  if (gutterRange && pg) {
    gutterRange.addEventListener('input', () => {
      pg.gutterSize = Number(gutterRange.value);
      const sheet = document.getElementById('comicPageSheet');
      if (sheet) sheet.style.gap = `${pg.gutterSize}px`;
      scheduleSave();
    });
  }

  const borderCol = document.getElementById('compBorderColor');
  if (borderCol && pg) {
    borderCol.addEventListener('input', () => {
      pg.borderColor = borderCol.value;
      const sheet = document.getElementById('comicPageSheet');
      if (sheet) sheet.style.borderColor = pg.borderColor;
      scheduleSave();
    });
  }

  container.querySelectorAll('.comic-panel-frame').forEach((frame) => {
    frame.addEventListener('click', (e) => {
      if (e.target.closest('.comic-bubble')) return;
      state.selectedPanelId = frame.dataset.panid;
      renderComposerTab(u);
    });
  });

  if (activePanel) {
    const assetSel = document.getElementById('compPanelAssetSelect');
    if (assetSel) {
      assetSel.addEventListener('change', () => {
        activePanel.assetId = assetSel.value;
        scheduleSave();
        renderComposerTab(u);
      });
    }

    const btnUpDirect = document.getElementById('btnUploadDirectToActivePanel');
    if (btnUpDirect) {
      btnUpDirect.addEventListener('click', () => {
        triggerFileUpload((newAsset) => {
          activePanel.assetId = newAsset.id;
          scheduleSave(true);
          renderComposerTab(u);
        }, buildPanelAiPrompt(u, activePanel));
      });
    }

    const zoomRange = document.getElementById('compZoomRange');
    const panX = document.getElementById('compPanX');
    const panY = document.getElementById('compPanY');
    const updateTransform = () => {
      activePanel.imageZoom = Number(zoomRange.value);
      activePanel.imageOffsetX = Number(panX.value);
      activePanel.imageOffsetY = Number(panY.value);
      const artEl = document.getElementById(`panel-art-${activePanel.id}`);
      if (artEl) {
        artEl.style.backgroundSize = `${activePanel.imageZoom}%`;
        artEl.style.backgroundPosition = `${activePanel.imageOffsetX}% ${activePanel.imageOffsetY}%`;
      }
      scheduleSave();
    };
    if (zoomRange) zoomRange.addEventListener('input', updateTransform);
    if (panX) panX.addEventListener('input', updateTransform);
    if (panY) panY.addEventListener('input', updateTransform);

    container.querySelectorAll('.btn-add-bubble').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!Array.isArray(activePanel.bubbles)) activePanel.bubbles = [];
        const btype = btn.dataset.btype;
        activePanel.bubbles.push({
          id: 'bub-' + Date.now(),
          type: btype,
          speaker: btype === 'sfx' ? 'SFX' : btype === 'caption' ? 'NARRADOR' : 'PERSONAJE',
          text:
            btype === 'sfx'
              ? '¡KRAAK-BOOM!'
              : btype === 'caption'
              ? 'MIENTRAS TANTO, EN EL SECTOR 9...'
              : 'Escribe el diálogo aquí...',
          x: 12,
          y: 18,
          width: btype === 'sfx' ? 50 : 68
        });
        scheduleSave();
        renderComposerTab(u);
      });
    });

    container.querySelectorAll('.bub-speaker-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const b = activePanel.bubbles.find((x) => x.id === inp.dataset.bid);
        if (b) {
          b.speaker = inp.value;
          const domBub = document.getElementById(`dom-bubble-${b.id}`);
          if (domBub) {
            const spk = domBub.querySelector('.bubble-speaker-tag');
            if (spk) spk.textContent = b.speaker;
          }
          scheduleSave();
        }
      });
    });

    container.querySelectorAll('.bub-text-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const b = activePanel.bubbles.find((x) => x.id === inp.dataset.bid);
        if (b) {
          b.text = inp.value;
          const domBub = document.getElementById(`dom-bubble-${b.id}`);
          if (domBub) {
            const txt = domBub.querySelector('.bubble-text-content');
            if (txt) txt.textContent = b.text;
          }
          scheduleSave();
        }
      });
    });

    container.querySelectorAll('.bub-width-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const b = activePanel.bubbles.find((x) => x.id === inp.dataset.bid);
        if (b) {
          b.width = Number(inp.value);
          const domBub = document.getElementById(`dom-bubble-${b.id}`);
          if (domBub) domBub.style.width = `${b.width}%`;
          scheduleSave();
        }
      });
    });

    container.querySelectorAll('.btn-del-bubble').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePanel.bubbles = activePanel.bubbles.filter((x) => x.id !== btn.dataset.bid);
        scheduleSave();
        renderComposerTab(u);
      });
    });
  }

  enableBubbleDragging(pg);

  const btnNovInsert = document.getElementById('btnNovelQuickInsert');
  if (btnNovInsert) {
    btnNovInsert.addEventListener('click', () => openInsertIllustrationModal(u, ep));
  }
  const btnNovScript = document.getElementById('btnNovelBackToScript');
  if (btnNovScript) {
    btnNovScript.addEventListener('click', () => switchTab('script'));
  }

  document.getElementById('btnPrintPagePdf').addEventListener('click', () => {
    window.print();
  });

  document.getElementById('btnExportPagePng').addEventListener('click', () => {
    if (!pg) {
      window.print();
      return;
    }
    exportComicPageToCanvasPng(u, ep, pg);
  });
}

function renderComicOrWebtoonSheet(u, ep, pg, activePanel) {
  if (!pg) return `<p>Esta historia no tiene páginas creadas.</p>`;
  const layoutClass = `layout-${pg.layoutTemplate || 'cinematic-3'}`;

  return `
    <div
      id="comicPageSheet"
      class="comic-page-sheet ${esc(layoutClass)}"
      style="gap:${pg.gutterSize || 12}px;border-color:${esc(pg.borderColor || u.accentColor || '#38bdf8')};background:${esc(pg.pageBackground || '#07090e')}"
    >
      ${(pg.panels || [])
        .map((panel, idx) => {
          const asset = (u.assets || []).find((a) => a.id === panel.assetId);
          const isSelected = activePanel && activePanel.id === panel.id;
          const bgStyle = asset
            ? `background-image:url('${esc(asset.url)}');background-size:${panel.imageZoom || 100}%;background-position:${panel.imageOffsetX ?? 50}% ${panel.imageOffsetY ?? 50}%`
            : '';

          return `
            <div class="comic-panel-frame ${isSelected ? 'selected-panel' : ''}" data-panid="${esc(panel.id)}">
              <span class="panel-number-watermark">#${idx + 1}</span>
              ${
                asset
                  ? `<div id="panel-art-${esc(panel.id)}" class="panel-art-layer" style="${bgStyle}"></div>`
                  : `<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:18px;text-align:center;color:#94a3b8;gap:6px">
                      <div style="font-size:13px;font-weight:700">Viñeta ${idx + 1}: ${esc(panel.shotType || '')}</div>
                      <div style="font-size:12px;opacity:0.75">${esc(panel.actionDescription || 'Haz clic para subir imagen IA')}</div>
                    </div>`
              }

              ${(panel.bubbles || [])
                .map(
                  (b) => `
                  <div
                    id="dom-bubble-${esc(b.id)}"
                    class="comic-bubble type-${esc(b.type || 'speech')}"
                    data-panid="${esc(panel.id)}"
                    data-bid="${esc(b.id)}"
                    style="left:${b.x ?? 10}%;top:${b.y ?? 10}%;width:${b.width || 65}%"
                  >
                    ${
                      b.type !== 'sfx' && b.speaker
                        ? `<span class="bubble-speaker-tag">${esc(b.speaker)}</span>`
                        : ''
                    }
                    <span class="bubble-text-content">${esc(b.text)}</span>
                  </div>
                `
                )
                .join('')}
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderNovelIllustratedSheet(u, ep) {
  const raw = ep.proseContent || 'Escribe el texto de tu novela en la pestaña Guionista...';
  const blocks = raw.split(/\n\n+/);

  const htmlBlocks = blocks
    .map((blk) => {
      const match = blk.trim().match(/^\[\[ILUSTRACION:([^|\]]+)\|?([^\]]*)\]\]$/);
      if (match) {
        const assetId = match[1].trim();
        const caption = match[2].trim();
        const asset = (u.assets || []).find((a) => a.id === assetId);
        if (asset) {
          return `
            <figure class="novel-inline-illustration">
              <img src="${esc(asset.url)}" alt="${esc(caption || asset.title)}" />
              ${caption ? `<figcaption class="novel-inline-caption">${esc(caption)}</figcaption>` : ''}
            </figure>
          `;
        }
      }
      return `<p class="novel-paragraph">${esc(blk)}</p>`;
    })
    .join('');

  return `
    <article class="novel-reader-sheet">
      <h2>${esc(ep.title)}</h2>
      ${htmlBlocks}
    </article>
  `;
}

function enableBubbleDragging(pg) {
  if (!pg) return;
  const bubbles = document.querySelectorAll('.comic-bubble');
  bubbles.forEach((bubEl) => {
    bubEl.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const frame = bubEl.closest('.comic-panel-frame');
      if (!frame) return;
      const panId = bubEl.dataset.panid;
      const bId = bubEl.dataset.bid;
      const panel = pg.panels.find((p) => p.id === panId);
      if (!panel) return;
      const bubbleObj = (panel.bubbles || []).find((b) => b.id === bId);
      if (!bubbleObj) return;

      const rect = frame.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = bubbleObj.x || 10;
      const origY = bubbleObj.y || 10;

      const onMove = (moveEv) => {
        const dxPct = ((moveEv.clientX - startX) / rect.width) * 100;
        const dyPct = ((moveEv.clientY - startY) / rect.height) * 100;
        bubbleObj.x = Math.max(0, Math.min(88, Math.round(origX + dxPct)));
        bubbleObj.y = Math.max(0, Math.min(88, Math.round(origY + dyPct)));
        bubEl.style.left = `${bubbleObj.x}%`;
        bubEl.style.top = `${bubbleObj.y}%`;
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        scheduleSave();
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  });
}

async function exportComicPageToCanvasPng(u, ep, pg) {
  const sheet = document.getElementById('comicPageSheet');
  if (!sheet) return;
  showToast('Renderizando página en alta resolución (2x)...');

  const scale = 2;
  const rect = sheet.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  canvas.width = rect.width * scale;
  canvas.height = rect.height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = pg.pageBackground || '#07090e';
  ctx.fillRect(0, 0, rect.width, rect.height);

  ctx.strokeStyle = pg.borderColor || '#38bdf8';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, rect.width - 4, rect.height - 4);

  const frames = sheet.querySelectorAll('.comic-panel-frame');
  for (const frame of frames) {
    const fRect = frame.getBoundingClientRect();
    const x = fRect.left - rect.left;
    const y = fRect.top - rect.top;
    const w = fRect.width;
    const h = fRect.height;

    const panel = pg.panels.find((p) => p.id === frame.dataset.panid);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    ctx.fillStyle = '#0e1320';
    ctx.fillRect(x, y, w, h);

    if (panel && panel.assetId) {
      const asset = (u.assets || []).find((a) => a.id === panel.assetId);
      if (asset) {
        try {
          const img = await loadImageElement(asset.url);
          ctx.drawImage(img, x, y, w, h);
        } catch (err) {
          // ignore
        }
      }
    }

    if (panel && Array.isArray(panel.bubbles)) {
      panel.bubbles.forEach((b) => {
        const bx = x + ((b.x || 10) / 100) * w;
        const by = y + ((b.y || 10) / 100) * h;
        const bw = ((b.width || 65) / 100) * w;

        if (b.type === 'sfx') {
          ctx.font = '900 28px Bangers, sans-serif';
          ctx.fillStyle = '#ff2a5f';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 5;
          ctx.strokeText(b.text || '', bx, by + 26);
          ctx.fillText(b.text || '', bx, by + 26);
        } else {
          ctx.fillStyle = b.type === 'caption' ? '#fde047' : '#ffffff';
          ctx.strokeStyle = '#090d16';
          ctx.lineWidth = 2.5;
          const lines = wrapCanvasText(ctx, b.text || '', bw - 20, '700 12px sans-serif');
          const bh = lines.length * 16 + (b.speaker ? 28 : 16);
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeRect(bx, by, bw, bh);

          let textY = by + 16;
          if (b.speaker) {
            ctx.font = '800 9px monospace';
            ctx.fillStyle = '#0284c7';
            ctx.fillText(b.speaker.toUpperCase(), bx + 10, textY);
            textY += 14;
          }
          ctx.font = '700 12px sans-serif';
          ctx.fillStyle = '#090d16';
          lines.forEach((ln) => {
            ctx.fillText(ln, bx + 10, textY);
            textY += 16;
          });
        }
      });
    }

    ctx.restore();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, w, h);
  }

  const link = document.createElement('a');
  link.download = `${u.name.replace(/\s+/g, '_')}_Pag_${pg.pageNumber}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('✓ Página exportada en PNG de alta resolución');
}

function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function wrapCanvasText(ctx, text, maxWidth, font) {
  ctx.font = font;
  const words = String(text).split(' ');
  const lines = [];
  let current = '';
  words.forEach((w) => {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  });
  if (current) lines.push(current);
  return lines;
}

// ============================================================================
// 5. PESTAÑA: BÓVEDA DE ARTE IA EN DISCO LOCAL
// ============================================================================
function renderVaultTab(u) {
  const container = document.getElementById('tab-vault');
  const assets = (u.assets || []).filter((a) =>
    state.vaultFilter === 'all' ? true : a.category === state.vaultFilter
  );

  container.innerHTML = `
    <div id="vaultDropzone" class="dropzone-banner">
      <div style="font-size:32px;margin-bottom:6px">⬆</div>
      <div style="font-family:var(--font-display);font-size:18px;font-weight:800">Arrastra aquí tus imágenes generadas con IA (Midjourney, Flux, ComfyUI)</div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:4px">
        Se guardan físicamente en tu carpeta local: <code>data/universes/${esc(u.id)}/assets/</code>
      </div>
    </div>

    <div class="panel-card">
      <div class="panel-card-header">
        <div class="panel-card-title">❖ Bóveda de Arte IA (${assets.length} archivos en disco)</div>
        <div style="display:flex;gap:6px">
          <button class="btn-secondary btn-sm vault-filter-btn ${state.vaultFilter === 'all' ? 'btn-accent' : ''}" data-cat="all">Todos</button>
          <button class="btn-secondary btn-sm vault-filter-btn ${state.vaultFilter === 'panel' ? 'btn-accent' : ''}" data-cat="panel">Viñetas</button>
          <button class="btn-secondary btn-sm vault-filter-btn ${state.vaultFilter === 'character' ? 'btn-accent' : ''}" data-cat="character">Personajes</button>
          <button class="btn-secondary btn-sm vault-filter-btn ${state.vaultFilter === 'illustration' ? 'btn-accent' : ''}" data-cat="illustration">Ilustraciones Novela</button>
        </div>
      </div>

      <div class="vault-grid">
        ${assets
          .map(
            (a) => `
            <div class="asset-card">
              <div class="asset-thumb-wrap">
                <img src="${esc(a.url)}" alt="${esc(a.title)}" />
                <span class="asset-category-badge">${esc(a.category || 'panel')}</span>
              </div>
              <div class="asset-card-body">
                <input type="text" class="asset-title-input" data-aid="${esc(a.id)}" value="${esc(a.title)}" style="font-weight:700" />
                <div>
                  <label>Prompt Utilizado / Seed</label>
                  <textarea class="asset-prompt-input" data-aid="${esc(a.id)}" rows="2" style="font-size:11px;min-height:52px;font-family:var(--font-mono)">${esc(a.promptUsed || '')}</textarea>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:6px">
                  <a href="${esc(a.url)}" target="_blank" class="btn-ghost btn-sm" style="text-decoration:none">Ver Original</a>
                  <button class="btn-danger btn-sm btn-del-asset" data-aid="${esc(a.id)}">Eliminar</button>
                </div>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;

  const dropzone = document.getElementById('vaultDropzone');
  dropzone.addEventListener('click', () => {
    triggerFileUpload(() => renderVaultTab(u));
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await uploadFilesBatch(u, e.dataTransfer.files);
      renderVaultTab(u);
    }
  });

  container.querySelectorAll('.vault-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.vaultFilter = btn.dataset.cat;
      renderVaultTab(u);
    });
  });

  container.querySelectorAll('.asset-title-input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const a = u.assets.find((x) => x.id === inp.dataset.aid);
      if (a) {
        a.title = inp.value;
        scheduleSave();
      }
    });
  });

  container.querySelectorAll('.asset-prompt-input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const a = u.assets.find((x) => x.id === inp.dataset.aid);
      if (a) {
        a.promptUsed = inp.value;
        scheduleSave();
      }
    });
  });

  container.querySelectorAll('.btn-del-asset').forEach((btn) => {
    btn.addEventListener('click', () => {
      u.assets = u.assets.filter((x) => x.id !== btn.dataset.aid);
      scheduleSave();
      renderVaultTab(u);
    });
  });
}

// ============================================================================
// SUBIDA DE IMÁGENES IA A DISCO LOCAL
// ============================================================================
function triggerFileUpload(onUploaded, defaultPrompt = '') {
  const input = document.getElementById('globalFileInput');
  state.UploadCallback = { onUploaded, defaultPrompt };
  input.value = '';
  input.click();
}

async function uploadFilesBatch(universe, fileList, defaultPrompt = '') {
  const createdAssets = [];
  for (const file of Array.from(fileList)) {
    const dataUrl = await readFileAsDataUrl(file);
    if (state.staticMode) {
      const newAsset = {
        id: 'asset-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        title: file.name.replace(/\.[^/.]+$/, ''),
        category: universe.format === 'novel' ? 'illustration' : 'panel',
        url: dataUrl,
        promptUsed: defaultPrompt,
        tags: [],
        createdAt: new Date().toISOString()
      };
      if (!Array.isArray(universe.assets)) universe.assets = [];
      universe.assets.unshift(newAsset);
      createdAssets.push(newAsset);
      scheduleSave(true);
      continue;
    }
    const res = await fetch('/api/upload-asset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        universeId: universe.id,
        fileName: file.name,
        dataUrl,
        title: file.name.replace(/\.[^/.]+$/, ''),
        category: universe.format === 'novel' ? 'illustration' : 'panel',
        promptUsed: defaultPrompt,
        tags: []
      })
    });
    const out = await res.json();
    if (out.ok && out.asset) {
      if (!Array.isArray(universe.assets)) universe.assets = [];
      universe.assets.unshift(out.asset);
      createdAssets.push(out.asset);
    }
  }
  if (createdAssets.length > 0) {
    showToast(
      state.staticMode
        ? `✓ ${createdAssets.length} imagen(es) guardada(s) en el navegador`
        : `✓ ${createdAssets.length} imagen(es) IA guardada(s) en disco local`
    );
  }
  return createdAssets;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// MODALES DE CREACIÓN Y EDICIÓN
// ============================================================================
function openModal(title, htmlContent) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = htmlContent;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}

function openUniverseModal(existingU = null) {
  const isEdit = Boolean(existingU);
  const u = existingU || {
    name: '',
    format: 'comic',
    genre: '',
    accentColor: '#38bdf8',
    synopsis: '',
    aiStylePrompt: 'graphic novel art style, cinematic lighting, detailed linework, high contrast, 8k',
    negativePrompt: 'blurry, watermark, text, deformed hands, low quality',
    aspectRatioDefault: '--ar 16:9'
  };

  openModal(
    isEdit ? `Ajustes del proyecto: ${u.name}` : 'Nuevo proyecto',
    `
      <div>
        <label>Nombre del proyecto</label>
        <input type="text" id="modUnivName" value="${esc(u.name)}" placeholder="Nombre del proyecto" />
      </div>
      <div class="row-2">
        <div>
          <label>Formato Principal</label>
          <select id="modUnivFormat">
            <option value="comic" ${u.format === 'comic' ? 'selected' : ''}>Cómic Tradicional / Manga</option>
            <option value="webtoon" ${u.format === 'webtoon' ? 'selected' : ''}>Webtoon (Scroll Vertical)</option>
            <option value="novel" ${u.format === 'novel' ? 'selected' : ''}>Novela / Escrito ilustrado</option>
            <option value="poem" ${u.format === 'poem' ? 'selected' : ''}>Poemario</option>
          </select>
        </div>
        <div>
          <label>Género</label>
          <input type="text" id="modUnivGenre" value="${esc(u.genre)}" />
        </div>
      </div>
      <div>
        <label>Color identificativo</label>
        <input type="color" id="modUnivColor" value="${esc(u.accentColor || '#38bdf8')}" style="height:38px;width:100%" />
      </div>
      <div>
        <label>Sinopsis</label>
        <textarea id="modUnivSynopsis" rows="2">${esc(u.synopsis)}</textarea>
      </div>
      <div>
        <label>Estilo Maestro de IA</label>
        <textarea id="modUnivStyle" rows="3">${esc(u.aiStylePrompt)}</textarea>
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:8px">
        ${
          isEdit && state.db.universes.length > 1
            ? `<button id="btnDeleteUniverse" class="btn-danger">Eliminar proyecto</button>`
            : `<span></span>`
        }
        <div style="display:flex;gap:8px">
          <button id="btnCancelUnivModal" class="btn-ghost">Cancelar</button>
          <button id="btnSaveUnivModal" class="btn-accent">${isEdit ? 'Guardar Cambios' : 'Crear proyecto'}</button>
        </div>
      </div>
    `
  );

  document.getElementById('btnCancelUnivModal').addEventListener('click', closeModal);
  document.getElementById('btnSaveUnivModal').addEventListener('click', () => {
    const name = document.getElementById('modUnivName').value.trim() || 'Nuevo proyecto';
    const format = document.getElementById('modUnivFormat').value;
    if (isEdit) {
      existingU.name = name;
      existingU.format = format;
      if (format === 'poem' && !existingU.poems) existingU.poems = [];
      existingU.genre = document.getElementById('modUnivGenre').value;
      existingU.accentColor = document.getElementById('modUnivColor').value;
      existingU.synopsis = document.getElementById('modUnivSynopsis').value;
      existingU.aiStylePrompt = document.getElementById('modUnivStyle').value;
    } else {
      const newId = 'univ-' + Date.now();
      const newU = {
        id: newId,
        name,
        format,
        genre: document.getElementById('modUnivGenre').value,
        accentColor: document.getElementById('modUnivColor').value,
        synopsis: document.getElementById('modUnivSynopsis').value,
        aiStylePrompt: document.getElementById('modUnivStyle').value,
        negativePrompt: 'blurry, watermark, text, deformed hands',
        aspectRatioDefault: format === 'webtoon' ? '--ar 9:16' : '--ar 16:9',
        characters: [],
        locations: [],
        timeline: [],
        assets: [],
        episodes: [
          {
            id: 'ep-' + Date.now(),
            number: 1,
            title: 'Capítulo 1',
            type: format,
            status: 'En Desarrollo',
            synopsis: '',
            proseContent: '',
            proseIllustrations: [],
            pages: [
              {
                id: 'page-' + Date.now(),
                pageNumber: 1,
                layoutTemplate: format === 'webtoon' ? 'webtoon-strip' : 'cinematic-3',
                gutterSize: 12,
                pageBackground: '#07090e',
                borderColor: document.getElementById('modUnivColor').value,
                panels: [
                  {
                    id: 'panel-' + Date.now(),
                    panelNumber: 1,
                    shotType: 'Plano General Panorámico (Extreme Wide Shot)',
                    cameraAngle: 'Nivel de ojos',
                    locationId: '',
                    characterIds: [],
                    actionDescription: '',
                    lightingMood: 'Iluminación cinematográfica',
                    aspectRatio: '--ar 16:9',
                    assetId: '',
                    imageZoom: 100,
                    imageOffsetX: 50,
                    imageOffsetY: 50,
                    bubbles: []
                  }
                ]
              }
            ]
          }
        ]
      };
      if (format === 'poem') { newU.episodes = []; newU.poems = []; }
      state.db.universes.push(newU);
      state.activeTab = format === 'poem' ? 'poem' : 'dashboard';
      state.db.activeUniverseId = newId;
    }
    closeModal();
    scheduleSave(true);
    renderAll();
  });

  const btnDel = document.getElementById('btnDeleteUniverse');
  if (btnDel && isEdit) {
    btnDel.addEventListener('click', () => {
      state.db.universes = state.db.universes.filter((x) => x.id !== existingU.id);
      state.db.activeUniverseId = state.db.universes[0].id;
      state.activeTab = 'home';
      closeModal();
      scheduleSave(true);
      renderAll();
    });
  }
}

function openCharacterModal(u, existingChar = null) {
  const c = existingChar || {
    name: '',
    role: 'Protagonista',
    bio: '',
    aiPromptTags: '',
    seedOrLora: '',
    referenceAssetId: ''
  };

  openModal(
    existingChar ? `Editar Personaje: ${c.name}` : 'Nueva Trading Card de Personaje (Consistencia IA)',
    `
      <div class="row-2">
        <div>
          <label>Nombre del Personaje</label>
          <input type="text" id="modCharName" value="${esc(c.name)}" />
        </div>
        <div>
          <label>Rol en la Historia</label>
          <input type="text" id="modCharRole" value="${esc(c.role)}" />
        </div>
      </div>
      <div>
        <label>Biografía / Personalidad</label>
        <textarea id="modCharBio" rows="2">${esc(c.bio)}</textarea>
      </div>
      <div>
        <label>ADN Prompt Fijo de Apariencia IA (Rasgos, ropa, peinado)</label>
        <textarea id="modCharPrompt" rows="3">${esc(c.aiPromptTags)}</textarea>
      </div>
      <div class="row-2">
        <div>
          <label>Seed / LoRA / Referencia (--cref)</label>
          <input type="text" id="modCharSeed" value="${esc(c.seedOrLora)}" />
        </div>
        <div>
          <label>Arte del Personaje (De la Bóveda)</label>
          <select id="modCharAsset">
            <option value="">-- Sin imagen --</option>
            ${(u.assets || [])
              .map(
                (a) =>
                  `<option value="${esc(a.id)}" ${c.referenceAssetId === a.id ? 'selected' : ''}>${esc(a.title)}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">
        <button id="btnCancelChar" class="btn-ghost">Cancelar</button>
        <button id="btnSaveChar" class="btn-accent">Guardar Personaje</button>
      </div>
    `
  );

  document.getElementById('btnCancelChar').addEventListener('click', closeModal);
  document.getElementById('btnSaveChar').addEventListener('click', () => {
    if (existingChar) {
      existingChar.name = document.getElementById('modCharName').value.trim() || 'Personaje';
      existingChar.role = document.getElementById('modCharRole').value;
      existingChar.bio = document.getElementById('modCharBio').value;
      existingChar.aiPromptTags = document.getElementById('modCharPrompt').value;
      existingChar.seedOrLora = document.getElementById('modCharSeed').value;
      existingChar.referenceAssetId = document.getElementById('modCharAsset').value;
    } else {
      u.characters.push({
        id: 'char-' + Date.now(),
        name: document.getElementById('modCharName').value.trim() || 'Personaje',
        role: document.getElementById('modCharRole').value,
        bio: document.getElementById('modCharBio').value,
        aiPromptTags: document.getElementById('modCharPrompt').value,
        seedOrLora: document.getElementById('modCharSeed').value,
        referenceAssetId: document.getElementById('modCharAsset').value
      });
    }
    closeModal();
    scheduleSave();
    renderAll();
  });
}

function openLocationModal(u, existingLoc = null) {
  const loc = existingLoc || { name: '', description: '', aiPromptTags: '' };
  openModal(
    existingLoc ? `Editar Escenario: ${loc.name}` : 'Nuevo Escenario del Universo',
    `
      <div>
        <label>Nombre del Escenario / Lugar</label>
        <input type="text" id="modLocName" value="${esc(loc.name)}" />
      </div>
      <div>
        <label>Descripción Narrativa</label>
        <textarea id="modLocDesc" rows="2">${esc(loc.description)}</textarea>
      </div>
      <div>
        <label>Prompt Visual de Ambiente IA</label>
        <textarea id="modLocPrompt" rows="3">${esc(loc.aiPromptTags)}</textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button id="btnCancelLoc" class="btn-ghost">Cancelar</button>
        <button id="btnSaveLoc" class="btn-accent">Guardar Escenario</button>
      </div>
    `
  );

  document.getElementById('btnCancelLoc').addEventListener('click', closeModal);
  document.getElementById('btnSaveLoc').addEventListener('click', () => {
    if (existingLoc) {
      existingLoc.name = document.getElementById('modLocName').value.trim() || 'Escenario';
      existingLoc.description = document.getElementById('modLocDesc').value;
      existingLoc.aiPromptTags = document.getElementById('modLocPrompt').value;
    } else {
      u.locations.push({
        id: 'loc-' + Date.now(),
        name: document.getElementById('modLocName').value.trim() || 'Escenario',
        description: document.getElementById('modLocDesc').value,
        aiPromptTags: document.getElementById('modLocPrompt').value
      });
    }
    closeModal();
    scheduleSave();
    renderAll();
  });
}

function openTimelineModal(u, existingEv = null) {
  const ev = existingEv || {
    dateLabel: 'Año 1 • Día 1',
    lane: 'Trama Principal',
    title: '',
    description: '',
    linkedEpisodeId: (u.episodes[0] && u.episodes[0].id) || '',
    color: u.accentColor || '#38bdf8'
  };

  openModal(
    existingEv ? 'Editar Hito Cronológico' : 'Nuevo Hito en la Línea de Tiempo',
    `
      <div class="row-2">
        <div>
          <label>Fecha / Momento Cronológico</label>
          <input type="text" id="modTlDate" value="${esc(ev.dateLabel)}" />
        </div>
        <div>
          <label>Carril Narrativo</label>
          <input type="text" id="modTlLane" value="${esc(ev.lane)}" />
        </div>
      </div>
      <div>
        <label>Título del Evento</label>
        <input type="text" id="modTlTitle" value="${esc(ev.title)}" />
      </div>
      <div>
        <label>Descripción / Consecuencias</label>
        <textarea id="modTlDesc" rows="3">${esc(ev.description)}</textarea>
      </div>
      <div class="row-2">
        <div>
          <label>Capítulo Vinculado</label>
          <select id="modTlEp">
            <option value="">-- Ninguno --</option>
            ${(u.episodes || [])
              .map(
                (ep) =>
                  `<option value="${esc(ep.id)}" ${ev.linkedEpisodeId === ep.id ? 'selected' : ''}>${esc(ep.title)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div>
          <label>Color del Nodo</label>
          <input type="color" id="modTlColor" value="${esc(ev.color || '#38bdf8')}" style="width:100%;height:36px" />
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button id="btnCancelTl" class="btn-ghost">Cancelar</button>
        <button id="btnSaveTl" class="btn-accent">Guardar Hito</button>
      </div>
    `
  );

  document.getElementById('btnCancelTl').addEventListener('click', closeModal);
  document.getElementById('btnSaveTl').addEventListener('click', () => {
    if (!Array.isArray(u.timeline)) u.timeline = [];
    if (existingEv) {
      existingEv.dateLabel = document.getElementById('modTlDate').value;
      existingEv.lane = document.getElementById('modTlLane').value || 'Trama Principal';
      existingEv.title = document.getElementById('modTlTitle').value;
      existingEv.description = document.getElementById('modTlDesc').value;
      existingEv.linkedEpisodeId = document.getElementById('modTlEp').value;
      existingEv.color = document.getElementById('modTlColor').value;
    } else {
      u.timeline.push({
        id: 'tl-' + Date.now(),
        dateLabel: document.getElementById('modTlDate').value,
        lane: document.getElementById('modTlLane').value || 'Trama Principal',
        title: document.getElementById('modTlTitle').value || 'Evento sin título',
        description: document.getElementById('modTlDesc').value,
        linkedEpisodeId: document.getElementById('modTlEp').value,
        color: document.getElementById('modTlColor').value
      });
    }
    closeModal();
    scheduleSave();
    renderAll();
  });
}

function openEpisodeModal(u, existingEp = null) {
  const ep = existingEp || {
    title: `Capítulo ${(u.episodes || []).length + 1}: `,
    type: u.format || 'comic',
    status: 'En Guion',
    synopsis: ''
  };

  openModal(
    existingEp ? 'Editar Capítulo / Episodio' : 'Crear Nuevo Capítulo / Episodio',
    `
      <div>
        <label>Título del Capítulo</label>
        <input type="text" id="modEpTitle" value="${esc(ep.title)}" />
      </div>
      <div class="row-2">
        <div>
          <label>Formato</label>
          <select id="modEpType">
            <option value="comic" ${ep.type === 'comic' ? 'selected' : ''}>Cómic / Manga</option>
            <option value="webtoon" ${ep.type === 'webtoon' ? 'selected' : ''}>Webtoon Vertical</option>
            <option value="novel" ${ep.type === 'novel' ? 'selected' : ''}>Novela Ilustrada</option>
          </select>
        </div>
        <div>
          <label>Estado</label>
          <input type="text" id="modEpStatus" value="${esc(ep.status)}" />
        </div>
      </div>
      <div>
        <label>Sinopsis</label>
        <textarea id="modEpSynopsis" rows="3">${esc(ep.synopsis)}</textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button id="btnCancelEp" class="btn-ghost">Cancelar</button>
        <button id="btnSaveEp" class="btn-accent">Guardar Capítulo</button>
      </div>
    `
  );

  document.getElementById('btnCancelEp').addEventListener('click', closeModal);
  document.getElementById('btnSaveEp').addEventListener('click', () => {
    if (!Array.isArray(u.episodes)) u.episodes = [];
    if (existingEp) {
      existingEp.title = document.getElementById('modEpTitle').value;
      existingEp.type = document.getElementById('modEpType').value;
      existingEp.status = document.getElementById('modEpStatus').value;
      existingEp.synopsis = document.getElementById('modEpSynopsis').value;
    } else {
      const t = document.getElementById('modEpType').value;
      const newEp = {
        id: 'ep-' + Date.now(),
        number: u.episodes.length + 1,
        title: document.getElementById('modEpTitle').value || 'Nuevo Capítulo',
        type: t,
        status: document.getElementById('modEpStatus').value,
        synopsis: document.getElementById('modEpSynopsis').value,
        proseContent: 'Escribe aquí el manuscrito del capítulo...',
        proseIllustrations: [],
        pages: [
          {
            id: 'page-' + Date.now(),
            pageNumber: 1,
            layoutTemplate: t === 'webtoon' ? 'webtoon-strip' : 'cinematic-3',
            gutterSize: 12,
            pageBackground: '#07090e',
            borderColor: u.accentColor || '#38bdf8',
            panels: [
              {
                id: 'panel-' + Date.now(),
                panelNumber: 1,
                shotType: 'Plano General',
                cameraAngle: 'Frontal',
                locationId: '',
                characterIds: [],
                actionDescription: 'Primera viñeta del capítulo.',
                lightingMood: 'Luz dramática',
                aspectRatio: '--ar 16:9',
                assetId: '',
                imageZoom: 100,
                imageOffsetX: 50,
                imageOffsetY: 50,
                bubbles: []
              }
            ]
          }
        ]
      };
      u.episodes.push(newEp);
      state.selectedEpisodeId = newEp.id;
    }
    closeModal();
    scheduleSave();
    renderAll();
  });
}

function openInsertIllustrationModal(u, ep) {
  openModal(
    'Insertar Ilustración IA en el Manuscrito de Novela',
    `
      <div>
        <label>Selecciona una Imagen de tu Bóveda IA</label>
        <select id="modNovAsset">
          ${(u.assets || [])
            .map((a) => `<option value="${esc(a.id)}">${esc(a.title)}</option>`)
            .join('')}
        </select>
      </div>
      <div>
        <label>Pie de Ilustración (Opcional)</label>
        <input type="text" id="modNovCaption" placeholder="Ej: Lyra desciende a la bóveda sumergida" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button id="btnCancelNovIll" class="btn-ghost">Cancelar</button>
        <button id="btnConfirmNovIll" class="btn-accent">Insertar en el Capítulo</button>
      </div>
    `
  );

  document.getElementById('btnCancelNovIll').addEventListener('click', closeModal);
  document.getElementById('btnConfirmNovIll').addEventListener('click', () => {
    const aid = document.getElementById('modNovAsset').value;
    const cap = document.getElementById('modNovCaption').value.trim();
    if (aid) {
      const tag = `\n\n[[ILUSTRACION:${aid}|${cap}]]\n\n`;
      ep.proseContent = (ep.proseContent || '') + tag;
      scheduleSave();
      closeModal();
      renderAll();
    }
  });
}

// ============================================================================
// NAVEGACIÓN E INICIALIZACIÓN
// ============================================================================
function switchTab(tabName) {
  state.activeTab = tabName;
  renderAll();
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  const menu = document.getElementById('projectMenu');
  document.getElementById('btnProjectMenu').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) closeProjectMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeProjectMenu(); });
  document.getElementById('brandHome').addEventListener('click', () => switchTab('home'));
  document.getElementById('btnNewUniverse').addEventListener('click', () => { closeProjectMenu(); openUniverseModal(null); });
  document.getElementById('btnEditUniverse').addEventListener('click', () => {
    const u = getActiveUniverse();
    if (u) openUniverseModal(u);
  });

  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  document.getElementById('btnExportBackup').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_proyectos_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });

  document.getElementById('btnQuickUpload').addEventListener('click', () => {
    triggerFileUpload(() => renderAll());
  });

  const fileInput = document.getElementById('globalFileInput');
  fileInput.addEventListener('change', async () => {
    const u = getActiveUniverse();
    if (!u || !fileInput.files || fileInput.files.length === 0) return;
    const defaultPrompt = (state.UploadCallback && state.UploadCallback.defaultPrompt) || '';
    const uploaded = await uploadFilesBatch(u, fileInput.files, defaultPrompt);
    if (state.UploadCallback && typeof state.UploadCallback.onUploaded === 'function' && uploaded[0]) {
      state.UploadCallback.onUploaded(uploaded[0]);
    } else {
      renderAll();
    }
    state.UploadCallback = null;
  });

  loadStudioState();
});
