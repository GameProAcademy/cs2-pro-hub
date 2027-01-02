import type { LegalDoc } from "../legalTypes";

/** Política de Privacidade — pt-PT (versão 2027-01-02). Só descreve o que o CS2 INSIGHTS faz hoje. */
export const privacyPtPT: LegalDoc = {
  title: "Política de Privacidade",
  intro:
    "Esta Política de Privacidade explica, de forma detalhada e transparente, como o CS2 INSIGHTS trata as informações das pessoas que utilizam a plataforma: quais dados são tratados, para que servem, como são processados, com quem podem ser partilhados, por quanto tempo são mantidos e como pode exercer os seus direitos. Ela foi escrita para refletir o funcionamento real do serviço e segue o Regulamento Geral sobre a Proteção de Dados da União Europeia (RGPD/GDPR) e, para utilizadores no Brasil, a Lei Geral de Proteção de Dados Pessoais (LGPD, Lei n.º 13.709/2018).",
  sections: [
    {
      h: "1. Introdução e finalidade desta política",
      p: [
        "O CS2 INSIGHTS é uma plataforma de análise de desempenho para jogadores e equipas de Counter-Strike 2. Para entregar análises, estatísticas, recomendações de treino e ferramentas de equipa, precisamos tratar alguns dados pessoais. Esta política existe para que saiba exatamente o que acontece com esses dados.",
        "Procuramos tratar apenas o necessário para cada finalidade, manter os dados seguros e dar-lhe controlo sobre as suas informações. Sempre que um tratamento depender do seu consentimento, poderá retirá-lo a qualquer momento, sem prejuízo do uso do restante do serviço.",
        "Se alguma parte desta política não estiver clara, recomendamos que entre em contacto pelos canais indicados na secção 27 antes de continuar a utilizar o serviço.",
      ],
    },
    {
      h: "2. Identificação do serviço e âmbito",
      p: [
        "Esta política aplica-se à aplicação web CS2 INSIGHTS, disponível em gamepro.network, aos e-mails enviados pelo serviço e à extensão de navegador CS2 INSIGHTS — Match Importer. Aplica-se também às páginas públicas que decidir ativar, como o perfil público de jogador e o perfil público de equipa.",
        "Não se aplica a sites e serviços de terceiros, mesmo quando acedidos a partir do CS2 INSIGHTS, como a Steam, a FACEIT, a Gamers Club ou sites de cursos. Esses serviços têm as suas próprias políticas, que recomendamos que leia.",
        "Esta política aplica-se também à GamePro Academy (gamepro.academy), a plataforma de cursos e formações da GamePro, e ao HUB ID, a identidade global do ecossistema GamePro (id.gamepro.gg), nos termos das secções 31 e 32.",
      ],
    },
    {
      h: "3. Dados pessoais que podem ser tratados",
      p: [
        "Os dados tratados dependem das funcionalidades que utiliza. De forma resumida, podem ser tratados:",
        "• dados de registo e identificação da conta;",
        "• dados de utilização da plataforma e dados técnicos de segurança;",
        "• dados das partidas de Counter-Strike 2 que envia ou importa, incluindo os ficheiros de demonstração (.dem);",
        "• dados derivados das análises, como estatísticas, CS2 PRO Score, Player DNA e métricas de armas e mapas;",
        "• dados das contas externas que decidir associar (Steam, FACEIT, Gamers Club);",
        "• conteúdos que escreve, como mensagens para o AI Coach, comentários e informações de equipas;",
        "• preferências de comunicação, incluindo o consentimento para receber e-mails de novidades.",
        "Não pedimos nem tratamos intencionalmente dados sensíveis, como origem racial ou étnica, convicções religiosas, opiniões políticas, dados de saúde ou orientação sexual. Pedimos que não inclua esse tipo de informação em textos livres, como mensagens ao Coach ou descrições de equipas.",
      ],
    },
    {
      h: "4. Dados de registo e identificação",
      p: [
        "Para criar uma conta, informa um endereço de e-mail e uma palavra-passe. A palavra-passe é armazenada pelo serviço de autenticação apenas em forma de hash criptográfico; nós não temos acesso ao seu valor original.",
        "Também pode informar nome de exibição, nickname, país, nível atual, plataforma principal, objetivo competitivo, idioma e fotografia de perfil. Esses dados servem para personalizar a experiência, apresentar o seu perfil e, quando ativar, mostrar o seu perfil público.",
        "### Dados de acesso",
        "Para segurança da conta e prevenção de abusos, registamos o endereço IP usado na criação da conta e o do último acesso. O endereço IP é obtido apenas a partir do cabeçalho fornecido pela nossa infraestrutura de rede e nunca é exibido publicamente.",
      ],
    },
    {
      h: "5. Dados de utilização da plataforma",
      p: [
        "Durante o uso do serviço são gerados registos técnicos, como datas de acesso, envios de ficheiros, estados de processamento, eventos de envio de e-mail, notificações exibidas na central de notificações e registos de auditoria de ações administrativas.",
        "Esses registos são usados para operar o serviço, diagnosticar falhas, proteger as contas contra uso indevido e cumprir obrigações legais. Não utilizamos ferramentas de publicidade comportamental nem vendemos dados de utilização.",
        "### Inatividade",
        "Contas sem acesso por longos períodos podem ser marcadas como inativas: enviamos um aviso por e-mail após 23 dias sem acesso e a conta é desativada após 30 dias. Uma conta desativada pode ser reativada pelo próprio jogador com o envio de uma nova demo válida. Contas criadas há menos de 30 dias e contas de administração não são afetadas por essa regra.",
      ],
    },
    {
      h: "6. Dados de partidas de Counter-Strike 2",
      p: [
        "O núcleo do CS2 INSIGHTS é a análise de partidas. Quando envia ou importa uma partida, tratamos os dados contidos na gravação, como mapa, resultado, rondas, eventos de combate, posições, utilitários e equipamento.",
        "Uma partida envolve outros jogadores. A gravação contém os nicknames e os identificadores Steam (SteamID) de todos os participantes. Esses dados são usados apenas para reconstruir a partida e identificar qual dos jogadores é o utilizador; não criamos perfis de terceiros a partir das partidas enviadas por outra pessoa.",
        "A identificação do jogador numa partida é feita pelo SteamID verificado da sua conta, nunca apenas pelo nickname.",
      ],
    },
    {
      h: "7. Ficheiros de demonstração (.dem) enviados pelos utilizadores",
      p: [
        "Os ficheiros .dem são enviados pelo próprio utilizador, diretamente na página de envio ou pela extensão Match Importer, que apenas transfere ficheiros de partidas suas para o fluxo normal de envio do CS2 INSIGHTS.",
        "Antes do processamento, o ficheiro é validado (formato, tamanho e cabeçalho de demo de CS2) e identificado por uma impressão digital SHA-256, o que evita duplicidades. Os ficheiros são guardados em armazenamento privado e processados por um serviço dedicado de leitura de demos.",
        "Envie apenas gravações que tem o direito de usar. Ficheiros comprimidos são descompactados somente para leitura e com limites de tamanho.",
      ],
    },
    {
      h: "8. Dados derivados das análises de partidas",
      p: [
        "A partir dos jogos processadas, o CS2 INSIGHTS calcula dados derivados: estatísticas por partida e por período, tendências, pontos fortes e pontos a melhorar, recomendações de treino e comparações com as suas próprias partidas anteriores.",
        "Esses dados derivados são associados à sua conta e só ficam visíveis para outras pessoas quando ativa o perfil público ou quando eles fazem parte de funcionalidades de equipa das quais participa.",
      ],
    },
    {
      h: "9. Estatísticas, desempenho e Player DNA",
      p: [
        "O CS2 PRO Score e o Player DNA são indicadores internos calculados a partir das suas partidas. São ferramentas de apoio ao treino: não representam avaliações profissionais, não são calibrados contra populações externas e não produzem efeitos jurídicos sobre si.",
        "O utilizador pode decidir se esses indicadores aparecem no seu perfil público. Quando o perfil público está desativado, eles continuam visíveis apenas para si.",
      ],
    },
    {
      h: "10. Informações de armas, mapas, rondas e jogadores",
      p: [
        "As análises incluem informações sobre armas utilizadas, desempenho por mapa, resultados por ronda e duelos com outros jogadores da partida. Esses dados vêm exclusivamente das gravações enviadas e são usados para montar as ecrãs de análise, os mapas de calor e o Arsenal.",
        "Quando outro jogador aparece numa análise sua, ele é identificado apenas pelos dados presentes na própria gravação (como o nickname daquela partida).",
      ],
    },
    {
      h: "11. Dados de contas externas: Steam, FACEIT e Gamers Club",
      p: [
        "### Steam",
        "A associação com a Steam usa o login oficial da Steam (OpenID). Recebemos o seu SteamID confirmado e dados públicos do perfil. Não recebemos nem armazenamos a sua palavra-passe da Steam. O SteamID associado é o principal identificador da sua identidade nas partidas e, por regra do serviço, não pode ser trocado pelo próprio utilizador depois de associado.",
        "### FACEIT",
        "Se usar o login FACEIT, recebemos os dados de identificação autorizados por nesse login. A importação de demos da FACEIT pela extensão não usa APIs privadas, cookies ou palavras-passe: ela só aproveita o download que mesmo iniciou no site da FACEIT.",
        "### Gamers Club",
        "A importação de partidas da Gamers Club acontece pela extensão, dentro da sua própria sessão no site, e só sai da extensão o seu identificador e o seu SteamID na plataforma, usados para confirmar que as partidas são suas.",
      ],
    },
    {
      h: "12. Funcionamento da extensão Chrome Match Importer",
      p: [
        "A extensão CS2 INSIGHTS — Match Importer é opcional. Ela ajuda a trazer demos das suas partidas da Steam, da Gamers Club e da FACEIT para o CS2 INSIGHTS, sempre a partir de uma ação sua.",
        "• Não lê palavras-passe, não guarda cookies e não envia tokens de sessão ao CS2 INSIGHTS.",
        "• Funciona apenas nos endereços necessários de cada plataforma e no próprio CS2 INSIGHTS.",
        "• Ofertas de download da FACEIT ficam apenas na memória da sessão do navegador, por até 15 minutos.",
        "• Os ficheiros seguem o mesmo fluxo de envio usado na página de envio, com as mesmas validações.",
        "A política específica da extensão está disponível em gamepro.network/extension-privacy.",
      ],
    },
    {
      h: "13. Dados tratados pelo AI Coach",
      p: [
        "O AI Coach e o Assistente Técnico da equipa respondem às suas perguntas com base nas suas métricas (ou nas métricas da equipa). Para isso tratamos o texto das suas mensagens, o histórico da conversa e um resumo estruturado das suas estatísticas.",
        "As conversas ficam associadas à sua conta e podem ser apagadas por a qualquer momento. Os treinadores IA são personagens fictícios e não têm ligação com pessoas reais.",
      ],
    },
    {
      h: "14. Processamento por provedores de inteligência artificial",
      p: [
        "As respostas são geradas por um modelo de linguagem da Anthropic (Claude). Se a Anthropic estiver indisponível, o pedido é atendido por um modelo acessado por meio da OpenRouter, que o encaminha a provedores de inferência. Enviamos a pergunta e o resumo de métricas necessário para a resposta; não enviamos o seu e-mail, a sua palavra-passe nem identificadores da sua conta.",
        "As respostas podem conter erros e devem ser lidas como sugestões de treino. Não tomamos decisões automatizadas que produzam efeitos jurídicos sobre si com base nessas respostas.",
      ],
    },
    {
      h: "15. Infraestrutura, armazenamento e processamento",
      p: [
        "O CS2 INSIGHTS funciona sobre fornecedores de infraestrutura que tratam dados em nosso nome:",
        "• Lovable Cloud: hospedagem da aplicação, banco de dados, autenticação e armazenamento de ficheiros;",
        "• Cloudflare: rede de entrega e execução da aplicação;",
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
        "Adotamos medidas técnicas e organizacionais proporcionais ao risco: conexões cifradas, regras de acesso por linha no banco de dados, funções de servidor que conferem a identidade de quem faz cada pedido, segredos guardados fora do código, validação de ficheiros enviados e registos de auditoria para ações administrativas.",
        "Nenhum sistema é totalmente imune a incidentes. Se ocorrer um incidente de segurança que possa afetar os seus dados, tomaremos as medidas necessárias para contê-lo e faremos as comunicações exigidas pela legislação aplicável.",
      ],
    },
    {
      h: "17. Controlo de acesso e permissões",
      p: [
        "Cada pessoa só acede a os seus próprios dados privados. Dados de equipa ficam acessíveis aos membros da equipa, conforme os papéis e permissões definidos pelo dono e pelo técnico.",
        "O acesso administrativo é restrito a um número reduzido de administradores, para suporte, segurança e moderação, e as ações administrativas relevantes ficam registadas.",
      ],
    },
    {
      h: "18. Cookies e tecnologias semelhantes",
      p: [
        "No CS2 INSIGHTS, na GamePro Academy e no HUB ID, utilizamos apenas armazenamento estritamente necessário: a sessão de login, o idioma escolhido e preferências de interface, guardados no seu navegador. Não utilizamos cookies de publicidade nem de rastreamento de terceiros.",
        "A nossa infraestrutura de rede pode usar cookies técnicos de segurança, necessários para proteger o serviço contra tráfego abusivo.",
        "Nos sites gamepro.gg e lobby.gamepro.gg, usamos também o Google Analytics para saber que páginas são visitadas e de onde vêm as visitas. Este guarda cookies no seu navegador (com nomes que começam por _ga) e envia à Google dados técnicos, como endereço IP, navegador e página visitada. Estes dados não são usados para anúncios.",
        "Na União Europeia, no Espaço Económico Europeu, no Reino Unido e na Suíça, ou quando não conseguimos identificar o país, o Google Analytics só é ativado depois de o aceitar. Nos restantes países está ativo por predefinição, com base no nosso interesse legítimo em medir a audiência, e pode desligá-lo quando quiser.",
        "Pode mudar a sua escolha a qualquer momento em “Preferências de cookies”, no rodapé do gamepro.gg ou na página de regras do Lobby. A escolha vale para os dois sites e fica guardada durante seis meses no cookie gp_consent. Se assinar o Passe GamePro a partir do gamepro.gg com a medição ativa, os passos da assinatura também são contados no Google Analytics, sem nome nem e-mail.",
      ],
    },
    {
      h: "19. Comunicações por e-mail",
      p: [
        "Enviamos e-mails de serviço necessários para o funcionamento da conta, como confirmação de registo, redefinição de palavra-passe, avisos de inatividade, avisos de conta e notificações de equipa. Esses e-mails fazem parte do serviço e não dependem de consentimento de marketing.",
        "E-mails de novidades, dicas de treino e informações do CS2 INSIGHTS são enviados apenas a quem ativou essa opção (secção 21).",
      ],
    },
    {
      h: "20. Integração com Sender.net",
      p: [
        "A lista de e-mails de novidades é gerida no Sender.net. Quando ativa a opção, o seu e-mail e o seu idioma são sincronizados com um grupo do idioma correspondente. Quando desativa, o seu contacto é retirado desses grupos no ciclo seguinte de sincronização.",
        "A sincronização não dispara automações nem campanhas por si só. Se a sua conta for excluída ou anonimizada, o consentimento é apagado e o contacto é removido do Sender.net.",
      ],
    },
    {
      h: "21. Consentimento e preferências de marketing",
      p: [
        "No registo, a opção “Receber as novidades por e-mail” é apresentada já marcada; pode desmarcá-la antes de criar a conta. No perfil, o card “Novidades por e-mail” permite ativar ou desativar a opção a qualquer momento, e mostra a data da última decisão.",
        "Cada ativação e desativação é registada com a versão do texto apresentado e a data. Para contas antigas que ainda não fizeram nenhuma escolha, nada é registado até que a pessoa confirme ou desative a opção no perfil.",
        "Desativar as novidades não afeta o restante do serviço nem os e-mails de serviço.",
      ],
    },
    {
      h: "22. Partilha de dados com prestadores de serviços",
      p: [
        "Partilhamos dados apenas com os prestadores listados na secção 15, na medida necessária para prestar o serviço, e com as plataformas externas quando usa o login ou a associação com elas.",
        "Não vendemos dados pessoais. Podemos divulgar dados quando exigido por lei, por ordem de autoridade competente ou para proteger direitos, a segurança do serviço e dos utilizadores.",
        "Informações do seu perfil público e do perfil público do sua equipa só ficam visíveis a terceiros quando essas páginas estão ativadas.",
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
        "• conversas com o Coach: enquanto a conta existir, ou até apagá-las;",
        "• endereços IP de criação e último acesso: até 180 dias;",
        "• dados de uma equipa dissolvido: apagados 30 dias após a dissolução;",
        "• avisos de mudanças de equipa já enviados: apagados após 30 dias;",
        "• fila de sincronização de e-mails de novidades: itens concluídos apagados após 90 dias;",
        "• registos de segurança, auditoria e consentimento: pelo tempo necessário à segurança e ao cumprimento de obrigações legais.",
      ],
    },
    {
      h: "25. Exclusão de dados",
      p: [
        "Quando uma conta é excluída, os dados pessoais associados a ela são apagados. Partidas partilhadas com outros jogadores continuam disponíveis para eles, com as referências à conta excluída anonimizadas.",
        "Alguns registos de integridade do processamento de partidas não podem ser apagados por razões técnicas e de auditoria. Nesses casos, a conta é anonimizada: o e-mail é substituído, e o perfil, os endereços IP e os consentimentos são apagados, de forma que os registos remanescentes deixam de identificar a pessoa.",
      ],
    },
    {
      h: "26. Direitos dos titulares",
      p: [
        "Nos termos do RGPD e da LGPD, tem o direito de:",
        "• confirmar a existência de tratamento e aceder a os seus dados;",
        "• corrigir dados incompletos, inexatos ou desatualizados;",
        "• pedir a eliminação dos dados, quando aplicável;",
        "• pedir a portabilidade dos dados;",
        "• pedir a limitação do tratamento ou opor-se a ele, quando aplicável;",
        "• retirar consentimentos a qualquer momento;",
        "• obter informações sobre com quem os dados são partilhados;",
        "• apresentar reclamação à autoridade de proteção de dados: CNPD (Portugal) ou ANPD (Brasil).",
      ],
    },
    {
      h: "27. Como exercer os direitos de privacidade",
      p: [
        "Muitas escolhas podem ser feitas diretamente na aplicação: editar o perfil, ativar ou desativar o perfil público, ativar ou desativar as novidades por e-mail e apagar conversas do Coach.",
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
        "Esta Política poderá ser atualizada periodicamente para refletir alterações nos serviços, nas práticas de tratamento de dados ou na legislação aplicável. A versão em vigor estará disponível nesta página. Recomendamos que a consulte regularmente para acompanhar eventuais alterações.",
      ],
    },
    {
      h: "30. Disposições finais",
      p: [
        "Esta política deve ser lida em conjunto com os Termos de Utilização. As versões desta política nos cinco idiomas do CS2 INSIGHTS têm o mesmo conteúdo.",
        "Se alguma disposição desta política for considerada inválida, as demais continuam em vigor.",
      ],
    },
    {
      h: "31. GamePro Academy: dados tratados",
      p: [
        "A GamePro Academy (gamepro.academy), plataforma de cursos e formações do ecossistema GamePro, segue também esta política. Funciona com infraestrutura própria e uma base de dados separada do CS2 INSIGHTS.",
        "Na Academy podem ser tratados:",
        "• dados de conta e registo, como nome, e-mail, idioma preferido e, quando indicado, país;",
        "• dados de acesso e segurança, como sessões, registos de início de sessão, confirmações de e-mail e verificações;",
        "• progresso de estudo: cursos e aulas iniciados e concluídos, ponto em que parou e datas de acesso;",
        "• preferências na plataforma e mensagens enviadas ao suporte.",
        "Finalidades. Utilizamos estes dados para criar e proteger a sua conta, disponibilizar os cursos a que tem acesso, guardar e apresentar o seu progresso em qualquer dispositivo, sugerir a aula seguinte, enviar e-mails transacionais (como confirmação de registo e redefinição de palavra-passe), prestar suporte, prevenir abusos e melhorar os cursos com base em estatísticas agregadas de utilização.",
        "Vídeos. As aulas em vídeo podem ser apresentadas por leitores de terceiros, como o Dailymotion. Ao carregar ou reproduzir um vídeo, o fornecedor pode receber dados técnicos do seu dispositivo (como endereço IP, navegador e dados de reprodução) e utilizar cookies ou tecnologias semelhantes, de acordo com a respetiva política de privacidade.",
        "Separação do CS2 INSIGHTS. O progresso e a atividade na Academy não alimentam o CS2 PRO Score, o Player DNA, as métricas nem o contexto do AI Coach do CS2 INSIGHTS. Da mesma forma, as suas demos, estatísticas e análises do CS2 INSIGHTS não são partilhadas com a Academy; o CS2 INSIGHTS pode apenas recomendar aulas e apresentar ligações para elas.",
        "Conservação e eliminação. Os dados da Academy são conservados enquanto a sua conta existir. Quando a conta é eliminada, os dados de registo e o progresso são apagados ou anonimizados, exceto o que tenha de ser conservado por obrigação legal, segurança ou defesa de direitos, pelos prazos necessários. As cópias de segurança são substituídas em ciclos regulares.",
        "Os direitos descritos nas secções 26 e 27 valem igualmente para os dados da Academy e podem ser exercidos pelos mesmos canais.",
      ],
    },
    {
      h: "32. HUB ID: identidade global GamePro",
      p: [
        "O HUB ID é a conta única do ecossistema GamePro, gerida em id.gamepro.gg e utilizada para iniciar sessão nos produtos GamePro — como o CS2 INSIGHTS, a GamePro Academy e o Lobby — à medida que cada produto o adota. Esta secção explica que dados o HUB ID trata e como circulam entre os produtos.",
        "No HUB ID podem ser tratados:",
        "• dados de identificação: nome, e-mail, identificador GamePro de 6 caracteres, país e idioma;",
        "• dados de autenticação e segurança: palavra-passe (guardada apenas em forma cifrada, nunca em texto legível), fatores de verificação em dois passos, chaves de acesso, sessões, dispositivos e registos de início de sessão com data, hora e endereço IP;",
        "• dados de acesso: produtos e funcionalidades disponibilizados à sua conta, funções e permissões;",
        "• dados de planos e subscrições, quando existam: produto contratado, estado, período e histórico de cobranças.",
        "Finalidades. Tratamos estes dados para permitir o início de sessão único, verificar a sua identidade, proteger a conta contra acessos indevidos e fraudes, controlar o acesso a cada produto, manter registos de segurança e auditoria, gerir planos e subscrições e cumprir obrigações legais.",
        "O que cada produto recebe. Quando inicia sessão num produto com o HUB ID, o produto recebe apenas o necessário para o identificar e aplicar as permissões: o identificador da conta, nome, e-mail, idioma, país e as permissões de acesso desse produto. A sua palavra-passe e os seus fatores de verificação nunca são enviados aos produtos.",
        "O que não circula. Os dados próprios de cada produto ficam nele: as demos, estatísticas, análises e conversas com o AI Coach do CS2 INSIGHTS não são enviadas à Academy nem ao HUB ID, e o progresso de cursos da Academy não é enviado ao CS2 INSIGHTS. As contas não são unidas automaticamente só por utilizarem o mesmo e-mail.",
        "Pagamentos. Quando houver cobrança, os dados do cartão são indicados diretamente ao prestador de pagamentos (Stripe), que os trata de acordo com a respetiva política de privacidade. A GamePro recebe apenas o necessário para gerir a subscrição, como o estado do pagamento, valores, datas, a marca e os últimos dígitos do cartão.",
        "Conservação. Os dados do HUB ID são conservados enquanto a conta existir. Os registos de segurança e auditoria podem ser conservados durante mais tempo, pelo prazo necessário para proteger a conta e o ecossistema, e os dados de cobrança pelos prazos exigidos pela legislação fiscal e contabilística. Ao eliminar o HUB ID, o acesso a todos os produtos a ele associados é encerrado, e os dados de cada produto seguem as regras de eliminação desse produto.",
        "Pode consultar e corrigir os seus dados no painel do HUB ID e exercer os restantes direitos descritos nas secções 26 e 27 pelos mesmos canais.",
      ],
    },
  ],
};
