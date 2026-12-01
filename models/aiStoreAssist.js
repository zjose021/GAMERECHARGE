/**
 * Asistentes IA del Servidor para GAMERECHARGES Bolivia (/models/aiStoreAssist.js)
 * - Utiliza el SDK oficial @google/genai en el servidor con el modelo 'gemini-4-hydrogen'.
 * - Sigue la guía anti-ai-web-craft: español boliviano directo, sin frases de relleno ni exceso de emojis.
 * - Propaga errores reales de API al cliente sin inventar respuestas falsas.
 */

const { GoogleGenAI, Type, ThinkingLevel } = require('@google/genai');

const AI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildApiErrorResult(error) {
  const rawMessage = error && error.message ? String(error.message) : 'Error al conectar con Gemini.';
  const status = Number(error && (error.status || error.code)) || 502;
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(rawMessage)) {
    return {
      ok: false,
      status: 403,
      error: 'La clave de Gemini no tiene permiso o es inválida. Verifica la clave en Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
    return {
      ok: false,
      status: 429,
      error: 'Se alcanzó el límite temporal de consultas IA. Intenta de nuevo en unos segundos.',
    };
  }
  return {
    ok: false,
    status: status >= 400 && status < 600 ? status : 502,
    error: 'No se pudo completar la consulta con Gemini en este momento. Intenta nuevamente.',
  };
}

/**
 * IA #1 — Recomendador de Presupuesto en la tienda (POST /api/ia/recomendar)
 * Devuelve 2 o 3 opciones reales del catálogo ajustadas al presupuesto y gusto del cliente.
 */
async function recommendProductsWithAI({ query, budgetBs = 0, products = [] }) {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      status: 503,
      error: 'El recomendador IA no tiene una clave GEMINI_API_KEY configurada en el servidor.',
    };
  }

  const cleanQuery = String(query || '').trim().slice(0, 260);
  const cleanBudget = Math.max(0, Number(budgetBs) || 0);
  if (!cleanQuery && cleanBudget <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'Escribe qué buscas o cuánto quieres gastar en Bs.',
    };
  }

  // Compactar el catálogo real para pasarle precios verificados en Bs
  const catalogSummary = (Array.isArray(products) ? products : [])
    .filter((p) => p && p.slug && Array.isArray(p.packages) && p.packages.length > 0)
    .map((p) => {
      const pkgs = p.packages
        .filter((k) => k && Number(k.priceBs) > 0)
        .sort((a, b) => Number(a.priceBs) - Number(b.priceBs))
        .slice(0, 6)
        .map((k) => `${k.name} (${Number(k.priceBs).toFixed(2)} Bs)`);
      return {
        slug: p.slug,
        name: p.name,
        section: p.section || 'games',
        stock: typeof p.stockCount === 'number' ? p.stockCount : null,
        packages: pkgs,
      };
    });

  const validSlugMap = new Map(
    (Array.isArray(products) ? products : [])
      .filter((p) => p && p.slug)
      .map((p) => [p.slug, p])
  );

  try {
    const prompt = [
      `Solicitud del cliente: "${cleanQuery || 'Busco buenas opciones según mi presupuesto'}"`,
      cleanBudget > 0 ? `Presupuesto aproximado: ${cleanBudget} Bs.` : 'Sin límite fijo de presupuesto.',
      `Catálogo real disponible (elige SOLO slugs y paquetes que existan aquí):`,
      JSON.stringify(catalogSummary),
    ].join('\n');

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'Eres vendedor real de GAMERECHARGES Bolivia (recargas gamer, streaming 4K y licencias en Bolivianos). Responde directo, claro y natural en español boliviano. PROHIBIDO usar emojis excesivos, frases exageradas tipo "eleva tu experiencia" o "ecosistema", o inventar precios/productos que no estén en el catálogo JSON. Elige entre 2 y 3 opciones reales que encajen con lo que pide el cliente y su presupuesto en Bs.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Respuesta breve y directa en 1 frase sin emojis ni relleno.',
            },
            picks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slug: { type: Type.STRING, description: 'Slug exacto del producto del catálogo.' },
                  productName: { type: Type.STRING },
                  packageName: { type: Type.STRING, description: 'Nombre exacto del paquete recomendado.' },
                  priceBs: { type: Type.NUMBER, description: 'Precio exacto en Bs.' },
                  reason: { type: Type.STRING, description: 'Motivo práctico en máximo 14 palabras.' },
                },
                required: ['slug', 'productName', 'packageName', 'priceBs', 'reason'],
              },
            },
          },
          required: ['summary', 'picks'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    const picks = (Array.isArray(parsed.picks) ? parsed.picks : [])
      .filter((item) => item && validSlugMap.has(item.slug))
      .slice(0, 3)
      .map((item) => {
        const realProd = validSlugMap.get(item.slug);
        return {
          slug: realProd.slug,
          productName: realProd.name,
          image: realProd.image || '',
          packageName: String(item.packageName || '').slice(0, 90),
          priceBs: Number(item.priceBs || 0),
          reason: String(item.reason || '').slice(0, 140),
          url: `/juego/${encodeURIComponent(realProd.slug)}`,
        };
      });

    return {
      ok: true,
      summary: String(parsed.summary || 'Estas opciones encajan con lo que buscas.').slice(0, 220),
      picks,
    };
  } catch (error) {
    console.error('[AI recommendProductsWithAI ERROR]:', error);
    return buildApiErrorResult(error);
  }
}

/**
 * IA #2 — Redactor IA de Mensajes WhatsApp para Admin (POST /api/admin/ia/redactar-whatsapp)
 * Redacta mensajes listos para copiar o enviar por WhatsApp (renovación, promo, stock o soporte).
 */
async function draftWhatsappMessageWithAI({
  purpose = 'renovacion',
  clientName = '',
  serviceName = '',
  packageName = '',
  expiresDate = '',
  amountBs = '',
  customContext = '',
  cashierName = 'Jhoel',
}) {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      status: 503,
      error: 'El redactor IA no tiene una clave GEMINI_API_KEY configurada en el servidor.',
    };
  }

  const purposeMap = {
    renovacion: 'Recordatorio amable de renovación de cuenta streaming o software antes de vencer.',
    promo: 'Mensaje corto de promoción para enviar por WhatsApp o estados a clientes frecuentes.',
    stock: 'Aviso corto de que ya volvió el stock de un servicio o recarga.',
    soporte: 'Respuesta clara y tranquila de soporte o garantía a un cliente.',
  };

  const goalText = purposeMap[purpose] || purposeMap.renovacion;

  try {
    const prompt = [
      `Objetivo: ${goalText}`,
      `Nombre del cajero/tienda: ${cashierName} de GAMERECHARGES Bolivia`,
      clientName ? `Cliente: ${clientName}` : '',
      serviceName ? `Servicio/Producto: ${serviceName}` : '',
      packageName ? `Plan: ${packageName}` : '',
      expiresDate ? `Fecha de vencimiento: ${expiresDate}` : '',
      amountBs ? `Precio en Bs: ${amountBs}` : '',
      customContext ? `Detalles extra: ${customContext}` : '',
      'Redacta un único mensaje de WhatsApp listo para enviar (máximo 45 palabras).',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'Redacta mensajes de WhatsApp como el dueño real de una tienda digital en Bolivia (GAMERECHARGES). Sé directo, amable y concreto. Reglas estrictas: máximo 1 emoji en todo el mensaje (o ninguno), cero frases corporativas o de IA ("eleva tu experiencia", "ecosistema", "sin precedentes"), sin rayas largas (—) ni listas con viñetas. Entrega solo el texto final listo para copiar y pegar.',
      },
    });

    const message = String(response.text || '').trim().replace(/^["']|["']$/g, '').slice(0, 500);
    if (!message) {
      return {
        ok: false,
        status: 502,
        error: 'Gemini no devolvió texto para el mensaje. Intenta de nuevo.',
      };
    }

    return { ok: true, message };
  } catch (error) {
    console.error('[AI draftWhatsappMessageWithAI ERROR]:', error);
    return buildApiErrorResult(error);
  }
}

/**
 * IA #3 — Analista IA del Día en Admin (POST /api/admin/ia/resumen-dia)
 * Analiza la meta del día, pedidos pendientes, renovaciones próximas y stock bajo.
 */
async function analyzeDailyOperationsWithAI({
  goalProgress,
  waitQueue,
  radarSummary,
  lowStockProducts = [],
  topProducts = [],
}) {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      status: 503,
      error: 'El analista IA no tiene una clave GEMINI_API_KEY configurada en el servidor.',
    };
  }

  try {
    const snapshot = {
      metaHoyBs: goalProgress ? goalProgress.goalBs : 500,
      vendidoHoyBs: goalProgress ? goalProgress.todayRevenueBs : 0,
      pedidosEntregadosHoy: goalProgress ? goalProgress.todayOrdersCount : 0,
      faltaParaMetaBs: goalProgress ? goalProgress.remainingBs : 0,
      pedidosPendientesEnCola: waitQueue ? waitQueue.pendingCount : 0,
      pedidosAtrasadosMas5Min: waitQueue ? waitQueue.overdueCount : 0,
      renovacionesVencenEn3Dias: radarSummary ? radarSummary.dueIn3DaysCount : 0,
      renovacionesRecienVencidas: radarSummary ? radarSummary.expiredRecentlyCount : 0,
      ingresoRecuperableRenovacionesBs: radarSummary ? radarSummary.potentialRenewalRevenueBs : 0,
      productosBajoStock: lowStockProducts.slice(0, 6),
      masVendidos: topProducts.slice(0, 5),
    };

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: `Analiza el estado real de caja de hoy y dame un resumen accionable:\n${JSON.stringify(snapshot)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'Eres asesor operativo de GAMERECHARGES Bolivia. Hablas directo al dueño (Jhoel) con números exactos en Bs. Cero emojis, cero frases vacías, cero rayas largas (—). Da recomendaciones concretas que pueda ejecutar en 5 minutos.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING, description: 'Diagnóstico del día en 1 frase corta con cifras reales en Bs.' },
            topWin: { type: Type.STRING, description: 'Qué va bien hoy (1 frase concreta).' },
            urgentAction: { type: Type.STRING, description: 'Acción inmediata prioritaria en caja o stock (1 frase).' },
            promoIdea: { type: Type.STRING, description: 'Una jugada específica de WhatsApp o cupón para cerrar la meta de hoy.' },
          },
          required: ['headline', 'topWin', 'urgentAction', 'promoIdea'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return {
      ok: true,
      briefing: {
        headline: String(parsed.headline || '').slice(0, 200),
        topWin: String(parsed.topWin || '').slice(0, 200),
        urgentAction: String(parsed.urgentAction || '').slice(0, 220),
        promoIdea: String(parsed.promoIdea || '').slice(0, 240),
      },
    };
  } catch (error) {
    console.error('[AI analyzeDailyOperationsWithAI ERROR]:', error);
    return buildApiErrorResult(error);
  }
}

module.exports = {
  AI_MODEL,
  recommendProductsWithAI,
  draftWhatsappMessageWithAI,
  analyzeDailyOperationsWithAI,
};
