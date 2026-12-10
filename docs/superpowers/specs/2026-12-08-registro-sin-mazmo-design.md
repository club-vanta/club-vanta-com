# Registro de gente sin mazmo: diseño

Fecha: 2026-12-08. Reescrito el 2026-12-10 sobre guests por organización (`../alter-tracker-backend/docs/superpowers/specs/2026-12-09-guests-por-organizacion-design.md`, ya en `main` con la migración `0027_guests_per_organization.py`), con los arreglos de la revisión del 2026-12-08.

Abarca tres repos: `../alter-tracker-backend` (origen del RSVP, teléfono, fusión, tokens, solicitudes), `../velvet` (solicitudes, teléfono, fusión, tokens) y este (`/anotate`). Las decisiones, con su motivo, están en `docs/decisiones.md`, sección "Registro de gente sin mazmo desde el sitio".

## Intención

Hoy solo se puede ir a un alter anotándose en el post de mazmo. Hay gente que quiere venir y no tiene cuenta, ni quiere hacerse una antes de conocer el club. `club-vanta.com/anotate` les deja pedir ir al próximo alter con su teléfono. El staff revisa cada pedido en Velvet y, si lo aprueba, le escribe por WhatsApp.

## Qué cambió con guests por org

Antes, el guest era global y el teléfono y el alias de una org quedaban a la vista de las demás. Eso obligaba a una tabla de contactos por org, a reglas de exclusividad en la fusión y a filtros en el historial de nombres. Ahora cada guest pertenece a una org (`guests.org_id`), la base impide que un RSVP, un ban o un evento cruce orgs, y un guest de otra org responde 404. Por eso:

- **El teléfono va en el guest** (`guests.phone`), único dentro de la org. No hay tabla de contactos.
- **El alias es el `displayname` del guest**, que ya es dato de la org.
- **La fusión es siempre dentro de una org**, y la hace cualquier STAFF de esa org.
- **SITE_ADMIN** ve los guests de una org eligiendo esa org, como en todo Velvet (`get_org_member`, `app/core/deps.py:86`). Se acepta y queda así.

## Objetivos

1. Alguien sin mazmo puede pedir ir al próximo alter desde `club-vanta.com/anotate`.
2. El pedido llega a Velvet como **solicitud pendiente**, nunca directo a la lista de RSVP. Cualquier STAFF de la org la aprueba o la rechaza.
3. Al aprobarla, el guest aparece en la lista del alter, y el STAFF tiene un botón para escribirle por WhatsApp con el mensaje ya armado.
4. El backend acepta solicitudes solo con un API token de la org (modelo de tokens de cuenta de Cloudflare), y el sitio frena el abuso antes de llegar al backend.
5. Una persona que vino por la web y después se anota por mazmo queda como **un solo guest** de la org, aunque la sincronización ya le haya creado otro.

## No objetivos

- No se envían WhatsApp automáticos. No hay integración con Meta (queda para más adelante, si el volumen lo pide).
- No se puede pedir ir a un alter que no sea el próximo.
- No se le avisa al rechazado.
- No hay login para quien pide ir, ni página para ver el estado de la solicitud.
- No se reemplaza a mazmo: quien tiene cuenta se sigue anotando en el post.
- No se fusionan guests de orgs distintas.

## Anti-objetivos (fracaso aunque funcione)

- **Que alguien quede en la lista sin que un STAFF lo vea.**
- **Que el form revele algo:** si un número está baneado, ya pidió, ya está anotado, o quiénes van. La respuesta a un pedido válido es siempre la misma.
- **Que el token del sitio sirva para leer datos** o para algo más que crear solicitudes.
- **Que la misma persona quede partida en dos guests de la org** y un ban alcance a uno solo.
- **Que una sincronización con mazmo cancele un RSVP aprobado desde la web.**
- **Que las Previews de pull requests creen solicitudes reales.**

## 1. Origen del RSVP (backend, primero)

Hoy `_update_cancelled_rsvps` (`app/services/sync.py:314-344`) cancela todo RSVP del meetup que no esté en la lista de mazmo, salvo los walk-in (`is_walkin == False`, línea 328). Un RSVP aprobado desde la web se cancelaría en la siguiente sincronización.

- **Columna `source`** en `meetup_rsvps`: `MAZMO`, `WALKIN` o `WEB`. Migración: `is_walkin = true` pasa a `WALKIN`, el resto a `MAZMO`. Se borra `is_walkin` de la tabla.
- **La sincronización solo cancela RSVPs `MAZMO`.**
- **Un guest de la web que se vincula a mazmo y se anota en el post:** cuando la sincronización lo ve en la lista de mazmo, su RSVP `WEB` pasa a `MAZMO` (hoy el upsert no toca el origen, `sync.py:275-312`). El `on_conflict_do_update` usa `CASE WHEN source = 'WEB' THEN 'MAZMO' ELSE source END`, para no convertir un `WALKIN`. Desde ahí, si cancela en mazmo, se cancela acá.
- **Asistencia** (`app/services/attendance.py:60-61,90-94`): un RSVP `WEB` con check-in cuenta como `ATTENDED`; `WALKIN` sigue como hoy.
- **Otros lugares que leen `is_walkin`:** las estadísticas del meetup (`app/routers/meetups.py:495,510,522`), el alta de walk-in (`meetups.py:606`), el schema (`app/schemas/guests.py:113`) y los ejemplos de OpenAPI (`app/openapi_examples/meetups_examples.py:260`). En Velvet: `src/features/meetups/components/GuestIdentity.tsx:69`, `src/features/meetups/lib/guestListView.ts:86`, y los tests `WalkinDialog.cy.tsx:45`, `GuestIdentity.cy.tsx:46`, `guestListView.test.ts:35,120-121` y `src/tests/factories/meetup.ts:35`.
- **La API mantiene `is_walkin` como campo derivado** (`source == WALKIN`) y suma `source`. Así Velvet sigue andando entre el deploy del backend y el suyo, y se saca `is_walkin` de la API en un cambio posterior.

## 2. Teléfono en el guest (backend y Velvet)

- **`guests.phone`**, nullable, en E.164. `UNIQUE (org_id, phone)`.
- **Normalización en un solo lugar del backend**, con la librería `phonenumbers` (hoy no está en `pyproject.toml`), región por defecto AR. Para Argentina, los móviles se guardan siempre como `+549...`: sin el 9, `wa.me` no encuentra la cuenta y `UNIQUE` dejaría pasar `+5411...` y `+54911...` como números distintos. Tests con las formas que escribe la gente: `011 15 xxxx-xxxx`, `11 15 xxxx-xxxx`, `15 xxxx-xxxx` sin código de área (se rechaza), `+54 11 xxxx-xxxx`, `+54 9 11 xxxx-xxxx`, `+5491 1...` con espacios raros, y un número de otro país. El Worker solo valida la forma.
- **Velvet:** teléfono editable en la ficha del guest, con `PATCH /organizations/{org_id}/guests/{guest_id}` (la ruta que ya existe). Si el número ya es de otro guest de la org: 409 con ese guest, para decidir si es un duplicado y fusionar.
- Se suma `GUEST_PHONE_CHANGED` a `EventType`. El `reason` del evento no lleva el número completo.

## 3. Fusión de guests dentro de una org (backend y Velvet)

Caso: la persona vino por la web (guest A, con teléfono), se hizo cuenta de mazmo y se anotó en el post antes de avisar. La sincronización le creó el guest B en la misma org, y vincular A con esa cuenta da 409 (`link-mazmo`, `app/routers/guests.py:447`, único por `(org_id, mazmo_user_id)`).

`POST /organizations/{org_id}/guests/{keep_id}/merge` con `{ "absorb_id": ... }`, con `get_org_member` (cualquier STAFF de la org). Los dos guests se buscan con `get_guest_in_org_or_404`. Pasa todo de `absorb` a `keep` y borra `absorb`, en un commit:

- **Identidad de mazmo** (`mazmo_user_id`, `mazmo_handle`): `keep` toma la del que la tenga. Si los dos tienen una distinta, 409: la fusión no elige por el STAFF.
- **Teléfono:** igual. Si los dos tienen uno distinto, 409.
- **Orden de escritura:** primero se ponen en `NULL` el `mazmo_user_id` y el `phone` de `absorb` (con `flush`), y recién después se asignan a `keep`; si no, chocan con `uq_guests_org_mazmo_user_id` y con `UNIQUE (org_id, phone)`. Todo lo que apunta a `absorb` se reasigna antes del `DELETE`: la FK de `event_log` hace `SET NULL (guest_id)` (`app/models/models.py:774-777`) y los eventos quedarían sin guest sin avisar.
- **`displayname` e Instagram:** queda el de `keep`; si `keep` no tiene Instagram, toma el de `absorb`. El historial de nombres de `absorb` pasa a `keep`.
- **RSVPs:** se mueven con `UPDATE ... SET guest_id = keep`. Si los dos tienen RSVP al mismo meetup (la PK es `(meetup_id, guest_id)`, `app/models/models.py:406,409`), queda una fila: la que tiene el check-in más temprano, o la de `keep` si ninguno llegó. Esa fila se mueve sin tocar `has_arrived`, porque el trigger `trg_set_arrival_order` (`alembic/versions/0002_multi_meetup_schema.py:74-99`) pisa `arrival_time` y `arrival_order` cuando `has_arrived` pasa a verdadero en un `UPDATE`: la persona quedaría como recién llegada. La otra fila se borra y de ella se copian, sin tocar `has_arrived`: pago si alguna lo tiene, `guest_type` distinto de `NORMAL` si alguna lo tiene, `source` `MAZMO` solo si alguna fila activa (no cancelada) lo es, si no `WEB` si hay una `WEB` activa, si no el de la fila que queda. Un `MAZMO` cancelado no le gana a un `WEB` activo: esa persona canceló en mazmo, y la sincronización cancelaría el RSVP aprobado desde la web. La fila queda no cancelada si alguna no lo está. Con un test que fusione un `keep` sin check-in con un `absorb` que sí lo tiene.
- **Bans:** se mueven. Si los dos están baneados (uno por org y guest), queda el más viejo y el motivo del otro se agrega al texto, recortado a 500 caracteres.
- **`event_log` y `registration_requests`:** se reasignan a `keep`.
- **`event_log`:** un `GUESTS_MERGED` con el `org_id` de la org, los dos ids y un resumen de lo que se combinó, para poder deshacer a mano.
- **Carrera con la sincronización:** `_sync_rsvps` arma un mapa de guests y hace commits intermedios (`sync.py:310,339` y dentro de `upsert_guest_displaynames`, `:439`). Si una fusión borra B en ese hueco, un insert falla por FK o se cancela el RSVP recién movido. Un advisory lock de sesión no sirve: `Session(engine)` (`app/core/database.py:27-30`) devuelve la conexión al pool en cada commit. **Decisión:** el fetch a mazmo queda fuera del lock; las escrituras de `_sync_rsvps` (`sync.py:126-143`) pasan a una sola transacción que empieza con `pg_advisory_xact_lock` sobre una clave derivada de la org, usa `flush` en lugar de los commits intermedios y hace un solo commit al final. La fusión y la aprobación de solicitudes toman el mismo lock de transacción. `refresh_mazmo_guests` no lo necesita: usa el upsert de `upsert_guest_displaynames` (por `(org_id, mazmo_user_id)` con `RETURNING`, `sync.py:404-421`, llamado desde `sync.py:628`) y no toca RSVPs. Con un test de fusión contra sincronización.
- **Velvet:** desde la ficha del guest, "Fusionar con otro guest": buscar el otro en la org, ver lado a lado qué tiene cada uno y confirmar. El 409 de `link-mazmo` y el del teléfono ofrecen ir directo a esta pantalla.

## 4. API tokens por organización (backend)

Modelo tomado de los account API tokens de Cloudflare: tokens de la org (no de un usuario), permisos de un catálogo, varios por org, cada uno con su vencimiento, secreto visible una sola vez, rotación con período de gracia y prefijo que se detecta si se filtra.

**Tabla `api_tokens`:**

| Campo | Notas |
| --- | --- |
| `id` (uuid) | |
| `org_id` | La org dueña. El token solo actúa sobre ella. |
| `name` | Para qué es ("Sitio club-vanta.com"). |
| `permissions` | Lista de permisos del catálogo. |
| `expires_at` | Opcional. Nulo es sin vencimiento. |
| `status` | `active`, `disabled` o `deleted`. |
| `secret_hash` | SHA-256 del secreto. Índice único. |
| `prev_secret_hash`, `prev_expires_at` | Secreto anterior durante el período de gracia de una rotación. Índice único. |
| `created_by_id`, `created_at` | |
| `last_used_at` | |

- **Formato:** `vnt_` + 40 caracteres aleatorios (base62) + checksum de 6, como los tokens de Cloudflare. El prefijo permite que un escáner de secretos lo detecte. Como el secreto es largo y aleatorio, alcanza con SHA-256 (no hace falta Argon2) y se busca directo por hash: primero `secret_hash`, después `prev_secret_hash` con `prev_expires_at > now`.
- **Catálogo inicial: un solo permiso, `registrations:create`.** La tabla admite más; cada permiso nuevo se agrega cuando una integración real lo necesite.
- **Reglas:** solo un ADMIN de la org crea, rota, deshabilita o borra tokens (`get_org_admin`). **Ningún permiso permite manejar tokens.**
- **Rotar:** secreto nuevo, mismos permisos. El ADMIN elige el período de gracia (de inmediato a 30 días); mientras dura, valen los dos. Rotar otra vez durante la gracia pisa el secreto anterior: el más viejo deja de valer en el acto. Velvet lo avisa antes de confirmar.
- **Cada `{token_id}` de la ruta se busca con el `org_id` de la ruta:** un token de otra org da 404.
- **Borrar es lógico:** `status = deleted`, el token deja de valer y desaparece de la lista, pero la fila queda para que la auditoría siga apuntando a algo.
- **Sin `ip_allowlist` ni `not_before`:** el Worker sale por IPs compartidas de Cloudflare, así que la lista de IPs no sirve para el único uso que hay. Se agregan si una integración los necesita.
- **Endpoints (JWT de usuario, ADMIN de la org):** `POST /organizations/{org_id}/api-tokens` (devuelve el secreto una vez), `GET` (lista, sin secretos, con último uso), `POST .../{id}/roll`, `PATCH .../{id}` (nombre, estado, vencimiento), `DELETE .../{id}`. Con el token: `GET /api-tokens/verify`, que responde si el token vale y nada más (el Worker lo puede usar para chequear su configuración).
- **Autenticación:** nueva dependencia en `app/core/deps.py`, `require_token_permission("registrations:create")`, que devuelve un principal de token (no un `User`). Actualiza `last_used_at` como mucho una vez por minuto.
- **Auditoría:** `api_tokens` lleva `UNIQUE (id, org_id)` y `event_log` suma `actor_token_id` (nullable) con una FK compuesta `(actor_token_id, org_id)` a `api_tokens (id, org_id)`, así ningún evento de una org nombra un token de otra. Con el borrado lógico no hace falta `ON DELETE`, así que es un `ForeignKeyConstraint` normal de SQLAlchemy, no DDL crudo como las FKs de guest y meetup (`app/core/alembic_filters.py` no cambia). `EventLogPublic` (`app/schemas/events.py:75`) suma el nombre del token como actor, para que Velvet muestre quién creó la solicitud.
- Eventos nuevos: `API_TOKEN_CREATED`, `API_TOKEN_ROLLED`, `API_TOKEN_UPDATED`, `API_TOKEN_DELETED`.

## 5. Solicitudes (backend)

**Tabla `registration_requests`:** `id`, `org_id`, `meetup_id` (FK compuesta a `meetups (id, org_id)`, como los RSVPs), `phone` (E.164), `alias`, `referred_by` (opcional, texto corto), `accepted_rules_at`, `confirmed_adult_at`, `status` (`pending`, `approved`, `rejected`, `expired`), `guest_id` (al aprobar, FK compuesta a `guests (id, org_id)`), `decided_by_id`, `decided_at`, `created_at`, `created_via_token_id`. **`UNIQUE (meetup_id, phone)`.**

**Próximo alter abierto, una sola regla en el backend:** el meetup de la org con `date > now`, sin finalizar, el más cercano (con empate de fecha, el de menor `id`). Hoy no existe: el endpoint público devuelve todos los meetups (`app/services/public_alters.py:10-23`) y el sitio elige el próximo con un margen de 12 horas después del inicio (`src/lib/alters.ts:5,9-21`). Con esa regla, durante el alter `/anotate` mostraría un form que el backend rechaza.

- **El endpoint público suma `id` y `accepts_registrations`** (verdadero solo para el alter que cumple la regla). Son datos públicos, no exponen guests. El sitio usa ese campo en `/anotate`, no `selectAlters`.
- **Crear:** `POST /integrations/registrations` con el token. El cuerpo lleva el `meetup_id` que la persona vio. Si ese meetup ya no es el próximo abierto (la fecha cambió, empezó, se finalizó, no hay ninguno, no existe o es de otra org), 409 `registration_closed`, nunca un error de FK. Ese 409 no dice nada de otras personas. El meetup se lee con `SELECT ... FOR SHARE` y `finalize` lo toma con `FOR UPDATE` y vence las pendientes en su misma transacción: así no queda una solicitud pendiente en un meetup ya finalizado.
- **Respuesta uniforme:** `202` sin cuerpo para todo pedido válido. Un número que ya pidió ese alter no crea otra fila (`ON CONFLICT DO NOTHING`) y recibe lo mismo. Sin `Idempotency-Key`: la restricción única ya cubre el doble envío.
- **Número baneado o ya anotado:** la solicitud se guarda igual, y el STAFF lo ve en las señales. Así la respuesta pública no cambia y el STAFF tiene el dato.
- **Listar y decidir (JWT, STAFF de la org):** `GET /organizations/{org_id}/meetups/{meetup_id}/registration-requests?status=pending`, `POST .../{rid}/approve`, `POST .../{rid}/reject`. La solicitud se busca con `id`, `org_id` y `meetup_id` de la ruta; si no coincide, 404. Si no, un STAFF de una org aprobaría el pedido de otra y crearía en la suya un guest con ese teléfono. Cada fila trae señales: "este número es de un guest" (con link), "ese guest está baneado", "ya está anotado en este alter", y "este número pidió N veces antes (M rechazadas)".
- **Aprobar,** en un commit, con `event_log`, bajo el lock por org de la sección 3 (así dos aprobaciones con el mismo teléfono, o una aprobación y una fusión, no crean dos guests ni dan 500 contra `UNIQUE (org_id, phone)`):
  - **Una sola decisión:** `UPDATE ... SET status = 'approved' WHERE id = ... AND status = 'pending'`. Si no actualiza ninguna fila, 409 (otro STAFF ya decidió).
  - **Meetup finalizado:** 409, como `_raise_if_finalized` (`app/routers/meetups.py:149`).
  - **Guest:** si el teléfono ya es de un guest de la org, se usa ese; si no, se crea uno con `displayname = alias` y ese teléfono.
  - **Guest baneado en la org:** 409. Para aprobarlo, un STAFF primero levanta el ban.
  - **RSVP:** si no hay fila para ese guest y meetup, se crea con `source = WEB`. Si hay una cancelada (por ejemplo, de mazmo), pasa a `source = WEB` y `cancelled_rsvp = false`, sin tocar check-in ni pago. Si hay una activa, no se toca y la solicitud queda aprobada igual. Con tests para los tres casos.
- **Rechazar:** solo cambia el estado. No se avisa.
- **Vencer:** al finalizar el meetup, las pendientes pasan a `expired`. Desfinalizar (`meetups.py`, `unfinalize`) no las devuelve a `pending`: a esa persona nadie le escribió y no hay a quién avisarle.
- **Conteo para Velvet:** `pending_requests_count` en el detalle y en la lista de meetups.
- **Los teléfonos se guardan para siempre**, también en solicitudes rechazadas o vencidas.
- Eventos nuevos: `REGISTRATION_REQUESTED` (actor: el token), `REGISTRATION_APPROVED`, `REGISTRATION_REJECTED`. Ninguno lleva el teléfono en `reason`.

## 6. Velvet

- **Detalle del meetup:** arriba de la lista de invitados, un aviso "N solicitudes pendientes · Revisar", visible solo si N > 0. Abre una pestaña "Solicitudes", separada de la lista de RSVP.
- **Cada solicitud:** alias, teléfono, quién lo recomendó, fecha, las señales del punto 5, y los botones Aprobar y Rechazar.
- **Al aprobar:** aparece el botón "Escribir por WhatsApp", un link `https://wa.me/<número sin +>?text=<mensaje>` con el mensaje de aprobación ya escrito. Lo manda un STAFF desde el WhatsApp que el club defina. El botón queda disponible en la ficha del RSVP.
- **Lista y dashboard:** badge con el número de pendientes en la lista de meetups y en `FeaturedMeetup`.
- **Ficha del guest:** teléfono editable y "Fusionar con otro guest".
- **Origen del RSVP:** `GuestIdentity` y el filtro de walk-in (`guestListView.ts`) pasan a leer `source`. Un RSVP `WEB` muestra una marca "Web".
- **API tokens, en la página de la org** (`/organizations/:orgId`, ya restringida a `orgAdmin` en `src/app/App.tsx:69-74`): crear (nombre, permisos, vencimiento), ver el secreto una sola vez, rotar con período de gracia, deshabilitar y borrar. Lista con último uso.
- `src/api/types.ts` se regenera del `openapi.json` nuevo.

## 7. club-vanta.com: `/anotate`

- **Página server-rendered**, con `Inner` y `wide`, como el resto. Muestra el próximo alter abierto (nombre, fecha, flyer) y el form. Arriba, una línea para quien ya tiene mazmo: que se anote en el post.
- **Campos:** alias, teléfono (con código de país; por defecto +54), "Leí y acepto las reglas" (con link a `/reglas`), "Soy mayor de 18", y "¿Quién te recomendó el club?" (opcional). Turnstile. Un campo `meetup_id` oculto con el alter que se mostró.
- **Sin alter abierto** (ninguno con `accepts_registrations`, o backend caído y solo hay snapshot): la página dice que no hay fecha abierta y manda al perfil de mazmo, igual que la home. Responde 200. Para saber si los datos son frescos, `loadAlters` (`src/lib/load-alters.ts:8-17`) pasa a devolver también el `source` que hoy descarta de `getAlters`. Con `ALTERS_FRESH_SECONDS=900`, `accepts_registrations` puede tener hasta 15 minutos de atraso: el 409 `registration_closed` cubre ese caso.
- **Envío:** POST a un endpoint del mismo Worker (`src/pages/api/anotate.ts`). El Worker, en este orden: aplica el límite de pedidos, valida Turnstile con siteverify (incluido que `hostname` sea el del sitio), valida la forma de los campos, y llama al backend con el token (`ALTERS_API_TOKEN`, secret del Worker). El navegador nunca ve el token.
- **Respuestas:** `202` del backend lleva a la confirmación: que recibimos el pedido y que, si va, le escribimos por WhatsApp. `409 registration_closed` lleva a "la fecha cambió o se cerró", con link al alter actual. Error de Turnstile o de campos: el form otra vez con el error. El 422 `invalid_phone` del backend (por ejemplo, un número sin código de área) vuelve al form con "revisá el número", no a la página de error. Backend caído: "no pudimos recibir tu pedido, probá más tarde". Funciona sin JavaScript (form normal con redirección); con JavaScript se puede evitar la recarga.
- **Límite de pedidos:** binding de rate limiting de Workers (`ratelimits` en `wrangler.jsonc`), con la IP (`CF-Connecting-IP`) como clave. El binding solo admite períodos de 10 o 60 segundos y cuenta por ubicación de Cloudflare, así que es un freno grueso: 3 envíos por IP cada 60 segundos. La regla de rate limiting del WAF no sirve: en el plan Free tiene período fijo de 10 segundos y no cubre las Previews en workers.dev. Turnstile y la restricción única del backend completan el freno.
- **Logs:** ningún `console.log` del Worker incluye el cuerpo del form (el Worker tiene `observability` activo). Errores con el número enmascarado (`+54 9 11 ****-1234`).
- **Infra:** el widget de Turnstile va en OpenTofu (`cloudflare_turnstile_widget` en `infra/`), con los dominios `club-vanta.com` y `www.club-vanta.com`. El sitekey es público y va como var; el secret de Turnstile y `ALTERS_API_TOKEN` van como secrets del Worker. El binding de rate limiting vive en `wrangler.jsonc`, como el resto de la config del Worker. El runbook de `infra/README.md` suma cómo cargar los dos secrets y cómo rotar el token.
- **Previews:** no tienen `ALTERS_API_TOKEN` (los secrets de producción no llegan a las Previews). Usan las claves de prueba de Turnstile, y el endpoint responde "no disponible en esta vista previa" sin llamar al backend. Así ninguna PR crea solicitudes reales. Las Previews y el env `e2e` no heredan la config de arriba: el binding `ratelimits` (con otro `namespace_id`) y el sitekey de prueba se repiten en `previews` y en `env.e2e` de `wrangler.jsonc`.
- **Pruebas:** el backend falso de `e2e/` suma el endpoint de solicitudes y el campo `accepts_registrations`. Escenarios: enviado, sin alter abierto, alter que cambió (409), backend caído, Turnstile inválido (con las claves de prueba que siempre fallan), límite excedido. axe en 1280 y 375 px; revisión visual a 1440 y 2560 px.
- **Copy:** voseo y la voz del club, sin prometer nada que no digan las reglas. Se revisa con el usuario antes de publicar.

## 8. Privacidad

- Teléfono, alias y señales son de la org: la base impide cruzarlos (guests por org).
- En los logs del backend y del Worker el número va enmascarado.
- El form no muestra nada sobre otras personas, ni siquiera cuántos pidieron.
- Las respuestas al token no devuelven datos: `202` sin cuerpo, o `409 registration_closed`.

## Orden de trabajo

1. **Backend:** origen del RSVP (arregla la sincronización antes de que existan RSVPs web), teléfono y normalización, fusión con el lock, tokens, solicitudes y los campos nuevos del endpoint público.
2. **Velvet:** `source`, teléfono y fusión en la ficha, tokens en la página de la org, solicitudes en el meetup.
3. **Sitio:** `/anotate`, Turnstile en OpenTofu, rate limiting y secrets del Worker.

Cada paso de backend se puede desplegar solo: `is_walkin` derivado mantiene a Velvet andando, un `EventType` desconocido cae en el fallback de Velvet (`src/features/events/lib/eventTypes.ts:11-12`), y `source` y `phone` son campos nuevos. **El sitio no se despliega antes de que Velvet tenga la pestaña Solicitudes:** si no, llegarían pedidos que nadie ve. Un plan para los tres repos en `docs/superpowers/plans/`, como el de guests por org.

## Preguntas abiertas

1. **Desde qué WhatsApp sale el mensaje:** un número compartido del club o el de cada STAFF. No bloquea: el botón `wa.me` sirve para los dos.
2. **Texto del mensaje de aprobación** y copy de `/anotate`.
3. **Las reglas prohíben venir sin perfil de mazmo.** `docs/reglas-v0.2.md:17` dice "No sé permitirá la participación de gente que no tenga un perfil en mi mazmo.net", y `/primera-vez` lo repite ("Venir sin perfil en mazmo", `src/pages/primera-vez.astro:22`, y la sección de la línea 90). `/anotate` pide aceptar esas reglas. Antes de publicar `/anotate`, el club cambia esa regla (y `/reglas` y `/primera-vez` con ella) o el form no se publica. Bloquea solo el deploy del sitio, no el backend ni Velvet.
