# VGL Admin 1.0 — CS2 PRO Command Center

Data: 2026-12-02. Ponto de partida: `main` `cff4db64`.

## 1. Auditoria (estado anterior)

- **Shell:** `AdminShell.tsx` com cabeçalho e barra horizontal de 9 abas com rolagem lateral. A marca `Brand` quebrava em quatro linhas ("CS2 / PRO / AI / COACH"), porque o cabeçalho a comprimia.
- **Chips:** "ADMINISTRAÇÃO" e "MASTER ADMIN" ficavam colados à marca.
- **Guarda:** `/admin/route.tsx`, avaliada no servidor e fail-closed. `getAdminSession` → `resolveAdmin`; o modelo é um único `admin_master`.
- **Validação no servidor:** toda server function revalida o acesso com `resolveAdmin` ou `requireMaster`.

| Item (antes)        | Rota                         | Função                                                                                     | Componente                                          | API / serviço                                                                                                                                           | Situação                                   | Classe                | Grupo novo                                               |
| ------------------- | ---------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------- | -------------------------------------------------------- |
| Visão geral         | `/admin`                     | contagem de usuários, e-mail de suporte, últimos acessos                                   | `admin/index.tsx`, `SupportEmailCard`               | `getAdminOverview`, `getSupportEmailStatus`, `sendSupportEmailTest`                                                                                     | funcional, em produção                     | Essencial             | Command Center → Visão geral (o e-mail foi para Sistema) |
| Usuários            | `/admin/users`               | lista, busca, filtro de role e status, ações em massa, criar, detalhe em modal com 11 abas | `users.tsx`, `UserDetailDialog`, `CreateUserDialog` | `listAdminUsers`, `bulkSetAdminUserStatus`, `getAdminUserDetail`, `updateAdminUser`, `setAdminUserStatus`, `resetAdminUserPassword`, `createPlayerUser` | funcional                                  | Essencial             | Gestão de usuários                                       |
| Pipeline de demos   | `/admin/pipeline`            | contagens, 50 jobs, reprocessar, limpeza de retenção                                       | `pipeline.tsx`                                      | `getAdminPipelineOverview`, `adminRetryDemoJob`, `adminCleanupDemos`                                                                                    | funcional                                  | Operacional           | Operações                                                |
| E2E de demo real    | `/admin/demo-e2e`            | preflight do worker e execução E2E com demo real                                           | `demo-e2e.tsx`                                      | `getDemoE2EPreflight`, `runDemoE2E`, `submitDemo`                                                                                                       | funcional, ferramenta interna              | Diagnóstico           | Operações (marcada como Diagnóstico)                     |
| Staging forense R5  | `/admin/r5-forensic`         | preflight R5.8 somente leitura e transporte privado                                        | `r5-forensic.tsx`                                   | funções R5 (server-only)                                                                                                                                | funcional, ferramenta interna              | Diagnóstico / staging | Engenharia e diagnóstico (marcada como Staging)          |
| Steam Match History | `/admin/steam-history-probe` | prova da API de histórico (fase 1 do auto-import)                                          | `steam-history-probe.tsx`                           | probe server-only                                                                                                                                       | funcional, ferramenta interna              | Experimental          | Engenharia e diagnóstico (marcada como Diagnóstico)      |
| Browser Memory Lab  | `/admin/memory-lab`          | laboratório sintético                                                                      | `memory-lab.tsx`                                    | —                                                                                                                                                       | só aparece com a flag `clientDemMemoryLab` | Experimental          | Engenharia e diagnóstico (Laboratório, mesma flag)       |
| Catálogo de cursos  | `/admin/catalog`             | aulas, trilhas, importação                                                                 | `catalog.tsx`                                       | funções do catálogo                                                                                                                                     | funcional                                  | Administrativo        | Produto e conteúdo                                       |
| Notificações        | `/admin/notifications`       | campanhas in-app, públicos, métricas                                                       | `notifications.tsx`, `NotificationAdmin`            | `getNotificationAdminContext` etc.                                                                                                                      | funcional                                  | Administrativo        | Command Center                                           |
| Audit Log           | `/admin/audit`               | histórico de ações administrativas                                                         | `audit.tsx`                                         | `listAuditLogs`                                                                                                                                         | funcional                                  | Administrativo        | Sistema                                                  |

- **Removido ou oculto:** nada. Nenhuma ferramenta foi considerada obsoleta. As que têm nome de teste ou staging continuam acessíveis e agora carregam o rótulo do tipo de ambiente.
- **Não existe no backend:** convites, papéis além de `admin_master`/`player`, assinaturas e planos, bloqueio diferente de "inativo" e histórico de logins. Por isso não ganharam menu, coluna nem filtro; nada foi inventado.

## 2. Pesquisa e direção

- **Fontes lidas:** Eleken (admin dashboard UI) e AdminLTE (_Admin Dashboard Design 2026_), mais buscas sobre sidebar, command palette e filtros de tabela.
- **Não acessíveis por aqui:** as páginas do Dribbble e do Reddit (bloqueio da ferramenta ou conteúdo vazio).
- **Princípios adotados:**
  - a pergunta do dia fica no topo esquerdo e em destaque ("Situação da plataforma");
  - cor é canal de estado, e a cor da marca fica no "chrome";
  - todo KPI tem base explícita (ex.: taxa de sucesso "de N jobs finalizados");
  - sidebar fixa de 240–256 px, recolhível a ícones, e drawer no celular;
  - command palette com Ctrl/⌘+K;
  - filtros e ordenação no servidor, com estado na URL;
  - ações destrutivas confirmadas, e as irreversíveis só no detalhe;
  - contraste WCAG.
- **Direção:** "Command Center" = VGL do produto (grade tática, painéis `surface-panel`, lima como marca) com papel próprio de console. Ciano = informação técnica e diagnóstico; laranja = atenção ou staging; vermelho = falha; verde = estado positivo.

## 3. Arquitetura de navegação (implementada)

- **Command Center:** Visão geral, Notificações.
- **Gestão de usuários:** Todos, Jogadores ativos, Usuários inativos, Administradores. Os três últimos são filtros reais da lista, na URL.
- **Operações:** Pipeline de demos (badge com o número de demos na fila ou processando), E2E de demo real (Diagnóstico).
- **Engenharia e diagnóstico:** Staging forense R5 (Staging), Steam (Diagnóstico), Memory Lab (Laboratório, com flag).
- **Produto e conteúdo:** Catálogo de cursos.
- **Sistema:** E-mail e suporte (página nova; o card saiu da visão geral), Audit Log.

**Master Admin:** não ganhou grupo. O produto tem um único papel administrativo, e o papel aparece como chip no topo da sidebar.

**Elementos de navegação:**

- sidebar recolhível, com estado salvo no navegador e tooltips quando recolhida;
- breadcrumbs com o selo do tipo de ambiente;
- selo de ambiente pelo host (Produção, Pré-visualização ou Local);
- command palette (páginas, buscar usuários, criar usuário, voltar ao produto).

Fonte única: `src/components/admin/adminNav.ts`.

## 4. Design system (`src/components/admin/AdminKit.tsx`)

- **Componentes:**
  - `AdminPanel` (superfície única);
  - `KpiTile` (valor real, rótulo e base);
  - `HealthPill` e `StatusDot` (estado com texto e ícone, nunca só cor; pulsa só com atividade real);
  - `EnvBadge` (Produção, Diagnóstico, Staging, Laboratório);
  - `AdminSkeleton`;
  - `worstHealth()`: o pior estado vence, e um "sem evidência" nunca vira verde.
- **Selos de usuário:** `UserBadges.tsx` (status com ponto e texto; função com ícone para o admin).
- **Movimento:** passa o mouse, entrada da faixa de jobs e pulso de atividade. Tudo desligado com `prefers-reduced-motion`.

## 5. Command Center (`/admin`)

Usa só funções que já existiam: nenhuma consulta nova e nenhuma escrita.

- **Situação da plataforma:** worker do parser (`/health` + `/version`), fila de demos e e-mail de suporte. Consulta em erro ou carregando = "sem evidência".
- **Usuários:** cinco KPIs, cada um levando à lista filtrada.
- **Operações:**
  - processadas, em andamento, falhas (com quantas nas últimas 24 h dentro dos últimos 50 jobs);
  - taxa de sucesso = processadas / (processadas + falhas), calculada só a partir das contagens reais.
- **Faixa dos últimos 50 jobs** e lista dos 6 mais recentes.
- **Alertas que pedem ação:** só a partir de evidência (worker fora, parser indisponível, falhas em 24 h, e-mail sem autorização, contas inativas).
- **Atividade:** últimos acessos, com link para o perfil, e eventos administrativos do audit log.

## 6. Gestão de usuários

- **Lista (`/admin/users`):**
  - busca com debounce; filtros de função, status e janela de cadastro (7, 30 ou 90 dias);
  - visões rápidas; ordenação por usuário, e-mail, cadastro e último acesso; tamanho da página (10, 20 ou 50); limpar filtros;
  - tudo na URL e executado no servidor;
  - estados de carregamento (skeleton), vazio, sem resultado e erro;
  - tabela no desktop e cartões no celular.
- **Mudança de backend (aditiva, opcional):** `listAdminUsers` aceita `sort` (lista branca `ADMIN_USER_SORTS`), `dir` e `createdSinceDays`.
  - Sem esses campos, o comportamento é o anterior.
  - Autorização inalterada (`resolveAdmin`), e o contrato de saída é o mesmo.
  - **Motivo:** ordenar ou filtrar só a página visível daria resultado errado.
- **Ações preservadas:** em massa (só jogadores, com confirmação e resultado por usuário), criar usuário, editar, ativar/desativar (com confirmação; nunca no próprio admin) e redefinir senha (com confirmação).
- **Perfil (`/admin/users/$userId`):** página própria, com URL compartilhável, que reaproveita o `UserDetailDialog` em `variant="page"`.
  - Mesmos dados, mutações e confirmações.
  - Hero com avatar, nome, e-mail e status.
  - Abas verticais no desktop e barra de ações fixa no rodapé.

## 7. Não modificado

- Parser, worker, bridge, pipeline, filas, banco, edge functions, DNA, métricas, rating, Arsenal, Coach/OpenRouter, autenticação, autorização, storage, secrets e infraestrutura.
- As telas de Pipeline, E2E, R5, Catálogo, Steam, Notificações e Audit mudaram só pela moldura (shell, breadcrumbs, selo de ambiente). A lógica delas está intocada.

## 8. Testes

- `src/lib/__tests__/vglAdmin.test.tsx` cobre:
  - toda rota do menu existe;
  - nenhuma ferramenta sumiu;
  - selos de staging e diagnóstico;
  - breadcrumbs e atalhos;
  - saúde só com evidência;
  - o Command Center só lê;
  - lista branca da URL e da ordenação;
  - ações em massa e confirmações preservadas;
  - chaves nos 5 idiomas.
- Ajustes: `campaigns41`, `vgl3Density` e `vgl4Rest` (o KPI agora é o `KpiTile` compartilhado).
