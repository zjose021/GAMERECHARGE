/**
 * Integración Discord Webhook & WhatsApp (/models/discord.js)
 * Envía notificaciones automáticas en formato Embed POST por cada pedido #GR-XXXX
 * utilizando la URL de Webhook y el número de WhatsApp configurados en database.json.
 */

const DEFAULT_DISCORD_WEBHOOK_URL =
  'https://discord.com/api/webhooks/1563929420840833066/4eGmkWUhGGjUfYWnzW8fTGY-_2Ny4NXayiuwo3GcTE0uG7xD718zdVD2B1_KnKIEYtvo';
const DEFAULT_DISCORD_PROOF_WEBHOOK_URL =
  'https://discord.com/api/webhooks/1564079820701175969/-0wMaCObCMP7_WYi6siHPw3VIAwq9C200c5LcM_iMXOuz9ZOZJGF8M4E96ohltIPgU_7';
const DEFAULT_WHATSAPP_NUMBER = '59174652185';

function cleanPhoneNumber(rawPhone, fallback = DEFAULT_WHATSAPP_NUMBER) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return fallback;
  // Si el usuario ingresó un número boliviano de 8 dígitos (ej. 74652185), anteponer 591
  if (digits.length === 8 && (digits.startsWith('6') || digits.startsWith('7'))) {
    return `591${digits}`;
  }
  return digits;
}

/**
 * Codifica texto para URLs dentro de Markdown de Discord.
 * IMPORTANTE: encodeURIComponent() no escapa '(' ni ')', lo cual rompe los enlaces [texto](url) en Discord
 * cuando el nombre del paquete contiene paréntesis como "(+31 bono)".
 */
function encodeDiscordSafeUrlText(text) {
  return encodeURIComponent(String(text || ''))
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/'/g, '%27');
}

/**
 * Construye los enlaces directos de WhatsApp hacia el soporte oficial y hacia el cliente
 */
function buildOrderWhatsAppLinks(order, supportWhatsappNumber) {
  const supportClean = cleanPhoneNumber(supportWhatsappNumber, DEFAULT_WHATSAPP_NUMBER);
  const clientClean = order.whatsapp ? cleanPhoneNumber(order.whatsapp, '') : '';

  const customerToAdminText = encodeDiscordSafeUrlText(
    `Hola GAMERECHARGES, acabo de realizar el pedido ${order.code} de ${order.gameName} - ${order.packageName} por ${Number(
      order.amountBs || 0
    ).toFixed(2)} Bs. ID/Destino: ${order.playerId || 'Código de Regalo'}.`
  );
  const supportWaLink = `https://wa.me/${supportClean}?text=${customerToAdminText}`;

  let adminToClientWaLink = null;
  if (clientClean) {
    const adminToCustomerText = encodeDiscordSafeUrlText(
      `Hola ${order.userNick || 'Gamer'}, te escribimos de GAMERECHARGES sobre tu pedido ${order.code} de ${order.gameName} - ${order.packageName} por ${Number(
        order.amountBs || 0
      ).toFixed(2)} Bs.`
    );
    adminToClientWaLink = `https://wa.me/${clientClean}?text=${adminToCustomerText}`;
  }

  return {
    supportClean,
    clientClean,
    supportWaLink,
    adminToClientWaLink,
  };
}

const fs = require('fs');
const path = require('path');

/**
 * Resuelve una imagen (ruta local en /public/..., data URL base64 o URL http/https)
 * para adjuntarla correctamente al Embed del Webhook de Discord.
 */
function resolveWebhookImageAttachment(rawImage, defaultBaseName = 'comprobante') {
  if (!rawImage || typeof rawImage !== 'string') return null;
  const trimmed = rawImage.trim();
  if (!trimmed) return null;

  // Caso 1: Data URL Base64 (data:image/png;base64,...)
  const dataUrlMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (dataUrlMatch) {
    try {
      const mimeType = dataUrlMatch[1].toLowerCase();
      const base64Data = dataUrlMatch[2];
      const buffer = Buffer.from(base64Data, 'base64');
      const ext = mimeType.includes('jpeg') || mimeType.includes('jpg')
        ? '.jpg'
        : mimeType.includes('webp')
        ? '.webp'
        : '.png';
      return {
        type: 'buffer',
        buffer,
        fileName: `${defaultBaseName}-${Date.now()}${ext}`,
        mimeType,
      };
    } catch {
      return null;
    }
  }

  // Caso 2: Archivo local dentro de /public/ (ej. /uploads/receipts/... o /assets/...)
  if (trimmed.startsWith('/')) {
    const cleanRel = trimmed.replace(/^\/+/, '');
    const candidate = path.join(__dirname, '..', 'public', cleanRel);
    if (fs.existsSync(candidate)) {
      try {
        const buffer = fs.readFileSync(candidate);
        const fileName = path.basename(candidate);
        const ext = path.extname(fileName).toLowerCase();
        const mimeType =
          ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : ext === '.webp'
            ? 'image/webp'
            : 'image/png';
        return {
          type: 'buffer',
          buffer,
          fileName,
          mimeType,
        };
      } catch {
        return null;
      }
    }
  }

  // Caso 3: URL externa http/https
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return {
      type: 'url',
      url: trimmed,
    };
  }

  return null;
}

/**
 * Envía el payload al Webhook de Discord adjuntando el archivo binario si existe,
 * con fallback automático a JSON puro si falla el envío multipart.
 */
async function postDiscordWebhookPayload(targetUrl, payload, embedObj, attachment) {
  const cleanUrl = String(targetUrl || '').trim();
  if (!cleanUrl.startsWith('http')) return false;

  if (attachment && attachment.type === 'buffer' && typeof FormData !== 'undefined' && typeof Blob !== 'undefined') {
    try {
      embedObj.image = { url: `attachment://${attachment.fileName}` };
      const form = new FormData();
      form.append('payload_json', JSON.stringify(payload));
      form.append('files[0]', new Blob([attachment.buffer], { type: attachment.mimeType }), attachment.fileName);

      const res = await fetch(cleanUrl, {
        method: 'POST',
        body: form,
      });
      if (res.ok) {
        return true;
      }
      const errText = await res.text().catch(() => '');
      console.warn('[DISCORD WEBHOOK MULTIPART FAILED]:', res.status, errText);
    } catch (err) {
      console.warn('[DISCORD WEBHOOK MULTIPART ERROR]:', err.message);
    }
    delete embedObj.image;
  } else if (attachment && attachment.type === 'url') {
    embedObj.image = { url: attachment.url };
  }

  const res = await fetch(cleanUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn('[DISCORD WEBHOOK JSON FAILED]:', res.status, errText);
  }
  return res.ok;
}

/**
 * Envía una notificación automática en formato Embed al Webhook de Pedidos de Discord configurado.
 * Si el pedido incluye una imagen de comprobante subida (`order.receiptImage`), la adjunta directamente
 * al mensaje del Webhook de Discord para que el Administrador vea la captura dentro del Embed.
 * @param {Object} order - Objeto del pedido #GR-XXXX
 * @param {Object|string} configOrUrl - Objeto settings ({ discordWebhookUrl, whatsappNumber }) o string con la URL
 */
async function sendDiscordOrderEmbed(order, configOrUrl) {
  const isConfigObj = configOrUrl && typeof configOrUrl === 'object';
  const targetUrl =
    (isConfigObj ? configOrUrl.discordWebhookUrl : configOrUrl) ||
    process.env.DISCORD_WEBHOOK_URL ||
    DEFAULT_DISCORD_WEBHOOK_URL;
  const supportWhatsapp =
    (isConfigObj ? configOrUrl.whatsappNumber : null) ||
    process.env.WHATSAPP_NUMBER ||
    DEFAULT_WHATSAPP_NUMBER;

  if (!targetUrl || !String(targetUrl).trim().startsWith('http')) {
    return false;
  }

  try {
    const isGift = order.modality === 'gift';
    const isDelivered = order.status === 'entregado';
    const isTest = Boolean(order.isTestNotification);
    const embedColor = isDelivered
      ? 0x10b981 // Verde Neón (Entregado)
      : order.fraudReview
      ? 0xef4444 // Rojo Alerta (> 1,000 Bs)
      : 0x00e5ff; // Cían Neón (En Proceso / Verificado por IA listo para Admin)

    const { supportClean, clientClean, supportWaLink, adminToClientWaLink } =
      buildOrderWhatsAppLinks(order, supportWhatsapp);

    const clientWaValue = clientClean
      ? `[📲 +${clientClean} (Escribir al Cliente)](${adminToClientWaLink})`
      : 'No especificado por el cliente';

    const supportWaValue = `[🟢 +${supportClean} (Soporte Tienda)](${supportWaLink})`;

    const paymentLabel =
      order.paymentMethod === 'credits'
        ? '💳 Créditos en Billetera (Bs)'
        : order.paymentMethod === 'binance'
        ? '🪙 Binance Pay (USDT)'
        : '📱 Pago por QR / Yape (Hector Zelada Vera)';

    const fields = [
      { name: '📦 Paquete', value: String(order.packageName || '-'), inline: true },
      {
        name: '💰 Monto Final',
        value: `**${Number(order.amountBs || 0).toFixed(2)} Bs**${
          Number(order.discountBs || 0) > 0
            ? ` (Desc: -${Number(order.discountBs).toFixed(2)} Bs)`
            : ''
        }`,
        inline: true,
      },
      { name: '💳 Método de Pago', value: paymentLabel, inline: true },
      {
        name: '🎮 ID Jugador / Código',
        value: order.giftCodeGenerated
          ? `🎁 Código: \`${order.giftCodeGenerated}\``
          : `\`${String(order.playerId || 'Código de Regalo')}\``,
        inline: true,
      },
      {
        name: '👤 Cliente',
        value: `${order.userNick || 'Gamer'} (${order.userEmail || '-'})`,
        inline: true,
      },
      {
        name: '📱 WhatsApp Cliente',
        value: clientWaValue,
        inline: true,
      },
      {
        name: '🟢 WhatsApp Oficial Tienda',
        value: supportWaValue,
        inline: true,
      },
      {
        name: '💎 GamerPoints (GP)',
        value: `+${Number(order.gpEarnedTotal || 0)} GP ganados | ${Number(
          order.gpUsed || 0
        )} GP canjeados`,
        inline: true,
      },
    ];

    if (order.aiVerification) {
      const v = order.aiVerification;
      fields.push({
        name: '🤖 Verificación IA del Comprobante QR',
        value: [
          `• **Resultado IA:** ${v.isValid ? '✅ APROBADO (Fecha Hoy + Titular Correcto)' : '⚠️ Revisión Manual en Caja'}`,
          `• **Titular Detectado:** ${v.detectedRecipient || 'Hector Zelada Vera'}`,
          `• **Fecha / Hora:** ${v.detectedDateRaw || v.normalizedDateIso || '-'} ${v.detectedTime || ''}`,
          `• **Monto Leído:** ${Number(v.detectedAmountBs || order.amountBs || 0).toFixed(2)} Bs`,
          `• **Nro. Comprobante / Banco:** \`${v.detectedReference || order.receiptReference || '-'}\` (${v.detectedBankOrApp || v.detectedBank || 'QR/Yape'})`,
        ].join('\n'),
        inline: false,
      });
    }

    fields.push({
      name: '🛡️ Estado del Pedido',
      value: order.fraudReview
        ? '⚠️ REVISIÓN MANUAL OBLIGATORIA (> 1,000 Bs)'
        : isDelivered
        ? `🟢 Entregado por Cajero: **${order.approvedBy || order.dispatchedByCashier || 'Jhoel'}**`
        : order.status === 'verificando'
        ? `🔵 Verificando QR en Caja (${order.takenBy || 'Jhoel'})`
        : '🟡 Pendiente de Confirmación Final del Admin',
      inline: false,
    });

    const attachment = resolveWebhookImageAttachment(order.receiptImage, 'comprobante-pedido');

    const embedObj = {
      title: `${isDelivered ? '🟢 Pedido Entregado' : isTest ? '🧪 Pedido de Prueba' : '⚡ Nuevo Pedido'} ${order.code} · ${order.gameName}`,
      description: isGift
        ? `Modalidad **🎁 Generar Código de Créditos** (Destinatario: **${order.recipientName || 'Amigo Gamer'}**)`
        : `Modalidad **👤 Recargar a mi cuenta** (ID Jugador: \`${order.playerId || '-'}\`)`,
      color: embedColor,
      fields,
      timestamp: new Date().toISOString(),
      footer: {
        text: `GAMERECHARGES Bolivia · WhatsApp Oficial +${supportClean}`,
      },
    };

    const payload = {
      username: 'GAMERECHARGES · Bot de Pedidos',
      content: order.fraudReview
        ? `🚨 **ALERTA ANTI-FRAUDE (> 1,000 Bs):** El pedido **${order.code}** requiere revisión manual obligatoria.`
        : isTest
        ? `🔔 **Pedido de Prueba enviado con éxito** desde el Panel Admin de **GAMERECHARGES** al canal de **Pedidos** (WhatsApp Oficial: +${supportClean}).`
        : attachment
        ? `📸 **Nuevo Pedido con Comprobante QR:** **${order.code}** (${order.gameName}) — Revisa la imagen adjunta y aprueba la recarga en el Panel Admin.`
        : `⚡ Nuevo movimiento en pedido **${order.code}** (${order.gameName})`,
      embeds: [embedObj],
    };

    return await postDiscordWebhookPayload(targetUrl, payload, embedObj, attachment);
  } catch (err) {
    console.error('[DISCORD WEBHOOK ERROR]:', err.message);
    return false;
  }
}

const { buildRealPurchaseProof, maskCustomerNick } = require('./economy');

/**
 * Envía un PROOF DE COMPRA REAL COMPLETADA (o Proof Guardado / de Prueba) al Webhook de Compras/Proofs de Discord
 * @param {Object} order - Pedido completado o pedido seleccionado por el Admin
 * @param {Object|string} configOrUrl - Objeto settings ({ discordProofWebhookUrl, discordWebhookUrl, whatsappNumber })
 */
async function sendDiscordProofEmbed(order, configOrUrl) {
  if (!order) return false;
  const proof = buildRealPurchaseProof(order) || buildRealPurchaseProof({ ...order, status: 'entregado' });

  const isConfigObj = configOrUrl && typeof configOrUrl === 'object';
  const targetUrl =
    (isConfigObj
      ? configOrUrl.discordProofWebhookUrl || DEFAULT_DISCORD_PROOF_WEBHOOK_URL
      : configOrUrl) ||
    process.env.DISCORD_PROOF_WEBHOOK_URL ||
    DEFAULT_DISCORD_PROOF_WEBHOOK_URL;
  const supportWhatsapp =
    (isConfigObj ? configOrUrl.whatsappNumber : null) ||
    process.env.WHATSAPP_NUMBER ||
    DEFAULT_WHATSAPP_NUMBER;

  if (!targetUrl || !String(targetUrl).trim().startsWith('http')) {
    return false;
  }

  try {
    const supportClean = cleanPhoneNumber(supportWhatsapp, DEFAULT_WHATSAPP_NUMBER);
    const activeProof = proof || {
      orderCode: order.code || '#GR-PROOF',
      maskedNick: maskCustomerNick ? maskCustomerNick(order.userNick || 'Gamer') : 'Jos***el',
      userNick: order.userNick || 'Gamer',
      gameName: order.gameName || 'Free Fire',
      packageName: order.packageName || '310 Diamantes (+31 bono)',
      modalityLabel: '👤 Recarga Directa a Cuenta',
      maskedTarget: order.playerId ? `ID: ${String(order.playerId).slice(0, 4)}***` : 'UID: 194***42',
      amountBs: Number(order.amountBs || 29.5),
      gpEarnedTotal: Number(order.gpEarnedTotal || 1110),
      verificationSignature: `GR-VERIFIED-${String(order.code || 'PROOF').replace('#', '')}`,
      deliveredAt: order.deliveredAt || order.createdAt || new Date().toISOString(),
    };

    const rawProofImage = order.deliveryProofImage || order.receiptImage || null;
    const attachment = resolveWebhookImageAttachment(rawProofImage, 'proof-entrega');

    const embedObj = {
      title: `✅ PROOF DE COMPRA COMPLETADA · ${activeProof.orderCode}`,
      description: `Transacción verificada y entregada en **GAMERECHARGES Bolivia**.`,
      color: 0x00ff88,
      fields: [
        {
          name: '👤 Cliente Verificado',
          value: `**${activeProof.maskedNick}**`,
          inline: true,
        },
        {
          name: '🎮 Juego / Servicio',
          value: String(activeProof.gameName),
          inline: true,
        },
        {
          name: '📦 Paquete Entregado',
          value: String(activeProof.packageName),
          inline: true,
        },
        {
          name: '💳 Modalidad de Compra',
          value: activeProof.modalityLabel,
          inline: true,
        },
        {
          name: '🎯 Destino / Código',
          value: `\`${activeProof.maskedTarget}\``,
          inline: true,
        },
        {
          name: '💰 Monto / Créditos (Bs)',
          value: `**${Number(activeProof.amountBs || 0).toFixed(2)} Bs**`,
          inline: true,
        },
        {
          name: '💎 Recompensa Fidelidad',
          value: `+${Number(activeProof.gpEarnedTotal || 0).toLocaleString('es-BO')} GP`,
          inline: true,
        },
        {
          name: '🔐 Firma Digital Proof',
          value: `\`${activeProof.verificationSignature}\``,
          inline: true,
        },
      ],
      timestamp: activeProof.deliveredAt || new Date().toISOString(),
      footer: {
        text: `GAMERECHARGES Bolivia · Proof Oficial Verificado · WhatsApp +${supportClean}`,
      },
    };

    const payload = {
      username: 'GAMERECHARGES · Proofs Verificados',
      content: order?.isTestProof
        ? `✅ **Prueba de Webhook de Proofs (Canal Compras):** Así se publican las compras reales completadas en Discord.`
        : `🔥 **¡COMPRA REAL VERIFICADA!** Pedido **${activeProof.orderCode}** (**${activeProof.gameName} - ${activeProof.packageName}**) entregado con éxito en **GAMERECHARGES**.`,
      embeds: [embedObj],
    };

    return await postDiscordWebhookPayload(targetUrl, payload, embedObj, attachment);
  } catch (err) {
    console.error('[DISCORD PROOF WEBHOOK ERROR]:', err.message);
    return false;
  }
}

/**
 * Envía una Captura Real de Chat Guardada (#referencias-chat) al Webhook de Compras / Proofs de Discord.
 */
async function sendDiscordChatReferenceProofEmbed(chatRef, configOrUrl) {
  if (!chatRef) return false;

  const isConfigObj = configOrUrl && typeof configOrUrl === 'object';
  const targetUrl =
    (isConfigObj
      ? configOrUrl.discordProofWebhookUrl || DEFAULT_DISCORD_PROOF_WEBHOOK_URL
      : configOrUrl) ||
    process.env.DISCORD_PROOF_WEBHOOK_URL ||
    DEFAULT_DISCORD_PROOF_WEBHOOK_URL;
  const supportWhatsapp =
    (isConfigObj ? configOrUrl.whatsappNumber : null) ||
    process.env.WHATSAPP_NUMBER ||
    DEFAULT_WHATSAPP_NUMBER;

  if (!targetUrl || !String(targetUrl).trim().startsWith('http')) {
    return false;
  }

  try {
    const supportClean = cleanPhoneNumber(supportWhatsapp, DEFAULT_WHATSAPP_NUMBER);
    const attachment = resolveWebhookImageAttachment(chatRef.imageUrl, 'proof-chat');

    const embedObj = {
      title: `💬 PROOF DE ENTREGA EN CHAT · ${chatRef.productName || 'Producto Entregado'}`,
      description: chatRef.caption
        ? `*"${chatRef.caption}"*`
        : `Confirmación real de entrega subida en **GAMERECHARGES Bolivia**.`,
      color: 0x00ff88,
      fields: [
        {
          name: '👤 Cliente',
          value: `**${chatRef.clientNick || 'Cliente Verificado'}**`,
          inline: true,
        },
        {
          name: '📦 Producto Entregado',
          value: `**${chatRef.productName || '-'}**`,
          inline: true,
        },
        {
          name: '📲 Canal de Confirmación',
          value: chatRef.channel === 'Discord' ? '👾 Discord' : '📲 WhatsApp',
          inline: true,
        },
      ],
      timestamp: chatRef.createdAt || new Date().toISOString(),
      footer: {
        text: `GAMERECHARGES Bolivia · Referencia Real Verificada · WhatsApp +${supportClean}`,
      },
    };

    const payload = {
      username: 'GAMERECHARGES · Proofs Verificados',
      content: `📸 **¡NUEVA REFERENCIA DE COMPRA VERIFICADA!** Entrega de **${chatRef.productName || 'Producto'}** confirmada por **${chatRef.clientNick || 'Cliente'}**.`,
      embeds: [embedObj],
    };

    return await postDiscordWebhookPayload(targetUrl, payload, embedObj, attachment);
  } catch (err) {
    console.error('[DISCORD CHAT REF PROOF WEBHOOK ERROR]:', err.message);
    return false;
  }
}

/**
 * Envía una alerta al Webhook de Pedidos de Discord avisando 4 días antes (o cuando el admin lo solicite)
 * que a "Persona Tal" se le vence el "Producto Tal" (ej. Spotify) en la fecha indicada (ej. 4/12/2026).
 * @param {Object} renewalItem - Registro de vencimiento ({ customerName, whatsapp, productName, accountDetails, billingCycle, paymentStatus, expiresAtDisplay, daysLeft })
 * @param {Object|string} configOrUrl - Objeto settings ({ discordWebhookUrl, whatsappNumber }) o string con la URL
 */
async function sendDiscordExpirationAlertEmbed(renewalItem, configOrUrl) {
  if (!renewalItem) return false;

  const isConfigObj = configOrUrl && typeof configOrUrl === 'object';
  const targetUrl =
    (isConfigObj ? configOrUrl.discordWebhookUrl : configOrUrl) ||
    process.env.DISCORD_WEBHOOK_URL ||
    DEFAULT_DISCORD_WEBHOOK_URL;
  const supportWhatsapp =
    (isConfigObj ? configOrUrl.whatsappNumber : null) ||
    process.env.WHATSAPP_NUMBER ||
    DEFAULT_WHATSAPP_NUMBER;

  if (!targetUrl || !String(targetUrl).trim().startsWith('http')) {
    return false;
  }

  try {
    const customerName = String(renewalItem.customerName || renewalItem.userNick || 'Cliente').trim();
    const productName = String(renewalItem.productName || renewalItem.gameName || 'Suscripción').trim();
    const expiresAtFormatted = String(renewalItem.expiresAtDisplay || '-').trim();
    const daysLeft = typeof renewalItem.daysLeft === 'number' ? renewalItem.daysLeft : 4;

    const cycleMap = {
      mensual: 'Mensual (1 Mes)',
      anual: 'Anual (1 Año)',
      dos_anos: 'Por 2 Años (24 Meses)',
    };
    const cycleLabel = cycleMap[renewalItem.billingCycle] || renewalItem.cycleLabel || 'Mensual (1 Mes)';
    const paymentLabel =
      renewalItem.paymentStatus === 'pendiente'
        ? '⏳ Aún falta pagar'
        : '✅ Ya se hizo el pago';

    const clientClean = renewalItem.whatsapp ? cleanPhoneNumber(renewalItem.whatsapp, '') : '';
    const supportClean = cleanPhoneNumber(supportWhatsapp, DEFAULT_WHATSAPP_NUMBER);

    let clientWaField = 'No especificado';
    if (clientClean) {
      const waMsg = encodeDiscordSafeUrlText(
        `Hola ${customerName}, te escribe Jhoel de GAMERECHARGES. Te aviso que tu ${productName} (${cycleLabel}) vence el ${expiresAtFormatted}. Avísame si deseas renovarlo para mantener tu cuenta activa.`
      );
      const waUrl = `https://wa.me/${clientClean}?text=${waMsg}`;
      clientWaField = `[📲 +${clientClean} (Notificar a ${customerName})](${waUrl})`;
    }

    const payload = {
      username: 'GAMERECHARGES · Aviso de Vencimientos',
      content: `🔔 **AVISO DE VENCIMIENTO (${
        daysLeft <= 0 ? 'VENCE HOY / VENCIDO' : `${daysLeft} DÍAS ANTES`
      }):** A **${customerName}** se le vence el producto **${productName}** el **${expiresAtFormatted}** (${cycleLabel} · ${paymentLabel}). ¡Notifícale al cliente por WhatsApp!`,
      embeds: [
        {
          title: `⏰ Vencimiento Próximo · ${productName}`,
          description: `A **${customerName}** se le vence el producto **${productName}** el **${expiresAtFormatted}**.`,
          color: daysLeft <= 0 ? 0xef4444 : 0xf59e0b,
          fields: [
            { name: '👤 Persona / Cliente', value: `**${customerName}**`, inline: true },
            { name: '📦 Producto', value: `**${productName}**`, inline: true },
            { name: '📅 Fecha que Vence', value: `**${expiresAtFormatted}**`, inline: true },
            { name: '🔄 Duración / Ciclo', value: cycleLabel, inline: true },
            { name: '💰 Estado del Pago', value: paymentLabel, inline: true },
            {
              name: '⏳ Tiempo Restante',
              value: daysLeft < 0 ? `Venció hace ${Math.abs(daysLeft)} día(s)` : `Faltan **${daysLeft} día(s)**`,
              inline: true,
            },
            ...(renewalItem.accountDetails
              ? [{ name: '🔐 Cuenta / Perfil', value: `\`${String(renewalItem.accountDetails)}\``, inline: false }]
              : []),
            { name: '📲 Contacto Directo WhatsApp', value: clientWaField, inline: false },
          ],
          timestamp: new Date().toISOString(),
          footer: {
            text: `GAMERECHARGES Bolivia · Control de Vencimientos · Caja +${supportClean}`,
          },
        },
      ],
    };

    const res = await fetch(String(targetUrl).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (err) {
    console.error('[DISCORD EXPIRATION ALERT ERROR]:', err.message);
    return false;
  }
}

module.exports = {
  sendDiscordOrderEmbed,
  sendDiscordProofEmbed,
  sendDiscordChatReferenceProofEmbed,
  sendDiscordExpirationAlertEmbed,
  buildOrderWhatsAppLinks,
  cleanPhoneNumber,
  DEFAULT_DISCORD_WEBHOOK_URL,
  DEFAULT_DISCORD_PROOF_WEBHOOK_URL,
  DEFAULT_WHATSAPP_NUMBER,
};

