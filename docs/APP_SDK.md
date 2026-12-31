# DeskWeb App SDK v1.1

Публичный контракт для приложений, которые не входят во встроенный набор
`src/apps/`. SDK v1 заморожен вместе с DeskWeb 1.0; версия 1.1.0 только
добавляет `.dapp`-расширения: `SDK_VERSION = "1.1.0"`, код возврата —
`src/sdk/index.ts` (он же публичный вход), контрактные тесты —
`tests/sdk-contract.test.ts`.

## Статус и совместимость

- **SDK 1.0.0 — стабильно с DeskWeb 1.0.0.** Всё, что экспортируется из
  `src/sdk/index.ts`, входит в стабильный контракт v1, кроме явно помеченного
  `@experimental`.
- **SDK 1.1.0 — additive-расширение к v1.** Восемь runtime-экспортов 1.0.0
  (`SDK_VERSION`, `SDK_MAJOR_VERSION`, `defineApp`, `registerExternalApp`,
  `listExternalApps`, `clearExternalApps`, `installExternalApps`,
  `ensureDeskWebGlobal`) сохранены без изменений сигнатур; добавлены только
  новые экспорты и необязательные поля. `SDK_MAJOR_VERSION` остаётся `1`.
- В пределах major-версии 1.x допустимы только совместимые (аддитивные)
  изменения: новые необязательные поля, новые методы сервисов, новые
  экспорты. Удаление или несовместимое изменение публичного поля/метода
  требует SDK 2.0.
- Помечено **experimental** и может измениться в минорном релизе:
  `AppContext.system` и типы `SystemApi`, `SystemWindow` (API системных
  приложений), а также дополнительные методы классов `Vfs`/`Shell` сверх
  документированных ниже. Само наличие `ctx.vfs` и `ctx.shell` в v1
  зафиксировано, но не все их внутренние методы входят в контракт.
- Версия SDK доступна в рантайме: `SDK_VERSION`/`SDK_MAJOR_VERSION` из
  `src/sdk` и `window.DeskWeb.version` на хост-странице.
- Формат данных 1.0 заморожен: снапшот VFS v2, настройки v3, раскладка WM v2,
  реестр профилей `deskweb.profiles.v1`. Существующие ключи и БД Default-профиля
  сохраняются; миграции выполняются автоматически (подробности —
  `docs/ARCHITECTURE.md`).

## Что добавлено в 1.1

Все новые значения и типы доступны из `src/sdk`:

| Экспорт | Назначение |
| --- | --- |
| `parseDappManifest(value)` | валидировать manifest `.dapp`, вернуть защитную копию |
| `parseDappPackage(input)` | разобрать JSON/ZIP `.dapp` (строка, `ArrayBuffer`, `Uint8Array`) |
| `loadSandboxApp(pkg)` | установить пакет или обновить установленный до строго более новой версии через активный `DappRuntime` |
| `installExternalDappPackages(scope?)` | забрать очередь `window.DeskWeb.packages`/`registerPackage` и установить пакеты |
| `getDappPermissionBridge(appId)` | получить мост разрешений приложения или `null`, если runtime/приложение ещё недоступны |
| `DappSdkError` | ошибка SDK с кодом `runtime-unavailable` (операция вызвана до готовности runtime) |
| `DAPP_RPC_METHODS` | замороженный whitelist RPC-методов sandbox-моста |
| типы `DappManifest`, `DappPackage`, `DappPackageFormat`, `DappPermission`, `InstalledDapp`, `DappPermissionBridge`, `DeskWebDappBridge`, `DeskWebDappEvent`, `DappRpcMethod`, `DappSdkErrorCode` | публичные типы для `.dapp` и моста |

### `.dapp` как приложение SDK

```ts
import {
  getDappPermissionBridge,
  loadSandboxApp,
  parseDappPackage,
} from "../src/sdk";

const pkg = await parseDappPackage(untrustedJsonOrBytes);
const installed = await loadSandboxApp(pkg); // после boot, когда runtime готов
const bridge = getDappPermissionBridge(installed.id);

const pending = bridge?.request() ?? []; // НЕ выдаёт права
// Только после явного согласия пользователя:
await bridge?.grant(pending);
```

`loadSandboxApp` использует тот же профильный реестр, песочницу и проверки,
что Settings: повторная загрузка того же id идёт через `update` и требует
более новую SemVer-версию. Ошибки валидации/реестра пробрасываются с их
`code` (`DappPackageError`, `DappRegistryError`); если runtime ещё не
опубликован, это `DappSdkError` с `code: "runtime-unavailable"`.

Пакет можно поставить в очередь до завершения boot — как и v1-приложения:

```js
window.DeskWeb = {
  packages: [parsedPackageObject],
  // или: window.DeskWeb.registerPackage(parsedPackageObject)
};
```

`ensureDeskWebGlobal()` (идемпотентно) добавляет `packages` и
`registerPackage`, не перетирая существующие `apps`/`registerApp`. После
открытия runtime main вызывает `installExternalDappPackages()`; валидные
пакеты устанавливаются, ошибки логируются и не ломают запуск. Очередь
опустошается, как `apps` у v1.

Готовый пакет-пример — [`examples/sandbox-hello.dapp.json`](../examples/sandbox-hello.dapp.json)
(JSON-контейнер, entry читает `README.TXT` через `window.deskweb.request`),
хост-загрузчик — [`examples/load-sandbox-app.ts`](../examples/load-sandbox-app.ts).
Оба используют только публичный вход; формат описан в `docs/DAPP_FORMAT.md`,
изоляция и RPC — в `docs/DAPP_SANDBOX.md`.

### Мост разрешений

`getDappPermissionBridge(appId)` возвращает объект с `appId` и методами:

- `request(permissions?)` / `pending()` — только список ожидающих разрешений,
  без выдачи;
- `granted()`, `isGranted(permission)`;
- `grant(permissions)` — явное согласие; можно выдать только запрошенное
  manifest право; ошибка записи не оставляет грант;
- `deny(permissions)`, `revoke(permission)`, `revokeAll()`;
- `subscribe(listener)` — изменения `{ appId, reason, granted, revoked, current }`
  только для этого приложения.

Мост вызывает тот же `DappPermissionManager`, что и RPC-broker; выдача или
отзыв сразу действуют на следующий вызов из iframe. `network` не выводится из
других прав и требует явного `grant(["network"])` после запроса manifest.

### `window.deskweb` внутри sandbox-приложения

Для кода внутри `.dapp` SDK экспортирует типы `DeskWebDappBridge` и
`DeskWebDappEvent` и описывает глобальный `window.deskweb` (только в iframe):

```js
const result = await window.deskweb.request("vfs.readFile", {
  path: "C:\\DOCS\\README.TXT",
});
const off = window.deskweb.on(({ name, payload }) => {
  if (name === "args") console.log(payload);
});
console.log(window.deskweb.appId, window.deskweb.protocolVersion);
```

Методы — из `DAPP_RPC_METHODS`; аргументы и события описаны в
`docs/DAPP_SANDBOX.md`. Объект заморожен хостом; прямые DOM/`localStorage`/
`fetch` хоста из iframe недоступны, а сеть идёт только через разрешённый
`network.fetch`.

## Публичный вход

```ts
import {
  SDK_VERSION,
  defineApp,
  registerExternalApp,
  type AppContext,
  type AppDefinition,
  type AppInstance,
} from "../src/sdk";
```

Минимальное приложение:

```ts
import { defineApp, registerExternalApp } from "../src/sdk";

export const helloApp = defineApp({
  id: "hello",
  title: "Hello",
  icon: "★",
  defaultSize: { w: 320, h: 200 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-hello";
    const button = document.createElement("button");
    button.className = "app-button";
    button.textContent = "Hello";
    button.addEventListener("click", () => {
      void ctx.dialogs.alert({ message: "Hello from an external app!" });
    });
    root.append(button);
    return { root };
  },
});

registerExternalApp(helloApp);
```

Готовый шаблон, который использует `ctx.storage` и `ctx.dialogs`, — в
[`examples/hello-sdk-app.ts`](../examples/hello-sdk-app.ts). Он импортирует
только публичный вход `../src/sdk`; это проверяется контрактным тестом.

## Регистрация

Есть два пути:

1. **Собранный модуль** — импортировать его до `runBoot`/`wm.mount()` и
   вызвать `registerExternalApp(definition)`.
2. **Скрипт хост-страницы** — до завершения загрузки DeskWeb вызвать:

   ```js
   window.DeskWeb.registerApp({
     id: "hello",
     title: "Hello",
     icon: "★",
     defaultSize: { w: 320, h: 200 },
     create(ctx) {
       /* ... */
     },
   });
   ```

   `index.html` создаёт очередь `window.DeskWeb.apps` ещё до загрузки
   основного модуля. Во время `onReady` DeskWeb вызывает
   `installExternalApps(apps)` и регистрирует все валидные определения.
   `ensureDeskWebGlobal(window)` идемпотентно создаёт хук и публикует
   `window.DeskWeb.version`.

Приложения из внешнего реестра попадают в Start menu (после встроенных,
кроме About) и доступны из shell через `run <app-id>` в GUI-режиме.
Идентификатор с тем же `id`, что и у встроенного приложения, отклоняется:
встроенные приложения имеют приоритет. Некорректные определения из
хост-очереди пропускаются с предупреждением в консоли и не блокируют запуск.

## AppDefinition

| Поле | Тип | Обязательно | Назначение |
| --- | --- | --- | --- |
| `id` | `string` | да | `[a-z0-9][a-z0-9._-]*`, уникальный |
| `title` | `string` | да | Заголовок окна и пункта Start menu |
| `icon` | `string` | да | Эмодзи/символ иконки |
| `defaultSize` | `{ w, h }` | да | Стартовый размер окна, положительный |
| `minSize` | `{ w, h }` | нет | Минимальный размер при resize, положительный |
| `resizable` | `boolean` | нет | Разрешить изменение размера |
| `singleton` | `boolean` | нет | Повторный запуск фокусирует окно |
| `storageNamespace` | `string` | нет | Полный префикс ключей, оканчивается на `.`; по умолчанию `deskweb.app.<id>.` |
| `create(ctx)` | `(AppContext) => AppInstance` | да | Создаёт UI приложения |

`defineApp(definition)` проверяет обязательные поля и возвращает то же
определение; ошибки валидации — `TypeError` с понятным сообщением.

## AppInstance

| Поле | Тип | Назначение |
| --- | --- | --- |
| `root` | `HTMLElement` | Корневой элемент, который хост монтирует в окно |
| `dispose?()` | `() => void` | Освободить подписки и таймеры при закрытии |
| `onFocus?()` | `() => void` | Окно получило фокус |
| `onBlur?()` | `() => void` | Окно потеряло фокус |
| `onArgs?(args)` | `(args: unknown) => void` | Аргументы запуска или повторное открытие singleton |
| `onLanguageChange?()` | `() => void` | Язык интерфейса сменился без reload |

`AppInstance` и его методы — стабильный контракт v1.

## AppContext

| Поле | Тип | Стабильность | Назначение |
| --- | --- | --- | --- |
| `apps` | `AppRegistry` | stable | Реестр приложений: `register`, `get`, `list` |
| `window` | `WindowHandle` | stable | Управление текущим окном |
| `storage` | `AppStorage` | stable | JSON-хранилище с неймспейсом приложения |
| `settings` | `AppSettingsService` | stable | Настройки, file associations, подписка, сбросы |
| `dialogs` | `AppDialogs` | stable | Модальные и файловые диалоги хоста |
| `bus` | `EventBus` | stable | Событийная шина (`on`/`off`/`emit`) |
| `vfs` | `Vfs` | stable (документированные методы) | Виртуальная файловая система |
| `shell` | `Shell` | stable (документированные методы) | DOS-shell |
| `system?` | `SystemApi` | **experimental** | Список/закрытие окон, рабочие столы, ярлыки рабочего стола (`createDesktopShortcut`, системные приложения) |

Стабильные сервисы v1:

- **`storage`** — `get<T>(key, fallback)`, `set<T>(key, value)`,
  `remove(key)`, `clear()`. Ключи изолированы неймспейсом приложения и
  профиля; данные пишутся в `localStorage` синхронно, при недоступном
  хранилище остаются в памяти на сессию.
- **`settings`** — `get()`, `update(patch)`, `setFileAssociation(extension,
  appId)`, `subscribe(listener)` (возвращает функцию отписки),
  `requestReload()`, `resetWindowLayout()`.
- **`dialogs`** — `confirm`, `alert`, `prompt`, `openFile`, `saveFile`.
  Promise-API; хост отвечает за клавиатуру (Enter/Escape/Tab), focus trap и
  ARIA-роли.
- **`window`** — `id`, `setTitle(title)`, `close()`, `minimize()`,
  `maximize()`, `restore()`, `focus()`, `getSize()`.
- **`bus`** — `on(event, handler)`, `off(event, handler)`, `emit(event,
  payload)`.

## Файловые диалоги и file handlers

```ts
const path = await ctx.dialogs.openFile({ startPath: "C:\\DESKWEB" });
if (path !== null) {
  // путь уже проверен на существование; приложение нормализует его через VFS
}

const target = await ctx.dialogs.saveFile({
  title: "Save as",
  startPath: "C:\\DESKWEB\\DOCS\\DRAWING.PNG",
});
```

`openFile` возвращает `null` при отмене и не пропускает несуществующие файлы
или папки. `saveFile` разрешает новый путь, но не позволяет сохранить поверх
папки. Оба диалога поддерживают `title`, `message`, `startPath` и `pathAria`;
клавиатура (Enter/Escape/Tab) и ARIA-роли обеспечиваются хостом. Для
встроенных приложений можно передать `anchor` (куда монтировать оверлей) и
`classPrefix` (совместимый префикс классов), но сторонним приложениям это не
требуется. Опции диалогов (`ConfirmDialogOptions`, `AlertDialogOptions`,
`PromptDialogOptions`, `FileDialogOptions`, `DialogPresentation`) и типы
`AppStorage`, `AppSettingsService`, `AppDialogs`, `DeskwebSettings` входят в
публичные экспорты v1.

Внешнее приложение может быть обработчиком расширений. После регистрации его
`id` становится известен настройкам (DeskWeb вызывает `registerKnownAppIds`
для всех установленных приложений), после чего назначение работает через
`ctx.settings.setFileAssociation("ext", "my-app")` или Settings → File
associations. Открытие файла передаёт `{ path }` в `onArgs`/аргументы
запуска, если приложение объявлено singleton, или создаёт новый экземпляр.
`registerExternalApp` + `installExternalApps` и файловые ассоциации покрыты
контрактным тестом и существующим E2E-сценарием 0.11.

## Правила

- Не обращайтесь к `localStorage`, ключам настроек и глобальным модалкам
  напрямую — используйте сервисы контекста.
- Очищайте подписки и таймеры в `dispose()`.
- После `onArgs` обновляйте уже открытое окно (для `singleton`-приложений).
- Стили приложений должны быть scoped под собственным классом-префиксом
  `.app-<id>`.
- Интерактивные элементы должны быть доступны с клавиатуры и иметь
  подписи/ARIA-роли; см. `docs/ACCESSIBILITY.md`.

## Контрактные тесты

`tests/sdk-contract.test.ts` фиксирует:

- точный список runtime-экспортов `src/sdk/index.ts`;
- сохранение всех восьми runtime-экспортов v1 и additive-список 1.1;
- семантическую версию SDK и её публикацию в `window.DeskWeb.version`;
- хук `window.DeskWeb.registerApp`/очередь `apps` и установку внешних
  приложений после встроенных;
- работу файловых ассоциаций для внешнего приложения;
- что `examples/hello-sdk-app.ts` импортирует только публичный вход,
  регистрируется и создаёт рабочий экземпляр через `AppContext`.
- разбор `examples/sandbox-hello.dapp.json`, `loadSandboxApp`, мост
  разрешений (`request` → `grant` → `revoke`) и очередь
  `window.DeskWeb.registerPackage`/`installExternalDappPackages`;

При намеренном изменении публичного контракта обновляйте и тест, и этот
документ, и `CHANGELOG.md`; для несовместимого изменения — поднимайте
`SDK_MAJOR_VERSION` и `SDK_VERSION`.
