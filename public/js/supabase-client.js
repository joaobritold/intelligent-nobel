/**
 * ShowFlow — Supabase Cloud Client (v2.34)
 * - Dedicated Supabase project: ShowFlow (isolated from all other projects)
 * - Email-based Auth (Password + Email OTP 6-digit code)
 * - Single global Master: joaobrito.ld@gmail.com
 * - Event-scoped Organizer / Controller / Operator / DC / Tech RBAC
 * - 4-digit PIN verification for shared Régies stations (FOH / Palco)
 * - TV / Dedicated PC pairing via QR code + 6-digit code
 */
(function () {
  const SUPABASE_URL = 'https://xixlweloxqzcagldsehe.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_PEdVDXTY7n3dQXvZjXHrrg_VpHW5NuT';
  const MASTER_EMAIL = 'joaobrito.ld@gmail.com';

  const CACHE_PROFILE_KEY = 'stagetimer_sf_profile_cache';
  const CACHE_EVENTS_KEY = 'stagetimer_sf_events_cache';
  const USER_EMAIL_KEY = 'stagetimer_user_email';
  const USER_NAME_KEY = 'stagetimer_user_name';
  const USER_ROLES_BY_EVENT_KEY = 'stagetimer_user_roles_by_event';
  const REGIE_PIN_EVENT_KEY = 'stagetimer_regie_pin_event';

  const TV_PAIRED_KEY = 'stagetimer_tv_paired';
  const TV_TOKEN_KEY = 'stagetimer_tv_token';
  const TV_NAME_KEY = 'stagetimer_tv_device_name';
  const TV_CODE_KEY = 'stagetimer_tv_pairing_code';
  const TV_EVENT_ID_KEY = 'stagetimer_tv_event_id';
  const TV_VIEW_MODE_KEY = 'stagetimer_tv_view_mode';
  const TV_STAGE_CODE_KEY = 'stagetimer_tv_stage_code';
  const TV_EXTRA_KEY = 'stagetimer_tv_station_extra';
  const ACTIVE_EVENT_ID_KEY = 'stagetimer_active_event_id';

  let sbClient = null;
  function getClient() {
    if (sbClient) return sbClient;
    if (typeof window !== 'undefined' && window.supabase && typeof window.supabase.createClient === 'function') {
      sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: 'showflow_sb_auth_token'
        }
      });
    }
    return sbClient;
  }

  function safeGet(store, key) {
    try { return store.getItem(key); } catch (_) { return null; }
  }
  function safeSet(store, key, val) {
    try { store.setItem(key, String(val)); } catch (_) {}
  }
  function safeRemove(store, key) {
    try { store.removeItem(key); } catch (_) {}
  }

  function generateRandomHex(len = 32) {
    try {
      const arr = new Uint8Array(Math.ceil(len / 2));
      crypto.getRandomValues(arr);
      return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('').slice(0, len);
    } catch (_) {
      let out = '';
      for (let i = 0; i < len; i++) out += Math.floor(Math.random() * 16).toString(16);
      return out;
    }
  }

  function slugifyCode(text, maxLen = 12) {
    const clean = String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return (clean || 'EVENTO').slice(0, maxLen);
  }

  function generateUniquePin(existingPins = []) {
    const used = new Set((existingPins || []).map(p => String(p || '').trim()));
    for (let i = 0; i < 60; i++) {
      const pin = String(Math.floor(1000 + Math.random() * 9000));
      if (!used.has(pin)) return pin;
    }
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function getCachedProfile() {
    try {
      const raw = safeGet(localStorage, CACHE_PROFILE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function getCachedEvents() {
    try {
      const raw = safeGet(localStorage, CACHE_EVENTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function getCachedRolesMap() {
    try {
      const raw = safeGet(localStorage, USER_ROLES_BY_EVENT_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function isMasterEmail(email) {
    return normalizeEmail(email) === MASTER_EMAIL;
  }

  function syncLegacyAuthFlags(profile, events = null) {
    if (!profile) return;
    const isMaster = Boolean(profile.is_master) || isMasterEmail(profile.email);
    const hasOrganizerEvent = Array.isArray(events)
      ? events.some(ev => ev.isOrganizer)
      : Object.values(getCachedRolesMap()).some(r => r && r.isOrganizer);

    safeSet(localStorage, CACHE_PROFILE_KEY, JSON.stringify({
      id: profile.id,
      email: profile.email,
      full_name: profile.full_name || '',
      is_master: isMaster,
      has_organizer_event: hasOrganizerEvent
    }));
    safeSet(localStorage, USER_EMAIL_KEY, profile.email || '');
    safeSet(localStorage, USER_NAME_KEY, profile.full_name || profile.email || '');

    if (profile.full_name || profile.email) {
      safeSet(localStorage, 'stagetimer_regie_tech_name', profile.full_name || String(profile.email).split('@')[0]);
    }

    if (isMaster) {
      safeSet(localStorage, 'stagetimer_master_active', '1');
      safeSet(sessionStorage, 'stagetimer_master_active', '1');
      safeSet(localStorage, 'stagetimer_master_auth_v12', 'true');
      safeSet(sessionStorage, 'stagetimer_master_auth_v12', 'true');
      safeSet(localStorage, 'stagetimer_auth_unlocked', 'true');
      safeSet(sessionStorage, 'stagetimer_auth_unlocked', 'true');
      safeSet(localStorage, 'stagetimer_regies_unlocked', 'true');
      safeSet(sessionStorage, 'stagetimer_regies_unlocked', 'true');
    } else if (hasOrganizerEvent) {
      safeSet(localStorage, 'stagetimer_master_active', '0');
      safeRemove(sessionStorage, 'stagetimer_master_active');
      safeRemove(localStorage, 'stagetimer_master_auth_v12');
      safeRemove(sessionStorage, 'stagetimer_master_auth_v12');
      safeSet(localStorage, 'stagetimer_auth_unlocked', 'true');
      safeSet(sessionStorage, 'stagetimer_auth_unlocked', 'true');
      safeSet(localStorage, 'stagetimer_regies_unlocked', 'true');
      safeSet(sessionStorage, 'stagetimer_regies_unlocked', 'true');
    } else {
      safeRemove(localStorage, 'stagetimer_master_active');
      safeRemove(sessionStorage, 'stagetimer_master_active');
      safeRemove(localStorage, 'stagetimer_master_auth_v12');
      safeRemove(sessionStorage, 'stagetimer_master_auth_v12');
    }
  }

  function clearUserSessionLocally({ keepDeviceUuid = true, keepTvPairing = false } = {}) {
    const devUuid = keepDeviceUuid ? safeGet(localStorage, 'stagetimer_device_uuid') : null;
    const tvToken = keepDeviceUuid ? safeGet(localStorage, TV_TOKEN_KEY) : null;
    const keysToRemove = [
      CACHE_PROFILE_KEY,
      CACHE_EVENTS_KEY,
      USER_EMAIL_KEY,
      USER_NAME_KEY,
      USER_ROLES_BY_EVENT_KEY,
      REGIE_PIN_EVENT_KEY,
      ACTIVE_EVENT_ID_KEY,
      'stagetimer_master_active',
      'stagetimer_master_auth_v12',
      'stagetimer_auth_unlocked',
      'stagetimer_regies_unlocked',
      'stagetimer_auth_token',
      'stagetimer_unlocked_event',
      'stagetimer_org_namespace',
      'stagetimer_org_name',
      'stagetimer_device_room',
      'stagetimer_last_room',
      'stagetimer_v63_registry'
    ];
    if (!keepTvPairing) {
      keysToRemove.push(TV_PAIRED_KEY, TV_NAME_KEY, TV_CODE_KEY, TV_EVENT_ID_KEY, TV_VIEW_MODE_KEY, TV_STAGE_CODE_KEY, TV_EXTRA_KEY);
    }
    keysToRemove.forEach(k => {
      safeRemove(localStorage, k);
      safeRemove(sessionStorage, k);
    });
    safeRemove(sessionStorage, 'stagetimer_active_room');
    safeRemove(sessionStorage, 'stagetimer_pending_pair');
    if (devUuid) safeSet(localStorage, 'stagetimer_device_uuid', devUuid);
    if (tvToken) safeSet(localStorage, TV_TOKEN_KEY, tvToken);
  }

  async function ensureProfile(user) {
    const sb = getClient();
    if (!sb || !user) return null;
    try {
      const { data } = await sb
        .from('profiles')
        .select('id, email, full_name, is_master')
        .eq('id', user.id)
        .maybeSingle();
      if (data) return data;
    } catch (_) {}
    return {
      id: user.id,
      email: normalizeEmail(user.email),
      full_name: (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || '',
      is_master: isMasterEmail(user.email)
    };
  }

  // ─── Auth API ────────────────────────────────────────────────────────

  function cleanOAuthParamsFromUrl({ clearError = false } = {}) {
    if (typeof window === 'undefined' || !window.location || !window.history || typeof window.history.replaceState !== 'function') {
      return;
    }
    try {
      const url = new URL(window.location.href);
      let changed = false;
      const keys = clearError
        ? ['code', 'state', 'error', 'error_code', 'error_description']
        : ['code', 'state'];
      keys.forEach((k) => {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      });
      const hash = url.hash || '';
      if (
        hash.includes('access_token=') ||
        hash.includes('refresh_token=') ||
        (clearError && (hash.includes('error=') || hash.includes('error_description=')))
      ) {
        url.hash = '';
        changed = true;
      }
      if (changed) {
        const cleanUrl = url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '') + url.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch (_) {}
  }

  function consumeOAuthErrorFromUrl() {
    if (typeof window === 'undefined' || !window.location) return '';
    try {
      const searchParams = new URLSearchParams(window.location.search || '');
      const hashRaw = (window.location.hash || '').replace(/^#/, '');
      const hashParams = new URLSearchParams(hashRaw);

      const errDesc = searchParams.get('error_description') || hashParams.get('error_description') || '';
      const errCode = searchParams.get('error') || hashParams.get('error') || '';
      if (!errDesc && !errCode) return '';

      cleanOAuthParamsFromUrl({ clearError: true });
      const combined = decodeURIComponent(String(errDesc || errCode).replace(/\+/g, ' '));
      if (/provider is not enabled|unsupported provider/i.test(combined)) {
        return 'O login com Google ainda não está ativado no Supabase (Authentication → Providers → Google).';
      }
      return `Erro no login com Google: ${combined}`;
    } catch (_) {
      return '';
    }
  }

  function getCleanRedirectUrl(redirectTo = null) {
    try {
      const url = new URL(redirectTo || window.location.href, window.location.href);
      ['code', 'error', 'error_code', 'error_description', 'state'].forEach((k) => url.searchParams.delete(k));
      url.hash = '';
      return url.toString();
    } catch (_) {
      return window.location.origin + window.location.pathname;
    }
  }

  async function signInWithGoogle(redirectTo = null) {
    const sb = getClient();
    if (!sb) {
      return { ok: false, error: 'Serviço de autenticação indisponível. Verifique a ligação à internet.' };
    }
    try {
      const target = getCleanRedirectUrl(redirectTo);
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: target,
          queryParams: {
            prompt: 'select_account'
          }
        }
      });
      if (error) {
        const msg = error.message || '';
        if (/provider is not enabled|unsupported provider/i.test(msg)) {
          return {
            ok: false,
            error: 'O login com Google ainda não está ativado no Supabase (Authentication → Providers → Google).'
          };
        }
        return { ok: false, error: msg || 'Não foi possível iniciar sessão com Google.' };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'Erro ao iniciar sessão com Google.' };
    }
  }

  function onAuthStateChange(callback) {
    const sb = getClient();
    if (!sb || !sb.auth || typeof sb.auth.onAuthStateChange !== 'function' || typeof callback !== 'function') {
      return { unsubscribe: () => {} };
    }
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      try {
        callback(event, session);
      } catch (_) {}
    });
    return {
      unsubscribe: () => {
        try {
          if (data && data.subscription && typeof data.subscription.unsubscribe === 'function') {
            data.subscription.unsubscribe();
          }
        } catch (_) {}
      }
    };
  }

  async function getSessionState() {
    const sb = getClient();
    if (!sb) {
      const cached = getCachedProfile();
      return {
        authenticated: Boolean(cached && cached.email),
        user: cached ? { id: cached.id, email: cached.email } : null,
        profile: cached,
        isMaster: Boolean(cached && (cached.is_master || isMasterEmail(cached.email))),
        offline: true
      };
    }

    try {
      const { data: sessData, error } = await sb.auth.getSession();
      if (error || !sessData || !sessData.session || !sessData.session.user) {
        if (!navigator.onLine) {
          const cached = getCachedProfile();
          if (cached && cached.email) {
            return {
              authenticated: true,
              user: { id: cached.id, email: cached.email },
              profile: cached,
              isMaster: Boolean(cached.is_master || isMasterEmail(cached.email)),
              offline: true
            };
          }
        }
        return { authenticated: false, user: null, profile: null, isMaster: false, offline: false };
      }

      const user = sessData.session.user;
      cleanOAuthParamsFromUrl({ clearError: false });
      const profile = await ensureProfile(user);
      const isMaster = Boolean(profile && (profile.is_master || isMasterEmail(profile.email)));
      syncLegacyAuthFlags(profile);
      return { authenticated: true, user, profile, isMaster, offline: false };
    } catch (_) {
      const cached = getCachedProfile();
      return {
        authenticated: Boolean(cached && cached.email),
        user: cached ? { id: cached.id, email: cached.email } : null,
        profile: cached,
        isMaster: Boolean(cached && (cached.is_master || isMasterEmail(cached.email))),
        offline: true
      };
    }
  }

  async function signInWithPassword(email, password) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Serviço de autenticação indisponível. Verifique a ligação à internet.' };
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Introduza o email e a palavra-passe.' };
    }
    const { data, error } = await sb.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) {
      const msg = error.message || '';
      if (/invalid login/i.test(msg)) return { ok: false, error: 'Email ou palavra-passe incorretos.' };
      if (/email not confirmed/i.test(msg)) return { ok: false, error: 'Confirme primeiro o seu email (ou entre usando o separador "Código por Email").' };
      return { ok: false, error: msg || 'Não foi possível iniciar sessão.' };
    }
    const profile = await ensureProfile(data.user);
    syncLegacyAuthFlags(profile);
    return { ok: true, user: data.user, profile, isMaster: Boolean(profile.is_master || isMasterEmail(profile.email)) };
  }

  async function signUp(email, password, fullName = '') {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Serviço de autenticação indisponível.' };
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !password || password.length < 6) {
      return { ok: false, error: 'Introduza um email válido e palavra-passe (mín. 6 caracteres).' };
    }
    const { data, error } = await sb.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: { full_name: String(fullName || '').trim() },
        emailRedirectTo: window.location.origin + window.location.pathname
      }
    });
    if (error) {
      return { ok: false, error: error.message || 'Erro ao criar conta.' };
    }
    if (data && data.session && data.user) {
      const profile = await ensureProfile(data.user);
      syncLegacyAuthFlags(profile);
      return { ok: true, user: data.user, profile, needsEmailConfirm: false };
    }
    return { ok: true, user: data?.user || null, needsEmailConfirm: true };
  }

  async function sendEmailOtp(email) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Serviço de autenticação indisponível.' };
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { ok: false, error: 'Introduza um endereço de email válido.' };
    }
    const { error } = await sb.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: window.location.origin + window.location.pathname
      }
    });
    if (error) {
      return { ok: false, error: error.message || 'Erro ao enviar código para o email.' };
    }
    return { ok: true };
  }

  async function verifyEmailOtp(email, token) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Serviço de autenticação indisponível.' };
    const cleanEmail = normalizeEmail(email);
    const cleanToken = String(token || '').replace(/\D/g, '').trim();
    if (!cleanEmail || cleanToken.length < 6) {
      return { ok: false, error: 'Introduza o código recebido no email.' };
    }
    const { data, error } = await sb.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'email'
    });
    if (error) {
      return { ok: false, error: 'Código inválido ou expirado. Peça um novo código.' };
    }
    const profile = await ensureProfile(data.user);
    syncLegacyAuthFlags(profile);
    return { ok: true, user: data.user, profile, isMaster: Boolean(profile.is_master || isMasterEmail(profile.email)) };
  }

  async function signOut() {
    const sb = getClient();
    try {
      if (sb) await sb.auth.signOut();
    } catch (_) {}
    clearUserSessionLocally({ keepDeviceUuid: true, keepTvPairing: false });
    return { ok: true };
  }

  // ─── Events / Projects API ───────────────────────────────────────────

  function enrichEventsWithRoles(events, members, profile) {
    const email = normalizeEmail(profile?.email);
    const uid = profile?.id || '';
    const isMaster = Boolean(profile?.is_master || isMasterEmail(email));

    const membersByEvent = new Map();
    (members || []).forEach(m => {
      if (!membersByEvent.has(m.event_id)) membersByEvent.set(m.event_id, []);
      membersByEvent.get(m.event_id).push(m);
    });

    const rolesMap = {};
    const enriched = (events || []).map(ev => {
      const stages = Array.isArray(ev.stages) && ev.stages.length > 0
        ? ev.stages
        : [{ code: ev.code, name: ev.title || 'Palco Principal' }];

      const myMemberships = (membersByEvent.get(ev.id) || []).filter(m =>
        (m.user_id && m.user_id === uid) || normalizeEmail(m.email) === email
      );
      const roleSet = new Set(myMemberships.map(m => m.role));
      const isOwner = (ev.owner_id && ev.owner_id === uid) ||
        (ev.owner_email && normalizeEmail(ev.owner_email) === email);
      if (isOwner) roleSet.add('organizer');
      if (isMaster) roleSet.add('master');

      const myRoles = Array.from(roleSet);
      const isOrganizer = isMaster || isOwner || roleSet.has('organizer');
      const memberWithName = myMemberships.find(m => m.display_name);
      const memberWithDept = myMemberships.find(m => m.department);

      const enrichedEv = {
        ...ev,
        eventType: ev.event_type || 'concert',
        pin: ev.regie_pin || '',
        stages,
        stagesCount: stages.length,
        myRoles,
        isOrganizer,
        isMasterOwner: isMaster,
        myDisplayName: memberWithName?.display_name || profile?.full_name || '',
        myDepartment: memberWithDept?.department || ''
      };

      const roleInfo = {
        eventId: ev.id,
        code: ev.code,
        namespace: ev.namespace,
        roles: myRoles,
        isOrganizer,
        isMaster,
        displayName: enrichedEv.myDisplayName,
        department: enrichedEv.myDepartment
      };
      rolesMap[String(ev.code).toUpperCase()] = roleInfo;
      stages.forEach(st => {
        if (st && st.code) rolesMap[String(st.code).toUpperCase()] = roleInfo;
      });
      return enrichedEv;
    });

    safeSet(localStorage, USER_ROLES_BY_EVENT_KEY, JSON.stringify(rolesMap));
    safeSet(localStorage, CACHE_EVENTS_KEY, JSON.stringify(enriched));
    syncLegacyAuthFlags(profile, enriched);
    syncEventsToLegacyRegistry(enriched);
    return enriched;
  }

  function syncEventsToLegacyRegistry(events) {
    try {
      const legacy = (events || []).filter(e => e.status !== 'ended').map(ev => ({
        code: String(ev.code).toUpperCase(),
        title: ev.title || ev.code,
        eventType: ev.event_type || ev.eventType || 'concert',
        pin: ev.isOrganizer ? (ev.regie_pin || ev.pin || '') : '',
        namespace: ev.namespace || '',
        eventId: ev.id || '',
        stagesCount: Array.isArray(ev.stages) ? ev.stages.length : 1,
        stages: (Array.isArray(ev.stages) && ev.stages.length > 0 ? ev.stages : [{ code: ev.code, name: ev.title }]).map(s => ({
          code: String(s.code).toUpperCase(),
          name: s.name || s.code,
          timersCount: s.timersCount || 0
        })),
        createdAt: ev.created_at ? new Date(ev.created_at).getTime() : Date.now(),
        status: ev.status || 'active'
      }));
      safeSet(localStorage, 'stagetimer_v63_registry', JSON.stringify(legacy));
    } catch (_) {}
  }

  async function listMyEvents() {
    const sb = getClient();
    const sess = await getSessionState();
    if (!sess.authenticated) return [];
    if (!sb || sess.offline) {
      return getCachedEvents();
    }

    try {
      const [{ data: events, error: evErr }, { data: members }] = await Promise.all([
        sb.from('events').select('*').order('created_at', { ascending: false }),
        sb.from('event_members').select('id, event_id, email, user_id, display_name, role, department')
      ]);
      if (evErr) throw evErr;
      return enrichEventsWithRoles(events || [], members || [], sess.profile);
    } catch (err) {
      console.warn('[ShowFlowCloud] Falha ao listar eventos (usando cache):', err);
      return getCachedEvents();
    }
  }

  async function createEvent({ title, eventType = 'concert', stagesCount = 1, stageName = '', ownerEmail = '', regiePin = '' }) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação ao servidor.' };
    const sess = await getSessionState();
    if (!sess.authenticated) return { ok: false, error: 'Faça login para criar um evento.' };

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) return { ok: false, error: 'Introduza o nome do evento.' };

    const count = Math.max(1, Math.min(20, parseInt(stagesCount, 10) || 1));
    const randSuffix = generateRandomHex(4).toUpperCase();
    const baseCode = slugifyCode(cleanTitle, 8) + '_' + randSuffix;
    const namespace = 'SF_' + generateRandomHex(8).toUpperCase();

    const stages = [];
    for (let i = 0; i < count; i++) {
      if (count === 1) {
        stages.push({
          code: baseCode,
          name: String(stageName || '').trim() || cleanTitle
        });
      } else {
        stages.push({
          code: `${baseCode}_P${i + 1}`,
          name: (i === 0 && String(stageName || '').trim()) ? String(stageName).trim() : `Palco ${i + 1}`
        });
      }
    }

    const cleanOwnerEmail = normalizeEmail(ownerEmail);
    const chosenPin = /^\d{4}$/.test(String(regiePin || '').trim())
      ? String(regiePin).trim()
      : generateUniquePin();

    let lastError = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const tryPin = attempt === 0 ? chosenPin : generateUniquePin();
      const payload = {
        code: baseCode,
        namespace,
        title: cleanTitle,
        event_type: eventType === 'theatre' ? 'theatre' : 'concert',
        stages,
        regie_pin: tryPin,
        status: 'active',
        owner_id: sess.isMaster && cleanOwnerEmail && cleanOwnerEmail !== sess.profile.email ? null : sess.user.id,
        owner_email: cleanOwnerEmail || sess.profile.email
      };

      const { data, error } = await sb.from('events').insert(payload).select('*').single();
      if (!error && data) {
        if (cleanOwnerEmail && cleanOwnerEmail !== sess.profile.email) {
          await sb.from('event_members').upsert({
            event_id: data.id,
            email: cleanOwnerEmail,
            role: 'organizer',
            display_name: cleanOwnerEmail.split('@')[0],
            invited_by: sess.user.id
          }, { onConflict: 'event_id,email,role' });
        }
        const events = await listMyEvents();
        const enriched = events.find(e => e.id === data.id) || { ...data, stages, pin: data.regie_pin, eventType: data.event_type, isOrganizer: true, myRoles: sess.isMaster ? ['master', 'organizer'] : ['organizer'] };
        return { ok: true, event: enriched };
      }

      lastError = error;
      if (error && error.code === '23505' && /regie_pin/i.test(error.message || '')) {
        continue; // Retry with a different 4-digit PIN
      }
      break;
    }

    return { ok: false, error: lastError?.message || 'Erro ao criar evento.' };
  }

  async function updateEventStages(eventId, stages) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { data, error } = await sb.from('events').update({ stages }).eq('id', eventId).select('*').single();
    if (error) return { ok: false, error: error.message };
    await listMyEvents();
    return { ok: true, event: data };
  }

  async function updateEventPin(eventId, newPin) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const cleanPin = String(newPin || '').replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) return { ok: false, error: 'O PIN tem de ter 4 dígitos.' };
    const { data, error } = await sb.from('events').update({ regie_pin: cleanPin }).eq('id', eventId).select('*').single();
    if (error) {
      if (error.code === '23505') return { ok: false, error: 'Esse PIN já está a ser usado noutro evento ativo.' };
      return { ok: false, error: error.message };
    }
    await listMyEvents();
    return { ok: true, event: data };
  }

  async function endEvent(eventId) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { data, error } = await sb.rpc('end_event_and_unpair', { p_event_id: eventId });
    if (error) return { ok: false, error: error.message };
    if (!data || !data.ok) return { ok: false, error: data?.error || 'Erro ao encerrar evento.' };
    await listMyEvents();
    return data;
  }

  async function reopenEvent(eventId) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { data, error } = await sb.rpc('reopen_event', { p_event_id: eventId });
    if (error) return { ok: false, error: error.message };
    if (!data || !data.ok) return { ok: false, error: data?.error || 'Erro ao reabrir evento.' };
    await listMyEvents();
    return data;
  }

  async function deleteEvent(eventId) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    // End first to collect and revoke any paired TVs
    let unpairedDevices = [];
    try {
      const endRes = await sb.rpc('end_event_and_unpair', { p_event_id: eventId });
      if (endRes?.data?.unpaired_devices) unpairedDevices = endRes.data.unpaired_devices;
    } catch (_) {}
    const { error } = await sb.from('events').delete().eq('id', eventId);
    if (error) return { ok: false, error: error.message };
    await listMyEvents();
    return { ok: true, unpaired_devices: unpairedDevices };
  }

  // ─── Team Members API ────────────────────────────────────────────────

  async function listEventMembers(eventId) {
    const sb = getClient();
    if (!sb || !eventId) return [];
    const { data, error } = await sb
      .from('event_members')
      .select('id, event_id, email, user_id, display_name, role, department, created_at')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true });
    if (error) return [];
    return data || [];
  }

  async function addEventMember(eventId, { email, role, displayName = '', department = '' }) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { ok: false, error: 'Introduza um email válido.' };
    }
    const sess = await getSessionState();
    const { data, error } = await sb
      .from('event_members')
      .insert({
        event_id: eventId,
        email: cleanEmail,
        role,
        display_name: String(displayName || '').trim(),
        department: String(department || '').trim(),
        invited_by: sess.user?.id || null
      })
      .select('*')
      .single();
    if (error) {
      if (error.code === '23505') return { ok: false, error: 'Este email já tem esse papel neste evento.' };
      return { ok: false, error: error.message || 'Erro ao adicionar membro.' };
    }
    return { ok: true, member: data };
  }

  async function removeEventMember(memberId) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { error } = await sb.from('event_members').delete().eq('id', memberId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  // ─── Régies 4-digit PIN API ──────────────────────────────────────────

  async function verifyRegiePin(pin) {
    const sb = getClient();
    const cleanPin = String(pin || '').replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      return { valid: false, error: 'Introduza os 4 dígitos do código de Régies.' };
    }
    if (!sb) return { valid: false, error: 'Sem ligação ao servidor.' };

    const { data, error } = await sb.rpc('verify_regie_pin', { p_pin: cleanPin });
    if (error) return { valid: false, error: 'Erro ao validar código. Tente novamente.' };
    if (!data || !data.valid) {
      return { valid: false, error: data?.error || 'Código de Régies inválido ou evento encerrado.' };
    }

    const stages = Array.isArray(data.stages) && data.stages.length > 0
      ? data.stages
      : [{ code: data.code, name: data.title || 'Palco Principal' }];
    const firstStage = String(stages[0].code || data.code).toUpperCase();

    const pinContext = {
      event_id: data.event_id,
      code: data.code,
      title: data.title,
      event_type: data.event_type || 'concert',
      namespace: data.namespace,
      stages,
      grantedAt: Date.now()
    };

    safeSet(localStorage, REGIE_PIN_EVENT_KEY, JSON.stringify(pinContext));
    safeSet(sessionStorage, REGIE_PIN_EVENT_KEY, JSON.stringify(pinContext));
    safeSet(localStorage, 'stagetimer_regies_unlocked', 'true');
    safeSet(sessionStorage, 'stagetimer_regies_unlocked', 'true');
    applyEventContext({
      id: data.event_id,
      code: data.code,
      title: data.title,
      event_type: data.event_type || 'concert',
      namespace: data.namespace,
      stages
    }, firstStage, { isPinOnly: true });

    return { valid: true, ...pinContext, firstStage };
  }

  function getRegiePinEvent() {
    try {
      const raw = safeGet(sessionStorage, REGIE_PIN_EVENT_KEY) || safeGet(localStorage, REGIE_PIN_EVENT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  // ─── TV Pairing API ──────────────────────────────────────────────────

  function getOrCreateTvCredentials() {
    let deviceUuid = safeGet(localStorage, 'stagetimer_device_uuid') || safeGet(sessionStorage, 'stagetimer_screen_uuid');
    if (!deviceUuid) {
      deviceUuid = 'tv_' + generateRandomHex(10);
    }
    safeSet(localStorage, 'stagetimer_device_uuid', deviceUuid);
    safeSet(sessionStorage, 'stagetimer_screen_uuid', deviceUuid);

    let tvToken = safeGet(localStorage, TV_TOKEN_KEY);
    if (!tvToken || tvToken.length < 16) {
      tvToken = generateRandomHex(32);
      safeSet(localStorage, TV_TOKEN_KEY, tvToken);
    }
    return { deviceUuid, tvToken };
  }

  function detectDeviceOS() {
    const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '';
    if (/SmartTV|SMART-TV|Tizen|Web0S|webOS|BRAVIA|AFT|Roku|Chromecast|CrKey|Android TV/i.test(ua)) return 'Smart TV';
    if (/Watch|AppleWatch|watchOS/i.test(ua)) return 'Apple Watch';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mac/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'PC Windows';
    if (/Linux/i.test(ua)) return 'Linux';
    return 'Ecrã Dedicado';
  }

  async function registerTvPairing(deviceOs = '', forceNew = false) {
    const sb = getClient();
    if (!sb) return { status: 'error', error: 'Sem ligação ao servidor.' };
    const { deviceUuid, tvToken } = getOrCreateTvCredentials();
    const { data, error } = await sb.rpc('register_tv_pairing', {
      p_device_uuid: deviceUuid,
      p_device_token: tvToken,
      p_device_os: deviceOs || detectDeviceOS(),
      p_force_new: Boolean(forceNew)
    });
    if (error) return { status: 'error', error: error.message || 'Erro ao registar ecrã.' };
    if (data && data.pairing_code) safeSet(localStorage, TV_CODE_KEY, data.pairing_code);
    return data || { status: 'error' };
  }

  async function checkTvPairing() {
    const sb = getClient();
    if (!sb) return { status: 'offline' };
    const { deviceUuid, tvToken } = getOrCreateTvCredentials();
    try {
      const { data, error } = await sb.rpc('check_tv_pairing', {
        p_device_uuid: deviceUuid,
        p_device_token: tvToken
      });
      if (error) return { status: 'offline' };
      return data || { status: 'revoked' };
    } catch (_) {
      return { status: 'offline' };
    }
  }

  async function claimTvPairing({ code, eventId, stageCode, viewMode, deviceName = '', stationExtra = '' }) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { data, error } = await sb.rpc('claim_tv_pairing', {
      p_pairing_code: String(code || '').replace(/\D/g, ''),
      p_event_id: eventId,
      p_stage_code: String(stageCode || '').toUpperCase().trim(),
      p_view_mode: String(viewMode || 'viewer').toLowerCase().trim(),
      p_device_name: String(deviceName || '').trim(),
      p_station_extra: String(stationExtra || '').trim()
    });
    if (error) return { ok: false, error: error.message || 'Erro ao vincular TV.' };
    return data || { ok: false, error: 'Falha ao vincular TV.' };
  }

  async function updateTvPairing({ deviceUuid, eventId, stageCode, viewMode, deviceName = null, stationExtra = '' }) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { data, error } = await sb.rpc('update_tv_pairing', {
      p_device_uuid: deviceUuid,
      p_event_id: eventId,
      p_stage_code: String(stageCode || '').toUpperCase().trim(),
      p_view_mode: String(viewMode || 'viewer').toLowerCase().trim(),
      p_device_name: deviceName,
      p_station_extra: String(stationExtra || '').trim()
    });
    if (error) return { ok: false, error: error.message };
    return data || { ok: false };
  }

  async function revokeTvPairing(deviceUuid) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Sem ligação.' };
    const { data, error } = await sb.rpc('revoke_tv_pairing', {
      p_device_uuid: deviceUuid
    });
    if (error) return { ok: false, error: error.message };
    return data || { ok: false };
  }

  async function listEventPairedDevices(eventId = null) {
    const sb = getClient();
    if (!sb) return [];
    let q = sb
      .from('device_pairings')
      .select('id, device_uuid, pairing_code, status, device_name, device_os, event_id, stage_code, view_mode, station_extra, paired_at, updated_at')
      .eq('status', 'paired')
      .order('paired_at', { ascending: false });
    if (eventId) q = q.eq('event_id', eventId);
    const { data, error } = await q;
    if (error) return [];
    return data || [];
  }

  function buildTargetUrlForPairing(pairing) {
    const mode = String(pairing.view_mode || 'viewer').toLowerCase();
    const room = encodeURIComponent(String(pairing.stage_code || pairing.event_code || 'PALCO1').toUpperCase());
    const org = pairing.namespace ? `&org=${encodeURIComponent(pairing.namespace)}` : '';
    const extra = String(pairing.station_extra || '').trim();

    if (mode === 'cue-station') {
      const dept = encodeURIComponent(extra || 'Som');
      return `cue-station.html?room=${room}${org}&dept=${dept}`;
    }
    if (mode === 'regies') {
      const station = (extra === 'stage' || extra === 'foh') ? extra : 'foh';
      return `regies.html?room=${room}${org}&station=${station}`;
    }
    if (mode === 'lineup') return `lineup.html?room=${room}${org}`;
    if (mode === 'dc') return `dc.html?room=${room}${org}`;
    if (mode === 'watch') return `watch.html?room=${room}${org}`;
    return `viewer.html?room=${room}${org}`;
  }

  function applyTvPairingLocally(pairing) {
    if (!pairing) return '';
    const stageCode = String(pairing.stage_code || pairing.event_code || 'PALCO1').toUpperCase();
    const ns = String(pairing.namespace || '').toUpperCase();

    safeSet(localStorage, TV_PAIRED_KEY, '1');
    safeSet(localStorage, TV_NAME_KEY, pairing.device_name || 'TV ShowFlow');
    safeSet(localStorage, TV_CODE_KEY, pairing.pairing_code || '');
    safeSet(localStorage, TV_EVENT_ID_KEY, pairing.event_id || '');
    safeSet(localStorage, TV_VIEW_MODE_KEY, pairing.view_mode || 'viewer');
    safeSet(localStorage, TV_STAGE_CODE_KEY, stageCode);
    safeSet(localStorage, TV_EXTRA_KEY, pairing.station_extra || '');

    if (pairing.view_mode === 'cue-station' && pairing.station_extra) {
      safeSet(localStorage, 'stagetimer_cue_dept', pairing.station_extra);
    }
    if (pairing.view_mode === 'regies' && (pairing.station_extra === 'foh' || pairing.station_extra === 'stage')) {
      safeSet(localStorage, 'stagetimer_regie_station', pairing.station_extra);
    }

    safeSet(localStorage, ACTIVE_EVENT_ID_KEY, pairing.event_id || '');
    safeSet(localStorage, 'stagetimer_org_namespace', ns);
    safeSet(localStorage, 'stagetimer_org_name', pairing.event_title || pairing.event_code || 'Evento');
    safeSet(localStorage, 'stagetimer_unlocked_event', String(pairing.event_code || stageCode).toUpperCase());
    safeSet(sessionStorage, 'stagetimer_unlocked_event', String(pairing.event_code || stageCode).toUpperCase());
    safeSet(localStorage, 'stagetimer_device_room', stageCode);
    safeSet(localStorage, 'stagetimer_last_room', stageCode);
    safeSet(sessionStorage, 'stagetimer_active_room', stageCode);

    const stages = Array.isArray(pairing.stages) && pairing.stages.length > 0
      ? pairing.stages
      : [{ code: stageCode, name: pairing.event_title || stageCode }];
    syncEventsToLegacyRegistry([{
      id: pairing.event_id,
      code: pairing.event_code || stageCode,
      title: pairing.event_title || pairing.event_code || stageCode,
      event_type: pairing.event_type || 'concert',
      namespace: ns,
      stages,
      status: 'active',
      isOrganizer: false
    }]);

    return buildTargetUrlForPairing(pairing);
  }

  function clearTvPairingLocally() {
    [
      TV_PAIRED_KEY,
      TV_NAME_KEY,
      TV_CODE_KEY,
      TV_EVENT_ID_KEY,
      TV_VIEW_MODE_KEY,
      TV_STAGE_CODE_KEY,
      TV_EXTRA_KEY,
      ACTIVE_EVENT_ID_KEY,
      'stagetimer_org_namespace',
      'stagetimer_org_name',
      'stagetimer_unlocked_event',
      'stagetimer_device_room',
      'stagetimer_last_room',
      'stagetimer_v63_registry'
    ].forEach(k => {
      safeRemove(localStorage, k);
      safeRemove(sessionStorage, k);
    });
    safeRemove(sessionStorage, 'stagetimer_active_room');
  }

  function isTvPaired() {
    return safeGet(localStorage, TV_PAIRED_KEY) === '1';
  }

  // ─── Bridge to local-sync.js ─────────────────────────────────────────

  function applyEventContext(ev, stageCode = null, { isPinOnly = false } = {}) {
    if (!ev) return;
    const stages = Array.isArray(ev.stages) && ev.stages.length > 0
      ? ev.stages
      : [{ code: ev.code, name: ev.title || 'Palco Principal' }];
    const targetRoom = String(stageCode || stages[0].code || ev.code || 'PALCO1').toUpperCase();
    const ns = String(ev.namespace || '').toUpperCase();

    safeSet(localStorage, ACTIVE_EVENT_ID_KEY, ev.id || '');
    safeSet(localStorage, 'stagetimer_org_namespace', ns);
    safeSet(localStorage, 'stagetimer_org_name', ev.title || ev.code || 'ShowFlow');
    safeSet(localStorage, 'stagetimer_unlocked_event', String(ev.code || targetRoom).toUpperCase());
    safeSet(sessionStorage, 'stagetimer_unlocked_event', String(ev.code || targetRoom).toUpperCase());
    safeSet(localStorage, 'stagetimer_device_room', targetRoom);
    safeSet(localStorage, 'stagetimer_last_room', targetRoom);
    safeSet(sessionStorage, 'stagetimer_active_room', targetRoom);

    if (isPinOnly) {
      safeSet(localStorage, 'stagetimer_v63_registry', JSON.stringify([{
        code: String(ev.code).toUpperCase(),
        title: ev.title || ev.code,
        eventType: ev.event_type || ev.eventType || 'concert',
        pin: '',
        namespace: ns,
        eventId: ev.id || '',
        stagesCount: stages.length,
        stages,
        createdAt: Date.now(),
        status: 'active'
      }]));
    } else if (ev.myDisplayName) {
      safeSet(localStorage, 'stagetimer_regie_tech_name', ev.myDisplayName);
    }
    if (ev.myDepartment) {
      safeSet(localStorage, 'stagetimer_cue_dept', ev.myDepartment);
    }
  }

  function getRolesForRoom(roomCode) {
    const profile = getCachedProfile();
    if (profile && (profile.is_master || isMasterEmail(profile.email))) {
      return { isMaster: true, isOrganizer: true, roles: ['master', 'organizer'] };
    }
    const cleanRoom = String(roomCode || safeGet(sessionStorage, 'stagetimer_active_room') || safeGet(localStorage, 'stagetimer_device_room') || '').toUpperCase().trim();
    const map = getCachedRolesMap();
    if (cleanRoom && map[cleanRoom]) return map[cleanRoom];
    const unlockedCode = String(safeGet(sessionStorage, 'stagetimer_unlocked_event') || safeGet(localStorage, 'stagetimer_unlocked_event') || '').toUpperCase().trim();
    if (unlockedCode && map[unlockedCode]) return map[unlockedCode];
    return { isMaster: false, isOrganizer: false, roles: [] };
  }

  window.ShowFlowCloud = {
    SUPABASE_URL,
    MASTER_EMAIL,
    getClient,
    isMasterEmail,
    normalizeEmail,
    generateUniquePin,
    getCachedProfile,
    getCachedEvents,
    getCachedRolesMap,
    getRolesForRoom,
    // Auth
    getSessionState,
    signInWithGoogle,
    consumeOAuthErrorFromUrl,
    onAuthStateChange,
    signInWithPassword,
    signUp,
    sendEmailOtp,
    verifyEmailOtp,
    signOut,
    clearUserSessionLocally,
    // Events
    listMyEvents,
    createEvent,
    updateEventStages,
    updateEventPin,
    endEvent,
    reopenEvent,
    deleteEvent,
    applyEventContext,
    // Members
    listEventMembers,
    addEventMember,
    removeEventMember,
    // Régies PIN
    verifyRegiePin,
    getRegiePinEvent,
    // TV Pairing
    getOrCreateTvCredentials,
    detectDeviceOS,
    registerTvPairing,
    checkTvPairing,
    claimTvPairing,
    updateTvPairing,
    revokeTvPairing,
    listEventPairedDevices,
    buildTargetUrlForPairing,
    applyTvPairingLocally,
    clearTvPairingLocally,
    isTvPaired
  };
})();
