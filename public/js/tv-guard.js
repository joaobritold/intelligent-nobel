/**
 * ShowFlow — TV Pairing Lifecycle Guard (v2.33)
 * Keeps paired TVs/PCs bound strictly for the duration of their active event.
 * - Re-checks pairing on load and every 30s (when online)
 * - If event ended or TV was revoked -> clears pairing & returns to pair.html
 * - If Master/Organizer changed stage or view mode -> navigates automatically
 */
(function () {
  function isPaired() {
    try {
      return localStorage.getItem('stagetimer_tv_paired') === '1';
    } catch (_) {
      return false;
    }
  }

  if (!isPaired()) return;

  let checking = false;

  function currentPageKey() {
    const p = (location.pathname || '').toLowerCase();
    if (p.includes('lineup')) return 'lineup';
    if (p.includes('cue-station')) return 'cue-station';
    if (p.includes('regies')) return 'regies';
    if (p.includes('dc.html')) return 'dc';
    if (p.includes('watch')) return 'watch';
    return 'viewer';
  }

  async function verifyTvStatus() {
    if (checking) return;
    if (!navigator.onLine) return;
    if (!window.ShowFlowCloud || typeof window.ShowFlowCloud.checkTvPairing !== 'function') return;

    checking = true;
    try {
      const res = await window.ShowFlowCloud.checkTvPairing();
      if (!res || res.status === 'offline') return;

      if (res.status === 'revoked' || res.status === 'pending') {
        window.ShowFlowCloud.clearTvPairingLocally();
        window.location.replace(`pair.html?unpaired=1&_ts=${Date.now()}`);
        return;
      }

      if (res.status === 'paired') {
        const targetUrl = window.ShowFlowCloud.applyTvPairingLocally(res);
        const curParams = new URLSearchParams(location.search);
        const curRoom = (curParams.get('room') || localStorage.getItem('stagetimer_device_room') || '').toUpperCase();
        const curOrg = (curParams.get('org') || localStorage.getItem('stagetimer_org_namespace') || '').toUpperCase();
        const curMode = currentPageKey();
        const curDept = (curParams.get('dept') || localStorage.getItem('stagetimer_cue_dept') || '').trim();
        const curStation = (curParams.get('station') || localStorage.getItem('stagetimer_regie_station') || '').trim().toLowerCase();

        const targetMode = String(res.view_mode || 'viewer').toLowerCase();
        const targetRoom = String(res.stage_code || res.event_code || '').toUpperCase();
        const targetOrg = String(res.namespace || '').toUpperCase();
        const targetExtra = String(res.station_extra || '').trim();

        const modeChanged = targetMode !== curMode;
        const roomChanged = targetRoom && targetRoom !== curRoom;
        const orgChanged = targetOrg && targetOrg !== curOrg;
        const extraChanged =
          (targetMode === 'cue-station' && targetExtra && targetExtra !== curDept) ||
          (targetMode === 'regies' && (targetExtra === 'foh' || targetExtra === 'stage') && targetExtra !== curStation);

        if (modeChanged || roomChanged || orgChanged || extraChanged) {
          window.location.replace(targetUrl + `&_ts=${Date.now()}`);
        }
      }
    } catch (_) {
      // Offline resilient: never disconnect a live TV on transient network errors
    } finally {
      checking = false;
    }
  }

  // Expose manual trigger if needed
  window.ShowFlowTvGuard = { verify: verifyTvStatus };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', verifyTvStatus);
  } else {
    verifyTvStatus();
  }

  setInterval(verifyTvStatus, 30000);
  window.addEventListener('online', verifyTvStatus);
})();
