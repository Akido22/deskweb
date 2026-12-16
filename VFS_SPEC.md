# VFS_SPEC.md — Спецификация виртуальной файловой системы
# Проект: DeskWeb 0.8.0 «Beige»
# Слой: src/vfs/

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
      README.TXT       (текст: "Welcome to DeskWeb 0.8 «Beige»")
    AUTOEXEC.BAT       (текст: "@echo off\n")
	
	
	Содержимое .EXE не используется как исполняемое — это метки
для File Manager и автодополнения.

8. Ограничения 0.8.0
Максимальный размер файла: 1 МБ (иначе E_IO).

Максимальная глубина вложенности: 16.

Максимальное количество узлов: 1000.

Симлинки, права, атрибуты — НЕ поддерживаются.

Бинарные файлы — НЕ поддерживаются, только строки UTF-8.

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