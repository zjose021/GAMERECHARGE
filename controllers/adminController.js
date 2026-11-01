/**
 * Controlador de Panel de Administrador Avanzado (/controllers/adminController.js) - FASE 1 + FASE 2
 * - Acceso exclusivo para usuarios con role === 'admin'.
 * - Controles: 🟢 Admin En Línea / 🔴 Fuera de Servicio y Modo Mantenimiento.
 * - Dashboard Financiero: Ingresos Totales (Bs), Costos de Proveedor, Ganancia Neta Limpia y Exportar a Excel / CSV.
 * - Gestor de Pedidos: Búsqueda por Nick, WhatsApp o #GR-XXXX.
 * - Acciones: [Acreditar Saldo/Créditos], [Copiar ID Jugador], [Adjuntar QR], [Enviar QR por WhatsApp],
 *   [Notificar Entrega por WhatsApp], [Aprobar Pago y Generar Código], [Bloquear Cliente].
 * - Filtro Anti-Fraude: Ventas > 1,000 Bs requieren Revisión Manual Obligatoria + Visor de comprobantes con zoom/lupa.
 */

const { readDB, writeDB, updateDB, createBackup } = require('../models/db');
const {
  formatBs,
  generateGiftCode,
  calculateGamerPoints,
  calculateRechargeStreakPoints,
  REFERRAL_REWARD_REFERRER_GP,
  VIP_GOAL_GP,
} = require('../models/economy');
const { sendDiscordOrderEmbed, sendDiscordProofEmbed } = require('../models/discord');
const { saveDatabaseToCloud } = require('../models/cloudPersistence');

/**
 * Middleware de protección de ruta Admin
 */
function requireAdmin(req, res, next) {
  const wantsJson =
    req.query.raw === '1' ||
    (req.headers.accept && req.headers.accept.includes('application/json'));

  if (!req.session || !req.session.user) {
    if (wantsJson) {
      return res.status(401).json({ ok: false, error: 'Debes iniciar sesión como Administrador.' });
    }
    return res.redirect('/login?error=Debes+iniciar+sesi%C3%B3n+como+Administrador');
  }
  if (req.session.user.role !== 'admin') {
    if (wantsJson) {
      return res.status(403).json({ ok: false, error: 'Acceso exclusivo para Administrador.' });
    }
    return res.redirect('/');
  }
  return next();
}

/**
 * Renderiza el Panel de Control Admin (GET /admin)
 */
async function renderDashboard(req, res) {
  try {
    const db = await readDB();

    // Sincronizar sesión del admin
    const adminRecord = db.users.find(
      (u) => u.id === req.session.user.id || u.email === req.session.user.email
    );
    if (adminRecord) {
      req.session.user.credits = Number(adminRecord.credits || 0);
      req.session.user.gamerPoints = Number(adminRecord.gamerPoints || 0);
    }

    // Calcular métricas financieras reales desde database.json
    const deliveredOrders = db.orders.filter((o) => o.status === 'entregado');
    const totalRevenueBs = deliveredOrders.reduce((acc, o) => acc + Number(o.amountBs || 0), 0);
    const totalProviderCostBs = deliveredOrders.reduce(
      (acc, o) => acc + Number(o.providerCostBs || Number(o.amountBs || 0) * 0.82),
      0
    );
    const netProfitBs = totalRevenueBs - totalProviderCostBs;

    // Filtro de búsqueda por Nick, WhatsApp o #GR-XXXX
    const searchQuery = req.query.q ? String(req.query.q).trim().toLowerCase() : '';
    const filteredOrders = searchQuery
      ? db.orders.filter((o) => {
          const code = String(o.code || '').toLowerCase();
          const nick = String(o.userNick || '').toLowerCase();
          const email = String(o.userEmail || '').toLowerCase();
          const wa = String(o.whatsapp || '').toLowerCase();
          const pid = String(o.playerId || '').toLowerCase();
          return (
            code.includes(searchQuery) ||
            nick.includes(searchQuery) ||
            email.includes(searchQuery) ||
            wa.includes(searchQuery) ||
            pid.includes(searchQuery)
          );
        })
      : db.orders;

    // Filtro Anti-Fraude: Ventas > 1,000 Bs
    const highValueOrders = db.orders.filter(
      (o) => (Number(o.amountBs || 0) > 1000 || o.fraudReview) && o.status !== 'entregado'
    );

    return res.render('admin/dashboard', {
      title: 'Panel de Control Admin · GAMERECHARGES',
      user: req.session.user,
      settings: db.settings,
      metrics: {
        totalRevenueBs,
        totalProviderCostBs,
        netProfitBs,
        totalOrders: db.orders.length,
        pendingOrders: db.orders.filter((o) => o.status !== 'entregado').length,
        totalUsers: db.users.length,
        highValueCount: highValueOrders.length,
      },
      searchQuery: req.query.q || '',
      adminNotice: req.query.notice || null,
      adminError: req.query.error || null,
      products: db.products,
      orders: filteredOrders,
      users: db.users,
      giftCodes: db.giftCodes,
      coupons: db.coupons || [],
      feedback: db.feedback,
      news: db.news,
      formatBs,
      VIP_GOAL_GP,
    });
  } catch (error) {
    console.error('[ADMIN renderDashboard ERROR]:', error);
    return res.redirect('/');
  }
}

/**
 * Exporta el Dashboard Financiero y Pedidos a Excel / CSV (GET /admin/export-csv)
 */
async function exportFinancialCsv(req, res) {
  try {
    const db = await readDB();
    const deliveredOrders = db.orders.filter((o) => o.status === 'entregado');
    const totalRevenueBs = deliveredOrders.reduce((acc, o) => acc + Number(o.amountBs || 0), 0);
    const totalProviderCostBs = deliveredOrders.reduce(
      (acc, o) => acc + Number(o.providerCostBs || Number(o.amountBs || 0) * 0.82),
      0
    );
    const netProfitBs = totalRevenueBs - totalProviderCostBs;

    const escapeCsv = (val) => {
      const s = String(val === undefined || val === null ? '' : val).replace(/"/g, '""');
      return `"${s}"`;
    };

    const lines = [
      'REPORTE FINANCIERO GAMERECHARGES - BOLIVIA',
      `Fecha de Exportacion,${escapeCsv(new Date().toISOString())}`,
      `Ingresos Totales (Bs),${totalRevenueBs.toFixed(2)}`,
      `Costos de Proveedor (Bs),${totalProviderCostBs.toFixed(2)}`,
      `Ganancia Neta Limpia (Bs),${netProfitBs.toFixed(2)}`,
      '',
      [
        'Codigo Pedido',
        'Fecha',
        'Nick Cliente',
        'Email',
        'WhatsApp',
        'Juego',
        'Paquete',
        'Modalidad',
        'ID Jugador / Destino',
        'Monto Final (Bs)',
        'Costo Proveedor (Bs)',
        'Ganancia Neta (Bs)',
        'GP Acreditados',
        'Codigo Regalo Generado',
        'Filtro Anti-Fraude (>1000 Bs)',
        'Estado',
      ].join(','),
    ];

    for (const o of db.orders) {
      const amount = Number(o.amountBs || 0);
      const cost = Number(o.providerCostBs || amount * 0.82);
      const profit = o.status === 'entregado' ? amount - cost : 0;

      lines.push(
        [
          escapeCsv(o.code),
          escapeCsv(o.createdAt),
          escapeCsv(o.userNick),
          escapeCsv(o.userEmail),
          escapeCsv(o.whatsapp),
          escapeCsv(o.gameName),
          escapeCsv(o.packageName),
          escapeCsv(o.modality === 'gift' ? 'Codigo de Regalo' : 'Recarga Directa'),
          escapeCsv(o.playerId),
          amount.toFixed(2),
          cost.toFixed(2),
          profit.toFixed(2),
          Number(o.gpEarnedTotal || 0),
          escapeCsv(o.giftCodeGenerated || '-'),
          escapeCsv(o.fraudReview ? 'REVISION MANUAL' : 'Normal'),
          escapeCsv(o.status === 'entregado' ? 'Entregado' : 'En Proceso'),
        ].join(',')
      );
    }

    // Incluir BOM UTF-8 (\uFEFF) para apertura directa en Microsoft Excel con tildes correctas
    const csvContent = '\uFEFF' + lines.join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="reporte-financiero-gamerecharges.csv"'
    );
    return res.status(200).send(csvContent);
  } catch (error) {
    console.error('[ADMIN exportFinancialCsv ERROR]:', error);
    return res.redirect('/admin?error=Error+al+exportar+CSV');
  }
}

/**
 * Conmuta el estado del Admin: 🟢 Admin En Línea / 🔴 Fuera de Servicio (POST /admin/toggle-status)
 */
async function toggleAdminStatus(req, res) {
  try {
    await updateDB((data) => {
      data.settings.adminOnline = !data.settings.adminOnline;
      return data;
    });
    return res.redirect('/admin?notice=Estado+del+Administrador+actualizado');
  } catch (error) {
    console.error('[ADMIN toggleAdminStatus ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Conmuta el Modo Mantenimiento Global (POST /admin/toggle-maintenance)
 */
async function toggleMaintenance(req, res) {
  try {
    await updateDB((data) => {
      data.settings.maintenanceMode = !data.settings.maintenanceMode;
      return data;
    });
    return res.redirect('/admin?notice=Modo+Mantenimiento+actualizado');
  } catch (error) {
    console.error('[ADMIN toggleMaintenance ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Conmuta el estado de servidor de un juego (🟢 Operativo / 🟡 Mantenimiento) (POST /admin/toggle-game-status)
 */
async function toggleGameStatus(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug) : '';
    if (!slug) {
      return res.redirect('/admin');
    }
    await updateDB((data) => {
      const game = data.products.find((p) => p.slug === slug);
      if (game) {
        game.status = game.status === 'operativo' ? 'mantenimiento' : 'operativo';
      }
      return data;
    });
    return res.redirect('/admin?notice=Estado+de+servidor+actualizado');
  } catch (error) {
    console.error('[ADMIN toggleGameStatus ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Conmuta o configura el Evento Doble GP / Happy Hour (POST /admin/toggle-double-gp)
 */
async function toggleDoubleGpEvent(req, res) {
  try {
    const action = req.body && req.body.action === 'stop' ? 'stop' : 'start';
    const durationMinutes = Math.max(5, Number(req.body && req.body.durationMinutes ? req.body.durationMinutes : 60));
    const label = String(req.body && req.body.label ? req.body.label : 'Evento Happy Hour 2x GP').trim();

    await updateDB((data) => {
      if (!data.settings) data.settings = {};
      if (action === 'stop') {
        data.settings.doubleGpEvent = {
          active: false,
          expiresAt: null,
          durationMinutes,
          startedAt: null,
          label,
        };
      } else {
        const now = Date.now();
        const expiresAt = new Date(now + durationMinutes * 60 * 1000).toISOString();
        data.settings.doubleGpEvent = {
          active: true,
          expiresAt,
          durationMinutes,
          startedAt: new Date(now).toISOString(),
          label,
        };
      }
      return data;
    });

    const msg = action === 'stop'
      ? 'Evento Doble GP desactivado.'
      : `¡Evento Doble GP activado por ${durationMinutes} minutos! Todas las compras recibirán x2 GamerPoints.`;

    return res.redirect(`/admin?notice=${encodeURIComponent(msg)}#evento-doble-gp`);
  } catch (error) {
    console.error('[ADMIN toggleDoubleGpEvent ERROR]:', error);
    return res.redirect('/admin?error=Error+al+modificar+evento+Doble+GP');
  }
}

/**
 * Acción [Aprobar Pago y Generar Código] / [Aprobar Entrega] (POST /admin/aprobar-pedido)
 * - Si es Modalidad B (gift): genera código único de 8 letras (Ej: GMRXFTPL), lo registra en giftCodes y acredita GP al comprador.
 * - Si es Modalidad A (account): marca el pedido como Entregado 🟢 y acredita GP al comprador (si no fueron acreditados antes).
 */
async function approveOrder(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    if (!orderId) {
      return res.redirect('/admin');
    }

    let approvedOrder = null;
    let generatedCode = null;

    await updateDB((data) => {
      const order = data.orders.find((o) => o.id === orderId || o.code === orderId);
      if (!order) return data;

      const buyer = data.users.find(
        (u) => u.id === order.userId || u.email === order.userEmail
      );

      // Si es una compra de Créditos para la billetera (modality === 'wallet_topup'), acreditar los Créditos (Bs) al aprobar
      if (buyer && order.modality === 'wallet_topup' && !order.creditsAwarded) {
        const creditsToAdd = Number(order.creditsToAward || order.amountBs || 0);
        buyer.credits = Number((Number(buyer.credits || 0) + creditsToAdd).toFixed(2));
        order.creditsAwarded = true;
      }

      // Si los GP aún no habían sido acreditados al comprador, acreditarlos ahora
      if (buyer && !order.gpAwarded) {
        const nextStreak = (Number(buyer.rechargeStreak) || 0) + 1;
        buyer.rechargeStreak = nextStreak;
        const gpToCredit = Number(order.gpEarnedTotal || order.gpEarnedBase || 0);
        buyer.gamerPoints = Number(buyer.gamerPoints || 0) + gpToCredit;
        buyer.isVip = buyer.gamerPoints >= VIP_GOAL_GP;
        order.gpAwarded = true;

        // Si el comprador fue referido y es su primera compra completada, acreditar +1,500 GP a su padrino
        if (!buyer.referralRewardClaimed && (buyer.referredByUserId || buyer.referredBy)) {
          const referrer = data.users.find(
            (u) =>
              (buyer.referredByUserId && u.id === buyer.referredByUserId) ||
              (buyer.referredBy &&
                u.referralCode &&
                String(u.referralCode).toUpperCase() === String(buyer.referredBy).toUpperCase())
          );
          if (referrer && referrer.id !== buyer.id) {
            referrer.gamerPoints =
              Number(referrer.gamerPoints || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.referralsCount = Number(referrer.referralsCount || 0) + 1;
            referrer.referralGpEarned =
              Number(referrer.referralGpEarned || 0) + REFERRAL_REWARD_REFERRER_GP;
            referrer.isVip = referrer.gamerPoints >= VIP_GOAL_GP;
          }
          buyer.referralRewardClaimed = true;
        }
      }

      // Si es Modalidad B [ 🎁 Generar Código de 8 letras de Créditos de la página ] y aún no tiene código
      if (order.modality === 'gift' && !order.giftCodeGenerated) {
        let candidate = generateGiftCode();
        while (data.giftCodes.some((g) => g.code === candidate)) {
          candidate = generateGiftCode();
        }
        generatedCode = candidate;
        order.giftCodeGenerated = candidate;
        order.playerId = `CÓDIGO CRÉDITOS: ${candidate}`;

        data.giftCodes.unshift({
          id: `gc-${Date.now()}`,
          code: candidate,
          orderId: order.id,
          orderCode: order.code,
          gameName: order.gameName,
          packageName: order.packageName,
          amountBs: Number(order.originalPriceBs || order.amountBs || 0),
          buyerId: order.userId,
          buyerEmail: order.userEmail,
          buyerNick: order.userNick,
          recipientName: order.recipientName || 'Para mí / Amigo',
          status: 'activo', // Listo para canjear en "🎟️ Canjear Código" (Solo Créditos de la página)
          redeemedBy: null,
          redeemedAt: null,
          createdAt: new Date().toISOString(),
        });
      }

      const nowIso = new Date().toISOString();
      order.status = 'entregado';
      order.fraudReview = false;
      order.deliveredAt = nowIso;
      order.proofSentAt = nowIso;
      approvedOrder = { ...order };
      return data;
    });

    if (!approvedOrder) {
      return res.redirect('/admin?error=Pedido+no+encontrado');
    }

    const db = await readDB();
    sendDiscordOrderEmbed(approvedOrder, db.settings).catch(() => {});
    // Enviar automáticamente el PROOF DE COMPRA COMPLETADA al Webhook de Discord
    sendDiscordProofEmbed(approvedOrder, db.settings).catch(() => {});

    const noticeMsg = generatedCode
      ? `Pedido ${approvedOrder.code} aprobado y Proof enviado a Discord. Código de 8 letras de Créditos generado: ${generatedCode} (GP acreditados al comprador).`
      : approvedOrder.modality === 'wallet_topup'
      ? `Recarga de Billetera ${approvedOrder.code} aprobada 🟢 y Proof enviado a Discord: Se acreditaron +${formatBs(approvedOrder.amountBs)} Créditos (Bs) y +${approvedOrder.gpEarnedTotal} GP al cliente.`
      : `Pedido ${approvedOrder.code} marcado como Entregado 🟢, Proof publicado en tienda/Discord y GamerPoints acreditados.`;

    return res.redirect(`/admin?notice=${encodeURIComponent(noticeMsg)}`);
  } catch (error) {
    console.error('[ADMIN approveOrder ERROR]:', error);
    return res.redirect('/admin?error=Error+al+aprobar+el+pedido');
  }
}

/**
 * Acción [Acreditar / Descontar Saldo y GP] (POST /admin/acreditar-creditos)
 * Permite al Admin SUMAR o QUITAR Créditos (Bs) o GamerPoints (GP) directamente a un usuario.
 */
async function creditUserBalance(req, res) {
  try {
    const targetEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const operation = req.body && req.body.operation === 'subtract' ? 'subtract' : 'add';
    const amountCredits = Math.abs(Number(req.body && req.body.creditsBs ? req.body.creditsBs : 0));
    const amountGamerPoints = Math.abs(Number(req.body && req.body.gamerPoints ? req.body.gamerPoints : 0));

    if (!targetEmail || (amountCredits === 0 && amountGamerPoints === 0)) {
      return res.redirect('/admin?error=Selecciona+un+usuario+e+ingresa+el+monto+a+modificar');
    }

    let found = false;
    let finalCredits = 0;
    let finalGp = 0;

    await updateDB((data) => {
      const u = data.users.find((usr) => usr.email && usr.email.toLowerCase() === targetEmail);
      if (!u) return data;
      found = true;

      const currentCredits = Number(u.credits || 0);
      const currentGp = Number(u.gamerPoints || 0);

      if (operation === 'subtract') {
        u.credits = Math.max(0, Number((currentCredits - amountCredits).toFixed(2)));
        u.gamerPoints = Math.max(0, Math.floor(currentGp - amountGamerPoints));
      } else {
        u.credits = Math.max(0, Number((currentCredits + amountCredits).toFixed(2)));
        u.gamerPoints = Math.max(0, Math.floor(currentGp + amountGamerPoints));
      }

      u.isVip = u.gamerPoints >= VIP_GOAL_GP;
      finalCredits = u.credits;
      finalGp = u.gamerPoints;
      return data;
    });

    if (!found) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+usuario+indicado');
    }

    const sign = operation === 'subtract' ? '-' : '+';
    const actionLabel = operation === 'subtract' ? 'descontado' : 'acreditado';

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Saldo ${actionLabel} para ${targetEmail}: ${sign}${formatBs(amountCredits)} Créditos Bs / ${sign}${amountGamerPoints} GP (Nuevo saldo: ${formatBs(finalCredits)} Bs | ${finalGp} GP).`
      )}`
    );
  } catch (error) {
    console.error('[ADMIN creditUserBalance ERROR]:', error);
    return res.redirect('/admin?error=Error+al+modificar+saldo+del+usuario');
  }
}

/**
 * Reenvía manualmente la notificación Embed de un pedido al Webhook de Discord (POST /admin/resend-discord)
 */
async function resendDiscordOrder(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    if (!orderId) {
      return res.redirect('/admin?error=ID+de+pedido+no+proporcionado');
    }
    const db = await readDB();
    const order = db.orders.find((o) => o.id === orderId || o.code === orderId);
    if (!order) {
      return res.redirect('/admin?error=Pedido+no+encontrado');
    }
    const sent = await sendDiscordOrderEmbed(order, db.settings);
    if (!sent) {
      return res.redirect(`/admin?error=No+se+pudo+reenviar+el+pedido+${encodeURIComponent(order.code)}+a+Discord`);
    }
    return res.redirect(
      `/admin?notice=${encodeURIComponent(`¡Pedido ${order.code} reenviado con éxito al Webhook de Discord!`)}`
    );
  } catch (error) {
    console.error('[ADMIN resendDiscordOrder ERROR]:', error);
    return res.redirect('/admin?error=Error+al+reenviar+pedido+a+Discord');
  }
}

/**
 * Acción [Adjuntar QR] para un pedido específico (POST /admin/adjuntar-qr)
 */
async function attachOrderQr(req, res) {
  try {
    const orderId = req.body && req.body.orderId ? String(req.body.orderId).trim() : '';
    const adminQrUrl = req.body && req.body.adminQrUrl ? String(req.body.adminQrUrl).trim() : '';

    if (!orderId || !adminQrUrl) {
      return res.redirect('/admin?error=Ingresa+la+URL+o+imagen+del+QR+para+adjuntar');
    }

    await updateDB((data) => {
      const order = data.orders.find((o) => o.id === orderId || o.code === orderId);
      if (order) {
        order.adminQrUrl = adminQrUrl;
      }
      return data;
    });

    return res.redirect('/admin?notice=C%C3%B3digo+QR+adjuntado+al+pedido+correctamente');
  } catch (error) {
    console.error('[ADMIN attachOrderQr ERROR]:', error);
    return res.redirect('/admin?error=Error+al+adjuntar+QR');
  }
}

/**
 * Acción [Bloquear Cliente] / Desbloquear Cliente (POST /admin/bloquear-cliente)
 */
async function toggleBlockUser(req, res) {
  try {
    const targetEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!targetEmail || targetEmail === 'zjosejhoel@gmail.com') {
      return res.redirect('/admin?error=No+se+puede+bloquear+la+cuenta+Principal+Admin');
    }

    let finalState = false;
    await updateDB((data) => {
      const u = data.users.find((usr) => usr.email && usr.email.toLowerCase() === targetEmail);
      if (u) {
        u.blocked = !u.blocked;
        finalState = u.blocked;
      }
      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Usuario ${targetEmail} ${finalState ? 'BLOQUEADO' : 'DESBLOQUEADO'} correctamente.`
      )}`
    );
  } catch (error) {
    console.error('[ADMIN toggleBlockUser ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Configura Discord Webhook (Pedidos + Proofs de Compras Reales) y WhatsApp de Soporte (POST /admin/config)
 */
async function updateAdminConfig(req, res) {
  try {
    const whatsappNumber =
      req.body && req.body.whatsappNumber ? String(req.body.whatsappNumber).trim() : '';
    const discordWebhookUrl =
      req.body && req.body.discordWebhookUrl ? String(req.body.discordWebhookUrl).trim() : '';
    const discordProofWebhookUrl =
      req.body && req.body.discordProofWebhookUrl
        ? String(req.body.discordProofWebhookUrl).trim()
        : '';

    await updateDB((data) => {
      if (whatsappNumber) {
        data.settings.whatsappNumber = whatsappNumber.replace(/\s+/g, '');
      }
      data.settings.discordWebhookUrl = discordWebhookUrl;
      data.settings.discordProofWebhookUrl = discordProofWebhookUrl || discordWebhookUrl;
      if (req.body.binancePayId !== undefined) {
        data.settings.binancePayId = String(req.body.binancePayId).trim();
      }
      if (req.body.binanceAccountName !== undefined) {
        data.settings.binanceAccountName = String(req.body.binanceAccountName).trim();
      }
      if (req.body.binanceUsdtNetwork !== undefined) {
        data.settings.binanceUsdtNetwork = String(req.body.binanceUsdtNetwork).trim();
      }
      return data;
    });

    return res.redirect(
      '/admin?notice=Configuraci%C3%B3n+de+Discord+Webhook+%28Pedidos+y+Proofs%29+y+WhatsApp+guardada'
    );
  } catch (error) {
    console.error('[ADMIN updateAdminConfig ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Envía un Embed de prueba CON IMAGEN ADJUNTA al Webhook de Discord configurado (POST /admin/test-discord)
 */
async function testDiscordWebhook(req, res) {
  try {
    const db = await readDB();
    const webhookUrl = db.settings && db.settings.discordWebhookUrl ? db.settings.discordWebhookUrl : '';
    if (!webhookUrl || !webhookUrl.startsWith('http')) {
      return res.redirect(
        '/admin?error=Primero+guarda+una+URL+v%C3%A1lida+de+Discord+Webhook+en+la+configuraci%C3%B3n'
      );
    }

    const nowDisplay = new Date().toLocaleDateString('es-BO');
    const sampleOrder = {
      code: '#GR-TEST-IMG',
      gameName: 'Free Fire',
      packageName: '310 Diamantes (+31 bono)',
      modality: 'account',
      playerId: '1948291042',
      paymentMethod: 'qr',
      originalPriceBs: 29.5,
      discountBs: 0,
      gpUsed: 0,
      amountBs: 29.5,
      gpEarnedTotal: 1110,
      userNick: req.session.user ? req.session.user.nick : 'JoseJhoelAdmin',
      userEmail: req.session.user ? req.session.user.email : 'zjosejhoel@gmail.com',
      whatsapp: req.session.user && req.session.user.whatsapp ? req.session.user.whatsapp : '59174652185',
      receiptReference: 'YAPE-TEST-884920 (Hector Zelada Vera)',
      receiptImage: '/assets/aistudio/qr_1792969528225_455af176.png',
      aiVerification: {
        isValid: true,
        aiModel: 'Gemini Argon (gemini-4-argon)',
        detectedDateRaw: nowDisplay,
        expectedDateDisplay: nowDisplay,
        detectedRecipient: 'Hector Zelada Vera',
        detectedAmountBs: 29.5,
        detectedReference: 'YAPE-TEST-884920',
        detectedBankOrApp: 'Yape Bolivia',
        detectedTime: new Date().toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }),
      },
      status: 'pendiente',
      fraudReview: false,
      isTestNotification: true,
    };

    const sent = await sendDiscordOrderEmbed(sampleOrder, db.settings);
    if (!sent) {
      return res.redirect(
        '/admin?error=No+se+pudo+enviar+el+Embed+con+imagen+a+Discord.+Verifica+que+la+URL+del+Webhook+sea+correcta'
      );
    }

    return res.redirect(
      '/admin?notice=Prueba+exitosa%3A+Se+envi%C3%B3+el+Pedido+de+Prueba+CON+LA+IMAGEN+ADJUNTADA+y+verificaci%C3%B3n+Gemini+Argon+al+Webhook+de+Discord'
    );
  } catch (error) {
    console.error('[ADMIN testDiscordWebhook ERROR]:', error);
    return res.redirect('/admin?error=Error+al+probar+el+Webhook+de+Discord');
  }
}

/**
 * Envía un Proof de Compra Completada de prueba al Webhook de Proofs de Discord (POST /admin/test-discord-proof)
 */
async function testDiscordProofWebhook(req, res) {
  try {
    const db = await readDB();
    const sent = await sendDiscordProofEmbed(
      {
        code: '#GR-PROOF',
        gameName: 'Free Fire',
        packageName: '310 Diamantes (+31 bono)',
        modality: 'account',
        playerId: '1948291042',
        amountBs: 29.5,
        gpEarnedTotal: 1110,
        userNick: req.session.user ? req.session.user.nick : 'JoseJhoelAdmin',
        isTestProof: true,
      },
      db.settings
    );

    if (!sent) {
      return res.redirect(
        '/admin?error=No+se+pudo+enviar+el+Proof+de+prueba+a+Discord.+Verifica+la+URL+del+Webhook'
      );
    }

    return res.redirect(
      '/admin?notice=Proof+de+Compra+Verificada+enviado+con+%C3%A9xito+al+Webhook+de+Discord'
    );
  } catch (error) {
    console.error('[ADMIN testDiscordProofWebhook ERROR]:', error);
    return res.redirect('/admin?error=Error+al+probar+el+Webhook+de+Proofs');
  }
}

/**
 * Publica una noticia en el Blog de Noticias por Juego (POST /admin/publicar-noticia)
 */
async function publishNews(req, res) {
  try {
    const game = req.body && req.body.game ? String(req.body.game).trim() : 'Free Fire';
    const title = req.body && req.body.title ? String(req.body.title).trim() : '';
    const summary = req.body && req.body.summary ? String(req.body.summary).trim() : '';

    if (!title || !summary) {
      return res.redirect('/admin?error=Completa+el+t%C3%ADtulo+y+resumen+de+la+noticia');
    }

    await updateDB((data) => {
      data.news.unshift({
        id: `news-${Date.now()}`,
        game,
        title,
        summary,
        createdAt: new Date().toISOString(),
      });
      return data;
    });

    return res.redirect('/admin?notice=Noticia+publicada+en+la+portada');
  } catch (error) {
    console.error('[ADMIN publishNews ERROR]:', error);
    return res.redirect('/admin');
  }
}

/**
 * Añade un nuevo paquete de recarga o pase a un juego del catálogo (POST /admin/catalogo/agregar-paquete)
 */
async function addPackage(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const bonusRaw = req.body && req.body.bonus ? String(req.body.bonus).trim() : '';
    const type = req.body && req.body.type === 'pass' ? 'pass' : 'currency';
    const priceBs = Number(req.body && req.body.priceBs ? req.body.priceBs : 0);
    const flashDiscountPct = Math.min(
      90,
      Math.max(0, Number(req.body && req.body.flashDiscountPct ? req.body.flashDiscountPct : 0))
    );

    if (!slug || !name || !Number.isFinite(priceBs) || priceBs <= 0) {
      return res.redirect(
        '/admin?error=Completa+el+juego%2C+nombre%2Fcantidad+del+paquete+y+un+precio+v%C3%A1lido+en+Bs#gestor-catalogo'
      );
    }

    const cleanPriceBs = Number(priceBs.toFixed(2));
    const gamerPointsEarned = calculateGamerPoints(cleanPriceBs);
    let targetGameName = '';

    await updateDB((data) => {
      const product = data.products.find((p) => p.slug === slug);
      if (product) {
        targetGameName = product.name;
        if (!Array.isArray(product.packages)) {
          product.packages = [];
        }
        product.packages.push({
          id: `${slug}-pkg-${Date.now()}`,
          name,
          bonus: bonusRaw ? bonusRaw : null,
          type,
          priceBs: cleanPriceBs,
          flashDiscountPct,
          creditsCost: cleanPriceBs,
          gamerPointsEarned,
        });
      }
      return data;
    });

    if (!targetGameName) {
      return res.redirect('/admin?error=Juego+no+encontrado+en+el+cat%C3%A1logo#gestor-catalogo');
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Nuevo paquete "${name}" (${formatBs(cleanPriceBs)} Bs | +${gamerPointsEarned} GP) añadido a ${targetGameName}`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN addPackage ERROR]:', error);
    return res.redirect('/admin?error=Error+al+agregar+el+paquete#gestor-catalogo');
  }
}

/**
 * Edita un paquete existente (nombre/cantidad, bono, tipo, precio en Bs, descuento Flash y recalcula Créditos + GP) (POST /admin/catalogo/editar-paquete)
 */
async function updatePackage(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const packageId = req.body && req.body.packageId ? String(req.body.packageId).trim() : '';
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const bonusRaw = req.body && req.body.bonus !== undefined ? String(req.body.bonus).trim() : '';
    const type = req.body && req.body.type === 'pass' ? 'pass' : 'currency';
    const priceBs = Number(req.body && req.body.priceBs ? req.body.priceBs : 0);
    const flashDiscountPct = Math.min(
      90,
      Math.max(0, Number(req.body && req.body.flashDiscountPct ? req.body.flashDiscountPct : 0))
    );

    if (!slug || !packageId || !name || !Number.isFinite(priceBs) || priceBs <= 0) {
      return res.redirect(
        '/admin?error=Datos+inv%C3%A1lidos+para+actualizar+el+paquete.+Verifica+el+nombre+y+el+precio+en+Bs#gestor-catalogo'
      );
    }

    const cleanPriceBs = Number(priceBs.toFixed(2));
    const gamerPointsEarned = calculateGamerPoints(cleanPriceBs);
    let updated = false;
    let gameName = '';

    await updateDB((data) => {
      const product = data.products.find((p) => p.slug === slug);
      if (product && Array.isArray(product.packages)) {
        const pkg = product.packages.find((item) => item.id === packageId);
        if (pkg) {
          pkg.name = name;
          pkg.bonus = bonusRaw ? bonusRaw : null;
          pkg.type = type;
          pkg.priceBs = cleanPriceBs;
          pkg.flashDiscountPct = flashDiscountPct;
          pkg.creditsCost = cleanPriceBs;
          pkg.gamerPointsEarned = gamerPointsEarned;
          updated = true;
          gameName = product.name;
        }
      }
      return data;
    });

    if (!updated) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+paquete+para+actualizar#gestor-catalogo');
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Paquete "${name}" de ${gameName} actualizado a ${formatBs(cleanPriceBs)} Bs${
          flashDiscountPct > 0 ? ` (Oferta Flash -${flashDiscountPct}%)` : ''
        } (+${gamerPointsEarned} GP)`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN updatePackage ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+el+paquete#gestor-catalogo');
  }
}

/**
 * Elimina un paquete de un juego del catálogo (POST /admin/catalogo/eliminar-paquete)
 */
async function deletePackage(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const packageId = req.body && req.body.packageId ? String(req.body.packageId).trim() : '';

    if (!slug || !packageId) {
      return res.redirect('/admin?error=Faltan+datos+para+eliminar+el+paquete#gestor-catalogo');
    }

    let removedName = '';
    let gameName = '';

    await updateDB((data) => {
      const product = data.products.find((p) => p.slug === slug);
      if (product && Array.isArray(product.packages)) {
        const idx = product.packages.findIndex((item) => item.id === packageId);
        if (idx !== -1) {
          removedName = product.packages[idx].name;
          gameName = product.name;
          product.packages.splice(idx, 1);
        }
      }
      return data;
    });

    if (!removedName) {
      return res.redirect('/admin?error=No+se+encontr%C3%B3+el+paquete+a+eliminar#gestor-catalogo');
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(
        `Paquete "${removedName}" eliminado de ${gameName}`
      )}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN deletePackage ERROR]:', error);
    return res.redirect('/admin?error=Error+al+eliminar+el+paquete#gestor-catalogo');
  }
}

/**
 * Edita los datos principales de un juego (nombre, moneda, categoría, imagen, descripción) (POST /admin/catalogo/editar-juego)
 */
async function updateGameInfo(req, res) {
  try {
    const slug = req.body && req.body.slug ? String(req.body.slug).trim() : '';
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const currencyName = req.body && req.body.currencyName ? String(req.body.currencyName).trim() : '';
    const category = req.body && req.body.category ? String(req.body.category).trim() : '';
    const image = req.body && req.body.image ? String(req.body.image).trim() : '';
    const description = req.body && req.body.description ? String(req.body.description).trim() : '';

    if (!slug || !name) {
      return res.redirect('/admin?error=El+nombre+del+juego+es+obligatorio#gestor-catalogo');
    }

    let updated = false;
    await updateDB((data) => {
      const product = data.products.find((p) => p.slug === slug);
      if (product) {
        product.name = name;
        if (currencyName) product.currencyName = currencyName;
        if (category) product.category = category;
        if (image) product.image = image;
        if (description) product.description = description;
        updated = true;
      }
      return data;
    });

    if (!updated) {
      return res.redirect('/admin?error=Juego+no+encontrado#gestor-catalogo');
    }

    return res.redirect(
      `/admin?notice=${encodeURIComponent(`Datos del juego "${name}" actualizados correctamente`)}#catalogo-${slug}`
    );
  } catch (error) {
    console.error('[ADMIN updateGameInfo ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+el+juego#gestor-catalogo');
  }
}

/**
 * Agrega un nuevo juego al catálogo con su primer paquete opcional (POST /admin/catalogo/agregar-juego)
 */
async function addGame(req, res) {
  try {
    const name = req.body && req.body.name ? String(req.body.name).trim() : '';
    const currencyName =
      req.body && req.body.currencyName ? String(req.body.currencyName).trim() : 'Créditos / Monedas';
    const category = req.body && req.body.category ? String(req.body.category).trim() : 'Recarga Directa';
    const image =
      req.body && req.body.image && String(req.body.image).trim()
        ? String(req.body.image).trim()
        : 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=900&q=80';
    const description =
      req.body && req.body.description && String(req.body.description).trim()
        ? String(req.body.description).trim()
        : `Recarga oficial de ${name} en Bolivia con entrega inmediata y acumulación de GamerPoints.`;

    const firstPkgName = req.body && req.body.firstPkgName ? String(req.body.firstPkgName).trim() : '';
    const firstPkgBonus = req.body && req.body.firstPkgBonus ? String(req.body.firstPkgBonus).trim() : '';
    const firstPkgType = req.body && req.body.firstPkgType === 'pass' ? 'pass' : 'currency';
    const firstPkgPriceBs = Number(req.body && req.body.firstPkgPriceBs ? req.body.firstPkgPriceBs : 0);

    if (!name) {
      return res.redirect('/admin?error=Ingresa+el+nombre+del+nuevo+juego#gestor-catalogo');
    }

    const baseSlug = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const slug = baseSlug || `juego-${Date.now()}`;
    let finalSlug = slug;

    await updateDB((data) => {
      if (data.products.some((p) => p.slug === finalSlug)) {
        finalSlug = `${slug}-${Date.now().toString().slice(-4)}`;
      }

      const initialPackages = [];
      if (firstPkgName && Number.isFinite(firstPkgPriceBs) && firstPkgPriceBs > 0) {
        const cleanPrice = Number(firstPkgPriceBs.toFixed(2));
        initialPackages.push({
          id: `${finalSlug}-pkg-${Date.now()}`,
          name: firstPkgName,
          bonus: firstPkgBonus ? firstPkgBonus : null,
          type: firstPkgType,
          priceBs: cleanPrice,
          creditsCost: cleanPrice,
          gamerPointsEarned: calculateGamerPoints(cleanPrice),
        });
      }

      data.products.push({
        id: `game-${finalSlug}`,
        slug: finalSlug,
        name,
        category,
        categoryColor: '#00ff66',
        currencyName,
        status: 'operativo',
        image,
        description,
        packages: initialPackages,
      });

      return data;
    });

    return res.redirect(
      `/admin?notice=${encodeURIComponent(`Nuevo juego "${name}" añadido al catálogo`)}#catalogo-${finalSlug}`
    );
  } catch (error) {
    console.error('[ADMIN addGame ERROR]:', error);
    return res.redirect('/admin?error=Error+al+crear+el+nuevo+juego#gestor-catalogo');
  }
}

/**
 * Descarga o devuelve el snapshot completo de database.json para respaldo en Google Drive / Firestore / Archivo local (GET /admin/backup-json)
 */
async function downloadJsonBackup(req, res) {
  try {
    if (req.query && req.query.raw === '1') {
      const db = await readDB();
      return res.status(200).json({
        ok: true,
        timestamp: new Date().toISOString(),
        data: db,
      });
    }

    await createBackup();
    const db = await readDB();
    const dateStamp = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gamerecharges-backup-${dateStamp}.json"`
    );
    return res.status(200).send(JSON.stringify(db, null, 2));
  } catch (error) {
    console.error('[ADMIN downloadJsonBackup ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al generar el respaldo JSON.' });
  }
}

/**
 * Restaura database.json desde un respaldo de Google Drive, Firestore o archivo JSON (POST /admin/restore-json)
 */
async function restoreJsonBackup(req, res) {
  try {
    const rawPayload = req.body && req.body.backupData ? req.body.backupData : req.body;
    let parsed = rawPayload;

    if (typeof rawPayload === 'string') {
      parsed = JSON.parse(rawPayload);
    }

    // Si viene envuelto en { data: { ... } }
    if (parsed && parsed.data && Array.isArray(parsed.data.products)) {
      parsed = parsed.data;
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.products)) {
      if (req.headers.accept && req.headers.accept.includes('application/json')) {
        return res.status(400).json({
          ok: false,
          error: 'El archivo o respaldo no contiene una estructura válida de GAMERECHARGES.',
        });
      }
      return res.redirect('/admin?error=Archivo+de+respaldo+inv%C3%A1lido#centro-respaldo');
    }

    const currentDb = await readDB();
    await createBackup();

    const restoredDb = {
      settings: {
        ...currentDb.settings,
        ...(parsed.settings || {}),
        lastBackupAt: new Date().toISOString(),
      },
      users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : currentDb.users,
      products: Array.isArray(parsed.products) ? parsed.products : currentDb.products,
      orders: Array.isArray(parsed.orders) ? parsed.orders : currentDb.orders,
      giftCodes: Array.isArray(parsed.giftCodes) ? parsed.giftCodes : currentDb.giftCodes,
      feedback: Array.isArray(parsed.feedback) ? parsed.feedback : currentDb.feedback,
      news: Array.isArray(parsed.news) ? parsed.news : currentDb.news,
    };

    await writeDB(restoredDb);

    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.status(200).json({
        ok: true,
        message: 'Base de datos restaurada correctamente.',
        stats: {
          users: restoredDb.users.length,
          products: restoredDb.products.length,
          orders: restoredDb.orders.length,
        },
      });
    }

    return res.redirect(
      '/admin?notice=Base+de+datos+restaurada+exitosamente+desde+el+respaldo#centro-respaldo'
    );
  } catch (error) {
    console.error('[ADMIN restoreJsonBackup ERROR]:', error);
    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.status(500).json({
        ok: false,
        error: 'Error al procesar y restaurar el respaldo JSON.',
      });
    }
    return res.redirect('/admin?error=Error+al+restaurar+el+respaldo#centro-respaldo');
  }
}

/**
 * Registra metadatos del último respaldo en Firebase Firestore y Google Drive (POST /admin/sync-metadata)
 */
async function updateCloudSyncMetadata(req, res) {
  try {
    const driveFileId = req.body && req.body.driveFileId ? String(req.body.driveFileId).trim() : '';
    const driveFileName =
      req.body && req.body.driveFileName ? String(req.body.driveFileName).trim() : '';
    const appDataFileId =
      req.body && req.body.appDataFileId ? String(req.body.appDataFileId).trim() : '';
    const spreadsheetId =
      req.body && req.body.spreadsheetId ? String(req.body.spreadsheetId).trim() : '';
    const spreadsheetUrl =
      req.body && req.body.spreadsheetUrl ? String(req.body.spreadsheetUrl).trim() : '';
    const integrityHash =
      req.body && req.body.integrityHash ? String(req.body.integrityHash).trim() : '';
    const firestoreBackupId =
      req.body && req.body.firestoreBackupId ? String(req.body.firestoreBackupId).trim() : '';
    const hasAutoCloudSync = req.body && typeof req.body.autoCloudSync === 'boolean';

    const syncedAt = new Date().toISOString();

    await updateDB((data) => {
      if (hasAutoCloudSync) {
        data.settings.autoCloudSync = req.body.autoCloudSync;
      }
      if (driveFileId || appDataFileId || spreadsheetId || integrityHash || firestoreBackupId) {
        data.settings.lastBackupAt = syncedAt;
        data.settings.lastCloudSyncAt = syncedAt;
      }
      if (driveFileId) data.settings.lastDriveFileId = driveFileId;
      if (driveFileName) data.settings.lastDriveFileName = driveFileName;
      if (appDataFileId) data.settings.lastAppDataFileId = appDataFileId;
      if (spreadsheetId) data.settings.lastSpreadsheetId = spreadsheetId;
      if (spreadsheetUrl) data.settings.lastSpreadsheetUrl = spreadsheetUrl;
      if (integrityHash) data.settings.lastIntegrityHash = integrityHash;
      if (firestoreBackupId) data.settings.lastFirestoreBackupId = firestoreBackupId;
      return data;
    });

    return res.status(200).json({
      ok: true,
      lastCloudSyncAt: syncedAt,
    });
  } catch (error) {
    console.error('[ADMIN updateCloudSyncMetadata ERROR]:', error);
    return res.status(500).json({ ok: false, error: 'Error al guardar metadatos de sincronización.' });
  }
}

/**
 * Crea un cupón promocional de descuento (POST /admin/cupones/crear)
 */
async function createCoupon(req, res) {
  try {
    const rawCode = req.body && req.body.code ? String(req.body.code).trim().toUpperCase() : '';
    const discountType = req.body && req.body.discountType === 'percentage' ? 'percentage' : 'fixed_bs';
    const discountValue = Math.max(0.5, Number(req.body && req.body.discountValue ? req.body.discountValue : 5));
    const minPurchaseBs = Math.max(0, Number(req.body && req.body.minPurchaseBs ? req.body.minPurchaseBs : 0));
    const maxUses = Math.max(0, Number(req.body && req.body.maxUses ? req.body.maxUses : 0));

    if (!rawCode || rawCode.length < 3) {
      return res.redirect('/admin?error=El+c%C3%B3digo+del+cup%C3%B3n+debe+tener+al+menos+3+caracteres#cupones');
    }

    let created = false;
    await updateDB((data) => {
      if (!Array.isArray(data.coupons)) data.coupons = [];
      const exists = data.coupons.some((c) => c.code === rawCode);
      if (exists) return data;

      data.coupons.unshift({
        id: `cpn-${Date.now()}`,
        code: rawCode,
        discountType,
        discountValue,
        minPurchaseBs,
        maxUses,
        usedCount: 0,
        active: true,
        createdAt: new Date().toISOString(),
      });
      created = true;
      return data;
    });

    if (!created) {
      return res.redirect(`/admin?error=El+cup%C3%B3n+${encodeURIComponent(rawCode)}+ya+existe#cupones`);
    }

    return res.redirect(`/admin?notice=Cup%C3%B3n+${encodeURIComponent(rawCode)}+creado+exitosamente#cupones`);
  } catch (error) {
    console.error('[ADMIN createCoupon ERROR]:', error);
    return res.redirect('/admin?error=Error+al+crear+cup%C3%B3n#cupones');
  }
}

/**
 * Activa o pausa un cupón (POST /admin/cupones/toggle)
 */
async function toggleCoupon(req, res) {
  try {
    const couponId = req.body && req.body.id ? String(req.body.id) : '';
    await updateDB((data) => {
      if (!Array.isArray(data.coupons)) data.coupons = [];
      const c = data.coupons.find((cp) => cp.id === couponId);
      if (c) {
        c.active = !c.active;
      }
      return data;
    });
    return res.redirect('/admin?notice=Estado+del+cup%C3%B3n+actualizado#cupones');
  } catch (error) {
    console.error('[ADMIN toggleCoupon ERROR]:', error);
    return res.redirect('/admin?error=Error+al+actualizar+cup%C3%B3n#cupones');
  }
}

/**
 * Elimina un cupón (POST /admin/cupones/eliminar)
 */
async function deleteCoupon(req, res) {
  try {
    const couponId = req.body && req.body.id ? String(req.body.id) : '';
    await updateDB((data) => {
      if (!Array.isArray(data.coupons)) data.coupons = [];
      data.coupons = data.coupons.filter((c) => c.id !== couponId);
      return data;
    });
    return res.redirect('/admin?notice=Cup%C3%B3n+eliminado+correctamente#cupones');
  } catch (error) {
    console.error('[ADMIN deleteCoupon ERROR]:', error);
    return res.redirect('/admin?error=Error+al+eliminar+cup%C3%B3n#cupones');
  }
}

/**
 * Fuerza la subida y sincronización inmediata a Firebase Firestore (POST /admin/cloud-sync-now)
 */
async function forceCloudSyncNow(req, res) {
  try {
    const db = await readDB();
    db.settings.lastUpdated = Date.now();
    await saveDatabaseToCloud(db);
    return res.redirect('/admin?notice=Copia+de+seguridad+subida+a+Firestore+con+%C3%A9xito#respaldos');
  } catch (error) {
    console.error('[ADMIN forceCloudSyncNow ERROR]:', error);
    return res.redirect('/admin?error=Error+al+sincronizar+con+Firestore#respaldos');
  }
}

module.exports = {
  requireAdmin,
  renderDashboard,
  exportFinancialCsv,
  toggleAdminStatus,
  toggleMaintenance,
  toggleGameStatus,
  approveOrder,
  creditUserBalance,
  resendDiscordOrder,
  attachOrderQr,
  toggleBlockUser,
  updateAdminConfig,
  testDiscordWebhook,
  testDiscordProofWebhook,
  publishNews,
  addPackage,
  updatePackage,
  deletePackage,
  updateGameInfo,
  addGame,
  downloadJsonBackup,
  restoreJsonBackup,
  updateCloudSyncMetadata,
  createCoupon,
  toggleCoupon,
  deleteCoupon,
  forceCloudSyncNow,
  toggleDoubleGpEvent,
};

