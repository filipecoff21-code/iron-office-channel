# GATE — onda 100 (chat calado): plugin 0.46.0 + site 0.84.0 — 2026-12-10 — Rodada 1 — faixa VAI SAIR
sha256: (commits) plugin 2a6d999 · site 7cf9b44 (hash = id do commit git)
fonte: plugin origin/main ce1e209 → onda-100; site origin/main 77be76b → onda-100; plano "2026-12-10 - plano Iron Office onda 100 (chat calado…)"
Preflight: plugin npm test 793/793 · mutantes 100 5/5 mortos · site tsc ok · vitest 2468/2469 (arsenal.test.ts falha igual no origin/main) · eslint sem erro novo · varredura de segredo no diff: nada · diff limpo (commits 1a38b5b / 5dfd033)
Painel: adversarial ✓ (7) · usuário-zero ✗ (5) · convenção ✓ (8) · aluno-zero ✓ (7) — VEREDITO: REPROVADO · nota 5/10

| Sev | Lente | Achado | Evidência | Correção |
|-----|-------|--------|-----------|----------|
| BLOQUEADOR | usuário-zero | lote de 2+ mensagens nunca virava "calado": o gancho mandava a pendente mais ANTIGA e o site exigia o id da ÚLTIMA entregue → "pensando" sem fim (falha em silêncio) | hooks/shared.mjs semResposta (sort crescente) × lib/chatActivity.ts:161 (sl.messageId === lastIn.id) | gancho manda a mais recente; site aceita id de qualquer mensagem entregue da conversa |
| IMPORTANTE | usuário-zero | motivo do bloqueio sem chat_id | MOTIVO_CALADO(id) | MOTIVO_CALADO(id, chat_id) |
| IMPORTANTE | aluno-zero/convenção | README sem custo de 1 volta extra, sem o arquivo que sobra no kill -9, sem a exceção do feed desligado (README:116), sem o limite de outro gancho Stop / deliver sem reply | README:55, :116, :146 | declarar |
| IMPORTANTE | adversarial | pid reaproveitado pelo SO pode validar arquivo de servidor morto (limitado pelos 30 min dos itens) | shared.mjs vivo() | pendência registrada, sem código |
| IMPORTANTE | convenção | erro de disco no gravarPendentes é silencioso; teste só prova que não lança | shared.mjs gravarPendentes · test/run.mjs | pendência registrada |
| IMPORTANTE | usuário-zero | aviso dura até 24 h (FAILURE_MAX_MS) | lib/chatActivity.ts | decisão do plano, mantida |
| IMPORTANTE (pré-existente) | aluno-zero | licença MIT × checklist item 9 | plugin.json | decisão do Filipe |
| POLIMENTO | vários | plugin.json reformatado; _auditoria/ vai no repositório público (só iok_FAKE) | diff | — |

PRÓXIMA AÇÃO: corrigir B1 + I1 + README e reauditar usuário-zero.

# GATE — onda 100 — 2026-12-10 — Rodada 2 — faixa VAI SAIR
sha256: plugin 2a6d999 · site 7cf9b44
Preflight: plugin npm test 793/793 (rodada limpa, sem cópias concorrentes) · site vitest 135/135 nos tocados · tsc ok
Painel: usuário-zero ✓ — VEREDITO: LIBERADO · nota 9/10
lente ⭐: (1) Nenhuma correção desfaz outra: plugin passou a mandar a pendente mais recente e o site passou a aceitar o id de qualquer mensagem entregue da conversa; apontam no mesmo sentido (redundância de propósito). "Some com resposta depois do sinal" (pedido da adversarial) mantido. (2) Nenhuma rede estreitada; a condição do site foi ALARGADA. Casos a mais que ela poderia aceitar: id já respondido (o plugin só sinaliza pendente; resposta depois do sinal apaga o aviso); id de outra conversa (não está nas mensagens desta conversa, não aparece).
lente ⭐ — resposta de cada auditor:
- usuário-zero: CONCORDA — as duas correções apontam no mesmo sentido; "some com resposta" e "some com pedido novo depois do sinal" cobrem o que o alargamento aceitaria a mais; plugin antigo (mais antiga) também cai em calado.

Rodou de verdade: chatActivity com lote (id da mais recente, da mais antiga, sistema depois do pedido → calado; pedido novo depois do sinal → thinking; resposta depois → null; pending → delivering; nulos/vazio sem erro); calado.mjs com 2 pendentes → motivo com o id da MAIS RECENTE e o chat_id dela; chat_id ausente cai no texto antigo; fila vazia/ausente/nula/arquivo vazio → sai 0.

PRÓXIMA AÇÃO: LIBERADO. Publicação só com o "pode" do Filipe (site primeiro, plugin depois; LATEST.plugin 0.46.0 no passo 2).
