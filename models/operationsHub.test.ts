import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESELLER_MIN_TOPUP_BS,
  getResellerStatusAndTier,
  calculateResellerPackagePrice,
  buildWhiteLabelReceiptData,
  isSuperAdminUser,
  canAdminPerform,
  createAuditLogEntry,
  calculateCashierShiftAndCommissionSummary,
  verifyOfficialJhoelAccount,
  summarizePostPurchaseFeedback,
  createStreamingVaultAccount,
  getAvailableVaultProfiles,
  searchVaultAndOrdersByEmail,
  resolvePackageDeliveryTypeLabel,
  formatOrderCredentialsForCustomerProfile,
  validateGamePlayerIdFormat,
  calculateDiamondEventOptimizer,
  createManualRenewalEntry,
  enrichManualRenewalItem,
  cancelAndFreeManualRenewalItem,
  reassignManualRenewalItem,
  createManualCommissionEntry,
  enrichManualCommissionItem,
} from './operationsHub.js';

test('Bloque A (Ideas 1, 2, 4, 7, 9): Revendedores Oficiales, Niveles Mayoristas, Precio Mayorista y Recibo Marca Blanca', () => {
  const nowMs = Date.now();
  const resellerUser = { id: 'u-res-1', email: 'mayorista@bolivia.bo', role: 'reseller' };
  const sampleOrders = Array.from({ length: 6 }, (_, i) => ({
    id: `o-${i}`,
    userId: 'u-res-1',
    userEmail: 'mayorista@bolivia.bo',
    status: 'entregado',
    amountBs: 50,
    deliveredAt: new Date(nowMs - i * 86400000).toISOString(),
  }));

  const status = getResellerStatusAndTier(resellerUser, sampleOrders, nowMs);
  assert.equal(status.isReseller, true);
  assert.equal(status.monthlyOrdersCount, 6);
  assert.equal(status.tier.key, 'plata_mayorista');
  assert.equal(status.minTopupBs, RESELLER_MIN_TOPUP_BS);

  const pkgCalc = calculateResellerPackagePrice(
    { priceBs: 150, providerCostBs: 95 },
    status.tier,
    12.3
  );
  assert.ok(pkgCalc.resellerPriceBs < 150);
  assert.ok(pkgCalc.resellerPriceBs >= 95 * 1.04);
  assert.ok(pkgCalc.estimatedResellerProfitBs > 0);

  const whiteLabel = buildWhiteLabelReceiptData({
    code: '#GR-9001',
    gameName: 'YouTube Premium',
    packageName: 'Plan Anual 12 Meses',
    status: 'entregado',
    deliveredCredentials: 'Correo: yt@gmail.com | Clave: 123',
  });
  assert.equal(whiteLabel.code, '#GR-9001');
  assert.equal(whiteLabel.rules.length, 2);
});

test('Bloque B (Ideas 16, 17, 19, 22, 23, 24, 30): Admins Secundarios, Permisos, Botón de Pánico, Auditoría y Turnos', () => {
  const superAdmin = { email: 'zjosejhoel@gmail.com', role: 'admin', nick: 'Jhoel' };
  const subAdmin = {
    email: 'cajero2@gamerecharges.bo',
    role: 'subadmin',
    nick: 'CajeroNoche',
    adminPermissions: {
      canApproveOrders: true,
      canEditStock: true,
      canViewFinancials: false,
      canEditPrices: false,
      canManageWallets: false,
    },
  };

  assert.equal(isSuperAdminUser(superAdmin), true);
  assert.equal(isSuperAdminUser(subAdmin), false);
  assert.equal(canAdminPerform(subAdmin, 'canApproveOrders', { subadminsLocked: false }), true);
  assert.equal(canAdminPerform(subAdmin, 'canViewFinancials', { subadminsLocked: false }), false);
  // Idea 24: Botón de pánico bloquea a todos los subadmins pero nunca al SuperAdmin
  assert.equal(canAdminPerform(subAdmin, 'canApproveOrders', { subadminsLocked: true }), false);
  assert.equal(canAdminPerform(superAdmin, 'canViewFinancials', { subadminsLocked: true }), true);

  const logEntry = createAuditLogEntry(subAdmin, 'APROBAR_PEDIDO', 'Aprobó orden #GR-7712');
  assert.equal(logEntry.actorNick, 'CajeroNoche');
  assert.equal(logEntry.roleLabel, 'Admin Secundario');

  const now = new Date();
  now.setHours(10, 30, 0, 0);
  const shiftSummary = calculateCashierShiftAndCommissionSummary(
    [
      {
        code: '#GR-1',
        status: 'entregado',
        approvedBy: 'Jhoel',
        amountBs: 100,
        deliveredAt: now.toISOString(),
      },
      {
        code: '#GR-2',
        status: 'entregado',
        approvedBy: 'Shirley',
        amountBs: 50,
        deliveredAt: now.toISOString(),
      },
    ],
    2.5,
    now.getTime()
  );
  assert.equal(shiftSummary.cashiers.length, 2);
  assert.equal(shiftSummary.shifts.morning.ordersCount, 2);
});

test('Bloque C (Ideas 31, 44): Verificador de Cuenta Oficial de Jhoel y Encuesta Post-Compra', () => {
  const okBinance = verifyOfficialJhoelAccount('xzjhoel');
  assert.equal(okBinance.isOfficial, true);

  const okId = verifyOfficialJhoelAccount('1054706158');
  assert.equal(okId.isOfficial, true);

  const okHolder = verifyOfficialJhoelAccount('Hector Zelada Vera');
  assert.equal(okHolder.isOfficial, true);

  const fakeAccount = verifyOfficialJhoelAccount('estafador_bolivia_999');
  assert.equal(fakeAccount.isOfficial, false);

  const pollStats = summarizePostPurchaseFeedback([
    { quickFeedback: 'al_toque' },
    { quickFeedback: 'al_toque' },
    { quickFeedback: 'todo_bien' },
  ]);
  assert.equal(pollStats.totalVotes, 3);
  assert.equal(pollStats.fastCount, 2);
});

test('Bloque D (Ideas 46, 47, 48, 50, 54, 56, 60): Bóveda Streaming, Perfiles Libres y Bloqueo tras Vencimiento', () => {
  const vaultAcc = createStreamingVaultAccount({
    platform: 'Netflix Ultra HD',
    email: 'madre1@netflix.bo',
    password: 'SecretPassword',
    providerName: 'ResellMe',
    totalProfiles: 5,
    durationDays: 30,
  });
  assert.equal(vaultAcc.profiles.length, 5);
  assert.equal(vaultAcc.accountMode, 'perfiles');

  const spotifyFullAcc = createStreamingVaultAccount({
    platform: 'Spotify Premium',
    email: 'spotify1@gmail.com',
    password: 'Clave123',
    totalProfiles: 'cuenta_completa',
  });
  assert.equal(spotifyFullAcc.platform, 'Spotify Premium');
  assert.equal(spotifyFullAcc.accountMode, 'cuenta_completa');
  assert.equal(spotifyFullAcc.accountModeLabel, '👑 Cuenta Completa');
  assert.equal(spotifyFullAcc.profiles.length, 1);
  assert.equal(spotifyFullAcc.profiles[0].profileName, 'Cuenta Completa');

  const youtubeOneProfile = createStreamingVaultAccount({
    platform: 'YouTube Premium',
    email: 'yt1@gmail.com',
    password: 'Clave456',
    totalProfiles: '1_perfil',
  });
  assert.equal(youtubeOneProfile.platform, 'YouTube Premium');
  assert.equal(youtubeOneProfile.accountMode, '1_perfil');
  assert.equal(youtubeOneProfile.accountModeLabel, '👤 1 Perfil (Aparte)');
  assert.equal(youtubeOneProfile.profiles.length, 1);
  assert.equal(youtubeOneProfile.profiles[0].profileName, 'Perfil 1');

  for (const count of [2, 3, 4, 5]) {
    const multiAcc = createStreamingVaultAccount({
      platform: 'Disney+ Premium',
      email: `disney${count}@gmail.com`,
      password: 'Clave',
      totalProfiles: String(count),
    });
    assert.equal(multiAcc.accountMode, 'perfiles');
    assert.equal(multiAcc.accountModeLabel, `👥 ${count} Perfiles`);
    assert.equal(multiAcc.profiles.length, count);
  }

  const clampedMax5 = createStreamingVaultAccount({
    platform: 'Netflix 4K Ultra HD',
    email: 'max5@gmail.com',
    password: 'Clave',
    totalProfiles: '9',
  });
  assert.equal(clampedMax5.profiles.length, 5);
  assert.equal(clampedMax5.accountModeLabel, '👥 5 Perfiles');

  const freeSlots = getAvailableVaultProfiles([vaultAcc]);
  assert.equal(freeSlots.length, 5);

  vaultAcc.profiles[0].status = 'ocupado';
  vaultAcc.profiles[0].assignedUserNick = 'CarlosGamer';
  vaultAcc.profiles[0].assignedOrderCode = '#GR-5501';

  const searchRes = searchVaultAndOrdersByEmail([vaultAcc], [], 'madre1@netflix.bo');
  assert.equal(searchRes.vaultMatches.length, 1);

  const expiredOrder = {
    code: '#GR-1009',
    gameName: 'Disney+ Premium',
    packageName: '1 Perfil (30 Días)',
    status: 'entregado',
    deliveredCredentials: 'Correo: test@disney.com | Clave: 999',
    deliveredAt: new Date(Date.now() - 45 * 86400000).toISOString(),
  };
  const profView = formatOrderCredentialsForCustomerProfile(expiredOrder, '59174652185', Date.now());
  assert.equal(profView.isExpired, true);
  assert.ok(profView.visibleCredentials.includes('Suscripción vencida'));

  const label = resolvePackageDeliveryTypeLabel({ section: 'streaming' }, { name: 'Cuenta Completa (5 Perfiles)' });
  assert.ok(label.includes('Cuenta Completa'));
});

test('Bloque E (Ideas 62, 64): Validador de Formato UID y Optimizador de Paquetes de Diamantes', () => {
  const badUid = validateGamePlayerIdFormat('free-fire', 'correo@gmail.com');
  assert.equal(badUid.valid, false);

  const goodUid = validateGamePlayerIdFormat('free-fire', '1948291042');
  assert.equal(goodUid.valid, true);

  const optimizer = calculateDiamondEventOptimizer(
    [
      { id: 'ff-100', name: '100 Diamantes', priceBs: 9.5, type: 'currency' },
      { id: 'ff-310', name: '310 Diamantes', priceBs: 28.0, type: 'currency' },
      { id: 'ff-520', name: '520 Diamantes', priceBs: 45.0, type: 'currency' },
      { id: 'ff-1060', name: '1060 Diamantes', priceBs: 88.0, type: 'currency' },
    ],
    1350,
    12.3
  );
  assert.equal(optimizer.found, true);
  assert.ok(optimizer.totalUnits >= 1350);
  assert.ok(optimizer.totalPriceBs > 0);
});

test('Bloque F: Gestor Manual de Vencimientos WhatsApp (Mensual/Anual/2 Años, Alerta 4 Días antes, Cancelar a Libre y Reasignar)', () => {
  // Fecha base: 30 de noviembre de 2026 (4 días antes del 4/12/2026)
  const baseNowMs = Date.UTC(2026, 10, 30, 12, 0, 0);

  const entry = createManualRenewalEntry(
    {
      customerName: 'Juan Pérez',
      whatsapp: '71234567',
      productName: 'Spotify Premium',
      accountDetails: 'Correo: spot1@gmail.com | Clave: 123',
      billingCycle: 'dos_anos',
      paymentStatus: 'pendiente',
      expiresAtDate: '2026-12-04',
    },
    baseNowMs
  );

  assert.equal(entry.billingCycle, 'dos_anos');
  assert.equal(entry.durationDays, 730);
  assert.equal(entry.paymentStatus, 'pendiente');

  const enriched = enrichManualRenewalItem(entry, baseNowMs);
  assert.equal(enriched.expiresAtDisplay, '4/12/2026');
  assert.equal(enriched.daysLeft, 4);
  assert.equal(enriched.isExpiringWithin4Days, true);
  assert.equal(enriched.shouldSendAutoDiscordAlert, true);
  assert.ok(enriched.whatsappReminderUrl && enriched.whatsappReminderUrl.includes('59171234567'));

  // Si el cliente no va a renovar -> se cancela y pasa a libre para otro usuario
  const cancelled = cancelAndFreeManualRenewalItem(entry, baseNowMs);
  assert.equal(cancelled.status, 'libre');
  assert.equal(cancelled.previousCustomerName, 'Juan Pérez');
  const enrichedFree = enrichManualRenewalItem(cancelled, baseNowMs);
  assert.equal(enrichedFree.isFreeForOtherUser, true);
  assert.equal(enrichedFree.shouldSendAutoDiscordAlert, false);

  // Luego se reasigna ese producto libre a otro usuario por ciclo anual y pagado
  const reassigned = reassignManualRenewalItem(
    cancelled,
    {
      customerName: 'María Gómez',
      whatsapp: '59179998888',
      billingCycle: 'anual',
      paymentStatus: 'pagado',
    },
    baseNowMs
  );
  assert.equal(reassigned.status, 'activo');
  assert.equal(reassigned.customerName, 'María Gómez');
  assert.equal(reassigned.billingCycle, 'anual');
  assert.equal(reassigned.durationDays, 365);
  assert.equal(reassigned.paymentStatus, 'pagado');
});

test('Bloque G: Comisiones Manuales por Pagar en Bs (Cajeros y Revendedores de WhatsApp No Registrados) + Solicitud de QR', () => {
  const baseNowMs = Date.UTC(2026, 11, 7, 15, 0, 0);

  const waResellerComm = createManualCommissionEntry(
    {
      recipientName: 'Leo Revendedor WhatsApp',
      recipientType: 'revendedor_wa',
      whatsapp: '76543210',
      amountBs: 35.5,
      concept: 'Comisión por ventas de Spotify y Free Fire en WhatsApp',
      status: 'pendiente',
    },
    baseNowMs
  );

  assert.equal(waResellerComm.recipientName, 'Leo Revendedor WhatsApp');
  assert.equal(waResellerComm.recipientType, 'revendedor_wa');
  assert.equal(waResellerComm.amountBs, 35.5);
  assert.equal(waResellerComm.status, 'pendiente');

  const enriched = enrichManualCommissionItem(waResellerComm);
  assert.equal(enriched.isPaid, false);
  assert.equal(enriched.amountFormatted, '35,50');
  assert.equal(enriched.whatsappPhoneFormatted, '+59176543210');
  assert.ok(enriched.whatsappRequestQrUrl.includes('https://wa.me/59176543210?text='));
  assert.ok(decodeURIComponent(enriched.whatsappRequestQrUrl).includes('35,50 Bs'));
  assert.ok(decodeURIComponent(enriched.whatsappRequestQrUrl).includes('pásame tu QR'));

  // También funciona sin número de WhatsApp (abre WhatsApp para elegir contacto)
  const cashierCommNoPhone = enrichManualCommissionItem(
    createManualCommissionEntry({
      recipientName: 'Shirley Cajera',
      recipientType: 'cajero',
      whatsapp: '',
      amountBs: 20,
    })
  );
  assert.equal(cashierCommNoPhone.whatsappPhoneFormatted, '');
  assert.ok(cashierCommNoPhone.whatsappRequestQrUrl.includes('whatsapp.com/send?text='));
  assert.ok(decodeURIComponent(cashierCommNoPhone.whatsappRequestQrUrl).includes('20,00 Bs'));
});


