// 0.42.0 (onda 88): campainha. O plugin abre UMA conexão com o Realtime do Iron Office e fica ouvindo o tópico secreto
// do aluno (vem no bilhete, pedido com a chave). Quando entra mensagem pro Iron, o banco toca (`bell`, sem conteúdo) e
// o plugin faz UM pull pela rota de sempre. Entra na presença do tópico (`track`) com versão e sessão: o site lê dali o
// "Iron online" sem chamar a Vercel.
// O tópico NUNCA vai pro log nem pro `status`. Reconecta sozinho com espera crescente (1 s → 60 s) e renova o bilhete a
// cada 6 h e quando a entrada no canal falha. Bilhete com `mode: "poll"` desliga a campainha (o servidor volta ao laço).
import { RealtimeClient } from "@supabase/realtime-js";
import WebSocket from "ws";

export const BELL_EVENT = "bell";
export const PRESENCE_KEY = "iron";
const JUNTA_MS = 300; // toques juntos viram 1 pull
const TICKET_MS = 6 * 60 * 60_000;
const BACKOFF_MAX_MS = 60_000;
const ESTAVEL_MS = 60_000;       // conexão de pé por 1 min antes de zerar a espera (servidor que aceita e derruba não vira tempestade)
const BILHETE_MIN_MS = 5 * 60_000; // bilhete novo no máximo a cada 5 min (fora a renovação de 6 h)

/** endereço do Realtime que o plugin aceita: wss:// em qualquer host; ws:// só na própria máquina (teste) */
export function urlAceita(u) {
  if (typeof u !== "string") return false;
  let x;
  try { x = new URL(u); } catch { return false; }
  if (!x.hostname) return false;
  if (x.protocol === "wss:") return true;
  return x.protocol === "ws:" && ["127.0.0.1", "localhost", "[::1]"].includes(x.hostname);
}

const num = (env, nome, padrao, min, max) => {
  const n = Number(env?.[nome]);
  return Number.isFinite(n) && n >= min && n <= max ? n : padrao;
};

/**
 * @param {{ ticket: () => Promise<any>, onRing: () => void, onState: (s: "up"|"down"|"off", info?: any) => void,
 *           log: (m: string) => void, version: string, session: string, env?: Record<string,string|undefined> }} o
 */
export function createBell({ ticket, onRing, onState, log, version, session, env = process.env }) {
  const ticketMs = num(env, "IRON_OFFICE_BELL_TICKET_MS", TICKET_MS, 1_000, TICKET_MS);
  const heartbeatMs = num(env, "IRON_OFFICE_BELL_HEARTBEAT_MS", 25_000, 200, 60_000);
  const estavelMs = num(env, "IRON_OFFICE_BELL_ESTAVEL_MS", ESTAVEL_MS, 100, ESTAVEL_MS);
  const bilheteMinMs = num(env, "IRON_OFFICE_BELL_BILHETE_MIN_MS", BILHETE_MIN_MS, 0, BILHETE_MIN_MS);
  let client = null;
  let channel = null;
  let stopped = false;
  let backoff = 0;
  let retry = null;
  let renew = null;
  let junta = null;
  let up = false;
  let gen = 0;
  let current = null; // último bilhete válido
  let currentAt = 0;
  let estavel = null;

  function setUp(v, info) {
    if (v === up) return;
    up = v;
    onState(v ? "up" : "down", info);
  }

  function teardown() {
    gen++;
    clearTimeout(estavel); estavel = null;
    const c = client, ch = channel;
    client = null; channel = null;
    if (ch) { try { ch.untrack?.(); } catch {} }
    if (c) { try { c.removeAllChannels?.(); } catch {} try { c.disconnect?.(); } catch {} }
  }

  function agenda(motivo, novoBilhete) {
    if (stopped) return;
    teardown();
    setUp(false, motivo);
    clearTimeout(retry);
    backoff = Math.min(backoff ? backoff * 2 : 1_000, BACKOFF_MAX_MS);
    log(`campainha fora (${motivo}); tenta de novo em ${Math.round(backoff / 1000)} s`);
    retry = setTimeout(() => { retry = null; connect(novoBilhete); }, backoff);
    retry.unref?.();
  }

  function ring() {
    if (junta) return;
    junta = setTimeout(() => { junta = null; if (!stopped) onRing(); }, JUNTA_MS);
    junta.unref?.();
  }

  async function pedeBilhete() {
    let t;
    try { t = await ticket(); } catch (e) { t = null; log(`bilhete da campainha falhou: ${String(e?.message ?? e).slice(0, 80)}`); }
    if (!t || typeof t !== "object") return null;
    const ok = t.mode === "bell" && typeof t.topic === "string" && /^[0-9a-f]{64}$/.test(t.topic)
      && urlAceita(t.url) && typeof t.anon_key === "string" && t.anon_key.length > 0;
    if (t.mode === "bell" && !ok) log("bilhete da campainha veio incompleto: volta ao laço");
    return ok ? t : { mode: "poll" };
  }

  // nunca lança: qualquer erro vira nova tentativa (B1 do gate: URL ruim derrubava o processo)
  async function connect(novoBilhete = false) {
    try { await conecta(novoBilhete); } catch { if (!stopped) agenda("erro ao conectar", true); }
  }

  async function conecta(novoBilhete) {
    if (stopped) return;
    clearTimeout(retry); retry = null;
    if (client || channel) teardown();
    if (!current || (novoBilhete && Date.now() - currentAt >= bilheteMinMs)) {
      const t = await pedeBilhete();
      if (stopped) return;
      if (!t) return agenda("sem bilhete", true);
      if (t.mode !== "bell") { log("campainha desligada no site: volta ao laço"); stop(); onState("off"); return; }
      current = t;
      currentAt = Date.now();
    }
    if (client || channel) teardown(); // um retry pode ter chegado enquanto o bilhete vinha
    const my = ++gen;
    const t = current;
    client = new RealtimeClient(t.url, {
      params: { apikey: t.anon_key },
      transport: WebSocket,
      heartbeatIntervalMs: heartbeatMs,
      // quem reconecta é este módulo (com bilhete novo quando precisa); o cliente não insiste sozinho
      reconnectAfterMs: () => 24 * 60 * 60_000,
      heartbeatCallback: (status) => { if (my === gen && (status === "timeout" || status === "disconnected")) agenda(`batimento: ${status}`, false); },
      logger: () => {},
    });
    const ch = client.channel(t.topic, { config: { broadcast: { self: false }, presence: { key: PRESENCE_KEY }, private: false } });
    channel = ch;
    ch.on("broadcast", { event: BELL_EVENT }, () => { if (my === gen) ring(); });
    ch.subscribe(async (status) => {
      if (my !== gen || stopped) return;
      if (status === "SUBSCRIBED") {
        clearTimeout(estavel);
        estavel = setTimeout(() => { if (my === gen) backoff = 0; }, estavelMs);
        estavel.unref?.();
        try { await ch.track({ v: version, session }); } catch {}
        setUp(true);
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        agenda(status === "TIMED_OUT" ? "entrada demorou" : "entrada recusada", true);
      } else if (status === "CLOSED") {
        agenda("canal fechou", false);
      }
    });
  }

  function start() {
    stopped = false;
    connect(true);
    clearInterval(renew);
    renew = setInterval(() => {
      if (stopped) return;
      clearTimeout(retry); retry = null;
      teardown(); setUp(false, "bilhete renovado");
      currentAt = 0; // renovação sempre pede bilhete novo
      connect(true);
    }, ticketMs);
    renew.unref?.();
  }

  function stop() {
    stopped = true;
    clearTimeout(retry); clearTimeout(junta); clearInterval(renew); clearTimeout(estavel);
    teardown();
    up = false;
  }

  return { start, stop, isUp: () => up };
}
