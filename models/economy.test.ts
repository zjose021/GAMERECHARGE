import test from 'node:test';
import assert from 'node:assert/strict';
import economy from './economy.js';

const {
  calculateGamerPoints,
  calculateDiscountFromGP,
  calculateOrderBreakdown,
  calculateVipProgress,
  calculateDailyStreakPoints,
  calculateRechargeStreakPoints,
  spinGamerWheel,
  generateGiftCode,
  generateReferralCode,
  getVipTier,
  calculateVipBonusGp,
  buildRealPurchaseProof,
  generateReceiptSignature,
  requiresManualFraudReview,
  isCouponAllowedForSection,
  calculateCouponDiscountForSection,
  formatAdminLastSeenLabel,
  calculateOrderWarrantyStatus,
  buildRecentCashierPaymentsTicker,
  getStreamingProfileRules,
  evaluateCartBudgetSufficiency,
  getOrGenerateCustomerPin,
  validateQuoteAppointmentInput,
  USD_EXCHANGE_RATE,
  formatBs,
} = economy;

test('Conversión de Puntos: Por cada 4 Bs gastados = +10 GamerPoints', () => {
  assert.equal(calculateGamerPoints(10), 25);
  assert.equal(calculateGamerPoints(29.5), 73);
  assert.equal(calculateGamerPoints(48.7), 121);
  assert.equal(calculateGamerPoints(90), 225);
  assert.equal(calculateGamerPoints(175), 437);
  assert.equal(calculateGamerPoints(430), 1075);
  assert.equal(calculateGamerPoints(24), 60);
});

test('Canje de GamerPoints: 10,000 GP = 1 Bs de descuento y desglose de compra', () => {
  assert.equal(calculateDiscountFromGP(5000), 0);
  assert.equal(calculateDiscountFromGP(10000), 1);
  assert.equal(calculateDiscountFromGP(35000), 3);
  assert.equal(calculateDiscountFromGP(300000), 30);

  const breakdown = calculateOrderBreakdown({
    priceBs: 29.5,
    userGamerPoints: 54000,
    useGpDiscount: true,
  });
  assert.equal(breakdown.discountBs, 5);
  assert.equal(breakdown.gpUsed, 50000);
  assert.equal(breakdown.finalPriceBs, 24.5);
  assert.equal(breakdown.gpEarnedBase, 73);
  assert.equal(breakdown.vipTier.key, 'diamante');
  assert.equal(breakdown.vipBonusGp, 14);
});

test('Idea 10: Cupones habilitados para Streaming, Software, Gift Cards y Web, pero rechazados en Videojuegos', () => {
  assert.equal(isCouponAllowedForSection('games'), false);
  assert.equal(isCouponAllowedForSection('account_recharge'), false);
  assert.equal(isCouponAllowedForSection('streaming'), true);
  assert.equal(isCouponAllowedForSection('software'), true);
  assert.equal(isCouponAllowedForSection('giftcards'), true);
  assert.equal(isCouponAllowedForSection('services'), true);

  const sampleCoupon = {
    code: 'DISCORD10',
    discountType: 'percentage',
    discountValue: 10,
    minPurchaseBs: 20,
    maxUses: 50,
    usedCount: 2,
    active: true,
  };

  const gameAttempt = calculateCouponDiscountForSection({
    coupon: sampleCoupon,
    subtotalBs: 100,
    section: 'games',
  });
  assert.equal(gameAttempt.ok, false);
  assert.equal(gameAttempt.discountBs, 0);

  const streamingAttempt = calculateCouponDiscountForSection({
    coupon: sampleCoupon,
    subtotalBs: 144,
    section: 'streaming',
  });
  assert.equal(streamingAttempt.ok, true);
  assert.equal(streamingAttempt.discountBs, 14.4);
  assert.equal(streamingAttempt.finalPriceBs, 129.6);
});


test('Niveles VIP Escalonados (Bronce, Plata, Oro, Diamante VIP) y bono de GP', () => {
  assert.equal(getVipTier(0).key, 'bronce');
  assert.equal(getVipTier(0).bonusPct, 0);
  assert.equal(getVipTier(5000).key, 'plata');
  assert.equal(getVipTier(5000).bonusPct, 5);
  assert.equal(getVipTier(15000).key, 'oro');
  assert.equal(getVipTier(15000).bonusPct, 10);
  assert.equal(getVipTier(30000).key, 'diamante');
  assert.equal(getVipTier(30000).bonusPct, 20);
  assert.equal(calculateVipBonusGp(200, 30000), 40);
});

test('Barra de progreso VIP hacia la meta de 30,000 GP', () => {
  assert.equal(calculateVipProgress(0), 0);
  assert.equal(calculateVipProgress(15000), 50);
  assert.equal(calculateVipProgress(30000), 100);
  assert.equal(calculateVipProgress(45000), 100);
});

test('Rachas diarias y de recargas siguen la fórmula exacta', () => {
  assert.equal(calculateDailyStreakPoints(1), 0);
  assert.equal(calculateDailyStreakPoints(2), 5);
  assert.equal(calculateDailyStreakPoints(3), 6);
  assert.equal(calculateDailyStreakPoints(10), 13);

  assert.equal(calculateRechargeStreakPoints(1), 1000);
  assert.equal(calculateRechargeStreakPoints(2), 300);
  assert.equal(calculateRechargeStreakPoints(3), 350);
  assert.equal(calculateRechargeStreakPoints(30), 1200);
});

test('GamerWheel entrega únicamente GamerPoints entre 10 y 1500 GP', () => {
  for (let i = 0; i < 25; i++) {
    const spin = spinGamerWheel();
    assert.equal(typeof spin.gpWon, 'number');
    assert.ok(spin.gpWon >= 10 && spin.gpWon <= 1500);
  }
});

test('Generador de Códigos de Regalo produce 8 letras mayúsculas y Filtro Anti-Fraude > 1000 Bs', () => {
  const code = generateGiftCode();
  assert.equal(code.length, 8);
  assert.match(code, /^[A-Z]{8}$/);

  const refCode = generateReferralCode('JoseJhoel', 'usr-1001');
  assert.ok(refCode.startsWith('SQUAD-JOSEJ'));

  assert.equal(requiresManualFraudReview(430), false);
  assert.equal(requiresManualFraudReview(1000), false);
  assert.equal(requiresManualFraudReview(1000.01), true);
  assert.equal(requiresManualFraudReview(1500), true);
});

test('Proofs de Compras Reales: SOLO acepta pedidos entregados y rechaza pendientes o pruebas', () => {
  const pendingOrder = {
    id: 'ord-1',
    code: '#GR-1001',
    userNick: 'JoseGamer',
    gameName: 'Free Fire',
    packageName: '310 Diamantes',
    amountBs: 29.5,
    status: 'pendiente',
  };
  assert.equal(buildRealPurchaseProof(pendingOrder), null);

  const testOrder = {
    ...pendingOrder,
    status: 'entregado',
    isTestNotification: true,
  };
  assert.equal(buildRealPurchaseProof(testOrder), null);

  const realCompletedOrder = {
    ...pendingOrder,
    status: 'entregado',
    modality: 'account',
    playerId: '1948291042',
    gpEarnedTotal: 1110,
    deliveredAt: '2026-10-25T16:00:00.000Z',
  };
  const proof = buildRealPurchaseProof(realCompletedOrder);
  assert.ok(proof);
  assert.equal(proof.orderCode, '#GR-1001');
  assert.equal(proof.maskedNick, 'Jos***er');
  assert.equal(proof.amountBs, 29.5);
  assert.ok(proof.verificationSignature.startsWith('GR-VERIFIED-'));
  assert.equal(proof.verificationSignature, generateReceiptSignature(realCompletedOrder));
});

test('Formato de moneda en Bolivianos con coma decimal', () => {
  assert.equal(formatBs(10), '10,00');
  assert.equal(formatBs(29.5), '29,50');
  assert.equal(formatBs(81.6), '81,60');
});

test('Verificador IA de Comprobantes QR: Rechaza fecha distinta a hoy (ej. 23/10/26 en 24/10/26) o destinatario distinto a Hector Zelada Vera', async () => {
  const receiptVerifier = await import('./receiptVerifier.js');
  const { validateReceiptExtractedData } = receiptVerifier.default || receiptVerifier;

  // Simulamos que hoy es 24/10/2026 (mediodía en Bolivia)
  const refDate24Oct = new Date('2026-10-24T16:00:00.000Z');

  // Caso 1: Dice 23/10/26 pero hoy es 24/10/26 -> Debe rechazarse por fecha inválida
  const wrongDateResult = validateReceiptExtractedData(
    {
      isReceiptImage: true,
      detectedDateRaw: '23/10/26',
      detectedDateIso: '2026-10-23',
      detectedRecipient: 'Hector Zelada Vera',
      detectedAmountBs: 50,
      detectedReference: 'YAPE-99182',
    },
    { referenceDate: refDate24Oct, expectedAmountBs: 50 }
  );
  assert.equal(wrongDateResult.isValid, false);
  assert.equal(wrongDateResult.dateMatchesToday, false);
  assert.equal(wrongDateResult.recipientMatches, true);
  assert.match(wrongDateResult.summaryMessage, /NO corresponde al día de hoy/);

  // Caso 2: Fecha correcta (24/10/26), pero el destinatario NO es Hector Zelada Vera -> Rechazado
  const wrongRecipientResult = validateReceiptExtractedData(
    {
      isReceiptImage: true,
      detectedDateRaw: '24/10/26',
      detectedDateIso: '2026-10-24',
      detectedRecipient: 'Juan Perez Lopez',
      detectedAmountBs: 50,
      detectedReference: 'YAPE-99183',
    },
    { referenceDate: refDate24Oct, expectedAmountBs: 50 }
  );
  assert.equal(wrongRecipientResult.isValid, false);
  assert.equal(wrongRecipientResult.dateMatchesToday, true);
  assert.equal(wrongRecipientResult.recipientMatches, false);
  assert.match(wrongRecipientResult.summaryMessage, /NO coincide con el titular oficial/);

  // Caso 3: Fecha de hoy (24/10/26) y destinatario Hector Zelada Vera -> Aprobado por la IA
  const validResult = validateReceiptExtractedData(
    {
      isReceiptImage: true,
      detectedDateRaw: '24/10/26',
      detectedDateIso: '2026-10-24',
      detectedRecipient: 'Héctor Zelada Vera',
      detectedAmountBs: 50,
      detectedReference: 'YAPE-99184',
      detectedBankOrApp: 'Yape Bolivia',
      detectedTime: '12:00',
    },
    { referenceDate: refDate24Oct, expectedAmountBs: 50 }
  );
  assert.equal(validResult.isValid, true);
  assert.equal(validResult.dateMatchesToday, true);
  assert.equal(validResult.recipientMatches, true);
  assert.match(validResult.summaryMessage, /Comprobante verificado por IA/);
});

test('Idea 2, Idea 6, Idea 8 (Tasa 12.3 Bs) y Citas para Cotizar Más Tarde', () => {
  assert.equal(USD_EXCHANGE_RATE, 12.3);

  const nowMs = new Date('2026-11-06T03:00:00.000Z').getTime();
  const fiveMinAgo = new Date(nowMs - 5 * 60 * 1000).toISOString();
  assert.equal(formatAdminLastSeenLabel(fiveMinAgo, 'Jhoel', nowMs), 'Jhoel estuvo activo en Caja hace 5 min');
  assert.equal(formatAdminLastSeenLabel(new Date(nowMs - 30 * 1000).toISOString(), 'Jhoel', nowMs), 'Jhoel está activo en Caja ahora mismo');

  const annualOrder = {
    status: 'entregado',
    gameName: 'Netflix Ultra HD',
    packageName: 'Perfil Individual - Plan Anual (12 Meses)',
    deliveredAt: new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString(),
  };
  const warranty = calculateOrderWarrantyStatus(annualOrder, nowMs);
  assert.equal(warranty.hasWarranty, true);
  assert.equal(warranty.totalDays, 365);
  assert.equal(warranty.daysLeft, 358);
  assert.equal(warranty.isActive, true);

  const validQuote = validateQuoteAppointmentInput({
    clientName: 'Carlos Gamer',
    whatsapp: '59174652185',
    productName: 'YouTube Premium Anual + Página Web',
    preferredDate: '2026-11-07',
    preferredTime: '19:30',
    paymentPreference: 'Binance Pay (USDT)',
    notes: 'Quiero cotizar 2 cuentas para mañana en la noche',
  });
  assert.equal(validQuote.ok, true);
  assert.equal(validQuote.cleaned?.clientName, 'Carlos Gamer');

  const invalidQuote = validateQuoteAppointmentInput({
    clientName: '',
    whatsapp: '123',
    productName: '',
  });
  assert.equal(invalidQuote.ok, false);
});

test('Ideas 1, 4 (sin regla 3), 9 y 10: Tablón de Pagos Reales, Reglas Streaming (solo 2), Verificador de Carrito Bs/USDT y PIN Cliente 4 dígitos', () => {
  // Idea 4 (menos la regla 3): Solo 2 reglas
  const streamingRules = getStreamingProfileRules();
  assert.equal(streamingRules.length, 2);
  assert.equal(streamingRules[0].number, 1);
  assert.equal(streamingRules[1].number, 2);

  // Idea 1: Tablón de pagos recibidos en Caja
  const ticker = buildRecentCashierPaymentsTicker(
    [
      {
        code: '#GR-7910',
        userNick: 'marctec',
        gameName: 'Billetera GAMERECHARGES',
        amountBs: 12.3,
        paymentMethod: 'qr',
        receiptReference: '28102026/2606',
        status: 'entregado',
        deliveredAt: '2026-10-28T22:39:55.000Z',
      },
      {
        code: '#GR-7911',
        userNick: 'sebas',
        gameName: 'YouTube Premium',
        amountBs: 24.6,
        paymentMethod: 'binance',
        receiptReference: 'BIN-9981',
        status: 'entregado',
        deliveredAt: '2026-10-29T10:00:00.000Z',
      },
    ],
    12.3,
    5
  );
  assert.equal(ticker.length, 2);
  assert.equal(ticker[0].code, '#GR-7911');
  assert.equal(ticker[0].amountUsd, 2);
  assert.equal(ticker[0].paymentLabel, 'Binance Pay (xzjhoel)');
  assert.equal(ticker[0].maskedRef, '***9981');
  assert.equal(ticker[1].maskedNick, 'mar***');
  assert.equal(ticker[1].maskedRef, '***2606');

  // Idea 9: Verificador de presupuesto en el Carrito (1 USD = 12.30 Bs)
  const enoughUsd = evaluateCartBudgetSufficiency(36.9, 3.5, 'USD', 12.3);
  assert.equal(enoughUsd.isEnough, true);
  assert.equal(enoughUsd.availableBs, 43.05);
  assert.equal(enoughUsd.surplusBs, 6.15);

  const missingBob = evaluateCartBudgetSufficiency(50, 30, 'BOB', 12.3);
  assert.equal(missingBob.isEnough, false);
  assert.equal(missingBob.missingBs, 20);
  assert.equal(missingBob.missingUsd, 1.63);

  // Idea 10: PIN de Seguridad de 4 dígitos para Garantía WhatsApp
  const generatedPin = getOrGenerateCustomerPin({ id: 'u-1', email: 'cliente@test.com', nick: 'Cliente' });
  assert.match(generatedPin, /^\d{4}$/);
  const customPin = getOrGenerateCustomerPin({ id: 'u-1', supportPin: '7742' });
  assert.equal(customPin, '7742');
});

test('Bloque A (4 y 5), Bloque C (2 y 4) y Bloque D (2, 3 y 4): Jerga Boliviana, Último Entregado, Semáforo de Fila, Recordatorio Vencimiento, Plantillas 1-Clic, Detector Duplicados y Cierre de Caja', () => {
  const {
    getBolivianCashierSlangPhrases,
    calculateLastDeliveredOrderInfo,
    calculateLiveQueueStatus,
    getExpiringOrdersForRenewalReminder,
    buildAdminQuickWhatsappTemplates,
    detectDuplicateReceiptsInOrders,
    buildDailyCashierCloseSummary,
  } = economy;

  // A.4: Jerga Gamer Boliviana
  const slang = getBolivianCashierSlangPhrases('Jhoel');
  assert.equal(slang.length, 3);
  assert.match(slang[0], /Al toque bro/);

  // A.5: Último pedido entregado hace X tiempo
  const nowMs = new Date('2026-11-06T12:00:00.000Z').getTime();
  const sampleOrders = [
    {
      id: 'o-1',
      code: '#GR-8001',
      userNick: 'sebastian',
      gameName: 'YouTube Premium Anual',
      packageName: 'Plan 12 Meses',
      status: 'entregado',
      deliveredAt: new Date(nowMs - 14 * 60 * 1000).toISOString(),
      whatsapp: '59170011223',
      receiptReference: 'YAPE-998877',
      receiptImage: '/uploads/receipts/foto1.jpg',
    },
    {
      id: 'o-2',
      code: '#GR-8002',
      userNick: 'carlos',
      gameName: 'Netflix Ultra HD',
      packageName: '1 Perfil Anual',
      status: 'pendiente',
      createdAt: new Date(nowMs - 5 * 60 * 1000).toISOString(),
      whatsapp: '59170099887',
      receiptReference: 'YAPE-998877', // Duplicado intencional
      receiptImage: '/uploads/receipts/foto1.jpg', // Misma imagen intencional
    },
  ];

  const lastDeliv = calculateLastDeliveredOrderInfo(sampleOrders, nowMs);
  assert.equal(lastDeliv.hasDelivered, true);
  assert.equal(lastDeliv.code, '#GR-8001');
  assert.equal(lastDeliv.timeAgoLabel, 'hace 14 min');

  // C.2: Semáforo de fila en vivo
  const queueEmpty = calculateLiveQueueStatus([sampleOrders[0]], 'Jhoel');
  assert.equal(queueEmpty.pendingCount, 0);
  assert.equal(queueEmpty.level, 'empty');

  const queueLow = calculateLiveQueueStatus(sampleOrders, 'Jhoel');
  assert.equal(queueLow.pendingCount, 1);
  assert.equal(queueLow.level, 'low');

  // C.4: Recordatorio de vencimiento próximo por WhatsApp
  const reminders = getExpiringOrdersForRenewalReminder(sampleOrders, nowMs);
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].code, '#GR-8001');
  assert.match(reminders[0].whatsappReminderUrl, /wa\.me\/59170011223/);

  // D.2: 4 Plantillas de respuesta rápida de 1 clic para WhatsApp
  const tpls = buildAdminQuickWhatsappTemplates(sampleOrders[0]);
  assert.match(tpls.receivedQrUrl, /dame%203%20min/);
  assert.match(tpls.accountActivatedUrl, /2%20reglas%20de%20garant%C3%ADa/);
  assert.match(tpls.blurryReceiptUrl, /borrosa/);
  assert.match(tpls.rechargeSentUrl, /enviada%20a%20tu%20UID/);

  // D.3: Detector automático de comprobantes duplicados
  const dupMap = detectDuplicateReceiptsInOrders(sampleOrders);
  assert.equal(dupMap['#GR-8001'].isDuplicate, true);
  assert.equal(dupMap['#GR-8002'].isDuplicate, true);
  assert.deepEqual(dupMap['#GR-8002'].matchedCodes, ['#GR-8001']);
  assert.match(dupMap['#GR-8002'].reason, /YAPE-998877/);

  // D.4: Cierre de Caja Diario en 1 Clic para WhatsApp personal
  const closeSummary = buildDailyCashierCloseSummary(
    {
      today: { ordersCount: 3, revenueBs: 123, costBs: 80, profitBs: 43 },
      allTime: { ordersCount: 10, revenueBs: 492, costBs: 320, profitBs: 172 },
    },
    12.3,
    '59174652185',
    'Jhoel'
  );
  assert.match(closeSummary.textSummary, /123,00 Bs/);
  assert.match(closeSummary.textSummary, /\$10\.00 USDT/);
  assert.match(closeSummary.whatsappCloseUrl, /wa\.me\/59174652185/);
});

