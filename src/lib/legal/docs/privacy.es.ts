import type { LegalDoc } from "../legalTypes";

/** Política de Privacidad — es (versión 2027-01-02). Solo describe lo que CS2 INSIGHTS hace hoy. */
export const privacyEs: LegalDoc = {
  title: "Política de Privacidad",
  intro:
    "Esta Política de Privacidad explica, de forma detallada y transparente, cómo CS2 INSIGHTS trata la información de las personas que utilizan la plataforma: qué datos se tratan, para qué se usan, cómo se procesan, con quién pueden compartirse, durante cuánto tiempo se conservan y cómo puedes ejercer tus derechos. Ha sido redactada para reflejar el funcionamiento real del servicio y sigue el Reglamento General de Protección de Datos de la Unión Europea (RGPD) y, para usuarios en Brasil, la Ley General de Protección de Datos (LGPD, Ley n.º 13.709/2018).",
  sections: [
    {
      h: "1. Introducción y finalidad de esta política",
      p: [
        "CS2 INSIGHTS es una plataforma de análisis de rendimiento para jugadores y equipos de Counter-Strike 2. Para ofrecer análisis, estadísticas, recomendaciones de entrenamiento y herramientas de equipo, necesitamos tratar algunos datos personales. Esta política existe para que sepas exactamente qué ocurre con esos datos.",
        "Procuramos tratar solo lo necesario para cada finalidad, mantener los datos seguros y darte control sobre tu información. Siempre que un tratamiento dependa de tu consentimiento, podrás retirarlo en cualquier momento sin que ello afecte al uso del resto del servicio.",
        "Si alguna parte de esta política no está clara, te recomendamos contactarnos por los canales indicados en la sección 27 antes de seguir utilizando el servicio.",
      ],
    },
    {
      h: "2. Identificación del servicio y ámbito",
      p: [
        "Esta política se aplica a la aplicación web CS2 INSIGHTS, disponible en gamepro.network, a los correos enviados por el servicio y a la extensión de navegador CS2 INSIGHTS — Match Importer. También se aplica a las páginas públicas que decidas activar, como el perfil público de jugador y el perfil público de equipo.",
        "No se aplica a sitios y servicios de terceros, aunque se accedan desde CS2 INSIGHTS, como Steam, FACEIT, Gamers Club o sitios de cursos. Esos servicios tienen sus propias políticas, que te recomendamos leer.",
        "Esta política también se aplica a GamePro Academy (gamepro.academy), la plataforma de cursos y entrenamientos de GamePro, y a HUB ID, la identidad global del ecosistema GamePro (id.gamepro.gg), según las secciones 31 y 32.",
      ],
    },
    {
      h: "3. Datos personales que pueden tratarse",
      p: [
        "Los datos tratados dependen de las funciones que utilices. En resumen, pueden tratarse:",
        "• datos de registro e identificación de la cuenta;",
        "• datos de uso de la plataforma y datos técnicos de seguridad;",
        "• datos de las partidas de Counter-Strike 2 que subes o importas, incluidos los archivos de demostración (.dem);",
        "• datos derivados de los análisis, como estadísticas, CS2 PRO Score, Player DNA y métricas de armas y mapas;",
        "• datos de las cuentas externas que decidas vincular (Steam, FACEIT, Gamers Club);",
        "• contenidos que escribes, como mensajes al AI Coach, comentarios e información de equipos;",
        "• preferencias de comunicación, incluido el consentimiento para recibir correos de novedades.",
        "No solicitamos ni tratamos intencionadamente datos sensibles, como origen racial o étnico, creencias religiosas, opiniones políticas, datos de salud u orientación sexual. Te pedimos que no incluyas este tipo de información en textos libres, como mensajes al Coach o descripciones de equipos.",
      ],
    },
    {
      h: "4. Datos de registro e identificación",
      p: [
        "Para crear una cuenta indicas una dirección de correo electrónico y una contraseña. La contraseña la guarda el servicio de autenticación únicamente como hash criptográfico; no tenemos acceso a su valor original.",
        "También puedes indicar nombre visible, nickname, país, nivel actual, plataforma principal, objetivo competitivo, idioma y foto de perfil. Estos datos sirven para personalizar la experiencia, presentar tu perfil y, cuando lo actives, mostrar tu perfil público.",
        "### Datos de acceso",
        "Por seguridad de la cuenta y para prevenir abusos, registramos la dirección IP usada al crear la cuenta y la del último acceso. La dirección IP se obtiene únicamente de la cabecera proporcionada por nuestra infraestructura de red y nunca se muestra públicamente.",
      ],
    },
    {
      h: "5. Datos de uso de la plataforma",
      p: [
        "El uso del servicio genera registros técnicos, como fechas de acceso, subidas de archivos, estados de procesamiento, eventos de envío de correo, notificaciones mostradas en el centro de notificaciones y registros de auditoría de acciones administrativas.",
        "Estos registros se usan para operar el servicio, diagnosticar fallos, proteger las cuentas frente a usos indebidos y cumplir obligaciones legales. No utilizamos herramientas de publicidad comportamental ni vendemos datos de uso.",
        "### Inactividad",
        "Las cuentas sin acceso durante largos periodos pueden marcarse como inactivas: enviamos un aviso por correo tras 23 días sin acceso y la cuenta se desactiva a los 30 días. Una cuenta desactivada puede reactivarse por el propio jugador subiendo una nueva demo válida. Las cuentas creadas hace menos de 30 días y las cuentas de administración no se ven afectadas por esta regla.",
      ],
    },
    {
      h: "6. Datos de partidas de Counter-Strike 2",
      p: [
        "El núcleo de CS2 INSIGHTS es el análisis de partidas. Cuando subes o importas una partida, tratamos los datos contenidos en la grabación, como mapa, marcador, rondas, eventos de combate, posiciones, utilidades y equipamiento.",
        "Una partida implica a otros jugadores. La grabación contiene los nicknames y los identificadores de Steam (SteamID) de todos los participantes. Estos datos se usan solo para reconstruir la partida e identificar cuál de los jugadores eres tú; no creamos perfiles de terceros a partir de partidas subidas por otra persona.",
        "La identificación del jugador en una partida se basa en el SteamID verificado de tu cuenta, nunca solo en el nickname.",
      ],
    },
    {
      h: "7. Archivos de demostración (.dem) subidos por los usuarios",
      p: [
        "Los archivos .dem los subes tú, directamente en la página de subida o mediante la extensión Match Importer, que solo transfiere archivos de tus propias partidas al flujo normal de subida de CS2 INSIGHTS.",
        "Antes del procesamiento, el archivo se valida (formato, tamaño y cabecera de demo de Counter-Strike 2) y se identifica con una huella SHA-256, lo que evita duplicados. Los archivos se guardan en almacenamiento privado y los procesa un servicio dedicado de lectura de demos.",
        "Sube solo grabaciones que tengas derecho a usar. Los archivos comprimidos se descomprimen solo para su lectura y con límites de tamaño.",
      ],
    },
    {
      h: "8. Datos derivados de los análisis de partidas",
      p: [
        "A partir de las partidas procesadas, CS2 INSIGHTS calcula datos derivados: estadísticas por partida y por periodo, tendencias, puntos fuertes y aspectos a mejorar, recomendaciones de entrenamiento y comparaciones con tus propias partidas anteriores.",
        "Estos datos derivados están asociados a tu cuenta y solo son visibles para otras personas cuando activas el perfil público o cuando forman parte de funciones de equipo en las que participas.",
      ],
    },
    {
      h: "9. Estadísticas, rendimiento y Player DNA",
      p: [
        "El CS2 PRO Score y el Player DNA son indicadores internos calculados a partir de tus partidas. Son herramientas de apoyo al entrenamiento: no son evaluaciones profesionales, no están calibrados con poblaciones externas y no producen efectos jurídicos sobre ti.",
        "Tú decides si estos indicadores aparecen en tu perfil público. Cuando el perfil público está desactivado, siguen siendo visibles solo para ti.",
      ],
    },
    {
      h: "10. Información de armas, mapas, rondas y jugadores",
      p: [
        "Los análisis incluyen información sobre armas utilizadas, rendimiento por mapa, resultados por ronda y duelos con otros jugadores de la partida. Estos datos proceden exclusivamente de las grabaciones subidas y se usan para construir las pantallas de análisis, los mapas de calor y el Arsenal.",
        "Cuando otro jugador aparece en uno de tus análisis, se identifica solo por los datos presentes en la propia grabación (como su nickname en esa partida).",
      ],
    },
    {
      h: "11. Datos de cuentas externas: Steam, FACEIT y Gamers Club",
      p: [
        "### Steam",
        "La vinculación con Steam usa el inicio de sesión oficial de Steam (OpenID). Recibimos tu SteamID confirmado y datos públicos del perfil. Nunca recibimos ni guardamos tu contraseña de Steam. El SteamID vinculado es el identificador principal de tu identidad en las partidas y, por norma del servicio, el propio usuario no puede cambiarlo una vez vinculado.",
        "### FACEIT",
        "Si usas el inicio de sesión de FACEIT, recibimos los datos de identificación que autorices en ese inicio de sesión. La importación de demos de FACEIT mediante la extensión no usa APIs privadas, cookies ni contraseñas: solo aprovecha la descarga que tú mismo iniciaste en el sitio de FACEIT.",
        "### Gamers Club",
        "La importación de partidas de Gamers Club se realiza mediante la extensión, dentro de tu propia sesión en el sitio, y solo salen de la extensión tu identificador y tu SteamID en esa plataforma, para confirmar que las partidas son tuyas.",
      ],
    },
    {
      h: "12. Funcionamiento de la extensión de Chrome Match Importer",
      p: [
        "La extensión CS2 INSIGHTS — Match Importer es opcional. Ayuda a llevar a CS2 INSIGHTS las demos de tus partidas de Steam, Gamers Club y FACEIT, siempre a partir de una acción tuya.",
        "• No lee contraseñas, no guarda cookies y no envía tokens de sesión a CS2 INSIGHTS.",
        "• Funciona solo en las direcciones que cada plataforma necesita y en el propio CS2 INSIGHTS.",
        "• Las ofertas de descarga de FACEIT se guardan solo en la memoria de la sesión del navegador, durante un máximo de 15 minutos.",
        "• Los archivos siguen el mismo flujo de subida que la página de subida, con las mismas validaciones.",
        "La política específica de la extensión está disponible en gamepro.network/extension-privacy.",
      ],
    },
    {
      h: "13. Datos tratados por el AI Coach",
      p: [
        "El AI Coach y el Asistente Técnico del equipo responden a tus preguntas basándose en tus métricas (o en las del equipo). Para ello tratamos el texto de tus mensajes, el historial de la conversación y un resumen estructurado de tus estadísticas.",
        "Las conversaciones están asociadas a tu cuenta y puedes borrarlas en cualquier momento. Los entrenadores IA son personajes ficticios sin relación con personas reales.",
      ],
    },
    {
      h: "14. Procesamiento por proveedores de inteligencia artificial",
      p: [
        "Las respuestas las genera un modelo de lenguaje de Anthropic (Claude). Si Anthropic no está disponible, responde un modelo al que se accede a través de OpenRouter, que dirige la solicitud a proveedores de inferencia. Enviamos la pregunta y el resumen de métricas necesario para la respuesta; no enviamos tu correo, tu contraseña ni identificadores de tu cuenta.",
        "Las respuestas pueden contener errores y deben leerse como sugerencias de entrenamiento. No tomamos decisiones automatizadas con efectos jurídicos sobre ti basadas en estas respuestas.",
      ],
    },
    {
      h: "15. Infraestructura, almacenamiento y procesamiento",
      p: [
        "CS2 INSIGHTS funciona sobre proveedores de infraestructura que tratan datos por cuenta nuestra:",
        "• Lovable Cloud: alojamiento de la aplicación, base de datos, autenticación y almacenamiento de archivos;",
        "• Cloudflare: red de entrega y ejecución de la aplicación;",
        "• Railway: servicio dedicado de lectura de demos;",
        "• Anthropic: modelo de lenguaje principal del AI Coach (Claude);",
        "• OpenRouter: acceso al modelo de lenguaje alternativo del AI Coach;",
        "• Hostinger: envío de correos transaccionales (confirmaciones y avisos);",
        "• Sender.net: envío de correos de novedades, solo a quien dio su consentimiento.",
      ],
    },
    {
      h: "16. Seguridad de la información",
      p: [
        "Aplicamos medidas técnicas y organizativas proporcionales al riesgo: conexiones cifradas, reglas de acceso por fila en la base de datos, funciones de servidor que comprueban la identidad de quien hace cada solicitud, secretos guardados fuera del código, validación de archivos subidos y registros de auditoría de las acciones administrativas.",
        "Ningún sistema es totalmente inmune a incidentes. Si se produce un incidente de seguridad que pueda afectar a tus datos, tomaremos las medidas necesarias para contenerlo y realizaremos las comunicaciones exigidas por la legislación aplicable.",
      ],
    },
    {
      h: "17. Control de acceso y permisos",
      p: [
        "Cada persona solo accede a sus propios datos privados. Los datos de equipo son accesibles para los miembros del equipo según los roles y permisos definidos por el propietario y el entrenador.",
        "El acceso administrativo está restringido a un número reducido de administradores, para soporte, seguridad y moderación, y las acciones administrativas relevantes quedan registradas.",
      ],
    },
    {
      h: "18. Cookies y tecnologías similares",
      p: [
        "En CS2 INSIGHTS, GamePro Academy y HUB ID, solo usamos el almacenamiento estrictamente necesario: la sesión de inicio, el idioma elegido y las preferencias de interfaz, guardados en tu navegador. No usamos cookies publicitarias ni de seguimiento de terceros.",
        "Nuestra infraestructura de red puede usar cookies técnicas de seguridad, necesarias para proteger el servicio frente a tráfico abusivo.",
        "En gamepro.gg y lobby.gamepro.gg también usamos Google Analytics para saber qué páginas se visitan y de dónde vienen las visitas. Guarda cookies en tu navegador (con nombres que empiezan por _ga) y envía a Google datos técnicos, como la dirección IP, el navegador y la página visitada. Estos datos no se usan para anuncios.",
        "En la Unión Europea, el Espacio Económico Europeo, el Reino Unido y Suiza, o cuando no podemos identificar el país, Google Analytics solo se activa después de que lo aceptes. En los demás países está activo por defecto, sobre la base de nuestro interés legítimo en medir la audiencia, y puedes desactivarlo cuando quieras.",
        "Puedes cambiar tu elección en cualquier momento en “Preferencias de cookies”, en el pie de página de gamepro.gg o en la página de reglas del Lobby. La elección vale para los dos sitios y se guarda durante seis meses en la cookie gp_consent. Si te suscribes al Pase GamePro desde gamepro.gg con la medición activa, los pasos de la suscripción también se cuentan en Google Analytics, sin nombre ni correo.",
      ],
    },
    {
      h: "19. Comunicaciones por correo electrónico",
      p: [
        "Enviamos los correos de servicio que la cuenta necesita para funcionar, como confirmación de registro, restablecimiento de contraseña, avisos de inactividad, avisos de cuenta y notificaciones de equipo. Estos correos forman parte del servicio y no dependen del consentimiento de marketing.",
        "Los correos de novedades, consejos de entrenamiento e información de CS2 INSIGHTS se envían solo a quien activó esta opción (sección 21).",
      ],
    },
    {
      h: "20. Integración con Sender.net",
      p: [
        "La lista de correos de novedades se gestiona en Sender.net. Cuando activas la opción, tu correo y tu idioma se sincronizan con un grupo de ese idioma. Cuando la desactivas, tu contacto se retira de esos grupos en el siguiente ciclo de sincronización.",
        "La sincronización no dispara automatizaciones ni campañas por sí misma. Si tu cuenta se elimina o se anonimiza, el consentimiento se borra y el contacto se retira de Sender.net.",
      ],
    },
    {
      h: "21. Consentimiento y preferencias de marketing",
      p: [
        "En el registro, la opción «Recibir las novedades por e-mail» aparece ya marcada; puedes desmarcarla antes de crear la cuenta. En el perfil, la tarjeta «Novedades por e-mail» te permite activar o desactivar la opción en cualquier momento y muestra la fecha de la última decisión.",
        "Cada activación y desactivación se registra con la versión del texto mostrado y la fecha. En las cuentas antiguas que aún no han elegido, no se registra nada hasta que la persona confirma o desactiva la opción en el perfil.",
        "Desactivar las novedades no afecta al resto del servicio ni a los correos de servicio.",
      ],
    },
    {
      h: "22. Comunicación de datos a prestadores de servicios",
      p: [
        "Solo compartimos datos con los prestadores indicados en la sección 15, en la medida necesaria para prestar el servicio, y con las plataformas externas cuando usas su inicio de sesión o vinculas tu cuenta con ellas.",
        "No vendemos datos personales. Podemos revelar datos cuando lo exija la ley, por orden de una autoridad competente o para proteger derechos y la seguridad del servicio y de los usuarios.",
        "La información de tu perfil público y del perfil público de tu equipo solo es visible para terceros cuando esas páginas están activadas.",
      ],
    },
    {
      h: "23. Transferencias internacionales de datos",
      p: [
        "Algunos prestadores pueden tratar datos fuera del Espacio Económico Europeo o fuera de Brasil. En esos casos, las transferencias se basan en los mecanismos previstos en el RGPD y la LGPD, como decisiones de adecuación o cláusulas contractuales tipo adoptadas por los propios prestadores.",
      ],
    },
    {
      h: "24. Plazos de conservación",
      p: [
        "Conservamos los datos solo durante el tiempo que exigen las finalidades descritas:",
        "• cuenta, perfil, partidas, demos y análisis: mientras exista la cuenta;",
        "• conversaciones con el Coach: mientras exista la cuenta o hasta que las borres;",
        "• direcciones IP de creación y último acceso: hasta 180 días;",
        "• datos de un equipo disuelto: borrados 30 días después de la disolución;",
        "• avisos de cambios de equipo ya enviados: borrados tras 30 días;",
        "• cola de sincronización de correos de novedades: elementos completados borrados tras 90 días;",
        "• registros de seguridad, auditoría y consentimiento: durante el tiempo que exijan la seguridad y las obligaciones legales.",
      ],
    },
    {
      h: "25. Eliminación de datos",
      p: [
        "Cuando se elimina una cuenta, se borran los datos personales asociados a ella. Las partidas compartidas con otros jugadores siguen disponibles para ellos, con las referencias a la cuenta eliminada anonimizadas.",
        "Algunos registros de integridad del procesamiento de partidas no pueden borrarse por razones técnicas y de auditoría. En esos casos la cuenta se anonimiza: el correo se sustituye y se borran el perfil, las direcciones IP y los consentimientos, de modo que los registros restantes dejan de identificar a la persona.",
      ],
    },
    {
      h: "26. Derechos de los interesados",
      p: [
        "Conforme al RGPD y a la LGPD, tienes derecho a:",
        "• confirmar si se tratan tus datos y acceder a ellos;",
        "• rectificar datos incompletos, inexactos o desactualizados;",
        "• solicitar la supresión de los datos, cuando proceda;",
        "• solicitar la portabilidad de los datos;",
        "• solicitar la limitación del tratamiento u oponerte a él, cuando proceda;",
        "• retirar tus consentimientos en cualquier momento;",
        "• obtener información sobre con quién se comparten los datos;",
        "• presentar una reclamación ante una autoridad de protección de datos: CNPD (Portugal) o ANPD (Brasil).",
      ],
    },
    {
      h: "27. Cómo ejercer tus derechos de privacidad",
      p: [
        "Muchas elecciones pueden hacerse directamente en la aplicación: editar tu perfil, activar o desactivar el perfil público, activar o desactivar las novedades por correo y borrar conversaciones del Coach.",
        "Para las demás solicitudes, usa el formulario de la página Tutorial y Soporte de CS2 INSIGHTS o escribe a support@gamepro.network desde el correo de tu cuenta. Podemos pedirte información adicional para confirmar tu identidad antes de atender una solicitud. Respondemos dentro de los plazos legales.",
      ],
    },
    {
      h: "28. Protección de menores",
      p: [
        "CS2 INSIGHTS está destinado a personas de al menos 13 años. Entre los 13 y los 18 años, el uso depende del consentimiento y la supervisión de los padres o tutores legales.",
        "Si sabemos que una cuenta pertenece a un niño por debajo de la edad mínima, o que un menor usa el servicio sin el consentimiento necesario, podremos suspender la cuenta y borrar los datos correspondientes.",
      ],
    },
    {
      h: "29. Cambios en esta política",
      p: [
        "Esta Política podrá actualizarse periódicamente para reflejar cambios en los servicios, en las prácticas de tratamiento de datos o en la legislación aplicable. La versión vigente estará disponible en esta página. Te recomendamos consultarla con regularidad para estar al tanto de posibles cambios.",
      ],
    },
    {
      h: "30. Disposiciones finales",
      p: [
        "Esta política debe leerse junto con los Términos de Uso. Las versiones de esta política en los cinco idiomas de CS2 INSIGHTS tienen el mismo contenido.",
        "Si alguna disposición de esta política se considera inválida, las demás siguen vigentes.",
      ],
    },
    {
      h: "31. GamePro Academy: datos tratados",
      p: [
        "GamePro Academy (gamepro.academy), la plataforma de cursos y entrenamientos del ecosistema GamePro, también sigue esta política. Funciona con infraestructura propia y una base de datos separada de CS2 INSIGHTS.",
        "En la Academy pueden tratarse:",
        "• datos de cuenta y registro, como nombre, correo, idioma preferido y, cuando lo indiques, país;",
        "• datos de acceso y seguridad, como sesiones, registros de inicio de sesión, confirmaciones de correo y verificaciones;",
        "• progreso de estudio: cursos y clases iniciados y completados, punto en el que te quedaste y fechas de acceso;",
        "• preferencias en la plataforma y mensajes enviados a soporte.",
        "Finalidades. Usamos estos datos para crear y proteger tu cuenta, habilitar los cursos a los que tienes acceso, guardar y mostrar tu progreso en cualquier dispositivo, sugerir la siguiente clase, enviar correos transaccionales (como la confirmación de registro y el restablecimiento de contraseña), dar soporte, prevenir abusos y mejorar los cursos con estadísticas agregadas de uso.",
        "Videos. Las clases en video pueden mostrarse con reproductores de terceros, como Dailymotion. Al cargar o reproducir un video, el proveedor puede recibir datos técnicos de tu dispositivo (como dirección IP, navegador y datos de reproducción) y usar cookies o tecnologías similares, según su propia política de privacidad.",
        "Separación de CS2 INSIGHTS. El progreso y la actividad en la Academy no alimentan el CS2 PRO Score, el Player DNA, las métricas ni el contexto del AI Coach de CS2 INSIGHTS. Del mismo modo, tus demos, estadísticas y análisis de CS2 INSIGHTS no se comparten con la Academy; CS2 INSIGHTS solo puede recomendar clases y enlazarlas.",
        "Conservación y eliminación. Los datos de la Academy se conservan mientras exista tu cuenta. Cuando se elimina la cuenta, los datos de registro y el progreso se borran o anonimizan, salvo lo que deba conservarse por obligación legal, seguridad o defensa de derechos, durante el tiempo necesario. Las copias de seguridad se sustituyen en ciclos regulares.",
        "Los derechos descritos en las secciones 26 y 27 se aplican igualmente a los datos de la Academy y pueden ejercerse por los mismos canales.",
      ],
    },
    {
      h: "32. HUB ID: identidad global de GamePro",
      p: [
        "HUB ID es la cuenta única del ecosistema GamePro, gestionada en id.gamepro.gg y usada para iniciar sesión en los productos de GamePro —como CS2 INSIGHTS, GamePro Academy y el Lobby— a medida que cada producto la adopta. Esta sección explica qué datos trata HUB ID y cómo circulan entre los productos.",
        "En HUB ID pueden tratarse:",
        "• datos de identificación: nombre, correo, identificador GamePro de 6 caracteres, país e idioma;",
        "• datos de autenticación y seguridad: contraseña (guardada solo en forma cifrada, nunca en texto legible), factores de verificación en dos pasos, llaves de acceso, sesiones, dispositivos y registros de inicio de sesión con fecha, hora y dirección IP;",
        "• datos de acceso: productos y funciones habilitados para tu cuenta, funciones y permisos;",
        "• datos de planes y suscripciones, cuando existan: producto contratado, estado, período e historial de cobros.",
        "Finalidades. Tratamos estos datos para permitir el inicio de sesión único, verificar tu identidad, proteger la cuenta frente a accesos indebidos y fraudes, controlar el acceso a cada producto, mantener registros de seguridad y auditoría, gestionar planes y suscripciones y cumplir obligaciones legales.",
        "Qué recibe cada producto. Cuando inicias sesión en un producto con HUB ID, el producto recibe solo lo necesario para identificarte y aplicar los permisos: el identificador de la cuenta, nombre, correo, idioma, país y los permisos de acceso de ese producto. Tu contraseña y tus factores de verificación nunca se envían a los productos.",
        "Qué no circula. Los datos propios de cada producto permanecen en él: las demos, estadísticas, análisis y conversaciones con el AI Coach de CS2 INSIGHTS no se envían a la Academy ni a HUB ID, y el progreso de cursos de la Academy no se envía a CS2 INSIGHTS. Las cuentas nunca se unen automáticamente solo por usar el mismo correo.",
        "Pagos. Cuando haya cobros, los datos de la tarjeta se introducen directamente en el proveedor de pagos (Stripe), que los trata según su propia política de privacidad. GamePro solo recibe lo necesario para gestionar la suscripción, como el estado del pago, importes, fechas, la marca y los últimos dígitos de la tarjeta.",
        "Conservación. Los datos de HUB ID se conservan mientras exista la cuenta. Los registros de seguridad y auditoría pueden conservarse más tiempo, el necesario para proteger la cuenta y el ecosistema, y los datos de cobro durante los plazos que exige la legislación fiscal y contable. Al eliminar tu HUB ID, se pone fin al acceso a todos los productos vinculados, y los datos de cada producto siguen las reglas de eliminación de ese producto.",
        "Puedes consultar y corregir tus datos en el panel de HUB ID y ejercer los demás derechos descritos en las secciones 26 y 27 por los mismos canales.",
      ],
    },
  ],
};
