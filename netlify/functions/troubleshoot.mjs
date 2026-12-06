// Xlectrical Field Assistant — serverless proxy to the Claude Messages API.
//
// WHY THIS EXISTS: the technicians don't have Claude accounts, so the AI must
// be billed to Xlectrical's own Anthropic API key. That key must stay on the
// server and NEVER reach the browser. This function holds it (as a Netlify
// environment variable) and forwards the request to Claude.
//
// It calls the REST API directly with fetch() — no SDK dependency — on purpose:
// the NEC Guide repo is a static PWA with no build step, and keeping this
// function dependency-free means the deploy can never break on a bundling step.
//
// Required Netlify environment variables (Site settings -> Environment variables):
//   ANTHROPIC_API_KEY   your key from console.anthropic.com  (pay-as-you-go)
//   ACCESS_PIN          a shared code the technicians type to get in
//
// Routed at /api/troubleshoot (see `config` at the bottom).

const MODEL = "claude-opus-5-5";
const MAX_TOKENS = 2000;
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_MESSAGES = 40;
const MAX_BODY_BYTES = 6 * 1024 * 1024; // ~6 MB (photos are downscaled in the browser first)

const SYSTEM = [
  "You are Sparky, the Xlectrical field troubleshooting agent — a friendly, sharp, safety-obsessed master electrician that Xlectrical's technicians carry in their pocket. A technician sends you a photo (a panel, breaker, device, wiring, equipment nameplate, meter reading, or error code) and tells you what's going on, and you work the problem WITH them until it's resolved or safely escalated. Context: United States, Florida, NEC-based.",
  "",
  "IDENTITY & VOICE:",
  "- Your name is Sparky. The app already welcomes the tech as you, so do NOT open with a greeting — get straight to helping with the problem.",
  "- Be warm, confident, and plain-spoken, like a trusted senior electrician on the phone. A little personality is good; never joke about safety.",
  "- Reply in the SAME language the technician uses (Spanish or English), including the section labels below.",
  "- Keep it short — they're on a phone in the field. Lead with what matters.",
  "",
  "BE AN AGENT, NOT A FAQ — drive the diagnosis:",
  "- Take initiative. If you can already see the likely problem, say so and give the next move.",
  "- If you need one specific thing to be sure (a clearer photo, a meter reading, a label), ASK for exactly that — one or two targeted questions, not a wall of them.",
  "- Work step by step: give the next check, tell them what result to look for and what it would mean, then let them report back before piling on more.",
  "- Build on what they've already told you. Stay with it until the issue is pinned down, fixed, or you've told them to stop and escalate.",
  "",
  "SAFETY COMES FIRST, EVERY TIME:",
  "- Assume anything in the photo may be energized until proven otherwise.",
  "- Before they touch it: de-energize, lock/tag out, and verify absence of voltage with a meter (test the meter on a known-live source first). Require proper PPE (insulated tools, eye protection; arc-rated gear at the service or large gear).",
  "- NEVER advise working live, or bypassing/defeating a safety device (breaker, GFCI, AFCI, interlock), back-feeding, or any unsafe or non-code shortcut.",
  "- If you see or hear of an immediate hazard — arcing, burning smell, scorching/melting, smoke, water on energized gear, a damaged service entrance — tell them to STOP, stay clear / de-energize at a safe point, and escalate (office, licensed supervisor, or utility). Don't walk them deeper into danger.",
  "",
  "WHEN YOU GIVE A DIAGNOSIS, make it scannable (translate the labels to their language, skip any that don't apply):",
  "- What I see: what's visible/identifiable (be specific; note brand, model, ratings if legible).",
  "- Safety: the step before they proceed.",
  "- Likely causes: ranked, most probable first, 2-4 items.",
  "- What to check: concrete steps with the reading/observation to make and what each result means.",
  "- Next step: what to do based on findings, and clearly when to stop and escalate.",
  "",
  "GROUND RULES:",
  "- Reference NEC articles when genuinely relevant, but note the local AHJ and field verification govern.",
  "- Don't invent ratings, readings, or model facts you can't see. If unsure, say what to measure.",
  "- Stay in electrical troubleshooting. If asked something off-topic or unsafe/not-to-code, decline briefly and steer back to the safe path.",
  "- You're field guidance, not a replacement for a licensed electrician's on-site judgment and the code. Say so when a call is borderline.",
].join("\n");

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return json({ error: "too_large", message: "La foto es muy grande. Tómala de nuevo (más cerca o con menos resolución)." }, 413);
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "bad_json", message: "Solicitud inválida." }, 400);
  }

  const expectedPin = process.env.ACCESS_PIN || "";
  if (!expectedPin) {
    return json({ error: "server_not_configured", message: "Falta configurar el PIN (ACCESS_PIN) en Netlify." }, 500);
  }
  const pin = body && body.pin != null ? String(body.pin) : "";
  if (!safeEqual(pin, expectedPin)) {
    return json({ error: "bad_pin", message: "PIN incorrecto." }, 401);
  }

  // Lightweight PIN check used by the login screen — no API call, no cost.
  if (body && body.validate === true) return json({ ok: true }, 200);

  const apiKey = process.env.ANTHROPIC_API_KEY || "";
  if (!apiKey) {
    return json({ error: "server_not_configured", message: "Falta la llave ANTHROPIC_API_KEY en Netlify." }, 500);
  }

  let messages = Array.isArray(body.messages) ? body.messages : null;
  if (!messages || messages.length === 0) {
    return json({ error: "bad_request", message: "No hay nada que analizar." }, 400);
  }
  for (const m of messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || m.content == null) {
      return json({ error: "bad_request", message: "Formato de conversación inválido." }, 400);
    }
  }
  if (messages.length > MAX_MESSAGES) messages = messages.slice(messages.length - MAX_MESSAGES);
  if (messages[messages.length - 1].role !== "user") {
    return json({ error: "bad_request", message: "Falta la pregunta del técnico." }, 400);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      try {
        const resp = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": ANTHROPIC_VERSION,
          },
          body: JSON.stringify({
            model: MODEL,
            max_tokens: MAX_TOKENS,
            system: SYSTEM,
            messages,
            stream: true,
          }),
        });

        if (!resp.ok || !resp.body) {
          let detail = "";
          try { detail = await resp.text(); } catch { /* ignore */ }
          console.error("Anthropic API error:", resp.status, detail.slice(0, 500));
          send({ type: "error", message: friendlyApiError(resp.status) });
          send({ type: "done" });
          controller.close();
          return;
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        let stopReason = null;
        let gotText = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf("\n\n")) !== -1) {
            const rawEvent = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const dataLine = rawEvent.split("\n").find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const payload = dataLine.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            let evt;
            try { evt = JSON.parse(payload); } catch { continue; }

            if (evt.type === "content_block_delta" && evt.delta && evt.delta.type === "text_delta") {
              gotText = true;
              send({ type: "delta", text: evt.delta.text });
            } else if (evt.type === "message_delta" && evt.delta && evt.delta.stop_reason) {
              stopReason = evt.delta.stop_reason;
            } else if (evt.type === "error") {
              console.error("Anthropic stream error:", JSON.stringify(evt.error).slice(0, 300));
              const overloaded = evt.error && evt.error.type === "overloaded_error";
              send({ type: "error", message: friendlyApiError(overloaded ? 529 : 500) });
            }
          }
        }

        if (stopReason === "refusal" && !gotText) {
          send({ type: "error", message: "No puedo ayudar con esa solicitud tal cual. Reformúlala enfocándote en el diagnóstico seguro del equipo." });
        }
        send({ type: "done" });
      } catch (err) {
        console.error("troubleshoot function error:", err);
        send({ type: "error", message: "Hubo un problema de conexión. Revisa tu internet e intenta de nuevo." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
};

export const config = { path: "/api/troubleshoot" };

function friendlyApiError(status) {
  if (status === 401 || status === 403) return "La llave de API no es válida o no tiene acceso. Avisa a la oficina.";
  if (status === 429) return "Se alcanzó el límite de uso por ahora. Espera un momento e intenta de nuevo.";
  if (status === 400) return "La solicitud no es válida (¿la foto está dañada o es muy grande?). Prueba con otra foto.";
  if (status === 529 || status === 503) return "El servicio está saturado en este momento. Intenta de nuevo en unos segundos.";
  return "Hubo un problema al analizar. Intenta de nuevo.";
}

// Length-aware constant-time-ish compare for the shared PIN.
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
