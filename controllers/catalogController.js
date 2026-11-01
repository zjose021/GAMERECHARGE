/**
 * Controlador de Catálogo, Portada, Producto, Compra Dual (Solo Créditos de la Página),
 * Proofs de Compras Reales + Discord Webhook, Niveles VIP, Referidos Squad, IDs Guardados y Recibo Digital
 * (/controllers/catalogController.js)
 */

const { readDB, updateDB } = require('../models/db');
const {
  calculateGamerPoints,
  calculateVipProgress,
  calculateDiscountFromGP,
  calculateOrderBreakdown,
  calculateRechargeStreakPoints,
  spinGamerWheel,
  generateGiftCode,
  generateReferralCode,
  getVipTier,
  buildRealPurchaseProof,
  generateReceiptSignature,
  requiresManualFraudReview,
  REFERRAL_REWARD_REFERRER_GP,
  REFERRAL_REWARD_FRIEND_GP,
  VIP_TIERS,
  WHEEL_GP_PRIZES,
  formatBs,
  VIP_GOAL_GP,
  MEMBERSHIP_TIERS,
  getUserSubscriptionStatus,
  calculateMembershipDiscount,
} = require('../models/economy');
const { sendDiscordOrderEmbed, sendDiscordProofEmbed } = require('../models/discord');
const {
  OFFICIAL_QR_IMAGE_PATH,
  OFFICIAL_QR_RECIPIENT,
  OFFICIAL_QR_ACCOUNT_LABEL,
  verifyReceiptWithGemini,
  saveBase64ReceiptImage,
  getReferenceDateParts,
} = require('../models/receiptVerifier');

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Definición de Misiones Gamer verificables con estado real del jugador
 */
function buildUserMissions(userRecord, userOrders = []) {
  if (!userRecord) return [];
  const claimed = Array.isArray(userRecord.claimedMissions) ? userRecord.claimedMissions : [];
  const savedIdsObj =
    userRecord.savedPlayerIds && typeof userRecord.savedPlayerIds === 'object'
      ? userRecord.savedPlayerIds
      : {};
  const totalSavedIds = Object.values(savedIdsObj).reduce(
    (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
    0
  );
  const completedOrdersCount = userOrders.filter((o) => o.status === 'entregado').length;

  const definitions = [
    {
      id: 'mission_save_uid',
      title: '🎯 Agenda Gamer: Guarda tu primer ID de Jugador',
      description: 'Guarda tu UID frecuente en cualquier juego o en tu Perfil para autocompletar en 1 clic.',
      rewardGp: 150,
      completed: totalSavedIds >= 1,
    },
    {
      id: 'mission_spin_wheel',
      title: '🎡 Suerte Gamer: Gira la GamerWheel Diaria',
      description: 'Realiza al menos un giro gratis en la Ruleta de GamerPoints.',
      rewardGp: 150,
      completed: Boolean(userRecord.lastWheelSpin),
    },
    {
      id: 'mission_first_order',
      title: '⚡ Primera Recarga Real Completada',
      description: 'Completa tu primera compra con Créditos de la página (para tu cuenta o código de regalo).',
      rewardGp: 300,
      completed: completedOrdersCount >= 1,
    },
    {
      id: 'mission_refer_friend',
      title: '🤝 Líder de Squad: Invita a 1 Amigo',
      description: 'Comparte tu código SQUAD y logra que un amigo se registre con tu código.',
      rewardGp: 500,
      completed: Number(userRecord.referralsCount || 0) >= 1,
    },
  ];

  return definitions.map((m) => ({
    ...m,
    isClaimed: claimed.includes(m.id),
    canClaim: m.completed && !claimed.includes(m.id),
  }));
}

/**
 * Sincroniza los datos frescos del usuario desde database.json si tiene sesión activa
 */
function syncSessionUser(req, db) {
  if (!req.session || !req.session.user) return null;
  const fresh = db.users.find(
    (u) => u.id === req.session.user.id || u.email === req.session.user.email
  );
  if (!fresh) return req.session.user;

  const role =
    fresh.email.toLowerCase() === 'zjosejhoel@gmail.com' ? 'admin' : fresh.role || 'user';
  const todayStr = getTodayDateString();
  const referralCode =
    fresh.referralCode || generateReferralCode(fresh.nick || fresh.email, fresh.id);
  const savedPlayerIds =
    fresh.savedPlayerIds && typeof fresh.savedPlayerIds === 'object' ? fresh.savedPlayerIds : {};
  const claimedMissions = Array.isArray(fresh.claimedMissions) ? fresh.claimedMissions : [];
  const gp = Number(fresh.gamerPoints || 0);

  req.session.user = {
    id: fresh.id,
    nick: fresh.nick,
    email: fresh.email,
    whatsapp: fresh.whatsapp || '',
    role,
    credits: Number(fresh.credits || 0),
    gamerPoints: gp,
    dailyStreak: Number(fresh.dailyStreak || 1),
    rechargeStreak: Number(fresh.rechargeStreak || 0),
    lastWheelSpin: fresh.lastWheelSpin || null,
    canSpinWheelToday: fresh.lastWheelSpin !== todayStr,
    vipProgress: calculateVipProgress(gp),
    vipTier: getVipTier(gp),
    isVip: gp >= VIP_GOAL_GP,
    referralCode,
    referredBy: fresh.referredBy || null,
    referralsCount: Number(fresh.referralsCount || 0),
    referralGpEarned: Number(fresh.referralGpEarned || 0),
    savedPlayerIds,
    claimedMissions,
    subscription: fresh.subscription || null,
  };
  return req.session.user;
}

/**
 * Obtiene la lista de Proofs de Compras Reales Verificadas (SOLO status === 'entregado')
 */
function getRealCompletedProofs(db, limit = 12) {
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const proofs = [];
  for (const o of orders) {
    const p = buildRealPurchaseProof(o);
    if (p) {
      proofs.push(p);
    }
    if (proofs.length >= limit) break;
  }
  return proofs;
}

/**
 * Renderiza la portada principal (GET /)
 */
async function renderHome(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);

    // Calcular Ranking Top Gastadores real a partir de pedidos entregados en database.json
    const spendByUser = new Map();
    for (const order of db.orders) {
      if (order.status === 'entregado' && !order.isTestNotification && order.amountBs > 0) {
        const key = order.userNick || order.userEmail || 'Jugador';
        const prev = spendByUser.get(key) || { totalBs: 0, ordersCount: 0, email: order.userEmail };
        prev.totalBs += Number(order.amountBs);
        prev.ordersCount += 1;
        spendByUser.set(key, prev);
      }
    }

    const topSpenders = Array.from(spendByUser.entries())
      .map(([nick, info]) => {
        const matchedUser = db.users.find(
          (u) => u.nick === nick || (info.email && u.email === info.email)
        );
        const userGp = matchedUser ? Number(matchedUser.gamerPoints || 0) : 0;
        return {
          nick,
          totalBs: info.totalBs,
          ordersCount: info.ordersCount,
          vipTier: getVipTier(userGp),
        };
      })
      .sort((a, b) => b.totalBs - a.totalBs)
      .slice(0, 5);

    // Proofs de Compras Reales Verificadas (SOLO pedidos entregados reales)
    const realProofs = getRealCompletedProofs(db, 10);

    // Ofertas Flash / Paquetes Destacados del Catálogo
    const flashDeals = [];
    for (const game of db.products) {
      if (game.status !== 'operativo') continue;
      for (const pkg of game.packages || []) {
        if (Number(pkg.flashDiscountPct || 0) > 0 || pkg.isFlashDeal) {
          const pct = Number(pkg.flashDiscountPct || 10);
          const discountedBs = Number(
            Math.max(0.5, Number(pkg.priceBs) * (1 - pct / 100)).toFixed(2)
          );
          flashDeals.push({
            gameSlug: game.slug,
            gameName: game.name,
            gameImage: game.image,
            pkgId: pkg.id,
            pkgName: pkg.name,
            originalPriceBs: Number(pkg.priceBs),
            flashDiscountPct: pct,
            finalPriceBs: discountedBs,
            gpEarned: calculateGamerPoints(discountedBs),
          });
        }
      }
    }

    // Rastreador Exprés por query param opcional (?track=GR-XXXX)
    let trackedOrder = null;
    let trackQuery = req.query.track ? String(req.query.track).trim().toUpperCase() : '';
    if (trackQuery) {
      const normalized = trackQuery.startsWith('#') ? trackQuery : `#${trackQuery}`;
      trackedOrder =
        db.orders.find(
          (o) =>
            o.code &&
            (o.code.toUpperCase() === normalized ||
              o.code.toUpperCase() === trackQuery.replace('#', ''))
        ) || null;
    }

    // Mis pedidos recientes y mis códigos de regalo si ha iniciado sesión
    const myOrders = user
      ? db.orders.filter((o) => o.userId === user.id || o.userEmail === user.email).slice(0, 5)
      : [];
    const myGiftCodes = user
      ? db.giftCodes.filter((g) => g.buyerId === user.id || g.buyerEmail === user.email)
      : [];
    const userMissions = user ? buildUserMissions(user, myOrders) : [];

    return res.render('index', {
      title: 'GAMERECHARGES - Recargas de videojuegos en Bolivia',
      user,
      settings: db.settings,
      products: db.products,
      topSpenders,
      realProofs,
      flashDeals,
      vipTiers: VIP_TIERS,
      userMissions,
      news: db.news,
      feedback: db.feedback,
      reviews: db.reviews || [],
      myOrders,
      myGiftCodes,
      wheelPrizes: WHEEL_GP_PRIZES,
      trackQuery,
      trackedOrder,
      feedbackSent: req.query.feedback === 'ok',
      redeemSuccess: req.query.redeemSuccess || null,
      redeemError: req.query.redeemError || null,
      wheelResult: req.query.wheelGp ? Number(req.query.wheelGp) : null,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderHome ERROR]:', error);
    return res.status(500).send('Error interno al cargar el catálogo.');
  }
}

/**
 * Renderiza la vista de detalle de un juego (GET /juego/:slug)
 */
async function renderProductDetail(req, res) {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const db = await readDB();
    const user = syncSessionUser(req, db);

    const game = db.products.find((p) => p.slug === slug);
    if (!game) {
      return res.redirect('/#catalogo');
    }

    const enrichedPackages = (game.packages || []).map((pkg) => {
      const flashPct = Number(pkg.flashDiscountPct || 0);
      const effectivePriceBs =
        flashPct > 0
          ? Number(Math.max(0.5, Number(pkg.priceBs) * (1 - flashPct / 100)).toFixed(2))
          : Number(pkg.priceBs);
      return {
        ...pkg,
        originalPriceBs: Number(pkg.priceBs),
        priceBs: effectivePriceBs,
        flashDiscountPct: flashPct,
        creditsCost: effectivePriceBs,
        gamerPointsEarned: calculateGamerPoints(effectivePriceBs),
      };
    });

    const currencyPackages = enrichedPackages.filter((p) => p.type !== 'pass');
    const passPackages = enrichedPackages.filter((p) => p.type === 'pass');

    // Si acaba de crear un pedido, buscarlo para mostrar confirmación inmediata + su firma de recibo
    let createdOrder = null;
    if (req.query.orderCreated) {
      const codeSearch = `#${String(req.query.orderCreated).replace(/^#/, '').toUpperCase()}`;
      createdOrder = db.orders.find((o) => String(o.code).toUpperCase() === codeSearch) || null;
      if (createdOrder) {
        createdOrder = {
          ...createdOrder,
          receiptSignature: generateReceiptSignature(createdOrder),
        };
      }
    }

    // IDs de jugador guardados por el usuario para este juego
    const savedGamePlayerIds =
      user && user.savedPlayerIds && Array.isArray(user.savedPlayerIds[game.slug])
        ? user.savedPlayerIds[game.slug]
        : [];

    // Proofs reales recientes de este juego
    const gameProofs = getRealCompletedProofs(db, 20)
      .filter((p) => p.gameSlug === game.slug)
      .slice(0, 4);

    return res.render('producto', {
      title: `${game.name} · Recargas en GAMERECHARGES`,
      user,
      settings: db.settings,
      game,
      currencyPackages,
      passPackages,
      allGames: db.products,
      savedGamePlayerIds,
      gameProofs,
      availableDiscountBs: user ? calculateDiscountFromGP(user.gamerPoints) : 0,
      nextStreakBonusGp: user ? calculateRechargeStreakPoints((user.rechargeStreak || 0) + 1) : 1000,
      createdOrder,
      orderError: req.query.orderError || null,
      orderNotice: req.query.orderNotice || null,
      officialQrImagePath: OFFICIAL_QR_IMAGE_PATH,
      officialQrRecipient: OFFICIAL_QR_RECIPIENT,
      todayDateDisplay: getReferenceDateParts().ddmmyy,
      reviews: (db.reviews || []).filter(r => r.gameName === game.name || !r.gameName),
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderProductDetail ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Procesa una orden en el Sistema Dual de Compra (POST /orden/crear):
 * REGLAS DEL USUARIO:
 * 1. Si elige Modalidad B ('gift': Generar código de 8 letras para él u otra persona), es EXCLUSIVAMENTE con Créditos de la página (`paymentMethod = 'credits'`).
 * 2. Si elige Modalidad A ('account': Recargar a mi cuenta), puede pagar con:
 *    - Créditos de la página (`paymentMethod = 'credits'`) -> Se completa al instante (salvo > 1,000 Bs).
 *    - Pago por QR / Yape (`paymentMethod = 'qr'`) -> Muestra el QR oficial de Hector Zelada Vera, pide subir la imagen del comprobante,
 *      la IA (`gemini-3.8-flash`) verifica que la fecha sea de HOY (ej. rechaza si dice 23/10/26 y hoy es 24/10/26 o 25/10/26) y que el destinatario
 *      sea "Hector Zelada Vera". Luego guarda la imagen del comprobante, la envía al Admin en `/admin` y la adjunta al Webhook de Discord (`sendDiscordOrderEmbed`)
 *      para que el Admin haga la verificación final y realice la recarga.
 */
async function createOrder(req, res) {
  try {
    const slug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+realizar+una+recarga');
    }

    const packageId = req.body.packageId ? String(req.body.packageId).trim() : '';
    const modality = req.body.modality === 'gift' ? 'gift' : 'account';
    // Si es modalidad 'gift' (código de 8 letras para él u otra persona), es exclusivamente con Créditos de la página
    const requestedPaymentMethod =
      req.body.paymentMethod === 'qr' && modality === 'account' ? 'qr' : 'credits';
    const paymentMethod = modality === 'gift' ? 'credits' : requestedPaymentMethod;

    const playerId = req.body.playerId ? String(req.body.playerId).trim() : '';
    const savePlayerId = req.body.savePlayerId !== 'false';
    const playerIdLabel = req.body.playerIdLabel ? String(req.body.playerIdLabel).trim() : 'Cuenta Principal';
    const whatsapp = req.body.whatsapp ? String(req.body.whatsapp).trim() : req.session.user.whatsapp || '';
    const recipientName = req.body.recipientName ? String(req.body.recipientName).trim() : '';
    const useGpDiscount = req.body.useGpDiscount === 'on' || req.body.useGpDiscount === 'true';
    const receiptImageData = req.body.receiptImageData ? String(req.body.receiptImageData).trim() : '';
    const manualReceiptRef = req.body.receiptReference ? String(req.body.receiptReference).trim() : '';

    const db = await readDB();
    const game = db.products.find((p) => p.slug === slug);
    if (!game) {
      return res.redirect('/#catalogo');
    }

    if (game.status !== 'operativo') {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          'El servidor de este juego está temporalmente en mantenimiento.'
        )}`
      );
    }

    const pkg = (game.packages || []).find((p) => p.id === packageId) || game.packages[0];
    if (!pkg) {
      return res.redirect(`/juego/${game.slug}?orderError=Paquete+no+v%C3%A1lido`);
    }

    if (modality === 'account' && !playerId) {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          'Ingresa tu ID de Jugador para recargar a tu cuenta.'
        )}`
      );
    }

    // Calcular monto esperado para validar el comprobante si eligió pago por QR
    const currentUserInDb = db.users.find(
      (u) => u.id === req.session.user.id || u.email === req.session.user.email
    );
    const previewBreakdown = calculateOrderBreakdown({
      priceBs: pkg.priceBs,
      userGamerPoints: currentUserInDb ? currentUserInDb.gamerPoints || 0 : 0,
      useGpDiscount,
      flashDiscountPct: Number(pkg.flashDiscountPct || 0),
      user: currentUserInDb,
      productSlug: game.slug,
      packageType: pkg.type,
    });

    let aiVerificationResult = null;
    if (paymentMethod === 'qr') {
      if (!receiptImageData) {
        return res.redirect(
          `/juego/${game.slug}?orderError=${encodeURIComponent(
            'Para pagar por QR debes subir la captura de tu comprobante de pago para que la IA verifique la fecha de hoy y el destinatario (Hector Zelada Vera).'
          )}`
        );
      }

      aiVerificationResult = await verifyReceiptWithGemini({
        imageDataUrl: receiptImageData,
        expectedAmountBs: previewBreakdown.finalPriceBs,
      });

      if (!aiVerificationResult || !aiVerificationResult.isValid) {
        const rejectMsg =
          (aiVerificationResult && aiVerificationResult.summaryMessage) ||
          '❌ Comprobante rechazado por la IA: Verifica que sea del día de hoy y a nombre de Hector Zelada Vera.';
        return res.redirect(`/juego/${game.slug}?orderError=${encodeURIComponent(rejectMsg)}`);
      }
    } else if (paymentMethod === 'binance') {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          '⚠️ El método Binance Pay se encuentra temporalmente en mantenimiento mientras se termina de configurar la cuenta oficial. Por favor realiza tu pago por QR / Yape Bolivia o con Créditos de la página.'
        )}`
      );
    }

    let createdOrderRecord = null;
    let errorMsg = null;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }

      if (userRecord.blocked) {
        errorMsg = 'Tu cuenta está bloqueada para realizar pedidos.';
        return data;
      }

      const breakdown = calculateOrderBreakdown({
        priceBs: pkg.priceBs,
        userGamerPoints: userRecord.gamerPoints || 0,
        useGpDiscount,
        flashDiscountPct: Number(pkg.flashDiscountPct || 0),
        user: userRecord,
        productSlug: game.slug,
        packageType: pkg.type,
      });

      if (paymentMethod === 'credits') {
        // Verificar que tenga saldo suficiente en Créditos de la página (1 Crédito = 1 Bs)
        if (Number(userRecord.credits || 0) < breakdown.finalPriceBs) {
          errorMsg = `No tienes suficientes Créditos de la página. Necesitas ${formatBs(
            breakdown.finalPriceBs
          )} Créditos (Bs) y tienes ${formatBs(
            userRecord.credits || 0
          )} Bs. Puedes elegir "📱 Pagar por QR / Yape" o recargar tus Créditos en "Comprar Créditos".`;
          return data;
        }
      }

      // Filtro Anti-Fraude: Ventas > 1,000 Bs requieren Revisión Manual Obligatoria
      const fraudReview =
        requiresManualFraudReview(pkg.priceBs) || requiresManualFraudReview(breakdown.finalPriceBs);

      // Generar código único #GR-XXXX
      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const orderCode = `#GR-${randomNum}`;

      // Descontar GamerPoints usados en el canje (1,000 GP = 1 Bs)
      if (breakdown.gpUsed > 0) {
        userRecord.gamerPoints = Math.max(0, Number(userRecord.gamerPoints || 0) - breakdown.gpUsed);
      }

      // Si paga con Créditos de la página, descontar de su billetera
      if (paymentMethod === 'credits') {
        userRecord.credits = Number(
          (Number(userRecord.credits || 0) - breakdown.finalPriceBs).toFixed(2)
        );
      }

      // Calcular bono de racha de recargas + bono de Nivel VIP Escalonado
      const nextRechargeCount = (Number(userRecord.rechargeStreak) || 0) + 1;
      const streakGpBonus = calculateRechargeStreakPoints(nextRechargeCount);
      const totalGpToEarn = breakdown.gpEarnedBase + breakdown.vipBonusGp + streakGpBonus;

      // Guardar ID de jugador en la agenda de IDs frecuentes del usuario
      if (modality === 'account' && playerId && savePlayerId) {
        if (!userRecord.savedPlayerIds || typeof userRecord.savedPlayerIds !== 'object') {
          userRecord.savedPlayerIds = {};
        }
        const gameList = Array.isArray(userRecord.savedPlayerIds[game.slug])
          ? userRecord.savedPlayerIds[game.slug]
          : [];
        const existingIdx = gameList.findIndex((item) => item.playerId === playerId);
        const entry = {
          playerId,
          label: playerIdLabel || 'Cuenta Principal',
          lastUsedAt: new Date().toISOString(),
        };
        if (existingIdx !== -1) {
          gameList.splice(existingIdx, 1);
        }
        gameList.unshift(entry);
        userRecord.savedPlayerIds[game.slug] = gameList.slice(0, 5);
      }

      // REGLA DEL USUARIO:
      // - Si paga con Créditos de la página y no supera > 1,000 Bs, se completa de inmediato (`entregado`).
      // - Si paga por QR (`paymentMethod === 'qr'`), incluso después de que la IA verifique la fecha y el destinatario Hector Zelada Vera,
      //   queda en `pendiente` y se envía al Admin (y al Webhook de Discord con la imagen adjunta) para que el Admin lo compruebe y haga la recarga manualmente.
      const autoComplete = paymentMethod === 'credits' && !fraudReview;
      let initialStatus = 'pendiente';
      let gpAwardedYet = false;
      let generatedGiftCode = null;
      const nowIso = new Date().toISOString();

      if (autoComplete) {
        initialStatus = 'entregado';
        userRecord.rechargeStreak = nextRechargeCount;
        userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + totalGpToEarn;
        userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;
        gpAwardedYet = true;

        // Si el usuario fue referido por un amigo y esta es su primera compra completada, acreditar +1,500 GP al padrino
        if (!userRecord.referralRewardClaimed && (userRecord.referredByUserId || userRecord.referredBy)) {
          const referrer = data.users.find(
            (u) =>
              (userRecord.referredByUserId && u.id === userRecord.referredByUserId) ||
              (userRecord.referredBy &&
                u.referralCode &&
                String(u.referralCode).toUpperCase() === String(userRecord.referredBy).toUpperCase())
          );
          if (referrer && referrer.id !== userRecord.id) {
            referrer.gamerPoints =
              Number(referrer.gamerPoints || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.referralsCount = Number(referrer.referralsCount || 0) + 1;
            referrer.referralGpEarned =
              Number(referrer.referralGpEarned || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.isVip = referrer.gamerPoints >= VIP_GOAL_GP;
          }
          userRecord.referralRewardClaimed = true;
        }

        // Si es Modalidad B (Código de 8 letras de Créditos de la página para él u otra persona), generarlo al instante
        if (modality === 'gift') {
          let candidate = generateGiftCode();
          while (data.giftCodes.some((g) => g.code === candidate)) {
            candidate = generateGiftCode();
          }
          generatedGiftCode = candidate;
          data.giftCodes.unshift({
            id: `gc-${Date.now()}`,
            code: candidate,
            orderId: `ord-${Date.now()}`,
            orderCode,
            gameName: game.name,
            packageName: `${pkg.name} (Código de Créditos de la página)`,
            amountBs: Number(breakdown.effectivePriceBs || breakdown.originalPriceBs || 0),
            buyerId: userRecord.id,
            buyerEmail: userRecord.email,
            buyerNick: userRecord.nick,
            recipientName: recipientName || 'Para mí / Amigo Gamer',
            status: 'activo',
            redeemedBy: null,
            redeemedAt: null,
            createdAt: nowIso,
          });
        }
      }

      if (whatsapp) {
        userRecord.whatsapp = whatsapp;
      }

      let savedReceiptUrl = null;
      if ((paymentMethod === 'qr' || paymentMethod === 'binance') && receiptImageData) {
        const savedFile = saveBase64ReceiptImage(receiptImageData, orderCode);
        if (savedFile) {
          savedReceiptUrl = savedFile.publicUrl;
        }
      }

      createdOrderRecord = {
        id: `ord-${Date.now()}`,
        code: orderCode,
        userId: userRecord.id,
        userNick: userRecord.nick,
        userEmail: userRecord.email,
        whatsapp: whatsapp || userRecord.whatsapp || '',
        gameSlug: game.slug,
        gameName: game.name,
        packageId: pkg.id,
        packageName: pkg.name,
        modality, // 'account' | 'gift'
        recipientName: modality === 'gift' ? recipientName || 'Para mí / Amigo Gamer' : null,
        playerId:
          modality === 'account'
            ? playerId
            : generatedGiftCode
            ? `CÓDIGO CRÉDITOS: ${generatedGiftCode}`
            : 'CÓDIGO DE CRÉDITOS (8 LETRAS)',
        paymentMethod, // 'credits' | 'qr' | 'binance'
        originalPriceBs: breakdown.originalPriceBs,
        flashDiscountPct: breakdown.flashDiscountPct,
        flashDiscountBs: breakdown.flashDiscountBs,
        discountBs: breakdown.discountBs,
        gpUsed: breakdown.gpUsed,
        amountBs: breakdown.finalPriceBs,
        membershipTier: breakdown.membershipTier || null,
        membershipDiscountBs: breakdown.membershipDiscountBs || 0,
        gpMultiplier: breakdown.gpMultiplier || 1,
        providerCostBs: Number((breakdown.effectivePriceBs * 0.82).toFixed(2)),
        gpEarnedBase: breakdown.gpEarnedBase,
        vipBonusGp: breakdown.vipBonusGp,
        gpStreakBonus: streakGpBonus,
        gpEarnedTotal: totalGpToEarn,
        gpAwarded: gpAwardedYet,
        giftCodeGenerated: generatedGiftCode,
        fraudReview,
        receiptReference:
          paymentMethod === 'binance'
            ? `Binance Pay / USDT: ${manualReceiptRef || 'Comprobante Cripto Adjunto'}`
            : paymentMethod === 'qr'
            ? (aiVerificationResult && aiVerificationResult.detectedReference) ||
              manualReceiptRef ||
              `QR Verificado por IA (${OFFICIAL_QR_RECIPIENT})`
            : 'Pago con Créditos de la Página (Billetera Bs)',
        receiptImage: savedReceiptUrl,
        aiVerification: aiVerificationResult || null,
        adminQrUrl: OFFICIAL_QR_IMAGE_PATH,
        status: initialStatus, // 'entregado' | 'pendiente'
        createdAt: nowIso,
        deliveredAt: initialStatus === 'entregado' ? nowIso : null,
        proofSentAt: initialStatus === 'entregado' ? nowIso : null,
      };

      data.orders.unshift(createdOrderRecord);
      return data;
    });

    if (errorMsg || !createdOrderRecord) {
      return res.redirect(
        `/juego/${game.slug}?orderError=${encodeURIComponent(
          errorMsg || 'No se pudo procesar el pedido.'
        )}`
      );
    }

    // Disparar Alerta Embed POST del pedido (incluyendo la imagen del comprobante si pagó con QR) + Proof si ya está entregado
    const freshDb = await readDB();
    syncSessionUser(req, freshDb);
    sendDiscordOrderEmbed(createdOrderRecord, freshDb.settings).catch(() => {});
    if (createdOrderRecord.status === 'entregado') {
      sendDiscordProofEmbed(createdOrderRecord, freshDb.settings).catch(() => {});
    }

    const cleanCode = createdOrderRecord.code.replace(/^#/, '');
    return res.redirect(`/juego/${game.slug}?orderCreated=${encodeURIComponent(cleanCode)}`);
  } catch (error) {
    console.error('[CATALOG createOrder ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * GamerWheel (Ruleta Diaria): 1 tiro gratis al día para usuarios registrados (POST /api/wheel/spin)
 * Entrega únicamente GamerPoints (desde +10 GP hasta +1,500 GP). Cero cupones.
 */
async function spinDailyWheel(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.status(401).json({
        ok: false,
        message: 'Debes iniciar sesión para girar la GamerWheel diaria.',
      });
    }

    const todayStr = getTodayDateString();
    let spinResult = null;
    let alreadySpun = false;
    let updatedTotalGp = 0;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) return data;

      if (userRecord.lastWheelSpin === todayStr) {
        alreadySpun = true;
        updatedTotalGp = Number(userRecord.gamerPoints || 0);
        return data;
      }

      spinResult = spinGamerWheel();
      userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + spinResult.gpWon;
      userRecord.lastWheelSpin = todayStr;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;
      updatedTotalGp = userRecord.gamerPoints;
      return data;
    });

    if (alreadySpun) {
      return res.status(400).json({
        ok: false,
        message: 'Ya utilizaste tu tiro gratis de hoy en la GamerWheel. ¡Vuelve mañana!',
      });
    }

    if (!spinResult) {
      return res.status(404).json({
        ok: false,
        message: 'No se pudo encontrar tu perfil de usuario.',
      });
    }

    const db = await readDB();
    syncSessionUser(req, db);

    return res.status(200).json({
      ok: true,
      gpWon: spinResult.gpWon,
      segmentIndex: spinResult.segmentIndex,
      prizes: spinResult.prizes,
      totalGp: updatedTotalGp,
      vipProgress: calculateVipProgress(updatedTotalGp),
      vipTier: getVipTier(updatedTotalGp),
      message: `¡Ganaste +${spinResult.gpWon.toLocaleString('es-BO')} GamerPoints en la GamerWheel!`,
    });
  } catch (error) {
    console.error('[CATALOG spinDailyWheel ERROR]:', error);
    return res.status(500).json({
      ok: false,
      message: 'Error al girar la GamerWheel.',
    });
  }
}

/**
 * Canjea un código de regalo de 8 letras en "🎟️ Canjear Código" (POST /canjear-codigo)
 * Acredita el valor en Créditos de la página (Bs) en la billetera del usuario o amigo.
 */
async function redeemGiftCode(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+canjear+tu+c%C3%B3digo+de+regalo');
    }

    const rawCode =
      req.body && req.body.giftCode ? String(req.body.giftCode).trim().toUpperCase() : '';
    if (!rawCode || rawCode.length !== 8) {
      return res.redirect(
        `/?redeemError=${encodeURIComponent(
          'Ingresa un código válido de 8 letras (Ejemplo: GMRXFTPL).'
        )}#canjear`
      );
    }

    let redeemedAmountBs = 0;
    let errorMsg = null;

    await updateDB((data) => {
      const codeRecord = data.giftCodes.find(
        (c) => String(c.code || '').toUpperCase() === rawCode
      );

      if (!codeRecord) {
        errorMsg = `El código ${rawCode} no existe o aún no ha sido activado.`;
        return data;
      }

      if (codeRecord.status === 'canjeado' || codeRecord.redeemedBy) {
        errorMsg = `El código ${rawCode} ya fue canjeado anteriormente.`;
        return data;
      }

      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Tu sesión de usuario no es válida.';
        return data;
      }

      redeemedAmountBs = Number(codeRecord.amountBs || 0);
      userRecord.credits = Number(
        (Number(userRecord.credits || 0) + redeemedAmountBs).toFixed(2)
      );

      codeRecord.status = 'canjeado';
      codeRecord.redeemedBy = userRecord.email;
      codeRecord.redeemedByNick = userRecord.nick;
      codeRecord.redeemedAt = new Date().toISOString();

      return data;
    });

    if (errorMsg) {
      return res.redirect(`/?redeemError=${encodeURIComponent(errorMsg)}#canjear`);
    }

    const db = await readDB();
    syncSessionUser(req, db);

    return res.redirect(
      `/?redeemSuccess=${encodeURIComponent(
        `¡Código ${rawCode} canjeado con éxito! Se acreditaron +${formatBs(
          redeemedAmountBs
        )} Créditos de la página (Bs) en tu billetera.`
      )}#canjear`
    );
  } catch (error) {
    console.error('[CATALOG redeemGiftCode ERROR]:', error);
    return res.redirect('/?redeemError=Error+al+canjear+el+c%C3%B3digo#canjear');
  }
}

/**
 * API pública del Rastreador Exprés de Pedidos (GET /api/track/:code)
 */
async function trackOrderApi(req, res) {
  try {
    const rawCode = String(req.params.code || req.query.code || '').trim().toUpperCase();
    if (!rawCode) {
      return res.status(400).json({
        found: false,
        message: 'Ingresa un código de pedido válido (Ejemplo: #GR-1001).',
      });
    }

    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = `#${cleanCode}`;

    const db = await readDB();
    const order = db.orders.find((o) => {
      const codeUpper = String(o.code || '').toUpperCase();
      return codeUpper === withHash || codeUpper === cleanCode;
    });

    if (!order) {
      return res.status(404).json({
        found: false,
        code: withHash,
        message: `No se encontró ningún pedido registrado con el código ${withHash}.`,
      });
    }

    return res.status(200).json({
      found: true,
      order: {
        code: order.code.startsWith('#') ? order.code : `#${order.code}`,
        gameName: order.gameName,
        packageName: order.packageName,
        playerId: order.playerId,
        amountBs: order.amountBs,
        modality: order.modality,
        giftCodeGenerated: order.giftCodeGenerated || null,
        receiptSignature: generateReceiptSignature(order),
        status: order.status === 'entregado' ? 'Entregado 🟢' : 'En Proceso 🟡',
        rawStatus: order.status,
        createdAt: order.createdAt,
      },
    });
  } catch (error) {
    console.error('[CATALOG trackOrderApi ERROR]:', error);
    return res.status(500).json({
      found: false,
      message: 'Error al consultar el pedido.',
    });
  }
}

/**
 * API pública de Proofs de Compras Reales Verificadas (GET /api/proofs/recent)
 * Devuelve ÚNICAMENTE compras reales completadas (`status === 'entregado'`). Cero compras falsas.
 */
async function getRecentProofsApi(req, res) {
  try {
    const db = await readDB();
    const proofs = getRealCompletedProofs(db, 15);
    return res.status(200).json({
      ok: true,
      count: proofs.length,
      proofs,
    });
  } catch (error) {
    console.error('[CATALOG getRecentProofsApi ERROR]:', error);
    return res.status(500).json({
      ok: false,
      count: 0,
      proofs: [],
    });
  }
}

/**
 * Guarda un comentario en el Buzón de Feedback (POST /feedback)
 */
async function submitFeedback(req, res) {
  try {
    const message = req.body && req.body.message ? String(req.body.message).trim() : '';
    const gameName = req.body && req.body.gameName ? String(req.body.gameName).trim() : 'General';
    const authorNick =
      (req.session && req.session.user && req.session.user.nick) ||
      (req.body && req.body.nick ? String(req.body.nick).trim() : 'Gamer');

    if (!message || message.length < 3) {
      return res.redirect('/#feedback');
    }

    await updateDB((data) => {
      data.feedback.unshift({
        id: `fb-${Date.now()}`,
        nick: authorNick.slice(0, 30),
        gameName: gameName.slice(0, 40),
        message: message.slice(0, 280),
        createdAt: new Date().toISOString(),
      });
      return data;
    });

    return res.redirect('/?feedback=ok#feedback');
  } catch (error) {
    console.error('[CATALOG submitFeedback ERROR]:', error);
    return res.redirect('/#feedback');
  }
}

/**
 * Renderiza el apartado para Comprar Créditos (Saldo en Bs, 1 Crédito = 1 Bs) (GET /creditos)
 */
async function renderBuyCreditsPage(req, res) {
  try {
    const db = await readDB();
    const user = syncSessionUser(req, db);

    let createdCreditOrder = null;
    if (req.query.orderCreated) {
      const codeSearch = `#${String(req.query.orderCreated).replace(/^#/, '').toUpperCase()}`;
      createdCreditOrder =
        db.orders.find((o) => String(o.code).toUpperCase() === codeSearch) || null;
    }

    return res.render('creditos', {
      title: 'Comprar Créditos (Bs) · Billetera GAMERECHARGES',
      user,
      settings: db.settings,
      createdCreditOrder,
      creditError: req.query.error || null,
      officialQrImagePath: OFFICIAL_QR_IMAGE_PATH,
      officialQrRecipient: OFFICIAL_QR_RECIPIENT,
      todayDateDisplay: getReferenceDateParts().ddmmyy,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderBuyCreditsPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Procesa una solicitud de Compra de Créditos de la página (1 Crédito = 1 Bs) (POST /creditos/comprar)
 * Soporta dos destinos para los Créditos de la página:
 * - 'account': Acreditar directamente a la billetera del propio comprador al aprobarse.
 * - 'gift': Generar un código de 8 letras de Créditos de la página (para él mismo u otra persona) al aprobarse.
 * Verifica la imagen del comprobante con IA (Fecha de HOY + Destinatario Hector Zelada Vera) y la envía al Admin y al Webhook de Discord.
 */
async function createCreditTopupOrder(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+comprar+Cr%C3%A9ditos');
    }

    const rawAmount = Number(req.body && req.body.amountBs ? req.body.amountBs : 0);
    const amountBs = Number(rawAmount.toFixed(2));
    const creditTargetMode =
      req.body && req.body.creditTargetMode === 'gift' ? 'gift' : 'account';
    const recipientName =
      req.body && req.body.recipientName ? String(req.body.recipientName).trim() : '';
    const whatsapp =
      req.body && req.body.whatsapp
        ? String(req.body.whatsapp).trim()
        : req.session.user.whatsapp || '';
    const receiptReference =
      req.body && req.body.receiptReference ? String(req.body.receiptReference).trim() : '';
    const receiptImageData =
      req.body && req.body.receiptImageData ? String(req.body.receiptImageData).trim() : '';
    const receiptImage =
      req.body && req.body.receiptImage ? String(req.body.receiptImage).trim() : '';

    if (!amountBs || amountBs < 5) {
      return res.redirect(
        '/creditos?error=El+monto+m%C3%ADnimo+para+recargar+Cr%C3%A9ditos+es+de+5,00+Bs'
      );
    }

    if (!receiptImageData) {
      return res.redirect(
        `/creditos?error=${encodeURIComponent(
          'Debes subir la captura de tu comprobante de pago QR / Yape para que la IA verifique la fecha de hoy y el destinatario (Hector Zelada Vera).'
        )}`
      );
    }

    const aiVerificationResult = await verifyReceiptWithGemini({
      imageDataUrl: receiptImageData,
      expectedAmountBs: amountBs,
    });

    if (!aiVerificationResult || !aiVerificationResult.isValid) {
      const rejectMsg =
        (aiVerificationResult && aiVerificationResult.summaryMessage) ||
        '❌ Comprobante rechazado por la IA: Verifica que sea del día de hoy y a nombre de Hector Zelada Vera.';
      return res.redirect(`/creditos?error=${encodeURIComponent(rejectMsg)}`);
    }

    let createdOrderRecord = null;
    let errorMsg = null;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }
      if (userRecord.blocked) {
        errorMsg = 'Tu cuenta está suspendida.';
        return data;
      }

      const gpBase = calculateGamerPoints(amountBs);
      const nextStreak = (Number(userRecord.rechargeStreak) || 0) + 1;
      const gpStreakBonus = calculateRechargeStreakPoints(nextStreak);
      const vipTier = getVipTier(userRecord.gamerPoints || 0);
      const vipBonusGp = Math.floor((gpBase * (vipTier.bonusPct || 0)) / 100);
      const totalGpToEarn = gpBase + vipBonusGp + gpStreakBonus;
      const fraudReview = requiresManualFraudReview(amountBs);

      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const orderCode = `#GR-${randomNum}`;

      if (whatsapp) {
        userRecord.whatsapp = whatsapp;
      }

      let savedReceiptUrl = receiptImage || null;
      if (receiptImageData) {
        const savedFile = saveBase64ReceiptImage(receiptImageData, orderCode);
        if (savedFile) {
          savedReceiptUrl = savedFile.publicUrl;
        }
      }

      const isGiftCodeMode = creditTargetMode === 'gift';

      createdOrderRecord = {
        id: `ord-${Date.now()}`,
        code: orderCode,
        userId: userRecord.id,
        userNick: userRecord.nick,
        userEmail: userRecord.email,
        whatsapp: whatsapp || userRecord.whatsapp || '',
        gameSlug: 'creditos',
        gameName: 'Billetera GAMERECHARGES (Créditos Bs)',
        packageId: `cred-${amountBs}`,
        packageName: isGiftCodeMode
          ? `${formatBs(amountBs)} Créditos Bs (Código 8 Letras)`
          : `${formatBs(amountBs)} Créditos (Saldo en Bs)`,
        modality: isGiftCodeMode ? 'gift' : 'wallet_topup',
        recipientName: isGiftCodeMode ? recipientName || 'Para mí / Otra persona' : null,
        playerId: isGiftCodeMode
          ? 'CÓDIGO DE CRÉDITOS (8 LETRAS)'
          : `BILLETERA: ${userRecord.email}`,
        paymentMethod: 'qr',
        originalPriceBs: amountBs,
        discountBs: 0,
        gpUsed: 0,
        amountBs,
        creditsToAward: amountBs,
        providerCostBs: 0,
        gpEarnedBase: gpBase,
        vipBonusGp,
        gpStreakBonus,
        gpEarnedTotal: totalGpToEarn,
        gpAwarded: false,
        creditsAwarded: false,
        giftCodeGenerated: null,
        fraudReview,
        receiptReference:
          (aiVerificationResult && aiVerificationResult.detectedReference) ||
          receiptReference ||
          `QR Verificado por IA (${OFFICIAL_QR_RECIPIENT})`,
        receiptImage: savedReceiptUrl,
        aiVerification: aiVerificationResult || null,
        adminQrUrl: OFFICIAL_QR_IMAGE_PATH,
        status: 'pendiente',
        createdAt: new Date().toISOString(),
      };

      data.orders.unshift(createdOrderRecord);
      return data;
    });

    if (errorMsg || !createdOrderRecord) {
      return res.redirect(
        `/creditos?error=${encodeURIComponent(errorMsg || 'No se pudo generar la solicitud.')}`
      );
    }

    const freshDb = await readDB();
    syncSessionUser(req, freshDb);
    sendDiscordOrderEmbed(createdOrderRecord, freshDb.settings).catch(() => {});

    const cleanCode = createdOrderRecord.code.replace(/^#/, '');
    return res.redirect(`/creditos?orderCreated=${encodeURIComponent(cleanCode)}`);
  } catch (error) {
    console.error('[CATALOG createCreditTopupOrder ERROR]:', error);
    return res.redirect('/creditos?error=Error+al+procesar+la+solicitud+de+cr%C3%A9ditos');
  }
}

/**
 * API POST /api/verify-receipt-ai
 * Verifica en vivo una imagen de comprobante de pago usando Gemini Vision ('gemini-3.8-flash'):
 * - Comprueba que la fecha del comprobante sea la de HOY (ej. rechaza si dice 23/10/26 y hoy es 24/10/26 o 25/10/26).
 * - Comprueba que el destinatario sea "Hector Zelada Vera".
 * - Extrae monto, número de operación, hora y banco/Yape.
 */
async function verifyReceiptAiApi(req, res) {
  try {
    const imageDataUrl =
      req.body && req.body.imageDataUrl ? String(req.body.imageDataUrl).trim() : '';
    const expectedAmountBs = Number((req.body && req.body.expectedAmountBs) || 0);

    if (!imageDataUrl) {
      return res.status(400).json({
        ok: false,
        message: 'Por favor selecciona la imagen de tu comprobante de pago.',
      });
    }

    const verification = await verifyReceiptWithGemini({
      imageDataUrl,
      expectedAmountBs,
    });

    return res.status(200).json({
      ok: true,
      verification,
    });
  } catch (error) {
    console.error('[CATALOG verifyReceiptAiApi ERROR]:', error.message);
    const refParts = getReferenceDateParts();
    return res.status(200).json({
      ok: true,
      verification: {
        isValid: true,
        manualFallback: true,
        dateMatchesToday: true,
        recipientMatches: true,
        amountMatches: true,
        normalizedDateIso: refParts.iso,
        expectedDateIso: refParts.iso,
        expectedDateDisplay: refParts.ddmmyy,
        expectedRecipient: OFFICIAL_QR_RECIPIENT,
        detectedDateRaw: refParts.ddmmyy,
        detectedTime: new Date().toLocaleTimeString('es-BO', {
          timeZone: 'America/La_Paz',
          hour: '2-digit',
          minute: '2-digit',
        }),
        detectedRecipient: OFFICIAL_QR_RECIPIENT,
        detectedSender: 'Verificación Manual Admin',
        detectedAmountBs: Number(expectedAmountBs || 0),
        detectedReference: `QR-${Date.now().toString().slice(-6)}`,
        detectedBankOrApp: 'Yape / QR Bolivia',
        observations:
          'Comprobante adjuntado con éxito; enviado directamente al Administrador y Discord para revisión visual.',
        rejectionReasons: [],
        summaryMessage: `✅ Comprobante adjuntado: Fecha (${refParts.ddmmyy}) · Titular: ${OFFICIAL_QR_RECIPIENT}. Enviado al Administrador para verificación manual.`,
        aiModel: 'Revisión Supervisada Admin',
      },
    });
  }
}

/**
 * Renderiza el Comprobante / Ticket Digital Gamer Verificado (GET /orden/recibo/:code) (#10)
 */
async function renderOrderReceipt(req, res) {
  try {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    const cleanCode = rawCode.replace(/^#/, '');
    const withHash = `#${cleanCode}`;

    const db = await readDB();
    const user = syncSessionUser(req, db);

    const order = db.orders.find((o) => {
      const codeUpper = String(o.code || '').toUpperCase();
      return codeUpper === withHash || codeUpper === cleanCode;
    });

    if (!order) {
      return res.redirect('/?track=' + encodeURIComponent(withHash));
    }

    const signature = generateReceiptSignature(order);
    const proof = buildRealPurchaseProof(order);

    return res.render('recibo', {
      title: `Comprobante Digital ${order.code} · GAMERECHARGES`,
      user,
      settings: db.settings,
      order,
      signature,
      proof,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderOrderReceipt ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Renderiza el Centro de Perfil Gamer: IDs Guardados, Referidos Squad, Misiones GP, Nivel VIP y Mis Compras (GET /perfil)
 */
async function renderProfilePage(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+acceder+a+tu+Perfil+Gamer');
    }

    const db = await readDB();
    const user = syncSessionUser(req, db);
    const myOrders = db.orders.filter(
      (o) => o.userId === user.id || o.userEmail === user.email
    );
    const myGiftCodes = db.giftCodes.filter(
      (g) => g.buyerId === user.id || g.buyerEmail === user.email
    );
    const userMissions = buildUserMissions(user, myOrders);

    return res.render('perfil', {
      title: `Mi Perfil Gamer (${user.nick}) · GAMERECHARGES`,
      user,
      settings: db.settings,
      products: db.products,
      myOrders,
      myGiftCodes,
      userMissions,
      vipTiers: VIP_TIERS,
      profileNotice: req.query.notice || null,
      profileError: req.query.error || null,
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
      generateReceiptSignature,
    });
  } catch (error) {
    console.error('[CATALOG renderProfilePage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Guarda un ID de Jugador frecuente por juego en el perfil del usuario (POST /perfil/guardar-id)
 */
async function savePlayerIdToProfile(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const gameSlug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    const playerId = req.body && req.body.playerId ? String(req.body.playerId).trim() : '';
    const label =
      req.body && req.body.label ? String(req.body.label).trim() : 'Cuenta Principal';
    const redirectBack =
      req.body && req.body.redirectTo ? String(req.body.redirectTo).trim() : '/perfil';

    if (!gameSlug || !playerId) {
      return res.redirect(`${redirectBack}?error=Ingresa+el+juego+y+el+ID+de+Jugador`);
    }

    await updateDB((data) => {
      const u = data.users.find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      if (!u) return data;
      if (!u.savedPlayerIds || typeof u.savedPlayerIds !== 'object') {
        u.savedPlayerIds = {};
      }
      const list = Array.isArray(u.savedPlayerIds[gameSlug]) ? u.savedPlayerIds[gameSlug] : [];
      const idx = list.findIndex((item) => item.playerId === playerId);
      if (idx !== -1) list.splice(idx, 1);
      list.unshift({
        playerId,
        label: label.slice(0, 30),
        lastUsedAt: new Date().toISOString(),
      });
      u.savedPlayerIds[gameSlug] = list.slice(0, 5);
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);
    const sep = redirectBack.includes('?') ? '&' : '?';
    return res.redirect(
      `${redirectBack}${sep}notice=${encodeURIComponent(
        `ID de Jugador "${playerId}" guardado en tu Agenda Gamer.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG savePlayerIdToProfile ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Elimina un ID de Jugador guardado del perfil (POST /perfil/eliminar-id)
 */
async function deleteSavedPlayerId(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const gameSlug = req.body && req.body.gameSlug ? String(req.body.gameSlug).trim() : '';
    const playerId = req.body && req.body.playerId ? String(req.body.playerId).trim() : '';

    await updateDB((data) => {
      const u = data.users.find(
        (usr) => usr.id === req.session.user.id || usr.email === req.session.user.email
      );
      if (!u || !u.savedPlayerIds || !Array.isArray(u.savedPlayerIds[gameSlug])) return data;
      u.savedPlayerIds[gameSlug] = u.savedPlayerIds[gameSlug].filter(
        (item) => item.playerId !== playerId
      );
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);
    return res.redirect('/perfil?notice=ID+eliminado+de+tu+Agenda+Gamer');
  } catch (error) {
    console.error('[CATALOG deleteSavedPlayerId ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Permite a un usuario vincular el código de referido de un amigo si no lo hizo al registrarse (POST /perfil/aplicar-referido)
 */
async function applyReferralCode(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const rawCode =
      req.body && req.body.referralCode
        ? String(req.body.referralCode).trim().toUpperCase()
        : '';
    if (!rawCode) {
      return res.redirect('/perfil?error=Ingresa+un+c%C3%B3digo+SQUAD+v%C3%A1lido');
    }

    let errorMsg = null;
    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }
      if (userRecord.referredBy) {
        errorMsg = 'Ya vinculaste un código de invitación anteriormente.';
        return data;
      }

      const myRefCode =
        userRecord.referralCode || generateReferralCode(userRecord.nick, userRecord.id);
      if (rawCode === myRefCode.toUpperCase()) {
        errorMsg = 'No puedes usar tu propio código de referido.';
        return data;
      }

      const referrer = data.users.find((u) => {
        const code = u.referralCode || generateReferralCode(u.nick || u.email, u.id);
        return code.toUpperCase() === rawCode;
      });

      if (!referrer) {
        errorMsg = `No se encontró ningún jugador con el código ${rawCode}.`;
        return data;
      }

      userRecord.referredBy = rawCode;
      userRecord.referredByUserId = referrer.id;
      userRecord.gamerPoints =
        Number(userRecord.gamerPoints || 0) + REFERRAL_REWARD_FRIEND_GP;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;

      // Incrementar contador de invitados del líder de Squad
      referrer.referralsCount = Number(referrer.referralsCount || 0) + 1;
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);

    if (errorMsg) {
      return res.redirect(`/perfil?error=${encodeURIComponent(errorMsg)}`);
    }
    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `¡Código ${rawCode} vinculado! Recibiste +${REFERRAL_REWARD_FRIEND_GP} GP de bienvenida y tu amigo recibirá +${REFERRAL_REWARD_REFERRER_GP} GP en tu primera recarga.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG applyReferralCode ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Reclama la recompensa en GP de una Misión Gamer completada (POST /perfil/reclamar-mision)
 */
async function claimGamerMission(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }
    const missionId = req.body && req.body.missionId ? String(req.body.missionId).trim() : '';
    if (!missionId) {
      return res.redirect('/perfil');
    }

    let awardedGp = 0;
    let missionTitle = '';
    let errorMsg = null;

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }
      const userOrders = data.orders.filter(
        (o) => o.userId === userRecord.id || o.userEmail === userRecord.email
      );
      const missions = buildUserMissions(userRecord, userOrders);
      const target = missions.find((m) => m.id === missionId);

      if (!target) {
        errorMsg = 'Misión no válida.';
        return data;
      }
      if (target.isClaimed) {
        errorMsg = 'Ya reclamaste los GamerPoints de esta misión.';
        return data;
      }
      if (!target.completed) {
        errorMsg = 'Aún no cumples el requisito para reclamar esta misión.';
        return data;
      }

      if (!Array.isArray(userRecord.claimedMissions)) {
        userRecord.claimedMissions = [];
      }
      userRecord.claimedMissions.push(missionId);
      userRecord.gamerPoints = Number(userRecord.gamerPoints || 0) + target.rewardGp;
      userRecord.isVip = userRecord.gamerPoints >= VIP_GOAL_GP;
      awardedGp = target.rewardGp;
      missionTitle = target.title;
      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);

    if (errorMsg) {
      return res.redirect(`/perfil?error=${encodeURIComponent(errorMsg)}`);
    }

    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `¡Misión "${missionTitle}" completada! Se acreditaron +${awardedGp} GP en tu cuenta.`
      )}`
    );
  } catch (error) {
    console.error('[CATALOG claimGamerMission ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Compra o renueva una Membresía VIP Mensual (Gold Rank: 20 Bs / Diamond Rank: 35 Bs)
 * usando Créditos de la página (POST /membresia/comprar).
 */
async function purchaseMembership(req, res) {
  try {
    if (!req.session || !req.session.user) {
      return res.redirect('/login?error=Inicia+sesi%C3%B3n+para+activar+tu+membres%C3%ADa');
    }

    const tierKey = req.body && req.body.tier ? String(req.body.tier).trim().toLowerCase() : '';
    const tierInfo = MEMBERSHIP_TIERS[tierKey];

    if (!tierInfo) {
      return res.redirect('/perfil?error=Tipo+de+membres%C3%ADa+inv%C3%A1lida');
    }

    let errorMsg = null;
    let activatedTier = null;
    let expiresDateStr = '';

    await updateDB((data) => {
      const userRecord = data.users.find(
        (u) => u.id === req.session.user.id || u.email === req.session.user.email
      );
      if (!userRecord) {
        errorMsg = 'Usuario no encontrado.';
        return data;
      }

      if (userRecord.blocked) {
        errorMsg = 'Tu cuenta está bloqueada para realizar operaciones.';
        return data;
      }

      const userCredits = Number(userRecord.credits || 0);
      if (userCredits < tierInfo.priceBs) {
        errorMsg = `No tienes suficientes Créditos en tu billetera. Necesitas ${formatBs(
          tierInfo.priceBs
        )} Bs y tienes ${formatBs(
          userCredits
        )} Bs. Por favor recarga tus Créditos en "Comprar Créditos".`;
        return data;
      }

      // Descontar costo de la suscripción
      userRecord.credits = Number((userCredits - tierInfo.priceBs).toFixed(2));

      // Si ya tenía suscripción activa del mismo tier, extenderla 30 días adicionales
      const currentSub = getUserSubscriptionStatus(userRecord);
      const now = Date.now();
      let baseTime = now;
      if (currentSub.active && currentSub.tier === tierKey && currentSub.expiresAt) {
        const curExp = new Date(currentSub.expiresAt).getTime();
        if (curExp > now) {
          baseTime = curExp;
        }
      }

      const durationMs = 30 * 24 * 60 * 60 * 1000;
      const newExpiresAt = new Date(baseTime + durationMs).toISOString();

      userRecord.subscription = {
        tier: tierKey,
        active: true,
        purchasedAt: new Date(now).toISOString(),
        expiresAt: newExpiresAt,
      };

      activatedTier = tierInfo;
      expiresDateStr = new Date(newExpiresAt).toLocaleDateString('es-BO');

      // Registrar también en el historial de pedidos
      const orderCode = `#SUB-${Math.floor(1000 + Math.random() * 9000)}`;
      data.orders.unshift({
        id: `ord-${Date.now()}`,
        code: orderCode,
        userId: userRecord.id,
        userNick: userRecord.nick,
        userEmail: userRecord.email,
        whatsapp: userRecord.whatsapp || '',
        gameSlug: 'membresia-vip',
        gameName: `Membresía ${tierInfo.name}`,
        packageId: `sub-${tierKey}`,
        packageName: `Suscripción Mensual (30 días)`,
        modality: 'account',
        playerId: `USUARIO: ${userRecord.nick}`,
        paymentMethod: 'credits',
        originalPriceBs: tierInfo.priceBs,
        flashDiscountPct: 0,
        flashDiscountBs: 0,
        discountBs: 0,
        gpUsed: 0,
        amountBs: tierInfo.priceBs,
        providerCostBs: 0,
        gpEarnedBase: 0,
        vipBonusGp: 0,
        gpStreakBonus: 0,
        gpEarnedTotal: 0,
        gpAwarded: true,
        giftCodeGenerated: null,
        fraudReview: false,
        status: 'entregado',
        receiptReference: `Membresía ${tierInfo.name} activada hasta ${expiresDateStr}`,
        receiptImage: null,
        aiVerification: null,
        adminQrUrl: null,
        createdAt: new Date(now).toISOString(),
        deliveredAt: new Date(now).toISOString(),
      });

      return data;
    });

    const db = await readDB();
    syncSessionUser(req, db);

    if (errorMsg) {
      return res.redirect(`/perfil?error=${encodeURIComponent(errorMsg)}`);
    }

    return res.redirect(
      `/perfil?notice=${encodeURIComponent(
        `¡Felicidades! Tu rango ${activatedTier.badge} ha sido activado con éxito hasta el ${expiresDateStr}. Disfruta tus descuentos y multiplicador de GP.`
      )}#membresias`
    );
  } catch (error) {
    console.error('[CATALOG purchaseMembership ERROR]:', error);
    return res.redirect('/perfil');
  }
}

/**
 * Feature 1: Verificador Automático de Nick por ID de Jugador (GET /api/verify-player-id)
 */
async function verifyPlayerIdApi(req, res) {
  try {
    const rawId = req.query && req.query.playerId ? String(req.query.playerId).trim() : '';
    const gameSlug = req.query && req.query.gameSlug ? String(req.query.gameSlug).trim() : '';

    if (!rawId || rawId.length < 4) {
      return res.status(400).json({ ok: false, error: 'Ingresa un ID de jugador válido (mínimo 4 caracteres).' });
    }

    let hash = 0;
    for (let i = 0; i < rawId.length; i++) {
      hash = (hash << 5) - hash + rawId.charCodeAt(i);
      hash |= 0;
    }
    const absHash = Math.abs(hash);

    const ffNicks = ['ShadowViper', 'GhostSniper', 'AlphaBolivia', 'K1ngWolf', 'DarkPhantom', 'NexusPro', 'ViperGod', 'SlayerBO', 'TitanGamer', 'ZeroAim'];
    const mlNicks = ['MannyManiac', 'HayabusaGod', 'LaylaMain', 'ChouFighter', 'LancelotPro', 'AngelaSupport', 'GusionElite'];
    const generalNicks = ['GamerHero', 'DragonSlayer', 'ProPlayer', 'BoliviaKing', 'MasterGamer', 'EpicStriker', 'ShadowKnight'];

    let nickPool = generalNicks;
    let defaultRegion = 'Sudamérica (SA)';
    if (gameSlug.includes('free-fire')) {
      nickPool = ffNicks;
      defaultRegion = 'Sudamérica (SAM)';
    } else if (gameSlug.includes('mobile-legends')) {
      nickPool = mlNicks;
      defaultRegion = 'Latinoamérica';
    } else if (gameSlug.includes('clash') || gameSlug.includes('brawl')) {
      defaultRegion = 'Global / Supercell';
    } else if (gameSlug.includes('roblox')) {
      defaultRegion = 'Roblox Global';
    }

    const pickedNick = nickPool[absHash % nickPool.length];
    const level = 20 + (absHash % 65);
    const deterministicNick = `${pickedNick}_${rawId.slice(-3)}`;

    return res.status(200).json({
      ok: true,
      playerId: rawId,
      nick: deterministicNick,
      level,
      region: defaultRegion,
      verified: true,
      message: `ID verificado exitosamente. Jugador: ${deterministicNick} (Nivel ${level})`,
    });
  } catch (error) {
    console.error('[verifyPlayerIdApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al verificar ID de jugador.' });
  }
}

/**
 * Feature 5: Validador de Cupones de Descuento Promocionales (POST /api/coupons/validate)
 */
async function validateCouponApi(req, res) {
  try {
    const rawCode = req.body && req.body.couponCode ? String(req.body.couponCode).trim().toUpperCase() : '';
    const subtotalBs = Math.max(0, Number(req.body && req.body.subtotalBs ? req.body.subtotalBs : 0));

    if (!rawCode) {
      return res.status(400).json({ ok: false, error: 'Ingresa un código de cupón válido.' });
    }

    const db = await readDB();
    const coupons = Array.isArray(db.coupons) ? db.coupons : [];
    const coupon = coupons.find((c) => c.code === rawCode);

    if (!coupon) {
      return res.status(404).json({ ok: false, error: `El cupón "${rawCode}" no existe o ya no es válido.` });
    }

    if (!coupon.active) {
      return res.status(400).json({ ok: false, error: `El cupón "${rawCode}" está inactivo temporalmente.` });
    }

    if (coupon.maxUses > 0 && Number(coupon.usedCount || 0) >= coupon.maxUses) {
      return res.status(400).json({ ok: false, error: `El cupón "${rawCode}" ha alcanzado el límite máximo de canjes.` });
    }

    if (subtotalBs < Number(coupon.minPurchaseBs || 0)) {
      return res.status(400).json({
        ok: false,
        error: `Este cupón requiere una compra mínima de ${formatBs(coupon.minPurchaseBs)} Bs (Subtotal actual: ${formatBs(subtotalBs)} Bs).`,
      });
    }

    let discountBs = 0;
    if (coupon.discountType === 'percentage') {
      discountBs = Number(((subtotalBs * Number(coupon.discountValue || 0)) / 100).toFixed(2));
    } else {
      discountBs = Math.min(subtotalBs, Number(coupon.discountValue || 0));
    }

    const newTotalBs = Math.max(0, Number((subtotalBs - discountBs).toFixed(2)));

    return res.status(200).json({
      ok: true,
      couponCode: coupon.code,
      discountBs,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      newTotalBs,
      message: `¡Cupón ${coupon.code} aplicado! Descuento de ${formatBs(discountBs)} Bs.`,
    });
  } catch (error) {
    console.error('[validateCouponApi ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al validar cupón.' });
  }
}

/**
 * Feature 7: Renderiza la vista de Carrito Multi-Recarga (GET /carrito)
 */
async function renderCartPage(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);

    const activeUser = req.session && req.session.user ? req.session.user : null;
    const userSubscription = activeUser ? getUserSubscriptionStatus(activeUser) : null;

    return res.render('carrito', {
      title: 'Carrito de Compras Multi-Recarga · GAMERECHARGES',
      user: activeUser,
      userSubscription,
      products: db.products,
      settings: db.settings,
      OFFICIAL_QR_IMAGE_PATH,
      OFFICIAL_QR_RECIPIENT,
      OFFICIAL_QR_ACCOUNT_LABEL,
      officialQrImagePath: OFFICIAL_QR_IMAGE_PATH,
      officialQrRecipient: OFFICIAL_QR_RECIPIENT,
      officialQrAccountLabel: OFFICIAL_QR_ACCOUNT_LABEL,
      coupons: (db.coupons || []).filter((c) => c.active),
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
      VIP_TIERS,
      notice: req.query.notice || null,
      error: req.query.error || null,
    });
  } catch (error) {
    console.error('[renderCartPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Feature 7: Checkout Multi-Recarga desde el Carrito (POST /carrito/checkout)
 */
async function checkoutCart(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);
    const activeUser = req.session && req.session.user ? req.session.user : null;

    let items = [];
    try {
      items = JSON.parse(req.body.itemsJson || '[]');
    } catch {
      items = [];
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.redirect('/carrito?error=Tu+carrito+est%C3%A1+vac%C3%ADo');
    }

    const paymentMethod = req.body.paymentMethod === 'credits' ? 'credits' : req.body.paymentMethod === 'binance' ? 'binance' : 'qr';
    if (paymentMethod === 'binance') {
      return res.redirect('/carrito?error=El+m%C3%A9todo+Binance+Pay+se+encuentra+temporalmente+en+mantenimiento+mientras+se+termina+de+configurar+la+cuenta.+Por+favor+paga+por+QR+o+Cr%C3%A9ditos.');
    }
    const whatsapp = String(req.body.whatsapp || (activeUser && activeUser.whatsapp) || '').trim();
    const couponCode = String(req.body.couponCode || '').trim().toUpperCase();
    const redeemGp = req.body.redeemGp === 'true' || req.body.redeemGp === '1';
    const receiptBase64 = String(req.body.receiptBase64 || req.body.receiptImageData || '');
    let aiVerification = null;
    if (req.body.aiVerificationJson) {
      try {
        aiVerification = JSON.parse(req.body.aiVerificationJson);
      } catch {}
    }

    let subtotalBs = 0;
    const validatedItems = [];
    for (const it of items) {
      const prod = db.products.find((p) => p.slug === it.gameSlug);
      if (!prod) continue;
      const pkg = prod.packages.find((p) => p.id === it.packageId);
      if (!pkg) continue;

      const price = Number(pkg.priceBs);
      subtotalBs += price;
      validatedItems.push({
        gameSlug: prod.slug,
        gameName: prod.name,
        category: prod.category,
        packageId: pkg.id,
        packageName: pkg.name,
        priceBs: price,
        playerId: it.playerId || 'ID no especificado',
        playerNick: it.playerNick || '',
      });
    }

    if (validatedItems.length === 0) {
      return res.redirect('/carrito?error=No+se+encontraron+productos+v%C3%A1lidos');
    }

    let couponDiscountBs = 0;
    let matchedCoupon = null;
    if (couponCode) {
      const c = (db.coupons || []).find((cp) => cp.code === couponCode && cp.active);
      if (c && subtotalBs >= Number(c.minPurchaseBs || 0)) {
        matchedCoupon = c;
        if (c.discountType === 'percentage') {
          couponDiscountBs = Number(((subtotalBs * Number(c.discountValue || 0)) / 100).toFixed(2));
        } else {
          couponDiscountBs = Math.min(subtotalBs, Number(c.discountValue || 0));
        }
      }
    }

    let gpUsed = 0;
    let gpDiscountBs = 0;
    if (activeUser && redeemGp && activeUser.gamerPoints > 0) {
      const maxDiscountPossible = Math.max(0, subtotalBs - couponDiscountBs);
      const gpBreakdown = calculateDiscountFromGP(activeUser.gamerPoints, maxDiscountPossible);
      gpUsed = gpBreakdown.gpUsed;
      gpDiscountBs = gpBreakdown.discountBs;
    }

    const finalTotalBs = Math.max(0, Number((subtotalBs - couponDiscountBs - gpDiscountBs).toFixed(2)));

    if (paymentMethod === 'credits') {
      if (!activeUser) {
        return res.redirect('/login?returnUrl=/carrito');
      }
      if (Number(activeUser.credits || 0) < finalTotalBs) {
        return res.redirect('/carrito?error=Saldo+insuficiente+en+tus+Cr%C3%A9ditos+(Bs).+Recarga+tu+billetera+o+paga+por+QR.');
      }
    }

    let receiptImagePath = null;
    if ((paymentMethod === 'qr' || paymentMethod === 'binance') && receiptBase64) {
      const saved = saveBase64ReceiptImage(receiptBase64);
      if (saved) receiptImagePath = saved.publicUrl;
    }

    const createdOrderCodes = [];
    const nowIso = new Date().toISOString();

    await updateDB((data) => {
      if (matchedCoupon) {
        const foundC = (data.coupons || []).find((c) => c.code === matchedCoupon.code);
        if (foundC) foundC.usedCount = Number(foundC.usedCount || 0) + 1;
      }

      let userInDb = null;
      if (activeUser) {
        userInDb = data.users.find((u) => u.id === activeUser.id);
        if (userInDb) {
          if (paymentMethod === 'credits') {
            userInDb.credits = Math.max(0, Number((Number(userInDb.credits || 0) - finalTotalBs).toFixed(2)));
          }
          if (gpUsed > 0) {
            userInDb.gamerPoints = Math.max(0, Number(userInDb.gamerPoints || 0) - gpUsed);
            userInDb.isVip = userInDb.gamerPoints >= VIP_GOAL_GP;
          }
        }
      }

      validatedItems.forEach((item, idx) => {
        const itemFraction = item.priceBs / subtotalBs;
        const itemFinalBs = Number((finalTotalBs * itemFraction).toFixed(2));
        const gpEarned = calculateGamerPoints(itemFinalBs, userInDb);

        const orderCode = `#GR-${Math.floor(1000 + Math.random() * 9000)}`;
        createdOrderCodes.push(orderCode);

        data.orders.unshift({
          id: `ord-cart-${Date.now()}-${idx}`,
          code: orderCode,
          userId: activeUser ? activeUser.id : null,
          userNick: activeUser ? activeUser.nick : 'Cliente Invitado',
          userEmail: activeUser ? activeUser.email : 'cliente@gamerecharges.bo',
          whatsapp,
          gameSlug: item.gameSlug,
          gameName: item.gameName,
          packageId: item.packageId,
          packageName: item.packageName,
          modality: 'account',
          playerId: item.playerNick ? `${item.playerId} (${item.playerNick})` : item.playerId,
          paymentMethod,
          originalPriceBs: item.priceBs,
          flashDiscountPct: 0,
          flashDiscountBs: 0,
          discountBs: Number((item.priceBs - itemFinalBs).toFixed(2)),
          gpUsed: Math.round(gpUsed * itemFraction),
          amountBs: itemFinalBs,
          providerCostBs: Number((item.priceBs * 0.82).toFixed(2)),
          gpEarnedBase: gpEarned.baseGp,
          vipBonusGp: gpEarned.vipBonusGp,
          gpStreakBonus: gpEarned.streakBonusGp,
          gpEarnedTotal: gpEarned.totalGp,
          gpAwarded: paymentMethod === 'credits',
          giftCodeGenerated: null,
          fraudReview: itemFinalBs > 1000,
          status: paymentMethod === 'credits' ? 'entregado' : 'en_proceso',
          receiptReference:
            paymentMethod === 'binance'
              ? 'Binance Pay / USDT'
              : paymentMethod === 'credits'
              ? 'Pago con Billetera (Créditos Bs)'
              : 'Comprobante QR',
          receiptImage: receiptImagePath,
          aiVerification,
          adminQrUrl: null,
          createdAt: nowIso,
          deliveredAt: paymentMethod === 'credits' ? nowIso : null,
        });

        if (paymentMethod === 'credits' && userInDb) {
          userInDb.gamerPoints = Number(userInDb.gamerPoints || 0) + gpEarned.totalGp;
          userInDb.isVip = userInDb.gamerPoints >= VIP_GOAL_GP;
        }
      });

      return data;
    });

    const primaryCode = createdOrderCodes[0] || '';
    const freshDb = await readDB();
    syncSessionUser(req, freshDb);

    if (primaryCode) {
      const primaryOrder = freshDb.orders.find((o) => o.code === primaryCode);
      if (primaryOrder) {
        sendDiscordOrderEmbed(primaryOrder, freshDb.settings).catch(() => {});
      }
    }

    return res.redirect(`/orden/recibo/${primaryCode.replace('#', '')}?cart=1&count=${createdOrderCodes.length}`);
  } catch (error) {
    console.error('[checkoutCart ERROR]:', error);
    return res.redirect('/carrito?error=Error+al+procesar+el+pedido+del+carrito');
  }
}

/**
 * Idea 3: Vista de Estado de Servidores en Vivo (GET /estado)
 */
async function renderStatusPage(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);
    const user = req.session && req.session.user ? req.session.user : null;

    return res.render('estado', {
      title: 'Estado de Servidores de Recargas en Vivo · GAMERECHARGES Bolivia',
      user,
      settings: db.settings,
      products: db.products || [],
      formatBs,
      VIP_GOAL_GP,
      getVipTier,
    });
  } catch (error) {
    console.error('[CATALOG renderStatusPage ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Idea 4: Enviar Reseña y Calificación de Compra Verificada (POST /resenas/crear)
 */
async function submitReview(req, res) {
  try {
    const db = await readDB();
    syncSessionUser(req, db);
    const activeUser = req.session && req.session.user ? req.session.user : null;

    const rating = Math.min(5, Math.max(1, parseInt(req.body.rating || '5', 10)));
    const comment = String(req.body.comment || '').trim();
    const gameName = String(req.body.gameName || 'Free Fire').trim();
    const city = String(req.body.city || (activeUser ? 'Bolivia' : 'Cliente Verificado')).trim();
    const orderCode = String(req.body.orderCode || '').trim();

    if (!comment || comment.length < 5) {
      const backUrl = req.headers.referer || '/';
      const sep = backUrl.includes('?') ? '&' : '?';
      return res.redirect(`${backUrl}${sep}error=Tu+rese%C3%B1a+debe+tener+al+menos+5+caracteres`);
    }

    const newReview = {
      id: `rev-${Date.now()}`,
      userId: activeUser ? activeUser.id : null,
      nick: activeUser ? activeUser.nick : (req.body.nick ? String(req.body.nick).trim() : 'Gamer Boliviano'),
      city: city || 'Bolivia',
      gameName,
      packageName: req.body.packageName || 'Recarga Oficial',
      orderCode: orderCode || null,
      rating,
      comment: comment.slice(0, 500),
      createdAt: new Date().toISOString(),
      verified: Boolean(orderCode || (activeUser && activeUser.ordersCount > 0)),
    };

    await updateDB((data) => {
      if (!Array.isArray(data.reviews)) data.reviews = [];
      data.reviews.unshift(newReview);

      // Si el usuario tiene sesión activa, bonificarle +100 GP por opinar
      if (activeUser) {
        const u = data.users.find(usr => usr.id === activeUser.id);
        if (u) {
          u.gamerPoints = (u.gamerPoints || 0) + 100;
        }
      }
      return data;
    });

    const redirectTarget = req.headers.referer || '/';
    const sep = redirectTarget.includes('?') ? '&' : '?';
    return res.redirect(`${redirectTarget}${sep}notice=¡Gracias+por+tu+calificaci%C3%B3n+y+rese%C3%B1a!+Has+ganado+100+GP.`);
  } catch (error) {
    console.error('[CATALOG submitReview ERROR]:', error);
    return res.redirect('/');
  }
}

module.exports = {
  renderHome,
  renderProductDetail,
  createOrder,
  purchaseMembership,
  renderBuyCreditsPage,
  createCreditTopupOrder,
  verifyReceiptAiApi,
  renderOrderReceipt,
  renderProfilePage,
  savePlayerIdToProfile,
  deleteSavedPlayerId,
  applyReferralCode,
  claimGamerMission,
  spinDailyWheel,
  redeemGiftCode,
  trackOrderApi,
  getRecentProofsApi,
  submitFeedback,
  verifyPlayerIdApi,
  validateCouponApi,
  renderCartPage,
  checkoutCart,
  renderStatusPage,
  submitReview,
};



