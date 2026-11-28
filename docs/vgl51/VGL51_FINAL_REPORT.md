# VGL 5.1 — Relatório final

Missão: Prompt Mestre VGL 5.1 (2026-11-28). Checkpoint: `docs/vgl51/VGL51_CHECKPOINT.md`.
Documentos: `VGL51_TEST_MATRIX.md`, `VGL51_FACEIT_INTEGRATION.md`, `VGL51_PWA.md`, `VGL51_DESIGN_REFERENCES.md`.

**Estados usados:** Implementado · Testado localmente · CI verde · Integrado na `main` · Sincronizado com Lovable · Publicado · Validado em produção · Pendente por dependência externa.

## 1. Ponto de partida (Fase 0)

- `main` estava em `068818a4`, igual à referência. Nenhum PR VGL estava aberto (os PRs abertos antigos não são desta missão).
- O perfil `V3JPF-B8ZPF` tinha sido ligado pelo dono. Em produção: 0 partidas FACEIT, nenhum sync FACEIT periódico, e o cron só para a pipeline de demos e as notificações.
- Defeitos confirmados antes de codar:
  - Raio-X mostrava `dnaLow` (mensagem do DNA);
  - semanas do Treino sem aulas (`coursesOnly` global da VGL 5.0);
  - "Oratória" por causa de teamplay → `communication`;
  - classe de grade inválida em Mapas (`, showAll`);
  - status longo cortado no radar do DNA;
  - arte de mapa ausente no perfil público (código normalizado vs. nome armazenado).

## 2. PRs integrados

| PR   | Frente(s)                                                                      | Merge                   |
| ---- | ------------------------------------------------------------------------------ | ----------------------- |
| #445 | 5, 7, 8: Palavra do Treinador                                                  | integrado               |
| #446 | 4, 6: card do Score e ordem do Início                                          | integrado               |
| #447 | 12: Player DNA                                                                 | integrado               |
| #448 | 11: Mapas                                                                      | integrado               |
| #449 | 9: Treinamento                                                                 | integrado               |
| #450 | 10: Coach                                                                      | integrado               |
| #451 | 3: perfil público                                                              | integrado               |
| #452 | 1: PWA                                                                         | integrado               |
| #453 | 2: FACEIT                                                                      | integrado               |
| #454 | correções mobile da validação em produção (Score, convite PWA, título do chat) | integrado em `ac0ed668` |
| docs | este relatório e checkpoints                                                   | PR documental           |

Todos tiveram CI verde no head antes do merge. A única falha de CI da missão (prettier em `public/sw.js`, #452) foi corrigida antes do merge, sem contornar nenhum check.

## 3. Por frente

| Frente           | O que foi feito                                                                                                                                                         | Estado                                                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 PWA            | manifest, ícones do logo atual, SW conservador (sem dados privados), detecção por SO e navegador, convite com regra de 48 h, botão discreto e instruções por plataforma | Validado em produção (Chromium desktop e emulação Android). iOS, macOS Safari e Edge reais: pendentes por dispositivo                                              |
| 2 FACEIT         | preferência anulável (escolha explícita), agendador incremental a cada 6 h, Sala FACEIT, tag em Minhas Partidas, política por métrica, dedup do #443 preservada         | Preferência e pipeline validados em produção (ligar → job incremental concluído pelo worker → desligar). Partida real: **pendente**, a conta não tem CS2 na FACEIT |
| 3 Perfil público | hero do jogador sobre a arte do melhor mapa, tags, bloco do Score, faixa de 7 indicadores, radar só leitura, mapas com emblemas, histórico; correção do `mapAssets`     | Validado em produção (perfil ligado). Foto real: pendente, nenhuma conta de teste tem foto                                                                         |
| 4 Score          | card na mesma família do DNA, top 3 contribuições; fórmula intacta                                                                                                      | Validado em produção; corte no celular corrigido no #454                                                                                                           |
| 5 Palavra        | linha técnica removida (5 idiomas)                                                                                                                                      | Validado em produção                                                                                                                                               |
| 6 Início         | ordem exata pedida                                                                                                                                                      | Validado em produção (posições medidas)                                                                                                                            |
| 7 Raio-X         | `coach-word-v1.1`: seção `analysis` lê o próprio diagnóstico do Raio-X                                                                                                  | Validado em produção (`xrayInference`)                                                                                                                             |
| 8 Bordas         | borda do design system, prioridade só no selo                                                                                                                           | Validado em produção                                                                                                                                               |
| 9 Treino         | aulas nas semanas; ≥ 3 cursos completos das 2 categorias em Trilhas complementares; mesmo idioma; teamplay não leva à oratória                                          | Validado em produção                                                                                                                                               |
| 10 Coach         | título "Treinador CS2 PRO" com tooltip, sem barra redundante, Personalizar na lateral, avatares, mais área de leitura                                                   | Validado em produção; título no celular corrigido no #454                                                                                                          |
| 11 Mapas         | grade principal corrigida; Legenda, Fora do mapa e Não medido como acordeões fechados                                                                                   | Validado em produção                                                                                                                                               |
| 12 Player DNA    | sem Identidade técnica; radar protagonista; dimensões em grade sem rolagem; estados curtos no radar                                                                     | Validado em produção                                                                                                                                               |

## 4. Migrations

| Versão                                  | Conteúdo                                                                      | Dry-run                                                    | Aplicação     | Registro                                                             |
| --------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------- | -------------------------------------------------------------------- |
| `20261128190000_vgl51_faceit_auto_sync` | `player_connections.auto_sync` (anulável), `auto_sync_set_at`, índice parcial | produção, com rollback: 2 linhas NULL, 3 policies intactas | de `40125efa` | `direct-lovable-cloud-apply` / `direct-main-40125efa-20261128190000` |

RLS não foi alterada. Nenhum dado apagado.

## 5. Regras preservadas

- **Parser e worker de demos:** não tocados (nenhum arquivo do parser, worker Railway, contratos, RAW ou attestation no diff). No `pipeline-cron`, só a seção FACEIT recebeu a chamada do agendador.
- **CS2 PRO Score:** fórmula `pro-score-v1` intacta. A FACEIT não entra no Score.
- **AI Coach:** provedor, modelo, prompts, fallback e limites intactos; o diff do Coach é só de interface.
- **Segurança:** perfil público com o mesmo modelo (privado = inexistente, whitelist); nenhuma policy nova; a preferência FACEIT só é escrita pelo servidor para o dono; o SW nunca guarda respostas autenticadas.
- **Idiomas:** todas as chaves novas existem nos 5 idiomas (testes de chave faltando em render SSR).
- **Lovable:** nenhuma mensagem foi enviada ao agente de IA do Lovable.

## 6. Alterações de resultado

- **Treino:** as semanas passaram de cursos para aulas, e as Trilhas complementares de 1–3 cursos para 3–4 cursos das 2 categorias.
- **Raio-X:** a mensagem da Palavra do Treinador mudou de contexto.
- **FACEIT:** nenhuma mudança numérica em produção (0 partidas). Quando houver partidas, Partidas, K/D, ADR, HS%, KAST (se informado) e taxa de vitória terão **amostra ampliada**. Rating, Score, DNA e Melhor Mapa não mudam.

## 7. Pendências reais (não apresentadas como concluídas)

1. **FACEIT com partida real.** Conectar uma conta FACEIT com histórico de CS2 e conferir a partida em Minhas Partidas e na Sala (passo a passo em `VGL51_FACEIT_INTEGRATION.md` §7).
2. **PWA em dispositivos reais:**
   - iPhone ou iPad (Safari): Compartilhar → Adicionar à Tela de Início;
   - Mac (Safari): Arquivo → Adicionar ao Dock;
   - Edge e Chrome desktop com prompt nativo: o navegador integrado desta sessão (Electron) não dispara `beforeinstallprompt`;
   - Android com prompt nativo.
3. **Perfil público com foto:** enviar uma foto em uma conta de teste pública e abrir `/p/<ID>`.
4. **Referências Dribbble/Behance:** não puderam ser abertas nesta sessão (a leitura de páginas pedia aprovação). Ver `VGL51_DESIGN_REFERENCES.md`.

## 8. Oportunidades fora do escopo (registradas, não executadas)

- Algumas aulas escolhidas para "Sobrevivência" têm relevância fraca: a classificação de tópicos do catálogo merece revisão de conteúdo.
- Bandeira: no Windows, o emoji de bandeira aparece como as letras do país. Um conjunto de bandeiras SVG locais deixaria isso uniforme.

## 9. Publicação

| Deploy Lovable | Commit da `main`                                    | Bundle servido   | Validação                             |
| -------------- | --------------------------------------------------- | ---------------- | ------------------------------------- |
| `9958c379`     | `07881627` (#445–#451)                              | `index-BQYUQmo3` | Frentes 3–12 em produção              |
| `daae8381`     | `40125efa` (+ #452, #453; migration aplicada antes) | `index-DfB1leo0` | PWA e preferência FACEIT em produção  |
| `730d8151`     | `ac0ed668` (+ #454)                                 | `index-CeYbIuH3` | correções mobile confirmadas a 375 px |

O Lovable estava sincronizado com a `main` antes de cada deploy (`latest_commit_sha`). O bundle servido mudou a cada deploy e trouxe os atributos e rotas novos de cada etapa. O hash local do build não serve como prova, porque o build do Lovable gera outro hash.

## 10. Teste da preferência FACEIT na conta de validação

Na conta `teste@gamepro.academy`, a sincronização automática foi ligada pela UI. O resultado foi `auto_sync=true`, um job `incremental` concluído pelo worker (4 chamadas, 0 partidas) e `last_sync_at` atualizado. Depois foi desligada: `auto_sync=false`, a conexão segue `connected` e nada foi apagado. **Estado final da conta: automático desligado (`false`).** Antes do teste era "não escolhido" (`NULL`); o comportamento efetivo é o mesmo (nada automático).
