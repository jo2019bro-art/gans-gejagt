/* ==========================================================================
   gans-gejagt.fun – Mobile-First PWA Application Logic
   ========================================================================== */

(() => {
  'use strict';

  // --------------------------------------------------------------------------
  // 1. Konfiguration (Live Supabase-Backend)
  // --------------------------------------------------------------------------
  const SUPABASE_CONFIG = {
    url: 'https://xhbrcjoejtmzgtnfgidi.supabase.co',
    anonKey: 'sb_publishable_k6OF_sJhpjvwulfFYzb7sA_Sl1gkKgK',
    bucket: 'goose-photos',
  };

  // Optional: Kostenloser CARTO API Key (https://carto.com/basemaps/apikey) fuer
  // CartoDB Positron. Ohne Key wird automatisch ein heller, entsaettigter OSM-Layer genutzt.
  const CARTO_API_KEY = '';
  const MAP_DEFAULT_CENTER = [50.795, 7.21]; // Siegburg / Hennef
  const MAP_DEFAULT_ZOOM = 13;

  const IMAGE_MAX_PX = 1000;
  const IMAGE_JPEG_QUALITY = 0.75;

  const POINTS = {
    BASE: 10,
    QUOTE_BONUS: 5,
    TRANSPORT: {
      foot: 2,
      bike: 1,
      car: 0,
    },
    PIONEER_MULTIPLIER: 2,
    COLLECTOR_STANDARD_PHOTO_BONUS: 5,
    STANDARD_PHOTO_MIN_UPVOTES: 5,
  };

  const TRANSPORT_LABELS = {
    foot: '🚶 Zu Fuß',
    bike: '🚲 Fahrrad',
    car: '🚗 Auto',
  };

  const NEARBY_WARNING_RADIUS_M = 100;
  const GOOSE_COUNT_MIN = 1;
  const GOOSE_COUNT_MAX = 20;
  const WHEEL_ITEM_HEIGHT = 36;

  function normalizeTransport(mode) {
    return mode === 'bike' || mode === 'car' ? mode : 'foot';
  }

  function calcFindPoints({ gooseCount = 1, hasQuote = false, transportMode = 'foot', isPioneer = false }) {
    const count = Math.max(1, Number(gooseCount) || 1);
    const multiBonus = count > 1 ? count : 0;
    const quoteBonus = hasQuote ? POINTS.QUOTE_BONUS : 0;
    const transportBonus = POINTS.TRANSPORT[normalizeTransport(transportMode)] ?? 0;
    const subtotal = POINTS.BASE + multiBonus + quoteBonus + transportBonus;
    return isPioneer ? subtotal * POINTS.PIONEER_MULTIPLIER : subtotal;
  }

  function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // --------------------------------------------------------------------------
  // 2. App-State
  // --------------------------------------------------------------------------
  const state = {
    supabase: null,
    user: null,
    profile: null,
    profilesById: new Map(),
    geese: [],
    checkins: [],
    photoVotes: [],
    activeView: 'map',
    activeFilter: 'all', // 'all' | 'quote' | 'plain'
    geeseListFilter: 'all', // 'all' | 'quote' | 'plain'
    geeseListSort: 'newest', // 'newest' | 'most_found' | 'most_geese'
    authMode: 'login', // 'login' | 'signup'

    // Leaflet
    map: null,
    markersLayer: null,
    userMarker: null,
    userAccuracyCircle: null,
    tempPinMarker: null,
    focusRingMarker: null,
    focusRingTimer: null,
    liveLocation: null, // { lat, lng, accuracy }
    geoWatchId: null,
    locationPermissionState: 'unknown', // 'unknown' | 'granted' | 'denied' | 'prompt'
    locationPromptDismissedThisVisit: false,
    isPinMode: false,
    movingGooseId: null,
    movePinMarker: null,
    movePinCoords: null, // { lat, lng }

    // Neue Gans Formular
    newGooseCoords: null, // { lat, lng, source }
    newGoosePhoto: null, // { blob, previewUrl, originalSize, compressedSize, width, height }
    detectedExifGps: null, // { lat, lng }
    newGooseCount: 1,
    nearbyGeese: [], // [{ goose, distanceMeters }]

    // Detail / Check-in / User Stats
    selectedGooseId: null,
    selectedUserStatsId: null,
    checkinPhoto: null,
  };

  // --------------------------------------------------------------------------
  // 3. DOM-Referenzen
  // --------------------------------------------------------------------------
  const dom = {
    loadingOverlay: document.getElementById('loading-overlay'),
    loadingMessage: document.getElementById('loading-message'),
    toastContainer: document.getElementById('toast-container'),
    pinModeBanner: document.getElementById('pin-mode-banner'),
    btnCancelPinMode: document.getElementById('btn-cancel-pin-mode'),
    movePinBanner: document.getElementById('move-pin-banner'),
    movePinCoords: document.getElementById('move-pin-coords'),
    btnSaveMovePin: document.getElementById('btn-save-move-pin'),
    btnCancelMovePin: document.getElementById('btn-cancel-move-pin'),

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
      geese: document.getElementById('view-geese'),
      leaderboard: document.getElementById('view-leaderboard'),
      profile: document.getElementById('view-profile'),
    },
    navItems: Array.from(document.querySelectorAll('.nav-item')),

    // Alle Gänse (Liste)
    geeseListSubtitle: document.getElementById('geese-list-subtitle'),
    geeseListFilterChips: Array.from(document.querySelectorAll('[data-list-filter]')),
    listCountAll: document.getElementById('list-count-all'),
    listCountQuote: document.getElementById('list-count-quote'),
    listCountPlain: document.getElementById('list-count-plain'),
    geeseSortSelect: document.getElementById('geese-sort-select'),
    geeseList: document.getElementById('geese-list'),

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

    // Profile / Konto
    btnOpenGuide: document.getElementById('btn-open-guide'),
    profileLoggedOut: document.getElementById('profile-logged-out'),
    profileLoggedIn: document.getElementById('profile-logged-in'),
    btnProfileLogin: document.getElementById('btn-profile-login'),
    btnProfileRegister: document.getElementById('btn-profile-register'),
    btnChangePassword: document.getElementById('btn-change-password'),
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
    nearbyWarningBox: document.getElementById('nearby-warning-box'),
    nearbyWarningList: document.getElementById('nearby-warning-list'),
    nearbyConfirmLabel: document.getElementById('nearby-confirm-label'),
    confirmNotDuplicate: document.getElementById('confirm-not-duplicate'),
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
    gooseCountWheel: document.getElementById('goose-count-wheel'),
    gooseCountPointsHint: document.getElementById('goose-count-points-hint'),
    btnCountDec: document.getElementById('btn-count-dec'),
    btnCountInc: document.getElementById('btn-count-inc'),
    quoteFieldGroup: document.getElementById('quote-field-group'),
    newGooseQuote: document.getElementById('new-goose-quote'),
    newGooseYear: document.getElementById('new-goose-year'),
    newGooseTitle: document.getElementById('new-goose-title'),
    btnSubmitGoose: document.getElementById('btn-submit-goose'),

    // Modal: Detail / Check-in
    modalDetail: document.getElementById('modal-goose-detail'),
    detailTypeBadge: document.getElementById('detail-type-badge'),
    detailCountBadge: document.getElementById('detail-count-badge'),
    detailYearBadge: document.getElementById('detail-year-badge'),
    detailPointsBadge: document.getElementById('detail-points-badge'),
    detailPhotoWrap: document.getElementById('detail-photo-wrap'),
    detailPhoto: document.getElementById('detail-photo'),
    detailPhotoCredit: document.getElementById('detail-photo-credit'),
    btnOpenGallery: document.getElementById('btn-open-gallery'),
    detailGalleryCount: document.getElementById('detail-gallery-count'),
    btnOpenGalleryFallback: document.getElementById('btn-open-gallery-fallback'),
    detailGalleryCountFallback: document.getElementById('detail-gallery-count-fallback'),
    detailQuote: document.getElementById('detail-quote'),
    detailTitle: document.getElementById('detail-title'),
    detailDiscoverer: document.getElementById('detail-discoverer'),
    detailFoundCount: document.getElementById('detail-found-count'),
    detailGraffitiYear: document.getElementById('detail-graffiti-year'),
    detailDateTile: document.getElementById('detail-date-tile'),
    detailDate: document.getElementById('detail-date'),
    detailLocationTile: document.getElementById('detail-location-tile'),
    btnShowOnMap: document.getElementById('btn-show-on-map'),
    detailMoveTile: document.getElementById('detail-move-tile'),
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
    btnMoveGoose: document.getElementById('btn-move-goose'),
    btnDeleteGoose: document.getElementById('btn-delete-goose'),

    // Modal: Auth (getrennte Formulare fuer iOS Keychain / AutoFill)
    modalAuth: document.getElementById('modal-auth'),
    modalAuthTitle: document.getElementById('modal-auth-title'),
    authTabsWrap: document.getElementById('auth-tabs'),
    authTabs: Array.from(document.querySelectorAll('.auth-tab')),
    formLogin: document.getElementById('form-login'),
    loginEmail: document.getElementById('login-email'),
    loginPassword: document.getElementById('login-password'),
    btnSubmitLogin: document.getElementById('btn-submit-login'),
    btnForgotPassword: document.getElementById('btn-forgot-password'),
    formSignup: document.getElementById('form-signup'),
    signupUsername: document.getElementById('signup-username'),
    signupFullName: document.getElementById('signup-full-name'),
    signupEmail: document.getElementById('signup-email'),
    signupPassword: document.getElementById('signup-password'),
    btnSubmitSignup: document.getElementById('btn-submit-signup'),
    formReset: document.getElementById('form-reset'),
    resetEmail: document.getElementById('reset-email'),
    btnSubmitReset: document.getElementById('btn-submit-reset'),
    btnBackToLogin: document.getElementById('btn-back-to-login'),
    formUpdatePassword: document.getElementById('form-update-password'),
    updatePasswordEmail: document.getElementById('update-password-email'),
    updatePasswordNew: document.getElementById('update-password-new'),
    updatePasswordConfirm: document.getElementById('update-password-confirm'),
    btnSubmitUpdatePassword: document.getElementById('btn-submit-update-password'),
    formCompleteProfile: document.getElementById('form-complete-profile'),
    completeFullName: document.getElementById('complete-full-name'),
    btnSubmitCompleteProfile: document.getElementById('btn-submit-complete-profile'),

    // Modal: Galerie, Anleitung, Jäger-Statistik & Standort-Abfrage
    modalGallery: document.getElementById('modal-gallery'),
    gallerySubtitle: document.getElementById('gallery-subtitle'),
    galleryList: document.getElementById('gallery-list'),
    modalGuide: document.getElementById('modal-guide'),
    modalUserStats: document.getElementById('modal-user-stats'),
    userStatsAvatar: document.getElementById('user-stats-avatar'),
    userStatsUsername: document.getElementById('user-stats-username'),
    userStatsFullname: document.getElementById('user-stats-fullname'),
    userStatsRank: document.getElementById('user-stats-rank'),
    userStatPoints: document.getElementById('user-stat-points'),
    userStatTotal: document.getElementById('user-stat-total'),
    userStatPioneer: document.getElementById('user-stat-pioneer'),
    userStatCheckins: document.getElementById('user-stat-checkins'),
    userStatQuotes: document.getElementById('user-stat-quotes'),
    userStatStandard: document.getElementById('user-stat-standard'),
    userStatsExtra: document.getElementById('user-stats-extra'),
    userStatsGeeseCount: document.getElementById('user-stats-geese-count'),
    userStatsGeeseList: document.getElementById('user-stats-geese-list'),
    modalLocationPrompt: document.getElementById('modal-location-prompt'),
    locationPromptStatus: document.getElementById('location-prompt-status'),
    btnRetryLocation: document.getElementById('btn-retry-location'),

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
    if (modalEl === dom.modalLocationPrompt) {
      state.locationPromptDismissedThisVisit = true;
    }
  }

  // --------------------------------------------------------------------------
  // 5. Supabase Initialisierung & Auth
  // --------------------------------------------------------------------------
  function initSupabase() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      showToast('Supabase SDK konnte nicht geladen werden. Bitte prüfe deine Internetverbindung.', 'error', 6500);
      return;
    }

    state.supabase = window.supabase.createClient(
      SUPABASE_CONFIG.url.trim(),
      SUPABASE_CONFIG.anonKey.trim()
    );

    state.supabase.auth.onAuthStateChange(async (event, session) => {
      state.user = session?.user ?? null;
      await syncCurrentUserProfile();
      updateAuthUI();
      renderMarkers();
      renderGeeseList();
      renderLeaderboard();
      renderProfileView();

      if (event === 'PASSWORD_RECOVERY') {
        openAuthModal('update-password');
        showToast('Bitte lege jetzt dein neues Passwort fest.', 'info', 5500);
      }
    });
  }

  function extractStoragePathFromPublicUrl(publicUrl) {
    if (!publicUrl || typeof publicUrl !== 'string') return null;
    const marker = `/storage/v1/object/public/${SUPABASE_CONFIG.bucket}/`;
    const idx = publicUrl.indexOf(marker);
    if (idx < 0) return null;
    return decodeURIComponent(publicUrl.slice(idx + marker.length));
  }

  function isValidFullName(value) {
    const trimmed = String(value || '').trim().replace(/\s+/g, ' ');
    const parts = trimmed.split(' ').filter((p) => p.length >= 2);
    return trimmed.length >= 3 && trimmed.length <= 80 && parts.length >= 2;
  }

  function ensureFullNameCompleted() {
    if (!state.user || !state.profile) return true;
    const currentFullName = (
      state.profile.full_name ||
      state.user.user_metadata?.full_name ||
      ''
    ).trim();
    if (isValidFullName(currentFullName)) return true;

    if (dom.modalAuth.classList.contains('hidden') || state.authMode !== 'complete-profile') {
      openAuthModal('complete-profile');
    }
    return false;
  }

  async function syncCurrentUserProfile() {
    if (!state.supabase || !state.user) {
      state.profile = null;
      return;
    }

    let { data, error } = await state.supabase
      .from('profiles')
      .select('id, username, full_name')
      .eq('id', state.user.id)
      .maybeSingle();

    if (error && (error.code === '42703' || String(error.message).includes('full_name'))) {
      const fallbackRes = await state.supabase
        .from('profiles')
        .select('id, username')
        .eq('id', state.user.id)
        .maybeSingle();
      data = fallbackRes.data
        ? { ...fallbackRes.data, full_name: state.user.user_metadata?.full_name || null }
        : null;
      error = fallbackRes.error;
    }

    if (!error && data) {
      state.profile = data;
      state.profilesById.set(data.id, {
        id: data.id,
        username: data.username,
        full_name: data.full_name || null,
      });
      return;
    }

    // Fallback: Profil aus Auth-Metadaten anlegen, falls Trigger noch nicht lief
    const fallbackUsername =
      (state.user.user_metadata?.username || '').trim() ||
      `${(state.user.email || 'jaeger').split('@')[0]}_${state.user.id.slice(0, 4)}`;
    const fallbackFullName = (state.user.user_metadata?.full_name || '').trim() || null;

    const { data: created, error: insertError } = await state.supabase
      .from('profiles')
      .upsert(
        { id: state.user.id, username: fallbackUsername.slice(0, 32), full_name: fallbackFullName },
        { onConflict: 'id' }
      )
      .select('id, username, full_name')
      .single();

    if (!insertError && created) {
      state.profile = created;
      state.profilesById.set(created.id, {
        id: created.id,
        username: created.username,
        full_name: created.full_name || null,
      });
    } else {
      state.profile = {
        id: state.user.id,
        username: fallbackUsername,
        full_name: fallbackFullName,
      };
    }
  }

  function requireLoggedIn(actionDescription) {
    if (!state.user) {
      showToast(`Bitte melde dich an, um ${actionDescription}.`, 'info');
      openAuthModal('login');
      return false;
    }
    if (!ensureFullNameCompleted()) {
      showToast('Bitte gib zuerst noch deinen Klarnamen an.', 'warning');
      return false;
    }
    return true;
  }

  function openAuthModal(mode = 'login') {
    dom.formLogin.reset();
    dom.formSignup.reset();
    dom.formReset.reset();
    dom.formUpdatePassword.reset();
    dom.formCompleteProfile.reset();
    setAuthMode(mode);
    openModal(dom.modalAuth);
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const isLogin = mode === 'login';
    const isSignup = mode === 'signup';
    const isReset = mode === 'reset';
    const isUpdatePassword = mode === 'update-password';
    const isCompleteProfile = mode === 'complete-profile';

    const titles = {
      login: 'Anmelden',
      signup: 'Registrieren',
      reset: 'Passwort zurücksetzen',
      'update-password': 'Neues Passwort festlegen',
      'complete-profile': 'Klarname erforderlich',
    };

    dom.modalAuthTitle.textContent = titles[mode] || 'Anmelden';
    dom.authTabsWrap.classList.toggle('hidden', isReset || isUpdatePassword || isCompleteProfile);
    dom.formLogin.classList.toggle('hidden', !isLogin);
    dom.formSignup.classList.toggle('hidden', !isSignup);
    dom.formReset.classList.toggle('hidden', !isReset);
    dom.formUpdatePassword.classList.toggle('hidden', !isUpdatePassword);
    dom.formCompleteProfile.classList.toggle('hidden', !isCompleteProfile);

    if (isUpdatePassword && dom.updatePasswordEmail) {
      dom.updatePasswordEmail.value = state.user?.email || '';
    }

    dom.authTabs.forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  async function notifyPasswordManager(email, password, name) {
    // Optional: Credential Management API (Chrome/Android) – iOS Safari erkennt semantisches <form>-Submit automatisch
    try {
      if (window.PasswordCredential && navigator.credentials?.store) {
        const cred = new window.PasswordCredential({
          id: email,
          password,
          name: name || email,
        });
        await navigator.credentials.store(cred);
      }
    } catch {
      // Ignorieren, falls Browser Credential API nicht erlaubt
    }
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();

    const email = dom.loginEmail.value.trim();
    const password = dom.loginPassword.value;

    if (!email || !email.includes('@')) {
      showToast('Bitte gib eine gültige E-Mail-Adresse ein.', 'error');
      return;
    }
    if (password.length < 6) {
      showToast('Das Passwort muss mindestens 6 Zeichen lang sein.', 'error');
      return;
    }

    setButtonLoading(dom.btnSubmitLogin, true, 'Melde an…');

    try {
      if (!state.supabase) throw new Error('Supabase ist nicht verbunden. Bitte Seite neu laden.');

      const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;

      state.user = data.user;
      await syncCurrentUserProfile();
      const name = state.profile?.username || email.split('@')[0];
      await notifyPasswordManager(email, password, name);
      await loadAllData(false);
      closeModal(dom.modalAuth);
      showToast(`Willkommen zurück, @${name}!`, 'success');
      ensureFullNameCompleted();
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitLogin, false);
    }
  }

  async function handleSignupSubmit(event) {
    event.preventDefault();

    const username = dom.signupUsername.value.trim();
    const fullName = dom.signupFullName.value.trim().replace(/\s+/g, ' ');
    const email = dom.signupEmail.value.trim();
    const password = dom.signupPassword.value;

    if (username.length < 2 || username.length > 32) {
      showToast('Bitte wähle einen Anzeigenamen (2 bis 32 Zeichen).', 'error');
      return;
    }
    if (!isValidFullName(fullName)) {
      showToast('Bitte gib deinen vollständigen Klarnamen (Vor- und Nachname) ein.', 'error');
      dom.signupFullName.focus();
      return;
    }
    if (!email || !email.includes('@')) {
      showToast('Bitte gib eine gültige E-Mail-Adresse ein.', 'error');
      return;
    }
    if (password.length < 6) {
      showToast('Das Passwort muss mindestens 6 Zeichen lang sein.', 'error');
      return;
    }

    setButtonLoading(dom.btnSubmitSignup, true, 'Erstelle Konto…');

    try {
      if (!state.supabase) throw new Error('Supabase ist nicht verbunden. Bitte Seite neu laden.');

      const { data: existingProfile } = await state.supabase
        .from('profiles')
        .select('id')
        .ilike('username', username)
        .maybeSingle();

      if (existingProfile) {
        throw new Error('Dieser Anzeigename ist leider schon vergeben.');
      }

      const { data, error } = await state.supabase.auth.signUp({
        email,
        password,
        options: {
          data: { username, full_name: fullName },
        },
      });

      if (error) throw error;

      await notifyPasswordManager(email, password, username);

      if (data.session && data.user) {
        state.user = data.user;
        await state.supabase
          .from('profiles')
          .upsert({ id: data.user.id, username, full_name: fullName }, { onConflict: 'id' });
        await syncCurrentUserProfile();
        await loadAllData(false);
        closeModal(dom.modalAuth);
        showToast(`Willkommen auf der Jagd, @${username}!`, 'success');
      } else {
        closeModal(dom.modalAuth);
        showToast(
          'Registrierung erfolgreich! Bitte bestätige ggf. deine E-Mail-Adresse und melde dich danach an.',
          'success',
          6500
        );
      }
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitSignup, false);
    }
  }

  async function handleCompleteProfileSubmit(event) {
    event.preventDefault();
    if (!state.user || !state.supabase) return;

    const fullName = dom.completeFullName.value.trim().replace(/\s+/g, ' ');
    if (!isValidFullName(fullName)) {
      showToast('Bitte gib deinen vollständigen Klarnamen (Vor- und Nachname) ein.', 'error');
      dom.completeFullName.focus();
      return;
    }

    setButtonLoading(dom.btnSubmitCompleteProfile, true, 'Speichere…');

    try {
      const { error: metaError } = await state.supabase.auth.updateUser({
        data: { full_name: fullName },
      });
      if (metaError) throw metaError;

      const { error: profError } = await state.supabase
        .from('profiles')
        .update({ full_name: fullName })
        .eq('id', state.user.id);

      if (profError && profError.code !== '42703') {
        throw profError;
      }

      if (state.profile) {
        state.profile.full_name = fullName;
      }
      const existingMapEntry = state.profilesById.get(state.user.id);
      if (existingMapEntry) {
        existingMapEntry.full_name = fullName;
      }
      renderLeaderboard();
      renderProfileView();
      closeModal(dom.modalAuth);
      showToast('Klarname gespeichert – viel Spaß auf der Jagd!', 'success');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitCompleteProfile, false);
    }
  }

  async function handleResetSubmit(event) {
    event.preventDefault();

    const email = dom.resetEmail.value.trim();
    if (!email || !email.includes('@')) {
      showToast('Bitte gib eine gültige E-Mail-Adresse ein.', 'error');
      return;
    }

    setButtonLoading(dom.btnSubmitReset, true, 'Sende Reset-Link…');

    try {
      if (!state.supabase) throw new Error('Supabase ist nicht verbunden. Bitte Seite neu laden.');

      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await state.supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;

      closeModal(dom.modalAuth);
      showToast(
        'Reset-Link gesendet! Bitte prüfe dein E-Mail-Postfach (auch den Spam-Ordner).',
        'success',
        6500
      );
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitReset, false);
    }
  }

  async function handleUpdatePasswordSubmit(event) {
    event.preventDefault();

    const password = dom.updatePasswordNew.value;
    const passwordConfirm = dom.updatePasswordConfirm.value;

    if (password.length < 6) {
      showToast('Das Passwort muss mindestens 6 Zeichen lang sein.', 'error');
      return;
    }
    if (password !== passwordConfirm) {
      showToast('Die beiden Passwörter stimmen nicht überein.', 'error');
      return;
    }

    setButtonLoading(dom.btnSubmitUpdatePassword, true, 'Speichere Passwort…');

    try {
      if (!state.supabase) throw new Error('Supabase ist nicht verbunden. Bitte Seite neu laden.');

      const { error } = await state.supabase.auth.updateUser({ password });
      if (error) throw error;

      if (state.user?.email) {
        await notifyPasswordManager(state.user.email, password, state.profile?.username);
      }

      if (window.location.hash.includes('type=recovery') || window.location.search.includes('code=')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      closeModal(dom.modalAuth);
      showToast('Dein Passwort wurde erfolgreich aktualisiert!', 'success');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      setButtonLoading(dom.btnSubmitUpdatePassword, false);
    }
  }

  async function handleLogout() {
    if (!state.supabase) return;
    try {
      const { error } = await state.supabase.auth.signOut();
      if (error) throw error;
      state.user = null;
      state.profile = null;
      updateAuthUI();
      renderMarkers();
      renderGeeseList();
      renderLeaderboard();
      renderProfileView();
      showToast('Erfolgreich abgemeldet.', 'info');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    }
  }

  function translateSupabaseError(err) {
    const msg = (err?.message || '').toLowerCase();
    const code = err?.code || '';
    if (code === 'PGRST205' || code === '42P01' || msg.includes('could not find the table')) {
      return 'Supabase-Tabellen fehlen noch – bitte führe zuerst supabase_setup.sql im Supabase SQL Editor aus.';
    }
    if (msg.includes('invalid login credentials')) {
      return 'E-Mail oder Passwort ist falsch.';
    }
    if (msg.includes('email not confirmed')) {
      return 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link in deinem Postfach.';
    }
    if (msg.includes('user already registered')) {
      return 'Diese E-Mail-Adresse ist bereits registriert.';
    }
    if (msg.includes('rate limit') || err?.status === 429) {
      return 'Zu viele Anfragen in kurzer Zeit – bitte warte kurz und versuche es erneut.';
    }
    if (msg.includes('profiles_username_key') || (msg.includes('duplicate') && msg.includes('username'))) {
      return 'Dieser Username ist leider schon vergeben.';
    }
    if (code === '23505' || msg.includes('checkins_goose_user_unique')) {
      return 'Diese Gans ist bereits in deiner Sammlung!';
    }
    if (code === '42703' || msg.includes('transport_mode') || msg.includes('photo_votes')) {
      return 'Bitte führe die aktualisierte supabase_setup.sql einmal im Supabase SQL Editor aus (neue Spalten/Tabelle).';
    }
    if (msg.includes('row-level security') || msg.includes('permission denied')) {
      return 'Keine Berechtigung – bitte stelle sicher, dass du eingeloggt bist und supabase_setup.sql ausgeführt wurde.';
    }
    if (msg.includes('bucket not found')) {
      return `Storage-Bucket "${SUPABASE_CONFIG.bucket}" fehlt noch – bitte supabase_setup.sql in Supabase ausführen.`;
    }
    return err?.message || 'Ein unerwarteter Fehler ist aufgetreten.';
  }

  // --------------------------------------------------------------------------
  // 6. Daten laden (Öffentlich lesbar: profiles, geese, checkins, photo_votes)
  // --------------------------------------------------------------------------
  async function loadAllData(showSpinner = true) {
    if (!state.supabase) return false;
    if (showSpinner) setGlobalLoading(true, 'Lade Gänse in Siegburg & Hennef…');

    try {
      let [profilesRes, geeseRes, checkinsRes, votesRes] = await Promise.all([
        state.supabase.from('profiles').select('id, username, full_name'),
        state.supabase
          .from('geese')
          .select(
            'id, discovered_by, lat, lng, has_quote, quote_text, goose_count, graffiti_year, transport_mode, title, description, photo_url, created_at'
          )
          .order('created_at', { ascending: false }),
        state.supabase
          .from('checkins')
          .select('id, goose_id, user_id, transport_mode, photo_url, created_at')
          .order('created_at', { ascending: false }),
        state.supabase
          .from('photo_votes')
          .select('id, goose_id, photo_key, user_id, vote, created_at'),
      ]);

      // Sanfte Fallbacks, falls Spalten in Supabase noch nicht migriert sind
      if (profilesRes.error && (profilesRes.error.code === '42703' || String(profilesRes.error.message).includes('full_name'))) {
        profilesRes = await state.supabase.from('profiles').select('id, username');
      }
      if (geeseRes.error && (geeseRes.error.code === '42703' || String(geeseRes.error.message).includes('transport_mode'))) {
        geeseRes = await state.supabase
          .from('geese')
          .select(
            'id, discovered_by, lat, lng, has_quote, quote_text, goose_count, graffiti_year, title, description, photo_url, created_at'
          )
          .order('created_at', { ascending: false });
      }
      if (checkinsRes.error && (checkinsRes.error.code === '42703' || String(checkinsRes.error.message).includes('transport_mode'))) {
        checkinsRes = await state.supabase
          .from('checkins')
          .select('id, goose_id, user_id, photo_url, created_at')
          .order('created_at', { ascending: false });
      }

      if (profilesRes.error) throw profilesRes.error;
      if (geeseRes.error) throw geeseRes.error;
      if (checkinsRes.error) throw checkinsRes.error;

      state.profilesById = new Map((profilesRes.data || []).map((p) => [p.id, p]));
      state.geese = (geeseRes.data || []).map((g) => ({
        ...g,
        goose_count: Math.max(1, Number(g.goose_count) || 1),
        graffiti_year: g.graffiti_year ?? null,
        transport_mode: normalizeTransport(g.transport_mode),
      }));
      state.checkins = (checkinsRes.data || []).map((c) => ({
        ...c,
        transport_mode: normalizeTransport(c.transport_mode),
      }));
      state.photoVotes = !votesRes.error && Array.isArray(votesRes.data) ? votesRes.data : [];

      updateFilterCounts();
      renderMarkers();
      renderGeeseList();
      renderLeaderboard();
      renderProfileView();
      updateAuthUI();

      // Offenes Detail-, Galerie- oder User-Stats-Modal aktualisieren, falls sichtbar
      if (state.selectedGooseId) {
        const goose = state.geese.find((g) => g.id === state.selectedGooseId);
        if (!dom.modalDetail.classList.contains('hidden')) {
          if (goose) {
            populateDetailModal(goose);
          } else {
            closeModal(dom.modalDetail);
          }
        }
        if (!dom.modalGallery.classList.contains('hidden')) {
          if (goose) {
            renderGalleryModal(goose);
          } else {
            closeModal(dom.modalGallery);
          }
        }
      }
      if (state.selectedUserStatsId && !dom.modalUserStats.classList.contains('hidden')) {
        renderUserStatsModal(state.selectedUserStatsId);
      }
      return true;
    } catch (err) {
      console.error('Fehler beim Laden der Daten:', err);
      showToast(`Daten konnten nicht geladen werden: ${translateSupabaseError(err)}`, 'error');
      return false;
    } finally {
      if (showSpinner) setGlobalLoading(false);
    }
  }

  function getUsername(userId) {
    return state.profilesById.get(userId)?.username || 'Gänse-Jäger';
  }

  function getFullName(userId) {
    return (state.profilesById.get(userId)?.full_name || '').trim();
  }

  // --------------------------------------------------------------------------
  // 6b. Galerie & Standardbild-Ermittlung (ab 5 Daumen hoch, danach meiste 👍)
  // --------------------------------------------------------------------------
  function buildGooseGallery(goose) {
    const photos = [];
    const userId = state.user?.id || null;

    const collectVoteStats = (photoKey) => {
      let upvotes = 0;
      let downvotes = 0;
      let myVote = 0;
      state.photoVotes.forEach((v) => {
        if (v.photo_key !== photoKey) return;
        if (v.vote === 1) upvotes += 1;
        else if (v.vote === -1) downvotes += 1;
        if (userId && v.user_id === userId) myVote = v.vote;
      });
      return { upvotes, downvotes, myVote };
    };

    if (goose.photo_url) {
      const photoKey = `pioneer:${goose.id}`;
      photos.push({
        photoKey,
        gooseId: goose.id,
        photoUrl: goose.photo_url,
        authorId: goose.discovered_by,
        isPioneer: true,
        createdAt: goose.created_at,
        ...collectVoteStats(photoKey),
      });
    }

    state.checkins
      .filter((c) => c.goose_id === goose.id && c.photo_url)
      .forEach((c) => {
        const photoKey = `checkin:${c.id}`;
        photos.push({
          photoKey,
          gooseId: goose.id,
          photoUrl: c.photo_url,
          authorId: c.user_id,
          isPioneer: false,
          createdAt: c.created_at,
          ...collectVoteStats(photoKey),
        });
      });

    if (photos.length === 0) {
      return { photos: [], standardPhoto: null };
    }

    const pioneerPhoto = photos.find((p) => p.isPioneer) || photos[0];
    const qualifiedCollectors = photos.filter(
      (p) => !p.isPioneer && p.upvotes >= POINTS.STANDARD_PHOTO_MIN_UPVOTES
    );

    let standardPhoto = pioneerPhoto;
    if (qualifiedCollectors.length > 0) {
      const candidates = [pioneerPhoto, ...qualifiedCollectors];
      candidates.sort((a, b) => {
        if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
        if (a.downvotes !== b.downvotes) return a.downvotes - b.downvotes;
        if (a.isPioneer !== b.isPioneer) return a.isPioneer ? -1 : 1;
        return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      });
      standardPhoto = candidates[0];
    }

    const enriched = photos
      .map((p) => ({
        ...p,
        isStandard: Boolean(standardPhoto && p.photoKey === standardPhoto.photoKey),
      }))
      .sort((a, b) => {
        if (a.isStandard !== b.isStandard) return a.isStandard ? -1 : 1;
        if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
        if (a.isPioneer !== b.isPioneer) return a.isPioneer ? -1 : 1;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });

    return {
      photos: enriched,
      standardPhoto: enriched.find((p) => p.isStandard) || null,
    };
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

    // Klick auf Karte: Move-Pin-Modus, Pin-Modus oder Popup-Angebot
    state.map.on('click', (event) => {
      const { lat, lng } = event.latlng;
      if (state.movingGooseId) {
        updateMovePinPosition(lat, lng);
        return;
      }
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

  function createGooseIcon(hasQuote, isCollectedByMe, gooseCount = 1) {
    const typeClass = hasQuote ? 'is-quote' : 'is-plain';
    const svgContent = hasQuote
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
           <path d="M12 2.5l1.9 3.9 4.3.6-3.1 3 .7 4.3L12 12.2 8.2 14.3l.7-4.3-3.1-3 4.3-.6L12 2.5z"/>
           <path d="M6.5 18.5c0-2.1 2.5-3.2 5.5-3.2s5.5 1.1 5.5 3.2c0 1.4-1.8 2.2-5.5 2.2s-5.5-.8-5.5-2.2z" opacity="0.9"/>
         </svg>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
           <path d="M14.5 4.2c1.6 0 2.8 1 2.8 2.4 0 .6-.2 1.1-.6 1.5l2.5.8-2.6 1c-.4 1-.6 2.1-.6 3.5 0 2.8-2.4 4.8-6.4 4.8-3.4 0-5.4-1.5-5.4-3.7 0-2.3 2.3-3.5 5.6-3.3 1.2.1 2.2.4 2.9.9.2-2.2.1-4 .3-5.4.2-1.5.9-2.5 1.5-2.5z"/>
         </svg>`;

    const countBadge =
      gooseCount > 1
        ? `<span class="goose-pin-count" title="${gooseCount} Gänse auf dem Graffiti">${gooseCount}×</span>`
        : '';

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
          ${countBadge}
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
    return state.checkins.some((c) => c.goose_id === goose.id && c.user_id === userId);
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
      const count = Math.max(1, Number(goose.goose_count) || 1);
      const marker = L.marker([goose.lat, goose.lng], {
        icon: createGooseIcon(Boolean(goose.has_quote), collected, count),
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

    if (dom.listCountAll) dom.listCountAll.textContent = String(total);
    if (dom.listCountQuote) dom.listCountQuote.textContent = String(withQuote);
    if (dom.listCountPlain) dom.listCountPlain.textContent = String(withoutQuote);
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

  function highlightPinOnMap(lat, lng) {
    if (!state.map) return;
    if (state.focusRingTimer) {
      window.clearTimeout(state.focusRingTimer);
      state.focusRingTimer = null;
    }
    if (state.focusRingMarker) {
      state.map.removeLayer(state.focusRingMarker);
      state.focusRingMarker = null;
    }

    const ringIcon = L.divIcon({
      className: 'pin-focus-ring-wrap',
      html: '<div class="pin-focus-ring"></div>',
      iconSize: [56, 56],
      iconAnchor: [28, 28],
    });
    state.focusRingMarker = L.marker([lat, lng], {
      icon: ringIcon,
      interactive: false,
      zIndexOffset: 900,
    }).addTo(state.map);

    state.focusRingTimer = window.setTimeout(() => {
      if (state.focusRingMarker && state.map) {
        state.map.removeLayer(state.focusRingMarker);
        state.focusRingMarker = null;
      }
    }, 3600);
  }

  function focusGooseOnMap(goose) {
    if (!goose) return;
    closeModal(dom.modalDetail);

    // Falls ein aktiver Filter die Gans ausblendet, automatisch auf "Alle" schalten
    const hiddenByFilter =
      (state.activeFilter === 'quote' && !goose.has_quote) ||
      (state.activeFilter === 'plain' && goose.has_quote);
    if (hiddenByFilter) {
      state.activeFilter = 'all';
      dom.filterChips.forEach((c) => {
        const active = c.dataset.filter === 'all';
        c.classList.toggle('is-active', active);
        c.setAttribute('aria-selected', String(active));
      });
      renderMarkers();
    }

    switchView('map');
    if (state.map) {
      window.setTimeout(() => {
        state.map.invalidateSize({ animate: false });
        state.map.flyTo([goose.lat, goose.lng], 18, { duration: 0.7 });
        highlightPinOnMap(goose.lat, goose.lng);
      }, 80);
    }
  }

  function startMovePinMode(goose) {
    if (!goose || !requireLoggedIn('den Standort deiner Gans zu korrigieren')) return;
    if (goose.discovered_by !== state.user.id) return;

    cancelMovePinMode();
    setPinMode(false);
    closeModal(dom.modalDetail);
    switchView('map');

    state.movingGooseId = goose.id;
    state.movePinCoords = { lat: goose.lat, lng: goose.lng };
    dom.movePinCoords.textContent = formatCoords(goose.lat, goose.lng);
    dom.movePinBanner.classList.remove('hidden');
    dom.mapEl.classList.add('is-pin-mode');

    const moveIcon = L.divIcon({
      className: 'move-pin-marker-wrap',
      html: '<div class="move-pin-handle"><span>📍</span></div>',
      iconSize: [44, 44],
      iconAnchor: [22, 40],
    });

    state.movePinMarker = L.marker([goose.lat, goose.lng], {
      icon: moveIcon,
      draggable: true,
      zIndexOffset: 1100,
    }).addTo(state.map);

    state.movePinMarker.on('drag', (e) => {
      const pos = e.target.getLatLng();
      state.movePinCoords = { lat: pos.lat, lng: pos.lng };
      dom.movePinCoords.textContent = formatCoords(pos.lat, pos.lng);
    });

    state.movePinMarker.on('dragend', (e) => {
      const pos = e.target.getLatLng();
      state.movePinCoords = { lat: pos.lat, lng: pos.lng };
      dom.movePinCoords.textContent = formatCoords(pos.lat, pos.lng);
    });

    window.setTimeout(() => {
      state.map.invalidateSize({ animate: false });
      state.map.flyTo([goose.lat, goose.lng], Math.max(state.map.getZoom(), 18), { duration: 0.6 });
    }, 80);
  }

  function updateMovePinPosition(lat, lng) {
    if (!state.movingGooseId || !state.movePinMarker) return;
    state.movePinCoords = { lat, lng };
    state.movePinMarker.setLatLng([lat, lng]);
    dom.movePinCoords.textContent = formatCoords(lat, lng);
  }

  function cancelMovePinMode() {
    state.movingGooseId = null;
    state.movePinCoords = null;
    dom.movePinBanner.classList.add('hidden');
    if (!state.isPinMode) {
      dom.mapEl.classList.remove('is-pin-mode');
    }
    if (state.movePinMarker && state.map) {
      state.map.removeLayer(state.movePinMarker);
      state.movePinMarker = null;
    }
  }

  async function saveMovedPinLocation() {
    if (!state.movingGooseId || !state.movePinCoords) return;
    if (!requireLoggedIn('den Standort zu speichern')) return;

    const gooseId = state.movingGooseId;
    const { lat, lng } = state.movePinCoords;
    dom.btnSaveMovePin.disabled = true;
    dom.btnSaveMovePin.textContent = 'Speichert…';

    try {
      const { error } = await state.supabase
        .from('geese')
        .update({ lat, lng })
        .eq('id', gooseId)
        .eq('discovered_by', state.user.id);

      if (error) throw error;

      cancelMovePinMode();
      await loadAllData(false);
      highlightPinOnMap(lat, lng);
      showToast('Standort erfolgreich aktualisiert!', 'success');
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      dom.btnSaveMovePin.disabled = false;
      dom.btnSaveMovePin.textContent = 'Speichern';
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

  function openLocationPromptModal(statusMessage = '') {
    if (!dom.modalLocationPrompt) return;
    if (statusMessage) {
      dom.locationPromptStatus.textContent = statusMessage;
      dom.locationPromptStatus.classList.remove('hidden');
    } else {
      dom.locationPromptStatus.textContent = '';
      dom.locationPromptStatus.classList.add('hidden');
    }
    // Nicht über ein offenes Auth-/Klarname-Pflichtmodal legen
    if (!dom.modalAuth.classList.contains('hidden')) return;
    openModal(dom.modalLocationPrompt);
  }

  function stopLocationWatch() {
    if (state.geoWatchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(state.geoWatchId);
      state.geoWatchId = null;
    }
  }

  function startLocationWatch() {
    if (!('geolocation' in navigator) || state.geoWatchId !== null) return;

    state.geoWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        state.locationPermissionState = 'granted';
        if (!dom.modalLocationPrompt.classList.contains('hidden')) {
          closeModal(dom.modalLocationPrompt);
        }
        updateUserLocationOnMap(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy
        );
      },
      (err) => {
        if (err && err.code === err.PERMISSION_DENIED) {
          state.locationPermissionState = 'denied';
          stopLocationWatch();
          if (!state.locationPromptDismissedThisVisit) {
            openLocationPromptModal();
          }
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 15000,
        timeout: 15000,
      }
    );
  }

  async function checkLocationAccessOnAppOpen({ forcePromptIfDenied = true } = {}) {
    if (!('geolocation' in navigator)) return;

    // 1) Permissions API nutzen, sofern vom Browser unterstützt
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        state.locationPermissionState = perm.state;

        perm.onchange = () => {
          state.locationPermissionState = perm.state;
          if (perm.state === 'granted') {
            if (!dom.modalLocationPrompt.classList.contains('hidden')) {
              closeModal(dom.modalLocationPrompt);
            }
            startLocationWatch();
            requestFreshGps()
              .then((loc) => {
                if (state.map) {
                  state.map.flyTo([loc.lat, loc.lng], Math.max(state.map.getZoom(), 15), {
                    duration: 0.6,
                  });
                }
              })
              .catch(() => undefined);
            showToast('Standortzugriff aktiviert!', 'success', 2800);
          } else if (perm.state === 'denied') {
            stopLocationWatch();
          }
        };

        if (perm.state === 'denied') {
          stopLocationWatch();
          if (forcePromptIfDenied) {
            openLocationPromptModal();
          }
          return;
        }

        if (perm.state === 'granted') {
          if (!dom.modalLocationPrompt.classList.contains('hidden')) {
            closeModal(dom.modalLocationPrompt);
          }
          startLocationWatch();
          return;
        }
      } catch {
        // iOS Safari / ältere Browser ohne geolocation Permissions API -> direkter GPS-Check unten
      }
    }

    // 2) Direkter GPS-Check (triggert System-Dialog bei 'prompt' oder meldet PERMISSION_DENIED wenn blockiert)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.locationPermissionState = 'granted';
        const wasPromptOpen = !dom.modalLocationPrompt.classList.contains('hidden');
        if (wasPromptOpen) {
          closeModal(dom.modalLocationPrompt);
          showToast('Standortzugriff aktiviert!', 'success', 2800);
        }
        updateUserLocationOnMap(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        startLocationWatch();
      },
      (err) => {
        if (err && err.code === err.PERMISSION_DENIED) {
          state.locationPermissionState = 'denied';
          stopLocationWatch();
          if (forcePromptIfDenied) {
            openLocationPromptModal();
          }
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 15000,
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
          state.locationPermissionState = 'granted';
          const loc = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          };
          updateUserLocationOnMap(loc.lat, loc.lng, loc.accuracy);
          resolve(loc);
        },
        (err) => {
          let error;
          if (err.code === err.PERMISSION_DENIED) {
            state.locationPermissionState = 'denied';
            stopLocationWatch();
            error = new Error('Standortfreigabe verweigert. Bitte GPS in den Einstellungen erlauben.');
            error.isPermissionDenied = true;
          } else if (err.code === err.TIMEOUT) {
            error = new Error('GPS-Zeitüberschreitung – bitte erneut versuchen oder Pin manuell setzen.');
          } else {
            error = new Error('Standort konnte gerade nicht ermittelt werden.');
          }
          reject(error);
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 10000,
        }
      );
    });
  }

  async function handleRetryLocationClick() {
    setButtonLoading(dom.btnRetryLocation, true, 'Prüfe Standortzugriff…');
    dom.locationPromptStatus.classList.add('hidden');
    try {
      const loc = await requestFreshGps();
      startLocationWatch();
      closeModal(dom.modalLocationPrompt);
      state.locationPromptDismissedThisVisit = false;
      if (state.map) {
        state.map.flyTo([loc.lat, loc.lng], Math.max(state.map.getZoom(), 16), {
          duration: 0.7,
        });
      }
      showToast('Standortzugriff aktiviert! Live-GPS ist jetzt aktiv.', 'success');
    } catch (err) {
      if (err?.isPermissionDenied) {
        dom.locationPromptStatus.textContent =
          'Der Standortzugriff wird von deinem Gerät weiterhin blockiert. Bitte erlaube ihn kurz über die Anleitung unten in den Einstellungen und tippe danach erneut auf diesen Button.';
        dom.locationPromptStatus.classList.remove('hidden');
      } else {
        dom.locationPromptStatus.textContent = err?.message || 'Standort konnte gerade nicht ermittelt werden.';
        dom.locationPromptStatus.classList.remove('hidden');
      }
    } finally {
      setButtonLoading(dom.btnRetryLocation, false);
    }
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
      if (err?.isPermissionDenied) {
        openLocationPromptModal();
      } else if (state.liveLocation) {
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
    checkNearbyGeeseWarning(lat, lng);
  }

  function checkNearbyGeeseWarning(lat, lng) {
    const nearby = state.geese
      .map((goose) => ({
        goose,
        distanceMeters: haversineDistanceMeters(lat, lng, goose.lat, goose.lng),
      }))
      .filter((item) => item.distanceMeters <= NEARBY_WARNING_RADIUS_M)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);

    state.nearbyGeese = nearby;
    dom.confirmNotDuplicate.checked = false;
    dom.nearbyConfirmLabel.classList.remove('is-invalid');

    if (nearby.length === 0) {
      dom.nearbyWarningBox.classList.add('hidden');
      dom.nearbyWarningList.innerHTML = '';
      return;
    }

    dom.nearbyWarningList.innerHTML = nearby
      .slice(0, 3)
      .map(({ goose, distanceMeters }) => {
        const distLabel = Math.max(1, Math.round(distanceMeters));
        const name = goose.quote_text
          ? `„${goose.quote_text}“`
          : goose.title || (goose.has_quote ? 'Spruch-Gans' : 'Gänse-Graffiti');
        const count = Math.max(1, Number(goose.goose_count) || 1);
        const yearPart = goose.graffiti_year ? ` · Jahr ${goose.graffiti_year}` : '';
        return `
          <div class="nearby-item">
            <div class="nearby-item-info">
              <strong>${escapeHtml(name)}</strong>
              <small>ca. ${distLabel} m entfernt · ${count} ${count === 1 ? 'Gans' : 'Gänse'}${escapeHtml(yearPart)}</small>
            </div>
            <button type="button" class="nearby-open-btn" data-nearby-goose="${escapeHtml(goose.id)}">
              Das ist sie →
            </button>
          </div>
        `;
      })
      .join('');

    dom.nearbyWarningList.querySelectorAll('[data-nearby-goose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.nearbyGoose;
        closeModal(dom.modalNewGoose);
        openDetailModal(targetId);
      });
    });

    dom.nearbyWarningBox.classList.remove('hidden');
  }

  function initGooseCountWheel() {
    if (!dom.gooseCountWheel) return;
    const itemsHtml = [];
    for (let i = GOOSE_COUNT_MIN; i <= GOOSE_COUNT_MAX; i += 1) {
      itemsHtml.push(
        `<button type="button" class="wheel-item ${i === 1 ? 'is-selected' : ''}" data-count="${i}">${i} ${
          i === 1 ? 'Gans' : 'Gänse'
        }</button>`
      );
    }
    dom.gooseCountWheel.innerHTML = itemsHtml.join('');

    const itemButtons = Array.from(dom.gooseCountWheel.querySelectorAll('.wheel-item'));
    itemButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        setGooseCount(Number(btn.dataset.count), true);
      });
    });

    let scrollSyncTimer = null;
    dom.gooseCountWheel.addEventListener(
      'scroll',
      () => {
        const idx = Math.round(dom.gooseCountWheel.scrollTop / WHEEL_ITEM_HEIGHT);
        const clamped = Math.min(GOOSE_COUNT_MAX, Math.max(GOOSE_COUNT_MIN, idx + 1));
        if (clamped !== state.newGooseCount) {
          state.newGooseCount = clamped;
          updateWheelSelectionUI();
          syncGooseTypeUI();
        }
        if (scrollSyncTimer) window.clearTimeout(scrollSyncTimer);
        scrollSyncTimer = window.setTimeout(() => {
          dom.gooseCountWheel.scrollTo({
            top: (state.newGooseCount - 1) * WHEEL_ITEM_HEIGHT,
            behavior: 'smooth',
          });
        }, 90);
      },
      { passive: true }
    );

    // Maus-Scrollrad bewegt präzise um +/- 1 Gans
    dom.gooseCountWheel.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const delta = event.deltaY > 0 ? 1 : -1;
        setGooseCount(state.newGooseCount + delta, true);
      },
      { passive: false }
    );

    dom.gooseCountWheel.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        setGooseCount(state.newGooseCount + 1, true);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        setGooseCount(state.newGooseCount - 1, true);
      }
    });

    dom.btnCountDec.addEventListener('click', () => setGooseCount(state.newGooseCount - 1, true));
    dom.btnCountInc.addEventListener('click', () => setGooseCount(state.newGooseCount + 1, true));
  }

  function setGooseCount(value, smooth = false) {
    const clamped = Math.min(GOOSE_COUNT_MAX, Math.max(GOOSE_COUNT_MIN, Math.round(value)));
    state.newGooseCount = clamped;
    updateWheelSelectionUI();
    if (dom.gooseCountWheel) {
      dom.gooseCountWheel.scrollTo({
        top: (clamped - 1) * WHEEL_ITEM_HEIGHT,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
    syncGooseTypeUI();
  }

  function updateWheelSelectionUI() {
    if (!dom.gooseCountWheel) return;
    dom.gooseCountWheel.setAttribute('aria-valuenow', String(state.newGooseCount));
    dom.gooseCountWheel.querySelectorAll('.wheel-item').forEach((btn) => {
      btn.classList.toggle('is-selected', Number(btn.dataset.count) === state.newGooseCount);
    });
  }

  function resetNewGooseForm() {
    dom.formNewGoose.reset();
    clearNewGoosePhoto();
    state.detectedExifGps = null;
    state.nearbyGeese = [];
    dom.nearbyWarningBox.classList.add('hidden');
    dom.confirmNotDuplicate.checked = false;
    dom.nearbyConfirmLabel.classList.remove('is-invalid');
    dom.exifGpsBanner.classList.add('hidden');
    setGooseCount(1, false);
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

  function getSelectedNewTransport() {
    return normalizeTransport(
      dom.formNewGoose.querySelector('input[name="newTransport"]:checked')?.value
    );
  }

  function getSelectedCheckinTransport() {
    return normalizeTransport(
      dom.modalDetail.querySelector('input[name="checkinTransport"]:checked')?.value
    );
  }

  function syncGooseTypeUI() {
    const selectedType =
      dom.formNewGoose.querySelector('input[name="gooseType"]:checked')?.value || 'plain';
    const isQuote = selectedType === 'quote';
    const transportMode = getSelectedNewTransport();
    dom.quoteFieldGroup.classList.toggle('hidden', !isQuote);
    dom.newGooseQuote.required = isQuote;

    const pioneerPts = calcFindPoints({
      gooseCount: state.newGooseCount,
      hasQuote: isQuote,
      transportMode,
      isPioneer: true,
    });
    const collectorPts = calcFindPoints({
      gooseCount: state.newGooseCount,
      hasQuote: isQuote,
      transportMode,
      isPioneer: false,
    });

    if (dom.gooseCountPointsHint) {
      dom.gooseCountPointsHint.textContent = `Pionier +${pioneerPts} · Sammler +${collectorPts} Pkt.`;
    }

    const label = dom.btnSubmitGoose.querySelector('.btn-label');
    if (label && !dom.btnSubmitGoose.disabled) {
      label.textContent = `Als Pionier speichern (+${pioneerPts} Pkt.)`;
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

    if (state.nearbyGeese.length > 0 && !dom.confirmNotDuplicate.checked) {
      dom.nearbyConfirmLabel.classList.add('is-invalid');
      showToast(
        'Im Umkreis von 100 m existiert bereits eine Gans. Bitte prüfe die Warnung oben oder bestätige, dass es eine neue Gans ist.',
        'warning',
        5500
      );
      dom.nearbyWarningBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const selectedType =
      dom.formNewGoose.querySelector('input[name="gooseType"]:checked')?.value || 'plain';
    const hasQuote = selectedType === 'quote';
    const transportMode = getSelectedNewTransport();
    const quoteText = dom.newGooseQuote.value.trim();
    const title = dom.newGooseTitle.value.trim();
    const gooseCount = Math.min(GOOSE_COUNT_MAX, Math.max(GOOSE_COUNT_MIN, Number(state.newGooseCount) || 1));

    const yearRaw = dom.newGooseYear.value.trim();
    let graffitiYear = null;
    if (yearRaw !== '') {
      const parsedYear = Number(yearRaw);
      const maxValidYear = new Date().getFullYear() + 1;
      if (!Number.isInteger(parsedYear) || parsedYear < 1980 || parsedYear > maxValidYear) {
        showToast(`Bitte gib ein gültiges Jahr zwischen 1980 und ${maxValidYear} ein (oder lasse das Feld leer).`, 'error');
        dom.newGooseYear.focus();
        return;
      }
      graffitiYear = parsedYear;
    }

    if (hasQuote && !quoteText) {
      showToast('Bitte gib den Spruch auf dem Graffiti ein.', 'error');
      dom.newGooseQuote.focus();
      return;
    }

    setButtonLoading(dom.btnSubmitGoose, true, 'Lade hoch & speichere…');

    try {
      if (!state.profile) {
        await syncCurrentUserProfile();
      }

      const photoUrl = await uploadPhotoToSupabase(state.newGoosePhoto.blob, 'goose');

      const payload = {
        discovered_by: state.user.id,
        lat: state.newGooseCoords.lat,
        lng: state.newGooseCoords.lng,
        has_quote: hasQuote,
        quote_text: hasQuote ? quoteText : null,
        goose_count: gooseCount,
        graffiti_year: graffitiYear,
        transport_mode: transportMode,
        title: title || null,
        photo_url: photoUrl,
      };

      const { data: inserted, error } = await state.supabase
        .from('geese')
        .insert(payload)
        .select('id, lat, lng')
        .single();

      if (error) throw error;

      closeModal(dom.modalNewGoose);
      await loadAllData(false);

      if (inserted && state.map) {
        state.map.flyTo([inserted.lat, inserted.lng], Math.max(state.map.getZoom(), 16), {
          duration: 0.65,
        });
      }

      const earned = calcFindPoints({
        gooseCount,
        hasQuote,
        transportMode,
        isPioneer: true,
      });
      showToast(`Du bist Pionier dieser Gans! +${earned} Punkte für dich.`, 'success');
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

  function updateCheckinButtonPoints(goose) {
    if (!goose || dom.btnCheckin.disabled) return;
    const collectorPts = calcFindPoints({
      gooseCount: goose.goose_count,
      hasQuote: goose.has_quote,
      transportMode: getSelectedCheckinTransport(),
      isPioneer: false,
    });
    const btnLabel = dom.btnCheckin.querySelector('.btn-label');
    if (btnLabel) {
      btnLabel.textContent = `Als Sammler hinzufügen (+${collectorPts} Pkt.)`;
    }
  }

  function populateDetailModal(goose) {
    const isQuote = Boolean(goose.has_quote);
    const count = Math.max(1, Number(goose.goose_count) || 1);
    const pioneerPts = calcFindPoints({
      gooseCount: count,
      hasQuote: isQuote,
      transportMode: goose.transport_mode,
      isPioneer: true,
    });
    const collectorMinPts = calcFindPoints({
      gooseCount: count,
      hasQuote: isQuote,
      transportMode: 'car',
      isPioneer: false,
    });
    const collectorMaxPts = calcFindPoints({
      gooseCount: count,
      hasQuote: isQuote,
      transportMode: 'foot',
      isPioneer: false,
    });

    const { photos: galleryPhotos, standardPhoto } = buildGooseGallery(goose);
    const galleryCount = galleryPhotos.length;

    dom.detailTypeBadge.className = `badge ${isQuote ? 'badge-quote' : 'badge-plain'}`;
    dom.detailTypeBadge.textContent = isQuote ? 'Mit Spruch' : 'Ohne Spruch';
    dom.detailCountBadge.textContent = count === 1 ? '1 Gans' : `${count} Gänse`;

    if (goose.graffiti_year) {
      dom.detailYearBadge.textContent = `Jahr ${goose.graffiti_year}`;
      dom.detailYearBadge.classList.remove('hidden');
    } else {
      dom.detailYearBadge.classList.add('hidden');
    }

    dom.detailPointsBadge.textContent = `Sammler ${collectorMinPts}–${collectorMaxPts} Pkt.`;

    dom.detailGalleryCount.textContent = String(galleryCount);
    dom.detailGalleryCountFallback.textContent = String(galleryCount);

    if (standardPhoto?.photoUrl) {
      dom.detailPhoto.src = standardPhoto.photoUrl;
      const authorLabel = `@${getUsername(standardPhoto.authorId)}`;
      dom.detailPhotoCredit.textContent = standardPhoto.isPioneer
        ? `★ Pionier-Bild · ${authorLabel}`
        : `★ Sammler-Standardbild (${standardPhoto.upvotes} 👍) · ${authorLabel}`;
      dom.detailPhotoWrap.classList.remove('hidden');
      dom.btnOpenGalleryFallback.classList.add('hidden');
    } else {
      dom.detailPhoto.src = '';
      dom.detailPhotoWrap.classList.add('hidden');
      dom.btnOpenGalleryFallback.classList.toggle('hidden', galleryCount === 0);
    }

    if (isQuote && goose.quote_text) {
      dom.detailQuote.textContent = `„${goose.quote_text}“`;
      dom.detailQuote.classList.remove('hidden');
    } else {
      dom.detailQuote.classList.add('hidden');
    }

    dom.detailTitle.textContent =
      goose.title || (isQuote ? 'Spruch-Gans' : 'Gänse-Graffiti');
    dom.detailDiscoverer.textContent = `@${getUsername(goose.discovered_by)} (${
      TRANSPORT_LABELS[normalizeTransport(goose.transport_mode)]
    })`;
    dom.detailGraffitiYear.textContent = goose.graffiti_year ? String(goose.graffiti_year) : '–';
    dom.detailDate.textContent = formatDateDe(goose.created_at);

    const gooseCheckins = state.checkins.filter(
      (c) => c.goose_id === goose.id && c.user_id !== goose.discovered_by
    );
    const totalFound = 1 + gooseCheckins.length;
    if (dom.detailFoundCount) {
      dom.detailFoundCount.textContent =
        gooseCheckins.length === 0
          ? '1× (nur Pionier)'
          : `${totalFound}× (1 Pionier + ${gooseCheckins.length} Sammler)`;
    }
    dom.detailSightingsCount.textContent =
      gooseCheckins.length === 1 ? '1 Sammler' : `${gooseCheckins.length} Sammler`;

    if (gooseCheckins.length === 0) {
      dom.detailSightingsList.innerHTML =
        '<span class="muted">Noch keine weiteren Sammler – sei der Erste!</span>';
    } else {
      dom.detailSightingsList.innerHTML = gooseCheckins
        .map(
          (c) =>
            `<span class="sighting-chip">@${escapeHtml(getUsername(c.user_id))} · ${escapeHtml(
              TRANSPORT_LABELS[normalizeTransport(c.transport_mode)]
            )}</span>`
        )
        .join('');
    }

    // Status für eingeloggten Nutzer
    const userId = state.user?.id || null;
    const isDiscoverer = Boolean(userId && goose.discovered_by === userId);
    const myCheckin = userId ? gooseCheckins.find((c) => c.user_id === userId) : null;

    if (isDiscoverer) {
      dom.detailCheckinArea.classList.add('hidden');
      dom.detailCollectedBadge.textContent = `⭐ Du bist Pionier (+${pioneerPts} Pkt.)`;
      dom.detailCollectedBadge.classList.remove('hidden');
      dom.detailOwnerActions.classList.remove('hidden');
      dom.detailMoveTile.classList.remove('hidden');
      if (dom.detailLocationTile) dom.detailLocationTile.classList.remove('is-full-span');
    } else if (myCheckin) {
      const myEarned = calcFindPoints({
        gooseCount: count,
        hasQuote: isQuote,
        transportMode: myCheckin.transport_mode,
        isPioneer: false,
      });
      const holdsStandard = Boolean(
        standardPhoto && !standardPhoto.isPioneer && standardPhoto.authorId === userId
      );
      dom.detailCheckinArea.classList.add('hidden');
      dom.detailCollectedBadge.textContent = holdsStandard
        ? `✓ Als Sammler eingetragen (+${myEarned} Pkt. + 5 Pkt. Standardbild ★)`
        : `✓ Als Sammler eingetragen (+${myEarned} Pkt.)`;
      dom.detailCollectedBadge.classList.remove('hidden');
      dom.detailOwnerActions.classList.add('hidden');
      dom.detailMoveTile.classList.add('hidden');
      if (dom.detailLocationTile) dom.detailLocationTile.classList.add('is-full-span');
    } else {
      dom.detailCheckinArea.classList.remove('hidden');
      dom.detailCollectedBadge.classList.add('hidden');
      dom.detailOwnerActions.classList.add('hidden');
      dom.detailMoveTile.classList.add('hidden');
      if (dom.detailLocationTile) dom.detailLocationTile.classList.add('is-full-span');
      updateCheckinButtonPoints(goose);
    }
  }

  function openGalleryModal() {
    const goose = state.geese.find((g) => g.id === state.selectedGooseId);
    if (!goose) return;
    renderGalleryModal(goose);
    openModal(dom.modalGallery);
  }

  function renderGalleryModal(goose) {
    const { photos } = buildGooseGallery(goose);
    const title = goose.quote_text
      ? `„${goose.quote_text}“`
      : goose.title || 'Gänse-Graffiti';
    dom.gallerySubtitle.textContent = `${title} · ${
      photos.length === 1 ? '1 Foto' : `${photos.length} Fotos`
    }`;

    if (photos.length === 0) {
      dom.galleryList.innerHTML =
        '<div class="empty-state">Für diese Gans liegen noch keine Fotos vor.</div>';
      return;
    }

    dom.galleryList.innerHTML = photos
      .map((photo) => {
        const roleLabel = photo.isPioneer ? '⭐ Pionier' : 'Sammler';
        const standardBadge = photo.isStandard
          ? '<span class="badge badge-quote">★ Standardbild</span>'
          : !photo.isPioneer && photo.upvotes < POINTS.STANDARD_PHOTO_MIN_UPVOTES
          ? `<span class="badge badge-soft">Noch ${
              POINTS.STANDARD_PHOTO_MIN_UPVOTES - photo.upvotes
            } 👍 bis Standardbild</span>`
          : '';

        return `
          <article class="gallery-card ${photo.isStandard ? 'is-standard' : ''}">
            <img
              src="${escapeHtml(photo.photoUrl)}"
              alt="Foto von ${escapeHtml(getUsername(photo.authorId))}"
              class="gallery-card-img"
              data-lightbox-url="${escapeHtml(photo.photoUrl)}"
              loading="lazy"
            />
            <div class="gallery-card-body">
              <div class="gallery-card-head">
                <div>
                  <div class="gallery-card-author">${roleLabel} · @${escapeHtml(
          getUsername(photo.authorId)
        )}</div>
                  <div class="gallery-card-sub">${escapeHtml(formatDateDe(photo.createdAt))}</div>
                </div>
                ${standardBadge}
              </div>
              <div class="gallery-vote-row">
                <button
                  type="button"
                  class="vote-btn is-up ${photo.myVote === 1 ? 'is-active' : ''}"
                  data-vote-key="${escapeHtml(photo.photoKey)}"
                  data-vote-val="1"
                >
                  <span>👍 Gut</span>
                  <span>(${photo.upvotes})</span>
                </button>
                <button
                  type="button"
                  class="vote-btn is-down ${photo.myVote === -1 ? 'is-active' : ''}"
                  data-vote-key="${escapeHtml(photo.photoKey)}"
                  data-vote-val="-1"
                >
                  <span>👎 Schlecht</span>
                  <span>(${photo.downvotes})</span>
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    dom.galleryList.querySelectorAll('[data-lightbox-url]').forEach((img) => {
      img.addEventListener('click', () => {
        dom.lightboxImg.src = img.dataset.lightboxUrl;
        openModal(dom.modalLightbox);
      });
    });

    dom.galleryList.querySelectorAll('[data-vote-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handlePhotoVote(goose.id, btn.dataset.voteKey, Number(btn.dataset.voteVal), btn);
      });
    });
  }

  async function handlePhotoVote(gooseId, photoKey, clickedVote, triggerBtn) {
    if (!requireLoggedIn('die Qualität von Fotos zu bewerten')) return;

    const existing = state.photoVotes.find(
      (v) => v.photo_key === photoKey && v.user_id === state.user.id
    );

    if (triggerBtn) triggerBtn.disabled = true;

    try {
      if (!state.profile) {
        await syncCurrentUserProfile();
      }

      if (existing && existing.vote === clickedVote) {
        const { error } = await state.supabase
          .from('photo_votes')
          .delete()
          .eq('photo_key', photoKey)
          .eq('user_id', state.user.id);
        if (error) throw error;
        showToast('Bewertung entfernt.', 'info', 2000);
      } else {
        const { error } = await state.supabase.from('photo_votes').upsert(
          {
            goose_id: gooseId,
            photo_key: photoKey,
            user_id: state.user.id,
            vote: clickedVote,
          },
          { onConflict: 'photo_key,user_id' }
        );
        if (error) throw error;
        showToast(
          clickedVote === 1 ? '👍 Gute Qualität bewertet!' : '👎 Schlechte Qualität gemeldet.',
          'success',
          2400
        );
      }

      await loadAllData(false);
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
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

    const transportMode = getSelectedCheckinTransport();
    setButtonLoading(dom.btnCheckin, true, 'Speichere Check-in…');

    try {
      if (!state.profile) {
        await syncCurrentUserProfile();
      }

      let photoUrl = null;
      if (state.checkinPhoto?.blob) {
        photoUrl = await uploadPhotoToSupabase(state.checkinPhoto.blob, 'checkin');
      }

      const { error } = await state.supabase.from('checkins').insert({
        goose_id: goose.id,
        user_id: state.user.id,
        transport_mode: transportMode,
        photo_url: photoUrl,
      });

      if (error) throw error;

      clearCheckinPhoto();
      await loadAllData(false);

      const pts = calcFindPoints({
        gooseCount: goose.goose_count,
        hasQuote: goose.has_quote,
        transportMode,
        isPioneer: false,
      });
      showToast(`Als Sammler hinzugefügt! +${pts} Punkte.`, 'success');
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
      const { error } = await state.supabase
        .from('geese')
        .delete()
        .eq('id', goose.id)
        .eq('discovered_by', state.user.id);

      if (error) throw error;

      // Best-effort Bereinigung des Fotos im Storage-Bucket
      const storagePath = extractStoragePathFromPublicUrl(goose.photo_url);
      if (storagePath) {
        state.supabase.storage.from(SUPABASE_CONFIG.bucket).remove([storagePath]).catch(() => undefined);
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
  // 12. Alle Gänse (Liste), Leaderboard, Jäger-Statistik & Profil
  // --------------------------------------------------------------------------
  function renderGeeseList() {
    if (!dom.geeseList) return;

    const totalAll = state.geese.length;
    if (dom.geeseListSubtitle) {
      dom.geeseListSubtitle.textContent =
        totalAll === 1
          ? '1 entdeckte Gans in Siegburg & Hennef'
          : `${totalAll} entdeckte Gänse in Siegburg & Hennef`;
    }

    const filtered = state.geese.filter((goose) => {
      if (state.geeseListFilter === 'quote') return Boolean(goose.has_quote);
      if (state.geeseListFilter === 'plain') return !goose.has_quote;
      return true;
    });

    if (filtered.length === 0) {
      dom.geeseList.innerHTML =
        totalAll === 0
          ? '<div class="empty-state">Noch keine Gänse gemeldet. Entdecke die erste Gans auf der Karte!</div>'
          : '<div class="empty-state">Keine Gänse für diesen Filter gefunden.</div>';
      return;
    }

    const userId = state.user?.id || null;

    const enriched = filtered.map((goose) => {
      const collectorCount = state.checkins.filter(
        (c) => c.goose_id === goose.id && c.user_id !== goose.discovered_by
      ).length;
      const foundCount = 1 + collectorCount;
      const { photos, standardPhoto } = buildGooseGallery(goose);
      const count = Math.max(1, Number(goose.goose_count) || 1);
      return {
        goose,
        foundCount,
        collectorCount,
        photoCount: photos.length,
        previewUrl: standardPhoto?.photoUrl || goose.photo_url,
        gooseCount: count,
        collectedByMe: isGooseCollectedByUser(goose, userId),
      };
    });

    enriched.sort((a, b) => {
      if (state.geeseListSort === 'most_found') {
        if (b.foundCount !== a.foundCount) return b.foundCount - a.foundCount;
      } else if (state.geeseListSort === 'most_geese') {
        if (b.gooseCount !== a.gooseCount) return b.gooseCount - a.gooseCount;
        if (b.foundCount !== a.foundCount) return b.foundCount - a.foundCount;
      }
      return new Date(b.goose.created_at || 0) - new Date(a.goose.created_at || 0);
    });

    dom.geeseList.innerHTML = enriched
      .map((item) => {
        const { goose, foundCount, photoCount, previewUrl, gooseCount, collectedByMe } = item;
        const isQuote = Boolean(goose.has_quote);
        const title = goose.quote_text
          ? `„${goose.quote_text}“`
          : goose.title || (isQuote ? 'Spruch-Gans' : 'Gänse-Graffiti');
        const thumb = previewUrl
          ? `<img src="${escapeHtml(previewUrl)}" alt="" class="goose-list-thumb" loading="lazy" />`
          : `<div class="goose-list-thumb-fallback ${isQuote ? 'is-quote' : 'is-plain'}">${
              isQuote ? '✨' : '🪿'
            }</div>`;
        const countOverlay =
          gooseCount > 1 ? `<span class="goose-list-count-pill">${gooseCount}×</span>` : '';

        return `
          <button type="button" class="goose-list-card ${isQuote ? 'is-quote' : ''}" data-list-goose="${escapeHtml(
          goose.id
        )}">
            <div class="goose-list-thumb-wrap">
              ${thumb}
              ${countOverlay}
            </div>
            <div class="goose-list-body">
              <div class="goose-list-top">
                <div class="goose-list-title">${escapeHtml(title)}</div>
              </div>
              <div class="goose-list-badges">
                <span class="badge badge-xs ${isQuote ? 'badge-quote' : 'badge-plain'}">${
          isQuote ? 'Mit Spruch' : 'Ohne Spruch'
        }</span>
                ${
                  goose.graffiti_year
                    ? `<span class="badge badge-xs badge-year">${escapeHtml(
                        String(goose.graffiti_year)
                      )}</span>`
                    : ''
                }
                ${collectedByMe ? '<span class="badge badge-xs badge-soft">✓ Gesammelt</span>' : ''}
              </div>
              <div class="goose-list-stats">
                <span><strong>${foundCount}×</strong> gefunden</span>
                <span>🖼️ ${photoCount} ${photoCount === 1 ? 'Foto' : 'Fotos'}</span>
                <span>⭐ @${escapeHtml(getUsername(goose.discovered_by))}</span>
                <span>${escapeHtml(formatDateDe(goose.created_at))}</span>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    dom.geeseList.querySelectorAll('[data-list-goose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openDetailModal(btn.dataset.listGoose);
      });
    });
  }

  function computeLeaderboardRows() {
    const geeseById = new Map(state.geese.map((g) => [g.id, g]));
    const statsByUser = new Map();

    const ensureUser = (userId) => {
      if (!statsByUser.has(userId)) {
        statsByUser.set(userId, {
          userId,
          username: getUsername(userId),
          fullName: getFullName(userId),
          totalPoints: 0,
          discoveredCount: 0,
          checkinCount: 0,
          quoteGeeseCount: 0,
          standardPhotoCount: 0,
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
      }
      entry.totalPoints += calcFindPoints({
        gooseCount: goose.goose_count,
        hasQuote: goose.has_quote,
        transportMode: goose.transport_mode,
        isPioneer: true,
      });

      // Standardbild-Bonus (+5 Pkt.) fuer Sammler, die aktuell das Standardbild halten
      const { standardPhoto } = buildGooseGallery(goose);
      if (standardPhoto && !standardPhoto.isPioneer && standardPhoto.authorId) {
        const photoHolder = ensureUser(standardPhoto.authorId);
        photoHolder.standardPhotoCount += 1;
        photoHolder.totalPoints += POINTS.COLLECTOR_STANDARD_PHOTO_BONUS;
      }
    });

    state.checkins.forEach((checkin) => {
      const goose = geeseById.get(checkin.goose_id);
      if (!goose || goose.discovered_by === checkin.user_id) return;

      const entry = ensureUser(checkin.user_id);
      entry.checkinCount += 1;
      entry.totalGeeseCount += 1;
      if (goose.has_quote) {
        entry.quoteGeeseCount += 1;
      }
      entry.totalPoints += calcFindPoints({
        gooseCount: goose.goose_count,
        hasQuote: goose.has_quote,
        transportMode: checkin.transport_mode,
        isPioneer: false,
      });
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
          <div class="muted">${me.discoveredCount} Pionier · ${me.quoteGeeseCount} Spruch-Gänse · ${me.checkinCount} Sammler</div>
        </div>
        <div class="lb-points">
          <div class="lb-points-stack">
            <span class="lb-points-value">${me.totalPoints}</span>
            <span class="lb-points-label">Punkte</span>
          </div>
          <span class="lb-chevron" aria-hidden="true">›</span>
        </div>
      `;
      dom.myRankBanner.dataset.userStats = me.userId;
      dom.myRankBanner.classList.remove('hidden');
    } else {
      delete dom.myRankBanner.dataset.userStats;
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
        const fullNameHtml = row.fullName
          ? `<div class="lb-fullname">${escapeHtml(row.fullName)}</div>`
          : '';

        return `
          <button type="button" class="lb-row ${isMe ? 'is-me' : ''}" data-user-stats="${escapeHtml(
          row.userId
        )}">
            <div class="lb-rank ${rankClass}">${rankBadge}</div>
            <div class="lb-user">
              <div class="lb-username">@${escapeHtml(row.username)}${isMe ? ' (Du)' : ''}</div>
              ${fullNameHtml}
              <div class="lb-breakdown">
                <span>⭐ ${row.discoveredCount} Pionier</span>
                <span>✨ ${row.quoteGeeseCount} mit Spruch</span>
                <span>✓ ${row.checkinCount} Sammler</span>
                ${row.standardPhotoCount > 0 ? `<span>🖼️ ${row.standardPhotoCount} Standardbild</span>` : ''}
              </div>
            </div>
            <div class="lb-points">
              <div class="lb-points-stack">
                <span class="lb-points-value">${row.totalPoints}</span>
                <span class="lb-points-label">Pkt.</span>
              </div>
              <span class="lb-chevron" aria-hidden="true">›</span>
            </div>
          </button>
        `;
      })
      .join('');

    dom.leaderboardList.querySelectorAll('[data-user-stats]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openUserStatsModal(btn.dataset.userStats);
      });
    });
  }

  function openUserStatsModal(userId) {
    if (!userId) return;
    state.selectedUserStatsId = userId;
    renderUserStatsModal(userId);
    openModal(dom.modalUserStats);
  }

  function renderUserStatsModal(userId) {
    const rows = computeLeaderboardRows();
    const rankIndex = rows.findIndex((r) => r.userId === userId);
    const stats =
      rankIndex >= 0
        ? rows[rankIndex]
        : {
            userId,
            username: getUsername(userId),
            fullName: getFullName(userId),
            totalPoints: 0,
            discoveredCount: 0,
            checkinCount: 0,
            quoteGeeseCount: 0,
            standardPhotoCount: 0,
            totalGeeseCount: 0,
          };

    dom.userStatsAvatar.textContent = stats.username.slice(0, 1).toUpperCase();
    dom.userStatsUsername.textContent = `@${stats.username}`;
    if (stats.fullName) {
      dom.userStatsFullname.textContent = stats.fullName;
      dom.userStatsFullname.classList.remove('hidden');
    } else {
      dom.userStatsFullname.textContent = '';
      dom.userStatsFullname.classList.add('hidden');
    }
    dom.userStatsRank.textContent = rankIndex >= 0 ? `Rang #${rankIndex + 1}` : '–';

    dom.userStatPoints.textContent = String(stats.totalPoints);
    dom.userStatTotal.textContent = String(stats.totalGeeseCount);
    dom.userStatPioneer.textContent = String(stats.discoveredCount);
    dom.userStatCheckins.textContent = String(stats.checkinCount);
    dom.userStatQuotes.textContent = String(stats.quoteGeeseCount);
    dom.userStatStandard.textContent = String(stats.standardPhotoCount);

    // Fortbewegung, Fotos & erhaltene Daumen hoch zusammenstellen
    const transportCounts = { foot: 0, bike: 0, car: 0 };
    let uploadedPhotos = 0;
    const ownedPhotoKeys = new Set();
    const collectedIds = new Set();
    const userItems = [];

    state.geese.forEach((goose) => {
      if (goose.discovered_by === userId) {
        collectedIds.add(goose.id);
        transportCounts[normalizeTransport(goose.transport_mode)] += 1;
        if (goose.photo_url) {
          uploadedPhotos += 1;
          ownedPhotoKeys.add(`pioneer:${goose.id}`);
        }
        userItems.push({
          goose,
          role: '⭐ Pionier',
          pts: calcFindPoints({
            gooseCount: goose.goose_count,
            hasQuote: goose.has_quote,
            transportMode: goose.transport_mode,
            isPioneer: true,
          }),
          foundAt: goose.created_at,
        });
      }
    });

    state.checkins.forEach((c) => {
      if (c.user_id !== userId || collectedIds.has(c.goose_id)) return;
      const goose = state.geese.find((g) => g.id === c.goose_id);
      if (!goose || goose.discovered_by === userId) return;
      collectedIds.add(goose.id);
      transportCounts[normalizeTransport(c.transport_mode)] += 1;
      if (c.photo_url) {
        uploadedPhotos += 1;
        ownedPhotoKeys.add(`checkin:${c.id}`);
      }
      const { standardPhoto } = buildGooseGallery(goose);
      const bonus =
        standardPhoto && !standardPhoto.isPioneer && standardPhoto.authorId === userId
          ? POINTS.COLLECTOR_STANDARD_PHOTO_BONUS
          : 0;
      userItems.push({
        goose,
        role: bonus > 0 ? '✓ Sammler ★' : '✓ Sammler',
        pts:
          calcFindPoints({
            gooseCount: goose.goose_count,
            hasQuote: goose.has_quote,
            transportMode: c.transport_mode,
            isPioneer: false,
          }) + bonus,
        foundAt: c.created_at,
      });
    });

    let upvotesReceived = 0;
    state.photoVotes.forEach((v) => {
      if (v.vote === 1 && ownedPhotoKeys.has(v.photo_key)) {
        upvotesReceived += 1;
      }
    });

    dom.userStatsExtra.innerHTML = [
      `<span class="user-stats-pill">🚶 Zu Fuß: ${transportCounts.foot}</span>`,
      `<span class="user-stats-pill">🚲 Fahrrad: ${transportCounts.bike}</span>`,
      `<span class="user-stats-pill">🚗 Auto: ${transportCounts.car}</span>`,
      `<span class="user-stats-pill">📷 Fotos: ${uploadedPhotos}</span>`,
      `<span class="user-stats-pill">👍 Erhalten: ${upvotesReceived}</span>`,
    ].join('');

    userItems.sort((a, b) => new Date(b.foundAt || 0) - new Date(a.foundAt || 0));

    dom.userStatsGeeseCount.textContent =
      userItems.length === 1 ? '1 Gans' : `${userItems.length} Gänse`;

    if (userItems.length === 0) {
      dom.userStatsGeeseList.innerHTML =
        '<div class="empty-state">Dieser Jäger hat noch keine Gänse gesammelt.</div>';
      return;
    }

    dom.userStatsGeeseList.innerHTML = userItems
      .map(({ goose, role, pts }) => {
        const { standardPhoto } = buildGooseGallery(goose);
        const previewUrl = standardPhoto?.photoUrl || goose.photo_url;
        const thumb = previewUrl
          ? `<img src="${escapeHtml(previewUrl)}" alt="" class="collection-thumb" loading="lazy" />`
          : `<div class="collection-thumb-placeholder ${
              goose.has_quote ? 'is-quote' : 'is-plain'
            }">${goose.has_quote ? '✨' : '🪿'}</div>`;

        const label = goose.quote_text
          ? `„${goose.quote_text}“`
          : goose.title || (goose.has_quote ? 'Spruch-Gans' : 'Gänse-Graffiti');
        const totalFound =
          1 +
          state.checkins.filter((c) => c.goose_id === goose.id && c.user_id !== goose.discovered_by)
            .length;

        return `
          <button type="button" class="collection-item" data-stats-goose="${escapeHtml(goose.id)}">
            ${thumb}
            <div class="collection-body">
              <div class="collection-title">${escapeHtml(label)}</div>
              <div class="collection-meta">
                <span>${escapeHtml(role)} · +${pts} Pkt.</span>
                <span>·</span>
                <span>${totalFound}× gefunden</span>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    dom.userStatsGeeseList.querySelectorAll('[data-stats-goose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gooseId = btn.dataset.statsGoose;
        closeModal(dom.modalUserStats);
        openDetailModal(gooseId);
      });
    });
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
    const fullName = (state.profile?.full_name || state.user.user_metadata?.full_name || '').trim();
    dom.profileAvatar.textContent = username.slice(0, 1).toUpperCase();
    dom.profileUsername.textContent = `@${username}`;
    dom.profileEmail.textContent = fullName
      ? `${fullName} · ${state.user.email || ''}`
      : state.user.email || '';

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
        myItems.push({
          goose,
          role: 'Pionier',
          pts: calcFindPoints({
            gooseCount: goose.goose_count,
            hasQuote: goose.has_quote,
            transportMode: goose.transport_mode,
            isPioneer: true,
          }),
        });
      }
    });

    state.checkins.forEach((c) => {
      if (c.user_id === state.user.id && !collectedIds.has(c.goose_id)) {
        const goose = state.geese.find((g) => g.id === c.goose_id);
        if (goose) {
          collectedIds.add(goose.id);
          const { standardPhoto } = buildGooseGallery(goose);
          const bonus =
            standardPhoto && !standardPhoto.isPioneer && standardPhoto.authorId === state.user.id
              ? POINTS.COLLECTOR_STANDARD_PHOTO_BONUS
              : 0;
          myItems.push({
            goose,
            role: bonus > 0 ? 'Sammler ★' : 'Sammler',
            pts:
              calcFindPoints({
                gooseCount: goose.goose_count,
                hasQuote: goose.has_quote,
                transportMode: c.transport_mode,
                isPioneer: false,
              }) + bonus,
          });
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
        const { standardPhoto } = buildGooseGallery(goose);
        const previewUrl = standardPhoto?.photoUrl || goose.photo_url;
        const thumb = previewUrl
          ? `<img src="${escapeHtml(previewUrl)}" alt="" class="collection-thumb" loading="lazy" />`
          : `<div class="collection-thumb-placeholder ${
              goose.has_quote ? 'is-quote' : 'is-plain'
            }">${goose.has_quote ? '✨' : '🪿'}</div>`;

        const label = goose.quote_text
          ? `„${goose.quote_text}“`
          : goose.title || (goose.has_quote ? 'Spruch-Gans' : 'Gänse-Graffiti');
        const count = Math.max(1, Number(goose.goose_count) || 1);
        const extras = [
          count > 1 ? `${count} Gänse` : null,
          goose.graffiti_year ? `Jahr ${goose.graffiti_year}` : null,
        ]
          .filter(Boolean)
          .join(' · ');

        return `
          <button type="button" class="collection-item" data-open-goose="${escapeHtml(goose.id)}">
            ${thumb}
            <div class="collection-body">
              <div class="collection-title">${escapeHtml(label)}</div>
              <div class="collection-meta">
                <span>${role} · +${pts} Pkt.</span>
                ${extras ? `<span>·</span><span>${escapeHtml(extras)}</span>` : ''}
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
      cancelMovePinMode();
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

    // Filter Chips (Karte)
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

    // Filter Chips & Sortierung (Reiter "Alle Gänse")
    dom.geeseListFilterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        state.geeseListFilter = chip.dataset.listFilter;
        dom.geeseListFilterChips.forEach((c) => {
          const active = c === chip;
          c.classList.toggle('is-active', active);
          c.setAttribute('aria-selected', String(active));
        });
        renderGeeseList();
      });
    });

    if (dom.geeseSortSelect) {
      dom.geeseSortSelect.addEventListener('change', () => {
        state.geeseListSort = dom.geeseSortSelect.value || 'newest';
        renderGeeseList();
      });
    }

    // Eigener Rang in Rangliste -> eigene Jäger-Statistik öffnen
    dom.myRankBanner.addEventListener('click', () => {
      if (dom.myRankBanner.dataset.userStats) {
        openUserStatsModal(dom.myRankBanner.dataset.userStats);
      }
    });

    // Standort-Abfrage Modal -> Erneut anfragen / prüfen
    if (dom.btnRetryLocation) {
      dom.btnRetryLocation.addEventListener('click', handleRetryLocationClick);
    }

    // Map Controls
    dom.btnLocate.addEventListener('click', centerOnLiveLocation);

    dom.btnManualPin.addEventListener('click', () => {
      if (!state.isPinMode && !requireLoggedIn('einen Pin auf der Karte zu setzen')) return;
      setPinMode(!state.isPinMode);
    });

    dom.btnCancelPinMode.addEventListener('click', () => setPinMode(false));
    dom.btnSaveMovePin.addEventListener('click', saveMovedPinLocation);
    dom.btnCancelMovePin.addEventListener('click', cancelMovePinMode);

    dom.btnRefresh.addEventListener('click', async () => {
      dom.btnRefresh.classList.add('is-spinning');
      const ok = await loadAllData(false);
      dom.btnRefresh.classList.remove('is-spinning');
      if (ok) showToast('Karte & Rangliste aktualisiert.', 'info', 2200);
    });

    dom.btnNewGooseGps.addEventListener('click', handleNewGooseViaLiveGps);

    // Neue Gans Formular
    dom.formNewGoose.addEventListener('submit', handleNewGooseSubmit);
    dom.formNewGoose.querySelectorAll('input[name="gooseType"]').forEach((radio) => {
      radio.addEventListener('change', syncGooseTypeUI);
    });
    dom.formNewGoose.querySelectorAll('input[name="newTransport"]').forEach((radio) => {
      radio.addEventListener('change', syncGooseTypeUI);
    });

    dom.confirmNotDuplicate.addEventListener('change', () => {
      if (dom.confirmNotDuplicate.checked) {
        dom.nearbyConfirmLabel.classList.remove('is-invalid');
      }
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

    // Detail Modal, Galerie & Check-in
    dom.detailPhotoWrap.addEventListener('click', (event) => {
      if (event.target.closest('#btn-open-gallery')) return;
      if (!dom.detailPhoto.src) return;
      dom.lightboxImg.src = dom.detailPhoto.src;
      openModal(dom.modalLightbox);
    });

    dom.btnOpenGallery.addEventListener('click', (event) => {
      event.stopPropagation();
      openGalleryModal();
    });
    dom.btnOpenGalleryFallback.addEventListener('click', openGalleryModal);

    dom.modalDetail.querySelectorAll('input[name="checkinTransport"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const goose = state.geese.find((g) => g.id === state.selectedGooseId);
        if (goose) updateCheckinButtonPoints(goose);
      });
    });

    dom.btnShowOnMap.addEventListener('click', () => {
      const goose = state.geese.find((g) => g.id === state.selectedGooseId);
      if (goose) focusGooseOnMap(goose);
    });

    dom.btnMoveGoose.addEventListener('click', () => {
      const goose = state.geese.find((g) => g.id === state.selectedGooseId);
      if (goose) startMovePinMode(goose);
    });

    dom.checkinPhoto.addEventListener('change', handleCheckinPhotoChange);
    dom.btnRemoveCheckinPhoto.addEventListener('click', clearCheckinPhoto);
    dom.btnCheckin.addEventListener('click', handleCheckinClick);
    dom.btnDeleteGoose.addEventListener('click', handleDeleteGoose);

    // Konto, Anleitung & Auth
    dom.btnOpenGuide.addEventListener('click', () => openModal(dom.modalGuide));
    dom.btnProfileLogin.addEventListener('click', () => openAuthModal('login'));
    dom.btnProfileRegister.addEventListener('click', () => openAuthModal('signup'));
    dom.btnChangePassword.addEventListener('click', () => openAuthModal('update-password'));
    dom.btnLogout.addEventListener('click', handleLogout);

    dom.authTabs.forEach((tab) => {
      tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
    });
    dom.btnForgotPassword.addEventListener('click', () => setAuthMode('reset'));
    dom.btnBackToLogin.addEventListener('click', () => setAuthMode('login'));
    dom.formLogin.addEventListener('submit', handleLoginSubmit);
    dom.formSignup.addEventListener('submit', handleSignupSubmit);
    dom.formReset.addEventListener('submit', handleResetSubmit);
    dom.formUpdatePassword.addEventListener('submit', handleUpdatePasswordSubmit);
    dom.formCompleteProfile.addEventListener('submit', handleCompleteProfileSubmit);

    // Modals schließen (Buttons, Backdrop, Escape)
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.closeModal);
        if (target) closeModal(target);
      });
    });

    [
      dom.modalNewGoose,
      dom.modalDetail,
      dom.modalGallery,
      dom.modalGuide,
      dom.modalUserStats,
      dom.modalLocationPrompt,
      dom.modalAuth,
      dom.modalLightbox,
    ].forEach((backdrop) => {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeModal(backdrop);
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      [
        dom.modalLightbox,
        dom.modalGallery,
        dom.modalGuide,
        dom.modalUserStats,
        dom.modalLocationPrompt,
        dom.modalNewGoose,
        dom.modalDetail,
        dom.modalAuth,
      ].forEach((modal) => {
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
    initGooseCountWheel();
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
    }

    await loadAllData(true);
    if (state.user) {
      ensureFullNameCompleted();
    }
    checkLocationAccessOnAppOpen({ forcePromptIfDenied: true });

    // Bei jedem erneuten Öffnen / Zurückkehren in die PWA (z. B. aus iOS-Einstellungen):
    // Standortzugriff prüfen & bei weiterhin blockiertem Zugriff erneut nachfragen
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        state.locationPromptDismissedThisVisit = false;
        if (state.locationPermissionState === 'denied' || !state.liveLocation) {
          checkLocationAccessOnAppOpen({ forcePromptIfDenied: true });
        }
      }
    });

    // iOS Standalone PWA: Leaflet-Groesse nach Launch-Animation & Orientierungswechsel sauber nachziehen
    const syncMapSize = () => {
      if (state.map && state.activeView === 'map') {
        state.map.invalidateSize({ animate: false });
      }
    };
    window.addEventListener('resize', syncMapSize);
    window.addEventListener('orientationchange', () => window.setTimeout(syncMapSize, 250));
    window.addEventListener('pageshow', (event) => {
      window.setTimeout(syncMapSize, 150);
      if (event.persisted) {
        state.locationPromptDismissedThisVisit = false;
        checkLocationAccessOnAppOpen({ forcePromptIfDenied: true });
      }
    });
    window.setTimeout(syncMapSize, 350);
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
