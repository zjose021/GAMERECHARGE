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
        sessionStorage.removeItem(SID_STORAGE_KEY);
        window.__GR_SID__ = '';
        url.searchParams.delete('__logout');
        url.searchParams.delete('__sid');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        return '';
      }

      const urlSid = url.searchParams.get('__sid');
      const serverSid = typeof window.__GR_SID__ === 'string' && window.__GR_SID__ ? window.__GR_SID__ : '';

      // Si venía __sid en la URL pero el servidor no devolvió sesión activa (ej. reinicio del servidor), limpiar token expirado
      if (urlSid && !serverSid) {
        sessionStorage.removeItem(SID_STORAGE_KEY);
        url.searchParams.delete('__sid');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        return '';
      }

      const activeSid = serverSid || sessionStorage.getItem(SID_STORAGE_KEY) || '';

      if (serverSid) {
        sessionStorage.setItem(SID_STORAGE_KEY, serverSid);
        window.__GR_SID__ = serverSid;
      }

      // Si tenemos token en sessionStorage pero la página cargó sin sesión ni __sid en URL, recuperar sesión con __sid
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
        const sid = window.__GR_SID__ || sessionStorage.getItem(SID_STORAGE_KEY) || '';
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

  document.addEventListener('DOMContentLoaded', () => {
    const initialTheme = document.documentElement.getAttribute('data-neon') || 'cyan';
    applyNeonTheme(initialTheme);

    // Propagar __sid en enlaces internos y formularios para que el iframe nunca pierda la sesión
    const sid = activeSidToken || window.__GR_SID__ || '';
    if (sid) {
      document.querySelectorAll('a[href^="/"]').forEach((link) => {
        const rawHref = link.getAttribute('href') || '';
        if (rawHref.startsWith('/logout')) {
          link.addEventListener('click', () => {
            try {
              sessionStorage.removeItem(SID_STORAGE_KEY);
            } catch (e) {}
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
          const sep = action.includes('?') ? '&' : '?';
          form.setAttribute('action', `${action}${sep}__sid=${encodeURIComponent(sid)}`);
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
    const dualCheckoutSubmitBtn = document.getElementById('dual-checkout-submit-btn');

    function setProductPaymentMethod(method) {
      const cleanMethod = method === 'qr' ? 'qr' : 'credits';
      if (formPaymentMethodInput) formPaymentMethodInput.value = cleanMethod;

      paymentMethodBtns.forEach((btn) => {
        const isMatch = btn.getAttribute('data-payment-method-btn') === cleanMethod;
        if (cleanMethod === 'credits') {
          btn.classList.toggle('border-emerald-400', isMatch);
          btn.classList.toggle('bg-emerald-500/10', isMatch);
          btn.classList.toggle('border-cyan-400', false);
          btn.classList.toggle('bg-cyan-500/10', false);
        } else {
          btn.classList.toggle('border-cyan-400', isMatch);
          btn.classList.toggle('bg-cyan-500/10', isMatch);
          btn.classList.toggle('border-emerald-400', false);
          btn.classList.toggle('bg-emerald-500/10', false);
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
      if (dualCheckoutSubmitBtn) {
        if (cleanMethod === 'qr') {
          dualCheckoutSubmitBtn.textContent =
            '📤 Enviar Comprobante Verificado por IA al Admin (#GR)';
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
            if (hiddenEl) hiddenEl.value = '';
            if (statusEl) {
              statusEl.className =
                'rounded-xl p-3.5 text-xs border bg-red-500/15 border-red-500/40 text-red-200 font-semibold';
              statusEl.textContent =
                (payload && payload.message) ||
                '❌ No se pudo verificar el comprobante. Intenta con una imagen más clara.';
            }
            if (submitEl) submitEl.disabled = true;
            return;
          }

          if (v.isValid) {
            if (hiddenEl) hiddenEl.value = dataUrl;
            if (refEl && v.detectedReference && !refEl.value) {
              refEl.value = v.detectedReference;
            }
            if (submitEl) submitEl.disabled = false;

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
            if (hiddenEl) hiddenEl.value = '';
            if (submitEl) submitEl.disabled = true;
            if (statusEl) {
              statusEl.className =
                'rounded-xl p-3.5 text-xs border bg-red-500/15 border-red-500/40 text-red-200 space-y-1.5';
              statusEl.innerHTML = `
                <p class="font-display font-bold text-red-300">${v.summaryMessage}</p>
                <div class="grid grid-cols-2 gap-1.5 pt-1 text-[11px] text-gray-300">
                  <div><span class="text-gray-400">Fecha leída:</span> <strong>${v.detectedDateRaw || 'No detectada'}</strong> (Esperada: ${v.expectedDateDisplay || 'Hoy'})</div>
                  <div><span class="text-gray-400">Destinatario leído:</span> <strong>${v.detectedRecipient || 'No detectado'}</strong></div>
                </div>
                <p class="text-[11px] text-amber-200 pt-1">Por favor sube un comprobante válido del día (${v.expectedDateDisplay || 'Hoy'}) transferido a <strong>Hector Zelada Vera</strong>.</p>
              `;
            }
          }
        } catch (err) {
          if (statusEl) {
            statusEl.classList.remove('hidden');
            statusEl.className =
              'rounded-xl p-3.5 text-xs border bg-red-500/15 border-red-500/40 text-red-200';
            statusEl.textContent = '❌ Error al procesar la imagen del comprobante.';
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
  });
})();
