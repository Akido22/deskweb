# DeskWeb App SDK

Публичный вход для приложений, которые не входят во встроенный набор
`src/apps/`: `src/sdk/index.ts`. Он экспортирует тип `AppDefinition`, сервисы
`AppContext` (`storage`, `settings`, `dialogs`, `bus`) и функции регистрации.

## Минимальное приложение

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

Готовый шаблон с использованием `ctx.storage` и `ctx.dialogs` лежит в
`examples/hello-sdk-app.ts`.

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

Приложения из внешнего реестра попадают в Start menu (после встроенных,
кроме About) и доступны из shell через `run <app-id>` в GUI-режиме.
Идентификатор с тем же `id`, что и у встроенного приложения, отклоняется:
встроенные приложения имеют приоритет.

## AppDefinition

| Поле | Тип | Обязательно | Назначение |
| --- | --- | --- | --- |
| `id` | `string` | да | `[a-z0-9][a-z0-9._-]*`, уникальный |
| `title` | `string` | да | Заголовок окна и пункта Start menu |
| `icon` | `string` | да | Эмодзи/символ иконки |
| `defaultSize` | `{ w, h }` | да | Стартовый размер окна |
| `minSize` | `{ w, h }` | нет | Минимальный размер при resize |
| `resizable` | `boolean` | нет | Разрешить изменение размера |
| `singleton` | `boolean` | нет | Повторный запуск фокусирует окно |
| `storageNamespace` | `string` | нет | Полный префикс ключей, оканчивается на `.`; по умолчанию `deskweb.app.<id>.` |
| `create(ctx)` | `(AppContext) => AppInstance` | да | Создаёт UI приложения |

`AppInstance`: `{ root, dispose?(), onFocus?(), onBlur?(), onArgs?(args), onLanguageChange?() }`.

## AppContext

- `vfs` — виртуальная файловая система.
- `shell` — DOS-shell.
- `apps` — реестр приложений.
- `window` — управление текущим окном.
- `system?` — список/закрытие окон (для системных приложений).
- `storage` — JSON-хранилище с неймспейсом приложения; не используйте
  `localStorage` напрямую.
- `settings` — чтение/обновление/подписка на настройки, file associations,
  сброс раскладки и запрос reload.
- `dialogs` — `confirm`, `alert`, `prompt` и файловые диалоги `openFile` /
  `saveFile` (Promise-API, хост-модалки с обзором VFS).
- `bus` — событийная шина (`on`/`off`/`emit`).

## Правила

- Не обращайтесь к `localStorage`, ключам настроек и глобальным модалкам
  напрямую — используйте сервисы контекста.
- Очищайте подписки и таймеры в `dispose()`.
- После `onArgs` обновляйте уже открытое окно (для `singleton`-приложений).
- Стили приложений должны быть scoped под собственным классом-префиксом
  `.app-<id>`.

## Файловые диалоги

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
требуется.
