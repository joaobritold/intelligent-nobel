/**
 * StageTimer Universal Cloud + Local Synchronizer (v4)
 * - Multi-Stage / Multi-Event sessions (isolated rooms)
 * - Multi-Day lineups per stage (Dia 1, Dia 2, + Dia)
 * - Cloud MQTT over WSS + Local BroadcastChannel
 * - Zero hardcoded demo bands: new events start 100% clean (0 artists)
 * - Real-time device presence & remote screen control with dual-channel dispatch
 * - Reliable event deletion & unified cumulative end time calculation
 */

const _safeMemStore = {};
function safeStorageGet(storageName, key) {
  try {
    if (typeof window !== 'undefined' && window[storageName] && typeof window[storageName].getItem === 'function') {
      return window[storageName].getItem(key);
    }
  } catch (_) {}
  return _safeMemStore[`${storageName}_${key}`] || null;
}
function safeStorageSet(storageName, key, value) {
  try {
    if (typeof window !== 'undefined' && window[storageName] && typeof window[storageName].setItem === 'function') {
      window[storageName].setItem(key, value);
      return;
    }
  } catch (_) {}
  _safeMemStore[`${storageName}_${key}`] = String(value);
}
function safeStorageRemove(storageName, key) {
  try {
    if (typeof window !== 'undefined' && window[storageName] && typeof window[storageName].removeItem === 'function') {
      window[storageName].removeItem(key);
      return;
    }
  } catch (_) {}
  delete _safeMemStore[`${storageName}_${key}`];
}

class UniversalSyncClient {
  constructor({ role = 'viewer', room } = {}) {
    this.role = role;
    let initialRoom = (room || '').trim().toUpperCase();

    // Check saved device room in localStorage if no room was explicitly provided
    if (!initialRoom) {
      let savedActiveRoom = '';
      let savedDeviceRoom = '';
      let savedLastRoom = '';
      try {
        savedActiveRoom = (sessionStorage.getItem('stagetimer_active_room') || '').trim().toUpperCase();
        savedDeviceRoom = (localStorage.getItem('stagetimer_device_room') || '').trim().toUpperCase();
        savedLastRoom = (localStorage.getItem('stagetimer_last_room') || '').trim().toUpperCase();
      } catch (e) {}
      initialRoom = savedActiveRoom || savedDeviceRoom || savedLastRoom || 'PALCO1';
    }

    this.room = initialRoom;
    this.cleanRoom = this.room.trim().replace(/\s+/g, '-').replace(/[^A-Z0-9_-]/g, '') || 'PALCO1';
    try {
      localStorage.setItem('stagetimer_device_room', this.cleanRoom);
      localStorage.setItem('stagetimer_last_room', this.cleanRoom);
      sessionStorage.setItem('stagetimer_active_room', this.cleanRoom);
    } catch (e) {}

    let orgNs = safeStorageGet('localStorage', 'stagetimer_org_namespace') || '';
    if (typeof window !== 'undefined' && window.location) {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const orgParam = urlParams.get('org');
        if (orgParam) {
          orgNs = orgParam.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          if (orgNs) {
            localStorage.setItem('stagetimer_org_namespace', orgNs);
          }
        }
      } catch (_) {}
    }
    this.orgNamespace = orgNs;
    const prefix = orgNs ? `stagetimer_v10/${orgNs}` : 'stagetimer_v10';
    this.mqttTopicPrefix = prefix;
    this.channelName = `stagetimer_v10_${this.cleanRoom}`;
    this.cmdChannelName = 'stagetimer_v10_cmds';
    this.storageKey = `stagetimer_v10_state_${this.cleanRoom}`;
    this.videoStorageKey = `stagetimer_v10_video_${this.cleanRoom}`;
    this.telegramStorageKey = `stagetimer_v10_telegram_${this.cleanRoom}`;
    this.mqttTopicState = `${prefix}/${this.cleanRoom}/state`;
    this.mqttTopicVideo = `${prefix}/${this.cleanRoom}/video`;
    this.mqttTopicTelegram = `${prefix}/${this.cleanRoom}/telegram`;
    this.mqttTopicPresence = `${prefix}/${this.cleanRoom}/presence`;
    this.mqttTopicRegistry = orgNs ? `${prefix}/events_registry` : 'stagetimer_v63_events_registry';
    this.mqttTopicGlobalPresence = `${prefix}/_global_presence`;
    this.mqttTopicCommands = `${prefix}/_commands`;
    this.mqttTopicAllCmd = `${prefix}/_cmd_all`;
    this.registryStorageKey = 'stagetimer_v63_registry';
    this.deletedStorageKey = 'stagetimer_v63_deleted';

    // ── Clean Slate Epoch v63 Reset (Permanent Zero Wipe) ──
    const CLEAN_SLATE_EPOCH = 'stagetimer_clean_slate_epoch_v63';
    if (safeStorageGet('localStorage', CLEAN_SLATE_EPOCH) !== 'true') {
      try {
        const preserveAuthMaster = localStorage.getItem('stagetimer_master_active');
        const preserveAuthV12 = localStorage.getItem('stagetimer_master_auth_v12');
        const preserveAuthUnlocked = localStorage.getItem('stagetimer_auth_unlocked');
        const preserveTvToken = localStorage.getItem('stagetimer_tv_token');
        const preserveTvPaired = localStorage.getItem('stagetimer_tv_paired');
        const preserveSbAuth = localStorage.getItem('showflow_sb_auth_token');
        const preserveProfileCache = localStorage.getItem('stagetimer_sf_profile_cache');
        const devUuid = localStorage.getItem('stagetimer_device_uuid');

        const keysToRemove = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (
            k && (
              k.startsWith('stagetimer_events_registry_') ||
              k.startsWith('stagetimer_deleted_events_') ||
              k.startsWith('stagetimer_live_state_') ||
              k.startsWith('stagetimer_v8_') ||
              k.startsWith('stagetimer_v10_') ||
              k.startsWith('stagetimer_v63_') ||
              k.startsWith('stagetimer_device_room') ||
              k.startsWith('stagetimer_last_room') ||
              k.startsWith('stagetimer_unlocked_event') ||
              k.startsWith('stagetimer_clean_slate_epoch_')
            )
          ) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach(k => {
          try { localStorage.removeItem(k); } catch (_) {}
        });

        try { sessionStorage.removeItem('stagetimer_active_room'); } catch (_) {}
        try { sessionStorage.removeItem('stagetimer_unlocked_event'); } catch (_) {}

        if (devUuid) localStorage.setItem('stagetimer_device_uuid', devUuid);
        if (preserveTvToken) localStorage.setItem('stagetimer_tv_token', preserveTvToken);
        if (preserveTvPaired) localStorage.setItem('stagetimer_tv_paired', preserveTvPaired);
        if (preserveSbAuth) localStorage.setItem('showflow_sb_auth_token', preserveSbAuth);
        if (preserveProfileCache) localStorage.setItem('stagetimer_sf_profile_cache', preserveProfileCache);
        if (preserveAuthMaster) localStorage.setItem('stagetimer_master_active', preserveAuthMaster);
        if (preserveAuthV12) localStorage.setItem('stagetimer_master_auth_v12', preserveAuthV12);
        if (preserveAuthUnlocked) localStorage.setItem('stagetimer_auth_unlocked', preserveAuthUnlocked);

        localStorage.setItem(CLEAN_SLATE_EPOCH, 'true');
      } catch (e) {}
    }

    // Prune obsolete registry versions to eliminate ghost events
    ['stagetimer_events_registry_v1', 'stagetimer_events_registry_v2', 'stagetimer_events_registry_v3', 'stagetimer_events_registry_v4', 'stagetimer_events_registry_v5', 'stagetimer_events_registry_v6', 'stagetimer_events_registry_v7', 'stagetimer_events_registry_v8'].forEach(k => {
      try { localStorage.removeItem(k); } catch (e) {}
    });

    this.firstSeen = Date.now();

    // Give each distinct device/browser a persistent UUID (persists across navigation/reloads)
    try {
      this.deviceUuid = sessionStorage.getItem('stagetimer_screen_uuid') || localStorage.getItem('stagetimer_device_uuid');
      if (!this.deviceUuid) {
        this.deviceUuid = 'dev_' + Math.random().toString(36).substring(2, 7) + '_' + Math.random().toString(36).substring(2, 6);
      }
      if (!localStorage.getItem('stagetimer_device_uuid')) localStorage.setItem('stagetimer_device_uuid', this.deviceUuid);
      sessionStorage.setItem('stagetimer_screen_uuid', this.deviceUuid);
    } catch (e) {
      this.deviceUuid = 'dev_' + Math.random().toString(36).substring(2, 9);
    }

    const cmdPrefix = this.mqttTopicPrefix || 'stagetimer_v10';
    this.mqttTopicDeviceCmd = `${cmdPrefix}/_cmd/${this.deviceUuid}`;
    this.mqttTopicRoomCmd = `${cmdPrefix}/_cmd_room/${this.cleanRoom}`;
    this.mqttTopicAllCmd = `${cmdPrefix}/_cmd_all`;

    this.clientId = 'st_' + Math.random().toString(36).substring(2, 10);
    this.listeners = new Map();
    this.channel = null;
    this.cmdChannel = null;
    this._state = null;
    this.tickInterval = null;
    this.mqttClient = null;
    this.peersMap = new Map();
    this.globalDevicesMap = new Map();
    this.purgedDevicesSet = new Set();
    this.connectedPeersCount = 1;
    this._needsInitialPublish = false;
    this.timeOffset = window._stagetimer_time_offset || 0;
    this.localHubWs = null;
    this.isLocalHubConnected = false;
    this.localHubUrl = null;
    this._localHubBackoff = 1000;
    this._localHubClosing = false;
    this._serverTimeDrift = 0;
  }

  // ─── Deleted Events Tombstones (CRDT with Timestamps) ───────────────

  _getDeletedEventsMap() {
    try {
      const raw = localStorage.getItem(this.deletedStorageKey);
      if (!raw) return new Map();
      const parsed = JSON.parse(raw);
      const map = new Map();
      if (Array.isArray(parsed)) {
        // Backward-compatibility: legacy array of string codes
        parsed.forEach(c => {
          if (c) map.set(String(c).toUpperCase().trim(), 1000000000000);
        });
      } else if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([c, ts]) => {
          if (c) map.set(String(c).toUpperCase().trim(), Number(ts) || 1000000000000);
        });
      }
      return map;
    } catch (e) {
      return new Map();
    }
  }

  _getDeletedEvents() {
    return new Set(this._getDeletedEventsMap().keys());
  }

  _recordDeletedEvent(code, deletedAt = Date.now()) {
    if (!code) return;
    const cleanCode = String(code).toUpperCase().trim();
    if (!cleanCode) return;
    const map = this._getDeletedEventsMap();
    const existing = map.get(cleanCode) || 0;
    map.set(cleanCode, Math.max(existing, Number(deletedAt) || Date.now()));
    try {
      localStorage.setItem(this.deletedStorageKey, JSON.stringify(Object.fromEntries(map)));
    } catch (e) {}
  }

  _unmarkDeletedEvent(code) {
    if (!code) return;
    const cleanCode = String(code).toUpperCase().trim();
    if (!cleanCode) return;
    const map = this._getDeletedEventsMap();
    map.delete(cleanCode);
    try {
      localStorage.setItem(this.deletedStorageKey, JSON.stringify(Object.fromEntries(map)));
    } catch (e) {}
  }

  // ─── Device Info & Remote Control ───────────────────────────────────

  _getDeviceOS() {
    const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '';
    if (/Watch|AppleWatch|Apple-Watch|watchOS/i.test(ua)) return 'Apple Watch';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mac/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'PC Windows';
    if (/Linux/i.test(ua)) return 'Linux';
    return 'Dispositivo';
  }

  _getCurrentViewKey() {
    const path = typeof location !== 'undefined' ? location.pathname.toLowerCase() : '';
    if (path.includes('master')) return 'master';
    if (path.includes('watch')) return 'watch';
    if (path.includes('lineup')) return 'lineup';
    if (path.includes('regies')) return 'regies';
    if (path.includes('operator')) return 'operator';
    if (path.includes('viewer')) return 'viewer';
    if (path.includes('controller')) return 'controller';
    if (path.includes('cue-station') || path.includes('cuestation')) return 'cue-station';
    if (path.includes('dc')) return 'dc';
    if (path.includes('index') || path === '' || path === '/') return 'index';

    if (this.role === 'master') return 'master';
    if (this.role === 'watch') return 'watch';
    if (this.role === 'operator') return 'operator';
    if (this.role === 'regies') return 'regies';
    if (this.role === 'dc') return 'dc';
    if (this.role === 'cue-station') return 'cue-station';
    if (this.role === 'viewer') return 'viewer';
    if (this.role === 'controller') return 'controller';
    return this.role || 'index';
  }

  _getDeviceLabel() {
    const tvName = (typeof localStorage !== 'undefined' && localStorage.getItem('stagetimer_tv_paired') === '1')
      ? (localStorage.getItem('stagetimer_tv_device_name') || '').trim()
      : '';
    const os = this._getDeviceOS();
    const viewKey = this._getCurrentViewKey();
    let roleLabel = 'Ecrã';
    if (viewKey === 'master') roleLabel = 'Painel Master';
    else if (viewKey === 'watch') roleLabel = '⌚ Apple Watch';
    else if (viewKey === 'controller') roleLabel = 'Configurador';
    else if (viewKey === 'operator') roleLabel = 'Operador Mobile';
    else if (viewKey === 'lineup') roleLabel = 'Modo Lista';
    else if (viewKey === 'regies') {
      const st = typeof localStorage !== 'undefined' ? (localStorage.getItem('stagetimer_regie_station') || 'foh') : 'foh';
      const techName = typeof localStorage !== 'undefined' ? (localStorage.getItem('stagetimer_regie_tech_name') || '').trim() : '';
      roleLabel = st === 'tech'
        ? (techName ? `Modo Régies (Técnico: ${techName})` : 'Modo Régies (Técnico)')
        : (st === 'stage' ? 'Modo Régies (Palco)' : 'Modo Régies (FOH)');
    }
    else if (viewKey === 'dc') roleLabel = 'Modo Jess (Diretora de Cena)';
    else if (viewKey === 'cue-station') {
      const dept = typeof localStorage !== 'undefined' ? (localStorage.getItem('stagetimer_cue_dept') || 'Som') : 'Som';
      roleLabel = `Posto Técnico (${dept})`;
    }
    else if (viewKey === 'viewer') roleLabel = 'Ecrã de Palco';
    else if (viewKey === 'index') roleLabel = 'Início';

    return tvName ? `${tvName} • ${roleLabel}` : `${roleLabel} (${os})`;
  }

  get state() {
    return this._state;
  }

  async syncServerTime() {
    try {
      const t0 = performance.now();
      const res = await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' });
      const t1 = performance.now();
      const dateHdr = res.headers.get('date');
      if (dateHdr) {
        const serverMs = new Date(dateHdr).getTime();
        if (Number.isFinite(serverMs)) {
          const roundTrip = (t1 - t0) / 2;
          const estServerNow = serverMs + roundTrip;
          const offset = Math.round(estServerNow - Date.now());
          if (Number.isFinite(offset) && Math.abs(offset) < 86400000) {
            this.timeOffset = offset;
            window._stagetimer_time_offset = offset;
          }
        }
      }
    } catch (e) {}
  }

  getTrueTime() {
    const off = Number(this.timeOffset || window._stagetimer_time_offset || this._serverTimeDrift || 0);
    return Date.now() + (Number.isFinite(off) ? off : 0);
  }

  static globalTrueTime() {
    const off = Number(window._stagetimer_time_offset || 0);
    return Date.now() + (Number.isFinite(off) ? off : 0);
  }

  static getTrueLocalDate() {
    const t = UniversalSyncClient.globalTrueTime();
    const d = new Date(Number.isFinite(t) ? t : Date.now());
    return isNaN(d.getTime()) ? new Date() : d;
  }

  static getTrueTimeString(includeSeconds = true) {
    const d = UniversalSyncClient.getTrueLocalDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (!includeSeconds) return `${hh}:${mm}`;
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  static getTimerElapsed(timer) {
    if (!timer) return 0;
    let elapsed = timer.elapsed || 0;
    if (timer.state === 'running') {
      const anchor = timer.serverStartedAt || timer.startedAt;
      if (anchor) {
        elapsed += Math.max(0, UniversalSyncClient.globalTrueTime() - anchor);
      }
    }
    return elapsed;
  }

  static formatTime(ms) {
    const isNegative = ms < 0;
    const absMs = Math.abs(ms);
    const totalSeconds = Math.floor(absMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const prefix = isNegative ? '-' : '';
    if (hours > 0) {
      return `${prefix}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${prefix}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  _loadState() {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.timers)) {
          return parsed;
        }
      }
    } catch (e) {}
    return null;
  }

  connect() {
    this.syncServerTime();
    setInterval(() => this.syncServerTime(), 60000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) this.syncServerTime();
      });
    }

    // 1. Local Tab-to-Tab State Sync (BroadcastChannel)
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(this.channelName);
        this.channel.onmessage = (event) => {
          const msg = event.data;
          if (!msg || msg.sender === this.clientId) return;
          if (msg.type === 'room-state' && msg.data) {
            this._applyIncomingState(msg.data, false);
          } else if (msg.type === 'regie-ack' && msg.ack) {
            if (this._applyRegieAckToState(msg.ack)) {
              this._saveLocal();
              this._emit('room-state', this._state);
            }
          } else if (msg.type === 'video-config' && msg.video) {
            this._applyIncomingVideoConfig(msg.video, false);
          } else if (msg.type === 'telegram-config' && msg.telegram) {
            this._applyIncomingTelegramConfig(msg.telegram, false);
          } else if (msg.type === 'theatre-scroll-stream' && msg.scroll) {
            if (this._state && this._state.theatre) {
              if (typeof msg.scroll.activeIdx === 'number') {
                this._state.theatre.scriptActiveIndex = msg.scroll.activeIdx;
              }
              if (typeof msg.scroll.scrollRatio === 'number') {
                this._state.theatre.scriptScrollRatio = msg.scroll.scrollRatio;
              }
            }
            this._emit('theatre-scroll-sync', msg.scroll);
          } else if (msg.type === 'theatre-doc-sync' && msg.doc) {
            this._emit('theatre-doc-sync', msg);
          }
        };
      } catch (e) {}

      // Dual-channel instant local remote commands & WebRTC signaling
      try {
        this.cmdChannel = new BroadcastChannel(this.cmdChannelName);
        this.cmdChannel.onmessage = (event) => {
          const msg = event.data;
          if (!msg || msg.sender === this.clientId) return;
          if (msg.type === 'local-presence' && msg.payload && msg.payload.deviceUuid) {
            // Colisão de UUID: outro separador do mesmo browser partilha o nosso deviceUuid
            // (ex.: Master + Palco abertos em simultâneo) → a vista alternava ("flick").
            if (msg.payload.deviceUuid === this.deviceUuid && msg.payload.clientId !== this.clientId) {
              const otherFirst = msg.payload.firstSeen || 0;
              const iAmNewer = this.firstSeen > otherFirst ||
                (this.firstSeen === otherFirst && String(this.clientId) > String(msg.payload.clientId));
              if (iAmNewer) { this._regenerateTabUuid(); return; }
            }
            if (!this.purgedDevicesSet.has(msg.payload.deviceUuid)) {
              const existing = this.globalDevicesMap.get(msg.payload.deviceUuid);
              this.globalDevicesMap.set(msg.payload.deviceUuid, {
                ...msg.payload,
                firstSeen: existing?.firstSeen || msg.payload.firstSeen || Date.now(),
                lastSeen: Date.now()
              });
              this._cleanupGlobalDevices();
              this._emit('devices-update', this.getOnlineDevices());
            }
            return;
          }
          if (msg.type === 'webrtc-signal-local' && msg.topic && msg.payload) {
            if (!this._seenWebRtcSigs) this._seenWebRtcSigs = new Set();
            if (msg.payload.sigId) {
              if (this._seenWebRtcSigs.has(msg.payload.sigId)) return;
              this._seenWebRtcSigs.add(msg.payload.sigId);
              if (this._seenWebRtcSigs.size > 300) {
                const first = this._seenWebRtcSigs.values().next().value;
                this._seenWebRtcSigs.delete(first);
              }
            }
            this._emit('webrtc-signal', { topic: msg.topic, msg: msg.payload });
            return;
          }
          this._handleRemoteCommand(msg);
        };
      } catch (e) {}
    }

    // 2. LocalStorage Fallback
    window.addEventListener('storage', (e) => {
      if (e.key === this.storageKey && e.newValue) {
        try {
          const data = JSON.parse(e.newValue);
          this._applyIncomingState(data, false);
        } catch (err) {}
      } else if (e.key === this.videoStorageKey && e.newValue) {
        try {
          const videoCfg = JSON.parse(e.newValue);
          this._applyIncomingVideoConfig(videoCfg, false);
        } catch (err) {}
      } else if (e.key === this.registryStorageKey && e.newValue) {
        try {
          this._emit('events-list-update', this.getEventsList());
        } catch (err) {}
      }
    });

    // 3. Load Saved State or Create Clean Empty Room
    const urlParams = new URLSearchParams(location.search);
    const isClean = urlParams.get('clean') === '1';

    if (isClean) {
      let regItem = null;
      const allEvs = this.getEventsList();
      for (const ev of allEvs) {
        if (ev.code === this.cleanRoom) { regItem = ev; break; }
        if (Array.isArray(ev.stages)) {
          const st = ev.stages.find(s => (s.code || s.id || '').toUpperCase() === this.cleanRoom);
          if (st) {
            regItem = { ...st, title: st.name || st.code };
            break;
          }
        }
      }
      this._state = this._createDefaultRoom(this.cleanRoom);
      if (regItem && regItem.title) {
        this._state.name = regItem.title;
      }
      this._saveLocal();
      this._needsInitialPublish = true;
      try {
        const cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete('clean');
        history.replaceState(null, '', cleanUrl);
      } catch (e) {}
    } else {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.timers)) {
            this._state = parsed;
          }
        } catch (e) {}
      }
      if (!this._state) {
        let regItem = null;
        const allEvs = this.getEventsList();
        for (const ev of allEvs) {
          if (ev.code === this.cleanRoom) { regItem = ev; break; }
          if (Array.isArray(ev.stages)) {
            const st = ev.stages.find(s => (s.code || s.id || '').toUpperCase() === this.cleanRoom);
            if (st) {
              regItem = { ...st, title: st.name || st.code };
              break;
            }
          }
        }
        this._state = this._createDefaultRoom(this.cleanRoom);
        if (regItem && regItem.title) {
          this._state.name = regItem.title;
        }
        this._saveLocal();
      }
    }
    if (this._state && this._state.id !== this.cleanRoom) {
      this._state.id = this.cleanRoom;
    }

    // Ensure days structure is initialized
    this._ensureDaysStructure();
    this._ensureTheatreStructure();
    this._ensureVideoStructure();
    this._ensureIntegrationsStructure();
    try {
      const savedVid = localStorage.getItem(this.videoStorageKey);
      if (savedVid) {
        const parsedVid = JSON.parse(savedVid);
        if (parsedVid && typeof parsedVid === 'object') {
          this._state.video = { ...this._state.video, ...parsedVid };
        }
      }
    } catch (_) {}
    try {
      const savedTg = localStorage.getItem(this.telegramStorageKey);
      if (savedTg) {
        const parsedTg = JSON.parse(savedTg);
        if (parsedTg && typeof parsedTg === 'object') {
          const curUpdatedAt = this._state.integrations?.telegram?.updatedAt || 0;
          if ((parsedTg.updatedAt || 0) >= curUpdatedAt || (!this._state.integrations?.telegram?.botToken && parsedTg.botToken)) {
            this._state.integrations.telegram = { ...this._state.integrations.telegram, ...parsedTg };
          }
        }
      }
    } catch (_) {}
    this._syncEventInRegistry();

    // 4. Local High-FPS UI Render Loop
    this._startRenderLoop();

    setTimeout(() => {
      if (this.role !== 'watch') {
        this._emit('connected');
      } else if (this._state && Array.isArray(this._state.timers) && this._state.timers.length > 0 && !this._state.isEmptyDefault) {
        this._emit('connected');
      }
      this._emit('room-state', this._state);
    }, 30);

    // 5. Connect to Cloud MQTT over Secure WebSocket (WSS)
    this._initCloudSync();

    // 6. Connect to Local Hub (Offline LAN WebSocket)
    this._initLocalHubSync();

    // 7. Recover cold state from Cloud Store if local storage was cleared
    this._fetchInitialCloudBackupIfEmpty();
  }

  _sanitizeStateForNetwork(state) {
    if (!state || typeof state !== 'object') return state;
    try {
      const cloned = JSON.parse(JSON.stringify(state));
      if (cloned.integrations?.telegram) {
        cloned.integrations.telegram = {
          ...cloned.integrations.telegram,
          hasToken: Boolean(cloned.integrations.telegram.botToken),
          botToken: '' // NEVER broadcast botToken over public network
        };
      }
      return cloned;
    } catch (_) {
      return state;
    }
  }

  _computeCommandSignature(cmdObj) {
    if (!cmdObj || typeof cmdObj !== 'object') return '';
    try {
      const action = String(cmdObj.action || '');
      const target = String(cmdObj.targetUuid || 'ALL');
      const sentAt = String(cmdObj.sentAt || 0);
      const sender = String(cmdObj.sender || '');
      const secret = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('stagetimer_auth_token') : null) ||
                     (typeof localStorage !== 'undefined' ? localStorage.getItem('stagetimer_auth_token') : null) ||
                     'st_showflow_cmd_sig_v2.10';
      const raw = `${action}:${target}:${sentAt}:${sender}:${secret.slice(-16)}`;
      let hash = 0x811c9dc5;
      for (let i = 0; i < raw.length; i++) {
        hash ^= raw.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
      }
      return ('00000000' + (hash >>> 0).toString(16)).slice(-8);
    } catch (_) {
      return '';
    }
  }

  _verifyRemoteCommandSignature(msg) {
    if (!msg || typeof msg !== 'object') return false;
    // Local BroadcastChannel messages within the same device/browser origin are implicitly trusted
    if (msg._via === 'local' || msg._via === 'bc') return true;

    const privileged = ['reload', 'delete_device', 'navigate', 'switch_room', 'purge_all_ghosts', 'restart'];
    if (!privileged.includes(msg.action)) {
      return true; // Non-destructive actions (like regie acks and messages) pass without signature
    }

    const sentAt = Number(msg.sentAt) || 0;
    const now = Date.now();
    // Reject replay attacks or commands older than 60s
    if (!sentAt || Math.abs(now - sentAt) > 60000) {
      console.warn('[ShowFlow Security] Rejeitado comando remoto desfasado (>60s):', msg.action, sentAt);
      return false;
    }

    if (!msg.sig) {
      console.warn('[ShowFlow Security] Rejeitado comando remoto privilegiado sem assinatura:', msg.action);
      return false;
    }

    const expectedSig = this._computeCommandSignature(msg);
    if (msg.sig !== expectedSig) {
      console.warn('[ShowFlow Security] Rejeitado comando remoto: assinatura inválida:', msg.action);
      return false;
    }

    return true;
  }

  _handleRemoteCommand(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (!this._verifyRemoteCommandSignature(msg)) return;

    if (msg.action === 'theatre_scroll_stream' && msg.scroll) {
      const targetRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!targetRoom || targetRoom === this.cleanRoom) {
        if (this._state && this._state.theatre) {
          if (typeof msg.scroll.activeIdx === 'number') {
            this._state.theatre.scriptActiveIndex = msg.scroll.activeIdx;
          }
          if (typeof msg.scroll.scrollRatio === 'number') {
            this._state.theatre.scriptScrollRatio = msg.scroll.scrollRatio;
          }
        }
        this._emit('theatre-scroll-sync', msg.scroll);
      }
      return;
    }

    if (msg.action === 'theatre_doc_sync' && msg.doc) {
      const targetRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!targetRoom || targetRoom === this.cleanRoom) {
        this._emit('theatre-doc-sync', msg);
      }
      return;
    }

    // Room-wide atomic Régie ACK & Message commands (processed by all devices in the room)
    if (msg.action === 'regie_ack') {
      const targetRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!targetRoom || targetRoom === this.cleanRoom) {
        if (this._applyRegieAckToState(msg)) {
          this._saveLocal();
          this._emit('room-state', this._state);
        }
      }
      return;
    }

    if (msg.action === 'regie_msg_new' && msg.regieMessage) {
      const targetRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!targetRoom || targetRoom === this.cleanRoom) {
        if (this._state) {
          this._ensureRegieStructure();
          const incMsg = msg.regieMessage;
          const curSentAt = this._state.regieMessage?.sentAt || 0;
          if (incMsg.id && incMsg.sentAt >= curSentAt && this._state.regieMessage?.id !== incMsg.id) {
            const resolvedFrom = incMsg.from || 'S.Manager';
            const resolvedRole = incMsg.senderRole || 'operator';
            this._state.regieMessage = {
              id: incMsg.id,
              text: incMsg.text || '',
              from: resolvedFrom,
              senderRole: resolvedRole,
              tgSent: Boolean(incMsg.tgSent),
              visible: Boolean(incMsg.visible),
              sentAt: incMsg.sentAt || Date.now(),
              sentTimeStr: incMsg.sentTimeStr || '',
              ackFoh: incMsg.ackFoh || null,
              ackStage: incMsg.ackStage || null,
              ackTech: incMsg.ackTech || null,
              ackTechUsers: { ...(incMsg.ackTechUsers || {}) }
            };
            if (!Array.isArray(this._state.regieHistory)) this._state.regieHistory = [];
            if (!this._state.regieHistory.some(h => h.id === incMsg.id)) {
              this._state.regieHistory.unshift({
                id: incMsg.id,
                type: 'msg',
                from: resolvedFrom,
                senderRole: resolvedRole,
                text: incMsg.text || '',
                timeStr: incMsg.sentTimeStr || '',
                ts: incMsg.sentAt || Date.now(),
                ackFoh: incMsg.ackFoh || null,
                ackStage: incMsg.ackStage || null,
                ackTech: incMsg.ackTech || null,
                ackTechUsers: { ...(incMsg.ackTechUsers || {}) }
              });
            }
            this._reapplyCachedRegieAcks();
            this._saveLocal();
            this._emit('room-state', this._state);
          }
        }
      } else if (this.role === 'master') {
        this._emit('multi-room-regie-msg', { room: targetRoom, regieMessage: msg.regieMessage });
      }
      return;
    }

    if (msg.action === 'regie_call_new' && msg.regieCall) {
      const targetRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!targetRoom || targetRoom === this.cleanRoom) {
        if (this._state) {
          this._ensureRegieStructure();
          const incCall = msg.regieCall;
          if ((incCall.triggeredAt || 0) > (this._state.regieCall?.triggeredAt || 0)) {
            this._state.regieCall = { ...incCall };
            this._saveLocal();
            this._emit('room-state', this._state);
          }
        }
      } else if (this.role === 'master') {
        this._emit('multi-room-regie-call', { room: targetRoom, regieCall: msg.regieCall });
      }
      return;
    }

    if (msg.action === 'telegram_config_update' && msg.telegram) {
      const targetRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!targetRoom || targetRoom === this.cleanRoom) {
        this._applyIncomingTelegramConfig(msg.telegram, true);
      } else if (this.role === 'master') {
        this._emit('multi-room-telegram', { room: targetRoom, telegram: msg.telegram });
      }
      return;
    }

    if (msg.action === 'tg_event_claimed' && msg.eventKey) {
      this._emit('tg-event-claimed', msg);
      return;
    }

    const target = String(msg.targetUuid || 'ALL').trim().toLowerCase();
    const myUuid = String(this.deviceUuid || '').trim().toLowerCase();
    const isTarget = target === 'all' || target === myUuid;
    if (!isTarget) return;

    if (msg.action === 'reload') {
      try {
        const u = new URL(location.href);
        u.searchParams.set('_ts', Date.now());
        window.location.replace(u.toString());
      } catch (err) {
        window.location.reload();
      }
      return;
    }

    if (msg.action === 'delete_device' || msg.action === 'unpair_device') {
      const wasPairedTv = (() => {
        try { return localStorage.getItem('stagetimer_tv_paired') === '1'; } catch (_) { return false; }
      })();
      if (wasPairedTv) {
        try {
          if (window.ShowFlowCloud && typeof window.ShowFlowCloud.clearTvPairingLocally === 'function') {
            window.ShowFlowCloud.clearTvPairingLocally();
          } else {
            ['stagetimer_tv_paired', 'stagetimer_tv_device_name', 'stagetimer_tv_pairing_code', 'stagetimer_tv_event_id', 'stagetimer_tv_view_mode', 'stagetimer_tv_stage_code', 'stagetimer_tv_station_extra', 'stagetimer_org_namespace', 'stagetimer_org_name', 'stagetimer_unlocked_event', 'stagetimer_device_room', 'stagetimer_last_room', 'stagetimer_v63_registry'].forEach(k => {
              localStorage.removeItem(k);
              sessionStorage.removeItem(k);
            });
          }
        } catch (_) {}
        window.location.replace(`pair.html?unpaired=1&_ts=${Date.now()}`);
        return;
      }
      try {
        // Revoke all credentials completely: forced logout, clear tokens, events, rooms
        try {
          sessionStorage.clear();
          localStorage.removeItem('stagetimer_master_active');
          localStorage.removeItem('stagetimer_master_auth_v12');
          localStorage.removeItem('stagetimer_auth_unlocked');
          localStorage.removeItem('stagetimer_unlocked_event');
          localStorage.removeItem('stagetimer_device_room');
          localStorage.removeItem('stagetimer_last_room');
          localStorage.removeItem('stagetimer_auth_admin');
          localStorage.removeItem('stagetimer_auth_operator');
          const allKeys = Object.keys(localStorage);
          for (let i = 0; i < allKeys.length; i++) {
            const k = allKeys[i];
            if (
              k.startsWith('stagetimer_auth') ||
              k.startsWith('stagetimer_master') ||
              k.startsWith('stagetimer_unlocked')
            ) {
              localStorage.removeItem(k);
            }
          }
        } catch (e) {}

        // Broadcast removal notice to peers
        if (this.mqttClient && this.mqttClient.connected) {
          try {
            this.mqttClient.publish(
              'stagetimer_v10/_device_removed',
              JSON.stringify({ deviceUuid: this.deviceUuid, removed: true, ts: Date.now() }),
              { qos: 0, retain: false }
            );
          } catch (e) {}
        }

        // Navigate immediately to initial portal menu (all credentials completely revoked)
        window.location.replace(`index.html?revoked=1&_ts=${Date.now()}`);
      } catch (e) {
        window.location.replace('index.html?revoked=1');
      }
      return;
    }

    if (msg.action === 'navigate' && msg.url) {
      try {
        let targetUrl = msg.url;
        const uTarget = new URL(targetUrl, location.href);
        const urlRoom = uTarget.searchParams.get('room');
        const effectiveRoom = (msg.room || urlRoom || localStorage.getItem('stagetimer_device_room') || this.cleanRoom || 'PALCO1').toUpperCase();

        try {
          localStorage.setItem('stagetimer_device_room', effectiveRoom);
          localStorage.setItem('stagetimer_last_room', effectiveRoom);
        } catch (e) {}

        uTarget.searchParams.set('room', effectiveRoom);
        if (this.orgNamespace && !uTarget.searchParams.get('org')) {
          uTarget.searchParams.set('org', this.orgNamespace);
        }
        uTarget.searchParams.set('_ts', Date.now());
        targetUrl = uTarget.toString();

        // Broadcast departing presence with anticipated target view before leaving
        try {
          const targetPath = targetUrl.split('?')[0].split('/').pop() || 'viewer.html';
          let anticipatedView = 'viewer';
          if (targetPath.includes('lineup')) anticipatedView = 'lineup';
          else if (targetPath.includes('operator')) anticipatedView = 'operator';
          else if (targetPath.includes('controller')) anticipatedView = 'controller';
          else if (targetPath.includes('master')) anticipatedView = 'master';
          else if (targetPath.includes('index')) anticipatedView = 'index';

          const devPayload = {
            clientId: this.clientId,
            deviceUuid: this.deviceUuid,
            label: this._getDeviceLabel(),
            os: this._getDeviceOS(),
            viewKey: anticipatedView,
            role: this.role,
            room: effectiveRoom,
            roomTitle: effectiveRoom,
            path: targetPath,
            firstSeen: this.firstSeen,
            ts: Date.now()
          };
          if (this.mqttClient && this.mqttClient.connected) {
            this.mqttClient.publish(this.mqttTopicGlobalPresence, JSON.stringify(devPayload), { qos: 0, retain: false });
          }
        } catch (errDepart) {}

        window.location.replace(targetUrl);
      } catch (e) {
        window.location.href = msg.url;
      }
      return;
    }

    if (msg.action === 'switch_room' && msg.room) {
      try {
        const cleanTargetRoom = String(msg.room).toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'PALCO1';
        try {
          localStorage.setItem('stagetimer_device_room', cleanTargetRoom);
          localStorage.setItem('stagetimer_last_room', cleanTargetRoom);
        } catch (e) {}
        const u = new URL(location.href);
        u.searchParams.set('room', cleanTargetRoom);
        u.searchParams.set('_ts', Date.now());
        window.location.replace(u.toString());
      } catch (e) {
        window.location.reload();
      }
      return;
    }

    if (msg.action === 'purge_event' && msg.code) {
      const purgeCode = String(msg.code).toUpperCase().trim();
      const now = Date.now();
      this._recordDeletedEvent(purgeCode, now);
      try { 
        localStorage.removeItem(`stagetimer_v10_state_${purgeCode}`);
        localStorage.removeItem(`stagetimer_v8_state_${purgeCode}`);
        localStorage.removeItem(`stagetimer_live_state_${purgeCode}`);
        localStorage.removeItem(`stagetimer_created_${purgeCode}`);
      } catch (e) {}
      const updatedList = this.getEventsList().filter(e => e.code !== purgeCode);
      this._saveEventsList(updatedList, false);
      if (this.cleanRoom === purgeCode) {
        const fallback = (updatedList && updatedList.length > 0 && updatedList[0].code) ? updatedList[0].code : 'PALCO1';
        const u = new URL(location.href);
        u.searchParams.set('room', fallback);
        window.location.replace(u.toString());
        return;
      }
      this._emit('events-list-update', updatedList);
      return;
    }

    if (msg.action === 'purge_all_ghosts' && Array.isArray(msg.activeCodes)) {
      const activeSet = new Set(msg.activeCodes.map(c => String(c).toUpperCase().trim()));
      const now = Date.now();
      try {
        Object.keys(localStorage).forEach(key => {
          if (key.startsWith('stagetimer_v10_state_') || key.startsWith('stagetimer_v8_state_') || key.startsWith('stagetimer_live_state_')) {
            const c = key
              .replace('stagetimer_v10_state_', '')
              .replace('stagetimer_v8_state_', '')
              .replace('stagetimer_live_state_', '')
              .toUpperCase().trim();
            if (c && !activeSet.has(c)) {
              localStorage.removeItem(key);
              this._recordDeletedEvent(c, now);
            }
          }
        });
      } catch (e) {}
      const isSpecialScreen = this.cleanRoom === 'PORTAL' || this.cleanRoom === 'MASTER' || this.role === 'master' || this.cleanRoom.startsWith('_');
      if (!isSpecialScreen && !activeSet.has(this.cleanRoom)) {
        const u = new URL(location.href);
        const fallbackRoom = (msg.activeCodes && msg.activeCodes.length > 0) ? msg.activeCodes[0] : 'PALCO1';
        u.searchParams.set('room', fallbackRoom);
        window.location.replace(u.toString());
        return;
      }
      const filtered = this.getEventsList().filter(e => activeSet.has(e.code));
      this._saveEventsList(filtered, false);
      this._emit('events-list-update', filtered);
      return;
    }

    if (msg.action === 'purge_clean_slate_v63' || msg.action === 'purge_clean_slate_v10' || msg.action === 'purge_clean_slate_v8' || msg.action === 'purge_clean_slate_v7') {
      try {
        const preserveAuthMaster = localStorage.getItem('stagetimer_master_active');
        const preserveAuthV12 = localStorage.getItem('stagetimer_master_auth_v12');
        const preserveAuthUnlocked = localStorage.getItem('stagetimer_auth_unlocked');
        const preserveTvToken = localStorage.getItem('stagetimer_tv_token');
        const preserveTvPaired = localStorage.getItem('stagetimer_tv_paired');
        const preserveSbAuth = localStorage.getItem('showflow_sb_auth_token');
        const preserveProfileCache = localStorage.getItem('stagetimer_sf_profile_cache');
        const devUuid = localStorage.getItem('stagetimer_device_uuid');

        localStorage.clear();
        sessionStorage.clear();

        if (devUuid) localStorage.setItem('stagetimer_device_uuid', devUuid);
        if (preserveTvToken) localStorage.setItem('stagetimer_tv_token', preserveTvToken);
        if (preserveTvPaired) localStorage.setItem('stagetimer_tv_paired', preserveTvPaired);
        if (preserveSbAuth) localStorage.setItem('showflow_sb_auth_token', preserveSbAuth);
        if (preserveProfileCache) localStorage.setItem('stagetimer_sf_profile_cache', preserveProfileCache);
        if (preserveAuthMaster) localStorage.setItem('stagetimer_master_active', preserveAuthMaster);
        if (preserveAuthV12) localStorage.setItem('stagetimer_master_auth_v12', preserveAuthV12);
        if (preserveAuthUnlocked) localStorage.setItem('stagetimer_auth_unlocked', preserveAuthUnlocked);
        localStorage.setItem('stagetimer_clean_slate_epoch_v63', 'true');
      } catch (_) {}
      window.location.replace(`index.html?clean_slate=v63&_ts=${Date.now()}`);
      return;
    }

    if (msg.action === 'request_registry') {
      const isMasterUser = this.role === 'master' || (typeof localStorage !== 'undefined' && localStorage.getItem('stagetimer_master_active') === '1');
      if (!isMasterUser) return;

      const list = this.getEventsList();
      const deletedCodes = Array.from(this._getDeletedEvents());
      if (list && list.length > 0 && this.mqttClient && this.mqttClient.connected) {
        try {
          const payload = JSON.stringify({ sender: this.clientId, forceReplace: false, events: list, deleted: deletedCodes });
          this.mqttClient.publish(this.mqttTopicRegistry, payload, { qos: 0, retain: true });
        } catch (e) {}
      }
      return;
    }

    if (msg.action === 'request_room_state' && msg.room) {
      const reqRoom = String(msg.room).toUpperCase().trim();
      const prefix = this.mqttTopicPrefix || 'stagetimer_v10';
      if (reqRoom === this.cleanRoom) {
        if (this.role !== 'watch' && this._state && Array.isArray(this._state.timers) && this._state.timers.length > 0) {
          this._commitStateChange(true);
        }
      } else if ((this.role === 'master' || this.role === 'controller' || this.role === 'regies') && this.mqttClient && this.mqttClient.connected) {
        try {
          const rawSaved = safeStorageGet('localStorage', `stagetimer_v10_state_${reqRoom}`);
          if (rawSaved) {
            const parsed = JSON.parse(rawSaved);
            if (parsed && Array.isArray(parsed.timers) && parsed.timers.length > 0) {
              const payload = JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: this._sanitizeStateForNetwork(parsed) });
              this.mqttClient.publish(`${prefix}/${reqRoom}/state`, payload, { qos: 0, retain: true });
            }
          }
          // Also check for sub-stages of reqRoom (e.g. GALA-P1, GALA-PALCO1)
          if (typeof localStorage !== 'undefined') {
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (k && k.startsWith(`stagetimer_v10_state_${reqRoom}-`)) {
                const subRoom = k.replace('stagetimer_v10_state_', '').toUpperCase().trim();
                const subRaw = localStorage.getItem(k);
                if (subRaw) {
                  const subParsed = JSON.parse(subRaw);
                  if (subParsed && Array.isArray(subParsed.timers) && subParsed.timers.length > 0) {
                    const subPayload = JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: this._sanitizeStateForNetwork(subParsed) });
                    this.mqttClient.publish(`${prefix}/${subRoom}/state`, subPayload, { qos: 0, retain: true });
                  }
                }
              }
            }
          }
        } catch (e) {}
      }
      return;
    }
  }

  _initCloudSync() {
    if (typeof mqtt === 'undefined') {
      if (typeof document !== 'undefined' && !this._mqttScriptLoading) {
        this._mqttScriptLoading = true;
        const s = document.createElement('script');
        s.src = 'js/mqtt.min.js?v=2.10';
        s.onload = () => {
          this._mqttScriptLoading = false;
          this._initCloudSync();
        };
        s.onerror = () => {
          const fallback = document.createElement('script');
          fallback.src = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.4/dist/mqtt.min.js';
          fallback.onload = () => {
            this._mqttScriptLoading = false;
            this._initCloudSync();
          };
          fallback.onerror = () => {
            this._mqttScriptLoading = false;
            console.warn('MQTT library not loaded; using local sync only.');
          };
          document.head.appendChild(fallback);
        };
        document.head.appendChild(s);
      }
      return;
    }

    const customBrokerUrl = (typeof localStorage !== 'undefined' ? localStorage.getItem('stagetimer_custom_mqtt_url') : null) || '';
    const customBrokerUser = (typeof localStorage !== 'undefined' ? localStorage.getItem('stagetimer_custom_mqtt_user') : null) || '';
    const customBrokerPass = (typeof localStorage !== 'undefined' ? localStorage.getItem('stagetimer_custom_mqtt_pass') : null) || '';

    let primaryClient = null;
    if (customBrokerUrl) {
      try {
        const opts = {
          clientId: this.clientId,
          clean: true,
          connectTimeout: 5000,
          reconnectPeriod: 2000
        };
        if (customBrokerUser) opts.username = customBrokerUser;
        if (customBrokerPass) opts.password = customBrokerPass;
        primaryClient = mqtt.connect(customBrokerUrl, opts);
      } catch (_) {}
    }

    if (!primaryClient) {
      try {
        primaryClient = mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
          clientId: this.clientId,
          clean: true,
          connectTimeout: 5000,
          reconnectPeriod: 2000
        });
      } catch (_) {}
    }

    // Backup WSS Broker (HiveMQ Public Sandbox)
    let backupClient = null;
    try {
      backupClient = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
        clientId: `${this.clientId}_hmq`,
        clean: true,
        connectTimeout: 6000,
        reconnectPeriod: 3000
      });
    } catch (_) {}

    const allClients = [primaryClient, backupClient].filter(Boolean);
    this._mqttClients = allClients;
    this._bridgedMsgCache = new Map();

    this.mqttClient = {
      get connected() {
        return allClients.some(c => Boolean(c && c.connected));
      },
      publish: (topic, message, opts, cb) => {
        allClients.forEach(c => {
          try {
            if (c && c.connected) c.publish(topic, message, opts, cb);
          } catch (_) {}
        });
      },
      subscribe: (topics, opts, cb) => {
        let cbDone = false;
        allClients.forEach(c => {
          try {
            if (c) {
              c.subscribe(topics, opts, (err) => {
                if (!cbDone && !err && typeof cb === 'function') {
                  cbDone = true;
                  cb(null);
                }
              });
            }
          } catch (_) {}
        });
      },
      unsubscribe: (topics, opts, cb) => {
        allClients.forEach(c => {
          try {
            if (c) c.unsubscribe(topics, opts, cb);
          } catch (_) {}
        });
      },
      on: (ev, fn) => {
        allClients.forEach(c => {
          try {
            if (c) c.on(ev, fn);
          } catch (_) {}
        });
      }
    };

    const buildTopicsToSubscribe = () => {
      const topics = [
        this.mqttTopicState,
        this.mqttTopicVideo,
        this.mqttTopicTelegram,
        `${this.mqttTopicPrefix}/${this.cleanRoom}/webrtc_signal`,
        this.mqttTopicPresence,
        this.mqttTopicRegistry,
        this.mqttTopicGlobalPresence,
        this.mqttTopicCommands,
        this.mqttTopicAllCmd,
        this.mqttTopicDeviceCmd,
        this.mqttTopicRoomCmd,
        'stagetimer_v10/_cmd/+',
        'stagetimer_v10/_cmd_room/+',
        'stagetimer_v10/_device_removed'
      ];

      if (this.role === 'master') {
        topics.push('stagetimer_v10/+/state');
        topics.push(`${this.mqttTopicPrefix}/+/video`);
        topics.push('stagetimer_v10/+/telegram');
        topics.push(`${this.mqttTopicPrefix}/+/webrtc_signal`);
      } else if (this.role === 'watch' || this._getCurrentViewKey() === 'watch') {
        topics.push('stagetimer_v10/+/state');
      }
      return topics;
    };

    const attachClientHandlers = (clientInst, isPort443) => {
      if (!clientInst) return;

      clientInst.on('connect', () => {
        this._emit('connected');

        if (this._needsInitialPublish && this._state) {
          this._needsInitialPublish = false;
          this._commitStateChange(true);
        }

        if (!isPort443) {
          // Erase legacy retained registry topics on primary MQTT broker
          ['stagetimer_live/_events_list', 'stagetimer_live/_events_list_v6', 'stagetimer_live/_events_list_v7', 'stagetimer_live/_events_list_v8', 'stagetimer_v8/_events_list'].forEach(top => {
            try {
              clientInst.publish(top, JSON.stringify({ sender: this.clientId, forceReplace: true, events: [] }), { qos: 0, retain: true });
            } catch (_) {}
          });
        }

        const topicsToSubscribe = buildTopicsToSubscribe();
        clientInst.subscribe(topicsToSubscribe, { qos: 0 }, (err) => {
          if (!err) {
            this._emit('p2p-ready', { id: this.cleanRoom, count: this.connectedPeersCount });
            this._announcePresence();

            // When Port 443 connects on an active PC/Phone screen, seed current room & Master rooms onto Port 443
            if (isPort443 && this.role !== 'watch' && this.role !== 'viewer') {
              try {
                if (this._state && Array.isArray(this._state.timers) && this._state.timers.length > 0 && !this._state.isEmptyDefault) {
                  const payload = JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: this._sanitizeStateForNetwork(this._state) });
                  clientInst.publish(this.mqttTopicState, payload, { qos: 0, retain: true });
                }
                if (this.role === 'master') {
                  const list = this.getEventsList();
                  const deletedCodes = Array.from(this._getDeletedEvents());
                  if (list && list.length > 0) {
                    clientInst.publish(this.mqttTopicRegistry, JSON.stringify({ sender: this.clientId, forceReplace: false, events: list, deleted: deletedCodes }), { qos: 0, retain: true });
                  }
                  Object.keys(localStorage).forEach(k => {
                    if (k.startsWith('stagetimer_v10_state_')) {
                      const rCode = k.replace('stagetimer_v10_state_', '').toUpperCase().trim();
                      if (!rCode || this._getDeletedEvents().has(rCode)) return;
                      const raw = localStorage.getItem(k);
                      if (!raw) return;
                      const parsed = JSON.parse(raw);
                      if (parsed && Array.isArray(parsed.timers) && parsed.timers.length > 0 && !parsed.isEmptyDefault) {
                        const topPrefix = this.mqttTopicPrefix || 'stagetimer_v10';
                        clientInst.publish(`${topPrefix}/${rCode}/state`, JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: this._sanitizeStateForNetwork(parsed) }), { qos: 0, retain: true });
                      }
                    }
                  });
                }
              } catch (_) {}
            }

            setTimeout(() => {
              try {
                this.sendDeviceCommand('ALL', { action: 'request_registry' });
                this.sendDeviceCommand('ALL', { action: 'request_room_state', room: this.cleanRoom });
              } catch (_) {}
            }, 350);
          }
        });
      });

      clientInst.on('message', (topic, payload) => {
        try {
          const payloadStr = payload.toString();
          this._emit('mqtt-raw-message', { topic, payload: payloadStr });

          // Handle empty retained payloads (official MQTT RFC mechanism to clear retained topics from broker)
          if (!payloadStr || payloadStr.trim() === '') {
            if (topic === this.mqttTopicState) {
              this._recordDeletedEvent(this.cleanRoom);
            } else if (topic.startsWith('stagetimer_v10/') && topic.endsWith('/state')) {
              const parts = topic.split('/');
              const roomCode = parts[1];
              if (roomCode && roomCode !== '_events_list') {
                this._recordDeletedEvent(roomCode);
                this._emit('multi-room-deleted', { room: roomCode });
              }
            }
            return;
          }

          let msg = null;
          try { msg = JSON.parse(payloadStr); } catch (_) {}
          if (!msg) return;

          // Bridge state & registry from Port 8084 to Port 443 automatically if this client is an active station
          if (!isPort443 && port443Client && port443Client.connected && msg.sender !== this.clientId) {
            if ((this.role === 'master' || this.role === 'regies' || this.role === 'controller' || this.role === 'operator') &&
                ((topic.startsWith('stagetimer_v10/') && topic.endsWith('/state')) || topic === this.mqttTopicRegistry)) {
              const sigKey = `${topic}:${msg.data?.updatedAt || msg.sentAt || payloadStr.length}`;
              const nowMs = Date.now();
              if (!this._bridgedMsgCache.has(sigKey) || (nowMs - this._bridgedMsgCache.get(sigKey)) > 2000) {
                this._bridgedMsgCache.set(sigKey, nowMs);
                if (this._bridgedMsgCache.size > 150) {
                  const oldest = this._bridgedMsgCache.keys().next().value;
                  this._bridgedMsgCache.delete(oldest);
                }
                try {
                  port443Client.publish(topic, payloadStr, { qos: 0, retain: true });
                } catch (_) {}
              }
            }
          }

          if (topic.includes('/webrtc_signal')) {
            if (msg.sender === this.clientId) return;
            if (!this._seenWebRtcSigs) this._seenWebRtcSigs = new Set();
            if (msg.sigId) {
              if (this._seenWebRtcSigs.has(msg.sigId)) return;
              this._seenWebRtcSigs.add(msg.sigId);
              if (this._seenWebRtcSigs.size > 300) {
                const first = this._seenWebRtcSigs.values().next().value;
                this._seenWebRtcSigs.delete(first);
              }
            }
            this._emit('webrtc-signal', { topic, msg });
            return;
          }

          // Remote device commands (switch view, change room, reload, purge)
          if (topic === this.mqttTopicCommands ||
              topic === this.mqttTopicAllCmd ||
              topic === this.mqttTopicDeviceCmd ||
              topic === this.mqttTopicRoomCmd ||
              topic.startsWith('stagetimer_v10/_cmd/') ||
              topic.startsWith('stagetimer_v10/_cmd_room/')) {
            if (msg.sender === this.clientId) return;
            this._handleRemoteCommand(msg);
            return;
          }

          // Room video config update (dedicated topic so video never overwrites timers)
          if (topic === this.mqttTopicVideo) {
            if (msg.sender === this.clientId) return;
            const vidData = msg.video || msg.data || msg;
            if (vidData && typeof vidData === 'object') {
              this._applyIncomingVideoConfig(vidData, true);
            }
            return;
          } else if (topic.startsWith(`${this.mqttTopicPrefix}/`) && topic.endsWith('/video')) {
            const parts = topic.split('/');
            const roomCode = parts[parts.length - 2];
            const vidData = msg.video || msg.data || msg;
            if (roomCode && vidData && typeof vidData === 'object') {
              this._emit('multi-room-video', { room: roomCode, video: vidData });
            }
            return;
          }

          // Room Telegram config update (dedicated retained topic so config never gets overwritten)
          if (topic === this.mqttTopicTelegram) {
            if (msg.sender === this.clientId) return;
            const tgData = msg.telegram || msg.data || msg;
            if (tgData && typeof tgData === 'object') {
              this._applyIncomingTelegramConfig(tgData, true);
            }
            return;
          } else if (topic.startsWith('stagetimer_v10/') && topic.endsWith('/telegram')) {
            const parts = topic.split('/');
            const roomCode = parts[1];
            const tgData = msg.telegram || msg.data || msg;
            if (roomCode && tgData && typeof tgData === 'object') {
              this._emit('multi-room-telegram', { room: roomCode, telegram: tgData });
            }
            return;
          }

          // Room state update
          if (topic === this.mqttTopicState) {
            if (msg.sender === this.clientId) return;
            if (msg.deleted) {
              this._recordDeletedEvent(this.cleanRoom);
              return;
            }
            if (msg.data) {
              this._emit('connected');
              this._applyIncomingState(msg.data, true);
            }
          } else if (topic.startsWith('stagetimer_v10/') && topic.endsWith('/state')) {
            // Multi-room state for Master Régie and Watch
            const parts = topic.split('/');
            const roomCode = parts[1];
            if (roomCode && roomCode !== '_events_list') {
              if (msg.deleted) {
                this._recordDeletedEvent(roomCode);
                this._emit('multi-room-deleted', { room: roomCode });
              } else if (msg.data) {
                this._emit('multi-room-state', { room: roomCode, data: msg.data });
              }
            }
          } else if (topic === this.mqttTopicRegistry) {
            if (msg && msg.sender === this.clientId) return; // Prevent echo feedback loops
            if (msg && Array.isArray(msg.events)) {
              this._mergeIncomingRegistry(msg.events, Boolean(msg.forceReplace), msg.deleted || [], msg.deletedMap || null);
            }
          } else if (topic === this.mqttTopicPresence) {
            if (msg.clientId) {
              this.peersMap.set(msg.clientId, Date.now());
              this._cleanupPeers();
            }
          } else if (topic === 'stagetimer_v10/_device_removed') {
            if (msg && msg.deviceUuid) {
              this.purgedDevicesSet.add(msg.deviceUuid);
              this.globalDevicesMap.delete(msg.deviceUuid);
              this._emit('devices-update', this.getOnlineDevices());
            }
          } else if (topic === this.mqttTopicGlobalPresence) {
            if (msg.deviceUuid && msg.ts) {
              if (this.purgedDevicesSet.has(msg.deviceUuid)) {
                return;
              }
              const existing = this.globalDevicesMap.get(msg.deviceUuid);
              this.globalDevicesMap.set(msg.deviceUuid, {
                ...msg,
                firstSeen: existing?.firstSeen || msg.firstSeen || Date.now(),
                lastSeen: Date.now()
              });
              this._cleanupGlobalDevices();
              this._emit('devices-update', this.getOnlineDevices());
            }
          }
        } catch (e) {}
      });

      clientInst.on('offline', () => {
        if (!this.mqttClient.connected) {
          this._emit('disconnected');
        }
      });

      clientInst.on('error', () => {
        // Silently swallow broker connection errors to prevent unhandled EventEmitter throws
      });
    };

    allClients.forEach((cInst, idx) => {
      attachClientHandlers(cInst, idx > 0);
    });

    setInterval(() => this._announcePresence(), 5000);
    setInterval(() => this._cleanupGlobalDevices(), 4000);
    let _masterPeriodicCycle = 0;
    setInterval(() => {
      const isControllerRole = this.role === 'controller' || this.role === 'operator' || this.role === 'master' || this.role === 'regies' || this.role === 'dc';
      if (isControllerRole && this._state?.timers?.some(t => t.state === 'running')) {
        this._commitStateChange(true);
      }
      if (this.role === 'master') {
        _masterPeriodicCycle++;
        const shouldBroadcastAll = (_masterPeriodicCycle % 3 === 0);
        try {
          const prefix = this.mqttTopicPrefix || 'stagetimer_v10';
          Object.keys(localStorage).forEach(k => {
            if (!k.startsWith('stagetimer_v10_state_')) return;
            const rCode = k.replace('stagetimer_v10_state_', '').toUpperCase().trim();
            if (!rCode || rCode === this.cleanRoom || this._getDeletedEvents().has(rCode)) return;
            const raw = localStorage.getItem(k);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.timers) && parsed.timers.length > 0 && !parsed.isEmptyDefault) {
              const isRunning = parsed.timers.some(t => t.state === 'running');
              if (isRunning && typeof this._publishHttpsRelayPayload === 'function') {
                this._publishHttpsRelayPayload(rCode, parsed);
              }
              if (this.mqttClient && this.mqttClient.connected && (isRunning || shouldBroadcastAll)) {
                const payload = JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: this._sanitizeStateForNetwork(parsed) });
                this.mqttClient.publish(`${prefix}/${rCode}/state`, payload, { qos: 0, retain: true });
              }
            }
          });
        } catch (_) {}
      }
    }, 1500);
  }

  _initLocalHubSync() {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;

    let targetHubUrl = null;

    try {
      const urlParams = new URLSearchParams(window.location.search);
      const hubParam = urlParams.get('hub') || urlParams.get('lan');
      if (hubParam) {
        if (hubParam.startsWith('ws://') || hubParam.startsWith('wss://')) {
          targetHubUrl = hubParam;
        } else if (hubParam === '1' || hubParam === 'true') {
          targetHubUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
        } else {
          const port = hubParam.includes(':') ? hubParam : `${hubParam}:3000`;
          targetHubUrl = `ws://${port}/ws`;
        }
        try { localStorage.setItem('stagetimer_local_hub_url', targetHubUrl); } catch (_) {}
      } else {
        const storedHub = localStorage.getItem('stagetimer_local_hub_url');
        if (storedHub && (storedHub.startsWith('ws://') || storedHub.startsWith('wss://'))) {
          targetHubUrl = storedHub;
        } else {
          const hostname = window.location.hostname || '';
          const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local');
          const isPrivateIp = /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(hostname);
          const isCustomPort = window.location.port === '3000' || window.location.port === '8080';

          if (isLocalhost || (isPrivateIp && isCustomPort)) {
            targetHubUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
          }
        }
      }
    } catch (_) {}

    if (targetHubUrl) {
      this._connectLocalHubWs(targetHubUrl);
    }
  }

  _connectLocalHubWs(hubUrl) {
    if (!hubUrl || typeof WebSocket === 'undefined') return;
    this.localHubUrl = hubUrl;
    this._localHubClosing = false;

    try {
      if (this.localHubWs) {
        try { this.localHubWs.close(); } catch (_) {}
      }

      const ws = new WebSocket(hubUrl);
      this.localHubWs = ws;

      ws.onopen = () => {
        this.isLocalHubConnected = true;
        this._localHubBackoff = 1000;
        console.log('[ShowFlow Hub] Ligado com sucesso ao Hub Local LAN:', hubUrl);

        // Join room channel
        this._sendLocalHub({
          type: 'join',
          room: this.cleanRoom,
          client: {
            clientId: this.clientId,
            deviceUuid: this.deviceUuid,
            role: this.role
          }
        });

        // NTP Sync (time ping)
        this._sendLocalHub({
          type: 'time_ping',
          clientSentAt: Date.now()
        });

        // Announce presence immediately
        this._announcePresence();

        // Push state if active controller/operator
        if (this._state && Array.isArray(this._state.timers) && this._state.timers.length > 0 && !this._state.isEmptyDefault) {
          this._sendLocalHub({
            type: 'sync_state',
            room: this.cleanRoom,
            data: this._sanitizeStateForNetwork(this._state),
            sender: this.clientId,
            sentAt: this.getTrueTime()
          });
        }

        this._emit('local-hub-connected', { url: hubUrl });
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (!msg || typeof msg !== 'object') return;

          if (msg.type === 'time_pong') {
            const now = Date.now();
            const rtt = Math.max(0, now - (msg.clientSentAt || now));
            const serverMidpoint = msg.serverNow || now;
            this._serverTimeDrift = serverMidpoint - (now - Math.round(rtt / 2));
            return;
          }

          if (msg.type === 'sync_state') {
            const incRoom = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
            if (incRoom === this.cleanRoom && msg.data) {
              this._applyIncomingState(msg.data, true, msg.sentAt);
            } else if (this.role === 'master' && msg.data) {
              this._emit('multi-room-state', { room: incRoom, data: msg.data });
            }
            return;
          }

          if (msg.type === 'remote_cmd') {
            const cmd = msg.command || msg;
            this._handleRemoteCommand(cmd);
            return;
          }

          if (msg.type === 'presence') {
            const dev = msg.device;
            if (dev && dev.deviceUuid) {
              if (this.purgedDevicesSet.has(dev.deviceUuid)) return;
              const existing = this.globalDevicesMap.get(dev.deviceUuid);
              this.globalDevicesMap.set(dev.deviceUuid, {
                ...dev,
                firstSeen: existing?.firstSeen || dev.firstSeen || Date.now(),
                lastSeen: Date.now()
              });
              this._cleanupGlobalDevices();
              this._emit('devices-update', this.getOnlineDevices());
            }
            return;
          }
        } catch (_) {}
      };

      ws.onclose = () => {
        this.isLocalHubConnected = false;
        if (!this._localHubClosing) {
          setTimeout(() => {
            if (!this._localHubClosing) {
              this._connectLocalHubWs(hubUrl);
            }
          }, this._localHubBackoff);
          this._localHubBackoff = Math.min(10000, Math.round(this._localHubBackoff * 1.5));
        }
        this._emit('local-hub-disconnected');
      };

      ws.onerror = () => {
        this.isLocalHubConnected = false;
      };
    } catch (err) {
      this.isLocalHubConnected = false;
    }
  }

  _sendLocalHub(payload) {
    if (!this.localHubWs || this.localHubWs.readyState !== 1) return false;
    try {
      this.localHubWs.send(JSON.stringify(payload));
      return true;
    } catch (_) {
      return false;
    }
  }

  getSyncStatus() {
    const isCloud = Boolean(this.mqttClient && this.mqttClient.connected);
    const isHub = Boolean(this.isLocalHubConnected);
    if (isCloud && isHub) return 'hybrid';
    if (isHub) return 'local_hub';
    if (isCloud) return 'cloud';
    return 'offline';
  }

  _scheduleCloudBackup(delayMs = 8000) {
    if (this._cloudBackupTimer) clearTimeout(this._cloudBackupTimer);
    this._cloudBackupTimer = setTimeout(() => {
      this.saveCloudSnapshotNow();
    }, delayMs);
  }

  _getStaticSnapshotsStorageKey(roomCode = this.cleanRoom) {
    const clean = String(roomCode || this.cleanRoom || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    return `stagetimer_cloud_snapshots_${clean}`;
  }

  _getLocalSnapshots(roomCode = this.cleanRoom) {
    try {
      const key = this._getStaticSnapshotsStorageKey(roomCode);
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  _saveLocalSnapshot(roomCode = this.cleanRoom, revSummary, stateData) {
    try {
      const key = this._getStaticSnapshotsStorageKey(roomCode);
      let list = this._getLocalSnapshots(roomCode);
      list.unshift({
        ...revSummary,
        state: stateData
      });
      if (list.length > 25) list = list.slice(0, 25);
      localStorage.setItem(key, JSON.stringify(list));
      return true;
    } catch (_) {
      return false;
    }
  }

  async saveCloudSnapshotNow(label = '') {
    if (!this._state || this._state.isEmptyDefault) return false;
    const isWriter = this.role === 'controller' || this.role === 'operator' || this.role === 'master' || this.role === 'dc';
    if (!isWriter) return false;

    const now = Date.now();
    const revId = `rev_${now}_${Math.random().toString(36).substr(2, 6)}`;
    const sanitized = this._sanitizeStateForNetwork(this._state);

    const revSummary = {
      revId,
      savedAt: now,
      savedTimeStr: new Date(now).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      timerCount: Array.isArray(sanitized.timers) ? sanitized.timers.length : 0,
      showState: sanitized.theatre?.showState || 'pre',
      currentDay: sanitized.currentDay || 1,
      label: label || `Snapshot ${this.role}`,
      sender: this.clientId
    };

    // 1. Always store locally in browser (100% functional on GitHub Pages & offline)
    this._saveLocalSnapshot(this.cleanRoom, revSummary, sanitized);
    this._lastCloudBackupAt = now;
    this._lastCloudRevision = revId;

    // 2. Relay to Local Hub if connected in the venue
    this._sendLocalHub({
      type: 'save_snapshot',
      room: this.cleanRoom,
      revision: revSummary,
      data: sanitized
    });

    // 3. Attempt serverless store (silently ignored on GitHub Pages without errors)
    try {
      const isGitHubPages = typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');
      if (!isGitHubPages && typeof fetch === 'function') {
        const endpoint = (window.location.origin ? `${window.location.origin}` : '') + '/.netlify/functions/cloud-store';
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save_state',
            room: this.cleanRoom,
            sender: this.clientId,
            label: revSummary.label,
            state: sanitized
          })
        }).catch(() => {});
      }
    } catch (_) {}

    this._emit('cloud-backup-saved', { room: this.cleanRoom, revision: revId });
    return true;
  }

  async fetchCloudRevisions(roomCode = this.cleanRoom) {
    const clean = String(roomCode || this.cleanRoom || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const localRevs = this._getLocalSnapshots(clean).map(item => ({
      revId: item.revId,
      savedAt: item.savedAt,
      savedTimeStr: item.savedTimeStr,
      timerCount: item.timerCount,
      showState: item.showState,
      currentDay: item.currentDay,
      label: item.label,
      sender: item.sender,
      isLocal: true
    }));

    // If serverless is available, merge remote revisions
    try {
      const isGitHubPages = typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');
      if (!isGitHubPages && typeof fetch === 'function') {
        const endpoint = `/.netlify/functions/cloud-store?action=list_revisions&room=${encodeURIComponent(clean)}`;
        const res = await fetch(endpoint).catch(() => null);
        if (res && res.ok) {
          const json = await res.json().catch(() => null);
          if (json && Array.isArray(json.revisions)) {
            const seen = new Set(localRevs.map(r => r.revId));
            json.revisions.forEach(r => {
              if (!seen.has(r.revId)) {
                localRevs.push(r);
                seen.add(r.revId);
              }
            });
          }
        }
      }
    } catch (_) {}

    return localRevs.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  }

  async restoreCloudRevision(roomCode = this.cleanRoom, revId) {
    if (!revId) return false;
    const clean = String(roomCode || this.cleanRoom || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');

    // 1. Check local snapshots store (instant & works on GitHub Pages)
    const localList = this._getLocalSnapshots(clean);
    const found = localList.find(item => item.revId === revId);
    if (found && found.state) {
      this._applyIncomingState(found.state, true);
      this._commitStateChange(true);
      return true;
    }

    // 2. Fallback to serverless store if not in local browser
    try {
      const endpoint = `/.netlify/functions/cloud-store?action=get_state&room=${encodeURIComponent(clean)}&revId=${encodeURIComponent(revId)}`;
      const res = await fetch(endpoint).catch(() => null);
      if (res && res.ok) {
        const json = await res.json().catch(() => null);
        if (json && json.ok && json.state) {
          this._applyIncomingState(json.state, true);
          this._commitStateChange(true);
          return true;
        }
      }
    } catch (_) {}

    return false;
  }

  getOrganizationProfile() {
    try {
      const code = this.orgNamespace || localStorage.getItem('stagetimer_org_namespace') || '';
      const name = localStorage.getItem('stagetimer_org_name') || (code ? `Organização ${code}` : 'ShowFlow Global');
      const plan = localStorage.getItem('stagetimer_org_plan') || 'festival_enterprise';
      return { code, name, plan };
    } catch (_) {
      return { code: '', name: 'ShowFlow Global', plan: 'festival_enterprise' };
    }
  }

  setOrganizationProfile(profile) {
    if (!profile || typeof profile !== 'object') return false;
    try {
      const cleanCode = String(profile.code || '').toUpperCase().trim().replace(/[^A-Z0-9_-]/g, '');
      const cleanName = String(profile.name || '').trim();
      const plan = String(profile.plan || 'festival_enterprise').toLowerCase().trim();

      if (cleanCode) {
        localStorage.setItem('stagetimer_org_namespace', cleanCode);
        this.orgNamespace = cleanCode;
      } else {
        localStorage.removeItem('stagetimer_org_namespace');
        this.orgNamespace = '';
      }

      if (cleanName) {
        localStorage.setItem('stagetimer_org_name', cleanName);
      }
      localStorage.setItem('stagetimer_org_plan', plan);

      this._emit('org-profile-update', { code: cleanCode, name: cleanName, plan });
      return true;
    } catch (_) {
      return false;
    }
  }

  generateTeamInviteLinks(targetRoom = this.cleanRoom) {
    const room = String(targetRoom || this.cleanRoom || 'PALCO1').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const org = this.orgNamespace || '';
    const orgSuffix = org ? `&org=${encodeURIComponent(org)}` : '';

    const base = (typeof window !== 'undefined' && window.location)
      ? window.location.href.split('?')[0].replace(/\/[^/]*$/, '/')
      : './';

    return {
      admin: `${base}master.html?room=${room}${orgSuffix}`,
      controller: `${base}controller.html?room=${room}${orgSuffix}`,
      operator: `${base}operator.html?room=${room}${orgSuffix}`,
      dc: `${base}dc.html?room=${room}${orgSuffix}`,
      cueSom: `${base}cue-station.html?room=${room}&dept=Som${orgSuffix}`,
      cueLuz: `${base}cue-station.html?room=${room}&dept=Luz${orgSuffix}`,
      cueVideo: `${base}cue-station.html?room=${room}&dept=Vídeo${orgSuffix}`,
      cuePalco: `${base}cue-station.html?room=${room}&dept=Palco${orgSuffix}`,
      regies: `${base}regies.html?room=${room}&station=foh${orgSuffix}`,
      viewer: `${base}viewer.html?room=${room}${orgSuffix}`,
      watch: `${base}watch.html?room=${room}${orgSuffix}`,
      lineup: `${base}lineup.html?room=${room}${orgSuffix}`
    };
  }

  async _fetchInitialCloudBackupIfEmpty() {
    if (this._state && Array.isArray(this._state.timers) && this._state.timers.length > 0 && !this._state.isEmptyDefault) {
      return;
    }
    try {
      const endpoint = `/.netlify/functions/cloud-store?action=get_state&room=${encodeURIComponent(this.cleanRoom)}`;
      const res = await fetch(endpoint);
      if (!res.ok) return;
      const json = await res.json();
      if (json && json.ok && json.state && Array.isArray(json.state.timers) && json.state.timers.length > 0) {
        if (!this._state || this._state.isEmptyDefault) {
          console.log('[ShowFlow Cloud] Estado recuperado com sucesso da Cloud Store:', this.cleanRoom);
          this._applyIncomingState(json.state, true);
          this._emit('room-state', this._state);
        }
      }
    } catch (_) {}
  }

  _cleanupGlobalDevices() {
    const now = Date.now();
    for (const [uuid, dev] of this.globalDevicesMap.entries()) {
      if (now - (dev.lastSeen || 0) > 20000) {
        this.globalDevicesMap.delete(uuid);
      }
    }
  }

  getOnlineDevices() {
    this._cleanupGlobalDevices();
    // ALWAYS stable order: firstSeen ascending, then deviceUuid so order never swaps
    return Array.from(this.globalDevicesMap.values()).sort((a, b) => {
      const diff = (a.firstSeen || 0) - (b.firstSeen || 0);
      if (diff !== 0) return diff;
      return String(a.deviceUuid).localeCompare(String(b.deviceUuid));
    });
  }

  deleteDevice(deviceUuid) {
    if (!deviceUuid) return;
    this.purgedDevicesSet.add(deviceUuid);
    this.globalDevicesMap.delete(deviceUuid);

    // If deleting this own device screen locally
    if (deviceUuid === this.deviceUuid) {
      try {
        sessionStorage.clear();
        localStorage.removeItem('stagetimer_master_active');
        localStorage.removeItem('stagetimer_master_auth_v12');
        localStorage.removeItem('stagetimer_auth_unlocked');
        localStorage.removeItem('stagetimer_unlocked_event');
        localStorage.removeItem('stagetimer_device_room');
        localStorage.removeItem('stagetimer_last_room');
        localStorage.removeItem('stagetimer_auth_admin');
        localStorage.removeItem('stagetimer_auth_operator');
        const allKeys = Object.keys(localStorage);
        for (let i = 0; i < allKeys.length; i++) {
          const k = allKeys[i];
          if (
            k.startsWith('stagetimer_auth') ||
            k.startsWith('stagetimer_master') ||
            k.startsWith('stagetimer_unlocked')
          ) {
            localStorage.removeItem(k);
          }
        }
      } catch (e) {}
      window.location.replace(`index.html?revoked=1&_ts=${Date.now()}`);
      return;
    }

    // Send remote command to tell device to revoke all credentials and return to portal
    this.sendDeviceCommand(deviceUuid, { action: 'delete_device', logout: true, revoke: true });

    if (this.mqttClient && this.mqttClient.connected) {
      try {
        this.mqttClient.publish(
          'stagetimer_v10/_device_removed',
          JSON.stringify({ deviceUuid, removed: true, ts: Date.now() }),
          { qos: 0, retain: false }
        );
      } catch (e) {}
    }

    this._emit('devices-update', this.getOnlineDevices());
  }

  clearInactiveDevices(maxIdleMs = 10000) {
    const now = Date.now();
    for (const [uuid, dev] of this.globalDevicesMap.entries()) {
      if (uuid !== this.deviceUuid && (now - (dev.lastSeen || 0) > maxIdleMs)) {
        this.purgedDevicesSet.add(uuid);
        this.globalDevicesMap.delete(uuid);
      }
    }
    this._emit('devices-update', this.getOnlineDevices());
  }

  sendDeviceCommand(targetDeviceUuid, command) {
    const target = String(targetDeviceUuid || 'ALL').trim();
    const payload = {
      sender: this.clientId,
      sentAt: Date.now(),
      targetUuid: target,
      ...command
    };
    payload.sig = this._computeCommandSignature(payload);

    // 1. Instant local BroadcastChannel (cross-tab / same machine)
    if (this.cmdChannel) {
      try {
        this.cmdChannel.postMessage({ ...payload, _via: 'local' });
      } catch (e) {}
    }

    // 2. Local Hub WebSocket (Offline LAN)
    this._sendLocalHub({
      type: 'remote_cmd',
      room: this.cleanRoom,
      command: payload,
      sender: this.clientId
    });

    // 3. Cloud MQTT (cross-device over network)
    if (this.mqttClient && this.mqttClient.connected) {
      try {
        const json = JSON.stringify(payload);
        // Universal command channel so every device receives the command without topic loss
        this.mqttClient.publish(this.mqttTopicCommands, json, { qos: 0, retain: false });

        const cmdPrefix = this.mqttTopicPrefix || 'stagetimer_v10';
        if (target === 'ALL') {
          this.mqttClient.publish(this.mqttTopicAllCmd, json, { qos: 0, retain: false });
        } else {
          this.mqttClient.publish(`${cmdPrefix}/_cmd/${target}`, json, { qos: 0, retain: false });
        }
      } catch (e) {}
    }
  }

  sendRoomCommand(roomCode, command) {
    const clean = (roomCode || this.cleanRoom || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const payload = {
      sender: this.clientId,
      sentAt: Date.now(),
      targetUuid: 'ALL',
      room: clean,
      ...command
    };
    payload.sig = this._computeCommandSignature(payload);

    if (this.cmdChannel) {
      try {
        this.cmdChannel.postMessage({ ...payload, _via: 'local' });
      } catch (e) {}
    }

    // Local Hub WebSocket (Offline LAN)
    this._sendLocalHub({
      type: 'remote_cmd',
      room: clean,
      command: payload,
      sender: this.clientId
    });

    if (command && command.skipMqtt) return;
    if (!this.mqttClient || !this.mqttClient.connected) return;
    try {
      const json = JSON.stringify(payload);
      const cmdPrefix = this.mqttTopicPrefix || 'stagetimer_v10';
      const topic = `${cmdPrefix}/_cmd_room/${clean}`;
      this.mqttClient.publish(topic, json, { qos: 0, retain: false });
      if (!(command && command.roomOnly)) {
        this.mqttClient.publish(this.mqttTopicCommands, json, { qos: 0, retain: false });
      }
    } catch (e) {}
  }

  announcePresenceNow() {
    this._announcePresence();
  }

  getRoomTechUsers(roomCode = this.cleanRoom) {
    const clean = String(roomCode || this.cleanRoom || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const devices = this.getOnlineDevices();
    const names = [];
    const seen = new Set();
    devices.forEach(dev => {
      const devRoom = String(dev.room || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (devRoom !== clean) return;
      const isRegieTech = (dev.viewKey === 'regies' || String(dev.path || '').includes('regies')) && dev.regieStation === 'tech';
      const name = String(dev.techName || '').trim();
      if (isRegieTech && name) {
        const key = name.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          names.push(name);
        }
      }
    });
    return names;
  }

  _regenerateTabUuid() {
    const oldUuid = this.deviceUuid;
    const oldTopic = this.mqttTopicDeviceCmd;
    this.deviceUuid = 'dev_' + Math.random().toString(36).substring(2, 7) + '_' + Math.random().toString(36).substring(2, 6);
    try { sessionStorage.setItem('stagetimer_screen_uuid', this.deviceUuid); } catch (e) {}
    this.mqttTopicDeviceCmd = `stagetimer_v10/_cmd/${this.deviceUuid}`;
    if (this.mqttClient && this.mqttClient.connected) {
      try { this.mqttClient.unsubscribe(oldTopic); } catch (e) {}
      try { this.mqttClient.subscribe(this.mqttTopicDeviceCmd, { qos: 0 }); } catch (e) {}
    }
    console.warn('[Sync] UUID partilhado com outro separador; novo UUID deste separador:', oldUuid, '→', this.deviceUuid);
    this._announcePresence();
  }

  _announcePresence() {
    const pathFile = typeof location !== 'undefined' ? (location.pathname.split('/').pop() || 'index.html') : 'index.html';
    const viewKey = this._getCurrentViewKey();
    const regieStation = (viewKey === 'regies' && typeof localStorage !== 'undefined')
      ? (localStorage.getItem('stagetimer_regie_station') || 'foh')
      : '';
    const techName = (viewKey === 'regies' && regieStation === 'tech' && typeof localStorage !== 'undefined')
      ? (localStorage.getItem('stagetimer_regie_tech_name') || '').trim()
      : '';

    const devPayload = {
      clientId: this.clientId,
      deviceUuid: this.deviceUuid,
      deviceName: (typeof localStorage !== 'undefined' && localStorage.getItem('stagetimer_tv_device_name')) || '',
      userEmail: (typeof localStorage !== 'undefined' && localStorage.getItem('stagetimer_user_email')) || '',
      isPairedTv: (typeof localStorage !== 'undefined' && localStorage.getItem('stagetimer_tv_paired') === '1'),
      label: this._getDeviceLabel(),
      os: this._getDeviceOS(),
      viewKey,
      regieStation,
      techName,
      role: this.role,
      room: this.cleanRoom,
      roomTitle: this._state?.name || this.cleanRoom,
      path: pathFile,
      firstSeen: this.firstSeen,
      ts: Date.now()
    };

    // Record self in global devices immediately (even before MQTT connects)
    const existing = this.globalDevicesMap.get(this.deviceUuid);
    this.globalDevicesMap.set(this.deviceUuid, {
      ...devPayload,
      firstSeen: existing?.firstSeen || this.firstSeen,
      lastSeen: Date.now()
    });

    if (this.cmdChannel) {
      try {
        this.cmdChannel.postMessage({
          type: 'local-presence',
          sender: this.clientId,
          payload: devPayload
        });
      } catch (e) {}
    }

    // Local Hub WebSocket (Offline LAN)
    this._sendLocalHub({
      type: 'presence',
      room: this.cleanRoom,
      device: devPayload,
      sender: this.clientId
    });

    if (this.mqttClient && this.mqttClient.connected) {
      this.peersMap.set(this.clientId, Date.now());
      const jsonStr = JSON.stringify(devPayload);
      this.mqttClient.publish(this.mqttTopicPresence, jsonStr, { qos: 0, retain: false });
      this.mqttClient.publish(this.mqttTopicGlobalPresence, jsonStr, { qos: 0, retain: false });
      this._cleanupPeers();
    }
  }

  _cleanupPeers() {
    const now = Date.now();
    for (const [id, lastSeen] of this.peersMap.entries()) {
      if (now - lastSeen > 24000) {
        this.peersMap.delete(id);
      }
    }
    this.connectedPeersCount = Math.max(1, this.peersMap.size);
    this._emit('p2p-peers-update', { count: this.connectedPeersCount });
  }

  _createDefaultRoom(id) {
    const defaultTitle = id === 'PALCO1' ? 'Palco Principal' : id;
    return {
      id: id,
      name: defaultTitle,
      currentDay: 1,
      days: {
        '1': []
      },
      timers: [],
      activeTimerId: null,
      message: { text: '', visible: false, level: 'info' },
      regieCall: { fohCallingStage: false, stageCallingFoh: false, triggeredAt: 0, triggeredBy: '' },
      regieMessage: { id: '', text: '', visible: false, sentAt: 0, sentTimeStr: '', ackFoh: null, ackStage: null, ackTech: null, ackTechUsers: {} },
      regieHistory: [],
      theatre: this._createDefaultTheatreState(),
      video: this._createDefaultVideoState(),
      integrations: this._createDefaultIntegrationsState(),
      theme: { viewerBg: '#000000', controllerBg: '#0f0f1a' },
      updatedAt: 0,
      isEmptyDefault: true
    };
  }

  _ensureDaysStructure() {
    if (!this._state) return;
    if (!this._state.days || typeof this._state.days !== 'object') {
      this._state.days = { '1': Array.isArray(this._state.timers) ? [...this._state.timers] : [] };
    }
    if (!this._state.currentDay) {
      this._state.currentDay = 1;
    }
    const curDayKey = String(this._state.currentDay);
    if (!Array.isArray(this._state.days[curDayKey])) {
      this._state.days[curDayKey] = Array.isArray(this._state.timers) ? [...this._state.timers] : [];
    }
    this._ensureRegieStructure();
    this._ensureTheatreStructure();
    this._ensureVideoStructure();
    this._ensureIntegrationsStructure();
  }

  _ensureRegieStructure() {
    if (!this._state) return;
    if (!this._state.regieCall || typeof this._state.regieCall !== 'object') {
      this._state.regieCall = { fohCallingStage: false, stageCallingFoh: false, triggeredAt: 0, triggeredBy: '' };
    }
    if (!this._state.regieMessage || typeof this._state.regieMessage !== 'object') {
      this._state.regieMessage = { id: '', text: '', visible: false, sentAt: 0, sentTimeStr: '', ackFoh: null, ackStage: null, ackTech: null, ackTechUsers: {} };
    } else {
      if (this._state.regieMessage.ackTech === undefined) this._state.regieMessage.ackTech = null;
      if (!this._state.regieMessage.ackTechUsers || typeof this._state.regieMessage.ackTechUsers !== 'object') {
        this._state.regieMessage.ackTechUsers = {};
      }
    }
    if (!Array.isArray(this._state.regieHistory)) {
      this._state.regieHistory = [];
    } else {
      this._state.regieHistory.forEach(item => {
        if (item && item.type === 'msg') {
          if (!item.ackTechUsers || typeof item.ackTechUsers !== 'object') {
            item.ackTechUsers = {};
          }
        }
      });
    }
    // Auto-expire calls older than 5.5 seconds across any client/device
    if (this._state.regieCall && (this._state.regieCall.fohCallingStage || this._state.regieCall.stageCallingFoh)) {
      if (this._state.regieCall.triggeredAt && (Date.now() - this._state.regieCall.triggeredAt > 5500)) {
        this._state.regieCall.fohCallingStage = false;
        this._state.regieCall.stageCallingFoh = false;
      }
    }
  }

  _getRegieAckCache() {
    if (!this._regieAckCache) {
      this._regieAckCache = new Map();
    }
    return this._regieAckCache;
  }

  _formatTechSummaryFromUsers(ackTechUsers, fallbackAckTech = null) {
    if (ackTechUsers && typeof ackTechUsers === 'object') {
      const entries = Object.entries(ackTechUsers).filter(([k, v]) => k && v);
      if (entries.length > 0) {
        return entries.map(([name, time]) => (name === 'Técnico' ? time : `${name} (${time})`)).join(', ');
      }
    }
    return fallbackAckTech || null;
  }

  _recordInRegieAckCache(msgId, { ackFoh, ackStage, ackTech, ackTechUsers } = {}) {
    if (!msgId) return;
    const cache = this._getRegieAckCache();
    const cur = cache.get(msgId) || { ackFoh: null, ackStage: null, ackTech: null, ackTechUsers: {} };
    if (ackFoh) cur.ackFoh = cur.ackFoh || ackFoh;
    if (ackStage) cur.ackStage = cur.ackStage || ackStage;
    if (ackTechUsers && typeof ackTechUsers === 'object') {
      Object.entries(ackTechUsers).forEach(([u, t]) => {
        if (u && t && !cur.ackTechUsers[u]) {
          cur.ackTechUsers[u] = t;
        }
      });
    }
    if (ackTech && !cur.ackTech) cur.ackTech = ackTech;
    cur.ackTech = this._formatTechSummaryFromUsers(cur.ackTechUsers, cur.ackTech);
    cache.set(msgId, cur);
    if (cache.size > 60) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
  }

  _reapplyCachedRegieAcks() {
    if (!this._state) return false;
    this._ensureRegieStructure();
    const cache = this._getRegieAckCache();
    let changed = false;

    const rm = this._state.regieMessage;
    if (rm && rm.id) {
      this._recordInRegieAckCache(rm.id, rm);
      const cached = cache.get(rm.id);
      if (cached) {
        if (cached.ackFoh && !rm.ackFoh) { rm.ackFoh = cached.ackFoh; changed = true; }
        if (cached.ackStage && !rm.ackStage) { rm.ackStage = cached.ackStage; changed = true; }
        if (cached.ackTechUsers && typeof cached.ackTechUsers === 'object') {
          if (!rm.ackTechUsers || typeof rm.ackTechUsers !== 'object') rm.ackTechUsers = {};
          Object.entries(cached.ackTechUsers).forEach(([u, t]) => {
            if (u && t && !rm.ackTechUsers[u]) {
              rm.ackTechUsers[u] = t;
              changed = true;
            }
          });
        }
        const computedTech = this._formatTechSummaryFromUsers(rm.ackTechUsers, rm.ackTech || cached.ackTech);
        if (computedTech !== rm.ackTech) {
          rm.ackTech = computedTech;
          changed = true;
        }
      }
    }

    if (Array.isArray(this._state.regieHistory)) {
      this._state.regieHistory.forEach(item => {
        if (!item || item.type !== 'msg' || !item.id) return;
        this._recordInRegieAckCache(item.id, item);
        const cached = cache.get(item.id);
        if (cached) {
          if (cached.ackFoh && !item.ackFoh) { item.ackFoh = cached.ackFoh; changed = true; }
          if (cached.ackStage && !item.ackStage) { item.ackStage = cached.ackStage; changed = true; }
          if (!item.ackTechUsers || typeof item.ackTechUsers !== 'object') item.ackTechUsers = {};
          if (cached.ackTechUsers && typeof cached.ackTechUsers === 'object') {
            Object.entries(cached.ackTechUsers).forEach(([u, t]) => {
              if (u && t && !item.ackTechUsers[u]) {
                item.ackTechUsers[u] = t;
                changed = true;
              }
            });
          }
          const computedTech = this._formatTechSummaryFromUsers(item.ackTechUsers, item.ackTech || cached.ackTech);
          if (computedTech !== item.ackTech) {
            item.ackTech = computedTech;
            changed = true;
          }
        }
      });
    }

    return changed;
  }

  _applyRegieAckToState({ msgId, station, techName, timeStr } = {}) {
    if (!this._state) return false;
    this._ensureRegieStructure();
    const rm = this._state.regieMessage;
    const effectiveId = msgId || rm?.id;
    if (!effectiveId) return false;

    const st = String(station || '').toLowerCase().trim();
    const cleanTechName = String(techName || '').trim();
    const tStr = timeStr || (new Date()).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

    const patchAck = { ackFoh: null, ackStage: null, ackTech: null, ackTechUsers: {} };
    if (st === 'foh' || st === 'frente') {
      patchAck.ackFoh = tStr;
    } else if (st === 'stage' || st === 'palco') {
      patchAck.ackStage = tStr;
    } else if (st === 'tech' || st === 'tecnico' || st === 'técnico') {
      const userKey = cleanTechName || 'Técnico';
      patchAck.ackTechUsers[userKey] = tStr;
      patchAck.ackTech = userKey === 'Técnico' ? tStr : `${userKey} (${tStr})`;
    }

    this._recordInRegieAckCache(effectiveId, patchAck);
    return this._reapplyCachedRegieAcks();
  }

  _extractAndApplyIncomingRegieData(incoming) {
    if (!incoming || !this._state) return false;
    let changed = false;

    if (incoming.regieMessage && incoming.regieMessage.id) {
      this._recordInRegieAckCache(incoming.regieMessage.id, incoming.regieMessage);
    }
    if (Array.isArray(incoming.regieHistory)) {
      incoming.regieHistory.forEach(item => {
        if (item && item.type === 'msg' && item.id) {
          this._recordInRegieAckCache(item.id, item);
        }
      });
    }

    // Also if incoming has a newer active regieCall (< 5s old), apply it even if updatedAt was slightly skewed
    if (incoming.regieCall && incoming.regieCall.triggeredAt > (this._state.regieCall?.triggeredAt || 0)) {
      if (Date.now() - incoming.regieCall.triggeredAt < 5000) {
        this._state.regieCall = { ...incoming.regieCall };
        changed = true;
      }
    }

    if (this._reapplyCachedRegieAcks()) {
      changed = true;
    }
    return changed;
  }

  _ensureTheatreStructure() {
    if (!this._state) return;
    if (!this._state.theatre || typeof this._state.theatre !== 'object') {
      this._state.theatre = this._createDefaultTheatreState();
    } else {
      if (!Array.isArray(this._state.theatre.cues)) this._state.theatre.cues = this._createDefaultCues();
      if (!Array.isArray(this._state.theatre.script)) this._state.theatre.script = this._createDefaultScript();
      if (typeof this._state.theatre.scriptActiveIndex !== 'number') this._state.theatre.scriptActiveIndex = 0;
      const defaultDepts = ['Luz', 'Som', 'Maquinaria', 'Vídeo', 'Coxias'];
      if (!this._state.theatre.checklists || typeof this._state.theatre.checklists !== 'object') {
        this._state.theatre.checklists = this._createDefaultChecklists();
      } else {
        const defaults = this._createDefaultChecklists();
        defaultDepts.forEach(d => {
          // Normalize video without accent if present
          if (d === 'Vídeo' && Array.isArray(this._state.theatre.checklists['Video']) && this._state.theatre.checklists['Video'].length > 0) {
            this._state.theatre.checklists['Vídeo'] = this._state.theatre.checklists['Video'];
          }
          if (!Array.isArray(this._state.theatre.checklists[d]) || this._state.theatre.checklists[d].length === 0) {
            this._state.theatre.checklists[d] = defaults[d] ? JSON.parse(JSON.stringify(defaults[d])) : [];
          }
        });
      }
      if (!Array.isArray(this._state.theatre.telemetry)) this._state.theatre.telemetry = [];
      if (!Array.isArray(this._state.theatre.reports)) this._state.theatre.reports = [];
      if (!Array.isArray(this._state.theatre.stageNotes)) this._state.theatre.stageNotes = [];
      if (!this._state.theatre.urgentNotice || typeof this._state.theatre.urgentNotice !== 'object') {
        this._state.theatre.urgentNotice = { text: '', level: 'warn', visible: false, sentAt: 0 };
      }
      if (typeof this._state.theatre.showState !== 'string') this._state.theatre.showState = 'pre';
      if (typeof this._state.theatre.phase !== 'string') {
        this._state.theatre.phase = this._state.theatre.showState === 'running' ? 'live' : 'prep';
      }
    }
  }

  _createDefaultTheatreState() {
    return {
      phase: 'prep',
      showState: 'pre',
      showStartTime: 0,
      showPausedAt: 0,
      showElapsedMs: 0,
      activeCueId: null,
      standbyCueId: null,
      urgentNotice: { text: '', level: 'warn', visible: false, sentAt: 0 },
      cues: this._createDefaultCues(),
      script: this._createDefaultScript(),
      scriptActiveIndex: 0,
      checklists: this._createDefaultChecklists(),
      stageNotes: [],
      telemetry: [],
      reports: []
    };
  }

  _createDefaultVideoState() {
    return {
      enabled: false,
      sourceType: 'none', // 'none' | 'camera' | 'url'
      url: '',
      label: 'Câmara de Palco',
      aspectRatio: '16:9',
      muted: true
    };
  }

  _ensureVideoStructure() {
    if (!this._state) return;
    if (!this._state.video || typeof this._state.video !== 'object') {
      this._state.video = this._createDefaultVideoState();
    } else {
      if (typeof this._state.video.enabled !== 'boolean') this._state.video.enabled = false;
      if (typeof this._state.video.sourceType !== 'string') this._state.video.sourceType = 'none';
      if (typeof this._state.video.url !== 'string') this._state.video.url = '';
      if (typeof this._state.video.label !== 'string') this._state.video.label = 'Câmara de Palco';
      if (typeof this._state.video.muted !== 'boolean') this._state.video.muted = true;
      if (typeof this._state.video.aspectRatio !== 'string') this._state.video.aspectRatio = '16:9';
    }
  }

  _createDefaultIntegrationsState() {
    return {
      telegram: {
        enabled: false,
        botToken: '',
        chatId: '',
        senderName: '',
        alert5m: true,
        alert1m: true,
        alertEnd: true,
        alertCues: false,
        alertUrgent: true,
        alertRegieCalls: true,
        alertRegieMsg: true
      },
      webPush: {
        enabled: true,
        alert5m: true,
        alert1m: true,
        alertEnd: true,
        alertCues: false,
        alertUrgent: true,
        alertRegieCalls: true,
        alertRegieMsg: true
      }
    };
  }

  _ensureIntegrationsStructure() {
    if (!this._state) return;
    if (!this._state.integrations || typeof this._state.integrations !== 'object') {
      this._state.integrations = this._createDefaultIntegrationsState();
    } else {
      const def = this._createDefaultIntegrationsState();
      if (!this._state.integrations.telegram || typeof this._state.integrations.telegram !== 'object') {
        this._state.integrations.telegram = def.telegram;
      } else {
        const tg = this._state.integrations.telegram;
        if (typeof tg.enabled !== 'boolean') tg.enabled = false;
        if (typeof tg.botToken !== 'string') tg.botToken = '';
        if (typeof tg.chatId !== 'string') tg.chatId = '';
        if (typeof tg.alert5m !== 'boolean') tg.alert5m = true;
        if (typeof tg.alert1m !== 'boolean') tg.alert1m = true;
        if (typeof tg.alertEnd !== 'boolean') tg.alertEnd = true;
        if (typeof tg.alertCues !== 'boolean') tg.alertCues = false;
        if (typeof tg.alertUrgent !== 'boolean') tg.alertUrgent = true;
        if (typeof tg.alertRegieCalls !== 'boolean') tg.alertRegieCalls = true;
        if (typeof tg.alertRegieMsg !== 'boolean') tg.alertRegieMsg = true;
      }
      if (!this._state.integrations.webPush || typeof this._state.integrations.webPush !== 'object') {
        this._state.integrations.webPush = def.webPush;
      } else {
        const wp = this._state.integrations.webPush;
        if (typeof wp.enabled !== 'boolean') wp.enabled = true;
        if (typeof wp.alert5m !== 'boolean') wp.alert5m = true;
        if (typeof wp.alert1m !== 'boolean') wp.alert1m = true;
        if (typeof wp.alertEnd !== 'boolean') wp.alertEnd = true;
        if (typeof wp.alertCues !== 'boolean') wp.alertCues = false;
        if (typeof wp.alertUrgent !== 'boolean') wp.alertUrgent = true;
        if (typeof wp.alertRegieCalls !== 'boolean') wp.alertRegieCalls = true;
        if (typeof wp.alertRegieMsg !== 'boolean') wp.alertRegieMsg = true;
      }
    }
  }

  _createDefaultCues() {
    return [
      {
        id: 'cue_1',
        num: 'Q1',
        name: 'Abertura de Sala',
        targetText: 'Público a entrar / 3º Sinal',
        departments: ['Luz', 'Som'],
        notes: 'Luz de sala a 80%, Som ambiente suave.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      },
      {
        id: 'cue_2',
        num: 'Q2',
        name: 'Blackout & Fecho de Sala',
        targetText: 'Aviso de início / Silêncio no teatro',
        departments: ['Luz', 'Som', 'Coxias'],
        notes: 'Desvanecimento suave da sala para 0%. Fade-out do som.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      },
      {
        id: 'cue_3',
        num: 'Q3',
        name: 'Abertura de Cortina & Trilha',
        targetText: 'Primeira respiração do ator / Luz de fundo',
        departments: ['Luz', 'Som', 'Maquinaria'],
        notes: 'Cortina principal abre a velocidade 3. Foco pontual sobre cadeira.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      },
      {
        id: 'cue_4',
        num: 'Q4',
        name: 'Entrada do Protagonista & Projeção',
        targetText: '“As pedras do chão não mentem...”',
        departments: ['Luz', 'Vídeo'],
        notes: 'Projeção mapeada no ciclorama (nuvens). Luz quente zenital.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      },
      {
        id: 'cue_5',
        num: 'Q5',
        name: 'Trovão & Relâmpago',
        targetText: '“...quando a tempestade se ergue sobre o vale.”',
        departments: ['Luz', 'Som'],
        notes: 'Flash estroboscópico de 0.5s sincronizado com estrondo sub-grave.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      },
      {
        id: 'cue_6',
        num: 'Q6',
        name: 'Mudança de Cenário / Coxias',
        targetText: 'Saída do ator pela esquerda alta',
        departments: ['Maquinaria', 'Coxias'],
        notes: 'Descida da vara 4 (janela de madeira). Verificação de adereços.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      },
      {
        id: 'cue_7',
        num: 'Q7',
        name: 'Agradecimentos & Fecho Final',
        targetText: 'Atores alinham na boca de cena',
        departments: ['Luz', 'Som', 'Maquinaria'],
        notes: 'Luz geral de agradecimentos, aplausos, subida de cortina.',
        status: 'pending',
        standbyAt: 0,
        firedAt: 0,
        firedTimecode: '',
        feedbacks: []
      }
    ];
  }

  _createDefaultScript() {
    return [
      { id: 'sc_1', type: 'direction', text: 'CENA I — O ALVORECER NO VELHO TEATRO', cueAnchor: 'cue_1' },
      { id: 'sc_2', type: 'dialogue', speaker: 'DIRETOR', text: 'Tudo pronto nas coxias? O público já tomou os seus lugares.' },
      { id: 'sc_3', type: 'dialogue', speaker: 'ATOR 1', text: 'Estamos a postos. Apenas aguardo o sinal luminoso.' },
      { id: 'sc_4', type: 'direction', text: '[Ouve-se o 3º sinal. O murmúrio da plateia acalma-se progressivamente.]', cueAnchor: 'cue_2' },
      { id: 'sc_5', type: 'direction', text: '[Blackout total. A cortina abre-se em silêncio solene.]', cueAnchor: 'cue_3' },
      { id: 'sc_6', type: 'dialogue', speaker: 'ATOR 1', text: 'As pedras do chão não mentem...' },
      { id: 'sc_7', type: 'direction', text: '[Surge no ciclorama a imagem difusa de nuvens em movimento rápido.]', cueAnchor: 'cue_4' },
      { id: 'sc_8', type: 'dialogue', speaker: 'ATOR 1', text: '...quando a tempestade se ergue sobre o vale.' },
      { id: 'sc_9', type: 'direction', text: '[Relâmpago estroboscópico seguido de estrondo violento de trovão.]', cueAnchor: 'cue_5' },
      { id: 'sc_10', type: 'dialogue', speaker: 'ATOR 2 (em off)', text: 'Não há refúgio onde a verdade não nos alcance!' },
      { id: 'sc_11', type: 'direction', text: '[Saída do Ator 1. A vara de madeira desce suavemente no plano médio.]', cueAnchor: 'cue_6' },
      { id: 'sc_12', type: 'dialogue', speaker: 'ATOR 2', text: 'E agora resta apenas o silêncio e as memórias da noite.' },
      { id: 'sc_13', type: 'direction', text: '[Blackout final. O elenco regressa para os agradecimentos.]', cueAnchor: 'cue_7' }
    ];
  }

  _createDefaultChecklists() {
    return {
      'Luz': [
        { id: 'chk_l_1', label: 'Verificar canais de DMX e splitters', done: true, isOneOff: false },
        { id: 'chk_l_2', label: 'Afinar varas frontais e contra-luz', done: true, isOneOff: false },
        { id: 'chk_l_3', label: 'Testar dimmers e lâmpadas de reserva', done: false, isOneOff: false },
        { id: 'chk_l_4', label: 'Preset de sala a 80%', done: false, isOneOff: false }
      ],
      'Som': [
        { id: 'chk_s_1', label: 'Baterias novas nos microfones emissores (Atores 1 e 2)', done: true, isOneOff: false },
        { id: 'chk_s_2', label: 'Teste de ganho e equalização nas caixas de boca de cena', done: true, isOneOff: false },
        { id: 'chk_s_3', label: 'Carregar e testar trilhas no software de playback', done: false, isOneOff: false },
        { id: 'chk_s_4', label: 'Comunicação Intercom verificada com Modo Jess', done: false, isOneOff: false }
      ],
      'Maquinaria': [
        { id: 'chk_m_1', label: 'Inspecionar cabos de aço e contrapesos das varas', done: true, isOneOff: false },
        { id: 'chk_m_2', label: 'Teste de abertura/fecho da cortina de boca', done: true, isOneOff: false },
        { id: 'chk_m_3', label: 'Carris lubrificados e livres de obstrução', done: false, isOneOff: false }
      ],
      'Vídeo': [
        { id: 'chk_v_1', label: 'Calibração de foco e keystone do projetor principal', done: true, isOneOff: false },
        { id: 'chk_v_2', label: 'Teste de envio HDMI / fibra para o ciclorama', done: false, isOneOff: false },
        { id: 'chk_v_3', label: 'Verificar obturador (shutter) de proteção', done: false, isOneOff: false }
      ],
      'Coxias': [
        { id: 'chk_c_1', label: 'Passagens laterais limpas e sinalizadas com luz azul', done: true, isOneOff: false },
        { id: 'chk_c_2', label: 'Mesa de adereços conferida (cadeira, relógio de bolso, capa)', done: false, isOneOff: false },
        { id: 'chk_c_3', label: 'Água e toalhas prontas nos postos de entrada', done: false, isOneOff: false }
      ]
    };
  }

  // ─── Multi-Day Management ──────────────────────────────────────────

  switchDay(dayNumber) {
    if (!this._state) return;
    this._ensureDaysStructure();
    const targetDay = Number(dayNumber) || 1;
    const curDayKey = String(this._state.currentDay || 1);
    const targetKey = String(targetDay);

    this._lastDaySwitchAt = this.getTrueTime();

    if (this._state.currentDay === targetDay) return;

    // 1. Save current active day lineup in days map
    this._state.days[curDayKey] = [...(this._state.timers || [])];

    // 2. Initialize target day if needed
    if (!Array.isArray(this._state.days[targetKey])) {
      this._state.days[targetKey] = [];
    }

    // 3. Switch viewed day
    this._state.currentDay = targetDay;
    this._state.timers = [...this._state.days[targetKey]];

    // 4. CRITICAL FIX: NEVER hijack, stop, or change the active clock on stage!
    // The active / running timer stays untouched!
    // Only if there is NO activeTimerId at all anywhere, set it to the first timer of this day
    const currentActive = UniversalSyncClient.getActiveTimer(this._state);
    if (!currentActive && this._state.timers.length > 0) {
      this._state.activeTimerId = this._state.timers[0].id;
    }

    this._commitStateChange(true);
  }

  addDay() {
    if (!this._state) return;
    this._ensureDaysStructure();
    const existing = Object.keys(this._state.days).map(Number).filter(n => !isNaN(n));
    const nextDay = (existing.length > 0 ? Math.max(...existing) : 0) + 1;
    this._state.days[String(nextDay)] = [];
    this.switchDay(nextDay);
  }

  removeDay(dayNumber) {
    if (!this._state) return;
    this._ensureDaysStructure();
    const dayKey = String(dayNumber);
    const keys = Object.keys(this._state.days);
    if (keys.length <= 1) {
      // Only 1 day left: clear its timers instead of deleting the day
      this._state.days[dayKey] = [];
      this._state.timers = [];
      this._state.activeTimerId = null;
      this._commitStateChange(true);
      return;
    }

    delete this._state.days[dayKey];
    if (String(this._state.currentDay) === dayKey) {
      const remaining = Object.keys(this._state.days).map(Number).sort((a, b) => a - b);
      this.switchDay(remaining[0] || 1);
    } else {
      this._commitStateChange(true);
    }
  }

  // ─── Multi-Event / Stage Registry ──────────────────────────────────

  _getPersistentCreatedAt(code, candidateTime = 0) {
    const cleanCode = (code || '').toUpperCase().trim();
    if (!cleanCode) return Date.now();
    if (cleanCode === 'PALCO1') return 1000000000000; // Fixed historic timestamp so PALCO1 is always oldest/last
    try {
      const stored = localStorage.getItem(`stagetimer_created_${cleanCode}`);
      const storedNum = Number(stored);
      if (!isNaN(storedNum) && storedNum > 0) {
        return storedNum;
      }
      const candidateNum = Number(candidateTime);
      if (!isNaN(candidateNum) && candidateNum > 1000000000000) {
        localStorage.setItem(`stagetimer_created_${cleanCode}`, String(candidateNum));
        return candidateNum;
      }
      const now = Date.now();
      localStorage.setItem(`stagetimer_created_${cleanCode}`, String(now));
      return now;
    } catch (_) {
      return candidateTime || Date.now();
    }
  }

  _normalizeRegistryItem(item) {
    if (!item) return null;
    const code = (item?.code || item?.id || 'PALCO1').toUpperCase().trim();
    if (!code) return null;

    const isDefault = code === 'PALCO1';
    let title = (item?.title || '').trim();
    if (!title) {
      title = isDefault ? 'Palco Principal' : code;
    }

    let eventType = item?.eventType || '';
    if (eventType !== 'theatre' && eventType !== 'concert') {
      const lowerTitle = (title || '').toLowerCase();
      if (lowerTitle.includes('teatro') || lowerTitle.includes('peça') || lowerTitle.includes('peca') || lowerTitle.includes('cena') || lowerTitle.includes('espetaculo') || lowerTitle.includes('espetáculo') || lowerTitle.includes('recita') || lowerTitle.includes('récita')) {
        eventType = 'theatre';
      } else {
        eventType = 'concert';
      }
    }

    const count = typeof item?.timersCount === 'number'
      ? item.timersCount
      : (typeof item?.artistCount === 'number' ? item.artistCount : 0);

    let pin = String(item?.pin || '').trim();
    if (!/^\d{4}$/.test(pin)) {
      // Deterministic 4-digit fallback PIN for existing/legacy events
      const hash = Math.abs(code.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0));
      pin = code === 'PALCO1' ? '1001' : String(1000 + (hash % 9000));
    }

    const targetStagesCount = Math.max(
      1,
      typeof item?.stagesCount === 'number'
        ? item.stagesCount
        : (Array.isArray(item?.stages) && item.stages.length > 0 ? item.stages.length : 1)
    );

    let stages = [];
    if (Array.isArray(item?.stages) && item.stages.length >= targetStagesCount && item.stages.length > 0) {
      stages = item.stages.map((st, idx) => ({
        id: (st?.id || st?.code || (targetStagesCount > 1 ? `${code}-P${idx + 1}` : code)).toUpperCase(),
        code: (st?.code || st?.id || (targetStagesCount > 1 ? `${code}-P${idx + 1}` : code)).toUpperCase(),
        name: (st?.name || st?.title || (targetStagesCount > 1 ? `Palco ${idx + 1}` : (isDefault ? 'Palco Principal' : title))).trim(),
        timersCount: typeof st?.timersCount === 'number' ? st.timersCount : (idx === 0 ? count : 0)
      }));
    } else {
      // Always guarantee full generation of all stages up to targetStagesCount
      for (let i = 1; i <= targetStagesCount; i++) {
        const sCode = targetStagesCount === 1 ? code : `${code}-P${i}`;
        const sName = targetStagesCount === 1 ? (isDefault ? 'Palco Principal' : title) : `Palco ${i}`;
        const existingSt = Array.isArray(item?.stages) ? item.stages.find(s => s && ((s.code || s.id || '').toUpperCase() === sCode)) : null;
        stages.push({
          id: sCode,
          code: sCode,
          name: (existingSt?.name || existingSt?.title || sName).trim(),
          timersCount: typeof existingSt?.timersCount === 'number' ? existingSt.timersCount : (i === 1 ? count : 0)
        });
      }
    }

    const stagesCount = Math.max(1, targetStagesCount);

    // Guaranteed permanent, immutable creation timestamp
    const createdTime = this._getPersistentCreatedAt(code, item?.createdAt);
    const updatedTime = Number(item?.updatedAt) || createdTime;

    return {
      id: code,
      code,
      title,
      pin,
      stagesCount,
      stages,
      timersCount: count,
      artistCount: count,
      currentDay: item?.currentDay || 1,
      eventType,
      createdAt: createdTime,
      updatedAt: updatedTime
    };
  }

  getEventsList() {
    try {
      const deletedMap = this._getDeletedEventsMap();
      const raw = localStorage.getItem(this.registryStorageKey);
      let list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list = list
        .map(e => this._normalizeRegistryItem(e))
        .filter(e => {
          if (!e || !e.code) return false;
          if (deletedMap.has(e.code)) {
            const delAt = deletedMap.get(e.code) || 0;
            const updAt = Number(e.updatedAt) || Number(e.createdAt) || 0;
            if (updAt <= delAt) return false;
          }
          return true;
        });

      // Sort STRICTLY by creation order descending (newest event first).
      // We NEVER compare updatedAt because timers running continuously mutate updatedAt!
      list.sort((a, b) => {
        const timeA = Number(a.createdAt) || 0;
        const timeB = Number(b.createdAt) || 0;
        if (timeB !== timeA) return timeB - timeA;
        return (a.code || '').localeCompare(b.code || '');
      });
      return list;
    } catch (e) {
      return [];
    }
  }

  _saveEventsList(list, publish = true, forceReplace = false) {
    const deletedMap = this._getDeletedEventsMap();
    const deletedSet = new Set(deletedMap.keys());
    const normalized = (list || [])
      .map(e => this._normalizeRegistryItem(e))
      .filter(e => {
        if (!e || !e.code) return false;
        if (deletedMap.has(e.code)) {
          const delAt = deletedMap.get(e.code) || 0;
          const updAt = Number(e.updatedAt) || Number(e.createdAt) || 0;
          if (updAt <= delAt) return false;
        }
        return true;
      });

    // Sort strictly before saving to localStorage and publishing
    normalized.sort((a, b) => {
      const timeA = Number(a.createdAt) || 0;
      const timeB = Number(b.createdAt) || 0;
      if (timeB !== timeA) return timeB - timeA;
      return (a.code || '').localeCompare(b.code || '');
    });

    try {
      localStorage.setItem(this.registryStorageKey, JSON.stringify(normalized));
    } catch (e) {}
    if (publish && this.mqttClient && this.mqttClient.connected) {
      try {
        const payload = JSON.stringify({
          sender: this.clientId,
          forceReplace,
          events: normalized,
          deleted: Array.from(deletedSet),
          deletedMap: Object.fromEntries(deletedMap)
        });
        this.mqttClient.publish(this.mqttTopicRegistry, payload, { qos: 0, retain: true });
      } catch (e) {}
    }
    this._emit('events-list-update', normalized);
  }

  _mergeIncomingRegistry(incomingList, forceReplace = false, incomingDeleted = [], incomingDeletedMap = null) {
    if (!Array.isArray(incomingList)) return;

    // Ingest and record remote tombstones on this device
    if (incomingDeletedMap && typeof incomingDeletedMap === 'object') {
      Object.entries(incomingDeletedMap).forEach(([delCode, delTime]) => {
        if (delCode) {
          const cleanDel = String(delCode).toUpperCase().trim();
          this._recordDeletedEvent(cleanDel, Number(delTime) || Date.now());
          try {
            localStorage.removeItem(`stagetimer_v10_state_${cleanDel}`);
            localStorage.removeItem(`stagetimer_v8_state_${cleanDel}`);
            localStorage.removeItem(`stagetimer_live_state_${cleanDel}`);
            localStorage.removeItem(`stagetimer_created_${cleanDel}`);
          } catch (_) {}
        }
      });
    }

    if (Array.isArray(incomingDeleted) && incomingDeleted.length > 0) {
      incomingDeleted.forEach(delCode => {
        if (delCode && typeof delCode === 'string') {
          const cleanDel = delCode.toUpperCase().trim();
          this._recordDeletedEvent(cleanDel);
          try {
            localStorage.removeItem(`stagetimer_v10_state_${cleanDel}`);
            localStorage.removeItem(`stagetimer_v8_state_${cleanDel}`);
            localStorage.removeItem(`stagetimer_live_state_${cleanDel}`);
            localStorage.removeItem(`stagetimer_created_${cleanDel}`);
          } catch (_) {}
        }
      });
    }

    const deletedMap = this._getDeletedEventsMap();
    const deletedSet = new Set(deletedMap.keys());

    const isItemDeleted = (code, updatedAt, createdAt) => {
      if (!code) return true;
      const c = String(code).toUpperCase().trim();
      if (!deletedMap.has(c)) return false;
      const delAt = deletedMap.get(c) || 0;
      const updAt = Number(updatedAt) || Number(createdAt) || 0;
      return updAt <= delAt;
    };

    const validIncoming = incomingList
      .filter(item => item && !isItemDeleted(item.code || item.id, item.updatedAt, item.createdAt))
      .map(rawItem => this._normalizeRegistryItem(rawItem))
      .filter(Boolean);

    if (forceReplace) {
      if (validIncoming.length === 0) {
        this._saveEventsList([], false);
      } else {
        const incomingCodes = new Set();
        validIncoming.forEach(e => {
          incomingCodes.add(e.code);
          if (Array.isArray(e.stages)) {
            e.stages.forEach(st => incomingCodes.add(st.code));
          }
        });

        try {
          Object.keys(localStorage).forEach(key => {
            if (
              key.startsWith('stagetimer_v10_state_') ||
              key.startsWith('stagetimer_v8_state_') ||
              key.startsWith('stagetimer_live_state_')
            ) {
              const roomCode = key
                .replace('stagetimer_v10_state_', '')
                .replace('stagetimer_v8_state_', '')
                .replace('stagetimer_live_state_', '')
                .toUpperCase();
              if (roomCode && !incomingCodes.has(roomCode) && roomCode !== 'PALCO1') {
                localStorage.removeItem(key);
                this._recordDeletedEvent(roomCode);
              }
            }
          });
        } catch (e) {}

        this._saveEventsList(validIncoming, false);
      }
      return;
    }

    // Incremental merge (forceReplace === false): Never resurrect deleted events!
    const currentList = this.getEventsList();
    const map = new Map();
    currentList.forEach(e => {
      if (e && e.code) {
        if (!isItemDeleted(e.code, e.updatedAt, e.createdAt)) {
          map.set(e.code, e);
        } else {
          try {
            localStorage.removeItem(`stagetimer_v10_state_${e.code}`);
            localStorage.removeItem(`stagetimer_v8_state_${e.code}`);
            localStorage.removeItem(`stagetimer_live_state_${e.code}`);
            localStorage.removeItem(`stagetimer_created_${e.code}`);
          } catch (_) {}
        }
      }
    });

    validIncoming.forEach(inc => {
      if (!inc || !inc.code || isItemDeleted(inc.code, inc.updatedAt, inc.createdAt)) return;
      if (!map.has(inc.code)) {
        map.set(inc.code, inc);
      } else {
        const existing = map.get(inc.code);
        const incUpdated = Number(inc.updatedAt) || 0;
        const existUpdated = Number(existing.updatedAt) || 0;

        let mergedStages = existing.stages || [];
        if (Array.isArray(inc.stages) && inc.stages.length > 0) {
          if (!mergedStages || mergedStages.length === 0 || inc.stages.length >= mergedStages.length) {
            mergedStages = inc.stages;
          }
        }

        const mergedItem = this._normalizeRegistryItem({
          ...existing,
          ...inc,
          title: incUpdated >= existUpdated ? (inc.title || existing.title) : (existing.title || inc.title),
          eventType: incUpdated >= existUpdated ? (inc.eventType || existing.eventType) : (existing.eventType || inc.eventType),
          stagesCount: Math.max(existing.stagesCount || 1, inc.stagesCount || 1, mergedStages.length),
          stages: mergedStages,
          timersCount: Math.max(existing.timersCount || 0, inc.timersCount || 0),
          createdAt: Math.min(Number(existing.createdAt) || Date.now(), Number(inc.createdAt) || Date.now()),
          updatedAt: Math.max(existUpdated, incUpdated)
        });
        map.set(inc.code, mergedItem);
      }
    });

    const mergedList = Array.from(map.values());
    this._saveEventsList(mergedList, false);
  }

  _syncEventInRegistry(publish = true) {
    if (!this._state) return;
    if (this.role === 'viewer') return; // Viewers never publish or alter the registry
    const deletedSet = this._getDeletedEvents();
    if (deletedSet.has(this.cleanRoom)) return;

    const list = this.getEventsList();
    const idx = list.findIndex(e => e.code === this.cleanRoom || (e.stages && e.stages.some(st => st.code === this.cleanRoom)));
    if (idx < 0) {
      // NEVER resurrect deleted events!
      return;
    }

    const existing = list[idx];
    let count = 0;
    if (this._state.days && typeof this._state.days === 'object') {
      Object.values(this._state.days).forEach(arr => {
        if (Array.isArray(arr)) count += arr.length;
      });
    }
    if (count === 0 && Array.isArray(this._state.timers)) {
      count = this._state.timers.length;
    }

    let updatedStages = existing.stages || [];
    let stageNameChanged = false;
    if (Array.isArray(updatedStages) && updatedStages.length > 0) {
      updatedStages = updatedStages.map(st => {
        if (st.code === this.cleanRoom || st.id === this.cleanRoom) {
          const currentStageName = (this._state.name || '').trim();
          if (currentStageName && currentStageName !== st.name) {
            stageNameChanged = true;
          }
          return {
            ...st,
            name: currentStageName || st.name,
            timersCount: count
          };
        }
        return st;
      });
    }

    const totalCount = updatedStages.length > 0
      ? updatedStages.reduce((sum, s) => sum + (s.timersCount || 0), 0)
      : count;

    const countChanged = existing.timersCount !== totalCount;
    const dayChanged = (this._state.currentDay || 1) !== (existing.currentDay || 1);

    // If nothing structural changed, do NOT touch or re-publish registry to avoid event swapping feedback loops
    if (!stageNameChanged && !countChanged && !dayChanged) {
      return;
    }

    const entry = this._normalizeRegistryItem({
      ...existing,
      title: existing.title, // Event title is independent and preserved; stage name lives in stages[].name
      timersCount: totalCount,
      artistCount: totalCount,
      stages: updatedStages,
      currentDay: this._state.currentDay || existing.currentDay || 1,
      createdAt: existing.createdAt,
      updatedAt: Date.now()
    });
    list[idx] = entry;
    this._saveEventsList(list, publish);
  }

  createNewCleanEvent(titleInput) {
    const cleanTitle = (titleInput || '').trim() || `Palco ${this.getEventsList().length + 1}`;
    let code = cleanTitle
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 14);
    if (!code) code = 'PALCO-' + Math.floor(100 + Math.random() * 900);

    // Unmark as deleted if re-used
    this._unmarkDeletedEvent(code);

    const newRoomState = {
      id: code,
      name: cleanTitle,
      currentDay: 1,
      days: { '1': [] },
      timers: [],
      activeTimerId: null,
      message: { text: '', visible: false, level: 'info' },
      regieCall: { fohCallingStage: false, stageCallingFoh: false, triggeredAt: 0, triggeredBy: '' },
      regieMessage: { id: '', text: '', visible: false, sentAt: 0, sentTimeStr: '', ackFoh: null, ackStage: null, ackTech: null, ackTechUsers: {} },
      regieHistory: [],
      theatre: this._createDefaultTheatreState(),
      video: this._createDefaultVideoState(),
      integrations: this._createDefaultIntegrationsState(),
      theme: { viewerBg: '#000000', controllerBg: '#0f0f1a' },
      updatedAt: Date.now()
    };

    try {
      localStorage.setItem(`stagetimer_v10_state_${code}`, JSON.stringify(newRoomState));
      localStorage.setItem('stagetimer_device_room', code);
      localStorage.setItem('stagetimer_last_room', code);
    } catch (e) {}

    if (this.mqttClient && this.mqttClient.connected) {
      try {
        this.mqttClient.publish(
          `stagetimer_v10/${code}/state`,
          JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: newRoomState }),
          { qos: 0, retain: true }
        );
      } catch (e) {}
    }

    const list = this.getEventsList();
    const existingIdx = list.findIndex(e => e.code === code);
    const entry = this._normalizeRegistryItem({
      id: code,
      code,
      title: cleanTitle,
      timersCount: 0,
      artistCount: 0,
      currentDay: 1,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    if (existingIdx >= 0) {
      list[existingIdx] = entry;
    } else {
      list.push(entry);
    }
    this._saveEventsList(list, true, true);
    return code;
  }

  generateUniquePin(excludeCode = null) {
    let existing = [];
    try {
      const raw = localStorage.getItem(this.registryStorageKey);
      existing = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(existing)) existing = [];
    } catch (_) {}
    const usedPins = new Set(
      existing
        .filter(e => e && (!excludeCode || e.code !== excludeCode))
        .map(e => String(e.pin || '').trim())
        .filter(p => /^\d{4}$/.test(p))
    );

    let pin = '';
    let attempts = 0;
    while (attempts < 10000) {
      const candidate = String(Math.floor(1000 + Math.random() * 9000));
      if (!usedPins.has(candidate)) {
        pin = candidate;
        break;
      }
      attempts++;
    }
    return pin || String(Math.floor(1000 + Math.random() * 9000));
  }

  createEventWithStages({ title, stagesCount = 1, eventType = 'concert', stageName = '' }) {
    const isMasterAuthorized =
      (typeof window !== 'undefined' && typeof window.isStageTimerMaster === 'function' && window.isStageTimerMaster()) ||
      sessionStorage.getItem('stagetimer_master_active') === '1' ||
      localStorage.getItem('stagetimer_master_active') === '1' ||
      sessionStorage.getItem('stagetimer_master_auth_v12') === 'true' ||
      localStorage.getItem('stagetimer_master_auth_v12') === 'true';

    if (!isMasterAuthorized) {
      throw new Error('Apenas utilizadores autenticados no Modo Master podem criar eventos.');
    }
    const cleanTitle = (title || '').trim() || `Evento ${this.getEventsList().length + 1}`;
    let baseCode = cleanTitle
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 14);
    if (!baseCode) baseCode = 'EVT-' + Math.floor(100 + Math.random() * 900);

    const resolvedEventType = eventType === 'theatre' ? 'theatre' : 'concert';

    // Unmark baseCode from deleted list if it was previously deleted
    this._unmarkDeletedEvent(baseCode);

    const pin = this.generateUniquePin(baseCode);
    const count = Math.max(1, Math.min(20, parseInt(stagesCount, 10) || 1));
    const stages = [];
    const customFirstStageName = (stageName || '').trim();

    for (let i = 1; i <= count; i++) {
      const stageCode = count === 1 ? baseCode : `${baseCode}-P${i}`;
      let sName = '';
      if (i === 1) {
        // By default, the stage receives the same name as the event, unless customized
        sName = customFirstStageName || (count === 1 ? (cleanTitle || 'Palco Principal') : 'Palco 1');
      } else {
        sName = `Palco ${i}`;
      }
      this._unmarkDeletedEvent(stageCode);

      const stageState = {
        id: stageCode,
        name: sName,
        currentDay: 1,
        days: { '1': [] },
        timers: [],
        activeTimerId: null,
        message: { text: '', visible: false, level: 'info' },
        theme: { viewerBg: '#000000', controllerBg: '#0f0f1a' },
        updatedAt: Date.now()
      };

      try {
        localStorage.setItem(`stagetimer_v10_state_${stageCode}`, JSON.stringify(stageState));
        if (i === 1) {
          localStorage.setItem('stagetimer_device_room', stageCode);
          localStorage.setItem('stagetimer_last_room', stageCode);
        }
      } catch (e) {}

      if (this.mqttClient && this.mqttClient.connected) {
        try {
          this.mqttClient.publish(
            `stagetimer_v10/${stageCode}/state`,
            JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: stageState }),
            { qos: 0, retain: true }
          );
        } catch (e) {}
      }

      stages.push({
        id: stageCode,
        code: stageCode,
        name: sName,
        timersCount: 0
      });
    }

    let eventItem = this._normalizeRegistryItem({
      id: baseCode,
      code: baseCode,
      title: cleanTitle,
      pin,
      stagesCount: count,
      stages,
      timersCount: 0,
      artistCount: 0,
      currentDay: 1,
      eventType: resolvedEventType,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    if (!eventItem) {
      eventItem = {
        id: baseCode,
        code: baseCode,
        title: cleanTitle,
        pin,
        stagesCount: count,
        stages,
        timersCount: 0,
        artistCount: 0,
        currentDay: 1,
        eventType: resolvedEventType,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
    }

    const list = this.getEventsList().filter(e => e.code !== baseCode);
    list.unshift(eventItem);
    this._saveEventsList(list, true, true);

    return eventItem;
  }

  verifyEventPin(eventCode, inputPin) {
    const list = this.getEventsList();
    const cleanCode = (eventCode || '').trim().toUpperCase();
    const ev = list.find(e => e.code === cleanCode || e.id === cleanCode);
    if (!ev) return { valid: false, error: 'Evento não encontrado' };
    const cleanPin = String(inputPin || '').trim();
    const isMasterAuthorized =
      (typeof window !== 'undefined' && typeof window.isStageTimerMaster === 'function' && window.isStageTimerMaster()) ||
      sessionStorage.getItem('stagetimer_master_active') === '1' ||
      localStorage.getItem('stagetimer_master_active') === '1';

    if (isMasterAuthorized || cleanPin === String(ev.pin || '').trim()) {
      return { valid: true, event: ev };
    }
    return { valid: false, error: 'PIN de 4 dígitos incorreto' };
  }

  renameEvent(code, newTitle) {
    if (!code || !newTitle) return;
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    const cleanCode = code.toUpperCase().trim();
    const list = this.getEventsList();
    const item = list.find(e => e.code === cleanCode);
    if (item) {
      const oldTitle = (item.title || '').trim();
      item.title = cleanTitle;
      item.updatedAt = Date.now();

      // Rule: By default, a single stage shares the event title; but if the user changed the stage name, KEEP the change!
      let shouldUpdateStageState = false;
      let stageCodeToUpdate = cleanCode;

      if (Array.isArray(item.stages) && item.stages.length === 1) {
        const currentStage = item.stages[0];
        const currentStageName = (currentStage.name || '').trim();
        const wasDefault = !currentStageName || currentStageName === oldTitle || currentStageName === cleanCode || currentStageName === 'Palco Principal';

        if (wasDefault) {
          currentStage.name = cleanTitle;
          shouldUpdateStageState = true;
          stageCodeToUpdate = (currentStage.code || currentStage.id || cleanCode).toUpperCase().trim();
        }
        // If !wasDefault, the user explicitly customized the stage name: preserve it!
      }

      this._saveEventsList(list, true, true);

      // Only update stage's own state if it was using the default name
      if (shouldUpdateStageState) {
        try {
          const stKey = `stagetimer_v10_state_${stageCodeToUpdate}`;
          const stRaw = localStorage.getItem(stKey);
          if (stRaw) {
            const stParsed = JSON.parse(stRaw);
            stParsed.name = cleanTitle;
            stParsed.updatedAt = Date.now();
            localStorage.setItem(stKey, JSON.stringify(stParsed));
            if (this.mqttClient && this.mqttClient.connected) {
              this.mqttClient.publish(
                `stagetimer_v10/${stageCodeToUpdate}/state`,
                JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: stParsed }),
                { qos: 0, retain: true }
              );
            }
          }
        } catch (_) {}

        if (this.cleanRoom === stageCodeToUpdate && this._state) {
          this._state.name = cleanTitle;
          this._commitStateChange(true);
        }
      }
    }
  }

  renameStage(eventCode, stageCode, newStageName) {
    if (!stageCode || !newStageName) return;
    const cleanStageName = newStageName.trim();
    if (!cleanStageName) return;
    const cleanStageCode = stageCode.toUpperCase().trim();
    const cleanEventCode = (eventCode || '').toUpperCase().trim();

    const list = this.getEventsList();
    let updated = false;

    list.forEach(ev => {
      if (cleanEventCode && ev.code !== cleanEventCode) return;
      if (Array.isArray(ev.stages)) {
        const st = ev.stages.find(s => (s.code || s.id || '').toUpperCase() === cleanStageCode);
        if (st) {
          st.name = cleanStageName;
          ev.updatedAt = Date.now();
          updated = true;
        }
      }
    });

    if (updated) {
      this._saveEventsList(list, true, true);

      // Also update stored stage state & publish over MQTT
      try {
        const key = `stagetimer_v10_state_${cleanStageCode}`;
        const raw = localStorage.getItem(key);
        let parsed = raw ? JSON.parse(raw) : null;
        if (!parsed) {
          parsed = {
            id: cleanStageCode,
            name: cleanStageName,
            currentDay: 1,
            days: { '1': [] },
            timers: [],
            activeTimerId: null,
            message: { text: '', visible: false, level: 'info' },
            theme: { viewerBg: '#000000', controllerBg: '#0f0f1a' },
            updatedAt: Date.now()
          };
        } else {
          parsed.name = cleanStageName;
          parsed.updatedAt = Date.now();
        }
        localStorage.setItem(key, JSON.stringify(parsed));

        if (this.mqttClient && this.mqttClient.connected) {
          this.mqttClient.publish(
            `stagetimer_v10/${cleanStageCode}/state`,
            JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: parsed }),
            { qos: 0, retain: true }
          );
        }
      } catch (_) {}

      if (this.cleanRoom === cleanStageCode && this._state) {
        this._state.name = cleanStageName;
        this._commitStateChange(true);
      }
    }
  }

  removeStageFromEvent(eventCode, stageCode) {
    if (!eventCode || !stageCode) return;
    const cleanEventCode = eventCode.toUpperCase().trim();
    const cleanStageCode = stageCode.toUpperCase().trim();
    const list = this.getEventsList();
    const ev = list.find(e => e.code === cleanEventCode);
    if (!ev || !Array.isArray(ev.stages) || ev.stages.length <= 1) {
      throw new Error('Não é possível apagar o único palco deste evento.');
    }

    const now = Date.now();
    this._recordDeletedEvent(cleanStageCode, now);
    ev.stages = ev.stages.filter(s => (s.code || s.id || '').toUpperCase() !== cleanStageCode);
    ev.stagesCount = ev.stages.length;
    ev.updatedAt = now;

    try {
      localStorage.removeItem(`stagetimer_v10_state_${cleanStageCode}`);
      localStorage.removeItem(`stagetimer_v8_state_${cleanStageCode}`);
      localStorage.removeItem(`stagetimer_live_state_${cleanStageCode}`);
      localStorage.removeItem(`stagetimer_created_${cleanStageCode}`);
    } catch (_) {}

    this.sendDeviceCommand('ALL', { action: 'purge_event', code: cleanStageCode });

    if (this.mqttClient && this.mqttClient.connected) {
      try {
        this.mqttClient.publish(
          `stagetimer_v10/${cleanStageCode}/state`,
          JSON.stringify({ deleted: true, sender: this.clientId, sentAt: now, data: null }),
          { qos: 0, retain: false }
        );
        this.mqttClient.publish(`stagetimer_v10/${cleanStageCode}/state`, '', { qos: 0, retain: true });
      } catch (_) {}
    }

    this._saveEventsList(list, true, true);
    return ev;
  }

  deleteEvent(code) {
    return this.deleteEventFromRegistry(code);
  }

  addStageToEvent(eventCode, stageNameInput = '') {
    const cleanCode = (eventCode || '').toUpperCase().trim();
    const list = this.getEventsList();
    const ev = list.find(e => e.code === cleanCode);
    if (!ev) throw new Error('Evento não encontrado');

    const currentStages = Array.isArray(ev.stages) && ev.stages.length > 0
      ? [...ev.stages]
      : [{ code: ev.code, name: ev.title || 'Palco Principal', timersCount: 0 }];

    const nextIndex = currentStages.length + 1;
    const stageName = (stageNameInput || '').trim() || `Palco ${nextIndex}`;
    const stageCode = `${cleanCode}-P${nextIndex}`;

    this._unmarkDeletedEvent(stageCode);

    const stageState = {
      id: stageCode,
      name: stageName,
      currentDay: 1,
      days: { '1': [] },
      timers: [],
      activeTimerId: null,
      message: { text: '', visible: false, level: 'info' },
      regieCall: { fohCallingStage: false, stageCallingFoh: false, triggeredAt: 0, triggeredBy: '' },
      regieMessage: { id: '', text: '', visible: false, sentAt: 0, sentTimeStr: '', ackFoh: null, ackStage: null, ackTech: null, ackTechUsers: {} },
      regieHistory: [],
      theatre: this._createDefaultTheatreState(),
      video: this._createDefaultVideoState(),
      integrations: this._createDefaultIntegrationsState(),
      theme: { viewerBg: '#000000', controllerBg: '#0f0f1a' },
      updatedAt: Date.now()
    };

    try {
      localStorage.setItem(`stagetimer_v10_state_${stageCode}`, JSON.stringify(stageState));
    } catch (e) {}

    if (this.mqttClient && this.mqttClient.connected) {
      try {
        this.mqttClient.publish(
          `stagetimer_v10/${stageCode}/state`,
          JSON.stringify({ sender: this.clientId, sentAt: Date.now(), data: stageState }),
          { qos: 0, retain: true }
        );
      } catch (e) {}
    }

    currentStages.push({
      id: stageCode,
      code: stageCode,
      name: stageName,
      timersCount: 0
    });

    ev.stages = currentStages;
    ev.stagesCount = currentStages.length;
    ev.updatedAt = Date.now();

    this._saveEventsList(list, true, true);
    return ev;
  }

  deleteEventFromRegistry(codeToDelete) {
    if (!codeToDelete) return this.getEventsList();
    const cleanCode = codeToDelete.toUpperCase().trim();
    const now = Date.now();

    const list = this.getEventsList();
    const targetEvent = list.find(e => e.code === cleanCode || (e.stages && e.stages.some(st => (st.code || st.id || '').toUpperCase() === cleanCode)));

    const codesToPurge = new Set();
    codesToPurge.add(cleanCode);

    if (targetEvent) {
      codesToPurge.add((targetEvent.code || targetEvent.id).toUpperCase().trim());
      if (Array.isArray(targetEvent.stages)) {
        targetEvent.stages.forEach(st => {
          const sc = (st.code || st.id || '').toUpperCase().trim();
          if (sc) codesToPurge.add(sc);
        });
      }
    }

    codesToPurge.forEach(c => {
      this._recordDeletedEvent(c, now);
      try {
        localStorage.removeItem(`stagetimer_v10_state_${c}`);
        localStorage.removeItem(`stagetimer_v8_state_${c}`);
        localStorage.removeItem(`stagetimer_live_state_${c}`);
        localStorage.removeItem(`stagetimer_created_${c}`);
        if (localStorage.getItem('stagetimer_device_room') === c) {
          localStorage.removeItem('stagetimer_device_room');
        }
        if (localStorage.getItem('stagetimer_last_room') === c) {
          localStorage.removeItem('stagetimer_last_room');
        }
      } catch (e) {}

      // Broadcast purge command so every connected screen purges this event immediately
      this.sendDeviceCommand('ALL', { action: 'purge_event', code: c });

      // Clear retained state on MQTT for that deleted room
      if (this.mqttClient && this.mqttClient.connected) {
        try {
          this.mqttClient.publish(
            `stagetimer_v10/${c}/state`,
            JSON.stringify({ deleted: true, sender: this.clientId, sentAt: now, data: null }),
            { qos: 0, retain: false }
          );
          // Official MQTT empty retained payload to clear broker memory
          this.mqttClient.publish(`stagetimer_v10/${c}/state`, '', { qos: 0, retain: true });
        } catch (e) {}
      }
    });

    const remainingList = list.filter(e => !codesToPurge.has(e.code));
    this._saveEventsList(remainingList, true, true);
    return remainingList;
  }

  forceCloudRegistrySync() {
    const list = this.getEventsList();
    const activeCodes = [];
    list.forEach(e => {
      activeCodes.push(e.code);
      if (Array.isArray(e.stages)) {
        e.stages.forEach(st => {
          const sc = (st.code || st.id || '').toUpperCase().trim();
          if (sc) activeCodes.push(sc);
        });
      }
    });

    const activeSet = new Set(activeCodes.map(c => c.toUpperCase()));
    const now = Date.now();

    // Scan all local rooms that are NOT in activeCodes and purge them
    try {
      Object.keys(localStorage).forEach(key => {
        if (
          key.startsWith('stagetimer_v10_state_') ||
          key.startsWith('stagetimer_v8_state_') ||
          key.startsWith('stagetimer_live_state_')
        ) {
          const rCode = key
            .replace('stagetimer_v10_state_', '')
            .replace('stagetimer_v8_state_', '')
            .replace('stagetimer_live_state_', '')
            .toUpperCase().trim();
          if (rCode && !activeSet.has(rCode)) {
            this._recordDeletedEvent(rCode, now);
            localStorage.removeItem(key);
            if (this.mqttClient && this.mqttClient.connected) {
              try {
                this.mqttClient.publish(`stagetimer_v10/${rCode}/state`, '', { qos: 0, retain: true });
              } catch (_) {}
            }
          }
        }
      });
    } catch (_) {}

    this.sendDeviceCommand('ALL', { action: 'purge_all_ghosts', activeCodes });
    this._saveEventsList(list, true, true);
    return list;
  }

  clearAllEvents() {
    const list = this.getEventsList();
    const now = Date.now();
    list.forEach(e => {
      this._recordDeletedEvent(e.code, now);
      if (Array.isArray(e.stages)) {
        e.stages.forEach(st => {
          const sc = (st.code || st.id || '').toUpperCase().trim();
          if (sc) this._recordDeletedEvent(sc, now);
        });
      }
      if (this.mqttClient && this.mqttClient.connected) {
        try {
          this.mqttClient.publish(
            `stagetimer_v10/${e.code}/state`,
            JSON.stringify({ deleted: true, sender: this.clientId, sentAt: now, data: null }),
            { qos: 0, retain: false }
          );
          this.mqttClient.publish(`stagetimer_v10/${e.code}/state`, '', { qos: 0, retain: true });
        } catch (err) {}
      }
    });

    // Clear legacy registry topics on MQTT broker
    if (this.mqttClient && this.mqttClient.connected) {
      ['stagetimer_live/_events_list', 'stagetimer_live/_events_list_v6', 'stagetimer_live/_events_list_v7', 'stagetimer_live/_events_list_v8', 'stagetimer_v8/_events_list', 'stagetimer_v10/_events_list', this.mqttTopicRegistry].forEach(top => {
        try {
          this.mqttClient.publish(top, JSON.stringify({ sender: this.clientId, forceReplace: true, events: [] }), { qos: 0, retain: true });
        } catch (_) {}
      });
    }

    try {
      Object.keys(localStorage).forEach((k) => {
        if (
          k.startsWith('stagetimer_live_') ||
          k.startsWith('stagetimer_events_registry_') ||
          k.startsWith('stagetimer_deleted_events_') ||
          k.startsWith('stagetimer_v8_') ||
          k.startsWith('stagetimer_v10_') ||
          k.startsWith('stagetimer_v63_') ||
          k.startsWith('stagetimer_device_room') ||
          k.startsWith('stagetimer_last_room') ||
          k.startsWith('stagetimer_unlocked_event') ||
          k.startsWith('stagetimer_clean_slate_epoch_')
        ) {
          if (k !== 'stagetimer_auth_unlocked' && k !== 'stagetimer_master_auth_v12' && k !== 'stagetimer_device_uuid' && k !== 'stagetimer_master_active') {
            localStorage.removeItem(k);
          }
        }
      });
      sessionStorage.removeItem('stagetimer_active_room');
      sessionStorage.removeItem('stagetimer_unlocked_event');
      localStorage.setItem('stagetimer_clean_slate_epoch_v63', 'true');
    } catch (e) {}

    this._recordDeletedEvent('PALCO1');

    this.sendDeviceCommand('ALL', { action: 'purge_clean_slate_v63' });
    setTimeout(() => {
      try { this.sendDeviceCommand('ALL', { action: 'reload' }); } catch (_) {}
    }, 400);

    this._saveEventsList([], true, true);
    this._state = null;
    return [];
  }

  replaceAllTimers(timers, roomName = null) {
    if (!Array.isArray(timers)) return;
    this._ensureDaysStructure();
    if (roomName) this._state.name = roomName;
    this._state.timers = timers;
    this._state.days[String(this._state.currentDay || 1)] = [...timers];
    this._state.activeTimerId = timers.length > 0 ? timers[0].id : null;
    this._commitStateChange(true);
  }

  replaceAllDays(daysMap, roomName = null, activeDay = 1) {
    if (!daysMap || typeof daysMap !== 'object') return;
    this._ensureDaysStructure();
    if (roomName) this._state.name = roomName;

    const newDays = {};
    const dayKeys = Object.keys(daysMap).map(Number).filter(n => !isNaN(n)).sort((a, b) => a - b);
    if (dayKeys.length === 0) return;

    dayKeys.forEach(k => {
      const arr = Array.isArray(daysMap[String(k)]) ? daysMap[String(k)] : (Array.isArray(daysMap[k]) ? daysMap[k] : []);
      newDays[String(k)] = [...arr];
    });

    this._state.days = newDays;
    const targetDay = newDays[String(activeDay)] ? Number(activeDay) : (dayKeys[0] || 1);
    this._state.currentDay = targetDay;
    this._state.timers = [...(newDays[String(targetDay)] || [])];
    this._state.activeTimerId = this._state.timers.length > 0 ? this._state.timers[0].id : null;
    this._commitStateChange(true);
  }

  replaceDayTimers(dayNumber, timers) {
    if (!Array.isArray(timers)) return;
    this._ensureDaysStructure();
    const dKey = String(Number(dayNumber) || 1);
    this._state.days[dKey] = [...timers];
    if (String(this._state.currentDay || 1) === dKey) {
      this._state.timers = [...timers];
      this._state.activeTimerId = timers.length > 0 ? timers[0].id : null;
    }
    this._commitStateChange(true);
  }

  clearAllTimers() {
    this._ensureDaysStructure();
    this._state.timers = [];
    this._state.days[String(this._state.currentDay || 1)] = [];
    this._state.activeTimerId = null;
    this._state.message = { text: '', visible: false, level: 'info' };
    this._commitStateChange(true);
  }

  _saveLocal() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this._state));
    } catch (e) {}
  }

  _applyIncomingState(incoming, fromCloud = false, sentAt = null) {
    if (!incoming || !Array.isArray(incoming.timers)) return;

    const currentUpdatedAt = this._state?.updatedAt || 0;
    const incomingUpdatedAt = incoming.updatedAt || 0;
    const isCurrentEmpty = Boolean(
      this._state?.isEmptyDefault ||
      currentUpdatedAt === 0
    );

    // CRITICAL: Always extract and preserve Régie ACKs & Calls before checking updatedAt!
    // Even if a Régie device has a slightly behind clock or a Controller is ticking every 1.5s,
    // an ACK sent by a Régie must NEVER be discarded!
    const regieAckMerged = this._extractAndApplyIncomingRegieData(incoming);

    // Discard stale incoming states (monotonic clock check)
    // If incoming state has an older timestamp, ignore timer changes to prevent jump-back glitches!
    if (!isCurrentEmpty && currentUpdatedAt > 0 && incomingUpdatedAt > 0 && incomingUpdatedAt < currentUpdatedAt) {
      if (regieAckMerged) {
        this._saveLocal();
        this._emit('room-state', this._state);
      }
      return;
    }

    // Protection against echo / race conditions if a local action occurred recently (< 2.5 seconds)
    if (this._lastLocalActionAt && (this.getTrueTime() - this._lastLocalActionAt < 2500)) {
      if (this._state?.activeTimerId && incoming.activeTimerId !== this._state.activeTimerId) {
        incoming.activeTimerId = this._state.activeTimerId;
      }
    }

    // Protection against day switch echo / race conditions (< 3 seconds)
    if (this._lastDaySwitchAt && (this.getTrueTime() - this._lastDaySwitchAt < 3000)) {
      if (this._state?.currentDay && incoming.currentDay !== this._state.currentDay) {
        incoming.currentDay = this._state.currentDay;
        if (incoming.days && incoming.days[String(incoming.currentDay)]) {
          incoming.timers = [...incoming.days[String(incoming.currentDay)]];
        }
      }
    }

    // Preserve local days map if incoming does not have them or is partial
    if (this._state?.days && typeof this._state.days === 'object') {
      incoming.days = { ...(this._state.days || {}), ...(incoming.days || {}) };
    }

    const trueNow = this.getTrueTime();

    incoming.timers.forEach(incomingT => {
      if (incomingT.state === 'running') {
        const anchor = incomingT.serverStartedAt || incomingT.startedAt;
        if (anchor) {
          incomingT.serverStartedAt = anchor;
          incomingT.startedAt = anchor;
        } else {
          const liveElapsed = typeof incomingT.liveElapsed === 'number'
            ? incomingT.liveElapsed
            : (incomingT.elapsed || 0);
          incomingT.serverStartedAt = trueNow - liveElapsed;
          incomingT.startedAt = incomingT.serverStartedAt;
        }
      }
    });

    try { delete incoming.isEmptyDefault; } catch (_) {}

    // Preserve active video & Telegram configuration if incoming state comes from a device without recent config update
    let preservedVideo = this._state?.video;
    try {
      const savedVidRaw = localStorage.getItem(this.videoStorageKey);
      if (savedVidRaw) {
        const savedVid = JSON.parse(savedVidRaw);
        if (savedVid && (!preservedVideo || (savedVid.updatedAt || 0) >= (preservedVideo.updatedAt || 0))) {
          preservedVideo = savedVid;
        }
      }
    } catch (_) {}

    let preservedTelegram = this._state?.integrations?.telegram;
    try {
      const savedTgRaw = localStorage.getItem(this.telegramStorageKey);
      if (savedTgRaw) {
        const savedTg = JSON.parse(savedTgRaw);
        if (savedTg && (!preservedTelegram || (savedTg.updatedAt || 0) >= (preservedTelegram.updatedAt || 0))) {
          preservedTelegram = savedTg;
        }
      }
    } catch (_) {}

    this._state = incoming;
    this._ensureDaysStructure();
    this._reapplyCachedRegieAcks();
    this._ensureTheatreStructure();
    this._ensureVideoStructure();
    this._ensureIntegrationsStructure();

    if (preservedVideo && typeof preservedVideo === 'object') {
      const incVidUpdated = incoming.video?.updatedAt || 0;
      const presVidUpdated = preservedVideo.updatedAt || 0;
      if (presVidUpdated > incVidUpdated || (!incoming.video?.enabled && preservedVideo.enabled && !incVidUpdated)) {
        this._state.video = { ...this._state.video, ...preservedVideo };
      } else if (incVidUpdated >= presVidUpdated && incoming.video) {
        try {
          localStorage.setItem(this.videoStorageKey, JSON.stringify(this._state.video));
        } catch (_) {}
      }
    }

    if (preservedTelegram && typeof preservedTelegram === 'object') {
      const incTgUpdated = incoming.integrations?.telegram?.updatedAt || 0;
      const presTgUpdated = preservedTelegram.updatedAt || 0;
      if (presTgUpdated > incTgUpdated || (!incoming.integrations?.telegram?.botToken && preservedTelegram.botToken)) {
        this._state.integrations.telegram = {
          ...this._state.integrations.telegram,
          ...preservedTelegram,
          botToken: preservedTelegram.botToken || this._state.integrations.telegram?.botToken || ''
        };
      } else if (incTgUpdated >= presTgUpdated && incoming.integrations?.telegram) {
        // If incoming config is newer, merge but never erase local token if incoming is empty
        this._state.integrations.telegram = {
          ...incoming.integrations.telegram,
          botToken: incoming.integrations.telegram.botToken || preservedTelegram.botToken || ''
        };
        try {
          localStorage.setItem(this.telegramStorageKey, JSON.stringify(this._state.integrations.telegram));
        } catch (_) {}
      }
    }

    this._enforceInactiveReset();

    // Prevent storage circular feedback ping-pong between local tabs
    if (fromCloud) {
      this._saveLocal();
    } else {
      this._syncEventInRegistry(false);
    }

    this._emit('room-state', this._state);
  }

  _enforceInactiveReset() {
    if (!this._state || !Array.isArray(this._state.timers)) return;
    for (const t of this._state.timers) {
      if (t.id !== this._state.activeTimerId) {
        t.state = 'stopped';
        t.elapsed = 0;
        t.liveElapsed = 0;
        t.startedAt = null;
        t.serverStartedAt = null;
      }
    }
  }

  _commitStateChange(retain = true) {
    this._ensureDaysStructure();
    this._reapplyCachedRegieAcks();
    this._enforceInactiveReset();
    if (this._state && this._state.id !== this.cleanRoom) {
      this._state.id = this.cleanRoom;
    }
    const trueNow = this.getTrueTime();
    this._state.updatedAt = trueNow;

    // Save active day lineup in days map
    this._state.days[String(this._state.currentDay || 1)] = [...(this._state.timers || [])];

    // Bake liveElapsed and maintain atomic anchor serverStartedAt
    this._state.timers.forEach(t => {
      if (t.state === 'running') {
        const anchor = t.serverStartedAt || t.startedAt || trueNow;
        t.serverStartedAt = anchor;
        t.startedAt = anchor;
        t.liveElapsed = (t.elapsed || 0) + Math.max(0, trueNow - anchor);
      } else {
        t.liveElapsed = t.elapsed || 0;
      }
    });

    // Also bake liveElapsed for any running timer in other days!
    if (this._state.days && typeof this._state.days === 'object') {
      Object.values(this._state.days).forEach(dayList => {
        if (Array.isArray(dayList)) {
          dayList.forEach(t => {
            if (t.state === 'running') {
              const anchor = t.serverStartedAt || t.startedAt || trueNow;
              t.serverStartedAt = anchor;
              t.startedAt = anchor;
              t.liveElapsed = (t.elapsed || 0) + Math.max(0, trueNow - anchor);
            }
          });
        }
      });
    }

    this._saveLocal();
    this._syncEventInRegistry();

    // 1. Broadcast to local tabs
    if (this.channel) {
      try {
        this.channel.postMessage({
          type: 'room-state',
          sender: this.clientId,
          sentAt: trueNow,
          data: this._state
        });
      } catch (e) {}
    }

    // 2. Publish to Cloud MQTT (Sanitized: botToken stripped for network safety)
    if (this.mqttClient && this.mqttClient.connected) {
      try {
        const payload = JSON.stringify({
          sender: this.clientId,
          sentAt: trueNow,
          data: this._sanitizeStateForNetwork(this._state)
        });
        this.mqttClient.publish(this.mqttTopicState, payload, { qos: 0, retain });
      } catch (e) {}
    }

    // 3. Relay to Local Hub (Offline LAN WebSocket)
    this._sendLocalHub({
      type: 'sync_state',
      room: this.cleanRoom,
      data: this._sanitizeStateForNetwork(this._state),
      sender: this.clientId,
      sentAt: trueNow
    });

    // 4. Debounced Cloud Store Backup (Serverless Persistence)
    this._scheduleCloudBackup();

    // 5. Cloud HTTP Relay for watchOS & Restrictive Firewalls (Port 443 HTTPS)
    this._publishHttpsRelayState();

    this._emit('room-state', this._state);
  }

  _publishHttpsRelayPayload(roomCode, rawState) {
    if (!rawState || typeof rawState !== 'object') return;
    const cleanR = String(roomCode || '').toUpperCase().trim().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanR) return;

    try {
      const sanitized = this._sanitizeStateForNetwork(rawState);
      const computedEventEnd = (typeof UniversalSyncClient !== 'undefined' && typeof UniversalSyncClient.computeEventEndTime === 'function')
        ? UniversalSyncClient.computeEventEndTime(sanitized)
        : '--:--';
      const payload = JSON.stringify({
        id: cleanR,
        name: sanitized.name || cleanR,
        activeTimerId: sanitized.activeTimerId,
        eventEndTime: computedEventEnd,
        timers: (sanitized.timers || []).map(t => ({
          id: t.id,
          name: t.name,
          duration: t.duration,
          elapsed: t.elapsed,
          state: t.state,
          mode: t.mode,
          startedAt: t.startedAt,
          serverStartedAt: t.serverStartedAt,
          warnAt: t.warnAt,
          dangerAt: t.dangerAt
        })),
        message: sanitized.message || null,
        updatedAt: sanitized.updatedAt || Date.now()
      });

      const topic = `showflow_v10_${cleanR}`;
      if (typeof fetch === 'function') {
        fetch(`https://ntfy.sh/${topic}`, {
          method: 'POST',
          headers: { 'Title': `ShowFlow ${cleanR}` },
          body: payload
        }).catch(() => {});

        // If sub-stage (e.g. GALA-P1), also mirror to base event topic (e.g. showflow_v10_GALA)
        const baseMatch = cleanR.match(/^([A-Z0-9]+)-P\d+$/);
        if (baseMatch && baseMatch[1]) {
          fetch(`https://ntfy.sh/showflow_v10_${baseMatch[1]}`, {
            method: 'POST',
            headers: { 'Title': `ShowFlow ${baseMatch[1]}` },
            body: payload
          }).catch(() => {});
        }
      }
    } catch (_) {}
  }

  _publishHttpsRelayState() {
    if (!this._state || this._state.isEmptyDefault) return;
    const isWriter = this.role === 'controller' || this.role === 'operator' || this.role === 'master' || this.role === 'dc' || this.role === 'regies';
    if (!isWriter) return;

    const now = Date.now();
    if (this._lastHttpsRelayPost && (now - this._lastHttpsRelayPost < 800)) {
      if (this._httpsRelayTimer) return;
      this._httpsRelayTimer = setTimeout(() => {
        this._httpsRelayTimer = null;
        this._publishHttpsRelayState();
      }, 850);
      return;
    }
    this._lastHttpsRelayPost = now;

    this._publishHttpsRelayPayload(this.cleanRoom, this._state);
  }

  _startRenderLoop() {
    if (this.tickInterval) clearInterval(this.tickInterval);
    this.tickInterval = setInterval(() => {
      if (!this._state) return;
      let shouldTick = false;

      const activeTimer = UniversalSyncClient.getActiveTimer(this._state);
      if (activeTimer && activeTimer.mode === 'clock') {
        shouldTick = true;
      }

      for (const timer of this._state.timers) {
        if (timer.state === 'running' && timer.startedAt) {
          shouldTick = true;
        }
      }

      if (this._state.days && typeof this._state.days === 'object') {
        for (const dayList of Object.values(this._state.days)) {
          if (Array.isArray(dayList)) {
            for (const t of dayList) {
              if (t.state === 'running' && t.startedAt) {
                shouldTick = true;
              }
            }
          }
        }
      }

      if (shouldTick) {
        this._emit('room-state', this._state);
      }
    }, 100);
  }

  // ─── Actions (Work from Controller, Operator & Master) ─────────────

  createTimer(data = {}) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return null;
    if (!Array.isArray(this._state.timers)) {
      this._state.timers = [];
    }
    if (!this._state.theme) {
      this._state.theme = { viewerBg: '#000000', controllerBg: '#0f0f1a' };
    }
    const timer = {
      id: data.id || ('t_' + Math.random().toString(36).substring(2, 9)),
      name: data.name || 'Novo Artista',
      notes: data.notes || '',
      startTime: data.startTime || '',
      mode: data.mode || 'countdown',
      duration: data.duration || 300000,
      elapsed: 0,
      state: 'stopped',
      warnAt: data.warnAt ?? 60000,
      dangerAt: data.dangerAt ?? 10000,
      startedAt: null
    };
    this._state.timers.push(timer);
    if (!this._state.activeTimerId || data.setActive) {
      this._state.activeTimerId = timer.id;
    }
    this._commitStateChange();
    return timer;
  }

  _parseStartMins(str) {
    if (!str) return null;
    const m = String(str).match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
    if (!m) return null;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  _formatMins(totalMins) {
    const norm = ((Math.round(totalMins) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(norm / 60)).padStart(2, '0');
    const mm = String(norm % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  _formatSlotRange(startMins, durationMs) {
    const durMins = Math.round((durationMs || 0) / 60000);
    return `${this._formatMins(startMins)} – ${this._formatMins(startMins + durMins)}`;
  }

  _cascadeSubsequentTimers(fromIdx, deltaMins) {
    // Scheduled/Planned startTime is preserved as the original reference (never mutated in cascade)
    // Dynamic cascade is computed in real-time by UniversalSyncClient.computeCascadeSchedule(state)
    return;
  }

  updateTimer(id, updates) {
    const idx = this._state.timers.findIndex(t => t.id === id);
    if (idx < 0) return;
    const timer = this._state.timers[idx];

    if (typeof updates.duration === 'number' && updates.duration !== timer.duration) {
      timer.duration = updates.duration;
      // If this specific timer has a range startTime, update its own planned end range
      const sMins = this._parseStartMins(timer.startTime);
      if (sMins !== null && String(timer.startTime).includes('–')) {
        timer.startTime = this._formatSlotRange(sMins, timer.duration);
      }
      delete updates.duration;
    }

    if (typeof updates.startTime === 'string' && updates.startTime !== timer.startTime) {
      const newStart = this._parseStartMins(updates.startTime);
      const rangeMatch = updates.startTime.match(/(\d{1,2})\s*[:hH]\s*(\d{2})\s*[-–—a]\s*(\d{1,2})\s*[:hH]\s*(\d{2})/);
      if (rangeMatch && newStart !== null) {
        const endMins = parseInt(rangeMatch[3], 10) * 60 + parseInt(rangeMatch[4], 10);
        let durMins = endMins - newStart;
        if (durMins <= 0) durMins += 1440;
        timer.duration = durMins * 60000;
        updates.startTime = this._formatSlotRange(newStart, timer.duration);
      } else if (newStart !== null) {
        updates.startTime = this._formatSlotRange(newStart, timer.duration);
      }
    }

    Object.assign(timer, updates);
    this._commitStateChange();
  }

  deleteTimer(id) {
    const idx = this._state.timers.findIndex(t => t.id === id);
    if (idx >= 0) {
      const deletedId = this._state.timers[idx].id;
      this._state.timers.splice(idx, 1);
      if (this._state.activeTimerId === deletedId) {
        this._state.activeTimerId = this._state.timers[0]?.id || null;
      }
      this._commitStateChange();
    }
  }

  timerAction(id, action) {
    let timer = this._state.timers.find(t => t.id === id);
    if (!timer && this._state.days) {
      for (const dayList of Object.values(this._state.days)) {
        if (Array.isArray(dayList)) {
          const found = dayList.find(t => t.id === id);
          if (found) { timer = found; break; }
        }
      }
    }
    if (!timer) return;
    const trueNow = this.getTrueTime();

    switch (action) {
      case 'start':
        this._lastLocalActionAt = trueNow;
        // Stop any previously running timer across ALL days and timers so only the fired timer runs
        if (this._state.days && typeof this._state.days === 'object') {
          for (const dayList of Object.values(this._state.days)) {
            if (Array.isArray(dayList)) {
              for (const other of dayList) {
                if (other.id !== timer.id && other.state === 'running') {
                  const anchor = other.serverStartedAt || other.startedAt;
                  if (anchor) other.elapsed += Math.max(0, trueNow - anchor);
                  other.state = 'stopped';
                  other.startedAt = null;
                  other.serverStartedAt = null;
                }
              }
            }
          }
        }
        for (const other of this._state.timers) {
          if (other.id !== timer.id && other.state === 'running') {
            const anchor = other.serverStartedAt || other.startedAt;
            if (anchor) other.elapsed += Math.max(0, trueNow - anchor);
            other.state = 'stopped';
            other.startedAt = null;
            other.serverStartedAt = null;
          }
        }
        // ONLY ON FIRE / START: this timer becomes the active on-air timer!
        this._state.activeTimerId = timer.id;
        if (timer.state !== 'running') {
          if (timer.state === 'finished') timer.elapsed = 0;
          timer.state = 'running';
          timer.startedAt = trueNow;
          timer.serverStartedAt = trueNow;
        }
        break;
      case 'pause':
        if (timer.state === 'running') {
          const anchor = timer.serverStartedAt || timer.startedAt;
          if (anchor) timer.elapsed += Math.max(0, trueNow - anchor);
          timer.state = 'stopped';
          timer.startedAt = null;
          timer.serverStartedAt = null;
        }
        break;
      case 'reset':
        timer.state = 'stopped';
        timer.elapsed = 0;
        timer.liveElapsed = 0;
        timer.startedAt = null;
        timer.serverStartedAt = null;
        break;
      case 'toggle':
        if (timer.state === 'running') {
          this.timerAction(id, 'pause');
        } else {
          this.timerAction(id, 'start');
        }
        return;
    }
    this._commitStateChange();
  }

  adjustTime(id, deltaMs) {
    let timer = this._state.timers.find(t => t.id === id);
    if (!timer && this._state.days) {
      for (const dayList of Object.values(this._state.days)) {
        if (Array.isArray(dayList)) {
          const found = dayList.find(t => t.id === id);
          if (found) { timer = found; break; }
        }
      }
    }
    if (!timer) return;

    const oldDuration = timer.duration;
    timer.duration = Math.max(60000, timer.duration + deltaMs);
    const actualDeltaMins = Math.round((timer.duration - oldDuration) / 60000);

    if (timer.state === 'finished' && timer.duration > timer.elapsed) {
      timer.state = 'stopped';
    }

    const idx = this._state.timers.findIndex(t => t.id === id);
    if (actualDeltaMins !== 0 && idx >= 0) {
      const sMins = this._parseStartMins(timer.startTime);
      if (sMins !== null) {
        timer.startTime = this._formatSlotRange(sMins, timer.duration);
      }
      this._cascadeSubsequentTimers(idx, actualDeltaMins);
    }

    this._commitStateChange();
  }

  setActiveTimer(id) {
    let timer = this._state.timers.find(t => t.id === id);
    if (!timer && this._state.days) {
      for (const dayList of Object.values(this._state.days)) {
        if (Array.isArray(dayList)) {
          const found = dayList.find(t => t.id === id);
          if (found) { timer = found; break; }
        }
      }
    }
    if (timer) {
      this._lastLocalActionAt = this.getTrueTime();
      this._state.activeTimerId = id;
      this._commitStateChange();
    }
  }

  _resolveSenderIdentity(customFrom = '') {
    const viewKey = this._getCurrentViewKey();
    const trimmed = String(customFrom || '').trim();
    const tgCustomSender = String(this._state?.integrations?.telegram?.senderName || '').trim();
    if (trimmed) {
      const upper = trimmed.toUpperCase();
      if (upper === 'SM' || upper === 'S.M.' || upper === 'S.MANAGER' || upper === 'STAGE MANAGER' || upper === 'OPERATOR' || upper === 'OPERADOR') {
        return { from: tgCustomSender || 'S.Manager', senderRole: 'operator' };
      }
      return { from: trimmed, senderRole: viewKey };
    }
    if (viewKey === 'operator') return { from: tgCustomSender || 'S.Manager', senderRole: 'operator' };
    if (viewKey === 'controller') return { from: 'Configurador', senderRole: 'controller' };
    if (viewKey === 'master') return { from: 'Super Régie Master', senderRole: 'master' };
    if (viewKey === 'dc') return { from: 'Direção de Cena', senderRole: 'dc' };
    if (viewKey === 'regies') {
      const st = typeof localStorage !== 'undefined' ? (localStorage.getItem('stagetimer_regie_station') || 'foh') : 'foh';
      const techName = typeof localStorage !== 'undefined' ? (localStorage.getItem('stagetimer_regie_tech_name') || '').trim() : '';
      if (st === 'tech') {
        return { from: techName ? `Técnico (${techName})` : 'Técnico', senderRole: 'regies' };
      }
      return { from: st === 'stage' ? 'Régie de Palco' : 'Régie FOH', senderRole: 'regies' };
    }
    return { from: 'S.Manager', senderRole: viewKey };
  }

  _dispatchImmediateTelegramEvent() {
    if (typeof window !== 'undefined' && window.StageTimerNotifications && this._state) {
      try {
        if (typeof window.StageTimerNotifications.claimLeadership === 'function') {
          window.StageTimerNotifications.claimLeadership(this.cleanRoom);
        }
        if (typeof window.StageTimerNotifications.checkStateEvents === 'function') {
          window.StageTimerNotifications.checkStateEvents(this._state, { isOrigin: true });
        }
      } catch (_) {}
    }
  }

  sendMessage(text, visible = true, level = 'info', customFrom = '') {
    const cleanText = String(text || '').trim();
    const isVisible = Boolean(visible && cleanText);
    const prevMsg = this._state?.message || {};
    const isNewOrChanged = Boolean(isVisible && (cleanText !== prevMsg.text || !prevMsg.visible || !prevMsg.id));
    const now = this.getTrueTime();
    const senderInfo = this._resolveSenderIdentity(customFrom);
    this._state.message = {
      id: isNewOrChanged ? ('sm_' + now + '_' + Math.random().toString(36).substring(2, 6)) : (prevMsg.id || ''),
      text: cleanText,
      visible: isVisible,
      level: level || 'info',
      from: isNewOrChanged ? senderInfo.from : (prevMsg.from || senderInfo.from),
      senderRole: isNewOrChanged ? senderInfo.senderRole : (prevMsg.senderRole || senderInfo.senderRole),
      sentAt: isNewOrChanged ? now : (prevMsg.sentAt || now)
    };
    if (isNewOrChanged) {
      this._dispatchImmediateTelegramEvent();
    }
    this._commitStateChange();
  }

  clearMessage() {
    this._state.message = { id: '', text: '', visible: false, level: 'info', from: '', senderRole: '', sentAt: 0 };
    this._commitStateChange();
  }

  // ─── Régie Intercom Call & Messages ─────────────────────────────────

  triggerRegieCall(target, fromStation = '') {
    if (!this._state) return;
    this._ensureRegieStructure();
    const now = Date.now();
    const tgt = String(target || '').toLowerCase();
    const viewKey = this._getCurrentViewKey();
    let normalizedFrom = String(fromStation || '').trim();
    if (/^(sm|s\.m\.|s\.manager|stage manager|operator|operador)$/i.test(normalizedFrom) || (!normalizedFrom && viewKey === 'operator')) {
      normalizedFrom = 'S.Manager';
    }
    let sender = normalizedFrom;
    let targetName = 'Todos';

    if (tgt === 'stage' || tgt === 'palco') {
      this._state.regieCall.fohCallingStage = true;
      this._state.regieCall.triggeredAt = now;
      this._state.regieCall.triggeredBy = normalizedFrom || 'FOH';
      this._state.regieCall.senderRole = viewKey;
      sender = normalizedFrom || 'FOH';
      targetName = 'Palco';
    } else if (tgt === 'foh' || tgt === 'frente') {
      this._state.regieCall.stageCallingFoh = true;
      this._state.regieCall.triggeredAt = now;
      this._state.regieCall.triggeredBy = normalizedFrom || 'PALCO';
      this._state.regieCall.senderRole = viewKey;
      sender = normalizedFrom || 'PALCO';
      targetName = 'FOH';
    } else {
      this._state.regieCall.fohCallingStage = true;
      this._state.regieCall.stageCallingFoh = true;
      this._state.regieCall.triggeredAt = now;
      this._state.regieCall.triggeredBy = normalizedFrom || 'ALL';
      this._state.regieCall.senderRole = viewKey;
      sender = normalizedFrom || 'ALL';
      targetName = 'Geral';
    }

    // Record in history log
    if (!Array.isArray(this._state.regieHistory)) {
      this._state.regieHistory = [];
    }
    const callTimeStr = (new Date()).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    this._state.regieHistory.unshift({
      id: 'rc_' + now + '_' + Math.random().toString(36).substr(2, 4),
      type: 'call',
      from: sender,
      senderRole: viewKey,
      target: targetName,
      text: `Chamada de Intercom (${sender} ➔ ${targetName})`,
      timeStr: callTimeStr,
      ts: now
    });
    if (this._state.regieHistory.length > 30) {
      this._state.regieHistory = this._state.regieHistory.slice(0, 30);
    }

    this._dispatchImmediateTelegramEvent();

    this.sendRoomCommand(this.cleanRoom, {
      action: 'regie_call_new',
      regieCall: this._state.regieCall
    });

    this._commitStateChange();

    // Auto-expire call after exactly 5 seconds
    if (this._regieCallTimer) clearTimeout(this._regieCallTimer);
    this._regieCallTimer = setTimeout(() => {
      this.clearRegieCall(target);
    }, 5000);
  }

  clearRegieCall(target = 'all') {
    if (!this._state) return;
    this._ensureRegieStructure();
    const tgt = String(target || '').toLowerCase();
    if (tgt === 'stage' || tgt === 'palco') {
      this._state.regieCall.fohCallingStage = false;
    } else if (tgt === 'foh' || tgt === 'frente') {
      this._state.regieCall.stageCallingFoh = false;
    } else {
      this._state.regieCall.fohCallingStage = false;
      this._state.regieCall.stageCallingFoh = false;
    }
    this._commitStateChange();
  }

  sendRegieMessage(text, customFrom = '') {
    if (!this._state) return;
    this._ensureRegieStructure();
    const cleanText = (text || '').trim();
    if (!cleanText) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    const msgId = 'rm_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const senderInfo = this._resolveSenderIdentity(customFrom);
    this._state.regieMessage = {
      id: msgId,
      text: cleanText,
      from: senderInfo.from,
      senderRole: senderInfo.senderRole,
      visible: true,
      sentAt: Date.now(),
      sentTimeStr: timeStr,
      ackFoh: null,
      ackStage: null,
      ackTech: null,
      ackTechUsers: {}
    };

    // Record in history log
    if (!Array.isArray(this._state.regieHistory)) {
      this._state.regieHistory = [];
    }
    this._state.regieHistory.unshift({
      id: msgId,
      type: 'msg',
      from: senderInfo.from,
      senderRole: senderInfo.senderRole,
      text: cleanText,
      timeStr: timeStr,
      ts: Date.now(),
      ackFoh: null,
      ackStage: null,
      ackTech: null,
      ackTechUsers: {}
    });
    if (this._state.regieHistory.length > 30) {
      this._state.regieHistory = this._state.regieHistory.slice(0, 30);
    }

    this._dispatchImmediateTelegramEvent();

    this.sendRoomCommand(this.cleanRoom, {
      action: 'regie_msg_new',
      regieMessage: this._state.regieMessage
    });

    this._commitStateChange();
  }

  clearRegieMessage() {
    if (!this._state) return;
    this._ensureRegieStructure();
    this._state.regieMessage = {
      id: '',
      text: '',
      visible: false,
      sentAt: 0,
      sentTimeStr: '',
      ackFoh: null,
      ackStage: null,
      ackTech: null,
      ackTechUsers: {}
    };
    this._commitStateChange();
  }

  ackRegieMessage(station, techName = '') {
    if (!this._state) return;
    this._ensureRegieStructure();
    if (!this._state.regieMessage || !this._state.regieMessage.visible) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    const st = String(station || '').toLowerCase().trim();
    const resolvedTechName = (st === 'tech' || st === 'tecnico' || st === 'técnico')
      ? (String(techName || (typeof localStorage !== 'undefined' ? localStorage.getItem('stagetimer_regie_tech_name') : '') || '').trim() || 'Técnico')
      : '';

    const msgId = this._state.regieMessage.id;
    const ackPayload = {
      action: 'regie_ack',
      room: this.cleanRoom,
      msgId,
      station: st,
      techName: resolvedTechName,
      timeStr,
      deviceUuid: this.deviceUuid
    };

    // Apply locally and record in monotonic ACK cache
    this._applyRegieAckToState(ackPayload);

    // 1. Broadcast over room BroadcastChannel & command BroadcastChannel
    if (this.channel) {
      try {
        this.channel.postMessage({
          type: 'regie-ack',
          sender: this.clientId,
          ack: ackPayload
        });
      } catch (e) {}
    }

    // 2. Dispatch atomic room command over MQTT + local cmdChannel
    this.sendRoomCommand(this.cleanRoom, ackPayload);

    // 3. Commit full state change
    this._commitStateChange(true);

    // 4. Redundant retry over MQTT after 450ms to guarantee delivery on busy festival Wi-Fi
    setTimeout(() => {
      try {
        this.sendRoomCommand(this.cleanRoom, ackPayload);
      } catch (_) {}
    }, 450);
  }

  // ─── Integrations & Notifications (Telegram & Web Push) ───────────────────

  getIntegrations() {
    this._ensureIntegrationsStructure();
    return this._state.integrations;
  }

  _applyIncomingTelegramConfig(tgCfg, fromCloud = false) {
    if (!tgCfg || typeof tgCfg !== 'object') return;
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    this._ensureIntegrationsStructure();
    const curUpdatedAt = this._state.integrations.telegram?.updatedAt || 0;
    const incUpdatedAt = tgCfg.updatedAt || 0;
    const localToken = this._state.integrations.telegram?.botToken || '';
    if (incUpdatedAt >= curUpdatedAt || !this._state.integrations.telegram?.botToken) {
      this._state.integrations.telegram = {
        ...this._state.integrations.telegram,
        ...tgCfg,
        botToken: tgCfg.botToken || localToken
      };
      try {
        localStorage.setItem(this.telegramStorageKey, JSON.stringify(this._state.integrations.telegram));
      } catch (_) {}
      if (fromCloud) {
        this._saveLocal();
      }
      this._emit('telegram-config-update', this._state.integrations.telegram);
      this._emit('room-state', this._state);
    }
  }

  setTelegramConfig(config) {
    return this.setRoomTelegramConfig(this.cleanRoom, config);
  }

  setRoomTelegramConfig(targetRoom, config = {}) {
    const cleanTarget = String(targetRoom || this.cleanRoom || 'PALCO1').toUpperCase().trim();
    if (!cleanTarget) return null;

    const tgStorageKey = `stagetimer_v10_telegram_${cleanTarget}`;
    const stateStorageKey = `stagetimer_v10_state_${cleanTarget}`;

    let existingTg = this._createDefaultIntegrationsState().telegram;
    try {
      const rawTg = localStorage.getItem(tgStorageKey);
      if (rawTg) {
        existingTg = { ...existingTg, ...JSON.parse(rawTg) };
      }
    } catch (_) {}

    let roomState = null;
    try {
      const rawState = localStorage.getItem(stateStorageKey);
      if (rawState) {
        roomState = JSON.parse(rawState);
        if (roomState?.integrations?.telegram && typeof roomState.integrations.telegram === 'object') {
          if ((roomState.integrations.telegram.updatedAt || 0) > (existingTg.updatedAt || 0)) {
            existingTg = { ...existingTg, ...roomState.integrations.telegram };
          }
        }
      }
    } catch (_) {}

    const trueNow = this.getTrueTime();
    const newTgCfg = {
      ...existingTg,
      ...config,
      updatedAt: trueNow
    };

    try {
      localStorage.setItem(tgStorageKey, JSON.stringify(newTgCfg));
      if (newTgCfg.botToken && newTgCfg.chatId) {
        localStorage.setItem('stagetimer_v10_telegram_GLOBAL_LAST', JSON.stringify(newTgCfg));
      }
    } catch (_) {}

    if (roomState && typeof roomState === 'object') {
      if (!roomState.integrations || typeof roomState.integrations !== 'object') {
        roomState.integrations = this._createDefaultIntegrationsState();
      }
      roomState.integrations.telegram = newTgCfg;
      try {
        localStorage.setItem(stateStorageKey, JSON.stringify(roomState));
      } catch (_) {}
    }

    if (cleanTarget === this.cleanRoom && this._state) {
      this._ensureIntegrationsStructure();
      this._state.integrations.telegram = newTgCfg;
      this._saveLocal();
      this._emit('telegram-config-update', this._state.integrations.telegram);
      this._emit('room-state', this._state);
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(`stagetimer_v10_${cleanTarget}`);
        ch.postMessage({
          type: 'telegram-config',
          sender: this.clientId,
          room: cleanTarget,
          telegram: newTgCfg
        });
        setTimeout(() => { try { ch.close(); } catch (_) {} }, 150);
      } catch (_) {}
    }

    const sanitizedTgCfg = {
      ...newTgCfg,
      hasToken: Boolean(newTgCfg.botToken),
      botToken: '' // NEVER broadcast botToken over public MQTT
    };

    this.sendRoomCommand(cleanTarget, {
      action: 'telegram_config_update',
      room: cleanTarget,
      telegram: sanitizedTgCfg
    });

    if (this.mqttClient && this.mqttClient.connected) {
      const topPrefix = this.mqttTopicPrefix || 'stagetimer_v10';
      const tgTopic = `${topPrefix}/${cleanTarget}/telegram`;
      try {
        this.mqttClient.publish(tgTopic, JSON.stringify({
          sender: this.clientId,
          sentAt: trueNow,
          room: cleanTarget,
          telegram: sanitizedTgCfg
        }), { qos: 1, retain: true });
      } catch (_) {}
    }

    return newTgCfg;
  }

  getRoomTelegramConfig(targetRoom) {
    const cleanTarget = String(targetRoom || this.cleanRoom || 'PALCO1').toUpperCase().trim();
    const tgStorageKey = `stagetimer_v10_telegram_${cleanTarget}`;
    let bestCfg = null;

    if (cleanTarget === this.cleanRoom && this._state?.integrations?.telegram?.botToken) {
      bestCfg = this._state.integrations.telegram;
    }

    try {
      const rawTg = localStorage.getItem(tgStorageKey);
      if (rawTg) {
        const parsedTg = JSON.parse(rawTg);
        if (parsedTg && (!bestCfg || (parsedTg.updatedAt || 0) >= (bestCfg.updatedAt || 0))) {
          bestCfg = parsedTg;
        }
      }
    } catch (_) {}

    const stateStorageKey = `stagetimer_v10_state_${cleanTarget}`;
    try {
      const raw = localStorage.getItem(stateStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const stateTg = parsed?.integrations?.telegram;
        if (stateTg && (!bestCfg || (stateTg.updatedAt || 0) > (bestCfg.updatedAt || 0))) {
          bestCfg = stateTg;
        }
      }
    } catch (_) {}

    if (bestCfg && bestCfg.botToken) {
      return { ...this._createDefaultIntegrationsState().telegram, ...bestCfg };
    }
    return bestCfg || this._createDefaultIntegrationsState().telegram;
  }

  setWebPushConfig(config) {
    if (!this._state) return;
    this._ensureIntegrationsStructure();
    this._state.integrations.webPush = Object.assign({}, this._state.integrations.webPush, config);
    this._commitStateChange();
  }

  // ─── Theatre Suite (Mesa DC & Cue Stations) ─────────────────────────

  standbyCue(cueId) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const target = th.cues.find(c => c.id === cueId);
    if (!target) return;

    // Reset previous standby if any
    th.cues.forEach(c => {
      if (c.status === 'standby' && c.id !== cueId) {
        c.status = 'pending';
      }
    });

    target.status = 'standby';
    target.standbyAt = Date.now();
    th.standbyCueId = target.id;
    this._commitStateChange();
  }

  fireCue(cueId) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const target = th.cues.find(c => c.id === cueId);
    if (!target) return;

    const now = Date.now();
    let elapsedMs = 0;
    if (th.showStartTime > 0) {
      elapsedMs = Math.max(0, now - th.showStartTime);
    }

    const elapsedTotalSecs = Math.floor(elapsedMs / 1000);
    const hh = String(Math.floor(elapsedTotalSecs / 3600)).padStart(2, '0');
    const mm = String(Math.floor((elapsedTotalSecs % 3600) / 60)).padStart(2, '0');
    const ss = String(elapsedTotalSecs % 60).padStart(2, '0');
    const timecode = `+${hh}:${mm}:${ss}`;

    target.status = 'fired';
    target.firedAt = now;
    target.firedTimecode = timecode;
    th.activeCueId = target.id;
    th.standbyCueId = null;

    // Record in Telemetry log
    if (!Array.isArray(th.telemetry)) th.telemetry = [];
    th.telemetry.unshift({
      id: 'tel_' + now + '_' + Math.random().toString(36).substr(2, 4),
      cueId: target.id,
      num: target.num,
      name: target.name,
      departments: [...(target.departments || [])],
      timecode: timecode,
      firedAt: now,
      feedbacks: []
    });

    if (th.telemetry.length > 100) {
      th.telemetry = th.telemetry.slice(0, 100);
    }

    this._commitStateChange();
  }

  completeCue(cueId) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const target = th.cues.find(c => c.id === cueId);
    if (!target) return;
    target.status = 'completed';
    if (th.activeCueId === cueId) th.activeCueId = null;
    this._commitStateChange();
  }

  resetCue(cueId) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const target = th.cues.find(c => c.id === cueId);
    if (!target) return;
    target.status = 'pending';
    target.standbyAt = 0;
    target.firedAt = 0;
    target.firedTimecode = '';
    target.feedbacks = [];
    if (th.standbyCueId === cueId) th.standbyCueId = null;
    if (th.activeCueId === cueId) th.activeCueId = null;
    this._commitStateChange();
  }

  undoLastCue() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.cues)) return;

    // Find the most recently fired or completed cue
    const lastFired = th.cues.slice().reverse().find(c => c.status === 'fired' || c.status === 'completed');
    if (!lastFired) {
      // If there is an active standby, put it back to pending
      const currentStandby = th.cues.find(c => c.status === 'standby');
      if (currentStandby) {
        currentStandby.status = 'pending';
        currentStandby.standbyAt = 0;
        th.standbyCueId = null;
        this._commitStateChange();
      }
      return;
    }

    // Reset this cue back to standby so DC can trigger it again
    lastFired.status = 'standby';
    lastFired.firedAt = 0;
    lastFired.firedTimecode = '';
    th.activeCueId = null;
    th.standbyCueId = lastFired.id;

    // Remove from telemetry
    if (Array.isArray(th.telemetry)) {
      const idx = th.telemetry.findIndex(t => t.cueId === lastFired.id);
      if (idx >= 0) th.telemetry.splice(idx, 1);
    }

    this._commitStateChange();
  }

  skipNextCue() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.cues)) return;

    // Mark current standby as completed/skipped if any
    const currentStandby = th.cues.find(c => c.status === 'standby');
    if (currentStandby) {
      currentStandby.status = 'completed';
      th.standbyCueId = null;
    }
    // Put next pending cue into standby
    const nextPending = th.cues.find(c => c.status === 'pending');
    if (nextPending) {
      nextPending.status = 'standby';
      nextPending.standbyAt = Date.now();
      th.standbyCueId = nextPending.id;
    }
    this._commitStateChange();
  }

  addStageNote(text, author = 'DC') {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return null;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.stageNotes)) th.stageNotes = [];
    const note = {
      id: 'sn_' + Date.now(),
      text: String(text).trim(),
      timeStr: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
      createdAt: Date.now(),
      author: author || 'DC'
    };
    th.stageNotes.unshift(note);
    this._commitStateChange();
    return note;
  }

  deleteStageNote(noteId) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.stageNotes)) return;
    th.stageNotes = th.stageNotes.filter(n => n.id !== noteId);
    this._commitStateChange();
  }

  createCue(data = {}) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return null;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.cues)) th.cues = [];
    const nextNum = th.cues.length + 1;
    const cue = {
      id: data.id || ('cue_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4)),
      num: data.num || `Q${nextNum}`,
      name: data.name || `Deixa Q${nextNum}`,
      targetText: data.targetText || '',
      departments: Array.isArray(data.departments) && data.departments.length > 0 ? data.departments : ['Luz'],
      notes: data.notes || '',
      status: 'pending',
      standbyAt: 0,
      firedAt: 0,
      firedTimecode: '',
      feedbacks: []
    };
    th.cues.push(cue);
    this._commitStateChange();
    return cue;
  }

  setTheatrePhase(phase) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    this._state.theatre.phase = phase === 'live' ? 'live' : 'prep';
    this._commitStateChange();
  }

  startTheatreShow() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    th.showState = 'running';
    th.phase = 'live'; // Automatically enter live show phase
    if (!th.showStartTime || th.showStartTime === 0) {
      th.showStartTime = Date.now();
    } else if (th.showPausedAt > 0) {
      const pauseDuration = Date.now() - th.showPausedAt;
      th.showStartTime += pauseDuration;
      th.showPausedAt = 0;
    }
    this._commitStateChange();
  }

  pauseTheatreShow() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    th.showState = 'paused';
    th.showPausedAt = Date.now();
    this._commitStateChange();
  }

  endTheatreShow() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    th.showState = 'ended';
    if (th.showStartTime > 0) {
      th.showElapsedMs = Date.now() - th.showStartTime;
    }
    this._commitStateChange();
  }

  resetTheatreShow() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    th.showState = 'pre';
    th.phase = 'prep'; // Return to preparation phase on reset
    th.showStartTime = 0;
    th.showPausedAt = 0;
    th.showElapsedMs = 0;
    th.activeCueId = null;
    th.standbyCueId = null;
    th.cues.forEach(c => {
      c.status = 'pending';
      c.standbyAt = 0;
      c.firedAt = 0;
      c.firedTimecode = '';
      c.feedbacks = [];
    });
    this._commitStateChange();
  }

  _resolveDeptKey(deptName) {
    if (!deptName) return 'Luz';
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const targetNorm = norm(deptName);
    const validDepts = ['Luz', 'Som', 'Maquinaria', 'Vídeo', 'Coxias'];
    for (const vd of validDepts) {
      if (norm(vd) === targetNorm) return vd;
    }
    return deptName;
  }

  toggleChecklistItem(dept, itemId, done) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const resolvedDept = this._resolveDeptKey(dept);
    const th = this._state.theatre;
    if (!th.checklists || !Array.isArray(th.checklists[resolvedDept])) return;
    const item = th.checklists[resolvedDept].find(i => i.id === itemId);
    if (!item) return;
    item.done = Boolean(done);
    this._commitStateChange();
  }

  addChecklistItem(dept, label, isOneOff = false) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return null;
    this._ensureTheatreStructure();
    const resolvedDept = this._resolveDeptKey(dept);
    const th = this._state.theatre;
    if (!th.checklists) th.checklists = {};
    if (!Array.isArray(th.checklists[resolvedDept])) th.checklists[resolvedDept] = [];
    const cleanLabel = (label || '').trim() || `Verificação de ${resolvedDept}`;
    const item = {
      id: 'chk_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      label: cleanLabel,
      done: false,
      isOneOff: Boolean(isOneOff)
    };
    th.checklists[resolvedDept].push(item);
    this._commitStateChange();
    return item;
  }

  removeChecklistItem(dept, itemId) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return;
    this._ensureTheatreStructure();
    const resolvedDept = this._resolveDeptKey(dept);
    const th = this._state.theatre;
    if (!th.checklists || !Array.isArray(th.checklists[resolvedDept])) return;
    th.checklists[resolvedDept] = th.checklists[resolvedDept].filter(i => i.id !== itemId);
    this._commitStateChange();
  }

  addDepartment(deptName) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return null;
    this._ensureTheatreStructure();
    const cleanDept = (deptName || '').trim();
    if (!cleanDept) return null;
    const th = this._state.theatre;
    if (!th.checklists) th.checklists = {};
    if (!th.checklists[cleanDept]) {
      th.checklists[cleanDept] = [];
    }
    this._commitStateChange();
    return cleanDept;
  }

  removeDepartment(deptName) {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return false;
    this._ensureTheatreStructure();
    const cleanDept = (deptName || '').trim();
    if (!cleanDept) return false;
    const th = this._state.theatre;
    if (th.checklists && th.checklists[cleanDept]) {
      delete th.checklists[cleanDept];
      this._commitStateChange();
      return true;
    }
    return false;
  }

  openDoors() {
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    th.doorsOpen = true;
    th.doorsOpenAt = Date.now();
    th.showState = 'running';
    th.phase = 'live';
    if (!th.showStartTime || th.showStartTime === 0) {
      th.showStartTime = Date.now();
    }
    this.sendUrgentNotice('🚪 PORTAS ABERTAS — Preparar postos para o espetáculo!', 'info');
    this._commitStateChange();
  }

  sendUrgentNotice(text, level = 'warn') {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const cleanText = (text || '').trim();
    if (!cleanText) return;
    this._state.theatre.urgentNotice = {
      text: cleanText,
      level: level || 'warn',
      visible: true,
      sentAt: Date.now()
    };
    this._dispatchImmediateTelegramEvent();
    this._commitStateChange();
  }

  clearUrgentNotice() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    this._state.theatre.urgentNotice = {
      text: '',
      level: 'warn',
      visible: false,
      sentAt: 0
    };
    this._commitStateChange();
  }

  sendTechnicalFeedback(cueId, dept, feedbackType, note = '') {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const cue = th.cues.find(c => c.id === cueId);
    if (!cue) return;
    if (!Array.isArray(cue.feedbacks)) cue.feedbacks = [];
    const fb = {
      dept: dept || 'Técnico',
      type: feedbackType,
      note: (note || '').trim(),
      ts: Date.now()
    };
    cue.feedbacks.push(fb);

    if (Array.isArray(th.telemetry)) {
      const tel = th.telemetry.find(t => t.cueId === cueId);
      if (tel) {
        if (!Array.isArray(tel.feedbacks)) tel.feedbacks = [];
        tel.feedbacks.push(fb);
      }
    }

    this._commitStateChange();
  }

  deleteCue(cueId) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.cues)) return;
    th.cues = th.cues.filter(c => c.id !== cueId);
    if (th.standbyCueId === cueId) th.standbyCueId = null;
    if (th.activeCueId === cueId) th.activeCueId = null;
    this._commitStateChange();
  }

  editCue(cueId, cueData = {}) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.cues)) return;
    const target = th.cues.find(c => c.id === cueId);
    if (!target) return;
    if (cueData.num !== undefined) target.num = String(cueData.num).trim();
    if (cueData.name !== undefined) target.name = String(cueData.name).trim();
    if (cueData.targetText !== undefined) target.targetText = String(cueData.targetText).trim();
    if (cueData.notes !== undefined) target.notes = String(cueData.notes).trim();
    if (Array.isArray(cueData.departments)) target.departments = [...cueData.departments];
    this._commitStateChange();
  }

  clearAllCues() {
    if (!this._state) return;
    this._ensureTheatreStructure();
    this._state.theatre.cues = [];
    this._state.theatre.standbyCueId = null;
    this._state.theatre.activeCueId = null;
    this._commitStateChange();
  }

  updateTheatreCues(cues) {
    if (!this._state || !Array.isArray(cues)) return;
    this._ensureTheatreStructure();
    this._state.theatre.cues = cues;
    this._commitStateChange();
  }

  updateTheatreScript(script) {
    if (!this._state || !Array.isArray(script)) return;
    this._ensureTheatreStructure();
    this._state.theatre.script = script;
    if (typeof this._state.theatre.scriptActiveIndex !== 'number') {
      this._state.theatre.scriptActiveIndex = 0;
    }
    this._commitStateChange();
  }

  setTheatreScriptIndex(index, scrollRatio) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const maxIdx = Math.max(0, (th.script || []).length - 1);
    const cleanIdx = Math.max(0, Math.min(maxIdx, Number(index) || 0));
    th.scriptActiveIndex = cleanIdx;
    if (typeof scrollRatio === 'number' && !isNaN(scrollRatio)) {
      th.scriptScrollRatio = Number(scrollRatio.toFixed(4));
    }
    this._dispatchImmediateTelegramEvent();
    this._commitStateChange();
  }

  streamTheatreScriptScroll(scrollData = {}) {
    if (!this._state) return;
    const scrollPayload = {
      ...scrollData,
      activeIdx: typeof scrollData.activeIdx === 'number' ? scrollData.activeIdx : 0,
      topItemIdx: typeof scrollData.topItemIdx === 'number' ? scrollData.topItemIdx : undefined,
      topItemFraction: typeof scrollData.topItemFraction === 'number' ? scrollData.topItemFraction : undefined,
      scrollRatio: typeof scrollData.scrollRatio === 'number' ? scrollData.scrollRatio : 0,
      fontSize: typeof scrollData.fontSize === 'number' ? scrollData.fontSize : undefined,
      relativeOffset: typeof scrollData.relativeOffset === 'number' ? scrollData.relativeOffset : 0,
      guideY: typeof scrollData.guideY === 'number' ? scrollData.guideY : 0.35,
      pageIdx: typeof scrollData.pageIdx === 'number' ? scrollData.pageIdx : undefined,
      isAuto: Boolean(scrollData.isAuto),
      isScoreDoc: Boolean(scrollData.isScoreDoc),
      ts: typeof scrollData.ts === 'number' ? scrollData.ts : Date.now()
    };

    // Update in-memory state so local reads remain consistent
    if (this._state.theatre) {
      this._state.theatre.scriptActiveIndex = scrollPayload.activeIdx;
      this._state.theatre.scriptScrollRatio = scrollPayload.scrollRatio;
      if (scrollPayload.docMode) this._state.theatre.scriptScoreMode = scrollPayload.docMode;
    }

    // 1. Instant local BroadcastChannel (cross-tab / same machine)
    if (this.channel) {
      try {
        this.channel.postMessage({
          type: 'theatre-scroll-stream',
          sender: this.clientId,
          room: this.cleanRoom,
          scroll: scrollPayload
        });
      } catch (e) {}
    }

    // 2. Ultra-fast room command over MQTT + cmdChannel for cross-device teams
    this.sendRoomCommand(this.cleanRoom, {
      action: 'theatre_scroll_stream',
      roomOnly: true,
      scroll: scrollPayload
    });
  }

  advanceTheatreScript(delta = 1) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    const cur = typeof th.scriptActiveIndex === 'number' ? th.scriptActiveIndex : 0;
    this.setTheatreScriptIndex(cur + delta);
  }

  saveTheatreReport(reportData = {}) {
    if (!this._state) return null;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.reports)) th.reports = [];
    const now = new Date();
    const dateStr = reportData.dateStr || `${now.toLocaleDateString('pt-PT')} ${now.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`;
    const rep = {
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      title: (reportData.title || `Relatório de Espetáculo — ${dateStr}`).trim(),
      dateStr: dateStr,
      duration: reportData.duration || '00:00:00',
      cuesCount: typeof reportData.cuesCount === 'number' ? reportData.cuesCount : 0,
      text: String(reportData.text || '').trim(),
      ts: Date.now()
    };
    th.reports.unshift(rep);
    this._commitStateChange();
    return rep;
  }

  deleteTheatreReport(reportId) {
    if (!this._state) return;
    this._ensureTheatreStructure();
    const th = this._state.theatre;
    if (!Array.isArray(th.reports)) return;
    th.reports = th.reports.filter(r => r.id !== reportId);
    this._commitStateChange();
  }

  appendTheatreCues(newCues = []) {
    if (!this._state || !Array.isArray(newCues)) return;
    this._ensureTheatreStructure();
    if (!Array.isArray(this._state.theatre.cues)) this._state.theatre.cues = [];
    this._state.theatre.cues.push(...newCues);
    this._commitStateChange();
  }

  appendTheatreScript(newLines = []) {
    if (!this._state || !Array.isArray(newLines)) return;
    this._ensureTheatreStructure();
    if (!Array.isArray(this._state.theatre.script)) this._state.theatre.script = [];
    this._state.theatre.script.push(...newLines);
    this._commitStateChange();
  }

  updateTheme(theme) {
    this._state.theme = { ...(this._state.theme || {}), ...theme };
    this._commitStateChange();
  }

  _applyIncomingVideoConfig(videoCfg, fromCloud = false) {
    if (!videoCfg || typeof videoCfg !== 'object') return;
    if (!this._state) {
      this._state = this._loadState() || this._createDefaultRoom(this.cleanRoom);
    }
    this._ensureVideoStructure();
    this._state.video = {
      ...this._state.video,
      ...videoCfg
    };
    try {
      localStorage.setItem(this.videoStorageKey, JSON.stringify(this._state.video));
    } catch (_) {}
    if (fromCloud) {
      this._saveLocal();
    }
    this._emit('video-config-update', this._state.video);
    this._emit('room-state', this._state);
  }

  setVideoConfig(config = {}) {
    return this.setRoomVideoConfig(this.cleanRoom, config);
  }

  setRoomVideoConfig(targetRoom, config = {}) {
    const cleanTarget = String(targetRoom || this.cleanRoom || 'PALCO1').toUpperCase().trim();
    if (!cleanTarget) return null;

    const videoStorageKey = `stagetimer_v10_video_${cleanTarget}`;
    const stateStorageKey = `stagetimer_v10_state_${cleanTarget}`;

    let existingVideo = this._createDefaultVideoState();
    try {
      const rawVid = localStorage.getItem(videoStorageKey);
      if (rawVid) {
        existingVideo = { ...existingVideo, ...JSON.parse(rawVid) };
      }
    } catch (_) {}

    let roomState = null;
    try {
      const rawState = localStorage.getItem(stateStorageKey);
      if (rawState) {
        roomState = JSON.parse(rawState);
        if (roomState && roomState.video && typeof roomState.video === 'object') {
          if ((roomState.video.updatedAt || 0) > (existingVideo.updatedAt || 0)) {
            existingVideo = { ...existingVideo, ...roomState.video };
          }
        }
      }
    } catch (_) {}

    const newVideoCfg = {
      ...existingVideo,
      ...config,
      updatedAt: this.getTrueTime()
    };

    try {
      localStorage.setItem(videoStorageKey, JSON.stringify(newVideoCfg));
    } catch (_) {}

    if (roomState && typeof roomState === 'object') {
      roomState.video = newVideoCfg;
      try {
        localStorage.setItem(stateStorageKey, JSON.stringify(roomState));
      } catch (_) {}
    }

    if (cleanTarget === this.cleanRoom && this._state) {
      this._ensureVideoStructure();
      this._state.video = newVideoCfg;
      this._saveLocal();
      this._emit('video-config-update', this._state.video);
      this._emit('room-state', this._state);
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(`stagetimer_v10_${cleanTarget}`);
        ch.postMessage({
          type: 'video-config',
          sender: this.clientId,
          room: cleanTarget,
          video: newVideoCfg
        });
        setTimeout(() => { try { ch.close(); } catch (_) {} }, 150);
      } catch (_) {}
    }

    if (this.mqttClient && this.mqttClient.connected) {
      const videoTopic = `${this.mqttTopicPrefix}/${cleanTarget}/video`;
      try {
        this.mqttClient.publish(videoTopic, JSON.stringify({
          sender: this.clientId,
          sentAt: this.getTrueTime(),
          room: cleanTarget,
          video: newVideoCfg
        }), { qos: 1, retain: true });
      } catch (_) {}
    }

    return newVideoCfg;
  }

  getVideoConfig() {
    if (!this._state) return null;
    this._ensureVideoStructure();
    return this._state.video;
  }

  sendWebRtcSignal(targetRoom, payload = {}) {
    const cleanTarget = String(targetRoom || this.cleanRoom || 'PALCO1').toUpperCase().trim();
    const signalTopic = `${this.mqttTopicPrefix}/${cleanTarget}/webrtc_signal`;
    const enriched = {
      ...payload,
      sender: this.clientId,
      sigId: 'sig_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8)
    };

    if (this.cmdChannel) {
      try {
        this.cmdChannel.postMessage({
          type: 'webrtc-signal-local',
          sender: this.clientId,
          topic: signalTopic,
          payload: enriched
        });
      } catch (_) {}
    }

    if (this.mqttClient && this.mqttClient.connected) {
      try {
        this.mqttClient.subscribe(signalTopic);
        this.mqttClient.publish(signalTopic, JSON.stringify(enriched), { qos: 0, retain: false });
      } catch (_) {}
    }
  }

  reorderTimers(order) {
    if (Array.isArray(order)) {
      const oldTimers = this._state.timers || [];
      const reordered = [];
      for (const id of order) {
        const t = oldTimers.find(item => item.id === id);
        if (t) reordered.push(t);
      }
      for (const t of oldTimers) {
        if (!reordered.includes(t)) reordered.push(t);
      }

      // Preserva intacto o Horário Previsto (startTime) original de cada artista
      this._state.timers = reordered;
      this._commitStateChange();
    }
  }

  globalAction(action) {
    for (const t of this._state.timers) {
      this.timerAction(t.id, action);
    }
    if (action === 'reset' && this._state.timers.length > 0) {
      this._state.activeTimerId = this._state.timers[0].id;
      this._state.message = { text: '', visible: false, level: 'info' };
      this._commitStateChange(true);
    }
  }

  // ─── Mathematical Timing Helpers (Unified Across All Modes) ─────────

  static computeCascadeSchedule(state) {
    if (!state || !Array.isArray(state.timers) || state.timers.length === 0) {
      return { slots: [], eventEndStr: '--:--', globalDelayMins: 0, isDelayed: false, globalDelayStr: '0m' };
    }

    const trueNow = UniversalSyncClient.globalTrueTime();
    const activeIdx = state.timers.findIndex(t => t.id === state.activeTimerId);
    const activeTimer = activeIdx >= 0 ? state.timers[activeIdx] : null;

    const formatMins = (m) => {
      const norm = ((Math.round(m) % 1440) + 1440) % 1440;
      const hh = String(Math.floor(norm / 60)).padStart(2, '0');
      const mm = String(norm % 60).padStart(2, '0');
      return `${hh}:${mm}`;
    };

    const parseMins = (str) => {
      if (!str) return null;
      const match = String(str).match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
      if (!match) return null;
      return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
    };

    const parseRange = (str) => {
      if (!str) return null;
      const match = String(str).match(/(\d{1,2})\s*[:hH]\s*(\d{2})\s*[-–—a]\s*(\d{1,2})\s*[:hH]\s*(\d{2})/);
      if (match) {
        const s = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
        const e = parseInt(match[3], 10) * 60 + parseInt(match[4], 10);
        return { s, e };
      }
      const single = parseMins(str);
      if (single !== null) {
        return { s: single, e: null };
      }
      return null;
    };

    const localDate = new Date(trueNow);
    const nowMins = localDate.getHours() * 60 + localDate.getMinutes() + localDate.getSeconds() / 60;

    const slots = [];
    let lastRealEndMins = null;

    for (let i = 0; i < state.timers.length; i++) {
      const t = state.timers[i];
      if (t.mode === 'clock') {
        slots.push({
          id: t.id,
          planned: {
            startMins: null,
            endMins: null,
            startStr: '--:--',
            endStr: '--:--',
            slotRange: 'Relógio',
            hasValue: false,
            raw: ''
          },
          real: {
            startMins: null,
            endMins: null,
            startStr: '--:--',
            endStr: '--:--',
            endStrClean: '--:--',
            slotRange: 'Relógio'
          },
          delayMins: 0,
          delayStr: '0m',
          isDelayed: false,
          isEarly: false,
          startStr: '--:--',
          endStr: '--:--',
          endStrClean: '--:--',
          slotRange: 'Relógio',
          isOvertime: false,
          overtimeMins: 0
        });
        continue;
      }

      const durMins = Math.max(0.1, (t.duration || 0) / 60000);
      const isAct = (i === activeIdx);
      const isRunning = isAct && t.state === 'running';
      const isPaused = isAct && t.state === 'paused';
      const elapsed = isAct ? UniversalSyncClient.getTimerElapsed(t) : (t.elapsed || 0);
      const elapsedMins = elapsed / 60000;
      const overtimeMins = Math.max(0, Math.floor((elapsed - (t.duration || 0)) / 60000));
      const remainingMins = Math.max(0, durMins - elapsedMins);

      // 1. HORÁRIO PREVISTO (Original carregado / escrito - nunca mutado)
      const plannedRange = parseRange(t.startTime);
      let plannedStartMins = null;
      let plannedEndMins = null;
      let plannedStartStr = '--:--';
      let plannedEndStr = '--:--';
      let plannedSlotRange = '--:--';
      let hasPlanned = false;

      if (plannedRange) {
        hasPlanned = true;
        plannedStartMins = plannedRange.s;
        plannedEndMins = plannedRange.e !== null ? plannedRange.e : (plannedStartMins + Math.round(durMins));
        plannedStartStr = formatMins(plannedStartMins);
        plannedEndStr = formatMins(plannedEndMins);
        plannedSlotRange = `${plannedStartStr} – ${plannedEndStr}`;
      }

      // 2. HORÁRIO REAL / ESTIMADO (Calculado dinamicamente para situar no relógio do dia)
      let itemStartMins;
      let itemEndMins;

      if (isRunning || isPaused) {
        // Artista em palco ao vivo:
        itemStartMins = (nowMins - elapsedMins);
        itemEndMins = nowMins + remainingMins;
      } else if (i < activeIdx || t.state === 'finished') {
        // Já concluído
        itemStartMins = (plannedStartMins !== null)
          ? plannedStartMins
          : (lastRealEndMins !== null ? lastRealEndMins : nowMins);
        itemEndMins = itemStartMins + durMins;
      } else {
        // Em espera / próximos
        if (lastRealEndMins !== null) {
          if (plannedStartMins !== null && plannedStartMins > lastRealEndMins && (!activeTimer || activeTimer.state !== 'running')) {
            itemStartMins = plannedStartMins;
          } else {
            itemStartMins = lastRealEndMins;
          }
        } else {
          if (plannedStartMins !== null) {
            let diffFromNow = nowMins - plannedStartMins;
            if (diffFromNow < -720) diffFromNow += 1440;
            if (diffFromNow > 720) diffFromNow -= 1440;
            itemStartMins = (diffFromNow > 2) ? nowMins : plannedStartMins;
          } else {
            itemStartMins = nowMins;
          }
        }
        itemEndMins = itemStartMins + durMins;
      }

      lastRealEndMins = itemEndMins;

      // 3. DESVIO / ATRASO (Comparação entre Real e Previsto)
      let delayMins = 0;
      let delayStr = '0m';
      let isDelayed = false;
      let isEarly = false;

      if (hasPlanned && plannedStartMins !== null) {
        let diff = itemStartMins - plannedStartMins;
        if (diff < -720) diff += 1440;
        if (diff > 720) diff -= 1440;
        diff = Math.round(diff);
        delayMins = diff;
        if (diff >= 2) {
          isDelayed = true;
          delayStr = `+${diff}m`;
        } else if (diff <= -2) {
          isEarly = true;
          delayStr = `${diff}m`;
        } else {
          delayStr = '0m';
        }
      }

      const realStartStr = formatMins(itemStartMins);
      const realEndStr = formatMins(itemEndMins);
      const otStr = (isRunning || isPaused) && overtimeMins > 0 ? ` (+${overtimeMins}m)` : '';

      slots.push({
        id: t.id,
        planned: {
          startMins: plannedStartMins,
          endMins: plannedEndMins,
          startStr: plannedStartStr,
          endStr: plannedEndStr,
          slotRange: plannedSlotRange,
          hasValue: hasPlanned,
          raw: t.startTime || ''
        },
        real: {
          startMins: itemStartMins,
          endMins: itemEndMins,
          startStr: realStartStr,
          endStr: `${realEndStr}${otStr}`,
          endStrClean: realEndStr,
          slotRange: `${realStartStr} – ${realEndStr}`
        },
        delayMins,
        delayStr,
        isDelayed,
        isEarly,

        // Propriedades retrocompatíveis
        startMins: itemStartMins,
        endMins: itemEndMins,
        startStr: realStartStr,
        endStr: `${realEndStr}${otStr}`,
        endStrClean: realEndStr,
        slotRange: `${realStartStr} – ${realEndStr}`,
        isOvertime: overtimeMins > 0,
        overtimeMins
      });
    }

    const countdownSlots = slots.filter(s => s.slotRange !== 'Relógio');
    const lastCountdown = countdownSlots.length > 0 ? countdownSlots[countdownSlots.length - 1] : null;
    const eventEndStr = lastCountdown ? lastCountdown.endStr : '--:--';

    const activeSlot = activeIdx >= 0 ? slots[activeIdx] : (slots[0] || null);
    const globalDelayMins = activeSlot ? activeSlot.delayMins : 0;

    return { 
      slots, 
      eventEndStr,
      globalDelayMins,
      isDelayed: globalDelayMins >= 2,
      globalDelayStr: globalDelayMins >= 2 ? `+${globalDelayMins}m` : (globalDelayMins <= -2 ? `${globalDelayMins}m` : '0m')
    };
  }

  static computeTimerEndTime(state, timerId) {
    if (!state || !Array.isArray(state.timers) || state.timers.length === 0) return '';
    const cascade = UniversalSyncClient.computeCascadeSchedule(state);
    const slot = cascade.slots.find(s => s.id === timerId);
    return slot ? slot.endStr : '';
  }

  static getActiveTimer(state) {
    if (!state) return null;
    const targetId = state.activeTimerId;
    if (targetId) {
      // 1. Check in currently active/viewed timers array
      if (Array.isArray(state.timers)) {
        const found = state.timers.find(t => t.id === targetId);
        if (found) return found;
      }
      // 2. Check across all days!
      if (state.days && typeof state.days === 'object') {
        for (const dayList of Object.values(state.days)) {
          if (Array.isArray(dayList)) {
            const found = dayList.find(t => t.id === targetId);
            if (found) return found;
          }
        }
      }
    }
    // 3. Priority fallback: check if ANY timer across any day is currently running!
    if (state.days && typeof state.days === 'object') {
      for (const dayList of Object.values(state.days)) {
        if (Array.isArray(dayList)) {
          const running = dayList.find(t => t.state === 'running');
          if (running) return running;
        }
      }
    }
    if (Array.isArray(state.timers)) {
      const running = state.timers.find(t => t.state === 'running');
      if (running) return running;
    }
    // 4. Default fallback: first timer of current day
    return state.timers?.[0] || null;
  }

  static computeEventEndTime(state) {
    if (!state || !Array.isArray(state.timers) || state.timers.length === 0) return '--:--';
    const countdownTimers = state.timers.filter(t => t.mode !== 'clock');
    if (countdownTimers.length === 0) return '--:--';
    if (countdownTimers.every(t => t.state === 'finished')) return 'Concluído';

    const cascade = UniversalSyncClient.computeCascadeSchedule(state);
    return cascade.eventEndStr;
  }

  // ─── Event System ───────────────────────────────────────────────────

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    this.listeners.get(event)?.delete(callback);
  }

  _emit(event, data) {
    this.listeners.get(event)?.forEach(cb => {
      try { cb(data); } catch (e) { console.error(e); }
    });
  }
}

window.StageTimerClient = UniversalSyncClient;
