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

test('Bloque H: Edición de Precios de Venta y Compra en Productos Ya Vendidos, #1 Agenda Clientes, #4 Catálogo Rápido (Netflix 144 Bs Anual / Spotify 50 Bs Mensual), #7 Planes por Meses, #10 Stock Real Bóveda, Monitor ResellMe y Persistencia Render', async () => {
  const {
    updateSoldVaultSlotPrices,
    updateSoldOrderPrices,
    buildFrequentClientsAgenda,
    upsertFrequentClient,
    buildQuickWhatsappDailyCatalogText,
    buildStreamingDurationPlans,
    syncPublicProductsStockWithVault,
  } = await import('./operationsHub.js');
  const { calculateProviderCardCostBs, inspectResellMeExpensivePlans } = await import('./resellme.js');
  const { mergeCloudWithLocalDefaults } = await import('./cloudPersistence.js');

  // 1. Costos reales del proveedor con comisión tarjeta (+0.99 €) y tipo de cambio 13.6 Bs/€
  const nfCost = calculateProviderCardCostBs(4.0, 13.6, 0.99);
  assert.equal(nfCost.totalEurWithCardFee, 4.99);
  assert.equal(nfCost.totalCostBs, 67.86);

  const spCost = calculateProviderCardCostBs(2.5, 13.6, 0.99);
  assert.equal(spCost.totalEurWithCardFee, 3.49);
  assert.equal(spCost.totalCostBs, 47.46);

  const inspected = inspectResellMeExpensivePlans(
    [
      {
        id: 'prod-nf',
        name: 'Netflix',
        slug: 'netflix',
        variants: [
          {
            id: 'pv_aeccff8225e0a3c4a113',
            name: 'Netflix 4K Private Slot',
            price: 4.0,
            currency: 'EUR',
            stock: 3,
          },
        ],
      },
    ],
    { euroRateBs: 13.6, cardFeeEur: 0.99 }
  );
  assert.ok(inspected.watchedNetflixPlan);
  assert.equal(inspected.watchedNetflixPlan.inStock, true);
  assert.equal(inspected.watchedNetflixPlan.totalCostBs, 67.86);
  assert.equal(inspected.watchedNetflixPlan.suggestedSaleBs, 144);

  // 2. Edición de precios de venta y compra en Bóveda, Vencimientos y Pedidos ya vendidos
  const mockDb: any = {
    streamingVault: [
      {
        id: 'vault-spotify-1',
        serviceName: 'Spotify Premium',
        email: 'manuelfunn@gmail.com',
        costBs: 47.46,
        salePriceBs: 50,
        slots: [
          {
            slotNumber: 1,
            status: 'ocupado',
            assignedUserNick: 'Tareck',
            salePriceBs: 50,
            costBs: 47.46,
          },
        ],
      },
    ],
    manualRenewals: [
      {
        id: 'ren-1',
        customerName: 'Tareck',
        productName: 'Spotify Premium',
        accountDetails: 'Correo: manuelfunn@gmail.com',
        salePriceBs: 50,
        costBs: 47.46,
      },
    ],
    orders: [
      {
        id: 'ord-1',
        code: '#GR-7910',
        amountBs: 10,
        providerCostBs: 8,
        status: 'entregado',
      },
    ],
    frequentClients: [],
  };

  const editVaultRes = updateSoldVaultSlotPrices(mockDb, {
    vaultId: 'vault-spotify-1',
    slotNumber: 1,
    salePriceBs: 55,
    costBs: 46.5,
  });
  assert.equal(editVaultRes.ok, true);
  assert.equal(mockDb.streamingVault[0].slots[0].salePriceBs, 55);
  assert.equal(mockDb.streamingVault[0].slots[0].costBs, 46.5);
  assert.equal(mockDb.manualRenewals[0].salePriceBs, 55);
  assert.equal(mockDb.manualRenewals[0].costBs, 46.5);

  const editOrdRes = updateSoldOrderPrices(mockDb, {
    orderId: 'ord-1',
    amountBs: 15,
    providerCostBs: 11,
  });
  assert.equal(editOrdRes.ok, true);
  assert.equal(mockDb.orders[0].amountBs, 15);
  assert.equal(mockDb.orders[0].providerCostBs, 11);

  // 3. #1 Agenda de Clientes Frecuentes
  upsertFrequentClient(mockDb, {
    customerName: 'Tareck',
    whatsapp: '72148939',
    lastProduct: 'Spotify Premium',
  });
  const agenda = buildFrequentClientsAgenda(mockDb);
  assert.ok(agenda.some((c: any) => c.customerName === 'Tareck' && c.whatsapp === '59172148939'));

  // 4. #4 Catálogo Rápido del Día (Netflix 144 Bs 1 Perfil Anual y Spotify 50 Bs Mensual)
  const catalogToday = buildQuickWhatsappDailyCatalogText(mockDb.streamingVault, []);
  assert.equal(catalogToday.netflixAnnualPriceBs, 144);
  assert.equal(catalogToday.spotifyMonthlyPriceBs, 50);
  assert.ok(catalogToday.whatsappText.includes('144 Bs'));
  assert.ok(catalogToday.whatsappText.includes('50 Bs'));

  // 5. #7 Planes por Meses (1M, 3M, 6M, 12M) y #10 Contador Real de Bóveda
  const sampleProducts = [
    {
      id: 'stream-netflix',
      slug: 'netflix-premium',
      name: 'Netflix 4K Ultra HD',
      section: 'streaming',
      status: 'operativo',
      stockCount: 0,
      packages: [
        { id: 'nf-1m', name: '1 Perfil (1 Mes)', durationMonths: 1, priceBs: 39 },
        { id: 'nf-3m', name: '1 Perfil (3 Meses)', durationMonths: 3, priceBs: 99 },
        { id: 'nf-6m', name: '1 Perfil (6 Meses)', durationMonths: 6, priceBs: 125 },
        { id: 'nf-12m-1p', name: '1 Perfil Anual (12 Meses)', durationMonths: 12, priceBs: 144 },
      ],
    },
  ];
  const durationPlans = buildStreamingDurationPlans(sampleProducts[0], 12.3);
  assert.equal(durationPlans.length, 4);
  assert.equal(durationPlans[3].months, 12);
  assert.equal(durationPlans[3].priceBs, 144);

  const synced = syncPublicProductsStockWithVault(sampleProducts, [
    {
      id: 'vault-nf-1',
      serviceName: 'Netflix 4K',
      slots: [{ slotNumber: 1, status: 'libre' }, { slotNumber: 2, status: 'ocupado' }],
    },
  ]);
  assert.equal(synced[0].stockCount, 1);
  assert.equal(synced[0].vaultStockSynced, true);

  // 6. Persistencia Pre-Hibernación / Arranque Render (mergeCloudWithLocalDefaults)
  const merged = mergeCloudWithLocalDefaults(
    {
      settings: { lastUpdated: 1700000000000, saveRevision: 5 },
      users: [{ id: 'u1', email: 'zjosejhoel@gmail.com', credits: 250 }],
      orders: [{ id: 'ord-live', code: '#GR-9999', amountBs: 144, status: 'entregado' }],
      streamingVault: [
        {
          id: 'vault-spotify-1',
          serviceName: 'Spotify Premium',
          email: 'manuelfunn@gmail.com',
          slots: [{ slotNumber: 1, status: 'ocupado', assignedUserNick: 'Tareck' }],
        },
      ],
      manualRenewals: [{ id: 'ren-live', customerName: 'Tareck', productName: 'Spotify Premium' }],
      products: [],
    },
    {
      settings: { lastUpdated: 1999999999999, saveRevision: 1 },
      users: [{ id: 'u1', email: 'zjosejhoel@gmail.com', credits: 0 }],
      orders: [],
      streamingVault: [],
      products: sampleProducts,
    }
  );
  // Debe conservar los 250 Bs de créditos y el pedido #GR-9999 de la nube aunque el archivo git local tenga un timestamp artificial mayor
  assert.equal(merged.users[0].credits, 250);
  assert.equal(merged.orders.length, 1);
  assert.equal(merged.orders[0].code, '#GR-9999');
  assert.equal(merged.streamingVault[0].costBs, 47.46);
  assert.equal(merged.streamingVault[0].salePriceBs, 50);
});

test('Nuevas Mejoras (#4 Historial Bóveda, #5 Pasar a 1 Año, #6 Stock Bajo, #8 Comisiones Revendedores, #11 Proveedor, #13 Pack Dúo, #16 Invertido Libres vs Vendidas, #18 Stock ResellMe a Discord)', async () => {
  const {
    appendVaultAccountHistoryLog,
    upgradeManualRenewalToAnnual,
    calculateVaultGlobalProfitSummary,
    buildStreamingDuoProfilePlans,
  } = await import('./operationsHub.js');
  const {
    inspectResellMeExpensivePlans,
    formatResellMeStockDiscordMessages,
  } = await import('./resellme.js');

  // #4: Historial de cambios de contraseña y reemplazos en Bóveda
  const sampleVaultAcc: any = {
    id: 'vault-nf-1',
    platform: 'Netflix 4K Ultra HD',
    email: 'netsubpro0+11@gmail.com',
    password: '1tinhyeu',
    providerName: 'ResellMe (resellme.xyz)',
    costBs: 67.86,
    profiles: [
      { slotNumber: 1, status: 'ocupado', assignedUserNick: 'tia sebas', salePriceBs: 144 },
    ],
  };
  const logEntry = appendVaultAccountHistoryLog(sampleVaultAcc, {
    type: 'cambio_clave',
    previousPassword: 'oldpass',
    newPassword: '1tinhyeu',
    note: 'Cambio de clave mensual',
  });
  assert.ok(logEntry);
  assert.equal(sampleVaultAcc.historyLogs.length, 1);
  assert.equal(sampleVaultAcc.historyLogs[0].newPassword, '1tinhyeu');

  // #5: Pasar de 1 Mes a 1 Año (144 Bs) en Control de Vencimientos
  const sampleRenewals: any[] = [
    {
      id: 'ren-sp-1',
      customerName: 'Tareck',
      productName: 'Netflix 4K Ultra HD',
      billingCycle: 'mensual',
      salePriceBs: 39,
      costBs: 67.86,
      expiresAt: new Date(Date.now() + 25 * 86400000).toISOString(),
      vaultId: 'vault-nf-1',
      slotNumber: 1,
    },
  ];
  const upg = upgradeManualRenewalToAnnual(sampleRenewals, [sampleVaultAcc], {
    renewalId: 'ren-sp-1',
    newSalePriceBs: 144,
  });
  assert.equal(upg.ok, true);
  assert.equal(sampleRenewals[0].billingCycle, 'anual');
  assert.equal(sampleRenewals[0].salePriceBs, 144);

  // #6, #8, #11, #16: Resumen Global de Bóveda con Comisiones a Revendedores, Proveedor e Invertido en Libres
  const sampleVaultList = [
    sampleVaultAcc,
    {
      id: 'vault-sp-free',
      platform: 'Spotify Premium',
      providerName: 'Proveedor Perú #1',
      costBs: 47.46,
      profiles: [{ slotNumber: 1, status: 'libre', salePriceBs: 50 }],
    },
  ];
  const sampleCommissions = [
    { id: 'com-1', recipientName: 'Revendedor Juan', amountBs: 15, status: 'pendiente' },
    { id: 'com-2', recipientName: 'Cajero Pedro', amountBs: 10, status: 'pagado' },
  ];
  const summary = calculateVaultGlobalProfitSummary(sampleVaultList, sampleCommissions);
  assert.equal(summary.totalCostBs, Number((67.86 + 47.46).toFixed(2)));
  assert.equal(summary.totalRevenueBs, 144);
  assert.equal(summary.investedInFreeAccountsBs, 47.46); // #16
  assert.equal(summary.recoveredCostInSoldAccountsBs, 67.86); // #16
  assert.equal(summary.totalResellerCommissionsBs, 25); // #8 (15 + 10)
  assert.equal(
    summary.totalNetProfitAfterCommissionsBs,
    Number((summary.totalNetProfitBeforeCommissionsBs - 25).toFixed(2))
  );
  assert.equal(summary.lowStockAlert.isLow, true); // #6 (solo 1 libre)
  assert.equal(summary.providerBreakdown.length, 2); // #11

  // #13: Planes de 2 Perfiles (Pack Dúo con descuento automático)
  const duoPlans = buildStreamingDuoProfilePlans(
    { slug: 'netflix-premium', name: 'Netflix 4K', section: 'streaming', packages: [] },
    12.3
  );
  assert.equal(duoPlans.length, 2);
  assert.ok(duoPlans[0].savingsBs > 0);
  assert.equal(duoPlans[1].months, 12);

  // #18: Formatear TODO el stock de ResellMe (en Bs y Euros + 0.99€ comisión) para enviar al Webhook de Discord
  const inspected = inspectResellMeExpensivePlans(
    [
      {
        slug: 'netflix',
        name: 'Netflix',
        variants: [
          { id: 'pv_aeccff8225e0a3c4a113', name: '4K Private Slot', priceEur: 4.0, stock: 5 },
          { id: 'pv_nf_full', name: '4K Full Access', priceEur: 6.5, stock: 0 },
        ],
      },
      {
        slug: 'spotify-individual',
        name: 'Spotify Individual',
        variants: [{ id: 'pv_sp_1', name: '1 Month', priceEur: 2.5, stock: 12 }],
      },
    ],
    { euroRateBs: 13.6, cardFeeEur: 0.99 }
  );
  const discordPayloads = formatResellMeStockDiscordMessages({
    ...inspected,
    euroRateBs: 13.6,
    cardFeeEur: 0.99,
  });
  assert.ok(discordPayloads.length >= 1);
  const desc = discordPayloads[0].embeds[0].description;
  assert.ok(desc.includes('Netflix'));
  assert.ok(desc.includes('67.86 Bs'));
  assert.ok(desc.includes('0.99€'));
});

test('Lote Mejoras Seleccionadas (#3 Renovar +1 Mes/+1 Año en 1 clic, #7 Favoritos ResellMe y Alerta Discord, #9 Copiar Vencimientos Semanales WhatsApp, #11 Combos 2 Servicios, #14 Garantía Proveedor, #17 Ganancias por Mes)', async () => {
  const {
    quickExtendManualRenewal,
    formatWeeklyRenewalsPlainText,
    buildCrossServiceStreamingCombos,
    calculateMonthlyFinancialBreakdown,
    createStreamingVaultAccount,
    calculateVaultAccountFinancials,
  } = await import('./operationsHub.js');
  const {
    toggleResellMeFavoritePlanKey,
    inspectResellMeExpensivePlans,
    formatResellMeStockDiscordMessages,
  } = await import('./resellme.js');

  const nowMs = Date.UTC(2026, 10, 9, 12, 0, 0);

  // #3: Renovar +1 Mes (+30d) o +1 Año (+365d) en 1 clic
  const renewals: any[] = [
    {
      id: 'ren-quick-1',
      customerName: 'Tia de kennet',
      productName: 'Spotify Premium',
      billingCycle: 'mensual',
      paymentStatus: 'pendiente',
      expiresAt: new Date(nowMs + 3 * 86400000).toISOString(),
    },
  ];
  const extMonth = quickExtendManualRenewal(renewals, [], {
    renewalId: 'ren-quick-1',
    extendMode: '1_mes',
    nowMs,
  });
  assert.equal(extMonth.ok, true);
  assert.equal(extMonth.addedDays, 30);
  assert.equal(renewals[0].paymentStatus, 'pagado');

  const extYear = quickExtendManualRenewal(renewals, [], {
    renewalId: 'ren-quick-1',
    extendMode: '1_ano',
    nowMs,
  });
  assert.equal(extYear.ok, true);
  assert.equal(extYear.addedDays, 365);
  assert.equal(renewals[0].billingCycle, 'anual');

  // #9: Copiar todos los vencimientos de la semana en texto plano para WhatsApp
  const weeklyRep = formatWeeklyRenewalsPlainText(
    [
      {
        customerName: 'Tareck',
        whatsapp: '59172148939',
        productName: 'Spotify Premium',
        daysLeft: 3,
        expiresAtDisplay: '12/11/2026',
        paymentStatus: 'pendiente',
        salePriceBs: 50,
      },
      {
        customerName: 'gamma',
        productName: 'Netflix 4K',
        daysLeft: 60,
        expiresAtDisplay: '10/01/2027',
        paymentStatus: 'pagado',
        salePriceBs: 144,
      },
    ],
    [],
    7
  );
  assert.equal(weeklyRep.count, 1);
  assert.ok(weeklyRep.text.includes('Tareck'));
  assert.ok(weeklyRep.text.includes('50.00 Bs'));

  // #11: Armar Combo de 2 servicios distintos en el catálogo (ej. Netflix + Spotify por +45 Bs)
  const nfCombos = buildCrossServiceStreamingCombos(
    { slug: 'netflix', name: 'Netflix 4K Ultra HD', section: 'streaming' },
    [],
    12.3
  );
  assert.ok(nfCombos.length >= 2);
  assert.equal(nfCombos[0].addonPriceBs, 45);
  assert.ok(nfCombos[0].label.includes('Spotify'));

  const spCombos = buildCrossServiceStreamingCombos(
    { slug: 'spotify', name: 'Spotify Premium', section: 'streaming' },
    [],
    12.3
  );
  assert.ok(spCombos.length >= 2);
  assert.ok(spCombos.some((c: any) => c.addonPriceBs === 30 || c.addonPriceBs === 135));

  // #14: Contador de cuántos días le quedan de garantía a tu cuenta con el proveedor
  const vaultWithWarranty = createStreamingVaultAccount({
    platform: 'Netflix 4K Ultra HD',
    email: 'garantia@netflix.com',
    password: 'Clave',
    providerWarrantyDays: 365,
    createdAt: new Date(nowMs - 15 * 86400000).toISOString(),
  });
  assert.equal(vaultWithWarranty.providerWarrantyDays, 365);
  const finWarranty = calculateVaultAccountFinancials(vaultWithWarranty, nowMs);
  assert.equal(finWarranty.providerWarrantyDays, 365);
  assert.equal(finWarranty.providerWarrantyRemainingDays, 350);
  assert.equal(finWarranty.providerWarrantyExpired, false);
  assert.ok(finWarranty.providerWarrantyLabel.includes('350d'));

  // #17: Resumen de ganancias por mes (Noviembre, Diciembre, etc.)
  const monthlyBreakdown = calculateMonthlyFinancialBreakdown({
    orders: [
      {
        id: 'o-nov',
        status: 'entregado',
        amountBs: 100,
        providerCostBs: 70,
        createdAt: '2026-11-05T10:00:00.000Z',
      },
    ],
    streamingVault: [
      {
        id: 'v-nov',
        platform: 'Netflix 4K',
        costBs: 67.86,
        createdAt: '2026-11-08T10:00:00.000Z',
        profiles: [
          {
            slotNumber: 1,
            status: 'ocupado',
            assignedUserNick: 'tia sebas',
            salePriceBs: 144,
            soldAt: '2026-11-08T12:00:00.000Z',
          },
        ],
      },
    ],
    manualCommissions: [
      {
        id: 'c-nov',
        amountBs: 10,
        createdAt: '2026-11-08T15:00:00.000Z',
      },
    ],
    usdRate: 12.3,
  });
  assert.ok(monthlyBreakdown.months.length >= 1);
  const novRow = monthlyBreakdown.months.find((m: any) => m.monthKey === '2026-11');
  assert.ok(novRow);
  assert.equal(novRow.grossRevenueBs, 244);
  assert.equal(novRow.resellerCommissionsBs, 10);

  const kennetCashComm = createManualCommissionEntry({
    recipientName: 'Kennet',
    recipientType: 'revendedor_wa',
    amountBs: 10,
    paymentMethod: 'efectivo',
    concept: 'Comisión por venta WhatsApp (Tia de kennet - Spotify mensual) · 10 Bs en efectivo',
    status: 'pagado',
  });
  assert.equal(kennetCashComm.paymentMethod, 'efectivo');
  assert.equal(kennetCashComm.paymentMethodLabel, '💵 En Efectivo');
  const enrichedKennet = enrichManualCommissionItem(kennetCashComm);
  assert.equal(enrichedKennet.paymentMethod, 'efectivo');
  assert.ok(enrichedKennet.whatsappRequestQrMessage.includes('10,00 Bs en efectivo'));

  // #7: Favoritos vigilados en ResellMe y envío filtrado a Discord
  const mockSettings: any = {
    favoriteResellmePlanKeys: ['pv_aeccff8225e0a3c4a113'],
  };
  const toggledAdd = toggleResellMeFavoritePlanKey(mockSettings, 'spotify-individual::1m');
  assert.equal(toggledAdd.added, true);
  assert.ok(toggledAdd.favoriteKeys.includes('spotify-individual::1m'));

  const rmReport = inspectResellMeExpensivePlans(
    [
      {
        slug: 'netflix',
        name: 'Netflix',
        variants: [{ id: 'pv_aeccff8225e0a3c4a113', name: '4K Slot', priceEur: 3.5, stock: 4 }],
      },
      {
        slug: ' NordVPN ',
        name: 'NordVPN',
        variants: [{ id: 'nord-1y', name: '1 Year', priceEur: 2.0, stock: 10 }],
      },
    ],
    {
      euroRateBs: 13.6,
      cardFeeEur: 0.99,
      favoritePlanKeys: mockSettings.favoriteResellmePlanKeys,
      previousPriceSnapshot: { pv_aeccff8225e0a3c4a113: { baseEur: 4.0, stock: 0 } },
    }
  );
  assert.equal(rmReport.favoritePlans.length, 1);
  assert.equal(rmReport.favoriteAlerts.length, 1);
  assert.equal(rmReport.favoriteAlerts[0].enteredStock, true);
  assert.equal(rmReport.favoriteAlerts[0].droppedPrice, true);

  const favDiscordMsgs = formatResellMeStockDiscordMessages(rmReport, { onlyFavorites: true });
  assert.equal(favDiscordMsgs.length, 1);
  assert.ok(JSON.stringify(favDiscordMsgs[0]).toLowerCase().includes('favorit'));

  // Suma exacta por cantidad de perfiles (1..4 suman 144 Bs c/u; 5 Perfiles = 600 Bs oferta Cuenta Completa; 6P = 744 Bs)
  const {
    calculateMultiProfileStreamingPrice,
    buildStreamingMultiProfileOptions,
  } = await import('./operationsHub.js');

  const p2 = calculateMultiProfileStreamingPrice(144, 2, 12.3);
  assert.equal(p2.totalPriceBs, 288);
  assert.equal(p2.profilesCount, 2);
  assert.equal(p2.sumFormula, '144 + 144 = 288 Bs');

  const p5 = calculateMultiProfileStreamingPrice(144, 5, 12.3);
  assert.equal(p5.totalPriceBs, 600);
  assert.equal(p5.isFiveProfileSpecial, true);

  const p6 = calculateMultiProfileStreamingPrice(144, 6, 12.3);
  assert.equal(p6.totalPriceBs, 744);

  const multiOpts = buildStreamingMultiProfileOptions(144, 6, 12.3);
  assert.equal(multiOpts.length, 6);
  assert.deepEqual(
    multiOpts.map((o: any) => o.totalPriceBs),
    [144, 288, 432, 576, 600, 744]
  );

  const multiRenewal = createManualRenewalEntry({
    customerName: 'Cliente 3 Perfiles',
    whatsapp: '70011223',
    productName: 'Netflix 4K Ultra HD',
    billingCycle: 'anual',
    profilesCount: 3,
    paymentStatus: 'pagado',
  });
  assert.equal(multiRenewal.profilesCount, 3);
  assert.equal(multiRenewal.salePriceBs, 432); // 144 * 3
  assert.equal(multiRenewal.costBs, Number((67.86 * 3).toFixed(2)));
  assert.ok(multiRenewal.productName.includes('3 Perfiles'));

  const fiveProfRenewal = createManualRenewalEntry({
    customerName: 'Cliente 5 Perfiles',
    whatsapp: '70099887',
    productName: 'Netflix 4K Ultra HD',
    billingCycle: 'anual',
    profilesCount: 5,
    paymentStatus: 'pagado',
  });
  assert.equal(fiveProfRenewal.profilesCount, 5);
  assert.equal(fiveProfRenewal.salePriceBs, 600);
});

test('Lote 27 Mejoras Goti Goti (#2, #5, #6, #7, #10, #15, #16, #17, #18, #21, #26, #27, #28, #29, #30, #32, #38, #39, #42, #43, #50)', async () => {
  const {
    calculateNetflixAnnualSavingsComparison,
    buildAnnualPlansShowcase,
    buildStreamingProfileVsFullComparison,
    buildAnsweredCustomerQuestionsForProduct,
    detectEmailTypoSuggestion,
    parseCredentialsParts,
    computeLastRealDeliveryStats,
    searchOrdersByContactOrCode,
    searchAdminGlobalEverything,
    detectDuplicateVaultAccounts,
    buildResellerCurrentAccountsSummary,
    calculateProviderEuroToBsQuote,
    recordProviderPurchaseBatch,
    bulkUpdateServiceDefaultPrices,
    buildDailyOperationsDiscordSummary,
    calculateVaultAccountFinancials,
  } = await import('./operationsHub.js');

  // #2: Calculadora de ahorro anual en Netflix (144 Bs/año = 12 Bs/mes y 5 Perfiles = 600 Bs/año)
  const nfSavings = calculateNetflixAnnualSavingsComparison({ slug: 'netflix', section: 'streaming', packages: [] }, 12.3);
  assert.equal(nfSavings.effectiveMonthlyInAnnualBs, 12);
  assert.equal(nfSavings.annualSavings1pBs, 276);
  assert.equal(nfSavings.annual5pBs, 600);
  assert.equal(nfSavings.fiveProfilesSavingsBs, 120);

  // #10: Fila exclusiva de Cuentas y Planes Anuales
  const sampleCatalog = [
    {
      id: 'stream-netflix',
      slug: 'netflix-premium',
      name: 'Netflix 4K Ultra HD',
      section: 'streaming',
      status: 'operativo',
      packages: [
        { id: 'nf-12m-1p', name: '1 Perfil Anual (12 Meses)', durationMonths: 12, priceBs: 144 },
        { id: 'nf-12m-5p', name: 'Cuenta Completa 5 Perfiles Anual (12 Meses)', durationMonths: 12, priceBs: 600 },
      ],
    },
  ];
  const annualShowcase = buildAnnualPlansShowcase(sampleCatalog, 12.3);
  assert.equal(annualShowcase.length, 2);
  assert.ok(annualShowcase.some((p: any) => p.priceBs === 144));
  assert.ok(annualShowcase.some((p: any) => p.priceBs === 600));

  // #18: Comparador Perfil Individual vs 5 Perfiles (600 Bs)
  const comparator = buildStreamingProfileVsFullComparison({ slug: 'netflix', name: 'Netflix 4K', section: 'streaming' });
  assert.equal(comparator.length, 3);
  assert.equal(comparator[2].priceBs, 600);

  // #16: Preguntas Reales Respondidas por Jhoel
  const faqs = buildAnsweredCustomerQuestionsForProduct({ slug: 'netflix', name: 'Netflix 4K', section: 'streaming' }, []);
  assert.ok(faqs.length >= 2);

  // #17: Detector de error de dedo en correo (@gamil.com -> @gmail.com)
  const typo = detectEmailTypoSuggestion('cliente123@gamil.com');
  assert.equal(typo.hasTypo, true);
  assert.equal(typo.suggestedEmail, 'cliente123@gmail.com');
  const cleanMail = detectEmailTypoSuggestion('cliente123@gmail.com');
  assert.equal(cleanMail.hasTypo, false);

  // #21: Separador de Correo, Contraseña y PIN para botones de copiado en 1 toque
  const parsedCreds = parseCredentialsParts('Correo: netsubpro0+11@gmail.com | Clave: 1tinhyeu | Perfil: 2 | PIN: 4821');
  assert.equal(parsedCreds.email, 'netsubpro0+11@gmail.com');
  assert.equal(parsedCreds.password, '1tinhyeu');
  assert.equal(parsedCreds.pin, '4821');

  // #7: Aviso de última entrega real
  const deliveryStats = computeLastRealDeliveryStats(
    {
      orders: [{ status: 'entregado', gameName: 'Netflix 4K', gameSlug: 'netflix', deliveredAt: new Date(Date.now() - 8 * 60000).toISOString() }],
      streamingVault: [],
      manualRenewals: [],
    },
    Date.now()
  );
  const prodBadge = deliveryStats.getForProduct({ slug: 'netflix', name: 'Netflix 4K' });
  assert.ok(prodBadge.agoLabel.includes('Última entrega real'));

  // #6: Buscador público rápido de pedidos por WhatsApp, correo o código #GR
  const pubSearch = searchOrdersByContactOrCode(
    {
      orders: [
        {
          code: '#GR-8841',
          gameName: 'Netflix 4K Ultra HD',
          packageName: '1 Perfil Anual (12 Meses)',
          amountBs: 144,
          status: 'entregado',
          playerId: '59172148939',
          userEmail: 'tareck@gmail.com',
          createdAt: new Date().toISOString(),
        },
      ],
      manualRenewals: [],
    },
    '72148939'
  );
  assert.equal(pubSearch.ok, true);
  assert.equal(pubSearch.matches[0].code, '#GR-8841');

  // #30: Semáforo de rentabilidad por cuenta madre en Bóveda
  const finGreen = calculateVaultAccountFinancials({
    id: 'v-1',
    platform: 'Netflix 4K',
    costBs: 67.86,
    profiles: [{ slotNumber: 1, status: 'ocupado', salePriceBs: 144 }],
  });
  assert.equal(finGreen.profitSemaphore, 'green');
  assert.ok(finGreen.recoveryProgressPct >= 100);

  // #32: Detector de cuentas duplicadas en Bóveda
  const dupReport = detectDuplicateVaultAccounts([
    { id: 'v1', platform: 'Netflix 4K', email: 'Dup@gmail.com' },
    { id: 'v2', platform: 'Netflix 4K', email: 'dup@gmail.com' },
  ]);
  assert.equal(dupReport.hasDuplicates, true);
  assert.equal(dupReport.duplicatesList.length, 1);

  // #28 & #29: Cuenta corriente por Revendedor (Kennet y otros)
  const resellerSummary = buildResellerCurrentAccountsSummary(
    [
      {
        id: 'com-kennet-1',
        recipientName: 'Kennet (revendedor de waps)',
        amountBs: 10,
        paymentMethod: 'efectivo',
        status: 'pagado',
      },
    ],
    [
      {
        id: 'ren-kennet-1',
        customerName: 'Tia de kennet',
        productName: 'Spotify Premium',
        salePriceBs: 50,
        soldByType: 'revendedor',
        resellerName: 'Kennet (revendedor de waps)',
      },
    ],
    []
  );
  assert.equal(resellerSummary.length, 1);
  assert.equal(resellerSummary[0].paidCashBs, 10);
  assert.ok(resellerSummary[0].salesCount >= 1);

  // #38: Conversor rápido Euro / Dólar / Bolivianos (+0.99€ tarjeta)
  const fxQuote = calculateProviderEuroToBsQuote({ baseEur: 4, cardFeeEur: 0.99, euroRateBs: 13.6, salePriceBs: 144, profilesSold: 5 });
  assert.equal(fxQuote.totalCostBs, 67.86);
  assert.equal(fxQuote.totalRevenueBs, 600);

  // #39 & #42: Historial de lotes comprados y cambio masivo de precios base sin alterar cuentas ya vendidas
  const mockDb: any = {
    products: [
      {
        id: 'stream-netflix',
        slug: 'netflix-premium',
        name: 'Netflix 4K Ultra HD',
        section: 'streaming',
        packages: [
          { id: 'nf-12m-1p', name: '1 Perfil Anual (12 Meses)', durationMonths: 12, priceBs: 144 },
          { id: 'nf-12m-5p', name: 'Cuenta Completa 5 Perfiles Anual (12 Meses)', durationMonths: 12, priceBs: 720 },
        ],
      },
    ],
    streamingVault: [
      {
        id: 'v-sold',
        platform: 'Netflix 4K Ultra HD',
        costBs: 67.86,
        salePriceBs: 144,
        profiles: [
          { slotNumber: 1, status: 'ocupado', assignedUserNick: 'tia sebas', salePriceBs: 144, costBs: 67.86 },
          { slotNumber: 2, status: 'libre', salePriceBs: 144, costBs: 67.86 },
        ],
      },
    ],
    providerPurchaseBatches: [],
  };
  recordProviderPurchaseBatch(mockDb, {
    platform: 'Netflix 4K Ultra HD',
    email: 'lote1@netflix.com',
    costBs: 67.86,
  });
  assert.equal(mockDb.providerPurchaseBatches.length, 1);

  const bulkRes = bulkUpdateServiceDefaultPrices(mockDb, {
    netflixAnnual1PBs: 144,
    netflixAnnual5PBs: 600,
    netflixProviderCostBs: 67.86,
    spotifyMonthlyBs: 50,
    spotifyProviderCostBs: 47.46,
  });
  assert.equal(bulkRes.ok, true);
  assert.equal(mockDb.products[0].packages[1].priceBs, 600);
  assert.equal(mockDb.streamingVault[0].profiles[0].salePriceBs, 144); // preserva precio de cuenta ya vendida

  // #27: Buscador global instantáneo Admin
  const adminHits = searchAdminGlobalEverything(mockDb, 'tia sebas');
  assert.ok(adminHits.totalHits >= 1);

  // #50: Resumen diario automático para Discord
  const dailySummary = buildDailyOperationsDiscordSummary(mockDb);
  assert.ok(dailySummary.discordPayload);
  assert.ok(Array.isArray(dailySummary.discordPayload.embeds));
});

test('Personal de Ventas en Vencimientos, Modalidad Dinámica (Spotify Cuenta Completa vs Netflix Perfiles) y Bot Revisor de Precios de Bóveda (Venta y Costo)', async () => {
  const {
    getSalesStaffRoster,
    addSalesStaffMember,
    removeSalesStaffMember,
    auditAndSyncStreamingVaultPrices,
    createManualRenewalEntry,
    enrichManualRenewalItem,
  } = await import('./operationsHub.js');

  const mockDb: any = {
    settings: {},
    streamingVault: [
      {
        id: 'vault-spotify-bot',
        platform: 'Spotify Premium',
        email: 'spotifybot@gmail.com',
        accountMode: 'cuenta_completa',
        costBs: 12,
        defaultSalePriceBs: 25,
        profiles: [{ slotNumber: 1, status: 'libre', isFullAccount: true }],
      },
      {
        id: 'vault-netflix-bot',
        platform: 'Netflix 4K Ultra HD',
        email: 'netflixbot@gmail.com',
        accountMode: 'perfiles',
        costBs: 12,
        defaultSalePriceBs: 25,
        profiles: [{ slotNumber: 1, status: 'libre', isFullAccount: false }],
      },
    ],
  };

  // 1. Personal de Ventas y Revendedores en Vencimientos
  const initialRoster = getSalesStaffRoster(mockDb);
  assert.ok(initialRoster.some((s: any) => s.name.includes('Jhoel')));
  assert.ok(initialRoster.some((s: any) => s.name.includes('Shirley')));
  assert.ok(initialRoster.some((s: any) => s.name.includes('Kennet')));

  const addedStaff = addSalesStaffMember(mockDb, {
    name: 'Carlos (Personal Tarde)',
    role: 'personal',
    defaultCommissionBs: 5,
    paymentMethod: 'qr',
  });
  assert.equal(addedStaff.ok, true);
  assert.ok(getSalesStaffRoster(mockDb).some((s: any) => s.name === 'Carlos (Personal Tarde)'));

  const removedStaff = removeSalesStaffMember(mockDb, addedStaff.member.id);
  assert.equal(removedStaff.ok, true);

  // 2. Modalidad dinámica en Vencimientos: Spotify = Cuenta Completa vs Netflix = Perfiles
  const spotifyRenewal = createManualRenewalEntry({
    customerName: 'Cliente Spotify',
    productName: 'Spotify Premium Individual',
    accountModality: 'cuenta_completa',
    profilesSold: 1,
    salePriceBs: 50,
    costBs: 47.46,
    soldByType: 'personal',
    resellerName: 'Shirley (Personal Caja)',
  });
  const enrichedSpotify = enrichManualRenewalItem(spotifyRenewal);
  assert.equal(enrichedSpotify.isFullAccount, true);
  assert.ok(enrichedSpotify.modalityBadgeText.includes('Cuenta Completa'));
  assert.equal(enrichedSpotify.soldByType, 'personal');
  assert.ok(enrichedSpotify.soldByBadgeText.includes('Shirley'));

  const netflixRenewal = createManualRenewalEntry({
    customerName: 'Cliente Netflix',
    productName: 'Netflix 4K Ultra HD',
    accountModality: 'perfiles',
    profilesSold: 5,
    salePriceBs: 600,
    costBs: 67.86,
    soldByType: 'revendedor',
    resellerName: 'Kennet (revendedor de waps)',
    commissionBs: 10,
  });
  const enrichedNetflix = enrichManualRenewalItem(netflixRenewal);
  assert.equal(enrichedNetflix.isFullAccount, false);
  assert.equal(enrichedNetflix.profilesSold, 5);
  assert.equal(enrichedNetflix.salePriceBs, 600);
  assert.equal(enrichedNetflix.soldByType, 'revendedor');

  // 3. Bot Revisor Automático de Precios de Bóveda (Venta y Costo)
  const auditReport = auditAndSyncStreamingVaultPrices(mockDb);
  assert.equal(auditReport.ok, true);
  assert.equal(auditReport.totalAccountsChecked, 2);
  assert.equal(mockDb.streamingVault[0].costBs, 47.46);
  assert.equal(mockDb.streamingVault[0].defaultSalePriceBs, 50);
  assert.equal(mockDb.streamingVault[1].costBs, 67.86);
  assert.equal(mockDb.streamingVault[1].defaultSalePriceBs, 144);
});

test('Gestión de Baneo YouTube Premium y Reemplazo de Credenciales del Proveedor por Garantía (0 Bs extra)', async () => {
  const {
    markVaultAccountBannedWarranty,
    replaceBannedVaultCredentialsFromProvider,
    enrichManualRenewalItem,
  } = await import('./operationsHub.js');

  const vault = [
    {
      id: 'vault-yt-1',
      platform: 'YouTube Premium',
      accountAlias: 'Youtube premium 1',
      email: 'xfwz8390@cad.tokopro.co',
      password: '2612*josez',
      costBs: 24.6,
      salePriceBs: 150,
      profiles: [{ slotNumber: 1, status: 'ocupado', assignedUserNick: 'Jhonny', assignedWhatsapp: '59175581097', salePriceBs: 150, costBs: 24.6 }],
    },
  ];
  const renewals = [
    {
      id: 'ren-yt-1',
      vaultId: 'vault-yt-1',
      customerName: 'Jhonny',
      whatsapp: '59175581097',
      productName: 'YouTube Premium',
      accountDetails: 'Correo: xfwz8390@cad.tokopro.co | Contraseña: 2612*josez | Modalidad: Cuenta Completa (YouTube Premium)',
      salePriceBs: 150,
      costBs: 24.6,
      billingCycle: 'anual',
      expiresAt: '2027-11-12T12:00:00.000Z',
    },
  ];

  const banRes = markVaultAccountBannedWarranty(vault, renewals, {
    vaultId: 'vault-yt-1',
    status: 'en_garantia_proveedor',
    note: 'Cuenta baneada por YouTube · Ya hablé con el proveedor',
  });
  assert.equal(banRes.ok, true);
  assert.equal(vault[0].warrantyStatus, 'en_garantia_proveedor');
  assert.equal(renewals[0].warrantyStatus, 'en_garantia_proveedor');
  assert.equal(vault[0].costBs, 24.6);

  const enrichedBanned = enrichManualRenewalItem(renewals[0]);
  assert.ok(enrichedBanned.whatsappWarrantyNoticeUrl.includes('59175581097'));

  const repRes = replaceBannedVaultCredentialsFromProvider(vault, renewals, {
    vaultId: 'vault-yt-1',
    newEmail: 'reemplazo1@cad.tokopro.co',
    newPassword: 'NuevaClave123',
    note: 'Reemplazo entregado por proveedor',
  });
  assert.equal(repRes.ok, true);
  assert.equal(vault[0].email, 'reemplazo1@cad.tokopro.co');
  assert.equal(vault[0].password, 'NuevaClave123');
  assert.equal(vault[0].warrantyStatus, 'reemplazada_garantia');
  assert.equal(vault[0].costBs, 24.6);
  assert.ok(renewals[0].accountDetails.includes('reemplazo1@cad.tokopro.co'));
  assert.ok(repRes.whatsappWarrantyReplacementUrl.includes('59175581097'));
});



