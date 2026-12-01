---
name: anti-ai-web-craft
description: Guía y checklist anti-"AI slop" basada en Wikipedia:Signs of AI writing (WP:AISIGNS / WikiProject AI Cleanup), AI slop y Artificial intelligence content detection. Aplica reglas concretas de redacción, formato y diseño UI/UX para que la web de GAMERECHARGES Bolivia se vea y se lea como una marca real hecha por humanos, nunca como una plantilla generada por IA.
---

# Anti-AI Web Craft (Basado en Wikipedia `WP:AISIGNS`)

## 1. Por qué Wikipedia detecta si un trabajo fue hecho por IA

Según la guía comunitaria **`Wikipedia:Signs of AI writing`** (*WikiProject AI Cleanup*) y los artículos **`AI slop`** y **`Artificial intelligence content detection`**, los detectores automáticos suelen fallar (dan muchos falsos positivos). En cambio, los humanos detectan trabajo de IA al notar **grupos repetitivos de señales ("clusters")** en el texto, el formato y la estructura visual:

1. **Grandilocuencia / Importancia inflada (*Puffery*):** Palabras exageradas para cosas cotidianas (*"revolucionario"*, *"sin precedentes"*, *"un testimonio de excelencia"*, *"ecosistema integral"*, *"lleva tu experiencia al siguiente nivel"*).
2. **Regla de Tres mecánica (*Rule of Three*):** Agrupar casi todo en tríadas simétricas (*"Rápido, seguro y confiable"*, *"Calidad, velocidad y garantía"*, 3 tarjetas idénticas en cada sección).
3. **Paralelismo negativo cliché:** Frases dramáticas repetitivas tipo *"No es solo una recarga, es una experiencia..."* o *"No solo ahorras dinero, también ganas tranquilidad"*.
4. **Relleno superficial y ciclo de sinónimos:** Repetir la misma idea con palabras ligeramente distintas para "llenar espacio", sin dar datos concretos ni valor nuevo.
5. **Exceso de emojis en títulos, botones y listas:** Poner un emoji al inicio de cada título, cada etiqueta y cada botón (`🚀`, `🔥`, `✨`, `💎`, `⚡`) es una de las huellas visuales más obvias de contenido generado por chatbot.
6. **Abuso de negritas y rayas largas (`—`):** Usar `**Concepto:** explicación...` en todas las listas o meter rayas largas (`—`) donde una coma o un punto son más naturales.
7. **Tono de folleto robótico o cierre vacío:** Resúmenes que solo repiten lo que ya dice el título (*"En conclusión, ofrecemos la mejor solución para tus necesidades"*).
8. **Restos de asistente / plantilla genérica:** Textos neutros sin personalidad local, subtítulos redundantes debajo de cada encabezado y promesas genéricas sin pruebas reales.

---

## 2. Reglas de Copywriting Humano para GAMERECHARGES

### ✅ SÍ hacer
- **Escribe como una tienda boliviana real y directa:** Di el dato concreto. En vez de *"Disfruta de una experiencia de entretenimiento sin límites y con la máxima confianza"*, escribe: *"Cuenta lista en 5 minutos. Pagas por QR Simple en Bs y te llega al WhatsApp."*
- **Varía la longitud de las frases:** Combina frases cortas de 4–6 palabras con explicaciones claras cuando hace falta.
- **Usa detalles verificables:** Precios exactos en Bs, bancos reales (QR Simple, BNB, Banco Unión, Yape Bolivia, Binance Pay), tiempos reales de entrega y códigos de pedido reales (`#GR-XXXX`).
- **Títulos limpios y específicos:** Si el título ya se entiende solo, **no agregues un párrafo de relleno debajo**.

### ❌ NO hacer (Lista negra de frases "IA")
- Nunca usar frases de relleno corporativo/IA:
  - *"Eleva tu experiencia..."* / *"Lleva tu juego al siguiente nivel..."*
  - *"No es solo X, es Y..."*
  - *"Ecosistema"*, *"solución integral"*, *"sin precedentes"*, *"vanguardia"*, *"transformador"*, *"testimonio de"*, *"un antes y un después"*.
- Nunca encadenar tríadas publicitarias en cada bloque (*"Rápido, seguro y transparente"*).
- Nunca usar rayas largas (`—`) de forma repetitiva en copy de interfaz.
- Nunca escribir etiquetas estilo chatbot como *"¡Excelente elección!"*, *"Aquí tienes..."* o *"En resumen..."*.

---

## 3. Reglas de Diseño Visual Anti-"AI Slop" (UI/UX)

Cuando una web "parece hecha por IA", casi siempre es por **patrones visuales repetidos** más que por el código. Aplica estas reglas en cualquier vista nueva o rediseño:

1. **Reemplaza emojis decorativos por íconos SVG limpios:**
   - Máximo **0 o 1 emoji** en momentos muy humanos (ej. bandera 🇧🇴 o un mensaje casual de WhatsApp).
   - En navegación, pestañas, botones principales, tarjetas y métricas, usar **íconos SVG monocromáticos consistentes** (trazo uniforme de `1.5px–2px`), nunca una lluvia de emojis de colores distintos en cada botón.
2. **Adiós a la "sopa de píldoras" (Zero-Pill Discipline):**
   - No rodees cada dato con una cápsula redondeada de color (`rounded-full bg-amber-500/20 border...`).
   - Deja máximo **1 etiqueta de estado** por tarjeta (por ejemplo, solo `Agotado` o `-20%`). El resto es tipografía limpia con buena jerarquía.
3. **Rompe la monotonía de 3 columnas idénticas:**
   - Evita apilar una sección tras otra con exactamente 3 o 4 cajitas iguales con ícono arriba + título + 2 líneas de texto.
   - Alterna layouts: bloques asimétricos, listas compactas con divisores sutiles (`border-white/10`), tablas limpias o banners editoriales con aire.
4. **Controla el brillo neón y las animaciones constantes:**
   - Evita `animate-pulse`, `animate-bounce` o sombras resplandecientes en más de un elemento a la vez. Una marca profesional transmite calma y seguridad, no una tragamonedas.
   - Usa degradados sobrios y consistentes dentro de una misma gama de color; nunca mezcles 5 colores chillones en el mismo bloque.
5. **Tipografía con carácter, no bloques de texto:**
   - Reduce el texto de cada tarjeta al mínimo necesario para comprar o decidir: **Nombre + Dato clave + Precio + Acción**.
   - Evita poner 3 niveles de subtítulos encima de cada sección (`SUPER-EYEBROW` + `H2 GIGANTE` + `Párrafo largo explicando lo obvio`).
6. **Imágenes y pruebas reales por encima de gráficos genéricos:**
   - Prioriza portadas reales de juegos/apps, comprobantes reales y capturas auténticas sobre ilustraciones genéricas o iconos gigantes dentro de círculos brillantes.

---

## 4. Checklist Rápido Antes de Publicar Cualquier Cambio

Antes de dar por terminada una pantalla o sección, revisa estos 8 puntos:

- [ ] **Prueba de lectura en voz alta:** ¿Lo diría así el dueño de una tienda gamer en Bolivia por WhatsApp, o suena a anuncio traducido?
- [ ] **Conteo de emojis:** ¿Hay más de 1 emoji por bloque visible? Si sí, cámbialos por íconos SVG o elimínalos.
- [ ] **Conteo de píldoras/badges:** ¿Cada tarjeta tiene como máximo 1 badge útil?
- [ ] **Sin frases prohibidas:** ¿Se coló algún *"eleva"*, *"ecosistema"*, *"no solo X, sino Y"* o tríada genérica?
- [ ] **Sin párrafos obvios:** ¿Hay descripciones que solo repiten lo que ya dice el título del botón o la sección?
- [ ] **Sin rayas largas (`—`) innecesarias:** ¿La puntuación se siente natural?
- [ ] **Jerarquía visual clara:** En 2 segundos, ¿se distingue claramente qué es lo más importante en la pantalla?
- [ ] **Calma visual:** ¿Desaparecieron animaciones parpadeantes innecesarias y bordes sobrecargados?
