# Cadastro, aceite dos Termos e documentos legais (Missão E)

PR #563 (`b68f3ff7`). Migration `20261210100000_terms_acceptance` aplicada e registrada em
2026-12-10. Deploy `580470f5`, bundle `index-B8dUjOto`.

## Decisões do dono (registradas nesta conversa)

- Caixa de novidades **marcada por padrão**, como pede o Adendo. O dono aceitou o risco LGPD/GDPR.
- Caixa dos Termos de Uso **marcada por padrão**, separada da caixa de novidades.
- Publicação e migrations: autorização permanente do dono (24/11, reafirmada em 09/12).

## O que mudou

- **/register**:
  - "Receber as novidades por e-mail." (marcada; desmarcar nunca impede o cadastro);
  - um separador;
  - "Concordo com os Termos de Uso" (marcada, obrigatória: sem ela o formulário e o
    `signupPrecheck` recusam).
- **Aceite dos Termos**: tabela própria `terms_acceptances` (versão `terms-2026-12-10`, data e hora,
  origem `signup`, `default_checked`), gravada por trigger a partir dos metadados do cadastro.
  - Nunca bloqueia a criação da conta.
  - Nada é inferido para contas antigas ou criadas por admin/OAuth.
  - RLS: cada um lê só o próprio aceite; RPC `my_terms_acceptance()`.
- **Perfil**: "Quero receber por e-mail novidades, dicas de treino e informações do CS2 PRO."
  - Quem nunca decidiu vê a opção ligada, mas nada é gravado até clicar em **Confirmar**; desligar
    grava a revogação.
  - Decisões já gravadas são mantidas.
  - Versão `marketing-v2-2026-12-10`.
- **Links legais** só em /login, /register, /privacy e /terms (saíram do AppShell).
- **Documentos**: Privacidade com 30 seções e Termos com 40, nos 5 idiomas, com leitura em coluna de
  72ch, sumário (lateral no desktop, recolhível no celular) e "voltar ao topo".
  - Saíram do cabeçalho, e não foram para outro lugar: a data de atualização, "Responsável GamePro
    Academy Portugal NIF e endereço…" e "Contato de privacidade site@gamepro.academy".
  - Direitos: formulário "Tutorial e Suporte" ou support@gamepro.academy.

## Validação em produção (2026-12-10)

- HTML servido: /register com as duas caixas marcadas e os textos exatos.
- /privacy com 30 seções e sumário; /terms com 40 seções e sumário.
- Links legais presentes em /login, /register, /privacy e /terms, e ausentes em /profile.
- Nenhuma ocorrência de NIF ou site@.
- /profile com o novo texto de consentimento; a decisão já gravada da conta de teste continua desligada
  (não aparece como "não decidida").
- Banco: tabela com RLS, trigger presente, funções com `search_path=''`, sem leitura anônima, sem
  insert pelo cliente e 0 linhas (nada inferido).

## Limitações

- O aceite dos Termos não é exigido no banco: isso quebraria a criação de usuários por admin e por
  OAuth. A exigência fica no formulário e no `signupPrecheck`; o registro fica no trigger.
- Um cadastro real pelo formulário publicado ainda não foi feito. Ele gravaria a primeira linha de
  `terms_acceptances`.
- O texto jurídico não foi revisado por advogado.
