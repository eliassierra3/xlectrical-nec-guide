# Sparky — Asistente de Campo · Guía de configuración

**Sparky** es el asistente de campo con IA dentro de la Guía NEC. Un técnico abre el
link, escribe un PIN, envía una **foto** (panel, breaker, equipo, conexión) y le
pregunta a Sparky **qué puede estar pasando**. Sparky analiza la foto y responde con
seguridad primero, causas probables y qué revisar — guiándolo paso a paso.

- Los técnicos **no necesitan cuenta de Claude**. Las consultas se cobran a **tu
  cuenta de API de Anthropic** (la llave vive solo en el servidor de Netlify).
- Modelo: **Claude Opus 5.5** (máxima precisión). Costo aprox. **~$0.02 por
  foto+pregunta**.
- Acceso protegido con un **PIN compartido** para que solo tu equipo lo use.

---

## Configuración (una sola vez)

### 1) Crear tu llave de API de Anthropic
> Es **pago por uso** y **separada** de tu suscripción de claude.ai. Crearla es gratis;
> solo pagas por consulta.

1. Entra a **https://console.anthropic.com** e inicia sesión (o crea una cuenta de
   Console — puede ser con el mismo correo).
2. Ve a **Billing / Plans** y agrega una tarjeta. **Recomendado:** pon un
   **límite de gasto mensual** (ej. $20) para dormir tranquilo.
3. Ve a **API keys → Create Key**, ponle un nombre (ej. "Field Assistant") y
   copia la llave. Guárdala en un lugar seguro; no se vuelve a mostrar.

### 2) Publicar el código
El backend y la página ya están en el repo. Solo súbelo como siempre:

- Abre **GitHub Desktop** → verás el commit del Asistente de Campo → **Push origin**.
- Netlify redeploya solo en ~1–2 min.

### 3) Poner las variables en Netlify
En **app.netlify.com** → tu sitio (`xlectricalnecguide`) → **Site configuration →
Environment variables → Add a variable**, agrega estas dos:

| Key | Value |
|-----|-------|
| `ANTHROPIC_API_KEY` | la llave privada que creaste en el paso 1 |
| `ACCESS_PIN` | un código privado, único y difícil de adivinar |

Marca ambas variables como secretas y limita su ámbito a **Functions**. Solo
la función de Sparky las necesita en tiempo de ejecución; no las agregues al
ámbito **Builds** ni a los archivos del sitio. Para pruebas locales usa un
archivo `.env` no versionado. Si publicaste una llave o un PIN, reemplázalos
y revoca la llave antigua; quitar los valores del repositorio no los invalida.

Luego ve a **Deploys → Trigger deploy → Clear cache and deploy site** (para que la
función tome las variables nuevas).

---

## Usar y compartir

- Link directo: **https://xlectricalnecguide.netlify.app/troubleshoot.html**
  (o toca la tarjeta **"Sparky"** en el inicio de la Guía NEC).
- Dale a tus técnicos **el link + el PIN**. En el teléfono pueden usar
  **"Agregar a pantalla de inicio"** para tenerlo como app.
- Funciona en español o inglés — responde en el idioma en que escriba el técnico.

---

## Costo y control

- **Límite de gasto:** ponlo en el Console de Anthropic (Billing). Es tu tope duro.
- **Cambiar de modelo** (para gastar menos): edita `netlify/functions/troubleshoot.mjs`,
  línea `const MODEL = "claude-opus-5-5";` y cámbiala por:
  - `"claude-sonnet-5-5"` — ~mitad del costo, muy capaz.
  - `"claude-haiku-5-5"` — el más barato (~$0.001), más básico.
  Luego push + redeploy.
- **Si se filtra el PIN:** cámbialo en Netlify (`ACCESS_PIN`) y redeploy. Listo.

---

## Si algo falla

- *"Falta la llave ANTHROPIC_API_KEY…"* → no está la variable en Netlify, o falta
  redeployar después de agregarla (Clear cache and deploy).
- *"PIN incorrecto"* → el código no coincide con `ACCESS_PIN`.
- *"La llave de API no es válida…"* → revisa que copiaste bien la llave y que la
  cuenta de Console tiene saldo/tarjeta.
- Revisa los **logs** en Netlify → tu sitio → **Logs → Functions → troubleshoot**.

---

## Seguridad y alcance

Es una **herramienta de apoyo**, no reemplaza el criterio de un electricista con
licencia ni el código vigente. El asistente siempre insiste en **desenergizar,
verificar con el multímetro y usar EPP**, y manda a **parar y escalar** cuando ve un
peligro. La decisión final en sitio siempre es del técnico.
