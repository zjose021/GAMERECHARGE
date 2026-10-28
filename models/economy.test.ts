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
  formatBs,
} = economy;

test('Conversión de Puntos: Por cada 4 Bs gastados = +15 GamerPoints', () => {
  assert.equal(calculateGamerPoints(10), 37);
  assert.equal(calculateGamerPoints(29.5), 110);
  assert.equal(calculateGamerPoints(48.7), 182);
  assert.equal(calculateGamerPoints(90), 337);
  assert.equal(calculateGamerPoints(175), 656);
  assert.equal(calculateGamerPoints(430), 1612);
  assert.equal(calculateGamerPoints(24), 90);
});

test('Canje de GamerPoints: 1,000 GP = 1 Bs de descuento y desglose de compra', () => {
  assert.equal(calculateDiscountFromGP(500), 0);
  assert.equal(calculateDiscountFromGP(1000), 1);
  assert.equal(calculateDiscountFromGP(3500), 3);
  assert.equal(calculateDiscountFromGP(30000), 30);

  const breakdown = calculateOrderBreakdown({
    priceBs: 29.5,
    userGamerPoints: 5400,
    useGpDiscount: true,
  });
  assert.equal(breakdown.discountBs, 5);
  assert.equal(breakdown.gpUsed, 5000);
  assert.equal(breakdown.finalPriceBs, 24.5);
  assert.equal(breakdown.gpEarnedBase, 110);
  assert.equal(breakdown.vipTier.key, 'plata');
  assert.equal(breakdown.vipBonusGp, 5);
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



