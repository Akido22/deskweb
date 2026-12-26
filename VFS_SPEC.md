# VFS_SPEC.md — Спецификация виртуальной файловой системы
# Проект: DeskWeb 1.2.0 «Amber»
# Слой: src/vfs/

> **Статус на 1.2.0.** Ниже — актуальные отличия от исходной модели 0.8;
> при расхождении приоритет у блока «Актуализация 1.2» и `src/vfs/`.

## Актуализация 1.2

- **Снапшот v3:** `format: "deskweb.vfs"`, у файлов явный
  `encoding: "base64"`; цепочка миграций v1→v2→v3, повтор идемпотентен.
  Перед автоматической миграцией/перезаписью пишется `VfsMigrationBackup` в
  store `backups` профильной IndexedDB.
- **Бэкенды:** `MemoryVfs`; `IndexedDbVfs` — IndexedDB версии 3, stores `fs`
  (manifest v3 с `blobStore`), `blobs` (fallback) и `backups`. При поддержке
  байты хранятся в OPFS `deskweb/vfs-<scope>`; иначе — в `blobs`.
- **Скрытые служебные каталоги:** корзина `C:\.deskweb-recycle` и история
  версий `C:\.deskweb-versions` (последние 10 версий на путь); в корневом
  `ls` не показываются.
- **Операции:** рекурсивные `copy`/`move` с необязательными
  `VfsTransferOptions` (`signal`, `onProgress`), кодами `E_ABORTED`/`E_QUOTA`;
  отмена/ошибка не оставляет частичную цель. `IndexedDbVfs` ждёт `flush()` и
  откатывает дерево при ошибке сохранения.
- **Импорт/экспорт:** `exportJson`/`importJson` — снапшот v3 (старые v1/v2
  принимаются); File Manager умеет ZIP-экспорт, ZIP/TAR-импорт и монтирование
  реальной папки через File System Access.
- **Лимиты:** имя 64, глубина 16, 1000 узлов; размер файла не ограничен.
  Архивы: 256 файлов / 16 MiB на файл / 32 MiB всего. Seed README — 1.2.0.

## Актуализация 1.0

- **Файлы — байты, не строки.** `VfsFileNode` хранит `data: Uint8Array`,
  `mime`, `size`, `mtime`; текст читается/пишется через
  `readFile`/`writeFile` (UTF-8), бинарные данные — через
  `readBinary`/`readBlob`/`writeBinary`; MIME определяется по расширению и
  magic-байтам (`src/vfs/binary.ts`). Ограничение 1 МБ для файла снято —
  размер файла не ограничен.
- **Снапшот v2** (`VFS_SNAPSHOT_VERSION = 2`): JSON с base64-данными;
  версия v1 (`content: string`/data URL) мигрирует через
  `migrateVfsV1ToV2`. `registerVfsMigration(from, fn)` расширяет цепочку;
  миграция идемпотентна при повторном открытии.
- **Бэкенды.** `MemoryVfs` — дерево в памяти; `IndexedDbVfs` — БД `deskweb`
  (у профиля — `deskweb-profile-<id>`) версии 2: store `fs` с manifest
  (`kind: "deskweb.vfs.idb"`, `version: 2`, `root`) и store `blobs` с
  `ArrayBuffer` по `blobId`. Запись — debounce 200 мс; `flush()` пишет
  немедленно и возвращает ошибку; `flushSync()` кладёт pending-снапшот в
  `localStorage` (`deskweb.vfs.pending.<dbName>`), который следующий
  `create()` восстанавливает и удаляет. Ошибки и повреждённые данные
  сообщаются через `onWarning` (`corrupted`/`persist-error`) и не роняют
  приложение. Подробности — `docs/RELIABILITY.md`.
- **Лимиты 1.0:** имя 64 символа, глубина 16, 1000 узлов; симлинков, прав и
  атрибутов нет. При переполнении/выходе за лимиты — `E_IO`/соответствующие
  коды.
- **Корзина:** удаление файлов из File Manager и `del` переносит их в
  `C:\.deskweb-recycle`; `restoreFromRecycle` возвращает файл; сброс VFS
  удаляет корзину.
- **Импорт/экспорт:** `exportJson`/`importJson` — снапшот v2; File Manager
  импортирует файлы с хоста в VFS; Settings делает backup/restore JSON.
- Seed-дерево: `C:\DESKWEB\SYSTEM\{NOTEPAD,CALC,FM,PAINT,TERMINAL}.EXE`,
  `C:\DESKWEB\DOCS\README.TXT` (версия 1.2.0), `C:\AUTOEXEC.BAT`.
- Тесты — `tests/vfs.test.ts` (включая персистентность, миграцию, pending-
  снапшот, квоту и повреждённые данные), `tests/reliability.test.ts`.

## 1. Назначение
Виртуальная файловая система (VFS) — единый интерфейс для работы
с файлами и каталогами. Shell и приложения работают ТОЛЬКО через VFS,
никогда напрямую с IndexedDB или памятью.

## 2. Модель данных
VFS — это дерево. Корень один: `C:\`.
- Каталог: `{ type: "dir", name, children: Map<string, Node> }`
- Файл: `{ type: "file", name, content: string, size: number, mtime: number }`

Имена:
- Регистронезависимы (хранятся в нижнем регистре, отображаются как введены).
- Разрешённые символы: `A-Z a-z 0-9 _ - .` и пробел.
- Запрещены: `\ / : * ? " < > |`.
- Максимальная длина имени: 64 символа.
- Имя `.` и `..` зарезервированы.
- Пустое имя запрещено.

## 3. Пути
- Разделитель: `\` (обратный слэш). Прямой `/` НЕ принимается,
  но при нормализации может быть приведён к `\` с предупреждением
  в лог (для удобства пользователей).
- Абсолютный путь начинается с `C:\`.
- Относительный путь отсчитывается от текущего каталога shell.
- Поддерживаются `.` и `..`.
- Корень: `C:\`. Внутри корня — `C:\DESKWEB\SYSTEM\...`.
- Нормализация пути — функция `normalizePath(input, cwd): string`.
  Правила:
  1. Заменить `/` на `\`.
  2. Если путь не начинается с `C:\` — приклеить `cwd + "\" + input`.
  3. Разбить по `\`, обработать `.` (убрать), `..` (убрать предыдущий
     сегмент, если он есть; если нет — вернуть ошибку `E_PATH_ESCAPE`).
  4. Склеить обратно, привести к нижнему регистру.
  5. Убрать хвостовой `\`, кроме случая, когда путь — корень (`c:\`).

## 4. Result и ошибки
Все операции VFS возвращают `Result<T, VfsError>`:

```ts
export type Result<T, E = VfsError> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export type VfsErrorCode =
  | "E_NOT_FOUND"       // файл/каталог не существует
  | "E_ALREADY_EXISTS"  // при создании
  | "E_NOT_A_DIR"       // ожидался каталог
  | "E_IS_A_DIR"        // ожидался файл
  | "E_NOT_EMPTY"       // удаление непустого каталога
  | "E_INVALID_NAME"    // запрещённые символы/длина
  | "E_INVALID_PATH"    // синтаксически некорректный путь
  | "E_PATH_ESCAPE"     // выход за корень через ..
  | "E_IO"              // ошибка бэкенда (IndexedDB и т.п.)
  | "E_READ_ONLY";      // попытка записи в защищённый путь

export interface VfsError {
  code: VfsErrorCode;
  message: string;   // человекочитаемое, на английском
  path?: string;     // путь, к которому относится ошибка
}


Правила:

VFS НИКОГДА не бросает исключения наружу — только Result.

Внутри бэкенда исключения допустимы, но перехватываются и
преобразуются в E_IO.

message — короткое, для лога; UI показывает пользователю
собственный текст по code.


5. Интерфейс Vfs

export interface Vfs {
  // Чтение
  readFile(path: string): Promise<Result<string>>;
  exists(path: string): Promise<Result<boolean>>;
  stat(path: string): Promise<Result<Stat>>;
  ls(path: string): Promise<Result<DirEntry[]>>;

  // Запись
  writeFile(path: string, content: string): Promise<Result<void>>;
  mkdir(path: string): Promise<Result<void>>;
  rm(path: string, opts?: { recursive?: boolean }): Promise<Result<void>>;
  copy(src: string, dst: string): Promise<Result<void>>;
  move(src: string, dst: string): Promise<Result<void>>;

  // Служебное
  normalize(input: string, cwd: string): Result<string>;
  exportJson(): Promise<Result<string>>;
  importJson(json: string): Promise<Result<void>>;
  clear(): Promise<Result<void>>;
}

export interface Stat {
  type: "file" | "dir";
  name: string;
  size: number;      // для dir — 0
  mtime: number;     // Unix ms
  path: string;      // нормализованный абсолютный
}

export interface DirEntry {
  name: string;
  type: "file" | "dir";
  size: number;
  mtime: number;
}


Сигнатуры и поведение:

readFile — E_NOT_FOUND если нет; E_IS_A_DIR если это каталог.

writeFile — создаёт файл, если нет; перезаписывает, если есть.
Родительский каталог должен существовать, иначе E_NOT_FOUND.

mkdir — создаёт только один уровень (как в DOS); для вложенных
использовать несколько вызовов или команду mkdir в shell.
Если уже существует — E_ALREADY_EXISTS.

rm — файл удаляется всегда; каталог — только если пустой
(иначе E_NOT_EMPTY), либо recursive: true.

copy — src файл → dst файл; если dst каталог —
копировать внутрь под тем же именем. Копирование каталогов
в 0.8.0 НЕ поддерживается (E_IS_A_DIR при попытке).

move — аналогично copy, но с удалением источника.

ls — возвращает записи в порядке: сначала каталоги, потом файлы,
внутри групп — по алфавиту (case-insensitive). Для файла
возвращает E_NOT_A_DIR.

stat — для корня возвращает type: "dir", name: "c:",
path: "c:\\".

6. Бэкенды
Два бэкенда с одинаковым интерфейсом Vfs:

MemoryVfs — всё в памяти, для тестов и для случая, когда
IndexedDB недоступен.

IndexedDbVfs — персистентный, хранит дерево в одном
object store fs под ключом root.

Правила персистентности:

Запись в IndexedDB — debounce 200 мс после последней мутации.

При старте: если в IndexedDB есть дерево — загрузить; если нет —
создать начальное дерево (см. раздел 7).

При ошибке IndexedDB (например, приватный режим) — откатиться
на MemoryVfs и записать предупреждение в лог.

7. Начальное дерево (seed)
При первом запуске VFS создаёт:

C:\
  DESKWEB\
    SYSTEM\
      NOTEPAD.EXE      (пустой файл-заглушка, содержимое "")
      CALC.EXE         (пустой)
      FM.EXE           (пустой)
      PAINT.EXE        (пустой)
      TERMINAL.EXE     (пустой)
    DOCS\
      README.TXT       (текст: "Welcome to DeskWeb 1.2.0 «Amber»")
    AUTOEXEC.BAT       (текст: "@echo off\n")
	
	
	Содержимое .EXE не используется как исполняемое — это метки
для File Manager и автодополнения.

8. Ограничения (исходные 0.8; актуальные — в блоке «Актуализация 1.0»)
В 0.8 максимальный размер файла был 1 МБ; в 1.0 это ограничение снято.

Максимальная глубина вложенности: 16.

Максимальное количество узлов: 1000.

Симлинки, права, атрибуты — НЕ поддерживаются.

Бинарные файлы в 0.8 не поддерживались; в 1.0 поддерживаются (байты,
ArrayBuffer, Blob).

9. Тесты (tests/vfs.test.ts)
Обязательные кейсы:

normalizePath: абсолютный, относительный, .., ., выход за корень,
прямой слэш, хвостовой слэш, регистр.

readFile: успех, E_NOT_FOUND, E_IS_A_DIR.

writeFile: создание, перезапись, родитель не существует.

mkdir: успех, E_ALREADY_EXISTS, E_INVALID_NAME.

rm: файл, пустой каталог, непустой без recursive, с recursive.

copy/move: файл→файл, файл→каталог, отсутствие источника.

ls: сортировка (dir→file, alpha), E_NOT_A_DIR на файле.

exportJson/importJson: round-trip без потерь.

MemoryVfs и IndexedDbVfs проходят одинаковый набор тестов
(parametrized).



---

## Как сохранить

**Через терминал:**
```bash
cd deskweb
nano VFS_SPEC.md
# вставить содержимое, Ctrl+O, Enter, Ctrl+X

Проверка:

ls -la deskweb/*.md
# HARNESS_PROMPT.md  SHELL_SPEC.md  VFS_SPEC.md
