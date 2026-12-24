# Реестр установленных `.dapp` и хранилище приложений

Статус: шаг 2 вехи 1.1 (расширен на шагах 3–5). Модули `src/dapps/registry.ts` и
`src/dapps/app-storage.ts` реализуют профильный реестр и версионированное
хранилище. Реестр подключён к WM через `DappRuntime` и к Settings через
раздел Applications (`docs/DAPP_MANAGEMENT.md`), но сам не исполняет код
пакета: модель разрешений — `docs/DAPP_PERMISSIONS.md`, запуск в песочнице —
`docs/DAPP_SANDBOX.md`.

## Где хранится

У каждого профиля своя IndexedDB-база (не общая VFS-база):

| Профиль | Имя базы |
| --- | --- |
| Default | `deskweb-dapps` |
| Именованный `<id>` | `deskweb-dapps-profile-<id>` |

Имена возвращает `profileDappDbName()` из `src/profiles/store.ts`. При
удалении профиля `removeProfileData()` удаляет и эту базу. Текущая версия
схемы — `DAPP_DB_VERSION = 2`. Хранилища `objectStore`:

| Store | Ключ | Значение |
| --- | --- | --- |
| `apps` | `appId` | `InstalledDapp`: manifest, format, enabled, installedAt, updatedAt |
| `files` | `appId` | массив `[path, Uint8Array]` payload-файлов (без `manifest.json`) |
| `storage` | `deskweb.dapp.<appId>` | `{ version, values }` — JSON-данные приложения |
| `permissions` | `appId` | `{ version: 1, granted }` — выданные права (шаг 3) |

Установка, обновление, переключение enabled и удаление выполняются одной
IndexedDB-транзакцией. Кэш в памяти обновляется только после её завершения;
после перезагрузки `DappRegistry.create()` заново читает `apps` и проверяет
записи. Повреждённая запись метаданных пропускается с предупреждением, а
повреждённый payload при `getPackage()` даёт `corrupt-package`, а не
исполняется.

## Жизненный цикл

```ts
import { DappRegistry, parseDappPackage } from "../src/dapps";

const registry = await DappRegistry.create(); // активный профиль
const pkg = await parseDappPackage(untrustedBytes);
const installed = await registry.install(pkg);

await registry.disable(installed.id);
await registry.enable(installed.id);
await registry.update(await parseDappPackage(newerBytes));
const again = await registry.getPackage(installed.id);
const storage = registry.storage(installed.id);
await registry.uninstall(installed.id);
registry.dispose();
```

- `install(pkg)` — только новый id; пакет повторно валидируется, id встроенных
  приложений (`PINNABLE_APP_IDS`) зарезервированы. Приложение включается по
  умолчанию, `installedAt === updatedAt`.
- `update(pkg)` — тот же id должен быть установлен, новая версия строго выше
  по SemVer 2.0.0 (`compareDappVersions`; build-метаданные не влияют на
  порядок). `enabled`, `installedAt` и данные storage сохраняются; payload и
  manifest заменяются атомарно.
- `enable(id)` / `disable(id)` / `setEnabled(id, boolean)` — меняют только
  состояние и `updatedAt`; пакет и storage остаются.
- `uninstall(id)` — удаляет метаданные, payload, storage и гранты прав одной
  транзакцией; для отсутствующего id возвращает `false`.
- `get(id)`/`list()` возвращают защитные копии (без payload). `list()`
  включает и отключённые приложения, сортировка — по `installedAt`, затем id.
- `subscribe(listener)` уведомляет после успешных install/update/
  enable/disable/uninstall.
- `getPackage(id)` возвращает свежую `DappPackage` или `undefined`; payload
  проверяется на пути, лимиты, дубликаты и наличие `entry`.
- `storage(id)` выдаёт handle версионированного хранилища; каждая операция
  handle повторно проверяет, что приложение всё ещё установлено.
- `profileId` и `dbName` доступны только для чтения — по ним менеджер прав
  открывает то же профильное хранилище.

Ошибки реестра — `DappRegistryError` с `code`: `already-installed`,
`not-installed`, `not-newer`, `reserved-id`, `invalid-package`,
`invalid-argument`, `corrupt-package`, `storage-unavailable`, `storage-failed`.

## Per-app storage

`registry.storage(appId)` возвращает `DappStorage`:

```ts
await storage.set("draft", { text: "hello" }); // JSON-значение
const draft = await storage.get("draft", null);
await storage.remove("draft");
await storage.clear(); // данные очищены, версия схемы сохранена
const version = await storage.getVersion(); // по умолчанию 1
```

- **Namespace:** `deskweb.dapp.<appId>`; база уже профильная, поэтому
  одинаковый id в разных профилях и разные id в одном профиле изолированы.
- **Данные:** только JSON-совместимые значения; они клонируются через
  JSON round-trip, поэтому мутация исходного объекта/результата не меняет
  сохранённое. `undefined`, BigInt, циклы и несериализуемые объекты дают
  `invalid-value`.
- **Ключи:** `[A-Za-z0-9][A-Za-z0-9._-]{0,127}`; `constructor`, `prototype`,
  `__proto__` зарезервированы и отклоняются (`invalid-key`). В одной записи
  не более `DAPP_STORAGE_MAX_KEYS = 1024` ключей.
- **Версия:** запись отсутствует → `version = 1`, пустые values. `set/remove/
  clear` не меняют версию.
- **Migrations:** `migrateTo(target, steps)` явно применяет синхронные шаги
  `{ from, to, migrate(values) }` внутри одной readwrite-транзакции. Шаги
  идут цепочкой от текущей версии до target, могут перескакивать версии, но
  только вперёд. Нет шага → `no-migration`, откат вниз → `downgrade`, ошибка/
  не-plain-объект/Promise в результате → `migration-failed`; в этих случаях
  не записывается ни один шаг. Успех сохраняет target и все values атомарно.
- **Обновление пакета не запускает миграцию автоматически:** в manifest пока
  нет поля версии storage. Хост/SDK (шаг 6) вызывает `migrateTo` с явными
  шагами приложения. Данные при `update` сохраняются.

Ошибки хранилища — `DappStorageError` с `code`: `invalid-app-id`,
`invalid-key`, `invalid-value`, `invalid-version`, `limit-exceeded`, `not-installed`,
`corrupt-storage`, `downgrade`, `no-migration`, `migration-failed`,
`storage-failed`.

## Проверки

- `tests/dapp-registry.test.ts` — SemVer-порядок, install/update/enable/
  disable/uninstall, защита копий, резерв id, повторная валидация пакета,
  уведомления, reload, повреждённые данные и изоляция default/именованного
  профилей, удаление базы при удалении профиля.
- `tests/dapp-storage.test.ts` — namespace, JSON round-trip, ключи/значения,
  лимит ключей, изоляция приложений, сохранение после reload, многошаговые
  миграции, no-op/downgrade/ошибки/Promise и атомарный откат.
