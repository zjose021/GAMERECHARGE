/**
 * Controlador del Asistente IA de Soporte (/controllers/aiSupportController.js)
 * - Utiliza @google/genai en el servidor con el modelo 'gemini-3.8-flash'.
 * - Conoce en tiempo real el catálogo de juegos, precios en Bs/Créditos, reglas de GamerPoints,
 *   estado de servidores y pedidos #GR-XXXX desde database.json.
 * - Si el usuario tiene una duda que la IA no puede resolver o requiere intervención humana,
 *   activa needsWhatsappEscalation = true y genera el enlace directo al WhatsApp Oficial (+591 74652185).
 */

const { GoogleGenAI, Type } = require('@google/genai');
const { readDB } = require('../models/db');
const { cleanPhoneNumber, DEFAULT_WHATSAPP_NUMBER } = require('../models/discord');

function getGenAIClient() {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Construye el contexto en vivo de la plataforma desde database.json
 */
function buildCatalogContext(db, matchedOrder) {
  const gamesSummary = (db.products || [])
    .map((g) => {
      const pkgs = (g.packages || [])
        .map((p) => `${p.name}${p.bonus ? ' (' + p.bonus + ')' : ''}: ${Number(p.priceBs).toFixed(2)} Bs`)
        .join(' | ');
      return `- ${g.name} [Estado: ${g.status === 'operativo' ? 'Operativo 🟢' : 'En Mantenimiento 🟡'}] (${g.currencyName}): ${pkgs}`;
    })
    .join('\n');

  let orderContext = 'El usuario no mencionó ningún código #GR-XXXX específico.';
  if (matchedOrder) {
    orderContext = `Pedido consultado ${matchedOrder.code}: Juego/Servicio="${matchedOrder.gameName}", Paquete="${matchedOrder.packageName}", Monto=${Number(
      matchedOrder.amountBs || 0
    ).toFixed(2)} Bs, Estado="${
      matchedOrder.status === 'entregado' ? 'Entregado 🟢' : 'En Proceso 🟡'
    }", Modalidad="${
      matchedOrder.modality === 'gift'
        ? 'Código de Regalo'
        : matchedOrder.modality === 'wallet_topup'
        ? 'Recarga de Billetera de Créditos'
        : 'Recarga directa a cuenta'
    }".`;
  }

  return `
ESTADO ACTUAL DE LA TIENDA GAMERECHARGES (BOLIVIA):
- Estado del Administrador: ${
    db.settings && db.settings.adminOnline
      ? '🟢 Admin En Línea (Entregas rápidas de 1 a 10 minutos)'
      : '🔴 Admin Fuera de Servicio (Los pedidos quedan registrados y se entregan apenas se conecte)'
  }
- WhatsApp Oficial de Soporte: +${cleanPhoneNumber(
    db.settings && db.settings.whatsappNumber,
    DEFAULT_WHATSAPP_NUMBER
  )}

REGLAS OFICIALES DE MONEDAS Y ECONOMÍA:
1. Créditos (Saldo en Bs): 1 Crédito = 1 Bs. Es el dinero en la billetera del usuario para comprar paquetes directamente. Se pueden comprar Créditos en el apartado "/creditos" ("💳 Comprar Créditos") desde 5 Bs en adelante pagando por QR / Yape.
2. GamerPoints (GP): Puntos de fidelidad acumulables.
   - Por cada 4 Bs gastados el usuario gana +10 GP ((Precio_Bs / 4) * 10).
   - Canje de descuento: 1,000 GP = 1 Bs de descuento en el carrito.
   - Meta Rango VIP: 30,000 GP (mantenimiento mensual de 5,000 GP).
3. GamerWheel (Ruleta Diaria en "/ruleta"): 1 giro gratis por día para usuarios registrados. Otorga exclusivamente GamerPoints entre +10 GP y +1,500 GP.
4. Rachas:
   - Racha Diaria de Ingreso: Día 1 = 0 GP | Día 2 = +5 GP | Día 3 = +6 GP | Día N = +(N+3) GP.
   - Racha de Recargas: #1 = +1,000 GP | #2 = +300 GP | #3 = +350 GP (+50 GP por recarga hasta tope de +1,200 GP).
5. Modalidades de Compra en cada juego:
   - Modalidad A (👤 Recargar a mi cuenta): Requiere ID de Jugador. Si paga con Créditos (Bs) y el monto es <= 1,000 Bs, se procesa al instante.
   - Modalidad B (🎁 Generar Código para un amigo): Genera un código de regalo de 8 letras (ej. GMRXFTPL) una vez que el Admin aprueba el pago, canjeable en la portada ("🎟️ Canjear Código").
6. Filtro Anti-Fraude: Pedidos mayores a 1,000 Bs requieren revisión manual obligatoria del Admin.

CATÁLOGO Y PRECIOS ACTUALES EN BOLIVIANOS (BS):
${gamesSummary}

PEDIDO DETECTADO EN EL MENSAJE:
${orderContext}
`.trim();
}

/**
 * Respuesta inteligente de respaldo en caso de que la llamada a la IA falle o la consulta sea desconocida
 */
function buildFallbackResponse(userMessage, db, matchedOrder, supportClean) {
  const q = String(userMessage || '').toLowerCase();

  if (matchedOrder) {
    const waText = encodeURIComponent(
      `Hola GAMERECHARGES, tengo una consulta sobre mi pedido ${matchedOrder.code} (${matchedOrder.gameName} - ${matchedOrder.packageName}).`
    );
    return {
      reply: `Encontré tu pedido ${matchedOrder.code} (${matchedOrder.gameName} - ${matchedOrder.packageName}) por ${Number(
        matchedOrder.amountBs || 0
      ).toFixed(2)} Bs. Su estado actual es: ${
        matchedOrder.status === 'entregado' ? 'Entregado 🟢' : 'En Proceso 🟡'
      }. Si necesitas revisión del pago o asistencia directa del Administrador, escríbenos por WhatsApp.`,
      needsWhatsappEscalation: matchedOrder.status !== 'entregado',
      whatsappUrl: `https://wa.me/${supportClean}?text=${waText}`,
    };
  }

  if (q.includes('credito') || q.includes('crédito') || q.includes('saldo') || q.includes('billetera') || q.includes('yape') || q.includes('qr')) {
    const waText = encodeURIComponent(
      `Hola GAMERECHARGES, quiero comprar Créditos (Bs) por QR/Yape. Mi consulta es: ${userMessage}`
    );
    return {
      reply:
        'Para comprar Créditos (1 Crédito = 1 Bs), entra al botón "💳 Comprar Créditos" en la barra superior (/creditos), elige el monto en Bs, realiza tu pago por QR o Yape y envía tu comprobante. En cuanto el Admin lo apruebe, se acreditarán tus Créditos (Bs) y tus GamerPoints automáticamente.',
      needsWhatsappEscalation: false,
      whatsappUrl: `https://wa.me/${supportClean}?text=${waText}`,
    };
  }

  const defaultWaText = encodeURIComponent(
    `Hola GAMERECHARGES, necesito ayuda de soporte con la siguiente consulta: ${userMessage}`
  );
  return {
    reply:
      'No tengo la información exacta para resolver esta consulta automáticamente, pero nuestro equipo de soporte te atenderá de inmediato por WhatsApp. Haz clic en el botón de abajo para enviarnos tu duda directamente.',
    needsWhatsappEscalation: true,
    whatsappUrl: `https://wa.me/${supportClean}?text=${defaultWaText}`,
  };
}

/**
 * Endpoint POST /api/support-ai
 */
async function askSupportAi(req, res) {
  try {
    const userMessage =
      req.body && req.body.message ? String(req.body.message).trim().slice(0, 600) : '';
    const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-6) : [];

    if (!userMessage) {
      return res.status(400).json({
        ok: false,
        message: 'Escribe tu consulta para que el Asistente IA pueda ayudarte.',
      });
    }

    const db = await readDB();
    const supportClean = cleanPhoneNumber(
      db.settings && db.settings.whatsappNumber,
      DEFAULT_WHATSAPP_NUMBER
    );

    // Detectar si el usuario escribió un código #GR-XXXX en su pregunta
    let matchedOrder = null;
    const codeMatch = userMessage.match(/#?GR-[A-Z0-9]+/i);
    if (codeMatch) {
      const normalized = `#${codeMatch[0].replace(/^#/, '').toUpperCase()}`;
      matchedOrder =
        (db.orders || []).find((o) => String(o.code || '').toUpperCase() === normalized) || null;
    }

    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
      const fb = buildFallbackResponse(userMessage, db, matchedOrder, supportClean);
      return res.status(200).json({
        ok: true,
        ...fb,
        supportWhatsapp: supportClean,
      });
    }

    const ai = getGenAIClient();
    const catalogContext = buildCatalogContext(db, matchedOrder);

    const conversationTranscript = history
      .map((m) => `${m.role === 'user' ? 'Cliente' : 'Asistente'}: ${String(m.text || '').slice(0, 300)}`)
      .join('\n');

    const systemInstruction = `
Eres el Asistente Oficial de IA de GAMERECHARGES (plataforma e-commerce de recargas de videojuegos en Bolivia).
Tu objetivo es responder dudas de los jugadores en español de forma clara, breve (máximo 3-4 oraciones) y amigable.

REGLAS ESTRICTAS:
1. Usa ÚNICAMENTE la información real del catálogo, precios en Bs, Créditos (1 Crédito = 1 Bs), GamerPoints (GP), Ruleta Diaria (/ruleta) y estados de pedidos proporcionados en el contexto. NUNCA inventes juegos ni precios que no estén en la lista.
2. Si el usuario pregunta algo que NO está en el contexto, si reporta un problema con un pago/comprobante QR/Yape, si pide reembolso, si quiere hablar con un humano o si NO estás 100% seguro de la respuesta:
   - Indica amablemente que para ese caso lo derivarás directamente con el Administrador en el Soporte Oficial de WhatsApp (+${supportClean}).
   - Marca obligatoriamente "needsWhatsappEscalation": true.
3. Si puedes responder la duda con exactitud usando el contexto (por ejemplo precios de paquetes, cómo funcionan los Créditos vs GamerPoints, cómo girar la ruleta o cómo canjear un código), responde claramente y marca "needsWhatsappEscalation": false.
4. Siempre genera en "whatsappPrefillText" un mensaje corto en primera persona que el cliente pueda enviar al WhatsApp de soporte si desea atención humana (ej. "Hola GAMERECHARGES, tengo una consulta sobre...").

${catalogContext}
`.trim();

    const promptText = conversationTranscript
      ? `Historial reciente:\n${conversationTranscript}\n\nNueva consulta del cliente: ${userMessage}`
      : `Consulta del cliente: ${userMessage}`;

    const supportGenPayload = {
      contents: promptText,
      config: {
        systemInstruction,
        temperature: 0.3,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Respuesta clara y breve en español para el cliente de GAMERECHARGES.',
            },
            needsWhatsappEscalation: {
              type: Type.BOOLEAN,
              description:
                'true si no sabes la respuesta con certeza, si no está en el catálogo o si requiere atención humana del Admin por WhatsApp.',
            },
            whatsappPrefillText: {
              type: Type.STRING,
              description:
                'Texto prellenado en primera persona para enviar al WhatsApp de soporte oficial.',
            },
          },
          required: ['reply', 'needsWhatsappEscalation', 'whatsappPrefillText'],
        },
      },
    };

    const candidateModels = [
      'gemini-4-argon',
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-flash-latest',
    ];
    if (!global.__grModelCooldowns) {
      global.__grModelCooldowns = {};
    }

    let response = null;
    for (const modelName of candidateModels) {
      if (Date.now() < (global.__grModelCooldowns[modelName] || 0)) {
        continue;
      }
      try {
        response = await ai.models.generateContent({
          model: modelName,
          ...supportGenPayload,
        });
        break;
      } catch (err) {
        global.__grModelCooldowns[modelName] = Date.now() + 90 * 1000;
      }
    }

    if (!response) {
      response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        ...supportGenPayload,
      });
    }

    const rawText = response.text ? response.text.trim() : '';
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = {
        reply:
          rawText ||
          'Si necesitas ayuda personalizada con tu recarga, contáctanos directamente en nuestro WhatsApp oficial.',
        needsWhatsappEscalation: true,
        whatsappPrefillText: `Hola GAMERECHARGES, necesito ayuda con: ${userMessage}`,
      };
    }

    const prefill = encodeURIComponent(
      parsed.whatsappPrefillText || `Hola GAMERECHARGES, tengo una consulta: ${userMessage}`
    );

    return res.status(200).json({
      ok: true,
      reply: parsed.reply,
      needsWhatsappEscalation: Boolean(parsed.needsWhatsappEscalation),
      whatsappUrl: `https://wa.me/${supportClean}?text=${prefill}`,
      supportWhatsapp: supportClean,
    });
  } catch (error) {
    console.error('[AI SUPPORT ERROR]:', error.message);
    try {
      const db = await readDB();
      const supportClean = cleanPhoneNumber(
        db.settings && db.settings.whatsappNumber,
        DEFAULT_WHATSAPP_NUMBER
      );
      const userMessage = req.body && req.body.message ? String(req.body.message).trim() : '';
      const fb = buildFallbackResponse(userMessage, db, null, supportClean);
      return res.status(200).json({
        ok: true,
        ...fb,
        supportWhatsapp: supportClean,
      });
    } catch {
      return res.status(200).json({
        ok: true,
        reply:
          'En este momento no pude procesar tu consulta automáticamente. Por favor haz clic abajo para hablar directamente con nuestro Soporte Oficial por WhatsApp.',
        needsWhatsappEscalation: true,
        whatsappUrl: `https://wa.me/${DEFAULT_WHATSAPP_NUMBER}?text=${encodeURIComponent(
          'Hola GAMERECHARGES, necesito ayuda de soporte.'
        )}`,
        supportWhatsapp: DEFAULT_WHATSAPP_NUMBER,
      });
    }
  }
}

module.exports = {
  askSupportAi,
};
