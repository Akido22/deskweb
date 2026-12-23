# DeskWeb App SDK v1

Публичный контракт для приложений, которые не входят во встроенный набор
`src/apps/`. SDK v1 заморожен вместе с DeskWeb 1.0: `SDK_VERSION = "1.0.0"`,
код возврата — `src/sdk/index.ts` (он же публичный вход), контрактные тесты —
`tests/sdk-contract.test.ts`.

## Статус и совместимость

- **SDK 1.0.0 — стабильно с DeskWeb 1.0.0.** Всё, что экспортируется из
  `src/sdk/index.ts`, входит в стабильный контракт v1, кроме явно помеченного
  `@experimental`.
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
| `system?` | `SystemApi` | **experimental** | Список/закрытие окон, рабочие столы (системные приложения) |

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
- семантическую версию SDK и её публикацию в `window.DeskWeb.version`;
- хук `window.DeskWeb.registerApp`/очередь `apps` и установку внешних
  приложений после встроенных;
- работу файловых ассоциаций для внешнего приложения;
- что `examples/hello-sdk-app.ts` импортирует только публичный вход,
  регистрируется и создаёт рабочий экземпляр через `AppContext`.

При намеренном изменении публичного контракта обновляйте и тест, и этот
документ, и `CHANGELOG.md`; для несовместимого изменения — поднимайте
`SDK_MAJOR_VERSION` и `SDK_VERSION`.
