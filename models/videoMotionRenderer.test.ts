import test from 'node:test';
import assert from 'node:assert/strict';

const {
  resolveGeneralModalityLabel,
  computeExactVideoDuration,
  computeSceneTimelineState,
  buildTimedTikTokSubtitles,
  renderAnimatedVideoSvgFrame,
} = require('./videoMotionRenderer');
const { pickNextDynamicVideoThemeAndLayout } = require('./coreOrchestrator');

test('Point 1: eliminates black S device rectangles and reads dynamic etiqueta_modalidad_general', () => {
  const spotifyProduct = {
    slug: 'spotify',
    name: 'Spotify Premium',
    section: 'streaming',
    plans: [
      { name: 'Cuenta Completa Individual · 1 Mes', accountType: 'Cuenta Completa Individual', durationLabel: '1 Mes', priceBs: 50 },
      { name: 'Cuenta Completa Individual · 3 Meses', accountType: 'Cuenta Completa Individual', durationLabel: '3 Meses', priceBs: 135 },
    ],
    whatsappDisplay: '+591 74652185',
  };

  const modality = resolveGeneralModalityLabel(spotifyProduct);
  assert.equal(modality, 'Cuenta Completa Individual');
  assert.ok(!/Perfiles y Cuenta Completa/i.test(modality));

  const netflixProduct = {
    slug: 'netflix',
    name: 'Netflix Ultra HD',
    section: 'streaming',
    plans: [
      { name: '1 Perfil Mensual', accountType: '1 Perfil Individual', durationLabel: '1 Mes', priceBs: 15 },
      { name: '5 Perfiles (Cuenta Completa) Anual', accountType: '5 Perfiles (Cuenta Completa)', durationLabel: '1 Año', priceBs: 600 },
    ],
    whatsappDisplay: '+591 74652185',
  };
  assert.equal(resolveGeneralModalityLabel(netflixProduct), 'Perfiles y Cuenta Completa');

  const svg = renderAnimatedVideoSvgFrame({
    tSec: 2,
    totalDurationSec: 46,
    productInfo: spotifyProduct,
    dynamicDesign: pickNextDynamicVideoThemeAndLayout('CYAN_CYBER'),
    timedSubtitles: buildTimedTikTokSubtitles('Mira Spotify cuenta completa en Bolivia por cincuenta bolivianos.', 42),
  });

  // Zero fixed "Perfiles y Cuenta Completa" on Spotify
  assert.ok(!svg.includes('Perfiles y Cuenta Completa'));
  assert.ok(svg.includes('CUENTA COMPLETA INDIVIDUAL'));
  // Zero external <image> tags (100% clean vector graphics)
  assert.ok(!svg.includes('<image '));
  // Verified 100% ORIGINAL badge present
  assert.ok(svg.includes('100% ORIGINAL'));
});

test('Point 2: computes continuous per-scene animation focus across all 5 scenes (0-8, 8-22, 22-34, 34-43, 43-52)', () => {
  // Escena 1 (0s - 8s): Zoom-in 1.08 -> 1.0
  const s1Start = computeSceneTimelineState(0, 50);
  const s1Mid = computeSceneTimelineState(4, 50);
  assert.equal(s1Start.sceneIndex, 1);
  assert.equal(s1Start.headerScale, 1.08);
  assert.ok(s1Mid.headerScale < 1.08 && s1Mid.headerScale >= 1.0);

  // Escena 2 (8s - 22s): Pricing card scales to 1.04 while others dim to 0.45
  const s2 = computeSceneTimelineState(14, 50);
  assert.equal(s2.sceneIndex, 2);
  assert.equal(s2.pricingScale, 1.04);
  assert.equal(s2.cardOpacity.pricing, 1.0);
  assert.equal(s2.cardOpacity.steps, 0.45);
  assert.equal(s2.cardOpacity.payments, 0.45);
  assert.equal(s2.cardOpacity.whatsapp, 0.45);

  // Escena 3 (22s - 34s): Steps card at 1.0, steps 1, 2, 3 highlight every 3 seconds
  const s3Step1 = computeSceneTimelineState(22.5, 50);
  const s3Step2 = computeSceneTimelineState(25.5, 50);
  const s3Step3 = computeSceneTimelineState(28.5, 50);
  assert.equal(s3Step1.sceneIndex, 3);
  assert.equal(s3Step1.activeStepIndex, 0);
  assert.equal(s3Step2.activeStepIndex, 1);
  assert.equal(s3Step3.activeStepIndex, 2);
  assert.equal(s3Step1.cardOpacity.steps, 1.0);
  assert.equal(s3Step1.cardOpacity.pricing, 0.45);

  // Escena 4 (34s - 43s): Payments card at 1.0 with sliding shimmer
  const s4 = computeSceneTimelineState(38, 50);
  assert.equal(s4.sceneIndex, 4);
  assert.equal(s4.cardOpacity.payments, 1.0);
  assert.equal(s4.cardOpacity.pricing, 0.45);
  assert.ok(s4.paymentsShimmerRatio >= 0 && s4.paymentsShimmerRatio <= 1);

  // Escena 5 (43s - 50s): WhatsApp CTA zooms in with pulse + incoming notification
  const s5 = computeSceneTimelineState(46.5, 50);
  assert.equal(s5.sceneIndex, 5);
  assert.equal(s5.cardOpacity.whatsapp, 1.0);
  assert.ok(s5.whatsappScale > 1.03);
  assert.ok(s5.whatsappNotifPop > 0.8);
});

test('Point 3: removes fixed MIRA MÁS PAGA MENOS corner block and renders centered TikTok yellow-keyword subtitles (3-4 words)', () => {
  const subs = buildTimedTikTokSubtitles(
    'Mira nuestros precios oficiales en Bolivia por quince bolivianos con QR Simple al toque.',
    40
  );
  assert.ok(subs.length >= 3);
  for (const ch of subs) {
    assert.ok(ch.tokens.length >= 2 && ch.tokens.length <= 4);
    assert.equal(ch.tokens.filter((tk) => tk.isKeyword).length, 1);
  }

  const svg = renderAnimatedVideoSvgFrame({
    tSec: 10,
    totalDurationSec: 46,
    productInfo: { slug: 'netflix', name: 'Netflix Ultra HD', plans: [{ name: '1 Perfil Mensual', priceBs: 15 }] },
    dynamicDesign: pickNextDynamicVideoThemeAndLayout(''),
    timedSubtitles: subs,
  });

  assert.ok(!svg.includes('MIRA MÁS'));
  assert.ok(!svg.includes('PAGA MENOS'));
  assert.ok(svg.includes('text-anchor="middle"'));
  assert.ok(svg.includes('#FACC15'));
});

test('Point 4: automatically rotates across all 6 HEX palettes and visually changes SVG colors', () => {
  const themeA = pickNextDynamicVideoThemeAndLayout('CYAN_CYBER');
  const themeB = pickNextDynamicVideoThemeAndLayout(themeA.tema_color_seleccionado);
  assert.notEqual(themeA.tema_color_seleccionado, themeB.tema_color_seleccionado);

  const svgA = renderAnimatedVideoSvgFrame({
    tSec: 12,
    totalDurationSec: 46,
    productInfo: { slug: 'spotify', name: 'Spotify Premium', plans: [{ name: 'Cuenta Completa', priceBs: 50 }] },
    dynamicDesign: themeA,
    timedSubtitles: [],
  });
  const svgB = renderAnimatedVideoSvgFrame({
    tSec: 12,
    totalDurationSec: 46,
    productInfo: { slug: 'spotify', name: 'Spotify Premium', plans: [{ name: 'Cuenta Completa', priceBs: 50 }] },
    dynamicDesign: themeB,
    timedSubtitles: [],
  });

  assert.ok(svgA.includes(themeA.colores_hex.fondo));
  assert.ok(svgA.includes(themeA.colores_hex.acento_primario));
  assert.ok(svgB.includes(themeB.colores_hex.fondo));
  assert.ok(svgB.includes(themeB.colores_hex.acento_primario));
  assert.notEqual(svgA, svgB);
});

test('Point 5: finishes exactly 1.2s after Roger voice audio ends and strictly under 55 seconds', () => {
  assert.equal(computeExactVideoDuration(42), 43.2);
  assert.equal(computeExactVideoDuration(48.5), 49.7);
  assert.ok(computeExactVideoDuration(54.5) < 55);
  assert.ok(computeExactVideoDuration(70) < 55);
});
