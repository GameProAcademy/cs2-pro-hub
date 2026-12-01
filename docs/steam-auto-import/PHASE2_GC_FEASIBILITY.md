# Steam Auto-Import 2.0 — Fase 2 (Game Coordinator) — viabilidade

**Estado: BLOCKED.** Nenhum download automático foi implementado (critério de parada da missão).

## Por que

`GetNextMatchSharingCode` só devolve a cadeia de share codes. A URL da demo vem do Game Coordinator do CS2, e todos os mecanismos encontrados exigem uma **sessão Steam logada** que "joga" o app 730:

- `globaloffensive` (DoctorMcKay) — módulo para o GC do CS2 sobre `steam-user`; `requestGame(shareCode)`; precisa de `steam-user` logado e `gamesPlayed([730])`. Fórum do autor (09/2025): a conta precisa possuir licença do CS2.
- `claabs/cs-demo-downloader` (modo "auth code", como o Leetify): usa o Authentication Code do usuário para descobrir, mas exige uma **conta bot secundária** com usuário, senha e `shared_secret` do Steam Guard para "lançar" o CS2 e pedir os dados ao GC.
- `jannislehmann/csgo-demodownloader` / `Cludch/csgo-tools`: mesma arquitetura (conta separada + sessão de jogo).
- CS Demo Manager: exige o cliente Steam rodando e logado na máquina; o GC devolve só as últimas 8 partidas.
- Python: `SyberiaK/csgo` (fork de ValvePython/csgo), também sobre sessão Steam logada.

Portanto, headless no Railway = manter uma conta Steam do CS2 PRO logada 24/7 (credenciais + segredo do Steam Guard no servidor), que é exatamente o que a missão proíbe pedir/armazenar sem decisão do proprietário, além de riscos de termos da Valve, bloqueio da conta e limites do GC.

## Alternativas para decisão do proprietário

| Opção                            | Como                                                                                                                                                    | Prós                                                        | Contras                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A. Conta bot de serviço          | Conta Steam do CS2 PRO (com CS2) logada num serviço isolado; credenciais configuradas **pelo proprietário** direto no secret store (Claude nunca as vê) | Totalmente automático (modelo Leetify)                      | Segredo de alto valor no servidor; termos/risco de bloqueio; GC com limites; operação 24/7; precisa de prova antes |
| B. Agente desktop opcional       | App local usa a sessão Steam do próprio usuário para baixar e envia ao CS2 PRO por upload autenticado (TUS atual)                                       | Sem credencial no servidor; usa o fluxo de upload existente | Usuário instala algo; manutenção multiplataforma                                                                   |
| C. Descoberta + upload assistido | Servidor descobre partidas; UI mostra "Partida encontrada — aguardando demo" com instrução para baixar no CS2/GCPD e enviar pelo upload manual          | Seguro, rápido, nenhum segredo extra além do Auth Code      | Não é automático                                                                                                   |

Recomendação técnica: **C agora** (Fases 3–4, depende só de migration + chave de criptografia autorizadas) e **B ou A** como projeto separado após decisão; A exige uma prova com conta bot criada e configurada pelo proprietário.
