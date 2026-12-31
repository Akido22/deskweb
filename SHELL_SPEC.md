# SHELL_SPEC.md — Спецификация DOS-shell
# Проект: DeskWeb 1.4.0 «Amber»
# Слой: src/shell/

> **Статус на 1.0.0.** Исходные разделы описывают базовый shell 0.8; с тех пор
> слой расширен. Актуальное состояние — ниже и в `src/shell/`; при
> расхождении приоритет у этого блока.

## Актуализация 1.5 (Terminal 2.0)

- **Реестр команд.** `src/shell/commands/registry.ts` — единый
  `CommandDefinition` (`name`, `aliases`, `summary`, `usage`, `category`,
  `permissions`, `completion` + `handler`); метаданные всех команд — в
  `src/shell/commands/catalog.ts`, `index.ts` связывает их с обработчиками.
  `help` группирует команды по категориям (Shell, Files, Text and data,
  System, Network, Scripts and background tasks, Applications and windows),
  `help <cmd>` печатает usage/категорию/алиасы/права, `which <cmd...>` —
  usage или алиас; сообщения `Usage:` берутся из `usage` метаданных. Старые
  экспорты `commands`/`getCommand`/`getCommandNames` сохранены.
- **Права.** `permissions: ["network"]` проверяются `Shell` до вызова
  обработчика (в одиночной команде и в каждом звене пайпа). Гейт —
  `ShellOptions.permissionCheck`; реальные shell'ы используют
  `isCommandPermissionGranted` (`src/shell/permissions.ts`), который читает
  `allowTerminalNetwork` из настроек на каждой проверке. Без разрешения:
  `Access denied: <cmd> requires network access. Enable "Allow terminal network
  access" in Settings.`, код 1; гейт по умолчанию запрещает всё.
- **Автодополнение.** Первое слово — канонические имена, алиасы реестра и
  пользовательские алиасы; аргументы — `completion.args` (`path` по
  умолчанию, `directory`, `command`, `none`) и `completion.options` для слов,
  начинающихся с `-` (`-n` у head/tail, `-i`/`-n` у grep, `-r` у sort, `-c`/`-w`
  у ping, `/b` у start).
- **Новые команды.** Файловые и текстовые: `head [-n lines] [file]`,
  `tail [-n lines] [file]`, `wc [file]`, `grep [-i] [-n] <pattern> [file]`,
  `sort [-r] [file]`, `fc <file1> <file2>`, `zip <archive.zip> <source...>`
  (суффикс `.zip` добавляется при отсутствии; archive-код 1.2),
  `unzip <archive.zip> [directory]` (через `importArchiveToVfs`). Системные:
  `tasklist`/`ps` (окна из `SystemApi` + фоновые задачи), `taskkill <id|app>...`,
  `start`/`open <app|file> [arguments...]`, `df`, `mem`, `systeminfo`,
  `shutdown`, `reboot`. Скрипты и фон: `call`/`batch <file.bat> [arguments...]`,
  `sleep <seconds>` (0–300), `start /b <command...>`. Сеть: `ping [-c count]
  [-w timeout_ms] <host|url>` (право `network`). Полный список с описаниями —
  `help`; источник — `src/shell/commands/catalog.ts`.
- **Лимиты.** Строчные утилиты (`head`, `tail`, `wc`, `grep`, `sort`, `fc`)
  читают файл до 1 MiB (иначе понятный отказ) и печатают не больше 1000 строк
  или 64 KiB, после чего один раз выводят `... output truncated (limit: 1000
  lines or 65536 bytes)`; усечение — не ошибка (код 0). `grep` возвращает 1,
  если совпадений нет; `fc` — 1, если файлы различаются. `zip`/`unzip`
  используют лимиты `ARCHIVE_LIMITS` (256 файлов, 16 MiB на файл, 32 MiB
  распакованных). `ping` ограничен `-c` 1–10 и `-w` 100–30000 мс.
- **`.bat`/`.cmd`.** `src/shell/batch.ts`: `rem`/`::`, метки `:name`,
  `@`-префикс, `echo on|off`, `set` (и любые другие команды) через обычный
  shell, `%VAR%` (неопределённые → пусто), `%1..%9`, `%ERRORLEVEL%`,
  `if [not] exist <path> <cmd>`, `if [not] errorlevel <n> <cmd>`,
  `if [not] <a>==<b> <cmd>`, `for %%x in (items) do <cmd>`, `goto <label>` /
  `goto :eof`, `call <file.bat>` / `call :label`, `exit /b [code]`,
  `exit [code]`. Коды 0 / ненулевой → 0/1. Лимиты: 1000 исполненных операторов
  на верхнеуровневый запуск и глубина вызовов 8 — при превышении
  `Batch: execution limit exceeded (1000 steps): <file>` /
  `Batch: call depth limit exceeded (8): <file>`, код 1.
- **Фоновые задачи.** `start /b <command...>` создаёт `task-N`
  (`src/shell/tasks.ts`), выполняет строку через `Shell.executeScriptLine` с
  `AbortSignal` (`ShellContext.signal`), до 8 одновременно и 32 хранимых;
  `tasklist` печатает секцию `Background tasks (N):` (ID, STATUS, COMMAND);
  `taskkill task-N` отменяет сигнал и удаляет задачу. `dispose` shell
  останавливает его задачи.
- **Сеть.** `allowTerminalNetwork` (Settings → System, по умолчанию выключено)
  — единственный способ разрешить `ping`; запросы идут только через `fetch`
  (GET, `cache: "no-store"`, `mode: "cors"`, `redirect: "follow"`), только
  `http://`/`https://`. `ping` явно печатает `HTTP ping, not ICMP`, соблюдает
  `-c` (1–10, по умолчанию 4) и `-w` (100–30000 мс, по умолчанию 5000),
  интервал 1000 мс, таймаут на пробу через `AbortController`, сообщает о
  таймаутах и CORS/сетевых ошибках, печатает статистику Sent/Received/Lost и
  min/max/avg. ICMP и сокеты не используются. Код 0, если получен хотя бы один
  ответ.

## Актуализация 1.0

- `ver` и `about` показывают `DeskWeb 1.4.0 «Amber»`.
- Грамматика расширена: кроме `;` и `>` поддерживаются `&&` (следующая команда
  выполняется только при успехе) и пайпы `|`; парсер — `src/shell/parser.ts`,
  тесты — `tests/parser.test.ts`, `tests/shell.test.ts`.
- Команды: `help`, `cls`, `ver`, `about`, `exit`, `dir`, `cd`, `mkdir`, `type`,
  `echo`, `del`, `copy`, `move`, `run`, `win`, `exportfs`, `importfs`, `ren`,
  `tree`, `more`, `find`, `date`, `time`, `set`, `alias`, `unalias`, `history`,
  `clip`, `paste`. `run <app-id>` запускает приложение в GUI, `win`
  переключает в GUI.
- `del` не удаляет файл сразу, а переносит его в корзину
  (`C:\.deskweb-recycle`); каталоги по-прежнему не удаляются.
- `set`/переменные и `alias` сохраняются между сессиями в
  `deskweb.shell.state`; история (до 100 записей) — в
  `deskweb.shell.history`; Completion/Tab и история работают в обоих Shell
  (fullscreen и Terminal).
- `exit` в полноэкранном shell показывает power-off экран, в окне Terminal —
  закрывает окно; `Shutdown` в GUI возвращает в DOS-shell.
- Shell не знает про DOM и работает через `TerminalIO` (`DomTerminalIO` в
  `src/shell/terminalio.ts`).

## 1. Назначение
Shell — текстовый REPL в стиле MS-DOS. Принимает строки,
парсит команды, вызывает обработчики, печатает результат.
Shell не знает про DOM: он работает с абстрактным `TerminalIO`
(см. раздел 8). GUI-терминал и полноэкранный shell используют
один и тот же Shell.

## 2. Грамматика строки
line        := ws* (command)? ws* (";" ws* command)* ws* EOL
command     := word (ws+ word)* (ws* redirect)?
redirect    := ">" ws* path
word        := quoted | bare
quoted      := '"' (char - '"')* '"'
bare        := (char - ws - '"' - ">")+
ws          := space | tab

Правила:
- `;` разделяет команды в одной строке; выполняются последовательно,
  вывод склеивается.
- `>` — редирект stdout в файл (перезапись). `>>` НЕ поддерживается.
- Кавычки `"` — только двойные, для путей с пробелами.
  Внутри кавычек `\"` = экранированная кавычка.
- Пустая строка или строка из пробелов — игнорируется (не пишется
  в историю).
- Регистр команд и путей не важен: всё приводится к нижнему.
- Максимальная длина строки: 1024 символа; при превышении —
  ошибка `E_LINE_TOO_LONG`, команда не выполняется.

## 3. Токенизация (parser.ts)
```ts
export interface ParsedCommand {
  name: string;          // в нижнем регистре
  args: string[];        // без кавычек, с сохранённым регистром
  redirect?: string;     // путь после >
  raw: string;           // исходный фрагмент (для истории)
}

export interface ParseResult {
  commands: ParsedCommand[];
  errors: ParseError[];
}

export type ParseErrorCode =
  | "E_UNCLOSED_QUOTE"
  | "E_EMPTY_REDIRECT"
  | "E_LINE_TOO_LONG";

export function parseLine(line: string): ParseResult;

Правила парсера:

Возвращает ВСЕ команды строки; при ошибке парсинга — пустой
commands и заполненные errors.

Если в строке ;, но одна из частей пустая (например, dir;),
пустая часть игнорируется, без ошибки.

echo hello > out.txt → { name:"echo", args:["hello"], redirect:"out.txt" }.

type "my file.txt" → { name:"type", args:["my file.txt"] }.

Символ > внутри кавычек — обычный символ, не редирект.

4. Базовые команды 0.8 (расширены в 1.0)
Все команды имеют сигнатуру:

export type CommandHandler = (
  ctx: ShellContext,
  args: string[],
  redirect?: string
) => Promise<CommandExit>;


CommandExit — код возврата: 0 успех, 1 ошибка. Не влияет
на выполнение ;-цепочек (все команды выполняются).

4.1 Встроенные (не требуют VFS-операций)
Команда	Аргументы	Поведение
help	—	Печатает список команд с кратким описанием
cls	—	Очищает экран (вызывает IO.clear())
ver	—	Печатает DeskWeb 1.4.0 «Amber»
about	—	Печатает 2–3 строки о проекте и ссылку на README.TXT
exit	—	Выход из GUI обратно в shell (только в GUI-режиме)
4.2 Работа с VFS
Команда	Аргументы	Поведение
dir	[path]	Список записей: <DIR> имя / <FILE> имя размер. Без пути — текущий каталог
cd	<path>	Смена cwd. Без аргумента — печатает cwd. Ошибка → сообщение, cwd не меняется
mkdir	<name>	Создать каталог в cwd или по пути. Один уровень
type	<file>	Вывести содержимое файла. Ошибки: не найден, это каталог
del	<file>	Перенести файл в корзину. Каталоги — E_IS_A_DIR (не удаляем)
copy	<src> <dst>	Копировать файл
move	<src> <dst>	Переместить файл
Правила вывода dir:


 Volume in drive C is DESKWEB
 Directory of C:\DESKWEB\DOCS

<DIR>    .
<DIR>    ..
<FILE>   README.TXT        42
        1 file(s)          42 bytes
		
		
		
Строка Volume in drive C is DESKWEB — опциональна, можно
упростить до Directory of <path> + список. Главное — колонки
выровнены, размер в байтах, . и .. присутствуют.

4.3 Запуск приложений
Команда	Аргументы	Поведение
run	<app> [args...]	Запустить приложение через реестр
win	—	Переключиться в GUI-режим (запуск WM)
Правила run:

Допустимые <app>: terminal, notepad, calc, fm, paint.

Неизвестное имя → сообщение Unknown application: <app> и exit 1.

Если приложение уже открыто (по appId) — фокус на существующее
окно, новое не создаётся (в GUI-режиме).

В полноэкранном shell run печатает Application can only run in GUI mode. Type 'win' first.

4.4 Файловые операции экспорта
Команда	Аргументы	Поведение
exportfs	[file]	Сохранить VFS в JSON-файл (по умолчанию EXPORT.JSON в cwd)
importfs	<file>	Загрузить VFS из JSON-файла (полная замена)
5. Выполнение команды
Порядок:

Парсинг строки.

Если ParseError — печать сообщения, стоп.

Для каждой ParsedCommand:
a. Найти обработчик по name.
b. Если не найден — печать Bad command or file name: <name>
и exit 1 (цепочка ; продолжается).
c. Вызвать обработчик.
d. Если задан redirect — весь stdout этой команды писать
в указанный файл через VFS (writeFile). Если запись
не удалась — печать Cannot write to <path>: <code>.
e. Ошибки VFS внутри обработчика преобразуются в понятные
сообщения (см. таблицу ниже).

Таблица сообщений VFS → shell
Код	Сообщение
E_NOT_FOUND	File not found: <path>
E_ALREADY_EXISTS	File already exists: <path>
E_NOT_A_DIR	Not a directory: <path>
E_IS_A_DIR	Is a directory: <path>
E_NOT_EMPTY	Directory not empty: <path>
E_INVALID_NAME	Invalid name: <name>
E_INVALID_PATH	Invalid path: <path>
E_PATH_ESCAPE	Cannot go above root
E_IO	I/O error: <path>
E_READ_ONLY	Read-only: <path>
6. История команд
Хранится в кольцевом буфере на 100 записей.

В историю попадает только непустая строка, после успешного
парсинга (даже если команда вернула exit 1).

Дубликаты подряд схлопываются (одна и та же строка дважды
не пишется).

Управление: ArrowUp — назад по истории, ArrowDown — вперёд,
на самом конце — пустая строка.

История сохраняется в localStorage под ключом deskweb.shell.history.

7. Автодополнение (Tab)
По нажатию Tab:

Если курсор в первом слове — дополнить имя команды
(из списка встроенных и VFS-независимых).
Если не в первом слове — дополнить путь относительно cwd
по VFS (ls родителя).
Если совпадение одно — подставить целиком + пробел.

Если несколько — вывести все через два пробела и оставить
введённый префикс.

Если ни одного — ничего не делать.

Регистр не важен при поиске; подставляется имя в исходном
(сохранённом в VFS) регистре.

8. TerminalIO — абстракция ввода-вывода
Shell не работает с DOM напрямую:

export interface TerminalIO {
  write(text: string): void;       // вывод, добавляет \n по необходимости
  writeLine(text: string): void;   // вывод + \n
  clear(): void;
  onLine(handler: (line: string) => void): void;   // подписка на Enter
  onKey?(handler: (ev: KeyEvent) => void): void;   // для Tab/стрелок
}

export interface KeyEvent {
  key: "Tab" | "ArrowUp" | "ArrowDown" | "Enter" | string;
  preventDefault(): void;
}


Полноэкранный shell использует DomTerminalIO; Terminal-приложение
в GUI — WindowTerminalIO (пишет в <pre> внутри окна). Оба
реализуют TerminalIO.

9. ShellContext


export interface ShellContext {
  vfs: Vfs;
  io: TerminalIO;
  cwd: string;                     // нормализованный путь
  setCwd(path: string): void;
  history: CommandHistory;
  apps: AppRegistry;
  mode: "fullscreen" | "windowed"; // shell в boot-режиме или в окне
  requestWinMode(): void;          // обработчик команды win
  requestExit(): void;             // обработчик команды exit
}


10. Ошибки и краевые случаи
Пустая строка → игнор.

Неизвестная команда → сообщение, exit 1, цепочка продолжается.

Команда без обязательных аргументов → сообщение
Usage: <команда> <аргументы>, exit 1.

Слишком много аргументов → лишние игнорируются (кроме copy/move,
где ровно 2 обязательны).

> без пути → ParseError(E_EMPTY_REDIRECT).

Незакрытая кавычка → ParseError(E_UNCLOSED_QUOTE).

Редирект в каталог → E_IS_A_DIR, stdout не теряется,
печатается в терминал.

11. Тесты (tests/parser.test.ts + tests/shell.test.ts)
Парсер
dir → 1 команда, args=[].

echo hello world → name=echo, args=["hello","world"].

type "my file.txt" → args=["my file.txt"].

echo hi > out.txt → redirect="out.txt".

echo "a > b" → args=["a > b"], redirect=undefined.

dir; cls → 2 команды.

dir; → 1 команда (пустая часть игнорируется).

echo "unclosed → ParseError E_UNCLOSED_QUOTE, commands=[].

echo hi > → ParseError E_EMPTY_REDIRECT.

Строка длиннее 1024 → E_LINE_TOO_LONG.

Регистр: DIR, Dir → name="dir".

Shell
ver печатает версию.

dir на пустом каталоге — заголовок + . + ...

cd DESKWEB меняет cwd; cd .. возвращает.

cd .. из корня → Cannot go above root, cwd не меняется.

mkdir test → появляется в dir.

echo hi > a.txt → файл создан, содержимое hi.

type a.txt → печатает hi.

del a.txt → файл исчез.

run notepad в fullscreen → сообщение про GUI.

run unknown → Unknown application: unknown.

История: 3 команды, ArrowUp ×3 → возврат по одной.

12. Что не входит в 0.8 (и что из этого появилось в 1.0)

> Переменные окружения, `&&` и пайпы `|` реализованы в 1.0 (см. блок
> «Актуализация 1.0»). Ниже — исходный список 0.8; нереализованными остаются
> `||`, `&`, `2>`, `>>`, wildcards и флаги подкоманд. `*.BAT`/`call`/`goto`
> реализованы в 1.5 (см. «Актуализация 1.5 (Terminal 2.0)»).
Переменные окружения (%PATH%, set).

Пайпы (|), фон (&), условные (&&, ||).

Редирект stderr (2>), append (>>).

Wildcards (*, ?).

Скрипты (*.BAT), call, goto.

Подкоманды и флаги (dir /w).



---

## Как сохранить

**Вариант 1 — через терминал:**
```bash
cd deskweb
nano SHELL_SPEC.md
# вставить содержимое, Ctrl+O, Enter, Ctrl+X


Вариант 2 — через редактор:
Создай файл SHELL_SPEC.md в корне deskweb/ и вставь весь блок выше (от # SHELL_SPEC.md до последней строки включительно, без обрамляющих ```markdown — они только для отображения здесь).

Проверка:

ls -la deskweb/*.md
# должно быть: HARNESS_PROMPT.md, VFS_SPEC.md, SHELL_SPEC.md		
		
