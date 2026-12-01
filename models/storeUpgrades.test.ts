import test from 'node:test';
import assert from 'node:assert/strict';
import storeUpgrades from './storeUpgrades';

const {
  verifyOfficialInvoiceCode,
  buildRepeatPurchaseUrl,
  checkDuplicateReceiptReference,
  isCouponExpired,
  getActiveFlashCoupon,
  sanitizeCsvCell,
  buildAccountingClosureReport,
  buildPurchaseStreakBannerInfo,
  createWarrantySupportTicket,
  buildStreamingRenewalRadar,
  buildAdminVisualAnalytics,
} = storeUpgrades;

test('verifyOfficialInvoiceCode verifies FAC and VER codes while masking private details', () => {
  const mockDb = {
    invoices: [
      {
        invoiceNumber: 'FAC-2026-000001',
        verificationCode: 'VER-E70D-7A79-36AA',
        orderCode: '#GR-7910',
        issuedAtDisplay: '28/10/2026 · 18:39:55 BOT',
        totalBs: 10,
        totalUsd: 0.81,
        customer: {
          nick: 'marctec',
          destination: 'marcosebastian595@gmail.com',
        },
        payment: {
          methodLabel: 'QR Simple Bolivia / Yape',
          reference: '28102026295398',
        },
      },
    ],
    orders: [],
  };

  const byFac = verifyOfficialInvoiceCode(mockDb, 'fac-2026-000001');
  assert.equal(byFac.found, true);
  assert.equal(byFac.invoice.invoiceNumber, 'FAC-2026-000001');
  assert.equal(byFac.invoice.totalBs, 10);
  assert.equal(byFac.invoice.customerDestinationMasked, 'mar***@gmail.com');

  const byVer = verifyOfficialInvoiceCode(mockDb, 'VER-E70D-7A79-36AA');
  assert.equal(byVer.found, true);
  assert.equal(byVer.invoice.orderCode, '#GR-7910');

  const missing = verifyOfficialInvoiceCode(mockDb, 'FAC-9999-000000');
  assert.equal(missing.found, false);
});

test('buildRepeatPurchaseUrl encodes packageId, packageName, playerId and whatsapp', () => {
  const url = buildRepeatPurchaseUrl(
    {
      code: '#GR-5501',
      gameSlug: 'free-fire',
      packageId: 'ff-310',
      packageName: '310 Diamantes',
      playerId: '1948291042',
      whatsapp: '59170001111',
    },
    ''
  );
  assert.ok(url);
  assert.ok(url.startsWith('/juego/free-fire?'));
  assert.ok(url.includes('repeatOrder=%23GR-5501'));
  assert.ok(url.includes('packageId=ff-310'));
  assert.ok(url.includes('playerId=1948291042'));
  assert.equal(buildRepeatPurchaseUrl({ gameSlug: 'creditos' }), null);
});

test('checkDuplicateReceiptReference detects reused QR transaction codes across orders', () => {
  const orders = [
    { id: 'ord-1', code: '#GR-1001', receiptReference: 'YAPE-99887766' },
    { id: 'ord-2', code: '#GR-1002', aiVerification: { detectedReference: 'BNB-55443322' } },
  ];

  const dup = checkDuplicateReceiptReference(orders, 'yape-99887766', 'ord-3');
  assert.equal(dup.isDuplicate, true);
  assert.equal(dup.matchedOrderCode, '#GR-1001');

  const selfCheck = checkDuplicateReceiptReference(orders, 'YAPE-99887766', 'ord-1');
  assert.equal(selfCheck.isDuplicate, false);

  const unique = checkDuplicateReceiptReference(orders, 'UNICO-11223344', 'ord-3');
  assert.equal(unique.isDuplicate, false);
});

test('getActiveFlashCoupon selects active unexpired flash coupon and ignores expired or exhausted ones', () => {
  const now = new Date('2026-11-23T15:00:00Z').getTime();
  const coupons = [
    {
      id: 'c1',
      code: 'EXPIRADO',
      active: true,
      isFlash: true,
      discountType: 'fixed_bs',
      discountValue: 10,
      expiresAt: '2026-11-22T10:00:00Z',
    },
    {
      id: 'c2',
      code: 'AGOTADO',
      active: true,
      isFlash: true,
      discountType: 'percentage',
      discountValue: 15,
      maxUses: 5,
      usedCount: 5,
      expiresAt: '2026-11-25T10:00:00Z',
    },
    {
      id: 'c3',
      code: 'FLASH24H',
      active: true,
      isFlash: true,
      discountType: 'percentage',
      discountValue: 10,
      maxUses: 20,
      usedCount: 3,
      expiresAt: '2026-11-24T15:00:00Z',
      flashBannerText: 'Promo 24h Streaming y Software',
    },
  ];

  assert.equal(isCouponExpired(coupons[0], now), true);
  const active = getActiveFlashCoupon(coupons, now);
  assert.ok(active);
  assert.equal(active.code, 'FLASH24H');
  assert.equal(active.remainingUses, 17);
});

test('buildAccountingClosureReport calculates breakdown, deducts incidents, and prevents CSV formula injection', () => {
  assert.equal(sanitizeCsvCell('=CMD()'), `"'=CMD()"`);
  assert.equal(sanitizeCsvCell('+100'), `"'+100"`);

  const now = new Date('2026-11-23T18:00:00Z'); // 2026-11-23 in America/La_Paz
  const mockDb = {
    settings: { usdExchangeRate: 12.3 },
    orders: [
      {
        code: '#GR-9001',
        createdAt: '2026-11-23T15:00:00Z',
        deliveredAt: '2026-11-23T15:05:00Z',
        status: 'entregado',
        userNick: '=EvilFormula',
        amountBs: 100,
        providerCostBs: 70,
        paymentMethod: 'qr',
        invoice: { invoiceNumber: 'FAC-2026-000010' },
      },
      {
        code: '#GR-9002',
        createdAt: '2026-11-10T15:00:00Z',
        deliveredAt: '2026-11-10T15:05:00Z',
        status: 'entregado',
        userNick: 'Ana',
        amountBs: 50,
        providerCostBs: 35,
        paymentMethod: 'binance',
      },
    ],
    invoices: [{ invoiceNumber: 'FAC-2026-000010', issuedAt: '2026-11-23T15:06:00Z' }],
    vaultIncidents: [
      { createdAt: '2026-11-23T16:00:00Z', serviceName: 'Netflix', accountLabel: 'N1', reason: 'Baneo', lossBs: 12 },
    ],
  };

  const todayReport = buildAccountingClosureReport(mockDb, { period: 'hoy', nowDate: now });
  assert.equal(todayReport.summary.deliveredCount, 1);
  assert.equal(todayReport.summary.qrTotalBs, 100);
  assert.equal(todayReport.summary.totalIncidentLossBs, 12);
  assert.equal(todayReport.summary.netProfitAfterIncidentsBs, 18); // (100 - 70) - 12
  assert.ok(todayReport.csvContent.startsWith('\uFEFF'));
  assert.ok(todayReport.csvContent.includes(`"'=EvilFormula"`));

  const monthReport = buildAccountingClosureReport(mockDb, { period: 'mes', nowDate: now });
  assert.equal(monthReport.summary.deliveredCount, 2);
  assert.equal(monthReport.summary.binanceTotalBs, 50);
  assert.equal(monthReport.summary.netProfitAfterIncidentsBs, 33); // (150 - 105) - 12
});

test('buildPurchaseStreakBannerInfo calculates progress towards 3-order 5 Bs bonus milestone', () => {
  const guest = buildPurchaseStreakBannerInfo(null, []);
  assert.equal(guest.authenticated, false);
  assert.equal(guest.ordersRemaining, 3);

  const userWith2 = { id: 'u1', nick: 'Leo', email: 'leo@test.bo', rechargeStreak: 2, claimedStreakCycles: 0 };
  const twoOrders = [
    { userId: 'u1', status: 'entregado', amountBs: 25 },
    { userId: 'u1', status: 'entregado', amountBs: 35 },
  ];
  const progress2 = buildPurchaseStreakBannerInfo(userWith2, twoOrders);
  assert.equal(progress2.ordersRemaining, 1);
  assert.equal(progress2.canClaimStreakBonus, false);
  assert.ok(progress2.headline.includes('Te falta solo 1 compra'));

  const threeOrders = [...twoOrders, { userId: 'u1', status: 'entregado', amountBs: 50 }];
  const progress3 = buildPurchaseStreakBannerInfo({ ...userWith2, rechargeStreak: 3 }, threeOrders);
  assert.equal(progress3.canClaimStreakBonus, true);
  assert.equal(progress3.ordersRemaining, 0);
  assert.equal(progress3.progressPct, 100);
});

test('createWarrantySupportTicket creates a valid ticket linked to an order', () => {
  const order = {
    id: 'ord-55',
    code: '#GR-5500',
    userId: 'u1',
    userNick: 'Carlos',
    whatsapp: '59171234567',
    gameSlug: 'netflix',
    gameName: 'Netflix 4K',
    packageName: '1 Perfil Mensual',
    playerId: 'carlos@mail.com',
    amountBs: 35,
  };
  const res = createWarrantySupportTicket({
    order,
    user: { id: 'u1', nick: 'Carlos' },
    issueType: 'codigo_hogar',
    description: 'Mi TV pide actualizar hogar Netflix',
  });
  assert.equal(res.ok, true);
  assert.equal(res.ticket.orderCode, '#GR-5500');
  assert.equal(res.ticket.issueType, 'codigo_hogar');
  assert.equal(res.ticket.status, 'abierto');
  assert.ok(res.ticket.ticketCode.startsWith('GAR-GR-5500-'));
});

test('buildStreamingRenewalRadar and buildAdminVisualAnalytics compute renewals and charts accurately', () => {
  const now = new Date('2026-11-26T14:00:00Z');
  const mockDb = {
    settings: { whatsappNumber: '59174652185' },
    products: [
      { slug: 'netflix', name: 'Netflix 4K', section: 'streaming', packages: [{ priceBs: 35 }] },
      { slug: 'free-fire', name: 'Free Fire', section: 'games', packages: [{ priceBs: 20 }] },
    ],
    manualRenewals: [
      {
        id: 'mr-1',
        customerName: 'Marco',
        whatsapp: '70011223',
        platform: 'Netflix 4K',
        profileAssigned: 'Perfil 2',
        salePriceBs: 35,
        status: 'activo',
        expiresAt: '2026-11-28T14:00:00Z', // 2 days left
      },
    ],
    orders: [
      {
        id: 'o-1',
        code: '#GR-7001',
        status: 'entregado',
        userNick: 'Ana',
        whatsapp: '59179988776',
        gameSlug: 'netflix',
        gameName: 'Netflix 4K',
        packageName: '1 Mes',
        amountBs: 35,
        providerCostBs: 20,
        deliveredAt: '2026-10-29T23:00:00Z', // expires ~2026-11-28 (2 days left)
      },
      {
        id: 'o-2',
        code: '#GR-7002',
        status: 'entregado',
        userNick: 'Pedro',
        gameSlug: 'free-fire',
        gameName: 'Free Fire',
        packageName: '310 Diamantes',
        amountBs: 30,
        providerCostBs: 22,
        deliveredAt: '2026-11-26T00:30:00Z', // 20:30 BOT on 2026-11-25 (noche pico)
      },
    ],
  };

  const radar = buildStreamingRenewalRadar(mockDb, { nowMs: now.getTime(), daysThreshold: 7 });
  assert.equal(radar.summary.dueIn3DaysCount, 2);
  assert.ok(radar.items[0].whatsappUrl.includes('https://wa.me/59170011223?text='));

  const analytics = buildAdminVisualAnalytics(mockDb, { nowDate: now });
  assert.equal(analytics.dailySeries.length, 7);
  assert.ok(analytics.categories.length >= 2);
  assert.equal(analytics.topCategory.key, 'streaming');
  assert.equal(analytics.topCategory.profitBs, 15);
});

test('fuzzySearchCatalog tolerates gamer and Spanish typos (#10)', () => {
  const { fuzzySearchCatalog } = require('./storeUpgrades');
  const catalog = [
    { slug: 'free-fire', name: 'Free Fire', category: 'Battle Royale', section: 'games', packagesText: '100 Diamantes 310 Diamantes' },
    { slug: 'netflix', name: 'Netflix 4K', category: 'Streaming', section: 'streaming', packagesText: '1 Mes 1 Año' },
    { slug: 'roblox', name: 'Roblox', category: 'Sandbox', section: 'games', packagesText: '400 Robux 800 Robux' },
    { slug: 'spotify', name: 'Spotify Premium', category: 'Música', section: 'streaming', packagesText: 'Cuenta Completa' },
  ];

  assert.equal(fuzzySearchCatalog(catalog, 'fri fair')[0].slug, 'free-fire');
  assert.equal(fuzzySearchCatalog(catalog, 'neflis')[0].slug, 'netflix');
  assert.equal(fuzzySearchCatalog(catalog, 'robox')[0].slug, 'roblox');
  assert.equal(fuzzySearchCatalog(catalog, 'espotifai')[0].slug, 'spotify');
  assert.equal(fuzzySearchCatalog(catalog, 'netflx')[0].slug, 'netflix');
});

test('buildOrderWaitQueueInfo sorts oldest first and flags >5 min SLA (#21)', () => {
  const { buildOrderWaitQueueInfo, buildWhatsappTemplateUrl, getDefaultWhatsappQuickTemplates } = require('./storeUpgrades');
  const nowMs = Date.parse('2026-11-26T15:00:00Z');
  const orders = [
    { id: '1', code: '#GR-101', status: 'pendiente', userNick: 'Luis', gameName: 'Free Fire', createdAt: '2026-11-26T14:58:00Z' }, // 2 min
    { id: '2', code: '#GR-100', status: 'pendiente', userNick: 'Carla', gameName: 'Netflix', createdAt: '2026-11-26T14:48:00Z' }, // 12 min
    { id: '3', code: '#GR-099', status: 'entregado', userNick: 'Juan', gameName: 'Roblox', createdAt: '2026-11-26T14:00:00Z' },
  ];

  const q = buildOrderWaitQueueInfo(orders, nowMs, 5);
  assert.equal(q.pendingCount, 2);
  assert.equal(q.overdueCount, 1);
  assert.equal(q.queue[0].code, '#GR-100');
  assert.equal(q.queue[0].isOverdueSla, true);
  assert.equal(q.queue[1].isOverdueSla, false);

  const templates = getDefaultWhatsappQuickTemplates();
  assert.ok(templates.length >= 4);
  const wa = buildWhatsappTemplateUrl('70012345', templates[0].body, {
    cliente: 'Carla',
    codigo: '#GR-100',
    producto: 'Netflix',
    monto: '35.00',
  });
  assert.ok(wa.url.startsWith('https://wa.me/59170012345?text='));
  assert.ok(wa.text.includes('Carla'));
  assert.ok(wa.text.includes('#GR-100'));
});

test('buildCustomerCrmProfiles and normalizeStoreAvailabilitySettings work accurately (#23, #24)', () => {
  const { buildCustomerCrmProfiles, normalizeStoreAvailabilitySettings } = require('./storeUpgrades');
  const db = {
    users: [{ id: 'u1', nick: 'Mateo', email: 'mateo@test.bo', whatsapp: '71112222', credits: 15, gamerPoints: 300 }],
    orders: [
      { id: 'o1', code: '#GR-1', status: 'entregado', userEmail: 'mateo@test.bo', userNick: 'Mateo', gameName: 'Netflix 4K', amountBs: 144, deliveredAt: '2026-11-20T12:00:00Z' },
      { id: 'o2', code: '#GR-2', status: 'entregado', userEmail: 'mateo@test.bo', userNick: 'Mateo', gameName: 'Netflix 4K', amountBs: 35, deliveredAt: '2026-11-25T12:00:00Z' },
    ],
    warrantyTickets: [{ id: 'wt1', userEmail: 'mateo@test.bo', orderCode: '#GR-1' }],
    customerCrmNotes: { 'mateo@test.bo': 'Prefiere pago por Yape' },
  };

  const crm = buildCustomerCrmProfiles(db);
  assert.equal(crm.length, 1);
  assert.equal(crm[0].totalSpentBs, 179);
  assert.equal(crm[0].deliveredCount, 2);
  assert.equal(crm[0].warrantyCount, 1);
  assert.equal(crm[0].favoriteProducts[0].name, 'Netflix 4K');
  assert.equal(crm[0].internalNote, 'Prefiere pago por Yape');

  const avail = normalizeStoreAvailabilitySettings({
    storeAvailability: { mode: 'reservations', etaText: 'Hoy 19:00 BOT' },
  });
  assert.equal(avail.isReservationsOnly, true);
  assert.equal(avail.etaText, 'Hoy 19:00 BOT');
  assert.ok(avail.bannerMessage.includes('Solo Reservas'));
});

test('buildPersonalizedRenewalReminder, buildDailySalesGoalProgress and buildProductShortFaqs work accurately (#5, #7, #9)', () => {
  const {
    buildPersonalizedRenewalReminder,
    buildDailySalesGoalProgress,
    buildProductShortFaqs,
  } = require('./storeUpgrades');

  // #5 Personalized renewal reminder
  const rem = buildPersonalizedRenewalReminder(
    {
      clientName: 'Lucia',
      serviceName: 'Netflix 4K',
      packageName: '1 Perfil Mensual',
      expiresDateDisplay: '29/11/2026',
      daysLeft: 2,
      amountBs: 35,
      whatsapp: '70123456',
    },
    'Jhoel'
  );
  assert.ok(rem.whatsappUrl.startsWith('https://wa.me/59170123456?text='));
  assert.ok(rem.message.includes('Lucia'));
  assert.ok(rem.message.includes('Netflix 4K'));
  assert.ok(rem.message.includes('29/11/2026'));

  // #7 Daily sales goal progress (Bolivia UTC-4)
  const nowMs = new Date('2026-11-27T18:00:00Z').getTime(); // 14:00 BOT on 2026-11-27
  const orders = [
    { status: 'entregado', amountBs: 180, deliveredAt: '2026-11-27T15:00:00Z' }, // today BOT
    { status: 'entregado', amountBs: 120, deliveredAt: '2026-11-27T17:30:00Z' }, // today BOT
    { status: 'entregado', amountBs: 90, deliveredAt: '2026-11-26T18:00:00Z' }, // yesterday BOT
    { status: 'pendiente', amountBs: 50, createdAt: '2026-11-27T17:45:00Z' }, // pending today
  ];
  const goal = buildDailySalesGoalProgress(orders, { dailySalesGoalBs: 500 }, nowMs);
  assert.equal(goal.todayRevenueBs, 300);
  assert.equal(goal.todayOrdersCount, 2);
  assert.equal(goal.remainingBs, 200);
  assert.equal(goal.progressPct, 60);
  assert.equal(goal.isGoalMet, false);

  // #9 Product-specific short FAQs
  const ffFaqs = buildProductShortFaqs({ slug: 'free-fire', name: 'Free Fire', section: 'games' });
  assert.ok(ffFaqs.length >= 3);
  assert.ok(ffFaqs.some((f: any) => /contraseña/i.test(f.q)));

  const nfFaqs = buildProductShortFaqs({ slug: 'netflix', name: 'Netflix 4K', section: 'streaming' });
  assert.ok(nfFaqs.length >= 3);
  assert.ok(nfFaqs.some((f: any) => /hogar/i.test(f.q)));
});

test('category-specific and first-order-only coupons enforce restrictions (#6)', () => {
  const { calculateCouponDiscountForSection, isCustomerFirstOrder } = require('./economy');

  const streamOnlyCoupon = {
    code: 'STREAM10',
    active: true,
    discountType: 'fixed_bs',
    discountValue: 10,
    minPurchaseBs: 20,
    maxUses: 50,
    usedCount: 0,
    allowedCategory: 'streaming',
    firstOrderOnly: true,
  };

  // Fails on wrong category
  const wrongCat = calculateCouponDiscountForSection({
    coupon: streamOnlyCoupon,
    subtotalBs: 35,
    section: 'software',
    isFirstOrder: true,
  });
  assert.equal(wrongCat.ok, false);
  assert.ok(wrongCat.error.includes('Solo Streaming'));

  // Fails for returning customer
  const returningCustomer = calculateCouponDiscountForSection({
    coupon: streamOnlyCoupon,
    subtotalBs: 35,
    section: 'streaming',
    isFirstOrder: false,
  });
  assert.equal(returningCustomer.ok, false);
  assert.ok(returningCustomer.error.includes('primer pedido'));

  // Succeeds for first-time streaming buyer
  const validUse = calculateCouponDiscountForSection({
    coupon: streamOnlyCoupon,
    subtotalBs: 35,
    section: 'streaming',
    isFirstOrder: true,
  });
  assert.equal(validUse.ok, true);
  assert.equal(validUse.discountBs, 10);
  assert.equal(validUse.finalPriceBs, 25);

  // Explicit games-only coupon works on games
  const ffCoupon = {
    code: 'FF5',
    active: true,
    discountType: 'fixed_bs',
    discountValue: 5,
    minPurchaseBs: 15,
    allowedCategory: 'games',
    firstOrderOnly: false,
  };
  const validGame = calculateCouponDiscountForSection({
    coupon: ffCoupon,
    subtotalBs: 30,
    section: 'games',
    isFirstOrder: false,
  });
  assert.equal(validGame.ok, true);
  assert.equal(validGame.discountBs, 5);

  // First-order detector checks email/whatsapp/userId
  const priorOrders = [
    { status: 'entregado', userEmail: 'ana@test.bo', whatsapp: '59171234567' },
    { status: 'cancelado', userEmail: 'nuevo@test.bo', whatsapp: '59179999999' },
  ];
  assert.equal(isCustomerFirstOrder(priorOrders, { email: 'ana@test.bo' }), false);
  assert.equal(isCustomerFirstOrder(priorOrders, { email: 'nuevo@test.bo' }), true);
});

test('aiVideoStudio extracts exact Bs prices, profile vs full-account modality, 5-scene tutorial, and daily ask-first prompt', async () => {
  const {
    MIN_VIDEO_DURATION_SECONDS,
    MAX_VIDEO_DURATION_SECONDS,
    sanitizeAntiAiCopy,
    resolveProductForVideo,
    pickNextAutoProductForDailyVideo,
    buildDeterministicVideoPlan,
    buildDailyVideoPromptState,
    getBrandNeonTheme,
    buildSceneSvgFrame,
    formatWaitTimeLabel,
    updateVideoGenerationProgress,
    getVideoGenerationProgress,
  } = require('./aiVideoStudio');

  assert.ok(MIN_VIDEO_DURATION_SECONDS >= 35);
  assert.ok(MAX_VIDEO_DURATION_SECONDS <= 55);

  const mockProducts = [
    {
      slug: 'netflix',
      name: 'Netflix Ultra HD',
      section: 'streaming',
      image: '/images/games/netflix.jpg',
      packages: [
        { name: 'Perfil Individual · 1 Mes', priceBs: 15 },
        { name: 'Perfil Individual · Plan Anual (12 Meses)', priceBs: 144 },
        { name: 'Cuenta Completa (5 Perfiles) · Plan Anual (12 Meses)', priceBs: 600 },
      ],
    },
    {
      slug: 'spotify',
      name: 'Spotify Premium',
      section: 'streaming',
      image: '/images/games/spotify.jpg',
      packages: [
        { name: 'Cuenta Completa · 1 Mes', priceBs: 50 },
        { name: 'Cuenta Completa · 3 Meses', priceBs: 135 },
      ],
    },
  ];

  // 1) Parse Netflix prompt with 15 Bs 1 perfil mensual, 144 Bs 1 perfil anual, and 600 Bs 5 perfiles (cuenta completa) anual
  const resolved = resolveProductForVideo({
    ideaPrompt:
      'Hazme un video donde se muestre el producto Netflix con precio de 15 bs un perfil mensual 144 1 perfil anual y 600 bs 5 perfiles (cuenta completa) anual',
    products: mockProducts,
    settings: { whatsappNumber: '59174652185' },
  });
  assert.equal(resolved.slug, 'netflix');
  assert.equal(resolved.plans.length, 3);
  assert.equal(resolved.plans[0].priceBs, 15);
  assert.equal(resolved.plans[0].accountType, '1 Perfil Individual');
  assert.equal(resolved.plans[1].priceBs, 144);
  assert.equal(resolved.plans[1].accountType, '1 Perfil Individual');
  assert.equal(resolved.plans[2].priceBs, 600);
  assert.equal(resolved.plans[2].accountType, '5 Perfiles (Cuenta Completa)');
  assert.ok(resolved.whatsappDisplay.includes('74652185'));
  assert.ok(resolved.paymentMethodsText.includes('QR Simple'));

  // 2) Anti-AI copy sanitizer strips robotic clichés and emojis
  const cleaned = sanitizeAntiAiCopy('Eleva tu experiencia al siguiente nivel 🚀 — en nuestro ecosistema.');
  assert.ok(!/eleva|siguiente nivel|ecosistema|🚀|—/i.test(cleaned));

  // 3) Deterministic 5-scene video plan includes product prices, profile/full-account distinction, 3-step purchase tutorial, payment methods, and phone number
  const plan = buildDeterministicVideoPlan(resolved);
  assert.equal(plan.scenes.length, 5);
  assert.equal(plan.tutorialSteps.length, 3);
  assert.ok(plan.voiceoverScript.includes('15'));
  assert.ok(plan.voiceoverScript.includes('144'));
  assert.ok(plan.voiceoverScript.includes('600'));
  assert.ok(/QR Simple/i.test(plan.voiceoverScript));
  assert.ok(/Paso uno/i.test(plan.voiceoverScript));
  assert.ok(/siete cuatro seis cinco,?\s+dos uno ocho cinco|74652185/i.test(plan.voiceoverScript));

  // 4) Daily ask-first prompt state asks whether to create automatically or with a custom prompt
  const promptState = buildDailyVideoPromptState({
    products: mockProducts,
    aiVideos: [{ productSlug: 'netflix' }],
  });
  assert.equal(
    promptState.questionText,
    '¿Quieres crear un video automáticamente o deseas crearlo tú con un prompt?'
  );
  assert.equal(promptState.suggestedProductSlug, 'spotify');
  assert.ok(promptState.suggestedPlans[0].accountType.includes('Cuenta Completa'));

  // 5) Daily rotation picks a different product (Spotify) when Netflix was already generated recently
  const nextProd = pickNextAutoProductForDailyVideo({
    products: mockProducts,
    aiVideos: [{ productSlug: 'netflix' }],
  });
  assert.ok(nextProd);
  assert.equal(nextProd.slug, 'spotify');

  // 6) Progress tracker reports 1/100% to 100/100% and estimated wait time
  assert.equal(formatWaitTimeLabel(600), 'Tiempo de espera: ~10 minutos');
  assert.equal(formatWaitTimeLabel(15), 'Tiempo de espera: ~15 segundos');
  updateVideoGenerationProgress({
    active: true,
    percent: 1,
    stageLabel: 'Iniciando estudio IA...',
    etaSeconds: 16,
    productName: 'Netflix Ultra HD',
  });
  const liveProg = getVideoGenerationProgress();
  assert.equal(liveProg.fractionText, '1/100%');
  assert.ok(liveProg.etaText.includes('Tiempo de espera:'));

  // 7) Neon Cinema Bento Poster theme & SVG frame work for both Netflix and other store products (Spotify)
  const netflixTheme = getBrandNeonTheme(resolved);
  assert.equal(netflixTheme.brandWord, 'Netflix');
  assert.equal(netflixTheme.useNetflixAssets, true);
  const netflixSvg = buildSceneSvgFrame({
    sceneIndex: 0,
    totalScenes: 5,
    scene: plan.scenes[0],
    productInfo: resolved,
    productImageDataUri: null,
    subtitleSnippet: plan.scenes[0].spokenText,
    subFrameIndex: 0,
  });
  assert.ok(netflixSvg.includes('Noto Sans Display'));
  assert.ok(netflixSvg.includes('CÓMO COMPRAR EN 3 PASOS'));
  assert.ok(netflixSvg.includes('15 Bs'));
  assert.ok(netflixSvg.includes('144 Bs'));
  assert.ok(netflixSvg.includes('600 Bs'));
  assert.ok(netflixSvg.includes('100% ORIGINAL'));

  const spotifyResolved = resolveProductForVideo({
    productSlug: 'spotify',
    products: mockProducts,
    settings: { whatsappNumber: '59174652185' },
  });
  const spotifyTheme = getBrandNeonTheme(spotifyResolved);
  assert.equal(spotifyTheme.brandWord, 'Spotify');
  assert.equal(spotifyTheme.bright, '#1ed760');
});





