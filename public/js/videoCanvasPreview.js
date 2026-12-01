/**
 * Motor Cliente HTML5 <canvas> 60fps con requestAnimationFrame (/public/js/videoCanvasPreview.js)
 *
 * Replica exactamente las 5 reglas visuales y de animación en vivo a 60fps:
 * 1. Cero rectángulos negros con "S", cero imágenes externas con fallo CORS (100% vectorial en Canvas),
 *    modalidad dinámica leída de `producto.etiqueta_modalidad_general` + insignia "100% ORIGINAL".
 * 2. Animación real por escena en cada frame (`requestAnimationFrame`):
 *    - Escena 1 (0-8s): Zoom-in suave 1.08 -> 1.0 + partículas neón flotantes.
 *    - Escena 2 (8-22s): Tarjeta PRECIOS crece (1.04) con pulso neón; demás bajan opacidad a 0.45.
 *    - Escena 3 (22-34s): Tarjeta 3 PASOS DE COMPRA al 100%, resaltando paso 1, 2 y 3 cada 3 segundos.
 *    - Escena 4 (34-43s): Tarjeta PAGOS EN BOLIVIA con brillo deslizante continuo.
 *    - Escena 5 (43s-fin): Zoom-in botón WhatsApp (+591 74652185) con pulso y notificación entrante.
 * 3. Subtítulos dinámicos centrados tipo TikTok en zona inferior central (fuente gruesa, sombra negra dura,
 *    palabra clave en #FACC15, cambiando cada 3-4 palabras). Cero bloque "MIRA MÁS. PAGA MENOS.".
 * 4. Lectura de `diseno_visual_dinamico.colores_hex` y rotación en vivo entre las 6 paletas HEX.
 * 5. Duración estricta < 55s (audio + 1.2s).
 */
(function () {
  var PALETTES = [
    { key: 'CYAN_CYBER', fondo: '#070B14', tarjetas: '#0D1526', acento_primario: '#00F0FF', acento_secundario: '#38BDF8', texto_destacado: '#FACC15' },
    { key: 'ESMERALDA_PRO', fondo: '#05110B', tarjetas: '#0B1F15', acento_primario: '#10B981', acento_secundario: '#34D399', texto_destacado: '#FDE047' },
    { key: 'DORADO_VIP', fondo: '#120D05', tarjetas: '#1F170A', acento_primario: '#F59E0B', acento_secundario: '#FBBF24', texto_destacado: '#FFFBEB' },
    { key: 'PURPURA_GAMER', fondo: '#0D0716', tarjetas: '#180E29', acento_primario: '#A855F7', acento_secundario: '#C084FC', texto_destacado: '#FDE047' },
    { key: 'ROJO_NITRO', fondo: '#140608', tarjetas: '#240B10', acento_primario: '#F43F5E', acento_secundario: '#FB7185', texto_destacado: '#FACC15' },
    { key: 'AZUL_ELECTRICO', fondo: '#060919', tarjetas: '#0E1433', acento_primario: '#3B82F6', acento_secundario: '#60A5FA', texto_destacado: '#FDE047' }
  ];

  var KEYWORDS = {
    bolivia: 1, netflix: 1, spotify: 1, youtube: 1, disney: 1, canva: 1, capcut: 1,
    perfil: 1, perfiles: 1, completa: 1, cuenta: 1, bolivianos: 1, bs: 1, anual: 1,
    mensual: 1, garantia: 1, 'garantía': 1, qr: 1, simple: 1, yape: 1, binance: 1,
    whatsapp: 1, toque: 1, oferta: 1, original: 1, oficial: 1, ahorro: 1, minutos: 1,
    paso: 1, uno: 1, dos: 1, tres: 1, comprobante: 1
  };

  var PARTICLES = [
    { x0: 68, y0: 210, r: 5, speedY: 22, ampX: 18, phase: 0.4 },
    { x0: 650, y0: 340, r: 7, speedY: 16, ampX: 22, phase: 1.7 },
    { x0: 120, y0: 540, r: 4, speedY: 26, ampX: 15, phase: 2.9 },
    { x0: 615, y0: 710, r: 6, speedY: 19, ampX: 20, phase: 3.8 },
    { x0: 85, y0: 890, r: 5, speedY: 24, ampX: 16, phase: 4.9 },
    { x0: 640, y0: 1030, r: 4.5, speedY: 20, ampX: 14, phase: 5.5 },
    { x0: 360, y0: 290, r: 3.5, speedY: 14, ampX: 26, phase: 1.1 },
    { x0: 290, y0: 960, r: 5.5, speedY: 18, ampX: 19, phase: 2.2 }
  ];

  var animState = {
    rafId: null,
    playing: false,
    currentSec: 0,
    lastFrameMs: 0,
    paletteIdx: 0,
    videoData: null,
    subtitles: []
  };

  function clamp(v, mn, mx) { return Math.max(mn, Math.min(mx, v)); }
  function easeOutCubic(x) { var c = clamp(x, 0, 1); return 1 - Math.pow(1 - c, 3); }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function resolveModalityLabel(v) {
    if (!v) return 'Cuenta Completa Individual';
    if (v.etiqueta_modalidad_general) return String(v.etiqueta_modalidad_general);
    var slug = String(v.productSlug || '').toLowerCase();
    var plans = Array.isArray(v.plans) ? v.plans : [];
    var hasP = false;
    var hasC = false;
    for (var i = 0; i < plans.length; i++) {
      var txt = String((plans[i].accountType || '') + ' ' + (plans[i].name || '')).toLowerCase();
      if (/5\s*perfiles|cuenta\s*completa|completa\s*individual/.test(txt)) hasC = true;
      else if (/perfil/.test(txt)) hasP = true;
    }
    if (hasP && hasC) return 'Perfiles y Cuenta Completa';
    if (hasC) return 'Cuenta Completa Individual';
    if (hasP) return 'Perfil Individual con PIN';
    if (/spotify|youtube|canva|capcut/.test(slug)) return 'Cuenta Completa Individual';
    return 'Acceso Oficial Verificado';
  }

  function buildSubtitles(script, audioSec) {
    var words = String(script || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    var chunks = [];
    var idx = 0;
    while (idx < words.length) {
      var rem = words.length - idx;
      var take = rem === 5 ? 3 : rem <= 4 ? rem : (chunks.length % 2 === 0 ? 4 : 3);
      chunks.push(words.slice(idx, idx + take));
      idx += take;
    }
    var dur = Math.max(4, Number(audioSec) || 44);
    var cur = 0;
    return chunks.map(function (ws) {
      var share = (ws.length / words.length) * dur;
      var startSec = cur;
      cur += share;
      var kwIdx = -1;
      for (var i = 0; i < ws.length; i++) {
        var bare = ws[i].toLowerCase().replace(/[^a-záéíóúñ0-9]/gi, '');
        if (/^\d+$/.test(bare) || KEYWORDS[bare]) { kwIdx = i; break; }
      }
      if (kwIdx === -1) kwIdx = ws.length - 1;
      return {
        startSec: startSec,
        endSec: cur,
        tokens: ws.map(function (w, i) { return { text: w.toUpperCase(), isKeyword: i === kwIdx }; })
      };
    });
  }

  function computeTimeline(tSec, total) {
    var s1 = 8, s2 = 22, s3 = 34, s4 = 43;
    if (total < 46) {
      var r = total / 50;
      s1 = 8 * r; s2 = 22 * r; s3 = 34 * r; s4 = 43 * r;
    }
    var sceneIndex = 1, start = 0, end = s1;
    if (tSec < s1) { sceneIndex = 1; start = 0; end = s1; }
    else if (tSec < s2) { sceneIndex = 2; start = s1; end = s2; }
    else if (tSec < s3) { sceneIndex = 3; start = s2; end = s3; }
    else if (tSec < s4) { sceneIndex = 4; start = s3; end = s4; }
    else { sceneIndex = 5; start = s4; end = total; }

    var elapsed = Math.max(0, tSec - start);
    var prog = clamp(elapsed / Math.max(0.5, end - start), 0, 1);

    return {
      sceneIndex: sceneIndex,
      progressRatio: clamp(tSec / total, 0, 1),
      headerScale: sceneIndex === 1 ? 1.08 - 0.08 * easeOutCubic(prog) : 1.0,
      opacity: {
        header: sceneIndex === 1 ? 1.0 : 0.72,
        pricing: sceneIndex === 1 ? 0.92 : sceneIndex === 2 ? 1.0 : 0.45,
        steps: sceneIndex === 1 ? 0.88 : sceneIndex === 3 ? 1.0 : 0.45,
        payments: sceneIndex === 1 ? 0.88 : sceneIndex === 4 ? 1.0 : 0.45,
        whatsapp: sceneIndex === 1 ? 0.92 : sceneIndex === 5 ? 1.0 : 0.45
      },
      pricingScale: 1 + (sceneIndex === 2 ? 0.04 * easeOutCubic(clamp(elapsed / 0.65, 0, 1)) : 0),
      pricingPulse: sceneIndex === 2 ? 0.5 + 0.5 * Math.sin(tSec * Math.PI * 2.2) : 0,
      activeStepIndex: sceneIndex === 3 ? Math.floor(elapsed / 3) % 3 : -1,
      shimmerRatio: sceneIndex === 4 ? (elapsed % 2.4) / 2.4 : -1,
      waScale: 1 + (sceneIndex === 5 ? 0.055 * easeOutCubic(clamp(elapsed / 0.75, 0, 1)) + 0.015 * (0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2.6)) : 0),
      waPulse: sceneIndex === 5 ? 0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2.6) : 0,
      waNotifPop: sceneIndex === 5 ? easeOutCubic(clamp((elapsed - 0.35) / 0.55, 0, 1)) : 0
    };
  }

  function drawVectorEmblem(ctx, slug, c, tSec) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(600, 114, 54, 0, Math.PI * 2);
    ctx.fillStyle = c.tarjetas;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = c.acento_primario;
    ctx.stroke();

    if (/spotify|music|deezer|tidal/.test(slug)) {
      for (var i = 0; i < 5; i++) {
        var h = 14 + 22 * (0.5 + 0.5 * Math.sin(tSec * 5.2 + i * 1.15));
        roundRectPath(ctx, 568 + i * 14, 114 - h / 2, 8, h, 4);
        ctx.fillStyle = i % 2 === 0 ? c.acento_primario : c.acento_secundario;
        ctx.fill();
      }
    } else if (/free-fire|roblox|fortnite|valorant|cod|pubg/.test(slug)) {
      ctx.beginPath();
      ctx.moveTo(600, 76); ctx.lineTo(632, 102); ctx.lineTo(600, 152); ctx.lineTo(568, 102);
      ctx.closePath();
      ctx.fillStyle = c.acento_primario;
      ctx.globalAlpha = 0.5 + 0.3 * Math.sin(tSec * 4.2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.acento_secundario;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(600, 114, 42 + 4 * Math.sin(tSec * 3.8), 0, Math.PI * 2);
      ctx.strokeStyle = c.acento_secundario;
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 0.45;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(588, 92); ctx.lineTo(588, 136); ctx.lineTo(626, 114);
      ctx.closePath();
      ctx.fillStyle = c.acento_primario;
      ctx.fill();
    }
    ctx.restore();
  }

  function renderCanvasFrame(canvas, tSec) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var v = animState.videoData || {
      productSlug: 'spotify',
      productName: 'Spotify Premium',
      etiqueta_modalidad_general: 'Cuenta Completa Individual',
      whatsappDisplay: '+591 74652185',
      durationSeconds: 48,
      plans: [
        { name: 'Cuenta Completa Individual · 1 Mes', accountType: 'Cuenta Completa Individual', durationLabel: '1 Mes', priceBs: 50 },
        { name: 'Cuenta Completa Individual · 3 Meses', accountType: 'Cuenta Completa Individual', durationLabel: '3 Meses', priceBs: 135 }
      ],
      voiceoverScript: 'Ojo al dato Bolivia: Spotify cuenta completa sin anuncios por cincuenta bolivianos con entrega al toque por QR Simple y WhatsApp.'
    };

    var dynColors = (v.diseno_visual_dinamico && v.diseno_visual_dinamico.colores_hex) ||
      (v.dynamicDesign && v.dynamicDesign.colores_hex) ||
      PALETTES[animState.paletteIdx % PALETTES.length];
    var total = Math.min(54.8, Number(v.durationSeconds) || 48);
    var st = computeTimeline(tSec, total);
    var modality = resolveModalityLabel(v);
    var slug = String(v.productSlug || '').toLowerCase();
    var plans = (v.plans || []).slice(0, 3);

    // 1. Fondo dinámico
    var bgGrad = ctx.createLinearGradient(0, 0, 260, 1280);
    bgGrad.addColorStop(0, dynColors.fondo);
    bgGrad.addColorStop(0.52, dynColors.tarjetas);
    bgGrad.addColorStop(1, dynColors.fondo);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 720, 1280);

    // Partículas flotantes
    for (var pIdx = 0; pIdx < PARTICLES.length; pIdx++) {
      var p = PARTICLES[pIdx];
      var py = ((p.y0 - tSec * p.speedY) % 1280 + 1280) % 1280;
      var px = p.x0 + Math.sin(tSec * 1.4 + p.phase) * p.ampX;
      ctx.save();
      ctx.globalAlpha = 0.2 + 0.28 * (0.5 + 0.5 * Math.sin(tSec * 2.5 + p.phase));
      ctx.fillStyle = pIdx % 2 === 0 ? dynColors.acento_primario : dynColors.acento_secundario;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Barra superior de progreso
    roundRectPath(ctx, 24, 18, 672, 8, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    roundRectPath(ctx, 24, 18, Math.max(8, 672 * st.progressRatio), 8, 4);
    ctx.fillStyle = dynColors.acento_primario;
    ctx.fill();

    var sceneLabels = ['01 · PRODUCTO OFICIAL', '02 · PRECIOS EN BS', '03 · CÓMO COMPRAR', '04 · PAGOS BOLIVIA', '05 · ENTREGA AL TOQUE'];
    ctx.font = 'bold 12px monospace';
    ctx.fillStyle = dynColors.acento_secundario;
    ctx.textAlign = 'left';
    ctx.fillText(sceneLabels[st.sceneIndex - 1], 28, 44);
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.fillText('GAMERECHARGES BOLIVIA', 692, 44);

    // Escena 1: Cabecera vectorial limpia (zoom-in 1.08 -> 1.0)
    ctx.save();
    ctx.globalAlpha = st.opacity.header;
    ctx.translate(360, 128);
    ctx.scale(st.headerScale, st.headerScale);
    ctx.translate(-360, -128);

    roundRectPath(ctx, 28, 56, 664, 184, 22);
    ctx.fillStyle = dynColors.tarjetas;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = dynColors.acento_primario;
    ctx.stroke();

    roundRectPath(ctx, 48, 74, 142, 28, 9);
    ctx.fillStyle = dynColors.acento_primario;
    ctx.fill();
    ctx.fillStyle = '#070B14';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✓ 100% ORIGINAL', 119, 93);

    roundRectPath(ctx, 200, 74, 318, 28, 9);
    ctx.fillStyle = dynColors.fondo;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = dynColors.acento_secundario;
    ctx.stroke();
    ctx.fillStyle = dynColors.texto_destacado;
    ctx.font = 'bold 12.5px sans-serif';
    ctx.fillText(modality.toUpperCase().slice(0, 32), 359, 93);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 ' + (String(v.productName || '').length > 16 ? 38 : 46) + 'px sans-serif';
    ctx.fillText(String(v.productName || 'Producto').slice(0, 22), 48, 154);
    ctx.fillStyle = dynColors.acento_secundario;
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('Entrega inmediata en Bolivia · Garantía real', 48, 186);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px monospace';
    ctx.fillText('Modalidad oficial: ' + modality, 48, 216);

    drawVectorEmblem(ctx, slug, dynColors, tSec);
    ctx.restore();

    // Escena 2: Tarjeta de PRECIOS (scale 1.04 + pulso neón; demás a 0.45)
    ctx.save();
    ctx.globalAlpha = st.opacity.pricing;
    ctx.translate(360, 396);
    ctx.scale(st.pricingScale, st.pricingScale);
    ctx.translate(-360, -396);

    if (st.sceneIndex === 2) {
      ctx.save();
      ctx.globalAlpha = 0.16 + st.pricingPulse * 0.25;
      roundRectPath(ctx, 22, 258, 676, 288, 26);
      ctx.fillStyle = dynColors.acento_primario;
      ctx.fill();
      ctx.restore();
    }

    roundRectPath(ctx, 28, 264, 664, 276, 22);
    ctx.fillStyle = dynColors.tarjetas;
    ctx.fill();
    ctx.lineWidth = 2.2 + st.pricingPulse * 2.4;
    ctx.strokeStyle = st.sceneIndex === 2 ? dynColors.texto_destacado : dynColors.acento_primario;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = dynColors.texto_destacado;
    ctx.font = '900 20px sans-serif';
    ctx.fillText('PRECIOS OFICIALES EN BOLIVIANOS', 48, 300);

    roundRectPath(ctx, 448, 278, 224, 30, 10);
    ctx.fillStyle = dynColors.fondo;
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = dynColors.acento_secundario;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(modality.slice(0, 26), 560, 298);

    for (var pi = 0; pi < plans.length; pi++) {
      var pl = plans[pi];
      var pyTop = 342 + pi * 62;
      var isHi = st.sceneIndex === 2 && Math.floor(tSec / 2.6) % Math.max(1, plans.length) === pi;
      roundRectPath(ctx, 48, pyTop, 624, 54, 13);
      ctx.fillStyle = isHi ? dynColors.tarjetas : dynColors.fondo;
      ctx.fill();
      ctx.lineWidth = isHi ? 2.4 : 1.4;
      ctx.strokeStyle = isHi ? dynColors.texto_destacado : dynColors.acento_primario;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(72, pyTop + 27, 7, 0, Math.PI * 2);
      ctx.fillStyle = isHi ? dynColors.texto_destacado : dynColors.acento_primario;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 16.5px sans-serif';
      ctx.fillText(String(pl.name || 'Plan').slice(0, 35), 92, pyTop + 24);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(String((pl.accountType || modality) + ' · ' + (pl.durationLabel || 'Activo')).slice(0, 44), 92, pyTop + 43);

      roundRectPath(ctx, 524, pyTop + 9, 136, 36, 10);
      ctx.fillStyle = isHi ? dynColors.texto_destacado : dynColors.tarjetas;
      ctx.fill();
      ctx.strokeStyle = isHi ? dynColors.texto_destacado : dynColors.acento_primario;
      ctx.stroke();
      ctx.fillStyle = isHi ? '#070B14' : dynColors.texto_destacado;
      ctx.font = 'bold 21px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(Number(pl.priceBs || 0) + ' Bs', 592, pyTop + 34);
    }
    ctx.restore();

    // Escena 3: 3 PASOS DE COMPRA (paso 1, 2, 3 cada 3 segundos)
    ctx.save();
    ctx.globalAlpha = st.opacity.steps;
    roundRectPath(ctx, 28, 558, 664, 240, 22);
    ctx.fillStyle = dynColors.tarjetas;
    ctx.fill();
    ctx.lineWidth = st.sceneIndex === 3 ? 3.2 : 1.8;
    ctx.strokeStyle = st.sceneIndex === 3 ? dynColors.texto_destacado : dynColors.acento_primario;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = dynColors.acento_primario;
    ctx.font = '900 19.5px sans-serif';
    ctx.fillText('CÓMO COMPRAR EN 3 PASOS SIMPLES', 48, 594);

    var steps = [
      { num: 'PASO 1', title: 'Elige ' + modality, desc: 'Selecciona tu plan en tienda o WhatsApp.' },
      { num: 'PASO 2', title: 'Paga exacto en Bs sin recargos', desc: 'QR Simple, Yape Bolivia o Binance Pay.' },
      { num: 'PASO 3', title: 'Envía comprobante y recibe al toque', desc: 'Manda tu captura al ' + (v.whatsappDisplay || '+591 74652185') }
    ];
    for (var si = 0; si < steps.length; si++) {
      var sy = 626 + si * 54;
      var active = st.activeStepIndex === si;
      ctx.save();
      if (st.sceneIndex === 3 && !active) ctx.globalAlpha = 0.52;
      roundRectPath(ctx, 48, sy, 624, 46, 12);
      ctx.fillStyle = active ? 'rgba(255,255,255,0.08)' : dynColors.fondo;
      ctx.fill();
      ctx.lineWidth = active ? 2.4 : 1.2;
      ctx.strokeStyle = active ? dynColors.texto_destacado : dynColors.acento_primario;
      ctx.stroke();

      roundRectPath(ctx, 60, sy + 9, 78, 28, 8);
      ctx.fillStyle = active ? dynColors.texto_destacado : dynColors.tarjetas;
      ctx.fill();
      ctx.fillStyle = active ? '#070B14' : dynColors.acento_secundario;
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(steps[si].num, 99, sy + 28);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15px sans-serif';
      ctx.fillText(steps[si].title.slice(0, 40), 152, sy + 21);
      ctx.fillStyle = active ? '#f8fafc' : '#94a3b8';
      ctx.font = '12px sans-serif';
      ctx.fillText(steps[si].desc.slice(0, 56), 152, sy + 38);
      ctx.restore();
    }
    ctx.restore();

    // Escena 4: PAGOS EN BOLIVIA con brillo deslizante
    ctx.save();
    ctx.globalAlpha = st.opacity.payments;
    roundRectPath(ctx, 28, 814, 664, 128, 20);
    ctx.fillStyle = dynColors.tarjetas;
    ctx.fill();
    ctx.lineWidth = st.sceneIndex === 4 ? 3.2 : 1.8;
    ctx.strokeStyle = st.sceneIndex === 4 ? dynColors.texto_destacado : dynColors.acento_primario;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = dynColors.acento_secundario;
    ctx.font = '900 17.5px sans-serif';
    ctx.fillText('PAGOS EN BOLIVIA · 0% RECARGO OCULTO', 48, 846);

    var payBoxes = [
      { x: 48, t: 'QR SIMPLE', s: 'Cualquier Banco BO' },
      { x: 261, t: 'YAPE BOLIVIA', s: 'Confirmación rápida' },
      { x: 474, t: 'BINANCE PAY', s: 'Alias xzjhoel · USDT' }
    ];
    for (var bi = 0; bi < payBoxes.length; bi++) {
      roundRectPath(ctx, payBoxes[bi].x, 864, 198, 58, 12);
      ctx.fillStyle = dynColors.fondo;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = dynColors.acento_primario;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15.5px sans-serif';
      ctx.fillText(payBoxes[bi].t, payBoxes[bi].x + 99, 891);
      ctx.fillStyle = dynColors.acento_secundario;
      ctx.font = '11.5px sans-serif';
      ctx.fillText(payBoxes[bi].s, payBoxes[bi].x + 99, 910);
    }

    if (st.sceneIndex === 4 && st.shimmerRatio >= 0) {
      ctx.save();
      roundRectPath(ctx, 28, 814, 664, 128, 20);
      ctx.clip();
      var sx = -120 + st.shimmerRatio * 880;
      ctx.beginPath();
      ctx.moveTo(sx, 814); ctx.lineTo(sx + 90, 814); ctx.lineTo(sx + 30, 942); ctx.lineTo(sx - 60, 942);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.24)';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Escena 5: Botón WhatsApp Zoom-in + Pulso + Notificación entrante
    ctx.save();
    ctx.globalAlpha = st.opacity.whatsapp;
    ctx.translate(360, 1018);
    ctx.scale(st.waScale, st.waScale);
    ctx.translate(-360, -1018);

    if (st.sceneIndex === 5) {
      var exp = st.waPulse * 14;
      ctx.save();
      ctx.globalAlpha = 0.55 - st.waPulse * 0.45;
      roundRectPath(ctx, 28 - exp, 966 - exp, 664 + exp * 2, 104 + exp * 2, 28);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#10B981';
      ctx.stroke();
      ctx.restore();
    }

    roundRectPath(ctx, 28, 966, 664, 104, 22);
    ctx.fillStyle = '#064E3B';
    ctx.fill();
    ctx.lineWidth = st.sceneIndex === 5 ? 3.5 : 2;
    ctx.strokeStyle = '#10B981';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(88, 1018, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#10B981';
    ctx.fill();
    ctx.fillStyle = '#041019';
    ctx.font = '900 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WA', 88, 1026);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#A7F3D0';
    ctx.font = 'bold 14.5px sans-serif';
    ctx.fillText('ESCRIBE AHORA AL WHATSAPP OFICIAL', 136, 1004);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 35px monospace';
    ctx.fillText(String(v.whatsappDisplay || '+591 74652185'), 136, 1046);

    if (st.waNotifPop > 0.05) {
      var ny = 956 - st.waNotifPop * 18;
      ctx.save();
      ctx.globalAlpha = st.waNotifPop;
      roundRectPath(ctx, 444, ny, 236, 36, 18);
      ctx.fillStyle = dynColors.texto_destacado;
      ctx.fill();
      ctx.fillStyle = '#070B14';
      ctx.font = '900 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('1 MENSAJE · ENTREGA 5 MIN', 562, ny + 23);
      ctx.restore();
    }
    ctx.restore();

    // Subtítulos dinámicos centrados tipo TikTok en zona inferior central (3-4 palabras, palabra clave en #FACC15)
    var subs = animState.subtitles;
    var activeSub = null;
    for (var k = 0; k < subs.length; k++) {
      if (tSec >= subs[k].startSec && tSec <= subs[k].endSec) { activeSub = subs[k]; break; }
    }
    if (!activeSub && subs.length) activeSub = tSec < subs[0].startSec ? subs[0] : subs[subs.length - 1];

    if (activeSub && activeSub.tokens.length) {
      ctx.save();
      ctx.font = '900 35px sans-serif';
      ctx.textAlign = 'left';
      ctx.lineJoin = 'round';
      var toks = activeSub.tokens;
      var fullLine = toks.map(function (tk) { return tk.text; }).join(' ');
      var lineGroups =
        (ctx.measureText(fullLine).width > 610 || fullLine.length > 18) && toks.length >= 3
          ? [toks.slice(0, Math.ceil(toks.length / 2)), toks.slice(Math.ceil(toks.length / 2))]
          : [toks];
      var baseY = lineGroups.length === 1 ? 1188 : 1164;

      for (var li = 0; li < lineGroups.length; li++) {
        var rowToks = lineGroups[li];
        var rowText = rowToks.map(function (tk) { return tk.text; }).join(' ');
        var rowW = ctx.measureText(rowText).width;
        var drawX = Math.max(36, (720 - rowW) / 2);
        var drawY = baseY + li * 44;

        for (var ti = 0; ti < rowToks.length; ti++) {
          var tk = rowToks[ti];
          var seg = tk.text + (ti < rowToks.length - 1 ? ' ' : '');
          ctx.fillStyle = 'rgba(0,0,0,0.95)';
          ctx.fillText(seg, drawX + 4, drawY + 4);
          ctx.lineWidth = 8.5;
          ctx.strokeStyle = '#000000';
          ctx.strokeText(seg, drawX, drawY);
          ctx.fillStyle = tk.isKeyword ? '#FACC15' : '#FFFFFF';
          ctx.fillText(seg, drawX, drawY);
          drawX += ctx.measureText(seg).width;
        }
      }
      ctx.restore();
    }

    // Actualizar etiqueta de tiempo/escena si existe
    var lbl = document.getElementById('ai-canvas-time-label');
    if (lbl) lbl.textContent = tSec.toFixed(1) + 's / ' + total.toFixed(1) + 's · Escena ' + st.sceneIndex + '/5';
    var scrub = document.getElementById('ai-canvas-scrubber');
    if (scrub) {
      scrub.max = String(total.toFixed(1));
      scrub.value = String(tSec.toFixed(1));
    }
  }

  function loop(ts) {
    if (!animState.playing) return;
    var canvas = document.getElementById('ai-video-live-canvas');
    if (!canvas) { animState.playing = false; return; }
    if (!animState.lastFrameMs) animState.lastFrameMs = ts;
    var dt = Math.min(0.1, (ts - animState.lastFrameMs) / 1000);
    animState.lastFrameMs = ts;
    var total = Math.min(54.8, Number((animState.videoData && animState.videoData.durationSeconds) || 48));
    animState.currentSec += dt;
    if (animState.currentSec > total) animState.currentSec = 0;
    renderCanvasFrame(canvas, animState.currentSec);
    animState.rafId = window.requestAnimationFrame(loop);
  }

  window.initLiveVideoCanvasPreview = function (videoObj) {
    animState.videoData = videoObj || animState.videoData || null;
    if (animState.videoData) {
      var dyn = animState.videoData.diseno_visual_dinamico || animState.videoData.dynamicDesign;
      if (dyn && dyn.tema_color_seleccionado) {
        for (var pi = 0; pi < PALETTES.length; pi++) {
          if (PALETTES[pi].key === dyn.tema_color_seleccionado) {
            animState.paletteIdx = pi;
            break;
          }
        }
        var badgeInit = document.getElementById('ai-canvas-palette-badge');
        if (badgeInit) badgeInit.textContent = dyn.tema_color_seleccionado;
      }
    }
    if (animState.videoData && animState.videoData.voiceoverScript) {
      var audioSec = Number(animState.videoData.audioDurationSeconds) || Math.max(10, (Number(animState.videoData.durationSeconds) || 46) - 1.2);
      animState.subtitles = buildSubtitles(animState.videoData.voiceoverScript, audioSec);
    } else {
      animState.subtitles = buildSubtitles('Ojo al dato Bolivia: planes oficiales en bolivianos con entrega al toque por QR Simple y WhatsApp.', 44);
    }
    var canvas = document.getElementById('ai-video-live-canvas');
    if (canvas) renderCanvasFrame(canvas, animState.currentSec);
  };

  window.toggleVideoPreviewMode = function (mode) {
    var vidEl = document.getElementById('ai-video-player');
    var emptyEl = document.getElementById('ai-video-empty-state');
    var canvasWrap = document.getElementById('ai-video-canvas-stage');
    var canvasCtrls = document.getElementById('ai-video-canvas-controls');
    var btnMp4 = document.getElementById('btn-mode-mp4-preview');
    var btnCanvas = document.getElementById('btn-mode-canvas-preview');
    if (mode === 'canvas') {
      if (vidEl) vidEl.classList.add('hidden');
      if (emptyEl) emptyEl.classList.add('hidden');
      if (canvasWrap) canvasWrap.classList.remove('hidden');
      if (canvasCtrls) canvasCtrls.classList.remove('hidden');
      if (btnCanvas) { btnCanvas.classList.add('bg-amber-400', 'text-slate-950'); btnCanvas.classList.remove('text-gray-300'); }
      if (btnMp4) { btnMp4.classList.remove('bg-amber-400', 'text-slate-950'); btnMp4.classList.add('text-gray-300'); }
      window.initLiveVideoCanvasPreview(animState.videoData);
      if (!animState.playing) window.toggleLiveCanvasPlayback();
    } else {
      animState.playing = false;
      if (animState.rafId) window.cancelAnimationFrame(animState.rafId);
      if (canvasWrap) canvasWrap.classList.add('hidden');
      if (canvasCtrls) canvasCtrls.classList.add('hidden');
      if (vidEl && vidEl.getAttribute('src')) {
        vidEl.classList.remove('hidden');
      } else if (emptyEl) {
        emptyEl.classList.remove('hidden');
      }
      if (btnMp4) { btnMp4.classList.add('bg-amber-400', 'text-slate-950'); btnMp4.classList.remove('text-gray-300'); }
      if (btnCanvas) { btnCanvas.classList.remove('bg-amber-400', 'text-slate-950'); btnCanvas.classList.add('text-gray-300'); }
    }
  };

  window.toggleLiveCanvasPlayback = function () {
    animState.playing = !animState.playing;
    var btn = document.getElementById('btn-canvas-play-toggle');
    if (btn) btn.textContent = animState.playing ? 'Pausar' : 'Reproducir';
    if (animState.playing) {
      animState.lastFrameMs = 0;
      animState.rafId = window.requestAnimationFrame(loop);
    } else if (animState.rafId) {
      window.cancelAnimationFrame(animState.rafId);
    }
  };

  window.scrubLiveCanvasTime = function (secVal) {
    animState.currentSec = Math.max(0, Number(secVal) || 0);
    var canvas = document.getElementById('ai-video-live-canvas');
    if (canvas) renderCanvasFrame(canvas, animState.currentSec);
  };

  window.rotateLiveCanvasPalette = function () {
    animState.paletteIdx = (animState.paletteIdx + 1) % PALETTES.length;
    var chosen = PALETTES[animState.paletteIdx];
    if (!animState.videoData) animState.videoData = {};
    animState.videoData.diseno_visual_dinamico = {
      tema_color_seleccionado: chosen.key,
      colores_hex: chosen
    };
    var badge = document.getElementById('ai-canvas-palette-badge');
    if (badge) badge.textContent = chosen.key;
    var canvas = document.getElementById('ai-video-live-canvas');
    if (canvas) renderCanvasFrame(canvas, animState.currentSec);
  };
})();
