import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildNeonBentoPosterSvg,
  generateNeonBentoPromoPoster,
  buildQuickDeliveryWhatsappMessage,
  buildWeekendStockForecast,
  buildMonthlyRenewalsCalendar,
  executeCounterQuickOrder,
} from './adminAiSuite';

const SAMPLE_PRODUCTS = [
  {
    slug: 'netflix',
    name: 'Netflix Ultra HD',
    section: 'streaming',
    image: '',
    stockCount: 3,
    packages: [
      { id: 'nf-1m', name: 'Perfil Individual · 1 Mes', priceBs: 15, gp: 15 },
      { id: 'nf-1y', name: 'Perfil Individual · Plan Anual (12 Meses)', priceBs: 144, gp: 144 },
      { id: 'nf-5p', name: 'Cuenta Completa (5 Perfiles) · Anual', priceBs: 600, gp: 600 },
    ],
  },
  {
    slug: 'spotify',
    name: 'Spotify Premium',
    section: 'streaming',
    image: '',
    stockCount: 2,
    packages: [
      { id: 'sp-1m', name: 'Cuenta Completa Individual · 1 Mes', priceBs: 50, gp: 50 },
    ],
  },
  {
    slug: 'free-fire',
    name: 'Free Fire',
    section: 'games',
    image: '',
    stockCount: 50,
    packages: [
      { id: 'ff-100', name: '100 Diamantes', priceBs: 10, gp: 10 },
    ],
  },
];

test('1. buildNeonBentoPosterSvg & generateNeonBentoPromoPoster produce 1080x1350 PNG and JPG for single product, combo, and flash sale', () => {
  const svg = buildNeonBentoPosterSvg({
    primaryProduct: {
      slug: 'netflix',
      name: 'Netflix Ultra HD',
      section: 'streaming',
      plans: [{ name: '1 Perfil Mensual', accountType: '1 Perfil Individual', durationLabel: '30 días', priceBs: 15 }],
    },
    flashSale: {
      flashBadge: 'SOLO POR HOY VIERNES',
      originalPriceBs: 30,
      offerPriceBs: 25,
      offerSubtitle: '2 PERFILES NETFLIX 4K',
    },
    settings: { whatsappNumber: '59174652185' },
  });

  assert.match(svg, /width="1080" height="1350"/);
  assert.match(svg, /SOLO POR HOY VIERNES/);
  assert.match(svg, /25,00/);
  assert.match(svg, /Antes: 30,00 Bs/);

  const poster = generateNeonBentoPromoPoster({
    productSlug: 'netflix',
    comboSlugs: ['spotify'],
    products: SAMPLE_PRODUCTS,
    settings: { whatsappNumber: '59174652185' },
  });

  assert.equal(poster.width, 1080);
  assert.equal(poster.height, 1350);
  assert.equal(poster.isCombo, true);
  assert.match(poster.pngUrl, /\.png$/);
  assert.match(poster.jpgUrl, /\.jpg$/);

  const pngFull = path.join(process.cwd(), 'public', poster.pngUrl.replace(/^\//, ''));
  const jpgFull = path.join(process.cwd(), 'public', poster.jpgUrl.replace(/^\//, ''));
  assert.equal(fs.existsSync(pngFull), true);
  assert.equal(fs.existsSync(jpgFull), true);
  assert.ok(fs.statSync(pngFull).size > 5000);
  assert.ok(fs.statSync(jpgFull).size > 5000);

  // Clean up test output files
  fs.unlinkSync(pngFull);
  fs.unlinkSync(jpgFull);
});

test('2. buildQuickDeliveryWhatsappMessage includes email, password, profile, PIN, expiry date, and no-password-change rules', () => {
  const res = buildQuickDeliveryWhatsappMessage({
    order: {
      code: '#GR-9001',
      userNick: 'Carlos',
      gameName: 'Netflix Ultra HD',
      packageName: '1 Perfil Anual',
      whatsapp: '74652185',
    },
    vaultMatch: {
      email: 'netflix.boveda@gmail.com',
      password: 'ClaveSegura2026!',
      profileLabel: 'Perfil 3',
      pin: '4821',
      expiresAt: '2027-11-29',
    },
    settings: { storeName: 'GAMERECHARGES' },
    mode: 'delivery',
  });

  assert.equal(res.hasCredentials, true);
  assert.match(res.message, /netflix\.boveda@gmail\.com/);
  assert.match(res.message, /ClaveSegura2026!/);
  assert.match(res.message, /Perfil 3/);
  assert.match(res.message, /4821/);
  assert.match(res.message, /29\/11\/2027/);
  assert.match(res.message, /No cambiar contraseña/i);
  assert.match(res.whatsappUrl, /^https:\/\/wa\.me\/59174652185\?text=/);
});

test('3. buildWeekendStockForecast analyzes Mon-Thu sales vs free vault slots and builds Friday restock recommendation', () => {
  // Choose a Friday reference date: 2026-11-27T18:00:00Z (Bolivia Friday 14:00)
  const fridayRef = new Date('2026-11-27T18:00:00Z');
  // Mon-Thu orders in that week (Nov 23, 24, 25, 26)
  const orders = [
    { gameName: 'Netflix Ultra HD', gameSlug: 'netflix', status: 'entregado', createdAt: '2026-11-23T16:00:00Z' },
    { gameName: 'Netflix Ultra HD', gameSlug: 'netflix', status: 'entregado', createdAt: '2026-11-24T16:00:00Z' },
    { gameName: 'Netflix Ultra HD', gameSlug: 'netflix', status: 'entregado', createdAt: '2026-11-25T16:00:00Z' },
    { gameName: 'Netflix Ultra HD', gameSlug: 'netflix', status: 'entregado', createdAt: '2026-11-25T19:00:00Z' },
    { gameName: 'Netflix Ultra HD', gameSlug: 'netflix', status: 'entregado', createdAt: '2026-11-26T16:00:00Z' },
    { gameName: 'Spotify Premium', gameSlug: 'spotify', status: 'entregado', createdAt: '2026-11-24T17:00:00Z' },
    { gameName: 'Spotify Premium', gameSlug: 'spotify', status: 'entregado', createdAt: '2026-11-25T17:00:00Z' },
    { gameName: 'Spotify Premium', gameSlug: 'spotify', status: 'entregado', createdAt: '2026-11-26T17:00:00Z' },
  ];
  const streamingVault = [
    {
      serviceName: 'Netflix Ultra HD',
      productSlug: 'netflix',
      totalSlots: 5,
      providerCostBs: 67.86,
      profiles: [
        { status: 'ocupado' },
        { status: 'ocupado' },
        { status: 'ocupado' },
        { status: 'ocupado' },
        { status: 'libre' }, // only 1 free slot
      ],
    },
  ];

  const forecast = buildWeekendStockForecast({
    orders,
    manualRenewals: [],
    streamingVault,
    products: SAMPLE_PRODUCTS,
    nowDate: fridayRef,
  });

  assert.equal(forecast.isFridayAlertWindow, true);
  assert.match(forecast.headline, /Para este fin de semana necesitarás/);
  assert.match(forecast.headline, /Netflix 4K/);
  const nfRow = forecast.items.find((it: any) => it.key === 'netflix');
  assert.ok(nfRow);
  assert.equal(nfRow.monThuSales, 5);
  assert.equal(nfRow.projectedWeekendNeed, 7); // ceil(5 * 1.35) = 7
  assert.equal(nfRow.availableStock, 1);
  assert.equal(nfRow.deficitToBuy, 6);
});

test('4. buildMonthlyRenewalsCalendar aggregates daily profile expirations and Bs collectible accurately', () => {
  const calendar = buildMonthlyRenewalsCalendar({
    manualRenewals: [
      {
        id: 'r1',
        clientName: 'Ana',
        clientPhone: '71111111',
        productName: 'Netflix Ultra HD',
        salePriceBs: 144,
        expiresAt: '2026-11-15',
        status: 'activo',
      },
      {
        id: 'r2',
        clientName: 'Luis',
        clientPhone: '72222222',
        productName: 'Spotify Premium',
        salePriceBs: 50,
        expiresAt: '2026-11-15',
        status: 'activo',
      },
    ],
    streamingVault: [
      {
        id: 'v1',
        serviceName: 'YouTube Premium',
        salePricePerSlotBs: 150,
        profiles: [
          {
            profileIndex: 1,
            label: 'Cuenta 1',
            status: 'ocupado',
            clientName: 'Marco',
            clientPhone: '73333333',
            expiresAt: '2026-11-22',
          },
        ],
      },
    ],
    year: 2026,
    month: 11,
    nowDate: new Date('2026-11-15T15:00:00Z'),
  });

  assert.equal(calendar.monthLabel, 'Noviembre 2026');
  assert.equal(calendar.daysInMonth, 30);
  assert.equal(calendar.totalProfilesMonth, 3);
  assert.equal(calendar.totalCollectibleBs, 344);
  const day15 = calendar.days.find((d: any) => d.day === 15);
  assert.ok(day15);
  assert.equal(day15.isToday, true);
  assert.equal(day15.count, 2);
  assert.equal(day15.totalBs, 194);
  assert.equal(calendar.busiestDay.day, 15);
});

test('5. executeCounterQuickOrder claims free vault profile, issues QR invoice, awards GamerPoints, and prepares WhatsApp message', () => {
  const mockDb: any = {
    settings: { storeName: 'GAMERECHARGES', whatsappNumber: '59174652185', usdExchangeRate: 12.3 },
    products: JSON.parse(JSON.stringify(SAMPLE_PRODUCTS)),
    users: [
      { id: 'u1', nick: 'PedroGamer', email: 'pedro@test.com', whatsapp: '59176543210', gamerPoints: 20 },
    ],
    streamingVault: [
      {
        id: 'vault-nf-1',
        serviceName: 'Netflix Ultra HD',
        productSlug: 'netflix',
        email: 'vip.netflix@gmail.com',
        password: 'PassVault#99',
        totalSlots: 2,
        profiles: [
          { profileIndex: 1, label: 'Perfil 1', pin: '1111', status: 'ocupado' },
          { profileIndex: 2, label: 'Perfil 2', pin: '2222', status: 'libre' },
        ],
      },
    ],
    orders: [],
    invoices: [],
    manualRenewals: [],
  };

  const result = executeCounterQuickOrder(mockDb, {
    productSlug: 'netflix',
    packageId: 'nf-1y',
    customerPhone: '76543210',
    paymentMethod: 'qr',
    adminNick: 'Jhoel',
    nowDate: new Date('2026-11-29T16:00:00Z'),
  });

  assert.equal(result.ok, true);
  assert.equal(result.claimedVault.email, 'vip.netflix@gmail.com');
  assert.equal(result.claimedVault.profileLabel, 'Perfil 2');
  assert.equal(result.claimedVault.pin, '2222');
  assert.equal(mockDb.streamingVault[0].profiles[1].status, 'ocupado');
  assert.equal(result.gpAwardedToUser, true);
  assert.equal(result.gpReward, 144);
  assert.equal(mockDb.users[0].gamerPoints, 164);
  assert.equal(mockDb.orders.length, 1);
  assert.equal(mockDb.invoices.length, 1);
  assert.equal(mockDb.manualRenewals.length, 1);
  assert.match(result.invoice.verificationCode, /^VER-/);
  assert.match(result.whatsappMessage, /vip\.netflix@gmail\.com/);
  assert.match(result.whatsappMessage, /2222/);
  assert.match(result.whatsappMessage, /GamerPoints acreditados: \+144 GP/);
  assert.match(result.receiptPdfUrl, /\?print=1#factura-oficial-ia$/);
});
