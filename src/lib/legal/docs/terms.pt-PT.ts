import type { LegalDoc } from "../legalTypes";

/** Termos de Uso — pt-PT (versão 2026-12-10). Reflete o funcionamento atual do CS2 PRO. */
export const termsPtPT: LegalDoc = {
  title: "Termos de Utilização",
  intro:
    "Estes Termos de Utilização regem o acesso e a utilização do CS2 PRO, plataforma de análise de desempenho para jogadores e equipas de Counter-Strike 2 disponível em gamepro.network, incluindo os seus e-mails, páginas públicas e a extensão de navegador CS2 PRO — Match Importer. Leia-os com atenção: eles explicam o que o serviço oferece, quais são as suas responsabilidades e as nossas, e as regras que tornam a plataforma segura e justa para todos.",
  sections: [
    {
      h: "1. Introdução",
      p: [
        "O CS2 PRO ajuda jogadores e equipas a entender o próprio jogo. A partir de gravações de partidas (demos) enviadas ou importadas pelos utilizadores, a plataforma calcula estatísticas, indicadores de desempenho e recomendações de treino, e oferece um treinador por inteligência artificial e ferramentas de organização de equipas.",
        "Estes Termos formam um acordo entre e o CS2 PRO. Eles se complementam com a Política de Privacidade, que explica como os dados pessoais são tratados.",
      ],
    },
    {
      h: "2. Aceitação dos Termos",
      p: [
        "Ao criar uma conta, declara ter lido e concordado com estes Termos. No formulário de registo, a concordância é registada pela opção “Concordo com os Termos de Utilização”, separada de qualquer preferência de comunicação, e fica guardada com a versão dos Termos e a data e hora da aceitação.",
        "Se não concorda com estes Termos, não crie uma conta nem utilize o serviço.",
      ],
    },
    {
      h: "3. Definições",
      p: [
        "• Plataforma ou serviço: o CS2 PRO, incluindo a aplicação web, os e-mails, as páginas públicas e a extensão Match Importer.",
        "• Utilizador ou : a pessoa que cria uma conta ou utiliza o serviço.",
        "• Demo: ficheiro de gravação de uma partida de Counter-Strike 2 (formato .dem, eventualmente comprimido).",
        "• Análise: o conjunto de estatísticas, indicadores e recomendações gerado a partir de demos.",
        "• Equipa: grupo de utilizadores organizado na funcionalidade de equipas do CS2 PRO.",
        "• Contas externas: contas suas em serviços de terceiros, como Steam, FACEIT e Gamers Club.",
      ],
    },
    {
      h: "4. Elegibilidade para utilização",
      p: [
        "Para usar o CS2 PRO é preciso ter pelo menos 13 anos. Quem tem entre 13 e 18 anos só pode usar o serviço com o consentimento e a supervisão dos pais ou responsáveis legais, que respondem pelo uso.",
        "O utilizador declara que as informações fornecidas no registo são verdadeiras e que não está impedido de utilizar o serviço pela legislação aplicável.",
      ],
    },
    {
      h: "5. Criação de conta",
      p: [
        "A conta é criada com um endereço de e-mail válido e uma palavra-passe, ou por meios de login disponibilizados na plataforma. Cada pessoa deve manter uma única conta pessoal, que não pode ser partilhada nem transferida.",
        "O utilizador pode ser solicitado a confirmar o seu e-mail e a associar contas externas para utilizar determinadas funcionalidades, como a identificação automática das suas partidas.",
      ],
    },
    {
      h: "6. Responsabilidade pelas credenciais",
      p: [
        "O utilizador é responsável por manter a confidencialidade da sua palavra-passe e pelas atividades realizadas na sua conta. Não partilhe as suas credenciais e não utilize a mesma palavra-passe de outros serviços.",
        "O CS2 PRO nunca pede a sua palavra-passe da Steam, da FACEIT ou da Gamers Club, e a extensão Match Importer não lê nem armazena palavras-passe.",
      ],
    },
    {
      h: "7. Segurança da conta",
      p: [
        "Se suspeitar de acesso indevido à sua conta, altere a palavra-passe imediatamente e avise-nos pelos canais de suporte. Podemos aplicar medidas de proteção, como bloqueios temporários, verificações adicionais ou restrições de acesso, quando houver indícios de uso indevido.",
        "Contas sem acesso por longos períodos podem ser desativadas, conforme descrito na Política de Privacidade, e reativadas pelo próprio utilizador com o envio de uma nova demo válida.",
      ],
    },
    {
      h: "8. Descrição dos serviços CS2 PRO",
      p: [
        "O CS2 PRO oferece, entre outras funcionalidades:",
        "• envio e importação de demos das suas partidas;",
        "• estatísticas por partida e por período, mapas de calor e análises de rondas e duelos;",
        "• indicadores de desempenho, como o CS2 PRO Score, o Player DNA e o Arsenal;",
        "• recomendações de treino e o AI Coach;",
        "• perfil público opcional de jogador;",
        "• ferramentas de equipas: membros, calendário, quadros táticos, revisão, assistente técnico e perfil público de equipa.",
        "As funcionalidades podem evoluir, ser alteradas ou descontinuadas ao longo do tempo, conforme a secção 31.",
      ],
    },
    {
      h: "9. Upload de demos",
      p: [
        "O utilizador só pode enviar demos de partidas que tem o direito de utilizar. Os ficheiros são validados antes do processamento (formato, tamanho e cabeçalho de demo de Counter-Strike 2), e ficheiros repetidos são identificados para evitar duplicidades.",
        "O envio não garante que a demo será processada: ficheiros corrompidos, incompletos, de outro jogo ou acima dos limites podem ser recusados.",
      ],
    },
    {
      h: "10. Processamento de partidas",
      p: [
        "Após o envio, a demo é lida por um serviço dedicado, que extrai os eventos da partida. O processamento pode levar alguns minutos e depende da disponibilidade da infraestrutura.",
        "A identificação de qual jogador da partida é o utilizador usa o SteamID verificado da sua conta, nunca apenas o nickname. Se a sua conta não tiver identidade verificada, algumas análises podem ficar indisponíveis.",
      ],
    },
    {
      h: "11. Estatísticas e análises",
      p: [
        "As estatísticas e análises são calculadas automaticamente a partir dos dados presentes nas demos. Elas são ferramentas de apoio ao jogador e podem não refletir aspetos do jogo que não estão registados na gravação.",
        "Não garantimos precisão absoluta das análises. Erros na gravação, versões do jogo ou limitações técnicas podem afetar os resultados.",
      ],
    },
    {
      h: "12. CS2 PRO Score",
      p: [
        "O CS2 PRO Score é um indicador próprio, calculado com uma metodologia heurística versionada a partir das suas partidas. Ele serve para acompanhar a sua evolução e não representa uma classificação oficial, profissional ou de qualquer liga ou plataforma de terceiros.",
      ],
    },
    {
      h: "13. Player DNA",
      p: [
        "O Player DNA descreve o seu estilo de jogo em dimensões internas de 0 a 100. Os valores são comparações com o seu próprio histórico e com regras internas da plataforma; não são calibrados contra populações profissionais nem certificam o nível de um jogador.",
      ],
    },
    {
      h: "14. Arsenal e métricas de desempenho",
      p: [
        "O Arsenal e as demais métricas mostram o seu desempenho por arma, mapa, lado e situação de jogo. Essas métricas dependem da quantidade e da qualidade das partidas enviadas e devem ser interpretadas como tendências, não como medidas definitivas.",
      ],
    },
    {
      h: "15. AI Coach",
      p: [
        "O AI Coach e o Assistente Técnico de equipa respondem perguntas com base nas suas métricas, usando modelos de linguagem. Os treinadores são personagens fictícios, sem ligação com pessoas reais. As conversas ficam na sua conta e podem ser apagadas pelo utilizador.",
        "Não utilize o AI Coach para pedir conteúdos ilegais, ofensivos ou que violem estes Termos.",
      ],
    },
    {
      h: "16. Limitações da inteligência artificial",
      p: [
        "Respostas geradas por inteligência artificial podem conter erros, imprecisões ou recomendações inadequadas para o seu caso. Elas são sugestões de treino e devem ser avaliadas com senso crítico.",
        "Nenhuma resposta do AI Coach constitui aconselhamento profissional, médico, psicológico, financeiro ou jurídico, nem garante melhoria de desempenho ou resultados competitivos.",
      ],
    },
    {
      h: "17. Integrações externas",
      p: [
        "O CS2 PRO pode integrar-se a serviços de terceiros para identificar a sua conta de jogo e importar as suas partidas. O CS2 PRO não controla esses serviços, não é afiliado a eles e não responde pela disponibilidade, pelas regras ou pelas alterações que eles fizerem.",
        "Ao usar uma integração, também está sujeito aos termos do serviço de terceiro correspondente.",
      ],
    },
    {
      h: "18. Steam",
      p: [
        "A associação com a Steam utiliza o login oficial da Steam para confirmar o seu SteamID. O SteamID associado identifica nas partidas e, por segurança, não pode ser trocado pelo próprio utilizador depois de associado; trocas só são feitas em situações excecionais, mediante pedido ao suporte.",
      ],
    },
    {
      h: "19. FACEIT",
      p: [
        "O login FACEIT e a importação de demos da FACEIT pela extensão só utilizam o que mesmo autoriza ou baixa no site da FACEIT. O CS2 PRO não usa APIs privadas da FACEIT, não automatiza logins e não contorna mecanismos de proteção do site.",
      ],
    },
    {
      h: "20. Gamers Club",
      p: [
        "A importação de partidas da Gamers Club acontece dentro da sua sessão no site, por meio da extensão, e só é concluída quando a identidade da conta corresponde à sua. O CS2 PRO não contorna proteções do site nem acede a dados de outros jogadores.",
      ],
    },
    {
      h: "21. Extensão Match Importer",
      p: [
        "A extensão CS2 PRO — Match Importer é opcional e gratuita. Ela funciona apenas nos endereços necessários, sempre a partir de uma ação sua, e envia os ficheiros pelo mesmo fluxo da página de envio. Ela não lê palavras-passe, não guarda cookies e não envia tokens de sessão.",
        "O utilizador é responsável por instalar a extensão apenas a partir das fontes oficiais indicadas pelo CS2 PRO.",
      ],
    },
    {
      h: "22. Propriedade intelectual",
      p: [
        "O software, o design, os textos, as marcas e os demais elementos do CS2 PRO são protegidos por direitos de propriedade intelectual. Estes Termos não transferem a si nenhum direito sobre eles, exceto o direito pessoal e não exclusivo de usar o serviço conforme estes Termos.",
        "Counter-Strike, Steam, FACEIT e Gamers Club são marcas dos respetivos titulares. O CS2 PRO não é afiliado, patrocinado ou aprovado por eles.",
      ],
    },
    {
      h: "23. Conteúdos enviados pelos utilizadores",
      p: [
        "O utilizador continua titular dos conteúdos que envia, como demos, mensagens, descrições de equipa, comentários e imagens. O utilizador é responsável por esses conteúdos e garante que tem o direito de utilizá-los e de enviá-los ao CS2 PRO.",
        "Não envie conteúdos ilegais, ofensivos, discriminatórios, que violem direitos de terceiros ou que contenham dados pessoais de outras pessoas sem base legal.",
      ],
    },
    {
      h: "24. Licença necessária para processar ficheiros enviados",
      p: [
        "Para prestar o serviço, concede ao CS2 PRO uma licença não exclusiva, gratuita e limitada para armazenar, copiar, processar e exibir os conteúdos que enviar, apenas na medida necessária para gerar as análises, apresentá-las a si e, quando ativar, às pessoas que acedem a as suas páginas públicas ou o sua equipa.",
        "Essa licença termina quando os conteúdos são apagados, ressalvadas as cópias que precisem ser mantidas por obrigação legal ou pelos motivos de integridade descritos na Política de Privacidade.",
      ],
    },
    {
      h: "25. Condutas proibidas",
      p: [
        "Ao usar o CS2 PRO, não pode:",
        "• usar o serviço para desenvolver, testar ou divulgar batotas (cheats) ou para prejudicar outros jogadores;",
        "• fingir ser outra pessoa ou associar contas de jogo que não são suas;",
        "• enviar ficheiros maliciosos ou que não sejam demos legítimas;",
        "• assediar, ameaçar ou discriminar outros utilizadores;",
        "• publicar conteúdo ilegal, ofensivo ou que viole direitos de terceiros.",
      ],
    },
    {
      h: "26. Uso indevido da plataforma",
      p: [
        "Também não é permitido tentar aceder a contas, dados ou áreas sem autorização; contornar limites, controles de segurança ou de acesso; automatizar o acesso ao serviço (scraping, bots) sem autorização; sobrecarregar a infraestrutura; ou fazer engenharia reversa do serviço, exceto quando a lei o permitir expressamente.",
      ],
    },
    {
      h: "27. Privacidade e tratamento de dados",
      p: [
        "O tratamento de dados pessoais segue a Política de Privacidade, que faz parte destes Termos. Nela encontra os dados tratados, as finalidades, os prazos de retenção, os prestadores de serviço e a forma de exercer os seus direitos.",
      ],
    },
    {
      h: "28. Comunicações por e-mail",
      p: [
        "O utilizador receberá e-mails de serviço necessários ao funcionamento da conta, como confirmações, avisos de segurança, de inatividade e de equipa. E-mails de novidades só são enviados a quem ativou essa opção, que pode ser desativada a qualquer momento no perfil.",
      ],
    },
    {
      h: "29. Assinaturas e pagamentos, quando aplicáveis",
      p: [
        "Atualmente o CS2 PRO não cobra pelo uso das funcionalidades descritas nestes Termos e não processa pagamentos. Se forem criados planos pagos no futuro, as condições de preço, cobrança, cancelamento e reembolso serão apresentadas de forma clara antes de qualquer contratação e dependerão da sua aceitação expressa.",
      ],
    },
    {
      h: "30. Disponibilidade do serviço",
      p: [
        "Empregamos esforços razoáveis para manter o serviço disponível, mas não garantimos funcionamento ininterrupto ou livre de erros. O serviço pode ficar indisponível por manutenção, falhas técnicas, problemas de fornecedores ou causas fora do nosso controlo.",
      ],
    },
    {
      h: "31. Manutenção e atualizações",
      p: [
        "Podemos atualizar, alterar, adicionar ou remover funcionalidades para melhorar o serviço, corrigir problemas ou atender exigências legais e técnicas. Sempre que uma mudança afetar significativamente o uso do serviço, procuraremos avisar com antecedência.",
      ],
    },
    {
      h: "32. Limitações técnicas",
      p: [
        "As análises dependem do conteúdo das demos e das versões do jogo. Alterações feitas pelos desenvolvedores do jogo ou pelas plataformas de terceiros podem impedir temporariamente a leitura de algumas gravações ou a importação de partidas.",
        "Existem limites de tamanho e de quantidade de ficheiros, definidos para proteger a estabilidade do serviço.",
      ],
    },
    {
      h: "33. Limitações de responsabilidade",
      p: [
        "Na medida permitida pela lei aplicável, o CS2 PRO não responde por danos indiretos, lucros cessantes ou perda de oportunidades decorrentes do uso das análises, das recomendações ou do AI Coach, nem por indisponibilidades causadas por terceiros.",
        "Nada nestes Termos exclui ou limita responsabilidades que a lei não permite excluir ou limitar, nem os direitos que a legislação de defesa do consumidor garante a si.",
      ],
    },
    {
      h: "34. Serviços de terceiros",
      p: [
        "O CS2 PRO pode conter links para serviços de terceiros, como sites de cursos, a Steam, a FACEIT e a Gamers Club. Esses serviços são independentes e regidos pelos próprios termos e políticas.",
      ],
    },
    {
      h: "35. Suspensão e encerramento de contas",
      p: [
        "Podemos suspender ou encerrar contas que violem estes Termos, que ponham em risco a segurança do serviço ou de outros utilizadores, ou quando exigido por lei. Sempre que possível, avisaremos previamente e explicaremos o motivo.",
        "O utilizador pode deixar de usar o serviço a qualquer momento e pedir a exclusão da sua conta pelos canais de suporte.",
      ],
    },
    {
      h: "36. Exclusão de dados",
      p: [
        "Quando a conta é excluída, os dados pessoais associados a ela são apagados ou anonimizados, conforme descrito na Política de Privacidade. Partidas partilhadas com outros jogadores continuam disponíveis para eles, sem identificar a conta excluída.",
      ],
    },
    {
      h: "37. Alterações dos Termos",
      p: [
        "Estes Termos poderão ser atualizados periodicamente para refletir alterações no serviço ou na legislação aplicável. A versão em vigor será publicada nesta página, e recomendamos que a consulte regularmente. Caso não concorde com as condições atualizadas, poderá deixar de utilizar o serviço e solicitar a eliminação da sua conta.",
      ],
    },
    {
      h: "38. Legislação aplicável",
      p: [
        "Estes Termos são regidos pela lei portuguesa, sem prejuízo das normas imperativas de proteção do consumidor do país de residência do utilizador.",
      ],
    },
    {
      h: "39. Resolução de conflitos",
      p: [
        "Antes de qualquer medida judicial, procure o suporte do CS2 PRO para tentarmos resolver a questão de forma amigável. Para litígios, fica eleito o foro da comarca de Lisboa, Portugal, sem prejuízo do direito do consumidor de recorrer ao foro do seu domicílio e aos meios de resolução alternativa de litígios previstos na lei.",
      ],
    },
    {
      h: "40. Disposições finais",
      p: [
        "Se alguma disposição destes Termos for considerada inválida, as demais continuam em vigor. A tolerância quanto ao descumprimento de alguma regra não significa renúncia ao direito de exigi-la. As versões destes Termos nos cinco idiomas do CS2 PRO têm o mesmo conteúdo.",
      ],
    },
  ],
};
