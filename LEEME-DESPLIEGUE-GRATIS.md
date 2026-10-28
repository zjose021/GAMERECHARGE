# ⚡ GAMERECHARGES · Proyecto Completo + Base de Datos (`database.json`)

Este archivo `.zip` contiene **todo el código fuente**, las vistas EJS, los controladores, el motor de verificación de comprobantes QR con **Gemini Argon (`gemini-4-argon`)**, la sincronización en la nube con **Firebase Firestore** y tu base de datos completa actual (`database.json` y `database.backup.json`).

---

## 🚀 1. Cómo ejecutar el proyecto en tu PC (Local)

1. Instala **Node.js** (versión 18 o superior) desde [https://nodejs.org](https://nodejs.org).
2. Descomprime este archivo `.zip` en una carpeta.
3. Abre una terminal en esa carpeta y ejecuta:
   ```bash
   npm install
   ```
4. Crea un archivo `.env` (puedes copiar `.env.example`) con tus variables opcionales:
   ```env
   PORT=3000
   GEMINI_API_KEY=tu_api_key_gratis_de_aistudio
   DISCORD_WEBHOOK_URL=tu_webhook_de_discord_opcional
   ```
5. Inicia el servidor:
   ```bash
   npm start
   ```
6. Abre `http://localhost:3000` en tu navegador.

---

## 🌐 2. Cómo publicar la web GRATIS y SIN TARJETA DE CRÉDITO

Google Cloud Run solicita tarjeta de crédito/débito para activar la cuenta de facturación de GCP aunque uses la capa gratuita. Para publicar tu proyecto **sin tarjeta de crédito**:

### Opción A: Usar el enlace público directo de AI Studio (Inmediato y sin tarjeta)
- Tu aplicación ya tiene un enlace público activo en AI Studio que puedes compartir directamente:
  - **URL Pública:** `https://ais-pre-jx5jxit5isozmk6ynhnd66-295892918413.us-west2.run.app`

### Opción B: Publicar en Render.com (Plan Free Web Service - Sin tarjeta)
1. Crea una cuenta gratuita en [GitHub.com](https://github.com) y sube el contenido de este `.zip` a un repositorio.
2. Entra a [Render.com](https://render.com) e inicia sesión con tu cuenta de GitHub (**no pide tarjeta** para Web Services gratuitos).
3. Haz clic en **New +** → **Web Service** y selecciona tu repositorio.
4. Configura:
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
5. En la sección **Environment Variables**, agrega:
   - `GEMINI_API_KEY`: Tu clave gratuita obtenida en [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) (no pide tarjeta).
6. ¡Listo! Render te dará una URL pública `https://tu-tienda.onrender.com` conectada a tu base de datos `database.json` y a tu respaldo automático en **Firebase Spark Plan** (que tampoco pide tarjeta).
