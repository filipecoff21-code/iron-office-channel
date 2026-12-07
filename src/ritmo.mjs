// 0.42.0 (onda 88): ritmo do laço (site sem campainha, campainha desligada ou conexão fora).
// O site manda `poll_ms` no pull (2 s com o painel aberto, 15 s fechado); o plugin prende entre 2 s e 120 s e alarga
// sozinho quando a fila fica vazia:
//   painel aberto: 2 s → 5 s depois de 60 s sem mensagem → 10 s depois de mais 2 min;
//   painel fechado: 15 s → 30 s depois de 30 min sem mensagem.
// Mensagem nova ou painel reaberto voltam pra 2 s (quem chama zera `vazioDesde`).
export const RITMO = { min: 2_000, max: 120_000, fast: 2_000, slow: 15_000 };

const prende = (n) => Math.min(RITMO.max, Math.max(RITMO.min, n));

/** @param {{ pollMs?: unknown, dashboardOpen: boolean, vazioMs: number }} e */
export function proximaEspera({ pollMs, dashboardOpen, vazioMs }) {
  const doSite = Number.isFinite(pollMs) && pollMs > 0 ? prende(Number(pollMs)) : null;
  const base = doSite ?? (dashboardOpen ? RITMO.fast : RITMO.slow);
  const v = Number.isFinite(vazioMs) && vazioMs > 0 ? vazioMs : 0;
  if (dashboardOpen) {
    if (v >= 180_000) return prende(Math.max(base, 10_000));
    if (v >= 60_000) return prende(Math.max(base, 5_000));
    return base;
  }
  if (v >= 30 * 60_000) return prende(Math.max(base, 30_000));
  return base;
}

// pull de garantia na campainha: o site manda `garantia_ms` (10 min). Preso entre 1 e 10 min: o banco expira mensagem
// pendente em 15 min, e a garantia tem que passar antes disso (o teste encurta pela env, de 200 ms a 10 min)
export const GARANTIA_PADRAO_MS = 10 * 60_000;
export function garantiaMs(t, env = process.env) {
  const e = Number(env?.IRON_OFFICE_GARANTIA_MS);
  if (Number.isFinite(e) && e >= 200 && e <= GARANTIA_PADRAO_MS) return e;
  const n = Number(t?.garantia_ms);
  return Number.isFinite(n) && n >= 60_000 && n <= GARANTIA_PADRAO_MS ? n : GARANTIA_PADRAO_MS;
}
