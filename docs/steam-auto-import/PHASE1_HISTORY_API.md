# Steam Auto-Import 2.0 — Fase 1 (Steam Match History API)

## Contrato (Valve Developer Community — "Counter-Strike: Global Offensive Access Match History")

`GET https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1?key=…&steamid=…&steamidkey=…&knowncode=…`

- `steamidkey` = Game Authentication Code criado pelo usuário; `knowncode` = Match Sharing Code de uma partida dele.
- **200** com `result.nextcode` = próxima partida; **202** com `"n/a"` = o código conhecido é a última partida (fim da cadeia).
- `key` = Steam Web API key do CS2 PRO (env `STEAM_WEB_API_KEY`, server-only; nunca pedida a usuários).
- Regra informada pela missão: o `knowncode` deve ter no máximo 1 mês. Mapeamento de erros usado (a confirmar na prova real):
  403 → `authorization_invalid` (código errado/revogado/de outra conta); 412/400 → `invalid_cursor` (no código inicial: `expired_initial_code`); 429 → `rate_limited` (respeita `Retry-After`); 401 → `config_error` (chave do CS2 PRO); 5xx/timeout/rede/corpo ilegível → `provider_error`.
- Partes da página da Valve além do 200/202 não puderam ser lidas integralmente nesta sessão (WebFetch dependia de aprovação). Por isso 403/412 estão marcados como "a confirmar".

## Três valores que não se confundem

| Valor                    | Natureza                          | Onde vive                                                      |
| ------------------------ | --------------------------------- | -------------------------------------------------------------- |
| Steam Web API key        | credencial de desenvolvedor       | env server-side                                                |
| Game Authentication Code | **segredo do usuário**            | só memória da requisição (Fase 1); cifrado em repouso (Fase 3) |
| Match Sharing Code       | identificador da partida e cursor | pode ser persistido                                            |

## Implementado (PR desta fase)

- `src/lib/steam/autoimport/shareCode.ts` — decodificação/codificação (matchId, reservationId, tvPort), máscara para relatórios. Vetor público confere matchId e tvPort.
- `src/lib/steam/autoimport/historyApi.server.ts` — `fetchNextShareCode` (nunca lança, nunca expõe URL/segredo, `redirect: "error"`, timeout) e `walkHistory` (limite de páginas e tempo, intervalo entre chamadas, `shouldContinue` para pausa/revogação, cursor só avança após `onDiscovered` confirmar, página repetida interrompe, motivos de parada `end_of_chain/page_limit/time_budget/rate_limited/invalid_cursor/expired_initial_code/provider_error/authorization_invalid/config_error/revoked`, `partial`).
- `src/lib/steamHistoryProbe.functions.ts` + `/admin/steam-history-probe` — prova somente para `is_admin_master`, com o SteamID64 verificado **do próprio admin**; nada é persistido; o código fica só na memória da requisição e no estado do formulário até o envio (campo senha, limpo após a resposta).
- Testes: `src/lib/steam/autoimport/__tests__/historyApi.test.ts` (28), `historyProbe.test.ts`.

## Prova real (pendente do proprietário)

1. Em help.steampowered.com → Counter-Strike 2 → "Access to Your Match History": criar/copiar o Authentication Code e copiar um Match Sharing Code recente (≤ 1 mês).
2. Em https://gamepro.network/admin/steam-history-probe, colar ambos, 3 consultas, executar.
3. Registrar o relatório (só contém statuses, códigos mascarados e matchIds). Repetir com: código inválido, código antigo, último código (esperado 202/fim), e após revogar o Authentication Code na Steam (esperado 403).
   Nenhum desses valores deve ser enviado ao Claude no chat.
