import test from 'node:test';
import assert from 'node:assert/strict';
import core from './coreOrchestrator';

test('pickNextDynamicVideoThemeAndLayout rotates across 6 HEX palettes and 3 Bento layouts without repeating previous', () => {
  const first = core.pickNextDynamicVideoThemeAndLayout('CYAN_CYBER', 'BENTO_CLASICO_VERTICAL');
  assert.notEqual(first.tema_color_seleccionado, 'CYAN_CYBER');
  assert.notEqual(first.layout_bento_seleccionado, 'BENTO_CLASICO_VERTICAL');
  assert.match(first.colores_hex.fondo, /^#[0-9A-F]{6}$/i);
  assert.match(first.colores_hex.acento_primario, /^#[0-9A-F]{6}$/i);

  const second = core.pickNextDynamicVideoThemeAndLayout(
    first.tema_color_seleccionado,
    first.layout_bento_seleccionado
  );
  assert.notEqual(second.tema_color_seleccionado, first.tema_color_seleccionado);
  assert.notEqual(second.layout_bento_seleccionado, first.layout_bento_seleccionado);
});

test('applyTikTokAntiBanShield strips ban-risk words, external URLs, AI cliches, and duplicate prices on the same line', () => {
  const dirty =
    'Sumérgete y descubre esta cuenta compartida pirata gratis y barato con hack en https://ejemplo.com — 144 Bs solo hoy 144 Bs';
  const res = core.applyTikTokAntiBanShield(dirty, { isCaption: true });

  assert.equal(res.approved, true);
  assert.equal(/hack|crack|pirata|compartida|clonada|gratis|barato/i.test(res.cleanText), false);
  assert.equal(/https?:\/\//i.test(res.cleanText), false);
  assert.equal(/sum[eé]rgete|descubre/i.test(res.cleanText), false);
  const bsMatches = res.cleanText.match(/144\s*Bs/gi) || [];
  assert.equal(bsMatches.length, 1, 'should not repeat 144 Bs twice on the same line');
});

test('findExistingUserByEmailOrWhatsapp deduplicates by email OR WhatsApp last 8 digits and links purchases without overwrite', () => {
  const users: any[] = [
    {
      id: 'usr-1',
      nick: 'Carlos',
      email: 'carlos@bolivia.bo',
      whatsapp: '59174652185',
      purchaseHistory: [],
    },
  ];

  const byEmail = core.findExistingUserByEmailOrWhatsapp(users, {
    email: 'CARLOS@BOLIVIA.BO',
    whatsapp: '70000000',
  });
  assert.equal(byEmail?.matchedBy, 'email');
  assert.equal(byEmail?.user.id, 'usr-1');

  const byWa = core.findExistingUserByEmailOrWhatsapp(users, {
    email: 'otro@mail.com',
    whatsapp: '+591 7465-2185',
  });
  assert.equal(byWa?.matchedBy, 'whatsapp');
  assert.equal(byWa?.user.id, 'usr-1');

  const added1 = core.linkPurchaseToUserHistory(users[0], {
    id: 'ord-1',
    code: '#GR-1001',
    gameName: 'Netflix Ultra HD',
    packageName: '1 Perfil Anual',
    amountBs: 144,
  });
  const addedDup = core.linkPurchaseToUserHistory(users[0], {
    id: 'ord-1',
    code: '#GR-1001',
    gameName: 'Netflix Ultra HD',
    packageName: '1 Perfil Anual',
    amountBs: 144,
  });
  assert.equal(added1, true);
  assert.equal(addedDup, false);
  assert.equal(users[0].purchaseHistory.length, 1);
});

test('auditVaultSlotsAndStatuses computes cupos_libres and marks 0-slot accounts as LLENA', () => {
  const vault: any[] = [
    {
      id: 'v-full',
      serviceName: 'Netflix 4K',
      totalSlots: 2,
      status: 'activa',
      profiles: [
        { slotNumber: 1, status: 'ocupado' },
        { slotNumber: 2, status: 'ocupado' },
      ],
    },
    {
      id: 'v-open',
      serviceName: 'Spotify',
      totalSlots: 2,
      status: 'LLENA',
      profiles: [
        { slotNumber: 1, status: 'ocupado' },
        { slotNumber: 2, status: 'libre' },
      ],
    },
  ];

  const summary = core.auditVaultSlotsAndStatuses(vault);
  assert.equal(vault[0].freeSlots, 0);
  assert.equal(vault[0].status, 'LLENA');
  assert.equal(vault[1].freeSlots, 1);
  assert.equal(vault[1].status, 'activa');
  assert.equal(summary.fullAccounts, 1);
  assert.equal(summary.totalFreeSlots, 1);
});

test('buildBoliviaRenewalRadarAlerts classifies VENCIDO, VENCE_HOY, POR_VENCER_URGENTE, ACTIVO in UTC-4 with human WA message', () => {
  // 2026-11-30 18:00 UTC => 2026-11-30 14:00 Bolivia (UTC-4)
  const nowBolivia = new Date('2026-11-30T18:00:00Z');
  const alerts = core.buildBoliviaRenewalRadarAlerts(
    {
      products: [
        { slug: 'netflix', name: 'Netflix Ultra HD', packages: [{ id: 'nf-1', name: '1 Perfil Anual', priceBs: 144 }] },
      ],
      manualRenewals: [
        { id: 'r1', customerName: 'Ana', whatsapp: '71111111', productName: 'Netflix', expiresAt: '2026-11-28', salePriceBs: 15, status: 'activo' },
        { id: 'r2', customerName: 'Luis', whatsapp: '72222222', productName: 'Netflix', expiresAt: '2026-11-30', salePriceBs: 144, status: 'activo' },
        { id: 'r3', customerName: 'Sofía', whatsapp: '73333333', productName: 'Spotify', expiresAt: '2026-12-02', salePriceBs: 50, status: 'activo' },
        { id: 'r4', customerName: 'Mateo', whatsapp: '74444444', productName: 'YouTube', expiresAt: '2026-12-15', salePriceBs: 150, status: 'activo' },
      ],
      streamingVault: [],
    },
    nowBolivia
  );

  assert.equal(alerts.length, 4);
  assert.equal(alerts[0].estado_alerta, 'VENCIDO');
  assert.equal(alerts[0].dias_restantes, -2);
  assert.equal(alerts[1].estado_alerta, 'VENCE_HOY');
  assert.equal(alerts[1].dias_restantes, 0);
  assert.ok(alerts[1].mensaje_whatsapp_humano.includes('144 Bs'));
  assert.ok(alerts[1].mensaje_whatsapp_humano.includes('QR Simple'));
  assert.equal(alerts[2].estado_alerta, 'POR_VENCER_URGENTE');
  assert.equal(alerts[2].dias_restantes, 2);
  assert.equal(alerts[3].estado_alerta, 'ACTIVO');
  assert.equal(alerts[3].dias_restantes, 15);
});

test('buildUnifiedCoreAuditPayload returns exact required JSON schema with 5-minute auto-save persistence metadata', () => {
  const payload = core.buildUnifiedCoreAuditPayload({
    users: [{ id: 'u1', nick: 'Jhoel', email: 'zjosejhoel@gmail.com', role: 'admin', credits: 0 }],
    products: [],
    streamingVault: [],
    manualRenewals: [],
    orders: [],
    aiVideos: [],
    settings: { lastVideoTheme: 'DORADO_VIP' },
  });

  assert.equal(payload.accion_ejecutada, 'AUDITORIA_RADAR_DIARIA');
  assert.equal(payload.estado_sistema.catalogo_y_boveda_verificados, true);
  assert.equal(payload.estado_sistema.escudo_antiban_aprobado, true);
  assert.equal(payload.persistencia_db_json.guardar_inmediatamente, true);
  assert.equal(payload.persistencia_db_json.intervalo_autoguardado_minutos, 5);
  assert.equal(payload.persistencia_db_json.estrategia, 'ATOMIC_REPLACE_AND_REMOTE_SYNC');
  assert.equal(payload.persistencia_db_json.archivo_destino, 'gamerecharges_db.json');
  assert.equal(payload.persistencia_db_json.base_datos_fusionada_completa.ultimo_tema_usado, 'DORADO_VIP');
  assert.equal(payload.persistencia_db_json.base_datos_fusionada_completa.usuarios_registrados.length, 1);
});
