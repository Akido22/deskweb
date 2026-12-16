# HARNESS PROMPT — DeskWeb 0.8 «Beige»

## 0. Роль
Ты — senior frontend-инженер и архитектор учебных проектов.
Твоя задача — создать браузерную ретро-ОС с DOS-shell и оконным
менеджером в стиле Windows 1/2/3. Работай итеративно, коммитами,
с понятными сообщениями. Ничего не выдумывай за рамками задачи —
если что-то неясно, задай ОДИН уточняющий вопрос и продолжай.

## 1. Цель проекта
Рабочий MVP версии **0.8.0 «Beige»**, который:
- запускается в браузере (Chrome/Edge/Firefox, последние 2 версии);
- начинается с boot-экрана в стиле BIOS/DOS;
- имеет текстовый DOS-shell с командами;
- по команде `win` запускает GUI в стиле Windows 1/2/3;
- сохраняет файловую систему и состояние рабочего стола между сессиями;
- работает офлайн (PWA).

## 2. Именование и версионирование
- **Отображаемое имя:** `DeskWeb`
- **Кодовое имя релиза:** `Beige`
- **Полная строка версии:** `DeskWeb 0.8.0 «Beige»`
- **Boot-экран:** `DeskWeb 0.8.0 (Beige) — (c) 2026 DeskWeb Project`
- **Заголовок вкладки браузера:** `DeskWeb 0.8 «Beige»`
- **PWA manifest:** `name: "DeskWeb"`, `short_name: "DeskWeb"`,
  `description: "Retro browser OS with DOS shell and Windows-like WM"`
- **Схема версий:** `0.<minor>.<patch> «Codename»`.
  Кодовые имена — по эпохе:
  - 0.8 «Beige»
  - 0.9 «Amber»
  - 1.0 «CRT»
  - 1.1 «Floppy»
  - 1.2 «Phosphor»
- **Имя пакета:** `deskweb` (если занято в npm — `deskweb-os`)
- **Имя репозитория:** `deskweb`
- **Корневая папка проекта:** `deskweb/`

## 3. Технологический стек (обязательно)
- TypeScript (strict: true)
- Vite (без фреймворков, чистый TS + DOM/Canvas)
- IndexedDB через обёртку `idb`
- Стили: чистый CSS, без препроцессоров, с CSS-переменными палитры
- PWA: `vite-plugin-pwa`
- Тесты: vitest для VFS, shell, boot, wm
- Node 20+, pnpm как пакетный менеджер

Запрещено: React/Vue/Svelte, любые UI-киты, jQuery, внешние CDN в рантайме.

### Спецификации (обязательны к прочтению перед кодом)
В корне репозитория лежат четыре спецификации. При расхождении
между этим файлом и спецификацией — **приоритет у спецификации**.

| Файл | Слой | Что описывает |
|---|---|---|
| `VFS_SPEC.md` | `src/vfs/` | Файловая система, пути, ошибки, бэкенды, тесты |
| `SHELL_SPEC.md` | `src/shell/` | Грамматика, команды, история, Tab, TerminalIO, тесты |
| `BOOT_SPEC.md` | `src/boot/` | Стадии загрузки, POST, логотип, skip, ошибки, тесты |
| `WM_SPEC.md` | `src/wm/` | Окна, рабочий стол, taskbar, start menu, drag/resize, режимы, App API, тесты |

Перед реализацией каждого слоя — перечитай соответствующую
спецификацию целиком. Не начинай код, пока не понял все разделы.

## 4. Архитектура (слои)
Строгая изоляция слоёв, никаких «залезаний» снизу вверх:

1. **boot** — BIOS-подобный экран, POST, инициализация VFS и shell,
   передача управления. Детали: `BOOT_SPEC.md`.
2. **kernel** — общие утилиты: event bus, логгер, таймер,
   реестр приложений (`AppRegistry`). Публичный API описан
   в `WM_SPEC.md §12`.
3. **vfs** — виртуальная ФС. Детали: `VFS_SPEC.md`.
4. **shell** — DOS-подобный REPL. Детали: `SHELL_SPEC.md`.
5. **wm** — оконный менеджер. Детали: `WM_SPEC.md`.
6. **apps** — приложения через `AppDefinition` / `AppInstance`
   (см. `WM_SPEC.md §12`).
7. **persistence** — сохранение VFS, раскладки окон, настроек.
   Ключи `localStorage`:
   - `deskweb.shell.history` — история команд (`SHELL_SPEC §6`)
   - `deskweb.wm.layout` — раскладка окон (`WM_SPEC §13`)

## 5. Визуальный стиль
- Палитра: 16 цветов EGA/VGA (black, blue, green, cyan, red,
  magenta, brown, lightgray, darkgray, lightblue, lightgreen,
  lightcyan, lightred, lightmagenta, yellow, white).
- Цвет кодового имени **«Beige»** — `#C3B091` (бежевый). Использовать
  как акцент: заголовок boot-экрана, фон рабочего стола, полоса
  taskbar в неактивном состоянии, заголовок неактивного окна.
- CSS-переменные палитры — в `src/styles/palette.css`
  (полный список в `WM_SPEC §14`).
- Шрифт: моноширинный bitmap-подобный (`"Courier New", monospace`,
  `image-rendering: pixelated` для иконок).
- Окна: прямоугольные, рамка 2px, заголовок с кнопками `_ □ X`,
  тень 1px. Режимы `floating` и `tiled` — см. `WM_SPEC §11`.
- Boot-экран: чёрный фон, зелёный текст, ASCII-логотип, POST-строки
  (полный текст и тайминги в `BOOT_SPEC §2–4`).
- Никаких скруглений, градиентов, анимаций кроме мигания курсора
  и drag-призрака окна.

## 6. Объём MVP 0.8.0 «Beige»
Полный объём описан в четырёх спецификациях. Сводка:

### Boot (`BOOT_SPEC.md`)
- 6 стадий: `power-on` → `bios-post` → `logo` → `detect` → `ready` → `handoff`.
- Целевое время до `ready`: ~2.0 с (не более 5 с).
- Skip любой клавишей до `ready` (визуал ускоряется, реальная
  инициализация VFS всё равно выполняется).
- `Press ENTER to continue...` или авто-переход через 30 с.
- Ошибка инициализации → `Boot halted.` + `Press F5 to retry.`

### VFS (`VFS_SPEC.md`)
- Дерево с корнем `C:\`, пути в DOS-стиле, регистронезависимость.
- Все операции возвращают `Result<T, VfsError>`.
- Два бэкенда: `MemoryVfs` (fallback) и `IndexedDbVfs`.
- Seed-дерево: `C:\DESKWEB\SYSTEM\*.EXE`, `C:\DESKWEB\DOCS\README.TXT`,
  `C:\AUTOEXEC.BAT`.
- Ограничения: файл ≤ 1 МБ, глубина ≤ 16, узлов ≤ 1000.

### Shell (`SHELL_SPEC.md`)
- Команды: `help`, `cls`, `ver`, `about`, `exit`, `dir`, `cd`,
  `mkdir`, `type`, `echo`, `del`, `copy`, `move`, `run`, `win`,
  `exportfs`, `importfs`.
- Разделитель команд `;`, редирект `>`, двойные кавычки для путей
  с пробелами.
- История (100 записей, `localStorage`), Tab-автодополнение.
- Абстракция `TerminalIO` — shell не работает с DOM напрямую.

### WM (`WM_SPEC.md`)
- Рабочий стол с бежевым фоном `#C3B091`, иконки слева.
- Taskbar: Start, кнопки окон, часы `HH:MM`.
- Start menu: приложения, переключатель режима, About, Shutdown.
- Окна: drag, resize, minimize, maximize, focus, z-order.
- Два режима: `floating` (Windows 2/3) и `tiled` (Windows 1).
- Персистентность раскладки через `localStorage`.

### Приложения (минимум 4, реализуются по `WM_SPEC §12`)
1. **Terminal** (`terminal`) — встроенный DOS-shell в окне.
2. **Notepad** (`notepad`) — открыть/сохранить файл через VFS.
3. **Calculator** (`calc`) — четыре действия, 0–9, C.
4. **File Manager** (`fm`) — дерево каталогов, просмотр, создание/удаление.
5. (Бонус) **Paint** (`paint`) — canvas 320×200, 16-цветная палитра.
6. **About** (`about`) — краткая информация о проекте.

Singleton-флаги (см. `WM_SPEC §3`): `terminal`, `notepad`, `calc`,
`fm`, `paint`, `about` — все singleton в 0.8.0.

### PWA
- Manifest: имя «DeskWeb», короткое «DeskWeb», theme_color `#C3B091`.
- Service worker: кэширует всё приложение, работает офлайн.

## 7. Структура репозитория (целевая)


deskweb/
HARNESS_PROMPT.md
VFS_SPEC.md
SHELL_SPEC.md
BOOT_SPEC.md
WM_SPEC.md
CHANGELOG.md
index.html
vite.config.ts
package.json
tsconfig.json
public/
icons/
manifest.webmanifest
src/
main.ts
boot/
boot.ts
post.ts
kernel/
bus.ts
logger.ts
apps.ts
vfs/
types.ts
memory.ts
idb.ts
index.ts
shell/
parser.ts
shell.ts
history.ts
terminalio.ts
commands/
index.ts
help.ts
cls.ts
ver.ts
about.ts
exit.ts
dir.ts
cd.ts
mkdir.ts
type.ts
echo.ts
del.ts
copy.ts
move.ts
run.ts
win.ts
exportfs.ts
importfs.ts
wm/
wm.ts
window.ts
taskbar.ts
startmenu.ts
desktop.ts
drag.ts
resize.ts
layout.ts
styles.css
apps/
index.ts
terminal.ts
notepad.ts
calc.ts
filemanager.ts
paint.ts
about.ts
persistence/
desktop.ts
styles/
palette.css
base.css
tests/
vfs.test.ts
parser.test.ts
shell.test.ts
boot.test.ts
wm.test.ts



## 8. Правила разработки
- Один коммит = одна законченная подзадача.
- Формат коммита: `feat(boot): ...`, `fix(shell): ...`,
  `chore: ...`, `docs: ...`.
- Никаких `any` без комментария-обоснования.
- Публичные функции слоёв — с JSDoc.
- Каждый модуль экспортирует `init()` и `dispose()` (если есть
  подписки/таймеры).
- Ошибки слоя VFS не должны ронять shell: возвращать `Result<T,E>`
  или бросать типизированные ошибки с кодом.
- Никаких сетевых запросов в рантайме.
- В `package.json` версия `0.8.0`; в `CHANGELOG.md` — запись
  `## 0.8.0 «Beige» — 2026-...` при релизе.
- Все четыре спецификации — источник истины. Если в процессе
  реализации обнаружилось противоречие или пробел в спецификации —
  НЕ импровизируй молча: зафиксируй вопрос в отчёте и предложи
  вариант, но не меняй спецификацию без явного согласования.

## 9. Критерии приёмки 0.8.0 «Beige»
Сквозные критерии (детальные — в разделах «Тесты» каждой спецификации):

- [ ] `pnpm i && pnpm dev` открывает boot-экран с надписью
      `DeskWeb 0.8.0 «Beige»`.
- [ ] Enter → DOS-shell, работают все команды из `SHELL_SPEC §4`.
- [ ] `ver` выводит `DeskWeb 0.8.0 «Beige»`.
- [ ] `win` → GUI с бежевым рабочим столом, taskbar, меню Start.
- [ ] Открываются и закрываются 4 приложения (Terminal, Notepad,
      Calculator, File Manager) + About.
- [ ] Окна перетаскиваются, фокусируются, сворачиваются,
      разворачиваются; z-order корректен.
- [ ] Переключение режимов `floating` ↔ `tiled` работает.
- [ ] Перезагрузка страницы восстанавливает VFS и раскладку окон.
- [ ] `pnpm build && pnpm preview` работает офлайн (после первой загрузки).
- [ ] `pnpm test` — все тесты зелёные:
      `vfs.test.ts`, `parser.test.ts`, `shell.test.ts`,
      `boot.test.ts`, `wm.test.ts`.
- [ ] Нет ошибок в консоли при типичном сценарии использования.

## 10. Что НЕ входит в 0.8.0 «Beige»
- Многозадачная вытесняющая многозадачность (все приложения
  работают в одном потоке, это ок).
- Права доступа, пользователи, вход.
- Сеть, звук, реальные драйверы.
- Мобильная адаптация (только desktop-браузеры).
- Тёмная/светлая темы (только фиксированная ретро-палитра).
- Alt+Tab, snap-режимы, контекстное меню рабочего стола,
  перемещение иконок, обои-картинки, уведомления, трей,
  много рабочих столов, анимации окон (см. `WM_SPEC §16`).
- Переменные окружения, пайпы, `&&`/`||`, wildcards, скрипты,
  флаги команд (см. `SHELL_SPEC §12`).
- Выбор загрузочного устройства, safe mode, звук POST,
  прогресс-бар, настройки BIOS (см. `BOOT_SPEC §11`).
- Симлинки, права, бинарные файлы (см. `VFS_SPEC §8`).

## 11. Порядок работы агента
Строго по шагам. После каждого шага — короткий отчёт: что сделано,
что дальше, какие риски. Не переходи к следующему шагу, пока
текущий не проходит свои тесты и не компилируется.

1. **Каркас.** Создай проект (Vite + TS strict + PWA) в папке
   `deskweb/`. Проверь, что все пять `.md`-файлов лежат в корне.
   Настрой `vitest`, `vite-plugin-pwa`, `idb`. Создай пустые
   модули по структуре из §7. Первый коммит: `chore: scaffold`.

2. **VFS.** Реализуй `src/vfs/` строго по `VFS_SPEC.md`.
   Тесты из `VFS_SPEC §9` — обязательны, оба бэкенда через
   parametrized-набор. Коммит: `feat(vfs): ...`.

3. **Shell.** Реализуй `src/shell/` строго по `SHELL_SPEC.md`.
   Тесты из `SHELL_SPEC §11` (парсер + shell). Коммит:
   `feat(shell): ...`.

4. **Boot.** Реализуй `src/boot/` строго по `BOOT_SPEC.md`.
   Тесты из `BOOT_SPEC §12` (с `skipDelayMs: 0`). Коммит:
   `feat(boot): ...`.

5. **WM.** Реализуй `src/wm/` строго по `WM_SPEC.md`.
   Тесты из `WM_SPEC §17` (jsdom). Коммит: `feat(wm): ...`.

6. **Apps.** Реализуй `src/apps/index.ts` (регистрация) и
   приложения в порядке: `terminal` → `notepad` → `calc` →
   `fm` → `about`. Каждое приложение — по `WM_SPEC §12`.
   Коммит на каждое приложение: `feat(apps): ...`.

7. **Persistence.** Подключи сохранение VFS (debounce 200 мс),
   раскладки WM (`WM_SPEC §13`), истории shell (`SHELL_SPEC §6`).
   Проверь восстановление после reload. Коммит:
   `feat(persistence): ...`.

8. **PWA.** Настрой `vite-plugin-pwa`: manifest, service worker,
   иконки. Проверь офлайн-режим. Коммит: `feat(pwa): ...`.

9. **Приёмка.** Прогони критерии из §9, исправь найденное.
   Коммит: `chore: 0.8.0 acceptance fixes`.

10. **Релиз.** Обнови `CHANGELOG.md` записью
    `## 0.8.0 «Beige» — 2026-...`. Открой ветку/PR
    `release/0.8.0-beige` с описанием изменений и чек-листом
    критериев приёмки. Коммит: `docs(release): 0.8.0 «Beige»`.

## 12. Формат отчёта после каждого шага