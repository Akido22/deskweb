# AI Handoff — DeskWeb 0.9.1 «Beige»

Ты — ИИ-разработчик, который продолжает проект DeskWeb. Этот файл можно
использовать как готовый промт: он описывает, что уже сделано, как устроен
проект, что нельзя ломать и куда двигаться дальше.

Пользователь общается по-русски и предпочитает краткие отчёты. Код, имена
файлов, команды и идентификаторы — на английском.

## 1. Суть проекта

DeskWeb — локальное ретро-«ОС» в браузере: BIOS-загрузка, DOS-shell,
оконный менеджер в стиле Windows, виртуальная файловая система, набор
приложений и устанавливаемое PWA. Бэкенда и сети нет: всё работает в браузере
на VFS (IndexedDB, с fallback на память).

- Репозиторий: `D:\ProgramFiles\ProjectDir\LLMProjectDir\deskweb-os\deskweb`
- Текущая ветка: `release/0.9.1-beige`
- Последний релиз: тег `v0.9.1` (предыдущий — `v0.9.0`)
- Версия: `0.9.1`; кодовое имя: `«Beige»`
- Ветка `main`: `4d37310` — это ещё 0.8.0; актуальная работа в `release/0.9.1-beige`
- Remote/PR пока не настроены.

## 2. Быстрый старт и проверки

```powershell
cd D:\ProgramFiles\ProjectDir\LLMProjectDir\deskweb-os\deskweb
pnpm install
pnpm dev
```

Открыть `http://localhost:5173/`.

Проверки:

```powershell
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm verify:offline
pnpm verify:acceptance
```

Последний известный результат: 259 unit-тестов (11 файлов), 284 браузерные
проверки в Chromium, `lint`/`format:check`/`typecheck`/`build`/`verify:offline`
проходят. Браузерные скрипты ищут Chromium/Chrome/Edge в системе и в кэше
Playwright (Windows/Linux/macOS); путь можно задать через `CHROME_PATH`.

Production/PWA:

```powershell
pnpm build
pnpm preview
```

Открыть `http://localhost:4173/`. В DevTools → Application проверяется
service worker; offline-режим после первой загрузки поддерживается.

## 3. Что уже реализовано

Пользовательский путь: boot → DOS-shell → `win` → GUI.

- BIOS/POST: 6 стадий, skip любой клавишей, `Press ENTER to continue...`,
  строка `BIOS Version : 0.5.3`, CPU/RAM из `navigator`, чистый ASCII-логотип.
- VFS: DOS-пути, регистронезависимость, seed-дерево, JSON export/import,
  лимиты: имя 64 символа, файл 1 МиБ, глубина 16, 1000 узлов.
  `MemoryVfs` и `IndexedDbVfs` (БД `deskweb`, store `fs`, ключ `root`,
  debounce 200 мс).
- Shell: `;`, `&&`, `|`, `>`, кавычки, история (100 записей), Tab-дополнение,
  `help`, `cls`, `ver`, `about`, `exit`, `dir`, `cd`, `mkdir`, `type`, `echo`,
  `del`, `copy`, `move`, `run`, `win`, `exportfs`, `importfs`, `ren`, `tree`,
  `more`, `find`, `date`, `time`, `set`, `alias`, `unalias`, `history`.
- WM: desktop, taskbar, Start menu, drag/resize, focus/z-order,
  minimize/maximize/restore, floating/tiled, layout persistence, snapping,
  taskbar context menu, minimize-all, toasts, window switcher.
- Приложения (10): `terminal`, `notepad`, `calc`, `fm`, `paint`, `about`,
  `settings`, `taskmgr`, `clock`, `recycle`.
- Settings: темы Beige/Classic Gray, обои, акцент, стартовый режим DOS/GUI,
  12/24-часовой формат, язык EN/RU, сброс VFS/раскладки, VFS backup/restore.
- PWA: manifest, иконки, service worker в prompt-режиме, баннер обновления
  Reload/Later, offline-ready уведомление, install prompt в Settings.
- Качество: ESLint flat config, Prettier, CI workflow (браузерные проверки в
  Chromium), unit-тесты, Playwright-проверки, доступность (ARIA,
  focus-visible, клавиатура), EN/RU.
- Version 0.9.1 обновлена в `package.json`, `index.html`, BIOS/`ver`,
  About, Terminal, i18n, seed README, тестах и verification-скриптах.
- README со скриншотами и команда `pnpm screenshots` для их пересъёмки.
- `CHANGELOG.md`: отдельные записи 0.9.1, 0.9.0 (обе 2026-12-22) и 0.8.0.

## 4. Архитектурная карта

- `src/main.ts` — boot handoff, регистрация приложений, WM, persistence,
  показ shell/WM, power-off экран, routing `FILE_OPEN_EVENT`, PWA-регистрация.
- `src/boot/` — загрузка, BIOS POST, логотип, skip/auto-continue.
- `src/vfs/` — VFS-типы/лимиты, `MemoryVfs`, `IndexedDbVfs`, recycle-хранилище.
- `src/shell/` — парсер, команды, история, `TerminalIO`, completion, clipboard.
- `src/wm/` — окна, desktop, taskbar, Start menu, layout, контекстные меню,
  toasts, переключение окон, snapping.
- `src/apps/` — реализации приложений; `index.ts` регистрирует их.
- `src/settings/` — настройки, темы, время, backup, reset, календарь.
- `src/kernel/` — `AppRegistry`, типы `AppContext`, event bus.
- `src/i18n.ts` — словари EN/RU и `t()`.
- `src/pwa/` — install prompt и update/offline баннеры.
- `scripts/verify-acceptance.mjs` — большой сквозной сценарий в Chromium.
- `scripts/verify-offline.mjs` — offline reload + update banner flow.
- `scripts/capture-screenshots.mjs` — README-скриншоты и дымовая проверка
  запуска/переключения shell → GUI.
- `docs/screenshots/` — PNG для README.
- `tests/*.test.ts` — Vitest + jsdom; `tests/i18n.test.ts`,
  `tests/system-apps.test.ts`, `tests/pwa.test.ts`.

## 5. Важные решения и ловушки

- Спецификации (`HARNESS_PROMPT.md`, `*_SPEC.md`) описывают исходные 0.8.0.
  Не переписывай их при обычных изменениях; текущий продукт уже 0.9.1.
- Версия в коде размазана по многим файлам. При следующем бампе проверяй
  `rg "0\\.8\\.0|DeskWeb 0\\.8|v0\\.8"` (и аналогично для новой версии);
  обновляй `package.json`, `index.html`, `src/boot/post.ts`, `src/i18n.ts`,
  About/Terminal, seed README, тесты и `scripts/verify-*.mjs`.
- VFS хранит только строки. PNG Paint — это `data:image/png;base64,...`
  в текстовом файле. File Manager: `.png` → Paint, остальные файлы → Notepad.
- `File Manager` delete перемещает элементы в корзину; `C:\.deskweb-recycle`
  скрыта в корневом `ls`, но доступна по прямому пути. Shell `del` остаётся
  безвозвратным. Сброс VFS удаляет корзину, потому что она часть VFS.
- Settings хранит `deskweb.settings.v1`; VFS-раскладка — `deskweb.wm.layout`;
  история shell — `deskweb.shell.history`; recent Notepad —
  `deskweb.notepad.recent`.
- `exit` в полноэкранном shell показывает power-off экран; `exit` в Terminal
  закрывает окно Terminal. GUI `Shutdown` возвращает в DOS-shell.
- `Alt+Tab`, `Alt+F4`, `Meta` в Windows обычно перехватываются ОС/браузером.
  Браузер-безопасные дубли: `Alt+Q` / `Shift+Alt+Q` (цикл окон), `Alt+W`
  (закрыть), `F1` (Start menu).
- Язык интерфейса переключается в Settings; смена языка требует reload.
  BIOS/POST, вывод shell, shell-ошибки и имена файлов остаются английскими.
- Shell env и алиасы сессионные, не сохраняются между сессиями.
- При soft-wrap номера строк Notepad могут неточно выравниваться на сложных
  переносах; при >2000 строк используется fallback по логическим строкам.
- PWA: `registerType: "prompt"`, `injectRegister: false`. Не возвращай
  autoUpdate без проверки `verify:offline`.
- Пустой canvas-backend jsdom заглушен в `tests/setup.ts` (возвращает `null`),
  чтобы тесты не печатали предупреждения `getContext is not implemented`.
- `verify:acceptance` должен оставаться зелёным; при добавлении приложений
  обновляй списки appIds, desktop/start menu, ожидания заголовков и i18n.

## 6. Известные ограничения / кандидаты на доработку

- Нет remote и PR-процесса; демо-деплой не выполнен. CI запускает браузерные
  проверки в Chromium; ручной прогон Chrome/Edge/Firefox на реальных ОС не
  проводился (локально доступен только Playwright Chromium).
- Точную модель CPU браузер не отдаёт: только `hardwareConcurrency` и
  приблизительный `deviceMemory`.
- Полноценная локализация только статического UI; ошибки VFS/shell — English.
- `more` — упрощённый пейджер; `tree`/`find` имеют лимиты.
- Recycle Bin не поддерживает shell `del`; папки в корзине копируются
  рекурсивно, так как `vfs.copy/move` для каталогов не используется.
- Notepad: подтверждение несохранённых изменений есть для New, но не для
  открытия другого файла при dirty-состоянии.
- Paint: ластик рисует белым; история Undo/Redo в памяти; только PNG.
- Settings/VFS reset перезагружает страницу; язык тоже требует reload.
- System apps (`taskmgr`, `clock`, `recycle`) доступны из Start menu, но
  не имеют desktop-иконок.
- Текущие specs и HARNESS_PROMPT формально относятся к 0.8.0.

## 7. Правила работы

1. Сначала прочитай этот файл, затем релевантные `*_SPEC.md` и код.
2. Не меняй `.md`-спецификации без явной просьбы пользователя.
3. Не ломай существующие селекторы, CSS-классы, data-атрибуты и 284
   браузерные проверки.
4. После изменений запускай:
   `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test` и
   `pnpm build`; для пользовательских сценариев — `pnpm verify:acceptance`,
   для PWA — `pnpm verify:offline`.
5. Коммиты — Conventional Commits (`feat(apps): ...`, `fix(shell): ...`,
   `chore(release): ...`), небольшими осмысленными шагами.
6. Отчёты пользователю — коротко: «Сделано / Тесты / Коммит / Ограничения».
7. Перед крупной задачей проверь `git status --short --branch`.
8. Не оставляй запущенных dev/preview-серверов после проверок.
9. Версию поднимай только по просьбе пользователя; не смешивай бамп версии
   с функциональной доработкой без необходимости.

## 8. Рекомендуемые следующие шаги

1. **0.9.1 — стабилизация (сделано локально):** теги `v0.9.0`/`v0.9.1`, README
   со скриншотами, браузерные E2E в CI, переносимый поиск браузера, исправление
   jsdom-предупреждений. Осталось из-за отсутствия remote: remote/PR,
   демо-деплой и ручной прогон Chrome/Edge/Firefox на реальных ОС.
2. **0.10 — рабочая среда:** поиск в Start menu/command palette, закрепление
   приложений на taskbar, live-переключение языка, сохранение shell env/aliases,
   recycle bin для `del`, file associations/Open with, импорт файлов с хоста,
   версионирование VFS/settings и миграции.
3. **0.11 → 1.0 — экосистема:** App SDK/каталог приложений, профили,
   несколько рабочих столов, развитие Notepad/Paint/Calendar, games/media,
   затем 1.0 после стабилизации API, доступности, производительности и
   документации.

## 9. Полезные команды

```powershell
# запуск
pnpm dev

# полный локальный quality gate
pnpm check

# production + offline/PWA
pnpm build
pnpm preview
pnpm verify:offline

# большой браузерный сценарий
pnpm verify:acceptance

# пересъёмка README-скриншотов
pnpm screenshots

# состояние репозитория
git status --short --branch
git log --oneline -8
```
