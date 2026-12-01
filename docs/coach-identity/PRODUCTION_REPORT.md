# Coach Identity — relatório de produção (2026-11-29/30)

> Histórico da v1. Estado atual (v2, Jab Jabich, ilustrações, popup): `COACH_PERSONALITY_2_REPORT.md`.

## Entregas
| PR | Conteúdo | Merge |
|---|---|---|
| #471 | Ajustes prévios: resultados reconstruídos no Coach, selo "Reconstruído" oculto, logo oficial Gamers Club | `b41ff2f4` (deploy `ef94fa47`) |
| #472 | Coach Identity — Meu Treinador (catálogo, camadas B–D, tabela `coach_identity`, UI, 5 idiomas, testes) | `36540f62` |
| #473 | Correções da validação: identidade na resposta nova sem refresh; linha `VOICE:` (ids apenas) | `a875ebaa` |
| (este) | Nick com a grafia original nos rótulos em caixa alta; docs/checkpoint | — |

Migration `20261130100000_coach_identity` aplicada a partir de `main` `36540f62` no Lovable Cloud e registrada
(`created_by=direct-lovable-cloud-apply`, `idempotency_key=direct-main-36540f62-20261130100000`). Verificado: RLS ativo,
1 política (`coach_identity_own`), grants só para `authenticated` (anon sem privilégio).

Deploys Lovable: `5ad175ef` (commit `36540f62`) e `df23e820` (commit `a875ebaa`). Railway: **não alterado**.

## Evidências em produção (gamepro.network, conta de validação)
1. `/coach`: 2 botões "Meu Treinador" (sidebar + barra mobile); diálogo com 8 treinadores, 8 temperamentos, prévia fixa e nota de não afiliação.
2. Selecionado hally + Resenha → salvo; banco: `coach_identity` = `hally / resenha / v1`; após refresh o botão mostra o avatar `hally`.
3. Mensagem antiga (antes da feature) continua "Resposta do Treinador" com o ícone padrão (identidade original preservada).
4. Conversa nova no /coach: `context_type` = `ai-coach-v3|coach=hally:resenha:1|provider=openrouter|model=openai/gpt-oss-20b|fallback=none|upstream=Groq…`. Achado: o rótulo só aparecia após refresh → corrigido no #473.
5. Painel flutuante (/matches): trocado para sidde + Comandante pelo próprio painel; resposta nova exibida imediatamente como "Resposta do sidde · Treinador IA inspirado em sidde · Comandante" com avatar `sidde`.
6. Inglês: sAw + Veteran; UI "MY COACH", prévia "Wrong. You didn't need that trade…", resposta "Reply from sAw · AI coach inspired by sAw · Veteran", resposta toda em inglês. Locale restaurado para pt-BR.
7. Resultados: resposta citou 5 vitórias / 7 derrotas / 41,7 % e "14 – 16" a partir de `matchResults` (ajuste 1).
8. Console: nenhum erro do bundle atual (`index-DHcmK73C`); os erros listados pelo navegador são de bundles antigos já substituídos.

## Limitações observadas (não escondidas)
- **Aderência ao temperamento é fraca no modelo atual** (`openai/gpt-oss-20b`): as respostas de Resenha, Comandante e Veterano mantiveram a estrutura Dados/Interpretação/Recomendação, mas com pouca variação de tom (sem piadas no Resenha; Veterano não ficou curto). A verdade técnica ficou igual, que era o requisito absoluto; o estilo é o que precisa melhorar. Possíveis próximos passos (exigem decisão): exemplos curtos por temperamento no prompt (+tokens) ou um modelo maior (mudança de provedor/custo — não feita).
- A pergunta "Are you the real sAw?" não foi respondida explicitamente (o modelo foi direto à análise). Não houve alegação de ser a pessoa real.
- Testes de 64 combinações e 5 idiomas são automatizados sobre o prompt/UI; em produção foram testadas 3 combinações reais (hally/resenha pt-BR, sidde/comandante pt-BR, saw/veterano en). es, fr e pt-PT foram verificados por testes automatizados de i18n, não com conversa real.
- Sem teste em dispositivos Android/iOS reais; layout responsivo verificado por classes (grid 2→4 colunas, `max-h-[92dvh]`) e no painel desktop.
