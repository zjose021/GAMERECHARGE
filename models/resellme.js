/**
 * Integración con Proveedor #1 ResellMe (resellme.xyz)
 * (/models/resellme.js)
 *
 * Base URL: https://resellme.xyz/api/reseller/v1
 * Soporta consulta en tiempo real de saldo, catálogo con stock mayorista,
 * conversión de monedas (EUR -> USD -> Bs) y creación de pedidos.
 */

const https = require('https');

const DEFAULT_API_KEY =
  process.env.RESELLME_API_KEY ||
  'sk_live_73825687bc3e4e4e4701509dc5087f2716869b26641b8bf7';

const BASE_HOST = 'resellme.xyz';
const BASE_PATH = '/api/reseller/v1';

/**
 * Realiza una petición HTTPS a la API de ResellMe
 */
function requestResellMe(method, endpoint, body = null, customKey = null) {
  return new Promise((resolve, reject) => {
    const apiKey = customKey || DEFAULT_API_KEY;
    const postData = body ? JSON.stringify(body) : null;

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'User-Agent': 'Gamerecharges-Store/1.0',
    };

    if (postData) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = https.request(
      {
        hostname: BASE_HOST,
        path: `${BASE_PATH}${endpoint}`,
        method,
        headers,
        timeout: 10000,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            const parsed = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({ ok: true, status: res.statusCode, data: parsed });
            } else {
              resolve({
                ok: false,
                status: res.statusCode,
                error: parsed.message || parsed.error || `HTTP ${res.statusCode}`,
                data: parsed,
              });
            }
          } catch (e) {
            resolve({
              ok: false,
              status: res.statusCode,
              error: 'Respuesta inválida del servidor ResellMe',
              raw,
            });
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'Tiempo de espera agotado con ResellMe (timeout 10s)' });
    });

    req.on('error', (err) => {
      resolve({ ok: false, error: err.message || 'Error de red con ResellMe' });
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

/**
 * Consulta el saldo actual y estado del tier en ResellMe
 */
async function getResellMeBalance(customKey = null) {
  const res = await requestResellMe('GET', '/balance', null, customKey);
  if (!res.ok) {
    return {
      connected: false,
      error: res.error,
      balanceEur: 0,
      email: null,
      tier: null,
    };
  }
  return {
    connected: true,
    email: res.data.email || 'zjosejhoel@gmail.com',
    balanceEur: Number(res.data.balance || 0),
    currency: res.data.currency || 'EUR',
    tier: res.data.tier || {},
    tiers: res.data.tiers || [],
  };
}

/**
 * Consulta el catálogo en vivo con precios y stock mayorista
 */
async function getResellMeProducts(customKey = null) {
  const res = await requestResellMe('GET', '/products', null, customKey);
  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      products: [],
    };
  }
  return {
    ok: true,
    currency: res.data.currency || 'EUR',
    count: res.data.count || (res.data.products ? res.data.products.length : 0),
    products: res.data.products || [],
  };
}

/**
 * Crea una orden mayorista en ResellMe y entrega las llaves/credenciales
 */
async function createResellMeOrder(items, customKey = null) {
  const res = await requestResellMe('POST', '/orders', { items }, customKey);
  return res;
}

/**
 * Lista el historial de órdenes en ResellMe
 */
async function getResellMeOrders(page = 1, customKey = null) {
  const res = await requestResellMe('GET', `/orders?page=${page}`, null, customKey);
  return res;
}

module.exports = {
  DEFAULT_API_KEY,
  getResellMeBalance,
  getResellMeProducts,
  createResellMeOrder,
  getResellMeOrders,
};
