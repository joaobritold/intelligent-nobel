/**
 * ShowFlow — Access Control & Email Auth Guard (v2.34)
 * - Global Master: joaobrito.ld@gmail.com (sees all events across all organizers)
 * - Organizer: sees and manages everything in their own event(s)
 * - Controller / Operator / DC / Tech: email-authenticated per event
 * - Régies (FOH / Palco): email-authenticated, paired TV, OR 4-digit event PIN
 * - TVs / Dedicated PCs: paired via QR code + 6-digit code (validated by tv-guard.js)
 */
(function () {
  const pathname = typeof location !== 'undefined' ? location.pathname.toLowerCase() : '';
  const searchParams = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

  const isMasterPage = pathname.includes('master');
  const isControllerPage = pathname.includes('controller');
  const isOperatorPage = pathname.includes('operator');
  const isRegiesPage = pathname.includes('regies');
  const isDcPage = pathname.includes('dc.html') || pathname.endsWith('/dc');
  const isCueStationPage = pathname.includes('cue-station') || pathname.includes('cuestation');
  const isPairPage = pathname.includes('pair.html') || pathname.endsWith('/pair');
  const isIndexPage = pathname.includes('index.html') || pathname === '/' || pathname.endsWith('/');

  const urlStation = (searchParams.get('station') || '').toLowerCase().trim();
  const savedStation = (() => {
    try { return (localStorage.getItem('stagetimer_regie_station') || '').toLowerCase().trim(); } catch (_) { return ''; }
  })();
  const isRegiesTechMode = isRegiesPage && ((urlStation || savedStation) === 'tech' || urlStation === 'tecnico' || urlStation === 'técnico');

  const isProtectedPage =
    !isPairPage &&
    !isIndexPage &&
    (isMasterPage || isControllerPage || isOperatorPage || isRegiesPage || isDcPage || isCueStationPage);

  function safeGet(store, k) {
    try { return store.getItem(k); } catch (_) { return null; }
  }

  function getCachedProfile() {
    if (window.ShowFlowCloud && typeof window.ShowFlowCloud.getCachedProfile === 'function') {
      return window.ShowFlowCloud.getCachedProfile();
    }
    try {
      const raw = safeGet(localStorage, 'stagetimer_sf_profile_cache');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function isGlobalMaster() {
    const p = getCachedProfile();
    if (!p) return false;
    const email = String(p.email || '').trim().toLowerCase();
    const masterEmail = (window.ShowFlowCloud && window.ShowFlowCloud.MASTER_EMAIL) || 'joaobrito.ld@gmail.com';
    return Boolean(p.is_master) || email === masterEmail;
  }

  function getCurrentRoomCode() {
    return String(
      searchParams.get('room') ||
      safeGet(sessionStorage, 'stagetimer_active_room') ||
      safeGet(localStorage, 'stagetimer_device_room') ||
      safeGet(localStorage, 'stagetimer_last_room') ||
      ''
    ).toUpperCase().trim();
  }

  function getRolesInfo(roomCode) {
    if (window.ShowFlowCloud && typeof window.ShowFlowCloud.getRolesForRoom === 'function') {
      return window.ShowFlowCloud.getRolesForRoom(roomCode);
    }
    const p = getCachedProfile();
    if (p && (p.is_master || String(p.email || '').toLowerCase() === 'joaobrito.ld@gmail.com')) {
      return { isMaster: true, isOrganizer: true, roles: ['master', 'organizer'] };
    }
    return { isMaster: false, isOrganizer: Boolean(p && p.has_organizer_event), roles: [] };
  }

  function isOrganizerForCurrentRoom() {
    if (isGlobalMaster()) return true;
    const p = getCachedProfile();
    if (!p) return false;
    const room = getCurrentRoomCode();
    const info = getRolesInfo(room);
    if (info && info.isOrganizer) return true;
    // On master.html allow anyone who organizes at least one event
    if (isMasterPage && p.has_organizer_event) return true;
    return false;
  }

  function isTvPairedForCurrentPage() {
    if (safeGet(localStorage, 'stagetimer_tv_paired') !== '1') return false;
    const pairedMode = String(safeGet(localStorage, 'stagetimer_tv_view_mode') || '').toLowerCase();
    if (isDcPage) return pairedMode === 'dc';
    if (isCueStationPage) return pairedMode === 'cue-station';
    if (isRegiesPage) return pairedMode === 'regies' && !isRegiesTechMode;
    return true;
  }

  function hasValidRegiePinSession() {
    try {
      const raw = safeGet(sessionStorage, 'stagetimer_regie_pin_event') || safeGet(localStorage, 'stagetimer_regie_pin_event');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.event_id && parsed.namespace);
    } catch (_) {
      return false;
    }
  }

  function isUserAuthorizedForCurrentPage() {
    const p = getCachedProfile();
    const room = getCurrentRoomCode();
    const info = getRolesInfo(room);
    const roles = new Set(Array.isArray(info?.roles) ? info.roles : []);

    if (isGlobalMaster()) return true;

    if (isMasterPage) {
      return Boolean(p && (p.has_organizer_event || info?.isOrganizer));
    }
    if (isControllerPage) {
      return Boolean(p && (info?.isOrganizer || roles.has('controller')));
    }
    if (isOperatorPage) {
      return Boolean(p && (info?.isOrganizer || roles.has('controller') || roles.has('operator')));
    }
    if (isDcPage) {
      return isTvPairedForCurrentPage() || Boolean(p && (info?.isOrganizer || roles.has('dc')));
    }
    if (isCueStationPage) {
      return isTvPairedForCurrentPage() || Boolean(p && (info?.isOrganizer || roles.has('dc') || roles.has('tech')));
    }
    if (isRegiesPage) {
      if (isRegiesTechMode) {
        return Boolean(p && (info?.isOrganizer || roles.has('tech') || roles.has('operator') || roles.has('controller')));
      }
      if (isTvPairedForCurrentPage() || hasValidRegiePinSession()) return true;
      return Boolean(p && (info?.isOrganizer || roles.has('tech') || roles.has('operator') || roles.has('controller') || roles.has('dc')));
    }
    return true;
  }

  function isOperatorSessionActive() {
    const p = getCachedProfile();
    if (!p) return false;
    if (isGlobalMaster()) return true;
    const info = getRolesInfo(getCurrentRoomCode());
    const roles = new Set(Array.isArray(info?.roles) ? info.roles : []);
    return Boolean(info?.isOrganizer || roles.has('controller') || roles.has('operator'));
  }

  function isRegiesSessionActive() {
    if (hasValidRegiePinSession() || isTvPairedForCurrentPage()) return true;
    return Boolean(getCachedProfile());
  }

  async function verifyPassword() {
    return {
      ok: false,
      isMaster: false,
      role: null,
      error: 'A autenticação agora é feita através do seu email na página inicial.'
    };
  }

  function logout() {
    if (window.ShowFlowCloud && typeof window.ShowFlowCloud.signOut === 'function') {
      window.ShowFlowCloud.signOut();
    }
  }

  // Backward-compatible globals
  window.isStageTimerGlobalMaster = isGlobalMaster;
  window.isStageTimerOrganizer = isOrganizerForCurrentRoom;
  window.isStageTimerMaster = function () {
    return isGlobalMaster() || isOrganizerForCurrentRoom();
  };
  window.StageTimerAuth = {
    verifyPassword,
    isMaster: window.isStageTimerMaster,
    isGlobalMaster,
    isOrganizer: isOrganizerForCurrentRoom,
    isUnlocked: isOperatorSessionActive,
    isRegiesUnlocked: isRegiesSessionActive,
    isAuthorized: isUserAuthorizedForCurrentPage,
    logout
  };

  if (!isProtectedPage) {
    return;
  }

  let overlayMounted = false;

  function injectStyles() {
    if (document.getElementById('st-auth-styles')) return;
    const style = document.createElement('style');
    style.id = 'st-auth-styles';
    style.textContent = `
      #st-auth-overlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: #09090b;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        font-family: var(--font-sans, 'Inter', -apple-system, BlinkMacSystemFont, sans-serif);
      }
      .st-auth-card {
        background: #111114;
        border: 1px solid #36363e;
        border-radius: 8px;
        padding: 26px 22px;
        width: 100%;
        max-width: 390px;
        text-align: center;
      }
      .st-auth-title {
        font-size: 1.2rem;
        font-weight: 700;
        color: #f4f4f5;
        margin: 10px 0 6px;
      }
      .st-auth-sub {
        font-size: 0.84rem;
        color: #a1a1aa;
        margin-bottom: 18px;
        line-height: 1.45;
      }
      .st-auth-input {
        width: 100%;
        padding: 11px 14px;
        font-size: 16px !important;
        border-radius: 4px;
        border: 1px solid #3f3f46;
        background: #09090b;
        color: #fff;
        text-align: center;
        outline: none;
        margin-bottom: 10px;
        box-sizing: border-box;
      }
      .st-auth-input:focus { border-color: #f4f4f5; }
      .st-auth-input.st-pin {
        font-family: var(--font-mono, monospace);
        font-size: 1.8rem !important;
        font-weight: 800;
        letter-spacing: 0.3em;
      }
      .st-auth-btn {
        width: 100%;
        padding: 11px 14px;
        font-size: 0.9rem;
        font-weight: 700;
        border-radius: 4px;
        border: 1px solid #f4f4f5;
        background: #f4f4f5;
        color: #09090b;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 8px;
        box-sizing: border-box;
      }
      .st-auth-btn:disabled { opacity: 0.6; cursor: wait; }
      .st-auth-btn-secondary {
        background: #18181d;
        color: #e4e4e7;
        border-color: #36363e;
      }
      .st-auth-error {
        color: #f87171;
        font-size: 0.8rem;
        font-weight: 600;
        min-height: 1.2em;
        margin: 6px 0 8px;
      }
      .st-auth-tabs {
        display: flex;
        gap: 6px;
        margin-bottom: 14px;
      }
      .st-auth-tab {
        flex: 1;
        padding: 7px 6px;
        font-size: 0.76rem;
        font-weight: 600;
        border: 1px solid #36363e;
        border-radius: 4px;
        background: #09090b;
        color: #a1a1aa;
        cursor: pointer;
      }
      .st-auth-tab.active {
        background: #222229;
        color: #f4f4f5;
        border-color: #52525b;
      }
      .st-auth-google-btn {
        width: 100%;
        height: 42px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        border-radius: 4px;
        border: 1px solid #d4d4d8;
        background: #ffffff;
        color: #111114;
        font-size: 0.9rem;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
        margin-bottom: 10px;
        box-sizing: border-box;
      }
      .st-auth-google-btn:hover { background: #f4f4f5; }
      .st-auth-google-btn:disabled { opacity: 0.6; cursor: wait; }
      .st-auth-divider {
        display: flex;
        align-items: center;
        gap: 10px;
        color: #a1a1aa;
        font-size: 0.7rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin: 2px 0 12px;
      }
      .st-auth-divider::before,
      .st-auth-divider::after {
        content: '';
        flex: 1;
        height: 1px;
        background: #36363e;
      }
    `;
    document.head.appendChild(style);
  }

  function removeLockScreen() {
    const el = document.getElementById('st-auth-overlay');
    if (el) el.remove();
    overlayMounted = false;
  }

  function mountLockScreen() {
    if (overlayMounted || document.getElementById('st-auth-overlay')) return;
    overlayMounted = true;
    injectStyles();

    const p = getCachedProfile();
    const allowRegiePin = isRegiesPage && !isRegiesTechMode;
    const roleTitle = isMasterPage
      ? 'Painel Master / Organizador'
      : isControllerPage
      ? 'Configurador / Programação'
      : isOperatorPage
      ? 'Modo Operador'
      : isDcPage
      ? 'Direção de Cena (DC)'
      : isCueStationPage
      ? 'Posto Técnico'
      : isRegiesTechMode
      ? 'Modo Técnico (Identificação)'
      : 'Modo Régies';

    const roleSub = p
      ? `A conta <strong>${String(p.email).replace(/[<>&"']/g, '')}</strong> não tem permissão para abrir <strong>${roleTitle}</strong> neste evento.`
      : allowRegiePin
      ? 'Introduza o código de 4 dígitos de Régies do evento ou entre com o seu email.'
      : 'Faça login com o email autorizado pelo Organizador para aceder a este ecrã.';

    const overlay = document.createElement('div');
    overlay.id = 'st-auth-overlay';
    overlay.innerHTML = `
      <div class="st-auth-card">
        <img src="icon.svg?v=2.34" alt="ShowFlow" width="44" height="44" style="border-radius: 8px; border: 1px solid #36363e;">
        <div class="st-auth-title">${roleTitle}</div>
        <div class="st-auth-sub">${roleSub}</div>
        ${allowRegiePin ? `
          <form id="st-regie-pin-form">
            <input id="st-regie-pin-input" class="st-auth-input st-pin" type="tel" inputmode="numeric" maxlength="4" pattern="[0-9]*" placeholder="••••" autocomplete="off">
            <button type="submit" class="st-auth-btn" id="st-regie-pin-btn">Entrar em Régies</button>
          </form>
          <div class="st-auth-error" id="st-auth-err"></div>
          <a href="index.html" class="st-auth-btn st-auth-btn-secondary">Entrar com Email</a>
        ` : (!p ? `
          <button type="button" class="st-auth-google-btn" id="st-google-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.49 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.44c-.28 1.48-1.12 2.74-2.38 3.58v2.98h3.85c2.25-2.07 3.58-5.13 3.58-8.77z"/>
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.85-2.98c-1.07.72-2.44 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.28v3.08C3.25 21.3 7.31 24 12 24z"/>
              <path fill="#FBBC05" d="M5.25 14.28A7.21 7.21 0 0 1 4.87 12c0-.79.14-1.56.38-2.28V6.64H1.28A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.28 5.36l3.97-3.08z"/>
              <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0 7.31 0 3.25 2.7 1.28 6.64l3.97 3.08c.95-2.85 3.61-4.97 6.75-4.97z"/>
            </svg>
            <span>Continuar com Google</span>
          </button>
          <div class="st-auth-divider"><span>ou entrar com email</span></div>
          <div class="st-auth-tabs">
            <button type="button" class="st-auth-tab active" data-mode="pwd">Email + Senha</button>
            <button type="button" class="st-auth-tab" data-mode="otp">Código Email</button>
          </div>
          <form id="st-email-auth-form">
            <input id="st-email-input" class="st-auth-input" type="email" placeholder="seu.email@exemplo.com" autocomplete="email" required>
            <input id="st-pwd-input" class="st-auth-input" type="password" placeholder="Palavra-passe" autocomplete="current-password">
            <input id="st-otp-input" class="st-auth-input st-pin" type="tel" inputmode="numeric" maxlength="6" placeholder="000000" style="display: none;">
            <button type="submit" class="st-auth-btn" id="st-email-submit">Entrar</button>
          </form>
          <div class="st-auth-error" id="st-auth-err"></div>
          <a href="index.html" class="st-auth-btn st-auth-btn-secondary">← Voltar ao Início</a>
        ` : `
          <a href="index.html?portal=1" class="st-auth-btn">Escolher Outro Evento</a>
          <button type="button" id="st-switch-account-btn" class="st-auth-btn st-auth-btn-secondary">Trocar de Conta (Sair)</button>
        `)}
      </div>
    `;

    (document.body || document.documentElement).appendChild(overlay);

    const errEl = document.getElementById('st-auth-err');
    const oauthErr = (window.ShowFlowCloud && typeof window.ShowFlowCloud.consumeOAuthErrorFromUrl === 'function')
      ? window.ShowFlowCloud.consumeOAuthErrorFromUrl()
      : '';
    if (oauthErr && errEl) {
      errEl.textContent = oauthErr;
    }

    const googleBtn = document.getElementById('st-google-btn');
    if (googleBtn) {
      googleBtn.addEventListener('click', async () => {
        if (!window.ShowFlowCloud || typeof window.ShowFlowCloud.signInWithGoogle !== 'function') {
          if (errEl) errEl.textContent = 'Serviço de autenticação indisponível.';
          return;
        }
        googleBtn.disabled = true;
        if (errEl) errEl.textContent = '';
        const res = await window.ShowFlowCloud.signInWithGoogle();
        if (!res || !res.ok) {
          googleBtn.disabled = false;
          if (errEl) errEl.textContent = (res && res.error) || 'Erro ao iniciar sessão com Google.';
        }
      });
    }

    const pinForm = document.getElementById('st-regie-pin-form');
    if (pinForm) {
      const pinInput = document.getElementById('st-regie-pin-input');
      const pinBtn = document.getElementById('st-regie-pin-btn');
      if (pinInput) {
        pinInput.addEventListener('input', () => {
          pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 4);
        });
        setTimeout(() => { try { pinInput.focus(); } catch (_) {} }, 50);
      }
      pinForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!window.ShowFlowCloud) {
          if (errEl) errEl.textContent = 'Módulo cloud indisponível.';
          return;
        }
        if (pinBtn) pinBtn.disabled = true;
        if (errEl) errEl.textContent = '';
        const res = await window.ShowFlowCloud.verifyRegiePin(pinInput ? pinInput.value : '');
        if (pinBtn) pinBtn.disabled = false;
        if (res && res.valid) {
          removeLockScreen();
          const targetRoom = encodeURIComponent(res.firstStage || res.code);
          const org = encodeURIComponent(res.namespace || '');
          const st = urlStation === 'stage' ? 'stage' : 'foh';
          window.location.replace(`regies.html?room=${targetRoom}&org=${org}&station=${st}`);
        } else {
          if (errEl) errEl.textContent = res?.error || 'Código inválido.';
        }
      });
    }

    const emailForm = document.getElementById('st-email-auth-form');
    if (emailForm) {
      let mode = 'pwd';
      let otpSent = false;
      const emailIn = document.getElementById('st-email-input');
      const pwdIn = document.getElementById('st-pwd-input');
      const otpIn = document.getElementById('st-otp-input');
      const submitBtn = document.getElementById('st-email-submit');

      overlay.querySelectorAll('.st-auth-tab').forEach(tab => {
        tab.addEventListener('click', () => {
          mode = tab.dataset.mode;
          otpSent = false;
          overlay.querySelectorAll('.st-auth-tab').forEach(t => t.classList.toggle('active', t === tab));
          if (pwdIn) pwdIn.style.display = mode === 'pwd' ? '' : 'none';
          if (otpIn) otpIn.style.display = 'none';
          if (submitBtn) submitBtn.textContent = mode === 'pwd' ? 'Entrar' : 'Enviar Código';
          if (errEl) errEl.textContent = '';
        });
      });

      emailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!window.ShowFlowCloud) {
          if (errEl) errEl.textContent = 'Serviço de autenticação indisponível.';
          return;
        }
        const email = (emailIn?.value || '').trim();
        if (!email) return;
        if (submitBtn) submitBtn.disabled = true;
        if (errEl) errEl.textContent = '';

        try {
          if (mode === 'pwd') {
            const res = await window.ShowFlowCloud.signInWithPassword(email, pwdIn?.value || '');
            if (!res.ok) {
              if (errEl) errEl.textContent = res.error || 'Erro ao entrar.';
              return;
            }
          } else {
            if (!otpSent) {
              const res = await window.ShowFlowCloud.sendEmailOtp(email);
              if (!res.ok) {
                if (errEl) errEl.textContent = res.error || 'Erro ao enviar código.';
                return;
              }
              otpSent = true;
              if (otpIn) { otpIn.style.display = ''; otpIn.focus(); }
              if (submitBtn) submitBtn.textContent = 'Validar Código';
              if (errEl) {
                errEl.style.color = '#4ade80';
                errEl.textContent = 'Código enviado! Verifique a sua caixa de entrada.';
              }
              return;
            }
            const res = await window.ShowFlowCloud.verifyEmailOtp(email, otpIn?.value || '');
            if (!res.ok) {
              if (errEl) {
                errEl.style.color = '#f87171';
                errEl.textContent = res.error || 'Código inválido.';
              }
              return;
            }
          }

          await window.ShowFlowCloud.listMyEvents();
          if (isUserAuthorizedForCurrentPage()) {
            removeLockScreen();
            window.location.reload();
          } else {
            removeLockScreen();
            mountLockScreen();
          }
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    const switchBtn = document.getElementById('st-switch-account-btn');
    if (switchBtn) {
      switchBtn.addEventListener('click', async () => {
        if (window.ShowFlowCloud) await window.ShowFlowCloud.signOut();
        window.location.replace('index.html');
      });
    }
  }

  // Initial synchronous check
  if (!isUserAuthorizedForCurrentPage()) {
    if (document.body) {
      mountLockScreen();
    } else {
      document.addEventListener('DOMContentLoaded', mountLockScreen);
    }
  }

  // Background re-verification against live Supabase session when online
  if (window.ShowFlowCloud && typeof window.ShowFlowCloud.getSessionState === 'function') {
    const checkLive = async () => {
      try {
        if (isTvPairedForCurrentPage()) return;
        if (isRegiesPage && !isRegiesTechMode && hasValidRegiePinSession()) return;
        const sess = await window.ShowFlowCloud.getSessionState();
        if (sess.authenticated && !sess.offline) {
          await window.ShowFlowCloud.listMyEvents();
          if (isUserAuthorizedForCurrentPage()) {
            removeLockScreen();
          } else {
            mountLockScreen();
          }
        } else if (!sess.authenticated && !sess.offline) {
          if (!isUserAuthorizedForCurrentPage()) {
            mountLockScreen();
          }
        }
      } catch (_) {}
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', checkLive);
    } else {
      checkLive();
    }
  }
})();
