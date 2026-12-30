# Decisiones

Registro de lo que se decidió para club-vanta.com, en orden. Cada entrada dice qué y por qué.

## 2026-11-23

### Propósito y público

- **Qué:** la página existe para aprovechar el dominio `club-vanta.com` y la suscripción de Claude. No hay clientes ni fines de lucro.
- **Público principal:** alguien de mazmo que está pensando "che, ¿y si voy a los alters de Vanta?".
- **Público secundario:** quien ya vino a un alter y vuelve a la página (por ejemplo, para las reglas).

### Contenido fijo

- `club-vanta.com/reglas` muestra las reglas de convivencia v0.2 (`reglas-v0.2.md`). Se corrige solo la ortografía; el contenido no cambia.

### Privacidad

- No se muestran nombres, perfiles ni fotos de asistentes. Motivo: las reglas prohíben el doxeo y las fotos, y existe una lista discreta.
- Los buscadores pueden indexar el sitio (decidido el 2026-11-23, ver "Cierre"). El sitio no muestra datos de personas.

### Dirección de diseño

- Estética "parecida a Velvet" quiere decir: oscuro, blanco y negro, con el logo como centro. No quiere decir copiar el tema de Velvet, que hoy es el tema por defecto de shadcn con Inter.
- Evitar el look genérico de IA. Método, según lo leído en r/ClaudeCode, VibeCurb y unslop-ui:
  - Decidir tokens a mano antes de construir (dos fuentes, pocos colores, un radio, una escala de espaciado) y decir qué se conserva, no solo qué se evita.
  - Una referencia real por sección y comparación por screenshots al mismo ancho.
  - Una "cosa rara" propia; el material ya existe: los conceptos y flyers de cada alter y la voz del club.
  - Contenido real, nada de stock ni blobs de gradiente.
  - Las listas de VibeCurb y unslop-ui sirven como filtro final, no como generador.
- Tipografía: nada de Georgia, Inter ni etiquetas en monoespaciada mayúscula. El usuario las ve "muy Claude" (feedback sobre el primer mock).
- El diseño tiene que ser creativo y visual, no una página de solo texto. Se exploran tres direcciones que salen de material propio: Terciopelo (luces tenues de Secret Face), Afiche (los flyers) y Corona (la geometría del logo). Mock: `.superpowers/brainstorm/*/content/direccion-visual.html`.
- De las tres direcciones, gustaron **Afiche** y **Corona**; Terciopelo queda descartada. Segunda ronda con cuatro variantes en esa línea: Noche de afiches, Muro, Corona en papel y Máscara (afiche visto a través del logo). Mock: `.superpowers/brainstorm/*/content/afiche-corona-v2.html`.
- Elegidos de la segunda ronda: el **Muro** (afiches en blanco y negro como pared, título que invierte colores), la **Máscara** (el afiche visto a través del logo) y el **"VANTA" vertical** de Noche de afiches. Se combinan en una sola home (mock `home-v3.html`).
- Textos rechazados del mock `home-v3.html`: "Club social. No secreto." (hero) y "...grupitos que te miden" (sección por qué Vanta). Motivo: definían a Vanta por lo que no es.
- **El foco del mensaje es "club social".** El hero dice solo "Club social." en grande. La sección "por qué Vanta" lleva "Un espacio humano hecho por humanos." (frase del post de Discreet).
- El público ya es de mazmo: no explicar términos de mazmo (qué es un alter, qué es mazmo). Se quitó "Alter es como mazmo llama a los afters".
- **El rojo de mazmo (`#e2574c`) se queda** como único color de acento, junto al blanco y negro del logo.
- **Flyers: no se buscan originales.** Se usa la portada del evento que guarda mazmo (`event.cover` en `api.mazmo.net/communities/<comunidad>/threads/<thread>`, por ejemplo `https://prod.mazmocdn.com/events/covers/wWYdwivkD.jpeg`). Es de unos 303x404 px, así que el diseño usa los flyers chicos o tratados (muro en blanco y negro, tiles de archivo, máscara de unos 400 px) para que la baja resolución no se note.
- La misma respuesta de mazmo trae `event.showLocation` (false en Discreet): se respeta, nunca se muestra la dirección.
- Las secciones "un espacio humano" y "cómo venir" de `home-v3.html` no gustaron (texto suelto, mitad derecha vacía, tres columnas genéricas). Se juntan en una sola sección; tres versiones en `porque-como-v1.html`: Carnet de socio, Códigos (marquesina) y Pegado en el muro.
- Elegido: **Carnet de socio** para "un espacio humano" + "cómo venir" (los 3 pasos como carnet del club, con casilleros y sello "Club social").
- Formato **cinta en movimiento** (marquesina): va **una sola cinta**, con los nombres de los alters (Spring Break, Discreet, Secret Face, Full Contact, Tan Selmo, San Telmo…), justo antes de alters pasados. La cinta diagonal sobre el hero se descartó. Mock: `home-v5.html`.
- Los nombres de la cinta son cortos ("Discreet"), pero en Velvet el nombre del meetup es el título completo del post ("Alter San Telmo - D I S C R E E T"). **Decidido: el nombre corto se deriva automáticamente del título**, sin campo nuevo en Velvet. Ejemplos reales que tiene que resolver: "Alter San Telmo - D I S C R E E T", "Alter Tan Selmo - Spring Break", "Alter a la Vuelta, San Telmo.", "Alter Tan Selmo "Secret Face"". La cinta también puede mostrar los nombres de lugar ("Tan Selmo", "San Telmo").
- Carnet de socio, ajustes: sin el sello circular "Club social", carnet más grande (alrededor de la mitad del ancho), y el título en dos líneas fijas: "Un espacio humano" / "hecho por humanos." (en rojo).
- **El link a `/reglas` es obligatorio** donde se mencionan las reglas: en el paso 3 del carnet y en el pie.
- Página `/reglas` (mock `reglas-v1.html`): mismo sistema visual (VANTA vertical fijo, títulos condensados, rojo). Franja roja "Leer este documento es obligatorio para entrar al alter", insignia de versión v0.2, y el texto agrupado en tres bloques: Convivencia, Compromiso (con la penalidad de 2 anotaciones en falso destacada) y En el lugar, más el cierre. Las reglas en negrita del original van resaltadas. Texto original con ortografía corregida, sin reescribir.
- Mock de `/reglas` aprobado.
- **Velvet no se menciona en la página**, por ahora.
- **Mobile:** se había dejado para el builder y se retomó (el público llega desde mazmo, casi seguro desde el celular). Mock `mobile-v1.html` a 375 px con dos opciones para "VANTA" vertical: A riel lateral angosto, B banda horizontal arriba con barra fija del próximo alter abajo. En ambas: todo apilado, máscara de unos 260 px, carnet a lo ancho, alters pasados en carrusel horizontal y a color (no hay hover). **Elegida B** (más ancho para el contenido, y la barra fija deja anotarse sin buscar el botón). Mock copiado a `docs/mocks/mobile.html` y sumado al documento de diseño.
- Auditoría contra lo aprendido en Reddit/VibeCurb/unslop-ui/humanizer: faltaban en el diseño la escala de espaciado, el radio, las reglas de movimiento, la comparación por screenshot al mismo ancho, el filtro final, la revisión del texto y la pasada a mano del equipo. Se sumaron al documento de diseño ("Sistema visual" y "Cómo se construye para que no parezca hecho por IA").
- Copy con la voz del club (ver `contexto.md`). El skill `humanizer` sirve para revisar texto generado.

### Próximo alter

- **Qué:** la página muestra el próximo alter de Club Vanta tomándolo de `alter-tracker-backend` (el backend de Velvet), con un endpoint público nuevo.
- **Por qué:** es lo que buscan los dos públicos, y el dato ya existe en Velvet. Cargarlo a mano en dos lados se desactualiza.
- No siempre hay fecha próxima. Sin fecha, la página lo dice y manda al perfil de mazmo y al canal de Telegram.
- Ritmo real: los alters se hacen cada 1 a 2 meses y se cargan en Velvet unas 3 semanas antes. O sea que entre un tercio y dos tercios del tiempo no hay fecha. **"Sin fecha" es el estado normal**, no un caso borde: la página tiene que verse completa y con sentido sin el bloque del próximo alter.
- Lo que hay en el backend hoy (tabla `meetups`): `name`, `date`, `mazmo_meetup_url`, `location_label`, `latitude`, `longitude`, `org_id`. El staff crea el meetup en Velvet pegando la URL de mazmo, y la fecha se trae de `api.mazmo.net/communities/<comunidad>/threads/<thread>`. Esa misma respuesta de mazmo trae el cuerpo del post.
- El endpoint público expone solo datos que ya son públicos en mazmo. Nunca dirección exacta ni coordenadas (algunas fechas dan la ubicación por privado), nunca nada de asistentes. Filtra por la organización Club Vanta: el backend es multi-organización.

### Infraestructura

- Hosting en Cloudflare, igual que Velvet.
- **Enfoque elegido: A, Astro en Cloudflare con render en servidor** para la home (datos del backend con caché corta) y `/reglas` estática. Descartados: Vite + React como Velvet (JS de más, la fecha aparece tarde) y Astro estático con rebuild diario (datos con hasta un día de atraso).
- **Todo lo de Cloudflare se declara en OpenTofu**, sin tocar la UI de Cloudflare. Patrón a seguir: `../velvet/infra/` y `../alter-tracker-backend/infra/cloudflare.tf`.
- Documento de diseño: `docs/superpowers/specs/2026-11-23-club-vanta-web-design.md`. Mocks aprobados copiados a `docs/mocks/`.

### Herramientas

- Grupo de plugins frontend activado en `.claude/settings.json` (frontend-design, a11y-audit, pw, apple-hig-expert, demo-video).

### Plan de implementación

- Dos planes, uno por repo: `docs/superpowers/plans/2026-11-23-backend-endpoint-publico.md` (se ejecuta en `../alter-tracker-backend`) y `docs/superpowers/plans/2026-11-23-sitio.md` (este repo). El backend va primero: el sitio genera sus tipos del `openapi.json`.
- **El endpoint público solo publica a Club Vanta.** Pedido del usuario: ninguna otra organización del backend lo tiene habilitado. Por eso la ruta es `GET /public/alters`, sin organización en la URL, y la organización sale del setting `PUBLIC_ALTERS_ORG_SLUG`. Sin el setting, 404. Descartado: `/public/organizations/{slug}/alters`, que dejaba pedir cualquier organización.
- **Lista plana en vez de `next` / `past`.** El sitio elige el próximo (margen de 12 horas después de la fecha). Motivo: si el backend falla, el sitio usa la última copia en caché y tiene que recalcular con la hora actual para no mostrar una fecha vieja como próxima.
- **Workers, no Pages.** El adapter de Astro 6 (`@astrojs/cloudflare` v13) apunta a Workers. OpenTofu declara el Worker (`cloudflare_worker`) y los dominios `club-vanta.com` y `www.club-vanta.com` (`cloudflare_workers_custom_domain`). El código lo sube `wrangler deploy` desde GitHub Actions en cada push a `main`: es código versionado, no configuración a mano en la UI. `www` redirige al apex desde el middleware de Astro.
- **Portadas por hotlink** a `prod.mazmocdn.com`, con `referrerpolicy="no-referrer"`, en blanco y negro con CSS.
- **Fecha bajo cada alter pasado:** el mock muestra "abr · máscaras y antifaces", pero el backend no tiene un subtítulo por alter. Va mes y año ("abr 2026").
- **E2E con Playwright** (grupo `pw` ya activo) contra `astro preview` (workerd) y un backend falso en Node. Sin el job `smoke` contra el backend real de Velvet: sobra para un solo endpoint de lectura.

### Logo y tokens

- **Logo vectorizado con potrace** desde `docs/mocks/vanta.jpg` (umbral 50 % sobre el doble de tamaño, `--turdsize 20`). Comparado lado a lado con el JPG: la V, la corona y el triángulo coinciden. `public/vanta.svg` y `public/vanta-mask.svg` son la silueta blanca sobre transparente (la máscara usa el canal alfa, no `mask-mode: luminance`); `public/favicon.svg` es el mismo trazo en rojo sobre negro.
- **Tokens que el mock usa y el plan no listaba:** `--white` (título del hero; hasta el 2026-12-04 con `mix-blend-mode: difference`), `--line` (`#2a2a2a`, bordes de la cinta) y `--mute-ink` (`#555555`, texto chico del carnet). Las sombras también son tokens (`--shadow-diag`, `--shadow-carnet`).
- **Filtro anti look de IA:** `tests/anti-ai-look.test.ts` recorre `src/**/*.{astro,css,ts}` (sin `src/api/types.ts`). Los colores solo se permiten en `src/styles/tokens.css`.

### Hero y próximo alter

- **En mobile, la línea roja "jueves · 20.30 · gratis" va a 19 px y no a 14 px como en el mock.** A 14 px, el rojo sobre papel da 3,18:1 y no pasa WCAG AA para texto chico (axe lo marca como `serious`). A 19 px en negrita cuenta como texto grande (alcanza con 3:1), así que el acento rojo del mock se mantiene.
- **Los tiles del muro del hero son todos 3:4**, en lugar de alternar las proporciones del mock (423:655 y 360:480). Las portadas reales de mazmo miden unos 303x404 (3:4); forzarlas a otra proporción recortaría los costados del flyer.

### Resto de la home

- **Perfil de mazmo:** el pie linkea a `https://mazmo.net/@ClubVanta`. Se probó abriéndolo: `mazmo.net/@ClubVanta` muestra el perfil y `mazmo.net/ClubVanta` da "Página no encontrada".
- **Rojo sobre papel en el carnet.** El rojo sobre papel no llega a 4,5:1, así que el texto chico en rojo no pasa WCAG AA (axe lo marca como `serious`). En escritorio, "PARA VENIR AL ALTER" y el link a `/reglas` van a 19 px en negrita (texto grande, alcanza con 3:1) en lugar de 14 y 16 px. En mobile no hay lugar para agrandarlos dentro del carnet: van en negro, y el link conserva el rojo en el subrayado.
- **Links del pie subrayados**, todos, y no solo el de reglas como en el mock: los contactos de Telegram van en gris y sin subrayado no se distinguen del texto.
- **Carnet entre 900 y 1100 px:** el título y el carnet no entran lado a lado, así que el carnet baja debajo del título (hasta 640 px de ancho). Alters pasados pasa de 5 a 4 columnas en ese tramo.
- **Cinta:** si hay pocos nombres, la lista se repite hasta tener al menos 8 y un número par, para que el loop `translateX(-50%)` no deje hueco ni cambie de color al reiniciar. Es `aria-hidden`; el título accesible de la sección es un `h2` oculto "Alters pasados".
- **"← deslizá para ver más"** del mock mobile va debajo del carrusel solo en pantallas de menos de 600 px y con 3 alters o más; el resto de esa línea del mock era una nota para el diseño.
- Sin portada, el tile muestra el nombre corto sobre `--ink-2` con un borde `--line`, en la misma proporción 3:4.

### /reglas

- **Número de las reglas sin resaltar: `#7a7a7a` y no `#555`.** El gris del mock (`#555`) sobre negro da 2,6:1 y no llega a 3:1 ni siquiera como texto grande (38 px). Se subió a `--num` (`#7a7a7a`, 4,5:1) y se mantiene claramente más apagado que el rojo de las reglas en negrita.
- **Colores del mock que faltaban como token:** `--ink-3` (`#1a1a1a`, fondo de la penalidad) y `--paper-soft` (`#d8d3c8`, texto corriente). Los bordes entre reglas usan `--line` (`#2a2a2a`) en lugar de `#262626`: la diferencia no se ve.
- **Texto de cada regla dentro de un `<span>`.** En el mock, `li` es una grilla y el texto en negrita dentro de la regla (`claramente consensuadas`) caía como una celda aparte y rompía la regla de las fotos. El `<span>` mantiene el texto idéntico y la regla en una sola celda.
- **El número del bloque ("01") y el título se separan con un espacio** en el HTML (el mock los pegaba); las palabras y el orden son los mismos.
- **Mobile sin mock propio:** banda "VANTA" horizontal de 110 px arriba, títulos de bloque encima de su lista, números de regla de 32 px.

### Cierre

- **Buscadores: se permite indexar.** `public/robots.txt` con `User-agent: *` y `Allow: /`. Motivo: el club no es una organización secreta ("somos un club social, no una organización secreta") y el sitio no muestra nombres, conteos ni fotos de asistentes, así que indexarlo no expone a nadie. Se sirve como archivo estático del Worker.
- **Textos revisados contra el filtro de IA y la voz del club.** Cambios: `<title>` de la home pasa de "Club Vanta" a "Club Vanta · Alters en San Telmo" (dice qué es en la pestaña y en el resultado de búsqueda); la `description` de la home deja de repetir el eslogan y dice los datos (club sin fines de lucro, jueves a las 20.30, San Telmo, gratis); la de `/reglas` tenía "Leelas" sin tilde (voseo: "Leélas") y decía "son pocas", que no es cierto (son 18), y pasa a "Leerlas es obligatorio para entrar".
- **Foco en la barra fija mobile.** El contorno rojo de `:focus-visible` desaparecía sobre la barra roja: en ese link va en negro. Además `scroll-padding-bottom` en `html` para que la barra no tape el elemento enfocado al tabular.
- **Se deja como está:** CLS de 0,05 en mobile (cambio de fuente al cargar Google Fonts; el umbral "bueno" es 0,1) y el título "CLUB SOCIAL." con `mix-blend-mode: difference`, que sobre los puntos más claros del muro baja el contraste; es el diseño aprobado del mock y el muro está oscurecido a propósito.

### Ajustes de la revisión final (2026-11-23)

- **`/reglas` se renderiza en el servidor, no prerenderizada** (el diseño decía "prerenderizada"). Motivo: el sitio usa `output: "server"` y así el middleware que redirige `www` a apex también corre sobre `/reglas`. El costo es mínimo: es texto fijo. Los assets estáticos (`robots.txt`, `/_astro/*`) responden 200 también en `www`, porque Workers los sirve antes del middleware.
- **Sin bindings que no estén en OpenTofu.** El adapter de Cloudflare agrega por defecto un KV `SESSION` (sesiones de Astro) y un binding `IMAGES`. El sitio no usa ninguna de las dos cosas, así que `astro.config.mjs` desactiva ambas (`session` con driver en memoria e `imageService: "passthrough"`), y el CI falla si `wrangler deploy --dry-run` lista un binding que no sea `ASSETS` ni las dos variables.
- **Privacidad en el límite del backend.** `getAlters` copia solo `short_name`, `title`, `date`, `mazmo_url`, `cover_url` y `excerpt`, y acepta únicamente URLs `https://`. La copia de la caché pasa por el mismo filtro. Las URLs `http://127.0.0.1` y `http://localhost` solo valen si la API configurada es local (el backend falso del e2e).
- **Portada rota.** El logo queda detrás de la portada: si la portada falla, la máscara se ve igual que sin portada.

### Sin fecha, logo liso (2026-11-24)

- **Sin próximo alter, la máscara muestra el logo liso** y no la portada del último alter en gris, como decía el diseño. Motivo: visto en el celular con el sitio publicado, la portada de Discreet es casi toda negra y la silueta del logo desaparecía sobre el fondo negro. Esa portada ya aparece en "Alters pasados". Con fecha, la máscara sigue mostrando la portada del próximo alter.

### Primer despliegue (2026-11-24)

- **Se siguió el runbook de `infra/README.md` tal cual:** secrets en GitHub, Worker vacío con `tofu apply -target`, `npm run deploy`, `tofu apply` para los dos dominios. Funcionó sin importar nada ni tocar el panel.
- **`ignore_changes = [tags]` en `cloudflare_worker.site`.** Cada `wrangler deploy` agrega el tag `cf:service=club-vanta-com`, y sin esto `tofu plan` mostraba un cambio después de cada deploy. Se probó: deploy, plan con diferencia; con el `ignore_changes`, plan sin cambios.
- **Verificado en producción:** `www` redirige con 301 a apex (también en `/reglas`), la home y `/reglas` dan 200, una ruta inexistente da 404, y la home muestra los alters reales sin ningún campo privado. Lighthouse mobile sobre el sitio publicado: accesibilidad, buenas prácticas y SEO en 100 en las dos páginas; CLS de 0,04 en `/reglas` por el cambio de fuente, ya aceptado arriba.

### Barra del hero de borde a borde (2026-11-24)

- **En escritorio, la barra papel del hero ("Alters para la comunidad de mazmo...") ocupa todo el ancho**, también sobre el riel de "VANTA", en lugar de arrancar donde empieza el título como en el mock. Motivo: pedido después de verla publicada; cortada dejaba asomar el muro entre el riel y la barra. El texto sigue alineado con el título.

### Tamaños de texto (2026-11-24)

- **Texto corrido en `rem` con `clamp()`**, con cinco tokens en `tokens.css` (`--text-label`, `--text-small`, `--text-body`, `--text-lead`, `--text-intro`). Motivo: en pantallas de 1440p el texto de 17 px se veía muy chico. `rem` respeta el tamaño de letra que la persona configura en el navegador; la parte en `vw` lo agranda en pantallas anchas. En el celular queda igual que antes (16 px el cuerpo) y llega a 22 px a 2560 px de ancho. Los títulos grandes, el carnet y la cinta no cambian: son piezas de diseño con tamaños fijos.
- **"PRÓXIMO ALTER" pasa de etiqueta chica a título rojo condensado** (28 a 48 px), y **sin fecha, "Todavía no hay fecha" deja de ir enorme**: va en el tamaño de una bajada, en negrita y sin mayúsculas. Motivo: que falte la fecha no es la noticia; el estado normal no tiene que gritar.


### Carnet tildable y sin texto de frecuencia (2026-11-24)

- **Los casilleros del carnet se tildan.** Son checkboxes reales (con el nombre del paso como etiqueta accesible) dibujados como el cuadrado del carnet; al tocarlos aparece un tilde rojo, como de birome, que se sale un poco del cuadrado. Motivo: el cuadrado vacío invita a tocarlo y antes no respondía. **No se guarda nada:** al recargar vuelven vacíos; es solo el detalle de tildar. El área de toque es unos 10 px más grande que el cuadrado para que funcione en el celular. Es la primera transición del sitio aparte de la cinta: usa solo `opacity` y `transform` con `--ease-out`, y sin transición con `prefers-reduced-motion`.
- **Sin fecha, el bloque del próximo alter es solo "Todavía no hay fecha" y el botón de Telegram.** Se sacó "Hacemos un alter cada uno o dos meses y lo publicamos en mazmo unas tres semanas antes. El último fue <nombre>." porque al usuario no le gustó. `NextAlter` ya no recibe el último alter.

### Modo SSL de la zona en este repo (2026-11-29)

- **`cloudflare_zone_setting.ssl` pasa a `infra/` de este repo.** Lo declaraba la parte de AWS de `../alter-tracker-backend`, que se dio de baja el 2026-11-29 cuando la API se mudó a Oracle Cloud. Motivo: es un ajuste de toda la zona `club-vanta.com`, no de la API, y destruirlo junto con AWS podía cambiar el modo para el sitio. Se sacó del state de ese repo y se importó acá sin cambios: sigue en `flexible`. Hoy no hay ningún origen que dependa de ese modo (el sitio es un Worker y la API entra por un Cloudflare Tunnel).

### Los alters pasan a los viernes (2026-12-04)

- **"jueves" queda tachado en rojo con "viernes" al lado** en el hero ("jueves · 20.30 · gratis") y en "Un bar. Un jueves. Gente charlando.". La `description` de la home dice "los viernes" sin tachar, porque en un buscador el tachado no se ve. Pedido del usuario: que se note el cambio de día. Se marca con `<del>` y `<ins>`; el estilo está en `base.css`. Va en un PR sin mergear hasta que el cambio de fecha sea oficial.
- **El tachado es una pincelada roja, no una línea.** Pedido del usuario: más artístico y dramático, como un trazo de pincel seco. Es `public/tachado.svg` (bordes irregulares, cerdas que dejan huecos, salpicaduras) usado como `mask` de un `::after` con `background: var(--red)`, así el color sigue saliendo de los tokens. Va inclinado -5° y mide 0,4 em de alto: con más tapa la palabra entera y ya no se lee qué cambió. "jueves" pasa a gris (`--mute-ink`, #555) para que pierda peso al lado de "viernes"; da 6,4:1 sobre el papel, así que axe sigue pasando.
- **"CLUB SOCIAL." del hero deja de usar `mix-blend-mode: difference`** y queda en blanco sólido encima del muro. Motivo: el usuario veía las portadas "por encima" del título; con el blend, el blanco se invertía sobre las partes claras de cada portada. Reemplaza lo aprobado en el mock y la nota de Lighthouse de arriba, que lo dejaba como estaba.


### Preview por PR (2026-12-04)

- **Cada PR contra `main` sube un Worker Preview** (`.github/workflows/preview.yml`, `npx wrangler preview --name pr-<número>`) y comenta la URL en la PR, igual que los previews de Cloudflare Pages de velvet. La URL queda fija mientras la PR siga abierta, se actualiza con cada push y el Preview se borra al cerrarla. Motivo: pedido del usuario, para ver cambios como el de jueves a viernes antes de mergear.
- **Viven en `workers.dev`** (`pr-<n>-club-vanta-com.krappramiro-jpg.workers.dev`), que agrega `X-Robots-Tag: noindex` solo. Producción sigue solo en los dominios propios (`workers_dev: false`); se prendió únicamente `preview_urls` (en `wrangler.jsonc` y en `infra/`).
- **Leen el backend real.** Los Previews no heredan `vars`, así que el bloque `previews` de `wrangler.jsonc` las repite. El endpoint público es de solo lectura, así que no hay riesgo en compartirlo.
- **Sin Previews para PRs de forks:** no reciben los secrets de Cloudflare.

### Página de música (2026-12-04)

- **`/musica` con la playlist de Spotify embebida.** Pedido del usuario, con el diseño a cargo de Claude. Sigue la estructura de `/reglas` (riel VANTA, link de vuelta, título condensado con la segunda línea en rojo, franja roja, intro) para que se lea como parte del mismo sitio.
- **Un disco que sale de su funda.** El reproductor va dentro de una funda color papel; detrás asoma un vinilo hecho solo con CSS (surcos con `repeating-radial-gradient`, etiqueta roja con VANTA), al costado en escritorio y arriba en el celular. Gira solo la etiqueta: los surcos se ven iguales en cualquier ángulo y una caja cuadrada girando se salía de la página por las esquinas. Con `prefers-reduced-motion` no gira.
- **La regla anti "look de IA" de `border-radius` ahora deja pasar los círculos (`50%`).** Lo que evita son las tarjetas con esquinas redondeadas; un disco tiene que ser redondo.
- **El link de la playlist vive en `src/lib/playlist.ts`.** Los E2E responden al iframe de Spotify con una página vacía: prueban que se embebe la playlist correcta, no a Spotify.
- **El shell de las páginas internas pasa a `src/layouts/Inner.astro`** (riel, link de vuelta y pie), compartido por `/reglas` y `/musica`, en vez de copiarlo.
- **El pie suma una cuarta columna, "Música".**
- **Es la playlist de lo que suena en los alters**, no una para escuchar antes o después de ir. Corrección del usuario: el texto ahora dice "La música que suena en el alter" y "Estas son las canciones que ponemos en los alters". Se sacó "¿Falta un tema? Mandanos un privado en mazmo", que no era algo que el club ofreciera.
- **Desde 1400 px, texto y disco van lado a lado**, y el disco, el título y el reproductor crecen con el ancho (`--disc`, `clamp()`). Motivo: en 1440p la página quedaba con media pantalla vacía. Por debajo de 1400 px sigue en una columna, porque al lado el reproductor quedaba demasiado angosto. `Inner.astro` suma la prop `wide` para que esta página use todo el ancho; `/reglas` mantiene el ancho de lectura.

### Archivo de alters (2026-12-04)

- **`/alters` lista todos los alters, del más nuevo al más viejo**, con el próximo arriba marcado como "Próximo". Pedido del usuario entre las ideas de subpáginas; el diseño quedó a cargo de Claude. El endpoint público devuelve todos los alters, sin límite, así que el archivo crece solo.
- **Una página, no una por alter.** El backend solo da nombre, fecha, flyer, link y la primera línea del post: no alcanza para llenar una página por fecha. Cada fila tiene un ancla estable con la fecha local (`#alter-2026-11-19`) para poder linkear una en particular.
- **Fila tipo libro de actas:** el día grande en League Gothic, el flyer 3:4 y el texto. El flyer va en gris y se colorea al pasar el mouse, como en la home; el del próximo va siempre en color, y su fecha en rojo. En el celular la fecha va en una línea arriba y el flyer al lado del texto.
- **El título del backend se muestra solo si dice algo más que el nombre corto** (sin contar un "Alter" adelante). Con los datos de hoy no aparece en ninguno.
- **Sin numerar los alters.** El backend no tiene los primeros (el AA y el MD), así que un número de orden quedaría mal.
- **Sin alters (o backend caído sin copia en caché),** la página responde 200 y manda al perfil de mazmo.
- **La home linkea al archivo** desde "Alters pasados" ("Todos los alters →"). La carga de alters con la configuración del Worker pasa a `src/lib/load-alters.ts`, compartida por las dos páginas.
- **Sin texto de introducción** debajo de la franja: el usuario lo sacó ("Los alters que hicimos, del más nuevo al más viejo...").
- **Ancho completo en escritorio.** Desde 1400 px la página usa todo el ancho (`Inner` con `wide`), los alters van en dos columnas (`minmax(760px, 1fr)`: una a 1440, dos a 1920 y a 2560) y el título y la franja crecen con el ancho. Motivo: con el ancho de lectura, a 2560 px quedaba más de media pantalla vacía.
- **Extractos elegidos a mano** en `src/lib/excerpts.ts`, por el final de la URL del post. El backend toma el primer párrafo del post y vuelve a leerlo de mazmo en cada sincronización, así que corregirlo en la base no dura. Full Contact abría con "📣❗❗ LEAN TODO, INFORMACIÓN IMPORTANTE..." y pasa a "Esta vez, Club Vanta entra en Full Contact.", copiado tal cual de más abajo en el mismo post. Se aplica en `loadAlters`, así que vale para toda página que lea alters.


### Guía para la primera vez (2026-12-04)

- **`/primera-vez` junta lo que alguien pregunta antes de su primer alter.** Pedido del usuario entre las ideas de subpáginas; el diseño quedó a cargo de Claude. Sigue la estructura de `/reglas` (riel, título condensado con la segunda línea en rojo, franja roja, bloques numerados) para que se lea como parte del mismo sitio.
- **Todo sale de las reglas y de `contexto.md`; nada inventado.** Precio, prácticas, fotos, desnudez, bebida de afuera, perfil de mazmo, penalidad de las 2 anotaciones en falso, lista discreta y códigos de vestimenta están en las reglas o en los posts. No se promete nada que el club no haya dicho (por ejemplo, cómo darse de baja de un post).
- **No dice el día de la semana**, solo "a las 20.30" y que el día está en el post. Motivo: la PR #5 cambia los alters de jueves a viernes y todavía no es oficial.
- **"Sí y no" arriba de las preguntas:** dos columnas, papel para lo que va y oscuro para lo que no, con "Sí" y "No" grandes en rojo. La palabra grande se dibuja con CSS (`content: "Sí" / ""`, texto alternativo vacío) y el `h3` "Lo que sí" queda solo para lectores de pantalla. Motivo: como texto, el rojo sobre papel no llega al contraste que pide axe, y la primera versión, con la palabra detrás de la lista, tapaba el texto.
- **Las preguntas clave van con el número en rojo**, como las reglas en negrita de `/reglas`: lista discreta, ir sin conocer a nadie, leer las reglas.
- **La home linkea a la guía** desde la sección del carnet: "¿Primera vez? Leé esto antes de venir →", debajo del texto que acompaña al título.
- **Ancho completo en escritorio.** Desde 1400 px usa todo el ancho (`Inner` con `wide`), las preguntas van en columnas (`minmax(560px, 1fr)`: una a 1440, dos a 1920, tres a 2560) y el título y la franja crecen con el ancho. Desde 1800 px, cada lista de "Sí y no" va en dos columnas. Motivo: pedido del usuario; a 2560 px quedaba más de media pantalla vacía. Desde ahora es regla del sitio (ver `CLAUDE.md`).
- **Texto de entrada: "Si nunca viniste, esto es lo que tenés que saber."** Lo pidió el usuario, en lugar de "esto es lo que nos preguntan antes de la primera vez. Lo que no esté acá, preguntalo por privado." La invitación a preguntar por privado sigue al final, en "¿Te quedó una duda?".
- **Cada pregunta alinea su contenido arriba** (`align-content: start`): en la grilla de columnas, la pregunta más corta de una fila repartía la altura sobrante y la respuesta quedaba lejos del título.
- **"¿Qué me pongo?" linkea a `/alters`**, donde están los flyers de todas las fechas, para que las dos páginas nuevas se conecten.

### /reglas a todo el ancho y pie con todas las páginas (2026-12-04)

- **`/reglas` usa todo el ancho en escritorio**, por la regla de `CLAUDE.md`. Pedido del usuario: a 2560 px quedaba media pantalla vacía. Desde 1400 px el título y la franja crecen con el ancho; desde 1700 px cada lista de reglas va en dos columnas (el número sigue el orden de lectura, de arriba abajo y después la segunda columna) y en "Compromiso" los textos van a la izquierda y la penalidad a la derecha. Por debajo de 1700 px, dos columnas dejaban las reglas demasiado angostas.
- **El pie linkea a todas las páginas:** suma "Primera vez" y "Alters" a mazmo, Telegram, Reglas y Música. Seis columnas en una fila desde 1800 px; por debajo, dos filas de tres, porque a 1400 px seis columnas no dejaban lugar para `club-vanta.com/primera-vez`. Los links pueden cortarse en cualquier punto (`overflow-wrap: anywhere`) para no desbordar en el ancho más justo.

### Registro de gente sin mazmo desde el sitio (en diseño, 2026-12-08)

- **Objetivo:** un `/anotate` en club-vanta.com para que alguien sin cuenta de mazmo pida ir a un alter. Todavía no hay spec ni plan; esto junta lo acordado hasta ahora.
- **Entra como solicitud, no como RSVP.** El form crea una solicitud pendiente; el staff la aprueba o la rechaza en Velvet. No aparece en la lista de RSVP hasta que la aprueban. Motivo: alguien sin mazmo no trae perfil ni historial, los bans se apoyan en mazmo, y si el token se filtra el daño queda en una cola de solicitudes.
- **Aprueba cualquier STAFF de la org**, no solo ADMIN.
- **El contacto es el teléfono, y la persona recibe un WhatsApp.** El form pide el número, guardado en formato internacional (E.164). Primera versión sin integrar Meta: cada solicitud en Velvet tiene un botón "Escribir por WhatsApp" (link `wa.me/<número>?text=...` con el mensaje ya escrito) que un STAFF manda desde el teléfono del club. Si el número es falso, nadie contesta y se rechaza. La API de WhatsApp Business queda para más adelante, si el volumen lo pide.
- **Los teléfonos se guardan para siempre**, también los de solicitudes rechazadas o vencidas. Decisión del usuario.
- **Solo se puede pedir ir al próximo alter.** El form apunta siempre al próximo, sin configurar nada en Velvet.
- **El form pide:** alias, teléfono, "Leí y acepto las reglas", "Soy mayor de 18" y, opcional, quién le recomendó el club.
- **Al rechazado no se le avisa.** Solo recibe un mensaje quien fue aprobado.
- **El teléfono es de la org, no del guest.** Va en una tabla de contactos por org, único dentro de cada org y editable por STAFF. Motivo: los guests son globales, y con el teléfono en el guest una org vería el número que la persona le dio a otra, o podría averiguar si un número existe en otra org. Alguien que vino por la web y después se hace cuenta de mazmo se vincula al mismo guest con el flujo que ya existe para los walk-in, y conserva su contacto en la org.
- **Se puede fusionar dos guests.** Motivo: si la persona se anota por mazmo antes de avisarnos, la sincronización le crea otro guest, y hoy vincular esa cuenta da 409. La fusión pasa RSVPs, bans e historial a uno y borra el otro. Un STAFF fusiona solo si el guest absorbido es exclusivo de su org (el caso del guest creado desde la web); si no, solo un SITE_ADMIN.
- **Desde qué WhatsApp sale el mensaje** (un número compartido del club o el de cada STAFF) queda sin definir.
- **Velvet avisa dentro del alter:** al entrar al meetup se ve "Tenés X solicitudes pendientes", separado de la lista de RSVP. La forma exacta en la UI queda abierta.
- **Sitio y backend se autentican con API tokens por organización**, al estilo de los tokens de cuenta de Cloudflare: permisos elegidos de un catálogo, varios tokens por org, cada uno con su vencimiento, secreto visible una sola vez y posibilidad de rotarlo. El token vive solo como secret del Worker, nunca en el navegador. El de club-vanta.com lleva solo el permiso de crear solicitudes.
- **El token no frena el abuso desde el form:** para eso van Turnstile y límite de pedidos en el Worker, declarados en OpenTofu.
- **Cada org tiene sus propios guests** (2026-12-09). Motivo: hoy los guests son globales y cualquier usuario aprobado de cualquier org los lista, con nombres, Instagram y perfil; con el registro sin mazmo se sumarían teléfonos y alias. Con guests por org, la misma persona en dos orgs son dos guests, y la base impide cruzarlos. Propuesta del usuario; reemplaza la tabla de contactos por org. Spec en `../alter-tracker-backend/docs/superpowers/specs/2026-12-09-guests-por-organizacion-design.md`; va antes que `/anotate`, y el spec de `/anotate` se reescribe sobre esa base con los arreglos de la revisión.
- **Guests por org: decisiones cerradas** (2026-12-09). Despliegue en un solo corte con Velvet en mantenimiento avisado. Se conserva todo el historial de quienes se anotaron y no fueron (sus RSVPs asignan al guest a la org del alter). Los guests sin ningún RSVP, ban ni evento de org se borran. No se van a mover guests entre orgs. A futuro, el SITE_ADMIN podrá ver y relacionar guests de varias orgs.
- **Guests por org: plan escrito y revisado por un agente** (2026-12-09). Plan en `../alter-tracker-backend/docs/superpowers/plans/2026-12-09-guests-por-organizacion.md` (backend, Velvet y corte). La revisión sumó una regla a la migración: ninguna org hereda acciones del staff de otra. Los eventos globales de un guest van a la org de quien los hizo, y en la org original el actor de otra org queda anónimo. Los tokens de API, Turnstile y las solicitudes no entran en este plan: van en el de `/anotate`, después de reescribir su spec.
- **Spec de `/anotate` reescrito sobre guests por org** (2026-12-10). Spec en `docs/superpowers/specs/2026-12-08-registro-sin-mazmo-design.md`. Reemplaza dos entradas de arriba: el teléfono va en el guest (`guests.phone`, único por org), sin tabla de contactos, y la fusión es siempre dentro de una org y la hace cualquier STAFF. Arreglos de la primera revisión que cambian el diseño:
  - El backend define el próximo alter abierto (fecha futura, sin finalizar) y el endpoint público lo marca con `accepts_registrations`. El form manda el alter que mostró y el backend responde 409 si ya no es el abierto. Motivo: el sitio considera próximo a un alter hasta 12 horas después de empezar, y el pedido caería en un alter cerrado o en otro.
  - Respuesta `202` sin cuerpo, con `UNIQUE (meetup_id, phone)` en las solicitudes. Un número baneado o ya anotado también se guarda, para que el STAFF lo vea. Sin `Idempotency-Key`, `ip_allowlist` ni `not_before`.
  - Aprobar a un guest baneado en la org da 409: primero se levanta el ban. Aprobar sobre un RSVP cancelado lo reactiva como `WEB`. Desfinalizar no devuelve las solicitudes vencidas a pendientes.
  - `is_walkin` pasa a `source` (`MAZMO`, `WALKIN`, `WEB`); la API mantiene `is_walkin` derivado para no romper Velvet entre deploys.
  - La fusión y las sincronizaciones de la misma org no corren a la vez (lock por org en Postgres).
  - Límite de pedidos con el binding de rate limiting de Workers (3 por IP cada 60 segundos), no con una regla del WAF: en el plan Free la regla tiene período fijo de 10 segundos y no cubre las Previews. Las Previews no tienen token y no llaman al backend.
  - Borrar un token es lógico, para que la auditoría siga apuntando a algo.
- **Segunda revisión del spec de `/anotate`** (2026-12-10). La sincronización de un meetup pasa a escribir en una sola transacción con un lock de Postgres por org, que también toman la fusión y la aprobación: con los commits intermedios de hoy, un lock no alcanza. La fusión mueve la fila de RSVP con el check-in más temprano sin tocar `has_arrived`, porque el trigger de llegada pisaría la hora. Toda ruta con `{token_id}` o `{request_id}` busca con el `org_id` de la ruta. `event_log.actor_token_id` usa una FK compuesta con la org. El sitio no se despliega antes de que Velvet muestre las solicitudes.
- **Plan de `/anotate` escrito** (2026-12-10), en `docs/superpowers/plans/2026-12-10-registro-sin-mazmo.md`: tres partes (backend, Velvet, sitio) sobre un contrato de API común. Backend y Velvet en la rama `feat/registro-sin-mazmo`, sitio en `feat/anotate`. Las reglas (`docs/reglas-v0.2.md:17`) prohibían venir sin perfil de mazmo: ver la entrada siguiente.
- **La regla de mazmo cambia** (2026-12-10). Decisión del club: se puede participar sin perfil de mazmo pidiendo lugar en `/anotate` y con la aprobación del staff. Cambian `/reglas`, `/primera-vez` y el carnet de la home, en la misma PR que `/anotate` (si salieran antes, prometerían un form que no existe). `docs/reglas-v0.2.md` sigue siendo la transcripción literal del PDF, con una nota del cambio. El texto nuevo queda provisorio hasta que lo apruebe el usuario.
- **Texto nuevo de la regla de mazmo, aprobado** (2026-12-10): "Para participar hay que tener perfil en mazmo.net, o pedir tu lugar en club-vanta.com/anotate y que el staff lo apruebe." En el carnet de la home, "Perfil en mazmo" pasa a "Anotado", con la línea chica "Por mazmo o por club-vanta.com/anotate".
- **`/anotate` en el sitio** (2026-12-12). La página muestra el alter abierto y el form; el Worker revisa el límite, el tamaño del cuerpo, Turnstile y los campos, y recién ahí llama al backend con el token. Decisiones de la implementación:
  - **Siteverify falso en e2e.** La clave secreta de prueba de Turnstile acepta cualquier token, así que con ella no se puede probar un Turnstile que falla. El build de e2e apunta `TURNSTILE_VERIFY_URL` al backend falso, que responde éxito o error según el escenario. El Worker solo usa esa URL si es local.
  - **`example.com` solo en Previews y e2e.** Con las claves de prueba, siteverify responde `hostname: "example.com"`. Ese hostname va en `TURNSTILE_HOSTNAMES` de `previews` y `env.e2e`, nunca en producción; un test de Vitest lee `wrangler.jsonc` y lo verifica.
  - **El form vuelve vacío tras un error.** La redirección lleva solo `?error=<campo>`, nunca los valores: el alias y el teléfono no quedan en la URL, el historial ni los logs. La persona los vuelve a escribir.
  - **El límite falla abierto.** Si el binding de rate limiting falla, el pedido sigue y se registra `anotate.limiter_error`: Turnstile y la restricción única del backend siguen frenando el abuso. Con IPv6 la clave es el prefijo /64, porque una conexión suele tener uno entero.
  - **Las Previews se marcan con `ANOTATE_PREVIEW`.** Solo el bloque `previews` la define. Así, "Esta vista previa no envía pedidos" nunca aparece en producción aunque falte el token; ahí la falta del token o de la clave de Turnstile es un error normal y un `console.error`.
  - **CI frena la sitekey provisoria.** El último paso del job de chequeos falla si la `TURNSTILE_SITE_KEY` de producción empieza con `pending-` o es una clave de prueba, porque mergear a `main` despliega.
  - **Textos provisorios.** Todo el copy de `/anotate` (títulos, descripción, aria-labels, alt del flyer, mensajes de error) llevó `COPY PROVISORIO` hasta que el usuario lo revisó el 2026-12-12. En esa revisión: "Alias" pasó a "¿Cómo querés que te llamemos?", "si va" a "si queda aprobado" y "el staff revisa" a "desde la organización revisamos", porque solo los admins aprueban.
  - **Sin link desde la home ni el pie.** El spec no lo pide; queda para que decida el usuario. Por ahora la linkean `/reglas` y `/primera-vez`, y el carnet de la home nombra la dirección sin link.
- **Usuario de Telegram en `/anotate`** (2026-12-12). El form pide el usuario de Telegram, obligatorio, después del teléfono. Spec en `docs/superpowers/specs/2026-12-12-telegram-anotate-design.md` y plan en `docs/superpowers/plans/2026-12-12-telegram-anotate.md`. Decisiones del usuario: obligatorio en todo el sistema, se trata como el teléfono (solo lo ven los admins), el teléfono sigue siendo la única llave, y se valida y precarga el mensaje como dice la documentación oficial de Telegram. Decisiones tomadas en la implementación:
  - **Reglas de Telegram al pie de la letra.** `account.checkUsername` en core.telegram.org: a-z sin importar mayúsculas, 0-9 y `_`, de 5 a 32 caracteres. Sin la regla de "empieza con letra", que la documentación no pide. Se sacan los espacios de los bordes, un `t.me/` (con o sin `https://`) y un `@` inicial; un espacio en el medio deja el valor inválido, porque pegarlo podría apuntar a otra persona.
  - **Mensaje precargado con `t.me/<usuario>?text=`.** La documentación de los links de usuario público lo define, así que el botón de Velvet funciona como el de WhatsApp, sin copiar al portapapeles.
  - **Pedido repetido.** Como con el alias, un segundo envío del mismo teléfono para el mismo alter no cambia el usuario de Telegram guardado.
  - **El usuario completo queda en el registro de eventos.** A diferencia del teléfono, que se guarda enmascarado, el cambio de Telegram guarda el valor anterior entero para poder volver atrás; el staff lo ve como `[hidden]`.
  - **La señal de "otro invitado con ese Telegram" es solo para admins**, porque sale de un dato de contacto y el staff no puede aprobar.
  - **La confirmación del reemplazo vive en Velvet.** Si otro admin cambia el usuario entre que se cargó la lista y se aprueba, se reemplaza sin preguntar, pero queda en el registro.
  - **Fuera de alcance:** cargar Telegram al crear un invitado a mano o por mazmo, y mostrarlo en el directorio. Se carga editando la ficha.
  - **Logs del Worker.** El usuario va enmascarado con la regla del backend (primer y último caracter).
  - **Migración sin backfill**, con una guarda que corta el deploy con un mensaje claro si hubiera solicitudes guardadas. No se pudo confirmar en la base de producción (el agente no tiene permiso para consultarla), así que vale la palabra del usuario y que ningún alter aceptaba solicitudes.
