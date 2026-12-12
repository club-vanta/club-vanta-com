# Plan: usuario de Telegram en /anotate

Spec: `docs/superpowers/specs/2026-12-12-telegram-anotate-design.md`. Rama `feat/telegram-anotate` en los tres repos. TDD: cada paso empieza por su test.

## 1. Backend (`alter-tracker-backend`)

1. `app/services/telegram.py`: `InvalidTelegramError`, `normalize_telegram(raw) -> str`, `mask_telegram(handle) -> str`. Tests en `tests/test_telegram.py`: `@Juan_Perez`, `t.me/x`, `https://t.me/x`, `HTTP://T.ME/x`, bordes con espacios, 4 y 33 caracteres, espacio en el medio, guion, acentos, vacío, solo `@`.
2. Modelo y migración `0033_telegram_username.py`: `Guest.telegram_username` nullable (max 32), índice `ix_guests_org_telegram (org_id, telegram_username)`, `RegistrationRequest.telegram_username` NOT NULL (max 32). Downgrade que borra los dos. `EventType.GUEST_TELEGRAM_CHANGED`.
3. Schemas: `RegistrationCreateRequest.telegram_username: str = Field(max_length=256)`; `RegistrationRequestOut.telegram_username` redactado; `RegistrationSignalsPublic.guest_telegram_username` y `telegram_owner` (`TelegramOwnerPublic {id, displayname}`) redactados; `GuestPublic.telegram_username` redactado; `UpdateGuestRequest.telegram_username: str | None = Field(default=None, max_length=256)`.
4. `app/core/contact.py`: `redact_event_reason(reason, event_type)`: teléfonos como hoy, y para `GUEST_TELEGRAM_CHANGED` cada `@[a-z0-9_]+` pasa a `[hidden]`. `EventLogPublic` la usa.
5. Integración: normalizar en `routers/integrations.py` (422 `invalid_telegram`), pasar a `create_registration_request`, log con `mask_telegram`.
6. Servicio `registrations.py`: `RegistrationSignals` suma `guest_telegram_username` y `telegram_owner`; `_signals` suma una consulta (`Guest` de la org con `telegram_username IN (...)`, orden `displayname, id`). `approve_request` guarda el @ (nuevo, sin @, o reemplazo con `GUEST_TELEGRAM_CHANGED`). Una función `telegram_change_reason(old, new)` compartida con la edición.
7. `routers/guests.py` `update_guest`: la clave exige admin, normaliza, `lock_org` y evento en cambio real. `guest_merge.py`: toma el @ si falta. `meetups.py:223` y `_out` en `registration_requests.py`: el campo.
8. Ejemplos OpenAPI (`_constants.py`, `registrations_examples.py`, `guests_examples.py`), `scripts/generate_openapi.py`, `openapi.json`.
9. Tests: integración (falta el campo 422, inválido 422 `invalid_telegram`, se guarda normalizado), señales (otro dueño, el mismo invitado no cuenta, sin consulta por fila), aprobación (nuevo, sin @, reemplazo con evento y valor anterior, mismo @ sin evento), edición (admin, staff 403, null, inválido, evento), fusión, redacción en eventos, `test_contact_visibility.py` (handles en el World, un dueño distinto, un evento de Telegram con `[hidden]`, PATCH de staff con Telegram), el test de cantidad de consultas con handles que coinciden, el body exacto de las señales, fixtures con `telegram_username`, migración contra una base descartable.
10. Traps en `CLAUDE.md` si aparecen. `basedpyright`, `lint`, `run-tests`, cobertura del diff. Revisión Opus, PR, CI, merge, `cd.yml`, verificar `/openapi.json` y `/health`.

## 2. Velvet

1. `generate:api` con `OPENAPI_SOURCE` (agregar el override al script) contra `../alter-tracker-backend/openapi.json`. Factories con `telegram_username`.
2. `features/meetups/lib/telegram.ts` + test: `telegramUrl`.
3. `TelegramButton` + `.cy.tsx`. i18n: `writeOnTelegram`, `writeAgainOnWhatsApp`, `writeAgainOnTelegram` (reemplaza `writeAgain`), `requestTelegram`, `signalTelegramOwner`, `telegramConflictConfirm`, `continue`/`cancel` si no existen.
4. `RegistrationRequestCard`: fila Telegram y botón. `RegistrationSignals`: señal de otro dueño. `RegistrationRequestsTab`: estado `confirmingApprove`, `ConfirmDialog` cuando `needsTelegramConfirm(request)` (función pura en `lib/` con test).
5. `GuestProfileSheet`: botón. `features/guests`: `ProfileIds`, `EditGuestDialog` + `editGuestBody` + `useEditGuest` (`invalid_telegram`), `mergePreview`/`MergeComparison`.
6. `features/events`: etiqueta de `GUEST_TELEGRAM_CHANGED`.
7. Specs de componentes (admin y staff), E2E de la pestaña Solicitudes con conflicto, grep de `cypress/` y `src/**/*.cy.tsx` por textos cambiados ("Write again", "Contacted on WhatsApp"). Invalidaciones en `queryKeys.ts`.
8. `npm run check`, `test:run`, `test:ct`, `test:e2e`, `build` (Haiku). Navegador a 375 px y desktop contra backend local. Revisión Opus, PR, CI (smoke usa la rama del backend), merge tras el deploy del backend, verificar el bundle de producción.

## 3. Sitio

1. `OPENAPI_SOURCE=../alter-tracker-backend/openapi.json npm run generate:api`.
2. `src/lib/anotate.ts`: error `telegram`, `normalizeTelegram`, `RegistrationBody.telegram_username`, `maskTelegram`, 422 `invalid_telegram` a `?error=telegram`, logs. Tests de Vitest.
3. `src/pages/anotate/index.astro`: campo con addon `@`, hint, error, `TARGETS`.
4. `e2e/fake-backend.mjs` y `fixtures.mjs`: modo `invalid-telegram`. `e2e/helpers.ts` (`postAnotate`), el body exacto de `anotate.spec.ts` y los forms de `tests/anotate.test.ts` con el campo. `e2e/anotate.spec.ts`: el campo, la ayuda, el error, el envío.
5. `docs/decisiones.md`: entrada con las decisiones tomadas por cuenta propia.
6. `check`, `test:run`, `test:e2e`, `build`. Navegador a 375 px y 1440. Revisión Opus, PR, CI, merge tras Velvet, `deploy.yml`, `/anotate` 200.

## 4. Cierre

Ramas borradas local y en GitHub, `main` al día, sin worktrees ni procesos propios. No tocar el PR #5 del sitio.
