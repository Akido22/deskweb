# Управление `.dapp` в Settings

Статус: шаг 5 вехи 1.1. Отдельного приложения-каталога нет: раздел
**Applications / Приложения** добавлен в существующее окно Settings
(`[data-settings-section="dapps"]`). Публичный SDK 1.1 — шаг 6, полный
E2E-прогон — шаг 7.

## Что умеет раздел

- **Установка из файла** — скрытый `input[type=file]` с кнопкой
  `.settings-dapps-file-button`; файл читается как `ArrayBuffer`, проходит
  `parseDappPackage()` и устанавливается либо обновляется, если этот id уже
  установлен.
- **Установка/обновление по URL** — поле `.settings-dapps-url` и кнопка
  `.settings-dapps-url-button` (или Enter в поле). Допускаются только
  `http:`/`https:`; загрузка идёт через `fetch(..., { credentials: "omit" })`.
  Для обновления нужна строго более новая версия пакета.
- **Список установленных** — `ul.settings-dapps-list`; каждая карточка
  `li.settings-dapp[data-app-id]` показывает иконку, название, id, версию,
  состояние, права и действия. Приложение остаётся в списке и при
  `enabled=false` (с пометкой). Пустой список показывает `.settings-dapps-empty`.
- **Открыть** — `.settings-dapps-open` отправляет `APP_OPEN_EVENT` в
  `kernelBus`; доступно только для включённого приложения.
- **Включить/отключить** — `.settings-dapps-toggle` вызывает
  `registry.disable()`/`enable()`. Отключённое приложение остаётся в списке,
  но не открывается; running-окно не закрывается принудительно.
- **Удалить** — `.settings-dapps-delete` сначала спрашивает подтверждение
  через host-диалог `ctx.dialogs.confirm()`, затем `registry.uninstall()`
  удаляет пакет, storage и гранты.
- **Права** — `fieldset.settings-dapp-permissions` с легендой; каждый
  запрошенный manifest permission — чекбокс
  `input.settings-dapp-permission-checkbox[data-permission="..."]` с
  подписью. Снятый чекбокс = нет гранта, установленный = явно выданное
  разрешение (`permissions.grant([permission])`). Никакое право не выдаётся
  автоматически при установке или запуске. Если прав нет, показывается
  `.settings-dapp-permissions-empty`.

Все действия пишут локализованный результат в общий `role="status"`
(`.settings-status`). Ошибки пакета, версии, хранилища, URL и сети
преобразуются в понятный EN/RU текст; stacktrace в UI не выводится.

## Связь с runtime

`src/dapps/runtime-instance.ts` — небольшой state hub для активного
`DappRuntime` (`setActiveDappRuntime`, `clearActiveDappRuntime`,
`setDappRuntimeUnavailable`, `getActiveDappRuntime`,
`getDappRuntimeState`, `subscribeDappRuntime`):

- `main.ts` публикует runtime после успешного `DappRuntime.open()`;
- при ошибке IndexedDB публикуется состояние `"unavailable"`;
- Settings подписан на state hub, а после появления runtime — на
  `registry.subscribe()` и `permissions.subscribe()`;
- при смене языка Settings пересоздаёт view, старые подписки снимаются в
  `dispose()`;
- при переключении профиля runtime очищается и `dispose()`-ится до reload.

Так UI и sandbox используют один и тот же in-memory кэш грантов: выдача права
через чекбокс сразу проходит в `DappPermissionManager.assert` при следующем
RPC-вызове, а снятие — сразу запрещает следующий вызов.

## i18n, клавиатура, ARIA

- Все видимые строки лежат в `src/i18n/namespaces/settings.ts` (EN и RU,
  ключи `settings.dapps.*`, `settings.dapps.permission.*`,
  `settings.dapps.status.*`, `settings.dapps.error.*`).
- Управление — нативные `button`, `input[type=file]`, `input[type=url]`,
  `input[type=checkbox]`, `fieldset/legend`, `label`; доступно с Tab,
  Space/Enter и экранным диктором.
- URL-поле обрабатывает Enter; кнопка выбора файла вызывает скрытый input.
- Список — семантический `ul/li`; у permissions есть `fieldset` и `legend`.
- Визуальный фокус обеспечивают существующие стили `.app-button` и
  `focus-visible`; новых нестандартных контролов с клавиатурой нет.

## Селекторы для E2E

| Селектор | Назначение |
| --- | --- |
| `[data-settings-section="dapps"]` | раздел Settings |
| `.settings-dapps-file` / `.settings-dapps-file-button` | установка из файла |
| `.settings-dapps-url` / `.settings-dapps-url-button` | установка/обновление по URL |
| `.settings-dapp[data-app-id]` | карточка приложения |
| `.settings-dapps-open` | открыть приложение |
| `.settings-dapps-toggle` | включить/отключить |
| `.settings-dapps-delete` | удалить |
| `.settings-dapp-permission-checkbox[data-permission]` | грант права |
| `.settings-dapp-permissions-empty` | приложение не запрашивает права |
| `.settings-dapps-empty` | список пуст |
| `.settings-dapps-disabled-note` | пометка отключённого приложения |

## Тесты

`tests/dapp-ui.test.ts` (2 компактных теста):

1. установка по URL, отображение запрошенных прав, выдача/отзыв `network`,
   disable/enable и удаление с подтверждением;
2. установка из локального файла, пустой список прав и переключение новых
   строк на русский.

Существующие тесты состава разделов Settings обновлены на 7 разделов;
i18n-тест проверяет русские заголовки. Полный набор — `pnpm check`.
