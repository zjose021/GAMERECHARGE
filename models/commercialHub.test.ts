import test from 'node:test';
import assert from 'node:assert/strict';

const {
  extractPlanDurationLabel,
  buildOnDemandWhatsappOrder,
  calculateCustomComboQuote,
  buildComboBuilderCatalog,
  buildMonthlyVsAnnualComparison,
  buildCartCrossSellSuggestions,
  normalizeStockAlertEntry,
  executeTicketVaultSwap,
  buildVaultAndStockHealthRadar,
} = require('./commercialHub');

test('extractPlanDurationLabel extracts human duration from package names', () => {
  assert.equal(extractPlanDurationLabel('1 Perfil Mensual'), '1 Mes (30 días)');
  assert.equal(extractPlanDurationLabel('1 Perfil Anual 4K'), '1 Año (12 meses)');
  assert.equal(extractPlanDurationLabel('Plan Trimestral 3 Meses'), '3 Meses');
  assert.equal(extractPlanDurationLabel('Licencia Permanente Windows 11 Pro'), 'Licencia Permanente');
});

test('buildOnDemandWhatsappOrder creates direct WhatsApp link with product, time, price, and QR request', () => {
  const res = buildOnDemandWhatsappOrder({
    productName: 'Netflix Ultra HD',
    packageName: '1 Perfil Anual',
    priceBs: 144,
    whatsappNumber: '74652185',
  });

  assert.equal(res.phone, '59174652185');
  assert.ok(res.message.includes('Netflix Ultra HD'));
  assert.ok(res.message.includes('1 Perfil Anual'));
  assert.ok(res.message.includes('144,00 Bs'));
  assert.ok(res.message.toLowerCase().includes('qr'));
  assert.ok(res.whatsappUrl.startsWith('https://wa.me/59174652185?text='));
  assert.ok(decodeURIComponent(res.whatsappUrl).includes('144,00 Bs'));
});

test('calculateCustomComboQuote applies automatic tiered discounts (-8, -15, -25 Bs) with 35% safety cap', () => {
  const one = calculateCustomComboQuote([{ gameName: 'Netflix', packageName: '1 Perfil', priceBs: 15 }]);
  assert.equal(one.discountBs, 0);
  assert.equal(one.finalTotalBs, 15);

  const duo = calculateCustomComboQuote([
    { gameName: 'Netflix', packageName: '1 Perfil Anual', priceBs: 144 },
    { gameName: 'Spotify', packageName: 'Cuenta Completa 1 Mes', priceBs: 50 },
  ]);
  assert.equal(duo.tierKey, 'duo');
  assert.equal(duo.discountBs, 8);
  assert.equal(duo.finalTotalBs, 186);

  const trio = calculateCustomComboQuote([
    { gameName: 'Netflix', priceBs: 144 },
    { gameName: 'Spotify', priceBs: 50 },
    { gameName: 'YouTube', priceBs: 150 },
  ]);
  assert.equal(trio.tierKey, 'trio');
  assert.equal(trio.discountBs, 15);
  assert.equal(trio.finalTotalBs, 329);

  const mega = calculateCustomComboQuote([
    { gameName: 'Netflix', priceBs: 144 },
    { gameName: 'Spotify', priceBs: 50 },
    { gameName: 'YouTube', priceBs: 150 },
    { gameName: 'Canva Pro', priceBs: 75 },
  ]);
  assert.equal(mega.tierKey, 'mega');
  assert.equal(mega.discountBs, 25);
  assert.equal(mega.finalTotalBs, 394);

  // Safety cap check on very cheap items (2 items totaling 10 Bs -> max 35% = 3.50 Bs, never negative)
  const cheapDuo = calculateCustomComboQuote([
    { gameName: 'Item A', priceBs: 5 },
    { gameName: 'Item B', priceBs: 5 },
  ]);
  assert.equal(cheapDuo.discountBs, 3.5);
  assert.equal(cheapDuo.finalTotalBs, 6.5);
});

test('buildMonthlyVsAnnualComparison calculates annual savings and daily cost for streaming', () => {
  const cmp = buildMonthlyVsAnnualComparison({
    slug: 'netflix',
    name: 'Netflix Ultra HD',
    section: 'streaming',
    packages: [
      { id: 'nf-1m', name: '1 Perfil Mensual', priceBs: 15 },
      { id: 'nf-1y', name: '1 Perfil Anual', priceBs: 144 },
    ],
  });

  assert.ok(cmp);
  assert.equal(cmp.hasAnnualComparison, true);
  assert.equal(cmp.recommendedPackageId, 'nf-1y');
  assert.equal(cmp.savingsBs, 38.5); // 15 * (365/30) = 182.50 - 144 = 38.50
  assert.ok(cmp.dailyCostBs > 0 && cmp.dailyCostBs < 0.5);
});

test('buildComboBuilderCatalog and buildCartCrossSellSuggestions return valid storefront options', () => {
  const sampleProducts = [
    { slug: 'netflix', name: 'Netflix', section: 'streaming', stockCount: 2, packages: [{ id: 'p1', name: '1 Perfil Anual', priceBs: 144 }] },
    { slug: 'spotify', name: 'Spotify', section: 'streaming', stockCount: 0, inStock: false, packages: [{ id: 'p2', name: '1 Mes', priceBs: 50 }] },
    { slug: 'youtube-premium', name: 'YouTube', section: 'streaming', stockCount: 5, packages: [{ id: 'p3', name: '1 Año', priceBs: 150 }] },
  ];

  const comboItems = buildComboBuilderCatalog(sampleProducts);
  assert.equal(comboItems.length, 3);
  assert.equal(comboItems.find((i: any) => i.gameSlug === 'spotify').isOnDemand, true);

  const crossSell = buildCartCrossSellSuggestions(sampleProducts, ['netflix']);
  // Spotify is out of stock so cross-sell should only suggest in-stock YouTube
  assert.equal(crossSell.length, 1);
  assert.equal(crossSell[0].gameSlug, 'youtube-premium');
});

test('normalizeStockAlertEntry validates WhatsApp and builds persistent waiting list item', () => {
  const bad = normalizeStockAlertEntry({ whatsapp: '123', productSlug: 'netflix' });
  assert.equal(bad.ok, false);

  const good = normalizeStockAlertEntry({
    whatsapp: '74652185',
    productSlug: 'netflix',
    productName: 'Netflix Ultra HD',
    packageName: '1 Perfil Anual',
    priceBs: 144,
    customerName: 'Carlos',
  });
  assert.equal(good.ok, true);
  assert.equal(good.alert.whatsapp, '59174652185');
  assert.equal(good.alert.status, 'pendiente');
});

test('executeTicketVaultSwap atomically replaces fallen profile, updates order, and resolves warranty ticket', () => {
  const vault = [
    {
      id: 'v-old',
      platform: 'Netflix Ultra HD',
      email: 'caida@test.com',
      password: 'old',
      profiles: [{ slotNumber: 1, profileName: 'Perfil 1', pin: '1111', status: 'ocupado', assignedOrderCode: '#GR-1001', assignedUserNick: 'Mateo' }],
    },
    {
      id: 'v-new',
      platform: 'Netflix Ultra HD',
      email: 'nueva@test.com',
      password: 'freshPassword123',
      profiles: [{ slotNumber: 2, profileName: 'Perfil 2', pin: '4321', status: 'libre' }],
    },
  ];
  const orders = [
    { id: 'ord-1', code: '#GR-1001', deliveredCredentials: 'Correo: caida@test.com | Perfil: Perfil 1' },
  ];
  const tickets = [
    {
      id: 'wt-1',
      ticketCode: 'GAR-GR-1001',
      orderId: 'ord-1',
      orderCode: '#GR-1001',
      userNick: 'Mateo',
      whatsapp: '70011223',
      gameName: 'Netflix Ultra HD',
      deliveredCredentials: 'Correo: caida@test.com | Perfil: Perfil 1',
      status: 'abierto',
    },
  ];

  const swap = executeTicketVaultSwap(vault, orders, tickets, {
    ticketId: 'wt-1',
    vaultSelection: 'v-new::2',
    adminNick: 'Jhoel',
  });

  assert.equal(swap.ok, true);
  assert.equal(vault[0].profiles[0].status, 'caida_garantia');
  assert.equal(vault[1].profiles[0].status, 'ocupado');
  assert.equal(vault[1].profiles[0].assignedOrderCode, '#GR-1001');
  assert.ok(orders[0].deliveredCredentials.includes('nueva@test.com'));
  assert.equal(tickets[0].status, 'resuelto');
  assert.ok(swap.whatsappDeliveryUrl.startsWith('https://wa.me/59170011223?text='));
});

test('buildVaultAndStockHealthRadar flags A pedido (0), critical (<=2), healthy products, and waiting alerts', () => {
  const radar = buildVaultAndStockHealthRadar({
    products: [
      { slug: 'netflix', name: 'Netflix', section: 'streaming', stockCount: 0, inStock: false, packages: [{ priceBs: 144 }] },
      { slug: 'spotify', name: 'Spotify', section: 'streaming', stockCount: 1, inStock: true, packages: [{ priceBs: 50 }] },
      { slug: 'free-fire', name: 'Free Fire', section: 'games', stockCount: 50, inStock: true, packages: [{ priceBs: 15 }] },
    ],
    streamingVault: [
      { id: 'v1', platform: 'Spotify Premium', expiresAt: new Date(Date.now() + 2 * 86400000).toISOString(), profiles: [{ slotNumber: 1, status: 'libre' }] },
    ],
    stockAlerts: [
      { id: 'sa1', productSlug: 'netflix', productName: 'Netflix', whatsapp: '74652185', status: 'pendiente', priceBs: 144 },
    ],
  });

  assert.equal(radar.summary.onDemandCount, 1);
  assert.equal(radar.summary.lowStockCount, 1);
  assert.equal(radar.summary.healthyCount, 1);
  assert.equal(radar.summary.vaultExpiringSoonCount, 1);
  assert.equal(radar.summary.pendingStockAlertsCount, 1);
  assert.equal(radar.rows[0].slug, 'netflix');
  assert.equal(radar.rows[0].healthTier, 'a_pedido');
  assert.equal(radar.rows[0].waitingAlertsCount, 1);
});
