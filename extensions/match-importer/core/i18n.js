/*
 * CS2 PRO — Match Importer · UI texts (popup + toolbar titles) in the 5 CS2 PRO languages.
 * Language: the one the player uses on CS2 PRO (sent by content.js from the CS2 PRO page's own
 * <html lang>, kept in session memory), otherwise the browser's language, otherwise English.
 */
(function (root) {
  var LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"];
  var T = {
    "pt-BR": {
      "here.steam": "Você está na Steam.",
      "here.gamersclub": "Você está na Gamers Club.",
      "here.faceit": "Você está na FACEIT.",
      "here.cs2pro": "Você está no CS2 PRO.",
      wrongPage: "Para importar suas demos, acesse a página de partidas da plataforma.",
      goMatches: "Acessar partidas",
      rightPage: "Encontramos uma área compatível com importação de demos.",
      "how.steam":
        "O CS2 PRO lista suas partidas da Steam e você escolhe quais demos enviar. Fique conectado à Steam neste navegador.",
      "how.gamersclub":
        "O CS2 PRO lista suas partidas da Gamers Club e você escolhe quais demos enviar. As demos ficam 7 dias na GC.",
      importOnCs2pro: "Importar no CS2 PRO",
      "faceit.openMatch": "Abra uma partida e baixe a demo pelo botão oficial da FACEIT.",
      "faceit.inRoom":
        "Baixe a demo pelo botão oficial da FACEIT nesta partida. A extensão avisa quando ela estiver pronta.",
      "faceit.waiting": "Aguardando a conclusão do download.",
      "faceit.ready": "Encontramos uma demo pronta.",
      "faceit.readyMany": "Encontramos {n} demos prontas.",
      readyTitle: "Demo pronta para análise.",
      send: "Enviar demo para análise",
      "faceit.expired": "Esta demo expirou. Baixe novamente na FACEIT.",
      "faceit.failed":
        "Não foi possível obter esta demo da FACEIT. Baixe novamente ou envie o arquivo manualmente no CS2 PRO.",
      manual: "Enviar arquivo manualmente",
      openFaceit: "Abrir FACEIT",
      "cs2pro.active": "Extensão ativa nesta aba.",
      "cs2pro.body": "Steam, Gamers Club e FACEIT disponíveis para importar suas demos.",
      openIntegrations: "Abrir integrações",
      openUpload: "Ir para o upload",
      "other.title": "Nenhuma plataforma compatível nesta aba.",
      "other.body": "Abra a Steam, a Gamers Club ou a FACEIT para importar suas demos.",
      "na.title": "Não é possível usar esta aba.",
      "na.body":
        "Páginas internas do navegador e abas sem endereço não podem ser lidas. Abra uma das plataformas abaixo.",
      platforms: "Plataformas",
      downloadedAt: "baixada às {time}",
      foot: "A extensão não envia nada sozinha: o envio acontece no CS2 PRO, quando você clica. Ela não guarda senhas, cookies nem histórico de navegação, e na FACEIT usa apenas os downloads que você mesmo fez.",
      "title.matches": "{platform}: área de partidas encontrada",
      "title.other": "{platform}: abra a página de partidas",
      "title.app": "CS2 PRO: extensão ativa",
      "title.ready": "Demo FACEIT pronta para análise",
      "title.waiting": "Download da FACEIT em andamento",
      "title.idle": "CS2 PRO — Match Importer",
    },
    "pt-PT": {
      "here.steam": "Está na Steam.",
      "here.gamersclub": "Está na Gamers Club.",
      "here.faceit": "Está na FACEIT.",
      "here.cs2pro": "Está no CS2 PRO.",
      wrongPage: "Para importar as suas demos, aceda à página de partidas da plataforma.",
      goMatches: "Aceder às partidas",
      rightPage: "Encontrámos uma área compatível com importação de demos.",
      "how.steam":
        "O CS2 PRO lista as suas partidas da Steam e escolhe quais demos enviar. Mantenha a sessão da Steam iniciada neste navegador.",
      "how.gamersclub":
        "O CS2 PRO lista as suas partidas da Gamers Club e escolhe quais demos enviar. As demos ficam 7 dias na GC.",
      importOnCs2pro: "Importar no CS2 PRO",
      "faceit.openMatch": "Abra uma partida e transfira a demo pelo botão oficial da FACEIT.",
      "faceit.inRoom":
        "Transfira a demo pelo botão oficial da FACEIT nesta partida. A extensão avisa quando estiver pronta.",
      "faceit.waiting": "A aguardar a conclusão da transferência.",
      "faceit.ready": "Encontrámos uma demo pronta.",
      "faceit.readyMany": "Encontrámos {n} demos prontas.",
      readyTitle: "Demo pronta para análise.",
      send: "Enviar demo para análise",
      "faceit.expired": "Esta demo expirou. Transfira-a novamente na FACEIT.",
      "faceit.failed":
        "Não foi possível obter esta demo da FACEIT. Transfira-a novamente ou envie o ficheiro manualmente no CS2 PRO.",
      manual: "Enviar ficheiro manualmente",
      openFaceit: "Abrir FACEIT",
      "cs2pro.active": "Extensão ativa neste separador.",
      "cs2pro.body": "Steam, Gamers Club e FACEIT disponíveis para importar as suas demos.",
      openIntegrations: "Abrir integrações",
      openUpload: "Ir para o carregamento",
      "other.title": "Nenhuma plataforma compatível neste separador.",
      "other.body": "Abra a Steam, a Gamers Club ou a FACEIT para importar as suas demos.",
      "na.title": "Não é possível usar este separador.",
      "na.body":
        "Páginas internas do navegador e separadores sem endereço não podem ser lidos. Abra uma das plataformas abaixo.",
      platforms: "Plataformas",
      downloadedAt: "transferida às {time}",
      foot: "A extensão não envia nada sozinha: o envio acontece no CS2 PRO, quando clica. Não guarda palavras-passe, cookies nem histórico de navegação e, na FACEIT, usa apenas as transferências que fez.",
      "title.matches": "{platform}: área de partidas encontrada",
      "title.other": "{platform}: abra a página de partidas",
      "title.app": "CS2 PRO: extensão ativa",
      "title.ready": "Demo FACEIT pronta para análise",
      "title.waiting": "Transferência da FACEIT em curso",
      "title.idle": "CS2 PRO — Match Importer",
    },
    en: {
      "here.steam": "You are on Steam.",
      "here.gamersclub": "You are on Gamers Club.",
      "here.faceit": "You are on FACEIT.",
      "here.cs2pro": "You are on CS2 PRO.",
      wrongPage: "To import your demos, go to the platform's matches page.",
      goMatches: "Go to matches",
      rightPage: "We found an area that supports demo import.",
      "how.steam":
        "CS2 PRO lists your Steam matches and you choose which demos to send. Stay signed in to Steam in this browser.",
      "how.gamersclub":
        "CS2 PRO lists your Gamers Club matches and you choose which demos to send. Demos stay on GC for 7 days.",
      importOnCs2pro: "Import on CS2 PRO",
      "faceit.openMatch": "Open a match and download the demo with FACEIT's official button.",
      "faceit.inRoom":
        "Download the demo with FACEIT's official button on this match. The extension lets you know when it is ready.",
      "faceit.waiting": "Waiting for the download to finish.",
      "faceit.ready": "We found a demo ready.",
      "faceit.readyMany": "We found {n} demos ready.",
      readyTitle: "Demo ready for analysis.",
      send: "Send demo for analysis",
      "faceit.expired": "This demo has expired. Download it again on FACEIT.",
      "faceit.failed":
        "We could not get this demo from FACEIT. Download it again or upload the file manually on CS2 PRO.",
      manual: "Upload the file manually",
      openFaceit: "Open FACEIT",
      "cs2pro.active": "Extension active on this tab.",
      "cs2pro.body": "Steam, Gamers Club and FACEIT are available to import your demos.",
      openIntegrations: "Open integrations",
      openUpload: "Go to upload",
      "other.title": "No supported platform on this tab.",
      "other.body": "Open Steam, Gamers Club or FACEIT to import your demos.",
      "na.title": "This tab can't be used.",
      "na.body":
        "Browser pages and tabs without an address can't be read. Open one of the platforms below.",
      platforms: "Platforms",
      downloadedAt: "downloaded at {time}",
      foot: "The extension never sends anything by itself: sending happens on CS2 PRO when you click. It stores no passwords, cookies or browsing history, and on FACEIT it only uses downloads you made yourself.",
      "title.matches": "{platform}: matches area found",
      "title.other": "{platform}: open the matches page",
      "title.app": "CS2 PRO: extension active",
      "title.ready": "FACEIT demo ready for analysis",
      "title.waiting": "FACEIT download in progress",
      "title.idle": "CS2 PRO — Match Importer",
    },
    es: {
      "here.steam": "Estás en Steam.",
      "here.gamersclub": "Estás en Gamers Club.",
      "here.faceit": "Estás en FACEIT.",
      "here.cs2pro": "Estás en CS2 PRO.",
      wrongPage: "Para importar tus demos, ve a la página de partidas de la plataforma.",
      goMatches: "Ir a partidas",
      rightPage: "Encontramos un área compatible con la importación de demos.",
      "how.steam":
        "CS2 PRO lista tus partidas de Steam y tú eliges qué demos enviar. Mantén la sesión de Steam iniciada en este navegador.",
      "how.gamersclub":
        "CS2 PRO lista tus partidas de Gamers Club y tú eliges qué demos enviar. Las demos quedan 7 días en GC.",
      importOnCs2pro: "Importar en CS2 PRO",
      "faceit.openMatch": "Abre una partida y descarga la demo con el botón oficial de FACEIT.",
      "faceit.inRoom":
        "Descarga la demo con el botón oficial de FACEIT en esta partida. La extensión te avisa cuando esté lista.",
      "faceit.waiting": "Esperando a que termine la descarga.",
      "faceit.ready": "Encontramos una demo lista.",
      "faceit.readyMany": "Encontramos {n} demos listas.",
      readyTitle: "Demo lista para análisis.",
      send: "Enviar demo para análisis",
      "faceit.expired": "Esta demo caducó. Descárgala de nuevo en FACEIT.",
      "faceit.failed":
        "No pudimos obtener esta demo de FACEIT. Descárgala de nuevo o sube el archivo manualmente en CS2 PRO.",
      manual: "Subir el archivo manualmente",
      openFaceit: "Abrir FACEIT",
      "cs2pro.active": "Extensión activa en esta pestaña.",
      "cs2pro.body": "Steam, Gamers Club y FACEIT disponibles para importar tus demos.",
      openIntegrations: "Abrir integraciones",
      openUpload: "Ir a la subida",
      "other.title": "Ninguna plataforma compatible en esta pestaña.",
      "other.body": "Abre Steam, Gamers Club o FACEIT para importar tus demos.",
      "na.title": "No se puede usar esta pestaña.",
      "na.body":
        "Las páginas internas del navegador y las pestañas sin dirección no se pueden leer. Abre una de las plataformas de abajo.",
      platforms: "Plataformas",
      downloadedAt: "descargada a las {time}",
      foot: "La extensión nunca envía nada por sí sola: el envío ocurre en CS2 PRO cuando haces clic. No guarda contraseñas, cookies ni historial de navegación y, en FACEIT, solo usa las descargas que tú mismo hiciste.",
      "title.matches": "{platform}: área de partidas encontrada",
      "title.other": "{platform}: abre la página de partidas",
      "title.app": "CS2 PRO: extensión activa",
      "title.ready": "Demo de FACEIT lista para análisis",
      "title.waiting": "Descarga de FACEIT en curso",
      "title.idle": "CS2 PRO — Match Importer",
    },
    fr: {
      "here.steam": "Vous êtes sur Steam.",
      "here.gamersclub": "Vous êtes sur Gamers Club.",
      "here.faceit": "Vous êtes sur FACEIT.",
      "here.cs2pro": "Vous êtes sur CS2 PRO.",
      wrongPage: "Pour importer vos démos, ouvrez la page des matchs de la plateforme.",
      goMatches: "Voir les matchs",
      rightPage: "Nous avons trouvé une zone compatible avec l'import de démos.",
      "how.steam":
        "CS2 PRO liste vos matchs Steam et vous choisissez les démos à envoyer. Restez connecté à Steam dans ce navigateur.",
      "how.gamersclub":
        "CS2 PRO liste vos matchs Gamers Club et vous choisissez les démos à envoyer. Les démos restent 7 jours sur GC.",
      importOnCs2pro: "Importer sur CS2 PRO",
      "faceit.openMatch":
        "Ouvrez un match et téléchargez la démo avec le bouton officiel de FACEIT.",
      "faceit.inRoom":
        "Téléchargez la démo avec le bouton officiel de FACEIT sur ce match. L'extension vous prévient quand elle est prête.",
      "faceit.waiting": "En attente de la fin du téléchargement.",
      "faceit.ready": "Nous avons trouvé une démo prête.",
      "faceit.readyMany": "Nous avons trouvé {n} démos prêtes.",
      readyTitle: "Démo prête pour l'analyse.",
      send: "Envoyer la démo pour analyse",
      "faceit.expired": "Cette démo a expiré. Téléchargez-la à nouveau sur FACEIT.",
      "faceit.failed":
        "Impossible de récupérer cette démo depuis FACEIT. Téléchargez-la à nouveau ou envoyez le fichier manuellement sur CS2 PRO.",
      manual: "Envoyer le fichier manuellement",
      openFaceit: "Ouvrir FACEIT",
      "cs2pro.active": "Extension active sur cet onglet.",
      "cs2pro.body": "Steam, Gamers Club et FACEIT sont disponibles pour importer vos démos.",
      openIntegrations: "Ouvrir les intégrations",
      openUpload: "Aller à l'envoi",
      "other.title": "Aucune plateforme compatible sur cet onglet.",
      "other.body": "Ouvrez Steam, Gamers Club ou FACEIT pour importer vos démos.",
      "na.title": "Cet onglet ne peut pas être utilisé.",
      "na.body":
        "Les pages internes du navigateur et les onglets sans adresse ne peuvent pas être lus. Ouvrez une des plateformes ci-dessous.",
      platforms: "Plateformes",
      downloadedAt: "téléchargée à {time}",
      foot: "L'extension n'envoie jamais rien d'elle-même : l'envoi se fait sur CS2 PRO, quand vous cliquez. Elle ne conserve ni mots de passe, ni cookies, ni historique de navigation et, sur FACEIT, n'utilise que les téléchargements que vous avez faits.",
      "title.matches": "{platform} : zone des matchs trouvée",
      "title.other": "{platform} : ouvrez la page des matchs",
      "title.app": "CS2 PRO : extension active",
      "title.ready": "Démo FACEIT prête pour l'analyse",
      "title.waiting": "Téléchargement FACEIT en cours",
      "title.idle": "CS2 PRO — Match Importer",
    },
  };

  /** Maps any BCP-47 tag to one of the 5 locales (pt → pt-BR unless pt-PT). */
  function resolve(tag) {
    var t = String(tag || "").replace("_", "-");
    if (LOCALES.indexOf(t) >= 0) return t;
    var l = t.toLowerCase();
    if (l === "pt-pt") return "pt-PT";
    if (l.indexOf("pt") === 0) return "pt-BR";
    if (l.indexOf("es") === 0) return "es";
    if (l.indexOf("fr") === 0) return "fr";
    if (l.indexOf("en") === 0) return "en";
    return null;
  }

  function translator(locale) {
    var dict = T[locale] || T.en;
    return function (key, vars) {
      var s = dict[key] != null ? dict[key] : T.en[key] != null ? T.en[key] : key;
      if (vars)
        Object.keys(vars).forEach(function (k) {
          s = s.split("{" + k + "}").join(String(vars[k]));
        });
      return s;
    };
  }

  root.CS2PRO_I18N = { LOCALES: LOCALES, TEXTS: T, resolve: resolve, translator: translator };
})(typeof self !== "undefined" ? self : globalThis);
