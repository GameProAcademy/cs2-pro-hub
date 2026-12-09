# Missão 3 · F6 — Onboarding (#552)

- **Mesmo nickname** (`src/lib/onboarding/sameNickname.ts`):
  - quando as outras 2 partidas enviadas trazem o mesmo nickname escolhido na primeira, o overlay
    pergunta "Encontramos o mesmo nickname nas outras 2 partidas. É você também?";
  - as opções são "Sim, sou eu" e "Não, quero escolher outro";
  - "Sim" confirma a mesma identidade pelo fluxo normal. "Não" abre `OnboardingIdentityChoice`.
- A identidade nunca é ligada só pelo nickname: a pergunta exige a confirmação explícita do usuário.
- `DemoPlayerIdentity.tsx` (protegido) não foi alterado. A escolha alternativa é um componente
  separado.
- **Sem "Deixar para depois"** para usuários novos: o onboarding precisa ser concluído.
- **Tela de conclusão**: um check grande animado (SVG com `@keyframes onb-draw`, respeitando
  `prefers-reduced-motion`) e o botão "Ir para o Painel". Não há mais redirecionamento automático.
- Os textos estão nos 5 idiomas.
