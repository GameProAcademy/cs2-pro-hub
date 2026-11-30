# Coach Identity — "Meu Treinador" (coach-identity-v1)

O jogador escolhe 1 de 8 treinadores e 1 de 8 temperamentos (64 combinações). O resultado é o
**mesmo AI Coach**: mesma server function (`sendCoachMessage`), mesma chamada OpenRouter
(`openai/gpt-oss-20b`, sem fallback novo), mesmos fatos (`PLAYER_FACTS`), mesmo guard de resposta,
mesmo histórico. Não há chatbot separado, segundo histórico, chamada extra de IA nem imagem enviada ao modelo.

## Camadas do prompt

| Camada | Onde | O que muda |
|---|---|---|
| A — técnica | `coachSystemPrompt` (regras 1–34, inalteradas) | nada |
| B — treinador | `coachIdentityBlock` → `B.` | nick, IA "inspirada no nick", nunca a pessoa real |
| C — temperamento | `TEMPERAMENT_DIRECTIVES` → `C.` | tom, intensidade, ritmo, forma de cobrar/elogiar |
| D — localização | `LOCALE_VOICE` → `D.` | variedade do idioma + termos de CS2 da comunidade |
| E — jogador | `PLAYER_FACTS` + `PLAYER_ADDRESS` (inalterados) | nada |

O bloco B–D é acrescentado à **única** mensagem system (~250 tokens). Sem identidade salva o prompt é
byte a byte o anterior (teste `coachIdentity.test.tsx`). O nome real do treinador **nunca** vai ao modelo.

## Arquivos

- `src/lib/coach/identity/coachIdentity.ts` — catálogo (ids estáveis), diretivas, vocabulário, validação, tag por mensagem, flag.
- `src/lib/coachIdentity.functions.ts` — `getCoachIdentity`, `saveCoachIdentity`, `resetCoachIdentity` (sessão do usuário + RLS).
- `src/components/coach/identity/CoachPersonaAvatar.tsx` — avatar ilustrado original (brasão + emblema; sem foto, sem semelhança).
- `src/components/coach/identity/MyCoachDialog.tsx` — UI "Meu Treinador" (galeria, temperamentos, prévia fixa, salvar).
- `supabase/migrations/20261130100000_coach_identity.sql` — tabela `coach_identity`.

## Persistência

`public.coach_identity(player_id PK → player_profiles ON DELETE CASCADE, persona, temperament, version, created_at, updated_at)`,
CHECKs com as listas de ids, RLS `coach_identity_own` (`owns_player`). Tabela separada de `coach_preferences` porque
`coach_preferences.saved` controla o onboarding e "apagar preferências" remove aquela linha — escolher treinador não pode alterar nenhum dos dois.

Cada resposta grava a identidade usada em `coach_messages.context_type` (`coach=<persona>:<temperamento>:<versão>`,
logo após a versão do contexto, para nunca cair no corte de 255). O histórico lê essa tag: mensagens antigas mantêm a
identidade original; respostas anteriores à feature aparecem como o Treinador CS2 PRO padrão. Só os ids chegam ao cliente.

## Feature flag / desligamento emergencial

Não existe sistema de flags no projeto. `COACH_IDENTITY_ENABLED` em `coachIdentity.ts`: `false` esconde "Meu Treinador",
ignora identidades salvas no prompt e mostra todas as respostas como o Coach padrão. Alternativa sem deploy:
`DROP TABLE public.coach_identity` (as leituras tratam 42P01/PGRST205 como "indisponível").

## Rollback

`DROP TABLE IF EXISTS public.coach_identity;` + reverter o merge. Conversas e mensagens não são tocadas.

## Direitos de imagem e identidade

Nicks reais como referência visual com o rótulo "Treinador IA inspirado em <nick>" e nota de não afiliação. Sem fotos,
sem clonagem de voz, sem falar como a pessoa, sem atribuir carreira, times, opiniões ou endosso. Vínculos com equipes
não são armazenados (mudam com frequência).
