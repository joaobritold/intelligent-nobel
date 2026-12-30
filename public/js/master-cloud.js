/**
 * ShowFlow — Master / Organizer Cloud Console Extension (v2.33)
 * Adds Supabase-backed:
 *  - Global Master (joaobrito.ld@gmail.com) vs Event Organizer scope
 *  - TV / Dedicated PC Pairing (QR code claim & 6-digit code)
 *  - Paired TVs management (edit stage/mode, revoke/unpair)
 *  - Per-event Team Email RBAC (Organizer, Controller, Operator, DC, Tech)
 *  - Event Lifecycle: End event (auto-unpairs all TVs) / Reopen event
 */
(function () {
  if (!window.ShowFlowCloud) return;

  let sessionState = null;
  let cloudEvents = [];
  let pairedDevices = [];
  let activeTeamEvent = null;
  let editingTvDevice = null;

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function showCloudToast(msg, kind = 'success') {
    const el = document.getElementById('master-toast');
    if (!el) return;
    el.textContent = msg;
    el.className = `master-toast visible toast-${kind}`;
    setTimeout(() => { el.classList.remove('visible'); }, 3500);
  }

  function roleLabel(role) {
    return ({
      organizer: 'Organizador',
      controller: 'Programador',
      operator: 'Operador',
      dc: 'Direção de Cena',
      tech: 'Técnico'
    })[role] || role;
  }

  function viewModeLabel(mode, extra) {
    if (mode === 'viewer') return 'Modo Palco';
    if (mode === 'lineup') return 'Modo Lista';
    if (mode === 'regies') return extra === 'stage' ? 'Régies (Palco)' : 'Régies (FOH)';
    if (mode === 'cue-station') return `Posto Técnico (${extra || 'Som'})`;
    if (mode === 'dc') return 'Modo Jess (DC)';
    if (mode === 'watch') return 'Apple Watch';
    return mode || 'Modo Palco';
  }

  function sendMqttUnpair(deviceUuids, namespace = '') {
    if (!Array.isArray(deviceUuids) || deviceUuids.length === 0) return;
    try {
      if (typeof mqtt === 'undefined') return;
      const prefix = namespace ? `stagetimer_v10/${namespace}` : 'stagetimer_v10';
      const client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { connectTimeout: 4000 });
      client.on('connect', () => {
        deviceUuids.forEach(uuid => {
          if (!uuid) return;
          const payload = JSON.stringify({
            sender: 'cloud_master',
            sentAt: Date.now(),
            targetUuid: uuid,
            action: 'unpair_device',
            revoke: true
          });
          client.publish(`${prefix}/_cmd/${uuid}`, payload, { qos: 0, retain: false });
          client.publish(`stagetimer_v10/_cmd/${uuid}`, payload, { qos: 0, retain: false });
        });
        setTimeout(() => { try { client.end(); } catch (_) {} }, 1000);
      });
    } catch (_) {}
  }

  function sendMqttNavigate(deviceUuid, namespace, url, room) {
    try {
      if (typeof mqtt === 'undefined' || !deviceUuid) return;
      const prefix = namespace ? `stagetimer_v10/${namespace}` : 'stagetimer_v10';
      const client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { connectTimeout: 4000 });
      client.on('connect', () => {
        const payload = JSON.stringify({
          sender: 'cloud_master',
          sentAt: Date.now(),
          targetUuid: deviceUuid,
          action: 'navigate',
          url,
          room
        });
        client.publish(`${prefix}/_cmd/${deviceUuid}`, payload, { qos: 0, retain: false });
        client.publish(`stagetimer_v10/_cmd/${deviceUuid}`, payload, { qos: 0, retain: false });
        setTimeout(() => { try { client.end(); } catch (_) {} }, 800);
      });
    } catch (_) {}
  }

  function injectHeaderAndSections() {
    // 1. Header quick buttons
    const quickBtns = document.querySelector('.master-header-quick-btns');
    if (quickBtns && !document.getElementById('mc-open-pair-btn')) {
      const pairBtn = document.createElement('button');
      pairBtn.id = 'mc-open-pair-btn';
      pairBtn.type = 'button';
      pairBtn.className = 'btn btn-sm btn-primary';
      pairBtn.style.fontWeight = '700';
      pairBtn.textContent = '+ Vincular TV';
      pairBtn.addEventListener('click', () => openPairModal(''));
      quickBtns.insertBefore(pairBtn, quickBtns.firstChild);
    }

    // 2. Paired TVs panel inside section-devices
    const secDevices = document.getElementById('section-devices');
    if (secDevices && !document.getElementById('mc-paired-tvs-panel')) {
      const panel = document.createElement('div');
      panel.id = 'mc-paired-tvs-panel';
      panel.style.cssText = 'background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: 6px; padding: 14px; margin-bottom: 14px;';
      panel.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <div>
            <div style="font-weight:700; font-size:0.95rem; color:#f4f4f5;">TVs & Ecrãs Dedicados Vinculados (Cloud)</div>
            <div style="font-size:0.76rem; color:var(--text-secondary);">Configurados por QR Code ou código de 6 dígitos • Mantêm-se ativos durante todo o evento.</div>
          </div>
          <button type="button" id="mc-panel-pair-btn" class="btn btn-sm btn-primary">+ Vincular TV (6 dígitos)</button>
        </div>
        <div id="mc-paired-tvs-list" style="display:grid; grid-template-columns:repeat(auto-fill,minmax(260px,1fr)); gap:8px;">
          <div style="font-size:0.8rem; color:var(--text-muted);">A carregar TVs vinculadas...</div>
        </div>
      `;
      const devList = document.getElementById('master-devices-list');
      secDevices.insertBefore(panel, devList || null);
      document.getElementById('mc-panel-pair-btn')?.addEventListener('click', () => openPairModal(''));
    }

    // 3. Cloud Events panel inside section-events
    const secEvents = document.getElementById('section-events');
    if (secEvents && !document.getElementById('mc-cloud-events-panel')) {
      const panel = document.createElement('div');
      panel.id = 'mc-cloud-events-panel';
      panel.style.cssText = 'background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: 6px; padding: 14px; margin-bottom: 14px;';
      panel.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <div>
            <div id="mc-events-title" style="font-weight:700; font-size:0.95rem; color:#f4f4f5;">Projetos & Eventos (Supabase)</div>
            <div style="font-size:0.76rem; color:var(--text-secondary);">Gestão de acessos por email, código de 4 dígitos para Régies e encerramento automático das TVs.</div>
          </div>
          <button type="button" id="mc-refresh-cloud-btn" class="btn btn-sm">Atualizar</button>
        </div>
        <div id="mc-cloud-events-list" style="display:flex; flex-direction:column; gap:8px;">
          <div style="font-size:0.8rem; color:var(--text-muted);">A carregar projetos...</div>
        </div>
      `;
      const evList = document.getElementById('master-events-list');
      secEvents.insertBefore(panel, evList || null);
      document.getElementById('mc-refresh-cloud-btn')?.addEventListener('click', refreshAll);
    }

    // 4. Pair TV Modal
    if (!document.getElementById('mc-pair-modal')) {
      const modal = document.createElement('div');
      modal.id = 'mc-pair-modal';
      modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(9,9,11,0.88); z-index:10050; align-items:center; justify-content:center; padding:16px;';
      modal.innerHTML = `
        <div style="background:var(--bg-secondary); border:1px solid var(--border-light); border-radius:8px; max-width:440px; width:100%; padding:20px; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <h3 id="mc-pair-modal-title" style="margin:0; font-size:1.1rem; font-weight:700;">Vincular TV / Ecrã Dedicado</h3>
            <button type="button" id="mc-pair-close" class="btn btn-sm">✕</button>
          </div>
          <div id="mc-pair-code-wrap">
            <label style="display:block; font-size:0.75rem; color:var(--text-secondary); margin-bottom:4px;">Código de 6 dígitos mostrado na TV</label>
            <input id="mc-pair-code" class="input" maxlength="7" inputmode="numeric" placeholder="000000" style="width:100%; text-align:center; font-family:var(--font-mono); font-size:1.6rem; font-weight:800; letter-spacing:0.25em;">
          </div>
          <div>
            <label style="display:block; font-size:0.75rem; color:var(--text-secondary); margin-bottom:4px;">Nome do Ecrã / TV</label>
            <input id="mc-pair-name" class="input" placeholder="Ex: TV Camarim 1, Monitor Palco" style="width:100%;">
          </div>
          <div>
            <label style="display:block; font-size:0.75rem; color:var(--text-secondary); margin-bottom:4px;">Evento / Projeto</label>
            <select id="mc-pair-event" class="input" style="width:100%;"></select>
          </div>
          <div>
            <label style="display:block; font-size:0.75rem; color:var(--text-secondary); margin-bottom:4px;">Palco</label>
            <select id="mc-pair-stage" class="input" style="width:100%;"></select>
          </div>
          <div>
            <label style="display:block; font-size:0.75rem; color:var(--text-secondary); margin-bottom:4px;">Modo do Ecrã</label>
            <select id="mc-pair-mode" class="input" style="width:100%;">
              <option value="viewer">Modo Palco (Timer gigante)</option>
              <option value="lineup">Modo Lista (Lineup / Camarim)</option>
              <option value="regies:foh">Modo Régies — FOH</option>
              <option value="regies:stage">Modo Régies — Palco</option>
              <option value="cue-station:Som">Posto Técnico — SOM</option>
              <option value="cue-station:Luz">Posto Técnico — LUZ</option>
              <option value="cue-station:Vídeo">Posto Técnico — VÍDEO</option>
              <option value="cue-station:Maquinaria">Posto Técnico — MAQUINARIA</option>
              <option value="cue-station:Coxias">Posto Técnico — COXIAS</option>
              <option value="dc">Modo Jess (Direção de Cena)</option>
              <option value="watch">Apple Watch</option>
            </select>
          </div>
          <div id="mc-pair-err" style="color:#f87171; font-size:0.8rem; font-weight:600; min-height:1em;"></div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" id="mc-pair-cancel" class="btn btn-sm">Cancelar</button>
            <button type="button" id="mc-pair-submit" class="btn btn-sm btn-primary" style="font-weight:700;">Ativar TV</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const close = () => { modal.style.display = 'none'; editingTvDevice = null; };
      document.getElementById('mc-pair-close')?.addEventListener('click', close);
      document.getElementById('mc-pair-cancel')?.addEventListener('click', close);
      document.getElementById('mc-pair-event')?.addEventListener('change', populatePairStages);
      document.getElementById('mc-pair-submit')?.addEventListener('click', submitPairModal);
    }

    // 5. Team & Access Emails Modal
    if (!document.getElementById('mc-team-modal')) {
      const modal = document.createElement('div');
      modal.id = 'mc-team-modal';
      modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(9,9,11,0.88); z-index:10050; align-items:center; justify-content:center; padding:16px;';
      modal.innerHTML = `
        <div style="background:var(--bg-secondary); border:1px solid var(--border-light); border-radius:8px; max-width:540px; width:100%; max-height:90dvh; overflow-y:auto; padding:20px; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <h3 id="mc-team-title" style="margin:0; font-size:1.1rem; font-weight:700;">Equipa & Acessos</h3>
              <div id="mc-team-sub" style="font-size:0.75rem; color:var(--text-secondary);"></div>
            </div>
            <button type="button" id="mc-team-close" class="btn btn-sm">✕</button>
          </div>

          <div style="background:var(--bg-primary); border:1px solid var(--border); border-radius:6px; padding:10px 12px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <div>
              <div style="font-size:0.7rem; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Código Régies FOH / Palco (4 dígitos)</div>
              <div id="mc-team-pin-val" style="font-family:var(--font-mono); font-size:1.4rem; font-weight:800; color:#fde047; letter-spacing:0.2em;">----</div>
            </div>
            <button type="button" id="mc-team-copy-pin" class="btn btn-sm">Copiar Código</button>
          </div>

          <form id="mc-team-add-form" style="display:grid; grid-template-columns:1fr 1fr; gap:8px; background:var(--bg-primary); border:1px solid var(--border); border-radius:6px; padding:12px;">
            <input id="mc-member-email" class="input" type="email" placeholder="email@exemplo.com" required style="grid-column:span 2; width:100%;">
            <input id="mc-member-name" class="input" type="text" placeholder="Nome (ex: Ana Som)" style="width:100%;">
            <select id="mc-member-role" class="input" style="width:100%;"></select>
            <input id="mc-member-dept" class="input" type="text" placeholder="Departamento (opcional: Som/Luz...)" style="grid-column:span 2; width:100%;">
            <button type="submit" id="mc-member-add-btn" class="btn btn-sm btn-primary" style="grid-column:span 2; font-weight:700;">+ Autorizar Email</button>
          </form>

          <div id="mc-team-err" style="color:#f87171; font-size:0.78rem; font-weight:600; min-height:1em;"></div>

          <div id="mc-team-list" style="display:flex; flex-direction:column; gap:6px;"></div>
        </div>
      `;
      document.body.appendChild(modal);

      document.getElementById('mc-team-close')?.addEventListener('click', () => { modal.style.display = 'none'; });
      document.getElementById('mc-team-copy-pin')?.addEventListener('click', async () => {
        const pin = document.getElementById('mc-team-pin-val')?.textContent || '';
        try { await navigator.clipboard.writeText(pin); showCloudToast(`Código Régies ${pin} copiado!`); } catch (_) {}
      });
      document.getElementById('mc-team-add-form')?.addEventListener('submit', submitAddMember);
    }
  }

  function populatePairStages() {
    const evSel = document.getElementById('mc-pair-event');
    const stSel = document.getElementById('mc-pair-stage');
    if (!evSel || !stSel) return;
    const ev = cloudEvents.find(e => e.id === evSel.value);
    const stages = ev && Array.isArray(ev.stages) && ev.stages.length > 0
      ? ev.stages
      : (ev ? [{ code: ev.code, name: ev.title }] : []);
    stSel.innerHTML = stages.map(s => `<option value="${esc(s.code)}">${esc(s.name || s.code)} (${esc(s.code)})</option>`).join('');
  }

  function openPairModal(prefillCode = '', existingDevice = null) {
    const modal = document.getElementById('mc-pair-modal');
    const title = document.getElementById('mc-pair-modal-title');
    const codeWrap = document.getElementById('mc-pair-code-wrap');
    const codeIn = document.getElementById('mc-pair-code');
    const nameIn = document.getElementById('mc-pair-name');
    const evSel = document.getElementById('mc-pair-event');
    const modeSel = document.getElementById('mc-pair-mode');
    const errEl = document.getElementById('mc-pair-err');
    const subBtn = document.getElementById('mc-pair-submit');
    if (!modal || !evSel) return;

    editingTvDevice = existingDevice || null;
    if (errEl) errEl.textContent = '';

    const activeOrgEvents = cloudEvents.filter(e => e.status === 'active' && e.isOrganizer);
    evSel.innerHTML = activeOrgEvents.map(e => `<option value="${esc(e.id)}">${esc(e.title)}</option>`).join('');

    if (existingDevice) {
      if (title) title.textContent = `Configurar TV: ${existingDevice.device_name || existingDevice.pairing_code}`;
      if (codeWrap) codeWrap.style.display = 'none';
      if (nameIn) nameIn.value = existingDevice.device_name || '';
      if (existingDevice.event_id) evSel.value = existingDevice.event_id;
      populatePairStages();
      const stSel = document.getElementById('mc-pair-stage');
      if (stSel && existingDevice.stage_code) stSel.value = existingDevice.stage_code;
      const modeKey = existingDevice.station_extra
        ? `${existingDevice.view_mode}:${existingDevice.station_extra}`
        : (existingDevice.view_mode || 'viewer');
      if (modeSel) modeSel.value = modeKey;
      if (subBtn) subBtn.textContent = 'Guardar Alterações';
    } else {
      if (title) title.textContent = 'Vincular TV / Ecrã Dedicado';
      if (codeWrap) codeWrap.style.display = '';
      if (codeIn) codeIn.value = String(prefillCode || '').replace(/\D/g, '').slice(0, 6);
      if (nameIn) nameIn.value = '';
      const activeEvId = localStorage.getItem('stagetimer_active_event_id') || '';
      if (activeEvId && activeOrgEvents.some(e => e.id === activeEvId)) evSel.value = activeEvId;
      populatePairStages();
      if (modeSel) modeSel.value = 'viewer';
      if (subBtn) subBtn.textContent = 'Ativar TV';
    }

    modal.style.display = 'flex';
    if (!existingDevice && !prefillCode && codeIn) {
      setTimeout(() => { try { codeIn.focus(); } catch (_) {} }, 50);
    } else if (nameIn) {
      setTimeout(() => { try { nameIn.focus(); } catch (_) {} }, 50);
    }
  }

  async function submitPairModal() {
    const evSel = document.getElementById('mc-pair-event');
    const stSel = document.getElementById('mc-pair-stage');
    const modeSel = document.getElementById('mc-pair-mode');
    const nameIn = document.getElementById('mc-pair-name');
    const codeIn = document.getElementById('mc-pair-code');
    const errEl = document.getElementById('mc-pair-err');
    const subBtn = document.getElementById('mc-pair-submit');

    const eventId = evSel?.value || '';
    const stageCode = stSel?.value || '';
    const rawMode = modeSel?.value || 'viewer';
    const [viewMode, stationExtra = ''] = rawMode.split(':');
    const deviceName = (nameIn?.value || '').trim();

    if (!eventId) {
      if (errEl) errEl.textContent = 'Crie ou selecione primeiro um evento ativo.';
      return;
    }

    if (subBtn) subBtn.disabled = true;
    if (errEl) errEl.textContent = '';

    try {
      let res;
      if (editingTvDevice) {
        res = await window.ShowFlowCloud.updateTvPairing({
          deviceUuid: editingTvDevice.device_uuid,
          eventId,
          stageCode,
          viewMode,
          deviceName,
          stationExtra
        });
        if (res && res.ok) {
          const url = window.ShowFlowCloud.buildTargetUrlForPairing({
            view_mode: viewMode,
            stage_code: stageCode,
            namespace: res.namespace,
            station_extra: stationExtra
          });
          sendMqttNavigate(editingTvDevice.device_uuid, res.namespace, url, stageCode);
          showCloudToast('TV atualizada com sucesso!');
        }
      } else {
        const code = (codeIn?.value || '').replace(/\D/g, '');
        if (code.length !== 6) {
          if (errEl) errEl.textContent = 'Introduza os 6 dígitos mostrados na TV.';
          return;
        }
        res = await window.ShowFlowCloud.claimTvPairing({
          code,
          eventId,
          stageCode,
          viewMode,
          deviceName,
          stationExtra
        });
        if (res && res.ok) {
          showCloudToast(`TV "${res.device_name}" vinculada com sucesso!`);
        }
      }

      if (!res || !res.ok) {
        if (errEl) errEl.textContent = res?.error || 'Não foi possível configurar a TV.';
        return;
      }

      document.getElementById('mc-pair-modal').style.display = 'none';
      editingTvDevice = null;
      await refreshAll();
    } finally {
      if (subBtn) subBtn.disabled = false;
    }
  }

  async function openTeamModal(ev) {
    activeTeamEvent = ev;
    const modal = document.getElementById('mc-team-modal');
    if (!modal) return;
    document.getElementById('mc-team-title').textContent = `Equipa & Acessos — ${ev.title}`;
    document.getElementById('mc-team-sub').textContent = `Código Régies (FOH/Palco) + emails autorizados por papel`;
    document.getElementById('mc-team-pin-val').textContent = ev.regie_pin || '----';
    document.getElementById('mc-team-err').textContent = '';

    const roleSel = document.getElementById('mc-member-role');
    if (roleSel) {
      const options = [];
      if (sessionState?.isMaster) options.push('<option value="organizer">Organizador (Acesso total ao evento)</option>');
      options.push('<option value="controller">Programador / Configurador</option>');
      options.push('<option value="operator">Operador</option>');
      options.push('<option value="tech">Técnico (Identificado)</option>');
      options.push('<option value="dc">Direção de Cena (DC)</option>');
      roleSel.innerHTML = options.join('');
    }

    modal.style.display = 'flex';
    await renderTeamMembersList(ev.id);
  }

  async function renderTeamMembersList(eventId) {
    const listEl = document.getElementById('mc-team-list');
    if (!listEl) return;
    listEl.innerHTML = '<div style="font-size:0.8rem; color:var(--text-muted);">A carregar...</div>';
    const members = await window.ShowFlowCloud.listEventMembers(eventId);
    if (members.length === 0) {
      listEl.innerHTML = '<div style="font-size:0.8rem; color:var(--text-muted); text-align:center; padding:12px;">Nenhum email autorizado ainda. Adicione acima os emails da sua equipa.</div>';
      return;
    }
    listEl.innerHTML = members.map(m => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; background:var(--bg-primary); border:1px solid var(--border); border-radius:5px; flex-wrap:wrap;">
        <div style="min-width:0;">
          <div style="font-size:0.84rem; font-weight:700; color:#f4f4f5;">${esc(m.email)}</div>
          <div style="font-size:0.72rem; color:var(--text-secondary);">
            ${esc(roleLabel(m.role))}${m.display_name ? ` • ${esc(m.display_name)}` : ''}${m.department ? ` • ${esc(m.department)}` : ''}
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-danger" data-rm-member="${esc(m.id)}">Remover</button>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-rm-member]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Remover o acesso deste email?')) return;
        await window.ShowFlowCloud.removeEventMember(btn.dataset.rmMember);
        await renderTeamMembersList(eventId);
      });
    });
  }

  async function submitAddMember(e) {
    e.preventDefault();
    if (!activeTeamEvent) return;
    const email = document.getElementById('mc-member-email')?.value || '';
    const displayName = document.getElementById('mc-member-name')?.value || '';
    const role = document.getElementById('mc-member-role')?.value || 'operator';
    const department = document.getElementById('mc-member-dept')?.value || '';
    const errEl = document.getElementById('mc-team-err');
    const btn = document.getElementById('mc-member-add-btn');

    if (btn) btn.disabled = true;
    if (errEl) errEl.textContent = '';
    const res = await window.ShowFlowCloud.addEventMember(activeTeamEvent.id, { email, role, displayName, department });
    if (btn) btn.disabled = false;
    if (!res.ok) {
      if (errEl) errEl.textContent = res.error || 'Erro ao adicionar email.';
      return;
    }
    document.getElementById('mc-member-email').value = '';
    document.getElementById('mc-member-name').value = '';
    document.getElementById('mc-member-dept').value = '';
    showCloudToast(`Email ${email} autorizado como ${roleLabel(role)}!`);
    await renderTeamMembersList(activeTeamEvent.id);
  }

  function renderPairedDevices() {
    const listEl = document.getElementById('mc-paired-tvs-list');
    if (!listEl) return;
    if (pairedDevices.length === 0) {
      listEl.innerHTML = '<div style="font-size:0.8rem; color:var(--text-muted); grid-column:1/-1;">Nenhuma TV vinculada neste momento. Clique em <strong>"+ Vincular TV"</strong> ou leia o QR Code mostrado na TV.</div>';
      return;
    }
    listEl.innerHTML = pairedDevices.map(dev => {
      const ev = cloudEvents.find(e => e.id === dev.event_id);
      return `
        <div style="background:var(--bg-primary); border:1px solid var(--border); border-radius:6px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <strong style="font-size:0.88rem; color:#f4f4f5;">${esc(dev.device_name || 'TV')}</strong>
            <span class="badge" style="font-family:var(--font-mono); font-size:0.68rem;">${esc(dev.pairing_code)}</span>
          </div>
          <div style="font-size:0.74rem; color:var(--text-secondary);">
            ${esc(ev?.title || 'Evento')} • Palco: <strong>${esc(dev.stage_code || '')}</strong><br>
            Modo: <strong>${esc(viewModeLabel(dev.view_mode, dev.station_extra))}</strong>
          </div>
          <div style="display:flex; gap:6px; margin-top:4px;">
            <button type="button" class="btn btn-sm" data-edit-tv="${esc(dev.device_uuid)}" style="flex:1;">Editar</button>
            <button type="button" class="btn btn-sm btn-danger" data-unpair-tv="${esc(dev.device_uuid)}">Desvincular</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-edit-tv]').forEach(btn => {
      btn.addEventListener('click', () => {
        const dev = pairedDevices.find(d => d.device_uuid === btn.dataset.editTv);
        if (dev) openPairModal('', dev);
      });
    });

    listEl.querySelectorAll('[data-unpair-tv]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const uuid = btn.dataset.unpairTv;
        const dev = pairedDevices.find(d => d.device_uuid === uuid);
        const ev = dev ? cloudEvents.find(e => e.id === dev.event_id) : null;
        if (!confirm(`Desvincular "${dev?.device_name || uuid}"? A TV voltará ao ecrã de QR Code.`)) return;
        const res = await window.ShowFlowCloud.revokeTvPairing(uuid);
        if (res && res.ok) {
          sendMqttUnpair([uuid], ev?.namespace || '');
          showCloudToast('TV desvinculada.');
          await refreshAll();
        } else {
          showCloudToast(res?.error || 'Erro ao desvincular TV.', 'error');
        }
      });
    });
  }

  function renderCloudEvents() {
    const listEl = document.getElementById('mc-cloud-events-list');
    const heading = document.getElementById('mc-events-title');
    if (heading) {
      heading.textContent = sessionState?.isMaster
        ? `Todos os Projetos & Eventos — Visão Master (${cloudEvents.length})`
        : `Os Meus Eventos — Organizador (${cloudEvents.length})`;
    }
    if (!listEl) return;

    const orgEvents = cloudEvents.filter(e => e.isOrganizer);
    if (orgEvents.length === 0) {
      listEl.innerHTML = '<div style="font-size:0.82rem; color:var(--text-muted);">Sem eventos geridos pela sua conta.</div>';
      return;
    }

    listEl.innerHTML = orgEvents.map(ev => {
      const isEnded = ev.status === 'ended';
      const tvCount = pairedDevices.filter(d => d.event_id === ev.id).length;
      return `
        <div style="background:var(--bg-primary); border:1px solid var(--border); border-radius:6px; padding:12px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; ${isEnded ? 'opacity:0.7;' : ''}">
          <div style="min-width:0;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:0.94rem; color:#f4f4f5;">${esc(ev.title)}</strong>
              <span class="badge" style="color:${isEnded ? '#f87171' : '#4ade80'}; border-color:${isEnded ? 'rgba(239,68,68,0.4)' : 'rgba(34,197,94,0.4)'};">${isEnded ? 'ENCERRADO' : 'ATIVO'}</span>
              <span class="badge" style="font-family:var(--font-mono); color:#fde047;">PIN Régies: ${esc(ev.regie_pin)}</span>
              <span class="badge">${tvCount} TVs</span>
            </div>
            <div style="font-size:0.74rem; color:var(--text-secondary); margin-top:4px; font-family:var(--font-mono);">
              Namespace: ${esc(ev.namespace)} ${sessionState?.isMaster && ev.owner_email ? `• Org: ${esc(ev.owner_email)}` : ''}
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-ev-team="${esc(ev.id)}">Equipa & Emails</button>
            ${!isEnded ? `<button type="button" class="btn btn-sm" data-ev-pair="${esc(ev.id)}">+ Vincular TV</button>` : ''}
            ${!isEnded
              ? `<button type="button" class="btn btn-sm btn-danger" data-ev-end="${esc(ev.id)}">Encerrar Evento</button>`
              : `<button type="button" class="btn btn-sm btn-primary" data-ev-reopen="${esc(ev.id)}">Reabrir Evento</button>`
            }
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-ev-team]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ev = cloudEvents.find(e => e.id === btn.dataset.evTeam);
        if (ev) openTeamModal(ev);
      });
    });

    listEl.querySelectorAll('[data-ev-pair]').forEach(btn => {
      btn.addEventListener('click', () => {
        try { localStorage.setItem('stagetimer_active_event_id', btn.dataset.evPair); } catch (_) {}
        openPairModal('');
      });
    });

    listEl.querySelectorAll('[data-ev-end]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const ev = cloudEvents.find(e => e.id === btn.dataset.evEnd);
        if (!ev) return;
        if (!confirm(`Encerrar "${ev.title}"?\n\nTodas as TVs e ecrãs dedicados vinculados a este evento serão automaticamente desvinculados e voltarão ao QR Code.`)) return;
        const res = await window.ShowFlowCloud.endEvent(ev.id);
        if (res && res.ok) {
          sendMqttUnpair(res.unpaired_devices || [], ev.namespace);
          showCloudToast(`Evento encerrado. ${(res.unpaired_devices || []).length} TV(s) desvinculada(s).`);
          await refreshAll();
        } else {
          showCloudToast(res?.error || 'Erro ao encerrar evento.', 'error');
        }
      });
    });

    listEl.querySelectorAll('[data-ev-reopen]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const res = await window.ShowFlowCloud.reopenEvent(btn.dataset.evReopen);
        if (res && res.ok) {
          showCloudToast('Evento reaberto!');
          await refreshAll();
        }
      });
    });
  }

  function applyHeaderRoleUI() {
    const titleEl = document.querySelector('.master-title-text');
    const subEl = document.querySelector('.master-header-sub');
    const badgeEls = document.querySelectorAll('.master-header-title .badge');
    const isMaster = Boolean(sessionState?.isMaster);

    if (titleEl) titleEl.textContent = isMaster ? 'Painel Master' : 'Painel do Organizador';
    if (subEl) {
      const email = sessionState?.profile?.email || '';
      subEl.textContent = isMaster
        ? `Super Régie Global • ${email}`
        : `Gestão do(s) Seu(s) Evento(s) • ${email}`;
    }
    if (badgeEls && badgeEls[0]) {
      badgeEls[0].textContent = isMaster ? 'Super Régie' : 'Organizador';
    }
  }

  async function refreshAll() {
    cloudEvents = await window.ShowFlowCloud.listMyEvents();
    pairedDevices = await window.ShowFlowCloud.listEventPairedDevices();
    renderPairedDevices();
    renderCloudEvents();
  }

  async function boot() {
    sessionState = await window.ShowFlowCloud.getSessionState();
    if (!sessionState || !sessionState.authenticated) return;

    injectHeaderAndSections();
    applyHeaderRoleUI();
    await refreshAll();

    // Auto-open TV Pairing modal when arriving from QR code scan (?pair=XXXXXX) or portal button (?openPair=1)
    const params = new URLSearchParams(location.search);
    const pairCode = (params.get('pair') || '').replace(/\D/g, '').slice(0, 6);
    if (pairCode.length === 6) {
      openPairModal(pairCode);
    } else if (params.get('openPair') === '1') {
      openPairModal('');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
