import type { LegalDoc } from "../legalTypes";

/** Política de Privacidade — pt-BR (versão 2027-01-02). Só descreve o que o CS2 INSIGHTS faz hoje. */
export const privacyPtBR: LegalDoc = {
  title: "Política de Privacidade",
  intro:
    "Esta Política de Privacidade explica, de forma detalhada e transparente, como o CS2 INSIGHTS trata as informações das pessoas que utilizam a plataforma: quais dados são tratados, para que servem, como são processados, com quem podem ser compartilhados, por quanto tempo são mantidos e como você pode exercer os seus direitos. Ela foi escrita para refletir o funcionamento real do serviço e segue o Regulamento Geral sobre a Proteção de Dados da União Europeia (RGPD/GDPR) e, para usuários no Brasil, a Lei Geral de Proteção de Dados Pessoais (LGPD, Lei n.º 13.709/2018).",
  sections: [
    {
      h: "1. Introdução e finalidade desta política",
      p: [
        "O CS2 INSIGHTS é uma plataforma de análise de desempenho para jogadores e equipes de Counter-Strike 2. Para entregar análises, estatísticas, recomendações de treino e ferramentas de equipe, precisamos tratar alguns dados pessoais. Esta política existe para que você saiba exatamente o que acontece com esses dados.",
        "Procuramos tratar apenas o necessário para cada finalidade, manter os dados seguros e dar a você controle sobre as suas informações. Sempre que um tratamento depender do seu consentimento, você poderá retirá-lo a qualquer momento, sem prejuízo do uso do restante do serviço.",
        "Se alguma parte desta política não estiver clara, recomendamos que entre em contato pelos canais indicados na seção 27 antes de continuar a utilizar o serviço.",
      ],
    },
    {
      h: "2. Identificação do serviço e escopo",
      p: [
        "Esta política se aplica ao aplicativo web CS2 INSIGHTS, disponível em gamepro.network, aos e-mails enviados pelo serviço e à extensão de navegador CS2 INSIGHTS — Match Importer. Ela também se aplica às páginas públicas que você decidir ativar, como o perfil público de jogador e o perfil público de time.",
        "Ela não se aplica a sites e serviços de terceiros, mesmo quando acessados a partir do CS2 INSIGHTS, como a Steam, a FACEIT, a Gamers Club ou sites de cursos. Esses serviços têm as suas próprias políticas, que recomendamos que você leia.",
        "Esta política também se aplica à GamePro Academy (gamepro.academy), a plataforma de cursos e treinamentos da GamePro, e ao HUB ID, a identidade global do ecossistema GamePro (id.gamepro.gg), conforme as seções 31 e 32.",
      ],
    },
    {
      h: "3. Dados pessoais que podem ser tratados",
      p: [
        "Os dados tratados dependem das funcionalidades que você utiliza. De forma resumida, podem ser tratados:",
        "• dados de cadastro e identificação da conta;",
        "• dados de utilização da plataforma e dados técnicos de segurança;",
        "• dados das partidas de Counter-Strike 2 que você envia ou importa, incluindo os arquivos de demonstração (.dem);",
        "• dados derivados das análises, como estatísticas, CS2 PRO Score, Player DNA e métricas de armas e mapas;",
        "• dados das contas externas que você decidir vincular (Steam, FACEIT, Gamers Club);",
        "• conteúdos que você escreve, como mensagens para o AI Coach, comentários e informações de times;",
        "• preferências de comunicação, incluindo o consentimento para receber e-mails de novidades.",
        "Não pedimos nem tratamos intencionalmente dados sensíveis, como origem racial ou étnica, convicções religiosas, opiniões políticas, dados de saúde ou orientação sexual. Pedimos que você não inclua esse tipo de informação em textos livres, como mensagens ao Coach ou descrições de times.",
      ],
    },
    {
      h: "4. Dados de cadastro e identificação",
      p: [
        "Para criar uma conta, você informa um endereço de e-mail e uma senha. A senha é armazenada pelo serviço de autenticação apenas em forma de hash criptográfico; nós não temos acesso ao seu valor original.",
        "Você também pode informar nome de exibição, nickname, país, nível atual, plataforma principal, objetivo competitivo, idioma e foto de perfil. Esses dados servem para personalizar a experiência, apresentar o seu perfil e, quando você ativar, mostrar o seu perfil público.",
        "### Dados de acesso",
        "Para segurança da conta e prevenção de abusos, registramos o endereço IP usado na criação da conta e o do último acesso. O endereço IP é obtido apenas a partir do cabeçalho fornecido pela nossa infraestrutura de rede e nunca é exibido publicamente.",
      ],
    },
    {
      h: "5. Dados de utilização da plataforma",
      p: [
        "Durante o uso do serviço são gerados registros técnicos, como datas de acesso, envios de arquivos, estados de processamento, eventos de envio de e-mail, notificações exibidas na central de notificações e registros de auditoria de ações administrativas.",
        "Esses registros são usados para operar o serviço, diagnosticar falhas, proteger as contas contra uso indevido e cumprir obrigações legais. Não utilizamos ferramentas de publicidade comportamental nem vendemos dados de utilização.",
        "### Inatividade",
        "Contas sem acesso por longos períodos podem ser marcadas como inativas: enviamos um aviso por e-mail após 23 dias sem acesso e a conta é desativada após 30 dias. Uma conta desativada pode ser reativada pelo próprio jogador com o envio de uma nova demo válida. Contas criadas há menos de 30 dias e contas de administração não são afetadas por essa regra.",
      ],
    },
    {
      h: "6. Dados de partidas de Counter-Strike 2",
      p: [
        "O núcleo do CS2 INSIGHTS é a análise de partidas. Quando você envia ou importa uma partida, tratamos os dados contidos na gravação, como mapa, placar, rodadas, eventos de combate, posições, utilitários e equipamento.",
        "Uma partida envolve outros jogadores. A gravação contém os nicknames e os identificadores Steam (SteamID) de todos os participantes. Esses dados são usados apenas para reconstruir a partida e identificar qual dos jogadores é você; não criamos perfis de terceiros a partir das partidas enviadas por outra pessoa.",
        "A identificação do jogador numa partida é feita pelo SteamID verificado da sua conta, nunca apenas pelo nickname.",
      ],
    },
    {
      h: "7. Arquivos de demonstração (.dem) enviados pelos usuários",
      p: [
        "Os arquivos .dem são enviados por você, diretamente na página de envio ou pela extensão Match Importer, que apenas transfere arquivos de partidas suas para o fluxo normal de envio do CS2 INSIGHTS.",
        "Antes do processamento, o arquivo é validado (formato, tamanho e cabeçalho de demo de CS2) e identificado por uma impressão digital SHA-256, o que evita duplicidades. Os arquivos são guardados em armazenamento privado e processados por um serviço dedicado de leitura de demos.",
        "Envie apenas gravações que você tem o direito de usar. Arquivos comprimidos são descompactados somente para leitura e com limites de tamanho.",
      ],
    },
    {
      h: "8. Dados derivados das análises de partidas",
      p: [
        "A partir das partidas processadas, o CS2 INSIGHTS calcula dados derivados: estatísticas por partida e por período, tendências, pontos fortes e pontos a melhorar, recomendações de treino e comparações com as suas próprias partidas anteriores.",
        "Esses dados derivados são associados à sua conta e só ficam visíveis para outras pessoas quando você ativa o perfil público ou quando eles fazem parte de funcionalidades de time das quais você participa.",
      ],
    },
    {
      h: "9. Estatísticas, desempenho e Player DNA",
      p: [
        "O CS2 PRO Score e o Player DNA são indicadores internos calculados a partir das suas partidas. São ferramentas de apoio ao treino: não representam avaliações profissionais, não são calibrados contra populações externas e não produzem efeitos jurídicos sobre você.",
        "Você pode decidir se esses indicadores aparecem no seu perfil público. Quando o perfil público está desativado, eles continuam visíveis apenas para você.",
      ],
    },
    {
      h: "10. Informações de armas, mapas, rodadas e jogadores",
      p: [
        "As análises incluem informações sobre armas utilizadas, desempenho por mapa, resultados por rodada e duelos com outros jogadores da partida. Esses dados vêm exclusivamente das gravações enviadas e são usados para montar as telas de análise, os mapas de calor e o Arsenal.",
        "Quando outro jogador aparece numa análise sua, ele é identificado apenas pelos dados presentes na própria gravação (como o nickname daquela partida).",
      ],
    },
    {
      h: "11. Dados de contas externas: Steam, FACEIT e Gamers Club",
      p: [
        "### Steam",
        "A vinculação com a Steam usa o login oficial da Steam (OpenID). Recebemos o seu SteamID confirmado e dados públicos do perfil. Não recebemos nem armazenamos a sua senha da Steam. O SteamID vinculado é o principal identificador da sua identidade nas partidas e, por regra do serviço, não pode ser trocado pelo próprio usuário depois de vinculado.",
        "### FACEIT",
        "Se você usar o login FACEIT, recebemos os dados de identificação autorizados por você nesse login. A importação de demos da FACEIT pela extensão não usa APIs privadas, cookies ou senhas: ela só aproveita o download que você mesmo iniciou no site da FACEIT.",
        "### Gamers Club",
        "A importação de partidas da Gamers Club acontece pela extensão, dentro da sua própria sessão no site, e só sai da extensão o seu identificador e o seu SteamID na plataforma, usados para confirmar que as partidas são suas.",
      ],
    },
    {
      h: "12. Funcionamento da extensão Chrome Match Importer",
      p: [
        "A extensão CS2 INSIGHTS — Match Importer é opcional. Ela ajuda a trazer demos das suas partidas da Steam, da Gamers Club e da FACEIT para o CS2 INSIGHTS, sempre a partir de uma ação sua.",
        "• Não lê senhas, não guarda cookies e não envia tokens de sessão ao CS2 INSIGHTS.",
        "• Funciona apenas nos endereços necessários de cada plataforma e no próprio CS2 INSIGHTS.",
        "• Ofertas de download da FACEIT ficam apenas na memória da sessão do navegador, por até 15 minutos.",
        "• Os arquivos seguem o mesmo fluxo de envio usado na página de envio, com as mesmas validações.",
        "A política específica da extensão está disponível em gamepro.network/extension-privacy.",
      ],
    },
    {
      h: "13. Dados tratados pelo AI Coach",
      p: [
        "O AI Coach e o Assistente Técnico do time respondem às suas perguntas com base nas suas métricas (ou nas métricas do time). Para isso tratamos o texto das suas mensagens, o histórico da conversa e um resumo estruturado das suas estatísticas.",
        "As conversas ficam associadas à sua conta e podem ser apagadas por você a qualquer momento. Os treinadores IA são personagens fictícios e não têm ligação com pessoas reais.",
      ],
    },
    {
      h: "14. Processamento por provedores de inteligência artificial",
      p: [
        "As respostas são geradas por um modelo de linguagem da Anthropic (Claude). Se a Anthropic estiver indisponível, o pedido é atendido por um modelo acessado por meio da OpenRouter, que o encaminha a provedores de inferência. Enviamos a pergunta e o resumo de métricas necessário para a resposta; não enviamos o seu e-mail, a sua senha nem identificadores da sua conta.",
        "As respostas podem conter erros e devem ser lidas como sugestões de treino. Não tomamos decisões automatizadas que produzam efeitos jurídicos sobre você com base nessas respostas.",
      ],
    },
    {
      h: "15. Infraestrutura, armazenamento e processamento",
      p: [
        "O CS2 INSIGHTS funciona sobre fornecedores de infraestrutura que tratam dados em nosso nome:",
        "• Lovable Cloud: hospedagem do aplicativo, banco de dados, autenticação e armazenamento de arquivos;",
        "• Cloudflare: rede de entrega e execução do aplicativo;",
        "• Railway: serviço dedicado de leitura das demos;",
        "• Anthropic: modelo de linguagem principal do AI Coach (Claude);",
        "• OpenRouter: acesso ao modelo de linguagem alternativo do AI Coach;",
        "• Hostinger: envio de e-mails transacionais (confirmações e avisos);",
        "• Sender.net: envio de e-mails de novidades, apenas para quem consentiu.",
      ],
    },
    {
      h: "16. Segurança da informação",
      p: [
        "Adotamos medidas técnicas e organizacionais proporcionais ao risco: conexões cifradas, regras de acesso por linha no banco de dados, funções de servidor que conferem a identidade de quem faz cada pedido, segredos guardados fora do código, validação de arquivos enviados e registros de auditoria para ações administrativas.",
        "Nenhum sistema é totalmente imune a incidentes. Se ocorrer um incidente de segurança que possa afetar os seus dados, tomaremos as medidas necessárias para contê-lo e faremos as comunicações exigidas pela legislação aplicável.",
      ],
    },
    {
      h: "17. Controle de acesso e permissões",
      p: [
        "Cada pessoa só acessa os seus próprios dados privados. Dados de time ficam acessíveis aos membros do time, conforme os papéis e permissões definidos pelo dono e pelo técnico.",
        "O acesso administrativo é restrito a um número reduzido de administradores, para suporte, segurança e moderação, e as ações administrativas relevantes ficam registradas.",
      ],
    },
    {
      h: "18. Cookies e tecnologias semelhantes",
      p: [
        "No CS2 INSIGHTS, na GamePro Academy e no HUB ID, utilizamos apenas armazenamento estritamente necessário: a sessão de login, o idioma escolhido e preferências de interface, guardados no seu navegador. Não utilizamos cookies de publicidade nem de rastreamento de terceiros.",
        "A nossa infraestrutura de rede pode usar cookies técnicos de segurança, necessários para proteger o serviço contra tráfego abusivo.",
        "Nos sites gamepro.gg e lobby.gamepro.gg, usamos também o Google Analytics para saber quais páginas são visitadas e de onde vêm as visitas. Ele grava cookies no seu navegador (com nomes que começam por _ga) e envia ao Google dados técnicos, como endereço IP, navegador e página visitada. Esses dados não são usados para anúncios.",
        "Na União Europeia, no Espaço Econômico Europeu, no Reino Unido e na Suíça, ou quando não conseguimos identificar o país, o Google Analytics só é ativado depois que você aceita. Nos demais países ele fica ativo por padrão, com base no nosso interesse legítimo em medir a audiência, e você pode desligá-lo quando quiser.",
        "Você pode mudar a sua escolha a qualquer momento em “Preferências de cookies”, no rodapé do gamepro.gg ou na página de regras do Lobby. A escolha vale para os dois sites e fica guardada por seis meses no cookie gp_consent. Se você assinar o Passe GamePro a partir do gamepro.gg com a medição ativa, as etapas da assinatura também são contadas no Google Analytics, sem nome nem e-mail.",
      ],
    },
    {
      h: "19. Comunicações por e-mail",
      p: [
        "Enviamos e-mails de serviço necessários para o funcionamento da conta, como confirmação de cadastro, redefinição de senha, avisos de inatividade, avisos de conta e notificações de time. Esses e-mails fazem parte do serviço e não dependem de consentimento de marketing.",
        "E-mails de novidades, dicas de treino e informações do CS2 INSIGHTS são enviados apenas a quem ativou essa opção (seção 21).",
      ],
    },
    {
      h: "20. Integração com Sender.net",
      p: [
        "A lista de e-mails de novidades é gerida no Sender.net. Quando você ativa a opção, o seu e-mail e o seu idioma são sincronizados com um grupo do idioma correspondente. Quando você desativa, o seu contato é retirado desses grupos no ciclo seguinte de sincronização.",
        "A sincronização não dispara automações nem campanhas por si só. Se a sua conta for excluída ou anonimizada, o consentimento é apagado e o contato é removido do Sender.net.",
      ],
    },
    {
      h: "21. Consentimento e preferências de marketing",
      p: [
        "No cadastro, a opção “Receber as novidades por e-mail” é apresentada já marcada; você pode desmarcá-la antes de criar a conta. No perfil, o card “Novidades por e-mail” permite ativar ou desativar a opção a qualquer momento, e mostra a data da última decisão.",
        "Cada ativação e desativação é registrada com a versão do texto apresentado e a data. Para contas antigas que ainda não fizeram nenhuma escolha, nada é registrado até que a pessoa confirme ou desative a opção no perfil.",
        "Desativar as novidades não afeta o restante do serviço nem os e-mails de serviço.",
      ],
    },
    {
      h: "22. Compartilhamento de dados com prestadores de serviços",
      p: [
        "Compartilhamos dados apenas com os prestadores listados na seção 15, na medida necessária para prestar o serviço, e com as plataformas externas quando você usa o login ou a vinculação com elas.",
        "Não vendemos dados pessoais. Podemos divulgar dados quando exigido por lei, por ordem de autoridade competente ou para proteger direitos, a segurança do serviço e dos usuários.",
        "Informações do seu perfil público e do perfil público do seu time só ficam visíveis a terceiros quando essas páginas estão ativadas.",
      ],
    },
    {
      h: "23. Transferências internacionais de dados",
      p: [
        "Alguns prestadores podem tratar dados fora do Espaço Económico Europeu ou fora do Brasil. Nesses casos, as transferências se apoiam nos mecanismos previstos no RGPD e na LGPD, como decisões de adequação ou cláusulas contratuais-padrão adotadas pelos próprios prestadores.",
      ],
    },
    {
      h: "24. Prazos de retenção",
      p: [
        "Mantemos os dados apenas pelo tempo necessário para as finalidades descritas:",
        "• conta, perfil, partidas, demos e análises: enquanto a conta existir;",
        "• conversas com o Coach: enquanto a conta existir, ou até você apagá-las;",
        "• endereços IP de criação e último acesso: até 180 dias;",
        "• dados de um time dissolvido: apagados 30 dias após a dissolução;",
        "• avisos de mudanças de time já enviados: apagados após 30 dias;",
        "• fila de sincronização de e-mails de novidades: itens concluídos apagados após 90 dias;",
        "• registros de segurança, auditoria e consentimento: pelo tempo necessário à segurança e ao cumprimento de obrigações legais.",
      ],
    },
    {
      h: "25. Exclusão de dados",
      p: [
        "Quando uma conta é excluída, os dados pessoais associados a ela são apagados. Partidas compartilhadas com outros jogadores continuam disponíveis para eles, com as referências à conta excluída anonimizadas.",
        "Alguns registros de integridade do processamento de partidas não podem ser apagados por razões técnicas e de auditoria. Nesses casos, a conta é anonimizada: o e-mail é substituído, e o perfil, os endereços IP e os consentimentos são apagados, de forma que os registros remanescentes deixam de identificar a pessoa.",
      ],
    },
    {
      h: "26. Direitos dos titulares",
      p: [
        "Nos termos do RGPD e da LGPD, você tem o direito de:",
        "• confirmar a existência de tratamento e acessar os seus dados;",
        "• corrigir dados incompletos, inexatos ou desatualizados;",
        "• pedir a eliminação dos dados, quando aplicável;",
        "• pedir a portabilidade dos dados;",
        "• pedir a limitação do tratamento ou opor-se a ele, quando aplicável;",
        "• retirar consentimentos a qualquer momento;",
        "• obter informações sobre com quem os dados são compartilhados;",
        "• apresentar reclamação à autoridade de proteção de dados: CNPD (Portugal) ou ANPD (Brasil).",
      ],
    },
    {
      h: "27. Como exercer os direitos de privacidade",
      p: [
        "Muitas escolhas podem ser feitas diretamente no aplicativo: editar o perfil, ativar ou desativar o perfil público, ativar ou desativar as novidades por e-mail e apagar conversas do Coach.",
        "Para os demais pedidos, use o formulário da página Tutorial e Suporte do CS2 INSIGHTS ou escreva para support@gamepro.network a partir do e-mail da sua conta. Podemos pedir informações adicionais para confirmar a sua identidade antes de atender um pedido. Respondemos dentro dos prazos legais.",
      ],
    },
    {
      h: "28. Proteção de menores",
      p: [
        "O CS2 INSIGHTS destina-se a pessoas com pelo menos 13 anos. Entre 13 e 18 anos, o uso depende do consentimento e da supervisão dos pais ou responsáveis legais.",
        "Se tomarmos conhecimento de que uma conta pertence a uma criança abaixo da idade mínima, ou de que um menor utiliza o serviço sem o consentimento necessário, poderemos suspender a conta e apagar os dados correspondentes.",
      ],
    },
    {
      h: "29. Alterações desta política",
      p: [
        "Esta Política poderá ser atualizada periodicamente para refletir mudanças nos serviços, nas práticas de tratamento de dados ou na legislação aplicável. A versão vigente estará disponível nesta página. Recomendamos sua consulta regular para acompanhar eventuais alterações.",
      ],
    },
    {
      h: "30. Disposições finais",
      p: [
        "Esta política deve ser lida em conjunto com os Termos de Uso. As versões desta política nos cinco idiomas do CS2 INSIGHTS têm o mesmo conteúdo.",
        "Se alguma disposição desta política for considerada inválida, as demais continuam em vigor.",
      ],
    },
    {
      h: "31. GamePro Academy: dados tratados",
      p: [
        "A GamePro Academy (gamepro.academy), plataforma de cursos e treinamentos do ecossistema GamePro, também segue esta política. Ela funciona com infraestrutura própria e um banco de dados separado do CS2 INSIGHTS.",
        "Na Academy podem ser tratados:",
        "• dados de conta e cadastro, como nome, e-mail, idioma preferido e, quando informado, país;",
        "• dados de acesso e segurança, como sessões, registros de login, confirmações de e-mail e verificações;",
        "• progresso de estudo: cursos e aulas iniciados e concluídos, ponto em que você parou e datas de acesso;",
        "• preferências na plataforma e mensagens enviadas ao suporte.",
        "Finalidades. Usamos esses dados para criar e proteger a sua conta, liberar os cursos aos quais você tem acesso, salvar e exibir o seu progresso em qualquer dispositivo, sugerir a próxima aula, enviar e-mails transacionais (como confirmação de cadastro e redefinição de senha), prestar suporte, prevenir abusos e melhorar os cursos com base em estatísticas agregadas de uso.",
        "Vídeos. As aulas em vídeo podem ser exibidas por players de terceiros, como o Dailymotion. Ao carregar ou reproduzir um vídeo, o provedor pode receber dados técnicos do seu dispositivo (como endereço IP, navegador e dados de reprodução) e usar cookies ou tecnologias semelhantes, conforme a política de privacidade dele.",
        "Separação do CS2 INSIGHTS. O progresso e a atividade na Academy não alimentam o CS2 PRO Score, o Player DNA, as métricas nem o contexto do AI Coach do CS2 INSIGHTS. Da mesma forma, as suas demos, estatísticas e análises do CS2 INSIGHTS não são compartilhadas com a Academy; o CS2 INSIGHTS pode apenas recomendar aulas e mostrar links para elas.",
        "Retenção e exclusão. Os dados da Academy ficam guardados enquanto a sua conta existir. Quando a conta é excluída, os dados de cadastro e o progresso são apagados ou anonimizados, salvo o que precisar ser mantido por obrigação legal, segurança ou defesa de direitos, pelos prazos necessários. Cópias de segurança são substituídas em ciclos regulares.",
        "Os direitos descritos nas seções 26 e 27 valem igualmente para os dados da Academy e podem ser exercidos pelos mesmos canais.",
      ],
    },
    {
      h: "32. HUB ID: identidade global GamePro",
      p: [
        "O HUB ID é a conta única do ecossistema GamePro, gerenciada em id.gamepro.gg e usada para entrar nos produtos GamePro — como o CS2 INSIGHTS, a GamePro Academy e o Lobby — à medida que cada produto passa a utilizá-lo. Esta seção explica quais dados o HUB ID trata e como eles circulam entre os produtos.",
        "No HUB ID podem ser tratados:",
        "• dados de identificação: nome, e-mail, identificador GamePro de 6 caracteres, país e idioma;",
        "• dados de autenticação e segurança: senha (guardada apenas em forma cifrada, nunca em texto legível), fatores de verificação em duas etapas, chaves de acesso, sessões, dispositivos e registros de login com data, hora e endereço IP;",
        "• dados de acesso: produtos e funcionalidades liberados para a sua conta, funções e permissões;",
        "• dados de planos e assinaturas, quando houver: produto contratado, situação, período e histórico de cobranças.",
        "Finalidades. Tratamos esses dados para permitir o login único, verificar a sua identidade, proteger a conta contra acessos indevidos e fraudes, controlar o acesso a cada produto, manter registros de segurança e auditoria, gerenciar planos e assinaturas e cumprir obrigações legais.",
        "O que cada produto recebe. Quando você entra em um produto com o HUB ID, o produto recebe apenas o necessário para identificar você e aplicar as permissões: o identificador da conta, nome, e-mail, idioma, país e as permissões de acesso daquele produto. A sua senha e os seus fatores de verificação nunca são enviados aos produtos.",
        "O que não circula. Os dados próprios de cada produto ficam nele: as demos, estatísticas, análises e conversas com o AI Coach do CS2 INSIGHTS não são enviadas à Academy nem ao HUB ID, e o progresso de cursos da Academy não é enviado ao CS2 INSIGHTS. Contas não são unidas automaticamente só porque usam o mesmo e-mail.",
        "Pagamentos. Quando houver cobrança, os dados do cartão são informados diretamente ao provedor de pagamentos (Stripe), que os trata conforme a política de privacidade dele. A GamePro recebe apenas o necessário para gerenciar a assinatura, como situação do pagamento, valores, datas, bandeira e os últimos dígitos do cartão.",
        "Retenção. Os dados do HUB ID ficam guardados enquanto a conta existir. Registros de segurança e auditoria podem ser mantidos por mais tempo, pelo prazo necessário para proteger a conta e o ecossistema, e dados de cobrança pelos prazos exigidos pela legislação fiscal e contábil. Ao excluir o HUB ID, o acesso a todos os produtos ligados a ele é encerrado, e os dados de cada produto seguem as regras de exclusão desse produto.",
        "Você pode consultar e corrigir os seus dados no painel do HUB ID e exercer os demais direitos descritos nas seções 26 e 27 pelos mesmos canais.",
      ],
    },
  ],
};
