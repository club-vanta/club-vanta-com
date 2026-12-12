# Usuario de Telegram en /anotate: diseño

Fecha: 2026-12-12. Repos: `alter-tracker-backend`, `velvet`, `club-vanta-com`, rama `feat/telegram-anotate` en los tres.

## Qué cambia

El form de `/anotate` pide, además del teléfono de WhatsApp, el usuario de Telegram, obligatorio. El dato viaja como el teléfono: el backend lo normaliza y valida, lo guarda en la solicitud, lo pasa a la ficha del invitado al aprobar, y solo los admins de la org lo ven. Velvet suma un botón "Escribir por Telegram" junto al de WhatsApp.

## Reglas del usuario de Telegram

Fuente: `account.checkUsername` en core.telegram.org ("Accepted characters: A-z (case-insensitive), 0-9 and underscores. Length: 5-32 characters."). La doc no exige empezar con letra; por pedido del usuario se sigue la doc al pie de la letra.

- Normalización (backend, fuente de verdad, en `app/services/telegram.py` como `normalize_phone`): `strip()` de los bordes, sacar un prefijo `https://t.me/`, `http://t.me/` o `t.me/` (sin importar mayúsculas), después un `@` inicial, y pasar a minúsculas.
- Validación del resultado: `^[a-z0-9_]{5,32}$`. Si no cumple, `InvalidTelegramError`, y la API responde 422 `{"detail": "invalid_telegram"}`.
- Un espacio en el medio no se borra: deja el valor inválido (borrarlo podría apuntar a otra persona).
- El sitio repite la misma regla en el Worker para mostrar el error en el form; el backend sigue decidiendo.

## Backend

- **Modelo.** `registration_requests.telegram_username VARCHAR(32) NOT NULL` (no hay solicitudes en producción ni fechas abiertas al 2026-12-12, así que sin backfill). `guests.telegram_username VARCHAR(32) NULL`, con índice `(org_id, telegram_username)` para la señal. Sin UNIQUE: el teléfono es la única llave de identidad.
- **POST `/integrations/registrations`.** Campo nuevo `telegram_username` obligatorio en el body (texto crudo, hasta 256 caracteres, para que entre un link de t.me pegado). Se valida después del teléfono: los dos errores son 422 con su código.
- **Salidas.** `telegram_username` en `GuestPublic` y en `RegistrationRequestOut`, redactado con `contact_value` (null para quien no es admin). En `RegistrationSignalsPublic`:
  - `guest_telegram_username`: el @ guardado del invitado que encuentra el teléfono (null si no hay invitado, no tiene @ o quien mira no es admin).
  - `telegram_owner: {id, displayname} | null`: otro invitado de la org (distinto del que encuentra el teléfono) que ya tiene ese @. Si hay varios, el de menor `displayname` y después `id`. Redactado para no admins (se deriva de un dato de contacto y el staff no puede aprobar).
  - Una sola consulta extra por lista, no por fila.
- **Aprobar.** Invitado nuevo: se crea con el @. Invitado existente sin @: se guarda. Con otro @: se reemplaza. Cada cambio en un invitado existente escribe `EventLog(GUEST_TELEGRAM_CHANGED)` con el valor anterior: "Telegram set to @nuevo" o "Telegram changed from @viejo to @nuevo". El mismo @ no escribe nada.
- **Pedido repetido.** Como hoy, el mismo teléfono para el mismo alter es una sola solicitud: un segundo envío con otro @ responde 202 y no cambia nada (se queda el primero, igual que el alias).
- **Confirmación solo en el cliente.** El backend reemplaza el @ al aprobar sin pedir un valor esperado. Si otro admin cambia el @ entre que se cargó la lista y se aprueba, se reemplaza sin diálogo, pero queda en el registro de eventos.
- **Editar (`PATCH .../guests/{id}`).** `telegram_username` opcional; la clave sola exige admin (403 `contact_admin_only`), null borra, se normaliza (422 `invalid_telegram`). Un cambio real toma `lock_org` (no pisa una aprobación en curso) y escribe `GUEST_TELEGRAM_CHANGED` ("set to", "changed from ... to ...", "cleared, was @x").
- **El @ completo queda en `event_log`.** A diferencia del teléfono, que se guarda enmascarado, el reason guarda los @ enteros: el objetivo es poder volver al anterior. La única protección para el staff es la redacción al serializar.
- **Eventos para staff.** El `reason` de `GUEST_TELEGRAM_CHANGED` lleva @: para quien no es admin, cada `@usuario` del reason sale como `[hidden]` (en `app/core/contact.py`, junto a `redact_phone_in_reason`).
- **Fusión.** El invitado que queda toma el @ del absorbido si no tiene uno, como el Instagram.
- **Respuestas armadas a mano** (`meetups.py` y `_out` de `registration_requests.py`) suman el campo. `BannedGuestPublic` no lo suma: tampoco lleva teléfono.
- **Migración.** Falla con un mensaje claro si ya hay filas en `registration_requests`, en vez de un `NotNullViolation` crudo. `test_contact_visibility.py` suma `telegram_username` y las señales nuevas a las claves que el STAFF nunca ve.

## Velvet

- `npm run generate:api` acepta `OPENAPI_SOURCE` (como el sitio) para generar contra el `openapi.json` de la rama del backend.
- `approvalMessage` pasa de `lib/whatsapp.ts` a `lib/approvalMessage.ts`, porque lo usan los dos canales.
- `lib/telegram.ts` en `features/meetups`: `telegramUrl(usuario, texto)` arma `https://t.me/<usuario>?text=<texto codificado>`, el parámetro `text` documentado en "Public username links" de core.telegram.org/api/links.
- `TelegramButton` como `WhatsAppButton`: link que abre en otra pestaña, con `approvalMessage`. Los textos "Escribir de nuevo" pasan a nombrar el canal ("Escribir de nuevo por WhatsApp", "por Telegram") para que los dos botones no se lean igual.
- **Tarjeta de solicitud.** Fila "Telegram" con `@usuario` para admins y `AdminOnlyValue` para staff. El botón de Telegram va al lado del de WhatsApp, con las mismas condiciones (admin, alter sin finalizar, aprobada) y su propia guarda sobre `telegram_username`. El botón "Ya le escribí" sigue siendo uno.
- **Señal.** "Este Telegram es de otro invitado: {nombre}", link a la ficha de ese invitado.
- **Diálogo de conflicto.** Al aprobar una solicitud cuyo `guest_telegram_username` existe y difiere del de la solicitud, `ConfirmDialog` con "{nombre} dice que su Telegram es @{nuevo}, pero tenemos guardado @{guardado}. Si seguís, se reemplaza por @{nuevo}." y Continuar / Cancelar. {nombre} es el alias de la solicitud. Sin conflicto, aprueba directo como hoy.
- **Ficha.** `ProfileIds` muestra Telegram (link a `t.me`) o "Solo visible para admins". `GuestProfileSheet` suma el botón de Telegram con las mismas reglas que WhatsApp (oculto con el alter finalizado o el invitado baneado; staff no recibe el dato). `EditGuestDialog` suma el campo (solo admins) y el error `invalid_telegram`. La vista previa de la fusión muestra el @ que se toma.
- **Auditoría.** Etiqueta para `GUEST_TELEGRAM_CHANGED`. `REGISTRATION_CONTACTED` deja de decir "por WhatsApp" ("Contactado").
- **Caché.** Aprobar invalida la identidad del invitado (`invalidateGuestIdentity`), y editar un invitado invalida las solicitudes de la org, para que las señales y el diálogo no queden viejos.
- Todo texto nuevo en inglés y español.

## Sitio

- `npm run generate:api` con `OPENAPI_SOURCE` al `openapi.json` local del backend.
- Campo después del teléfono: etiqueta "Usuario de Telegram", `@` fijo pegado a la izquierda, placeholder "usuario", `required`, `autocapitalize="none"`, `autocorrect="off"`, `spellcheck="false"`, `autocomplete="off"`, ayuda `.hint` "¿No tenés usuario? Se crea en Telegram, en Ajustes > Usuario." conectada por `aria-describedby`.
- `parseAnotateForm` normaliza y valida con la misma regla; error `telegram` con "Revisá tu usuario de Telegram: de 5 a 32 letras, números o _." Un 422 `invalid_telegram` del backend vuelve al mismo error.
- `RegistrationBody` sale del tipo generado `RegistrationCreateRequest`, no escrito a mano.
- Logs: `maskTelegram` con la misma regla que el backend (primer y último caracter, un `*` por cada uno del medio) y va junto al teléfono enmascarado.
- Backend falso: un modo nuevo `invalid-telegram` que responde 422 `invalid_telegram`, como los otros modos. E2E: el campo, la ayuda, el error de un usuario inválido y el envío correcto.

## Fuera de alcance

- Telegram al crear un invitado a mano o por Mazmo, en el directorio y en sus órdenes: se carga editando la ficha.
- Ningún cambio de infraestructura ni secretos.

## Orden de deploy

Backend, Velvet, sitio, como pidió el usuario. Entre el deploy del backend y el del sitio, el form de producción mandaría pedidos sin `telegram_username` (422). No pasa nada mientras no haya un alter abierto: se verifica antes de cada merge con `/public/alters`.
