# WM_SPEC.md — Спецификация оконного менеджера
# Проект: DeskWeb 1.0.0 «Beige»
# Слой: src/wm/

> **Статус на 1.0.0.** Ниже перечислены изменения относительно исходной
> спецификации 0.8; при расхождении приоритет у этого блока и `src/wm/`.

## Актуализация 1.0

- **Окна:** помимо полей 0.8 `WindowState` содержит `desktopId` и `args`;
  layout v2 сохраняет `desktops` и `activeDesktopId` в
  `deskweb.wm.layout`. До 9 виртуальных столов; окна принадлежат столу.
  Режимы `floating`/`tiled`, snap к краям/вершине, cascade, clamp в рабочую
  область, Alt+Q/Shift+Alt+Q (switcher), Alt+W, F1 Start, Ctrl+Alt+←/→ и
  Ctrl+Alt+1–9 — свои обходные пути для перехватываемых ОС сочетаний.
- **App API:** `AppDefinition` расширен `minSize`, `resizable`, `singleton`,
  `storageNamespace`; `AppContext` — `vfs`, `shell`, `apps`, `window`,
  `storage`, `settings`, `dialogs`, `bus`, экспериментальный `system`.
  Регистрация встроенных — `registerBuiltinApps` (`src/apps/index.ts`),
  внешних — App SDK v1 (`src/sdk`, `installExternalApps`). Публичный контракт
  — `docs/APP_SDK.md`.
- **Taskbar/Start menu:** live-поиск, закрепление приложений
  (`settings.pinnedApps`), контекстные меню, кнопка «свернуть все»,
  переключатель столов, подписи и `aria-expanded`/`aria-pressed`. Popup Start
  menu — `role="dialog"`, список команд — внутренний `role="menu"`
  (`.start-menu-list`), навигация стрелками/Enter/Escape сохранена.
- **Доступность:** окна — `role="dialog"` с `aria-label` (`tabindex="-1"` для
  программного фокуса), кнопки имеют `aria-label`, taskbar-группы `role="group"`,
  при активации окна DOM-фокус переносится в него, если приложение не
  сфокусировало контрол; фокус из модальных диалогов не перехватывается.
  Подробности — `docs/ACCESSIBILITY.md`.
- **Темы/язык:** Beige и Classic Gray, обои, акцент, живое переключение языка
  через `onLanguageChange`; `SETTINGS_CHANGED_EVENT` обновляет WM.
- **Тосты/уведомления:** `ToastStack`; системные уведомления о хранилище/PWA
  живут вне WM (`SystemNoticeBanner`) и не перекрывают окна.
- Из списка «не входит в 0.8» в 1.0 реализованы: переключение окон с
  клавиатуры (Alt+Q, а не Alt+Tab), свернуть все, snap, контекстные меню,
  темы/обои, тосты, несколько рабочих столов. Не реализованы: перемещение
  иконок рабочего стола, анимации открытия/закрытия, истинно модальные окна
  (модальность обеспечивают host-диалоги).

## 1. Назначение
WM — слой, который превращает полноэкранный DOS-shell в GUI
в стиле Windows 1/2/3. Отвечает за: рабочий стол, окна, фокус,
z-order, drag, resize, taskbar, start menu, запуск приложений
и сохранение раскладки. WM не знает про VFS и shell напрямую —
только через `AppContext` и `AppRegistry`.

## 2. Модель окна
```ts
export interface WindowState {
  id: string;              // "win-<n>", монотонно растёт
  appId: string;           // "notepad", "calc", ...
  title: string;           // отображается в заголовке
  x: number; y: number;    // позиция в пикселях от левого-верхнего
                           // угла рабочего стола
  w: number; h: number;    // размеры
  minimized: boolean;
  maximized: boolean;
  prev?: { x: number; y: number; w: number; h: number }; // для restore
  z: number;               // индекс в порядке отрисовки
}

Правила:

id уникален в рамках сессии; после перезагрузки страницы
не сохраняется (окна восстанавливаются по appId).

z пересчитывается при каждом фокусе: фокусное окно получает
z = max + 1, остальные не меняются. В DOM z-index = 1000 + z.

minimized и maximized взаимоисключающие.

3. WindowManager API

export interface WindowManager {
  mount(root: HTMLElement): void;
  open(appId: string, args?: unknown): WindowHandle;
  close(windowId: string): void;
  focus(windowId: string): void;
  list(): WindowInfo[];
  setMode(mode: "tiled" | "floating"): void;
  getMode(): "tiled" | "floating";
  saveLayout(): Promise<Result<void>>;
  restoreLayout(): Promise<Result<void>>;
  dispose(): void;
}

export interface WindowInfo {
  id: string;
  appId: string;
  title: string;
  minimized: boolean;
  maximized: boolean;
  focused: boolean;
}

export interface WindowHandle {
  id: string;
  setTitle(title: string): void;
  close(): void;
  minimize(): void;
  maximize(): void;
  restore(): void;
  focus(): void;
  getSize(): { w: number; h: number };
}


Правила:

open для singleton-приложения (singleton: true в AppDefinition)
при уже открытом окне — фокусирует существующее, новое не создаёт.

close вызывает instance.dispose() (если есть) и удаляет окно
из DOM и из taskbar.

focus на свёрнутое окно сначала разворачивает его.

saveLayout/restoreLayout работают с localStorage под ключом
deskweb.wm.layout.

4. Рабочий стол (desktop)
Занимает весь viewport минус taskbar (высота 32px).

Фон: #C3B091 (тема «Beige»). Обои-картинки в 0.8.0 не
поддерживаются — только сплошной цвет.

Иконки: колонка слева, шаг 80px по вертикали, отступ 8px от края.
Набор: Notepad, Calculator, File Manager, Paint, Terminal.

Иконка: 64×64 px, подпись под ней (моноширинный шрифт 12px,
цвет #000000), выравнивание по центру.

Клик по иконке — выделение (рамка 1px #000080).

Двойной клик — wm.open(appId).

Клик по пустому месту — снятие выделения.

5. Taskbar
Полоса внизу экрана, высота 32px, фон #C0C0C0, верхняя
граница 1px #808080.

Слева — кнопка Start (ширина 64px, надпись Start).

По центру — кнопки открытых окон в порядке открытия. Каждая:
ширина 120px, высота 24px, иконка + обрезанное название
(ellipsis), рамка 1px. Активное окно — фон #C3B091,
неактивное — #C0C0C0.

Клик по кнопке окна: если окно свёрнуто — развернуть и
сфокусировать; если активно — свернуть; иначе — сфокусировать.

Справа — часы HH:MM (моноширинный, 14px), обновление раз
в 30 секунд, выравнивание по правому краю с отступом 8px.

6. Start menu
Открывается по клику на Start, закрывается по клику вне меню,
по Escape или по выбору пункта.

Позиция: над кнопкой Start, прижата к левому краю.

Ширина 200px, фон #C0C0C0, рамка 2px #808080,
тень 2px #000000.

Пункты (сверху вниз):

Notepad
Calculator
File Manager
Paint
Terminal
— (разделитель)
Window mode: Tiled / Floating (переключатель, показывает текущий)
About
— (разделитель)
Shutdown
Пункты 1–5 и 8 вызывают wm.open(appId).

Пункт 7 переключает wm.setMode и обновляет подпись.

Пункт 10 (Shutdown): закрывает все окна, скрывает WM, вызывает
shell.requestExit() — возврат в полноэкранный DOS-shell.

7. Окно: анатомия

┌──────────────────────────────────────────┐
│ [icon] Title                    [_ □ X]  │  ← заголовок 20px
├──────────────────────────────────────────┤
│                                          │
│              content area                │
│                                          │
└──────────────────────────────────────────┘


Правила:

Рамка: 2px #000000, тень: 1px #808080 справа и снизу.

Заголовок: высота 20px, фон активного #000080, текст #FFFFFF;
неактивного — фон #C3B091, текст #000000. Шрифт
моноширинный 12px, выравнивание по левому краю с отступом 4px.

Иконка приложения — 16×16 px слева от названия.

Кнопки справа: _ (minimize), □ (maximize/restore), X (close).
Каждая 16×16 px, рамка 1px, фон #C0C0C0, при наведении — #E0E0E0.

Content area: overflow: auto, фон #FFFFFF по умолчанию
(приложение может переопределить).

Двойной клик по заголовку — maximize/restore.

8. Drag
Захват: pointerdown на заголовке (кроме кнопок).

Во время drag: окно следует за курсором, pointermove на document.

Ограничение: окно не может выйти за пределы рабочего стола
(clamp по x и y; если окно шире/выше рабочего стола —
прижать к 0).

При pointerup — фиксация позиции, обновление WindowState.

В режиме tiled drag отключён (окна тайлятся автоматически).

9. Resize
Захват: pointerdown на правом нижнем углу (зона 16×16 px,
курсор nwse-resize).

Минимальные размеры: 200×120 px (или minSize из AppDefinition).

Ограничение: не выходит за пределы рабочего стола.

В режиме tiled resize отключён.

В режиме maximized resize отключён.

10. Focus и z-order
Клик по любому месту окна (включая content) — focus(windowId).

focus поднимает окно наверх (см. §2 про z), обновляет
заголовки (активный/неактивный), обновляет taskbar.

Если окно свёрнуто — focus сначала разворачивает.

При закрытии активного окна фокус переходит к следующему
по z (самому верхнему из оставшихся), если оно есть.

11. Режимы WM
Два режима, переключаются через Start menu (§6, пункт 7):

Floating (по умолчанию, стиль Windows 2/3): окна свободные,
drag/resize включены.

Tiled (стиль Windows 1): окна автоматически располагаются
сеткой (2 колонки, при >2 окнах — 2 ряда), drag/resize
отключены, кнопка maximize скрыта. При открытии нового окна
раскладка пересчитывается.

Правила tiled:

1 окно — на весь рабочий стол.

2 окна — 2 колонки 50/50.

3–4 окна — сетка 2×2.

4 окон — сетка 2×N, высота делится на N.

Свёрнутые окна в раскладке не участвуют, но остаются в taskbar.

12. App API и AppRegistry

export interface AppDefinition {
  id: string;                    // "notepad", "calc", "fm", "paint",
                                 // "terminal", "about"
  title: string;                 // "Notepad", "Calculator", ...
  icon: string;                  // emoji или data-URL иконки 16×16
  defaultSize: { w: number; h: number };
  minSize?: { w: number; h: number };
  resizable?: boolean;           // default true
  singleton?: boolean;           // default false
  create(ctx: AppContext): AppInstance;
}

export interface AppInstance {
  root: HTMLElement;             // корневой элемент content area
  dispose?(): void;              // вызывается при close
  onFocus?(): void;
  onBlur?(): void;
}

export interface AppContext {
  vfs: Vfs;
  shell: Shell;
  apps: AppRegistry;
  window: WindowHandle;
}

export interface AppRegistry {
  register(def: AppDefinition): void;
  get(appId: string): AppDefinition | undefined;
  list(): AppDefinition[];
}

Правила:

Приложения регистрируются в AppRegistry до wm.mount().

В 0.8.0 регистрация — в src/apps/index.ts, вызывается из
main.ts после runBoot и до wm.mount.

create вызывается один раз при открытии окна; возвращённый
root вставляется в content area.

dispose вызывается при закрытии окна; после него окно
удаляется из DOM.

onFocus/onBlur вызываются при смене фокуса.

13. Персистентность раскладки
Ключ: localStorage["deskweb.wm.layout"].

Формат JSON:

{
  "mode": "floating",
  "windows": [
    { "appId": "notepad", "x": 40, "y": 40, "w": 400, "h": 300,
      "minimized": false, "maximized": false, "z": 0 }
  ]
}

saveLayout вызывается при каждом изменении (open, close,
drag end, resize end, focus, minimize, maximize, смена режима)
с debounce 200 мс.

restoreLayout вызывается при wm.mount(): если в localStorage
есть валидный JSON — восстановить окна (через wm.open с
последующей установкой позиции/размера), иначе — пустой
рабочий стол.

Если при восстановлении приложение не найдено в AppRegistry —
окно пропускается, лог-предупреждение.

Битый JSON — игнорируется, лог-предупреждение, пустой рабочий стол.

14. Стили (палитра «Beige»)
CSS-переменные в src/styles/palette.css:

Правила:

Никаких border-radius, box-shadow с размытием, градиентов,
transition (кроме opacity для мигания курсора в boot).

Шрифт: "Courier New", monospace, размер 12–14px.

image-rendering: pixelated для иконок.

15. Ошибки и краевые случаи
open с неизвестным appId → console.error, окно не
создаётся, возвращается null (или бросается — на усмотрение
реализации, но не роняет WM).

close несуществующего windowId — no-op.

focus несуществующего — no-op.

Drag/resize при maximized — игнорируются.

Попытка open singleton-приложения, когда оно уже открыто, —
фокус на существующее.

Shutdown при отсутствии shell.requestExit (например, shell
в режиме windowed) — просто закрывает все окна и скрывает WM.

Ресайз окна меньше minSize — clamp до minSize.

Окно, восстановленное из localStorage с координатами вне
рабочего стола (например, после изменения размера окна
браузера), — clamp в пределы рабочего стола.

16. Что не входило в 0.8 (статус в 1.0 — см. «Актуализация 1.0»)
Alt+Tab / переключение окон с клавиатуры.

Сворачивание всех окон одной кнопкой.

Snap-режимы (прилипание к краям).

Контекстное меню на рабочем столе.

Перемещение иконок рабочего стола.

Обои-картинки, темы кроме «Beige».

Модальные окна и диалоги подтверждения.

Уведомления, трей.

Много рабочих столов.

Анимации открытия/закрытия окон.

17. Тесты (tests/wm.test.ts)
Обязательные кейсы (DOM-окружение — jsdom):

wm.open("notepad") создаёт окно, оно есть в list() и в taskbar.

wm.close(id) удаляет окно и кнопку из taskbar.

wm.focus(id) поднимает окно: z больше, чем у остальных.

Повторный open("notepad") при singleton: true не создаёт
второе окно, а фокусирует первое.

minimize скрывает окно, кнопка в taskbar остаётся;
клик по кнопке разворачивает.

maximize разворачивает на весь рабочий стол, restore
возвращает prev.

Drag: pointerdown на заголовке + pointermove + pointerup
меняет x/y; clamp не даёт выйти за пределы рабочего стола.

Resize: не даёт уменьшить окно меньше minSize.

setMode("tiled") пересчитывает раскладку; drag/resize
игнорируются.

saveLayout → restoreLayout round-trip: окна, позиции,
размеры, режим восстанавливаются.

Битый JSON в localStorage не роняет restoreLayout.

Shutdown: все окна закрыты, вызван shell.requestExit.

Часы в taskbar показывают HH:MM и обновляются.


---

## Как сохранить

```bash
cd deskweb
nano WM_SPEC.md
# вставить содержимое выше, Ctrl+O, Enter, Ctrl+X

Проверка:

ls -la deskweb/*.md
# HARNESS_PROMPT.md  SHELL_SPEC.md  VFS_SPEC.md  BOOT_SPEC.md  WM_SPEC.md
