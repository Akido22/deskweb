# BOOT_SPEC.md — Спецификация загрузчика
# Проект: DeskWeb 1.0.0 «Beige»
# Слой: src/boot/

> **Статус на 1.0.0.** Документ описывает слой загрузки и актуализирован под
> 1.0. Исходные детали 0.8 сохранены как история дизайна; приоритет у
> раздела «Актуализация 1.0» ниже и фактического кода `src/boot/`.

## Актуализация 1.0

- Версия в BIOS/POST-строках и на boot-экране — `1.0.0 «Beige»`
  (заголовок BIOS — `ULS 0.5.3`, строка версии ОС — `DeskWeb 1.0.0 «Beige»`);
  `ver`, About и title страницы показывают ту же версию ОС.
- POST-строки формируются в `src/boot/post.ts`: кроме версии BIOS
  показываются `hardwareConcurrency`/`deviceMemory` (или `unavailable`),
  реальный статус VFS (IndexedDB/memory) и shell.
- `detect`: создаётся `IndexedDbVfs` с БД активного профиля
  (`profileVfsDbName()`); при недоступности IndexedDB boot не падает, а
  переходит на `MemoryVfs` и сообщает хосту `onNotice("vfs-memory")`.
  Предупреждения VFS (`corrupted`, `persist-error`) также прокидываются в
  `onNotice`; хост показывает `SystemNoticeBanner` (см. `docs/RELIABILITY.md`).
- `BootOptions.onNotice` — необязательный колбэк (значения `vfs-memory`,
  `vfs-corrupted`, `vfs-persist-error`). `onReady` получает `BootContext` с
  `vfs`, `vfsBackend`, `shell`, `apps`, `mode`.
- Пропуск заставки — любая клавиша; после `Press ENTER to continue...` —
  `Enter`; работает `autoContinueMs`. После `handoff` координация
  persistence/PWA и автозапуск GUI (`startMode: "gui"`) находятся в
  `src/main.ts`, а не в boot.
- Ошибка инициализации VFS/shell по-прежнему останавливает boot экраном
  `Boot halted` с `F5` для повтора; fallback на memory — штатный путь, а не
  ошибка.
- Тесты: `tests/boot.test.ts` (включая `onNotice` для fallback и повреждённых
  данных), browser-сценарии проверяют boot/skip/фокус. `pnpm verify:perf`
  измеряет boot → shell.

## 1. Назначение
Boot-слой имитирует загрузку ПК эпохи DOS: экран POST, ASCII-логотип,
проверка подсистем, переход в DOS-shell. Boot не знает про VFS,
shell и WM — он только оркестрирует их инициализацию через
явные вызовы `init()` и передаёт управление.

Boot-слой — единственное место, где показывается бренд
`DeskWeb 1.0.0 «Beige»` в полноэкранном виде.

## 2. Последовательность загрузки (стадии)
Boot проходит 6 стадий строго по порядку. Каждая стадия —
асинхронная функция, возвращающая `BootStageResult`.

| # | Стадия | Длительность | Что делает |
|---|---|---|---|
| 1 | `power-on` | 200 мс | Чёрный экран, курсор в левом верхнем углу мигает |
| 2 | `bios-post` | 800 мс | Печать строк POST по одной (см. §3) |
| 3 | `logo` | 600 мс | ASCII-логотип + строка версии по центру |
| 4 | `detect` | 400 мс | Проверка VFS, IndexedDB, shell — реальная, не имитация |
| 5 | `ready` | — | Строка `Press ENTER to continue...` и ожидание ввода |
| 6 | `handoff` | — | Инициализация shell, передача управления |

Итого до стадии `ready`: **~2.0 с** (без учёта реального времени
инициализации VFS, которое добавляется к стадии `detect`).

### Правила длительности
- Длительности — целевые, не жёсткие. Если реальная инициализация
  на стадии `detect` заняла больше 400 мс — стадия длится столько,
  сколько нужно, без обрезки.
- Если инициализация заняла меньше — ждём остаток, чтобы не было
  «прыжков» визуально.
- Общее время до `ready` не должно превышать 5 с. Если превышает —
  логируем предупреждение `Boot slow: <ms>` в консоль, но
  не прерываем.

## 3. BIOS POST — строки
Печатаются по одной с интервалом 80 мс, зелёным `#00AA00` на чёрном
`#000000`, моноширинный шрифт.


ULS 0.5.3
Copyright (c) 2026 DeskWeb Project

Main Processor : Web CPU @ 60 Hz
Memory Test : 640K OK
Detecting VFS : IndexedDB OK
Detecting Shell : Ready
Detecting Display : 80x25 text mode OK



Правила:
- Первая строка — заголовок BIOS, печатается сразу.
- Вторая строка — копирайт, печатается сразу после первой.
- Пустая строка — пауза 200 мс.
- Далее 5 строк проверок, по 80 мс между ними.
- Если `Detecting VFS` вернул `MemoryVfs` (fallback) — строка
  печатается как `Detecting VFS     : Memory OK (IDB unavailable)`
  жёлтым `#AAAA00`.
- Если `Detecting VFS` упал полностью — строка
  `Detecting VFS     : FAILED` красным `#AA0000`,
  загрузка останавливается, показывается `Boot halted.` и
  кнопка `Retry` (см. §7).

## 4. ASCII-логотип
Центрируется по горизонтали в области 80 колонок. Печатается
построчно с интервалом 40 мс, зелёным `#00AA00`.



| \ | | ___ ___ | | /\ \ / / ___
| |\ | |_ / _ / || |/ \ \ /\ / / _ / _
| | | || /_ | < \ V V / __/ __/
|| _/ _||/||_\ _/_/ _|___|



Под логотипом — строка версии, отцентрированная:
DeskWeb 1.0.0 «Beige» — (c) 2026 DeskWeb Project



Правила:
- Логотип — 3 строки (арт ULS), ширина ≤ 50 символов, чтобы влезал в 80.
- Если контейнер уже 80 колонок (узкое окно) — логотип печатается
  без центрирования, по левому краю, чтобы не ломать выравнивание.
- Цвет кодового имени «Beige» `#C3B091` используется для подчёркивания
  слова `Beige` (если терминал поддерживает — иначе просто текст).

## 5. Стадия `detect`
Реальная инициализация, не имитация:

1. Попытка создать `IndexedDbVfs`. Успех → `vfs = IndexedDbVfs`,
   флаг `vfsBackend = "idb"`.
2. Если IndexedDB недоступен (приватный режим, ошибка) →
   создаём `MemoryVfs`, `vfsBackend = "memory"`, лог-предупреждение.
3. Создаём `Shell` с этим `vfs`, но НЕ запускаем REPL.
4. Создаём `AppRegistry` (пустой на этой стадии — приложения
   регистрируются в `handoff` или в WM).
5. Результат складывается в `BootContext` и передаётся в `handoff`.

Ошибки:
- Если `IndexedDbVfs` бросает исключение при создании —
  перехватить, откатиться на `MemoryVfs`.
- Если и `MemoryVfs` не создался (крайний случай) — `Boot halted`.

## 6. Стадия `ready` и переход
После логотипа печатается:
Press ENTER to continue...


Правила:
- Строка мигает: 500 мс видна, 500 мс невидима (мигание через
  `setInterval`, останавливается при любом вводе).
- Ожидание: `Enter` → `handoff`. Любая другая клавиша — игнорируется
  (можно добавить подсказку `(ENTER only)` в 1.0.0 не требуется).
- Через 30 секунд без ввода — автоматический `handoff` (чтобы
  киоск-режим не завис).
- `handoff` вызывает `shell.start({ mode: "fullscreen" })` и
  убирает boot-экран из DOM (или скрывает его).
- Обратно в boot из shell можно попасть только через
  `location.reload()` — в 1.0.0 не требуется.

## 7. Обработка ошибок (`Boot halted`)
Если любая стадия вернула `{ ok: false, error }`:



Boot halted.
Reason: <код ошибки>
Press F5 to retry.


Правила:
- Текст красный `#AA0000` на чёрном.
- `Reason` — один из кодов: `E_VFS_INIT`, `E_SHELL_INIT`,
  `E_UNKNOWN`.
- `F5` (или клик по строке `Press F5 to retry`) → `location.reload()`.
- Никаких stack trace в UI; stack trace — только в `console.error`.

## 8. Skip / пропуск загрузки
- Любая клавиша на стадиях 1–4 (до `ready`) — пропуск оставшихся
  стадий и немедленный переход к `ready`.
- На стадии `ready` любая клавиша кроме Enter — игнор.
- `Escape` на любой стадии — пропуск к `ready` (то же, что любая
  клавиша).
- Пропуск НЕ отменяет реальную инициализацию VFS — она всё равно
  должна выполниться до `handoff`. То есть skip ускоряет только
  визуал.

## 9. API слоя
```ts
export interface BootContext {
  vfs: Vfs;
  vfsBackend: "idb" | "memory";
  shell: Shell;
  apps: AppRegistry;
  mode: "fullscreen" | "windowed";
}

export interface BootOptions {
  root: HTMLElement;          // контейнер, куда рендерится boot
  skipDelayMs?: number;       // 0 = без задержек (для тестов)
  autoContinueMs?: number;    // 30000 по умолчанию
  onReady: (ctx: BootContext) => void;
  onError?: (err: BootError) => void;
}

export interface BootError {
  code: "E_VFS_INIT" | "E_SHELL_INIT" | "E_UNKNOWN";
  message: string;
  cause?: unknown;
}

export async function runBoot(opts: BootOptions): Promise<void>;

Правила:

runBoot — единственная публичная функция слоя.

skipDelayMs = 0 используется в тестах: все setTimeout
заменяются на Promise.resolve(), строки печатаются синхронно.

onReady вызывается ровно один раз.

onError вызывается при Boot halted, после чего runBoot
завершается (не бросает).

10. DOM и стили
Boot-экран — один <pre> внутри root, без вложенных элементов
(кроме <span> для цветных сегментов, если нужно).

<div id="boot">
  <pre id="boot-screen"></pre>
</div>

CSS:

#boot {
  position: fixed; inset: 0;
  background: #000;
  color: #00AA00;
  font-family: "Courier New", monospace;
  font-size: 16px;
  line-height: 1.2;
  padding: 16px;
  overflow: hidden;
}
#boot-screen {
  margin: 0;
  white-space: pre;
  image-rendering: pixelated;
}
.boot-cursor::after {
  content: "_";
  animation: blink 1s steps(2) infinite;
}
@keyframes blink { 50% { opacity: 0; } }


Правила:

Boot-экран занимает весь viewport, position: fixed.

image-rendering: pixelated — чтобы шрифт не сглаживался
при масштабировании.

Курсор — псевдоэлемент ::after с миганием, а не реальный
символ в тексте.

Никаких transition/animation кроме blink.

11. Что не входит и в 1.0
Выбор загрузочного устройства (меню BIOS).

Safe mode / выбор режима (DOS / Win) — GUI запускается только
командой win из shell.

Звук POST-бип.

Прогресс-бар.

Настройки BIOS.

Сохранение лога загрузки.

Анимация логотипа (только печать построчно).

12. Тесты (tests/boot.test.ts)
Обязательные кейсы (с skipDelayMs: 0):

runBoot вызывает onReady ровно один раз.

BootContext.vfs — экземпляр IndexedDbVfs при доступном IDB.

При отключённом IDB (mock) — MemoryVfs и vfsBackend === "memory".

После onReady в DOM нет элемента #boot (или он скрыт).

Skip по клавише до ready не ломает последовательность:
onReady всё равно вызывается.

При ошибке создания VFS — onError с кодом E_VFS_INIT,
onReady НЕ вызывается.

autoContinueMs срабатывает: при autoContinueMs: 50 и без
ввода onReady вызывается через ~50 мс.

Строки POST содержат заголовок BIOS `ULS 0.5.3` и версию BIOS `0.5.3`.


---

## Как сохранить

```bash
cd deskweb
nano BOOT_SPEC.md
# вставить содержимое выше, Ctrl+O, Enter, Ctrl+X

Проверка:

ls -la deskweb/*.md
# HARNESS_PROMPT.md  SHELL_SPEC.md  VFS_SPEC.md  BOOT_SPEC.md
