# VGL 5.1 — Matriz de testes e validação

**Estados:**

- **L** = testado localmente (vitest);
- **CI** = check verde no PR;
- **M** = integrado na `main`;
- **P** = publicado;
- **V** = validado em produção (navegador integrado, sessão real `teste@gamepro.academy`, `gamepro.network`);
- **E** = pendente por dependência externa.

| #   | Frente         | Fluxo / caso                                                                           | Teste automatizado                                     | Estado         | Evidência de produção                                                                                                                    |
| --- | -------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | PWA            | manifest, ícones, head                                                                 | `pwa.test.ts`                                          | L CI M P V     | `manifest.webmanifest` 200, `application/manifest+json`, 3 ícones 200, `<link rel=manifest>`                                             |
| 1   | PWA            | SW: só estáticos públicos, sem dados privados                                          | `pwa.test.ts`                                          | L CI M P V     | SW `activated`; cache `cs2pro-sw-v1-static`: 77 entradas, 0 fora de `/assets /cs2 /radars /pwa`                                          |
| 1   | PWA            | convite: fechar, trocar de rota, 47 h, 49 h                                            | `pwa.test.ts` (regra)                                  | L CI M P V     | fechado → oculto e com timestamp; outra rota → oculto; 47 h → oculto; 49 h → visível                                                     |
| 1   | PWA            | instruções por navegador (Chromium desktop)                                            | `pwa.test.ts` (matriz de UA)                           | L CI M P V     | diálogo `chromium` com 3 passos                                                                                                          |
| 1   | PWA            | celular Android (emulação)                                                             | `pwa.test.ts`                                          | L CI M P V     | convite "no seu celular"; correção de opacidade e posição no #454                                                                        |
| 1   | PWA            | iOS Safari, macOS Safari, Edge, Chrome Android real, prompt nativo                     | `pwa.test.ts` (UA)                                     | L CI · **E**   | exige aparelhos ou navegadores reais                                                                                                     |
| 2   | FACEIT         | política por métrica, Melhor Mapa sem importadas, dedup do #443                        | `vgl51FaceitIntegration.test.ts`                       | L CI M P       | sem partidas FACEIT em produção: nenhum número mudou                                                                                     |
| 2   | FACEIT         | preferência: escolha explícita, ligar, desligar                                        | idem                                                   | L CI M P V     | `unset` → ativar → `auto_sync=true`, job `incremental` concluído pelo worker (4 chamadas, 0 partidas) → desligar → `false`, nada apagado |
| 2   | FACEIT         | partida real importada, tag em Minhas Partidas, Sala FACEIT                            | idem (estrutura)                                       | L CI M P **E** | a conta conectada não tem partidas de CS2                                                                                                |
| 3   | Perfil público | ligado, identidade, Score, radar, mapa, partidas, comparação, sem vazamento, 5 idiomas | `vgl51PublicProfile.test.tsx`, `publicProfile.test.ts` | L CI M P V     | `/p/V3JPF-B8ZPF`: hero com arte do Nuke, BR/Gamers Club/especialidade/ID, Score 67, radar sem `role=button`, emblemas, sem e-mail        |
| 3   | Perfil público | privado = inexistente                                                                  | idem                                                   | L CI M P V     | VGL 5.0: tela idêntica                                                                                                                   |
| 3   | Perfil público | com foto real                                                                          | idem (render)                                          | L CI · **E**   | nenhuma conta de teste tem foto enviada                                                                                                  |
| 4   | Score          | card na família do DNA; fórmula intacta                                                | `vgl51Dashboard.test.ts`, `vgl5Score.test.tsx`         | L CI M P V     | máscara AK-47, top 3 contribuições, 67,0/100                                                                                             |
| 5   | Palavra        | sem texto técnico                                                                      | `coachWord.test.ts`                                    | L CI M P V     | nenhuma ocorrência de "regras fixas"                                                                                                     |
| 6   | Início         | ordem Melhor Mapa → 5 cards → Score+DNA → resto                                        | `vgl51Dashboard.test.ts`                               | L CI M P V     | y = 246 → 524 → 760/760 → 1294                                                                                                           |
| 7   | Raio-X         | contexto próprio                                                                       | `coachWord.test.ts`                                    | L CI M P V     | `/analysis`: `xrayInference`; `/player-dna`: `dnaLow`; Início: contexto de treino                                                        |
| 8   | Palavra        | borda normal                                                                           | `coachWord.test.ts`                                    | L CI M P V     | `border-color` = token de borda (`oklch(0.3 0.016 252)`)                                                                                 |
| 9   | Treino         | aulas nas semanas, ≥ 3 cursos em 2 categorias, sem oratória                            | `trainingCatalogIntegration.test.ts`                   | L CI M P V     | 4 semanas com aulas `/lessons/`; 4 cursos (Mindset, Drives, Fundamentos, YouTube)                                                        |
| 10  | Coach          | título com tooltip, sem barra no desktop, Personalizar na lateral, avatares            | `vgl51Coach.test.ts`                                   | L CI M P V     | h1 "Treinador CS2 PRO", barra `display:none`, 5+5 avatares, chat de 700 px                                                               |
| 10  | Coach          | celular sem título no chat                                                             | `vgl51Coach.test.ts`                                   | L, #454        | defeito achado em produção (375 px) e corrigido no #454                                                                                  |
| 11  | Mapas          | grade principal válida, 3 acordeões fechados, abertura                                 | `spatialHeatmapUi.test.tsx`                            | L CI M P V     | colunas 744/352 px; 3 × `aria-expanded=false`; Legenda abre e aparece                                                                    |
| 12  | Player DNA     | sem Identidade técnica, radar protagonista, 10 dimensões sem rolagem                   | `vgl51Dna.test.ts`                                     | L CI M P V     | `identityCard=false`, `chipsOverflow=false`, Em foco antes das dimensões                                                                 |

## Responsividade (produção, 8 larguras)

| Página         | 360      | 390      | 430      | 768 | 1024 | 1280 | 1440 | 1920 |
| -------------- | -------- | -------- | -------- | --- | ---- | ---- | ---- | ---- |
| Início         | ⚠ → #454 | ⚠ → #454 | ⚠ → #454 | ok  | ok   | —    | ok   | ok   |
| Raio-X         | ok       | ok       | —        | —   | —    | ok   | ok   | —    |
| Player DNA     | ok       | ok¹      | ok       | ok  | ok   | —    | ok   | ok   |
| Mapas          | ok       | ok       | ok       | ok  | ok   | —    | ok   | ok   |
| Treino         | ok       | ok       | ok       | —   | —    | ok   | ok   | —    |
| Coach          | ok       | ok       | ok       | ok  | —    | ok   | ok   | —    |
| Perfil         | ok       | ok       | —        | —   | —    | —    | —    | —    |
| Perfil público | ok       | ok       | ok       | —   | ok   | —    | ok   | ok   |

- ⚠ = linhas "Maiores contribuições" do card do Score cortadas dentro do card; corrigido no #454.
- ¹ = a tabela de histórico do DNA rola dentro do próprio contêiner, por projeto.
- "—" = largura não medida nessa página; todas as páginas foram medidas a 360, 390 e 1440 px.
- Critério de "ok": nenhuma rolagem horizontal da página e nenhum conteúdo além da viewport fora de contêineres com rolagem própria.
