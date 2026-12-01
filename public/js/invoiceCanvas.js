/**
 * Renderizador de Factura / Ticket Oficial GAMERECHARGES en PNG de Alta Resolución
 * (/public/js/invoiceCanvas.js)
 * Genera una tarjeta visual nítida (1000x1420) lista para descargar o enviar por WhatsApp.
 */
(function () {
  function getActiveThemePalette() {
    var theme = 'gold';
    try {
      theme =
        document.documentElement.getAttribute('data-gold-theme') ||
        localStorage.getItem('gr_gold_theme') ||
        'gold';
    } catch (_e) {}

    var palettes = {
      gold: {
        accentLight: '#fef08a',
        accentMain: '#fbbf24',
        accentDark: '#b45309',
        border: 'rgba(251, 191, 36, 0.55)',
        softBg: 'rgba(251, 191, 36, 0.10)',
        btnText: '#090d14',
      },
      red: {
        accentLight: '#fca5a5',
        accentMain: '#ef4444',
        accentDark: '#991b1b',
        border: 'rgba(239, 68, 68, 0.55)',
        softBg: 'rgba(239, 68, 68, 0.12)',
        btnText: '#ffffff',
      },
      cyan: {
        accentLight: '#a5f3fc',
        accentMain: '#22d3ee',
        accentDark: '#0e7490',
        border: 'rgba(34, 211, 238, 0.55)',
        softBg: 'rgba(34, 211, 238, 0.12)',
        btnText: '#041019',
      },
      green: {
        accentLight: '#a7f3d0',
        accentMain: '#10b981',
        accentDark: '#047857',
        border: 'rgba(16, 185, 129, 0.55)',
        softBg: 'rgba(16, 185, 129, 0.12)',
        btnText: '#041019',
      },
    };
    return palettes[theme] || palettes.gold;
  }

  function wrapLines(ctx, text, maxWidth) {
    var words = String(text || '').split(/\s+/);
    var lines = [];
    var current = '';
    for (var i = 0; i < words.length; i++) {
      var test = current ? current + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = words[i];
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  window.renderAiInvoiceToDataUrl = function (inv) {
    if (!inv) return null;
    var pal = getActiveThemePalette();
    var canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1420;
    var ctx = canvas.getContext('2d');

    // Fondo oscuro de lujo
    var bgGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bgGrad.addColorStop(0, '#070a10');
    bgGrad.addColorStop(0.5, '#0b1019');
    bgGrad.addColorStop(1, '#05070c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Marco exterior con degradado del tema activo
    var frameGrad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    frameGrad.addColorStop(0, pal.accentLight);
    frameGrad.addColorStop(0.5, pal.accentMain);
    frameGrad.addColorStop(1, pal.accentDark);

    drawRoundedRect(ctx, 28, 28, canvas.width - 56, canvas.height - 56, 28);
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Franja superior de acento
    drawRoundedRect(ctx, 28, 28, canvas.width - 56, 14, 14);
    ctx.fillStyle = frameGrad;
    ctx.fill();

    // Logo badge "GR"
    drawRoundedRect(ctx, 64, 76, 76, 76, 20);
    ctx.fillStyle = frameGrad;
    ctx.fill();
    ctx.fillStyle = pal.btnText;
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText('GR', 77, 127);

    // Títulos Emisor
    ctx.fillStyle = pal.accentLight;
    ctx.font = 'bold 16px monospace';
    ctx.fillText('FACTURA DIGITAL OFICIAL · BOLIVIA', 160, 102);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText('GAMERECHARGES', 160, 142);

    // Bloque Número de Factura (derecha)
    drawRoundedRect(ctx, 635, 76, 300, 96, 18);
    ctx.fillStyle = pal.softBg;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = pal.accentLight;
    ctx.font = 'bold 14px monospace';
    ctx.fillText('N° DE FACTURA OFICIAL', 658, 106);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(String(inv.invoiceNumber || 'FAC-2026-000001'), 658, 142);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px monospace';
    ctx.fillText('TICKET: ' + String(inv.orderCode || '#GR-0000'), 658, 162);

    // Línea separadora
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(64, 200);
    ctx.lineTo(936, 200);
    ctx.stroke();

    // Datos Emisor & Fecha
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 13px monospace';
    ctx.fillText('EMISOR / TITULAR OFICIAL', 64, 232);
    ctx.fillText('FECHA Y HORA DE EMISIÓN', 540, 232);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 19px Inter, sans-serif';
    ctx.fillText((inv.issuer && inv.issuer.legalHolder) || 'Hector Zelada Vera', 64, 260);
    ctx.fillText(String(inv.issuedFullDisplay || ''), 540, 260);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px monospace';
    ctx.fillText(
      'WhatsApp: +' + ((inv.issuer && inv.issuer.whatsapp) || '59174652185') + ' · Binance: xzjhoel',
      64,
      286
    );
    ctx.fillText('Estado: ' + String((inv.payment && inv.payment.statusLabel) || 'PAGADO'), 540, 286);

    // Caja Datos del Cliente
    drawRoundedRect(ctx, 64, 320, 872, 134, 18);
    ctx.fillStyle = '#0f1623';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = pal.accentLight;
    ctx.font = 'bold 14px monospace';
    ctx.fillText('DATOS DEL CLIENTE Y ENTREGA', 88, 352);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px Inter, sans-serif';
    ctx.fillText('Cliente: ' + String((inv.customer && inv.customer.name) || 'Cliente'), 88, 388);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '17px monospace';
    ctx.fillText('Destino / ID: ' + String((inv.customer && inv.customer.playerId) || '-'), 88, 422);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px monospace';
    var waClient = (inv.customer && inv.customer.whatsapp) || 'Registrado en tienda';
    ctx.fillText('WhatsApp: ' + waClient, 540, 388);
    ctx.fillText('Atendido por: ' + String((inv.payment && inv.payment.cashierName) || 'Jhoel'), 540, 422);

    // Tabla de Detalle del Ticket
    drawRoundedRect(ctx, 64, 484, 872, 230, 18);
    ctx.fillStyle = '#0d131f';
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Cabecera tabla
    drawRoundedRect(ctx, 64, 484, 872, 48, 18);
    ctx.fillStyle = pal.softBg;
    ctx.fill();

    ctx.fillStyle = pal.accentLight;
    ctx.font = 'bold 14px monospace';
    ctx.fillText('DESCRIPCIÓN DEL PRODUCTO / PAQUETE', 88, 514);
    ctx.fillText('CANT.', 620, 514);
    ctx.fillText('PRECIO UNIT.', 700, 514);
    ctx.fillText('SUBTOTAL', 825, 514);

    var item = (inv.items && inv.items[0]) || {};
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px Inter, sans-serif';
    ctx.fillText(String(item.productName || 'Producto Digital').slice(0, 38), 88, 574);

    ctx.fillStyle = pal.accentMain;
    ctx.font = '18px Inter, sans-serif';
    ctx.fillText(String(item.packageName || 'Plan Oficial').slice(0, 44), 88, 606);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(String(item.quantity || 1), 634, 588);
    ctx.fillText(Number(item.unitPriceBs || 0).toFixed(2) + ' Bs', 698, 588);
    ctx.fillText(Number(item.subtotalBs || 0).toFixed(2) + ' Bs', 820, 588);

    // Resumen ejecutivo IA
    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px Inter, sans-serif';
    var summaryLines = wrapLines(ctx, 'Concepto: ' + (inv.executiveSummary || ''), 820);
    for (var s = 0; s < Math.min(2, summaryLines.length); s++) {
      ctx.fillText(summaryLines[s], 88, 654 + s * 22);
    }

    // Bloque Totales Financieros (Bs & USD) + Método de Pago
    drawRoundedRect(ctx, 64, 744, 420, 198, 18);
    ctx.fillStyle = '#0f1623';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    ctx.fillStyle = pal.accentLight;
    ctx.font = 'bold 14px monospace';
    ctx.fillText('INFORMACIÓN DE PAGO', 88, 778);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px Inter, sans-serif';
    ctx.fillText(String((inv.payment && inv.payment.methodLabel) || 'QR Simple Bolivia'), 88, 814);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '15px monospace';
    ctx.fillText('Referencia: ' + String((inv.payment && inv.payment.reference) || '-').slice(0, 26), 88, 848);
    ctx.fillText(
      'Tipo de Cambio: 1$ = ' + Number((inv.financials && inv.financials.exchangeRate) || 12.3).toFixed(2) + ' Bs',
      88,
      878
    );
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 15px monospace';
    ctx.fillText('Recompensa: +' + Number((inv.financials && inv.financials.gpEarned) || 0) + ' GamerPoints', 88, 912);

    // Derecha: Total Destacado
    drawRoundedRect(ctx, 506, 744, 430, 198, 18);
    ctx.fillStyle = pal.softBg;
    ctx.fill();
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '16px monospace';
    ctx.fillText('Subtotal:', 532, 784);
    ctx.fillText(Number((inv.financials && inv.financials.subtotalBs) || 0).toFixed(2) + ' Bs', 780, 784);

    ctx.fillText('Descuento:', 532, 814);
    ctx.fillStyle = '#34d399';
    ctx.fillText('-' + Number((inv.financials && inv.financials.discountBs) || 0).toFixed(2) + ' Bs', 780, 814);

    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(532, 834);
    ctx.lineTo(910, 834);
    ctx.stroke();

    ctx.fillStyle = pal.accentLight;
    ctx.font = 'bold 15px monospace';
    ctx.fillText('TOTAL PAGADO (BOLIVIA)', 532, 864);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 38px monospace';
    ctx.fillText(Number((inv.financials && inv.financials.totalBs) || 0).toFixed(2) + ' Bs', 532, 908);

    ctx.fillStyle = pal.accentMain;
    ctx.font = 'bold 18px monospace';
    ctx.fillText('Equivalente: $' + Number((inv.financials && inv.financials.totalUsd) || 0).toFixed(2) + ' USD', 532, 932);

    // Cláusula de Garantía generada por IA
    drawRoundedRect(ctx, 64, 972, 872, 165, 18);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('GARANTÍA OFICIAL Y POLÍTICA DE SOPORTE (' + String(inv.aiModel || 'IA') + ')', 88, 1004);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '17px Inter, sans-serif';
    var wLines = wrapLines(ctx, inv.warrantyClause || '', 820);
    for (var w = 0; w < Math.min(4, wLines.length); w++) {
      ctx.fillText(wLines[w], 88, 1038 + w * 24);
    }

    // Nota de agradecimiento
    ctx.fillStyle = pal.accentLight;
    ctx.font = 'italic 18px Inter, sans-serif';
    var tLines = wrapLines(ctx, '"' + (inv.thankYouNote || '') + '"', 850);
    for (var t = 0; t < Math.min(2, tLines.length); t++) {
      ctx.fillText(tLines[t], 75, 1180 + t * 25);
    }

    // Sello inferior + código de barras visual de verificación
    drawRoundedRect(ctx, 64, 1244, 872, 116, 18);
    ctx.fillStyle = '#090d14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('CÓDIGO DE VERIFICACIÓN DE AUTENTICIDAD', 88, 1278);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(String(inv.verificationCode || 'VER-0000-0000-0000'), 88, 1312);

    ctx.fillStyle = '#64748b';
    ctx.font = '13px monospace';
    ctx.fillText('Emitido electrónicamente por GAMERECHARGES Bolivia · Válido para soporte y garantía.', 88, 1340);

    // Barras visuales deterministas basadas en el verificationCode
    var codeStr = String(inv.verificationCode || 'GAMERECHARGES');
    var bx = 670;
    for (var b = 0; b < 46; b++) {
      var charCode = codeStr.charCodeAt(b % codeStr.length) + b * 7;
      var bw = (charCode % 3) + 2;
      ctx.fillStyle = b % 2 === 0 ? pal.accentMain : '#e2e8f0';
      ctx.fillRect(bx, 1266, bw, 68);
      bx += bw + ((charCode % 2) + 2);
      if (bx > 912) break;
    }

    return canvas.toDataURL('image/png');
  };

  window.downloadAiInvoicePng = function (inv) {
    var dataUrl = window.renderAiInvoiceToDataUrl(inv);
    if (!dataUrl) return;
    var a = document.createElement('a');
    var safeNum = String((inv && inv.invoiceNumber) || 'FACTURA').replace(/[^a-zA-Z0-9_-]/g, '');
    a.download = 'Factura-GAMERECHARGES-' + safeNum + '.png';
    a.href = dataUrl;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };
})();
