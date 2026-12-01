import test from 'node:test';
import assert from 'node:assert/strict';
import invoiceGen from './invoiceGenerator';

const {
  generateInvoiceNumber,
  buildInvoiceBaseData,
  calculateVaultIncidentsSummary,
  buildFeaturedFlashOffers,
} = invoiceGen;

test('generateInvoiceNumber creates sequential FAC-YYYY-XXXXXX codes', () => {
  assert.equal(generateInvoiceNumber([], 2026), 'FAC-2026-000001');
  assert.equal(
    generateInvoiceNumber([{ invoiceNumber: 'FAC-2026-000001' }, { invoiceNumber: 'FAC-2026-000014' }], 2026),
    'FAC-2026-000015'
  );
  assert.equal(
    generateInvoiceNumber([{ invoiceNumber: 'FAC-2025-000099' }], 2026),
    'FAC-2026-000001'
  );
});

test('buildInvoiceBaseData builds complete order invoice with accurate Bs and USD amounts', () => {
  const inv = buildInvoiceBaseData({
    order: {
      code: '#GR-7910',
      gameName: 'Netflix 4K Ultra HD',
      packageName: '1 Perfil Plan Anual (12 Meses)',
      amountBs: 144,
      originalPriceBs: 150,
      userNick: 'CarlosBO',
      userEmail: 'carlos@test.bo',
      whatsapp: '59170001234',
      playerId: 'carlos@test.bo',
      paymentMethod: 'qr',
      status: 'entregado',
      gpEarnedTotal: 360,
    },
    settings: { usdExchangeRate: 12.3, whatsappNumber: '59174652185', cashierName: 'Jhoel' },
    existingInvoices: [{ invoiceNumber: 'FAC-2026-000005' }],
  });

  assert.match(inv.invoiceNumber, /^FAC-\d{4}-\d{6}$/);
  assert.equal(inv.orderCode, '#GR-7910');
  assert.equal(inv.financials.totalBs, 144);
  assert.equal(inv.financials.discountBs, 6);
  assert.equal(inv.financials.totalUsd, Number((144 / 12.3).toFixed(2)));
  assert.equal(inv.customer.name, 'CarlosBO');
  assert.match(inv.verificationCode, /^VER-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
  assert.ok(inv.warrantyClause.length > 20);
  assert.equal(inv.issuer.binanceAlias, 'xzjhoel');
});

test('buildInvoiceBaseData supports manual admin WhatsApp invoice generation', () => {
  const inv = buildInvoiceBaseData({
    manualInput: {
      customerName: 'María López',
      customerWhatsapp: '59171234567',
      productName: 'Spotify Premium',
      packageName: 'Cuenta Completa 1 Mes',
      quantity: 2,
      amountBs: 100,
      paymentMethod: 'binance',
    },
    settings: { usdExchangeRate: 12.3 },
    existingInvoices: [],
  });

  assert.equal(inv.source, 'manual');
  assert.equal(inv.items[0].quantity, 2);
  assert.equal(inv.items[0].unitPriceBs, 50);
  assert.equal(inv.financials.totalBs, 100);
  assert.equal(inv.payment.methodLabel, 'Binance Pay (USDT)');
});

test('calculateVaultIncidentsSummary deducts provider ban losses from net profit', () => {
  const summary = calculateVaultIncidentsSummary(
    [
      { provider: 'ResellMe', service: 'Netflix', affectedCount: 2, costBs: 135.72 },
      { provider: 'Luvime', service: 'Spotify', affectedCount: 1, costBs: 47.46 },
      { provider: 'ResellMe', service: 'Netflix', affectedCount: 1, costBs: 67.86 },
    ],
    1000,
    12.3
  );

  assert.equal(summary.incidentsCount, 3);
  assert.equal(summary.totalAffectedCount, 4);
  assert.equal(summary.totalLossBs, 251.04);
  assert.equal(summary.netProfitAfterIncidentsBs, 748.96);
  assert.equal(summary.byProvider[0].provider, 'ResellMe');
  assert.equal(summary.byProvider[0].lossBs, 203.58);
});

test('buildFeaturedFlashOffers returns real products with category themes and positive savings', () => {
  const sampleProducts = [
    {
      slug: 'netflix',
      name: 'Netflix 4K',
      section: 'streaming',
      image: '/img/nf.png',
      packages: [{ name: '1 Perfil Anual', priceBs: 144, flashDiscountPct: 10 }],
    },
    {
      slug: 'free-fire',
      name: 'Free Fire',
      section: 'games',
      image: '/img/ff.png',
      packages: [{ name: '520 Diamantes', priceBs: 52 }],
    },
  ];
  const offers = buildFeaturedFlashOffers(sampleProducts, 12.3, 6);
  assert.equal(offers.length, 2);
  assert.equal(offers[0].slug, 'netflix');
  assert.equal(offers[0].priceBs, 129.6);
  assert.ok(offers[0].savingsBs > 0);
  assert.equal(offers[1].theme.label, 'VIDEOJUEGOS');
});
