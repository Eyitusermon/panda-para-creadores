// =============================================================================
// PANDA CASH - CONFIGURACIÓN CENTRALIZADA DE PRODUCCIÓN & DESARROLLO
// =============================================================================
// Esta configuración auto-detecta si estás en localhost o en producción (Vercel / Render).
// - En local (localhost / 127.0.0.1 / file://): apunta a http://localhost:8085/api/v1
// - En producción (Vercel): apunta a /api/v1 (usando el reverse-proxy de vercel.json)
//   o directamente a la URL de Render configurada en DEFAULT_RENDER_URL o en localStorage.
// =============================================================================

(function () {
  const isLocal = window.location.hostname === 'localhost' ||
                  window.location.hostname === '127.0.0.1' ||
                  window.location.hostname === '' ||
                  window.location.protocol === 'file:';

  // Si el usuario configuró una URL manual en localStorage (ej. en el Admin Panel o consola)
  const savedBackend = localStorage.getItem('PANDA_BACKEND_URL');

  // URL de tu servicio en Render (cámbiala si no usas Vercel rewrites)
  const DEFAULT_RENDER_URL = 'https://panda-creadores-api.onrender.com';

  let backendUrl = 'http://localhost:8085';
  let apiBase = 'http://localhost:8085/api/v1';

  if (savedBackend) {
    backendUrl = savedBackend.replace(/\/$/, '');
    apiBase = backendUrl + '/api/v1';
  } else if (!isLocal) {
    // En producción (Render Static Site / Vercel): apunta directamente a la API de Render
    backendUrl = DEFAULT_RENDER_URL.replace(/\/$/, '');
    apiBase = backendUrl + '/api/v1';
  }

  window.PANDA_CONFIG = {
    isLocal: isLocal,
    BACKEND_URL: backendUrl,
    API_BASE: apiBase
  };

  // Asignar en window para acceso global
  window.API_BASE = apiBase;

  // ===========================================================================
  // MOTOR CENTRALIZADO DE SESIÓN, INACTIVIDAD (20 MIN) Y SINCRONIZACIÓN NEON
  // ===========================================================================
  const SESSION_KEY = 'panda_user_session';
  const TOKEN_KEY = 'panda_auth_token';
  const DIRTY_KEY = 'panda_balance_dirty';
  const LAST_ACTIVITY_KEY = 'panda_last_activity_at';
  const INACTIVITY_LIMIT_MS = 20 * 60 * 1000; // 20 minutos sin actividad
  const rawSetItem = Storage.prototype.setItem;
  const rawRemoveItem = Storage.prototype.removeItem;
  window.__PANDA_APPLYING_BACKEND_SYNC__ = false;

  function readSessionSafe() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  function getPortalRedirectHref() {
    if (window.location.pathname.includes('/juegos/')) {
      return '../../portal_directo.html';
    }
    if (window.location.protocol === 'file:') {
      return './portal_directo.html';
    }
    return '/portal';
  }

  function isPublicAuthOrLandingPage() {
    const p = (window.location.pathname || '').toLowerCase();
    if (p.includes('/portal') || p.endsWith('portal.html') || p.endsWith('portal_directo.html')) return true;
    if (p.includes('/terminos') || p.endsWith('terminos.html')) return true;
    if (p.includes('/administradores')) return true;
    if ((p === '/' || p.endsWith('/frontend/') || p.endsWith('/frontend/index.html')) && !p.includes('/juegos/')) return true;
    return false;
  }

  window.pandaGetAuthToken = function () {
    try {
      const t = localStorage.getItem(TOKEN_KEY);
      if (t && String(t).trim()) return String(t).trim();
    } catch (_) {}
    const s = readSessionSafe();
    if (s && s.token && String(s.token).trim()) {
      const tok = String(s.token).trim();
      try { rawSetItem.call(localStorage, TOKEN_KEY, tok); } catch (_) {}
      return tok;
    }
    return '';
  };

  let lastTouchWriteMs = 0;
  window.pandaTouchActivity = function (force) {
    const now = Date.now();
    if (!force && now - lastTouchWriteMs < 4000) return;
    if (!window.pandaGetAuthToken()) return;
    lastTouchWriteMs = now;
    try {
      rawSetItem.call(localStorage, LAST_ACTIVITY_KEY, String(now));
    } catch (_) {}
  };

  window.pandaSetAuthToken = function (tok) {
    try {
      const clean = String(tok || '').trim();
      if (clean) {
        rawSetItem.call(localStorage, TOKEN_KEY, clean);
        lastTouchWriteMs = Date.now();
        rawSetItem.call(localStorage, LAST_ACTIVITY_KEY, String(lastTouchWriteMs));
      } else {
        rawRemoveItem.call(localStorage, TOKEN_KEY);
        rawRemoveItem.call(localStorage, LAST_ACTIVITY_KEY);
      }
    } catch (_) {}
  };

  window.pandaClearAuthToken = function () {
    try {
      rawRemoveItem.call(localStorage, TOKEN_KEY);
      rawRemoveItem.call(localStorage, LAST_ACTIVITY_KEY);
    } catch (_) {}
  };

  window.pandaHasValidSession = function () {
    const s = readSessionSafe();
    const tok = window.pandaGetAuthToken();
    return Boolean(
      s &&
      s.isLoggedIn !== false &&
      s.username &&
      String(s.username).trim() &&
      !String(s.username).includes('@') &&
      tok
    );
  };

  window.pandaGetAuthHeaders = function (extra) {
    const token = window.pandaGetAuthToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (extra && typeof extra === 'object') {
      Object.assign(headers, extra);
    }
    return headers;
  };

  let lastTracked = null;
  let syncQueueChain = Promise.resolve(null);
  let lastQueuedSig = '';
  let activeSyncCount = 0;

  window.pandaLogoutSession = function (reasonMsg, shouldRedirect) {
    const cleanMsg = String(reasonMsg || '').trim();
    try { rawRemoveItem.call(localStorage, TOKEN_KEY); } catch (_) {}
    try { rawRemoveItem.call(localStorage, DIRTY_KEY); } catch (_) {}
    try { rawRemoveItem.call(localStorage, LAST_ACTIVITY_KEY); } catch (_) {}
    window.__PANDA_APPLYING_BACKEND_SYNC__ = true;
    try {
      rawSetItem.call(localStorage, SESSION_KEY, JSON.stringify({ isLoggedIn: false }));
    } catch (_) {} finally {
      window.__PANDA_APPLYING_BACKEND_SYNC__ = false;
    }
    lastTracked = null;
    lastQueuedSig = '';
    if (cleanMsg) {
      try { sessionStorage.setItem('panda_logout_notice', cleanMsg); } catch (_) {}
    }
    try {
      window.dispatchEvent(new CustomEvent('panda:session-expired', { detail: { message: cleanMsg } }));
    } catch (_) {}
    if (shouldRedirect && !isPublicAuthOrLandingPage()) {
      window.location.href = getPortalRedirectHref();
    }
  };

  window.pandaHandleUnauthorizedResponse = function (res, data) {
    if (res && res.status === 401) {
      const msg = (data && data.error) || 'Tu sesión expiró o se cerró por inactividad. Inicia sesión nuevamente.';
      window.pandaLogoutSession(msg, true);
      return true;
    }
    return false;
  };

  function checkIdleExpiredNow() {
    const tok = window.pandaGetAuthToken();
    if (!tok) return false;
    let lastAct = 0;
    try {
      lastAct = Number(localStorage.getItem(LAST_ACTIVITY_KEY) || 0);
    } catch (_) {}
    if (lastAct > 0 && (Date.now() - lastAct) > INACTIVITY_LIMIT_MS) {
      window.pandaLogoutSession('Tu sesión se cerró automáticamente tras 20 minutos sin actividad.', true);
      return true;
    }
    if (!lastAct) {
      window.pandaTouchActivity(true);
    }
    return false;
  }

  // Sanitización inmediata al cargar config.js:
  // 1) Limpia sesiones antiguas sin token firmado (evita desincronización silenciosa 401)
  // 2) Verifica si ya transcurrieron >20 minutos de inactividad
  (function bootstrapSessionIntegrity() {
    const s = readSessionSafe();
    const tok = window.pandaGetAuthToken();
    if (s && s.isLoggedIn !== false && !tok) {
      window.pandaLogoutSession('Por seguridad, inicia sesión nuevamente para sincronizar tu cuenta.', false);
      return;
    }
    if (tok) {
      if (checkIdleExpiredNow()) return;
      if (s && s.username && s.isLoggedIn !== false) {
        lastTracked = {
          username: String(s.username).trim().toLowerCase(),
          balance: Number(s.balance || 0),
          bonusBalance: Number(s.bonusBalance || 0),
          xp: Number(s.xp || 0)
        };
      }
    }
  })();

  function onUserActivityEvent() {
    if (!window.pandaGetAuthToken()) return;
    if (checkIdleExpiredNow()) return;
    window.pandaTouchActivity(false);
  }

  ['pointerdown', 'keydown', 'touchstart', 'click', 'scroll', 'mousemove'].forEach(function (evtName) {
    window.addEventListener(evtName, onUserActivityEvent, { passive: true });
  });
  window.addEventListener('focus', function () { checkIdleExpiredNow(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') checkIdleExpiredNow();
  });
  setInterval(checkIdleExpiredNow, 10000);

  // Sincronización entre pestañas si otra pestaña cerró sesión
  window.addEventListener('storage', function (e) {
    if (e.key === TOKEN_KEY && !e.newValue) {
      lastTracked = null;
      if (!isPublicAuthOrLandingPage()) {
        window.location.href = getPortalRedirectHref();
      }
    }
  });

  function applyAuthoritativeBalanceCorrection(data) {
    if (!data || typeof data.balance_diamantes !== 'number') return;
    const cur = readSessionSafe() || {};
    cur.balance = data.balance_diamantes;
    if (typeof data.vip_xp === 'number') cur.xp = data.vip_xp;
    if (data.vip_level) cur.vipLevel = data.vip_level;
    window.__PANDA_APPLYING_BACKEND_SYNC__ = true;
    try {
      rawSetItem.call(localStorage, SESSION_KEY, JSON.stringify(cur));
      if (cur.username) {
        lastTracked = {
          username: String(cur.username).trim().toLowerCase(),
          balance: Number(cur.balance || 0),
          bonusBalance: Number(cur.bonusBalance || 0),
          xp: Number(cur.xp || 0)
        };
      }
    } finally {
      window.__PANDA_APPLYING_BACKEND_SYNC__ = false;
    }
    try {
      window.dispatchEvent(new CustomEvent('panda:balance-corrected', { detail: data }));
    } catch (_) {}
  }

  function escapeBlockedHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
  }

  window.pandaShowAccountBlockedModal = function (motivo, redirectOnClose) {
    const cleanReason = String(motivo || '').trim() || 'Actividad inorgánica / sospechosa';
    let existing = document.getElementById('pandaAccountBlockedModal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'pandaAccountBlockedModal';
    modal.style.cssText = `
      position: fixed; inset: 0; z-index: 9999999;
      background: rgba(5, 8, 16, 0.92); backdrop-filter: blur(10px);
      display: flex; align-items: center; justify-content: center;
      padding: 1rem;
    `;
    modal.innerHTML = `
      <div style="background: linear-gradient(135deg, #1b111a 0%, #0e1320 100%); border: 1px solid rgba(239, 68, 68, 0.55); box-shadow: 0 25px 60px rgba(0,0,0,0.9), 0 0 40px rgba(239, 68, 68, 0.22); border-radius: 16px; padding: 2rem 1.75rem; max-width: 450px; width: 100%; text-align: center; color: #fff; font-family: system-ui, -apple-system, sans-serif;">
        <div style="width: 68px; height: 68px; margin: 0 auto 1rem; border-radius: 50%; background: rgba(239, 68, 68, 0.16); border: 2px solid #ef4444; display: flex; align-items: center; justify-content: center; font-size: 2.2rem;">
          🚫
        </div>
        <h3 style="font-size: 1.4rem; font-weight: 900; margin: 0 0 0.55rem; color: #fca5a5;">
          Cuenta Suspendida
        </h3>
        <p style="font-size: 0.88rem; color: #cbd5e1; line-height: 1.5; margin: 0 0 1.25rem;">
          Esta cuenta ha sido bloqueada temporalmente por seguridad ante actividad inorgánica o sospechosa.
        </p>
        <div style="background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 10px; padding: 0.85rem 1rem; margin-bottom: 1.45rem; text-align: left;">
          <div style="font-size: 0.7rem; color: #fca5a5; text-transform: uppercase; font-weight: 800; letter-spacing: 0.05em; margin-bottom: 4px;">Motivo registrado</div>
          <div id="pandaBlockedReasonText" style="font-size: 0.88rem; font-weight: 700; color: #fff; word-break: break-word;">${escapeBlockedHtml(cleanReason)}</div>
        </div>
        <button id="btnPandaBlockedOk" type="button" style="width: 100%; padding: 0.85rem; background: linear-gradient(135deg, #ef4444, #dc2626); border: none; border-radius: 8px; color: #fff; font-weight: 900; cursor: pointer; font-size: 0.92rem;">
          Entendido
        </button>
      </div>
    `;
    document.body.appendChild(modal);

    const okBtn = modal.querySelector('#btnPandaBlockedOk');
    const closeAction = function () {
      modal.remove();
      if (redirectOnClose) {
        window.location.href = getPortalRedirectHref();
      }
    };
    if (okBtn) okBtn.onclick = closeAction;
  };

  window.pandaHandleAccountBlocked = function (motivo) {
    const cleanReason = String(motivo || '').trim() || 'Actividad inorgánica / sospechosa';
    try { rawRemoveItem.call(localStorage, TOKEN_KEY); } catch (_) {}
    try { rawRemoveItem.call(localStorage, DIRTY_KEY); } catch (_) {}
    try { rawRemoveItem.call(localStorage, LAST_ACTIVITY_KEY); } catch (_) {}
    try {
      const cur = readSessionSafe();
      if (cur && typeof cur === 'object') {
        cur.isLoggedIn = false;
        delete cur.token;
        cur.esta_bloqueado = true;
        cur.motivo_bloqueo = cleanReason;
        window.__PANDA_APPLYING_BACKEND_SYNC__ = true;
        try {
          rawSetItem.call(localStorage, SESSION_KEY, JSON.stringify(cur));
        } finally {
          window.__PANDA_APPLYING_BACKEND_SYNC__ = false;
        }
      }
    } catch (_) {}
    lastTracked = null;
    lastQueuedSig = '';
    try {
      window.dispatchEvent(new CustomEvent('panda:account-blocked', { detail: { motivo: cleanReason } }));
    } catch (_) {}
    window.pandaShowAccountBlockedModal(cleanReason, true);
  };

  // Cola estrictamente secuencial (FIFO) para sincronización de apuestas y premios:
  // garantiza que la apuesta (-bet) siempre se procese en Neon ANTES que el premio (+win).
  window.pandaSyncBalanceToBackend = function (stateObj) {
    const s = stateObj || readSessionSafe();
    if (!s || !s.username || s.isLoggedIn === false) return Promise.resolve(null);

    const cleanUser = String(s.username).trim();
    if (!cleanUser || cleanUser.includes('@')) return Promise.resolve(null);

    if (!window.pandaGetAuthToken()) {
      window.pandaLogoutSession('Inicia sesión para guardar tu progreso.', true);
      return Promise.resolve(null);
    }
    if (checkIdleExpiredNow()) {
      return Promise.resolve(null);
    }

    const payload = {
      username: cleanUser,
      balance_diamantes: Math.max(0, Math.round(Number(s.balance) || 0)),
      balance_bono_diamantes: Math.max(0, Math.round(Number(s.bonusBalance) || 0)),
      vip_xp: Math.max(0, Math.round(Number(s.xp) || 0)),
      vip_level: s.vipLevel || 'Panda Bronce',
      email: s.email || '',
      phone: s.phone || '',
      source: s.source || window.location.pathname || ''
    };

    const sig = `${cleanUser.toLowerCase()}|${payload.balance_diamantes}|${payload.balance_bono_diamantes}|${payload.vip_xp}|${payload.vip_level}`;
    if (activeSyncCount > 0 && sig === lastQueuedSig) {
      return syncQueueChain;
    }
    lastQueuedSig = sig;

    const syncTs = Date.now();
    try {
      rawSetItem.call(localStorage, DIRTY_KEY, JSON.stringify({
        username: cleanUser,
        balance: payload.balance_diamantes,
        bonusBalance: payload.balance_bono_diamantes,
        xp: payload.vip_xp,
        vipLevel: payload.vip_level,
        email: payload.email,
        phone: payload.phone,
        source: payload.source,
        ts: syncTs
      }));
    } catch (_) {}

    activeSyncCount++;
    syncQueueChain = syncQueueChain
      .catch(function () { return null; })
      .then(async function () {
        const tokenNow = window.pandaGetAuthToken();
        if (!tokenNow) {
          activeSyncCount = Math.max(0, activeSyncCount - 1);
          return null;
        }
        try {
          const res = await fetch(`${apiBase}/user/sync-balance`, {
            method: 'POST',
            headers: window.pandaGetAuthHeaders(),
            body: JSON.stringify(payload),
            keepalive: true
          });
          const data = await res.json().catch(() => null);
          if (res.status === 401) {
            window.pandaHandleUnauthorizedResponse(res, data);
            return data;
          }
          if (res.status === 403) {
            try { rawRemoveItem.call(localStorage, DIRTY_KEY); } catch (_) {}
            if (data && (data.blocked === true || data.code === 'ACCOUNT_BLOCKED')) {
              window.pandaHandleAccountBlocked(data.motivo_bloqueo || data.error);
              return data;
            }
            applyAuthoritativeBalanceCorrection(data);
            return data;
          }
          if (res.ok) {
            window.pandaTouchActivity(false);
            try {
              const curDirty = JSON.parse(localStorage.getItem(DIRTY_KEY) || 'null');
              if (!curDirty || curDirty.ts <= syncTs) {
                rawRemoveItem.call(localStorage, DIRTY_KEY);
              }
            } catch (_) {
              rawRemoveItem.call(localStorage, DIRTY_KEY);
            }
            if (data && data.vip_upgraded === true) {
              applyAuthoritativeBalanceCorrection(data);
            }
            return data || { ok: true };
          }
        } catch (_) {
          // Si falló la red temporalmente, DIRTY_KEY queda intacto para reintentarse en el próximo flush
        } finally {
          activeSyncCount = Math.max(0, activeSyncCount - 1);
        }
        return null;
      });

    return syncQueueChain;
  };

  window.pandaFlushPendingBalanceSync = async function (username) {
    try {
      await syncQueueChain;
    } catch (_) {}
    try {
      const dirty = JSON.parse(localStorage.getItem(DIRTY_KEY) || 'null');
      if (dirty && dirty.username && String(dirty.username).includes('@')) {
        rawRemoveItem.call(localStorage, DIRTY_KEY);
        return;
      }
      if (dirty && dirty.username && (!username || dirty.username.toLowerCase() === String(username).toLowerCase())) {
        if (Date.now() - (dirty.ts || 0) < 10 * 60 * 1000 && window.pandaGetAuthToken()) {
          lastQueuedSig = '';
          await window.pandaSyncBalanceToBackend(dirty);
        } else {
          rawRemoveItem.call(localStorage, DIRTY_KEY);
        }
      }
    } catch (_) {}
  };

  window.pandaFetchAndSyncProfile = async function (currentUserState, onUpdatedCallback) {
    const s = currentUserState || readSessionSafe();
    if (!s || !s.username || s.isLoggedIn === false) return null;
    if (!window.pandaGetAuthToken()) {
      window.pandaLogoutSession('Inicia sesión para sincronizar tu cuenta.', true);
      return null;
    }
    if (checkIdleExpiredNow()) return null;

    await window.pandaFlushPendingBalanceSync(s.username);

    try {
      const res = await fetch(`${apiBase}/user/profile?username=${encodeURIComponent(s.username)}&_t=${Date.now()}`, {
        headers: window.pandaGetAuthHeaders(),
        cache: 'no-store'
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        window.pandaHandleUnauthorizedResponse(res, data);
        return null;
      }
      if (res.status === 403 && data && (data.blocked === true || data.code === 'ACCOUNT_BLOCKED')) {
        window.pandaHandleAccountBlocked(data.motivo_bloqueo || data.error);
        return null;
      }
      if (!res.ok || !data) return null;
      if (data.esta_bloqueado === true) {
        window.pandaHandleAccountBlocked(data.motivo_bloqueo);
        return null;
      }
      if (typeof data.balance_diamantes === 'number') {
        if (data.id) s.id = data.id;
        if (data.username && String(data.username).trim()) {
          s.username = String(data.username).trim();
        }
        s.balance = data.balance_diamantes;
        if (typeof data.balance_bono_diamantes === 'number') {
          s.bonusBalance = data.balance_bono_diamantes;
        }
        if (typeof data.giros_gratis === 'number') {
          s.freeSpins = data.giros_gratis;
        }
        if (typeof data.vip_xp === 'number') {
          s.xp = data.vip_xp;
        }
        if (data.vip_level) {
          s.vipLevel = data.vip_level;
        }
        if (typeof data.cuenta_verificada !== 'undefined') {
          s.cuenta_verificada = Boolean(data.cuenta_verificada);
          s.is_verified = Boolean(data.cuenta_verificada);
        }
        if (typeof data.primer_deposito_realizado !== 'undefined') {
          s.primer_deposito_realizado = Boolean(data.primer_deposito_realizado);
        }
        if (typeof data.tiene_recarga_aprobada !== 'undefined') {
          s.tiene_recarga_aprobada = Boolean(data.tiene_recarga_aprobada);
        }
        if (typeof data.ultimo_cofre_abierto_at !== 'undefined') {
          s.ultimo_cofre_abierto_at = data.ultimo_cofre_abierto_at || null;
          s.lastDailyChestAt = data.ultimo_cofre_abierto_at || null;
        }
        if (typeof data.ultima_ruleta_girada_at !== 'undefined') {
          s.ultima_ruleta_girada_at = data.ultima_ruleta_girada_at || null;
          s.lastRouletteSpinAt = data.ultima_ruleta_girada_at || null;
        }
        if (typeof data.ultimo_bono_semanal_at !== 'undefined') {
          s.ultimo_bono_semanal_at = data.ultimo_bono_semanal_at || null;
          s.weeklyBonusClaimed = Boolean(data.ultimo_bono_semanal_at && (Date.now() - new Date(data.ultimo_bono_semanal_at).getTime() < 7 * 24 * 3600 * 1000));
        } else {
          s.weeklyBonusClaimed = false;
        }
        if (typeof data.weekly_wagered_diamantes === 'number') {
          s.weeklySpent = data.weekly_wagered_diamantes;
        }
        if (data.email) s.email = data.email;
        if (data.phone) s.phone = data.phone;
        if (data.full_name) s.fullName = data.full_name;
        if (data.country) s.country = data.country;
        if (data.birth_date) s.birthDate = data.birth_date;
        if (data.avatar_icon) s.avatarIcon = data.avatar_icon;
        if (data.default_tron_address) s.defaultTronAddress = data.default_tron_address;
        if (data.exchange_name) s.exchangeName = data.exchange_name;
        if (data.security_question) s.securityQuestion = data.security_question;

        window.__PANDA_APPLYING_BACKEND_SYNC__ = true;
        try {
          rawSetItem.call(localStorage, SESSION_KEY, JSON.stringify(s));
          lastTracked = {
            username: String(s.username).toLowerCase(),
            balance: Number(s.balance || 0),
            bonusBalance: Number(s.bonusBalance || 0),
            xp: Number(s.xp || 0)
          };
        } finally {
          window.__PANDA_APPLYING_BACKEND_SYNC__ = false;
        }

        if (typeof onUpdatedCallback === 'function') {
          onUpdatedCallback(s, data);
        }
        return data;
      }
    } catch (_) {}
    return null;
  };

  // Interceptar localStorage.setItem para encolar cambios de saldo en juegos/dashboard
  Storage.prototype.setItem = function (key, value) {
    rawSetItem.call(this, key, value);
    if (this === localStorage && key === SESSION_KEY && !window.__PANDA_APPLYING_BACKEND_SYNC__) {
      try {
        const parsed = JSON.parse(value);
        if (parsed && parsed.username && parsed.isLoggedIn !== false) {
          const cleanParsedUser = String(parsed.username).trim();
          if (cleanParsedUser.includes('@')) return;
          const uname = cleanParsedUser.toLowerCase();
          const newBal = Number(parsed.balance || 0);
          const newBonus = Number(parsed.bonusBalance || 0);
          const newXp = Number(parsed.xp || 0);
          if (lastTracked && lastTracked.username === uname) {
            if (newBal !== lastTracked.balance || newBonus !== lastTracked.bonusBalance || newXp !== lastTracked.xp) {
              lastTracked = { username: uname, balance: newBal, bonusBalance: newBonus, xp: newXp };
              window.pandaSyncBalanceToBackend(parsed);
            }
          } else {
            lastTracked = { username: uname, balance: newBal, bonusBalance: newBonus, xp: newXp };
          }
        } else if (parsed && parsed.isLoggedIn === false) {
          lastTracked = null;
        }
      } catch (_) {}
    }
  };

  // Si el jugador sale de un juego mientras hay un sync-balance en vuelo,
  // esperar hasta 1.8s a que termine antes de navegar al Dashboard para nunca perder ganancias.
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!anchor) return;
    if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) return;

    const hasDirty = Boolean(localStorage.getItem(DIRTY_KEY));
    if (activeSyncCount > 0 || (window.location.pathname.includes('/juegos/') && hasDirty)) {
      e.preventDefault();
      const dest = anchor.href;
      Promise.race([
        window.pandaFlushPendingBalanceSync(),
        new Promise(function (resolve) { setTimeout(resolve, 1800); })
      ]).finally(function () {
        window.location.href = dest;
      });
    }
  }, false);

  // ===========================================================================
  // RUTAS LIMPIAS PROFESIONALES (Clean URLs / Pretty URLs)
  // ===========================================================================
  try {
    if (window.location.protocol.startsWith('http')) {
      const path = window.location.pathname;
      if (path.endsWith('.html')) {
        let clean = path
          .replace(/\/juegos\/([a-z0-9_-]+)\/jugar_\1\.html$/i, '/juegos/$1')
          .replace(/\/juegos\/([a-z0-9_-]+)\/[^/]+\.html$/i, '/juegos/$1')
          .replace(/_directo\.html$/i, '')
          .replace(/\.html$/i, '');

        if (clean.endsWith('/index')) {
          clean = clean.replace(/\/index$/i, '') || '/';
        }

        const newUrl = clean + window.location.search + window.location.hash;
        window.history.replaceState(null, '', newUrl);
      }
    }
  } catch (_) {}

  // ===========================================================================
  // INTERCEPTOR Y ALERTA VISUAL DE SALDO INSUFICIENTE EN TODOS LOS JUEGOS
  // ===========================================================================
  function getRecargarLink() {
    return window.location.pathname.includes('/juegos/') ? '../../recargar.html' : '/recargar';
  }

  window.showInsufficientBalanceAlert = function (bet, balance) {
    let existing = document.getElementById('pandaInsufficientModal');
    if (existing) existing.remove();

    const recargarHref = getRecargarLink();
    const modal = document.createElement('div');
    modal.id = 'pandaInsufficientModal';
    modal.style.cssText = `
      position: fixed; inset: 0; z-index: 999999;
      background: rgba(5, 10, 20, 0.85); backdrop-filter: blur(8px);
      display: flex; align-items: center; justify-content: center;
      padding: 1rem; animation: pandaModalFadeIn 0.2s ease-out;
    `;

    modal.innerHTML = `
      <style>
        @keyframes pandaModalFadeIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }
      </style>
      <div style="background: linear-gradient(135deg, #131c31 0%, #0c1222 100%); border: 1px solid rgba(255, 51, 102, 0.5); box-shadow: 0 25px 60px rgba(0,0,0,0.9), 0 0 35px rgba(255, 51, 102, 0.2); border-radius: 16px; padding: 2rem 1.75rem; max-width: 440px; width: 100%; text-align: center; color: #fff; font-family: system-ui, -apple-system, sans-serif; position: relative;">
        <div style="width: 64px; height: 64px; margin: 0 auto 1rem; border-radius: 50%; background: rgba(255, 51, 102, 0.15); border: 2px solid #ff3366; display: flex; align-items: center; justify-content: center; font-size: 2.2rem;">
          ⚠️
        </div>
        <h3 style="font-size: 1.4rem; font-weight: 900; margin: 0 0 0.5rem; color: #ff3366; letter-spacing: -0.3px;">
          Saldo Insuficiente
        </h3>
        <p style="font-size: 0.88rem; color: #94a3b8; line-height: 1.5; margin: 0 0 1.35rem;">
          No tienes suficientes diamantes para realizar esta apuesta. Por favor recarga para continuar disfrutando los juegos de Panda Cash.
        </p>

        <div style="background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 0.9rem; margin-bottom: 1.5rem; display: flex; justify-content: space-around; text-align: center;">
          <div>
            <div style="font-size: 0.72rem; color: #64748b; text-transform: uppercase; font-weight: 700;">Tu Saldo Actual</div>
            <div style="font-size: 1.25rem; font-weight: 900; color: #ffb700; margin-top: 2px;">${Number(balance || 0).toLocaleString('en-US')} 💎</div>
          </div>
          <div style="width: 1px; background: rgba(255,255,255,0.08);"></div>
          <div>
            <div style="font-size: 0.72rem; color: #64748b; text-transform: uppercase; font-weight: 700;">Apuesta Requerida</div>
            <div style="font-size: 1.25rem; font-weight: 900; color: #ff3366; margin-top: 2px;">${Number(bet || 0).toLocaleString('en-US')} 💎</div>
          </div>
        </div>

        <div style="display: flex; gap: 0.75rem;">
          <button id="btnPandaModalClose" type="button" style="flex: 1; padding: 0.85rem; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #e2e8f0; font-weight: 700; cursor: pointer; font-size: 0.86rem; transition: background 0.15s;">
            Cerrar
          </button>
          <a href="${recargarHref}" style="flex: 1.4; padding: 0.85rem; background: linear-gradient(135deg, #00e701, #00b001); border: none; border-radius: 8px; color: #000; font-weight: 900; text-decoration: none; display: flex; align-items: center; justify-content: center; gap: 0.4rem; font-size: 0.86rem; box-shadow: 0 4px 15px rgba(0, 231, 1, 0.4);">
            💎 Recargar Saldo
          </a>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeBtn = modal.querySelector('#btnPandaModalClose');
    if (closeBtn) {
      closeBtn.onclick = function () { modal.remove(); };
    }
    modal.onclick = function (e) {
      if (e.target === modal) modal.remove();
    };
  };

  // Interceptar clicks de apuesta en fase de captura para todos los juegos
  document.addEventListener('click', function (e) {
    const playBtn = e.target.closest('#btnSpinSlots, #btnDropBall, #btnRocketAction, #btnMinesAction, #btnDoorsAction, #btnFlappyAction, #btnSlitherAction, #btnToggleAutoDrop, #btnToggleAuto');
    if (!playBtn) return;

    if (
      playBtn.classList.contains('btn-cashout') ||
      playBtn.classList.contains('btn-bet-cancel') ||
      playBtn.classList.contains('cashout') ||
      playBtn.dataset.mode === 'cashout' ||
      playBtn.dataset.mode === 'cancel'
    ) {
      return;
    }

    if (!window.pandaHasValidSession()) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      window.pandaLogoutSession('Inicia sesión para jugar y guardar tus ganancias.', true);
      return;
    }

    const betInput = document.getElementById('betAmountInput');
    const bet = betInput ? parseFloat(betInput.value) || 0 : 0;

    let balance = 0;
    try {
      const rawSess = localStorage.getItem('panda_user_session');
      if (rawSess) {
        const sess = JSON.parse(rawSess);
        balance = typeof sess.balance === 'number' ? sess.balance : 0;
      } else {
        const balText = document.getElementById('topBalanceDiamonds')?.textContent || '';
        const parsedBal = parseFloat(balText.replace(/[^0-9.]/g, ''));
        if (!isNaN(parsedBal)) balance = parsedBal;
      }
    } catch (_) {}

    if (bet > balance) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      window.showInsufficientBalanceAlert(bet, balance);
    }
  }, true);
})();
