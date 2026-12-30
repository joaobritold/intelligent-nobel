/**
 * ShowFlow — TV / Dedicated Screen Pairing Controller (v2.33)
 */
(function () {
  const $codeValue = document.getElementById('pair-code-value');
  const $qrImg = document.getElementById('pair-qr-img');
  const $qrFallback = document.getElementById('pair-qr-fallback');
  const $status = document.getElementById('pair-status');
  const $statusText = document.getElementById('pair-status-text');
  const $regenBtn = document.getElementById('pair-regen-btn');
  const $unpairedBanner = document.getElementById('pair-unpaired-banner');
  const $deviceId = document.getElementById('pair-device-id');

  const params = new URLSearchParams(location.search);
  const isUnpaired = params.get('unpaired') === '1';

  if (isUnpaired && $unpairedBanner) {
    $unpairedBanner.style.display = 'block';
    try {
      window.ShowFlowCloud.clearTvPairingLocally();
    } catch (_) {}
  }

  let pollTimer = null;
  let currentCode = '';
  let navigating = false;

  function formatCode(code) {
    const clean = String(code || '').replace(/\D/g, '');
    if (clean.length === 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
    return clean || '--- ---';
  }

  function setStatus(kind, text) {
    if ($status) {
      $status.classList.remove('is-paired', 'is-error');
      if (kind === 'paired') $status.classList.add('is-paired');
      if (kind === 'error') $status.classList.add('is-error');
    }
    if ($statusText) $statusText.textContent = text;
  }

  function renderCodeAndQr(code) {
    currentCode = String(code || '').replace(/\D/g, '');
    if ($codeValue) $codeValue.textContent = formatCode(currentCode);

    const baseUrl = location.href.split('?')[0].replace(/\/pair\.html$/i, '').replace(/\/+$/, '');
    const claimUrl = `${baseUrl}/index.html?pair=${encodeURIComponent(currentCode)}`;

    if ($qrImg && $qrFallback) {
      $qrFallback.style.display = 'none';
      $qrImg.style.display = 'block';
      $qrImg.onerror = () => {
        $qrImg.style.display = 'none';
        $qrFallback.style.display = 'flex';
        $qrFallback.textContent = `Sem ligação para renderizar QR. Use o código ${formatCode(currentCode)} no Painel Master / Organizador.`;
      };
      $qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=248x248&margin=0&data=${encodeURIComponent(claimUrl)}`;
    }
  }

  function completePairing(data) {
    if (navigating) return;
    navigating = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    const label = [data.device_name, data.event_title || data.event_code, data.stage_code]
      .filter(Boolean)
      .join(' • ');
    setStatus('paired', `Ecrã configurado: ${label}. A abrir...`);

    const targetUrl = window.ShowFlowCloud.applyTvPairingLocally(data);
    setTimeout(() => {
      window.location.replace(targetUrl);
    }, 650);
  }

  async function initPairing(forceNew = false) {
    if (!window.ShowFlowCloud) {
      setStatus('error', 'Módulo Supabase indisponível. Recarregue a página.');
      return;
    }

    const creds = window.ShowFlowCloud.getOrCreateTvCredentials();
    if ($deviceId) $deviceId.textContent = creds.deviceUuid;

    setStatus('pending', forceNew ? 'A gerar novo código...' : 'A ligar ao ShowFlow Cloud...');

    const res = await window.ShowFlowCloud.registerTvPairing('', forceNew || isUnpaired);
    if (!res || res.status === 'error') {
      setStatus('error', res?.error || 'Não foi possível contactar o servidor. Verifique a internet.');
      return;
    }

    if (res.status === 'paired' && !isUnpaired && !forceNew) {
      completePairing(res);
      return;
    }

    if (res.pairing_code) {
      renderCodeAndQr(res.pairing_code);
      setStatus('pending', 'A aguardar configuração pelo Master ou Organizador...');
    }

    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      if (navigating || !navigator.onLine) return;
      const chk = await window.ShowFlowCloud.checkTvPairing();
      if (!chk) return;
      if (chk.status === 'paired') {
        completePairing(chk);
      } else if (chk.status === 'revoked') {
        // Re-register cleanly to obtain a fresh code
        const re = await window.ShowFlowCloud.registerTvPairing('', true);
        if (re && re.pairing_code) renderCodeAndQr(re.pairing_code);
      } else if (chk.status === 'pending' && chk.pairing_code && chk.pairing_code !== currentCode) {
        renderCodeAndQr(chk.pairing_code);
      }
    }, 2500);
  }

  if ($regenBtn) {
    $regenBtn.addEventListener('click', () => {
      initPairing(true);
    });
  }

  initPairing(false);
})();
