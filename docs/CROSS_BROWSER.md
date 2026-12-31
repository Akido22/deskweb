# Кроссбраузерность и матрица проверок

Все браузерные скрипты DeskWeb умеют работать с Chromium и Firefox. Движок
выбирается переменной окружения, а не правкой кода.

## Выбор движка

```powershell
# Chromium (по умолчанию; chrome/edge — алиасы)
pnpm verify:acceptance
DESKWEB_BROWSER=chromium pnpm verify:acceptance

# Firefox
DESKWEB_BROWSER=firefox pnpm verify:acceptance
DESKWEB_BROWSER=firefox pnpm verify:a11y
DESKWEB_BROWSER=firefox pnpm verify:offline
```

`DESKWEB_BROWSER` принимает `chromium` (алиасы `chrome`, `edge`, `msedge`) и
`firefox` (алиас `ff`). Неизвестное значение — понятная ошибка запуска.

Пути к исполняемым файлам:

- Chromium/Chrome/Edge: `CHROME_PATH` (или
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`), иначе поиск по стандартным путям
  Windows/Linux/macOS и в кэше Playwright;
- Firefox: `FIREFOX_PATH` (или `PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH`), иначе
  Playwright-сборка из кэша. Системный Firefox не используется: Playwright
  управляет только своей patched-сборкой (протокол Juggler), обычный
  `/usr/bin/firefox` не запускается с `-juggler-pipe` и в CI падал бы.

Установка браузеров Playwright (нужна для CI и локальных прогонов Firefox):

```powershell
node node_modules/playwright-core/cli.js install chromium firefox
# или: pnpm exec playwright-core install chromium firefox
```

`scripts/browser-utils.mjs` содержит:

- `getBrowserEngine()` — разбор `DESKWEB_BROWSER`;
- `findBrowser(engine)` — поиск исполняемого файла;
- `launchBrowser(engine)` — headless-запуск Chromium (`--no-sandbox`) или
  Firefox и возврат `{ browser, engine, executablePath }`.

Скрипты `verify-acceptance`, `verify-a11y`, `verify-perf`, `verify-offline` и
`capture-screenshots` используют общий `launchBrowser()`. В acceptance
permissions `clipboard-read`/`clipboard-write` передаются только Chromium:
Firefox в локальном прогоне и так проходит clipboard-проверки, а неизвестные
permissions в его context не нужны.

## CI

`.github/workflows/ci.yml`:

| Job | Движок | Что запускает |
| --- | --- | --- |
| `verify` | Chromium | lint, format, typecheck, unit, build, `verify:a11y`, `verify:perf`, `verify:offline` |
| `acceptance` (matrix) | `chromium`, `firefox` | `pnpm verify:acceptance` с `DESKWEB_BROWSER=<engine>` |

Матрица acceptance — независимые job'ы (`fail-fast: false`), каждый
устанавливает свой браузер через `playwright-core install --with-deps`.
`verify:offline` и `verify:perf` в CI идут на Chromium; Firefox-прогоны
offline/a11y выполнялись локально (см. ниже).

## Локальные результаты на 1.5.0

Прогоны 2026-12-31, Windows, Node 24, headless Playwright:

| Проверка | Chromium | Firefox |
| --- | --- | --- |
| `verify:acceptance` | 405 checks PASS | 405 checks PASS |
| `verify:a11y` | 32 checks PASS, 7 экранов, 0 axe | не перепроверялось в этом цикле |
| `verify:offline` | PASS | не перепроверялось в этом цикле |
| `verify:perf` | 7 checks PASS (entry 30.90 kB gzip, total JS 146.35 kB gzip) | не входит в CI-бюджеты |

Новый acceptance-блок 1.5 (25 проверок) проходит сценарий Service Pack 1,
часть 2: `help`/`help ping`/`which` → создание `C:\PACK.BAT` через Notepad UI
(`set`, `if`, `for`, переменные) → `call PACK.BAT` → `start /b sleep 60` виден
в `tasklist` и останавливается `taskkill task-1` → `ping` отклонён без
сетевого разрешения → reload, после которого `.bat` снова выполняется, а
`ping` снова отклонён. Оба движка проходят без ошибок консоли/страницы;
существующий блок 1.4 не менялся.

## Локальные результаты на 1.4.0

Прогоны 2026-12-31, Windows, Node 24, headless Playwright:

| Проверка | Chromium | Firefox |
| --- | --- | --- |
| `verify:acceptance` | 380 checks PASS | 380 checks PASS |
| `verify:a11y` | 32 checks PASS, 7 экранов, 0 axe | не перепроверялось в этом цикле |
| `verify:offline` | PASS | не перепроверялось в этом цикле |
| `verify:perf` | 7 checks PASS (entry 30.90 kB gzip) | не входит в CI-бюджеты |

Новый acceptance-блок 1.4 проходит вертикальный сценарий Service Pack 1,
часть 1: живое включение `win311` → создание ярлыка Notepad из Start menu и
открытие двойным кликом → Program Manager → запуск Notepad из группы →
сворачивание в иконку внизу и восстановление → повторное сворачивание →
reload с сохранением темы, режима, ярлыка и иконки → восстановление
приложения. Оба движка проходят без ошибок консоли/страницы.

## Локальные результаты на 1.3.0

Прогоны 2026-12-30, Windows, Node 24, headless Playwright:

| Проверка | Chromium | Firefox |
| --- | --- | --- |
| `verify:acceptance` | 370 checks PASS | 370 checks PASS |
| `verify:a11y` | 32 checks PASS, 7 экранов, 0 axe | не перепроверялось в этом цикле |
| `verify:offline` | PASS | не перепроверялось в этом цикле |
| `verify:perf` | 7 checks PASS (entry 21.26 kB gzip) | не входит в CI-бюджеты |

Новый acceptance-блок 1.3 проходит Workspace UX: тёмная тема → touch-вьюпорт
390×844 (resize/drag) → WebM в Media Viewer → напоминание Календаря →
переименование стола и собственные обои → reload. В Chromium touch-жесты
отправляются через CDP (`Input.dispatchTouchEvent`), в Firefox —
синтетическими Pointer Events с `pointerType: "touch"`; контекст с
`hasTouch: true` работает в обоих движках. Ошибок консоли/страницы нет.

## Локальные результаты на 1.2.0

Прогоны 2026-12-26, Windows, Node 24, headless Playwright:

| Проверка | Chromium | Firefox |
| --- | --- | --- |
| `verify:acceptance` | 362 checks PASS | 362 checks PASS |
| `verify:a11y` | 32 checks PASS, 7 экранов, 0 axe | не перепроверялось в этом цикле |
| `verify:offline` | PASS | не перепроверялось в этом цикле |
| `verify:perf` | 7 checks PASS | не входит в CI-бюджеты |

Новый acceptance-блок 1.2 проверяет один вертикальный сценарий VFS 2:
сохранение версий файла, ZIP-экспорт из File Manager, импорт, восстановление
версии, рекурсивное копирование папки и reload. Оба движка проходят его
без ошибок консоли.

## Локальные результаты на 1.1.0

Прогоны 2026-12-24, Windows, Node 24, headless Playwright:

| Проверка | Chromium | Firefox |
| --- | --- | --- |
| `verify:acceptance` | 352 checks PASS | 352 checks PASS |
| `verify:a11y` | 32 checks PASS, 7 экранов, 0 axe-нарушений | не перепроверялось в этом цикле |
| `verify:offline` | PASS | не перепроверялось в этом цикле |
| `verify:perf` | 7 checks PASS | не входит в CI-бюджеты |

Новый acceptance-блок 1.1 устанавливает `.dapp` из файла и по URL, проверяет
отказ/выдачу/отзыв прав, `sandbox="allow-scripts"`/opaque origin и отсутствие
доступа к DOM/`localStorage` хоста, reload и изоляцию профилей в обоих
движках.

## Локальные результаты на 1.0.0

Прогоны 2026-12-24, Windows, Node 24, headless Playwright:

| Проверка | Chromium | Firefox |
| --- | --- | --- |
| `verify:acceptance` | 335 checks PASS | 335 checks PASS |
| `verify:a11y` | 32 checks PASS, 7 экранов, 0 axe-нарушений | 32 checks PASS, 0 axe-нарушений |
| `verify:offline` (включая сбой регистрации SW) | PASS | PASS |
| `verify:perf` (бюджеты) | 7 checks PASS | не входит в CI-бюджеты |

Firefox-прогон выполнялся на Playwright Firefox 162.0 (build `firefox-1586`).
В Firefox при длинном цикле `Tab` фокус может уйти из страницы в chrome
браузера, поэтому в `verify-a11y` к вкладкам Notepad идём `Shift+Tab` от
редактора — сценарий остаётся keyboard-only и проходит в обоих движках.

## Ручная проверка Edge/Safari

- **Microsoft Edge** на машине разработки не установлен (ни в `Program Files`,
  ни в `Program Files (x86)`), поэтому отдельный ручной прогон не выполнялся.
  Edge — Chromium-движок; его можно проверить без изменений кода:

  ```powershell
  $env:CHROME_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
  pnpm verify:acceptance
  Remove-Item Env:CHROME_PATH
  ```

- **Safari** недоступен на Windows; ручная проверка не выполнялась. WebKit
  Playwright не входит в поддерживаемую матрицу 1.0; известные ограничения
  Safari (например, отличия IndexedDB/`localStorage` в private-режиме и
  clipboard) не исследовались.

Это ограничение зафиксировано в `AI_HANDOFF.md`; при появлении Edge/Safari
результаты следует дописать в таблицу выше.

## Известные различия движков

- **Clipboard**: Chromium требует permissions для `clipboard-read`/`write` в
  контексте; Firefox проходит сценарий копирования/вставки без них.
- **Фокус**: Firefox может вывести фокус из документа при переборе `Tab` за
  пределами страницы; в a11y-сценарии это обойдено обратным обходом
  (`Shift+Tab`), а не программной установкой фокуса.
- **Service worker**: оба движка поддерживают офлайн-кэш и обновление по
  явному действию; сценарий `verify:offline` прошёл в обоих.
- **Скачивания и file chooser**: Playwright-сценарии backup/restore и импорта
  файлов проходят в Chromium и Firefox.

## Поддержка пользователей

DeskWeb нацелен на последние версии Chromium-браузеров (Chrome, Edge,
Yandex и др.) и Firefox. Некоторые системные сочетания (`Alt+Tab`,
`Alt+F4`, клавиша Windows) перехватываются ОС/браузером; в DeskWeb есть
собственные альтернативы (`Alt+Q`, `Alt+W`, `F1`), они перечислены в
Settings → Shortcuts.
