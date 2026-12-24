# Песочница `.dapp` и RPC-broker

Статус: шаг 4 вехи 1.1 (UI добавлен на шаге 5, публичный SDK 1.1 — на шаге 6).
`DappRuntime` подключает установленные `.dapp` к оконному менеджеру; код
пакета исполняется только в iframe с opaque origin. Установка и выдача прав —
Settings → Applications (`docs/DAPP_MANAGEMENT.md`), загрузка и мост
разрешений из кода — `docs/APP_SDK.md`.

## Изоляция

Для каждого окна `.dapp` создаётся iframe:

```html
<iframe
  sandbox="allow-scripts"
  referrerpolicy="no-referrer"
  srcdoc="...">
</iframe>
```

В `sandbox` намеренно **нет** `allow-same-origin`, `allow-top-navigation`,
`allow-popups`, `allow-forms` и `allow-modals`. Origin документа — `"null"`.
Поэтому iframe не может читать DOM родителя, `localStorage`, cookies или
объекты хоста; `localStorage` в opaque origin выбрасывает `SecurityError`.
Родитель также не читает DOM iframe.

Хост принимает `message` только при одновременном выполнении условий:

- `event.source === iframe.contentWindow`;
- `event.origin === "null"`;
- корректный конверт `{ protocol: "deskweb.dapp.rpc", version: 1 }`.

## CSP и документ

`buildDappSandboxDocument()` разбирает HTML entry через `DOMParser` (без
исполнения), вставляет meta CSP и bootstrap до первого скрипта приложения.
CSP:

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
img-src data:; font-src data:; media-src data:; connect-src 'none';
frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'
```

`'unsafe-eval'` отсутствует. Все `connect-src`/`frame-src`/`object-src`
запрещены: прямой `fetch`, XHR, WebSocket, внешние скрипты/картинки/стили,
вложенные frame/object и форма не работают даже при выданном `network`.
Сеть доступна только через разрешённый broker-метод `network.fetch`.

Подготовка документа:

- локальные `script[src]` встраиваются как inline-код; `</script` внутри кода
  экранируется, чтобы он не мог закрыть тег;
- локальные `link[rel=stylesheet]` заменяются на `<style>`, `</style`
  экранируется;
- локальные `img[src]` переводятся в `data:` URL; `srcset` удаляется;
- внешние/отсутствующие скрипты, стили, иконки и `img src` удаляются;
- `meta[http-equiv=refresh]`, `base`, вложенные `iframe/object/embed`
  удаляются.

Относительные ссылки разрешаются относительно каталога entry внутри пакета;
выход за корень пакета запрещён. Поддерживаются обычные (classic) локальные
скрипты, локальный CSS и изображения. Динамические ES-импорты и
`audio`/`video`-файлы из пакета автоматически не встраиваются; для них
потребуется расширение сборщика/протокола. Данные из VFS можно получить
через broker и создать Blob URL внутри iframe.

## Мост `window.deskweb`

Bootstrap определяет замороженный (`Object.freeze`, non-writable,
non-configurable) объект внутри iframe:

```js
window.deskweb.appId;            // "notes-plus"
window.deskweb.protocolVersion;  // 1
window.deskweb.methods;          // замороженный whitelist
window.deskweb.request(method, params); // Promise
window.deskweb.on(({ name, payload }) => {}); // события хоста
```

Bootstrap отправляет `ready`, а затем запросы:

```json
{
  "protocol": "deskweb.dapp.rpc",
  "version": 1,
  "kind": "request",
  "id": 1,
  "method": "vfs.readFile",
  "params": { "path": "C:\\DOCS\\README.TXT" }
}
```

Ответ: `{ kind: "response", id, ok, result | error: { code, message } }`.
События хоста: `{ kind: "event", name, payload }`; сейчас отправляются
`args`, `focus`, `blur`, `language`. События до `ready` буферизуются (не
более `DAPP_RPC_EVENT_QUEUE_LIMIT = 64`). Bootstrap проверяет, что
входящее сообщение пришло от `parent`; хост отвечает только после проверки
source/origin. `srcdoc` в opaque-origin iframe получает ответы через
`target.postMessage(..., "*")`, но только в уже проверенный `contentWindow`.

## Whitelist методов

Метод вне списка → `method-not-allowed`. Аргументы — plain-объект с точным
набором ключей; лишний/отсутствующий/неверный тип → `invalid-params`.
Внутри обработчиков вызываются сервисы из `guardDappServices`, поэтому
каждый запрос проходит проверку разрешения и отзыв действует немедленно.

| Группа | Методы |
| --- | --- |
| VFS | `vfs.readFile`, `vfs.readBinary`, `vfs.readBlob`, `vfs.exists`, `vfs.stat`, `vfs.ls`, `vfs.writeFile`, `vfs.writeBinary`, `vfs.mkdir`, `vfs.rm`, `vfs.copy`, `vfs.move`, `vfs.normalize`, `vfs.exportJson`, `vfs.importJson`, `vfs.clear` |
| Storage | `storage.get`, `storage.set`, `storage.remove`, `storage.clear`, `storage.getVersion` |
| Dialogs | `dialogs.confirm`, `dialogs.alert`, `dialogs.prompt`, `dialogs.openFile`, `dialogs.saveFile` |
| Clipboard | `clipboard.readText`, `clipboard.writeText` |
| Notifications | `notifications.show` |
| Network | `network.fetch` |

Особенности аргументов:

- `vfs.writeBinary.content` — только `ArrayBuffer`, `Uint8Array` или `Blob`;
  `options.mime` — строка.
- `vfs.rm.recursive` — boolean; `vfs.copy/move` требуют `{ src, dst }`.
- Options диалогов ограничены строками `title`, `message`, `startPath`,
  `pathAria`, `okLabel`, `cancelLabel`, `defaultValue` по типу диалога;
  `anchor`/`classPrefix` из sandbox запрещены.
- `network.fetch` принимает только абсолютный `http:`/`https:` URL и
  `init` из `method` (`GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS`), `headers`
  (строки или пары строк), `body` (строка), `redirect` и `credentials`.
  Ответ возвращается как `{ status, statusText, ok, url, headers, body }`;
  тело — текст не более `DAPP_RPC_MAX_NETWORK_BODY_BYTES = 1 МиБ`.
- `storage.migrateTo` в RPC не входит: миграции — функции хоста, а не
  передаваемые из iframe значения.

Ошибки хоста не раскрывают stack: известные `DappRpcError`,
`DappPermissionError` и ошибки сервисов с `{ code, message }` передаются
кодом/сообщением; прочие превращаются в `rpc-failed` с общим текстом.

## DappRuntime и WM

`DappRuntime.open({ apps, vfs, notify, onAppsChanged })` открывает профильные
registry и permission manager и подписывается на изменения реестра. В
`main.ts` WM и shell создаются сразу (без ожидания IndexedDB), затем runtime
открывается асинхронно. Включённые установленные `.dapp` попадают в
`AppRegistry` как обычные `AppDefinition` (`title`/`icon` из manifest, окно
600×420, singleton, resizable); `onAppsChanged` вызывает
`wm.refreshApps()` → `StartMenu.refreshApps()`, поэтому список обновляется и
после install/update/enable без reload.

- `install`/`update`/`enable` сразу перерегистрируют определение в
  `AppRegistry`;
- `createInstance` повторно проверяет `enabled` и установленность: после
  `disable`/`uninstall` старая запись AppDefinition не создаёт iframe, а
  показывает сообщение об ошибке;
- существующий app id из host-кода имеет приоритет: sandbox-определение с
  тем же id не регистрируется;
- `notify` идёт в `WindowManager.notify()` (toast); `arguments`/язык/focus
  передаются событиями; `dispose` снимает listener, закрывает broker и
  удаляет iframe.
- `DappRuntime.open` может завершиться ошибкой IndexedDB — main продолжает
  работу без sandbox (предупреждение в консоли), shell/WM не блокируются.

Встроенные приложения и существующие `registerExternalApp`/`window.DeskWeb`
не изменены и работают в host-контексте, как в v1. Публичный API песочницы
появится в SDK 1.1 (шаг 6).

## Ограничения шага

- Запрос прав при первом RPC-вызове не всплывает автоматически: пользователь
  явно отмечает нужные права в Settings; невыданное право даёт
  `permission-denied`.
- `window.deskweb` пока не даёт управлять окном, файловыми миграциями или
  подписками на изменения разрешений; это аддитивные расширения шага 6.

## Проверки

- `tests/dapp-sandbox.test.ts` — сборка документа (CSP, inline-ресурсы,
  экранирование, удаление внешних/опасных узлов), исполнение bootstrap в
  отдельном JSDOM-окне (request/response/error/events), broker (source,
  origin, протокол, дубликаты, ready-очередь, dispose), dispatcher
  (whitelist, аргументы, network), `DappRuntime` (AppDefinition, iframe
  `sandbox="allow-scripts"`, CSP, отказ после disable/uninstall).
- `tests/sdk.test.ts` — `StartMenu.refreshApps()` перестраивает список
  приложений после регистрации sandbox-приложения во время работы.
