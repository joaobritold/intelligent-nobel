/**
 * StageTimer Super Régie — Master Control Panel Logic (v12)
 * Dispositivos Remotos, Gestão Central de Palcos & Multiview
 * Rock-solid in-place DOM rendering (zero reflow trembling, stable device ordering)
 */

(function () {
  const masterClient = new StageTimerClient({
    role: 'master',
    room: 'PALCO1'
  });

  const $liveClock = document.getElementById('master-live-clock');
  const $kpiDevices = document.getElementById('kpi-devices-count');
  const $kpiEvents = document.getElementById('kpi-events-count');
  const $kpiRunning = document.getElementById('kpi-running-count');
  const $kpiCloud = document.getElementById('kpi-cloud-status');

  const $devicesList = document.getElementById('master-devices-list');
  const $eventsList = document.getElementById('master-events-list');
  const $multiviewGrid = document.getElementById('master-multiview-grid');

  const $newStageInput = document.getElementById('master-new-stage-input');
  const $createStageBtn = document.getElementById('master-create-stage-btn');
  const $wipeAllBtn = document.getElementById('master-wipe-all-btn');

  const $cmdAllViewer = document.getElementById('cmd-all-viewer');
  const $cmdAllLineup = document.getElementById('cmd-all-lineup');
  const $cmdAllRegies = document.getElementById('cmd-all-regies');
  const $cmdAllReload = document.getElementById('cmd-all-reload');
  const $cmdClearOffline = document.getElementById('cmd-clear-offline');

  // Multi-room state store
  const stagesStateMap = new Map();

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  function formatTime(ms) {
    return StageTimerClient.formatTime(ms);
  }

  // ─── Master Toast Notifications ─────────────────────────────────────
  const $masterToast = document.getElementById('master-toast');
  let masterToastTimeout = null;
  function showToast(msg, type = 'success') {
    if (!$masterToast) return;
    $masterToast.textContent = msg;
    $masterToast.className = `master-toast visible toast-${type}`;
    if (masterToastTimeout) clearTimeout(masterToastTimeout);
    masterToastTimeout = setTimeout(() => {
      $masterToast.classList.remove('visible');
    }, 3500);
  }

  // ─── Apple Watch Link Helper & Modal ────────────────────────────────
  const $watchModal = document.getElementById('master-watch-modal');
  const $watchModalTitle = document.getElementById('master-watch-modal-title');
  const $watchModalSub = document.getElementById('master-watch-modal-sub');
  const $watchModalUrl = document.getElementById('master-watch-modal-url');
  const $watchModalQr = document.getElementById('master-watch-modal-qr');
  const $watchModalOpenLink = document.getElementById('master-watch-modal-open-link');
  const $watchModalCopyBtn = document.getElementById('master-watch-modal-copy-btn');
  const $watchModalClose = document.getElementById('master-watch-modal-close');
  const $watchModalDoneBtn = document.getElementById('master-watch-modal-done-btn');
  const $topCopyWatchBtn = document.getElementById('master-top-copy-watch-btn');

  function getWatchFullUrl(roomCode) {
    const clean = (roomCode || 'PALCO1').toUpperCase().trim();
    return new URL(`watch.html?room=${encodeURIComponent(clean)}`, window.location.href).href;
  }

  function openWatchModal(roomCode, stageTitle, url) {
    if (!$watchModal) return;
    if ($watchModalTitle) $watchModalTitle.textContent = `Link do Apple Watch — ${stageTitle || roomCode}`;
    if ($watchModalSub) $watchModalSub.textContent = `Palco: ${roomCode}`;
    if ($watchModalUrl) $watchModalUrl.value = url;
    if ($watchModalOpenLink) $watchModalOpenLink.href = url;
    if ($watchModalQr) {
      $watchModalQr.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}`;
      $watchModalQr.onerror = () => { $watchModalQr.style.display = 'none'; };
      $watchModalQr.onload = () => { $watchModalQr.style.display = 'block'; };
    }
    $watchModal.style.display = 'flex';
  }

  function closeWatchModal() {
    if ($watchModal) $watchModal.style.display = 'none';
  }

  if ($watchModalClose) $watchModalClose.addEventListener('click', closeWatchModal);
  if ($watchModalDoneBtn) $watchModalDoneBtn.addEventListener('click', closeWatchModal);
  if ($watchModal) {
    $watchModal.addEventListener('click', (e) => {
      if (e.target === $watchModal) closeWatchModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $watchModal && $watchModal.style.display === 'flex') {
      closeWatchModal();
    }
  });

  if ($watchModalCopyBtn && $watchModalUrl) {
    $watchModalCopyBtn.addEventListener('click', async () => {
      const url = $watchModalUrl.value;
      try {
        await navigator.clipboard.writeText(url);
      } catch (_) {
        $watchModalUrl.select();
        document.execCommand('copy');
      }
      $watchModalCopyBtn.textContent = 'Copiado!';
      showToast('Link do Relógio copiado!', 'success');
      setTimeout(() => {
        $watchModalCopyBtn.innerHTML = '<svg class="st-icon" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> Copiar';
      }, 2000);
    });
  }

  async function copyWatchLink(roomCode, stageTitle, triggerBtn) {
    const url = getWatchFullUrl(roomCode);
    let copied = false;

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      } else {
        throw new Error('Clipboard API indisponível');
      }
    } catch (_) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (err) {
        copied = false;
      }
    }

    if (navigator.vibrate) {
      try { navigator.vibrate(35); } catch (_) {}
    }

    if (triggerBtn) {
      const originalHtml = triggerBtn.innerHTML;
      triggerBtn.classList.add('copied');
      triggerBtn.innerHTML = 'Copiado!';
      setTimeout(() => {
        triggerBtn.classList.remove('copied');
        triggerBtn.innerHTML = originalHtml;
      }, 2500);
    }

    showToast(`Link do Relógio copiado para "${stageTitle || roomCode}"!\nCole no iMessage ou WhatsApp para o Apple Watch.`, 'success');
    openWatchModal(roomCode, stageTitle, url);
  }

  if ($topCopyWatchBtn) {
    $topCopyWatchBtn.addEventListener('click', () => {
      const $sel = document.getElementById('master-event-select');
      const activeCode = $sel?.value || sessionStorage.getItem('stagetimer_active_room') || localStorage.getItem('stagetimer_device_room') || 'PALCO1';
      let targetCode = activeCode;
      let stageTitle = activeCode;
      try {
        const events = masterClient.getEventsList();
        const matchedEv = events.find(e => (e.code || '').toUpperCase() === activeCode.toUpperCase());
        if (matchedEv && Array.isArray(matchedEv.stages) && matchedEv.stages.length > 0) {
          targetCode = matchedEv.stages[0].code || activeCode;
          stageTitle = matchedEv.stages[0].name || matchedEv.title || activeCode;
        }
      } catch (_) {}
      copyWatchLink(targetCode, stageTitle, $topCopyWatchBtn);
    });
  }

  // ─── Live Master Clock ─────────────────────────────────────────────

  function updateMasterClock() {
    if (!$liveClock) return;
    $liveClock.textContent = StageTimerClient.getTrueTimeString();
  }
  setInterval(updateMasterClock, 1000);
  updateMasterClock();

  // ─── Cloud & Peer Status ───────────────────────────────────────────

  function updateMasterSyncStatus() {
    if (!$kpiCloud) return;
    const status = masterClient.getSyncStatus ? masterClient.getSyncStatus() : 'offline';
    if (status === 'hybrid') {
      $kpiCloud.textContent = 'Híbrido (Cloud+LAN)';
      $kpiCloud.style.color = 'var(--green)';
      $kpiCloud.title = 'Sincronização redundante: Cloud MQTT + LAN Hub Local';
    } else if (status === 'local_hub') {
      $kpiCloud.textContent = 'LAN Local (Hub)';
      $kpiCloud.style.color = 'var(--yellow)';
      $kpiCloud.title = 'Sincronização em rede local LAN sem dependência de Internet externa';
    } else if (status === 'cloud') {
      $kpiCloud.textContent = 'Nuvem (Cloud)';
      $kpiCloud.style.color = 'var(--accent)';
      $kpiCloud.title = 'Sincronização via Cloud MQTT (WAN)';
    } else {
      $kpiCloud.textContent = 'Offline';
      $kpiCloud.style.color = 'var(--red)';
      $kpiCloud.title = 'Desligado da rede';
    }
  }

  masterClient.on('connected', () => {
    updateMasterSyncStatus();
  });

  masterClient.on('disconnected', () => {
    updateMasterSyncStatus();
  });

  masterClient.on('local-hub-connected', () => {
    updateMasterSyncStatus();
  });

  masterClient.on('local-hub-disconnected', () => {
    updateMasterSyncStatus();
  });

  // ─── Section 1: Dispositivos Online & Controlo Remoto ──────────────

  function getViewDetails(dev) {
    const path = String(dev.path || '').toLowerCase();
    const role = String(dev.role || '').toLowerCase();
    const viewKey = String(dev.viewKey || '').toLowerCase();
    const label = String(dev.label || '').toLowerCase();

    // 0. Modo Régies (FOH & Palco & Técnico) - Match before generic viewer / palco
    if (viewKey === 'regies' || path.includes('regies') || label.includes('régies') || label.includes('regies')) {
      const regieStation = String(dev.regieStation || '').toLowerCase();
      const isTech = regieStation === 'tech' || label.includes('técnico') || label.includes('tecnico') || path.includes('station=tech');
      const isStage = regieStation === 'stage' || label.includes('palco') || path.includes('station=stage');
      let tName = String(dev.techName || '').trim();
      if (!tName && isTech) {
        const m = String(dev.label || '').match(/t[eé]cnico:\s*([^)]+)/i);
        if (m && m[1]) tName = m[1].trim();
      }
      return {
        key: 'regies',
        name: isTech ? (tName ? `Modo Régies (Técnico: ${tName})` : 'Modo Régies (Técnico)') : (isStage ? 'Modo Régies (Palco)' : 'Modo Régies (FOH)'),
        shortName: isTech ? (tName ? `Técnico (${tName})` : 'Técnico') : (isStage ? 'Palco' : 'FOH'),
        badgeClass: 'view-regies'
      };
    }

    // 0.1 Teatro: Modo Jess (Diretora de Cena)
    if (viewKey === 'dc' || path.includes('dc.html') || label.includes('jess') || label.includes('diretora') || label.includes('mesa dc')) {
      return {
        key: 'dc',
        name: 'Modo Jess (DC)',
        shortName: 'Modo Jess',
        badgeClass: 'view-dc'
      };
    }

    // 0.2 Teatro: Posto Técnico (Cue Station)
    if (viewKey === 'cue-station' || path.includes('cue-station') || path.includes('cuestation') || label.includes('posto técnico') || label.includes('cue station')) {
      return {
        key: 'cue-station',
        name: 'Posto Técnico (Cue Station)',
        shortName: 'Posto Cues',
        badgeClass: 'view-cuestation'
      };
    }

    // 1. Lineup / Modo Lista
    if (viewKey === 'lineup' || path.includes('lineup') || label.includes('lista') || label.includes('backstage')) {
      return {
        key: 'lineup',
        name: 'Modo Lista (Backstage)',
        shortName: 'Lista',
        badgeClass: 'view-lineup'
      };
    }

    // 2. Operador Mobile
    if (viewKey === 'operator' || path.includes('operator') || role === 'operator' || label.includes('operador')) {
      return {
        key: 'operator',
        name: 'Operador Mobile',
        shortName: 'Operador',
        badgeClass: 'view-operator'
      };
    }

    // 3. Modo Palco (Viewer)
    if (viewKey === 'viewer' || path.includes('viewer') || label.includes('palco') || label.includes('telao') || label.includes('telão')) {
      return {
        key: 'viewer',
        name: 'Modo Palco',
        shortName: 'Palco',
        badgeClass: 'view-viewer'
      };
    }

    // 3b. Apple Watch
    if (viewKey === 'watch' || path.includes('watch') || label.includes('watch') || label.includes('Watch')) {
      return {
        key: 'watch',
        name: 'Apple Watch',
        shortName: 'Watch',
        badgeClass: 'view-watch'
      };
    }

    // 4. Configurador
    if (viewKey === 'controller' || path.includes('controller') || label.includes('configurador') || label.includes('controlador')) {
      return {
        key: 'controller',
        name: 'Configurador',
        shortName: 'Configurador',
        badgeClass: 'view-controller'
      };
    }

    // 5. Painel Master
    if (viewKey === 'master' || path.includes('master') || role === 'master' || label.includes('master')) {
      return {
        key: 'master',
        name: 'Painel Master',
        shortName: 'Master',
        badgeClass: 'view-master'
      };
    }

    // 6. Generic role fallbacks
    if (role === 'regies') {
      return {
        key: 'regies',
        name: 'Modo Régies',
        shortName: 'Régies',
        badgeClass: 'view-regies'
      };
    }
    if (role === 'viewer') {
      return {
        key: 'viewer',
        name: 'Modo Palco',
        shortName: 'Palco',
        badgeClass: 'view-viewer'
      };
    }
    if (role === 'controller') {
      return {
        key: 'controller',
        name: 'Configurador',
        shortName: 'Configurador',
        badgeClass: 'view-controller'
      };
    }

    return {
      key: 'index',
      name: 'Início',
      shortName: 'Início',
      badgeClass: 'view-index'
    };
  }

  function getDeviceCleanOS(dev) {
    if (dev.viewKey === 'watch' || String(dev.label).includes('Watch') || dev.os === 'Apple Watch') return 'Apple Watch';
    if (dev.os) return dev.os;
    const raw = String(dev.label || '');
    const m = raw.match(/\(([^)]+)\)/);
    if (m && m[1]) return m[1];
    return 'Dispositivo';
  }

  function buildDeviceRoomOptions(eventsList, currentRoom) {
    const cleanCurrent = String(currentRoom || '').toUpperCase().trim();
    let optionsHtml = '';
    eventsList.forEach(e => {
      const evTitle = e.title || e.code;
      const stages = Array.isArray(e.stages) && e.stages.length > 0 ? e.stages : [{ code: e.code, name: 'Palco Principal' }];
      if (stages.length > 1) {
        optionsHtml += `<optgroup label="${escapeHtml(evTitle)} (${stages.length} Palcos)">`;
        stages.forEach(st => {
          const stCode = (st.code || st.id || '').toUpperCase();
          const isSel = stCode === cleanCurrent;
          optionsHtml += `<option value="${escapeHtml(stCode)}" ${isSel ? 'selected' : ''}>${escapeHtml(evTitle)} • ${escapeHtml(st.name || stCode)} (${escapeHtml(stCode)})</option>`;
        });
        optionsHtml += `</optgroup>`;
      } else {
        const stCode = (stages[0].code || e.code).toUpperCase();
        const isSel = stCode === cleanCurrent;
        optionsHtml += `<option value="${escapeHtml(stCode)}" ${isSel ? 'selected' : ''}>${escapeHtml(evTitle)} (${escapeHtml(stCode)})</option>`;
      }
    });
    return optionsHtml;
  }

  function renderDevicesList(devices = masterClient.getOnlineDevices()) {
    if (!$devicesList) return;
    if ($kpiDevices) $kpiDevices.textContent = devices.length;
    const tabDevBadge = document.getElementById('tab-devices-badge');
    if (tabDevBadge) tabDevBadge.textContent = devices.length;

    if (devices.length === 0) {
      $devicesList.innerHTML = `
        <div class="empty-state-box" style="grid-column: 1 / -1;">
          Nenhum dispositivo detetado neste momento.<br>
          <span style="font-size: 0.8rem; color: var(--text-muted);">
            Abre o StageTimer em qualquer telemóvel, computador ou ecrã de palco para que apareça aqui instantaneamente.
          </span>
        </div>
      `;
      return;
    }

    const emptyBox = $devicesList.querySelector('.empty-state-box');
    if (emptyBox) emptyBox.remove();

    const eventsList = masterClient.getEventsList();
    const now = Date.now();
    const activeUuids = new Set(devices.map(d => d.deviceUuid));

    // Remove any card whose device has disconnected
    const currentCards = Array.from($devicesList.querySelectorAll('[data-device-uuid]'));
    currentCards.forEach(card => {
      const id = card.dataset.deviceUuid;
      if (!activeUuids.has(id)) {
        card.remove();
      }
    });

    // In-place update or append without altering container innerHTML
    devices.forEach((dev) => {
      const isSelf = dev.deviceUuid === masterClient.deviceUuid;
      const secondsAgo = Math.max(0, Math.round((now - (dev.lastSeen || dev.ts || now)) / 1000));
      const seenLabel = secondsAgo <= 2 ? 'Agora mesmo' : `há ${secondsAgo}s`;

      let card = $devicesList.querySelector(`[data-device-uuid="${CSS.escape(dev.deviceUuid)}"]`);

      const viewInfo = getViewDetails(dev);
      const deviceOs = getDeviceCleanOS(dev);

      if (!card) {
        // Create new device card
        card = document.createElement('div');
        card.className = `device-card ${isSelf ? 'self-device' : ''}`;
        card.dataset.deviceUuid = dev.deviceUuid;
        card.dataset.deviceRoom = dev.room || 'PALCO1';

        const roomOptions = buildDeviceRoomOptions(eventsList, dev.room);

        card.innerHTML = `
          <div class="device-header">
            <div class="device-main-info">
              <div class="device-beacon"></div>
              <div>
                <div class="device-name">
                  ${escapeHtml(deviceOs)}
                  ${isSelf ? '<span class="device-self-tag">(Este ecrã)</span>' : ''}
                </div>
                <div class="device-uuid-tag">${escapeHtml(dev.deviceUuid)}</div>
              </div>
            </div>
            <div class="device-seen-badge">
              <span class="device-seen-text">${seenLabel}</span>
            </div>
          </div>

          <!-- Highlighted High-Visibility View Badge -->
          <div class="device-view-status-banner ${viewInfo.badgeClass}">
            <div class="device-view-label-col">
              <span class="device-view-tag-label">VISTA ATUAL DO ECRÃ:</span>
              <strong class="device-view-tag-name">${viewInfo.name}</strong>
            </div>
            <span class="device-view-live-pill">● ONLINE</span>
          </div>

          <div class="device-meta-row">
            <span class="device-room-pill"><svg class="st-icon" viewBox="0 0 24 24"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg> Palco: <strong>${escapeHtml(dev.roomTitle || dev.room || 'PALCO1')}</strong></span>
            <span class="device-os-pill"><svg class="st-icon" viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg> ${escapeHtml(deviceOs)}</span>
          </div>

          <div class="device-actions-toolbar">
            <div class="device-actions-title">
              <span>Mudar Modo do Ecrã:</span>
            </div>
            <div class="device-btn-group">
              <button type="button" class="device-btn ${viewInfo.key === 'viewer' ? 'is-current-view' : ''}" data-cmd="viewer" data-target-uuid="${escapeHtml(dev.deviceUuid)}" data-target-room="${escapeHtml(dev.room || 'PALCO1')}" title="Mudar este ecrã para Modo Palco">
                <svg class="st-icon" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg> Palco ${viewInfo.key === 'viewer' ? '<span class="btn-active-check">Ativo</span>' : ''}
              </button>
              <button type="button" class="device-btn ${viewInfo.key === 'lineup' ? 'is-current-view' : ''}" data-cmd="lineup" data-target-uuid="${escapeHtml(dev.deviceUuid)}" data-target-room="${escapeHtml(dev.room || 'PALCO1')}" title="Mudar este ecrã para Modo Lista Backstage">
                <svg class="st-icon" viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg> Lista ${viewInfo.key === 'lineup' ? '<span class="btn-active-check">Ativo</span>' : ''}
              </button>
              <button type="button" class="device-btn ${viewInfo.key === 'regies' ? 'is-current-view' : ''}" data-cmd="regies" data-target-uuid="${escapeHtml(dev.deviceUuid)}" data-target-room="${escapeHtml(dev.room || 'PALCO1')}" title="Mudar este ecrã para Modo Régies (FOH & Palco)">
                <svg class="st-icon" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect><rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect><line x1="6" y1="6" x2="6.01" y2="6"></line><line x1="6" y1="18" x2="6.01" y2="18"></line></svg> Régies ${viewInfo.key === 'regies' ? '<span class="btn-active-check">Ativo</span>' : ''}
              </button>
              <button type="button" class="device-btn ${viewInfo.key === 'operator' ? 'is-current-view' : ''}" data-cmd="operator" data-target-uuid="${escapeHtml(dev.deviceUuid)}" data-target-room="${escapeHtml(dev.room || 'PALCO1')}" title="Mudar este ecrã para Modo Operador Mobile">
                <svg class="st-icon" viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg> Operador ${viewInfo.key === 'operator' ? '<span class="btn-active-check">Ativo</span>' : ''}
              </button>
              <button type="button" class="device-btn ${viewInfo.key === 'controller' ? 'is-current-view' : ''}" data-cmd="controller" data-target-uuid="${escapeHtml(dev.deviceUuid)}" data-target-room="${escapeHtml(dev.room || 'PALCO1')}" title="Mudar este ecrã para Configurador">
                <svg class="st-icon" viewBox="0 0 24 24"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line></svg> Configurador ${viewInfo.key === 'controller' ? '<span class="btn-active-check">Ativo</span>' : ''}
              </button>
              <button type="button" class="device-btn btn-warning-action" data-cmd="reload" data-target-uuid="${escapeHtml(dev.deviceUuid)}" data-target-room="${escapeHtml(dev.room || 'PALCO1')}" title="Recarregar página no dispositivo">
                <svg class="st-icon" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg> Recarregar Ecrã Remoto
              </button>
            </div>

            <div class="device-room-switcher" style="margin-top: 4px;">
              <span style="font-size: 0.72rem; color: var(--text-secondary); white-space: nowrap;">Palco:</span>
              <select class="device-room-select" data-room-for-device="${escapeHtml(dev.deviceUuid)}">
                ${roomOptions}
              </select>
            </div>

            <div class="device-danger-zone">
              <button type="button" class="device-btn btn-delete-device" data-cmd="delete_device" data-target-uuid="${escapeHtml(dev.deviceUuid)}" title="Eliminar este dispositivo e fechar a sua sessão (logout se for controlador/operador)">
                <svg class="st-icon" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg> Eliminar Dispositivo
              </button>
            </div>
          </div>
        `;

        $devicesList.appendChild(card);
      } else {
        // In-place update of dynamic values only
        card.dataset.deviceRoom = dev.room || 'PALCO1';

        // Update banner
        const bannerEl = card.querySelector('.device-view-status-banner');
        if (bannerEl) {
          bannerEl.className = `device-view-status-banner ${viewInfo.badgeClass}`;
          const nameEl = bannerEl.querySelector('.device-view-tag-name');
          if (nameEl && nameEl.textContent !== viewInfo.name) {
            nameEl.textContent = viewInfo.name;
          }
        }

        // Update button targets & active state
        card.querySelectorAll('[data-cmd]').forEach(b => {
          b.dataset.targetUuid = dev.deviceUuid;
          b.dataset.targetRoom = dev.room || 'PALCO1';
          const cmd = b.dataset.cmd;
          const isCurrent = cmd === viewInfo.key;
          b.classList.toggle('is-current-view', isCurrent);
          const checkEl = b.querySelector('.btn-active-check');
          if (isCurrent && !checkEl && cmd !== 'reload') {
            const check = document.createElement('span');
            check.className = 'btn-active-check';
            check.textContent = 'Ativo';
            b.appendChild(check);
          } else if (!isCurrent && checkEl) {
            checkEl.remove();
          }
        });

        const seenEl = card.querySelector('.device-seen-text');
        if (seenEl && seenEl.textContent.trim() !== seenLabel) seenEl.textContent = seenLabel;

        const roomPill = card.querySelector('.device-room-pill');
        const expectedRoomText = `Palco: ${dev.roomTitle || dev.room || 'PALCO1'}`;
        if (roomPill && roomPill.textContent !== expectedRoomText) {
          roomPill.innerHTML = `<svg class="st-icon" viewBox="0 0 24 24"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg> Palco: <strong>${escapeHtml(dev.roomTitle || dev.room || 'PALCO1')}</strong>`;
        }

        card.dataset.deviceRoom = dev.room || 'PALCO1';

        const select = card.querySelector('.device-room-select');
        if (select && document.activeElement !== select) {
          const freshOptions = buildDeviceRoomOptions(eventsList, dev.room);
          if (select.innerHTML.length !== freshOptions.length) {
            select.innerHTML = freshOptions;
          }
          if (select.value !== dev.room) {
            select.value = dev.room;
          }
        }
      }
    });
  }

  const $masterEventSelect = document.getElementById('master-event-select');

  function renderMasterEventSelector() {
    if (!$masterEventSelect) return;
    const events = masterClient.getEventsList();
    if (events.length === 0) {
      $masterEventSelect.innerHTML = '<option value="">(Nenhum palco criado)</option>';
      return;
    }
    const activeCode = (sessionStorage.getItem('stagetimer_active_room') || localStorage.getItem('stagetimer_device_room') || localStorage.getItem('stagetimer_last_room') || events[0]?.code || '').toUpperCase();

    let optionsHtml = '';
    events.forEach(ev => {
      const evTitle = ev.title || ev.code;
      const stages = Array.isArray(ev.stages) && ev.stages.length > 0 ? ev.stages : [{ code: ev.code, name: 'Palco Principal' }];
      if (stages.length > 1) {
        optionsHtml += `<optgroup label="${escapeHtml(evTitle)} (${stages.length} Palcos)">`;
        stages.forEach(st => {
          const isSel = st.code === activeCode;
          optionsHtml += `<option value="${escapeHtml(st.code)}" ${isSel ? 'selected' : ''}>${escapeHtml(evTitle)} • ${escapeHtml(st.name || st.code)}</option>`;
        });
        optionsHtml += `</optgroup>`;
      } else {
        const stCode = stages[0].code || ev.code;
        const isSel = stCode === activeCode;
        optionsHtml += `<option value="${escapeHtml(stCode)}" ${isSel ? 'selected' : ''}>${escapeHtml(evTitle)}</option>`;
      }
    });

    $masterEventSelect.innerHTML = optionsHtml;
    if (activeCode && $masterEventSelect.value !== activeCode) {
      $masterEventSelect.value = activeCode;
    }
  }

  if ($masterEventSelect) {
    $masterEventSelect.addEventListener('change', () => {
      const chosen = ($masterEventSelect.value || '').trim().toUpperCase();
      if (chosen) {
        try {
          localStorage.setItem('stagetimer_device_room', chosen);
          localStorage.setItem('stagetimer_last_room', chosen);
          sessionStorage.setItem('stagetimer_active_room', chosen);
        } catch (e) {}
        updateMasterNavLinks();
      }
    });
  }

  function updateMasterNavLinks() {
    const events = masterClient.getEventsList();
    const defaultFirstStage = (events[0] && Array.isArray(events[0].stages) && events[0].stages.length > 0 && events[0].stages[0].code) ? events[0].stages[0].code : (events[0]?.code || 'PALCO1');
    const activeCode = (sessionStorage.getItem('stagetimer_active_room') || localStorage.getItem('stagetimer_device_room') || localStorage.getItem('stagetimer_last_room') || defaultFirstStage).toUpperCase();
    const q = `?room=${encodeURIComponent(activeCode)}`;

    const activeEvent = events.find(ev => {
      if ((ev.code || '').toUpperCase() === activeCode) return true;
      if (Array.isArray(ev.stages)) {
        return ev.stages.some(st => (st.code || st.id || '').toUpperCase() === activeCode);
      }
      return false;
    });
    const isTheatre = activeEvent?.eventType === 'theatre';

    document.querySelectorAll('[data-suite]').forEach(el => {
      const suite = el.getAttribute('data-suite');
      if (suite === 'theatre') {
        el.style.display = isTheatre ? '' : 'none';
      } else if (suite === 'concert') {
        el.style.display = isTheatre ? 'none' : '';
      }
    });

    document.querySelectorAll('.master-nav-btn').forEach(btn => {
      const href = btn.getAttribute('href');
      if (href && !href.startsWith('index.html')) {
        const page = href.split('?')[0];
        btn.href = `${page}${q}`;
      }
    });
    renderMasterEventSelector();
  }
  updateMasterNavLinks();

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href*="?room="]');
    if (link) {
      try {
        const u = new URL(link.href, location.href);
        const r = u.searchParams.get('room');
        if (r) {
          localStorage.setItem('stagetimer_device_room', r.toUpperCase());
          localStorage.setItem('stagetimer_last_room', r.toUpperCase());
          sessionStorage.setItem('stagetimer_active_room', r.toUpperCase());
        }
      } catch (_) {}
    }
  });

  masterClient.on('events-list-update', () => {
    updateMasterNavLinks();
  });

  masterClient.on('devices-update', (devices) => {
    renderDevicesList(devices);
  });

  function isMasterAuthorized() {
    if (typeof window.isStageTimerMaster === 'function') {
      return window.isStageTimerMaster();
    }
    return Boolean(window.StageTimerAuth?.isMaster?.());
  }

  // Device card actions delegation
  if ($devicesList) {
    $devicesList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cmd]');
      if (!btn) return;

      if (!isMasterAuthorized()) {
        alert('Acesso negado: É necessária autenticação Master válida para executar este comando.');
        return;
      }

      const card = btn.closest('[data-device-uuid]');
      const uuid = btn.dataset.targetUuid || card?.dataset.deviceUuid;
      const select = card?.querySelector('.device-room-select');
      const devObj = masterClient.globalDevicesMap.get(uuid);
      const room = select?.value || devObj?.room || btn.dataset.targetRoom || card?.dataset.deviceRoom || 'PALCO1';
      const cmd = btn.dataset.cmd;

      if (!uuid) return;

      if (navigator.vibrate) {
        try { navigator.vibrate(35); } catch (e) {}
      }

      if (cmd === 'reload') {
        const originalHtml = btn.innerHTML;
        btn.innerHTML = `${window.stIcon ? window.stIcon('refresh') : ''} A recarregar...`;
        btn.style.filter = 'brightness(1.5)';
        btn.style.borderColor = '#55efc4';
        setTimeout(() => {
          btn.innerHTML = originalHtml;
          btn.style.filter = '';
          btn.style.borderColor = '';
        }, 1200);
        masterClient.sendDeviceCommand(uuid, { action: 'reload' });
        return;
      }

      if (cmd === 'delete_device') {
        const isCurrentSelf = uuid === masterClient.deviceUuid;
        const confirmMsg = isCurrentSelf
          ? 'Tem a certeza que deseja eliminar o seu próprio ecrã? A sua sessão do Painel Master será terminada e perderá todas as credenciais de acesso.'
          : 'Eliminar este dispositivo da rede?\nO dispositivo perderá todas as credenciais de acesso (tokens, eventos e palcos) e terá de preencher tudo de novo na página inicial.';

        if (confirm(confirmMsg)) {
          if (navigator.vibrate) { try { navigator.vibrate(50); } catch (e) {} }
          masterClient.deleteDevice(uuid);
          card?.remove();
          renderDevicesList();
        }
        return;
      }

      // Optimistic instant UI update for view modes:
      // Update global devices map so the active button and banner update immediately!
      const existingDev = masterClient.globalDevicesMap.get(uuid);
      if (existingDev) {
        existingDev.viewKey = cmd;
        existingDev.path = `${cmd}.html`;
        existingDev.room = room;
        masterClient.globalDevicesMap.set(uuid, existingDev);
      }

      // Re-render device cards in-place immediately
      renderDevicesList();

      // Brief glowing effect on the card
      if (card) {
        card.dataset.deviceRoom = room;
        card.style.transition = 'box-shadow 0.3s ease, border-color 0.3s ease';
        card.style.borderColor = '#00b894';
        card.style.boxShadow = '0 0 16px rgba(0, 184, 148, 0.4)';
        setTimeout(() => {
          card.style.borderColor = '';
          card.style.boxShadow = '';
        }, 800);
      }

      if (cmd === 'viewer' || cmd === 'lineup' || cmd === 'regies' || cmd === 'operator' || cmd === 'controller' || cmd === 'dc' || cmd === 'cue-station' || cmd === 'watch') {
        masterClient.sendDeviceCommand(uuid, {
          action: 'navigate',
          url: `${cmd}.html?room=${encodeURIComponent(room)}`,
          room: room
        });
      }
    });

    $devicesList.addEventListener('change', (e) => {
      const select = e.target.closest('[data-room-for-device]');
      if (!select) return;
      const uuid = select.dataset.roomForDevice;
      const targetRoom = (select.value || 'PALCO1').toUpperCase();
      if (uuid && targetRoom) {
        const card = select.closest('[data-device-uuid]');
        if (card) card.dataset.deviceRoom = targetRoom;
        const existingDev = masterClient.globalDevicesMap.get(uuid);
        if (existingDev) {
          existingDev.room = targetRoom;
          masterClient.globalDevicesMap.set(uuid, existingDev);
        }
        renderDevicesList();
        masterClient.sendDeviceCommand(uuid, { action: 'switch_room', room: targetRoom });
        select.style.borderColor = '#55efc4';
        setTimeout(() => { select.style.borderColor = ''; }, 1000);
      }
    });
  }

  // Global Broadcast Buttons
  if ($cmdAllViewer) {
    $cmdAllViewer.addEventListener('click', () => {
      if (!isMasterAuthorized()) {
        alert('Acesso negado: Autenticação Master necessária.');
        return;
      }
      if (confirm('Mudar TODOS os dispositivos online para o Modo Palco?')) {
        if (navigator.vibrate) { try { navigator.vibrate(35); } catch (e) {} }
        masterClient.globalDevicesMap.forEach(dev => {
          dev.viewKey = 'viewer';
          dev.path = 'viewer.html';
        });
        renderDevicesList();
        masterClient.sendDeviceCommand('ALL', { action: 'navigate', url: 'viewer.html' });
        $cmdAllViewer.innerHTML = `${window.stIcon ? window.stIcon('zap') : ''} Enviado a Todos!`;
        setTimeout(() => { $cmdAllViewer.innerHTML = `${window.stIcon ? window.stIcon('tv') : ''} Todos Palco`; }, 1500);
      }
    });
  }

  if ($cmdAllLineup) {
    $cmdAllLineup.addEventListener('click', () => {
      if (!isMasterAuthorized()) {
        alert('Acesso negado: Autenticação Master necessária.');
        return;
      }
      if (confirm('Mudar TODOS os dispositivos online para o Modo Lista?')) {
        if (navigator.vibrate) { try { navigator.vibrate(35); } catch (e) {} }
        masterClient.globalDevicesMap.forEach(dev => {
          dev.viewKey = 'lineup';
          dev.path = 'lineup.html';
        });
        renderDevicesList();
        masterClient.sendDeviceCommand('ALL', { action: 'navigate', url: 'lineup.html' });
        $cmdAllLineup.innerHTML = `${window.stIcon ? window.stIcon('zap') : ''} Enviado a Todos!`;
        setTimeout(() => { $cmdAllLineup.innerHTML = `${window.stIcon ? window.stIcon('list') : ''} Todos Lista`; }, 1500);
      }
    });
  }

  if ($cmdAllRegies) {
    $cmdAllRegies.addEventListener('click', () => {
      if (!isMasterAuthorized()) {
        alert('Acesso negado: Autenticação Master necessária.');
        return;
      }
      if (confirm('Mudar TODOS os dispositivos online para o Modo Régies?')) {
        if (navigator.vibrate) { try { navigator.vibrate(35); } catch (e) {} }
        masterClient.globalDevicesMap.forEach(dev => {
          dev.viewKey = 'regies';
          dev.path = 'regies.html';
        });
        renderDevicesList();
        masterClient.sendDeviceCommand('ALL', { action: 'navigate', url: 'regies.html' });
        $cmdAllRegies.innerHTML = `${window.stIcon ? window.stIcon('zap') : ''} Enviado a Todos!`;
        setTimeout(() => { $cmdAllRegies.innerHTML = `${window.stIcon ? window.stIcon('server') : ''} Todos Régies`; }, 1500);
      }
    });
  }

  if ($cmdAllReload) {
    $cmdAllReload.addEventListener('click', () => {
      if (!isMasterAuthorized()) {
        alert('Acesso negado: Autenticação Master necessária.');
        return;
      }
      if (confirm('Recarregar TODOS os ecrãs e dispositivos remotos agora?')) {
        if (navigator.vibrate) { try { navigator.vibrate(50); } catch (e) {} }
        masterClient.sendDeviceCommand('ALL', { action: 'reload' });
        $cmdAllReload.innerHTML = `${window.stIcon ? window.stIcon('zap') : ''} Recarregar Enviado!`;
        setTimeout(() => { $cmdAllReload.innerHTML = `${window.stIcon ? window.stIcon('refresh') : ''} Recarregar Todos`; }, 1500);
      }
    });
  }

  if ($cmdClearOffline) {
    $cmdClearOffline.addEventListener('click', () => {
      if (!isMasterAuthorized()) {
        alert('Acesso negado: Autenticação Master necessária.');
        return;
      }
      if (confirm('Eliminar todos os dispositivos inativos (sem sinal há mais de 6 horas)?')) {
        if (navigator.vibrate) { try { navigator.vibrate(50); } catch (e) {} }
        masterClient.clearInactiveDevices(6 * 60 * 60 * 1000);
        renderDevicesList();
        $cmdClearOffline.innerHTML = `${window.stIcon ? window.stIcon('zap') : ''} Inativos Limpos!`;
        setTimeout(() => { $cmdClearOffline.innerHTML = `${window.stIcon ? window.stIcon('trash') : ''} Limpar Inativos`; }, 1500);
      }
    });
  }

  // ─── Section 2: Gestão Central de Palcos & Eventos ──────────────────

  let lastEventsManagerSig = '';
  function renderEventsManager() {
    if (!$eventsList) return;
    const events = masterClient.getEventsList();
    if ($kpiEvents) $kpiEvents.textContent = events.length;
    const tabEvBadge = document.getElementById('tab-events-badge');
    if (tabEvBadge) tabEvBadge.textContent = events.length;

    const sig = events.map(ev => {
      const stagesStr = (ev.stages || []).map(s => `${s.code || ''}-${s.name || ''}`).join(',');
      return `${ev.code}:${ev.title}:${ev.timersCount}:${ev.currentDay}:${ev.pin}:${ev.stagesCount}:${stagesStr}`;
    }).join('||');
    if (sig === lastEventsManagerSig && events.length > 0) return;
    lastEventsManagerSig = sig;

    if (events.length === 0) {
      $eventsList.innerHTML = `
        <div class="empty-state-box" style="grid-column: 1 / -1; padding: 32px 16px; text-align: center;">
          <div style="margin-bottom: 8px;">${window.stIcon ? window.stIcon('calendar') : ''}</div>
          <div style="font-weight: 700; color: #fff; font-size: 1rem;">Nenhum evento ativo no momento.</div>
          <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">
            Utilize a barra acima para criar o seu primeiro evento com os palcos desejados.
          </div>
        </div>
      `;
      return;
    }

    $eventsList.innerHTML = events.map(ev => {
      const isTheatre = ev.eventType === 'theatre';
      const count = typeof ev.timersCount === 'number' ? ev.timersCount : 0;
      const day = ev.currentDay || 1;
      const primaryTargetRoom = (Array.isArray(ev.stages) && ev.stages.length > 0 && ev.stages[0].code) ? ev.stages[0].code : ev.code;
      const ico = window.stIcon || (() => '');

      return `
        <div class="event-manage-card" data-stage-code="${escapeHtml(ev.code)}">
          <div class="event-manage-top">
            <div class="event-manage-info">
              <div class="event-manage-title-row">
                <div class="event-manage-title">${isTheatre ? ico('theater') : ico('calendar')} ${escapeHtml(ev.title || ev.code)}</div>
                <span class="event-manage-code">${escapeHtml(ev.code)}</span>
              </div>
              <div class="event-manage-stats">
                ${isTheatre ? `<span class="badge" style="background: rgba(253, 203, 110, 0.2); color: #fdcb6e; border: 1px solid #fdcb6e; font-weight: 700; font-size: 0.72rem;">${ico('theater')} Teatro</span>` : `<span class="badge" style="background: rgba(108, 92, 231, 0.2); color: #c4b5fd; border: 1px solid rgba(108, 92, 231, 0.4); font-weight: 700; font-size: 0.72rem;">${ico('calendar')} Concerto</span>`}
                <span class="badge" style="background: rgba(253, 203, 110, 0.2); color: #fdcb6e; font-weight: 800; font-family: var(--font-mono); padding: 2px 8px; border-radius: 6px; border: 1px solid #fdcb6e; font-size: 0.74rem;">${ico('key')} PIN: ${escapeHtml(ev.pin || '----')}</span>
                <span class="event-stat-pill">${ev.stagesCount || 1} palco(s)</span>
                <span class="event-stat-pill">${count} artista(s) • Dia ${day}</span>
              </div>
            </div>
          </div>

          <div class="event-manage-btns">
            ${isTheatre ? `
              <a href="dc.html?room=${encodeURIComponent(primaryTargetRoom)}" class="btn btn-sm" style="background: rgba(253, 203, 110, 0.2); border-color: #fdcb6e; color: #ffeaa7; font-weight: 700;" title="Abrir Modo Jess (Diretora de Cena)">
                ${ico('book')} Modo Jess
              </a>
              <a href="cue-station.html?room=${encodeURIComponent(primaryTargetRoom)}" class="btn btn-sm" style="background: rgba(0, 184, 148, 0.2); border-color: #00b894; color: #55efc4; font-weight: 700;" title="Abrir Posto Técnico (Cue Station)">
                ${ico('traffic')} Posto Cues
              </a>
              <button type="button" class="btn btn-sm btn-master-theatre-reports" data-room="${encodeURIComponent(primaryTargetRoom)}" data-title="${escapeHtml(ev.title || ev.code)}" style="background: rgba(108, 92, 231, 0.2); border-color: #a29bfe; color: #c4b5fd; font-weight: 700;" title="Ver relatórios de régie gravados deste espetáculo">
                ${ico('file-text')} Relatórios
              </button>
            ` : `
              <a href="controller.html?room=${encodeURIComponent(primaryTargetRoom)}" class="btn btn-sm btn-primary" title="Abrir configurador para este palco">
                ${ico('sliders')} Configurador
              </a>
              <a href="operator.html?room=${encodeURIComponent(primaryTargetRoom)}" class="btn btn-sm" title="Abrir operador mobile para este palco">
                ${ico('smartphone')} Operador
              </a>
              <a href="viewer.html?room=${encodeURIComponent(primaryTargetRoom)}" class="btn btn-sm" title="Abrir ecrã de palco">
                ${ico('tv')} Palco
              </a>
              <a href="lineup.html?room=${encodeURIComponent(primaryTargetRoom)}" class="btn btn-sm" title="Abrir lista de horários">
                ${ico('list')} Lista
              </a>
            `}
            <button type="button" class="btn btn-sm btn-master-copy-watch" data-room="${encodeURIComponent(primaryTargetRoom)}" data-title="${escapeHtml(ev.title || ev.code)}" title="Copiar link do Relógio (Apple Watch) para este evento">
              ${ico('watch')} Link Relógio
            </button>
            <button type="button" class="btn btn-sm btn-master-stage-video" data-room="${encodeURIComponent(primaryTargetRoom)}" data-title="${escapeHtml(ev.title || ev.code)}" style="background: rgba(108, 92, 231, 0.25); border-color: #a29bfe; color: #c4b5fd; font-weight: 700;" title="Configurar Vídeo / Stream deste Palco">
              ${ico('video')} Vídeo
            </button>
            <button type="button" class="btn btn-sm btn-master-stage-notif" data-room="${encodeURIComponent(primaryTargetRoom)}" data-title="${escapeHtml(ev.title || ev.code)}" style="background: rgba(9, 132, 227, 0.25); border-color: #0984e3; color: #74b9ff; font-weight: 700;" title="Configurar Alertas e Telegram deste Evento/Palco">
              ${ico('bell')} Alertas
            </button>
            <button type="button" class="btn btn-sm" data-add-substage="${escapeHtml(ev.code)}" style="background: rgba(0, 184, 148, 0.18); border-color: #00b894; color: #55efc4; font-weight: 700;" title="Adicionar um novo palco a este evento">
              ${ico('plus')} + Palco
            </button>
            <button type="button" class="btn btn-sm" data-rename-event="${escapeHtml(ev.code)}" data-current-name="${escapeHtml(ev.title || ev.code)}" title="Renomear este evento">
              ${ico('edit')} Renomear
            </button>
            <button type="button" class="btn btn-sm btn-danger" data-delete-stage="${escapeHtml(ev.code)}" title="Apagar definitivamente este evento">
              ${ico('trash')} Apagar
            </button>
          </div>
          ${Array.isArray(ev.stages) && ev.stages.length > 0 ? `
            <div class="event-substages-section">
              <div class="event-substages-label">Palcos deste evento:</div>
              <div class="event-substages-list">
                ${ev.stages.map(st => `
                  <div class="event-substage-item">
                    <div class="event-substage-header">
                      <div class="event-substage-name-wrap">
                        <strong class="event-substage-name">${isTheatre ? ico('theater') : ico('calendar')} ${escapeHtml(st.name || st.code)}</strong>
                        <span class="event-substage-code">(${escapeHtml(st.code)})</span>
                      </div>
                      <div class="event-substage-meta-btns">
                        <button type="button" class="btn btn-sm event-substage-btn" data-rename-stage="${escapeHtml(st.code)}" data-parent-event="${escapeHtml(ev.code)}" data-current-name="${escapeHtml(st.name || st.code)}" style="background: rgba(108, 92, 231, 0.2); border-color: var(--accent); color: #a29bfe;" title="Renomear este palco">
                          ${ico('edit')} Nome
                        </button>
                        ${ev.stages.length > 1 ? `
                          <button type="button" class="btn btn-sm btn-danger event-substage-btn" data-delete-substage="${escapeHtml(st.code)}" data-parent-event="${escapeHtml(ev.code)}" data-stage-name="${escapeHtml(st.name || st.code)}" title="Eliminar este palco do evento">
                            ${ico('trash')}
                          </button>
                        ` : ''}
                      </div>
                    </div>
                    <div class="event-substage-actions">
                      ${isTheatre ? `
                        <a href="dc.html?room=${encodeURIComponent(st.code)}" class="btn btn-sm event-substage-btn" style="background: rgba(253, 203, 110, 0.2); border-color: #fdcb6e; color: #ffeaa7;" title="Abrir Modo Jess">${ico('book')} Jess</a>
                        <a href="cue-station.html?room=${encodeURIComponent(st.code)}" class="btn btn-sm event-substage-btn" style="background: rgba(0, 184, 148, 0.2); border-color: #00b894; color: #55efc4;" title="Abrir Posto Cues">${ico('traffic')} Cues</a>
                      ` : `
                        <a href="controller.html?room=${encodeURIComponent(st.code)}" class="btn btn-sm event-substage-btn" title="Abrir Configurador">${ico('sliders')} Config</a>
                        <a href="operator.html?room=${encodeURIComponent(st.code)}" class="btn btn-sm event-substage-btn" title="Abrir Operador">${ico('smartphone')} Operador</a>
                        <a href="viewer.html?room=${encodeURIComponent(st.code)}" class="btn btn-sm event-substage-btn" title="Abrir Palco">${ico('tv')} Palco</a>
                        <a href="lineup.html?room=${encodeURIComponent(st.code)}" class="btn btn-sm event-substage-btn" title="Abrir Lista">${ico('list')} Lista</a>
                      `}
                      <button type="button" class="btn btn-sm btn-master-copy-watch event-substage-btn" data-room="${encodeURIComponent(st.code)}" data-title="${escapeHtml(st.name || st.code)}" title="Copiar link do Relógio para o palco ${escapeHtml(st.name || st.code)}">
                        ${ico('watch')} Relógio
                      </button>
                      <button type="button" class="btn btn-sm btn-master-stage-video event-substage-btn" data-room="${encodeURIComponent(st.code)}" data-title="${escapeHtml(st.name || st.code)}" style="background: rgba(108, 92, 231, 0.25); border-color: #a29bfe; color: #c4b5fd;" title="Configurar Vídeo / Stream deste Palco">
                        ${ico('video')} Vídeo
                      </button>
                      <button type="button" class="btn btn-sm btn-master-stage-notif event-substage-btn" data-room="${encodeURIComponent(st.code)}" data-title="${escapeHtml(st.name || st.code)}" style="background: rgba(9, 132, 227, 0.25); border-color: #0984e3; color: #74b9ff;" title="Configurar Alertas e Telegram deste Palco">
                        ${ico('bell')} Alertas
                      </button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  masterClient.on('events-list-update', () => {
    renderEventsManager();
    renderDevicesList();
    renderMultiview();
    renderMasterEventSelector();
    updateMasterNavLinks();
  });

  // ─── Modal de Renomeação / Adição de Palco ───────────────────────────
  let currentModalAction = null; // { type: 'event'|'stage'|'add-stage', eventCode, stageCode, currentName }

  function openRenameModal({ type, eventCode, stageCode, currentName }) {
    currentModalAction = { type, eventCode, stageCode, currentName };
    const modal = document.getElementById('master-rename-modal');
    const titleEl = document.getElementById('master-rename-title');
    const subtitleEl = document.getElementById('master-rename-subtitle');
    const input = document.getElementById('master-rename-input');
    const saveBtn = document.getElementById('master-rename-save-btn');
    if (!modal || !input) return;

    const ico = window.stIcon || (() => '');
    if (type === 'event') {
      if (titleEl) titleEl.innerHTML = `${ico('edit')} Renomear Evento`;
      if (subtitleEl) subtitleEl.textContent = `Indique o novo nome para o evento (${eventCode}):`;
      if (saveBtn) saveBtn.innerHTML = `${ico('save')} Guardar Nome`;
      input.placeholder = 'Ex: Festival Rock 2026';
    } else if (type === 'stage') {
      if (titleEl) titleEl.innerHTML = `${ico('edit')} Renomear Palco`;
      if (subtitleEl) subtitleEl.textContent = `Indique o novo nome para o palco (${stageCode}):`;
      if (saveBtn) saveBtn.innerHTML = `${ico('save')} Guardar Nome`;
      input.placeholder = 'Ex: Palco Sunset, Palco Club...';
    } else if (type === 'add-stage') {
      if (titleEl) titleEl.innerHTML = `${ico('plus')} Adicionar Novo Palco`;
      if (subtitleEl) subtitleEl.textContent = `Indique o nome do novo palco a adicionar ao evento (${eventCode}):`;
      if (saveBtn) saveBtn.innerHTML = `${ico('plus')} Criar Palco`;
      input.placeholder = 'Ex: Palco 2, VIP Lounge, Sunset...';
    }

    input.value = currentName || '';
    modal.style.display = 'flex';
    setTimeout(() => {
      input.focus();
      input.select();
    }, 50);
  }

  function closeRenameModal() {
    const modal = document.getElementById('master-rename-modal');
    if (modal) modal.style.display = 'none';
    currentModalAction = null;
  }

  function handleSaveModal() {
    if (!currentModalAction) return;
    const input = document.getElementById('master-rename-input');
    const val = (input ? input.value : '').trim();
    if (!val) {
      alert('Por favor introduza um nome válido.');
      if (input) input.focus();
      return;
    }

    const { type, eventCode, stageCode } = currentModalAction;
    try {
      if (type === 'event') {
        masterClient.renameEvent(eventCode, val);
      } else if (type === 'stage') {
        masterClient.renameStage(eventCode, stageCode, val);
      } else if (type === 'add-stage') {
        masterClient.addStageToEvent(eventCode, val);
      }
      closeRenameModal();
      lastEventsManagerSig = ''; // Force re-render
      renderEventsManager();
      renderMultiview();
      renderMasterEventSelector();
      updateMasterNavLinks();
    } catch (err) {
      alert(err.message || 'Erro ao processar alteração.');
    }
  }

  const $renameModal = document.getElementById('master-rename-modal');
  const $renameCancelBtn = document.getElementById('master-rename-cancel-btn');
  const $renameSaveBtn = document.getElementById('master-rename-save-btn');
  const $renameInput = document.getElementById('master-rename-input');

  if ($renameCancelBtn) {
    $renameCancelBtn.addEventListener('click', closeRenameModal);
  }
  if ($renameSaveBtn) {
    $renameSaveBtn.addEventListener('click', handleSaveModal);
  }
  if ($renameInput) {
    $renameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSaveModal();
      } else if (e.key === 'Escape') {
        closeRenameModal();
      }
    });
  }
  if ($renameModal) {
    $renameModal.addEventListener('click', (e) => {
      if (e.target === $renameModal) {
        closeRenameModal();
      }
    });
  }

  if ($eventsList) {
    $eventsList.addEventListener('click', (e) => {
      // 1. Delete whole event
      const delBtn = e.target.closest('[data-delete-stage]');
      if (delBtn) {
        const code = delBtn.dataset.deleteStage;
        if (confirm(`Tem a certeza que pretende APAGAR o evento "${code}"?\nEsta ação elimina todos os palcos e timers deste evento.`)) {
          masterClient.deleteEventFromRegistry(code);
          stagesStateMap.delete(code);
          lastEventsManagerSig = '';
          renderEventsManager();
          renderMultiview();
          renderMasterEventSelector();
          updateMasterNavLinks();
        }
        return;
      }

      // 2. Rename event
      const renameEvBtn = e.target.closest('[data-rename-event]');
      if (renameEvBtn) {
        const code = renameEvBtn.dataset.renameEvent;
        const currentName = renameEvBtn.dataset.currentName || code;
        openRenameModal({ type: 'event', eventCode: code, currentName });
        return;
      }

      // 3. Rename individual stage
      const renameStBtn = e.target.closest('[data-rename-stage]');
      if (renameStBtn) {
        const stageCode = renameStBtn.dataset.renameStage;
        const parentEvent = renameStBtn.dataset.parentEvent || stageCode;
        const currentName = renameStBtn.dataset.currentName || stageCode;
        openRenameModal({ type: 'stage', eventCode: parentEvent, stageCode, currentName });
        return;
      }

      // 4. Delete sub-stage
      const delSubBtn = e.target.closest('[data-delete-substage]');
      if (delSubBtn) {
        const parentEvent = delSubBtn.dataset.parentEvent;
        const stageCode = delSubBtn.dataset.deleteSubstage;
        const stageName = delSubBtn.dataset.stageName || stageCode;
        if (confirm(`Eliminar o palco "${stageName}" deste evento?\nEsta ação apagará as programações deste palco.`)) {
          try {
            masterClient.removeStageFromEvent(parentEvent, stageCode);
            stagesStateMap.delete(stageCode);
            lastEventsManagerSig = '';
            renderEventsManager();
            renderMultiview();
            renderMasterEventSelector();
            updateMasterNavLinks();
          } catch (err) {
            alert(err.message || 'Erro ao apagar palco.');
          }
        }
        return;
      }

      // 5. Add stage to event
      const addStageBtn = e.target.closest('[data-add-substage]');
      if (addStageBtn) {
        const code = addStageBtn.dataset.addSubstage;
        const currentEv = masterClient.getEventsList().find(item => item.code === code);
        const nextIdx = (currentEv?.stages?.length || 1) + 1;
        openRenameModal({
          type: 'add-stage',
          eventCode: code,
          currentName: `Palco ${nextIdx}`
        });
        return;
      }
    });
  }

  if ($createStageBtn) {
    $createStageBtn.addEventListener('click', () => {
      const name = ($newStageInput ? $newStageInput.value : '').trim();
      if (!name) {
        alert('Por favor introduza o nome do evento (ex: Festival Rock, Gala IPCA...).');
        if ($newStageInput) $newStageInput.focus();
        return;
      }
      const stagesSelect = document.getElementById('master-new-stages-count');
      const stagesCount = Math.max(1, Math.min(20, parseInt(stagesSelect ? stagesSelect.value : '1', 10) || 1));
      const typeSelect = document.getElementById('master-new-event-type');
      const eventType = typeSelect ? typeSelect.value : 'concert';
      try {
        const created = masterClient.createEventWithStages({
          title: name,
          stagesCount,
          eventType
        });
        if ($newStageInput) $newStageInput.value = '';
        renderEventsManager();
        renderMultiview();
        renderMasterEventSelector();
        updateMasterNavLinks();
        alert(`Evento "${created.title}" criado com sucesso!\nTipo: ${created.eventType === 'theatre' ? 'Teatro / Cénico' : 'Concerto / Festival'}\nPalcos: ${created.stagesCount}\nPIN atribuído à equipa: ${created.pin}`);
      } catch (err) {
        alert(err.message || 'Erro ao criar evento.');
      }
    });
  }

  if ($newStageInput) {
    $newStageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && $createStageBtn) {
        e.preventDefault();
        $createStageBtn.click();
      }
    });
  }

  if ($wipeAllBtn) {
    $wipeAllBtn.addEventListener('click', () => {
      if (confirm('ATENÇÃO: Deseja apagar TODOS os eventos e repor a aplicação a zero?')) {
        if (confirm('Confirmação final: todos os dados de palcos existentes serão eliminados permanentemente.')) {
          masterClient.clearAllEvents();
          stagesStateMap.clear();
          renderEventsManager();
          renderMultiview();
          alert('Todos os palcos foram apagados. O sistema está agora 100% limpo com um Palco Principal vazio.');
        }
      }
    });
  }

  const $cleanGhostsBtn = document.getElementById('master-clean-ghosts-btn');
  if ($cleanGhostsBtn) {
    $cleanGhostsBtn.addEventListener('click', () => {
      if (confirm('Purgar todos os palcos fantasmas e forçar sincronização limpa com a nuvem?')) {
        masterClient.forceCloudRegistrySync();
        renderEventsManager();
        renderMultiview();
        $cleanGhostsBtn.innerHTML = `${window.stIcon ? window.stIcon('check') : ''} Nuvem Limpa!`;
        setTimeout(() => { $cleanGhostsBtn.innerHTML = `${window.stIcon ? window.stIcon('trash') : ''} Purgar Fantasmas da Nuvem`; }, 2000);
      }
    });
  }

  // ─── Section 3: Multiview Simultâneo dos Palcos ────────────────────

  // Pre-load states from localStorage for all registered stages and events
  function preloadLocalStagesState() {
    const events = masterClient.getEventsList();
    events.forEach(ev => {
      const stages = Array.isArray(ev.stages) && ev.stages.length > 0 ? ev.stages : [{ code: ev.code }];
      stages.forEach(st => {
        try {
          const saved = localStorage.getItem(`stagetimer_v10_state_${st.code}`) || localStorage.getItem(`stagetimer_live_state_${st.code}`);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed && Array.isArray(parsed.timers)) {
              stagesStateMap.set(st.code, parsed);
            }
          }
        } catch (e) {}
      });
    });
  }

  masterClient.on('multi-room-state', ({ room, data }) => {
    if (room && data) {
      const existing = stagesStateMap.get(room);
      if (existing?.video && (!data.video || (existing.video.updatedAt || 0) > (data.video.updatedAt || 0))) {
        data.video = existing.video;
      }
      if (existing?.integrations?.telegram && (!data.integrations?.telegram || (existing.integrations.telegram.updatedAt || 0) > (data.integrations.telegram.updatedAt || 0))) {
        if (!data.integrations) data.integrations = {};
        data.integrations.telegram = existing.integrations.telegram;
      }
      stagesStateMap.set(room, data);
      renderMultiview();
    }
  });

  masterClient.on('multi-room-telegram', ({ room, telegram }) => {
    if (room && telegram) {
      const cleanCode = String(room).toUpperCase().trim();
      const st = stagesStateMap.get(cleanCode) || { id: cleanCode, timers: [], activeTimerId: null };
      if (!st.integrations) st.integrations = {};
      st.integrations.telegram = { ...(st.integrations.telegram || {}), ...telegram };
      stagesStateMap.set(cleanCode, st);
      try {
        localStorage.setItem(`stagetimer_v10_telegram_${cleanCode}`, JSON.stringify(st.integrations.telegram));
      } catch (_) {}
    }
  });

  masterClient.on('multi-room-video', ({ room, video }) => {
    if (room && video) {
      const cleanCode = String(room).toUpperCase().trim();
      const st = stagesStateMap.get(cleanCode) || { id: cleanCode, timers: [], activeTimerId: null };
      st.video = { ...(st.video || {}), ...video };
      stagesStateMap.set(cleanCode, st);
      try {
        localStorage.setItem(`stagetimer_v10_video_${cleanCode}`, JSON.stringify(st.video));
      } catch (_) {}
      renderMultiview();
    }
  });

  masterClient.on('multi-room-deleted', ({ room }) => {
    if (room) {
      stagesStateMap.delete(room);
      renderMultiview();
    }
  });

  function renderMultiview() {
    if (!$multiviewGrid) return;
    const events = masterClient.getEventsList();
    let runningCount = 0;

    // Collect all individual stages across all events
    const allStages = [];
    events.forEach(ev => {
      const stages = Array.isArray(ev.stages) && ev.stages.length > 0 ? ev.stages : [{ code: ev.code, name: ev.title || ev.code }];
      stages.forEach(st => {
        const stName = (st.name || '').trim();
        const evTitle = (ev.title || ev.code || '').trim();
        const hasDistinctStage = stName && stName.toLowerCase() !== evTitle.toLowerCase();
        allStages.push({
          parentEvent: ev,
          code: (st.code || st.id || ev.code).toUpperCase(),
          name: (stages.length > 1 || hasDistinctStage) ? `${evTitle} • ${stName || st.code}` : evTitle
        });
      });
    });

    if ($kpiEvents) $kpiEvents.textContent = allStages.length;

    if (allStages.length === 0) {
      $multiviewGrid.innerHTML = `
        <div class="empty-state-box" style="grid-column: 1 / -1;">
          Nenhum palco registado. Crie um novo palco acima.
        </div>
      `;
      if ($kpiRunning) $kpiRunning.textContent = '0';
      return;
    }

    const emptyBox = $multiviewGrid.querySelector('.empty-state-box');
    if (emptyBox) emptyBox.remove();

    const currentCodes = new Set(allStages.map(s => s.code));

    // Remove any card whose stage was deleted
    const currentCards = Array.from($multiviewGrid.querySelectorAll('[data-mv-room]'));
    currentCards.forEach(card => {
      const code = card.dataset.mvRoom;
      if (!currentCodes.has(code)) {
        card.remove();
      }
    });

    allStages.forEach(stageItem => {
      const stageCode = stageItem.code;
      const stageName = stageItem.name;
      const stageState = stagesStateMap.get(stageCode) || {
        id: stageCode,
        name: stageName,
        timers: [],
        activeTimerId: null
      };

      const activeTimer = StageTimerClient.getActiveTimer(stageState);
      let displayTime = '--:--';
      let isRunning = false;
      let isOvertime = false;
      let statusClass = 'stopped';
      let statusLabel = '⏹️ Parado';

      if (activeTimer) {
        const elapsed = StageTimerClient.getTimerElapsed(activeTimer);
        if (activeTimer.state === 'running') {
          isRunning = true;
          runningCount++;
        }

        const remaining = (activeTimer.duration || 0) - elapsed;
        isOvertime = remaining < 0;

        if (isRunning) {
          statusClass = isOvertime ? 'danger' : 'running';
          statusLabel = isOvertime ? 'OVERTIME' : 'A DECORRER';
        } else if (elapsed > 0) {
          statusClass = 'stopped';
          statusLabel = 'EM PAUSA';
        }

        displayTime = formatTime(remaining);
      }

      const stageCascade = (typeof StageTimerClient !== 'undefined' && typeof StageTimerClient.computeCascadeSchedule === 'function')
        ? StageTimerClient.computeCascadeSchedule(stageState)
        : null;
      const stageSlot = (activeTimer && stageCascade) ? stageCascade.slots?.find(s => s.id === activeTimer.id) : null;
      let scheduleNote = '';
      if (stageSlot?.planned?.hasValue) {
        scheduleNote = `Prev: ${stageSlot.planned.slotRange} • Real: ${stageSlot.real.slotRange}${stageSlot.isDelayed ? ` (${stageSlot.delayStr})` : ''}`;
      } else if (activeTimer?.startTime) {
        scheduleNote = `Horário: ${activeTimer.startTime}`;
      }
      if (activeTimer?.notes) {
        scheduleNote = scheduleNote ? `${scheduleNote} | ${activeTimer.notes}` : `${activeTimer.notes}`;
      }

      const eventEndTime = stageCascade?.eventEndStr || StageTimerClient.computeEventEndTime(stageState);

      let card = $multiviewGrid.querySelector(`[data-mv-room="${CSS.escape(stageCode)}"]`);

      if (!card) {
        // Create new card
        const ico = window.stIcon || (() => '');
        card = document.createElement('div');
        card.dataset.mvRoom = stageCode;
        card.className = `multiview-card status-${statusClass}`;
        card.innerHTML = `
          <div class="multiview-header">
            <div>
              <div class="multiview-stage-name">${escapeHtml(stageName)}</div>
              <span class="event-code-pill">${escapeHtml(stageCode)}</span>
            </div>
            <span class="multiview-status-badge ${statusClass}">${statusLabel}</span>
          </div>

          <div class="multiview-timer-display ${statusClass} ${isOvertime ? 'overtime' : ''}">
            ${displayTime}
          </div>

          <div class="multiview-artist-box">
            <div class="multiview-artist-title">
              ${activeTimer ? escapeHtml(activeTimer.name || 'Artista') : 'Sem artistas programados'}
            </div>
            <div class="multiview-artist-notes">
              ${escapeHtml(scheduleNote)}
            </div>
          </div>

          <div class="multiview-footer">
            <div class="multiview-end-wrap">
              Fim: <span class="multiview-end-badge">${eventEndTime}</span>
            </div>
            <div class="multiview-actions">
              <button type="button" class="btn btn-sm btn-master-copy-watch" data-room="${encodeURIComponent(stageCode)}" data-title="${escapeHtml(stageName)}" title="Copiar link do Relógio para este palco">
                ${ico('watch')} Relógio
              </button>
              <button type="button" class="btn btn-sm btn-master-stage-video" data-room="${encodeURIComponent(stageCode)}" data-title="${escapeHtml(stageName)}" style="background: rgba(108, 92, 231, 0.25); border-color: #a29bfe; color: #c4b5fd; font-weight: 700;" title="Configurar Vídeo / Stream deste Palco">
                ${ico('video')} Vídeo
              </button>
              <button type="button" class="btn btn-sm btn-master-stage-notif" data-room="${encodeURIComponent(stageCode)}" data-title="${escapeHtml(stageName)}" style="background: rgba(9, 132, 227, 0.25); border-color: #0984e3; color: #74b9ff; font-weight: 700;" title="Configurar Alertas e Telegram deste Palco">
                ${ico('bell')} Alertas
              </button>
              <a href="controller.html?room=${encodeURIComponent(stageCode)}" class="btn btn-sm btn-primary">
                ${ico('sliders')} Abrir
              </a>
            </div>
          </div>
        `;
        $multiviewGrid.appendChild(card);
      } else {
        // In-place update: zero DOM destruction, zero reflow trembling
        card.className = `multiview-card status-${statusClass}`;

        const stageNameEl = card.querySelector('.multiview-stage-name');
        if (stageNameEl && stageNameEl.textContent !== stageName) {
          stageNameEl.textContent = stageName;
        }

        const badgeEl = card.querySelector('.multiview-status-badge');
        if (badgeEl) {
          badgeEl.className = `multiview-status-badge ${statusClass}`;
          if (badgeEl.textContent !== statusLabel) badgeEl.textContent = statusLabel;
        }

        const timeDisplayEl = card.querySelector('.multiview-timer-display');
        if (timeDisplayEl) {
          timeDisplayEl.className = `multiview-timer-display ${statusClass} ${isOvertime ? 'overtime' : ''}`;
          if (timeDisplayEl.textContent.trim() !== displayTime) timeDisplayEl.textContent = displayTime;
        }

        const artistTitleEl = card.querySelector('.multiview-artist-title');
        const expectedArtist = activeTimer ? (activeTimer.name || 'Artista') : 'Sem artistas programados';
        if (artistTitleEl && artistTitleEl.textContent !== expectedArtist) {
          artistTitleEl.textContent = expectedArtist;
        }

        const artistNotesEl = card.querySelector('.multiview-artist-notes');
        const expectedNotes = scheduleNote;
        if (artistNotesEl && artistNotesEl.textContent !== expectedNotes) {
          artistNotesEl.textContent = expectedNotes;
        }

        const endBadgeEl = card.querySelector('.multiview-end-badge');
        if (endBadgeEl && endBadgeEl.textContent !== eventEndTime) {
          endBadgeEl.textContent = eventEndTime;
        }
      }
    });

    // Ensure multiview cards are ordered identically to the deterministic stages array without DOM thrashing
    const currentDomChildren = Array.from($multiviewGrid.children);
    const targetOrder = allStages
      .map(s => $multiviewGrid.querySelector(`[data-mv-room="${CSS.escape(s.code)}"]`))
      .filter(Boolean);

    let needsReorder = false;
    for (let i = 0; i < targetOrder.length; i++) {
      if (currentDomChildren[i] !== targetOrder[i]) {
        needsReorder = true;
        break;
      }
    }
    if (needsReorder) {
      targetOrder.forEach(node => $multiviewGrid.appendChild(node));
    }

    if ($kpiRunning) $kpiRunning.textContent = runningCount;
    const tabRunBadge = document.getElementById('tab-running-badge');
    if (tabRunBadge) tabRunBadge.textContent = runningCount;
  }

  // Live smooth tick for multiview timers when stages are running (in-place updates)
  setInterval(() => {
    let hasAnyRunning = false;
    stagesStateMap.forEach(st => {
      if (st?.timers?.some(t => t.state === 'running')) {
        hasAnyRunning = true;
      }
    });
    if (hasAnyRunning) {
      renderMultiview();
    }
  }, 250);

  // ─── Mobile Segmented Tab Navigation ──────────────────────────────
  const $tabItems = document.querySelectorAll('.master-tab-item');
  const masterSections = {
    'section-devices': document.getElementById('section-devices'),
    'section-events': document.getElementById('section-events'),
    'section-multiview': document.getElementById('section-multiview')
  };

  function isMobileLayout() {
    const mode = document.documentElement.getAttribute('data-view-mode');
    if (mode === 'phone') return true;
    if (mode === 'pc') return false;
    return window.innerWidth <= 768;
  }

  function switchMobileTab(targetId, shouldScroll = false) {
    if (!targetId) return;

    $tabItems.forEach(item => {
      const isTarget = item.dataset.target === targetId;
      item.classList.toggle('active', isTarget);
    });

    if (isMobileLayout()) {
      Object.entries(masterSections).forEach(([id, el]) => {
        if (!el) return;
        if (id === targetId) {
          el.style.display = 'block';
        } else {
          el.style.display = 'none';
        }
      });

      if (shouldScroll) {
        const tabBar = document.getElementById('master-tab-bar');
        if (tabBar) {
          const rect = tabBar.getBoundingClientRect();
          if (rect.top < 0) {
            tabBar.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      }
    } else {
      Object.values(masterSections).forEach(el => {
        if (el) el.style.display = '';
      });
      if (shouldScroll) {
        const targetEl = masterSections[targetId];
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    }
  }

  $tabItems.forEach(btn => {
    btn.addEventListener('click', () => {
      if (navigator.vibrate) {
        try { navigator.vibrate(25); } catch (e) {}
      }
      switchMobileTab(btn.dataset.target, true);
    });
  });

  function syncLayoutSections() {
    if (!isMobileLayout()) {
      Object.values(masterSections).forEach(el => {
        if (el) el.style.display = '';
      });
    } else {
      const activeBtn = document.querySelector('.master-tab-item.active') || $tabItems[0];
      if (activeBtn) switchMobileTab(activeBtn.dataset.target, false);
    }
  }

  let lastScreenWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    // CRITICAL: On mobile phones, scrolling down collapses the address bar,
    // which fires a window resize event (height change only).
    // NEVER switch tabs or scroll if width has not changed!
    if (window.innerWidth === lastScreenWidth) return;
    lastScreenWidth = window.innerWidth;
    syncLayoutSections();
  });

  if (typeof MutationObserver !== 'undefined') {
    const vmObserver = new MutationObserver(() => {
      syncLayoutSections();
    });
    vmObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-view-mode'] });
  }

  if (isMobileLayout()) {
    switchMobileTab('section-devices', false);
  }

  // ─── Master Theatre Reports Viewer ──────────────────────────────────
  const $theatreReportsModal = document.getElementById('master-theatre-reports-modal');
  const $theatreReportsTitle = document.getElementById('master-theatre-reports-title');
  const $theatreReportsSub = document.getElementById('master-theatre-reports-sub');
  const $theatreReportsList = document.getElementById('master-theatre-reports-list');
  const $theatreReportsClose = document.getElementById('master-theatre-reports-close');

  function openMasterTheatreReports(room, title) {
    if (!$theatreReportsModal || !$theatreReportsList) return;
    const ico = window.stIcon || (() => '');
    $theatreReportsTitle.innerHTML = `${ico('file-text')} Relatórios: ${escapeHtml(title || room)}`;
    $theatreReportsSub.textContent = `Sala ${room} • Histórico gravado no evento`;

    let state = stagesStateMap.get(room);
    if (!state) {
      try {
        const raw = localStorage.getItem(`stagetimer_v10_state_${room}`) || localStorage.getItem(`stagetimer_state_${room}`);
        if (raw) state = JSON.parse(raw);
      } catch (_) {}
    }

    const reports = state?.theatre?.reports || [];
    if (reports.length === 0) {
      $theatreReportsList.innerHTML = `<div style="text-align: center; padding: 24px; color: var(--text-muted); background: rgba(255,255,255,0.02); border-radius: 8px;">Ainda não há relatórios gravados neste espetáculo. Quando o Modo Jess terminar o espetáculo ou clicar em "Guardar no Evento", os relatórios ficarão disponíveis aqui.</div>`;
    } else {
      $theatreReportsList.innerHTML = reports.map(r => `
        <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
          <div>
            <div style="font-weight: 800; font-size: 0.95rem; color: #ffeaa7;">${escapeHtml(r.title)}</div>
            <div style="font-size: 0.74rem; color: var(--text-muted); margin-top: 3px; display: flex; gap: 10px; flex-wrap: wrap;">
              <span>Duração: <strong style="color: #fff;">${escapeHtml(r.duration)}</strong></span>
              <span>Deixas: <strong style="color: #fff;">${r.cuesCount}</strong></span>
              <span>${escapeHtml(r.dateStr)}</span>
            </div>
          </div>
          <div style="display: flex; gap: 6px;">
            <button type="button" class="btn btn-sm btn-master-copy-rep" data-rep-text="${encodeURIComponent(r.text)}" style="background: rgba(108, 92, 231, 0.2); border: 1px solid var(--accent); color: #c4b5fd; font-size: 0.75rem;">${ico('copy')} Copiar</button>
            <button type="button" class="btn btn-sm btn-master-dl-rep" data-rep-text="${encodeURIComponent(r.text)}" data-rep-name="${escapeHtml(r.title)}" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15); color: #fff; font-size: 0.75rem;">${ico('download')} TXT</button>
          </div>
        </div>
      `).join('');
    }

    $theatreReportsModal.style.display = 'flex';
  }

  if ($theatreReportsClose) {
    $theatreReportsClose.addEventListener('click', () => {
      if ($theatreReportsModal) $theatreReportsModal.style.display = 'none';
    });
  }

  document.addEventListener('click', (e) => {
    const repBtn = e.target.closest('.btn-master-theatre-reports');
    if (repBtn) {
      const room = repBtn.dataset.room;
      const title = repBtn.dataset.title;
      openMasterTheatreReports(room, title);
      return;
    }

    const copyBtn = e.target.closest('.btn-master-copy-rep');
    if (copyBtn) {
      const text = decodeURIComponent(copyBtn.dataset.repText || '');
      navigator.clipboard.writeText(text).then(() => {
        const ico = window.stIcon || (() => '');
        copyBtn.innerHTML = `${ico('check')} Copiado!`;
        setTimeout(() => { copyBtn.innerHTML = `${ico('copy')} Copiar`; }, 2000);
      });
      return;
    }

    const dlBtn = e.target.closest('.btn-master-dl-rep');
    if (dlBtn) {
      const text = decodeURIComponent(dlBtn.dataset.repText || '');
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Relatorio_${(dlBtn.dataset.repName || 'Teatro').replace(/\s+/g, '_')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
  });

  // ─── Master Stage Video Manager (Virtual Cam + Stream URL) ──────────

  let currentVideoStageCode = '';
  let currentVideoStageTitle = '';
  let mvmMediaStream = null;
  let mvmHls = null;
  const mvmActiveBroadcasters = new Map(); // roomCode -> { stream, peers: Map(viewerId -> RTCPeerConnection) }

  const $mvmModal = document.getElementById('master-video-modal');
  const $mvmCloseBtn = document.getElementById('mvm-modal-close');
  const $mvmStageTitle = document.getElementById('mvm-stage-title');
  const $mvmStageCode = document.getElementById('mvm-stage-code');
  const $mvmEnableToggle = document.getElementById('mvm-enable-toggle');
  const $mvmSourceTypeRadios = document.querySelectorAll('input[name="mvm-source-type"]');
  const $mvmPillVcam = document.getElementById('mvm-pill-vcam');
  const $mvmPillUrl = document.getElementById('mvm-pill-url');
  const $mvmSectionVcam = document.getElementById('mvm-section-vcam');
  const $mvmSectionUrl = document.getElementById('mvm-section-url');
  const $mvmVcamSelect = document.getElementById('mvm-vcam-select');
  const $mvmRefreshCamsBtn = document.getElementById('mvm-refresh-cams-btn');
  const $mvmStreamUrl = document.getElementById('mvm-stream-url');
  const $mvmVdoLaunchBtn = document.getElementById('mvm-vdo-launch-btn');
  const $mvmPreviewVideo = document.getElementById('mvm-preview-video');
  const $mvmPreviewIframe = document.getElementById('mvm-preview-iframe');
  const $mvmPreviewPlaceholder = document.getElementById('mvm-preview-placeholder');
  const $mvmPreviewStatus = document.getElementById('mvm-preview-status');
  const $mvmSaveBtn = document.getElementById('mvm-save-btn');
  const $mvmDisableBtn = document.getElementById('mvm-disable-btn');
  const $mvmCloseBtn2 = document.getElementById('mvm-close-btn');

  function setMvmPreviewPlaceholder(text) {
    if ($mvmPreviewPlaceholder) {
      $mvmPreviewPlaceholder.style.display = 'flex';
      const span = $mvmPreviewPlaceholder.querySelector('span:last-child');
      if (span) span.textContent = text;
    }
    if ($mvmPreviewStatus) {
      $mvmPreviewStatus.className = 'badge';
      $mvmPreviewStatus.style.background = 'rgba(255, 118, 117, 0.2)';
      $mvmPreviewStatus.style.color = '#ff7675';
      $mvmPreviewStatus.style.border = '1px solid rgba(255, 118, 117, 0.4)';
      $mvmPreviewStatus.textContent = 'Sem Sinal';
    }
  }

  function hideMvmPreviewPlaceholder(statusText = 'Sinal Pronto') {
    if ($mvmPreviewPlaceholder) $mvmPreviewPlaceholder.style.display = 'none';
    if ($mvmPreviewStatus) {
      $mvmPreviewStatus.className = 'badge';
      $mvmPreviewStatus.style.background = 'rgba(85, 239, 196, 0.2)';
      $mvmPreviewStatus.style.color = '#55efc4';
      $mvmPreviewStatus.style.border = '1px solid rgba(85, 239, 196, 0.4)';
      $mvmPreviewStatus.textContent = statusText;
    }
  }

  function stopMvmPreview() {
    if (mvmMediaStream) {
      try { mvmMediaStream.getTracks().forEach(t => t.stop()); } catch (_) {}
      mvmMediaStream = null;
    }
    if (mvmHls) {
      try { mvmHls.destroy(); } catch (_) {}
      mvmHls = null;
    }
    if ($mvmPreviewVideo) {
      $mvmPreviewVideo.removeAttribute('src');
      $mvmPreviewVideo.srcObject = null;
    }
    if ($mvmPreviewIframe) {
      $mvmPreviewIframe.src = 'about:blank';
    }
  }

  function formatEmbedUrl(rawUrl) {
    if (!rawUrl) return '';
    let url = rawUrl.trim();
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url) && !url.startsWith('/')) {
      url = 'http://' + url;
    }
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (ytMatch) {
      return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1&mute=1&playsinline=1`;
    }
    if (url.includes('vdo.ninja')) {
      let clean = url;
      if (!clean.includes('autoplay')) clean += (clean.includes('?') ? '&' : '?') + 'autoplay=1';
      if (!clean.includes('cleanoutput')) clean += '&cleanoutput=1';
      return clean;
    }
    return url;
  }

  async function enumerateMasterVideoDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      if ($mvmVcamSelect) {
        $mvmVcamSelect.innerHTML = '<option value="">Câmaras não suportadas neste browser</option>';
      }
      return;
    }
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();
      let videoDevices = devices.filter(d => d.kind === 'videoinput');

      if (videoDevices.length > 0 && !videoDevices[0].label) {
        try {
          const tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          tempStream.getTracks().forEach(t => t.stop());
          devices = await navigator.mediaDevices.enumerateDevices();
          videoDevices = devices.filter(d => d.kind === 'videoinput');
        } catch (_) {}
      }

      if ($mvmVcamSelect) {
        if (videoDevices.length === 0) {
          $mvmVcamSelect.innerHTML = '<option value="">Nenhuma câmara ou Virtual Cam detetada</option>';
        } else {
          const savedDevId = localStorage.getItem('stagetimer_master_vcam_device') || '';
          let obsFound = false;

          $mvmVcamSelect.innerHTML = videoDevices.map((dev, idx) => {
            const isObs = (dev.label || '').toLowerCase().includes('obs') || (dev.label || '').toLowerCase().includes('virtual');
            if (isObs && !obsFound && !savedDevId) obsFound = true;
            const isSelected = savedDevId ? (dev.deviceId === savedDevId) : (isObs || idx === 0);
            const prefix = isObs ? '[OBS Virtual Cam]' : '[Câmara]';
            return `<option value="${escapeHtml(dev.deviceId)}" ${isSelected ? 'selected' : ''}>${prefix} ${escapeHtml(dev.label || 'Câmara ' + (idx + 1))}</option>`;
          }).join('');
        }
      }
    } catch (err) {
      console.warn('Erro ao enumerar dispositivos:', err);
    }
  }

  function updateMvmSourceTypeUI(type) {
    if ($mvmSectionVcam && $mvmSectionUrl) {
      if (type === 'virtual_cam') {
        $mvmSectionVcam.style.display = 'flex';
        $mvmSectionUrl.style.display = 'none';
        if ($mvmPillVcam) {
          $mvmPillVcam.classList.add('active');
          $mvmPillVcam.style.background = 'rgba(108, 92, 231, 0.2)';
          $mvmPillVcam.style.borderColor = 'rgba(108, 92, 231, 0.6)';
          $mvmPillVcam.style.color = '#fff';
        }
        if ($mvmPillUrl) {
          $mvmPillUrl.classList.remove('active');
          $mvmPillUrl.style.background = 'rgba(255, 255, 255, 0.04)';
          $mvmPillUrl.style.borderColor = 'rgba(255, 255, 255, 0.1)';
          $mvmPillUrl.style.color = '#cbd5e1';
        }
      } else {
        $mvmSectionVcam.style.display = 'none';
        $mvmSectionUrl.style.display = 'flex';
        if ($mvmPillVcam) {
          $mvmPillVcam.classList.remove('active');
          $mvmPillVcam.style.background = 'rgba(255, 255, 255, 0.04)';
          $mvmPillVcam.style.borderColor = 'rgba(255, 255, 255, 0.1)';
          $mvmPillVcam.style.color = '#cbd5e1';
        }
        if ($mvmPillUrl) {
          $mvmPillUrl.classList.add('active');
          $mvmPillUrl.style.background = 'rgba(108, 92, 231, 0.2)';
          $mvmPillUrl.style.borderColor = 'rgba(108, 92, 231, 0.6)';
          $mvmPillUrl.style.color = '#fff';
        }
      }
    }
  }

  async function updateMvmLivePreview() {
    stopMvmPreview();
    const sourceType = document.querySelector('input[name="mvm-source-type"]:checked')?.value || 'virtual_cam';

    if (sourceType === 'virtual_cam') {
      if ($mvmPreviewIframe) $mvmPreviewIframe.style.display = 'none';
      if ($mvmPreviewVideo) $mvmPreviewVideo.style.display = 'block';

      const devId = $mvmVcamSelect?.value;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMvmPreviewPlaceholder('Câmara não suportada pelo browser');
        return;
      }

      try {
        setMvmPreviewPlaceholder('A ligar à Virtual Camera...');
        const constraints = {
          video: devId ? { deviceId: { exact: devId }, width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        mvmMediaStream = stream;
        if ($mvmPreviewVideo) {
          $mvmPreviewVideo.srcObject = stream;
          $mvmPreviewVideo.muted = true;
          await $mvmPreviewVideo.play();
        }
        hideMvmPreviewPlaceholder('● Virtual Cam AO VIVO');
      } catch (err) {
        console.warn('Erro ao aceder à Virtual Cam:', err);
        setMvmPreviewPlaceholder('Sem sinal (Inicie a Câmara Virtual no OBS)');
      }
    } else {
      const rawUrl = ($mvmStreamUrl?.value || '').trim();
      if (!rawUrl) {
        setMvmPreviewPlaceholder('Insira o URL da stream para pré-visualizar');
        return;
      }

      const isEmbed = rawUrl.includes('youtube.com') || rawUrl.includes('youtu.be') || rawUrl.includes('vdo.ninja') || rawUrl.includes('vimeo.com') || rawUrl.includes('/embed/');
      if (isEmbed) {
        if ($mvmPreviewVideo) $mvmPreviewVideo.style.display = 'none';
        if ($mvmPreviewIframe) {
          $mvmPreviewIframe.style.display = 'block';
          $mvmPreviewIframe.src = formatEmbedUrl(rawUrl);
        }
        hideMvmPreviewPlaceholder('● Stream Embed Ativo');
      } else {
        if ($mvmPreviewIframe) $mvmPreviewIframe.style.display = 'none';
        if ($mvmPreviewVideo) $mvmPreviewVideo.style.display = 'block';

        if (rawUrl.includes('.m3u8')) {
          if (window.Hls && Hls.isSupported()) {
            const hls = new Hls({ enableWorker: true });
            mvmHls = hls;
            hls.loadSource(rawUrl);
            hls.attachMedia($mvmPreviewVideo);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              $mvmPreviewVideo.play().catch(() => {});
              hideMvmPreviewPlaceholder('● Stream HLS Ativo');
            });
            hls.on(Hls.Events.ERROR, () => {
              setMvmPreviewPlaceholder('Erro ao carregar stream HLS');
            });
          } else if ($mvmPreviewVideo.canPlayType && $mvmPreviewVideo.canPlayType('application/vnd.apple.mpegurl')) {
            $mvmPreviewVideo.src = rawUrl;
            $mvmPreviewVideo.play().catch(() => {});
            hideMvmPreviewPlaceholder('● Stream HLS Ativo');
          } else {
            $mvmPreviewVideo.src = rawUrl;
            $mvmPreviewVideo.play().catch(() => {});
            hideMvmPreviewPlaceholder('● Stream Ativo');
          }
        } else {
          $mvmPreviewVideo.src = rawUrl;
          $mvmPreviewVideo.play().catch(() => {});
          hideMvmPreviewPlaceholder('● Vídeo Direto Ativo');
        }
      }
    }
  }

  async function openMasterVideoModal(roomCode, title) {
    currentVideoStageCode = String(roomCode || '').toUpperCase().trim();
    currentVideoStageTitle = title || currentVideoStageCode;

    if ($mvmStageTitle) $mvmStageTitle.textContent = currentVideoStageTitle;
    if ($mvmStageCode) $mvmStageCode.textContent = currentVideoStageCode;

    const stageState = stagesStateMap.get(currentVideoStageCode);
    let videoCfg = stageState?.video;
    try {
      const rawVid = localStorage.getItem(`stagetimer_v10_video_${currentVideoStageCode}`);
      if (rawVid) {
        const parsedVid = JSON.parse(rawVid);
        if (!videoCfg || (parsedVid.updatedAt || 0) >= (videoCfg.updatedAt || 0)) {
          videoCfg = parsedVid;
        }
      }
    } catch (_) {}
    if (!videoCfg) {
      try {
        const raw = localStorage.getItem(`stagetimer_v10_state_${currentVideoStageCode}`);
        if (raw) videoCfg = JSON.parse(raw).video;
      } catch (_) {}
    }

    const isEnabled = true; // Abre pronto para enviar; para desligar existe o botão "Desativar Vídeo" ou desmarcar o toggle
    const sourceType = (videoCfg?.sourceType === 'url') ? 'url' : 'virtual_cam';
    const url = videoCfg?.url || '';

    if ($mvmEnableToggle) $mvmEnableToggle.checked = isEnabled;
    if ($mvmStreamUrl) $mvmStreamUrl.value = url;

    const radio = document.querySelector(`input[name="mvm-source-type"][value="${sourceType}"]`);
    if (radio) radio.checked = true;
    updateMvmSourceTypeUI(sourceType);

    await enumerateMasterVideoDevices();

    if ($mvmModal) $mvmModal.style.display = 'flex';
    updateMvmLivePreview();
  }

  function closeMasterVideoModal() {
    stopMvmPreview();
    if ($mvmModal) $mvmModal.style.display = 'none';
  }

  function attachBroadcasterKeepAlive(stream) {
    let keepAlive = document.getElementById('mvm-keepalive-video');
    if (!stream) {
      if (keepAlive) {
        keepAlive.srcObject = null;
        keepAlive.remove();
      }
      return;
    }
    if (!keepAlive) {
      keepAlive = document.createElement('video');
      keepAlive.id = 'mvm-keepalive-video';
      keepAlive.autoplay = true;
      keepAlive.playsInline = true;
      keepAlive.muted = true;
      keepAlive.setAttribute('playsinline', '');
      keepAlive.setAttribute('muted', '');
      keepAlive.style.cssText = 'position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;';
      document.body.appendChild(keepAlive);
    }
    keepAlive.srcObject = stream;
    keepAlive.play().catch(() => {});
  }

  function setupWebRtcBroadcaster(roomCode, stream) {
    if (!stream) return;
    const cleanRoom = String(roomCode).toUpperCase().trim();
    let broadcaster = mvmActiveBroadcasters.get(cleanRoom);
    if (!broadcaster) {
      broadcaster = { stream, peers: new Map(), iceQueues: new Map() };
      mvmActiveBroadcasters.set(cleanRoom, broadcaster);
    } else {
      if (broadcaster.stream && broadcaster.stream !== stream) {
        try { broadcaster.stream.getTracks().forEach(t => t.stop()); } catch (_) {}
      }
      broadcaster.stream = stream;
      if (!broadcaster.iceQueues) broadcaster.iceQueues = new Map();
    }

    // Impede o iOS Safari / Android Chrome de pausar a câmara ao fechar o modal
    attachBroadcasterKeepAlive(stream);

    if (typeof masterClient.sendWebRtcSignal === 'function') {
      masterClient.sendWebRtcSignal(cleanRoom, {
        type: 'broadcaster-ready',
        roomCode: cleanRoom,
        from: 'master'
      });
    } else if (masterClient.mqttClient && masterClient.mqttClient.connected) {
      const signalTopic = `${masterClient.mqttTopicPrefix || 'stagetimer_v10'}/${cleanRoom}/webrtc_signal`;
      masterClient.mqttClient.subscribe(signalTopic);
      masterClient.mqttClient.publish(signalTopic, JSON.stringify({
        type: 'broadcaster-ready',
        roomCode: cleanRoom,
        from: 'master'
      }));
    }
  }

  async function ensureBroadcasterStreamForRoom(room) {
    const cleanRoom = String(room || '').toUpperCase().trim();
    let broadcaster = mvmActiveBroadcasters.get(cleanRoom);
    if (broadcaster && broadcaster.stream && broadcaster.stream.getTracks().some(t => t.readyState === 'live')) {
      return broadcaster;
    }

    let videoCfg = stagesStateMap.get(cleanRoom)?.video;
    try {
      const rawVid = localStorage.getItem(`stagetimer_v10_video_${cleanRoom}`);
      if (rawVid) {
        const parsedVid = JSON.parse(rawVid);
        if (parsedVid && (!videoCfg || (parsedVid.updatedAt || 0) >= (videoCfg.updatedAt || 0))) {
          videoCfg = parsedVid;
        }
      }
    } catch (_) {}

    if (!videoCfg || !videoCfg.enabled || videoCfg.sourceType !== 'virtual_cam') return null;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;

    try {
      const savedDevId = videoCfg.deviceId || localStorage.getItem('stagetimer_master_vcam_device') || '';
      const constraints = savedDevId
        ? { video: { deviceId: { exact: savedDevId }, width: { ideal: 1920, min: 1280 }, height: { ideal: 1080, min: 720 }, frameRate: { ideal: 30 } }, audio: false }
        : { video: { width: { ideal: 1920, min: 1280 }, height: { ideal: 1080, min: 720 }, frameRate: { ideal: 30 } }, audio: false };
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      if (stream) {
        setupWebRtcBroadcaster(cleanRoom, stream);
        return mvmActiveBroadcasters.get(cleanRoom);
      }
    } catch (err) {
      console.warn('Erro ao reativar câmara para WebRTC:', err);
    }
    return null;
  }

  async function handleWebRtcSignalingMessage(topic, msg) {
    try {
      const match = topic.match(/\/([^/]+)\/webrtc_signal$/);
      if (!match) return;
      const room = match[1].toUpperCase();
      if (!msg || !msg.viewerId || msg.from === 'master') return;
      const viewerId = msg.viewerId;

      let broadcaster = mvmActiveBroadcasters.get(room);
      if (msg.type === 'viewer-join' && (!broadcaster || !broadcaster.stream || !broadcaster.stream.getTracks().some(t => t.readyState === 'live'))) {
        broadcaster = await ensureBroadcasterStreamForRoom(room);
      }
      if (!broadcaster || !broadcaster.stream) return;
      if (!broadcaster.iceQueues) broadcaster.iceQueues = new Map();

      if (msg.type === 'viewer-join') {
        const existingPc = broadcaster.peers.get(viewerId);
        if (existingPc) {
          if (existingPc._createdAt && (Date.now() - existingPc._createdAt < 3000) && existingPc.signalingState !== 'closed') {
            return;
          }
          try { existingPc.close(); } catch (_) {}
        }

        const pc = new RTCPeerConnection({
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' }
          ]
        });
        pc._createdAt = Date.now();
        broadcaster.peers.set(viewerId, pc);
        broadcaster.iceQueues.set(viewerId, []);

        broadcaster.stream.getTracks().forEach(track => pc.addTrack(track, broadcaster.stream));

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            masterClient.sendWebRtcSignal(room, {
              type: 'candidate',
              candidate: event.candidate,
              viewerId,
              from: 'master'
            });
          }
        };

        pc.createOffer().then(offer => pc.setLocalDescription(offer)).then(() => {
          masterClient.sendWebRtcSignal(room, {
            type: 'offer',
            offer: pc.localDescription,
            viewerId,
            from: 'master'
          });
        }).catch(err => console.warn('Erro ao criar offer WebRTC:', err));
      } else if (msg.type === 'answer' && msg.answer) {
        const pc = broadcaster.peers.get(viewerId);
        if (pc && pc.signalingState !== 'stable') {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.answer)).catch(() => {});
          const queue = broadcaster.iceQueues.get(viewerId) || [];
          broadcaster.iceQueues.set(viewerId, []);
          for (const cand of queue) {
            try { await pc.addIceCandidate(new RTCIceCandidate(cand)); } catch (_) {}
          }
        }
      } else if (msg.type === 'candidate' && msg.candidate) {
        const pc = broadcaster.peers.get(viewerId);
        if (pc) {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
          } else {
            const queue = broadcaster.iceQueues.get(viewerId) || [];
            queue.push(msg.candidate);
            broadcaster.iceQueues.set(viewerId, queue);
          }
        }
      }
    } catch (_) {}
  }

  masterClient.on('webrtc-signal', ({ topic, msg }) => {
    handleWebRtcSignalingMessage(topic, msg);
  });

  if ($mvmCloseBtn) $mvmCloseBtn.addEventListener('click', closeMasterVideoModal);
  if ($mvmCloseBtn2) $mvmCloseBtn2.addEventListener('click', closeMasterVideoModal);
  if ($mvmModal) {
    $mvmModal.addEventListener('click', (e) => {
      if (e.target === $mvmModal) closeMasterVideoModal();
    });
  }

  $mvmSourceTypeRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      updateMvmSourceTypeUI(radio.value);
      updateMvmLivePreview();
    });
  });

  if ($mvmRefreshCamsBtn) {
    $mvmRefreshCamsBtn.addEventListener('click', async () => {
      await enumerateMasterVideoDevices();
      updateMvmLivePreview();
    });
  }

  if ($mvmVcamSelect) {
    $mvmVcamSelect.addEventListener('change', () => {
      const devId = $mvmVcamSelect.value;
      if (devId) localStorage.setItem('stagetimer_master_vcam_device', devId);
      if ($mvmEnableToggle) $mvmEnableToggle.checked = true;
      updateMvmLivePreview();
    });
  }

  if ($mvmStreamUrl) {
    let urlTimer = null;
    $mvmStreamUrl.addEventListener('input', () => {
      if ($mvmEnableToggle && $mvmStreamUrl.value.trim()) {
        $mvmEnableToggle.checked = true;
      }
      clearTimeout(urlTimer);
      urlTimer = setTimeout(updateMvmLivePreview, 400);
    });
  }

  if ($mvmVdoLaunchBtn) {
    $mvmVdoLaunchBtn.addEventListener('click', () => {
      const stageSlug = (currentVideoStageCode || 'palco1').toLowerCase().replace(/[^a-z0-9]/g, '') || 'palco1';
      let streamId = '';
      const existingVal = ($mvmStreamUrl?.value || '').trim();
      const existingMatch = existingVal.match(/vdo\.ninja\/.*[?&](?:view|push)=([a-zA-Z0-9_-]+)/i);
      if (existingMatch && existingMatch[1]) {
        streamId = existingMatch[1];
      } else {
        streamId = `st_${stageSlug}_${Math.random().toString(36).substring(2, 7)}`;
      }

      const viewUrl = `https://vdo.ninja/?view=${encodeURIComponent(streamId)}&autoplay=1&cleanoutput=1&scale=100&codec=h264`;
      const pushUrl = `https://vdo.ninja/?push=${encodeURIComponent(streamId)}&webcam&width=1920&height=1080&fps=30&videobitrate=4000&minvideobitrate=2500&quality=0&codec=h264`;

      if ($mvmStreamUrl) {
        $mvmStreamUrl.value = viewUrl;
      }
      if ($mvmEnableToggle) {
        $mvmEnableToggle.checked = true;
      }
      updateMvmLivePreview();

      window.open(pushUrl, '_blank', 'noopener');

      const originalText = $mvmVdoLaunchBtn.textContent;
      $mvmVdoLaunchBtn.textContent = 'Link Preenchido! Inicie no VDO.Ninja';
      setTimeout(() => {
        $mvmVdoLaunchBtn.textContent = originalText;
      }, 3000);
    });
  }

  if ($mvmSaveBtn) {
    $mvmSaveBtn.addEventListener('click', async () => {
      if (!currentVideoStageCode) return;
      const enabled = $mvmEnableToggle ? $mvmEnableToggle.checked : true;
      const sourceType = document.querySelector('input[name="mvm-source-type"]:checked')?.value || 'virtual_cam';
      const rawUrl = $mvmStreamUrl ? $mvmStreamUrl.value.trim() : '';
      const chosenDevId = $mvmVcamSelect ? $mvmVcamSelect.value : '';
      const chosenOpt = $mvmVcamSelect && $mvmVcamSelect.selectedOptions ? $mvmVcamSelect.selectedOptions[0] : null;
      const chosenDevLabel = chosenOpt ? chosenOpt.textContent.replace(/^\[OBS Virtual Cam\]\s*|^\[Câmara\]\s*/i, '').trim() : '';

      if (chosenDevId) {
        localStorage.setItem('stagetimer_master_vcam_device', chosenDevId);
      }

      const videoConfig = {
        enabled,
        sourceType,
        url: formatEmbedUrl(rawUrl),
        deviceId: chosenDevId || '',
        deviceLabel: chosenDevLabel || '',
        label: currentVideoStageTitle || currentVideoStageCode
      };

      if (enabled && sourceType === 'virtual_cam') {
        if (!mvmMediaStream && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          try {
            mvmMediaStream = await navigator.mediaDevices.getUserMedia(
              chosenDevId ? { video: { deviceId: { exact: chosenDevId } }, audio: false } : { video: true, audio: false }
            );
          } catch (_) {}
        }
        if (mvmMediaStream) {
          setupWebRtcBroadcaster(currentVideoStageCode, mvmMediaStream);
          // Hand off ownership of stream to broadcaster so closeMasterVideoModal does NOT stop tracks!
          mvmMediaStream = null;
          if ($mvmPreviewVideo) $mvmPreviewVideo.srcObject = null;
        }
      } else {
        const oldBroadcaster = mvmActiveBroadcasters.get(currentVideoStageCode);
        if (oldBroadcaster) {
          if (oldBroadcaster.stream) {
            try { oldBroadcaster.stream.getTracks().forEach(t => t.stop()); } catch (_) {}
          }
          oldBroadcaster.peers.forEach(pc => { try { pc.close(); } catch (_) {} });
          mvmActiveBroadcasters.delete(currentVideoStageCode);
          if (mvmActiveBroadcasters.size === 0) attachBroadcasterKeepAlive(null);
        }
      }

      if (typeof masterClient.setRoomVideoConfig === 'function') {
        masterClient.setRoomVideoConfig(currentVideoStageCode, videoConfig);
      }

      const st = stagesStateMap.get(currentVideoStageCode) || { id: currentVideoStageCode, timers: [], activeTimerId: null };
      st.video = { ...(st.video || {}), ...videoConfig };
      stagesStateMap.set(currentVideoStageCode, st);

      closeMasterVideoModal();
      renderMultiview();
    });
  }

  if ($mvmDisableBtn) {
    $mvmDisableBtn.addEventListener('click', () => {
      if (!currentVideoStageCode) return;
      const videoConfig = { enabled: false };

      if (typeof masterClient.setRoomVideoConfig === 'function') {
        masterClient.setRoomVideoConfig(currentVideoStageCode, videoConfig);
      }

      const st = stagesStateMap.get(currentVideoStageCode);
      if (st) {
        st.video = { ...(st.video || {}), ...videoConfig };
      }

      const broadcaster = mvmActiveBroadcasters.get(currentVideoStageCode);
      if (broadcaster) {
        if (broadcaster.stream) {
          try { broadcaster.stream.getTracks().forEach(t => t.stop()); } catch (_) {}
        }
        broadcaster.peers.forEach(pc => { try { pc.close(); } catch (_) {} });
        mvmActiveBroadcasters.delete(currentVideoStageCode);
      }

      closeMasterVideoModal();
      renderMultiview();
    });
  }

  document.addEventListener('click', (e) => {
    const copyWatchBtn = e.target.closest('.btn-master-copy-watch');
    if (copyWatchBtn) {
      const room = decodeURIComponent(copyWatchBtn.dataset.room || '');
      const title = copyWatchBtn.dataset.title || room;
      if (room) {
        copyWatchLink(room, title, copyWatchBtn);
      }
      return;
    }

    const vidBtn = e.target.closest('.btn-master-stage-video');
    if (vidBtn) {
      const room = decodeURIComponent(vidBtn.dataset.room || '');
      const title = vidBtn.dataset.title || room;
      if (room) {
        openMasterVideoModal(room, title);
      }
    }

    const notifBtn = e.target.closest('.btn-master-stage-notif');
    if (notifBtn) {
      const room = decodeURIComponent(notifBtn.dataset.room || '');
      if (room) {
        openMasterNotifModal(room);
      }
    }
  });

  // ─── Master Notifications & Telegram Modal ──────────────────────────────
  const $masterNotifBtn = document.getElementById('master-notif-btn');
  const $masterNotifModal = document.getElementById('master-notifications-modal');
  const $masterNotifCloseTop = document.getElementById('master-notif-close-top');
  const $masterNotifCloseBtn = document.getElementById('master-notif-close-btn');
  const $masterNotifSaveBtn = document.getElementById('master-notif-save-btn');
  const $masterBrowserStatus = document.getElementById('master-browser-status');
  const $masterEnableBrowserBtn = document.getElementById('master-btn-enable-browser-notif');

  const $masterNotifStageSelect = document.getElementById('master-notif-stage-select');
  const $masterNotifStageBadge = document.getElementById('master-notif-stage-badge');
  const $masterTgApplyAll = document.getElementById('master-tg-apply-all-stages');

  const $masterTgEnabled = document.getElementById('master-tg-enabled');
  const $masterTgToken = document.getElementById('master-tg-token');
  const $masterTgChat = document.getElementById('master-tg-chat');
  const $masterTgSender = document.getElementById('master-tg-sender');
  const $masterTgAlert5m = document.getElementById('master-tg-alert-5m');
  const $masterTgAlert1m = document.getElementById('master-tg-alert-1m');
  const $masterTgAlertEnd = document.getElementById('master-tg-alert-end');
  const $masterTgAlertRegieCall = document.getElementById('master-tg-alert-regie-call');
  const $masterTgAlertRegieMsg = document.getElementById('master-tg-alert-regie-msg');
  const $masterTgAlertCues = document.getElementById('master-tg-alert-cues');
  const $masterTgAlertUrgent = document.getElementById('master-tg-alert-urgent');
  const $masterTgTestBtn = document.getElementById('master-tg-btn-test');
  const $masterTgFeedback = document.getElementById('master-tg-feedback');

  let currentNotifStageCode = masterClient.cleanRoom || 'PALCO1';

  function updateMasterBrowserStatus() {
    if (!window.StageTimerNotifications) return;
    const perm = window.StageTimerNotifications.getBrowserPermission();
    const ico = window.stIcon || (() => '');
    if ($masterBrowserStatus) {
      if (perm === 'granted') {
        $masterBrowserStatus.textContent = 'Ativas';
        $masterBrowserStatus.style.background = 'rgba(0, 184, 148, 0.2)';
        $masterBrowserStatus.style.color = '#55efc4';
        if ($masterEnableBrowserBtn) $masterEnableBrowserBtn.innerHTML = `${ico('check')} Notificações Ativas Neste Dispositivo`;
      } else if (perm === 'denied') {
        $masterBrowserStatus.textContent = 'Bloqueadas';
        $masterBrowserStatus.style.background = 'rgba(214, 48, 49, 0.2)';
        $masterBrowserStatus.style.color = '#ff7675';
        if ($masterEnableBrowserBtn) $masterEnableBrowserBtn.innerHTML = `${ico('alert-triangle')} Desbloquear nas Definições do Browser`;
      } else {
        $masterBrowserStatus.textContent = 'Desativadas';
        $masterBrowserStatus.style.background = 'rgba(253, 203, 110, 0.2)';
        $masterBrowserStatus.style.color = '#ffeaa7';
        if ($masterEnableBrowserBtn) $masterEnableBrowserBtn.innerHTML = `${ico('bell')} Ativar Notificações Neste Dispositivo`;
      }
    }
  }

  function populateMasterNotifStageSelector(selectedRoom) {
    if (!$masterNotifStageSelect) return;
    const events = masterClient.getEventsList();
    let optionsHtml = '';
    const allStages = [];

    if (events.length === 0) {
      const defRoom = masterClient.cleanRoom || 'PALCO1';
      optionsHtml = `<option value="${escapeHtml(defRoom)}">Palco Padrão (${escapeHtml(defRoom)})</option>`;
      allStages.push(defRoom);
    } else {
      events.forEach(ev => {
        const isTheatre = ev.eventType === 'theatre';
        const evTitle = ev.title || ev.code;
        if (Array.isArray(ev.stages) && ev.stages.length > 0) {
          optionsHtml += `<optgroup label="${escapeHtml(evTitle)} (${escapeHtml(ev.code)})">`;
          ev.stages.forEach(st => {
            const stName = st.name || st.code;
            const code = String(st.code || '').toUpperCase().trim();
            if (code) {
              allStages.push(code);
              optionsHtml += `<option value="${escapeHtml(code)}">${escapeHtml(stName)} (${escapeHtml(code)})</option>`;
            }
          });
          optionsHtml += `</optgroup>`;
        } else {
          const code = String(ev.code || '').toUpperCase().trim();
          allStages.push(code);
          optionsHtml += `<option value="${escapeHtml(code)}">${escapeHtml(evTitle)} (${escapeHtml(code)})</option>`;
        }
      });
    }

    $masterNotifStageSelect.innerHTML = optionsHtml;

    const cleanSelected = String(selectedRoom || '').toUpperCase().trim();
    const target = cleanSelected && allStages.includes(cleanSelected)
      ? cleanSelected
      : (allStages.length > 0 ? allStages[0] : (masterClient.cleanRoom || 'PALCO1'));

    $masterNotifStageSelect.value = target;
    currentNotifStageCode = target;
    if ($masterNotifStageBadge) {
      $masterNotifStageBadge.textContent = target;
    }
  }

  function populateMasterNotifForm(stageCode) {
    const code = String(stageCode || currentNotifStageCode || masterClient.cleanRoom || 'PALCO1').toUpperCase().trim();
    currentNotifStageCode = code;

    if ($masterNotifStageSelect && $masterNotifStageSelect.value !== code) {
      $masterNotifStageSelect.value = code;
    }
    if ($masterNotifStageBadge) {
      $masterNotifStageBadge.textContent = code;
    }

    updateMasterBrowserStatus();

    let tg = null;
    if (typeof masterClient.getRoomTelegramConfig === 'function') {
      tg = masterClient.getRoomTelegramConfig(code);
    }
    if (!tg || Object.keys(tg).length === 0) {
      const mapState = stagesStateMap.get(code);
      if (mapState?.integrations?.telegram) {
        tg = mapState.integrations.telegram;
      } else {
        try {
          const raw = localStorage.getItem(`stagetimer_v10_state_${code}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            tg = parsed.integrations?.telegram;
          }
        } catch (_) {}
      }
    }
    if (!tg) tg = {};

    if ($masterTgEnabled) $masterTgEnabled.checked = !!tg.enabled;
    if ($masterTgToken) $masterTgToken.value = tg.botToken || '';
    if ($masterTgChat) $masterTgChat.value = tg.chatId || '';
    if ($masterTgSender) $masterTgSender.value = tg.senderName || '';
    if ($masterTgAlert5m) $masterTgAlert5m.checked = tg.alert5m !== false;
    if ($masterTgAlert1m) $masterTgAlert1m.checked = tg.alert1m !== false;
    if ($masterTgAlertEnd) $masterTgAlertEnd.checked = tg.alertEnd !== false;
    if ($masterTgAlertRegieCall) $masterTgAlertRegieCall.checked = tg.alertRegieCalls !== false;
    if ($masterTgAlertRegieMsg) $masterTgAlertRegieMsg.checked = tg.alertRegieMsg !== false;
    if ($masterTgAlertCues) $masterTgAlertCues.checked = tg.alertCues === true; // Deixas desativadas por defeito
    if ($masterTgAlertUrgent) $masterTgAlertUrgent.checked = tg.alertUrgent !== false;
    if ($masterTgFeedback) $masterTgFeedback.textContent = '';
    if ($masterTgApplyAll) $masterTgApplyAll.checked = false;

    if ($masterTgTestBtn) {
      $masterTgTestBtn.textContent = `Testar Envio Telegram (${code})`;
    }
  }

  function openMasterNotifModal(room) {
    populateMasterNotifStageSelector(room);
    populateMasterNotifForm(room);
    if ($masterNotifModal) $masterNotifModal.style.display = 'flex';
  }

  if ($masterNotifStageSelect) {
    $masterNotifStageSelect.addEventListener('change', (e) => {
      populateMasterNotifForm(e.target.value);
    });
  }

  if ($masterNotifBtn && $masterNotifModal) {
    $masterNotifBtn.addEventListener('click', () => {
      openMasterNotifModal(currentNotifStageCode);
    });
  }

  const closeMasterModal = () => {
    if ($masterNotifModal) $masterNotifModal.style.display = 'none';
  };
  if ($masterNotifCloseTop) $masterNotifCloseTop.addEventListener('click', closeMasterModal);
  if ($masterNotifCloseBtn) $masterNotifCloseBtn.addEventListener('click', closeMasterModal);
  if ($masterNotifModal) {
    $masterNotifModal.addEventListener('click', (e) => {
      if (e.target === $masterNotifModal) closeMasterModal();
    });
  }

  if ($masterEnableBrowserBtn) {
    $masterEnableBrowserBtn.addEventListener('click', async () => {
      if (!window.StageTimerNotifications) return;
      const res = await window.StageTimerNotifications.requestBrowserPermission();
      updateMasterBrowserStatus();
      showToast(res.message, res.status === 'granted' ? 'success' : 'warn');
    });
  }

  if ($masterNotifSaveBtn) {
    $masterNotifSaveBtn.addEventListener('click', () => {
      const targetRoom = currentNotifStageCode || masterClient.cleanRoom || 'PALCO1';
      const tgConfig = {
        enabled: $masterTgEnabled ? $masterTgEnabled.checked : false,
        botToken: $masterTgToken ? $masterTgToken.value.trim() : '',
        chatId: $masterTgChat ? $masterTgChat.value.trim() : '',
        senderName: $masterTgSender ? $masterTgSender.value.trim() : '',
        alert5m: $masterTgAlert5m ? $masterTgAlert5m.checked : true,
        alert1m: $masterTgAlert1m ? $masterTgAlert1m.checked : true,
        alertEnd: $masterTgAlertEnd ? $masterTgAlertEnd.checked : true,
        alertRegieCalls: $masterTgAlertRegieCall ? $masterTgAlertRegieCall.checked : true,
        alertRegieMsg: $masterTgAlertRegieMsg ? $masterTgAlertRegieMsg.checked : true,
        alertCues: $masterTgAlertCues ? $masterTgAlertCues.checked : false,
        alertUrgent: $masterTgAlertUrgent ? $masterTgAlertUrgent.checked : true
      };

      if (typeof masterClient.setRoomTelegramConfig === 'function') {
        masterClient.setRoomTelegramConfig(targetRoom, tgConfig);
      } else if (typeof masterClient.setTelegramConfig === 'function' && targetRoom === masterClient.cleanRoom) {
        masterClient.setTelegramConfig(tgConfig);
      }

      const st = stagesStateMap.get(targetRoom) || { id: targetRoom, timers: [], activeTimerId: null };
      if (!st.integrations) st.integrations = {};
      st.integrations.telegram = { ...(st.integrations.telegram || {}), ...tgConfig };
      stagesStateMap.set(targetRoom, st);

      let replicatedCount = 0;
      if ($masterTgApplyAll && $masterTgApplyAll.checked) {
        const events = masterClient.getEventsList();
        const parentEv = events.find(ev => {
          if (ev.code === targetRoom) return true;
          if (Array.isArray(ev.stages) && ev.stages.some(s => s.code === targetRoom)) return true;
          return false;
        });

        const stagesToReplicate = [];
        if (parentEv && Array.isArray(parentEv.stages) && parentEv.stages.length > 0) {
          parentEv.stages.forEach(s => {
            if (s.code && s.code !== targetRoom) stagesToReplicate.push(s.code);
          });
        }

        stagesToReplicate.forEach(subRoom => {
          if (typeof masterClient.setRoomTelegramConfig === 'function') {
            masterClient.setRoomTelegramConfig(subRoom, tgConfig);
          }
          const subSt = stagesStateMap.get(subRoom) || { id: subRoom, timers: [], activeTimerId: null };
          if (!subSt.integrations) subSt.integrations = {};
          subSt.integrations.telegram = { ...(subSt.integrations.telegram || {}), ...tgConfig };
          stagesStateMap.set(subRoom, subSt);
          replicatedCount++;
        });
      }

      const msg = replicatedCount > 0
        ? `Alertas guardados para ${targetRoom} e replicados para +${replicatedCount} palco(s)!`
        : `Alertas guardados com sucesso para ${targetRoom}!`;
      showToast(msg, 'success');
      closeMasterModal();
    });
  }

  if ($masterTgTestBtn) {
    $masterTgTestBtn.addEventListener('click', async () => {
      if (!window.StageTimerNotifications) return;
      const token = $masterTgToken ? $masterTgToken.value.trim() : '';
      const chat = $masterTgChat ? $masterTgChat.value.trim() : '';

      if (!token || !chat) {
        if ($masterTgFeedback) {
          $masterTgFeedback.textContent = 'Preencha o Token e o Chat ID';
          $masterTgFeedback.style.color = '#ff7675';
        }
        return;
      }

      if ($masterTgFeedback) {
        $masterTgFeedback.textContent = 'A enviar teste...';
        $masterTgFeedback.style.color = '#74b9ff';
      }

      const stageName = currentNotifStageCode || masterClient?.cleanRoom || 'Super Régie Master';
      const sender = $masterTgSender ? $masterTgSender.value.trim() : '';
      const result = await window.StageTimerNotifications.testTelegram(token, chat, stageName, sender);
      if (result.success) {
        if ($masterTgFeedback) {
          $masterTgFeedback.textContent = 'Mensagem entregue no Telegram!';
          $masterTgFeedback.style.color = '#55efc4';
        }
        showToast(`Teste de Telegram enviado com sucesso para ${stageName}!`, 'success');
      } else {
        if ($masterTgFeedback) {
          $masterTgFeedback.textContent = (result.error || 'Falha ao enviar');
          $masterTgFeedback.style.color = '#ff7675';
        }
      }
    });
  }

  // Initialize event watcher on master
  if (window.StageTimerNotifications && masterClient) {
    window.StageTimerNotifications.initWatcher(masterClient, 'master');
  }

  // ─── Organization & RBAC Management Modal ──────────────────────────
  const $orgModal = document.getElementById('master-org-modal');
  const $orgBtn = document.getElementById('master-org-btn');
  const $orgCloseX = document.getElementById('master-org-close-x');
  const $orgCancelBtn = document.getElementById('master-org-cancel-btn');
  const $orgSaveBtn = document.getElementById('master-org-save-btn');
  const $orgClearBtn = document.getElementById('master-org-clear-btn');
  const $orgNameInput = document.getElementById('org-name-input');
  const $orgCodeInput = document.getElementById('org-code-input');
  const $orgPlanSelect = document.getElementById('org-plan-select');

  function openOrgModal() {
    if (!$orgModal) return;
    const prof = masterClient.getOrganizationProfile ? masterClient.getOrganizationProfile() : { name: '', code: '', plan: 'festival_enterprise' };
    if ($orgNameInput) $orgNameInput.value = prof.name || '';
    if ($orgCodeInput) $orgCodeInput.value = prof.code || '';
    if ($orgPlanSelect) $orgPlanSelect.value = prof.plan || 'festival_enterprise';
    $orgModal.style.display = 'flex';
  }

  function closeOrgModal() {
    if ($orgModal) $orgModal.style.display = 'none';
  }

  if ($orgBtn) $orgBtn.addEventListener('click', openOrgModal);
  if ($orgCloseX) $orgCloseX.addEventListener('click', closeOrgModal);
  if ($orgCancelBtn) $orgCancelBtn.addEventListener('click', closeOrgModal);

  if ($orgSaveBtn) {
    $orgSaveBtn.addEventListener('click', () => {
      const name = $orgNameInput ? $orgNameInput.value.trim() : '';
      const code = $orgCodeInput ? $orgCodeInput.value.trim().toUpperCase() : '';
      const plan = $orgPlanSelect ? $orgPlanSelect.value : 'festival_enterprise';

      masterClient.setOrganizationProfile({ name, code, plan });
      showToast('Configurações da Organização guardadas!', 'success');
      closeOrgModal();

      setTimeout(() => {
        window.location.reload();
      }, 500);
    });
  }

  if ($orgClearBtn) {
    $orgClearBtn.addEventListener('click', () => {
      if (!confirm('Deseja repor o namespace para Global (sem isolamento)?')) return;
      masterClient.setOrganizationProfile({ name: 'ShowFlow Global', code: '', plan: 'festival_enterprise' });
      showToast('Namespace reposto para Global.', 'info');
      closeOrgModal();
      setTimeout(() => {
        window.location.reload();
      }, 500);
    });
  }

  // Copy RBAC invite links
  if ($orgModal) {
    $orgModal.querySelectorAll('.btn-copy-invite').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const role = e.currentTarget.getAttribute('data-role');
        const activeStage = ($masterEventSelect?.value || sessionStorage.getItem('stagetimer_active_room') || localStorage.getItem('stagetimer_device_room') || 'PALCO1').toUpperCase();
        const links = masterClient.generateTeamInviteLinks ? masterClient.generateTeamInviteLinks(activeStage) : {};
        const targetUrl = links[role] || window.location.href;

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(targetUrl).then(() => {
            showToast('Link copiado para a área de transferência!', 'success');
          }).catch(() => {
            prompt('Copie o link de convite:', targetUrl);
          });
        } else {
          prompt('Copie o link de convite:', targetUrl);
        }
      });
    });
  }

  // Initial Boot
  preloadLocalStagesState();
  masterClient.connect();
  renderEventsManager();
  renderDevicesList();
  renderMultiview();
})();
