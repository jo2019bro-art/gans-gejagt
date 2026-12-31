/* ==========================================================================
   gans-gejagt.fun – Mobile-First PWA Application Logic
   ========================================================================== */

(() => {
  'use strict';

  // --------------------------------------------------------------------------
  // 1. Konfiguration (Supabase Project URL & Anon Key hier eintragen)
  // --------------------------------------------------------------------------
  const SUPABASE_CONFIG = {
    url: '[HIER URL]',
    anonKey: '[HIER KEY]',
    bucket: 'goose-photos',
  };

  // Optional: Kostenloser CARTO API Key (https://carto.com/basemaps/apikey) fuer
  // CartoDB Positron. Ohne Key wird automatisch ein heller, entsaettigter OSM-Layer genutzt.
  const CARTO_API_KEY = '';
  const MAP_DEFAULT_CENTER = [50.795, 7.21]; // Siegburg / Hennef
  const MAP_DEFAULT_ZOOM = 13;

  const IMAGE_MAX_PX = 1000;
  const IMAGE_JPEG_QUALITY = 0.75;
  const LOCAL_STORAGE_KEY = 'gans_gejagt_local_store_v1';

  const POINTS = {
    PLAIN_DISCOVER: 2,
    PLAIN_CHECKIN: 1,
    QUOTE_DISCOVER: 4,
    QUOTE_CHECKIN: 2,
  };

  // --------------------------------------------------------------------------
  // 2. App-State
  // --------------------------------------------------------------------------
  const state = {
    supabase: null,
    isDemoMode: false,
    user: null,
    profile: null,
    profilesById: new Map(),
    geese: [],
    sightings: [],
    activeView: 'map',
    activeFilter: 'all', // 'all' | 'quote' | 'plain'
    authMode: 'login', // 'login' | 'signup'

    // Leaflet
    map: null,
    markersLayer: null,
    userMarker: null,
    userAccuracyCircle: null,
    tempPinMarker: null,
    liveLocation: null, // { lat, lng, accuracy }
    geoWatchId: null,
    isPinMode: false,

    // Neue Gans Formular
    newGooseCoords: null, // { lat, lng, source }
    newGoosePhoto: null, // { blob, previewUrl, originalSize, compressedSize, width, height }
    detectedExifGps: null, // { lat, lng }

    // Detail / Check-in
    selectedGooseId: null,
    checkinPhoto: null,
  };

  // Demo-Daten (nur aktiv, solange [HIER URL] / [HIER KEY] Platzhalter sind)
  const DEMO_PROFILES = [
    { id: 'demo-u1', username: 'SiegburgScout' },
    { id: 'demo-u2', username: 'HennefHunter' },
    { id: 'demo-u3', username: 'AggerSprayer' },
  ];

  const DEMO_GEESE = [
    {
      id: 'demo-g1',
      discovered_by: 'demo-u1',
      lat: 50.7968,
      lng: 7.2036,
      has_quote: true,
      quote_text: 'Gans oder gar nicht!',
      title: 'Unterführung Bahnhof Siegburg',
      description: null,
      photo_url: null,
      created_at: '2026-12-28T11:20:00Z',
    },
    {
      id: 'demo-g2',
      discovered_by: 'demo-u2',
      lat: 50.7764,
      lng: 7.2835,
      has_quote: false,
      quote_text: null,
      title: 'Stromkasten Hennef Marktplatz',
      description: null,
      photo_url: null,
      created_at: '2026-12-29T14:45:00Z',
    },
    {
      id: 'demo-g3',
      discovered_by: 'demo-u1',
      lat: 50.7921,
      lng: 7.2248,
      has_quote: true,
      quote_text: 'Mach mal gans entspannt!',
      title: 'Brückenpfeiler Siegbrücke',
      description: null,
      photo_url: null,
      created_at: '2026-12-30T09:10:00Z',
    },
    {
      id: 'demo-g4',
      discovered_by: 'demo-u3',
      lat: 50.8022,
      lng: 7.2089,
      has_quote: false,
      quote_text: null,
      title: 'Mauer am Michaelsberg-Aufgang',
      description: null,
      photo_url: null,
      created_at: '2026-12-30T16:30:00Z',
    },
  ];

  const DEMO_SIGHTINGS = [
    { id: 'demo-s1', goose_id: 'demo-g1', user_id: 'demo-u2', photo_url: null, created_at: '2026-12-29T10:00:00Z' },
    { id: 'demo-s2', goose_id: 'demo-g1', user_id: 'demo-u3', photo_url: null, created_at: '2026-12-30T12:15:00Z' },
    { id: 'demo-s3', goose_id: 'demo-g2', user_id: 'demo-u1', photo_url: null, created_at: '2026-12-30T15:00:00Z' },
  ];

  // --------------------------------------------------------------------------
  // 3. DOM-Referenzen
  // --------------------------------------------------------------------------
  const dom = {
    loadingOverlay: document.getElementById('loading-overlay'),
    loadingMessage: document.getElementById('loading-message'),
    toastContainer: document.getElementById('toast-container'),
    demoBanner: document.getElementById('demo-banner'),
    btnDismissDemo: document.getElementById('btn-dismiss-demo'),
    pinModeBanner: document.getElementById('pin-mode-banner'),
    btnCancelPinMode: document.getElementById('btn-cancel-pin-mode'),

    // Header & Filter
    btnHeaderAuth: document.getElementById('btn-header-auth'),
    authPillLabel: document.getElementById('auth-pill-label'),
    filterBar: document.getElementById('filter-bar'),
    filterChips: Array.from(document.querySelectorAll('.filter-chip')),
    countAll: document.getElementById('count-all'),
    countQuote: document.getElementById('count-quote'),
    countPlain: document.getElementById('count-plain'),

    // Views & Nav
    views: {
      map: document.getElementById('view-map'),
      leaderboard: document.getElementById('view-leaderboard'),
      profile: document.getElementById('view-profile'),
    },
    navItems: Array.from(document.querySelectorAll('.nav-item')),

    // Map Controls
    mapEl: document.getElementById('map'),
    btnLocate: document.getElementById('btn-locate'),
    btnManualPin: document.getElementById('btn-manual-pin'),
    btnRefresh: document.getElementById('btn-refresh'),
    btnNewGooseGps: document.getElementById('btn-new-goose-gps'),

    // Leaderboard
    statTotalGeese: document.getElementById('stat-total-geese'),
    statQuoteGeese: document.getElementById('stat-quote-geese'),
    statTotalHunters: document.getElementById('stat-total-hunters'),
    myRankBanner: document.getElementById('my-rank-banner'),
    leaderboardList: document.getElementById('leaderboard-list'),

    // Profile
    profileLoggedOut: document.getElementById('profile-logged-out'),
    profileLoggedIn: document.getElementById('profile-logged-in'),
    btnProfileLogin: document.getElementById('btn-profile-login'),
    btnProfileRegister: document.getElementById('btn-profile-register'),
    btnLogout: document.getElementById('btn-logout'),
    profileAvatar: document.getElementById('profile-avatar'),
    profileUsername: document.getElementById('profile-username'),
    profileEmail: document.getElementById('profile-email'),
    myStatPoints: document.getElementById('my-stat-points'),
    myStatDiscovered: document.getElementById('my-stat-discovered'),
    myStatQuotes: document.getElementById('my-stat-quotes'),
    myStatCheckins: document.getElementById('my-stat-checkins'),
    myCollectionCount: document.getElementById('my-collection-count'),
    myCollectionList: document.getElementById('my-collection-list'),

    // Modal: Neue Gans
    modalNewGoose: document.getElementById('modal-new-goose'),
    formNewGoose: document.getElementById('form-new-goose'),
    newLocSource: document.getElementById('new-loc-source'),
    newLocCoords: document.getElementById('new-loc-coords'),
    btnUseLiveGps: document.getElementById('btn-use-live-gps'),
    btnPickOnMap: document.getElementById('btn-pick-on-map'),
    newPhotoDropzone: document.getElementById('new-photo-dropzone'),
    newGoosePhoto: document.getElementById('new-goose-photo'),
    newPhotoPlaceholder: document.getElementById('new-photo-placeholder'),
    newPhotoPreviewWrap: document.getElementById('new-photo-preview-wrap'),
    newPhotoPreview: document.getElementById('new-photo-preview'),
    newPhotoStats: document.getElementById('new-photo-stats'),
    btnRemoveNewPhoto: document.getElementById('btn-remove-new-photo'),
    exifGpsBanner: document.getElementById('exif-gps-banner'),
    exifGpsCoords: document.getElementById('exif-gps-coords'),
    btnApplyExifGps: document.getElementById('btn-apply-exif-gps'),
    quoteFieldGroup: document.getElementById('quote-field-group'),
    newGooseQuote: document.getElementById('new-goose-quote'),
    newGooseTitle: document.getElementById('new-goose-title'),
    btnSubmitGoose: document.getElementById('btn-submit-goose'),

    // Modal: Detail / Check-in
    modalDetail: document.getElementById('modal-goose-detail'),
    detailTypeBadge: document.getElementById('detail-type-badge'),
    detailPointsBadge: document.getElementById('detail-points-badge'),
    detailPhotoWrap: document.getElementById('detail-photo-wrap'),
    detailPhoto: document.getElementById('detail-photo'),
    detailQuote: document.getElementById('detail-quote'),
    detailTitle: document.getElementById('detail-title'),
    detailDiscoverer: document.getElementById('detail-discoverer'),
    detailDate: document.getElementById('detail-date'),
    detailMapsLink: document.getElementById('detail-maps-link'),
    detailCheckinArea: document.getElementById('detail-checkin-area'),
    checkinPhoto: document.getElementById('checkin-photo'),
    checkinPhotoPreviewWrap: document.getElementById('checkin-photo-preview-wrap'),
    checkinPhotoPreview: document.getElementById('checkin-photo-preview'),
    checkinPhotoStats: document.getElementById('checkin-photo-stats'),
    btnRemoveCheckinPhoto: document.getElementById('btn-remove-checkin-photo'),
    btnCheckin: document.getElementById('btn-checkin'),
    detailCollectedBadge: document.getElementById('detail-collected-badge'),
    detailSightingsCount: document.getElementById('detail-sightings-count'),
    detailSightingsList: document.getElementById('detail-sightings-list'),
    detailOwnerActions: document.getElementById('detail-owner-actions'),
    btnDeleteGoose: document.getElementById('btn-delete-goose'),

    // Modal: Auth
    modalAuth: document.getElementById('modal-auth'),
    modalAuthTitle: document.getElementById('modal-auth-title'),
    authTabs: Array.from(document.querySelectorAll('.auth-tab')),
    formAuth: document.getElementById('form-auth'),
    authUsernameGroup: document.getElementById('auth-username-group'),
    authUsername: document.getElementById('auth-username'),
    authEmail: document.getElementById('auth-email'),
    authPassword: document.getElementById('auth-password'),
    btnSubmitAuth: document.getElementById('btn-submit-auth'),

    // Lightbox
    modalLightbox: document.getElementById('modal-lightbox'),
    lightboxImg: document.getElementById('lightbox-img'),
  };

  // --------------------------------------------------------------------------
  // 4. Hilfsfunktionen (Escaping, Formatierung, Toast, Loader)
  // --------------------------------------------------------------------------
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCoords(lat, lng) {
    return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDateDe(isoString) {
    if (!isoString) return '–';
    try {
      return new Intl.DateTimeFormat('de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(isoString));
    } catch {
      return '–';
    }
  }

  function setGlobalLoading(visible, message = 'Lade…') {
    dom.loadingMessage.textContent = message;
    dom.loadingOverlay.classList.toggle('hidden', !visible);
  }

  function setButtonLoading(button, isLoading, loadingText) {
    if (!button) return;
    const spinner = button.querySelector('.btn-spinner');
    const label = button.querySelector('.btn-label');

    if (isLoading) {
      if (label && !button.dataset.originalLabel) {
        button.dataset.originalLabel = label.textContent;
      }
      button.disabled = true;
      if (spinner) spinner.classList.remove('hidden');
      if (label && loadingText) label.textContent = loadingText;
    } else {
      button.disabled = false;
      if (spinner) spinner.classList.add('hidden');
      if (label && button.dataset.originalLabel) {
        label.textContent = button.dataset.originalLabel;
        delete button.dataset.originalLabel;
      }
    }
  }

  function showToast(message, type = 'info', durationMs = 4200) {
    const toast = document.createElement('div');
    toast.className = `toast is-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const textSpan = document.createElement('span');
    textSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Schließen');
    closeBtn.innerHTML = '&times;';

    const removeToast = () => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    };

    closeBtn.addEventListener('click', removeToast);
    toast.appendChild(textSpan);
    toast.appendChild(closeBtn);
    dom.toastContainer.appendChild(toast);

    window.setTimeout(removeToast, durationMs);
  }

  function openModal(modalEl) {
    modalEl.classList.remove('hidden');
  }

  function closeModal(modalEl) {
    modalEl.classList.add('hidden');
    if (modalEl === dom.modalNewGoose) {
      clearTempPin();
    }
  }

  function isSupabaseConfigured() {
    const { url, anonKey } = SUPABASE_CONFIG;
    if (!url || !anonKey) return false;
    if (url.includes('[HIER') || anonKey.includes('[HIER')) return false;
    return /^https:\/\/.+/i.test(url.trim()) && anonKey.trim().length > 20;
  }

  // --------------------------------------------------------------------------
  // 4b. Lokaler Testmodus-Speicher (localStorage Fallback ohne Supabase)
  // --------------------------------------------------------------------------
  function createInitialLocalStore() {
    return {
      users: [],
      sessionUserId: null,
      profiles: DEMO_PROFILES.map((p) => ({ ...p })),
      geese: DEMO_GEESE.map((g) => ({ ...g })),
      sightings: DEMO_SIGHTINGS.map((s) => ({ ...s })),
    };
  }

  function loadLocalStore() {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) {
        const fresh = createInitialLocalStore();
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(fresh));
        return fresh;
      }
      const parsed = JSON.parse(raw);
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessionUserId: parsed.sessionUserId || null,
        profiles: Array.isArray(parsed.profiles) ? parsed.profiles : DEMO_PROFILES.map((p) => ({ ...p })),
        geese: Array.isArray(parsed.geese) ? parsed.geese : DEMO_GEESE.map((g) => ({ ...g })),
        sightings: Array.isArray(parsed.sightings) ? parsed.sightings : DEMO_SIGHTINGS.map((s) => ({ ...s })),
      };
    } catch {
      return createInitialLocalStore();
    }
  }

  function saveLocalStore(store) {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
    } catch (err) {
      if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
        throw new Error(
          'Lokaler Browser-Speicher ist voll. Bitte lösche eine ältere Test-Gans oder wähle ein kleineres Foto.'
        );
      }
      throw new Error('Lokale Daten konnten nicht im Browser gespeichert werden.');
    }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Foto konnte nicht als Data-URL gelesen werden.'));
      reader.readAsDataURL(blob);
    });
  }

  function restoreLocalSession() {
    const store = loadLocalStore();
    if (!store.sessionUserId) {
      state.user = null;
      state.profile = null;
      return;
    }
    const foundUser = store.users.find((u) => u.id === store.sessionUserId);
    if (!foundUser) {
      store.sessionUserId = null;
      saveLocalStore(store);
      state.user = null;
      state.profile = null;
      return;
    }
    state.user = {
      id: foundUser.id,
      email: foundUser.email,
      user_metadata: { username: foundUser.username },
    };
    state.profile = { id: foundUser.id, username: foundUser.username };
  }

  // --------------------------------------------------------------------------
  // 5. Supabase Initialisierung & Auth
  // --------------------------------------------------------------------------
  function initSupabase() {
    if (!isSupabaseConfigured()) {
      state.isDemoMode = true;
      dom.demoBanner.classList.remove('hidden');
      document.getElementById('app').classList.add('has-demo-banner');
      return;
    }

    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      state.isDemoMode = true;
      showToast('Supabase SDK konnte nicht geladen werden. Vorschau-Modus aktiv.', 'warning');
      return;
    }

    state.supabase = window.supabase.createClient(
      SUPABASE_CONFIG.url.trim(),
      SUPABASE_CONFIG.anonKey.trim()
    );

    state.supabase.auth.onAuthStateChange(async (_event, session) => {
      state.user = session?.user ?? null;
      await syncCurrentUserProfile();
      updateAuthUI();
      renderMarkers();
      renderLeaderboard();
      renderProfileView();
    });
  }

  async function syncCurrentUserProfile() {
    if (!state.supabase || !state.user) {
      state.profile = null;
      return;
    }

    const { data, error } = await state.supabase
      .from('profiles')
      .select('id, username')
      .eq('id', state.user.id)
      .maybeSingle();

    if (!error && data) {
      state.profile = data;
      state.profilesById.set(data.id, data);
      return;
    }

    // Fallback: Profil aus Auth-Metadaten anlegen, falls Trigger noch nicht lief
    const fallbackUsername =
      (state.user.user_metadata?.username || '').trim() ||
      `${(state.user.email || 'jaeger').split('@')[0]}_${state.user.id.slice(0, 4)}`;

    const { data: created, error: insertError } = await state.supabase
      .from('profiles')
      .upsert({ id: state.user.id, username: fallbackUsername.slice(0, 32) }, { onConflict: 'id' })
      .select('id, username')
      .single();

    if (!insertError && created) {
      state.profile = created;
      state.profilesById.set(created.id, created);
    } else {
      state.profile = { id: state.user.id, username: fallbackUsername };
    }
  }

  function requireLoggedIn(actionDescription) {
    if (!state.user) {
      showToast(`Bitte melde dich an, um ${actionDescription}.`, 'info');
      openAuthModal('login');
      return false;
    }
    return true;
  }

  function openAuthModal(mode = 'login') {
    setAuthMode(mode);
    dom.formAuth.reset();
    openModal(dom.modalAuth);
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const isSignup = mode === 'signup';
    dom.modalAuthTitle.textContent = isSignup ? 'Registrieren' : 'Anmelden';
    dom.authUsernameGroup.classList.toggle('hidden', !isSignup);
    dom.authUsername.required = isSignup;
    dom.authPassword.autocomplete = isSignup ? 'new-password' : 'current-password';

    const label = dom.btnSubmitAuth.querySelector('.btn-label');
    if (label) label.textContent = isSignup ? 'Konto erstellen' : 'Anmelden';

    dom.authTabs.forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();

    const email = dom.authEmail.value.trim();
    const password = dom.authPassword.value;
    const username = dom.authUsername.value.trim();

    if (!email || !email.includes('@')) {
      showToast('Bitte gib eine gültige E-Mail-Adresse ein.', 'error');
      return;
    }
    if (password.length < 6) {
      showToast('Das Passwort muss mindestens 6 Zeichen lang sein.', 'error');
      return;
    }
    if (state.authMode === 'signup' && (username.length < 2 || username.length > 32)) {
      showToast('Bitte wähle einen Username (2 bis 32 Zeichen).', 'error');
      return;
    }

    setButtonLoading(
      dom.btnSubmitAuth,
      true,
      state.authMode === 'signup' ? 'Erstelle Konto…' : 'Melde an…'
    );

    try {
      if (state.isDemoMode) {
        const store = loadLocalStore();
        const normalizedEmail = email.toLowerCase();

        if (state.authMode === 'signup') {
          if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
            throw new Error('Diese E-Mail-Adresse ist bereits registriert.');
          }
          if (store.profiles.some((p) => p.username.toLowerCase() === username.toLowerCase())) {
            throw new Error('Dieser Username ist leider schon vergeben.');
          }

          const newUser = {
            id: `local-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            email: normalizedEmail,
            password,
            username,
            created_at: new Date().toISOString(),
          };
          store.users.push(newUser);
          store.profiles.push({ id: newUser.id, username: newUser.username });
          store.sessionUserId = newUser.id;
          saveLocalStore(store);

          state.user = {
            id: newUser.id,
            email: newUser.email,
            user_metadata: { username: newUser.username },
          };
          state.profile = { id: newUser.id, username: newUser.username };
          await loadAllData(false);
          closeModal(dom.modalAuth);
          showToast(`Willkommen auf der Jagd, @${newUser.username}!`, 'success');
        } else {
          const matchedUser = store.users.find(
            (u) => u.email.toLowerCase() === normalizedEmail && u.password === password
          );
          if (!matchedUser) {
            throw new Error('E-Mail oder Passwort ist falsch.');
          }

          store.sessionUserId = matchedUser.id;
          saveLocalStore(store);

          state.user = {
            id: matchedUser.id,
            email: matchedUser.email,
            user_metadata: { username: matchedUser.username },
          };
          state.profile = { id: matchedUser.id, username: matchedUser.username };
          await loadAllData(false);
          closeModal(dom.modalAuth);
          showToast(`Willkommen zurück, @${matchedUser.username}!`, 'success');
        }
        return;
      }

      if (state.authMode === 'signup') {
        const { data, error } = await state.supabase.auth.signUp({
          email,
          password,
          options: {
            data: { username },
          },
        });

        if (error) throw error;

        if (data.session && data.user) {
          state.user = data.user;
          await state.supabase
            .from('profiles')
            .upsert({ id: data.user.id, username }, { onConflict: 'id' });
          await syncCurrentUserProfile();
          await loadAllData(false);
          closeModal(dom.modalAuth);
          showToast(`Willkommen auf der Jagd, @${username}!`, 'success');
        } else {
          closeModal(dom.modalAuth);
          showToast(
            'Registrierung erfolgreich! Bitte bestätige ggf. deine E-Mail-Adresse und melde dich an.',
            'success',
            6000
          );
        }
      } else {
        const { data, error } = await state.supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;

        state.user = data.user;
        await syncCurrentUserProfile();
        await loadAllData(false);
        closeModal(dom.modalAuth);
        const name = state.profile?.username || email.split('@')[0];
        showToast(`Willkommen zurück, @${name}!`, 'success');
      }
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitAuth, false);
    }
  }

  async function handleLogout() {
    if (state.isDemoMode) {
      const store = loadLocalStore();
      store.sessionUserId = null;
      saveLocalStore(store);
      state.user = null;
      state.profile = null;
      updateAuthUI();
      renderMarkers();
      renderLeaderboard();
      renderProfileView();
      showToast('Erfolgreich abgemeldet.', 'info');
      return;
    }

    if (!state.supabase) return;
    try {
      const { error } = await state.supabase.auth.signOut();
      if (error) throw error;
      state.user = null;
      state.profile = null;
      updateAuthUI();
      renderMarkers();
      renderLeaderboard();
      renderProfileView();
      showToast('Erfolgreich abgemeldet.', 'info');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    }
  }

  function translateSupabaseError(err) {
    const msg = (err?.message || '').toLowerCase();
    if (msg.includes('invalid login credentials')) {
      return 'E-Mail oder Passwort ist falsch.';
    }
    if (msg.includes('email not confirmed')) {
      return 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link in deinem Postfach.';
    }
    if (msg.includes('user already registered')) {
      return 'Diese E-Mail-Adresse ist bereits registriert.';
    }
    if (msg.includes('profiles_username_key') || (msg.includes('duplicate') && msg.includes('username'))) {
      return 'Dieser Username ist leider schon vergeben.';
    }
    if (err?.code === '23505' || msg.includes('sightings_goose_user_unique')) {
      return 'Diese Gans ist bereits in deiner Sammlung!';
    }
    if (msg.includes('row-level security') || msg.includes('permission denied')) {
      return 'Keine Berechtigung – bitte stelle sicher, dass du eingeloggt bist und die RLS-Policies aktiv sind.';
    }
    if (msg.includes('bucket not found')) {
      return `Storage-Bucket "${SUPABASE_CONFIG.bucket}" wurde in Supabase noch nicht angelegt.`;
    }
    return err?.message || 'Ein unerwarteter Fehler ist aufgetreten.';
  }

  // --------------------------------------------------------------------------
  // 6. Daten laden (Öffentlich lesbar: profiles, geese, sightings)
  // --------------------------------------------------------------------------
  async function loadAllData(showSpinner = true) {
    if (showSpinner) setGlobalLoading(true, 'Lade Gänse in Siegburg & Hennef…');

    try {
      if (state.isDemoMode) {
        const store = loadLocalStore();
        state.profilesById = new Map(store.profiles.map((p) => [p.id, p]));
        state.geese = [...store.geese];
        state.sightings = [...store.sightings];
      } else {
        const [profilesRes, geeseRes, sightingsRes] = await Promise.all([
          state.supabase.from('profiles').select('id, username'),
          state.supabase
            .from('geese')
            .select('id, discovered_by, lat, lng, has_quote, quote_text, title, description, photo_url, created_at')
            .order('created_at', { ascending: false }),
          state.supabase
            .from('sightings')
            .select('id, goose_id, user_id, photo_url, created_at')
            .order('created_at', { ascending: false }),
        ]);

        if (profilesRes.error) throw profilesRes.error;
        if (geeseRes.error) throw geeseRes.error;
        if (sightingsRes.error) throw sightingsRes.error;

        state.profilesById = new Map((profilesRes.data || []).map((p) => [p.id, p]));
        state.geese = geeseRes.data || [];
        state.sightings = sightingsRes.data || [];
      }

      updateFilterCounts();
      renderMarkers();
      renderLeaderboard();
      renderProfileView();
      updateAuthUI();

      // Offenes Detail-Modal aktualisieren, falls sichtbar
      if (state.selectedGooseId && !dom.modalDetail.classList.contains('hidden')) {
        const goose = state.geese.find((g) => g.id === state.selectedGooseId);
        if (goose) {
          populateDetailModal(goose);
        } else {
          closeModal(dom.modalDetail);
        }
      }
    } catch (err) {
      console.error('Fehler beim Laden der Daten:', err);
      showToast(`Daten konnten nicht geladen werden: ${translateSupabaseError(err)}`, 'error');
    } finally {
      if (showSpinner) setGlobalLoading(false);
    }
  }

  function getUsername(userId) {
    return state.profilesById.get(userId)?.username || 'Gänse-Jäger';
  }

  // --------------------------------------------------------------------------
  // 7. Karte (Leaflet.js + OpenStreetMap + Live-GPS + Long-Press/Klick)
  // --------------------------------------------------------------------------
  function initMap() {
    state.map = L.map('map', {
      center: MAP_DEFAULT_CENTER,
      zoom: MAP_DEFAULT_ZOOM,
      zoomControl: false,
      tapHold: true,
    });

    if (CARTO_API_KEY && CARTO_API_KEY.trim().length > 0) {
      L.tileLayer(
        `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(
          CARTO_API_KEY.trim()
        )}`,
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
          subdomains: 'abcd',
          maxZoom: 20,
        }
      ).addTo(state.map);
    } else {
      dom.mapEl.classList.add('is-minimal-tiles');
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }).addTo(state.map);
    }

    state.markersLayer = L.layerGroup().addTo(state.map);

    // Klick auf Karte: Im Pin-Modus sofort Formular öffnen, sonst Popup-Angebot
    state.map.on('click', (event) => {
      const { lat, lng } = event.latlng;
      if (state.isPinMode) {
        setPinMode(false);
        openNewGooseModal({ lat, lng, source: 'Manueller Pin' });
        return;
      }

      const popupContent = document.createElement('div');
      popupContent.className = 'map-popup-cta';
      popupContent.innerHTML = `
        <strong>Neue Gans hier gefunden?</strong>
        <small>${escapeHtml(formatCoords(lat, lng))}</small>
        <button type="button" class="btn btn-primary btn-sm btn-full">Gans hier eintragen</button>
      `;

      const popupBtn = popupContent.querySelector('button');
      popupBtn.addEventListener('click', () => {
        state.map.closePopup();
        openNewGooseModal({ lat, lng, source: 'Manueller Pin' });
      });

      L.popup({ closeButton: true, offset: [0, -4] })
        .setLatLng(event.latlng)
        .setContent(popupContent)
        .openOn(state.map);
    });

    // Long-Press / Rechtsklick (Leaflet contextmenu + Touch Long-Press Fallback)
    state.map.on('contextmenu', (event) => {
      const { lat, lng } = event.latlng;
      setPinMode(false);
      openNewGooseModal({ lat, lng, source: 'Manueller Pin (Long-Press)' });
    });

    setupTouchLongPress();
  }

  function setupTouchLongPress() {
    let pressTimer = null;
    let startPoint = null;

    const clearTimer = () => {
      if (pressTimer) {
        window.clearTimeout(pressTimer);
        pressTimer = null;
      }
      startPoint = null;
    };

    dom.mapEl.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) {
          clearTimer();
          return;
        }
        const touch = e.touches[0];
        startPoint = { x: touch.clientX, y: touch.clientY };

        pressTimer = window.setTimeout(() => {
          if (!startPoint || !state.map) return;
          const rect = dom.mapEl.getBoundingClientRect();
          const containerPt = L.point(startPoint.x - rect.left, startPoint.y - rect.top);
          const latlng = state.map.containerPointToLatLng(containerPt);
          clearTimer();
          if (navigator.vibrate) navigator.vibrate(25);
          openNewGooseModal({
            lat: latlng.lat,
            lng: latlng.lng,
            source: 'Manueller Pin (Long-Press)',
          });
        }, 580);
      },
      { passive: true }
    );

    dom.mapEl.addEventListener(
      'touchmove',
      (e) => {
        if (!startPoint || !e.touches.length) return;
        const touch = e.touches[0];
        const dx = touch.clientX - startPoint.x;
        const dy = touch.clientY - startPoint.y;
        if (Math.hypot(dx, dy) > 12) clearTimer();
      },
      { passive: true }
    );

    dom.mapEl.addEventListener('touchend', clearTimer, { passive: true });
    dom.mapEl.addEventListener('touchcancel', clearTimer, { passive: true });
  }

  function createGooseIcon(hasQuote, isCollectedByMe) {
    const typeClass = hasQuote ? 'is-quote' : 'is-plain';
    const svgContent = hasQuote
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
           <path d="M12 2.5l1.9 3.9 4.3.6-3.1 3 .7 4.3L12 12.2 8.2 14.3l.7-4.3-3.1-3 4.3-.6L12 2.5z"/>
           <path d="M6.5 18.5c0-2.1 2.5-3.2 5.5-3.2s5.5 1.1 5.5 3.2c0 1.4-1.8 2.2-5.5 2.2s-5.5-.8-5.5-2.2z" opacity="0.9"/>
         </svg>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
           <path d="M14.5 4.2c1.6 0 2.8 1 2.8 2.4 0 .6-.2 1.1-.6 1.5l2.5.8-2.6 1c-.4 1-.6 2.1-.6 3.5 0 2.8-2.4 4.8-6.4 4.8-3.4 0-5.4-1.5-5.4-3.7 0-2.3 2.3-3.5 5.6-3.3 1.2.1 2.2.4 2.9.9.2-2.2.1-4 .3-5.4.2-1.5.9-2.5 1.5-2.5z"/>
         </svg>`;

    const checkBadge = isCollectedByMe
      ? '<span class="goose-pin-check" title="In deiner Sammlung">✓</span>'
      : '';

    return L.divIcon({
      className: 'goose-pin-wrapper',
      html: `
        <div class="goose-pin ${typeClass}">
          <div class="goose-pin-head">
            <span class="goose-pin-icon">${svgContent}</span>
          </div>
          ${checkBadge}
        </div>
      `,
      iconSize: [38, 46],
      iconAnchor: [19, 42],
    });
  }

  function isGooseCollectedByUser(goose, userId) {
    if (!userId) return false;
    if (goose.discovered_by === userId) return true;
    return state.sightings.some((s) => s.goose_id === goose.id && s.user_id === userId);
  }

  function renderMarkers() {
    if (!state.markersLayer) return;
    state.markersLayer.clearLayers();

    const filtered = state.geese.filter((goose) => {
      if (state.activeFilter === 'quote') return Boolean(goose.has_quote);
      if (state.activeFilter === 'plain') return !goose.has_quote;
      return true;
    });

    const userId = state.user?.id || null;

    filtered.forEach((goose) => {
      const collected = isGooseCollectedByUser(goose, userId);
      const marker = L.marker([goose.lat, goose.lng], {
        icon: createGooseIcon(Boolean(goose.has_quote), collected),
        title: goose.quote_text || goose.title || 'Gänse-Graffiti',
      });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        openDetailModal(goose.id);
      });

      marker.addTo(state.markersLayer);
    });
  }

  function updateFilterCounts() {
    const total = state.geese.length;
    const withQuote = state.geese.filter((g) => g.has_quote).length;
    const withoutQuote = total - withQuote;

    dom.countAll.textContent = String(total);
    dom.countQuote.textContent = String(withQuote);
    dom.countPlain.textContent = String(withoutQuote);
  }

  function setPinMode(enabled) {
    state.isPinMode = enabled;
    dom.pinModeBanner.classList.toggle('hidden', !enabled);
    dom.btnManualPin.classList.toggle('is-pin-active', enabled);
    dom.mapEl.classList.toggle('is-pin-mode', enabled);
  }

  function showTempPin(lat, lng) {
    clearTempPin();
    if (!state.map) return;
    state.tempPinMarker = L.circleMarker([lat, lng], {
      radius: 10,
      color: '#0B3C26',
      weight: 3,
      fillColor: '#D4AF37',
      fillOpacity: 0.9,
    }).addTo(state.map);
  }

  function clearTempPin() {
    if (state.tempPinMarker && state.map) {
      state.map.removeLayer(state.tempPinMarker);
      state.tempPinMarker = null;
    }
  }

  // --------------------------------------------------------------------------
  // 8. Live-GPS Standort (Blauer Punkt + Zentrieren-Button)
  // --------------------------------------------------------------------------
  function updateUserLocationOnMap(lat, lng, accuracy) {
    state.liveLocation = { lat, lng, accuracy };
    if (!state.map) return;

    const latlng = [lat, lng];

    if (!state.userMarker) {
      const blueDotIcon = L.divIcon({
        className: 'user-location-marker',
        html: '<div class="user-dot-pulse"></div>',
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
      state.userMarker = L.marker(latlng, {
        icon: blueDotIcon,
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(state.map);
    } else {
      state.userMarker.setLatLng(latlng);
    }

    const clampedAccuracy = Math.min(Math.max(accuracy || 25, 10), 250);
    if (!state.userAccuracyCircle) {
      state.userAccuracyCircle = L.circle(latlng, {
        radius: clampedAccuracy,
        color: '#2563EB',
        weight: 1.5,
        fillColor: '#2563EB',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(state.map);
    } else {
      state.userAccuracyCircle.setLatLng(latlng);
      state.userAccuracyCircle.setRadius(clampedAccuracy);
    }

    dom.btnLocate.classList.add('is-active');
  }

  function startLocationWatch() {
    if (!('geolocation' in navigator) || state.geoWatchId !== null) return;

    state.geoWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        updateUserLocationOnMap(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy
        );
      },
      () => {
        // Stiller Fehler beim passiven Watch; erst beim aktiven Klick melden
      },
      {
        enableHighAccuracy: true,
        maximumAge: 15000,
        timeout: 15000,
      }
    );
  }

  function requestFreshGps() {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) {
        reject(new Error('Dein Browser unterstützt kein GPS.'));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          };
          updateUserLocationOnMap(loc.lat, loc.lng, loc.accuracy);
          resolve(loc);
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            reject(new Error('Standortfreigabe verweigert. Bitte GPS im Browser erlauben.'));
          } else if (err.code === err.TIMEOUT) {
            reject(new Error('GPS-Zeitüberschreitung – bitte erneut versuchen oder Pin manuell setzen.'));
          } else {
            reject(new Error('Standort konnte gerade nicht ermittelt werden.'));
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 10000,
        }
      );
    });
  }

  async function centerOnLiveLocation() {
    dom.btnLocate.classList.add('is-spinning');
    try {
      const loc = await requestFreshGps();
      startLocationWatch();
      state.map.flyTo([loc.lat, loc.lng], Math.max(state.map.getZoom(), 16), {
        duration: 0.7,
      });
    } catch (err) {
      if (state.liveLocation) {
        state.map.flyTo(
          [state.liveLocation.lat, state.liveLocation.lng],
          Math.max(state.map.getZoom(), 16)
        );
      } else {
        showToast(err.message, 'warning');
      }
    } finally {
      dom.btnLocate.classList.remove('is-spinning');
    }
  }

  // --------------------------------------------------------------------------
  // 9. Foto-Verarbeitung: Clientseitige Canvas-Komprimierung + EXIF-GPS (exifr)
  // --------------------------------------------------------------------------
  async function extractExifGps(file) {
    if (!window.exifr || typeof window.exifr.gps !== 'function') return null;
    try {
      const gps = await window.exifr.gps(file);
      if (
        gps &&
        Number.isFinite(gps.latitude) &&
        Number.isFinite(gps.longitude) &&
        Math.abs(gps.latitude) <= 90 &&
        Math.abs(gps.longitude) <= 180 &&
        !(gps.latitude === 0 && gps.longitude === 0)
      ) {
        return { lat: gps.latitude, lng: gps.longitude };
      }
    } catch (err) {
      console.warn('EXIF-GPS konnte nicht ausgelesen werden:', err);
    }
    return null;
  }

  async function compressImageToJpeg(file, maxDimension = IMAGE_MAX_PX, quality = IMAGE_JPEG_QUALITY) {
    let sourceWidth = 0;
    let sourceHeight = 0;
    let drawSource = null;
    let cleanup = () => {};

    if (typeof window.createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
        drawSource = bitmap;
        cleanup = () => bitmap.close();
      } catch {
        // Fallback auf HTMLImageElement unten
      }
    }

    if (!drawSource) {
      const objectUrl = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
        image.src = objectUrl;
      });
      sourceWidth = img.naturalWidth || img.width;
      sourceHeight = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }

    try {
      const longestSide = Math.max(sourceWidth, sourceHeight);
      const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
      const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
      const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('JPEG-Komprimierung fehlgeschlagen.'))),
          'image/jpeg',
          quality
        );
      });

      const previewUrl = URL.createObjectURL(blob);
      return {
        blob,
        previewUrl,
        width: targetWidth,
        height: targetHeight,
        originalSize: file.size,
        compressedSize: blob.size,
      };
    } finally {
      cleanup();
    }
  }

  async function uploadPhotoToSupabase(blob, prefix = 'goose') {
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const filePath = `${state.user.id}/${prefix}-${uniqueSuffix}.jpg`;

    const { error: uploadError } = await state.supabase.storage
      .from(SUPABASE_CONFIG.bucket)
      .upload(filePath, blob, {
        contentType: 'image/jpeg',
        cacheControl: '31536000',
        upsert: false,
      });

    if (uploadError) throw uploadError;

    const { data } = state.supabase.storage
      .from(SUPABASE_CONFIG.bucket)
      .getPublicUrl(filePath);

    return data.publicUrl;
  }

  // --------------------------------------------------------------------------
  // 10. Neue Gans melden (Fund-Wege 1 & 2)
  // --------------------------------------------------------------------------
  async function handleNewGooseViaLiveGps() {
    if (!requireLoggedIn('eine neue Gans zu melden')) return;

    setGlobalLoading(true, 'Ermittle Live-GPS Standort…');
    try {
      const loc = await requestFreshGps();
      setGlobalLoading(false);
      openNewGooseModal({ lat: loc.lat, lng: loc.lng, source: 'Live-GPS' });
    } catch (err) {
      setGlobalLoading(false);
      const center = state.map.getCenter();
      showToast(`${err.message} Kartenmitte als Startpunkt gewählt.`, 'warning');
      openNewGooseModal({ lat: center.lat, lng: center.lng, source: 'Kartenmitte (anpassbar)' });
    }
  }

  function openNewGooseModal({ lat, lng, source }) {
    if (!requireLoggedIn('eine neue Gans zu melden')) return;

    resetNewGooseForm();
    updateNewGooseLocation(lat, lng, source);
    showTempPin(lat, lng);
    openModal(dom.modalNewGoose);
  }

  function updateNewGooseLocation(lat, lng, source) {
    state.newGooseCoords = { lat, lng, source };
    dom.newLocSource.textContent = source;
    dom.newLocCoords.textContent = formatCoords(lat, lng);
    showTempPin(lat, lng);
  }

  function resetNewGooseForm() {
    dom.formNewGoose.reset();
    clearNewGoosePhoto();
    state.detectedExifGps = null;
    dom.exifGpsBanner.classList.add('hidden');
    syncGooseTypeUI();
  }

  function clearNewGoosePhoto() {
    if (state.newGoosePhoto?.previewUrl) {
      URL.revokeObjectURL(state.newGoosePhoto.previewUrl);
    }
    state.newGoosePhoto = null;
    dom.newGoosePhoto.value = '';
    dom.newPhotoDropzone.classList.remove('is-invalid');
    dom.newPhotoPreview.src = '';
    dom.newPhotoPreviewWrap.classList.add('hidden');
    dom.newPhotoPlaceholder.classList.remove('hidden');
    dom.exifGpsBanner.classList.add('hidden');
    state.detectedExifGps = null;
  }

  function syncGooseTypeUI() {
    const selectedType =
      dom.formNewGoose.querySelector('input[name="gooseType"]:checked')?.value || 'plain';
    const isQuote = selectedType === 'quote';
    dom.quoteFieldGroup.classList.toggle('hidden', !isQuote);
    dom.newGooseQuote.required = isQuote;

    const label = dom.btnSubmitGoose.querySelector('.btn-label');
    if (label && !dom.btnSubmitGoose.disabled) {
      const pts = isQuote ? POINTS.QUOTE_DISCOVER : POINTS.PLAIN_DISCOVER;
      label.textContent = `Gans speichern (+${pts} Pkt.)`;
    }
  }

  async function handleNewGoosePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('Bitte wähle eine gültige Bilddatei aus.', 'error');
      dom.newGoosePhoto.value = '';
      return;
    }

    try {
      // 1) EXIF-GPS VOR der Canvas-Komprimierung auslesen
      const exifGps = await extractExifGps(file);

      // 2) Clientseitige Komprimierung (max. 1000 px, 75 % JPEG)
      const compressed = await compressImageToJpeg(file, IMAGE_MAX_PX, IMAGE_JPEG_QUALITY);

      if (state.newGoosePhoto?.previewUrl) {
        URL.revokeObjectURL(state.newGoosePhoto.previewUrl);
      }
      state.newGoosePhoto = compressed;
      dom.newPhotoDropzone.classList.remove('is-invalid');

      dom.newPhotoPreview.src = compressed.previewUrl;
      dom.newPhotoStats.textContent = `${compressed.width}×${compressed.height} px · ${formatBytes(
        compressed.originalSize
      )} → ${formatBytes(compressed.compressedSize)} JPEG`;
      dom.newPhotoPlaceholder.classList.add('hidden');
      dom.newPhotoPreviewWrap.classList.remove('hidden');

      // 3) EXIF-GPS Standort-Vorschlag anzeigen
      if (exifGps) {
        state.detectedExifGps = exifGps;
        dom.exifGpsCoords.textContent = `Koordinaten: ${formatCoords(exifGps.lat, exifGps.lng)}`;
        dom.exifGpsBanner.classList.remove('hidden');
        showToast('EXIF-GPS im Foto erkannt – du kannst den Standort übernehmen!', 'info');
      } else {
        state.detectedExifGps = null;
        dom.exifGpsBanner.classList.add('hidden');
      }
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Foto konnte nicht verarbeitet werden.', 'error');
      clearNewGoosePhoto();
    }
  }

  async function handleNewGooseSubmit(event) {
    event.preventDefault();

    if (!state.newGoosePhoto?.blob) {
      dom.newPhotoDropzone.classList.add('is-invalid');
      showToast('Bitte füge ein Foto hinzu – ein Foto ist Pflicht, um eine Gans als entdeckt zu melden.', 'error');
      dom.newGoosePhoto.focus();
      return;
    }

    if (!requireLoggedIn('eine neue Gans zu speichern')) return;

    if (!state.newGooseCoords) {
      showToast('Bitte wähle einen Standort auf der Karte oder per GPS.', 'error');
      return;
    }

    const selectedType =
      dom.formNewGoose.querySelector('input[name="gooseType"]:checked')?.value || 'plain';
    const hasQuote = selectedType === 'quote';
    const quoteText = dom.newGooseQuote.value.trim();
    const title = dom.newGooseTitle.value.trim();

    if (hasQuote && !quoteText) {
      showToast('Bitte gib den Spruch auf dem Graffiti ein.', 'error');
      dom.newGooseQuote.focus();
      return;
    }

    setButtonLoading(dom.btnSubmitGoose, true, 'Lade hoch & speichere…');

    try {
      let inserted = null;

      if (state.isDemoMode) {
        const photoDataUrl = await blobToDataUrl(state.newGoosePhoto.blob);
        const store = loadLocalStore();
        const newGoose = {
          id: `local-g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          discovered_by: state.user.id,
          lat: state.newGooseCoords.lat,
          lng: state.newGooseCoords.lng,
          has_quote: hasQuote,
          quote_text: hasQuote ? quoteText : null,
          title: title || null,
          description: null,
          photo_url: photoDataUrl,
          created_at: new Date().toISOString(),
        };
        store.geese.unshift(newGoose);
        saveLocalStore(store);
        inserted = { id: newGoose.id, lat: newGoose.lat, lng: newGoose.lng };
      } else {
        const photoUrl = await uploadPhotoToSupabase(state.newGoosePhoto.blob, 'goose');

        const payload = {
          discovered_by: state.user.id,
          lat: state.newGooseCoords.lat,
          lng: state.newGooseCoords.lng,
          has_quote: hasQuote,
          quote_text: hasQuote ? quoteText : null,
          title: title || null,
          photo_url: photoUrl,
        };

        const { data, error } = await state.supabase
          .from('geese')
          .insert(payload)
          .select('id, lat, lng')
          .single();

        if (error) throw error;
        inserted = data;
      }

      closeModal(dom.modalNewGoose);
      await loadAllData(false);

      if (inserted && state.map) {
        state.map.flyTo([inserted.lat, inserted.lng], Math.max(state.map.getZoom(), 16), {
          duration: 0.65,
        });
      }

      const earned = hasQuote ? POINTS.QUOTE_DISCOVER : POINTS.PLAIN_DISCOVER;
      showToast(`Neue Gans eingetragen! +${earned} Punkte für dich.`, 'success');
    } catch (err) {
      console.error('Upload/Speichern fehlgeschlagen:', err);
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitGoose, false);
      syncGooseTypeUI();
    }
  }

  // --------------------------------------------------------------------------
  // 11. Bestehende Gans anklicken -> Detail & "In Sammlung hinzufügen" (Fund-Weg 3)
  // --------------------------------------------------------------------------
  function openDetailModal(gooseId) {
    const goose = state.geese.find((g) => g.id === gooseId);
    if (!goose) return;

    state.selectedGooseId = gooseId;
    clearCheckinPhoto();
    populateDetailModal(goose);
    openModal(dom.modalDetail);
  }

  function populateDetailModal(goose) {
    const isQuote = Boolean(goose.has_quote);
    const checkinPts = isQuote ? POINTS.QUOTE_CHECKIN : POINTS.PLAIN_CHECKIN;
    const discoverPts = isQuote ? POINTS.QUOTE_DISCOVER : POINTS.PLAIN_DISCOVER;

    dom.detailTypeBadge.className = `badge ${isQuote ? 'badge-quote' : 'badge-plain'}`;
    dom.detailTypeBadge.textContent = isQuote ? 'Mit Spruch' : 'Ohne Spruch';
    dom.detailPointsBadge.textContent = `Entdecker ${discoverPts} · Check-in ${checkinPts} Pkt.`;

    if (goose.photo_url) {
      dom.detailPhoto.src = goose.photo_url;
      dom.detailPhotoWrap.classList.remove('hidden');
    } else {
      dom.detailPhoto.src = '';
      dom.detailPhotoWrap.classList.add('hidden');
    }

    if (isQuote && goose.quote_text) {
      dom.detailQuote.textContent = `„${goose.quote_text}“`;
      dom.detailQuote.classList.remove('hidden');
    } else {
      dom.detailQuote.classList.add('hidden');
    }

    dom.detailTitle.textContent =
      goose.title || (isQuote ? 'Spruch-Gans' : 'Gänse-Graffiti');
    dom.detailDiscoverer.textContent = `@${getUsername(goose.discovered_by)}`;
    dom.detailDate.textContent = formatDateDe(goose.created_at);
    dom.detailMapsLink.href = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(
      goose.lat
    )}&mlon=${encodeURIComponent(goose.lng)}#map=17/${encodeURIComponent(
      goose.lat
    )}/${encodeURIComponent(goose.lng)}`;

    const gooseSightings = state.sightings.filter(
      (s) => s.goose_id === goose.id && s.user_id !== goose.discovered_by
    );
    dom.detailSightingsCount.textContent =
      gooseSightings.length === 1 ? '1 Check-in' : `${gooseSightings.length} Check-ins`;

    if (gooseSightings.length === 0) {
      dom.detailSightingsList.innerHTML =
        '<span class="muted">Noch keine weiteren Check-ins – sei der Erste!</span>';
    } else {
      dom.detailSightingsList.innerHTML = gooseSightings
        .map(
          (s) =>
            `<span class="sighting-chip">@${escapeHtml(getUsername(s.user_id))} · ${escapeHtml(
              formatDateDe(s.created_at)
            )}</span>`
        )
        .join('');
    }

    // Status für eingeloggten Nutzer
    const userId = state.user?.id || null;
    const isDiscoverer = Boolean(userId && goose.discovered_by === userId);
    const hasCheckedIn = Boolean(
      userId && gooseSightings.some((s) => s.user_id === userId)
    );

    if (isDiscoverer) {
      dom.detailCheckinArea.classList.add('hidden');
      dom.detailCollectedBadge.textContent = `⭐ Von dir entdeckt (+${discoverPts} Pkt.)`;
      dom.detailCollectedBadge.classList.remove('hidden');
      dom.detailOwnerActions.classList.remove('hidden');
    } else if (hasCheckedIn) {
      dom.detailCheckinArea.classList.add('hidden');
      dom.detailCollectedBadge.textContent = `✓ Bereits in deiner Sammlung (+${checkinPts} Pkt.)`;
      dom.detailCollectedBadge.classList.remove('hidden');
      dom.detailOwnerActions.classList.add('hidden');
    } else {
      dom.detailCheckinArea.classList.remove('hidden');
      dom.detailCollectedBadge.classList.add('hidden');
      dom.detailOwnerActions.classList.add('hidden');
      const btnLabel = dom.btnCheckin.querySelector('.btn-label');
      if (btnLabel) {
        btnLabel.textContent = `In Sammlung hinzufügen (+${checkinPts} Pkt.)`;
      }
    }
  }

  function clearCheckinPhoto() {
    if (state.checkinPhoto?.previewUrl) {
      URL.revokeObjectURL(state.checkinPhoto.previewUrl);
    }
    state.checkinPhoto = null;
    dom.checkinPhoto.value = '';
    dom.checkinPhotoPreview.src = '';
    dom.checkinPhotoPreviewWrap.classList.add('hidden');
  }

  async function handleCheckinPhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showToast('Bitte wähle eine gültige Bilddatei aus.', 'error');
      dom.checkinPhoto.value = '';
      return;
    }

    try {
      const compressed = await compressImageToJpeg(file, IMAGE_MAX_PX, IMAGE_JPEG_QUALITY);
      if (state.checkinPhoto?.previewUrl) {
        URL.revokeObjectURL(state.checkinPhoto.previewUrl);
      }
      state.checkinPhoto = compressed;
      dom.checkinPhotoPreview.src = compressed.previewUrl;
      dom.checkinPhotoStats.textContent = `${compressed.width}×${compressed.height} px · ${formatBytes(
        compressed.compressedSize
      )}`;
      dom.checkinPhotoPreviewWrap.classList.remove('hidden');
    } catch (err) {
      showToast(err.message || 'Check-in Foto konnte nicht verarbeitet werden.', 'error');
      clearCheckinPhoto();
    }
  }

  async function handleCheckinClick() {
    if (!requireLoggedIn('diese Gans in deine Sammlung aufzunehmen')) return;

    const goose = state.geese.find((g) => g.id === state.selectedGooseId);
    if (!goose) return;

    setButtonLoading(dom.btnCheckin, true, 'Speichere Check-in…');

    try {
      if (state.isDemoMode) {
        if (goose.discovered_by === state.user.id) {
          throw new Error('Deine eigene Entdeckung ist bereits in deiner Sammlung.');
        }
        const store = loadLocalStore();
        const duplicate = store.sightings.some(
          (s) => s.goose_id === goose.id && s.user_id === state.user.id
        );
        if (duplicate) {
          throw new Error('Diese Gans ist bereits in deiner Sammlung!');
        }

        let photoDataUrl = null;
        if (state.checkinPhoto?.blob) {
          photoDataUrl = await blobToDataUrl(state.checkinPhoto.blob);
        }

        store.sightings.unshift({
          id: `local-s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          goose_id: goose.id,
          user_id: state.user.id,
          photo_url: photoDataUrl,
          created_at: new Date().toISOString(),
        });
        saveLocalStore(store);
      } else {
        let photoUrl = null;
        if (state.checkinPhoto?.blob) {
          photoUrl = await uploadPhotoToSupabase(state.checkinPhoto.blob, 'checkin');
        }

        const { error } = await state.supabase.from('sightings').insert({
          goose_id: goose.id,
          user_id: state.user.id,
          photo_url: photoUrl,
        });

        if (error) throw error;
      }

      clearCheckinPhoto();
      await loadAllData(false);

      const pts = goose.has_quote ? POINTS.QUOTE_CHECKIN : POINTS.PLAIN_CHECKIN;
      showToast(`Zur Sammlung hinzugefügt! +${pts} Punkte.`, 'success');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnCheckin, false);
    }
  }

  async function handleDeleteGoose() {
    if (!requireLoggedIn('diese Gans zu löschen')) return;
    const goose = state.geese.find((g) => g.id === state.selectedGooseId);
    if (!goose || goose.discovered_by !== state.user.id) return;

    const confirmed = window.confirm(
      'Möchtest du diese von dir entdeckte Gans wirklich dauerhaft löschen?'
    );
    if (!confirmed) return;

    dom.btnDeleteGoose.disabled = true;
    try {
      if (state.isDemoMode) {
        const store = loadLocalStore();
        store.geese = store.geese.filter((g) => !(g.id === goose.id && g.discovered_by === state.user.id));
        store.sightings = store.sightings.filter((s) => s.goose_id !== goose.id);
        saveLocalStore(store);
      } else {
        const { error } = await state.supabase
          .from('geese')
          .delete()
          .eq('id', goose.id)
          .eq('discovered_by', state.user.id);

        if (error) throw error;
      }

      closeModal(dom.modalDetail);
      await loadAllData(false);
      showToast('Gans wurde gelöscht.', 'info');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      dom.btnDeleteGoose.disabled = false;
    }
  }

  // --------------------------------------------------------------------------
  // 12. Leaderboard & Profil-Berechnung
  // --------------------------------------------------------------------------
  function computeLeaderboardRows() {
    const geeseById = new Map(state.geese.map((g) => [g.id, g]));
    const statsByUser = new Map();

    const ensureUser = (userId) => {
      if (!statsByUser.has(userId)) {
        statsByUser.set(userId, {
          userId,
          username: getUsername(userId),
          totalPoints: 0,
          discoveredCount: 0,
          checkinCount: 0,
          quoteGeeseCount: 0,
          totalGeeseCount: 0,
        });
      }
      return statsByUser.get(userId);
    };

    state.profilesById.forEach((profile) => {
      ensureUser(profile.id);
    });

    state.geese.forEach((goose) => {
      const entry = ensureUser(goose.discovered_by);
      entry.discoveredCount += 1;
      entry.totalGeeseCount += 1;
      if (goose.has_quote) {
        entry.quoteGeeseCount += 1;
        entry.totalPoints += POINTS.QUOTE_DISCOVER;
      } else {
        entry.totalPoints += POINTS.PLAIN_DISCOVER;
      }
    });

    state.sightings.forEach((sighting) => {
      const goose = geeseById.get(sighting.goose_id);
      if (!goose || goose.discovered_by === sighting.user_id) return;

      const entry = ensureUser(sighting.user_id);
      entry.checkinCount += 1;
      entry.totalGeeseCount += 1;
      if (goose.has_quote) {
        entry.quoteGeeseCount += 1;
        entry.totalPoints += POINTS.QUOTE_CHECKIN;
      } else {
        entry.totalPoints += POINTS.PLAIN_CHECKIN;
      }
    });

    return Array.from(statsByUser.values()).sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.discoveredCount !== a.discoveredCount) return b.discoveredCount - a.discoveredCount;
      if (b.quoteGeeseCount !== a.quoteGeeseCount) return b.quoteGeeseCount - a.quoteGeeseCount;
      return a.username.localeCompare(b.username, 'de');
    });
  }

  function renderLeaderboard() {
    const rows = computeLeaderboardRows();
    const totalGeese = state.geese.length;
    const quoteGeese = state.geese.filter((g) => g.has_quote).length;
    const activeHunters = rows.filter((r) => r.totalGeeseCount > 0).length;

    dom.statTotalGeese.textContent = String(totalGeese);
    dom.statQuoteGeese.textContent = String(quoteGeese);
    dom.statTotalHunters.textContent = String(activeHunters);

    // Eigener Rang
    const myIndex = state.user ? rows.findIndex((r) => r.userId === state.user.id) : -1;
    if (myIndex >= 0) {
      const me = rows[myIndex];
      dom.myRankBanner.innerHTML = `
        <div>
          <strong>Dein Rang: #${myIndex + 1}</strong>
          <div class="muted">${me.discoveredCount} entdeckt · ${me.quoteGeeseCount} Spruch-Gänse · ${me.checkinCount} Check-ins</div>
        </div>
        <div class="lb-points">
          <span class="lb-points-value">${me.totalPoints}</span>
          <span class="lb-points-label">Punkte</span>
        </div>
      `;
      dom.myRankBanner.classList.remove('hidden');
    } else {
      dom.myRankBanner.classList.add('hidden');
    }

    if (rows.length === 0) {
      dom.leaderboardList.innerHTML =
        '<div class="empty-state">Noch keine Jäger in der Rangliste. Melde die erste Gans!</div>';
      return;
    }

    dom.leaderboardList.innerHTML = rows
      .map((row, index) => {
        const rank = index + 1;
        const rankClass = rank <= 3 ? `rank-${rank}` : '';
        const rankBadge = `#${rank}`;
        const isMe = state.user && row.userId === state.user.id;

        return `
          <div class="lb-row ${isMe ? 'is-me' : ''}">
            <div class="lb-rank ${rankClass}">${rankBadge}</div>
            <div class="lb-user">
              <div class="lb-username">@${escapeHtml(row.username)}${isMe ? ' (Du)' : ''}</div>
              <div class="lb-breakdown">
                <span>🔍 ${row.discoveredCount} entdeckt</span>
                <span>✨ ${row.quoteGeeseCount} mit Spruch</span>
                <span>✓ ${row.checkinCount} Check-ins</span>
              </div>
            </div>
            <div class="lb-points">
              <span class="lb-points-value">${row.totalPoints}</span>
              <span class="lb-points-label">Pkt.</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderProfileView() {
    if (!state.user) {
      dom.profileLoggedOut.classList.remove('hidden');
      dom.profileLoggedIn.classList.add('hidden');
      return;
    }

    dom.profileLoggedOut.classList.add('hidden');
    dom.profileLoggedIn.classList.remove('hidden');

    const username = state.profile?.username || getUsername(state.user.id);
    dom.profileAvatar.textContent = username.slice(0, 1).toUpperCase();
    dom.profileUsername.textContent = `@${username}`;
    dom.profileEmail.textContent = state.user.email || '';

    const rows = computeLeaderboardRows();
    const myStats = rows.find((r) => r.userId === state.user.id) || {
      totalPoints: 0,
      discoveredCount: 0,
      quoteGeeseCount: 0,
      checkinCount: 0,
    };

    dom.myStatPoints.textContent = String(myStats.totalPoints);
    dom.myStatDiscovered.textContent = String(myStats.discoveredCount);
    dom.myStatQuotes.textContent = String(myStats.quoteGeeseCount);
    dom.myStatCheckins.textContent = String(myStats.checkinCount);

    // Eigene Sammlung (entdeckte + eingecheckte Gänse)
    const collectedIds = new Set();
    const myItems = [];

    state.geese.forEach((goose) => {
      if (goose.discovered_by === state.user.id) {
        collectedIds.add(goose.id);
        myItems.push({ goose, role: 'Entdeckt', pts: goose.has_quote ? 4 : 2 });
      }
    });

    state.sightings.forEach((s) => {
      if (s.user_id === state.user.id && !collectedIds.has(s.goose_id)) {
        const goose = state.geese.find((g) => g.id === s.goose_id);
        if (goose) {
          collectedIds.add(goose.id);
          myItems.push({ goose, role: 'Check-in', pts: goose.has_quote ? 2 : 1 });
        }
      }
    });

    dom.myCollectionCount.textContent =
      myItems.length === 1 ? '1 Gans' : `${myItems.length} Gänse`;

    if (myItems.length === 0) {
      dom.myCollectionList.innerHTML =
        '<div class="empty-state">Deine Sammlung ist noch leer. Tippe auf eine Gans auf der Karte oder melde eine neue!</div>';
      return;
    }

    dom.myCollectionList.innerHTML = myItems
      .map(({ goose, role, pts }) => {
        const thumb = goose.photo_url
          ? `<img src="${escapeHtml(goose.photo_url)}" alt="" class="collection-thumb" loading="lazy" />`
          : `<div class="collection-thumb-placeholder ${
              goose.has_quote ? 'is-quote' : 'is-plain'
            }">${goose.has_quote ? '✨' : '🪿'}</div>`;

        const label = goose.quote_text
          ? `„${goose.quote_text}“`
          : goose.title || (goose.has_quote ? 'Spruch-Gans' : 'Gänse-Graffiti');

        return `
          <button type="button" class="collection-item" data-open-goose="${escapeHtml(goose.id)}">
            ${thumb}
            <div class="collection-body">
              <div class="collection-title">${escapeHtml(label)}</div>
              <div class="collection-meta">
                <span>${role} · +${pts} Pkt.</span>
                <span>·</span>
                <span>${goose.has_quote ? 'Mit Spruch' : 'Ohne Spruch'}</span>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    dom.myCollectionList.querySelectorAll('[data-open-goose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gooseId = btn.dataset.openGoose;
        const goose = state.geese.find((g) => g.id === gooseId);
        switchView('map');
        if (goose && state.map) {
          state.map.flyTo([goose.lat, goose.lng], 16, { duration: 0.55 });
        }
        openDetailModal(gooseId);
      });
    });
  }

  function updateAuthUI() {
    if (state.user) {
      const username = state.profile?.username || getUsername(state.user.id);
      const myRow = computeLeaderboardRows().find((r) => r.userId === state.user.id);
      const pts = myRow ? myRow.totalPoints : 0;
      dom.btnHeaderAuth.classList.add('is-logged-in');
      dom.authPillLabel.textContent = `@${username} · ${pts} Pkt.`;
    } else {
      dom.btnHeaderAuth.classList.remove('is-logged-in');
      dom.authPillLabel.textContent = 'Anmelden';
    }
  }

  // --------------------------------------------------------------------------
  // 13. Navigation & Events
  // --------------------------------------------------------------------------
  function switchView(viewName) {
    state.activeView = viewName;

    Object.entries(dom.views).forEach(([key, el]) => {
      el.classList.toggle('is-active', key === viewName);
    });

    dom.navItems.forEach((btn) => {
      const active = btn.dataset.view === viewName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });

    dom.filterBar.classList.toggle('hidden', viewName !== 'map');
    if (viewName !== 'map') {
      setPinMode(false);
    } else if (state.map) {
      window.setTimeout(() => state.map.invalidateSize(), 60);
    }
  }

  function bindEvents() {
    // Bottom Navigation
    dom.navItems.forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Header Auth Pill
    dom.btnHeaderAuth.addEventListener('click', () => {
      if (state.user) {
        switchView('profile');
      } else {
        openAuthModal('login');
      }
    });

    // Demo Banner schließen
    dom.btnDismissDemo.addEventListener('click', () => {
      dom.demoBanner.classList.add('hidden');
      document.getElementById('app').classList.remove('has-demo-banner');
    });

    // Filter Chips
    dom.filterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        state.activeFilter = chip.dataset.filter;
        dom.filterChips.forEach((c) => {
          const active = c === chip;
          c.classList.toggle('is-active', active);
          c.setAttribute('aria-selected', String(active));
        });
        renderMarkers();
      });
    });

    // Map Controls
    dom.btnLocate.addEventListener('click', centerOnLiveLocation);

    dom.btnManualPin.addEventListener('click', () => {
      if (!state.isPinMode && !requireLoggedIn('einen Pin auf der Karte zu setzen')) return;
      setPinMode(!state.isPinMode);
    });

    dom.btnCancelPinMode.addEventListener('click', () => setPinMode(false));

    dom.btnRefresh.addEventListener('click', async () => {
      dom.btnRefresh.classList.add('is-spinning');
      await loadAllData(false);
      dom.btnRefresh.classList.remove('is-spinning');
      showToast('Karte & Rangliste aktualisiert.', 'info', 2200);
    });

    dom.btnNewGooseGps.addEventListener('click', handleNewGooseViaLiveGps);

    // Neue Gans Formular
    dom.formNewGoose.addEventListener('submit', handleNewGooseSubmit);
    dom.formNewGoose.querySelectorAll('input[name="gooseType"]').forEach((radio) => {
      radio.addEventListener('change', syncGooseTypeUI);
    });

    dom.newGoosePhoto.addEventListener('change', handleNewGoosePhotoChange);
    dom.btnRemoveNewPhoto.addEventListener('click', clearNewGoosePhoto);

    dom.btnApplyExifGps.addEventListener('click', () => {
      if (!state.detectedExifGps) return;
      updateNewGooseLocation(
        state.detectedExifGps.lat,
        state.detectedExifGps.lng,
        'Foto-GPS (EXIF)'
      );
      if (state.map) {
        state.map.flyTo([state.detectedExifGps.lat, state.detectedExifGps.lng], 16, {
          duration: 0.6,
        });
      }
      dom.exifGpsBanner.classList.add('hidden');
      showToast('Foto-Standort (EXIF) übernommen!', 'success');
    });

    dom.btnUseLiveGps.addEventListener('click', async () => {
      dom.btnUseLiveGps.disabled = true;
      try {
        const loc = await requestFreshGps();
        updateNewGooseLocation(loc.lat, loc.lng, 'Live-GPS');
        showToast('Live-GPS Standort aktualisiert.', 'success', 2400);
      } catch (err) {
        showToast(err.message, 'warning');
      } finally {
        dom.btnUseLiveGps.disabled = false;
      }
    });

    dom.btnPickOnMap.addEventListener('click', () => {
      closeModal(dom.modalNewGoose);
      switchView('map');
      setPinMode(true);
      showToast('Tippe jetzt auf die Karte, um den genauen Standort zu wählen.', 'info');
    });

    // Detail Modal & Check-in
    dom.detailPhotoWrap.addEventListener('click', () => {
      if (!dom.detailPhoto.src) return;
      dom.lightboxImg.src = dom.detailPhoto.src;
      openModal(dom.modalLightbox);
    });

    dom.checkinPhoto.addEventListener('change', handleCheckinPhotoChange);
    dom.btnRemoveCheckinPhoto.addEventListener('click', clearCheckinPhoto);
    dom.btnCheckin.addEventListener('click', handleCheckinClick);
    dom.btnDeleteGoose.addEventListener('click', handleDeleteGoose);

    // Profile & Auth
    dom.btnProfileLogin.addEventListener('click', () => openAuthModal('login'));
    dom.btnProfileRegister.addEventListener('click', () => openAuthModal('signup'));
    dom.btnLogout.addEventListener('click', handleLogout);

    dom.authTabs.forEach((tab) => {
      tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
    });
    dom.formAuth.addEventListener('submit', handleAuthSubmit);

    // Modals schließen (Buttons, Backdrop, Escape)
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.closeModal);
        if (target) closeModal(target);
      });
    });

    [dom.modalNewGoose, dom.modalDetail, dom.modalAuth, dom.modalLightbox].forEach((backdrop) => {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeModal(backdrop);
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      [dom.modalLightbox, dom.modalNewGoose, dom.modalDetail, dom.modalAuth].forEach((modal) => {
        if (!modal.classList.contains('hidden')) closeModal(modal);
      });
    });
  }

  // --------------------------------------------------------------------------
  // 14. Service Worker & Bootstrap
  // --------------------------------------------------------------------------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker Registrierung fehlgeschlagen:', err);
      });
    });
  }

  async function bootstrap() {
    bindEvents();
    initMap();
    initSupabase();
    registerServiceWorker();

    if (state.supabase) {
      try {
        const { data } = await state.supabase.auth.getSession();
        state.user = data?.session?.user ?? null;
        await syncCurrentUserProfile();
      } catch (err) {
        console.warn('Session konnte nicht geladen werden:', err);
      }
    } else if (state.isDemoMode) {
      restoreLocalSession();
    }

    await loadAllData(true);
    startLocationWatch();
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
