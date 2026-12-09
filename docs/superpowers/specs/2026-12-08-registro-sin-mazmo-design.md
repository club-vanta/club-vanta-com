# Registro de gente sin mazmo: diseño

Fecha: 2026-12-08. Estado: borrador, **a reescribir** sobre guests por organización (`../alter-tracker-backend/docs/superpowers/specs/2026-12-09-guests-por-organizacion-design.md`), con los arreglos de la revisión del 2026-12-09.

Abarca tres repos: `../alter-tracker-backend` (tokens, solicitudes, teléfono, fusión), `../velvet` (revisión de solicitudes, teléfono, fusión) y este (`/anotate`). Las decisiones, con su motivo, están en `docs/decisiones.md`, sección "Registro de gente sin mazmo desde el sitio".

## Intención

Hoy solo se puede ir a un alter anotándose en el post de mazmo. Hay gente que quiere venir y no tiene cuenta, ni quiere hacerse una antes de conocer el club. `club-vanta.com/anotate` les deja pedir ir al próximo alter con su teléfono. El staff revisa cada pedido en Velvet y, si lo aprueba, le escribe por WhatsApp.

## Objetivos

1. Alguien sin mazmo puede pedir ir al próximo alter desde `club-vanta.com/anotate`.
2. El pedido llega a Velvet como **solicitud pendiente**, nunca directo a la lista de RSVP. Cualquier STAFF de la org la aprueba o la rechaza.
3. Al aprobarla, el guest aparece en la lista del alter, y el STAFF tiene un botón para escribirle por WhatsApp con el mensaje ya armado.
4. El backend acepta solicitudes solo del sitio de la org, autenticado con un API token de la org, y el sitio frena el abuso antes de llegar al backend.
5. Una persona que vino por la web y después se hace cuenta de mazmo queda como **un solo guest**, aunque la sincronización ya le haya creado otro.

## No objetivos

- No se envían WhatsApp automáticos. No hay integración con Meta (queda para más adelante, si el volumen lo pide).
- No se puede pedir ir a un alter que no sea el próximo.
- No se le avisa al rechazado.
- No hay login para quien pide ir, ni página para ver el estado de la solicitud.
- No se reemplaza a mazmo: quien tiene cuenta se sigue anotando en el post.

## Anti-objetivos (fracaso aunque funcione)

- **Que alguien quede en la lista sin que un STAFF lo vea.**
- **Que el form revele algo:** si un número está baneado, ya pidió, o quiénes van. La respuesta pública es siempre la misma.
- **Que el token del sitio sirva para leer datos** o para algo más que crear solicitudes.
- **Que la misma persona quede partida en dos guests** y un ban alcance a uno solo.
- **Que una sincronización con mazmo cancele un RSVP aprobado desde la web.**
- **Que una org vea el teléfono que la persona le dio a otra**, o pueda averiguar si un número está registrado en otra org.

## 1. API tokens por organización (backend)

Modelo tomado de los account API tokens de Cloudflare: tokens de la org (no de un usuario), permisos de un catálogo, vencimiento, secreto visible una sola vez, rotación con período de gracia.

**Tabla `api_tokens`:**

| Campo | Notas |
| --- | --- |
| `id` (uuid) | |
| `org_id` | La org dueña. El token solo actúa sobre ella. |
| `name` | Para qué es ("Sitio club-vanta.com"). |
| `permissions` | Lista de permisos del catálogo. |
| `not_before`, `expires_at` | Opcionales. `expires_at` nulo es sin vencimiento. |
| `ip_allowlist` | Opcional, CIDR. No se usa para el Worker (sale por IPs compartidas de Cloudflare). |
| `status` | `active` o `disabled`. |
| `secret_hash` | SHA-256 del secreto. |
| `prev_secret_hash`, `prev_expires_at` | Secreto anterior durante el período de gracia de una rotación. |
| `created_by_id`, `created_at` | |
| `last_used_at`, `last_used_ip` | |

- **Formato:** `vnt_` + 40 caracteres aleatorios (base62) + checksum de 6. El prefijo permite detectarlo si se filtra a un repo. Como el secreto es largo y aleatorio, alcanza con SHA-256 (no hace falta Argon2) y se busca directo por hash.
- **Catálogo inicial: un solo permiso, `registrations:create`.** La tabla admite más; cada permiso nuevo se agrega cuando una integración real lo necesite.
- **Reglas:** solo un ADMIN de la org crea, rota, deshabilita o borra tokens. Un token nunca tiene permisos que su creador no tenga. **Ningún permiso permite manejar tokens.**
- **Rotar:** secreto nuevo, mismos permisos. El ADMIN elige el período de gracia (de inmediato a 30 días); mientras dura, valen los dos.
- **Endpoints (JWT de usuario, ADMIN de la org):** `POST /organizations/{org_id}/api-tokens` (devuelve el secreto una vez), `GET` (lista, sin secretos), `POST .../{id}/roll`, `PATCH .../{id}` (nombre, estado, vencimiento), `DELETE .../{id}`. Con el token: `GET /api-tokens/verify`.
- **Autenticación:** nueva dependencia en `app/core/deps.py`, `require_token_permission("registrations:create")`, que devuelve un principal de token (no un `User`). En `event_log` el actor queda como el token: se agrega `actor_token_id` nullable.

## 2. Solicitudes (backend)

**Tabla `registration_requests`:** `id`, `org_id`, `meetup_id`, `phone` (E.164), `alias`, `referred_by` (opcional, texto), `accepted_rules_at`, `confirmed_adult_at`, `status` (`pending`, `approved`, `rejected`, `expired`), `guest_id` (al aprobar), `decided_by_id`, `decided_at`, `created_at`, `created_via_token_id`.

- **Crear:** `POST /integrations/registrations` con el token. El backend elige el próximo alter de la org (la misma regla que el endpoint público) y rechaza con 409 si no hay o si ya empezó. Pide `Idempotency-Key`.
- **Respuesta pública uniforme:** si el mismo teléfono ya tiene una solicitud para ese alter, no se crea otra y se responde igual (202). Lo mismo si el número es de un guest baneado o ya anotado.
- **Los teléfonos se guardan para siempre**, también en solicitudes rechazadas o vencidas.
- **Listar y decidir (JWT, STAFF de la org):** `GET /meetups/{id}/registration-requests?status=pending`, `POST .../{rid}/approve`, `POST .../{rid}/reject`. Cada fila trae señales para el STAFF, calculadas **solo con datos de la org**: "este número pidió N veces antes (M rechazadas)", "este número es de un guest" y "ese guest está baneado".
- **Aprobar:** si el teléfono ya es de un guest **en esta org**, se usa ese guest; si no, se crea uno (`displayname` = alias) y su contacto en esta org. Se crea el `MeetupRsvp` con `source = WEB`. Todo en un commit, con `event_log`.
- **Vencer:** al finalizar el meetup, las pendientes pasan a `expired`.
- **Conteo para Velvet:** `pending_requests_count` en el detalle y en la lista de meetups.
- Eventos nuevos en `EventType`: `REGISTRATION_REQUESTED`, `REGISTRATION_APPROVED`, `REGISTRATION_REJECTED`, `GUEST_PHONE_CHANGED`, `GUESTS_MERGED`, `API_TOKEN_CREATED`, `API_TOKEN_ROLLED`, `API_TOKEN_DISABLED`, `API_TOKEN_DELETED`.

**Origen del RSVP.** Hoy `_update_cancelled_rsvps` (`app/services/sync.py`) cancela todo RSVP que no esté en la lista de mazmo, salvo los walk-in. Se reemplaza `is_walkin` por `source` (`MAZMO`, `WALKIN`, `WEB`), con una migración que pasa `is_walkin = true` a `WALKIN`, y la sincronización solo toca los `MAZMO`. En `app/services/attendance.py`, un RSVP `WEB` con check-in cuenta como `ATTENDED`, no como `WALKIN`.

## 3. Teléfono por organización (backend y Velvet)

El guest es global (la identidad de mazmo es pública y la comparten todas las orgs), pero **el teléfono es un dato que la persona le da a una org**, y ninguna otra lo ve.

- Tabla `guest_org_contacts`: `org_id`, `guest_id`, `phone` (E.164), `created_at`, `created_by_id`. `UNIQUE (org_id, phone)` y `UNIQUE (org_id, guest_id)`. No hay columna `phone` en `guests`.
- El número se normaliza al guardar (por defecto, código de Argentina si viene sin código de país).
- STAFF lo carga o lo edita desde la ficha del guest en Velvet (`PUT /organizations/{org_id}/guests/{guest_id}/contact`). Si el número ya es de otro guest **de la misma org**: 409, con ese guest en el detalle, para decidir si es un duplicado y fusionar. Un número de otra org nunca da conflicto ni se revela.
- Toda respuesta que incluya un teléfono lo toma de la org del pedido. Ningún endpoint devuelve teléfonos de otra org, tampoco para SITE_ADMIN desde Velvet.
- Un guest de la web que se hace cuenta de mazmo se vincula con el endpoint que ya existe (`link-mazmo` en `app/routers/guests.py`) y conserva su contacto en la org.

## 4. Fusión de guests (backend y Velvet)

Hoy `link-mazmo` responde 409 si la cuenta de mazmo ya es de otro guest. Pasa cuando la persona vino por la web (guest A, con teléfono), se hizo cuenta y se anotó por mazmo antes de avisar (la sincronización creó el guest B).

`POST /guests/{keep_id}/merge` con `{ "absorb_id": ... }` pasa todo de `absorb` a `keep` y borra `absorb`, en un commit:

- **Quién fusiona:** un STAFF, solo si el guest absorbido está referenciado únicamente por su org (RSVPs, bans, contactos y solicitudes). Es el caso del guest creado desde la web. Si el absorbido aparece en otra org, solo un SITE_ADMIN puede fusionar. Así ninguna org cambia datos que ven otras.
- **Identidad:** `keep` toma el `mazmo_user_id`, el handle y el perfil de mazmo del que los tenga. Si los dos tienen un valor distinto en el mismo campo, 409: la fusión no elige por el STAFF.
- **Contactos:** se mueven por org. Si en una org los dos tienen teléfono y son distintos, 409.
- **RSVPs:** se mueven. Si los dos tienen RSVP al mismo meetup, queda una fila: `source` del de mazmo (así la sincronización la sigue), check-in y pago si cualquiera los tiene (la hora de llegada más temprana), `guest_type` distinto de `NORMAL` si alguno lo tiene.
- **Bans:** se mueven. Si los dos están baneados en la misma org, queda el más viejo y el motivo del otro se agrega al texto.
- **Historial de nombres, `event_log` y `registration_requests`:** se reasignan a `keep`.
- **Para el STAFF, la pantalla de comparación muestra solo datos de su org** (RSVPs, bans y teléfono de su org) más la identidad de mazmo, que es pública.
- **`event_log`:** un `GUESTS_MERGED` con los dos ids y lo que se combinó.
- **Velvet:** desde la ficha del guest, "Fusionar con otro guest": buscar el otro, ver lado a lado qué tiene cada uno y confirmar. El 409 de `link-mazmo` y el del teléfono ofrecen ir directo a esta pantalla.

## 5. Velvet

- **Detalle del meetup:** arriba de la lista de invitados, un aviso "N solicitudes pendientes · Revisar", visible solo si N > 0. Abre una pestaña "Solicitudes", separada de la lista de RSVP.
- **Cada solicitud:** alias, teléfono, quién lo recomendó, fecha, las señales del punto 2, y los botones Aprobar y Rechazar.
- **Al aprobar:** aparece el botón "Escribir por WhatsApp", un link `https://wa.me/<número sin +>?text=<mensaje>` con el mensaje de aprobación ya escrito. Lo manda un STAFF desde el WhatsApp que el club defina. El botón queda disponible en la ficha del RSVP.
- **Lista y dashboard:** badge con el número de pendientes en la lista de meetups y en `FeaturedMeetup`.
- **Ficha del guest:** teléfono editable y "Fusionar con otro guest".
- **Configuración de la org (solo ADMIN):** pantalla de API tokens: crear (con permisos, vencimiento y nombre), ver el secreto una sola vez, rotar con período de gracia, deshabilitar y borrar. Lista con último uso.

## 6. club-vanta.com: `/anotate`

- **Página server-rendered**, con `Inner` y `wide`, como el resto. Muestra el próximo alter (nombre, fecha, flyer) y el form. Arriba, una línea para quien ya tiene mazmo: que se anote en el post.
- **Campos:** alias, teléfono (con código de país; por defecto +54), "Leí y acepto las reglas" (con link a `/reglas`), "Soy mayor de 18", y "¿Quién te recomendó el club?" (opcional). Turnstile.
- **Sin próximo alter:** la página dice que no hay fecha abierta y manda al perfil de mazmo, igual que la home. Responde 200.
- **Envío:** POST a un endpoint del mismo Worker (`src/pages/api/anotate.ts`). El Worker valida Turnstile y los campos, aplica el límite de pedidos y llama al backend con el token (`ALTERS_API_TOKEN`, secret del Worker). El navegador nunca ve el token ni la URL del backend.
- **Respuesta:** siempre el mismo mensaje: que recibimos el pedido y que, si va, le escribimos por WhatsApp. Funciona sin JavaScript (form normal con redirección a una página de confirmación); con JavaScript se puede evitar la recarga.
- **Infra en OpenTofu:** el widget de Turnstile y la regla de límite de pedidos (por IP, sobre `/api/anotate`). El secret de Turnstile y el token, como secrets del Worker.
- **Pruebas:** el backend falso de `e2e/` suma el endpoint de solicitudes; escenarios para enviado, sin próximo alter, backend caído y Turnstile inválido. axe en 1280 y 375 px; revisión visual a 1440 y 2560 px.
- **Copy:** voseo y la voz del club, sin prometer nada que no digan las reglas. Se revisa con el usuario antes de publicar.

## 7. Privacidad

- El teléfono pertenece a la org que lo recibió (punto 3). Las otras orgs no lo ven, no lo buscan y no reciben conflictos que revelen que existe.
- Las señales de "pidió antes" y "está baneado" usan solo datos de la org.
- En los logs el número va enmascarado (`+54 9 11 ****-1234`).
- El form no muestra nada sobre otras personas, ni siquiera cuántos pidieron.
- Las respuestas del backend al token no devuelven datos del guest: solo `202` y un id de solicitud.
- **Pendiente de revisar aparte:** otros datos de `guests` que hoy son globales y no vienen de mazmo (por ejemplo, `instagram_username`) tienen el mismo problema entre orgs.

## Orden de trabajo

1. **Backend:** `source` en RSVP (arregla la sincronización antes de que existan RSVPs web), contactos por org, fusión, tokens, solicitudes.
2. **Velvet:** teléfono y fusión en la ficha, pantalla de tokens, solicitudes en el meetup.
3. **Sitio:** `/anotate`, Turnstile y límite de pedidos en OpenTofu, token del Worker.

Un plan por repo en `docs/superpowers/plans/`, como el del endpoint público.

## Preguntas abiertas

1. **Desde qué WhatsApp sale el mensaje:** un número compartido del club o el de cada STAFF. No bloquea: el botón `wa.me` sirve para los dos.
2. **Texto del mensaje de aprobación** y copy de `/anotate`.
3. **Números del límite de pedidos** (propuesta: 5 envíos por IP cada 10 minutos).
