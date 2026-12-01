/**
 * Script Cliente Principal (/public/js/main.js) - FASE 1 + FASE 2
 * - Selector de tema neón personalizable (Cían, Verde Neón, Violeta y Oro VIP).
 * - Modal y buscador del Rastreador Exprés de Pedidos (#GR-XXXX) sin iniciar sesión.
 * - Selección interactiva de paquetes, Modalidad Dual (Mi Cuenta / Código de Regalo) y cálculo de descuento GP en producto.ejs.
 * - GamerWheel (Ruleta Diaria GP) con animación de giro y actualización en vivo de GamerPoints y Barra VIP.
 * - Acciones del Panel Admin: Copiar ID Jugador y Visor de Comprobantes con Zoom / Lupa.
 */

(function () {
  const NEON_STORAGE_KEY = 'gamerecharges_neon_theme';
  const SID_STORAGE_KEY = 'gamerecharges_iframe_sid';
  const VALID_THEMES = ['cyan', 'green', 'violet', 'gold'];

  // Sincronización de Sesión para Iframes Cross-Origin (AI Studio Preview)
  function syncIframeSessionToken() {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('__logout') === '1') {
        try { sessionStorage.removeItem(SID_STORAGE_KEY); } catch (e) {}
        try { localStorage.removeItem(SID_STORAGE_KEY); } catch (e) {}
        window.__GR_SID__ = '';
        url.searchParams.delete('__logout');
        url.searchParams.delete('__sid');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        return '';
      }

      const urlSid = url.searchParams.get('__sid') || '';
      const serverSid = typeof window.__GR_SID__ === 'string' && window.__GR_SID__ ? window.__GR_SID__ : '';
      let storedSid = '';
      try { storedSid = sessionStorage.getItem(SID_STORAGE_KEY) || ''; } catch (e) {}
      if (!storedSid) {
        try { storedSid = localStorage.getItem(SID_STORAGE_KEY) || ''; } catch (e) {}
      }

      const activeSid = serverSid || urlSid || storedSid || '';

      if (activeSid) {
        try { sessionStorage.setItem(SID_STORAGE_KEY, activeSid); } catch (e) {}
        try { localStorage.setItem(SID_STORAGE_KEY, activeSid); } catch (e) {}
        window.__GR_SID__ = activeSid;
      }

      // Si tenemos token guardado pero la página cargó sin sesión ni __sid en URL, recuperar sesión con __sid
      if (!serverSid && !urlSid && activeSid && window.location.pathname !== '/login') {
        url.searchParams.set('__sid', activeSid);
        window.location.replace(url.pathname + url.search + url.hash);
        return activeSid;
      }

      return activeSid;
    } catch (e) {
      return window.__GR_SID__ || '';
    }
  }

  const activeSidToken = syncIframeSessionToken();

  // Interceptar fetch() para adjuntar X-Session-Token automáticamente en llamadas AJAX (ej. /ruleta/girar)
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        const sid =
          window.__GR_SID__ ||
          sessionStorage.getItem(SID_STORAGE_KEY) ||
          localStorage.getItem(SID_STORAGE_KEY) ||
          '';
        if (sid) {
          init = init || {};
          const headers = new Headers(init.headers || {});
          if (!headers.has('X-Session-Token')) {
            headers.set('X-Session-Token', sid);
          }
          init.headers = headers;
        }
      } catch (e) {}
      return origFetch(input, init);
    };
  }

  function applyNeonTheme(theme) {
    const chosen = VALID_THEMES.includes(theme) ? theme : 'cyan';
    document.documentElement.setAttribute('data-neon', chosen);
    try {
      localStorage.setItem(NEON_STORAGE_KEY, chosen);
    } catch (e) {}
    document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-theme-btn') === chosen;
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      if (isMatch) {
        btn.classList.add('ring-2', 'ring-white');
      } else {
        btn.classList.remove('ring-2', 'ring-white');
      }
    });
  }

  try {
    const savedTheme = localStorage.getItem(NEON_STORAGE_KEY);
    if (savedTheme && VALID_THEMES.includes(savedTheme)) {
      document.documentElement.setAttribute('data-neon', savedTheme);
    }
  } catch (e) {}

  function formatBsClient(num) {
    return (Number(num) || 0).toFixed(2).replace('.', ',');
  }

  // Idea 10: Soporte Multi-Idioma (Español, Inglés, Portugués, Alemán)
  const LANG_STORAGE_KEY = 'gr_lang';
  const VALID_LANGS = ['es', 'en', 'pt', 'de'];
  const LANG_META = {
    es: { flag: '🇪🇸', code: 'ES', name: 'Español' },
    en: { flag: '🇺🇸', code: 'EN', name: 'English' },
    pt: { flag: '🇧🇷', code: 'PT', name: 'Português' },
    de: { flag: '🇩🇪', code: 'DE', name: 'Deutsch' },
  };

  const TRANSLATIONS = {
    es: {
      nav_credits: '💳 Créditos',
      nav_cart: 'Carrito',
      nav_wheel: '🎡 Ruleta',
      nav_status: 'Estado',
      nav_track: 'Rastrear',
      nav_login: 'Ingresar',
      nav_logout: 'Salir',
      nav_admin: 'Admin',
      hero_badge: 'TIENDA GAMER OFICIAL BOLIVIA',
      hero_title: 'Recargas de Juegos, Streaming y Presencia Digital',
      hero_sub: 'Paga fácil con QR Yape Bolivia o Créditos de la plataforma. Acumula GamerPoints (GP) en cada compra.',
      btn_recharge_now: '⚡ Recargar Ahora',
      btn_spin_wheel: '🎡 Girar Ruleta Diaria',
      cat_all: '🎮 Todos los Productos',
      cat_games: '🕹️ Juegos',
      cat_giftcards: '🎁 Gift Cards',
      cat_streaming: '📺 Streaming',
      cat_services: '🌐 Servicios Web',
      btn_buy: '🛒 Comprar',
      btn_quote: '💬 Cotizar',
      status_badge_live: 'Monitoreo de Servidores en Tiempo Real · Bolivia',
      status_title_main: 'Estado de los Servidores de Recargas',
      status_subtitle: 'Consulta la disponibilidad operativa, tiempo de entrega estimado y latencia de conexión directa de cada juego y plataforma de streaming.',
      status_operational_label: 'de Servicios Operativos',
      status_systems_running: 'sistemas funcionando con entrega automática inmediata',
      status_delivery_time_label: 'Tiempo Promedio de Entrega',
      status_super_fast: 'Entrega ultra-rápida',
      status_last_check_label: 'Última Verificación',
      status_auto_ping: 'Ping de red activo',
    },
    en: {
      nav_credits: '💳 Credits',
      nav_cart: 'Cart',
      nav_wheel: '🎡 Lucky Wheel',
      nav_status: 'Status',
      nav_track: 'Track',
      nav_login: 'Sign In',
      nav_logout: 'Sign Out',
      nav_admin: 'Admin',
      hero_badge: 'OFFICIAL GAMER STORE BOLIVIA',
      hero_title: 'Game Recharges, Streaming & Web Services',
      hero_sub: 'Easy payment with QR Yape Bolivia or platform Credits. Earn GamerPoints (GP) on every purchase.',
      btn_recharge_now: '⚡ Recharge Now',
      btn_spin_wheel: '🎡 Spin Daily Wheel',
      cat_all: '🎮 All Products',
      cat_games: '🕹️ Games',
      cat_giftcards: '🎁 Gift Cards',
      cat_streaming: '📺 Streaming',
      cat_services: '🌐 Web Services',
      btn_buy: '🛒 Buy',
      btn_quote: '💬 Get Quote',
      status_badge_live: 'Real-Time Server Monitoring · Bolivia',
      status_title_main: 'Game Recharge Server Status',
      status_subtitle: 'Check operational availability, estimated delivery time, and direct latency for each game and streaming platform.',
      status_operational_label: 'of Services Operational',
      status_systems_running: 'systems running with instant automatic delivery',
      status_delivery_time_label: 'Average Delivery Time',
      status_super_fast: 'Ultra-fast delivery',
      status_last_check_label: 'Last Verification',
      status_auto_ping: 'Active network ping',
    },
    pt: {
      nav_credits: '💳 Créditos',
      nav_cart: 'Carrinho',
      nav_wheel: '🎡 Roleta',
      nav_status: 'Status',
      nav_track: 'Rastrear',
      nav_login: 'Entrar',
      nav_logout: 'Sair',
      nav_admin: 'Admin',
      hero_badge: 'LOJA GAMER OFICIAL BOLÍVIA',
      hero_title: 'Recargas de Jogos, Streaming & Presença Digital',
      hero_sub: 'Pague fácil com QR Yape Bolívia ou Créditos da plataforma. Acumule GamerPoints (GP) em cada compra.',
      btn_recharge_now: '⚡ Recarregar Agora',
      btn_spin_wheel: '🎡 Girar Roleta Diária',
      cat_all: '🎮 Todos os Produtos',
      cat_games: '🕹️ Jogos',
      cat_giftcards: '🎁 Gift Cards',
      cat_streaming: '📺 Streaming',
      cat_services: '🌐 Serviços Web',
      btn_buy: '🛒 Comprar',
      btn_quote: '💬 Cotar',
      status_badge_live: 'Monitoramento de Servidores em Tempo Real · Bolívia',
      status_title_main: 'Status dos Servidores de Recargas',
      status_subtitle: 'Consulte a disponibilidade operacional, tempo estimado de entrega e latência de cada jogo e plataforma.',
      status_operational_label: 'de Serviços Operacionais',
      status_systems_running: 'sistemas operando com entrega automática imediata',
      status_delivery_time_label: 'Tempo Médio de Entrega',
      status_super_fast: 'Entrega ultra-rápida',
      status_last_check_label: 'Última Verificação',
      status_auto_ping: 'Ping de rede activo',
    },
    de: {
      nav_credits: '💳 Guthaben',
      nav_cart: 'Warenkorb',
      nav_wheel: '🎡 Glücksrad',
      nav_status: 'Serverstatus',
      nav_track: 'Verfolgen',
      nav_login: 'Anmelden',
      nav_logout: 'Abmelden',
      nav_admin: 'Admin',
      hero_badge: 'OFFIZIELLER GAMER STORE BOLIVIEN',
      hero_title: 'Gaming-Aufladungen, Streaming & Digitale Präsenz',
      hero_sub: 'Einfach bezahlen mit QR Yape Bolivien oder Plattform-Guthaben. Sammeln Sie GamerPoints (GP) bei jedem Kauf.',
      btn_recharge_now: '⚡ Jetzt aufladen',
      btn_spin_wheel: '🎡 Glücksrad drehen',
      cat_all: '🎮 Alle Produkte',
      cat_games: '🕹️ Spiele',
      cat_giftcards: '🎁 Geschenkkarten',
      cat_streaming: '📺 Streaming',
      cat_services: '🌐 Webdienste',
      btn_buy: '🛒 Kaufen',
      btn_quote: '💬 Anfragen',
      status_badge_live: 'Echtzeit-Serverüberwachung · Bolivien',
      status_title_main: 'Status der Aufladeserver',
      status_subtitle: 'Prüfen Sie Verfügbarkeit, geschätzte Lieferzeit und Latenz für alle Spiele und Streaming-Dienste.',
      status_operational_label: 'der Dienste betriebsbereit',
      status_systems_running: 'Systeme mit sofortiger automatischer Auslieferung aktiv',
      status_delivery_time_label: 'Durchschnittliche Lieferzeit',
      status_super_fast: 'Ultraschnelle Lieferung',
      status_last_check_label: 'Letzte Überprüfung',
      status_auto_ping: 'Aktiver Netzwerk-Ping',
    },
  };

  window.switchLanguage = function (lang) {
    const active = VALID_LANGS.includes(lang) ? lang : 'es';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, active);
    } catch (e) {}

    document.documentElement.setAttribute('lang', active);
    const meta = LANG_META[active] || LANG_META.es;

    const flagEl = document.getElementById('current-lang-flag');
    const codeEl = document.getElementById('current-lang-code');
    if (flagEl) flagEl.textContent = meta.flag;
    if (codeEl) codeEl.textContent = meta.code;

    const dict = TRANSLATIONS[active] || TRANSLATIONS.es;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (dict[key]) {
        el.textContent = dict[key];
      }
    });

    const langDropdown = document.getElementById('lang-dropdown');
    if (langDropdown) langDropdown.classList.add('hidden');
  };

  document.addEventListener('DOMContentLoaded', () => {
    const initialTheme = document.documentElement.getAttribute('data-neon') || 'cyan';
    applyNeonTheme(initialTheme);

    const initialLang = localStorage.getItem(LANG_STORAGE_KEY) || 'es';
    window.switchLanguage(initialLang);

    // Event listener para abrir y cerrar el dropdown de idiomas
    const langBtn = document.getElementById('lang-menu-btn');
    const langDropdown = document.getElementById('lang-dropdown');
    if (langBtn && langDropdown) {
      langBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        langDropdown.classList.toggle('hidden');
      });
      document.addEventListener('click', (e) => {
        if (!langDropdown.contains(e.target) && e.target !== langBtn) {
          langDropdown.classList.add('hidden');
        }
      });
    }

    // Propagar __sid en enlaces internos y formularios para que el iframe nunca pierda la sesión
    const sid = activeSidToken || window.__GR_SID__ || '';
    if (sid) {
      document.querySelectorAll('a[href^="/"]').forEach((link) => {
        const rawHref = link.getAttribute('href') || '';
        if (rawHref.startsWith('/logout')) {
          link.addEventListener('click', () => {
            try { sessionStorage.removeItem(SID_STORAGE_KEY); } catch (e) {}
            try { localStorage.removeItem(SID_STORAGE_KEY); } catch (e) {}
          });
          return;
        }
        if (!rawHref.includes('__sid=')) {
          const [pathAndQuery, hash] = rawHref.split('#');
          const sep = pathAndQuery.includes('?') ? '&' : '?';
          link.setAttribute(
            'href',
            `${pathAndQuery}${sep}__sid=${encodeURIComponent(sid)}${hash ? '#' + hash : ''}`
          );
        }
      });

      document.querySelectorAll('form').forEach((form) => {
        if (!form.querySelector('input[name="__sid"]')) {
          const hidden = document.createElement('input');
          hidden.type = 'hidden';
          hidden.name = '__sid';
          hidden.value = sid;
          form.appendChild(hidden);
        }
        const action = form.getAttribute('action') || '';
        if (action.startsWith('/') && !action.includes('__sid=')) {
          const [pathAndQuery, hash] = action.split('#');
          const sep = pathAndQuery.includes('?') ? '&' : '?';
          form.setAttribute(
            'action',
            `${pathAndQuery}${sep}__sid=${encodeURIComponent(sid)}${hash ? '#' + hash : ''}`
          );
        }
      });
    }

    // 1. Selector de Tema Neón
    const neonToggleBtn = document.getElementById('neon-Menu-Btn');
    const neonDropdown = document.getElementById('neon-Dropdown');

    if (neonToggleBtn && neonDropdown) {
      neonToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        neonDropdown.classList.toggle('hidden');
      });

      document.addEventListener('click', (e) => {
        if (!neonDropdown.contains(e.target) && e.target !== neonToggleBtn) {
          neonDropdown.classList.add('hidden');
        }
      });
    }

    document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.getAttribute('data-theme-btn');
        applyNeonTheme(theme);
        if (neonDropdown) neonDropdown.classList.add('hidden');
      });
    });

    // 2. Modal Rastreador Exprés de Pedidos (#GR-XXXX)
    const trackerModal = document.getElementById('tracker-modal');
    const openTrackerBtns = document.querySelectorAll('[data-open-tracker]');
    const closeTrackerBtns = document.querySelectorAll('[data-close-tracker]');
    const trackerForm = document.getElementById('express-tracker-form');
    const trackerInput = document.getElementById('express-tracker-input');
    const trackerResult = document.getElementById('express-tracker-result');

    openTrackerBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (trackerModal) {
          trackerModal.classList.remove('hidden');
          trackerModal.classList.add('flex');
          if (trackerInput) trackerInput.focus();
        }
      });
    });

    closeTrackerBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (trackerModal) {
          trackerModal.classList.add('hidden');
          trackerModal.classList.remove('flex');
        }
      });
    });

    if (trackerModal) {
      trackerModal.addEventListener('click', (e) => {
        if (e.target === trackerModal) {
          trackerModal.classList.add('hidden');
          trackerModal.classList.remove('flex');
        }
      });
    }

    if (trackerForm && trackerInput && trackerResult) {
      trackerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = trackerInput.value.trim();
        if (!code) return;

        trackerResult.innerHTML =
          '<div class="p-4 rounded-xl bg-[#141922] border border-white/10 text-sm text-gray-300">Buscando pedido...</div>';

        try {
          const clean = encodeURIComponent(code.replace(/^#/, ''));
          const response = await fetch(`/api/track/${clean}`);
          const data = await response.json();

          if (!response.ok || !data.found) {
            trackerResult.innerHTML = `
              <div class="p-4 rounded-xl bg-[#141922] border border-amber-500/30 text-sm">
                <p class="font-semibold text-amber-400 mb-1">Sin registros para ${code.toUpperCase()}</p>
                <p class="text-gray-400 text-xs">${
                  data.message ||
                  'No se encontró ningún pedido con ese código. Verifica que incluya el formato #GR-XXXX.'
                }</p>
              </div>
            `;
            return;
          }

          const o = data.order;
          const badgeClass =
            o.rawStatus === 'entregado'
              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
              : 'bg-amber-500/15 text-amber-300 border-amber-500/30';

          trackerResult.innerHTML = `
            <div class="p-4 rounded-xl bg-[#141922] border border-white/10 space-y-2 text-sm">
              <div class="flex items-center justify-between">
                <span class="font-display font-bold text-white">${o.code}</span>
                <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeClass}">
                  ${o.status}
                </span>
              </div>
              <div class="text-xs text-gray-300 space-y-1 pt-1 border-t border-white/10">
                <p><span class="text-gray-500">Juego:</span> ${o.gameName}</p>
                <p><span class="text-gray-500">Paquete:</span> ${o.packageName}</p>
                <p><span class="text-gray-500">Monto:</span> ${formatBsClient(o.amountBs)} Bs</p>
                ${
                  o.giftCodeGenerated
                    ? `<p><span class="text-gray-500">Código Regalo:</span> <strong class="text-amber-400 font-display">${o.giftCodeGenerated}</strong></p>`
                    : ''
                }
              </div>
            </div>
          `;
        } catch (err) {
          trackerResult.innerHTML = `
            <div class="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              No se pudo consultar el estado del pedido en este momento.
            </div>
          `;
        }
      });
    }

    // 3. Selección de Paquetes, Modalidad Dual y Descuento GP en producto.ejs
    const packageCards = document.querySelectorAll('[data-package-card]');
    const summaryName = document.getElementById('summary-pkg-name');
    const summaryPrice = document.getElementById('summary-pkg-price');
    const summaryCredits = document.getElementById('summary-pkg-credits');
    const summaryGp = document.getElementById('summary-pkg-gp');
    const formPackageId = document.getElementById('form-package-id');
    const gpCheckbox = document.getElementById('checkbox-gp-discount');

    let currentRawPriceBs = packageCards.length > 0
      ? Number(packageCards[0].getAttribute('data-pkg-raw-price') || 0)
      : 0;

    function updateDisplayedTotal() {
      if (!summaryPrice) return;
      const availableDiscount = gpCheckbox
        ? Number(gpCheckbox.getAttribute('data-available-discount') || 0)
        : 0;
      const applyDiscount = gpCheckbox && gpCheckbox.checked;
      const applicableDiscount = applyDiscount
        ? Math.min(Math.floor(currentRawPriceBs), availableDiscount)
        : 0;
      const finalPrice = Math.max(0, currentRawPriceBs - applicableDiscount);
      summaryPrice.textContent = `${formatBsClient(finalPrice)} Bs`;

      const binanceUsdDisplay = document.getElementById('binance-equiv-usd-display');
      if (binanceUsdDisplay) {
        const rate = Number(window.USD_EXCHANGE_RATE) || 12.11;
        const usdVal = (finalPrice / rate).toFixed(2);
        binanceUsdDisplay.textContent = `$${usdVal} USDT ($${usdVal} USD)`;
      }
    }

    function extractPlanDurationClient(pkgName) {
      const lower = String(pkgName || '').toLowerCase();
      if (/\b2\s*a[ñn]os\b|24\s*meses|bianual/i.test(lower)) return '2 Años (24 meses)';
      if (/\b1\s*a[ñn]o\b|\banual\b|12\s*meses|365\s*d/i.test(lower)) return '1 Año (12 meses)';
      if (/\b6\s*meses\b|semestral|180\s*d/i.test(lower)) return '6 Meses';
      if (/\b3\s*meses\b|trimestral|90\s*d/i.test(lower)) return '3 Meses';
      if (/\b2\s*meses\b|60\s*d/i.test(lower)) return '2 Meses';
      if (/\b1\s*mes\b|mensual|30\s*d[ií]as/i.test(lower)) return '1 Mes (30 días)';
      if (/semanal|7\s*d[ií]as/i.test(lower)) return '7 Días (Semanal)';
      if (/permanente|vitalicia|de por vida|lifetime/i.test(lower)) return 'Licencia Permanente';
      return 'Entrega directa';
    }

    function updateOnDemandWhatsappLink(pkgName, rawPriceBs) {
      const waBtn = document.getElementById('btn-on-demand-whatsapp');
      const waPreview = document.getElementById('on-demand-wa-preview');
      if (!waBtn) return;

      const productName = waBtn.getAttribute('data-product-name') || 'Producto';
      const phone = (waBtn.getAttribute('data-wa-phone') || '59174652185').replace(/\D/g, '');
      const duration = extractPlanDurationClient(pkgName);
      let planDetail = String(pkgName || '').trim();
      const hasExplicitDuration = /\b(anual|mensual|semestral|trimestral|semanal|permanente|vitalicia|\d+\s*(mes|meses|a[ñn]o|a[ñn]os|d[ií]as))\b/i.test(planDetail);
      if (planDetail && !hasExplicitDuration && duration && duration !== 'Entrega directa') {
        planDetail = `${planDetail} (${duration})`;
      }
      const priceDisplay = Number(rawPriceBs || 0) > 0 ? `${formatBsClient(rawPriceBs)} Bs` : 'precio vigente';
      const msg = `Hola GAMERECHARGES, quiero pedir ${productName}${planDetail ? ' - ' + planDetail : ''} con precio de ${priceDisplay}. ¿Me pasas el QR para pagar por favor?`;

      waBtn.setAttribute('href', `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`);
      if (waPreview) {
        waPreview.textContent = `"${msg}"`;
      }
    }

    if (packageCards.length > 0) {
      packageCards.forEach((card) => {
        card.addEventListener('click', () => {
          packageCards.forEach((c) => c.classList.remove('selected'));
          card.classList.add('selected');

          const pkgId = card.getAttribute('data-pkg-id') || '';
          const name = card.getAttribute('data-pkg-name') || '';
          const rawPrice = Number(card.getAttribute('data-pkg-raw-price') || 0);
          const priceStr = card.getAttribute('data-pkg-price') || '0,00';
          const gp = Number(card.getAttribute('data-pkg-gp') || 0);

          currentRawPriceBs = rawPrice;
          if (formPackageId) formPackageId.value = pkgId;
          if (summaryName) summaryName.textContent = name;
          if (summaryCredits) summaryCredits.textContent = `${priceStr} Créditos (Bs)`;
          if (summaryGp) summaryGp.textContent = `+${gp.toLocaleString('es-BO')} GP`;
          updateDisplayedTotal();
          updateOnDemandWhatsappLink(name, rawPrice);
        });
      });
    }

    if (gpCheckbox) {
      gpCheckbox.addEventListener('change', updateDisplayedTotal);
    }

    // Conmutador entre Modalidad A (Recargar a mi cuenta) y Modalidad B (Generar Código para un amigo)
    const modalityBtns = document.querySelectorAll('[data-modality-btn]');
    const formModalityInput = document.getElementById('form-modality-input');
    const formPaymentMethodInput = document.getElementById('form-payment-method-input');
    const fieldAccountPlayer = document.getElementById('field-account-player');
    const fieldGiftRecipient = document.getElementById('field-gift-recipient');
    const inputPlayerId = document.getElementById('input-player-id');
    const paymentMethodBtns = document.querySelectorAll('[data-payment-method-btn]');
    const btnSelectQrPayment = document.getElementById('btn-select-qr-payment');
    const creditsPaymentPanel = document.getElementById('credits-payment-panel');
    const qrPaymentPanel = document.getElementById('qr-payment-panel');
    const binancePaymentPanel = document.getElementById('binance-payment-panel');
    const dualCheckoutSubmitBtn = document.getElementById('dual-checkout-submit-btn');

    function setProductPaymentMethod(method) {
      const cleanMethod = method === 'qr' ? 'qr' : method === 'binance' ? 'binance' : 'credits';
      if (formPaymentMethodInput) formPaymentMethodInput.value = cleanMethod;

      paymentMethodBtns.forEach((btn) => {
        const isMatch = btn.getAttribute('data-payment-method-btn') === cleanMethod;
        btn.classList.remove('border-emerald-400', 'bg-emerald-500/10', 'border-cyan-400', 'bg-cyan-500/10', 'border-amber-400', 'bg-amber-500/10');
        if (isMatch) {
          if (cleanMethod === 'credits') {
            btn.classList.add('border-emerald-400', 'bg-emerald-500/10');
          } else if (cleanMethod === 'binance') {
            btn.classList.add('border-amber-400', 'bg-amber-500/10');
          } else {
            btn.classList.add('border-cyan-400', 'bg-cyan-500/10');
          }
        }
        btn.classList.toggle('border-white/10', !isMatch);
        btn.classList.toggle('bg-[#0d0f12]', !isMatch);
      });

      if (creditsPaymentPanel) {
        creditsPaymentPanel.classList.toggle('hidden', cleanMethod !== 'credits');
      }
      if (qrPaymentPanel) {
        qrPaymentPanel.classList.toggle('hidden', cleanMethod !== 'qr');
      }
      if (binancePaymentPanel) {
        binancePaymentPanel.classList.toggle('hidden', cleanMethod !== 'binance');
      }
      if (dualCheckoutSubmitBtn) {
        if (cleanMethod === 'qr') {
          dualCheckoutSubmitBtn.textContent =
            '📤 Enviar Comprobante Verificado por IA al Admin (#GR)';
        } else if (cleanMethod === 'binance') {
          dualCheckoutSubmitBtn.disabled = false;
          dualCheckoutSubmitBtn.textContent =
            '🪙 Enviar Pago Binance Pay al Admin (#GR)';
        } else {
          dualCheckoutSubmitBtn.disabled = false;
          dualCheckoutSubmitBtn.textContent =
            '⚡ Pagar con Créditos y Completar Pedido #GR';
        }
      }
    }

    paymentMethodBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const method = btn.getAttribute('data-payment-method-btn') || 'credits';
        setProductPaymentMethod(method);
      });
    });

    modalityBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-modality-btn') || 'account';
        if (formModalityInput) formModalityInput.value = mode;

        modalityBtns.forEach((b) => {
          const isActive = b.getAttribute('data-modality-btn') === mode;
          b.classList.toggle('border-cyan-400', isActive);
          b.classList.toggle('bg-cyan-500/10', isActive);
          b.classList.toggle('border-white/10', !isActive);
          b.classList.toggle('bg-[#0d0f12]', !isActive);
        });

        if (mode === 'gift') {
          if (fieldAccountPlayer) fieldAccountPlayer.classList.add('hidden');
          if (fieldGiftRecipient) fieldGiftRecipient.classList.remove('hidden');
          if (inputPlayerId) inputPlayerId.removeAttribute('required');
          // Regla estricta: el modo mediante código de 8 letras es exclusivo con Créditos de la página
          setProductPaymentMethod('credits');
          if (btnSelectQrPayment) btnSelectQrPayment.classList.add('hidden');
        } else {
          if (fieldAccountPlayer) fieldAccountPlayer.classList.remove('hidden');
          if (fieldGiftRecipient) fieldGiftRecipient.classList.add('hidden');
          if (inputPlayerId) inputPlayerId.setAttribute('required', 'required');
          if (btnSelectQrPayment) btnSelectQrPayment.classList.remove('hidden');
        }
      });
    });

    // Botones "Descargar QR" o "Continuar con la compra" -> Mostrar casilla "Subir Comprobante"
    document.querySelectorAll('[data-reveal-receipt-uploader]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-reveal-receipt-uploader') || '';
        const box = targetId ? document.getElementById(targetId) : null;
        if (box) {
          box.classList.remove('hidden');
          setTimeout(() => {
            box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 80);
        }
      });
    });

    // Compresión ligera en cliente para que cualquier captura de celular suba rápido
    function fileToCompressedDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.onload = () => {
          const rawResult = String(reader.result || '');
          const img = new Image();
          img.onerror = () => resolve(rawResult);
          img.onload = () => {
            try {
              const maxDim = 1280;
              let w = img.width;
              let h = img.height;
              if (w > maxDim || h > maxDim) {
                if (w > h) {
                  h = Math.round((h * maxDim) / w);
                  w = maxDim;
                } else {
                  w = Math.round((w * maxDim) / h);
                  h = maxDim;
                }
              }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', 0.86));
            } catch (e) {
              resolve(rawResult);
            }
          };
          img.src = rawResult;
        };
        reader.readAsDataURL(file);
      });
    }

    // Verificación en vivo de Comprobante QR con IA (/api/verify-receipt-ai)
    document.querySelectorAll('[data-ai-receipt-file]').forEach((fileInput) => {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;

        const hiddenId = fileInput.getAttribute('data-target-hidden') || '';
        const statusId = fileInput.getAttribute('data-target-status') || '';
        const previewId = fileInput.getAttribute('data-target-preview') || '';
        const refId = fileInput.getAttribute('data-target-ref') || '';
        const submitId = fileInput.getAttribute('data-target-submit') || '';

        const hiddenEl = hiddenId ? document.getElementById(hiddenId) : null;
        const statusEl = statusId ? document.getElementById(statusId) : null;
        const previewEl = previewId ? document.getElementById(previewId) : null;
        const refEl = refId ? document.getElementById(refId) : null;
        const submitEl = submitId ? document.getElementById(submitId) : null;

        try {
          const dataUrl = await fileToCompressedDataUrl(file);
          if (previewEl) {
            previewEl.classList.remove('hidden');
            const imgTag = previewEl.querySelector('img');
            if (imgTag) imgTag.src = dataUrl;
          }

          if (statusEl) {
            statusEl.classList.remove('hidden');
            statusEl.className =
              'rounded-xl p-3.5 text-xs border bg-cyan-500/10 border-cyan-400/40 text-cyan-200 font-semibold';
            statusEl.textContent =
              '🤖 Analizando comprobante con IA (verificando fecha de hoy y destinatario Hector Zelada Vera)...';
          }

          if (submitEl) {
            submitEl.disabled = true;
          }

          const creditAmountEl = document.getElementById('form-credit-amount');
          const expectedAmountBs = creditAmountEl
            ? Number(creditAmountEl.value || 0)
            : Number(currentRawPriceBs || 0);

          const res = await fetch('/api/verify-receipt-ai', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              imageDataUrl: dataUrl,
              expectedAmountBs,
            }),
          });
          const payload = await res.json();
          const v = payload && payload.verification ? payload.verification : null;

          if (!res.ok || !payload.ok || !v) {
            if (hiddenEl) hiddenEl.value = dataUrl;
            if (submitEl) submitEl.disabled = false;
            if (statusEl) {
              statusEl.className =
                'rounded-xl p-3.5 text-xs border bg-amber-500/15 border-amber-500/40 text-amber-200 font-semibold';
              statusEl.textContent =
                '⚠️ Imagen cargada correctamente. Se enviará directo a Caja y Discord para verificación manual del Administrador.';
            }
            return;
          }

          if (hiddenEl) hiddenEl.value = dataUrl;
          if (refEl && v.detectedReference && !refEl.value) {
            refEl.value = v.detectedReference;
          }
          if (submitEl) submitEl.disabled = false;

          if (v.isValid) {
            if (statusEl) {
              statusEl.className =
                'rounded-xl p-3.5 text-xs border bg-emerald-500/15 border-emerald-500/40 text-emerald-200 space-y-1.5';
              statusEl.innerHTML = `
                <p class="font-display font-bold text-emerald-300">${v.summaryMessage}</p>
                <div class="grid grid-cols-2 gap-1.5 pt-1 text-[11px] text-gray-200">
                  <div><span class="text-gray-400">Fecha:</span> <strong>${v.detectedDateRaw || v.expectedDateDisplay}</strong></div>
                  <div><span class="text-gray-400">Destinatario:</span> <strong class="text-neon">${v.detectedRecipient || 'Hector Zelada Vera'}</strong></div>
                  <div><span class="text-gray-400">Monto leído:</span> <strong>${v.detectedAmountBs ? formatBsClient(v.detectedAmountBs) + ' Bs' : '-'}</strong></div>
                  <div><span class="text-gray-400">Operación:</span> <strong>${v.detectedReference || '-'}</strong></div>
                </div>
                <p class="text-[11px] text-amber-300 pt-1">🛡️ Al enviar, el Administrador recibirá tu comprobante (también por Discord Webhook) para verificarlo por última vez y realizar tu recarga.</p>
              `;
            }
          } else {
            if (statusEl) {
              statusEl.className =
                'rounded-xl p-3.5 text-xs border bg-amber-500/15 border-amber-500/40 text-amber-200 space-y-1.5';
              statusEl.innerHTML = `
                <p class="font-display font-bold text-amber-300">${v.summaryMessage || '⚠️ Comprobante con observación — Pasa a Revisión Manual'}</p>
                <div class="grid grid-cols-2 gap-1.5 pt-1 text-[11px] text-gray-300">
                  <div><span class="text-gray-400">Fecha leída:</span> <strong>${v.detectedDateRaw || 'Revisión manual'}</strong> (Hoy: ${v.expectedDateDisplay || 'Hoy'})</div>
                  <div><span class="text-gray-400">Destinatario leído:</span> <strong>${v.detectedRecipient || 'Revisión manual'}</strong></div>
                </div>
                <p class="text-[11px] text-emerald-300 pt-1">✅ Imagen adjuntada: Puedes enviar el pedido ahora mismo; llegará al Webhook de Pedidos en Discord y al Panel Admin para revisión manual de Caja.</p>
              `;
            }
          }
        } catch (err) {
          if (hiddenEl && dataUrl) hiddenEl.value = dataUrl;
          if (submitEl) submitEl.disabled = false;
          if (statusEl) {
            statusEl.classList.remove('hidden');
            statusEl.className =
              'rounded-xl p-3.5 text-xs border bg-amber-500/15 border-amber-500/40 text-amber-200';
            statusEl.textContent = '✅ Imagen adjuntada. Lista para enviar a revisión manual en Caja.';
          }
        }
      });
    });

    // Subida de Comprobante Binance Pay (USDT) con compresión y vista previa
    document.querySelectorAll('[data-binance-receipt-file]').forEach((fileInput) => {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;

        const hiddenId = fileInput.getAttribute('data-target-hidden') || '';
        const statusId = fileInput.getAttribute('data-target-status') || '';
        const previewId = fileInput.getAttribute('data-target-preview') || '';
        const submitId = fileInput.getAttribute('data-target-submit') || '';

        const hiddenEl = hiddenId ? document.getElementById(hiddenId) : null;
        const statusEl = statusId ? document.getElementById(statusId) : null;
        const previewEl = previewId ? document.getElementById(previewId) : null;
        const submitEl = submitId ? document.getElementById(submitId) : null;

        try {
          const dataUrl = await fileToCompressedDataUrl(file);
          if (hiddenEl) hiddenEl.value = dataUrl;
          if (previewEl) {
            previewEl.classList.remove('hidden');
            const imgTag = previewEl.querySelector('img');
            if (imgTag) imgTag.src = dataUrl;
          }
          if (statusEl) {
            statusEl.classList.remove('hidden');
            statusEl.className =
              'rounded-xl p-3.5 text-xs border bg-emerald-500/15 border-emerald-500/40 text-emerald-200 font-semibold';
            statusEl.innerHTML =
              '✅ <strong>Captura de Binance Pay cargada correctamente.</strong> Ya puedes pulsar el botón para registrar tu pedido y enviarlo al Administrador.';
          }
          if (submitEl) {
            submitEl.disabled = false;
          }
        } catch (err) {
          if (statusEl) {
            statusEl.classList.remove('hidden');
            statusEl.className =
              'rounded-xl p-3.5 text-xs border bg-red-500/15 border-red-500/40 text-red-200';
            statusEl.textContent = '❌ Error al cargar la captura de Binance.';
          }
        }
      });
    });

    // 4. GamerWheel (Ruleta Diaria GP) en index.ejs
    const spinBtn = document.getElementById('btn-spin-wheel');
    const homeWheelDisc = document.getElementById('home-wheel-disc');
    const wheelStatusMsg = document.getElementById('wheel-status-message');
    const wheelSegments = document.querySelectorAll('[data-wheel-segment]');
    let homeWheelTurns = 0;

    if (spinBtn) {
      spinBtn.addEventListener('click', async () => {
        if (spinBtn.disabled) return;
        spinBtn.disabled = true;
        spinBtn.textContent = '🎡 Girando GamerWheel...';

        const sid =
          window.__GR_SID__ ||
          new URLSearchParams(window.location.search).get('__sid') ||
          sessionStorage.getItem(SID_STORAGE_KEY) ||
          '';
        const userId =
          spinBtn.getAttribute('data-user-id') ||
          window.__GR_USER_ID__ ||
          '';

        const endpoint = sid ? `/api/wheel/spin?__sid=${encodeURIComponent(sid)}` : '/api/wheel/spin';

        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-Session-Token': sid,
            },
            body: JSON.stringify({
              __sid: sid,
              userId: userId,
            }),
          });
          const data = await res.json();

          if (!res.ok || !data.ok) {
            if (wheelStatusMsg) {
              wheelStatusMsg.classList.remove('hidden');
              wheelStatusMsg.className =
                'mb-3 p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-300 font-semibold';
              wheelStatusMsg.textContent = data.message || 'No se pudo girar la ruleta.';
            }
            if (data.alreadySpun) {
              spinBtn.textContent = '✓ Ya giraste la GamerWheel hoy (1/1)';
            } else {
              spinBtn.disabled = false;
              spinBtn.textContent = '🎡 Girar GamerWheel Gratis Ahora';
            }
            return;
          }

          // Animar disco CSS en portada durante 4 segundos
          const segmentIndex = Number(data.segmentIndex || 0);
          const segmentAngle = segmentIndex * 45;
          homeWheelTurns += 6 * 360;
          const targetRotation = homeWheelTurns + (360 - segmentAngle);

          if (homeWheelDisc) {
            homeWheelDisc.style.transition = 'transform 4s cubic-bezier(0.12, 0.85, 0.18, 1)';
            void homeWheelDisc.offsetWidth;
            homeWheelDisc.style.transform = `rotate(${targetRotation}deg)`;
          }

          setTimeout(() => {
            wheelSegments.forEach((seg, idx) => {
              const isWinner = idx === segmentIndex;
              seg.classList.toggle('border-amber-400', isWinner);
              seg.classList.toggle('bg-amber-500/20', isWinner);
            });

            if (wheelStatusMsg) {
              wheelStatusMsg.classList.remove('hidden');
              wheelStatusMsg.className =
                'mb-3 p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-300 font-bold';
              wheelStatusMsg.textContent = data.message;
            }

            spinBtn.textContent = `✓ Ganaste +${data.gpWon} GP hoy (Vuelve mañana)`;

            // Actualizar contadores GP y Barra VIP en la página y en el Header
            const formattedGp = `${Number(data.totalGp).toLocaleString('es-BO')} GP`;
            const heroGp = document.getElementById('hero-user-gp');
            const headerGp = document.getElementById('header-user-gp');
            const heroVipLabel = document.getElementById('hero-vip-label');
            const heroVipBar = document.getElementById('hero-vip-bar');
            const headerVipBar = document.getElementById('header-vip-bar');
            const headerVipPct = document.getElementById('header-vip-pct');

            if (heroGp) heroGp.textContent = formattedGp;
            if (headerGp) headerGp.textContent = formattedGp;
            if (heroVipLabel) {
              heroVipLabel.textContent = `${Number(data.totalGp).toLocaleString('es-BO')} / 30.000 GP`;
            }
            if (heroVipBar) heroVipBar.style.width = `${data.vipProgress}%`;
            if (headerVipBar) headerVipBar.style.width = `${data.vipProgress}%`;
            if (headerVipPct) headerVipPct.textContent = `VIP ${Math.floor(data.vipProgress)}%`;
          }, 4050);
        } catch (err) {
          spinBtn.disabled = false;
          spinBtn.textContent = '🎡 Girar GamerWheel Gratis Ahora';
        }
      });
    }

    // 5. Panel Admin: Botón [Copiar ID Jugador]
    document.querySelectorAll('[data-copy-text]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const text = btn.getAttribute('data-copy-text') || '';
        const originalLabel = btn.textContent;
        try {
          await navigator.clipboard.writeText(text);
          btn.textContent = '✓ ¡Copiado!';
          setTimeout(() => {
            btn.textContent = originalLabel;
          }, 1500);
        } catch {
          btn.textContent = text;
        }
      });
    });

    // 6. Panel Admin: Visor de Comprobantes con Zoom / Lupa
    const receiptModal = document.getElementById('receipt-zoom-modal');
    const receiptImg = document.getElementById('receipt-zoom-img');
    const receiptTitle = document.getElementById('receipt-modal-title');
    const closeReceiptBtn = document.getElementById('close-receipt-modal');

    document.querySelectorAll('[data-open-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const url = btn.getAttribute('data-open-receipt') || '';
        const code = btn.getAttribute('data-receipt-code') || '';
        if (receiptImg) {
          receiptImg.src = url;
          receiptImg.style.transform = 'scale(1)';
        }
        if (receiptTitle) receiptTitle.textContent = `Comprobante de Pago · ${code}`;
        if (receiptModal) {
          receiptModal.classList.remove('hidden');
          receiptModal.classList.add('flex');
        }
      });
    });

    document.querySelectorAll('[data-zoom-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const scale = btn.getAttribute('data-zoom-level') || '1';
        if (receiptImg) {
          receiptImg.style.transform = `scale(${scale})`;
        }
      });
    });

    if (closeReceiptBtn && receiptModal) {
      closeReceiptBtn.addEventListener('click', () => {
        receiptModal.classList.add('hidden');
        receiptModal.classList.remove('flex');
      });
    }

    // 7. Asistente IA de Soporte con derivación automática a WhatsApp Oficial
    const aiPanel = document.getElementById('ai-support-panel');
    const openAiBtn = document.getElementById('open-ai-support');
    const closeAiBtn = document.getElementById('close-ai-support');
    const aiForm = document.getElementById('ai-support-form');
    const aiInput = document.getElementById('ai-support-input');
    const aiSubmitBtn = document.getElementById('ai-support-submit');
    const aiMessages = document.getElementById('ai-support-messages');
    const aiQuickBtns = document.querySelectorAll('[data-ai-quick]');
    const aiHistory = [];

    function toggleAiPanel(forceOpen) {
      if (!aiPanel) return;
      const shouldOpen =
        typeof forceOpen === 'boolean' ? forceOpen : aiPanel.classList.contains('hidden');
      aiPanel.classList.toggle('hidden', !shouldOpen);
      aiPanel.classList.toggle('flex', shouldOpen);
      if (shouldOpen && aiInput) {
        aiInput.focus();
      }
    }

    if (openAiBtn) {
      openAiBtn.addEventListener('click', () => toggleAiPanel());
    }
    if (closeAiBtn) {
      closeAiBtn.addEventListener('click', () => toggleAiPanel(false));
    }

    function appendAiBubble(role, text, options = {}) {
      if (!aiMessages) return;
      const wrapper = document.createElement('div');
      if (role === 'user') {
        wrapper.className =
          'ml-8 p-3 rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-white text-right leading-relaxed';
        wrapper.textContent = text;
      } else {
        wrapper.className =
          'mr-4 p-3 rounded-xl bg-[#141a24] border border-white/10 text-gray-200 leading-relaxed space-y-2.5';
        const p = document.createElement('p');
        p.textContent = text;
        wrapper.appendChild(p);

        if (options.whatsappUrl) {
          const waBtn = document.createElement('a');
          waBtn.href = options.whatsappUrl;
          waBtn.target = '_blank';
          waBtn.rel = 'noopener noreferrer';
          waBtn.className = options.needsWhatsappEscalation
            ? 'mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-display font-bold text-xs shadow-md transition-colors'
            : 'mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline';
          waBtn.textContent = options.needsWhatsappEscalation
            ? '📲 Enviar consulta al Soporte de WhatsApp Ahora'
            : '📲 ¿Más dudas? Consultar por WhatsApp →';
          wrapper.appendChild(waBtn);
        }
      }
      aiMessages.appendChild(wrapper);
      aiMessages.scrollTop = aiMessages.scrollHeight;
    }

    async function sendSupportQuestion(questionText) {
      const cleanQ = String(questionText || '').trim();
      if (!cleanQ) return;

      appendAiBubble('user', cleanQ);
      if (aiInput) aiInput.value = '';
      if (aiSubmitBtn) {
        aiSubmitBtn.disabled = true;
        aiSubmitBtn.textContent = '...';
      }

      const loadingEl = document.createElement('div');
      loadingEl.className =
        'mr-8 p-2.5 rounded-xl bg-[#141a24] border border-white/10 text-gray-400 italic';
      loadingEl.textContent = '🤖 Consultando base de datos de GAMERECHARGES...';
      if (aiMessages) {
        aiMessages.appendChild(loadingEl);
        aiMessages.scrollTop = aiMessages.scrollHeight;
      }

      try {
        const res = await fetch('/api/support-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            message: cleanQ,
            history: aiHistory,
          }),
        });
        const data = await res.json();
        loadingEl.remove();

        const replyText =
          data.reply ||
          'No pude resolver esa duda automáticamente. Te derivo directamente con nuestro Soporte Oficial de WhatsApp.';
        aiHistory.push({ role: 'user', text: cleanQ });
        aiHistory.push({ role: 'assistant', text: replyText });

        appendAiBubble('assistant', replyText, {
          needsWhatsappEscalation: Boolean(data.needsWhatsappEscalation),
          whatsappUrl: data.whatsappUrl || 'https://wa.me/59174652185',
        });
      } catch (err) {
        loadingEl.remove();
        const fallbackWa = `https://wa.me/59174652185?text=${encodeURIComponent(
          'Hola GAMERECHARGES, tengo una consulta: ' + cleanQ
        )}`;
        appendAiBubble(
          'assistant',
          'En este momento no pude procesar la consulta automáticamente. Haz clic abajo para hablar directamente con el Soporte Oficial en WhatsApp.',
          {
            needsWhatsappEscalation: true,
            whatsappUrl: fallbackWa,
          }
        );
      } finally {
        if (aiSubmitBtn) {
          aiSubmitBtn.disabled = false;
          aiSubmitBtn.textContent = 'Enviar';
        }
      }
    }

    if (aiForm && aiInput) {
      aiForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendSupportQuestion(aiInput.value);
      });
    }

    aiQuickBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-ai-quick') || '';
        if (q) sendSupportQuestion(q);
      });
    });

    // 8. Autocompletado en 1 clic de IDs de Jugador guardados (#2 Agenda Gamer)
    document.querySelectorAll('[data-select-saved-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const savedId = btn.getAttribute('data-select-saved-id') || '';
        if (inputPlayerId && savedId) {
          inputPlayerId.value = savedId;
          inputPlayerId.focus();
        }
      });
    });

    // 9. Notificación Flotante de Proofs de Compras 100% Reales (#5 Batch 2: SOLO compras entregadas reales)
    const liveProofToast = document.getElementById('live-proof-toast');
    const closeLiveProofBtn = document.getElementById('close-live-proof');
    const proofTextEl = document.getElementById('live-proof-text');
    const proofMetaEl = document.getElementById('live-proof-meta');

    if (closeLiveProofBtn && liveProofToast) {
      closeLiveProofBtn.addEventListener('click', () => {
        liveProofToast.classList.add('hidden');
      });
    }

    if (liveProofToast && proofTextEl && proofMetaEl && window.location.pathname !== '/admin') {
      fetch('/api/proofs/recent')
        .then((res) => res.json())
        .then((data) => {
          const proofs = Array.isArray(data && data.proofs) ? data.proofs : [];
          // REGLA ESTRICTA: Si no hay compras reales completadas, jamás mostrar nada falso
          if (proofs.length === 0) return;

          let idx = 0;
          function showRealProof() {
            const p = proofs[idx % proofs.length];
            idx += 1;
            if (!p) return;
            proofTextEl.textContent = `${p.buyerMasked} completó ${p.packageName} (${p.gameName})`;
            proofMetaEl.textContent = `${p.code} · ${formatBsClient(p.amountBs)} Bs · +${p.gpEarned} GP · Enviado a Discord`;
            liveProofToast.classList.remove('hidden');
            setTimeout(() => {
              liveProofToast.classList.add('hidden');
            }, 6500);
          }

          setTimeout(showRealProof, 2500);
        })
        .catch(() => {});
    }

    // 10. Conmutador de Moneda Bs / USD
    window.switchStoreCurrency = function (curr) {
      const active = curr === 'USD' ? 'USD' : 'BOB';
      localStorage.setItem('gr_currency', active);

      const bobBtn = document.getElementById('currency-btn-bob');
      const usdBtn = document.getElementById('currency-btn-usd');

      if (bobBtn && usdBtn) {
        if (active === 'BOB') {
          bobBtn.className = 'h-full px-3 rounded-full text-xs font-mono font-bold tracking-widest transition-all bg-gold-gradient shadow-md cursor-pointer';
          usdBtn.className = 'h-full px-3 rounded-full text-xs font-mono font-medium tracking-widest transition-all text-slate-400 hover:text-white cursor-pointer';
        } else {
          usdBtn.className = 'h-full px-3 rounded-full text-xs font-mono font-bold tracking-widest transition-all bg-gold-gradient shadow-md cursor-pointer';
          bobBtn.className = 'h-full px-3 rounded-full text-xs font-mono font-medium tracking-widest transition-all text-slate-400 hover:text-white cursor-pointer';
        }
      }

      const priceEls = document.querySelectorAll('[data-price-bs]');
      priceEls.forEach((el) => {
        const bs = parseFloat(el.getAttribute('data-price-bs')) || 0;
        const usdAttr = el.getAttribute('data-price-usd');
        const currentRate = Number(window.USD_EXCHANGE_RATE) || 12.11;
        const usd = usdAttr ? parseFloat(usdAttr) : Number((bs / currentRate).toFixed(2));
        const prefix = el.getAttribute('data-price-prefix') || '';
        const suffix = el.getAttribute('data-price-suffix') || '';

        if (active === 'USD') {
          el.textContent = `${prefix}$${usd.toFixed(usd % 1 === 0 ? 0 : 2)} USD${suffix}`;
        } else {
          el.textContent = `${prefix}${formatBsClient(bs)} Bs${suffix}`;
        }
      });

      document.dispatchEvent(new CustomEvent('currencychange', { detail: { currency: active } }));
    };

    // Inicializar moneda guardada
    const savedCurr = localStorage.getItem('gr_currency') || 'BOB';
    window.switchStoreCurrency(savedCurr);

    // 11. Selector Interactivo de Plataformas de Streaming
    const streamTabs = document.querySelectorAll('[data-stream-tab]');
    const streamCards = document.querySelectorAll('[data-stream-content]');
    if (streamTabs.length > 0) {
      streamTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
          const targetSlug = tab.getAttribute('data-stream-tab');
          streamTabs.forEach((t) => {
            t.classList.remove('border-amber-400', 'bg-amber-500/20', 'text-white', 'shadow-lg', 'shadow-amber-500/20');
            t.classList.add('border-white/10', 'bg-[#12161f]', 'text-gray-300');
          });
          tab.classList.remove('border-white/10', 'bg-[#12161f]', 'text-gray-300');
          tab.classList.add('border-amber-400', 'bg-amber-500/20', 'text-white', 'shadow-lg', 'shadow-amber-500/20');

          streamCards.forEach((c) => {
            if (c.getAttribute('data-stream-content') === targetSlug) {
              c.classList.remove('hidden');
            } else {
              c.classList.add('hidden');
            }
          });
        });
      });
    }

    // 12. Selector Interactivo de Venta de Páginas Web (LE, WN, SC)
    const webTabs = document.querySelectorAll('[data-web-tab]');
    const webCards = document.querySelectorAll('[data-web-content]');
    if (webTabs.length > 0) {
      webTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
          const targetId = tab.getAttribute('data-web-tab');
          webTabs.forEach((t) => {
            t.classList.remove('border-emerald-400', 'bg-emerald-500/20', 'text-white');
            t.classList.add('border-white/10', 'bg-[#12161f]', 'text-gray-400');
          });
          tab.classList.remove('border-white/10', 'bg-[#12161f]', 'text-gray-400');
          tab.classList.add('border-emerald-400', 'bg-emerald-500/20', 'text-white');

          webCards.forEach((c) => {
            if (c.getAttribute('data-web-content') === targetId) {
              c.classList.remove('hidden');
            } else {
              c.classList.add('hidden');
            }
          });
        });
      });
    }

    // 13. Filtro de Categorías Principales (Todo, Juegos, Streaming, Servicios Web)
    const categoryFilterBtns = document.querySelectorAll('[data-cat-filter]');
    if (categoryFilterBtns.length > 0) {
      categoryFilterBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          const filter = btn.getAttribute('data-cat-filter');
          categoryFilterBtns.forEach((b) => {
            b.classList.remove('btn-neon', 'bg-cyan-500', 'text-black', 'font-black');
            b.classList.add('bg-[#141922]', 'text-gray-300', 'border-white/10');
          });
          btn.classList.remove('bg-[#141922]', 'text-gray-300', 'border-white/10');
          btn.classList.add('btn-neon', 'text-black', 'font-black');

          const sections = document.querySelectorAll('[data-section-group]');
          sections.forEach((sec) => {
            const secType = sec.getAttribute('data-section-group');
            if (filter === 'all' || filter === secType) {
              sec.classList.remove('hidden');
            } else {
              sec.classList.add('hidden');
            }
          });
        });
      });
    }

    // 14. Actualizador Global del Contador del Carrito en Cabecera (Feature 7)
    function updateCartCountBadges() {
      try {
        const raw = localStorage.getItem('gr_cart');
        const items = raw ? JSON.parse(raw) : [];
        const count = Array.isArray(items) ? items.length : 0;
        document.querySelectorAll('#header-cart-count, #header-cart-count-mobile, .cart-count-badge').forEach((el) => {
          el.textContent = count;
        });
      } catch (e) {}
    }
    updateCartCountBadges();

    // 15. Verificador Automático de Nick por ID de Jugador (Feature 1)
    const btnVerifyNick = document.getElementById('btn-verify-nick');
    function showStoreToast(msg) {
      let toast = document.getElementById('gr-store-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'gr-store-toast';
        toast.className = 'fixed bottom-6 right-6 z-50 max-w-sm px-4 py-3 rounded-xl bg-[#11151d] border border-amber-400/50 text-amber-200 text-xs font-semibold shadow-2xl';
        document.body.appendChild(toast);
      }
      toast.textContent = '⚠️ ' + msg;
      toast.style.display = 'block';
      setTimeout(() => {
        toast.style.display = 'none';
      }, 3500);
    }

    if (btnVerifyNick) {
      btnVerifyNick.addEventListener('click', async () => {
        const inputId = document.getElementById('input-player-id');
        const gameSlug = btnVerifyNick.getAttribute('data-game-slug') || '';
        const badge = document.getElementById('verified-nick-badge');
        const nickText = document.getElementById('verified-nick-text');
        const regionText = document.getElementById('verified-region-text');

        const playerId = inputId ? inputId.value.trim() : '';
        if (!playerId || playerId.length < 4) {
          showStoreToast('Por favor ingresa un ID de jugador válido (al menos 4 caracteres).');
          if (inputId) inputId.focus();
          return;
        }

        btnVerifyNick.disabled = true;
        btnVerifyNick.textContent = '⏳ Verificando...';

        try {
          const res = await fetch(`/api/verify-player-id?gameSlug=${encodeURIComponent(gameSlug)}&playerId=${encodeURIComponent(playerId)}`);
          const data = await res.json();
          if (data && data.ok) {
            if (badge) badge.classList.remove('hidden');
            if (nickText) nickText.textContent = data.nick;
            if (regionText) regionText.textContent = `${data.region} · Nivel ${data.level}`;
            btnVerifyNick.textContent = '✅ Verificado';
            setTimeout(() => {
              btnVerifyNick.disabled = false;
              btnVerifyNick.textContent = '🔍 Verificar Nick';
            }, 3000);
          } else {
            showStoreToast(data.error || 'No se pudo verificar el ID en este momento.');
            btnVerifyNick.disabled = false;
            btnVerifyNick.textContent = '🔍 Verificar Nick';
          }
        } catch (err) {
          showStoreToast('Error de conexión al verificar ID.');
          btnVerifyNick.disabled = false;
          btnVerifyNick.textContent = '🔍 Verificar Nick';
        }
      });
    }

    // 16. Botón "Agregar al Carrito" en Vista de Detalle (Feature 7)
    const btnAddToCartDetail = document.getElementById('btn-add-to-cart-detail');
    if (btnAddToCartDetail) {
      btnAddToCartDetail.addEventListener('click', () => {
        const selectedCard = document.querySelector('[data-package-card].selected') || document.querySelector('[data-package-card]');
        if (!selectedCard) {
          showStoreToast('Selecciona un paquete primero.');
          return;
        }

        const pkgId = selectedCard.getAttribute('data-pkg-id');
        const pkgName = selectedCard.getAttribute('data-pkg-name');
        const pkgPrice = parseFloat(selectedCard.getAttribute('data-pkg-raw-price') || '0');
        const pkgGp = parseInt(selectedCard.getAttribute('data-pkg-gp') || '0', 10);

        const form = document.getElementById('dual-checkout-form');
        const gameSlugInput = form ? form.querySelector('input[name="gameSlug"]') : null;
        const gameSlug = gameSlugInput ? gameSlugInput.value : '';

        const gameTitleElem = document.querySelector('h1');
        const gameName = gameTitleElem ? gameTitleElem.textContent.trim().split('\n')[0] : gameSlug;

        const inputPlayerId = document.getElementById('input-player-id');
        const playerId = inputPlayerId ? inputPlayerId.value.trim() : 'ID no especificado';

        const verifiedNickElem = document.getElementById('verified-nick-text');
        const playerNick = verifiedNickElem && !verifiedNickElem.parentElement.parentElement.classList.contains('hidden')
          ? verifiedNickElem.textContent
          : '';

        const item = {
          id: `item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          gameSlug,
          gameName,
          packageId: pkgId,
          packageName: pkgName,
          priceBs: pkgPrice,
          gamerPoints: pkgGp,
          playerId,
          playerNick,
          addedAt: Date.now(),
        };

        try {
          const raw = localStorage.getItem('gr_cart');
          const cart = raw ? JSON.parse(raw) : [];
          cart.push(item);
          localStorage.setItem('gr_cart', JSON.stringify(cart));
          updateCartCountBadges();

          btnAddToCartDetail.textContent = '✅ ¡Agregado al Carrito!';
          btnAddToCartDetail.classList.add('bg-emerald-500/30', 'text-emerald-300');
          setTimeout(() => {
            btnAddToCartDetail.textContent = '🛒 Agregar al Carrito';
            btnAddToCartDetail.classList.remove('bg-emerald-500/30', 'text-emerald-300');
          }, 2000);
        } catch (e) {
          showStoreToast('Error al guardar en el carrito.');
        }
      });
    }

    // 17. Calculadora Gamer Interactiva de Portada (Feature 10)
    const calcInput = document.getElementById('calc-budget-input');
    const calcRange = document.getElementById('calc-budget-range');
    const calcBaseGp = document.getElementById('calc-base-gp');
    const calcGoldGp = document.getElementById('calc-gold-gp');
    const calcDiamondGp = document.getElementById('calc-diamond-gp');
    const calcDiscountEquiv = document.getElementById('calc-discount-equiv');

    function updateCalculatorValues(budget) {
      const val = Math.max(0, parseFloat(budget) || 0);
      const basePoints = Math.floor((val / 4) * 10);
      const goldPoints = Math.floor(basePoints * 1.5);
      const diamondPoints = basePoints * 2;
      const discountBs = (basePoints / 10000).toFixed(2);

      if (calcBaseGp) calcBaseGp.textContent = `+${basePoints.toLocaleString('es-BO')} GP`;
      if (calcGoldGp) calcGoldGp.textContent = `+${goldPoints.toLocaleString('es-BO')} GP`;
      if (calcDiamondGp) calcDiamondGp.textContent = `+${diamondPoints.toLocaleString('es-BO')} GP`;
      if (calcDiscountEquiv) calcDiscountEquiv.textContent = `+${discountBs.replace('.', ',')} Bs`;
    }

    if (calcInput && calcRange) {
      calcInput.addEventListener('input', () => {
        const val = calcInput.value;
        calcRange.value = Math.min(1000, parseFloat(val) || 0);
        updateCalculatorValues(val);
      });

      calcRange.addEventListener('input', () => {
        const val = calcRange.value;
        calcInput.value = val;
        updateCalculatorValues(val);
      });

      document.querySelectorAll('[data-calc-set]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.getAttribute('data-calc-set');
          calcInput.value = val;
          calcRange.value = Math.min(1000, parseFloat(val) || 0);
          updateCalculatorValues(val);
        });
      });

      updateCalculatorValues(calcInput.value);
    }

    // 18. Feature 5: Comprobante Express con pegado directo desde portapapeles (Ctrl + V)
    window.addEventListener('paste', async (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      let imageFile = null;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          imageFile = items[i].getAsFile();
          break;
        }
      }
      if (!imageFile) return;

      const isBinanceVisible =
        binancePaymentPanel && !binancePaymentPanel.classList.contains('hidden');
      const activeFileInput = isBinanceVisible
        ? document.querySelector('#binance-receipt-file-input:not([disabled])')
        : document.querySelector('#product-receipt-file-input:not([disabled])') ||
          document.querySelector('#binance-receipt-file-input:not([disabled])') ||
          document.querySelector('#cart-receipt-file-input:not([disabled])') ||
          document.querySelector('#credit-receipt-file-input:not([disabled])') ||
          document.querySelector('[data-ai-receipt-file]');

      if (activeFileInput) {
        try {
          const dt = new DataTransfer();
          dt.items.add(imageFile);
          activeFileInput.files = dt.files;
          activeFileInput.dispatchEvent(new Event('change', { bubbles: true }));

          const uploaderBox = document.getElementById('product-receipt-uploader-box');
          if (uploaderBox) uploaderBox.classList.remove('hidden');

          const cartPreview = document.getElementById('cart-receipt-preview');
          if (cartPreview) {
            cartPreview.classList.remove('hidden');
            cartPreview.textContent = '✓ Comprobante pegado desde portapapeles (Ctrl + V)';
          }
        } catch (err) {
          console.error('[CLIPBOARD PASTE ERROR]:', err);
        }
      }
    });

    // 19. Evento Doble GP: Contador regresivo en vivo en portada
    const doubleGpCountdownEl = document.getElementById('live-double-gp-countdown');
    if (doubleGpCountdownEl) {
      const expiresAtIso = doubleGpCountdownEl.getAttribute('data-expires-at');
      if (expiresAtIso) {
        const targetMs = new Date(expiresAtIso).getTime();
        function updateDoubleGpCountdown() {
          const nowMs = Date.now();
          const diffMs = Math.max(0, targetMs - nowMs);
          if (diffMs <= 0) {
            doubleGpCountdownEl.textContent = '00:00 (Finalizado)';
            return;
          }
          const totalSec = Math.floor(diffMs / 1000);
          const hours = Math.floor(totalSec / 3600);
          const minutes = Math.floor((totalSec % 3600) / 60);
          const seconds = totalSec % 60;
          const pad = (n) => String(n).padStart(2, '0');
          if (hours > 0) {
            doubleGpCountdownEl.textContent = `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
          } else {
            doubleGpCountdownEl.textContent = `${pad(minutes)}m ${pad(seconds)}s`;
          }
        }
        updateDoubleGpCountdown();
        setInterval(updateDoubleGpCountdown, 1000);
      }
    }
  });
})();

