# Registro de gente sin mazmo: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que alguien sin cuenta de mazmo pida ir al próximo alter desde `club-vanta.com/anotate`, que el pedido llegue a Velvet como solicitud pendiente y que un STAFF lo apruebe y le escriba por WhatsApp.

**Architecture:** el backend suma origen del RSVP, teléfono en el guest, fusión dentro de la org, API tokens por org al estilo de Cloudflare y solicitudes; Velvet suma las pantallas; el Worker del sitio recibe el form, lo frena con rate limiting y Turnstile, y llama al backend con el token. Tres repos, en ese orden.

**Tech Stack:** FastAPI, SQLModel, Alembic, PostgreSQL, `phonenumbers` (backend); React, TanStack Query, Vitest, Cypress (Velvet); Astro 6 en Cloudflare Workers, OpenTofu, Playwright (sitio).

**Spec:** `docs/superpowers/specs/2026-12-08-registro-sin-mazmo-design.md` (en este repo). Decisiones en `docs/decisiones.md`, sección "Registro de gente sin mazmo desde el sitio".

## Global Constraints

- Sin rayas largas (em dashes) ni abreviaturas latinas en código, copy, commits ni docs.
- Ningún endpoint, evento, log ni mensaje de error muestra a una org datos de otra. Un recurso de otra org responde 404.
- La respuesta pública a un pedido válido es siempre `202` sin cuerpo.
- Teléfonos en E.164; móviles argentinos siempre `+549...`. En logs y en `event_log.reason`, nunca el número completo.
- Ramas: backend y Velvet en `feat/registro-sin-mazmo`; sitio en `feat/anotate`.
- Orden de deploy: backend (Parte A) antes que Velvet (Parte B), Velvet antes que el sitio (Parte C). El cambio de la regla de mazmo (Task C7) sale en la misma PR que `/anotate`.
- Cada repo sigue su `CLAUDE.md`, incluida su sección "Traps and practices", y suma ahí lo que cueste tiempo.
- Copy del sitio en voseo, marcado `COPY PROVISORIO` hasta que lo revise el usuario.

## Review Focus

- **Fusión de un `keep` sin check-in con un `absorb` que llegó:** la hora y el orden de llegada no cambian (trigger `trg_set_arrival_order`). Test en Task A4.
- **Dos STAFF aprueban a la vez, o aprueban dos solicitudes con el mismo teléfono:** un solo guest, un 409 para el segundo, nunca 500. Tests en Task A9.
- **Un STAFF de otra org usa un `request_id` o `token_id` ajeno:** 404 sin datos. Tests en Task A6 y A9.
- **Número argentino escrito con `15`, `011` o sin el 9:** se guarda como `+549...` y matchea al guest existente. Tests en Task A3.
- **Pedido enviado justo cuando el alter cambia o se finaliza:** 409 `registration_closed` en el sitio, ninguna solicitud pendiente en un meetup finalizado. Tests en Task A8 y C5.

## Contrato entre repos

Nombres exactos que usan las tres partes del plan. Ninguna parte los cambia sin cambiar este bloque.

**Enums (backend, `app/models/models.py`):**
- `RsvpSource(StrEnum)`: `MAZMO`, `WALKIN`, `WEB`. Columna `meetup_rsvps.source`, `NOT NULL`, default `MAZMO`.
- `RegistrationStatus(StrEnum)`: `pending`, `approved`, `rejected`, `expired`.
- `ApiTokenStatus(StrEnum)`: `active`, `disabled`, `deleted`.
- `ApiTokenPermission(StrEnum)`: `REGISTRATIONS_CREATE = "registrations:create"`.
- `EventType` suma: `GUEST_PHONE_CHANGED`, `GUESTS_MERGED`, `API_TOKEN_CREATED`, `API_TOKEN_ROLLED`, `API_TOKEN_UPDATED`, `API_TOKEN_DELETED`, `REGISTRATION_REQUESTED`, `REGISTRATION_APPROVED`, `REGISTRATION_REJECTED`.

**RSVP en respuestas:** `source: "MAZMO" | "WALKIN" | "WEB"` y `is_walkin: bool` derivado (`source == "WALKIN"`).

**Guest en respuestas y en `PATCH /organizations/{org_id}/guests/{guest_id}`:** `phone: string | null` (E.164). El PATCH acepta `phone` en cualquier formato; el backend normaliza. `phone: null` borra el teléfono; omitirlo no lo cambia. Formato inválido: 422 `{"detail": "invalid_phone"}`. Número de otro guest de la org: 409 `{"detail": {"code": "phone_taken", "guest_id": "<uuid>"}}`.

**Fusión:** `POST /organizations/{org_id}/guests/{keep_id}/merge`, body `{"absorb_id": "<uuid>"}`, responde 200 con el guest `keep`. 409 `{"detail": {"code": "merge_conflict", "field": "mazmo_user_id" | "phone"}}`. `keep_id == absorb_id`: 422. El 409 de `link-mazmo` cuando la cuenta ya es de otro guest de la org pasa a `{"detail": {"code": "mazmo_taken", "guest_id": "<uuid>"}}`, para ofrecer la fusión; los demás 409 de link-mazmo siguen con `detail` string.

**Tokens (JWT, ADMIN de la org):**
- `POST /organizations/{org_id}/api-tokens` body `{"name": str, "permissions": ["registrations:create"], "expires_at": datetime | null}` -> 201 `ApiTokenCreated` = `ApiToken` + `"secret": "vnt_..."`.
- `GET /organizations/{org_id}/api-tokens` -> `list[ApiToken]` (sin `deleted`).
- `ApiToken`: `id, name, permissions, status, expires_at, created_at, created_by_id, last_used_at, prev_expires_at`.
- `POST /organizations/{org_id}/api-tokens/{token_id}/roll` body `{"grace_seconds": int}` (0 a 2592000) -> 200 `ApiTokenCreated`.
- `PATCH /organizations/{org_id}/api-tokens/{token_id}` body parcial `{"name", "status": "active"|"disabled", "expires_at"}` -> 200 `ApiToken`.
- `DELETE /organizations/{org_id}/api-tokens/{token_id}` -> 204 (borrado lógico).
- Con el token: `GET /api-tokens/verify` -> 200 `{"status": "active"}`; token inválido, vencido, deshabilitado o borrado: 401.
- Header: `Authorization: Bearer vnt_...`. Formato: `vnt_` + 40 base62 + 6 de checksum (base62 de los primeros bytes de SHA-256 de los 40).

**Eventos:** `EventLogPublic` suma `actor_token: {"id": uuid, "name": str} | null`.

**Lock por org:** helper `lock_org(session, org_id)` en `app/services/org_lock.py` que ejecuta `SELECT pg_advisory_xact_lock(<int64 derivado del uuid de la org>)`. Lo llaman `_sync_rsvps` (una sola transacción), el PATCH del guest cuando cambia `phone`, la fusión y la aprobación.

**Endpoint público:** `PublicAlter` suma `id: uuid` y `accepts_registrations: bool`.

**Solicitudes:**
- Con el token: `POST /integrations/registrations` body `{"meetup_id": uuid, "alias": str (1-64), "phone": str, "referred_by": str | null (<=200), "accepted_rules": true, "confirmed_adult": true}` -> 202 sin cuerpo. 409 `{"detail": "registration_closed"}`. 422 para campos inválidos (incluido `invalid_phone`). 401 sin token válido; 403 si el token no tiene el permiso.
- JWT, STAFF de la org: `GET /organizations/{org_id}/meetups/{meetup_id}/registration-requests?status=pending` -> `list[RegistrationRequestOut]`. `status` es opcional; sin él devuelve todas, de la más nueva a la más vieja.
- `RegistrationRequestOut`: `id, alias, phone, referred_by, status, created_at, decided_at, decided_by_id, guest_id, signals`, con `signals = {"guest_id": uuid | null, "guest_banned": bool, "already_rsvped": bool, "previous_requests": int, "previous_rejected": int}`.
- `POST .../registration-requests/{request_id}/approve` -> 200 `RegistrationRequestOut`. 409 `{"detail": "already_decided" | "meetup_finalized" | "guest_banned"}`.
- `POST .../registration-requests/{request_id}/reject` -> 200. 409 `already_decided`.
- Meetups (detalle y lista) suman `pending_requests_count: int`.

**Sitio:**
- Worker: secrets `ALTERS_API_TOKEN`, `TURNSTILE_SECRET_KEY`; var `TURNSTILE_SITE_KEY`; binding `ANOTATE_RATE_LIMITER` (`namespace_id` "1001" en producción, "1002" en `previews`, "1003" en `env.e2e`; `simple: {limit: 3, period: 60}`). `loadAlters` devuelve `{ alters, source }`.
- `src/pages/api/anotate.ts` (POST, form-urlencoded), redirige 303 a `/anotate/listo`, `/anotate/cerrado`, `/anotate/error` o `/anotate?error=<campo>`.

**Ramas:** backend y Velvet usan la misma rama, `feat/registro-sin-mazmo` (el smoke de Velvet busca la rama del backend con su mismo nombre). El sitio usa `feat/anotate`.

---

## Parte A: alter-tracker-backend

**Repo y rama:** `alter-tracker-backend`, rama `feat/registro-sin-mazmo` desde `main` (la misma que usa Velvet). Cada tarea deja la API compatible con el Velvet de `main` y se puede mergear y desplegar sola (push a `main` despliega por `cd.yml`). Las tareas 1 a 10 van en orden: cada una consume interfaces de las anteriores.

**Cómo se corre todo (vale para cada tarea):**
- Desde el repo con direnv cargado (afuera: `direnv exec . <comando>`), con Postgres arriba (`db-start`). Los tests usan la base real `alter_event_tracker_test`, armada con `SQLModel.metadata.create_all` (`tests/conftest.py:100-157`), no con las migraciones.
- Tests: `uv run pytest <archivos> -v`. Suite: `uv run pytest -q`.
- Antes de cada commit: `uv run ruff format && uv run ruff check && uv run basedpyright` y los tests que nombra la tarea. El hook de pre-commit regenera `openapi.json` y lo suma al commit; si el hook no está instalado: `PYTHONPATH=. uv run python scripts/generate_openapi.py` y `git add openapi.json`. Cada commit que cambia un schema o una ruta lleva su `openapi.json` (lección del `CLAUDE.md` del backend: Velvet genera sus tipos de ese archivo).
- Código, comentarios, mensajes de error y docs del backend en inglés o castellano, pero solo ASCII (regla 9 del `CLAUDE.md` del backend). Sin rayas largas.
- Migraciones nuevas: `0028` a `0031`, después de `alembic/versions/0027_guests_per_organization.py`. `alembic` no está en el `PATH` de devenv: `uv run alembic ...`.

### Review Focus de la Parte A

1. **Un RSVP aprobado desde la web y una sincronización con mazmo que no lo lista:** el RSVP sigue activo. Test: tarea A1 (`test_sync_does_not_cancel_web_rsvp_missing_from_mazmo`).
2. **Una fusión mientras corre una sincronización de la misma org:** la fusión espera al lock; después, sincronizar otra vez deja un solo guest con un RSVP `MAZMO`. Tests: tarea A4 (`test_merge_waits_for_org_lock`, `test_sync_after_merge_keeps_rsvp_on_keep`).
3. **La misma persona pide dos veces con el número escrito distinto (`011 15 ...` y `+54 9 11 ...`):** una sola fila, misma respuesta 202. Test: tarea A8 (`test_create_duplicate_phone_other_format_keeps_one_row`).
4. **Dos STAFF aprueban dos solicitudes con el mismo teléfono (alters distintos) al mismo tiempo:** un solo guest, sin 500. Test: tarea A9 (`test_two_approvals_same_phone_create_one_guest`, `test_approve_waits_for_org_lock`).
5. **Un token filtrado intenta leer datos o manejar tokens:** 401 en toda ruta con JWT. Test: tarea A5 (`test_jwt_routes_reject_api_token`) y tarea A6 (`test_api_token_cannot_manage_tokens`).

---

### Task A1: Origen del RSVP (`source`), `is_walkin` derivado, sincronización, asistencia y estadísticas

**Files:**
- Modify: `app/models/models.py` (nuevo `RsvpSource` junto a `GuestType` :64; `MeetupRsvp` :375-444: se borra `is_walkin` :421 y se suma `source`; docstring de la clase)
- Create: `alembic/versions/0028_rsvp_source.py`
- Modify: `app/services/sync.py` (`_upsert_rsvps` :275-312, `_update_cancelled_rsvps` :314-344, docstring del módulo :29-33)
- Modify: `app/services/attendance.py:46-66,77-97`
- Modify: `app/routers/meetups.py:491-523` (estadísticas), `:600-607` (alta de walk-in)
- Modify: `app/schemas/guests.py:97-116` (`RsvpPublic`)
- Modify: `app/openapi_examples/_constants.py:249,261,307,343`, `app/openapi_examples/meetups_examples.py:260`
- Create: `tests/migration_helpers.py`, `tests/test_migration_0028.py`
- Modify: `tests/test_migration_0027.py:33-40,322-337,581-588`
- Modify: `tests/conftest.py:340-386` (`make_rsvp`) y los tests que usan `is_walkin` (`grep -rln is_walkin tests`: `test_stats_attendance.py`, `test_prior_visits.py`, `test_stats_arrivals.py`, `test_guest_attendance.py`, `test_stats_demographics.py`, `test_stats_no_shows.py`, `test_guest_type.py`, `test_stats_segments.py`, `test_stats_operations.py`, `test_meetups.py`, `test_sync_service.py`, `test_stats_retention.py`)

**Interfaces:**
- Produces:
  - `class RsvpSource(StrEnum)`: `MAZMO = "MAZMO"`, `WALKIN = "WALKIN"`, `WEB = "WEB"`.
  - `MeetupRsvp.source: str = Field(default=RsvpSource.MAZMO.value, max_length=8)` (str como `guest_type`, `models.py:433`). `MeetupRsvp.is_walkin` deja de existir.
  - `RsvpPublic.source: RsvpSource` (sin default) y `RsvpPublic.is_walkin: bool` como `@computed_field` (`self.source == RsvpSource.WALKIN`), así sale en el schema de respuesta como campo requerido.
  - `make_rsvp(..., source: RsvpSource = RsvpSource.MAZMO)` reemplaza el parámetro `is_walkin`.
  - `tests/migration_helpers.py`:
    - `load_migration(revision: str) -> ModuleType` (busca `alembic/versions/{revision}_*.py`, mismo `importlib` que `test_migration_0027.py:33-40`).
    - `revisions_after(revision: str) -> list[str]`: los prefijos `NNNN` mayores que `revision`, ascendentes.
    - `run_downgrades_after(session: Session, revision: str) -> None`: corre `downgrade()` de cada una, de la más nueva a la más vieja, dentro de `Operations.context(MigrationContext.configure(session.connection()))`.
    - `run_upgrades_after(session: Session, revision: str) -> None`: `upgrade()` de cada una, ascendente.

- [ ] **Step 1: Mover los tests de 0027 al helper.** En `tests/test_migration_0027.py`, `_migration_0027()` pasa a `load_migration("0027")`; `_downgrade_and_seed` llama `run_downgrades_after(session, "0027")` antes de `migration.downgrade()` (si no, el downgrade de 0027 corre sobre un esquema que ya no tiene `is_walkin` y, en las tareas 3, 5 y 8, choca con constraints que dependen de `uq_guests_id_org_id`); `test_upgraded_schema_matches_the_models` llama `run_upgrades_after(session, "0027")` antes de `compare_metadata`. El fixture `migrated` no corre las posteriores: sus tests leen `is_walkin`.

- [ ] **Step 2: Escribir los tests de la migración** en `tests/test_migration_0028.py`, con el patrón de 0027 (downgrade, sembrar con SQL crudo, upgrade, verificar; el rollback del fixture deshace todo):
  - `test_upgrade_maps_is_walkin_to_source`: con el esquema anterior a 0028, dos RSVPs con `is_walkin = true` y `false`; después de `upgrade()`, `source` es `'WALKIN'` y `'MAZMO'`, y `'is_walkin' not in {c["name"] for c in sa_inspect(session.connection()).get_columns("meetup_rsvps")}`.
  - `test_downgrade_restores_is_walkin`: después de `upgrade()`, filas con `source` `WALKIN`, `MAZMO` y `WEB`; `downgrade()` deja `is_walkin` `true`, `false`, `false` y no existe `source`.
  - `test_schema_matches_models_after_0028`: downgrade, upgrade, `run_upgrades_after(session, "0028")`, y `compare_metadata(..., include_object=include_object, compare_type=True) == []`.

- [ ] **Step 3: Escribir los tests de comportamiento**
  - En `tests/test_sync.py`, con `mock_mazmo` (lista 111 y 222):
    - `test_sync_does_not_cancel_web_rsvp_missing_from_mazmo`: guest sin cuenta con RSVP `source=WEB`; después de sincronizar, `cancelled_rsvp is False` y `source == "WEB"`.
    - `test_sync_turns_web_rsvp_into_mazmo_when_listed`: guest con cuenta 111 y RSVP `WEB` cancelado; después de sincronizar, `source == "MAZMO"` y `cancelled_rsvp is False`; `has_arrived`, `arrival_order` y `has_paid` iguales a antes.
    - `test_sync_keeps_walkin_source_when_listed`: RSVP `WALKIN` del guest 111; después, `source == "WALKIN"`.
    - `test_sync_cancels_mazmo_rsvp_missing_from_list`: RSVP `MAZMO` de un guest con cuenta 333 (no listada); después, `cancelled_rsvp is True`.
  - En `tests/test_sync_service.py:180-199`, el test de walk-in usa `make_rsvp(..., source=RsvpSource.WALKIN)` y se suma el mismo caso con `WEB`.
  - En `tests/test_guest_attendance.py`: el parametrizado de paridad (`:117-150`) recorre `source` en `MAZMO`, `WALKIN`, `WEB` en lugar de `is_walkin`; `test_web_rsvp_with_checkin_is_attended` (`attendance_status(...) == ATTENDED`); `test_web_rsvp_without_checkin_on_finalized_meetup_is_no_show`.
  - En `tests/test_meetups.py`: `test_meetup_stats_walkin_count_uses_source` (un `WALKIN` y un `WEB` activos: `walkin_count == 1`, `total_rsvps == 2`); `test_add_walkin_returns_201_with_is_walkin_true` (`:1353`) suma `data["rsvp"]["source"] == "WALKIN"`; `test_list_meetup_guests_shows_source_and_derived_is_walkin` (RSVP `WEB`: `source == "WEB"`, `is_walkin is False`).

- [ ] **Step 4: Correr y ver que fallan**

Run: `uv run pytest tests/test_migration_0028.py tests/test_sync.py tests/test_sync_service.py tests/test_guest_attendance.py tests/test_meetups.py -v`
Expected: FAIL (no existe `RsvpSource`, ni la migración, ni `make_rsvp(source=...)`).

- [ ] **Step 5: Implementar el modelo, la migración y `make_rsvp`.**
  - `0028_rsvp_source.py` (`down_revision = "0027"`): `add_column("meetup_rsvps", sa.Column("source", sa.String(8), nullable=False, server_default="MAZMO"))`; `UPDATE meetup_rsvps SET source = 'WALKIN' WHERE is_walkin`; `alter_column(..., server_default=None)` (el modelo no tiene default de servidor y `compare_metadata` no tiene que ver diferencia); `drop_column("meetup_rsvps", "is_walkin")`. `downgrade()`: agrega `is_walkin` boolean `NOT NULL` con `server_default=sa.false()`, `UPDATE ... SET is_walkin = (source = 'WALKIN')`, borra `source`.
  - `make_rsvp` según Interfaces. En los tests de la lista: `is_walkin=True` pasa a `source=RsvpSource.WALKIN`, `is_walkin=False` se borra, `rsvp.is_walkin = True` pasa a `rsvp.source = RsvpSource.WALKIN`.

- [ ] **Step 6: Implementar el resto.**
  - `_update_cancelled_rsvps`: filtra `MeetupRsvp.source == RsvpSource.MAZMO` en lugar de `is_walkin == False`; el docstring dice que `WALKIN` y `WEB` no salen de mazmo.
  - `_upsert_rsvps`: el `set_` del `on_conflict_do_update` suma `"source": case((table.c.source == RsvpSource.WEB.value, RsvpSource.MAZMO.value), else_=table.c.source)`, con `table = MeetupRsvp.__table__` como en `upsert_guest_displaynames` (`sync.py:402`). Las filas nuevas entran con `source = MAZMO` (default del modelo). Docstring del módulo: el upsert pasa `WEB` a `MAZMO` y nunca toca `WALKIN`.
  - `attendance_status` y `attendance_status_expr`: `rsvp.source == RsvpSource.WALKIN` y `MeetupRsvp.source == RsvpSource.WALKIN.value` donde hoy leen `is_walkin`. Docstring: `WEB` cuenta como alguien que se anotó.
  - `get_meetup_stats`: selecciona `MeetupRsvp.source` y cuenta `walkin_count` con `source == RsvpSource.WALKIN`.
  - `add_walkin_guest`: `source=RsvpSource.WALKIN`.
  - Ejemplos de OpenAPI: cada RSVP suma `"source"` coherente con su `"is_walkin"`; el texto de `meetups_examples.py:260` habla de `source=WALKIN`.

- [ ] **Step 7: Correr y ver que pasan**

Run: `uv run pytest tests/test_migration_0027.py tests/test_migration_0028.py tests/test_sync.py tests/test_sync_service.py tests/test_guest_attendance.py tests/test_meetups.py -v && uv run pytest -q`
Expected: PASS, y `grep -rn "is_walkin" app tests scripts` solo devuelve el campo derivado de `RsvpPublic`, los ejemplos de OpenAPI, `test_migration_0027.py`, `test_migration_0028.py` y las migraciones.

- [ ] **Step 8: Commit**

```bash
git add app alembic/versions/0028_rsvp_source.py tests openapi.json
git commit -m "feat(rsvps): source MAZMO/WALKIN/WEB, sync only cancels MAZMO, is_walkin derived"
```

### Task A2: Lock por org y sincronización de un meetup en una sola transacción

**Files:**
- Create: `app/services/org_lock.py`
- Modify: `app/services/sync.py` (`_sync_rsvps` :113-153, `_upsert_rsvps` :310, `_update_cancelled_rsvps` :338-339, `upsert_guest_displaynames` :439, se borra `upsert_mazmo_profiles` :520-523, `refresh_mazmo_guests` :628-642, docstring :58-61)
- Create: `tests/test_org_lock.py`
- Modify: `tests/test_sync.py`, `tests/test_guest_mazmo_refresh.py` (si alguno llama a `upsert_mazmo_profiles`)

**Interfaces:**
- Produces (`app/services/org_lock.py`):
  - `org_lock_key(org_id: uuid.UUID) -> int`: `int.from_bytes(org_id.bytes[:8], "big", signed=True)` (cabe en el `bigint` de Postgres).
  - `lock_org(session: Session, org_id: uuid.UUID) -> None`: `session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": org_lock_key(org_id)})`. Se libera solo al terminar la transacción (commit o rollback). No es un lock de sesión: `Session(engine)` devuelve la conexión al pool en cada commit (`app/core/database.py:27-30`).
  - `upsert_guest_displaynames(...)` ya no hace commit: lo hace quien la llama.
  - `upsert_mazmo_profiles` se borra; queda `write_mazmo_profiles` (sin commit).

- [ ] **Step 1: Escribir los tests**
  - `tests/test_org_lock.py`:
    - `test_org_lock_key_is_a_signed_int64`: para `uuid.UUID(int=2**128 - 1)` y otro uuid, la clave está en `[-2**63, 2**63 - 1]`, es estable entre llamadas, y dos orgs distintas dan claves distintas.
    - `test_lock_org_blocks_another_connection`: `lock_org(session, org.id)`; en una segunda conexión (`test_engine.connect()` de `tests/conftest.py`), `SELECT pg_try_advisory_xact_lock(:key)` da `False` para esa org y `True` para otra; la segunda conexión hace rollback y se cierra en un `finally`.
  - `tests/test_sync.py`:
    - `test_sync_writes_rsvps_in_one_commit_after_the_lock`: `monkeypatch` de `app.services.sync.lock_org` (llama al original y agrega `"lock"` a una lista) y de `session.commit` (agrega `"commit"` y llama al original); después de `POST .../sync`, la lista es `["lock", "commit", "commit"]` (el segundo commit es el de `_refresh_event_details`, `sync.py:195`, que queda fuera del lock).
    - `test_sync_holds_org_lock_during_writes`: `monkeypatch` de `GuestSyncer._update_cancelled_rsvps` con un wrapper que, antes de llamar al original, consulta desde una segunda conexión `pg_try_advisory_xact_lock(org_lock_key(meetup.org_id))` y guarda el resultado; después de sincronizar, el resultado guardado es `False`.
    - `test_sync_fetches_mazmo_before_taking_the_lock`: `mock_mazmo.fetch_users` con `side_effect` que consulta desde una segunda conexión `pg_try_advisory_xact_lock(...)` (y la suelta con rollback) y devuelve `FAKE_USERS`; el resultado guardado es `True`.
  - `tests/test_guest_mazmo_refresh.py`: `test_refresh_commits_guests_and_profiles_together`: con el mismo `monkeypatch` de `session.commit`, el refresh hace un solo commit.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_org_lock.py tests/test_sync.py tests/test_guest_mazmo_refresh.py -v`
Expected: FAIL (`app.services.org_lock` no existe; la lista de commits tiene cuatro o más).

- [ ] **Step 3: Implementar `org_lock.py`** según Interfaces.

- [ ] **Step 4: Reescribir las escrituras de `_sync_rsvps`.** El fetch queda afuera; todo lo demás, en una transacción que empieza con el lock y termina en un commit:

```python
rsvps, user_details = await self._fetch_from_mazmo()      # sin lock: puede tardar
if not rsvps: ...                                          # sin escrituras, como hoy
guests_to_insert = self._build_guests(rsvps, user_details)
if not guests_to_insert: ...                               # sin escrituras, como hoy
lock_org(self._session, self._meetup.org_id)
self._upsert_guests(guests_to_insert, _anonymized_ids(user_details))   # sin commit
guest_id_map = self._fetch_guest_id_map(list(rsvps.keys()))           # lee dentro del lock
write_mazmo_profiles(self._session, user_details, datetime.now(UTC))
inserted = self._upsert_rsvps(self._build_rsvps(rsvps, user_details, guest_id_map))  # flush, sin commit
self._update_cancelled_rsvps(guest_id_map)                              # flush, sin commit
total = self._count_rsvps()
self._session.commit()                                                  # unico commit, suelta el lock
```

  `_upsert_rsvps` y `_update_cancelled_rsvps` cambian `commit()` por `flush()`. `upsert_guest_displaynames` cambia el `session.commit()` final por `session.flush()`. `refresh_mazmo_guests` llama `upsert_guest_displaynames`, después `write_mazmo_profiles(session, user_details, datetime.now(UTC))`, y hace un `session.commit()`; no toma el lock (su upsert es por `(org_id, mazmo_user_id)` y no toca RSVPs, decisión del spec). Actualizar los docstrings que dicen que cada upsert commitea.

- [ ] **Step 5: Correr y ver que pasan**

Run: `uv run pytest tests/test_org_lock.py tests/test_sync.py tests/test_sync_service.py tests/test_guest_mazmo_refresh.py tests/test_guests.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add app/services/org_lock.py app/services/sync.py tests
git commit -m "feat(sync): per-org advisory lock, meetup sync writes in one transaction"
```

### Task A3: Teléfono en el guest, normalización y PATCH con 409 `phone_taken`

**Files:**
- Modify: `pyproject.toml`, `uv.lock` (`uv add "phonenumbers>=9.0"`; probado con 9.0.45)
- Create: `app/services/phone.py`
- Modify: `app/models/models.py` (`EventType` :41-61 suma `GUEST_PHONE_CHANGED`; `Guest` :447-496 suma `phone` y la UNIQUE)
- Create: `alembic/versions/0029_guest_phone.py`
- Modify: `app/schemas/guests.py` (`GuestPublic` :52-71, `UpdateGuestRequest` :209-222)
- Modify: `app/routers/guests.py` (`update_guest` :671-748, constantes :82), `app/routers/meetups.py:194-208` (`_meetup_guest_public` arma `GuestWithBanPublic` a mano)
- Modify: `app/openapi_examples/guests_examples.py` (`UPDATE_GUEST_REQUEST_EXAMPLES`, `UPDATE_GUEST_RESPONSES` con el 409 y el 422 nuevos, combinados con `merge_error_responses`), `app/openapi_examples/_constants.py` (guests de ejemplo con `"phone"`)
- Create: `tests/test_phone.py`, `tests/test_guest_phone.py`, `tests/test_migration_0029.py`
- Modify: `tests/test_guest_org_integrity.py`, `tests/conftest.py` (`make_guest` suma `phone: str | None = None`)

**Interfaces:**
- Consumes: `lock_org`, `org_lock_key` (tarea A2).
- Produces:
  - `update_guest` toma `lock_org(session, org_id)` cuando el PATCH cambia `phone` (el número normalizado es distinto del actual, o se borra), antes de buscar si el número es de otro guest. Así una aprobación concurrente (tarea A9, que crea guests con teléfono bajo el mismo lock) no termina en un 500 contra `uq_guests_org_phone`. Un PATCH sin `phone`, o con el mismo número, no toma el lock.
  - `app/services/phone.py`:
    - `class InvalidPhoneError(ValueError)`.
    - `normalize_phone(raw: str) -> str`: E.164 o `InvalidPhoneError`. Algoritmo: `phonenumbers.parse(raw, "AR")` (un `NumberParseException` es inválido); si `not is_valid_number`, inválido; si `country_code == 54` y el número nacional no empieza con `9`, se antepone `9` (`parse("+549" + str(national_number))`) y tiene que dar `is_valid_number` y `number_type == PhoneNumberType.MOBILE`, si no es inválido; devuelve `format_number(..., E164)`. Así `+54 11 4444-5555` y `011 15 4444-5555` dan el mismo `+5491144445555`.
    - `mask_phone(e164: str) -> str`: los primeros 4 caracteres, un `*` por cada uno del medio, los últimos 4 (`"+5491144445555"` -> `"+549******5555"`). Para logs y `reason` de eventos.
  - `Guest.phone: str | None = Field(default=None, max_length=16)` y `UniqueConstraint("org_id", "phone", name="uq_guests_org_phone")`.
  - `GuestPublic.phone: str | None` (sin default). `UpdateGuestRequest.phone: str | None = Field(default=None, max_length=32)`.
  - `make_guest(..., phone: str | None = None)` (recibe E.164 ya normalizado).
  - Respuestas del PATCH: 422 `{"detail": "invalid_phone"}`; 409 `{"detail": {"code": "phone_taken", "guest_id": "<uuid>"}}`.

- [ ] **Step 1: Escribir los tests**
  - `tests/test_phone.py`:
    - `test_normalize_phone_accepts_common_forms`, parametrizado (entrada, salida): `("011 15 4444-5555", "+5491144445555")`, `("11 15 4444-5555", "+5491144445555")`, `("+54 11 4444-5555", "+5491144445555")`, `("+54 9 11 4444-5555", "+5491144445555")`, `("+5491 1 4444  5555", "+5491144445555")`, `("0351 15 444-5555", "+5493514445555")`, `("+540111544445555", "+5491144445555")` (lo que manda el Worker del sitio, tarea C3), `("+34 612 34 56 78", "+34612345678")`, `("+1 415 555 2671", "+14155552671")`.
    - `test_normalize_phone_rejects`, parametrizado: `"15 4444-5555"` (sin código de área), `"1234"`, `"abc"`, `""`; cada uno lanza `InvalidPhoneError`.
    - `test_mask_phone_keeps_prefix_and_last_four`: `mask_phone("+5491144445555") == "+549******5555"`.
  - `tests/test_guest_org_integrity.py`: `test_same_phone_twice_in_one_org_fails` (`uq_guests_org_phone`, con el patrón `with pytest.raises(IntegrityError), session.begin_nested():`) y `test_same_phone_allowed_in_two_orgs`.
  - `tests/test_guest_phone.py` (con `org_staff_headers`):
    - `test_patch_phone_normalizes_to_e164`: `{"phone": "011 15 4444-5555"}` -> 200, `resp.json()["phone"] == "+5491144445555"`.
    - `test_patch_phone_invalid_returns_422_invalid_phone`: `{"phone": "15 4444-5555"}` -> 422, `resp.json() == {"detail": "invalid_phone"}`, el guest no cambió.
    - `test_patch_phone_taken_returns_409_with_guest_id`: otro guest de la org tiene `+5491144445555`; -> 409, `resp.json()["detail"] == {"code": "phone_taken", "guest_id": str(other.id)}`.
    - `test_patch_phone_of_guest_in_other_org_is_allowed`: un guest de otra org con ese número no da 409.
    - `test_patch_phone_null_clears_it` y `test_patch_without_phone_keeps_it` (`{"displayname": "X"}` no toca `phone`).
    - `test_patch_phone_writes_event_without_full_number`: un `GUEST_PHONE_CHANGED` con `org_id`, `actor_id` del staff y `guest_id`; `"44445555" not in event.reason` y `"5555" in event.reason`.
    - `test_patch_same_phone_writes_no_event`: mandar el número que ya tiene (en otro formato) no crea evento.
    - `test_patch_phone_concurrent_conflict_returns_409`: `monkeypatch` de `session.commit` que lanza `IntegrityError` con `orig=SimpleNamespace(diag=SimpleNamespace(constraint_name="uq_guests_org_phone"))` y de `session.rollback` (no-op), con el otro guest ya creado; -> 409 `phone_taken` con su `guest_id`. Con otro nombre de constraint, el error se relanza.
    - `test_patch_phone_waits_for_org_lock`: con el patrón de `test_merge_waits_for_org_lock` (tarea A4: segunda conexión con `pg_advisory_xact_lock(org_lock_key(org.id))`, `SET LOCAL lock_timeout = '200ms'`, `with pytest.raises(OperationalError), session.begin_nested():`), `client.patch(..., json={"phone": "011 15 4444-5555"})` lanza `OperationalError`; un PATCH con solo `{"displayname": "X"}` responde 200 aunque el lock esté tomado.
    - `test_guest_responses_include_phone`: `GET .../guests/{id}` y la lista de invitados del meetup traen `"phone"`.
  - `tests/test_migration_0029.py`: `test_upgrade_adds_phone_and_unique`, `test_downgrade_drops_phone`, `test_schema_matches_models_after_0029` (con `run_downgrades_after`/`run_upgrades_after` de la tarea A1).

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_phone.py tests/test_guest_phone.py tests/test_guest_org_integrity.py tests/test_migration_0029.py -v`
Expected: FAIL (`phonenumbers` no instalado, `Guest.phone` no existe).

- [ ] **Step 3: Implementar** `uv add "phonenumbers>=9.0"`, `app/services/phone.py`, el modelo, `EventType.GUEST_PHONE_CHANGED = "GUEST_PHONE_CHANGED"`, y `0029_guest_phone.py` (`add_column("guests", sa.Column("phone", sa.String(16), nullable=True))` y `create_unique_constraint("uq_guests_org_phone", "guests", ["org_id", "phone"])`; el downgrade los borra).

- [ ] **Step 4: Implementar el PATCH.** En `update_guest`, si `"phone" in payload.model_fields_set`: `None` borra; si no, `normalize_phone` (un `InvalidPhoneError` es `HTTPException(422, detail="invalid_phone")`). Si el número normalizado es igual al actual, no hace nada. Si cambia (o se borra), `lock_org(session, org_id)` antes de seguir. Si es de otro guest de la org (`select(Guest).where(Guest.org_id == org_id, Guest.phone == phone, Guest.id != guest_id)`), 409 `phone_taken`. Si cambia, `EventLog(GUEST_PHONE_CHANGED, org_id, actor_id, guest_id, reason=f"Phone set to {mask_phone(phone)}")` o `reason="Phone cleared"`. El `commit` va en `try/except IntegrityError`: si `violated_constraint(exc) == "uq_guests_org_phone"`, rollback, se busca el dueño actual y 409 `phone_taken`; si no, se relanza. El log de la acción usa `mask_phone`. `_meetup_guest_public` pasa `phone=guest.phone`. Actualizar el docstring de `update_guest` y el de la ruta en el docstring del módulo.

- [ ] **Step 5: Correr y ver que pasan**

Run: `uv run pytest tests/test_phone.py tests/test_guest_phone.py tests/test_guest_org_integrity.py tests/test_migration_0029.py tests/test_migration_0027.py tests/test_guests.py tests/test_meetups.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add pyproject.toml uv.lock app alembic/versions/0029_guest_phone.py tests openapi.json
git commit -m "feat(guests): phone per guest, unique per org, normalized to E.164"
```

### Task A4: Fusión de guests dentro de una org, y 409 `mazmo_taken` de link-mazmo

**Files:**
- Create: `app/services/guest_merge.py`
- Modify: `app/models/models.py` (`EventType` suma `GUESTS_MERGED`; `OrganizationBan.__table_args__` :551-558 suma la `UniqueConstraint` que producción ya tiene)
- Modify: `app/schemas/guests.py` (`MergeGuestsRequest`), `app/schemas/__init__.py`
- Modify: `app/routers/guests.py` (ruta nueva `POST /{keep_id:uuid}/merge`; 409 de `link_guest_to_mazmo` :497-506; docstring del módulo :8-17)
- Modify: `app/openapi_examples/guests_examples.py` (`MERGE_GUESTS_REQUEST_EXAMPLES`, `MERGE_GUESTS_RESPONSES`, `LINK_MAZMO_RESPONSES` con el 409 nuevo)
- Create: `tests/test_guest_merge.py`
- Modify: `tests/test_guests.py` (tests del 409 de link-mazmo que leen `detail` como string)

**Interfaces:**
- Consumes: `lock_org` (tarea A2), `RsvpSource` (tarea A1), `Guest.phone`, `mask_phone` (tarea A3).
- Produces:
  - `class MergeConflictError(Exception)` con atributo `field: Literal["mazmo_user_id", "phone"]`.
  - `@dataclass(frozen=True) class MergeSummary`: `rsvps_moved: int`, `rsvps_combined: int`, `ban: Literal["none", "moved", "combined"]`, `fields_from_absorb: tuple[str, ...]`.
  - `merge_guests(session: Session, *, org_id: uuid.UUID, keep: Guest, absorb: Guest, actor_id: int) -> MergeSummary`: no hace commit (el router lo hace, con el evento en el mismo commit). Supone que el caller ya tomó `lock_org`.
  - `MergeGuestsRequest(BaseModel)`: `absorb_id: uuid.UUID`.
  - `OrganizationBan.__table_args__` suma `UniqueConstraint("org_id", "guest_id", name="uq_organization_bans_org_guest")`. Sin migración: la crean `alembic/versions/0012_organization_bans.py:40` y `0016_guest_identity_mazmo_optional.py:94`, y ninguna migración posterior la borra. Así la base de tests (`create_all`) también la tiene y `test_merge_both_banned_keeps_oldest_and_appends_reason` falla si la fusión mueve un ban antes de borrar el otro.
  - `POST /organizations/{org_id}/guests/{keep_id}/merge` -> 200 `GuestPublic` (el `keep`). 409 `{"detail": {"code": "merge_conflict", "field": ...}}`. 422 si `keep_id == absorb_id`. 404 si cualquiera de los dos no es de la org. Auth: `get_org_member`.
  - 409 de link-mazmo cuando la cuenta es de otro guest de la org: `{"detail": {"code": "mazmo_taken", "guest_id": "<uuid>"}}`. El 409 de "este guest ya está vinculado" (:485-493) y el de carrera (:546-555) siguen con `detail` string.

- [ ] **Step 1: Escribir los tests** en `tests/test_guest_merge.py` (API, `org_staff_headers`, guests `keep` y `absorb` de `org`; `T` es un `datetime` fijo con zona):
  - `test_merge_moves_mazmo_identity_from_absorb`: `keep` sin cuenta y con teléfono, `absorb` con cuenta 111 y handle; 200; `keep` tiene `mazmo_user_id == 111` y el handle; `session.get(Guest, absorb.id) is None`.
  - `test_merge_conflicting_mazmo_returns_409`: cuentas 111 y 222; 409 con `detail == {"code": "merge_conflict", "field": "mazmo_user_id"}`; los dos guests siguen iguales.
  - `test_merge_conflicting_phone_returns_409`: `field == "phone"`.
  - `test_merge_takes_phone_and_instagram_only_when_keep_has_none`: `keep` con `displayname` "Keep" y sin Instagram ni teléfono, `absorb` con los dos; `keep` queda "Keep", con el Instagram y el teléfono de `absorb`. Si `keep` ya tiene Instagram, lo conserva.
  - `test_merge_same_guest_returns_422`.
  - `test_merge_guest_of_other_org_returns_404`: `keep` de `org` y `absorb` de otra org (y al revés); 404, sin el nombre del otro en `resp.text`.
  - `test_merge_moves_rsvps_history_and_events`: los RSVPs de `absorb` en meetups sin RSVP de `keep`, sus filas de `GuestDisplaynameHistory` y sus `EventLog` pasan a `keep.id`; ninguno queda con `guest_id` nulo.
  - `test_merge_keep_without_checkin_absorb_with_checkin` (el del spec): mismo meetup; `keep` con RSVP `WEB` sin check-in, `NORMAL`, sin pago; `absorb` con RSVP `MAZMO`, `has_arrived=True`, `arrival_time=T`, `arrival_order=3`, `has_paid=True`, `guest_type="INVITED"`. Queda una fila, de `keep`, con `has_arrived is True`, `arrival_time == T`, `arrival_order == 3`, `has_paid is True`, `guest_type == "INVITED"`, `source == "MAZMO"`, `cancelled_rsvp is False`.
  - `test_merge_shared_meetup_without_checkins_keeps_keep_row`: `keep` con RSVP `MAZMO` cancelado y `rsvp_time=T`, `absorb` con RSVP `WEB` activo; queda la fila de `keep`, `rsvp_time == T`, `cancelled_rsvp is False`, `source == "WEB"` (la única fila activa es `WEB`; un `MAZMO` cancelado no cuenta).
  - `test_merge_shared_meetup_both_active_prefers_mazmo`: `keep` con RSVP `MAZMO` activo, `absorb` con RSVP `WEB` activo, ninguno llegó; queda la fila de `keep`, `cancelled_rsvp is False`, `source == "MAZMO"`.
  - `test_merge_both_checked_in_keeps_earliest_arrival`: llegadas `T+1h` (keep) y `T` (absorb); queda `arrival_time == T` y el `arrival_order` de `absorb`.
  - `test_merge_moves_ban_to_keep`: solo `absorb` baneado; el ban queda en `keep` con su `reason` y `banned_at`.
  - `test_merge_both_banned_keeps_oldest_and_appends_reason`: bans en `T` (keep, "A" * 300) y `T-1d` (absorb, "B" * 300); queda un ban de `keep` con `banned_at == T - 1d`, `reason` empieza con `"B" * 300`, contiene `"A"` y `len(reason) == 500`. Con la UNIQUE en el modelo, este test da `IntegrityError` si el `UPDATE` del ban viejo corre antes del `DELETE` del nuevo.
  - `test_merge_writes_guests_merged_event`: un `GUESTS_MERGED` con `org_id`, `actor_id` del staff, `guest_id == keep.id`, `str(absorb.id) in reason`, `len(reason) <= 500`, y sin el teléfono completo.
  - `test_merge_returns_401_without_auth`.
  - `test_merge_waits_for_org_lock`: una segunda conexión (`test_engine.connect()`) toma `pg_advisory_xact_lock(org_lock_key(org.id))`; en la sesión del test, `session.execute(text("SET LOCAL lock_timeout = '200ms'"))`; `with pytest.raises(OperationalError), session.begin_nested(): client.post(f"/organizations/{org.id}/guests/{keep.id}/merge", json={"absorb_id": str(absorb.id)}, headers=org_staff_headers)`. El `client` tiene `raise_server_exceptions=True` (`tests/conftest.py:195`), así que el `OperationalError` del `lock_org` de la ruta llega al test; el `begin_nested()` deja la sesión usable. Después, `absorb` sigue existiendo. La segunda conexión hace rollback y se cierra en un `finally`.
  - `test_sync_after_merge_keeps_rsvp_on_keep`: `absorb` creado por la sincronización (cuenta 111) con RSVP `MAZMO` al `meetup`; `keep` con teléfono y RSVP `WEB` al mismo meetup; fusionar y sincronizar de nuevo con `mock_mazmo` (lista 111): un solo guest con cuenta 111 en la org (`keep`), un RSVP suyo al meetup, `source == "MAZMO"`, no cancelado.
  - En `tests/test_guests.py`: `test_link_mazmo_to_account_of_other_guest_returns_mazmo_taken`: 409 con `detail == {"code": "mazmo_taken", "guest_id": str(existing.id)}`; y los tests existentes del 409 "ya vinculado" siguen leyendo un string.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_guest_merge.py tests/test_guests.py -v`
Expected: FAIL (404 de ruta inexistente; `detail` string en link-mazmo).

- [ ] **Step 3: Implementar `merge_guests`.** El orden importa por las UNIQUE de `guests` y de `meetup_rsvps`, por la FK de `event_log` (`SET NULL (guest_id)`, `models.py:769-779`) y por el trigger `trg_set_arrival_order` (`alembic/versions/0002_multi_meetup_schema.py:74-99`, copia en `tests/conftest.py:118-147`), que pisa `arrival_time` y `arrival_order` cuando un `UPDATE` pasa `has_arrived` de falso a verdadero. Las filas de RSVP se mueven con `UPDATE` de Core (`sqlmodel.update`) sin tocar `has_arrived`, así el trigger no hace nada:

```python
# 1. conflictos, antes de escribir nada
if keep.mazmo_user_id and absorb.mazmo_user_id and keep.mazmo_user_id != absorb.mazmo_user_id: raise MergeConflictError("mazmo_user_id")
if keep.phone and absorb.phone and keep.phone != absorb.phone: raise MergeConflictError("phone")
# 2. liberar las claves unicas de absorb y despues asignarlas a keep
taken = mazmo (id, handle), phone e instagram de absorb que keep no tiene
absorb.mazmo_user_id = absorb.mazmo_handle = absorb.phone = None; flush
keep.<campos de taken> = valores de absorb; flush          # displayname de keep no cambia
# 3. RSVPs: por cada RSVP de absorb (FOR UPDATE) con RSVP de keep en el mismo meetup
winner = el que tiene has_arrived con arrival_time menor; si ninguno llego, el de keep
loser = el otro
valores = { has_paid/paid_at/paid_by_id: los del que pago si winner no pago,
            guest_type: el de loser si winner es NORMAL y loser no,
            source: MAZMO si alguna fila activa (no cancelada) es MAZMO;
                    si no, WEB si alguna fila activa es WEB; si no, el de winner,
            cancelled_rsvp: winner.cancelled and loser.cancelled }
DELETE loser                                                 # libera la PK (meetup_id, guest_id)
UPDATE winner SET <valores>, guest_id = keep.id              # nunca has_arrived
# despues, el resto de los RSVPs de absorb:
UPDATE meetup_rsvps SET guest_id = keep.id WHERE guest_id = absorb.id
# 4. bans (uq_organization_bans_org_guest: en produccion desde 0016:94, en el modelo desde esta tarea)
si los dos: older, newer por banned_at; reason = f"{older.reason} | Merged ban: {newer.reason}"[:500]
            session.execute(delete(OrganizationBan).where(OrganizationBan.id == newer.id))   # Core
            session.flush()                                          # antes del UPDATE
            UPDATE organization_bans SET reason = :reason, guest_id = keep.id WHERE id = older.id   # Core
si solo absorb: UPDATE organization_bans SET guest_id = keep.id WHERE id = <ban de absorb>   # Core
# 5. historial y eventos
UPDATE guest_displayname_history SET guest_id = keep.id WHERE guest_id = absorb.id
UPDATE event_log SET guest_id = keep.id WHERE guest_id = absorb.id
# 6. borrar absorb (session.delete + flush) y devolver el resumen
```

- [ ] **Step 4: Implementar la ruta.** En orden: `lock_org(session, org_id)`; si `keep_id == payload.absorb_id`, 422 con texto accionable; `get_guest_in_org_or_404` para los dos (después del lock, así lee el estado que dejó una sincronización); `merge_guests`; un `MergeConflictError` es 409 `{"code": "merge_conflict", "field": exc.field}`; `EventLog(GUESTS_MERGED, org_id, actor_id, guest_id=keep.id, reason=...)` con `f"Merged guest '{absorb.displayname[:80]}' (id={absorb.id}) into this guest. From absorbed: {campos o 'nothing'}. RSVPs moved: {n}, combined: {m}. Ban: {ban}."[:500]` (el teléfono, si se tomó, como `mask_phone`); commit; `session.refresh(keep)`; log post-commit. En `link_guest_to_mazmo` (:497-506), el 409 pasa a `detail={"code": "mazmo_taken", "guest_id": str(existing.id)}`. Docstrings: el de link-mazmo ya no dice que la fusión no existe.

- [ ] **Step 5: Correr y ver que pasan**

Run: `uv run pytest tests/test_guest_merge.py tests/test_guests.py tests/test_sync.py tests/test_guest_org_isolation.py -v`
Expected: PASS.

- [ ] **Step 6: Verificar que la UNIQUE nueva del modelo no genera drift.** `test_upgraded_schema_matches_the_models` (`tests/test_migration_0027.py:581-590`) y los `test_schema_matches_models_after_*` de 0028 y 0029 comparan la base (armada con `create_all`, que ahora crea la UNIQUE, y que esas migraciones no tocan) contra el modelo; `test_alembic_autogenerate.py` usa el mismo `include_object`, que no filtra UNIQUE (`app/core/alembic_filters.py:19-31`).

Run: `uv run pytest tests/test_migration_0027.py tests/test_migration_0028.py tests/test_migration_0029.py tests/test_alembic_autogenerate.py -v`
Expected: PASS. Contra una base armada solo con migraciones, la autogeneración tampoco tiene que proponer crearla: se comprueba en la tarea A10, Step 2, con `uv run alembic check`.

- [ ] **Step 7: Commit**

```bash
git add app tests openapi.json
git commit -m "feat(guests): merge two guests of an org under the org lock; link-mazmo 409 names the owner"
```

- [ ] **Step 8: Aviso para la PR.** La descripción de la PR que lleve este commit a `main` (la de la tarea A10, Step 4, o una propia si esta tarea se mergea sola) dice: "Hasta que se despliegue la tarea B3 de Velvet, el Velvet de `main` muestra el mensaje genérico `failedLinkMazmo` para el 409 `mazmo_taken` de link-mazmo: `extractApiError` solo lee `detail` string (`velvet/src/api/errors.ts:83-85,103`) y el nuevo `detail` es un objeto. Vincular sigue frenado igual; solo se pierde el texto específico."

### Task A5: API tokens: modelo, formato, autenticación y `/api-tokens/verify`

**Files:**
- Modify: `app/models/models.py` (enums `ApiTokenStatus`, `ApiTokenPermission`; `EventType` suma `API_TOKEN_CREATED`, `API_TOKEN_ROLLED`, `API_TOKEN_UPDATED`, `API_TOKEN_DELETED`; tabla `OrgApiToken`; `EventLog` :721-760 suma `actor_token_id`, la FK y la relación)
- Create: `alembic/versions/0030_api_tokens.py`
- Create: `app/services/api_tokens.py`
- Modify: `app/core/deps.py` (dependencias nuevas y docstring del módulo)
- Create: `app/routers/api_tokens.py` (por ahora solo `verify`), `app/schemas/api_tokens.py`; Modify: `app/schemas/__init__.py`, `app/main.py:138-148`
- Create: `tests/test_api_token_auth.py`, `tests/test_migration_0030.py`
- Modify: `tests/conftest.py` (`make_api_token`), `tests/test_guest_org_integrity.py`

**Interfaces:**
- Produces:
  - `class ApiTokenStatus(StrEnum)`: `ACTIVE = "active"`, `DISABLED = "disabled"`, `DELETED = "deleted"`. `class ApiTokenPermission(StrEnum)`: `REGISTRATIONS_CREATE = "registrations:create"`.
  - `class OrgApiToken(SQLModel, table=True)`, `__tablename__ = "api_tokens"`. El modelo no se llama `ApiToken` porque el contrato reserva ese nombre para el schema de respuesta (`components.schemas.ApiToken` en Velvet). Campos: `id: uuid.UUID` (PK), `org_id: uuid.UUID` (FK `organizations.id`, index), `name: str` (max 100), `permissions: list[str]` (`sa_column=Column(ARRAY(String(64)), nullable=False)`), `expires_at: datetime | None`, `status: str` (max 16, default `active`), `secret_hash: str` (max 64), `prev_secret_hash: str | None` (max 64), `prev_expires_at: datetime | None`, `created_by_id: int` (FK `users.id`), `created_at: datetime`, `last_used_at: datetime | None`; timestamps `DateTime(timezone=True)`. Constraints: `uq_api_tokens_id_org_id (id, org_id)`, `uq_api_tokens_secret_hash`, `uq_api_tokens_prev_secret_hash` (los nulos no chocan). Sin relaciones ORM.
  - `EventLog.actor_token_id: uuid.UUID | None` y en `__table_args__` `ForeignKeyConstraint(["actor_token_id", "org_id"], ["api_tokens.id", "api_tokens.org_id"], name="fk_event_log_actor_token_org")`, sin `ondelete` (el borrado es lógico; `app/core/alembic_filters.py` no cambia). `EventLog.actor_token: Optional["OrgApiToken"]` con `primaryjoin="EventLog.actor_token_id == OrgApiToken.id"`, `foreign_keys="[EventLog.actor_token_id]"`, `viewonly=True` (si no, escribe `org_id` igual que `EventLog.org` y `test_mappers_configure_without_warnings` falla).
  - `app/services/api_tokens.py`:
    - `TOKEN_PREFIX = "vnt_"`, `BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"`.
    - `generate_secret() -> str`: `vnt_` + 40 caracteres de `secrets.choice(BASE62)` + `_checksum(body)`.
    - `_checksum(body: str) -> str`: base62 de `int.from_bytes(sha256(body.encode()).digest()[:4], "big")`, rellenado a la izquierda con `"0"` hasta 6 (62^6 > 2^32, así que siempre entra).
    - `is_well_formed(secret: str) -> bool`: prefijo, largo 50, alfabeto y checksum.
    - `hash_secret(secret: str) -> str`: `sha256(secret.encode()).hexdigest()` (el secreto es largo y aleatorio: no hace falta Argon2).
    - `find_valid_token(session: Session, secret: str, now: datetime) -> OrgApiToken | None`: `None` si no está bien formado; si no, busca `secret_hash == h`, y si no hay, `prev_secret_hash == h AND prev_expires_at > now`; además `status == active` y (`expires_at IS NULL OR expires_at > now`).
    - `touch_last_used(session: Session, token_id: uuid.UUID, now: datetime) -> None`: `UPDATE api_tokens SET last_used_at = :now WHERE id = :id AND (last_used_at IS NULL OR last_used_at < :now - interval '1 minute')` y commit.
    - `@dataclass(frozen=True) class TokenPrincipal`: `token_id: uuid.UUID`, `org_id: uuid.UUID`, `name: str`, `permissions: frozenset[str]`.
  - `app/core/deps.py`:
    - `api_token_scheme = HTTPBearer(auto_error=False, scheme_name="ApiToken")`.
    - `get_token_principal(credentials: HTTPAuthorizationCredentials | None = Depends(api_token_scheme), session: Session = Depends(get_session)) -> TokenPrincipal`: 401 `"Could not validate API token"` con `WWW-Authenticate: Bearer` si falta, no está bien formado, no existe, no está activo o venció; llama `touch_last_used`.
    - `require_token_permission(permission: ApiTokenPermission) -> Callable[[TokenPrincipal], TokenPrincipal]`: devuelve una dependencia que recibe `Depends(get_token_principal)` y responde 403 `f"This API token lacks the '{permission}' permission."` si no lo tiene.
  - `GET /api-tokens/verify` -> 200 `ApiTokenVerifyResponse(status: Literal["active"])`, con `get_token_principal` (cualquier token válido).
  - `tests/conftest.py`: `make_api_token(session, *, org: Organization, created_by: User, permissions: tuple[str, ...] = ("registrations:create",), status: str = "active", expires_at: datetime | None = None, name: str = "Test token") -> tuple[OrgApiToken, str]` (devuelve la fila y el secreto).

- [ ] **Step 1: Escribir los tests**
  - `tests/test_api_token_auth.py`:
    - `test_generated_secret_format`: `re.fullmatch(r"vnt_[0-9A-Za-z]{46}", s)`, `is_well_formed(s)`, y cambiar un carácter del cuerpo da `is_well_formed(...) is False`.
    - `test_hash_secret_is_sha256_hex`: `hash_secret(s) == hashlib.sha256(s.encode()).hexdigest()`.
    - `test_verify_with_active_token_returns_200`: `resp.json() == {"status": "active"}`.
    - `test_verify_rejects_bad_tokens_with_401`, parametrizado: sin header, `Bearer abc`, bien formado pero desconocido, `disabled`, `deleted`, `expires_at` en el pasado.
    - `test_verify_accepts_previous_secret_during_grace` y `test_verify_rejects_previous_secret_after_grace` (fila con `prev_secret_hash` y `prev_expires_at` en el futuro o en el pasado).
    - `test_verify_updates_last_used_at_at_most_once_per_minute`: la primera llamada pone `last_used_at`; una segunda enseguida no lo cambia; con `last_used_at` dos minutos atrás, lo actualiza.
    - `test_require_token_permission_returns_403_without_it`: la dependencia que devuelve `require_token_permission(ApiTokenPermission.REGISTRATIONS_CREATE)`, llamada con un `TokenPrincipal(permissions=frozenset())`, lanza `HTTPException` con `status_code == 403`.
    - `test_jwt_routes_reject_api_token` (Review Focus 5): con `Authorization: Bearer <secreto>`, `GET /organizations/{org.id}/guests/` y `GET /organizations/{org.id}/meetups/` dan 401.
  - `tests/test_guest_org_integrity.py`: `test_event_cannot_name_token_of_other_org` -> `fk_event_log_actor_token_org`.
  - `tests/test_migration_0030.py`: `test_upgrade_creates_api_tokens_and_actor_token_fk` (la tabla, sus tres UNIQUE y la FK por nombre en `pg_constraint`), `test_downgrade_drops_them`, `test_schema_matches_models_after_0030`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_api_token_auth.py tests/test_guest_org_integrity.py tests/test_migration_0030.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementar** el modelo, `0030_api_tokens.py` (crear `api_tokens` con las constraints con nombre; `add_column("event_log", actor_token_id uuid NULL)`; `create_foreign_key("fk_event_log_actor_token_org", "event_log", "api_tokens", ["actor_token_id", "org_id"], ["id", "org_id"])`; el downgrade borra FK, columna y tabla), el service, las dependencias, el schema y la ruta. `app/main.py` incluye `api_tokens.router` después de `public.router`.

- [ ] **Step 4: Correr y ver que pasan**

Run: `uv run pytest tests/test_api_token_auth.py tests/test_guest_org_integrity.py tests/test_migration_0030.py tests/test_migration_0027.py tests/test_alembic_autogenerate.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app alembic/versions/0030_api_tokens.py tests openapi.json
git commit -m "feat(api-tokens): org API tokens, vnt_ format, token auth dependency and verify"
```

### Task A6: Manejo de tokens por un ADMIN, auditoría y `actor_token` en eventos

**Files:**
- Modify: `app/routers/api_tokens.py`, `app/schemas/api_tokens.py`, `app/schemas/__init__.py`
- Create: `app/openapi_examples/api_tokens_examples.py`
- Modify: `app/schemas/events.py:75-97` (`EventLogPublic`, nuevo `EventActorTokenPublic`), `app/routers/events.py:148-189` (`_execute_paginated_query`)
- Create: `tests/test_api_tokens.py`
- Modify: `tests/conftest.py` (fixture `org_admin_headers`), `tests/test_events.py`

**Interfaces:**
- Consumes: `OrgApiToken`, `generate_secret`, `hash_secret`, `find_valid_token` (tarea A5).
- Produces:
  - Schemas (nombres del contrato): `ApiToken` (`id, name, permissions: list[ApiTokenPermission], status: ApiTokenStatus, expires_at, created_at, created_by_id, last_used_at, prev_expires_at`, todos sin default), `ApiTokenCreated(ApiToken)` + `secret: str`, `ApiTokenCreateRequest` (`name: str` 1-100 sin espacios en los bordes, `permissions: list[ApiTokenPermission]` con al menos uno y sin repetidos, `expires_at: datetime | None = None`, futuro si viene), `ApiTokenRollRequest` (`grace_seconds: int`, `ge=0`, `le=2592000`), `ApiTokenUpdateRequest` (`name`, `status: Literal["active", "disabled"]`, `expires_at`, parcial con `model_fields_set`).
  - Rutas con `get_org_admin`: `POST /organizations/{org_id}/api-tokens` (201 `ApiTokenCreated`), `GET /organizations/{org_id}/api-tokens` (`list[ApiToken]`, sin `deleted`, por `created_at` desc), `POST /organizations/{org_id}/api-tokens/{token_id:uuid}/roll` (200 `ApiTokenCreated`), `PATCH /organizations/{org_id}/api-tokens/{token_id:uuid}` (200 `ApiToken`), `DELETE /organizations/{org_id}/api-tokens/{token_id:uuid}` (204).
  - `_get_token_in_org_or_404(session, org_id, token_id) -> OrgApiToken`: busca por `id` y `org_id`, con `status != deleted`; 404 igual para otra org, inexistente o borrado.
  - `EventActorTokenPublic(BaseModel)`: `id: uuid.UUID`, `name: str`. `EventLogPublic.actor_token: EventActorTokenPublic | None` (sin default).
  - Fixture `org_admin_headers(client, session, staff_user, org)`: suma a `staff_user` como `OrgRole.ADMIN` de `org`.

- [ ] **Step 1: Escribir los tests** en `tests/test_api_tokens.py`:
  - `test_create_returns_secret_once`: 201, `secret` bien formado; `GET` lista el token sin las claves `secret`, `secret_hash` ni `prev_secret_hash`; ninguna columna de la fila es igual al secreto y `secret_hash == hash_secret(secret)`.
  - `test_create_requires_org_admin`: con `org_staff_headers`, 403; sin auth, 401.
  - `test_create_rejects_bad_input`, parametrizado, 422: `expires_at` en el pasado, `permissions: []`, `permissions: ["guests:read"]`, `name: ""`.
  - `test_roll_with_grace_keeps_both_secrets`: `grace_seconds=3600`; el viejo y el nuevo pasan `GET /api-tokens/verify`; `prev_expires_at` a una hora (tolerancia de 5 segundos); mismos `permissions`.
  - `test_roll_without_grace_kills_old_secret`: `grace_seconds=0`; el viejo da 401.
  - `test_roll_twice_during_grace_drops_oldest`: S1, S2, S3; S1 da 401, S2 y S3 dan 200.
  - `test_patch_disable_and_enable`: `disabled` hace que `verify` dé 401; `active` lo vuelve a 200; `{"status": "deleted"}` da 422.
  - `test_delete_is_logical`: 204; no aparece en la lista; `verify` da 401; la fila sigue con `status == "deleted"`; `PATCH`, `roll` y `DELETE` sobre él dan 404.
  - `test_token_of_other_org_returns_404`: un ADMIN de `org` pide `roll`, `PATCH` y `DELETE` de un token de otra org con `org_id` propio: 404.
  - `test_api_token_cannot_manage_tokens` (Review Focus 5): `POST /organizations/{org.id}/api-tokens` con `Bearer <secreto>` da 401.
  - `test_token_actions_write_events`: crear, rotar, actualizar y borrar dejan `API_TOKEN_CREATED`, `API_TOKEN_ROLLED`, `API_TOKEN_UPDATED`, `API_TOKEN_DELETED` con `org_id`, `actor_id` del ADMIN, el `id` del token en `reason`, y ningún secreto en `reason`.
  - En `tests/test_events.py`: `test_event_list_shows_actor_token`: un `EventLog` con `actor_token_id` sale con `actor_token == {"id": str(token.id), "name": token.name}` y `actor is None`; uno sin token sale con `actor_token is None`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_api_tokens.py tests/test_events.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementar.** Crear: `OrgApiToken(org_id, name, permissions, expires_at, status=active, secret_hash=hash_secret(secret), created_by_id=admin.id)` y su evento en un commit. Rotar: `prev_secret_hash = secret_hash` y `prev_expires_at = now + grace` si `grace_seconds > 0`; si es 0, los dos en `None`; secreto nuevo; evento. Rotar otra vez pisa `prev_*` (el más viejo deja de valer). PATCH: solo los campos enviados; evento con los nombres de campos cambiados. DELETE: `status = deleted`, `prev_secret_hash = None`; evento. Cada `reason`: `f"API token '{name[:100]}' (id={id}) ..."`. `_execute_paginated_query` suma `selectinload(EventLog.actor_token)` y `actor_token=EventActorTokenPublic(id=..., name=...) if event.actor_token else None`. Ejemplos de OpenAPI con `merge_error_responses`.

- [ ] **Step 4: Correr y ver que pasan**

Run: `uv run pytest tests/test_api_tokens.py tests/test_api_token_auth.py tests/test_events.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app tests openapi.json
git commit -m "feat(api-tokens): admin create, roll with grace, update, logical delete, audited"
```

### Task A7: Endpoint público con `id` y `accepts_registrations`

**Files:**
- Create: `app/services/registrations.py` (por ahora, la regla del próximo alter abierto)
- Modify: `app/services/public_alters.py:10-23`, `app/schemas/public.py:8-16`, `app/routers/public.py:61-68`, `app/openapi_examples/public_examples.py`
- Modify: `tests/test_public_alters.py`

**Interfaces:**
- Produces:
  - `next_open_meetup_id(session: Session, org_id: uuid.UUID, now: datetime) -> uuid.UUID | None`: `select(Meetup.id).where(Meetup.org_id == org_id, Meetup.date > now, Meetup.is_finalized == False).order_by(Meetup.date, Meetup.id).limit(1)`. Es la única definición de "próximo alter abierto"; la usan esta tarea y la 8.
  - `list_public_alters(session: Session, org: Organization, now: datetime) -> list[PublicAlter]`.
  - `PublicAlter.id: uuid.UUID`, `PublicAlter.accepts_registrations: bool` (sin default).

- [ ] **Step 1: Escribir los tests** en `tests/test_public_alters.py`:
  - `test_public_alters_include_id`: cada alter trae `id == str(meetup.id)`.
  - `test_only_next_open_alter_accepts_registrations`: uno pasado, uno futuro finalizado, uno en 3 días y otro en 5; solo el de 3 días tiene `accepts_registrations is True`.
  - `test_started_alter_does_not_accept_registrations`: un alter que empezó hace una hora y no se finalizó, y otro en una semana; acepta el de la semana.
  - `test_same_date_tie_goes_to_lowest_id`: dos alters con la misma fecha futura y ids fijados (`uuid.UUID(int=1)` y `uuid.UUID(int=2)`); acepta el de `int=1`.
  - `test_no_open_alter_means_none_accepts`: solo alters pasados; todos `False`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_public_alters.py -v`
Expected: FAIL (`KeyError: 'id'`).

- [ ] **Step 3: Implementar.** `list_public_alters` llama una vez a `next_open_meetup_id` y marca `accepts_registrations = meetup.id == open_id`. El router pasa `datetime.now(UTC)`. El docstring dice que el campo puede tener hasta `max-age` de atraso y que el 409 `registration_closed` lo cubre.

- [ ] **Step 4: Correr y ver que pasan**

Run: `uv run pytest tests/test_public_alters.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app tests openapi.json
git commit -m "feat(public): alter id and accepts_registrations for the next open alter"
```

### Task A8: Crear solicitudes con el token, y vencerlas al finalizar

**Files:**
- Modify: `app/models/models.py` (`RegistrationStatus`, tabla `RegistrationRequest`, `EventType` suma `REGISTRATION_REQUESTED`, `REGISTRATION_APPROVED`, `REGISTRATION_REJECTED`)
- Create: `alembic/versions/0031_registration_requests.py`
- Modify: `app/services/registrations.py`, `app/services/guest_merge.py` (paso 5 del algoritmo)
- Create: `app/routers/integrations.py`, `app/schemas/registrations.py`, `app/openapi_examples/registrations_examples.py`; Modify: `app/schemas/__init__.py`, `app/main.py`
- Modify: `app/routers/meetups.py:1368-1417` (`finalize_meetup`), `:1423-1470` (docstring de `unfinalize_meetup`)
- Create: `tests/test_registrations_create.py`, `tests/test_migration_0031.py`
- Modify: `tests/test_guest_merge.py`, `tests/test_guest_org_integrity.py`, `tests/conftest.py` (`make_registration_request`)

**Interfaces:**
- Consumes: `require_token_permission`, `TokenPrincipal`, `make_api_token` (tarea A5), `normalize_phone` (tarea A3), `next_open_meetup_id` (tarea A7).
- Produces:
  - `class RegistrationStatus(StrEnum)`: `PENDING = "pending"`, `APPROVED = "approved"`, `REJECTED = "rejected"`, `EXPIRED = "expired"`.
  - `class RegistrationRequest(SQLModel, table=True)`, `__tablename__ = "registration_requests"`: `id: uuid.UUID` (PK), `org_id: uuid.UUID` (FK `organizations.id`), `meetup_id: uuid.UUID`, `phone: str` (max 16), `alias: str` (max 64), `referred_by: str | None` (max 200), `accepted_rules_at: datetime`, `confirmed_adult_at: datetime`, `status: str` (max 16, default `pending`), `guest_id: uuid.UUID | None`, `decided_by_id: int | None` (FK `users.id`), `decided_at: datetime | None`, `created_at: datetime`, `created_via_token_id: uuid.UUID`. Constraints: `uq_registration_requests_meetup_phone (meetup_id, phone)`, `fk_registration_requests_meetup_org (meetup_id, org_id) -> meetups (id, org_id) ON DELETE CASCADE`, `fk_registration_requests_guest_org (guest_id, org_id) -> guests (id, org_id)`, `fk_registration_requests_token_org (created_via_token_id, org_id) -> api_tokens (id, org_id)`, índice `ix_registration_requests_org_phone (org_id, phone)` (para las señales). Sin relaciones ORM.
  - `class RegistrationClosedError(Exception)`.
  - `create_registration_request(session: Session, *, principal: TokenPrincipal, meetup_id: uuid.UUID, phone: str, alias: str, referred_by: str | None, now: datetime) -> bool`: `True` si creó la fila, `False` si ya existía. Lanza `RegistrationClosedError`. No hace commit.
  - `expire_pending_requests(session: Session, meetup_id: uuid.UUID, now: datetime) -> int`.
  - `RegistrationCreateRequest(BaseModel)`: `meetup_id: uuid.UUID`, `alias: str` (1-64 después de `strip`), `phone: str` (max 32), `referred_by: str | None = None` (max 200, vacío pasa a `None`), `accepted_rules: Literal[True]`, `confirmed_adult: Literal[True]`.
  - `POST /integrations/registrations` -> 202 sin cuerpo (`response_class=Response`). 409 `{"detail": "registration_closed"}`. 422 `{"detail": "invalid_phone"}`. Auth: `require_token_permission(ApiTokenPermission.REGISTRATIONS_CREATE)`.
  - `make_registration_request(session, *, meetup: Meetup, token: OrgApiToken, phone: str, alias: str = "Alias", status: str = "pending", created_at: datetime | None = None) -> RegistrationRequest`.

- [ ] **Step 1: Escribir los tests** en `tests/test_registrations_create.py`. Fixture: `org`, un ADMIN, un token de `org` con el permiso, y `next_alter` en 3 días:
  - `test_create_returns_202_without_body`: `resp.status_code == 202` y `resp.content == b""`.
  - `test_create_stores_normalized_request`: fila con `phone == "+5491144445555"` (enviado como `"011 15 4444-5555"`), el alias sin espacios en los bordes, `referred_by`, `status == "pending"`, `org_id == org.id`, `created_via_token_id == token.id`, `accepted_rules_at` y `confirmed_adult_at` no nulos e iguales a `created_at`.
  - `test_create_duplicate_phone_other_format_keeps_one_row` (Review Focus 3): mismo número como `"+54 9 11 4444-5555"`; 202 las dos veces, una fila, un solo `REGISTRATION_REQUESTED`.
  - `test_create_for_banned_number_is_stored_and_answers_202` y `test_create_for_already_rsvped_number_is_stored_and_answers_202`: guest de la org con ese teléfono, baneado o con RSVP activo; 202 y la fila existe.
  - `test_create_closed_returns_409`, parametrizado por el `meetup_id` enviado: un alter más lejano que `next_alter`, uno finalizado, uno que ya empezó, un uuid inexistente, el próximo alter de otra org. Siempre 409 con `resp.json() == {"detail": "registration_closed"}` y ninguna fila nueva.
  - `test_create_invalid_phone_returns_422`: `{"detail": "invalid_phone"}`.
  - `test_create_rejects_missing_consent`, parametrizado: `accepted_rules: false`, `confirmed_adult: false`, `alias` de 65 caracteres, `alias: "   "`, `referred_by` de 201; 422 y ninguna fila.
  - `test_create_auth`: sin header 401; token sin el permiso (`permissions=()`) 403; headers JWT de staff 401.
  - `test_create_writes_event_with_token_as_actor`: `REGISTRATION_REQUESTED` con `actor_token_id == token.id`, `actor_id is None`, `meetup_id`, `org_id`, y ni el teléfono ni sus últimos 8 dígitos en `reason`.
  - `test_create_reads_meetup_for_share` y `test_finalize_locks_meetup_for_update`: un listener `before_cursor_execute` sobre `session.connection()` guarda el SQL; la consulta del meetup del alta contiene `FOR SHARE`, y la de `finalize` contiene `FOR UPDATE`.
  - `test_finalize_expires_pending_requests`: una pendiente y una aprobada; `PATCH .../finalize` deja la pendiente en `expired` con `decided_at` y no toca la aprobada.
  - `test_unfinalize_does_not_revive_expired_requests`.
  - En `tests/test_guest_merge.py`: `test_merge_moves_registration_requests_to_keep`: una solicitud aprobada con `guest_id = absorb.id` queda con `guest_id = keep.id` y la fusión no falla por la FK.
  - En `tests/test_guest_org_integrity.py`: `test_request_cannot_point_to_meetup_of_other_org` (`fk_registration_requests_meetup_org`) y `test_request_cannot_point_to_guest_of_other_org` (`fk_registration_requests_guest_org`).
  - `tests/test_migration_0031.py`: `test_upgrade_creates_registration_requests` (constraints por nombre), `test_downgrade_drops_it`, `test_schema_matches_models_after_0031`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_registrations_create.py tests/test_guest_merge.py tests/test_guest_org_integrity.py tests/test_migration_0031.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementar el modelo y `0031_registration_requests.py`** según Interfaces (el downgrade borra la tabla).

- [ ] **Step 4: Implementar `create_registration_request`.** Lee el meetup con `select(Meetup).where(Meetup.id == meetup_id, Meetup.org_id == principal.org_id).with_for_update(read=True)` (`FOR SHARE`); si no hay fila, o `meetup.id != next_open_meetup_id(session, principal.org_id, now)` (calculado después del lock), `RegistrationClosedError`. Inserta con `pg_insert(RegistrationRequest).values(...).on_conflict_do_nothing(index_elements=["meetup_id", "phone"]).returning(RegistrationRequest.id)`; si devolvió fila, agrega `EventLog(REGISTRATION_REQUESTED, org_id, actor_token_id=principal.token_id, meetup_id, reason=f"Registration request {id}")`. La ruta: `normalize_phone` (422 `invalid_phone`), el service, `RegistrationClosedError` es 409 `registration_closed`, commit, `Response(status_code=202)`. El log de la ruta no lleva el cuerpo; el teléfono, solo con `mask_phone`.

- [ ] **Step 5: Vencer al finalizar.** `finalize_meetup` lee el meetup con `select(Meetup).where(Meetup.id == meetup_id, Meetup.org_id == org_id).with_for_update().execution_options(populate_existing=True)` (404 igual que `_get_meetup_or_404_in_org`), y antes del commit llama `expire_pending_requests(session, meetup_id, now)` (`UPDATE ... SET status = 'expired', decided_at = :now WHERE meetup_id = :id AND status = 'pending'`). El docstring de `unfinalize_meetup` dice que las vencidas no vuelven a `pending`. En `merge_guests`, entre los pasos 5 y 6: `UPDATE registration_requests SET guest_id = keep.id WHERE guest_id = absorb.id`.

- [ ] **Step 6: Correr y ver que pasan**

Run: `uv run pytest tests/test_registrations_create.py tests/test_guest_merge.py tests/test_guest_org_integrity.py tests/test_migration_0031.py tests/test_migration_0027.py tests/test_meetups.py -v`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add app alembic/versions/0031_registration_requests.py tests openapi.json
git commit -m "feat(registrations): token-only request creation for the next open alter, expired on finalize"
```

### Task A9: Listar, aprobar y rechazar solicitudes; `pending_requests_count`

**Files:**
- Modify: `app/services/registrations.py`, `app/schemas/registrations.py`, `app/schemas/meetups.py:26-47` (`MeetupPublic`), `app/schemas/__init__.py`
- Create: `app/routers/registration_requests.py`; Modify: `app/main.py`, `app/openapi_examples/registrations_examples.py`, `app/openapi_examples/meetups_examples.py`
- Modify: `app/routers/meetups.py`: las 7 rutas con `response_model=MeetupPublic` (`create_meetup` :216, `get_meetup` :327, `enable_payment_requirement` :1157, `update_meetup_location` :1246, `disable_payment_requirement` :1310, `finalize_meetup` :1370, `unfinalize_meetup` :1425) y la lista, `list_meetups` (`response_model=MeetupListResponse` :303, arma cada `MeetupPublic` en :318)
- Create: `tests/test_registration_requests.py`
- Modify: `tests/test_meetups.py`

**Interfaces:**
- Consumes: `lock_org` (tarea A2), `RegistrationRequest`, `RegistrationStatus`, `make_registration_request` (tarea A8), `RsvpSource` (tarea A1).
- Produces:
  - `@dataclass(frozen=True) class RegistrationSignals`: `guest_id: uuid.UUID | None`, `guest_banned: bool`, `already_rsvped: bool`, `previous_requests: int`, `previous_rejected: int`.
  - `signals_for(session: Session, request: RegistrationRequest) -> RegistrationSignals`: `guest_id` del guest de la org con ese `phone`; `guest_banned` si tiene `OrganizationBan` en la org; `already_rsvped` si tiene RSVP no cancelado en `request.meetup_id`; `previous_requests` y `previous_rejected`: solicitudes de la misma org y teléfono con `created_at < request.created_at` (todas, y las `rejected`).
  - `list_requests(session: Session, org_id: uuid.UUID, meetup_id: uuid.UUID, status: RegistrationStatus | None) -> list[tuple[RegistrationRequest, RegistrationSignals]]`: de la más nueva a la más vieja (`created_at desc, id desc`).
  - Errores del service: `RequestNotFoundError`, `AlreadyDecidedError`, `MeetupFinalizedError`, `GuestBannedError`.
  - `approve_request(session: Session, *, org_id: uuid.UUID, meetup_id: uuid.UUID, request_id: uuid.UUID, actor_id: int, now: datetime) -> RegistrationRequest` (hace commit, toma `lock_org`).
  - `reject_request(session: Session, *, org_id: uuid.UUID, meetup_id: uuid.UUID, request_id: uuid.UUID, actor_id: int, now: datetime) -> RegistrationRequest` (hace commit).
  - `pending_requests_counts(session: Session, meetup_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]` (un `GROUP BY`; los que faltan valen 0).
  - `RegistrationSignalsPublic`, `RegistrationRequestOut` (`id, alias, phone, referred_by, status: RegistrationStatus, created_at, decided_at, decided_by_id, guest_id, signals: RegistrationSignalsPublic`, sin defaults).
  - Rutas con `get_org_member`, prefijo `/organizations/{org_id}/meetups/{meetup_id:uuid}/registration-requests`: `GET ""` con `status: RegistrationStatus | None = None` -> `list[RegistrationRequestOut]` (404 si el meetup no es de la org); `POST /{request_id:uuid}/approve` -> 200; `POST /{request_id:uuid}/reject` -> 200. Errores: 404 (texto igual exista o no en otra org o meetup), 409 `{"detail": "already_decided" | "meetup_finalized" | "guest_banned"}`.
  - `MeetupPublic.pending_requests_count: int` (sin default) en toda respuesta `MeetupPublic`, armada por `_meetup_public(session: Session, meetup: Meetup) -> MeetupPublic` en `app/routers/meetups.py`; `list_meetups` usa `pending_requests_counts` una vez para todos.

- [ ] **Step 1: Escribir los tests** en `tests/test_registration_requests.py` (`org_staff_headers`, token y meetup abierto de `org`):
  - `test_list_returns_signals_for_new_number`: `signals == {"guest_id": None, "guest_banned": False, "already_rsvped": False, "previous_requests": 0, "previous_rejected": 0}`.
  - `test_list_signals_known_banned_rsvped_number`: guest con ese teléfono, baneado y con RSVP activo al meetup; `guest_id == str(guest.id)`, `guest_banned is True`, `already_rsvped is True`. Con el RSVP cancelado, `already_rsvped is False`.
  - `test_list_counts_previous_requests`: el mismo número pidió en dos alters anteriores (uno `rejected`); `previous_requests == 2`, `previous_rejected == 1`.
  - `test_list_filters_by_status_and_orders_newest_first`: sin `status` trae todas en orden `created_at` descendente; `?status=pending` solo las pendientes.
  - `test_list_returns_404_for_meetup_of_other_org` y `test_routes_return_401_without_auth` (las tres rutas).
  - `test_approve_creates_guest_and_web_rsvp`: guest nuevo con `displayname == alias`, `phone`, `org_id`; una fila `MANUAL_EDIT` de historial y un `GUEST_CREATED`, con `actor_id` del staff; RSVP con `source == "WEB"`, `rsvp_time == request.created_at`, `cancelled_rsvp is False`; la solicitud queda `approved` con `guest_id`, `decided_by_id`, `decided_at`; un `REGISTRATION_APPROVED` sin el teléfono en `reason`; la respuesta trae las señales recalculadas (`already_rsvped is True`).
  - `test_approve_reuses_guest_with_that_phone`: no crea guest; el RSVP es de ese guest.
  - `test_approve_reactivates_cancelled_rsvp_as_web`: RSVP `MAZMO` cancelado con `has_paid=True`; queda `source == "WEB"`, `cancelled_rsvp is False`, `has_paid is True`, `has_arrived` igual.
  - `test_approve_leaves_active_rsvp_untouched`: RSVP `MAZMO` activo; queda `MAZMO`, misma `rsvp_time`; la solicitud queda `approved`.
  - `test_approve_banned_guest_returns_409`: `{"detail": "guest_banned"}`; la solicitud sigue `pending`; no hay RSVP nuevo.
  - `test_approve_on_finalized_meetup_returns_409`: con el meetup marcado finalizado en la base y la solicitud todavía `pending`, `{"detail": "meetup_finalized"}`.
  - `test_decide_twice_returns_409`: aprobar dos veces, o rechazar una aprobada: la segunda da `{"detail": "already_decided"}`.
  - `test_approve_with_wrong_meetup_or_org_returns_404`: la solicitud de `m1` pedida bajo `m2` de la misma org; y un STAFF de otra org con su `org_id`: 404, y no se crea ningún guest.
  - `test_reject_only_changes_status`: `rejected`, `decided_by_id`, `decided_at`, un `REGISTRATION_REJECTED`; ningún guest ni RSVP.
  - `test_two_approvals_same_phone_create_one_guest` (Review Focus 4): dos solicitudes con el mismo teléfono en dos meetups abiertos de la org (insertadas con `make_registration_request`); aprobar las dos deja un guest con ese teléfono y dos RSVPs `WEB`.
  - `test_approve_waits_for_org_lock`: con el patrón de `test_merge_waits_for_org_lock`, `client.post(".../registration-requests/{req.id}/approve", headers=org_staff_headers)` lanza `OperationalError` mientras otra conexión tiene `pg_advisory_xact_lock(org_lock_key(org.id))`; después del bloque, la solicitud sigue `pending` y no hay guest con ese teléfono.
  - En `tests/test_meetups.py`: `test_meetup_detail_and_list_include_pending_requests_count` (2 pendientes y 1 rechazada: `2` en `GET` del detalle y en la lista; `0` en otro meetup) y `test_finalize_response_has_zero_pending_after_expiring`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `uv run pytest tests/test_registration_requests.py tests/test_meetups.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementar `approve_request`.** El orden evita un 500 contra `uq_guests_org_phone` y que dos STAFF decidan la misma solicitud. Con el lock tomado, primero todas las lecturas y los errores; después las escrituras, que empiezan por el `UPDATE` con guarda. Ningún camino llama `session.rollback()`: en tests cerraría la transacción del fixture (`tests/conftest.py:161-175`), y no hace falta, porque cada error sale antes de la primera escritura. La ruta no hace commit cuando hay error; la transacción termina al cerrar la sesión y suelta los dos locks.

```python
lock_org(session, org_id)
# 1. lecturas, sin escribir nada
req = select(RegistrationRequest).where(id == request_id, org_id == org_id, meetup_id == meetup_id).first()
if req is None: raise RequestNotFoundError
if req.status != 'pending': raise AlreadyDecidedError
meetup = select(Meetup).where(Meetup.id == meetup_id).with_for_update(read=True).one()   # FOR SHARE, frente a finalize
if meetup.is_finalized: raise MeetupFinalizedError
guest = guest de la org con phone == req.phone                     # o None
if guest is not None and tiene OrganizationBan en la org: raise GuestBannedError
rsvp = RSVP de (meetup_id, guest.id) si guest existe, si no None
# 2. escrituras: la primera es la guarda
updated = UPDATE registration_requests SET status='approved', decided_by_id=:actor, decided_at=:now
          WHERE id=:id AND status='pending'
if updated.rowcount == 0: raise AlreadyDecidedError                 # sin rollback: todavia no se escribio nada
if guest is None:
    guest = Guest(org_id, displayname=req.alias, phone=req.phone); history MANUAL_EDIT + GUEST_CREATED; flush
if rsvp is None: insertar MeetupRsvp(source=WEB, rsvp_time=req.created_at, org_id, cancelled_rsvp=False)
elif rsvp.cancelled_rsvp: UPDATE SET source='WEB', cancelled_rsvp=false     # sin tocar check-in ni pago
# si esta activo, no se toca
req.guest_id = guest.id; EventLog(REGISTRATION_APPROVED, org_id, actor_id, guest_id, meetup_id, reason=f"Registration request {req.id} approved")
session.commit()
```

  La guarda del `UPDATE` sigue haciendo falta aunque se lea `req.status`: `reject_request` no toma `lock_org`, así que un rechazo puede entrar entre la lectura y la escritura. Con esto, `test_approve_banned_guest_returns_409` deja la solicitud `pending` (el error sale en las lecturas) y `test_decide_twice_returns_409` da `already_decided` en la segunda llamada (por la lectura de `req.status` o por la guarda).

  `reject_request`: busca igual (404), `req.status != 'pending'` es `AlreadyDecidedError`, después `UPDATE ... SET status='rejected', decided_by_id, decided_at WHERE id AND status='pending'` (0 filas: `AlreadyDecidedError`, sin rollback), evento `REGISTRATION_REJECTED`, commit. El router convierte cada error del service en su 404 o 409.

- [ ] **Step 4: Implementar `pending_requests_count`.** `_meetup_public` cuenta las pendientes de un meetup; las 7 rutas con `response_model=MeetupPublic` (lista en Files) devuelven `_meetup_public(session, meetup)` en lugar del ORM, y `list_meetups` (:318) arma cada `MeetupPublic` con el conteo de un solo `pending_requests_counts`. Un campo requerido obliga a todas: así Velvet puede escribir en su cache la respuesta de `finalize` o `location` sin perder el conteo. Los ejemplos de OpenAPI de meetups suman el campo.

- [ ] **Step 5: Correr y ver que pasan**

Run: `uv run pytest tests/test_registration_requests.py tests/test_registrations_create.py tests/test_meetups.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add app tests openapi.json
git commit -m "feat(registrations): staff list with signals, approve under org lock, reject, pending counts"
```

### Task A10: Suite completa, `openapi.json`, docs y Traps del `CLAUDE.md`

**Files:**
- Modify: `openapi.json` (generado; el repo lo versiona en la raíz)
- Modify: `CLAUDE.md` del backend (secciones de patrones y "Traps and practices")
- Modify: `scripts/seed_e2e.py` solo si `uv run pytest tests/test_seed_e2e.py` falla por los campos nuevos

- [ ] **Step 1: Regenerar y verificar todo**

Run: `PYTHONPATH=. uv run python scripts/generate_openapi.py && uv run ruff format --check && uv run ruff check && uv run basedpyright && uv run pytest -q`
Expected: todo verde. `git diff openapi.json` vacío (cada tarea ya lo commiteó), y el archivo tiene `RsvpSource`, `phone` en `GuestPublic`, `ApiToken`, `ApiTokenCreated`, `RegistrationRequestOut`, `pending_requests_count`, `accepts_registrations`, y el esquema de seguridad `ApiToken`.

- [ ] **Step 2: Probar la cadena de migraciones contra una base descartable** (trap de migraciones del `CLAUDE.md`): crear `alter_event_tracker_chain`, `env DATABASE_URL=<url a esa base> uv run alembic upgrade 0027`, sembrar un RSVP walk-in con SQL, `env DATABASE_URL=... uv run alembic upgrade head`, y `env DATABASE_URL=... uv run alembic downgrade 0027`.
Expected: el RSVP queda `WALKIN` después de subir y `is_walkin = true` después de bajar; sin errores. Antes de bajar, con la base en `head`: `env DATABASE_URL=... uv run alembic check` dice `No new upgrade operations detected.` (en particular, no propone crear `uq_organization_bans_org_guest`, que la tarea A4 sumó al modelo). Borrar la base al terminar.

- [ ] **Step 3: Docs en el `CLAUDE.md` del backend.** En "Patrones de routers": un teléfono se normaliza solo con `normalize_phone` (`app/services/phone.py`) y se loguea con `mask_phone`; toda escritura que puede chocar con una fusión o una sincronización (fusión, aprobación, cambio de teléfono, `_sync_rsvps`) empieza con `lock_org(session, org_id)` y hace un solo commit; las rutas de integraciones usan `require_token_permission(...)` y nunca `get_current_user`. En "Reglas importantes", la regla 2 suma que la sincronización solo cancela RSVPs `MAZMO` y pasa `WEB` a `MAZMO`, nunca `WALKIN`. En "Traps and practices", grupo "Migraciones", un bullet: "Los tests de una migración vieja (`test_migration_0027.py`) bajan primero las posteriores con `run_downgrades_after` (`tests/migration_helpers.py`): si no, su `downgrade()` corre sobre un esquema más nuevo (columnas que ya no existen, FKs que dependen de `uq_guests_id_org_id`). Cada migración nueva solo tiene que tener un `downgrade()` que funcione." Grupo "Tests", un bullet: "Un advisory lock de transacción en tests queda tomado hasta el final del test (el `commit` de la app no cierra la transacción del fixture). Para probar que una operación lo respeta, tomarlo desde una segunda conexión de `test_engine` y usar `SET LOCAL lock_timeout` con `session.begin_nested()`; las filas del test no son visibles desde esa conexión, así que los locks de fila se prueban mirando el SQL (`FOR SHARE`, `FOR UPDATE`)."

- [ ] **Step 4: Review y PR.** Correr `/code-review` sobre el diff de la rama (regla 10 del `CLAUDE.md` del backend), corregir los hallazgos reales, y abrir el PR contra `main`. El cuerpo dice que cada commit se puede desplegar solo, que Velvet sigue andando con `is_walkin` derivado, y lleva el aviso de `mazmo_taken` de la tarea A4, Step 8.

```bash
git add CLAUDE.md openapi.json scripts tests
git commit -m "docs: phone, org lock and token patterns; migration-test and lock traps"
git push -u origin feat/registro-sin-mazmo
gh pr create --base main --title "Sign-ups without mazmo: backend" --body "..."
```

---

## Notas para el integrador

1. **Checksum del token.** El contrato dice "base62 de los primeros bytes de SHA-256 de los 40". El plan fija 4 bytes, rellenados a 6 caracteres con `"0"` a la izquierda (tarea A5). Si Velvet o el Worker validan el formato, tienen que usar la misma regla, o solo el regex `vnt_[0-9A-Za-z]{46}`.
2. **Teléfonos argentinos sin el 9.** `+54 11 4444-5555` es un fijo válido para `phonenumbers` (tipo `FIXED_LINE`). El plan le antepone el 9 a todo número argentino y exige que dé `MOBILE` (tarea A3), así queda igual que `011 15 4444-5555`. Un fijo real queda guardado como si fuera móvil; para WhatsApp no cambia nada, pero es una decisión.
3. **`rsvp_time` del RSVP aprobado:** el plan usa `request.created_at` (cuándo pidió la persona), no la hora de la aprobación. Afecta la anticipación en las estadísticas (`lead_time_bucket`).
4. **Historial del guest creado al aprobar:** fila `MANUAL_EDIT` con el STAFF que aprobó, más `GUEST_CREATED` (`GuestDisplaynameSource`, `app/models/models.py:226-247`, no tiene una fuente "web"). Alternativa: sumar `WEB_REQUEST` a ese enum.
5. **Referencias de línea del spec que no coinciden:** `EventLogPublic` está en `app/schemas/events.py:75`, no en `:97`. El upsert con `RETURNING` que cita para `refresh_mazmo_guests` (`sync.py:404-421`) es el de `upsert_guest_displaynames`; `refresh_mazmo_guests` está en `app/services/sync.py:601-648`.
6. **Advisory lock y lock de fila juntos.** Aprobar toma el lock de la org y después lee el meetup con `FOR SHARE`; `finalize` toma `FOR UPDATE` sin el lock de la org. No hay ciclo (finalize no pide el lock de la org), pero si más adelante `finalize` toma el lock de la org, tiene que tomarlo antes del lock de fila.
7. **`registration_requests` sin `ON DELETE` hacia `guests`.** No hay ruta que borre guests salvo la fusión, que reasigna antes. Si aparece un borrado de guests, esa FK lo frena con un error.

---

## Parte B: velvet

Repo `velvet`, rama `feat/registro-sin-mazmo` desde `main`. Mergear despliega (Cloudflare Pages), así que el PR no se mergea hasta que el backend de la parte A esté en `main`. Implementa las secciones 1, 2, 3, 4 y 6 del spec en lo que toca a Velvet, con los nombres del bloque "Contrato entre repos".

### Decisiones de la parte B (lo que el spec deja abierto)

1. **Tipos desde el `openapi.json` de la rama del backend.** `npm run generate:api` lee el de `main` en GitHub (`package.json:20`), que no tiene nada nuevo hasta que se mergee la parte A. Durante el desarrollo se genera desde la rama local del backend (Tarea B1, paso 1); al final se corre `npm run generate:api` y no tiene que haber diff.
2. **Un solo lector de los 409 con guest.** `phone_taken` y el 409 de `link-mazmo` traen `detail.guest_id`. Un helper (`conflictGuestId`) lo lee de cualquier `detail` objeto, sin mirar el `code`, y los hooks lanzan `GuestConflictError` para que el diálogo ofrezca la fusión en vez de un toast.
3. **La fusión es una pantalla, no un diálogo:** ruta `/guests/:guestId/merge?with=<otroId>`. Así los 409 llevan directo a la comparación con un link. `:guestId` es el que queda (`keep`) y `with` el que se absorbe; un botón "Invertir" intercambia los dos. Sin `with`, la pantalla muestra un buscador de guests de la org.
4. **Solicitudes: se piden solo con la pestaña abierta.** El aviso y el badge leen `pending_requests_count` del meetup (que ya se refresca cada `DOOR_REFRESH_MS`); `GET .../registration-requests?status=pending` corre solo cuando la pestaña está activa. Así ninguna página existente hace un request nuevo.
5. **La pestaña va en la URL** (`?tab=requests`), para que el badge de la lista y de `FeaturedMeetup` abra el meetup directo en Solicitudes. La pestaña se ve si hay pendientes o si está activa.
6. **Las aprobadas de esta sesión quedan arriba de la pestaña** con su botón de WhatsApp, armadas con la respuesta de `approve` (estado local de la pestaña). Después, el botón vive en la ficha del RSVP (`GuestProfileSheet`) de todo guest con teléfono, sea cual sea el `source` del RSVP (un guest web fusionado con uno de mazmo queda con RSVP `MAZMO` y sigue teniendo teléfono).
7. **El texto de WhatsApp no se traduce:** va al invitado, en castellano, como constante en `src/features/meetups/lib/whatsapp.ts`, con un marcador visible (pregunta abierta 2 del spec).
8. **El secreto de un token vive solo en el diálogo que lo muestra.** Nunca entra al cache de React Query: las mutaciones invalidan la lista y al cerrar el diálogo se llama `mutation.reset()`.
9. **El badge de pendientes no va en `MeetupBadges`**, que también usa `MeetupHeader` (`MeetupHeader.tsx:70`), donde ya está el aviso. Es un componente aparte, `PendingRequestsBadge`, que usan `MeetupRow` y `FeaturedMeetup`.

### Review Focus (Velvet)

1. **Un STAFF aprueba una solicitud que otro STAFF ya decidió** (dos teléfonos en la puerta): 409 `already_decided`, toast "Otro miembro del staff ya decidió esta solicitud", la lista se refresca y no queda un botón de WhatsApp falso. Test: Tarea B5.
2. **Solicitud cuyo número es de un guest vanteado:** Aprobar está deshabilitado con la razón visible (`aria-describedby`), no se ofrece algo que el backend rechaza. Test: Tarea B5.
3. **El staff escribe un teléfono que ya es de otro guest:** el diálogo queda abierto, dice que el número es de otro guest y ofrece "Comparar y fusionar", sin perder lo escrito. Test: Tarea B2.
4. **Fusión de dos guests con cuentas de mazmo distintas o teléfonos distintos:** la pantalla lo muestra como conflicto y no deja confirmar; si el backend igual responde 409 `merge_conflict`, toast con el campo. Test: Tarea B3.
5. **Rotar un token que ya está en período de gracia:** el diálogo avisa que el secreto anterior deja de valer en el acto antes de confirmar. Test: Tarea B4.

### Comandos

Desde `velvet/` (con `direnv exec .` delante si no es un shell interactivo):

- `npm run check`: typecheck, prettier y eslint (incluye `max-lines` de 300 por `.tsx`).
- `npm run test:run -- <archivo>`: Vitest.
- `VELVET_SPEC=<archivo.cy.tsx> npm run test:ct`: Cypress de componentes.
- `VELVET_SPEC=<cypress/e2e/...cy.ts> npm run test:e2e`: Cypress E2E con stubs.
- `npm run build`.

Antes de cada commit: `npm run check` y los tests que nombra la tarea.

---

### Task B1: Tipos nuevos, factories y origen del RSVP

**Files:**
- Modify: `src/api/types.ts` (generado, decisión 1)
- Modify: `src/tests/factories/meetup.ts:8-41`, `src/tests/factories/guest.ts:19-31`
- Modify: `src/features/meetups/components/GuestIdentity.tsx:69-71`, `src/features/meetups/lib/guestListView.ts:86`
- Modify: `src/lib/i18n/messages/meetups.ts` (clave `webLabel`)
- Test: `src/features/meetups/lib/guestListView.test.ts:20-40,115-130`, `src/features/meetups/components/GuestIdentity.cy.tsx:40-60`, `src/features/meetups/components/WalkinDialog.cy.tsx:45`, `cypress/e2e/meetups/guest-list.cy.ts:45`, `cypress/e2e/meetups/walk-in.cy.ts:101,108,235`

**Interfaces:**
- Produces:
  - `type RsvpSource = components["schemas"]["RsvpPublic"]["source"]` (`"MAZMO" | "WALKIN" | "WEB"`), exportado desde `src/features/meetups/lib/guestListView.ts`.
  - `makeRsvp()` con `source: "MAZMO"` e `is_walkin: false`; `makeGuest()` con `phone: null`; `makeMeetup()` con `pending_requests_count: 0`.
  - Clave i18n `webLabel`: en `"Web"`, es `"Web"`.

- [ ] **Step 1: Generar los tipos desde la rama del backend**

Run: `git -C ../alter-tracker-backend show feat/registro-sin-mazmo:openapi.json > /tmp/openapi-registro.json && npx openapi-typescript /tmp/openapi-registro.json -o src/api/types.ts && npx prettier --write src/api/types.ts`
Expected: `npm run check` falla en las factories y en los fixtures que arman objetos completos (falta `source`, `phone`, `pending_requests_count`). Esa lista es parte de esta tarea.

- [ ] **Step 2: Completar factories y fixtures** con los defaults de Interfaces. El `mg()` de `guestListView.test.ts:20-40` arma el guest a mano: suma `phone: null` y `source: "MAZMO"`.

- [ ] **Step 3: Escribir los tests**
  - `guestListView.test.ts`, en el caso del filtro de walk-in (`:115-130`): las filas pasan a `{ source: "WALKIN", is_walkin: true }`, y se suma `mg(3, "Web", { source: "WEB" })`. Con `walkinOnly: true`, `viewGuestList(...).map(g => g.guest.displayname)` es `["Walkin in", "Walkin out"]`.
  - `guestListView.test.ts`, `walkinOnly reads source, not is_walkin`: una fila `{ source: "WALKIN", is_walkin: false }` pasa el filtro y una `{ source: "MAZMO", is_walkin: true }` no.
  - `GuestIdentity.cy.tsx`, `shows Web for an RSVP from the site`: `makeMeetupGuest({ rsvp: { source: "WEB" } })`; `cy.getBySel("guest-badges").should("have.text", "Web")`. El test existente de `:46` pasa a `source: "WALKIN"` y sigue esperando `Walk-in`.
  - `WalkinDialog.cy.tsx:45` y `walk-in.cy.ts:101,108,235`: `rsvp: { source: "WALKIN", is_walkin: true }`. `guest-list.cy.ts:45`: suma `source: "WALKIN"`.

- [ ] **Step 4: Correr y ver que fallan**

Run: `npm run test:run -- src/features/meetups/lib/guestListView.test.ts`
Expected: FAIL en `walkinOnly reads source, not is_walkin`.

- [ ] **Step 5: Implementar.** `matches()` filtra con `rsvp.source !== "WALKIN"`. `GuestIdentity` muestra `walkinLabel` si `rsvp.source === "WALKIN"` y un `<Badge variant="outline" data-cy="guest-badge-web">` con `webLabel` si es `"WEB"`. Nadie en `src/` lee `is_walkin` después de esta tarea (`grep -rn "is_walkin" src --include=*.tsx --include=*.ts | grep -v types.ts | grep -v factories` no devuelve código de la app).

- [ ] **Step 6: Verificar**

Run: `npm run check && npm run test:run && VELVET_SPEC=src/features/meetups/components/GuestIdentity.cy.tsx,src/features/meetups/components/WalkinDialog.cy.tsx npm run test:ct && VELVET_SPEC=cypress/e2e/meetups/guest-list.cy.ts,cypress/e2e/meetups/walk-in.cy.ts npm run test:e2e`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src cypress
git commit -m "feat(meetups): read the RSVP source and mark RSVPs from the site as Web"
```

### Task B2: Teléfono en la ficha del guest

**Files:**
- Create: `src/features/guests/lib/guestConflict.ts`, `src/features/guests/lib/guestConflict.test.ts`
- Create: `src/features/guests/components/GuestConflictNotice.tsx`, `src/features/guests/components/GuestConflictNotice.cy.tsx`
- Modify: `src/features/guests/lib/editGuestBody.ts`, `src/features/guests/lib/editGuestBody.test.ts`
- Modify: `src/features/guests/api/useEditGuest.ts`, `src/features/guests/components/EditGuestDialog.tsx`, `src/features/guests/components/EditGuestDialog.cy.tsx`
- Modify: `src/features/guests/components/ProfileIds.tsx` (fila de teléfono)
- Modify: `cypress/support/commands/api.ts:49-56,118-125` (`detail` objeto)
- Modify: `src/lib/i18n/messages/guests.ts`
- Test: `cypress/e2e/guests/edit-guest.cy.ts`

**Interfaces:**
- Produces:
  - `conflictGuestId(error: unknown): string | null`: `error.detail.guest_id` si `detail` es un objeto con `guest_id` string; si no, `null`.
  - `apiErrorCode(error: unknown): string | null`: `detail` si es string, o `detail.code` si es objeto con `code` string.
  - `class GuestConflictError extends Error { readonly guestId: string }` (en `guestConflict.ts`).
  - `editGuestBody(guest: Pick<GuestPublic, "displayname" | "instagram_username" | "phone">, form: { displayname: string; instagram: string; phone: string }): UpdateGuestRequest`.
  - `GuestConflictNotice({ guestId, otherGuestId, message }: { guestId: string; otherGuestId: string; message: string })`: alerta con el texto y un `Link` "Comparar y fusionar" a `/guests/${guestId}/merge?with=${otherGuestId}` (`data-cy="guest-conflict-merge"`).
  - `useEditGuest(guestId)`: en 409 con `conflictGuestId` lanza `GuestConflictError` y no muestra toast; en 422 con `detail === "invalid_phone"` lanza `Error(t("invalidPhone"))`.
  - `StubErrorOptions.detail?: string | Record<string, unknown>`.
  - Claves i18n: `phone` ("Phone" / "Teléfono"), `phoneOptional` ("Phone (optional)" / "Teléfono (opcional)"), `invalidPhone` ("Check the number: include the area code." / "Revisá el número: tiene que tener código de área."), `phoneTaken` ("This number already belongs to another guest of this organization." / "Ese número ya es de otro guest de esta organización."), `compareAndMerge` ("Compare and merge" / "Comparar y fusionar").

- [ ] **Step 1: Escribir los tests de lógica**
  - `guestConflict.test.ts`: `conflictGuestId({ detail: { code: "phone_taken", guest_id: "g-2" } })` es `"g-2"`; con `{ detail: "Cannot link..." }` es `null`; con `undefined` es `null`. `apiErrorCode({ detail: "invalid_phone" })` es `"invalid_phone"`; `apiErrorCode({ detail: { code: "merge_conflict", field: "phone" } })` es `"merge_conflict"`; con un error de Pydantic (`detail` array) es `null`.
  - `editGuestBody.test.ts`: `editGuestBody(guest con phone null, { ..., phone: " 11 5555-1234 " })` es `{ phone: "11 5555-1234" }`; con `guest.phone = "+5491155551234"` y `phone: ""` es `{ phone: null }`; con el mismo valor que tiene, el body no tiene la clave `phone`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm run test:run -- src/features/guests/lib`
Expected: FAIL (`guestConflict` no existe, `phone` no se envía).

- [ ] **Step 3: Implementar** `guestConflict.ts` y el campo `phone` de `editGuestBody` según Interfaces. Extender `stubApiError` para que `detail` objeto vaya tal cual en `body.detail`.

- [ ] **Step 4: Escribir los tests de componente**
  - `EditGuestDialog.cy.tsx`, `saves a new phone`: escribir `011 15 5555-1234` en `edit-guest-phone`, confirmar; `cy.wait("@edit").its("request.body").should("deep.equal", { phone: "011 15 5555-1234" })`.
  - `EditGuestDialog.cy.tsx`, `offers the merge when the phone is taken` (Review Focus 3): `stubApiError` 409 con `detail: { code: "phone_taken", guest_id: "g-2" }`; el diálogo sigue abierto, `edit-guest-phone` conserva el valor, `cy.getBySel("guest-conflict-notice").should("have.text", ...)` con `phoneTaken` + `compareAndMerge`, y `guest-conflict-merge` tiene `href` `/guests/g-1/merge?with=g-2`. `onClose` no se llamó y no hay toast de error.
  - `EditGuestDialog.cy.tsx`, `explains an invalid phone`: 422 con `detail: "invalid_phone"`; toast `"Check the number: include the area code."`.
  - `GuestConflictNotice.cy.tsx`: texto exacto, `href`, y `cy.checkA11yAA()`.

- [ ] **Step 5: Implementar** el campo en `EditGuestDialog` (`Input` `type="tel"`, `id="edit-guest-phone"`, `data-cy="edit-guest-phone"`, `autoComplete="off"`, valor inicial `guest.phone ?? ""`; el `Pick` de `Guest` suma `"phone"`). El diálogo guarda el `GuestConflictError` de `mutation.error` y renderiza `GuestConflictNotice` debajo de los campos (`data-cy="guest-conflict-notice"`). `ProfileIds` suma un `<div>` con `dt` `phone` y `dd data-cy="guest-profile-phone"` (el número E.164 tal cual, o `notSet`).

- [ ] **Step 6: Escribir el E2E** en `cypress/e2e/guests/edit-guest.cy.ts`: `edits the phone and shows it on the profile`: stub del PATCH que devuelve el guest con `phone: "+5491155551234"` y del GET posterior con ese teléfono; `guest-profile-phone` tiene ese texto.

- [ ] **Step 7: Verificar**

Run: `npm run check && npm run test:run -- src/features/guests && VELVET_SPEC=src/features/guests/components/EditGuestDialog.cy.tsx,src/features/guests/components/GuestConflictNotice.cy.tsx npm run test:ct && VELVET_SPEC=cypress/e2e/guests/edit-guest.cy.ts npm run test:e2e`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src cypress
git commit -m "feat(guests): edit a guest's phone, and point to the merge when it is taken"
```

### Task B3: Fusionar dos guests de la org

**Files:**
- Create: `src/features/guests/lib/mergePreview.ts`, `src/features/guests/lib/mergePreview.test.ts`
- Create: `src/features/guests/api/useMergeGuests.ts`
- Create: `src/features/guests/MergeGuestsPage.tsx`, `src/features/guests/MergeGuestsRoute.tsx`, `src/features/guests/MergeGuestsRoute.cy.tsx`
- Create: `src/features/guests/components/MergePicker.tsx`, `src/features/guests/components/MergeComparison.tsx`, `src/features/guests/components/MergeComparison.cy.tsx`
- Modify: `src/api/queryKeys.ts` y `src/api/queryKeys.test.ts` (`invalidateGuestsMerged`)
- Modify: `src/features/guests/lib/guestActions.ts`, `src/features/guests/components/GuestProfileActions.tsx`, `src/features/guests/GuestDetailPage.tsx:45-48`
- Modify: `src/features/guests/api/useMazmoLink.ts:62-93`, `src/features/guests/components/LinkMazmoDialog.tsx`, `src/features/guests/components/LinkMazmoDialog.cy.tsx`
- Modify: `src/features/guests/index.ts`, `src/app/App.tsx:52-53`, `src/lib/i18n/messages/guests.ts`
- Test: `cypress/e2e/guests/merge.cy.ts`

**Interfaces:**
- Consumes: `GuestConflictError`, `conflictGuestId`, `apiErrorCode`, `GuestConflictNotice` (Tarea B2).
- Produces:
  - `type MergeField = "mazmo" | "phone" | "instagram" | "displayname"`.
  - `mergePreview(keep: GuestPublic, absorb: GuestPublic): { result: Pick<GuestPublic, "displayname" | "mazmo_handle" | "phone" | "instagram_username">; conflicts: ("mazmo" | "phone")[] }`. Reglas del spec, sección 3: `displayname` de `keep`; mazmo y teléfono del que lo tenga, conflicto si los dos tienen uno distinto (mazmo se compara por `mazmo_user_id`); Instagram de `keep`, o de `absorb` si `keep` no tiene.
  - `invalidateGuestsMerged(queryClient, orgId, absorbId)`: `removeQueries` de `guestKey(orgId, absorbId)`, luego `invalidateAllGuestIdentities(queryClient, orgId)` e invalida `guestMeetupsOrgKey(orgId)`.
  - `useMergeGuests(keepId: string)`: `useMutation<GuestPublic, Error, string /* absorbId */>` sobre `POST /organizations/{org_id}/guests/{keep_id}/merge` con `{ absorb_id }`. 409 `merge_conflict`: `Error(t("mergeConflictMazmo"))` o `Error(t("mergeConflictPhone"))` según `detail.field`. `onSuccess`: `invalidateGuestsMerged`, toast `guestsMerged`.
  - Ruta `/guests/:guestId/merge` (para todos, como `/guests/:guestId`), `MergeGuestsRoute` keyed por `${guestId}:${with}`.
  - `GuestAction` suma `"merge"` (no es un `GuestDialogKind`: navega).
  - `useLinkMazmo(guestId)`: en 409 con `conflictGuestId` lanza `GuestConflictError` sin toast.
  - Claves i18n: `mergeGuest` ("Merge with another guest" / "Fusionar con otro guest"), `mergeTitle` ("Merge guests" / "Fusionar guests"), `mergeKeeps` ("Stays" / "Queda"), `mergeAbsorbed` ("Merged in and deleted" / "Se fusiona y se borra"), `mergeResult` ("Result" / "Resultado"), `mergeSwap` ("Swap" / "Invertir"), `mergeConfirm` ("Merge" / "Fusionar"), `merging` ("Merging…" / "Fusionando…"), `mergePickGuest` ("Search the guest to merge" / "Buscá el guest a fusionar"), `mergeConflictMazmo` ("Both guests have different Mazmo accounts. Unlink one first." / "Los dos tienen cuentas de mazmo distintas. Desvinculá una primero."), `mergeConflictPhone` ("Both guests have different phones. Edit one first." / "Los dos tienen teléfonos distintos. Editá uno primero."), `guestsMerged` ("Guests merged" / "Guests fusionados"), `mazmoTaken` ("This Mazmo account already belongs to another guest of this organization." / "Esa cuenta de mazmo ya es de otro guest de esta organización."), `mergeWarning` ("RSVPs, bans and history move to the guest that stays. This cannot be undone from Velvet." / "Los RSVPs, vanteos e historial pasan al guest que queda. No se puede deshacer desde Velvet.").

- [ ] **Step 1: Escribir los tests de lógica**
  - `mergePreview.test.ts`: `keep` sin mazmo y con teléfono, `absorb` con mazmo `@luna` y sin teléfono: `result` tiene `mazmo_handle: "luna"`, el teléfono de `keep`, y `conflicts` es `[]`. Los dos con `mazmo_user_id` distinto: `conflicts` es `["mazmo"]`. Los dos con el mismo teléfono: sin conflicto. Teléfonos distintos: `["phone"]`. `keep` sin Instagram toma el de `absorb`; con Instagram, queda el suyo.
  - `queryKeys.test.ts`, `invalidateGuestsMerged`: con `guestKey("A", "g2")` en cache, después de la llamada `queryClient.getQueryState(guestKey("A", "g2"))` es `undefined`, `allGuestsKey("A")` y `guestMeetupsOrgKey("A")` quedan inválidas, `allGuestsKey("B")` no.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm run test:run -- src/features/guests/lib/mergePreview.test.ts src/api/queryKeys.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** `mergePreview`, `invalidateGuestsMerged` y `useMergeGuests` según Interfaces.

- [ ] **Step 4: Escribir los tests de componente**
  - `MergeComparison.cy.tsx`, `shows both guests and the result side by side`: dos columnas (`merge-keep`, `merge-absorb`) y `merge-result` con nombre, mazmo, teléfono e Instagram, y el aviso `mergeWarning`. `cy.checkA11yAA()`. A 375 px las columnas se apilan.
  - `MergeComparison.cy.tsx`, `does not let a conflict be merged` (Review Focus 4): mazmo distintos; `merge-confirm` deshabilitado con `aria-describedby` apuntando a `merge-conflict` que dice `mergeConflictMazmo`.
  - `MergeGuestsRoute.cy.tsx`, `merges and opens the guest that stays`: montar en `/guests/g-1/merge?with=g-2` con `route: "/guests/:guestId/merge"`; stubs de los dos GET y del POST; confirmar; `cy.wait("@merge").its("request.body").should("deep.equal", { absorb_id: "g-2" })` y la ruta pasa a `/guests/g-1`.
  - `MergeGuestsRoute.cy.tsx`, `swaps which guest stays`: click en `merge-swap`; la ruta pasa a `/guests/g-2/merge?with=g-1`.
  - `MergeGuestsRoute.cy.tsx`, `picks the other guest by search`: sin `with`, stub de `GET /organizations/{org_id}/guests/`; el guest actual no aparece en `merge-picker`; buscar `perez` y elegir; la ruta pasa a `?with=g-perez`.
  - `MergeGuestsRoute.cy.tsx`, `shows the backend conflict`: POST 409 `{ code: "merge_conflict", field: "phone" }`; toast `mergeConflictPhone`, la ruta no cambia.
  - `LinkMazmoDialog.cy.tsx`, `offers the merge when the account is taken`: PATCH 409 con `detail: { code: "mazmo_taken", guest_id: "g-2" }`; `guest-conflict-notice` con `mazmoTaken` y link a `/guests/g-1/merge?with=g-2`.

- [ ] **Step 5: Implementar.** `MergeGuestsPage` lee `guestId` y `with` (`useSearchParams`), carga los dos con `useGuest`, y compone `MergePicker` (reusa `useAllGuests` y `useGuestSearch`, sin el guest actual, una lista de botones `merge-candidate-<id>`) o `MergeComparison` (presentacional: recibe los dos guests, `preview`, `isPending`, `onSwap`, `onConfirm`). Un guest de otra org o inexistente usa `GuestProfileUnavailable`. Igual que `GuestDetailPage:30-41`, si cambia la org activa vuelve a `/guests`. `GuestProfileActions` suma el botón `guest-profile-merge` (`mergeGuest`); `GuestDetailPage` navega a `/guests/${guest.id}/merge` para `"merge"`. `LinkMazmoDialog` muestra `GuestConflictNotice` con `mazmoTaken` igual que `EditGuestDialog`.

- [ ] **Step 6: Escribir el E2E** `cypress/e2e/guests/merge.cy.ts`: desde el perfil de un guest web (con teléfono, sin mazmo), `guest-profile-merge`, buscar el guest de mazmo, ver el resultado con los dos datos, fusionar, y terminar en el perfil del que queda con el handle de mazmo y el teléfono. Una corrida a 375 px.

- [ ] **Step 7: Verificar**

Run: `npm run check && npm run test:run && VELVET_SPEC=src/features/guests/MergeGuestsRoute.cy.tsx,src/features/guests/components/MergeComparison.cy.tsx,src/features/guests/components/LinkMazmoDialog.cy.tsx,src/features/guests/components/GuestProfileActions.cy.tsx npm run test:ct && VELVET_SPEC=cypress/e2e/guests/merge.cy.ts,cypress/e2e/guests/mazmo-link.cy.ts npm run test:e2e`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src cypress
git commit -m "feat(guests): merge two guests of the org from a side-by-side comparison"
```

### Task B4: API tokens en la página de la org

**Files:**
- Create: `src/features/organizations/api/useApiTokens.ts` (query y mutaciones)
- Create: `src/features/organizations/lib/apiTokens.ts`, `src/features/organizations/lib/apiTokens.test.ts`
- Create: `src/features/organizations/components/ApiTokensSection.tsx`, `ApiTokenRow.tsx`, `CreateApiTokenDialog.tsx`, `RollApiTokenDialog.tsx`, `DeleteApiTokenDialog.tsx`, `ApiTokenSecretDialog.tsx`, cada uno con su `.cy.tsx`
- Create: `src/tests/factories/apiTokens.ts` (y export en `src/tests/factories/index.ts`)
- Modify: `src/api/queryKeys.ts` (`apiTokensKey`), `src/features/organizations/OrganizationDetailPage.tsx:36`, `src/lib/i18n/messages/organizations.ts`
- Modify: `cypress/support/routes/organizations.ts:69-75` (`stubApiTokens`, sumado a `stubOrganizationDetail`)
- Test: `cypress/e2e/organizations/api-tokens.cy.ts`

**Interfaces:**
- Produces:
  - `apiTokensKey(orgId: string)` -> `["api-tokens", orgId]`.
  - `makeApiToken(overrides?: Partial<Schema<"ApiToken">>)`, `makeApiTokenCreated(overrides?: Partial<Schema<"ApiTokenCreated">>)` con `secret: "vnt_" + "a".repeat(46)`.
  - `useApiTokens(orgId)`; `useCreateApiToken(orgId)` (body `{ name, permissions, expires_at }`, devuelve `ApiTokenCreated`); `useRollApiToken(orgId)` (variables `{ tokenId: string; graceSeconds: number }`, devuelve `ApiTokenCreated`); `useUpdateApiToken(orgId)` (variables `{ tokenId: string; body: { name?: string; status?: "active" | "disabled"; expires_at?: string | null } }`); `useDeleteApiToken(orgId)` (variables `tokenId`). Todas invalidan `apiTokensKey(orgId)` y no guardan el secreto en ningún cache (decisión 8).
  - `API_TOKEN_PERMISSIONS: readonly ApiTokenPermission[] = ["registrations:create"]` con su etiqueta i18n (`permRegistrationsCreate`: "Create sign-up requests" / "Crear solicitudes de registro").
  - `GRACE_OPTIONS: readonly { seconds: number; label: TranslationKey }[]`: 0 (`graceNow`), 3600 (`grace1h`), 86400 (`grace24h`), 604800 (`grace7d`), 2592000 (`grace30d`). Default 86400.
  - `expiresAtFromDate(date: string): string | null`: `""` da `null`; `"2027-03-01"` da el ISO del 1 de marzo a las 23:59:59 en hora local.
  - `apiTokenState(token: ApiToken, now: Date): "active" | "disabled" | "expired"`.
  - `inGrace(token: ApiToken, now: Date): boolean`: `prev_expires_at` no nulo y posterior a `now`.

- [ ] **Step 1: Escribir los tests de lógica** en `apiTokens.test.ts`: `expiresAtFromDate("")` es `null`; `new Date(expiresAtFromDate("2027-03-01")!).getDate()` es `1` y `getHours()` es `23`. `apiTokenState` da `"disabled"` con `status: "disabled"` aunque esté vencido, `"expired"` con `expires_at` pasado, `"active"` con `expires_at: null`. `inGrace` es `true` con `prev_expires_at` una hora después de `now` y `false` con `null` o con una fecha pasada.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm run test:run -- src/features/organizations/lib/apiTokens.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** `apiTokens.ts`, `apiTokensKey`, las factories y los hooks según Interfaces.

- [ ] **Step 4: Escribir los tests de componente**
  - `ApiTokensSection.cy.tsx`: lista con nombre, permisos, estado (`api-token-state`), vencimiento y último uso (`api-token-last-used`: `formatDateTime` o "Never used" / "Nunca"); estados de carga, error con reintento, y vacío (`api-tokens-empty`). Un 403 muestra `apiTokensForbidden` ("Only an admin of this organization manages its tokens." / "Solo un admin de esta organización maneja sus tokens."). `cy.checkA11yAA()`.
  - `CreateApiTokenDialog.cy.tsx`, `creates a token and shows the secret once`: nombre `Sitio club-vanta.com`, permiso tildado, sin vencimiento; `request.body` es `{ name: "Sitio club-vanta.com", permissions: ["registrations:create"], expires_at: null }`; después se ve `ApiTokenSecretDialog` con el secreto en un input de solo lectura (`api-token-secret`), el botón copiar, y el aviso `apiTokenSecretOnce` ("Copy it now: you will not see it again." / "Copialo ahora: no lo vas a poder ver de nuevo."). Sin nombre o sin permisos, crear está deshabilitado.
  - `ApiTokenSecretDialog.cy.tsx`, `forgets the secret when closed`: cerrar y volver a montar la sección no muestra el secreto en ningún lado (`api-token-secret` no existe).
  - `RollApiTokenDialog.cy.tsx`, `rolls with the chosen grace`: elegir 7 días; `request.body` es `{ grace_seconds: 604800 }`; se ve el secreto nuevo.
  - `RollApiTokenDialog.cy.tsx`, `warns before a second roll in grace` (Review Focus 5): token con `prev_expires_at` futuro; `api-token-roll-warning` dice `rollInGraceWarning` ("The previous secret still works until {0}. Rolling again ends it now." / "El secreto anterior vale hasta {0}. Si rotás de nuevo, deja de valer en el acto."), con la fecha formateada.
  - `ApiTokenRow.cy.tsx`: "Disable" manda `PATCH` con `{ status: "disabled" }`; en un token deshabilitado el botón dice "Enable" y manda `{ status: "active" }`.
  - `DeleteApiTokenDialog.cy.tsx`: confirmar manda `DELETE` del token; el texto dice que deja de valer en el acto.

- [ ] **Step 5: Implementar** las componentes. `ApiTokensSection({ orgId }: { orgId: string })` va en `OrganizationDetailPage` debajo de `MembersSection`, con el mismo encabezado (`h2` en mayúsculas pequeñas) y una tabla como `MembersSection.tsx:104-156`. La sección y sus diálogos toman el `orgId` de la ruta, no la org activa.

- [ ] **Step 6: Stubs y E2E.** `stubApiTokens(tokens = [], { orgId })` (`@getApiTokens`) en `cypress/support/routes/organizations.ts`, llamado por `stubOrganizationDetail`, para que las specs existentes de la página no fallen por un request sin stub. `cypress/e2e/organizations/api-tokens.cy.ts`: crear, copiar el secreto, cerrar, rotar con gracia, deshabilitar y borrar, como `orgAdmin`.

- [ ] **Step 7: Verificar**

Run: `npm run check && npm run test:run -- src/features/organizations && VELVET_SPEC=$(ls src/features/organizations/components/*ApiToken*.cy.tsx | paste -sd,) npm run test:ct && VELVET_SPEC=cypress/e2e/organizations/api-tokens.cy.ts,cypress/e2e/organizations/organization-detail.cy.ts,cypress/e2e/organizations/organization-members.cy.ts npm run test:e2e`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src cypress
git commit -m "feat(organizations): manage the org's API tokens"
```

### Task B5: Solicitudes en el meetup

**Files:**
- Create: `src/features/meetups/api/useRegistrationRequests.ts` (`useRegistrationRequests`, `useApproveRegistration`, `useRejectRegistration`)
- Create: `src/features/meetups/lib/whatsapp.ts`, `src/features/meetups/lib/whatsapp.test.ts`
- Create: `src/features/meetups/hooks/useMeetupTab.ts`
- Create: `src/features/meetups/components/PendingRequestsNotice.tsx`, `RegistrationRequestsTab.tsx`, `RegistrationRequestCard.tsx`, `RegistrationSignals.tsx`, `WhatsAppButton.tsx`, cada uno con su `.cy.tsx`
- Create: `src/tests/factories/registrations.ts` (y export en `index.ts`)
- Modify: `src/api/queryKeys.ts`, `src/api/queryKeys.test.ts`
- Modify: `src/features/meetups/MeetupDetailPage.tsx:161-208`, `src/features/meetups/components/GuestProfileSheet.tsx:55-63`
- Create: `src/lib/i18n/messages/registrations.ts`; Modify: `src/lib/i18n/translations.ts` (registrar el módulo)
- Test: `cypress/e2e/meetups/registration-requests.cy.ts`

**Interfaces:**
- Produces:
  - `registrationRequestsKey(orgId: string, meetupId: string)` -> `["registration-requests", orgId, meetupId]`.
  - `invalidateRegistrationApproved(queryClient, orgId, meetupId)`: invalida `registrationRequestsKey`, `invalidateMeetup` (el conteo en detalle y lista), `invalidateMeetupGuests` y `allGuestsKey(orgId)` (pudo crearse un guest).
  - `invalidateRegistrationRejected(queryClient, orgId, meetupId)`: invalida `registrationRequestsKey` e `invalidateMeetup`.
  - `makeRegistrationRequest(overrides?: Partial<Schema<"RegistrationRequestOut">>)` con `status: "pending"`, `phone: "+5491155551234"`, `alias: "Nube"`, `referred_by: null`, `signals` todo en cero o `false` y `guest_id: null`.
  - `useRegistrationRequests(orgId, meetupId, enabled: boolean)`: `GET .../registration-requests` con `query: { status: "pending" }`.
  - `useApproveRegistration(orgId, meetupId)`: `useMutation<RegistrationRequestOut, Error, string /* requestId */>`. 409: `already_decided` -> `t("requestAlreadyDecided")`, `meetup_finalized` -> `t("requestMeetupFinalized")`, `guest_banned` -> `t("requestGuestBanned")`; en los tres casos `onError` también invalida como en `invalidateRegistrationRejected`, para que la lista muestre el estado real.
  - `useRejectRegistration(orgId, meetupId)`: igual, con `already_decided`.
  - `WHATSAPP_APPROVAL_TEMPLATE: string` (decisión 7): `"[PENDIENTE: texto de aprobación, pregunta abierta 2 del spec] Hola {alias}, te esperamos en {meetup} el {fecha}."`.
  - `approvalMessage({ alias, meetupName, date }: { alias: string; meetupName: string; date: string }): string`: reemplaza `{alias}`, `{meetup}` y `{fecha}` (con `formatDate(date)`).
  - `whatsAppUrl(phone: string, text: string): string`: `https://wa.me/<phone sin "+">?text=<encodeURIComponent(text)>`.
  - `WhatsAppButton({ phone, text }: { phone: string; text: string })`: `<a>` con `buttonVariants({ variant: "outline" })`, `target="_blank"`, `rel="noopener noreferrer"`, `data-cy="whatsapp-button"`, texto `writeOnWhatsApp` ("Write on WhatsApp" / "Escribir por WhatsApp").
  - `useMeetupTab(): { tab: "guests" | "requests"; setTab: (tab: "guests" | "requests") => void }`, sobre el parámetro `tab` de la URL (`replace: true`, cualquier otro valor es `"guests"`).
  - `PendingRequestsNotice({ count, onReview }: { count: number; onReview: () => void })`: no renderiza nada con `count === 0`; si no, `"{N} pending requests · Review"` / `"{N} solicitudes pendientes · Revisar"` (singular para 1: `pendingRequestsOne`), con "Revisar" como botón (`pending-requests-review`).
  - `RegistrationRequestsTab({ orgId, meetup }: { orgId: string; meetup: MeetupPublic })`.
  - `RegistrationRequestCard({ request, meetup, canDecide, deciding, onApprove, onReject })` y `RegistrationSignals({ signals }: { signals: RegistrationRequestOut["signals"] })`.
  - `GuestProfileSheet` suma la prop `meetup: MeetupPublic | undefined`.

- [ ] **Step 1: Escribir los tests de lógica**
  - `whatsapp.test.ts`: `whatsAppUrl("+5491155551234", "Hola Nube")` es `"https://wa.me/5491155551234?text=Hola%20Nube"`. `approvalMessage({ alias: "Nube", meetupName: "Alter Night", date: "2026-10-01T22:00:00Z" })` contiene `"Nube"`, `"Alter Night"` y `formatDate("2026-10-01T22:00:00Z")`, y no contiene `{alias}`, `{meetup}` ni `{fecha}`.
  - `queryKeys.test.ts`: `invalidateRegistrationApproved(qc, "A", "m1")` invalida `registrationRequestsKey("A", "m1")`, `meetupKey("A", "m1")`, `meetupsKey("A")`, `meetupGuestsKey("A", "m1")` y `allGuestsKey("A")`; no toca `registrationRequestsKey("A", "m2")`. `invalidateRegistrationRejected` no toca `meetupGuestsKey`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm run test:run -- src/features/meetups/lib/whatsapp.test.ts src/api/queryKeys.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** `whatsapp.ts`, las claves, las invalidaciones, la factory y los hooks según Interfaces.

- [ ] **Step 4: Escribir los tests de componente**
  - `PendingRequestsNotice.cy.tsx`: con `count={3}` el texto exacto es `"3 pending requests · Review"`; con 1, singular; con 0 no existe `pending-requests-notice`; click en Revisar llama `onReview`. En castellano: `"3 solicitudes pendientes · Revisar"`.
  - `RegistrationSignals.cy.tsx`: `guest_id: "g-9"` muestra `signal-known-guest` con link a `/guests/g-9`; `guest_banned: true` muestra un badge destructivo `signal-banned`; `already_rsvped: true` muestra `signal-rsvped`; `previous_requests: 3, previous_rejected: 2` muestra `"Asked 3 times before (2 rejected)"`; todo en cero no muestra nada.
  - `RegistrationRequestCard.cy.tsx`: alias, teléfono, "Recomendado por" (solo si `referred_by`), fecha con `formatDateTime`. Con `guest_banned: true`, `request-approve` está deshabilitado con `aria-describedby` a `request-approve-hint` (`requestBannedHint`: "Lift the ban before approving." / "Levantá el vanteo antes de aprobar.") (Review Focus 2). Con `canDecide={false}` (meetup finalizado) no hay botones. `cy.checkA11yAA()`.
  - `RegistrationRequestsTab.cy.tsx`, `approves and offers WhatsApp`: stub de la lista con una solicitud y del POST approve que devuelve `{ ...request, status: "approved", guest_id: "g-new" }`; click en Aprobar; `cy.wait("@approve")`; la tarjeta aprobada (`request-approved-<id>`) tiene `whatsapp-button` con `href` `whatsAppUrl(phone, approvalMessage(...))`; la lista se volvió a pedir.
  - `RegistrationRequestsTab.cy.tsx`, `rejects after confirming`: Rechazar abre `ConfirmDialog` (`requestRejectConfirm`: "Reject {0}'s request? They won't be notified." / "¿Rechazar la solicitud de {0}? No se le avisa."); confirmar manda el POST reject.
  - `RegistrationRequestsTab.cy.tsx`, `says when another staffer already decided` (Review Focus 1): approve 409 `detail: "already_decided"`; toast `requestAlreadyDecided` ("Another staff member already decided this request." / "Otro miembro del staff ya decidió esta solicitud."); no aparece `whatsapp-button`; la lista se volvió a pedir.
  - `RegistrationRequestsTab.cy.tsx`: estados de carga, error con reintento y vacío (`requests-empty`).
  - `WhatsAppButton.cy.tsx`: `href`, `target`, `rel` y nombre accesible.

- [ ] **Step 5: Implementar la página.** `MeetupDetailPage` envuelve desde `GuestListToolbar` hasta `GuestList` en `<Tabs value={tab} onValueChange={setTab}>` con los triggers `meetup-tab-guests` ("Guests" / "Invitados") y `meetup-tab-requests` ("Requests" / "Solicitudes", con el número si es mayor que 0); el trigger de Solicitudes se ve si `meetup.pending_requests_count > 0` o `tab === "requests"` (decisión 5). `PendingRequestsNotice` va arriba de las pestañas, con `onReview={() => setTab("requests")}`. Si la página pasa de 300 líneas, el bloque de pestañas va a un componente `MeetupGuestTabs` en `components/`. `GuestProfileSheet` muestra `WhatsAppButton` en el footer cuando `guest.guest.phone` y `meetup` existen, con cualquier `guest.rsvp.source`, con `approvalMessage` del alias actual (`guest.guest.displayname`).

- [ ] **Step 6: Escribir el E2E** `cypress/e2e/meetups/registration-requests.cy.ts`: meetup con `pending_requests_count: 2`; el aviso dice "2 pending requests · Review"; Revisar abre la pestaña y la URL tiene `?tab=requests`; aprobar una, ver el botón de WhatsApp, rechazar la otra; con el meetup refrescado a `pending_requests_count: 0` el aviso desaparece. Una corrida a 375 px y un `cy.checkA11yAA()` de la pestaña. Otro test: abrir la ficha de un RSVP `WEB` con teléfono muestra `whatsapp-button`; la de un RSVP `MAZMO` cuyo guest tiene teléfono también; la de un guest sin teléfono no.

- [ ] **Step 7: Verificar**

Run: `npm run check && npm run test:run && VELVET_SPEC=$(ls src/features/meetups/components/{PendingRequestsNotice,Registration*,WhatsAppButton}.cy.tsx | paste -sd,) npm run test:ct && VELVET_SPEC=cypress/e2e/meetups/registration-requests.cy.ts,cypress/e2e/meetups/meetup-detail.cy.ts,cypress/e2e/meetups/guest-list.cy.ts npm run test:e2e`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src cypress
git commit -m "feat(meetups): review sign-up requests from the site and write to approved guests on WhatsApp"
```

### Task B6: Badge de pendientes en la lista de meetups y el dashboard

**Files:**
- Create: `src/features/meetups/components/PendingRequestsBadge.tsx`, `PendingRequestsBadge.cy.tsx`
- Modify: `src/features/meetups/components/MeetupRow.tsx:81`, `src/features/dashboard/components/FeaturedMeetup.tsx:75`, `src/features/meetups/index.ts`
- Modify: `src/lib/i18n/messages/registrations.ts`
- Test: `src/features/meetups/components/MeetupRow.cy.tsx`, `src/features/dashboard/components/FeaturedMeetup.cy.tsx`, `cypress/e2e/dashboard/featured-meetup.cy.ts`

**Interfaces:**
- Consumes: `useMeetupTab` y el parámetro `?tab=requests` (Tarea B5).
- Produces: `PendingRequestsBadge({ meetupId, count }: { meetupId: string; count: number })`: nada con `count === 0`; si no, un `Link` a `/meetups/${meetupId}?tab=requests` con forma de badge, `data-cy="meetup-badge-requests"`, texto `"{N}"` y nombre accesible `"{N} pending requests"` / `"{N} solicitudes pendientes"`. Exportado desde `src/features/meetups/index.ts`.

- [ ] **Step 1: Escribir los tests**
  - `PendingRequestsBadge.cy.tsx`: con 2, `cy.getByRole("link", { name: "2 pending requests" })` tiene `href` `/meetups/m-1?tab=requests`; con 0 no existe. `cy.checkA11yAA()`.
  - `MeetupRow.cy.tsx`, `links to the pending requests`: `makeMeetup({ pending_requests_count: 2 })`; el badge está y queda por encima del link estirado de la fila (click en el badge navega a `?tab=requests`, no a `/meetups/m-1` a secas).
  - `FeaturedMeetup.cy.tsx`, `shows pending requests`: mismo caso.

- [ ] **Step 2: Correr y ver que fallan**

Run: `VELVET_SPEC=src/features/meetups/components/PendingRequestsBadge.cy.tsx npm run test:ct`
Expected: FAIL.

- [ ] **Step 3: Implementar.** En `MeetupRow` el badge lleva `relative z-10`, como el link de mazmo que ya está sobre la capa del link de la fila (`MeetupRow.tsx:14-17,49-52`).

- [ ] **Step 4: Verificar**

Run: `npm run check && VELVET_SPEC=src/features/meetups/components/PendingRequestsBadge.cy.tsx,src/features/meetups/components/MeetupRow.cy.tsx,src/features/dashboard/components/FeaturedMeetup.cy.tsx npm run test:ct && VELVET_SPEC=cypress/e2e/dashboard/featured-meetup.cy.ts,cypress/e2e/meetups/meetups-list.cy.ts npm run test:e2e`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src cypress
git commit -m "feat(meetups): pending request badge in the meetup list and the dashboard"
```

### Task B7: Eventos nuevos y actor de token en el log

**Files:**
- Modify: `src/features/events/lib/eventTypes.ts:13-63`, `src/features/events/lib/eventTypes.test.ts`
- Modify: `src/features/events/components/EventRow.tsx:59-61`, `src/features/events/components/EventsTable.cy.tsx`
- Modify: `src/tests/factories/admin.ts:85-98` (`actor_token: null`)
- Modify: `src/lib/i18n/messages/events.ts`

**Interfaces:**
- Produces:
  - `EVENT_TYPES` suma, con su clave i18n y variante: `GUEST_PHONE_CHANGED` (`eventGuestPhoneChanged`, outline), `GUESTS_MERGED` (`eventGuestsMerged`, secondary), `API_TOKEN_CREATED` / `API_TOKEN_ROLLED` / `API_TOKEN_UPDATED` (outline), `API_TOKEN_DELETED` (secondary), `REGISTRATION_REQUESTED` (outline), `REGISTRATION_APPROVED` (default), `REGISTRATION_REJECTED` (secondary). Textos: "Phone changed" / "Teléfono cambiado", "Guests merged" / "Guests fusionados", "API token created" / "Token de API creado", "API token rolled" / "Token de API rotado", "API token updated" / "Token de API editado", "API token deleted" / "Token de API borrado", "Sign-up requested" / "Solicitud recibida", "Request approved" / "Solicitud aprobada", "Request rejected" / "Solicitud rechazada".
  - `FILTER_EVENT_TYPES` suma `GUESTS_MERGED`, `REGISTRATION_REQUESTED`, `REGISTRATION_APPROVED`, `REGISTRATION_REJECTED`.
  - `eventActorLabel(event: EventLog, t: Translate): string | null`: `actor.username`; si no hay, `"<actor_token.name> (API token)"` / `"<name> (token de API)"` (clave `eventActorToken` con `{0}`); si no, `null`.

- [ ] **Step 1: Escribir los tests** en `eventTypes.test.ts`: `eventTypeLabel("REGISTRATION_REQUESTED", t)` es `"Sign-up requested"` y en castellano `"Solicitud recibida"`; `eventBadgeVariant("REGISTRATION_APPROVED")` es `"default"`. `eventActorLabel(makeEventLog({ actor: null, actor_token: { id: "tok-1", name: "Sitio club-vanta.com" } }), t)` es `"Sitio club-vanta.com (API token)"`; con `actor` es su `username`; sin los dos, `null`. En `EventsTable.cy.tsx`, `names the token that created a request`: `event-actor` tiene ese texto exacto.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npm run test:run -- src/features/events/lib/eventTypes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** según Interfaces. `EventRow` usa `eventActorLabel(event, t) ?? NONE`.

- [ ] **Step 4: Verificar**

Run: `npm run check && npm run test:run -- src/features/events && VELVET_SPEC=src/features/events/components/EventsTable.cy.tsx,src/features/events/components/EventTypeFilter.cy.tsx npm run test:ct`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat(events): labels for the new event types and the token as actor"
```

### Task B8: Verificación completa y PR

**Files:**
- Modify: `src/api/types.ts` solo si el paso 2 da diff.

- [ ] **Step 1: Todo lo que corre CI** (`velvet/CLAUDE.md`, regla 5)

Run: `npm run check && npm run test:run && npm run test:ct && npm run test:e2e && npm run build`
Expected: todo verde.

- [ ] **Step 2: Tipos contra `main` del backend.** Cuando la parte A esté mergeada: `npm run generate:api` y `git diff --exit-code src/api/types.ts`. Si hay diff, commitearlo y repetir el paso 1.

- [ ] **Step 3: Revisión visual a 375 px y en escritorio** de las pantallas nuevas (pestaña Solicitudes, fusión, tokens) con el dev server en modo e2e y Playwright; en castellano, revisar que el copy diga lo mismo que en inglés.

- [ ] **Step 4: Revisión y PR.** `/code-review` sobre el diff (regla 6), arreglar lo que corresponda, y abrir el PR contra `main` diciendo que depende del PR del backend y que el texto de WhatsApp tiene un marcador a reemplazar antes de mergear.

```bash
git push -u origin feat/registro-sin-mazmo
gh pr create --base main --title "Sign-up requests, guest phone and merge, API tokens" --body "..."
```

---

## Notas para el integrador

1. **El texto de WhatsApp es un marcador** (`WHATSAPP_APPROVAL_TEMPLATE`, pregunta abierta 2 del spec). La regla "sin TODOs" de `velvet/CLAUDE.md` obliga a reemplazarlo antes de mergear, no después. Tampoco está decidido desde qué WhatsApp sale (pregunta abierta 1); `wa.me` sirve para los dos casos.
2. **El dashboard no refresca la lista de meetups sola** (`velvet/src/domain/meetup/useOrgMeetups.ts:9-19`, sin `refetchInterval`): el badge de `FeaturedMeetup` puede atrasarse hasta que se recargue o se invalide. El detalle del meetup sí se refresca cada `DOOR_REFRESH_MS` (`useMeetup.ts:16`), así que el aviso de la puerta está al día. Si se quiere el badge en vivo, es un `refetchInterval` en `useOrgMeetups`, fuera del spec.

---

## Parte C: club-vanta-com

Repo: `/home/krapp/dev/vanta/club-vanta-com`, rama `feat/anotate` (el backend y Velvet usan `feat/registro-sin-mazmo`). Implementa la sección 7 del spec (`docs/superpowers/specs/2026-12-08-registro-sin-mazmo-design.md`) y lo que toca al sitio de la 5 (`id` y `accepts_registrations` en el endpoint público, respuestas de `POST /integrations/registrations`). Los nombres de API salen del bloque "Contrato entre repos" y no cambian acá.

**Antes de empezar:**

- Para empezar alcanza con que la rama `feat/registro-sin-mazmo` del backend tenga `PublicAlter.id` y `PublicAlter.accepts_registrations` en su `openapi.json` (Task C1 lee de esa rama). Para mergear, la Parte A tiene que estar en `main` y los tipos se regeneran desde ahí (Task C6).
- **El sitio no se despliega antes de que Velvet tenga la pestaña Solicitudes** (Parte B). Merge a `main` despliega solo (`.github/workflows/deploy.yml`), así que la PR de esta parte no se mergea hasta que Velvet esté en producción.
- Leer `CLAUDE.md` entero: privacidad, sin rayas largas, look no genérico, `Inner` con `wide` y layout para `min-width: 1400px`, OpenTofu para todo Cloudflare, voseo, y "Traps and practices".
- Todo comando corre con `direnv exec .` delante. Antes de cada commit: `direnv exec . npm run check`, `direnv exec . npm run test:run`, `direnv exec . npm run test:e2e` y `direnv exec . npm run build`. Después de `test:e2e` o `preview`, buscar `pgrep -x workerd` y `pgrep -af "astro preview"` y matar por PID (nunca `pkill -f`).
- **Copy provisorio:** todo texto visible nuevo lleva al lado el comentario `COPY PROVISORIO` (en `.astro`, `{/* COPY PROVISORIO */}`; en `.ts`, `// COPY PROVISORIO`). El usuario lo revisa antes de publicar (spec, "Copy").

**Archivos de esta parte:**

| Archivo | Responsabilidad |
| --- | --- |
| `src/api/types.ts` | Regenerado (`npm run generate:api`), nunca a mano |
| `src/lib/get-alters.ts` | Copia `id` y `accepts_registrations` del backend |
| `src/lib/load-alters.ts` | Devuelve `{ alters, source }` |
| `src/lib/alters.ts` | `selectOpenAlter` |
| `src/lib/anotate.ts` | Lógica del envío: forma, Turnstile, máscara, llamada al backend, mapeo a redirecciones |
| `src/pages/api/anotate.ts` | Ruta POST: arma las dependencias desde `env` y redirige 303 |
| `src/pages/anotate/index.astro` | Página del form |
| `src/pages/anotate/{listo,cerrado,error}.astro` | Páginas de resultado |
| `src/components/AnotateResult.astro` | Cuerpo compartido de las tres páginas de resultado |
| `src/env.d.ts` | Tipos de las vars, secrets y del binding nuevo |
| `wrangler.jsonc` | Vars, `ratelimits` en producción, `previews` y `env.e2e` |
| `infra/cloudflare.tf`, `infra/outputs.tf`, `infra/README.md` | Widget de Turnstile y runbook |
| `.github/workflows/ci.yml` | Lista de bindings permitidos |
| `e2e/fake-backend.mjs`, `e2e/fixtures.mjs`, `e2e/anotate.spec.ts` | Backend y siteverify falsos, escenarios |

---

### Task C1: Datos del alter abierto

**Files:**
- Modify: `src/api/types.ts` (regenerado)
- Modify: `src/lib/get-alters.ts:44-68` (`toPublicAlter`)
- Modify: `src/lib/load-alters.ts`
- Modify: `src/lib/alters.ts`
- Modify: `src/pages/index.astro:15`, `src/pages/alters.astro:14`
- Modify: `e2e/fixtures.mjs`
- Test: `tests/get-alters.test.ts`, `tests/alters.test.ts`

**Interfaces:**
- Produces: `PublicAlter` en `src/lib/alters.ts:3` pasa a `Omit<components["schemas"]["PublicAlter"], "id"> & { id: string | null }`: `id` es `null` si el backend todavía no lo manda; `accepts_registrations: boolean` siempre está (`false` si no vino). Los demás archivos siguen importando `PublicAlter` de `alters.ts`.
- Produces: `toPublicAlter` (`src/lib/get-alters.ts:44-68`) acepta los dos campos como opcionales, para que la home no se quede sin alters si el sitio se despliega antes que el backend (hoy un campo que no valida descarta toda la respuesta, `get-alters.ts:70-80`): `id` que falta da `null`, `accepts_registrations` que falta da `false`. Un valor presente con el tipo equivocado (`id` no string, `accepts_registrations` no boolean) sigue siendo respuesta mala.
- Produces: `loadAlters(now: Date): Promise<{ alters: PublicAlter[]; source: AltersSource }>` en `src/lib/load-alters.ts` (`AltersSource` ya existe en `get-alters.ts`: `"fresh-cache" | "backend" | "stale-cache" | "none"`).
- Produces: `selectOpenAlter(alters: PublicAlter[], source: AltersSource): (PublicAlter & { id: string }) | null` en `src/lib/alters.ts`; exige `accepts_registrations === true` e `id` no nulo.
- Produces: en `e2e/fixtures.mjs`, `NEXT.id`, cada `PAST[i].id` (uuids fijos) y el campo `accepts_registrations` en cada alter servido.

- [ ] **Step 1: Regenerar los tipos**

**Decisión: esta task lee el `openapi.json` de la rama del backend, `feat/registro-sin-mazmo`, sin esperar a que la Parte A se mergee.** Así el sitio avanza en paralelo; antes de mergear `feat/anotate` se regenera desde `main` (C6, Step 4). `generate:api` lee por defecto el `main` del backend, así que acá se pasa `OPENAPI_SOURCE`:

`direnv exec . env OPENAPI_SOURCE=https://raw.githubusercontent.com/club-vanta/alter-tracker-backend/refs/heads/feat/registro-sin-mazmo/openapi.json npm run generate:api`

Si el repo del backend es privado y `raw.githubusercontent.com` da 404, usar la copia local con esa rama: `git -C ../alter-tracker-backend fetch && git -C ../alter-tracker-backend show origin/feat/registro-sin-mazmo:openapi.json > /tmp/claude-1000/openapi-registro.json` y `OPENAPI_SOURCE=/tmp/claude-1000/openapi-registro.json`.
Expected: `git diff src/api/types.ts` muestra en `PublicAlter` los campos `id` (string, `Format: uuid`) y `accepts_registrations` (boolean). Si no aparecen, parar: la rama del backend todavía no tiene esa parte de la Parte A.

- [ ] **Step 2: Tests que fallan**

En `tests/get-alters.test.ts`, el helper `alter()` suma `id: \`00000000-0000-4000-8000-00000000000${n}\`` y `accepts_registrations: false`. Tests nuevos:

```ts
it("keeps id and accepts_registrations from the backend", async () => {
  const body = { alters: [{ ...alter(1), accepts_registrations: true }] };
  // makeDeps con jsonResponse(body)
  const { alters } = await getAlters(deps);
  expect(alters[0].id).toBe(alter(1).id);
  expect(alters[0].accepts_registrations).toBe(true);
});

it("keeps the list when the backend does not send id nor accepts_registrations yet", async () => {
  const { id: _, accepts_registrations: __, ...old } = alter(1);
  // backend responde { alters: [old] } (backend anterior a la Parte A), sin copia en caché
  const { alters, source } = await getAlters(deps);
  expect(source).toBe("backend");
  expect(alters).toHaveLength(1);
  expect(alters[0].short_name).toBe(old.short_name);
  expect(alters[0].id).toBeNull();
  expect(alters[0].accepts_registrations).toBe(false);
});

it("treats a non string id as a bad response", async () => {
  // backend responde { alters: [{ ...alter(1), id: 7 }] }
  expect(await getAlters(deps)).toEqual({ alters: [], source: "none" });
});

it("treats a non boolean accepts_registrations as a bad response", async () => {
  // backend responde { alters: [{ ...alter(1), accepts_registrations: "yes" }] }
  expect(await getAlters(deps)).toEqual({ alters: [], source: "none" });
});
```

En `tests/alters.test.ts`, el helper suma los dos campos y:

```ts
describe("selectOpenAlter", () => {
  const open = alter({ short_name: "Open", accepts_registrations: true });
  const closed = alter({ short_name: "Closed" });
  it("returns the alter that accepts registrations", () => {
    expect(selectOpenAlter([closed, open], "backend")).toBe(open);
    expect(selectOpenAlter([closed, open], "fresh-cache")).toBe(open);
  });
  it("returns null when none accepts registrations", () => {
    expect(selectOpenAlter([closed], "backend")).toBeNull();
  });
  it("returns null for an open alter without id", () => {
    expect(selectOpenAlter([alter({ ...open, id: null })], "backend")).toBeNull();
  });
  it("returns null when the data is not fresh", () => {
    expect(selectOpenAlter([open], "stale-cache")).toBeNull();
    expect(selectOpenAlter([open], "none")).toBeNull();
  });
  it("with two open by mistake, picks the earliest date", () => {
    const later = alter({ ...open, short_name: "Later", date: "2026-12-20T23:00:00Z" });
    expect(selectOpenAlter([later, open], "backend")).toBe(open);
  });
});
```

- [ ] **Step 3: Correr y ver que fallan**

Run: `direnv exec . npm run test:run -- tests/get-alters.test.ts tests/alters.test.ts`
Expected: FAIL (`selectOpenAlter` no existe; `id` no se copia).

- [ ] **Step 4: Implementar**

- `toPublicAlter`: `id` ausente (`undefined`) da `null` y `accepts_registrations` ausente da `false`; si vienen, `id` tiene que ser string y `accepts_registrations` boolean (si no, `null`, como el resto de los campos). Los copia. Sigue sin copiar nada más.
- `loadAlters`: devuelve `{ alters: alters.map(withExcerpt), source }`.
- `selectOpenAlter`: `null` salvo `source` `"backend"` o `"fresh-cache"`; de los que tienen `accepts_registrations === true` e `id !== null` (los dos), el de fecha más temprana. Devuelve un tipo con `id: string` (`PublicAlter & { id: string }`), para que `/anotate` no tenga que volver a chequearlo. Sin margen de 12 horas: la regla es del backend (spec, sección 5).
- `index.astro` y `alters.astro`: `const { alters } = await loadAlters(now);`.
- `e2e/fixtures.mjs`: `toAlter` agrega `id` y `accepts_registrations` (parámetro con default `false`). En `with-next` y `slow`, `NEXT` va con `accepts_registrations: true`. Sumar el escenario `next-closed`: igual a `with-next` pero `NEXT` con `accepts_registrations: false` (el alter está en curso).

- [ ] **Step 5: Verificar**

Run: `direnv exec . npm run test:run && direnv exec . npm run check && direnv exec . npm run test:e2e`
Expected: todo en verde; los e2e de hoy no cambian (el test de privacidad sigue pasando: `id` y `accepts_registrations` son públicos).

- [ ] **Step 6: Commit**

```bash
git add src/api/types.ts src/lib/get-alters.ts src/lib/load-alters.ts src/lib/alters.ts src/pages/index.astro src/pages/alters.astro e2e/fixtures.mjs tests/get-alters.test.ts tests/alters.test.ts
git commit -m "feat: read id and accepts_registrations, expose the data source and the open alter"
```

### Task C2: Turnstile en OpenTofu, config del Worker y runbook

**Files:**
- Modify: `infra/cloudflare.tf`
- Create: `infra/outputs.tf`
- Modify: `infra/README.md`
- Modify: `wrangler.jsonc`
- Modify: `src/env.d.ts`
- Modify: `.github/workflows/ci.yml` (paso "Check Worker bindings")

**Interfaces:**
- Produces (en `env` de `cloudflare:workers`, tipado en `src/env.d.ts`):
  - `TURNSTILE_SITE_KEY: string` (var)
  - `TURNSTILE_HOSTNAMES: string` (var, lista separada por comas)
  - `TURNSTILE_SECRET_KEY: string` (secret en producción; var con la clave de prueba en `previews` y `env.e2e`)
  - `ALTERS_API_TOKEN?: string` (secret solo en producción; var falsa en `env.e2e`; ausente en Previews)
  - `TURNSTILE_VERIFY_URL?: string` (var solo en `env.e2e`)
  - `ANOTATE_RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> }`
- Produces: outputs de OpenTofu `turnstile_site_key` y `turnstile_secret_key` (sensible).

Datos de la doc que fija esta task:
- Recurso del provider v5 (el repo usa `~> 5`, resuelto a 5.29.0): requeridos `account_id`, `domains`, `mode` (`"managed"`, `"non-interactive"` o `"invisible"`, con guion en v5) y `name`; `region` opcional (`"world"`) y no se puede cambiar después; `sitekey` y `secret` (sensible) son de solo lectura. Fuente: `docs/resources/turnstile_widget.md` y `internal/services/turnstile_widget/schema.go` del provider (https://github.com/cloudflare/terraform-provider-cloudflare/blob/main/docs/resources/turnstile_widget.md). La guía de Cloudflare (https://developers.cloudflare.com/turnstile/get-started/widget-management/terraform/) muestra solo la sintaxis de v4 y pide un token con `Account:Turnstile:Edit`.
- Binding de rate limiting: `namespace_id` entero como string, único en la cuenta; `simple.period` solo 10 o 60; cuenta por ubicación de Cloudflare. https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- Previews: no heredan nada de producción (ni vars, ni bindings, ni secrets); los secrets de Previews se cargan aparte con `wrangler preview base-config secret put`, y acá no se carga ninguno. https://developers.cloudflare.com/workers/previews/configuration/
- Claves de prueba: sitekey `1x00000000000000000000AA` (siempre pasa), secret `1x0000000000000000000000000000000AA` (siempre pasa), secret `2x0000000000000000000000000000000AA` (siempre falla). Un siteverify exitoso con clave de prueba devuelve `hostname: "example.com"`. https://developers.cloudflare.com/turnstile/troubleshooting/testing/
- Secrets sin panel: `wrangler secret put <KEY>` acepta el valor por stdin. https://developers.cloudflare.com/workers/wrangler/commands/workers/#secret-put

- [ ] **Step 1: Widget en OpenTofu**

En `infra/cloudflare.tf`:

```hcl
# Turnstile for the /anotate form. The sitekey is public and goes in
# wrangler.jsonc; the secret is loaded as a Worker secret (see README).
resource "cloudflare_turnstile_widget" "anotate" {
  account_id = var.cloudflare_account_id
  name       = "club-vanta.com /anotate"
  domains    = [var.cloudflare_domain, "www.${var.cloudflare_domain}"]
  mode       = "managed"
  region     = "world"
}
```

`infra/outputs.tf`: `turnstile_site_key` (`sitekey`) y `turnstile_secret_key` (`secret`, `sensitive = true`).

- [ ] **Step 2: Validar**

Run: `direnv exec . bash -c 'cd infra && tofu init && tofu validate && tofu plan'`
Expected: `Success! The configuration is valid.`; el plan suma 1 recurso y no cambia ni destruye nada. Si el plan da 403, al token le falta Account > Turnstile > Edit (Step 6). Si `tofu validate` rechaza un atributo, comparar con el schema de la 5.29.0 (`tofu providers schema -json | jq '.provider_schemas[].resource_schemas.cloudflare_turnstile_widget'`).

- [ ] **Step 3: `wrangler.jsonc`**

Producción (nivel superior):
- `vars.TURNSTILE_SITE_KEY`: el sitekey real, que se obtiene en el runbook (Step 6, punto 2). Hasta tenerlo, la PR no se mergea.
- `vars.TURNSTILE_HOSTNAMES`: `"club-vanta.com,www.club-vanta.com"`.
- `ratelimits`: `[{ "name": "ANOTATE_RATE_LIMITER", "namespace_id": "1001", "simple": { "limit": 3, "period": 60 } }]`.

`previews` (repite todo, no hereda):
- `vars`: las dos de hoy, `TURNSTILE_SITE_KEY: "1x00000000000000000000AA"`, `TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA"`, `TURNSTILE_HOSTNAMES: "example.com"`. Sin `ALTERS_API_TOKEN`.
- `ratelimits` con `namespace_id: "1002"`, mismo `simple`.

`env.e2e`:
- `vars`: las dos de hoy, las tres de Turnstile como en `previews`, `TURNSTILE_VERIFY_URL: "http://127.0.0.1:4599/siteverify"` y `ALTERS_API_TOKEN: "vnt_e2e_not_a_real_token"`.
- `ratelimits` con `namespace_id: "1003"`.

Comentario arriba de cada bloque nuevo: por qué las claves de prueba son vars (son públicas y documentadas) y por qué `example.com` (es lo que devuelve siteverify con claves de prueba).

- [ ] **Step 4: `src/env.d.ts`** con los tipos de la sección Interfaces.

- [ ] **Step 5: CI**

En `.github/workflows/ci.yml`, el paso "Check Worker bindings" permite `ASSETS|ALTERS_API_URL|ALTERS_FRESH_SECONDS|TURNSTILE_SITE_KEY|TURNSTILE_HOSTNAMES|ANOTATE_RATE_LIMITER`, exige `grep -q '^env\.ANOTATE_RATE_LIMITER'` y falla si producción tiene una clave de prueba:

```bash
if grep -E '[0-9]x0{20}A[AB]' dry-run.txt; then
  echo "Turnstile test sitekey in the production config" >&2
  exit 1
fi
```

Run local: `direnv exec . bash -c 'npm run build && npx wrangler deploy --dry-run 2>&1 | grep -E "^env\."'`
Expected: aparecen las 5 vars y el binding, y ningún otro. Mirar si la salida muestra los valores de las vars: si no los muestra, el `grep` de la clave de prueba no sirve; en ese caso se reemplaza por un test de Vitest que lea `wrangler.jsonc` (sacando comentarios) y verifique que `vars.TURNSTILE_SITE_KEY` no empiece con `1x`, `2x` ni `3x`.

- [ ] **Step 6: Runbook en `infra/README.md`**

Sumar a la tabla `cloudflare_turnstile_widget.anotate` y una sección "Turnstile y secrets de /anotate", en voseo, con cada paso confirmado por el usuario:

1. Al token `club-vanta-com` sumarle Account > Turnstile > Edit (anotarlo también en "Credenciales").
2. `direnv exec . bash -c 'cd infra && tofu apply -target=cloudflare_turnstile_widget.anotate'`, después `direnv exec . bash -c 'cd infra && tofu output -raw turnstile_site_key'` y copiar ese valor en `vars.TURNSTILE_SITE_KEY` de `wrangler.jsonc` (es público).
3. Secret de Turnstile, sin pegarlo en ningún lado:
   `direnv exec . bash -c 'cd infra && tofu output -raw turnstile_secret_key' | direnv exec . npx wrangler secret put TURNSTILE_SECRET_KEY`
4. Token del backend: un ADMIN de Club Vanta lo crea en Velvet (página de la org, permiso `registrations:create`, nombre "Sitio club-vanta.com"). Verificarlo sin dejarlo en el historial:
   `read -rs T && curl -s -H "Authorization: Bearer $T" https://api-alter-tracker.club-vanta.com/api-tokens/verify; unset T` (espera `{"status":"active"}`), y cargarlo con `direnv exec . npx wrangler secret put ALTERS_API_TOKEN` (pide el valor con la entrada oculta).
5. Comprobar: `direnv exec . npx wrangler secret list` muestra `ALTERS_API_TOKEN` y `TURNSTILE_SECRET_KEY`. `wrangler secret put` despliega una versión nueva con el código que esté en producción: hacerlo antes de mergear la PR es inocuo.
6. **Rotar el token:** en Velvet, "Rotar" con un período de gracia (por ejemplo, 1 hora); cargar el secreto nuevo con el punto 4; verificar; dejar que venza la gracia. Si se filtró, gracia "de inmediato".
7. **Rotar el secret de Turnstile:** el provider no tiene una acción de rotar el secret, y hacerlo por la API o el panel dejaría a OpenTofu desfasado, así que se recrea el widget: `tofu apply -replace=cloudflare_turnstile_widget.anotate`, después los puntos 2 y 3, y deploy.
8. Los secrets no llegan a las Previews y no hay que cargarlos ahí: sin `ALTERS_API_TOKEN`, una Preview nunca llama al backend.
9. El secret de Turnstile queda en el estado de OpenTofu (bucket S3 privado), como cualquier atributo sensible.

- [ ] **Step 7: Verificar**

Run: `direnv exec . npm run check && direnv exec . npm run test:run && direnv exec . npm run test:e2e && direnv exec . npm run build`
Expected: verde (nada usa todavía las vars nuevas).

- [ ] **Step 8: Commit**

```bash
git add infra/cloudflare.tf infra/outputs.tf infra/README.md wrangler.jsonc src/env.d.ts .github/workflows/ci.yml
git commit -m "feat: Turnstile widget in OpenTofu, rate limiting binding and vars for /anotate"
```

### Task C3: Endpoint `POST /api/anotate`

**Files:**
- Create: `src/lib/anotate.ts`
- Create: `src/pages/api/anotate.ts`
- Test: `tests/anotate.test.ts`

**Interfaces:**
- Consumes: `isLocalApi(apiUrl: string): boolean` de `src/lib/get-alters.ts`; las vars y el binding de C2.
- Produces, en `src/lib/anotate.ts`:

```ts
export type AnotateError =
  | "alias" | "telefono" | "reglas" | "mayor" | "referido" | "alter"
  | "turnstile" | "limite";

export type AnotateRedirect =
  | "/anotate/listo" | "/anotate/cerrado" | "/anotate/error"
  | `/anotate?error=${AnotateError}`;

export interface RegistrationBody {
  meetup_id: string;
  alias: string;
  phone: string;
  referred_by: string | null;
  accepted_rules: true;
  confirmed_adult: true;
}

export function parseAnotateForm(
  form: FormData,
): { ok: true; body: RegistrationBody } | { ok: false; error: AnotateError };

export function maskPhone(phone: string): string;

export interface TurnstileDeps {
  secret: string;
  hostnames: string[];
  verifyUrl: string;
  fetchImpl: typeof fetch;
  timeoutMs: number; // 5000
}
export function verifyTurnstile(token: string, ip: string | null, deps: TurnstileDeps): Promise<boolean>;

export interface AnotateDeps {
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  ip: string | null;
  turnstile: TurnstileDeps;
  apiUrl: string;
  apiToken: string | undefined;
  fetchImpl: typeof fetch;
  timeoutMs: number; // 5000
  log: (event: string, data?: Record<string, string | number>) => void;
}
export function handleAnotate(form: FormData, deps: AnotateDeps): Promise<AnotateRedirect>;

export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
```

- Produces: `src/pages/api/anotate.ts` con `export const POST: APIRoute` que devuelve `context.redirect(await handleAnotate(...), 303)`.

Reglas que fija esta task:
- **Orden** (spec): límite, Turnstile, forma, token, backend. Cada paso que falla corta los siguientes.
- **Límite:** clave `anotate:<CF-Connecting-IP>` (o `anotate:unknown`). Si `limit()` tira una excepción, se deja pasar y se loguea `anotate.limiter_error`: Turnstile y la restricción única del backend siguen frenando.
- **Turnstile:** token del campo `cf-turnstile-response` (lo agrega el widget). Vacío o de más de 2048 caracteres: falla sin llamar a siteverify. POST `application/x-www-form-urlencoded` con `secret`, `response` y `remoteip`, con `AbortSignal.timeout`. Pasa solo si `success === true` y `hostname` está en `hostnames`. Cualquier otra cosa (HTTP no 200, JSON roto, timeout) es falla. Doc: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ (límite de 2048 caracteres, validar `hostname`).
- **`TURNSTILE_VERIFY_URL`** se usa solo si `isLocalApi(url)` (el siteverify falso del e2e); si no, `SITEVERIFY_URL`.
- **Forma** (`parseAnotateForm`), nombres de campo del form: `meetup_id`, `alias`, `codigo`, `telefono`, `referido`, `reglas`, `mayor`.
  - `meetup_id`: uuid (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`), si no, `alter`.
  - `alias`: `trim`, de 1 a 64 caracteres, si no, `alias`.
  - `codigo`: `/^\+?\d{1,4}$/` después de `trim`; `telefono`: después de sacar espacios, guiones, puntos y paréntesis, `\+?\d{6,15}`. Si alguno falla, `telefono`. `phone` va sin separadores: `+<dígitos de telefono>` si `telefono` empieza con `+`; si no, `+<dígitos de codigo><dígitos de telefono>`. El 0 y el 15 que escriba la persona quedan tal cual: `+54` y `011 15 4444-5555` dan `+540111544445555`, que el backend normaliza a `+5491144445555` (spec, sección 2; probado con `phonenumbers`: `parse("+540111544445555", "AR")` es válido y da ese E.164). El Worker solo valida la forma.
  - `referido`: `trim`; vacío es `null`; más de 200 caracteres es `referido`.
  - `reglas` y `mayor`: tienen que venir con valor `"on"`, si no, `reglas` o `mayor`.
- **Sin `apiToken`** (Previews): `/anotate/error` sin llamar al backend; la página de error muestra el texto de vista previa (C4).
- **Backend:** `POST ${apiUrl}/integrations/registrations`, `Authorization: Bearer <apiToken>`, `Content-Type: application/json`, cuerpo `RegistrationBody`. Mapeo:

| Respuesta | Redirección |
| --- | --- |
| 202 | `/anotate/listo` |
| 409 con `{"detail": "registration_closed"}` | `/anotate/cerrado` |
| 422 con `{"detail": "invalid_phone"}` | `/anotate?error=telefono` |
| 401, 403, otro 409, otro 422, 5xx, timeout, red | `/anotate/error` |

- **Logs:** solo `log(event, data)` con eventos fijos (`anotate.rate_limited`, `anotate.turnstile_failed`, `anotate.invalid_field`, `anotate.no_token`, `anotate.backend_status`, `anotate.backend_unreachable`, `anotate.limiter_error`) y datos sin el cuerpo: código de error, status, y en los errores del backend `phone: maskPhone(phone)`. Nunca el alias, el recomendado, el teléfono completo ni el token. La ruta usa `console.log` / `console.error` dentro de `log`.
- **`maskPhone`:** deja el `+` inicial, los 5 primeros dígitos y los 4 últimos; el resto de los dígitos pasa a `*`; los separadores quedan. Con menos de 10 dígitos, deja solo los 2 últimos.

- [ ] **Step 1: Tests que fallan** (`tests/anotate.test.ts`, con `fetchImpl` y `limiter` falsos que registran llamadas)

```ts
const META = "00000000-0000-4000-8000-000000000001";
function form(over: Record<string, string | null> = {}) {
  const base: Record<string, string | null> = {
    meetup_id: META, alias: "Luna", codigo: "+54", telefono: "11 1234-5678",
    referido: "", reglas: "on", mayor: "on", "cf-turnstile-response": "tok",
  };
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...over })) if (v !== null) f.set(k, v);
  return f;
}

describe("maskPhone", () => {
  it("keeps the first five and last four digits", () => {
    expect(maskPhone("+5491112345678")).toBe("+54911****5678");
  });
  it("masks short numbers but the last two", () => {
    expect(maskPhone("12345")).toBe("***45");
  });
});

describe("parseAnotateForm", () => {
  it("builds the body with the country code and digits only", () => {
    expect(parseAnotateForm(form())).toEqual({ ok: true, body: {
      meetup_id: META, alias: "Luna", phone: "+541112345678",
      referred_by: null, accepted_rules: true, confirmed_adult: true } });
  });
  it("keeps the 0 and the 15 for the backend to normalize", () => {
    const r = parseAnotateForm(form({ telefono: "011 15 4444-5555" }));
    expect(r.ok && r.body.phone).toBe("+540111544445555");
  });
  it("uses a number that already has + and drops the code field", () => {
    const r = parseAnotateForm(form({ telefono: "+54 9 11 1234-5678" }));
    expect(r.ok && r.body.phone).toBe("+5491112345678");
  });
  it.each([
    [{ alias: "  " }, "alias"], [{ alias: "x".repeat(65) }, "alias"],
    [{ telefono: "llamame" }, "telefono"], [{ codigo: "AR" }, "telefono"],
    [{ reglas: null }, "reglas"], [{ mayor: null }, "mayor"],
    [{ referido: "x".repeat(201) }, "referido"], [{ meetup_id: "7" }, "alter"],
  ])("rejects %o as %s", (over, error) => {
    expect(parseAnotateForm(form(over))).toEqual({ ok: false, error });
  });
});

describe("verifyTurnstile", () => {
  // success + hostname en la lista -> true
  // success + hostname "evil.example" -> false
  // success false con error-codes ["invalid-input-response"] -> false
  // HTTP 500, JSON roto, fetch que tira -> false
  // token "" o de 2049 caracteres -> false y fetch no se llamó
  // el cuerpo enviado es form-urlencoded con secret, response y remoteip
});

describe("handleAnotate", () => {
  // límite agotado -> "/anotate?error=limite"; ni siteverify ni backend se llamaron
  // limit() tira -> sigue y termina en "/anotate/listo"; log "anotate.limiter_error"
  // Turnstile falla -> "/anotate?error=turnstile"; el backend no se llamó
  // Turnstile pasa y alias vacío -> "/anotate?error=alias"; el backend no se llamó
  // sin apiToken -> "/anotate/error"; el backend no se llamó; log "anotate.no_token"
  // 202 -> "/anotate/listo"; la llamada es POST a `${apiUrl}/integrations/registrations`
  //   con Authorization "Bearer tok-e2e" y cuerpo igual al de parseAnotateForm
  // 409 {"detail":"registration_closed"} -> "/anotate/cerrado"
  // 409 {"detail":"otra_cosa"} -> "/anotate/error"
  // 422 {"detail":"invalid_phone"} -> "/anotate?error=telefono"
  // 422 con detail de FastAPI (lista) -> "/anotate/error"
  // 401, 500, fetch que tira, timeout -> "/anotate/error"
  // en todos los casos, JSON.stringify(logs) no contiene "Luna" ni "12345678",
  //   y en el 500 contiene "+54111***5678" (maskPhone de "+541112345678")
});
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `direnv exec . npm run test:run -- tests/anotate.test.ts`
Expected: FAIL (el módulo no existe).

- [ ] **Step 3: Implementar `src/lib/anotate.ts`** con las firmas y reglas de arriba.

- [ ] **Step 4: Implementar `src/pages/api/anotate.ts`**

Lee `env` de `cloudflare:workers` (como `load-alters.ts`), `ip` de `request.headers.get("CF-Connecting-IP")`, `hostnames` de `TURNSTILE_HOSTNAMES.split(",")` con `trim`, `request.formData()` (si tira, `/anotate?error=alter`). Solo exporta `POST`: un `GET` a `/api/anotate` da 404 o 405, lo que Astro haga por defecto. Astro ya rechaza con 403 un POST de form de otro origen (`security.checkOrigin`, por defecto `true` desde Astro 5: https://docs.astro.build/en/reference/configuration-reference/#securitycheckorigin); no tocarlo.

- [ ] **Step 5: Verificar**

Run: `direnv exec . npm run test:run && direnv exec . npm run check && direnv exec . npm run build`
Expected: verde. `tests/anti-ai-look.test.ts` también escanea `src/lib/anotate.ts`: sin colores, sin rayas largas.

- [ ] **Step 6: Commit**

```bash
git add src/lib/anotate.ts src/pages/api/anotate.ts tests/anotate.test.ts
git commit -m "feat: /api/anotate checks the limit, Turnstile and the fields before calling the backend"
```

### Task C4: Página `/anotate` y páginas de resultado

**Files:**
- Create: `src/pages/anotate/index.astro`
- Create: `src/pages/anotate/listo.astro`, `src/pages/anotate/cerrado.astro`, `src/pages/anotate/error.astro`
- Create: `src/components/AnotateResult.astro`
- Modify: `e2e/helpers.ts` (`collectErrors` :12-19)
- Test: `e2e/anotate.spec.ts` (la parte de render; los envíos van en C5)

**Interfaces:**
- Consumes: `loadAlters`, `selectOpenAlter`, `formatNextDate` (C1); `AnotateError` (C3); `env.TURNSTILE_SITE_KEY`, `env.ALTERS_API_TOKEN` (C2).
- Produces: `AnotateResult.astro` con props `{ title: string; heading: string; band: string; children: slot }`.
- Produces: `data-testid` para el e2e: `anotate-alter`, `anotate-form`, `anotate-closed`, `anotate-error` (resumen de error), `result`.

Reglas:
- **Estructura como `/primera-vez`:** `Inner` con `wide`; `h1` condensado con la segunda palabra en `<em>` (rojo); franja roja con la línea para quien tiene mazmo (link al post del alter abierto, o a `https://mazmo.net/@ClubVanta` sin alter abierto); bloques `RulesBlock` si sirven.
- **Con alter abierto:** a la izquierda el flyer 3:4 (`referrerpolicy="no-referrer"`, en color como el próximo de `/alters`, sin portada el nombre sobre `--ink-2`), el nombre y `formatNextDate(date)`; a la derecha el form. Desde 1400 px, dos columnas y título con `clamp()`; entre 900 y 1400 px, una columna con el form a un ancho de lectura (`max-width` en `ch`); debajo de 900 px, apilado.
- **Form:** `method="post" action="/api/anotate"`, sin JS propio. Campos con `<label>` visibles: alias (`autocomplete="nickname"`, `maxlength="64"`, `required`), código (`value="+54"`, `inputmode="tel"`, `autocomplete="tel-country-code"`), teléfono (`inputmode="tel"`, `autocomplete="tel-national"`, `required`), "Leí y acepto las reglas" (checkbox `reglas`, `required`, con link a `/reglas`), "Soy mayor de 18" (checkbox `mayor`, `required`), "¿Quién te recomendó el club?" (opcional, `maxlength="200"`). `input type="hidden" name="meetup_id"` con `open.id`. Widget: `<div class="cf-turnstile" data-sitekey={env.TURNSTILE_SITE_KEY} data-theme="dark" data-language="es">` y `<script is:inline src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`. `<noscript>` con un texto que dice que la verificación necesita JavaScript.
- **`?error=<campo>`:** resumen arriba del form (`role="alert"`, `data-testid="anotate-error"`) con un link al campo; el campo con `aria-invalid="true"` y `aria-describedby` al mensaje. Un valor de `error` que no está en `AnotateError` se ignora. El form vuelve vacío: los valores no viajan en la URL (privacidad).
- **Sin alter abierto** (`selectOpenAlter` da `null`): sin form; el texto de que no hay fecha abierta y el botón al perfil de mazmo, como el bloque sin fecha de la home (`NextAlter.astro`). Responde 200.
- **`Cache-Control`:** `public, max-age=60` en `/anotate` (como la home); `no-store` en las tres de resultado.
- **Estilos:** solo tokens de `tokens.css`; inputs con borde `var(--line)`, fondo `var(--ink-2)`, radio 0, foco con el contorno rojo del sitio; checkboxes con `accent-color: var(--red)`. Transiciones solo de `opacity`/`transform` con `var(--ease-out)`.
- **Resultado:** `listo` ("Recibimos tu pedido. Si va, te escribimos por WhatsApp."), `cerrado` ("La fecha cambió o se cerró", link a `/anotate`), `error` ("No pudimos recibir tu pedido, probá más tarde", link a `/anotate`). En `error`, si `env.ALTERS_API_TOKEN` está vacío, el texto es "Esta vista previa no envía pedidos" (spec: Previews responden "no disponible en esta vista previa"). Todos los textos de este punto son provisorios y van con `COPY PROVISORIO`.

Textos provisorios de los errores (en el frontmatter de `index.astro`, `Record<AnotateError, string>`, con `// COPY PROVISORIO`):
`alias`: "Poné un alias de hasta 64 letras." `telefono`: "Revisá el número: tiene que tener código de área." `reglas`: "Para venir tenés que leer y aceptar las reglas." `mayor`: "Los alters son solo para mayores de 18." `referido`: "Acortalo un poco: hasta 200 letras." `alter`: "Algo falló con la fecha. Recargá la página." `turnstile`: "No pudimos verificar que no sos un bot. Probá de nuevo." `limite`: "Mandaste varios pedidos seguidos. Esperá un minuto."

- [ ] **Step 1: E2E de render que fallan** (`e2e/anotate.spec.ts`; helpers de `e2e/helpers.ts`)

```ts
test("with-next: muestra el alter abierto y el form", async ({ page, request }) => {
  await setScenario(request, "with-next");
  const errors = collectErrors(page);
  await page.goto("/anotate");
  await expect(page).toHaveTitle(/Club Vanta/);
  await expect(page.getByTestId("anotate-alter")).toContainText(NEXT.short_name);
  await expect(page.locator('input[name="meetup_id"]')).toHaveValue(NEXT.id);
  await expect(page.getByRole("link", { name: /reglas/i })).toHaveAttribute("href", "/reglas");
  await expect(page.locator(".cf-turnstile")).toHaveAttribute("data-sitekey", "1x00000000000000000000AA");
  expect(errors).toEqual([]);
});
test("next-closed: sin form, manda a mazmo, 200", ...);  // getByTestId("anotate-closed"), anotate-form con count 0
test("no-next: sin form", ...);
test("down con copia vieja: sin form", ...);             // with-next, goto, después down y contexto nuevo, como home-next "down"
test("?error=telefono marca el campo", ...);            // anotate-error visible, input telefono con aria-invalid="true"
test("?error=cualquiera se ignora", ...);                // anotate-error con count 0
test("listo, cerrado y error responden 200 con su texto", ...);
test("sin violaciones serias de accesibilidad", ...);   // /anotate, /anotate?error=telefono y las tres de resultado
```

`collectErrors` (`e2e/helpers.ts:12-19`) ignora los mensajes de consola que vienen de `challenges.cloudflare.com`: el widget de Turnstile (script e iframe de Cloudflare) escribe errores propios en la consola que el sitio no controla. Filtro: se descarta un mensaje si `m.location().url` o `m.text()` contienen `challenges.cloudflare.com`; los `pageerror` del sitio se siguen juntando. Con esto, `expect(errors).toEqual([])` de este spec (C4 y C5) solo falla por errores del sitio, y las specs que ya usan `collectErrors` no cambian (no cargan Turnstile).

Los proyectos `desktop` (1280) y `mobile` (375) de `playwright.config.ts` corren todos. Si axe marca algo dentro del iframe de Turnstile (es de Cloudflare, no se puede arreglar acá), sumar a `expectNoSeriousA11y` un parámetro opcional `exclude?: string[]` y pasar `[".cf-turnstile"]` solo en este spec.

- [ ] **Step 2: Correr y ver que fallan**

Run: `direnv exec . npm run test:e2e -- e2e/anotate.spec.ts`
Expected: FAIL (404 en `/anotate`).

- [ ] **Step 3: Implementar** las cuatro páginas y el componente con las reglas de arriba.

- [ ] **Step 4: Correr los e2e**

Run: `direnv exec . npm run test:e2e`
Expected: PASS en `desktop` y `mobile`, sin violaciones serias de axe. Matar `workerd` y `astro preview` por PID.

- [ ] **Step 5: Revisión visual a 1440 y 2560 px**

Levantar el build de e2e con el backend falso: `direnv exec . bash -c 'CLOUDFLARE_ENV=e2e npx astro build'`, después en segundo plano `node e2e/fake-backend.mjs` y `direnv exec . npx astro preview --host 127.0.0.1 --port 4321`, y `curl -X POST http://127.0.0.1:4599/__scenario/with-next`. Con Playwright MCP, capturas de página completa de `/anotate`, `/anotate?error=telefono`, `/anotate/listo` a 1440x900 y 2560x1440, y de `/anotate` con el escenario `no-next`.
Expected: a 2560 px no queda más de media pantalla vacía; el flyer y el form van lado a lado; las líneas de texto corrido no pasan de un ancho de lectura; sin scroll horizontal a 375, 768 y 1024. Comparar con `/primera-vez` al mismo ancho. Borrar las capturas de `.playwright-mcp/` y matar los tres procesos por PID.

- [ ] **Step 6: Commit**

```bash
git add src/pages/anotate src/components/AnotateResult.astro e2e/anotate.spec.ts e2e/helpers.ts
git commit -m "feat: /anotate page with the open alter and the form, and its result pages"
```

### Task C5: Backend y siteverify falsos, e2e de envío

**Files:**
- Modify: `e2e/fake-backend.mjs`
- Modify: `e2e/fixtures.mjs`
- Modify: `e2e/helpers.ts`
- Modify: `e2e/anotate.spec.ts`

**Interfaces:**
- Consumes: `/api/anotate` (C3), `/anotate` (C4), vars de `env.e2e` (C2).
- Produces, en el backend falso (127.0.0.1:4599):
  - `POST /integrations/registrations`: responde según el modo de solicitudes y guarda el último pedido (`authorization` y cuerpo JSON).
  - `POST /__registration/<accept|closed|invalid-phone|down>`: cambia el modo (por defecto `accept`). `accept` da 202 sin cuerpo; `closed`, 409 `{"detail":"registration_closed"}`; `invalid-phone`, 422 `{"detail":"invalid_phone"}`; `down`, 503.
  - `GET /__last-registration`: `{ authorization, body }` o `null`.
  - `POST /siteverify`: responde según el modo de Turnstile, con las respuestas reales de las claves de prueba (registradas el 2026-12-10): `pass` da `{"success":true,"challenge_ts":"<ahora>","hostname":"example.com","error-codes":[],"metadata":{"result_with_testing_key":true}}`; `fail` da `{"success":false,"error-codes":["invalid-input-response"],"messages":[],"metadata":{"result_with_testing_key":true}}` (lo que devuelve el secret `2x0000000000000000000000000000000AA`).
  - `POST /__turnstile/<pass|fail>` (por defecto `pass`).
  - `POST /__scenario/<name>` vuelve a poner los modos de solicitudes y Turnstile en su valor por defecto, para que un test no herede el modo de otro.
- Consumes: `collectErrors` con el filtro de `challenges.cloudflare.com` (C4).
- Produces, en `e2e/helpers.ts`: `setRegistrationMode(request, mode)`, `setTurnstileMode(request, mode)`, `lastRegistration(request)`, y `postAnotate(request, fields, ip)` que hace el POST directo con `Origin: http://127.0.0.1:4321` (sin ese header, `checkOrigin` de Astro responde 403), `CF-Connecting-IP: ip` y `maxRedirects: 0`, y devuelve `{ status, location }`.

Por qué un siteverify falso: el siteverify real con el secret de prueba `1x...AA` acepta cualquier token (probado el 2026-12-10 con un token inventado: `success: true`), y un build tiene un solo secret, así que con claves de prueba reales no se pueden probar el caso que pasa y el que falla en la misma corrida. El falso reproduce lo que devuelven las dos claves de prueba. El widget del navegador sí usa la sitekey de prueba real (`1x00000000000000000000AA`) y carga `api.js` de `challenges.cloudflare.com`.

Límite en e2e: `limit: 3, period: 60` por IP y los tests corren uno detrás de otro (`workers: 1`), así que **cada test usa su propia IP** en `CF-Connecting-IP` (miniflare respeta el header si viene puesto: `entry.worker.js` solo lo completa si falta). En los tests con navegador, poner el header solo en el POST: `page.route("**/api/anotate", (r) => r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip } }))`, no con `setExtraHTTPHeaders`, que lo mandaría también a Cloudflare.

- [ ] **Step 1: Tests que fallan** (en `e2e/anotate.spec.ts`)

```ts
test("enviado: el form lleva a /anotate/listo y el backend recibe el pedido", async ({ page, request }) => {
  await setScenario(request, "with-next");
  // page.route con IP 10.0.1.1
  const errors = collectErrors(page);   // ya filtra challenges.cloudflare.com (C4)
  await page.goto("/anotate");
  await page.getByLabel(/alias/i).fill("Luna");
  await page.getByLabel(/teléfono/i).fill("11 1234-5678");
  await page.getByLabel(/reglas/i).check();
  await page.getByLabel(/18/).check();
  await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue("", { timeout: 15_000 });
  await page.getByRole("button", { name: /enviar|pedir/i }).click();
  await expect(page).toHaveURL(/\/anotate\/listo$/);
  const last = await lastRegistration(request);
  expect(last.authorization).toBe("Bearer vnt_e2e_not_a_real_token");
  expect(last.body).toEqual({ meetup_id: NEXT.id, alias: "Luna", phone: "+541112345678",
    referred_by: null, accepted_rules: true, confirmed_adult: true });
  expect(errors).toEqual([]);
});
test("alter que cambió: 409 lleva a /anotate/cerrado", ...);   // setRegistrationMode closed; postAnotate -> 303 /anotate/cerrado
test("número inválido: 422 vuelve al form", ...);                // invalid-phone -> /anotate?error=telefono
test("backend caído: /anotate/error", ...);                       // down -> /anotate/error, y la página dice "probá más tarde"
test("Turnstile inválido: vuelve al form y no llama al backend", ...); // setTurnstileMode fail -> /anotate?error=turnstile; lastRegistration null
test("límite: el cuarto envío en un minuto se frena", ...);      // misma IP 10.0.9.9: 3 veces /anotate/listo, la cuarta /anotate?error=limite
test("campo faltante: vuelve al form sin llamar al backend", ...); // sin mayor -> /anotate?error=mayor
test("POST de otro origen: 403", ...);                            // Origin https://evil.example -> 403
test("sin alter abierto: el form no aparece", ...);               // no-next, cubierto en C4; acá solo el POST con un meetup_id viejo da lo que diga el backend falso
```

El test de privacidad de `home-next.spec.ts` ("el HTML no tiene datos de ubicación") se repite para `/anotate`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `direnv exec . npm run test:e2e -- e2e/anotate.spec.ts`
Expected: FAIL (el backend falso no tiene las rutas nuevas).

- [ ] **Step 3: Implementar** las rutas y modos del backend falso y los helpers.

- [ ] **Step 4: Correr todo**

Run: `direnv exec . npm run test:e2e`
Expected: PASS en `desktop` y `mobile`; el test del límite pasa también corriendo el spec dos veces seguidas (`npx playwright test e2e/anotate.spec.ts --repeat-each=2` después de `CLOUDFLARE_ENV=e2e npx astro build`), lo que prueba que las IPs no se pisan. Matar `workerd` y `astro preview` por PID.

- [ ] **Step 5: Commit**

```bash
git add e2e/fake-backend.mjs e2e/fixtures.mjs e2e/helpers.ts e2e/anotate.spec.ts
git commit -m "test: e2e for /anotate with a fake backend and a fake siteverify"
```

### Task C6: Docs, Preview y verificación final

**Files:**
- Modify: `docs/decisiones.md`
- Modify: `CLAUDE.md` ("Where things live" y "Traps and practices")
- Modify: `README.md` (si lista las páginas)

- [ ] **Step 1: `docs/decisiones.md`**, entrada nueva al final ("/anotate en el sitio", con fecha): siteverify falso en e2e y por qué; `TURNSTILE_HOSTNAMES` con `example.com` en Previews y e2e; el form vuelve vacío tras un error (privacidad); límite con fail open; los textos provisorios que falta revisar; la home y el pie no linkean a `/anotate` hasta que el usuario decida (ver notas).

- [ ] **Step 2: `CLAUDE.md`**: en "Where things live", `src/pages/anotate/`, `src/pages/api/anotate.ts`, `src/lib/anotate.ts`, y que `loadAlters` devuelve `{ alters, source }`. En "Traps and practices", grupo "Testing and checking", estos bullets:
  - "Turnstile's test secret `1x0000000000000000000000000000000AA` accepts any token, not only the dummy one, and siteverify answers `hostname: "example.com"`. To test a failing Turnstile, use the fake siteverify (`POST /__turnstile/fail`), and keep `example.com` only in the `previews` and `env.e2e` hostnames."
  - "Direct POSTs to `/api/anotate` in e2e need `Origin: http://127.0.0.1:4321` (Astro `checkOrigin` answers 403 without it) and a `CF-Connecting-IP` of their own, or the rate limit (3 per minute) leaks between tests."

- [ ] **Step 3: Verificación completa**

Run: `direnv exec . npm run check && direnv exec . npm run test:run && direnv exec . npm run test:e2e && direnv exec . npm run build`
Expected: todo en verde. `git grep -n "COPY PROVISORIO"` lista los textos para la revisión del usuario.

- [ ] **Step 4: Commit y PR**

```bash
git add docs/decisiones.md CLAUDE.md README.md
git commit -m "docs: /anotate in decisions, where things live and traps"
```

Abrir la PR de `feat/anotate` contra `main` (no mergear). Cuando la Parte A esté en `main` del backend, regenerar los tipos desde ahí (`direnv exec . npm run generate:api`, sin `OPENAPI_SOURCE`); si `src/api/types.ts` cambia, correr la verificación del Step 3 y commitear `chore: regenerate API types from backend main`.

- [ ] **Step 5: Preview de la PR**

En el log del job "Create or update the Preview", ninguna advertencia de bindings faltantes. En la URL de la Preview: `/anotate` con el alter abierto real (si hay) y el widget de prueba; un envío completo termina en `/anotate/error` con "Esta vista previa no envía pedidos", y `wrangler tail` o los logs del Worker muestran `anotate.no_token` sin datos del form. Ninguna solicitud nueva en Velvet.

- [ ] **Step 6: Antes de mergear** (con confirmación del usuario): Velvet con la pestaña Solicitudes en producción, runbook de C2 Step 6 completo (sitekey real en `wrangler.jsonc`, los dos secrets cargados), copy revisado. Después del deploy: `curl -s -o /dev/null -w '%{http_code}\n' https://club-vanta.com/anotate` da 200, y un pedido real de prueba (con un número del staff) aparece como pendiente en Velvet y se rechaza.

---

## Notas para el integrador

1. **Link a `/anotate` desde la home o el pie:** el spec no lo pide (sección 7 solo describe la página). No se agrega; queda para el usuario. Sin link, la página solo se encuentra si alguien la comparte.
2. **"Funciona sin JavaScript":** el sitio no agrega JS propio y el form es un POST normal con redirección, pero Turnstile necesita JS para generar el token: sin JS, el envío vuelve con `?error=turnstile`. La página lo avisa con `<noscript>`. La mejora "sin recarga" con JS del spec es opcional ("se puede") y no entra en este plan.
3. **Vars que el contrato no lista:** además de `TURNSTILE_SITE_KEY`, el Worker usa `TURNSTILE_HOSTNAMES` (en las tres configs), `TURNSTILE_SECRET_KEY` como var con la clave de prueba en `previews` y `env.e2e`, y en `env.e2e` `TURNSTILE_VERIFY_URL` y un `ALTERS_API_TOKEN` falso. Motivo: con clave de prueba siteverify devuelve `hostname: "example.com"`, así que el hostname esperado no puede ser siempre el del sitio. No se renombró nada del contrato.
4. **Orden de despliegue con el backend:** `toPublicAlter` acepta que falten `id` y `accepts_registrations` (C1), así que si el sitio llegara antes que la Parte A la home y `/alters` siguen mostrando alters y `/anotate` muestra el bloque sin fecha abierta. El orden del spec (backend, Velvet, sitio) sigue valiendo por Velvet: sin la pestaña Solicitudes nadie ve los pedidos.
5. **`namespace_id` 1001, 1002 y 1003** son únicos por cuenta; los otros Workers de la cuenta (`cocktail-worker`, `docs`, `portfolio`) no están en este repo y no se pudo ver si usan alguno. Si comparten número, comparten contador (doc de rate limiting). Revisarlo antes de mergear.
6. **`ratelimits` dentro de `previews`:** la doc de Previews lista vars y bindings de datos para ese bloque, pero no menciona `ratelimits`. El spec pide repetirlo; C6 Step 5 verifica en el log de la Preview que no falte. Si Wrangler lo rechaza ahí, la Preview queda sin límite: no llama al backend, así que el riesgo es bajo.
7. **`secrets.required` en `wrangler.jsonc`** haría fallar el deploy si falta un secret (https://developers.cloudflare.com/workers/wrangler/configuration/#secrets-configuration-property), pero no está claro cómo interactúa con `wrangler preview` (las Previews no tienen `ALTERS_API_TOKEN` a propósito). No se usa; el runbook verifica con `wrangler secret list`.
8. **Teléfono partido en código y número:** el spec dice "teléfono (con código de país; por defecto +54)". El plan lo resuelve con dos campos (`codigo` con `+54` y `telefono`); el Worker los une y el backend normaliza. Es una decisión de UI que el usuario puede cambiar en la revisión de copy.

### Task C7: La regla de mazmo cambia con `/anotate`

El club decidió (2026-12-10) cambiar la regla que prohíbe participar sin perfil de mazmo. El cambio sale en la misma PR que `/anotate`, nunca antes: sin el form, la regla nueva prometería algo que no existe. La regla y el carnet ya están aprobados; el párrafo de `/primera-vez` queda `COPY PROVISORIO` hasta que lo apruebe el usuario.

**Files:**
- Modify: `src/pages/reglas.astro:42` (la regla)
- Modify: `src/pages/primera-vez.astro:22` (lista "No") y `:88-94` ("¿Cómo me anoto?")
- Modify: `src/components/Carnet.astro:29-33` (casilla "Perfil en mazmo")
- Modify: `docs/reglas-v0.2.md` (nota arriba de la transcripción: la regla de la línea 17 cambió el 2026-12-10, con el texto nuevo; la transcripción del PDF no se toca)
- Test: los e2e que ya cubren `/reglas`, `/primera-vez` y la home (`grep -rn "perfil" e2e tests`), ajustados al texto nuevo.

**Texto propuesto (provisorio):**
- Regla (aprobada por el usuario el 2026-12-10, va tal cual): "Para participar hay que tener perfil en mazmo.net, o pedir tu lugar en club-vanta.com/anotate y que el staff lo apruebe."
- `/primera-vez`, "¿Cómo me anoto?": se mantiene el párrafo de mazmo y se suma: "Si no tenés mazmo, pedí tu lugar en `/anotate` (link). El staff revisa cada pedido y, si va, te escribe por WhatsApp."
- `/primera-vez`, lista "No": se saca "Venir sin perfil en mazmo." Si la grilla queda despareja con cinco ítems, se revisa a 375, 1440 y 2560 px; no se inventa un ítem nuevo.
- Carnet (aprobado por el usuario el 2026-12-10, va tal cual): "Perfil en mazmo" pasa a "Anotado"; la línea chica, "Por mazmo o por club-vanta.com/anotate".

- [ ] **Step 1:** ajustar los tests e2e al texto nuevo y verlos fallar (`direnv exec . npm run test:e2e`).
- [ ] **Step 2:** cambiar los cuatro archivos.
- [ ] **Step 3:** `npm run check`, `test:run`, `test:e2e`, `build`; captura de `/reglas`, `/primera-vez` y la home a 375, 1440 y 2560 px.
- [ ] **Step 4:** commit `docs+site: rule on mazmo profile changes with /anotate`.
